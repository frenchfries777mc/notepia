// AI 가 열지 않은 메모에 넣고, 고치고, 지우는 시험. 먼저 sh test/db.sh keep, node build.mjs.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), A = await f.addUser('o' + tag, '주인'), B = await f.addUser('p' + tag, '친구');
const wait = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
// may: 연 메모 확인에 줄 답, to: 다른 메모 확인에 줄 답
const w = { may: 'NO', to: '1 CHANGE', reply: '' }, seen = [], gates = [];
w.ai = (r) => { if (r.task === 'photo.read') return '[[1]]\n(없음)'; if (r.prompt.startsWith('<said>')) { gates.push(r); return r.system.includes('some of their other notes') ? w.to : w.may; } seen.push(r); return typeof w.reply === 'function' ? w.reply(r) : w.reply; };
const a = await f.open(b, A, w), bb = await f.open(b, B), p = a.page, q = bb.page, c = p.locator('.ai'), last = () => c.locator('.bot').last();
const blocks = (pg = p) => pg.locator('.tiptap').evaluate((e) => [...e.children].map((x) => { const y = x.cloneNode(true); y.querySelectorAll('.collaboration-carets__caret,.photo-bar').forEach((z) => z.remove()); return (x.querySelector('table') || x.tagName === 'TABLE' ? 'TABLE' : x.tagName) + ':' + y.textContent.replace(/[\u2060\ufeff]/g, ''); }).filter((x, i, l) => i < l.length - 1 || x !== 'P:'));
const saved = () => wait(async () => (await p.locator('.status').innerText()) === '저장됨', '저장');
const ask = async (s, reply, to = '1 CHANGE', may = 'NO') => { Object.assign(w, { to, may, reply }); const n = await c.locator('.bot .ai-acts, .bot .bad').count(); await c.locator('textarea').fill(s); await p.keyboard.press('Enter'); await wait(async () => (await c.locator('.bot .ai-acts, .bot .bad').count()) > n, s); };
const make = async (title, lines) => { await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.tiptap').waitFor(); await p.locator('.title').fill(title); await p.locator('.tiptap').click(); for (const [i, l] of lines.entries()) { if (i) await p.keyboard.press('Enter'); await p.keyboard.type(l); } await saved(); await wait(async () => (await f.pool.query('select title from notepia_notes where id = $1', [p.url().split('/n/')[1]])).rows[0].title === title, '제목'); return p.url().split('/n/')[1]; };
const go = async (id, pg = p) => { await pg.goto(f.url + '#/n/' + id); await pg.reload(); await pg.locator('.tiptap').waitFor(); await pg.waitForTimeout(200); };
const read = async (id) => { await go(id); return blocks(); };
const num = (r, title) => { const m = new RegExp('^(\\d+)\\. ' + title + ' \\|', 'm').exec(r.prompt); if (!m) throw new Error('목록에 없음: ' + title + '\n' + r.prompt.slice(0, 600)); return Number(m[1]); };
const bubble = () => last().locator('.ai-bubble').innerText(), acts = () => last().locator('.ai-acts button').allInnerTexts();
const pushes = async (id) => Number((await f.pool.query('select last_seq n from notepia_notes where id = $1', [id])).rows[0].n), titleOf = async (id) => (await f.pool.query('select title from notepia_notes where id = $1', [id])).rows[0].title;
const open = (title, then) => (r) => (r.prompt.includes('# open ') ? then(num(r, title), r) : `<look>open ${num(r, title)}</look>`);
try {
  const math = await make('수학', ['하나', '둘', '셋']), desk = await make('책상', ['연 메모']);
  await step('열지 않은 메모를 찾아 읽고 고침. 연 메모는 그대로, 고친 메모가 링크로 보임', async () => {
    const n = gates.length; await ask('수학 메모 둘째 줄 고치고 넷 추가해 줘', open('수학', (k, r) => { assert.ok(r.prompt.includes(`⟦${k}#2⟧\n둘`) && r.prompt.includes(`⟦${k}#end⟧`)); return `<edit at="${k}#2">둘 **고침**</edit><add after="${k}#3">넷</add><del at="${k}#1"/>\n[수학](note:${k})을 고쳤어요.`; }), '1 CHANGE DELETE');
    assert.equal(gates.length, n + 1); assert.ok(gates.at(-1).system.includes('1. 수학 |') && !/하나|둘 \*/.test(JSON.stringify(gates.at(-1))));   // 확인에는 메모의 글이 들어가지 않는다
    assert.equal(await bubble(), '수학을 고쳤어요.'); assert.ok((await last().locator('a').getAttribute('href')).endsWith('#/n/' + math)); assert.deepEqual(await acts(), ['되돌리기']); assert.deepEqual(await blocks(), ['P:연 메모']);
    assert.ok((await f.pool.query('select doc::text d from notepia_versions where note_id = $1 and keep', [math])).rows.some((r) => r.d.includes('하나') && r.d.includes('셋')), '고치기 직전 글이 이전 버전에');
    await q.waitForTimeout(100); await last().locator('a').click(); await wait(async () => (await blocks()).join() === 'P:둘 고침,P:셋,P:넷', '수학 메모'); assert.equal(await p.locator('.tiptap strong').innerText(), '고침');
  });
  await step('읽지 않고도 끝에 넣고 제목을 바꿈. 되돌리기', async () => {
    await go(desk); const n = seen.length; await ask('수학 메모 끝에 다섯 넣고 이름은 수학 1로', (r) => `<add after="${num(r, '수학')}#end">| a | b |\n|---|---|\n| $x^2$ | 2 |</add><rename note="${num(r, '수학')}">수학 1</rename>\n넣었어요.`);
    assert.equal(seen.length, n + 1); assert.equal(await titleOf(math), '수학 1'); assert.ok((await bubble()).includes('넣었어요.') && (await bubble()).includes('수학')); assert.equal(await last().locator(`a[href$="${math}"]`).count(), 1);
    await wait(async () => (await p.locator('.notes').innerText()).includes('수학 1'), '목록의 제목');
    const z = await a.ctx.newPage(); await z.goto(f.url + '#/n/' + math); await wait(async () => (await blocks(z)).length === 4, '표'); assert.equal(await z.locator('table .katex').count(), 1);
    await last().getByText('되돌리기').click(); await p.getByText('되돌렸어요.').waitFor(); assert.equal(await titleOf(math), '수학'); await wait(async () => (await blocks(z)).join() === 'P:둘 고침,P:셋,P:넷', '되돌림이 열린 화면에도'); 
    await ask('수학에 여섯', (r) => `<add note="${num(r, '수학')}" after="end">여섯</add>`); await wait(async () => (await blocks(z)).includes('P:여섯'), '여섯'); assert.ok((await bubble()).startsWith('메모에 넣었어요.'));
    await z.locator('.tiptap p').first().click(); await z.waitForTimeout(600); await z.keyboard.press('Home'); await z.keyboard.type('내가 '); await wait(async () => (await z.locator('.status').innerText()) === '저장됨', '저장');
    await last().getByText('되돌리기').click(); await p.getByText('그 뒤에 고친 글이 있어요').waitFor(); assert.deepEqual(await blocks(z), ['P:내가 둘 고침', 'P:셋', 'P:넷', 'P:여섯']); await z.close();
  });
  await step('부탁이 확인되지 않으면 고치지 않고 단추로 물음', async () => {
    await go(desk); const n = await pushes(math); await ask('이 메모 고쳐 줘', (r) => `<edit at="1">연 메모 고침</edit><add after="${num(r, '수학')}#end">몰래</add>\n고쳤어요.`, '1 NO', 'CHANGE');
    assert.deepEqual(await blocks(), ['P:연 메모']); assert.equal(await pushes(math), n); assert.ok((await bubble()).includes('몰래') && (await bubble()).includes('수학') && !(await bubble()).includes('고쳤어요')); assert.equal((await acts())[0], '메모 고치기');
    await last().getByText('메모 고치기').click(); await last().getByText('되돌리기').waitFor(); assert.deepEqual(await blocks(), ['P:연 메모 고침']); assert.equal(await pushes(math), n + 1);
    await last().getByText('되돌리기').click(); await p.getByText('되돌렸어요.').waitFor(); assert.deepEqual(await blocks(), ['P:연 메모']); assert.equal(await pushes(math), n + 2);
    await ask('수학에 넣어 줘', open('수학', (k) => `<del at="${k}#1"/>`), '1 CHANGE'); assert.equal((await acts())[0], '지우기'); assert.ok((await bubble()).includes('지울 글: 내가 둘')); assert.equal(await pushes(math), n + 2);   // 넣으라고만 했는데 지우려 하면 묻는다
  });
  await step('읽지 않은 자리와 헷갈리는 번호는 고치지 않음', async () => {
    const n = await pushes(math); for (const x of ['<edit at="K#2">몰래</edit>', '<del at="K.1"/>', '<edit at="K#1-9#2">몰래</edit>', '<edit note="K">몰래</edit>', '<add after="99#end">몰래</add>']) { await ask('수학 고쳐 줘', (r) => x.replace('K', num(r, '수학')) + '\n고쳤어요.', '1 CHANGE DELETE', 'CHANGE DELETE'); assert.ok((await last().innerText()).includes('읽지 못한 부분은'), x); assert.ok(!(await last().innerText()).includes('고쳤어요'), x); }
    assert.equal(await pushes(math), n); assert.deepEqual(await blocks(), ['P:연 메모']);
  });
  await step('기다리는 동안 남이 고치면: 다른 곳은 합치고, 같은 곳이면 아무것도 하지 않음. 사진은 남음', async () => {
    await go(math); await p.getByRole('button', { name: '공유', exact: true }).click(); await p.getByLabel('초대할 사람').fill(B.name); await p.locator('dialog form select').selectOption('edit'); await p.getByRole('button', { name: '초대', exact: true }).click(); await p.locator('.members').getByText('친구').waitFor(); await p.locator('dialog [aria-label=닫기]').click();
    await p.locator('input[type=file]').setInputFiles({ name: 'a_b.png', mimeType: 'image/png', buffer: PNG }); await p.locator('figure').waitFor(); await saved(); const was = (await blocks()).filter((x) => x.startsWith('P:')); await go(desk); await go(math, q);
    const type = async (i, s) => { await q.locator('.tiptap > p').nth(i).click(); await q.waitForTimeout(600); await q.keyboard.press('End'); await q.keyboard.type(s); await wait(async () => (await q.locator('.status').innerText()) === '저장됨', '친구 저장'); };
    const at = (r, text) => Number(new RegExp('#(\\d+)⟧\\n' + text).exec(r.prompt)[1]), shot = (r) => at(r, '\\[사진: a_b\\.png\\]');
    await ask('수학 고쳐 줘', open('수학', async (k, r) => { await type(0, '!!'); return `<edit at="${k}#${shot(r)}">사진 자리 글</edit><edit at="${k}#${at(r, '셋')}">셋 고침</edit>\n고쳤어요.`; }));
    await wait(async () => (await blocks(q)).includes('P:셋 고침'), '친구 화면'); assert.equal(await q.locator('.tiptap figure').count(), 1); assert.ok((await blocks(q)).includes(was[0] + '!!') && (await blocks(q)).includes('P:사진 자리 글'));
    const n = await pushes(math); await ask('수학이랑 이거 고쳐 줘', open('수학', async (k, r) => { await type(0, '??'); return `<edit at="${k}#1">덮어씀</edit><add after="end">연 메모에도</add>\n고쳤어요.`; }), '1 CHANGE', 'CHANGE');
    assert.ok((await last().innerText()).includes('수학: 그 사이 글이 바뀌어서')); assert.ok(!(await blocks(q)).join().includes('덮어씀')); assert.deepEqual(await blocks(), ['P:연 메모']); assert.ok(!(await bubble()).includes('고쳤어요')); assert.ok(await pushes(math) > n);
  });
  await step('올리다 끊기면 모두 되돌리고, 다시 누르면 한 번만 들어감', async () => {
    const n = await pushes(math); let cut = 0; await a.ctx.route('**/rpc/notepia_push', async (route) => { const d = route.request().postDataJSON(); if (d.p_note !== math || cut >= 2) return route.fallback(); if (!cut++) { const r = await f.as(A.id, '', (z) => z.query('select notepia_push($1, $2)', [d.p_note, d.p_data])); assert.ok(r); } return route.abort(); });
    await ask('둘 다에 끝이라고 써 줘', (r) => `<add after="end">연 끝</add><add after="${num(r, '수학')}#end">수학 끝</add>\n썼어요.`, '1 CHANGE', 'CHANGE'); await last().getByText('서버에 연결하지 못했어요').waitFor(); assert.deepEqual(await blocks(), ['P:연 메모']); assert.equal(await pushes(math), n + 1);
    await last().getByText('메모에 넣기').click(); await last().getByText('되돌리기').waitFor(); assert.deepEqual(await blocks(), ['P:연 메모', 'P:연 끝']); await wait(async () => (await blocks(q)).filter((x) => x === 'P:수학 끝').length === 1, '한 번만'); await a.ctx.unroute('**/rpc/notepia_push');
    await last().getByText('되돌리기').click(); await wait(async () => !(await blocks(q)).includes('P:수학 끝'), '되돌림'); 
  });
  await step('읽기만 하는 메모, 휴지통, 잠근 메모는 고치지 않음. 읽기만 하는 메모를 열어도 내 메모는 고침', async () => {
    const ro = await f.as(B.id, '', async (z) => { const id = (await z.query('select notepia_create() id')).rows[0].id; await z.query('select notepia_rename($1, $2)', [id, '친구 글']); await z.query('select notepia_invite($1, $2, $3)', [id, A.name, 'view']); return id; });
    await go(desk); await ask('친구 글에 넣어 줘', (r) => `<add after="${num(r, '친구 글')}#end">몰래</add>\n넣었어요.`); assert.ok((await last().innerText()).includes('친구 글: 이 메모는 읽기만')); assert.equal(await pushes(ro), 0);
    const n = await pushes(math); await go(ro); await ask('수학에 일곱 넣어 줘', (r) => { assert.ok(r.system.includes('can only read the open note') && r.system.includes('other notes in <notes>')); return `<add after="${num(r, '수학')}#end">일곱</add>`; }); assert.deepEqual(await acts(), ['되돌리기']); assert.equal(await pushes(math), n + 1);
    await go(desk); await ask('수학에 여덟', async (r) => { await f.as(A.id, '', (z) => z.query('select notepia_trash($1, true)', [math])); return `<add after="${num(r, '수학')}#end">여덟</add>`; }); assert.ok((await last().innerText()).includes('수학: 휴지통으로 옮긴')); assert.equal(await pushes(math), n + 1);
    await f.as(A.id, '', async (z) => { await z.query('select notepia_trash($1, false)', [math]); await z.query("select notepia_lock_password('1234567890')"); }); await go(desk);
    await ask('수학에 아홉', async (r) => { await f.as(A.id, '', (z) => z.query('select notepia_lock($1)', [math])); return `<add after="${num(r, '수학')}#end">아홉</add>`; }); assert.ok((await last().innerText()).includes('수학: 잠긴 메모')); assert.equal(await pushes(math), n + 1);   // 답하는 사이에 잠갔다
    await ask('수학에 열', (r) => { assert.ok(!r.prompt.includes('. 수학 |')); return '<add after="1#end">열</add>'; }, '1 NO'); assert.equal(await pushes(math), n + 1);
  });
  await step('열린 길이가 긴 메모도 서버가 받는 크기 안', async () => {
    await make('긴 메모', ['시작']); await p.evaluate(() => { const d = new DataTransfer(); d.setData('text/html', Array.from({ length: 80 }, (_, i) => '<p>문단' + (i + 1) + ' ' + '가나다라마바사아자차'.repeat(12) + '</p>').join('')); document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); await wait(async () => (await blocks()).length >= 80, '긴 글'); await saved(); const id = p.url().split('/n/')[1]; await go(desk);
    let k = 0; await ask('긴 메모 앞뒤 고쳐 줘', (r) => { const m = num(r, '긴 메모'); k++; if (k === 1) return `<look>open ${m}</look><look>open ${m}:4</look>`; const l = [...r.prompt.matchAll(new RegExp(`⟦${m}#(\\d+)⟧\\n문단40`, 'g'))]; if (k === 2) return `<edit at="${m}#1">앞 고침</edit><look>open ${m}:3</look>`; assert.ok(r.prompt.includes(`<done>edit ${m}#1</done>`)); return `<edit at="${m}#3">뒤 고침</edit>\n고쳤어요.`; });
    const now = await read(id); assert.ok(now[0].endsWith('앞 고침') && now[2] === 'P:뒤 고침' && now.length >= 80, now.slice(0, 3).join());
    const big = Math.max(...f.aiCalls.map((r) => Buffer.byteLength(JSON.stringify(r)))); console.log('   가장 큰 요청', big); assert.ok(big < 38000, '서버가 받는 크기를 넘음: ' + big);
  });
  await step('손글씨, 녹음, 칸 식이 있는 열지 않은 메모도 읽고 고치고, 손대지 않은 것은 그대로', async () => {
    const id = await make('섞인 메모', ['글 하나']); await p.evaluate(() => { const e = document.querySelector('.tiptap').editor, cell = (type, text) => ({ type, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }); e.commands.insertContentAt(e.state.doc.content.size, [
      { type: 'drawing', attrs: { w: 720, h: 360 }, content: [{ type: 'stroke', attrs: { s: 'p0,35,0:AAAA' } }] }, { type: 'attachment', attrs: { path: 'x/녹음.webm', name: '녹음.webm', bytes: 10, secs: 65 } },
      { type: 'table', content: [{ type: 'tableRow', content: [cell('tableHeader', '값'), cell('tableHeader', '셈')] }, { type: 'tableRow', content: [cell('tableCell', '4'), cell('tableCell', '=A2*3')] }] }, { type: 'paragraph', content: [{ type: 'text', text: '끝 글' }] }]); }); await saved();
    const doc = () => p.evaluate(() => document.querySelector('.tiptap').editor.getJSON().content), keep = (d) => d.filter((n) => ['drawing', 'attachment', 'table'].includes(n.type)), was = keep(await doc()); assert.equal(was.length, 3); await go(desk); let k, looked = '';
    await ask('섞인 메모 끝 글 고쳐 줘', (r) => { k = num(r, '섞인 메모'); if (!r.prompt.includes('# open ')) return `<look>open ${k}</look>`; looked = r.prompt; return `<edit at="${k}#${new RegExp('#(\\d+)⟧\\n끝 글').exec(r.prompt)[1]}">끝 고침</edit>\n고쳤어요.`; });
    assert.ok(looked.includes('[그림: 손글씨]') && looked.includes('[파일: 녹음.webm]') && /=A2\\?\*3/.test(looked), looked.slice(-900)); assert.match(looked, /Files: .*"손글씨"/);
    await go(id); const now = await doc(); assert.deepEqual(keep(now), was); assert.ok(JSON.stringify(now).includes('끝 고침') && !JSON.stringify(now).includes('끝 글'));
    await go(desk); await ask('섞인 메모 표 4를 5로', (r) => { k = num(r, '섞인 메모'); if (!r.prompt.includes('# open ')) return `<look>open ${k}</look>`; const [, at, md] = new RegExp('#(\\d+)⟧\\n(\\| 값[^⟦]*)').exec(r.prompt); return `<edit at="${k}#${at}">${md.trim().replace('| 4 ', '| 5 ')}</edit>\n고쳤어요.`; });
    await go(id); const cells = JSON.stringify(keep(await doc())); assert.ok(cells.includes('"5"') && cells.includes('"=A2*3"'), cells);   // 본 그대로 돌려준 식이 깨지지 않는다
  });
  assert.deepEqual(p.errors, []); assert.deepEqual(q.errors, []); console.log('OTHER_OK');
} catch (e) { console.error(e, p.errors); await p.screenshot({ path: '/tmp/other.png' }).catch(() => {}); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
