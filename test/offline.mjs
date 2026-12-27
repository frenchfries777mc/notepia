// 인터넷이 끊긴 상황 시험. 먼저 sh test/db.sh keep, node build.mjs. 서비스 워커까지 켜고 진짜 화면으로 확인한다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6);
const A = await f.addUser('oa' + tag, '주인'), B = await f.addUser('ob' + tag, '친구');
const wait = async (fn, what) => { for (let i = 0; i < 150; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const a = await f.open(b, A, { sw: true }), p = a.page, c = await f.open(b, B), q = c.page, text = (pg) => pg.locator('.tiptap').innerText(), title = (pg) => pg.locator('.title').inputValue();
const off = async () => { a.net.down = f.site.down = true; await a.ctx.setOffline(true); }, on = async () => { a.net.down = f.site.down = false; await a.ctx.setOffline(false); };
const saved = (pg) => wait(async () => (await pg.locator('.status').innerText()) === '저장됨', '저장');
const make = async (pg, name, body) => { await pg.goto(f.url); await pg.getByRole('button', { name: '새 메모' }).first().click(); await pg.locator('.title').fill(name); await pg.locator('.tiptap').click(); await pg.keyboard.type(body); await saved(pg); await pg.locator('.note', { hasText: name }).waitFor(); return pg.url().split('/n/')[1]; };
const row = (name) => p.locator('.note', { hasText: name }), end = async (pg) => { await pg.locator('.tiptap').click(); await pg.keyboard.press('Control+End'); };
const box = (pg, prefix = '') => pg.evaluate(([uid, x]) => new Promise((ok) => { const r = indexedDB.open('notepia.' + uid); r.onsuccess = () => { const k = r.result.transaction('kv').objectStore('kv').getAllKeys(); k.onsuccess = () => { r.result.close(); ok(k.result.filter((s) => s.startsWith(x))); }; }; r.onupgradeneeded = () => r.result.createObjectStore('kv'); }), [A.id, prefix]);
const mine = async () => (await f.as(A.id, '', (k) => k.query('select notepia_list() v'))).rows[0].v;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let both, solo;
try {
  await step('끊겨도 앱이 열리고, 열어 본 메모와 안 열어 본 메모, 사진이 보임', async () => {
    both = await make(q, '같이 쓰는 메모', '처음 글'); await f.as(B.id, '', (k) => k.query('select notepia_invite($1, $2, $3)', [both, A.name, 'edit']));
    solo = await make(p, '혼자 쓰는 메모', '혼자 쓴 글'); await p.locator('input[type=file]').setInputFiles({ name: '칠판.png', mimeType: 'image/png', buffer: PNG }); await p.locator('.photo img').waitFor(); await saved(p);
    await p.reload(); await wait(async () => (await box(p, 'doc/')).length === 2 && (await box(p, 'photo/')).length === 1, '기기에 둠'); await wait(() => p.evaluate(async () => !!navigator.serviceWorker.controller && !!(await (await caches.open('notepia-app')).match(new URL('./', location.href).href))), '화면 파일');
    await off(); await p.reload(); await wait(async () => (await text(p)).includes('혼자 쓴 글'), '열림'); await p.waitForFunction(() => { const i = document.querySelector('.photo img'); return i && i.naturalWidth > 0; }); await p.locator('.status.off').waitFor();
    await row('같이 쓰는 메모').click(); await wait(async () => (await text(p)).includes('처음 글'), '안 열어 본 메모'); assert.equal(await p.getByText('서버에 연결하지 못했어요').count(), 0);
    await p.getByLabel('메모 찾기').fill('혼자 쓴'); await wait(async () => (await p.locator('.note').count()) === 1 && (await p.locator('.note').innerText()).includes('혼자 쓰는 메모'), '끊긴 채 찾기'); await p.getByLabel('메모 찾기').fill('');
  });
  await step('로그인 시간이 지난 뒤 끊긴 채 켜도 내 메모가 보임', async () => {
    const was = await p.evaluate(() => { const k = 'sb-kebsbuvuutilitwlvxzv-auth-token', v = localStorage.getItem(k); localStorage.setItem(k, JSON.stringify({ ...JSON.parse(v), expires_at: 1000 })); return v; });
    await a.ctx.addInitScript(() => { window.__t = Date.now(); }); const t = Date.now(); await p.goto(f.url + '#/n/' + both); await p.reload(); await wait(async () => (await text(p)).includes('처음 글'), '열림'); assert.ok(Date.now() - t < 5000); assert.equal(await p.getByRole('button', { name: '로그아웃' }).count(), 1);
    await p.evaluate((v) => localStorage.setItem('sb-kebsbuvuutilitwlvxzv-auth-token', v), was);
  });
  await step('끊긴 동안 양쪽에서 고친 글과 제목이 모두 남음', async () => {
    await p.reload(); await p.locator('.tiptap[contenteditable=true]').waitFor(); await end(p); await p.keyboard.type(' [주인이 끊긴 동안]'); await p.locator('.title').fill('주인 제목'); await p.getByText('연결 끊김, 기기에 저장됨').waitFor();
    await q.goto(f.url + '#/n/' + both); await q.locator('.tiptap[contenteditable=true]').waitFor(); await q.locator('.tiptap').click(); await q.keyboard.press('Control+Home'); await q.keyboard.type('[친구가 그 사이] '); await q.locator('.title').fill('친구 제목'); await saved(q); await q.locator('.note', { hasText: '친구 제목' }).waitFor();
    await p.reload(); await wait(async () => (await text(p)).includes('[주인이 끊긴 동안]') && (await title(p)) === '주인 제목', '껐다 켜도 남음'); assert.ok((await row('주인 제목').count()) === 1);
    await on(); for (const pg of [p, q]) await wait(async () => { const t = await text(pg); return t.includes('[주인이 끊긴 동안]') && t.includes('[친구가 그 사이]'); }, '합쳐짐');
    await wait(async () => (await mine()).some((x) => x.title === '친구 제목 (주인 제목)'), '두 제목'); await saved(p); await wait(async () => (await box(p, 'up/')).length === 0 && (await box(p, 'title/')).length === 0, '다 올림');
  });
  await step('끊긴 채 만든 메모가 이어지면 올라가고, 쓰던 자리가 그대로임', async () => {
    const before = (await mine()).length; await off(); await p.getByRole('button', { name: '새 메모' }).first().click(); await wait(async () => !p.url().includes(both), '새 메모'); await p.locator('.title').fill('기차에서'); await p.locator('.tiptap').click(); await p.keyboard.type('터널 안');
    const tmp = p.url().split('/n/')[1]; assert.equal(await p.getByRole('button', { name: '공유', exact: true }).isVisible(), false); await p.reload(); await wait(async () => (await text(p)).includes('터널 안') && (await title(p)) === '기차에서', '다시 열기');
    await end(p); await p.keyboard.type(' 계속'); await on(); await p.waitForURL((u) => !u.href.includes(tmp)); await p.keyboard.type(' 이어서'); await saved(p); assert.ok((await text(p)).includes('터널 안 계속 이어서'));
    await wait(async () => (await mine()).filter((x) => x.title === '기차에서').length === 1, '서버 제목'); assert.equal((await mine()).length, before + 1); await p.getByRole('button', { name: '공유', exact: true }).waitFor(); await wait(async () => (await p.locator('.note').count()) === before + 1, '목록');
    const d = await f.open(b, A); await d.page.goto(p.url()); await wait(async () => (await text(d.page)).includes('터널 안 계속 이어서'), '다른 기기'); await d.ctx.close();
    await p.goto(f.url + '#/n/' + tmp); await wait(async () => (await text(p)).includes('터널 안'), '옛 주소');
  });
  await step('두 탭에서 끊긴 채 고쳐도 둘 다 남고, 올리기 전에 지운 메모는 올라가지 않음', async () => {
    const id = p.url().split('/n/')[1], before = (await mine()).length, r = await a.ctx.newPage(); r.setDefaultTimeout(8000); await r.goto(f.url + '#/n/' + id); await r.locator('.tiptap[contenteditable=true]').waitFor(); await off();
    await end(p); await p.keyboard.type('[첫 탭]'); await end(r); await r.keyboard.type('[둘째 탭]'); await r.getByText('연결 끊김').waitFor(); await r.close(); await p.locator('input[type=file]').setInputFiles({ name: '칠판.png', mimeType: 'image/png', buffer: PNG }); await p.getByText('인터넷에 연결된 뒤에').waitFor();
    await p.getByRole('button', { name: '새 메모' }).first().click(); await wait(async () => !p.url().includes(id), '새 메모'); await p.locator('.tiptap').click(); await p.keyboard.type('지울 글'); await p.getByRole('button', { name: '메모 지우기' }).click(); await p.locator('.pop').getByText('지우기', { exact: true }).click(); await p.locator('dialog').getByRole('button', { name: '지우기', exact: true }).click(); await wait(async () => !p.url().includes('/n/'), '지움');
    await on(); await wait(async () => (await box(p, 'up/')).length + (await box(p, 'new/')).length === 0, '올림'); assert.equal((await mine()).length, before); await p.goto(f.url + '#/n/' + id); await wait(async () => { const t = await text(p); return t.includes('[첫 탭]') && t.includes('[둘째 탭]'); }, '둘 다');
  });
  await step('열지 않은 메모의 못 올린 편집도 켜기만 하면 올라감', async () => {
    await p.goto(f.url + '#/n/' + solo); await p.locator('.tiptap').waitFor(); await off(); await end(p); await p.keyboard.type('비행기 모드'); await p.getByText('연결 끊김').waitFor(); await p.goto(f.url + '#/'); await p.reload(); await row('혼자 쓰는 메모').waitFor(); await on();
    await wait(async () => (await box(p, 'up/')).length === 0, '올림'); const d = await f.open(b, A); await d.page.goto(f.url + '#/n/' + solo); await wait(async () => (await text(d.page)).includes('비행기 모드'), '다른 기기'); await d.ctx.close();
  });
  await step('끊긴 사이 편집 권한이 없어지면 내가 쓴 것은 새 메모로 남음', async () => {
    await p.goto(f.url + '#/n/' + both); await p.locator('.tiptap[contenteditable=true]').waitFor(); await off(); await end(p); await p.keyboard.type('혼자만의 생각'); await p.getByText('연결 끊김').waitFor();
    await f.as(B.id, '', (k) => k.query('select notepia_set_role($1, $2, $3)', [both, A.id, 'view'])); await on(); await row('(사본)').waitFor(); await wait(async () => (await p.locator('.tiptap').getAttribute('contenteditable')) === 'false', '읽기만'); assert.ok(!(await text(p)).includes('혼자만의 생각'));
    await wait(async () => (await box(p, 'up/')).length === 0, '올림'); await row('(사본)').click(); await wait(async () => (await text(p)).includes('혼자만의 생각'), '사본');
    await f.as(B.id, '', (k) => k.query('select notepia_remove($1, $2)', [both, A.id])); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(async () => (await box(p, 'doc/' + both)).length === 0, '볼 수 없는 메모는 기기에서도 지움');
  });
  await step('새 버전은 바로 보이고, 끊겨도 새 버전으로 열림', async () => {
    const put = (n) => { const js = Buffer.concat([readFileSync('dist/app.js'), Buffer.from(`\n;window.__v=${n};`)]), v = createHash('sha256').update(js).digest('hex').slice(0, 10); f.site.swap.set('dist/app.js', js); f.site.swap.set('index.html', Buffer.from(readFileSync('index.html', 'utf8').replace(/app\.js\?v=\w+/, 'app.js?v=' + v))); return v; };
    const v = () => p.evaluate(() => window.__v), kept = (x) => p.evaluate(async (x) => { const s = await caches.open('notepia-app'); return (await (await s.match(new URL('./', location.href).href)).text()).includes(x) && (await s.keys()).filter((k) => k.url.includes('app.js')).length; }, x);
    let hash = put(1); await p.reload(); assert.equal(await v(), 1); await wait(async () => (await kept(hash)) === 1, '지난 버전은 지움'); await off(); await p.reload(); assert.equal(await v(), 1); await on();
    hash = put(2); f.site.slow = 5500; await p.reload(); assert.equal(await v(), 1); await wait(async () => (await kept(hash)) === 1, '뒤에서 받음'); f.site.slow = 0; await p.waitForFunction(() => window.__v === 2, null, { timeout: 30000 });   // 느려서 지난 버전으로 열려도 저절로 바뀐다
    f.site.swap.set('index.html', Buffer.from(f.site.swap.get('index.html').toString().replace('app.js?v=' + hash, 'app.js?v=0000000000'))); await p.reload(); await p.waitForTimeout(800); assert.equal(await kept(hash), 1); await off(); await p.reload(); assert.equal(await v(), 2); await on(); f.site.swap.clear();   // 덜 올라간 버전은 기기에 넣지 않는다
  });
  await step('못 올린 것이 있으면 로그아웃 전에 묻고, 로그아웃하면 기기에서 지움', async () => {
    await p.goto(f.url + '#/n/' + solo); await p.reload(); await p.locator('.tiptap[contenteditable=true]').waitFor(); await off(); await end(p); await p.keyboard.type('아직 여기만'); await p.getByText('연결 끊김').waitFor();
    await p.getByRole('button', { name: '로그아웃' }).click(); await p.locator('dialog').getByText('아직 저장되지 않은 메모: 혼자 쓰는 메모').waitFor(); await p.locator('dialog').getByRole('button', { name: '취소' }).click(); await wait(async () => (await text(p)).includes('아직 여기만'), '그대로');
    await on(); await saved(p); await p.evaluate(() => localStorage.setItem('t.out', '1')); await p.getByRole('button', { name: '로그아웃' }).click(); await p.getByPlaceholder('비밀번호').waitFor(); assert.equal(await p.locator('dialog').count(), 0);
    assert.deepEqual(await box(p), []); assert.equal(await p.locator('.note').count(), 0); assert.equal(await p.evaluate(() => localStorage.getItem('sb-kebsbuvuutilitwlvxzv-auth-token')), null);
  });
  await step('묻고도 로그아웃하면 못 올린 것까지 지우고, 끊긴 채로도 로그아웃됨', async () => {
    await p.evaluate(() => localStorage.removeItem('t.out')); await p.reload(); await row('혼자 쓰는 메모').click(); await p.locator('.tiptap').waitFor(); await wait(async () => (await box(p, 'doc/')).length > 1, '다시 받음'); await off(); await end(p); await p.keyboard.type('버릴 글'); await p.getByText('연결 끊김').waitFor(); await p.evaluate(() => localStorage.setItem('t.out', '1'));
    await p.getByRole('button', { name: '로그아웃' }).click(); await p.locator('dialog').getByRole('button', { name: '로그아웃' }).click(); const login = p.locator('.account').getByRole('button', { name: '로그인' }); await login.waitFor(); assert.deepEqual(await box(p), []); await p.reload(); await login.waitFor(); assert.equal(await p.locator('.note').count(), 0);
  });
  assert.deepEqual([...p.errors, ...q.errors], []); console.log('OFFLINE_OK');
} catch (e) { await p.screenshot({ path: '/tmp/off-a.png' }); console.error(e.stack.split('\n').slice(0, 6).join('\n'), p.url(), p.errors, q.errors); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
