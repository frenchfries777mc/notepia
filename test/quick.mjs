// 빠른 메모 창 시험. 앱(Tauri)은 흉내만 낸다. 먼저 sh test/db.sh keep, node build.mjs. 인자를 주면 그 폴더에 화면을 남긴다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const out = process.argv[2], f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), A = await f.addUser('q' + tag, '주인');
const wait = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
// 앱 흉내: 명령을 적어 두고, 신호(fire)를 보낸다. old 는 빠른 메모가 없는 예전 앱
const shell = (old) => {
  const calls = [], subs = {}, cbs = {}; let n = 0, state = { on: true, keys: 'Alt+Shift+KeyN', label: 'Alt+Shift+N', live: true, boot: false };
  Object.assign(window, { isTauri: true, __calls: calls, __fire: (event, payload) => (subs[event] || []).forEach((id) => cbs[id]({ event, payload, id: 1 })), __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener() {} } });
  window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, transformCallback: (cb) => { cbs[++n] = cb; return n; }, unregisterCallback() {},
    invoke: async (cmd, a) => {
      if (cmd === 'plugin:event|listen') { (subs[a.event] ||= []).push(a.handler); return n; }
      if (!cmd.startsWith('quick_')) return null;
      if (old) throw new Error('not allowed'); calls.push([cmd, a]);
      if (cmd === 'quick_set') { if (a.change.keys === 'Control+Shift+KeyT') throw 'taken'; const { words, ...rest } = a.change; state = { ...state, ...rest }; return state; }
    } };
};
const a = await f.open(b, A), p = a.page, list = async () => (await f.as(A.id, '', (k) => k.query('select notepia_list() v'))).rows[0].v, titles = async () => (await list()).map((n) => n.title).sort();
await a.ctx.addInitScript(shell);
const q = await a.ctx.newPage(), errors = []; q.on('pageerror', (e) => errors.push(e.message)); await q.setViewportSize({ width: 400, height: 392 });
const ed = q.locator('.tiptap'), status = (t) => wait(async () => (await q.locator('.status').innerText()) === t, t), calls = (pg, cmd) => pg.evaluate((c) => window.__calls.filter(([x]) => x === c).map(([, x]) => x), cmd);
const close = () => q.evaluate(() => window.__fire('quick-hidden')), blankNow = () => wait(async () => (await ed.innerText()).trim() === '' && (await q.locator('.title').inputValue()) === '', '빈 메모');
try {
  await p.goto(f.url); await p.locator('.quick-row').waitFor(); await q.goto(f.url + '?quick'); await ed.waitFor();
  await step('띄우기만 하면 메모가 생기지 않음', async () => { await close(); await blankNow(); await q.waitForTimeout(700); assert.deepEqual(await titles(), []); });
  await step('쓰면 저장되고, 닫으면 첫 줄이 제목이 되고, 큰 창 목록에 바로 나옴', async () => {
    await q.bringToFront(); await ed.click(); await q.keyboard.type('우유 사기'); await q.keyboard.press('Enter'); await q.keyboard.type('두 개'); await status('저장됨'); if (out) await q.screenshot({ path: out + '/빠른메모-창.png' });
    await close(); await blankNow(); await wait(async () => (await titles()).join() === '우유 사기', '제목'); await p.locator('.note', { hasText: '우유 사기' }).waitFor();
    await p.locator('.note', { hasText: '우유 사기' }).click(); await wait(async () => (await p.locator('.tiptap').innerText()).includes('두 개'), '본문');
  });
  await step('제목을 적으면 그 제목 그대로', async () => {
    await q.locator('.title').fill('장보기'); await q.keyboard.press('Enter'); await wait(() => q.evaluate(() => !!document.activeElement.closest('.tiptap')), '본문에 커서'); await q.keyboard.type('사과'); await status('저장됨'); await close(); await blankNow(); await wait(async () => (await titles()).join() === '우유 사기,장보기', '제목');
  });
  await step('썼다가 다 지우면 남지 않음', async () => {
    await ed.click(); await q.keyboard.type('아니'); await status('저장됨'); assert.equal((await list()).length, 3); for (let i = 0; i < 2; i++) await q.keyboard.press('Backspace'); await status('저장됨'); await close(); await wait(async () => (await list()).length === 2, '지움');
  });
  await step('쓰자마자 닫아도 빠지지 않음', async () => { await ed.click(); await q.keyboard.type('급한 메모'); await close(); await blankNow(); await wait(async () => (await titles()).includes('급한 메모'), '급한 메모'); });
  await step('끊긴 채로 써도 남았다가 올라감', async () => {
    a.net.down = true; await a.ctx.setOffline(true); await ed.click(); await q.keyboard.type('지하철에서'); await status('기기에 저장됨'); await close(); await blankNow(); await ed.click(); await q.keyboard.type('둘째'); await status('기기에 저장됨'); assert.equal((await list()).length, 3);
    a.net.down = false; await a.ctx.setOffline(false); await wait(async () => (await titles()).includes('지하철에서'), '올림'); await wait(async () => (await list()).length === 5, '둘 다'); await close(); await wait(async () => (await titles()).includes('둘째'), '둘째 제목'); await q.waitForTimeout(500); assert.equal((await list()).length, 5);
  });
  await step('/ 메뉴에는 이 창에서 되는 것만, Esc 는 메뉴부터 닫음', async () => {
    await ed.click(); await q.keyboard.type('/'); await q.locator('.slash button').first().waitFor(); const all = await q.locator('.slash button').allInnerTexts(); assert.ok(all.includes('할 일 목록') && !all.includes('그래프') && !all.includes('사진·파일'), all.join());
    await q.keyboard.press('Escape'); await q.locator('.slash').waitFor({ state: 'detached' }); assert.equal((await calls(q, 'quick_hide')).length, 0); await q.keyboard.press('Escape'); assert.equal((await calls(q, 'quick_hide')).length, 1); await q.keyboard.press('Backspace'); await close(); await blankNow();
  });
  await step('사진 붙여넣기', async () => {
    await ed.click(); await q.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 20; return new Promise((r) => c.toBlob((blob) => { const d = new DataTransfer(); d.items.add(new File([blob], 'shot.png', { type: 'image/png' })); document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); r(); })); });
    await q.locator('.photo img[src]').waitFor(); await status('저장됨'); await close(); await blankNow(); await wait(async () => (await titles()).includes('shot.png'), '사진 이름이 제목');
  });
  await step('큰 창에서 열기: 메모 번호를 넘기고 큰 창이 그 메모를 엶', async () => {
    await ed.click(); await q.keyboard.type('이어서 쓸 것'); await status('저장됨'); await q.getByRole('button', { name: '큰 창에서 열기' }).click(); await wait(async () => (await calls(q, 'quick_main')).length === 1, '넘김');
    const { note } = (await calls(q, 'quick_main'))[0], row = (await list()).find((n) => n.id === note); assert.equal(row && row.title, '이어서 쓸 것');
    await p.evaluate((id) => window.__fire('quick-goto', '#/n/' + id), note); await wait(async () => (await p.locator('.title').inputValue()) === '이어서 쓸 것', '큰 창'); assert.equal(await p.locator('.tiptap').innerText(), '이어서 쓸 것');
  });
  await step('설정: 단축키 바꾸기, 겹치는 단축키, 끄기', async () => {
    await p.bringToFront(); assert.equal(await p.locator('.quick-row .keys').innerText(), 'Alt+Shift+N'); await p.locator('.quick-row').click(); const k = p.locator('dialog .keys'), err = p.locator('dialog .error');
    if (out) await p.screenshot({ path: out + '/빠른메모-설정.png' });
    await k.click(); await p.keyboard.press('Control+KeyC'); assert.match(await err.innerText(), /둘/); await p.keyboard.press('Control+Shift+KeyT'); await wait(async () => /다른 앱/.test(await err.innerText()), '겹침'); assert.equal(await k.innerText(), 'Alt+Shift+N');
    await k.click(); await p.keyboard.press('Control+Shift+Space'); await wait(async () => (await k.innerText()) === 'Ctrl+Shift+Space', '바뀜'); assert.deepEqual((await calls(p, 'quick_set')).at(-1).change, { keys: 'Control+Shift+Space', label: 'Ctrl+Shift+Space' }); assert.equal(await p.locator('.quick-row .keys').innerText(), 'Ctrl+Shift+Space');
    await p.getByLabel('컴퓨터를 켤 때 같이 켜기').check(); await p.getByLabel('창을 닫아도 켜 두고 단축키로 열기').uncheck(); await wait(async () => (await p.locator('.quick-row .keys').innerText()) === '', '끔'); assert.deepEqual((await calls(p, 'quick_set')).at(-1).change, { on: false, boot: false }); await p.keyboard.press('Escape');
  });
  await step('큰 창에서 로그아웃하면 작은 창도 로그인 단추만', async () => {
    await p.getByRole('button', { name: '로그아웃' }).click(); await q.getByRole('button', { name: '로그인' }).waitFor({ timeout: 15000 }); assert.equal(await q.locator('.tiptap').count(), 0);
  });
  await step('웹과 예전 앱에서는 보이지 않음', async () => {
    const w = await f.open(b, A); await w.page.goto(f.url + '?quick'); await w.page.locator('.note').first().waitFor(); assert.equal(await w.page.locator('.quick-row').count(), 0); await w.ctx.close();
    const o = await f.open(b, A); await o.ctx.addInitScript(shell, true); await o.page.goto(f.url); await o.page.locator('.note').first().waitFor(); assert.equal(await o.page.locator('.quick-row').count(), 0); await o.ctx.close();
  });
  assert.deepEqual([...p.errors, ...errors], []); console.log('QUICK_OK');
} catch (e) { await q.screenshot({ path: '/tmp/quick.png' }); await p.screenshot({ path: '/tmp/quick-main.png' }); console.error(e.stack.split('\n').slice(0, 8).join('\n'), errors, p.errors, await titles()); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
