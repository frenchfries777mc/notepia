// 사진과 파일 속 글자 찾기 시험. 먼저 sh test/db.sh keep, node build.mjs. AI 는 가짜다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), A = await f.addUser('ta' + tag, '주인'), B = await f.addUser('tb' + tag, '친구');
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const file = (n) => readFileSync(new URL('files/' + n, import.meta.url)), JPG = file('turned.jpg');
const photo = (name) => ({ name, mimeType: 'image/jpeg', buffer: JPG }), pdf = (name, from) => ({ name, mimeType: 'application/pdf', buffer: file(from) });
const reads = () => f.aiCalls.filter((c) => c.task === 'photo.read'), rows = async () => (await f.pool.query('select t.* from notepia_texts t join notepia_notes n on n.id = t.note_id where n.owner_id = $1 order by t.at', [A.id])).rows;
const say = { ai: null }, ai = (r) => say.ai(r), list = (...t) => t.map((x, i) => '[[' + (i + 1) + ']]\n' + x).join('\n\n');
const a = await f.open(b, A, { ai }), p = a.page;
const make = async (pg, title) => { await pg.goto(f.url); await pg.getByRole('button', { name: '새 메모' }).first().click(); await pg.locator('.title').fill(title); await wait(async () => (await pg.locator('.note', { hasText: title }).count()) === 1, title); return pg.url().split('/n/')[1]; };
const put = async (pg, ...files) => { await pg.locator('input[type=file]').setInputFiles(files); await wait(async () => (await pg.locator('.tiptap .photo, .tiptap .attachment').count()) >= files.length && (await pg.locator('.status').innerText()) === '저장됨', '올리기'); };
const find = async (pg, q, want) => { await pg.getByLabel('메모 찾기').fill(''); await pg.getByLabel('메모 찾기').fill(q); await wait(async () => (await pg.getByText('찾는 중…').count()) === 0 && JSON.stringify(await pg.locator('.note .name').allInnerTexts()) === JSON.stringify(want), q + ' → ' + want); };
const found = (pg) => pg.locator('.note .found').first().innerText();
let id, shared;
try {
  await step('PDF 는 AI 없이 읽고, 결과에 파일 이름과 찾은 말이 보임', async () => {
    say.ai = () => { throw new Error('부르면 안 됨'); };
    id = await make(p, '계약 모음'); await put(p, pdf('임대.pdf', 'plain.pdf')); await wait(async () => (await rows()).length === 1, '서버에 남음'); assert.equal(reads().length, 0);
    await find(p, '2027년 5월까지', ['계약 모음']); assert.ok((await found(p)).startsWith('임대.pdf ')); assert.equal(await p.locator('.note .found mark').innerText(), '2027년 5월까지');
  });
  await step('올린 사진은 한 묶음으로 바로 읽고, 누르면 그 사진으로 감', async () => {
    say.ai = (r) => { assert.ok(r.images.length === 3 && r.prompt.length <= 600); return list('급식표\n목요일 카레라이스', '(없음)', '준비물 리코더'); };
    await make(p, '알림장'); await p.locator('.tiptap').click(); for (let i = 0; i < 40; i++) await p.keyboard.press('Enter'); await wait(async () => (await p.locator('.status').innerText()) === '저장됨', '저장');
    await put(p, photo('급식.jpg'), photo('하늘.jpg'), photo('준비.jpg')); await wait(async () => (await rows()).length === 4, '사진 글자'); assert.equal(reads().length, 1);
    await p.goto(f.url); await find(p, '카레', ['알림장']); assert.ok((await found(p)).includes('급식.jpg 급식표 목요일 카레라이스')); assert.equal(await p.locator('.notes').getByRole('button', { name: '글자 읽기' }).count(), 0);
    await p.locator('.note').click(); await p.locator('.photo.found-file img[alt="급식.jpg"]').waitFor(); await wait(() => p.locator('.found-file').evaluate((e) => { const r = e.getBoundingClientRect(); return r.bottom > 100 && r.top < innerHeight; }), '그 자리로'); assert.equal(await p.locator('.found-file').count(), 1);
    if (process.env.SHOT) { await p.waitForTimeout(500); await p.screenshot({ path: process.env.SHOT + '-found.png' }); }
    await p.getByLabel('메모 찾기').fill(''); assert.equal(await p.locator('.found-file').count(), 0);
  });
  await step('답이 길어 끊기면 하나씩 다시 읽음', async () => {
    const o = { ai: (r) => { o.stop = r.images.length > 1 ? 'max_tokens' : 'end_turn'; return r.images.length > 1 ? list('첫째 고래', '둘째 잘') : '[[1]]\n둘째 돌고래 끝'; } }, z = await f.open(b, A, o), n = reads().length;
    await make(z.page, '긴 사진'); await put(z.page, photo('하나.jpg'), photo('둘.jpg')); await wait(async () => (await rows()).length === 6, '둘 다'); assert.deepEqual(reads().slice(n).map((r) => r.images.length), [2, 1]);
    assert.deepEqual((await rows()).slice(-2).map((r) => r.body), ['첫째 고래', '둘째 돌고래 끝']); assert.deepEqual(z.page.errors, []); await z.ctx.close();
  });
  await step('사용량이 없어 못 읽은 사진과 스캔한 PDF 는 누르면 읽음', async () => {
    say.ai = () => ({ err: 'day' }); shared = await make(p, '함께 보는 글'); await put(p, photo('칠판.jpg'), pdf('스캔.pdf', 'scan.pdf')); await wait(async () => (await rows()).length === 7, '스캔 쪽'); await p.waitForTimeout(300);
    await find(p, '함께', ['함께 보는 글']); const left = p.getByText('글자를 안 읽은 사진'); await left.waitFor(); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-unread.png' });
    await p.locator('.notes').getByRole('button', { name: '글자 읽기' }).click(); await p.getByText('사용량을 다 썼어요').waitFor(); await left.waitFor();
    say.ai = (r) => list(...r.images.map((_, i) => '판서 미분 ' + i)); await p.locator('.notes').getByRole('button', { name: '글자 읽기' }).click(); await wait(async () => (await left.count()) === 0 && (await rows()).every((r) => !r.pages_left.length), '다 읽음'); await find(p, '미분 1', ['함께 보는 글']); assert.ok((await found(p)).startsWith('스캔.pdf '));
  });
  await step('다른 기기와 친구는 다시 읽지 않고, 볼 수 없는 사람은 못 찾음', async () => {
    say.ai = () => { throw new Error('부르면 안 됨'); }; const n = reads().length, z = await f.open(b, B, { ai }), q = z.page; let loads = 0; q.on('request', (r) => { if (/\/object\/(authenticated\/)?notepia\//.test(r.url()) && r.method() === 'GET') loads++; });
    await q.goto(f.url); await q.getByLabel('메모 찾기').waitFor(); await find(q, '미분', []); await f.as(A.id, '', (c) => c.query('select notepia_invite($1, $2)', [shared, B.name])); await find(q, '미분', ['함께 보는 글']); assert.equal(reads().length, n); assert.equal(loads, 0);
    await f.as(A.id, '', (c) => c.query('select notepia_remove($1, $2)', [shared, B.id])); await find(q, '미분', []);
    await wait(async () => (await q.evaluate((k) => new Promise((ok) => { const r = indexedDB.open(k); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').getAllKeys(IDBKeyRange.bound('text/', 'text/\uffff')); g.onsuccess = () => { r.result.close(); ok(g.result.length); }; }; }), 'notepia.' + B.id)) === 0, '기기에서도 지워짐'); assert.deepEqual(q.errors, []); await z.ctx.close();
  });
  await step('SQL 을 넣기 전에도 이 기기에서 찾고, 넣으면 올라감', async () => {
    await f.pool.query('delete from notepia_texts'); const o = { ai: () => list('오로라 관측'), noTexts: true }, z = await f.open(b, A, o), d = z.page; await make(d, '밤하늘'); await put(d, photo('밤.jpg')); await wait(async () => reads().at(-1).images.length === 1, '읽음'); await find(d, '오로라', ['밤하늘']); await find(d, '2027년', ['계약 모음']);
    assert.equal((await rows()).length, 0); await d.reload(); await d.locator('.note').first().waitFor(); await find(d, '오로라', ['밤하늘']); const n = reads().length; o.noTexts = false; await d.reload(); await d.locator('.note').first().waitFor(); await find(d, '오로라', ['밤하늘']); await wait(async () => (await rows()).length >= 2, '올라감'); assert.equal(reads().length, n); assert.deepEqual(d.errors, []); await z.ctx.close();
  });
  await step('인터넷이 없어도 읽어 둔 글은 찾고, 잠근 메모는 건너뜀', async () => {
    say.ai = () => list('판서'); await p.reload(); await p.locator('.note').first().waitFor(); await find(p, '카레', ['알림장']); a.net.down = true; await p.reload(); await p.locator('.note').first().waitFor(); await find(p, '카레', ['알림장']); a.net.down = false;
    const z = await f.open(b, A, { ai }), d = z.page; await d.route('**/rpc/notepia_list', async (r) => { if (r.request().method() !== 'POST') return r.fallback(); const v = await f.as(A.id, '', async (c) => (await c.query('select notepia_list() v')).rows[0].v); return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: v.map((x) => ({ ...x, ...(x.title === '알림장' && { locked: true }) })) }); });
    const n = reads().length; await d.goto(f.url); await d.locator('.note').first().waitFor(); await find(d, '카레', []); await d.goto(f.url + '#/n/' + id); await d.locator('.attachment').waitFor(); assert.equal(reads().length, n); await z.ctx.close();
  });
  assert.deepEqual(p.errors, []); console.log('TEXTS_OK');
} catch (e) { await p.screenshot({ path: '/tmp/texts.png' }); console.error(e.stack, p.errors, (await rows()).map((r) => [r.path.slice(-8), r.body.slice(0, 40), r.pages_left])); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
