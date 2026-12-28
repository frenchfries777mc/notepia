// 웹 페이지 한 장. 사진과 수식 글꼴까지 담아서 인터넷 없이도 열린다.
import { tr, told, lang, rtl } from '../i18n.js';
import mathCss from 'katex/dist/katex.min.css';

const CSS = `body{max-width:760px;margin:0 auto;padding:40px 24px;color:#1a1a1a;background:#fff;font:16px/1.75 system-ui,-apple-system,'Apple SD Gothic Neo','Noto Sans KR','Malgun Gothic',sans-serif;word-break:keep-all;overflow-wrap:anywhere}
h1,h2,h3{line-height:1.4;margin:1.2em 0 .5em}h1{font-size:1.7em}h2{font-size:1.35em}h3{font-size:1.12em}h1.title{font-size:2em;margin-top:0}p,ul,ol,pre,table,blockquote,figure{margin:0 0 .7em}p:empty::before{content:'\\200b'}ul,ol{padding-left:1.6em}li>p,td>p,th>p{margin:0}
ul.todo{list-style:none;padding-left:0}ul.todo>li{position:relative;padding-left:1.7em}ul.todo>li>input{position:absolute;left:0;top:.45em;margin:0;width:1em;height:1em}li[data-done="1"]>p{color:#666;text-decoration:line-through}
blockquote{padding-left:14px;border-left:2px solid #999}code{font:.9em/1.6 ui-monospace,Menlo,Consolas,monospace;background:#f0f0f0;border-radius:4px;padding:.1em .35em}pre{background:#f5f5f5;border:1px solid #ddd;border-radius:4px;padding:12px 14px;white-space:pre-wrap}pre code{background:none;padding:0}
hr{border:0;border-top:1px solid #ccc;margin:1.5em 0}table{border-collapse:collapse;table-layout:fixed;width:100%}th,td{border:1px solid #ccc;padding:6px 10px;vertical-align:top;text-align:left}th{font-weight:600;border-bottom:2px solid #333}
img{display:block;max-width:100%;border-radius:4px}figure[data-size=half]{max-width:50%}a{color:#1d5bd8}.math{overflow-x:auto;overflow-y:hidden;text-align:center;padding:6px 0;margin:0 0 .7em}@media print{body{max-width:none;padding:0}img,tr{break-inside:avoid}}`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const dataUrl = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });

export async function toHtml({ box, title, pics, katex }) {
  const math = box.querySelectorAll('[data-latex]');
  for (const m of math) { const block = m.nodeName === 'DIV'; katex.render(m.dataset.latex, m, { throwOnError: false, displayMode: block, maxSize: 20, maxExpand: 200 }); m.removeAttribute('data-latex'); m.removeAttribute('data-type'); if (block) m.className = 'math'; }
  for (const i of box.querySelectorAll('img')) { i.setAttribute('src', await dataUrl(pics.get(i.dataset.path).blob)); if (/^(graph|drawing):/.test(i.dataset.path)) i.setAttribute('width', i.dataset.w); for (const a of ['data-path', 'data-w', 'data-h']) i.removeAttribute(a); }
  for (const p of box.querySelectorAll('[data-keep]')) p.removeAttribute('data-keep');
  for (const li of box.querySelectorAll('li[data-done]')) { const c = document.createElement('input'); c.type = 'checkbox'; c.setAttribute('disabled', ''); if (li.dataset.done === '1') c.setAttribute('checked', ''); li.prepend(c); }
  let css = CSS;
  if (math.length) {
    const fonts = {}, names = new Set([...mathCss.matchAll(/fonts\/(KaTeX_[\w-]+)\.woff2/g)].map((x) => x[1]));
    await Promise.all([...names].map(async (n) => { const r = await fetch(new URL('dist/' + n + '.woff2', document.baseURI)); if (!r.ok) throw told(tr('내보내기를 불러오지 못했어요. 연결을 확인해 주세요.')); fonts[n] = await dataUrl(new Blob([await r.arrayBuffer()], { type: 'font/woff2' })); }));
    css += mathCss.replace(/src:[^;}]*?url\(fonts\/(KaTeX_[\w-]+)\.woff2\)[^;}]*/g, (_, n) => 'src:url(' + fonts[n] + ') format("woff2")');
  }
  return '<!doctype html>\n<html lang="' + lang + '"' + (rtl ? ' dir="rtl"' : '') + '>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + esc(title || tr('제목 없음')) + '</title>\n<style>' + css + '</style>\n</head>\n<body>\n' + (title ? '<h1 class="title">' + esc(title) + '</h1>\n' : '') + box.innerHTML + '\n</body>\n</html>\n';
}
