// 빠른 메모의 설정과, 큰 창과 작은 창 사이의 신호. 단축키와 트레이는 PC 앱(src-tauri/src/quick.rs)이 맡고, 그 기능이 없는 예전 앱과 웹에서는 아무것도 보이지 않는다.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { h, icon, toast, dialog } from './dom.js';
import { tr } from './i18n.js';
import { inApp } from './shell.js';

const mac = /mac/i.test(navigator.userAgent), wire = inApp && 'BroadcastChannel' in window ? new BroadcastChannel('notepia.list') : null;
export const listChanged = () => { if (wire) wire.postMessage(1); };

const MODS = mac ? [['ctrlKey', 'Control', '⌃'], ['altKey', 'Alt', '⌥'], ['shiftKey', 'Shift', '⇧'], ['metaKey', 'Super', '⌘']] : [['ctrlKey', 'Control', 'Ctrl'], ['altKey', 'Alt', 'Alt'], ['shiftKey', 'Shift', 'Shift'], ['metaKey', 'Super', 'Win']];
const NAMES = { Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
// 누른 키 → { keys: 앱에 등록할 글, label: 보일 글 }. 아직 단축키가 아니면 null, 단축키로 쓸 수 없으면 false.
// 복사 같은 흔한 단축키를 온 컴퓨터에서 막지 않게 Ctrl, Alt, Shift, Win 가운데 둘은 함께 눌러야 한다
export function shortcut(e) {
  if (/^(Control|Alt|Shift|Meta|OS|AltGraph)/.test(e.key) || !e.code) return null;
  const letter = e.keyCode >= 65 && e.keyCode <= 90 ? String.fromCharCode(e.keyCode) : null;   // 자판 배열(AZERTY 등)대로 적힌 글자
  const code = letter && !mac ? 'Key' + letter : e.code, mods = MODS.filter(([k]) => e[k]);   // 윈도우는 글자로, 맥은 자리로 단축키를 받는다
  if (mods.length < 2 || !(code in NAMES || /^(Key[A-Z]|Digit\d|F\d{1,2}|Space)$/.test(code))) return false;
  const name = NAMES[code] || letter || code.replace(/^(Key|Digit)/, '');
  return { keys: [...mods.map((m) => m[1]), code].join('+'), label: [...mods.map((m) => m[2]), name].join(mac ? '' : '+') };
}

export async function quickNote({ before, refresh }) {
  if (!inApp || /android|iphone|ipad/i.test(navigator.userAgent)) return;
  const set = (change) => invoke('quick_set', { change }); let now;
  try { now = await set({ words: [tr('빠른 메모'), tr('Notepia 열기'), tr('끝내기|앱')] }); } catch (e) { return; }
  const hint = h('span', { class: 'keys dim' }), draw = () => { hint.textContent = now.on && now.live ? now.label : ''; }; draw();
  before.before(h('button', { type: 'button', class: 'cx-row quick-row', onclick: () => box() }, icon('quick'), h('span', {}, tr('빠른 메모')), hint));
  if (wire) wire.onmessage = () => refresh();
  await listen('quick-goto', async ({ payload }) => { if (!/^#\/n\/[0-9a-f-]{36}$/.test(payload)) return; await refresh(); location.hash = payload; });

  function box() {
    const err = h('p', { class: 'error', role: 'alert' }), TAKEN = tr('다른 앱이 쓰는 단축키예요. 다른 것으로 정해 주세요.');
    const on = h('input', { type: 'checkbox', checked: now.on, onchange: () => change({ on: on.checked }) }), boot = h('input', { type: 'checkbox', checked: now.boot, onchange: () => change({ boot: boot.checked }) });
    const keys = h('button', { type: 'button', class: 'keys', onclick: () => { wait = !wait; err.textContent = ''; show(); }, onblur: () => { wait = false; show(); } });
    let wait = false;
    const show = () => { on.checked = now.on; boot.checked = now.boot; boot.disabled = keys.disabled = !now.on; keys.textContent = wait ? tr('새 단축키 누르기') : now.label; if (now.on && !now.live && !err.textContent) err.textContent = TAKEN; draw(); };
    async function change(c) {
      err.textContent = ''; if (c.on === false && now.boot) c.boot = false;   // 트레이에 남지 않으면 창 없이 켤 수 없다
      try { now = await set(c); } catch (e) { if (e === 'taken') err.textContent = TAKEN; else toast(tr('요청을 처리하지 못했어요.')); }
      show();
    }
    keys.addEventListener('keydown', (e) => {
      if (!wait || e.key === 'Tab') return;
      e.preventDefault(); e.stopPropagation(); if (e.repeat) return;
      if (e.key === 'Escape') { wait = false; show(); return; }
      const k = shortcut(e); if (k === null) return;
      if (!k) { err.textContent = tr('{0} 가운데 둘과 다른 키 하나를 함께 눌러 주세요.', MODS.map((m) => m[2]).join(', ')); return; }
      wait = false; change(k);
    });
    show();
    dialog(tr('빠른 메모'), h('label', { class: 'check' }, on, tr('창을 닫아도 켜 두고 단축키로 열기')), h('div', { class: 'row' }, h('span', {}, tr('단축키')), keys), err, h('label', { class: 'check' }, boot, tr('컴퓨터를 켤 때 같이 켜기')));
  }
}
