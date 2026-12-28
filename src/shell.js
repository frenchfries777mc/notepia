// 설치한 앱(Tauri)은 https://notepia.frenchfries777.com 을 그대로 연다. 그래서 탈로릭 AI 가 웹과 똑같이 받아 준다.
// 설치한 앱과 웹이 다른 곳만 모은다: 바깥 링크 열기, Google 로그인 돌아오기, 닫기 전에 저장.
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';

export const inApp = isTauri();
export const LOGIN_URL = 'notepia://login';
export const webBase = location.origin + location.pathname;
export const openOutside = (url) => openUrl(url);

// Google 은 앱 안의 창에서 하는 로그인을 막는다. 기본 브라우저에서 로그인하고 notepia://login?code=… 로 돌아온다.
// 코드는 이 기기에 저장된 PKCE 짝이 있어야만 쓸 수 있어서, 다른 앱이나 링크가 보낸 코드로는 로그인되지 않는다.
export function loginCode(url) {
  try { const u = new URL(url); return u.protocol === 'notepia:' && (u.host || u.pathname.replace(/^\/+/, '')) === 'login' ? u.searchParams.get('code') : null; } catch (e) { return null; }
}
export async function onLoginCode(use) {
  if (!inApp) return;
  let last = '';
  const take = (urls) => { for (const url of urls || []) { const code = loginCode(url); if (code && code !== last) { last = code; use(code); } } };
  await onOpenUrl(take); take(await getCurrent());
}

export async function beforeClose(save) {
  if (!inApp || /android|iphone|ipad/i.test(navigator.userAgent)) return;
  const win = getCurrentWindow();
  await win.onCloseRequested(async (e) => {
    const job = save(); if (!job) return;
    e.preventDefault();
    await Promise.race([job.catch(() => {}), new Promise((r) => setTimeout(r, 3000))]);   // 연결이 끊겨도 3초 뒤에는 닫힌다
    await win.destroy();
  });
}
if (inApp) window.open = (url) => { if (/^(https?|mailto|tel):/i.test(String(url))) openOutside(String(url)); return null; };   // 메모 속 링크

// 만든 파일을 기기에 저장한다. 저장했으면 true, 그만두었으면 false, 저장 기능이 없는 예전 앱이면 'old'
export async function saveFile(name, blob, onTap) {
  if (inApp) {
    let path;
    try { path = await save({ defaultPath: name, filters: [{ name: name.split('.').pop().toUpperCase(), extensions: [name.split('.').pop()] }] }); } catch (e) { if (!/windows/i.test(navigator.userAgent)) return 'old'; }   // 예전 윈도우 앱은 아래처럼 받을 수 있다
    if (path) { await writeFile(path, new Uint8Array(await blob.arrayBuffer())); return true; }
    if (path === null) return false;
  }
  const file = new File([blob], name, { type: blob.type });
  if (navigator.standalone && navigator.canShare && navigator.canShare({ files: [file] })) {   // 홈 화면에 추가한 아이패드·아이폰에는 내려받기가 없다
    return new Promise((res) => onTap(() => navigator.share({ files: [file] }).then(() => res(true), (e) => { if (e.name !== 'AbortError') console.warn(e); })));
  }
  const a = document.createElement('a'), url = URL.createObjectURL(blob);
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

// 열어 둔 탭도 돌아왔을 때 새 버전이 나와 있으면 다시 연다. 쓰던 것이 있으면(idle 이 거짓이면) 다음에 한다
const APP = /dist\/app\.js\?v=(\w+)/, mine = (APP.exec((document.querySelector('script[src*="dist/app.js"]') || {}).src) || [])[1];
let checked = 0;
// 쓰는 언어의 번역 파일을 기기에 둔다(인터넷이 없어도 이 언어로 열리게). 그만 쓰는 언어 것은 치운다
async function keepLang() {
  const tag = document.querySelector('script[src*="dist/lang/"]'); if (!('caches' in window)) return;
  await navigator.serviceWorker.ready; const box = await caches.open('notepia-app');
  if (tag && !(await box.match(tag.src))) await box.add(tag.src);
  for (const q of await box.keys()) if (q.url.includes('dist/lang/') && !(tag && q.url.split('?')[0] === tag.src.split('?')[0])) await box.delete(q);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(keepLang).catch(() => {});   // 인터넷이 없어도 열리게
export async function freshen(idle) {
  if (!mine || Date.now() - checked < 30000) return;
  checked = Date.now();
  try {
    const r = await fetch(location.pathname, { cache: 'no-cache' }), v = r.ok && (APP.exec(await r.text()) || [])[1];
    if (!v || v === mine || !idle() || sessionStorage.getItem('notepia.v') === v) return;   // 같은 버전으로 두 번 다시 열지 않는다
    sessionStorage.setItem('notepia.v', v); location.reload();
  } catch (e) { /* 끊겨 있으면 다음에 */ }
}
