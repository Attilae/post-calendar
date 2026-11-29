import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../scripts/local-db.mjs';

process.env.CALENDAR_PASSWORD = 'correct horse battery staple';
process.env.SESSION_SECRET = 'x'.repeat(48);
process.env.MCP_TOKEN = 'mcp-test-token';
const { default: handler, useDatabase } =
  await import('../.vercel/output/functions/index.func/index.js');
useDatabase(openDatabase(':memory:'));
const base = 'https://calendar.example';
const call = (path, init = {}) => handler(new Request(base + path, init));
const login = (password) =>
  call('/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      origin: base,
    },
    body: new URLSearchParams({ password }),
  });

test('unauthenticated browsers are sent to the login page', async () => {
  const home = await call('/');
  assert.equal(home.status, 302);
  assert.equal(home.headers.get('location'), base + '/login');
  const api = await call('/api/entries');
  assert.equal(api.status, 401);
  assert.equal((await api.json()).signIn, '/login');
  assert.equal((await call('/login')).status, 200);
});

test('wrong password and forged cookies are rejected', async () => {
  assert.equal((await login('nope')).status, 401);
  const forged = await call('/api/entries', {
    headers: { cookie: 'qs_session=9999999999.AAAA' },
  });
  assert.equal(forged.status, 401);
  const spoofed = await call('/api/entries', {
    headers: { 'oai-authenticated-user-id': 'someone' },
  });
  assert.equal(spoofed.status, 401);
});

test('password login sets a secure session that unlocks the API', async () => {
  const response = await login(process.env.CALENDAR_PASSWORD);
  assert.equal(response.status, 303);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  const session = cookie.split(';')[0];
  const api = await call('/api/entries', { headers: { cookie: session } });
  assert.equal(api.status, 200);
  assert.equal((await api.json()).entries.length, 7);
  assert.equal((await call('/', { headers: { cookie: session } })).status, 200);
});

test('hosted MCP requires the bearer token', async () => {
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'list_calendar_entries', arguments: {} },
  });
  const denied = await call('/mcp', { method: 'POST', body });
  assert.equal(denied.status, 401);
  const ok = await call('/mcp', {
    method: 'POST',
    body,
    headers: { authorization: 'Bearer mcp-test-token' },
  });
  const result = await ok.json();
  assert.equal(result.result.isError, undefined);
  assert.equal(JSON.parse(result.result.content[0].text).entries.length, 7);
});
