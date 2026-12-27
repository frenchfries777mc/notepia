// 오늘 메모 시험. 먼저 sh test/db.sh keep, node build.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6);
const A = await f.addUser('ta' + tag, '주인'), B = await f.addUser('tb' + tag, '친구');
const wait = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const KST = { timezoneId: 'Asia/Seoul' }, a = await f.open(b, A, KST), p = a.page;
const titles = async (u = A) => (await f.as(u.id, '', (k) => k.query('select notepia_list() v'))).rows[0].v.map((n) => n.title).sort();
const today = (pg) => pg.getByRole('button', { name: '오늘 메모' }), title = (pg) => pg.locator('.title').inputValue(), idOf = (pg) => pg.url().split('/n/')[1];
const opened = (pg, t) => wait(async () => (await pg.locator('.title').count()) && (await title(pg)) === t, t), saved = (pg) => wait(async () => (await pg.locator('.status').innerText()) === '저장됨', '저장');
const D27 = '2026년 12월 27일 일요일', D28 = '2026년 12월 28일 월요일';
let id;
try {
  await step('없으면 오늘 날짜로 만들고, 바로 본문에 쓸 수 있음', async () => {
    await p.clock.setFixedTime(new Date('2026-12-26T15:30:00Z')); await p.goto(f.url);   // 한국 시각으로는 27일 0시 30분
    await today(p).dblclick(); await opened(p, D27); id = idOf(p); await wait(() => p.evaluate(() => !!document.activeElement.closest('.tiptap')), '본문에 커서');
    await p.keyboard.type('아침 계획'); await saved(p); assert.deepEqual(await titles(), [D27]);
  });
  await step('있으면 그 메모를 열고, 제목 뒤에 글을 붙여도 찾음', async () => {
    await p.goto(f.url + '#/'); await today(p).click(); await opened(p, D27); assert.equal(idOf(p), id);
    await p.locator('.title').fill(D27 + ' 시험 날'); await p.locator('.note', { hasText: '시험 날' }).waitFor(); await wait(async () => (await titles())[0] === D27 + ' 시험 날', '제목'); await p.goto(f.url + '#/'); await today(p).click(); await opened(p, D27 + ' 시험 날'); assert.equal(idOf(p), id); assert.equal((await titles()).length, 1);
  });
  await step('다른 기기에서 방금 만든 것도 새로 만들지 않고 엶', async () => {
    const o = await f.open(b, A, KST), q = o.page; await q.clock.setFixedTime(new Date('2026-12-28T03:00:00Z')); await p.clock.setFixedTime(new Date('2026-12-28T03:00:00Z'));
    await q.goto(f.url); await q.locator('.note').first().waitFor(); await today(p).click(); await opened(p, D28); assert.notEqual(idOf(p), id);
    await today(q).click(); await opened(q, D28); assert.equal(idOf(q), idOf(p)); assert.equal((await titles()).length, 2); await o.ctx.close();
  });
  await step('남이 공유해 준 같은 날짜 메모는 내 오늘 메모가 아님', async () => {
    const o = await f.open(b, B, KST), q = o.page; await f.as(A.id, '', (k) => k.query("select notepia_invite($1, $2, 'edit')", [idOf(p), B.name]));
    await q.clock.setFixedTime(new Date('2026-12-28T03:00:00Z')); await q.goto(f.url); await q.locator('.note', { hasText: D28 }).waitFor(); await today(q).click(); await opened(q, D28); assert.notEqual(idOf(q), idOf(p)); assert.deepEqual(await titles(B), [D28, D28]); await o.ctx.close();
  });
  await step('끊긴 채로 만들어도 이어지면 제목과 글이 올라감', async () => {
    await p.clock.setFixedTime(new Date('2026-12-29T03:00:00Z')); a.net.down = true; await a.ctx.setOffline(true);
    await today(p).click(); await opened(p, '2026년 12월 29일 화요일'); await p.keyboard.type('비행기 안'); const tmp = idOf(p); await p.waitForTimeout(500); assert.equal((await titles()).length, 2);
    a.net.down = false; await a.ctx.setOffline(false); await wait(async () => (await titles()).includes('2026년 12월 29일 화요일'), '올림'); await wait(async () => idOf(p) !== tmp, '번호'); await saved(p); assert.equal(await p.locator('.tiptap').innerText(), '비행기 안'); assert.equal((await titles()).length, 3);
  });
  await step('제목만 못 올라가도 기기에 남았다가 올라감', async () => {
    await p.clock.setFixedTime(new Date('2026-12-30T03:00:00Z')); await p.route('**/rpc/notepia_rename', (r) => r.abort()); await today(p).click(); await wait(async () => (await titles()).includes(''), '제목 없이 만듦');
    await p.unroute('**/rpc/notepia_rename'); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(async () => (await titles()).includes('2026년 12월 30일 수요일'), '올림'); await opened(p, '2026년 12월 30일 수요일');
  });
  await step('휴대폰: 열어 둔 오늘 메모에서 목록으로 갔다가 눌러도 돌아옴', async () => {
    const o = await f.open(b, A, { ...KST, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), q = o.page; await q.clock.setFixedTime(new Date('2026-12-28T03:00:00Z')); await q.goto(f.url);
    const shut = () => wait(() => q.evaluate(() => !document.getElementById('app').classList.contains('open')), '목록 닫힘');
    await today(q).tap(); await opened(q, D28); await shut(); await q.getByRole('button', { name: '메모 목록 열기' }).tap(); await today(q).tap(); await shut(); assert.equal(await title(q), D28);
    await o.ctx.close();
  });
  await step('로그인하지 않으면 단추가 없음', async () => { const o = await f.open(b, null); await o.page.goto(f.url); await o.page.getByPlaceholder('비밀번호').waitFor(); assert.equal(await today(o.page).count(), 0); await o.ctx.close(); });
  assert.deepEqual(p.errors, []); console.log('TODAY_OK');
} catch (e) { await p.screenshot({ path: '/tmp/today.png' }); console.error(e.stack.split('\n').slice(0, 6).join('\n'), p.url(), p.errors); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
