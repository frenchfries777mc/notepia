// 펜, 손가락, 마우스로 긋는 획. PDF 필기(pdfview.js)와 메모 속 손글씨가 같이 쓴다. 무엇을 어디에 그리고 저장하는지는 모른다.

const pressure = (e) => (e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : null);
const scroller = (el) => { for (let p = el; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return document.scrollingElement; };

// el 위의 획을 받는다. 돌려주는 것: { stop() 그만 듣기, cancel() 긋던 획 버리기 }
//   pick(e)      누른 순간에 묻는다. 'draw', 'erase' 또는 없음(그러면 브라우저가 평소대로 스크롤한다). 펜이 한 번이라도 닿은 뒤의 손가락은 손바닥일 수 있어 묻지 않고 스크롤에 맡긴다. e.asking 이면 묻기만 하는 것이라 아무것도 바꾸지 않는다
//   point(e)     → [x, y]. 저장할 단위로 바꿔 준다
//   onStart(how, 점들, e), onMove(지금까지의 점들, how), onEnd(점들, how), onCancel(how)   점은 [x, y, 누르는 힘 0~1 또는 null]
//   onPinch({ x, y, dx, dy, scale })   두 손가락: 가운데 자리와 그 사이 움직인 만큼, 벌린 배율. 없으면 가장 가까운 스크롤 칸을 움직인다. 끝나면 onPinchEnd()
export function penInput(el, { pick, point, onStart, onMove, onEnd, onCancel, onPinch, onPinchEnd }) {
  let cur = null, pen = false, penAt = 0, two = null;
  const add = (e) => { const [x, y] = point(e), last = cur.pts.at(-1); if (!last || last[0] !== x || last[1] !== y) cur.pts.push([x, y, pressure(e)]); };
  const drop = () => { if (!cur) return; const { how, id } = cur; cur = null; if (el.hasPointerCapture(id)) el.releasePointerCapture(id); if (onCancel) onCancel(how); };
  const down = (e) => {
    if (e.pointerType === 'pen') { pen = true; penAt = e.timeStamp; if (cur && cur.type === 'touch') drop(); }   // 먼저 닿은 손바닥이 긋던 것
    if (cur || two || (e.pointerType === 'touch' && pen)) return;
    const eraser = e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32)); if (e.button !== 0 && !eraser) return;
    const asked = pick(e), how = asked && eraser ? 'erase' : asked; if (!how) return;
    cur = { id: e.pointerId, type: e.pointerType, how, pts: [] }; add(e);
    try { el.setPointerCapture(e.pointerId); } catch (x) { /* 벌써 뗐다 */ }
    if (e.pointerType === 'mouse') e.preventDefault();
    onStart(how, cur.pts, e);
  };
  const move = (e) => {
    if (!cur || e.pointerId !== cur.id) return;
    const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [], n = cur.pts.length; (all.length ? all : [e]).forEach(add);
    if (cur.pts.length > n) onMove(cur.pts, cur.how);
  };
  const up = (e) => { if (!cur || e.pointerId !== cur.id) return; add(e); const { pts, how } = cur; cur = null; onEnd(pts, how); };
  const lost = (e) => { if (cur && e.pointerId === cur.id) drop(); };

  // 아이패드는 touchstart 와 touchmove 를 막아야 펜으로 그을 때 화면이 밀리거나 글씨가 글자로 바뀌지 않는다
  const mid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2, d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1 });
  const stylus = (e) => [...e.changedTouches].some((t) => t.touchType === 'stylus') || (penAt && e.timeStamp - penAt < 50);
  const hold = (e) => { if (e.cancelable) e.preventDefault(); };
  const tstart = (e) => {
    if (e.touches.length === 2 && !(cur && cur.type === 'pen') && !stylus(e)) { drop(); if (e.cancelable) { hold(e); two = mid(e.touches); } return; }
    if (cur || (stylus(e) && pick({ pointerType: 'pen', target: e.target, asking: true }))) hold(e);
  };
  const tmove = (e) => {
    if (cur) { hold(e); return; }
    if (!two || e.touches.length !== 2) return;
    hold(e); const m = mid(e.touches), was = two; two = m;
    const go = { x: m.x, y: m.y, dx: m.x - was.x, dy: m.y - was.y, scale: m.d / was.d };
    if (onPinch) onPinch(go); else scroller(el).scrollBy(-go.dx, -go.dy);
  };
  const tend = (e) => { if (two && e.touches.length < 2) { two = null; if (onPinchEnd) onPinchEnd(); } };
  const all = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', lost], ['touchstart', tstart], ['touchmove', tmove], ['touchend', tend], ['touchcancel', tend]];
  all.forEach(([k, f]) => el.addEventListener(k, f, { passive: false }));
  return { cancel: drop, stop() { drop(); all.forEach(([k, f]) => el.removeEventListener(k, f, { passive: false })); } };
}

// 점과 선분 사이의 거리
function away([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
// 모양이 by 넘게 달라지지 않는 만큼 점을 줄인다
export function thin(pts, by) {
  if (pts.length < 3) return pts.slice();
  const keep = new Set([0, pts.length - 1]), todo = [[0, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(); let far = by, at = -1;
    for (let i = a + 1; i < b; i++) { const d = away(pts[i], pts[a], pts[b]); if (d > far) { far = d; at = i; } }
    if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep.has(i));
}
// 점들을 지나는 부드러운 선. [['M', x, y], ['L', x, y] 또는 ['C', x1, y1, x2, y2, x, y], …]
export function bends(pts) {
  const [a] = pts, out = [['M', a[0], a[1]]]; if (pts.length < 3) { const b = pts[1] || a; return [...out, ['L', b[0], b[1]]]; }
  let x = a[0], y = a[1];
  for (let i = 1; i < pts.length - 1; i++) {
    const [qx, qy] = pts[i], last = i === pts.length - 2, nx = last ? pts[i + 1][0] : (qx + pts[i + 1][0]) / 2, ny = last ? pts[i + 1][1] : (qy + pts[i + 1][1]) / 2;
    out.push(['C', x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, nx + (qx - nx) * 2 / 3, ny + (qy - ny) * 2 / 3, nx, ny]); x = nx; y = ny;
  }
  return out;
}
// 같은 선을 SVG 의 d 로
export const curve = (pts) => bends(pts).map(([k, ...n]) => k + n.map((v) => Math.round(v * 100) / 100).join(' ')).join('');
// 지우개: 점 at 에서 반지름 r 안에 획이 닿는지. half 는 획 굵기의 반
export function hits(pts, at, r, half = 0) {
  if (pts.length === 1) return away(at, pts[0], pts[0]) <= r + half;
  for (let i = 1; i < pts.length; i++) if (away(at, pts[i - 1], pts[i]) <= r + half) return true;
  return false;
}
