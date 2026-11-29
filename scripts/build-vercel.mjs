// Emits a Vercel Build Output API bundle (.vercel/output) after scripts/build.mjs.
// One Edge Function serves the UI, /api/entries, /login and the hosted /mcp endpoint.
import { build } from 'esbuild';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const out = '.vercel/output';
const fn = `${out}/functions/index.func`;
await rm(out, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await build({
  entryPoints: ['server/vercel.ts'],
  bundle: true,
  outfile: `${fn}/index.js`,
  format: 'esm',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  conditions: ['edge-light', 'worker', 'browser', 'import', 'default'],
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
});
await writeFile(
  `${fn}/.vc-config.json`,
  JSON.stringify({ runtime: 'edge', entrypoint: 'index.js' }, null, 2),
);
await writeFile(
  `${out}/config.json`,
  JSON.stringify(
    { version: 3, routes: [{ src: '/(.*)', dest: '/index' }] },
    null,
    2,
  ),
);
console.log('Vercel output ready in .vercel/output');
