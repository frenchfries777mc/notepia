// 워드 문서(.docx) → HTML. 제목, 목록, 표, 링크, 사진, 수식, 각주를 살린다. 여기서 만든 HTML 은 importpage.js 가 메모로 바꾼다.
import { tr, told } from './i18n.js';
import { unzip } from './unzip.js';
import { texFrom } from './wordmath.js';

const at = (n, name) => { if (n) for (const a of n.attributes) if (a.localName === name) return a.value; return null; };
const kid = (n, name) => { if (n) for (const c of n.children) if (c.localName === name) return c; return null; };
const kids = (n, name) => (n ? [...n.children].filter((c) => c.localName === name) : []);
const on = (pr, name) => { const e = kid(pr, name); return e ? !/^(0|false|off|none)$/.test(at(e, 'val') || '') : null; };
const inert = document.implementation.createHTMLDocument('');   // 화면에 없는 문서라서 사진 주소를 적어도 불러오지 않는다
const el = (tag, attrs, ...k) => { const e = inert.createElement(tag); for (const x in attrs || {}) e.setAttribute(x, attrs[x]); e.append(...k); return e; };
const parse = (text) => { const d = new DOMParser().parseFromString(text, 'text/xml'); if (d.getElementsByTagName('parsererror').length) throw told(tr('워드 파일이 깨졌거나 열 수 없는 형식이에요.')); return d.documentElement; };

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function label(n, fmt) {
  if (/roman/i.test(fmt)) { let s = ''; for (const [v, t] of ROMAN) while (n >= v) { s += t; n -= v; } return fmt === 'upperRoman' ? s.toUpperCase() : s; }
  if (/letter/i.test(fmt)) { const s = String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26)); return fmt === 'upperLetter' ? s.toUpperCase() : s; }
  if (fmt === 'ganada') return String.fromCharCode([0xac00, 0xb098, 0xb2e4, 0xb77c, 0xb9c8, 0xbc14, 0xc0ac, 0xc544, 0xc790, 0xcc28, 0xce74, 0xd0c0, 0xd30c, 0xd558][(n - 1) % 14]);
  return String(n);
}
// 기호 글꼴(Symbol, Wingdings)로 적힌 자주 쓰는 표시
const SYMBOL = { f0b7: '•', f0fc: '✓', f0a8: '☐', f0fe: '☒', f0e0: '→', f0df: '←', f0f0: '⇒', f06f: '☐', f052: '☑' };

// → { root(HTML), title, part(이름) → 사진 }
export async function readWord(file) {
  const zip = await unzip(file), text = async (n) => { const e = zip.get(n); return e ? new TextDecoder().decode(await (await e.blob()).arrayBuffer()) : null; };
  const start = /<Relationship\b[^>]*officeDocument"[^>]*>/.exec(await text('_rels/.rels') || ''), main = ((start && /Target="\/?([^"]+)"/.exec(start[0])) || [])[1] || 'word/document.xml', dir = main.slice(0, main.lastIndexOf('/') + 1);
  if (!zip.has(main)) throw told(tr('워드 파일이 깨졌거나 열 수 없는 형식이에요.'));
  const xml = async (n) => { const t = await text(n); return t ? parse(t) : null; };
  const relsOf = async (part) => new Map(kids(await xml(dir + '_rels/' + part + '.rels'), 'Relationship').map((r) => [r.getAttribute('Id'), { to: r.getAttribute('Target') || '', out: r.getAttribute('TargetMode') === 'External' }]));
  const doc = await xml(main), rels = await relsOf(main.slice(dir.length)), styleXml = await xml(dir + 'styles.xml'), numXml = await xml(dir + 'numbering.xml');

  const styles = new Map(kids(styleXml, 'style').map((s) => { const p = kid(s, 'pPr'); return [at(s, 'styleId'), { name: (at(kid(s, 'name'), 'val') || '').toLowerCase(), base: at(kid(s, 'basedOn'), 'val'), line: at(kid(p, 'outlineLvl'), 'val'), num: kid(p, 'numPr'), run: kid(s, 'rPr'), left: (() => { const i = kid(p, 'ind'), v = at(i, 'left') ?? at(i, 'start'); return v ? Number(v) : null; })() }]; }));
  // 스타일이 물려받은 것까지 차례로
  const chain = (id) => { const out = [], seen = new Set(); for (let s = styles.get(id); s && !seen.has(s); s = styles.get(s.base)) { seen.add(s); out.push(s); } return out; };
  const leftOf = (pr) => { const i = kid(pr, 'ind'), v = at(i, 'left') ?? at(i, 'start'); return v == null || v === '' ? null : Number(v); };
  const levels = new Map(), nums = new Map();
  for (const a of kids(numXml, 'abstractNum')) levels.set(at(a, 'abstractNumId'), new Map(kids(a, 'lvl').map((l) => [Number(at(l, 'ilvl')), { fmt: at(kid(l, 'numFmt'), 'val') || 'decimal', text: at(kid(l, 'lvlText'), 'val') || '', from: Number(at(kid(l, 'start'), 'val') ?? 1), style: at(kid(l, 'pStyle'), 'val'), left: leftOf(kid(l, 'pPr')) }])));
  for (const n of kids(numXml, 'num')) nums.set(at(n, 'numId'), { abs: at(kid(n, 'abstractNumId'), 'val'), start: new Map(kids(n, 'lvlOverride').map((o) => [Number(at(o, 'ilvl')), at(kid(o, 'startOverride'), 'val')])) });
  const counts = new Map(), begun = new Set();
  function numbered(id, level) {
    const n = nums.get(id), lv = n && levels.get(n.abs), l = lv && lv.get(level); if (!l) return null;
    const c = counts.get(n.abs) || counts.set(n.abs, []).get(n.abs), first = !begun.has(id + '/' + level) && n.start.get(level) != null; begun.add(id + '/' + level);
    c[level] = first ? Number(n.start.get(level)) : c[level] == null ? l.from : c[level] + 1; c.length = level + 1;
    return { left: l.left, bullet: l.fmt === 'bullet' || l.fmt === 'none', at: c[level], text: l.fmt === 'bullet' ? '' : l.text.replace(/%(\d)/g, (_, i) => { const k = i - 1, x = lv.get(k); return x ? label(c[k] ?? x.from, x.fmt) : ''; }) };
  }

  const notes = [], noteXml = { footnote: await xml(dir + 'footnotes.xml'), endnote: await xml(dir + 'endnotes.xml') };
  let title = '';

  // ---------- 글자 ----------
  function look(r, para) {
    const pr = kid(r, 'rPr'), list = [pr, ...chain(at(kid(pr, 'rStyle'), 'val')).map((s) => s.run), ...para.runs], has = (name) => { for (const p of list) { const v = on(p, name); if (v !== null) return v; } return false; };
    const mono = /mono|consolas|courier|menlo/i.test(at(kid(pr, 'rFonts'), 'ascii') || '') || chain(at(kid(pr, 'rStyle'), 'val')).some((s) => /\bcode\b|verbatim/.test(s.name));
    return { b: has('b'), i: has('i'), u: has('u'), s: has('strike') || has('dstrike'), hide: has('vanish'), up: at(kid(pr, 'vertAlign'), 'val'), code: mono && !para.code };
  }
  // ctx: { para(문단 꼴), fields(필드), after(문단 뒤에 놓을 것: 글상자) }
  function inline(n, out, ctx) {
    for (const c of n.children) switch (c.localName) {
      case 'r': run(c, out, ctx); break;
      case 'hyperlink': { const r = rels.get(at(c, 'id')), a = r && r.out ? el('a', { href: r.to + (at(c, 'anchor') ? '#' + at(c, 'anchor') : '') }) : null; if (a) { inline(c, a, ctx); out.append(a); } else inline(c, out, ctx); break; }
      case 'oMath': { const t = texFrom(c); if (t) out.append(el('span', { 'data-type': 'inline-math', 'data-latex': t })); break; }
      case 'oMathPara': for (const m of kids(c, 'oMath')) { const t = texFrom(m); if (t) out.append(el('div', { 'data-type': 'block-math', 'data-latex': t })); } break;
      case 'sdt': inline(kid(c, 'sdtContent') || c, out, ctx); break;
      case 'AlternateContent': alternate(c, (x) => inline(x, out, ctx)); break;
      case 'ins': case 'moveTo': case 'smartTag': case 'fldSimple': case 'customXml': case 'dir': case 'bdo': inline(c, out, ctx); break;
      // del, moveFrom: 지운 것으로 표시된 글은 넣지 않는다
    }
  }
  const alternate = (c, use) => { const x = kid(c, 'Choice') || kid(c, 'Fallback'); if (x) use(x); };
  function run(r, out, ctx) {
    const f = look(r, ctx.para), box = el('span'), fields = ctx.fields, link = () => fields.map((x) => x.show && (/^\s*HYPERLINK\s+(?:\\\w\s+)*"([^"]+)"/i.exec(x.code) || [])[1]).find(Boolean);
    const each = (n) => {
      for (const c of n.children) switch (c.localName) {
        case 't': if (!fields.length || fields.every((x) => x.show)) box.append(c.textContent); break;
        case 'tab': box.append('\t'); break; case 'br': case 'cr': if (!/page|column/.test(at(c, 'type') || '')) box.append(el('br')); break;
        case 'noBreakHyphen': box.append('-'); break; case 'sym': box.append(SYMBOL[(at(c, 'char') || '').toLowerCase()] || ''); break;
        case 'instrText': if (fields.length) fields.at(-1).code += c.textContent; break;
        case 'fldChar': { const t = at(c, 'fldCharType'); if (t === 'begin') fields.push({ code: '', show: false }); else if (t === 'separate' && fields.length) fields.at(-1).show = true; else if (t === 'end') fields.pop(); break; }
        case 'footnoteReference': case 'endnoteReference': { const kind = c.localName.slice(0, -9), note = kids(noteXml[kind], kind).find((x) => at(x, 'id') === at(c, 'id')); if (note) box.append('[' + notes.push(note) + ']'); break; }
        case 'drawing': case 'pict': case 'object': picture(c, box, ctx); break;
        case 'AlternateContent': alternate(c, each); break;
      }
    };
    each(r); if (f.hide || !box.childNodes.length) return;
    let inner = [...box.childNodes]; const wrap = (tag, attrs) => { inner = [el(tag, attrs, ...inner)]; };
    if (f.up === 'superscript' || f.up === 'subscript') wrap(f.up === 'superscript' ? 'sup' : 'sub');
    const url = link(); if (f.code) wrap('code'); if (f.s) wrap('s'); if (f.u && !url && !out.closest('a')) wrap('u'); if (f.i) wrap('em'); if (f.b) wrap('strong'); if (url) wrap('a', { href: url });
    out.append(...inner);
  }
  function picture(c, box, ctx) {
    const name = [...c.getElementsByTagName('*')].find((x) => x.localName === 'docPr'), alt = (name && (name.getAttribute('descr') || '')) || '';
    for (const x of c.getElementsByTagName('*')) {
      if (x.localName === 'rect' && at(x, 'hr')) ctx.after.push(el('hr'));
      if (x.localName === 'txbxContent' && !up(x.parentElement, 'txbxContent', c)) { const d = el('div'); blocks(x, d); ctx.after.push(...d.childNodes); }
      if ((x.localName !== 'blip' && x.localName !== 'imagedata') || up(x, 'txbxContent', c)) continue;
      const rel = rels.get(at(x, 'embed') || at(x, 'id')); if (!rel) continue;
      if (rel.out) { if (/^https?:/i.test(rel.to)) box.append(el('img', { src: rel.to, alt })); } else box.append(el('img', { src: 'part:' + (rel.to[0] === '/' ? rel.to.slice(1) : dir + rel.to), alt }));
    }
  }
  const up = (n, name, stop) => { for (let x = n; x && x !== stop; x = x.parentElement) if (x.localName === name) return true; return false; };

  // ---------- 문단, 목록, 표 ----------
  function blocks(from, root) {
    let stack = [], pre = null;   // stack: 열린 목록 { list, level, kind }
    const put = (e) => { stack = []; pre = null; root.append(e); };
    const item = (level, kind, start) => {
      while (stack.length && (stack.at(-1).level > level || (stack.at(-1).kind === 'task') !== (kind === 'task') || (stack.at(-1).level === level && stack.at(-1).kind !== kind))) stack.pop();
      if (!stack.length || stack.at(-1).level < level) {
        const list = el(kind === 'ol' ? 'ol' : 'ul', start > 1 ? { start } : {}), over = stack.at(-1);
        if (over) over.list.lastElementChild.append(list); else root.append(list);
        stack.push({ list, level, kind });
      }
      const li = el('li'); stack.at(-1).list.append(li); pre = null; return li;
    };
    const para = (p) => {
      const pr = kid(p, 'pPr'), id = at(kid(pr, 'pStyle'), 'val'), line = chain(id), name = (line[0] || {}).name || '', is = (re) => line.some((s) => re.test(s.name));
      if (/^toc \d|^table of figures/.test(name)) return;   // 쪽 번호가 붙은 차례는 메모에서 쓸모가 없다
      const out = at(kid(pr, 'outlineLvl'), 'val') ?? (line.find((s) => s.line != null) || {}).line, level = /^heading (\d)/.exec(name) ? Number(/\d/.exec(name)[0]) : out != null && Number(out) < 9 ? Number(out) + 1 : 0;
      const code = is(/^(html preformatted|source code|code|code block)$/), edge = kid(pr, 'pBdr'), quote = is(/^(intense )?quote$|^block text$/) || (!!kid(edge, 'left') && !kid(edge, 'top') && !code), ctx = { para: { runs: level || name === 'title' || quote ? [] : line.map((s) => s.run), code }, fields: fields.list, after: [] }, box = el('p'); inline(p, box, ctx);
      const words = box.textContent.trim(), empty = !words && !box.querySelector('img, [data-latex]');
      const np = kid(pr, 'numPr') || (line.find((s) => s.num) || {}).num, numId = np && (at(kid(np, 'numId'), 'val') ?? at(kid((line.find((s) => s.num) || {}).num, 'numId'), 'val'));
      let lv = np ? Number(at(kid(np, 'ilvl'), 'val') ?? 0) : 0; if (np && !kid(pr, 'numPr') && numId) { const lvs = levels.get((nums.get(numId) || {}).abs); for (const [k, l] of lvs || []) if (l.style === id) lv = k; }
      const n = numId && numId !== '0' && !empty ? numbered(numId, lv) : null, todo = !level && /^([☐☑☒])[\s\u00a0]*/.exec(box.textContent);
      if (name === 'title' && !title && words && !root.childNodes.length) title = words;
      else if (code) { if (pre) pre.append('\n'); else { put(el('pre')); pre = root.lastElementChild; } box.querySelectorAll('br').forEach((b) => b.replaceWith('\n')); pre.append(box.textContent); }
      else if (level || name === 'title') { if (!empty) { const h = el('h' + (name === 'title' ? 1 : Math.min(3, level)), {}, ...box.childNodes); if (n && n.text) h.prepend(n.text + ' '); put(h); } }
      else if (todo) {
        const li = item(leftOf(pr) || 0, 'task', 1); li.setAttribute('data-done', todo[1] === '☐' ? '0' : '1');
        let cut = todo[0].length; const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); while (cut && walk.nextNode()) { const t = walk.currentNode, k = Math.min(cut, t.data.length); t.data = t.data.slice(k); cut -= k; } li.append(...box.childNodes);
      } else if (n) item((line.find((s) => s.left != null) || n).left ?? (lv + 1) * 720, n.bullet ? 'ul' : 'ol', n.at)   // 깊이는 들여쓴 만큼. 단계마다 목록을 따로 정한 문서도 있다
        .append(...box.childNodes);
      else if (empty) { if (kid(edge, 'bottom') || kid(edge, 'top')) put(el('hr')); else if (!ctx.after.length && !stack.length && !pre) root.append(el('p')); }
      else if (quote) { const q = root.lastElementChild; if (q && q.localName === 'blockquote' && !stack.length) q.append(box); else put(el('blockquote', {}, box)); }
      else put(box);
      if (ctx.after.length) for (const x of ctx.after) put(x);
    };
    const each = (n) => {
      for (const c of n.children) switch (c.localName) {
        case 'p': para(c); break; case 'tbl': put(table(c)); break;
        case 'sdt': if (!/table of contents/i.test(at(kid(kid(kid(c, 'sdtPr'), 'docPartObj'), 'docPartGallery'), 'val') || '')) each(kid(c, 'sdtContent') || c); break;
        case 'AlternateContent': alternate(c, each); break;
        case 'ins': case 'moveTo': case 'customXml': case 'smartTag': each(c); break;
        case 'oMathPara': { const d = el('div'); inline(n, d, { para: { runs: [] }, fields: [], after: [] }); put(d); break; }
      }
    };
    each(from);
  }
  function table(t) {
    const flat = (n, name) => [...n.children].flatMap((c) => (c.localName === name ? [c] : c.localName === 'sdt' ? flat(kid(c, 'sdtContent') || c, name) : /^(ins|customXml)$/.test(c.localName) ? flat(c, name) : []));
    const rows = flat(t, 'tr').filter((r) => !kid(kid(r, 'trPr'), 'del')), lookAt = kid(kid(t, 'tblPr'), 'tblLook'), first = at(lookAt, 'firstRow'), head = rows.length > 1 && (first != null ? /^(1|true|on)$/.test(first) : !!(parseInt(at(lookAt, 'val') || '0', 16) & 0x20)), open = new Map(), body = el('tbody');
    rows.forEach((r, y) => {
      const row = el('tr'), top = !y && head || on(kid(r, 'trPr'), 'tblHeader'); let x = Number(at(kid(kid(r, 'trPr'), 'gridBefore'), 'val') || 0); if (x) row.append(el('td', { colspan: x }));
      for (const c of flat(r, 'tc')) {
        const pr = kid(c, 'tcPr'), wide = Number(at(kid(pr, 'gridSpan'), 'val') || 1), merge = kid(pr, 'vMerge'), from = merge && at(merge, 'val') !== 'restart' && open.get(x);
        if (from) from.setAttribute('rowspan', Number(from.getAttribute('rowspan') || 1) + 1);
        else { const cell = el(top ? 'th' : 'td', wide > 1 ? { colspan: wide } : {}); blocks(c, cell); row.append(cell); if (merge) open.set(x, cell); else open.delete(x); }
        x += wide;
      }
      body.append(row);
    });
    return el('table', {}, body);
  }

  const fields = { list: [] }, root = el('div'); blocks(kid(doc, 'body') || doc, root);
  if (notes.length) {
    root.append(el('hr'));
    for (let i = 0; i < notes.length; i++) { const d = el('div'); blocks(notes[i], d); const p = d.querySelector('p') || d.appendChild(el('p')); p.prepend('[' + (i + 1) + '] '); root.append(...d.childNodes); }
  }
  return { root, title, part: (name) => zip.get(name.normalize('NFC')) };
}
