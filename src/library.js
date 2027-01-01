// AI 가 보는 메모 전체. 내가 열 수 있는 메모(내 메모와 공유받은 메모)만 있고, 권한은 읽을 때마다 DB 가 다시 확인한다.
// AI 가 답 대신 <look>find 낱말</look> 처럼 쓰면 여기서 찾아 돌려준다. 읽은 글은 이 탭의 메모리에만 두고, 메모가 바뀌었을 때만 다시 읽는다.
import { tr } from './i18n.js';
import { drawPicture, drawingKey } from './drawdata.js';
import * as Y from 'yjs';
import { yDocToProsemirrorJSON } from '@tiptap/y-tiptap';
import { fromB64 } from './sync.js';
import { fileBlob } from './api.js';
import { fileText, pdfPages } from './files.js';
import { kidsOf, pagesMd, pagesOf, withPages } from './dbpages.js';
import { bytes, parts, see, unlabel } from './ai.js';

const PAGE = 60, HITS = 8;
const texts = new Map(), files = new Map(), asked = new Map();   // 메모 번호 → { at, md, files } / 파일 경로 → 읽은 글 / 사진 경로 → 그때 질문. 로그인한 사람이 바뀌면 비운다
export function forget() { texts.clear(); files.clear(); asked.clear(); }

// 문서 속 사진과 파일, 나온 순서대로
export function filesIn(json) {
  const out = [], walk = (n) => { if ((n.type === 'photo' || n.type === 'attachment') && n.attrs && n.attrs.path) out.push({ photo: n.type === 'photo', path: n.attrs.path, name: String(n.attrs.name || tr('이름 없음')) }); kidsOf(n).forEach(walk); };
  walk(json); return out;
}
// AI 가 볼 수 있는 것: 사진과 파일, 그리고 손글씨(그림으로 바꿔 보여 준다)
export function mediaIn(json) {
  const out = filesIn(json), walk = (n) => { if (n.type === 'drawing' && n.content && n.content.length) out.push({ photo: true, drawing: n, path: drawingKey(n), name: tr('손글씨') }); kidsOf(n).forEach(walk); };
  walk(json); return out;
}
const day = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? '' : d.toLocaleDateString('sv-SE'); };
const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// 저장된 메모 하나를 문서로
export async function readDoc(rpc, id) {
  const r = await rpc('pull', { p_note: id, p_after: 0 }), doc = new Y.Doc();
  try {
    Y.transact(doc, () => { if (r.snapshot) Y.applyUpdate(doc, fromB64(r.snapshot)); r.updates.forEach((u) => Y.applyUpdate(doc, fromB64(u))); });
    return withPages(yDocToProsemirrorJSON(doc, 'default'), pagesOf(doc));
  } finally { doc.destroy(); }
}

export class Library {
  // here: { id, json(), md(), title() } 지금 연 메모. toMd: 문서 → 마크다운. edit(메모, 번호): 열지 않은 메모를 고치는 것(other.js)
  constructor({ rpc, here, toMd, edit }) { Object.assign(this, { rpc, here, toMd, edit, notes: [], others: new Map() }); }
  // 이 질문 동안 메모마다 하나
  other(k) { const n = this.notes[k - 1]; if (n && !this.others.has(n.id)) this.others.set(n.id, Object.assign(this.edit(n, k), { date: day(n.updated_at) })); return n ? this.others.get(n.id) : null; }
  async refresh(question) {
    this.question = question; this.others = new Map();
    this.broken = false;   // 목록을 못 받아도 연 메모에 대한 답은 한다
    try { this.notes = (await this.rpc('list')).filter((n) => !n.trashed && n.id !== this.here.id); this.shut = this.notes.filter((n) => n.locked).length; this.notes = this.notes.filter((n) => !n.locked); } catch (e) { this.broken = true; this.notes = []; }
  }
  line(n, i) {
    return (i + 1) + '. ' + (one(n.title).slice(0, 80) || '(' + tr('제목 없음') + ')') + ' | ' + day(n.updated_at) + (n.owner ? ' | from ' + one(n.owner) + (n.role === 'view' ? ', read-only' : '') : n.shared ? ' | shared' : '') + (n.is_public ? ' | public' : '');
  }
  // 최근에 고친 순서로 자리가 되는 만큼. 나머지는 list 로 본다
  index(max) {
    let out = '', k = 0;
    for (; k < this.notes.length; k++) { const l = this.line(this.notes[k], k) + '\n'; if (bytes(out + l) > max) break; out += l; }
    return { text: out, shown: k, total: this.notes.length, broken: this.broken, shut: this.shut };
  }
  async read(n) {
    const hit = texts.get(n.id);
    if (hit && hit.at === n.updated_at) return hit;
    const json = await readDoc(this.rpc, n.id), v = { at: n.updated_at, md: json.content && json.content.length ? (this.toMd(json) + pagesMd(json, this.toMd)).trim() : '', files: mediaIn(json) };
    texts.set(n.id, v); return v;
  }
  // 0 은 지금 연 메모. 화면에 있는 그대로 읽는다
  // 고칠 수 있는 메모를 열 때(edit)는 고칠 자리를 말할 수 있게 덩어리 번호를 붙인다
  async note(k, edit) {
    if (k === 0) return { title: this.here.title(), md: this.here.md(), files: mediaIn(this.here.json()), date: '' };
    const n = this.notes[k - 1];
    if (n && edit && n.role !== 'view') try { const o = await this.other(k).load(); return { md: o.text, files: mediaIn(o.whole), title: n.title, date: day(n.updated_at), owner: n.owner, id: n.id, role: n.role }; } catch (e) { if (!e.told) throw e; }   // 이 화면이 모르는 덩어리가 있으면 읽기만 한다
    return n ? { ...(await this.read(n)), title: n.title, date: day(n.updated_at), owner: n.owner, id: n.id, role: n.role } : null;
  }
  fileList(k, list) { return list.map((f, i) => k + '.' + (i + 1) + ' ' + (f.photo ? 'photo' : 'file') + ' "' + one(f.name).slice(0, 80) + '"').join('; '); }

  async run({ kind, arg }, signal) {
    const [, num, sub, part, from, again] = /^(\d+)(?:\.(\d+))?(?::(\d+))?(?: ?p\.?(\d+)(?:-\d+)?)?( again)?$/.exec(arg) || [], k = Number(num), p = Math.max(1, Number(part) || 1);
    try {
      if (kind === 'find') return await this.find(arg, signal);
      if (kind === 'list') { const from = (Math.max(1, k || 1) - 1) * PAGE, rows = this.notes.slice(from, from + PAGE); return rows.length ? rows.map((n, i) => this.line(n, from + i)).join('\n') : 'No more notes.'; }
      const n = num === undefined ? null : await this.note(k, kind === 'open');
      if (!n) return 'There is no note with that number.';
      if (kind === 'open') {
        const all = parts(n.md); if (p > all.length) return 'There is no such part.';
        const people = p === 1 && n.role === 'owner' ? (await this.rpc('share_info', { p_note: n.id })).members.map((m) => one(m.name) + (m.role === 'edit' ? ' (can edit)' : ' (can view)')) : [];
        return 'Title: ' + (one(n.title) || '(' + tr('제목 없음') + ')') + (n.date ? '\nLast edited: ' + n.date : '') + (n.owner ? '\nOwner: ' + one(n.owner) : '') + (people.length ? '\nShared with: ' + people.join(', ').slice(0, 600) : '') + (n.files.length ? '\nFiles: ' + this.fileList(k, n.files).slice(0, 1200) : '') +
          (all.length > 1 ? '\nPart ' + p + ' of ' + all.length : '') + '\n\n' + (all[p - 1] || '(empty note)');
      }
      const f = n.files[Number(sub) - 1]; if (!f) return 'There is no file with that number.';
      let got; try { got = await this.file(f, Number(from) || 0, !!again, signal); } catch (e) { if (e.name === 'AbortError' || e.code === 'day') throw e; return 'Could not read "' + one(f.name) + '": ' + e.message; }
      const all = parts(got.text);
      return p > all.length ? 'There is no such part.' : (f.photo ? 'Photo' : 'File') + ' "' + one(f.name) + '" in the note "' + one(n.title) + '"' + (all.length > 1 ? ', part ' + p + ' of ' + all.length : '') + (got.old ? '\n(Seen earlier for another question. If a detail you need is missing, look it up again with the word "again" at the end.)' : '') + '\n\n' + all[p - 1];
    } catch (e) {
      if (e.code === 'notepia_locked') return 'The user locked that note, so it cannot be read.';
      if (e.code !== 'notepia_not_found') throw e;
      return 'That note was deleted or is no longer shared with the user.';
    }
  }
  // 한 번 본 것은 다시 부르지 않는다. AI 가 again 을 붙였을 때만 사진을 다시 본다
  async file(f, from, again, signal) {
    let key = f.path; const pdf = /\.pdf$/i.test(f.name) && !f.photo, picture = f.photo || /\.(heic|heif|bmp|avif|tiff?|jpe?g|png|gif|webp|svg)$/i.test(f.name);
    if (!picture && !(pdf && from)) {
      if (!files.has(key)) files.set(key, await fileText(f.name, await fileBlob(f.path)));
      const text = files.get(key); if (text || !pdf) return { text };
      from = 1;
    }
    if (pdf) key += ' p' + from;
    if (!files.has(key) || (again && asked.get(key) !== this.question)) {
      const blob = f.drawing ? (await drawPicture(f.drawing)).blob : await fileBlob(f.path), doc = pdf && (await pdfPages(blob, from, 4)); if (doc && !doc.pages.length) return { text: 'The file has only ' + doc.total + ' pages.' };
      const text = await see(doc ? doc.pages : [blob], this.question, signal), to = doc && from + doc.pages.length - 1;
      files.set(key, (doc ? '(pages ' + from + '-' + to + ' of ' + doc.total + ', seen as pictures' + (to < doc.total ? '; for the next ones add p' + (to + 1) : '') + ')\n' : '') + text); asked.set(key, this.question);
    }
    return { text: files.get(key), old: asked.get(key) !== this.question };
  }
  async find(arg, signal) {
    const words = [...new Set(arg.toLowerCase().split(/[\s,]+/).filter(Boolean))].slice(0, 10), found = []; let missed = 0, next = 0;
    if (!words.length) return 'Nothing to search for.';
    const job = async () => {
      while (next <= this.notes.length) {
        const k = next++; if (signal.aborted) return;
        let n; try { n = await this.note(k); } catch (e) { if (!/not_found|locked/.test(e.code)) missed++; continue; }
        const title = String(n.title || '').toLowerCase(), body = unlabel(n.md) + n.files.filter((f) => files.has(f.path)).map((f) => '\n[' + f.name + '] ' + files.get(f.path)).join(''), low = body.toLowerCase();
        let score = 0; const at = [];
        for (const w of words) { const i = low.indexOf(w); if (title.includes(w)) score += 12; if (i >= 0) { score += 8 + Math.min(4, low.split(w).length - 2); at.push(i); } }
        if (score) found.push({ k, n, score, body, at: at.sort((a, b) => a - b) });
      }
    };
    await Promise.all(Array.from({ length: 6 }, job));
    if (signal.aborted) throw new DOMException('', 'AbortError');
    found.sort((a, b) => b.score - a.score || a.k - b.k);
    const show = found.slice(0, HITS).map(({ k, n, body, at }) => {
      const cuts = []; for (const i of at) if (!cuts.length || i > cuts.at(-1) + 110) cuts.push(i);
      return k + '. ' + (one(n.title) || '(' + tr('제목 없음') + ')') + (n.date ? ' | ' + n.date : ' | the open note') + (cuts.length ? '\n' : '') + cuts.slice(0, 2).map((i) => '   … ' + one(body.slice(Math.max(0, i - 40), i + 110)) + ' …').join('\n');
    });
    return (show.length ? show.join('\n') + (found.length > HITS ? '\n(' + (found.length - HITS) + ' more notes match)' : '') : 'No note contains these words.') + (missed ? '\n(' + missed + ' notes could not be loaded, so this search is incomplete.)' : '');
  }
  // 답 속의 [제목](note:3) 을 진짜 메모 주소로
  links(text, base) {
    return text.replace(/\[([^\]\n]*)\]\(note:(\d+)\)/g, (_, t, k) => { const id = k === '0' ? this.here.id : (this.notes[k - 1] || {}).id; return id ? '[' + t + '](' + base + '#/n/' + id + ')' : t; });
  }
}
