// PDF 필기 시험. 먼저 sh test/db.sh keep, node build.mjs. SHOT=경로 를 주면 화면을 남긴다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { start } from './fake.mjs';
import { readMark, writeMark, snap } from '../src/pdfmarks.js';
import { hits } from '../src/ink.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };

// 세 쪽: 보통, 90도 돌린 쪽, 잘라 낸 쪽
const src = await PDFDocument.create(), font = await src.embedFont(StandardFonts.Helvetica);
for (let i = 0; i < 3; i++) { const p = src.addPage([595, 842]); for (let y = 0; y < 20; y++) p.drawText(`Page ${i + 1} line ${y + 1}: the quick brown fox jumps over the lazy dog.`, { x: 60, y: 760 - y * 32, size: 15, font }); if (i === 1) p.setRotation(degrees(90)); if (i === 2) p.setCropBox(40, 100, 500, 700); }
const PDF = Buffer.from(await src.save());

await step('자료: 쓰고 읽기, 이상한 값 버리기, 글줄에 맞추기, 지우개', async () => {
  const pts = [[10.04, 20], [12, 25.55], [40, 5]], v = writeMark({ page: 2, light: false, color: 1, width: 1.6, pts }), m = readMark(v); assert.deepEqual(m.pts, [[10, 20], [12, 25.6], [40, 5]]); assert.equal(m.page, 2); assert.equal(m.color, '#1d5bd8'); assert.equal(m.width, 1.6);
  for (const bad of [null, 'x', { ...v, d: [1] }, { ...v, d: [1, NaN] }, { ...v, d: ['1', '2'] }, { ...v, k: 'z' }, { ...v, p: 0 }, { ...v, w: 1e9 }, { ...v, c: '#fff' }]) assert.equal(readMark(bad), null);
  const line = [{ x0: 10, x1: 100, y0: 50, y1: 62 }, { x0: 104, x1: 150, y0: 50, y1: 62 }]; assert.deepEqual(snap([[20, 54], [60, 58], [130, 55]], line), { pts: [[20, 56], [130, 56]], width: 12 }); assert.deepEqual(snap([[2, 54], [300, 58]], line).pts, [[9, 56], [151, 56]]); assert.equal(snap([[20, 54], [60, 90]], line).width, 14); assert.equal(snap([[20, 154], [60, 156]], line).width, 14);
  assert.ok(hits([[0, 0], [100, 0]], [50, 5], 3, 2.5)); assert.ok(!hits([[0, 0], [100, 0]], [50, 5], 3, 1)); assert.ok(hits([[5, 5]], [6, 6], 2));
});

const f = await start(), b = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }), tag = Date.now().toString(36).slice(-6), A = await f.addUser('p' + tag, '주인'), B = await f.addUser('q' + tag, '친구');
const a = await f.open(b, A, { acceptDownloads: true }), p = a.page, pages = [p];
const shot = async (pg, name) => { if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '-' + name + '.png' }); };
const saved = () => wait(async () => (await p.locator('.status').textContent()) === '저장됨', '저장');
const count = (pg, k = '') => pg.locator('.pdf-page ' + k + ' path').count(), page = (pg, n) => pg.locator('.pdf-page').nth(n - 1);
const drag = async (pg, n, ...pts) => { const r = await page(pg, n).boundingBox(), at = ([x, y]) => [r.x + r.width * x, r.y + r.height * y]; await pg.mouse.move(...at(pts[0])); await pg.mouse.down(); for (const q of pts.slice(1)) await pg.mouse.move(...at(q), { steps: 8 }); await pg.mouse.up(); };
const ready = async (pg) => { await page(pg, 1).locator('canvas').waitFor(); await pg.waitForTimeout(150); };
// 화면에 보이는 색. 쪽 안의 자리(0~1)
const color = async (pg, n, x, y) => { const r = await page(pg, n).boundingBox(), png = (await pg.screenshot({ clip: { x: Math.round(r.x + r.width * x), y: Math.round(r.y + r.height * y), width: 1, height: 1 } })).toString('base64'); return pg.evaluate(async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); }, png); };
const open = async (pg) => { await pg.locator('.attachment button').first().click(); await ready(pg); };
const get = async (fn) => { const [d] = await Promise.all([p.waitForEvent('download'), fn()]); return { name: d.suggestedFilename(), data: readFileSync(await d.path()) }; };
let id;
try {
  await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.title').fill('강의 자료'); await p.locator('main input[type=file]').setInputFiles({ name: '강의.pdf', mimeType: 'application/pdf', buffer: PDF }); await p.locator('.attachment').waitFor(); await saved(); id = p.url().split('/n/')[1];
  await step('메모에서 PDF 를 누르면 앱 안에서 열림', async () => {
    await open(p); assert.equal(await p.locator('.pdf-page').count(), 3); assert.equal(await p.locator('.pdf-count').innerText(), '1 / 3'); assert.equal(await p.locator('.pdf-colors').isVisible(), false); await drag(p, 1, [0.2, 0.2], [0.6, 0.2]); assert.equal(await count(p), 0);
    const r = await page(p, 2).boundingBox(); assert.ok(r.width > r.height); assert.ok(await p.evaluate(() => document.getElementById('app').inert));
  });
  await step('형광펜: 글줄에 맞춰 반듯하게, 글이 없는 곳은 손이 간 대로', async () => {
    await p.getByRole('button', { name: '형광펜' }).click(); await drag(p, 1, [0.12, 0.094], [0.3, 0.098], [0.6, 0.092]); assert.equal(await count(p, '.pdf-light'), 1);
    const one = await p.locator('.pdf-light path').first().evaluate((e) => [e.getAttribute('d'), e.getAttribute('stroke-linecap'), Number(e.getAttribute('stroke-width'))]); const m = /^M([\d.]+) ([\d.]+)L([\d.]+) ([\d.]+)$/.exec(one[0]); assert.ok(m && m[2] === m[4], one.join()); assert.equal(one[1], 'butt'); assert.ok(one[2] > 14 && one[2] < 20, one[2]);
    assert.deepEqual(await color(p, 1, (Number(m[1]) + 1) / 595, Number(m[2]) / 842 - 0.007), [255, 217, 59]);
    await p.getByRole('button', { name: '초록' }).click(); await drag(p, 1, [0.92, 0.3], [0.95, 0.4], [0.92, 0.5]); assert.equal(await count(p, '.pdf-light'), 2); await p.mouse.click(500, 400); assert.equal(await count(p), 2); await shot(p, 'light');
  });
  await step('펜, 되돌리기와 다시 하기', async () => {
    await p.getByRole('button', { name: '펜', exact: true }).click(); await p.getByRole('button', { name: '빨강' }).click(); await drag(p, 1, [0.2, 0.35], [0.4, 0.42], [0.5, 0.3]); assert.equal(await count(p, '.pdf-pen'), 1);
    await p.keyboard.press('Control+z'); assert.equal(await count(p, '.pdf-pen'), 0); assert.equal(await count(p), 2); await p.getByRole('button', { name: '다시 하기' }).last().click(); assert.equal(await count(p, '.pdf-pen'), 1);
  });
  await step('지우개: 닿은 획만', async () => {
    await p.getByRole('button', { name: '지우개' }).click(); await drag(p, 1, [0.88, 0.4], [0.98, 0.4]); assert.equal(await count(p), 2); assert.equal(await count(p, '.pdf-light'), 1); await p.keyboard.press('Control+z'); assert.equal(await count(p), 3);
  });
  await step('확대해도 필기가 제자리', async () => {
    const at = async () => { const r = await page(p, 1).boundingBox(), q = await p.locator('.pdf-pen path').first().boundingBox(); return [(q.x - r.x) / r.width, (q.y - r.y) / r.height, q.width / r.width].map((v) => Math.round(v * 200)); }, was = await at(); await p.keyboard.press('Control+='); await p.keyboard.press('Control+='); await p.waitForTimeout(400); assert.deepEqual(await at(), was); await p.keyboard.press('Control+0'); await p.waitForTimeout(400);
  });
  await step('돌린 쪽과 잘라 낸 쪽에도 쓰고, 함께 보는 사람에게 바로 보임', async () => {
    await f.as(A.id, '', (c) => c.query('select notepia_invite(p_note => $1, p_who => $2, p_role => $3)', [id, B.name, 'view'])); const o = await f.open(b, B), q = o.page; pages.push(q); await q.goto(f.url + '#/n/' + id); await open(q); assert.equal(await count(q), 3); assert.equal(await q.locator('.pdf-tools').count(), 0); await drag(q, 1, [0.2, 0.6], [0.5, 0.6]); assert.equal(await count(q), 3);
    await p.getByRole('button', { name: '형광펜' }).click(); await p.getByRole('button', { name: '분홍' }).click(); for (const n of [2, 3]) { await page(p, n).scrollIntoViewIfNeeded(); await page(p, n).locator('canvas').waitFor(); await p.waitForTimeout(150); await page(p, n).evaluate((e) => e.scrollIntoView({ block: 'start' })); await drag(p, n, [0.2, 0.2], [0.21, 0.22], [0.5, 0.45]); }
    await wait(async () => (await count(q)) === 5, '친구 화면'); await q.keyboard.press('Escape'); assert.equal(await q.locator('.pdf').count(), 0); assert.equal(await q.evaluate(() => document.getElementById('app').inert), false); await o.ctx.close(); assert.equal(await p.locator('.pdf-count').innerText(), '3 / 3');
  });
  await step('저장: 원본은 그대로, 필기까지 넣은 PDF 는 같은 자리에', async () => {
    await p.getByRole('button', { name: 'PDF 저장' }).click(); const raw = await get(() => p.getByRole('menuitem', { name: '원본 저장' }).click()); assert.equal(raw.name, '강의.pdf'); assert.ok(raw.data.equals(PDF));
    await p.getByRole('button', { name: 'PDF 저장' }).click(); const out = await get(() => p.getByRole('menuitem', { name: '필기까지 저장' }).click()); assert.equal(out.name, '강의 (필기).pdf'); assert.equal((await PDFDocument.load(out.data)).getPageCount(), 3); if (process.env.SHOT) writeFileSync(process.env.SHOT + '.pdf', out.data);
    // 저장한 파일을 필기 없이 다시 열어, 화면의 필기와 같은 색이 같은 자리에 있는지 본다
    const spots = await p.evaluate(() => [...document.querySelectorAll('.pdf-page')].flatMap((e, i) => [...e.querySelectorAll('path')].map((q) => { const t = q.getPointAtLength(q.getTotalLength() / 2), v = q.ownerSVGElement.viewBox.baseVal; return [i + 1, t.x / v.width, t.y / v.height]; }))), was = []; assert.equal(spots.length, 5);
    const see = async (list) => { for (const [n, x, y] of spots) { await page(p, n).evaluate((e) => e.scrollIntoView({ block: 'start' })); await page(p, n).locator('canvas').waitFor(); await p.waitForTimeout(250); const r = await page(p, n).boundingBox(); if (r.y + r.height * y > 760) await p.locator('.pdf-scroll').evaluate((e) => e.scrollBy(0, 300)); await p.waitForTimeout(100); list.push(await color(p, n, x, y)); } };
    await see(was); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.locator('.tiptap').click(); await p.keyboard.press('Control+End'); await p.locator('main input[type=file]').setInputFiles({ name: '다시.pdf', mimeType: 'application/pdf', buffer: out.data }); await wait(async () => (await p.locator('.attachment').count()) === 2, '둘째 파일'); await saved();
    await p.locator('.attachment button').nth(1).click(); await ready(p); assert.equal(await count(p), 0); const now = []; await see(now); was.forEach((c, i) => c.forEach((v, k) => assert.ok(Math.abs(v - now[i][k]) < 40, JSON.stringify([spots[i], c, now[i]])))); assert.ok(was.every((c) => Math.min(...c) < 200), JSON.stringify(was));
    await p.goBack(); await wait(async () => (await p.locator('.pdf').count()) === 0, '뒤로 가기로 닫힘'); assert.ok(p.url().endsWith(id));
  });
  await step('새로 고쳐도 남음', async () => {
    await p.reload(); await p.locator('.attachment').first().waitFor(); await open(p); assert.equal(await count(p), 5); await p.getByRole('button', { name: '닫기', exact: true }).click(); await wait(async () => (await p.locator('.pdf').count()) === 0, '닫힘');
  });
  await step('인터넷이 없어도 열고 쓰고, 이어지면 올라감', async () => {
    a.net.down = true; await open(p); await p.getByRole('button', { name: '펜', exact: true }).click(); await drag(p, 1, [0.2, 0.5], [0.5, 0.52]); assert.equal(await count(p), 6); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); a.net.down = false; await p.evaluate(() => window.dispatchEvent(new Event('online'))); await saved();
    const o = await f.open(b, B), q = o.page; pages.push(q); await q.goto(f.url + '#/n/' + id); await open(q); assert.equal(await count(q), 6); await o.ctx.close();
  });
  await step('휴대폰: 손가락은 넘기고, 형광펜을 고르면 쓰고, 두 손가락은 확대. 펜이 닿은 뒤의 손가락은 쓰지 않음', async () => {
    const o = await f.open(b, A, { hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 760 } }), t = o.page; pages.push(t); await t.addInitScript(() => localStorage.setItem('notepia.theme', 'dark')); await t.goto(f.url + '#/n/' + id); await t.locator('.attachment button').first().tap(); await ready(t); const cdp = await o.ctx.newCDPSession(t), n0 = await count(t), top = () => t.locator('.pdf-scroll').evaluate((e) => e.scrollTop);
    const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) }), swipe = async (from, to) => { await touch('touchStart', from); for (let i = 1; i <= 8; i++) await touch('touchMove', [from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8]); await touch('touchEnd'); };
    assert.ok(await t.evaluate(() => document.querySelector('.pdf').scrollWidth <= innerWidth)); await swipe([200, 500], [200, 300]); await t.waitForTimeout(300); assert.ok((await top()) > 100, 'scroll'); assert.equal(await count(t), n0); await t.locator('.pdf-scroll').evaluate((e) => { e.scrollTop = 0; }); await t.waitForTimeout(100);
    await t.getByRole('button', { name: '형광펜' }).tap(); await swipe([80, 400], [300, 420]); assert.equal(await count(t), n0 + 1); assert.equal(await top(), 0); await shot(t, 'phone');
    const w = (await page(t, 1).boundingBox()).width; await touch('touchStart', [150, 300], [250, 300]); for (let i = 1; i <= 8; i++) await touch('touchMove', [150 - i * 8, 300], [250 + i * 8, 300]); await touch('touchEnd'); await t.waitForTimeout(400); assert.ok((await page(t, 1).boundingBox()).width > w * 1.8, 'pinch'); assert.equal(await count(t), n0 + 1); await shot(t, 'phone-zoom');
    await t.evaluate(() => { const e = document.querySelector('.pdf-page'), r = document.querySelector('.pdf-scroll').getBoundingClientRect(), go = (type, id, kind, x, y) => e.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: kind, button: 0, buttons: type === 'pointerup' ? 0 : 1, pressure: 0.5, clientX: r.left + x, clientY: r.top + y })); go('pointerdown', 9, 'pen', 100, 200); go('pointermove', 9, 'pen', 200, 260); go('pointerup', 9, 'pen', 200, 260); go('pointerdown', 10, 'touch', 100, 300); go('pointermove', 10, 'touch', 200, 330); go('pointerup', 10, 'touch', 200, 330); }); assert.equal(await count(t), n0 + 2); await o.ctx.close();
  });
  await step('못 여는 PDF', async () => {
    await p.locator('.tiptap').click(); await p.keyboard.press('Control+End'); await p.locator('main input[type=file]').setInputFiles({ name: '깨짐.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 nothing') }); await wait(async () => (await p.locator('.attachment').count()) === 3, '셋째 파일'); await p.locator('.attachment button').nth(2).click(); await p.getByText('PDF를 열지 못했어요.').waitFor(); assert.equal((await get(() => p.getByRole('button', { name: 'PDF 저장' }).click())).name, '깨짐.pdf'); await p.keyboard.press('Escape');
  });
  assert.deepEqual(pages.flatMap((x) => x.errors), []); console.log('PDF_OK');
} catch (e) { await pages.at(-1).screenshot({ path: '/tmp/pdf.png' }).catch(() => {}); console.error(e.stack.slice(0, 1500), pages.flatMap((x) => x.errors)); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
