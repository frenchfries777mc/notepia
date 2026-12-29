// 그래프 시험. 먼저 sh test/db.sh keep, node build.mjs. SHOT=경로 를 주면 화면을 남긴다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { start } from './fake.mjs';
import office from '../src/office.cjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }), tag = Date.now().toString(36).slice(-6), A = await f.addUser('g' + tag, '주인'), B = await f.addUser('h' + tag, '친구');
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
let ai = '네';
const a = await f.open(b, A, { acceptDownloads: true, ai: (r) => (typeof ai === 'function' ? ai(r) : ai) }), p = a.page, ed = p.locator('.tiptap'), dlg = p.locator('dialog'), area = dlg.locator('textarea'), pages = [p];
const shot = async (pg, name, scale) => { if (process.env.SHOT) await pg.screenshot({ path: process.env.SHOT + '-' + name + '.png', scale }); };
const paths = (where) => where.locator('.plot svg > path').evaluateAll((l) => l.map((x) => x.getAttribute('d'))), nums = (where) => where.locator('.plot svg text').allTextContents();
const doc = () => p.evaluate(() => document.querySelector('.tiptap').editor.getJSON().content);
const saved = () => wait(async () => (await p.locator('.status').innerText()) === '저장됨', '저장');
try {
  await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.title').fill('이차함수'); await ed.click(); if (await p.locator('.ai').isVisible()) await p.getByLabel('대화창 닫기').click();
  await step('/그래프 로 넣기: 치는 대로 그려지고, 못 읽는 식은 넣지 않음', async () => {
    await ed.click(); await p.keyboard.type('/그래프'); await p.locator('.slash').waitFor(); await p.keyboard.press('Enter'); await area.fill('y = x^2'); await dlg.locator('.plot svg > path').waitFor();
    await area.fill('y = ax'); await dlg.getByRole('button', { name: '넣기' }).click(); await dlg.getByText('a 값을 알 수 없어요').waitFor(); await area.fill('y = x² - 2\ny = 2x + 1'); assert.equal(await dlg.locator('.error').innerText(), ''); assert.equal((await paths(dlg)).length, 2); assert.equal(await dlg.locator('.plot-key').count(), 2); await shot(p, 'dialog');
    await dlg.getByRole('button', { name: '넣기' }).click(); await ed.locator('.graph .plot svg').waitFor(); assert.equal(await ed.locator('.graph .katex').count(), 2);
    const n = (await doc()).find((x) => x.type === 'blockMath'); assert.equal(n.attrs.graph, 'y = x² - 2\ny = 2x + 1'); assert.equal(n.attrs.view, null); assert.equal(n.attrs.latex, '\\begin{gathered}y=x^{2}-2\\\\y=2x+1\\end{gathered}'); await saved();
  });
  await step('마우스를 올리면 좌표가 보임', async () => {
    const box = await ed.locator('.plot svg').boundingBox(); await p.mouse.move(box.x + box.width * (0.5 + 1 / 16), box.y + box.height * 0.6); assert.equal(await ed.locator('.plot-tip text').textContent(), '(1, −1)'); await shot(p, 'light'); await p.mouse.move(5, 5); assert.equal(await ed.locator('.plot-tip').count(), 0);
  });
  await step('끌고 확대한 자리가 남고, 처음 위치로 돌아감', async () => {
    await ed.locator('.plot').click(); await dlg.locator('.plot svg text').first().waitFor(); const was = await nums(dlg), box = await dlg.locator('.plot svg').boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x - box.width / 4, y, { steps: 5 }); await p.mouse.up(); await wait(async () => (await nums(dlg)).includes('10'), '끌기'); await p.mouse.wheel(0, -200); await dlg.getByLabel('크게').click(); await p.waitForTimeout(100);
    await dlg.getByRole('button', { name: '바꾸기' }).click(); const v = (await doc()).find((n) => n.type === 'blockMath').attrs.view; assert.match(v, /^-?[\d.]+(,-?[\d.]+){3}$/); await saved(); await p.reload(); await ed.locator('.plot svg').waitFor();
    await ed.locator('.plot').click(); await dlg.getByLabel('처음 위치로').click(); await p.waitForTimeout(50); assert.deepEqual(await nums(dlg), was); await dlg.getByRole('button', { name: '바꾸기' }).click(); assert.equal((await doc()).find((n) => n.type === 'blockMath').attrs.view, null);
  });
  await step('수식에서 그래프로: 큰 수식은 그 자리, 문장 속 수식은 아래에', async () => {
    await p.keyboard.press('Control+End'); await p.keyboard.type('문장 '); await p.getByRole('button', { name: '수식', exact: true }).click(); await area.fill('E=mc^2'); assert.equal(await dlg.getByText('그래프 그리기').isVisible(), false);
    await area.fill('y=\\frac{1}{x}'); await dlg.getByText('한 줄에 크게').click(); await dlg.getByRole('button', { name: '넣기' }).click(); await wait(async () => (await dlg.count()) === 0, '창이 닫힘'); await ed.locator('p .katex').first().dispatchEvent('click'); await dlg.getByText('그래프 그리기').click(); await wait(async () => (await dlg.count()) === 1, '수식 창이 닫힘'); assert.equal(await area.inputValue(), 'y=\\frac{1}{x}'); await dlg.getByRole('button', { name: '넣기' }).click();
    await wait(async () => (await ed.locator('.graph').count()) === 2, '둘째 그래프'); const d = await doc(), i = d.findIndex((n) => n.content && n.content.some((k) => k.type === 'inlineMath')); assert.equal(d[i + 1].attrs.graph, 'y=\\frac{1}{x}');
  });
  await step('함께 보는 사람과 읽기 전용, 이전 버전', async () => {
    await saved(); const id = p.url().split('/n/')[1]; await f.as(A.id, '', (c) => c.query('select notepia_invite(p_note => $1, p_who => $2, p_role => $3)', [id, B.name, 'view'])); const o = await f.open(b, B); pages.push(o.page); await o.page.goto(f.url + '#/n/' + id); await wait(async () => (await o.page.locator('.graph .plot svg').count()) === 2, '친구 화면');
    await o.page.locator('.plot').first().click(); await o.page.waitForTimeout(100); assert.equal(await o.page.locator('dialog').count(), 0); await o.ctx.close();
    await p.getByLabel('이전 버전').click(); await dlg.locator('.ver-page .plot svg').first().waitFor(); await dlg.getByLabel('닫기').click();
  });
  await step('AI 가 그래프를 넣고, 고쳐도 남음', async () => {
    ai = (r) => (r.prompt.startsWith('<said>') ? 'CHANGE' : '<add after="end">\n아래는 사인 곡선이에요.\n\n```graph\ny = sin x\n```\n\n끝\n</add>\n넣었어요.'); await p.locator('.ai-tab').click(); await p.locator('.ai textarea').fill('사인 그래프 넣어 줘'); await p.keyboard.press('Enter'); await wait(async () => (await ed.locator('.graph').count()) === 3, 'AI 그래프');
    assert.ok((await nums(ed.locator('.graph').nth(2))).includes('π')); const c = f.aiCalls.find((x) => x.prompt.includes('<message>')); assert.ok(c.prompt.includes('```graph\ny = x² - 2\ny = 2x + 1\n```'), c.prompt); assert.ok(c.prompt.includes('language graph')); console.log('   AI 지시문', Buffer.byteLength(JSON.stringify(c)), '바이트');
    ai = (r) => (r.prompt.startsWith('<said>') ? 'CHANGE' : '<edit at="1">\n```graph -4,4,-3,5\ny = x^2\n```\n\n```graph\ny = kx\n```\n</edit>\n바꿨어요.'); await p.locator('.ai textarea').fill('바꿔 줘'); await p.keyboard.press('Enter'); await wait(async () => (await doc())[0].attrs?.view === '-4,4,-3,5', 'AI 고치기'); assert.equal((await doc())[1].type, 'codeBlock'); await p.getByLabel('대화창 닫기').click();
  });
  await step('다섯 형식으로 내보내기', async () => {
    const get = async (label) => { await p.getByRole('button', { name: '내보내기', exact: true }).click(); const [d] = await Promise.all([p.waitForEvent('download', { timeout: 12000 }), dlg.getByRole('button', { name: label, exact: true }).click()]), data = readFileSync(await d.path()); await dlg.waitFor({ state: 'detached' }); return data; };
    const txt = (await get('텍스트')).toString(); assert.ok(txt.includes('y = sin x') && !txt.includes('사진'), txt);
    const z = office.openZip(await get('Markdown')), md = await z.text(z.names().find((n) => n.endsWith('.md'))); assert.equal(z.names().length, 4, z.names().join()); assert.ok(md.includes('![그래프](images/1.png)') && md.includes('$$\ny=\\sin x\n$$'), md);
    const html = (await get('HTML')).toString(); assert.equal(html.split('data:image/png').length, 4); assert.ok(html.includes('width="480"') && !/data-(graph|keep)/.test(html));
    const w = office.openZip(await get('Word')); assert.equal(w.names().filter((n) => n.startsWith('word/media')).length, 3); const pdf = await get('PDF'); assert.ok(pdf.subarray(0, 4).toString() === '%PDF' && pdf.length < 1500000, pdf.length);
    if (process.env.SHOT) { const { writeFileSync } = await import('node:fs'); writeFileSync(process.env.SHOT + '.pdf', pdf); }
  });
  await step('휴대폰: 손가락으로 끌고 벌리기, 어두운 화면', async () => {
    const o = await f.open(b, A, { hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 760 } }), t = o.page; pages.push(t); await t.addInitScript(() => localStorage.setItem('notepia.theme', 'dark')); await t.goto(p.url()); await t.locator('.graph .plot svg').first().waitFor(); assert.ok(await t.evaluate(() => document.querySelector('.scroll').scrollWidth <= innerWidth)); await shot(t, 'phone');
    await t.locator('.plot').first().tap(); const d = t.locator('dialog'); await d.locator('svg').first().waitFor(); await t.waitForTimeout(200); const box = await d.locator('.plot svg').boundingBox(), before = await nums(d), cdp = await o.ctx.newCDPSession(t), y = box.y + box.height / 2, x = box.x + box.width / 2;
    const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, id) => ({ x: q, y, id })) }); await touch('touchStart', x - 20, x + 20); for (let i = 1; i <= 8; i++) await touch('touchMove', x - 20 - i * 8, x + 20 + i * 8); await touch('touchEnd'); await wait(async () => (await nums(d)).join() !== before.join(), '벌리기'); await shot(t, 'phone-dialog');
    await d.getByRole('button', { name: '지우기' }).click(); await t.waitForTimeout(200); assert.equal(await t.locator('.graph').count(), 2); await wait(async () => (await ed.locator('.graph').count()) === 2, '지우기'); await o.ctx.close();
  });
  assert.deepEqual(pages.flatMap((x) => x.errors), []); console.log('GRAPH_OK');
} catch (e) { await pages.at(-1).screenshot({ path: '/tmp/graph.png' }).catch(() => {}); console.error(e.stack.slice(0, 1500), pages.flatMap((x) => x.errors)); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
