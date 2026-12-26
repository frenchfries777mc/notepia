// 내보내기 시험. 먼저 sh test/db.sh keep, node build.mjs. 진짜 화면에서 다섯 형식을 내려받아 속을 확인한다. OUT=폴더 를 주면 파일을 남긴다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { start } from './fake.mjs';
import office from '../src/office.cjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const f = await start(), b = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }), A = await f.addUser('x' + Date.now().toString(36).slice(-6), '주인');
const { page: p } = await f.open(b, A, { acceptDownloads: true });
p.on('console', (m) => { if (m.type() === 'warning') console.log('경고', m.text()); });
const wait = async (fn, what) => { for (let i = 0; i < 100; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('기다렸지만 안 됨: ' + what); };
const m = (x) => `<span data-type="inline-math" data-latex="${x}"></span>`, M = (x) => `<div data-type="block-math" data-latex="${x}"></div>`;
const HTML = `<h1>1장 한글과 서식</h1><p>가나다 <strong>굵게</strong> <em>기울임</em> <u>밑줄</u> <s>취소</s> <code>let 값 = 1</code> <a href="https://example.com/길?q=(1)">링크</a> 이모지 👨‍👩‍👧 한자 漢字 뷁</p>
<p>${'아주 긴 문단이 줄을 넘어가도 낱말이 잘리지 않아야 해요. '.repeat(6)}</p><p>${'한글'.normalize('NFD')} 풀어쓴 글 <a href="#/n/00000000-0000-4000-8000-000000000000">이어진 메모</a></p>
<ul><li><p>첫째</p><ul><li><p>안쪽</p></li></ul></li><li><p>둘째</p></li></ul><ol start="3"><li><p>셋</p></li><li><p>넷</p></li></ol>
<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>끝낸 일</p></li><li data-type="taskItem" data-checked="false"><p>남은 일</p></li></ul>
<blockquote><p>인용한 글</p></blockquote><pre><code>if (a &lt; b) {\n  return "값";\n}</code></pre><hr>
<h2>표</h2><table><tr><th>이름</th><th>금액</th><th>비고</th></tr><tr><td rowspan="2">사과</td><td>3,000원</td><td>${m('x^2')}</td></tr><tr><td colspan="2">합친 칸</td></tr></table>
<h2>수식</h2><p>문장 속 ${m('E=mc^2')} 과 ${m('\\frac{a}{b}')} 그리고 ${m('\\text{속도}=\\vec{v}')}</p>
${M('\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}')}${M('\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}')}${M('\\begin{pmatrix} a &amp; b \\\\ c &amp; d \\end{pmatrix}\\begin{cases} x, &amp; x \\ge 0 \\\\ -x, &amp; x &lt; 0 \\end{cases}')}${M('\\sqrt[3]{\\frac{1+\\sqrt{x}}{\\left(\\dfrac{a}{b}\\right)}}\\quad \\overbrace{a+b}^{2}\\ \\cancel{x}\\ \\overline{AB}\\ \\lim_{x\\to 0}\\ \\boxed{y}\\ \\hat{x}\\ \\mathbb{R}')}${M('a_1+a_2+a_3+a_4+a_5+a_6+a_7+a_8+a_9+a_{10}+a_{11}+a_{12}+a_{13}+a_{14}+a_{15}+a_{16}+a_{17}+a_{18}+a_{19}+a_{20}+a_{21}+a_{22}=\\text{긴 수식}')}${M('\\frac{')}
<h2>긴 글</h2>${Array.from({ length: 45 }, (_, i) => `<p>${i + 1}번째 줄이에요.</p>`).join('')}<p>마지막 줄</p>`;
const get = async (label) => {
  await p.getByRole('button', { name: '내보내기', exact: true }).click(); const [d] = await Promise.all([p.waitForEvent('download', { timeout: 12000 }), p.locator('dialog').getByRole('button', { name: label, exact: true }).click()]);
  const data = readFileSync(await d.path()), name = d.suggestedFilename(); await p.locator('dialog').waitFor({ state: 'detached' }); if (process.env.OUT) writeFileSync(process.env.OUT + '/' + name, data); return { name, data };
};
const has = (text, list, where) => { for (const t of list) assert.ok(text.includes(t), where + ' 에 없음: ' + t + '\n' + text.slice(0, 3000)); };
try {
  await p.goto(f.url); await p.getByRole('button', { name: '새 메모' }).first().click(); await p.locator('.title').fill('내보내기 시험: 1/2'); await p.locator('.tiptap').click();
  await p.locator('input[type=file]').setInputFiles([{ name: '풍경[1].jpg', mimeType: 'image/jpeg', buffer: readFileSync(new URL('files/turned.jpg', import.meta.url)) }, { name: '자료.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') }]);
  await wait(async () => (await p.locator('.photo img, .attachment').count()) === 2, '파일'); await p.locator('.tiptap').press('Control+End');
  await p.evaluate((t) => { const d = new DataTransfer(); d.setData('text/html', t); document.querySelector('.tiptap').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, HTML);
  await wait(async () => (await p.locator('.tiptap').innerText()).includes('마지막 줄') && (await p.locator('.status').innerText()) === '저장됨', '붙여 넣기');

  const txt = await get('텍스트'), t = txt.data.toString('utf8'); assert.equal(txt.name, '내보내기 시험 1 2.txt'); assert.ok(t.startsWith('\ufeff내보내기 시험: 1/2'));
  has(t, ['[사진: 풍경[1].jpg]', '[파일: 자료.pdf]', '- 첫째\n  - 안쪽\n- 둘째', '3. 셋', '[x] 끝낸 일', '[ ] 남은 일', '> 인용한 글', '이름\t금액\t비고', 'E=mc^2', '한글 풀어쓴 글', '  return "값";'], 'txt'); console.log('ok 텍스트');

  const md = await get('Markdown'); assert.equal(md.name, '내보내기 시험 1 2.zip'); const zip = office.openZip(md.data), mt = await zip.text('내보내기 시험 1 2.md');
  has(mt, ['# 내보내기 시험: 1/2', '![풍경\\[1\\].jpg](images/1.jpg)', '**굵게**', '| 이름', '$E=mc^2$', '- [x] 끝낸 일', '```'], 'md'); assert.ok(!/NOTEPIA|&nbsp;/.test(mt)); assert.deepEqual(zip.names().sort(), ['images/1.jpg', '내보내기 시험 1 2.md'].sort()); console.log('ok 마크다운');

  const html = await get('HTML'), ht = html.data.toString('utf8'), v = await b.newPage(); const out = []; v.on('request', (r) => { if (!/^(data|about):/.test(r.url())) out.push(r.url()); }); await v.setContent(ht); await v.evaluate(() => document.fonts.ready);
  assert.deepEqual(out, []); assert.equal(await v.evaluate(() => { const i = document.querySelector('img'); return i.naturalWidth + 'x' + i.naturalHeight; }), '800x1200'); assert.ok(await v.evaluate(() => document.fonts.check('20px KaTeX_Main') && document.querySelectorAll('.katex').length > 8)); if (process.env.OUT) await v.screenshot({ path: process.env.OUT + '/html.png', fullPage: true }); await v.close(); console.log('ok HTML');

  const word = await get('Word'), dz = office.openZip(word.data), dx = await dz.text('word/document.xml');
  assert.equal(await p.evaluate((x) => new DOMParser().parseFromString(x, 'text/xml').querySelector('parsererror')?.textContent || '', dx), '');
  has(dx, ['굵게', '<m:oMathPara>', '<m:nary>', '<m:f>', '<m:rad>', 'm:val="{"', '<m:scr m:val="double-struck"/>', '<w:vMerge w:val="restart"/>', '<w:gridSpan w:val="2"/>', '<w:numPr>', '<wp:inline', '☑', '한글 풀어쓴 글'], 'docx'); assert.equal(dx.split('<m:sSup>').length - 1, 4); assert.equal(dx.split('<m:f>').length - 1, 5); console.log('ok 워드');

  const pdf = await get('PDF'); assert.equal(pdf.name, '내보내기 시험 1 2.pdf'); const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf.data) }).promise; let pt = '', links = [];
  for (let i = 1; i <= doc.numPages; i++) { const g = await doc.getPage(i); pt += (await g.getTextContent()).items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join('') + '\n'; links.push(...(await g.getAnnotations()).map((a) => a.url)); }
  has(pt, ['내보내기 시험: 1/2', '굵게', '한글 풀어쓴 글', '1. 셋'.slice(3), '45번째 줄이에요.', '마지막 줄', '3,000원', 'return "값";', '속도'], 'pdf'); assert.ok(doc.numPages >= 3 && doc.numPages <= 6, doc.numPages + '쪽'); assert.ok(links.some((u) => u.startsWith('https://example.com/')) && pdf.data.length < 1500000, pdf.data.length); console.log('ok PDF', doc.numPages + '쪽', pdf.data.length);
  assert.equal(await p.locator('.np-paper').count(), 0);

  await p.evaluate(() => { Object.defineProperty(navigator, 'standalone', { value: true }); navigator.canShare = () => true; navigator.share = async (x) => { window.shared = x.files[0].name; }; });   // 홈 화면에 추가한 아이패드
  await p.getByRole('button', { name: '내보내기', exact: true }).click(); await p.locator('dialog').getByRole('button', { name: 'PDF' }).click(); await p.locator('dialog').getByRole('button', { name: '저장' }).click(); await p.locator('dialog').waitFor({ state: 'detached' }); assert.equal(await p.evaluate(() => window.shared), '내보내기 시험 1 2.pdf'); console.log('ok 공유 창으로 저장');
  assert.deepEqual(p.errors, []); console.log('EXPORT_OK');
} catch (e) { await p.screenshot({ path: '/tmp/export.png' }); console.error(e.message, p.errors); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
