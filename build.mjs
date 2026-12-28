// node build.mjs → dist/app.js, dist/app.css, dist/*.woff2, dist/pdf(PDF 를 읽을 때만 불러온다). 깃허브 페이지는 빌드 없이 올리므로 dist 도 커밋한다.
import { build } from 'esbuild';
import { pages } from './pages/build.mjs';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
const ver = (f) => createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 10), target = ['es2022', 'safari16'];
// 내보내기: 처음 쓸 때만 불러온다. PDF 에 넣을 수식 글꼴은 TTF 로 따로 둔다
await build({ entryPoints: { export: 'src/export/index.js' }, bundle: true, minify: true, format: 'esm', target, outdir: 'dist', legalComments: 'eof', loader: { '.css': 'text' } });
for (const f of readdirSync('node_modules/katex/dist/fonts')) if (f.endsWith('.ttf')) cpSync('node_modules/katex/dist/fonts/' + f, 'dist/export/' + f);
await build({ entryPoints: { app: 'src/start.js' }, bundle: true, minify: true, format: 'iife', target, define: { EXPORT_VERSION: JSON.stringify(ver('dist/export.js')) }, outdir: 'dist', legalComments: 'eof', assetNames: '[name]',
  loader: { '.woff2': 'file' }, plugins: [{ name: 'woff2-only', setup(b) { b.onResolve({ filter: /\.(woff|ttf)$/ }, () => ({ path: 'x', external: true })); } }] });
const pdf = 'node_modules/pdfjs-dist/';
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync(pdf + 'legacy/build/' + f, 'dist/pdf/' + f);
for (const f of readdirSync(pdf + 'cmaps')) if (/^(KSC|UniKS|Adobe-Korea1)/.test(f)) cpSync(pdf + 'cmaps/' + f, 'dist/pdf/cmaps/' + f);   // 글꼴을 담지 않은 한글 PDF
for (const f of readdirSync(pdf + 'wasm')) if (!f.startsWith('qcms')) cpSync(pdf + 'wasm/' + f, 'dist/pdf/wasm/' + f);   // 스캔한 PDF 의 JPEG 2000 그림
cpSync(pdf + 'LICENSE', 'dist/pdf/LICENSE');
// 번역: src/lang/<언어>.json → dist/lang/<언어>.js. 빠진 글은 영어로 채운다(test/lang.mjs 가 빠진 것을 잡는다)
mkdirSync('dist/lang');
const words = (code) => JSON.parse(readFileSync('src/lang/' + code + '.json', 'utf8')), en = words('en'), codes = readdirSync('src/lang').map((f) => f.slice(0, -5)).sort();
for (const code of codes) writeFileSync('dist/lang/' + code + '.js', 'globalThis.NotepiaLang=' + JSON.stringify({ code, text: { ...en, ...words(code) } }) + ';\n');
pages();
// 도메인 설정이 js·css 를 브라우저에 4시간 보관하게 한다. 내용이 바뀌면 주소도 바뀌게 해서 새 버전이 바로 보이게 한다(html 은 늘 새로 확인한다)
for (const page of ['index.html', 'mcp.html', 'privacy.html', 'developers.html']) writeFileSync(page, readFileSync(page, 'utf8').replace(/((?:src|href)=")(dist\/app\.css|dist\/app\.js|theme\.js|lang\.js|developers\.css)(?:\?v=\w+)?"/g, (_, a, f) => a + f + '?v=' + ver(f) + '"')
  .replace(/data-langs="[^"]*"/, 'data-langs="' + codes.map((code) => code + ':' + ver('dist/lang/' + code + '.js')).join(' ') + '"'));
