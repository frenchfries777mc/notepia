// 표 계산 시험. 먼저 sh test/db.sh keep, node build.mjs. SHOT=이름 을 주면 화면을 남긴다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { start } from './fake.mjs';
import { parseFormula, parseNumber, reckon, untold } from '../src/calc.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const sum = (...a) => reckon('합계', a.map(parseNumber).filter(Boolean)).text, avg = (...a) => reckon('평균', a.map(parseNumber).filter(Boolean)).text;
for (const [got, want] of [[sum('3,000원', '2,000원'), '5,000원'], [sum('0.1', '0.2'), '0.3'], [sum('$1.50', '$2.50'), '$4.00'], [sum('1만원', '5,000원'), '15,000원'], [sum('1만원', '2만원'), '3만원'], [sum('-500', '200'), '-300'], [sum('1kg', '500g'), '단위가 달라요'],
  [sum('3일', '2일'), '5일'], [sum('1반', '80', '90'), '170 (1칸 제외)'], [sum(), '0'], [avg(), '–'], [avg('80', '85', '90', '91'), '86.5'], [avg('1', '2', '2'), '1.67'], [avg('80점', '90점'), '85점']]) assert.equal(got, want);
for (const x of ['2026-12-27', '10:30', '010-1234-5678', '3~5', '1/2', '사과', '1,23', '']) assert.equal(parseNumber(x), null, x);
assert.deepEqual(parseFormula('= SUM( 왼쪽 )'), { name: '합계', dir: '왼쪽' }); assert.equal(parseFormula('=합계 메모'), null); assert.equal(untold('| =합계 → 3,000원 | =평균(왼쪽) → 2 |'), '| =합계 | =평균(왼쪽) |');

const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), A = await f.addUser('c' + tag, '계산'), B = await f.addUser('d' + tag, '친구');
const step = async (name, fn) => { await fn(); console.log('ok', name); }, pages = [];
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const table = (rows, head = true) => '<table>' + rows.map((r, y) => '<tr>' + r.map((c) => (y || !head ? `<td>${c}</td>` : `<th>${c}</th>`)).join('') + '</tr>').join('') + '</table>';
let told = '';
async function open(user, id, opts) {
  const o = await f.open(b, user, opts), p = o.page; pages.push(p); await p.goto(f.url + '#/n/' + id); const ed = p.locator('main .tiptap'); await ed.waitFor(); if (await p.locator('.ai').isVisible()) await p.getByLabel('대화창 닫기').click();
  const cell = (r, c) => ed.locator('tr').nth(r).locator('td, th').nth(c), press = (t) => p.locator('.table-tools').getByRole('button', { name: t, exact: true }).click();
  const paste = async (html) => { await ed.click(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await p.evaluate((t) => { const d = new DataTransfer(); d.setData('text/html', t); document.querySelector('main .tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, html); await ed.locator('table').waitFor(); };
  const reads = (r, c, want) => wait(async () => (await cell(r, c).innerText()).trim() === want, `${r},${c} = ${want}`).catch(async (e) => { throw new Error(e.message + ' / ' + await ed.locator('table').innerText()); });
  return { ...o, p, ed, cell, press, paste, reads };
}
const make = async () => (await f.as(A.id, '', (c) => c.query('select notepia_create() v'))).rows[0].v;
try {
  const id = await make(), a = await open(A, id, { acceptDownloads: true, ai: (r) => { if (r.prompt.startsWith('<said>')) return 'CHANGE'; told = JSON.stringify(r); return /표 만들어/.test(told) ? '<add after="end">| 물건 | 값 | 수 | 할인 | 금액 |\n|---|---|---|---|---|\n| 귤 | 1,000원 | 3 | 0.5 | =B2*C2*$D$2 → 9원 |</add>넣었어요.' : '네'; } }), { p, ed, cell, press, paste, reads } = a;
  await step('숫자 칸에서 누르면 맨 아래에 줄이 생기고, 숫자를 고치면 바로 바뀜', async () => {
    await paste(table([['물건', '2026'], ['사과', '3,000원'], ['배', '2,000원']])); await cell(1, 1).click(); await press('합계');
    await reads(3, 1, '5,000원'); await reads(3, 0, '합계'); await press('합계'); assert.equal(await ed.locator('tr').count(), 4);
    await press('평균'); await reads(4, 1, '2,500원'); await reads(3, 1, '5,000원');
    await cell(1, 1).click(); await p.keyboard.press('End'); await p.keyboard.press('Backspace'); await p.keyboard.press('Backspace'); await p.keyboard.type('5원'); await reads(3, 1, '5,005원');
    await press('행 추가'); await cell(2, 1).click(); await p.keyboard.type('1만원'); await reads(4, 1, '15,005원');
  });
  await step('커서가 있으면 식이 보이고, 지우거나 바꿀 수 있음', async () => {
    await cell(4, 1).click(); await wait(async () => /^=합계\s*15,005원$/.test((await cell(4, 1).innerText()).trim()), '식'); await press('평균'); await wait(async () => (await cell(4, 1).innerText()).includes('=평균'), '바뀜'); await press('합계');
    await p.keyboard.press('Backspace'); await wait(async () => (await cell(4, 1).innerText()).trim() === '=합', '지움'); await p.keyboard.type('계'); await cell(1, 0).click(); await reads(4, 1, '15,005원');
    await p.locator('.title').click(); await reads(4, 1, '15,005원'); await cell(4, 1).click(); for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace'); await cell(1, 0).click(); await reads(4, 1, '');
  });
  await step('빈 칸에서는 그 자리에, 옆줄 합계와 전체 합계', async () => {
    await paste(table([['반', '국어', '수학', '합'], ['1반', '80', '90', ''], ['2반', '70', '60', ''], ['', '', '', '']]));
    await cell(1, 3).click(); await press('합계'); await cell(2, 3).click(); await press('합계'); await cell(3, 3).click(); await press('합계'); await cell(3, 1).click(); await press('평균'); await cell(1, 0).click();
    await reads(1, 3, '170'); await reads(2, 3, '130'); await reads(3, 3, '300'); await reads(3, 1, '75');
  });
  await step('여러 열을 고르면 열마다', async () => {
    await cell(1, 1).click(); const x = await cell(1, 1).boundingBox(), y = await cell(2, 2).boundingBox(); await p.mouse.move(x.x + 20, x.y + 10); await p.mouse.down(); await p.mouse.move(y.x + 20, y.y + 10, { steps: 6 }); await p.mouse.up();
    assert.equal(await ed.locator('.selectedCell').count(), 4); await press('합계'); await cell(1, 0).click(); await reads(4, 1, '150'); await reads(4, 2, '150'); await reads(3, 1, '75');
  });
  await step('"/" 메뉴와 한글 조합으로 쓴 식', async () => {
    await paste(table([['값'], ['1.5'], ['2'], ['']])); await cell(3, 0).click(); await p.keyboard.type('/합'); await p.locator('.slash').waitFor(); assert.deepEqual(await p.locator('.slash button').allInnerTexts(), ['합계']); await p.keyboard.press('Enter'); await cell(1, 0).click(); await reads(3, 0, '3.5');
    await cell(3, 0).click(); for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace'); await p.keyboard.type('='); const cdp = await a.ctx.newCDPSession(p);
    for (const t of ['ㅍ', '펴', '평']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: 1, selectionEnd: 1 }); await cdp.send('Input.insertText', { text: '평' }); for (const t of ['ㄱ', '규', '균']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: 1, selectionEnd: 1 });
    await p.waitForTimeout(150); await cdp.send('Input.insertText', { text: '균' }); await wait(async () => /^=평균\s*1\.75$/.test((await cell(3, 0).innerText()).trim()), '조합'); await cell(1, 0).click(); await reads(3, 0, '1.75');
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await wait(async () => (await cell(3, 0).innerText()).includes('=평균'), '화살표로 들어감');
  });
  await step('칸 주소로 쓴 식: 칸을 눌러 넣고, 아래로 채우고, 줄이 바뀌면 주소도 따라감', async () => {
    const src = async (r, c, want) => wait(async () => (await cell(r, c).evaluate((e) => (e.querySelector('.calc-src') || e).textContent)) === want, `${r},${c} 식 ${want}`).catch(async (e) => { throw new Error(e.message + ' / ' + await cell(r, c).innerHTML()); });
    await paste(table([['물건', '값', '수', '금액'], ['사과', '3,000원', '2', ''], ['배', '2,000원', '3', ''], ['감', '500원', '10', '']])); await cell(1, 1).click(); await press('계산');
    assert.equal(await cell(1, 3).innerText(), '='); assert.equal(await cell(2, 1).getAttribute('data-cell'), 'B3'); assert.equal(await ed.locator('[data-cell]').count(), 16);
    await cell(1, 1).click(); await p.keyboard.type(' * '); await cell(1, 2).click(); await src(1, 3, '=B2 * C2'); await p.keyboard.type(' * 1'); await src(1, 3, '=B2 * C2 * 1'); assert.equal(await ed.locator('em').count(), 0); assert.equal(await ed.locator('.calc-used').count(), 2);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-cell.png' });
    await press('아래로 채우기'); await src(2, 3, '=B3 * C3 * 1'); await reads(3, 3, '5,000원'); assert.ok(!(await p.locator('.table-tools').getByText('아래로 채우기').isVisible()));
    await p.keyboard.press('Enter'); await wait(async () => (await cell(2, 3).innerText()).includes('=B3'), '엔터로 아래 칸'); await reads(1, 3, '6,000원');
    await cell(1, 1).click(); assert.equal(await ed.locator('[data-cell]').count(), 0); await press('합계'); await cell(1, 3).click(); await press('합계'); await cell(1, 0).click(); await reads(4, 3, '17,000원');
    await cell(1, 0).click(); await press('행 추가'); await src(3, 3, '=B4 * C4 * 1'); await reads(3, 3, '6,000원'); await src(1, 3, '=B2 * C2 * 1');
    await p.waitForTimeout(700); await cell(1, 0).click(); await press('열 추가'); await src(1, 4, '=C2 * D2 * 1'); await reads(1, 4, '6,000원');
    await p.getByRole('button', { name: '되돌리기', exact: true }).click(); await wait(async () => (await ed.locator('tr').first().locator('th').count()) === 4, '되돌림'); await src(1, 3, '=B2 * C2 * 1');
    await cell(3, 3).click(); for (let i = 0; i < 4; i++) await p.keyboard.press('Backspace'); await cell(1, 0).click();
    await cell(1, 2).click(); await press('열 지우기'); await cell(1, 0).click(); await reads(1, 2, '지운 칸이 들어 있어요');
    await p.locator('.title').click(); await cell(1, 2).click(); await p.keyboard.press('End'); for (let i = 0; i < 20; i++) await p.keyboard.press('Backspace'); await p.keyboard.type('=B2 / '); assert.ok(!(await p.locator('.slash').isVisible())); await p.keyboard.type('3'); await cell(1, 0).click(); await reads(1, 2, '1,000원');
  });
  await step('친구 화면에서도 바뀌고, 읽기만 하는 사람은 답만 봄', async () => {
    await paste(table([['물건', '값'], ['사과', '100'], ['배', '200']])); await cell(1, 1).click(); await press('합계'); await reads(3, 1, '300'); await wait(async () => (await p.locator('.status').innerText()) === '저장됨', '저장');
    await f.as(A.id, '', (c) => c.query('select notepia_invite($1, $2, $3)', [id, B.name, 'view']));
    const q = await open(B, id); await q.reads(3, 1, '300'); await q.cell(3, 1).click(); await q.reads(3, 1, '300'); await cell(1, 1).click(); await p.keyboard.press('End'); await p.keyboard.type('0'); await q.reads(3, 1, '1,200');
  });
  await step('내보내기, AI, 이전 버전에도 답이 나감', async () => {
    await p.locator('.title').fill('계산'); await p.getByRole('button', { name: '내보내기', exact: true }).click(); const [d] = await Promise.all([p.waitForEvent('download'), p.locator('dialog').getByRole('button', { name: '텍스트', exact: true }).click()]);
    assert.ok(readFileSync(await d.path(), 'utf8').includes('합계\t1,200')); await reads(3, 1, '1,200');
    await p.getByRole('button', { name: /탈로릭|AI/ }).last().click(); await p.locator('.ai textarea').fill('얼마야?'); await p.keyboard.press('Enter'); await wait(() => told.includes('=합계 → 1,200'), 'AI 가 받은 글'); await p.getByLabel('대화창 닫기').click();
    await f.as(A.id, '', async (c) => { const t = (x) => ({ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: x }] }] }] }); await c.query('select notepia_version_save($1, $2, $3, null, true)', [id, '옛것', JSON.stringify({ type: 'doc', content: [{ type: 'table', content: ['7', '8', '=합계'].map(t) }] })]); });
    await p.getByLabel('이전 버전').click(); await wait(async () => (await p.locator('.ver-page td').last().innerText()).trim() === '15', '이전 버전'); await p.keyboard.press('Escape');
  });
  await step('AI 가 적은 식의 * 와 $ 가 기울임이나 수식이 되지 않음', async () => {
    await p.locator('.ai-tab').click(); await p.locator('.ai textarea').fill('메모에 표 만들어 넣어 줘'); await p.keyboard.press('Enter'); const last = ed.locator('table').last().locator('td').last(); await wait(async () => (await ed.locator('table').count()) === 2 && (await last.innerText()).trim() === '1,500원', 'AI 의 식'); assert.equal(await last.evaluate((e) => e.querySelector('.calc-src').textContent), '=B2*C2*$D$2');
    await p.getByRole('button', { name: '되돌리기', exact: true }).first().click(); await wait(async () => (await ed.locator('table').count()) === 1, '되돌림'); await p.getByLabel('대화창 닫기').click();
  });
  await step('데이터베이스로 바꾸면 식 대신 답이 남음', async () => {
    await cell(1, 1).click(); await press('데이터베이스로 바꾸기'); const db = ed.locator('.db'); await db.waitFor(); const t = await db.locator('tbody').innerText(); assert.ok(t.includes('1,200') && !t.includes('='), t);
    await p.getByRole('button', { name: '되돌리기', exact: true }).click(); await db.waitFor({ state: 'detached' }); await reads(3, 1, '1,200');
  });
  await step('대화창을 열어 좁아져도 표 단추는 한 줄', async () => {
    await cell(1, 1).click(); await p.locator('.ai-tab').click(); await cell(1, 1).click(); assert.ok(await p.locator('.table-tools').evaluate((e) => e.offsetHeight) < 45); await p.locator('.table-tools').getByText('표 지우기').scrollIntoViewIfNeeded();
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-ai.png' }); await p.getByLabel('대화창 닫기').click();
  });
  if (process.env.SHOT) for (const dark of [0, 1]) { await p.evaluate((d) => { document.documentElement.dataset.theme = d ? 'dark' : 'light'; }, dark); await cell(3, 1).click(); await p.screenshot({ path: process.env.SHOT + '-pc' + dark + '.png' }); }
  await step('휴대폰에서 단추로', async () => {
    const t = await open(A, await make(), { hasTouch: true, isMobile: true, viewport: { width: 390, height: 760 } }); await t.paste(table([['물건', '값'], ['사과', '10'], ['배', '20']])); await t.cell(1, 1).tap(); await t.p.locator('.table-tools').getByRole('button', { name: '합계' }).tap(); await t.reads(3, 1, '30');
    await t.paste(table([['물건', '값', '수', '금액'], ['사과', '10', '3', '']])); await t.cell(1, 3).tap(); await t.p.locator('.table-tools').getByRole('button', { name: '계산', exact: true }).tap(); await t.cell(1, 1).tap(); await t.p.keyboard.type('*'); await t.cell(1, 2).tap(); await wait(async () => /^=B2\*C2\s*30$/.test((await t.cell(1, 3).innerText()).trim()), '눌러서 주소 넣기'); if (process.env.SHOT) await t.p.screenshot({ path: process.env.SHOT + '-phone-cell.png' });
    await t.paste(table([['물건', '값'], ['사과', '10'], ['배', '20']])); await t.cell(1, 1).tap(); await t.p.locator('.table-tools').getByRole('button', { name: '합계' }).tap(); await t.reads(3, 1, '30');
    await t.cell(3, 1).tap(); await wait(async () => (await t.cell(3, 1).innerText()).includes('=합계'), '눌러서 식 보기'); if (process.env.SHOT) await t.p.screenshot({ path: process.env.SHOT + '-phone.png' });
  });
  assert.deepEqual(pages.flatMap((x) => x.errors), []); console.log('CALC_OK');
} catch (e) { await pages.at(-1).screenshot({ path: '/tmp/calc.png' }); console.error(e.stack, pages.flatMap((x) => x.errors)); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
