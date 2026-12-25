// node build.mjs → dist/app.js, dist/app.css, dist/*.woff2. 깃허브 페이지는 빌드 없이 올리므로 dist 도 커밋한다.
import { build } from 'esbuild';
import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
await build({ entryPoints: { app: 'src/main.js' }, bundle: true, minify: true, format: 'iife', target: ['es2022', 'safari16'], outdir: 'dist', legalComments: 'eof', assetNames: '[name]',
  loader: { '.woff2': 'file' }, plugins: [{ name: 'woff2-only', setup(b) { b.onResolve({ filter: /\.(woff|ttf)$/ }, () => ({ path: 'x', external: true })); } }] });

// 설치하는 앱에 넣을 폴더(www). 앱 창이 바깥 기능을 부르는 주소(ipc)만 CSP 에 더한다.
rmSync('www', { recursive: true, force: true }); mkdirSync('www');
for (const f of ['dist', 'theme.js', 'icon.svg']) cpSync(f, 'www/' + f, { recursive: true });
const page = readFileSync('index.html', 'utf8'), app = page.replace("connect-src 'self'", "connect-src 'self' ipc: http://ipc.localhost");
if (app === page) throw new Error('index.html 의 CSP 를 찾지 못했어요');
writeFileSync('www/index.html', app);
