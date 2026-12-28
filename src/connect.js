// 커넥터: 다른 앱이 내 메모를 읽고 고치게 연결하는 곳. 모든 앱, 연결된 앱, 내가 만든 앱, 인증 신청과 허용 화면(#/connect?…).
// 누가 무엇을 볼 수 있는지는 DB(notepia_app 함수)가 정한다. 토큰을 주고받는 일은 화면이 하지 않는다(server/).
import { h, icon, toast, dialog, confirmBox } from './dom.js';
import { tr, trNodes, dayMonth } from './i18n.js';
import { langPick } from './langpick.js';
import { webBase, inApp } from './shell.js';

const API = 'https://taloric-knowledge.frenchfries777mc.workers.dev/notepia', FLAG = 'notepia.apps';
const TABS = [['all', tr('모든 앱')], ['linked', tr('연결된 앱')], ['mine', tr('내가 만든 앱')], ['asks', tr('인증 신청')]];
const day = (iso) => dayMonth(new Date(iso));
const isAI = (a) => a.id.startsWith('ntm_');   // MCP 로 스스로 등록한 AI 앱. 만든 사람이 없고 이름은 앱이 적은 것이다
const can = (write, all) => (write ? (all ? tr('읽기, 수정, 삭제') : tr('읽기, 수정')) : tr('읽기'));
const hostOf = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname) ? tr('이 기기에 켜진 앱 ({0})', x.host) : x.host) : tr('이 기기의 앱 ({0})', x.protocol); } catch (e) { return u; } };
export const eul = (w) => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 ? (c % 28 ? '을' : '를') : '을(를)'; };
const tick = (on) => on && h('span', { class: 'cx-ok', role: 'img', 'aria-label': tr('인증된 앱'), title: tr('인증된 앱') }, icon('check'));
const mark = (name) => h('span', { class: 'cx-mark', 'aria-hidden': 'true' }, [...name][0] || '?');
const field = (label, ...kids) => h('div', { class: 'cx-field' }, h('span', { class: 'dim' }, label), h('div', {}, ...kids));
const copy = (text) => h('button', { type: 'button', class: 'ghost', 'aria-label': tr('복사'), title: tr('복사'), onclick: () => navigator.clipboard.writeText(text).then(() => toast(tr('복사했어요.')), () => toast(tr('복사하지 못했어요.'))) }, icon('copy'));
const code = (text, cls) => h('div', { class: 'cx-code' }, h('code', { class: cls || '' }, text), copy(text));
const labeled = (label, el) => h('label', { class: 'cx-in' }, h('span', { class: 'dim' }, label), el);
const area = (value, rows, max, attrs) => { const t = h('textarea', { rows: String(rows), maxlength: String(max), ...attrs }); t.value = value || ''; return t; };
const top = (back, title, ...right) => h('header', { class: 'top cx-top' }, back, h('h1', {}, title), ...right);
const go = (hash) => { location.hash = hash; };
const backTo = (hash) => h('a', { class: 'cx-back', href: hash, 'aria-label': tr('뒤로') }, icon('back'));

export class Connector {
  // o: { main, root, rpc, say, state, when, menuBtn, loginForm }
  constructor(o) {
    Object.assign(this, o); this.secrets = new Map();   // 방금 받은 시크릿. 이 화면을 나가면 잊는다
    this.count = h('span', { class: 'cx-count' });
    this.row = h('a', { class: 'cx-row', href: '#/apps', hidden: true, onclick: () => this.root.classList.remove('open') }, icon('plug'), h('span', {}, tr('커넥터')), this.count);
  }
  // 로그인하거나 나갔을 때. 서버에 기능이 아직 없으면 단추를 숨긴다
  async session() {
    const user = this.state.user; this.secrets.clear(); this.count.textContent = '';
    this.row.hidden = !(user && localStorage.getItem(FLAG)); if (!user) return;
    try { const n = await this.rpc('app_waiting'); if (this.state.user !== user) return; this.row.hidden = false; localStorage.setItem(FLAG, '1'); this.count.textContent = n || ''; } catch (e) { if (e.code === 'setup') { this.row.hidden = true; localStorage.removeItem(FLAG); } }
  }
  match(hash) {
    const m = /^#\/(apps|connect)(?:\/([\w-]+))?(?:\/(prove|review))?(?:\?(.*))?$/.exec(hash || '');
    return m && { page: m[1], id: m[2] || '', sub: m[3] || '', query: m[4] || '' };
  }
  mark(at) { const on = !!at && at.page === 'apps'; this.row.classList.toggle('on', on); if (on) this.row.setAttribute('aria-current', 'page'); else this.row.removeAttribute('aria-current'); this.root.classList.toggle('solo', !!at && at.page === 'connect'); if (!on) this.secrets.clear(); }
  async show(at, alive) {
    this.alive = alive; const put = (...kids) => { if (alive()) this.main.replaceChildren(...kids); };
    document.title = tr('커넥터') + ' - Notepia'; for (const k of this.secrets.keys()) if (k !== at.id) this.secrets.delete(k);
    if (!this.state.user) return put(h('div', { class: 'blank' }, h('h1', {}, 'Notepia'), this.loginForm()));
    const tab = !at.id ? 'all' : TABS.some(([t]) => t === at.id) ? at.id : null;
    if (!tab || at.page === 'connect') put(h('div', { class: 'blank' }, h('p', { class: 'dim' }, tr('여는 중…'))));
    try {
      if (at.page === 'connect') return await this.consent(new URLSearchParams(at.query), put);
      if (tab) return await this.list(tab, put, alive);
      const app = await this.rpc('app', { p_app: at.id }); if (!alive()) return;
      if (at.sub === 'prove' && app.mine) return this.prove(app, put);
      if (app.judge && (at.sub === 'review' || !app.mine) && (app.proof === 'asked' || app.verified)) return this.review(app, put);
      if (app.mine) return this.edit(app, put);
      go('#/apps');
    } catch (e) { put(top(at.page === 'apps' ? backTo('#/apps') : null, tr('커넥터')), h('div', { class: 'blank' }, h('p', {}, e.message), h('button', { type: 'button', onclick: () => this.show(at, alive) }, tr('다시 열기')))); if (!e.code) console.error(e); }
  }

  // ---------- 앱 목록 ----------
  async list(tab, put, alive) {
    const tabs = h('nav', { class: 'cx-tabs', 'aria-label': tr('커넥터') }), ul = h('ul', { class: 'cx-list' }), more = h('button', { type: 'button', hidden: true, onclick: () => load(true) }, tr('더 보기')), none = h('p', { class: 'dim', role: 'status' });
    const find = h('input', { type: 'search', placeholder: tr('앱 찾기'), 'aria-label': tr('앱 찾기'), hidden: tab !== 'all', oninput: () => { clearTimeout(wait); wait = setTimeout(() => load(), 250); } });
    let wait, turn = 0, rows = [], counts = null;
    const drawTabs = () => tabs.replaceChildren(...TABS.filter(([t]) => t !== 'asks' || (counts && counts.judge) || tab === 'asks').map(([t, name]) => h('a', { href: t === 'all' ? '#/apps' : '#/apps/' + t, 'aria-current': t === tab ? 'page' : null }, name + (counts && counts[t] ? ' ' + counts[t] : ''))));
    const load = async (add) => {
      const mine = ++turn, r = await this.rpc('apps', { p_tab: tab, p_q: find.value.trim(), p_skip: add ? rows.length : 0 }).catch((e) => { if (alive()) { this.say(e); none.textContent = e.message; } });
      if (!r || mine !== turn || !alive()) return;
      rows = add ? rows.concat(r.items) : r.items; counts = r; if (r.judge) this.count.textContent = r.asks || '';
      drawTabs(); ul.replaceChildren(...rows.map((a) => this.item(a, tab, r.judge, load))); more.hidden = !r.more; none.textContent = rows.length ? '' : tr('앱 없음');
    };
    drawTabs();
    put(top(this.menuBtn(), tr('커넥터'), h('button', { type: 'button', class: 'primary', onclick: () => this.create() }, tr('앱 만들기'))),
      h('div', { class: 'scroll' }, h('div', { class: 'cx-page' }, tabs, (tab === 'all' || tab === 'linked') && h('div', { class: 'cx-fields' }, field(tr('MCP 주소'), code('https://notepia.frenchfries777.com/mcp'), h('span', { class: 'cx-note' }, tr('Claude, ChatGPT 같은 AI 앱의 커넥터 추가에 넣어요')))), find, ul, none, h('div', { class: 'row' }, more), tab === 'mine' && h('a', { href: 'developers.html', target: '_blank', rel: 'noopener' }, tr('개발 설명서')))));
    await load();
  }
  item(a, tab, judge, reload) {
    const linked = a.linked, open = tab === 'asks' ? '#/apps/' + a.id + '/review' : tab === 'mine' || (judge && a.verified && tab === 'all') ? '#/apps/' + a.id : null;
    const third = tab === 'linked' ? can(linked.write, isAI(a)) + (linked.used_at ? ' · ' + tr('{0} 사용', this.when(linked.used_at)) : '') : tab === 'asks' ? '' : a.about;
    const body = [mark(a.name), h('span', { class: 'cx-text' }, h('span', { class: 'cx-name' }, h('span', {}, a.name), tick(a.verified)), h('span', { class: 'cx-maker dim' }, isAI(a) ? tr('AI 앱 (MCP)') : a.maker), third && h('span', { class: tab === 'linked' ? 'cx-maker dim' : 'cx-about' }, third))];
    const right = tab === 'asks' ? h('span', { class: 'dim cx-maker' }, this.when(a.asked_at)) : tab === 'mine' ? { asked: tr('인증 신청함'), returned: tr('인증 돌아옴') }[a.proof] && h('span', { class: 'dim cx-maker' }, { asked: tr('인증 신청함'), returned: tr('인증 돌아옴') }[a.proof])
      : tab === 'linked' ? h('button', { type: 'button', class: 'ghost', 'aria-label': tr('{0} 연결 끊기', a.name), onclick: async () => { if (!(await confirmBox(tr('연결 끊기'), tr('{0} 앱은 내 메모를 더 볼 수 없어요.', a.name), tr('연결 끊기')))) return; try { await this.rpc('app_unlink', { p_app: a.id }); reload(); } catch (e) { this.say(e); } } }, tr('연결 끊기'))
      : linked ? h('span', { class: 'dim cx-maker' }, tr('연결됨')) : h('button', { type: 'button', 'aria-label': tr('{0} 연결', a.name), onclick: () => window.open(a.home, '_blank', 'noopener') }, tr('연결'));
    return h('li', {}, open ? h('a', { class: 'cx-open', href: open }, ...body) : h('div', { class: 'cx-open' }, ...body), right, open && (tab === 'mine' || tab === 'asks') && h('span', { class: 'dim cx-go' }, icon('chevron')));
  }

  // ---------- 앱 만들기, 고치기 ----------
  create() {
    const name = h('input', { maxlength: '40', required: true }), about = h('input', { maxlength: '80' }), home = h('input', { type: 'url', maxlength: '500', required: true, placeholder: 'https://' }), back = h('input', { maxlength: '500', required: true, placeholder: 'https://' });
    const server = h('input', { type: 'radio', name: 'cx-kind', checked: true }), bare = h('input', { type: 'radio', name: 'cx-kind' }), write = h('input', { type: 'checkbox', checked: true }), err = h('p', { class: 'error', role: 'alert' }), ok = h('button', { class: 'primary' }, tr('만들기'));
    const d = dialog(tr('앱 만들기'), h('form', { class: 'cx-form', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; ok.disabled = true;
      try {
        const a = await this.rpc('app_save', { p_app: null, p_name: name.value, p_about: about.value, p_home: home.value, p_redirects: [back.value], p_write: write.checked, p_server: server.checked });
        d.close(); go('#/apps/' + a.id); if (a.new_secret) this.secrets.set(a.id, a.new_secret);
      } catch (x) { err.textContent = x.message; } finally { ok.disabled = false; }
    } }, labeled(tr('앱 이름'), name), labeled(tr('한 줄 소개'), about), labeled(tr('앱 주소'), home), labeled(tr('허용한 뒤 돌아갈 주소'), back),
      h('fieldset', {}, h('legend', { class: 'dim' }, tr('앱 종류')), h('label', { class: 'check' }, server, tr('서버가 있는 앱')), h('label', { class: 'check' }, bare, tr('휴대폰 앱, 서버 없는 웹 앱 (시크릿 없음)'))),
      h('fieldset', {}, h('legend', { class: 'dim' }, tr('권한')), h('div', { class: 'row' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, disabled: true }), tr('읽기')), h('label', { class: 'check' }, write, tr('수정')))),
      err, h('div', { class: 'row end' }, h('button', { type: 'button', onclick: () => d.close() }, tr('취소')), ok)));
    name.focus();
  }
  edit(app, put) {
    const secret = this.secrets.get(app.id), name = h('input', { maxlength: '40', value: app.name, 'aria-label': tr('이름') }), about = h('input', { maxlength: '80', value: app.about, 'aria-label': tr('한 줄 소개') }), home = h('input', { type: 'url', maxlength: '500', value: app.home, 'aria-label': tr('앱 주소') });
    const urls = h('div', { class: 'cx-urls' }), write = h('input', { type: 'checkbox', checked: app.write }), save = h('button', { class: 'primary' }, tr('저장')), err = h('p', { class: 'error', role: 'alert' }), end = h('div', { class: 'row end', hidden: true }, save);
    const values = () => [name.value.trim(), about.value.trim(), home.value.trim(), [...urls.querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean), write.checked];
    const was = JSON.stringify([app.name, app.about, app.home, app.redirects, app.write]), drawn = () => { end.hidden = JSON.stringify(values()) === was; };
    const addUrl = (v, focus) => { const i = h('input', { maxlength: '500', value: v, 'aria-label': tr('돌아갈 주소') }), box = h('div', { class: 'cx-code' }, i, h('button', { type: 'button', class: 'ghost', 'aria-label': tr('주소 지우기'), onclick: () => { box.remove(); plus.hidden = false; drawn(); } }, icon('close'))); urls.append(box); if (focus) i.focus(); plus.hidden = urls.children.length >= 10; };
    const plus = h('button', { type: 'button', class: 'ghost cx-link', onclick: () => addUrl('', true) }, icon('plus'), tr('주소 추가')); app.redirects.forEach((u) => addUrl(u));
    const fresh = () => h('button', { type: 'button', class: 'ghost cx-link', onclick: async () => { if (!(await confirmBox(tr('시크릿 새로 만들기'), tr('지금 쓰는 시크릿은 바로 못 쓰게 돼요.'), tr('새로 만들기')))) return; try { this.secrets.set(app.id, await this.rpc('app_secret', { p_app: app.id })); this.edit(app, put); } catch (e) { this.say(e); } } }, tr('새로 만들기'));
    const proof = { none: [tr('없음'), tr('인증 신청')], asked: [tr('시험 중'), tr('신청 보기')], returned: [tr('돌아옴'), tr('까닭 보기')], verified: [tr('받음'), ''] }[app.proof];
    document.title = app.name + ' - Notepia';
    put(top(backTo('#/apps/mine'), h('span', { class: 'cx-name' }, h('span', {}, app.name), tick(app.verified)), h('button', { type: 'button', class: 'ghost', 'aria-label': tr('앱 지우기'), onclick: async () => { if (!(await confirmBox(tr('앱 지우기'), tr('이 앱을 연결한 사람들의 연결도 모두 끊겨요. 되돌릴 수 없어요.'), tr('지우기')))) return; try { await this.rpc('app_drop', { p_app: app.id }); go('#/apps/mine'); } catch (e) { this.say(e); } } }, icon('trash'))),
      h('div', { class: 'scroll' }, h('div', { class: 'cx-page' },
        h('form', { oninput: drawn, onsubmit: async (e) => {
          e.preventDefault(); err.textContent = ''; const [n, b, m, r, w] = values();
          if (app.verified && !(await confirmBox(tr('저장'), tr('저장하면 인증이 풀려요. 다시 쓰려면 인증을 새로 신청해야 해요.'), tr('저장')))) return;
          save.disabled = true; try { const a = await this.rpc('app_save', { p_app: app.id, p_name: n, p_about: b, p_home: m, p_redirects: r, p_write: w }); toast(tr('저장했어요.')); if (this.alive()) this.edit(a, put); } catch (x) { err.textContent = x.message; } finally { save.disabled = false; }
        } }, h('div', { class: 'cx-fields' },
          field(tr('클라이언트 ID'), code(app.id)),
          app.secret && field(tr('클라이언트 시크릿'), secret ? [code(secret, 'cx-hot'), h('span', { class: 'cx-note' }, tr('이 화면을 나가면 다시 볼 수 없어요'))] : fresh()),
          field(tr('이름'), name), field(tr('한 줄 소개'), about), field(tr('앱 주소'), home), field(tr('돌아갈 주소'), urls, plus),
          field(tr('권한'), h('div', { class: 'row' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: true, disabled: true }), tr('읽기')), h('label', { class: 'check' }, write, tr('수정'))))), err, end),
        h('div', { class: 'cx-fields' }, field(tr('인증'), h('div', { class: 'cx-code' }, h('span', {}, proof[0]), proof[1] && h('a', { class: 'cx-btn', href: '#/apps/' + app.id + '/prove' }, proof[1])))),
        h('section', {}, h('div', { class: 'cx-head' }, h('h2', {}, tr('연결할 주소')), h('a', { href: 'developers.html', target: '_blank', rel: 'noopener' }, tr('개발 설명서'))),
          h('div', { class: 'cx-fields' }, field(tr('허용 화면'), code(webBase.replace(/index\.html$/, '') + 'connect.html')), field(tr('토큰 받기'), code(API + '/token')), field(tr('메모 API'), code(API + '/notes')))))));
  }

  // ---------- 인증 ----------
  prove(app, put, again) {
    const back = '#/apps/' + app.id, head = h('div', { class: 'cx-app' }, mark(app.name), h('span', { class: 'cx-name' }, h('span', {}, app.name), tick(app.verified)));
    const step = (name, on, at) => h('li', { class: on ? 'on' : '' }, h('span', {}, name), at && h('span', { class: 'dim cx-maker' }, day(at)));
    document.title = tr('인증') + ' - Notepia';
    if (app.proof !== 'none' && !again) {
      const done = app.proof === 'verified', back2 = app.proof === 'returned';
      return put(top(backTo(back), tr('{0} 인증', app.name)), h('div', { class: 'scroll' }, h('div', { class: 'cx-page' }, head,
        h('ol', { class: 'cx-steps' }, step(tr('신청'), true, app.asked_at), step(back2 ? tr('돌아옴') : done ? tr('시험') : tr('시험 중'), true, back2 && app.proved_at), step(tr('인증'), done, done && app.proved_at)),
        back2 && h('div', { class: 'cx-why' }, h('span', { class: 'dim' }, tr('돌려보낸 까닭')), h('p', {}, h('mark', {}, app.why))),
        !done && h('div', { class: 'row end' }, back2 ? h('button', { type: 'button', class: 'primary', onclick: () => this.prove(app, put, true) }, tr('다시 신청'))
          : h('button', { type: 'button', class: 'soft', onclick: async () => { try { const a = await this.rpc('app_unprove', { p_app: app.id }); if (this.alive()) this.prove(a, put); } catch (e) { this.say(e); } } }, tr('신청 취소'))))));
    }
    const what = area(app.what, 3, 1000, { required: true }), how = area(app.how, 4, 2000, { required: true }), email = h('input', { type: 'email', maxlength: '254', required: true, autocomplete: 'email', value: app.email || '' }), tester = h('input', { maxlength: '300', autocomplete: 'off', value: app.tester || '' }), err = h('p', { class: 'error', role: 'alert' }), ok = h('button', { class: 'primary' }, tr('인증 신청'));
    put(top(backTo(back), tr('인증 신청')), h('div', { class: 'scroll' }, h('div', { class: 'cx-page' }, head, h('form', { class: 'cx-form', onsubmit: async (e) => {
      e.preventDefault(); err.textContent = ''; ok.disabled = true;
      try { const a = await this.rpc('app_prove', { p_app: app.id, p_what: what.value, p_how: how.value, p_email: email.value, p_tester: tester.value }); if (this.alive()) this.prove(a, put); } catch (x) { err.textContent = x.code === 'notepia_bad_email' ? tr('이메일 주소를 확인해 주세요.') : x.message; } finally { ok.disabled = false; }
    } }, labeled(tr('앱이 하는 일'), what), labeled(tr('시험하는 방법'), how), labeled(tr('이메일'), email), labeled(tr('시험용 계정 (필요할 때만)'), tester), err, h('div', { class: 'row end' }, h('a', { class: 'cx-btn soft', href: back }, tr('취소')), ok)))));
  }
  review(app, put) {
    const asked = app.proof === 'asked', why = area('', 2, 1000), err = h('p', { class: 'error', role: 'alert' }), text = (t) => h('span', { class: 'cx-pre' }, t);
    const decide = (ok) => async (e) => {
      err.textContent = ''; if (!ok && !why.value.trim()) { err.textContent = tr('까닭을 적어 주세요.'); why.focus(); return; }
      const b = e.currentTarget; b.disabled = true;
      try { await this.rpc('app_decide', { p_app: app.id, p_rev: app.rev || null, p_ok: ok, p_why: why.value }); toast(ok ? tr('인증했어요.') : asked ? tr('돌려보냈어요.') : tr('인증을 거뒀어요.')); if (this.alive()) go(asked ? '#/apps/asks' : '#/apps'); }
      catch (x) { err.textContent = x.message; } finally { b.disabled = false; }
    };
    document.title = tr('인증 신청') + ' - Notepia';
    put(top(backTo(asked ? '#/apps/asks' : '#/apps'), asked ? tr('인증 신청') : tr('인증'), h('button', { type: 'button', onclick: () => window.open(app.home, '_blank', 'noopener') }, tr('앱 열어 보기'))), h('div', { class: 'scroll' }, h('div', { class: 'cx-page' },
      h('div', { class: 'cx-app' }, mark(app.name), h('span', { class: 'cx-text' }, h('span', { class: 'cx-name' }, h('span', {}, app.name), tick(app.verified)), h('span', { class: 'cx-maker dim' }, app.maker))),
      h('div', { class: 'cx-fields' }, app.about && field(tr('한 줄 소개'), app.about), ...(asked ? [field(tr('앱이 하는 일'), text(app.what)), field(tr('시험하는 방법'), text(app.how)), field(tr('이메일'), code(app.email)), app.tester && field(tr('시험용 계정'), code(app.tester))] : []), field(tr('권한'), can(app.write)), field(tr('앱 주소'), code(app.home)), ...(app.redirects ? [field(tr('돌아갈 주소'), ...app.redirects.map((u) => code(u)))] : [])),
      h('div', { class: 'cx-form' }, labeled(asked ? tr('돌려보낼 때 적을 까닭') : tr('인증을 거두는 까닭'), why), err, h('div', { class: 'row end' }, h('button', { type: 'button', class: 'soft', onclick: decide(false) }, asked ? tr('돌려보내기') : tr('인증 거두기')), asked && h('button', { type: 'button', class: 'primary', onclick: decide(true) }, icon('check'), tr('인증 주기')))))));
  }

  // ---------- 허용 화면 ----------
  async consent(q, put) {
    const page = (...kids) => put(h('div', { class: 'cx-solo' }, h('div', {}, h('strong', {}, 'Notepia'), ...kids)));
    const stop = (text) => page(h('h1', {}, tr('연결할 수 없어요')), h('p', {}, text), h('div', { class: 'row end' }, h('a', { class: 'cx-btn soft', href: '#/apps' }, tr('커넥터로 가기'))));
    document.title = tr('연결 허용') + ' - Notepia';
    if (window.top !== window && !inApp) return stop(tr('이 화면은 다른 사이트 안에서 열 수 없어요.'));   // 단추를 가려 놓고 누르게 하는 것을 막는다
    const app = q.get('client_id') || '', back = q.get('redirect_uri') || '', challenge = q.get('code_challenge'), scope = q.get('scope');
    if (q.get('response_type') !== 'code' || (challenge && q.get('code_challenge_method') !== 'S256')) return stop(tr('앱이 보낸 연결 주소가 잘못됐어요.'));
    const args = { p_app: app, p_redirect: back, p_write: !scope || /(^|\s)write(\s|$)/.test(scope), p_challenge: challenge || null };
    let a; try { a = await this.rpc('app_consent', args); } catch (e) { if (e.code === 'net') throw e; return stop(e.message); }
    // 주소가 앱에 등록된 것인지 서버가 확인한 뒤에만 그리로 돌려보낸다
    const leave = (extra) => { const u = new URL(back); for (const [k, v] of Object.entries({ ...extra, state: q.get('state'), iss: API })) if (v != null) u.searchParams.set(k, v); page(h('h1', {}, extra.code ? tr('연결했어요') : tr('연결하지 않았어요')), h('p', {}, h('a', { href: u.href }, tr('앱으로 돌아가기')))); location.replace(u.href); };
    const err = h('p', { class: 'error', role: 'alert' }), yes = h('button', { type: 'button', class: 'primary', onclick: async () => { yes.disabled = no.disabled = true; err.textContent = ''; try { leave({ code: await this.rpc('app_allow', args) }); } catch (e) { err.textContent = e.message; yes.disabled = no.disabled = false; } } }, tr('허용')), no = h('button', { type: 'button', class: 'soft', onclick: () => leave({ error: 'access_denied' }) }, tr('거절'));
    const line = (ic, text, dim) => h('li', { class: dim ? 'dim' : '' }, icon(ic), text), kv = (k, v) => [h('dt', { class: 'dim' }, k), h('dd', {}, v)];
    page(h('h1', {}, trNodes('{0}{1} 내 메모에 연결할까요?', h('mark', {}, a.name, tick(a.verified)), eul(a.name))),
      h('ul', { class: 'cx-can' }, line('check', tr('모든 메모 읽기')), a.write && line('check', isAI(a) ? tr('메모 만들고 고치고 지우기') : tr('메모 만들고 고치기')), line('padlock', tr('잠긴 메모는 제외'), true)),
      h('dl', {}, ...(isAI(a) ? kv(tr('이름 확인'), tr('안 됨. 앱이 스스로 적은 이름이에요')) : [...kv(tr('만든 사람'), a.maker), ...kv(tr('인증'), a.verified ? tr('받음') : tr('없음'))]), ...kv(tr('돌아갈 곳'), hostOf(back)), ...kv(tr('내 계정'), this.state.name)), err, h('div', { class: 'row end' }, no, yes), langPick());
  }
}
