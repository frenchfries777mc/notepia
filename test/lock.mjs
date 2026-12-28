// 메모 잠금 브라우저 시험. 먼저 sh test/db.sh keep, node build.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6);
const A = await f.addUser('ka' + tag, '주인'), B = await f.addUser('kb' + tag, '친구');
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const w = { ai: () => '네' }, a = await f.open(b, A, { ai: (r) => w.ai(r) }), p = a.page, text = (pg) => pg.locator('main .tiptap').innerText(), saved = (pg) => wait(async () => (await pg.locator('.status').innerText()) === '저장됨', '저장');
const make = async (pg, name, body) => { await pg.goto(f.url); await pg.getByRole('button', { name: '새 메모' }).first().click(); await pg.locator('.title').fill(name); await pg.locator('main .tiptap').click(); await pg.keyboard.type(body); await saved(pg); await pg.locator('.note', { hasText: name }).waitFor(); return pg.url().split('/n/')[1]; };
const row = (pg, name) => pg.locator('.note', { hasText: name }).first(), lockBtn = (pg) => pg.getByRole('button', { name: '메모 잠금' }), pass = (pg) => pg.locator('.blank input[type=password]'), menu = (pg, name) => pg.locator('.menu.pop').getByText(name, { exact: true }).click();
const enter = async (pg, v) => { await pass(pg).fill(v); await pg.locator('.blank').getByRole('button', { name: '열기', exact: true }).click(); };
// 기기에 남은 것을 통째로 읽는다. 본문은 Yjs 조각이라 글자가 그대로 들어 있다
const device = (pg) => pg.evaluate((uid) => new Promise((ok) => { const r = indexedDB.open('notepia.' + uid); r.onsuccess = () => { const s = r.result.transaction('kv').objectStore('kv'), k = s.getAllKeys(), v = s.getAll(); v.onsuccess = () => { r.result.close(); const show = (x) => (x instanceof Uint8Array ? new TextDecoder().decode(x) : x instanceof ArrayBuffer ? '[파일]' : x && typeof x === 'object' ? Object.values(x).map(show).join('|') : String(x)); ok(k.result.map((q, i) => q + '=' + show(v.result[i])).concat(Object.entries(localStorage).map(([q, x]) => q + '=' + x)).join('\n')); }; }; }), A.id);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const say = async (pg, t) => { const c = pg.locator('.ai'), n = await c.locator('.bot .ai-acts').count(); await c.locator('textarea').fill(t); await pg.keyboard.press('Enter'); await wait(async () => (await c.locator('.bot .ai-acts').count()) > n, 'AI 답'); };
const shots = async (pg, name) => { if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '-' + name + '.png' }); };
const cdp = await a.ctx.newCDPSession(p); await cdp.send('WebAuthn.enable');
const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
let id, open;
try {
  await step('비밀번호를 정해 잠그고, 지문을 켬', async () => {
    open = await make(p, '보통 메모', '아무나 봐도 되는 글'); id = await make(p, '일기장', '고래의 비밀'); await p.locator('input[type=file]').setInputFiles({ name: '비밀사진.png', mimeType: 'image/png', buffer: PNG }); await p.locator('.photo img').waitFor(); await saved(p);
    await say(p, '이 글 어때'); await wait(async () => { const d = await device(p); return d.includes('고래의 비밀') && d.includes('photo/' + id) && d.includes('notepia.chat.' + A.id + '.' + id); }, '잠그기 전에는 기기에 있음');
    await lockBtn(p).click(); const d = p.locator('dialog'); await d.getByLabel('새 비밀번호', { exact: true }).fill('123'); await d.getByLabel('새 비밀번호 다시').fill('123'); await d.getByRole('button', { name: '정하기' }).click(); await d.getByText('네 글자 이상').waitFor();
    await d.getByLabel('새 비밀번호', { exact: true }).fill('열려라 1'); await d.getByRole('button', { name: '정하기' }).click(); await d.getByText('서로 달라요').waitFor(); await shots(p, 'set'); await d.getByLabel('새 비밀번호 다시').fill('열려라 1'); await d.getByRole('button', { name: '정하기' }).click();
    await p.locator('dialog[aria-label="지문·얼굴로 열기"]').waitFor(); await shots(p, 'finger'); await p.getByRole('button', { name: '켜기' }).click(); await p.getByText('이제 지문이나 얼굴로').waitFor(); await p.locator('dialog').waitFor({ state: 'detached' });
    assert.ok((await text(p)).includes('고래의 비밀')); await row(p, '일기장').locator('[title="잠근 메모"]').waitFor(); await shots(p, 'open');
  });
  await step('기기에 둔 글, 사진, 대화가 지워지고, 나가면 닫힘', async () => {
    await wait(async () => { const d = await device(p); return !/고래의 비밀|비밀사진/.test(d) && !d.includes('photo/' + id) && !d.includes('notepia.chat.' + A.id + '.' + id); }, '지워짐');
    await p.locator('main .tiptap > p').first().click(); await p.keyboard.press('End'); await p.keyboard.type(' 상어'); await saved(p); assert.ok(!/고래의|상어/.test(await device(p)));
    await row(p, '보통 메모').click(); await wait(async () => (await text(p)).includes('아무나'), '다른 메모'); await wait(async () => (await f.pool.query('select 1 from notepia_unlocks where note_id = $1', [id])).rowCount === 0, '서버에서 닫힘');
    await row(p, '일기장').click(); await pass(p).waitFor(); assert.equal(await p.locator('main .tiptap').count(), 0); await shots(p, 'locked'); assert.ok(!(await p.content()).includes('고래의'));
  });
  await step('찾기와 AI 가 잠긴 글을 못 봄', async () => {
    await p.getByLabel('메모 찾기').fill('고래'); await p.getByText('메모 없음').waitFor(); await p.getByLabel('메모 찾기').fill('아무나'); await wait(async () => (await p.locator('.note').count()) === 1, '다른 메모는 찾음'); await p.getByLabel('메모 찾기').fill('');
    await row(p, '보통 메모').click(); await wait(async () => (await text(p)).includes('아무나'), '열림'); const from = f.aiCalls.length; w.ai = (r) => (r.prompt.includes('<looked>') ? '못 찾았어요' : '<look>find 고래</look><look>list 1</look>'); await say(p, '고래 어디 있지');
    const all = JSON.stringify(f.aiCalls.slice(from)); assert.ok(!/고래의|상어|일기장/.test(all)); assert.ok(f.aiCalls.at(-1).prompt.includes('1 more locked by the user')); w.ai = () => '네';
  });
  await step('틀린 비밀번호는 막고, 맞으면 열리고, 지문으로도 열림', async () => {
    await row(p, '일기장').click(); await enter(p, '아니야'); await p.getByText('비밀번호가 맞지 않아요').waitFor(); await enter(p, '열려라 1'.normalize('NFD')); await wait(async () => (await text(p)).includes('고래의 비밀 상어'), '열림'); await p.waitForFunction(() => { const i = document.querySelector('.photo img'); return i && i.naturalWidth > 0; });
    await p.locator('.ai .bot').first().waitFor(); assert.ok(!(await device(p)).includes('photo/' + id));
    await p.reload(); await p.getByRole('button', { name: '지문·얼굴로 열기' }).click(); await wait(async () => (await text(p)).includes('고래의 비밀 상어'), '지문');
    await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false }); await lockBtn(p).click(); await shots(p, 'menu'); await menu(p, '지금 닫기'); await p.getByRole('button', { name: '지문·얼굴로 열기' }).click(); await p.waitForTimeout(800); assert.equal(await p.locator('main .tiptap').count(), 0); await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
    await p.reload(); await enter(p, '열려라 1'); await wait(async () => (await text(p)).includes('상어'), '다시');
  });
  await step('이전 버전, 내보내기, 공유는 연 동안에만 되고, 잠근 채 공개할 수 없음', async () => {
    await p.getByRole('button', { name: '공유', exact: true }).click(); const box = p.locator('dialog .settings input'); await box.click(); await p.getByText('공개 메모는 잠글 수 없어요').waitFor(); assert.equal(await box.isChecked(), false); await p.getByLabel('닫기', { exact: true }).click();
    await f.as(A.id, '', (c) => c.query('select notepia_version_save($1, $2, $3, null, true)', [open, '', '{"type":"doc"}']));
    await lockBtn(p).click(); await menu(p, '지금 닫기'); await pass(p).waitFor(); assert.equal(await p.getByRole('button', { name: /내보내기|이전 버전|공유/ }).count(), 0);
    for (const q of ['notepia_versions($1)', 'notepia_pull($1, 0)', 'notepia_share_info($1)']) await assert.rejects(f.as(A.id, '', (c) => c.query('select ' + q, [id])), /notepia_locked/);
  });
  await step('쓰다가 끊긴 채 닫혀도 글이 감춰져 남고, 다시 열면 올라감', async () => {
    await enter(p, '열려라 1'); await wait(async () => (await text(p)).includes('상어'), '열림'); a.net.down = true; await p.locator('main .tiptap > p').first().click(); await p.keyboard.press('End'); await p.keyboard.type(' 끊긴동안문어'); await p.locator('.title').fill('일기장 둘째'); await p.locator('.status.off').waitFor(); await p.waitForTimeout(700);
    await lockBtn(p).click(); await menu(p, '지금 닫기'); await pass(p).waitFor({ timeout: 15000 }); const d = await device(p); assert.ok(d.includes('up/' + id) && !d.includes('문어')); a.net.down = false; await p.reload(); await p.waitForTimeout(1500); assert.ok((await device(p)).includes('up/' + id), '잠긴 동안 버리지 않음');
    await enter(p, '열려라 1'); await wait(async () => (await text(p)).includes('상어 끊긴동안문어'), '남음'); await saved(p); await wait(async () => !(await device(p)).includes('up/' + id), '올림');
    await wait(async () => (await f.pool.query('select title from notepia_notes where id = $1', [id])).rows[0].title === '일기장 둘째', '제목'); assert.ok(!(await device(p)).includes('문어'));
  });
  await step('다른 기기: 지문은 안 보이고, 쓰던 화면은 잠그면 닫힘. 친구는 그대로 봄', async () => {
    await f.as(A.id, '', (c) => c.query('select 1')); await p.getByRole('button', { name: '공유', exact: true }).click(); await p.getByLabel('초대할 사람').fill(B.name); await p.getByRole('button', { name: '초대', exact: true }).click(); await p.getByText('초대했어요').waitFor(); await p.getByLabel('닫기', { exact: true }).click();
    const q = (await f.open(b, B)).page; await q.goto(f.url + '#/n/' + id); await wait(async () => (await text(q)).includes('고래의 비밀'), '친구'); assert.equal(await row(q, '일기장').locator('[title="잠근 메모"]').count(), 0); await q.close();
    const o = await f.open(b, A), r = o.page; await r.goto(f.url + '#/n/' + open); await wait(async () => (await text(r)).includes('아무나'), '둘째 기기'); await wait(async () => { const d = await device(r); return d.includes('doc/' + open) && !d.includes('고래의'); }, '받지 않음');
    await row(p, '보통 메모').click(); await wait(async () => (await text(p)).includes('아무나'), '첫 기기'); await lockBtn(p).click(); await p.getByText('잠갔어요').waitFor(); await r.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await pass(r).waitFor(); assert.ok(!/아무나/.test(await device(r))); assert.equal(await r.getByRole('button', { name: '지문·얼굴로 열기' }).count(), 0);
    await enter(r, '열려라 1'); await wait(async () => (await text(r)).includes('아무나'), '둘째에서 열림'); await lockBtn(p).click(); await menu(p, '잠금 없애기'); await p.getByText('잠금을 없앴어요').waitFor(); await p.reload(); await wait(async () => (await text(p)).includes('아무나'), '그냥 열림'); await wait(async () => (await device(p)).includes('아무나'), '다시 기기에 둠'); assert.deepEqual(r.errors, []); await o.ctx.close();
  });
  await step('자리를 비우면 닫힘: 5분 손대지 않거나, 1분 넘게 다른 앱', async () => {
    const o = await f.open(b, A), r = o.page; await r.clock.install(); await r.goto(f.url + '#/n/' + id); await enter(r, '열려라 1'); await wait(async () => (await text(r)).includes('고래의'), '열림');
    for (let i = 0; i < 4; i++) { await r.clock.runFor(60000); await f.pool.query("update notepia_unlocks set until = least(until, now() + interval '100 seconds')"); await r.waitForTimeout(100); } assert.equal(await r.locator('main .tiptap').count(), 1); await wait(async () => (await f.pool.query("select 1 from notepia_unlocks where note_id = $1 and until > now() + interval '90 seconds'", [id])).rowCount === 1, '늘어남');
    await r.clock.runFor(80000); await pass(r).waitFor(); await enter(r, '열려라 1'); await wait(async () => (await text(r)).includes('고래의'), '열림');
    const see = (v) => r.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
    await see('hidden'); assert.equal(await r.locator('main .page').evaluate((e) => getComputedStyle(e).visibility), 'hidden'); await r.clock.runFor(5000); await see('visible'); assert.equal(await r.locator('main .page').evaluate((e) => getComputedStyle(e).visibility), 'visible'); await see('hidden'); await r.clock.fastForward(61000); await see('visible'); await pass(r).waitFor(); assert.deepEqual(r.errors, []); await o.ctx.close();
  });
  await step('비밀번호를 잊으면 하루 뒤에 새로 정하고, 바꾸면 옛것은 안 됨', async () => {
    await p.goto(f.url + '#/n/' + id); await p.getByRole('button', { name: '비밀번호를 잊었어요' }).click(); await shots(p, 'forgot'); await p.getByRole('button', { name: '신청' }).click(); await p.getByText('부터 새 비밀번호를').waitFor(); await f.pool.query("update notepia_lockers set reset_at = now() - interval '1 minute' where user_id = $1", [A.id]);
    await p.reload(); await p.getByRole('button', { name: '새 비밀번호 정하기' }).click(); const d = p.locator('dialog'); await d.getByLabel('새 비밀번호', { exact: true }).fill('새로 정함'); await d.getByLabel('새 비밀번호 다시').fill('새로 정함'); await d.getByRole('button', { name: '정하기' }).click(); await wait(async () => (await p.locator('main .tiptap').count()) && (await text(p)).includes('고래의'), '열림');
    await lockBtn(p).click(); await menu(p, '비밀번호 바꾸기'); await d.getByLabel('지금 비밀번호').fill('새로 정함'); await d.getByLabel('새 비밀번호', { exact: true }).fill('또 바꿈'); await d.getByLabel('새 비밀번호 다시').fill('또 바꿈'); await d.getByRole('button', { name: '바꾸기' }).click(); await p.getByText('비밀번호를 바꿨어요').waitFor();
    await lockBtn(p).click(); await menu(p, '지금 닫기'); for (let i = 0; i < 5; i++) { await enter(p, '새로 정함'); await wait(async () => !(await p.locator('.blank .primary').isDisabled()) && (await p.locator('.blank .error').innerText()), '틀림'); } await p.getByText('1분 뒤에 다시').waitFor(); await f.pool.query('update notepia_lockers set wait_until = null'); await enter(p, '또 바꿈'); await wait(async () => (await p.locator('main .tiptap').count()) && (await text(p)).includes('고래의'), '새 비밀번호');
  });
  await step('휴대폰에서도 보이고, 잠근 메모를 열어서 지울 수 있음', async () => {
    const o = await f.open(b, A, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } }), t = o.page; await t.goto(f.url + '#/n/' + id); await pass(t).waitFor(); await shots(t, 'phone-locked'); await enter(t, '또 바꿈'); await t.locator('main .tiptap').waitFor(); await shots(t, 'phone-open'); assert.ok(await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await lockBtn(t).tap(); await t.locator('.menu.pop').waitFor(); await t.keyboard.press('Escape');
    const del = async () => { await t.getByRole('button', { name: '메모 지우기' }).tap(); await t.locator('.pop').getByText('휴지통으로 옮기기').tap(); await wait(async () => (await f.pool.query('select trashed_at from notepia_notes where id = $1', [id])).rows[0].trashed_at, '휴지통'); };
    await del(); await t.locator('#toast').getByText('되돌리기').tap(); await pass(t).waitFor(); assert.equal(await t.locator('.notice').count(), 0);   // 잠긴 채로는 되살릴 수도, 볼 수도 없다
    await enter(t, '또 바꿈'); await t.locator('.notice').getByText('되살리기').tap(); await wait(async () => !(await f.pool.query('select trashed_at from notepia_notes where id = $1', [id])).rows[0].trashed_at, '되살림'); await pass(t).waitFor(); await enter(t, '또 바꿈'); await t.locator('main .tiptap[contenteditable=true]').waitFor(); await del();
    await t.goto(f.url + '#/trash'); await t.locator('.cx-list').getByRole('button', { name: '완전히 지우기' }).tap(); await pass(t).waitFor(); assert.equal(await t.locator('dialog').count(), 0); await enter(t, '또 바꿈'); await t.locator('.notice').getByText('완전히 지우기').tap(); await t.locator('dialog').getByRole('button', { name: '완전히 지우기', exact: true }).tap(); await wait(async () => (await f.pool.query('select 1 from notepia_notes where id = $1', [id])).rowCount === 0, '지워짐'); assert.deepEqual(t.errors, []); await o.ctx.close();
  });
  await step('SQL 을 넣기 전에는 단추가 없고 나머지는 그대로', async () => {
    const o = await f.open(b, A, { noLock: true }), t = o.page; await t.goto(f.url + '#/n/' + open); await wait(async () => (await t.locator('main .tiptap').count()) && (await text(t)).includes('아무나'), '열림'); assert.equal(await lockBtn(t).count(), 0); assert.deepEqual(t.errors, []); await o.ctx.close();
  });
  assert.deepEqual(p.errors, []); console.log('LOCK_OK');
} catch (e) { await p.screenshot({ path: '/tmp/lock.png' }); console.error(e.stack, p.errors); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
