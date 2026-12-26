// LaTeX → 워드 수식(OMML). KaTeX 가 만든 MathML 을 옮겨서, 워드에서 그대로 고칠 수 있는 수식이 된다.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const BIG = /^[∑∏∐∫∬∭∮∯∰⋃⋂⨆⋁⋀⨁⨂⨀⨄]$/, REL = /^[=<>≤≥≠≈≡∼≃≅∝→←↔⇒⇐⇔⟹⟸⟺∈∉⊂⊆⊃⊇,;:]$/;
const FONT = '<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math" w:eastAsia="맑은 고딕"/></w:rPr>';
const val = (tag, v) => `<m:${tag} m:val="${esc(v)}"/>`;
const arg = (tag, x) => `<m:${tag}>${x}</m:${tag}>`;
const font = (v) => (/double-struck|script|fraktur|monospace|sans-serif/.exec(v) || [])[0];   // \mathbb, \mathcal …
const run = (t, plain, bold, scr) => (t ? `<m:r>${plain || bold || scr ? `<m:rPr>${scr ? val('scr', scr) : ''}${val('sty', plain ? (bold ? 'b' : 'p') : bold ? 'bi' : 'i')}</m:rPr>` : ''}${FONT}<m:t xml:space="preserve">${esc(t)}</m:t></m:r>` : '');
const inner = (n) => [...n.children].filter((c) => c.nodeName !== 'annotation');
const textOf = (n) => n.textContent.replace(/[\u2061-\u2064\u200b]/g, '');
// 한 겹짜리 상자를 벗긴다
const core = (n) => { while (n && /^(mrow|mstyle|mpadded|semantics|math)$/.test(n.nodeName) && inner(n).length === 1) n = inner(n)[0]; return n; };
const one = (n) => list([n]);
const isFence = (n) => n && n.nodeName === 'mo' && n.getAttribute('fence') === 'true' && n.getAttribute('stretchy') !== 'false';

function big(n) {   // 큰 기호와 그 위아래
  const c = core(n), under = /^(munder|mover|munderover|msub|msup|msubsup)$/.test(c.nodeName), base = under ? core(inner(c)[0]) : c;
  if (!base || base.nodeName !== 'mo' || !BIG.test(textOf(base))) return null;
  const [, a, b] = under ? inner(c) : [], low = /^(munder|msub|munderover|msubsup)$/.test(c.nodeName) ? a : null, high = /^(mover|msup)$/.test(c.nodeName) ? a : b;
  return { ch: textOf(base), low, high, limits: /^mu|^mo/.test(c.nodeName) && under };
}
function list(nodes) {
  let out = '';
  for (let i = 0; i < nodes.length; i++) {
    const g = big(nodes[i]);
    if (!g) { out += nodes[i].textContent === '\u2061' && i < nodes.length - 1 && nodes[i + 1].textContent !== '(' ? run('\u2009') : node(nodes[i]); continue; }   // sin x 의 사이
    let j = i + 1; while (j < nodes.length && !(core(nodes[j]).nodeName === 'mo' && REL.test(textOf(nodes[j])))) j++;   // 등호 앞까지가 큰 기호에 딸린 식
    out += `<m:nary><m:naryPr>${val('chr', g.ch)}${val('limLoc', g.limits ? 'undOvr' : 'subSup')}${g.low ? '' : val('subHide', '1')}${g.high ? '' : val('supHide', '1')}</m:naryPr>${arg('sub', g.low ? one(g.low) : '')}${arg('sup', g.high ? one(g.high) : '')}${arg('e', list(nodes.slice(i + 1, j)) || run('\u200b'))}</m:nary>`;
    i = j - 1;
  }
  return out;
}
function delim(open, close, body) { return `<m:d><m:dPr>${val('begChr', open)}${val('endChr', close)}</m:dPr>${arg('e', body)}</m:d>`; }
function group(n) {
  const k = inner(n);
  const a = k.length > 1 && isFence(k[0]), b = k.length > 1 && isFence(k[k.length - 1]);   // cases 는 여는 괄호만 있다
  if (a || b) return delim(a ? textOf(k[0]) : '', b ? textOf(k[k.length - 1]) : '', list(k.slice(a ? 1 : 0, b ? -1 : undefined)));
  return list(k);
}
function node(n) {
  const k = inner(n), t = textOf(n), v = n.getAttribute('mathvariant') || '', scr = font(v);
  switch (n.nodeName) {
    case 'mi': return run(t, v === 'normal' || (!v && [...t].length > 1) || /^\p{Script=Hangul}/u.test(t) || !!scr, /bold/.test(v), scr);
    case 'mn': return run(t, true, /bold/.test(v), scr);
    case 'mtext': case 'ms': return run(t.replace(/\u00a0/g, ' '), true, /bold/.test(v));
    case 'mo': return run(t, true);
    case 'mspace': return parseFloat(n.getAttribute('width')) >= 1 ? run('\u2003') : parseFloat(n.getAttribute('width')) > 0.1 ? run('\u2009') : '';
    case 'mphantom': return `<m:phant><m:phantPr>${val('show', '0')}</m:phantPr>${arg('e', list(k))}</m:phant>`;
    case 'mfrac': return `<m:f>${parseFloat(n.getAttribute('linethickness') || '1') === 0 ? `<m:fPr>${val('type', 'noBar')}</m:fPr>` : ''}${arg('num', one(k[0]))}${arg('den', one(k[1]))}</m:f>`;
    case 'msqrt': return `<m:rad><m:radPr>${val('degHide', '1')}</m:radPr><m:deg/>${arg('e', list(k))}</m:rad>`;
    case 'mroot': return `<m:rad>${arg('deg', one(k[1]))}${arg('e', one(k[0]))}</m:rad>`;
    case 'msub': return `<m:sSub>${arg('e', one(k[0]))}${arg('sub', one(k[1]))}</m:sSub>`;
    case 'msup': return `<m:sSup>${arg('e', one(k[0]))}${arg('sup', one(k[1]))}</m:sSup>`;
    case 'msubsup': return `<m:sSubSup>${arg('e', one(k[0]))}${arg('sub', one(k[1]))}${arg('sup', one(k[2]))}</m:sSubSup>`;
    case 'munder': case 'mover': {
      const up = n.nodeName === 'mover', m = core(k[1]), c = m.nodeName === 'mo' ? textOf(m) : '', e = one(k[0]);
      if (/^[‾¯ˉ_―]$/.test(c)) return `<m:bar><m:barPr>${val('pos', up ? 'top' : 'bot')}</m:barPr>${arg('e', e)}</m:bar>`;
      if (/^[⏞⏟⏜⏝]$/.test(c)) return `<m:groupChr><m:groupChrPr>${val('chr', c)}${val('pos', up ? 'top' : 'bot')}${val('vertJc', up ? 'bot' : 'top')}</m:groupChrPr>${arg('e', e)}</m:groupChr>`;
      const acc = { '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '˙': '\u0307', '¨': '\u0308', 'ˇ': '\u030c', '˘': '\u0306', '´': '\u0301', 'ˊ': '\u0301', '`': '\u0300', 'ˋ': '\u0300', '˚': '\u030a', '⃗': '\u20d7', '→': '\u20d7', '←': '\u20d6' }[c];
      if (up && acc && n.getAttribute('accent') !== 'false' && core(k[0]).nodeName !== 'mo') return `<m:acc><m:accPr>${val('chr', acc)}</m:accPr>${arg('e', e)}</m:acc>`;
      return up ? `<m:limUpp>${arg('e', e)}${arg('lim', one(k[1]))}</m:limUpp>` : `<m:limLow>${arg('e', e)}${arg('lim', one(k[1]))}</m:limLow>`;
    }
    case 'munderover': return `<m:limUpp>${arg('e', `<m:limLow>${arg('e', one(k[0]))}${arg('lim', one(k[1]))}</m:limLow>`)}${arg('lim', one(k[2]))}</m:limUpp>`;
    case 'mtable': {
      const rows = k.map((r) => inner(r)), cols = Math.max(1, ...rows.map((r) => r.length)), al = (n.getAttribute('columnalign') || '').split(/\s+/);
      const mcs = Array.from({ length: cols }, (_, i) => `<m:mc><m:mcPr>${val('count', '1')}${val('mcJc', al[i] || al[al.length - 1] || 'center')}</m:mcPr></m:mc>`).join('');
      return `<m:m><m:mPr>${val('plcHide', '1')}<m:mcs>${mcs}</m:mcs></m:mPr>${rows.map((r) => arg('mr', Array.from({ length: cols }, (_, i) => arg('e', r[i] ? list(inner(r[i])) : '')).join(''))).join('')}</m:m>`;
    }
    case 'menclose': {
      const s = n.getAttribute('notation') || '';
      if (/strike/.test(s)) return `<m:borderBox><m:borderBoxPr>${['hideTop', 'hideBot', 'hideLeft', 'hideRight'].map((x) => val(x, '1')).join('')}${/horizontal/.test(s) ? val('strikeH', '1') : ''}${/downdiagonal/.test(s) ? val('strikeTLBR', '1') : ''}${/updiagonal/.test(s) ? val('strikeBLTR', '1') : ''}</m:borderBoxPr>${arg('e', list(k))}</m:borderBox>`;
      return /box/.test(s) ? `<m:borderBox>${arg('e', list(k))}</m:borderBox>` : list(k);
    }
    case 'merror': return run(t, true);
    default: return k.length ? group(n) : run(t, true);
  }
}
export function omml(latex, block, katex) {
  const box = document.createElement('div'); let x;
  try {
    katex.render(latex, box, { output: 'mathml', throwOnError: true, displayMode: block, maxSize: 20, maxExpand: 200 });
    x = one(core(box.querySelector('math')));
  } catch (e) { x = run(latex, true); }   // 읽을 수 없는 수식은 쓴 그대로 남긴다
  return block ? `<m:oMathPara><m:oMath>${x}</m:oMath></m:oMathPara>` : `<m:oMath>${x}</m:oMath>`;
}
