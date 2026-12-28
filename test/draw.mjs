// 손글씨 시험. 먼저 sh test/db.sh keep, node build.mjs. 펜은 CDP 로 필압까지 흉내 낸다. SHOT=경로 를 주면 화면을 남긴다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { start } from './fake.mjs';
import office from '../src/office.cjs';
import { pack, unpack, sparse } from '../src/drawdata.js';
import * as server from '../server/note.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');

// 적는 꼴
const line = { kind: 'p', color: 2, width: 3.5, pressed: true, points: [[1.2, 3, 0], [500.5, 2.1, 1], [500.5, 900, 0.5]] };
{ const t = unpack(pack(line)); assert.deepEqual(t.points.map(([x, y]) => [x, y]), [[1.2, 3], [500.5, 2.1], [500.5, 900]]); assert.ok(Math.abs(t.points[2][2] - 0.5) < 0.04); assert.equal(t.width, 3.5); assert.equal(t.color, 2); }
assert.deepEqual(unpack(pack({ ...line, pressed: false })).points[1], [500.5, 2.1, 0.5]);
for (const bad of ['', null, 'p0,35,1:', 'p0,35,1:A', 'x0,35,0:AA', 'p0,35,0:A!', 'p0,35,0:gg', 'p0,35,0:' + '_'.repeat(50), 'p0,35,0:' + 'AA'.repeat(7000)]) assert.equal(unpack(bad), null, String(bad).slice(0, 20));
assert.equal(sparse(Array.from({ length: 100 }, (_, i) => [i / 10, 0])).at(-1)[0], 9.9);

const f = await start(), b = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }), tag = Date.now().toString(36).slice(-6), A = await f.addUser('w' + tag, '주인'), B = await f.addUser('x' + tag, '친구');
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
let ai = '네';
const a = await f.open(b, A, { acceptDownloads: true, ai: (r) => (typeof ai === 'function' ? ai(r) : ai) }), p = a.page, ed = p.locator('.tiptap'), pages = [p], cdp = await a.ctx.newCDPSession(p);
const shot = async (pg, name) => { if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '-' + name + '.png' }); };
const doc = (pg = p) => pg.evaluate(() => document.querySelector('.tiptap').editor.getJSON().content), drawings = async (pg) => (await doc(pg)).filter((n) => n.type === 'drawing'), strokes = async (pg) => (await drawings(pg)).flatMap((n) => (n.content || []).map((s) => unpack(s.attrs.s)));
const saved = () => wait(async () => (await p.locator('.status').innerText()) === '저장됨', '저장'), sheet = (pg = p) => pg.locator('.draw-sheet').first(), bar = p.locator('.draw-bar');
const drag = async (pg, pts) => { const r = await sheet(pg).boundingBox(); await pg.mouse.move(r.x + pts[0][0], r.y + pts[0][1]); await pg.mouse.down(); for (const [x, y] of pts.slice(1)) await pg.mouse.move(r.x + x, r.y + y, { steps: 6 }); await pg.mouse.up(); };
const pen = async (pts, more = {}) => {
  const r = await sheet().boundingBox(), send = (type, [x, y, force], o) => cdp.send('Input.dispatchMouseEvent', { type, x: r.x + x, y: r.y + y, force, pointerType: 'pen', button: 'left', buttons: 1, clickCount: 1, ...more, ...o });
  await send('mousePressed', pts[0]); for (const q of pts.slice(1)) await send('mouseMoved', q); await send('mouseReleased', pts.at(-1), { buttons: 0 });
};
const wave = (y, n = 30) => Array.from({ length: n }, (_, i) => [40 + i * 8, y + Math.sin(i / 3) * 14, 0.1 + 0.8 * Math.abs(Math.sin(i / 6))]);
try {
  await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.title').fill('필기'); await ed.click(); if (await p.locator('.ai').isVisible()) await p.getByLabel('대화창 닫기').click();
  await step('/손글씨 로 넣으면 바로 써지고, 화면이 밀리지 않음', async () => {
    await ed.click(); await p.keyboard.type('위의 글'); await p.keyboard.press('Enter'); const top = (await ed.locator('p').first().boundingBox()).y; await p.keyboard.type('/손글씨'); await p.locator('.slash').waitFor(); await p.keyboard.press('Enter'); await bar.waitFor(); await p.waitForTimeout(150);
    assert.equal((await ed.locator('p').first().boundingBox()).y, top); assert.equal(await p.evaluate(() => document.activeElement === document.querySelector('.tiptap')), false);
    await drag(p, [[60, 60], [200, 60], [200, 160], [60, 160], [60, 60]]); await wait(async () => (await strokes()).length === 1, '획'); const t = (await strokes())[0]; assert.equal(t.kind, 'p'); assert.equal(t.pressed, false); assert.ok(t.points.some(([x, y]) => Math.abs(x - 200) < 1.5 && Math.abs(y - 60) < 1.5), '모서리');
    await p.mouse.click((await sheet().boundingBox()).x + 300, (await sheet().boundingBox()).y + 40); await wait(async () => (await strokes()).length === 2, '점');
  });
  await step('형광펜, 색, 굵기, 필압', async () => {
    await bar.getByLabel('형광펜').click(); await drag(p, [[50, 110], [260, 110]]); await bar.getByLabel('펜', { exact: true }).click(); await bar.getByLabel('파랑').click(); await bar.getByLabel('굵은 선').click(); await pen(wave(220));
    await wait(async () => (await strokes()).length === 4, '네 획'); const [, , m, q] = await strokes(); assert.equal(m.kind + m.color, 'm4'); assert.equal(q.color, 2); assert.equal(q.width, 6); assert.ok(q.pressed && new Set(q.points.map((x) => x[2])).size > 5); assert.equal(await ed.locator('.draw-sheet path[fill=currentColor]').count(), 1); assert.equal(await ed.locator('.draw-sheet g').first().locator('path').count(), 1); await shot(p, 'light');
  });
  await step('되돌리기는 획마다, 지우개는 닿은 획만', async () => {
    await bar.getByLabel('되돌리기').click(); assert.equal((await strokes()).length, 3); await p.keyboard.press('Control+z'); assert.equal((await strokes()).length, 2); await p.keyboard.press('Control+Shift+z'); await bar.getByLabel('다시 하기').click(); assert.equal((await strokes()).length, 4);
    await bar.getByLabel('지우개').click(); assert.equal(await bar.getByLabel('파랑').isDisabled(), true); await drag(p, [[300, 20], [300, 60]]); await wait(async () => (await strokes()).length === 3, '지우개'); await bar.getByLabel('되돌리기').click(); assert.equal((await strokes()).length, 4); await bar.getByLabel('펜', { exact: true }).click();
  });
  await step('아래까지 쓰면 늘어나고, 손잡이로 높이를 바꿈', async () => {
    const high = (await drawings())[0].attrs.h; await drag(p, [[60, high - 30], [160, high - 30]]); await wait(async () => (await drawings())[0].attrs.h > high + 100, '늘어남'); await p.locator('.draw-grip').scrollIntoViewIfNeeded(); const g = await p.locator('.draw-grip').boundingBox(); await p.mouse.move(g.x + g.width / 2, g.y + 9); await p.mouse.down(); await p.mouse.move(g.x + g.width / 2, g.y - 900, { steps: 5 }); await p.mouse.up();
    const h = (await drawings())[0].attrs.h; assert.ok(h >= high - 30 && h < high, String(h));
  });
  await step('끝내면 글을 쓸 수 있고, 펜은 대자마자 써짐', async () => {
    await bar.getByText('완료').click(); assert.equal(await bar.count(), 0); assert.equal(await p.locator('.tools').isVisible(), true); await ed.locator('p').last().click(); await p.keyboard.type('아래의 글'); assert.equal((await strokes()).length, 5);
    const n = (await strokes()).length; await sheet().scrollIntoViewIfNeeded(); await pen(wave(280)); await wait(async () => (await strokes()).length === n + 1, '펜 바로'); assert.equal(await bar.count(), 1); await ed.locator('p').last().click(); await wait(async () => (await bar.count()) === 0, '밖을 누르면 끝'); await p.keyboard.type('!'); assert.ok((await ed.innerText()).includes('!'));
    await saved(); await p.reload(); await ed.locator('.draw-sheet path').first().waitFor({ state: 'attached' }); assert.equal((await strokes()).length, n + 1);
  });
  await step('둘이 한꺼번에 그려도 둘 다 남고, 열람만 되는 사람은 못 그림', async () => {
    const id = p.url().split('/n/')[1], n = (await strokes()).length, role = (r) => f.as(A.id, '', (c) => c.query(r === 'edit' ? 'select notepia_invite(p_note => $1, p_who => $2, p_role => $3)' : 'select notepia_set_role(p_note => $1, p_user => $2, p_role => $3)', [id, r === 'edit' ? B.name : B.id, r]));
    await role('edit'); const o = await f.open(b, B), q = o.page; pages.push(q); await q.goto(f.url + '#/n/' + id); await q.locator('.draw-sheet path').first().waitFor({ state: 'attached' }); if (await q.locator('.ai').isVisible()) await q.getByLabel('대화창 닫기').click();
    await sheet().click({ position: { x: 5, y: 5 } }); await sheet(q).click({ position: { x: 5, y: 5 } }); await Promise.all([drag(p, [[400, 40], [500, 80]]), drag(q, [[400, 140], [500, 180]])]); await wait(async () => (await strokes()).length === n + 2 && (await strokes(q)).length === n + 2, '둘 다'); assert.deepEqual(await drawings(q), await drawings());
    await role('view'); await wait(async () => (await q.locator('.tiptap[contenteditable=false]').count()) === 1, '열람'); await sheet(q).click(); assert.equal(await q.locator('.draw-bar').count(), 0); assert.equal(await q.locator('.draw-sheet path').count(), n + 2); await o.ctx.close(); await p.keyboard.press('Escape'); assert.equal(await bar.count(), 0);
  });
  await step('복사해 붙이기, 통째로 지우기, 이전 버전', async () => {
    await saved(); const n = (await strokes()).length; await p.evaluate(() => { const e = document.querySelector('.tiptap').editor; let at; e.state.doc.descendants((x, pos) => { if (x.type.name === 'drawing') at = pos; }); e.chain().focus().setNodeSelection(at).run(); });
    await p.keyboard.press('Control+c'); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.press('Control+v'); await wait(async () => (await drawings()).length === 2, '붙이기'); assert.equal((await strokes()).length, n * 2); assert.deepEqual((await drawings())[1], (await drawings())[0]);
    await p.locator('.draw-sheet').nth(1).click(); await bar.getByLabel('지우기', { exact: true }).click(); assert.equal((await drawings()).length, 1); assert.equal(await bar.count(), 0);
    await p.getByLabel('이전 버전').click(); await p.locator('.ver-page .draw-sheet path').first().waitFor({ state: 'attached' }); await p.locator('dialog').getByLabel('닫기').click();
    await p.getByRole('button', { name: '손글씨', exact: true }).click(); await bar.waitFor(); assert.equal((await drawings()).length, 2); await bar.getByText('완료').click(); assert.equal((await drawings()).length, 1);
  });
  await step('탈로릭: 손글씨를 글자로, 찾아보기, 고쳐도 남음', async () => {
    ai = (r) => (r.task === 'photo.read' ? '손으로 쓴 글: 안녕' : r.prompt.startsWith('<report>') ? '안녕' : r.prompt.startsWith('<said>') ? 'CHANGE' : '네'); await sheet().click({ position: { x: 5, y: 5 } }); await bar.getByLabel('글자 읽기').click(); await p.locator('.ai-bubble', { hasText: '안녕' }).waitFor(); const c = f.aiCalls.find((x) => x.task === 'photo.read'); assert.ok(c.images[0].data.length > 3000); assert.equal(await bar.count(), 0);
    ai = (r) => (r.task === 'photo.read' ? '네모' : r.prompt.startsWith('<said>') ? 'CHANGE' : r.prompt.includes('네모') ? '네모가 있어요' : '<look>file 0.1</look>'); await p.locator('.ai textarea').fill('뭐 그렸어?'); await p.keyboard.press('Enter'); await p.locator('.ai-bubble', { hasText: '네모가 있어요' }).waitFor();
    const n = (await strokes()).length, k = (await doc()).findIndex((x) => x.type === 'drawing') + 1; ai = (r) => (r.prompt.startsWith('<said>') ? 'CHANGE' : `<edit at="1-${k}">\n고친 글\n\n[그림: 손글씨]\n</edit>\n고쳤어요.`); await p.locator('.ai textarea').fill('위의 글 고쳐 줘'); await p.keyboard.press('Enter'); await wait(async () => (await ed.innerText()).includes('고친 글'), 'AI 고치기'); assert.equal((await strokes()).length, n); assert.ok(f.aiCalls.at(-2).prompt.includes('[그림: 손글씨]')); await p.getByLabel('대화창 닫기').click();
  });
  await step('다섯 형식으로 내보내기', async () => {
    const dlg = p.locator('dialog'), get = async (label) => { await p.getByRole('button', { name: '내보내기', exact: true }).click(); const [d] = await Promise.all([p.waitForEvent('download', { timeout: 12000 }), dlg.getByRole('button', { name: label, exact: true }).click()]), data = readFileSync(await d.path()); await dlg.waitFor({ state: 'detached' }); return data; };
    const txt = (await get('텍스트')).toString(); assert.ok(txt.includes('[손글씨]') && !txt.includes('사진'), txt); const z = office.openZip(await get('Markdown')), md = await z.text(z.names().find((n) => n.endsWith('.md'))); assert.ok(md.includes('![손글씨](images/1.png)'), md);
    const html = (await get('HTML')).toString(); assert.equal(html.split('data:image/png').length, 2); assert.ok(!/data-drawing/.test(html)); const w = office.openZip(await get('Word')); assert.equal(w.names().filter((n) => n.startsWith('word/media')).length, 1); const pdf = await get('PDF'); assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
    if (process.env.SHOT) { const { writeFileSync } = await import('node:fs'); writeFileSync(process.env.SHOT + '.png', Buffer.from(/data:image\/png;base64,([^"]+)/.exec(html)[1], 'base64')); writeFileSync(process.env.SHOT + '.pdf', pdf); }
  });
  await step('메모 API: 한 줄로 보이고, 고쳐도 남음', async () => {
    await saved(); const id = p.url().split('/n/')[1], d = server.open((await f.as(A.id, '', (c) => c.query('select notepia_pull(p_note => $1, p_after => 0) v', [id]))).rows[0].v), md = server.markdown(d), n = (await strokes()).length; assert.match(md, /^\[Drawing\]\(notepia:block\/\d+-\d+\)$/m);
    server.replace(d, md.replace('고친 글', '앱이 고친 글')); assert.equal(server.json(d).content.find((x) => x.type === 'drawing').content.length, n); assert.ok(!server.plain(d).includes('p2,'));
  });
  await step('휴대폰: 눌러서 켜고 손가락으로 쓰기, 두 손가락은 스크롤, 어두운 화면', async () => {
    const o = await f.open(b, A, { hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 760 } }), t = o.page; pages.push(t); await t.addInitScript(() => localStorage.setItem('notepia.theme', 'dark')); await t.goto(p.url()); await t.locator('.draw-sheet path').first().waitFor({ state: 'attached' }); assert.ok(await t.evaluate(() => document.querySelector('.scroll').scrollWidth <= innerWidth));
    const c = await o.ctx.newCDPSession(t), n = (await strokes(t)).length, touch = (type, ...pts) => c.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    let r = await sheet(t).boundingBox(); const top = r.y; await touch('touchStart', [r.x + 50, r.y + 100]); for (let i = 1; i < 6; i++) await touch('touchMove', [r.x + 50, r.y + 100 - i * 12]); await touch('touchEnd'); await t.waitForTimeout(300); assert.equal((await strokes(t)).length, n, '켜기 전 손가락은 스크롤'); assert.equal(await t.locator('.draw-bar').count(), 0); assert.ok((await sheet(t).boundingBox()).y < top, '스크롤됨');
    await sheet(t).tap({ position: { x: 200, y: 60 } }); await t.locator('.draw-bar').waitFor(); r = await sheet(t).boundingBox(); await touch('touchStart', [r.x + 200, r.y + 20]); for (let i = 1; i < 8; i++) await touch('touchMove', [r.x + 200 + i * 10, r.y + 20 + i * 3]); await touch('touchEnd'); await wait(async () => (await strokes(t)).length === n + 1, '손가락 획');
    const s = (await strokes(t)).at(-1), k = (await drawings(t))[0].attrs.w / r.width; assert.ok(Math.abs(s.points[0][0] - 200 * k) < 3, '줄여 보여도 닿은 자리'); await shot(t, 'phone');
    const was = await t.evaluate(() => document.querySelector('.scroll').scrollTop); await touch('touchStart', [100, 400], [200, 400]); for (let i = 1; i < 8; i++) await touch('touchMove', [100, 400 - i * 10], [200, 400 - i * 10]); await touch('touchEnd'); await t.waitForTimeout(200); assert.equal((await strokes(t)).length, n + 1); assert.ok(await t.evaluate(() => document.querySelector('.scroll').scrollTop) !== was, '두 손가락'); await wait(async () => (await strokes()).length === n + 1, '다른 기기로'); await o.ctx.close();
  });
  assert.deepEqual(pages.flatMap((x) => x.errors), []); console.log('DRAW_OK');
} catch (e) { await pages.at(-1).screenshot({ path: '/tmp/draw.png' }).catch(() => {}); console.error(e.stack.slice(0, 1500), pages.flatMap((x) => x.errors)); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
