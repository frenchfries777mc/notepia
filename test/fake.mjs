// 시험용 가짜 Supabase: 함수는 로컬 Postgres(test/db.sh keep)의 진짜 마이그레이션을 부르고, 로그인·저장소·실시간·AI 는 흉내만 낸다.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

export const SB = 'https://kebsbuvuutilitwlvxzv.supabase.co', AI = 'https://ff-ai.frenchfries777mc.workers.dev', CLIP = 'https://taloric-knowledge.frenchfries777mc.workers.dev/clip', PREVIEW = 'https://frenchfries777mc.github.io/notepia/preview.html';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sidOf = (auth) => { try { return JSON.parse(Buffer.from(String(auth).split('.')[1], 'base64url')).session_id || ''; } catch (e) { return ''; } };
const uidOf = (auth) => { try { return JSON.parse(Buffer.from(String(auth).split('.')[1], 'base64url')).sub || null; } catch (e) { return null; } };

export async function start() {
  const pool = new pg.Pool({ host: '/tmp', port: 54399, user: 'postgres', database: 'e2e', max: 8 });
  const as = async (uid, topic, fn, sid = '') => {
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query(`set local role ${uid ? 'authenticated' : 'anon'}`);
      await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('realtime.topic', $2, true), set_config('request.jwt.claims', $3, true)", [uid || '', topic || '', JSON.stringify({ session_id: sid })]);
      const r = await fn(c); await c.query('commit'); return r;
    } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
  };
  const socks = new Set(), files = new Map(), aiCalls = [];
  const cast = (topic, event, payload, except) => { for (const s of socks) if (s !== except && s.topics.has(topic)) s.ws.send(JSON.stringify([null, null, 'realtime:' + topic, 'broadcast', { type: 'broadcast', event, payload }])); };
  const lis = await pool.connect(); await lis.query('listen rt');
  lis.on('notification', (n) => { const m = JSON.parse(n.payload); cast(m.topic, m.event, m.payload); });

  const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2' };
  const site = { down: false, slow: 0, swap: new Map() };   // 화면 서버: 끊기, 늦추기, 파일 바꿔 두기
  const web = http.createServer(async (q, s) => {
    if (site.down) return q.socket.destroy();
    if (site.slow) await new Promise((r) => setTimeout(r, site.slow));
    const p = q.url.split('?')[0].replace(/^\/notepia\/?/, '') || 'index.html';
    try { const b = site.swap.get(p) || await readFile(new URL('../' + p, import.meta.url)); s.writeHead(200, { 'content-type': types[p.split('.').pop()] || 'application/octet-stream' }); s.end(b); } catch (e) { s.writeHead(404); s.end(); }
  }).listen(0);
  await new Promise((r) => web.once('listening', r));
  const url = `http://localhost:${web.address().port}/notepia/`;

  async function addUser(name, display) {
    const { rows: [u] } = await pool.query("insert into auth.users (email) values ($1) returning id", [name + '@frenchfries777.com']);
    await pool.query('insert into public.profiles values ($1, $2, $3)', [u.id, name, display]);
    return { id: u.id, name, display };
  }
  // 사용자(없으면 로그인 안 함)로 연 화면
  async function open(browser, user, opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR', permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: opts.sw ? 'allow' : 'block', ...opts });
    if (opts.noDevice) await ctx.addInitScript(() => { IDBFactory.prototype.open = () => { throw new Error('막힘'); }; });   // 기기에 둘 수 없는 브라우저
    const net = { down: false }, sid = Math.random().toString(36).slice(2);
    if (user) await ctx.addInitScript(([key, val]) => { try { if (!localStorage.getItem('t.out')) localStorage.setItem(key, val); } catch (e) { /* 끊겼을 때 브라우저가 보여 주는 오류 화면 */ } }, ['sb-kebsbuvuutilitwlvxzv-auth-token', JSON.stringify({ access_token: [b64u({ alg: 'HS256' }), b64u({ sub: user.id, exp: 4e9, role: 'authenticated', session_id: sid }), 'x'].join('.'), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4e9, user: { id: user.id, email: user.name + '@frenchfries777.com', user_metadata: {}, app_metadata: {}, aud: 'authenticated' } })]);
    await ctx.route(SB + '/**', async (route) => {
      const q = route.request(), u = new URL(q.url()), uid = uidOf(q.headers().authorization), sid = sidOf(q.headers().authorization), json = (body, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
      if (net.down) return route.abort();
      if (q.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
      const m = /^\/rest\/v1\/rpc\/(notepia_[a-z_]+)$/.exec(u.pathname);
      try {
        if (m && opts.noChat && m[1].startsWith('notepia_chat')) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
        if (m && opts.noShelf && m[1] === 'notepia_shelf') return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
        if (m && opts.noLock && /^notepia_(un|re)?lock/.test(m[1])) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
        if (m && opts.noApps && m[1].startsWith('notepia_app')) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
        if (m && opts.noTexts && m[1].startsWith('notepia_text')) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
        if (m && opts.noComments && m[1].startsWith('notepia_comment')) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
        if (m && opts.noVersions && m[1].startsWith('notepia_version')) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
        if (m) { const a = q.postDataJSON() || {}, k = Object.keys(a); return json(await as(uid, '', async (c) => (await c.query(`select public.${m[1]}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as v`, Object.values(a).map((x) => (Array.isArray(x) ? JSON.stringify(x) : x)))).rows[0].v, sid)); }
        if (u.pathname === '/rest/v1/profiles') return json((await pool.query('select username, display_name from profiles where id = $1', [u.searchParams.get('id').slice(3)])).rows[0] || null);
        if (u.pathname.startsWith('/auth/v1/')) return json({});
        const f = /^\/storage\/v1\/object\/(sign\/|authenticated\/)?notepia\/(.+)$/.exec(u.pathname);
        if (f && q.method() === 'POST' && !f[1]) {
          await as(uid, '', (c) => c.query("insert into storage.objects (bucket_id, name, owner_id) values ('notepia', $1, $2)", [f[2], uid]), sid);
          const raw = q.postDataBuffer(), at = raw.indexOf('\r\n\r\n', raw.indexOf('filename=')) + 4, end = raw.lastIndexOf('\r\n--');
          files.set(f[2], raw.subarray(at, end)); return json({ Id: '1', Key: 'notepia/' + f[2] });
        }
        if (f) {
          const ok = u.searchParams.get('token') === 't' || (await as(uid, '', (c) => c.query("select 1 from storage.objects where bucket_id = 'notepia' and name = $1", [f[2]]), sid)).rowCount;
          if (!ok) return json({ message: 'Object not found' }, 400);
          if (q.method() === 'POST') return json({ signedURL: `/object/sign/notepia/${f[2]}?token=t` });
          return route.fulfill({ status: 200, headers: cors, contentType: 'image/png', body: files.get(f[2]) });
        }
        if (u.pathname.startsWith('/storage/v1/object/')) return json([]);
        return json({}, 404);
      } catch (e) { return json({ message: e.message, code: e.code || 'P0001' }, 400); }
    });
    await ctx.routeWebSocket(/supabase\.co\/realtime/, (ws) => {
      const me = { ws, topics: new Set() }; socks.add(me); ws.onClose(() => socks.delete(me));
      ws.onMessage(async (d) => {
        if (typeof d !== 'string') {   // 커서: supabase-js 의 이진 꼴
          const [, jl, rl, tl, el, ml] = d; let o = 7 + jl + rl; const topic = d.subarray(o, o += tl).toString().replace('realtime:', ''), ev = d.subarray(o, o += el).toString();
          try { await as(user && user.id, topic, (c) => c.query("insert into realtime.messages (topic, extension, event) values ($1, 'broadcast', $2)", [topic, ev]), sid); cast(topic, ev, JSON.parse(d.subarray(o + ml)), me); } catch (e) { /* 권한 없음 */ }
          return;
        }
        const [jr, ref, t, ev] = JSON.parse(d), topic = t.replace('realtime:', ''), ack = (status) => ws.send(JSON.stringify([jr, ref, t, 'phx_reply', { status, response: status === 'ok' ? { postgres_changes: [] } : { reason: 'Unauthorized' } }]));
        if (ev === 'phx_join') {
          const ok = (await as(user && user.id, topic, (c) => c.query("select notepia_role(notepia_uuid(substr($1, 9))) r", [topic]), sid)).rows[0].r;
          if (ok) me.topics.add(topic); ack(ok ? 'ok' : 'error');
        } else { if (ev === 'phx_leave') me.topics.delete(topic); ack('ok'); }
      });
    });
    await ctx.route(AI + '/**', async (route) => {
      const q = route.request();
      if (q.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
      if (q.method() === 'GET') return route.fulfill({ status: 200, headers: cors, json: { on: true, me: { left: opts.left ?? 0.8 } } });
      const b = q.postDataJSON(); aiCalls.push(b);
      // 진짜 서버(ff-ai)의 한도 그대로. 여기서 봐주면 시험은 지나가고 실제로는 AI 가 통째로 멈춘다(2026-12-27 에 그랬다)
      const no = b.task !== 'free.ask' ? null : q.postDataBuffer().length > 38000 ? [413, 'big'] : !b.prompt || !b.prompt.trim() || b.prompt.length > 30000 || (b.system || '').length > 6000 ? [400, 'bad'] : null;
      if (no) { console.error('   AI 한도를 넘음', no[1], 'system', (b.system || '').length, 'prompt', b.prompt.length); return route.fulfill({ status: no[0], headers: cors, json: { error: no[1] } }); }
      const text = opts.ai ? await opts.ai(b) : '**답**이에요';
      if (text && text.err) return route.fulfill({ status: 429, headers: cors, json: { error: text.err } });
      return route.fulfill({ status: 200, headers: cors, contentType: 'text/event-stream', body: text.match(/[\s\S]{1,12}/g).map((t) => 'data: ' + JSON.stringify({ t }) + '\n\n').join('') + 'data: ' + JSON.stringify({ done: 1, stop: opts.stop || 'end_turn', q: { left: 0.75 } }) + '\n\n' });
    });
    await ctx.route(PREVIEW, async (route) => (net.down || opts.noPreview ? route.abort() : route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: await readFile(new URL('../preview.html', import.meta.url)) })));
    await ctx.route(CLIP, async (route) => {   // opts.clip(주소) → { body, type, url } 또는 { error }
      const q = route.request(); if (q.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
      const r = uidOf(q.headers().authorization) ? await opts.clip(q.postDataJSON().url) : { error: 'login' };
      return r.error ? route.fulfill({ status: 422, headers: cors, json: { error: r.error } }) : route.fulfill({ status: 200, contentType: 'application/octet-stream', headers: { ...cors, 'x-page-url': r.url || q.postDataJSON().url, 'x-page-type': r.type || 'text/html; charset=utf-8' }, body: r.body });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(8000); page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
    return { page, ctx, net };
  }
  return { url, site, pool, addUser, open, aiCalls, as, stop: async () => { lis.release(true); web.close(); await pool.end(); } };
}
