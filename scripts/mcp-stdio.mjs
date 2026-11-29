// Local MCP and browser preview share .sites-runtime/calendar.sqlite.
import { createInterface } from 'node:readline';
import { openDatabase } from './local-db.mjs';
import { handleMcp } from '../dist/server/index.js';
const db = openDatabase();
for await (const line of createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
})) {
  if (!line.trim()) continue;
  try {
    const result = await handleMcp(JSON.parse(line), db, 'local-artist');
    if (result) process.stdout.write(JSON.stringify(result) + '\n');
  } catch {
    process.stdout.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Invalid JSON' },
      }) + '\n',
    );
  }
}
db.close();
