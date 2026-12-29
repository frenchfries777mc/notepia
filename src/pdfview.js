// 메모에 올린 PDF 를 앱 안에서 열고 그 위에 형광펜과 펜으로 쓰는 화면. 필기의 자료는 pdfmarks.js, 획 받기는 ink.js.
// 쪽은 보이는 것만 그리고 지나가면 지운다(아이패드는 그림 메모리가 적다). 필기는 그 위에 SVG 로 얹어서 확대해도 흐려지지 않는다.
import { tr, rtl } from './i18n.js';
import * as Y from 'yjs';
import { h, icon, toast } from './dom.js';
import { pdfOpen } from './files.js';
import { fileKept } from './offline.js';
import { popup } from './shelf.js';
import { saveFile } from './shell.js';
import { markedPdf, askUpdate } from './export.js';
import { penInput, curve, bends, hits } from './ink.js';
import { LIGHT, PEN, PEN_W, readMark, writeMark, linesOf, snap, sparse } from './pdfmarks.js';

const NS = 'http://www.w3.org/2000/svg', MAX = 5, MIN = 0.5, WIDE = 900, AREA = 12e6;   // AREA: 아이패드가 그릴 수 있는 캔버스 넓이보다 조금 작게
const COLORS = { light: [LIGHT, [tr('노랑'), tr('초록'), tr('파랑'), tr('분홍')]], pen: [PEN, [tr('검정'), tr('파랑'), tr('빨강')]] };
const last = { light: 0, pen: 0 };   // 마지막에 고른 색
const svg = (cls, w, ht) => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('class', cls); s.setAttribute('viewBox', `0 0 ${w} ${ht}`); s.setAttribute('preserveAspectRatio', 'none'); s.setAttribute('aria-hidden', 'true'); return s; };
function paint(el, m) {
  el.setAttribute('d', curve(m.pts)); el.setAttribute('stroke', m.color); el.setAttribute('stroke-width', m.width); el.setAttribute('stroke-linecap', m.flat ? 'butt' : 'round'); return el;
}
const pathOf = (m) => paint(document.createElementNS(NS, 'path'), m);

export class PdfView {
  constructor({ file, sync, canEdit, onClose }) {
    Object.assign(this, { file, sync, canEdit, onClose, tool: null, zoom: 1, s: 1, pages: [], marks: new Map(), closed: false });
    this.map = sync.doc.getMap('pdf'); this.head = file.path + '|';
    this.undo = new Y.UndoManager(this.map, { trackedOrigins: new Set([this]), captureTimeout: 1e9 });   // 획 하나가 되돌리기 한 번. 시작할 때마다 끊는다
    const btn = (label, ico, on, cls = 'ghost') => h('button', { type: 'button', class: cls, title: label, 'aria-label': label, onclick: on }, icon(ico));
    this.count = h('span', { class: 'dim pdf-count' }); this.state = h('p', { class: 'dim pdf-state', role: 'status' }, tr('여는 중…'));
    this.saveBtn = btn(tr('PDF 저장'), 'export', () => this.save()); this.saveBtn.disabled = true;
    this.tools = [['light', tr('형광펜'), 'marker'], ['pen', tr('펜'), 'pen'], ['erase', tr('지우개'), 'eraser']].map(([id, label, ico]) => { const b = btn(label, ico, () => this.pick(this.tool === id ? null : id)); b.dataset.tool = id; return b; });
    this.colors = h('div', { class: 'pdf-colors', role: 'group', 'aria-label': tr('색') });
    this.back = btn(tr('되돌리기'), 'undo', () => this.undo.undo()); this.again = btn(tr('다시 하기'), 'redo', () => this.undo.redo());
    this.list = h('div', { class: 'pdf-pages' }); this.box = h('div', { class: 'pdf-scroll', tabindex: '0', dir: 'ltr' }, this.state, this.list);
    const shut = btn(tr('닫기'), 'close', () => this.leave());
    this.root = h('section', { class: 'pdf', role: 'dialog', 'aria-modal': 'true', 'aria-label': file.name },
      h('div', { class: 'pdf-start' }, shut, h('strong', { title: file.name }, file.name)),
      canEdit && h('div', { class: 'pdf-tools', role: 'toolbar', 'aria-label': tr('필기 도구') }, this.tools, this.colors, this.back, this.again),
      h('div', { class: 'pdf-end' }, this.count, h('div', { class: 'pdf-zoom' }, btn(tr('작게'), 'minus', () => this.zoomBy(1 / 1.25)), btn(tr('크게'), 'plus', () => this.zoomBy(1.25))), this.saveBtn), this.box);
    this.focused = document.activeElement; this.app = document.getElementById('app'); this.app.inert = true; document.body.append(this.root); shut.focus();
    history.pushState({ pdf: 1 }, '');   // 휴대폰의 뒤로 가기가 메모가 아니라 이 화면을 닫게
    this.onPop = () => this.close(); window.addEventListener('popstate', this.onPop);
    this.onKey = (e) => this.key(e); window.addEventListener('keydown', this.onKey, true);
    this.onMap = (e) => e.keysChanged.forEach((k) => this.draw(k)); this.map.observe(this.onMap);
    this.undo.on('stack-item-added', () => this.drawTools()); this.undo.on('stack-item-popped', () => this.drawTools()); this.undo.on('stack-cleared', () => this.drawTools());
    this.drawTools(); this.open();
  }
  async open() {
    try {
      this.blob = await fileKept(this.file.path); if (this.closed) return; this.saveBtn.disabled = false;
      const pdf = await pdfOpen(this.blob); if (this.closed) { pdf.close(); return; } this.pdf = pdf;
      const all = await Promise.all(Array.from({ length: pdf.doc.numPages }, (_, i) => pdf.doc.getPage(i + 1))); if (this.closed) return;
      this.wide = Math.max(...all.map((page) => page.getViewport({ scale: 1 }).width));
      this.pages = all.map((page, i) => {   // 가로 쪽이 섞여 있어도 모두 같은 너비로. k 는 그 쪽만의 배율
        const view = page.getViewport({ scale: 1 }), k = this.wide / view.width, w = view.width, ht = view.height, light = svg('pdf-light', w, ht), pen = svg('pdf-pen', w, ht);
        const el = h('div', { class: 'pdf-page', role: 'img', 'aria-label': tr('{0}쪽', i + 1), style: `width:calc(var(--s) * ${w * k}px);height:calc(var(--s) * ${ht * k}px)` }, light, pen);
        return { n: i + 1, page, view, k, w, h: ht, el, light, pen, turn: 0 };
      });
    } catch (e) {
      if (this.closed) return; console.warn(e);
      this.state.textContent = e.name === 'PasswordException' ? tr('암호가 걸린 PDF라서 여기서는 열 수 없어요.') : tr('PDF를 열지 못했어요.'); return;
    }
    this.state.remove(); this.list.append(...this.pages.map((p) => p.el)); this.fit();
    for (const k of this.map.keys()) this.draw(k);
    this.eye = new IntersectionObserver((list) => { for (const x of list) { const p = this.pages[[...this.list.children].indexOf(x.target)]; p.near = x.isIntersecting; if (p.near) this.render(p); else this.wipe(p); } }, { root: this.box, rootMargin: '60% 0px' });
    this.pages.forEach((p) => this.eye.observe(p.el));
    this.size = new ResizeObserver(() => { if (this.box.clientWidth !== this.was) this.keep(() => this.fit()); }); this.size.observe(this.box);
    this.box.addEventListener('scroll', () => this.where(), { passive: true }); this.where();
    this.box.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 100), e.clientX, e.clientY); } }, { passive: false });
    this.listen();
  }

  // ---------- 크기와 자리 ----------
  fit() { this.was = this.box.clientWidth; this.set(this.zoom); }
  set(zoom) {
    this.zoom = Math.max(MIN, Math.min(MAX, zoom)); this.s = Math.min(WIDE, this.was - 24) / this.wide * this.zoom; this.list.style.setProperty('--s', this.s);
    clearTimeout(this.sharpT); this.sharpT = setTimeout(() => this.pages.forEach((p) => p.near && this.render(p)), 180);   // 벌리는 동안은 늘려 보이다가 멈추면 또렷하게
  }
  // 화면의 (x, y) 아래에 있던 곳이 크기를 바꾼 뒤에도 그 자리에 있게 한다
  keep(fn, x, y) {
    const b = this.box.getBoundingClientRect(); x ??= b.left + b.width / 2; y ??= b.top + b.height / 2;
    const p = this.near(y); if (!p) { fn(); return; }
    const r = p.el.getBoundingClientRect(), u = (x - r.left) / r.width, v = (y - r.top) / r.height; fn();
    const q = p.el.getBoundingClientRect(); this.box.scrollBy(q.left + u * q.width - x, q.top + v * q.height - y);
  }
  near(y) { let a = 0, b = this.pages.length - 1; while (a < b) { const m = (a + b) >> 1; if (this.pages[m].el.getBoundingClientRect().bottom < y) a = m + 1; else b = m; } return this.pages[a]; }
  zoomBy(k, x, y) { if (this.pages.length) this.keep(() => this.set(this.zoom * k), x, y); }
  where() { const b = this.box.getBoundingClientRect(), p = this.near(b.top + b.height / 2); this.count.textContent = p.n + ' / ' + this.pages.length; }

  // ---------- 쪽 그리기 ----------
  async render(p) {
    const scale = Math.min(this.s * p.k * Math.min(3, devicePixelRatio || 1), Math.sqrt(AREA / (p.w * p.h))); if (p.scale === scale) return;
    if (p.task) p.task.cancel(); const turn = ++p.turn, view = p.page.getViewport({ scale }), canvas = document.createElement('canvas'); p.scale = scale;
    canvas.width = Math.round(view.width); canvas.height = Math.round(view.height);
    try {
      p.task = p.page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: view }); await p.task.promise; if (turn !== p.turn) throw null;
      p.task = null; if (p.canvas) { p.canvas.replaceWith(canvas); p.canvas.width = 0; } else p.el.prepend(canvas); p.canvas = canvas;
      if (this.canEdit && !p.lines) { p.lines = []; p.lines = linesOf(await p.page.getTextContent(), p.view); }   // 형광펜을 글줄에 맞출 때 쓴다
    } catch (e) { canvas.width = 0; if (turn === p.turn && !this.closed) { p.task = null; p.scale = 0; console.warn(e); } }
  }
  wipe(p) { p.turn++; if (p.task) p.task.cancel(); p.task = null; p.scale = 0; if (p.canvas) { p.canvas.remove(); p.canvas.width = 0; p.canvas = null; } }
  // 필기 하나를 문서에 있는 대로 다시 그린다
  draw(key) {
    if (!key.startsWith(this.head) || !this.pages.length) return;
    const old = this.marks.get(key); if (old) { old.el.remove(); this.marks.delete(key); }
    const m = readMark(this.map.get(key)), p = m && this.pages[m.page - 1]; if (!p) return;
    const el = pathOf(m); (m.light ? p.light : p.pen).append(el); this.marks.set(key, { ...m, el });
  }

  // ---------- 쓰기 ----------
  pick(tool) { this.tool = tool; if (this.input) this.input.cancel(); this.drawTools(); }
  drawTools() {
    if (!this.canEdit) return;
    this.tools.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === this.tool))); this.root.classList.toggle('writing', !!this.tool);
    const [list, names] = COLORS[this.tool] || [[], []]; this.colors.hidden = !list.length;
    this.colors.replaceChildren(...list.map((c, i) => h('button', { type: 'button', style: '--c:' + c, title: names[i], 'aria-label': names[i], 'aria-pressed': String(last[this.tool] === i), onclick: () => { last[this.tool] = i; this.drawTools(); } })));
    this.back.disabled = !this.undo.canUndo(); this.again.disabled = !this.undo.canRedo();
  }
  listen() {
    if (!this.canEdit) { this.input = penInput(this.list, { pick: () => null, onPinch: (g) => this.pinch(g) }); return; }
    let at = null, live = null, from = null;
    this.input = penInput(this.list, {
      pick: (e) => {
        const el = e.target.closest('.pdf-page'); if (!el || !this.sync.canEdit || (!this.tool && e.pointerType !== 'pen')) return null;
        if (e.asking) return 'draw';
        at = this.pages[[...this.list.children].indexOf(el)]; if (!this.tool) this.pick('light');   // 펜을 대면 바로 써진다
        return this.tool === 'erase' ? 'erase' : 'draw';
      },
      point: (e) => { const r = at.el.getBoundingClientRect(), lim = (v, max) => Math.max(0, Math.min(max, v)); return [lim((e.clientX - r.left) / r.width * at.w, at.w), lim((e.clientY - r.top) / r.height * at.h, at.h)]; },
      onStart: (how, pts) => {
        this.undo.stopCapturing(); if (how === 'erase') { from = pts[0]; this.erase(at, from, from); return; }
        live = document.createElementNS(NS, 'path'); (this.tool === 'light' ? at.light : at.pen).append(live); paint(live, this.shape(pts, at));
      },
      onMove: (pts, how) => { if (how === 'erase') { const to = pts.at(-1); this.erase(at, from, to); from = to; } else paint(live, this.shape(pts, at)); },
      onEnd: (pts, how) => {
        if (how === 'erase') return; live.remove(); live = null; const m = this.shape(pts, at);
        if (m.light && !pts.some(([x, y]) => Math.hypot(x - pts[0][0], y - pts[0][1]) > 2)) return;   // 눌렀다 뗀 것
        this.sync.doc.transact(() => this.map.set(this.head + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), writeMark({ ...m, page: at.n, color: last[this.tool] })), this);
      },
      onCancel: () => { if (live) live.remove(); live = null; }, onPinch: (g) => this.pinch(g)
    });
  }
  shape(pts, p) {
    const light = this.tool === 'light', m = light ? snap(pts, p.lines || []) : { pts: sparse(pts, 0.8), width: PEN_W };
    return { ...m, light, color: COLORS[this.tool][0][last[this.tool]], flat: light && m.pts.length === 2 };
  }
  pinch({ x, y, dx, dy, scale }) { this.box.scrollBy(-dx, -dy); this.zoomBy(scale, x, y); }
  erase(p, a, b) {
    const r = 8 / this.s / p.k, n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / r)), gone = [];
    for (const [k, m] of this.marks) if (m.page === p.n) for (let i = 1; i <= n; i++) if (hits(m.pts, [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n], r, m.width / 2)) { gone.push(k); break; }
    if (gone.length) this.sync.doc.transact(() => gone.forEach((k) => this.map.delete(k)), this);
  }
  key(e) {
    if (document.querySelector('.menu.pop, dialog[open]') || e.isComposing) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (k === 'escape') { e.preventDefault(); if (this.tool) this.pick(null); else this.leave(); }
    else if (mod && this.canEdit && (k === 'z' || k === 'y')) { e.preventDefault(); if (k === 'y' || e.shiftKey) this.undo.redo(); else this.undo.undo(); }
    else if (mod && ['=', '+', '-', '0'].includes(k)) { e.preventDefault(); this.zoomBy(k === '-' ? 1 / 1.25 : k === '0' ? 1 / this.zoom : 1.25); }
  }

  // ---------- 저장 ----------
  save() {
    if (!this.marks.size) { this.keepFile(this.file.name, this.blob, (go) => go()); return; }
    const r = this.saveBtn.getBoundingClientRect();
    popup({ x: rtl ? r.left : r.right, y: r.bottom, right: true, back: this.saveBtn }, [{ label: tr('필기까지 저장'), ico: 'pen', run: () => this.saveMarked() }, { label: tr('원본 저장'), ico: 'file', run: () => this.keepFile(this.file.name, this.blob, (go) => go()) }]);
  }
  async saveMarked() {
    this.saveBtn.disabled = true;
    try {
      const marks = [...this.marks.values()].map((m) => {
        const { view } = this.pages[m.page - 1], to = (x, y) => view.convertToPdfPoint(x, y), [ax, ay] = to(0, 0), [bx, by] = to(1, 0);
        return { page: m.page, light: m.light, flat: m.flat, rgb: [1, 3, 5].map((i) => parseInt(m.color.slice(i, i + 2), 16) / 255), width: m.width * Math.hypot(bx - ax, by - ay), path: bends(m.pts).map(([k, ...n]) => { const out = [k]; for (let i = 0; i < n.length; i += 2) out.push(...to(n[i], n[i + 1])); return out; }) };
      });
      const out = await markedPdf(this.blob, marks); if (this.closed) return;
      await this.keepFile(this.file.name.replace(/\.pdf$/i, '') + ' (' + tr('필기') + ').pdf', out, (go) => toast(tr('PDF를 만들었어요.'), { label: tr('저장'), run: go }));
    } catch (e) { console.warn(e); toast(e.told ? e.message : tr('내보내지 못했어요.')); } finally { this.saveBtn.disabled = false; }
  }
  async keepFile(name, blob, onTap) { try { if ((await saveFile(name, blob, onTap)) === 'old') askUpdate(); } catch (e) { console.warn(e); toast(tr('내보내지 못했어요.')); } }

  // ---------- 닫기 ----------
  leave() { if (history.state && history.state.pdf) history.back(); else this.close(); }
  close() {
    if (this.closed) return; this.closed = true;
    if (history.state && history.state.pdf) history.replaceState(null, '');
    window.removeEventListener('popstate', this.onPop); window.removeEventListener('keydown', this.onKey, true); this.map.unobserve(this.onMap); this.undo.destroy(); clearTimeout(this.sharpT);
    if (this.input) this.input.stop(); if (this.eye) this.eye.disconnect(); if (this.size) this.size.disconnect();
    this.pages.forEach((p) => this.wipe(p)); if (this.pdf) this.pdf.close();
    this.root.remove(); this.app.inert = false; const f = this.focused; if (f && f.isConnected && !f.isContentEditable) f.focus({ preventScroll: true });
    this.onClose();
  }
}
