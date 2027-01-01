// 가져오기 화면: 파일을 고르면 들어 있는 글을 보여 주고, 고른 것을 새 메모로 만든다. 읽고 바꾸는 일은 이 기기에서만 하고 AI 는 쓰지 않는다.
import { tr, isTold } from './i18n.js';
import * as Y from 'yjs';
import { h, dialog, toast } from './dom.js';
import { upload, removeFiles, FILE_MAX } from './api.js';
import { makeEditor } from './editor.js';
import { encodeParts } from './newnote.js';
import { convert, gather } from './importfiles.js';

export const NOTE_MAX = 500;
const FORMATS = 'Notion (.zip), Word, Markdown, HTML, CSV';

// 메모에 바로 보일 수 있는 사진인지 내용의 첫머리로 확인한다. 아니면 PNG 로 바꿔 보고, 그것도 안 되면 파일로 넣는다
async function pictureFile({ name, blob }) {
  const s = String.fromCharCode(...new Uint8Array(await blob.slice(0, 12).arrayBuffer())), type = s.startsWith('\x89PNG') ? 'png' : s.startsWith('\xff\xd8') ? 'jpeg' : s.startsWith('GIF8') ? 'gif' : /^RIFF[\s\S]{4}WEBP/.test(s) ? 'webp' : null;
  if (type && blob.size <= FILE_MAX) return new File([blob], name, { type: 'image/' + type });
  const url = URL.createObjectURL(/\.svg$/i.test(name) ? new Blob([blob], { type: 'image/svg+xml' }) : blob), img = new Image();
  try {
    img.src = url; await img.decode(); const w = img.naturalWidth || 800, t = img.naturalHeight || 600, k = Math.min(type ? 1 : 2, 3000 / Math.max(w, t)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(t * k));
    const g = c.getContext('2d'); if (type) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } g.drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise((ok) => c.toBlob(ok, type ? 'image/jpeg' : 'image/png', 0.9)); c.width = c.height = 0;
    return out && out.size <= FILE_MAX ? new File([out], name.replace(/\.\w+$/, '') + (type ? '.jpg' : '.png'), { type: out.type }) : null;
  } catch (e) { return null; } finally { URL.revokeObjectURL(url); }
}

// o: { rpc, shelf, notes() 지금 목록, refresh(), open(번호) }
export function importBox(o, dropped) {
  let run = null, over = false;
  const body = h('div', { class: 'import' }), d = dialog(tr('가져오기'), body), picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { const list = [...picker.files]; picker.value = ''; if (list.length) read(list); } });
  d.append(picker);
  // 만드는 동안에는 바깥을 눌러도 닫히지 않는다. 닫기 단추와 Esc 는 그만두기다
  d.addEventListener('click', (e) => { if (run && (e.target === d || e.target.closest('.dlg-head button'))) { e.stopImmediatePropagation(); if (e.target !== d) run.stop = true; } }, true);
  d.addEventListener('cancel', (e) => { if (run) { e.preventDefault(); run.stop = true; } });
  d.addEventListener('close', () => { over = true; if (run) run.stop = true; });
  const start = (err) => body.replaceChildren(h('p', { class: 'dim' }, FORMATS), ...(err ? [h('p', { class: 'error', role: 'alert' }, err)] : []), h('div', { class: 'row end' }, h('button', { type: 'button', class: 'primary', onclick: () => picker.click() }, tr('파일 고르기'))));

  async function read(list) {
    body.replaceChildren(h('p', { class: 'dim', role: 'status' }, tr('읽는 중…')));
    try {
      const got = await gather(list); if (over) return;
      if (!got.pages.length) { start(tr('가져올 수 있는 글이 없어요.')); return; }
      if (got.pages.length === 1 && !got.skipped.length) make(got, got.pages); else choose(got);
    } catch (e) { if (!isTold(e)) console.error(e); if (!over) start(isTold(e) ? e.message : tr('파일을 읽지 못했어요.')); }
  }
  function choose(got) {
    const boxes = got.pages.map((p) => h('input', { type: 'checkbox', checked: true, onchange: () => draw() })), all = h('input', { type: 'checkbox', checked: true, onchange: () => { boxes.forEach((b) => { b.checked = all.checked; }); draw(); } });
    const err = h('p', { class: 'error', role: 'alert' }), go = h('button', { type: 'button', class: 'primary', onclick: () => make(got, got.pages.filter((_, i) => boxes[i].checked)) }), room = Math.max(0, NOTE_MAX - o.notes().filter((n) => n.role === 'owner').length);
    const draw = () => { const n = boxes.filter((b) => b.checked).length; all.checked = n === boxes.length; all.indeterminate = n > 0 && n < boxes.length; go.textContent = tr('메모 {0}개 가져오기', n); go.disabled = !n || n > room; err.textContent = n > room ? tr('메모는 휴지통까지 합쳐 500개까지 만들 수 있어요.') + ' ' + tr('{0}개까지 더 가져올 수 있어요.', room) : ''; };
    body.replaceChildren(h('label', { class: 'check' }, all, tr('모두 고르기')), h('div', { class: 'import-list' }, got.pages.map((p, i) => h('label', { class: 'check' }, boxes[i], h('span', { class: 'name' }, p.title || tr('제목 없음'))))),
      ...(got.skipped.length ? [h('p', { class: 'dim' }, tr('가져올 수 없는 파일: {0}', got.skipped.slice(0, 5).join(', ') + (got.skipped.length > 5 ? ' ' + tr('외 {0}개', got.skipped.length - 5) : '')))] : []), err, h('div', { class: 'row end' }, go));
    draw();
  }

  async function make(got, pages) {
    const me = run = { stop: false }, note = h('p', { class: 'dim', role: 'status' }), bar = h('progress', { max: String(pages.length), value: '0' }), failed = [], ids = new Map(); let done = 0, lost = 0, dead = 0, why = '';
    const tell = () => { note.textContent = me.stop ? tr('그만두는 중…') : tr('가져오는 중…') + ' ' + done + '/' + pages.length; bar.value = done; };
    body.replaceChildren(note, bar, h('div', { class: 'row end' }, h('button', { type: 'button', onclick: () => { me.stop = true; tell(); } }, tr('취소')))); tell();
    const warn = (e) => e.preventDefault(); window.addEventListener('beforeunload', warn);
    const doc = new Y.Doc(), editor = makeEditor({ element: h('div'), sync: { id: null, doc }, canEdit: false, bubble: h('div'), onMath() {}, onScan() {}, onAct() {}, onFiles() {} });
    const drop = async (id) => { await removeFiles(id).catch(() => {}); await o.rpc('trash', { p_note: id, p_on: true }).then(() => o.rpc('delete', { p_note: id })).catch(() => {}); };
    // 같은 일을 셋씩 나눠서. 그만두면 남은 것은 하지 않는다
    const each = async (list, fn) => { let i = 0, bad = null; const work = async () => { while (i < list.length && !me.stop && !bad) try { await fn(list[i++]); } catch (e) { bad = e; } }; await Promise.all([work(), work(), work()]); if (bad) throw bad; };
    const send = async (name, args) => { try { return await o.rpc(name, args); } catch (e) { if (e.code !== 'net' || name === 'create' || me.stop) throw e; await new Promise((r) => setTimeout(r, 1500)); return o.rpc(name, args); } };   // 잠깐 끊긴 것이면 한 번 더. 같은 변경을 두 번 올려도 결과는 같다

    async function one(p) {
      const id = ids.get(p);
      try {
        const r = await convert(p, { ...got, ids }, editor.schema), put = new Map();
        for (const [i, a] of r.files.entries()) {
          if (me.stop) return; let node = null;
          if (dead < 3) try {
            const blob = await a.blob(); let f = a.photo ? await pictureFile({ name: a.name, blob }) : null; const photo = !!f; if (!f && blob.size <= FILE_MAX) f = new File([blob], a.name);
            if (f) { let path; try { path = await upload(id, f); dead = 0; } catch (e) { await new Promise((ok) => setTimeout(ok, 1000)); try { path = await upload(id, f); } catch (x) { dead++; why = x.message; throw x; } } node = photo ? { type: 'photo', attrs: { path, name: a.name.replace(/\.(svg|bmp|avif|heic|heif|tiff?)$/i, '.png') } } : { type: 'attachment', attrs: { path, name: a.name, bytes: f.size } }; }
          } catch (e) { console.warn(e); }   // 저장 공간이 차서 거듭 실패하면 더 해 보지 않는다
          if (!node) { lost++; node = { type: 'paragraph', content: [{ type: 'text', text: '[' + (a.photo ? tr('사진') : tr('파일')) + ': ' + a.name + ']' }] }; }
          put.set('import:' + i, node);
        }
        if (me.stop) return;
        const fill = (n) => ((n.type === 'photo' || n.type === 'attachment') && put.has(n.attrs.path) ? put.get(n.attrs.path) : n.content || n.page ? { ...n, ...(n.content && { content: n.content.map(fill) }), ...(n.page && { page: fill(n.page) }) } : n);
        for (const data of encodeParts(editor, r.nodes.map(fill))) await send('push', { p_note: id, p_data: data });
        await send('rename', { p_note: id, p_title: [...r.title].slice(0, 200).join('') });
      } catch (e) { if (!isTold(e)) console.error(e); ids.delete(p); failed.push([p.title, isTold(e) ? e.message : tr('읽지 못했어요.')]); await drop(id); }
      done++; tell();
    }
    let error = null;
    try {
      await each(pages, async (p) => { ids.set(p, await o.rpc('create')); });   // 서로 잇는 링크에 번호가 있어야 해서 메모부터 만든다
      if (!me.stop && got.folder && pages.length > 1 && o.shelf.on) try { const folder = await o.rpc('folder', { p_id: null, p_name: [...got.folder].slice(0, 60).join('') }); await each([...ids.values()], (id) => o.rpc('put', { p_note: id, p_folder: folder })); } catch (e) { console.warn(e); }   // 폴더를 못 만들어도 메모는 가져온다
      await each([...pages].reverse(), one);   // 목록은 마지막에 고친 것이 위에 온다
    } catch (e) { error = e; me.stop = true; }
    if (me.stop) { note.textContent = tr('그만두는 중…'); const all = [...ids.values()]; me.stop = false; await each(all, drop); me.stop = true; }
    editor.destroy(); doc.destroy(); window.removeEventListener('beforeunload', warn); run = null;
    await o.refresh();
    if (error) { if (!over) start(isTold(error) ? error.message : tr('가져오지 못했어요.')); if (!isTold(error)) console.error(error); return; }
    if (me.stop) { d.close(); return; }
    const made = [...ids.values()];
    if (made.length === 1 && pages.length === 1) o.open(made[0]);
    if (!failed.length && !lost) { d.close(); if (pages.length > 1) toast(tr('메모 {0}개를 가져왔어요.', made.length)); return; }
    body.replaceChildren(h('p', { role: 'status' }, tr('메모 {0}개를 가져왔어요.', made.length)), ...(lost ? [h('p', {}, tr('사진과 파일 {0}개는 넣지 못해 이름만 남겼어요.', lost) + (why ? ' ' + why : ''))] : []),
      ...(failed.length ? [h('ul', { class: 'import-bad' }, failed.map(([t, e]) => h('li', {}, (t || tr('제목 없음')) + ': ' + e)))] : []), h('div', { class: 'row end' }, h('button', { type: 'button', class: 'primary', onclick: () => d.close() }, tr('닫기'))));
  }
  start(); if (dropped) read(dropped);
}
