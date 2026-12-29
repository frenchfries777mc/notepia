// 메모 지도 시험. 먼저 sh test/db.sh keep, node build.mjs. SHOT=경로 를 주면 화면을 남긴다
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as Y from 'yjs';
import { start } from './fake.mjs';
import { graphOf, arrange } from '../src/map.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');

// ---------- 셈 ----------
{
  const N = (id, more) => ({ id, ...more }), links = { a: ['b', 'b', 'a', 'gone'], b: ['a', 'c'], c: [], lock: ['a'], d: ['lock'], alone: [] };
  const g = graphOf([N('a'), N('b'), N('c'), N('lock', { locked: true }), N('d'), N('alone')], (id) => links[id]);
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), ['a', 'b', 'c', 'd', 'lock']); assert.deepEqual(g.edges.map(({ a, b }) => a.id + b.id).sort(), ['ab', 'bc', 'dlock']);
  const many = Array.from({ length: 500 }, (_, i) => N('n' + i)), big = graphOf(many, (id) => { const i = +id.slice(1); return i ? ['n' + Math.floor(i / 4), 'n' + (i * 7) % 500] : []; }), t = performance.now();
  arrange(big.nodes, big.edges, 1.5); const took = performance.now() - t; assert.ok(took < 3000, took + 'ms'); assert.ok(big.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
  let near = Infinity; for (const p of big.nodes) for (const q of big.nodes) if (p !== q) near = Math.min(near, Math.hypot(p.x - q.x, p.y - q.y)); assert.ok(near > 3, '겹친 점 ' + near);
  console.log('ok 셈: 500개 자리 정하기 ' + Math.round(took) + 'ms');
}

const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6);
const wait = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const shot = async (pg, name) => { if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '-' + name + '.png' }); };
// 링크가 든 메모를 DB 에 바로 만든다
async function seed(u, title, links = []) {
  const run = (sql, args) => f.as(u.id, '', (c) => c.query(sql, args)), id = (await run('select notepia_create() v')).rows[0].v; await run('select notepia_rename($1, $2)', [id, title]);
  await link(u, id, links); return id;
}
async function link(u, id, links) {
  const doc = new Y.Doc(), p = new Y.XmlElement('paragraph'); doc.getXmlFragment('default').push([p]); p.push([new Y.XmlText('글 ')]);
  for (const to of links) { const l = new Y.XmlElement('noteLink'); l.setAttribute('note', to); p.push([l]); }
  await f.as(u.id, '', (c) => c.query('select notepia_push($1, $2)', [id, Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')]));
}
const A = await f.addUser('ma' + tag, '주인'), B = await f.addUser('mb' + tag, '친구'), a = await f.open(b, A), p = a.page, pulls = []; p.on('request', (q) => { if (/rpc\/notepia_pull/.test(q.url())) pulls.push(q.postDataJSON().p_note); });
const dot = (pg, name) => pg.locator('.map-dot[aria-label^="' + name + '"]'), names = async (pg) => (await pg.locator('.map-dot').evaluateAll((l) => l.map((x) => x.getAttribute('aria-label')))).sort(), lines = (pg) => pg.locator('.map-lines line').count();
const still = async (pg) => { let was = ''; await wait(async () => { const now = await pg.locator('.map-dot').evaluateAll((l) => l.map((x) => x.getAttribute('transform')).join()); const same = now && now === was; was = now; return same; }, '멈춤'); };
const mapBtn = (pg) => pg.getByRole('button', { name: '메모 지도' });
try {
  await step('이은 메모가 없으면 없다고만 보임', async () => {
    await seed(A, '혼자 있는 메모'); await p.goto(f.url); await mapBtn(p).click(); await p.getByText('[[ 로 이은 메모 없음').waitFor(); assert.equal(await p.locator('.map-tools').isVisible(), false); assert.equal(await p.title(), '메모 지도 - Notepia'); await shot(p, 'empty');
  });
  const id = {}; await step('이은 메모만 점과 선으로, 겹친 링크는 선 하나로', async () => {
    id.theirs = await seed(B, '친구의 비밀 계획'); id.trash = await seed(A, '버린 메모'); id.lock = await seed(A, '일기장', []);
    id.calc = await seed(A, '미적분'); id.lin = await seed(A, '선형대수', [id.calc]); id.math = await seed(A, '수학', [id.calc, id.lin, id.lin, id.lock, id.trash, id.theirs]); await link(A, id.calc, [id.math]); await link(A, id.lock, [id.calc]);
    await f.as(A.id, '', (c) => c.query('select notepia_trash($1, true)', [id.trash]));
    await p.reload(); await wait(async () => (await p.locator('.map-dot').count()) >= 4, '지도'); await wait(async () => !(await p.locator('.map-note').innerText()), '다 읽음');
    assert.deepEqual(await names(p), ['미적분', '선형대수', '수학', '일기장']); assert.equal(await lines(p), 5); assert.ok(!(await p.content()).includes('친구의 비밀 계획'));
  });
  await step('메모에서 [[ 로 이으면 지도에 바로 나오고, 마지막에 연 메모가 표시됨', async () => {
    await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.title').fill('물리'); await p.locator('main .tiptap').click(); await p.keyboard.type('[[미적'); await p.locator('.slash button').first().click(); await p.locator('.tiptap .note-link').waitFor();
    await mapBtn(p).click(); await dot(p, '물리').waitFor(); assert.equal(await lines(p), 6); assert.match(await dot(p, '물리').getAttribute('class'), /here/);
  });
  await step('점을 누르면 열리고, 끌면 열리지 않고 옮겨짐', async () => {
    await still(p); const box = await dot(p, '수학').locator('.map-ball').boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await p.mouse.move(x, y); await p.locator('.map.lit').waitFor(); assert.match(await dot(p, '선형대수').getAttribute('class'), /on/); assert.doesNotMatch(await dot(p, '물리').getAttribute('class'), /on/); await shot(p, 'hover');
    await p.mouse.down(); await p.mouse.move(x + 60, y + 30, { steps: 4 }); await p.mouse.up(); await still(p); assert.match(p.url(), /#\/map$/);
    const to = await dot(p, '수학').locator('.map-ball').boundingBox(); assert.ok(Math.abs(to.x - box.x - 60) < 2 && Math.abs(to.y - box.y - 30) < 2, JSON.stringify([box, to]));
    await p.mouse.wheel(0, -200); await still(p); await p.getByRole('button', { name: '모두 보이기' }).click(); await still(p); const back = await dot(p, '수학').locator('.map-ball').boundingBox(); assert.ok(Math.abs(back.x - box.x) < 2 && Math.abs(back.y - box.y) < 2);
    await dot(p, '수학').locator('.map-ball').click(); await wait(async () => (await p.locator('.title').count()) && (await p.locator('.title').inputValue()) === '수학', '열림'); await p.goBack(); await p.locator('.map-dot').first().waitFor();
    await dot(p, '선형대수').focus(); await p.keyboard.press('Enter'); await wait(async () => (await p.locator('.title').count()) && (await p.locator('.title').inputValue()) === '선형대수', '자판으로 열림');
  });
  await step('잠근 메모의 본문은 읽지 않고, 그 안의 링크도 그리지 않음', async () => {
    await p.locator('.note', { hasText: '일기장' }).click(); await p.getByRole('button', { name: '메모 잠금' }).click(); const d = p.locator('dialog'); await wait(async () => (await d.count()) || (await p.locator('.lock-btn[aria-pressed=true]').count()), '잠금 창');
    if (await d.count()) { await d.getByLabel('새 비밀번호', { exact: true }).fill('열려라 1'); await d.getByLabel('새 비밀번호 다시').fill('열려라 1'); await d.getByRole('button', { name: '정하기' }).click(); }
    await p.locator('.lock-btn[aria-pressed=true]').waitFor(); await p.keyboard.press('Escape'); await mapBtn(p).click(); await dot(p, '일기장, 잠근 메모').waitFor(); await wait(async () => (await lines(p)) === 5, '일기장 → 미적분 선이 빠짐');
    pulls.length = 0; await p.reload(); await dot(p, '일기장, 잠근 메모').waitFor(); await wait(async () => (await lines(p)) === 5 && !(await p.locator('.map-note').innerText()), '다시 읽음'); assert.ok(pulls.length && !pulls.includes(id.lock));
  });
  await step('끊겨도 기기에 둔 것으로 그리고, 못 읽은 메모는 다시 읽을 수 있음', async () => {
    await p.waitForTimeout(800); a.net.down = true; await p.reload(); await wait(async () => (await lines(p)) === 5, '끊긴 채 지도'); a.net.down = false;
    const n = await f.open(b, A, { noDevice: true }), q = n.page, stop = (r) => (r.request().postDataJSON() || {}).p_note === id.math ? r.abort() : r.fallback(); await n.ctx.route(/rpc\/notepia_pull/, stop);
    await q.goto(f.url + '#/map'); await q.getByText('메모 1개는 못 읽었어요.').waitFor(); assert.equal(await lines(q), 3); await n.ctx.unroute(/rpc\/notepia_pull/, stop); await q.getByRole('button', { name: '다시 읽기' }).click(); await wait(async () => (await lines(q)) === 5, '다시 읽은 선'); await n.ctx.close();
  });
  await step('휴대폰: 목록에서 열고, 두 손가락으로 키우고, 눌러서 염', async () => {
    const m = await f.open(b, A, { viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true }), q = m.page; await q.goto(f.url); await mapBtn(q).tap(); await q.locator('.map-dot').first().waitFor(); await still(q); await shot(q, 'phone');
    const gap = async () => { const [x, y] = await Promise.all(['수학', '물리'].map((n) => dot(q, n).locator('.map-ball').boundingBox())); return Math.hypot(x.x - y.x, x.y - y.y); }, was = await gap(), c = await m.ctx.newCDPSession(q), touch = (type, ...pts) => c.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await touch('touchStart', [150, 600], [220, 600]); for (let i = 1; i <= 5; i++) await touch('touchMove', [150 - i * 8, 600], [220 + i * 8, 600]); await touch('touchEnd'); await still(q); assert.ok((await gap()) > was * 1.5, '벌리면 커짐'); assert.match(q.url(), /#\/map$/);
    await q.getByRole('button', { name: '모두 보이기' }).tap(); await still(q); await dot(q, '미적분').locator('.map-ball').tap(); await wait(async () => (await q.locator('.title').count()) && (await q.locator('.title').inputValue()) === '미적분', '열림'); assert.deepEqual(q.errors, []); await m.ctx.close();
  });
  await step('메모가 많아도 이름이 서로 겹치지 않음', async () => {
    const C = await f.addUser('mc' + tag, '많음'), ids = [], T = ['여행', '유럽 여행 계획', '파리 맛집', '숙소', '예산', '회의록', '신제품 회의 12월', '디자인 시안', '마케팅', '할 일', '독서', '코스모스 읽고', '사피엔스', '운동', '러닝 기록', '요리', '김치찌개 레시피', '파스타', '공부', '영어 단어', '일본어 문법 정리', '프로그래밍', '파이썬', '자바스크립트', '집', '가구 목록', '이사 준비 체크리스트와 연락할 곳들 모음', '건강', '병원', '영화'];
    for (let i = 0; i < T.length; i++) ids.push(await seed(C, T[i], i % 9 === 8 ? [] : i ? [ids[[0, 5, 10, 18][i % 4] < i ? [0, 5, 10, 18][i % 4] : 0], ...(i % 6 === 0 ? [ids[i - 1]] : [])] : []));
    const o = await f.open(b, C), q = o.page; await q.goto(f.url + '#/map'); await wait(async () => (await q.locator('.map-dot').count()) > 20 && !(await q.locator('.map-note').innerText()), '지도'); await still(q); await shot(q, 'many');
    const over = await q.locator('.map-dot:not(.mute) text').evaluateAll((l) => { const r = l.map((x) => x.getBoundingClientRect()); return r.flatMap((x, i) => r.slice(i + 1).filter((y) => x.left < y.right - 1 && x.right > y.left + 1 && x.top < y.bottom - 3 && x.bottom > y.top + 3)).length; }); assert.equal(over, 0);
    await q.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await shot(q, 'many-dark'); assert.deepEqual(o.page.errors, []);
  });
  assert.deepEqual(p.errors.filter((e) => !/ERR_|fetch/.test(e)), []);
} finally { await b.close(); await f.stop(); }
process.exit(0);
