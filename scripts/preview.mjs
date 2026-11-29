// UI-only inspection file. Uses in-memory data, separate from the real calendar.
import { writeFile } from 'node:fs/promises';
import worker from '../dist/server/index.js';
import { initialEntries } from '../.sites-runtime/calendar.mjs';
const [html, js, css] = await Promise.all(
  ['/', '/assets/app.js', '/assets/app.css'].map(async (path) =>
    (
      await worker.fetch(
        new Request('https://calendar.example' + path, {
          headers: { 'oai-authenticated-user-id': 'preview' },
        }),
        {},
      )
    ).text(),
  ),
);
const mock = `let data=${JSON.stringify(initialEntries.map((e) => ({ ...e, version: 1, updatedAt: new Date().toISOString() })))};window.fetch=async(url,opts={})=>{const input=opts.body?JSON.parse(opts.body):null;if(opts.method==='POST')data.push({...input,id:crypto.randomUUID(),version:1});if(opts.method==='PATCH')data=data.map(e=>e.id===input.id?{...e,...input.changes,version:e.version+1}:e);if(opts.method==='DELETE')data=data.filter(e=>e.id!==input.id);return new Response(JSON.stringify({entries:data}),{status:200});};`;
const page = html
  .replace(
    '<link rel="stylesheet" href="/assets/app.css">',
    () => `<style>${css}</style>`,
  )
  .replace(
    '<script type="module" src="/assets/app.js"></script>',
    () =>
      `<script>${mock}</script><script type="module">${js.replaceAll('</script', '<\\/script')}</script>`,
  )
  .replace(
    '<body>',
    '<body><div style="padding:6px;text-align:center;background:#3b3426;color:#e8d4a9;font:11px monospace">UI preview · sample data · changes are not saved</div>',
  );
await writeFile('.sites-runtime/preview.html', page);
console.log('UI preview written.');
