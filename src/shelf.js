// 왼쪽 목록의 폴더와 즐겨찾기. 둘 다 내 것만 바뀌고, 함께 쓰는 메모라도 다른 사람의 목록에는 영향이 없다.
// 서버에 notepia_shelf 함수가 아직 없으면(on 이 거짓) 단추를 숨기고 예전 목록 그대로 보여 준다.
import { tr, rtl } from './i18n.js';
import { h, icon, dialog, confirmBox } from './dom.js';

const FOLD = 'notepia.folded';
const readFold = () => { try { return new Set(JSON.parse(localStorage.getItem(FOLD)) || []); } catch (e) { return new Set(); } };

export class Shelf {
  // keep(내용): 끊겼을 때 쓰게 기기에 둔다
  constructor({ rpc, draw, say, create, keep }) {
    Object.assign(this, { rpc, draw, say, create, keep, folded: readFold(), edits: 0, drag: null });
    this.addBtn = h('button', { type: 'button', class: 'ghost', hidden: true, 'aria-label': tr('새 폴더'), title: tr('새 폴더'), onclick: () => this.nameBox() }, icon('folder'));
    this.reset();
  }
  reset() { this.on = false; this.folders = []; this.places = new Map(); this.addBtn.hidden = true; this.edits++; }
  async load() {
    const turn = this.edits;
    try {
      const r = await this.rpc('shelf');
      if (turn !== this.edits) return;   // 읽는 사이에 바꾼 것이 있으면 화면 쪽이 더 새것이다
      this.take(r); this.save();
    } catch (e) { /* 아직 준비 전이거나 끊김: 가진 것을 그대로 쓴다 */ }
  }
  take(r) { this.folders = r.folders; this.places = new Map(r.places.map((p) => [p.note, p])); this.on = true; this.addBtn.hidden = false; }
  save() { this.keep({ folders: this.folders, places: [...this.places.values()] }); }
  place(id) { return this.places.get(id) || { note: id, folder: null, star: false }; }
  // 화면을 먼저 바꾸고 저장한다. 저장하지 못하면 되돌리고 서버 것을 다시 읽는다
  async change(edit, name, args) {
    const folders = this.folders.map((f) => ({ ...f })), places = new Map([...this.places].map(([k, p]) => [k, { ...p }]));
    this.edits++; edit(); this.draw();
    try { const r = await this.rpc(name, args); this.save(); return r; } catch (e) { this.say(e); this.edits++; Object.assign(this, { folders, places }); await this.load(); this.draw(); return null; } finally { this.edits++; }
  }
  star(id, on) { return this.change(() => this.places.set(id, { ...this.place(id), star: on }), 'star', { p_note: id, p_on: on }); }
  put(id, folder) {
    if (this.place(id).folder === folder) return null;
    return this.change(() => { this.places.set(id, { ...this.place(id), folder }); if (folder) this.fold(folder, false); }, 'put', { p_note: id, p_folder: folder });
  }
  fold(id, shut) {
    this.folded[shut ? 'add' : 'delete'](id);
    try { localStorage.setItem(FOLD, JSON.stringify([...this.folded])); } catch (e) { /* 저장 못 해도 지금 화면은 바뀐다 */ }
  }
  // 폴더 이름 적기. note 가 있으면 만든 폴더에 바로 넣는다
  nameBox(folder, note) {
    const name = h('input', { value: folder ? folder.name : '', maxlength: '60', placeholder: tr('폴더 이름'), 'aria-label': tr('폴더 이름') }), go = h('button', { class: 'primary' }, folder ? tr('바꾸기') : tr('만들기'));
    const d = dialog(folder ? tr('폴더 이름 바꾸기') : tr('새 폴더'), h('form', { class: 'row', onsubmit: async (e) => {
      e.preventDefault(); const v = name.value.trim(); if (!v || go.disabled) return;
      if (folder) { d.close(); this.change(() => { this.folders = this.folders.map((f) => (f.id === folder.id ? { ...f, name: v } : f)); }, 'folder', { p_id: folder.id, p_name: v }); return; }
      go.disabled = true;
      try { const id = await this.rpc('folder', { p_id: null, p_name: v }); this.edits++; this.folders.push({ id, name: v }); this.save(); d.close(); if (note) this.put(note, id); else this.draw(); } catch (x) { this.say(x); go.disabled = false; }
    } }, name, go));
    name.select();
  }
  async drop(folder) {
    if (this.inside(folder.id) && !(await confirmBox(tr('폴더 지우기'), tr('안의 메모는 지워지지 않아요.'), tr('지우기')))) return;
    this.change(() => { this.folders = this.folders.filter((f) => f.id !== folder.id); for (const p of this.places.values()) if (p.folder === folder.id) p.folder = null; }, 'folder_drop', { p_id: folder.id });
  }
  inside(id) { return [...this.places.values()].some((p) => p.folder === id); }
  sorted() { return [...this.folders].sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })); }

  // ---------- 그리기 ----------
  // 메모 한 줄(link)에 메뉴 단추를 붙인다
  row(n, link) {
    if (!this.on) return link;
    const open = (at) => this.noteMenu(n, at), more = moreBtn(tr('{0} 메뉴', n.title || tr('제목 없음')), open);
    link.addEventListener('dragstart', (e) => { this.drag = n.id; e.dataTransfer.effectAllowed = 'move'; });
    link.addEventListener('dragend', () => { this.drag = null; });
    return h('div', { class: 'item', oncontextmenu: (e) => { e.preventDefault(); open({ x: e.clientX, y: e.clientY, back: more }); } }, link, more);
  }
  // 끌어온 메모를 받는 자리
  target(el, take) {
    if (!this.on) return el;
    let deep = 0; const lit = (v) => el.classList.toggle('drop', v);
    el.addEventListener('dragenter', () => { if (this.drag) { deep++; lit(true); } });
    el.addEventListener('dragleave', () => { if (this.drag && --deep <= 0) { deep = 0; lit(false); } });
    el.addEventListener('dragover', (e) => { if (this.drag) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
    el.addEventListener('drop', (e) => { const id = this.drag; if (!id) return; e.preventDefault(); this.drag = null; deep = 0; lit(false); take(id); });
    return el;
  }
  // 맨 위에 올 즐겨찾기와 폴더들, 그리고 그 아래 남는 메모
  split(notes, row) {
    if (!this.on) return { top: [], rest: notes };
    const has = new Set(this.folders.map((f) => f.id)), folderOf = (n) => { const f = this.place(n.id).folder; return has.has(f) ? f : null; };
    const stars = notes.filter((n) => this.place(n.id).star), top = [];
    if (stars.length) top.push(this.target(h('section', { class: 'stars' }, h('h2', {}, tr('즐겨찾기')), stars.map(row)), (id) => this.star(id, true)));
    for (const f of this.sorted()) {
      const list = notes.filter((n) => folderOf(n) === f.id), shut = this.folded.has(f.id), open = (at) => this.folderMenu(f, at), more = moreBtn(tr('{0} 폴더 메뉴', f.name), open);
      top.push(this.target(h('section', { class: 'folder' },
        h('div', { class: 'item', oncontextmenu: (e) => { e.preventDefault(); open({ x: e.clientX, y: e.clientY, back: more }); } },
          h('button', { type: 'button', class: 'fold', 'data-fold': f.id, 'aria-expanded': String(!shut), onclick: () => { this.fold(f.id, !shut); this.draw(); document.querySelector(`[data-fold="${f.id}"]`).focus(); } }, icon('chevron'), h('span', { class: 'name' }, f.name), h('span', { class: 'count dim' }, String(list.length))), more),
        !shut && list.map(row)), (id) => this.put(id, f.id)));
    }
    return { top, rest: notes.filter((n) => !folderOf(n) && !this.place(n.id).star) };
  }
  noteMenu(n, at) {
    const p = this.place(n.id), folders = this.sorted();
    popup(at, [
      { label: p.star ? tr('즐겨찾기 해제') : tr('즐겨찾기'), ico: 'star', run: () => this.star(n.id, !p.star) }, null,
      ...folders.map((f) => ({ label: f.name, ico: 'folder', on: p.folder === f.id, run: () => this.put(n.id, p.folder === f.id ? null : f.id) })),
      { label: tr('새 폴더'), ico: 'plus', run: () => this.nameBox(null, n.id) }]);
  }
  folderMenu(f, at) {
    popup(at, [{ label: tr('새 메모'), ico: 'plus', run: () => this.create(f.id) }, { label: tr('이름 바꾸기'), ico: 'pen', run: () => this.nameBox(f) }, { label: tr('폴더 지우기'), ico: 'trash', run: () => this.drop(f) }]);
  }
}
const moreBtn = (label, open) => { const b = h('button', { type: 'button', class: 'ghost more', 'aria-label': label, 'aria-haspopup': 'menu', onclick: () => { const r = b.getBoundingClientRect(); open({ x: rtl ? r.left : r.right, y: r.bottom, right: true, back: b }); } }, icon('more')); return b; };

// 누른 자리에 뜨는 메뉴. items 의 null 은 구분선, on 이 있으면 고른 표시를 할 수 있는 항목
let shut = null;
export function popup(at, items) {
  if (shut) shut();
  const box = h('div', { class: 'menu pop', role: 'menu' }, items.map((i) => (i ? h('button', { type: 'button', role: i.on == null ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': i.on == null ? null : String(i.on), onclick: () => { close(); i.run(); } }, icon(i.ico), h('span', { class: 'name' }, i.label), i.on && icon('check')) : h('hr'))));
  const away = (e) => { if (!box.contains(e.target)) close(); };
  function close() { shut = null; box.remove(); document.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', close); window.removeEventListener('hashchange', close); }
  box.addEventListener('keydown', (e) => {
    const all = [...box.querySelectorAll('button')], k = all.indexOf(document.activeElement), to = { ArrowDown: k + 1, ArrowUp: k - 1, Home: 0, End: -1 }[e.key];
    if (to != null) { e.preventDefault(); all.at(to % all.length).focus(); }
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); if (at.back.isConnected) at.back.focus(); }
  });
  document.body.append(box); shut = close;
  const w = box.offsetWidth, tall = box.offsetHeight, x = at.right && !rtl ? at.x - w : at.x;
  box.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px'; box.style.top = Math.max(8, Math.min(at.y, innerHeight - tall - 8)) + 'px';
  document.addEventListener('pointerdown', away, true); window.addEventListener('resize', close); window.addEventListener('hashchange', close);
  box.querySelector('button').focus({ preventScroll: true });
}
