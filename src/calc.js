// 표 계산: 칸에 "=합계" 나 "=평균" 만 있으면 위쪽(또는 "(왼쪽)")의 숫자를 셈해 보여 준다.
// 문서에는 식만 글자로 두고 답은 화면에서만 그린다. 그래서 함께 고쳐도 답끼리 부딪히지 않고, 숫자나 줄이 바뀌면 답도 따라 바뀐다.
import { tr as say, lang } from './i18n.js';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Transform } from '@tiptap/pm/transform';
import { TableMap, addRow, isInTable, selectedRect } from '@tiptap/pm/tables';

const UP = '위', LEFT = '왼쪽', FORMULA = '=\\s*(합계|평균|sum|average|avg)\\s*(?:\\(\\s*(위|왼쪽|above|left)?\\s*\\))?', WHOLE = new RegExp('^' + FORMULA + '$', 'i'), TOLD = new RegExp('(' + FORMULA + ') → [^|\\n]*', 'gi');
const half = (s) => s.normalize('NFC').replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u00a0|\u3000/g, ' ').trim();
const leaf = (n) => (n.type.name === 'inlineMath' ? String(n.attrs.latex || '').replace(/\{,\}/g, ',').replace(/\\([%$])/g, '$1') : n.type.name === 'hardBreak' ? '\n' : '\ufffc');
const textOf = (cell) => half(cell.textBetween(0, cell.content.size, '\n', leaf));

export function parseFormula(text) {
  const m = WHOLE.exec(half(text));
  return m && { name: /^(합계|sum)$/i.test(m[1]) ? '합계' : '평균', dir: /^(왼쪽|left)$/i.test(m[2] || '') ? LEFT : UP };
}
const formulaOf = (cell) => (cell.childCount === 1 && cell.firstChild.isTextblock && cell.textContent.length < 40 ? parseFormula(cell.textContent) : null);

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

// 표 하나의 식을 모두 셈한다. 식은 늘 자기보다 위나 왼쪽만 보므로 돌고 돌지 않는다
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
  const result = (pos, f) => {
    if (done.has(pos)) return done.get(pos);
    const at = map.map.indexOf(pos), nums = []; let left = 0, bad = null;
    for (const c of seen(Math.floor(at / w), at % w, f.dir)) {
      if (c.f) { const r = result(c.pos, c.f); if (r.bad) bad = r; else if (r.num) nums.push(r.num); continue; }
      const text = textOf(c.cell), n = parseNumber(text);
      if (n) nums.push(f.dir === LEFT && !c.i ? { ...n, head: true } : n); else if (/^[(+\-−–$€¥£₩￦]*\d/.test(text) && (f.dir === UP || c.i)) left++;
    }
    const r = bad || reckon(f.name, nums, left); done.set(pos, r); return r;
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
  const posAt = (row, col) => map.map[row * map.width + col], cellAt = (row, col) => table.nodeAt(posAt(row, col)), blank = (c) => !textOf(c);
  const write = (row, col, text, go) => {
    const at = tableStart + posAt(row, col), p = state.schema.nodes.paragraph.create(null, state.schema.text(text));
    tr.replaceWith(at + 1, at + 1 + cellAt(row, col).content.size, p); if (go) tr.setSelection(TextSelection.create(tr.doc, at + 2 + text.length)); return true;
  };
  const code = (dir) => (lang === 'ko' ? '=' + name + (dir === LEFT ? '(왼쪽)' : '') : (name === '합계' ? '=sum' : '=average') + (dir === LEFT ? '(left)' : '')), single = posAt(top, left) === posAt(bottom - 1, right - 1), { has } = reader(table);
  if (single) {
    const cell = cellAt(top, left), f = formulaOf(cell);
    if (f) return write(top, left, code(f.dir), true);
    if (blank(cell)) {
      const over = top ? formulaOf(cellAt(top - 1, left)) : null, up = has(top, left, UP);
      if (has(top, left, LEFT) && (!up || (over && over.dir === LEFT))) return write(top, left, code(LEFT), true);
      if (up || (top && bottom === map.height)) return write(top, left, code(UP), true);
    }
  } else if (bottom - top === 1 && right < map.width && (blank(cellAt(top, right)) || formulaOf(cellAt(top, right)))) return write(top, right, code(LEFT));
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

const key = new PluginKey('calc');
export const Calc = Extension.create({
  name: 'calc',
  addProseMirrorPlugins() {
    const { editor } = this; let view = null;
    const draw = (state) => DecorationSet.create(state.doc, results(state.doc).flatMap(({ from, to, text }) => {
      const { $from, $to } = state.selection, on = editor.isEditable && $from.pos >= from && $to.pos <= to;   // 커서가 있는 칸은 식도 보여 준다
      return [Decoration.inline(from, to, { class: 'calc-src' + (on ? ' on' : '') }), Decoration.widget(to, () => { const e = document.createElement('span'); e.className = 'calc'; e.contentEditable = 'false'; e.textContent = text; return e; }, { side: 1, key: 'calc:' + text })];
    }));
    return [new Plugin({
      key,
      state: {
        init: (_, state) => draw(state),
        // 한글을 조합하는 중에 글자를 감싸면 조합이 깨지므로 끝난 뒤에 그린다
        apply: (tr, old, was, state) => (tr.getMeta(key) ? draw(state) : !tr.docChanged && !tr.selectionSet ? old : view && view.composing ? old.map(tr.mapping, tr.doc) : draw(state))
      },
      view: (v) => { view = v; return { destroy: () => { view = null; } }; },
      props: {
        decorations: (state) => key.getState(state),
        handleDOMEvents: { compositionend: () => { setTimeout(() => { if (view && !view.isDestroyed && !view.composing) view.dispatch(view.state.tr.setMeta(key, true)); }, 60); return false; } }
      }
    })];
  }
});
