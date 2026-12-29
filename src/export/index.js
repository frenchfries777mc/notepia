// 내보낼 파일 만들기. 메모를 깨끗한 HTML 한 벌로 바꾸고, 형식마다 그것을 옮긴다(마크다운만 편집기의 변환을 쓴다).
import { tr, labels } from '../i18n.js';
import office from '../office.cjs';
import { toPdf } from './pdf.js';
import { toDocx } from './docx.js';
import { toHtml } from './html.js';
import { toTable } from '../dbdata.js';
import { drawingKey, strokesOf } from '../drawdata.js';
export { markPdf } from './pdfmark.js';

const TYPES = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', md: 'text/markdown', zip: 'application/zip', html: 'text/html', txt: 'text/plain' };
// 윈도우·맥·안드로이드에서 모두 쓸 수 있는 파일 이름
export function fileName(title) {
  const t = String(title || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g, ' ').replace(/\s+/g, ' ').trim();
  const cut = [...t].slice(0, 80).join('').replace(/^[. ]+|[. ]+$/g, '');
  return !cut ? tr('제목 없음') : /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cut) ? cut + '_' : cut;
}
const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; };
const HOME = location.origin + location.pathname;   // 다른 메모로 가는 링크는 파일 밖에서도 열리게 온전한 주소로 적는다
const photoText = (name) => '[' + tr('사진') + ': ' + (name || tr('이름 없음')) + ']';

// 저장소가 알려 준 형식 대신 내용의 첫머리로 사진 형식을 정한다
async function imageType(blob) {
  const s = String.fromCharCode(...new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
  return s.startsWith('\x89PNG') ? 'png' : s.startsWith('GIF8') ? 'gif' : /^RIFF[\s\S]{4}WEBP/.test(s) ? 'webp' : 'jpg';
}
// 사진을 받는다. 휴대폰 사진의 방향과 색을 바로잡고, 인쇄에 충분한 크기로 줄인 것(small)도 만든다
async function picture(blob) {
  const ext = await imageType(blob), url = URL.createObjectURL(blob), img = new Image();
  try {
    img.src = url; await img.decode();
    const w = img.naturalWidth, ht = img.naturalHeight, k = Math.min(1, 2000 / Math.max(w, ht)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(ht * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const out = (type) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('image'))), type, 0.92));
    let small = await out(ext === 'jpg' ? 'image/jpeg' : 'image/png');
    if (small.size > 1500000 && small.type === 'image/png') small = await out('image/jpeg');
    c.width = c.height = 0;   // 아이패드는 캔버스 메모리가 적다
    return { blob: new Blob([blob], { type: ext === 'jpg' ? 'image/jpeg' : 'image/' + ext }), ext, w, h: ht, type: small.type, small: new Uint8Array(await small.arrayBuffer()) };
  } finally { URL.revokeObjectURL(url); }
}
async function pictures(dom, fileBlob) {
  const paths = [...new Set([...dom.querySelectorAll('figure[data-photo]')].map((f) => f.getAttribute('data-path')))], got = new Map();
  let at = 0;
  const work = async () => { while (at < paths.length) { const p = paths[at++]; try { got.set(p, await picture(await fileBlob(p))); } catch (e) { console.warn(e); } } };
  await Promise.all([work(), work(), work()]);
  return got;
}
// 편집기의 HTML → 형식에 상관없이 쓰는 HTML. 수식은 [data-latex], 사진은 img[data-path], 할 일은 li[data-done] 으로 남는다
function clean(dom, pics) {
  const box = el('div', {}, dom);
  for (const d of box.querySelectorAll('div[data-database]')) d.replaceWith(...d.childNodes);
  for (const f of box.querySelectorAll('figure[data-photo]')) {
    const path = f.getAttribute('data-path'), name = f.getAttribute('data-name'), p = pics.get(path);
    f.replaceWith(p ? el('figure', { 'data-size': f.getAttribute('data-size') || 'full' }, el('img', { alt: name || '', 'data-path': path, 'data-w': p.w, 'data-h': p.h })) : el('p', {}, photoText(name)));
  }
  for (const a of box.querySelectorAll('div[data-attachment]')) a.replaceWith(el('p', {}, '[' + tr('파일') + ': ' + (a.getAttribute('data-name') || tr('이름 없음')) + '] ' + sizeText(Number(a.getAttribute('data-bytes')) || 0)));
  for (const li of box.querySelectorAll('ul[data-type=taskList] > li')) {
    const body = li.querySelector(':scope > div'), n = el('li', { 'data-done': li.getAttribute('data-checked') === 'true' ? '1' : '0' });
    n.append(...(body || li).childNodes); li.replaceWith(n);
  }
  for (const u of box.querySelectorAll('ul[data-type=taskList]')) { u.removeAttribute('data-type'); u.className = 'todo'; }
  for (const a of box.querySelectorAll('a')) { let url = a.getAttribute('href') || ''; if (/^#\/n\//.test(url)) a.setAttribute('href', url = HOME + url); if (/^(https?|mailto|tel):/i.test(url)) { for (const x of [...a.attributes]) if (x.name !== 'href') a.removeAttribute(x.name); } else a.replaceWith(...a.childNodes); }
  for (const t of box.querySelectorAll('table')) {   // 열 너비는 모두 정해졌을 때만 비율로 옮긴다
    const cols = [...t.querySelectorAll(':scope > colgroup > col')], w = cols.map((c) => parseFloat(c.style.width) || 0), sum = w.reduce((a, b) => a + b, 0);
    t.removeAttribute('style'); cols.forEach((c, i) => { c.removeAttribute('style'); if (w.every(Boolean)) c.style.width = (w[i] / sum * 100).toFixed(2) + '%'; });
    if (t.parentElement.className === 'tableWrapper') t.parentElement.replaceWith(t);
  }
  const words = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);   // 맥에서 온 풀어쓴 한글을 모아쓴다
  while (words.nextNode()) { const t = words.currentNode, s = t.data.normalize('NFC'); if (s !== t.data) t.data = s; }
  return box;
}

export function toText(box, title) {
  const inline = (n) => (n.nodeType === 3 ? n.data : n.nodeName === 'BR' ? '\n' : n.nodeName === 'IMG' ? photoText(n.alt) : n.dataset && n.dataset.latex != null ? n.dataset.latex : [...n.childNodes].map(inline).join(''));
  const isBlock = (n) => /^(P|H\d|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|HR|DIV|FIGURE)$/.test(n.nodeName);
  const pad = (s, first, rest) => s.split('\n').map((l, i) => (i ? rest : first) + l).join('\n').replace(/[ \t]+$/gm, '');
  const block = (n) => {
    if (n.nodeName === 'HR') return '----------';
    if (n.nodeName === 'UL' || n.nodeName === 'OL') { const from = Number(n.getAttribute('start')) || 1; return [...n.children].map((li, i) => { const m = li.dataset.done ? (li.dataset.done === '1' ? '[x] ' : '[ ] ') : n.nodeName === 'OL' ? from + i + '. ' : '- '; return pad(blocks(li, '\n'), m, ' '.repeat(m.length)); }).join('\n'); }
    if (n.nodeName === 'BLOCKQUOTE') return pad(blocks(n, '\n\n'), '> ', '> ');
    if (n.nodeName === 'TABLE') return [...n.querySelectorAll('tr')].map((r) => [...r.children].map((c) => blocks(c, ' ').replace(/\s*\n\s*/g, ' ')).join('\t')).join('\n');
    return [...n.children].some(isBlock) ? blocks(n, '\n\n') : inline(n);
  };
  const blocks = (n, gap) => [...n.children].map(block).join(gap);
  return '\ufeff' + (title ? title + '\n\n' : '') + blocks(box, '\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';   // 앞의 표시가 없으면 아이패드 미리보기에서 한글이 깨진다
}

function toMarkdown({ json, title, markdown }, pics) {
  const files = [], seen = new Map(), marks = [];
  const mark = (attrs) => {
    const p = pics.get(attrs.path); if (!p) return photoText(attrs.name);
    if (!seen.has(attrs.path)) { seen.set(attrs.path, 'images/' + (seen.size + 1) + '.' + p.ext); files.push([seen.get(attrs.path), p.blob]); }
    marks.push('![' + String(attrs.name || '').replace(/[\\[\]]/g, '\\$&') + '](' + seen.get(attrs.path) + ')'); return 'NOTEPIAPHOTO' + (marks.length - 1) + 'X';
  };
  const flat = (t) => {   // 마크다운 표에는 합친 칸이 없다. 빈 칸으로 채워 열을 맞춘다
    const grid = t.content.map(() => []);
    t.content.forEach((r, y) => { let x = 0; for (const c of r.content || []) { while (grid[y][x]) x++; const { rowspan = 1, colspan = 1 } = c.attrs || {}; for (let dy = 0; dy < rowspan && grid[y + dy]; dy++) for (let dx = 0; dx < colspan; dx++) grid[y + dy][x + dx] = dy || dx ? { type: c.type, content: [{ type: 'paragraph' }] } : { ...c, attrs: { ...c.attrs, rowspan: 1, colspan: 1 } }; } });
    return { ...t, content: t.content.map((r, y) => ({ ...r, content: grid[y] })) };
  };
  const split = (n) => (n.type === 'blockMath' && n.attrs.graph ? [{ ...n, attrs: { latex: n.attrs.latex } }, ...(pics.has(graphKey(n.attrs)) ? [{ type: 'photo', attrs: { path: graphKey(n.attrs), name: tr('그래프') } }] : [])] : [n]);
  const walk = (n) => (n.content && n.content.some((c) => c.type === 'database') ? walk({ ...n, content: n.content.flatMap((c) => (c.type === 'database' ? toTable(c) : [c])) }) : n.type === 'table' && n.content ? { ...n, content: flat(n).content.map(walk) } : n.type === 'photo' ? { type: 'paragraph', content: [{ type: 'text', text: mark(n.attrs) }] } : n.type === 'drawing' ? { type: 'paragraph', content: strokesOf(n).length ? [{ type: 'text', text: mark({ path: drawingKey(n), name: tr('손글씨') }) }] : [] } : n.content ? { ...n, content: n.content.flatMap(split).map(walk) } : n);
  let md = labels(markdown(walk(json))).replace(/^&nbsp;$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  md = md.replace(/\]\((#\/n\/[\w-]+)\)/g, (_, u) => '](' + HOME + u + ')').replace(/NOTEPIAPHOTO(\d+)X/g, (all, i) => marks[i] ?? all);
  return { md: (title ? '# ' + title.replace(/([\\`*_[\]~])/g, '\\$1') + '\n\n' : '') + md + '\n', files };
}

// 그래프는 식 아래에 그림으로 넣는다. 텍스트에는 식만 남긴다
const graphKey = (a) => 'graph:' + a.graph + '|' + (a.view || '');
async function graphs(src, pics, kind) {
  for (const m of src.dom.querySelectorAll('[data-graph]')) {
    const a = { graph: m.getAttribute('data-graph'), view: m.getAttribute('data-view') }, key = graphKey(a); m.removeAttribute('data-graph'); m.removeAttribute('data-view');
    if (kind === 'txt') { m.setAttribute('data-latex', a.graph); continue; }
    try { if (!pics.has(key)) pics.set(key, await src.graph(a.graph, a.view)); m.replaceWith(...pics.get(key).tex.map((t) => el('p', { 'data-keep': '' }, el('span', { 'data-type': 'inline-math', 'data-latex': t }))), el('figure', { 'data-photo': '', 'data-path': key, 'data-name': tr('그래프'), 'data-size': 'full' })); } catch (e) { console.warn(e); }   // 못 그려도 식은 남는다
  }
}

// 손글씨는 그림으로 넣는다. 텍스트에는 이름만 남긴다
async function drawings(src, pics, kind) {
  for (const d of src.dom.querySelectorAll('div[data-drawing]')) {
    const j = JSON.parse(d.getAttribute('data-drawing')), key = drawingKey(j); if (!strokesOf(j).length) { d.remove(); continue; }
    if (kind === 'txt') { d.replaceWith(el('p', {}, '[' + tr('손글씨') + ']')); continue; }
    try { if (!pics.has(key)) pics.set(key, await src.drawing(j)); } catch (e) { console.warn(e); }
    d.replaceWith(el('figure', { 'data-photo': '', 'data-path': key, 'data-name': tr('손글씨'), 'data-size': 'full' }));
  }
}

export async function make(kind, src) {
  const title = String(src.title || '').normalize('NFC').trim(), pics = await pictures(src.dom, src.fileBlob), base = fileName(title);
  await graphs(src, pics, kind); await drawings(src, pics, kind);
  const all = src.dom.querySelectorAll('figure[data-photo]'), missing = [...all].filter((f) => !pics.has(f.getAttribute('data-path'))).length;
  const done = (ext, data) => ({ name: base + '.' + ext, blob: new Blob([data], { type: TYPES[ext] }), missing });
  if (kind === 'md') {
    const { md, files } = toMarkdown({ ...src, title }, pics);
    if (!files.length) return done('md', md);
    return done('zip', office.makeZip([[base + '.md', md], ...(await Promise.all(files.map(async ([n, b]) => [n, new Uint8Array(await b.arrayBuffer())])))]));
  }
  const box = clean(src.dom, pics), ctx = { box, title, pics, katex: src.katex };
  if (kind === 'txt') return done('txt', toText(box, title));
  return done(kind, await { pdf: toPdf, docx: toDocx, html: toHtml }[kind](ctx));
}
