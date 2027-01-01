// 메모 링크: "[[" 로 내 메모를 골라 넣는다. 문서에는 메모 번호만 두고, 제목은 보는 사람이 직접 받는다.
// 그래서 이름을 바꿔도 이어지고, 그 메모를 볼 수 없는 사람에게는 제목도 새지 않는다(권한은 DB 가 정한다).
import { tr } from './i18n.js';
import { Node } from '@tiptap/core';
import Suggestion, { exitSuggestion } from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import { h, icon, tap } from './dom.js';
import { rpc } from './api.js';
import { popup } from './popup.js';
import { jamo, rank } from './hangul.js';
import { webBase } from './shell.js';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { rowName } from './dbpages.js';

const KEEP_MS = 60000;
const listed = new Map(), others = new Map(), asking = new Set(), views = new Set();   // 목록에 있는 메모 / 목록에 없어 따로 물어본 메모(note 가 null 이면 볼 수 없음)
let notes = [], turn = 0;
export function setNotes(list) { notes = list; listed.clear(); list.forEach((n) => listed.set(n.id, n)); views.forEach((draw) => draw()); }
export function forgetNames() { turn++; others.clear(); asking.clear(); setNotes([]); }

const titled = (n) => n.title || tr('제목 없음');
const stateOf = (id) => (listed.has(id) ? { note: listed.get(id) } : others.get(id));
function nameOf(id) { const s = stateOf(id); return !s ? tr('메모') : s.note ? titled(s.note) : tr('볼 수 없는 메모'); }
async function look(id) {
  const s = others.get(id), t = turn;
  if (listed.has(id) || asking.has(id) || (s && Date.now() - s.at < KEEP_MS)) return;
  asking.add(id);
  let note;
  try { note = await rpc('info', { p_note: id }); } catch (e) { if (e.code !== 'notepia_not_found') { if (t === turn) asking.delete(id); return; } note = null; }   // 연결이 끊긴 것이면 다음에 다시 묻는다
  if (t !== turn) return;
  asking.delete(id); others.set(id, { note, at: Date.now() }); views.forEach((draw) => draw());
}

// row: 그 메모 속 데이터베이스의 줄(페이지). 줄의 이름은 서버가 모르므로 글에 함께 둔다(name). 같은 메모의 줄이면 지금 이름을 보인다
const hrefOf = ({ note, row }) => webBase + '#/n/' + note + (row ? '/' + row : '');
function aim(href) {
  const s = String(href || ''), m = /^#\/n\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/([\w-]{1,64}))?$/.exec(s.startsWith(webBase) ? s.slice(webBase.length) : s);
  return m ? { note: m[1], row: m[2] || null } : null;
}
const labelOf = (a) => (a.row ? a.name || tr('제목 없음') : nameOf(a.note));
// AI 가 돌려준 글 속의 메모 주소를 메모 링크로 바꾼다. 제목이 글로 박히지 않게
export function linkNotes(list) {
  const out = []; let before = null;
  for (const n of list) {
    const link = n.type === 'text' && (n.marks || []).find((m) => m.type === 'link'), to = link ? aim(link.attrs && link.attrs.href) : null, id = to && to.note + (to.row || '');
    if (!id) out.push(n.content ? { ...n, content: linkNotes(n.content) } : n);
    else if (id !== before) out.push({ type: 'noteLink', attrs: { ...to, ...(to.row && { name: n.text }) } });   // 한 링크가 굵은 글씨 때문에 나뉘어 와도 하나로
    before = id;
  }
  return out;
}

const key = new PluginKey('noteLink');
export const NoteLink = Node.create({
  name: 'noteLink', group: 'inline', inline: true, atom: true,
  addOptions: () => ({ here: null }),
  addAttributes: () => ({ note: { default: null, rendered: false }, row: { default: null, rendered: false }, name: { default: '', rendered: false } }),
  parseHTML: () => [{ tag: 'a[href]', priority: 100, getAttrs: (el) => { const to = aim(el.getAttribute('href')); return to ? { ...to, ...(to.row && { name: el.textContent.trim().slice(0, 200) }) } : false; } }],
  renderHTML: ({ node }) => ['a', { href: hrefOf(node.attrs) }, labelOf(node.attrs)],
  renderText: ({ node }) => labelOf(node.attrs),
  renderMarkdown: (n) => '[' + labelOf(n.attrs).replace(/[\\[\]]/g, '\\$&') + '](' + hrefOf(n.attrs) + ')',
  addNodeView() { const { here } = this.options; return ({ node, editor }) => {
    const { note: id, row } = node.attrs, name = h('span', {});
    const open = (e) => { if (e && (e.ctrlKey || e.metaKey || e.shiftKey)) return; if (e) e.preventDefault(); location.hash = '#/n/' + id + (row ? '/' + row : ''); };
    const dom = h('a', { class: 'note-link', href: hrefOf(node.attrs), draggable: 'false', contenteditable: 'false', ...tap(open) }, icon('file'), name);
    const draw = () => { const s = stateOf(id); const y = row && id === here && ySyncPluginKey.getState(editor.state); name.textContent = (y && y.doc && rowName(y.doc, row)) || labelOf(node.attrs); dom.classList.toggle('gone', !!s && !s.note); look(id); };
    views.add(draw); draw();
    return { dom, ignoreMutation: () => true, stopEvent: (e) => /^(mouse|touch|pointer|click|auxclick|drag)/.test(e.type), destroy: () => views.delete(draw) };
  }; },
  onBlur() { const s = key.getState(this.editor.state); if (s && s.active) exitSuggestion(this.editor.view, key); },
  addProseMirrorPlugins() {
    if (!this.editor.isEditable) return [];
    return [Suggestion({
      editor: this.editor, char: '[[', pluginKey: key, allowSpaces: true, allowedPrefixes: null,
      allow: ({ state, range }) => { const $p = state.doc.resolve(range.from + 1); return !$p.parent.type.spec.code && !$p.marks().some((m) => m.type.spec.code); },
      items: ({ query }) => {
        const q = query.replace(/\]{1,2}$/, '').trim(), hit = (t) => jamo(t).includes(jamo(q)) || rank(t, q) >= 0;
        return notes.filter((n) => n.id !== this.options.here && !n.trashed && !n.local && hit(titled(n))).slice(0, 50);
      },
      command: ({ editor, range, props }) => editor.chain().focus().insertContentAt(range, { type: 'noteLink', attrs: { note: props.id } }).run(),
      render: () => popup({ label: tr('메모 링크'), row: (n) => [h('span', { class: 'name' }, titled(n)), ...(n.owner ? [h('span', { class: 'dim' }, n.owner)] : [])] })
    })];
  }
});
