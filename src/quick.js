// 빠른 메모 창. PC 앱이 단축키를 받으면 띄우고(src-tauri/src/quick.rs), 창을 닫으면 숨기기만 한다.
// 뜰 때마다 빈 메모다. 첫 글자를 쓸 때 기기에 만들고(offline.js) 곧바로 올리므로, 띄우기만 한 메모는 남지 않고 끊겨 있어도 쓸 수 있다.
import 'katex/dist/katex.min.css';
import './app.css';
import './scrollbar.js';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import * as Y from 'yjs';
import { sb, rpc, storedUser, upload, FILE_MAX } from './api.js';
import { Offline } from './offline.js';
import { NoteSync } from './sync.js';
import { makeEditor } from './editor.js';
import { setNotes, forgetNames } from './notelink.js';
import { plain } from './search.js';
import { h, icon, toast } from './dom.js';
import { tr } from './i18n.js';
import { freshen } from './shell.js';
import { listChanged } from './quickset.js';

const root = document.getElementById('app'), TITLE_MAX = 60;
let user = null, off = null, cur = null, turn = 0, oldLang = false;
const say = (e) => toast(e && e.message ? e.message : tr('요청을 처리하지 못했어요.'));
root.className = 'quick'; document.title = 'Notepia';

function fresh() {
  const o = off, id = crypto.randomUUID(), c = { id, info: { id, title: '', role: 'owner', is_public: false, default_role: 'view', local: true } };
  // 처음 쓸 때 한 번만 만든다. 만든 뒤에야 글과 제목을 기기에 적는다
  const make = c.make = () => (c.made ||= o.create(null, id).then(() => { o.drain(); }));
  c.sync = new NoteSync({ id, canEdit: true, rpc, local: true, kept: { state: Y.encodeStateAsUpdate(new Y.Doc()), ups: [], seq: 0, snap: 0 },
    store: { key: () => o.key(c.id), put: (...a) => make().then(() => o.put(...a)), save: (...a) => o.save(c.info, ...a) },
    channel: (n) => sb.channel('notepia:' + n, { config: { private: true, broadcast: { self: false } } }),
    on: { status: (s) => { if (c.status) c.status(s); }, meta: () => reload(c), comments: () => {}, denied: () => lost(c, true), locked: () => lost(c), error: (e) => { say(e); if (c.editor) c.editor.setEditable(false); } } });

  const title = c.title = h('input', { class: 'title', maxlength: '200', placeholder: tr('제목 없음'), 'aria-label': tr('제목') });
  title.addEventListener('input', () => { clearTimeout(c.nameT); c.named = rename(c, title.value); c.nameT = setTimeout(() => sendName(c), 500); });
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); c.editor.commands.focus('start'); } });
  const status = h('span', { class: 'status dim', role: 'status' }), page = h('div', { class: 'page' });
  c.status = (s) => { status.textContent = !c.made ? '' : s === 'saved' ? tr('저장됨') : s === 'saving' || (c.info.local && navigator.onLine) ? tr('저장 중…') : tr('기기에 저장됨'); };
  root.replaceChildren(h('main', {}, h('header', { class: 'top' }, title, status, h('button', { type: 'button', class: 'ghost', title: tr('큰 창에서 열기'), 'aria-label': tr('큰 창에서 열기'), onclick: big }, icon('grow'))), h('div', { class: 'scroll' }, page)));
  c.sync.open();
  c.editor = makeEditor({ element: page, sync: c.sync, user: { name: '', uid: user.id }, canEdit: true, bubble: h('div', { hidden: true }), onFiles: addFiles, onMath: big, onRow: big });
  cur = c; if (document.hasFocus()) c.editor.commands.focus();
  o.box.read(['list']).then(({ vals: [list] }) => { if (off === o && list) setNotes(list); }, () => {});   // [[ 로 이을 메모. 큰 창이 받아 둔 목록을 쓴다
}
async function rename(c, t) { const o = off; await c.make(); await o.rename(c.id, t, c.info.title); }
async function sendName(c) { const o = off; try { await c.named; const t = await o.sendTitle(c.id); if (t != null) { c.info.title = t; listChanged(); } c.status(c.sync.state); } catch (e) { if (e.code !== 'net') say(e); } }

// 다 쓴 메모를 치운다. 제목이 비었으면 첫 줄을 제목으로 적고, 썼다가 다 지운 메모는 없앤다. 남긴 메모의 번호를 돌려준다
async function finish() {
  const c = cur, o = off; cur = null; if (!c) return null;
  clearTimeout(c.nameT); const empty = c.editor.isEmpty && !c.title.value.trim(), line = plain(c.editor.getJSON()).split('\n').map((x) => x.trim()).find(Boolean) || '';
  c.editor.destroy(); if (!c.made) { await c.sync.close(false); return null; }
  await Promise.resolve(c.named).catch(() => {});
  if (!empty && !c.title.value.trim() && line) await o.rename(c.id, [...line].slice(0, TITLE_MAX).join(''), c.info.title);
  await c.sync.close(!empty).catch(() => {}); await o.drain();
  const { vals: [to] } = await o.box.read(['moved/' + c.id]), id = to || c.id;   // 닫는 사이에 서버의 번호를 받았을 수 있다
  if (empty) { if (to || !c.info.local) await rpc('trash', { p_note: id, p_on: true }).then(() => rpc('delete', { p_note: id })).catch(() => {}); await o.drop(id); }
  listChanged(); return empty ? null : id;
}
function next() { const job = finish().catch((e) => { console.error(e); return null; }); if (off) fresh(); return job; }
// 큰 창에서 이어 쓴다
async function big() { const id = await Promise.race([next(), new Promise((r) => setTimeout(() => r(null), 4000))]); invoke('quick_main', { note: id }).catch(say); }

// 기기에서 만든 메모가 서버의 번호를 받으면 번호만 바꾼다
function moved(from, id) {
  const c = cur; if (!c || c.id !== from) return;
  c.id = id; c.info = { ...c.info, id, local: false }; off.raw = [{ id, title: '', role: 'owner', updated_at: new Date().toISOString() }, ...off.raw]; c.sync.move(id); listChanged();
}
// 큰 창이나 다른 기기에서 제목을 바꿨다
async function reload(c) {
  try { const info = await rpc('info', { p_note: c.id }); if (cur !== c) return; c.info = info; if (document.activeElement !== c.title && (await off.title(c.id)) == null) c.title.value = info.title; } catch (e) { /* 다음 신호에 */ }
}
// 쓰는 사이에 지우거나 잠갔다. 못 올린 글은 새 메모로 남는다
async function lost(c, gone) {
  if (cur !== c) return;
  cur = null; clearTimeout(c.nameT); c.editor.destroy(); await c.sync.close(false).catch(() => {}); if (gone) await off.settle(c.id); if (!cur && off) fresh();
}

async function addFiles(files, pos) {
  const c = cur; if (!c) return;
  if (navigator.onLine) { await c.make(); await off.drain(); } if (cur !== c) return;
  if (c.info.local) { toast(tr('사진과 파일은 인터넷에 연결된 뒤에 올릴 수 있어요.')); return; }
  for (const f of files) {
    if (f.size > FILE_MAX) { toast(tr('{0}: 파일은 하나에 10MB까지 올릴 수 있어요.', f.name)); continue; }
    toast(tr('{0} 올리는 중…', f.name));
    try {
      const path = await upload(c.id, f); if (cur !== c) return;
      const name = f.name.slice(0, 200), node = /^image\/(png|jpeg|webp|gif)$/.test(f.type) ? { type: 'photo', attrs: { path, name } } : { type: 'attachment', attrs: { path, name, bytes: f.size } };
      const $p = c.editor.state.doc.resolve(Math.min(pos == null ? c.editor.state.selection.to : pos, c.editor.state.doc.content.size)), bare = $p.depth === 1 && $p.parent.type.name === 'paragraph' && !$p.parent.content.size;
      c.editor.chain().insertContentAt(bare ? { from: $p.before(1), to: $p.after(1) } : $p.depth ? $p.after(1) : $p.pos, [node, { type: 'paragraph' }]).run(); toast(tr('{0} 올렸어요.', f.name));
    } catch (e) { say(e); }
  }
}

function login() { root.replaceChildren(h('main', {}, h('div', { class: 'blank' }, h('button', { type: 'button', class: 'primary', onclick: () => invoke('quick_main', { note: null }).catch(say) }, tr('로그인'))))); }
async function onSession(session) {
  const who = (session && session.user) || storedUser(), id = who && who.id;
  if (turn && id === (user && user.id)) return;
  const my = ++turn, old = off, c = cur; user = who; off = cur = null;
  if (c) { clearTimeout(c.nameT); c.editor.destroy(); await c.sync.close(false).catch(() => {}); } if (old) await old.leave().catch(() => {});
  forgetNames(); if (my !== turn) return;
  if (!user) { login(); return; }
  const o = new Offline({ uid: id, rpc, on: { cur: () => cur && cur.id, moved, synced: listChanged, error: say, copied: listChanged } });
  await o.start(); if (my !== turn) { o.stop(); return; }
  off = o; fresh();
}

const hide = () => invoke('quick_hide').catch(say);
// 편집기는 Esc 를 늘 자기가 처리한 것으로 표시하므로, 먼저 받아서 열린 메뉴가 없을 때만 닫는다
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.isComposing && !document.querySelector('dialog[open], .menu.pop, .db-pop, .slash:not([hidden])')) { e.preventDefault(); hide(); } }, true);
window.addEventListener('focus', () => { if (cur && document.activeElement !== cur.title) cur.editor.commands.focus(); });
window.addEventListener('hashchange', () => {   // 메모 링크를 누르면 큰 창에서 연다
  const id = (/^#\/n\/([0-9a-f-]{36})(?:\/[\w-]+)?$/.exec(location.hash) || [])[1]; if (!id) return;
  history.replaceState(null, '', location.pathname + location.search); invoke('quick_main', { note: id }).catch(say);
});
window.addEventListener('storage', (e) => { if (e.key === 'notepia.theme' && e.newValue) document.documentElement.dataset.theme = e.newValue; if (e.key === 'notepia.lang') { oldLang = true; if (!(cur && cur.made)) location.reload(); } });
listen('quick-hidden', async () => { await next(); if (cur && cur.made) return; if (oldLang) location.reload(); else freshen(() => !(cur && cur.made) && !document.hasFocus()); }).catch(console.error);
sb.auth.getSession().then(({ data }) => onSession(data.session), () => onSession(null)).finally(() => sb.auth.onAuthStateChange((_, s) => setTimeout(() => onSession(s), 0)));   // main.js 와 같은 까닭으로 한 박자 뒤에
if (storedUser()) onSession(null);   // 기기에 있는 로그인으로 바로 쓴다
