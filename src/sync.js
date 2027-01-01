// 실시간 편집: Yjs 문서를 Supabase 와 맞춘다.
// 내 변경은 notepia_push 로 저장하고(권한은 DB 가 확인), 남의 변경은 "새 변경 있음" 신호를 받으면 notepia_pull 로 읽는다.
// 신호가 끊겨도 주기적으로 읽으므로 늦어질 뿐 빠지지는 않는다.
// 기기에 둔 메모(kept)가 있으면 그것부터 열고 서버와 맞춘다. 내 변경은 서버가 받았다고 할 때까지 기기(store)에도 남는다.
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';

const PUSH_MS = 250, CURSOR_MS = 150, POLL_LIVE = 30000, POLL_DEAD = 5000, COMPACT_AT = 100, SAVE_MS = 1500, CHUNK = 700000;

export function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// rpc(name, args), channel(id): Supabase 채널(없으면 주기적으로만 읽는다)
// store: { key(), put(열쇠, 변경, 지울 열쇠들), save(상태, 올린 열쇠들) } 없으면 기기에 두지 않는다
// ups: 잠근 메모를 열 때, 지난번에 못 올리고 기기에 감춰 둔 편집
// local: 아직 서버에 없는 메모. move 로 진짜 번호를 받을 때까지 기기에만 쌓는다
// on: { status(글자), meta(), comments() 댓글이 바뀌었을 수 있음, denied(오류), locked() 잠겨서 더 못 읽음, error(오류) }
export class NoteSync {
  constructor({ id, canEdit, rpc, channel, on, store, kept, ups, local }) {
    Object.assign(this, { id, canEdit, rpc, on, store, kept, ups, local: !!local });
    this.doc = new Y.Doc();
    this.awareness = new Awareness(this.doc);
    if (!canEdit) this.awareness.setLocalState(null);
    this.applied = 0; this.snapSeq = 0; this.pending = []; this.sending = null; this.batch = []; this.sent = []; this.retry = 0; this.live = false; this.closed = false; this.down = false; this.state = 'saved';
    this.onUpdate = (u, origin) => { if (origin !== this && this.canEdit) { this.wrote = true; this.pending.push(this.hold(u)); this.tell('saving'); this.later(PUSH_MS); } };
    this.doc.on('update', this.onUpdate);
    this.onAwareness = (_, origin) => { if (origin !== this) this.sendCursor(); };
    this.awareness.on('update', this.onAwareness);
    this.makeChannel = channel;
  }
  tell(s) { if (s === 'saved' && this.dirty) s = this.retry || this.local ? 'offline' : 'saving'; this.state = s; this.on.status(s); }
  // 변경 하나를 기기에 적어 둔다. old 는 이 안에 합쳐진 것들
  hold(u, old) { const p = { u, k: this.store && this.store.key(), safe: false }; if (this.store) this.store.put(p.k, u, old).then((ok) => { p.safe = ok; }); return p; }
  async open() {
    const k = this.kept; this.kept = null;
    if (k) {
      Y.transact(this.doc, () => { Y.applyUpdate(this.doc, k.state, this); k.ups.forEach((p) => Y.applyUpdate(this.doc, p.u, this)); }, this);
      this.applied = k.seq; this.snapSeq = k.snap; if (this.canEdit) this.pending = k.ups;
    } else {
      await this.pull(); const ups = this.canEdit && this.ups; this.ups = null;
      if (ups && ups.length) { Y.transact(this.doc, () => ups.forEach((p) => Y.applyUpdate(this.doc, p.u, this)), this); this.pending = ups; }
    }
    if (this.closed) return;
    this.wake = () => { if (document.visibilityState === 'visible') this.pull().catch(() => {}); else this.save(); this.flush(); };
    this.cut = () => { this.down = true; this.tell('offline'); };
    window.addEventListener('online', this.wake); window.addEventListener('offline', this.cut);
    document.addEventListener('visibilitychange', this.wake);
    if (this.local) this.tell('offline'); else this.connect(!!k);
  }
  connect(pull) {
    this.ch = this.makeChannel && this.makeChannel(this.id);
    if (this.ch) {
      this.ch.on('broadcast', { event: 'u' }, ({ payload }) => { if (!(payload && payload.seq <= this.applied)) this.pull().catch(() => {}); });
      this.ch.on('broadcast', { event: 'meta' }, () => this.on.meta());
      this.ch.on('broadcast', { event: 'comment' }, () => this.on.comments());
      this.ch.on('broadcast', { event: 'cursor' }, ({ payload }) => {
        try { applyAwarenessUpdate(this.awareness, fromB64(payload.a), this); } catch (e) { return; }
        if (payload.hello) this.sendCursor();
      });
      this.ch.subscribe((s) => {
        const was = this.live; this.live = s === 'SUBSCRIBED';
        if (this.live && !was) { this.pull().catch(() => {}); this.sendCursor(true); this.on.comments(); }
        this.poll();
      });
    }
    this.poll();
    if (pull) this.pull().then(() => this.compact(), () => {}); else this.compact();
    if (this.pending.length) this.flush();
  }
  // 기기에서 만든 메모가 서버의 번호를 받았다
  move(id) {
    const old = this.id; this.id = id; this.local = false;
    [...this.pending, ...this.batch].forEach((p) => { if (p.k) p.k = p.k.replace(old, id); });
    if (!this.closed) this.connect(true);
  }
  poll() {
    clearInterval(this.pollT);
    if (this.closed) return;
    this.pollT = setInterval(() => { if (document.visibilityState === 'visible') this.pull().catch(() => {}); }, this.live ? POLL_LIVE : POLL_DEAD);
  }
  // 한 번에 하나만 읽고, 읽는 동안 신호가 또 오면 끝난 뒤 한 번 더 읽는다
  pull() {
    if (this.local) return Promise.resolve();
    if (this.pulling) { this.again = true; return this.pulling; }
    this.pulling = (async () => {
      do {
        this.again = false;
        let r;
        try { r = await this.rpc('pull', { p_note: this.id, p_after: this.applied }); } catch (e) {
          if (e.code === 'notepia_not_found' && !this.closed) this.on.denied(e);
          else if (e.code === 'notepia_locked' && !this.closed) this.on.locked();
          else if (e.code === 'net' && !this.closed) { this.down = true; this.tell('offline'); }
          throw e;
        }
        if (this.closed) return;
        Y.transact(this.doc, () => {
          if (r.snapshot) Y.applyUpdate(this.doc, fromB64(r.snapshot), this);
          r.updates.forEach((u) => Y.applyUpdate(this.doc, fromB64(u), this));
        }, this);
        this.applied = Math.max(this.applied, r.seq); this.snapSeq = Math.max(this.snapSeq, r.snapshot_seq);
        if (r.snapshot || r.updates.length || !this.saved) this.saveSoon();
        if (this.down) { this.down = false; if (this.retry) { this.retry = 0; clearTimeout(this.timer); this.timer = null; this.later(0); } this.tell('saved'); }
      } while (this.again);
    })().finally(() => { this.pulling = null; });
    return this.pulling;
  }
  later(ms) { if (!this.timer && !this.closed) this.timer = setTimeout(() => { this.timer = null; this.flush(); }, ms); }
  flush() {
    if (this.sending) return this.sending;
    if (this.local) { if (this.pending.length) this.tell('offline'); return Promise.resolve(); }
    if (!this.pending.length || !this.canEdit) return Promise.resolve();
    let count = 0, size = 0; while (count < this.pending.length && (!count || size + this.pending[count].u.length <= CHUNK)) size += this.pending[count++].u.length;   // 오래 모은 것은 나눠 보낸다
    const batch = this.batch = this.pending.splice(0, count), merged = batch.length > 1 ? Y.mergeUpdates(batch.map((p) => p.u)) : batch[0].u;
    this.sending = this.rpc('push', { p_note: this.id, p_data: toB64(merged) }).then((seq) => {
      this.retry = 0; this.down = false; this.sent.push(...batch.map((p) => p.k)); this.batch = [];
      if (seq === this.applied + 1) this.applied = seq; else if (seq > this.applied && !this.closed) this.pull().catch(() => {});
      this.saveSoon(); if (!this.pending.length) { this.sending = null; this.tell('saved'); }
    }, (e) => {
      this.batch = [];
      if (/forbidden|not_found/.test(e.code)) { this.canEdit = false; this.on.denied(e); return; }
      this.pending.unshift(batch.length > 1 ? this.hold(merged, batch.map((p) => p.k)) : batch[0]);
      if (e.code === 'notepia_too_big') { this.canEdit = false; this.on.error(e); return; }
      this.retry++; if (e.code === 'notepia_locked' && !this.closed) this.on.locked(); else this.tell('offline');
    }).finally(() => {
      this.sending = null;
      const wait = this.retry ? Math.min(30000, 1000 * 2 ** this.retry) : PUSH_MS;
      if (!this.pending.length || !this.canEdit) this.compact();
      else if (!this.closed) this.later(wait);
      else if (this.retry < 6 && !this.safe) setTimeout(() => this.flush(), wait);   // 메모를 닫은 뒤에도 남은 변경은 몇 번 더 보내 본다. 기기에 있으면 offline.js 가 맡는다
    });
    return this.sending;
  }
  // 못 보낸 변경이 모두 기기에 있다
  get safe() { return !!this.store && [...this.pending, ...this.batch].every((p) => p.safe); }
  // 올린 것은 바로 지워야 다음에 켤 때 또 올리지 않는다. 큰 메모만 모아서 적는다
  saveSoon() { if (this.store && !this.saveT && !this.closed) this.saveT = setTimeout(() => this.save(), this.size > 200000 ? SAVE_MS : 0); else if (this.closed) this.save(); }
  save() {
    const due = this.saveT; clearTimeout(this.saveT); this.saveT = null;
    if (!this.store || this.lost || this.local || !(due || this.sent.length || this.closed)) return;
    const state = Y.encodeStateAsUpdate(this.doc); this.saved = true; this.size = state.length;
    this.store.save({ seq: this.applied, snap: this.snapSeq, state }, this.sent.splice(0));
  }
  get dirty() { return !!(this.pending.length || this.sending); }
  // 변경이 많이 쌓였으면 하나로 합친다. 서버에 있는 것을 모두 읽었고 보낼 것이 없을 때만
  compact() {
    if (this.closed || !this.canEdit || this.dirty || this.pulling || this.applied - this.snapSeq < COMPACT_AT) return;
    const upto = this.applied; this.snapSeq = upto;
    this.rpc('compact', { p_note: this.id, p_upto: upto, p_snapshot: toB64(Y.encodeStateAsUpdate(this.doc)) }).catch(() => {});
  }
  sendCursor(hello) {
    if (!this.ch || !this.live || !this.canEdit) return;
    this.hello = this.hello || !!hello;
    if (this.curT) return;
    this.curT = setTimeout(() => {
      this.curT = null;
      const h = this.hello; this.hello = false;
      if (!this.closed) this.ch.send({ type: 'broadcast', event: 'cursor', payload: { a: toB64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])), hello: h } });
    }, CURSOR_MS);
  }
  // send 가 거짓이면 더 보내지 않는다(로그인이 끊겼거나 권한이 없어졌을 때)
  async close(send = true) {
    if (this.closed) return;
    clearTimeout(this.timer); clearInterval(this.pollT); clearTimeout(this.curT);
    window.removeEventListener('online', this.wake); window.removeEventListener('offline', this.cut); document.removeEventListener('visibilitychange', this.wake);
    this.doc.off('update', this.onUpdate); this.awareness.off('update', this.onAwareness);
    if (this.ch) {
      removeAwarenessStates(this.awareness, [this.doc.clientID], this);
      if (this.live && this.canEdit) this.ch.send({ type: 'broadcast', event: 'cursor', payload: { a: toB64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])) } });
    }
    this.closed = true; this.lost = !send;
    try { this.save(); if (send) await this.flush(); this.save(); } finally { if (this.ch) this.ch.unsubscribe(); this.awareness.destroy(); }
  }
}
