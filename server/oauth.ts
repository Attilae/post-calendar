// Minimal, stateless OAuth 2.1 authorization server for the hosted /mcp
// endpoint (what ChatGPT and other MCP clients expect):
// - RFC 9728 protected-resource metadata and RFC 8414 server metadata
// - RFC 7591 dynamic client registration: the client_id is a signed record of
//   the client's redirect URIs, so nothing is stored
// - authorization code + PKCE (S256), with the calendar password asked on
//   every approval; refresh tokens
// Every code and token is an HMAC-signed, expiring token (see auth.ts).
// Changing SESSION_SECRET revokes every client and token at once.
import { headers } from './worker';
import { seal, unseal, secretsMatch, signatureOf } from './auth';

const SCOPE = 'calendar';
const CODE_TTL = 300;
const ACCESS_TTL = 60 * 60;
const REFRESH_TTL = 60 * 60 * 24 * 90;
const now = () => Math.floor(Date.now() / 1000);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, MCP-Protocol-Version',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { ...headers, ...cors } });
const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

export const resourceMetadataUrl = (origin: string) =>
  origin + '/.well-known/oauth-protected-resource';

const escape = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

const b64url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const s256 = async (verifier: string) =>
  b64url(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
  );

function validRedirect(uri: unknown) {
  if (typeof uri !== 'string' || uri.length > 1000) return false;
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    return (
      u.protocol === 'https:' ||
      (u.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
    );
  } catch {
    return false;
  }
}

async function readBody(request: Request): Promise<Record<string, any>> {
  const text = await request.text();
  if (text.length > 16000) throw new Error('Body too large');
  if ((request.headers.get('content-type') ?? '').includes('json'))
    return JSON.parse(text || '{}');
  return Object.fromEntries(new URLSearchParams(text));
}

type Client = { r: string[]; n: string };

// Shared validation for GET (show consent) and POST (approve/deny).
async function authorizeRequest(secret: string, p: Record<string, any>) {
  const clientId = String(p.client_id ?? '');
  const client = await unseal<Client>(secret, 'client', clientId);
  if (!client) return { fatal: 'Unknown client. Reconnect from your app.' };
  const redirectUri =
    p.redirect_uri || (client.r.length === 1 ? client.r[0] : '');
  if (!client.r.includes(redirectUri))
    return { fatal: 'The redirect address is not registered for this client.' };
  const fail = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set('error', error);
    u.searchParams.set('error_description', description);
    if (p.state) u.searchParams.set('state', String(p.state));
    return Response.redirect(u.toString(), 302);
  };
  if (p.response_type !== 'code')
    return { redirect: fail('unsupported_response_type', 'Use code.') };
  if (!p.code_challenge || p.code_challenge_method !== 'S256')
    return { redirect: fail('invalid_request', 'PKCE S256 is required.') };
  return { client, clientId, redirectUri, fail };
}

const consentPage = (
  p: Record<string, any>,
  client: Client,
  redirectUri: string,
  error = '',
) => {
  const hidden = [
    'client_id',
    'redirect_uri',
    'response_type',
    'state',
    'code_challenge',
    'code_challenge_method',
    'scope',
    'resource',
  ]
    .filter((k) => p[k] != null && p[k] !== '')
    .map((k) => `<input type="hidden" name="${k}" value="${escape(p[k])}">`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect · Quiet Signal</title><meta name="robots" content="noindex"><style>
:root{color-scheme:light dark;--bg:#f6f4ef;--fg:#1f1d1a;--muted:#6b665d;--line:#d9d4c8;--accent:#1f1d1a;--accent-fg:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#161513;--fg:#eeeae2;--muted:#a39d92;--line:#36332e;--accent:#eeeae2;--accent-fg:#161513}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;padding:16px}
form{width:100%;max-width:380px;display:grid;gap:12px}h1{font-size:1.4rem;margin:0 0 4px}p{margin:0;color:var(--muted)}strong{color:var(--fg)}
label{display:grid;gap:6px;font-size:.9rem}input{font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit}
.row{display:flex;gap:8px}button{flex:1;font:inherit;padding:10px 12px;border:1px solid var(--accent);border-radius:8px;background:var(--accent);color:var(--accent-fg);cursor:pointer}
button.secondary{background:transparent;color:var(--fg);border-color:var(--line)}.error{color:#c2410c}code{font-size:.85rem;word-break:break-all}
</style></head><body><form method="post" action="/authorize"><h1>Connect to Quiet Signal</h1>
<p><strong>${escape(client.n || 'An app')}</strong> wants to read and edit your content calendar.</p>
<p>It will be sent back to <code>${escape(new URL(redirectUri).host)}</code>. Only continue if you started this connection yourself.</p>
${error ? `<p class="error" role="alert">${escape(error)}</p>` : ''}${hidden}${
    p.redirect_uri
      ? ''
      : `<input type="hidden" name="redirect_uri" value="${escape(redirectUri)}">`
  }
<label>Calendar password<input type="password" name="password" autocomplete="current-password" autofocus></label>
<div class="row"><button type="submit" name="action" value="deny" class="secondary" formnovalidate>Deny</button><button type="submit" name="action" value="allow">Allow</button></div></form></body></html>`;
};

const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      ...headers,
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http://localhost:* http://127.0.0.1:*; base-uri 'none'; frame-ancestors 'none'",
    },
  });

async function issueTokens(secret: string, c: string, scope: string) {
  return {
    access_token: await seal(secret, 'access', {
      c,
      s: scope,
      exp: now() + ACCESS_TTL,
    }),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL,
    refresh_token: await seal(secret, 'refresh', {
      c,
      s: scope,
      exp: now() + REFRESH_TTL,
    }),
    scope,
  };
}

export async function hasAccessToken(request: Request, secret: string) {
  const token = request.headers
    .get('authorization')
    ?.match(/^Bearer\s+(.+)$/i)?.[1]
    ?.trim();
  return !!(await unseal(secret, 'access', token));
}

export async function handleOAuth(
  request: Request,
  url: URL,
  { secret, password }: { secret: string; password: string },
): Promise<Response | null> {
  const path = url.pathname;
  const origin = url.origin;
  if (
    request.method === 'OPTIONS' &&
    (path.startsWith('/.well-known/') ||
      path === '/register' ||
      path === '/token')
  )
    return new Response(null, { status: 204, headers: cors });

  if (path.startsWith('/.well-known/oauth-protected-resource'))
    return json({
      resource: origin + '/mcp',
      authorization_servers: [origin],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: 'Quiet Signal calendar',
    });

  if (path.startsWith('/.well-known/oauth-authorization-server'))
    return json({
      issuer: origin,
      authorization_endpoint: origin + '/authorize',
      token_endpoint: origin + '/token',
      registration_endpoint: origin + '/register',
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: [
        'none',
        'client_secret_post',
        'client_secret_basic',
      ],
      scopes_supported: [SCOPE],
      authorization_response_iss_parameter_supported: true,
    });

  if (path === '/register') {
    if (request.method !== 'POST')
      return oauthError('invalid_request', 'Use POST.', 405);
    let body: Record<string, any>;
    try {
      body = await readBody(request);
    } catch {
      return oauthError('invalid_client_metadata', 'Invalid JSON.');
    }
    const redirects = body.redirect_uris;
    if (
      !Array.isArray(redirects) ||
      !redirects.length ||
      redirects.length > 5 ||
      !redirects.every(validRedirect)
    )
      return oauthError(
        'invalid_redirect_uri',
        'Provide 1–5 https redirect_uris.',
      );
    const name = String(body.client_name ?? '').slice(0, 100);
    const method = [
      'none',
      'client_secret_post',
      'client_secret_basic',
    ].includes(body.token_endpoint_auth_method)
      ? body.token_endpoint_auth_method
      : 'none';
    const issued = now();
    const clientId = await seal(secret, 'client', {
      r: redirects,
      n: name,
      iat: issued,
    });
    return json(
      {
        client_id: clientId,
        client_id_issued_at: issued,
        client_name: name || undefined,
        redirect_uris: redirects,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: method,
        scope: SCOPE,
        ...(method === 'none'
          ? {}
          : {
              client_secret: await seal(secret, 'client-secret', {
                c: signatureOf(clientId),
              }),
              client_secret_expires_at: 0,
            }),
      },
      201,
    );
  }

  if (path === '/authorize') {
    if (request.method !== 'GET' && request.method !== 'POST')
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET, POST' },
      });
    if (request.method === 'POST') {
      const requestOrigin = request.headers.get('origin');
      if (requestOrigin && requestOrigin !== origin)
        return html('Invalid request origin.', 403);
    }
    let p: Record<string, any>;
    try {
      p =
        request.method === 'GET'
          ? Object.fromEntries(url.searchParams)
          : await readBody(request);
    } catch {
      return html('Invalid request.', 400);
    }
    const checked = await authorizeRequest(secret, p);
    if ('fatal' in checked) return html(escape(checked.fatal), 400);
    if ('redirect' in checked) return checked.redirect!;
    const { client, clientId, redirectUri, fail } = checked;
    if (request.method === 'GET')
      return html(consentPage(p, client, redirectUri));
    if (p.action === 'deny')
      return fail('access_denied', 'The calendar owner denied access.');
    if (!p.password || !(await secretsMatch(secret, p.password, password))) {
      await new Promise((r) => setTimeout(r, 600));
      return html(
        consentPage(p, client, redirectUri, 'That password is not correct.'),
        401,
      );
    }
    const code = await seal(secret, 'code', {
      c: signatureOf(clientId),
      r: redirectUri,
      ch: p.code_challenge,
      s: SCOPE,
      exp: now() + CODE_TTL,
    });
    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (p.state) target.searchParams.set('state', String(p.state));
    target.searchParams.set('iss', origin);
    return Response.redirect(target.toString(), 302);
  }

  if (path === '/token') {
    if (request.method !== 'POST')
      return oauthError('invalid_request', 'Use POST.', 405);
    let body: Record<string, any>;
    try {
      body = await readBody(request);
    } catch {
      return oauthError('invalid_request', 'Invalid body.');
    }
    let clientId = body.client_id ? String(body.client_id) : '';
    let clientSecret = body.client_secret ? String(body.client_secret) : '';
    const basic = request.headers
      .get('authorization')
      ?.match(/^Basic\s+(.+)$/i)?.[1];
    if (basic) {
      try {
        const [id, sec] = atob(basic).split(':');
        clientId = decodeURIComponent(id);
        clientSecret = decodeURIComponent(sec ?? '');
      } catch {
        return oauthError('invalid_client', 'Bad client credentials.', 401);
      }
    }
    if (!(await unseal(secret, 'client', clientId)))
      return oauthError('invalid_client', 'Unknown client.', 401);
    const c = signatureOf(clientId);
    if (clientSecret) {
      const s = await unseal(secret, 'client-secret', clientSecret);
      if (!s || s.c !== c)
        return oauthError('invalid_client', 'Bad client secret.', 401);
    }
    if (body.grant_type === 'authorization_code') {
      const code = await unseal(secret, 'code', body.code);
      if (!code || code.c !== c)
        return oauthError('invalid_grant', 'Invalid or expired code.');
      if (body.redirect_uri && body.redirect_uri !== code.r)
        return oauthError('invalid_grant', 'redirect_uri does not match.');
      if (
        !body.code_verifier ||
        (await s256(String(body.code_verifier))) !== code.ch
      )
        return oauthError('invalid_grant', 'PKCE verification failed.');
      return json(await issueTokens(secret, c, code.s));
    }
    if (body.grant_type === 'refresh_token') {
      const refresh = await unseal(secret, 'refresh', body.refresh_token);
      if (!refresh || refresh.c !== c)
        return oauthError('invalid_grant', 'Invalid or expired refresh token.');
      return json(await issueTokens(secret, c, refresh.s));
    }
    return oauthError('unsupported_grant_type', 'Unsupported grant_type.');
  }
  return null;
}
