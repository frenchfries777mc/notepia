// 글을 쓰다가 여는 목록(Tiptap suggestion 의 render). idle: 화살표로 고르기 전에는 아무것도 골라 두지 않아서, 엔터가 그대로 줄바꿈이 된다. 화면 자판이 올라와 있으면 남은 자리 안에만 그린다.
import { h, tap } from './dom.js';
import { rtl } from './i18n.js';

const vv = window.visualViewport;
export function popup({ label, row, idle }) {
  let box, items, at, last;
  const paint = (i) => { at = i; [...box.children].forEach((b, n) => { b.classList.toggle('on', n === at); b.setAttribute('aria-selected', String(n === at)); }); };
  const place = (e) => {
    if (e && e.target === box) return;   // 목록 자체를 넘기는 중
    const r = last.clientRect && last.clientRect(); if (!r || box.hidden) return;
    const top = vv ? vv.offsetTop : 0, left = vv ? vv.offsetLeft : 0, bottom = top + (vv ? vv.height : innerHeight), right = left + (vv ? vv.width : innerWidth);
    box.style.maxHeight = '300px';
    const under = bottom - r.bottom - 14, over = r.top - top - 14, down = under >= box.offsetHeight || under >= over;
    box.style.maxHeight = Math.max(90, Math.min(300, down ? under : over)) + 'px';
    box.style.left = Math.max(left + 8, Math.min(rtl ? r.right - box.offsetWidth : r.left, right - box.offsetWidth - 8)) + 'px';
    box.style.top = (down ? r.bottom + 6 : Math.max(top + 8, r.top - box.offsetHeight - 6)) + 'px';
  };
  const draw = (p) => {
    last = p; if (p.loading) return;
    items = p.items; box.hidden = !items.length;
    box.replaceChildren(...items.map((it, i) => h('button', { type: 'button', role: 'option', tabindex: '-1', onmousemove: () => { if (i !== at) paint(i); }, ...tap(() => last.command(it)) }, row(it))));
    paint(idle ? -1 : 0); box.scrollTop = 0; place();
  };
  const watch = (on) => { const f = on ? 'addEventListener' : 'removeEventListener'; document[f]('scroll', place, true); if (vv) { vv[f]('resize', place); vv[f]('scroll', place); } };
  return {
    onStart: (p) => { items = []; at = 0; box = h('div', { class: 'menu slash', role: 'listbox', 'aria-label': label, hidden: true, onmousedown: (e) => e.preventDefault() }); document.body.append(box); watch(true); draw(p); },
    onUpdate: draw,
    onKeyDown: ({ event }) => {
      if (!items.length) return false;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { paint((at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length); box.children[at].scrollIntoView({ block: 'nearest' }); return true; }
      if (at >= 0 && (event.key === 'Enter' || event.key === 'Tab')) { last.command(items[at]); return true; }
      return false;
    },
    onExit: () => { if (box) { watch(false); box.remove(); box = null; } }
  };
}
