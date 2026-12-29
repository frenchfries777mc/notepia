// AI 가 말한 대로 연 메모를 고친다. 메모를 덩어리(문단, 표, 목록, 사진…)로 나눠 번호를 붙여 보여 주고, 번호로 받은 일을 한 번에 적용한다.
// 답을 기다리는 동안 글이 바뀌어도 같은 덩어리를 찾고, 고칠 덩어리가 그 사이 바뀌었으면 아무것도 하지 않는다. 보통 편집과 똑같이 퍼지므로 권한은 DB 가 확인한다.
import { ySyncPluginKey, yUndoPluginKey } from '@tiptap/y-tiptap';
import { tr, told } from './i18n.js';
import { parseMd } from './editor.js';
import { fromGrid, gridOf } from './dbdata.js';
import { withResults } from './calc.js';

const CHANGED = tr('그 사이 글이 바뀌어서 고치지 않았어요. 다시 말해 주세요.');
const MEDIA = { photo: '사진', attachment: '파일', drawing: '그림' };
const blankP = (n) => n.type.name === 'paragraph' && !n.content.size;
const nameOf = (n) => (n.type.name === 'drawing' ? '손글씨' : n.attrs.name) || '이름 없음';
// 화면의 덩어리와 하나씩 짝이 되는 Yjs 덩어리. 빈 메모처럼 짝이 안 맞으면 null
function kids(editor) { const { type } = ySyncPluginKey.getState(editor.state); return type.length === editor.state.doc.childCount ? type.toArray() : null; }

// 덩어리마다 마크다운으로
export function blocksMd(editor, doc) { const md = []; withResults(doc, true).doc.forEach((n) => md.push(editor.markdown.serialize({ type: 'doc', content: [n.toJSON()] }).trim().replace(/^&nbsp;$/, '').replace(/⟦/g, '['))); return md; }
export function snapshot(editor) {
  const doc = editor.state.doc, md = blocksMd(editor, doc);
  const empty = doc.childCount === 1 && blankP(doc.firstChild);
  return { doc, md, els: kids(editor), text: empty ? '' : md.map((t, i) => '⟦' + (i + 1) + '⟧\n' + t).join('\n\n') + '\n\n⟦end⟧' };
}
// 고른 글이 걸친 덩어리 번호
export function blocksOf(doc, { from, to }) { const a = doc.resolve(from).index(0) + 1; return [a, Math.max(a, doc.resolve(Math.max(from, to - 1)).index(0) + 1)]; }

function mediaIn(node) { const out = []; node.descendants((n) => { if (MEDIA[n.type.name]) out.push(n); }); return out; }
const basesIn = (node) => { const out = []; node.descendants((n) => { if (n.type.name === 'database') out.push(n); }); return out; };
// 마크다운 → 노드. bases: { mine: 고치는 자리의 데이터베이스, all: 메모의 데이터베이스 }. 고친 표는 원래 것의 열 종류와 보기를 이어받고, 빠졌으면 끝에 남긴다. "[사진: 이름]" 줄은 메모에 있던 그 사진으로 되살리고, 고친 글에서 빠진 사진과 파일은 지우지 않고 끝에 남긴다
function toNodes(editor, md, all, mine, bases) {
  const free = [...bases.mine], heir = (title) => { const k = free.findIndex((n) => n.attrs.title === title), i = k < 0 && free.length === 1 ? 0 : k; return i >= 0 ? free.splice(i, 1)[0] : title ? bases.all.find((n) => n.attrs.title === title) : null; };
  const used = [], text = md.replace(/^[ \t]*\[(사진|파일|그림): (.+)\][ \t]*$/gm, (line, kind, name) => {
    const same = (n) => MEDIA[n.type.name] === kind && nameOf(n) === name, hit = mine.find((n) => same(n) && !used.includes(n)) || all.find((n) => same(n) && !used.includes(n)) || all.find(same);
    return hit ? '\n\nNPMEDIA' + (used.push(hit) - 1) + 'X\n\n' : line;
  }).replace(/\n{2,}(NPMEDIA\d+X)(?=\n)/g, '\n\n$1').replace(/(NPMEDIA\d+X)\n{2,}/g, '$1\n\n').trim();   // 빈 줄이 겹치면 빈 문단이 생긴다
  const back = (n) => (n.type === 'text' ? { ...n, text: n.text.replace(/NPMEDIA(\d+)X/g, (_, k) => '[' + MEDIA[used[k].type.name] + ': ' + nameOf(used[k]) + ']') } : n.content ? { ...n, content: n.content.map(back) } : n);
  const parsed = parseMd(editor, text, (title, head, body) => { const was = heir(title); return fromGrid(title, head, body, was && was.toJSON()); });
  if (bases.mine.length === 1 && free.length) { const k = parsed.findIndex((n) => n.type === 'table'); if (k >= 0) { const g = gridOf(parsed[k]); if (g.head.length) parsed[k] = fromGrid('', g.head, g.body, free.pop().toJSON()); } }   // 표시 줄을 빠뜨리고 표만 돌려줘도 데이터베이스로 남긴다
  const nodes = parsed.map((n) => {
    const m = n.type === 'paragraph' && n.content && n.content.length === 1 && /^NPMEDIA(\d+)X$/.exec(n.content[0].text || '');
    return m ? used[m[1]] : editor.schema.nodeFromJSON(back(n));
  });
  return [...nodes, ...free, ...mine.filter((n) => !used.includes(n))];
}

// ops: [{ k: 'add', after: 번호 | 'end', text } | { k: 'edit' | 'del', at: [처음, 끝] | 'sel', text } | { k: 'rename', text }]
// 다 되거나 하나도 안 된다. 돌려주는 함수를 부르면 되돌린다(그 뒤에 내가 또 고쳤으면 false)
export function applyOps({ editor, snap, sel, ops, title, setTitle }) {
  if (!editor.isEditable) throw told(tr('이 메모는 읽기만 할 수 있어요.'));
  const doc = editor.state.doc, now = kids(editor), same = doc.eq(snap.doc), starts = []; doc.forEach((_, at) => starts.push(at));
  const find = (i) => { const k = same ? i : snap.els && now ? now.indexOf(snap.els[i]) : -1; if (k < 0 || i >= snap.doc.childCount) throw told(CHANGED); return k; };
  const end = (k) => starts[k] + doc.child(k).nodeSize, ranges = [], adds = [];
  for (const o of ops) {
    if (o.k !== 'edit' && o.k !== 'del') continue;
    let from, to;
    if (o.at === 'sel') { const r = sel && sel.at.same() && sel.at.range(); if (!r) throw told(CHANGED); ({ from, to } = r); } else {
      const first = find(o.at[0] - 1);
      for (let i = o.at[0] - 1; i < o.at[1]; i++) { const k = find(i); if (k !== first + i - o.at[0] + 1 || !doc.child(k).eq(snap.doc.child(i))) throw told(CHANGED); }
      from = starts[first]; to = end(first + o.at[1] - o.at[0]);
    }
    if (!ranges.some((r) => from < r.to && to > r.from)) ranges.push({ from, to, o });
  }
  const all = mediaIn(doc), bases = basesIn(doc), size = doc.content.size;
  for (const o of ops) {
    if (o.k !== 'add') continue;
    let pos = o.after === 'end' ? size : o.after === 0 ? 0 : end(find(o.after - 1));
    const inside = ranges.find((r) => pos > r.from && pos < r.to);   // 지우거나 바꾸는 자리 한가운데면 그 뒤로
    if (inside) { const $p = doc.resolve(inside.to); pos = $p.depth ? $p.after(1) : inside.to; }
    adds.push({ pos, o });
  }
  const tr = editor.state.tr; let seen = null;
  const put = (from, to, nodes) => { tr.replaceWith(from, to, nodes); seen = seen == null ? from : Math.min(seen, from); };
  for (const { pos, o } of adds) { const nodes = toNodes(editor, o.text, all, [], { mine: [], all: bases }); if (nodes.length) put(tr.mapping.map(pos, 1), tr.mapping.map(pos, 1), nodes); }
  // 끝에 넣을 때는 끝에 있던 빈 줄을, 빈 메모에 넣을 때는 그 빈 줄을 없앤다
  if (tr.docChanged && (doc.childCount === 1 || adds.some((a) => a.pos === size))) { let k = doc.childCount; while (k > 0 && blankP(doc.child(k - 1))) k--; if (k < doc.childCount) ranges.push({ from: starts[k], to: size, o: { k: 'del' } }); }
  for (const { from: a, to: b, o } of ranges) {
    const from = tr.mapping.map(a, 1), to = tr.mapping.map(b, -1); if (from >= to) continue;
    let nodes = o.k === 'del' ? [] : toNodes(editor, o.text, all, mediaIn(doc.slice(a, b).content), { mine: basesIn(doc.slice(a, b).content), all: bases }); const $f = tr.doc.resolve(from);
    if (o.at === 'sel') {
      if (!nodes.length) { tr.deleteRange(from, to); seen = seen == null ? from : Math.min(seen, from); continue; }
      if (nodes.length === 1 && nodes[0].type.name === 'paragraph' && $f.sameParent(tr.doc.resolve(to))) nodes = nodes[0].content;
    } else if (!nodes.length && from === 0 && to === tr.doc.content.size) nodes = [editor.schema.nodes.paragraph.create()];
    put(from, to, nodes);
  }
  tr.doc.check();
  const um = tr.docChanged ? yUndoPluginKey.getState(editor.state).undoManager : null; let item = null;
  if (um) {   // 되돌리기 한 번에 통째로 돌아가게 앞뒤를 끊는다
    editor.view.dispatch(editor.state.tr);   // y-tiptap 은 연 뒤 첫 변경이 "모두 비우기"면 저장하지 않는다. 빈 변경을 먼저 보내면 저장한다
    um.stopCapturing(); editor.view.dispatch(tr.setMeta('ai', true)); um.stopCapturing(); item = um.undoStack.at(-1);
    const at = Math.min(seen || 0, editor.state.doc.content.size - 1), dom = editor.view.nodeDOM(editor.state.doc.resolve(Math.max(0, at)).depth ? editor.state.doc.resolve(at).before(1) : at); if (dom && dom.scrollIntoView) dom.scrollIntoView({ block: 'nearest' });
  }
  const name = ops.filter((o) => o.k === 'rename' && o.text).at(-1), was = title(); if (name) setTitle(name.text);
  return () => {
    if ((um && um.undoStack.at(-1) !== item) || (name && title() !== name.text)) return false;
    if (um) editor.commands.undo(); if (name) setTitle(was); return true;
  };
}

const KINDS = { add: '넣', edit: '고', rename: '고', del: '지' };
const kindOf = (ops) => { const s = new Set(ops.map((o) => KINDS[o.k])); return s.size === 1 ? [...s][0] : '고'; };
export const doneText = (ops) => ({ 넣: tr('메모에 넣었어요.'), 고: tr('메모를 고쳤어요.'), 지: tr('메모에서 지웠어요.') })[kindOf(ops)];
export const doText = (ops) => ({ 넣: tr('메모에 넣기'), 고: tr('메모 고치기'), 지: tr('지우기') })[kindOf(ops)];
// 아직 적용하지 않은 일을 대화창에 보여 줄 글
export function preview(ops, snap, sel) {
  return ops.map((o) => {
    if (o.k === 'rename') return tr('제목: {0}', o.text);
    if (o.k !== 'del') return o.text;
    const old = (o.at === 'sel' ? (sel ? sel.md : '') : snap.md.slice(o.at[0] - 1, o.at[1]).join('\n')).replace(/\s+/g, ' ').trim();
    return tr('지울 글: {0}', old.length > 200 ? old.slice(0, 200) + '…' : old || tr('빈 줄'));
  }).filter(Boolean).join('\n\n');
}
