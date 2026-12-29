// 번역 검사(브라우저 없이). 새 글을 더하고 번역을 빠뜨리면 여기서 실패한다.
// 1) 코드의 모든 tr('한국어') 가 모든 언어에 있고 끼워 넣는 자리가 같은지, 쓰지 않는 번역이 남지 않았는지
// 2) tr 로 감싸지 않은 한국어가 화면 코드에 없는지. 화면에 나오지 않는 한국어(AI 에게 보내는 글, 알아보는 규칙)는 아래 KEEP 에 적는다
// 3) 설명 페이지의 글이 모든 언어에 있고, 한국어가 아닌 글에 한글이 없는지
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'acorn';
import { ancestor } from 'acorn-walk';
import { LANGS } from '../src/i18n.js';

const KO = /[가-힣ㄱ-ㅎㅏ-ㅣ]/, bad = [], read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const codes = LANGS.map(([code]) => code), others = codes.filter((code) => code !== 'ko');
// 화면에 그대로 나오지 않는 글. true 면 파일 전체, 아니면 그 글로 시작하는 것만
const KEEP = {
  'src/files.js': true, 'src/oldfiles.js': true,   // 파일 읽기 오류. 보여 줄 때 tr 로 바꾼다
  'src/hangul.js': true, 'sw.js': true,
  'src/ai.js': ['You are Taloric', 'A line ', 'The notes are', 'Talk to the user', 'A table cell', 'In a table you', 'Cells also', '합계', '평균', '왼쪽', 'Formulas written', 'In a note a photo', 'If, and only if', 'Do it only if', 'Decide ',  'CHANGE:', 'They have selected', '사진마다', '사진에', '사진 속', '\n이 질문에'],
  'src/api.js': ['늦음'], 'src/device.js': ['늦음', '중단'],
  'src/apply.js': ['사진', '파일', '그림', '손글씨', '이름 없음', '넣', '고', '지'],
  'src/calc.js': ['위', '왼쪽', '=\\s*(', '합계', '평균', '원', '(왼쪽)'],
  'src/connect.js': ['을', '를'],   // 한국어 조사
  'src/dbdata.js': ['데이터베이스'], 'src/dbview.js': ['일'],
  'src/draw.js': ['[그림: 손글씨]'],
  'src/editor.js': ['[사진: ', '[파일: ', '이름 없음', '합계', '평균'],
  'src/export/docx.js': ['맑은 고딕'], 'src/export/omml.js': ['<w:rPr>'],
  'src/i18n.js': ['한국어'],
};
const keys = new Set(), used = new Set();
for (const f of [...readdirSync('src').map((x) => 'src/' + x), ...readdirSync('src/export').map((x) => 'src/export/' + x), 'sw.js', 'lang.js', 'theme.js', 'connect.js'].filter((x) => x.endsWith('.js'))) {
  const see = (n, up, text) => {
    const p = up[up.length - 2];
    if (p.type === 'CallExpression' && ['tr', 'trNodes', 'say'].includes(p.callee.name) && p.arguments[0] === n) { if (n.type === 'Literal') keys.add(text); else bad.push(`${f}:${n.loc.start.line} tr 안에는 따옴표 글만 넣는다`); return; }
    if (!KO.test(text) || KEEP[f] === true) return;
    const ok = (KEEP[f] || []).find((k) => text.startsWith(k)); if (ok) used.add(f + ok); else bad.push(`${f}:${n.loc.start.line} tr 로 감싸지 않은 한국어: ${text.slice(0, 60)}`);
  };
  ancestor(parse(read(f), { ecmaVersion: 'latest', sourceType: 'module', locations: true }), {
    Literal(n, _, up) { if (typeof n.value === 'string') see(n, up, n.value); },
    TemplateLiteral(n, _, up) { see(n, up, n.quasis.map((q) => q.value.cooked).join('{}')); },
  });
}
for (const [f, list] of Object.entries(KEEP)) if (list !== true) for (const k of list) if (!used.has(f + k)) bad.push(`test/lang.mjs KEEP 에 남은 글: ${f} ${k}`);
for (const f of ['src/app.css', 'developers.css', 'index.html', 'connect.html']) if (KO.test(read(f).replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, ''))) bad.push(f + ' 에 한국어');

const JOSA = '{0}{1} 내 메모에 연결할까요?';   // {1} 은 을/를
const holes = (s) => [...new Set([...s.matchAll(/\{(\d)/g)].map((m) => m[1]))].sort().join();
assert.deepEqual(readdirSync('src/lang').map((f) => f.slice(0, -5)).sort(), [...others].sort(), 'src/lang 의 파일과 LANGS');
for (const code of others) {
  const t = JSON.parse(read('src/lang/' + code + '.json'));
  for (const k of keys) if (!t[k]) bad.push(`src/lang/${code}.json 에 번역 없음: ${k}`); else if (holes(t[k]) !== holes(k === JOSA ? '{0}' : k)) bad.push(`src/lang/${code}.json 끼워 넣는 자리가 다름: ${k}`);
  for (const [k, v] of Object.entries(t)) { if (!keys.has(k)) bad.push(`src/lang/${code}.json 쓰지 않는 번역: ${k}`); if (KO.test(v)) bad.push(`src/lang/${code}.json 에 한글: ${v}`); }
  if (!read('lang.js').includes(`'${code}'`)) bad.push('lang.js 의 ALL 에 없음: ' + code);
}

const marks = (s) => (s.match(/<[^>]+>|\[\[[^\]]+\]\]|\{\{[^}]+\}\}|https?:\/\/[^\s<"]+/g) || []).sort().join(' '), HEAD = ['m.desc', 'p.desc', 'd.meta'];   // HEAD: 영어만 쓰는 머리글
const ko = JSON.parse(read('pages/ko.json'));
for (const code of others) {
  const t = JSON.parse(read('pages/' + code + '.json'));
  for (const k of Object.keys(ko)) if (!t[k]) bad.push(`pages/${code}.json 에 없음: ${k}`); else if (marks(t[k]) !== marks(ko[k])) bad.push(`pages/${code}.json 표시나 주소가 한국어와 다름: ${k}`);
  for (const [k, v] of Object.entries(t)) { if (!(k in ko) && !(code === 'en' && HEAD.includes(k))) bad.push(`pages/${code}.json 쓰지 않는 글: ${k}`); if (KO.test(v.replace(/\[\[[^\]]+\]\]/g, ''))) bad.push(`pages/${code}.json 에 한글: ${k}`); }
}
const frames = ['mcp', 'privacy', 'developers'].map((n) => read('pages/' + n + '.html')).join();
for (const k of Object.keys(ko)) if (!frames.includes('{{' + k + '}}') && !Object.values(ko).some((v) => v.includes('{{' + k + '}}'))) bad.push('pages 의 틀에서 쓰지 않는 글: ' + k);
if (KO.test(frames.replace(/\[\[[^\]]+\]\]/g, ''))) bad.push('pages 의 틀에 한국어가 바로 적혀 있음');
for (const name of ['mcp', 'privacy', 'developers']) {
  const html = read(name + '.html'), found = [...html.matchAll(/<article lang="(\w+)"[\s\S]*?<\/article>/g)];
  assert.deepEqual(found.map((m) => m[1]).sort(), [...codes].sort(), name + '.html 의 언어');
  for (const m of found) { if (m[1] !== 'ko' && KO.test(m[0])) bad.push(`${name}.html ${m[1]} 에 한글`); if (/\{\{|\[\[/.test(m[0])) bad.push(`${name}.html ${m[1]} 에 채우지 않은 자리`); }
}
for (const code of codes) if (!read('developers.css').includes(`article[lang=${code}]`)) bad.push('developers.css 에 없음: ' + code);

if (bad.length) { console.error(bad.join('\n')); console.error(`\n번역 문제 ${bad.length}개`); process.exit(1); }
console.log(`번역 ok: 언어 ${codes.length}개, 앱 ${keys.size}개, 설명 페이지 ${Object.keys(ko).length}개`);
