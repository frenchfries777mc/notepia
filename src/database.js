// 데이터베이스 노드. 자료와 계산은 dbdata.js, 화면은 dbview.js.
// 안에 든 노드의 차례를 가리지 않는다. 둘이 한꺼번에 열과 줄을 만들어 차례가 섞여도 문서 규칙에 어긋나 지워지는 일이 없게.
import { Node } from '@tiptap/core';
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { DatabaseView } from './dbview.js';
import { withResults } from './calc.js';
import { ySyncPluginKey } from '@tiptap/y-tiptap';
import { copyPage, pagesOf, putPage, fragOf, withPages, rowsIn } from './dbpages.js';
import { uid, read, renew, starter, fromGrid, gridOf, toGrid, toMd, linkOf } from './dbdata.js';

const attrs = (o) => () => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { default: v, rendered: false }]));
// 고를 수 있는 것으로 두어야 화살표가 데이터베이스를 건너뛰지 않고 통째로 고른다(틈 커서가 못 고르는 노드는 지나쳐 간다)
const inner = (name, content, a) => Node.create({ name, content, draggable: false, addAttributes: attrs(a), renderHTML: () => (content ? ['div', 0] : ['div']) });
const json = (el) => { try { return JSON.parse(el.getAttribute('data-database')); } catch (e) { return null; } };

const pasted = new Map();   // 붙여 넣는 줄들의 본문. 줄 번호 → JSON
const ydocOf = (editor) => { const s = editor && !editor.isDestroyed && editor.state && ySyncPluginKey.getState(editor.state); return (s && s.doc) || null; };

const Database = Node.create({
  name: 'database', group: 'block', content: '(dbField | dbView | dbRow)*', atom: true, isolating: true, draggable: false,
  addAttributes: attrs({ id: '', title: '' }),
  addOptions: () => ({ onRow: null }),   // 줄을 페이지로 열기(main.js)
  addStorage: () => ({ pages: null }),   // 이전 버전을 볼 때 그 버전의 본문들
  parseHTML: () => [{ tag: 'div[data-database]', priority: 100, getAttrs: (el) => { const j = json(el); return j && j.type === 'database' ? { title: read(j).title } : false; }, getContent: (el, schema) => {
    const j = json(el); for (const { row, page } of rowsIn(j)) if (page && row.attrs) try { schema.nodeFromJSON(page).check(); pasted.set(row.attrs.id, page); } catch (e) { console.warn(e); }
    return schema.nodeFromJSON(renew(j)).content;
  } }],
  // 다른 앱에 붙이거나 파일로 내보낼 때는 보통 표
  renderHTML({ node }) {
    const y = ydocOf(this.editor), j = node.toJSON(), { title, fields, head, body } = toGrid(j), line = (tag) => (r) => ['tr', {}, ...r.map((t, i) => { const url = tag === 'td' && fields[i].type === 'url' && linkOf(t); return [tag, {}, ['p', {}, ...(url ? [['a', { href: url }, t]] : t ? [t] : [])]]; })];
    return ['div', { 'data-database': JSON.stringify(y ? withPages(j, pagesOf(y)) : j) }, ...(title ? [['p', {}, ['strong', {}, title]]] : []), ...(head.length ? [['table', {}, ['tbody', {}, line('th')(head), ...body.map(line('td'))]]] : [])];
  },
  renderText: ({ node }) => { const { title, head, body } = toGrid(node.toJSON()); return [title, ...[head, ...body].map((r) => r.join('\t'))].filter(Boolean).join('\n'); },
  renderMarkdown: (n) => toMd(n),
  addNodeView() { return (props) => new DatabaseView({ ...props, onRow: this.options.onRow }); },
  // 붙여 넣은 데이터베이스: 같은 줄이 이미 있으면 새 번호를 주어 본문이 따로 놀게 하고, 다른 메모에서 온 본문은 함께 넣는다
  addProseMirrorPlugins() {
    const { editor } = this; return [new Plugin({ appendTransaction: (trs, old, state) => {
      if (!trs.some((t) => t.docChanged) || trs.some((t) => { const m = t.getMeta(ySyncPluginKey); return m && m.isChangeOrigin; })) return null;
      const list = (doc) => { const out = []; doc.descendants((n, pos) => { if (n.type.name === 'database') out.push([n, pos]); return n.type.name !== 'database' && !n.isTextblock; }); return out; }, now = list(state.doc); if (!now.length) return null;
      const was = new Set(list(old.doc).map(([n]) => n.attrs.id)), fresh = now.filter(([n]) => !was.has(n.attrs.id)), y = ydocOf(editor); if (!fresh.length || !y) return null;
      const used = new Set(now.filter(([n]) => was.has(n.attrs.id)).flatMap(([n]) => read(n).rows.map((r) => r.id))), t = state.tr;
      for (const [n, pos] of fresh) n.forEach((r, at) => {
        if (r.type.name !== 'dbRow') return; let { id } = r.attrs; const from = id;
        if (used.has(id)) { id = uid(); t.setNodeAttribute(pos + 1 + at, 'id', id); copyPage(y, from, id); }
        used.add(id); const page = pasted.get(from); if (page && !fragOf(y, id).length) putPage(state.schema, y, id, page);
      });
      pasted.clear(); return t.docChanged ? t : null;
    } })];
  },
  addCommands: () => ({
    // 목록이나 표 안에서 부르면 그 아래에 넣는다
    insertDatabase: () => ({ tr, dispatch }) => {
      const { $from } = tr.selection, blank = $from.depth === 1 && $from.parent.type.name === 'paragraph' && !$from.parent.content.size;
      if (!dispatch) return true;
      const from = blank ? $from.before(1) : $from.depth ? $from.after(1) : tr.selection.to, to = blank ? $from.after(1) : from, node = tr.doc.type.schema.nodeFromJSON(starter());
      tr.replaceWith(from, to, node); const end = from + node.nodeSize; if (end >= tr.doc.content.size) tr.insert(end, tr.doc.type.schema.nodes.paragraph.create());
      tr.setSelection(TextSelection.near(tr.doc.resolve(end + 1))); return true;
    },
    // 커서가 있는 보통 표를 데이터베이스로. 합계 식은 답으로 굳히고, 표 안의 사진과 파일은 아래에 남긴다
    tableToDatabase: () => ({ tr, dispatch }) => {
      const { $from } = tr.selection; let d = $from.depth; while (d > 0 && $from.node(d).type.name !== 'table') d--; if (!d) return false;
      if (!dispatch) return true;
      const told = withResults(tr.doc), table = told.doc.nodeAt(told.mapping.map($from.before(d), -1)), { head, body } = gridOf(table.toJSON()), left = []; table.descendants((n) => { if (n.type.name === 'photo' || n.type.name === 'attachment' || n.type.name === 'database') { left.push(n); return false; } });
      const nodes = [tr.doc.type.schema.nodeFromJSON(fromGrid('', head, body)), ...left], from = $from.before(d); tr.replaceWith(from, $from.after(d), nodes);
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, from + nodes.reduce((a, n) => a + n.nodeSize, 0))))); return true;
    }
  })
});
export const DatabaseKit = [
  Database, inner('dbField', '', { id: '', at: 0, name: '', type: 'text', w: 0, options: '' }), inner('dbView', '', { id: '', at: 0, name: '', kind: 'table', group: '', date: '', any: '', sort: '', filters: '', hide: '' }),
  inner('dbRow', 'dbCell*', { id: '', at: 0 }), inner('dbCell', '', { f: '', v: '' })
];
