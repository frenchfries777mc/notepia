// 스크롤바는 스크롤하는 동안과 마우스가 그 자리에 있을 때만 보인다. 자리는 늘 비워 두어 글이 밀리지 않는다.
// 클래스를 붙이면 편집기가 메모가 바뀐 줄 알므로 요소를 건드리지 않는 애니메이션으로 칠한다. 기본(투명)은 app.css 에 있다.
const bars = new WeakMap();
let held = null;   // 마우스가 스크롤바 위에 있는(또는 끌고 있는) 칸

function show(el) {
  let bar = bars.get(el);
  if (!bar) {
    const on = 'var(--bar) transparent';
    bars.set(el, bar = el.animate([{ scrollbarColor: on }, { scrollbarColor: on, offset: .75 }, { scrollbarColor: 'transparent transparent' }], 1200));
  }
  bar.currentTime = 0;
  if (el === held) bar.pause(); else bar.play();
}
function onBar(el, x, y) {
  const r = el.getBoundingClientRect(), left = r.left + el.clientLeft, top = r.top + el.clientTop;
  return (el.scrollHeight > el.clientHeight && el.offsetWidth - el.clientWidth > 4 && x >= left + el.clientWidth && x < r.right)
    || (el.scrollWidth > el.clientWidth && el.offsetHeight - el.clientHeight > 4 && y >= top + el.clientHeight && y < r.bottom);
}

if (matchMedia('(hover: hover)').matches) {
  document.addEventListener('scroll', (e) => { if (e.target instanceof Element) show(e.target); }, { capture: true, passive: true });
  const move = (el) => { if (el === held) return; const was = held; held = el; if (was) show(was); if (el) show(el); };
  document.addEventListener('pointermove', (e) => move(e.target instanceof HTMLElement && onBar(e.target, e.clientX, e.clientY) ? e.target : null), { passive: true });
  document.documentElement.addEventListener('pointerleave', (e) => { if (!e.buttons) move(null); });
}
