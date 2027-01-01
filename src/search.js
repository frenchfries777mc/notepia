// 목록의 찾기. 본문은 DB 에 Yjs 조각으로만 있어서 화면이 읽어 와서 찾는다. 내가 열 수 있는 메모만 있고, 권한은 읽을 때마다 DB 가 다시 확인한다.
// 읽은 글은 이 탭의 메모리에만 두고, 찾기 시작했을 때만, 바뀐 메모만 다시 읽는다.
import { readDoc, filesIn } from './library.js';
import { linksIn } from './map.js';
import { nameOf, rowsIn } from './dbpages.js';

const JOBS = 6;
// 문서 → 찾을 글. 문단마다 줄을 나누고, 수식은 LaTeX, 사진과 파일은 이름으로
export function plain(json) {
  let out = '';
  const walk = (n) => {
    if (n.type === 'text') { out += n.text; return; }
    const a = n.attrs || {};
    if (n.type === 'inlineMath' || n.type === 'blockMath') out += a.graph || a.latex || ''; else if (n.type === 'database') out += (a.title || '') + '\n'; else if (n.type === 'dbField') out += a.name || ''; else if (n.type === 'dbCell') out += a.v || ''; else if (n.type === 'photo' || n.type === 'attachment') out += a.name || '';
    (n.content || []).forEach(walk);
    if (n.type !== 'inlineMath' && n.type !== 'noteLink') out += '\n';
  };
  walk(json); return out.normalize('NFC').trim();
}

// 데이터베이스 줄의 본문들. 찾기에서는 줄마다 따로 나온다
export const sheets = (json) => rowsIn(json).filter((r) => r.page).map((r) => ({ row: r.row.attrs.id, name: nameOf(r), base: String(r.db.attrs.title || ''), text: plain(r.page) }));

// 띄어 쓴 낱말이 제목, 본문, 파일 속 글자에 모두 있어야 맞는 메모. 보여 줄 자리는 붙어 나온 곳을 먼저 고른다
export function matcher(q) {
  const words = q.normalize('NFC').trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'));
  if (!words.length) return null;
  const each = words.map((w) => new RegExp(w, 'iu')), phrase = new RegExp(words.join('\\s+'), 'iu'), any = new RegExp([...words].sort((a, b) => b.length - a.length).join('|'), 'iu');
  const spot = (text) => { const m = phrase.exec(text) || any.exec(text); return m && { at: m.index, len: m[0].length }; };
  return { spot, test: (...all) => each.every((r) => all.some((t) => r.test(t))) };
}
// 글에서 찾은 자리 둘레만: [앞, 찾은 말, 뒤]
export function cut(text, s, before = 14, after = 90) {
  const flat = (t) => t.replace(/\s+/g, ' ');
  let from = Math.max(0, s.at - before), to = s.at + s.len + after;
  if (/[\udc00-\udfff]/.test(text[from] || '')) from++;
  if (/[\udc00-\udfff]/.test(text[to] || '')) to++;
  return [(from ? '…' : '') + flat(text.slice(from, s.at)), flat(text.slice(s.at, s.at + s.len)), flat(text.slice(s.at + s.len, to))];
}

export class Bodies {
  // onChange: 글이 더 들어왔을 때
  constructor({ rpc, onChange }) { Object.assign(this, { rpc, onChange }); this.clear(); }
  clear() { this.texts = new Map(); this.failed = new Map(); this.queue = []; this.busy = new Set(); this.turn = {}; clearTimeout(this.t); this.t = null; }
  text(id) { const v = this.texts.get(id); return v ? v.text : ''; }
  files(id) { const v = this.texts.get(id); return v ? v.files : []; }
  pages(id) { const v = this.texts.get(id); return v ? v.pages : []; }
  links(id) { const v = this.texts.get(id); return v ? v.links : []; }
  // 닫는 메모는 화면에 있던 글을 그대로 쓴다(마지막 저장보다 새 글)
  keep(id, at, json) { this.texts.set(id, { at, text: plain(json), files: filesIn(json), links: linksIn(json), pages: sheets(json) }); }
  drop(id) { this.texts.delete(id); }
  retry() { this.failed.clear(); }
  stop() { this.queue = []; }
  missed(notes) { return notes.filter((n) => this.failed.get(n.id) === n.updated_at).length; }
  get loading() { return this.queue.length + this.busy.size > 0; }
  // 아직 안 읽었거나 바뀐 메모를 최근 것부터 읽는다. 여러 번 불러도 같은 메모를 겹쳐 읽지 않는다
  fill(notes) {
    this.queue = notes.filter((n) => !n.locked && !this.busy.has(n.id) && (this.texts.get(n.id) || {}).at !== n.updated_at && this.failed.get(n.id) !== n.updated_at);
    while (this.busy.size < JOBS && this.queue.length) this.load(this.queue.shift());
  }
  async load(n) {
    const turn = this.turn; this.busy.add(n.id);
    let text = '', files = [], links = [], pages = [], bad = false;
    try { const json = await readDoc(this.rpc, n.id); text = plain(json); files = filesIn(json); links = linksIn(json); pages = sheets(json); } catch (e) { bad = !/not_found|locked/.test(e.code); }   // 그 사이 볼 수 없게 된 메모는 빈 글
    if (turn !== this.turn) return;   // 로그인한 사람이 바뀌었다
    this.busy.delete(n.id);
    if (bad) this.failed.set(n.id, n.updated_at); else { this.failed.delete(n.id); this.texts.set(n.id, { at: n.updated_at, text, files, links, pages }); }
    if (this.queue.length) this.load(this.queue.shift());
    if (!this.t) this.t = setTimeout(() => { this.t = null; this.onChange(); }, 80);
  }
}

// 데이터베이스는 글이 아니라 화면에 그린 칸에서 찾는다
function jumpBase(editor, m, marks) {
  let done = false;
  editor.state.doc.descendants((n, pos) => {
    if (done || n.type.name !== 'database') return !done;
    const el = m.spot(plain(n.toJSON())) && editor.view.nodeDOM(pos); if (!el) return false;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let to = el; done = true;
    while (walk.nextNode()) { const t = walk.currentNode, s = t.parentElement.closest('td, .db-card, .db-ev') && m.spot(t.data); if (s) { to = t.parentElement; const r = document.createRange(); r.setStart(t, s.at); r.setEnd(t, s.at + s.len); if (marks) marks.set('found', new Highlight(r)); break; } }
    to.scrollIntoView({ block: 'center' }); return false;
  });
}
// 연 메모에서 찾은 자리로 내려가 표시한다. 파일 속 글자(fileText: 경로 → 글)면 그 사진이나 파일로
export function jump(editor, m, fileText) {
  document.querySelectorAll('.found-file').forEach((x) => x.classList.remove('found-file'));
  const marks = window.CSS && CSS.highlights; if (marks) marks.delete('found');
  if (!m) return;
  let hit = null;
  const blocks = []; editor.state.doc.descendants((n, pos) => { if (n.isTextblock) blocks.push([n.textBetween(0, n.content.size, null, '\ufffc'), pos + 1]); else if (n.attrs.path) blocks.push([n.attrs.name.normalize('NFC') + '\n' + fileText(n.attrs.path), pos, true]); return !n.isTextblock; });
  for (const [text, pos, file] of blocks) { const s = m.spot(text); if (s && (!hit || s.len > hit.len)) hit = { from: file ? pos : pos + s.at, len: s.len, file }; }
  if (!hit) { jumpBase(editor, m, marks); return; }
  if (hit.file) {
    const el = editor.view.nodeDOM(hit.from), img = el.querySelector('img'), go = () => el.scrollIntoView({ block: 'center' });
    el.classList.add('found-file'); go(); if (img && !img.complete) img.addEventListener('load', () => el.classList.contains('found-file') && go(), { once: true });   // 사진이 뜨면서 자리가 밀린다
    return;
  }
  const a = editor.view.domAtPos(hit.from), b = editor.view.domAtPos(hit.from + hit.len), r = document.createRange();
  r.setStart(a.node, a.offset); r.setEnd(b.node, b.offset);
  const el = a.node.nodeType === 1 ? a.node : a.node.parentElement, page = el.closest('.html-box[data-mode=view]'); (page || el).scrollIntoView({ block: 'center' }); if (page) page.classList.add('found-file');   // 미리보기에 가려진 코드
  if (marks) marks.set('found', new Highlight(r));
}
