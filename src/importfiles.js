// 고른 파일들 → 가져올 메모 목록. 압축 파일은 풀고(노션은 묶음 안에 묶음을 넣는다), 글마다 제목을 읽고, 노션 데이터베이스와 그 줄을 짝짓는다.
import { tr, told } from './i18n.js';
import office from './office.cjs';
import { plain, fileText } from './files.js';
import { unzip } from './unzip.js';
import { readWord } from './wordfile.js';
import { parseHtml, readHtml, readMarkdown, readCollection, toNodes } from './importpage.js';
import { gridToDatabase } from './importgrid.js';
import { withPages } from './dbpages.js';
import { uid } from './dbdata.js';

const PAGE = /\.(md|markdown|html?|csv|docx|doc|rtf|txt)$/i, PICTURE = /\.(png|jpe?g|webp|gif|svg|bmp|avif|heic|heif|tiff?|emf|wmf)$/i;
const ROOM = 1200000;   // 글자 수. 서버는 메모 하나에 8MB(글자로 바꾼 크기)까지 받는다
const ID = /[0-9a-f]{32}/, idOf = (s) => (ID.exec(s.replace(/-/g, '').toLowerCase()) || [])[0] || null;
const baseOf = (p) => p.slice(p.lastIndexOf('/') + 1), dirOf = (p) => p.slice(0, p.lastIndexOf('/') + 1), bare = (p) => p.replace(/\.[^./]+$/, '');
const noId = (s) => s.replace(/[ _-]?[0-9a-f]{32}(?=$|_all$|\/)/i, ''), nameOf = (p) => noId(bare(baseOf(p))).trim();
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const unhide = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
function join(dir, to) { const out = dir.split('/').slice(0, -1); for (const p of to.split('/')) if (p === '..') { if (out.length > 1) out.pop(); } else if (p && p !== '.') out.push(p); return out.join('/'); }

// 데이터베이스의 줄과 그 글을 이름으로 짝짓는다. 이름이 같은 줄이 여럿이면 속성이 가장 많이 맞는 줄. line: 표의 몇 번째 줄
const plainName = (s) => squash(s).normalize('NFC').replace(/[\\*_`~[\]]/g, '').toLowerCase();
function pair(rows, grid, heads) {
  const free = new Set(grid.slice(1).keys()), cells = grid.slice(1).map((r) => r.map(squash));
  const score = (r, i) => heads.reduce((n, h, k) => n + (k && h && cells[i][k] && r.lines.includes(h + ': ' + cells[i][k]) ? 1 : 0), 0), take = (r, fits) => {
    let best = -1, top = -1; for (const i of free) if (fits(cells[i][0] || '')) { const n = score(r, i); if (n > top) { best = i; top = n; } }
    if (best >= 0) { r.line = best; free.delete(best); }
  };
  const left = []; for (const r of rows) { r.lines = r.text.split('\n').slice(0, 200).map(squash); take(r, (c) => plainName(c) === plainName(r.title) || (c && plainName(c) === plainName(nameOf(r.path)))); if (r.line === undefined) left.push(r); }
  for (const r of left) take(r, (c) => !c);   // 이름이 빈 줄은 노션이 'Untitled' 로 내보낸다
  for (const r of rows) delete r.lines;
}
// 줄의 글에서 제목과 속성을 뺀 나머지. 속성은 표에 다 있다
function rowText(text, heads) {
  const s = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/^\s*# .*\n?/, '').replace(/^\s*\n/, ''), lines = s.split('\n'); let i = 0;
  if (!heads.some((h) => h && lines[0].startsWith(h + ':'))) return s;
  while (i < lines.length && lines[i].trim()) i++; return lines.slice(i).join('\n');
}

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
      if (kind === 'html') { const r = readHtml(p.text); p.title = r.title || p.title; p.notion = r.notion; p.prop = r.row; if (r.notion) htmlExport = true; }
      if (kind === 'csv') { p.grid = office.parseCsv(p.text); p.text = ''; if (!p.grid.length) continue; }
    } catch (e) { skipped.push(baseOf(path)); continue; }
    pages.push(p);
  }
  const at = new Map(pages.map((p) => [p.path, p])), drop = new Set();
  // r 을 p 안의 데이터베이스의 줄로. 서로가 서로의 안이 되면 둘 다 사라지므로 막는다
  const within = (p, r) => { for (let x = p; x; x = x.home) if (x === r) return true; return false; }, tie = (r, p) => { if (r.home || within(p, r)) return; r.home = p; r.rowId = uid(); p.rows.push(r); drop.add(r); };
  for (const p of pages) {
    if (p.kind === 'html' && htmlExport && !p.notion && /^index\.html$/i.test(baseOf(p.path))) drop.add(p);   // 노션이 덧붙이는 차례
    if (p.kind !== 'csv') continue;
    if (htmlExport && p.id) { drop.add(p); continue; }   // HTML 로 내보내면 같은 표가 글 안에 들어 있다
    const whole = at.get(p.path.replace(/(\.csv)$/i, '_all$1')); if (whole && whole !== p) { drop.add(p); p.same = whole; }   // _all 은 거르지 않은 전체
  }
  for (const p of pages) if (p.kind === 'csv' && !drop.has(p)) {
    p.title = nameOf(p.path).replace(/_all$/, ''); const dirs = new Set([bare(p.path).replace(/_all$/, ''), noId(bare(p.path).replace(/_all$/, ''))].map((d) => d + '/')), heads = p.grid[0].map((h) => squash(h.replace(/^\ufeff/, '')));
    const mine = pages.filter((r) => r.kind === 'md' && dirs.has(dirOf(r.path))); pair(mine, p.grid, heads); p.heads = heads;
    for (const r of mine) { if (r.line !== undefined) tie(r, p); else if (rowText(r.text, heads).trim()) p.rows.push(r); else { drop.add(r); r.same = p; } }   // 데이터베이스의 줄은 그 줄의 페이지로. 표에 없는 줄은 따로 된 메모로
  }
  const find = finder(files, pages);
  const holds = [];   // [글, 그 안의 데이터베이스나 줄]
  for (const p of pages) if (!p.same && (p.kind === 'md' || p.kind === 'html')) {
    const links = p.kind === 'md' ? [...p.text.matchAll(/\]\(<?((?:[^()\s]|\([^()\s]*\))+?\.csv)>?\)/gi)].map((m) => m[1]) : [...parseHtml(p.text).querySelectorAll('table.collection-content > tbody > tr > td:first-child a[href]')].map((a) => a.getAttribute('href'));
    for (const to of links) { let c = find(to, p.path).page; while (c && c.same) c = c.same; if (c && c !== p && (p.kind === 'md' ? c.kind === 'csv' : c.prop)) holds.push([p, c]); }
  }
  // 글 속의 데이터베이스는 그 자리에. 같은 것을 여러 글이 보여 주면 폴더로 보아 원래 들어 있던 글, 다음은 줄이 아닌 글이 먼저다
  const inside = ([p, c]) => [bare(p.path), noId(bare(p.path))].some((d) => c.path.startsWith(d + '/'));
  for (const [p, c] of [...holds.filter(inside).sort((a, b) => b[0].path.length - a[0].path.length), ...holds.filter((x) => !inside(x)).sort((a, b) => !!(a[0].prop || a[0].rowId) - !!(b[0].prop || b[0].rowId))]) if (!c.home && !within(p, c)) { if (c.kind === 'csv') { c.home = p; drop.add(c); } else tie(c, p); }
  // 메모 하나에 담을 수 있는 크기가 있다. 넘치는 줄의 글은 따로 된 메모로 둔다
  const sizes = new Map(); for (const r of pages) if (r.rowId) { let top = r; while (top.home) top = top.home; const n = (sizes.get(top) || 0) + r.text.length; if (n > ROOM && r.text.length > 2000) { delete r.home; delete r.rowId; delete r.line; drop.delete(r); } else sizes.set(top, n); }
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
  const assets = [], seen = new Map(), bodies = new Map(), zip = page.kind === 'docx' ? await readWord(await files.get(page.path).blob()) : null;
  const raw = page.kind === 'text' ? await fileText(baseOf(page.path), await files.get(page.path).blob()).catch((e) => { throw told(tr('글을 읽을 수 없는 파일이에요.')); }) : '';
  const note = (p) => { while (p && p.same) p = p.same; const row = p && p.rowId; while (p && !ids.has(p) && p.home) p = p.home; return p && ids.has(p) ? '#/n/' + ids.get(p) + (row ? '/' + row : '') : null; };
  const add = (key, name, blob) => { if (!seen.has(key)) { seen.set(key, assets.length); assets.push({ name: name.slice(0, 200), blob, photo: PICTURE.test(name) }); } const i = seen.get(key); return { file: 'import:' + i, name: assets[i].name, photo: assets[i].photo }; };
  const asset = (path) => add(path, nameOf(path) + (/\.[^./]+$/.exec(path) || [''])[0], () => files.get(path).blob());
  // 데이터베이스의 줄에 번호와 본문을 붙인다. list: 줄마다의 글(없으면 undefined), hung: 줄의 속성에 붙은 파일들
  const dress = (json, list, heads, hung) => json.content.filter((n) => n.type === 'dbRow').forEach((n, i) => {
    const r = list[i], files = (hung && hung[i]) || []; if (r) n.attrs.id = r.rowId; if (!r && !files.length) return;
    const own = r ? build(r, heads).nodes : [], body = [...files.map((f) => ({ type: f.photo ? 'photo' : 'attachment', attrs: { path: f.file, name: f.name } })), ...own]; if (body.length) bodies.set(n.attrs.id, { type: 'doc', content: body });
  });
  // heads: 데이터베이스의 줄이면 그 표의 열 이름들
  function build(page, heads) {
  const target = (r, href, here) => {
    let p = r.page; while (p && p.same) p = p.same;
    if (p && p.kind === 'csv' && p.home === page && !here.has(p)) { here.add(p); return table(p); }
    const to = p && note(p); if (to) return p === page ? null : { href: to };
    if (r.path && !p) return asset(r.path);
    return /^(https?|mailto|tel):/i.test(href) ? { href } : null;
  };
  const here = new Set(), done = new Set();
  const link = (href, picture) => {
    const data = picture && /^data:(image\/[\w+.-]+);base64,([\s\S]+)$/i.exec(href); if (data) try { const b = Uint8Array.from(atob(data[2].replace(/\s/g, '')), (c) => c.charCodeAt(0)); return add(href, 'image.' + data[1].slice(6).replace('jpeg', 'jpg').replace('svg+xml', 'svg'), async () => new Blob([b])); } catch (e) { return null; }
    if (href.startsWith('part:') && zip) { const name = href.slice(5), e = zip.part(name); return e ? add(href, baseOf(name), () => e.blob()) : null; }
    return target(find(href, page.path), href, here);
  };
  function table(p) {
    const [head, ...body] = p.grid, hung = body.map(() => []);
    const cell = (s, found) => s.split(/,\s+(?=\S)/).map((x) => {
      const m = /^(.*\S)\s+\(((?:[^()]|\([^()]*\))+)\)$/.exec(x); if (m && (/\.(md|csv|html)$/i.test(m[2]) || /^https:\/\/(www\.|app\.)?notion\.(so|com)\//.test(m[2]))) return m[1];   // 관계: 이름 (주소)
      const f = /[/%]/.test(x) && !/^https?:/i.test(x) && find(x, p.path); if (f && f.path && !f.page) { const a = asset(f.path); if (!found.some((y) => y.file === a.file)) found.push(a); return a.name; } return x;
    }).join(', ');
    const json = gridToDatabase(p.title, head.map((h) => h.replace(/^\ufeff/, '')), body.map((r, i) => r.map((s) => cell(s, hung[i])))), list = []; p.rows.forEach((r) => { if (r.rowId) list[r.line] = r; }); dress(json, list, p.heads, hung);
    return { nodes: [json], rows: p.rows.filter((r) => !r.rowId).map((r) => [note(r), r.title]).filter(([to]) => to) };
  }
  const ctx = { link, wiki: (name) => target(find.byName(name), '', here), rows: (hrefs, json, heads) => {
    const list = hrefs.map((h) => (h && find(h, page.path).page) || null), mine = list.map((r) => (r && r.rowId && r.home === page && !done.has(r) ? (done.add(r), r) : undefined)); dress(json, mine, heads);
    return [...new Map(list.filter((r, i) => r && r !== page && !r.same && !mine[i]).map((r) => [note(r), r.title])).entries()].filter(([to]) => to);
  } };
  let title = page.title, nodes;
  if (page.kind === 'csv') {
    const t = table(page), root = parseHtml('').body, a = root.ownerDocument.createElement('a'); a.setAttribute('href', 'x'); a.append('x'); root.append(a);
    nodes = toNodes(root, { ...ctx, link: () => ({ ...t, nodes: t.nodes.map((n) => ({ ...n, attrs: { ...n.attrs, title: '' } })) }) }, schema);
  } else if (page.kind === 'md') { const r = readMarkdown(heads ? '# -\n\n' + rowText(page.text, heads) : page.text); title = r.title || title; nodes = toNodes(r.root, ctx, schema); }
  else if (page.kind === 'html') nodes = toNodes(readHtml(page.text, heads).root, ctx, schema);
  else if (page.kind === 'docx') { title = zip.title || title; nodes = toNodes(zip.root, { ...ctx, word: true }, schema); }
  else {
    nodes = raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map((t) => t.replace(/^\n+|\s+$/g, '')).filter((t) => t.trim()).map((t) => ({ type: 'paragraph', content: t.split('\n').flatMap((l, i) => [...(i ? [{ type: 'hardBreak' }] : []), ...(l ? [{ type: 'text', text: l }] : [])]) }));
  }
  return { title: title || '', nodes };
  }
  const { title, nodes } = build(page); return { title, nodes: withPages({ content: nodes }, bodies).content, files: assets };
}
