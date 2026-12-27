// 커넥터 화면 시험: 앱 만들기, 허용, 연결, 인증. 먼저 sh test/db.sh keep, node build.mjs. 인자로 폴더를 주면 화면을 남긴다.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
import { notepiaApi } from '../server/api.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), out = process.argv[2];
const M = await f.addUser('cm' + tag, '민서'), U = await f.addUser('cu' + tag, '도윤'), J = await f.addUser('cj' + tag, '관리자');
await f.pool.query('insert into public.taloric_admins values ($1)', [J.id]);
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const shot = (pg, n) => out && pg.screenshot({ path: out + '/' + n + '.png' });
const m = await f.open(b, M), u = await f.open(b, U), j = await f.open(b, J), p = m.page, q = u.page, r = j.page;
const to = (pg, hash) => pg.evaluate((h) => { location.hash = h; }, hash), btn = (pg, name) => pg.getByRole('button', { name, exact: true }), item = (pg, name) => pg.locator('.cx-list li', { hasText: name });
const NAME = '단어 카드 ' + tag, CB = 'http://localhost:4567/cb', verifier = 'v'.repeat(50), challenge = createHash('sha256').update(verifier).digest('base64url');
let id, token;
const ask = (over = {}) => 'connect.html?' + new URLSearchParams({ response_type: 'code', client_id: id, redirect_uri: CB, scope: 'read write', state: 's1', code_challenge: challenge, code_challenge_method: 'S256', ...over });
for (const c of [m, u, j]) await c.ctx.route('http://localhost:4567/**', (x) => x.fulfill({ contentType: 'text/html', body: '<h1>앱</h1>' }));
// 서버(Worker) 자리: 진짜 메모 API 코드를 service_role 로
const api = async (method, path, { body, form, headers } = {}) => {
  const was = globalThis.fetch; globalThis.fetch = async (url, i) => { const a = JSON.parse(i.body), k = Object.keys(a), c = await f.pool.connect(); try { await c.query('begin'); await c.query('set local role service_role'); const v = (await c.query(`select public.${url.split('/').pop()}(${k.map((x, n) => `${x} => $${n + 1}`).join(', ')}) v`, k.map((x) => (a[x] && typeof a[x] === 'object' ? JSON.stringify(a[x]) : a[x])))).rows[0].v; await c.query('commit'); return new Response(JSON.stringify(v ?? null)); } catch (e) { await c.query('rollback'); return new Response(JSON.stringify({ message: e.message }), { status: 400 }); } finally { c.release(); } };
  try { const x = await notepiaApi(new Request('http://x/notepia' + path, { method, headers, body: form ? new URLSearchParams(form) : body && JSON.stringify(body) }), { SUPABASE_URL: 'http://x', SUPABASE_SERVICE_KEY: 's' }, ('notepia' + path).split('/')); return { status: x.status, body: await x.json() }; } finally { globalThis.fetch = was; }
};
try {
  await step('앱 만들기: 시크릿은 한 번만 보이고, 주소가 틀리면 알려 줌', async () => {
    await p.goto(f.url); await p.locator('.cx-row').click(); await p.locator('.cx-tabs').waitFor(); assert.equal(await p.locator('.cx-tabs', { hasText: '인증 신청' }).count(), 0); await btn(p, '앱 만들기').click();
    await p.getByLabel('앱 이름').fill(NAME + ' ✓'); await p.getByLabel('한 줄 소개').fill('표로 적은 단어를 카드로 외우기'); await p.getByLabel('앱 주소').fill('https://card.example'); await p.getByLabel('허용한 뒤 돌아갈 주소').fill('javascript:alert(1)'); await shot(p, '만들기'); await btn(p, '만들기').click();
    await p.locator('dialog .error', { hasText: '돌아갈 주소' }).waitFor(); await p.getByLabel('허용한 뒤 돌아갈 주소').fill(CB); await btn(p, '만들기').click();
    await p.locator('.cx-hot').waitFor(); assert.match(await p.locator('.cx-hot').innerText(), /^nts_[0-9a-f]{64}$/); id = p.url().split('/apps/')[1]; assert.match(id, /^ntp_/); await shot(p, '앱');
    assert.equal(await p.locator('.cx-top .cx-name').innerText(), NAME); await p.locator('.cx-back').click(); await item(p, NAME).waitFor(); await item(p, NAME).locator('a').click(); await btn(p, '새로 만들기').waitFor(); assert.equal(await p.locator('.cx-hot').count(), 0);
  });
  await step('허용: 로그인 전이면 로그인부터, 등록 안 된 주소로는 안 돌려보냄, 거절', async () => {
    const x = await f.open(b, null); await x.page.goto(f.url + ask()); await x.page.getByLabel('비밀번호').waitFor(); assert.match(x.page.url(), /#\/connect\?/); await x.ctx.close();
    await q.goto(f.url); await btn(q, '새 메모').first().click(); await q.locator('.title').fill('영어 단어'); await q.locator('main .tiptap').click(); await q.keyboard.type('apple'); await q.waitForFunction(() => document.querySelector('.status').innerText === '저장됨'); await q.waitForTimeout(800);
    await q.goto(f.url + ask({ redirect_uri: 'https://evil.example/' })); await q.getByText('등록된 주소와 달라요').waitFor(); assert.match(q.url(), /#\/connect/);
    await q.goto(f.url + ask({ code_challenge_method: 'plain' })); await q.getByText('연결 주소가 잘못됐어요').waitFor();
    await q.goto(f.url + ask()); await btn(q, '거절').waitFor(); const text = await q.locator('.cx-solo').innerText(); assert.ok(text.includes('을(를)') || text.includes(NAME)); assert.ok(text.includes('민서') && text.includes('없음') && text.includes('localhost:4567') && text.includes('도윤')); assert.equal(await q.locator('aside').isVisible(), false); await shot(q, '허용');
    await btn(q, '거절').click(); await q.waitForURL(/4567/); const v = new URL(q.url()).searchParams; assert.equal(v.get('error'), 'access_denied'); assert.equal(v.get('state'), 's1');
  });
  await step('허용하면 코드로 토큰을 받고, 앱이 고친 글이 열어 둔 화면에 바로 나옴', async () => {
    await q.goto(f.url + ask()); await btn(q, '허용').click(); await q.waitForURL(/code=/); const code = new URL(q.url()).searchParams.get('code');
    const sec = (await f.as(M.id, '', (c) => c.query('select notepia_app_secret($1) s', [id]))).rows[0].s;
    const t = await api('POST', '/token', { form: { grant_type: 'authorization_code', client_id: id, client_secret: sec, code, redirect_uri: CB, code_verifier: verifier } }); assert.equal(t.status, 200, JSON.stringify(t.body)); token = { authorization: 'Bearer ' + t.body.access_token };
    const [n] = (await api('GET', '/notes', { headers: token })).body.notes; assert.equal(n.title, '영어 단어'); await q.goto(f.url + '#/n/' + n.id); await q.locator('main .tiptap', { hasText: 'apple' }).waitFor();
    const got = await api('GET', '/notes/' + n.id, { headers: token }); assert.equal(got.body.markdown, 'apple'); const ok = await api('PATCH', '/notes/' + n.id, { headers: token, body: { version: got.body.version, markdown: 'apple\n\n- [ ] **외우기**\n\n| 단어 | 뜻 |\n| --- | --- |\n| apple | 사과 |' } }); assert.equal(ok.status, 200);
    await q.locator('main .tiptap td', { hasText: '사과' }).waitFor(); assert.equal(await q.locator('main .tiptap li strong').innerText(), '외우기'); await q.locator('main .tiptap > p').first().click(); await q.keyboard.press('End'); await q.keyboard.type(' pie'); await q.waitForTimeout(900);
    assert.match((await api('GET', '/notes/' + n.id, { headers: token })).body.markdown, /^apple pie\n/);
  });
  await step('인증 신청, 관리자가 돌려보내고, 다시 신청해서 받음', async () => {
    await to(p, '#/apps/' + id); await p.getByRole('link', { name: '인증 신청' }).click(); await p.getByLabel('앱이 하는 일').fill('단어를 카드로 바꿔요.'); await p.getByLabel('시험하는 방법').fill('1. 표를 만든다\n2. 연결한다'); await p.getByLabel('이메일').fill('minseo@example.com'); await p.getByLabel('시험용 계정 (필요할 때만)').fill('tester / 1234'); await shot(p, '신청'); await btn(p, '인증 신청').click(); await btn(p, '신청 취소').waitFor(); await shot(p, '신청한뒤');
    await r.goto(f.url); await r.locator('.cx-count', { hasText: /[1-9]/ }).waitFor(); await r.locator('.cx-row').click(); await r.locator('.cx-tabs a', { hasText: '인증 신청' }).click(); await item(r, NAME).waitFor(); await shot(r, '신청목록'); await item(r, NAME).locator('a').click(); await r.getByText('tester / 1234').waitFor(); await r.getByText('minseo@example.com').waitFor(); await shot(r, '시험');
    await btn(r, '돌려보내기').click(); await r.getByText('까닭을 적어 주세요').waitFor(); await r.locator('textarea').fill('표의 첫 줄이 지워져요.'); await btn(r, '돌려보내기').click(); await r.waitForURL(/asks/);
    await to(p, '#/apps/mine'); await item(p, '인증 돌아옴').waitFor(); await to(p, '#/apps/' + id + '/prove'); await p.locator('mark', { hasText: '첫 줄이 지워져요' }).waitFor(); await shot(p, '돌아옴'); await btn(p, '다시 신청').click(); assert.equal(await p.getByLabel('이메일').inputValue(), 'minseo@example.com'); await btn(p, '인증 신청').click(); await btn(p, '신청 취소').waitFor();
    await to(r, '#/apps/' + id + '/review'); await btn(r, '인증 주기').click(); await r.waitForURL(/asks/);
    await to(q, '#/apps'); await q.getByLabel('앱 찾기').fill(NAME); await q.locator('.cx-list li .cx-ok').waitFor(); assert.equal(await item(q, NAME).locator('.cx-maker').first().innerText(), '민서'); await item(q, NAME).getByText('연결됨').waitFor(); await q.getByLabel('앱 찾기').fill(''); await q.waitForTimeout(500); await shot(q, '모든앱');
    await q.goto(f.url + ask()); await q.locator('mark .cx-ok').waitFor(); await shot(q, '허용인증');
  });
  await step('인증받은 앱을 고치면 ✓가 풀리고, 관리자는 인증을 거둘 수 있음', async () => {
    await to(p, '#/apps/' + id); await p.locator('.cx-top .cx-ok').waitFor(); await p.getByLabel('한 줄 소개').fill('바뀐 소개'); await btn(p, '저장').click(); await p.locator('dialog', { hasText: '인증이 풀려요' }).getByRole('button', { name: '저장' }).click(); await p.getByRole('link', { name: '인증 신청' }).waitFor(); assert.equal(await p.locator('.cx-ok').count(), 0);
    await f.pool.query("update notepia_apps set proof = 'verified' where id = $1", [id]); await to(r, '#/apps'); await item(r, NAME).locator('a').click(); await r.locator('textarea').fill('더는 안 돼요'); await btn(r, '인증 거두기').click(); await r.waitForURL(/#\/apps$/); assert.equal((await f.pool.query('select proof from notepia_apps where id = $1', [id])).rows[0].proof, 'returned');
  });
  await step('연결을 끊으면 앱이 바로 못 읽음', async () => {
    await to(q, '#/apps/linked'); await item(q, NAME).getByText('읽기, 수정').waitFor(); await shot(q, '연결된앱'); await item(q, NAME).getByRole('button').click(); await q.locator('dialog').getByRole('button', { name: '연결 끊기' }).click(); await q.getByText('앱 없음').waitFor(); assert.equal((await api('GET', '/notes', { headers: token })).status, 401);
  });
  await step('MCP: 주소가 보이고, 스스로 등록한 AI 앱은 허용한 뒤 연결된 앱에만 나옴', async () => {
    const ai = (await f.pool.query('select notepia_api_client($1, $2) v', ['AI ' + tag, JSON.stringify(['https://claude.ai/api/mcp/auth_callback'])])).rows[0].v, back = { client_id: ai.id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback' };
    await q.context().route('https://claude.ai/**', (x) => x.fulfill({ contentType: 'text/html', body: '<h1>AI</h1>' }));
    await q.goto(f.url + ask(back)); await btn(q, '허용').waitFor(); const text = await q.locator('.cx-solo').innerText(); assert.ok(text.includes('앱이 스스로 적은 이름') && text.includes('claude.ai') && text.includes('메모 만들고 고치고 지우기') && !text.includes('만든 사람'), text); await shot(q, 'MCP허용');
    await btn(q, '허용').click(); await q.waitForURL(/code=/); assert.equal(new URL(q.url()).searchParams.get('iss'), 'https://taloric-knowledge.frenchfries777mc.workers.dev/notepia');
    await q.goto(f.url + '#/apps/linked'); await item(q, 'AI ' + tag).getByText('AI 앱 (MCP)').waitFor(); await item(q, 'AI ' + tag).getByText('읽기, 수정, 삭제').waitFor(); await q.locator('code', { hasText: /^https:\/\/notepia\.frenchfries777\.com\/mcp$/ }).waitFor(); await shot(q, 'MCP연결됨');
    await to(q, '#/apps'); await q.getByLabel('앱 찾기').fill('AI ' + tag); await q.getByText('앱 없음').waitFor(); await q.getByLabel('앱 찾기').fill(''); await item(q, NAME).waitFor();
    await to(q, '#/apps/linked'); await item(q, 'AI ' + tag).getByRole('button').click(); await q.locator('dialog').getByRole('button', { name: '연결 끊기' }).click(); await item(q, 'AI ' + tag).waitFor({ state: 'detached' });
  });
  await step('휴대폰 화면, 어두운 화면, 기능이 없는 서버', async () => {
    const ph = await f.open(b, J, { viewport: { width: 390, height: 844 }, colorScheme: 'dark' }), x = ph.page; await x.goto(f.url); await x.locator('.cx-row').click(); await item(x, NAME).waitFor(); await x.waitForTimeout(400); await shot(x, '휴대폰모든앱'); await x.getByRole('button', { name: '메모 목록 열기' }).click(); await x.waitForTimeout(400); await shot(x, '휴대폰목록');
    await f.pool.query("update notepia_apps set proof = 'asked', what = '하는 일', how = '방법', email = 'a@b.kr' where id = $1", [id]); await to(x, '#/apps/' + id + '/review'); await btn(x, '인증 주기').waitFor(); await x.waitForTimeout(300); await shot(x, '휴대폰시험'); assert.equal(await x.evaluate(() => document.documentElement.scrollWidth), 390);
    const mp = await f.open(b, M, { viewport: { width: 390, height: 844 } }); await mp.page.goto(f.url + '#/apps/' + id); await mp.page.getByText('연결할 주소').waitFor(); await shot(mp.page, '휴대폰앱'); assert.equal(await mp.page.evaluate(() => document.documentElement.scrollWidth), 390); assert.deepEqual(mp.page.errors, []);
    const old = await f.open(b, U, { noApps: true }); await old.page.goto(f.url); await btn(old.page, '새 메모').first().waitFor(); await old.page.waitForTimeout(500); assert.equal(await old.page.locator('.cx-row').isVisible(), false); assert.deepEqual([...x.errors, ...old.page.errors], []);
  });
  await step('앱 지우기', async () => { await to(p, '#/apps/' + id); await btn(p, '앱 지우기').click(); await p.locator('dialog').getByRole('button', { name: '지우기', exact: true }).click(); await p.getByText('앱 없음').waitFor(); });
  assert.deepEqual([...p.errors, ...q.errors, ...r.errors], []);
} catch (e) { console.error(e); for (const [n, pg] of [['p', p], ['q', q], ['r', r]]) await pg.screenshot({ path: '/tmp/connect-' + n + '.png' }).catch(() => {}); process.exitCode = 1; }
await b.close(); await f.stop();
