// 인터넷이 없어도 앱이 열리게 화면 파일을 기기에 둔다. 메모는 여기서 다루지 않는다(src/device.js).
// 새 버전이 막히지 않게: 첫 화면(index.html)은 늘 서버에서 먼저 받고, 못 받을 때만 기기 것을 쓴다.
// js·css 는 주소의 ?v= 가 내용의 지문이라 기기 것을 바로 쓴다. 새 첫 화면은 거기 적힌 파일을 다 받은 뒤에만 기기에 넣어서, 반쪽짜리 새 버전으로 열리지 않는다.
const CACHE = 'notepia-app', HOME = new URL('./', self.location).href, WAIT = 4000;
const EXTRA = ['icon.svg', 'img/logo-dark-360.png', 'img/logo-light-360.png', 'img/taloric.svg', 'img/taloric-think.png'];
const at = (p) => new URL(p, HOME).href;

// 지문이 맞는 파일만 넣는다. 배포 도중에 받은 다른 버전이 새 주소로 굳지 않게
async function matches(url, res) {
  const v = new URL(url).searchParams.get('v'); if (!v || !self.crypto.subtle) return true;
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.arrayBuffer()));
  return [...sum].map((b) => b.toString(16).padStart(2, '0')).join('').startsWith(v);
}
async function add(cache, url) {
  const old = await cache.match(url); if (old) return old;
  const res = await fetch(url); if (!res.ok || !(await matches(url, res.clone()))) throw new Error('받지 못함: ' + url);
  await cache.put(url, res.clone()); return res;
}
async function store(res) {
  const html = await res.clone().text(), urls = [...html.matchAll(/(?:src|href)="([^":]+\?v=\w+)"/g)].map((m) => at(m[1]));
  const langs = new Map([...((/data-langs="([^"]*)"/.exec(html) || [])[1] || '').matchAll(/(\w+):(\w+)/g)].map(([, code, v]) => [code, at('dist/lang/' + code + '.js?v=' + v)]));   // 번역 파일은 쓰던 언어 것만 새로 받는다. 처음 것은 화면(src/shell.js)이 넣는다
  if (!urls.some((u) => u.includes('dist/app.js'))) return;   // 우리 화면이 아니다(안내 화면 등)
  const cache = await caches.open(CACHE);
  for (const q of await cache.keys()) { const m = /dist\/lang\/(\w+)\.js/.exec(q.url); if (m && langs.has(m[1])) await add(cache, langs.get(m[1])); }
  for (const [i, r] of (await Promise.all(urls.map((u) => add(cache, u)))).entries()) {
    if (!urls[i].includes('.css')) continue;
    const fonts = [...(await r.clone().text()).matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)].map((m) => new URL(m[1], urls[i]).href);
    await Promise.allSettled([...fonts, ...EXTRA.map(at)].map((u) => add(cache, u)));
  }
  await cache.put(HOME, res);
  for (const q of await cache.keys()) if (q.url.includes('?v=') && !urls.includes(q.url) && ![...langs.values()].includes(q.url) && !q.url.includes('dist/export.js')) await cache.delete(q);   // 지난 버전
}
let last = Promise.resolve();
const keep = (res) => (last = last.then(() => store(res)).catch(() => {}));
const late = (ms) => new Promise((_, no) => setTimeout(() => no(new Error('늦음')), ms));

async function home(e) {
  const open = e.request.mode === 'navigate';
  const net = fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin', redirect: 'manual' }).then((res) => {
    if (res.status >= 500) throw new Error('서버 오류');
    const saved = res.ok ? keep(res.clone()) : null; if (saved) e.waitUntil(saved);
    return open ? res : Promise.resolve(saved).then(() => res);   // 새 버전 확인(freshen)에는 다 받은 뒤에 답한다. 그래야 바로 다시 열어도 새 버전이다
  });
  e.waitUntil(net.catch(() => {}));
  const old = await (await caches.open(CACHE)).match(HOME);
  if (!old || !open) return net;
  return Promise.race([net, late(WAIT)]).catch(() => old);
}
async function file(e) {
  const cache = await caches.open(CACHE), url = e.request.url, old = await cache.match(url);
  if (!old && url.includes('dist/export.js')) for (const q of await cache.keys()) if (q.url.includes('dist/export.js')) await cache.delete(q);   // 내보내기는 처음 쓸 때 받고, 새 버전을 받을 때 지난 것을 지운다
  if (url.includes('?v=')) return old || add(cache, url).catch(() => fetch(e.request));
  const net = fetch(e.request).then((res) => { if (res.status === 200) e.waitUntil(cache.put(url, res.clone()).catch(() => {})); return res; });
  if (!old) return net;
  e.waitUntil(net.catch(() => {}));
  return Promise.race([net, late(WAIT)]).catch(() => old);
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(fetch(HOME, { cache: 'no-cache' }).then((r) => (r.ok ? store(r) : null))); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || !u.href.startsWith(HOME) || q.headers.has('range')) return;
  if (u.origin + u.pathname === HOME || u.href.startsWith(HOME + 'index.html')) e.respondWith(home(e));
  else if (q.mode !== 'navigate') e.respondWith(file(e));
});
