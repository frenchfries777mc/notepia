// "/" 메뉴 시험. 먼저 sh test/db.sh keep, node build.mjs. 한글은 진짜 조합 입력(CDP)으로 친다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
import { rank } from '../src/hangul.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
for (const q of ['ㅅ', '수', '수시', '수식', 'ㅅㅅ', 'MATH']) assert.equal(rank('수식 math', q), 0, q);
assert.equal(rank('구분선', '굽'), 0); assert.equal(rank('글머리목록 글머리 목록', '목'), 0); assert.equal(rank('구분선', '분'), 1); assert.equal(rank('수식 math', '표'), -1);

const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), U = await f.addUser('s' + tag, '슬래시');
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const pages = [];
async function note(opts) {
  const o = await f.open(b, U, opts), p = o.page; pages.push(p); await p.goto(f.url + '#/n/' + (await f.as(U.id, '', (c) => c.query('select notepia_create() v'))).rows[0].v);
  const ed = p.locator('.tiptap[contenteditable=true]'); await ed.waitFor(); if (await p.locator('.ai').isVisible()) await p.getByLabel('대화창 닫기').click();
  const cdp = await o.ctx.newCDPSession(p), menu = p.locator('.slash'), names = () => menu.locator('button').allInnerTexts();
  const ime = async (...parts) => { for (const text of parts) await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }); };
  return { p, ed, cdp, menu, names, ime, done: (text) => cdp.send('Input.insertText', { text }) };
}
try {
  const { p, ed, menu, names, ime, done } = await note();
  await step('한글을 조합하는 중에도 찾고, 엔터로 넣음', async () => {
    await ed.click(); await p.keyboard.type('/'); await menu.waitFor(); const all = (await names()).length; assert.ok(all >= 15);
    await ime('ㅍ'); await p.waitForFunction((n) => document.querySelectorAll('.slash button').length < n, all); assert.equal((await names())[0], '표'); await ime('표'); assert.deepEqual(await names(), ['표']);
    await done('표'); await p.keyboard.press('Enter'); await ed.locator('table').waitFor(); await menu.waitFor({ state: 'detached' }); assert.ok(!(await ed.innerText()).includes('/'));
    await p.keyboard.type('/'); await menu.waitFor(); assert.ok(!(await names()).includes('표')); await p.keyboard.press('Escape'); await menu.waitFor({ state: 'detached' }); await p.keyboard.press('Backspace');
  });
  await step('수식, 할 일, 화살표, 없는 낱말', async () => {
    await p.keyboard.press('Control+End'); await p.keyboard.type('/'); await ime('ㅅ', '수', '숫', '수시', '수식'); assert.deepEqual(await names(), ['수식']); await done('수식'); await p.keyboard.press('Enter');
    await p.locator('dialog textarea').fill('x^2'); await p.getByRole('button', { name: '넣기', exact: true }).click(); await ed.locator('[data-type=block-math] .katex').waitFor();
    await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.type('/체크리스트'); await p.keyboard.press('Enter'); await p.keyboard.type('우유'); await ed.locator('ul[data-type=taskList] li', { hasText: '우유' }).waitFor();
    await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await p.keyboard.type('/제목'); await menu.waitFor(); assert.deepEqual(await names(), ['제목 1', '제목 2', '제목 3']); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await p.keyboard.type('큰 제목'); await ed.locator('h1', { hasText: '큰 제목' }).waitFor();
    await p.keyboard.press('Enter'); await p.keyboard.type('/없는말'); await menu.waitFor({ state: 'hidden' }); await p.keyboard.press('Enter'); assert.ok((await ed.innerText()).includes('/없는말'));
  });
  await step('사진은 빈 줄 자리에 들어가고, 다른 곳을 누르면 메뉴가 닫힘', async () => {
    const opened = p.waitForEvent('filechooser'); await p.keyboard.type('/사진'); await menu.waitFor(); await p.keyboard.press('Enter'); const fc = await opened; await fc.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG }); await ed.locator('.photo').waitFor();
    assert.equal(await ed.locator('p', { hasText: '/없는말' }).evaluate((e) => e.nextElementSibling.className.includes('photo')), true);
    await ed.locator(':scope > p').last().click(); await p.keyboard.type('/'); await menu.waitFor(); await p.locator('.title').click(); await menu.waitFor({ state: 'detached' });
  });
  await step('휴대폰: 자판 위 남은 자리에 뜨고, 손가락으로 넘기고 고름', async () => {
    const t = await note({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 760 } });
    await t.p.evaluate(() => { const v = window.visualViewport; Object.defineProperty(v, 'height', { get: () => 400 }); v.dispatchEvent(new Event('resize')); });   // 화면 자판이 올라온 상태
    await t.ed.tap(); for (let i = 0; i < 4; i++) { await t.p.keyboard.type('줄' + i); await t.p.keyboard.press('Enter'); }
    await t.p.keyboard.type('/'); await t.menu.waitFor(); const box = await t.menu.boundingBox(), line = await t.ed.locator('.suggestion').boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 400 && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box)); assert.ok(box.y >= line.y + line.height || box.y + box.height <= line.y, '친 글을 가리지 않음');
    if (process.env.SHOT) await t.p.screenshot({ path: process.env.SHOT + '-phone.png' });
    const x = box.x + 60, y = box.y + box.height - 20; const touch = (type, yy) => t.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: yy == null ? [] : [{ x, y: yy }] }); await touch('touchStart', y); for (let i = 1; i <= 12; i++) await touch('touchMove', y - i * 10); await touch('touchEnd'); await t.p.waitForTimeout(300);
    assert.ok(await t.menu.evaluate((e) => e.scrollTop) > 40); assert.ok(await t.menu.isVisible());
    await t.menu.getByText('구분선').tap(); await t.ed.locator('hr').waitFor(); assert.ok(await t.ed.evaluate((e) => e === document.activeElement), '자판이 내려가지 않음');
    await t.p.keyboard.type('/'); await t.ime('ㅍ', '표'); await t.menu.getByText('표', { exact: true }).tap(); await t.ed.locator('table').waitFor(); assert.ok(!/[/표]/.test(await t.ed.innerText()), await t.ed.innerText());
  });
  if (process.env.SHOT) for (const dark of [0, 1]) { await p.evaluate((d) => { document.documentElement.dataset.theme = d ? 'dark' : 'light'; }, dark); await ed.locator(':scope > p').first().click(); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.type('/'); await menu.waitFor(); await p.screenshot({ path: process.env.SHOT + '-pc' + dark + '.png' }); await p.keyboard.press('Escape'); }
  assert.deepEqual(pages.flatMap((x) => x.errors), []); console.log('SLASH_OK');
} catch (e) { await pages.at(-1).screenshot({ path: '/tmp/slash.png' }); console.error(e.message, pages.flatMap((x) => x.errors)); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
