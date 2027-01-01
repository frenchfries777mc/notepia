// 연결된 앱(커넥터)이 쓰는 메모 읽기·쓰기. 화면 없이 도는 서버(taloric 저장소의 worker/knowledge)에서 메모(Yjs)와 마크다운을 서로 바꾼다.
// `node server/build.mjs` 가 한 파일로 묶는다. 화면의 편집기(src/editor.js)와 노드 이름, 속성이 같아야 한다.
//
// 메모의 맨 바깥 줄(문단, 표, 목록 …)을 하나씩 비교해서 달라진 것만 바꾼다. 그래서 앱이 한 줄을 고쳐도 나머지 줄의 사진, 표 너비, 다른 사람이 쓰던 자리가 그대로다.
// 마크다운으로 적을 수 없는 것(사진, 파일, 앞으로 생길 블록)은 [Photo: 이름](notepia:block/번호) 한 줄로 주고, 그 줄이 돌아오면 원래 것을 그대로 둔다.
import * as Y from 'yjs';
import { toMd } from '../src/dbdata.js';
import { fragOf, kidsOf, nameOf, pageOf, pagesOf, rowsIn, withPages } from '../src/dbpages.js';
import { bare, shield } from '../src/cells.js';
import { getSchema, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics';
import { MarkdownManager } from '@tiptap/markdown';
import { yXmlFragmentToProsemirrorJSON, prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap';

const APP = 'https://notepia.frenchfries777.com/', BLOCK = 'notepia:block/', LABEL = { photo: 'Photo', attachment: 'File', database: 'Database', drawing: 'Drawing' };
const NoteLink = Node.create({
  name: 'noteLink', group: 'inline', inline: true, atom: true,
  addAttributes: () => ({ note: { default: null }, row: { default: null }, name: { default: '' } }), renderHTML: () => ['a'],
  renderMarkdown: (n) => '[' + (n.attrs.row ? String(n.attrs.name || 'Page').replace(/[\\[\]]/g, '\\$&') : 'Note') + '](' + APP + '#/n/' + n.attrs.note + (n.attrs.row ? '/' + n.attrs.row : '') + ')'
});
const extensions = [StarterKit.configure({ undoRedo: false }), TableKit, TaskList, TaskItem.configure({ nested: true }), InlineMath, BlockMath, NoteLink];
let kit = null;
const tools = () => (kit = kit || { schema: getSchema(extensions), md: new MarkdownManager({ extensions }) });

const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function toB64(u) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }

export const fresh = () => new Y.Doc();
// data: notepia_pull 이 준 { snapshot, updates }
export function open(data) {
  const doc = new Y.Doc();
  doc.transact(() => { for (const u of [data.snapshot, ...(data.updates || [])]) if (u) Y.applyUpdate(doc, fromB64(u)); });
  return doc;
}
const known = (n) => !!tools().schema.nodes[n.type] && (n.content || []).every((c) => c.type === 'text' || known(c));
const blockId = (el) => el._item.id.client + '-' + el._item.id.clock;
function blockMd(el, json) {
  if (json && known(json)) return tools().md.serialize({ type: 'doc', content: [json] }).trim();
  const type = el.nodeName, name = String((el.getAttribute && (el.getAttribute('name') || (type === 'database' && el.getAttribute('title')))) || '').replace(/[\\[\]\n]/g, ' ').trim();
  return '[' + (LABEL[type] || 'Block') + (name ? ': ' + name : '') + '](' + BLOCK + blockId(el) + ')';
}
function blocks(doc) {
  const frag = doc.getXmlFragment('default'), json = yXmlFragmentToProsemirrorJSON(frag).content || [];
  return frag.toArray().map((el, i) => ({ el, md: blockMd(el, json[i]) }));
}
const join = (list) => list.map((b) => b.md).filter(Boolean).join('\n\n');
export const markdown = (doc) => join(blocks(doc));
export const json = (doc) => ({ type: 'doc', content: yXmlFragmentToProsemirrorJSON(doc.getXmlFragment('default')).content || [] });
// 데이터베이스의 내용(읽기만). 메모의 글에는 [Database: 이름](notepia:block/번호) 한 줄로만 나온다
// 줄의 본문(페이지)은 표 아래에 줄 이름을 붙여 잇는다
export function databases(doc) {
  const seen = new Set(), walk = (frag) => { const list = yXmlFragmentToProsemirrorJSON(frag).content || []; return frag.toArray().flatMap((el, i) => (el.nodeName === 'database' && list[i] ? [BLOCK + blockId(el) + '\n' + toMd(list[i], LABEL.database), ...rowsIn({ content: [list[i]] }).flatMap(body)] : [])); };
  const body = (r) => { const id = r.row.attrs.id; if (seen.has(id) || !pageOf(doc, id)) return []; seen.add(id); const frag = fragOf(doc, id), list = yXmlFragmentToProsemirrorJSON(frag).content || []; return ['Page of the row "' + (nameOf(r) || '-') + '":\n' + join(frag.toArray().map((el, i) => ({ md: blockMd(el, list[i]) }))), ...walk(frag)]; };
  return walk(doc.getXmlFragment('default'));
}
// 찾기용 글: 꾸밈 없이 줄마다. 수식은 LaTeX, 사진과 파일은 이름으로
export function plain(doc) {
  let out = '';
  const walk = (n) => {
    const a = n.attrs || {};
    if (n.type === 'text') out += n.text; else if (n.type === 'hardBreak') out += '\n'; else if (n.type === 'inlineMath' || n.type === 'blockMath') out += a.graph || a.latex || ''; else if (n.type === 'dbCell') out += a.v || ''; else if (n.type === 'database') out += (a.title || '') + '\n'; else if (typeof a.name === 'string') out += a.name;
    kidsOf(n).forEach(walk);
    if (!['text', 'inlineMath', 'noteLink'].includes(n.type)) out += '\n';
  };
  withPages(json(doc), pagesOf(doc)).content.forEach(walk); return out;
}

// ---------- 쓰기 ----------
const noteOf = (href) => { const s = String(href || ''), m = /^#\/n\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?:\/([\w-]{1,64}))?$/.exec(s.startsWith(APP) ? s.slice(APP.length) : s); return m && { note: m[1], row: m[2] || null }; };
const linkOf = (n) => { const m = n.type === 'text' && (n.marks || []).find((x) => x.type === 'link'); return m && m.attrs ? m.attrs.href : null; };
function links(list) {   // 메모 주소는 메모 링크로
  const out = []; let before = null;
  for (const n of list) {
    const to = noteOf(linkOf(n)), id = to && to.note + (to.row || '');
    if (!id) out.push(n.content ? { ...n, content: links(n.content) } : n); else if (id !== before) out.push({ type: 'noteLink', attrs: { ...to, ...(to.row && { name: n.text }) } });
    before = id;
  }
  return out;
}
const safe = (href) => /^(https?:|mailto:|tel:)/i.test(String(href || '').trim());
const clean = (list) => list.map((n) => ({ ...n, ...(n.marks && { marks: n.marks.filter((m) => m.type !== 'link' || safe(m.attrs && m.attrs.href)) }), ...(n.content && { content: clean(n.content) }) }));
// 마크다운을 줄(블록)들로. 되돌아온 [..](notepia:block/번호) 는 { keep: 번호 }
function parse(text) {
  const src = shield(String(text).replace(/\r\n?/g, '\n')).replace(/\\\[([\s\S]+?)\\\]/g, (_, x) => '\n$$' + x.trim() + '$$\n').replace(/\\\(([\s\S]+?)\\\)/g, (_, x) => '$' + x.trim() + '$');
  const { md, schema } = tools(), out = [];
  for (const n of bare(md.parse(src).content || [])) {
    const kids = n.type === 'paragraph' ? n.content || [] : [], keeps = kids.map(linkOf).filter((x) => String(x || '').startsWith(BLOCK));
    if (keeps.length) { for (const k of new Set(keeps)) out.push({ keep: k.slice(BLOCK.length) }); continue; }
    const node = clean(links([n]))[0];
    schema.nodeFromJSON(node).check();
    out.push({ node, md: md.serialize({ type: 'doc', content: [node] }).trim() });
  }
  return out;
}
function build(nodes) {   // 새 줄들을 Yjs 조각으로
  const tmp = new Y.Doc(), frag = tmp.getXmlFragment('default');
  prosemirrorJSONToYXmlFragment(tools().schema, { type: 'doc', content: nodes }, frag);
  return frag.toArray().map((el) => el.clone());
}
function change(doc, fn) {
  const before = Y.encodeStateVector(doc); let hit = false;
  const seen = () => { hit = true; }; doc.on('update', seen); doc.transact(fn); doc.off('update', seen);
  return hit ? toB64(Y.encodeStateAsUpdate(doc, before)) : null;
}
export function append(doc, text) {
  const list = parse(text).filter((b) => b.node);
  return list.length ? change(doc, () => { const f = doc.getXmlFragment('default'); f.insert(f.length, build(list.map((b) => b.node))); }) : null;
}
// 앞뒤로 그대로인 줄은 다시 읽지 않는다(긴 메모에서 한 줄만 고쳤을 때 빠르게). 고친 곳에 붙은 줄은 하나씩 같이 읽는다. 목록처럼 앞줄과 이어질 수 있어서다
function changed(a, text, same) {
  let s = 0, e = 0, from = 0, to = text.length;
  while (s < a.length && text.startsWith(a[s].md + '\n\n', from)) from += a[s++].md.length + 2;
  while (e < a.length - s && to - a[a.length - 1 - e].md.length - 2 >= from && text.endsWith('\n\n' + a[a.length - 1 - e].md, to)) to -= a[a.length - 1 - e++].md.length + 2;
  if (s) from -= a[--s].md.length + 2;
  if (e) to += a[a.length - e--].md.length + 2;
  return [...a.slice(0, s).map(same), ...parse(text.slice(from, to)), ...a.slice(a.length - e).map(same)];
}
export function replace(doc, text) {
  const old = blocks(doc); if (join(old) === String(text).trim()) return null;
  const name = (b) => { const m = /\]\((notepia:block\/[0-9]+-[0-9]+)\)$/.exec(b.md); return m ? m[1] : b.md; }, key = (b) => b.same || (b.keep ? BLOCK + b.keep : b.md);
  const a = old.filter((b) => b.md), next = changed(a, String(text).replace(/\r\n?/g, '\n').trim(), (b) => ({ same: name(b) }));
  const ids = new Map(old.map((b) => [BLOCK + blockId(b.el), b]));
  for (const b of next) if (b.keep && !ids.has(key(b))) throw Object.assign(new Error('unknown block'), { code: 'unknown_block' });
  const A = a.map(name), B = next.map(key), keep = same(A, B), held = new Set(keep.map(([i]) => a[i]));
  return change(doc, () => {
    const frag = doc.getXmlFragment('default'), used = new Map(keep.map(([i, j]) => [j, a[i]]));
    const copies = next.map((b, j) => (used.has(j) ? null : b.keep ? ids.get(key(b)).el.clone() : null));   // 자리를 옮긴 사진은 지우기 전에 베껴 둔다
    let on = true;
    for (let i = 0; i < old.length; i++) { if (old[i].md) on = held.has(old[i]); old[i].stay = on; }   // 빈 줄은 앞줄을 따라간다
    for (let i = old.length - 1; i >= 0; i--) if (!old[i].stay) frag.delete(i, 1);
    let at = 0, run = [];
    const flush = () => { if (!run.length) return; const made = build(run.filter((r) => r.node).map((r) => r.node)); frag.insert(at, run.map((r) => r.copy || made.shift())); run = []; };
    next.forEach((b, j) => {
      const u = used.get(j);
      if (u) { flush(); at = frag.toArray().indexOf(u.el) + 1; } else run.push(copies[j] ? { copy: copies[j] } : { node: b.node });
    });
    flush();
  });
}
// 두 줄 목록에서 차례가 같은 짝들(가장 긴 공통 부분). 앞뒤로 같은 것을 먼저 떼어 내서 긴 메모의 한 줄 고치기는 바로 끝난다
function same(a, b) {
  const out = []; let s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) { out.push([s, s]); s++; }
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const n = a.length - s - e, m = b.length - s - e;
  if (n * m > 1e6) throw Object.assign(new Error('too many changes'), { code: 'too_big' });
  const t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[s + i] === b[s + j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) if (a[s + i] === b[s + j]) out.push([s + i++, s + j++]); else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++;
  for (let k = e; k > 0; k--) out.push([a.length - k, b.length - k]);
  return out;
}
