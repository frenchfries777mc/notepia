// 편집기: Tiptap. 표, 수식(KaTeX), 할 일, 사진·파일, "/" 메뉴, 공동 편집 커서.
import { tr } from './i18n.js';
import { inApp, openOutside } from './shell.js';
import { Editor, Extension, Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { InlineMath } from '@tiptap/extension-mathematics';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCaret from '@tiptap/extension-collaboration-caret';
import { Markdown } from '@tiptap/markdown';
import { BubbleMenuPlugin } from '@tiptap/extension-bubble-menu';
import Suggestion, { exitSuggestion } from '@tiptap/suggestion';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { ySyncPluginKey, absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from '@tiptap/y-tiptap';
import { relativePositionToJSON, createRelativePositionFromJSON } from 'yjs';
import { h, icon, tap } from './dom.js';
import { fileUrl } from './api.js';
import { NoteLink, linkNotes } from './notelink.js';
import { DatabaseKit } from './database.js';
import { drawingKit } from './draw.js';
import { takeMd, fromGrid } from './dbdata.js';
import { popup } from './popup.js';
import { rank } from './hangul.js';
import { photoUrl } from './offline.js';
import { Clip } from './clip.js';
import { MathBlock, GraphText } from './graph.js';
import { canRecord, isSound, soundBar } from './sound.js';
import { HtmlCode, htmlFile, htmlIn, htmlNode, isHtmlFile, pasteHtml } from './htmlview.js';
import { Calc, putCalc, startFormula, inFormula, withResults, untold } from './calc.js';
import { bare, shield } from './cells.js';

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
        h('button', { type: 'button', ...tap(() => this.options.onScan(cur.attrs, () => getPos() + cur.nodeSize)) }, icon('scan'), tr('글자 읽기')),
        h('button', { type: 'button', class: 'edit-only', ...tap(() => set({ size: cur.attrs.size === 'full' ? 'half' : 'full' })) }, tr('크기 바꾸기')),
        h('button', { type: 'button', class: 'edit-only', ...tap(() => editor.view.dispatch(editor.state.tr.delete(getPos(), getPos() + cur.nodeSize))) }, tr('지우기')));
      const dom = h('figure', { class: 'photo', 'data-broken': tr('사진을 볼 수 없어요'), 'data-size': node.attrs.size }, img, bar);
      const free = () => { if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src); };
      const load = () => photoUrl(cur.attrs.path).then((u) => { free(); img.src = u; }, () => dom.classList.add('broken'));
      img.onerror = () => dom.classList.add('broken');
      load();
      return { dom, ignoreMutation: () => true, stopEvent: (e) => bar.contains(e.target), destroy: free,
        update(n) { if (n.type !== cur.type) return false; const moved = n.attrs.path !== cur.attrs.path; cur = n; dom.dataset.size = n.attrs.size; img.alt = n.attrs.name; if (moved) { dom.classList.remove('broken'); load(); } return true; } };
    };
  }
});
const Attachment = Node.create({
  name: 'attachment', group: 'block', atom: true, draggable: true,
  addOptions: () => ({ onPdf: null }),   // PDF 는 앱 안에서 연다(pdfview.js)
  addAttributes: () => ({ path: str('path'), name: str('name'), bytes: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-bytes')) || 0, renderHTML: (a) => ({ 'data-bytes': a.bytes }) },
    secs: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-secs')) || 0, renderHTML: (a) => (a.secs ? { 'data-secs': a.secs } : {}) } }),   // 녹음의 길이. 새 노드로 만들면 옛 화면이 지워서 파일에 덧붙인다
  parseHTML: () => [{ tag: 'div[data-attachment]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-attachment': '' })],
  renderMarkdown: (n) => '[파일: ' + (n.attrs.name || '이름 없음') + ']',
  addNodeView() { const { onPdf } = this.options; return ({ node, editor, getPos }) => {
    let bad = () => dom.classList.add('broken');
    const open = async () => {
      if (onPdf && /\.pdf$/i.test(node.attrs.name) && !dom.closest('dialog')) { onPdf(node.attrs); return; }   // 이전 버전 창에서는 내려받는다
      if (inApp) { try { const u = new URL(await fileUrl(node.attrs.path)); u.searchParams.set('download', node.attrs.name); await openOutside(u.href); } catch (e) { bad(); } return; }
      const w = window.open('', '_blank');   // 누른 순간에 열어야 팝업으로 막히지 않는다
      try { const u = new URL(await fileUrl(node.attrs.path)); u.searchParams.set('download', node.attrs.name); w.opener = null; w.location = u.href; } catch (e) { if (w) w.close(); bad(); }
    };
    if (isSound(node.attrs)) {
      const s = soundBar(node.attrs, { open, remove: () => editor.view.dispatch(editor.state.tr.delete(getPos(), getPos() + node.nodeSize)) });
      bad = () => s.dom.classList.add('broken');
      return { dom: s.dom, destroy: s.destroy, ignoreMutation: () => true, stopEvent: (e) => !!e.target.closest && !!e.target.closest('button, input') };
    }
    const head = h('button', { type: 'button', onclick: open }, icon('file'), h('span', { class: 'name' }, node.attrs.name || tr('파일')), h('span', { class: 'dim' }, sizeText(node.attrs.bytes)));
    if (isHtmlFile(node.attrs.name)) {
      const v = htmlFile(node.attrs, { head, bad: () => bad(), remove: () => editor.view.dispatch(editor.state.tr.delete(getPos(), getPos() + node.nodeSize)) }); bad = () => v.dom.classList.add('broken');
      return { dom: v.dom, destroy: v.destroy, ignoreMutation: () => true, stopEvent: (e) => !!e.target.closest && !!e.target.closest('button') };
    }
    const dom = h('div', { class: 'attachment' }, head);
    return { dom, ignoreMutation: () => true };
  }; }
});

export const BLOCKS = [
  { id: 'table', label: tr('표'), icon: 'table', key: tr('테이블 table'), run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }) },
  { id: 'database', label: tr('데이터베이스'), icon: 'database', key: tr('보드 칸반 달력 캘린더 database db board kanban calendar'), run: (c) => c.insertDatabase() },
  { id: 'sum', label: tr('합계'), icon: 'plus', key: tr('더하기 sum total'), inTable: true, run: (c) => c.command(putCalc('합계')) },
  { id: 'avg', label: tr('평균'), icon: 'avg', key: tr('평균값 average avg mean'), inTable: true, run: (c) => c.command(putCalc('평균')) },
  { id: 'calc', label: tr('계산'), icon: 'calc', key: tr('계산식 곱하기 나누기 빼기 calculate formula'), inTable: true, run: (c) => c.command(startFormula()) },
  { id: 'math', label: tr('수식'), icon: 'math', key: tr('공식 수학 math latex'), act: 'math' },
  { id: 'graph', label: tr('그래프'), icon: 'graph', key: tr('함수 graph plot function'), act: 'graph' },
  { id: 'draw', label: tr('손글씨'), icon: 'pen', key: tr('그림 그리기 필기 펜 스케치 draw drawing handwriting pen sketch'), act: 'draw' },
  { id: 'file', label: tr('사진·파일'), icon: 'image', key: tr('파일 이미지 그림 첨부 image photo file'), act: 'file' },
  ...(canRecord ? [{ id: 'record', label: tr('녹음'), icon: 'mic', key: tr('마이크 음성 소리 record audio voice mic'), act: 'record' }] : []),
  { id: 'clip', label: tr('웹페이지'), icon: 'globe', key: tr('링크 주소 담기 스크랩 web link url clip'), act: 'clip' },
  { id: 'note', label: tr('메모 링크'), icon: 'file', key: tr('메모 연결 note link'), run: (c) => c.insertContent('[[') },
  { id: 'todo', label: tr('할 일 목록'), icon: 'todo', key: tr('체크리스트 체크박스 투두 todo checklist'), run: (c) => c.toggleTaskList() },
  { id: 'ul', label: tr('글머리 목록'), icon: 'list', key: tr('리스트 bullet list'), run: (c) => c.toggleBulletList() },
  { id: 'ol', label: tr('번호 목록'), icon: 'num', key: tr('리스트 number list'), run: (c) => c.toggleOrderedList() },
  { id: 'h1', label: tr('제목 1'), icon: 'h1', key: 'h1 heading', run: (c) => c.setHeading({ level: 1 }) },
  { id: 'h2', label: tr('제목 2'), icon: 'h2', key: 'h2 heading', run: (c) => c.setHeading({ level: 2 }) },
  { id: 'h3', label: tr('제목 3'), icon: 'h3', key: 'h3 heading', run: (c) => c.setHeading({ level: 3 }) },
  { id: 'p', label: tr('본문'), icon: 'text', key: tr('텍스트 text'), run: (c) => c.setParagraph() },
  { id: 'quote', label: tr('인용'), icon: 'quote', key: 'quote', run: (c) => c.toggleBlockquote() },
  { id: 'code', label: tr('코드'), icon: 'code', key: 'code', run: (c) => c.toggleCodeBlock() },
  { id: 'html', label: 'HTML', icon: 'html', key: tr('웹 코드 미리보기 html web page code preview'), run: (c) => c.setNode('codeBlock', { language: 'html' }) },
  { id: 'hr', label: tr('구분선'), icon: 'hr', key: tr('가로줄 line divider hr'), run: (c) => c.setHorizontalRule() }
];

const slashKey = new PluginKey('slash');
const Slash = Extension.create({
  name: 'slash',
  addOptions: () => ({ act: null }),
  onBlur() { const s = slashKey.getState(this.editor.state); if (s && s.active) exitSuggestion(this.editor.view, slashKey); },
  addProseMirrorPlugins() {
    return [Suggestion({
      editor: this.editor, char: '/', pluginKey: slashKey,
      allow: ({ state, range }) => state.doc.resolve(range.from).parent.type.name === 'paragraph' && !inFormula(state),
      items: ({ editor, query }) => BLOCKS.filter((b) => (this.options.act || !b.act) && ((b.id !== 'table' && !b.inTable) || editor.isActive('table') === !!b.inTable))
        .map((b) => [rank(b.label.replace(/\s/g, '') + ' ' + b.label + ' ' + b.key, query), b]).filter(([r]) => r >= 0).sort((x, y) => x[0] - y[0]).map(([, b]) => b),
      command: ({ editor, range, props }) => { const c = editor.chain().focus().deleteRange(range); if (props.act) { c.run(); this.options.act(props.act); } else props.run(c).run(); },
      render: () => popup({ label: tr('넣기'), row: (b) => [icon(b.icon), b.label] })
    })];
  }
});

// 커서 색: 전체는 단색이지만 사람 구분에는 색이 필요해서 채도가 낮은 색만 쓴다
const COLORS = ['#8a5a44', '#4c6b8a', '#5f7a4e', '#7d5a86', '#8a7a3c', '#3f7f7a'];
export const colorOf = (id) => COLORS[id % COLORS.length];

export function makeEditor({ element, sync, user, canEdit, bubble, onScan, onAct, onFiles, onMath, onPdf, clip, field = 'default', onRow }) {
  const math = { katexOptions: { throwOnError: false, maxSize: 20, maxExpand: 200 } };
  const editor = new Editor({
    element, editable: canEdit,
    extensions: [
      StarterKit.configure({ undoRedo: false, codeBlock: false, link: { openOnClick: !canEdit, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } } }),
      TableKit.configure({ table: { resizable: canEdit } }),
      HtmlCode, Calc, TaskList, TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: canEdit ? tr('내용') : '' }),
      InlineMath.configure({ ...math, onClick: (node, pos) => onMath(node, pos) }),
      MathBlock.configure({ ...math, onClick: (node, pos) => onMath(node, pos) }), GraphText,
      Photo.configure({ onScan }), Attachment.configure({ onPdf }), Markdown,
      ...DatabaseKit.map((x) => (x.name === 'database' ? x.configure({ onRow: onRow || null }) : x)), ...drawingKit({ onScan }), Slash.configure({ act: onAct || null }), NoteLink.configure({ here: sync.id }), ...(clip ? [Clip.configure(clip)] : []),
      Collaboration.configure({ document: sync.doc, field }),
      ...(canEdit ? [CollaborationCaret.configure({ provider: sync, user: { name: user.name, uid: user.uid, color: colorOf(sync.doc.clientID) } })] : [])
    ],
    editorProps: {
      attributes: { 'aria-label': tr('메모 내용'), spellcheck: 'false' },
      handlePaste: (_, e) => take(e, e.clipboardData) || pasteHtml(editor, e.clipboardData, onFiles),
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
  const told = withResults(editor.state.doc, true), cut = told.doc.cut(told.mapping.map(from, -1), told.mapping.map(to));
  let media = false; cut.descendants((n) => { if (n.type.name === 'photo' || n.type.name === 'attachment' || n.type.name === 'drawing') media = true; });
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
// 나중에 넣을 자리(녹음). 글로 남길 수 있어서 메모를 닫았다 열어도 찾는다. 빈 줄이면 그 앞, 아니면 그 덩어리 다음
export function markSpot(editor) {
  const s = ySyncPluginKey.getState(editor.state), $p = editor.state.selection.$from, top = $p.depth ? $p.before(1) : $p.pos;
  try { return { at: relativePositionToJSON(absolutePositionToRelativePosition(top, s.type, s.binding.mapping)), after: !($p.depth === 1 && $p.parent.type.name === 'paragraph' && !$p.parent.content.size) }; } catch (e) { console.warn(e); return null; }
}
export function findSpot(editor, mark) {
  if (!mark) return null; const s = ySyncPluginKey.getState(editor.state), doc = editor.state.doc;
  let at = null; try { at = relativePositionToAbsolutePosition(s.doc, s.type, createRelativePositionFromJSON(mark.at), s.binding.mapping); } catch (e) { console.warn(e); }
  if (at == null || at > doc.content.size) return null; const $p = doc.resolve(at), top = $p.depth ? $p.before(1) : at, n = doc.nodeAt(top); return mark.after && n ? top + n.nodeSize : top;
}
// 표 위에 [데이터베이스: 이름] 이 있으면 데이터베이스로. base(이름, 열 이름, 줄들): 원래 있던 것을 이어받게 할 때
export function parseMd(editor, md, base = fromGrid) {
  const whole = htmlIn(md); if (whole) return [htmlNode(whole)];
  // HTML 코드는 수식이나 표의 식으로 읽혀 바뀌지 않게 먼저 떼어 둔다
  const pages = [], safe = md.replace(/(^|\n)(`{3,})html?[ \t]*\n([\s\S]*?)(?:\n\2[ \t]*(?=\n|$)|$)/gi, (_, a, f, code) => '\n\nNPHTML' + (pages.push(code) - 1) + 'X\n\n'), cut = pages.length ? safe.replace(/\n*(NPHTML\d+X)\n*/g, '\n\n$1\n\n').replace(/(NPHTML\d+X)\n{3,}/g, '$1\n\n').trim() : md;
  const { text: rest, found } = takeMd(untold(cut)), text = shield(rest).replace(/\\\[([\s\S]+?)\\\]/g, (_, x) => '\n$$' + x.trim() + '$$\n').replace(/\\\(([\s\S]+?)\\\)/g, (_, x) => '$' + x.trim() + '$');
  return linkNotes(bare(editor.markdown.parse(text).content || [])).map((n) => { const p = pages.length && n.type === 'paragraph' && n.content && n.content.length === 1 && /^NPHTML(\d+)X$/.exec(n.content[0].text || ''); if (p && p[1] in pages) return htmlNode(pages[p[1]]); const m = found.length && n.type === 'paragraph' && n.content && n.content.length === 1 && /^NPDATA(\d+)X$/.exec(n.content[0].text || ''); return m && found[m[1]] ? base(...found[m[1]]) : n; });
}
export function insertBelow(editor, pos, md) {
  const $p = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size));
  return editor.chain().focus().insertContentAt($p.depth ? $p.after(1) : $p.pos, parseMd(editor, md)).run();
}
