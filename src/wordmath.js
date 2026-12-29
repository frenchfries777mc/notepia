// 워드 수식(OMML) → LaTeX. 내보낼 때 쓰는 src/export/omml.js 의 반대 방향이다.
const kids = (n, name) => [...n.children].filter((c) => !name || c.localName === name), kid = (n, name) => (n ? kids(n, name)[0] : null);
const val = (n, box, name) => { const e = kid(kid(n, box), name); return e ? [...e.attributes].find((a) => a.localName === 'val')?.value ?? '' : null; };
const on = (n, box, name) => { const v = val(n, box, name); return v !== null && !/^(0|off|false)$/.test(v); };

const FN = /^(arccos|arcsin|arctan|arg|cos|cosh|cot|coth|csc|deg|det|dim|exp|gcd|hom|inf|ker|lg|lim|liminf|limsup|ln|log|max|min|Pr|sec|sin|sinh|sup|tan|tanh)$/;
const ESC = { '\\': '\\backslash ', '{': '\\{', '}': '\\}', '#': '\\#', $: '\\$', '%': '\\%', '&': '\\&', _: '\\_', '^': '\\hat{}', '~': '\\sim ', '−': '-', '⁡': '', '∙': '\\cdot ', '\u00a0': '\\ ' };
const NARY = { '∑': '\\sum', '∏': '\\prod', '∐': '\\coprod', '∫': '\\int', '∬': '\\iint', '∭': '\\iiint', '∮': '\\oint', '⋃': '\\bigcup', '⋂': '\\bigcap', '⋁': '\\bigvee', '⋀': '\\bigwedge', '⨁': '\\bigoplus', '⨂': '\\bigotimes' };
const ACC = { '̂': '\\hat', '^': '\\hat', '̃': '\\tilde', '~': '\\tilde', '̄': '\\bar', '̅': '\\overline', '¯': '\\bar', '⃗': '\\vec', '→': '\\vec', '̇': '\\dot', '̈': '\\ddot', '⃛': '\\dddot', '̌': '\\check', '̆': '\\breve', '́': '\\acute', '̀': '\\grave' };
const SCR = { 'double-struck': '\\mathbb', script: '\\mathcal', fraktur: '\\mathfrak', monospace: '\\mathtt', 'sans-serif': '\\mathsf' };
const FENCE = { '{': '\\{', '}': '\\}', '|': '|', '‖': '\\|', '⟨': '\\langle ', '⟩': '\\rangle ', '〈': '\\langle ', '〉': '\\rangle ', '⌊': '\\lfloor ', '⌋': '\\rfloor ', '⌈': '\\lceil ', '⌉': '\\rceil ', '': '.' };

const escText = (s) => s.replace(/[\\{}#$%&_^~]/g, (c) => (c === '\\' ? '\\textbackslash ' : c === '^' || c === '~' ? '\\' + c + '{}' : '\\' + c));
function run(r) {
  const raw = kids(r, 't').map((t) => t.textContent).join(''), sty = val(r, 'rPr', 'sty'), scr = val(r, 'rPr', 'scr');
  if (!raw) return '';
  if (kid(kid(r, 'rPr'), 'nor')) return '\\text{' + escText(raw) + '}';
  const text = [...raw].map((c) => (/[\u{1d400}-\u{1d7ff}ℎ]/u.test(c) ? c.normalize('NFKC') : c)).join('');   // 기울인 글자로 적힌 𝑥
  if (SCR[scr] && /^[A-Za-z0-9]+$/.test(text)) return SCR[scr] + '{' + text + '}';
  if (sty === 'p' && FN.test(text.trim())) return '\\' + text.trim() + ' ';
  const body = text.split(/([\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+(?:\s+[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)*)/u).map((s, i) => (i % 2 ? '\\text{' + s + '}' : [...s].map((c) => ESC[c] ?? c).join(''))).join('');
  if (/^b/.test(sty || '')) return (sty === 'b' ? '\\mathbf{' : '\\boldsymbol{') + body + '}';
  return sty === 'p' && /^[A-Za-z]{2,}$/.test(text) ? '\\mathrm{' + body + '}' : body;
}
const list = (n) => (n ? kids(n).map(node).join('') : ''), arg = (n, name) => '{' + list(kid(n, name)).trim() + '}';
const base = (n) => { const t = list(kid(n, 'e')).trim(); return [...t].length === 1 || /^\\[A-Za-z]+$/.test(t) ? t : '{' + t + '}'; };
const rows = (n, row) => kids(n, row).map((r) => kids(r, 'e').map((e) => list(e).trim()).join(' & ')).join(' \\\\ ');

function node(n) {
  switch (n.localName) {
    case 'r': return run(n);
    case 'f': { const t = val(n, 'fPr', 'type'); return t === 'lin' ? arg(n, 'num') + '/' + arg(n, 'den') : t === 'noBar' ? '\\genfrac{}{}{0pt}{}' + arg(n, 'num') + arg(n, 'den') : '\\frac' + arg(n, 'num') + arg(n, 'den'); }
    case 'sSup': return base(n) + '^' + arg(n, 'sup');
    case 'sSub': return base(n) + '_' + arg(n, 'sub');
    case 'sSubSup': return base(n) + '_' + arg(n, 'sub') + '^' + arg(n, 'sup');
    case 'sPre': return '{}_' + arg(n, 'sub') + '^' + arg(n, 'sup') + base(n);
    case 'rad': { const d = on(n, 'radPr', 'degHide') ? '' : list(kid(n, 'deg')).trim(); return '\\sqrt' + (d ? '[' + d + ']' : '') + arg(n, 'e'); }
    case 'nary': {
      const c = val(n, 'naryPr', 'chr') ?? '∫', lim = val(n, 'naryPr', 'limLoc'), low = list(kid(n, 'sub')).trim(), high = list(kid(n, 'sup')).trim();
      return (NARY[c] || c) + (lim === 'undOvr' && /[∫∬∭∮]/.test(c) ? '\\limits' : '') + (low && !on(n, 'naryPr', 'subHide') ? '_{' + low + '}' : '') + (high && !on(n, 'naryPr', 'supHide') ? '^{' + high + '}' : '') + ' ' + list(kid(n, 'e'));
    }
    case 'd': {
      const a = val(n, 'dPr', 'begChr') ?? '(', b = val(n, 'dPr', 'endChr') ?? ')', sep = val(n, 'dPr', 'sepChr') ?? '|', es = kids(n, 'e');
      const arr = es.length === 1 && kids(es[0]).length === 1 ? kids(es[0])[0] : null;
      if (arr && a === '{' && !b && arr.localName === 'eqArr') return '\\begin{cases} ' + eq(arr) + ' \\end{cases}';
      return '\\left' + (FENCE[a] ?? a) + ' ' + es.map((e) => list(e).trim()).join(' \\middle' + (FENCE[sep] ?? sep) + ' ') + ' \\right' + (FENCE[b] ?? b);
    }
    case 'm': return '\\begin{matrix} ' + rows(n, 'mr') + ' \\end{matrix}';
    case 'eqArr': return '\\begin{aligned} ' + eq(n) + ' \\end{aligned}';
    case 'func': { const f = list(kid(n, 'fName')).trim(); return (/^[A-Za-z]+$/.test(f) ? (FN.test(f) ? '\\' + f : '\\operatorname{' + f + '}') : f) + ' ' + list(kid(n, 'e')); }
    case 'limLow': { const e = list(kid(n, 'e')).trim(); return /^\\(lim|max|min|sup|inf|limsup|liminf|det|gcd|Pr)$/.test(e) || FN.test(e) ? (e[0] === '\\' ? e : '\\' + e) + '_' + arg(n, 'lim') : /^\\underbrace/.test(e) ? e + '_' + arg(n, 'lim') : '\\underset' + arg(n, 'lim') + '{' + e + '}'; }
    case 'limUpp': { const e = list(kid(n, 'e')).trim(); return /^\\overbrace/.test(e) ? e + '^' + arg(n, 'lim') : '\\overset' + arg(n, 'lim') + '{' + e + '}'; }
    case 'acc': return (ACC[val(n, 'accPr', 'chr') ?? '̂'] || '\\hat') + arg(n, 'e');
    case 'bar': return (val(n, 'barPr', 'pos') === 'top' ? '\\overline' : '\\underline') + arg(n, 'e');
    case 'groupChr': { const c = val(n, 'groupChrPr', 'chr') ?? '⏟', top = val(n, 'groupChrPr', 'pos') === 'top'; return c === '⏞' || c === '⏟' ? (c === '⏞' ? '\\overbrace' : '\\underbrace') + arg(n, 'e') : (top ? '\\overset{' : '\\underset{') + c + '}' + arg(n, 'e'); }
    case 'borderBox': return '\\boxed' + arg(n, 'e');
    case 'phant': return on(n, 'phantPr', 'show') || val(n, 'phantPr', 'show') === null ? list(kid(n, 'e')) : '\\phantom' + arg(n, 'e');
    default: return /Pr$/.test(n.localName) ? '' : list(n);   // box, ins, sdt 처럼 감싸기만 하는 것
  }
}
// 줄을 맞추는 자리는 글자 "&" 로 적혀 있다
const eq = (n) => kids(n, 'e').map((e) => list(e).trim().replace(/\\&/g, '&')).join(' \\\\ ');
export const texFrom = (omath) => list(omath).replace(/\s+/g, ' ').trim();
