import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './local-db.mjs';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
const { default: worker } = await import('../dist/server/index.js');
const db = openDatabase();
const port = Number(process.env.PORT || 4188);
const server = createServer(async (req, res) => {
  try {
    // Local development is loopback-only; do not trust incoming identity headers.
    if (
      !['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)
    ) {
      res.writeHead(403);
      res.end('Invalid host');
      return;
    }
    const origin = req.headers.origin;
    if (
      origin &&
      !['http://127.0.0.1:' + port, 'http://localhost:' + port].includes(origin)
    ) {
      res.writeHead(403);
      res.end('Invalid origin');
      return;
    }
    const chunks = [];
    let length = 0;
    for await (const c of req) {
      length += c.length;
      if (length > 32000) {
        res.writeHead(413);
        res.end('Too large');
        return;
      }
      chunks.push(c);
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers))
      if (typeof v === 'string' && !k.startsWith('oai-')) headers.set(k, v);
    headers.set('oai-authenticated-user-id', 'local-artist');
    const request = new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method)
        ? undefined
        : Buffer.concat(chunks),
    });
    const response = await worker.fetch(request, { DB: db });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(e);
    res.writeHead(500);
    res.end('Calendar request failed');
  }
});
server.listen(port, '127.0.0.1', () =>
  console.log(`Quiet Signal: http://127.0.0.1:${port}`),
);
process.on('SIGINT', () =>
  server.close(() => {
    db.close();
    process.exit(0);
  }),
);

server.on('error', (error) => {
  console.error(`Could not open the local calendar: ${error.message}`);
  db.close();
  process.exitCode = 1;
});
