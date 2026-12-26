// 메모 링크: "[[" 로 내 메모를 골라 넣는다. 문서에는 메모 번호만 두고, 제목은 보는 사람이 직접 받는다.
// 그래서 이름을 바꿔도 이어지고, 그 메모를 볼 수 없는 사람에게는 제목도 새지 않는다(권한은 DB 가 정한다).
import { Node } from '@tiptap/core';
import Suggestion from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import { h, icon, tap } from './dom.js';
import { rpc } from './api.js';
import { webBase } from './shell.js';

const KEEP_MS = 60000;
const listed = new Map(), others = new Map(), asking = new Set(), views = new Set();   // 목록에 있는 메모 / 목록에 없어 따로 물어본 메모(note 가 null 이면 볼 수 없음)
let notes = [], turn = 0;
export function setNotes(list) { notes = list; listed.clear(); list.forEach((n) => listed.set(n.id, n)); views.forEach((draw) => draw()); }
export function forgetNames() { turn++; others.clear(); asking.clear(); setNotes([]); }

const titled = (n) => n.title || '제목 없음';
const stateOf = (id) => (listed.has(id) ? { note: listed.get(id) } : others.get(id));
function nameOf(id) { const s = stateOf(id); return !s ? '메모' : s.note ? titled(s.note) : '볼 수 없는 메모'; }
async function look(id) {
  const s = others.get(id), t = turn;
  if (listed.has(id) || asking.has(id) || (s && Date.now() - s.at < KEEP_MS)) return;
  asking.add(id);
  let note;
  try { note = await rpc('info', { p_note: id }); } catch (e) { if (e.code !== 'notepia_not_found') { if (t === turn) asking.delete(id); return; } note = null; }   // 연결이 끊긴 것이면 다음에 다시 묻는다
  if (t !== turn) return;
  asking.delete(id); others.set(id, { note, at: Date.now() }); views.forEach((draw) => draw());
}

const hrefOf = (id) => webBase + '#/n/' + id;
function idOf(href) {
  const s = String(href || ''), m = /^#\/n\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(s.startsWith(webBase) ? s.slice(webBase.length) : s);
  return m ? m[1] : null;
}
// AI 가 돌려준 글 속의 메모 주소를 메모 링크로 바꾼다. 제목이 글로 박히지 않게
export function linkNotes(list) {
  const out = []; let before = null;
  for (const n of list) {
    const link = n.type === 'text' && (n.marks || []).find((m) => m.type === 'link'), id = link ? idOf(link.attrs && link.attrs.href) : null;
    if (!id) out.push(n.content ? { ...n, content: linkNotes(n.content) } : n);
    else if (id !== before) out.push({ type: 'noteLink', attrs: { note: id } });   // 한 링크가 굵은 글씨 때문에 나뉘어 와도 하나로
    before = id;
  }
  return out;
}

const key = new PluginKey('noteLink');
export const NoteLink = Node.create({
  name: 'noteLink', group: 'inline', inline: true, atom: true,
  addOptions: () => ({ here: null }),
  addAttributes: () => ({ note: { default: null, rendered: false } }),
  parseHTML: () => [{ tag: 'a[href]', priority: 100, getAttrs: (el) => { const note = idOf(el.getAttribute('href')); return note ? { note } : false; } }],
  renderHTML: ({ node }) => ['a', { href: hrefOf(node.attrs.note) }, nameOf(node.attrs.note)],
  renderText: ({ node }) => nameOf(node.attrs.note),
  renderMarkdown: (n) => '[' + nameOf(n.attrs.note).replace(/[\\[\]]/g, '\\$&') + '](' + hrefOf(n.attrs.note) + ')',
  addNodeView: () => ({ node }) => {
    const id = node.attrs.note, name = h('span', {});
    const open = (e) => { if (e && (e.ctrlKey || e.metaKey || e.shiftKey)) return; if (e) e.preventDefault(); location.hash = '#/n/' + id; };
    const dom = h('a', { class: 'note-link', href: '#/n/' + id, draggable: 'false', contenteditable: 'false', ...tap(open) }, icon('file'), name);
    const draw = () => { const s = stateOf(id); name.textContent = nameOf(id); dom.classList.toggle('gone', !!s && !s.note); look(id); };
    views.add(draw); draw();
    return { dom, ignoreMutation: () => true, stopEvent: (e) => /^(mouse|touch|pointer|click|auxclick|drag)/.test(e.type), destroy: () => views.delete(draw) };
  },
  addProseMirrorPlugins() {
    if (!this.editor.isEditable) return [];
    let box, items = [], at = 0, pick;
    const mark = () => [...box.children].forEach((b, i) => b.classList.toggle('on', i === at));
    const draw = (p) => {
      if (p.loading) return;
      items = p.items; pick = p.command; at = 0;
      box.replaceChildren(...items.map((n) => h('button', { type: 'button', ...tap(() => pick(n)) }, h('span', { class: 'name' }, titled(n)), n.owner && h('span', { class: 'dim' }, n.owner))));
      box.hidden = !items.length; mark();
      const r = p.clientRect && p.clientRect(); if (!r) return;
      const vv = window.visualViewport, low = vv ? vv.offsetTop + vv.height : innerHeight;   // 자판이 올라와 있으면 그 위까지
      box.style.left = Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8)) + 'px';
      box.style.top = (r.bottom + box.offsetHeight + 8 > low ? Math.max(8, r.top - box.offsetHeight - 6) : r.bottom + 6) + 'px';
    };
    return [Suggestion({
      editor: this.editor, char: '[[', pluginKey: key, allowSpaces: true, allowedPrefixes: null,
      allow: ({ state, range }) => { const $p = state.doc.resolve(range.from + 1); return !$p.parent.type.spec.code && !$p.marks().some((m) => m.type.spec.code); },
      items: ({ query }) => { const q = query.replace(/\]{1,2}$/, '').normalize('NFC').trim().toLowerCase(); return notes.filter((n) => n.id !== this.options.here && !n.trashed && titled(n).normalize('NFC').toLowerCase().includes(q)).slice(0, 50); },
      command: ({ editor, range, props }) => editor.chain().focus().insertContentAt(range, { type: 'noteLink', attrs: { note: props.id } }).run(),
      render: () => ({
        onStart: (p) => { box = h('div', { class: 'menu slash note-pick', hidden: true }); items = []; document.body.append(box); draw(p); },
        onUpdate: draw,
        onKeyDown: ({ event }) => {
          if (!items.length) return false;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { at = (at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; mark(); box.children[at].scrollIntoView({ block: 'nearest' }); return true; }
          if (event.key === 'Enter' || event.key === 'Tab') { pick(items[at]); return true; }
          return false;
        },
        onExit: () => { if (box) box.remove(); items = []; }
      })
    })];
  }
});
