import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { openDatabase } from '../scripts/local-db.mjs';

process.env.CALENDAR_PASSWORD = 'correct horse battery staple';
process.env.SESSION_SECRET = 'y'.repeat(48);
process.env.MCP_TOKEN = 'mcp-test-token';
const { default: handler, useDatabase } =
  await import('../.vercel/output/functions/index.func/index.js');
useDatabase(openDatabase(':memory:'));
const base = 'https://calendar.example';
const call = (path, init = {}) => handler(new Request(base + path, init));
const form = (data) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(data),
});
const redirect = 'https://chatgpt.com/connector/oauth/abc123';
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const listCall = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name: 'list_calendar_entries', arguments: {} },
});

async function register() {
  const r = await call('/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirect_uris: [redirect], client_name: 'ChatGPT' }),
  });
  assert.equal(r.status, 201);
  return (await r.json()).client_id;
}
const authParams = (client_id) => ({
  response_type: 'code',
  client_id,
  redirect_uri: redirect,
  code_challenge: challenge,
  code_challenge_method: 'S256',
  state: 'xyz',
  scope: 'calendar',
});

test('MCP 401 points to discoverable OAuth metadata', async () => {
  const r = await call('/mcp', { method: 'POST', body: listCall });
  assert.equal(r.status, 401);
  assert.match(
    r.headers.get('www-authenticate'),
    /resource_metadata="https:\/\/calendar\.example\/\.well-known\/oauth-protected-resource"/,
  );
  const resource = await (
    await call('/.well-known/oauth-protected-resource')
  ).json();
  assert.deepEqual(resource.authorization_servers, [base]);
  const server = await (
    await call('/.well-known/oauth-authorization-server')
  ).json();
  assert.equal(server.registration_endpoint, base + '/register');
  assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
});

test('registration rejects unsafe redirect URIs', async () => {
  for (const uris of [[], ['http://evil.example/cb'], ['javascript:x']]) {
    const r = await call('/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: uris }),
    });
    assert.equal(r.status, 400);
  }
});

test('full authorization code + PKCE flow unlocks MCP and refreshes', async () => {
  const client_id = await register();
  const consent = await call(
    '/authorize?' + new URLSearchParams(authParams(client_id)),
  );
  assert.equal(consent.status, 200);
  assert.match(await consent.text(), /ChatGPT/);

  const wrong = await call(
    '/authorize',
    form({ ...authParams(client_id), action: 'allow', password: 'nope' }),
  );
  assert.equal(wrong.status, 401);

  const allowed = await call(
    '/authorize',
    form({
      ...authParams(client_id),
      action: 'allow',
      password: process.env.CALENDAR_PASSWORD,
    }),
  );
  assert.equal(allowed.status, 302);
  const back = new URL(allowed.headers.get('location'));
  assert.equal(back.origin + back.pathname, redirect);
  assert.equal(back.searchParams.get('state'), 'xyz');
  const code = back.searchParams.get('code');

  const badPkce = await call(
    '/token',
    form({
      grant_type: 'authorization_code',
      code,
      client_id,
      redirect_uri: redirect,
      code_verifier: 'wrong',
    }),
  );
  assert.equal(badPkce.status, 400);

  const tokenResponse = await call(
    '/token',
    form({
      grant_type: 'authorization_code',
      code,
      client_id,
      redirect_uri: redirect,
      code_verifier: verifier,
    }),
  );
  assert.equal(tokenResponse.status, 200);
  const tokens = await tokenResponse.json();
  assert.equal(tokens.token_type, 'Bearer');

  const mcp = await call('/mcp', {
    method: 'POST',
    body: listCall,
    headers: { authorization: 'Bearer ' + tokens.access_token },
  });
  assert.equal(mcp.status, 200);
  assert.equal(
    JSON.parse((await mcp.json()).result.content[0].text).entries.length,
    7,
  );

  // Tokens of one kind can't be used as another.
  for (const fake of [tokens.refresh_token, code, client_id])
    assert.equal(
      (
        await call('/mcp', {
          method: 'POST',
          body: listCall,
          headers: { authorization: 'Bearer ' + fake },
        })
      ).status,
      401,
    );

  const refreshed = await call(
    '/token',
    form({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id,
    }),
  );
  assert.equal(refreshed.status, 200);
  assert.ok((await refreshed.json()).access_token);
});

test('deny and unregistered redirects never issue a code', async () => {
  const client_id = await register();
  const denied = await call(
    '/authorize',
    form({ ...authParams(client_id), action: 'deny' }),
  );
  assert.equal(
    new URL(denied.headers.get('location')).searchParams.get('error'),
    'access_denied',
  );
  const hijack = await call(
    '/authorize?' +
      new URLSearchParams({
        ...authParams(client_id),
        redirect_uri: 'https://attacker.example/cb',
      }),
  );
  assert.equal(hijack.status, 400);
  const forged = await call(
    '/authorize?' + new URLSearchParams(authParams('abc.def')),
  );
  assert.equal(forged.status, 400);
});
