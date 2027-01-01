// 발표 시험. 먼저 sh test/db.sh keep, node build.mjs. 말소리는 만든 소리 파일이고, 알아듣는 쪽(브라우저의 음성 인식, /listen)은 흉내만 낸다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
// 2초 말하고 1.5초 쉬는 소리
const SND = '/tmp/notepia-talk.wav', n = 16000 * 3.5, w = Buffer.alloc(44 + n * 2); w.write('RIFF', 0); w.writeUInt32LE(36 + n * 2, 4); w.write('WAVEfmt ', 8); w.writeUInt32LE(16, 16); w.writeUInt16LE(1, 20); w.writeUInt16LE(1, 22); w.writeUInt32LE(16000, 24); w.writeUInt32LE(32000, 28); w.writeUInt16LE(2, 32); w.writeUInt16LE(16, 34); w.write('data', 36); w.writeUInt32LE(n * 2, 40);
for (let i = 0; i < 16000 * 2; i++) w.writeInt16LE(Math.round(Math.sin(i * 0.08) * 9000 * (0.6 + 0.4 * Math.sin(i * 0.002))), 44 + i * 2); writeFileSync(SND, w);
const f = await start(), b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-audio-capture=' + SND, '--autoplay-policy=no-user-gesture-required'] }), tag = Date.now().toString(36).slice(-6), A = await f.addUser('pa' + tag, '발표자');
const wait = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); }, shot = async (pg, name) => { if (process.env.SHOT) { await pg.waitForTimeout(600); await pg.screenshot({ path: process.env.SHOT + '-' + name + '.png' }); } };
const PHONE = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }, MIC = { permissions: ['microphone'] };
const fakeSR = () => { window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.sr = this; this.list = []; } abort() { this.gone = true; } say(t, done) { const k = this.list.findIndex((x) => !x.isFinal), x = Object.assign([{ transcript: t }], { isFinal: !!done }); if (k < 0) this.list.push(x); else this.list[k] = x; this.onresult({ resultIndex: 0, results: this.list }); } }; };
const LINES = ['안녕하세요, 저는 김민수입니다.', '오늘은 토마토를 키운 이야기를 하겠습니다.', '토마토는 물을 많이 주면 안 됩니다.'];
const make = async (pg, title, lines) => { await pg.goto(f.url); await pg.getByRole('button', { name: '새 메모' }).first().click(); await pg.locator('.title').fill(title); await pg.locator('main .tiptap').click(); for (const [i, l] of lines.entries()) { if (i) await pg.keyboard.press('Enter'); await pg.keyboard.type(l); } await wait(async () => pg.evaluate(() => !document.querySelector('.status').textContent.includes('저장 중')), '저장'); await pg.waitForTimeout(700); return pg.url().split('/n/')[1]; };
const btn = (pg, name = '발표 시작') => pg.locator('.top').getByRole('button', { name }), green = (pg) => pg.locator('main .tiptap').evaluate((e) => [...e.children].map((p) => [...p.querySelectorAll('.talk-read')].map((x) => x.textContent).join('')));
const color = (pg) => pg.locator('main .tiptap p').first().evaluate((p) => getComputedStyle(p.querySelector('.talk-read') || p).color);
const a = await f.open(b, A, MIC), p = a.page; await a.ctx.addInitScript(fakeSR); let note;
try {
  await step('읽은 글자만 초록색이 되고, 끝내면 돌아오고, 메모에는 안 남음', async () => {
    note = await make(p, '토마토 키우기', LINES); const plain = await color(p), html = await p.locator('main .tiptap').innerHTML();
    const z = await f.open(b, A, MIC), q = z.page; await q.goto(f.url + '#/n/' + note); await q.locator('main .tiptap p').nth(2).waitFor();
    await btn(p).click(); await btn(p, '발표 끝내기').waitFor(); assert.equal(await p.evaluate(() => sr.lang), 'ko-KR'); assert.ok(await p.evaluate(() => !document.activeElement.closest('.tiptap')));
    await p.evaluate(() => sr.say('토마토 키우기', true)); assert.ok(await p.locator('.title.talk-read').count());
    await p.evaluate(() => sr.say('안녕하세요 저는')); assert.deepEqual(await green(p), ['안녕하세요, 저는', '', '']); assert.notEqual(await color(p), plain);
    await p.evaluate(() => { sr.say('안녕하세요 저는 김밍수입니다', true); sr.say('오늘은 토마토를'); }); assert.deepEqual(await green(p), [LINES[0], '오늘은 토마토를', '']); await shot(p, 'pc');
    assert.deepEqual(await green(q), ['', '', '']);
    await p.evaluate(() => { sr.onend(); sr.say('토마토를 키운 이야기를 하겠습니다', true); }); assert.deepEqual(await green(p), [LINES[0], LINES[1], '']);
    await btn(p, '발표 끝내기').click(); await wait(async () => (await color(p)) === plain, '원래 색'); assert.deepEqual(await green(p), ['', '', '']); assert.equal(await p.locator('.title.talk-read').count(), 0); assert.ok(await p.evaluate(() => sr.gone)); assert.equal(await p.locator('main .tiptap').innerHTML(), html); await z.ctx.close();
  });
  await step('발표하는 동안 글이 바뀌어도 읽은 자리를 지키고, 다시 켜면 처음부터', async () => {
    await btn(p).click(); await p.evaluate(() => sr.say('안녕하세요 저는 김민수입니다', true)); await p.locator('main .tiptap p').first().click({ position: { x: 2, y: 5 } }); await p.keyboard.press('Home'); await p.keyboard.type('앗 '); await p.evaluate(() => sr.say('오늘은 토마토를', true)); assert.deepEqual(await green(p), [LINES[0], '오늘은 토마토를', '']);
    await btn(p, '발표 끝내기').click(); await btn(p).click(); assert.deepEqual(await green(p), ['', '', '']); await p.locator('.note').first().click(); await p.evaluate(() => { location.hash = ''; }); await wait(async () => p.evaluate(() => !!sr.gone), '메모를 나가면 마이크도 꺼짐');
  });
  await step('긴 글은 읽는 곳을 따라 스크롤', async () => {
    const long = Array.from({ length: 40 }, (_, i) => '문단 ' + String.fromCharCode(44032 + i * 588 % 11172, 44060 + i * 300) + ' 이야기'); await make(p, '긴 글', [...long, '마지막으로 호랑이는 줄무늬가 있습니다.']); await p.locator('.scroll').evaluate((e) => { e.scrollTop = 0; }); await btn(p).click(); await p.evaluate(() => sr.say('마지막으로 호랑이는 줄무늬가 있습니다', true));
    await wait(async () => p.locator('.scroll').evaluate((e) => e.scrollTop > 300), '스크롤'); assert.ok(await p.locator('main .tiptap p').last().isVisible()); await btn(p, '발표 끝내기').click();
  });
  await step('미리보기 뒤에 숨은 HTML 코드는 읽을 글이 아님', async () => {
    await make(p, 'HTML', ['']); await p.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', '<div><p>숨은 코드 속의 글입니다</p></div>'); document.querySelector('main .tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
    await wait(async () => p.locator('main .tiptap').evaluate((e) => e.textContent.includes('숨은 코드')), '붙여넣기'); await btn(p).click(); await p.evaluate(() => sr.say('숨은 코드 속의 글입니다', true)); assert.equal(await p.locator('.talk-read').count(), 0); await btn(p, '발표 끝내기').click();
  });
  const sent = []; let reply = () => ({ json: { text: '' } }); const ears = (ctx) => ctx.route('**/listen?**', async (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }); sent.push({ lang: new URL(r.request().url()).searchParams.get('lang'), b: r.request().postDataBuffer() }); await new Promise((ok) => setTimeout(ok, 150)); return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, ...reply(sent.length) }); });
  await step('아이폰: 말할 때만 소리를 보내고, 알아들은 데까지 초록색', async () => {
    const z = await f.open(b, A, { ...PHONE, ...MIC }), q = z.page; await ears(z.ctx); await q.goto(f.url + '#/n/' + note); await q.locator('main .tiptap p').nth(2).waitFor(); reply = (k) => ({ json: { text: k === 1 ? '안녕하세요' : k === 2 ? '안녕하세요 저는 김민수입니다' : '오늘은 토마토를' } });
    await shot(q, 'phone-before'); await btn(q).click(); await wait(async () => (await green(q))[1] === '오늘은 토마토를', '초록색'); await shot(q, 'phone');
    for (const { b: x, lang } of sent) { assert.equal(lang, 'ko'); assert.equal(x.subarray(0, 4) + '' + x.subarray(8, 12), 'RIFFWAVE'); assert.equal(x.readUInt16LE(20), 7); assert.ok(x.length > 8000 && x.length < 130000, '길이 ' + x.length); }
    await q.waitForTimeout(7000); const many = sent.length; assert.ok(many < 16, '너무 자주 보냄 ' + many); await btn(q, '발표 끝내기').click(); await q.waitForTimeout(1500); assert.ok(sent.length <= many + 1); assert.deepEqual(await green(q), ['', '', '']); assert.deepEqual(q.errors, []); await z.ctx.close();
  });
  await step('서버가 안 되면 까닭을 알리고 원래대로', async () => {
    const z = await f.open(b, A, { ...PHONE, ...MIC }), q = z.page; await ears(z.ctx); reply = () => ({ status: 429, json: { error: 'full' } }); await q.goto(f.url + '#/n/' + note); await btn(q).click(); await q.getByText('오늘 쓸 수 있는 음성 인식을 다 썼어요.').waitFor(); await btn(q).waitFor(); await z.ctx.close();
  });
  await step('브라우저 음성 인식이 안 되면 서버로 넘어가고, 마이크를 막으면 알림', async () => {
    const z = await f.open(b, A, MIC), q = z.page; await z.ctx.addInitScript(() => { window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => this.onerror({ error: 'network' }), 50); } abort() {} }; }); await ears(z.ctx); reply = () => ({ json: { text: '안녕하세요 저는' } }); await q.goto(f.url + '#/n/' + note); await btn(q).click(); await wait(async () => (await green(q))[0].includes('저는'), '서버로'); await z.ctx.close();
    const y = await f.open(b, A, {}), o = y.page; await y.ctx.addInitScript(() => { window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => this.onerror({ error: 'not-allowed' }), 50); } abort() {} }; }); await o.goto(f.url + '#/n/' + note); await btn(o).click(); await o.getByText('마이크를 쓸 수 없어요').waitFor(); await btn(o).waitFor(); await y.ctx.close();
  });
  assert.deepEqual(p.errors.filter((e) => !/sandboxed/.test(e)), []);   // 미리보기 틀 안에서 나는 것
} finally { await b.close(); await f.stop(); }
