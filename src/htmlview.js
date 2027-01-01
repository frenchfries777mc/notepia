// 메모 속 HTML. 문서에는 언어가 html 인 보통 코드로만 남아서, 옛 화면과 내보내기와 연결된 앱에서는 코드로 보인다. .html 첨부 파일도 같은 화면으로 보여 준다.
// 남이 쓴 코드가 돌 수 있으므로 메모 앱과 다른 주소(preview.html)의 가둔 틀 안에서만 그린다. 그래서 로그인, 다른 메모, 설치한 앱의 기능에 닿지 못한다.
// 같은 주소로 바꾸지 않는다: 설치한 윈도우 앱은 안쪽 틀에도 앱 기능을 부르는 열쇠를 넣고, notepia.frenchfries777.com 이면 허락한다.
import { tr } from './i18n.js';
import { CodeBlock } from '@tiptap/extension-code-block';
import { Selection, TextSelection } from '@tiptap/pm/state';
import { h, icon, tap, dialog } from './dom.js';
import { fileBlob } from './api.js';
import { plain } from './files.js';

const PAGE = 'https://frenchfries777mc.github.io/notepia/preview.html', WAIT = 6000, BIG = 300000;
export const isHtml = (lang) => /^html?$/i.test(lang || '');
export const isHtmlFile = (name) => /\.html?$/i.test(name || '');
const BLOCK = 'html|head|body|style|script|div|section|main|article|header|footer|nav|table|form|button|svg|canvas|ul|ol|p|h[1-6]';
const OPEN = new RegExp('^<(!--|!doctype html|meta|link|title|' + BLOCK + ')(?=[\\s>/-])', 'i'), SHUT = new RegExp('</(' + BLOCK + ')\\s*>$', 'i');
// 글이 통째로 HTML 코드이면 그 코드. ```html 로 감싼 것도 벗긴다
export function htmlIn(text) {
  const t = text.replace(/\r\n?/g, '\n').trim(), m = /^```html?[ \t]*\n([\s\S]*?)\n```$/i.exec(t), code = m ? m[1] : t;
  return m && !code.includes('\n```') ? code : !m && OPEN.test(code) && SHUT.test(code) ? code : null;
}
export const htmlNode = (code) => ({ type: 'codeBlock', attrs: { language: 'html' }, ...(code && { content: [{ type: 'text', text: code }] }) });

// 기기에 남기는 표시. run: 켜는 중인 코드(화면이 멈춘 채 닫혔으면 남아 있어서, 다음에는 누를 때만 켠다), net: 바깥 내용을 허락한 코드
const mark = { get: (k) => { try { return localStorage.getItem('notepia.html.' + k); } catch (e) { return null; } }, set: (k, v) => { try { if (v == null) localStorage.removeItem('notepia.html.' + k); else localStorage.setItem('notepia.html.' + k, v); } catch (e) { /* 저장 못 해도 보인다 */ } } };
const wides = () => (mark.get('net') || '').split(' ').filter(Boolean);
const live = new Set();   // 이 화면에서 지금 켜는 중인 것. 크게 보기처럼 같은 코드를 또 켤 때 멈춘 것으로 보지 않게
const idOf = async (code) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');

// HTML 하나를 그리는 틀. 화면에 들어올 때 처음 켠다
class Stage {
  constructor({ name, fill, onBlocked }) {
    Object.assign(this, { name, fill, onBlocked, turn: 0, code: null, ran: null, seen: false });
    this.dom = h('div', { class: 'html-stage' + (fill ? ' fill' : '') });
    this.onMsg = (e) => { if (this.frame && e.source === this.frame.contentWindow && e.data) this.hear(e.data); };
    this.onLeave = () => this.calm(); this.onNet = () => { if (this.still) this.run(); };
    window.addEventListener('message', this.onMsg); window.addEventListener('pagehide', this.onLeave); window.addEventListener('online', this.onNet);
    this.eye = new IntersectionObserver((l) => { if (!l.some((x) => x.isIntersecting)) return; this.eye.disconnect(); this.seen = true; if (this.code != null) this.run(); }, { rootMargin: '300px' }); this.eye.observe(this.dom);
  }
  set(code) { if (code === this.code) return; this.code = code; if (this.seen) this.run(); }
  calm() { if (this.ran) { live.delete(this.ran); mark.set('run.' + this.ran, null); } }
  async run(pushed) {
    const turn = ++this.turn, code = this.code, id = await idOf(code); if (turn !== this.turn) return;
    clearTimeout(this.late); this.calm(); this.ran = null; this.still = false; this.onBlocked(null);
    if (!code.trim()) { this.put(); return; }
    if (!pushed && !live.has(id) && mark.get('run.' + id)) { this.put(h('button', { type: 'button', ...tap(() => { mark.set('run.' + id, null); this.run(true); }) }, icon('play'), tr('실행'))); return; }
    const frame = h('iframe', { title: this.name, sandbox: 'allow-scripts allow-forms', referrerpolicy: 'no-referrer' });
    this.wide = wides().includes(id);
    if (!navigator.onLine) { this.plain(); return; }
    this.ran = id; live.add(id); mark.set('run.' + id, '1'); frame.src = PAGE; this.put(frame); this.late = setTimeout(() => this.plain(), WAIT);
  }
  // 미리보기 주소에 닿지 못하면 움직이지 않는 모양만. 이 틀은 앱의 보안 규칙을 물려받고 스크립트도 막혀 있다
  plain() { this.calm(); this.ran = null; this.still = true; this.put(h('iframe', { title: this.name, sandbox: '', srcdoc: '<base target="_blank">' + this.code })); }
  put(el) { this.frame = el && el.nodeName === 'IFRAME' ? el : null; this.dom.replaceChildren(...(el ? [el] : [])); }
  hear(m) {
    if (m.np === 'ready' && !this.still) { clearTimeout(this.late); this.frame.contentWindow.postMessage({ html: this.code, wide: this.wide }, '*'); }
    else if (m.np === 'size' && !this.fill && m.h >= 24) this.frame.style.height = Math.min(Number(m.h), 4000) + 'px';   // 화면보다 길면 CSS 가 자른다
    else if (m.np === 'ok') this.calm();
    else if (m.np === 'blocked' && !this.wide) { const id = this.ran; this.onBlocked(() => { mark.set('net', [...wides().filter((x) => x !== id), id].slice(-100).join(' ')); this.run(true); }); }
    else if (m.np === 'open' && /^(https?|mailto|tel):/i.test(m.url) && (!navigator.userActivation || navigator.userActivation.isActive)) window.open(m.url, '_blank', 'noopener');
  }
  destroy() { this.turn++; clearTimeout(this.late); this.calm(); this.eye.disconnect(); window.removeEventListener('message', this.onMsg); window.removeEventListener('pagehide', this.onLeave); window.removeEventListener('online', this.onNet); this.put(); }
}
const tool = (label, ico, on, cls = '') => h('button', { type: 'button', class: 'ghost ' + cls, 'aria-label': label, title: label, ...tap(on) }, icon(ico));
const outside = () => { const b = h('button', { type: 'button', class: 'ghost html-net', hidden: true, ...tap(() => b.go && b.go()) }, icon('globe'), tr('외부 내용 불러오기')); return [b, (go) => { b.go = go; b.hidden = !go; }]; };
function big(name, code) {
  const [net, onBlocked] = outside(), s = new Stage({ name, fill: true, onBlocked }), d = dialog(name, s.dom);
  d.classList.add('html-big'); d.querySelector('.dlg-head h2').after(net); d.addEventListener('close', () => s.destroy()); s.set(code);
}

export const HtmlCode = CodeBlock.extend({
  addNodeView() {
    return ({ node, editor, getPos }) => {
      if (!isHtml(node.attrs.language)) return null;   // 다른 코드는 그대로
      let cur = node, mode = '', byCaret = false, timer;
      const code = h('code', { class: 'language-html' }), pre = h('pre', { spellcheck: 'false' }, code), [net, onBlocked] = outside(), stage = new Stage({ name: 'HTML', onBlocked });
      const tab = (name, label, on) => h('button', { type: 'button', role: 'tab', 'data-tab': name, ...tap(on) }, label);
      const tabs = [tab('view', tr('미리보기'), () => toView()), tab('code', tr('코드'), () => toCode())];
      const bar = h('div', { class: 'html-bar', contenteditable: 'false' }, h('div', { class: 'html-tabs', role: 'tablist' }, tabs), net, tool(tr('크게 보기'), 'grow', () => { if (cur.textContent.trim()) big('HTML', cur.textContent); }),
        tool(tr('지우기'), 'trash', () => editor.view.dispatch(editor.state.tr.delete(getPos(), getPos() + cur.nodeSize)), 'edit-only'));
      const view = h('div', { class: 'html-view', contenteditable: 'false' }, stage.dom), dom = h('div', { class: 'html-box' }, bar, pre, view);
      const set = (m) => { mode = m; dom.dataset.mode = m; tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === m))); clearTimeout(timer); if (m === 'view') stage.set(cur.textContent); };
      const inside = () => { const { from, to } = editor.state.selection, at = getPos(); return at != null && from > at && to < at + cur.nodeSize; };
      function toView() {
        set('view'); byCaret = false; if (!editor.isEditable || !inside()) return;
        editor.view.dom.blur(); editor.view.dispatch(editor.state.tr.setSelection(Selection.near(editor.state.doc.resolve(getPos() + cur.nodeSize))));
      }
      function toCode() { set('code'); byCaret = editor.isEditable; if (editor.isEditable) { editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, getPos() + 1))); editor.view.focus(); } }
      // 커서가 들어오면 코드를, 나가면 미리보기를 보인다. 보이지 않는 글을 고치는 일이 없게
      const follow = ({ transaction: t }) => {
        if (!editor.isEditable || !(t.selectionSet || t.docChanged)) return;
        const here = inside(); if (here && mode === 'view' && editor.view.hasFocus()) { set('code'); byCaret = true; } else if (!here && mode === 'code' && byCaret && cur.textContent.trim()) { set('view'); byCaret = false; }
      };
      editor.on('transaction', follow);
      set(node.textContent.trim() || !editor.isEditable ? 'view' : 'code'); byCaret = mode === 'code';
      return {
        dom, contentDOM: code,
        update(n) { if (n.type !== cur.type || !isHtml(n.attrs.language)) return false; const moved = n.textContent !== cur.textContent; cur = n; if (moved && mode === 'view') { clearTimeout(timer); timer = setTimeout(() => { if (mode === 'view') stage.set(cur.textContent); }, 600); } return true; },
        ignoreMutation: (m) => m.type !== 'selection' && !code.contains(m.target), stopEvent: (e) => bar.contains(e.target) || view.contains(e.target),
        destroy() { clearTimeout(timer); editor.off('transaction', follow); stage.destroy(); }
      };
    };
  }
});

// 첨부한 .html 파일. 내용은 저장소에 그대로 두고 보여 줄 때만 읽는다
export function htmlFile({ name, path }, { head, remove, bad }) {
  let code = null;
  const [net, onBlocked] = outside(), stage = new Stage({ name, onBlocked });
  const dom = h('div', { class: 'html-box attachment', 'data-mode': 'view' }, h('div', { class: 'html-bar', contenteditable: 'false' }, head, net, tool(tr('크게 보기'), 'grow', () => { if (code) big(name, code); }), tool(tr('지우기'), 'trash', remove, 'edit-only')), h('div', { class: 'html-view', contenteditable: 'false' }, stage.dom));
  const eye = new IntersectionObserver((l) => { if (!l.some((x) => x.isIntersecting)) return; eye.disconnect(); fileBlob(path).then((b) => b.arrayBuffer()).then((b) => { code = plain(b); stage.set(code); }).catch((e) => { console.warn(e); bad(); }); }, { rootMargin: '300px' }); eye.observe(dom);
  return { dom, destroy() { eye.disconnect(); stage.destroy(); } };
}

// 붙여넣은 글이 HTML 코드이면 미리보기로 넣는다. 아주 길면 메모가 무거워지지 않게 파일로 올린다
export function pasteHtml(editor, data, onFiles) {
  const view = editor.view; if (!data || !editor.isEditable || view.input.shiftKey || editor.isActive('codeBlock')) return false;
  const code = htmlIn(data.getData('text/plain')); if (!code) return false;
  if (code.length > BIG) { const title = (/<title[^>]*>([^<]{1,80})/i.exec(code) || [])[1]; onFiles([new File([code], ((title || '').replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'page') + '.html', { type: 'text/html' })]); return true; }
  const { state } = view, t = state.tr, node = state.schema.nodeFromJSON(htmlNode(code)); t.replaceSelectionWith(node);
  let end = null; t.doc.descendants((n, pos) => { if (n === node) end = pos + n.nodeSize; return end == null; }); if (end == null) return false;
  if (end >= t.doc.content.size) t.insert(end, state.schema.nodes.paragraph.create());
  view.dispatch(t.setSelection(Selection.near(t.doc.resolve(end))).setMeta('paste', true).scrollIntoView()); return true;
}
