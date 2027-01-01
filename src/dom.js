// 화면 도우미. 글은 항상 텍스트로만 넣는다(innerHTML 을 쓰지 않는다).
import { tr } from './i18n.js';
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v === 'boolean') e[k] = v;
    else if (v != null && v !== false) e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
}
// 편집기 안의 단추. 아이폰·아이패드에서는 누르는 동안 자판이 올라오거나 끌기로 바뀌면 click 이 오지 않으므로, 손을 떼는 순간을 직접 받는다
export function tap(fn) {
  let at = null;
  return {
    onmousedown: (e) => e.preventDefault(),
    ontouchstart: (e) => { const t = e.touches[0]; at = e.touches.length === 1 ? [t.clientX, t.clientY] : null; },
    ontouchend: (e) => { const t = e.changedTouches[0], from = at; at = null; if (!from || !e.cancelable || Math.hypot(t.clientX - from[0], t.clientY - from[1]) > 12) return; e.preventDefault(); fn(); },
    onclick: fn
  };
}
const P = {
  comment: 'M4 5h16v11.500h-8.500L7 20.500v-4H4z',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', finger: 'M6 17c1-2 1-3.500 1-5a5 5 0 0 1 10 0c0 3-.4 5-1.200 7M12 12c0 3.500-.6 6-2 8M4 12a8 8 0 0 1 13-6.200M20 12c0 1.500 0 3-.3 4.5',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', padlock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  database: 'M4 5h16v5H4zM4 14h7v5H4zM15 14h5v5h-5z', grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  folder: 'M3 6h6l2 2.500h10V19H3z', star: 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900-4.300-4.100 5.900-.8z', more: 'M6 12h.01M12 12h.01M18 12h.01', chevron: 'M9 6l6 6-6 6', check: 'M5 12.500l4.5 4.5L19 7.500', pen: 'M4 20l1-4L16 5l3 3L8 19z',
  text: 'M5 6h14M12 6v13', h1: 'M4 6v12M12 6v12M4 12h8M17 10l3-2v10', h2: 'M4 6v12M12 6v12M4 12h8M16 10.5a2.200 2.200 0 0 1 4.400 0c0 2.500-4.400 4-4.400 7.500h4.600', h3: 'M4 6v12M12 6v12M4 12h8M16 8.500h4.5l-2.500 3.500a3 3 0 1 1-2.300 5', hr: 'M4 12h16',
  present: 'M3 4h18M4.500 4v11h15V4M12 15v3M8 21l4-3 4 3M10 7.500v4l3.500-2z',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21', play: 'M8 5l11 7-11 7z', pause: 'M8.500 5v14M15.500 5v14',
  quick: 'M13 3L5 13.500h6L10.500 21 19 10.500h-6z', grow: 'M14 4h6v6M20 4l-8.500 8.500M10 5H4v15h15v-6',
  today: 'M4 6h16v14H4zM4 10.500h16M8 3.500V8M16 3.500V8M12 15.200h.01',
  board: 'M4 5h4.500v14H4zM10 5h4.500v9H10zM16 5h4v11h-4z', hash: 'M9.500 4L8 20M16 4l-1.500 16M4.500 9h15.500M4 15h15.500', pick: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8.500 10.500l3.500 3.500 3.500-3.500', checkbox: 'M5 5h14v14H5zM8.500 12l2.500 2.500 4.500-5',
  send: 'M12 2.5a1.4 1.4 0 0 1 1 .42l7.2 7.4a1.4 1.4 0 0 1-1 2.38H15v7.8a1.4 1.4 0 0 1-1.4 1.4h-3.2A1.4 1.4 0 0 1 9 20.5v-7.8H4.8a1.4 1.4 0 0 1-1-2.38L11 2.92a1.4 1.4 0 0 1 1-.42z', stop: 'M8.5 6h7A2.5 2.5 0 0 1 18 8.500v7a2.5 2.5 0 0 1-2.500 2.500h-7A2.5 2.5 0 0 1 6 15.500v-7A2.5 2.5 0 0 1 8.500 6z',
  plus: 'M12 5v14M5 12h14', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7',
  theme: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18', back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', file: 'M6 3h8l4 4v14H6zM14 3v4h4', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  map: 'M6 4.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM18.500 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM13 15.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5zM8.500 7.200l8 .6M7.200 9.200l4.500 6.500M17.500 9.800l-3.200 6', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  marker: 'M9 14l-3 3v3h5l2-2M9 14l7-10 4 3-7 11zM4 20h2', eraser: 'M8 19l-4-4a1.500 1.500 0 0 1 0-2l8.500-8.500a1.500 1.500 0 0 1 2 0l5 5a1.500 1.500 0 0 1 0 2L12 19zM8.500 9l6.500 6.500M8 19h12',
  graph: 'M4 3v17h17M7 7c1.500 11 9.500 11 11 0', minus: 'M5 12h14',
  html: 'M4 5h16v14H4zM4 9h16M10.500 11.800L8 14l2.500 2.200M13.500 11.800L16 14l-2.500 2.200',
  calc: 'M4 8h7M7.5 4.5v7M14 8h6M5 14.5l5 5M10 14.5l-5 5M14 17h6M17 14.2v.01M17 19.8v.01', avg: 'M7 9l10 11M17 9L7 20M6 4h12', scan: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 10h8M8 14h5', table: 'M4 5h16v14H4zM4 10h16M4 14.5h16M12 5v14', list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01', num: 'M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 14h3l-3 4h3',
  todo: 'M4 6l2 2 3-4M4 16l2 2 3-4M13 6h7M13 16h7', quote: 'M5 5v14M10 8h10M10 12h10M10 16h6', code: 'M8 7l-5 5 5 5M16 7l5 5-5 5', math: 'M18 5H7l6 7-6 7h11', ai: 'M12 3l2 6.5L20.5 12 14 14.5 12 21l-2-6.500L3.500 12 10 9.500z', undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3', history: 'M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.5h4.5M12 8v4.5l3 2', export: 'M12 4v11M8 11l4 4 4-4M5 16v4h14v-4', import: 'M6 3h8l4 4v14H6zM14 3v4h4M12 10v7M9 14l3 3 3-3', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', people: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3 20c0-4 2-6 6-6s6 2 6 6M16 5.500a3 3 0 0 1 0 5.500M18 14.5c2 .8 3 2.500 3 5.500'
};
export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', name === 'back' || name === 'chevron' ? 'icon flip' : 'icon'); s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', P[name]); s.append(p); return s;
}
let toastT;
// act: { label, run } 를 주면 단추를 붙이고 조금 더 오래 보인다
export function toast(text, act) {
  let t = document.getElementById('toast');
  if (!t) document.body.append(t = h('div', { id: 'toast', role: 'status' }));
  const hide = () => t.classList.remove('on');
  t.replaceChildren(text, ...(act ? [h('button', { type: 'button', onclick: () => { hide(); act.run(); } }, act.label)] : [])); t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(hide, act ? 8000 : 4000);
}
// 대화상자. body 는 노드들, 닫히면 Promise 가 풀린다
export function dialog(title, ...body) {
  const d = h('dialog', { 'aria-label': title }, h('div', { class: 'dlg-head' }, h('h2', {}, title), h('button', { type: 'button', class: 'ghost', 'aria-label': tr('닫기'), onclick: () => d.close() }, icon('close'))), ...body);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal(); return d;
}
export function confirmBox(title, text, action) {
  return new Promise((res) => {
    let ok = false;
    const d = dialog(title, h('p', {}, text), h('div', { class: 'row end' }, h('button', { type: 'button', onclick: () => d.close() }, tr('취소')), h('button', { type: 'button', class: 'primary', onclick: () => { ok = true; d.close(); } }, action)));
    d.addEventListener('close', () => res(ok));
  });
}
