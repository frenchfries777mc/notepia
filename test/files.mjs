// 첨부 파일 읽기 시험(브라우저 없이). test/files 의 doc, xls, ppt, rtf 는 리브레오피스로 만든 진짜 파일이고, hwp 는 여기서 만든다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCipheriv } from 'node:crypto';
import { deflateRawSync, gunzipSync } from 'node:zlib';
import { oldText, rtf, isOld } from '../src/oldfiles.js';

// 흐름 몇 개를 담은 묶음 파일(CFB). 모두 4096 바이트 이상이라고 보고 작은 흐름은 만들지 않는다
function cfb(tree) {
  const ents = [{ name: 'Root Entry', kind: 5 }], put = (list) => { const ids = list.map(([name, v]) => { const e = { name, kind: Array.isArray(v) ? 1 : 2, v }; return ents.push(e) - 1; }); ids.forEach((id, i) => { ents[id].right = ids[i + 1]; if (ents[id].kind === 1) ents[id].child = put(ents[id].v); }); return ids[0]; };
  ents[0].child = put(tree);
  const fat = [], body = [], add = (b) => { const n = Math.ceil(b.length / 512), at = fat.length; for (let i = 0; i < n; i++) fat.push(i === n - 1 ? 0xfffffffe : at + i + 1); body.push(Buffer.concat([b, Buffer.alloc(n * 512 - b.length)])); return at; };
  for (const e of ents) if (e.kind === 2) e.at = add(e.v);
  const dir = Buffer.alloc(Math.ceil(ents.length / 4) * 512); ents.forEach((e, i) => { const o = i * 128; dir.write(e.name, o, 'utf16le'); dir.writeUInt16LE(e.name.length * 2 + 2, o + 64); dir[o + 66] = e.kind; [0xffffffff, e.right ?? 0xffffffff, e.child ?? 0xffffffff].forEach((x, k) => dir.writeUInt32LE(x, o + 68 + k * 4)); dir.writeUInt32LE(e.at ?? 0xfffffffe, o + 116); dir.writeUInt32LE(e.kind === 2 ? e.v.length : 0, o + 120); });
  const dirAt = add(dir), fatN = Math.ceil((fat.length + 2) / 128), fatAt = fat.length; for (let i = 0; i < fatN; i++) fat.push(0xfffffffd); const table = Buffer.alloc(fatN * 512, 255); fat.forEach((x, i) => table.writeUInt32LE(x, i * 4));
  const h = Buffer.alloc(512, 255); Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(h); h.fill(0, 8, 24); h.writeUInt16LE(9, 30); h.writeUInt16LE(6, 32); h.writeUInt32LE(fatN, 44); h.writeUInt32LE(dirAt, 48); h.writeUInt32LE(0x1000, 56); h.writeUInt32LE(0xfffffffe, 60); h.writeUInt32LE(0xfffffffe, 68); for (let i = 0; i < fatN; i++) h.writeUInt32LE(fatAt + i, 76 + i * 4);
  return new Uint8Array(Buffer.concat([h, ...body, table]));
}
const rec = (tag, level, d) => { const h = Buffer.alloc(4); h.writeUInt32LE((tag | level << 10 | d.length << 20) >>> 0); return Buffer.concat([h, d]); }, para = (level, t) => rec(67, level, Buffer.from(t + '\r', 'utf16le'));
const cell = (col, row) => { const d = Buffer.alloc(46); d.writeUInt16LE(col, 8); d.writeUInt16LE(row, 10); return rec(72, 2, d); };
const big = (b) => Buffer.concat([b, Buffer.alloc(Math.max(0, 5000 - b.length))]);
const section = Buffer.concat([para(1, '회의록\u000b123456\u000b끝'), rec(77, 2, Buffer.alloc(20)), cell(0, 0), para(3, '품목'), cell(1, 0), para(3, '값'), cell(0, 1), para(3, '사과'), cell(1, 1), para(3, '3000'), para(1, '표 다음')]);
export function makeHwp({ shared, locked } = {}) {
  const head = Buffer.alloc(5000); head.write('HWP Document File'); head.writeUInt32LE(1 | (locked ? 2 : 0) | (shared ? 4 : 0), 36);
  let body = deflateRawSync(section);
  if (shared) {   // 배포용 문서를 만드는 쪽의 계산
    let seed = 0x12345677; const d = Buffer.alloc(256, 7), off = 4 + (seed & 15), key = d.subarray(off, off + 16); Buffer.from('0123456789abcdef').copy(key); const k16 = Buffer.from(key);
    body = Buffer.concat([body, Buffer.alloc(16 - body.length % 16)]); const c = createCipheriv('aes-128-ecb', k16, null).setAutoPadding(false); body = Buffer.concat([c.update(body), c.final()]);
    d.writeUInt32LE(seed, 0); const rand = () => { seed = Number((BigInt(seed) * 214013n + 2531011n) & 0xffffffffn); return (seed >>> 16) & 0x7fff; };
    for (let i = 0, n = 0, k = 0; i < 256; i++, n--) { if (!n) { k = rand() & 255; n = (rand() & 15) + 1; } if (i >= 4) d[i] ^= k; }
    body = Buffer.concat([rec(28, 0, d), body]);
  }
  return cfb([['FileHeader', head], [shared ? 'ViewText' : 'BodyText', [['Section0', shared ? Buffer.concat([body, Buffer.alloc(4096)]) : big(body)]]]]);
}
const file = (n) => new Uint8Array(gunzipSync(readFileSync(new URL('files/' + n + '.gz', import.meta.url))));
export async function run() {
  for (const o of [{}, { shared: true }]) { const b = makeHwp(o), t = await oldText(b); assert.ok(isOld(b)); assert.ok(t.startsWith('회의록끝') && /\| 품목 \| 값 \|\n.*\n\| 사과 \| 3000 \|/.test(t) && t.trim().endsWith('표 다음'), JSON.stringify(t)); }
  await assert.rejects(oldText(makeHwp({ locked: true })), /암호/);
  const doc = await oldText(file('a.doc')); assert.ok(doc.includes('담당자는 김하나, contact Kim. “따옴표” 끝') && doc.includes('사과 | 3000 |') && doc.includes('漢字'), doc);
  const r = rtf(file('a.rtf')); assert.ok(r.includes('담당자는 김하나, contact Kim. “따옴표” 끝') && r.includes('사과 | 3000 |'), r);
  assert.equal(await oldText(file('b.xls')), '[시트: b]\n이름,금액,날짜,비율\n가을,777,2027-05-03,12.5\n긴 이름 ABC,-3.25,2026-12-26,0.1\n합,773.75');
  const p = await oldText(file('c.ppt')); assert.ok(p.includes('[슬라이드 2]\n둘째 장 Second\n본문 둘째 장 Second\n다음 줄\n(발표자 노트) 발표자 메모'), p);
  for (let n = 0; n < 40; n++) { const b = file('b.xls'); for (let k = 0; k < 30; k++) b[(n * 7919 + k * 104729) % b.length] ^= 1 + (n + k) % 255; await Promise.race([oldText(b).catch(() => {}), new Promise((_, no) => setTimeout(no, 5000, new Error('깨진 파일에서 멈춤')))]); }
  console.log('FILES_OK');
}
if (process.argv[1] === new URL(import.meta.url).pathname) await run();
