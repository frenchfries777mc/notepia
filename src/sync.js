// 실시간 편집: Yjs 문서를 Supabase 와 맞춘다.
// 내 변경은 notepia_push 로 저장하고(권한은 DB 가 확인), 남의 변경은 "새 변경 있음" 신호를 받으면 notepia_pull 로 읽는다.
// 신호가 끊겨도 주기적으로 읽으므로 늦어질 뿐 빠지지는 않는다.
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';

const PUSH_MS = 250, CURSOR_MS = 150, POLL_LIVE = 30000, POLL_DEAD = 5000, COMPACT_AT = 100;

export function toB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// rpc(name, args), channel(id): Supabase 채널(없으면 주기적으로만 읽는다)
// on: { status(글자), meta(), denied(오류), error(오류) }
export class NoteSync {
  constructor({ id, canEdit, rpc, channel, on }) {
    Object.assign(this, { id, canEdit, rpc, on });
    this.doc = new Y.Doc();
    this.awareness = new Awareness(this.doc);
    if (!canEdit) this.awareness.setLocalState(null);
    this.applied = 0; this.snapSeq = 0; this.pending = []; this.sending = null; this.retry = 0; this.live = false; this.closed = false;
    this.onUpdate = (u, origin) => { if (origin !== this && this.canEdit) { this.pending.push(u); this.on.status('saving'); this.later(PUSH_MS); } };
    this.doc.on('update', this.onUpdate);
    this.onAwareness = (_, origin) => { if (origin !== this) this.sendCursor(); };
    this.awareness.on('update', this.onAwareness);
    this.makeChannel = channel;
  }
  async open() {
    await this.pull();
    if (this.closed) return;
    this.ch = this.makeChannel && this.makeChannel(this.id);
    if (this.ch) {
      this.ch.on('broadcast', { event: 'u' }, ({ payload }) => { if (!(payload && payload.seq <= this.applied)) this.pull().catch(() => {}); });
      this.ch.on('broadcast', { event: 'meta' }, () => this.on.meta());
      this.ch.on('broadcast', { event: 'cursor' }, ({ payload }) => {
        try { applyAwarenessUpdate(this.awareness, fromB64(payload.a), this); } catch (e) { return; }
        if (payload.hello) this.sendCursor();
      });
      this.ch.subscribe((s) => {
        const was = this.live; this.live = s === 'SUBSCRIBED';
        if (this.live && !was) { this.pull().catch(() => {}); this.sendCursor(true); }
        this.poll();
      });
    }
    this.poll();
    this.wake = () => { if (document.visibilityState === 'visible') this.pull().catch(() => {}); this.flush(); };
    window.addEventListener('online', this.wake);
    document.addEventListener('visibilitychange', this.wake);
    this.compact();
  }
  poll() {
    clearInterval(this.pollT);
    if (this.closed) return;
    this.pollT = setInterval(() => { if (document.visibilityState === 'visible') this.pull().catch(() => {}); }, this.live ? POLL_LIVE : POLL_DEAD);
  }
  // 한 번에 하나만 읽고, 읽는 동안 신호가 또 오면 끝난 뒤 한 번 더 읽는다
  pull() {
    if (this.pulling) { this.again = true; return this.pulling; }
    this.pulling = (async () => {
      do {
        this.again = false;
        let r;
        try { r = await this.rpc('pull', { p_note: this.id, p_after: this.applied }); } catch (e) {
          if (e.code === 'notepia_not_found' && !this.closed) this.on.denied(e);
          throw e;
        }
        if (this.closed) return;
        Y.transact(this.doc, () => {
          if (r.snapshot) Y.applyUpdate(this.doc, fromB64(r.snapshot), this);
          r.updates.forEach((u) => Y.applyUpdate(this.doc, fromB64(u), this));
        }, this);
        this.applied = Math.max(this.applied, r.seq); this.snapSeq = Math.max(this.snapSeq, r.snapshot_seq);
      } while (this.again);
    })().finally(() => { this.pulling = null; });
    return this.pulling;
  }
  later(ms) { if (!this.timer && !this.closed) this.timer = setTimeout(() => { this.timer = null; this.flush(); }, ms); }
  flush() {
    if (this.sending) return this.sending;
    if (!this.pending.length || !this.canEdit) return Promise.resolve();
    const batch = this.pending; this.pending = [];
    const merged = batch.length > 1 ? Y.mergeUpdates(batch) : batch[0];
    this.sending = this.rpc('push', { p_note: this.id, p_data: toB64(merged) }).then((seq) => {
      this.retry = 0;
      if (seq === this.applied + 1) this.applied = seq; else if (seq > this.applied && !this.closed) this.pull().catch(() => {});
      if (!this.pending.length) this.on.status('saved');
    }, (e) => {
      if (/forbidden|not_found|login/.test(e.code)) { this.canEdit = false; this.on.denied(e); return; }
      this.pending.unshift(merged);
      if (e.code === 'notepia_too_big') { this.canEdit = false; this.on.error(e); return; }
      this.retry++; this.on.status('offline');
    }).finally(() => {
      this.sending = null;
      const wait = this.retry ? Math.min(30000, 1000 * 2 ** this.retry) : PUSH_MS;
      if (!this.pending.length || !this.canEdit) this.compact();
      else if (!this.closed) this.later(wait);
      else if (this.retry < 6) setTimeout(() => this.flush(), wait);   // 메모를 닫은 뒤에도 남은 변경은 몇 번 더 보내 본다
    });
    return this.sending;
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
  async close() {
    if (this.closed) return;
    clearTimeout(this.timer); clearInterval(this.pollT); clearTimeout(this.curT);
    window.removeEventListener('online', this.wake); document.removeEventListener('visibilitychange', this.wake);
    this.doc.off('update', this.onUpdate); this.awareness.off('update', this.onAwareness);
    if (this.ch) {
      removeAwarenessStates(this.awareness, [this.doc.clientID], this);
      if (this.live && this.canEdit) this.ch.send({ type: 'broadcast', event: 'cursor', payload: { a: toB64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])) } });
    }
    this.closed = true;
    try { await this.flush(); } finally { if (this.ch) this.ch.unsubscribe(); this.awareness.destroy(); }
  }
}
