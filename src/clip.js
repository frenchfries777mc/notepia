// 웹페이지 담기 화면: 빈 줄에 주소만 붙여넣으면 그 아래에 「담기」 목록이 뜨고, "/" 메뉴에서는 주소를 적는 창이 열린다.
import { tr } from './i18n.js';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { h, icon, dialog, toast } from './dom.js';
import { popup } from './popup.js';
import { anchor } from './editor.js';
import { fetchPage, onlyUrl, readPage } from './webpage.js';

const NOTE = tr('길어서 앞부분만 담았어요.');
const load = async (url, editor, signal) => readPage(await fetchPage(url, signal), editor.schema);
const empty = (editor) => !editor.state.doc.textContent.trim() && editor.state.doc.childCount <= 1;

// range 자리를 페이지 글로 바꾼다. fresh: 빈 메모라서 페이지 제목이 메모 제목이 된다
function put(editor, range, page, fresh, setTitle) {
  const nodes = fresh ? page.nodes : [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: page.title }] }, ...page.nodes];
  if (fresh) setTitle(page.title);
  editor.chain().insertContentAt(range, [...nodes, { type: 'paragraph' }]).setTextSelection(range.from + 1).scrollIntoView().run();
  if (page.cut) toast(NOTE);
}
// 빈 줄이면 그 줄 전체, 아니면 지금 문단 바로 아래
function spot(editor) {
  const { doc, selection } = editor.state, $p = doc.resolve(selection.to);
  if (!$p.depth) return { from: $p.pos, to: $p.pos };
  const at = $p.after(1); return $p.depth === 1 && $p.parent.type.name === 'paragraph' && !$p.parent.content.size ? { from: $p.before(1), to: at } : { from: at, to: at };
}

export function clipBox({ editor, title, setTitle }) {
  const url = h('input', { inputmode: 'url', placeholder: 'https://', 'aria-label': tr('웹페이지 주소'), autocapitalize: 'none', autocomplete: 'off' }), err = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'primary' }, tr('담기')), stop = new AbortController();
  const d = dialog(tr('웹페이지 담기'), h('form', { class: 'row', onsubmit: async (e) => {
    e.preventDefault(); if (go.disabled) return;
    const text = url.value.trim(), u = onlyUrl(/^https?:/i.test(text) ? text : 'https://' + text); err.textContent = '';
    if (!u) { err.textContent = tr('주소를 확인해 주세요.'); return; }
    go.disabled = true; go.textContent = tr('담는 중…');
    try {
      const page = await load(u, editor, stop.signal); if (stop.signal.aborted || editor.isDestroyed) return;
      d.close(); if (!editor.isEditable) return;
      put(editor, spot(editor), page, empty(editor) && !title().trim(), setTitle); editor.commands.focus();
    } catch (x) { if (!stop.signal.aborted) err.textContent = x.message; } finally { go.disabled = false; go.textContent = tr('담기'); }
  } }, url, go), err);
  d.addEventListener('close', () => stop.abort()); url.focus();
}

// make({ title, nodes }): 새 메모를 만들고 연다
export const Clip = Extension.create({
  name: 'clip',
  addOptions: () => ({ title: () => '', setTitle: () => {}, make: null }),
  addProseMirrorPlugins() {
    const editor = this.editor, opt = this.options; let open = null;
    const close = () => { if (!open) return; const o = open; open = null; o.stop.abort(); document.removeEventListener('pointerdown', o.out, true); o.list.onExit(); };
    const show = (url, from, to) => {
      close();
      const at = anchor(editor, from, to), stop = new AbortController(), list = popup({ label: tr('웹페이지 담기'), idle: true, row: (it) => [icon(it.icon), it.label] });
      const o = open = { stop, list, busy: false, out: (e) => { if (!e.target.closest('.slash')) close(); } };
      const clientRect = () => { const r = !editor.isDestroyed && at.range(); if (!r) return null; const a = editor.view.coordsAtPos(r.from), b = editor.view.coordsAtPos(r.to, -1); return new DOMRect(a.left, a.top, 1, b.bottom - a.top); };
      const fresh = editor.state.doc.textContent.length === to - from && editor.state.doc.childCount <= 2 && !opt.title().trim();
      const draw = (items) => ({ items, clientRect, command: run });
      async function run(it) {
        if (o.busy || !it.run) return;
        o.busy = true; list.onUpdate(draw([{ icon: 'globe', label: tr('담는 중…') }]));
        try {
          const page = await load(url, editor, stop.signal); if (open !== o || editor.isDestroyed) return;
          if (it.run === 'new') { await opt.make(page); if (open === o) close(); return; }
          const r = at.same() && at.range(); close();
          if (!r) { toast(tr('그 자리의 글이 바뀌어서 담지 못했어요.')); return; }
          const $p = editor.state.doc.resolve(r.from), last = $p.after(1) === editor.state.doc.content.size - 2 && !editor.state.doc.lastChild.content.size;   // 뒤에 빈 줄이 이미 있으면 함께 바꾼다
          put(editor, { from: $p.before(1), to: $p.after(1) + (last ? 2 : 0) }, page, fresh, opt.setTitle);
        } catch (e) { if (open === o) { close(); toast(e.message); } }
      }
      document.addEventListener('pointerdown', o.out, true);
      list.onStart(draw([{ icon: 'file', label: tr('본문 담기'), run: 'here' }, ...(fresh ? [] : [{ icon: 'plus', label: tr('새 메모로 담기'), run: 'new' }])]));
    };
    return [new Plugin({
      key: new PluginKey('clip'),
      props: {
        handlePaste: (view, e) => {
          const { selection: s } = view.state, url = onlyUrl(e.clipboardData && e.clipboardData.getData('text/plain'));
          if (!url || !editor.isEditable || !s.empty || s.$from.depth !== 1 || s.$from.parent.type.name !== 'paragraph' || s.$from.parent.content.size) return false;
          setTimeout(() => {   // 주소가 링크로 들어간 뒤에
            if (editor.isDestroyed) return; const $f = editor.state.selection.$from; if ($f.depth === 1 && onlyUrl($f.parent.textContent) === url) show(url, $f.start(), $f.end());
          });
          return false;
        },
        handleKeyDown: (_, e) => {
          if (!open) return false;
          if (e.key === 'Escape') { close(); return true; }
          if (!open.busy && open.list.onKeyDown({ event: e })) { e.preventDefault(); return true; }
          if (!open.busy && !/^(Shift|Control|Alt|Meta)$/.test(e.key)) close();
          return false;
        }
      },
      view: () => ({ destroy: close })
    })];
  }
});
