// 데이터베이스 시험: 표·보드·달력, 정렬, 거르기, 함께 고치기, AI, 내보내기. 먼저 sh test/db.sh keep, node build.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { start } from './fake.mjs';
import office from '../src/office.cjs';
import * as D from '../src/dbdata.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');

// ---- 계산만 ----
const mk = (body, was) => D.fromGrid('일', ['이름', '상태', '마감', '점수', '끝냄'], body, was), names = (db, v, o) => D.arrange(db, { any: false, sort: [], filters: [], ...v }, o).map((r) => r.cells[db.fields[0].id] || '');
const G = mk([['가10', '할 일', '2026-12-27', '3', '✓'], ['가9', '끝', '2026-12-01 ~ 2026-12-30', '1,200', ''], ['나', '할 일', '', '', ''], ['', '', '2027.1.5', '-2', '']]), db = D.read(G), F = Object.fromEntries(db.fields.map((f) => [f.name, f.id]));
assert.deepEqual(db.fields.map((f) => f.type), ['text', 'select', 'date', 'number', 'check']); assert.deepEqual(db.views.map((v) => v.kind), ['table', 'board', 'calendar']);
assert.deepEqual(names(db, { sort: [{ f: F.이름, d: 'asc' }] }), ['가9', '가10', '나', '']); assert.deepEqual(names(db, { sort: [{ f: F.점수, d: 'desc' }] }), ['가9', '가10', '', '나']);   // 숫자를 숫자로, 빈 칸은 늘 끝
assert.deepEqual(names(db, { sort: [{ f: F.상태, d: 'desc' }, { f: F.이름, d: 'desc' }] }), ['가9', '나', '가10', '']);
const only = (f, op, v = '', more = {}) => names(db, { filters: [{ f: F[f], op, v }], ...more }, { today: '2026-12-27' });
assert.deepEqual(only('상태', 'is', '할 일'), ['가10', '나']); assert.deepEqual(only('마감', 'today'), ['가10', '가9']); assert.deepEqual(only('마감', 'week'), ['가10', '가9']); assert.deepEqual(only('마감', 'after', '2026-12-31'), ['']); assert.deepEqual(only('점수', 'lt', '3'), ['']); assert.deepEqual(only('점수', 'ge', '3'), ['가10', '가9']); assert.deepEqual(only('끝냄', 'yes'), ['가10']); assert.deepEqual(only('이름', 'has', '가'), ['가10', '가9']); assert.equal(only('상태', 'is', '').length, 4);
assert.deepEqual(names(db, { any: true, filters: [{ f: F.끝냄, op: 'yes', v: '' }, { f: F.마감, op: 'empty', v: '' }] }), ['가10', '나']);
assert.deepEqual(D.slot([{ at: 1 }, { at: 2 }], 1), 1.5); assert.equal(D.slot([{ at: 1 }, { at: 1 }], 1), null);
assert.equal(D.linkOf('javascript:alert(1)'), null); assert.equal(D.toDates('2026-02-30'), null);
const md = D.toMd(G), [g] = D.takeMd('앞\n\n' + md + '\n\n뒤').found; assert.deepEqual(D.read(D.fromGrid(...g, G)).rows.map((r) => [r.id, r.cells]), db.rows.map((r) => [r.id, r.cells]));
assert.deepEqual(D.takeMd('[데이터베이스]\n| a\\|b | c |\n|---|---|\n| 1<br>2 | 3 |').found, [['', ['a|b', 'c'], [['1\n2', '3']]]]); assert.equal(D.takeMd('[데이터베이스: x]\n글').found.length, 0);
console.log('ok 정렬, 거르기, 표와 주고받기');

// ---- 진짜 화면 ----
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), A = await f.addUser('q' + tag, '주인'), B = await f.addUser('r' + tag, '친구');
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const ai = { reply: '' }; ai.ai = (r) => (r.prompt.startsWith('<said>') ? 'CHANGE' : ai.reply);
const { page: p } = await f.open(b, A, { ...ai, ai: (r) => ai.ai(r), acceptDownloads: true }), pages = [p], ed = p.locator('.tiptap[contenteditable=true]'), d = p.locator('.db'), pp = p.locator('.db-pop');
const saved = () => wait(async () => (await p.locator('.status').innerText()) === '저장됨', '저장');
const table = (pg = p) => pg.locator('.db').first().evaluate((t) => [...t.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td[data-f]')].map((c) => (c.querySelector('input') ? (c.querySelector('input').checked ? '1' : '') : c.querySelector('div').textContent)).join('|')));
const td = (y, x, pg = p) => pg.locator('.db tbody tr').nth(y).locator('td[data-f]').nth(x), tab = (n, pg = p) => pg.getByRole('tab', { name: n, exact: true }).click();
const write = async (y, x, text, pg = p) => { await td(y, x, pg).click(); await pg.locator('.db-pop :is(textarea, input)').fill(text); await pg.keyboard.press('Enter'); };
const pickOpt = async (y, x, n) => { await td(y, x).click(); await pp.getByRole('button', { name: n, exact: true }).click(); };
const board = (pg = p) => pg.locator('.db-col').evaluateAll((l) => l.map((c) => c.dataset.g + ':' + [...c.querySelectorAll('.db-card strong')].map((x) => x.textContent).join(',')));
const drag = async (from, to, dy = 0) => { const a = await from.boundingBox(), z = await to.boundingBox(); await p.mouse.move(a.x + Math.min(20, a.width / 2), a.y + a.height / 2); await p.mouse.down(); await p.mouse.move(a.x + 40, a.y + 20, { steps: 3 }); await p.mouse.move(z.x + z.width / 2, z.y + z.height / 2 + dy, { steps: 6 }); await p.mouse.up(); };
const month = new Date().toLocaleDateString('sv-SE').slice(0, 8);
try {
  await step('"/" 로 넣고 칸을 채움. 새로 열어도 남음', async () => {
    await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await ed.waitFor(); await p.locator('.title').fill('계획'); if (await p.locator('.ai').isVisible()) await p.getByLabel('대화창 닫기').click();
    await ed.click(); await p.waitForTimeout(600); await ed.click(); await p.keyboard.type('/데이터'); await p.locator('.slash').waitFor(); await p.keyboard.press('Enter'); await d.waitFor(); assert.deepEqual(await table(), ['||', '||', '||']);
    await d.locator('.db-title').fill('할 일'); await write(0, 0, '보고서'); await pickOpt(0, 1, '끝'); await td(0, 2).click(); await pp.locator('input[type=date]').first().fill(month + '08'); await p.keyboard.press('Escape');
    await td(1, 0).click(); await p.keyboard.type('발표'); await p.keyboard.press('Tab'); await pp.locator('input').fill('검토'); await p.keyboard.press('Enter'); await write(2, 0, '독서'); await pickOpt(2, 1, '할 일');
    await d.getByRole('button', { name: '새로 만들기' }).click(); await p.keyboard.type('수학'); await p.keyboard.press('Enter');
    const now = await table(); assert.deepEqual(now.map((r) => r.split('|').slice(0, 2).join('|')), ['보고서|끝', '발표|검토', '독서|할 일', '수학|']); await saved(); await p.reload(); await d.waitFor(); assert.deepEqual(await table(), now); assert.equal(await d.locator('.db-title').inputValue(), '할 일');
  });
  await step('쓰던 칸은 다른 메모로 가도 남음. 키보드와 되돌리기', async () => {
    const url = p.url(); await td(3, 0).click(); await p.keyboard.type(' 풀이'); await p.evaluate(() => { location.hash = '#/'; }); await d.waitFor({ state: 'detached' }); await p.goto(url); await d.waitFor(); assert.equal((await table())[3], '수학 풀이||');
    await td(3, 0).focus(); await p.keyboard.press('ArrowUp'); await p.keyboard.press('Delete'); assert.equal((await table())[2], '|할 일|'); await p.keyboard.press('Control+z'); assert.equal((await table())[2], '독서|할 일|'); await p.keyboard.press('ArrowRight'); assert.equal(await p.evaluate(() => document.activeElement.textContent), '할 일');
  });
  await step('정렬, 거르기, 새 줄은 조건에 맞게 채움', async () => {
    await d.getByRole('button', { name: '정렬' }).click(); await p.keyboard.press('Escape'); await wait(async () => (await table())[0].startsWith('독서'), '이름 차례'); assert.deepEqual((await table()).map((r) => r.split('|')[0]), ['독서', '발표', '보고서', '수학 풀이']);
    await d.getByRole('button', { name: /거르기/ }).click(); await pp.getByLabel('값').selectOption('할 일'); await p.keyboard.press('Escape'); assert.deepEqual(await table(), ['독서|할 일|']); assert.equal(await d.getByRole('button', { name: /거르기/ }).innerText(), '거르기 1');
    await d.getByRole('button', { name: '새로 만들기' }).click(); await p.keyboard.type('운동'); await p.keyboard.press('Enter'); assert.deepEqual(await table(), ['독서|할 일|', '운동|할 일|']);
    await d.getByRole('button', { name: /거르기/ }).click(); await pp.getByLabel('조건 지우기').click(); await p.keyboard.press('Escape'); await d.getByRole('button', { name: /정렬/ }).click(); await pp.getByLabel('정렬 지우기').click(); await p.keyboard.press('Escape'); assert.deepEqual((await table()).map((r) => r.split('|')[0]), ['보고서', '발표', '독서', '수학 풀이', '운동']);
  });
  await step('줄 끌기, 열 추가와 종류, 이름 바꾸기, 숨기기', async () => {
    await td(4, 0).hover(); await drag(p.locator('.db-grip').nth(4), p.locator('.db tbody tr').nth(1), -8); assert.deepEqual((await table()).map((r) => r.split('|')[0]), ['보고서', '운동', '발표', '독서', '수학 풀이']); await p.getByRole('button', { name: '되돌리기', exact: true }).click(); assert.equal((await table())[4].split('|')[0], '운동');
    await d.getByLabel('열 추가').click(); await pp.getByLabel('열 이름').fill('점수'); await pp.getByLabel('열 종류').selectOption('number'); await p.keyboard.press('Escape'); await write(0, 3, '1234.5'); await write(1, 3, '모름'); assert.deepEqual((await table()).slice(0, 2).map((r) => r.split('|')[3]), ['1,234.5', '모름']);
    await d.getByRole('button', { name: '점수' }).click(); await pp.getByText('왼쪽으로').click(); assert.equal((await table())[0].split('|')[2], '1,234.5'); await d.getByRole('button', { name: '점수' }).click(); await pp.getByText('숨기기').click(); assert.equal((await table())[0].split('|').length, 3);
    await td(0, 1).click(); await pp.getByLabel('끝 고치기').click(); await pp.getByLabel('이름', { exact: true }).fill('완료'); await p.keyboard.press('Enter'); await p.keyboard.press('Escape'); assert.equal((await table())[0].split('|')[1], '완료');
  });
  await step('보드: 끌어서 상태와 차례를 바꿈. 카드를 열어 고침', async () => {
    await tab('보드'); assert.deepEqual(await board(), ['할 일:독서,운동', '하는 중:', '완료:보고서', '검토:발표', ':수학 풀이']);
    await drag(d.locator('.db-card', { hasText: '보고서' }), d.locator('.db-card', { hasText: '운동' }), -15); assert.equal((await board())[0], '할 일:독서,보고서,운동'); assert.equal(await p.locator('dialog').count(), 0);
    await drag(d.locator('.db-card', { hasText: '독서' }), d.locator('.db-col').nth(1)); assert.deepEqual((await board()).slice(0, 2), ['할 일:보고서,운동', '하는 중:독서']); await tab('표'); await tab('보드');
    await d.locator('.db-card', { hasText: '운동' }).click(); const pg = p.locator('.db-page'), val = (n) => pg.locator('.db-see[aria-label="' + n + '"]'); await pg.waitFor(); await p.locator('.top .title').fill('달리기'); await val('상태').click(); await pp.getByRole('button', { name: '완료', exact: true }).click(); await val('날짜').click(); await pp.locator('input[type=date]').first().fill(month + '10'); await p.keyboard.press('Escape'); await p.locator('.crumb').click(); await pg.waitFor({ state: 'detached' });
    assert.equal((await board())[2], '완료:달리기'); assert.ok((await d.locator('.db-card', { hasText: '달리기' }).innerText()).includes('10일'));
  });
  await step('달력: 날짜로 끌고, 빈 날을 눌러 만듦', async () => {
    await tab('달력'); await drag(d.locator('.db-ev', { hasText: '달리기' }), d.locator(`.db-day[data-day="${month}20"]`)); await wait(async () => (await d.locator('.db-ev', { hasText: '달리기' }).getAttribute('data-day')) === month + '20', '옮김');
    await d.locator(`.db-day[data-day="${month}22"]`).click(); await pp.getByText('새로 만들기').click(); await p.locator('.db-page').waitFor(); assert.equal(await p.locator('.top .title').evaluate((x) => x === document.activeElement), true); await p.keyboard.type('여행'); await p.locator('.crumb').click(); await d.locator('.db-month').waitFor(); assert.equal(await d.locator('.db-ev', { hasText: '여행' }).getAttribute('data-day'), month + '22');
    await d.getByLabel('다음 달').click(); assert.equal(await d.locator('.db-ev', { hasText: '여행' }).count(), 0); await d.getByText('오늘', { exact: true }).click(); assert.equal(await d.locator('.db-day.today').count(), 1); await tab('표');
  });
  await step('둘이 같은 줄의 다른 칸을 끊긴 채 고쳐도 둘 다 남음', async () => {
    await saved(); await p.getByRole('button', { name: '공유', exact: true }).click(); await p.getByLabel('초대할 사람').fill(B.name); await p.locator('dialog form select').selectOption('edit'); await p.getByRole('button', { name: '초대', exact: true }).click(); await p.locator('.members').getByText('친구').waitFor(); await p.locator('dialog [aria-label=닫기]').click();
    const o = await f.open(b, B), q = o.page; pages.push(q); await q.goto(p.url()); await q.locator('.db').waitFor(); assert.deepEqual(await table(q), await table());
    o.net.down = true; await write(1, 0, '친구 발표', q); await q.getByRole('button', { name: '새로 만들기' }).click(); await q.keyboard.type('친구 줄'); await q.keyboard.press('Enter'); await q.getByLabel('열 추가').click(); await q.locator('.db-pop').getByLabel('열 이름').fill('친구 열'); await q.keyboard.press('Escape');
    await pickOpt(1, 1, '할 일'); await d.getByRole('button', { name: '새로 만들기' }).click(); await p.keyboard.type('내 줄'); await p.keyboard.press('Enter'); await saved(); o.net.down = false;
    await wait(async () => { const x = await table(), y = await table(q); return x.join() === y.join() && x.some((r) => r.startsWith('친구 줄')) && x.some((r) => r.startsWith('내 줄')) && x[1].startsWith('친구 발표|할 일') && x[0].split('|').length === 4; }, '합쳐짐');
    await td(0, 0).click(); await p.locator('.db-pop textarea').fill('쓰는 중'); await write(2, 0, '남이 고침', q); await wait(async () => (await table())[2].startsWith('남이 고침'), '남의 글'); assert.equal(await p.locator('.db-pop textarea').inputValue(), '쓰는 중'); await p.keyboard.press('Enter'); await wait(async () => (await table(q))[0].startsWith('쓰는 중'), '내 글');
  });
  await step('AI 가 고쳐도 보기와 종류가 남고, 새로 만들 수 있음', async () => {
    await saved(); await p.locator('.ai-tab').click(); const c = p.locator('.ai'), ask = async (reply) => { ai.reply = reply; const n = await c.locator('.bot .ai-acts').count(); await c.locator('textarea').fill('고쳐 줘'); await p.keyboard.press('Enter'); await wait(async () => (await c.locator('.bot .ai-acts').count()) > n, 'AI'); };
    await ask('<edit at="1">[데이터베이스: 할 일]\n\n| 이름 | 상태 | 날짜 |\n|---|---|---|\n| 하나 | 하는 중 | 2026-12-01 ~ 2026-12-03 |\n| 둘 | 완료 | |</edit>\n고쳤어요.');
    const sent = f.aiCalls.filter((x) => !x.prompt.startsWith('<said>')).at(-1); assert.ok(sent.prompt.includes('[데이터베이스: 할 일]') && sent.prompt.includes('| 쓰는 중 |')); assert.equal((await table()).length, 2); assert.ok((await table())[0].startsWith('하나|하는 중|')); await tab('보드'); assert.deepEqual((await board()).slice(0, 3), ['할 일:', '하는 중:하나', '완료:둘']); await tab('표');
    await c.locator('.bot').last().getByText('되돌리기').click(); assert.ok((await table()).length > 5);
    await ask('<edit at="1">| 이름 | 상태 |\n|---|---|\n| 표시 빠짐 | 완료 |</edit>'); assert.deepEqual(await table(), ['표시 빠짐|완료']); assert.equal(await ed.locator('.tableWrapper').count(), 0); await c.locator('.bot').last().getByText('되돌리기').click();
    await ask('<add after="end">[데이터베이스: 책]\n| 제목 | 분류 |\n|---|---|\n| 어린 왕자 | 소설 |</add>'); assert.equal(await d.count(), 2); assert.equal(await d.nth(1).getByRole('tab').count(), 2); await c.locator('.bot').last().getByText('되돌리기').click(); assert.equal(await d.count(), 1); await p.getByLabel('대화창 닫기').click();
  });
  await step('내보내기, 찾기, 이전 버전', async () => {
    const get = async (label) => { await p.getByRole('button', { name: '내보내기', exact: true }).click(); const [x] = await Promise.all([p.waitForEvent('download', { timeout: 12000 }), p.locator('dialog').getByRole('button', { name: label, exact: true }).click()]); await p.locator('dialog').waitFor({ state: 'detached' }); return readFileSync(await x.path()); };
    const t = (await get('텍스트')).toString(); assert.ok(t.includes('이름\t상태\t점수\t날짜') && t.includes('보고서\t할 일\t1234.5\t'), t); const m = (await get('Markdown')).toString(); assert.ok(m.includes('**할 일**') && /\| 쓰는 중 +\|/.test(m) && !m.includes('[데이터베이스')); assert.ok(!(await get('HTML')).toString().includes('data-database')); const w = await office.openZip(await get('Word')).text('word/document.xml'); assert.ok(w.includes('<w:tbl>') && w.includes('쓰는 중')); assert.ok((await get('PDF')).length > 1000);
    await p.locator('.side-tools input').fill('쓰는'); await p.locator('.note .found mark', { hasText: '쓰는' }).waitFor(); await p.locator('.note').first().click(); await wait(() => p.evaluate(() => CSS.highlights.has('found')), '찾은 자리'); await p.locator('.side-tools input').fill('');
    await p.getByRole('button', { name: '이전 버전' }).click(); await p.locator('.ver-page .db').waitFor(); await p.locator('dialog [aria-label=닫기]').click();
  });
  await step('복사해 붙이면 따로 된 데이터베이스가 되고, 보통 표와 서로 바꿈', async () => {
    await ed.locator(':scope > p').last().click(); await p.waitForTimeout(600); await p.keyboard.press('ArrowUp'); await ed.locator('.db.ProseMirror-selectednode').waitFor(); await p.keyboard.press('Control+c'); await ed.locator(':scope > p').last().click(); await p.keyboard.press('Control+v'); await wait(async () => (await d.count()) === 2, '붙임');
    await d.nth(1).locator('tbody td[data-f]').first().click(); await p.locator('.db-pop textarea').fill('사본'); await p.keyboard.press('Enter'); assert.ok((await d.nth(0).locator('tbody').innerText()).includes('쓰는 중') && !(await d.nth(1).locator('tbody').innerText()).includes('쓰는 중'));
    await d.nth(1).getByLabel('보기 설정').click(); await pp.getByText('보통 표로 바꾸기').click(); assert.equal(await d.count(), 1); await ed.locator('table td', { hasText: '사본' }).last().click(); await p.getByText('데이터베이스로 바꾸기').click(); assert.equal(await d.count(), 2); assert.ok((await d.nth(1).innerText()).includes('사본')); await d.nth(1).getByLabel('보기 설정').click(); await pp.getByText('데이터베이스 지우기').click(); assert.equal(await d.count(), 1); await saved();
  });
  await step('읽기만 하는 사람은 보기만 바꾸고, 휴대폰에서 손가락으로 끎', async () => {
    const id = p.url().split('/n/')[1]; await p.getByRole('button', { name: '공유', exact: true }).click(); await p.locator('.settings input[type=checkbox]').check(); await p.locator('dialog [aria-label=닫기]').click();
    const v = (await f.open(b, null)).page; pages.push(v); await v.goto(f.url + '#/n/' + id); await v.locator('.db').waitFor(); assert.equal(await v.locator('.db-tools, .db-add, .db-grip').count(), 0); await td(0, 0, v).click(); await v.locator('.db-page').waitFor(); assert.equal(await v.locator('.db-page :is(textarea, input:not([disabled]), button), .tiptap[contenteditable=true], .title:not([readonly])').count(), 0); await v.locator('.crumb').click(); await v.locator('.db-tabs').waitFor(); await tab('보드', v); assert.ok((await board(v)).length > 3);
    const o = await f.open(b, A, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 760 } }), m = o.page; pages.push(m); await m.goto(f.url + '#/n/' + id); await m.locator('.db').waitFor(); if (await m.locator('.ai').isVisible()) await m.getByLabel('대화창 닫기').tap(); await m.getByRole('tab', { name: '보드' }).tap(); await m.locator('.db-card').first().waitFor();
    const cdp = await o.ctx.newCDPSession(m), touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y }] }), was = await board(m), card = m.locator('.db-card').first(), name = await card.locator('strong').innerText(); await card.scrollIntoViewIfNeeded(); const a = await card.boundingBox(), z = await m.locator('.db-col').nth(1).boundingBox();
    await touch('touchStart', a.x + 30, a.y + 15); await m.waitForTimeout(400); for (let i = 1; i <= 8; i++) await touch('touchMove', a.x + 30 + (Math.min(z.x + 40, 370) - a.x - 30) * i / 8, a.y + 15); await touch('touchEnd'); await wait(async () => (await board(m))[1].includes(name), '손가락으로 옮김 ' + was);
    if (process.env.SHOT) for (const n of ['표', '보드', '달력']) { await m.getByRole('tab', { name: n }).tap(); await m.screenshot({ path: process.env.SHOT + '-' + n + '.png' }); }
    assert.equal(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });
  assert.deepEqual(pages.flatMap((x) => x.errors), []); console.log('DATABASE_OK');
} catch (e) { await p.screenshot({ path: '/tmp/database.png' }); console.error(e, pages.flatMap((x) => x.errors)); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
