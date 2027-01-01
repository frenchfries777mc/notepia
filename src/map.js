// 메모 지도(#/map): "[[" 로 이은 메모를 점과 선으로 그린다. 이어진 메모만 나오고, 점을 누르면 그 메모가 열린다.
// 링크는 찾기가 읽어 둔 본문(search.js 의 Bodies)에서 얻는다. 잠근 메모의 본문은 읽지 않으므로, 다른 메모가 가리킬 때만 제목으로 나온다.
import { tr } from './i18n.js';
import { h, icon } from './dom.js';
import { kidsOf } from './dbpages.js';

const NS = 'http://www.w3.org/2000/svg', MIN = 0.15, MAX = 3, EASE = 260, NAME = 13;
const el = (tag, attrs, ...kids) => { const e = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const radius = (n) => Math.min(16, 5 + 1.8 * Math.sqrt(n.deg));

// 문서 속 메모 링크의 번호들
export function linksIn(json) {
  const out = new Set(), walk = (n) => { if (n.type === 'noteLink' && n.attrs && n.attrs.note) out.add(n.attrs.note); kidsOf(n).forEach(walk); };
  walk(json); return [...out];
}
// 메모들과 링크 → { nodes, edges }. 서로 가리켜도 선은 하나, 목록에 없는 메모(지웠거나 볼 수 없음)와 자기 자신은 뺀다
export function graphOf(notes, linksOf) {
  const all = new Map(notes.map((n) => [n.id, n])), nodes = new Map(), edges = new Map(), node = (id) => { if (!nodes.has(id)) nodes.set(id, { id, deg: 0, near: new Set([id]) }); return nodes.get(id); };
  for (const n of notes) for (const to of n.locked ? [] : linksOf(n.id)) {
    const key = n.id < to ? n.id + to : to + n.id; if (to === n.id || !all.has(to) || edges.has(key)) continue;
    const a = node(n.id), b = node(to); a.deg++; b.deg++; a.near.add(to); b.near.add(n.id); edges.set(key, { a, b });
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
// 자리 정하기: 점끼리는 밀고, 선은 당기고, 남의 선에서는 비키고, 모두 가운데로 조금씩 모인다. 이미 자리(x, y)가 있는 점은 거기서 시작한다. wide 는 화면의 가로/세로
export function arrange(nodes, edges, wide = 1) {
  const old = nodes.some((n) => n.x != null);
  nodes.forEach((n, i) => { n.vx = n.vy = 0; if (n.x != null) return; const by = [...n.near].map((id) => nodes.find((m) => m.id === id)).find((m) => m.x != null), r = 24 * Math.sqrt(i + 0.5), t = i * 2.39996; n.x = (by && old ? by.x : 0) + r * Math.cos(t); n.y = (by && old ? by.y : 0) + r * Math.sin(t); });
  const gx = 0.05 / Math.sqrt(wide), gy = 0.05 * Math.sqrt(wide), end = nodes.length > 250 ? 160 : 300, fade = 1 - 0.002 ** (1 / end);
  for (let a = old ? 0.4 : 1; a > 0.002; a *= 1 - fade) {
    for (const { a: p, b: q } of edges) {
      const dx = q.x + q.vx - p.x - p.vx || 0.1, dy = q.y + q.vy - p.y - p.vy || 0.1, d = Math.hypot(dx, dy), k = (d - 90) / d * a / Math.min(p.deg, q.deg), f = p.deg / (p.deg + q.deg);
      q.vx -= dx * k * f; q.vy -= dy * k * f; p.vx += dx * k * (1 - f); p.vy += dy * k * (1 - f);
    }
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const p = nodes[i], q = nodes[j], dx = q.x - p.x || 0.1, dy = q.y - p.y || 0.1, k = 700 * a / Math.max(100, dx * dx + dy * dy); q.vx += dx * k; q.vy += dy * k; p.vx -= dx * k; p.vy -= dy * k;
    }
    if (a < 0.12 && nodes.length * edges.length < 40000) for (const { a: p, b: q } of edges) for (const n of nodes) {   // 남의 선 위에 놓이면 이어진 것처럼 보이므로 옆으로 비킨다. 처음부터 비키면 엉킨 채 굳으므로 자리가 거의 잡힌 뒤에만
      if (n === p || n === q) continue;
      const ex = q.x - p.x, ey = q.y - p.y, t = ((n.x - p.x) * ex + (n.y - p.y) * ey) / (ex * ex + ey * ey || 1); if (t <= 0 || t >= 1) continue;
      const dx = n.x - p.x - ex * t, dy = n.y - p.y - ey * t, d = Math.hypot(dx, dy) || 0.1; if (d < 26) { const k = (26 - d) / d * 0.12; n.vx += dx * k; n.vy += dy * k; }
    }
    for (const n of nodes) { n.vx = (n.vx - n.x * gx * a) * 0.6; n.vy = (n.vy - n.y * gy * a) * 0.6; n.x += n.vx; n.y += n.vy; }
  }
}

export class NoteMap {
  // o: { main, state, bodies, titleOf, menuBtn }
  constructor(o) { Object.assign(this, o); this.here = null; this.pos = new Map(); this.hands = new Map(); }
  match(hash) { return hash === '#/map'; }
  // 로그인한 사람이 바뀌었다
  reset() { this.here = null; this.pos.clear(); }
  show() {
    document.title = tr('메모 지도') + ' - Notepia'; if (this.watch) this.watch.disconnect(); cancelAnimationFrame(this.frame); this.frame = 0;
    this.nodes = []; this.edges = []; this.sig = null; this.at = 0; this.view = { x: 0, y: 0, k: 1 }; this.free = true; this.w = this.tall = 0; this.hands.clear(); this.lit = null;   // free: 아직 손으로 옮기지 않아서 모두 보이게 맞춘다
    this.lines = el('g', { class: 'map-lines' }); this.dots = el('g', {}); this.svg = el('svg', { role: 'group', 'aria-label': tr('메모 지도') }, this.lines, this.dots); this.note = h('p', { class: 'map-note dim', role: 'status' });
    const btn = (label, ico, run) => h('button', { type: 'button', class: 'ghost', title: label, 'aria-label': label, onclick: run }, icon(ico));
    this.tools = h('div', { class: 'map-tools' }, btn(tr('크게'), 'plus', () => this.zoom(1.4)), btn(tr('작게'), 'minus', () => this.zoom(1 / 1.4)), btn(tr('모두 보이기'), 'fit', () => { this.free = true; this.fit(); this.paint(); }));
    this.host = h('div', { class: 'map' }, this.svg, this.note, this.tools); this.listen();
    this.main.replaceChildren(h('header', { class: 'top cx-top' }, this.menuBtn(), h('h1', {}, tr('메모 지도'))), this.host);
    this.watch = new ResizeObserver(() => { const w = this.host.clientWidth, t = this.host.clientHeight; if (!w || !t || (w === this.w && t === this.tall)) return; const first = !this.w; this.w = w; this.tall = t; if (first) this.draw(); else { if (this.free) this.fit(); this.paint(); } }); this.watch.observe(this.host);
    this.bodies.retry(); this.draw();
  }
  // 목록이나 읽은 본문이 바뀔 때마다 불린다. 다른 화면이면 아무것도 하지 않는다
  draw() {
    if (!this.host || !this.host.isConnected || !this.w) return;
    const notes = this.state.notes.filter((n) => !n.trashed); this.bodies.fill(notes);
    const wait = this.bodies.loading, missed = this.bodies.missed(notes), g = graphOf(notes, (id) => this.bodies.links(id)), sig = g.edges.map(({ a, b }) => a.id + b.id).sort().join();
    this.titles = new Map(notes.map((n) => [n.id, n]));
    if (sig !== this.sig && !(wait && Date.now() - this.at < 600)) {   // 읽는 동안에는 너무 자주 다시 놓지 않는다
      this.sig = sig; this.at = Date.now(); this.nodes = g.nodes; this.edges = g.edges;
      for (const n of g.nodes) { const p = this.pos.get(n.id); if (p) { n.x = p.x; n.y = p.y; } }
      arrange(g.nodes, g.edges, this.w / this.tall); this.build();
    } else this.label();
    this.note.replaceChildren(...(wait ? [tr('여는 중…')] : missed ? [tr('메모 {0}개는 못 읽었어요.', missed) + ' ', h('button', { type: 'button', onclick: () => { this.bodies.retry(); this.draw(); } }, tr('다시 읽기'))] : this.nodes.length ? [] : [tr('[[ 로 이은 메모 없음')]));
    this.note.classList.toggle('mid', !this.nodes.length); this.tools.hidden = !this.nodes.length;
  }
  build() {
    const had = document.activeElement && this.dots.contains(document.activeElement) && document.activeElement.dataset.id; this.lit = null;
    for (const e of this.edges) e.el = el('line', {});
    for (const n of this.nodes) {
      const r = radius(n), was = this.pos.get(n.id); n.sx = was ? was.x : n.x; n.sy = was ? was.y : n.y; this.pos.set(n.id, { x: n.x, y: n.y });
      n.name = el('text', { y: r + NAME + 2, 'text-anchor': 'middle' }); n.lock = el('path', { class: 'map-lock', d: 'M-3.500 -.5h7v5h-7zM-2 -.5v-1.500a2 2 0 0 1 4 0v1.500' });
      n.el = el('a', { class: 'map-dot', href: '#/n/' + n.id, 'data-id': n.id, draggable: 'false' }, el('circle', { class: 'map-hit', r: Math.max(r + 6, 16) }), el('circle', { class: 'map-ball', r }), n.lock, n.name);
      n.el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') this.light(n); }); n.el.addEventListener('pointerleave', () => this.light(null));
      n.el.addEventListener('focus', () => { if (n.el.matches(':focus-visible')) { this.light(n); this.reveal(n); } }); n.el.addEventListener('blur', () => this.light(null));
    }
    this.lines.replaceChildren(...this.edges.map((e) => e.el)); this.dots.replaceChildren(...this.nodes.map((n) => n.el)); this.label(); if (this.free) this.fit();
    if (had) { const n = this.nodes.find((x) => x.id === had); if (n) n.el.focus({ preventScroll: true }); }
    this.began = performance.now(); this.paint();
  }
  // 제목, 잠금, 마지막에 연 메모. 서로 겹치는 이름은 선이 많은 메모 것만 보인다
  label() {
    const pen = this.pen || (this.pen = document.createElement('canvas').getContext('2d')); pen.font = NAME + 'px ' + getComputedStyle(document.body).fontFamily;
    for (const n of this.nodes) {
      const x = this.titles.get(n.id); if (!x) continue;
      const full = this.titleOf(x), all = [...full], short = all.length > 22 ? all.slice(0, 21).join('') + '…' : full;
      if (n.name.textContent !== short) { n.name.textContent = short; n.wide = pen.measureText(short).width; }
      n.el.setAttribute('aria-label', full + (x.locked ? ', ' + tr('잠근 메모') : '')); n.lock.style.display = x.locked ? '' : 'none'; n.el.classList.toggle('here', n.id === this.here);
    }
    this.thin();
  }
  thin() {
    const k = this.view.k, kept = [], rank = [...this.nodes].sort((a, b) => (b.id === this.here) - (a.id === this.here) || b.deg - a.deg);
    const boxes = this.nodes.map((n) => { const r = radius(n) + 1; return [n, n.x * k - r, n.y * k - r, n.x * k + r, n.y * k + r]; });
    for (const n of rank) {
      const x = n.x * k, y = n.y * k + radius(n) + 2, w = (n.wide || 0) / 2 + 3, b = [n, x - w, y, x + w, y + NAME + 3], hit = (o) => o[0] !== n && b[1] < o[3] && b[3] > o[1] && b[2] < o[4] && b[4] > o[2];
      const show = !kept.some(hit) && !boxes.some(hit); n.el.classList.toggle('mute', !show); if (show) kept.push(b);
    }
  }
  light(n) {
    if (this.hands.size && n) return;
    this.lit = n; this.host.classList.toggle('lit', !!n);
    for (const x of this.nodes) x.el.classList.toggle('on', !!n && n.near.has(x.id)); for (const e of this.edges) e.el.classList.toggle('on', !!n && (e.a === n || e.b === n));
  }

  // ---------- 보는 자리 ----------
  fit() {
    if (!this.nodes.length || !this.w) return;
    const xs = this.nodes.map((n) => n.x), ys = this.nodes.map((n) => n.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), side = Math.min(80, this.w * 0.16);
    const k = Math.max(MIN, Math.min(1.4, (this.w - side * 2) / Math.max(1, x1 - x0), (this.tall - 110) / Math.max(1, y1 - y0)));
    this.view = { k, x: this.w / 2 - (x0 + x1) / 2 * k, y: this.tall / 2 - 10 - (y0 + y1) / 2 * k }; this.thin();
  }
  zoom(by, x = this.w / 2, y = this.tall / 2) {
    const v = this.view, k = Math.max(MIN, Math.min(MAX, v.k * by)), r = k / v.k; this.free = false;
    this.view = { k, x: x - (x - v.x) * r, y: y - (y - v.y) * r }; this.thin(); this.paint();
  }
  shift(dx, dy) { this.free = false; this.view = { ...this.view, x: this.view.x + dx, y: this.view.y + dy }; this.paint(); }
  reveal(n) {
    const v = this.view, x = n.x * v.k + v.x, y = n.y * v.k + v.y, dx = Math.max(60 - x, 0) || Math.min(this.w - 60 - x, 0), dy = Math.max(40 - y, 0) || Math.min(this.tall - 60 - y, 0);
    if (dx || dy) this.shift(dx, dy);
  }
  listen() {
    const el = this.host, svg = this.svg, at = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let moved = false;
    svg.addEventListener('pointerdown', (e) => { if (e.button) return; if (!this.hands.size) moved = false; this.hands.set(e.pointerId, at(e)); });
    svg.addEventListener('pointermove', (e) => {
      const from = this.hands.get(e.pointerId); if (!from) return;
      const to = at(e), other = [...this.hands].find(([id]) => id !== e.pointerId);
      if (!moved) { if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 5) return; moved = true; this.light(null); el.classList.add('held'); }
      if (!svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId);   // 누르자마자 잡으면 점을 눌러도 click 이 점으로 가지 않는다
      this.hands.set(e.pointerId, to);
      if (!other) { this.shift(to[0] - from[0], to[1] - from[1]); return; }
      const o = other[1], far = (p) => Math.max(20, Math.hypot(p[0] - o[0], p[1] - o[1])); this.shift((to[0] - from[0]) / 2, (to[1] - from[1]) / 2); this.zoom(far(to) / far(from), (to[0] + o[0]) / 2, (to[1] + o[1]) / 2);
    });
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) svg.addEventListener(n, (e) => { if (n === 'pointerleave' && svg.hasPointerCapture(e.pointerId)) return; this.hands.delete(e.pointerId); if (!this.hands.size) el.classList.remove('held'); });
    svg.addEventListener('click', (e) => { if (moved && e.detail) { e.preventDefault(); e.stopPropagation(); } moved = false; }, true);   // 끌다가 놓은 것은 누른 것이 아니다
    svg.addEventListener('dragstart', (e) => e.preventDefault());
    svg.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.005), ...at(e)); }, { passive: false });
  }
  paint() { if (!this.frame) this.frame = requestAnimationFrame((t) => { this.frame = 0; this.put(t); }); }
  put(now) {
    if (!this.host.isConnected) return;
    const { x, y, k } = this.view, t = calm() ? 1 : Math.max(0, Math.min(1, (now - (this.began || 0)) / EASE)), s = t * (2 - t);
    for (const n of this.nodes) { n.px = (n.sx + (n.x - n.sx) * s) * k + x; n.py = (n.sy + (n.y - n.sy) * s) * k + y; n.el.setAttribute('transform', `translate(${n.px.toFixed(1)} ${n.py.toFixed(1)})`); }
    for (const { a, b, el } of this.edges) { el.setAttribute('x1', a.px.toFixed(1)); el.setAttribute('y1', a.py.toFixed(1)); el.setAttribute('x2', b.px.toFixed(1)); el.setAttribute('y2', b.py.toFixed(1)); }
    if (t < 1) this.paint();
  }
}
