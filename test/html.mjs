// HTML 미리보기 시험. 먼저 sh test/db.sh keep, node build.mjs. SHOT=경로 를 주면 화면을 남긴다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { start, PREVIEW } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }), tag = Date.now().toString(36).slice(-6), A = await f.addUser('w' + tag, '주인'), B = await f.addUser('x' + tag, '친구');
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
let ai = () => '네';
const a = await f.open(b, A, { acceptDownloads: true, deviceScaleFactor: process.env.SHOT ? 2 : 1, ai: (r) => ai(r) }), p = a.page, ed = p.locator('.tiptap'), box = ed.locator('.html-box'), pages = [p];
const shot = async (pg, name) => { if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '-' + name + '.png' }); };
const doc = () => p.evaluate(() => document.querySelector('.tiptap').editor.getJSON().content), codes = async () => (await doc()).filter((n) => n.type === 'codeBlock');
const saved = () => wait(async () => (await p.locator('.status').innerText()) === '저장됨', '저장');
const inner = (i = 0, pg = p) => pg.locator('.tiptap .html-box').nth(i).frameLocator('iframe');
const paste = (text, html) => p.evaluate(([t, x]) => { const d = new DataTransfer(); d.setData('text/plain', t); if (x) d.setData('text/html', x); document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, [text, html]);
const TIMER = `<!doctype html>
<html lang="ko"><head><title>타이머</title><style>body{font:16px system-ui;margin:0;padding:28px;text-align:center}b{display:block;font-size:56px}button{font:inherit;padding:8px 20px;border:0;border-radius:6px;background:#1d5bd8;color:#fff}</style></head>
<body><b id="n">25:00</b><button id="go">시작</button><a id="out" href="https://example.com/a?b=1">바깥</a>
<script>let n=Number(localStorage.getItem('n')||0);document.getElementById('go').onclick=()=>{localStorage.setItem('n',++n);document.getElementById('n').textContent='24:5'+(9-n);alert('시작했어요')};const re=/\\(\\d+\\)|\\[x\\]/;</script></body></html>`;
try {
  await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.title').fill('공부 타이머'); await ed.click(); if (await p.locator('.ai').isVisible()) await p.getByLabel('대화창 닫기').click();
  await step('코드를 붙여넣으면 바로 움직이는 미리보기', async () => {
    await ed.click(); await p.keyboard.type('집중할 때 쓰는 타이머'); await p.keyboard.press('Enter'); await paste(TIMER); await inner().locator('#n').waitFor(); assert.equal(await box.getAttribute('data-mode'), 'view');
    await inner().locator('#go').click(); assert.equal(await inner().locator('#n').innerText(), '24:58'); await inner().getByText('시작했어요').waitFor();
    assert.equal((await codes())[0].attrs.language, 'html'); assert.equal((await codes())[0].content[0].text, TIMER); await saved(); await shot(p, 'PC');
    await wait(async () => { const x = (await box.locator('iframe').boundingBox()).height; return x > 120 && x < 260; }, '높이가 내용에 맞음');
  });
  await step('가둔 틀: 로그인, 다른 메모, 앱 화면에 닿지 못함', async () => {
    const at = p.frames().find((x) => x.url() === PREVIEW); assert.equal(await box.locator('iframe').getAttribute('sandbox'), 'allow-scripts allow-forms');
    const r = await at.evaluate(async () => { const no = async (f) => { try { await f(); return 'open'; } catch (e) { return 'no'; } }; return [self.origin, await no(() => parent.document.body), await no(() => parent.localStorage.length), await no(() => document.cookie), await no(() => fetch('https://kebsbuvuutilitwlvxzv.supabase.co/rest/v1/rpc/notepia_list')), await no(() => { top.location = 'https://example.com'; }), await no(() => new Promise((ok, bad) => { const i = indexedDB.open('x'); i.onsuccess = ok; i.onerror = bad; }))]; });
    assert.deepEqual(r, ['null', 'no', 'no', 'no', 'no', 'no', 'no']); assert.ok(p.url().startsWith(f.url));
  });
  await step('미리보기 주소를 가두지 않고 열면 아무것도 하지 않음', async () => {
    const q = await a.ctx.newPage(); await a.ctx.route('https://evil.test/', (r) => r.fulfill({ contentType: 'text/html', body: '<iframe src="' + PREVIEW + '"></iframe>' })); await q.goto('https://evil.test/'); await q.evaluate(() => frames[0].postMessage({ html: '<p id=x>x</p>' }, '*')); await q.waitForTimeout(300); assert.equal(await q.frameLocator('iframe').locator('#x').count(), 0); await q.close();
  });
  await step('커서가 들어가면 코드, 나가면 고친 미리보기', async () => {
    await box.getByRole('tab', { name: '코드' }).click(); assert.equal(await box.getAttribute('data-mode'), 'code'); await p.keyboard.type('<!-- 고침 -->'); await shot(p, '코드'); await box.getByRole('tab', { name: '미리보기' }).click(); await inner().locator('#n').waitFor(); assert.ok((await codes())[0].content[0].text.startsWith('<!-- 고침 -->')); assert.equal(await inner().locator('#n').innerText(), '25:00');
    await box.getByRole('tab', { name: '코드' }).click(); await p.keyboard.press('Control+Home'); await ed.locator('> p').first().click(); assert.equal(await box.getAttribute('data-mode'), 'view');
  });
  await step('바깥 링크는 새 창, 바깥 그림은 누른 뒤에만', async () => {
    let asked = 0; await a.ctx.route('https://img.test/**', (r) => { asked++; return r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>' }); }); await a.ctx.route('https://example.com/**', (r) => r.fulfill({ contentType: 'text/html', body: 'ok' }));
    const [w] = await Promise.all([a.ctx.waitForEvent('page'), inner().locator('#out').click()]); await w.waitForURL('https://example.com/a?b=1'); await w.close();
    await p.keyboard.press('Control+End'); await ed.locator('> p').last().click(); await paste('<div style="height:90px"><img id="pic" src="https://img.test/a.svg"></div>'); const net = box.nth(1).getByText('외부 내용 불러오기'); await net.waitFor(); assert.equal(asked, 0); await net.click(); await wait(() => asked === 1, '그림'); await wait(async () => (await inner(1).locator('#pic').evaluate((x) => x.naturalWidth)) === 80, '그림이 보임'); assert.equal(await net.isVisible(), false);
    await saved(); await p.reload(); await inner(1).locator('#pic').waitFor(); await wait(async () => (await inner(1).locator('#pic').evaluate((x) => x.naturalWidth)) === 80, '허락이 남음');
  });
  await step('글 조각과 코드 안에서는 그대로 붙음', async () => {
    const n = (await codes()).length; await ed.locator('> p').last().click(); await paste('a < b 이고 <b>굵게</b>'); await paste('그냥 글', '<p>그냥 글</p>'); assert.equal((await codes()).length, n); await p.keyboard.press('Enter');
    await p.keyboard.type('/html'); await p.locator('.slash').waitFor(); await p.keyboard.press('Enter'); assert.equal(await box.nth(2).getAttribute('data-mode'), 'code'); await paste('<h1>안</h1>'); assert.equal((await codes()).length, n + 1); await box.nth(2).getByRole('tab', { name: '미리보기' }).click(); await inner(2).locator('h1').waitFor(); await box.nth(2).getByLabel('지우기').click(); assert.equal(await box.count(), 2);
  });
  await step('.html 파일 첨부, 크게 보기', async () => {
    await ed.locator('> p').last().click(); await p.locator('input[type=file][multiple]').first().setInputFiles({ name: '소개.html', mimeType: 'text/html', buffer: Buffer.from('<meta charset=utf-8><h1 id=t>소개 페이지</h1>') }); await inner(2).locator('#t').waitFor(); assert.equal((await doc()).filter((n) => n.type === 'attachment').length, 1);
    await box.nth(2).getByLabel('크게 보기').click(); const d = p.locator('dialog.html-big'); await d.frameLocator('iframe').locator('#t').waitFor(); assert.ok((await d.locator('iframe').boundingBox()).height > 700); await d.getByLabel('닫기').click(); await saved();
  });
  await step('읽기만 하는 친구도 보고, 코드는 못 고침', async () => {
    const id = p.url().split('/n/')[1]; await f.as(A.id, '', (c) => c.query('select notepia_invite(p_note => $1, p_who => $2, p_role => $3)', [id, B.name, 'view'])); const o = await f.open(b, B); pages.push(o.page); await o.page.goto(f.url + '#/n/' + id); await inner(0, o.page).locator('#n').waitFor(); const x = o.page.locator('.html-box').first();
    await o.page.locator('.html-box').nth(1).getByText('외부 내용 불러오기').waitFor(); await x.getByRole('tab', { name: '코드' }).click(); assert.ok((await x.locator('pre').innerText()).includes('<title>타이머')); assert.equal(await x.getByLabel('지우기').isVisible(), false); await o.ctx.close();
  });
  await step('끊긴 동안에는 모양만, 이어지면 다시 움직임', async () => {
    await a.ctx.setOffline(true); await p.evaluate(() => dispatchEvent(new Event('offline'))); await box.first().getByRole('tab', { name: '코드' }).click(); await p.keyboard.type(' '); await box.first().getByRole('tab', { name: '미리보기' }).click(); await wait(async () => (await box.first().locator('iframe').getAttribute('sandbox')) === '', '모양만'); await inner().locator('#n').waitFor(); await a.ctx.setOffline(false); await wait(async () => (await box.first().locator('iframe').getAttribute('sandbox')) !== '', '다시'); await inner().locator('#go').click(); assert.equal(await inner().locator('#n').innerText(), '24:58'); await saved();
  });
  await step('멈춘 코드는 다시 열 때 누르기 전에는 켜지 않음', async () => {
    await wait(() => p.evaluate(() => !Object.keys(localStorage).some((k) => k.startsWith('notepia.html.run.'))), '표시가 지워짐');
    await p.evaluate(async () => { const t = document.querySelector('.html-box code').textContent, id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].slice(0, 16).map((x) => x.toString(16).padStart(2, '0')).join(''); addEventListener('pagehide', () => localStorage.setItem('notepia.html.run.' + id, '1')); });
    await p.reload(); const go = box.first().getByRole('button', { name: '실행' }); await go.click(); await inner().locator('#n').waitFor(); assert.equal(await go.count(), 0);
  });
  await step('AI 가 HTML 을 만들어 넣고 고침', async () => {
    const GAME = '<!doctype html>\n<html><body>\n<p id="g">주사위</p>\n<script>\nconst m = "a(1)".match(/\\((\\d)\\)/);\nconst $x = `$${m[1]}$`;\n\n\ndocument.getElementById("g").textContent = $x;\n</script>\n</body></html>';
    ai = (r) => (r.prompt.startsWith('<said>') ? 'CHANGE' : '<add after="end">\n```html\n' + GAME + '\n```\n</add>\n주사위를 넣었어요.'); await p.locator('.ai-tab').click(); await p.locator('.ai textarea').fill('주사위 만들어 줘'); await p.keyboard.press('Enter'); await wait(async () => (await codes()).length === 3, 'AI HTML'); assert.equal((await codes())[2].content[0].text, GAME); await wait(async () => (await inner(3).locator('#g').innerText()) === '$1$', '돌아감');
    const c = f.aiCalls.find((x) => x.prompt.includes('<message>')); assert.ok(c.prompt.includes('language html') && c.prompt.includes('```html')); await shot(p, 'AI');
    const k = (await doc()).findIndex((n) => n.type === 'codeBlock' && n.content[0].text === GAME) + 1; ai = (r) => (r.prompt.startsWith('<said>') ? 'CHANGE' : '<edit at="' + k + '">\n' + GAME.replace('주사위', '동전') + '\n</edit>\n고쳤어요.'); await p.locator('.ai textarea').fill('동전으로'); await p.keyboard.press('Enter'); await wait(async () => (await codes())[2].content[0].text.includes('동전'), 'AI 고치기'); await p.getByLabel('대화창 닫기').click();
  });
  await step('이전 버전과 마크다운 내보내기', async () => {
    await saved(); await p.getByLabel('이전 버전').click(); await p.locator('dialog .ver-page').frameLocator('iframe').first().locator('#n').waitFor(); await p.locator('dialog').getByLabel('닫기').click();
    await p.getByRole('button', { name: '내보내기', exact: true }).click(); const [d] = await Promise.all([p.waitForEvent('download'), p.locator('dialog').getByRole('button', { name: 'Markdown', exact: true }).click()]); assert.ok(readFileSync(await d.path(), 'utf8').includes('```html\n'));
  });
  await step('휴대폰, 어두운 화면', async () => {
    const o = await f.open(b, A, { hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 760 } }), t = o.page; pages.push(t); await t.addInitScript(() => localStorage.setItem('notepia.theme', 'dark')); await t.goto(p.url()); await inner(0, t).locator('#go').tap(); assert.equal(await inner(0, t).locator('#n').innerText(), '24:58'); assert.ok(await t.evaluate(() => document.querySelector('.scroll').scrollWidth <= innerWidth)); await shot(t, '휴대폰'); await o.ctx.close();
  });
  // 가둔 틀이 막은 일은 브라우저가 오류로 적는다. 그것만 빼고 본다
  assert.deepEqual(pages.flatMap((x) => x.errors).filter((e) => !/Content Security Policy|sandbox|img\.test|cross-origin|ERR_/i.test(e)), []); console.log('HTML_OK');
} catch (e) { await pages.at(-1).screenshot({ path: '/tmp/html.png' }).catch(() => {}); console.error(e.stack.slice(0, 1500), pages.flatMap((x) => x.errors)); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
