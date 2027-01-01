// 데이터베이스의 자료와 계산. 화면과 상관없는 일만 한다(읽기, 정렬, 거르기, 표와 주고받기).
// 문서에는 database 안에 열(dbField), 보기(dbView), 줄(dbRow)이 섞여 있고 줄 안에 칸(dbCell)이 있다. 칸마다 따로 저장되어서 둘이 같은 줄의 다른 칸을 고쳐도 둘 다 남는다.
// 값은 모두 글자다. 날짜 2026-12-27 또는 2026-12-27/2026-12-29, 체크 1, 여러 개 선택은 줄바꿈으로 나눈 이름들. 읽을 수 없는 값도 버리지 않고 그대로 보여 준다.
import { tr } from './i18n.js';
export const TYPES = [['text', tr('글')], ['number', tr('숫자')], ['select', tr('선택')], ['multi', tr('여러 개 선택')], ['date', tr('날짜')], ['check', tr('체크박스')], ['url', tr('링크')]];
export const KINDS = [['table', tr('표')], ['board', tr('보드')], ['calendar', tr('달력')]];
export const COLORS = 8;
const TYPE = new Set(TYPES.map(([t]) => t)), KIND = new Set(KINDS.map(([k]) => k));

export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('');
const str = (v) => (v == null ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const list = (s) => { try { const v = JSON.parse(str(s) || '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []; } catch (e) { return []; } };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const kidsOf = (n) => (Array.isArray(n.content) ? n.content : n.content && n.content.content) || [];   // 화면의 노드와 JSON 을 똑같이 읽는다
const typeOf = (n) => (typeof n.type === 'string' ? n.type : n.type.name);

const seen = new WeakMap();
const once = (n, make) => { let v = seen.get(n); if (!v) seen.set(n, v = make(n.attrs || {}, n)); return v; };
const field = (a) => ({ id: str(a.id), at: num(a.at), name: str(a.name), type: TYPE.has(a.type) ? a.type : 'text', w: Math.min(800, Math.max(0, num(a.w))), options: list(a.options).filter((o) => str(o.n)).map((o) => ({ n: str(o.n), c: Math.abs(Math.trunc(num(o.c))) % COLORS })) });
const view = (a) => ({ id: str(a.id), at: num(a.at), name: str(a.name), kind: KIND.has(a.kind) ? a.kind : 'table', group: str(a.group), date: str(a.date), any: a.any === '1', sort: list(a.sort).map((s) => ({ f: str(s.f), d: s.d === 'desc' ? 'desc' : 'asc' })), filters: list(a.filters).map((x) => ({ f: str(x.f), op: str(x.op), v: str(x.v) })), hide: list(a.hide).map((x) => str(x.f)) });
const row = (a, n) => { const cells = {}; for (const c of kidsOf(n)) if (typeOf(c) === 'dbCell') cells[str(c.attrs.f)] = str(c.attrs.v); return { id: str(a.id), at: num(a.at), cells, node: n }; };

export function read(node) {
  const out = { id: str((node.attrs || {}).id), title: str((node.attrs || {}).title), fields: [], views: [], rows: [] };
  for (const n of kidsOf(node)) { const t = typeOf(n); if (t === 'dbField') out.fields.push(once(n, field)); else if (t === 'dbView') out.views.push(once(n, view)); else if (t === 'dbRow') out.rows.push(once(n, row)); }
  for (const k of ['fields', 'views', 'rows']) out[k].sort((a, b) => a.at - b.at);   // 자리가 같으면 문서 차례대로
  return out;
}
export const cell = (r, f) => r.cells[f.id] || '';
export const nextAt = (items) => (items.length ? items.at(-1).at + 1 : 1);
// items 의 k 번째 앞에 넣을 자리. 너무 촘촘해졌으면 null(모두 다시 매겨야 한다)
export function slot(items, k) {
  if (k <= 0) return items.length ? items[0].at - 1 : 1;
  if (k >= items.length) return nextAt(items);
  const a = items[k - 1].at, b = items[k].at, m = (a + b) / 2; return b - a > 1e-6 && m > a && m < b ? m : null;
}

// ---------- 값 ----------
export const many = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
export function toNum(v) { const s = v.replace(/,/g, '').trim(); return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : null; }
export const checked = (v) => /^(1|true|x|o|v|✓|✔|☑|예)$/i.test(v.trim());
export const dayOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const asDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = asDate(s); d.setDate(d.getDate() + n); return dayOf(d); };
export const daysBetween = (a, b) => Math.round((asDate(b) - asDate(a)) / 86400000);
const oneDay = (s) => { const m = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*[.일]?$/.exec(s.trim()); if (!m) return null; const v = m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'); return dayOf(asDate(v)) === v ? v : null; };
// → { from, to } (하루면 to 가 from 과 같다). 날짜가 아니면 null
export function toDates(v) {
  const p = v.replace(/^(\d{4}-\d\d-\d\d)\//, '$1~').split(/\s*[~∼]\s*/), from = oneDay(p[0]); if (!from || p.length > 2) return null;
  const to = p.length > 1 ? oneDay(p[1]) : from; return !to ? null : to < from ? { from: to, to: from } : { from, to };
}
export const fromDates = (from, to) => (to && to !== from ? (to < from ? to + '/' + from : from + '/' + to) : from);
export const linkOf = (v) => { const s = v.trim(); if (!s || /\s/.test(s)) return null; const u = /^(https?:\/\/|mailto:)/i.test(s) ? s : /^[^/:@]+\.[^/:@.]{2,}([/:?#]|$)/.test(s) ? 'https://' + s : null; try { return u && new URL(u).href; } catch (e) { return null; } };
// 내보내기, AI, 복사에 쓰는 글
export function show(f, v) {
  if (f.type === 'multi') return many(v).join(', ');
  if (f.type === 'check') return checked(v) ? '✓' : '';
  if (f.type === 'date') { const d = toDates(v); return d ? d.from + (d.to !== d.from ? ' ~ ' + d.to : '') : v; }
  return v;
}
// 글 → 그 종류의 값. 읽을 수 없으면 그대로 둔다
export function parse(type, text) {
  const v = text.trim(); if (!v) return '';
  if (type === 'multi') return [...new Set(v.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))].join('\n');
  if (type === 'select') return v.replace(/\s+/g, ' ');
  if (type === 'check') return checked(v) ? '1' : /^(0|false|\[ ?\]|☐|아니요?)$/i.test(v) ? '' : /^\[x\]$/i.test(v) ? '1' : v;
  if (type === 'date') { const d = toDates(v); return d ? fromDates(d.from, d.to) : v; }
  if (type === 'number') { const n = toNum(v); return n === null ? v : String(n); }
  return type === 'text' ? text : v;
}
// 목록에 없는데 칸에서 쓰는 이름도 고를 수 있게(둘이 한꺼번에 만들면 목록 하나가 빠질 수 있다)
export function optionsOf(f, rows) {
  const out = [...f.options], names = new Set(out.map((o) => o.n));
  for (const r of rows) for (const n of f.type === 'multi' ? many(cell(r, f)) : [cell(r, f)]) if (n && !names.has(n)) { names.add(n); out.push({ n, c: out.length % COLORS }); }
  return out;
}

// ---------- 정렬과 거르기 ----------
export const OPS = {
  text: [['has', tr('포함')], ['no', tr('포함하지 않음')], ['is', tr('같음')], ['not', tr('같지 않음')], ['empty', tr('비어 있음')], ['full', tr('비어 있지 않음')]],
  number: [['eq', '='], ['ne', '≠'], ['gt', '>'], ['lt', '<'], ['ge', '≥'], ['le', '≤'], ['empty', tr('비어 있음')], ['full', tr('비어 있지 않음')]],
  select: [['is', tr('같음')], ['not', tr('같지 않음')], ['empty', tr('비어 있음')], ['full', tr('비어 있지 않음')]],
  multi: [['has', tr('포함')], ['no', tr('포함하지 않음')], ['empty', tr('비어 있음')], ['full', tr('비어 있지 않음')]],
  date: [['on', tr('그날')], ['before', tr('전')], ['after', tr('후')], ['today', tr('오늘')], ['week', tr('이번 주')], ['month', tr('이번 달')], ['past', tr('지난 날짜')], ['empty', tr('비어 있음')], ['full', tr('비어 있지 않음')]],
  check: [['yes', tr('체크함')], ['nope', tr('체크 안 함')]]
};
OPS.url = OPS.text;
export const needsValue = (op) => /^(has|no|is|not|eq|ne|gt|lt|ge|le|on|before|after)$/.test(op);
const low = (s) => s.normalize('NFC').toLowerCase();
function passes(f, { op, v }, value, today) {
  if (op === 'empty') return !value.trim(); if (op === 'full') return !!value.trim();
  if (f.type === 'check') return checked(value) === (op === 'yes');
  if (f.type === 'number') { const a = toNum(value), b = toNum(v); if (a === null || b === null) return op === 'ne'; return { eq: a === b, ne: a !== b, gt: a > b, lt: a < b, ge: a >= b, le: a <= b }[op]; }
  if (f.type === 'date') {
    const d = toDates(value); if (!d) return false;
    const inside = (a, b) => d.from <= b && d.to >= a;
    if (op === 'today') return inside(today, today); if (op === 'past') return d.to < today;
    if (op === 'week') { const a = addDays(today, -asDate(today).getDay()); return inside(a, addDays(a, 6)); }
    if (op === 'month') return inside(today.slice(0, 8) + '01', today.slice(0, 8) + '31');
    return { on: inside(v, v), before: d.from < v, after: d.to > v }[op];
  }
  if (f.type === 'multi') return many(value).includes(v) === (op === 'has');
  if (f.type === 'select') return (value === v) === (op === 'is');
  return { has: low(value).includes(low(v)), no: !low(value).includes(low(v)), is: low(value.trim()) === low(v.trim()), not: low(value.trim()) !== low(v.trim()) }[op];
}
// 열이 없어졌거나 아직 값을 안 적은 조건은 세지 않는다
export const active = (db, vw) => vw.filters.map((x) => ({ x, f: db.fields.find((f) => f.id === x.f) })).filter(({ x, f }) => f && OPS[f.type].some(([op]) => op === x.op) && (!needsValue(x.op) || x.v.trim()));
const collate = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
function keyOf(f, v, order) {
  if (f.type === 'check') return checked(v) ? 1 : 0;
  if (!v.trim()) return null;
  if (f.type === 'number') return toNum(v) ?? v;
  if (f.type === 'date') { const d = toDates(v); return d ? d.from + d.to : v; }
  if (f.type === 'select' || f.type === 'multi') return order.get(f.type === 'multi' ? many(v)[0] : v) ?? 1e9;
  return v;
}
// 보기에 나올 줄을 차례대로. 빈 칸은 어느 쪽으로 정렬해도 끝에 온다. keep: 거르기에 안 맞아도 잠시 남길 줄(방금 만든 줄)
export function arrange(db, vw, { today = dayOf(new Date()), keep } = {}) {
  const on = active(db, vw), test = (r) => (vw.any ? on.some(({ x, f }) => passes(f, x, cell(r, f), today)) : on.every(({ x, f }) => passes(f, x, cell(r, f), today)));
  const rows = on.length ? db.rows.filter((r) => (keep && keep.has(r.id)) || test(r)) : [...db.rows];
  const sorts = vw.sort.map((s) => ({ s, f: db.fields.find((f) => f.id === s.f) })).filter(({ f }) => f).map(({ s, f }) => { const order = new Map(optionsOf(f, db.rows).map((o, i) => [o.n, i])); return { sign: s.d === 'desc' ? -1 : 1, keys: new Map(rows.map((r) => [r, keyOf(f, cell(r, f), order)])) }; });
  if (!sorts.length) return rows;
  return rows.sort((a, b) => {
    for (const { sign, keys } of sorts) {
      const x = keys.get(a), y = keys.get(b); if (x === y) continue; if (x === null) return 1; if (y === null) return -1;
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : typeof x === typeof y ? collate.compare(x, y) : typeof x === 'number' ? -1 : 1; if (c) return c * sign;
    }
    return a.at - b.at;
  });
}
// 거르는 중에 만든 줄이 바로 사라지지 않게 조건에 맞는 값을 미리 채운다
export function prefill(db, vw, today = dayOf(new Date())) {
  const out = {}; if (vw.any) return out;
  for (const { x, f } of active(db, vw)) { const v = { is: x.v, on: x.v, eq: x.v, today, week: today, month: today, yes: '1' }[x.op] ?? (f.type === 'multi' && x.op === 'has' ? x.v : null); if (v !== null) out[f.id] = v; }
  return out;
}

// ---------- 만들기 ----------
const node = (type, attrs, content) => ({ type, attrs, ...(content && content.length && { content }) });
export const cellNode = (f, v) => node('dbCell', { f, v });
export const rowNode = (id, at, cells) => node('dbRow', { id, at }, Object.entries(cells).filter(([, v]) => v).map(([f, v]) => cellNode(f, v)));
export const fieldAttrs = (f) => ({ id: f.id, at: f.at, name: f.name, type: f.type, w: f.w || 0, options: JSON.stringify(f.options || []) });
export const viewAttrs = (v) => ({ id: v.id, at: v.at, name: v.name, kind: v.kind, group: v.group || '', date: v.date || '', any: v.any ? '1' : '', sort: JSON.stringify(v.sort || []), filters: JSON.stringify(v.filters || []), hide: JSON.stringify((v.hide || []).map((f) => ({ f }))) });
export function build({ id = uid(), title = '', fields, views, rows }) {
  return node('database', { id, title }, [...fields.map((f, i) => node('dbField', fieldAttrs({ at: i + 1, ...f }))), ...views.map((v, i) => node('dbView', viewAttrs({ at: i + 1, ...v }))), ...rows.map((r, i) => rowNode(r.id || uid(), r.at ?? i + 1, r.cells))]);
}
// 붙여 넣은 자료를 믿지 않고 아는 것만 골라 다시 만든다. 번호는 새로 받아 원래 것과 섞이지 않는다
export function renew(json) { return build({ ...read(json), id: uid() }); }
const viewsFor = (fields) => { const s = fields.find((f) => f.type === 'select'), d = fields.find((f) => f.type === 'date'); return [{ id: uid(), name: tr('표'), kind: 'table' }, ...(s ? [{ id: uid(), name: tr('보드'), kind: 'board', group: s.id }] : []), ...(d ? [{ id: uid(), name: tr('달력'), kind: 'calendar', date: d.id }] : [])]; };
export const STATUS = () => [{ n: tr('할 일'), c: 0 }, { n: tr('하는 중'), c: 1 }, { n: tr('끝'), c: 2 }];
export function starter() {
  const fields = [{ id: uid(), name: tr('이름'), type: 'text' }, { id: uid(), name: tr('상태'), type: 'select', options: STATUS() }, { id: uid(), name: tr('날짜'), type: 'date' }];
  return build({ fields, views: viewsFor(fields), rows: [{ cells: {} }, { cells: {} }, { cells: {} }] });
}

// ---------- 표와 주고받기 ----------
function guess(name, vals, first) {
  const got = vals.map((v) => v.trim()).filter(Boolean); if (!got.length || first) return 'text';
  if (got.every((v) => toDates(v))) return 'date'; if (got.every((v) => toNum(v) !== null)) return 'number';
  if (got.every((v) => /^(✓|✔|☑|☐|\[[ x]?\])$/i.test(v))) return 'check'; if (got.every((v) => /^https?:\/\/\S+$/.test(v))) return 'url';
  if (/태그|タグ|tag/i.test(name)) return 'multi';
  if (got.some((v) => v.length > 20 || v.includes('\n'))) return 'text';
  const kinds = new Set(got).size; return name === tr('상태') || /상태|분류|종류|우선|과목|状態|分類|種類|優先|status|category|priority/i.test(name) || (kinds < got.length && kinds <= 8) ? 'select' : 'text';
}
const gridRows = (fields, rows) => rows.map((r) => ({ cells: Object.fromEntries(fields.map((f, i) => [f.id, parse(f.type, r[i] || '')])) }));
const withOptions = (fields, rows) => fields.map((f) => (f.type === 'select' || f.type === 'multi' ? { ...f, options: optionsOf({ ...f, options: f.options || [] }, rows) } : f));
// 글자로 된 표 → 데이터베이스. was 가 있으면 고친 표로 보고, 이름이 같은 열의 종류와 보기 설정을 이어받는다. types: 이미 아는 열의 종류(가져오기)
export function fromGrid(title, head, body, was, types = []) {
  const old = was && read(was), free = old ? [...old.fields] : [], width = Math.max(1, head.length, ...body.map((r) => r.length));
  let fields = Array.from({ length: width }, (_, i) => {
    const name = (head[i] || '').replace(/\s+/g, ' ').trim() || tr('열 {0}', i + 1), k = free.findIndex((f) => f.name.replace(/\s+/g, ' ').trim() === name || (!f.name.trim() && name === tr('열 {0}', i + 1)));
    if (k >= 0) return { ...free.splice(k, 1)[0], at: i + 1 };
    return { id: uid(), at: i + 1, name, type: types[i] || guess(name, body.map((r) => r[i] || ''), !i) };
  });
  const rows = gridRows(fields, body); fields = withOptions(fields, rows);
  if (!old) return build({ title, fields, views: viewsFor(fields), rows });
  const left = [...old.rows], key = fields[0].id, loose = [];
  rows.forEach((r, i) => { const k = left.findIndex((o) => (o.cells[key] || '') === r.cells[key]); if (k >= 0) r.id = left.splice(k, 1)[0].id; else loose.push([r, i]); });
  if (rows.length === old.rows.length) for (const [r, i] of loose) if (left.includes(old.rows[i])) r.id = old.rows[i].id;   // 이름만 바뀐 줄은 그 자리의 줄이다. 본문이 따라온다
  return build({ id: old.id, title: title || old.title, fields, views: old.views.length ? old.views : viewsFor(fields), rows });
}
// 보통 표 → 글자. 합친 칸은 빈 칸으로 채운다
export function gridOf(table) {
  const rows = kidsOf(table), grid = rows.map(() => []); let head = rows.length > 0;
  const text = (n) => (typeOf(n) === 'text' ? n.text : typeOf(n) === 'hardBreak' ? '\n' : typeOf(n) === 'inlineMath' || typeOf(n) === 'blockMath' ? '$' + n.attrs.latex + '$' : kidsOf(n).map(text).join(/^(paragraph|heading|codeBlock)$/.test(typeOf(n)) ? '' : '\n'));
  rows.forEach((r, y) => {
    let x = 0; for (const c of kidsOf(r)) {
      while (grid[y][x] !== undefined) x++;
      if (!y && typeOf(c) !== 'tableHeader') head = false;
      const { rowspan = 1, colspan = 1 } = c.attrs || {}; for (let dy = 0; dy < rowspan && grid[y + dy]; dy++) for (let dx = 0; dx < colspan; dx++) grid[y + dy][x + dx] = dx || dy ? '' : text(c).trim();
    }
  });
  const full = grid.map((r) => Array.from(r, (v) => v || '')); return head ? { head: full[0], body: full.slice(1) } : { head: [], body: full };
}
export function toGrid(json) { const db = read(json); return { title: db.title, fields: db.fields, head: db.fields.map((f) => f.name), body: db.rows.map((r) => db.fields.map((f) => show(f, cell(r, f)))) }; }
const para = (t, marks) => ({ type: 'paragraph', ...(t && { content: t.split('\n').flatMap((s, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(s ? [{ type: 'text', text: s, ...(marks && { marks }) }] : [])]) }) });
// 데이터베이스 → 제목 줄과 보통 표
export function toTable(json) {
  const { title, head, body } = toGrid(json), line = (type) => (r) => ({ type: 'tableRow', content: r.map((t) => ({ type, content: [para(t)] })) });
  return [...(title ? [para(title, [{ type: 'bold' }])] : []), ...(head.length ? [{ type: 'table', content: [line('tableHeader')(head), ...body.map(line('tableCell'))] }] : [])];
}
// AI 가 읽고 쓰는 꼴. 표 위의 [데이터베이스: 이름] 줄로 보통 표와 구별한다
export function toMd(json, label = '데이터베이스') {
  const { title, head, body } = toGrid(json), line = (r) => '| ' + r.map((t) => t.replace(/\\(?=\|)/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, '<br>')).join(' | ') + ' |';
  return '[' + label + (title ? ': ' + title.replace(/[[\]\n]/g, ' ').trim() : '') + ']\n\n' + [line(head), '|' + head.map(() => ' --- |').join(''), ...body.map(line)].join('\n');
}
const MD = /^[ \t]*\[(?:데이터베이스|Database)(?::[ \t]*([^\]\n]*))?\][ \t]*\n(?:[ \t]*\n)*((?:[ \t]*\|.*(?:\n|$))+)/gm;
// 글 속의 데이터베이스를 빼내고 자리 표시(NPDATA0X)만 남긴다. found 는 fromGrid 에 줄 [이름, 열 이름, 줄]들
export function takeMd(md) {
  const found = [], cells = (l) => l.trim().replace(/\\\|/g, '\u0000').replace(/^\||\|$/g, '').split('|').map((c) => c.replace(/\u0000/g, '|').replace(/<br\s*\/?>/gi, '\n').trim());
  const text = md.replace(MD, (all, title, t) => {
    const [head, rule, ...body] = t.trim().split('\n').map(cells); if (!rule || !rule.every((c) => /^:?-+:?$/.test(c))) return all;
    return '\n\nNPDATA' + (found.push([(title || '').trim(), head, body]) - 1) + 'X\n\n';
  });
  return { text: found.length ? text.replace(/\n{3,}/g, '\n\n').trim() : md, found };
}
