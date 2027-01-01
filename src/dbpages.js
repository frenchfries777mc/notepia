// 데이터베이스 줄의 본문(페이지). 메모 문서(Yjs) 안에 줄마다 따로 둔다: 'page:<줄 번호>' 라는 글 하나. 처음 쓸 때 생긴다.
// 데이터베이스 노드의 안이 아니라 밖에 둬서, 아직 새로 고치지 않은 화면이 메모를 고쳐도 지워지지 않는다. 공유, 잠금, 휴지통, 기기 저장, 실시간은 메모와 같다.
// 글을 밖으로 낼 때(찾기, AI, 이전 버전, 복사)는 dbRow 의 JSON 에 page 를 붙인다. 편집기는 모르는 이름이라 그냥 지나친다.
import * as Y from 'yjs';
import { yXmlFragmentToProsemirrorJSON, prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap';

const PRE = 'page:', GONE = 'pagesGone', KEEP_MS = 7 * 86400000;
export const fieldOf = (row) => (row ? PRE + row : 'default');
export const rowOfField = (field) => (field && field.startsWith(PRE) ? field.slice(PRE.length) : null);
export const okRow = (row) => typeof row === 'string' && /^[\w-]{1,64}$/.test(row);
export const fragOf = (ydoc, row) => ydoc.getXmlFragment(PRE + row);
const blankDoc = (list) => !list.length || (list.length === 1 && list[0].type === 'paragraph' && !(list[0].content && list[0].content.length));

export function pageOf(ydoc, row) {
  if (!ydoc.share.has(PRE + row)) return null;
  const list = yXmlFragmentToProsemirrorJSON(fragOf(ydoc, row)).content || []; return blankDoc(list) ? null : { type: 'doc', content: list };
}
// 줄 번호 → 본문. 빈 것은 뺀다
export function pagesOf(ydoc) {
  const out = new Map(); for (const k of [...ydoc.share.keys()]) if (k.startsWith(PRE)) { const p = pageOf(ydoc, k.slice(PRE.length)); if (p) out.set(k.slice(PRE.length), p); } return out;
}
// 본문 속의 데이터베이스에도 줄과 본문이 있을 수 있어서 안으로 들어가며 붙인다
export function withPages(json, pages) {
  if (!pages.size) return json;
  const seen = new Set(), walk = (n) => {
    if (n.type !== 'dbRow') return n.content ? { ...n, content: n.content.map(walk) } : n;
    const id = n.attrs && n.attrs.id; if (!pages.has(id) || seen.has(id)) return n;
    seen.add(id); return { ...n, page: walk(pages.get(id)) };
  };
  return walk(json);
}
// 문서에 든 줄들: [{ db, row, page }]. db 와 row 는 노드의 JSON
export function rowsIn(json) {
  const out = [], walk = (n) => { if (n.type !== 'database') { (n.content || []).forEach(walk); return; } for (const r of n.content || []) if (r.type === 'dbRow') { out.push({ db: n, row: r, page: r.page || null }); if (r.page) walk(r.page); } }; walk(json); return out;
}
// 그 줄이 든 글의 이름('default' 또는 다른 줄의 본문). 없으면 null
export function homeOf(ydoc, row) {
  const has = (el) => el.toArray().some((x) => x instanceof Y.XmlElement && (x.nodeName === 'dbRow' ? x.getAttribute('id') === row : x.nodeName !== 'dbField' && x.nodeName !== 'dbView' && has(x)));
  return ['default', ...[...ydoc.share.keys()].filter((k) => k.startsWith(PRE) && k !== PRE + row)].find((k) => has(ydoc.getXmlFragment(k))) || null;
}
// 첫 열이 그 줄의 이름
export function nameOf({ db, row }) {
  let f = null; for (const n of db.content || []) if (n.type === 'dbField' && (!f || Number(n.attrs.at) < Number(f.attrs.at))) f = n;
  const c = f && (row.content || []).find((x) => x.type === 'dbCell' && x.attrs.f === f.attrs.id); return String((c && c.attrs.v) || '').replace(/\s+/g, ' ').trim();
}
// 그 줄의 지금 이름
export function rowName(ydoc, row) {
  const home = homeOf(ydoc, row), hit = home && rowsIn(yXmlFragmentToProsemirrorJSON(ydoc.getXmlFragment(home))).find((r) => r.row.attrs.id === row); return hit ? nameOf(hit) : '';
}
// 문서의 노드나 JSON 을 훑을 때 본문까지 들어간다
export const kidsOf = (n) => (n.page ? [...(n.content || []), n.page] : n.content || []);

export function putPage(schema, ydoc, row, json) { prosemirrorJSONToYXmlFragment(schema, json || { type: 'doc', content: [{ type: 'paragraph' }] }, fragOf(ydoc, row)); }
export function copyPage(ydoc, from, to) { if (from === to || !ydoc.share.has(PRE + from)) return; const a = fragOf(ydoc, from), b = fragOf(ydoc, to); if (!b.length && a.length) ydoc.transact(() => b.insert(0, a.toArray().map((x) => x.clone()))); }

// 지운 줄의 본문은 되돌릴 수 있게 한동안 두었다가 치운다. 고친 메모를 닫을 때만 부른다
export function tidy(ydoc, json, now = Date.now()) {
  const live = new Set(rowsIn(json).map((r) => r.row.attrs.id)), gone = ydoc.getMap(GONE);
  ydoc.transact(() => {
    for (const k of [...ydoc.share.keys()]) {
      if (!k.startsWith(PRE)) continue; const id = k.slice(PRE.length), at = gone.get(id);
      if (live.has(id)) { if (at !== undefined) gone.delete(id); continue; }
      const f = fragOf(ydoc, id); if (!f.length) { if (at !== undefined) gone.delete(id); continue; }
      if (typeof at !== 'number') gone.set(id, now); else if (now - at > KEEP_MS) { f.delete(0, f.length); gone.delete(id); }
    }
  });
}

// AI 에게 줄 글. 표에는 본문이 없으므로 끝에 이어 붙인다. room: 글자 수. 넘으면 나머지는 이름만
export function pagesMd(json, toMd, room = Infinity) {
  const list = rowsIn(json).filter((r) => r.page); if (!list.length) return '';
  let out = '', left = 0; const names = [];
  for (const r of list) { const t = '# ' + (nameOf(r) || '-') + '\n' + toMd(r.page).trim() + '\n\n'; if (out.length + t.length > room) { left++; if (names.length < 40) names.push(nameOf(r) || '-'); } else out += t; }
  return '\n\n(Pages of the database rows above. Read-only here: to change one, the user opens that row. Headings below are row names.)\n\n' + out + (left ? '(' + left + ' more pages not shown: ' + names.join(', ') + '. Look them up with find or open.)' : '');
}
export const rootOf = (type) => { let t = type; while (t._item) t = t._item.parent; try { return Y.findRootTypeKey(t); } catch (e) { return null; } };
