// AI 가 쓴 글로 새 메모를 만든다. 글은 화면에 있는 편집기의 문법으로 읽어서, 표와 수식이 메모에 넣을 때와 똑같이 된다.
import * as Y from 'yjs';
import { prosemirrorToYDoc } from '@tiptap/y-tiptap';
import { parseMd } from './editor.js';
import { toB64 } from './sync.js';

function encode(editor, list) {
  const tr = editor.state.tr;   // 빈 자리에 끼워 맞추는 계산만 하고 화면에는 반영하지 않는다
  tr.replaceWith(0, tr.doc.content.size, list.map((n) => editor.schema.nodeFromJSON(n))); tr.doc.check();
  const doc = prosemirrorToYDoc(tr.doc, 'default');
  try { return toB64(Y.encodeStateAsUpdate(doc)); } finally { doc.destroy(); }
}
// nodes: 글 대신 편집기 JSON(웹페이지 담기)
export async function makeNote({ editor, rpc, title, md = '', nodes }) {
  const data = nodes || md.trim() ? encode(editor, nodes || parseMd(editor, md)) : null, id = await rpc('create');
  try {
    if (data) await rpc('push', { p_note: id, p_data: data });
    await rpc('rename', { p_note: id, p_title: [...title].slice(0, 200).join('') });
    return id;
  } catch (e) {   // 빈 메모를 남기지 않는다
    await rpc('trash', { p_note: id, p_on: true }).then(() => rpc('delete', { p_note: id })).catch(() => {});
    throw e;
  }
}
