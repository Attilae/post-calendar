import { build } from 'esbuild';
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
await mkdir('.sites-runtime', { recursive: true });
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
const result = await build({
  entryPoints: ['app/page.tsx'],
  bundle: true,
  write: false,
  outdir: '.sites-runtime/client',
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'eof',
});
const js = result.outputFiles.find((f) => f.path.endsWith('.js')).text;
const css = result.outputFiles.find((f) => f.path.endsWith('.css')).text;
const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Quiet Signal — Content Calendar</title><meta name="description" content="A little space to plan what you share."><link rel="stylesheet" href="/assets/app.css"></head><body><div id="root"></div><script type="module" src="/assets/app.js"></script></body></html>';
await writeFile(
  '.sites-runtime/assets.ts',
  `export const js=${JSON.stringify(js)};\nexport const css=${JSON.stringify(css)};\nexport const html=${JSON.stringify(html)};\n`,
);
await build({
  entryPoints: ['server/worker.ts'],
  bundle: true,
  outfile: 'dist/server/index.js',
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'eof',
});
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await cp('drizzle', 'dist/.openai/drizzle', { recursive: true });
await build({
  entryPoints: ['lib/calendar.ts'],
  bundle: true,
  outfile: '.sites-runtime/calendar.mjs',
  format: 'esm',
  platform: 'node',
  target: 'es2022',
});
console.log(
  `Built calendar: ${Math.round(js.length / 1024)} KB client JS; ${Math.round(css.length / 1024)} KB CSS. Worker and migrations ready.`,
);
