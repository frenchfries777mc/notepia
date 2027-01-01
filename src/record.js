// 녹음. 메모마다 다른 화면으로 가도 계속되고, 끝내면 시작한 자리에 소리 파일(attachment 에 secs 를 붙인 것)로 넣는다.
// 5초마다 기기에 적어서(offline.js 의 rec/, recd/) 도중에 앱이 꺼지거나 인터넷이 끊겨도 남고, 그 메모를 다시 열면 이어서 올린다.
// 파일 하나는 10MB 까지라 9MB(말소리로 50분쯤)를 넘으면 끊김 없이 다음 파일로 넘긴다.
import { tr } from './i18n.js';
import { h, icon, toast, dialog } from './dom.js';
import { inApp, saveFile } from './shell.js';
import { markSpot, findSpot } from './editor.js';
import { clock } from './sound.js';

const SLICE = 5000, PART = 9 * 1024 * 1024, RETRY = 30000;
const KINDS = [['audio/webm;codecs=opus', 'webm', 24000], ['audio/mp4', 'm4a', 32000], ['audio/ogg;codecs=opus', 'ogg', 24000]];
const kind = () => KINDS.find(([type]) => MediaRecorder.isTypeSupported(type));
const two = (n) => String(n).padStart(2, '0'), stamp = (d) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + '.' + two(d.getMinutes());
const lockName = (id) => 'notepia-rec-' + id;
// 녹음 중이거나 올리는 중인 다른 탭이 있으면 건드리지 않는다. 못 얻으면 거짓
const alone = (id, fn) => (navigator.locks ? navigator.locks.request(lockName(id), { ifAvailable: true }, (l) => (l ? fn() : false)) : fn());

function why(e) {
  if (e.name === 'NotFoundError') return tr('마이크를 찾지 못했어요.');
  if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return inApp ? tr('마이크를 쓸 수 없어요. 기기 설정에서 마이크를 허용하거나 앱을 새로 설치해 주세요.') : tr('마이크를 쓸 수 없어요. 브라우저 설정에서 마이크를 허용해 주세요.');
  return tr('마이크를 켜지 못했어요. 다른 앱이 쓰고 있는지 확인해 주세요.');
}

// 녹음을 시작한 글이 지금 열려 있나. 그 줄을 지웠으면 메모에 넣는다
const here = (c, m) => !!c && c.id === m.note && (c.page || '') === (m.page && c.has(m.page) ? m.page : '');

export class Recorder {
  // box(): 기기에 두는 곳, cur(): 지금 연 메모, upload(메모, 파일), go(메모, 줄): 그 메모(나 데이터베이스 줄의 페이지) 열기
  constructor({ box, cur, upload, go }) {
    Object.assign(this, { box, cur, upload, go: (m) => go(m.note, m.page) }); this.on = null; this.kept = new Map(); this.opening = false; this.job = null;
    this.dot = h('i', { class: 'rec-dot' }); this.time = h('span', { class: 'rec-time' }); this.word = h('span', { class: 'rec-word', role: 'status' });
    this.hold = h('button', { type: 'button', class: 'ghost', onclick: () => this.pause() }); this.done = h('button', { type: 'button', class: 'ghost', onclick: () => this.stop() }, icon('stop'), tr('끝내기'));
    this.bar = h('div', { class: 'rec-bar', role: 'region', 'aria-label': tr('녹음'), hidden: true }, this.dot, this.word, this.time, this.hold, this.done);
    document.body.prepend(this.bar);
    document.addEventListener('visibilitychange', () => { if (this.on && document.visibilityState === 'visible') this.awake(); });
    window.addEventListener('online', () => this.flush());
  }

  toggle(c) { return this.on ? this.stop() : this.start(c); }
  async start(c) {
    if (this.on || this.opening) return;
    this.opening = true; let stream;
    try {
      // 멀리서 말하는 소리까지 담도록, 통화용으로 소리를 깎는 기능은 끈다
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } }); } catch (e) { console.warn(e); toast(why(e)); return; }
      if (this.cur() !== c || !c.editor.isEditable) { stream.getTracks().forEach((t) => t.stop()); return; }
      const s = this.on = { stream, off: this.box(), note: c.id, page: c.page || '', mark: markSpot(c.editor), name: tr('녹음') + ' ' + stamp(new Date()), part: 0, past: 0, paused: false, now: null, ending: [] };
      try { this.begin(s); } catch (e) { console.warn(e); this.close(s); toast(why(e)); return; }
      this.listen(s); this.awake(); this.draw(); s.timer = setInterval(() => this.tick(), 150);
    } finally { this.opening = false; }
  }
  // 파일 하나를 시작한다
  begin(s) {
    const k = kind(), r = new MediaRecorder(s.stream, k ? { mimeType: k[0], audioBitsPerSecond: k[2] } : {}), type = (r.mimeType || (k && k[0]) || 'audio/mp4').split(';')[0];
    const ext = (KINDS.find(([t]) => t.startsWith(type)) || KINDS[1])[1]; s.part++;
    const m = { id: crypto.randomUUID(), note: s.note, page: s.page, name: s.name + (s.part > 1 ? ' (' + s.part + ')' : '') + '.' + ext, type, at: Date.now(), secs: 0, bytes: 0, mark: s.mark, done: false };
    const p = { m, r, blobs: [], n: 0, line: Promise.resolve(), ran: 0, from: performance.now() };
    p.secs = () => (p.ran + (p.from == null ? 0 : performance.now() - p.from)) / 1000;
    if (navigator.locks) p.held = navigator.locks.request(lockName(m.id), () => new Promise((ok) => { p.free = ok; if (p.over) ok(); })).catch(() => {});
    r.ondataavailable = (e) => {
      if (!e.data.size) return;
      const i = p.n++; p.blobs.push(e.data); m.bytes += e.data.size; if (!p.over) m.secs = p.secs(); const now = { ...m };
      p.line = p.line.then(async () => s.off.recPut(now, i, await e.data.arrayBuffer())).catch((x) => console.warn(x));   // 못 적어도 소리는 이 탭에 남아 있다
      if (m.bytes > PART && s.now === p && !s.stopping) this.roll(s);
    };
    p.end = new Promise((ok) => { r.onstop = () => { ok(); if (s.now === p && !s.stopping && this.on === s) { this.stop(); toast(tr('마이크가 꺼져서 녹음을 끝냈어요.')); } }; });
    r.start(SLICE); this.kept.set(m.id, p); s.now = p;
  }
  // 다음 파일을 먼저 켜고 앞의 것을 끝내서 사이가 비지 않게 한다
  roll(s) { const old = s.now; try { this.begin(s); } catch (e) { console.warn(e); return; } s.past += old.secs(); s.ending.push(this.finish(s, old).then(() => this.flush())); }
  async finish(s, p) {
    p.m.secs = p.secs(); p.over = true;
    if (p.r.state !== 'inactive') p.r.stop();
    await p.end; await p.line; p.m.done = true;
    if (p.m.bytes) await s.off.recPut({ ...p.m }).catch(() => {}); else { this.kept.delete(p.m.id); await s.off.recDrop(p.m.id).catch(() => {}); }
    if (p.free) p.free(); await p.held;   // 놓은 뒤에야 메모에 넣는 쪽이 잡을 수 있다
  }
  pause() {
    const s = this.on; if (!s || s.stopping) return; const p = s.now;
    s.paused = !s.paused;
    if (s.paused) { p.ran += performance.now() - p.from; p.from = null; p.r.pause(); } else { p.from = performance.now(); p.r.resume(); }
    this.draw();
  }
  // quiet: 끝내서 기기에 두기만 한다(앱을 닫거나 로그아웃할 때)
  async stop(quiet) {
    const s = this.on; if (!s) return; if (s.stopping) return s.stopping;
    s.stopping = this.finish(s, s.now); this.done.disabled = this.hold.disabled = true;
    await s.stopping; this.close(s); if (quiet) return;
    if (!s.now.m.bytes && s.part === 1) { toast(tr('녹음된 소리가 없어요.')); return; }   // 켜자마자 끝냈다
    const m = (await this.waiting(s.off)).find((x) => x.id === s.now.m.id), c = this.cur();
    if (m && s.off === this.box() && !here(c, m)) this.go(m); else await this.flush();
  }
  close(s) {
    clearInterval(s.timer); s.stream.getTracks().forEach((t) => t.stop()); if (s.ctx) s.ctx.close().catch(() => {}); if (this.on === s) this.on = null;
    if (this.wake) { this.wake.release().catch(() => {}); this.wake = null; } this.draw();
  }
  // 다른 사람으로 바뀌었다. 적어 둔 것은 그 사람의 기기 상자에 남는다
  reset() { const s = this.on; if (s) { s.stopping = Promise.resolve(); s.now.over = true; if (s.now.r.state !== 'inactive') s.now.r.stop(); if (s.now.free) s.now.free(); this.close(s); } this.kept.clear(); }
  async awake() { try { if (navigator.wakeLock) { const w = await navigator.wakeLock.request('screen'); if (this.on) this.wake = w; else w.release(); } } catch (e) { /* 배터리를 아끼는 중 */ } }

  // ---- 위쪽 막대 ----
  listen(s) {
    try { const ctx = s.ctx = new AudioContext(), a = s.ear = ctx.createAnalyser(); a.fftSize = 512; ctx.createMediaStreamSource(s.stream).connect(a); s.wave = new Uint8Array(a.fftSize); if (ctx.state === 'suspended') ctx.resume().catch(() => {}); } catch (e) { s.ear = null; }
  }
  tick() {
    const s = this.on; if (!s) return; this.time.textContent = clock(s.past + s.now.secs()); let top = 0;
    if (s.ear && !s.paused) { s.ear.getByteTimeDomainData(s.wave); for (const v of s.wave) top = Math.max(top, Math.abs(v - 128)); }
    this.dot.style.transform = 'scale(' + (1 + Math.min(1, top / 40)).toFixed(2) + ')';   // 소리가 들어오면 점이 커진다
  }
  draw() {
    const s = this.on; this.bar.hidden = !s; document.documentElement.classList.toggle('rec', !!s);
    if (s) { this.done.disabled = this.hold.disabled = false; this.bar.classList.toggle('held', s.paused); this.word.textContent = s.paused ? tr('녹음 멈춤') : tr('녹음 중'); this.hold.replaceChildren(icon(s.paused ? 'mic' : 'pause'), s.paused ? tr('이어서 녹음') : tr('잠시 멈추기')); this.tick(); }
    if (this.onDraw) this.onDraw(!!s);
  }

  // ---- 메모에 넣기 ----
  async waiting(off) {
    const list = off ? await off.recs().catch(() => []) : [], has = new Set(list.map((m) => m.id));
    return [...list, ...[...this.kept.values()].map((p) => p.m).filter((m) => !has.has(m.id))].sort((a, b) => a.at - b.at);
  }
  // 켤 때 한 번: 도중에 꺼진 녹음을 마무리하고, 아직 못 넣은 것이 있으면 알린다
  async recover() {
    const off = this.box(); if (!off) return;
    for (const m of await this.waiting(off)) if (!m.done && !this.kept.has(m.id)) await alone(m.id, () => (m.bytes ? off.recPut({ ...m, done: true }) : off.recDrop(m.id)));
    await this.flush(); const c = this.cur(), left = (await this.waiting(off)).find((m) => m.done && !here(c, m));
    if (left && off === this.box()) toast(tr('메모에 넣지 못한 녹음이 있어요.'), { label: tr('열기'), run: () => this.go(left) });
  }
  flush() {
    if (this.job) { this.again = true; return this.job; }
    const go = async () => { do { this.again = false; await this.work(); } while (this.again); };
    return (this.job = go().catch((e) => console.error(e)).finally(() => { this.job = null; }));
  }
  async work() {
    clearTimeout(this.t); const c = this.cur(), off = this.box(); if (!c || !off || !c.canEdit) return;
    for (const m of await this.waiting(off)) {
      if (!here(c, m) || !m.done) continue;
      if (c.info.local || !navigator.onLine) { if (!this.told) toast(tr('인터넷에 연결되면 녹음을 메모에 넣을게요.')); this.told = true; return this.later(); }
      if ((await alone(m.id, () => this.put(c, off, m))) === 'stop') return;
    }
    this.told = false;
  }
  later() { this.t = setTimeout(() => this.flush(), RETRY); return 'stop'; }
  async put(c, off, m) {
    const p = this.kept.get(m.id), now = p ? m : (await off.recs()).find((x) => x.id === m.id); if (!now) return null;   // 다른 탭이 먼저 넣었다
    let blob; try { blob = new Blob(p ? p.blobs : await off.recData(m.id, m.note), { type: m.type }); } catch (e) { console.warn(e); return null; }   // 아직 열지 못하는 잠긴 메모의 것
    if (!blob.size) { this.kept.delete(m.id); await off.recDrop(m.id); return null; }
    let path = now.path;
    if (!path) {
      toast(tr('{0} 올리는 중…', m.name));
      try { path = await this.upload(c.id, new File([blob], m.name, { type: m.type })); } catch (e) { if (this.cur() !== c) return 'stop'; if (e.code === 'full') { this.stuck(off, m, blob, e); return 'stop'; } toast(e.message); return this.later(); }
      m.path = path; if (p) p.m.path = path; await off.recPut({ ...m });   // 넣기 전에 꺼져도 두 번 올리지 않는다
    }
    if (this.cur() !== c || !here(c, m) || !c.editor.isEditable) return 'stop';
    let there = false; c.editor.state.doc.descendants((n) => { if (n.attrs.path === path) there = true; });
    if (!there) {
      const { doc, schema, tr: t } = c.editor.state; let at = findSpot(c.editor, m.mark); if (at == null) at = doc.content.size;
      for (let n; (n = doc.nodeAt(at)) && n.type.name === 'attachment' && n.attrs.secs;) at += n.nodeSize;   // 같은 자리의 앞 녹음 다음에
      t.insert(at, [schema.nodes.attachment.create({ path, name: m.name, bytes: blob.size, secs: Math.max(1, Math.round(m.secs)) }), ...(at === doc.content.size ? [schema.nodes.paragraph.create()] : [])]); c.editor.view.dispatch(t);
    }
    this.kept.delete(m.id); await off.recDrop(m.id); toast(tr('녹음을 메모에 넣었어요.')); return null;
  }
  // 저장 공간이 찼거나 권한이 없다. 녹음을 잃지 않게 기기에 파일로 받을 수 있게 한다
  stuck(off, m, blob, e) {
    if (document.querySelector('dialog.rec-stuck[open]')) return;
    const d = dialog(tr('녹음을 올리지 못했어요'), h('p', {}, e.message), h('div', { class: 'row end' },
      h('button', { type: 'button', onclick: async (ev) => {
        const b = ev.currentTarget, end = async (ok) => { if (ok === true) { this.kept.delete(m.id); await off.recDrop(m.id); d.close(); this.flush(); } else if (ok === 'old') toast(tr('앱을 새로 설치하면 기기에 저장할 수 있어요.')); };
        const ok = await saveFile(m.name, blob, (share) => b.replaceWith(h('button', { type: 'button', onclick: share }, tr('기기에 저장')))).catch((x) => { console.warn(x); toast(tr('저장하지 못했어요.')); return false; }); await end(ok);
      } }, tr('기기에 저장')), h('button', { type: 'button', class: 'primary', onclick: () => { d.close(); this.flush(); } }, tr('다시 올리기'))));
    d.classList.add('rec-stuck');
  }
}
