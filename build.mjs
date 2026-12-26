// node build.mjs → dist/app.js, dist/app.css, dist/*.woff2, dist/pdf(PDF 를 읽을 때만 불러온다). 깃허브 페이지는 빌드 없이 올리므로 dist 도 커밋한다.
import { build } from 'esbuild';
import { cpSync, readdirSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
await build({ entryPoints: { app: 'src/main.js' }, bundle: true, minify: true, format: 'iife', target: ['es2022', 'safari16'], outdir: 'dist', legalComments: 'eof', assetNames: '[name]',
  loader: { '.woff2': 'file' }, plugins: [{ name: 'woff2-only', setup(b) { b.onResolve({ filter: /\.(woff|ttf)$/ }, () => ({ path: 'x', external: true })); } }] });
const pdf = 'node_modules/pdfjs-dist/';
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync(pdf + 'legacy/build/' + f, 'dist/pdf/' + f);
for (const f of readdirSync(pdf + 'cmaps')) if (/^(KSC|UniKS|Adobe-Korea1)/.test(f)) cpSync(pdf + 'cmaps/' + f, 'dist/pdf/cmaps/' + f);   // 글꼴을 담지 않은 한글 PDF
for (const f of readdirSync(pdf + 'wasm')) if (!f.startsWith('qcms')) cpSync(pdf + 'wasm/' + f, 'dist/pdf/wasm/' + f);   // 스캔한 PDF 의 JPEG 2000 그림
cpSync(pdf + 'LICENSE', 'dist/pdf/LICENSE');
