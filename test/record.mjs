// 녹음 시험. 먼저 sh test/db.sh keep, node build.mjs. 마이크는 브라우저의 가짜 마이크(삑 소리)이고, 녹음과 재생은 진짜로 한다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] }), tag = Date.now().toString(36).slice(-6), A = await f.addUser('ra' + tag, '주인');
const wait = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const only = process.env.ONLY && new RegExp(process.env.ONLY);   // ONLY='잠근' 처럼 고르면 그 시험만
const step = async (name, fn) => { if (only && !only.test(name)) return; await fn(); console.log('ok', name); };
const shot = async (pg, name) => { if (process.env.SHOT) { await pg.waitForTimeout(300); await pg.screenshot({ path: process.env.SHOT + '-' + name + '.png' }); } };
const opts = { permissions: ['microphone', 'clipboard-read', 'clipboard-write'] }, a = await f.open(b, A, opts), p = a.page, idOf = (pg) => pg.url().split('/n/')[1], saved = (pg) => wait(async () => (await pg.locator('.status').innerText()) === '저장됨', '저장');
const make = async (pg, title, body) => { await pg.goto(f.url); await pg.getByRole('button', { name: '새 메모' }).first().click(); await pg.locator('.title').fill(title); await pg.locator('main .tiptap').click(); if (body) await pg.keyboard.type(body); await saved(pg); await pg.locator('.note', { hasText: title }).waitFor(); if (await pg.locator('.ai').isVisible()) await pg.getByLabel('대화창 닫기').click(); await pg.locator('main .tiptap').click(); await pg.keyboard.press('Control+End'); return idOf(pg); };
const mic = (pg) => pg.locator('.tools').getByRole('button', { name: '녹음', exact: true }), bar = (pg) => pg.locator('.rec-bar'), end = (pg) => bar(pg).getByRole('button', { name: '끝내기' }), sounds = (pg) => pg.locator('main .tiptap .sound');
const blocks = (pg) => pg.locator('main .tiptap').evaluate((e) => [...e.children].map((x) => (x.classList.contains('sound') ? '[녹음]' : x.innerText.trim())).filter(Boolean));
const keys = (pg, x) => pg.evaluate(([uid, x]) => new Promise((ok) => { const r = indexedDB.open('notepia.' + uid); r.onsuccess = () => { const s = r.result.transaction('kv').objectStore('kv'), k = s.getAllKeys(), v = s.getAll(); v.onsuccess = () => { r.result.close(); ok(k.result.map((q, i) => [q, v.result[i] && v.result[i].ct ? 'sealed' : v.result[i] instanceof ArrayBuffer ? 'plain' : '']).filter(([q]) => q.startsWith(x))); }; }; }), [A.id, x]);
const clean = async (pg) => { await wait(async () => !(await keys(pg, 'rec')).length, '기기에서 치움'); };
// 조각이 큰 가짜 녹음기: 긴 수업을 빨리 흉내 낸다
const big = () => { const Real = window.MediaRecorder; window.MediaRecorder = class extends EventTarget {
  static isTypeSupported(t) { return Real.isTypeSupported(t); } constructor(s, o) { super(); this.state = 'inactive'; this.mimeType = o.mimeType; }
  give(n) { this.ondataavailable({ data: new Blob([new Uint8Array(n)]) }); } start() { this.state = 'recording'; this.t = setInterval(() => this.state === 'recording' && this.give(3200000), 300); }
  pause() { this.state = 'paused'; } resume() { this.state = 'recording'; } stop() { clearInterval(this.t); this.state = 'inactive'; setTimeout(() => { this.give(10); this.onstop(); }, 20); } }; };
try {
  await step('녹음하는 동안 글을 쓰고, 끝내면 시작한 자리에 들어감', async () => {
    await make(p, '한국사 3강', '첫 줄'); await p.keyboard.press('Enter'); await mic(p).click(); await bar(p).waitFor(); await bar(p).getByText('녹음 중').waitFor();
    await p.keyboard.type('쓰는 글'); await p.keyboard.press('Enter'); await p.keyboard.type('더 쓴 글'); await wait(async () => /0:0[3-9]/.test(await bar(p).innerText()), '시간'); await shot(p, 'bar');
    await end(p).click(); await sounds(p).waitFor(); assert.ok(!(await bar(p).isVisible())); assert.deepEqual(await blocks(p), ['첫 줄', '[녹음]', '쓰는 글', '더 쓴 글']); await saved(p); await clean(p);
    assert.match(await sounds(p).locator('.name').innerText(), /^녹음 \d{4}-\d\d-\d\d \d\d\.\d\d$/);
  });
  await step('재생하고, 원하는 곳으로 옮기고, 빠르게 듣고, 새로고침해도 그대로', async () => {
    await p.reload(); await sounds(p).waitFor(); const s = sounds(p); assert.match(await s.locator('.snd-time').innerText(), /^0:00 \/ 0:0[3-9]$/);
    await s.getByRole('button', { name: '재생', exact: true }).click(); await s.getByRole('button', { name: '멈추기' }).waitFor(); await wait(async () => /^0:0[1-9]/.test(await s.locator('.snd-time').innerText()), '흐름'); await shot(p, 'play');
    await s.getByRole('button', { name: '멈추기' }).click(); const r = await s.locator('input').boundingBox(); await p.mouse.move(r.x + 8, r.y + r.height / 2); await p.mouse.down(); await p.mouse.move(r.x + r.width * 0.7, r.y + r.height / 2, { steps: 5 }); await p.mouse.up();
    await wait(async () => /^0:0[2-9]/.test(await s.locator('.snd-time').innerText()), '옮김'); assert.equal(await sounds(p).count(), 1);
    await s.getByRole('button', { name: '재생 속도' }).click(); assert.equal(await s.locator('.snd-rate').innerText(), '1.5×'); await s.getByRole('button', { name: '재생', exact: true }).click(); await wait(async () => (await s.locator('.snd-time').innerText()).startsWith('0:00') && (await s.getByRole('button', { name: '재생', exact: true }).count()) === 1, '끝나면 처음으로'); assert.equal(await p.locator('.sound.broken').count(), 0);
  });
  await step('잠시 멈춘 동안은 시간이 가지 않고, 다른 메모에 가 있어도 끝내면 그 메모로 돌아와 넣음', async () => {
    const second = await make(p, '회의', '안건'); await mic(p).click(); await bar(p).waitFor(); await p.waitForTimeout(1200); await bar(p).getByRole('button', { name: '잠시 멈추기' }).click(); await bar(p).getByText('녹음 멈춤').waitFor(); const t = await bar(p).locator('.rec-time').innerText(); await p.waitForTimeout(1300); assert.equal(await bar(p).locator('.rec-time').innerText(), t);
    await bar(p).getByRole('button', { name: '이어서 녹음' }).click(); await p.locator('.note', { hasText: '한국사' }).click(); await wait(async () => (await p.locator('.title').inputValue()) === '한국사 3강', '다른 메모'); assert.ok(await bar(p).isVisible());
    await end(p).click(); await wait(async () => idOf(p) === second, '돌아옴'); await sounds(p).waitFor(); assert.deepEqual(await blocks(p), ['안건', '[녹음]']); await saved(p); await clean(p);
  });
  await step('녹음하다 앱이 꺼져도 그때까지의 녹음이 남음', async () => {
    const z = await f.open(b, A, opts), q = z.page, note = await make(q, '꺼진 수업', '글'); await mic(q).click(); await wait(async () => (await keys(q, 'recd/')).length === 1, '기기에 적음'); q.on('dialog', (d) => d.accept());
    await q.goto(f.url + 'privacy.html'); await q.goto(f.url); await q.getByText('메모에 넣지 못한 녹음이 있어요').waitFor(); await q.locator('#toast button').click(); await sounds(q).waitFor(); assert.equal(idOf(q), note); assert.match(await sounds(q).locator('.snd-time').innerText(), /0:0[4-6]$/);
    await sounds(q).getByRole('button', { name: '재생', exact: true }).click(); await wait(async () => /^0:0[1-9]/.test(await sounds(q).locator('.snd-time').innerText()), '남은 것도 재생'); await saved(q); await clean(q); assert.deepEqual(q.errors, []); await z.ctx.close();
  });
  await step('인터넷이 끊긴 채 끝내면 이어질 때 들어감', async () => {
    await make(p, '끊긴 수업', '글'); await mic(p).click(); await bar(p).waitFor(); a.net.down = true; await a.ctx.setOffline(true); await p.waitForTimeout(1000); await end(p).click(); await p.getByText('인터넷에 연결되면 녹음을').waitFor(); assert.equal(await sounds(p).count(), 0); assert.equal((await keys(p, 'rec/')).length, 1);
    a.net.down = false; await a.ctx.setOffline(false); await sounds(p).waitFor(); await saved(p); await clean(p);
  });
  await step('긴 녹음은 10MB 가 넘기 전에 다음 파일로 이어지고, 차례대로 들어감', async () => {
    const z = await f.open(b, A, opts), q = z.page; await z.ctx.addInitScript(big); await make(q, '긴 수업'); await mic(q).click(); await wait(async () => (await sounds(q).count()) === 2, '두 파일'); await end(q).click(); await wait(async () => (await sounds(q).count()) === 3, '세 파일');
    const names = await sounds(q).locator('.name').allInnerTexts(); assert.ok(!/\(/.test(names[0]) && names[1].endsWith('(2)') && names[2].endsWith('(3)'), names.join()); await clean(q); assert.deepEqual(q.errors, []); await z.ctx.close();
  });
  await step('저장 공간이 차면 녹음을 버리지 않고 기기에 받을 수 있음', async () => {
    await make(p, '꽉 참', '글'); const full = (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' }, json: { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' } }) : r.fallback()); await a.ctx.route('**/storage/v1/object/notepia/**', full);
    await mic(p).click(); await bar(p).waitFor(); await p.waitForTimeout(800); await end(p).click(); const d = p.locator('dialog.rec-stuck'); await d.waitFor(); await shot(p, 'full'); const [got] = await Promise.all([p.waitForEvent('download'), d.getByRole('button', { name: '기기에 저장' }).click()]); assert.match(got.suggestedFilename(), /^녹음 .+\.webm$/); await clean(p); assert.equal(await sounds(p).count(), 0); await a.ctx.unroute('**/storage/v1/object/notepia/**', full);
  });
  await step('잠근 메모의 녹음은 기기에 감춰서 두고, 다시 열면 들어감', async () => {
    const z = await f.open(b, A, opts), q = z.page, note = await make(q, '비밀 회의', '글'); await q.getByRole('button', { name: '메모 잠금' }).click(); const d = q.locator('dialog'); await d.getByLabel('새 비밀번호', { exact: true }).fill('열려라 1'); await d.getByLabel('새 비밀번호 다시').fill('열려라 1'); await d.getByRole('button', { name: '정하기' }).click(); await wait(async () => (await q.locator('.lock-btn').getAttribute('aria-pressed')) === 'true', '잠금'); if (await d.count()) await d.getByRole('button', { name: '나중에' }).click();
    await mic(q).click(); await wait(async () => (await keys(q, 'recd/')).length === 1, '적음'); assert.ok((await keys(q, 'recd/')).every(([, v]) => v === 'sealed')); q.on('dialog', (x) => x.accept()); await q.goto(f.url + 'privacy.html'); await q.goto(f.url + '#/n/' + note);
    await q.locator('.blank input[type=password]').fill('열려라 1'); await q.locator('.blank').getByRole('button', { name: '열기', exact: true }).click(); await sounds(q).waitFor(); await clean(q); await z.ctx.close();
  });
  await step('못 넣은 사이에 편집 권한이 없어지면 내 새 메모에 들어감', async () => {
    const B = await f.addUser('rb' + tag, '친구'), one = async (u, sql, args) => (await f.as(u.id, '', (c) => c.query('select ' + sql + ' v', args))).rows[0].v, note = await one(B, 'notepia_create()', []); await one(B, 'notepia_rename($1, $2)', [note, '친구 메모']); await one(B, 'notepia_invite($1, $2, $3)', [note, A.name, 'edit']);
    const z = await f.open(b, A, opts), q = z.page; await q.goto(f.url + '#/n/' + note); await mic(q).click(); await wait(async () => (await keys(q, 'recd/')).length === 1, '적음'); q.on('dialog', (x) => x.accept()); await q.goto(f.url + 'privacy.html'); await one(B, 'notepia_remove($1, $2)', [note, A.id]);
    await q.goto(f.url); const copy = q.locator('.note', { hasText: '(사본)' }); await copy.waitFor(); await copy.click(); await sounds(q).waitFor(); await saved(q); await clean(q); await z.ctx.close();
  });
  await step('마이크를 막으면 알려 주고, 지우기와 올린 소리 파일도 됨', async () => {
    const z = await f.open(b, A, {}), q = z.page; await z.ctx.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError')); }); await make(q, '막힘', '글'); await mic(q).click(); await q.getByText('마이크를 쓸 수 없어요').waitFor(); assert.ok(!(await bar(q).isVisible()));
    await q.locator('input[type=file]').setInputFiles({ name: '강의.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('x') }); await sounds(q).waitFor(); await saved(q); await sounds(q).getByRole('button', { name: '재생', exact: true }).click(); await q.locator('.sound.broken').waitFor(); await sounds(q).getByRole('button', { name: '지우기' }).click(); assert.equal(await sounds(q).count(), 0); await z.ctx.close();
  });
  await step('휴대폰 화면에서 막대와 재생 단추가 가려지지 않음', async () => {
    const id = await make(p, '휴대폰', '글'); await mic(p).click(); await bar(p).waitFor(); await p.waitForTimeout(1000); await end(p).click(); await sounds(p).waitFor(); await saved(p);
    const z = await f.open(b, A, { ...opts, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), q = z.page; await q.goto(f.url + '#/n/' + id); await sounds(q).waitFor(); await mic(q).click(); await bar(q).waitFor(); await q.waitForTimeout(1000); await shot(q, 'phone'); const r = await end(q).boundingBox(), t = await q.locator('.top').boundingBox(); assert.ok(r.x >= 0 && r.x + r.width <= 390 && t.y >= r.y + r.height - 2, JSON.stringify([r, t]));
    assert.ok(await sounds(q).evaluate((e) => e.scrollWidth <= e.clientWidth + 1)); await end(q).click(); await wait(async () => (await sounds(q).count()) === 2, '넣음'); assert.deepEqual(q.errors, []); await z.ctx.close();
  });
  assert.deepEqual(p.errors, []); console.log('녹음 시험 통과');
} catch (e) { console.error(e); console.error(p.errors); await p.screenshot({ path: '/tmp/record-fail.png' }); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
