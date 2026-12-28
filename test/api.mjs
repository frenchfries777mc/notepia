// 연결된 앱의 메모 API 를 진짜 DB(test/db.sh keep)에 대고 처음부터 끝까지. node test/api.mjs [다른 주소로 띄운 Worker]
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import { notepiaApi } from '../server/api.js';

const pool = new pg.Pool({ host: '/tmp', port: 54399, user: 'postgres', database: 'e2e', max: 6 });
// PostgREST 흉내: 서비스 키로 온 함수 호출을 service_role 로 부른다
const run = async (role, uid, name, args) => {
  const c = await pool.connect();
  try {
    await c.query('begin'); await c.query('set local role ' + role); await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || '']);
    const k = Object.keys(args), r = await c.query(`select public.${name}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as v`, k.map((x) => (args[x] && typeof args[x] === 'object' ? JSON.stringify(args[x]) : args[x])));
    await c.query('commit'); return r.rows[0].v;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
};
export const db = http.createServer(async (q, s) => {
  let b = ''; for await (const x of q) b += x;
  const send = (status, v) => { s.writeHead(status, { 'content-type': 'application/json' }); s.end(v === undefined ? '' : JSON.stringify(v)); };
  if (q.headers.authorization !== 'Bearer service') return send(401, { message: 'key' });
  try { send(200, await run('service_role', '', q.url.split('/').pop(), JSON.parse(b))); } catch (e) { send(400, { code: e.code, message: e.message }); }
});
const base = process.argv[2] || 'http://api.test';
await new Promise((r) => db.listen(process.argv[2] ? 54398 : 0, '127.0.0.1', r));
const env = { SUPABASE_URL: 'http://127.0.0.1:' + db.address().port, SUPABASE_SERVICE_KEY: 'service' };
const call = async (method, path, { token, body, form, headers } = {}) => {
  const init = { method, headers: { ...(token && { authorization: 'Bearer ' + token }), ...(body !== undefined && { 'content-type': 'application/json' }), ...headers }, body: form ? new URLSearchParams(form) : body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) };
  const req = new Request(base + '/notepia' + path, init), r = process.argv[2] ? await fetch(req) : await notepiaApi(req, env, new URL(req.url).pathname.split('/').filter(Boolean));
  const t = await r.text(); assert.equal(r.headers.get('access-control-allow-origin'), '*'); return { status: r.status, headers: r.headers, ...(t && { body: JSON.parse(t) }) };
};

const uid = async (n) => { const { rows: [u] } = await pool.query('insert into auth.users (email) values ($1) returning id', [n + randomBytes(4).toString('hex')]); await pool.query('insert into public.profiles values ($1, $2, $3)', [u.id, n + u.id.slice(0, 8), n]); return u.id; };
const maker = await uid('민서'), user = await uid('도윤'), as = (who, name, args = {}) => run('authenticated', who, name, args);
const cb = 'https://card.example/cb', app = await as(maker, 'notepia_app_save', { p_app: null, p_name: '단어 카드', p_about: '', p_home: 'https://card.example', p_redirects: [cb], p_write: true });
const web = await as(maker, 'notepia_app_save', { p_app: null, p_name: '서버 앱', p_about: '', p_home: 'https://card.example', p_redirects: [cb], p_write: true, p_server: true });
const verifier = randomBytes(32).toString('base64url'), challenge = createHash('sha256').update(verifier).digest('base64url');
const allow = (id, write, ch = challenge) => as(user, 'notepia_app_allow', { p_app: id, p_redirect: cb, p_write: write, p_challenge: ch });

// 토큰 받기
let r = await call('POST', '/token', { form: { grant_type: 'authorization_code', client_id: app.id, code: await allow(app.id, true), redirect_uri: cb, code_verifier: verifier } });
assert.equal(r.status, 200); assert.equal(r.body.token_type, 'Bearer'); assert.equal(r.body.scope, 'read write'); assert.equal(r.headers.get('cache-control'), 'no-store');
const token = r.body.access_token;
r = await call('POST', '/token', { form: { grant_type: 'refresh_token', client_id: app.id, refresh_token: r.body.refresh_token } }); assert.equal(r.status, 200); const line = r.body;
assert.deepEqual([(r = await call('POST', '/token', { form: { grant_type: 'authorization_code', client_id: app.id, code: 'x', redirect_uri: cb } })).status, r.body.error], [400, 'invalid_grant']);
assert.deepEqual([(r = await call('POST', '/token', { form: { grant_type: 'password', client_id: app.id } })).status, r.body.error], [400, 'unsupported_grant_type']);
assert.deepEqual([(r = await call('POST', '/token', { form: {} })).status, r.body.error], [401, 'invalid_client']);
r = await call('POST', '/token', { form: { grant_type: 'authorization_code', code: await allow(web.id, false, null), redirect_uri: cb }, headers: { authorization: 'Basic ' + btoa(web.id + ':' + web.new_secret) } });
assert.equal(r.status, 200); assert.equal(r.body.scope, 'read'); const reader = r.body.access_token;

// 메모
assert.equal((await call('OPTIONS', '/notes')).status, 204);
r = await call('GET', '/me', { token }); assert.equal(r.body.name, '도윤'); assert.ok(!JSON.stringify(r.body).includes(user));
r = await call('POST', '/notes', { token, body: { title: '영어 단어', markdown: '# 1과\n\n| 단어 | 뜻 |\n| --- | --- |\n| apple | 사과 |\n\n- [ ] 외우기' } }); assert.equal(r.status, 201); const id = r.body.id;
r = await call('GET', '/notes', { token }); assert.deepEqual(r.body.notes.map((n) => n.title), ['영어 단어']);
r = await call('GET', '/notes/' + id, { token }); assert.match(r.body.markdown, /\| apple \| 사과 *\|/); assert.equal(r.body.can_edit, true); const first = r.body;
r = await call('PATCH', '/notes/' + id, { token, body: { version: first.version, title: '영어', markdown: first.markdown.replace('[ ]', '[x]') } }); assert.equal(r.status, 200); assert.equal(r.body.title, '영어');
r = await call('PATCH', '/notes/' + id, { token, body: { version: first.version, markdown: '덮어쓰기' } }); assert.deepEqual([r.status, r.body.error], [409, 'changed']);
r = await call('PATCH', '/notes/' + id, { token, body: { markdown: '덮어쓰기' } }); assert.equal(r.status, 400);
r = await call('PATCH', '/notes/' + id, { token, body: { append: '덧붙인 줄' } }); assert.equal(r.status, 200);
r = await call('GET', '/notes/' + id, { token }); assert.match(r.body.markdown, /- \[x\] 외우기\n\n덧붙인 줄$/); assert.equal(r.body.title, '영어');
assert.equal((await as(user, 'notepia_versions', { p_note: id })).length, 1);   // 고치기 전 글이 이전 버전에 남는다
assert.equal((await call('GET', '/notes/' + id, { token: reader })).status, 200);
r = await call('PATCH', '/notes/' + id, { token: reader, body: { append: 'x' } }); assert.deepEqual([r.status, r.body.error], [403, 'insufficient_scope']);
r = await call('POST', '/notes', { token: reader, body: { title: 'x' } }); assert.equal(r.status, 403);

// 안 되는 것들
for (const [m, p, o, want] of [['GET', '/notes', {}, 401], ['GET', '/notes', { token: 'nta_' + '0'.repeat(64) }, 401], ['GET', '/notes', { token: 'eyJhbGciOi' }, 401], ['DELETE', '/notes/' + id, { token }, 405], ['GET', '/notes/1', { token }, 404], ['GET', '/notes/' + id.replace(/./g, (c) => (c === '-' ? c : '1')), { token }, 404], ['GET', '/versions', { token }, 404], ['GET', '/notes/' + id + '/x', { token }, 404], ['POST', '/notes', { token, body: '[' }, 400], ['POST', '/notes', { token, body: { markdown: 1 } }, 400], ['PATCH', '/notes/' + id, { token, body: {} }, 400], ['POST', '/notes', { token, body: { markdown: 'x'.repeat(1000001) } }, 413]]) assert.equal((await call(m, p, o)).status, want, m + p);
const other = await as(maker, 'notepia_create'); assert.equal((await call('GET', '/notes/' + other, { token })).status, 404);
await assert.rejects(run('service_role', '', 'notepia_api_discard', { p_token: token, p_note: id, p_title: '영어' }), /notepia_forbidden/);   // 지우기는 MCP 로 등록한 AI 앱만
r = await call('GET', '/notes', {}); assert.match(r.headers.get('www-authenticate'), /^Bearer/);
await call('POST', '/revoke', { form: { token: line.refresh_token } }); assert.equal((await call('GET', '/me', { token: line.access_token })).status, 401);
await as(user, 'notepia_app_unlink', { p_app: app.id }); await as(user, 'notepia_app_unlink', { p_app: web.id }); assert.equal((await call('GET', '/me', { token: reader })).status, 401);
console.log('api ok'); db.close(); await pool.end();
