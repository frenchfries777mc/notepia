// 가져온 표(노션의 CSV 와 HTML 표) → 데이터베이스. 날짜와 체크박스는 적힌 꼴이 언어마다 달라서 여기서 맞춘다.
import { tr, LANGS, localeOf } from './i18n.js';
import { fromGrid } from './dbdata.js';

let names = null;   // 달 이름 → 몇 월. 노션이 쓰는 모든 언어
function months() {
  if (names) return names; names = new Map([['sept', 9]]);
  for (const code of [...LANGS.map(([c]) => c), 'en-GB', 'da', 'nb', 'fi', 'tr']) for (const month of ['long', 'short']) for (const day of [undefined, 'numeric']) {
    const f = new Intl.DateTimeFormat(localeOf(code), { month, day });
    for (let m = 0; m < 12; m++) { const p = f.formatToParts(new Date(2026, m, 15)).find((x) => x.type === 'month'); if (p && /\p{L}{2}/u.test(p.value)) names.set(p.value.toLowerCase().replace(/\./g, ''), m + 1); }
  }
  return names;
}
const pad = (n) => String(n).padStart(2, '0');
const make = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCMonth() === m - 1 && x.getUTCDate() === Number(d) ? y + '-' + pad(m) + '-' + pad(d) : null; };
const NUMERIC = /^(\d{1,2})([/.-])\s?(\d{1,2})\2\s?(\d{4})\.?$/;
// 날짜 하나 → { day, time }. order: 12/11/2026 처럼 어느 쪽이 달인지 모를 때 쓴다('md' 또는 'dm', 모르면 읽지 않는다)
function oneDate(text, order) {
  let s = text.replace(/^\s*@/, '').replace(/\s*\((?:GMT|UTC|[A-Z]{2,5})[^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim(), time = '';
  const t = /[ T](?:(오전|오후|午前|午後) ?)?(\d{1,2}):(\d\d)(?::\d\d)?(?: ?([ap])\.?m\.?)?$/i.exec(s);
  if (t) { const late = /^p$/i.test(t[4] || '') || /^(오후|午後)$/.test(t[1] || ''), half = late || t[4] || t[1]; time = pad(half ? (t[2] % 12) + (late ? 12 : 0) : t[2]) + ':' + t[3]; s = s.slice(0, t.index).trim(); }
  let m = /^(\d{4}) ?[-./년年] ?(\d{1,2}) ?[-./월月] ?(\d{1,2}) ?[.일日]?$/.exec(s), day = null;
  if (m) day = make(m[1], m[2], m[3]);
  else if ((m = NUMERIC.exec(s))) { const by = m[1] > 12 ? 'dm' : m[3] > 12 ? 'md' : order || (m[1] === m[3] ? 'md' : null); if (by) day = by === 'dm' ? make(m[4], m[3], m[1]) : make(m[4], m[1], m[3]); }
  else {
    const w = s.replace(/,/g, '').replace(/ de /g, ' ').toLowerCase(), a = /^(\d{1,2})\.? (\D+?)\.? (\d{4})$/.exec(w), b = /^(\D+?)\.? (\d{1,2}) (\d{4})$/.exec(w), mon = months().get((a ? a[2] : b ? b[1] : '').replace(/\./g, ''));
    if (mon) day = a ? make(a[3], mon, a[1]) : make(b[3], mon, b[2]);
  }
  return day && { day, time };
}
// "시작 → 끝" 도 읽는다. → { value(2026-12-27 또는 2026-12-27 ~ 2026-12-29), time }
export function readDate(text, order) {
  const p = text.split(/\s*(?:→|–>|->)\s*/), a = oneDate(p[0], order); if (!a || p.length > 2) return null;
  let b = null; if (p.length > 1) { b = oneDate(p[1], order) || (/^\d{1,2}:\d\d/.test(p[1]) && oneDate(a.day + ' ' + p[1])); if (!b) return null; }
  return { value: a.day + (b && b.day !== a.day ? ' ~ ' + b.day : ''), time: [a.time, b && b.time].filter(Boolean).join(' ~ ') };
}
const orderOf = (vals) => { const o = new Set(vals.flatMap((v) => v.split(/\s*→\s*/)).map((v) => NUMERIC.exec(v.replace(/ .*$/, ''))).filter(Boolean).map((m) => (m[1] > 12 ? 'dm' : m[3] > 12 ? 'md' : '')).filter(Boolean)); return o.size === 1 ? [...o][0] : null; };

// known: 이미 아는 열의 종류(HTML 표). 시각이 붙은 날짜는 날짜 열 옆에 시각 열을 따로 둔다(데이터베이스의 날짜에는 시각이 없다)
export function gridToDatabase(title, head, body, known = []) {
  const heads = [], types = [], cols = [];
  const add = (name, type, vals) => { heads.push(name); types.push(type); cols.push(vals); };
  for (let i = 0; i < Math.max(1, head.length, ...body.map((r) => r.length)); i++) {
    const vals = body.map((r) => (r[i] || '').trim()), got = vals.filter(Boolean), name = head[i] || '';
    if (i && got.length && got.every((v) => /^(yes|no)$/i.test(v)) || known[i] === 'check') { add(name, 'check', vals.map((v) => (/^yes$/i.test(v) ? '✓' : ''))); continue; }
    const order = orderOf(got), dates = i && got.length && (!known[i] || known[i] === 'date') ? vals.map((v) => (v ? readDate(v, order) : { value: '', time: '' })) : [null];
    if (dates.every(Boolean)) { add(name, 'date', dates.map((d) => d.value)); if (dates.some((d) => d.time)) add(tr('{0} 시각', name), 'text', dates.map((d) => d.time)); continue; }
    const parts = got.flatMap((v) => v.split(/,\s*/)), many = i && !known[i] && got.some((v) => v.includes(', ')) && parts.every((v) => v && v.length <= 25 && !/^\d+$/.test(v)) && new Set(parts).size < parts.length;
    add(name, known[i] || (many ? 'multi' : i ? '' : 'text'), vals);
  }
  return fromGrid(title, heads, body.map((_, y) => cols.map((c) => c[y])), null, types);
}
