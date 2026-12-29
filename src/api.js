// 서버 연결: Supabase 로그인(taloric·frenchfries777.com 과 같은 계정), notepia_* 함수, 파일 저장소.
import { tr } from './i18n.js';
import { createClient } from '@supabase/supabase-js';
import FF from './ffaccount.cjs';
import { inApp, LOGIN_URL, openOutside, webBase } from './shell.js';

export const SB_URL = 'https://kebsbuvuutilitwlvxzv.supabase.co';
const SB_KEY = 'sb_publishable_4Egu0zm3p6cxWGvP_-GlIw_mlCpO1Nf';   // 공개용 키(비밀 아님). 권한은 DB 가 정한다
export const FILE_MAX = 10 * 1024 * 1024;

export const sb = createClient(SB_URL, SB_KEY, { auth: { flowType: 'pkce', detectSessionInUrl: !inApp, persistSession: true, autoRefreshToken: true } });

const MESSAGES = {
  notepia_login: tr('로그인이 필요해요.'),
  notepia_not_found: tr('메모가 없거나 볼 수 있는 권한이 없어요.'),
  notepia_forbidden: tr('이 메모에서는 할 수 없는 일이에요.'),
  notepia_note_limit: tr('메모는 휴지통까지 합쳐 500개까지 만들 수 있어요.'),
  notepia_folder_limit: tr('폴더는 100개까지 만들 수 있어요.'),
  notepia_no_folder: tr('그 폴더가 없어졌어요.'),
  notepia_no_comment: tr('그 댓글이 지워졌어요.'),
  notepia_comment_limit: tr('한 메모에는 댓글을 1,000개까지 남길 수 있어요.'),
  notepia_member_limit: tr('한 메모에는 50명까지 초대할 수 있어요.'),
  notepia_no_user: tr('그 아이디를 찾지 못했어요.'),
  notepia_self: tr('나는 이미 이 메모의 주인이에요.'),
  notepia_bad_email: tr('구글 이메일 주소를 확인해 주세요. Frenchfries777 계정은 아이디로 초대해 주세요.'),
  notepia_locked: tr('잠긴 메모예요.'),
  notepia_lock_public: tr('공개 메모는 잠글 수 없어요. 공개와 잠금 중 하나만 쓸 수 있어요.'),
  notepia_has_password: tr('이미 정한 비밀번호가 있어요. 새로고침한 뒤 다시 해 주세요.'),
  notepia_no_password: tr('잠금 비밀번호를 먼저 정해 주세요.'),
  notepia_no_app: tr('그 앱을 찾지 못했어요.'),
  notepia_app_home: tr('앱 주소는 https:// 로 시작하는 주소로 적어 주세요.'),
  notepia_app_redirect: tr('돌아갈 주소를 확인해 주세요. https:// 나 앱이 쓰는 주소(myapp://)를 적을 수 있어요.'),
  notepia_app_redirect_unknown: tr('돌아갈 주소가 이 앱에 등록된 주소와 달라요.'),
  notepia_app_pkce: tr('이 앱은 안전하게 연결하는 방식(PKCE)을 쓰지 않아요. 앱을 만든 사람에게 알려 주세요.'),
  notepia_app_limit: tr('앱은 100개까지 만들 수 있어요.'),
  notepia_app_changed: tr('시험하는 사이에 앱 정보가 바뀌었어요. 다시 열어 확인해 주세요.'),
  notepia_too_big: tr('메모가 너무 커요. 나눠서 저장해 주세요.')
};
export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
function toError(e) {
  const code = (/notepia_[a-z_]+/.exec(String(e && e.message)) || [])[0];
  if (code) return new ApiError(code, MESSAGES[code] || tr('요청을 처리하지 못했어요.'));
  if (e && /PGRST202|42883/.test(String(e.code))) return new ApiError('setup', tr('서버 준비가 아직 끝나지 않았어요.'));
  return new ApiError('net', tr('서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'));
}
// 끊긴 연결에서 끝없이 기다리지 않는다. 기기가 끊겼다고 해도 틀릴 때가 있어서 짧게는 시도한다
export async function rpc(name, args) {
  let r, t; const stop = new AbortController();
  const late = new Promise((_, no) => { t = setTimeout(() => { stop.abort(); no(new Error('늦음')); }, navigator.onLine === false ? 4000 : 60000); });
  try { r = await Promise.race([sb.rpc('notepia_' + name, args).abortSignal(stop.signal), late]); } catch (e) { throw toError(e); } finally { clearTimeout(t); }
  if (r.error) throw toError(r.error);
  return r.data;
}

// ---- 로그인 ----
export async function loginGoogle() {
  const r = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: inApp ? LOGIN_URL : webBase, skipBrowserRedirect: inApp } });
  if (inApp && !r.error) try { await openOutside(r.data.url); } catch (error) { return { error }; }
  return r;
}
export const finishLogin = (code) => sb.auth.exchangeCodeForSession(code);
const KEY = 'sb-' + new URL(SB_URL).hostname.split('.')[0] + '-auth-token';
// 끊긴 동안 로그인 시간이 지나면 Supabase 는 로그인이 없다고 답하지만, 기기에 로그인이 남아 있으면 아직 그 사람이다
export function storedUser() { try { const s = JSON.parse(localStorage.getItem(KEY)); return (s && s.user && s.user.id && s.user) || null; } catch (e) { return null; } }
export async function logout() {
  await Promise.race([sb.auth.signOut({ scope: 'local' }).catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]);
  try { localStorage.removeItem(KEY); } catch (e) { /* 저장소를 못 쓰는 브라우저 */ }
}
export async function token() { const { data } = await sb.auth.getSession(); return data.session ? data.session.access_token : ''; }

// Frenchfries777 아이디: 사이트와 같은 규칙(예전 이메일 꼬리, 한글 키보드의 ₩)으로 차례로 시도한다.
export async function loginFF(id, pw) {
  const wrong = tr('아이디나 비밀번호가 맞지 않아요.');
  const left = FF.lockLeft(localStorage);
  if (left > 0) { const s = Math.max(1, Math.ceil(left / 1000)); throw new Error(tr('로그인을 너무 많이 틀렸어요. {0} 뒤에 다시 해 주세요.', s >= 60 ? tr('{0}분', Math.ceil(s / 60)) : tr('{0}초', s))); }
  if (!FF.idOk(id) || !pw) throw new Error(wrong);
  for (const email of FF.emails(id)) for (const password of FF.pwVariants(pw)) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (!error && data.session) { FF.lockClear(localStorage); return; }
    if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message)) continue;
    if (error.status === 429) throw new Error(tr('요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.'));
    throw new Error(tr('로그인하지 못했어요. 연결을 확인하고 다시 해 주세요.'));
  }
  FF.lockFail(localStorage);
  throw new Error(wrong);
}
export async function profile(user) {
  const { data, error } = await sb.from('profiles').select('username,display_name').eq('id', user.id).maybeSingle(); if (error) throw error;
  return FF.profileOf(user, data, null).name || tr('이름 없음');
}

// ---- 파일 ----
const urls = new Map();   // 경로 → { url, exp }
export async function fileUrl(path) {
  const hit = urls.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await sb.storage.from('notepia').createSignedUrl(path, 3600);
  if (error) throw toError(error);
  urls.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60e3 });
  return data.signedUrl;
}
export async function fileBlob(path) {
  const { data, error } = await sb.storage.from('notepia').download(path);
  if (error) throw toError(error);
  return data;
}
export async function upload(noteId, file) {
  if (file.size > FILE_MAX) throw new Error(tr('파일은 하나에 10MB까지 올릴 수 있어요.'));
  const ext = (/\.([a-z0-9]{1,8})$/i.exec(file.name) || [])[1];
  const path = noteId + '/' + crypto.randomUUID() + (ext ? '.' + ext.toLowerCase() : '');
  const { error } = await sb.storage.from('notepia').upload(path, file, { contentType: file.type || 'application/octet-stream' });
  if (error && /row-level security|unauthorized/i.test(error.message)) throw new ApiError('full', tr('올리지 못했어요. 편집 권한이 없거나 저장 공간(한 사람 100MB, 휴지통 포함)이 찼어요.'));
  if (error) throw new Error(tr('파일을 올리지 못했어요. 잠시 뒤에 다시 해 주세요.'));
  return path;
}
export async function removeFiles(noteId) {
  for (;;) {
    const { data, error } = await sb.storage.from('notepia').list(noteId, { limit: 100 });
    if (error) throw toError(error);
    if (!data.length) return;
    const r = await sb.storage.from('notepia').remove(data.map((f) => noteId + '/' + f.name));
    if (r.error || !r.data.length) throw toError(r.error);
  }
}
