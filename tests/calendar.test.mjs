import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import worker, { handleMcp } from '../dist/server/index.js';
import { openDatabase } from '../scripts/local-db.mjs';
import {
  entrySchema,
  calendarDays,
  initialEntries,
} from '../.sites-runtime/calendar.mjs';
const db = openDatabase(':memory:');
const user = 'test-artist';
const headers = {
  'oai-authenticated-user-id': user,
  'Content-Type': 'application/json',
};
async function api(method = 'GET', body, owner = user, extra = {}) {
  const response = await worker.fetch(
    new Request('https://calendar.example/api/entries', {
      method,
      headers: { ...headers, 'oai-authenticated-user-id': owner, ...extra },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { DB: db },
  );
  return { status: response.status, data: await response.json() };
}
const rpc = (name, args = {}, owner = user) =>
  handleMcp(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    },
    db,
    owner,
  );
const content = (response) => JSON.parse(response.result.content[0].text);

test('validates real dates, local time, required title and safe reference links', () => {
  const { id, ...entry } = initialEntries[0];
  assert.equal(entrySchema.safeParse(entry).success, true);
  for (const change of [
    { date: '2026-02-30' },
    { time: '24:00' },
    { title: '  ' },
    { link: 'javascript:alert(1)' },
    { duration: -1 },
    { extra: 'no' },
  ])
    assert.equal(entrySchema.safeParse({ ...entry, ...change }).success, false);
  assert.equal(calendarDays('2026-11')[0], '2026-10-26');
  assert.equal(calendarDays('2026-12').length, 42);
});
test('keeps unscheduled ideas without a date and schedules them later', async () => {
  const { id, ...template } = initialEntries[0];
  const created = await api('POST', {
    ...template,
    title: 'Someday idea',
    date: null,
  });
  assert.equal(created.status, 200);
  assert.equal(created.data.date, null);
  const listed = (await api()).data.entries;
  assert.equal(listed.at(-1).id, created.data.id);
  const scheduled = await api('PATCH', {
    id: created.data.id,
    version: 1,
    changes: { date: '2026-12-20' },
  });
  assert.equal(scheduled.data.date, '2026-12-20');
  const back = await api('PATCH', {
    id: created.data.id,
    version: 2,
    changes: { date: null },
  });
  assert.equal(back.data.date, null);
  await api('DELETE', { id: created.data.id, version: 3 });
});
test('rejects unauthenticated and cross-origin writes', async () => {
  assert.equal((await api('GET', undefined, '')).status, 401);
  assert.equal(
    (await api('POST', {}, user, { origin: 'https://elsewhere.example' }))
      .status,
    403,
  );
  assert.equal(
    (await rpc('list_calendar_entries', {}, null)).result.isError,
    true,
  );
});
test('seeds once and preserves the immediate Reel and Story plans', async () => {
  const first = await api();
  const second = await api();
  assert.equal(first.data.entries.length, 7);
  assert.equal(second.data.entries.length, 7);
  const reel = first.data.entries.find((e) => e.id === 'visual-nov27');
  assert.equal(reel.duration, 75);
  assert.equal(reel.date, '2026-11-27');
  assert.equal(reel.format, 'Reel');
  const story = first.data.entries.find((e) => e.id === 'recommendation-dec03');
  assert.equal(story.date, '2026-12-03');
  assert.equal(story.format, 'Story');
});
test('browser and MCP share CRUD, reject stale edits and isolate users', async () => {
  const { id, ...template } = initialEntries[0];
  const created = await api('POST', { ...template, title: 'Integration test' });
  assert.equal(created.status, 200);
  const entry = created.data;
  assert.equal(
    content(await rpc('list_calendar_entries')).entries.some(
      (e) => e.id === entry.id,
    ),
    true,
  );
  const edited = content(
    await rpc('update_calendar_entry', {
      id: entry.id,
      version: entry.version,
      changes: { date: '2026-12-05', format: 'Story', notes: 'Moved by MCP' },
    }),
  );
  assert.equal(edited.version, 2);
  assert.equal(edited.date, '2026-12-05');
  const browserRead = (await api()).data.entries.find((e) => e.id === entry.id);
  assert.equal(browserRead.notes, 'Moved by MCP');
  assert.equal(
    (
      await api('PATCH', {
        id: entry.id,
        version: 1,
        changes: { title: 'stale' },
      })
    ).status,
    409,
  );
  assert.equal(
    (await api('DELETE', { id: entry.id, version: 2 }, 'another-user')).status,
    409,
  );
  assert.equal(
    (await api('GET', undefined, 'another-user')).data.entries.some(
      (e) => e.id === entry.id,
    ),
    false,
  );
  assert.equal(
    (await rpc('delete_calendar_entry', { id: entry.id, version: 2 })).result
      .isError,
    undefined,
  );
  assert.equal(
    (await api()).data.entries.some((e) => e.id === entry.id),
    false,
  );
});
test('deleted seed entries stay deleted', async () => {
  assert.equal(
    (await api('DELETE', { id: 'photo-dec01', version: 1 })).status,
    200,
  );
  assert.equal(
    (await api()).data.entries.some((e) => e.id === 'photo-dec01'),
    false,
  );
});
test('MCP discovery, tool schemas, legacy initialization and errors', async () => {
  const discover = await handleMcp(
    { jsonrpc: '2.0', id: 1, method: 'server/discover' },
    db,
    null,
  );
  assert.ok(discover.result.supportedVersions.includes('2026-07-28'));
  const tools = await handleMcp(
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    db,
    null,
  );
  assert.equal(tools.result.tools.length, 4);
  assert.equal((await rpc('nonexistent')).result.isError, true);
  assert.equal((await rpc('create_calendar_entry', {})).result.isError, true);
  assert.equal(
    (
      await handleMcp(
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'initialize',
          params: { protocolVersion: '2025-03-26' },
        },
        db,
        null,
      )
    ).result.protocolVersion,
    '2025-03-26',
  );
});
test('built worker serves the UI and client assets', async () => {
  for (const path of ['/', '/assets/app.js', '/assets/app.css']) {
    const response = await worker.fetch(
      new Request('https://calendar.example' + path, { headers }),
      { DB: db },
    );
    assert.equal(response.status, 200);
    assert.ok((await response.text()).length > 100);
  }
});
test('stdio transport emits valid MCP JSON without logging on stdout', () => {
  const input =
    [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' },
      },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ]
      .map((x) => JSON.stringify(x))
      .join('\n') + '\n';
  const result = spawnSync(process.execPath, ['scripts/mcp-stdio.mjs'], {
    input,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(lines.length, 2);
  assert.equal(lines[1].result.tools.length, 4);
});
