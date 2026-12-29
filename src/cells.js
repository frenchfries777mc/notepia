// 표의 칸 주소로 쓴 식 읽기: "=B2*C2", "=합계(B2:B4)*10%". 열은 A부터, 행은 맨 윗줄이 1. 셈은 calc.js 가 하고 여기서는 글만 다룬다(server/ 도 쓴다).
export const half = (s) => s.normalize('NFC').replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u00a0|\u3000/g, ' ').trim();
const FN = { 합계: 'sum', sum: 'sum', 평균: 'avg', average: 'avg', avg: 'avg', 최대: 'max', max: 'max', 최소: 'min', min: 'min', 개수: 'count', count: 'count', 반올림: 'round', round: 'round', 절댓값: 'abs', 절대값: 'abs', abs: 'abs' };
const SIDE = { 위: 'up', above: 'up', 왼쪽: 'left', left: 'left' }, GONE = '#REF!', MAX = 300;
const REF = /(\$?)([A-Za-z]{1,2})(\$?)(\d{1,4})(?![\p{L}\d(])/uy, NUM = /(?:\d+(?:\.\d+)?|\.\d+)(?![\p{L}\d.])/uy, NAME = /[A-Za-z]+|[가-힣]+/y;
const colOf = (s) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const colName = (c) => (c > 25 ? String.fromCharCode(64 + Math.floor(c / 26)) : '') + String.fromCharCode(65 + (c % 26));
export const cellName = (r, c) => colName(c) + (r + 1);

function tokens(s) {
  const out = []; let i = 1;
  const take = (re) => { re.lastIndex = i; const m = re.exec(s); if (m) i += m[0].length; return m; };
  while (i < s.length) {
    const at = i, c = s[i]; let m;
    if (/\s/.test(c)) { i++; continue; }
    if (s.slice(i, i + GONE.length).toUpperCase() === GONE) { i += GONE.length; out.push({ k: 'ref', gone: true, at, end: i }); continue; }
    if ((m = take(REF))) { out.push({ k: 'ref', fixC: m[1], c: colOf(m[2]), fixR: m[3], r: Number(m[4]) - 1, at, end: i }); continue; }
    if ((m = take(NUM))) { out.push({ k: 'num', v: Number(m[0]), dec: (m[0].split('.')[1] || '').length }); continue; }
    if ((m = take(NAME))) { out.push({ k: 'name', v: m[0].toLowerCase() }); continue; }
    const op = { '×': '*', '·': '*', '∙': '*', '÷': '/', '−': '-', '–': '-', ';': ',' }[c] || c;
    if (!'+-*/^()%:,'.includes(op)) return null;
    out.push({ k: op }); i++;
  }
  return out;
}

function read(s) {
  const t = tokens(s), refs = []; if (!t || !t.length) return null;
  let i = 0; const at = (k) => i < t.length && t[i].k === k, eat = (k) => { if (!at(k)) throw read; return t[i++]; };
  const sum = () => { let a = product(); while (at('+') || at('-')) { const o = t[i++].k; a = { t: o, a, b: product() }; } return a; };
  const product = () => { let a = signed(); while (at('*') || at('/')) { const o = t[i++].k; a = { t: o, a, b: signed() }; } return a; };
  const signed = () => { if (at('-')) { i++; return { t: 'neg', a: signed() }; } if (at('+')) { i++; return signed(); } return power(); };
  const power = () => { const a = percent(); if (!at('^')) return a; i++; return { t: '^', a, b: signed() }; };
  const percent = () => { let a = atom(); while (at('%')) { i++; a = { t: '%', a }; } return a; };
  const area = () => { const a = eat('ref'), b = at(':') ? (i++, eat('ref')) : null; refs.push({ a, b }); return { t: 'ref', a, b }; };
  const call = (f) => {
    const many = !['round', 'abs'].includes(f), args = []; let side = 'up';
    if (at('(')) {
      i++;
      if (at('name') && SIDE[t[i].v] && t[i + 1] && t[i + 1].k === ')') side = SIDE[t[i++].v];
      else if (!at(')')) for (;;) { args.push(many && at('ref') && (!t[i + 1] || [':', ',', ')'].includes(t[i + 1].k)) ? area() : sum()); if (!at(',')) break; i++; }
      eat(')');
    }
    if (!args.length) { if (f !== 'sum' && f !== 'avg') throw read; return { t: 'side', f, side }; }   // =합계 처럼 자리 없이 쓰면 위쪽(또는 왼쪽)
    if (!many && args.length > (f === 'round' ? 2 : 1)) throw read;
    return { t: 'fn', f, args };
  };
  const atom = () => {
    if (at('num')) return { t: 'num', ...t[i++] };
    if (at('ref')) { const e = area(); if (e.b) throw read; return e; }   // 범위는 함수 안에서만
    if (at('(')) { i++; const e = sum(); eat(')'); return e; }
    const f = FN[eat('name').v]; if (!f) throw read; return call(f);
  };
  try { const e = sum(); return i === t.length ? { e, refs, text: s } : null; } catch (x) { if (x !== read) throw x; return null; }
}
const seen = new Map();
// 칸의 글 → { e: 식, refs: 쓴 칸들, text }. 식이 아니거나 아직 덜 썼으면 null
export function parseCells(text) {
  if (text.length > MAX || !/^\s*[=＝]/.test(text)) return null;
  const s = half(text); if (!seen.has(s)) { if (seen.size > 2000) seen.clear(); seen.set(s, read(s)); }
  return seen.get(s);
}

// 식 속의 주소를 바꿔 적는다. one(주소) → [행, 열] | null, area(처음, 끝) → [[행, 열], [행, 열]] | null. null 은 없어진 칸
function rewrite(f, one, area) {
  const put = (x, p) => (p && p[0] >= 0 && p[1] >= 0 ? x.fixC + colName(p[1]) + x.fixR + (p[0] + 1) : GONE), jobs = [];
  for (const { a, b } of f.refs) {
    if (a.gone || (b && b.gone)) continue;
    if (!b) { jobs.push([a.at, a.end, put(a, one(a))]); continue; }
    const p = area(a, b); jobs.push(...(p ? [[a.at, a.end, put(a, p[0])], [b.at, b.end, put(b, p[1])]] : [[a.at, b.end, GONE]]));
  }
  let s = f.text; for (const [from, to, w] of jobs.sort((x, y) => y[0] - x[0])) s = s.slice(0, from) + w + s.slice(to);
  return s;
}
// 아래 칸에 똑같이 넣을 때. $ 를 붙인 쪽은 그대로다
export const copied = (f, down) => { const to = (x) => [x.fixR ? x.r : x.r + down, x.c]; return rewrite(f, to, (a, b) => [to(a), to(b)]); };
// 줄이나 열이 생기거나 없어졌을 때. rows[옛 행] = 새 행 | null
export function moved(f, rows, cols) {
  const to = (list, i) => (i < list.length ? list[i] : i - list.length + list.next), one = (x) => { const r = to(rows, x.r), c = to(cols, x.c); return r == null || c == null ? null : [r, c]; };
  const span = (list, i, j) => { const live = []; for (let k = Math.min(i, j); k <= Math.max(i, j); k++) { const v = to(list, k); if (v != null) live.push(v); } if (!live.length) return null; const lo = Math.min(...live), hi = Math.max(...live); return i <= j ? [lo, hi] : [hi, lo]; };
  return rewrite(f, one, (a, b) => { const r = span(rows, a.r, b.r), c = span(cols, a.c, b.c); return r && c && [[r[0], c[0]], [r[1], c[1]]]; });
}

// 마크다운의 표에 든 식: 곱하기(*)가 기울임으로, $B$2 가 수식으로 읽히지 않게 잠시 다른 글자로 바꾼다. "식 → 답" 의 답은 뗀다. 읽은 뒤 bare 로 되돌린다
const HIDE = { '*': '\ue0f0', $: '\ue0f1' }, SHOW = { '\ue0f0': '*', '\ue0f1': '$' };
export const shield = (md) => md.replace(/^[ \t>]*\|.*$/gm, (line) => line.replace(/(\|[ \t]*(\*\*)?)([=＝][^|]*?)(\*\*)?([ \t]*)(?=\|)/g, (all, head, open, body, close, tail) => {
  if (!open !== !close) return all;
  const s = body.split('→')[0].trim().replace(/\\([^\w\s])/g, '$1');
  return parseCells(s) ? head + s.replace(/[*$]/g, (c) => HIDE[c]) + (close || '') + tail : all;
}));
export const bare = (list) => list.map((n) => (n.text ? { ...n, text: n.text.replace(/[\ue0f0\ue0f1]/g, (c) => SHOW[c]) } : n.content ? { ...n, content: bare(n.content) } : n));
