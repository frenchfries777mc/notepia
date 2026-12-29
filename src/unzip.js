// 압축 파일 풀기(메모 가져오기용). 파일을 통째로 읽지 않고 필요한 부분만 잘라 읽어서, 사진이 많은 큰 파일도 휴대폰에서 연다. zip64 도 읽는다.
import { tr, told } from './i18n.js';

const MANY = 20000, PART = 200 * 1048576;
const bad = () => told(tr('압축 파일이 깨졌거나 열 수 없는 형식이에요.'));
const bytesOf = async (blob, from, to) => new DataView(await blob.slice(from, to).arrayBuffer());
const big = (v, o) => Number(v.getBigUint64(o, true));
// 예전 윈도우의 압축 프로그램은 한글 이름을 euc-kr 로 적는다
const nameOf = (b) => { let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { s = new TextDecoder('euc-kr').decode(b); } return s.replace(/\\/g, '/').normalize('NFC'); };

async function inflate(blob, size) {
  const r = blob.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), out = []; let n = 0;
  for (;;) {
    let x; try { x = await r.read(); } catch (e) { throw bad(); }
    if (x.done) return new Blob(out);
    n += x.value.length; if (n > Math.min(PART, size + 1024)) { r.cancel().catch(() => {}); throw bad(); }   // 적힌 크기보다 크게 풀리면 그만둔다
    out.push(x.value);
  }
}
// → Map(이름 → { size, blob() })
export async function unzip(file) {
  const from = Math.max(0, file.size - 65557), tail = await bytesOf(file, from, file.size); let o = tail.byteLength - 22;
  while (o >= 0 && tail.getUint32(o, true) !== 0x06054b50) o--;
  if (o < 0) throw bad();
  let count = tail.getUint16(o + 10, true), size = tail.getUint32(o + 12, true), at = tail.getUint32(o + 16, true);
  if (count === 0xffff || size === 0xffffffff || at === 0xffffffff) {
    if (o < 20 || tail.getUint32(o - 20, true) !== 0x07064b50) throw bad();
    const p = big(tail, o - 12), e = await bytesOf(file, p, p + 56); if (e.byteLength < 56 || e.getUint32(0, true) !== 0x06064b50) throw bad();
    count = big(e, 32); size = big(e, 40); at = big(e, 48);
  }
  if (count > MANY || at + size > file.size) throw bad();
  const v = await bytesOf(file, at, at + size), out = new Map(); let p = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > v.byteLength || v.getUint32(p, true) !== 0x02014b50) throw bad();
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    let packed = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true), head = v.getUint32(p + 42, true);
    if (p + 46 + nl + xl > v.byteLength) throw bad();
    for (let x = p + 46 + nl, end = x + xl; x + 4 <= end; x += 4 + v.getUint16(x + 2, true)) if (v.getUint16(x, true) === 1) {
      let q = x + 4; const next = () => { if (q + 8 > end) throw bad(); q += 8; return big(v, q - 8); };
      if (full === 0xffffffff) full = next(); if (packed === 0xffffffff) packed = next(); if (head === 0xffffffff) head = next();
    }
    const name = nameOf(new Uint8Array(v.buffer, v.byteOffset + p + 46, nl)); p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    out.set(name, { size: full, blob: async () => {
      if (flags & 1) throw told(tr('암호가 걸린 파일이에요.'));
      const h = await bytesOf(file, head, head + 30); if (h.byteLength < 30 || h.getUint32(0, true) !== 0x04034b50 || full > PART) throw bad();
      const start = head + 30 + h.getUint16(26, true) + h.getUint16(28, true), body = file.slice(start, start + packed);
      if (method === 0) return body; if (method === 8) return inflate(body, full); throw bad();
    } });
  }
  return out;
}
