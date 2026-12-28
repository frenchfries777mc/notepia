// 데이터베이스의 작은 창(칸 고치기, 메뉴)과 끌어 옮기기.
import { h } from './dom.js';
import { rtl } from './i18n.js';

const vv = window.visualViewport;
let shut = null;
export const closePop = () => { if (shut) shut(); };
// 화면 위에 뜨는 창. at(): 붙을 자리(DOMRect, 사라졌으면 null). cover 면 그 자리를 덮는다(칸에 바로 쓰는 것처럼)
export function pop({ at, inside, label, cover, back, onClose }, ...kids) {
  closePop();
  const box = h('div', { class: 'menu db-pop' + (cover ? ' cover' : ''), role: 'dialog', 'aria-label': label }, ...kids);
  const place = (e) => {
    if (e && e.target instanceof Node && box.contains(e.target)) return;
    const r = at(); if (!r) { close(); return; }
    const top = vv ? vv.offsetTop : 0, left = vv ? vv.offsetLeft : 0, bottom = top + (vv ? vv.height : innerHeight), right = left + (vv ? vv.width : innerWidth);
    if (cover) { box.style.width = Math.max(cover, r.width + 1) + 'px'; box.style.minHeight = r.height + 1 + 'px'; box.style.left = Math.max(left + 4, Math.min(rtl ? r.right - box.offsetWidth : r.left, right - box.offsetWidth - 4)) + 'px'; box.style.top = r.top + 'px'; return; }
    box.style.maxHeight = '420px'; const under = bottom - r.bottom - 12, over = r.top - top - 12, down = under >= box.offsetHeight || under >= over;
    box.style.maxHeight = Math.max(120, Math.min(420, down ? under : over)) + 'px';
    box.style.left = Math.max(left + 8, Math.min(rtl ? r.right - box.offsetWidth : r.left, right - box.offsetWidth - 8)) + 'px';
    box.style.top = (down ? r.bottom + 4 : Math.max(top + 8, r.top - box.offsetHeight - 4)) + 'px';
  };
  const away = (e) => { if (!box.contains(e.target)) close(); };
  const watch = (on) => { const f = on ? 'addEventListener' : 'removeEventListener'; document[f]('pointerdown', away, true); document[f]('scroll', place, true); window[f]('resize', place); if (vv) { vv[f]('resize', place); vv[f]('scroll', place); } };
  let open = true;
  function close(focus) { if (!open) return; open = false; shut = null; watch(false); if (onClose) onClose(); box.remove(); if (focus && back) back(); }
  box.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); close(true); } });
  (inside || document.body).append(box); shut = close; watch(true); place();
  return { box, close, place };
}

// 끌어 옮기기. 마우스는 조금 움직이면, 손가락은 잠깐 누르고 있으면 시작한다(그냥 밀면 스크롤)
// pick(e): 끌 것을 고른다 { el, over(e, 아래에 있는 요소), drop(), end() } 또는 null
export function draggable(root, pick) {
  let cur = null;
  const stop = (drop) => {
    const c = cur; if (!c) return; cur = null; clearTimeout(c.timer); clearInterval(c.scroll);
    for (const [k, f] of on) window.removeEventListener(k, f, true);
    if (!c.live) return;
    c.ghost.remove(); c.el.classList.remove('dragged'); document.documentElement.classList.remove('db-drag');
    if (drop) c.drop(); c.end();
    const quiet = (e) => { e.preventDefault(); e.stopPropagation(); }; window.addEventListener('click', quiet, true); setTimeout(() => window.removeEventListener('click', quiet, true), 0);   // 놓는 순간 눌린 것으로 치지 않는다
  };
  const start = () => {
    const c = cur, r = c.el.getBoundingClientRect(); c.live = true; c.dx = c.x - r.left; c.dy = c.y - r.top; closePop();
    c.ghost = c.el.cloneNode(true); c.ghost.classList.add('db-ghost'); c.ghost.style.width = r.width + 'px'; c.ghost.style.height = r.height + 'px'; document.body.append(c.ghost);
    c.el.classList.add('dragged'); document.documentElement.classList.add('db-drag'); if (c.begin) c.begin(); move();
    c.scroll = setInterval(() => {   // 가장자리에 대면 그쪽으로 넘긴다
      for (let n = c.el.isConnected ? c.el.parentElement : null; n; n = n.parentElement) {
        const b = n.getBoundingClientRect(), css = getComputedStyle(n), near = (p, a, z) => (p < a + 40 ? -12 : p > z - 40 ? 12 : 0);
        if (n.scrollWidth > n.clientWidth && /auto|scroll/.test(css.overflowX)) n.scrollLeft += near(c.x, b.left, b.right);
        if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(css.overflowY)) n.scrollTop += near(c.y, b.top, b.bottom);
      }
      move();
    }, 30);
  };
  const move = () => { const c = cur; c.ghost.style.transform = `translate(${c.x - c.dx}px, ${c.y - c.dy}px)`; c.over({ x: c.x, y: c.y }, document.elementFromPoint(c.x, c.y)); };
  const on = [
    ['pointermove', (e) => {
      const c = cur; if (!c || e.pointerId !== c.id) return; c.x = e.clientX; c.y = e.clientY;
      if (c.live) { e.preventDefault(); move(); return; }
      const far = Math.hypot(c.x - c.x0, c.y - c.y0); if (c.touch) { if (far > 8) stop(false); } else if (far > 4) start();
    }],
    ['pointerup', (e) => { if (cur && e.pointerId === cur.id) stop(true); }], ['pointercancel', (e) => { if (cur && e.pointerId === cur.id) stop(false); }],
    ['keydown', (e) => { if (e.key === 'Escape' && cur && cur.live) { e.preventDefault(); e.stopPropagation(); stop(false); } }],
    ['contextmenu', (e) => { if (cur && cur.touch) e.preventDefault(); }]
  ];
  root.addEventListener('pointerdown', (e) => {
    if (e.button || cur || !e.isPrimary) return;
    const got = pick(e); if (!got) return;
    cur = { ...got, id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, touch: e.pointerType === 'touch' };
    for (const [k, f] of on) window.addEventListener(k, f, true);
    if (cur.touch) cur.timer = setTimeout(start, 280);
  });
  root.addEventListener('touchmove', (e) => { if (cur && cur.live && e.cancelable) e.preventDefault(); }, { passive: false });
  return { stop: () => stop(false), get live() { return !!(cur && cur.live); } };
}
