import 'katex/dist/katex.min.css';
import './app.css';
import './scrollbar.js';
import katex from 'katex';
import { yDocToProsemirrorJSON } from '@tiptap/y-tiptap';
import { sb, rpc, ApiError, loginFF, loginGoogle, finishLogin, logout, storedUser, profile, upload, removeFiles, FILE_MAX } from './api.js';
import { Offline } from './offline.js';
import { NoteSync } from './sync.js';
import { makeEditor, BLOCKS, anchor } from './editor.js';
import { fillDown } from './calc.js';
import { h, icon, tap, toast, dialog, confirmBox } from './dom.js';
import { AiPanel, dropChat, dropChats } from './panel.js';
import { forget, filesIn } from './library.js';
import { FileTexts, pageAt } from './filetext.js';
import { Shelf, popup } from './shelf.js';
import { Locks, Lease, lockView, passwordBox, fingerBox, dropFinger, canFinger, sealKey } from './lock.js';
import { Bodies, matcher, cut, jump, plain, sheets } from './search.js';
import { setNotes, forgetNames } from './notelink.js';
import { History } from './history.js';
import { Comments } from './comments.js';
import { exportBox } from './export.js';
import { Connector } from './connect.js';
import { Trash } from './trash.js';
import { NoteMap } from './map.js';
import { clipBox } from './clip.js';
import { makeNote } from './newnote.js';
import { importBox } from './import.js';
import { graphBox, canDraw } from './graph.js';
import { startDrawing } from './draw.js';
import { PdfView } from './pdfview.js';
import { tr, lang, rtl, dayMonth, LANGS, localeOf, minutesAgo, hoursAgo } from './i18n.js';
import { Recorder } from './record.js';
import { canRecord } from './sound.js';
import { Presenter } from './present.js';
import { canHear } from './hear.js';
import { langPick, beforeLang } from './langpick.js';
import { quickNote } from './quickset.js';
import { RowPage } from './dbview.js';
import { quiet } from './other.js';
import { fieldOf, rowOfField, homeOf, pagesOf, withPages, rowsIn, nameOf, putPage, tidy } from './dbpages.js';
import { webBase, onLoginCode, beforeClose, freshen } from './shell.js';

const root = document.getElementById('app');
const state = { user: null, name: '', notes: [], q: '', cur: null, opening: 0 };
let off = null;   // 이 사람의 메모를 기기에 두는 곳(로그인했을 때만)
const locks = new Locks(rpc);
// 내가 잠근 메모에는 locked 를 붙인다. 내용은 서버가 막고, 이 표시는 찾기, AI, 기기 저장이 그 메모를 건너뛰는 데 쓴다
async function fetchList() { const [list] = await Promise.all([rpc('list'), locks.load()]); return list.map((n) => (locks.notes.has(n.id) ? { ...n, locked: true } : n)); }
const read = (name, args) => (name === 'list' ? fetchList() : off ? off.read(name, args) : rpc(name, args));
const titleOf = (n) => n.title || tr('제목 없음');
const say = (e) => toast(e && e.message ? e.message : tr('요청을 처리하지 못했어요.'));
const HASH = /^#\/n\/([0-9a-f-]{36})(?:\/([\w-]{1,64}))?$/, idFromHash = () => (HASH.exec(location.hash) || [])[1] || null, rowFromHash = () => (HASH.exec(location.hash) || [])[2] || null;   // #/n/메모 또는 #/n/메모/데이터베이스의 줄
const hashOf = (id, row) => '#/n/' + id + (row ? '/' + row : '');
const ROLES = [['view', tr('열람')], ['edit', tr('편집')]];
const roleSelect = (value, onchange, label) => h('select', { 'aria-label': label, onchange: (e) => onchange && onchange(e.target.value, e.target) }, ROLES.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));

// ---------- 틀 ----------
const listEl = h('nav', { class: 'notes', 'aria-label': tr('메모 목록') });
const account = h('div', { class: 'account' });
const search = h('input', { type: 'search', placeholder: tr('찾기'), 'aria-label': tr('메모 찾기'), oninput: () => { const was = state.q.trim(); state.q = search.value; if (!state.q.trim()) { bodies.stop(); texts.stop(); jump(null, null); } else if (!was) { bodies.retry(); texts.retry(); refresh(); } drawList(); } });
const bodies = new Bodies({ rpc: read, onChange: () => { if (state.q.trim()) drawList(); else map.draw(); } });
const texts = new FileTexts({ rpc, box: () => off, onChange: () => { if (state.q.trim()) drawList(); } }), textOf = (path) => texts.text(path);
const themeBtn = h('button', { type: 'button', class: 'ghost', 'aria-label': tr('밝은 화면과 어두운 화면 바꾸기'), onclick: () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; try { localStorage.setItem('notepia.theme', t); } catch (e) { /* 저장 못 해도 지금 화면은 바뀐다 */ }
} }, icon('theme'));
const newBtn = h('button', { type: 'button', class: 'primary new', onclick: create }, tr('새 메모'));
const todayBtn = h('button', { type: 'button', class: 'ghost', title: tr('오늘 메모'), 'aria-label': tr('오늘 메모'), onclick: openToday }, icon('today'), tr('오늘'));
const mapBtn = h('button', { type: 'button', class: 'ghost map-btn', title: tr('메모 지도'), 'aria-label': tr('메모 지도'), onclick: () => { root.classList.remove('open'); location.hash = '#/map'; } }, icon('map'));
const shelf = new Shelf({ rpc, say, keep: (v) => { if (off) off.setShelf(v); }, draw: () => drawList(), create: (folder) => create(null, folder) });
const bring = (files) => importBox({ rpc, shelf, notes: () => state.notes, refresh: () => refresh(), open: (id) => { root.classList.remove('open'); location.hash = '#/n/' + id; } }, files);
const importBtn = h('button', { type: 'button', class: 'ghost', title: tr('가져오기'), 'aria-label': tr('가져오기'), onclick: () => bring() }, icon('import'));
const side = h('aside', {}, h('div', { class: 'brand' }, h('strong', {}, 'Notepia'), themeBtn, shelf.addBtn, newBtn), h('div', { class: 'side-tools' }, search, todayBtn, mapBtn, importBtn), listEl, account);
const main = h('main', {});
const connector = new Connector({ main, root, rpc, say, state, when, loginForm: () => loginForm(), menuBtn: () => menuBtn() }); account.before(connector.row);
const trash = new Trash({ main, state, rpc, say, when, titleOf, menuBtn: () => menuBtn(), refresh: () => refresh(), wipe: wipeNote });
const map = new NoteMap({ main, state, bodies, titleOf, menuBtn: () => menuBtn() });
root.append(side, main);
// 왼쪽 목록이나 첫 화면에 파일을 끌어다 놓으면 가져오기. 열린 메모에 놓으면 전처럼 그 메모의 첨부 파일이 된다
const landing = (e) => !!state.user && !document.querySelector('dialog[open]') && !!e.dataTransfer && [...e.dataTransfer.types].includes('Files') && (side.contains(e.target) || (!state.cur && !!main.querySelector('.blank')));
root.addEventListener('dragover', (e) => { if (landing(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
root.addEventListener('drop', (e) => { if (landing(e)) { e.preventDefault(); const files = [...e.dataTransfer.files]; if (files.length) bring(files); } });
const menuBtn = () => h('button', { type: 'button', class: 'ghost menu-btn', 'aria-label': tr('메모 목록 열기'), onclick: () => root.classList.add('open') }, icon('back'));

const recorder = new Recorder({ box: () => off, cur: () => state.cur, upload, go: (id, row) => { location.hash = hashOf(id, row); } });
quickNote({ before: account, refresh: () => refresh() });
beforeLang(async () => { await recorder.stop(true); await closeNote(); });

// ---------- 목록 ----------
async function refresh() {
  if (!state.user) { state.notes = []; shelf.reset(); drawList(); return; }
  const o = off;
  try { const [list] = await Promise.all([fetchList().then((r) => o.setList(r)), shelf.load()]); if (o !== off) return; state.notes = list; setNotes(list); o.mirror(); o.drain(); checkLock(); } catch (e) {
    if (o !== off) return;
    if (e.code !== 'net' || !o.solid || !state.notes.length) say(e); await relist();
  }
  drawList();
}
// 다른 기기에서 잠그거나 잠금을 없앴으면 화면도 따라간다
function checkLock() {
  for (const x of state.notes) if (x.locked) { dropChat(state.user.id, x.id); bodies.drop(x.id); }   // 다른 기기에서 잠근 메모의 글도 이 기기에서 치운다
  const c = state.cur, id = c ? c.id : state.shut, n = id && state.notes.find((x) => x.id === id);
  if (c && n && n.locked && !c.key) shutNote(c); else if (!c && n && !n.locked && idFromHash() === id) route();
}
// 서버에 묻지 않고, 기기에 있는 것으로 목록을 다시 그린다
async function relist() { const o = off, list = o && (await o.overlay(true)); if (o && o === off) { state.notes = list; setNotes(list); drawList(); } }
function drawList() {
  trash.draw(); const notes = state.notes.filter((n) => !n.trashed);   // 휴지통의 메모는 목록에도 찾기에도 나오지 않는다
  newBtn.hidden = importBtn.hidden = todayBtn.hidden = mapBtn.hidden = search.hidden = !state.user;
  const m = matcher(state.q), cur = state.cur, whole = m && cur ? cur.json() : null, live = whole ? plain(whole) : '', body = (n) => (cur && cur.id === n.id ? live : n.locked ? '' : bodies.text(n.id));
  if (m) bodies.fill(notes.filter((n) => !cur || cur.id !== n.id));
  const shut = new Set(state.notes.filter((n) => n.locked).map((n) => n.id)), liveFiles = whole ? filesIn(whole) : [];   // 잠근 메모의 파일은 읽지도 찾지도 않는다
  const files = (n) => (!m || n.locked ? [] : (cur && cur.id === n.id ? liveFiles : bodies.files(n.id)).filter((f) => !shut.has(f.path.split('/')[0]))), allFiles = m ? notes.flatMap(files) : [];
  if (m) texts.fill(allFiles);
  const inTitle = (n) => m && !!m.spot(titleOf(n)), hit = !m ? notes : notes.filter((n) => m.test(titleOf(n), body(n), ...files(n).map((f) => textOf(f.path))) || (!n.locked && (whole && cur.id === n.id ? sheets(whole) : bodies.pages(n.id)).some((p) => m.test(p.name, p.text)))).sort((a, b) => inTitle(b) - inTitle(a));
  const lit = (text, s, ...room) => { if (!s) return [text]; const [a, b, c] = cut(text, s, ...room); return [a, h('mark', {}, b), c]; };
  // 본문과 파일 가운데 가장 많이 맞은 자리. 파일이면 이름과 쪽을 앞에 쓴다
  const found = (n) => {
    let best = null; const look = (text, f) => { const s = m.spot(text); if (s && (!best || s.len > best.s.len)) best = { s, text, f }; };
    if (m) { look(body(n)); files(n).forEach((f) => look(textOf(f.path), f)); } if (!best) return null;
    const { s, text, f } = best, page = f && pageAt(text, s.at);
    return h('span', { class: 'found' }, f && h('span', { class: 'dim' }, [...f.name].slice(0, 20).join('') + (page ? ' ' + tr('{0}쪽', page) : '') + ' '), lit(text, s));
  };
  const link = (n) => h('a', { class: 'note' + (state.cur && state.cur.id === n.id ? ' on' : ''), href: '#/n/' + n.id, onclick: () => { root.classList.remove('open'); state.jump = m && n.id; if (m && cur && cur.id === n.id) jump(cur.editor, m, textOf); }, 'aria-current': state.cur && state.cur.id === n.id ? 'page' : null },
    h('span', { class: 'name' }, lit(titleOf(n), m && m.spot(titleOf(n)), 200, 200)), h('span', { class: 'marks' }, n.locked && h('i', { title: tr('잠근 메모') }, icon('lock')), shelf.place(n.id).star && h('i', { class: 'star', title: tr('즐겨찾기') }, icon('star')), n.is_public && h('i', { title: tr('공개 메모') }, icon('globe')), n.shared && h('i', { title: tr('함께 쓰는 메모') }, icon('people'))),
    found(n), h('span', { class: 'dim' }, (n.owner ? n.owner + ' · ' : '') + when(n.updated_at)));
  // 데이터베이스 줄의 본문은 메모 아래에 따로 나온다
  const inside = (n) => (!m || n.locked ? [] : (whole && cur.id === n.id ? sheets(whole) : bodies.pages(n.id)).filter((p) => m.test(p.name, p.text)).map((p) => {
    const s = m.spot(p.text); return h('a', { class: 'note sheet' + (cur && cur.id === n.id && cur.page === p.row ? ' on' : ''), href: hashOf(n.id, p.row), onclick: () => { root.classList.remove('open'); state.jump = n.id; if (cur && cur.id === n.id && cur.page === p.row) jump(cur.editor, m, textOf); } },
      h('span', { class: 'name' }, lit(p.name || tr('제목 없음'), m.spot(p.name), 200, 200)), s && h('span', { class: 'found' }, lit(p.text, s)), h('span', { class: 'dim' }, p.base || titleOf(n)));
  }));
  const row = (n) => { const pages = inside(n), own = !pages.length || m.test(titleOf(n), body(n), ...files(n).map((f) => textOf(f.path))); return pages.length ? h('div', {}, own && shelf.row(n, link(n)), pages) : shelf.row(n, link(n)); }, group = (label, list) => list.length ? [shelf.target(h('section', {}, h('h2', {}, label), list.map(row)), (id) => shelf.put(id, null))] : [];
  const { top, rest } = m ? { top: [], rest: hit } : shelf.split(hit, row);   // 찾는 동안에는 폴더를 펼쳐 한 번에 보여 준다
  const mine = rest.filter((n) => n.role === 'owner'), shared = rest.filter((n) => n.role !== 'owner');
  const again = (what) => [h('p', { class: 'dim pad' }, what + ' ', h('button', { type: 'button', onclick: () => { bodies.retry(); texts.retry(); drawList(); } }, tr('다시 찾기')))];
  const wait = m && (bodies.loading || texts.loading), shots = m && !wait && !texts.reading ? texts.unread(allFiles) : [];
  const photos = m && texts.reading ? [h('p', { class: 'dim pad' }, tr('사진 글자 읽는 중…') + ' ' + texts.reading.done + '/' + texts.reading.all)]
    : shots.length && navigator.onLine ? [h('p', { class: 'dim pad' }, tr('글자를 안 읽은 사진 {0}장', shots.length) + ' ', h('button', { type: 'button', onclick: () => texts.read(shots).catch(say) }, tr('글자 읽기')))] : [];
  listEl.replaceChildren(...top, ...group(tr('내 메모'), mine), ...group(tr('공유받은 메모'), shared),
    ...(wait ? [h('p', { class: 'dim pad' }, tr('찾는 중…'))] : m && bodies.missed(notes) ? again(tr('메모 {0}개는 못 읽었어요.', bodies.missed(notes))) : m && texts.missed(allFiles) ? again(tr('파일 {0}개는 못 읽었어요.', texts.missed(allFiles)))
      : state.user && !hit.length ? [h('p', { class: 'dim pad' }, tr('메모 없음'))] : []), ...photos);
  map.draw();
}
function when(iso) {
  const d = new Date(iso), s = (Date.now() - d) / 1000;
  if (s < 60) return tr('방금'); if (s < 3600) return minutesAgo(Math.floor(s / 60)); if (s < 86400) return hoursAgo(Math.floor(s / 3600));
  return dayMonth(d);
}
// 새 메모에 제목을 미리 적는다. 못 올린 제목은 기기에 남았다가 이어지면 올라간다
async function named(id, title) {
  if (!title) return;
  state.fresh = id; await off.rename(id, title, ''); await off.sendTitle(id).catch((e) => { if (e.code !== 'net') throw e; });
}
async function create(_, folder, title) {
  newBtn.disabled = true;
  try {
    let id = null;
    try { if (navigator.onLine || !off.solid) id = await rpc('create'); } catch (e) { if (e.code !== 'net' || !off.solid) throw e; }
    if (id) { await named(id, title); if (folder) await shelf.put(id, folder); await refresh(); } else { id = await off.create(folder); await named(id, title); if (folder) shelf.places.set(id, { note: id, folder, star: false }); await relist(); }
    location.hash = '#/n/' + id;
  } catch (e) { say(e); } finally { newBtn.disabled = false; }
}

// 오늘 메모: 제목이 오늘 날짜로 시작하는 내 메모. 다른 언어로 만든 것도 찾는다. 뒤에 글을 덧붙여도 찾고, 날짜는 이 기기의 시각을 따른다
const dayTitle = (d, code = lang) => d.toLocaleDateString(localeOf(code), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
async function openToday() {
  const day = new Date(), name = dayTitle(day), names = LANGS.map(([code]) => dayTitle(day, code)), find = () => { const all = state.notes.filter((n) => n.role === 'owner' && !n.trashed && names.some((x) => n.title.startsWith(x))); return all.find((n) => n.title === name) || all[0]; };
  todayBtn.disabled = true;
  try {
    let n = find(); if (!n && navigator.onLine) { await refresh(); n = find(); }   // 다른 기기에서 방금 만들었을 수 있다
    if (!n) return await create(null, null, name);
    root.classList.remove('open'); location.hash = '#/n/' + n.id;
  } finally { todayBtn.disabled = false; }
}

// ---------- 로그인 ----------
function drawAccount() {
  account.replaceChildren(...(state.user
    ? [h('span', { class: 'name' }, state.name), langPick(), h('button', { type: 'button', class: 'ghost', onclick: leave }, tr('로그아웃'))]
    : [h('button', { type: 'button', class: 'wide', onclick: loginBox }, tr('로그인'))]));
}
async function leave(e) {
  const o = off, uid = state.user.id, btn = e.currentTarget; btn.disabled = true;
  await recorder.stop(true); await Promise.race([closeNote().then(() => o.drain()), new Promise((r) => setTimeout(r, 5000))]); await relist();
  const left = new Set(await o.unsent()), names = state.notes.filter((n) => left.has(n.id)).map(titleOf);
  if (left.size && !(await confirmBox(tr('로그아웃'), tr('아직 저장되지 않은 메모: {0}. 로그아웃하면 사라져요.', (names.slice(0, 5).join(', ') || tr('{0}개', left.size)) + (names.length > 5 ? ' ' + tr('외 {0}개', names.length - 5) : '')), tr('로그아웃')))) { btn.disabled = false; route(); return; }
  await o.wipe(); dropChats(uid); await logout(); onSession(null);
}
function loginForm(done) {
  const id = h('input', { name: 'username', autocomplete: 'username', placeholder: tr('Frenchfries777 아이디'), 'aria-label': tr('Frenchfries777 아이디'), autocapitalize: 'none' });
  const pw = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', placeholder: tr('비밀번호'), 'aria-label': tr('비밀번호') });
  const err = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'primary wide' }, tr('로그인'));
  return h('div', { class: 'login' },
    h('form', { onsubmit: async (e) => { e.preventDefault(); err.textContent = ''; go.disabled = true; try { await loginFF(id.value, pw.value); done && done(); } catch (x) { err.textContent = x.message; } finally { go.disabled = false; } } }, id, pw, err, go),
    h('div', { class: 'or' }, tr('또는')),
    h('button', { type: 'button', class: 'wide', onclick: () => { sessionStorage.setItem('notepia.back', location.hash); loginGoogle().then((r) => { if (r.error) err.textContent = tr('Google 로그인을 열지 못했어요.'); }); } }, tr('Google로 계속하기')),
    h('p', { class: 'dim' }, h('a', { href: 'https://frenchfries777.com/log-in/?m=up', target: '_blank', rel: 'noopener' }, tr('계정 만들기'))), langPick());
}
let loginDlg = null;
function loginBox() { const d = loginDlg = dialog(tr('로그인'), loginForm(() => d.close())); }

// ---------- 빈 화면 ----------
function blank(...kids) { main.replaceChildren(h('header', { class: 'top' }, menuBtn()), h('div', { class: 'blank' }, ...kids)); }
function home() {
  document.title = 'Notepia';
  if (!state.user) return blank(h('h1', {}, 'Notepia'), loginForm());
  blank(h('button', { type: 'button', class: 'primary', onclick: create }, icon('plus'), tr('새 메모')), h('button', { type: 'button', class: 'ghost', onclick: () => bring() }, icon('import'), tr('가져오기')), h('button', { type: 'button', class: 'ghost', onclick: () => { location.hash = '#/trash'; } }, icon('trash'), tr('휴지통')));
}

// ---------- 메모 ----------
// hold: 잠근 메모를 닫아도 서버에서는 잠시 열어 둔다(지우는 동안)
function closeNote(send, hold) {
  const c = state.cur, job = putAway(c, send, hold); if (c && c.key) state.leaving = job;
  return job;
}
// 메모나 페이지의 화면을 걷는다. 메모의 연결(sync)은 그대로 둔다
function strip(c) {
  if (c.talk) c.talk.stop(); jump(null, null);
  if (c.sheet) c.sheet.close();   // 쓰던 속성을 먼저 넣는다
  if (c.pdf) c.pdf.close(); c.panel.close(); clearTimeout(c.nameT); const named = c.saveName && c.saveName();
  if (c.history) c.history.close(); if (c.comments) c.comments.close();
  c.editor.destroy(); if (c.base) c.base.destroy(); c.pdf = c.talk = c.history = c.comments = c.sheet = c.base = null; return named;
}
async function putAway(c, send, hold) {
  state.cur = null; state.shut = null;
  if (!c) return;
  if (c.lease) c.lease.stop(); if (c.sheet) c.sheet.view.flush();
  const json = c.json(); if (!c.key) bodies.keep(c.id, (state.notes.find((n) => n.id === c.id) || {}).updated_at, json);
  const named = strip(c); if (c.canEdit && c.sync.wrote && send !== false) tidy(c.sync.doc, json);
  await c.sync.close(send).catch(() => {});
  await named; if (c.key && !hold) { await rpc('relock', { p_note: c.id }).catch(() => {}); }   // 못 닫아도 3분 뒤에는 서버가 닫는다
}
// 잠근 메모를 닫고 잠긴 화면을 보인다. 못 올린 편집은 기기에 감춰 두었다가 다시 열 때 올린다
function shutNote(c) {
  if (c.stale) return;
  c.stale = true; if (state.cur !== c) return;
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  state.notes = state.notes.map((n) => (n.id === c.id ? { ...n, locked: true } : n)); bodies.drop(c.id); route();
}
async function showLock(id) {
  const turn = state.opening, n = state.notes.find((x) => x.id === id), name = n ? titleOf(n) : tr('잠근 메모');
  document.title = name + ' - Notepia'; blank();
  if (!locks.on) await locks.load().catch(() => {});
  if (turn !== state.opening) return;
  state.shut = id;
  blank(...lockView({ locks, id, title: name, before: () => Promise.race([state.leaving, new Promise((r) => setTimeout(r, 5000))]), done: async (key) => {
    if (turn !== state.opening) { rpc('relock', { p_note: id }).catch(() => {}); return; }
    if (!key) state.notes = state.notes.map((x) => (x.id === id ? { ...x, locked: false } : x));   // 그 사이 다른 기기에서 잠금을 없앴다
    const k = key && await sealKey(key); if (k) await off.lock(id, k);
    await route({ id, key: k });
  } }));
  if (matchMedia('(hover: hover)').matches) main.querySelector('.blank input').focus();
}
// 휴지통으로. 표시하면 함께 보던 사람은 나가고, 되살리면 다시 볼 수 있다. 아직 서버에 없는 메모는 휴지통이 없어서 바로 지운다
async function removeNote(c) {
  if (c.info.local) {
    if (!(await confirmBox(tr('메모 지우기'), tr('되돌릴 수 없어요.'), tr('지우기'))) || state.cur !== c) return;
    if (c.info.local) { const uid = state.user.id; c.saveName = null; await closeNote(false); await off.drop(c.id); dropChat(uid, c.id); await relist(); if (!state.cur) location.hash = ''; return; }
  }
  if (c.saveName) await c.saveName(); if (state.cur !== c) return;
  await closeNote(true, true); blank(h('p', { class: 'dim' }, tr('휴지통으로 옮기는 중…')));
  const here = () => idFromHash() === c.id && !state.cur;
  try {
    await rpc('trash', { p_note: c.id, p_on: true });
    if (here()) location.hash = ''; toast(tr('휴지통으로 옮겼어요.'), { label: tr('되돌리기'), run: () => trash.restore(c.id) });
  } catch (e) { say(e); if (here()) route(); }
  if (c.key) await rpc('relock', { p_note: c.id }).catch(() => {});
  refresh();
}
function trashMenu(c, btn) {
  const r = btn.getBoundingClientRect();
  popup({ x: rtl ? r.left : r.right, y: r.bottom, right: true, back: btn }, [{ label: c.info.local ? tr('지우기') : tr('휴지통으로 옮기기'), ico: 'trash', run: () => removeNote(c) }, { label: tr('휴지통 열기'), ico: 'list', run: () => { location.hash = '#/trash'; } }]);
}
// 완전히 지우기. 메모가 없어지면 파일을 지울 권한도 없어지므로 파일을 먼저 지운다
async function wipeNote(id) {
  const uid = state.user.id, o = off, c = state.cur && state.cur.id === id ? state.cur : null;
  if (c) { await closeNote(false, true); blank(h('p', { class: 'dim' }, tr('지우는 중…'))); }
  try { await removeFiles(id); await rpc('delete', { p_note: id }); } catch (e) { if (c && idFromHash() === id && !state.cur) route(); throw e; }
  await o.drop(id); dropChat(uid, id); bodies.drop(id); if (c && idFromHash() === id && !state.cur) location.hash = '#/trash';
}
// pass: 방금 연 잠근 메모 { id, key }
async function route(pass) {
  let id = idFromHash(); const turn = ++state.opening, page = connector.match(location.hash), bin = !!state.user && trash.match(location.hash), web = !!state.user && map.match(location.hash);
  root.classList.toggle('open', !id && !page && !bin && !web && !!state.user); connector.mark(page); mapBtn.setAttribute('aria-pressed', String(web));
  const row = rowFromHash(); if (state.cur && state.cur.id === id && !state.cur.stale) { if ((state.cur.page || null) !== row) turnPage(state.cur, row); return; }
  const left = closeNote();
  if (!id) { drawList(); if (page) connector.show(page, () => turn === state.opening); else if (bin) trash.show(); else if (web) { map.show(); left.then(() => turn === state.opening && refresh()); } else home(); return; }
  if (pass instanceof Event || (pass && pass.id !== id)) pass = null;
  if (!pass && state.notes.some((n) => n.id === id && n.locked)) { drawList(); showLock(id); return; }
  const o = off, key = pass && pass.key; let kept = o && await o.open(id), sync;
  if (kept && kept.info.role === 'view' && kept.ups.length) { await o.settle(kept.id); o.drain(); kept = null; }
  if (turn !== state.opening) return;
  if (kept && kept.id !== id) { if (state.jump === id) state.jump = kept.id; id = kept.id; history.replaceState(null, '', hashOf(id, row)); }
  if (!kept) main.replaceChildren(h('div', { class: 'blank' }, h('p', { class: 'dim' }, tr('여는 중…'))));
  try {
    const info = kept ? kept.info : await rpc('info', { p_note: id });
    if (!kept && o) { const t = await o.title(id); if (t != null) info.title = t; }   // 아직 못 올린 제목
    if (turn !== state.opening) return;
    const canEdit = !!state.user && info.role !== 'view' && !info.trashed;
    const ups = key ? await o.hidden(id) : null;
    if (turn !== state.opening) return;
    const c = { id, info, canEdit, key, page: row, name: info.title };
    c.has = (x) => !!homeOf(c.sync.doc, x);
    // 본문까지 붙인 메모 전체. doc 은 지금 편집기의 글 대신 쓸 것(이전 버전에 남길 고치기 전의 글)
    c.json = (doc = c.editor.state.doc) => { const pages = pagesOf(c.sync.doc), own = doc.toJSON(); if (c.page) pages.set(c.page, own); return withPages(c.page ? yDocToProsemirrorJSON(c.sync.doc, 'default') : own, pages); };
    sync = c.sync = new NoteSync({ id, canEdit, rpc, kept, ups, local: info.local, store: o && { key: () => o.key(c.id), put: (...a) => o.put(...a), save: (...a) => o.save(c.info, ...a) },
      channel: (n) => sb.channel('notepia:' + n, { config: { private: true, broadcast: { self: false } } }),
      on: { status: (s) => c.status && c.status(s), meta: () => reload(c), comments: () => c.comments && c.comments.load(), denied: () => denied(c), locked: () => (c.sync && state.cur === c ? shutNote(c) : null),
        error: (e) => { say(e); if (c.editor) c.editor.setEditable(false); } } });
    await sync.open();
    if (turn !== state.opening) { sync.close(); return; }
    show(c); state.cur = c; state.fresh = null; map.here = id; recorder.flush(); if (key) { c.lease = new Lease({ rpc, id, shut: () => shutNote(c) }); o.drain(); } drawList(); if (state.jump === id) jump(c.editor, matcher(state.q), textOf); state.jump = null;
    if (kept && !info.local) reload(c, true);
    if (state.user && main.querySelector('.note-link')) refresh();   // 그 사이 바뀐 제목
  } catch (e) {
    if (sync) sync.close();
    if (turn !== state.opening) return;
    drawList();
    if (e.code === 'notepia_locked') showLock(id);
    else if (e.code === 'notepia_not_found' && !state.user) blank(h('h1', {}, tr('로그인이 필요한 메모예요')), loginForm());
    else { if (!e.code) console.error(e); blank(h('p', {}, e.code ? e.message : tr('메모를 열지 못했어요.')), h('button', { type: 'button', onclick: () => route() }, tr('다시 열기'))); }
  }
}
// 같은 메모 안에서 데이터베이스의 줄(페이지)로 가거나 메모로 돌아온다
function turnPage(c, row) {
  const was = c.page, top = main.querySelector('.scroll'); c.spots = c.spots || new Map(); if (top) c.spots.set(was || '', top.scrollTop);
  strip(c); c.page = row; c.leaving = false; show(c); const now = main.querySelector('.scroll'); if (now) now.scrollTop = c.page ? 0 : c.spots.get('') || 0;
  recorder.flush(); drawList(); if (state.jump === c.id) jump(c.editor, matcher(state.q), textOf); state.jump = null;
  if (c.remark) { const id = c.remark; c.remark = null; c.comments && c.comments.load().then(() => state.cur === c && c.comments && c.comments.go(id)); }
}
// 볼 수 없거나 고칠 수 없게 된 메모. 못 올린 편집은 내 새 메모로 남긴다
async function denied(c) {
  if (c.stale) return;
  c.stale = true; if (state.cur !== c) { if (off) off.drain(); return; }
  const o = off; closeNote(false); if (c.key ? (o && await o.drop(c.id), true) : !(o && await o.settle(c.id))) toast(tr('이 메모의 권한이 바뀌었어요.'));
  refresh(); if (!state.cur && idFromHash() === c.id) route();
}
// 제목, 공개, 권한이 바뀌었다는 신호. 기기에 둔 것으로 열었을 때도 한 번 확인한다(first)
async function reload(c, first) {
  try {
    const info = await rpc('info', { p_note: c.id });
    if (state.cur !== c) return;
    if (off) { off.learn(info); const t = await off.title(c.id); if (t != null) info.title = t; if (state.cur !== c) return; }
    const may = !!state.user && info.role !== 'view', able = may && !info.trashed;   // 휴지통에 있어도 주인이 쓰던 글은 올라간다
    if (!may && c.canEdit && c.sync.dirty) { denied(c); return; }
    if (able !== c.canEdit) { c.stale = true; toast(info.trashed ? tr('휴지통으로 옮긴 메모예요.') : able ? tr('이제 편집할 수 있어요.') : tr('이제 읽기만 할 수 있어요.')); route(); refresh(); return; }
    c.info = info; c.drawInfo(); if (c.comments && !first) c.comments.load(); if (first && c.history && !c.history.began) c.history.at = info.updated_at; if (!first) refresh();
  } catch (e) { if (state.cur !== c) return; if (e.code === 'notepia_not_found') denied(c); else if (e.code === 'notepia_locked') shutNote(c); }
}
// 제목은 쓰는 대로 기기에 적고, 잠깐 멈추면 올린다
function sendName(c) { return off.sendTitle(c.id).then((t) => { if (t != null) c.info.title = c.name = t; else relist(); }, (e) => { if (e.code === 'net' && off && off.solid) relist(); else say(e); }); }

const STATUS = { saved: tr('저장됨'), saving: tr('저장 중…') };
function show(c) {
  const { info, canEdit } = c;
  const home = c.page && homeOf(c.sync.doc, c.page); if (c.page && !home) { c.page = null; history.replaceState(null, '', hashOf(c.id)); }   // 지운 줄의 주소
  const row = c.page, up = row && rowOfField(home);   // up: 페이지 속 데이터베이스의 줄이면 그 페이지로 돌아간다
  const title = h('input', { class: 'title', value: row ? '' : info.title, maxlength: row ? '500' : '200', placeholder: tr('제목 없음'), 'aria-label': tr('제목'), readOnly: !canEdit });
  c.saveName = null;
  const named = () => { document.title = (row ? (title.value || tr('제목 없음')) + ' - ' + (c.name || tr('제목 없음')) : title.value || tr('제목 없음')) + ' - Notepia'; };
  title.addEventListener('input', () => {
    if (row) { named(); c.sheet.rename(title.value); return; }
    c.name = title.value;
    clearTimeout(c.nameT); const v = title.value; named();
    off.rename(c.id, v, c.info.title); c.saveName = () => { c.saveName = null; return sendName(c); };
    c.nameT = setTimeout(() => c.saveName && c.saveName(), 500);
  });
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); c.editor.commands.focus('start'); } });
  const status = h('span', { class: 'status dim', role: 'status' });
  c.status = (s) => {
    const out = s === 'offline'; status.classList.toggle('off', out);
    status.replaceChildren(out ? tr('연결 끊김') : canEdit ? STATUS[s] : '', out && canEdit ? h('span', { class: 'wide-only' }, off && off.solid ? ', ' + tr('기기에 저장됨') : ', ' + tr('다시 시도 중')) : '');
  };
  c.status(c.sync.state);
  const people = h('div', { class: 'people', 'aria-label': tr('함께 보는 사람') }), tag = h('span', { class: 'tag' });
  const remarks = state.user && !info.trashed && h('button', { type: 'button', class: 'ghost cm-btn', title: tr('댓글'), hidden: true });
  const share = info.role === 'owner' && !info.trashed && h('button', { type: 'button', class: 'ghost', onclick: () => shareBox(c) }, icon('share'), h('span', { class: 'wide-only' }, tr('공유')));
  const listed = state.notes.some((n) => n.id === c.id), lock = state.user && locks.on && listed && !info.trashed && h('button', { type: 'button', class: 'ghost lock-btn', 'aria-label': tr('메모 잠금'), title: tr('메모 잠금'), onclick: () => lockMenu(c, lock) }, icon('lock'));
  c.drawInfo = () => {
    if (lock) { lock.hidden = !!c.info.local; lock.setAttribute('aria-pressed', String(!!c.key)); }
    if (!c.saveName) c.name = c.info.title;
    if (document.activeElement !== title && (row || !c.saveName)) title.value = row ? c.sheet.name : c.info.title;
    if (crumb) crumb.lastChild.textContent = (c.sheet.base || (!up && c.name) || tr('돌아가기'));
    named(); if (share) share.hidden = !!c.info.local;   // 아직 서버에 없는 메모는 공유할 수 없다
   
    tag.textContent = info.trashed ? tr('휴지통') : canEdit ? (c.info.is_public ? tr('공개') : '') : tr('열람 전용'); tag.hidden = !tag.textContent;
  };
  const crumb = row && h('button', { type: 'button', class: 'ghost crumb', onclick: () => { location.hash = hashOf(c.id, up); } }, icon('back'), h('span', {}));
  const drawPeople = () => people.replaceChildren(...[...c.sync.awareness.getStates()].filter(([, s], i, all) => s.user && s.user.uid !== (state.user && state.user.id) && all.findIndex(([, o]) => o.user && o.user.uid === s.user.uid) === i).slice(0, 5).map(([, s]) => h('span', { title: String(s.user.name).slice(0, 30), style: 'background:' + (/^#[0-9a-f]{6}$/i.test(s.user.color) ? s.user.color : '#777') }, [...String(s.user.name)][0] || '?')));
  c.sync.awareness.on('change', drawPeople);

  const talk = h('span', { class: 'talk' }), body = h('div', { class: 'page' }), props = row ? h('div', { class: 'page-props' }) : '', bubble = h('div', { class: 'menu bubble' }), tools = h('div', { class: 'tools', role: 'toolbar', 'aria-label': tr('편집 도구') });
  const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { addFiles([...picker.files]); picker.value = ''; } });
  const act = (what) => (what === 'math' ? mathBox() : what === 'history' ? c.history.open() : what === 'graph' ? drawBox() : what === 'draw' ? startDrawing(c.editor) : what === 'clip' ? clipBox(clip) : what === 'record' ? recorder.toggle(c) : picker.click());
  async function addFiles(files, pos) {
    if (c.info.local || !navigator.onLine) { toast(tr('사진과 파일은 인터넷에 연결된 뒤에 올릴 수 있어요.')); return; }
    const fresh = [];
    for (const f of files) {
      if (f.size > FILE_MAX) { toast(tr('{0}: 파일은 하나에 10MB까지 올릴 수 있어요.', f.name)); continue; }
      toast(tr('{0} 올리는 중…', f.name));
      const mark = pos == null ? null : pos;
      try {
        const path = await upload(c.id, f);
        if (state.cur !== c || c.editor.isDestroyed || c.page !== row) break;
        const photo = /^image\/(png|jpeg|webp|gif)$/.test(f.type);
        const node = photo ? { type: 'photo', attrs: { path, name: f.name.slice(0, 200) } } : { type: 'attachment', attrs: { path, name: f.name.slice(0, 200), bytes: f.size } };
        const at = Math.min(mark == null ? c.editor.state.selection.to : mark, c.editor.state.doc.content.size), $p = c.editor.state.doc.resolve(at);
        const empty = $p.depth === 1 && $p.parent.type.name === 'paragraph' && !$p.parent.content.size;   // 빈 줄이면 그 자리에 넣는다
        c.editor.chain().insertContentAt(empty ? { from: $p.before(1), to: $p.after(1) } : $p.depth ? $p.after(1) : at, [node, { type: 'paragraph' }]).run();
        toast(tr('{0} 올렸어요.', f.name)); fresh.push({ path, name: f.name, photo, blob: f });
      } catch (e) { say(e); }
    }
    if (fresh.length && !state.notes.some((n) => n.id === c.id && n.locked)) texts.added(fresh);   // 찾기에 쓸 글자를 바로 읽어 둔다
  }
  // 그래프 넣기와 고치기. from: 수식 창에서 넘어온 글
  function drawBox(node, pos, from) {
    const at = node && anchor(c.editor, pos, pos + node.nodeSize);
    graphBox({ start: from, node, at, remove: node && node.attrs.graph && (() => { const r = at.range(); if (r) c.editor.commands.deleteRange(r); }),
      put: (json, range) => {
        if (node && node.type.name === 'inlineMath') { const $p = c.editor.state.doc.resolve(range.from); range = $p.after($p.depth); }   // 문장 속 수식은 그대로 두고 그 아래에
        c.editor.chain().focus().insertContentAt(range == null ? c.editor.state.selection : range, json).run();
      } });
  }
  function mathBox(node, pos) {
    if (!c.editor.isEditable) return;
    if (node && node.attrs.graph) { drawBox(node, pos); return; }
    const old = node ? node.attrs.latex : '', a = node && anchor(c.editor, pos, pos + node.nodeSize);
    const area = h('textarea', { rows: '3', placeholder: tr('예: \\frac{a}{b} = \\sqrt{x^2 + 1}'), 'aria-label': tr('LaTeX 수식'), oninput: draw }); area.value = old;
    const view = h('div', { class: 'math-view' });
    const block = h('input', { type: 'checkbox', checked: node ? node.type.name === 'blockMath' : true });
    const toGraph = h('button', { type: 'button', onclick: () => { d.close(); drawBox(node, pos, area.value); } }, icon('graph'), tr('그래프 그리기'));
    function draw() { toGraph.hidden = !canDraw(area.value); katex.render(area.value || '\\text{ }', view, { throwOnError: false, displayMode: true, maxSize: 20, maxExpand: 200 }); }
    const d = dialog(tr('수식'), area, view, h('label', { class: 'check' }, block, tr('한 줄에 크게 보이기')), h('div', { class: 'row end' }, toGraph,
      node && h('button', { type: 'button', onclick: () => { const r = a.range(); if (r) c.editor.commands.deleteRange(r); d.close(); } }, tr('지우기')),
      h('button', { type: 'button', class: 'primary', onclick: () => {
        const latex = area.value.trim(); if (!latex) return;
        const range = a ? a.range() : null, json = { type: block.checked ? 'blockMath' : 'inlineMath', attrs: { latex } };
        d.close();
        if (node && !range) { toast(tr('그 수식을 다른 사람이 지웠어요.')); return; }
        c.editor.chain().focus().insertContentAt(range || c.editor.state.selection, json).run();
      } }, node ? tr('바꾸기') : tr('넣기'))));
    draw(); area.focus();
  }

  main.replaceChildren(
    h('header', { class: 'top' + (row ? ' paged' : '') }, crumb || menuBtn(), title, tag, status, people, talk,
      h('button', { type: 'button', class: 'ghost ai-btn', 'aria-label': 'AI', onclick: () => c.panel.toggle() }, icon('ai')),
      h('button', { type: 'button', class: 'ghost', 'aria-label': tr('내보내기'), title: tr('내보내기'), onclick: () => exportBox({ editor: c.editor, title: title.value, ...extras() }) }, icon('export')),
      remarks, lock, share,
      row && canEdit && h('button', { type: 'button', class: 'ghost', 'aria-label': tr('페이지 지우기'), title: tr('지우기'), onclick: dropRow }, icon('trash')),
      !row && info.role === 'owner' && !info.trashed && h('button', { type: 'button', class: 'ghost', 'aria-label': tr('메모 지우기, 휴지통'), title: tr('지우기'), 'aria-haspopup': 'menu', onclick: (e) => trashMenu(c, e.currentTarget) }, icon('trash')),
      !row && state.user && ['view', 'edit'].includes(info.role) && state.notes.some((n) => n.id === c.id) && h('button', { type: 'button', class: 'ghost', onclick: async () => { if (await confirmBox(tr('메모에서 나가기'), tr('다시 보려면 초대받아야 해요.'), tr('나가기'))) rpc('remove', { p_note: c.id, p_user: state.user.id }).then(() => { location.hash = ''; refresh(); }, say); } }, tr('나가기'))),
    ...(info.trashed ? [h('div', { class: 'notice' }, h('button', { type: 'button', onclick: async () => { if (await trash.restore(c.id) && state.cur === c) { c.stale = true; route(); } } }, tr('되살리기')), h('button', { type: 'button', onclick: () => trash.erase(c.id) }, tr('완전히 지우기')))] : []),
    ...(canEdit ? [tools, picker] : []),
    h('div', { class: 'scroll' }, props, body), bubble);

  // 이 줄을 지우고 데이터베이스로 돌아간다. 본문은 남아 있어서 되돌리면 그대로 나온다
  function dropRow() {
    c.leaving = true; const back = c.sheet.remove(), from = up; if (state.cur === c && c.page === row) location.hash = hashOf(c.id, from);
    toast(tr('페이지를 지웠어요.'), { label: tr('되돌리기'), run: () => { if (state.cur !== c || c.page !== from || !back(c.editor)) toast(tr('되돌리지 못했어요.')); } });
  }
  // 내보낼 때 함께 넣을 것: 페이지면 속성 표, 메모면 줄마다의 본문
  const text = (t) => ({ type: 'paragraph', ...(t && { content: [{ type: 'text', text: t }] }) }), extras = () => {
    const list = row ? c.sheet.values() : [];
    if (row) return list.length ? { before: [{ type: 'table', content: list.map(([k, v]) => ({ type: 'tableRow', content: [{ type: 'tableHeader', content: [text(k)] }, { type: 'tableCell', content: v.split('\n').map(text) }] })) }] } : {};
    return { after: rowsIn(c.json()).filter((r) => r.page).flatMap((r) => [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: nameOf(r) || tr('제목 없음') }] }, ...r.page.content]) };
  };
  const lead = () => { const list = c.sheet ? c.sheet.values() : []; return row ? '(This is the page of one row in the database "' + (c.sheet.base || c.name) + '". Its properties, which cannot be changed from here: ' + (list.map(([k, v]) => k + ': ' + v.replace(/\s+/g, ' ')).join('; ') || 'none') + ')\n\n' : ''; };
  const setTitle = (t) => { title.value = t; title.dispatchEvent(new Event('input')); };
  const clip = { title: () => title.value, setTitle, make: async (page) => { const id = await makeNote({ editor: c.editor, rpc, ...page }); if (page.cut) toast(tr('길어서 앞부분만 담았어요.')); await refresh(); if (state.cur === c) location.hash = '#/n/' + id; } };
  c.editor = makeEditor({ element: body, sync: c.sync, field: fieldOf(row), onRow: (id, isNew) => { c.newRow = isNew && id; location.hash = hashOf(c.id, id); }, user: { name: state.name, uid: state.user && state.user.id }, canEdit, bubble, onAct: act, onFiles: addFiles, onMath: mathBox, onPdf: (file) => { if (c.pdf) c.pdf.close(); c.pdf = new PdfView({ file, sync: c.sync, canEdit, onClose: () => { c.pdf = null; } }); }, clip: state.user && canEdit && clip, onScan: (attrs, after) => c.panel.scan(attrs, after) });
  clip.editor = c.editor;
  if (row) {
    c.base = quiet(c.editor, c.sync.doc, home, canEdit);
    c.sheet = new RowPage({ editor: c.base, row, onChange: () => { if (c.drawInfo) c.drawInfo(); }, onGone: () => { const gone = c.sheet; setTimeout(() => { if (state.cur === c && c.sheet === gone && c.page === row && !c.leaving) { toast(tr('지워진 페이지예요.')); location.hash = hashOf(c.id, up); } }, 0); } });
    props.append(c.sheet.dom); c.sheet.ready(); title.readOnly = c.sheet.fixed; title.value = c.sheet.name;
  }
  if (canHear(state.user) && !info.trashed) { c.talk = new Presenter({ editor: c.editor, title, scroll: () => body.parentElement, user: () => state.user, alive: () => c.lease && c.lease.touch() }); talk.append(c.talk.button); }
  c.panel = new AiPanel({ json: () => (row ? c.editor.getJSON() : c.json()), lead, editor: c.editor, host: main, uid: state.user && state.user.id, note: c.id, local: info.local, rpc: read, login: loginBox, title: () => title.value, setTitle, who: state.name, onNote: refresh, secret: !!c.key });
  c.panel.auto();
  bubble.append(h('button', { type: 'button', class: 'strong', ...tap(() => { const { from, to } = c.editor.state.selection; if (c.panel.open({ from, to })) c.editor.commands.setTextSelection(to); }) }, icon('ai'), tr('물어보기')));   // 눌러도 고른 글이 풀리지 않는다
  if (remarks) {
    const offer = h('button', { type: 'button', ...tap(() => c.comments.start()) }, icon('comment'), tr('댓글')); bubble.append(offer);
    c.comments = new Comments({ editor: c.editor, rpc, say, note: () => (c.info.local ? null : c.id), role: () => c.info.role, when, button: remarks, offer, field: fieldOf(row), away: (field, id) => { const to = rowOfField(field); if (field !== 'default' && !c.has(to)) return false; c.remark = id; location.hash = hashOf(c.id, to); return true; } }); c.comments.load();
  }
  if (canEdit) c.history = new History({ id: c.id, editor: c.editor, sync: c.sync, rpc: (name, args) => (c.info.local ? Promise.reject(new ApiError('net', tr('아직 저장되지 않은 메모예요.'))) : rpc(name, { ...args, p_note: c.id })), at: c.sync.wrote ? null : info.updated_at, title: () => c.name, setTitle: row ? () => {} : setTitle, pack: c.json,
    // 페이지에서는 그 페이지만 보여 주고 되돌린다. 메모에서는 줄의 본문도 함께 되돌린다
    unpack: (got) => { const rows = rowsIn(got.doc), pages = new Map(rows.filter((r) => r.page).map((r) => [r.row.attrs.id, r.page])), mine = row && rows.find((r) => r.row.attrs.id === row); return row ? { title: mine ? nameOf(mine) : title.value, doc: (mine && mine.page) || { type: 'doc', content: [{ type: 'paragraph' }] }, pages } : { ...got, pages }; },
    done: (got) => { if (row) return; const now = pagesOf(c.sync.doc); got.pages.forEach((p, id) => { if (JSON.stringify(now.get(id)) !== JSON.stringify(p)) putPage(c.editor.schema, c.sync.doc, id, p); }); } });
  if (canEdit) drawTools(c.editor, tools, act);
  c.drawInfo(); drawPeople();
  const made = c.newRow; c.newRow = null; if (row) { if (made === row && !title.readOnly) title.focus(); } else if (canEdit && !info.title && !c.editor.getText().trim()) title.focus(); else if (canEdit && state.fresh === c.id) c.editor.commands.focus('start');   // 제목이 이미 있는 새 메모는 바로 본문부터
}

function drawTools(ed, box, act) {
  const btn = (label, ico, on, active) => { const b = h('button', { type: 'button', title: label, 'aria-label': label, onmousedown: (e) => e.preventDefault(), onclick: on }, ico); b.active = active; return b; };
  const run = (f) => () => f(ed.chain().focus()).run(), byId = (id) => BLOCKS.find((b) => b.id === id).run;
  const head = h('select', { 'aria-label': tr('글 종류'), onchange: () => { byId(head.value)(ed.chain().focus()).run(); } }, ['p', 'h1', 'h2', 'h3'].map((id) => h('option', { value: id }, BLOCKS.find((b) => b.id === id).label)));
  const all = [
    btn(tr('굵게'), h('b', {}, 'B'), run((c) => c.toggleBold()), () => ed.isActive('bold')), btn(tr('기울임'), h('i', {}, 'I'), run((c) => c.toggleItalic()), () => ed.isActive('italic')),
    btn(tr('밑줄'), h('u', {}, 'U'), run((c) => c.toggleUnderline()), () => ed.isActive('underline')), btn(tr('취소선'), h('s', {}, 'S'), run((c) => c.toggleStrike()), () => ed.isActive('strike')),
    btn(tr('글머리 목록'), icon('list'), run(byId('ul')), () => ed.isActive('bulletList')), btn(tr('번호 목록'), icon('num'), run(byId('ol')), () => ed.isActive('orderedList')), btn(tr('할 일 목록'), icon('todo'), run(byId('todo')), () => ed.isActive('taskList')),
    btn(tr('인용'), icon('quote'), run(byId('quote')), () => ed.isActive('blockquote')), btn(tr('코드'), icon('code'), run(byId('code')), () => ed.isActive('codeBlock')),
    btn(tr('표'), icon('table'), run(byId('table')), () => ed.isActive('table')), btn(tr('데이터베이스'), icon('database'), run(byId('database')), () => ed.isActive('database')), btn('HTML', icon('html'), run(byId('html')), () => ed.isActive('codeBlock', { language: 'html' })), btn(tr('수식'), icon('math'), () => act('math')), btn(tr('그래프'), icon('graph'), () => act('graph')), btn(tr('손글씨'), icon('pen'), () => act('draw')), btn(tr('사진·파일 올리기'), icon('image'), () => act('file')), ...(canRecord ? [btn(tr('녹음'), icon('mic'), () => act('record'), () => !!recorder.on)] : []),
    btn(tr('되돌리기'), icon('undo'), run((c) => c.undo())), btn(tr('다시 하기'), icon('redo'), run((c) => c.redo())),
    btn(tr('이전 버전'), icon('history'), () => act('history'))];
  const cell = (t, f) => h('button', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: run(f) }, t);
  const fill = cell(tr('아래로 채우기'), (c) => c.command(fillDown()));
  const table = h('div', { class: 'table-tools', hidden: true }, cell(tr('합계'), byId('sum')), cell(tr('평균'), byId('avg')), cell(tr('계산'), byId('calc')), fill, cell(tr('행 추가'), (c) => c.addRowAfter()), cell(tr('열 추가'), (c) => c.addColumnAfter()), cell(tr('행 지우기'), (c) => c.deleteRow()), cell(tr('열 지우기'), (c) => c.deleteColumn()), cell(tr('칸 합치기·나누기'), (c) => c.mergeOrSplit()), cell(tr('제목 행'), (c) => c.toggleHeaderRow()), cell(tr('데이터베이스로 바꾸기'), (c) => c.tableToDatabase()), cell(tr('표 지우기'), (c) => c.deleteTable()));
  box.append(head, ...all, table);
  const draw = () => {
    all.forEach((b) => { if (b.active) b.setAttribute('aria-pressed', String(b.active())); });
    head.value = [1, 2, 3].map((l) => ed.isActive('heading', { level: l }) && 'h' + l).find(Boolean) || 'p'; table.hidden = !ed.isActive('table'); fill.hidden = table.hidden || !ed.can().command(fillDown());
  };
  recorder.onDraw = draw; ed.on('transaction', draw); draw();
}

// ---------- 잠금 ----------
async function lockNote(c) {
  const key = await rpc('lock', { p_note: c.id }); if (state.cur !== c) return;
  await c.panel.hide(true); c.key = await sealKey(key); await off.lock(c.id, c.key); bodies.drop(c.id); forget();   // 전에 읽어 둔 글도 버린다
  if (state.cur !== c) { rpc('relock', { p_note: c.id }).catch(() => {}); return; }
  c.lease = new Lease({ rpc, id: c.id, shut: () => shutNote(c) }); c.drawInfo(); refresh(); toast(tr('잠갔어요. 메모를 나가면 닫혀요.'));
}
async function lockMenu(c, btn) {
  if (!c.key) {
    if (c.info.is_public) { toast(tr('공개 메모는 잠글 수 없어요. 공유에서 공개를 먼저 꺼 주세요.')); return; }
    btn.disabled = true;
    try { if (locks.set) await lockNote(c); else passwordBox(locks, { done: async (password, dlg) => { await locks.load(); await lockNote(c); await fingerBox(locks, { uid: state.user.id, name: state.name, password, dlg }); } }); } catch (e) { say(e); } finally { btn.disabled = false; }
    return;
  }
  const can = locks.finger || await canFinger(), r = btn.getBoundingClientRect();
  popup({ x: rtl ? r.left : r.right, y: r.bottom, right: true, back: btn }, [
    { label: tr('지금 닫기'), ico: 'lock', run: () => shutNote(c) },
    can && { label: tr('지문·얼굴로 열기'), ico: 'finger', on: !!locks.finger, run: () => (locks.finger ? dropFinger(locks).then(() => toast(tr('지문·얼굴로 열기를 껐어요.')), say) : fingerBox(locks, { uid: state.user.id, name: state.name })) },
    { label: tr('비밀번호 바꾸기'), ico: 'pen', run: () => passwordBox(locks, { old: true, done: (_, d) => { d.close(); toast(tr('비밀번호를 바꿨어요.')); } }) }, null,
    { label: tr('잠금 없애기'), ico: 'close', run: async () => {
      try { await rpc('lock_off', { p_note: c.id }); c.key = null; c.lease.stop(); c.lease = null; await off.lock(c.id, null); await c.panel.hide(false); c.sync.saveSoon(); c.drawInfo(); refresh(); toast(tr('잠금을 없앴어요.')); } catch (e) { say(e); }
    } }].filter((x) => x !== false));
}

// ---------- 공유 ----------
function shareBox(c) {
  const link = webBase + hashOf(c.id, c.page);
  const list = h('ul', { class: 'members' }), who = h('input', { placeholder: tr('Frenchfries777 아이디 또는 구글 이메일'), 'aria-label': tr('초대할 사람'), autocapitalize: 'none' });
  let role = c.info.default_role;
  const slot = h('span', {}), err = h('p', { class: 'error', role: 'alert' });
  const drawRole = () => { role = c.info.default_role; slot.replaceChildren(roleSelect(role, (v) => { role = v; }, tr('초대할 권한'))); };
  const load = async () => {
    try {
      const r = await rpc('share_info', { p_note: c.id });
      list.replaceChildren(...r.members.map((m) => h('li', {}, h('span', { class: 'name' }, m.name), roleSelect(m.role, (v) => rpc('set_role', { p_note: c.id, p_user: m.id, p_role: v }).catch((e) => { say(e); load(); }), tr('{0} 권한', m.name)),
        h('button', { type: 'button', class: 'ghost', onclick: () => rpc('remove', { p_note: c.id, p_user: m.id }).then(load, say) }, tr('내보내기|사람')))),
      ...r.invites.map((i) => h('li', {}, h('span', { class: 'name' }, i.email, h('small', { class: 'dim' }, ' ' + tr('초대함') + ' · ' + Object.fromEntries(ROLES)[i.role])), h('button', { type: 'button', class: 'ghost', onclick: () => rpc('uninvite', { p_note: c.id, p_email: i.email }).then(load, say) }, tr('취소')))));
    } catch (e) { err.textContent = e.message; }
  };
  const pub = h('input', { type: 'checkbox', checked: c.info.is_public, onchange: save }), pubText = h('span', {});
  const def = roleSelect(c.info.default_role, save, tr('기본 권한'));
  const drawPub = () => { pubText.textContent = def.value === 'edit' ? tr('링크가 있으면 누구나 편집') : tr('링크가 있으면 누구나 열람'); };
  async function save() {
    drawPub();
    try { await rpc('settings', { p_note: c.id, p_public: pub.checked, p_default: def.value }); c.info.is_public = pub.checked; c.info.default_role = def.value; c.drawInfo(); drawRole(); } catch (e) { say(e); pub.checked = c.info.is_public; def.value = c.info.default_role; drawPub(); }
  }
  dialog(tr('공유'), h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; if (!who.value.trim()) return;
    try { const r = await rpc('invite', { p_note: c.id, p_who: who.value, p_role: role }); toast(r === 'added' ? tr('초대했어요.') : tr('초대했어요. 링크를 보내 주세요.')); who.value = ''; load(); refresh(); } catch (x) { err.textContent = x.message; }
  } }, who, slot, h('button', { class: 'primary' }, tr('초대'))), err, list,
  h('div', { class: 'settings' }, h('label', { class: 'check' }, pub, pubText), h('label', { class: 'check' }, tr('기본 권한') + ' ', def)),
  h('div', { class: 'row' }, h('input', { readOnly: true, value: link, 'aria-label': tr('메모 링크'), onfocus: (e) => e.target.select() }), h('button', { type: 'button', onclick: () => navigator.clipboard.writeText(link).then(() => toast(tr('링크를 복사했어요.')), () => toast(tr('복사하지 못했어요. 링크를 직접 골라 복사해 주세요.'))) }, tr('링크 복사'))));
  drawRole(); drawPub(); load();
}

// ---------- 시작 ----------
async function onSession(session) {
  const user = (session && session.user) || storedUser();
  if ((user && user.id) === (state.user && state.user.id)) return;
  const old = off, stay = () => state.user === user; state.user = user; state.opening++; off = null; state.notes = []; state.name = '';
  recorder.reset(); await closeNote(false); if (old) await old.leave().catch(() => {}); forget(); forgetNames(); locks.reset(); shelf.reset(); map.reset(); bodies.clear(); texts.clear(); state.q = search.value = '';
  if (!stay()) return;
  let list = null, k = null;
  if (user) {
    const o = off = new Offline({ uid: user.id, rpc, on: { cur: () => state.cur && state.cur.id, moved, synced: refresh, error: say, copied: () => toast(tr('편집 권한이 없어져서, 쓴 내용을 새 메모에 남겼어요.')) } });
    k = await o.start(); if (!stay()) { o.stop(); return; }
    list = k.list; state.name = k.name || '';
    const ask = profile(user).then((name) => { if (!stay()) return; o.setName(name); state.name = name; drawAccount(); }, () => { state.name = state.name || tr('이름 없음'); }); if (!k.name) await ask;
    if (!stay()) return;
  }
  drawAccount(); connector.session(); if (list) { state.notes = list; setNotes(list); if (k.shelf) shelf.take(k.shelf); drawList(); refresh(); } else await refresh();
  if (stay()) { state.opening++; route().then(() => recorder.recover()).catch(console.error); }
}
// 기기에서 만든 메모가 서버의 번호를 받으면, 열어 둔 채로 번호만 바꾼다
function moved(from, id) {
  const c = state.cur; if (!c || c.id !== from) return;
  c.id = map.here = id; c.info = { ...c.info, id, local: false }; c.sync.move(id); c.panel.move(id); if (c.history) c.history.id = id; c.drawInfo(); if (c.comments) c.comments.load();
  if (idFromHash() === from) history.replaceState(null, '', hashOf(id, c.page));
  setTimeout(() => recorder.flush(), 500);
}
window.addEventListener('hashchange', route);
// 끊긴 동안에는 기기에 다 적혀 있으므로 그냥 닫아도 된다
const resting = (c) => off && off.solid && c.sync.safe && (c.sync.state === 'offline' || !navigator.onLine);
window.addEventListener('beforeunload', (e) => { if (recorder.on) e.preventDefault(); const c = state.cur; if (c && (c.sync.dirty || c.saveName)) { c.sync.flush(); if (c.saveName) c.saveName(); if (!resting(c)) e.preventDefault(); } });
beforeClose(() => { if (recorder.on) return recorder.stop(true).then(() => state.cur && state.cur.sync.flush()); const c = state.cur; if (!c || !(c.sync.dirty || c.saveName) || resting(c)) return null; if (c.saveName) c.saveName(); return c.sync.sending ? c.sync.sending.then(() => c.sync.flush()) : c.sync.flush(); }).catch(console.error);
onLoginCode(async (code) => { const { error } = await finishLogin(code); if (error) toast(tr('Google 로그인을 마치지 못했어요. 다시 해 주세요.')); else if (loginDlg) loginDlg.close(); }).catch(console.error);
const idle = () => { const c = state.cur; return !(c && c.talk && c.talk.on) && !recorder.on && !recorder.opening && !recorder.job && !document.querySelector('dialog[open], .db-pop, .pdf') && !state.shut && !(c && (c.key || (c.comments && c.comments.drafts.size) || c.sync.dirty || c.sync.sending || c.saveName || c.panel.busy())); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') freshen(idle); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.user) { refresh(); if (state.cur && state.cur.panel) state.cur.panel.pull(); if (state.cur && state.cur.comments) state.cur.comments.load(); } });
window.addEventListener('online', () => { if (state.user) refresh(); freshen(idle); });
setTimeout(() => freshen(idle), 8000);   // 연결이 느려 지난 버전으로 열렸으면 새 버전으로
drawAccount(); drawList();
if (storedUser() && !/[?&]code=/.test(location.search)) onSession(null);   // 기기에 있는 것부터 바로 보여 준다
sb.auth.getSession().then(({ data }) => {
  const back = sessionStorage.getItem('notepia.back');
  if (data.session && back) { sessionStorage.removeItem('notepia.back'); if (/^#\/(n\/|apps|connect|trash|map)/.test(back) && !idFromHash()) history.replaceState(null, '', location.pathname + back); }
  if (data.session) return onSession(data.session);
  if (!state.user) route();
}).finally(() => sb.auth.onAuthStateChange((_, s) => setTimeout(() => onSession(s), 0)));   // 안에서 바로 Supabase 를 부르면 멈출 수 있어 한 박자 뒤에
