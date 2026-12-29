// 메모 속 손글씨. 획 하나가 노드 하나라서, 둘이 한꺼번에 그려도 둘 다 남고, 되돌리기가 획마다 되고, 획을 그을 때마다 그 획만 오간다.
// 펜은 대자마자 써지고, 손가락과 마우스는 한 번 누르면 쓰기가 켜진다. 획의 꼴과 그림은 drawdata.js, 펜 입력은 ink.js.
import { tr } from './i18n.js';
import { Node } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { yUndoPluginKey } from '@tiptap/y-tiptap';
import { h, icon } from './dom.js';
import { penInput, hits } from './ink.js';
import { COLORS, WIDTH, HEIGHT, TALL, WIDE, pack, unpack, sparse, shape, sheet, layer, bottomOf } from './drawdata.js';

const KEEP = 'notepia.pen', RUB = 7, ROOM = 60, GROW = 200, LOW = 80;
const NAMES = [tr('기본 색'), tr('빨강'), tr('파랑'), tr('초록'), tr('금색')], SIZES = { p: [2, 3.5, 6], m: [12, 20, 30] }, SIZE_NAMES = [tr('가는 선'), tr('보통 선'), tr('굵은 선')];
const pens = { tool: 'p', p: { color: 0, size: 0 }, m: { color: 4, size: 1 } };
try { const k = JSON.parse(localStorage.getItem(KEEP)); for (const t of ['p', 'm']) if (k && k[t] && NAMES[k[t].color] && SIZES[t][k[t].size]) pens[t] = { color: k[t].color, size: k[t].size }; } catch (e) { /* 처음이거나 저장소를 못 쓰는 브라우저 */ }
const keep = () => { try { localStorage.setItem(KEEP, JSON.stringify({ p: pens.p, m: pens.m })); } catch (e) { /* 저장 못 해도 지금은 바뀐다 */ } };
let open = null;   // 지금 쓰고 있는 손글씨

const num = (v, low, high, base) => { const n = Math.round(Number(v)); return n ? Math.max(low, Math.min(high, n)) : base; };
const sizeOf = (n) => ({ w: num(n.attrs.w, 40, WIDE, WIDTH), h: num(n.attrs.h, LOW, TALL, HEIGHT) });

class DrawView {
  constructor({ node, editor, getPos }, onScan) {
    Object.assign(this, { node, editor, getPos, onScan, items: [], live: null, rubbed: new Set() });
    this.marks = layer(); this.lines = layer(); this.svg = sheet(this.marks, this.lines); this.svg.setAttribute('aria-label', tr('손글씨'));
    this.grip = h('div', { class: 'draw-grip', title: tr('높이 바꾸기') });
    this.dom = h('div', { class: 'draw', contenteditable: 'false', tabindex: '-1', dir: 'ltr' }, this.svg, this.grip); this.dom.view = this;
    this.dom.addEventListener('click', () => { if (!this.on) this.start(); });
    this.pen = penInput(this.svg, {
      pick: (e) => { if (!this.able || (!this.on && e.pointerType !== 'pen')) return null; if (!e.asking && !this.on) this.start(); return pens.tool === 'e' ? 'erase' : 'draw'; },
      point: (e) => { const r = this.svg.getBoundingClientRect(), k = this.vw / r.width; return [Math.max(0, Math.min(this.vw, (e.clientX - r.left) * k)), Math.max(0, Math.min(this.vh, (e.clientY - r.top) * k))]; },
      onStart: (how, pts) => { this.how = how; this.seen = 0; if (how === 'draw') { const t = pens[pens.tool]; this.live = { kind: pens.tool, color: t.color, width: SIZES[pens.tool][t.size], pressed: pts[0][2] != null, points: [] }; } this.move(pts); },
      onMove: (pts) => this.move(pts),
      onEnd: (pts) => { this.move(pts); this.finish(); },
      onCancel: () => { this.wipe(); this.rubbed.forEach((x) => x.el.classList.remove('rubbed')); this.rubbed.clear(); this.fit(); }
    });
    this.grip.addEventListener('pointerdown', (e) => this.stretch(e));
    this.watch = new ResizeObserver(() => this.fit()); this.watch.observe(this.dom);
    this.take(node); this.fit();
  }
  get able() { return !this.gone && this.editor.isEditable; }
  // ---------- 편집기와 주고받기 ----------
  update(node) { if (node.type !== this.node.type) return false; if (node !== this.node) { this.take(node); this.fit(); } return true; }
  selectNode() { this.picked = true; this.dom.classList.add('ProseMirror-selectednode'); }
  deselectNode() { this.picked = false; this.dom.classList.remove('ProseMirror-selectednode'); }
  stopEvent(e) { return !(this.picked && !this.on && /^(copy|cut|paste|key)/.test(e.type)); }   // 통째로 고른 때의 복사와 지우기는 편집기가 맡는다
  ignoreMutation() { return true; }
  destroy() { this.gone = true; this.close(); this.pen.stop(); this.watch.disconnect(); }
  // 바뀐 획만 다시 그린다
  take(node) {
    this.node = node; const old = this.items, next = []; node.forEach((n) => next.push(n));
    let a = 0, z = 0; while (a < old.length && a < next.length && old[a].s === next[a].attrs.s) a++;
    while (z < old.length - a && z < next.length - a && old[old.length - 1 - z].s === next[next.length - 1 - z].attrs.s) z++;
    old.slice(a, old.length - z).forEach((x) => { if (x.el) x.el.remove(); this.rubbed.delete(x); });
    const tail = z ? old.slice(old.length - z) : [], fresh = next.slice(a, next.length - z).map((n) => { const t = unpack(n.attrs.s); return { s: n.attrs.s, t, el: t && shape(t) }; });
    for (const x of fresh) if (x.t) { const host = x.t.kind === 'm' ? this.marks : this.lines, after = tail.find((y) => y.t && y.t.kind === x.t.kind); host.insertBefore(x.el, after ? after.el : null); }
    this.items = [...old.slice(0, a), ...fresh, ...tail]; this.dom.classList.toggle('empty', !this.items.length);
  }
  // 만든 화면의 너비로 저장해 두고, 더 좁은 화면에서는 줄여서 보인다. 쓰는 동안에는 넓은 화면을 다 쓴다
  fit(tall) {
    const { w, h: high } = sizeOf(this.node), room = Math.min(WIDE, Math.floor(this.dom.clientWidth)); if (this.live) return;
    this.vw = this.on ? Math.max(w, room) : w; this.vh = tall || this.tall || high;
    this.svg.setAttribute('viewBox', `0 0 ${this.vw} ${this.vh}`); this.svg.style.width = this.vw + 'px'; this.svg.style.aspectRatio = this.vw + ' / ' + this.vh;
  }
  // 문서 고치기. 획마다 따로 되돌아가게 앞뒤를 끊는다
  edit(fn) {
    if (!this.able) return;
    const { state, view } = this.editor, undo = yUndoPluginKey.getState(state), um = undo && undo.undoManager, t = state.tr, pos = this.getPos(); fn(t, pos); if (!t.docChanged) return;
    if (um) um.stopCapturing(); view.dispatch(t); if (um) um.stopCapturing();
  }
  // ---------- 쓰기 ----------
  move(pts) {
    if (this.how === 'erase') {
      const r = RUB * this.vw / (this.svg.getBoundingClientRect().width || this.vw);
      for (const p of pts.slice(this.seen)) for (const x of this.items) if (x.t && !this.rubbed.has(x) && hits(x.t.points, p, r, x.t.width / 2)) { this.rubbed.add(x); x.el.classList.add('rubbed'); }
      this.seen = pts.length; return;
    }
    if (!this.live) return;
    this.live.points = sparse(pts); if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; if (this.live) this.paint(); });
  }
  paint() { const t = this.live, first = !this.ghost; this.ghost = shape({ ...t, points: t.points.map(([x, y, p]) => [x, y, p ?? 0.5]) }, this.ghost); if (first) (t.kind === 'm' ? this.marks : this.lines).append(this.ghost); }
  wipe() { cancelAnimationFrame(this.frame); this.frame = 0; if (this.ghost) this.ghost.remove(); this.ghost = this.live = null; }
  finish() {
    if (this.how === 'erase') {
      const at = this.items.flatMap((x, i) => (this.rubbed.has(x) ? [i] : [])).reverse(); this.rubbed.clear();
      this.edit((t, pos) => at.forEach((i) => t.delete(pos + 1 + i, pos + 2 + i))); return;
    }
    const t = this.live; if (!t) return;
    const s = pack(t), low = bottomOf(t), { w, h: high } = sizeOf(this.node), vw = this.vw; this.wipe();
    this.edit((x, pos) => {
      x.insert(pos + this.node.nodeSize - 1, this.node.type.schema.nodes.stroke.create({ s }));
      if (vw > w) x.setNodeAttribute(pos, 'w', vw);
      if (low > high - ROOM && high < TALL) x.setNodeAttribute(pos, 'h', Math.min(TALL, Math.max(high, Math.ceil(low)) + GROW));   // 아래까지 쓰면 자리를 늘린다
    });
  }
  // 아래 손잡이를 끌어 높이 바꾸기. 쓴 것보다 작아지지는 않는다
  stretch(e) {
    if (e.button || !this.able) return;
    e.preventDefault(); const { w, h: high } = sizeOf(this.node), from = e.clientY, k = this.vw / this.svg.getBoundingClientRect().width, least = Math.max(LOW, ...this.items.map((x) => (x.t ? Math.ceil(bottomOf(x.t)) + 8 : 0)));
    this.grip.setPointerCapture(e.pointerId);
    const go = (x) => { this.tall = Math.round(Math.max(Math.min(least, TALL), Math.min(TALL, high + (x.clientY - from) * k))); this.fit(); };
    const end = (x) => { this.grip.removeEventListener('pointermove', go); this.grip.removeEventListener('pointerup', end); this.grip.removeEventListener('pointercancel', end); const to = x.type === 'pointerup' && this.tall; this.tall = 0; if (to && to !== high) this.edit((t, pos) => t.setNodeAttribute(pos, 'h', to)); this.fit(); };
    this.grip.addEventListener('pointermove', go); this.grip.addEventListener('pointerup', end); this.grip.addEventListener('pointercancel', end);
  }
  // ---------- 켜고 끄기 ----------
  start() {
    if (this.on || !this.able) return;
    if (open) open.close();
    open = this; this.on = true; this.dom.classList.add('on'); if (pens.tool === 'e') pens.tool = 'p';
    const main = this.dom.closest('main') || document.body, tools = main.querySelector('.tools');
    this.bar = this.tools(tools ? tools.offsetHeight : 0); if (tools) { tools.hidden = true; tools.after(this.bar); } else main.prepend(this.bar);   // 편집 도구 자리에 그대로 들어가 화면이 밀리지 않는다
    const blur = () => { if (this.on && document.activeElement && (document.activeElement === this.editor.view.dom)) document.activeElement.blur(); }; blur(); requestAnimationFrame(() => requestAnimationFrame(blur));   // 화면 자판을 내린다
    this.onKey = (e) => {
      const k = e.key.toLowerCase(); if (e.target.closest && e.target.closest('input, textarea, select, dialog')) return;
      if (k === 'escape') this.close(); else if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) this.step(k === 'y' || e.shiftKey); else return;
      e.preventDefault(); e.stopPropagation();
    };
    this.onOut = (e) => { const path = e.composedPath(); if (!path.includes(this.dom) && !path.includes(this.bar)) this.close(); };
    document.addEventListener('keydown', this.onKey, true); setTimeout(() => { if (this.on) document.addEventListener('click', this.onOut, true); });
    this.fit();
  }
  close() {
    if (!this.on) return;
    this.on = false; if (open === this) open = null; this.pen.cancel(); this.dom.classList.remove('on');
    const tools = this.bar.parentElement && this.bar.parentElement.querySelector('.tools:not(.draw-bar)'); this.bar.remove(); if (tools) tools.hidden = false;
    document.removeEventListener('keydown', this.onKey, true); document.removeEventListener('click', this.onOut, true);
    if (this.gone) return;
    if (!this.items.length) this.remove(); else this.fit();   // 아무것도 안 쓰고 닫으면 빈 칸을 남기지 않는다
  }
  remove() { this.edit((t, pos) => { t.delete(pos, pos + this.node.nodeSize); }); }
  step(redo) { this.pen.cancel(); this.editor.commands[redo ? 'redo' : 'undo'](); }
  tools(high) {
    const btn = (label, on, ...kids) => h('button', { type: 'button', title: label, 'aria-label': label, onclick: on }, ...kids), draw = () => {
      const t = pens[pens.tool]; kinds.forEach(([k, b]) => b.setAttribute('aria-pressed', String(k === pens.tool)));
      colors.forEach((b, i) => { b.setAttribute('aria-pressed', String(!!t && i === t.color)); b.disabled = !t; }); sizes.forEach((b, i) => { b.setAttribute('aria-pressed', String(!!t && i === t.size)); b.disabled = !t; });
    };
    const set = (k, v) => () => { if (k === 'tool') pens.tool = v; else pens[pens.tool][k] = v; keep(); draw(); };
    const kinds = [['p', tr('펜'), 'pen'], ['m', tr('형광펜'), 'marker'], ['e', tr('지우개'), 'eraser']].map(([k, label, ico]) => [k, btn(label, set('tool', k), icon(ico))]);
    const colors = Array.from({ length: COLORS }, (_, i) => btn(NAMES[i], set('color', i), h('span', { class: 'draw-color pen-' + i }))), sizes = SIZE_NAMES.map((n, i) => btn(n, set('size', i), h('span', { class: 'draw-size', style: 'height:' + [2, 4, 7][i] + 'px' })));
    const gap = () => h('span', { class: 'draw-gap' });
    const bar = h('div', { class: 'tools draw-bar', role: 'toolbar', 'aria-label': tr('손글씨 도구'), style: high ? 'min-height:' + high + 'px' : null }, kinds.map(([, b]) => b), gap(), colors, gap(), sizes, gap(),
      btn(tr('되돌리기'), () => this.step(false), icon('undo')), btn(tr('다시 하기'), () => this.step(true), icon('redo')), gap(),
      this.onScan && btn(tr('글자 읽기'), () => { if (!this.items.length) return; const json = this.node.toJSON(), after = () => this.getPos() + this.node.nodeSize; this.close(); this.onScan(json, after); }, icon('scan')),
      btn(tr('지우기'), () => { const some = this.items.length; this.close(); if (some) this.remove(); }, icon('trash')),
      h('button', { type: 'button', class: 'draw-done', onclick: () => this.close() }, tr('완료')));
    draw(); return bar;
  }
}

const read = (el) => { try { const j = JSON.parse(el.getAttribute('data-drawing')); return j && j.type === 'drawing' ? j : null; } catch (e) { return null; } };
const Drawing = Node.create({
  name: 'drawing', group: 'block', content: 'stroke*', atom: true, isolating: true, draggable: false,
  addOptions: () => ({ onScan: null }),
  addAttributes: () => ({ w: { default: WIDTH, rendered: false }, h: { default: HEIGHT, rendered: false } }),
  parseHTML: () => [{ tag: 'div[data-drawing]', priority: 100, getAttrs: (el) => { const j = read(el); return j ? { w: num(j.attrs && j.attrs.w, 40, WIDE, WIDTH), h: num(j.attrs && j.attrs.h, LOW, TALL, HEIGHT) } : false; }, getContent: (el, schema) => schema.nodeFromJSON({ type: 'drawing', content: (read(el).content || []).filter((n) => n.type === 'stroke' && unpack(n.attrs && n.attrs.s)).map((n) => ({ type: 'stroke', attrs: { s: n.attrs.s } })) }).content }],
  renderHTML: ({ node }) => ['div', { 'data-drawing': JSON.stringify(node.toJSON()) }],
  renderText: () => '',
  renderMarkdown: () => '[그림: 손글씨]',
  addNodeView() { return (props) => new DrawView(props, this.options.onScan); },
  addKeyboardShortcuts: () => ({ Enter: ({ editor }) => { const s = editor.state.selection, d = s instanceof NodeSelection && s.node.type.name === 'drawing' && editor.view.nodeDOM(s.from); if (!d || !d.view) return false; d.view.start(); return true; } })
});
const Stroke = Node.create({ name: 'stroke', draggable: false, addAttributes: () => ({ s: { default: '', rendered: false } }), renderHTML: () => ['div'] });
export const drawingKit = (options) => [Drawing.configure(options), Stroke];

// 커서 자리에(빈 줄이면 그 줄에, 목록이나 표 안이면 그 아래에) 넣고 바로 쓰기를 켠다
export function startDrawing(editor) {
  if (!editor.isEditable) return;
  const t = editor.state.tr, { $from } = t.selection, blank = $from.depth === 1 && $from.parent.type.name === 'paragraph' && !$from.parent.content.size;
  const from = blank ? $from.before(1) : $from.depth ? $from.after(1) : t.selection.to, to = blank ? $from.after(1) : from, { drawing, paragraph } = editor.schema.nodes;
  t.replaceWith(from, to, drawing.create({ w: Math.max(WIDTH, Math.min(WIDE, Math.floor(editor.view.dom.clientWidth))) })); const end = from + t.doc.nodeAt(from).nodeSize; if (end >= t.doc.content.size) t.insert(end, paragraph.create());
  t.setSelection(TextSelection.near(t.doc.resolve(end + 1))); editor.view.dispatch(t);
  const d = editor.view.nodeDOM(from); if (d && d.view) { d.view.start(); d.scrollIntoView({ block: 'nearest' }); }
}
