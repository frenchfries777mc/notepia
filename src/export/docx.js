// 워드 문서. 제목·목록·표·링크는 워드의 것으로, 수식은 워드에서 고칠 수 있는 수식으로 넣는다.
import { tr, lang } from '../i18n.js';
import office from '../office.cjs';
import { omml } from './omml.js';

const IN = 9638;   // A4 에서 양쪽 2cm 를 뺀 너비(twip)
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const style = (id, name, ppr, rpr, type = 'paragraph') => `<w:style w:type="${type}"${id === 'Normal' ? ' w:default="1"' : ''} w:styleId="${id}"><w:name w:val="${name}"/>${id === 'Normal' ? '' : type === 'paragraph' ? '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' : ''}<w:qFormat/>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}</w:style>`;
const heading = (n, size) => style('Heading' + n, 'heading ' + n, `<w:keepNext/><w:keepLines/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/><w:sz w:val="${size}"/>`);
const FACE = lang === 'ja' ? 'Yu Gothic' : '맑은 고딕';
const STYLES = `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FACE}" w:hAnsi="${FACE}" w:eastAsia="${FACE}" w:cs="${lang === 'ar' ? 'Arial' : 'Times New Roman'}"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US" w:eastAsia="${lang === 'ja' ? 'ja-JP' : 'ko-KR'}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
  + style('Normal', 'Normal') + style('Title', 'Title', '<w:keepNext/><w:spacing w:after="280"/>', '<w:b/><w:sz w:val="40"/>') + heading(1, 32) + heading(2, 27) + heading(3, 23)
  + style('Code', 'Code', '<w:pBdr><w:top w:val="single" w:sz="4" w:space="6" w:color="D8D8D8"/><w:left w:val="single" w:sz="4" w:space="6" w:color="D8D8D8"/><w:bottom w:val="single" w:sz="4" w:space="6" w:color="D8D8D8"/><w:right w:val="single" w:sz="4" w:space="6" w:color="D8D8D8"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="19"/>')
  + '</w:styles>';

export function toDocx({ box, title, pics, katex }) {
  const rels = [`<Relationship Id="rS" Type="${REL}/styles" Target="styles.xml"/>`, `<Relationship Id="rN" Type="${REL}/numbering" Target="numbering.xml"/>`], media = new Map(), links = new Map(), nums = [];
  let drawing = 0;
  const props = (f) => { const x = (f.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : '') + (f.b ? '<w:b/>' : '') + (f.i ? '<w:i/>' : '') + (f.s ? '<w:strike/>' : '') + (f.link ? '<w:color w:val="1D5BD8"/>' : f.dim ? '<w:color w:val="707070"/>' : '') + (f.u || f.link ? '<w:u w:val="single"/>' : '') + (f.code === 1 ? '<w:shd w:val="clear" w:color="auto" w:fill="F0F0F0"/>' : ''); return x ? `<w:rPr>${x}</w:rPr>` : ''; };
  const words = (s, f) => s.split(/(\n|\t)/).filter(Boolean).map((t) => `<w:r>${props(f)}${t === '\n' ? '<w:br/>' : t === '\t' ? '<w:tab/>' : `<w:t xml:space="preserve">${esc(t)}</w:t>`}</w:r>`).join('');
  const inline = (n, f) => {
    if (n.nodeType === 3) return words(n.data, f);
    if (n.nodeType !== 1) return '';
    if (n.dataset.latex != null) return omml(n.dataset.latex, false, katex);
    const g = { ...f }, kids = () => [...n.childNodes].map((c) => inline(c, g)).join('');
    switch (n.nodeName) {
      case 'BR': return `<w:r><w:br/></w:r>`;
      case 'STRONG': case 'B': g.b = 1; break; case 'EM': case 'I': g.i = 1; break; case 'U': g.u = 1; break; case 'S': case 'DEL': g.s = 1; break; case 'CODE': g.code = f.code || 1; break;
      case 'A': { const url = n.getAttribute('href'); g.link = 1; if (!links.has(url)) { links.set(url, 'rL' + links.size); rels.push(`<Relationship Id="${links.get(url)}" Type="${REL}/hyperlink" Target="${esc(url)}" TargetMode="External"/>`); } return `<w:hyperlink r:id="${links.get(url)}">${kids()}</w:hyperlink>`; }
    }
    return kids();
  };
  // c: 놓인 자리. left 들여쓰기, width 쓸 수 있는 너비, mark 목록 표시(첫 문단에 한 번), quote, dim
  const para = (c, xml, ppr = '', id = '') => {
    const m = c.mark; c.mark = null; const hang = m ? m.hang : 0;
    return `<w:p><w:pPr>${id ? `<w:pStyle w:val="${id}"/>` : ''}${m && m.num ? `<w:numPr><w:ilvl w:val="${m.level}"/><w:numId w:val="${m.num}"/></w:numPr>` : ''}${c.quote ? '<w:pBdr><w:left w:val="single" w:sz="12" w:space="10" w:color="999999"/></w:pBdr>' : ''}${c.tight ? '<w:spacing w:after="0"/>' : ''}${c.left || hang ? `<w:ind w:left="${c.left}"${hang ? ` w:hanging="${hang}"` : ''}/>` : ''}${ppr}</w:pPr>${m && m.text ? words(m.text + '\t', {}) : ''}${xml}</w:p>`;
  };
  const photo = (img, c, half) => {
    const p = pics.get(img.dataset.path), path = img.dataset.path;
    if (!media.has(path)) { const file = 'media/' + (media.size + 1) + (p.type === 'image/png' ? '.png' : '.jpeg'); media.set(path, { id: 'rP' + media.size, file, data: p.small }); rels.push(`<Relationship Id="${media.get(path).id}" Type="${REL}/image" Target="${file}"/>`); }
    const max = c.width * 635 * (half ? 0.5 : 1), w0 = Math.min(p.w * 9525, max), tall = 9000 * 635, k = Math.min(1, tall / (w0 * p.h / p.w)), w = Math.round(w0 * k), h = Math.round(w * p.h / p.w), n = ++drawing, alt = esc(img.alt);
    return para(c, `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${w}" cy="${h}"/><wp:docPr id="${n}" name="${esc(tr('사진'))} ${n}" descr="${alt}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${media.get(path).file.slice(6)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${media.get(path).id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`);
  };
  const table = (t, c) => {
    const rows = [...t.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tr')], span = (x, k) => Math.max(1, Number(x.getAttribute(k)) || 1), grid = [];
    rows.forEach((r, y) => { grid[y] ||= []; let x = 0; for (const cell of r.children) { while (grid[y][x]) x++; for (let dy = 0; dy < span(cell, 'rowspan') && y + dy < rows.length; dy++) for (let dx = 0; dx < span(cell, 'colspan'); dx++) (grid[y + dy] ||= [])[x + dx] = { cell, top: !dy, first: !dx }; } });
    const n = Math.max(1, ...grid.map((r) => r.length)), set = [...t.querySelectorAll(':scope > colgroup > col')].map((x) => parseFloat(x.style.width) || 0), ok = set.length === n && set.every(Boolean), cols = Array.from({ length: n }, (_, i) => Math.floor(c.width * (ok ? set[i] / 100 : 1 / n)));
    const head = c.mark ? para(c, '') : '';   // 목록의 첫 줄이 표이면 표시를 먼저 둔다
    return head + `<w:tbl><w:tblPr><w:tblW w:w="${c.width}" w:type="dxa"/>${c.left ? `<w:tblInd w:w="${c.left}" w:type="dxa"/>` : ''}<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="BBBBBB"/>`).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="110" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${cols.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
      + grid.map((r, y) => `<w:tr><w:trPr><w:cantSplit/>${!y && r.every((g) => g && g.cell.nodeName === 'TH') ? '<w:tblHeader/>' : ''}</w:trPr>${Array.from({ length: n }, (_, x) => { const g = r[x]; if (g && !g.first) return ''; const cs = g ? span(g.cell, 'colspan') : 1, rs = g ? span(g.cell, 'rowspan') : 1, w = cols.slice(x, x + cs).reduce((a, b) => a + b, 0), th = g && g.cell.nodeName === 'TH';
        return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${cs > 1 ? `<w:gridSpan w:val="${cs}"/>` : ''}${rs > 1 ? `<w:vMerge${g.top ? ' w:val="restart"' : ''}/>` : ''}${th ? '<w:tcBorders><w:bottom w:val="single" w:sz="12" w:space="0" w:color="333333"/></w:tcBorders>' : ''}</w:tcPr>${(g && g.top && blocks(g.cell, { left: 0, width: w - 220, tight: true, bold: th, level: 0 })) || '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>'}</w:tc>`; }).join('')}</w:tr>`).join('') + `</w:tbl><w:p><w:pPr><w:spacing w:after="0" w:line="160" w:lineRule="exact"/></w:pPr></w:p>`;
  };
  function block(n, c) {
    const f = { b: c.bold, dim: c.dim, s: c.dim }, runs = () => [...n.childNodes].map((k) => inline(k, f)).join('');
    if (n.dataset.latex != null) return para(c, omml(n.dataset.latex, true, katex));
    switch (n.nodeName) {
      case 'H1': case 'H2': case 'H3': return para({ ...c, tight: false, mark: c.mark }, runs(), '', 'Heading' + n.nodeName[1]);
      case 'PRE': return para(c, [...n.childNodes].map((k) => inline(k, { code: 2 })).join(''), '', 'Code');
      case 'HR': return para(c, '', '', '').replace('<w:pPr>', '<w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="BBBBBB"/></w:pBdr>');
      case 'FIGURE': return photo(n.querySelector('img'), c, n.dataset.size === 'half');
      case 'IMG': return photo(n, c);
      case 'TABLE': return table(n, c);
      case 'BLOCKQUOTE': return blocks(n, { ...c, left: c.left + 280, width: c.width - 280, quote: true });
      case 'UL': case 'OL': {
        const todo = n.className === 'todo', level = Math.min(8, c.level || 0), left = c.left + 440; let num = 0;
        if (!todo) { nums.push({ ordered: n.nodeName === 'OL', level, left, start: Number(n.getAttribute('start')) || 1 }); num = nums.length; }
        return [...n.children].map((li) => blocks(li, { ...c, tight: true, left, width: c.width - 440, level: level + 1, dim: li.dataset.done === '1', mark: { hang: 440, num, level, text: todo ? (li.dataset.done === '1' ? '☑' : '☐') : '' } })).join('') + (c.level || c.tight ? '' : '<w:p><w:pPr><w:spacing w:after="0" w:line="120" w:lineRule="exact"/></w:pPr></w:p>');
      }
    }
    if ([...n.children].some((k) => /^(P|H\d|UL|OL|BLOCKQUOTE|PRE|TABLE|HR|DIV|FIGURE)$/.test(k.nodeName))) return blocks(n, c);
    return para(c, runs());
  }
  const blocks = (n, c) => { const x = [...n.children].map((k) => block(k, c)).join(''); return x || (c.mark ? para(c, '') : ''); };

  const body = (title ? para({ left: 0 }, words(title, {}), '', 'Title') : '') + blocks(box, { left: 0, width: IN, level: 0 });
  const doc = `${HEAD}<w:document ${NS}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const numbering = `${HEAD}<w:numbering ${NS}>${nums.map((x, i) => `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="${x.level}"><w:start w:val="${x.start}"/><w:numFmt w:val="${x.ordered ? 'decimal' : 'bullet'}"/><w:lvlText w:val="${x.ordered ? '%' + (x.level + 1) + '.' : x.level % 2 ? '◦' : '•'}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${x.left}" w:hanging="440"/></w:pPr></w:lvl></w:abstractNum>`).join('')}${nums.map((_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i}"/></w:num>`).join('')}</w:numbering>`;
  return office.makeZip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
    ['docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title || tr('제목 없음'))}</dc:title></cp:coreProperties>`],
    ['word/document.xml', doc], ['word/styles.xml', STYLES], ['word/numbering.xml', numbering],
    ['word/_rels/document.xml.rels', `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`],
    ...[...media.values()].map((m) => ['word/' + m.file, m.data])
  ]);
}
