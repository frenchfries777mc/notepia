// 설명 페이지(mcp.html, privacy.html, developers.html)를 만든다. 틀은 pages/*.html, 글은 pages/<언어>.json 이고 build.mjs 가 부른다.
// 틀의 {{이름}} 은 그 언어의 글로, [[한국어]] 는 앱에 보이는 그 언어의 말(src/lang)로 바뀐다. 앱의 버튼 이름과 늘 같게 하려고 따로 적지 않는다.
// 한 페이지에 모든 언어가 들어간다. 주소는 하나이고, 영어가 먼저다. 언어를 고르는 일은 lang.js 가 한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { LANGS } from '../src/i18n.js';

const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8'), json = (f) => JSON.parse(read(f));
const attr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const NAMES = { mcp: ['m.title', 'm.desc'], privacy: ['p.title', 'p.desc'], developers: ['d.title', 'd.meta'] };

export function pages() {
  const codes = ['en', ...LANGS.map(([code]) => code).filter((code) => code !== 'en')];
  const text = Object.fromEntries(codes.map((code) => [code, json(code + '.json')])), words = Object.fromEntries(codes.map((code) => [code, code === 'ko' ? null : json('../src/lang/' + code + '.json')]));
  const fill = (code, s) => {
    for (let i = 0; i < 3 && s.includes('{{'); i++) s = s.replace(/\{\{([\w.]+)\}\}/g, (_, id) => { const v = id === 'lang' ? code : text[code][id]; if (!v) throw new Error(code + '.json: ' + id); return v; });
    return s.replace(/\[\[([^\]]+)\]\]/g, (_, key) => { const v = code === 'ko' ? key : words[code][key]; if (!v) throw new Error('src/lang/' + code + '.json: ' + key); return v; });
  };
  for (const [name, [title, about]] of Object.entries(NAMES)) {
    const body = read(name + '.html').trim();
    writeFileSync(new URL('../' + name + '.html', import.meta.url), `<!doctype html>
<!-- 만들어진 파일. pages/ 를 고치고 node build.mjs 로 다시 만든다 -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${fill('en', `{{${title}}}`)}</title>
<meta name="description" content="${attr(fill('en', `{{${about}}}`))}">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
<link rel="icon" href="favicon.ico" sizes="32x32">
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="developers.css">
<script src="theme.js"></script>
<script src="lang.js"></script>
</head>
<body>
<main>
<nav aria-label="Language">${LANGS.map(([code, own]) => `<a href="?lang=${code}" lang="${code}">${own}</a>`).join('\n')}</nav>
${codes.map((code) => `<article lang="${code}"${code === 'ar' ? ' dir="rtl"' : ''} data-title="${attr(fill(code, `{{${title}}}`))}">
${fill(code, body).replace(/href="(mcp|privacy|developers)\.html"/g, `href="$1.html?lang=${code}"`)}
</article>`).join('\n')}
</main>
</body>
</html>
`);
  }
}
