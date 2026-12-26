import 'katex/dist/katex.min.css';
import './app.css';
import katex from 'katex';
import { sb, rpc, loginFF, loginGoogle, finishLogin, logout, profile, upload, removeFiles, FILE_MAX } from './api.js';
import { NoteSync } from './sync.js';
import { makeEditor, BLOCKS, anchor } from './editor.js';
import { h, icon, toast, dialog, confirmBox } from './dom.js';
import { AiPanel } from './panel.js';
import { webBase, onLoginCode, beforeClose } from './shell.js';

const root = document.getElementById('app');
const state = { user: null, name: '', notes: [], q: '', trash: false, cur: null, opening: 0 };
const titleOf = (n) => n.title || '제목 없음';
const say = (e) => toast(e && e.message ? e.message : '요청을 처리하지 못했어요.');
const idFromHash = () => (/^#\/n\/([0-9a-f-]{36})$/.exec(location.hash) || [])[1] || null;
const ROLES = [['view', '열람'], ['edit', '편집']];
const roleSelect = (value, onchange, label) => h('select', { 'aria-label': label, onchange: (e) => onchange && onchange(e.target.value, e.target) }, ROLES.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));

// ---------- 틀 ----------
const listEl = h('nav', { class: 'notes', 'aria-label': '메모 목록' });
const account = h('div', { class: 'account' });
const search = h('input', { type: 'search', placeholder: '제목 찾기', 'aria-label': '제목 찾기', oninput: () => { state.q = search.value; drawList(); } });
const themeBtn = h('button', { type: 'button', class: 'ghost', 'aria-label': '밝은 화면과 어두운 화면 바꾸기', onclick: () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; try { localStorage.setItem('notepia.theme', t); } catch (e) { /* 저장 못 해도 지금 화면은 바뀐다 */ }
} }, icon('theme'));
const newBtn = h('button', { type: 'button', class: 'primary new', onclick: create }, '새 메모');
const side = h('aside', {}, h('div', { class: 'brand' }, h('strong', {}, 'Notepia'), themeBtn, newBtn), h('div', { class: 'side-tools' }, search), listEl, account);
const main = h('main', {});
root.append(side, main);
const menuBtn = () => h('button', { type: 'button', class: 'ghost menu-btn', 'aria-label': '메모 목록 열기', onclick: () => root.classList.add('open') }, icon('back'));

// ---------- 목록 ----------
async function refresh() {
  if (!state.user) { state.notes = []; drawList(); return; }
  try { state.notes = await rpc('list'); } catch (e) { say(e); }
  drawList();
}
function drawList() {
  newBtn.hidden = search.hidden = !state.user;
  const q = state.q.trim().toLowerCase(), hit = state.notes.filter((n) => !q || titleOf(n).toLowerCase().includes(q));
  const row = (n) => h('a', { class: 'note' + (state.cur && state.cur.id === n.id ? ' on' : ''), href: '#/n/' + n.id, onclick: () => root.classList.remove('open'), 'aria-current': state.cur && state.cur.id === n.id ? 'page' : null },
    h('span', { class: 'name' }, titleOf(n)), h('span', { class: 'marks' }, n.is_public && h('i', { title: '공개 메모' }, icon('globe')), n.shared && h('i', { title: '함께 쓰는 메모' }, icon('people'))),
    h('span', { class: 'dim' }, (n.owner ? n.owner + ' · ' : '') + when(n.updated_at)));
  const group = (label, list) => list.length ? [h('h2', {}, label), ...list.map(row)] : [];
  const mine = hit.filter((n) => n.role === 'owner' && !n.trashed), shared = hit.filter((n) => n.role !== 'owner'), bin = hit.filter((n) => n.trashed);
  listEl.replaceChildren(...group('내 메모', mine), ...group('공유받은 메모', shared),
    ...(state.user && !mine.length && !shared.length ? [h('p', { class: 'dim pad' }, q ? '찾는 제목의 메모가 없어요.' : '아직 메모가 없어요. 새 메모를 만들어 보세요.')] : []),
    ...(bin.length ? [h('button', { type: 'button', class: 'bin', 'aria-expanded': String(state.trash), onclick: () => { state.trash = !state.trash; drawList(); } }, icon('trash'), '휴지통 ' + bin.length), ...(state.trash ? bin.map(row) : [])] : []));
}
function when(iso) {
  const d = new Date(iso), s = (Date.now() - d) / 1000;
  if (s < 60) return '방금'; if (s < 3600) return Math.floor(s / 60) + '분 전'; if (s < 86400) return Math.floor(s / 3600) + '시간 전';
  return d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
}
async function create() {
  newBtn.disabled = true;
  try { const id = await rpc('create'); await refresh(); location.hash = '#/n/' + id; } catch (e) { say(e); } finally { newBtn.disabled = false; }
}

// ---------- 로그인 ----------
function drawAccount() {
  account.replaceChildren(...(state.user
    ? [h('span', { class: 'name' }, state.name), h('button', { type: 'button', class: 'ghost', onclick: async () => { await closeNote(); await logout(); } }, '로그아웃')]
    : [h('button', { type: 'button', class: 'wide', onclick: loginBox }, '로그인')]));
}
function loginForm(done) {
  const id = h('input', { name: 'username', autocomplete: 'username', placeholder: 'Frenchfries777 아이디', 'aria-label': 'Frenchfries777 아이디', autocapitalize: 'none' });
  const pw = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', placeholder: '비밀번호', 'aria-label': '비밀번호' });
  const err = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'primary wide' }, '로그인');
  return h('div', { class: 'login' },
    h('form', { onsubmit: async (e) => { e.preventDefault(); err.textContent = ''; go.disabled = true; try { await loginFF(id.value, pw.value); done && done(); } catch (x) { err.textContent = x.message; } finally { go.disabled = false; } } }, id, pw, err, go),
    h('div', { class: 'or' }, '또는'),
    h('button', { type: 'button', class: 'wide', onclick: () => { sessionStorage.setItem('notepia.back', location.hash); loginGoogle().then((r) => { if (r.error) err.textContent = 'Google 로그인을 열지 못했어요.'; }); } }, 'Google로 계속하기'),
    h('p', { class: 'dim' }, '탈로릭, Frenchfries777 사이트와 같은 계정이에요. ', h('a', { href: 'https://frenchfries777.com/log-in/?m=up', target: '_blank', rel: 'noopener' }, '계정 만들기')));
}
let loginDlg = null;
function loginBox() { const d = loginDlg = dialog('로그인', loginForm(() => d.close())); }

// ---------- 빈 화면 ----------
function blank(...kids) { main.replaceChildren(h('header', { class: 'top' }, menuBtn()), h('div', { class: 'blank' }, ...kids)); }
function home() {
  document.title = 'Notepia';
  if (!state.user) return blank(h('h1', {}, 'Notepia'), h('p', { class: 'dim' }, '표, 수식, 사진을 담고 함께 편집하는 메모장'), loginForm());
  blank(h('p', { class: 'dim' }, '왼쪽에서 메모를 고르거나 새로 만들어 보세요.'), h('button', { type: 'button', class: 'primary', onclick: create }, icon('plus'), '새 메모'));
}

// ---------- 메모 ----------
async function closeNote() {
  const c = state.cur; state.cur = null;
  if (!c) return;
  c.panel.close(); clearTimeout(c.nameT); if (c.saveName) c.saveName();
  c.editor.destroy(); await c.sync.close().catch(() => {});
}
async function route() {
  const id = idFromHash(), turn = ++state.opening;
  root.classList.toggle('open', !id && !!state.user);
  if (state.cur && state.cur.id === id && !state.cur.stale) return;
  closeNote();
  if (!id) { drawList(); home(); return; }
  main.replaceChildren(h('div', { class: 'blank' }, h('p', { class: 'dim' }, '여는 중…')));
  let sync;
  try {
    const info = await rpc('info', { p_note: id });
    if (turn !== state.opening) return;
    const canEdit = !!state.user && info.role !== 'view' && !info.trashed;
    const c = { id, info, canEdit };
    sync = c.sync = new NoteSync({ id, canEdit, rpc, channel: (n) => sb.channel('notepia:' + n, { config: { private: true, broadcast: { self: false } } }),
      on: { status: (s) => c.status && c.status(s), meta: () => reload(c), denied: () => { c.stale = true; if (state.cur === c) { toast('이 메모의 권한이 바뀌었어요.'); refresh(); route(); } },
        error: (e) => { say(e); if (c.editor) c.editor.setEditable(false); } } });
    await sync.open();
    if (turn !== state.opening) { sync.close(); return; }
    show(c); state.cur = c; drawList();
  } catch (e) {
    if (sync) sync.close();
    if (turn !== state.opening) return;
    drawList();
    if (e.code === 'notepia_not_found' && !state.user) blank(h('h1', {}, '로그인이 필요한 메모예요'), h('p', { class: 'dim' }, '초대받은 계정으로 로그인해 주세요.'), loginForm());
    else { if (!e.code) console.error(e); blank(h('p', {}, e.code ? e.message : '메모를 열지 못했어요.'), h('button', { type: 'button', onclick: () => route() }, '다시 열기')); }
  }
}
// 제목, 공개, 권한이 바뀌었다는 신호
async function reload(c) {
  try {
    const info = await rpc('info', { p_note: c.id });
    if (state.cur !== c) return;
    const able = !!state.user && info.role !== 'view' && !info.trashed;
    if (able !== c.canEdit || info.trashed !== c.info.trashed) { c.stale = true; toast(able ? '이제 편집할 수 있어요.' : '이제 읽기만 할 수 있어요.'); route(); refresh(); return; }
    c.info = info; c.drawInfo(); refresh();
  } catch (e) { if (e.code === 'notepia_not_found' && state.cur === c) { c.stale = true; refresh(); route(); } }
}

const STATUS = { saved: '저장됨', saving: '저장 중…', offline: '연결 끊김, 다시 시도 중' };
function show(c) {
  const { info, canEdit } = c;
  const title = h('input', { class: 'title', value: info.title, maxlength: '200', placeholder: '제목 없음', 'aria-label': '제목', readOnly: !canEdit });
  c.saveName = null;
  title.addEventListener('input', () => {
    clearTimeout(c.nameT); const v = title.value; document.title = (v || '제목 없음') + ' - Notepia';
    c.saveName = () => { c.saveName = null; rpc('rename', { p_note: c.id, p_title: v }).catch(say); };
    c.nameT = setTimeout(() => c.saveName && c.saveName(), 500);
  });
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); c.editor.commands.focus('start'); } });
  const status = h('span', { class: 'status dim', role: 'status' }, canEdit ? STATUS.saved : '');
  c.status = (s) => { status.textContent = STATUS[s]; };
  const people = h('div', { class: 'people', 'aria-label': '함께 보는 사람' }), tag = h('span', { class: 'tag' });
  c.drawInfo = () => {
    if (document.activeElement !== title && !c.saveName) title.value = c.info.title;
    document.title = titleOf(c.info) + ' - Notepia';
    tag.textContent = c.info.trashed ? '휴지통' : canEdit ? (c.info.is_public ? '공개' : '') : '열람 전용'; tag.hidden = !tag.textContent;
  };
  const drawPeople = () => people.replaceChildren(...[...c.sync.awareness.getStates()].filter(([, s], i, all) => s.user && s.user.uid !== (state.user && state.user.id) && all.findIndex(([, o]) => o.user && o.user.uid === s.user.uid) === i).slice(0, 5).map(([, s]) => h('span', { title: String(s.user.name).slice(0, 30), style: 'background:' + (/^#[0-9a-f]{6}$/i.test(s.user.color) ? s.user.color : '#777') }, [...String(s.user.name)][0] || '?')));
  c.sync.awareness.on('change', drawPeople);

  const body = h('div', { class: 'page' }), bubble = h('div', { class: 'menu bubble' }), tools = h('div', { class: 'tools', role: 'toolbar', 'aria-label': '편집 도구' });
  const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { addFiles([...picker.files]); picker.value = ''; } });
  const act = (what) => (what === 'math' ? mathBox() : picker.click());
  async function addFiles(files, pos) {
    for (const f of files) {
      if (f.size > FILE_MAX) { toast(f.name + ': 파일은 하나에 10MB까지 올릴 수 있어요.'); continue; }
      toast(f.name + ' 올리는 중…');
      const mark = pos == null ? null : pos;
      try {
        const path = await upload(c.id, f);
        if (state.cur !== c) return;
        const photo = /^image\/(png|jpeg|webp|gif)$/.test(f.type);
        const node = photo ? { type: 'photo', attrs: { path, name: f.name.slice(0, 200) } } : { type: 'attachment', attrs: { path, name: f.name.slice(0, 200), bytes: f.size } };
        const at = Math.min(mark == null ? c.editor.state.selection.to : mark, c.editor.state.doc.content.size), $p = c.editor.state.doc.resolve(at);
        c.editor.chain().insertContentAt($p.depth ? $p.after(1) : at, [node, { type: 'paragraph' }]).run();
        toast(f.name + ' 올렸어요.');
      } catch (e) { say(e); }
    }
  }
  function mathBox(node, pos) {
    if (!c.editor.isEditable) return;
    const old = node ? node.attrs.latex : '', a = node && anchor(c.editor, pos, pos + node.nodeSize);
    const area = h('textarea', { rows: '3', placeholder: '예: \\frac{a}{b} = \\sqrt{x^2 + 1}', 'aria-label': 'LaTeX 수식', oninput: draw }); area.value = old;
    const view = h('div', { class: 'math-view' });
    const block = h('input', { type: 'checkbox', checked: node ? node.type.name === 'blockMath' : true });
    function draw() { katex.render(area.value || '\\text{ }', view, { throwOnError: false, displayMode: true, maxSize: 20, maxExpand: 200 }); }
    const d = dialog('수식', area, view, h('label', { class: 'check' }, block, '한 줄에 크게 보이기'), h('div', { class: 'row end' },
      node && h('button', { type: 'button', onclick: () => { const r = a.range(); if (r) c.editor.commands.deleteRange(r); d.close(); } }, '지우기'),
      h('button', { type: 'button', class: 'primary', onclick: () => {
        const latex = area.value.trim(); if (!latex) return;
        const range = a ? a.range() : null, json = { type: block.checked ? 'blockMath' : 'inlineMath', attrs: { latex } };
        d.close();
        if (node && !range) { toast('그 수식을 다른 사람이 지웠어요.'); return; }
        c.editor.chain().focus().insertContentAt(range || c.editor.state.selection, json).run();
      } }, node ? '바꾸기' : '넣기')));
    draw(); area.focus();
  }

  main.replaceChildren(
    h('header', { class: 'top' }, menuBtn(), title, tag, status, people,
      h('button', { type: 'button', class: 'ghost', onclick: () => c.panel.open({}) }, icon('ai'), h('span', { class: 'wide-only' }, 'AI')),
      info.role === 'owner' && !info.trashed && h('button', { type: 'button', class: 'ghost', onclick: () => shareBox(c) }, icon('share'), h('span', { class: 'wide-only' }, '공유')),
      info.role === 'owner' && !info.trashed && h('button', { type: 'button', class: 'ghost', 'aria-label': '휴지통으로', onclick: () => rpc('trash', { p_note: c.id, p_on: true }).then(() => { toast('휴지통으로 옮겼어요.'); location.hash = ''; refresh(); }, say) }, icon('trash')),
      state.user && ['view', 'edit'].includes(info.role) && state.notes.some((n) => n.id === c.id) && h('button', { type: 'button', class: 'ghost', onclick: async () => { if (await confirmBox('메모에서 나가기', '내 목록에서 사라져요. 다시 보려면 주인이 초대해야 해요.', '나가기')) rpc('remove', { p_note: c.id, p_user: state.user.id }).then(() => { location.hash = ''; refresh(); }, say); } }, '나가기')),
    ...(info.trashed ? [h('div', { class: 'notice' }, '휴지통에 있는 메모예요.', h('button', { type: 'button', onclick: () => rpc('trash', { p_note: c.id, p_on: false }).then(() => { c.stale = true; route(); refresh(); }, say) }, '되살리기'),
      h('button', { type: 'button', onclick: async () => { if (!(await confirmBox('완전히 지우기', '메모와 올린 파일이 모두 지워지고 되돌릴 수 없어요.', '완전히 지우기'))) return; try { await removeFiles(c.id); await rpc('delete', { p_note: c.id }); location.hash = ''; refresh(); } catch (e) { say(e); } } }, '완전히 지우기'))] : []),
    ...(canEdit ? [tools, picker] : []),
    h('div', { class: 'scroll' }, body), bubble);

  c.editor = makeEditor({ element: body, sync: c.sync, user: { name: state.name, uid: state.user && state.user.id }, canEdit, bubble, onAct: act, onFiles: addFiles, onMath: mathBox, onScan: (attrs, after) => c.panel.scan(attrs, after) });
  c.panel = new AiPanel({ editor: c.editor, host: main, signedIn: () => !!state.user, login: loginBox, title: () => title.value });
  const ask = (kind) => () => { const { from, to } = c.editor.state.selection; c.panel.open({ from, to, kind }); };
  const keep = (e) => e.preventDefault();   // 단추를 눌러도 고른 글이 풀리지 않게
  bubble.append(h('button', { type: 'button', class: 'strong', onmousedown: keep, onclick: ask(null) }, icon('ai'), '물어보기'), h('button', { type: 'button', onmousedown: keep, onclick: ask('summary') }, '요약'), h('button', { type: 'button', onmousedown: keep, onclick: ask('analyze') }, '분석'),
    canEdit && h('button', { type: 'button', onmousedown: keep, onclick: ask('edit') }, '다듬기'));
  if (canEdit) drawTools(c.editor, tools, act);
  c.drawInfo(); drawPeople();
  if (canEdit && !info.title && !c.editor.getText().trim()) title.focus();
}

function drawTools(ed, box, act) {
  const btn = (label, ico, on, active) => { const b = h('button', { type: 'button', title: label, 'aria-label': label, onmousedown: (e) => e.preventDefault(), onclick: on }, ico); b.active = active; return b; };
  const run = (f) => () => f(ed.chain().focus()).run(), byId = (id) => BLOCKS.find((b) => b.id === id).run;
  const head = h('select', { 'aria-label': '글 종류', onchange: () => { byId(head.value)(ed.chain().focus()).run(); } }, ['p', 'h1', 'h2', 'h3'].map((id) => h('option', { value: id }, BLOCKS.find((b) => b.id === id).label)));
  const all = [
    btn('굵게', h('b', {}, 'B'), run((c) => c.toggleBold()), () => ed.isActive('bold')), btn('기울임', h('i', {}, 'I'), run((c) => c.toggleItalic()), () => ed.isActive('italic')),
    btn('밑줄', h('u', {}, 'U'), run((c) => c.toggleUnderline()), () => ed.isActive('underline')), btn('취소선', h('s', {}, 'S'), run((c) => c.toggleStrike()), () => ed.isActive('strike')),
    btn('글머리 목록', icon('list'), run(byId('ul')), () => ed.isActive('bulletList')), btn('번호 목록', icon('num'), run(byId('ol')), () => ed.isActive('orderedList')), btn('할 일 목록', icon('todo'), run(byId('todo')), () => ed.isActive('taskList')),
    btn('인용', icon('quote'), run(byId('quote')), () => ed.isActive('blockquote')), btn('코드', icon('code'), run(byId('code')), () => ed.isActive('codeBlock')),
    btn('표', icon('table'), run(byId('table')), () => ed.isActive('table')), btn('수식', icon('math'), () => act('math')), btn('사진·파일 올리기', icon('image'), () => act('file')),
    btn('되돌리기', icon('undo'), run((c) => c.undo())), btn('다시 하기', icon('redo'), run((c) => c.redo()))];
  const cell = (t, f) => h('button', { type: 'button', onmousedown: (e) => e.preventDefault(), onclick: run(f) }, t);
  const table = h('div', { class: 'table-tools', hidden: true }, cell('행 추가', (c) => c.addRowAfter()), cell('열 추가', (c) => c.addColumnAfter()), cell('행 지우기', (c) => c.deleteRow()), cell('열 지우기', (c) => c.deleteColumn()), cell('칸 합치기·나누기', (c) => c.mergeOrSplit()), cell('제목 행', (c) => c.toggleHeaderRow()), cell('표 지우기', (c) => c.deleteTable()));
  box.append(head, ...all, table);
  const draw = () => {
    all.forEach((b) => { if (b.active) b.setAttribute('aria-pressed', String(b.active())); });
    head.value = [1, 2, 3].map((l) => ed.isActive('heading', { level: l }) && 'h' + l).find(Boolean) || 'p'; table.hidden = !ed.isActive('table');
  };
  ed.on('transaction', draw); draw();
}

// ---------- 공유 ----------
function shareBox(c) {
  const link = webBase + '#/n/' + c.id;
  const list = h('ul', { class: 'members' }), who = h('input', { placeholder: 'Frenchfries777 아이디 또는 구글 이메일', 'aria-label': '초대할 사람', autocapitalize: 'none' });
  let role = c.info.default_role;
  const slot = h('span', {}), err = h('p', { class: 'error', role: 'alert' });
  const drawRole = () => { role = c.info.default_role; slot.replaceChildren(roleSelect(role, (v) => { role = v; }, '초대할 권한')); };
  const load = async () => {
    try {
      const r = await rpc('share_info', { p_note: c.id });
      list.replaceChildren(...r.members.map((m) => h('li', {}, h('span', { class: 'name' }, m.name), roleSelect(m.role, (v) => rpc('set_role', { p_note: c.id, p_user: m.id, p_role: v }).catch((e) => { say(e); load(); }), m.name + ' 권한'),
        h('button', { type: 'button', class: 'ghost', onclick: () => rpc('remove', { p_note: c.id, p_user: m.id }).then(load, say) }, '내보내기'))),
      ...r.invites.map((i) => h('li', {}, h('span', { class: 'name' }, i.email, h('small', { class: 'dim' }, ' 초대함 · ' + Object.fromEntries(ROLES)[i.role])), h('button', { type: 'button', class: 'ghost', onclick: () => rpc('uninvite', { p_note: c.id, p_email: i.email }).then(load, say) }, '취소'))));
      if (!list.children.length) list.append(h('li', { class: 'dim' }, '아직 초대한 사람이 없어요.'));
    } catch (e) { err.textContent = e.message; }
  };
  const pub = h('input', { type: 'checkbox', checked: c.info.is_public, onchange: save }), hint = h('p', { class: 'dim' });
  const def = roleSelect(c.info.default_role, save, '기본 권한');
  const drawHint = () => { hint.textContent = pub.checked ? (def.value === 'edit' ? '링크를 아는 사람은 누구나 읽고, 로그인하면 편집도 할 수 있어요.' : '링크를 아는 사람은 누구나 로그인 없이 읽을 수 있어요.') : '초대한 사람만 볼 수 있어요. 기본 권한은 새로 초대할 때 쓰여요.'; };
  async function save() {
    drawHint();
    try { await rpc('settings', { p_note: c.id, p_public: pub.checked, p_default: def.value }); c.info.is_public = pub.checked; c.info.default_role = def.value; c.drawInfo(); drawRole(); } catch (e) { say(e); pub.checked = c.info.is_public; def.value = c.info.default_role; drawHint(); }
  }
  dialog('공유', h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; if (!who.value.trim()) return;
    try { const r = await rpc('invite', { p_note: c.id, p_who: who.value, p_role: role }); toast(r === 'added' ? '초대했어요.' : '초대했어요. 그 구글 계정으로 Notepia에 로그인하면 목록에 나타나요. 링크를 보내 주세요.'); who.value = ''; load(); refresh(); } catch (x) { err.textContent = x.message; }
  } }, who, slot, h('button', { class: 'primary' }, '초대')), err, list,
  h('div', { class: 'settings' }, h('label', { class: 'check' }, pub, '공개 메모로 만들기'), h('label', { class: 'check' }, '기본 권한 ', def), hint),
  h('div', { class: 'row' }, h('input', { readOnly: true, value: link, 'aria-label': '메모 링크', onfocus: (e) => e.target.select() }), h('button', { type: 'button', onclick: () => navigator.clipboard.writeText(link).then(() => toast('링크를 복사했어요.'), () => toast('복사하지 못했어요. 링크를 직접 골라 복사해 주세요.')) }, '링크 복사')));
  drawRole(); drawHint(); load();
}

// ---------- 시작 ----------
async function onSession(session) {
  const user = session ? session.user : null;
  if ((user && user.id) === (state.user && state.user.id)) return;
  await closeNote();
  state.user = user; state.name = user ? await profile(user).catch(() => '이름 없음') : '';
  drawAccount(); await refresh(); state.opening++; route();
}
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', (e) => { if (state.cur && (state.cur.sync.dirty || state.cur.saveName)) { state.cur.sync.flush(); if (state.cur.saveName) state.cur.saveName(); e.preventDefault(); } });
beforeClose(() => { const c = state.cur; if (!c || !(c.sync.dirty || c.saveName)) return null; if (c.saveName) c.saveName(); return c.sync.sending ? c.sync.sending.then(() => c.sync.flush()) : c.sync.flush(); }).catch(console.error);
onLoginCode(async (code) => { const { error } = await finishLogin(code); if (error) toast('Google 로그인을 마치지 못했어요. 다시 해 주세요.'); else if (loginDlg) loginDlg.close(); }).catch(console.error);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.user) refresh(); });
drawAccount(); drawList();
sb.auth.getSession().then(({ data }) => {
  const back = sessionStorage.getItem('notepia.back');
  if (data.session && back) { sessionStorage.removeItem('notepia.back'); if (/^#\/n\//.test(back) && !idFromHash()) history.replaceState(null, '', location.pathname + back); }
  if (data.session) return onSession(data.session);
  route();
}).finally(() => sb.auth.onAuthStateChange((_, s) => setTimeout(() => onSession(s), 0)));   // 안에서 바로 Supabase 를 부르면 멈출 수 있어 한 박자 뒤에
