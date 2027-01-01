// AI 가 열지 않은 메모를 고친다. 읽을 때 덩어리마다 ⟦메모#덩어리⟧ 번호를 붙여 보여 주고, 고칠 때는 화면에 없는 편집기로 연 메모와 똑같이(apply.js) 고친 뒤 바뀐 만큼만 올린다.
// 그 사이 남이 고친 글은 먼저 받아서 합치고, 고칠 덩어리가 바뀌었으면 그만둔다. 권한과 잠금은 읽고 올릴 때마다 DB 가 확인한다.
import * as Y from 'yjs';
import { Editor } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import { yDocToProsemirrorJSON } from '@tiptap/y-tiptap';
import { tr, told } from './i18n.js';
import { fromB64, toB64 } from './sync.js';
import { applyOps, blocksMd } from './apply.js';
import { pagesMd, pagesOf, withPages } from './dbpages.js';

const UNKNOWN = tr('메모를 열지 못했어요.');
// 화면에 붙이지 않으니 사진이나 데이터베이스의 화면은 만들지 않는다
class Quiet extends Editor { createNodeViews() {} }
const parts = (editor) => editor.extensionManager.extensions.filter((x) => x.type !== 'extension' || ['markdown', 'graphText'].includes(x.name));
// 화면에 없는 편집기. from 은 글의 꼴을 빌릴 편집기, field 는 문서 안의 어느 글인지
export const quiet = (from, doc, field = 'default', editable = true) => new Quiet({ element: document.createElement('div'), editable, extensions: [...parts(from), Collaboration.configure({ document: doc, field })] });
const blank = (n) => n.type.name === 'paragraph' && !n.content.size;
// 끝의 빈 줄은 메모를 열기만 해도 생기므로 빼고 견준다
function bare(doc) { let end = doc.content.size; for (let k = doc.childCount - 1; k >= 0 && blank(doc.child(k)); k--) end -= doc.child(k).nodeSize; return doc.content.cut(0, end); }

export class Other {
  // editor: 지금 연 메모의 편집기(글의 꼴만 빌린다), n: 목록의 메모, k: AI 에게 보여 준 번호
  constructor({ rpc, editor, n, k }) { Object.assign(this, { rpc, k, id: n.id, title: n.title, role: n.role, seq: 0, count: 0, md: [], schema: editor.schema, from: editor }); }
  async pull(doc) {
    const r = await this.rpc('pull', { p_note: this.id, p_after: this.seq });
    Y.transact(doc, () => { if (r.snapshot) Y.applyUpdate(doc, fromB64(r.snapshot)); r.updates.forEach((u) => Y.applyUpdate(doc, fromB64(u))); });
    // 이 화면이 모르는 덩어리가 있으면 고치지 않는다. 편집기에 붙이면 그 덩어리가 지워진다
    const json = yDocToProsemirrorJSON(doc, 'default'); if (!json.content || !json.content.length) json.content = [{ type: 'paragraph' }];
    try { this.schema.nodeFromJSON(json).check(); } catch (e) { console.warn(e); throw told(UNKNOWN); }
    return { json, seq: r.seq };
  }
  // 이 질문 동안은 번호가 바뀌지 않게 한 번만 읽는다
  load() {
    return (this.loading = this.loading || (async () => {
      const y = new Y.Doc(), r = await this.pull(y), doc = this.schema.nodeFromJSON(r.json);
      this.json = r.json; this.seq = r.seq; this.base = Y.encodeStateAsUpdate(y); this.whole = withPages(r.json, pagesOf(y)); y.destroy(); this.md = blocksMd(this.from, doc); this.count = doc.childCount;
      this.text = doc.childCount === 1 && blank(doc.firstChild) ? '' : this.md.map((t, i) => '⟦' + this.k + '#' + (i + 1) + '⟧\n' + t).join('\n\n') + '\n\n⟦' + this.k + '#end⟧';
      this.text += pagesMd(this.whole, (json) => this.from.markdown.serialize(json));
      return this;
    })().catch((e) => { this.loading = null; throw e; }));
  }
  // 고친 글을 기기에서만 만들어 본다. 하나라도 안 되면 아무 메모도 고치지 않게, 올리는 일(send)과 나눈다
  async prepare(ops) {
    if (this.unsure) return;   // 올렸는지 모르는 변경이 있으면 새로 만들지 않고 그것을 다시 보낸다. 두 번 들어가지 않게
    const info = await this.rpc('info', { p_note: this.id });
    if (info.role === 'view') throw told(tr('이 메모는 읽기만 할 수 있어요.')); if (info.trashed) throw told(tr('휴지통으로 옮긴 메모예요.'));
    await this.load(); this.close();
    this.doc = new Y.Doc(); Y.applyUpdate(this.doc, this.base); const els = this.doc.getXmlFragment('default').toArray(); await this.pull(this.doc);
    this.editor = quiet(this.from, this.doc);
    Object.assign(this, { was: info.title, name: info.title, before: this.editor.state.doc, sent: false, named: false, undone: null });
    const doc = this.editor.schema.nodeFromJSON(this.json);
    this.data = this.track(() => { applyOps({ editor: this.editor, snap: { doc, md: this.md, els: els.length ? els : null }, ops, title: () => this.name, setTitle: (t) => { this.name = t; } }); });
    this.after = this.editor.state.doc;
  }
  // 하는 일이 메모를 바꾸면 그만큼의 변경을 돌려준다
  track(fn) {
    const at = Y.encodeStateVector(this.doc); let hit = false; const seen = () => { hit = true; };
    this.doc.on('update', seen); try { fn(); } finally { this.doc.off('update', seen); }
    return hit ? toB64(Y.encodeStateAsUpdate(this.doc, at)) : null;
  }
  // 같은 변경은 두 번 올려도 결과가 같다. 답을 못 받았으면 한 번 더 보낸다
  async push(data) { const go = () => this.rpc('push', { p_note: this.id, p_data: data }); try { await go(); } catch (e) { if (e.code !== 'net') throw e; await go(); } }
  async send() {
    if (this.data) {
      // 보고 있지 않은 메모라, 고치기 직전 글을 이전 버전에 남기고 나서 고친다. 이전 버전을 못 쓰는 서버면 그냥 고친다
      if (!(this.before.childCount === 1 && blank(this.before.firstChild))) await this.rpc('version_save', { p_note: this.id, p_title: this.was, p_doc: withPages(this.before.toJSON(), pagesOf(this.doc)), p_at: null, p_keep: true }).catch((e) => { if (!/^(setup|notepia_busy|notepia_too_big)$/.test(e.code)) throw e; });
      try { await this.push(this.data); } catch (e) { this.unsure = e.code === 'net'; throw e; }
      this.unsure = false; this.sent = true;
    }
    if (this.name !== this.was) { this.named = true; await this.rpc('rename', { p_note: this.id, p_title: this.name }); }
  }
  // 되돌린다. 그 뒤에 누가 고쳤으면 손대지 않고 false
  async undo() {
    const title = this.named ? (await this.rpc('info', { p_note: this.id })).title : this.was; if (title !== this.name && title !== this.was) return false;
    if (this.sent) {
      await this.pull(this.doc); if (!bare(this.editor.state.doc).eq(bare(this.after))) return false;
      if (!this.undone) { this.undone = this.track(() => this.editor.commands.undo()); this.after = this.editor.state.doc; }   // 못 올렸으면 다시 누를 때 같은 것을 보낸다
      if (this.undone) await this.push(this.undone); this.sent = false;
    }
    if (title !== this.was) await this.rpc('rename', { p_note: this.id, p_title: this.was });
    this.named = false; return true;
  }
  close() { if (this.editor) { this.editor.destroy(); this.editor = null; } }
}
