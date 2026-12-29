// 고른 파일들 → 가져올 메모 목록. 압축 파일은 풀고(노션은 묶음 안에 묶음을 넣는다), 글마다 제목을 읽고, 노션 데이터베이스와 그 줄을 짝짓는다.
import { tr, told } from './i18n.js';
import office from './office.cjs';
import { plain, fileText } from './files.js';
import { unzip } from './unzip.js';
import { readWord } from './wordfile.js';
import { parseHtml, readHtml, readMarkdown, readCollection, toNodes } from './importpage.js';
import { gridToDatabase } from './importgrid.js';

const PAGE = /\.(md|markdown|html?|csv|docx|doc|rtf|txt)$/i, PICTURE = /\.(png|jpe?g|webp|gif|svg|bmp|avif|heic|heif|tiff?|emf|wmf)$/i;
const ID = /[0-9a-f]{32}/, idOf = (s) => (ID.exec(s.replace(/-/g, '').toLowerCase()) || [])[0] || null;
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1), dirOf = (p) => p.slice(0, p.lastIndexOf('/') + 1), bare = (p) => p.replace(/\.[^./]+$/, '');
const noId = (s) => s.replace(/[ _-]?[0-9a-f]{32}(?=$|_all$|\/)/i, ''), nameOf = (p) => noId(bare(baseOf(p))).trim();
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const unhide = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
function join(dir, to) { const out = dir.split('/').slice(0, -1); for (const p of to.split('/')) if (p === '..') { if (out.length > 1) out.pop(); } else if (p && p !== '.') out.push(p); return out.join('/'); }

async function open(file, root, files, deep) {
  for (const [name, e] of await unzip(file)) {
    if (/(^|\/)(__MACOSX\/|\.)/.test(name)) continue;
    const path = root + name;
    if (/\.zip$/i.test(name) && deep < 2) await open(await e.blob(), dirOf(path), files, deep + 1); else files.set(path, e);
  }
}
// → { pages, skipped(읽지 못한 파일 이름), folder(묶음 하나였으면 폴더 이름) }
export async function gather(list) {
  const files = new Map(), skipped = [], pages = []; let folder = null, zips = 0;
  for (const [i, f] of list.entries()) {
    const name = f.name.normalize('NFC');
    if (/\.zip$/i.test(name)) { zips++; await open(f, i + 1 + '/', files, 0); folder = /^(export|exportblock)?[-_ ]*[0-9a-f-]{32,}/i.test(name) ? 'Notion' : bare(name); }
    else if (PAGE.test(name) || (PICTURE.test(name) && list.some((x) => /\.(md|markdown|html?)$/i.test(x.name)))) files.set((files.has('0/' + name) ? i + 1 + '/' : '0/') + name, { size: f.size, blob: async () => f }); else skipped.push(name);   // 마크다운과 함께 고른 사진은 글 속에 넣는다
  }
  if (zips !== 1 || list.length > 1) folder = zips ? tr('가져온 메모') : null;
  const read = async (path) => plain(await (await files.get(path).blob()).arrayBuffer());
  let htmlExport = false;
  for (const path of files.keys()) {
    const ext = ((PAGE.exec(path) || [])[1] || '').toLowerCase(); if (!ext) continue;
    const kind = /^m/.test(ext) ? 'md' : /^h/.test(ext) ? 'html' : ext === 'csv' || ext === 'docx' ? ext : 'text', p = { path, kind, title: nameOf(path), id: idOf(baseOf(path)), rows: [] };
    try {
      if (kind === 'md' || kind === 'html' || kind === 'csv') p.text = await read(path);
      if (kind === 'md') { const m = /^\ufeff?\s*# +(.+?)[ \t#]*$/m.exec(p.text); if (m && !p.text.slice(0, m.index).replace('\ufeff', '').trim()) p.title = squash(readMarkdown(m[0]).title) || p.title; else if (/^\ufeff?---/.test(p.text)) p.title = readMarkdown(p.text).title || p.title; }
      if (kind === 'html') { const r = readHtml(p.text); p.title = r.title || p.title; p.notion = r.notion; p.bare = r.bare && r.row; if (r.notion) htmlExport = true; }
      if (kind === 'csv') { p.grid = office.parseCsv(p.text); p.text = ''; if (!p.grid.length) continue; }
    } catch (e) { skipped.push(baseOf(path)); continue; }
    pages.push(p);
  }
  const at = new Map(pages.map((p) => [p.path, p])), drop = new Set();
  for (const p of pages) {
    if (p.kind === 'html' && htmlExport && !p.notion && /^index\.html$/i.test(baseOf(p.path))) drop.add(p);   // 노션이 덧붙이는 차례
    if (p.kind !== 'csv') continue;
    if (htmlExport && p.id) { drop.add(p); continue; }   // HTML 로 내보내면 같은 표가 글 안에 들어 있다
    const whole = at.get(p.path.replace(/(\.csv)$/i, '_all$1')); if (whole && whole !== p) { drop.add(p); p.same = whole; }   // _all 은 거르지 않은 전체
  }
  for (const p of pages) if (p.kind === 'csv' && !drop.has(p)) {
    p.title = nameOf(p.path).replace(/_all$/, ''); const dirs = new Set([bare(p.path).replace(/_all$/, ''), noId(bare(p.path).replace(/_all$/, ''))].map((d) => d + '/')), heads = p.grid[0].map((h) => squash(h.replace(/^\ufeff/, '')));
    for (const r of pages) if (r.kind === 'md' && dirs.has(dirOf(r.path))) {   // 데이터베이스의 줄. 속성만 있고 글이 없으면 표에 다 있으므로 따로 만들지 않는다
      const left = r.text.replace(/^\ufeff?\s*# .*\n?/, '').split('\n').filter((l) => l.trim() && !heads.some((h) => h && l.startsWith(h + ':')));
      if (left.length) p.rows.push(r); else { drop.add(r); r.same = p; }
    }
  }
  const find = finder(files, pages);
  for (const p of pages) if (!drop.has(p) && (p.kind === 'md' || p.kind === 'html')) {
    const links = p.kind === 'md' ? [...p.text.matchAll(/\]\(<?((?:[^()\s]|\([^()\s]*\))+?\.csv)>?\)/gi)].map((m) => m[1]) : [...parseHtml(p.text).querySelectorAll('table.collection-content > tbody > tr > td:first-child a[href]')].map((a) => a.getAttribute('href'));
    for (const to of links) { let c = find(to, p.path).page; while (c && c.same) c = c.same; if (!c || c === p) continue; if (p.kind === 'md' && c.kind === 'csv' && !c.home) { c.home = p; drop.add(c); } else if (p.kind === 'html' && c.bare) { drop.add(c); c.same = p; } }   // 글 속의 데이터베이스는 그 자리에
  }
  return { pages: pages.filter((p) => !drop.has(p)), skipped, folder, find, files };
}
// 링크가 가리키는 것 찾기: 자리 → 노션 번호 → 이름
function finder(files, pages) {
  const at = new Map(pages.map((p) => [p.path, p])), ids = new Map(pages.filter((p) => p.id).map((p) => [p.id, p])), names = new Map();
  for (const path of files.keys()) for (const k of [baseOf(path), bare(baseOf(path))]) { const key = k.toLowerCase(); if (!names.has(key)) names.set(key, path); }
  for (const p of pages) { const key = p.title.toLowerCase(); if (!names.has(key)) names.set(key, p.path); }
  const got = (path) => ({ path, page: at.get(path) || null });
  const find = (href, from) => {
    if (/^https?:/i.test(href)) { const id = /^https?:\/\/([\w-]+\.)*notion\.(so|com|site)\//i.test(href) ? idOf(href.split(/[?#]/)[0]) : null; return { page: (id && ids.get(id)) || null }; }
    if (/^[a-z][\w+.-]*:|^#/i.test(href)) return {};
    for (const s of [href, href.split(/[?#]/)[0]]) for (const u of [unhide(s), s]) { const path = join(from[0] && u[0] === '/' ? from.split('/')[0] + '/' : dirOf(from), u.normalize('NFC')); if (files.has(path)) return got(path); }
    const id = idOf(baseOf(unhide(href))); if (id && ids.get(id)) return { page: ids.get(id) };
    return {};
  };
  find.byName = (name) => { const key = baseOf(name.split('#')[0].normalize('NFC')).toLowerCase().trim(), path = names.get(key) || names.get(key + '.md'); return path ? got(path) : {}; };
  return find;
}

// 메모 하나를 편집기 JSON 으로. ids: 가져오는 글 → 새 메모 번호. → { title, nodes, files: 번호 → { blob(), name, photo } }
export async function convert(page, { find, files, ids }, schema) {
  const assets = [], seen = new Map(); let zip = null;
  const note = (p) => { while (p && p.same) p = p.same; while (p && !ids.has(p) && p.home) p = p.home; return p && ids.has(p) ? '#/n/' + ids.get(p) : null; };
  const add = (key, name, blob) => { if (!seen.has(key)) { seen.set(key, assets.length); assets.push({ name: name.slice(0, 200), blob, photo: PICTURE.test(name) }); } const i = seen.get(key); return { file: 'import:' + i, name: assets[i].name, photo: assets[i].photo }; };
  const asset = (path) => add(path, nameOf(path) + (/\.[^./]+$/.exec(path) || [''])[0], () => files.get(path).blob());
  const target = (r, href, here) => {
    let p = r.page; while (p && p.same) p = p.same;
    if (p && p.kind === 'csv' && p.home === page && !here.has(p)) { here.add(p); return table(p); }
    const to = p && note(p); if (to) return p === page ? null : { href: to };
    if (r.path && !p) return asset(r.path);
    return /^(https?|mailto|tel):/i.test(href) ? { href } : null;
  };
  const here = new Set();
  const link = (href, picture) => {
    const data = picture && /^data:(image\/[\w+.-]+);base64,([\s\S]+)$/i.exec(href); if (data) try { const b = Uint8Array.from(atob(data[2].replace(/\s/g, '')), (c) => c.charCodeAt(0)); return add(href, 'image.' + data[1].slice(6).replace('jpeg', 'jpg').replace('svg+xml', 'svg'), async () => new Blob([b])); } catch (e) { return null; }
    if (href.startsWith('part:') && zip) { const name = href.slice(5), e = zip.part(name); return e ? add(href, baseOf(name), () => e.blob()) : null; }
    return target(find(href, page.path), href, here);
  };
  function table(p) {
    const [head, ...body] = p.grid, found = [];
    const cell = (s) => s.split(/,\s+(?=\S)/).map((x) => {
      const m = /^(.*\S)\s+\(((?:[^()]|\([^()]*\))+)\)$/.exec(x); if (m && (/\.(md|csv|html)$/i.test(m[2]) || /^https:\/\/(www\.|app\.)?notion\.(so|com)\//.test(m[2]))) return m[1];   // 관계: 이름 (주소)
      const f = /[/%]/.test(x) && !/^https?:/i.test(x) && find(x, p.path); if (f && f.path && !f.page) { const a = asset(f.path); if (!found.some((y) => y.file === a.file)) found.push(a); return a.name; } return x;
    }).join(', ');
    return { nodes: [gridToDatabase(p.title, head.map((h) => h.replace(/^\ufeff/, '')), body.map((r) => r.map(cell)))], rows: p.rows.map(note).filter(Boolean), files: found };
  }
  const ctx = { link, wiki: (name) => target(find.byName(name), '', here), rows: (hrefs) => [...new Set(hrefs.map((h) => { const f = h && find(h, page.path).page; return f && f !== page && !f.same ? note(f) : null; }).filter(Boolean))] };
  let title = page.title, nodes;
  if (page.kind === 'csv') {
    const t = table(page), root = parseHtml('').body, a = root.ownerDocument.createElement('a'); a.setAttribute('href', 'x'); a.append('x'); root.append(a);
    nodes = toNodes(root, { ...ctx, link: () => ({ ...t, nodes: t.nodes.map((n) => ({ ...n, attrs: { ...n.attrs, title: '' } })) }) }, schema);
  } else if (page.kind === 'md') { const r = readMarkdown(page.text); title = r.title || title; nodes = toNodes(r.root, ctx, schema); }
  else if (page.kind === 'html') nodes = toNodes(readHtml(page.text).root, ctx, schema);
  else if (page.kind === 'docx') { zip = await readWord(await files.get(page.path).blob()); title = zip.title || title; nodes = toNodes(zip.root, { ...ctx, word: true }, schema); }
  else {
    const text = await fileText(baseOf(page.path), await files.get(page.path).blob()).catch((e) => { throw told(tr('글을 읽을 수 없는 파일이에요.')); });
    nodes = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map((t) => t.replace(/^\n+|\s+$/g, '')).filter((t) => t.trim()).map((t) => ({ type: 'paragraph', content: t.split('\n').flatMap((l, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(l ? [{ type: 'text', text: l }] : [])]) }));
  }
  return { title: title || '', nodes, files: assets };
}
