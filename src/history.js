// 이전 버전: 고치기 시작할 때, 쓰는 동안 3분마다, 한꺼번에 많이 지우기 직전, AI 가 고치기 직전, 되돌리기 직전의 글을 서버에 남긴다(notepia_version_save).
// 되돌리기는 보통 편집과 똑같이 실시간으로 퍼지므로, 함께 쓰는 사람 화면도 같이 바뀌고 권한도 DB 가 똑같이 확인한다.
import { tr, locale, dayMonth } from './i18n.js';
import { Editor } from '@tiptap/core';
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap';
import { h, dialog, toast } from './dom.js';

const EVERY = 180000, RETRY = 20000, HELD = 5;
const isEmpty = (doc) => !doc.textContent.trim() && doc.childCount <= 1 && !(doc.firstChild && doc.firstChild.isAtom);
// 한 번에 200자, 글의 30% 넘게 지웠는지. 남의 변경은 문서를 통째로 갈아 끼우는 꼴로 오므로 줄어든 길이로 본다
function wiped(t, remote) {
  const size = t.before.content.size; let cut = remote ? size - t.doc.content.size : 0;
  if (!remote) t.mapping.maps.forEach((m) => m.forEach((from, to) => { cut += to - from; }));
  return cut >= 200 && cut > size * 0.3;
}
export function dayTime(iso) {
  const d = new Date(iso), now = new Date(), days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  const day = days <= 0 ? tr('오늘') : days === 1 ? tr('어제') : dayMonth(d);
  return day + ' ' + d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

export class History {
  // at: 메모를 열었을 때 마지막으로 고친 시각. title(): 지금 제목, setTitle(글): 제목 바꾸기
  // pack(문서): 메모 전체의 JSON, unpack(버전): 그 버전에서 보여 줄 글 { title, doc, pages }, done(버전): 글을 되돌린 뒤 할 일
  constructor({ id, editor, sync, rpc, at, title, setTitle, pack, unpack, done }) {
    Object.assign(this, { pack, unpack, done, id, editor, sync, rpc, at, title, setTitle, held: [], began: false, touched: false, quiet: false });
    this.onTr = ({ transaction: t }) => this.watch(t);
    editor.on('transaction', this.onTr);
  }
  watch(t) {
    if (!t.docChanged || this.quiet) return;
    const meta = t.getMeta(ySyncPluginKey), remote = !!(meta && meta.isChangeOrigin);
    if (remote && t.before.eq(t.doc)) return;
    if (remote && !this.began && !isEmpty(t.before)) this.at = null;   // 연 뒤에 남이 고쳤으면 지금 모습이다
    if (remote && !this.touched) return;
    if (t.getMeta('ai') || wiped(t, remote)) this.add(t.before, null, true);
    else if (!this.began) this.add(t.before, this.at, false);
    if (remote) return;
    this.began = this.touched = true;
    if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.touched = false; this.add(this.editor.state.doc, null, false); }, EVERY);
  }
  args(doc, at, keep) { return { p_note: this.id, p_title: this.title(), p_doc: this.pack(doc), p_at: at, p_keep: keep }; }
  add(doc, at, keep) {
    if (this.off || isEmpty(doc)) return;
    this.held.push(this.args(doc, at || new Date().toISOString(), keep)); this.held.splice(0, this.held.length - HELD);
    this.push();
  }
  // 끊겨서 못 남긴 것은 들고 있다가 다시 보낸다
  async push() {
    if (this.busy) return;
    this.busy = true; clearTimeout(this.retryT);
    try { while (this.held.length && !this.off) { const one = this.held[0]; await this.rpc('version_save', one); if (this.held[0] === one) this.held.shift(); } } catch (e) {
      if (e.code === 'net') { if (!this.closed) this.retryT = setTimeout(() => this.push(), RETRY); } else { this.held.shift(); if (e.code !== 'notepia_busy' && e.code !== 'notepia_too_big') this.off = true; }
    } finally { this.busy = false; }
  }

  async open() {
    let list; try { list = await this.rpc('versions', { p_note: this.id }); } catch (e) { toast(e.message); return; }
    if (this.closed) return;
    if (!list.length) { toast(tr('이전 버전이 없어요.')); return; }
    let view = null, cur = null, turn = 0;
    const page = h('div', { class: 'ver-page', tabindex: '0' }), err = h('p', { class: 'error', role: 'alert' }), go = h('button', { type: 'button', class: 'primary', disabled: true, onclick: async () => {
      go.disabled = true;
      try { await this.restore(cur); d.close(); if (matchMedia('(pointer: fine)').matches) this.editor.view.focus();   // 창이 가져간 글자 자리를 돌려놓는다. 안 그러면 이어서 쓴 글이 들어가지 않는다
        toast(tr('되돌렸어요.|버전')); } catch (e) { err.textContent = e.code ? e.message : tr('되돌리지 못했어요.'); if (!e.code) console.error(e); go.disabled = false; }
    } }, tr('되돌리기|버전'));
    const drop = () => { if (view) view.destroy(); view = null; };
    const pick = async (v, b) => {
      const mine = ++turn; cur = null; go.disabled = true; err.textContent = '';
      rows.forEach((r) => r.setAttribute('aria-pressed', String(r === b)));
      try {
        const got = this.unpack(await this.rpc('version', { p_note: this.id, p_id: v.id })); if (mine !== turn || !d.open) return;
        drop(); const box = h('div', {}); page.replaceChildren(h('h1', {}, got.title || tr('제목 없음')), box); page.scrollTop = 0;
        // 지금 편집기의 글 꼴(노드, 마크)만 가져와 읽기 전용으로 보여 준다
        view = new Editor({ element: box, editable: false, content: got.doc, extensions: this.editor.extensionManager.extensions.filter((x) => x.type !== 'extension' || x.name === 'calc') }); view.storage.database.pages = got.pages;
        cur = got; go.disabled = false;
      } catch (e) { if (mine === turn) { drop(); page.replaceChildren(); err.textContent = e.code ? e.message : tr('이 버전을 열지 못했어요.'); } }
    };
    const rows = list.map((v) => { const b = h('button', { type: 'button', class: 'ghost', 'aria-pressed': 'false', onclick: () => pick(v, b) }, dayTime(v.at)); return b; });
    const d = this.dlg = dialog(tr('이전 버전'), h('div', { class: 'ver' }, h('div', { class: 'ver-list' }, rows), page), err, h('div', { class: 'row end' }, go));
    d.classList.add('versions'); d.addEventListener('close', () => { turn++; drop(); this.dlg = null; });
    pick(list[0], rows[0]);
  }
  // 지금 글을 먼저 남기고 바꾼다. 남기는 사이에 누가 고치면 그 글까지 다시 남긴다
  async restore(got) {
    const { title, doc } = got;
    const { editor } = this, gone = () => { if (this.closed || !editor.isEditable) throw Object.assign(new Error(tr('이 메모에서는 할 수 없는 일이에요.')), { code: 'notepia_forbidden' }); };
    gone(); editor.schema.nodeFromJSON(doc).check();   // 못 읽는 글이면 아무것도 바꾸지 않는다
    await this.sync.pull();
    for (let before, i = 0; i < 5 && !(before && before.eq(editor.state.doc)); i++) { gone(); before = editor.state.doc; await this.rpc('version_save', this.args(before, null, true)); }
    gone();
    const undo = yUndoPluginKey.getState(editor.state), cut = () => { if (undo && undo.undoManager) undo.undoManager.stopCapturing(); };
    cut(); this.quiet = true;
    try { editor.commands.setContent(doc, { errorOnInvalidContent: true }); } finally { this.quiet = false; }
    this.done(got); cut(); if (title && title !== this.title()) this.setTitle(title);
  }
  close() { this.closed = true; clearTimeout(this.timer); clearTimeout(this.retryT); this.editor.off('transaction', this.onTr); if (this.dlg) this.dlg.close(); }
}
