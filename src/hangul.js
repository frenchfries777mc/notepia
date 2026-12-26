// 한글을 자판으로 치는 차례대로 낱자로 푼다. 그래야 "수식"을 치는 중간인 "ㅅ", "수", "수시"로도 찾는다.
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JONG = 'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const PAIR = { ㄳ: 'ㄱㅅ', ㄵ: 'ㄴㅈ', ㄶ: 'ㄴㅎ', ㄺ: 'ㄹㄱ', ㄻ: 'ㄹㅁ', ㄼ: 'ㄹㅂ', ㄽ: 'ㄹㅅ', ㄾ: 'ㄹㅌ', ㄿ: 'ㄹㅍ', ㅀ: 'ㄹㅎ', ㅄ: 'ㅂㅅ', ㅘ: 'ㅗㅏ', ㅙ: 'ㅗㅐ', ㅚ: 'ㅗㅣ', ㅝ: 'ㅜㅓ', ㅞ: 'ㅜㅔ', ㅟ: 'ㅜㅣ', ㅢ: 'ㅡㅣ' };
const split = (s) => s.replace(/[ㄱ-ㅣ]/g, (c) => PAIR[c] || c);
export const jamo = (s) => split(s.toLowerCase().normalize('NFD').replace(/[\u1100-\u1112\u1161-\u1175\u11a8-\u11c2]/g, (c) => {
  const n = c.charCodeAt(0); return n < 0x1161 ? CHO[n - 0x1100] : n < 0x11a8 ? String.fromCharCode(0x314f + n - 0x1161) : JONG[n - 0x11a8];
}));
const initials = (s) => s.normalize('NFC').replace(/[가-힣]/g, (c) => CHO[Math.floor((c.charCodeAt(0) - 0xac00) / 588)]);
// 0 이면 낱말의 처음부터 맞음, 1 이면 가운데가 맞음, -1 이면 없음. words 는 빈칸으로 나눈 낱말들
export function rank(words, query) {
  const q = jamo(query), list = words.split(' ');
  if (list.some((w) => jamo(w).startsWith(q)) || (/^[ㄱ-ㅎ]+$/.test(q) && list.some((w) => initials(w).startsWith(q)))) return 0;
  return list.some((w) => jamo(w).includes(q)) ? 1 : -1;
}
