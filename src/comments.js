// 댓글: 메모의 글을 골라 의견을 남긴다. 댓글과 자리는 문서가 아니라 서버(notepia_comments)에 따로 있어서, 열람만 되는 사람도 남기고 이전 버전이나 내보내기에 섞이지 않는다.
// 자리는 Yjs 의 상대 위치라서 앞뒤에 글을 더 써도 같은 글을 가리킨다. 볼 수 있는 사람은 DB 가 정하고, 볼 수 없으면(링크로 읽기만 하는 사람) 단추도 나오지 않는다.
import * as Y from 'yjs';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { ySyncPluginKey, absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from '@tiptap/y-tiptap';
import { tr } from './i18n.js';
import { h, icon, toast, confirmBox } from './dom.js';
import { pop } from './dbpop.js';
import { toB64, fromB64 } from './sync.js';
import { rootOf } from './dbpages.js';

const key = new PluginKey('comments'), DRAFT = 'draft', QUOTE = 300, MOVE_MS = 1000;
// 문서의 글과, 글자마다 문서 안의 자리. 문단 사이는 줄바꿈 하나(자리는 -1)
function flat(doc) {
  let text = ''; const at = [];
  doc.descendants((n, pos) => {
    if (n.isTextblock && text) { text += '\n'; at.push(-1); }
    if (n.isText) { text += n.text; for (let i = 0; i < n.text.length; i++) at.push(pos + i); }
  });
  return { text, at };
}
// 고른 자리에서 앞뒤의 빈 곳을 뺀 글. 글자가 없으면 null
function trim(doc, from, to) {
  const { text, at } = flat(doc); let a = at.findIndex((p) => p >= from), b = at.length - 1;
  while (b >= 0 && (at[b] < 0 || at[b] >= to)) b--;
  while (a >= 0 && a <= b && !text[a].trim()) a++;
  while (b >= a && !text[b].trim()) b--;
  return a < 0 || a > b ? null : { from: at[a], to: at[b] + 1, quote: text.slice(a, b + 1).slice(0, QUOTE) };
}

export class Comments {
  // note(): 메모 번호(기기에서 만든 메모면 null), role(): 내 권한, when(시각), button: 위쪽의 댓글 단추, offer: 고른 글 위의 댓글 단추
  // field: 이 편집기가 보여 주는 글('default' 또는 데이터베이스 줄의 본문), away(글 이름): 다른 글에 달린 댓글을 누르면 그 글을 연다
  constructor({ editor, rpc, say, note, role, when, button, offer, field, away }) {
    Object.assign(this, { field, away, editor, rpc, say, note, role, when, button, offer, list: [], drafts: new Map(), moves: new Map(), on: false });
    const self = this;
    editor.registerPlugin(new Plugin({
      key,
      state: {
        init: () => new Map(),
        apply(t, old) {
          const set = t.getMeta(key); if (set) return set;
          if (!t.docChanged || !old.size) return old;
          const next = new Map(); old.forEach((r, id) => { const from = t.mapping.map(r.from, 1), to = t.mapping.map(r.to, -1); if (from < to) next.set(id, { from, to }); });
          return next;
        }
      },
      props: {
        decorations: (state) => { const m = key.getState(state); return m.size ? DecorationSet.create(state.doc, [...m].map(([id, r]) => Decoration.inline(r.from, r.to, { class: 'cm-text' + (id === self.shown ? ' on' : ''), 'data-comment': id }))) : null; },
        handleClick: (view, pos, e) => { if (e.button || !(e.target instanceof Element) || !e.target.closest('.cm-text') || e.target.closest('a')) return false; const id = self.at(pos); if (id) self.open(id); return false; },
        handleKeyDown: () => { if (self.pop && self.shown !== DRAFT) self.pop.close(); return false; }
      },
      view: () => ({ update: (view, was) => {
        if (view.state.doc === was.doc) return;
        const y = ySyncPluginKey.getState(view.state), how = !y || !y.isChangeOrigin ? 'local' : y.isUndoRedoOperation ? 'undo' : 'remote'; self.stale = !self.stale || self.stale === how ? how : 'remote';
        if (!self.queued) { self.queued = true; queueMicrotask(() => { self.queued = false; const how = self.stale; self.stale = null; if (!self.closed) self.settle(how); }); }   // 편집기가 이 변경을 Yjs 에 옮긴 뒤에
      } })
    }));
    button.addEventListener('click', () => this.menu());
    this.draw();
  }
  get where() { return key.getState(this.editor.state) || new Map(); }
  // 메모에서는 모든 댓글을, 페이지에서는 그 페이지의 댓글만
  get roots() { return this.list.filter((c) => !c.parent && (this.field === 'default' || this.home(c) === this.field)); }
  // 댓글이 달린 글의 이름. 글이 지워져 알 수 없으면 null
  home(c) { try { const p = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(fromB64(c.from)), ySyncPluginKey.getState(this.editor.state).doc); return p && rootOf(p.type); } catch (e) { return null; } }
  replies(id) { return this.list.filter((c) => c.parent === id); }
  at(pos) { return [...this.where].filter(([id, r]) => id !== DRAFT && r.from <= pos && pos <= r.to).sort(([, a], [, b]) => (a.to - a.from) - (b.to - b.from)).map(([id]) => id)[0]; }

  // ---- 자리 ----
  // 첫 글자의 앞과 마지막 글자의 뒤. 바로 앞이나 뒤에 이어 쓴 글은 들어가지 않는다
  spot({ from, to }) {
    const s = ySyncPluginKey.getState(this.editor.state), rel = (p) => absolutePositionToRelativePosition(p, s.type, s.binding.mapping), a = rel(from + 1), b = rel(to);
    return a.item && b.item ? { from: toB64(Y.encodeRelativePosition(new Y.RelativePosition(a.type, a.tname, a.item, 0))), to: toB64(Y.encodeRelativePosition(new Y.RelativePosition(b.type, b.tname, b.item, -1))) } : null;
  }
  find(c, text) {
    const home = this.home(c); if (home && home !== this.field) return null;
    const s = ySyncPluginKey.getState(this.editor.state), abs = (v) => { try { return relativePositionToAbsolutePosition(s.doc, s.type, Y.decodeRelativePosition(fromB64(v)), s.binding.mapping); } catch (e) { return null; } };
    const from = abs(c.from), to = abs(c.to), size = this.editor.state.doc.content.size; if (from != null && to != null && from < to && to <= size) return { from, to };
    // 문단을 통째로 다시 쓴 것처럼 자리를 잃었으면 같은 글을 찾는다. 짧거나 여러 곳에 있으면 엉뚱한 곳을 가리킬 수 있어서 두지 않는다
    if (c.quote.length < 8) return null;
    const { text: all, at } = text(), i = all.indexOf(c.quote); if (i < 0 || all.indexOf(c.quote, i + 1) >= 0) return null;
    return { from: at[i], to: at[i + c.quote.length - 1] + 1 };
  }
  // 댓글마다 지금 자리를 다시 셈한다. how: 'local' 이면 내가 고친 뒤라서, 편집기가 옮겨 둔 자리가 가장 정확하다. 'undo' 면 되살린 글이 새 글로 생기는데, 옛 글과 이어진 것은 되돌린 화면만 안다
  settle(how) {
    const now = this.where, next = new Map(); let t; const text = () => (t = t || flat(this.editor.state.doc));
    for (const c of [...this.roots.filter((x) => !x.resolved), ...(this.draft ? [this.draft] : [])]) {
      const had = now.get(c.id); let r = this.find(c, text);
      const best = how === 'local' && had && !(r && r.from === had.from && r.to === had.to) ? had : how === 'undo' ? r : null, s = best && this.editor.isEditable && this.spot(best);
      if (s) { r = best; if (s.from !== c.from || s.to !== c.to) { Object.assign(c, s); if (c.id !== DRAFT) this.moved(c); } }
      if (r) next.set(c.id, r);
    }
    if (next.size !== now.size || [...next].some(([id, r]) => { const o = now.get(id); return !o || o.from !== r.from || o.to !== r.to; })) this.mark(next);
  }
  mark(map) { this.editor.view.dispatch(this.editor.state.tr.setMeta(key, map).setMeta('addToHistory', false)); this.button.hidden = !this.on || !this.roots.length; }
  // 문단을 나누면 뒤쪽 글은 새로 만든 글이 되어 옛 자리로는 찾을 수 없다. 새 자리를 서버에 적는다
  moved(c) { this.moves.set(c.id, c); clearTimeout(this.moveT); this.moveT = setTimeout(() => this.flush(), MOVE_MS); }
  flush() {
    clearTimeout(this.moveT); const due = [...this.moves.values()]; this.moves.clear();
    due.forEach((c) => this.rpc('comment_move', { p_id: c.id, p_from: c.from, p_to: c.to }).catch((e) => { if (e.code === 'net' && !this.closed && !this.moves.has(c.id)) this.moves.set(c.id, c); }));   // 다음에 고치거나 이어질 때 다시 적는다
  }

  // ---- 읽기 ----
  // 읽는 동안 또 부르면 끝난 뒤 한 번 더 읽고, 부른 쪽은 그것까지 기다린다
  load() {
    if (this.loading) { this.again = true; return this.loading; }
    return (this.loading = this.read().finally(() => { this.loading = null; }));
  }
  async read() {
    const id = this.note(); if (!id || this.closed) return;
    try {
      do {
        this.again = false; if (this.moves.size) this.flush();
        const list = await this.rpc('comments', { p_note: id }); if (this.closed) return;
        this.moves.forEach((c, k) => { const x = list.find((y) => y.id === k); if (x) Object.assign(x, { from: c.from, to: c.to }); });   // 아직 못 적은 새 자리
        this.on = true; this.list = list;
      } while (this.again);
    } catch (e) { if (this.closed) return; if (['setup', 'notepia_forbidden', 'notepia_not_found', 'notepia_locked'].includes(e.code)) { this.on = false; this.list = []; if (this.pop) this.pop.close(); } }
    this.draw();
  }
  draw() {
    const n = this.roots.filter((c) => !c.resolved).length; this.offer.hidden = !this.on; this.button.hidden = !this.on || !this.roots.length;
    this.button.replaceChildren(icon('comment'), n ? h('span', {}, String(n)) : ''); this.button.setAttribute('aria-label', n ? tr('댓글') + ' ' + n : tr('댓글'));
    this.settle(); if (this.redraw) this.redraw();
  }
  async send(name, args) { await this.rpc(name, args); await this.load(); }

  // ---- 창 ----
  // 글 옆에 붙인다. 글이 없어졌으면 위쪽 단추 아래에
  rect(id) {
    const r = this.where.get(id), v = this.editor.view; if (!r) return this.button.hidden ? null : this.button.getBoundingClientRect();
    const a = v.coordsAtPos(r.from, 1), b = v.coordsAtPos(r.to, -1), one = Math.abs(a.top - b.top) < 4, left = one ? Math.min(a.left, b.left) : a.left, right = one ? Math.max(a.left, b.left) : a.right;
    return new DOMRect(left, a.top, right - left, (b.bottom - a.top > 160 ? a.bottom : b.bottom) - a.top);   // 길게 골랐으면 첫 줄에 붙인다
  }
  show(id, label, kids, redraw) {
    if (this.pop) this.pop.close();
    this.shown = id; this.redraw = redraw;
    this.pop = pop({ at: () => this.rect(id), label, back: () => (id ? this.editor.commands.focus() : this.button.focus()), onClose: () => { this.pop = this.shown = this.redraw = null; this.draft = null; if (!this.closed) { this.settle(); this.mark(new Map(this.where)); } } }, ...kids);
    this.pop.box.classList.add('cm-pop'); this.mark(new Map(this.where)); this.pop.place();
  }
  // 글 쓰는 칸. 창이 닫혀도 쓰던 글은 메모를 나갈 때까지 남는다. done(글, 번호): 번호는 다시 보내도 두 번 남지 않게 한다
  writer(slot, hint, done, start = '') {
    const kept = this.drafts.get(slot) || { text: start, id: crypto.randomUUID() }, err = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'cm-send', 'aria-label': tr('보내기') }, icon('send'));
    const area = h('textarea', { rows: '1', maxlength: '2000', placeholder: hint, 'aria-label': hint, oninput: () => { kept.text = area.value; if (area.value !== start) this.drafts.set(slot, kept); else this.drafts.delete(slot); fit(); } }); area.value = kept.text;
    const fit = () => { area.style.height = 'auto'; area.style.height = Math.min(160, area.scrollHeight + 2) + 'px'; go.disabled = !area.value.trim(); if (this.pop) this.pop.place(); };
    const form = h('form', { class: 'cm-write', onsubmit: async (e) => {
      e.preventDefault(); if (!area.value.trim() || area.readOnly) return;
      area.readOnly = go.disabled = true; err.textContent = '';
      try { await done(area.value, kept.id); this.drafts.delete(slot); Object.assign(kept, { text: '', id: crypto.randomUUID() }); area.value = ''; } catch (x) { err.textContent = x.message; } finally { area.readOnly = false; if (form.isConnected) fit(); }
    } }, area, go, err);
    area.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
    form.ready = (focus) => { fit(); if (focus) { area.focus({ preventScroll: true }); area.setSelectionRange(area.value.length, area.value.length); } };
    return form;
  }
  // 고른 글에 새 댓글
  start() {
    const { state } = this.editor, got = trim(state.doc, state.selection.from, state.selection.to), s = got && this.spot(got); if (!s) return;
    const { from, to, quote } = got; this.editor.commands.setTextSelection(state.selection.to);
    const form = this.writer(DRAFT, tr('댓글'), async (body, id) => { const d = this.draft; await this.send('comment_add', { p_note: this.note(), p_id: id, p_body: body, p_quote: d.quote, p_from: d.from, p_to: d.to }); if (this.shown === DRAFT) { this.drafts.delete(DRAFT); this.open(id); } });
    if (this.pop) this.pop.close();
    this.draft = { id: DRAFT, quote, ...s }; this.mark(new Map(this.where).set(DRAFT, { from, to }));
    this.show(DRAFT, tr('댓글'), [form]); form.ready(true);
  }
  open(id) {
    if (this.shown === id && this.pop) return;
    const items = h('div', { class: 'cm-items', 'aria-live': 'polite' }), head = h('div', { class: 'cm-head' }); let editing = null;
    const form = this.writer(id, tr('답글'), (body, mine) => this.send('comment_add', { p_note: this.note(), p_id: mine, p_body: body, p_parent: id }));
    const line = (c) => {
      if (editing === c.id) { const f = this.writer('e' + c.id, tr('댓글'), async (body) => { await this.rpc('comment_edit', { p_id: c.id, p_body: body }); editing = null; await this.load(); }, c.body); return h('article', {}, f); }
      const mine = c.mine, can = mine || this.role() === 'owner';
      return h('article', {}, h('div', { class: 'cm-by' }, h('strong', {}, c.name || tr('이름 없음')), h('span', { class: 'dim' }, this.when(c.at) + (c.edited ? ' · ' + tr('고침') : '')),
        mine && h('button', { type: 'button', class: 'ghost', 'aria-label': tr('고치기'), title: tr('고치기'), onclick: () => { editing = c.id; draw(); items.querySelector('.cm-write').ready(true); } }, icon('pen')),
        can && h('button', { type: 'button', class: 'ghost', 'aria-label': tr('지우기'), title: tr('지우기'), onclick: async () => {
          if (await confirmBox(tr('댓글 지우기'), !c.parent && this.replies(c.id).length ? tr('답글도 함께 지워지고 되돌릴 수 없어요.') : tr('되돌릴 수 없어요.'), tr('지우기'))) this.send('comment_delete', { p_id: c.id }).catch(this.say);
        } }, icon('trash'))), h('p', {}, c.body));
    };
    let last = '';
    const draw = () => {
      const c = this.roots.find((x) => x.id === id); if (!c) { this.pop.close(); return; }
      const all = [c, ...this.replies(id)], lost = c.resolved || !this.where.has(id), sum = JSON.stringify([all, editing, lost]); if (sum === last) return; last = sum;   // 고치는 중인 칸을 남의 새 댓글이 지우지 않게, 바뀐 때만 다시 그린다
      const busy = items.contains(document.activeElement);
      head.replaceChildren(...[lost && h('p', { class: 'cm-quote dim' }, c.quote), (c.mine || this.role() !== 'view') && h('button', { type: 'button', class: 'ghost cm-done', onclick: () => this.settleThread(c) }, icon(c.resolved ? 'undo' : 'check'), c.resolved ? tr('다시 열기|댓글') : tr('해결'))].filter(Boolean));
      items.replaceChildren(...all.map(line)); const f = items.querySelector('.cm-write'); if (f) f.ready(busy);
      form.hidden = c.resolved; if (this.pop) this.pop.place();
    };
    this.show(id, tr('댓글'), [head, items, form], () => draw()); draw(); if (this.pop) { form.ready(false); this.pop.box.scrollTop = 0; }
  }
  async settleThread(c) {
    const on = !c.resolved;
    try { if (on && this.pop) this.pop.close(); await this.send('comment_resolve', { p_id: c.id, p_on: on }); if (on) toast(tr('해결했어요.'), { label: tr('되돌리기'), run: () => this.send('comment_resolve', { p_id: c.id, p_on: false }).catch(this.say) }); else if (this.pop) { this.pop.close(); this.go(c.id); } } catch (e) { this.say(e); }
  }
  // 댓글이 달린 글로 가서 연다
  go(id) {
    const r = this.where.get(id), c = !r && this.list.find((x) => x.id === id), home = c && this.home(c);
    if (home && home !== this.field && this.away(home, id)) { if (this.pop) this.pop.close(); return; }
    if (r) { const { node } = this.editor.view.domAtPos(r.from), el = node.nodeType === 3 ? node.parentElement : node; el.scrollIntoView({ block: 'center' }); }
    this.open(id);
  }
  // 모든 댓글. 글에 나온 차례대로, 해결한 것은 아래에
  menu() {
    if (this.pop && !this.shown) { this.pop.close(); return; }
    const box = h('div', { class: 'cm-list' }); let old = false;
    const row = (c) => { const n = this.replies(c.id).length; return h('button', { type: 'button', onclick: () => this.go(c.id) }, h('span', { class: 'cm-quote dim' }, c.quote), h('span', { class: 'cm-one' }, h('strong', {}, c.name || tr('이름 없음')), ' ' + c.body), n > 0 && h('span', { class: 'dim' }, tr('답글 {0}개', n))); };
    const draw = () => {
      const spot = (c) => (this.where.get(c.id) || { from: Infinity }).from, open = this.roots.filter((c) => !c.resolved).sort((a, b) => (spot(a) === spot(b) ? 0 : spot(a) - spot(b))), done = this.roots.filter((c) => c.resolved).reverse();
      if (!open.length && !done.length) { this.pop.close(); return; }
      const show = old || !open.length;
      box.replaceChildren(...open.map(row), ...(done.length ? [h('button', { type: 'button', class: 'cm-old', 'aria-expanded': String(show), onclick: () => { old = !old; draw(); } }, icon('chevron'), tr('해결한 댓글 {0}개', done.length)), ...(show ? done.map(row) : [])] : [])); if (this.pop) this.pop.place();
    };
    this.show(null, tr('댓글'), [box], () => draw()); draw();
  }
  close() { if (this.moves.size) this.flush(); this.closed = true; if (this.pop) this.pop.close(); }
}
