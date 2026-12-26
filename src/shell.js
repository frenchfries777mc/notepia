// 설치한 앱(Tauri)과 웹이 다른 곳만 모은다: 바깥 링크 열기, Google 로그인 돌아오기, 닫기 전에 저장.
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';

export const inApp = isTauri();
export const LOGIN_URL = 'notepia://login';
// 앱 안의 주소는 남에게 보낼 수 없으므로 공유 링크는 웹 주소로 만든다.
export const webBase = inApp ? 'https://notepia.frenchfries777.com/' : location.origin + location.pathname;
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
