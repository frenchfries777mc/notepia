// 발표에서 들은 말이 글의 어디인지 찾는 계산 시험. 브라우저도 DB 도 필요 없다.
import assert from 'node:assert/strict';
import { Follow, tongue } from '../src/follow.js';
let n = 0; let bad = 0; const ok = (name, got, want) => { try { assert.deepEqual(got, want); n++; } catch (e) { bad++; console.log('틀림', name, '\n  나옴', got, '\n  기대', want); } };
// 줄마다 한 문단. 읽은 글자를 [ ] 로 감싸 돌려준다
function stage(text, title) {
  const f = new Follow(), parts = title ? [{ text: title, at: null, block: -1 }] : []; let at = 1; const lines = text.split('\n'), base = [];
  lines.forEach((t, i) => { parts.push({ text: t, at, block: i }); base.push(at); at += t.length + 2; }); f.setText(parts);
  const lit = new Set(); let head = 0;
  return { f, say(t, done = true) { for (const [a, b] of f.hear(t, done)) { for (let i = a; i <= b; i++) if (f.script[i].from == null) head++; const from = f.script[a].from ?? 1; if (f.script[b].to != null) for (let p = from; p < f.script[b].to; p++) lit.add(p); } return this; },
    get head() { return head; }, get out() { return lines.map((t, i) => [...t].map((c, k) => { const p = base[i] + k, on = lit.has(p); return (on && (!k || !lit.has(p - 1)) ? '[' : '') + c + (on && (k === [...t].length - 1 || !lit.has(p + 1)) ? ']' : ''); }).join('')).join('\n'); } };
}
const T = '안녕하세요, 저는 김민수입니다.\n오늘은 토마토를 키운 이야기를 하겠습니다.\n토마토는 물을 많이 주면 안 됩니다.\n들어 주셔서 감사합니다.';
ok('읽은 데까지만', stage(T).say('안녕하세요 저는').out, T.replace('안녕하세요, 저는', '[안녕하세요, 저는]'));
ok('덜 끝난 결과가 이어짐', stage(T).say('안녕', false).say('안녕하세요', false).say('안녕하세요 저는 김민수입니다').out, T.replace('안녕하세요, 저는 김민수입니다.', '[안녕하세요, 저는 김민수입니다.]'));
ok('이름을 잘못 들음', stage(T).say('안녕하세요 저는 김밍수입니다').out, T.replace('안녕하세요, 저는 김민수입니다.', '[안녕하세요, 저는 김민수입니다.]'));
ok('다음 줄로', stage(T).say('안녕하세요 저는 김민수입니다').say('오늘은 도마토를 키운 이야기를 하겠습니다').out.split('\n')[1], '[오늘은 토마토를 키운 이야기를 하겠습니다.]');
ok('아무 말이나 하면 그대로', stage(T).say('아 잠깐만요 마이크 되나요').out, T);
ok('헛들은 말', stage(T).say('다음 영상에서 만나요').out, T);
ok('끝 인사를 먼저 들어도 뛰지 않음', stage(T).say('감사합니다').out, T);
ok('애드리브 뒤에 이어 읽음', stage(T).say('안녕하세요 저는 김민수입니다 반갑습니다 여러분 음 오늘은 토마토를 키운 이야기를 하겠습니다').out.split('\n').slice(0, 2).join('\n'), '[안녕하세요, 저는 김민수입니다.]\n[오늘은 토마토를 키운 이야기를 하겠습니다.]');
ok('한 줄 건너뜀', stage(T).say('안녕하세요 저는 김민수입니다').say('토마토는 물을 많이 주면 안 됩니다').out, '[안녕하세요, 저는 김민수입니다.]\n오늘은 토마토를 키운 이야기를 하겠습니다.\n[토마토는 물을 많이 주면 안 됩니다.]\n들어 주셔서 감사합니다.');
ok('숫자를 글자로 들음', stage('우리 학교는 2026년 3월에 문을 열었습니다.').say('우리 학교는 이천이십육 년 삼월에 문을 열었습니다').out, '[우리 학교는 2026년 3월에 문을 열었습니다.]');
ok('영어를 한글로 들음', stage('요즘 AI 기술은 빠르게 발전하고 있습니다.').say('요즘 에이아이 기술은 빠르게 발전하고 있습니다').out, '[요즘 AI 기술은 빠르게 발전하고 있습니다.]');
ok('같은 말이 여러 번 나오면 가까운 것', stage('사과가 좋습니다.\n배가 좋습니다.\n사과가 좋습니다.').say('사과가 좋습니다').out, '[사과가 좋습니다.]\n배가 좋습니다.\n사과가 좋습니다.');
{ const s = stage('첫 줄을 읽습니다.', '토마토 키우기'); s.say('토마토 키우기'); ok('제목', [s.head, s.out], [6, '첫 줄을 읽습니다.']); s.say('첫 줄을 읽습니다'); ok('제목 다음', s.out, '[첫 줄을 읽습니다.]'); }
ok('제목을 안 읽고 본문부터', stage('첫 줄을 읽습니다.', '아주 길고 긴 제목이라서 읽지 않고 넘어가는 발표').say('첫 줄을').out, '[첫 줄을] 읽습니다.');
{ const far = Array.from({ length: 400 }, (_, i) => i + '번째 항목은 그냥 채우는 글').join('\n') + '\n마지막으로 호랑이는 줄무늬가 있습니다.'; ok('아주 먼 곳', stage(far).say('마지막으로 호랑이는 줄무늬가 있습니다').out.split('\n').pop(), '[마지막으로 호랑이는 줄무늬가 있습니다.]'); const s = stage(far), t = performance.now(); s.say('전혀 상관없는 이야기를 길게 길게 늘어놓는 중입니다 아무것도 맞지 않아야 합니다'); assert.ok(performance.now() - t < 300, '느림 ' + (performance.now() - t)); }
ok('영어', stage('Good morning, everyone. Today I will talk about tomatoes.').say('good morning everyone today i will').out, '[Good morning, everyone. Today I will] talk about tomatoes.');
ok('영어 잘못 들음', stage('The tomato plants need sunlight every day.').say('the tomato plans need sun light every day').out, '[The tomato plants need sunlight every day.]');
ok('악센트', stage('Les élèves étaient très contents.').say('les eleves etaient tres contents').out, '[Les élèves étaient très contents.]');
ok('일본어', stage('今日はトマトの育て方を話します。').say('今日はトマトの育て方を').out, '[今日はトマトの育て方を]話します。');
ok('아랍어', stage('صباح الخير جميعا، سأتحدث اليوم عن الطماطم.').say('صباح الخير جميعا').out, '[صباح الخير جميعا،] سأتحدث اليوم عن الطماطم.');
ok('러시아어', stage('Доброе утро. Сегодня я расскажу о томатах.').say('доброе утро сегодня я').out, '[Доброе утро. Сегодня я] расскажу о томатах.');
// 여섯에 하나를 잘못 듣는 마이크로 긴 글을 끝까지 읽는다. 결과는 낱말이 늘어나는 대로 온다
const LONG = `텃밭에서 배운 것들을 오늘 여러분과 나누려고 합니다. 처음에는 씨앗 하나가 이렇게 많은 열매를 맺을 줄 몰랐습니다.
봄에는 흙을 고르고 거름을 섞었습니다. 비가 오지 않는 날이 길어져서 아침마다 물을 길어 날랐습니다.
여름이 되자 잎이 무성해지고 벌레가 생겼습니다. 우리는 약을 쓰지 않고 손으로 하나씩 잡아 주었습니다.
가을에는 급식실에서 우리가 키운 채소로 만든 반찬을 먹었습니다. 그날의 점심은 지금까지 먹은 것 가운데 가장 맛있었습니다.
여러분도 작은 화분 하나로 시작해 보시기 바랍니다. 기다리는 시간도 생각보다 즐겁습니다.`;
{ let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, letters = (x) => x.replace(/[^가-힣]/g, '').length, s = stage(LONG);
  const wrong = (w) => [...w].map((c) => (rnd() < 0.16 && /[가-힣]/.test(c) ? String.fromCharCode(0xac00 + Math.floor(rnd() * 11172)) : c)).join('');
  for (const line of LONG.split(/(?<=\.)\s/)) { const w = line.split(' ').map(wrong); for (let i = 1; i <= w.length; i++) s.say(w.slice(0, i).join(' '), i === w.length); }
  const lit = letters([...s.out.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1]).join('')); ok('잘못 들어도 95% 넘게 ' + lit + '/' + letters(LONG), lit / letters(LONG) > 0.95, true);
  const other = stage(LONG); for (const line of '어제 본 영화는 정말 재미있었어요. 주인공이 마지막에 집으로 돌아가는 장면이 기억에 남습니다. 다음 주에는 친구와 바다에 가려고 합니다. 지하철이 늦게 와서 회의에 지각할 뻔했습니다. 저녁 메뉴는 무엇으로 할까요.'.split('. ')) other.say(line);
  const wrongLit = letters([...other.out.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1]).join('')); ok('딴 이야기는 거의 안 바뀜 ' + wrongLit, wrongLit <= 6, true); }
for (const [t, want] of [['안녕하세요 AI API JSON', 'ko'], ['今日はトマト', 'ja'], ['The cat is in the house', 'en'], ['Der Hund ist nicht im Haus und', 'de'], ['El perro y la casa es una', 'es'], ['Привет', 'ru'], ['صباح', 'ar'], ['Jag är på väg och det', 'sv'], ['Tomato', 'en'], ['123', 'ko']]) ok('말 ' + t, tongue(t, 'ko'), want);
assert.equal(bad, 0);
console.log('follow: ' + n + ' ok');
