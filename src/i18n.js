// 화면 언어. 글은 코드에 한국어로 적고 tr('한국어') 로 감싼다. 다른 언어는 src/lang/<언어>.json 의 표에서 찾는다(lang.js 가 먼저 불러온다).
// {0}, {1} 은 끼워 넣는 값, {0|note|notes} 는 값이 1이면 앞의 말이다. 같은 한국어의 뜻이 다르면 '내보내기|사람' 처럼 뒤에 구별하는 말을 붙인다(한국어에서는 보이지 않는다).
// 새 글을 더하면 모든 언어에 번역을 넣는다. 빠지면 test/lang.mjs 가 실패한다. 언어를 더하려면 src/lang 에 파일을 넣고 아래 LANGS 와 lang.js 의 ALL 에 적는다.
export const LANGS = [['ko', '한국어'], ['en', 'English'], ['ja', '日本語'], ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['it', 'Italiano'], ['ru', 'Русский'], ['ar', 'العربية'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['sv', 'Svenska']];
const now = globalThis.NotepiaLang || { code: 'ko', text: {} };
export const lang = now.code, rtl = lang === 'ar';
const LOCALES = { ko: 'ko-KR', pt: 'pt-BR', ar: 'ar-u-nu-latn' };
export const localeOf = (code) => LOCALES[code] || code, locale = localeOf(lang);

const textOf = (key) => now.text[key] || key.replace(/\|[^|{}]*$/, '');
const HOLE = /\{(\d)(?:\|([^|}]*)\|([^}]*))?\}/g;
export const tr = (key, ...args) => { const s = textOf(key); return args.length ? s.replace(HOLE, (_, i, one, many) => (one === undefined ? String(args[i]) : Number(args[i]) === 1 ? one : many)) : s; };
// 글 사이에 화면 조각을 끼운다. 언어마다 자리가 달라도 된다
export function trNodes(key, ...args) {
  const s = textOf(key), out = []; let at = 0;
  for (const m of s.matchAll(HOLE)) { out.push(s.slice(at, m.index), args[m[1]]); at = m.index + m[0].length; }
  return [...out, s.slice(at)].filter((x) => x !== '');
}
// 사용자에게 그대로 보여 줘도 되는 오류
export const told = (message) => Object.assign(new Error(message), { told: true });
export const isTold = (e) => !!(e && e.message && (e.told || e.code));
// AI 와 주고받는 글의 표시([사진: 이름])는 늘 한국어다. 화면에 보일 때만 바꾼다
export const labels = (s) => s.replace(/\[그림: 손글씨\]/g, () => '[' + tr('손글씨') + ']').replace(/\[(사진|파일|데이터베이스)(?=[:\]])/g, (_, k) => '[' + tr(k));

export const dayMonth = (d) => d.toLocaleDateString(locale, { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
const ago = new Intl.RelativeTimeFormat(locale);
export const minutesAgo = (n) => ago.format(-n, 'minute'), hoursAgo = (n) => ago.format(-n, 'hour');
export function setLang(code) { try { localStorage.setItem('notepia.lang', code); } catch (e) { return false; } return true; }
