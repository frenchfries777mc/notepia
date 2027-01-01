// 메모 내보내기 창. 파일을 만드는 코드(dist/export.js)는 처음 내보낼 때만 불러온다.
import { tr, told, isTold } from './i18n.js';
import katex from 'katex';
import { DOMSerializer } from '@tiptap/pm/model';
import { h, dialog, toast, confirmBox } from './dom.js';
import { fileBlob } from './api.js';
import { picture } from './plot.js';
import { drawPicture } from './drawdata.js';
import { withResults } from './calc.js';
import { saveFile, openOutside } from './shell.js';

const KINDS = [['pdf', 'PDF'], ['docx', 'Word'], ['md', 'Markdown'], ['html', 'HTML'], ['txt', tr('텍스트')]];
let lib = null;
function maker() {
  if (!lib) lib = import(new URL('dist/export.js?v=' + EXPORT_VERSION, document.baseURI).href).catch(() => { lib = null; throw told(tr('내보내기를 불러오지 못했어요. 연결을 확인해 주세요.')); });
  return lib;
}
// 필기를 PDF 안에 그려 넣은 파일. marks 는 src/export/pdfmark.js
export const markedPdf = async (blob, marks) => (await maker()).markPdf(blob, marks);
export async function askUpdate() { if (await confirmBox(tr('앱 업데이트'), tr('내보내려면 새 버전이 필요해요.'), tr('받기'))) openOutside('https://github.com/frenchfries777mc/notepia/releases/latest'); }
// before: 본문 앞에 넣을 노드들(페이지의 속성), after: 본문 뒤에 넣을 노드들(데이터베이스 줄의 본문)
export function exportBox({ editor, title, before = [], after = [] }) {
  const state = h('p', { class: 'dim', role: 'status', hidden: true }, tr('만드는 중…'));
  let open = true;
  const run = async (kind) => {
    buttons.forEach((b) => { b.disabled = true; }); state.hidden = false;
    try {
      const { make } = await maker(), whole = before.length || after.length ? editor.schema.nodeFromJSON({ type: 'doc', content: [...before, ...editor.getJSON().content, ...after] }) : editor.state.doc, doc = withResults(whole).doc;
      const r = await make(kind, { katex, graph: picture, drawing: drawPicture, title, fileBlob, json: doc.toJSON(), dom: DOMSerializer.fromSchema(editor.schema).serializeFragment(doc.content), markdown: (json) => editor.markdown.serialize(json) });
      if (!open) return;
      const done = await saveFile(r.name, r.blob, (go) => {   // 홈 화면에 추가한 아이패드·아이폰: 공유 창은 누른 순간에만 열린다
        state.hidden = true; row.replaceChildren(h('button', { type: 'button', class: 'primary', onclick: go }, tr('저장')));
      });
      if (done === 'old') { d.close(); askUpdate(); return; }
      if (done) { d.close(); if (r.missing) toast(tr('사진 {0}장을 불러오지 못해 이름만 넣었어요.', r.missing)); }
    } catch (e) { console.warn(e); if (open) toast(isTold(e) ? e.message : tr('내보내지 못했어요.')); }
    if (open) { state.hidden = true; buttons.forEach((b) => { b.disabled = false; }); }
  };
  const buttons = KINDS.map(([kind, label]) => h('button', { type: 'button', onclick: () => run(kind) }, label));
  const row = h('div', { class: 'row' }, buttons), d = dialog(tr('내보내기'), row, state);
  d.addEventListener('close', () => { open = false; });
}
