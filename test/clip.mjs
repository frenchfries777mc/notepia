// 웹페이지 담기 시험. 먼저 sh test/db.sh keep, node build.mjs. 바깥에는 접속하지 않고 /clip 서버를 흉내 낸다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch(), tag = Date.now().toString(36).slice(-6), U = await f.addUser('c' + tag, '담기');
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const para = (i) => `<p>광합성은 식물이 빛 에너지로 양분을 만드는 과정이다. ${i}번째 문단은 엽록체에서 일어나는 반응을 차례로 설명하며, 물과 이산화탄소가 어떻게 쓰이는지 다룬다.</p>`;
const ARTICLE = `<!doctype html><html><head><title>광합성 - 배움터</title><meta property="og:title" content="광합성"><style>p{}</style></head><body>
<nav><ul><li><a href="/">홈</a></li><li><a href="/login">로그인</a></li></ul></nav><header>배움터 광고 문구</header>
<article><h1>광합성</h1>${para(1)}<h2>반응식<span class="mw-editsection">[편집]</span></h2>${para(2)}
<p>에너지는 <span class="katex"><span class="katex-mathml"><math><semantics><mi>E</mi><annotation encoding="application/x-tex">E=h\\nu</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">E=hν</span></span> 이고 <a href="/light#x">빛</a>과 <a href="javascript:window.bad=1">나쁜 링크</a><sup class="reference">[1]</sup>를 본다.</p>
<div class="katex-display"><span class="katex"><math display="block"><annotation encoding="application/x-tex">6CO_2+6H_2O</annotation></math></span></div>
<figure data-photo="" data-path="남의/경로.png"><img src="https://x.example.com/a.png" onerror="window.bad=1"><figcaption>사진 설명</figcaption></figure>
<ul><li>명반응</li><li>암반응<ul><li>캘빈 회로</li></ul></li></ul>
<table><thead><tr><th>단계</th><th>장소</th></tr></thead><tbody><tr><td>명반응</td><td>틸라코이드</td></tr></tbody></table>
<pre><code class="hljs language-js"><span class="k">const</span> a = 1;\n<span>if</span> (a &lt; 2) go();</code></pre>
<h4>더 보기</h4>${[3, 4, 5].map(para).join('')}<script>window.bad = 1</script></article><footer>저작권 배움터</footer></body></html>`;
const asked = [], euc = Buffer.concat([Buffer.from('<html><head><meta charset="euc-kr"><title>t</title></head><body><article>'), ...Array(12).fill(Buffer.concat([Buffer.from('<p>'), ...Array(40).fill(Buffer.from([0xb0, 0xa1, 0xb3, 0xaa, 0x2c, 0x20])), Buffer.from('</p>')])), Buffer.from('</article></body></html>')]);
let gate = null;
const clip = async (url) => {
  asked.push(url); if (gate) await gate;
  if (url.includes('euc')) return { body: euc, type: 'text/html' };
  if (url.includes('empty')) return { body: '<html><body><div id="root"></div></body></html>' };
  if (url.includes('robots')) return { error: 'robots' };
  if (url.includes('long')) return { body: '<html><head><title>긴 글</title></head><body><article>' + Array.from({ length: 6000 }, (_, i) => para(i)).join('') + '</article></body></html>' };
  return { body: ARTICLE };
};
const { page: p } = await f.open(b, U, { clip });
const ed = p.locator('.tiptap[contenteditable=true]'), menu = p.locator('.slash'), title = p.locator('.title');
const fresh = async () => { const id = (await f.as(U.id, '', (c) => c.query('select notepia_create() v'))).rows[0].v; await p.goto(f.url + '#/n/' + id); await p.waitForFunction((x) => location.hash.endsWith(x) && document.querySelector('.tiptap') && !document.querySelector('.tiptap').textContent, id); if (await p.locator('.ai').isVisible()) await p.getByLabel('대화창 닫기').click(); await ed.click(); return id; };
const paste = async (text) => { await p.evaluate((t) => navigator.clipboard.writeText(t), text); await p.keyboard.press('Control+v'); };
const URL1 = 'https://learn.example.com/bio/photo';
try {
  await step('빈 메모에 주소를 붙여넣으면 제목까지 담김', async () => {
    const id = await fresh(); await paste(URL1); await menu.waitFor(); assert.deepEqual(await menu.locator('button').allInnerTexts(), ['본문 담기']);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-menu.png' });
    await menu.getByText('본문 담기').click(); await ed.locator('table').waitFor(); assert.equal(await title.inputValue(), '광합성');
    const text = await ed.innerText(); for (const no of ['로그인', '광고', '저작권', '편집', '[1]', '사진 설명', '담는 중']) assert.ok(!text.includes(no), no);
    assert.ok(text.startsWith('출처: learn.example.com')); assert.equal(await ed.locator('p a').first().getAttribute('href'), URL1); assert.equal(await ed.locator('a', { hasText: /^빛$/ }).getAttribute('href'), 'https://learn.example.com/light#x');
    assert.equal(await ed.locator('a', { hasText: '나쁜' }).count(), 0); assert.equal(await ed.locator('img, .photo').count(), 0); assert.equal(await p.evaluate(() => window.bad), undefined);
    assert.equal(await ed.locator('[data-type=inline-math] .katex').count(), 1); assert.equal(await ed.locator('[data-type=block-math] .katex').count(), 1);
    assert.equal(await ed.locator('pre code').innerText(), 'const a = 1;\nif (a < 2) go();'); assert.equal(await ed.locator('ul ul li').innerText(), '캘빈 회로'); assert.equal(await ed.locator('h3').innerText(), '더 보기'); assert.equal(await ed.locator('th').count(), 2);
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-note.png' });
    await p.getByText('저장됨').waitFor(); await p.reload(); await ed.locator('table').waitFor(); assert.equal(await title.inputValue(), '광합성'); assert.ok(p.url().endsWith(id));
  });
  await step('엔터와 글자는 그대로 쓰이고 목록만 닫힘', async () => {
    await fresh(); const n = asked.length; await paste(URL1); await menu.waitFor(); await p.keyboard.press('Enter'); await menu.waitFor({ state: 'detached' }); await p.keyboard.type('다음 줄'); assert.equal(await ed.locator('p').count(), 2); assert.equal(await ed.locator('a').getAttribute('href'), URL1);
    await p.keyboard.press('Enter'); await paste(URL1); await menu.waitFor(); await p.keyboard.press('Escape'); await menu.waitFor({ state: 'detached' });
    await p.keyboard.press('Enter'); await p.keyboard.type('글 뒤 '); await paste(URL1); await p.waitForTimeout(150); assert.equal(await menu.count(), 0); await p.keyboard.press('Enter'); await paste('https://a.example.com 하고 글'); await p.waitForTimeout(150); assert.equal(await menu.count(), 0); assert.equal(asked.length, n);
  });
  await step('쓰던 메모에는 그 자리에, 한 번에 되돌리기', async () => {
    await fresh(); await title.fill('내 메모'); await ed.click(); await p.keyboard.type('앞글'); await p.keyboard.press('Enter'); await paste(URL1); await menu.waitFor(); assert.deepEqual(await menu.locator('button').allInnerTexts(), ['본문 담기', '새 메모로 담기']);
    await p.waitForTimeout(700); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter'); await ed.locator('h2', { hasText: '광합성' }).waitFor(); assert.equal(await title.inputValue(), '내 메모'); assert.ok((await ed.innerText()).startsWith('앞글'));
    await p.keyboard.press('Control+z'); await ed.locator('h2').first().waitFor({ state: 'detached' }); assert.ok((await ed.innerText()).includes('앞글')); assert.ok((await ed.innerText()).includes(URL1), await ed.innerText());
  });
  await step('새 메모로 담기', async () => {
    const id = await fresh(); await p.keyboard.type('앞글'); await p.keyboard.press('Enter'); await paste(URL1); await menu.getByText('새 메모로 담기').click(); await p.waitForFunction((x) => !location.hash.endsWith(x), id); await ed.locator('table').waitFor(); assert.equal(await title.inputValue(), '광합성'); assert.ok(!(await ed.innerText()).includes('앞글'));
    await p.goto(f.url + '#/n/' + id); await ed.getByText('앞글').waitFor(); assert.equal(await ed.locator('table').count(), 0);
  });
  await step('"/" 메뉴의 창, 한글 옛 인코딩, 네이버 블로그 주소, 실패 안내', async () => {
    await fresh(); await p.keyboard.type('/웹'); await menu.waitFor(); await p.keyboard.press('Enter'); const box = p.locator('dialog'), url = box.getByLabel('웹페이지 주소'), go = async (u) => { await url.fill(u); await url.press('Enter'); };
    await go('그냥 글'); await box.getByText('주소를 확인해 주세요.').waitFor();
    await go('https://robots.example.com/'); await box.getByText('자동으로 읽는 것을 막아').waitFor(); await go('https://empty.example.com/'); await box.getByText('본문을 찾지 못했어요').waitFor();
    await go('blog.naver.com/euc/1'); await box.waitFor({ state: 'detached' }); assert.equal(asked.at(-1), 'https://m.blog.naver.com/euc/1'); assert.ok((await ed.innerText()).includes('가나, 가나'));
  });
  await step('담는 중에 그만두거나 메모를 옮겨도 아무것도 바뀌지 않음', async () => {
    let free; gate = new Promise((r) => { free = r; }); await fresh(); await paste(URL1); await menu.getByText('본문 담기').click(); await menu.getByText('담는 중…').waitFor(); await p.keyboard.press('Escape'); await menu.waitFor({ state: 'detached' });
    await p.keyboard.press('Enter'); await paste(URL1); await menu.getByText('본문 담기').click(); await menu.getByText('담는 중…').waitFor(); await fresh(); free(); gate = null; await p.waitForTimeout(400); assert.equal((await ed.innerText()).trim(), ''); assert.equal(await menu.count(), 0);
  });
  await step('아주 긴 글은 앞부분만 담고 저장됨', async () => {
    await fresh(); await paste('https://long.example.com/a'); await menu.getByText('본문 담기').click(); await p.getByText('길어서 앞부분만 담았어요.').waitFor({ timeout: 30000 }); await p.getByText('저장됨').waitFor({ timeout: 30000 }); assert.ok((await ed.innerText()).length > 100000);
  });
  assert.deepEqual(p.errors, []); console.log('CLIP_OK');
} catch (e) { await p.screenshot({ path: '/tmp/clip.png' }); console.error(e.stack.split("\n").slice(0, 9).join("\n"), p.errors); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
