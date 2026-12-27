-- MCP 시험: 스스로 등록하는 AI 앱, 여러 메모 한 번에 읽기. 하나라도 틀리면 멈춘다.
\set ON_ERROR_STOP on
create function pg_temp.login(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(p::text, ''), false) $$;
create function pg_temp.fails(q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then if sqlerrm like '%' || want || '%' then return; end if; raise exception 'wrong error for [%]: %', q, sqlerrm; end;
  raise exception 'should have failed: %', q;
end $$;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'a@x'), ('00000000-0000-0000-0000-0000000000f2', 'b@x');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000f1', 'mcpa', '가'), ('00000000-0000-0000-0000-0000000000f2', 'mcpb', '나');
\set A '''00000000-0000-0000-0000-0000000000f1'''
\set B '''00000000-0000-0000-0000-0000000000f2'''

-- 등록: 같은 앱은 한 줄, 내 컴퓨터 주소는 포트를 빼고 견준다, 쓸 수 없는 주소는 뺀다
do $$ declare r jsonb := public.notepia_api_client('Claude ✓', '["https://claude.ai/api/mcp/auth_callback"]'); l jsonb; begin
  assert r ->> 'id' ~ '^ntm_[0-9a-f]{40}$' and r ->> 'name' = 'Claude', r::text; perform set_config('t.c', r ->> 'id', false);
  assert public.notepia_api_client('Claude', '["https://claude.ai/api/mcp/auth_callback"]') ->> 'id' = r ->> 'id';
  assert public.notepia_api_client('Claude', '["https://evil.example/cb"]') ->> 'id' <> r ->> 'id', '주소가 다르면 다른 앱';
  l := public.notepia_api_client('CLI', '["http://localhost:4000/cb", "javascript:alert(1)", "http://127.0.0.1:4000/cb"]');
  assert jsonb_array_length(l -> 'redirects') = 2 and l ->> 'id' = public.notepia_api_client('CLI', '["http://127.0.0.1:5000/cb", "http://localhost:5000/cb"]') ->> 'id', l::text;
  assert public.notepia_api_client('x', '["javascript:alert(1)"]') ->> 'error' = 'invalid_redirect_uri'; assert public.notepia_api_client('x', '[]') ->> 'error' is not null; assert public.notepia_api_client('x', '"a"') ->> 'error' is not null; assert public.notepia_api_client('x', null) ->> 'error' is not null;
  assert public.notepia_api_client('', '["https://a.example/cb"]') ->> 'name' = 'MCP 앱';
end $$;
set role authenticated;
select pg_temp.login(:A);
select pg_temp.fails('select public.notepia_api_client(''x'', ''[]'')', 'permission denied');
select pg_temp.fails('select public.notepia_api_many(''x'', ''[]'')', 'permission denied');
select pg_temp.fails('select public.notepia_api_discard(''x'', gen_random_uuid(), '''')', 'permission denied');
-- 모든 앱에는 안 보이고, 연결한 사람의 연결된 앱에만 보인다. 아무도 못 고친다
do $$ begin assert not exists (select 1 from jsonb_array_elements(public.notepia_apps() -> 'items') x where x ->> 'id' like 'ntm%'); assert not (public.notepia_app(current_setting('t.c')) ->> 'mine')::boolean; assert not public.notepia_app(current_setting('t.c')) ? 'redirects'; end $$;
select pg_temp.fails(format('select public.notepia_app_save(%L, ''훔침'', '''', ''https://b.example'', ''["https://b.example"]'', true)', current_setting('t.c')), 'no_app');
select pg_temp.fails(format('select public.notepia_app_drop(%L)', current_setting('t.c')), 'no_app');
select pg_temp.fails(format('select public.notepia_app_prove(%L, ''a'', ''b'', ''m@x.kr'')', current_setting('t.c')), 'no_app');
select pg_temp.fails(format('select public.notepia_app_allow(%L, ''https://claude.ai/api/mcp/auth_callback'', true)', current_setting('t.c')), 'pkce');
select pg_temp.fails(format('select public.notepia_app_allow(%L, ''https://evil.example/cb'', true, repeat(''a'', 43))', current_setting('t.c')), 'redirect_unknown');
select set_config('t.code', public.notepia_app_allow(current_setting('t.c'), 'https://claude.ai/api/mcp/auth_callback', true, rtrim(translate(encode(sha256('v'), 'base64'), '+/', '-_'), '=')), false);
do $$ begin assert (public.notepia_apps('linked') ->> 'linked')::int = 1 and jsonb_array_length(public.notepia_apps('linked', 'claude') -> 'items') = 1; end $$;
select notepia_create() as n1 \gset
select notepia_push(:'n1', 'AAAA'), set_config('t.n1', :'n1', false);
select pg_temp.login(:B); select notepia_create() as n2 \gset
do $$ begin assert (public.notepia_apps('linked') ->> 'linked')::int = 0; end $$;
select notepia_settings(:'n2', true, 'edit'), set_config('t.n2', :'n2', false);
reset role; select pg_temp.login(null);
do $$ declare t text; r jsonb; begin
  t := public.notepia_api_token(current_setting('t.c'), null, 'authorization_code', current_setting('t.code'), 'https://claude.ai/api/mcp/auth_callback', 'v') ->> 'access_token'; assert t is not null;
  -- 남의 공개 메모, 없는 메모, 번호가 아닌 것은 조용히 빠진다
  r := public.notepia_api_many(t, jsonb_build_array('x', current_setting('t.n2'), gen_random_uuid(), current_setting('t.n1')));
  assert (r ->> 'next')::int = 4 and jsonb_array_length(r -> 'items') = 1 and r -> 'items' -> 0 ->> 'id' = current_setting('t.n1') and r -> 'items' -> 0 -> 'updates' = '["AAAA"]', r::text;
  perform pg_temp.fails(format('select public.notepia_api_many(%L, ''{}'')', t), 'notepia_bad'); perform pg_temp.fails('select public.notepia_api_many(''nta_x'', ''[]'')', 'notepia_token');
  -- 크면 끊고 이어 읽을 차례를 준다
  insert into public.notepia_updates (note_id, seq, user_id, data) select current_setting('t.n1')::uuid, 100, null, repeat('A', 6000004);
  r := public.notepia_api_many(t, jsonb_build_array(current_setting('t.n1'), current_setting('t.n1'))); assert (r ->> 'next')::int = 1, r ->> 'next';
end $$;
-- 아무도 허용하지 않은 옛 등록은 다음 등록 때 지워지고, 연결된 것은 남는다
update public.notepia_apps set created_at = now() - interval '8 days' where owner_id is null;
do $$ begin perform public.notepia_api_client('새 앱', '["https://new.example/cb"]'); assert (select count(*) from public.notepia_apps where owner_id is null) = 2; assert exists (select 1 from public.notepia_apps where id = current_setting('t.c')); end $$;
delete from auth.users where id::text like '%0000000000f_'; delete from public.notepia_apps where owner_id is null;
\echo SQL_OK mcp
