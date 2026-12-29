// PDF 에 필기를 그려 넣는다. 원래 내용은 그대로 두고 위에 선만 더한다.
import { tr, told } from '../i18n.js';
import { PDFDocument, pushGraphicsState, popGraphicsState, moveTo, lineTo, appendBezierCurve, stroke, setLineWidth, setLineCap, setLineJoin, setStrokingRgbColor, setGraphicsState } from 'pdf-lib';

// marks: [{ page: 1부터, light: 형광펜인지, flat: 끝이 평평한지, rgb: [0~1], width, path: [['M'|'L'|'C', …PDF 좌표]] }]
export async function markPdf(blob, marks) {
  let doc; try { doc = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false }); } catch (e) { console.warn(e); throw told(tr('이 PDF에는 필기를 넣어 저장할 수 없어요. 원본은 저장할 수 있어요.')); }   // 고치지 못하게 잠근 PDF
  const pages = doc.getPages(), mix = doc.context.register(doc.context.obj({ Type: 'ExtGState', BM: 'Multiply' })), names = new Map();
  for (const m of [...marks].sort((a, b) => b.light - a.light)) {   // 형광펜이 아래
    const page = pages[m.page - 1]; if (!page) continue;
    if (m.light && !names.has(page)) names.set(page, page.node.newExtGState('NpMark', mix));
    const draw = { M: moveTo, L: lineTo, C: appendBezierCurve };
    page.pushOperators(pushGraphicsState(), ...(m.light ? [setGraphicsState(names.get(page))] : []), setStrokingRgbColor(...m.rgb), setLineWidth(m.width), setLineCap(m.flat ? 0 : 1), setLineJoin(1), ...m.path.map(([k, ...n]) => draw[k](...n)), stroke(), popGraphicsState());
  }
  return new Blob([await doc.save()], { type: 'application/pdf' });
}
