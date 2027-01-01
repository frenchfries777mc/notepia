// 가져오기 시험. 먼저 sh test/db.sh keep, node build.mjs. 노션의 두 가지 내보내기, 워드, 마크다운을 진짜 화면에서 가져와 메모 속을 확인한다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { start } from './fake.mjs';
import office from '../src/office.cjs';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const f = await start(), b = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } }), tag = Date.now().toString(36).slice(-6), U = await f.addUser('i' + tag, '가져오기');
const step = async (name, fn) => { await fn(); console.log('ok', name); };
const { page: p, net } = await f.open(b, U, { acceptDownloads: true });
const box = p.locator('dialog'), ed = p.locator('.tiptap[contenteditable=true]'), title = p.locator('.title'), side = p.locator('aside .notes');
const file = (name, data) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) }), zip = (list) => office.makeZip(list), fixture = (n) => file(n, readFileSync(new URL('files/' + n, import.meta.url)));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const pick = async (...files) => { await p.goto(f.url + '#/'); await p.locator('aside').getByLabel('가져오기').click(); await box.locator('input[type=file]').setInputFiles(files); };
const doc = () => p.evaluate(() => document.querySelector('.tiptap').editor.getJSON());
const json = async (name) => { if (name) { await side.getByText(name, { exact: true }).first().click(); await p.waitForFunction((n) => document.querySelector('.title')?.value === n && document.querySelector('.tiptap'), name); } return doc(); };
const all = (n, type) => [...(n.type === type ? [n] : []), ...(n.content || []).flatMap((c) => all(c, type))], text = (n) => n.text || (n.content || []).map(text).join(n.type === 'paragraph' ? '' : '|');
const count = async () => (await f.pool.query('select count(*)::int c from notepia_notes where owner_id = $1', [U.id])).rows[0].c;
const id = (c) => c.repeat(32), A = id('a'), B = id('b'), D = id('d'), R1 = id('1'), R2 = id('2');
const enc = encodeURIComponent;
const openRow = async (name) => { const r = p.locator('.tiptap .db tbody tr').filter({ has: p.locator('td[data-f] > div', { hasText: new RegExp('^' + name + '$') }) }).first(); await r.locator('td[data-f]').first().hover(); await r.locator('.db-open').click(); await p.waitForFunction((n) => document.querySelector('.db-page') && document.querySelector('.title')?.value === n, name); }, backTo = async (name) => { await p.locator('.crumb').click(); await p.waitForFunction((n) => !document.querySelector('.db-page') && document.querySelector('.title')?.value === n, name); };

const MD = [
  [`수업 ${A}.md`, `# 수업 노트\n\n**"광합성"**은 중요하고 $E=h\\nu$ 이다. 값은 $5 와 $10 이다.\n둘째 줄\n\n<aside>\n<img src="https://www.notion.so/icons/light-bulb_yellow.svg" width="40px" />\n\n꼭 외우기\n\n</aside>\n\n![사진](${enc('수업')}/${enc('그림 1')}.png)\n\n[자료.pdf](${enc('수업')}/${enc('자료')}.pdf)\n\n[엽록체 자세히](${enc('수업')}/${enc('엽록체')}%20${B}.md)\n\n[할 일 표](${enc('수업')}/${enc('할 일')}%20${D}.csv)\n\n[없는 글](nowhere.md) [웹](https://example.com/) [노션 주소](https://www.notion.so/x-${B}?pvs=4)\n\n- [ ] 숙제\n- [x] 예습\n- 보통 줄\n    - 안쪽\n\n$$\na^2+b^2\n$$\n`],
  [`수업/엽록체 ${B}.md`, `# 엽록체\n\n돌아가기 [수업](../${enc('수업')}%20${A}.md)\n\n<figure data-photo data-path="남의/경로.png"></figure><img src=x onerror="window.bad=1"><script>window.bad=1</script>\n`],
  ['수업/그림 1.png', PNG], ['수업/자료.pdf', 'pdf'],
  [`수업/할 일 ${D}.csv`, '\ufeff이름,상태\n가,끝\n'],
  [`수업/할 일 ${D}_all.csv`, '\ufeff이름,상태,마감,태그,완료,회의\n가,끝,"December 28, 2026","수학, 과학",Yes,"December 28, 2026 3:05 PM → 4:00 PM"\n나,할 일,"December 30, 2026 → January 2, 2027",수학,No,\n다,할 일,,과학,No,\n'],
  [`수업/할 일/가 ${R1}.md`, '# 가\n\n상태: 끝\n마감: December 28, 2026\n완료: Yes\n'],
  [`수업/할 일/나 ${R2}.md`, '# 나\n\n상태: 할 일\n\n줄 안에 쓴 글\n'],
];
const page = (i, name, body, props = '') => `<html><head><meta charset="utf-8"><title>${name}</title><style>.x{}</style></head><body><article id="${i}" class="page sans"><header><div class="page-header-icon"><span class="icon">📘</span></div><h1 class="page-title">${name}</h1><p class="page-description"></p>${props}</header><div class="page-body">${body}</div></article></body></html>`;
const HTML = [
  ['index.html', '<html><head><title>x</title></head><body><ul><li><a href="a.html">차례</a></li></ul></body></html>'],
  [`여행 ${A}.html`, page(A, '여행 계획', `<p id="p1">첫 줄\n둘째 줄 <mark class="highlight-red">빨강</mark> <time>@December 1, 2026</time></p>
<div style="display:contents" dir="auto"><ol type="1" class="numbered-list" start="1"><li>하나</li></ol></div><div style="display:contents" dir="auto"><ol type="1" class="numbered-list" start="2"><li>둘<ul class="bulleted-list"><li>안쪽</li></ul></li></ol></div>
<ul class="to-do-list"><li><div class="checkbox checkbox-on"></div><span class="to-do-children-checked">표 사기</span><div class="indented"></div></li></ul><ul class="to-do-list"><li><div class="checkbox checkbox-off"></div><span class="to-do-children-unchecked">짐 싸기</span></li></ul>
<ul class="toggle"><li><details open=""><summary>접힌 것</summary><p>속 글</p></details></li></ul><details open=""><summary style="font-weight:600;font-size:1.25em;line-height:1.3;margin:0">접는 제목</summary><div class="indented"><p>제목 속 글</p></div></details>
<figure class="block-color-gray_background callout" style="white-space:pre-wrap;display:flex"><div style="font-size:1.5em"><span class="icon">💡</span></div><div style="width:100%">알림 글</div></figure>
<figure class="equation"><style>@import url(x)</style><div class="equation-container"><span class="katex-display"><span class="katex"><span class="katex-mathml"><math><semantics><mrow></mrow><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span></span></span></div></figure>
<p>식 <style>@import url(x)</style><span data-token-index="0" contenteditable="false" class="notion-text-equation-token"><span></span><span><span class="katex"><math><semantics><mi>y</mi><annotation encoding="application/x-tex">y_1</annotation></semantics></math></span></span></span> 끝</p>
<figure class="image" style="width:300px"><a href="${enc('여행')}/${enc('지도')}.png"><img style="width:300px" src="${enc('여행')}/${enc('지도')}.png"></a><figcaption>지도 설명</figcaption></figure>
<div><a class="bookmark source" href="https://example.com/b"><div class="bookmark-info"><div class="bookmark-text"><div class="bookmark-title">책갈피 제목</div><div class="bookmark-description">긴 설명</div></div></div></a></div>
<h4 class="collection-title">일정</h4><table class="collection-content"><thead><tr><th><span class="icon property-icon"><svg class="typesTitle"></svg></span>이름</th><th><span class="icon property-icon"><svg class="typesMultipleSelect"></svg></span>태그</th><th>날짜</th><th>확정</th></tr></thead><tbody>
<tr id="r1"><td class="cell-title"><a href="${enc('여행')}/${enc('일정')}/${enc('첫날')}%20${R1}.html">첫날</a></td><td><span class="selected-value select-value-color-blue">바다</span><span class="selected-value select-value-color-red">산</span></td><td><time>@December 5, 2026</time></td><td><div class="checkbox checkbox-on"></div></td></tr>
<tr id="r2"><td class="cell-title"><a href="${enc('여행')}/${enc('일정')}/${enc('둘째 날')}%20${R2}.html">둘째 날</a></td><td><span class="selected-value select-value-color-blue">바다</span></td><td></td><td><div class="checkbox checkbox-off"></div></td></tr></tbody></table>`)],
  ['여행/지도.png', PNG],
  [`여행/일정/첫날 ${R1}.html`, page(R1, '첫날', '', '<table class="properties"><tbody><tr class="property-row property-row-multi_select"><th>태그</th><td><span class="selected-value">바다</span></td></tr></tbody></table>')],
  [`여행/일정/둘째 날 ${R2}.html`, page(R2, '둘째 날', '<p>줄 안의 글</p>', '<table class="properties"><tbody><tr class="property-row property-row-select"><th>태그</th><td><span class="selected-value">바다</span></td></tr></tbody></table>')],
];

try {
  await step('노션 마크다운: 묶음 속 묶음, 링크, 사진, 데이터베이스', async () => {
    await pick(file(`0f8fad5b-d9cb-469f-a165-70867728950e_Export-1.zip`, zip([['ExportBlock-1-Part-1.zip', zip(MD.slice(0, 4))], ['ExportBlock-1-Part-2.zip', zip(MD.slice(4))], ['__MACOSX/x.md', 'x']])));
    await box.locator('.import-list').waitFor(); assert.deepEqual((await box.locator('.import-list .name').allInnerTexts()).sort(), ['수업 노트', '엽록체'].sort());
    if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-list.png' });
    await box.getByText('메모 2개 가져오기').click(); await p.getByText('메모 2개를 가져왔어요.').waitFor(); assert.equal(await box.count(), 0); assert.equal(await count(), 2);
    assert.equal(await side.locator('.folder .fold .name').innerText(), 'Notion'); assert.equal(await side.locator('.folder .count').innerText(), '2');
    const j = await json('수업 노트'), t = text(j);
    assert.deepEqual(all(j, 'text').filter((x) => (x.marks || []).some((m) => m.type === 'bold')).map((x) => x.text), ['"광합성"']); assert.deepEqual(all(j, 'inlineMath').map((m) => m.attrs.latex), ['E=h\\nu']); assert.ok(t.includes('$5 와 $10')); assert.equal(all(j, 'blockMath')[0].attrs.latex, 'a^2+b^2');
    assert.equal(all(j, 'hardBreak').length, 1); assert.equal(text(all(j, 'blockquote')[0]), '꼭 외우기'); assert.equal(all(j, 'photo').length, 1); assert.equal(all(j, 'attachment')[0].attrs.name, '자료.pdf'); assert.equal(all(j, 'attachment')[0].attrs.bytes, 3);
    assert.equal(all(j, 'taskItem').map((x) => x.attrs.checked).join(), 'false,true'); assert.equal(all(j, 'bulletList').length, 2); assert.ok(t.includes('없는 글')); assert.equal(all(j, 'text').filter((x) => (x.marks || []).some((m) => m.type === 'link')).map((x) => x.text).join(), '웹');
    const links = await p.locator('.tiptap .note-link').allInnerTexts(); assert.deepEqual(links, ['엽록체', '엽록체']);
    const db = all(j, 'database')[0], fields = all(db, 'dbField').map((x) => x.attrs), rows = all(db, 'dbRow').map((r) => fields.map((x) => (r.content.find((c) => c.attrs.f === x.id) || { attrs: { v: '' } }).attrs.v));
    assert.equal(db.attrs.title, '할 일'); assert.deepEqual(fields.map((x) => x.name + ':' + x.type), ['이름:text', '상태:select', '마감:date', '태그:multi', '완료:check', '회의:date', '회의 시각:text']);
    assert.deepEqual(rows, [['가', '끝', '2026-12-28', '수학\n과학', '1', '2026-12-28', '15:05 ~ 16:00'], ['나', '할 일', '2026-12-30/2027-01-02', '수학', '', '', ''], ['다', '할 일', '', '과학', '', '', '']]);
    await p.waitForFunction(() => document.querySelector('.tiptap .photo img')?.naturalWidth === 1);
    await openRow('나'); assert.equal(text(await doc()), '줄 안에 쓴 글'); await backTo('수업 노트'); await openRow('가'); assert.equal(text(await doc()), ''); await backTo('수업 노트'); if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT + '-note.png' });
    await p.locator('.tiptap .note-link').first().click(); await p.waitForFunction(() => document.querySelector('.title')?.value === '엽록체'); const k = await doc(); assert.equal(all(k, 'photo').length, 0); assert.equal(all(k, 'noteLink').length, 1); assert.equal(await p.evaluate(() => window.bad), undefined);
  });
  await step('노션 HTML: 목록 합치기, 토글, 콜아웃, 수식, 표', async () => {
    await pick(file('Export-x.zip', zip(HTML))); await box.waitFor({ state: 'detached', timeout: 15000 }); assert.equal(await count(), 3); await ed.waitFor(); const j = await json('여행 계획'), t = text(j);
    assert.equal(all(j, 'hardBreak').length, 1); assert.ok(t.includes('December 1, 2026') && !t.includes('@') && !t.includes('📘') && !t.includes('긴 설명')); assert.equal(all(j, 'orderedList').length, 1); assert.equal(all(j, 'orderedList')[0].content.length, 2); assert.equal(all(j, 'taskList').length, 1); assert.equal(all(j, 'taskItem').map((x) => x.attrs.checked + text(x)).join(), 'true표 사기,false짐 싸기');
    assert.ok(t.includes('접힌 것') && t.includes('속 글')); assert.equal(text(all(j, 'heading')[0]), '접는 제목'); assert.equal(text(all(j, 'blockquote')[0]), '💡 알림 글'); assert.equal(all(j, 'blockMath')[0].attrs.latex, 'x^2'); assert.equal(all(j, 'inlineMath')[0].attrs.latex, 'y_1'); assert.equal(all(j, 'photo').length, 1); assert.ok(t.includes('지도 설명') && t.includes('책갈피 제목'));
    const db = all(j, 'database')[0]; assert.equal(db.attrs.title, '일정'); assert.deepEqual(all(db, 'dbField').map((x) => x.attrs.name + ':' + x.attrs.type), ['이름:text', '태그:multi', '날짜:date', '확정:check']); assert.deepEqual(all(db, 'dbCell').map((x) => x.attrs.v), ['첫날', '바다\n산', '2026-12-05', '1', '둘째 날', '바다']); assert.equal(all(j, 'noteLink').length, 0);
    await openRow('둘째 날'); assert.equal(text(await doc()), '줄 안의 글'); await backTo('여행 계획');
  });
  await step('노션 데이터베이스의 줄이 페이지로: 사진, 서로 잇기, 이름 겹침, 줄 속의 표, 표에 없는 줄', async () => {
    const n = (c) => id(c), C = (s) => enc(s), made = await count(), D = `레시피 ${n('d')}`, recipe = (c, name, props, body) => [`레시피/${name} ${n(c)}.md`, `# ${name}\n\n${props}\n\n${body}`];
    const list = [[`${D}.csv`, '\ufeff이름,종류,사진\n새우전,전,\n'], [`${D}_all.csv`, `\ufeff이름,종류,사진\n새우전,전,레시피/${C('새우전')}/food.png\n"*김치*찜",찜,\n새우전,튀김,\n,국,\n감자전,전,\n`],
      recipe('1', '새우전', '종류: 전\n사진: food.png', `# 만들기\n\n부친다 [찜도 보기](${C('김치찜')}%20${n('2')}.md)\n\n![a](${C('새우전')}/step.png)\n\n[재료](${C('새우전')}/${C('재료')}%20${n('e')}.csv)\n\n[묶음](../${C('레시피')}%20${n('d')}.csv)\n`), ['레시피/새우전/food.png', PNG], ['레시피/새우전/step.png', PNG],
      [`레시피/새우전/재료 ${n('e')}.csv`, '이름,양\n부추,한 줌\n'], [`레시피/새우전/재료/부추 ${n('6')}.md`, '# 부추\n\n양: 한 줌\n\n씻는다\n'],
      recipe('2', '김치찜', '종류: 찜', '푹 끓인다'), recipe('3', '새우전', '종류: 튀김', '튀긴다'), recipe('4', 'Untitled', '종류: 국', '이름 없는 국'), recipe('5', '감자전', '종류: 전', ''), recipe('7', '지운 것', '종류: 전', '표에 없음')];
    await pick(file('Export-r.zip', zip(list))); await box.locator('.import-list').waitFor(); assert.deepEqual((await box.locator('.import-list .name').allInnerTexts()).sort(), ['레시피', '지운 것']); await box.locator('.primary').click(); await p.getByText('메모 2개를 가져왔어요.').waitFor(); assert.equal(await count(), made + 2);
    await json('레시피'); assert.deepEqual(await p.locator('.tiptap .note-link').allInnerTexts(), ['지운 것']); const rows = p.locator('.tiptap .db tbody tr'), open = async (i) => { await rows.nth(i).locator('td[data-f]').first().hover(); await rows.nth(i).locator('.db-open').click(); await p.locator('.db-page').waitFor(); return doc(); };
    let j = await open(0); assert.equal(all(j, 'photo').length, 2); assert.equal(text(all(j, 'heading')[0]), '만들기'); assert.ok(!text(j).includes('종류')); await p.waitForFunction(() => [...document.querySelectorAll('.tiptap .photo img')].filter((i) => i.naturalWidth === 1).length === 2); assert.deepEqual(await p.locator('.tiptap .note-link').allInnerTexts(), ['*김치*찜', '레시피']);
    await openRow('부추'); assert.equal(text(await doc()), '씻는다'); await p.locator('.crumb').click(); await p.waitForFunction(() => document.querySelector('.title')?.value === '새우전'); await p.locator('.tiptap .note-link').first().click(); await p.waitForFunction(() => document.querySelector('.title')?.value === '*김치*찜'); assert.equal(text(await doc()), '푹 끓인다'); await backTo('레시피');
    for (const [i, t] of [[2, '튀긴다'], [3, '이름 없는 국'], [4, '']]) { assert.equal(text(await open(i)), t); await backTo('레시피'); }
    // HTML: 줄 안의 글이 같은 표를 다시 보여 줘도 서로 물고 사라지지 않는다. 표에 안 보이는 속성은 글에 남는다
    const tb = (rows, dir) => `<h4 class="collection-title">책</h4><table class="collection-content"><thead><tr><th>이름</th></tr></thead><tbody>${rows.map(([c, t]) => `<tr><td class="cell-title"><a href="${dir}${C(t)}%20${n(c)}.html">${t}</a></td></tr>`).join('')}</tbody></table>`, pr = '<table class="properties"><tbody><tr><th>쓴 이</th><td>아무개</td></tr></tbody></table>';
    await pick(file('Export-h.zip', zip([[`책/하나 ${n('1')}.html`, page(n('1'), '하나', '<p>첫째 글</p>' + tb([['2', '둘']], ''), pr)], [`책/둘 ${n('2')}.html`, page(n('2'), '둘', '<p>둘째 글</p>' + tb([['1', '하나']], ''), pr)], [`서재 ${n('a')}.html`, page(n('a'), '서재', tb([['1', '하나'], ['2', '둘']], C('책') + '/'))], [`책.html`, page(n('b'), '빈 글', '')]])));
    await box.locator('.import-list').waitFor(); const names = (await box.locator('.import-list .name').allInnerTexts()).sort(); await box.locator('.primary').click(); await box.waitFor({ state: 'detached' }); assert.deepEqual(names, ['빈 글', '서재']);
    await json('서재'); await openRow('둘'); assert.ok(text(await doc()).includes('둘째 글') && text(await doc()).includes('쓴 이: 아무개')); await backTo('서재');
  });
  await step('워드: 제목, 목록 깊이, 수식, 각주, 합친 칸, 고친 자국, 사진', async () => {
    await pick(fixture('pandoc.docx')); await ed.waitFor(); await p.getByText('각주 내용').waitFor(); assert.equal(await title.inputValue(), '실험 보고서'); let j = await doc();
    assert.equal(all(j, 'blockMath').length, 2); assert.equal(await p.locator('.tiptap .katex-error').count(), 0); assert.ok(all(j, 'blockMath')[0].attrs.latex.startsWith('\\int_{0}^{1} \\frac{x^{2}}{\\sqrt{1+x}}')); assert.equal(all(j, 'orderedList')[1].attrs.start, 3); assert.equal(all(all(j, 'bulletList')[0], 'orderedList').length, 1); assert.equal(all(j, 'taskItem').length, 2); assert.equal(all(j, 'codeBlock').length, 1); assert.equal(all(j, 'photo').length, 1); assert.equal(all(j, 'tableHeader').length, 2); assert.ok(text(j).includes('H₂O, x²'));
    await pick(fixture('merged.docx')); await p.getByText('글상자 글').waitFor(); assert.equal(await title.inputValue(), '주간 회의'); j = await doc(); const t = text(j);
    assert.ok(t.includes('앞  두 칸') && t.includes('넣은 글') && !t.includes('지운 글')); assert.equal(all(j, 'photo').length, 2); assert.equal(all(j, 'tableHeader')[0].attrs.colspan, 2); assert.ok(all(j, 'tableCell').some((c) => c.attrs.rowspan === 2)); assert.equal(all(all(j, 'bulletList')[0], 'bulletList').length, 2); assert.ok(all(j, 'text').some((x) => x.text === '필드 링크' && x.marks[0].attrs.href === 'https://example.com/f'));
  });
  await step('노트피아에서 내보낸 워드와 마크다운을 되가져오기', async () => {
    const src = '# 왕복\n\n글 **굵게**\n\n- [x] 끝\n- [ ] 아직\n\n1. 하나\n2. 둘\n\n> 인용\n\n```js\na = 1;\nb = 2;\n```\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |\n\n---\n\n$$\n\\frac{a}{b}\n$$\n\n```graph\ny = x^2\n```\n';
    await pick(file('a.md', src)); await p.waitForFunction(() => document.querySelector('.title')?.value === '왕복' && document.querySelector('.tiptap table')); const was = await doc(); assert.equal(all(was, 'blockMath')[1].attrs.graph, 'y = x^2');
    for (const kind of ['Word', 'Markdown']) {
      await p.locator('.top').getByLabel('내보내기').click(); const [d] = await Promise.all([p.waitForEvent('download'), box.getByText(kind, { exact: true }).click()]); await box.waitFor({ state: 'detached' });
      await pick(file(d.suggestedFilename(), readFileSync(await d.path()))); if (/zip$/.test(d.suggestedFilename())) assert.ok(kind === 'Markdown'); await p.waitForFunction(() => document.querySelector('.title')?.value === '왕복' && document.querySelector('.tiptap table')); const j = await doc();
      for (const type of ['taskItem', 'orderedList', 'blockquote', 'codeBlock', 'tableHeader', 'tableCell', 'horizontalRule']) assert.equal(all(j, type).length, all(was, type).length, kind + ' ' + type);
      assert.equal(text(all(j, 'codeBlock')[0]), 'a = 1;\nb = 2;'); assert.ok(all(j, 'blockMath').some((m) => m.attrs.latex.replace(/[{}\s]/g, '') === '\\fracab')); await side.getByText('왕복', { exact: true }).nth(1).click(); await ed.waitFor();
    }
  });
  await step('CSV, 옵시디언 링크, euc-kr, 함께 고른 사진', async () => {
    await pick(file('성적.csv', '이름,점수\n가,10\n나,20\n')); await p.locator('.tiptap .db').first().waitFor(); assert.equal(await title.inputValue(), '성적'); assert.deepEqual(all(await doc(), 'dbField').map((x) => x.attrs.type), ['text', 'number']);
    await pick(file('노트.md', '---\ntags: x\n---\n[[다른 글|보기]] ![[a.png]] ==강조==\n'), file('다른 글.md', '그냥 글'), file('a.png', PNG), file('영상.mp4', 'x')); await box.locator('.import-list').waitFor(); assert.ok((await box.innerText()).includes('가져올 수 없는 파일: 영상.mp4')); await box.locator('.primary').click(); await p.getByText('메모 2개를 가져왔어요.').waitFor();
    const j = await json('노트'); assert.equal(all(j, 'photo').length, 1); assert.equal(all(j, 'noteLink').length, 1); assert.ok(text(j).includes('강조') && !text(j).includes('=='));
    await pick(file('옛글.txt', Buffer.from([0xb0, 0xa1, 0xb3, 0xaa, 10, 10, 0xb0, 0xa1]))); await p.waitForFunction(() => document.querySelector('.title')?.value === '옛글' && document.querySelector('.tiptap').textContent === '가나가');
  });
  await step('긴 글은 나눠 올리고 온전히 남음', async () => {
    const lines = Array.from({ length: 9000 }, (_, i) => `${i}번째 문단입니다. **굵은 글** 과 보통 글이 이어집니다. 글을 길게 늘여 한 번에 올릴 수 있는 크기를 넘깁니다.`);
    await pick(file('긴 글.md', lines.join('\n\n'))); await p.waitForFunction(() => document.querySelector('.title')?.value === '긴 글' && document.querySelector('.tiptap')?.childElementCount >= 9000, null, { timeout: 60000 }); const j = await doc(); assert.ok(text(j.content[0]).startsWith('0번째')); assert.ok(text(j.content[8999]).startsWith('8999번째'));
  });
  await step('깨진 파일, 빈 묶음, 일부 실패, 그만두기', async () => {
    const n = await count(); await pick(file('a.zip', 'PK 아님')); await box.getByText('압축 파일이 깨졌거나').waitFor(); await box.locator('input[type=file]').setInputFiles([file('b.zip', zip([['a.mp4', 'x']]))]); await box.getByText('가져올 수 있는 글이 없어요.').waitFor();
    await box.locator('input[type=file]').setInputFiles([file('깨짐.docx', 'x'), file('멀쩡.md', '글')]); await box.locator('.import-list').waitFor(); await box.locator('.primary').click(); await box.getByText('메모 1개를 가져왔어요.').waitFor(); assert.ok((await box.locator('.import-bad').innerText()).startsWith('깨짐: ')); assert.equal(await count(), n + 1); await box.locator('.primary').click();
    await pick(file('많음.zip', zip(Array.from({ length: 60 }, (_, i) => [i + '.md', '글 ' + i])))); await box.locator('.primary').click(); await box.getByText(/가져오는 중… \d+\/60/).waitFor(); await p.mouse.click(5, 5); assert.equal(await box.count(), 1); await box.getByText('취소').click(); await box.waitFor({ state: 'detached', timeout: 30000 }); assert.equal(await count(), n + 1);
    await pick(file('넘침.zip', zip(Array.from({ length: 501 }, (_, i) => [i + '.md', '글'])))); await box.getByText('까지 더 가져올 수 있어요').waitFor(); assert.ok(await box.locator('.primary').isDisabled()); await box.locator('.import-list input').first().click(); await box.getByLabel('닫기').click();
    net.down = true; await pick(file('끊김.md', '글')); await box.getByText('서버에 연결하지 못했어요').waitFor(); net.down = false; assert.equal(await count(), n + 1); await box.getByLabel('닫기').click();
  });
  await step('왼쪽 목록에 끌어다 놓기', async () => {
    await p.goto(f.url + '#/'); await p.evaluate(() => { const d = new DataTransfer(); d.items.add(new File(['# 끌어온 글\n\n본문'], 'd.md')); const t = document.querySelector('aside .notes'); for (const type of ['dragover', 'drop']) t.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: d })); });
    await p.waitForFunction(() => document.querySelector('.title')?.value === '끌어온 글');
  });
  assert.deepEqual(p.errors, []); console.log('IMPORT_OK');
} catch (e) { await p.screenshot({ path: '/tmp/import.png' }); console.error(e.stack.split('\n').slice(0, 14).join('\n'), p.errors); process.exitCode = 1; } finally { await b.close(); await f.stop(); }
