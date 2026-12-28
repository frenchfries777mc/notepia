// 표 계산: 칸에 "=합계" 나 "=평균" 만 있으면 위쪽(또는 "(왼쪽)")의 숫자를 셈해 보여 준다.
// 칸 주소로 쓴 식("=B2*C2")도 셈한다. 글을 읽는 일은 cells.js 가 맡는다.
// 문서에는 식만 글자로 두고 답은 화면에서만 그린다. 그래서 함께 고쳐도 답끼리 부딪히지 않고, 숫자나 줄이 바뀌면 답도 따라 바뀐다.
import { tr as say, lang } from './i18n.js';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Transform } from '@tiptap/pm/transform';
import { TableMap, addColumn, addRow, isInTable, selectedRect } from '@tiptap/pm/tables';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { cellName, copied, half, moved, parseCells } from './cells.js';

const UP = '위', LEFT = '왼쪽', FORMULA = '=\\s*(합계|평균|sum|average|avg)\\s*(?:\\(\\s*(위|왼쪽|above|left)?\\s*\\))?', WHOLE = new RegExp('^' + FORMULA + '$', 'i'), TOLD = new RegExp('(' + FORMULA + ') → [^|\\n]*', 'gi');
const leaf = (n) => (n.type.name === 'inlineMath' ? String(n.attrs.latex || '').replace(/\{,\}/g, ',').replace(/\\([%$])/g, '$1') : n.type.name === 'hardBreak' ? '\n' : '\ufffc');
const textOf = (cell) => half(cell.textBetween(0, cell.content.size, '\n', leaf));

export function parseFormula(text) {
  const m = WHOLE.exec(half(text));
  return m && { name: /^(합계|sum)$/i.test(m[1]) ? '합계' : '평균', dir: /^(왼쪽|left)$/i.test(m[2] || '') ? LEFT : UP };
}
const formulaOf = (cell) => (cell.childCount === 1 && cell.firstChild.isTextblock && /^\s*[=＝]/.test(cell.textContent) && cell.textContent.length === cell.firstChild.content.size ? parseFormula(cell.textContent) || parseCells(cell.textContent) : null);

const TIMES = { 천: 3, 만: 4, 십만: 5, 백만: 6, 천만: 7, 억: 8, 조: 12 };
const NUMBER = /^([+\-−–]?)\s*([$€¥£₩￦]?)\s*([+\-−–]?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)\s*(십만|백만|천만|천|만|억|조)?\s*([\p{L}%‰°℃℉㎎-㏟/·²³]{0,10})$/u;
// 양이 아니라 순서나 이름일 수 있는 말. 모든 칸이 같을 때만 숫자로 친다("1반 | 80 | 90" 의 1 을 더하지 않게)
const LABEL = /^(년|년도|학년|학기|월|일|일차|주|주차|회|회차|차|차시|교시|반|번|번째|호|호선|동|층|등|등급|위|단계|단원|장|과|조|분기|시|st|nd|rd|th)$/i;
export function parseNumber(text) {
  const m = NUMBER.exec(half(text)); if (!m || (m[1] && m[3])) return null;
  const digits = m[4].replace(/,/g, ''), cash = m[2] === '￦' ? '₩' : m[2];
  return { v: Number(digits) * (/[^+]/.test(m[1] + m[3]) ? -1 : 1), dec: (digits.split('.')[1] || '').length, cash, ten: TIMES[m[5]] || 0, word: m[5] || '', unit: m[6] };
}
const same = (x) => x.cash + '|' + x.word + x.unit, base = (x) => (x.cash === '₩' ? '원' : x.cash) || x.unit;
const show = (x) => { const t = Math.abs(x.v).toLocaleString('ko-KR', { minimumFractionDigits: x.dec, maximumFractionDigits: x.dec }); return (x.v < 0 && /[1-9]/.test(t) ? '-' : '') + x.cash + t + x.word + x.unit; };
const round = (v, dec) => Number(Number(v.toPrecision(15)).toFixed(Math.min(dec, 20)));

// list: 숫자들(head 는 줄의 첫 칸이라 빠져도 알리지 않는다). left: 숫자로 읽지 못해 뺀 칸 수
export function reckon(name, list, left = 0) {
  let nums = list; const one = (key, xs) => new Set(xs.map(key).filter((k) => k && k !== '|')).size < 2;
  if (new Set(nums.map(same)).size > 1) { nums = nums.filter((x) => !LABEL.test(x.unit)); left += list.filter((x) => LABEL.test(x.unit) && !x.head).length; }
  const note = left ? ' ' + say('({0}칸 제외)', left) : '';
  if (!nums.length) return { text: (name === '합계' ? '0' : '–') + note, num: null };
  const plain = nums.some((x) => same(x) === '|'), as = nums.find((x) => same(x) !== '|') || nums[0];
  let { cash, word, unit } = as;
  if (!one(same, nums) || (plain && word)) {   // "3만원" 과 "5,000원" 처럼 적는 법이 다르면 원래 크기로 맞춘다
    if (!one(base, nums)) return { text: say('단위가 달라요'), num: null, bad: true };
    nums = nums.map((x) => ({ ...x, v: round(x.v * 10 ** x.ten, x.dec), dec: Math.max(0, x.dec - x.ten) }));
    cash = word = ''; unit = base(nums.find(base) || nums[0]); if (/^[$€¥£]$/.test(unit)) { cash = unit; unit = ''; }
  }
  const deep = Math.max(...nums.map((x) => x.dec)), sum = nums.reduce((a, x) => a + x.v, 0), avg = name === '평균', dec = avg ? Math.max(2, deep + 1) : deep;
  const v = round(avg ? sum / nums.length : sum, avg ? 12 : dec), num = { v, dec: avg ? (String(round(v, dec)).split('.')[1] || '').length : dec, cash, word, unit, ten: TIMES[word] || 0 };
  return { text: show(num) + note, num };
}

// ---- 칸 주소로 쓴 식의 셈. 단위는 돈이면 돈으로, 한쪽만 있으면 그쪽으로 남긴다("3,000원" × "2개" = "6,000원") ----
const plain = (v, dec = 0) => ({ v, dec, cash: '', ten: 0, word: '', unit: '' });
const stop = (text) => { throw { calc: true, text }; };
const flat = (x) => { if (!x.ten) return x; const b = base(x), cash = /^[$€¥£]$/.test(b); return { v: round(x.v * 10 ** x.ten, 12), dec: Math.max(0, x.dec - x.ten), ten: 0, word: '', cash: cash ? b : '', unit: cash ? '' : b }; };
const share = (x) => (x.unit === '%' ? plain(x.v / 100, x.dec + 2) : x), money = (x) => /^([$€¥£]|원|달러|엔|유로|위안|파운드)/.test(base(x));
// lo, hi: 소수를 적어도, 많아도 몇 자리 보여 줄지. 값은 깎지 않는다
function fit(x, v, lo, hi) {
  if (!Number.isFinite(v)) stop(say('셈할 수 없어요'));
  v = Number(v.toPrecision(15)); const d = Math.min(12, Math.max(lo, hi)), digits = (v.toFixed(d).split('.')[1] || '').replace(/0+$/, '').length;
  return { cash: x.cash, unit: x.unit, word: '', ten: 0, v, dec: Math.max(lo, digits) };
}
const cents = (x) => (x.cash && x.cash !== '₩' ? x.dec : 0), fine = (v, a, b) => Math.max(2, a.dec + 1, b.dec + 1, v ? 1 - Math.floor(Math.log10(Math.abs(v))) : 0);
function plus(a, b, sign) {
  if ((a.unit === '%') !== (b.unit === '%') && (!base(a) || !base(b))) { a = share(a); b = share(b); }
  if (same(a) !== same(b)) { if (base(a) && base(b) && base(a) !== base(b)) stop(say('단위가 달라요')); a = flat(a); b = flat(b); }
  return { ...(base(a) ? a : b), v: round(a.v + sign * b.v, 12), dec: Math.max(a.dec, b.dec) };
}
function times(a, b) {
  a = flat(share(a)); b = flat(share(b));
  const per = [[a, b], [b, a]].map(([x, y]) => { const m = /^(.*)\/(.+)$/.exec(x.unit); return m && m[2] === y.unit ? { ...x, unit: m[1] } : null; }).find(Boolean);   // 1,200원/kg × 3kg
  const as = per || (!base(b) ? a : !base(a) ? b : money(a) !== money(b) ? (money(a) ? a : b) : plain(0));
  return fit(as, a.v * b.v, cents(as), a.dec + b.dec);
}
function over(a, b) {
  a = flat(share(a)); b = flat(share(b)); if (!b.v) stop(say('0으로 나눌 수 없어요'));
  const as = !base(b) || (money(a) && !money(b)) ? a : plain(0), v = a.v / b.v; return fit(as, v, cents(as), fine(v, a, b));
}
// at: { value(주소) → 숫자, list(주소, 끝) → { nums, left }, side(이름, 방향) → reckon 의 답 }
function run(e, at) {
  const go = (x) => run(x, at);
  switch (e.t) {
    case 'num': return plain(e.v, e.dec);
    case 'ref': return at.value(e.a);
    case 'neg': { const a = go(e.a); return { ...a, v: -a.v }; }
    case '%': { const a = go(e.a); return base(a) ? stop(say('단위가 달라요')) : { ...flat(a), unit: '%' }; }
    case '+': return plus(go(e.a), go(e.b), 1);
    case '-': return plus(go(e.a), go(e.b), -1);
    case '*': return times(go(e.a), go(e.b));
    case '/': return over(go(e.a), go(e.b));
    case '^': { const a = flat(share(go(e.a))), b = flat(share(go(e.b))), v = a.v ** b.v; return fit(plain(0), v, 0, Number.isInteger(b.v) && b.v >= 0 ? a.dec * b.v : fine(v, a, b)); }
    default: { const r = whole(e, at); return r.num || (r.zero ? plain(0) : stop(say('0으로 나눌 수 없어요'))); }
  }
}
// 함수의 답. 식이 함수 하나뿐이면 "(1칸 제외)" 같은 말도 그대로 보여 준다
function whole(e, at) {
  if (e.t === 'side') return { ...at.side(e.f === 'sum' ? '합계' : '평균', e.side === 'left' ? LEFT : UP), zero: e.f === 'sum' };
  if (e.f === 'round' || e.f === 'abs') {
    const a = run(e.args[0], at); if (e.f === 'abs') return { num: { ...a, v: Math.abs(a.v) } };
    const d = e.args[1] ? Math.trunc(run(e.args[1], at).v) : 0, x = flat(a), k = Math.max(-15, Math.min(12, d)), up = Math.abs(x.v), v = k < 0 ? Math.round(up / 10 ** -k) * 10 ** -k : Number(Math.round(Number((up * 10 ** k).toPrecision(15))) + 'e-' + k);
    return { num: fit(x, x.v < 0 ? -v : v, Math.min(cents(x), Math.max(0, k)), Math.max(0, k)) };
  }
  let nums = [], left = 0; for (const x of e.args) { if (x.t !== 'ref') { nums.push(run(x, at)); continue; } const got = at.list(x.a, x.b || x.a); nums.push(...got.nums); left += got.left; }
  if (e.f === 'count') return { num: plain(nums.length) };
  if (e.f === 'sum' || e.f === 'avg') return { ...reckon(e.f === 'sum' ? '합계' : '평균', nums, left), zero: e.f === 'sum' };
  if (!nums.length) return { num: plain(0) };
  if (new Set(nums.map(same)).size > 1) { if (new Set(nums.map(base).filter(Boolean)).size > 1) stop(say('단위가 달라요')); nums = nums.map(flat); }
  const best = nums.reduce((a, b) => ((e.f === 'max' ? b.v > a.v : b.v < a.v) ? b : a)), as = nums.find(base) || best; return { num: { ...as, v: best.v, dec: best.dec } };
}
function solve(e, at) {
  try { const r = e.t === 'fn' || e.t === 'side' ? whole(e, at) : { num: run(e, at) }; return r.text ? r : { ...r, text: show(r.num) }; } catch (x) { if (!x.calc) throw x; return { text: x.text, num: null, bad: true }; }
}

// 표 하나의 식을 모두 셈한다. 셈하는 중인 칸을 다시 만나면 서로 물린 식이다
function reader(table) {
  const map = TableMap.get(table), { width: w } = map, done = new Map();
  const seen = (row, col, dir) => {   // 합친 칸은 첫 자리에서 한 번만, 제목 칸과 같은 방향의 식(소계)은 빼고
    const out = [];
    for (let i = 0; i < (dir === UP ? row : col); i++) {
      const at = dir === UP ? i * w + col : row * w + i, pos = map.map[at], cell = pos && table.nodeAt(pos);
      if (!cell || map.map.indexOf(pos) !== at || cell.type.name === 'tableHeader') continue;
      const f = formulaOf(cell); if (!f || f.dir !== dir) out.push({ pos, cell, f, i });
    }
    return out;
  };
  const loop = { text: say('순환 참조예요'), num: null, bad: true };
  const total = (row, col, f) => {
    const nums = []; let left = 0, bad = null;
    for (const c of seen(row, col, f.dir)) {
      if (c.f) { const r = result(c.pos, c.f); if (r.bad) bad = r; else if (r.num) nums.push(r.num); continue; }
      const text = textOf(c.cell), n = parseNumber(text);
      if (n) nums.push(f.dir === LEFT && !c.i ? { ...n, head: true } : n); else if (/^[(+\-−–$€¥£₩￦]*\d/.test(text) && (f.dir === UP || c.i)) left++;
    }
    return bad || reckon(f.name, nums, left);
  };
  const find = (r, c) => { const pos = r >= 0 && r < map.height && c < w ? map.map[r * w + c] : 0; return pos ? { pos, cell: table.nodeAt(pos) } : null; };
  const good = (r) => (r.bad ? stop(r.text) : r.num);
  const at = (row, col) => ({
    value(x) {
      if (x.gone) stop(say('지운 칸이 들어 있어요'));
      const hit = find(x.r, x.c), name = cellName(x.r, x.c); if (!hit) stop(say('{0} 칸이 없어요', name));
      const f = formulaOf(hit.cell), text = textOf(hit.cell); if (f) return good(result(hit.pos, f)) || plain(0);
      return /^[-–—]?$/.test(text) ? plain(0) : parseNumber(text) || stop(say('{0} 칸은 숫자가 아니에요', name));
    },
    list(a, b) {
      if (a.gone || b.gone) stop(say('지운 칸이 들어 있어요'));
      const nums = [], used = new Set(); let left = 0;
      for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) for (let c = Math.min(a.c, b.c); c <= Math.max(a.c, b.c); c++) {
        const hit = find(r, c); if (!hit) stop(say('{0} 칸이 없어요', cellName(r, c)));
        if (used.has(hit.pos)) continue; used.add(hit.pos);
        const f = formulaOf(hit.cell), text = textOf(hit.cell), n = f ? good(result(hit.pos, f)) : parseNumber(text); if (n) nums.push(n); else if (!f && /^[(+\-−–$€¥£₩￦]*\d/.test(text)) left++;
      }
      return { nums, left };
    },
    side(name, dir) { const r = total(row, col, { name, dir }); good(r); return r; }
  });
  const result = (pos, f) => {
    if (done.has(pos)) return done.get(pos);
    done.set(pos, loop); const i = map.map.indexOf(pos), row = Math.floor(i / w), col = i % w, r = f.dir ? total(row, col, f) : solve(f.e, at(row, col));
    done.set(pos, r); return r;
  };
  const has = (row, col, dir) => seen(row, col, dir).some((c) => (c.f ? result(c.pos, c.f).num : parseNumber(textOf(c.cell))));
  return { map, result, has };
}
// 문서 속 모든 식과 답. from, to 는 식 글자의 자리
export function results(doc) {
  const out = [];
  doc.descendants((n, at) => {
    if (n.type.name !== 'table') return !n.isTextblock;
    if (!/[=＝]/.test(n.textContent)) return false;
    const { map, result } = reader(n);
    for (const pos of new Set(map.map)) {
      const cell = pos && n.nodeAt(pos), f = cell && formulaOf(cell); if (!f) continue;
      const from = at + 1 + pos + 2; out.push({ from, to: from + cell.firstChild.content.size, text: result(pos, f).text });
    }
    return true;
  });
  return out.sort((a, b) => a.from - b.from);
}
// 화면 밖으로 나가는 글: 식 자리에 답을 적는다. keep 이면 AI 가 식도 알 수 있게 "=합계 → 답" 으로
export function withResults(doc, keep) {
  const tr = new Transform(doc);
  for (const r of results(doc).reverse()) { const t = doc.nodeAt(r.from); tr.replaceWith(keep ? r.to : r.from, r.to, doc.type.schema.text(keep ? ' → ' + r.text : r.text, t ? t.marks : [])); }
  return tr;
}
export const untold = (md) => md.replace(TOLD, '$1 ');

// 합계·평균 단추. 빈 칸이면 그 자리에, 글이 있는 칸이면 그 열의 맨 아래에 넣는다
export const putCalc = (name) => ({ tr, state, dispatch }) => {
  if (!isInTable(state)) return false;
  if (!dispatch) return true;
  const rect = selectedRect(state), { top, left, right, bottom, tableStart } = rect; let { map, table } = rect;
  const posAt = (row, col) => map.map[row * map.width + col], cellAt = (row, col) => table.nodeAt(posAt(row, col)), blank = (c) => /^=?$/.test(textOf(c)), side = (c) => (formulaOf(c) || {}).dir;
  const write = (row, col, text, go) => {
    const at = tableStart + posAt(row, col), p = state.schema.nodes.paragraph.create(null, state.schema.text(text));
    tr.replaceWith(at + 1, at + 1 + cellAt(row, col).content.size, p); if (go) tr.setSelection(TextSelection.create(tr.doc, at + 2 + text.length)); return true;
  };
  const code = (dir) => (lang === 'ko' ? '=' + name + (dir === LEFT ? '(왼쪽)' : '') : (name === '합계' ? '=sum' : '=average') + (dir === LEFT ? '(left)' : '')), single = posAt(top, left) === posAt(bottom - 1, right - 1), { has } = reader(table);
  if (single) {
    const cell = cellAt(top, left), f = formulaOf(cell);
    if (f && f.dir) return write(top, left, code(f.dir), true);
    if (blank(cell)) {
      const over = top ? formulaOf(cellAt(top - 1, left)) : null, up = has(top, left, UP);
      if (has(top, left, LEFT) && (!up || (over && over.dir === LEFT))) return write(top, left, code(LEFT), true);
      if (up || (top && bottom === map.height)) return write(top, left, code(UP), true);
    }
  } else if (bottom - top === 1 && right < map.width && (blank(cellAt(top, right)) || side(cellAt(top, right)))) return write(top, right, code(LEFT));
  const cols = [];
  for (let c = left; c < (single ? left + 1 : right); c++) {   // 이미 있으면 또 넣지 않는다
    let had = false; for (let r = map.height - 1; r > 0; r--) { const f = formulaOf(cellAt(r, c)); if (!f || f.dir !== UP) break; if (f.name === name) had = true; }
    if (!had) cols.push(c);
  }
  if (!cols.length) return true;
  let last = map.height - 1;
  if (!last || !cols.every((c) => map.findCell(posAt(last, c)).left === c && blank(cellAt(last, c)))) {
    addRow(tr, rect, map.height); table = tr.doc.nodeAt(tableStart - 1); map = TableMap.get(table); last++;
    for (const c of cols.reverse()) write(last, c, code(UP));
    if (left) write(last, 0, say(name));   // 새로 만든 줄에는 이름을 적어 둔다
    return true;
  }
  for (const c of cols.reverse()) write(last, c, code(UP));
  return true;
};

// 커서가 든 칸. text: 칸의 글, before: 커서 앞의 글
function here(state) {
  const { $from, $to } = state.selection; if (!$from.sameParent($to) || !$from.parent.isTextblock) return null;
  let d = $from.depth; while (d > 0 && !/^table(Cell|Header)$/.test($from.node(d).type.name)) d--;
  if (!d || $from.node(d).childCount !== 1 || $from.depth !== d + 1) return null;
  const start = $from.start(d - 2), table = $from.node(d - 2), map = TableMap.get(table), pos = $from.before(d) - start, rect = map.findCell(pos), cell = $from.node(d);
  return { start, table, map, pos, rect, cell, from: $from.start(), text: cell.textContent, before: $from.parent.textBetween(0, $from.parentOffset, '', '\ufffc') };
}
const writing = (state) => { const c = here(state); return c && /^\s*[=＝]/.test(c.before) ? c : null; };
export const inFormula = (state) => !!writing(state);
// 계산 단추: 빈 칸이면 그 자리에서, 글이 있으면 오른쪽이나 아래의 빈 칸에서 "=" 를 쓰기 시작한다. 없으면 열을 더한다
export const startFormula = () => ({ tr, state, dispatch }) => {
  if (!isInTable(state)) return false;
  if (!dispatch) return true;
  const rect = selectedRect(state), { left, top, tableStart } = rect; let { map, table } = rect;
  const go = (pos) => {
    const at = tableStart + pos, cell = table.nodeAt(pos);
    if (formulaOf(cell) || /^\s*[=＝]/.test(cell.textContent)) { tr.setSelection(TextSelection.create(tr.doc, at + 2 + cell.firstChild.content.size)); return true; }
    tr.replaceWith(at + 1, at + 1 + cell.content.size, state.schema.nodes.paragraph.create(null, state.schema.text('='))); tr.setSelection(TextSelection.create(tr.doc, at + 3)); return true;
  };
  const blank = (pos) => !textOf(table.nodeAt(pos)), first = map.map[top * map.width + left];
  if (blank(first) || formulaOf(table.nodeAt(first)) || /^\s*[=＝]/.test(table.nodeAt(first).textContent)) return go(first);
  for (let c = left + 1; c < map.width; c++) if (blank(map.map[top * map.width + c])) return go(map.map[top * map.width + c]);
  for (let r = top + 1; r < map.height; r++) if (blank(map.map[r * map.width + left])) return go(map.map[r * map.width + left]);
  addColumn(tr, rect, map.width); table = tr.doc.nodeAt(tableStart - 1); map = TableMap.get(table); return go(map.map[top * map.width + map.width - 1]);
};
// 아래로 채우기: 이어진 빈 칸에 주소를 한 줄씩 내린 식을 넣는다. 다 빈 줄이나 합계가 있는 줄 앞에서 멈춘다
export const fillDown = () => ({ tr, state, dispatch }) => {
  const c = here(state), f = c && formulaOf(c.cell); if (!f) return false;
  const { map, table, rect, start } = c, jobs = [], low = c.cell.type.name === 'tableHeader' ? c.cell.type.name : 'tableCell';
  for (let r = rect.bottom; r < map.height; r++) {
    const row = []; for (let x = 0; x < map.width; x++) row.push(map.map[r * map.width + x]);
    const pos = row[rect.left], cell = table.nodeAt(pos), cells = row.map((p) => table.nodeAt(p));
    if (map.findCell(pos).top !== r || map.findCell(pos).left !== rect.left || cell.type.name !== low || textOf(cell) || cells.every((x) => !textOf(x)) || cells.some((x) => { const g = formulaOf(x); return g && g.dir === UP; })) break;
    jobs.push([start + pos, cell, f.e ? copied(f, r - rect.top) : c.text.trim()]);
  }
  if (!jobs.length) return false;
  if (dispatch) for (const [at, cell, text] of jobs.reverse()) tr.replaceWith(at + 1, at + 1 + cell.content.size, state.schema.nodes.paragraph.create(null, state.schema.text(text)));
  return true;
};

// 줄이나 열을 넣고 지우면 식 속의 주소도 따라 바꾼다. 내가 바꾼 것만 한다(다른 사람 것과 되돌리기는 이미 바뀐 글이 온다)
function follow(trs, was, state) {
  if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta(ySyncPluginKey))) return null;
  const jobs = [], track = (pos, bias) => { let gone = false; for (const t of trs) { const r = t.mapping.mapResult(pos, bias); pos = r.pos; gone = gone || r.deletedAcross; } return gone ? null : pos; };
  was.doc.descendants((old, at) => {
    if (old.type.name !== 'table') return !old.isTextblock;
    if (!/[=＝]/.test(old.textContent)) return false;
    const to = track(at + 1, -1), now = to && state.doc.nodeAt(to - 1); if (!now || now.type.name !== 'table') return false;
    const a = TableMap.get(old), b = TableMap.get(now); if (a.width === b.width && a.height === b.height) return false;
    const line = (n, m) => { const out = n === m ? Array.from({ length: n }, (_, i) => i) : Array(n).fill(null); out.next = m; return out; }, rows = line(a.height, b.height), cols = line(a.width, b.width), alive = new Map();
    for (const pos of new Set(a.map)) {
      const p = track(at + 1 + pos + 1, 1), k = p == null ? -1 : b.map.indexOf(p - 1 - to); if (k < 0) continue;
      const r = a.findCell(pos), n = b.findCell(b.map[k]); alive.set(b.map[k], old.nodeAt(pos));
      if (a.height !== b.height) { rows[r.top] = n.top; if (r.bottom - r.top === n.bottom - n.top) for (let i = r.top; i < r.bottom; i++) rows[i] = rows[i] ?? n.top + i - r.top; }
      if (a.width !== b.width) { cols[r.left] = n.left; if (r.right - r.left === n.right - n.left) for (let i = r.left; i < r.right; i++) cols[i] = cols[i] ?? n.left + i - r.left; }
    }
    for (const [pos, before] of alive) {
      const cell = now.nodeAt(pos), f = formulaOf(cell); if (!f || !f.e || !f.refs.length || cell.textContent !== before.textContent) continue;
      const text = moved(f, rows, cols); if (text !== f.text) jobs.push([to + pos + 2, cell.firstChild, text]);
    }
    return false;
  });
  if (!jobs.length) return null;
  const tr = state.tr; for (const [from, p, text] of jobs.sort((x, y) => y[0] - x[0])) tr.replaceWith(from, from + p.content.size, state.schema.text(text, p.firstChild.marks));
  return tr;
}

const key = new PluginKey('calc');
export const Calc = Extension.create({
  name: 'calc',
  priority: 1100,   // 식을 쓰는 동안에는 글자 꾸미기(*기울임*)와 줄 바꾸기보다 먼저 받는다
  addKeyboardShortcuts() {
    // 엔터: 표 계산처럼 아래 칸으로. 맨 아래면 표 다음으로
    return { Enter: () => {
      const { state, view } = this.editor, c = writing(state); if (!c || !formulaOf(c.cell)) return false;
      const { map, rect } = c, end = c.start + c.table.content.size + 1, tr = state.tr;
      if (rect.bottom < map.height) { const pos = map.map[rect.bottom * map.width + rect.left]; tr.setSelection(TextSelection.near(tr.doc.resolve(c.start + pos + c.table.nodeAt(pos).nodeSize - 1), -1)); } else {
        if (end >= tr.doc.content.size) tr.insert(end, state.schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.near(tr.doc.resolve(end)));
      }
      view.dispatch(tr.scrollIntoView()); return true;
    } };
  },
  addProseMirrorPlugins() {
    const { editor } = this; let view = null, touch = null;
    // 식을 쓰는 동안에는 칸마다 주소를, 식이 쓰는 칸에는 표시를 보여 준다
    const names = (state) => {
      const c = editor.isEditable && writing(state); if (!c) return [];
      const f = parseCells(c.text), used = new Set(), { map, table } = c;
      for (const { a, b } of f ? f.refs : []) if (!a.gone && !(b && b.gone)) { const z = b || a; for (let r = Math.min(a.r, z.r); r <= Math.min(map.height - 1, Math.max(a.r, z.r)); r++) for (let k = Math.min(a.c, z.c); k <= Math.min(map.width - 1, Math.max(a.c, z.c)); k++) used.add(map.map[r * map.width + k]); }
      return [...new Set(map.map)].map((pos) => { const r = map.findCell(pos); return Decoration.node(c.start + pos, c.start + pos + table.nodeAt(pos).nodeSize, { 'data-cell': cellName(r.top, r.left), ...(used.has(pos) && { class: 'calc-used' }) }); });
    };
    const draw = (state) => DecorationSet.create(state.doc, [...names(state), ...results(state.doc).flatMap(({ from, to, text }) => {
      const { $from, $to } = state.selection, on = editor.isEditable && $from.pos >= from && $to.pos <= to;   // 커서가 있는 칸은 식도 보여 준다
      return [Decoration.inline(from, to, { class: 'calc-src' + (on ? ' on' : '') }), Decoration.widget(to, () => { const e = document.createElement('span'); e.className = 'calc'; e.contentEditable = 'false'; e.textContent = text; return e; }, { side: 1, key: 'calc:' + text })];
    })]);
    // 식에 주소가 올 차례(=, +, ( 뒤)에 다른 칸을 누르면 그 칸의 주소가 들어간다
    const pick = (v, e) => {
      const c = editor.isEditable && !v.composing && v.state.selection.empty && writing(v.state), td = c && e.target.closest && e.target.closest('td, th');
      if (!td || !v.dom.contains(td) || !/[=＝+\-−–*×·/÷^(,;:]\s*$/.test(c.before)) return false;
      const $p = v.state.doc.resolve(v.posAtDOM(td, 0)); let d = $p.depth; while (d > 0 && !/^table(Cell|Header)$/.test($p.node(d).type.name)) d--;
      if (!d || $p.start(d - 2) !== c.start || $p.before(d) - c.start === c.pos) return false;
      const r = c.map.findCell($p.before(d) - c.start); e.preventDefault(); v.dispatch(v.state.tr.insertText(cellName(r.top, r.left))); v.focus(); return true;
    };
    return [new Plugin({
      key,
      state: {
        init: (_, state) => draw(state),
        // 한글을 조합하는 중에 글자를 감싸면 조합이 깨지므로 끝난 뒤에 그린다
        apply: (tr, old, was, state) => (tr.getMeta(key) ? draw(state) : !tr.docChanged && !tr.selectionSet ? old : view && view.composing ? old.map(tr.mapping, tr.doc) : draw(state))
      },
      appendTransaction: follow,
      view: (v) => {
        view = v;   // 손가락을 뗄 때 막아야 커서가 그 칸으로 옮겨 가지 않는다. 편집기의 기본 이벤트로는 막을 수 없어 따로 단다
        const lift = (e) => { const t = e.changedTouches[0], still = touch && Math.hypot(t.clientX - touch[0], t.clientY - touch[1]) < 10; touch = null; if (still) pick(v, e); };
        v.dom.addEventListener('touchend', lift, { passive: false, capture: true }); return { destroy: () => { view = null; v.dom.removeEventListener('touchend', lift, true); } };
      },
      props: {
        decorations: (state) => key.getState(state),
        handleTextInput(v, from, to, text) { if (!writing(v.state)) return false; v.dispatch(v.state.tr.insertText(text, from, to).scrollIntoView()); return true; },
        handlePaste(v, e) {
          const c = here(v.state), d = e.clipboardData, text = d && !d.getData('text/html') ? d.getData('text/plain').trim() : '';
          if (!c || /\n/.test(text) || !(inFormula(v.state) ? text : !c.text && parseCells(text))) return false;
          v.dispatch(v.state.tr.insertText(text).scrollIntoView()); return true;
        },
        handleDOMEvents: {
          mousedown: (v, e) => !e.button && !e.shiftKey && !e.metaKey && !e.ctrlKey && pick(v, e),
          touchstart: (_, e) => { const t = e.touches[0]; touch = e.touches.length === 1 ? [t.clientX, t.clientY] : null; return false; },
          compositionend: () => { setTimeout(() => { if (view && !view.isDestroyed && !view.composing) view.dispatch(view.state.tr.setMeta(key, true)); }, 60); return false; }
        }
      }
    })];
  }
});
