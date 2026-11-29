// Vercel entry point (Edge Function, see scripts/build-vercel.mjs).
// Storage: Neon Postgres. Auth: one owner, password login + MCP bearer token.
import { handle, headers } from './worker';
import { neonDatabase } from './postgres';
import { handleOAuth, hasAccessToken, resourceMetadataUrl } from './oauth';
import {
  clearCookie,
  hasBearer,
  hasSession,
  secretsMatch,
  sessionCookie,
} from './auth';

const env = () => ({
  password: process.env.CALENDAR_PASSWORD,
  secret: process.env.SESSION_SECRET,
  mcpToken: process.env.MCP_TOKEN,
  databaseUrl: process.env.DATABASE_URL || process.env.POSTGRES_URL,
  owner: process.env.CALENDAR_OWNER || 'owner',
});

let db: any;
let dbUrl: string | undefined;
// Tests inject a database (and skip DATABASE_URL); production uses Neon.
let injected: any;
export const useDatabase = (database: any) => {
  injected = database;
};

const loginPage = (error = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in · Quiet Signal</title><meta name="robots" content="noindex"><style>
:root{color-scheme:light dark;--bg:#f6f4ef;--fg:#1f1d1a;--muted:#6b665d;--line:#d9d4c8;--accent:#1f1d1a;--accent-fg:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#161513;--fg:#eeeae2;--muted:#a39d92;--line:#36332e;--accent:#eeeae2;--accent-fg:#161513}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif;padding:16px}
form{width:100%;max-width:340px;display:grid;gap:12px}h1{font-size:1.4rem;margin:0 0 4px}p{margin:0;color:var(--muted)}
label{display:grid;gap:6px;font-size:.9rem}input{font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit}
button{font:inherit;padding:10px 12px;border:0;border-radius:8px;background:var(--accent);color:var(--accent-fg);cursor:pointer}.error{color:#c2410c}
</style></head><body><form method="post" action="/login"><h1>Quiet Signal</h1><p>Your private content calendar.</p>${
    error ? `<p class="error" role="alert">${error}</p>` : ''
  }<label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label><button type="submit">Sign in</button></form></body></html>`;

const page = (body: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      ...headers,
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      ...extra,
    },
  });

export default async function handler(request: Request): Promise<Response> {
  const config = env();
  const missing = [
    !config.password && 'CALENDAR_PASSWORD',
    (!config.secret || config.secret.length < 32) &&
      'SESSION_SECRET (32+ characters)',
    !config.mcpToken && 'MCP_TOKEN',
    !config.databaseUrl && !injected && 'DATABASE_URL',
  ].filter(Boolean);
  if (missing.length)
    return new Response(
      `Calendar is not configured. Set: ${missing.join(', ')}`,
      {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', ...headers },
      },
    );
  const { password, secret, mcpToken, databaseUrl, owner } = config as {
    [K in keyof typeof config]: string;
  };
  const url = new URL(request.url);
  const secure = url.protocol === 'https:';

  const oauth = await handleOAuth(request, url, { secret, password });
  if (oauth) return oauth;

  if (url.pathname === '/login') {
    if (request.method === 'GET') return page(loginPage());
    if (request.method !== 'POST')
      return new Response(null, {
        status: 405,
        headers: { Allow: 'GET, POST' },
      });
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin)
      return page(loginPage('Invalid request origin.'), 403);
    let given = '';
    try {
      given = String((await request.formData()).get('password') ?? '');
    } catch {}
    if (!given || !(await secretsMatch(secret, given, password))) {
      await new Promise((r) => setTimeout(r, 600));
      return page(loginPage('That password is not correct.'), 401);
    }
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/',
        'Set-Cookie': await sessionCookie(secret, secure),
        ...headers,
      },
    });
  }
  if (url.pathname === '/logout')
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/login',
        'Set-Cookie': clearCookie(secure),
        ...headers,
      },
    });

  const isMcp = url.pathname === '/mcp';
  const authenticated = isMcp
    ? (await hasAccessToken(request, secret)) ||
      (await hasBearer(request, secret, mcpToken))
    : await hasSession(request, secret);
  if (isMcp && !authenticated)
    return Response.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: 'Unauthorized' },
      },
      {
        status: 401,
        headers: {
          ...headers,
          'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadataUrl(url.origin)}"`,
        },
      },
    );
  if (injected) db = injected;
  else if (!db || dbUrl !== databaseUrl) {
    db = neonDatabase(databaseUrl);
    dbUrl = databaseUrl;
  }
  return handle(request, db, authenticated ? owner : null, '/login');
}
