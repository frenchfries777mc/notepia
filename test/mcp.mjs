// MCP 를 진짜 DB(test/db.sh keep)에 대고 처음부터 끝까지: 등록, 허용, 토큰, 도구. node test/mcp.mjs [띄워 둘 포트]
// 포트를 주면 시험 대신 서버로 떠 있는다. 진짜 MCP 클라이언트로 붙여 볼 때 쓴다(허용은 GET /allow?<connect.html 의 인자> 가 대신 누른다).
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import { notepiaApi } from '../server/api.js';

const pool = new pg.Pool({ host: '/tmp', port: 54399, user: 'postgres', database: 'e2e', max: 6 });
const run = async (role, uid, name, args) => {
  const c = await pool.connect();
  try {
    await c.query('begin'); await c.query('set local role ' + role); await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid || '']);
    const k = Object.keys(args), r = await c.query(`select public.${name}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as v`, k.map((x) => (args[x] && typeof args[x] === 'object' ? JSON.stringify(args[x]) : args[x])));
    await c.query('commit'); return r.rows[0].v;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
};
let broken = false, missing = ''; const drops = [];
const real = globalThis.fetch, env = { SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_KEY: 'service' };
globalThis.fetch = async (url, i) => {
  if (!String(url).startsWith(env.SUPABASE_URL)) return real(url, i);
  if (i.method === 'DELETE') { drops.push([String(url), i.headers.apikey, JSON.parse(i.body).prefixes]); return new Response('[]', { status: broken ? 500 : 200 }); }
  if (missing && String(url).endsWith(missing)) return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }), { status: 404 });
  try { return new Response(JSON.stringify((await run('service_role', '', String(url).split('/').pop(), JSON.parse(i.body))) ?? null)); } catch (e) { return new Response(JSON.stringify({ code: e.code, message: e.message }), { status: 400 }); }
};
const uid = async (n) => { const { rows: [u] } = await pool.query('insert into auth.users (email) values ($1) returning id', [n + randomBytes(4).toString('hex')]); await pool.query('insert into public.profiles values ($1, $2, $3)', [u.id, n + u.id.slice(0, 8), n]); return u.id; };
const user = await uid('도윤'), other = await uid('민서'), as = (who, name, args = {}) => run('authenticated', who, name, args);
const send = (req) => notepiaApi(req, env, new URL(req.url).pathname.split('/').filter(Boolean));

if (process.argv[2]) {
  http.createServer(async (q, s) => {
    let b = ''; for await (const x of q) b += x; const u = new URL(q.url, 'http://' + q.headers.host);
    if (u.pathname === '/allow') { const p = u.searchParams, back = new URL(p.get('redirect_uri')); back.searchParams.set('code', await as(user, 'notepia_app_allow', { p_app: p.get('client_id'), p_redirect: p.get('redirect_uri'), p_write: true, p_challenge: p.get('code_challenge') })); if (p.get('state')) back.searchParams.set('state', p.get('state')); back.searchParams.set('iss', u.origin + '/notepia'); s.writeHead(302, { location: back.href }); return s.end(); }
    const r = await send(new Request(u, { method: q.method, headers: q.headers, ...(b && { body: b }) })); console.log(q.method, u.pathname, r.status, q.headers['mcp-protocol-version'] || '', b.slice(0, 90)); s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(await r.text());
  }).listen(+process.argv[2]); console.log('떠 있음 ' + process.argv[2]);
} else {
  const O = 'https://api.test', call = async (path, init) => { const r = await send(new Request(O + path, init)), t = await r.text(); assert.equal(r.headers.get('access-control-allow-origin'), '*'); return { status: r.status, headers: r.headers, body: t ? JSON.parse(t) : null }; };
  const post = (path, body, headers) => call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

  // 토큰 없이 부르면 로그인 길을 알려 주고, 그 길을 따라가면 등록과 허용까지 된다
  let r = await post('/notepia/mcp', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }); assert.equal(r.status, 401);
  const meta = /resource_metadata="([^"]+)"/.exec(r.headers.get('www-authenticate'))[1]; assert.doesNotMatch(r.headers.get('www-authenticate'), /error=/);
  r = await call(new URL(meta).pathname); assert.equal(r.body.resource, O + '/notepia/mcp'); const issuer = r.body.authorization_servers[0];
  r = await call('/.well-known/oauth-authorization-server' + new URL(issuer).pathname); const as1 = r.body; assert.equal(as1.issuer, issuer); assert.deepEqual(as1.code_challenge_methods_supported, ['S256']);
  assert.deepEqual((await call('/notepia/.well-known/openid-configuration')).body, as1); assert.equal((await call('/.well-known/x/notepia')).status, 404);
  const cb = 'https://claude.ai/api/mcp/auth_callback';
  r = await post('/notepia/register', { client_name: 'Claude', redirect_uris: [cb], token_endpoint_auth_method: 'none' }); assert.equal(r.status, 201); const client = r.body.client_id; assert.match(client, /^ntm_/); assert.equal(r.body.token_endpoint_auth_method, 'none');
  assert.equal((await post('/notepia/register', { redirect_uris: ['javascript:alert(1)'] })).body.error, 'invalid_redirect_uri'); assert.equal((await post('/notepia/register', '[')).status, 400); assert.equal((await post('/notepia/register', { redirect_uris: [cb, 1, null], client_name: 'a\0b' })).status, 201);
  const login = async (write) => { const v = randomBytes(32).toString('base64url'), code = await as(user, 'notepia_app_allow', { p_app: client, p_redirect: cb, p_write: write, p_challenge: createHash('sha256').update(v).digest('base64url') }); const t = await call('/notepia/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: client, code, redirect_uri: cb, code_verifier: v, resource: O + '/notepia/mcp' }) }); assert.equal(t.status, 200); return t.body; };
  let token = (await login(true)).access_token;

  // 옛 규격
  let n = 0; const auth = () => ({ authorization: 'Bearer ' + token });
  // 짧은 주소: Worker 가 앞에 notepia 를 붙여 넘긴다. 자기 주소를 알리고, 로그인은 API 주소로 보내고, 그 토큰으로 똑같이 쓴다
  const site = (path, parts, init) => notepiaApi(new Request('https://notepia.frenchfries777.com' + path, init), env, parts), known = ['.well-known', 'oauth-protected-resource', 'notepia'];
  r = await site('/mcp', ['notepia', 'mcp'], { method: 'POST', body: '{}' }); assert.equal(r.status, 401); assert.ok(r.headers.get('www-authenticate').includes('"https://notepia.frenchfries777.com/.well-known/oauth-protected-resource/mcp"'));
  r = await (await site('/.well-known/oauth-protected-resource/mcp', [...known, 'mcp'])).json(); assert.deepEqual([r.resource, r.authorization_servers], ['https://notepia.frenchfries777.com/mcp', ['https://taloric-knowledge.frenchfries777mc.workers.dev/notepia']]);
  r = await site('/mcp', ['notepia', 'mcp'], { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) }); assert.equal((await r.json()).result.tools.length, 7);
  const old = (method, params, h) => post('/notepia/mcp', { jsonrpc: '2.0', id: ++n, method, params }, { ...auth(), ...h });
  r = await old('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } }); assert.equal(r.body.result.protocolVersion, '2025-06-18'); assert.ok(r.body.result.instructions); assert.equal(r.body.result.resultType, undefined);
  assert.equal((await old('initialize', { protocolVersion: '1999-01-01' })).body.result.protocolVersion, '2025-11-25');
  r = await post('/notepia/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' }, auth()); assert.deepEqual([r.status, r.body], [202, null]);
  r = await old('tools/list', {}, { 'mcp-protocol-version': '2025-06-18' }); assert.deepEqual(r.body.result.tools.map((t) => t.name), ['search_notes', 'read_note', 'create_note', 'append_to_note', 'edit_note', 'rewrite_note', 'delete_note']);
  assert.deepEqual((await old('ping')).body.result, {}); r = await old('nope'); assert.deepEqual([r.status, r.body.error.code], [200, -32601]);
  assert.equal((await call('/notepia/mcp', { headers: auth() })).status, 405); assert.equal((await call('/notepia/mcp', { method: 'OPTIONS' })).status, 204);
  assert.equal((await post('/notepia/mcp', '{', auth())).body.error.code, -32700); assert.equal((await post('/notepia/mcp', [], auth())).status, 400);

  // 새 규격: 요청마다 버전이 있고 머리글이 본문과 같아야 한다
  const V = '2026-07-28', now = (method, params = {}, h = {}) => post('/notepia/mcp', { jsonrpc: '2.0', id: ++n, method, params: { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': V, 'io.modelcontextprotocol/clientCapabilities': {} } } }, { ...auth(), 'mcp-protocol-version': V, 'mcp-method': method, ...(params.name && { 'mcp-name': params.name }), ...h });
  r = await now('server/discover'); assert.ok(r.body.result.supportedVersions.includes(V)); assert.equal(r.body.result.resultType, 'complete'); assert.equal(r.body.result._meta['io.modelcontextprotocol/serverInfo'].name, 'notepia');
  r = await now('tools/list'); assert.equal(r.body.result.cacheScope, 'public'); assert.ok(r.body.result.ttlMs > 0);
  for (const h of [{ 'mcp-method': 'ping' }, { 'mcp-protocol-version': '2025-11-25' }, { 'mcp-name': 'read_note' }]) { r = await now('tools/call', { name: 'search_notes', arguments: {} }, h); assert.deepEqual([r.status, r.body.error.code], [400, -32020], JSON.stringify(h)); }
  assert.equal((await now('tools/call', { name: 'search_notes', arguments: {} }, { 'mcp-name': '=?base64?' + btoa('search_notes') + '?=' })).status, 200);
  r = await post('/notepia/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } } }, { ...auth(), 'mcp-protocol-version': '2099-01-01' }); assert.deepEqual([r.status, r.body.error.code], [400, -32022]); assert.ok(r.body.error.data.supported.includes(V));
  r = await now('ping'); assert.deepEqual([r.status, r.body.error.code], [404, -32601]);

  // 도구
  const use = async (name, args) => { const x = await now('tools/call', { name, arguments: args }); assert.equal(x.status, 200, JSON.stringify(x.body)); return { bad: !!x.body.result.isError, text: x.body.result.content[0].text }; };
  const good = async (name, args) => { const x = await use(name, args); assert.equal(x.bad, false, x.text); return x.text; }, bad = async (name, args, want) => { const x = await use(name, args); assert.equal(x.bad, true, x.text); assert.match(x.text, want); };
  assert.match(await good('search_notes', {}), /no notes/);
  const id = /note_id: (\S+)/.exec(await good('create_note', { title: '주간 회의', markdown: '# 할 일\n\n- [ ] 서버 점검\n- [ ] 발표 $& 준비\n\n| 이름 | 역할 |\n| --- | --- |\n| 민서 | 디자인 |' }))[1];
  await good('create_note', { title: '장보기' });
  assert.match(await good('search_notes', {}), /2 of 2 notes[\s\S]*장보기[\s\S]*주간 회의/); assert.match(await good('search_notes', { query: '디자인 민서' }), /주간 회의[\s\S]*excerpt: .*민서/); assert.match(await good('search_notes', { query: '장보' }), /장보기/); assert.match(await good('search_notes', { query: '없는말' }), /No note/); assert.doesNotMatch(await good('search_notes', { limit: 1 }), /주간 회의/);
  let text = await good('read_note', { note_id: id }); assert.match(text, /- \[ \] 서버 점검/); assert.ok(text.includes('https://notepia.frenchfries777.com/#/n/' + id)); const version = +/version: (\d+)/.exec(text)[1];
  await good('edit_note', { note_id: id, title: '주간 회의록', edits: [{ old_text: '- [ ] 서버 점검', new_text: '- [x] 서버 점검' }, { old_text: '디자인', new_text: '개발 $1' }] });
  text = await good('read_note', { note_id: id }); assert.match(text, /title: 주간 회의록/); assert.match(text, /\[x\] 서버 점검/); assert.ok(text.includes('발표 $&amp; 준비')); await good('edit_note', { note_id: id, edits: [{ old_text: '발표 $& 준비', new_text: '발표 $& 연습' }] }); assert.match(await good('read_note', { note_id: id }), /발표 \$&amp; 연습/); assert.ok(text.includes('개발 $1'), text);
  assert.equal((await as(user, 'notepia_versions', { p_note: id })).length, 1);
  await bad('edit_note', { note_id: id, edits: [{ old_text: '발표', new_text: 'x' }, { old_text: '없는 글', new_text: 'x' }] }, /Edit 2.*Nothing was changed/); assert.match(await good('read_note', { note_id: id }), /발표/);
  await bad('edit_note', { note_id: id, edits: [{ old_text: '- [', new_text: 'x' }] }, /more than once/); await bad('edit_note', { note_id: id }, /edits or title/);
  await good('append_to_note', { note_id: id, markdown: '덧붙인 줄' }); await bad('rewrite_note', { note_id: id, version, markdown: 'x' }, /changed after/); assert.match(text = await good('read_note', { note_id: id }), /덧붙인 줄$/);
  await good('rewrite_note', { note_id: id, version: +/version: (\d+)/.exec(text)[1], markdown: '새 글' }); assert.match(await good('read_note', { note_id: id }), /---\n새 글$/);
  await bad('read_note', { note_id: 'x' }, /not a note id/); await bad('read_note', {}, /required/); await bad('read_note', { note_id: id, x: 1 }, /Unknown argument/); await bad('search_notes', { limit: 0 }, /limit is not valid/); await bad('edit_note', { note_id: id, edits: [null] }, /objects/);
  const theirs = await as(other, 'notepia_create'); await bad('read_note', { note_id: theirs }, /No such note/); assert.equal((await now('tools/call', { name: 'share_note', arguments: {} })).body.error.code, -32602);
  // 긴 메모는 나눠서. 이어 붙이면 빠진 글자가 없다
  const long = Array.from({ length: 4000 }, (_, i) => '줄 번호 ' + i + ' 입니다').join('\n\n'), lid = /note_id: (\S+)/.exec(await good('create_note', { title: '긴 글', markdown: long }))[1]; let got = '', at = 0;
  for (let i = 0; i < 9; i++) { const x = await good('read_note', { note_id: lid, offset: at }), m = /offset (\d+) for the rest/.exec(x); let part = x.slice(x.indexOf('\n---\n') + 5); if (m) part = part.slice(0, part.lastIndexOf('\n---\n')); got += part; if (!m) break; at = +m[1]; } assert.equal(got, long);
  assert.match(await good('search_notes', { query: '3999' }), /긴 글[\s\S]*excerpt: .*3999/);

  // 데이터베이스: 글에는 한 줄, 내용은 끝에 읽을 것으로. 글을 고쳐도 그대로 남고, 칸의 글도 찾아진다
  const Y = await import('yjs'), { build } = await import('../src/dbdata.js'), dbn = /note_id: (\S+)/.exec(await good('create_note', { title: '일정표', markdown: '앞 글' }))[1], cur = await as(user, 'notepia_pull', { p_note: dbn, p_after: 0 }), yd = new Y.Doc();
  for (const u of cur.updates) Y.applyUpdate(yd, Buffer.from(u, 'base64')); const sv = Y.encodeStateVector(yd), el = (n) => { const e = new Y.XmlElement(n.type); for (const [k, v] of Object.entries(n.attrs || {})) if (v != null) e.setAttribute(k, v); if (n.content) e.insert(0, n.content.map(el)); return e; };
  yd.getXmlFragment('default').insert(1, [el(build({ title: '여행', fields: [{ id: 'f1', name: '장소', type: 'text' }], views: [], rows: [{ id: 'r1', cells: { f1: '경복궁' } }] }))]); await as(user, 'notepia_push', { p_note: dbn, p_data: Buffer.from(Y.encodeStateAsUpdate(yd, sv)).toString('base64') });
  text = await good('read_note', { note_id: dbn }); assert.match(text, /\[데이터베이스: 여행\]\(notepia:block\/[\d-]+\)\n---\nDatabases[\s\S]*\| 장소 \|[\s\S]*\| 경복궁 \|/); await good('edit_note', { note_id: dbn, edits: [{ old_text: '앞 글', new_text: '고친 글' }] });
  text = await good('read_note', { note_id: dbn }); assert.match(text, /고친 글/); assert.match(text, /경복궁/); assert.match(await good('search_notes', { query: '경복궁' }), /일정표/);

  // 지우기: 주인만, 제목이 맞을 때만. 함께 보던 사람에게 알리고, 파일은 저장소에서 지운다
  const make = async (title) => /note_id: (\S+)/.exec(await good('create_note', { title, markdown: '지울 글' }))[1], there = async (x) => (await pool.query('select 1 from public.notepia_notes where id = $1', [x])).rowCount === 1;
  const gone = await make('지울  메모'), stay = await make('남을 메모'); for (const x of [gone, gone, stay]) await pool.query("insert into storage.objects (bucket_id, name) values ('notepia', $1)", [x + '/' + randomBytes(4).toString('hex') + '.png']);
  await bad('delete_note', { note_id: gone }, /title is required/); await bad('delete_note', { note_id: gone, title: '남을 메모' }, /does not match.*Nothing was deleted/); await bad('delete_note', { note_id: gone, title: '' }, /does not match/); assert.ok(await there(gone)); assert.equal(drops.length, 0);
  missing = 'delete'; await bad('delete_note', { note_id: gone, title: '지울 메모' }, /cannot do this yet/); missing = '';
  assert.equal(await good('delete_note', { note_id: gone, title: '지울 메모'.normalize('NFD') }), 'Deleted: 지울 메모'); assert.ok(!(await there(gone)) && await there(stay));
  assert.deepEqual([drops.length, drops[0][0], drops[0][1], drops[0][2].length], [1, 'http://db.test/storage/v1/object/notepia', 'service', 2]); assert.ok(drops[0][2].every((x) => x.startsWith(gone + '/')));
  assert.equal((await pool.query("select 1 from realtime.messages where topic = $1 and event = 'meta'", ['notepia:' + gone])).rowCount > 0, true);
  await bad('delete_note', { note_id: gone, title: '지울 메모' }, /No such note/); await bad('read_note', { note_id: gone }, /No such note/);
  await good('delete_note', { note_id: await make(''), title: '(no title)' }); assert.equal(drops.length, 1);
  broken = true; assert.match(await good('delete_note', { note_id: stay, title: '남을 메모' }), /^Deleted: 남을 메모\n.*could not be removed/); assert.equal(drops.length, 4); broken = false;
  // 함께 쓰는 사람은 고칠 수 있어도 못 지우고, 남의 공개 메모와 잠긴 메모는 없는 것으로 답한다
  await as(other, 'notepia_rename', { p_note: theirs, p_title: '남의 것' }); await bad('delete_note', { note_id: theirs, title: '남의 것' }, /No such note/);
  await pool.query("insert into public.notepia_members (note_id, user_id, role) values ($1, $2, 'edit')", [theirs, user]); await bad('delete_note', { note_id: theirs, title: '남의 것' }, /Only the owner/); assert.ok(await there(theirs));
  const shut = await make('잠글 메모'); await as(user, 'notepia_lock_password', { p_new: '1234567890' }); await as(user, 'notepia_lock', { p_note: shut }); await bad('delete_note', { note_id: shut, title: '잠글 메모' }, /No such note/); assert.ok(await there(shut));

  // 읽기만 허용, 연결 끊기
  token = (await login(false)).access_token; await bad('append_to_note', { note_id: id, markdown: 'x' }, /only read/); await bad('delete_note', { note_id: id, title: '주간 회의록' }, /only read/); assert.match(await good('read_note', { note_id: id }), /새 글/);
  await as(user, 'notepia_app_unlink', { p_app: client }); r = await now('tools/call', { name: 'search_notes', arguments: {} }); assert.equal(r.status, 401); assert.match(r.headers.get('www-authenticate'), /resource_metadata=.*error="invalid_token"/); assert.equal((await old('initialize', {})).status, 401);
  console.log('mcp ok'); await pool.end();
}
