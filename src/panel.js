// AI 창: 고른 글(없으면 메모 전체)에 묻기·요약·분석·고치기, 사진 글자 읽기. 메모를 바꾸는 일은 사용자가 단추를 눌러야만 한다.
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import katex from 'katex';
import { h, icon, toast } from './dom.js';
import { ask, scan, usage, isEdit, POLISH } from './ai.js';
import { selectionOf, anchor, replaceWith, insertBelow } from './editor.js';

const mathExt = (name, level, re, displayMode) => ({ name, level, start: (s) => { const i = s.indexOf('$'); return i < 0 ? undefined : i; },
  tokenizer: (s) => { const m = re.exec(s); return m ? { type: name, raw: m[0], latex: m[1] } : undefined; }, renderer: (t) => katex.renderToString(t.latex.trim(), { throwOnError: false, displayMode, maxSize: 20, maxExpand: 200 }) });
marked.use({ gfm: true, breaks: true, extensions: [mathExt('mb', 'block', /^\$\$([^$]+)\$\$(?:\n|$)/, true), mathExt('mi', 'inline', /^\$([^$\n]+)\$(?!\d)/, false)] });
export const toHtml = (md) => DOMPurify.sanitize(marked.parse(md), { FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'iframe', 'video', 'audio'], ADD_ATTR: ['target'] });

export class AiPanel {
  constructor({ editor, host, signedIn, login, title }) {
    Object.assign(this, { editor, host, signedIn, login, title });
    this.log = h('div', { class: 'ai-log', 'aria-live': 'polite' });
    this.quote = h('mark', {}); const quote = h('div', { class: 'ai-quote' }, this.quote);
    this.input = h('textarea', { rows: '2', maxlength: '1000', placeholder: '궁금한 점이나 고칠 방법을 적어 주세요', 'aria-label': 'AI에게 물어보기' });
    this.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.go('ask'); } });
    this.fix = h('button', { type: 'button', onclick: () => this.go('edit') }, '이렇게 고치기');
    this.left = h('span', { class: 'dim' });
    this.stop = h('button', { type: 'button', hidden: true, onclick: () => this.abort && this.abort.abort() }, '멈추기');
    this.quick = h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => this.go('summary') }, '요약'), h('button', { type: 'button', onclick: () => this.go('analyze') }, '분석'));
    this.el = h('section', { class: 'ai', hidden: true, 'aria-label': '탈로릭 AI' },
      h('div', { class: 'dlg-head' }, h('h2', {}, '탈로릭 AI'), this.left, h('button', { type: 'button', class: 'ghost', 'aria-label': '닫기', onclick: () => this.close() }, icon('close'))),
      quote, this.log, this.quick, this.input, h('div', { class: 'row end' }, this.stop, this.fix, h('button', { type: 'button', class: 'primary', onclick: () => this.go('ask') }, '묻기')));
    host.append(this.el);
  }
  show() {
    if (!this.signedIn()) { this.login(); return false; }
    if (this.el.hidden) { this.el.hidden = false; this.host.classList.add('asking'); usage().then((v) => this.setLeft(v)); }
    return true;
  }
  setLeft(v) { if (v != null) this.left.textContent = '오늘 ' + (v <= 0 ? 0 : Math.max(1, Math.round(v * 100))) + '% 남음'; }
  open({ from, to, kind }) {
    if (!this.show()) return;
    this.halt(); this.log.replaceChildren(); this.history = [];
    this.sel = from != null && from !== to ? { ...selectionOf(this.editor, from, to), at: anchor(this.editor, from, to) } : null;
    this.quote.textContent = this.sel ? this.sel.md.slice(0, 200) : '메모 전체';
    this.fix.hidden = !this.sel || this.sel.media || !this.editor.isEditable;
    if (kind) this.go(kind, kind === 'edit' ? POLISH : ''); else this.input.focus();
  }
  go(kind, preset) {
    const request = preset != null ? preset : kind === 'ask' || kind === 'edit' ? this.input.value.trim() : '';
    if ((kind === 'ask' || kind === 'edit') && !request) { this.input.focus(); return; }
    if (isEdit(kind) && this.fix.hidden) { toast(this.sel && this.sel.media ? '사진이나 파일이 들어간 곳은 글만 골라서 고쳐 주세요.' : '고칠 글을 먼저 골라 주세요.'); return; }
    const size = this.editor.state.doc.content.size, note = selectionOf(this.editor, 0, size).md;
    if (!this.sel && !note) { toast('메모에 아직 글이 없어요.'); return; }
    if (preset == null) this.input.value = '';
    const sel = this.sel, label = kind === 'summary' ? '요약' : kind === 'analyze' ? '분석' : preset != null ? '다듬기' : request;
    this.run(label, (on, signal) => ask({ kind, request, selection: sel && sel.md, note, title: this.title(), history: this.history }, on, signal), (text) => {
      this.history.push({ q: label, a: text });
      return { replace: isEdit(kind) ? sel : null, below: () => { const r = sel && sel.at.range(); return r ? r.to : this.editor.state.doc.content.size; } };
    });
  }
  scan(photo, after) {
    if (!this.show()) return;
    this.halt(); this.sel = null; this.history = []; this.log.replaceChildren(); this.fix.hidden = true; this.quote.textContent = '사진: ' + (photo.name || '이름 없음');
    const at = anchor(this.editor, after() - 1, after());
    this.run('사진 글자 읽기', (on, signal) => scan(photo.path, on, signal), () => ({ replace: null, below: () => { const r = at.range(); return r ? r.to : this.editor.state.doc.content.size; } }));
  }
  async run(label, job, done) {
    this.halt();
    const abort = this.abort = new AbortController(), out = h('div', { class: 'ai-text' }, '읽는 중…'), item = h('article', {}, h('h3', {}, label), out);
    this.log.append(item); item.scrollIntoView({ block: 'nearest' }); this.stop.hidden = false;
    let text = '', raf = 0;
    const draw = () => { raf = 0; out.innerHTML = toHtml(text); this.log.scrollTop = this.log.scrollHeight; };   // toHtml 이 DOMPurify 로 거른다
    try {
      const r = await job((t) => { text = t; if (!raf) raf = requestAnimationFrame(draw); }, abort.signal);
      cancelAnimationFrame(raf); text = r.text; draw(); this.setLeft(r.left);
      const { replace, below } = done(text), notes = [];
      if (r.partial) notes.push('메모가 길어서 앞부분만 읽었어요.');
      if (r.cut) notes.push('답이 길어서 중간에 끊겼어요.' + (replace ? ' 글이 사라지지 않게 바꾸기는 막아 뒀어요. 더 짧게 골라 주세요.' : ''));
      if (notes.length) item.append(h('p', { class: 'dim' }, notes.join(' ')));
      const edit = this.editor.isEditable;
      item.append(h('div', { class: 'row' },
        edit && replace && !r.cut && h('button', { type: 'button', class: 'primary', onclick: () => {
          if (!replace.at.same()) { toast('그 사이 고른 글이 바뀌었어요. 아래에 넣거나 다시 골라 주세요.'); return; }
          replaceWith(this.editor, replace.at.range(), text); this.close();
        } }, '바꾸기'),
        edit && h('button', { type: 'button', onclick: () => { insertBelow(this.editor, below(), text); toast('메모에 넣었어요.'); } }, '아래에 넣기'),
        h('button', { type: 'button', onclick: () => navigator.clipboard.writeText(text).then(() => toast('복사했어요.'), () => toast('복사하지 못했어요.')) }, '복사')));
      this.log.scrollTop = this.log.scrollHeight;
    } catch (e) {
      cancelAnimationFrame(raf);
      if (e.name === 'AbortError') { if (text) draw(); else out.textContent = '멈췄어요.'; } else { if (text) draw(); else out.replaceChildren(); item.append(h('p', { class: 'error' }, e.message)); }
    } finally { if (this.abort === abort) { this.abort = null; this.stop.hidden = true; } }
  }
  halt() { if (this.abort) this.abort.abort(); this.abort = null; }
  close() { this.halt(); this.el.hidden = true; this.host.classList.remove('asking'); }
}
