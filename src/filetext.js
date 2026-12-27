// 사진과 파일 속 글자(찾기가 쓴다). 한 번 읽은 글은 기기와 서버(notepia_texts)에 남겨 다시 읽지 않는다. 경로가 같으면 내용도 같다.
// 파일은 이 기기에서 풀어서 공짜다. 사진과 스캔한 쪽은 탈로릭 사용량을 쓰므로, 방금 올린 것과 사용자가 누른 것만 읽는다.
import { fileBlob } from './api.js';
import { filePages, pdfPages, isPicture, canRead } from './files.js';
import { readPhotos, toJpeg } from './ai.js';

const JOBS = 2, ASK = 20, BATCH = 4, AUTO = 4;   // AUTO: 올린 PDF 에서 바로 읽는 스캔한 쪽. 더 길면 눌렀을 때
const clean = (t) => t.replace(/\0/g, '').replace(/\p{Surrogate}/gu, '');   // DB 가 받지 않는 글자
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const picture = (f) => f.photo || isPicture(f.name);

export class FileTexts {
  // box(): 기기에 두는 곳, onChange: 글이 더 들어왔을 때
  constructor({ rpc, box, onChange }) { Object.assign(this, { rpc, box, onChange }); this.clear(); }
  // got: 경로 → { text, left }. left 는 그림이라 못 읽은 쪽(사진은 [1]) / bad: 이 기기에서 못 여는 파일 / failed: 연결이 끊겨 못 읽음
  clear() { this.turn = {}; this.got = new Map(); this.bad = new Set(); this.failed = new Set(); this.busy = new Set(); this.queue = []; this.jobs = 0; this.reading = null; this.line = Promise.resolve(); this.noServer = false; clearTimeout(this.t); this.t = null; }
  text(path) { const v = this.got.get(path); return v ? v.text : ''; }
  get loading() { return this.busy.size > 0; }
  retry() { this.failed.clear(); }
  stop() { this.queue.forEach((f) => this.busy.delete(f.path)); this.queue = []; }
  missed(files) { return new Set(files.filter((f) => this.failed.has(f.path)).map((f) => f.path)).size; }
  changed() { if (!this.t) this.t = setTimeout(() => { this.t = null; this.onChange(); }, 80); }
  // 아직 안 읽은 사진과 스캔한 쪽
  unread(files) {
    const seen = new Set(), out = [];
    for (const f of files) { const v = this.got.get(f.path); if (!v || seen.has(f.path) || this.bad.has(f.path)) continue; seen.add(f.path); v.left.forEach((page) => out.push({ f, page })); }
    return out;
  }
  // 글을 아직 모르는 파일을 기기, 서버, 파일 순서로 알아 온다. 여러 번 불러도 겹쳐 읽지 않는다
  async fill(files) {
    const list = [...new Map(files.map((f) => [f.path, f])).values()].filter((f) => (picture(f) || canRead(f.name)) && ![this.got, this.bad, this.failed, this.busy].some((s) => s.has(f.path)));
    if (!list.length) return;
    const turn = this.turn, box = this.box(); list.forEach((f) => this.busy.add(f.path));
    const kept = await box.texts(list.map((f) => f.path)).catch(() => []); if (turn !== this.turn) return;
    const ask = list.filter((f, i) => {
      const v = kept[i]; if (!v) return true;
      this.put(f, v); if (!v.up) this.send(f, v);
      if (v.left.length) return true;   // 다른 기기가 더 읽었을 수 있다
      this.busy.delete(f.path); return false;
    });
    this.changed();
    for (const part of chunks(ask, ASK)) {
      let rows = [], bad = false;
      if (!this.noServer) try { rows = await this.rpc('texts', { p_paths: part.map((f) => f.path) }); } catch (e) { if (e.code === 'setup') this.noServer = true; else bad = true; }
      if (turn !== this.turn) return;
      const has = new Map(rows.map((r) => [r.path, r]));
      for (const f of part) {
        const r = has.get(f.path), mine = this.got.get(f.path);
        if (r && (!mine || r.left.length < mine.left.length)) { this.put(f, r); box.setText(f.path, { text: r.text, left: r.left, up: 1 }); }
        if (this.got.has(f.path)) this.busy.delete(f.path);
        else if (bad) { this.busy.delete(f.path); this.failed.add(f.path); }
        else if (picture(f)) { this.got.set(f.path, { text: '', left: [1] }); this.busy.delete(f.path); }
        else this.queue.push(f);
      }
      this.changed(); this.pump();
    }
  }
  put(f, v) { this.got.set(f.path, { text: v.text.normalize('NFC'), left: v.left }); }
  pump() { while (this.jobs < JOBS && this.queue.length) this.open(this.queue.shift()); }
  async open(f, blob) {
    const turn = this.turn; this.jobs++; this.busy.add(f.path);
    try {
      const b = blob || (await fileBlob(f.path)); if (turn !== this.turn) return;
      const { pages, left } = await filePages(f.name, b); if (turn !== this.turn) return;
      this.save(f, { text: clean(pages.join('\f')), left });
    } catch (e) { if (turn === this.turn) this[e.code || !navigator.onLine ? 'failed' : 'bad'].add(f.path); }   // 암호가 걸렸거나 깨진 파일은 bad
    finally { if (turn === this.turn) { this.jobs--; this.busy.delete(f.path); this.changed(); this.pump(); } }
  }
  save(f, v) { this.put(f, v); this.box().setText(f.path, v); this.send(f, v); }
  async send(f, v) {
    if (this.noServer) return; const box = this.box();
    try { await this.rpc('text_save', { p_path: f.path, p_text: v.text, p_left: v.left }); } catch (e) { if (e.code === 'setup') this.noServer = true; if (!/forbidden|not_found|bad|too_big/.test(e.code)) return; }   // 못 올렸으면 다음에 다시. 열람만 되는 메모는 이 기기에만 둔다
    box.setText(f.path, { ...v, up: 1 });
  }
  // 방금 올린 파일들: [{ path, name, photo, blob }]
  async added(list) {
    const turn = this.turn, shots = list.filter(picture), docs = list.filter((f) => !picture(f) && canRead(f.name));
    shots.forEach((f) => this.got.set(f.path, { text: '', left: [1] }));
    for (const f of docs) { await this.open(f, f.blob); if (turn !== this.turn) return; }
    const scans = docs.flatMap((f) => { const u = this.unread([f]); return u.length <= AUTO ? u : []; });
    await this.read([...this.unread(shots), ...scans]).catch(() => {});   // 사용량이 없거나 끊기면 안 읽은 사진으로 남는다
  }
  // 사진과 쪽들(unread 가 준 것)을 AI 로 읽는다. 한 번에 한 묶음씩, 읽은 데까지 남긴다
  read(units) {
    const turn = this.turn, go = () => (turn === this.turn ? this.look(units, turn) : null);
    const p = this.line.then(go); this.line = p.catch(() => {}); return p;
  }
  async look(units, turn) {
    const left = ({ f, page }) => { const v = this.got.get(f.path); return !!v && v.left.includes(page) && !this.bad.has(f.path); };
    let todo = units.filter(left), size = BATCH, last = {}; if (!todo.length) return;
    const all = todo.length; this.reading = { done: 0, all }; this.changed();
    try {
      while (todo.length) {
        const part = todo.slice(0, size), images = [], shown = [];
        for (const u of part) {
          if (last.path !== u.f.path) last = { path: u.f.path, blob: u.f.blob || (await fileBlob(u.f.path)) };
          try { images.push(await toJpeg(picture(u.f) ? last.blob : (await pdfPages(last.blob, u.page, 1)).pages[0])); shown.push(u); } catch (e) { this.bad.add(u.f.path); }
        }
        if (turn !== this.turn) return;
        const texts = images.length ? await readPhotos(images) : []; if (turn !== this.turn) return;
        const files = new Map(); let got = 0;
        texts.forEach((t, i) => {
          if (t === null) return; got++;
          const { f, page } = shown[i], v = files.get(f) || { pages: this.got.get(f.path).text.split('\f'), left: this.got.get(f.path).left };
          const had = v.pages[page - 1]; v.pages[page - 1] = [had, clean(t).replace(/\f/g, '\n')].filter(Boolean).join('\n'); files.set(f, { ...v, left: v.left.filter((x) => x !== page) });
        });
        for (const [f, v] of files) this.save(f, { text: v.pages.join('\f'), left: v.left });
        if (got < texts.length) { if (size === 1) return; size = 1; }   // 답이 길어 끊겼다. 하나씩 다시
        todo = todo.filter(left); this.reading = { done: all - todo.length, all }; this.changed();
      }
    } finally { if (turn === this.turn) { this.reading = null; this.changed(); } }
  }
}
// 찾은 자리가 몇 쪽인지. 한 쪽뿐이면 0
export const pageAt = (text, at) => (text.includes('\f') ? text.slice(0, at).split('\f').length : 0);
