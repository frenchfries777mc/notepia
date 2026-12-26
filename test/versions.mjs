// 이전 버전 브라우저 시험. 먼저 sh test/db.sh keep, node build.mjs. e2e.mjs 와 같이 돌려도 된다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6);
const A = await f.addUser('va' + tag, '주인'), B = await f.addUser('vb' + tag, '친구');
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const clean = (pg) => pg.locator('main .tiptap').evaluate((e) => { const c = e.cloneNode(true); c.querySelectorAll('.collaboration-carets__caret').forEach((x) => x.remove()); return c.textContent.replace(/[\u2060\ufeff]/g, ''); });
const saved = (pg) => wait(async () => (await pg.locator('.status').innerText()) === '저장됨', '저장');
const a = await f.open(b, A), bb = await f.open(b, B), p = a.page, q = bb.page, dlg = p.locator('dialog.versions'), hist = (pg) => pg.getByRole('button', { name: '이전 버전', exact: true });
const long = '지우면 안 되는 긴 글이에요. '.repeat(20).trim();
let id; const rows = async () => (await f.pool.query('select title, doc::text d, keep, at from notepia_versions where note_id = $1 order by at, saved_at', [id])).rows;
const wipe = async (pg) => { await pg.locator('main .tiptap').click(); await pg.keyboard.press('Control+a'); await pg.keyboard.press('Delete'); };
try {
  await step('빈 메모는 남기지 않고, 다시 열어 고치면 고치기 전 글이 남음', async () => {
    await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.title').fill('원래 제목'); await p.locator('main .tiptap').click(); await p.keyboard.type('처음 글'); await p.keyboard.press('Enter'); await p.keyboard.insertText(long); await saved(p);
    id = p.url().split('/n/')[1]; assert.equal((await rows()).length, 0); await hist(p).click(); await p.getByText('이전 버전이 없어요').waitFor(); assert.equal(await dlg.count(), 0);
    await wait(async () => (await f.pool.query('select title from notepia_notes where id = $1', [id])).rows[0].title === '원래 제목', '제목 저장');
    await f.pool.query("update notepia_notes set updated_at = now() - interval '2 days' where id = $1", [id]); await p.reload(); await p.locator('main .tiptap', { hasText: '처음 글' }).waitFor(); await p.waitForTimeout(300); assert.equal((await rows()).length, 0);
    await p.locator('main .tiptap > p').first().click(); await p.keyboard.press('End'); await p.keyboard.type(' 덧붙임'); await wait(async () => (await rows()).length === 1, '버전'); const [r] = await rows(); assert.ok(r.d.includes('처음 글') && !r.d.includes('덧') && r.title === '원래 제목'); assert.ok(Date.now() - r.at > 86400000);
  });
  await step('한꺼번에 지우기 직전 글이 남고, 미리 본 뒤 되돌림', async () => {
    await saved(p); await wipe(p); await wait(async () => (await rows()).length === 2, '지우기 직전'); await p.locator('.title').fill('바뀐 제목'); await saved(p); await p.waitForTimeout(700);
    await hist(p).click(); await dlg.locator('.ver-page', { hasText: '처음 글 덧붙임' }).waitFor(); assert.equal(await dlg.locator('.ver-list button').count(), 2); assert.ok((await dlg.locator('.ver-list').innerText()).includes('오늘 ')); assert.equal(await dlg.locator('.tiptap').getAttribute('contenteditable'), 'false'); assert.equal((await clean(p)).trim(), '');
    await dlg.getByRole('button', { name: '되돌리기', exact: true }).click(); await dlg.waitFor({ state: 'detached' }); assert.ok((await clean(p)).startsWith('처음 글 덧붙임')); assert.equal(await p.locator('.title').inputValue(), '원래 제목'); await saved(p);
    await wait(async () => (await f.pool.query('select title from notepia_notes where id = $1', [id])).rows[0].title === '원래 제목', '제목'); await p.reload(); await p.locator('main .tiptap', { hasText: '처음 글 덧붙임' }).waitFor();
  });
  await step('열람은 못 보고, 편집은 봄', async () => {
    await f.as(A.id, '', (c) => c.query('select notepia_invite($1, $2, $3)', [id, B.name, 'view'])); await q.goto(f.url + '#/n/' + id); await q.locator('main .tiptap', { hasText: '처음 글' }).waitFor(); assert.equal(await hist(q).count(), 0);
    await f.as(A.id, '', (c) => c.query('select notepia_set_role($1, $2, $3)', [id, B.id, 'edit'])); await q.locator('main .tiptap[contenteditable=true]').waitFor(); assert.equal(await hist(q).count(), 1);
  });
  await step('함께 쓰는 중에 되돌리면 둘 다 바뀌고, 친구가 쓴 글은 버전에 남고, 되돌린 것도 되돌림', async () => {
    await q.locator('main .tiptap > p').last().click(); await q.keyboard.press('End'); await q.keyboard.press('Enter'); await q.keyboard.type('친구가 쓴 줄'); await wait(async () => (await clean(p)).includes('친구가 쓴 줄'), '친구 글');
    await hist(p).click(); await dlg.locator('.ver-list button').last().click(); await wait(async () => { const t = await dlg.locator('.ver-page').innerText(); return t.includes('처음 글') && !t.includes('덧붙임'); }, '첫 버전');
    await q.keyboard.type(' 그리고 더'); await dlg.getByRole('button', { name: '되돌리기', exact: true }).click(); await dlg.waitFor({ state: 'detached' });
    await wait(async () => { const x = await clean(p); return x === (await clean(q)) && !x.includes('덧붙임'); }, '둘 다 되돌아감'); assert.ok((await rows()).some((r) => r.keep && r.d.includes('친구가 쓴 줄')));
    await hist(q).click(); const dq = q.locator('dialog.versions'); await dq.locator('.ver-page', { hasText: '친구가 쓴 줄' }).waitFor(); await dq.getByRole('button', { name: '되돌리기', exact: true }).click(); await wait(async () => { const x = await clean(p); return x === (await clean(q)) && x.includes('덧붙임') && x.includes('친구가 쓴 줄'); }, '다시 되돌림');
    await q.getByRole('button', { name: '되돌리기', exact: true }).click(); await wait(async () => !(await clean(p)).includes('덧붙임'), '되돌리기 단추로도'); await q.getByRole('button', { name: '다시 하기' }).click(); await wait(async () => (await clean(p)).includes('덧붙임'), '다시 하기');
  });
  await step('보는 중에 권한이 없어지면 창이 닫히고, 되돌리기 전에 연결이 끊기면 그대로 둠', async () => {
    const was = await clean(p); await hist(p).click(); await dlg.locator('.ver-list button').last().click(); await wait(async () => !(await dlg.locator('.ver-page').innerText()).includes('덧붙임'), '첫 버전'); a.net.down = true; await dlg.getByRole('button', { name: '되돌리기', exact: true }).click(); await dlg.locator('.error').getByText('서버에 연결하지 못했어요').waitFor(); assert.equal(await clean(p), was); a.net.down = false; await dlg.getByLabel('닫기').click();
    await hist(q).click(); await q.locator('dialog.versions .ver-page', { hasText: '글' }).waitFor(); await f.as(A.id, '', (c) => c.query('select notepia_set_role($1, $2, $3)', [id, B.id, 'view'])); await q.locator('dialog.versions').waitFor({ state: 'detached' }); await q.locator('main .tiptap[contenteditable=false]').waitFor();
  });
  await step('쓰는 동안 3분마다 남음', async () => {
    const d = (await f.open(b, A)).page; await d.clock.install(); await d.goto(f.url + '#/n/' + id); await d.locator('main .tiptap', { hasText: '덧붙임' }).waitFor(); await d.locator('main .tiptap > p').first().click(); await d.keyboard.press('End'); await d.keyboard.type(' 삼분글'); await d.clock.runFor(2000);
    await f.pool.query("update notepia_versions set saved_at = saved_at - interval '20 minutes' where note_id = $1", [id]); assert.ok(!(await rows()).some((r) => r.d.includes('삼분글'))); await d.clock.runFor(181000); await wait(async () => (await rows()).some((r) => r.d.includes('삼분글')), '3분 버전'); assert.deepEqual(d.errors, []); await d.close();
  });
  await step('표, 수식이 든 버전도 그대로, 휴대폰에서도', async () => {
    const t = (await f.open(b, A, { hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } })).page, dt = t.locator('dialog.versions'); await t.goto(f.url + '#/n/' + id); await t.locator('main .tiptap[contenteditable=true]').waitFor();
    const doc = { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '표 속' }] }] }] }] }, { type: 'blockMath', attrs: { latex: 'E=mc^2' } }, { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '한 일' }] }] }] }, { type: 'paragraph' }] };
    await f.as(A.id, '', (c) => c.query('select notepia_version_save($1, $2, $3, null, true)', [id, '표 메모', JSON.stringify(doc)])); await hist(t).tap(); await dt.locator('.ver-page table th', { hasText: '표 속' }).waitFor(); await dt.locator('.ver-page .katex').first().waitFor(); assert.ok(await dt.evaluate((e) => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().right <= innerWidth));
    if (process.env.SHOT) await t.screenshot({ path: process.env.SHOT + '-phone.png' });
    await dt.getByRole('button', { name: '되돌리기', exact: true }).tap(); await t.locator('main .tiptap table th', { hasText: '표 속' }).waitFor(); await t.locator('main .tiptap li[data-checked=true]').waitFor(); await wait(async () => (await p.locator('main .tiptap table th').count()) === 1, 'PC 에도'); assert.deepEqual(t.errors, []); await t.close();
    if (process.env.SHOT) for (const m of ['light', 'dark']) { await p.evaluate((x) => { document.documentElement.dataset.theme = x; }, m); await hist(p).click(); await dlg.locator('.ver-page .tiptap').waitFor(); await dlg.locator('.ver-list button').nth(1).click(); await p.waitForTimeout(400); await p.screenshot({ path: process.env.SHOT + '-' + m + '.png' }); await dlg.getByLabel('닫기').click(); }
  });
  await step('SQL 을 넣기 전에도 쓰는 데 지장 없음', async () => {
    const d = (await f.open(b, A, { noVersions: true })).page; await d.goto(f.url + '#/n/' + id); await d.locator('main .tiptap[contenteditable=true]').waitFor(); await wipe(d); await d.keyboard.type('그냥 씀'); await saved(d); await wait(async () => (await clean(p)).includes('그냥 씀'), '저장'); await hist(d).click(); await d.getByText('서버 준비가 아직').waitFor(); assert.deepEqual(d.errors, []); await d.close();
  });
  assert.deepEqual([...p.errors, ...q.errors], []); console.log('VERSIONS_OK');
} catch (e) { await p.screenshot({ path: '/tmp/ver-a.png' }); await q.screenshot({ path: '/tmp/ver-b.png' }); console.error(e.stack, p.errors, q.errors); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
