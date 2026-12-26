// 옛 형식(hwp, doc, xls, ppt)과 rtf → 글. 파일 꼴은 각 회사가 공개한 문서(MS-CFB, MS-DOC, MS-XLS, MS-PPT, 한글 문서 파일 형식 5.0)를 따른다.
import office from './office.cjs';

const LOCKED = '암호가 걸린 파일이에요', BROKEN = '파일이 깨졌거나 모르는 형식이에요';
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const utf16 = (b) => new TextDecoder('utf-16le').decode(b);
const byCode = (cp) => { const n = { 949: 'euc-kr', 1200: 'utf-16le', 932: 'shift_jis', 936: 'gbk', 950: 'big5', 65001: 'utf-8' }[cp] || 'windows-' + cp; try { return new TextDecoder(n); } catch (e) { return new TextDecoder('windows-1252'); } };
export const isOld = (b) => b.length > 512 && view(b).getUint32(0) === 0xd0cf11e0;

// ---- 묶음 파일(CFB): 안에 든 흐름을 이름으로 꺼낸다 ----
export function openCfb(b) {
  const v = view(b), big = 1 << v.getUint16(30, true), small = 1 << v.getUint16(32, true), cut = v.getUint32(56, true), END = 0xfffffffa, max = Math.ceil(b.length / big);
  const at = (s) => (s + 1) * big, u32 = (o) => { if (o + 4 > b.length) throw new Error(BROKEN); return v.getUint32(o, true); };
  const fats = []; for (let i = 0; i < 109; i++) { const s = u32(76 + i * 4); if (s < END) fats.push(s); }
  for (let s = u32(68), n = 0; s < END && n < max; n++) { for (let i = 0; i < big / 4 - 1; i++) { const x = u32(at(s) + i * 4); if (x < END) fats.push(x); } s = u32(at(s) + big - 4); }
  const next = (s) => u32(at(fats[Math.floor(s / (big / 4))]) + (s % (big / 4)) * 4);
  const chain = (first, step, limit) => { const out = []; for (let s = first; s < END; s = step(s)) { if (out.length > limit) throw new Error(BROKEN); out.push(s); } return out; };
  const join = (list, size, from, src) => { const out = new Uint8Array(list.length * size); list.forEach((s, i) => { const o = from(s); out.set(src.subarray(o, o + size), i * size); }); return out; };
  const read = (first) => join(chain(first, next, max), big, at, b);
  const dir = read(u32(48)), dv = view(dir), mini = read(u32(60)), mv = view(mini), all = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) { const n = dv.getUint16(o + 64, true); all.push({ name: n > 2 ? utf16(dir.subarray(o, o + n - 2)) : '', kind: dir[o + 66], left: dv.getUint32(o + 68, true), right: dv.getUint32(o + 72, true), child: dv.getUint32(o + 76, true), first: dv.getUint32(o + 116, true), size: dv.getUint32(o + 120, true) }); }
  const pool = read(all[0].first), paths = new Map(), seen = new Set(), walk = (i, base) => { const e = all[i]; if (!e || seen.has(i)) return; seen.add(i); walk(e.left, base); if (e.kind === 2) paths.set(base + e.name, e); if (e.kind === 1) walk(e.child, base + e.name + '/'); walk(e.right, base); };
  walk(all[0].child, '');
  return { names: [...paths.keys()], get(name) {
    const e = paths.get(name); if (!e) return null;
    const all = e.size < cut ? join(chain(e.first, (s) => { if (s * 4 + 4 > mini.length) throw new Error(BROKEN); return mv.getUint32(s * 4, true); }, mini.length / 4), small, (s) => s * small, pool) : read(e.first);
    return all.subarray(0, e.size);
  } };
}
async function inflate(b) {
  const r = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), out = []; let n = 0;
  for (;;) {
    let x; try { x = await r.read(); } catch (e) { if (n) break; throw new Error(BROKEN); }   // 끝에 군더더기가 붙은 흐름은 거기까지만 쓴다
    if (x.done) break; out.push(x.value); n += x.value.length; if (n > 1e8) throw new Error('압축을 풀면 너무 커요');
  }
  const all = new Uint8Array(n); let o = 0; for (const c of out) { all.set(c, o); o += c.length; } return all;
}

// ---- 한글 5.0 이상 ----
// 배포용 문서: 본문이 문서 안에 든 열쇠로 잠겨 있다(암호가 아니라 누구나 열어 보는 문서)
export async function openShared(b) {
  const v = view(b), head = v.getUint32(0, true); let o = 4, size = head >>> 20; if (size === 0xfff) { size = v.getUint32(4, true); o = 8; }
  if ((head & 0x3ff) !== 28 || size < 256) throw new Error(BROKEN);
  const d = b.slice(o, o + 256), rest = b.subarray(o + size, b.length - ((b.length - o - size) % 16)); let seed = view(d).getUint32(0, true); const off = 4 + (seed & 15);
  const rand = () => { seed = (Math.imul(seed, 214013) + 2531011) >>> 0; return (seed >>> 16) & 0x7fff; };
  for (let i = 0, n = 0, k = 0; i < 256; i++, n--) { if (!n) { k = rand() & 255; n = (rand() & 15) + 1; } if (i >= 4) d[i] ^= k; }
  const key = await crypto.subtle.importKey('raw', d.slice(off, off + 16), 'AES-CBC', false, ['encrypt', 'decrypt']), iv = new Uint8Array(16);
  // 브라우저에는 ECB 가 없다. CBC 로 풀고 앞 블록을 다시 XOR 하면 같다. 맨 끝에는 CBC 가 바라는 채움 블록을 만들어 붙인다
  const pad = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv: rest.slice(-16) }, key, new Uint8Array(0))), full = new Uint8Array(rest.length + 16); full.set(rest); full.set(pad, rest.length);
  const out = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, full)); for (let i = 16; i < out.length; i++) out[i] ^= rest[i - 16];
  return out;
}
function hwpText(b) {   // 문단 글
  const v = view(b); let out = '';
  for (let i = 0; i + 1 < b.length; i += 2) {
    const c = v.getUint16(i, true);
    if (c >= 32) out += String.fromCharCode(c); else if (c === 10) out += '\n'; else if (c === 24 || c === 30) out += c === 24 ? '-' : ' '; else if (c === 31) out += ' ';
    else if (c !== 0 && c !== 13 && !(c >= 25 && c <= 29)) { if (c === 9) out += '\t'; i += 14; }   // 표, 그림 같은 것의 자리
  }
  return out;
}
export function hwpSection(b) {
  const v = view(b), out = [], tables = [];   // 표 안의 표도 있어서 쌓아 둔다
  const put = (t) => { const x = tables.at(-1); if (x && x.cell) x.cell.push(t); else out.push(t); };
  const close = () => { const { rows } = tables.pop(), md = office.mdTable(rows.map((r) => Array.from(r || [], (c) => (c || []).join(' ')))); if (md) put('\n' + md + '\n'); };
  for (let o = 0; o + 4 <= b.length;) {
    const head = v.getUint32(o, true), tag = head & 0x3ff, level = (head >>> 10) & 0x3ff; let size = head >>> 20; o += 4;
    if (size === 0xfff) { if (o + 4 > b.length) break; size = v.getUint32(o, true); o += 4; }
    const d = b.subarray(o, o + size); o += size;
    while (tables.length && level < tables.at(-1).level) close();
    const t = tables.at(-1);
    if (tag === 67) put(hwpText(d)); else if (tag === 77) tables.push({ level, rows: [], cell: null });
    else if (tag === 72 && t && level === t.level && d.length >= 12) { const col = view(d).getUint16(8, true), row = view(d).getUint16(10, true); if (row < 5000 && col < 500) (t.rows[row] = t.rows[row] || [])[col] = t.cell = []; }
    else if (tag === 88 && d.length > 6) put('$' + utf16(d.subarray(6, 6 + 2 * view(d).getUint16(4, true))) + '$');   // 한글 수식 글
  }
  while (tables.length) close();
  return out.join('\n');
}
async function hwp(z) {
  const flags = view(z.get('FileHeader')).getUint32(36, true); if (flags & 2) throw new Error(LOCKED);
  const shared = !!(flags & 4), dir = shared ? 'ViewText/' : 'BodyText/', names = z.names.filter((n) => n.startsWith(dir + 'Section')).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)), out = [];
  for (const n of names) { let b = z.get(n); if (shared) b = await openShared(b); if (flags & 1) b = await inflate(b); out.push(hwpSection(b)); }
  return out.join('\n');
}

// ---- 워드 97~2003 ----
function doc(z) {
  const w = z.get('WordDocument'), v = view(w), flags = v.getUint16(10, true); if (flags & 0x100) throw new Error(LOCKED);
  let text = '';
  if (v.getUint16(2, true) < 0xc1) text = byCode(949).decode(w.subarray(v.getUint32(24, true), v.getUint32(28, true)));   // 워드 95 이전
  else {
    const t = z.get(flags & 0x200 ? '1Table' : '0Table'), tv = view(t), end = v.getUint32(0x1a2, true) + v.getUint32(0x1a6, true); let o = v.getUint32(0x1a2, true);
    while (o < end && t[o] === 1) o += 3 + tv.getUint16(o + 1, true);
    if (t[o] !== 2) throw new Error(BROKEN);
    const n = (tv.getUint32(o + 1, true) - 4) / 12; o += 5;
    for (let i = 0; i < n; i++) {
      const len = tv.getUint32(o + i * 4 + 4, true) - tv.getUint32(o + i * 4, true), fc = tv.getUint32(o + (n + 1) * 4 + i * 8 + 2, true), at = fc & 0x3fffffff;
      text += fc & 0x40000000 ? byCode(1252).decode(w.subarray(at / 2, at / 2 + len)) : utf16(w.subarray(at, at + len * 2));
    }
  }
  for (let p = ''; p !== text;) { p = text; text = text.replace(/\x13[^\x13\x14\x15]*(?:\x14([^\x13\x15]*))?\x15/g, '$1'); }   // 필드는 보이는 결과만
  return text.replace(/\x07\x07/g, ' |\n').replace(/\x07/g, ' | ').replace(/[\r\x0b\x0c]/g, '\n').replace(/\x1e/g, '-').replace(/[\x00-\x08\x0e-\x1f]/g, '');
}

// ---- 엑셀 97~2003 ----
const DATES = { 14: 'd', 15: 'd', 16: 'd', 17: 'd', 18: 't', 19: 't', 20: 't', 21: 't', 22: 'dt', 45: 't', 46: 't', 47: 't' };
function xls(b) {
  const v = view(b), recs = []; for (let o = 0; o + 4 <= b.length;) { const n = v.getUint16(o + 2, true); recs.push({ at: o, type: v.getUint16(o, true), d: b.subarray(o + 4, o + 4 + n) }); o += 4 + n; }
  const old = view(recs[0].d).getUint16(0, true) < 0x600, u16 = (d, o) => view(d).getUint16(o, true), f64 = (d, o) => view(d).getFloat64(o, true);
  let dec = byCode(1252), d1904 = false, sst = []; const sheets = [], formats = {}, xfs = [];
  // 글은 다음 기록(CONTINUE)으로 이어질 수 있고, 이어질 때마다 글자 크기 표시가 다시 온다
  const reader = (i) => {
    let d = recs[i].d, o = 0; const more = () => { if (o < d.length) return true; if (!recs[i + 1] || recs[i + 1].type !== 0x3c) return false; d = recs[++i].d; o = 0; return true; };
    const byte = () => (more() ? d[o++] : 0), num = (n) => { let x = 0; for (let k = 0; k < n; k++) x += byte() * 2 ** (8 * k); return x; };
    const str = (n) => {
      if (old) { const s = dec.decode(d.subarray(o, o + n)); o += n; return s; }
      let f = byte(); const rich = f & 8 ? num(2) : 0, ext = f & 4 ? num(4) : 0; let s = '';
      while (n > 0) { if (o >= d.length) { if (!more()) break; f = byte(); } const w = f & 1 ? 2 : 1, k = Math.min(n, Math.floor((d.length - o) / w)); if (!k) break; const p = d.subarray(o, o + k * w); s += w === 2 ? utf16(p) : Array.from(p, (c) => String.fromCharCode(c)).join(''); o += k * w; n -= k; }
      for (let k = rich * 4 + ext; k > 0 && more();) { const m = Math.min(k, d.length - o); o += m; k -= m; }
      return s;
    };
    return { num, str, skip: (n) => { o += n; } };
  };
  const show = (x, xf) => { const f = xfs[xf], kind = DATES[f] || (formats[f] ? office.kindOfFormat(formats[f]) : null); return kind ? office.serialText(x, kind, d1904) : String(Number(x.toPrecision(15))); };
  const rk = (n) => { const x = n & 2 ? n >> 2 : (() => { const t = new DataView(new ArrayBuffer(8)); t.setInt32(4, n & ~3, true); return t.getFloat64(0, true); })(); return n & 1 ? x / 100 : x; };
  for (let i = 0; i < recs.length && recs[i].type !== 0x0a; i++) {
    const { type, d } = recs[i];
    if (type === 0x2f) throw new Error(LOCKED); else if (type === 0x42) dec = byCode(u16(d, 0) === 1200 ? 1252 : u16(d, 0)); else if (type === 0x22) d1904 = !!u16(d, 0);
    else if (type === 0x85) { const r = reader(i); const at = r.num(4), hidden = r.num(1), kind = r.num(1); sheets.push({ at, hidden, kind, name: r.str(r.num(1)) }); }
    else if (type === 0x41e) { const r = reader(i), id = r.num(2); formats[id] = r.str(r.num(old ? 1 : 2)); } else if (type === 0xe0) xfs.push(u16(d, 2));
    else if (type === 0xfc) { const r = reader(i); r.num(4); const n = r.num(4); for (let k = 0; k < n && k < 1e6; k++) sst.push(r.str(r.num(2))); }
  }
  const index = new Map(recs.map((r, i) => [r.at, i])), out = [];
  for (const s of sheets) {
    if (s.kind || !index.has(s.at)) continue;
    if (s.hidden) { out.push('(숨긴 시트: ' + s.name + ')'); continue; }
    const rows = [], put = (r, c, t) => { (rows[r] = rows[r] || [])[c] = t; }; let wait = null, depth = 0;
    for (let i = index.get(s.at); i < recs.length; i++) {
      const { type, d } = recs[i]; if (type === 0x809) { depth++; continue; } if (type === 0x0a) { if (!--depth) break; continue; }
      if (depth > 1 || d.length < 6 && type !== 0x207) continue;   // 시트 안에 든 차트
      const r = type === 0x207 ? 0 : u16(d, 0), c = type === 0x207 ? 0 : u16(d, 2), xf = type === 0x207 ? 0 : u16(d, 4);
      if (type === 0xfd) put(r, c, sst[view(d).getUint32(6, true)]); else if (type === 0x204 || type === 0xd6) { const x = reader(i); x.skip(6); put(r, c, x.str(x.num(2))); }
      else if (type === 0x203) put(r, c, show(f64(d, 6), xf)); else if (type === 0x27e) put(r, c, show(rk(view(d).getInt32(6, true)), xf));
      else if (type === 0xbd) for (let k = 0; 4 + k * 6 + 6 <= d.length - 2; k++) put(r, c + k, show(rk(view(d).getInt32(6 + k * 6, true)), u16(d, 4 + k * 6)));
      else if (type === 0x205) put(r, c, d[7] ? '#오류' : d[6] ? 'TRUE' : 'FALSE');
      else if (type === 6) { if (u16(d, 12) !== 0xffff) put(r, c, show(f64(d, 6), xf)); else if (d[6] === 0) wait = [r, c]; else if (d[6] === 1) put(r, c, d[8] ? 'TRUE' : 'FALSE'); else if (d[6] === 2) put(r, c, '#오류'); }
      else if (type === 0x207 && wait) { const x = reader(i); put(...wait, x.str(x.num(2))); wait = null; }
    }
    out.push('[시트: ' + s.name + ']\n' + office.toCsv(Array.from(rows, (r) => Array.from(r || [], (x) => (x == null ? '' : x)))));
  }
  return out.join('\n\n');
}

// ---- 파워포인트 97~2003 ----
function ppt(z) {
  const b = z.get('PowerPoint Document'), v = view(b), cur = z.get('Current User'), at = new Map();
  if (cur && view(cur).getUint32(12, true) === 0xf3d1c4df) throw new Error(LOCKED);
  const recs = (from, to) => { const out = []; for (let o = from; o + 8 <= to;) { const h = v.getUint16(o, true), n = v.getUint32(o + 4, true); out.push({ box: (h & 15) === 15, inst: h >> 4, type: v.getUint16(o + 2, true), from: o + 8, to: Math.min(to, o + 8 + n) }); o += 8 + n; } return out; };
  let doc = 0;   // 고칠 때마다 덧붙여 저장하므로, 가장 새 자리표부터 읽는다
  for (let e = view(cur).getUint32(16, true), n = 0; e && e + 28 <= b.length && n < 1000; n++) {
    if (!doc) doc = v.getUint32(e + 24, true);
    const p = v.getUint32(e + 20, true), end = p + 8 + v.getUint32(p + 4, true);
    for (let o = p + 8; o + 4 <= end;) { const h = v.getUint32(o, true); o += 4; for (let k = 0; k < h >>> 20; k++, o += 4) if (!at.has((h & 0xfffff) + k)) at.set((h & 0xfffff) + k, v.getUint32(o, true)); }
    e = v.getUint32(e + 16, true);
  }
  const text = (r) => (r.type === 4000 ? utf16(b.subarray(r.from, r.to)) : byCode(1252).decode(b.subarray(r.from, r.to))), isText = (r) => r.type === 4000 || r.type === 4008;
  const open = (id) => (at.has(id) ? recs(at.get(id), b.length)[0] : null);
  const texts = (box, outline) => { const out = [], walk = (r) => { if (isText(r)) out.push(text(r)); else if (r.type === 3998) out.push(outline[v.getUint32(r.from, true)] || ''); else if (r.box) recs(r.from, r.to).forEach(walk); }; if (box) walk(box); return out; };
  const list = (inst) => { const out = [], root = open(doc); for (const l of root ? recs(root.from, root.to) : []) if (l.type === 4080 && l.inst === inst) for (const r of recs(l.from, l.to)) { if (r.type === 1011) out.push({ ref: v.getUint32(r.from, true), id: v.getUint32(r.from + 12, true), outline: [] }); else if (isText(r) && out.length) out.at(-1).outline.push(text(r)); } return out; };
  const notes = new Map(); for (const n of list(2)) { const box = open(n.ref), a = box && recs(box.from, box.to).find((r) => r.type === 1009); if (a) notes.set(v.getUint32(a.from, true), texts(box, n.outline).filter((t) => t.trim() && t.trim() !== '*')); }
  const clean = (l) => l.map((t) => t.replace(/[\r\x0b]/g, '\n').trim()).filter(Boolean).join('\n');
  return list(0).map((s, i) => { const body = texts(open(s.ref), s.outline), memo = notes.get(s.id); return '[슬라이드 ' + (i + 1) + ']\n' + clean(body.length ? body : s.outline) + (memo && memo.length ? '\n(발표자 노트) ' + clean(memo) : ''); }).join('\n\n');
}

export async function oldText(b) {
  const z = openCfb(b), has = (n) => z.names.includes(n);
  if (has('EncryptedPackage')) throw new Error(LOCKED);
  if (has('FileHeader')) return hwp(z);
  if (has('WordDocument')) return doc(z);
  if (has('Workbook') || has('Book')) return xls(z.get(has('Workbook') ? 'Workbook' : 'Book'));
  if (has('PowerPoint Document')) return ppt(z);
  throw new Error(BROKEN);
}

// ---- rtf ----
export function rtf(b) {
  const s = Array.from(b, (c) => String.fromCharCode(c)).join(''), stack = []; let out = '', skip = false, uc = 1, drop = 0, bytes = [], dec = byCode(1252);
  const flush = () => { if (bytes.length) { out += dec.decode(Uint8Array.from(bytes)); bytes = []; } }, re = /\\'([0-9a-f]{2})|\\([a-z]+)(-?\d+)? ?|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n])/gi;
  for (let m; (m = re.exec(s));) {
    const [, hex, word, num, sign, brace, ch] = m;
    if (hex) { if (drop) drop--; else if (!skip) bytes.push(parseInt(hex, 16)); continue; }
    if (ch && ch.charCodeAt(0) > 127 && !skip) { bytes.push(ch.charCodeAt(0)); continue; }
    flush();
    if (brace === '{') stack.push([skip, uc]); else if (brace) [skip, uc] = stack.pop() || [false, 1];
    else if (sign === '*' || /^(fonttbl|colortbl|stylesheet|info|pict|header\w?|footer\w?|themedata|datastore)$/.test(word)) skip = true;
    else if (word === 'ansicpg') dec = byCode(Number(num)); else if (word === 'uc') uc = Number(num);
    else if (skip) continue; else if (word === 'u') { out += String.fromCharCode(Number(num) & 0xffff); drop = uc; }
    else if (/^(par|line|sect|page)$/.test(word)) out += '\n'; else if (word === 'row') out += '\n'; else if (word === 'cell') out += ' | '; else if (word === 'tab') out += '\t';
    else if (sign && /[\\{}]/.test(sign)) out += sign; else if (sign === '~') out += ' '; else if (ch) { if (drop) drop--; else out += ch; }
  }
  flush(); return out;
}
