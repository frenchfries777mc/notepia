// 식을 좌표평면에 그린다. 화면에서는 테마를 따라 색이 바뀌고(CSS 변수), 내보낼 때는 같은 그림을 정한 색으로 그린다.
import { formulas } from './formula.js';

export const RATIO = 0.625, WIDE = 560;
const STEP = 0.5, CELL = 5, BASE = 8;
const VARS = { bg: 'var(--plot-bg)', text: 'var(--text)', dim: 'var(--dim)', grid: 'var(--plot-grid)', colors: [1, 2, 3, 4, 5].map((n) => 'var(--plot-' + n + ')') };
const PRINT = { bg: '#fff', text: '#1a1a1a', dim: '#595959', grid: '#e4e4e4', colors: ['#1d5bd8', '#c98500', '#cc1488', '#7a4fd0', '#12805c'] };
const DASH = ['', '', '', '9 4', '3 3'];   // 색을 구분하기 어려워도 알아보게
const ok = Number.isFinite;

// ---- 선 ----
// y=f(x) 꼴. u 는 가로 화면 자리, val(u) 는 세로 화면 자리. 값이 뛰는 곳은 반씩 좁혀 보고, 끝까지 뛰면 잇지 않는다
function follow(val, size, height) {
  const out = []; let run = null;
  const put = (u, v) => { if (!run) out.push(run = []); run.push([u, Math.max(-20 * height, Math.min(21 * height, v))]); }, stop = () => { run = null; };
  const edge = (a, b) => { for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (ok(val(m))) a = m; else b = m; } return a; };   // a 는 값이 있고 b 는 없다
  const tear = (a, va, b, vb) => {   // 끊긴 자리면 [왼쪽 끝, 오른쪽 처음]
    for (let i = 0; i < 40; i++) {
      if (Math.abs(vb - va) < 1) return null;
      const m = (a + b) / 2, vm = val(m); if (!ok(vm)) return [edge(a, m), edge(b, m)];
      if (Math.abs(vm - va) > Math.abs(vb - vm)) { b = m; vb = vm; } else { a = m; va = vm; }
    }
    return [a, b];
  };
  let u0 = 0, v0 = val(0); if (ok(v0)) put(u0, v0);
  for (let u = STEP; u <= size; u += STEP) {
    const v = val(u);
    if (ok(v0) && ok(v)) { const gap = Math.abs(v - v0) > 2 && tear(u0, v0, u, v); if (gap) { put(gap[0], val(gap[0])); stop(); put(gap[1], val(gap[1])); } put(u, v); }
    else if (ok(v0)) { const e = edge(u0, u); put(e, val(e)); stop(); } else if (ok(v)) { const e = edge(u, u - STEP); put(e, val(e)); put(u, v); }
    u0 = u; v0 = v;
  }
  return out;
}
// f(x,y)=0 꼴. 작은 칸마다 부호가 바뀌는 변을 찾아 잇는다
function contour(f, W, H) {
  const nx = Math.ceil(W / CELL), ny = Math.ceil(H / CELL), row = nx + 1, v = new Float64Array(row * (ny + 1)), spots = new Map(), next = new Map();
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v[j * row + i] = f(i * CELL, j * CELL);
  const cross = (key, i, j, di, dj) => {   // 변 위의 자리. 부호가 안 바뀌거나 무한대를 지나 바뀐 곳이면 null
    if (spots.has(key)) return spots.get(key);
    const a = v[j * row + i], b = v[(j + dj) * row + i + di]; let spot = null;
    if (ok(a) && ok(b) && (a < 0) !== (b < 0)) {
      let lo = 0, hi = 1, m = 0.5, fm = 0; for (let k = 0; k < 16; k++) { m = (lo + hi) / 2; fm = f((i + di * m) * CELL, (j + dj * m) * CELL); if ((fm < 0) === (a < 0)) lo = m; else hi = m; }
      if (Math.abs(fm) <= Math.max(Math.abs(a), Math.abs(b))) spot = [(i + di * m) * CELL, (j + dj * m) * CELL];
    }
    spots.set(key, spot); return spot;
  };
  const tie = (a, b) => { for (const [p, q] of [[a, b], [b, a]]) { if (!next.has(p)) next.set(p, []); next.get(p).push(q); } };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * row + i, on = [[k * 2, i, j, 1, 0], [(k + 1) * 2 + 1, i + 1, j, 0, 1], [(k + row) * 2, i, j + 1, 1, 0], [k * 2 + 1, i, j, 0, 1]].filter((e) => cross(...e)).map((e) => e[0]);
    if (on.length === 2) tie(on[0], on[1]);
    else if (on.length === 4) { const same = (f((i + 0.5) * CELL, (j + 0.5) * CELL) < 0) === (v[k] < 0); tie(on[0], on[same ? 1 : 3]); tie(on[2], on[same ? 3 : 1]); }
  }
  const out = [], walk = (key) => { const line = []; for (let at = key; at != null;) { line.push(spots.get(at)); const to = next.get(at).pop(); if (to == null) break; const back = next.get(to); back.splice(back.indexOf(at), 1); at = to; } if (line.length > 1) out.push(line); };
  for (const [key, to] of next) if (to.length === 1) walk(key);
  for (const [key, to] of next) if (to.length) walk(key);   // 닫힌 곡선
  return out;
}
// 식 하나 → 화면 자리로 된 선들 [[x, y], …]
export function trace(c, { x0, x1, y0, y1 }, W, H) {
  const X = (x) => (x - x0) / (x1 - x0) * W, Y = (y) => (y1 - y) / (y1 - y0) * H, ux = (p) => x0 + p / W * (x1 - x0), uy = (p) => y1 - p / H * (y1 - y0);
  const all = c.kind === 'xy' ? contour((a, b) => c.f(ux(a), uy(b)), W, H) : c.kind === 'y' ? follow((u) => { const v = c.f(ux(u)); return ok(v) ? Y(v) : NaN; }, W, H) : follow((u) => { const v = c.f(uy(u)); return ok(v) ? X(v) : NaN; }, H, W).map((l) => l.map(([a, b]) => [b, a]));
  const out = ([x, y]) => (x < -4 ? 1 : x > W + 4 ? 2 : 0) + (y < -4 ? 4 : y > H + 4 ? 8 : 0);   // 선 굵기만큼 여유를 둔다
  // 화면 밖에서만 이어지는 부분은 뺀다
  return all.map((l) => l.filter((p, i) => { const k = out(p); return !k || !((i ? out(l[i - 1]) & k : k) && (i < l.length - 1 ? out(l[i + 1]) & k : k)); })).filter((l) => l.length && l.some((p, i) => !out(p) || (i && !(out(p) & out(l[i - 1])))));
}

// ---- 보일 자리 ----
const SIZES = [8, 20, 50, 100, 200, 500, 1000, 5000, 20000];
const box = (half) => ({ x0: -half, x1: half, y0: -half * RATIO, y1: half * RATIO });
const samples = (c, half) => Array.from({ length: 401 }, (_, i) => c.f(half * (i / 200 - 1))).filter(ok);
export function autoView(cs) {
  let half = 0, small = 0;
  for (const c of cs) {
    let need = BASE;
    if (c.kind === 'y') need = SIZES.find((s) => samples(c, s).length > 20) || BASE;
    else if (c.kind === 'x') { const v = samples(c, BASE * RATIO).map(Math.abs).sort((a, b) => a - b); need = SIZES.find((s) => v.length && v[Math.floor(v.length / 5)] < s * 0.95) || BASE; } else {
      let first = 0, whole = 0;
      for (const s of [...SIZES, 1.5, 0.3, 0.05]) {
        const pts = trace(c, box(s), 240, 150).flat(); if (!pts.length) continue; first ||= s;
        if (pts.every(([x, y]) => x > 2 && x < 238 && y > 2 && y < 148)) { whole = s * Math.max(...pts.map(([x, y]) => Math.max(Math.abs(x - 120) / 120, Math.abs(y - 75) / 75))); break; }
      }
      need = whole ? Number((whole * 1.4).toPrecision(2)) : first || BASE; if (whole) { small = Math.max(small, need); continue; }
    }
    half = Math.max(half, need);
  }
  const v = box(half ? Math.max(half, small) : small || BASE), low = [], high = []; let plain = cs.some((c) => c.kind !== 'y');
  for (const c of cs) if (c.kind === 'y') {
    const s = samples(c, v.x1).sort((a, b) => a - b); if (!s.length || s.filter((y) => y >= v.y0 && y <= v.y1).length > s.length * 0.1) { plain = true; continue; }
    low.push(s[Math.floor(s.length * 0.05)]); high.push(s[Math.floor(s.length * 0.95)]);
  }
  if (low.length) { const a = Math.min(plain ? v.y0 : 0, ...low), b = Math.max(plain ? v.y1 : 0, ...high), pad = (b - a) * 0.1; v.y0 = a - pad; v.y1 = b + pad; }
  return v;
}
export const viewText = (v) => [v.x0, v.x1, v.y0, v.y1].map((n) => Number(n.toPrecision(5))).join(',');
export function readView(s) {
  const n = String(s || '').split(',').map(Number); if (n.length !== 4 || !n.every(ok)) return null;
  const v = { x0: n[0], x1: n[1], y0: n[2], y1: n[3] }; return fits(v) ? v : null;
}
const fits = (v) => [[v.x0, v.x1], [v.y0, v.y1]].every(([a, b]) => b - a > 1e-6 && b - a < 1e9 && b - a > Math.max(Math.abs(a), Math.abs(b)) * 1e-6);

// ---- 그림 ----
const el = (tag, attrs, ...kids) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) if (k === 'css') Object.assign(e.style, attrs.css); else e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
const minus = (s) => String(s).replace(/-/g, '−');
function ticks(a, b, size, room, trig) {
  const raw = (b - a) / size * room, ten = 10 ** Math.floor(Math.log10(raw)), step = trig ? Math.PI / 2 * 2 ** Math.max(-3, Math.ceil(Math.log2(raw / (Math.PI / 2)))) : ten * [1, 2, 5, 10].find((k) => k * ten >= raw * 0.999), out = [];
  for (let k = Math.ceil(a / step); k * step <= b; k++) out.push([k * step, k ? trig ? piText(k * step / Math.PI) : minus(Number((k * step).toPrecision(10))) : '']);
  return out;
}
function piText(v) { let d = 1; while (d < 16 && Math.abs(v * d - Math.round(v * d)) > 1e-6) d *= 2; const n = Math.abs(Math.round(v * d)); return (v < 0 ? '−' : '') + (n === 1 ? '' : n) + 'π' + (d > 1 ? '/' + d : ''); }

export function draw(cs, view, W, H, paint = VARS, lines = cs.map((c) => trace(c, view, W, H))) {
  const { x0, x1, y0, y1 } = view, X = (x) => (x - x0) / (x1 - x0) * W, Y = (y) => (y1 - y) / (y1 - y0) * H, g = el('g', {}), marks = el('g', {});
  const ax = X(0), ay = Y(0), hasX = ay >= 0 && ay <= H, hasY = ax >= 0 && ax <= W, px = Math.max(0, Math.min(W, ax)), py = Math.max(0, Math.min(H, ay));
  const line = (a, b, c, d, stroke, w = 1) => el('line', { x1: a, y1: b, x2: c, y2: d, 'stroke-width': w, css: { stroke } });
  const word = (x, y, s, anchor, more = {}) => el('text', { x, y, 'text-anchor': anchor, 'font-size': 12, 'paint-order': 'stroke', 'stroke-width': 3, 'stroke-linejoin': 'round', ...more, css: { fill: paint.dim, stroke: paint.bg } }, s);
  const under = py + 15 <= H - 3, left = px >= 34;
  for (const [v, s] of ticks(x0, x1, W, cs.some((c) => c.trig) ? 48 : 44, cs.length && cs.every((c) => c.kind !== 'y' || c.trig) && cs.some((c) => c.trig))) { g.append(line(X(v), 0, X(v), H, paint.grid)); if (s && X(v) > 12 && X(v) < W - 22) marks.append(word(X(v), under ? py + 15 : py - 6, s, 'middle')); }
  for (const [v, s] of ticks(y0, y1, H, 42)) { g.append(line(0, Y(v), W, Y(v), paint.grid)); if (s && Y(v) > 20 && Y(v) < H - 6) marks.append(word(left ? px - 6 : px + 6, Y(v) + 4, s, left ? 'end' : 'start')); }
  const tip = (d) => el('path', { d, css: { fill: paint.text } }), name = (x, y, s, anchor) => { const t = word(x, y, s, anchor, { 'font-size': 14, 'font-style': 'italic', 'font-family': 'KaTeX_Math, Georgia, serif' }); t.style.fill = paint.text; return t; };
  if (hasX) { g.append(line(0, ay, W - 5, ay, paint.text, 1.2), tip(`M${W} ${ay}l-8 -3.500v7z`)); marks.append(name(W - 5, ay > 24 ? ay - 9 : ay + 18, 'x', 'end')); }
  if (hasY) { g.append(line(ax, 5, ax, H, paint.text, 1.2), tip(`M${ax} 0l-3.500 8h7z`)); marks.append(name(ax < W - 24 ? ax + 9 : ax - 9, 12, 'y', ax < W - 24 ? 'start' : 'end')); }
  if (hasX && hasY && under && left) marks.append(word(ax - 6, ay + 15, 'O', 'end'));
  const curves = lines.map((l, i) => el('path', { d: l.map((r) => 'M' + r.map(([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1)).join('L')).join(''), fill: 'none', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': DASH[i] || 'none', css: { stroke: paint.colors[i] } }));
  return el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'font-family': 'system-ui, -apple-system, sans-serif' }, g, ...curves, marks);
}
// 식 옆에 두는 선 견본
export const swatch = (i) => el('svg', { viewBox: '0 0 22 10', width: 22, height: 10, class: 'plot-key', 'aria-hidden': 'true' }, el('line', { x1: 1, y1: 5, x2: 21, y2: 5, 'stroke-width': 2.5, 'stroke-dasharray': DASH[i] || 'none', css: { stroke: VARS.colors[i] } }));

// 내보낼 그림(PNG). 식이 여럿이면 어느 선인지 그림 안에도 적는다
export async function picture(graph, view) {
  const cs = formulas(graph), W = 480, H = W * RATIO, top = cs.length > 1 ? cs.length * 20 + 6 : 0, k = 3, svg = draw(cs, readView(view) || autoView(cs), W, H, PRINT);
  svg.setAttribute('y', top); svg.setAttribute('overflow', 'hidden');
  const all = el('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${W} ${H + top}`, width: W * k, height: (H + top) * k }, el('rect', { width: W, height: H + top, fill: PRINT.bg }), svg,
    ...(top ? cs.flatMap((c, i) => [el('line', { x1: 2, x2: 26, y1: i * 20 + 10, y2: i * 20 + 10, 'stroke-width': 2.5, 'stroke-dasharray': DASH[i] || 'none', stroke: PRINT.colors[i] }), el('text', { x: 34, y: i * 20 + 14.5, 'font-size': 13, 'font-family': 'system-ui, sans-serif', fill: PRINT.text }, minus(c.text))]) : []));
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(all)); await img.decode();
  const c = document.createElement('canvas'); c.width = W * k; c.height = (H + top) * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((yes, no) => c.toBlob((b) => (b ? yes(b) : no(new Error('image'))), 'image/png')); c.width = c.height = 0;
  return { blob, ext: 'png', w: W, h: H + top, type: 'image/png', tex: cs.map((c) => c.tex), small: new Uint8Array(await blob.arrayBuffer()) };
}

// ---- 화면에 놓는 그래프 ----
// onView 를 주면 끌고, 벌리고, 돌려서 보는 자리를 바꿀 수 있다. 마우스를 올리면 그 자리의 좌표를 보여 준다
export class Plot {
  constructor(host, { onView } = {}) {
    Object.assign(this, { host, onView, cs: [], view: null, w: 0 }); this.hands = new Map();
    this.watch = new ResizeObserver(() => { const w = Math.min(WIDE, Math.floor(host.clientWidth)); if (w > 40 && w !== this.w) { this.w = w; this.paint(); } }); this.watch.observe(host);
    host.addEventListener('pointermove', (e) => { if (this.hands.has(e.pointerId)) this.drag(e); else if (e.pointerType !== 'touch') this.point(e); });
    host.addEventListener('pointerleave', () => this.point(null));
    if (!onView) return;
    host.style.touchAction = 'none'; host.tabIndex = 0;
    host.addEventListener('pointerdown', (e) => { if (e.button) return; host.setPointerCapture(e.pointerId); this.hands.set(e.pointerId, [e.clientX, e.clientY]); this.moved = false; });
    for (const n of ['pointerup', 'pointercancel']) host.addEventListener(n, (e) => { if (this.hands.delete(e.pointerId) && n === 'pointerup' && !this.moved) this.point(e); });
    host.addEventListener('wheel', (e) => { e.preventDefault(); const r = this.rect(); this.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.004), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }, { passive: false });
    host.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (d) { e.preventDefault(); this.shift(d[0] * 0.08, d[1] * 0.08); } else if (e.key === '+' || e.key === '=') this.zoom(0.8); else if (e.key === '-') this.zoom(1.25); });
  }
  rect() { return (this.svg || this.host).getBoundingClientRect(); }
  set(cs, view) { this.cs = cs; this.view = view; this.paint(); }
  paint() {
    if (!this.w || !this.view) return;
    const H = Math.round(this.w * RATIO); this.lines = this.cs.map((c) => trace(c, this.view, this.w, H));
    this.svg = draw(this.cs, this.view, this.w, H, VARS, this.lines); this.tip = null; this.host.replaceChildren(this.svg);
  }
  go(v) { if (!fits(v)) return; this.view = v; this.onView(v); if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.paint(); }); }
  shift(dx, dy) { const v = this.view, w = (v.x1 - v.x0) * dx, h = (v.y1 - v.y0) * dy; this.go({ x0: v.x0 + w, x1: v.x1 + w, y0: v.y0 + h, y1: v.y1 + h }); }
  zoom(k, fx = 0.5, fy = 0.5) { const v = this.view, x = v.x0 + (v.x1 - v.x0) * fx, y = v.y1 - (v.y1 - v.y0) * fy; this.go({ x0: x + (v.x0 - x) * k, x1: x + (v.x1 - x) * k, y0: y + (v.y0 - y) * k, y1: y + (v.y1 - y) * k }); }
  drag(e) {
    const from = this.hands.get(e.pointerId), to = [e.clientX, e.clientY], r = this.rect(), other = [...this.hands].find(([id]) => id !== e.pointerId);
    if (!this.moved && Math.hypot(to[0] - from[0], to[1] - from[1]) < 4) return;
    this.moved = true; this.hands.set(e.pointerId, to);
    if (other) { const o = other[1], far = (p) => Math.max(20, Math.hypot(p[0] - o[0], p[1] - o[1])); this.zoom(far(from) / far(to), ((to[0] + o[0]) / 2 - r.left) / r.width, ((to[1] + o[1]) / 2 - r.top) / r.height); }
    const n = this.hands.size; this.shift((from[0] - to[0]) / r.width / n, (to[1] - from[1]) / r.height / n);
  }
  // 가장 가까운 선 위의 점
  point(e) {
    if (this.tip) { this.tip.remove(); this.tip = null; }
    if (!e || !this.svg || !this.view) return;
    const r = this.rect(), v = this.view, W = this.w, H = Math.round(W * RATIO), mx = (e.clientX - r.left) / r.width * W, my = (e.clientY - r.top) / r.height * H, sx = (v.x1 - v.x0) / W, sy = (v.y1 - v.y0) / H;
    const digits = (s) => Math.max(0, Math.min(8, -Math.floor(Math.log10(s * 4)))), snap = (n, s) => Number(n.toFixed(digits(s))), show = (n, s) => minus(Number(n.toFixed(Math.min(8, digits(s) + 1))));
    let best = null;
    this.cs.forEach((c, i) => {
      if (c.kind === 'xy') { for (const l of this.lines[i]) for (const [x, y] of l) { const d = Math.hypot(x - mx, y - my); if (d < 24 && (!best || d < best.d)) best = { d, i, x: v.x0 + x * sx, y: v.y1 - y * sy }; } return; }
      const u = c.kind === 'y' ? snap(v.x0 + mx * sx, sx) : snap(v.y1 - my * sy, sy), w = c.f(u); if (!ok(w)) return;
      const at = c.kind === 'y' ? { x: u, y: w } : { x: w, y: u }, d = c.kind === 'y' ? Math.abs((v.y1 - w) / sy - my) : Math.abs((w - v.x0) / sx - mx); if (d < 60 && (!best || d < best.d)) best = { d, i, ...at };
    });
    const x = best && (best.x - v.x0) / sx, y = best && (v.y1 - best.y) / sy; if (!best || x < 0 || x > W || y < 0 || y > H) return;
    const s = '(' + show(best.x, sx) + ', ' + show(best.y, sy) + ')', w = s.length * 7.2 + 12, tx = Math.max(2, Math.min(W - w - 2, x + (x + w + 14 > W ? -w - 10 : 10))), ty = y > 36 ? y - 32 : y + 10;
    this.tip = el('g', { class: 'plot-tip', 'pointer-events': 'none' }, el('circle', { cx: x, cy: y, r: 4.5, 'stroke-width': 2, css: { fill: VARS.colors[best.i], stroke: VARS.bg } }), el('rect', { x: tx, y: ty, width: w, height: 24, rx: 4, css: { fill: VARS.bg, stroke: 'var(--line)' } }), el('text', { x: tx + w / 2, y: ty + 16.5, 'text-anchor': 'middle', 'font-size': 13, css: { fill: 'var(--text)' } }, s));
    this.svg.append(this.tip);
  }
  destroy() { this.watch.disconnect(); cancelAnimationFrame(this.frame); }
}
