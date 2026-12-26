// 편집기: Tiptap. 표, 수식(KaTeX), 할 일, 사진·파일, "/" 메뉴, 공동 편집 커서.
import { inApp, openOutside } from './shell.js';
import { Editor, Extension, Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Markdown } from '@tiptap/markdown';
import { BubbleMenuPlugin } from '@tiptap/extension-bubble-menu';
import Suggestion from '@tiptap/suggestion';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { ySyncPluginKey, absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from '@tiptap/y-tiptap';
import { h, icon, tap } from './dom.js';
import { fileUrl } from './api.js';
import { NoteLink, linkNotes } from './notelink.js';

const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const str = (name) => ({ default: '', parseHTML: (el) => el.getAttribute('data-' + name) || '', renderHTML: (a) => ({ ['data-' + name]: a[name] }) });

// 사진: 문서에는 저장소 경로만 두고, 보여 줄 때마다 권한을 확인한 임시 주소를 받는다
const Photo = Node.create({
  name: 'photo', group: 'block', atom: true, draggable: true,
  addOptions: () => ({ onScan: null }),
  addAttributes: () => ({ path: str('path'), name: str('name'), size: { ...str('size'), default: 'full' } }),
  parseHTML: () => [{ tag: 'figure[data-photo]' }],
  renderHTML: ({ HTMLAttributes }) => ['figure', mergeAttributes(HTMLAttributes, { 'data-photo': '' })],
  renderMarkdown: (n) => '[사진: ' + (n.attrs.name || '이름 없음') + ']',
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let cur = node;
      const img = h('img', { alt: node.attrs.name, draggable: 'false' });
      const set = (attrs) => editor.view.dispatch(editor.state.tr.setNodeMarkup(getPos(), undefined, { ...cur.attrs, ...attrs }));
      const bar = h('div', { class: 'photo-bar', contenteditable: 'false' },
        h('button', { type: 'button', ...tap(() => this.options.onScan(cur.attrs, () => getPos() + cur.nodeSize)) }, icon('scan'), '글자 읽기'),
        h('button', { type: 'button', class: 'edit-only', ...tap(() => set({ size: cur.attrs.size === 'full' ? 'half' : 'full' })) }, '크기 바꾸기'),
        h('button', { type: 'button', class: 'edit-only', ...tap(() => editor.view.dispatch(editor.state.tr.delete(getPos(), getPos() + cur.nodeSize))) }, '지우기'));
      const dom = h('figure', { class: 'photo', 'data-size': node.attrs.size }, img, bar);
      const load = () => fileUrl(cur.attrs.path).then((u) => { img.src = u; }, () => dom.classList.add('broken'));
      img.onerror = () => dom.classList.add('broken');
      load();
      return { dom, ignoreMutation: () => true, stopEvent: (e) => bar.contains(e.target),
        update(n) { if (n.type !== cur.type) return false; const moved = n.attrs.path !== cur.attrs.path; cur = n; dom.dataset.size = n.attrs.size; img.alt = n.attrs.name; if (moved) { dom.classList.remove('broken'); load(); } return true; } };
    };
  }
});
const Attachment = Node.create({
  name: 'attachment', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({ path: str('path'), name: str('name'), bytes: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-bytes')) || 0, renderHTML: (a) => ({ 'data-bytes': a.bytes }) } }),
  parseHTML: () => [{ tag: 'div[data-attachment]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-attachment': '' })],
  renderMarkdown: (n) => '[파일: ' + (n.attrs.name || '이름 없음') + ']',
  addNodeView: () => ({ node }) => {
    const open = async () => {
      if (inApp) { try { const u = new URL(await fileUrl(node.attrs.path)); u.searchParams.set('download', node.attrs.name); await openOutside(u.href); } catch (e) { dom.classList.add('broken'); } return; }
      const w = window.open('', '_blank');   // 누른 순간에 열어야 팝업으로 막히지 않는다
      try { const u = new URL(await fileUrl(node.attrs.path)); u.searchParams.set('download', node.attrs.name); w.opener = null; w.location = u.href; } catch (e) { if (w) w.close(); dom.classList.add('broken'); }
    };
    const dom = h('div', { class: 'attachment' }, h('button', { type: 'button', onclick: open }, icon('file'), h('span', { class: 'name' }, node.attrs.name || '파일'), h('span', { class: 'dim' }, sizeText(node.attrs.bytes))));
    return { dom, ignoreMutation: () => true };
  }
});

export const BLOCKS = [
  { id: 'p', label: '본문', key: 'text', run: (c) => c.setParagraph() },
  { id: 'h1', label: '제목 1', key: 'h1 heading', run: (c) => c.setHeading({ level: 1 }) },
  { id: 'h2', label: '제목 2', key: 'h2 heading', run: (c) => c.setHeading({ level: 2 }) },
  { id: 'h3', label: '제목 3', key: 'h3 heading', run: (c) => c.setHeading({ level: 3 }) },
  { id: 'ul', label: '글머리 목록', key: 'bullet list', run: (c) => c.toggleBulletList() },
  { id: 'ol', label: '번호 목록', key: 'number list', run: (c) => c.toggleOrderedList() },
  { id: 'todo', label: '할 일 목록', key: 'todo check', run: (c) => c.toggleTaskList() },
  { id: 'quote', label: '인용', key: 'quote', run: (c) => c.toggleBlockquote() },
  { id: 'code', label: '코드', key: 'code', run: (c) => c.toggleCodeBlock() },
  { id: 'table', label: '표', key: 'table', run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { id: 'math', label: '수식', key: 'math latex', act: 'math' },
  { id: 'file', label: '사진·파일', key: 'image photo file', act: 'file' },
  { id: 'note', label: '메모 링크', key: 'note link', run: (c) => c.insertContent('[[') },
  { id: 'hr', label: '구분선', key: 'line divider', run: (c) => c.setHorizontalRule() }
];

const Slash = Extension.create({
  name: 'slash',
  addOptions: () => ({ act: null }),
  addProseMirrorPlugins() {
    let box, items = [], at = 0, pick;
    const draw = (p) => {
      items = p.items; pick = p.command; at = Math.min(at, Math.max(0, items.length - 1));
      box.replaceChildren(...items.map((it, i) => h('button', { type: 'button', class: i === at ? 'on' : '', onmousedown: (e) => { e.preventDefault(); pick(it); } }, it.label)));
      box.hidden = !items.length;
      const r = p.clientRect && p.clientRect(); if (!r) return;
      box.style.left = Math.min(r.left, innerWidth - box.offsetWidth - 8) + 'px';
      box.style.top = (r.bottom + box.offsetHeight + 8 > innerHeight ? Math.max(8, r.top - box.offsetHeight - 6) : r.bottom + 6) + 'px';
    };
    return [Suggestion({
      editor: this.editor, char: '/', pluginKey: new PluginKey('slash'),
      allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name === 'paragraph',
      items: ({ query }) => BLOCKS.filter((b) => (b.label.replace(/\s/g, '') + ' ' + b.key).toLowerCase().includes(query.toLowerCase())),
      command: ({ editor, range, props }) => { const c = editor.chain().focus().deleteRange(range); if (props.act) { c.run(); this.options.act(props.act); } else props.run(c).run(); },
      render: () => ({
        onStart: (p) => { at = 0; box = h('div', { class: 'menu slash' }); document.body.append(box); draw(p); },
        onUpdate: draw,
        onKeyDown: ({ event }) => {
          if (!items.length) return false;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { at = (at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; [...box.children].forEach((b, i) => b.classList.toggle('on', i === at)); box.children[at].scrollIntoView({ block: 'nearest' }); return true; }
          if (event.key === 'Enter') { pick(items[at]); return true; }
          return false;
        },
        onExit: () => { if (box) box.remove(); }
      })
    })];
  }
});

// 커서 색: 전체는 단색이지만 사람 구분에는 색이 필요해서 채도가 낮은 색만 쓴다
const COLORS = ['#8a5a44', '#4c6b8a', '#5f7a4e', '#7d5a86', '#8a7a3c', '#3f7f7a'];
export const colorOf = (id) => COLORS[id % COLORS.length];

export function makeEditor({ element, sync, user, canEdit, bubble, onScan, onAct, onFiles, onMath }) {
  const math = { katexOptions: { throwOnError: false, maxSize: 20, maxExpand: 200 } };
  const editor = new Editor({
    element, editable: canEdit,
    extensions: [
      StarterKit.configure({ undoRedo: false, link: { openOnClick: !canEdit, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } } }),
      TableKit.configure({ table: { resizable: canEdit } }),
      TaskList, TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: canEdit ? '내용' : '' }),
      InlineMath.configure({ ...math, onClick: (node, pos) => onMath(node, pos) }),
      BlockMath.configure({ ...math, onClick: (node, pos) => onMath(node, pos) }),
      Photo.configure({ onScan }), Attachment, Markdown,
      Slash.configure({ act: onAct }), NoteLink.configure({ here: sync.id }),
      Collaboration.configure({ document: sync.doc }),
      ...(canEdit ? [CollaborationCaret.configure({ provider: sync, user: { name: user.name, uid: user.uid, color: colorOf(sync.doc.clientID) } })] : [])
    ],
    editorProps: {
      attributes: { 'aria-label': '메모 내용', spellcheck: 'false' },
      handlePaste: (_, e) => take(e, e.clipboardData),
      handleDrop: (view, e) => {
        if (!e.dataTransfer || !e.dataTransfer.files.length) return false;
        const p = view.posAtCoords({ left: e.clientX, top: e.clientY });
        return take(e, e.dataTransfer, p && p.pos);
      }
    }
  });
  function take(e, data, pos) {
    const files = data ? [...data.files] : [];
    if (!files.length || (data.getData('text/html') && pos == null)) return false;   // 워드·표계산에서 복사하면 글과 그림이 같이 오는데, 글을 쓴다
    e.preventDefault(); if (editor.isEditable) onFiles(files, pos); return true;
  }
  editor.registerPlugin(BubbleMenuPlugin({
    editor, element: bubble, pluginKey: 'ask', updateDelay: 120, options: { placement: 'top', offset: 8, flip: true, shift: { padding: 8 } },
    shouldShow: ({ state, from, to }) => from !== to && !state.selection.node && state.doc.textBetween(from, to, ' ').trim().length > 0
  }));
  return editor;
}

// ---- AI 가 쓰는 도우미 ----
export function selectionOf(editor, from, to) {
  const cut = editor.state.doc.cut(from, to);
  let media = false; cut.descendants((n) => { if (n.type.name === 'photo' || n.type.name === 'attachment') media = true; });
  return { md: editor.markdown.serialize(cut.toJSON()).trim(), media };
}
// 고른 자리를 기억한다. 답을 기다리는 동안 다른 사람이 글을 고쳐도 같은 글을 가리킨다
export function anchor(editor, from, to) {
  const rel = (p) => { const s = ySyncPluginKey.getState(editor.state); return absolutePositionToRelativePosition(p, s.type, s.binding.mapping); };
  const abs = (r) => { const s = ySyncPluginKey.getState(editor.state); return relativePositionToAbsolutePosition(s.doc, s.type, r, s.binding.mapping); };
  const a = rel(from), b = rel(to), before = editor.state.doc.cut(from, to).textContent;
  return {
    range() { const f = abs(a), t = abs(b); return f == null || t == null || f >= t ? null : { from: f, to: t }; },
    same() { const r = this.range(); return !!r && editor.state.doc.cut(r.from, r.to).textContent === before; }
  };
}
export function parseMd(editor, md) {
  const text = md.replace(/\\\[([\s\S]+?)\\\]/g, (_, x) => '\n$$' + x.trim() + '$$\n').replace(/\\\(([\s\S]+?)\\\)/g, (_, x) => '$' + x.trim() + '$');
  return linkNotes(editor.markdown.parse(text).content || []);
}
export function replaceWith(editor, range, md) {
  const nodes = parseMd(editor, md), $f = editor.state.doc.resolve(range.from), $t = editor.state.doc.resolve(range.to);
  const inline = nodes.length === 1 && nodes[0].type === 'paragraph' && $f.sameParent($t);
  return editor.chain().focus().insertContentAt(range, inline ? nodes[0].content || [] : nodes).run();
}
export function insertBelow(editor, pos, md) {
  const $p = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size));
  return editor.chain().focus().insertContentAt($p.depth ? $p.after(1) : $p.pos, parseMd(editor, md)).run();
}
