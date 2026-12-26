// node build.mjs → dist/app.js, dist/app.css, dist/*.woff2. 깃허브 페이지는 빌드 없이 올리므로 dist 도 커밋한다.
import { build } from 'esbuild';
import { rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
await build({ entryPoints: { app: 'src/main.js' }, bundle: true, minify: true, format: 'iife', target: ['es2022', 'safari16'], outdir: 'dist', legalComments: 'eof', assetNames: '[name]',
  loader: { '.woff2': 'file' }, plugins: [{ name: 'woff2-only', setup(b) { b.onResolve({ filter: /\.(woff|ttf)$/ }, () => ({ path: 'x', external: true })); } }] });
