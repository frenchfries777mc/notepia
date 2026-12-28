// PDF. 브라우저가 종이 너비로 배치한 글자, 선, 사진의 자리를 그대로 읽어 벡터로 옮긴다. 그래서 글을 고르고 찾을 수 있고, 기기가 달라도 같은 모양이다.
import { tr, told, lang } from '../i18n.js';
import { PDFDocument, PDFString, pushGraphicsState, popGraphicsState, rectangle, fill, clip, endPath, moveTo, lineTo, appendBezierCurve, closePath, stroke, setLineWidth, setFillingRgbColor, setStrokingRgbColor, beginText, endText, setFontAndSize, setTextMatrix, showText } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

const K = 10, W = 595.28, H = 841.89, MX = 56, MY = 58, IN = H - MY * 2;   // K: 1pt 를 10px 로 크게 배치해 반올림 오차를 없앤다
const BODY = 'NotepiaPaper', MONO = 'NotepiaMono';
const FACES = {   // 글꼴 → [굵기, 기울임, 파일]
  [BODY]: [[400, 0, 'font/Pretendard-Regular.ttf'], [700, 0, 'font/Pretendard-Bold.ttf']], [MONO]: [[400, 0, 'font/JetBrainsMonoNL-Regular.ttf']],
  ...Object.fromEntries(Object.entries({ Main: 'Regular Bold Italic BoldItalic', Math: 'Italic BoldItalic', AMS: 'Regular', Caligraphic: 'Regular Bold', Fraktur: 'Regular Bold', SansSerif: 'Regular Bold Italic', Script: 'Regular', Size1: 'Regular', Size2: 'Regular', Size3: 'Regular', Size4: 'Regular', Typewriter: 'Regular' })
    .map(([n, v]) => ['KaTeX_' + n, v.split(' ').map((s) => [/Bold/.test(s) ? 700 : 400, /Italic/.test(s) ? 1 : 0, 'dist/export/KaTeX_' + n + '-' + s + '.ttf'])]))
};
const CSS = `.np-paper{position:absolute;left:0;top:0;width:${(W - MX * 2) * K}px;visibility:hidden;pointer-events:none;font:400 ${10.5 * K}px/1.7 ${BODY};color:#1a1a1a;text-align:left;letter-spacing:0;word-break:keep-all;overflow-wrap:anywhere;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.np-paper *{font-kerning:none;font-variant-ligatures:none;text-rendering:geometricPrecision;transition:none}
.np-paper h1,.np-paper h2,.np-paper h3{font-weight:700;line-height:1.4;margin:1.1em 0 .45em}.np-paper h1{font-size:1.6em}.np-paper h2{font-size:1.32em}.np-paper h3{font-size:1.12em}.np-paper h1.title{font-size:2em;margin:0 0 .7em}
.np-paper p,.np-paper ul,.np-paper ol,.np-paper pre,.np-paper table,.np-paper blockquote,.np-paper figure,.np-paper .math{margin:0 0 .65em}.np-paper p:empty{height:1.7em}
.np-paper ul,.np-paper ol{list-style:none;padding:0 0 0 1.7em}.np-paper li{position:relative}.np-paper li>p,.np-paper td>p,.np-paper th>p{margin:0}.np-paper li>ul,.np-paper li>ol{margin:0}
.np-paper .mk{position:absolute;right:calc(100% + .5em);top:0;white-space:nowrap}.np-paper .ck{position:absolute;left:-1.6em;top:.36em;width:1em;height:1em;border:.08em solid #555}.np-paper .ck svg{position:absolute;left:0;top:0;width:100%;height:100%}.np-paper li[data-done="1"]>p{color:#707070;text-decoration:line-through}
.np-paper blockquote{padding-left:1em;border-left:.16em solid #999}.np-paper code{font-family:${MONO},${BODY};font-size:.9em;background:#f0f0f0;padding:.1em .3em}.np-paper pre{background:#f5f5f5;border:.07em solid #d8d8d8;padding:.8em 1em;white-space:pre-wrap;line-height:1.55}.np-paper pre code{background:none;padding:0}
.np-paper hr{border:0;border-top:.07em solid #bbb;margin:1.4em 0}.np-paper table{border-collapse:collapse;table-layout:fixed;width:100%}.np-paper th,.np-paper td{border:.07em solid #bbb;padding:.4em .65em;vertical-align:top;text-align:left}.np-paper th{font-weight:700}
.np-paper img{display:block}.np-paper a{color:#1d5bd8;text-decoration:underline}.np-paper .math{text-align:center}.np-paper .math .katex-display{margin:.3em 0}`;

const files = new Map();
function load(path) {
  if (!files.has(path)) files.set(path, fetch(new URL(path, document.baseURI)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).catch(() => { files.delete(path); throw told(tr('글꼴을 불러오지 못했어요. 연결을 확인해 주세요.')); }));
  return files.get(path);
}
const families = (css) => css.split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter((n) => FACES[n]);
function face(name, weight, italic) {
  const want = weight >= 600 ? 700 : 400, list = FACES[name];
  const f = [...list].sort((a, b) => Math.abs(a[0] - want) + Math.abs(a[1] - italic) * 10 - Math.abs(b[0] - want) - Math.abs(b[1] - italic) * 10)[0];
  return { path: f[2], slant: italic && !f[1] };
}
const color = (s) => { const m = (/rgba?\(([^)]+)\)/.exec(s) || [])[1]; if (!m) return { c: [0, 0, 0], a: 1 }; const [r, g, b, a] = m.split(/[\s,/]+/).filter(Boolean).map(Number); return { c: [r / 255, g / 255, b / 255], a: a ?? 1 }; };
const clusters = (() => { const s = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ko', { granularity: 'grapheme' }) : null; return (t) => (s ? [...s.segment(t)].map((x) => x.segment) : [...t]); })();
// SVG 길 → PDF 길. pdf-lib 의 것은 KaTeX 가 쓰는 '줄 바꿈으로 나눈 숫자'를 못 읽는다. at 은 SVG 좌표를 종이 좌표로 바꾼다
function outline(d, at) {
  const t = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || [], ops = [];
  let x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, qx = 0, qy = 0, cmd = '', last = '', i = 0;
  const n = () => Number(t[i++]), curve = (a, b, c, e, f, g) => { ops.push(appendBezierCurve(...at(a, b), ...at(c, e), ...at(f, g))); cx = c; cy = e; x = f; y = g; };
  while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) cmd = t[i++]; else if (/z/i.test(cmd)) break;
    const up = cmd.toUpperCase(), rel = cmd !== up, X = rel ? x : 0, Y = rel ? y : 0;
    if (up === 'M') { x = X + n(); y = Y + n(); sx = x; sy = y; ops.push(moveTo(...at(x, y))); cmd = rel ? 'l' : 'L'; }
    else if (up === 'L' || up === 'H' || up === 'V') { if (up !== 'V') x = X + n(); if (up !== 'H') y = Y + n(); ops.push(lineTo(...at(x, y))); }
    else if (up === 'C') curve(X + n(), Y + n(), X + n(), Y + n(), X + n(), Y + n());
    else if (up === 'S') { const s = /[CS]/.test(last); curve(s ? 2 * x - cx : x, s ? 2 * y - cy : y, X + n(), Y + n(), X + n(), Y + n()); }
    else if (up === 'Q' || up === 'T') {
      if (up === 'Q') { qx = X + n(); qy = Y + n(); } else { const q = /[QT]/.test(last); qx = q ? 2 * x - qx : x; qy = q ? 2 * y - qy : y; }
      const ex = X + n(), ey = Y + n(); curve(x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, ex + (qx - ex) * 2 / 3, ey + (qy - ey) * 2 / 3, ex, ey);
    } else if (up === 'Z') { x = sx; y = sy; ops.push(closePath()); } else break;
    last = up;
  }
  return ops;
}
// fontkit 은 글자 모양의 길이가 홀수이면 2로 나눈 자리를 적어서 글자가 비어 보인다. 나누지 않는 형식(1)으로 적게 한다
function whole(subset) { const add = subset._addGlyph; subset._addGlyph = function (id) { this.loca.version = 1; return add.call(this, id); }; }
const HIDDEN = /^[\u0000-\u0008\u000b-\u001f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+$/;

function paper({ box, title, pics, katex }) {
  const root = document.createElement('div'), make = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  root.className = 'np-paper'; root.setAttribute('aria-hidden', 'true');
  if (title) root.append(make('h1', 'title', title));
  root.append(...box.childNodes);
  for (const m of root.querySelectorAll('[data-latex]')) { katex.render(m.dataset.latex, m, { output: 'html', throwOnError: false, displayMode: m.nodeName === 'DIV', maxSize: 20, maxExpand: 200 }); if (m.nodeName === 'DIV') m.className = 'math'; }
  for (const list of root.querySelectorAll('ul:not(.todo),ol')) {
    let n = Number(list.getAttribute('start')) || 1, deep = 0; for (let p = list.parentElement; p; p = p.parentElement) if (p.nodeName === 'UL') deep++;
    for (const li of list.children) li.prepend(make('span', 'mk', list.nodeName === 'OL' ? n++ + '.' : deep % 2 ? '◦' : '•'));
  }
  for (const li of root.querySelectorAll('li[data-done]')) {
    const c = make('span', 'ck');
    if (li.dataset.done === '1') { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 100 100'); p.setAttribute('d', 'M20 52L31 41L44 55L71 25L82 36L44 77Z'); s.append(p); c.append(s); }
    li.prepend(c);
  }
  for (const i of root.querySelectorAll('img')) i.pic = pics.get(i.dataset.path);
  return root;
}
// 쪽보다 큰 사진, 줄보다 긴 수식을 종이에 맞춘다
function fit(root) {
  for (const i of root.querySelectorAll('img')) {
    const box = i.closest('figure').parentElement, cs = getComputedStyle(box), room = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const w = Math.min(i.pic.w * 0.75 * K, room * (i.closest('figure').dataset.size === 'half' ? 0.5 : 1), i.pic.w / i.pic.h * IN * K * 0.62);
    i.style.width = w + 'px'; i.style.height = w * i.pic.h / i.pic.w + 'px';
  }
  for (const m of root.querySelectorAll('.katex')) {
    const box = m.closest('p,li,td,th,h1,h2,h3,.math') || root; const cs = getComputedStyle(box), room = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const parts = [...m.querySelectorAll('.katex-base')].map((b) => b.getBoundingClientRect().width), all = parts.reduce((a, b) => a + b, 0);
    let w = Math.max(0, ...parts); if (box.className === 'math') { if (all <= room * 1.5) w = all; else m.style.whiteSpace = 'normal'; }   // 아주 긴 수식은 연산자에서 줄을 바꾼다
    if (w > room && room > 0) m.style.fontSize = parseFloat(getComputedStyle(m).fontSize) * room / w * 0.99 + 'px';
  }
}

export async function toPdf(ctx) {
  const root = paper(ctx), style = document.createElement('style'), added = [];
  style.textContent = CSS;
  const frame = document.createElement('div'); frame.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;contain:strict'; frame.append(root);
  document.head.append(style); document.body.append(frame);
  try {
    // 1. 쓰인 글꼴만 받는다. 화면 배치와 PDF 에 같은 파일을 쓴다
    const used = new Map();
    for (const e of root.querySelectorAll('.katex, .katex *')) { const f = getComputedStyle(e).fontFamily; if (!f.includes(BODY)) e.style.fontFamily = f + ',' + BODY; }   // 수식 속 한글
    for (const e of [root, ...root.querySelectorAll('*')]) {
      if (![...e.childNodes].some((n) => n.nodeType === 3 && n.data)) continue;
      const cs = getComputedStyle(e);
      for (const n of families(cs.fontFamily)) { const f = face(n, Number(cs.fontWeight), cs.fontStyle === 'normal' ? 0 : 1); if (!used.has(f.path)) used.set(f.path, n); }
    }
    for (const p of [FACES[BODY][0][2]]) used.set(p, BODY);
    await Promise.all([...used].map(async ([path, name]) => {
      const bytes = await load(path); if (name.startsWith('KaTeX')) return;   // 수식 글꼴은 화면에 이미 등록돼 있다
      const [w] = FACES[name].find((f) => f[2] === path), f = new FontFace(name, bytes, { weight: String(w) }); document.fonts.add(f); added.push(f); await f.load();
    }));
    await Promise.all([...used].filter(([, n]) => n.startsWith('KaTeX')).map(([path, n]) => { const [w, i] = FACES[n].find((f) => f[2] === path); return document.fonts.load((i ? 'italic ' : '') + w + ' 40px ' + n); }));
    fit(root);
    return await draw(root, ctx, used);
  } finally { frame.remove(); style.remove(); added.forEach((f) => document.fonts.delete(f)); }
}

async function draw(root, { title, pics }, used) {
  const pdf = await PDFDocument.create(), fonts = new Map(), images = new Map();
  pdf.registerFontkit(fontkit); pdf.setTitle(title || tr('제목 없음')); pdf.setCreator('Notepia'); pdf.setProducer('Notepia'); pdf.setLanguage(lang);
  for (const path of used.keys()) { const f = await pdf.embedFont(await load(path), { subset: true, features: { liga: false, clig: false, calt: false, kern: false, dlig: false } }); whole(f.embedder.subset); fonts.set(path, { f, kit: f.embedder.font, has: new Map(), key: path }); }
  const has = (font, cp) => { if (!font.has.has(cp)) font.has.set(cp, font.kit.hasGlyphForCodePoint(cp) ? font.kit.glyphForCodePoint(cp).advanceWidth / font.kit.unitsPerEm : -1); return font.has.get(cp); };
  // 글꼴마다 글자 상자 위에서 기준선까지의 비율을 이 브라우저에서 직접 잰다
  const rise = new Map(), ascent = (cs) => {
    const key = cs.fontFamily + cs.fontWeight + cs.fontStyle;
    if (!rise.has(key)) {
      const p = document.createElement('div'), i = document.createElement('i'), t = document.createTextNode('x');
      p.style.cssText = 'position:absolute;white-space:nowrap;font-size:1000px;line-height:2'; p.style.fontFamily = cs.fontFamily; p.style.fontWeight = cs.fontWeight; p.style.fontStyle = cs.fontStyle;
      i.style.cssText = 'display:inline-block;width:1px;height:0'; p.append(t, i); root.append(p);
      const r = document.createRange(); r.selectNodeContents(t); rise.set(key, (i.getBoundingClientRect().bottom - r.getBoundingClientRect().top) / 1000); p.remove();
    }
    return rise.get(key);
  };
  const o = root.getBoundingClientRect(), items = [], solid = [];   // items: 그릴 것, solid: 쪽이 나뉘면 안 되는 구간
  const at = (r) => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
  const keep = (top, bottom) => { if (bottom - top > 1 && bottom - top <= IN * K) solid.push([top, bottom]); };
  const box = (x, y, w, h, c) => { if (w > 0 && h > 0) items.push({ kind: 'box', x, y, w, h, c }); };
  const range = document.createRange(), measure = document.createElement('canvas').getContext('2d');

  function text(node) {
    const e = node.parentElement, cs = getComputedStyle(e), size = parseFloat(cs.fontSize), s = node.data;
    if (!s || !size) return;
    const weight = Number(cs.fontWeight), italic = cs.fontStyle === 'normal' ? 0 : 1, stack = families(cs.fontFamily).map((n) => { const f = face(n, weight, italic); return { ...fonts.get(f.path), slant: f.slant }; }).filter((f) => f.f);
    const up = ascent(cs) * size, c = color(cs.color).c, link = e.closest('a[href]'), line = { under: !!e.closest('u,ins,a'), through: !!e.closest('s,del,strike,li[data-done="1"]>p') };
    let run = null, i = 0;
    const end = () => { if (run && run.str.trim()) items.push(run); run = null; };
    for (const ch of clusters(s)) {
      range.setStart(node, i); range.setEnd(node, i += ch.length);
      if (HIDDEN.test(ch)) continue;
      const rects = range.getClientRects(), r = rects[rects.length - 1]; if (!r || (!r.width && !/\S/.test(ch))) continue;
      const p = at(r), cps = [...ch].map((x) => x.codePointAt(0)), blank = /^\s$/.test(ch), font = blank ? (run && run.font) || stack[0] : stack.find((f) => cps.every((cp) => has(f, cp) >= 0));
      const top = p.y, y = top + up;
      if (!font) {   // 글꼴에 없는 글자(이모지, 한자)는 기기의 글꼴로 그린 그림을 넣는다
        end(); items.push({ kind: 'glyph', ch, x: p.x, y, w: p.w, h: p.h, top, size, c: cs.color, css: `${cs.fontStyle} ${weight} ${Math.min(size, 200)}px ${cs.fontFamily},sans-serif` }); keep(top, top + p.h); continue;
      }
      const wide = blank ? p.w : cps.reduce((a, cp) => a + has(font, cp), 0) * size;
      if (run && (run.font !== font && run.font.key !== font.key || Math.abs(run.y - y) > 1 || Math.abs(run.x + run.real - p.x) > 1.5)) end();
      if (blank && !run) continue;
      if (!run) { run = { kind: 'text', x: p.x, y, top, h: p.h, w: 0, real: 0, str: '', font, size, c, link: link && link.getAttribute('href'), line }; keep(top, top + p.h); }
      run.str += blank ? ' ' : ch; run.real += blank ? has(font, 32) * size : wide; run.w = p.x + p.w - run.x;
    }
    end();
  }
  function shape(svg) {
    const r = at(svg.getBoundingClientRect()), hide = svg.closest('.hide-tail,.halfarrow-left,.halfarrow-right,.brace-left,.brace-center,.brace-right') || svg.parentElement, view = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number), c = color(getComputedStyle(svg).fill === 'rgb(0, 0, 0)' ? getComputedStyle(svg).color : getComputedStyle(svg).fill).c;
    let area = r; for (let p = hide; p && p !== root && !p.classList.contains('katex'); p = p.parentElement) if (getComputedStyle(p).overflowX === 'hidden') { const q = at(p.getBoundingClientRect()), x = Math.max(area.x, q.x), y = Math.max(area.y, q.y); area = { x, y, w: Math.min(area.x + area.w, q.x + q.w) - x, h: Math.min(area.y + area.h, q.y + q.h) - y }; }
    if (area.w <= 0 || area.h <= 0) return;
    keep(area.y, area.y + area.h);
    const [align = 'xMidYMid', how = 'meet'] = (svg.getAttribute('preserveAspectRatio') || '').split(' ').filter(Boolean);
    for (const p of svg.children) {
      if (p.nodeName === 'path' && view.length === 4) {
        const sx = r.w / view[2], sy = r.h / view[3], s = how === 'slice' ? Math.max(sx, sy) : Math.min(sx, sy), f = (k, a) => (a.includes(k + 'Min') ? 0 : a.includes(k + 'Max') ? 1 : 0.5);
        items.push({ kind: 'path', d: p.getAttribute('d'), x: r.x + (r.w - view[2] * s) * f('x', align) - view[0] * s, y: r.y + (r.h - view[3] * s) * f('Y', align) - view[1] * s, s, area, top: area.y, h: area.h, c });
      } else if (p.nodeName === 'line') {   // \cancel
        const v = (n, all) => { const t = p.getAttribute(n) || '0'; return /%$/.test(t) ? parseFloat(t) / 100 * all : parseFloat(t); };
        items.push({ kind: 'line', a: [r.x + v('x1', r.w), r.y + v('y1', r.h)], b: [r.x + v('x2', r.w), r.y + v('y2', r.h)], w: parseFloat(getComputedStyle(p).strokeWidth) || K / 2, top: r.y, h: r.h, c });
      }
    }
  }
  const later = [];
  function walk(e) {
    const cs = getComputedStyle(e); if (cs.display === 'none') return;
    const name = e.nodeName;
    if (name === 'svg') return shape(e);
    const r = at(e.getBoundingClientRect());
    if (name === 'IMG') { items.push({ kind: 'image', ...r, top: r.y, path: e.dataset.path }); keep(r.y, r.y + r.h); return; }
    if (name === 'TR' || (e.classList.contains('katex'))) keep(r.y, r.y + r.h);
    if (/^H[1-3]$/.test(name) && e.nextElementSibling) { const n = at(e.nextElementSibling.getBoundingClientRect()); keep(r.y, Math.min(n.y + n.h, n.y + 36 * K)); }   // 제목만 쪽 끝에 남지 않게
    if (e.dataset.keep != null) { let n = e; while (n.dataset.keep != null && n.nextElementSibling) n = n.nextElementSibling; keep(r.y, at(n.getBoundingClientRect()).y + n.getBoundingClientRect().height); }   // 그래프의 식과 그림은 같은 쪽에
    const bg = color(cs.backgroundColor); if (bg.a > 0) for (const q of e.getClientRects()) { const b = at(q); box(b.x, b.y, b.w, b.h, bg.c); }
    const w = ['Top', 'Right', 'Bottom', 'Left'].map((s) => (/none|hidden/.test(cs['border' + s + 'Style']) ? 0 : parseFloat(cs['border' + s + 'Width']))), bc = (s) => color(cs['border' + s + 'Color']).c;
    if (name === 'TD' || name === 'TH') {   // 붙은 칸의 선은 칸 경계 위에 한 번만 온다
      const t = 0.75 * K; box(r.x - t / 2, r.y - t / 2, r.w + t, t, bc('Top')); box(r.x - t / 2, r.y - t / 2, t, r.h + t, bc('Left')); box(r.x + r.w - t / 2, r.y - t / 2, t, r.h + t, bc('Right'));
      if (name === 'TH') later.push([r.x - t / 2, r.y + r.h - 0.7 * K, r.w + t, 1.4 * K, [0.2, 0.2, 0.2]]); else box(r.x - t / 2, r.y + r.h - t / 2, r.w + t, t, bc('Bottom'));
    } else {
      if (w[0]) box(r.x, r.y, r.w, w[0], bc('Top')); if (w[2]) box(r.x, r.y + r.h - w[2], r.w, w[2], bc('Bottom'));
      if (w[3]) box(r.x, r.y, w[3], r.h, bc('Left')); if (w[1]) box(r.x + r.w - w[1], r.y, w[1], r.h, bc('Right'));
    }
    for (const n of e.childNodes) { if (n.nodeType === 3) text(n); else if (n.nodeType === 1) walk(n); }
  }
  walk(root); later.forEach((x) => box(...x));   // 제목 행 아래 굵은 선은 다음 행의 선에 덮이지 않게 나중에

  // 쪽 나누기: 줄, 사진, 수식, 표의 행이 잘리지 않는 가장 아래에서 끊는다
  const total = Math.max(1, ...items.map((i) => (i.kind === 'box' ? i.y : i.top) + i.h)), pages = [];
  solid.sort((a, b) => b[1] - a[1]);
  const tops = items.map((i) => [i.kind === 'box' ? i.y : i.top, (i.kind === 'box' ? i.y : i.top) + i.h]).sort((a, b) => a[0] - b[0]);
  for (let from = 0; from < total - 1;) {
    let to = from + IN * K;
    if (to < total) { for (let moved = true; moved;) { moved = false; for (const [a, b] of solid) { if (b <= to) break; if (a < to - 0.5 && a > from + 0.5) { to = a; moved = true; } } } } else to = total + K;
    pages.push([from, to]);
    let next = Infinity; for (const [a, b] of tops) if (b > to + 1) { next = Math.max(a, to); break; }   // 쪽 맨 위의 빈 자리는 건너뛴다
    if (next === Infinity) break; from = next;
  }
  if (!pages.length) pages.push([0, IN * K]);

  for (const path of new Set(items.filter((i) => i.kind === 'image').map((i) => i.path))) { const p = pics.get(path); images.set(path, await (p.type === 'image/png' ? pdf.embedPng(p.small) : pdf.embedJpg(p.small))); }
  const glyphs = new Map();
  for (const g of items) if (g.kind === 'glyph') {
    const key = g.css + g.c + g.ch;
    if (!glyphs.has(key)) {
      const px = Math.min(g.size, 200), c = measure.canvas; measure.font = g.css; const w = Math.ceil(measure.measureText(g.ch).width + px * 0.2); c.width = w; c.height = Math.ceil(px * 1.5);
      measure.font = g.css; measure.fillStyle = g.c; measure.fillText(g.ch, px * 0.1, px * 1.1); glyphs.set(key, { img: await pdf.embedPng(c.toDataURL('image/png')), w: w / px, h: c.height / px });
    }
    g.img = glyphs.get(key);
  }
  const sheets = pages.map(() => pdf.addPage([W, H])), keys = new Map();
  const key = (page, font) => { const k = page.ref + font.key; if (!keys.has(k)) keys.set(k, page.node.newFontDictionary(font.f.name, font.f.ref)); return keys.get(k); };
  for (const i of items) {
    const top = i.kind === 'box' ? i.y : i.top, bottom = top + i.h, mid = (top + bottom) / 2;
    pages.forEach(([from, to], n) => {
      if (i.kind === 'box' || i.kind === 'image' || i.kind === 'path' ? bottom <= from || top >= to : mid < from || mid >= to) return;
      const page = sheets[n], X = (x) => MX + x / K, Y = (y) => H - MY - (y - from) / K, col = i.c && typeof i.c !== 'string' ? i.c : [0, 0, 0];
      if (i.kind === 'box') { const a = Math.max(top, from), b = Math.min(bottom, to); page.pushOperators(setFillingRgbColor(...col), rectangle(X(i.x), Y(b), i.w / K, (b - a) / K), fill()); }
      else if (i.kind === 'image') page.drawImage(images.get(i.path), { x: X(i.x), y: Y(bottom), width: i.w / K, height: i.h / K });
      else if (i.kind === 'glyph') { const s = i.size / K; page.drawImage(i.img.img, { x: X(i.x) - 0.1 * s, y: Y(i.y) - (i.img.h - 1.1) * s, width: i.img.w * s, height: i.img.h * s }); }
      else if (i.kind === 'path') { page.pushOperators(pushGraphicsState(), rectangle(X(i.area.x), Y(i.area.y + i.area.h), i.area.w / K, i.area.h / K), clip(), endPath(), setFillingRgbColor(...col), ...outline(i.d, (x, y) => [X(i.x + x * i.s), Y(i.y + y * i.s)]), fill(), popGraphicsState()); }
      else if (i.kind === 'line') page.pushOperators(setStrokingRgbColor(...col), setLineWidth(i.w / K), moveTo(X(i.a[0]), Y(i.a[1])), lineTo(X(i.b[0]), Y(i.b[1])), stroke());
      else {
        const s = i.size / K; page.pushOperators(beginText(), setFillingRgbColor(...col), setFontAndSize(key(page, i.font), s), setTextMatrix(1, 0, i.font.slant ? 0.25 : 0, 1, X(i.x), Y(i.y)), showText(i.font.f.encodeText(i.str)), endText());
        const rule = (y) => page.pushOperators(setFillingRgbColor(...col), rectangle(X(i.x), y, i.w / K, s * 0.06), fill());
        if (i.line.under) rule(Y(i.y) - s * 0.16); if (i.line.through) rule(Y(i.y) + s * 0.3);
        if (i.link) page.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [X(i.x), Y(bottom), X(i.x + i.w), Y(top)], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(encodeURI(i.link).replace(/%25/g, '%').replace(/[\\()]/g, '\\$&')) } })));
      }
    });
  }
  return pdf.save();
}
