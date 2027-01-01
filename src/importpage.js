// 가져온 글(마크다운, 노션 HTML, 워드에서 만든 HTML) → 편집기 JSON. 받은 HTML 은 화면에 붙이지 않고 DOMParser 로만 읽는다(스크립트가 돌지 않는다).
// 우리 문서의 표시(사진 경로, 데이터베이스)는 여기서 만든 것만 믿는다. 받은 글에 적힌 표시는 지운다.
import { Marked } from 'marked';
import { DOMParser as PMParser } from '@tiptap/pm/model';
import { formulas, texOf } from './formula.js';
import { gridToDatabase } from './importgrid.js';

export const parseHtml = (html) => new DOMParser().parseFromString(html, 'text/html');
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------- 마크다운 ----------
const mathTag = (tex, block) => (block ? `<div data-math="block" data-tex="${escape(tex.trim())}"></div>` : `<span data-math="" data-tex="${escape(tex.trim())}"></span>`);
const blockMath = { name: 'mathBlock', level: 'block', start: (s) => { const m = /(^|\n) {0,3}(\$\$|\\\[)/.exec(s); return m ? m.index : undefined; }, tokenizer: (s) => { const m = /^ {0,3}(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n|$)/.exec(s); return m ? { type: 'mathBlock', raw: m[0], tex: m[1] || m[2] } : undefined; }, renderer: (t) => mathTag(t.tex, true) };
// 돈($5)과 헷갈리지 않게 여는 $ 뒤와 닫는 $ 앞이 빈칸이면 수식으로 보지 않는다
const inlineMath = { name: 'mathInline', level: 'inline', start: (s) => { const i = s.search(/\$|\\\(/); return i < 0 ? undefined : i; }, tokenizer: (s) => { const m = /^\$\$([^$]+?)\$\$/.exec(s) || /^\$(?![\s$])((?:\\[\s\S]|[^\\$\n])*?(?:\\[^\s]|[^\\\s$]))\$(?!\d)/.exec(s) || /^\\\(([\s\S]+?)\\\)/.exec(s); return m ? { type: 'mathInline', raw: m[0], tex: m[1] } : undefined; }, renderer: (t) => mathTag(t.tex) };
// 마크다운 규칙대로면 **"말"**은 처럼 문장 부호 뒤에 조사가 붙은 굵은 글씨가 풀린다
const strong = { name: 'strongAny', level: 'inline', start: (s) => { const i = s.indexOf('**'); return i < 0 ? undefined : i; }, tokenizer(s) { const m = /^\*\*(?![\s*])((?:(?!\*\*)[^\n])*?[^\s*])\*\*(?!\*)/.exec(s); return m ? { type: 'strongAny', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined; }, renderer(t) { return '<strong>' + this.parser.parseInline(t.tokens) + '</strong>'; } };
const mark = { name: 'markText', level: 'inline', start: (s) => { const i = s.indexOf('=='); return i < 0 ? undefined : i; }, tokenizer(s) { const m = /^==(?=\S)([^=\n]*[^\s=])==(?!=)/.exec(s); return m ? { type: 'markText', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) } : undefined; }, renderer(t) { return this.parser.parseInline(t.tokens); } };
// 옵시디언의 [[메모]], [[메모|보일 글]], ![[사진.png]]
const wiki = { name: 'wiki', level: 'inline', start: (s) => { const i = s.search(/!?\[\[/); return i < 0 ? undefined : i; }, tokenizer: (s) => { const m = /^(!?)\[\[([^[\]|\n]+)(?:\|([^[\]\n]*))?\]\]/.exec(s); return m ? { type: 'wiki', raw: m[0], show: m[1], to: m[2].trim(), text: m[3] } : undefined; }, renderer: (t) => (t.show ? `<img data-wiki="${escape(t.to)}" alt="${escape(t.to)}">` : `<a data-wiki="${escape(t.to)}">${escape(t.text || t.to)}</a>`) };
const marked = new Marked({ gfm: true, extensions: [blockMath, inlineMath, strong, mark, wiki] });

// 한 줄을 80자쯤에서 끊어 쓴 글은 이어 붙이고, 아니면 적힌 대로 줄을 바꾼다
const wrapped = (text) => { const lines = text.split('\n').filter((l, i, all) => /^[^\s#>|*+-]/.test(l) && /^[^\s#>|*+-]/.test(all[i + 1] || '')); return lines.length > 3 && lines.filter((l) => l.length >= 60 && l.length <= 100).length > lines.length * 0.7; };
// → { title(맨 앞의 큰 제목), root }
export function readMarkdown(src) {
  let text = src.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'), title = '', head = '';
  const front = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text);
  if (front && /^[\w가-힣-]+[ \t]*:/m.test(front[1])) { text = text.slice(front[0].length); const t = /^title[ \t]*:[ \t]*(.+)$/m.exec(front[1]); if (t) title = t[1].trim().replace(/^(["'])(.*)\1$/, '$2'); head = front[1].split('\n').filter((l) => l.trim() && !/^title[ \t]*:/.test(l)).join('\n'); }
  const tokens = marked.lexer(text, { ...marked.defaults, breaks: !wrapped(text) }), first = tokens.findIndex((t) => t.type !== 'space');
  if (first >= 0 && !title && tokens[first].type === 'heading' && tokens[first].depth === 1) { const h = parseHtml(marked.parser([tokens[first]])).body; h.querySelectorAll('[data-tex]').forEach((m) => m.replaceWith(m.dataset.tex)); title = squash(h.textContent) || title; tokens.splice(first, 1); }
  const root = parseHtml(marked.parser(tokens, { ...marked.defaults, breaks: !wrapped(text) })).body;
  if (head) { const p = root.ownerDocument.createElement('p'); head.split('\n').forEach((l, i) => p.append(...(i ? [root.ownerDocument.createElement('br')] : []), l)); root.prepend(p); }
  return { title, root };
}

// ---------- 노션 HTML ----------
// → { title, root, rows(속성이 있어 데이터베이스의 한 줄인지) } 또는 노션 것이 아니면 보통 웹 문서로
// heads: 데이터베이스의 줄이면 그 표의 열 이름들. 표에 있는 속성은 글에 다시 적지 않고, 속성에 붙은 사진과 파일은 글로 옮긴다
export function readHtml(src, heads) {
  const doc = parseHtml(src), body = doc.querySelector('.page-body'), root = doc.createElement('div'), h1 = doc.querySelector('.page-title, header h1');
  const title = squash((h1 && h1.textContent) || (doc.querySelector('title') || {}).textContent);
  const trs = [...doc.querySelectorAll('table.properties tr')], hung = heads ? trs.flatMap((r) => [...(r.cells[1] ? r.cells[1].querySelectorAll('img, a[href]') : [])].filter((e) => e.localName === 'img' ? !e.closest('.user, .icon') : !e.querySelector('img') && !/^[a-z][\w+.-]*:|\.html$/i.test(e.getAttribute('href')))) : [];
  const props = trs.map((r) => [squash(r.cells[0] && r.cells[0].textContent), r.cells[1] ? cellText(r.cells[1]) : '']).filter(([k, v]) => k && v && !(heads && heads.includes(k)));
  if (props.length) { const p = doc.createElement('p'); props.forEach(([k, v], i) => p.append(...(i ? [doc.createElement('br')] : []), k + ': ' + v)); root.append(p); }
  for (const e of hung) { const p = doc.createElement('p'); p.append(e); root.append(p); }
  const about = doc.querySelector('.page-description'); if (about && squash(about.textContent)) { const p = doc.createElement('p'); p.append(...about.childNodes); root.append(p); }
  if (body) { root.append(...body.childNodes); for (const t of doc.querySelectorAll('table.collection-content')) root.append(t); newlines(root); } else { const first = doc.body.querySelector('h1'); if (first && squash(first.textContent) === title) first.remove(); root.append(...doc.body.childNodes); }
  return { title, root, notion: !!body, row: !!doc.querySelector('table.properties'), bare: !!body && !squash(root.textContent.slice(props.length ? root.firstChild.textContent.length : 0)) && !root.querySelector('img, table, a, hr, figure') };
}
function newlines(root) {   // 노션은 글 속의 줄바꿈을 글자 그대로 내보낸다
  const doc = root.ownerDocument, all = [], walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (walk.nextNode()) if (/\S/.test(walk.currentNode.data) && walk.currentNode.data.includes('\n') && !walk.currentNode.parentElement.closest('pre, annotation, style, script, .katex')) all.push(walk.currentNode);
  for (const t of all) t.replaceWith(...t.data.split('\n').flatMap((s, i) => [...(i ? [doc.createElement('br')] : []), s]));
}
function cellText(c) {
  const box = c.querySelector('.checkbox, input[type=checkbox]'); if (box) return box.matches('.checkbox-on, [checked]') ? 'Yes' : 'No';
  const tags = [...c.querySelectorAll('.selected-value, .status-value')]; if (tags.length) return tags.map((t) => squash(t.textContent)).filter(Boolean).join(', ');
  const url = c.querySelector('a.url-value'); if (url) return url.getAttribute('href') || squash(url.textContent);
  const many = [...c.children].filter((x) => x.matches('a, .user')); return (many.length > 1 ? many.map((x) => squash(x.textContent)).join(', ') : squash(c.textContent)).replace(/^@(?=\S+ ?\d)/, '');
}
const ICONS = [[/typesTitle|typesText/, 'text'], [/typesNumber|typesAutoIncrement/, 'number'], [/typesMultipleSelect/, 'multi'], [/typesSelect|typesStatus/, 'select'], [/typesCheckbox/, 'check'], [/typesUrl/, 'url'], [/typesDate/, 'date']];
export function readCollection(table) {
  const head = [...table.querySelectorAll(':scope > thead > tr > th')], rows = [...table.querySelectorAll(':scope > tbody > tr')];
  const types = head.map((h, i) => { const s = h.innerHTML, k = ICONS.find(([re]) => re.test(s)); return i && rows.some((r) => r.cells[i] && r.cells[i].querySelectorAll('.selected-value').length > 1) ? 'multi' : i ? k && k[1] : 'text'; });
  return { head: head.map((h) => squash(h.textContent)), types, body: rows.map((r) => [...r.cells].map(cellText)), links: rows.map((r) => (r.cells[0] && r.cells[0].querySelector('a[href]') || { getAttribute: () => null }).getAttribute('href')) };
}

// ---------- 다듬기 ----------
const UP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', n: 'ⁿ', i: 'ⁱ' }, DOWN = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋' };
const JUNK = 'script, style, template, noscript, iframe, object, embed, canvas, button, select, textarea, link, meta, nav, svg, .table_of_contents, .page-header-icon, .page-cover-image, .property-icon, colgroup';
const KEEP = ['href', 'colspan', 'rowspan', 'start'];
// ctx.link(주소) → { href } 다른 메모나 웹, { file, name } 묶음 속 파일, { nodes } 데이터베이스, null 이면 글만 남긴다. ctx.wiki(이름) 도 같다. ctx.rows(주소들, 데이터베이스, 열 이름들): 줄에 본문을 잇고, 이을 수 없는 줄의 메모 링크 [주소, 이름]들을 준다
export function toNodes(root, ctx, schema) {
  const doc = root.ownerDocument, mine = new WeakSet(), all = (q) => [...root.querySelectorAll(q)], live = (e) => root.contains(e);
  const make = (tag, attrs, ...kids) => { const e = doc.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); mine.add(e); return e; };
  const math = (tex, block) => make(block ? 'div' : 'span', { 'data-type': block ? 'block-math' : 'inline-math', 'data-latex': tex });
  // 수식
  for (const e of all('[data-tex]')) e.replaceWith(math(e.dataset.tex, e.dataset.math === 'block'));
  for (const e of all('figure.equation, .notion-text-equation-token, .katex-display, .katex, math')) {
    if (!live(e)) continue; const note = e.querySelector('annotation'), tex = squash((note && note.textContent) || e.getAttribute('alttext')); if (tex) e.replaceWith(math(tex, e.matches('figure.equation, .katex-display') || e.getAttribute('display') === 'block'));
  }
  for (const e of all('[data-latex]')) if (!mine.has(e)) { const type = e.getAttribute('data-type'); e.replaceWith(math(e.getAttribute('data-latex'), type === 'block-math')); }   // 워드에서 온 것
  all(JUNK).forEach((e) => e.remove());

  // 코드. ```graph 는 노트피아에서 내보낸 그래프다
  for (const pre of all('pre')) {
    pre.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    const lang = (/\b(?:language|lang)-([\w+#-]+)/.exec([pre, ...pre.querySelectorAll('code')].map((e) => e.className).join(' ')) || [])[1], text = pre.textContent.replace(/\n$/, '');
    if (lang === 'graph') try { const m = math(texOf(formulas(text)), true); m.setAttribute('data-graph', text.trim()); pre.replaceWith(m); continue; } catch (e) { if (e.code !== 'formula') throw e; }
    const code = make('code', lang && !/^plain/i.test(lang) ? { class: 'language-' + lang.toLowerCase() } : {}, text); pre.replaceWith(make('pre', {}, code));
  }

  // 데이터베이스
  for (const t of all('table.collection-content')) {
    const g = readCollection(t), name = t.previousElementSibling && t.previousElementSibling.matches('.collection-title') ? t.previousElementSibling : null, title = name ? squash(name.textContent) : '';
    if (name) name.remove(); const json = gridToDatabase(title, g.head, g.body, g.types), left = ctx.rows(g.links, json, g.head); t.replaceWith(database(json), ...list(left));
  }
  function database(json) { return make('div', { 'data-database': JSON.stringify(json) }); }
  function list(ids) { return ids.length ? [make('ul', {}, ...ids.map(([href, name]) => make('li', {}, make('p', {}, make('a', { href }, name || '-')))))] : []; }

  // 노션과 웹의 감싸개
  all('div').forEach((d) => { if (!mine.has(d) && (d.matches('.indented') || /display:\s*contents/.test(d.getAttribute('style') || ''))) d.replaceWith(...d.childNodes); });
  for (const b of all('a.bookmark')) { const t = b.querySelector('.bookmark-title'), href = b.getAttribute('href') || ''; const a = doc.createElement('a'); a.setAttribute('href', href); a.append((t && squash(t.textContent)) || href); const p = doc.createElement('p'); p.append(a); b.replaceWith(p); }
  for (const c of all('figure.callout, aside, .callout')) {
    c.querySelectorAll('img').forEach((i) => { if (/^https:\/\/(www\.)?notion\.(so|com)\/icons\//.test(i.getAttribute('src') || '')) i.remove(); });
    const q = doc.createElement('blockquote'), inner = c.matches('figure') && c.children.length > 1 ? c.lastElementChild : c, mark = inner !== c ? squash(c.firstElementChild.textContent) : '';
    q.append(...inner.childNodes); if (mark) { const first = q.firstElementChild && q.firstChild === q.firstElementChild && q.firstElementChild.matches('p, h1, h2, h3') ? q.firstElementChild : q; first.prepend(mark + ' '); }
    if (c.querySelector('img')) q.prepend(...c.querySelectorAll('img')); c.replaceWith(q);
  }
  for (const s of all('summary')) { const size = /font-size:\s*(1\.875|1\.5|1\.25)em/.exec(s.getAttribute('style') || ''), only = s.querySelector('h1, h2, h3'), tag = size ? { 1.875: 'h1', 1.5: 'h2', 1.25: 'h3' }[size[1]] : only ? only.localName : 'p', e = doc.createElement(tag); if (only) only.replaceWith(...only.childNodes); e.append(...s.childNodes); s.replaceWith(e); }
  all('details').forEach((d) => d.replaceWith(...d.childNodes));

  // 할 일과 목록
  for (const li of all('li')) {
    const box = [...li.querySelectorAll('input[type=checkbox], .checkbox')].find((b) => b.closest('li') === li); if (box) { li.setAttribute('data-done', box.matches('[checked], .checkbox-on') ? '1' : '0'); box.remove(); const w = doc.createTreeWalker(li, NodeFilter.SHOW_TEXT).nextNode(); if (w) w.data = w.data.replace(/^\s+/, ''); }
  }
  all('input').forEach((e) => e.remove());
  const kind = (e) => e.localName + (e.children[0] && e.children[0].hasAttribute('data-done') ? '1' : '');
  for (const u of all('ul, ol')) for (let run = []; u.children.length;) {   // 할 일과 보통 줄이 섞인 목록은 나눈다
    const done = u.children[0].hasAttribute('data-done'); run = []; for (const li of u.children) { if (li.hasAttribute('data-done') !== done) break; run.push(li); }
    if (run.length === u.children.length) break; const part = u.cloneNode(false); mine.has(u) && mine.add(part); part.append(...run); u.before(part);
  }
  for (const u of all('ul, ol')) if (live(u)) for (let n; (n = u.nextElementSibling) && /^[uo]l$/.test(n.localName) && kind(n) === kind(u) && !/\S/.test(u.nextSibling.nodeType === 3 ? u.nextSibling.data : '') && !(ctx.word);) { u.append(...n.childNodes); n.remove(); }   // 노션은 줄마다 목록을 따로 만든다
  for (const li of all('li[data-done]')) { const n = make('li', { 'data-type': 'taskItem', 'data-checked': String(li.getAttribute('data-done') === '1') }, make('div', {}, ...li.childNodes)); li.replaceWith(n); if (n.parentElement.localName !== 'ul' || !mine.has(n.parentElement)) { const u = n.parentElement, t = make('ul', { 'data-type': 'taskList' }, ...u.childNodes); u.replaceWith(t); } }

  // 사진과 링크
  const file = (f) => (f.photo ? make('figure', { 'data-photo': '', 'data-path': f.file, 'data-name': f.name }) : make('div', { 'data-attachment': '', 'data-path': f.file, 'data-name': f.name }));
  for (const i of all('img')) {
    const src = i.getAttribute('src') || '', to = i.dataset.wiki ? ctx.wiki(i.dataset.wiki) : ctx.link(src, true), alt = squash(i.getAttribute('alt'));
    const a = i.closest('a'), put = to && to.file ? file({ ...to, name: alt && alt !== src && /\S/.test(alt) && to.photo ? alt : to.name }) : to && to.href ? make('a', { href: to.href }, alt || to.href) : doc.createTextNode(alt && !/^https?:/.test(src) ? alt : '');
    if (a && to && live(a)) { a.before(put); i.remove(); if (!squash(a.textContent) && !a.querySelector('img')) a.remove(); } else i.replaceWith(put);
  }
  for (const a of all('a')) {
    if (mine.has(a)) continue; const to = a.dataset.wiki ? ctx.wiki(a.dataset.wiki) : ctx.link(a.getAttribute('href') || '');
    if (!to || !squash(a.textContent)) a.replaceWith(...a.childNodes); else if (to.nodes) { a.replaceWith(...to.nodes.map(database), ...list(to.rows || []), ...(to.files || []).map(file)); } else if (to.file) a.replaceWith(file(to)); else { const n = make('a', { href: to.href }, ...a.childNodes); a.replaceWith(n); }
  }
  all('video, audio, source, picture').forEach((e) => e.replaceWith(...e.childNodes));

  // 글 꼴
  for (const e of all('sup, sub')) { const map = e.localName === 'sup' ? UP : DOWN, t = e.textContent; e.replaceWith(...(t && [...t].every((c) => map[c]) ? [[...t].map((c) => map[c]).join('')] : e.childNodes)); }
  for (const e of all('h4, h5, h6')) { const x = doc.createElement('h3'); x.append(...e.childNodes); e.replaceWith(x); }
  for (const t of all('time')) t.replaceWith(t.textContent.replace(/^@/, ''));
  for (const f of all('figcaption')) { if (squash(f.textContent)) { const p = doc.createElement('p'); p.append(...f.childNodes); f.replaceWith(p); } else f.remove(); }
  for (const f of all('figure')) if (!mine.has(f)) f.replaceWith(...f.childNodes);
  for (const t of all('table').reverse()) if (t.parentElement.closest('table') || ![...t.rows].some((r) => r.cells.length)) t.replaceWith(...[...t.querySelectorAll('td, th')].map((c) => { const d = doc.createElement('div'); d.append(...c.childNodes); return d; }));   // 표 속의 표는 글로
  for (const e of all('*')) if (!mine.has(e)) for (const { name } of [...e.attributes]) if (!KEEP.includes(name)) e.removeAttribute(name);
  const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (walk.nextNode()) { const t = walk.currentNode, s = t.data.normalize('NFC'); if (s !== t.data) t.data = s; }   // 맥에서 온 풀어쓴 한글
  for (const p of all('p')) if (!p.childNodes.length && !ctx.word) p.remove();

  const block = (n) => n.nodeType === 1 && /^(figure|div|pre|ul|ol|table|blockquote|hr)$/.test(n.localName);
  for (const p of all('p')) { const k = [...p.childNodes].filter((n) => n.nodeType !== 3 || /\S/.test(n.data)); if (k.length && k.every((n) => block(n) || n.nodeName === 'BR') && k.some(block)) p.replaceWith(...k.filter(block)); }   // 사진이나 큰 수식만 든 문단은 벗긴다
  const nodes = PMParser.fromSchema(schema).parse(root, { preserveWhitespace: ctx.word ? 'full' : false }).toJSON().content || [];
  return nodes.filter((n, i, list) => !blank(n) || (i > 0 && i < list.length - 1 && !blank(list[i - 1]) && list.slice(i).some((x) => !blank(x))));
}
const blank = (n) => n.type === 'paragraph' && !(n.content || []).some((c) => c.type !== 'hardBreak' && (c.type !== 'text' || c.text.trim()));
