// 댓글 브라우저 시험. 먼저 sh test/db.sh keep, node build.mjs. SHOT=경로 를 주면 화면을 남긴다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), shot = process.env.SHOT;
const A = await f.addUser('ca' + tag, '주인'), B = await f.addUser('cb' + tag, '친구'), C = await f.addUser('cc' + tag, '손님');
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const a = await f.open(b, A), bb = await f.open(b, B), p = a.page, q = bb.page, ed = (pg) => pg.locator('main .tiptap'), pop = (pg) => pg.locator('.cm-pop'), top = (pg) => pg.locator('.cm-btn');
const marked = (pg) => pg.locator('.cm-text').evaluateAll((l) => l.map((e) => e.textContent).join('|')), offer = (pg) => pg.locator('.bubble').getByRole('button', { name: '댓글' });
const saved = (pg) => wait(async () => (await pg.locator('.status').innerText()) === '저장됨', '저장');
let id; const rows = async () => (await f.pool.query('select id, body, parent_id, resolved_at, at_from, at_to from notepia_comments where note_id = $1 order by created_at', [id])).rows;
// 글에서 그 낱말을 고른다
const pick = async (pg, word) => { await ed(pg).evaluate((e, w) => { const it = document.createTreeWalker(e, 4); for (let n; (n = it.nextNode());) { const i = n.data.indexOf(w); if (i < 0) continue; e.focus(); getSelection().setBaseAndExtent(n, i, n, i + w.length); return; } throw new Error('없음 ' + w); }, word); await offer(pg).waitFor({ state: 'visible' }); };
const leave = async (pg, word, text) => { await pick(pg, word); await offer(pg).click(); await pop(pg).getByRole('textbox').fill(text); await pg.keyboard.press('Enter'); await pop(pg).locator('article', { hasText: text }).waitFor(); };
// 커서를 그 낱말 앞(뒤)에 둔다
const caret = (pg, word, after) => ed(pg).evaluate((e, [w, z]) => { const it = document.createTreeWalker(e, 4); for (let n; (n = it.nextNode());) { const i = n.data.indexOf(w); if (i < 0) continue; e.focus(); getSelection().collapse(n, i + (z ? w.length : 0)); return; } throw new Error('없음 ' + w); }, [word, after]).then(() => pg.waitForTimeout(80));
try {
  await step('열람으로 초대받은 사람이 글을 골라 남기면 주인에게 바로 보임', async () => {
    await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.title').fill('여행 계획'); await ed(p).click();
    await p.keyboard.type('첫날은 부산에 도착해서 점심을 먹어요.'); await p.keyboard.press('Enter'); await p.keyboard.type('둘째 날은 바다를 봐요.'); await saved(p); id = p.url().split('/n/')[1]; assert.equal(await top(p).isVisible(), false);
    await f.as(A.id, '', (c) => c.query('select notepia_invite($1, $2, $3)', [id, B.name, 'view'])); await q.goto(f.url + '#/n/' + id); await ed(q).getByText('첫날은').waitFor(); await wait(async () => (await q.evaluate(() => document.querySelector('.cm-btn') !== null)), '단추');
    await leave(q, '점심', '어디서 먹어요?'); assert.equal(await marked(q), '점심'); assert.equal((await rows()).length, 1);
    await wait(async () => (await marked(p)) === '점심', '주인 화면'); assert.equal((await top(p).innerText()).trim(), '1');
    assert.equal(await p.locator('.status').innerText(), '저장됨');   // 댓글은 글을 바꾸지 않는다
  });
  await step('눌러서 열고 답하면 친구 창에도 바로 나옴. 쓰던 답글은 남음', async () => {
    await p.locator('.cm-text').click(); await pop(p).getByText('어디서 먹어요?').waitFor(); assert.ok(await pop(p).getByText('친구').isVisible()); assert.equal(await pop(p).getByRole('button', { name: '고치기' }).count(), 0);
    await pop(p).getByRole('textbox').fill('쓰다 만 답'); await p.locator('.title').click(); await wait(async () => (await pop(p).count()) === 0, '닫힘'); await p.locator('.cm-text').click(); assert.equal(await pop(p).getByRole('textbox').inputValue(), '쓰다 만 답');
    await pop(p).getByRole('textbox').fill('밀면이요'); await p.keyboard.press('Enter'); await pop(p).locator('article', { hasText: '밀면이요' }).waitFor(); await pop(q).locator('article', { hasText: '밀면이요' }).waitFor(); assert.equal(await pop(p).getByRole('textbox').inputValue(), '');
    if (shot) for (const m of ['light', 'dark']) { await p.evaluate((x) => { document.documentElement.dataset.theme = x; }, m); await p.waitForTimeout(150); await p.screenshot({ path: `${shot}-${m}.png` }); }
    await p.keyboard.press('Escape'); await wait(async () => (await pop(p).count()) === 0, 'Esc');
  });
  await step('앞뒤에 이어 써도 같은 글만, 문단을 나눠도 따라가고 새 자리가 서버에 남음', async () => {
    await caret(p, '점심'); await p.keyboard.type('늦은 '); await caret(p, '점심', true); await p.keyboard.type('밥'); await wait(async () => (await ed(q).innerText()).includes('늦은 점심밥을'), '글'); assert.equal(await marked(p), '점심'); await wait(async () => (await marked(q)) === '점심', '친구');
    const was = (await rows())[0].at_from; await caret(p, '늦은'); await p.keyboard.press('Enter'); assert.equal(await marked(p), '점심'); await wait(async () => (await rows())[0].at_from !== was, '새 자리'); await wait(async () => (await marked(q)) === '점심', '친구도'); assert.equal(await ed(q).locator('p').count(), 3);
    await caret(p, '늦은'); await p.keyboard.press('Backspace'); assert.equal(await ed(p).locator('p').count(), 2); assert.equal(await marked(p), '점심'); await saved(p); await p.waitForTimeout(1300); await p.reload(); await wait(async () => (await marked(p)) === '점심', '다시 열어도');
  });
  await step('글이 지워지면 표시만 없어지고 댓글은 남고, 되돌리면 다시 표시됨', async () => {
    await caret(p, '밥', true); for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace'); await wait(async () => (await marked(p)) === '' && (await marked(q)) === '', '표시 없음'); assert.equal((await top(p).innerText()).trim(), '1');
    await top(p).click(); await pop(p).locator('.cm-list button').first().click(); await pop(p).getByText('밀면이요').waitFor(); assert.ok(await pop(p).locator('.cm-quote', { hasText: '점심' }).isVisible()); await p.keyboard.press('Escape');
    await p.getByRole('button', { name: '되돌리기', exact: true }).click(); await wait(async () => (await marked(p)) === '점심' && (await marked(q)) === '점심', '다시');
  });
  await step('글을 통째로 바꿔도 긴 글이 그대로 있으면 찾아냄', async () => {
    await leave(p, '둘째 날은 바다를 봐요', '좋아요'); await p.keyboard.press('Escape');
    await p.evaluate(() => 0); await ed(p).locator('p').last().click(); await p.keyboard.press('Control+a'); await p.keyboard.press('Delete'); await p.keyboard.insertText('다시 쓴 글: 둘째 날은 바다를 봐요, 정말로. 점심'); await wait(async () => (await marked(p)) === '둘째 날은 바다를 봐요', '찾음'); await wait(async () => (await marked(q)) === '둘째 날은 바다를 봐요', '친구도');
  });
  await step('고치기, 해결, 되돌리기, 다시 열기, 지우기', async () => {
    await q.keyboard.press('Escape'); await top(q).click(); await pop(q).locator('.cm-list button', { hasText: '어디서' }).click(); await pop(q).getByRole('button', { name: '고치기' }).click(); await q.keyboard.press('Control+a'); await q.keyboard.type('뭐 먹어요?'); await q.keyboard.press('Enter'); await pop(q).locator('article', { hasText: '고침' }).getByText('뭐 먹어요?').waitFor();
    await pop(q).getByRole('button', { name: '해결' }).click(); await wait(async () => (await top(p).innerText()).trim() === '1', '해결됨'); await q.locator('#toast').getByRole('button', { name: '되돌리기' }).click(); await wait(async () => (await top(p).innerText()).trim() === '2', '되돌림');
    await p.locator('.cm-text').click(); await pop(p).getByRole('button', { name: '해결' }).click(); await wait(async () => (await marked(q)) === '', '표시 없어짐');
    await top(p).click(); assert.equal(await pop(p).locator('.cm-list button').count(), 2); await pop(p).getByText('해결한 댓글 1개').click(); await pop(p).locator('.cm-list button', { hasText: '좋아요' }).click(); assert.equal(await pop(p).getByRole('textbox').isVisible(), false);
    await pop(p).getByRole('button', { name: '다시 열기' }).click(); await wait(async () => (await marked(q)) === '둘째 날은 바다를 봐요', '다시 열림'); await p.keyboard.press('Escape');
    assert.equal(await q.locator('.cm-text').count(), 1); await q.locator('.cm-text').click(); await pop(q).getByText('좋아요').waitFor(); assert.equal(await pop(q).getByRole('button', { name: '해결' }).count(), 0); assert.equal(await pop(q).getByRole('button', { name: '지우기' }).count(), 0);   // 열람은 남의 댓글을 해결하거나 지우지 못한다
    if (!(await pop(p).count())) await p.locator('.cm-text').click(); await pop(p).getByRole('button', { name: '지우기' }).click(); await p.locator('dialog').getByRole('button', { name: '지우기', exact: true }).click(); await wait(async () => (await pop(q).count()) === 0 && (await marked(q)) === '', '친구 창도 닫힘'); assert.equal((await rows()).length, 2);
  });
  await step('연결이 끊기면 쓴 글이 남고, 다시 보내도 하나', async () => {
    await pick(q, '정말로'); await offer(q).click(); await pop(q).getByRole('textbox').fill('진짜?'); bb.net.down = true; await q.keyboard.press('Enter'); await pop(q).getByText('서버에 연결하지 못했어요').waitFor(); assert.equal(await pop(q).getByRole('textbox').inputValue(), '진짜?'); bb.net.down = false; await pop(q).getByRole('button', { name: '보내기' }).click(); await pop(q).locator('article', { hasText: '진짜?' }).waitFor(); assert.equal((await rows()).filter((r) => r.body === '진짜?').length, 1); await q.keyboard.press('Escape');
  });
  await step('링크로 읽기만 하는 사람에게는 나오지 않고, 공개 편집이면 나옴', async () => {
    await f.as(A.id, '', (c) => c.query('select notepia_settings($1, true, $2)', [id, 'view']));
    for (const who of [C, null]) { const g = (await f.open(b, who)).page; await g.goto(f.url + '#/n/' + id); await ed(g).getByText('다시 쓴 글').waitFor(); await g.waitForTimeout(500); assert.equal(await g.locator('.cm-text').count(), 0); assert.equal(await g.locator('.cm-btn:visible').count(), 0); assert.equal(await offer(g).count(), 0); assert.deepEqual(g.errors, []); await g.close(); }
    await f.as(A.id, '', (c) => c.query('select notepia_settings($1, true, $2)', [id, 'edit'])); const g = (await f.open(b, C)).page; await g.goto(f.url + '#/n/' + id); await wait(async () => (await marked(g)) === '정말로', '공개 편집'); await g.close(); await f.as(A.id, '', (c) => c.query('select notepia_settings($1, false, $2)', [id, 'view']));
  });
  await step('휴대폰에서 남기고, 창이 화면 안에 있음', async () => {
    const t = (await f.open(b, A, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } })).page; await t.goto(f.url + '#/n/' + id); await ed(t).getByText('다시 쓴 글').waitFor(); await wait(async () => (await top(t).innerText()).trim() === '2', '개수');
    await pick(t, '바다'); await offer(t).tap(); await pop(t).getByRole('textbox').fill('해운대로 가요'); await pop(t).getByRole('button', { name: '보내기' }).tap(); await pop(t).locator('article', { hasText: '해운대로' }).waitFor(); await t.waitForTimeout(200);
    const r = await pop(t).evaluate((e) => { const x = e.getBoundingClientRect(); return [x.left, x.right, x.top, x.bottom, innerWidth, innerHeight, document.documentElement.scrollWidth]; }); assert.ok(r[0] >= 0 && r[1] <= r[4] && r[2] >= 0 && r[3] <= r[5] && r[6] <= r[4], r.join()); if (shot) await t.screenshot({ path: shot + '-phone.png' });
    await t.locator('.title').tap(); await top(t).tap(); await pop(t).locator('.cm-list button', { hasText: '해운대' }).waitFor(); if (shot) await t.screenshot({ path: shot + '-phone-list.png' }); await pop(t).locator('.cm-list button', { hasText: '해운대' }).tap(); await pop(t).getByRole('textbox').waitFor(); assert.deepEqual(t.errors, []); await t.close();
  });
  await step('SQL 을 넣기 전에는 댓글만 없고 나머지는 그대로', async () => {
    const d = (await f.open(b, A, { noComments: true })).page; await d.goto(f.url + '#/n/' + id); await ed(d).getByText('다시 쓴 글').waitFor(); await caret(d, '다시'); await d.keyboard.type('또 '); await saved(d); assert.equal(await d.locator('.cm-btn:visible').count(), 0); assert.deepEqual(d.errors, []); await d.close();
  });
  assert.deepEqual([...p.errors, ...q.errors], []); console.log('COMMENTS_OK');
} catch (e) { await p.screenshot({ path: '/tmp/cm-a.png' }); await q.screenshot({ path: '/tmp/cm-b.png' }); console.error(await marked(p), '/', await marked(q), '/', await ed(p).innerText()); console.error(e.stack, p.errors, q.errors); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
