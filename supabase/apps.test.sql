-- 커넥터 시험: 앱 만들기, 허용, 토큰, 메모 API, 인증. 하나라도 틀리면 멈춘다.
\set ON_ERROR_STOP on
create function pg_temp.login(p uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(p::text, ''), false) $$;
create function pg_temp.fails(q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm like '%' || want || '%' then return; end if;
    raise exception 'wrong error for [%]: %', q, sqlerrm;
  end;
  raise exception 'should have failed: %', q;
end $$;
create function pg_temp.challenge(v text) returns text language sql as $$ select rtrim(translate(encode(sha256(convert_to(v, 'UTF8')), 'base64'), '+/', '-_'), '=') $$;
create function pg_temp.app(n text, server boolean default false, urls jsonb default '["https://a.example/cb"]') returns jsonb language sql as $$ select public.notepia_app_save(null, n, '소개', 'https://a.example', urls, true, server) $$;
-- 서버(service_role)가 부른 것처럼. 끝나면 누가 로그인했는지 되돌린다(진짜에서는 거래마다 새로 시작한다)
create function pg_temp.api(q text) returns jsonb language plpgsql as $$
declare r jsonb; was text := current_setting('request.jwt.claim.sub', true); who text := current_user;
begin
  perform set_config('request.jwt.claim.sub', '', true); execute 'set local role service_role'; execute 'select ' || q into r;
  execute format('set local role %I', who); perform set_config('request.jwt.claim.sub', was, true); return r;
end $$;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'maker@x'), ('00000000-0000-0000-0000-0000000000e2', 'user@x'), ('00000000-0000-0000-0000-0000000000e3', 'admin@x');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000e1', 'maker', '민서 ✓'), ('00000000-0000-0000-0000-0000000000e2', 'user', '도윤'), ('00000000-0000-0000-0000-0000000000e3', 'admin', '관리자');
insert into public.taloric_admins values ('00000000-0000-0000-0000-0000000000e3');
\set M '''00000000-0000-0000-0000-0000000000e1'''
\set U '''00000000-0000-0000-0000-0000000000e2'''
\set J '''00000000-0000-0000-0000-0000000000e3'''
grant service_role to postgres;

-- 주소 거르기
do $$ declare x text; begin
  foreach x in array array['https://a.example/cb', 'https://a.example', 'https://a.example:8443/cb?x=1', 'http://localhost:3000/cb', 'http://127.0.0.1/cb', 'http://[::1]:5/cb', 'myapp://cb', 'com.example.app:/cb'] loop assert public.notepia_app_url_ok(x), x; end loop;
  foreach x in array array['', 'http://a.example/cb', 'https://a.example/cb#x', 'https://u:p@a.example/', 'https://a.example\@b.example/', 'javascript:alert(1)', 'javascript://%0aalert(1)', 'data:text/html,x', 'file:///etc/passwd', 'intent://x', 'ms-msdt:/id', 'https://a.example/ x', 'https://', '//a.example', 'http://localhost.evil.example/', 'JavaScript://x'] loop assert not public.notepia_app_url_ok(x), x; end loop;
  assert not public.notepia_app_url_ok(null);
  assert public.notepia_app_url_key('http://127.0.0.1:52001/cb') = public.notepia_app_url_key('http://127.0.0.1/cb'); assert public.notepia_app_url_key('https://a.example:1/cb') <> public.notepia_app_url_key('https://a.example/cb');
  assert public.notepia_app_text(E' 달력 ✓✅\u200b  앱\n') = '달력 앱';
end $$;

set role authenticated;
-- 만들기: 누구나, 바로
select pg_temp.login(:M);
select pg_temp.fails('select * from public.notepia_apps', 'permission denied');
select pg_temp.fails('select public.notepia_api_list(''x'')', 'permission denied');
select pg_temp.fails('select public.notepia_api_enter(''x'', false)', 'permission denied');
select pg_temp.fails('select pg_temp.app(''✓'')', 'notepia_bad');
select pg_temp.fails('select pg_temp.app(''앱'', false, ''["javascript:alert(1)"]'')', 'notepia_app_redirect');
select pg_temp.fails('select pg_temp.app(''앱'', false, ''[]'')', 'notepia_app_redirect');
select pg_temp.app('단어 카드 ✓') as p \gset
select pg_temp.app('서버 앱', true) as s \gset
select set_config('t.p', :'p'::jsonb ->> 'id', false), set_config('t.s', :'s'::jsonb ->> 'id', false), set_config('t.sec', :'s'::jsonb ->> 'new_secret', false);
do $$ declare a jsonb := public.notepia_app(current_setting('t.p')); begin
  assert a ->> 'name' = '단어 카드'; assert a ->> 'maker' = '민서', a ->> 'maker'; assert not (a ->> 'verified')::boolean; assert not (a ->> 'secret')::boolean; assert a -> 'redirects' = '["https://a.example/cb"]'; assert current_setting('t.sec') ~ '^nts_[0-9a-f]{64}$';
  assert public.notepia_app(current_setting('t.s')) ->> 'new_secret' is null; assert (public.notepia_apps('mine') ->> 'mine')::int = 2; end $$;

-- 남의 앱은 보이는 것만 보고 못 고친다
select pg_temp.login(:U);
do $$ declare a jsonb := public.notepia_app(current_setting('t.p')); begin
  assert not a ? 'redirects' and not a ? 'tester' and not a ? 'email' and not (a ->> 'mine')::boolean; assert jsonb_array_length(public.notepia_apps() -> 'items') = 2; assert jsonb_array_length(public.notepia_apps('all', '단어') -> 'items') = 1; assert public.notepia_apps() ->> 'asks' is null; assert public.notepia_app_waiting() = 0; end $$;
select pg_temp.fails(format('select public.notepia_app_save(%L, ''훔침'', '''', ''https://b.example'', ''["https://b.example"]'', true)', current_setting('t.p')), 'no_app');
select pg_temp.fails(format('select public.notepia_app_drop(%L)', current_setting('t.p')), 'no_app');
select pg_temp.fails(format('select public.notepia_app_secret(%L)', current_setting('t.s')), 'no_app');
select pg_temp.fails(format('select public.notepia_app_prove(%L, ''a'', ''b'', ''m@x.kr'')', current_setting('t.p')), 'no_app');
select pg_temp.fails('select public.notepia_apps(''asks'')', 'forbidden');
select pg_temp.fails(format('select public.notepia_app_decide(%L, 1, true)', current_setting('t.p')), 'forbidden');

-- 허용: 등록한 주소와 PKCE 가 맞아야 한다
select pg_temp.fails(format('select public.notepia_app_allow(%L, ''https://b.example/cb'', true, pg_temp.challenge(''v''))', current_setting('t.p')), 'redirect_unknown');
select pg_temp.fails(format('select public.notepia_app_allow(%L, ''https://a.example/cb'', true)', current_setting('t.p')), 'pkce');
select notepia_create() as n1 \gset
select notepia_rename(:'n1', '내 메모'), notepia_push(:'n1', 'AAAA');
select set_config('t.n1', :'n1', false), set_config('t.code', public.notepia_app_allow(current_setting('t.p'), 'https://a.example/cb', true, pg_temp.challenge('verifier-1')), false);
do $$ declare p text := current_setting('t.p'); c text := current_setting('t.code'); r jsonb; r2 jsonb; o jsonb; begin
  assert pg_temp.api(format('public.notepia_api_token(%L, null, ''authorization_code'', %L, ''https://a.example/cb'', ''틀림'')', p, c)) ->> 'error' = 'invalid_grant';
  assert pg_temp.api(format('public.notepia_api_token(%L, null, ''authorization_code'', %L, ''https://a.example/other'', ''verifier-1'')', p, c)) ->> 'error' = 'invalid_grant';
  assert pg_temp.api(format('public.notepia_api_token(%L, null, ''authorization_code'', %L, ''https://a.example/cb'', ''verifier-1'')', current_setting('t.s'), c)) ->> 'error' = 'invalid_client';
  r := pg_temp.api(format('public.notepia_api_token(%L, null, ''authorization_code'', %L, ''https://a.example/cb'', ''verifier-1'')', p, c));
  assert r ->> 'scope' = 'read write' and r ->> 'access_token' ~ '^nta_' and r ->> 'refresh_token' ~ '^ntr_', r::text; perform set_config('t.a', r ->> 'access_token', false), set_config('t.r', r ->> 'refresh_token', false);
  -- 메모 읽기, 만들기, 고치기
  o := pg_temp.api(format('public.notepia_api_list(%L)', r ->> 'access_token')); assert jsonb_array_length(o) = 1 and o -> 0 ->> 'title' = '내 메모', o::text;
  o := pg_temp.api(format('public.notepia_api_me(%L)', r ->> 'access_token')); assert o ->> 'name' = '도윤' and o ->> 'id' ~ '^[0-9a-f]{32}$' and position('0000-0000' in o::text) = 0;
  o := pg_temp.api(format('public.notepia_api_read(%L, %L)', r ->> 'access_token', current_setting('t.n1'))); assert o -> 'updates' = '["AAAA"]';
  o := pg_temp.api(format('public.notepia_api_new(%L, ''앱이 만든 메모'', ''BBBB'')', r ->> 'access_token')); assert o ->> 'title' = '앱이 만든 메모' and o ->> 'role' = 'owner';
  o := pg_temp.api(format('public.notepia_api_edit(%L, %L, ''새 제목'', ''CCCC'', ''{"type":"doc","content":[]}'')', r ->> 'access_token', current_setting('t.n1'))); assert o ->> 'title' = '새 제목';
  assert jsonb_array_length(public.notepia_versions(current_setting('t.n1')::uuid)) = 1; assert jsonb_array_length(public.notepia_list()) = 2;
  -- 새로 고침: 옛것이 바로 또 오면 봐주고, 늦게 오면 모두 거둔다
  r2 := pg_temp.api(format('public.notepia_api_token(%L, null, ''refresh_token'', p_refresh => %L)', p, r ->> 'refresh_token')); assert r2 ->> 'access_token' is not null;
  assert pg_temp.api(format('public.notepia_api_token(%L, null, ''refresh_token'', p_refresh => %L)', p, r ->> 'refresh_token')) ->> 'access_token' is not null;
  perform set_config('t.a2', r2 ->> 'access_token', false); end $$;
select pg_temp.fails(format('select pg_temp.api(''public.notepia_api_list(%L)'')', 'nta_x'), 'syntax');
select pg_temp.fails('select pg_temp.api(''public.notepia_api_list(''''nta_x'''')'')', 'notepia_token');
reset role; update public.notepia_app_tokens set spent_at = now() - interval '5 minutes' where spent_at is not null; set role authenticated;
do $$ begin assert pg_temp.api(format('public.notepia_api_token(%L, null, ''refresh_token'', p_refresh => %L)', current_setting('t.p'), current_setting('t.r'))) ->> 'error' = 'invalid_grant'; end $$;
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_list(%L)', current_setting('t.a2'))), 'notepia_token');

-- 남의 메모, 공개 메모, 지우는 중인 메모는 없는 것으로
select pg_temp.login(:M); select notepia_create() as n2 \gset
select notepia_settings(:'n2', true, 'edit'), set_config('t.n2', :'n2', false);
create function pg_temp.fresh(w boolean) returns text language plpgsql as $$
declare c text := public.notepia_app_allow(current_setting('t.p'), 'https://a.example/cb', w, pg_temp.challenge('v2')); begin
  return pg_temp.api(format('public.notepia_api_token(%L, null, ''authorization_code'', %L, ''https://a.example/cb'', ''v2'')', current_setting('t.p'), c)) ->> 'access_token'; end $$;
select pg_temp.login(:U); select set_config('t.a', pg_temp.fresh(true), false);
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_read(%L, %L)', current_setting('t.a'), :'n2')), 'not_found');
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_edit(%L, %L, ''x'')', current_setting('t.a'), :'n2')), 'not_found');
-- 열람으로 초대받은 메모는 읽기만
select pg_temp.login(:M); select notepia_invite(:'n2', 'user', 'view'); select pg_temp.login(:U);
do $$ begin assert pg_temp.api(format('public.notepia_api_read(%L, %L)', current_setting('t.a'), current_setting('t.n2'))) ->> 'role' = 'view'; end $$;
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_edit(%L, %L, ''x'')', current_setting('t.a'), :'n2')), 'forbidden');
select notepia_trash(:'n1', true);
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_read(%L, %L)', current_setting('t.a'), :'n1')), 'not_found');
select notepia_trash(:'n1', false);

-- 읽기만 허용하면 못 쓴다. 앱이 수정 권한을 내려도 바로 못 쓴다
select set_config('t.a', pg_temp.fresh(false), false);
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_new(%L, ''x'')', current_setting('t.a'))), 'notepia_scope');
-- 1분에 120번
reset role; update public.notepia_app_grants set hits = 120, win = now(); set role authenticated;
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_list(%L)', current_setting('t.a'))), 'notepia_slow');
reset role; update public.notepia_app_grants set win = now() - interval '2 minutes'; set role authenticated;
do $$ begin assert jsonb_array_length(pg_temp.api(format('public.notepia_api_list(%L)', current_setting('t.a')))) = 3; end $$;
-- 메모 잠금(notepia-lock.sql)이 있으면: 잠근 메모는 내가 화면에서 열어 둔 동안에도 앱에는 없는 것이다
select to_regprocedure('public.notepia_lock(uuid)') is not null as lock \gset
\if :lock
select set_config('t.a', pg_temp.fresh(true), false), set_config('t.n1', :'n1', false), set_config('request.jwt.claims', '{"session_id": "s1"}', false);
do $$ declare n uuid := current_setting('t.n1')::uuid; t text := current_setting('t.a'); c int; begin
  c := jsonb_array_length(pg_temp.api(format('public.notepia_api_list(%L)', t)));
  perform set_config('request.jwt.claims', '{"session_id": "s1"}', false);
  perform public.notepia_lock_password('비밀 1234'); perform public.notepia_lock(n);
  assert public.notepia_role(n) = 'owner', '화면에서는 열려 있음';
  assert jsonb_array_length(pg_temp.api(format('public.notepia_api_list(%L)', t))) = c - 1, '목록에서 빠짐';
  perform pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_read(%L, %L)', t, n)), 'not_found');
  perform pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_edit(%L, %L, ''x'')', t, n)), 'not_found');
end $$;
\echo LOCK_CHECKED
\endif
-- 연결을 끊으면 바로 끝
select public.notepia_app_unlink(current_setting('t.p'));
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_list(%L)', current_setting('t.a'))), 'notepia_token');

-- 서버 앱: 시크릿이 있어야 하고, 새로 만들면 옛것은 못 쓴다. 코드를 두 번 쓰면 받은 토큰도 거둔다
do $$ declare s text := current_setting('t.s'); c text := public.notepia_app_allow(s, 'https://a.example/cb', true); r jsonb; q text; begin
  q := format('public.notepia_api_token(%L, %%L, ''authorization_code'', %L, ''https://a.example/cb'')', s, c);
  assert pg_temp.api(format(q, 'nts_틀림')) ->> 'error' = 'invalid_client'; assert pg_temp.api(format(q, null)) ->> 'error' = 'invalid_client';
  r := pg_temp.api(format(q, current_setting('t.sec'))); assert r ->> 'access_token' is not null, r::text;
  assert pg_temp.api(format(q, current_setting('t.sec'))) ->> 'error' = 'invalid_grant'; perform set_config('t.a', r ->> 'access_token', false); end $$;
select pg_temp.fails(format('select pg_temp.api(%L)', format('public.notepia_api_list(%L)', current_setting('t.a'))), 'notepia_token');
select pg_temp.login(:M);
do $$ begin assert public.notepia_app_secret(current_setting('t.s')) <> current_setting('t.sec'); assert pg_temp.api(format('public.notepia_api_token(%L, %L, ''refresh_token'')', current_setting('t.s'), current_setting('t.sec'))) ->> 'error' = 'invalid_client'; end $$;

-- 인증: 신청하면 관리자에게만 보이고, 시험하는 사이 바뀌면 못 주고, 준 뒤에 바꾸면 풀린다
select pg_temp.fails(format('select public.notepia_app_prove(%L, ''a'', ''b'', ''이메일 아님'')', current_setting('t.p')), 'bad_email');
select public.notepia_app_prove(current_setting('t.p'), '하는 일', '시험 방법', 'maker@x.kr', 'tester / 1234');
select pg_temp.login(:J);
do $$ declare p text := current_setting('t.p'); a jsonb := public.notepia_app(p); begin
  assert public.notepia_app_waiting() = 1; assert a ->> 'tester' = 'tester / 1234' and a ->> 'how' = '시험 방법' and a ->> 'proof' = 'asked' and a ->> 'email' = 'maker@x.kr'; assert jsonb_array_length(public.notepia_apps('asks') -> 'items') = 1; perform set_config('t.rev', a ->> 'rev', false); end $$;
select pg_temp.fails(format('select public.notepia_app_decide(%L, 1, false, '' '')', current_setting('t.p')), 'notepia_bad');
select pg_temp.login(:M); select public.notepia_app_save(current_setting('t.p'), '단어 카드 2', '소개', 'https://a.example', '["https://a.example/cb"]', true);
select pg_temp.login(:J);
select pg_temp.fails(format('select public.notepia_app_decide(%L, %s, true)', current_setting('t.p'), current_setting('t.rev')), 'app_changed');
select public.notepia_app_decide(current_setting('t.p'), 2, false, '첫 줄이 지워져요');
select pg_temp.login(:M);
do $$ declare a jsonb := public.notepia_app(current_setting('t.p')); begin assert a ->> 'proof' = 'returned' and a ->> 'why' = '첫 줄이 지워져요' and a ->> 'tester' = ''; end $$;
select public.notepia_app_prove(current_setting('t.p'), '하는 일', '시험 방법', 'maker@x.kr');
select pg_temp.login(:J); select public.notepia_app_decide(current_setting('t.p'), 2, true);
select pg_temp.login(:U);
do $$ declare a jsonb := public.notepia_apps() -> 'items' -> 0; begin assert (a ->> 'verified')::boolean and a ->> 'name' = '단어 카드 2'; assert not public.notepia_app(current_setting('t.p')) ? 'why'; end $$;
select pg_temp.login(:M);
select public.notepia_app_save(current_setting('t.p'), '단어 카드 2', '소개', 'https://a.example', '["https://a.example/cb"]', true);
do $$ begin assert (public.notepia_app(current_setting('t.p')) ->> 'verified')::boolean; end $$;   -- 바뀐 것이 없으면 그대로
select public.notepia_app_save(current_setting('t.p'), '단어 카드 2', '소개', 'https://b.example', '["https://a.example/cb"]', true);
do $$ begin assert not (public.notepia_app(current_setting('t.p')) ->> 'verified')::boolean; end $$;
select public.notepia_app_drop(current_setting('t.p'));
select pg_temp.fails(format('select public.notepia_app(%L)', current_setting('t.p')), 'no_app');
set role anon; select pg_temp.fails('select public.notepia_apps()', 'permission denied');
reset role;
delete from auth.users where id::text like '%0000000000e_';
do $$ begin assert (select count(*) from public.notepia_apps) + (select count(*) from public.notepia_app_grants) + (select count(*) from public.notepia_app_codes) + (select count(*) from public.notepia_app_tokens) = 0; end $$;   -- 계정을 지우면 다 지워진다
\echo SQL_OK apps
