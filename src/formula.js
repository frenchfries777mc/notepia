// 그래프로 그릴 식 읽기. 손으로 친 식(y = x^2/3, sin 2x, √x)과 LaTeX 를 모두 받아 계산하는 함수로 바꾼다. 글을 코드로 실행하지 않는다.
import { tr } from './i18n.js';
const FN = { sin: Math.sin, cos: Math.cos, tan: Math.tan, sec: (v) => 1 / Math.cos(v), csc: (v) => 1 / Math.sin(v), cot: (v) => 1 / Math.tan(v), asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, ln: Math.log, log: Math.log10, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, sgn: Math.sign };
const ALIAS = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', cosec: 'csc', abs: 'abs', sqrt: 'sqrt', cbrt: 'cbrt', pi: 'π' };
const INVERSE = { sin: 'asin', cos: 'acos', tan: 'atan' }, TRIG = /^(sin|cos|tan|sec|csc|cot)$/;
const NAMES = [...Object.keys(FN), ...Object.keys(ALIAS)].sort((a, b) => b.length - a.length);
const BAD = tr('식을 읽을 수 없어요.'), MAX = 300;
const fail = (m = BAD) => { throw Object.assign(new Error(m), { code: 'formula' }); };
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁽⁾ˣⁿ', SUP_TO = '0123456789+-()xn';

// 여러 줄, 쉼표, LaTeX 의 연립식을 식 하나씩으로 나눈다
export function lines(src) {
  return String(src || '').replace(/\\(begin|end)\s*\{[^{}]*\}/g, '\n').replace(/\\left\s*\\\{|\\right\s*\./g, '').replace(/\\\\(\[[^\]]*\])?/g, '\n').replace(/&/g, '').split(/[\n,;]/).map((s) => s.trim()).filter(Boolean);
}

function tokens(src) {
  let s = src.replace(new RegExp('[' + SUP + ']+', 'g'), (m) => '^{' + [...m].map((c) => SUP_TO[SUP.indexOf(c)]).join('') + '}').normalize('NFKC')
    .replace(/[−–—]/g, '-').replace(/[×·∙⋅∗]/g, '*').replace(/[÷⁄]/g, '/').replace(/\*\*/g, '^')
    .replace(/\\(?:left|right|big|Big|bigl|bigr)?\s*\\?(lvert|rvert)(?![a-z])/g, (_, k) => (k[0] === 'l' ? '⟨' : '⟩')).replace(/\\left\s*\|/g, '⟨').replace(/\\right\s*\|/g, '⟩')
    .replace(/\\left\s*\\?([({[])/g, (_, c) => (c === '{' ? '(' : c)).replace(/\\right\s*\\?([)}\]])/g, (_, c) => (c === '}' ? ')' : c)).replace(/\\(left|right)(?![a-z])/g, '').replace(/\\\{/g, '(').replace(/\\\}/g, ')')
    .replace(/\\[dtc]frac(?![a-z])/g, '\\frac').replace(/\\frac\s*(\d)\s*(\d)/g, '\\frac{$1}{$2}').replace(/\\(frac|sqrt)\s*(\d)/g, '\\$1{$2}')
    .replace(/\\(?:text|mathrm|operatorname|mathit)\s*\{([^{}]*)\}/g, ' $1 ').replace(/\\(?:cdot|times|ast)(?![a-z])/g, '*').replace(/\\div(?![a-z])/g, '/').replace(/\\(?:displaystyle|limits|quad|qquad|,|;|:|!| )/g, ' ')
    .replace(/\\(?:le|ge|leq|geq|lt|gt|ne|neq)(?![a-z])/g, '<').replace(/\\lfloor(?![a-z])/g, '⌊').replace(/\\rfloor(?![a-z])/g, '⌋').replace(/\\([a-zA-Z]+)/g, (_, w) => ' ' + (w === 'frac' ? '⊘' : w) + ' ').replace(/~/g, ' ');
  if (/[<>≤≥≠]/.test(s)) fail(tr('부등식은 그릴 수 없어요.'));
  const out = [];
  for (let i = 0, gap = false; i < s.length;) {
    const c = s[i], put = (k, v, n) => { out.push({ k, v, gap }); gap = false; i += n; };
    if (/\s/.test(c)) { gap = true; i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i, i + 40)); if (num) { put('num', num[0], num[0].length); continue; }
    if (/[a-zA-Z]/.test(c)) {
      const low = s.slice(i, i + 8).toLowerCase(), name = NAMES.find((n) => low.startsWith(n));
      if (name) { const n = ALIAS[name] || name; put(n === 'π' ? 'id' : 'fn', n, name.length); } else put('id', /[XY]/.test(c) ? c.toLowerCase() : c, 1);
      continue;
    }
    if (c === '√') put('fn', 'sqrt', 1); else if (/[\p{L}]/u.test(c)) put('id', c, 1); else if ('+-*/^_=(){}[]|⟨⟩⌊⌋⊘\''.includes(c)) put(c, c, 1); else fail();
  }
  return out;
}

const num = (v) => ({ t: 'num', v });
function parse(t) {
  let i = 0, bars = 0;
  const at = (k) => i < t.length && t[i].k === k, eat = (k) => { if (!at(k)) fail(); return t[i++]; };
  const starts = () => i < t.length && (['num', 'id', 'fn', '(', '{', '⟨', '⌊', '⊘'].includes(t[i].k) || (at('|') && !bars));
  const inside = (close) => { const keep = bars; bars = 0; const e = sum(); bars = keep; eat(close); return e; };
  function sum() { let a = product(); while (at('+') || at('-')) { const o = t[i++].k; a = { t: o, a, b: product() }; } return a; }
  function signed() { if (at('-')) { i++; return { t: 'neg', a: signed() }; } if (at('+')) { i++; return signed(); } return power(); }
  function product() {
    let a = signed();
    for (;;) {
      if (at('*') || at('/')) { const o = t[i++].k; a = { t: o, a, b: signed(), dot: o === '*' }; } else if (starts()) { if (at('num')) fail(); a = { t: '*', a, b: power() }; } else return a;
    }
  }
  function power() { const a = atom(); if (!at('^')) return a; i++; return { t: '^', a, b: signed() }; }
  // 괄호 없는 함수의 속: sin 2x cos x 는 sin(2x)·cos(x), sin x/2 는 sin(x)/2
  function argument() {
    if (['(', '{', '⟨', '|', '⌊'].some(at)) return atom();
    if (at('-')) { i++; return { t: 'neg', a: argument() }; }
    let a = power(); while (starts() && !at('fn') && !at('num') && !(at('(') && t[i].gap)) a = { t: '*', a, b: power() };
    return a;
  }
  function call(name) {
    if (name === 'sqrt' || name === 'cbrt') {
      let n = name === 'cbrt' ? num(3) : num(2); if (at('[')) { i++; n = inside(']'); }
      return { t: 'root', n, a: atom() };
    }
    let up = null, base = null;
    for (;;) { if (at('^') && !up) { i++; up = at('-') ? signed() : atom(); } else if (at('_') && name === 'log' && !base) { i++; base = atom(); } else break; }
    const a = argument();
    if (name === 'abs') return { t: 'abs', a };
    if (up && up.t === 'neg' && up.a.v === 1 && INVERSE[name]) return { t: 'fn', n: INVERSE[name], a };
    const f = { t: 'fn', n: name, a, base }; return up ? { t: '^', a: f, b: up } : f;
  }
  function atom() {
    if (i >= t.length) fail();
    const x = t[i++];
    switch (x.k) {
      case 'num': return num(Number(x.v));
      case 'fn': return call(x.v);
      case '(': return inside(')'); case '{': return inside('}'); case '⟨': return { t: 'abs', a: inside('⟩') }; case '⌊': return { t: 'fn', n: 'floor', a: inside('⌋') };
      case '|': { bars++; const e = sum(); bars--; eat('|'); return { t: 'abs', a: e }; }
      case '⊘': { eat('{'); const a = inside('}'); eat('{'); return { t: '/', a, b: inside('}') }; }
      case '[': return fail(tr('[ ] 대신 ( ) 나 floor( ) 를 써 주세요.'));
      case 'id': if (x.v === 'x' || x.v === 'y') return { t: 'var', n: x.v }; if (x.v === 'e' || x.v === 'π') return { t: 'const', n: x.v }; return fail(tr('{0} 값을 알 수 없어요. x와 y만 쓸 수 있어요.', x.v));
      default: return fail();
    }
  }
  const e = sum(); if (i < t.length) fail(); return e;
}

const uses = (e, test) => !!e && (test(e) || uses(e.a, test) || uses(e.b, test) || uses(e.base, test) || (typeof e.n === 'object' && uses(e.n, test)));
const has = (e, n) => uses(e, (k) => k.t === 'var' && k.n === n);
// 밑이 음수일 때: 지수가 x^(1/3) 처럼 분모가 홀수인 분수면 실수 값이 있다
function odd(e) { for (let q = 3; q < 100; q += 2) { const p = e * q; if (Math.abs(p - Math.round(p)) < 1e-9) return Math.round(p) % 2 ? -1 : 1; } return NaN; }
function compile(e) {
  switch (e.t) {
    case 'num': return () => e.v;
    case 'const': { const v = e.n === 'e' ? Math.E : Math.PI; return () => v; }
    case 'var': return e.n === 'x' ? (x) => x : (_, y) => y;
    case 'neg': { const a = compile(e.a); return (x, y) => -a(x, y); }
    case 'abs': { const a = compile(e.a); return (x, y) => Math.abs(a(x, y)); }
    case 'fn': { const a = compile(e.a), f = FN[e.n]; if (e.base) { const b = compile(e.base); return (x, y) => Math.log(a(x, y)) / Math.log(b(x, y)); } return (x, y) => f(a(x, y)); }
    case 'root': { const a = compile(e.a), n = compile(e.n); return (x, y) => { const v = a(x, y), k = n(x, y); return k === 2 ? Math.sqrt(v) : k === 3 ? Math.cbrt(v) : v < 0 && Math.abs(k % 2) === 1 ? -((-v) ** (1 / k)) : v ** (1 / k); }; }
    case '^': {
      const a = compile(e.a), b = compile(e.b); if (has(e.b, 'x') || has(e.b, 'y')) return (x, y) => a(x, y) ** b(x, y);
      const k = b(0, 0), s = Number.isInteger(k) ? 0 : odd(k); return s ? (x, y) => { const v = a(x, y); return v < 0 ? s * (-v) ** k : v ** k; } : (x, y) => a(x, y) ** k;
    }
    default: { const a = compile(e.a), b = compile(e.b); return e.t === '+' ? (x, y) => a(x, y) + b(x, y) : e.t === '-' ? (x, y) => a(x, y) - b(x, y) : e.t === '*' ? (x, y) => a(x, y) * b(x, y) : (x, y) => a(x, y) / b(x, y); }
  }
}

// 읽은 식을 다시 적는다. tex 면 LaTeX, 아니면 자판으로 칠 수 있는 글. 두 글 모두 다시 읽으면 같은 식이 된다
function write(e, tex) {
  const LEVEL = { '+': 1, '-': 1, neg: 1, '*': 2, '/': tex ? 4 : 2, '^': 4, fn: 3 };
  const wrap = (s) => (tex ? '\\left(' + s + '\\right)' : '(' + s + ')'), at = (k, min) => (LEVEL[k.t] || 5) < min ? wrap(p(k)) : p(k);
  const simple = (k) => ['num', 'const', 'var'].includes(k.t) || (tex && (k.t === '/' || (k.t === '*' && !k.dot && simple(k.a) && simple(k.b) && k.b.t !== 'num') || (k.t === '^' && k.a.t === 'var')));
  const tail = (k) => k.t === 'fn' || (k.t === '^' && k.a.t === 'fn') || (k.t === '*' && tail(k.b)), digits = (v) => (/e/.test(String(v)) ? v.toFixed(20).replace(/0+$/, '').replace(/\.$/, '') : String(v));
  const call = (k, up = '') => {
    const inv = { asin: 'sin', acos: 'cos', atan: 'tan' }[k.n]; if (k.n === 'floor') return tex ? '\\lfloor ' + p(k.a) + '\\rfloor ' : 'floor(' + p(k.a) + ')';
    const name = !tex ? k.n : inv ? '\\' + inv + '^{-1}' : ['ceil', 'sgn'].includes(k.n) ? '\\operatorname{' + k.n + '}' : '\\' + k.n;
    return name + (k.base ? '_{' + p(k.base) + '}' : '') + up + (tex && simple(k.a) ? ' ' + p(k.a) : wrap(p(k.a)));
  };
  function p(k) {
    switch (k.t) {
      case 'num': return digits(k.v);
      case 'const': return k.n === 'π' && tex ? '\\pi ' : k.n;
      case 'var': return k.n;
      case 'neg': return '-' + at(k.a, 2);
      case 'abs': return tex ? '\\left|' + p(k.a) + '\\right|' : 'abs(' + p(k.a) + ')';
      case 'fn': return call(k);
      case 'root': return k.n.v === 2 ? (tex ? '\\sqrt{' + p(k.a) + '}' : 'sqrt(' + p(k.a) + ')') : tex ? '\\sqrt[' + p(k.n) + ']{' + p(k.a) + '}' : 'sqrt[' + p(k.n) + '](' + p(k.a) + ')';
      case '+': case '-': return at(k.a, 1) + (tex ? k.t : ' ' + k.t + ' ') + at(k.b, 2);
      case '^': {
        const up = tex ? '^{' + p(k.b) + '}' : '^' + (k.b.t === 'num' || k.b.t === 'var' || k.b.t === 'const' ? p(k.b) : '(' + p(k.b) + ')');
        if (k.a.t === 'fn' && !/^(a(sin|cos|tan)|floor)$/.test(k.a.n) && !(k.b.t === 'neg')) return tex ? call(k.a, up) : call(k.a) + up;
        return at(k.a, 5) + up;
      }
      case '/': return tex ? '\\frac{' + p(k.a) + '}{' + p(k.b) + '}' : at(k.a, 2) + '/' + at(k.b, 3);
      case '*': {
        const a = tex && tail(k.a) && !tail(k.b) ? wrap(p(k.a)) : at(k.a, 2), b = k.b.t === '*' || k.b.t === '/' && !tex ? wrap(p(k.b)) : at(k.b, 2);
        const tight = !k.dot && !/^\d/.test(b) && !(tex && /\d$/.test(a) && /^\\frac/.test(b)) && !(!tex && /[a-zA-Zπ]$/.test(a) && /^[a-zA-Z]{2}/.test(b));
        return a + (tight ? '' : tex ? '\\cdot ' : '*') + b;
      }
    }
  }
  return p(e);
}

// 식 한 줄 → { kind, f, tex, text, trig }. kind: 'y' 는 y=f(x), 'x' 는 x=f(y), 'xy' 는 f(x,y)=0
export function formula(src) {
  if (!String(src).trim() || src.length > MAX) fail(src.length > MAX ? tr('식이 너무 길어요.') : BAD);
  let t = tokens(src), name = 'y', eq = t.findIndex((x) => x.k === '=');
  const header = (a) => a.length === 4 && a[0].k === 'id' && !/^[xyeπ]$/.test(a[0].v) && a[1].k === '(' && a[2].v === 'x' && a[3].k === ')';
  if (eq === 1 && t[0].v === 'y' && header(t.slice(2, 6)) && t[6] && t[6].k === '=') { t = t.slice(2); eq = 4; }   // y = f(x) = …
  if (eq === 4 && header(t.slice(0, 4))) { name = t[0].v + '(x)'; t = [{ k: 'id', v: 'y' }, ...t.slice(4)]; eq = 1; }
  let l = eq < 0 ? { t: 'var', n: 'y' } : parse(t.slice(0, eq)), r = parse(t.slice(eq + 1));   // = 이 둘 이상이면 여기서 읽지 못한다
  if (eq < 0 && has(r, 'y')) fail(tr('= 이 있어야 그릴 수 있어요.'));
  const alone = (e, n) => e.t === 'var' && e.n === n, out = { tex: '', text: '' };
  for (const tex of [true, false]) out[tex ? 'tex' : 'text'] = (alone(l, 'y') ? name : write(l, tex)) + (tex ? '=' : ' = ') + write(r, tex);
  if (name !== 'y' && has(r, 'y')) fail();
  if (alone(r, 'y') && !has(l, 'y')) [l, r] = [r, l]; else if (alone(r, 'x') && !has(l, 'x')) [l, r] = [r, l];
  const trig = uses(r, (k) => k.t === 'fn' && TRIG.test(k.n) && has(k.a, 'x')) && !uses(r, (k) => k.t === 'const' && k.n === 'π');
  if (alone(l, 'y') && !has(r, 'y')) return { ...out, kind: 'y', f: compile(r), trig };
  if (alone(l, 'x') && !has(r, 'x')) { const f = compile(r); return { ...out, kind: 'x', f: (y) => f(0, y) }; }
  if (![l, r].some((e) => has(e, 'x') || has(e, 'y'))) fail(tr('x나 y가 있어야 그릴 수 있어요.'));
  return { ...out, kind: 'xy', f: compile({ t: '-', a: l, b: r }) };
}
export const MANY = 5;
// 그래프 하나의 글 → 식들. 못 읽는 줄이 있으면 던진다
export function formulas(src) {
  const all = lines(src); if (!all.length) fail();
  if (all.length > MANY) fail(tr('그래프 하나에 식은 {0}개까지 그릴 수 있어요.', MANY));
  return all.map((s) => { try { return formula(s); } catch (e) { if (e.code !== 'formula') throw e; return fail((all.length > 1 ? s.slice(0, 40) + ': ' : '') + e.message); } });
}
export const texOf = (cs) => (cs.length > 1 ? '\\begin{gathered}' + cs.map((c) => c.tex).join('\\\\') + '\\end{gathered}' : cs[0].tex);
