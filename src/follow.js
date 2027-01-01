// 발표: 들은 말이 글의 어디인지 찾는다. 화면도 마이크도 모르는 계산만 있어서 test/follow.mjs 가 그대로 시험한다.
// 음성 인식은 조금씩 틀리고("토마토는" → "도마토는"), 숫자와 영어를 다르게 적고("2026년" → "이천이십육 년"), 읽는 사람은 애드리브를 하거나 건너뛴다.
// 그래서 글자가 꼭 같은지 보지 않고, 들은 말과 가장 비슷한 구간을 찾는다(Smith-Waterman). 지금 읽는 자리에서 멀수록 더 길게 맞아야 믿는다.
const TAIL = 80, BACK = 200, AHEAD = 600, NEAR = 15, FAR_MIN = 6, NEAR_MIN = 3, HERE_MIN = 2, FILL = 4;
const HANGUL = /\p{Script=Hangul}/u, WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u, KEEP = /[\p{L}\p{N}]/u;

// 글자 하나 → { c, w: 무게(소리글자는 반), k: 종류 } 들. 띄어쓰기와 문장 부호는 버린다
function norm(ch) {
  const out = []; let s = ch.normalize('NFKC').toLowerCase();
  if (!HANGUL.test(s) && !WIDE.test(s)) s = s.normalize('NFD').replace(/\p{M}/gu, '');   // é 와 e 를 같게
  for (const c of s) if (KEEP.test(c)) { const k = /\p{N}/u.test(c) ? 'n' : HANGUL.test(c) ? 'h' : WIDE.test(c) ? 'w' : 'a'; out.push({ c, k, w: k === 'a' ? 0.5 : 1, n: c.charCodeAt(0) - 0xac00 }); }
  return out;
}
export const heard = (text) => [...String(text)].flatMap(norm);
const weigh = (list) => list.reduce((a, x) => a + x.w, 0);

// 두 글자가 얼마나 같은가. 한글은 초성·중성·종성 가운데 둘이 같으면 잘못 들은 것으로 본다
function same(a, b) {
  if (a.c === b.c) return 2 * a.w;
  if (a.k === 'n' || b.k === 'n' || a.k !== b.k) return -0.2;   // 숫자와 영어는 읽는 대로 적히지 않는다
  if (a.k === 'h' && a.n >= 0 && a.n < 11172 && b.n >= 0 && b.n < 11172) {
    const x = (a.n / 588 | 0) === (b.n / 588 | 0), y = (a.n % 588 / 28 | 0) === (b.n % 588 / 28 | 0), z = a.n % 28 === b.n % 28, n = x + y + z;
    return n === 2 ? 0.8 : n === 1 ? -0.7 : -1.2;
  }
  return -1.2 * a.w;
}
const skip = (x) => (x.k === 'n' ? -0.2 : -x.w);

export class Follow {
  constructor() { this.script = []; this.base = this.cur = 0; }
  // parts: [{ text, at }] 글 덩어리와 문서 속 자리(제목은 at 이 null). block 이 다르면 낱말도 끊는다
  setText(parts) {
    const all = this.script = []; let word = 0, block = null; this.head = 0;
    for (const p of parts) {
      if (p.block !== block) { word++; block = p.block; }
      let i = 0;
      for (const ch of p.text) {
        const list = norm(ch), from = p.at == null ? null : p.at + i; i += ch.length;
        if (/\s/u.test(ch)) word++;
        else if (!list.length) { const last = all[all.length - 1]; if (last && last.word === word && from != null && last.to === from) last.to = from + ch.length; }   // 낱말에 붙은 문장 부호는 앞 글자를 따라간다
        for (const x of list) all.push({ ...x, from, to: from == null ? null : from + ch.length, word });
      }
      if (p.at == null) this.head = all.length;
    }
    this.base = Math.min(this.base, all.length); this.cur = Math.min(this.cur, all.length);
  }
  // 글이 바뀐 뒤: 문서 속 자리로 지금 읽는 곳을 다시 찾는다
  moveTo(pos) { const i = this.script.findIndex((x) => x.from != null && x.from >= pos); this.base = this.cur = i < 0 ? this.script.length : i; }
  get spot() { const x = this.script[Math.min(this.cur, this.script.length - 1)]; return x ? x.from : null; }

  // 들은 말(text)에 맞는 구간들 [처음, 끝] 을 돌려준다. 같은 말의 덜 끝난 결과가 여러 번 오고, 끝나면 done 이다
  hear(text, done) {
    let list = heard(text), at = this.base; const found = [];
    if (list.length > TAIL) { at += list.length - TAIL; list = list.slice(-TAIL); }
    for (let n = 0; n < 6 && weigh(list) >= HERE_MIN; n++) {
      const hit = this.look(list, at); if (!hit) break;
      found.push(this.widen(hit, at)); at = hit.b + 1; list = list.slice(hit.h + 1);
    }
    if (found.length) this.cur = found[found.length - 1][1] + 1;
    if (done) this.base = this.cur;
    return found;
  }
  look(list, at) {
    const near = this.align(list, at, Math.max(0, at - BACK), Math.min(this.script.length, at + AHEAD)); if (near) return near;
    return weigh(list) >= FAR_MIN && this.script.length > AHEAD ? this.align(list, at, 0, this.script.length) : null;
  }
  align(list, at, lo, hi) {
    const S = this.script, n = hi - lo, m = list.length; if (n <= 0) return null;
    // 제목을 읽지 않고 본문부터 시작하기도 한다
    const off = (j) => { const d = j - at, e = at === 0 && this.head ? j - this.head : d; return Math.abs(e) < Math.abs(d) ? e : d; };
    const fee = new Float32Array(n); for (let j = 0; j < n; j++) { const d = off(lo + j); fee[j] = -(d >= 0 ? Math.min(d * 0.08, 5) : Math.min(1 - d * 0.15, 6)); }
    const way = new Uint8Array(m * n); let up = new Float32Array(n + 1), top = 0, ti = -1, tj = -1;
    for (let i = 0; i < m; i++) {
      const row = new Float32Array(n + 1), a = list[i], gapH = skip(a); row[0] = -1e9; if (!i) up[0] = -1e9;
      for (let j = 0; j < n; j++) {
        const s = same(a, S[lo + j]); let v = fee[j] + s, w = 1;
        if (i) { const d = up[j] + s, u = up[j + 1] + gapH; if (d > v) { v = d; w = 2; } if (u > v) { v = u; w = 3; } }
        const l = row[j] + skip(S[lo + j]); if (l > v) { v = l; w = 4; }
        row[j + 1] = v; way[i * n + j] = w; if (v > top) { top = v; ti = i; tj = j; }
      }
      up = row;
    }
    if (ti < 0) return null;
    let i = ti, j = tj, good = 0, all = 0, run = 0, best = 0, prev = 0;
    for (;;) {
      const w = way[i * n + j], x = S[lo + j];
      if (w === 1 || w === 2) { const s = same(list[i], x); all += x.w; if (s > 0) { good += s / 2; run = prev ? run + x.w : x.w; best = Math.max(best, run); } prev = s > 0; if (w === 1) break; i--; j--; }
      else { prev = 0; all += 0.5 * (w === 3 ? list[i].w : x.w); if (w === 3) i--; else j--; }
    }
    const a = lo + j, d = off(a), need = d >= 0 && d <= FILL ? HERE_MIN : Math.abs(d) <= NEAR ? NEAR_MIN : FAR_MIN;
    return good >= need && good / all >= 0.55 && best >= Math.min(2, need) ? { a, b: lo + tj, h: ti } : null;
  }
  // 낱말이 거의 다 맞았으면 낱말 끝까지(띄어 쓰지 않는 일본어는 빼고), 읽던 자리와 몇 글자 차이면 그 사이(숫자, 잘못 들은 첫 글자)도 읽은 것으로 본다
  widen({ a, b }, at) {
    const S = this.script; let from = a, to = b;
    if (a > at) { let w = 0; for (let k = at; k < a; k++) w += S[k].k === 'n' ? 0.3 : S[k].w; if (w <= FILL - 1) from = at; }
    while (S[a].k !== 'w' && from > 0 && from > a - 2 && S[from - 1].word === S[a].word) from--;
    let end = b; while (end + 1 < S.length && S[end + 1].word === S[b].word) end++;
    let start = b; while (start > 0 && S[start - 1].word === S[b].word) start--;
    if (S[b].k !== 'w' && end - b <= Math.max(1, (end - start + 1) * (S[b].k === 'a' ? 0.4 : 0.34))) to = end;
    return [from, to];
  }
}

// 메모가 어느 말로 쓰였나. 글자 모양으로 정하고, 로마자끼리는 자주 쓰는 낱말로 가린다
const COMMON = {
  en: 'the and of to in is that for with this are was', es: 'el la de que y en los las es una por con para', fr: 'le la les des et est une que dans pour qui du avec', de: 'der die und das ist nicht ein eine zu den mit von auf',
  pt: 'o a de que e do da em um uma para com não os', it: 'il di che e la per un una è sono con del della non', nl: 'de het een en van ik is dat niet op te met voor zijn', pl: 'i w na z się nie jest to do że o jak oraz', sv: 'och att det som en är på för av den med inte till'
};
export function tongue(text, ui) {
  const n = (re) => (text.match(re) || []).length, ko = n(/\p{Script=Hangul}/gu), kana = n(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu), ru = n(/\p{Script=Cyrillic}/gu), ar = n(/\p{Script=Arabic}/gu), latin = n(/\p{Script=Latin}/gu);
  const top = [['ko', ko * 3], ['ja', kana * 3], ['ru', ru], ['ar', ar], ['', latin]].sort((a, b) => b[1] - a[1])[0];
  if (!top[1]) return ui; if (top[0]) return top[0];
  const words = text.toLowerCase().match(/\p{L}+/gu) || [], score = Object.entries(COMMON).map(([code, list]) => { const set = new Set(list.split(' ')); return [code, words.filter((w) => set.has(w)).length + (code === ui ? 0.5 : 0)]; }).sort((a, b) => b[1] - a[1])[0];
  return score[1] ? score[0] : 'en';
}
