// 데이터베이스의 줄을 페이지로 여는 시험: 속성과 본문, 보기 탭, 함께 쓰기, 찾기, AI, 이전 버전, 복사, 잠금. 먼저 sh test/db.sh keep, node build.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import * as Y from 'yjs';
import { start } from './fake.mjs';
import * as D from '../src/dbdata.js';
import * as P from '../src/dbpages.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');

// ---- 계산만 ----
{
  const para = (t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] }), G = D.fromGrid('책', ['제목', '분류'], [['가', 'x'], ['나', 'y']]), ids = D.read(G).rows.map((r) => r.id), doc = { type: 'doc', content: [G] };
  const full = P.withPages(doc, new Map([[ids[0], { type: 'doc', content: [para('본문')] }], ['없음', { type: 'doc', content: [para('딴것')] }]])), rows = P.rowsIn(full); assert.deepEqual(rows.map((r) => [P.nameOf(r), !!r.page]), [['가', true], ['나', false]]);
  assert.ok(P.pagesMd(full, () => '본문').includes('# 가\n본문')); assert.ok(P.pagesMd(full, () => '본문'.repeat(99), 50).includes('1 more')); assert.equal(P.pagesMd(doc, () => ''), '');
  const again = D.read(D.fromGrid('책', ['제목', '분류'], [['가', 'x'], ['다', 'y']], G)); assert.deepEqual(again.rows.map((r) => r.id), ids);   // AI 가 이름만 바꿔도 같은 줄
  const y = new Y.Doc(), put = (id) => P.fragOf(y, id).insert(0, [new Y.XmlElement('paragraph')]); put(ids[0]); put('gone'); P.fragOf(y, 'gone').get(0).insert(0, [new Y.XmlText('글')]);
  P.tidy(y, doc, 1000); assert.equal(P.fragOf(y, 'gone').length, 1); P.tidy(y, doc, 1000 + 8 * 86400000); assert.equal(P.fragOf(y, 'gone').length, 0); assert.equal(P.fragOf(y, ids[0]).length, 1); console.log('ok 본문 붙이기와 치우기');
}

// ---- 진짜 화면 ----
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), A = await f.addUser('s' + tag, '주인'), B = await f.addUser('t' + tag, '친구');
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { if (process.env.ONLY_UNTIL && step.stop) return; await fn(); console.log('ok', name); };
const ai = { reply: '' }, { page: p } = await f.open(b, A, { ai: (r) => (r.prompt.startsWith('<said>') ? 'CHANGE' : ai.reply), acceptDownloads: true }), pages = [p];
const body = (pg = p) => pg.locator('.scroll > .page > .tiptap'), props = (pg = p) => pg.locator('.db-page'), title = (pg = p) => pg.locator('.top .title'), base = (pg = p) => pg.locator('.tiptap .db'), pp = p.locator('.db-pop');
const saved = (pg = p) => wait(async () => (await pg.locator('.status').innerText()) === '저장됨', '저장'), td = (y, x, pg = p) => base(pg).first().locator('tbody tr').nth(y).locator('td[data-f]').nth(x);
const write = async (y, x, t, pg = p) => { await td(y, x, pg).click(); await pg.locator('.db-pop :is(textarea, input)').fill(t); await pg.keyboard.press('Enter'); };
const openRow = async (y, pg = p) => { await td(y, 0, pg).hover(); await base(pg).first().locator('tbody tr').nth(y).locator('.db-open').click(); await props(pg).waitFor(); }, back = async (pg = p) => { await pg.locator('.crumb').click(); await props(pg).waitFor({ state: 'detached' }); await base(pg).first().waitFor(); };
const type = async (t, pg = p) => { await body(pg).click(); await pg.waitForTimeout(600); await body(pg).click(); await pg.keyboard.type(t); }, names = (pg = p) => base(pg).first().locator('tbody tr').evaluateAll((l) => l.map((r) => r.querySelector('td[data-f] > div').textContent));
let home;
try {
  await step('줄을 페이지로 엶. 속성과 본문을 쓰고, 표와 같은 값. 새로 열어도 남음', async () => {
    await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await body().waitFor(); await title().fill('요리'); if (await p.locator('.ai').isVisible()) await p.getByLabel('대화창 닫기').click();
    await type('/데이터'); await p.locator('.slash').waitFor(); await p.keyboard.press('Enter'); await base().waitFor(); await base().locator('.db-title').fill('레시피'); await write(0, 0, '새우전'); await write(1, 0, '김치찜'); await saved(); home = p.url();
    await openRow(0); assert.ok(p.url().startsWith(home + '/')); assert.equal(await title().inputValue(), '새우전'); assert.equal(await p.title(), '새우전 - 요리 - Notepia'); assert.equal(await p.locator('.crumb').innerText(), '레시피'); assert.equal(await props().locator('.dim', { hasText: '비어 있음' }).count(), 2);
    await props().locator('.db-see[aria-label=상태]').click(); await pp.getByRole('button', { name: '끝', exact: true }).click(); await props().getByRole('button', { name: '속성 추가' }).click(); await pp.getByLabel('열 이름').fill('재료'); await p.keyboard.press('Escape'); await props().locator('textarea[aria-label=재료]').fill('민물 새우'); await title().fill('민물 새우전');
    await type('반죽은 묽게 한다'); await saved(); await p.reload(); await body().waitFor(); assert.ok((await body().innerText()).includes('반죽은 묽게')); assert.equal(await title().inputValue(), '민물 새우전');
    await back(); assert.equal(await td(0, 0).locator('> div').innerText(), '민물 새우전'); assert.equal(await td(0, 1).innerText(), '끝'); assert.equal(await td(0, 3).innerText(), '민물 새우'); assert.ok(!(await p.locator('.scroll').innerText()).includes('반죽은'));
    await write(0, 3, '새우, 부추'); await openRow(0); assert.equal(await props().locator('textarea[aria-label=재료]').inputValue(), '새우, 부추'); await p.goBack(); await base().waitFor(); assert.equal(await p.locator('.notes .note').count(), 1);
  });
  await step('보기 탭: 이름, 복제, 순서, 저마다의 거르기', async () => {
    const tabs = () => base().getByRole('tab').allInnerTexts(), t = (n) => base().getByRole('tab', { name: n, exact: true });
    await base().getByLabel('보기 추가').click(); await pp.getByRole('button', { name: '표', exact: true }).click(); await pp.getByLabel('보기 이름').fill('끝난 것'); await p.keyboard.press('Escape'); assert.equal((await tabs()).at(-1), '끝난 것');
    await base().getByRole('button', { name: /거르기/ }).click(); await pp.getByLabel('값').selectOption('끝'); await p.keyboard.press('Escape'); assert.deepEqual(await names(), ['민물 새우전']);
    await t('표').click(); assert.ok((await names()).length > 1); await t('끝난 것').click(); await t('끝난 것').click(); await pp.getByText('왼쪽으로').click(); assert.equal((await tabs()).at(-2), '끝난 것'); await t('끝난 것').click(); await pp.getByText('복제').click(); await p.keyboard.press('Escape'); assert.equal((await tabs()).filter((x) => x.startsWith('끝난 것')).length, 2); assert.deepEqual(await names(), ['민물 새우전']);
    await t('끝난 것 2').click(); await pp.getByText('이 보기 지우기').click(); await t('표').click(); await saved();
  });
  await step('찾기에는 페이지가 나오고, 목록에는 없음', async () => {
    const q = p.locator('.side-tools input'), hit = p.locator('.notes .note.sheet'); await q.fill('반죽'); await hit.waitFor(); assert.ok((await hit.innerText()).includes('민물 새우전')); await hit.click(); await props().waitFor(); await wait(() => p.evaluate(() => CSS.highlights.has('found')), '찾은 자리');
    await p.evaluate(() => { location.hash = '#/'; }); await props().waitFor({ state: 'detached' }); await q.fill('묽게'); await hit.waitFor(); await hit.click(); await props().waitFor(); await q.fill(''); assert.equal(await p.locator('.notes .note').count(), 1); await back();
  });
  await step('둘이 함께 씀. 댓글은 그 페이지에', async () => {
    await p.getByRole('button', { name: '공유', exact: true }).click(); await p.getByLabel('초대할 사람').fill(B.name); await p.locator('dialog form select').selectOption('edit'); await p.getByRole('button', { name: '초대', exact: true }).click(); await p.locator('.members').getByText('친구').waitFor(); await p.locator('dialog [aria-label=닫기]').click(); await openRow(0);
    const q = (await f.open(b, B)).page; pages.push(q); await q.goto(p.url()); await props(q).waitFor(); assert.ok((await body(q).innerText()).includes('반죽')); if (await q.locator('.ai').isVisible()) await q.getByLabel('대화창 닫기').click();
    await q.keyboard.press('Escape'); await type('', q); await q.keyboard.press('End'); await q.keyboard.type(' 친구가 씀'); await props(q).locator('textarea[aria-label=재료]').fill('친구 재료'); await title(q).fill('친구 새우전');
    await wait(async () => (await body().innerText()).includes('친구가 씀') && (await props().locator('textarea[aria-label=재료]').inputValue()) === '친구 재료' && (await title().inputValue()) === '친구 새우전', '실시간');
    await body().locator('p').first().click({ clickCount: 3 }); await p.locator('.bubble').getByRole('button', { name: '댓글' }).click(); await p.keyboard.type('소금은?'); await p.keyboard.press('Control+Enter'); await p.waitForTimeout(600); await saved();
    // 남이 줄을 지우면 표로 돌아오고, 되돌리면 본문도 온다
    await q.getByRole('button', { name: '페이지 지우기' }).click(); await base().first().waitFor(); await base(q).first().waitFor(); await wait(async () => !(await names()).includes('친구 새우전'), '지움'); await q.locator('#toast button').click(); await wait(async () => (await names()).includes('친구 새우전'), '되돌림');
    const i = (await names()).indexOf('친구 새우전'); await openRow(i); assert.ok((await body().innerText()).includes('친구가 씀')); await back(); await q.close(); pages.pop();
  });
  await step('AI: 메모에서 본문을 읽고, 페이지에서 본문을 고침', async () => {
    const c = p.locator('.ai'), ask = async (reply, n = 0) => { ai.reply = reply; const was = await c.locator('.bot').count(); await c.locator('textarea').fill('고쳐 줘'); await p.keyboard.press('Enter'); await wait(async () => (await c.locator('.bot').count()) > was && !(await c.locator('.busy').count()), 'AI'); await p.waitForTimeout(400); return f.aiCalls.filter((x) => !x.prompt.startsWith('<said>')).at(-1).prompt; };
    await saved(); await p.locator('.ai-tab').click(); assert.ok((await ask('읽었어요.')).includes('친구가 씀')); await p.getByLabel('대화창 닫기').click(); const i = (await names()).indexOf('친구 새우전'); await openRow(i);
    if (!(await c.isVisible())) await p.locator('.ai-tab').click(); const sent = await ask('<edit at="1">센 불에 부친다</edit>\n고쳤어요.'); assert.ok(sent.includes('재료: 친구 재료')); await wait(async () => (await body().innerText()).includes('센 불에'), '고침'); await p.getByLabel('대화창 닫기').click(); await saved();
  });
  await step('내보내기와 이전 버전', async () => {
    const get = async (label) => { await p.getByRole('button', { name: '내보내기', exact: true }).click(); const [x] = await Promise.all([p.waitForEvent('download', { timeout: 12000 }), p.locator('dialog').getByRole('button', { name: label, exact: true }).click()]); await p.locator('dialog').waitFor({ state: 'detached' }); return readFileSync(await x.path()).toString(); };
    const one = await get('Markdown'); assert.ok(/재료 +\| 친구 재료/.test(one) && one.includes('센 불에'), one); await back(); const all = await get('Markdown'); assert.ok(all.includes('## 친구 새우전') && all.includes('센 불에'), all);
    await p.reload(); await base().first().waitFor(); await openRow((await names()).indexOf('친구 새우전')); await type(''); await p.keyboard.press('Control+a'); await p.keyboard.type('지금 글'); await saved();
    await p.getByRole('button', { name: '이전 버전' }).click(); await p.locator('.ver-page').waitFor(); await wait(async () => (await p.locator('.ver-page').innerText()).includes('친구가 씀'), '옛 본문'); await p.locator('dialog').getByRole('button', { name: '되돌리기', exact: true }).click(); await wait(async () => (await body().innerText()).includes('친구가 씀'), '본문을 되돌림'); await p.locator('dialog').waitFor({ state: 'detached' }); await body().focus(); await p.keyboard.press('Control+End'); await p.keyboard.type(' 센 불에'); assert.ok((await body().innerText()).includes('센 불에'), await body().innerText()); await saved();
  });
  await step('복제와 복사해 붙이기에 본문이 따라가고, 따로 고쳐짐. 표로 바꿔도 남음', async () => {
    await back(); const i = (await names()).indexOf('친구 새우전'); await base().first().locator('.db-grip').nth(i).click(); await pp.getByText('복제').click(); await openRow(i + 1); assert.ok((await body().innerText()).includes('센 불에')); await body().focus(); await p.keyboard.press('Control+End'); await p.keyboard.type(' 사본'); assert.ok((await body().innerText()).includes('사본')); await back(); await openRow(i); assert.ok(!(await body().innerText()).includes('사본')); await back();
    await body().locator(':scope > p').last().click(); await p.waitForTimeout(600); await p.keyboard.press('ArrowUp'); await body().locator('.db.ProseMirror-selectednode').waitFor(); await p.keyboard.press('Control+c'); await body().locator(':scope > p').last().click(); await p.keyboard.press('Control+v'); await wait(async () => (await base().count()) === 2, '붙임');
    const second = base().nth(1); await second.locator('tbody tr').nth(i).locator('td[data-f]').first().hover(); await second.locator('.db-open').nth(i).click(); await props().waitFor(); assert.ok((await body().innerText()).includes('센 불에')); await title().fill('붙인 것'); await body().focus(); await p.keyboard.press('Control+End'); await p.keyboard.type(' 따로'); await back(); assert.ok(!(await names()).includes('붙인 것'));
    await base().nth(1).getByLabel('보기 설정').click(); await pp.getByText('보통 표로 바꾸기').click(); await wait(async () => (await base().count()) === 1, '표'); assert.ok((await body().locator('h3', { hasText: '붙인 것' }).count()) === 1 && (await body().innerText()).includes('따로')); await saved();
  });
  await step('페이지 속 데이터베이스의 줄도 페이지. 없는 줄의 주소는 메모로', async () => {
    await openRow(0); const outer = p.url(); await body().click(); await p.waitForTimeout(600); await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.type('/데이터'); await p.locator('.slash').waitFor(); await p.keyboard.press('Enter'); await body().locator('.db').waitFor(); await write(0, 0, '속 줄'); await td(0, 0).hover(); await base().first().locator('.db-open').first().click(); await wait(async () => (await title().inputValue()) === '속 줄', '속'); await type('속 본문'); await saved();
    await p.locator('.crumb').click(); await wait(async () => p.url() === outer, '바깥 페이지로'); await p.evaluate((h) => { location.hash = h; }, '#/n/' + home.split('/n/')[1] + '/nothing'); await base().first().waitFor(); await wait(async () => p.url() === home, '메모로'); assert.equal(await props().count(), 0);
  });
  await step('휴대폰: 열기 단추, 넘치지 않음, 공개 메모는 읽기만', async () => {
    await p.getByRole('button', { name: '공유', exact: true }).click(); await p.locator('.settings input[type=checkbox]').check(); await p.locator('dialog [aria-label=닫기]').click(); await saved();
    const m = (await f.open(b, null, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 760 } })).page; pages.push(m); await m.goto(home); await base(m).first().waitFor(); await base(m).first().locator('.db-open').first().tap(); await props(m).waitFor(); assert.ok((await body(m).innerText()).length > 3);
    assert.equal(await m.locator('.db-page :is(textarea, button), .tiptap[contenteditable=true], [aria-label="페이지 지우기"]').count(), 0); assert.equal(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await m.locator('.crumb').tap(); await base(m).first().waitFor();
  });
  await step('끊긴 채 쓴 페이지도 남고, 잠근 메모의 페이지는 비밀번호를 물음', async () => {
    const o = await f.open(b, B), q = o.page; pages.push(q); await q.goto(f.url); await q.getByRole('button', { name: '새 메모' }).first().click(); await body(q).waitFor(); await title(q).fill('비밀 표'); if (await q.locator('.ai').isVisible()) await q.getByLabel('대화창 닫기').click();
    await type('/데이터', q); await q.locator('.slash').waitFor(); await q.keyboard.press('Enter'); await base(q).waitFor(); await q.locator('.db-body tbody td[data-f]').first().click(); await q.keyboard.type('고래'); await q.keyboard.press('Enter'); await saved(q); await openRow(0, q); await saved(q);
    o.net.down = true; await type('끊긴 채 쓴 글', q); await q.waitForTimeout(1200); await q.reload(); await props(q).waitFor(); assert.ok((await body(q).innerText()).includes('끊긴 채')); o.net.down = false; await saved(q); await q.reload(); await props(q).waitFor(); await q.locator('.note').first().waitFor(); await q.waitForTimeout(500); await back(q); await openRow(0, q);
    await q.getByRole('button', { name: '메모 잠금' }).click(); const d = q.locator('dialog'); await d.getByLabel('새 비밀번호', { exact: true }).fill('열려라 1'); await d.getByLabel('새 비밀번호 다시').fill('열려라 1'); await d.getByRole('button', { name: '정하기' }).click(); await q.waitForTimeout(800); const url = q.url();
    await q.reload(); await q.locator('.blank input[type=password]').waitFor(); assert.ok(!(await q.content()).includes('끊긴')); await q.locator('.side-tools input').fill('끊긴'); await q.getByText('메모 없음').waitFor(); await q.locator('.side-tools input').fill('');
    await q.locator('.blank input[type=password]').fill('열려라 1'); await q.locator('.blank').getByRole('button', { name: '열기', exact: true }).click(); await props(q).waitFor(); assert.ok((await body(q).innerText()).includes('끊긴 채')); assert.equal(q.url(), url);
  });
  assert.deepEqual(pages.flatMap((x) => x.errors), []); console.log('PAGES_OK');
} catch (e) { await p.screenshot({ path: '/tmp/pages.png' }); console.error(e, pages.flatMap((x) => x.errors)); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
