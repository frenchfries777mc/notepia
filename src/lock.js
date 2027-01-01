// 메모 잠금. 막는 일은 DB 가 한다(notepia_role, notepia_need): 잠긴 메모는 열기 전에는 본문, 이전 버전, 파일, 대화를 주지 않는다.
// 여기서는 비밀번호와 지문·얼굴을 받아 여는 일과, 열어 둔 동안 늘리고 자리를 비우면 닫는 일을 맡는다.
// 지문·얼굴은 패스키(WebAuthn)의 PRF 로 한다. 기기가 지문을 확인한 뒤에만 내주는 비밀값이 비밀번호를 대신하므로, 화면을 속여서는 열 수 없다.
import { tr, locale } from './i18n.js';
import { h, icon, dialog, toast } from './dom.js';
import { toB64, fromB64 } from './sync.js';

const KEEP = 60000, AWAY = 60000, IDLE = 300000;   // 여는 시간을 늘리는 간격 / 다른 앱으로 간 지 1분 / 손대지 않은 지 5분이면 닫는다
const SALT = new TextEncoder().encode('notepia-lock-1');
const raw = (id) => toB64(new Uint8Array(id)), bytes = (s) => fromB64(s);
const MINE = 'notepia.finger';   // 이 기기에서 켠 지문의 번호. 비밀이 아니다

export class Locks {
  constructor(rpc) { this.rpc = rpc; this.reset(); }
  reset() { this.on = false; this.set = false; this.resetAt = null; this.keys = []; this.notes = new Set(); }
  // 서버에 아직 함수가 없으면(on 이 거짓) 잠금 단추를 숨긴다
  async load() {
    try { const r = await this.rpc('lock_state'); Object.assign(this, { on: true, set: r.set, resetAt: r.reset_at, keys: r.keys, notes: new Set(r.notes) }); } catch (e) { if (e.code !== 'setup') throw e; this.reset(); }
  }
  get finger() { let id = null; try { id = localStorage.getItem(MINE); } catch (e) { /* 저장소를 못 쓰는 브라우저 */ } return this.keys.includes(id) ? id : null; }
}
const remember = (id) => { try { if (id) localStorage.setItem(MINE, id); else localStorage.removeItem(MINE); } catch (e) { /* 저장 못 하면 비밀번호로만 연다 */ } };

// ---------- 지문·얼굴 ----------
export async function canFinger() {
  try {
    if (!window.PublicKeyCredential || !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return false;
    const can = PublicKeyCredential.getClientCapabilities ? await PublicKeyCredential.getClientCapabilities() : {};
    return can['extension:prf'] !== false;
  } catch (e) { return false; }
}
const dare = () => crypto.getRandomValues(new Uint8Array(32)), prf = { prf: { eval: { first: SALT } } };
const secretOf = (c) => { const r = c.getClientExtensionResults().prf, v = r && r.results && r.results.first; return v ? raw(v.buffer || v) : null; };
async function ask(ids) {
  const c = await navigator.credentials.get({ publicKey: { challenge: dare(), rpId: location.hostname, userVerification: 'required', extensions: prf, allowCredentials: ids.map((id) => ({ type: 'public-key', id: bytes(id), transports: ['internal'] })) } });
  return { id: raw(c.rawId), secret: secretOf(c) };
}
async function enroll(uid, name, keys) {
  let c;
  try {
    c = await navigator.credentials.create({ publicKey: { challenge: dare(), rp: { id: location.hostname, name: 'Notepia' }, user: { id: new TextEncoder().encode(uid), name: name || 'Notepia', displayName: name || 'Notepia' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
      excludeCredentials: keys.map((id) => ({ type: 'public-key', id: bytes(id), transports: ['internal'] })), extensions: prf } });
  } catch (e) { if (e.name !== 'InvalidStateError') throw e; return ask(keys); }   // 같은 계정의 다른 기기에서 켠 것이 이 기기에도 있다
  const id = raw(c.rawId), secret = secretOf(c), r = c.getClientExtensionResults().prf;
  return secret ? { id, secret } : r && r.enabled ? ask([id]) : { id, secret: null };   // 만들 때는 비밀값을 안 주는 기기는 한 번 더 묻는다
}
const quit = (e) => e.name === 'NotAllowedError' || e.name === 'AbortError';   // 지문 창을 닫았다

// ---------- 비밀번호 칸 ----------
const norm = (s) => s.normalize('NFC');   // 맥과 윈도우가 한글을 다르게 담는다
const field = (label, auto) => h('input', { type: 'password', placeholder: label, 'aria-label': label, autocomplete: auto || 'off', maxlength: '64' });
const span = (s) => (s < 60 ? tr('{0}초', s) : s < 3600 ? tr('{0}분', Math.ceil(s / 60)) : tr('1시간'));
const wrong = (r) => (r.wait ? tr('여러 번 틀렸어요. {0} 뒤에 다시 해 주세요.', span(r.wait)) : tr('비밀번호가 맞지 않아요.'));
// 비밀번호를 정하는 칸. old 가 참이면 지금 비밀번호도 받는다. done(새 비밀번호)
function passForm(rpc, { old, action, done }) {
  const was = old && field(tr('지금 비밀번호')), a = field(tr('새 비밀번호'), 'new-password'), b = field(tr('새 비밀번호 다시'), 'new-password'), err = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'primary' }, action);
  return h('form', { class: 'lock-form', onsubmit: async (e) => {
    e.preventDefault(); if (go.disabled) return; err.textContent = ''; const v = norm(a.value);
    if ([...v].length < 4) { err.textContent = tr('네 글자 이상으로 정해 주세요.'); return; }
    if (new TextEncoder().encode(v).length > 72) { err.textContent = tr('비밀번호가 너무 길어요.'); return; }
    if (v !== norm(b.value)) { err.textContent = tr('두 비밀번호가 서로 달라요.'); return; }
    go.disabled = true;
    try { const r = await rpc('lock_password', { p_new: v, p_old: was ? norm(was.value) : null }); if (!r.ok) err.textContent = wrong(r); else await done(v); } catch (x) { err.textContent = x.message; } finally { go.disabled = false; }
  } }, was, a, b, err, h('div', { class: 'row end' }, go));
}
export function passwordBox(locks, { old, done }) {
  const d = dialog(old ? tr('비밀번호 바꾸기') : tr('잠금 비밀번호'), passForm(locks.rpc, { old, action: old ? tr('바꾸기') : tr('정하기'), done: async (v) => { await done(v, d); } }));
  return d;
}
// 지문·얼굴 켜기. 비밀번호를 방금 받았으면(password) 바로 켤 수 있다
export async function fingerBox(locks, { uid, name, password, dlg }) {
  if (!(await canFinger())) { if (dlg) dlg.close(); return; }
  const pw = password == null && field(tr('비밀번호')), err = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'primary' }, tr('켜기'));
  if (dlg) dlg.close();
  const d = dialog(tr('지문·얼굴로 열기'), h('form', { class: 'lock-form', onsubmit: async (e) => {
    e.preventDefault(); if (go.disabled) return; go.disabled = true; err.textContent = '';
    try {
      const k = await enroll(uid, name, locks.keys);
      if (!k.secret) { err.textContent = tr('이 기기나 브라우저에서는 쓸 수 없어요. 비밀번호로 열어 주세요.'); return; }
      const r = await locks.rpc('lock_key', { p_cred: k.id, p_secret: k.secret, p_password: pw ? norm(pw.value) : password });
      if (!r.ok) { err.textContent = wrong(r); return; }
      remember(k.id); await locks.load(); d.close(); toast(tr('이제 지문이나 얼굴로 열 수 있어요.'));
    } catch (x) { if (!quit(x)) { err.textContent = x.code ? x.message : tr('켜지 못했어요.'); if (!x.code) console.warn(x); } } finally { go.disabled = false; }
  } }, pw, err, h('div', { class: 'row end' }, h('button', { type: 'button', onclick: () => d.close() }, tr('나중에')), go)));
}
export async function dropFinger(locks) { const id = locks.finger; if (!id) return; await locks.rpc('lock_key_drop', { p_cred: id }); remember(null); await locks.load(); }

// ---------- 잠긴 화면 ----------
// done(열쇠): 열렸을 때. before(): 앞서 닫던 일이 끝나기를 기다린다
export function lockView({ locks, id, title, done, before }) {
  const pw = field(tr('비밀번호'), 'current-password'), err = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'primary wide' }, tr('열기')), forgot = h('div', { class: 'forgot' });
  const open = async (args) => {
    err.textContent = ''; go.disabled = true;
    try { await before(); const r = await locks.rpc('unlock', { p_note: id, ...args }); if (r.ok) await done(r.key); else { err.textContent = args.p_secret ? tr('이 지문으로는 열 수 없어요. 비밀번호로 열어 주세요.') : wrong(r); pw.select(); } } catch (e) { err.textContent = e.code ? e.message : tr('메모를 열지 못했어요.'); if (!e.code) console.error(e); } finally { go.disabled = false; }
  };
  const finger = locks.finger && h('button', { type: 'button', class: 'wide', onclick: async () => {
    let k; try { k = await ask([locks.finger]); } catch (e) { if (!quit(e)) { console.warn(e); err.textContent = tr('지문을 확인하지 못했어요. 비밀번호로 열어 주세요.'); } return; }
    if (k.secret) await open({ p_secret: k.secret }); else err.textContent = tr('지문을 확인하지 못했어요. 비밀번호로 열어 주세요.');
  } }, icon('finger'), tr('지문·얼굴로 열기'));
  const drawForgot = () => {
    const at = locks.resetAt && Date.parse(locks.resetAt);
    if (at && at <= Date.now()) forgot.replaceChildren(h('button', { type: 'button', class: 'ghost', onclick: () => passwordBox(locks, { done: async (v, d) => { d.close(); await locks.load(); await open({ p_password: v }); } }) }, tr('새 비밀번호 정하기')));
    else if (at) forgot.replaceChildren(h('p', { class: 'dim' }, tr('{0}부터 새 비밀번호를 정할 수 있어요.', new Date(at).toLocaleString(locale, { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }))));
    else forgot.replaceChildren(h('button', { type: 'button', class: 'ghost dim', onclick: () => {
      const d = dialog(tr('비밀번호를 잊었어요'), h('p', {}, tr('하루 뒤에 새 비밀번호를 정할 수 있어요. 그 전에 메모를 열면 취소돼요.')), h('div', { class: 'row end' }, h('button', { type: 'button', onclick: () => d.close() }, tr('취소')),
        h('button', { type: 'button', class: 'primary', onclick: async () => { try { locks.resetAt = await locks.rpc('lock_forgot'); d.close(); drawForgot(); } catch (e) { toast(e.message); } } }, tr('신청|비밀번호'))));
    } }, tr('비밀번호를 잊었어요')));
  };
  drawForgot();
  return [icon('lock'), h('h1', {}, title), h('div', { class: 'login' }, h('form', { onsubmit: (e) => { e.preventDefault(); if (pw.value && !go.disabled) open({ p_password: norm(pw.value) }); } }, pw, err, go), finger, forgot)];
}

// ---------- 열어 둔 동안 ----------
// 화면이 켜져 있고 손대는 동안만 열어 둔다. shut(): 닫아야 할 때
export class Lease {
  constructor({ rpc, id, shut }) {
    this.stopped = false; let seen = Date.now(), hid = 0;
    const end = () => { if (!this.stopped) shut(); }, root = document.documentElement;
    const tick = async () => {
      if (Date.now() - seen > IDLE || (hid && Date.now() - hid > AWAY)) { end(); return; }
      if (Date.now() - this.at < KEEP) return;
      this.at = Date.now(); try { if (!(await rpc('lock_keep', { p_note: id }))) end(); } catch (e) { if (e.code !== 'net') end(); }   // 끊긴 동안에는 쓰던 것을 막지 않는다
    };
    const touch = this.touch = () => { seen = Date.now(); };   // 발표하는 동안에는 말소리도 쓰는 것으로 친다
    // 뒤로 간 휴대폰에서는 시계가 멈추므로 돌아왔을 때 다시 본다. 그동안 앱 목록 화면에도 글이 보이지 않게 가린다
    const vis = () => { if (document.visibilityState === 'hidden') { hid = Date.now(); root.classList.add('veil'); } else { if (hid && Date.now() - hid > AWAY) end(); else tick(); hid = 0; root.classList.remove('veil'); } };
    const kinds = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchmove'];
    this.at = Date.now(); this.timer = setInterval(tick, 10000);
    document.addEventListener('visibilitychange', vis); kinds.forEach((k) => document.addEventListener(k, touch, { capture: true, passive: true }));
    this.stop = () => { this.stopped = true; clearInterval(this.timer); document.removeEventListener('visibilitychange', vis); kinds.forEach((k) => document.removeEventListener(k, touch, { capture: true })); root.classList.remove('veil'); };
  }
}

// ---------- 기기에 남는 못 올린 편집을 감춘다 ----------
export const sealKey = (b64) => crypto.subtle.importKey('raw', fromB64(b64), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function seal(key, u8) { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, u8)) }; }
export async function unseal(key, v) { return v.ct ? new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: v.iv }, key, v.ct)) : v; }
