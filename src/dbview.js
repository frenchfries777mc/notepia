// 데이터베이스의 화면: 표, 보드, 달력으로 보기, 정렬, 거르기, 칸 고치기.
// 바꾼 것은 모두 보통 편집처럼 문서에 넣는다. 그래서 실시간으로 퍼지고, 되돌리기와 이전 버전에 들어가고, 권한은 DB 가 확인한다. 지금 고른 보기만 이 기기에 둔다.
import { tr, lang, rtl, locale, dayMonth } from './i18n.js';
import { yUndoPluginKey, ySyncPluginKey } from '@tiptap/y-tiptap';
import { Editor } from '@tiptap/core';
import { h, icon, dialog } from './dom.js';
import { inApp, openOutside } from './shell.js';
import { pop, closePop, draggable } from './dbpop.js';
import { TYPES, KINDS, COLORS, OPS, STATUS, read, cell, uid, many, checked, toDates, fromDates, toNum, linkOf, show, parse, optionsOf, needsValue, active, arrange, prefill, nextAt, slot, dayOf, asDate, addDays, daysBetween, rowNode, cellNode, fieldAttrs, viewAttrs, toTable } from './dbdata.js';
import { copyPage, okRow, pageOf } from './dbpages.js';

const PAGE = 100, LANES = 4, TABS = 'notepia.db';
const SHAPE = { table: 'table', board: 'board', calendar: 'today' }, SIGN = { text: 'text', number: 'hash', select: 'pick', multi: 'list', date: 'today', check: 'checkbox', url: 'globe' };
const NONE = { id: '', at: 0, name: tr('표'), kind: 'table', group: '', date: '', any: false, sort: [], filters: [], hide: [] };
const tabs = (() => { try { return new Map(JSON.parse(localStorage.getItem(TABS)) || []); } catch (e) { return new Map(); } })();
const keepTab = (db, id) => { tabs.delete(db); tabs.set(db, id); try { localStorage.setItem(TABS, JSON.stringify([...tabs].slice(-60))); } catch (e) { /* 저장 못 해도 지금 화면은 바뀐다 */ } };
const fine = () => matchMedia('(pointer: fine)').matches;
const btn = (attrs, ...kids) => h('button', { type: 'button', ...attrs }, ...kids);
const choose = (list, value, label, onchange) => h('select', { 'aria-label': label, onchange: (e) => onchange(e.target.value) }, list.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
const line = (label, control) => h('label', { class: 'db-line' }, h('span', {}, label), control);
const dayText = (s) => dayMonth(asDate(s));
const spanText = ({ from, to }) => dayText(from) + (to === from ? '' : ' ~ ' + (lang === 'ko' && to.slice(0, 7) === from.slice(0, 7) ? Number(to.slice(8)) + /* 한국어만 */ '일' : dayText(to)));
const rectOf = (find) => () => { const e = find(); return e && e.isConnected ? e.getBoundingClientRect() : null; };

// 문서 고치기. 자리는 부를 때마다 다시 찾는다
class Ops {
  constructor(tr, pos) { this.tr = tr; this.pos = pos; }
  get node() { return this.tr.doc.nodeAt(this.pos); }
  find(id) { let hit = null; this.node.forEach((n, at) => { if (n.attrs.id === id) hit = { n, pos: this.pos + 1 + at }; }); return hit; }
  attrs(pos, n, attrs) { for (const [k, v] of Object.entries(attrs)) if (n.attrs[k] !== v) this.tr.setNodeAttribute(pos, k, v); }
  root(attrs) { this.attrs(this.pos, this.node, attrs); }
  set(id, attrs) { const x = this.find(id); if (x) this.attrs(x.pos, x.n, attrs); }
  cell(id, f, v) {
    const x = this.find(id); if (!x) return; let at = null;
    x.n.forEach((c, o) => { if (c.attrs.f === f) at = { c, pos: x.pos + 1 + o }; });
    if (at) this.attrs(at.pos, at.c, { v }); else if (v) this.tr.insert(x.pos + x.n.nodeSize - 1, this.make(cellNode(f, v)));
  }
  make(json) { return this.tr.doc.type.schema.nodeFromJSON(json); }
  add(json) { this.tr.insert(this.pos + this.node.nodeSize - 1, this.make(json)); }
  drop(id) { const x = this.find(id); if (x) this.tr.delete(x.pos, x.pos + x.n.nodeSize); }
}

export class DatabaseView {
  // onRow(줄, 새 줄인지): 줄을 페이지로 열기. 없으면 작은 창으로 연다. only: 줄 하나의 속성만 그린다(RowPage)
  constructor({ node, editor, getPos, onRow, only }) {
    Object.assign(this, { node, editor, getPos, onRow, only, limit: PAGE, fresh: new Set(), rows: new Map(), month: dayOf(new Date()).slice(0, 7) });
    this.title = h('input', { class: 'db-title', maxlength: '100', placeholder: tr('데이터베이스'), 'aria-label': tr('데이터베이스 이름'), oninput: () => this.edit((o) => o.root({ title: this.title.value }), true), onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) this.title.blur(); } });
    this.bar = h('div', { class: 'db-bar' }); this.body = h('div', { class: 'db-body' });
    this.dom = only ? h('div', { class: 'db db-sheet db-page', onkeydown: (e) => this.key(e) }) : h('div', { class: 'db', contenteditable: 'false' }, this.title, this.bar, this.body);
    this.body.addEventListener('click', (e) => this.click(e)); this.body.addEventListener('keydown', (e) => this.key(e));
    this.drag = draggable(this.body, (e) => this.grab(e));
    this.flush = () => { if (this.typing) this.typing(); };
    editor.on('destroy', this.flush); window.addEventListener('beforeunload', this.flush, true); document.addEventListener('visibilitychange', this.flush, true);
    this.take(node); this.tab = tabs.get(this.db.id); this.draw();
  }
  // ---------- 편집기와 주고받기 ----------
  take(node) { this.node = node; this.db = read(node); }
  update(node) { if (node.type !== this.node.type) return false; if (node !== this.node) { this.take(node); this.draw(); } return true; }
  selectNode() { this.picked = true; this.dom.classList.add('ProseMirror-selectednode'); }
  deselectNode() { this.picked = false; this.dom.classList.remove('ProseMirror-selectednode'); }
  stopEvent(e) { return !(this.picked && /^(copy|cut|paste|key)/.test(e.type) && !this.dom.contains(document.activeElement)); }   // 통째로 고른 때의 복사와 지우기는 편집기가 맡는다
  ignoreMutation() { return true; }
  destroy() {
    this.gone = true; this.drag.stop(); if (this.popped) closePop(); if (this.sheet) this.sheet.dlg.close();
    this.editor.off('destroy', this.flush); window.removeEventListener('beforeunload', this.flush, true); document.removeEventListener('visibilitychange', this.flush, true);
  }
  get ydoc() { const s = ySyncPluginKey.getState(this.editor.state); return s ? s.doc : null; }
  get able() { return this.editor.isEditable; }
  // 문서를 한 번에 고친다. typing 이면 앞의 입력과 함께 되돌아간다
  edit(fn, typing) {
    if (this.gone || !this.able) return false;
    const { state, view } = this.editor, undo = yUndoPluginKey.getState(state), um = undo && undo.undoManager, o = new Ops(state.tr, this.getPos());
    fn(o); if (!o.tr.docChanged) return false;
    if (um && !typing) um.stopCapturing(); view.dispatch(o.tr); if (um && !typing) um.stopCapturing(); return true;
  }
  // ---------- 자료 ----------
  get view() { return this.db.views.find((v) => v.id === this.tab) || this.db.views[0] || NONE; }
  field(id) { return this.db.fields.find((f) => f.id === id); }
  row(id) { return this.db.rows.find((r) => r.id === id); }
  val(id, f) { const r = this.row(id); return r ? cell(r, f) : ''; }
  nameOf(r) { const f = this.db.fields[0]; return (f && show(f, cell(r, f))) || tr('제목 없음'); }
  shown() { const hide = new Set(this.view.hide); return this.db.fields.filter((f, i) => !i || !hide.has(f.id)); }
  groupOf(v) { return this.db.fields.find((f) => f.id === v.group && f.type === 'select') || this.db.fields.find((f) => f.type === 'select'); }
  dateOf(v) { return this.db.fields.find((f) => f.id === v.date && f.type === 'date') || this.db.fields.find((f) => f.type === 'date'); }
  // 지금 보기의 설정. 처음 만들어진 보기가 없으면 하나 만든다
  setView(attrs) { this.fresh.clear(); this.edit((o) => { const v = this.view; if (v.id) o.set(v.id, attrs); else o.add({ type: 'dbView', attrs: { ...viewAttrs({ ...NONE, id: uid(), at: 1 }), ...attrs } }); }); }
  set(id, f, v) { this.edit((o) => o.cell(id, f.id, v)); }
  addRow(cells = {}, open) {
    const id = uid(); this.fresh.add(id);
    if (!this.edit((o) => o.add(rowNode(id, nextAt(this.db.rows), { ...prefill(this.db, this.view), ...cells })))) return;
    if (open) { this.openRow(id, true); return; }
    this.limit = Math.max(this.limit, this.list.length); this.draw(); const f = this.db.fields[0], td = f && this.at(id, f.id); if (td) { td.scrollIntoView({ block: 'nearest' }); td.focus({ preventScroll: true }); if (/^(text|number|url)$/.test(f.type)) this.editCell(id, f); }
  }
  addField(f, then) { const id = uid(); if (this.edit((o) => o.add({ type: 'dbField', attrs: fieldAttrs({ id, at: nextAt(this.db.fields), name: tr('열 {0}', this.db.fields.length + 1), type: 'text', ...f }) })) && then) then(id); return id; }
  dropField(f) { closePop(); this.edit((o) => { o.drop(f.id); for (const r of this.db.rows) if (cell(r, f)) { const x = o.find(r.id), cut = []; x.n.forEach((c, at) => { if (c.attrs.f === f.id) cut.push([x.pos + 1 + at, c.nodeSize]); }); cut.reverse().forEach(([p, n]) => o.tr.delete(p, p + n)); } }); }
  // 종류를 바꾸면 값을 글로 읽어 새 종류로 옮긴다. 옮길 수 없는 값은 그대로 남는다
  setType(f, type) {
    const rows = this.db.rows.map((r) => ({ ...r, cells: { ...r.cells, [f.id]: parse(type, show(f, cell(r, f))) } }));
    this.edit((o) => { o.set(f.id, { type, ...(/^(select|multi)$/.test(type) && { options: JSON.stringify(optionsOf({ ...f, type }, rows)) }) }); rows.forEach((r) => { if (r.cells[f.id] !== this.val(r.id, f)) o.cell(r.id, f.id, r.cells[f.id]); }); });
  }
  // items 가운데 하나를 k 번째 앞으로. k 는 옮길 것을 뺀 차례
  move(o, items, id, k) { const rest = items.filter((x) => x.id !== id), at = slot(rest, k); if (at !== null) o.set(id, { at }); else { rest.splice(k, 0, { id }); rest.forEach((x, i) => o.set(x.id, { at: i + 1 })); } }
  copyRow(id) { const r = this.row(id), n = uid(), k = this.db.rows.indexOf(r), at = slot(this.db.rows, k + 1); this.fresh.add(n); if (this.ydoc) copyPage(this.ydoc, id, n); this.edit((o) => o.add(rowNode(n, at ?? r.at, r.cells))); }

  // ---------- 그리기 ----------
  draw() {
    if (this.drag && this.drag.live) { this.late = true; return; }
    this.late = false;
    const had = document.activeElement, key = this.dom.contains(had) && had.dataset.k, v = this.view;
    this.colors = new Map(this.db.fields.filter((f) => /^(select|multi)$/.test(f.type)).map((f) => [f.id, new Map(optionsOf(f, this.db.rows).map((o) => [o.n, o.c]))]));
    if (this.only) { this.drawPage(); return; }
    if (had !== this.title) this.title.value = this.db.title; this.title.readOnly = !this.able; this.title.hidden = !this.able && !this.db.title;
    this.list = arrange(this.db, v, { keep: this.fresh });
    this.drawBar(v); this.body.className = 'db-body ' + v.kind;
    this.body.replaceChildren(...{ table: () => this.drawTable(), board: () => this.drawBoard(v), calendar: () => this.drawCalendar(v) }[v.kind]());
    if (key && !had.isConnected) { const e = this.by(key); if (e) e.focus({ preventScroll: true }); }
    if (this.sheet) this.sheet.draw();
  }
  by(k) { return this.dom.querySelector('[data-k="' + CSS.escape(k) + '"]'); }
  at(row, f) { return this.by('c:' + row + ':' + f); }
  drawBar(v) {
    const able = this.able, tool = (k, label, on, open) => btn({ class: 'ghost' + (on ? ' lit' : ''), 'data-k': k, 'aria-haspopup': 'dialog', onclick: () => open(rectOf(() => this.by(k)), () => { const b = this.by(k); if (b) b.focus(); }) }, label, on ? ' ' + on : '');
    this.bar.replaceChildren(h('div', { class: 'db-tabs', role: 'tablist' }, (this.db.views.length ? this.db.views : [NONE]).map((x) => btn({ class: 'ghost', role: 'tab', 'data-k': 't:' + x.id, 'aria-selected': String(x.id === v.id), onclick: () => { if (x.id === v.id) { if (able) this.setupPop('t:' + x.id); return; } this.tab = x.id; keepTab(this.db.id, x.id); this.fresh.clear(); this.limit = PAGE; this.body.scrollLeft = 0; this.draw(); } }, icon(SHAPE[x.kind]), x.name || KINDS.find(([k]) => k === x.kind)[1])),
      able && btn({ class: 'ghost', 'data-k': 'addview', 'aria-label': tr('보기 추가'), title: tr('보기 추가'), onclick: () => this.addView() }, icon('plus'))),
    able && h('div', { class: 'db-tools' }, tool('filter', tr('거르기'), active(this.db, v).length, (...a) => this.filterPop(...a)), tool('sort', tr('정렬'), v.sort.filter((s) => this.field(s.f)).length, (...a) => this.sortPop(...a)), tool('fields', tr('열'), 0, (...a) => this.fieldsPop(...a)),
      btn({ class: 'ghost', 'data-k': 'more', 'aria-label': tr('보기 설정'), title: tr('보기 설정'), onclick: () => this.setupPop() }, icon('more'))));
  }
  chip(f, n) { return h('span', { class: 'db-chip', 'data-c': String(this.colors.get(f.id)?.get(n) ?? 0) }, n); }
  // 칸 하나의 모습
  look(f, v) {
    if (f.type === 'check') return [h('input', { type: 'checkbox', checked: checked(v), tabindex: '-1', 'aria-label': f.name, disabled: !this.able })];
    if (!v) return [];
    if (f.type === 'select') return [this.chip(f, v)]; if (f.type === 'multi') return many(v).map((n) => this.chip(f, n));
    if (f.type === 'number') { const n = toNum(v); return [n === null ? v : n.toLocaleString('ko-KR', { maximumFractionDigits: 10 })]; }
    if (f.type === 'date') { const d = toDates(v); return [d ? spanText(d) : v]; }
    const url = f.type === 'url' && linkOf(v); return url ? [h('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow', tabindex: '-1', onclick: (e) => { if (inApp) { e.preventDefault(); openOutside(url); } } }, v.trim().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))] : [v];
  }
  more(n) { return n > this.limit && btn({ class: 'ghost db-add', onclick: () => { this.limit += PAGE; this.draw(); } }, tr('더 보기')); }

  drawTable() {
    const fields = this.shown(), able = this.able, sorted = this.view.sort.some((s) => this.field(s.f)), width = (f, i) => f.w || (i ? 150 : 230);
    const sig = JSON.stringify([fields.map((f) => [f.id, f.type, f.name, [...(this.colors.get(f.id) || [])]]), able, sorted]); if (sig !== this.sig) { this.sig = sig; this.rows.clear(); }
    const keep = new Map(), rows = this.list.slice(0, this.limit).map((r) => { const old = this.rows.get(r.id), tr = old && old.node === r.node ? old.tr : this.tr(r, fields, able, sorted); keep.set(r.id, { node: r.node, tr }); return tr; }); this.rows = keep;   // 안 바뀐 줄은 다시 만들지 않는다
    const sum = fields.reduce((a, f, i) => a + width(f, i), 0) + 30 + (able ? 44 : 0);
    return [h('table', { style: 'width:max(100%, ' + sum + 'px)' }, h('colgroup', {}, h('col', { style: 'width:30px' }), fields.map((f, i) => h('col', { 'data-f': f.id, style: 'width:' + width(f, i) + 'px' })), h('col')),
      h('thead', {}, h('tr', {}, h('th'), fields.map((f) => h('th', { scope: 'col' }, able ? btn({ class: 'ghost', 'data-k': 'h:' + f.id, 'aria-haspopup': 'dialog', onclick: () => this.fieldPop(f.id, 'h:' + f.id) }, h('span', { class: 'name' }, f.name)) : h('span', { class: 'name' }, f.name), able && h('i', { class: 'db-size', 'data-f': f.id }))), h('th', {}, able && btn({ class: 'ghost', 'data-k': 'addfield', 'aria-label': tr('열 추가'), title: tr('열 추가'), onclick: () => this.addField({}, (id) => this.fieldPop(id, 'h:' + id)) }, icon('plus'))))),
      h('tbody', {}, rows)), this.more(this.list.length) || '', able ? btn({ class: 'ghost db-add', 'data-k': 'addrow', onclick: () => this.addRow() }, icon('plus'), tr('새로 만들기')) : !rows.length ? h('p', { class: 'dim' }, tr('비어 있음')) : ''];
  }
  tr(r, fields, able, sorted) {
    return h('tr', { 'data-r': r.id }, h('td', { class: 'db-lead' }, able && btn({ class: 'ghost db-grip' + (sorted ? '' : ' can'), 'data-k': 'r:' + r.id, 'aria-label': tr('줄 메뉴'), onclick: () => this.rowPop(r.id) }, icon('grip'))),
      fields.map((f, i) => h('td', { tabindex: '0', class: 'is-' + f.type, 'data-r': r.id, 'data-f': f.id, 'data-k': 'c:' + r.id + ':' + f.id }, h('div', {}, this.look(f, cell(r, f))), !i && btn({ class: 'db-open', tabindex: '-1', onclick: () => this.openRow(r.id) }, tr('열기')))), h('td', { class: 'db-rest' }));
  }

  drawBoard(v) {
    const g = this.groupOf(v), able = this.able; if (!g) return [this.need('select')];
    const cols = [...optionsOf(g, this.db.rows).map((o) => o.n), ''], rest = this.shown().slice(1).filter((f) => f.id !== g.id);
    return [h('div', { class: 'db-cols' }, cols.map((n) => {
      const rows = this.list.filter((r) => cell(r, g) === n);
      return h('section', { class: 'db-col', 'data-g': n, 'aria-label': n || tr('{0} 없음', g.name) }, h('header', {}, n ? this.chip(g, n) : h('span', { class: 'dim' }, tr('없음')), h('span', { class: 'dim' }, String(rows.length))),
        rows.slice(0, this.limit).map((r) => h('div', { class: 'db-card', role: 'button', tabindex: '0', 'data-r': r.id, 'data-k': 'k:' + r.id }, h('strong', { class: this.nameless(r) ? 'dim' : '' }, this.nameOf(r)), rest.map((f) => { const x = cell(r, f); return x && (f.type !== 'check' || checked(x)) && h('div', { class: 'is-' + f.type }, this.look(f, x), f.type === 'check' && ' ' + f.name); }))),
        this.more(rows.length), able && btn({ class: 'ghost db-add', 'data-k': 'g:' + n, onclick: () => this.addRow({ [g.id]: n }, true) }, icon('plus'), tr('새로 만들기')));
    }), able && btn({ class: 'ghost', 'data-k': 'addgroup', 'aria-label': tr('묶음 추가'), title: tr('묶음 추가'), onclick: () => this.groupPop(g) }, icon('plus')))];
  }
  nameless(r) { const f = this.db.fields[0]; return !f || !cell(r, f); }
  // 보드나 달력에 필요한 열이 없을 때
  need(type) { return this.able ? btn({ onclick: () => this.addField(type === 'date' ? { name: tr('날짜'), type } : { name: tr('상태'), type, options: STATUS() }) }, type === 'date' ? tr('날짜 열 만들기') : tr('선택 열 만들기')) : h('p', { class: 'dim' }, type === 'date' ? tr('날짜 열이 없어요') : tr('선택 열이 없어요')); }

  drawCalendar(v) {
    const f = this.dateOf(v), able = this.able; if (!f) return [this.need('date')];
    const [y, m] = this.month.split('-').map(Number), first = this.month + '-01', start = addDays(first, -asDate(first).getDay()), today = dayOf(new Date()), color = this.db.fields.find((x) => x.type === 'select');
    const go = (n) => { const d = new Date(y, m - 1 + n, 1); this.month = dayOf(d).slice(0, 7); this.draw(); };
    const items = [], none = []; for (const r of this.list) { const d = toDates(cell(r, f)); if (d) items.push({ r, ...d }); else none.push(r); }
    const weeks = []; for (let w = start; w.slice(0, 7) <= this.month; w = addDays(w, 7)) weeks.push(w);
    const bar = (x, from, to, day, k) => { const c = color && this.colors.get(color.id).get(cell(x.r, color)); return h('div', { class: 'db-ev' + (x.from < from ? ' from' : '') + (x.to > to ? ' to' : ''), role: 'button', tabindex: '0', 'data-r': x.r.id, 'data-k': 'e:' + x.r.id + ':' + from, 'data-day': day, 'data-c': c == null ? null : String(c), style: k }, this.nameOf(x.r)); };
    return [h('div', { class: 'db-month' }, h('strong', {}, new Date(y, m - 1, 1).toLocaleDateString(locale, { year: 'numeric', month: 'long' })), none.length ? btn({ class: 'ghost', 'data-k': 'none', onclick: () => this.listPop(tr('날짜 없음'), none.map((r) => r.id), 'none') }, tr('날짜 없음') + ' ' + none.length) : '', h('span', { class: 'gap' }),
      btn({ class: 'ghost', 'data-k': 'prev', 'aria-label': tr('지난달'), onclick: () => go(-1) }, icon('back')), btn({ class: 'ghost', 'data-k': 'now', onclick: () => { this.month = today.slice(0, 7); this.draw(); } }, tr('오늘')), btn({ class: 'ghost', 'data-k': 'next', 'aria-label': tr('다음 달'), onclick: () => go(1) }, icon('chevron'))),
    h('div', { class: 'db-week head' }, Array.from({ length: 7 }, (_, i) => h('span', { class: 'dim' }, new Date(2023, 0, 1 + i).toLocaleDateString(locale, { weekday: 'short' })))),
    ...weeks.map((w) => {
      const end = addDays(w, 6), lanes = [], placed = [], over = Array(7).fill(0);   // 여러 날에 걸친 것이 서로 겹치지 않게 줄을 나눈다
      for (const x of items.filter((i) => i.from <= end && i.to >= w).sort((a, b) => (a.from < w ? w : a.from).localeCompare(b.from < w ? w : b.from) || daysBetween(b.from, b.to) - daysBetween(a.from, a.to))) {
        const a = Math.max(0, daysBetween(w, x.from)), b = Math.min(6, daysBetween(w, x.to)); let l = lanes.findIndex((n) => n < a); if (l < 0) l = lanes.length; lanes[l] = b;
        if (l < LANES) placed.push(bar(x, w, end, addDays(w, a), `grid-area:${l + 2}/${a + 1}/auto/${b + 2}`)); else for (let i = a; i <= b; i++) over[i]++;
      }
      return h('div', { class: 'db-week', style: `grid-template-rows:30px repeat(${Math.min(LANES, Math.max(2, lanes.length))}, auto) minmax(${over.some(Boolean) ? 24 : 8}px, 1fr)` }, Array.from({ length: 7 }, (_, i) => {
        const d = addDays(w, i), n = Number(d.slice(8));
        return h('div', { class: 'db-day' + (d.slice(0, 7) !== this.month ? ' out' : '') + (d === today ? ' today' : ''), 'data-day': d, 'data-k': 'd:' + d, style: 'grid-column:' + (i + 1) }, h('span', { class: 'n' }, String(n)), able && btn({ class: 'ghost db-plus', tabindex: '-1', 'aria-label': tr('{0}에 추가', dayText(d)), onclick: () => this.addRow({ [f.id]: d }, true) }, icon('plus')), over[i] > 0 && h('span', { class: 'db-over dim' }, '+' + over[i]));
      }), placed);
    })];
  }

  // ---------- 누르기와 자판 ----------
  click(e) {
    if (e.target.closest('a, button')) return;
    const td = e.target.closest('td[data-f]'), item = e.target.closest('.db-card, .db-ev'), day = e.target.closest('.db-day');
    if (td) { if (this.able) this.editCell(td.dataset.r, this.field(td.dataset.f)); else this.openRow(td.dataset.r); return; }
    if (item) { this.openRow(item.dataset.r); return; }
    if (day) { const d = day.dataset.day, f = this.dateOf(this.view); this.listPop(dayText(d), this.list.filter((r) => { const x = toDates(cell(r, f)); return x && x.from <= d && x.to >= d; }).map((r) => r.id), 'd:' + d, { [f.id]: d }); }
  }
  key(e) {
    const el = e.target, td = el.matches && el.matches('td[data-f]') ? el : null; if (e.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key) && !/^(INPUT|TEXTAREA)$/.test(el.tagName)) { e.preventDefault(); this.editor.commands[e.shiftKey || /y/i.test(e.key) ? 'redo' : 'undo'](); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === 'Enter' || e.key === ' ') && el.matches('.db-card, .db-ev')) { e.preventDefault(); this.openRow(el.dataset.r); return; }
    if (!td) return;
    const to = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (to) { e.preventDefault(); this.step(td.dataset.r, td.dataset.f, ...to); } else if (e.key === 'Enter' || e.key === 'F2' || e.key === ' ') { e.preventDefault(); td.click(); } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.able) { e.preventDefault(); this.set(td.dataset.r, this.field(td.dataset.f), ''); }
  }
  // 옆 칸으로. edit 이면 바로 고치기 시작한다. 줄 끝에서는 다음 줄로 넘어간다
  step(r, f, dy, dx, edit) {
    const rows = this.list.slice(0, this.limit), fields = this.shown(); let y = rows.findIndex((x) => x.id === r) + dy, x = fields.findIndex((q) => q.id === f) + dx;
    if (edit && x >= fields.length) { x = 0; y++; } if (edit && x < 0) { x = fields.length - 1; y--; }
    const td = rows[y] && fields[x] && this.at(rows[y].id, fields[x].id); if (!td) { const was = this.at(r, f); if (was) was.focus(); return; }
    td.focus({ preventScroll: true }); td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); if (edit && fields[x].type !== 'check') this.editCell(rows[y].id, fields[x]);
  }

  // ---------- 끌어 옮기기 ----------
  grab(e) {
    if (!this.able) return null;
    const size = e.target.closest('.db-size'); if (size) { this.resize(e, size.dataset.f); return null; }
    const grip = e.target.closest('.db-grip.can'), item = e.target.closest('.db-card, .db-ev'), end = () => { this.body.querySelectorAll('.above, .below, .over').forEach((x) => x.classList.remove('above', 'below', 'over')); if (this.late) this.draw(); };
    let to = null; const mark = (el, c) => { this.body.querySelectorAll('.above, .below, .over').forEach((x) => x.classList.remove('above', 'below', 'over')); if (el) el.classList.add(c); };
    if (grip) {
      const id = grip.closest('tr').dataset.r;
      return { el: grip.closest('tr'), end, over: (p, el) => { const tr = el && this.body.contains(el) && el.closest('tr[data-r]'); if (!tr) { to = null; mark(); return; } const b = tr.getBoundingClientRect(), up = p.y < b.top + b.height / 2; to = { id: tr.dataset.r, up }; mark(tr, up ? 'above' : 'below'); },
        drop: () => { if (to && to.id !== id) this.edit((o) => this.move(o, this.db.rows, id, this.db.rows.filter((r) => r.id !== id).findIndex((r) => r.id === to.id) + (to.up ? 0 : 1))); } };
    }
    if (!item) return null; const id = item.dataset.r;
    if (item.classList.contains('db-ev')) {
      const f = this.dateOf(this.view), d = toDates(this.val(id, f)), b = item.getBoundingClientRect(), w = this.body.querySelector('.db-day').getBoundingClientRect().width, from = addDays(item.dataset.day, Math.min(6, Math.max(0, Math.floor((e.clientX - b.left) / w))));
      const dayAt = (p) => [...this.body.querySelectorAll('.db-day')].find((x) => { const q = x.getBoundingClientRect(); return p.x >= q.left && p.x < q.right && p.y >= q.top && p.y < q.bottom; });
      return { el: item, end, over: (p) => { const day = dayAt(p); to = day && day.dataset.day; mark(day, 'over'); }, drop: () => { const n = to ? daysBetween(from, to) : 0; if (n) this.set(id, f, fromDates(addDays(d.from, n), addDays(d.to, n))); } };
    }
    const g = this.groupOf(this.view), sorted = this.view.sort.some((s) => this.field(s.f));
    return { el: item, end, over: (p, el) => {
      const col = el && this.body.contains(el) && el.closest('.db-col'); if (!col) { to = null; mark(); return; }
      const card = !sorted && [...col.querySelectorAll('.db-card')].find((c) => { const b = c.getBoundingClientRect(); return p.y < b.top + b.height / 2; }), last = !sorted && !card && [...col.querySelectorAll('.db-card')].at(-1);
      to = { g: col.dataset.g, id: card ? card.dataset.r : last ? last.dataset.r : null, up: !!card }; mark(card || last || col, card ? 'above' : last ? 'below' : 'over');
    }, drop: () => { if (to) this.edit((o) => { o.cell(id, g.id, to.g); if (to.id && to.id !== id) this.move(o, this.db.rows, id, this.db.rows.filter((r) => r.id !== id).findIndex((r) => r.id === to.id) + (to.up ? 0 : 1)); }); } };
  }
  resize(e, id) {
    e.preventDefault(); const col = this.body.querySelector('col[data-f="' + CSS.escape(id) + '"]'), table = col.closest('table'), w0 = this.by('h:' + id).closest('th').getBoundingClientRect().width, all = table.getBoundingClientRect().width; let w = w0;
    const move = (x) => { if (x.pointerId !== e.pointerId) return; w = Math.round(Math.min(800, Math.max(70, w0 + (x.clientX - e.clientX) * (rtl ? -1 : 1)))); col.style.width = w + 'px'; table.style.width = `max(100%, ${all + w - w0}px)`; };
    const up = (x) => { if (x.pointerId !== e.pointerId) return; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); if (w !== w0) this.edit((o) => o.set(id, { w })); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }

  // ---------- 칸 고치기 ----------
  // 창을 연다. 닫힐 때 쓰던 것을 넣는다
  pop(opts, ...kids) { this.flush(); const onClose = opts.onClose; const p = pop({ ...opts, onClose: () => { this.popped = null; if (onClose) onClose(); } }, ...kids); this.popped = p; return p; }
  editCell(id, f, spot) {
    if (!f) return; if (f.type === 'check') { this.set(id, f, checked(this.val(id, f)) ? '' : '1'); return; }
    const s = spot || { at: rectOf(() => this.at(id, f.id)), back: () => { const td = this.at(id, f.id); if (td) td.focus({ preventScroll: true }); } };
    if (f.type === 'date') this.datePop(id, f, s); else if (f.type === 'select' || f.type === 'multi') this.optionPop(id, f, s); else this.textPop(id, f, s);
  }
  // 쓰는 칸. 고치지 않았으면 아무것도 넣지 않아 그 사이 남이 고친 값을 덮지 않는다
  input(id, f, attrs = {}) {
    const was = this.val(id, f), el = f.type === 'text' ? h('textarea', { rows: '1', 'aria-label': f.name, ...attrs }) : h('input', { 'aria-label': f.name, inputmode: f.type === 'number' ? 'decimal' : 'url', autocapitalize: 'none', ...attrs });
    el.value = was; const grow = () => { if (f.type === 'text') { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; } };
    let base = was; const commit = () => { this.typing = null; if (el.value === base) return; base = el.value; this.set(id, f, parse(f.type, el.value)); };
    el.addEventListener('input', () => { grow(); this.typing = commit; }); el.addEventListener('change', commit);
    return { el, grow, commit, sync: () => { if (document.activeElement === el) return; const v = this.val(id, f); if (v !== el.value) { el.value = base = v; grow(); } } };
  }
  textPop(id, f, s) {
    const c = this.input(id, f), p = this.pop({ ...s, label: f.name, cover: 160, onClose: c.commit }, c.el);
    c.el.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); p.close(true); } else if (e.key === 'Tab') { e.preventDefault(); p.close(); this.step(id, f.id, 0, e.shiftKey ? -1 : 1, true); }
    });
    c.grow(); c.el.focus({ preventScroll: true }); c.el.setSelectionRange(c.el.value.length, c.el.value.length);
  }
  datePop(id, f, s) {
    const d = toDates(this.val(id, f)), save = () => { if (from.value || !(to.hidden || to.value)) this.set(id, f, from.value ? fromDates(from.value, to.hidden ? '' : to.value) : ''); };
    const from = h('input', { type: 'date', 'aria-label': f.name, max: '9999-12-31', onchange: save }), to = h('input', { type: 'date', 'aria-label': tr('끝나는 날'), max: '9999-12-31', hidden: !(d && d.to !== d.from), onchange: save });
    if (d) { from.value = d.from; to.value = d.to !== d.from ? d.to : ''; }
    const p = this.pop({ ...s, label: f.name }, h('div', { class: 'db-form' }, from, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !to.hidden, onchange: (e) => { to.hidden = !e.target.checked; if (to.hidden) to.value = ''; save(); } }), tr('끝나는 날')), to,
      h('div', { class: 'row' }, btn({ class: 'ghost', onclick: () => { from.value = dayOf(new Date()); save(); p.close(true); } }, tr('오늘')), btn({ class: 'ghost', onclick: () => { this.set(id, f, ''); p.close(true); } }, tr('비우기')))));
    from.addEventListener('keydown', (e) => { if (e.key === 'Enter') { save(); p.close(true); } }); from.focus({ preventScroll: true });
  }
  optionPop(id, f, s) {
    const multi = f.type === 'multi', now = () => (multi ? many(this.val(id, f)) : [this.val(id, f)].filter(Boolean)), opts = () => optionsOf(this.field(f.id) || f, this.db.rows);
    const q = h('input', { placeholder: tr('찾기 또는 만들기'), 'aria-label': tr('{0} 찾기', f.name), oninput: () => draw() }), list = h('div', { class: 'db-list' }), page = h('div', { class: 'db-form' }, q, list);
    const put = (n) => { const v = now(); if (multi) { this.set(id, f, (v.includes(n) ? v.filter((x) => x !== n) : [...v, n]).join('\n')); q.value = ''; draw(); } else { this.set(id, f, v[0] === n ? '' : n); p.close(true); } };
    const make = (n) => { const all = opts(), v = now(); this.edit((o) => { o.set(f.id, { options: JSON.stringify([...all, { n, c: all.length % COLORS }]) }); o.cell(id, f.id, multi ? [...v, n].join('\n') : n); }); if (multi) { q.value = ''; draw(); } else p.close(true); };
    const word = () => q.value.replace(/\s+/g, ' ').replace(multi ? /,/g : /\n/g, '').trim(), hits = () => { const w = word().toLowerCase(); return opts().filter((o) => o.n.toLowerCase().includes(w)); };
    const draw = () => { const on = now(), w = word(); list.replaceChildren(...hits().map((o) => h('div', { class: 'db-opt' }, btn({ class: 'ghost', 'aria-pressed': String(on.includes(o.n)), onclick: () => put(o.n) }, this.chip(f, o.n), on.includes(o.n) && icon('check')), btn({ class: 'ghost', 'aria-label': tr('{0} 고치기', o.n), onclick: () => this.optionEdit(f, o, page, () => { page.replaceChildren(q, list); draw(); p.place(); }) }, icon('more')))), ...(w && !opts().some((o) => o.n === w) ? [btn({ class: 'ghost', onclick: () => make(w) }, icon('plus'), h('span', { class: 'db-chip', 'data-c': String(opts().length % COLORS) }, w))] : [])); };
    const p = this.pop({ ...s, label: f.name }, page);
    q.addEventListener('keydown', (e) => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); const w = word(), same = opts().find((o) => o.n === w), hit = hits(); if (!w) p.close(true); else if (same) put(w); else if (hit.length === 1) put(hit[0].n); else make(w); });
    draw(); p.place(); if (fine()) q.focus({ preventScroll: true });
  }
  // 고를 이름 하나의 이름과 색. 이름을 바꾸면 쓰던 칸과 거르기도 함께 바뀐다
  optionEdit(f, o, page, back) {
    let cur = o; const all = () => optionsOf(this.field(f.id), this.db.rows);
    const swap = (to) => { this.edit((x) => {
      x.set(f.id, { options: JSON.stringify(all().flatMap((y) => (y.n === cur.n ? (to ? [to] : []) : [y]))) }); if (to && to.n === cur.n) return;
      for (const r of this.db.rows) { const v = cell(r, f), l = f.type === 'multi' ? many(v) : [v]; if (l.includes(cur.n)) x.cell(r.id, f.id, l.flatMap((n) => (n === cur.n ? (to ? [to.n] : []) : [n])).join('\n')); }
      if (to) for (const v of this.db.views) if (v.filters.some((y) => y.f === f.id && y.v === cur.n)) x.set(v.id, { filters: JSON.stringify(v.filters.map((y) => (y.f === f.id && y.v === cur.n ? { ...y, v: to.n } : y))) });
    }); if (to) cur = to; };
    const rename = () => { this.typing = null; const n = name.value.replace(/\s+/g, ' ').replace(/,/g, f.type === 'multi' ? '' : ',').trim(); if (n && n !== cur.n && !all().some((y) => y.n === n)) swap({ ...cur, n }); };
    const name = h('input', { value: o.n, maxlength: '60', 'aria-label': tr('이름'), oninput: () => { this.typing = rename; }, onchange: rename, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); rename(); back(); } } });
    const dots = h('div', { class: 'db-dots' }, Array.from({ length: COLORS }, (_, c) => btn({ class: 'db-dot', 'data-c': String(c), 'aria-label': tr('색 {0}', c + 1), 'aria-pressed': String(c === cur.c), onclick: (e) => { rename(); swap({ ...cur, c }); [...dots.children].forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); } })));
    page.replaceChildren(name, dots, h('div', { class: 'row' }, btn({ class: 'ghost', onclick: () => { rename(); back(); } }, tr('완료')), btn({ class: 'ghost', onclick: () => { this.typing = null; swap(null); back(); } }, tr('지우기')))); if (fine()) name.focus();
  }

  // ---------- 메뉴 ----------
  menu(k, label, items) { const p = this.pop({ at: rectOf(() => this.by(k)), label, back: () => { const b = this.by(k); if (b) b.focus(); } }, h('div', { class: 'db-list' }, items.map((i) => (i ? btn({ class: 'ghost', onclick: () => { p.close(); i[1](); } }, i[0]) : h('hr'))))); p.box.querySelector('button').focus({ preventScroll: true }); return p; }
  rowPop(id) { this.menu('r:' + id, tr('줄 메뉴'), [[tr('열기'), () => this.openRow(id)], [tr('복제'), () => this.copyRow(id)], [tr('지우기'), () => this.edit((o) => o.drop(id))]]); }
  addView() { this.menu('addview', tr('보기 추가'), KINDS.map(([kind, name]) => [name, () => {
    const id = uid(), g = this.groupOf(NONE), d = this.dateOf(NONE); this.tab = id; keepTab(this.db.id, id);
    this.edit((o) => { if (kind === 'board' && !g) o.add({ type: 'dbField', attrs: fieldAttrs({ id: uid(), at: nextAt(this.db.fields), name: tr('상태'), type: 'select', options: STATUS() }) }); if (kind === 'calendar' && !d) o.add({ type: 'dbField', attrs: fieldAttrs({ id: uid(), at: nextAt(this.db.fields), name: tr('날짜'), type: 'date' }) }); o.add({ type: 'dbView', attrs: viewAttrs({ id, at: nextAt(this.db.views), name, kind, group: g && g.id, date: d && d.id }) }); }); this.setupPop('t:' + id, true);
  }])); }
  listPop(label, ids, k, cells) {
    const rows = ids.map((id) => this.row(id)).filter(Boolean); if (!rows.length && !(cells && this.able)) return;
    const p = this.pop({ at: rectOf(() => this.by(k)), label }, h('div', { class: 'db-list' }, h('h3', {}, label), rows.map((r) => btn({ class: 'ghost', onclick: () => { p.close(); this.openRow(r.id); } }, h('span', { class: 'name' }, this.nameOf(r)))), cells && this.able && btn({ class: 'ghost', onclick: () => { p.close(); this.addRow(cells, true); } }, icon('plus'), tr('새로 만들기'))));
  }
  groupPop(g) {
    const name = h('input', { maxlength: '60', placeholder: tr('이름'), 'aria-label': tr('묶음 이름') });
    const p = this.pop({ at: rectOf(() => this.by('addgroup')), label: tr('묶음 추가') }, h('form', { class: 'db-form', onsubmit: (e) => { e.preventDefault(); const n = name.value.replace(/\s+/g, ' ').trim(), all = optionsOf(g, this.db.rows); if (n && !all.some((o) => o.n === n)) this.edit((o) => o.set(g.id, { options: JSON.stringify([...all, { n, c: all.length % COLORS }]) })); p.close(true); } }, name, h('button', { class: 'primary' }, tr('만들기')))); name.focus({ preventScroll: true });
  }
  fieldPop(id, k) {
    const f = this.field(id), v = this.view, i = this.db.fields.findIndex((x) => x.id === id), fields = this.shown(), n = fields.findIndex((x) => x.id === id), done = (fn) => () => { p.close(); fn(); }; if (!f) return;
    const name = h('input', { value: f.name, maxlength: '60', 'aria-label': tr('열 이름'), oninput: () => this.edit((o) => o.set(id, { name: name.value }), true), onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); p.close(true); } } });
    const shift = (d) => this.edit((o) => { const near = fields[n + d]; this.move(o, this.db.fields, id, this.db.fields.filter((x) => x.id !== id).findIndex((x) => x.id === near.id) + (d > 0 ? 1 : 0)); }), item = (t, fn) => btn({ class: 'ghost', onclick: done(fn) }, t);
    const p = this.pop({ at: rectOf(() => this.by(k)), label: f.name, back: () => { const b = this.by(k); if (b) b.focus(); } }, h('div', { class: 'db-form' }, name, choose(TYPES, f.type, tr('열 종류'), (t) => this.setType(this.field(id), t))),
      h('div', { class: 'db-list' }, ...(this.only ? [] : [item(tr('오름차순 정렬'), () => this.setView({ sort: JSON.stringify([{ f: id, d: 'asc' }]) })), item(tr('내림차순 정렬'), () => this.setView({ sort: JSON.stringify([{ f: id, d: 'desc' }]) })), v.kind === 'table' && n > 0 && item(tr('왼쪽으로'), () => shift(-1)), v.kind === 'table' && n >= 0 && n < fields.length - 1 && item(tr('오른쪽으로'), () => shift(1)),
        i > 0 && n >= 0 && item(tr('숨기기'), () => this.setView({ hide: JSON.stringify([...v.hide, id].map((x) => ({ f: x }))) }))]), this.db.fields.length > 1 && item(tr('지우기'), () => this.dropField(this.field(id)))));
    if (fine()) name.select();
  }
  fieldsPop(at, back) {
    const list = h('div', { class: 'db-list' }), draw = () => { const hide = new Set(this.view.hide); list.replaceChildren(...this.db.fields.map((f, i) => h('div', { class: 'db-opt' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !i || !hide.has(f.id), disabled: !i, onchange: (e) => { if (e.target.checked) hide.delete(f.id); else hide.add(f.id); this.setView({ hide: JSON.stringify([...hide].filter((x) => this.field(x)).map((x) => ({ f: x }))) }); } }), h('span', { class: 'name' }, f.name)), btn({ class: 'ghost', 'aria-label': tr('{0} 설정', f.name), onclick: () => this.fieldPop(f.id, 'fields') }, icon('more')))), btn({ class: 'ghost', onclick: () => this.addField({}, (id) => this.fieldPop(id, 'fields')) }, icon('plus'), tr('열 추가'))); };
    draw(); this.pop({ at, back, label: tr('열') }, list);
  }
  sortPop(at, back) {
    let sort = this.view.sort.filter((s) => this.field(s.f)); const page = h('div', { class: 'db-form' }), save = () => { this.setView({ sort: JSON.stringify(sort) }); draw(); }, names = () => this.db.fields.map((f) => [f.id, f.name]);
    const draw = () => { const free = this.db.fields.find((f) => !sort.some((s) => s.f === f.id)); page.replaceChildren(...sort.map((s, i) => h('div', { class: 'db-rule' }, choose(names(), s.f, tr('정렬할 열'), (v) => { sort = sort.map((x, k) => (k === i ? { ...x, f: v } : x)); save(); }), choose([['asc', tr('오름차순')], ['desc', tr('내림차순')]], s.d, tr('차례'), (v) => { sort = sort.map((x, k) => (k === i ? { ...x, d: v } : x)); save(); }), btn({ class: 'ghost', 'aria-label': tr('정렬 지우기'), onclick: () => { sort = sort.filter((_, k) => k !== i); save(); } }, icon('close')))), ...(free ? [btn({ class: 'ghost', onclick: () => { sort = [...sort, { f: free.id, d: 'asc' }]; save(); } }, icon('plus'), tr('정렬 추가'))] : [])); };
    draw(); const p = this.pop({ at, back, label: tr('정렬') }, page); if (!sort.length) page.querySelector('button').click(); p.place();
  }
  filterPop(at, back) {
    let rules = this.view.filters.filter((x) => this.field(x.f)); const page = h('div', { class: 'db-form' }), save = () => this.setView({ filters: JSON.stringify(rules) }), put = (i, x, stay) => { rules = rules.map((y, k) => (k === i ? { ...y, ...x } : y)); save(); if (!stay) draw(); };
    const value = (x, i, f) => {
      if (!needsValue(x.op)) return null;
      if (f.type === 'select' || f.type === 'multi') return choose([['', tr('고르기')], ...optionsOf(f, this.db.rows).map((o) => [o.n, o.n])], x.v, tr('값'), (v) => put(i, { v }, true));
      const el = h('input', { 'aria-label': tr('값'), value: x.v, type: f.type === 'date' ? 'date' : 'text', inputmode: f.type === 'number' ? 'decimal' : null, oninput: () => put(i, { v: el.value }, true) }); return el;
    };
    const draw = () => { page.replaceChildren(...(rules.length > 1 ? [choose([['', tr('모두 맞는 것')], ['1', tr('하나라도 맞는 것')]], this.view.any ? '1' : '', tr('조건 묶기'), (v) => this.setView({ any: v }))] : []), ...rules.map((x, i) => { const f = this.field(x.f); return h('div', { class: 'db-rule' }, choose(this.db.fields.map((y) => [y.id, y.name]), x.f, tr('거를 열'), (v) => put(i, { f: v, op: OPS[this.field(v).type][0][0], v: '' })), choose(OPS[f.type], x.op, tr('조건'), (v) => put(i, { op: v })), value(x, i, f), btn({ class: 'ghost', 'aria-label': tr('조건 지우기'), onclick: () => { rules = rules.filter((_, k) => k !== i); save(); draw(); } }, icon('close'))); }),
      ...(this.db.fields.length ? [btn({ class: 'ghost', onclick: () => { const f = this.db.fields[Math.min(rules.length ? 0 : 1, this.db.fields.length - 1)]; rules = [...rules, { f: f.id, op: OPS[f.type][0][0], v: '' }]; save(); draw(); } }, icon('plus'), tr('조건 추가'))] : [])); };
    draw(); const p = this.pop({ at, back, label: tr('거르기') }, page); if (!rules.length && this.db.fields.length) page.querySelector('button').click(); p.place();
  }
  // k: 붙을 단추, rename: 새로 만든 보기라서 이름부터 쓴다
  setupPop(k = 'more', rename) {
    const page = h('div', { class: 'db-form' }), draw = () => {
      const v = this.view, name = h('input', { value: v.name, maxlength: '40', 'aria-label': tr('보기 이름'), oninput: () => this.edit((o) => o.set(v.id, { name: name.value }), true) }), of = (type) => this.db.fields.filter((f) => f.type === type).map((f) => [f.id, f.name]);
      page.replaceChildren(line(tr('이름'), name), line(tr('모양'), choose(KINDS, v.kind, tr('모양'), (kind) => { this.setView({ kind, ...(KINDS.some(([, t]) => t === v.name) && { name: KINDS.find(([k]) => k === kind)[1] }) }); draw(); })), v.kind === 'board' && of('select').length ? line(tr('묶는 열'), choose(of('select'), this.groupOf(v).id, tr('묶는 열'), (group) => this.setView({ group }))) : '', v.kind === 'calendar' && of('date').length ? line(tr('날짜 열'), choose(of('date'), this.dateOf(v).id, tr('날짜 열'), (date) => this.setView({ date }))) : '');
    };
    const shift = (d) => { const { views } = this.db, i = views.findIndex((x) => x.id === this.view.id); return views[i + d] && btn({ class: 'ghost', onclick: () => { p.close(); this.edit((o) => this.move(o, views, this.view.id, i + d)); } }, d < 0 ? tr('왼쪽으로') : tr('오른쪽으로')); };
    draw(); const p = this.pop({ at: rectOf(() => this.by(k)), label: tr('보기 설정'), back: () => { const b = this.by(k); if (b) b.focus(); } }, page, h('div', { class: 'db-list' }, this.view.id && btn({ class: 'ghost', onclick: () => {
      const v = this.view, { views } = this.db, i = views.indexOf(v), id = uid(), at = slot(views, i + 1); p.close(); this.tab = id; keepTab(this.db.id, id);
      this.edit((o) => o.add({ type: 'dbView', attrs: viewAttrs({ ...v, id, at: at ?? nextAt(views), name: v.name + ' 2' }) })); this.setupPop('t:' + id, true);
    } }, tr('복제')), shift(-1), shift(1), this.db.views.length > 1 && btn({ class: 'ghost', onclick: () => { p.close(); this.edit((o) => o.drop(this.view.id)); } }, tr('이 보기 지우기')), h('hr'),
      btn({ class: 'ghost', onclick: () => { p.close(); this.edit((o) => o.tr.replaceWith(o.pos, o.pos + o.node.nodeSize, [...toTable(o.node.toJSON()), ...this.spill()].map((n) => o.make(n)))); } }, tr('보통 표로 바꾸기')), btn({ class: 'ghost', onclick: () => { p.close(); this.edit((o) => o.tr.delete(o.pos, o.pos + o.node.nodeSize)); } }, tr('데이터베이스 지우기'))));
    if (rename && fine()) { const q = page.querySelector('input'); q.focus({ preventScroll: true }); q.select(); }
  }
  // 줄의 본문들을 제목을 붙여 펼친다. 보통 표로 바꿀 때 글이 사라지지 않게
  spill() { const y = this.ydoc; return y ? this.db.rows.flatMap((r) => { const p = pageOf(y, r.id); return p ? [{ type: 'heading', attrs: { level: 3 }, ...(this.nameless(r) ? {} : { content: [{ type: 'text', text: this.nameOf(r) }] }) }, ...p.content] : []; }) : []; }

  // ---------- 줄 하나 열기 ----------
  openRow(id, isNew) {
    if (!this.row(id)) return; closePop(); if (this.sheet) this.sheet.dlg.close();
    if (this.onRow && okRow(id) && !this.dom.closest('dialog')) { this.flush(); this.onRow(id, isNew); return; }   // 이전 버전 창에서는 작은 창으로
    const box = h('div', { class: 'db-sheet' }), able = this.able, sheet = this.sheet = { sig: '', parts: [] };
    const head = () => { const r = this.row(id); sheet.dlg.querySelector('h2').textContent = this.nameOf(r); sheet.dlg.setAttribute('aria-label', this.nameOf(r)); };
    sheet.draw = () => { if (!this.row(id)) { sheet.dlg.close(); return; } this.drawParts(sheet, box, this.db.fields, (f) => this.part(id, f, h('span', {}, f.name), sheet.dlg)); head(); };
    sheet.dlg = dialog(this.nameOf(this.row(id)), box, able && h('div', { class: 'row end' }, btn({ onclick: () => { sheet.dlg.close(); this.edit((o) => o.drop(id)); } }, tr('지우기')))); sheet.dlg.classList.add('db-dlg');
    const old = (this.editor.storage.database.pages || new Map()).get(id); let text = null;
    if (old) { const el = h('div', { class: 'db-old' }); sheet.dlg.append(el); text = new Editor({ element: el, editable: false, content: old, extensions: this.editor.extensionManager.extensions }); text.storage.database.pages = this.editor.storage.database.pages; }
    sheet.dlg.addEventListener('close', () => { if (text) text.destroy(); this.flush(); if (this.popped) closePop(); if (this.sheet === sheet) this.sheet = null; if (!this.gone) { const e = this.by('k:' + id) || this.dom.querySelector('[data-r="' + CSS.escape(id) + '"][tabindex]'); if (e) e.focus({ preventScroll: true }); } });
    sheet.draw(); sheet.parts.forEach((p) => p.grow && p.grow()); if (isNew && sheet.parts[0]) sheet.parts[0].focus(); else if (!fine()) sheet.dlg.querySelector('.dlg-head button').focus();
  }
  // 속성 한 줄: 이름(label)과 고치는 칸. inside: 작은 창을 띄울 곳(대화상자 안이면 그 안에)
  part(id, f, label, inside) {
    const wrap = (el) => h('div', { class: 'db-line' }, label, el), able = this.able;
    if (able && /^(text|number|url)$/.test(f.type)) { const c = this.input(id, f, { class: 'db-in', ...(this.only && { placeholder: tr('비어 있음|값') }) }); return { el: wrap(c.el), sync: c.sync, grow: c.grow, focus: () => c.el.focus() }; }
    const see = able ? btn({ class: 'db-see', 'aria-label': f.name, onclick: () => this.editCell(id, this.field(f.id), { at: rectOf(() => see), inside, back: () => see.focus() }) }) : h('div', { class: 'db-see' });
    const sync = () => { const v = this.val(id, f), now = this.field(f.id) || f, look = this.look(now, v); see.replaceChildren(...(look.length || !this.only ? look : [h('span', { class: 'dim' }, tr('비어 있음|값'))])); if (f.type === 'check' && able) see.setAttribute('aria-pressed', String(checked(v))); };
    sync(); return { el: wrap(see), sync, focus: () => see.focus() };
  }
  // 열이 바뀌었을 때만 다시 만든다. 쓰고 있는 칸은 건드리지 않는다
  drawParts(keep, box, fields, make, ...more) {
    const sig = JSON.stringify([fields.map((f) => [f.id, f.name, f.type]), this.able]), on = document.activeElement;
    if (sig === keep.sig || /^(INPUT|TEXTAREA)$/.test(box.contains(on) ? on.tagName : '')) { keep.parts.forEach((p) => p.sync()); return; }
    const k = box.contains(on) && on.dataset.k; keep.sig = sig; keep.parts = fields.map(make); box.replaceChildren(...keep.parts.map((p) => p.el), ...more.filter(Boolean)); keep.parts.forEach((p) => p.grow && p.grow()); if (k) { const e = this.by(k); if (e) e.focus({ preventScroll: true }); }
  }
  // 페이지 위의 속성들. 첫 열은 페이지의 제목이라 뺀다
  drawPage() {
    if (!this.row(this.only)) return; const able = this.able; this.page = this.page || { sig: '', parts: [] };
    const label = (f) => { const k = 'h:' + f.id, kids = [icon(SIGN[f.type]), h('span', { class: 'name' }, f.name)]; return able ? btn({ class: 'ghost db-prop', 'data-k': k, 'aria-haspopup': 'dialog', onclick: () => this.fieldPop(f.id, k) }, ...kids) : h('span', { class: 'db-prop' }, ...kids); };
    this.drawParts(this.page, this.dom, this.db.fields.slice(1), (f) => this.part(this.only, f, label(f)), able && btn({ class: 'ghost db-prop dim', 'data-k': 'addfield', onclick: () => this.addField({}, (id) => this.fieldPop(id, 'h:' + id)) }, icon('plus'), tr('속성 추가')));
  }
}

// 줄 하나를 페이지로 열었을 때의 속성. editor: 그 줄이 든 글의 편집기(화면에 없어도 된다), onChange(): 값이 바뀜, onGone(): 줄이 없어짐
export class RowPage {
  constructor({ editor, row, onChange, onGone }) {
    Object.assign(this, { editor, row });
    this.onTr = ({ transaction: t }) => { if (!t.docChanged || this.view.gone) return; const at = this.spot(); if (at == null) { onGone(); return; } this.view.update(editor.state.doc.nodeAt(at)); onChange(); };
    this.view = new DatabaseView({ node: editor.state.doc.nodeAt(this.spot()), editor, getPos: () => this.spot(), only: row }); this.dom = this.view.dom; editor.on('transaction', this.onTr);
  }
  spot() { let at = null; this.editor.state.doc.descendants((n, pos) => { if (at == null && n.type.name === 'database') n.forEach((r) => { if (r.type.name === 'dbRow' && r.attrs.id === this.row) at = pos; }); return at == null && n.type.name !== 'database'; }); return at; }
  // 이름은 첫 열의 값
  get key() { return this.view.db.fields[0]; }
  get name() { return this.key ? this.view.val(this.row, this.key) : ''; }
  get base() { return this.view.db.title; }
  get fixed() { return !this.view.able || !this.key || !/^(text|number|url)$/.test(this.key.type); }
  rename(text) { if (!this.fixed) this.view.edit((o) => o.cell(this.row, this.key.id, parse(this.key.type, text)), true); }
  // 다 그려져 화면에 붙은 뒤에 여러 줄인 칸의 높이를 맞춘다
  ready() { this.view.page.parts.forEach((p) => p.grow && p.grow()); }
  // AI 와 내보내기에 줄 속성들: [이름, 값]
  values() { const r = this.view.row(this.row); return r ? this.view.db.fields.slice(1).map((f) => [f.name, show(f, cell(r, f))]).filter(([, v]) => v) : []; }
  // 줄을 지운다. 되살리는 함수를 돌려준다(그때 열려 있는 편집기를 받는다)
  remove() {
    const { id } = this.view.db, json = this.view.row(this.row).node.toJSON(); this.view.edit((o) => o.drop(this.row));
    return (editor) => { let at = null; editor.state.doc.descendants((n, pos) => { if (n.type.name === 'database' && n.attrs.id === id) at = pos; return at == null; }); if (at == null || !editor.isEditable) return false; const o = new Ops(editor.state.tr, at); if (!o.find(json.attrs.id)) o.add(json); editor.view.dispatch(o.tr); return true; };
  }
  close() { this.view.flush(); this.editor.off('transaction', this.onTr); this.view.destroy(); }
}
