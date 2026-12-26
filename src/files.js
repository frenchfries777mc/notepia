// 첨부 파일 → 글. 파일은 이 기기 안에서만 풀고, AI 에게는 뽑은 글만 간다.
import office from './office.cjs';   // taloric 의 js/office.js 와 같은 파일
import { isOld, oldText, rtf } from './oldfiles.js';

const TEXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|ya?ml|toml|ini|log|html?|css|jsx?|mjs|cjs|tsx?|py|java|kt|swift|c|h|cc|cpp|hpp|cs|go|rs|rb|php|lua|sh|sql|tex|srt|vtt|ics)$/i;
const PAGES = 200, CHARS = 400000;

function plain(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { /* 한국어 윈도우에서 만든 글과 CSV */ }
  return new TextDecoder(new Uint8Array(buf, 0, Math.min(2, buf.byteLength)).join() === '255,254' ? 'utf-16le' : 'euc-kr').decode(buf);
}
let lib = null;   // PDF 를 처음 읽을 때만 불러온다
function pdfjs() {
  const at = (p) => new URL('dist/pdf/' + p, document.baseURI).href;
  if (!lib) lib = import(at('pdf.min.mjs')).then((m) => { m.GlobalWorkerOptions.workerSrc = at('pdf.worker.min.mjs'); return m; }).catch((e) => { lib = null; throw e; });
  return lib.then((m) => (buf) => Object.assign(m.getDocument({ data: new Uint8Array(buf), cMapUrl: at('cmaps/'), cMapPacked: true, wasmUrl: at('wasm/'), isEvalSupported: false, useSystemFonts: true }), { OPS: m.OPS }));
}
async function openPdf(buf, use) {
  const task = (await pdfjs())(buf);
  try { return await use(await task.promise, task.OPS); } catch (e) { throw e.name === 'PasswordException' ? new Error('암호가 걸린 PDF 예요') : e; } finally { task.destroy(); }
}
const pdf = (buf) => openPdf(buf, async (doc, OPS) => {
  const n = Math.min(PAGES, doc.numPages), scans = [];
  let out = '';
  for (let i = 1; i <= n && out.length < CHARS; i++) {
    const page = await doc.getPage(i), { items } = await page.getTextContent();
    let text = '', prev = null;
    for (const it of items) {
      if (prev && it.str && text && !/\s$/.test(text)) {
        const size = Math.abs(it.height) || 10, dy = Math.abs(it.transform[5] - prev.transform[5]), gap = it.transform[4] - prev.transform[4] - prev.width;
        if (dy > size * 0.6) text += '\n'; else if (gap > size * 0.15 && !/^\s/.test(it.str)) text += ' ';
      }
      text += it.str + (it.hasEOL ? '\n' : ''); if (it.str) prev = it;
    }
    const letters = text.trim().length;
    const few = !letters || (letters < 40 && (await page.getOperatorList()).fnArray.some((f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject || f === OPS.paintImageMaskXObject));   // 스캔 앱이 넣은 표시나 쪽 번호만 있는 그림
    page.cleanup(); if (few) scans.push(i);
    out += '[p.' + i + (few ? ', almost no text: probably a picture' : '') + ']\n' + text.trim() + '\n';
  }
  if (scans.length === n) return '';   // 스캔한 PDF. 쪽을 그림으로 본다
  return '(' + doc.numPages + ' pages' + (doc.numPages > n ? ', only the first ' + n + ' as text' : '') + '. To see pages 3-6 as pictures, look up this file number followed by p3.)\n' + out;
});
// PDF 를 그림으로: from 쪽부터 count 쪽. { total, pages: [canvas] }
export const pdfPages = async (blob, from, count) => openPdf(await blob.arrayBuffer(), async (doc) => {
  const pages = [];
  for (let i = from; i < from + count && i <= doc.numPages; i++) {
    const page = await doc.getPage(i), one = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: 1568 / Math.max(one.width, one.height) }), canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise; page.cleanup(); pages.push(canvas);
  }
  return { total: doc.numPages, pages };
});
async function hwpx(buf) {
  const zip = office.openZip(buf), names = zip.names().filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  let out = '';
  for (const n of names) out += (await zip.text(n)).replace(/<\/hp:tc>/g, ' | ').replace(/<\/hp:(p|tr)>|<hp:lineBreak\/>/g, '\n').replace(/<[^>]+>/g, '');
  return office.unesc(out);
}
const tags = (xml) => office.unesc(xml.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '').replace(/<\/(td|th)>/gi, ' | ').replace(/<\/(p|tr|h\d|div|li)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/&nbsp;/g, ' ');
async function openDocument(zip) {   // 리브레오피스 문서(odt, ods, odp)
  return office.unesc((await zip.text('content.xml')).replace(/<\/table:table-cell>/g, ' | ').replace(/<text:(tab|s)\b[^>]*\/>/g, ' ').replace(/<text:line-break\/>|<\/table:table-row>|<\/text:h>/g, '\n').replace(/<\/text:p>(?!\s*<\/table:table-cell>)/g, '\n').replace(/<[^>]+>/g, ''));
}
async function zipped(name, buf, deep) {
  const zip = office.openZip(buf), has = (n) => zip.has(n);
  for (const [ext, part] of [['docx', 'word/document.xml'], ['xlsx', 'xl/workbook.xml'], ['pptx', 'ppt/presentation.xml']]) if (has(part)) return (await office.read('a.' + ext, buf)).text;   // 확장자가 틀려도 속을 보고 읽는다
  if (has('Contents/section0.xml')) return hwpx(buf);
  if (has('content.xml')) return openDocument(zip);
  if (deep) throw new Error('묶음 안의 묶음이에요');
  const names = zip.names().filter((n) => !n.endsWith('/')); let out = names.length + ' files: ' + names.slice(0, 200).join(', ') + '\n';
  for (const n of names) {
    if (out.length > CHARS) break;
    if (!TEXT.test(n) && !/\.(pdf|docx?|xlsx?|pptx?|hwpx?|rtf|od[tsp])$/i.test(n)) continue;
    try { out += '\n[' + n + ']\n' + ((await textOf(n, (await zip.bytes(n)).slice().buffer, '', true)) || '(no text)') + '\n'; } catch (e) { out += '\n[' + n + '] ' + e.message + '\n'; }
  }
  return out;
}
async function textOf(name, buf, type, deep) {
  const b = new Uint8Array(buf), start = String.fromCharCode(...b.subarray(0, 32));
  if (start.includes('%PDF-') || /\.pdf$/i.test(name)) return pdf(buf);
  if (start.startsWith('PK\u0003\u0004')) return zipped(name, buf, deep);
  if (isOld(b)) return oldText(b);
  if (start.startsWith('{\\rtf')) return rtf(b);
  if (start.startsWith('HWP Document File V')) throw new Error('한글 97 이전 문서예요. 한글에서 새 형식으로 다시 저장해야 읽을 수 있어요');
  if (/\.(xls|doc|hml)$/i.test(name)) return tags(plain(buf));   // 이름만 엑셀·워드인 웹 문서
  if (TEXT.test(name) || /^text\//.test(type)) return plain(buf);
  throw new Error('글로 읽을 수 없는 형식이에요');
}
// 글이 하나도 없는 PDF 는 빈 글을 준다. 못 읽으면 까닭을 담아 던진다
export async function fileText(name, blob) {
  const text = await textOf(name, await blob.arrayBuffer(), blob.type);
  if (!text.trim() && !/\.pdf$/i.test(name)) throw new Error('파일에 글이 없어요');
  return text.slice(0, CHARS);
}
