// 연결된 앱이 부르는 길. 주소는 https://taloric-knowledge.frenchfries777mc.workers.dev/notepia/... 이고 설명서는 developers.html 이다.
//   POST /mcp, /register (mcp.js)   POST /token, /revoke   GET /me   GET·POST /notes   GET·PATCH /notes/<번호>
// 권한은 모두 DB(notepia_api_ 함수)가 정한다. 여기서는 토큰을 그대로 넘기고, 마크다운과 메모(Yjs)를 서로 바꾸기만 한다.
// 토큰과 메모 내용은 로그에 남기지 않는다.
import { open, markdown, json, append, replace, fresh } from './note.js';
import { mcp, register, wellKnown, metaUrl } from './mcp.js';

const MAX = 1000000, UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept, mcp-protocol-version, mcp-method, mcp-name, mcp-session-id', 'access-control-expose-headers': 'www-authenticate, retry-after', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'access-control-max-age': '86400' };
const reply = (body, status = 200, extra) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra } });
class Stop extends Error { constructor(status, code, message, extra) { super(message); Object.assign(this, { status, code, extra }); } }
const ERRORS = {
  notepia_token: [401, 'invalid_token', 'The access token is missing, expired or revoked.', { 'www-authenticate': 'Bearer error="invalid_token"' }],
  notepia_scope: [403, 'insufficient_scope', 'This connection can only read notes.'],
  notepia_slow: [429, 'rate_limited', 'At most 120 requests a minute for each user.', { 'retry-after': '60' }],
  notepia_not_found: [404, 'not_found', 'No such note, or this user cannot open it.'], notepia_locked: [404, 'not_found', 'No such note, or this user cannot open it.'],
  notepia_forbidden: [403, 'read_only_note', 'This user can only read this note.'],
  notepia_title: [409, 'title_mismatch', 'The title does not match the note. Nothing was deleted.'],
  notepia_too_big: [413, 'too_big', 'The note is too big.'], notepia_note_limit: [409, 'note_limit', 'This user already has 500 notes.']
};

async function rpc(env, name, args) {
  const r = await fetch(String(env.SUPABASE_URL).replace(/\/+$/, '') + '/rest/v1/rpc/notepia_api_' + name, { method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  const text = await r.text(), body = text ? JSON.parse(text) : null;
  if (r.ok) return body;
  const known = ERRORS[body && body.message];
  if (known) throw new Stop(...known);
  if (body && body.code === 'PGRST202') throw new Stop(503, 'not_ready', 'Notepia cannot do this yet. Nothing was changed.');   // 새 SQL 을 아직 실행하지 않은 DB
  throw new Error('db ' + r.status + ' ' + String((body && body.code) || ''));
}
// 지운 메모의 파일 지우기. 메모는 이미 없어서 아무도 열 수 없는 파일이지만, 남기지 않게 몇 번 더 해 본다. 다 지웠으면 true
async function dropFiles(env, names) {
  const base = String(env.SUPABASE_URL).replace(/\/+$/, ''), headers = { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'content-type': 'application/json' }; let left = 0;
  for (let i = 0; i < names.length; i += 100) {
    const prefixes = names.slice(i, i + 100); let ok = false;
    for (let n = 0; n < 3 && !ok; n++) try { ok = (await fetch(base + '/storage/v1/object/notepia', { method: 'DELETE', headers, body: JSON.stringify({ prefixes }) })).ok; } catch (e) { /* 다시 해 본다 */ }
    if (!ok) left += prefixes.length;
  }
  if (left) console.log(JSON.stringify({ notepia: 'files left', note: names[0].split('/')[0], left }));
  return !left;
}
async function bodyOf(req) {
  if (Number(req.headers.get('content-length')) > MAX * 4) throw new Stop(413, 'too_big', 'The request is too big.');
  const text = await req.text();
  if (text.length > MAX) throw new Stop(413, 'too_big', 'The request is too big.');
  return text;
}
async function jsonOf(req) {
  let v; const text = await bodyOf(req);
  try { v = JSON.parse(text); } catch (e) { v = null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Stop(400, 'bad_request', 'Send a JSON object.');
  for (const k of ['title', 'markdown', 'append']) if (v[k] !== undefined && typeof v[k] !== 'string') throw new Stop(400, 'bad_request', k + ' must be a string.');
  return v;
}
const token = (req) => { const m = /^Bearer\s+(nta_[0-9a-f]{64})$/i.exec(req.headers.get('authorization') || ''); if (!m) throw new Stop(...ERRORS.notepia_token); return m[1]; };

// OAuth 2.0 의 토큰 받기. 시크릿은 본문이나 Basic 인증 머리글로 받는다
async function oauth(req, env, what) {
  const text = await bodyOf(req), form = /json/.test(req.headers.get('content-type') || '') ? (() => { try { return new Map(Object.entries(JSON.parse(text))); } catch (e) { return new Map(); } })() : new URLSearchParams(text);
  const get = (k) => { const v = form.get(k); return typeof v === 'string' && v && !v.includes('\0') ? v : null; };
  let id = get('client_id'), secret = get('client_secret'), basic = /^Basic\s+(.+)$/i.exec(req.headers.get('authorization') || '');
  if (basic) try { const [a, ...b] = atob(basic[1]).split(':'); id = decodeURIComponent(a); secret = decodeURIComponent(b.join(':')); } catch (e) { return reply({ error: 'invalid_client' }, 401); }
  if (what === 'revoke') { if (get('token')) await rpc(env, 'revoke', { p_token: get('token') }); return reply({}); }
  const r = await rpc(env, 'token', { p_app: id, p_secret: secret, p_grant: get('grant_type'), p_code: get('code'), p_redirect: get('redirect_uri'), p_verifier: get('code_verifier'), p_refresh: get('refresh_token') });
  return r.error === 'invalid_client' ? reply(r, 401, basic ? { 'www-authenticate': 'Basic' } : {}) : reply(r, r.error === 'slow_down' ? 429 : r.error ? 400 : 200);
}

const card = (n) => ({ id: n.id, title: n.title, updated_at: n.updated_at, can_edit: n.role !== 'view', ...(n.shared !== undefined && { shared: !!n.shared }) });
const full = (n, doc) => ({ ...card(n), version: n.seq, markdown: markdown(doc) });
const pack = (fn) => { try { return fn(); } catch (e) { if (e.code === 'unknown_block') throw new Stop(400, 'unknown_block', 'A notepia:block link does not belong to this note.'); if (e.code === 'too_big') throw new Stop(413, 'too_big', 'Too many changes at once.'); throw new Stop(400, 'bad_markdown', 'This markdown could not be read.'); } };

async function notes(req, env, id) {
  const t = token(req), get = req.method === 'GET';
  if (!id) {
    if (get) return reply({ notes: (await rpc(env, 'list', { p_token: t })).map(card) });
    const b = await jsonOf(req), data = b.markdown && b.markdown.trim() ? pack(() => append(fresh(), b.markdown)) : null;
    return reply(card(await rpc(env, 'new', { p_token: t, p_title: b.title || '', p_data: data })), 201);
  }
  if (!UUID.test(id)) throw new Stop(...ERRORS.notepia_not_found);
  if (get) { const n = await rpc(env, 'read', { p_token: t, p_note: id }); return reply(full(n, open(n))); }
  const b = await jsonOf(req), whole = b.markdown !== undefined, more = b.append !== undefined;
  if (whole && more) throw new Stop(400, 'bad_request', 'Send markdown or append, not both.');
  if (!whole && !more && b.title === undefined) throw new Stop(400, 'bad_request', 'Send title, markdown or append.');
  if (whole && !Number.isInteger(b.version)) throw new Stop(400, 'bad_request', 'Send the version you read together with markdown.');
  let data = null, was = null;
  if (whole || more) {
    const n = await rpc(env, 'read', { p_token: t, p_note: id, p_write: true });
    // 앱이 읽은 뒤에 누가 고쳤으면 멈춘다. 옛 글로 덮으면 그 사이에 쓴 글이 지워진다
    if (whole && n.seq !== b.version) throw new Stop(409, 'changed', 'The note changed after you read it. Read it again.');
    const doc = open(n); was = whole ? json(doc) : null;
    data = pack(() => (whole ? replace(doc, b.markdown) : append(doc, b.append)));
    if (!data && b.title === undefined) return reply(card(n));
  }
  return reply(card(await rpc(env, 'edit', { p_token: t, p_note: id, p_title: b.title === undefined ? null : b.title, p_data: data, p_was: data ? was : null })));
}

// 토큰이 없거나 끝났으면 401 과 함께 로그인 길을 알려 준다. AI 앱은 이것을 보고 허용 화면을 연다
async function mcpEntry(req, env) {
  const deny = (sent) => reply({ error: 'invalid_token' }, 401, { 'www-authenticate': 'Bearer resource_metadata="' + metaUrl(req) + '", scope="read write"' + (sent ? ', error="invalid_token"' : '') });
  try { const t = token(req); return await mcp(req, { rpc: (name, args) => rpc(env, name, { p_token: t, ...args }), dropFiles: (names) => dropFiles(env, names), pack, Stop, reply, body: bodyOf }); }
  catch (e) { if (e instanceof Stop && e.status === 401) return deny(req.headers.has('authorization')); throw e; }
}

// parts: 주소를 / 로 나눈 것. parts[0] 은 'notepia', 또는 /.well-known/<이름>/notepia… 의 '.well-known'
export async function notepiaApi(req, env, parts) {
  if (req.method === 'OPTIONS') return reply(null, 204);
  try {
    const known = parts[0] === '.well-known' ? parts[1] : parts[1] === '.well-known' ? parts[2] : null;
    if (known) { const v = wellKnown(req, known); if (!v) throw new Stop(404, 'not_found', 'No such address.'); if (req.method !== 'GET') throw new Stop(405, 'method', 'Use GET.', { allow: 'GET' }); return reply(v); }
    const [, what, id, over] = parts, on = (m) => { if (!m.includes(req.method)) throw new Stop(405, 'method', 'Use ' + m.join(' or ') + '.', { allow: m.join(', ') }); };
    if (over !== undefined || (id !== undefined && what !== 'notes')) throw new Stop(404, 'not_found', 'No such address.');
    if (what === 'token' || what === 'revoke') { on(['POST']); return await oauth(req, env, what); }
    if (what === 'register') { on(['POST']); return await register(req, { rpc: (name, args) => rpc(env, name, args), reply, body: bodyOf }); }
    if (what === 'mcp') { on(['POST']); return await mcpEntry(req, env); }
    if (what === 'me') { on(['GET']); return reply(await rpc(env, 'me', { p_token: token(req) })); }
    if (what === 'notes') { on(id ? ['GET', 'PATCH'] : ['GET', 'POST']); return await notes(req, env, id); }
    throw new Stop(404, 'not_found', 'No such address.');
  } catch (e) {
    if (e instanceof Stop) return reply({ error: e.code, message: e.message }, e.status, e.extra);
    console.log(JSON.stringify({ notepia: 'fail', msg: String((e && e.message) || e).slice(0, 120) }));
    return reply({ error: 'unavailable', message: 'Try again in a moment.' }, 503, { 'retry-after': '5' });
  }
}
