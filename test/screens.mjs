// 언어별 화면 시험: 언어마다 주요 화면을 열어 한글이 남았는지, 휴대폰 폭에서 옆으로 넘치지 않는지 본다. 먼저 sh test/db.sh keep, node build.mjs.
// 인자: [화면을 남길 폴더] [언어,언어]. 한국어 화면은 다른 시험들이 본다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { start } from './fake.mjs';
import { LANGS, localeOf } from '../src/i18n.js';
const { chromium } = createRequire(process.env.PW_FROM || import.meta.url)('playwright');
const [out, only] = process.argv.slice(2), codes = only ? only.split(',') : LANGS.map(([code]) => code).filter((code) => code !== 'ko');
const f = await start(), b = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] }), tag = Date.now().toString(36).slice(-6);
// 보이는 글과 이름표(title, aria-label, placeholder, alt)에 남은 한글. 언어 고르기의 '한국어' 와 다른 사람이 만든 앱 목록은 뺀다
const korean = () => {
  const K = /[가-힣]/, hit = new Set();
  for (const e of document.querySelectorAll('body, body *')) {
    if (e.closest('script, style, [lang=ko], .cx-list li') || (e !== document.body && !e.checkVisibility())) continue;
    for (const n of e.childNodes) if (n.nodeType === 3 && K.test(n.data)) hit.add(n.data.trim());
    for (const a of ['title', 'aria-label', 'placeholder', 'alt', 'data-placeholder', 'data-label']) if (K.test(e.getAttribute(a) || '')) hit.add(a + '=' + e.getAttribute(a));
    for (const s of ['::before', '::after']) { const c = getComputedStyle(e, s).content; if (K.test(c)) hit.add(s + c); }
    if (e.value && K.test(e.value)) hit.add('value=' + e.value);
  }
  if (K.test(document.title)) hit.add('title ' + document.title);
  return [...hit];
};
// 화면 밖으로 넘친 단추와 글자가 잘린 단추
const cut = () => {
  const w = document.documentElement.clientWidth, bad = [];
  if (document.documentElement.scrollWidth > w + 1) bad.push('옆으로 넘침 ' + document.documentElement.scrollWidth);
  for (const e of document.querySelectorAll('button, label.lang, dialog')) {
    if (!e.checkVisibility() || e.closest('.tiptap, .bar, [inert]')) continue;
    const r = e.getBoundingClientRect(); if (!r.width) continue;
    let p = e.parentElement, rolls = false; for (; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) rolls = true;
    const side = e.closest('aside'), s = side && side.getBoundingClientRect(); if (s && (r.right > s.right + 1 || r.left < s.left - 1)) bad.push('목록 밖으로 나감 ' + (e.innerText || e.className));
    if (!rolls && r.right > 0 && r.left < w && (r.right > w + 1 || r.left < -1)) bad.push('밖으로 나감 ' + (e.innerText || e.getAttribute('aria-label') || e.className));
  }
  return bad;
};

async function walk(code) {
  const words = JSON.parse(readFileSync(new URL('../src/lang/' + code + '.json', import.meta.url), 'utf8')), t = (k, ...a) => words[k].replace(/\{(\d)[^}]*\}/g, (_, i) => a[i]);
  const errors = [], look = async (pg, name) => {
    const left = await pg.evaluate(korean); if (left.length) errors.push(`${code} ${name} 한글: ${left.slice(0, 5).join(' / ')}`);
    for (const x of await pg.evaluate(cut)) errors.push(`${code} ${name} ${x}`);
    if (out) await pg.screenshot({ path: `${out}/${code}-${name}.png` });
  };
  const U = await f.addUser('s' + code + tag, 'Alex'), V = await f.addUser('v' + code + tag, 'Robin'), locale = localeOf(code).replace(/-u-.*/, '');
  const guest = await f.open(b, null, { locale }), u = await f.open(b, U, { locale, ai: () => 'Hello.' }), p = u.page, btn = (k, ...a) => p.getByRole('button', { name: t(k, ...a), exact: true });
  await guest.page.goto(f.url); await guest.page.locator('.lang select').first().waitFor(); assert.equal(await guest.page.evaluate(() => document.documentElement.lang), code); await look(guest.page, 'login'); await guest.ctx.close();
  await p.goto(f.url); await btn('새 메모').first().waitFor(); assert.equal(await p.evaluate(() => document.documentElement.dir), code === 'ar' ? 'rtl' : 'ltr'); await look(p, 'start');
  await btn('새 메모').first().click(); await p.locator('.title').fill('Trip'); await p.locator('.tiptap').click();
  await p.keyboard.type('/'); await p.locator('.slash button').first().waitFor(); await look(p, 'slash');
  await p.keyboard.type('database'); await p.keyboard.press('Enter'); await p.locator('.tiptap .db').first().waitFor(); await look(p, 'database');
  const pop = p.locator('.db button[aria-label="' + t('보기 설정') + '"]'); if (await pop.count()) { await pop.first().click(); await look(p, 'database-menu'); await p.keyboard.press('Escape'); }
  await p.locator('.status', { hasText: t('저장됨') }).waitFor();
  await btn('공유').first().click(); await p.getByLabel(t('초대할 사람')).fill(V.name); await btn('초대').click(); await p.getByText('Robin').first().waitFor(); await look(p, 'share'); await p.keyboard.press('Escape');
  await p.locator('.tiptap > p').last().click(); await p.waitForTimeout(100); await p.keyboard.type('Seven days'); await p.keyboard.press('Shift+Home'); await p.locator('.bubble').getByRole('button', { name: t('댓글') }).click(); await p.locator('.cm-pop textarea').fill('Why seven?'); await p.keyboard.press('Enter');
  await p.locator('.cm-pop article').waitFor(); await p.locator('.cm-pop textarea').fill('Because.'); await p.keyboard.press('Enter'); await p.locator('.cm-pop article').nth(1).waitFor(); await look(p, 'comment');
  await p.locator('.cm-done').click(); await p.locator('.cm-btn').click(); await p.locator('.cm-list button').nth(1).waitFor(); await look(p, 'comments'); await p.keyboard.press('Escape');
  await p.getByRole('button', { name: t('메모 잠금'), exact: true }).first().click(); await p.locator('dialog[open]').waitFor(); await look(p, 'lock'); await p.keyboard.press('Escape');
  await p.getByRole('button', { name: t('내보내기'), exact: true }).first().click(); await p.locator('dialog[open]').waitFor(); await look(p, 'export'); await p.keyboard.press('Escape');
  await p.evaluate(() => { location.hash = '#/apps'; }); await p.locator('.cx-tabs').waitFor(); await look(p, 'connectors');
  await p.evaluate(() => { location.hash = '#/apps/mine'; }); await p.waitForTimeout(300); await look(p, 'my-apps');
  await p.evaluate(() => { location.hash = '#/trash'; }); await p.waitForTimeout(400); await look(p, 'trash');
  await p.evaluate(() => { location.hash = '#/map'; }); await p.locator('.map-note.mid').waitFor(); await p.waitForTimeout(400); await look(p, 'map');
  await p.setViewportSize({ width: 375, height: 740 }); await p.goto(f.url); await p.waitForTimeout(400); await look(p, 'phone-list');
  await p.locator('.note').first().click(); await p.locator('.title').waitFor(); await p.waitForTimeout(400); await look(p, 'phone-note');
  await p.locator('main input[type=file]').setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: readFileSync(new URL('files/plain.pdf', import.meta.url)) }); await p.locator('.attachment button').first().click(); await p.locator('.pdf-page canvas').first().waitFor(); await p.locator('.pdf-tools button').first().click(); await p.waitForTimeout(200); await look(p, 'pdf'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.locator('.status', { hasText: t('저장됨') }).waitFor({ state: 'attached' });
  for (const page of ['mcp', 'privacy', 'developers']) {
    await p.goto(f.url + page + '.html'); assert.equal(await p.locator('article:visible').count(), 1); assert.equal(await p.locator('article:visible').getAttribute('lang'), code); await look(p, 'page-' + page);
    await p.locator('nav a[lang=ko]').click(); await p.locator('article[lang=ko]').waitFor({ state: 'visible' }); assert.match(await p.title(), /[가-힣]/);   // 주소로 고르기
  }
  await u.ctx.close(); return errors;
}
const queue = [...codes], errors = [];
await Promise.all([1, 2, 3].map(async () => { for (let code; (code = queue.shift());) { const e = await walk(code).catch((x) => [code + ' ' + (x.stack || x).toString().slice(0, 700)]); errors.push(...e); console.log(e.length ? 'X' : 'ok', code); } }));
await b.close(); f.stop && await f.stop();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
process.exit(0);
