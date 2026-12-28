// 언어 고르기. 고르면 쓰던 것을 저장하고 화면을 다시 연다.
import { h, icon } from './dom.js';
import { LANGS, lang, setLang } from './i18n.js';

let before = async () => {};
export const beforeLang = (fn) => { before = fn; };
export function langPick() {
  const pick = h('select', { 'aria-label': 'Language', onchange: async () => { pick.disabled = true; await Promise.race([before(), new Promise((r) => setTimeout(r, 4000))]).catch(() => {}); if (setLang(pick.value)) location.reload(); else { pick.disabled = false; pick.value = lang; } } },
    LANGS.map(([code, name]) => h('option', { value: code, lang: code, selected: code === lang }, name)));
  return h('label', { class: 'lang', title: 'Language' }, icon('globe'), pick);
}
