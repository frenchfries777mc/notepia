// 인터넷이 없을 때: 내 메모를 기기에 두고, 끊긴 동안 쓴 것을 모아 두었다가 이어지면 올린다.
// 본문은 Yjs 라서 언제 올려도 남의 편집과 합쳐진다. 올린 것이 확인될 때까지 up/ 에 남으므로, 도중에 꺼져도 다시 올릴 뿐 빠지지 않는다(같은 것을 두 번 올려도 결과가 같다).
// 잠근 메모(목록의 locked)는 본문도 사진도 기기에 두지 않는다. 못 올린 편집만 잠금 열쇠로 감춰서 두고, 다음에 열 때 올린다.
//   list 서버에서 받은 목록 / shelf 폴더와 즐겨찾기 / name 내 이름 / doc/<메모> 본문과 정보 / up/<메모>/<시각-…> 아직 못 올린 편집
//   title/<메모> 못 올린 제목 / new/<메모> 기기에서 만든 메모(번호는 임시) / moved/<임시 번호> 서버가 준 번호 / photo/<경로> 본 사진 / text/<경로> 사진과 파일 속 글자
//   rec/<녹음> 메모에 아직 못 넣은 녹음의 정보 / recd/<녹음>/<차례> 그 소리
import { tr } from './i18n.js';
import * as Y from 'yjs';
import { Device } from './device.js';
import { toB64, fromB64 } from './sync.js';
import { fileUrl } from './api.js';
import { seal, unseal } from './lock.js';

const RETRY = 30000, CHUNK = 700000, JOBS = 3;
const idOf = (k) => k.split('/')[1];
const merge = (list) => (list.length > 1 ? Y.mergeUpdates(list) : list[0]);
let now = null, n = 0;

export class Offline {
  // on: { cur() 지금 연 메모 번호, moved(임시, 진짜), synced(), error(오류), copied() }
  constructor({ uid, rpc, on }) { Object.assign(this, { rpc, on, box: new Device(uid), raw: [], shut: new Set(), keys: new Map() }); }
  get solid() { return this.box.solid; }
  async start() {
    await this.box.ready(); now = this;
    const { vals: [list, name, shelf] } = await this.box.read(['list', 'name', 'shelf']);
    this.raw = list || []; this.shut = new Set(this.raw.filter((x) => x.locked).map((x) => x.id)); this.timer = setInterval(() => { if (document.visibilityState === 'visible') this.drain(); }, RETRY);
    return { list: list && (await this.overlay(true)), name, shelf };
  }
  setShelf(shelf) { this.box.write({ put: [['shelf', shelf]] }); }
  setName(name) { this.box.write({ put: [['name', name]] }); }
  stop() { clearInterval(this.timer); this.box.dead = true; if (now === this) now = null; }
  // 내가 누른 로그아웃이 아니면(다른 곳에서 끊김) 못 올린 것이 있을 때는 남겨 두고, 같은 사람이 다시 들어오면 올린다
  async leave() { if (!(await this.unsent()).length) await this.box.clear(); this.stop(); }
  async wipe() { await this.box.clear(); this.stop(); }

  // ---- 목록 ----
  async setList(list) {
    this.raw = list; this.shut = new Set(list.filter((x) => x.locked).map((x) => x.id)); for (const id of this.shut) await this.hide(id);
    const has = new Set(list.map((x) => x.id)), left = new Set(await this.unsent());
    await this.box.write({ put: [['list', list]] });
    for (const k of (await this.box.read([], 'doc/', true)).rows) {   // 지웠거나 더는 볼 수 없는 메모
      const id = idOf(k); if (has.has(id) || left.has(id)) continue;
      const { vals: [d] } = await this.box.read([k]); if (d && !d.info.linked) await this.box.write({ del: [k] });
    }
    await this.box.write({ del: (await this.box.read([], 'text/', true)).rows.filter((k) => !has.has(idOf(k))) });
    return this.overlay(false);
  }
  // 잠근 메모의 글과 사진을 기기에서 지운다
  async hide(id) {
    const r = await Promise.all(['doc/' + id, 'photo/' + id + '/', 'text/' + id + '/'].map((p) => this.box.read([], p, true))), del = r.flatMap((x) => x.rows);
    if (del.length) await this.box.write({ del });
  }
  // 잠그거나(열쇠) 잠금을 없앤다(null)
  async lock(id, key) {
    this.raw = this.raw.map((x) => (x.id === id ? { ...x, locked: !!key } : x)); await this.box.write({ put: [['list', this.raw]] });
    if (!key) { const ups = await this.hidden(id); await this.recSeal(id, this.keys.get(id), null); this.shut.delete(id); this.keys.delete(id); await this.box.write({ put: ups.map((p) => [p.k, p.u]) }); return; }
    this.shut.add(id); this.keys.set(id, key); await this.hide(id);
    const { rows } = await this.box.read([], 'up/' + id + '/'); for (const [k, v] of rows) if (!v.ct) { const s = await seal(key, v); await this.box.write({ fix: [[k, (x) => (x ? s : undefined)]] }); }
    await this.recSeal(id, null, key);
  }
  // 감춰 둔 못 올린 편집. 읽지 못하는 것은 건너뛴다
  async hidden(id) {
    const key = this.keys.get(id), { rows } = await this.box.read([], 'up/' + id + '/'), out = [];
    for (const [k, v] of rows) try { out.push({ k, u: await unseal(key, v), safe: true }); } catch (e) { console.warn(e); }
    return out;
  }
  async texts(paths) { return (await this.box.read(paths.map((p) => 'text/' + p))).vals; }
  // 읽는 사이에 잠근 메모의 글은 두지 않는다
  setText(path, v) { return this.shut.has(path.split('/')[0]) ? null : this.box.write({ put: [['text/' + path, v]] }); }
  // 서버 목록 위에 기기에만 있는 것을 얹는다
  async overlay(off) {
    const [titles, news, ups] = await Promise.all(['title/', 'new/', off && 'up/'].map((p) => (p ? this.box.read([], p, p === 'up/') : { rows: [] }))), t = new Map(titles.rows.map(([k, v]) => [idOf(k), v.t])), at = new Map();
    for (const k of ups.rows) at.set(idOf(k), new Date(parseInt(k.split('/')[2], 10)).toISOString());   // 열쇠 순서가 시각 순서라 마지막 것이 남는다
    const all = [...news.rows.filter(([k]) => !this.raw.some((x) => x.id === idOf(k))).map(([k, v]) => ({ id: idOf(k), title: '', updated_at: v.at, is_public: false, role: 'owner', trashed: false, shared: false, local: true })), ...this.raw]
      .map((x) => ({ ...x, ...(t.has(x.id) && { title: t.get(x.id) }), ...(at.has(x.id) && Date.parse(at.get(x.id)) > Date.parse(x.updated_at) && { updated_at: at.get(x.id) }) }));
    return news.rows.length || at.size ? all.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)) : all;
  }
  learn(info) { this.raw = this.raw.map((x) => (x.id === info.id ? { ...x, title: info.title, role: info.role, is_public: info.is_public, trashed: !!info.trashed } : x)); this.box.write({ fix: [['doc/' + info.id, (d) => d && { ...d, info: { ...d.info, ...info } }]] }); }

  // ---- 메모 하나 ----
  // 기기에 있으면 { id, info, seq, snap, state, ups }. 임시 번호로 불러도 진짜 번호를 준다
  async open(id) {
    try {
      const { vals: [to] } = await this.box.read(['moved/' + id]); if (to) id = to;
      const { vals: [d, t], rows } = await this.box.read(['doc/' + id, 'title/' + id], 'up/' + id + '/');
      if (!d || this.shut.has(id)) return null;
      const seen = this.raw.find((x) => x.id === id);
      return { ...d, id, info: { ...d.info, ...(seen && { title: seen.title, role: seen.role, is_public: seen.is_public, trashed: !!seen.trashed, updated_at: seen.updated_at }), ...(t && { title: t.t }) }, ups: rows.map(([k, u]) => ({ k, u, safe: true })) };
    } catch (e) { return null; }
  }
  key(id) { return 'up/' + id + '/' + Date.now() + '-' + String(n++).padStart(6, '0') + '-' + Math.random().toString(36).slice(2, 8); }
  async put(k, u, old = []) { const id = idOf(k), key = this.keys.get(id); return this.box.write({ put: [[k, key ? await seal(key, u) : u]], del: old }); }
  save(info, { seq, snap, state }, sent) {
    if (this.shut.has(info.id)) return this.box.write({ del: sent });
    return this.box.write({ del: sent, fix: [['doc/' + info.id, (d) => (d && d.seq > seq ? d : { at: d && d.at, info: { ...info, linked: !info.local && !this.raw.some((x) => x.id === info.id) }, seq, snap, state })]] });
  }
  async drop(id) { for (const m of await this.recs()) if (m.note === id) await this.recDrop(m.id); await this.box.write({ del: ['doc/' + id, 'title/' + id, 'new/' + id, ...(await this.box.read([], 'up/' + id + '/', true)).rows] }); }
  async create(folder, id = crypto.randomUUID()) {
    await this.box.write({ put: [['new/' + id, { at: new Date().toISOString(), folder }], ['doc/' + id, { seq: 0, snap: 0, state: Y.encodeStateAsUpdate(new Y.Doc()), info: { id, title: '', role: 'owner', is_public: false, default_role: 'view', local: true } }]] });
    return id;
  }
  async unsent() {
    const all = await Promise.all(['new/', 'title/', 'up/'].map((p) => this.box.read([], p, true)));
    return [...new Set([...all.flatMap((r) => r.rows.map(idOf)), ...(await this.recs()).map((m) => m.note)])];
  }

  // ---- 녹음: 메모에 넣을 때까지 둔다. 잠근 메모의 것은 편집처럼 감추고, 열쇠가 없으면 두지 않는다 ----
  async recs() {
    const { rows } = await this.box.read([], 'rec/'), notes = rows.map(([, m]) => m.note), { vals } = await this.box.read(notes.map((x) => 'moved/' + x));
    return rows.map(([k, m], i) => ({ ...m, id: idOf(k), note: vals[i] || m.note }));
  }
  async recPut(m, i, data) {
    const { vals: [old, to] } = await this.box.read(['rec/' + m.id, 'moved/' + m.note]), note = old ? old.note : to || m.note, key = this.keys.get(note); if (data && this.shut.has(note) && !key) return false;
    return this.box.write({ fix: [['rec/' + m.id, (x) => ({ ...m, note: x ? x.note : note })]], put: data ? [['recd/' + m.id + '/' + String(i).padStart(6, '0'), key ? await seal(key, new Uint8Array(data)) : data]] : [] });
  }
  async recData(id, note) { const { rows } = await this.box.read([], 'recd/' + id + '/'), out = []; for (const [, v] of rows) out.push(await unseal(this.keys.get(note), v)); return out; }
  async recDrop(id) { await this.box.write({ del: ['rec/' + id, ...(await this.box.read([], 'recd/' + id + '/', true)).rows] }); }
  async recSeal(note, from, to) {
    for (const m of await this.recs()) if (m.note === note) for (const k of (await this.box.read([], 'recd/' + m.id + '/', true)).rows) {
      const { vals: [v] } = await this.box.read([k]); if (!v || (to && v.ct)) continue;
      try { const u = await unseal(from, v), s = to ? await seal(to, new Uint8Array(u)) : u; await this.box.write({ fix: [[k, (x) => (x ? s : undefined)]] }); } catch (e) { console.warn(e); }
    }
  }

  // ---- 제목: 나중에 쓴 쪽이 이긴다. 끊긴 동안 남이 바꿨으면 둘 다 남긴다 ----
  rename(id, t, base) { return this.box.write({ fix: [['title/' + id, (r) => ({ base, ...r, t })]] }); }
  async title(id) { const { vals: [r] } = await this.box.read(['title/' + id]); return r && r.t; }
  async sendTitle(id, late) {
    const key = 'title/' + id, { vals: [r, local] } = await this.box.read([key, 'new/' + id]); if (!r || local) return null;
    let t = r.t;
    try {
      if (late) { const { title } = await this.rpc('info', { p_note: id }); if (title && ![t, r.base, r.tried].includes(title)) t = (title + ' (' + (t || tr('제목 없음')) + ')').slice(0, 200); }
      await this.box.write({ fix: [[key, (x) => x && { ...x, tried: t }]] });
      await this.rpc('rename', { p_note: id, p_title: t });
      await this.box.write({ fix: [[key, (x) => (x && x.t !== r.t ? { ...x, base: t } : undefined)]] }); return t;
    } catch (e) { if (/forbidden|not_found/.test(e.code)) await this.box.write({ del: [key] }); throw e; }
  }

  // ---- 모아 둔 것 올리기. 연 메모의 본문은 그 메모의 NoteSync 가 맡는다 ----
  drain() {
    if (this.running) { this.more = true; return this.running; }
    const go = async () => { do { this.more = false; await this.work(); } while (this.more); };
    return (this.running = (navigator.locks ? navigator.locks.request(this.box.name, go) : go()).catch((e) => { if (e.code !== 'net') console.error(e); }).finally(() => { this.running = null; }));
  }
  async work() {
    let did = false;
    const cur = this.on.cur(); if (cur) { const { vals: [to] } = await this.box.read(['moved/' + cur]); if (to && this.on.cur() === cur) this.on.moved(cur, to); }   // 다른 탭이 먼저 올렸다
    try {
      for (const k of (await this.box.read([], 'new/', true)).rows) if (await this.adopt(idOf(k))) did = true;
      for (const id of new Set((await Promise.all(['up/', 'title/'].map((p) => this.box.read([], p, true)))).flatMap((r) => r.rows.map(idOf)))) { const { vals: [to] } = await this.box.read(['moved/' + id]); if (to) await this.rekey(id, to); }
      for (const k of (await this.box.read([], 'title/', true)).rows) try { if ((await this.sendTitle(idOf(k), true)) != null) did = true; } catch (e) { if (!/forbidden|not_found|locked/.test(e.code)) throw e; }
      for (const id of new Set((await this.box.read([], 'up/', true)).rows.map(idOf))) if (id !== this.on.cur() && !this.shut.has(id) && !(await this.box.read(['new/' + id])).vals[0] && (await this.push(id))) did = true;
      for (const id of new Set((await this.recs()).filter((m) => m.done).map((m) => m.note))) {   // 녹음을 넣을 메모가 없어졌거나 고칠 수 없게 됐으면 새 메모로
        if (this.shut.has(id) || id === this.on.cur() || (await this.box.read(['new/' + id])).vals[0]) continue;
        const x = this.raw.find((r) => r.id === id); let role = x && x.role; if (!x) try { role = (await this.rpc('info', { p_note: id })).role; } catch (e) { if (e.code !== 'notepia_not_found') throw e; }
        if ((!role || role === 'view') && (await this.settle(id))) { await this.adoptAll(); did = true; }
      }
    } finally { if (did) this.on.synced(); }
  }
  async push(id) {
    let some = false;
    for (;;) {
      const { rows } = await this.box.read([], 'up/' + id + '/'); if (!rows.length || this.box.dead) return some;
      const part = []; let size = 0; for (const r of rows) { if (part.length && size + r[1].length > CHUNK) break; part.push(r); size += r[1].length; }
      const u = merge(part.map((r) => r[1]));
      try { await this.rpc('push', { p_note: id, p_data: toB64(u) }); } catch (e) {
        if (/forbidden|not_found/.test(e.code)) { if (await this.settle(id)) await this.adoptAll(); return true; }
        if (/too_big|locked/.test(e.code)) return some;
        throw e;
      }
      await this.box.write({ del: part.map((r) => r[0]), fix: [['doc/' + id, (d) => d && { ...d, state: Y.mergeUpdates([d.state, u]) }]] }); some = true;
    }
  }
  async adoptAll() { for (const k of (await this.box.read([], 'new/', true)).rows) await this.adopt(idOf(k)); }
  // 기기에서 만든 메모를 서버에 만든다
  async adopt(tmp) {
    let { vals: [id, mine] } = await this.box.read(['moved/' + tmp, 'new/' + tmp]);
    if (!id) {
      try { id = await this.rpc('create'); } catch (e) { if (e.code !== 'notepia_note_limit') throw e; if (!this.full) this.on.error(e); this.full = true; return false; }
      await this.box.write({ put: [['moved/' + tmp, id]] });
      if (mine && mine.folder) await this.rpc('put', { p_note: id, p_folder: mine.folder }).catch(() => {});   // 그 사이 지운 폴더면 폴더 없이 둔다
    }
    if (this.on.cur() === tmp) this.on.moved(tmp, id);
    await this.rekey(tmp, id); return true;
  }
  async rekey(tmp, id) {
    const { vals: [d, t], rows } = await this.box.read(['doc/' + tmp, 'title/' + tmp], 'up/' + tmp + '/');
    await this.box.write({ put: rows.map(([k, u]) => [k.replace(tmp, id), u]), del: ['doc/' + tmp, 'title/' + tmp, 'new/' + tmp, ...rows.map((r) => r[0])],
      fix: [...(d ? [['doc/' + id, (x) => x || { ...d, info: { ...d.info, id, local: false } }]] : []), ...(t ? [['title/' + id, (x) => x || t]] : [])] });
  }
  // 더는 고칠 수 없는 메모. 못 올린 편집이 있으면 내 새 메모로 옮겨 담고, 기기에 둔 것은 버린다
  async settle(id) {
    const { vals: [d, t], rows } = await this.box.read(['doc/' + id, 'title/' + id], 'up/' + id + '/'), takes = (await this.recs()).filter((m) => m.note === id), saved = rows.length + takes.length > 0;
    if (saved) {
      const to = crypto.randomUUID(), state = merge([...(d ? [d.state] : []), ...rows.map((r) => r[1]), ...(d || rows.length ? [] : [Y.encodeStateAsUpdate(new Y.Doc())])]), info = { id: to, title: '', role: 'owner', is_public: false, default_role: 'view', local: true };
      await this.box.write({ put: [['new/' + to, { at: new Date().toISOString() }], [this.key(to), state], ['doc/' + to, { seq: 0, snap: 0, state, info }], ['title/' + to, { base: '', t: (((t && t.t) || (d && d.info.title) || tr('제목 없음')) + ' ' + tr('(사본)')).slice(-200) }]],
        del: ['doc/' + id, 'title/' + id, ...rows.map((r) => r[0])], fix: takes.map((m) => ['rec/' + m.id, (x) => x && { ...x, note: to }]) });
      this.on.copied();
    } else await this.drop(id);
    return saved;
  }

  // ---- 열지 않은 메모도 기기에 둔다. 바뀐 것만 받는다 ----
  async mirror() {
    if (!this.solid) return; if (this.copying) { this.again = true; return; }
    this.copying = true; let i = 0, stop = false; const list = this.raw;
    const job = async () => {
      while (i < list.length && !stop && !this.box.dead) {
        const x = list[i++], key = 'doc/' + x.id; if (x.id === this.on.cur() || this.shut.has(x.id)) continue;
        try {
          const { vals: [d] } = await this.box.read([key]); if (d && d.at === x.updated_at) continue;
          const r = await this.rpc('pull', { p_note: x.id, p_after: d ? d.seq : 0 }), doc = new Y.Doc();
          Y.transact(doc, () => { if (d) Y.applyUpdate(doc, d.state); if (r.snapshot) Y.applyUpdate(doc, fromB64(r.snapshot)); r.updates.forEach((u) => Y.applyUpdate(doc, fromB64(u))); });
          const state = Y.encodeStateAsUpdate(doc); doc.destroy();
          await this.box.write({ fix: [[key, (y) => (this.shut.has(x.id) ? undefined : y && y.seq > r.seq ? y : { seq: r.seq, snap: r.snapshot_seq, state: y ? Y.mergeUpdates([y.state, state]) : state, at: x.updated_at, info: { default_role: 'view', ...(y && y.info), id: x.id, title: x.title, role: x.role, is_public: x.is_public, linked: false } })]] });
        } catch (e) { if (e.code && !/not_found|locked/.test(e.code)) stop = true; }
      }
    };
    await Promise.all(Array.from({ length: JOBS }, job)); this.copying = false;
    if (this.again) { this.again = false; this.mirror(); }
  }
  // 찾기와 AI 가 메모를 읽을 때: 서버가 먼저고, 끊겼거나 아직 안 올린 메모면 기기에서
  async read(name, args) {
    try { return await this.rpc(name, args); } catch (e) {
      if (name !== 'pull' || !/^net$|not_found/.test(e.code)) throw e;
      const k = await this.open(args.p_note); if (!k || (e.code !== 'net' && !k.info.local)) throw e;
      return { seq: k.seq, snapshot_seq: k.snap, snapshot: toB64(merge([k.state, ...k.ups.map((p) => p.u)])), updates: [] };
    }
  }
}

// 사진과 PDF 는 한 번 보면 기기에 둔다. 경로가 같으면 내용도 같다. 잠근 메모의 것은 브라우저에도 남기지 않는다
export async function fileKept(path) {
  const o = now, get = async (how) => { const r = await fetch(await fileUrl(path), how); if (!r.ok) throw new Error('file ' + r.status); return r.blob(); };
  if (!o || !o.solid) return get(); if (o.shut.has(path.split('/')[0])) return get({ cache: 'no-store' });
  const key = 'photo/' + path, { vals: [hit] } = await o.box.read([key]).catch(() => ({ vals: [] }));
  if (hit) return new Blob([hit.data], { type: hit.type });
  const b = await get(); b.arrayBuffer().then((data) => (o.shut.has(path.split('/')[0]) ? null : o.box.write({ put: [[key, { data, type: b.type }]] }))).catch(() => {}); return b;
}
export async function photoUrl(path) {
  if (!now || !now.solid) return fileUrl(path);
  try { return URL.createObjectURL(await fileKept(path)); } catch (e) { return fileUrl(path); }
}
// 녹음과 소리 파일. 커서 기기에는 두지 않는다. 잠근 메모의 것은 브라우저에도 남기지 않는다
export async function soundBlob(path) {
  const url = await fileUrl(path), shut = now && now.shut.has(path.split('/')[0]); let r;
  try { r = await fetch(url, shut ? { cache: 'no-store' } : {}); } catch (e) { throw Object.assign(e, { code: 'net' }); }
  if (!r.ok) throw Object.assign(new Error('audio ' + r.status), r.status >= 500 ? { code: 'net' } : {}); return r.blob();
}
