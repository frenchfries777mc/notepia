// 웹페이지 → 메모. 원문은 탈로릭 서버의 /clip 이 대신 받아 오고(브라우저는 다른 사이트를 직접 못 읽는다), 본문 고르기와 바꾸기는 이 기기에서 한다. AI 사용량은 쓰지 않는다.
// 받은 HTML 은 화면에 붙이지 않는다. DOMParser 로만 읽고(스크립트가 돌지 않는다), 편집기가 아는 글·표·목록·링크만 남긴다.
import { tr } from './i18n.js';
import { Readability } from '@mozilla/readability';
import { DOMParser as PMParser } from '@tiptap/pm/model';
import { token } from './api.js';

const CLIP_URL = 'https://taloric-knowledge.frenchfries777mc.workers.dev/clip', CHARS = 250000, WAIT = 45000;
const NONE = tr('본문을 찾지 못했어요. 로그인이 필요하거나 담을 수 없는 페이지예요.');
const ERRORS = {
  login: tr('웹페이지를 담으려면 로그인해 주세요.'), rate: tr('요청이 너무 잦아요. 1분 뒤에 다시 해 주세요.'), off: tr('지금은 웹페이지를 담을 수 없어요.'),
  blocked: tr('담을 수 없는 주소예요.'), robots: tr('이 사이트는 자동으로 읽는 것을 막아 두었어요. 글을 복사해서 붙여넣어 주세요.'), denied: tr('로그인이 필요하거나 접근을 막은 페이지예요.'),
  gone: tr('없는 페이지예요.'), type: tr('웹페이지가 아니에요.'), timeout: tr('페이지가 너무 늦게 열려요. 조금 뒤에 다시 해 주세요.')
};

// 글 전체가 웹 주소 하나일 때만 그 주소를 돌려준다
export function onlyUrl(text) {
  const s = String(text || '').trim(); if (!/^https?:\/\/\S+$/i.test(s)) return null;
  try { const u = new URL(s); return u.hostname.includes('.') && u.origin !== location.origin ? u.href : null; } catch (e) { return null; }
}
// 네이버 블로그의 PC 화면은 빈 틀 안에 글을 따로 띄운다. 휴대폰 화면에는 글이 바로 들어 있다
const readable = (url) => url.replace(/^https?:\/\/blog\.naver\.com\//i, 'https://m.blog.naver.com/');

export function decode(bytes, type) {
  const m = /charset\s*=\s*["']?([\w-]+)/i.exec(type) || /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 4096)));
  try { return new TextDecoder(m ? m[1] : 'utf-8').decode(bytes); } catch (e) { return new TextDecoder().decode(bytes); }
}
export async function fetchPage(url, signal) {
  const t = await token(); if (!t) throw new Error(ERRORS.login);
  const stop = AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(WAIT)]) : signal;
  try {
    const r = await fetch(CLIP_URL, { method: 'POST', signal: stop, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify({ url: readable(url) }) });
    if (!r.ok) throw Object.assign(new Error(ERRORS[(await r.json().catch(() => ({}))).error] || tr('페이지를 가져오지 못했어요.')), { told: true });
    const type = r.headers.get('x-page-type') || '';
    return { html: decode(new Uint8Array(await r.arrayBuffer()), type), type, url: r.headers.get('x-page-url') || url };
  } catch (e) {
    if (e.told || signal.aborted) throw e;
    throw new Error(e.name === 'TimeoutError' ? ERRORS.timeout : tr('페이지를 가져오지 못했어요. 연결을 확인해 주세요.'));
  }
}

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// 수식은 본문을 고르는 동안 사라지기 쉬워서 표시 글자로 바꿔 두었다가 되살린다
const MATH = /\uE000(\d+)\uE001/;
function hideMath(doc) {
  const kept = [];
  const put = (el, latex, block) => {
    const tex = squash(latex).replace(/^\{\\(?:display|text)style\s*([\s\S]*)\}$/, '$1').trim(); if (!tex) return;
    kept.push({ tex, block }); const mark = doc.createTextNode('\uE000' + (kept.length - 1) + '\uE001'), p = block && doc.createElement('p');
    if (p) p.append(mark); el.replaceWith(p || mark);   // 문단에 넣지 않은 짧은 글은 본문 고르기에서 빠진다
  };
  for (const el of doc.querySelectorAll('.katex-display, .katex, .mwe-math-element, math')) {
    if (!doc.contains(el)) continue;   // 바깥 것을 바꿀 때 함께 사라졌다
    const math = el.localName === 'math' ? el : el.querySelector('math'), note = el.querySelector('annotation[encoding="application/x-tex"]');
    put(el, (note && note.textContent) || (math && math.getAttribute('alttext')), el.matches('.katex-display') || (!!math && math.getAttribute('display') === 'block' && !el.matches('.mwe-math-element') && !el.matches('.katex')));
  }
  for (const el of doc.querySelectorAll('script[type^="math/tex"]')) put(el, el.textContent, /mode=display/.test(el.type));
  return kept;
}
const JUNK = '.mw-editsection, sup.reference, .navbox, .mw-jump-link, .noprint, [aria-hidden="true"], figcaption, img, picture, svg, video, audio, canvas, iframe, object, embed, button, input, select, textarea, form > label, style, template';

function clean(root, math) {
  const doc = root.ownerDocument;
  for (const pre of root.querySelectorAll('pre')) {   // 색칠한 코드: 줄바꿈만 살리고 글로
    pre.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    const lang = /\b(?:language|lang)-([\w+#-]+)/.exec([pre, ...pre.querySelectorAll('code')].map((e) => e.className).join(' ')), code = doc.createElement('code'); code.textContent = pre.textContent.replace(/\n$/, '');
    if (lang) code.className = 'language-' + lang[1]; pre.replaceChildren(code);
  }
  root.querySelectorAll(JUNK).forEach((e) => e.remove());
  // 배치에만 쓴 표(칸이 한 줄에 하나뿐)는 풀고, 표 속의 표는 글로 남긴다
  for (const t of [...root.querySelectorAll('table')].reverse()) {
    if (!t.isConnected && !root.contains(t)) continue;
    if (t.parentElement.closest('table') || [...t.rows].every((r) => r.cells.length < 2)) t.replaceWith(...[...t.querySelectorAll('td, th')].map((c) => { const d = doc.createElement('div'); d.append(...c.childNodes); return d; }));
  }
  for (const h of root.querySelectorAll('h4, h5, h6')) { const x = doc.createElement('h3'); x.append(...h.childNodes); h.replaceWith(x); }
  for (const a of root.querySelectorAll('a')) if (!/^(https?|mailto):/i.test(a.getAttribute('href') || '') || !squash(a.textContent)) a.replaceWith(...a.childNodes);
  // 페이지가 우리 문서의 표시(사진 경로 등)를 흉내 내지 못하게 뜻 있는 속성만 남긴다
  for (const e of root.querySelectorAll('*')) for (const { name } of [...e.attributes]) if (!['href', 'colspan', 'rowspan', 'start'].includes(name) && !(name === 'class' && e.localName === 'code')) e.removeAttribute(name);
  const texts = [], walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (walk.nextNode()) if (MATH.test(walk.currentNode.data)) texts.push(walk.currentNode);
  for (const t of texts) t.replaceWith(...t.data.split(/(\uE000\d+\uE001)/).filter(Boolean).map((s) => {
    const m = MATH.exec(s), x = m && math[m[1]]; if (!x) return doc.createTextNode(m ? '' : s);
    const e = doc.createElement(x.block ? 'div' : 'span'); e.setAttribute('data-type', x.block ? 'block-math' : 'inline-math'); e.setAttribute('data-latex', x.tex); return e;
  }));
  for (const e of [...root.querySelectorAll('p, li, h1, h2, h3, blockquote, div, section, ul, ol')].reverse()) if (!e.dataset.latex && !e.textContent.trim() && !e.querySelector('[data-latex], hr, table')) e.remove();
}
const blank = (n) => n.type === 'paragraph' && !(n.content || []).some((c) => c.type !== 'hardBreak' && (c.type !== 'text' || c.text.trim()));

// → { title, nodes(편집기 JSON), cut(길어서 뒤를 뺐는지) }
export function readPage({ html, type, url }, schema) {
  if (/^\s*text\/plain/i.test(type)) {
    const text = html.slice(0, CHARS), nodes = text.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean).map((t) => ({ type: 'paragraph', content: t.split('\n').flatMap((l, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(l ? [{ type: 'text', text: l }] : [])]) }));
    if (!nodes.length) throw new Error(NONE);
    return { title: decodeURIComponent(new URL(url).pathname.split('/').pop().replace(/%(?![0-9a-f]{2})/gi, '%25')) || new URL(url).hostname, nodes: [source(url), ...nodes], cut: html.length > CHARS };
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const base = doc.querySelector('base[href]'), from = base ? new URL(base.getAttribute('href'), url).href : url; doc.querySelectorAll('base').forEach((b) => b.remove());   // 우리 화면의 보안 규칙이 base 를 막으므로 상대 주소는 직접 푼다
  for (const a of doc.querySelectorAll('a[href]')) try { a.setAttribute('href', new URL(a.getAttribute('href'), from).href); } catch (e) { a.removeAttribute('href'); }
  const math = hideMath(doc), og = doc.querySelector('meta[property="og:title"]'), name = squash((og && og.content) || doc.title);
  let art = null; try { art = new Readability(doc, { keepClasses: true, charThreshold: 200 }).parse(); } catch (e) { console.warn(e); }
  if (!art || !art.content) throw new Error(NONE);
  const root = new DOMParser().parseFromString(art.content, 'text/html').body; clean(root, math);
  if (squash(root.textContent).length < 40 && !root.querySelector('[data-latex], table')) throw new Error(NONE);
  const title = [...(squash(art.title) || name || new URL(url).hostname)].slice(0, 200).join('');
  let nodes = (PMParser.fromSchema(schema).parse(root).toJSON().content || []).filter((n) => !blank(n)), size = 0, cut = false;
  const first = nodes[0]; if (first && first.type === 'heading' && squash((first.content || []).map((c) => c.text || '').join('')) === title) nodes = nodes.slice(1);   // 제목이 두 번 나오지 않게
  nodes = nodes.filter((n) => { size += JSON.stringify(n).length; if (size > CHARS * 2) cut = true; return !cut; });
  if (!nodes.length) throw new Error(NONE);
  return { title, nodes: [source(url), ...nodes], cut };
}
const source = (url) => ({ type: 'paragraph', content: [{ type: 'text', text: tr('출처') + ': ' }, { type: 'text', text: new URL(url).hostname.replace(/^www\./, ''), marks: [{ type: 'link', attrs: { href: url } }] }] });
