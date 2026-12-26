// 첨부 파일 → 글. 파일은 이 기기 안에서만 풀고, AI 에게는 뽑은 글만 간다.
import office from './office.cjs';   // taloric 의 js/office.js 와 같은 파일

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
  return lib.then((m) => (buf) => m.getDocument({ data: new Uint8Array(buf), cMapUrl: at('cmaps/'), cMapPacked: true, isEvalSupported: false, useSystemFonts: true }));
}
async function pdf(buf) {
  const task = (await pdfjs())(buf);
  try {
    const doc = await task.promise, n = Math.min(PAGES, doc.numPages);
    let out = '', chars = 0;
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
      page.cleanup(); chars += text.trim().length; out += '[p.' + i + ']\n' + text.trim() + '\n';
    }
    if (!chars) throw new Error('글자가 없는 PDF 예요(스캔한 그림)');
    return out + (doc.numPages > n ? '(' + n + '쪽까지만 읽음)' : '');
  } catch (e) { throw e.name === 'PasswordException' ? new Error('암호가 걸린 PDF 예요') : e; } finally { task.destroy(); }
}
async function hwpx(buf) {
  const zip = office.openZip(buf), names = zip.names().filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  let out = '';
  for (const n of names) out += (await zip.text(n)).replace(/<\/hp:tc>/g, ' | ').replace(/<\/hp:(p|tr)>|<hp:lineBreak\/>/g, '\n').replace(/<[^>]+>/g, '');
  return office.unesc(out);
}
// 못 읽으면 까닭을 담아 던진다
export async function fileText(name, blob) {
  const buf = await blob.arrayBuffer(); let text;
  if (/\.pdf$/i.test(name)) text = await pdf(buf);
  else if (/\.(xlsx|docx|pptx)$/i.test(name)) text = (await office.read(name, buf)).text;
  else if (/\.hwpx$/i.test(name)) text = await hwpx(buf);
  else if (TEXT.test(name) || /^text\//.test(blob.type)) text = plain(buf);
  else throw new Error('글로 읽을 수 없는 형식이에요');
  if (!text.trim()) throw new Error('파일에 글이 없어요');
  return text.slice(0, CHARS);
}
