// node server/build.mjs [놓을 곳] → 연결된 앱이 부르는 메모 API 한 파일. taloric 저장소의 worker/knowledge/notepia.js 로 옮기면 Worker 가 자동으로 올라간다.
import { build } from 'esbuild';
const out = process.argv[2] || 'server/dist/notepia.js';
await build({ entryPoints: ['server/api.js'], bundle: true, minify: true, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], conditions: ['import'], target: 'es2022', outfile: out, legalComments: 'eof',
  banner: { js: '// 만들어진 파일. 고치려면 notepia 저장소의 server/ 를 고치고 `node server/build.mjs` 로 다시 만든다.' },
  plugins: [{ name: 'no-katex', setup(b) { b.onResolve({ filter: /^katex/ }, () => ({ path: 'katex', namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export default {}' })); } }] });   // 수식을 그리지는 않는다
console.log(out);
