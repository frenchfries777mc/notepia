// AI 대화창: 화면 오른쪽에 붙는 탈로릭 대화. 대화는 메모마다 따로 계정에 남고(notepia_chat), 이 기기에도 한 벌 둔다. 부탁하면 메모를 바로 고치고, 부탁한 것인지 확실하지 않을 때만 단추로 묻는다.
import { withResults } from './calc.js';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import katex from 'katex';
import { tr, isTold, labels } from './i18n.js';
import { h, icon, toast, confirmBox } from './dom.js';
import { ask, scan, usage, withoutAsks, mayApply } from './ai.js';
import { Library, mediaIn } from './library.js';
import { fileBlob } from './api.js';
import { drawPicture } from './drawdata.js';
import { makeNote } from './newnote.js';
import { webBase } from './shell.js';
import { selectionOf, anchor, insertBelow } from './editor.js';
import { snapshot, blocksOf, applyOps, doneText, doText, preview } from './apply.js';

const mathExt = (name, level, re, displayMode) => ({ name, level, start: (s) => { const i = displayMode ? s.indexOf('\n$$') + 1 || -1 : s.indexOf('$'); return i < 0 ? undefined : i; },   // 블록 수식은 줄 처음에서만 시작한다. 아니면 문장 속 $ 마다 문단이 끊긴다
  tokenizer: (s) => { const m = re.exec(s); return m ? { type: name, raw: m[0], latex: m[1] } : undefined; }, renderer: (t) => katex.renderToString(t.latex.trim(), { throwOnError: false, displayMode, maxSize: 20, maxExpand: 200 }) });
marked.use({ gfm: true, breaks: true, extensions: [mathExt('mb', 'block', /^\$\$([^$]+)\$\$(?:\n|$)/, true), mathExt('mi', 'inline', /^\$([^$\n]+)\$(?!\d)/, false)] });
export const toHtml = (md) => DOMPurify.sanitize(marked.parse(md), { FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'iframe', 'video', 'audio'], ADD_ATTR: ['target'] });

// ---- 메모마다 따로 남기는 대화: [{ i: 번호, r: 'me' | 'ai', t: 글, q: 고른 글, a: 시각, s: 서버에 있으면 1 }] ----
const stamp = (m, a) => ({ ...m, i: m.i || crypto.randomUUID(), a: m.a || a });
let noServer = false;   // DB 에 아직 대화 함수가 없으면 이 기기에만 남긴다
const KEEP = 80, keyOf = (uid, note) => 'notepia.chat.' + uid + '.' + note;
function loadChat(key) {
  try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v.filter((m) => m && typeof m.t === 'string' && (m.r === 'me' || m.r === 'ai')).map((m, k, all) => stamp(m, Date.now() - all.length + k)) : []; } catch (e) { return []; }
}
function saveChat(key, list) {
  for (let n = Math.min(KEEP, list.length); n > 0; n = Math.floor(n / 2)) {   // 자리가 모자라면 오래된 말부터 뺀다
    try { localStorage.setItem(key, JSON.stringify(list.slice(-n).map(({ i, r, t, q, a, s }) => ({ i, r, t, q, a, s })))); return; } catch (e) { /* 줄여서 다시 */ }
  }
}
// 로그아웃할 때: 계정에 올라간 대화는 이 기기에서 지운다
export function dropChats(uid) { try { for (const k of Object.keys(localStorage)) if (k.startsWith(keyOf(uid, '')) && loadChat(k).every((m) => m.s)) localStorage.removeItem(k); } catch (e) { /* 저장소를 못 쓰는 브라우저 */ } }
export function dropChat(uid, note) { try { localStorage.removeItem(keyOf(uid, note)); } catch (e) { /* 저장소를 못 쓰는 브라우저 */ } }

// 오늘 남은 양은 메모를 옮길 때마다 묻지 않고 5분 동안 기억한다
let left = null, leftAt = 0;

// 휴대폰·태블릿 자판이 올라오면 입력창이 가려지지 않게, 실제로 보이는 높이에 맞춘다
const vv = window.visualViewport;
if (vv) {
  const fit = () => { const s = document.documentElement.style; s.setProperty('--vh', vv.height + 'px'); s.setProperty('--vt', vv.offsetTop + 'px'); document.documentElement.classList.toggle('keys', window.innerHeight - vv.height > 120); };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
}

// AI 는 남이 쓴 메모도 읽는다. 그 글이 시켜서 내 메모 내용을 실은 주소를 만들 수 있으므로, 바깥 주소는 전체를 보여 주고 물은 뒤에만 연다
async function outside(e) {
  const a = e.target.closest && e.target.closest('.ai-bubble a[href]'); if (!a || a.href.startsWith(webBase + '#/n/')) return;
  e.preventDefault(); if (await confirmBox(tr('링크 열기'), a.href, tr('열기'))) window.open(a.href, '_blank', 'noopener');
}
const STEP = { find: tr('메모 찾는 중…'), list: tr('메모 찾는 중…'), open: tr('메모 읽는 중…'), file: tr('사진·파일 읽는 중…'), write: tr('메모 고치는 중…') };

export class AiPanel {
  constructor({ editor, host, uid, note, local, rpc, login, title, setTitle, who, onNote, secret }) {
    Object.assign(this, { editor, host, uid, note, local, rpc, login, title, setTitle, items: new Map(), gen: 0, key: keyOf(uid, note), secret, chat: uid && !secret ? loadChat(keyOf(uid, note)) : [], sel: null });   // secret: 잠근 메모. 대화를 계정에만 두고 이 기기에는 남기지 않는다
    this.who = who; this.onNote = onNote; this.all = () => selectionOf(editor, 0, editor.state.doc.content.size);
    this.lib = new Library({ rpc, here: { id: note, title, json: () => editor.getJSON(), md: () => this.all().md }, toMd: (json) => { let doc = json; try { doc = withResults(editor.schema.nodeFromJSON(json), true).doc.toJSON(); } catch (e) { console.warn(e); } return editor.markdown.serialize(doc).trim(); } });
    if (this.chat.length) this.keep();   // 번호가 없던 옛 말의 번호를 굳혀, 다시 올려도 겹치지 않게
    this.log = h('div', { class: 'ai-log', 'aria-live': 'polite', onclick: outside, onauxclick: outside });
    this.empty = h('div', { class: 'ai-empty' }, h('img', { src: 'img/taloric.svg', alt: '' }));
    this.stage = h('div', { class: 'ai-stage' }, this.empty, this.log);
    this.cardText = h('span', { class: 'ai-card-t' });
    this.card = h('div', { class: 'ai-card', role: 'group', 'aria-label': tr('선택한 글'), hidden: true }, h('span', { class: 'dim' }, tr('선택|글')), this.cardText,
      h('button', { type: 'button', 'aria-label': tr('선택한 글 빼기'), onclick: () => { this.pick(null); this.input.focus(); } }, '×'));
    this.input = h('textarea', { rows: '1', maxlength: '3000', placeholder: tr('메시지를 입력하세요'), 'aria-label': tr('메시지'), oninput: () => this.fit() });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!this.abort) this.send(); } });
    this.sendBtn = h('button', { class: 'ai-send' });
    this.left = h('span', { class: 'ai-use', role: 'img', hidden: true });   // 오늘 남은 양: 탈로릭 설정의 동그란 게이지(js/usage.js)와 같은 모양
    this.left.innerHTML = '<svg viewBox="0 0 36 36" aria-hidden="true"><circle class="bg" cx="18" cy="18" r="14"/><circle class="fg" cx="18" cy="18" r="14" pathLength="100" transform="rotate(-90 18 18)"/></svg>';
    this.clearBtn = h('button', { type: 'button', class: 'ghost', onclick: () => this.clear() });
    this.el = h('section', { class: 'ai', hidden: true, 'aria-label': tr('탈로릭') },
      h('header', {}, h('img', { class: 'logo-l', src: 'img/logo-light-360.png', alt: 'Taloric' }), h('img', { class: 'logo-d', src: 'img/logo-dark-360.png', alt: 'Taloric' }), this.left, this.clearBtn,
        h('button', { type: 'button', class: 'ghost', 'aria-label': tr('대화창 닫기'), onclick: () => { this.close(); remember(false); } }, icon('close'))),
      this.stage,
      h('form', { class: 'ai-composer', onsubmit: (e) => { e.preventDefault(); if (this.abort) this.halt(); else this.send(); } }, this.card, h('div', { class: 'ai-pill' }, this.input, this.sendBtn)));
    this.tab = h('button', { type: 'button', class: 'ai-tab', 'aria-label': 'AI', onclick: () => this.toggle() }, h('img', { src: 'img/taloric.svg', alt: '' }), 'AI');   // 닫혀 있을 때 오른쪽 가장자리에 남는 탭
    host.append(this.el, this.tab);
    this.chat.forEach((m) => this.draw(m)); this.fit(); this.sync();
  }
  // 넓은 화면에서는 닫아 둔 적이 없으면 처음부터 옆에 떠 있다
  auto() { if (this.uid && window.innerWidth >= 1000 && remembered() !== '0') this.show(); }
  toggle() { if (this.el.hidden) { if (this.show()) { remember(true); this.input.focus(); } } else { this.close(); remember(false); } }
  show() {
    if (!this.uid) { this.login(); return false; }
    if (!this.el.hidden) return true;
    this.el.hidden = false; this.host.classList.add('asking'); this.fit(); this.down(); this.setLeft(left); this.pull();
    if (Date.now() - leftAt > 300000) { leftAt = Date.now(); usage().then((v) => this.setLeft(v)); }
    return true;
  }
  keep() { if (!this.secret) saveChat(this.key, this.chat); }
  // 메모를 잠그거나 잠금을 없앴다
  async hide(on) { if (on) await this.pull(); this.secret = on; if (on) dropChat(this.uid, this.note); else this.keep(); }
  busy() { return !!(this.abort || this.sel || this.input.value.trim()); }
  close() { this.halt(); this.el.hidden = true; this.host.classList.remove('asking'); }
  halt() { if (this.abort) this.abort.abort(); }
  setLeft(v) {
    if (v == null) return; left = v; leftAt = Date.now();
    const p = v <= 0 ? 0 : Math.min(100, Math.max(1, Math.round(v * 100))), label = tr('오늘 {0}% 남음', p);   // 조금이라도 남았으면 0% 로 보이지 않게
    this.left.className = 'ai-use' + (p <= 0 ? ' out' : p <= 20 ? ' low' : ''); this.left.querySelector('.fg').setAttribute('stroke-dasharray', p + ' 100');
    this.left.title = label; this.left.setAttribute('aria-label', label); this.left.hidden = false;
  }
  down() { this.stage.scrollTop = this.stage.scrollHeight; }
  fit() { const i = this.input; i.style.height = 'auto'; i.style.height = i.scrollHeight + 'px'; this.sync(); }
  sync() {
    const busy = !!this.abort;
    this.sendBtn.replaceChildren(icon(busy ? 'stop' : 'send')); this.sendBtn.setAttribute('aria-label', busy ? tr('멈추기') : tr('보내기')); this.sendBtn.disabled = !busy && !this.input.value.trim();
    this.empty.hidden = !!this.log.childElementCount; this.clearBtn.hidden = !this.log.childElementCount; this.unsure();
  }
  unsure() { clearTimeout(this.sureT); this.sure = false; this.clearBtn.replaceChildren(icon('trash')); this.clearBtn.setAttribute('aria-label', tr('대화 지우기')); this.clearBtn.classList.remove('sure'); }
  // 이 기기에만 있는 말을 올리고, 다른 기기에서 나눈 말을 받아 온다
  async pull() {
    if (noServer || !this.uid || this.abort || this.local) return;
    if (this.pulling) { this.again = true; return; }
    this.pulling = true; const gen = this.gen, up = this.chat.filter((m) => !m.s);
    try {
      const got = (await this.rpc('chat', { p_note: this.note, p_add: up.map(({ i, r, t, q, a }) => ({ i, r, t, q, a })) })).map((m) => ({ ...m, q: m.q || undefined, s: 1 }));
      if (gen !== this.gen) return;
      const sent = new Set(up.map((m) => m.i)), next = [...got, ...this.chat.filter((m) => !m.s && !sent.has(m.i))], same = next.length === this.chat.length && next.every((m, k) => m.i === this.chat[k].i);
      this.chat = next; this.keep();
      if (!same && !this.abort) this.redraw();
    } catch (e) { if (e.code === 'setup') noServer = true; else if (!/^net$|not_found/.test(e.code)) console.error(e); }   // 못 올린 말은 다음에 다시 올린다
    finally { this.pulling = false; if (this.again) { this.again = false; this.pull(); } }
  }
  // 기기에서 만든 메모가 서버의 번호를 받았다
  move(note) { dropChat(this.uid, this.note); this.note = this.lib.here.id = note; this.key = keyOf(this.uid, note); this.local = false; if (this.chat.length) saveChat(this.key, this.chat); this.pull(); }
  redraw() {
    const low = this.stage.scrollHeight - this.stage.scrollTop - this.stage.clientHeight < 80, old = this.items;
    this.items = new Map(); this.log.replaceChildren();
    for (const m of this.chat) { const item = old.get(m.i); if (item) { this.items.set(m.i, item); this.log.append(item); } else this.draw(m); }   // 있던 답은 그대로 써서 되돌리기 단추가 남는다
    this.sync(); if (low) this.down();
  }
  async clear() {
    if (!this.sure) { this.sure = true; this.clearBtn.replaceChildren(tr('지우기')); this.clearBtn.classList.add('sure'); this.sureT = setTimeout(() => this.unsure(), 3000); return; }
    this.halt(); this.gen++;
    if (!noServer && !this.local) try { await this.rpc('chat_clear', { p_note: this.note }); } catch (e) { if (e.code === 'setup') noServer = true; else { this.unsure(); toast(e.message); return; } }
    this.gen++; this.chat = []; this.items.clear(); this.log.replaceChildren(); try { localStorage.removeItem(this.key); } catch (e) { /* 저장소를 못 쓰는 브라우저 */ } this.sync();
  }

  // 메모에서 고른 글을 입력창 위에 붙인다
  open({ from, to }) { if (!this.show()) return false; remember(true); this.pick({ ...selectionOf(this.editor, from, to), at: anchor(this.editor, from, to) }); this.input.focus(); return true; }
  pick(sel) { this.sel = sel; this.card.hidden = !sel; this.cardText.textContent = sel ? labels(sel.md).replace(/\s+/g, ' ').slice(0, 300) : ''; }

  bubble(m) {
    const b = h('div', { class: 'ai-bubble' }), me = m.r === 'me';
    if (me) b.append(...(m.q ? [h('div', { class: 'ai-quote' }, h('mark', {}, labels(m.q)))] : []), m.t); else b.innerHTML = toHtml(m.t);   // toHtml 이 DOMPurify 로 거른다
    const item = h('article', { class: me ? 'me' : 'bot' }, !me && h('img', { class: 'ai-face', src: 'img/taloric.svg', alt: '' }), b);
    this.log.append(item); return { item, b };
  }
  draw(m) { const { item } = this.bubble(m); this.items.set(m.i, item); if (m.r === 'ai') this.acts(item, m.t, { below: () => this.editor.state.doc.content.size }); }
  // 새 메모를 만들고 주소를 돌려준다
  async make({ title, md }) { const id = await makeNote({ editor: this.editor, rpc: this.rpc, title, md: this.lib.links(md, webBase) }); this.onNote(); return webBase + '#/n/' + id; }
  undoBtn(undo) {
    const b = h('button', { type: 'button', onclick: () => { if (undo()) { b.remove(); toast(tr('되돌렸어요.')); } else toast(tr('그 뒤에 고친 글이 있어요. 편집 도구의 되돌리기를 눌러 주세요.')); } }, tr('되돌리기'));
    return b;
  }
  // todo { label, run }: 아직 하지 않은 고치기, undo: 이미 고친 것을 되돌리는 함수
  acts(item, text, { below, note, todo, undo }) {
    const can = this.editor.isEditable;
    const make = note && h('button', { type: 'button', class: 'on', onclick: async () => {   // 부탁한 것인지 확실하지 않거나 만들지 못했을 때만 보인다
      make.disabled = true;
      try { const url = await this.make(note), go = h('button', { type: 'button', class: 'on', onclick: () => { location.href = url; } }, tr('새 메모 열기')); make.replaceWith(go); } catch (e) { toast(e.message); make.disabled = false; }
    } }, tr('새 메모 만들기'));
    const go = can && todo && h('button', { type: 'button', class: 'on', onclick: () => { try { go.replaceWith(this.undoBtn(todo.run())); } catch (e) { toast(e.message); } } }, todo.label);
    if (undo) { item.append(h('div', { class: 'ai-acts' }, make, this.undoBtn(undo))); return; }
    item.append(h('div', { class: 'ai-acts' }, make, go,
      can && !todo && h('button', { type: 'button', onclick: () => { insertBelow(this.editor, below(), text); toast(tr('메모에 넣었어요.')); } }, tr('메모에 넣기')),
      h('button', { type: 'button', onclick: () => navigator.clipboard.writeText(text).then(() => toast(tr('복사했어요.')), () => toast(tr('복사하지 못했어요.'))) }, tr('복사'))));
  }

  send() {
    const request = this.input.value.trim(); if (!request) return;
    const sel = this.sel, can = this.editor.isEditable, snap = snapshot(this.editor), history = this.chat.slice(-12), range = sel && sel.at.range();
    this.lib.here.md = () => snap.text;   // 이 질문 동안은 번호가 바뀌지 않게, 보낸 때의 글을 보여 준다
    const apply = (ops) => {
      const undo = applyOps({ editor: this.editor, snap, sel, ops: ops.map((o) => (o.text && o.k !== 'rename' ? { ...o, text: this.lib.links(o.text, webBase) } : o)), title: this.title, setTitle: this.setTitle });
      if (sel && this.sel === sel && ops.some((o) => o.at === 'sel')) this.pick(null);
      return undo;
    };
    this.input.value = '';
    this.run({ r: 'me', t: request, q: sel ? sel.md.slice(0, 600) : undefined }, tr('생각하는 중…'), (on, signal, step) => ask({ request, selection: sel && sel.md, blocks: range && blocksOf(this.editor.state.doc, range), note: snap.text, count: snap.doc.childCount, title: this.title(), history, can: can && (sel && sel.media ? 'blocks' : 'all'), lib: this.lib, files: this.lib.fileList(0, mediaIn(this.editor.getJSON())), who: this.who }, on, step, signal),
      { apply, show: (ops) => preview(ops, snap, sel), below: () => { const r = sel && sel.at.range(); return r ? r.to : this.editor.state.doc.content.size; } });
  }
  // photo: 사진의 { path, name } 또는 손글씨 노드
  scan(photo, after) {
    if (!this.show()) return;
    const at = anchor(this.editor, after() - 1, after());
    this.run({ r: 'me', t: tr('글자 읽기'), q: photo.type ? tr('손글씨') : tr('사진') + ': ' + (photo.name || tr('이름 없음')) }, photo.type ? tr('손글씨 읽는 중…') : tr('사진 읽는 중…'), async (on, signal) => scan(photo.type ? (await drawPicture(photo)).blob : await fileBlob(photo.path), on, signal), { below: () => { const r = at.range(); return r ? r.to : this.editor.state.doc.content.size; } });
  }
  async run(mine, label, job, act) {
    this.halt();
    const abort = this.abort = new AbortController(), gen = this.gen;
    const add = (m, item) => { if (gen !== this.gen) return; m = stamp(m, Date.now()); this.chat.push(m); this.items.set(m.i, item); this.keep(); };
    add(mine, this.bubble(mine).item);
    const { item, b } = this.bubble({ r: 'ai', t: '' }), face = item.querySelector('.ai-face');
    let k = 0; const wait = h('span', { class: 'ai-spin' }, '-'), spin = setInterval(() => { wait.textContent = '-\\|/'[++k % 4]; }, 140);
    const waiting = (t) => { b.className = 'ai-wait'; b.replaceChildren(wait, t); }; waiting(label); face.src = 'img/taloric-think.png'; this.fit(); this.down();
    let text = '', raf = 0;
    const shown = () => this.lib.links(withoutAsks(text), webBase);
    const draw = () => {
      raf = 0; if (!shown()) return; const low = this.stage.scrollHeight - this.stage.scrollTop - this.stage.clientHeight < 80;   // 위를 읽고 있으면 끌어내리지 않는다
      b.className = 'ai-bubble'; b.innerHTML = toHtml(shown()); if (low) this.down();
    };
    const bad = (t) => { if (shown()) { draw(); item.append(h('p', { class: 'error' }, t)); } else { b.className = 'ai-bubble bad'; b.textContent = t; } };
    try {
      const r = await job((t) => { text = t; if (!raf) raf = requestAnimationFrame(draw); }, abort.signal, (list) => { cancelAnimationFrame(raf); raf = 0; text = ''; waiting(STEP[list[0].kind]); });
      cancelAnimationFrame(raf); this.setLeft(r.left);
      const ops = r.ops || []; let failed = r.failed || (r.blind ? tr('메모에서 읽지 못한 부분은 고치지 않았어요.') : ''), note = r.note, undo = null, lead = r.out; text = r.text;
      if (ops.length) {
        if (!r.failed && this.editor.isEditable && mayApply(ops, r.may)) try { undo = act.apply(ops); } catch (e) { if (!isTold(e)) console.error(e); failed = isTold(e) ? e.message : tr('메모에 넣지 못했어요.'); }
        lead = undo ? r.out || doneText(ops) : act.show(ops);   // 하지 않은 일을 했다고 말하지 않는다
        text = [lead, note && r.text.slice(r.out.length).trim()].filter(Boolean).join('\n\n');
      } else if (r.blind) text = lead = '';
      if (note && r.sure) try { const url = await this.make(note); text = [lead, '[' + (note.title.replace(/[[\]\\]/g, ' ').trim() || tr('제목 없음')) + '](' + url + ')'].filter(Boolean).join('\n\n'); note = null; } catch (e) { failed = e.message; }
      if (!shown()) { bad(failed); return; }
      draw(); const said = shown(); add({ r: 'ai', t: said }, item);
      const hint = [r.partial && tr('메모가 길어서 앞부분만 읽었어요.'), r.cut && !undo && tr('답이 길어서 중간에 끊겼어요.')].filter(Boolean).join(' ');
      if (hint) item.append(h('p', { class: 'dim' }, hint));
      if (failed) item.append(h('p', { class: 'error' }, failed));
      this.acts(item, said, { ...act, note, undo, todo: ops.length > 0 && !undo && { label: doText(ops), run: () => act.apply(ops) } });
    } catch (e) {
      cancelAnimationFrame(raf);
      if (e.name === 'AbortError') { if (shown()) { const t = shown(); draw(); add({ r: 'ai', t }, item); this.acts(item, t, { below: act.below }); } else item.remove(); } else bad(e.message);
    } finally {
      clearInterval(spin); face.src = 'img/taloric.svg';
      if (this.abort === abort) { this.abort = null; this.sync(); this.pull(); }
      this.stage.scrollBy({ top: 60 });
    }
  }
}
function remembered() { try { return localStorage.getItem('notepia.ai'); } catch (e) { return null; } }
function remember(on) { try { localStorage.setItem('notepia.ai', on ? '1' : '0'); } catch (e) { /* 저장 못 해도 지금 화면은 바뀐다 */ } }
