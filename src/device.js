// 기기에 두는 상자(IndexedDB). 사람마다 따로이고, 열쇠는 "종류/메모 번호/…" 꼴의 글자다. 무엇을 넣는지는 offline.js 가 정한다.
// 저장소를 못 쓰는 브라우저에서는 이 탭의 메모리에만 둔다(solid 가 거짓).
const range = (p) => IDBKeyRange.bound(p, p + '\uffff');

export class Device {
  constructor(uid) { this.name = 'notepia.' + uid; this.mem = null; this.dead = false; }
  get solid() { return !this.mem && !this.dead; }
  open() {
    return (this.db ||= new Promise((ok, no) => {
      setTimeout(() => no(new Error('늦음')), 4000);
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onerror = () => no(r.error);
      r.onsuccess = () => { const d = r.result; d.onclose = () => { this.db = null; }; d.onversionchange = () => { d.close(); this.db = null; }; ok(d); };
    }));
  }
  async ready() { try { await this.open(); } catch (e) { this.mem = new Map(); } return this; }
  async tx(mode, work) {
    for (let again = true; ; again = false) {
      try {
        const d = await this.open();
        return await new Promise((ok, no) => { const t = d.transaction('kv', mode), out = work(t.objectStore('kv')); t.oncomplete = () => ok(out); t.onerror = t.onabort = () => no(t.error || new Error('중단')); });
      } catch (e) { if (!again || (e && e.name === 'QuotaExceededError')) throw e; this.db = null; }   // 휴대폰은 뒤로 간 앱의 연결을 끊기도 한다. 한 번 다시 연다
    }
  }
  // 한 순간의 값: 열쇠들의 값과, prefix 로 시작하는 것 전부([열쇠, 값], keysOnly 면 열쇠만)
  async read(keys, prefix, keysOnly) {
    if (this.dead) return { vals: keys.map(() => undefined), rows: [] };
    if (this.mem) return { vals: keys.map((k) => this.mem.get(k)), rows: prefix ? [...this.mem].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).map((r) => (keysOnly ? r[0] : r)) : [] };
    const q = await this.tx('readonly', (s) => ({ vals: keys.map((k) => s.get(k)), ks: prefix && s.getAllKeys(range(prefix)), vs: prefix && !keysOnly && s.getAll(range(prefix)) }));
    return { vals: q.vals.map((r) => r.result), rows: !prefix ? [] : keysOnly ? q.ks.result : q.ks.result.map((k, i) => [k, q.vs.result[i]]) };
  }
  // 한꺼번에 쓴다. fix: [[열쇠, 지금 값 → 새 값(undefined 면 지움)]]. 못 쓰면 거짓
  async write({ put = [], del = [], fix = [] }) {
    if (this.dead) return false;
    if (this.mem) {
      for (const [k, f] of fix) { const v = f(this.mem.get(k)); if (v === undefined) this.mem.delete(k); else this.mem.set(k, v); }
      put.forEach(([k, v]) => this.mem.set(k, v)); del.forEach((k) => this.mem.delete(k)); return false;
    }
    const go = () => this.tx('readwrite', (s) => {
      for (const [k, f] of fix) { const r = s.get(k); r.onsuccess = () => { const v = f(r.result); if (v === undefined) s.delete(k); else s.put(v, k); }; }
      put.forEach(([k, v]) => s.put(v, k)); del.forEach((k) => s.delete(k));
    });
    try { await go(); return true; } catch (e) {
      if (put.length && put.every(([k]) => k.startsWith('photo/'))) return false;
      try { await this.tx('readwrite', (s) => s.delete(range('photo/'))); await go(); return true; } catch (x) { return false; }   // 자리가 모자라면 사진부터 비운다
    }
  }
  async clear() { if (this.mem) this.mem.clear(); else if (!this.dead) await this.tx('readwrite', (s) => { s.clear(); }).catch(() => {}); }
}
