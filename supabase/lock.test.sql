-- 메모 잠금 시험. test/db.sh 가 돌린다.
\set ON_ERROR_STOP on
create function pg_temp.login(p uuid, s text default 's1') returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(p::text, ''), false), set_config('request.jwt.claims', json_build_object('session_id', s)::text, false) $$;
create function pg_temp.fails(q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm like '%' || want || '%' then return; end if;
    raise exception 'wrong error for [%]: %', q, sqlerrm;
  end;
  raise exception 'should have failed: %', q;
end $$;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a2', 'la@frenchfries777.com'), ('00000000-0000-0000-0000-0000000000b2', 'lb@frenchfries777.com');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000a2', 'la', 'la'), ('00000000-0000-0000-0000-0000000000b2', 'lb', 'lb');
\set A '''00000000-0000-0000-0000-0000000000a2'''
\set B '''00000000-0000-0000-0000-0000000000b2'''
set role authenticated; select pg_temp.login(:A);
select set_config('t.n', notepia_create()::text, false) as n \gset
select set_config('t.o', notepia_create()::text, false) as o \gset
select notepia_push(:'n', 'AAAA'); select notepia_version_save(:'n', '', '{"type":"doc"}', null, true); select notepia_invite(:'n', 'lb', 'edit');
insert into storage.objects (bucket_id, name, owner_id) values ('notepia', :'n' || '/00000000-0000-0000-0000-000000000001.png', :A);

-- 비밀번호가 있어야 잠근다
select pg_temp.fails(format('select notepia_lock(%L)', :'n'), 'no_password');
select pg_temp.fails('select notepia_lock_password(''123'')', 'bad_password'); select pg_temp.fails(format('select notepia_lock_password(%L)', repeat('가', 25)), 'bad_password');
do $$ begin assert notepia_lock_password('비밀 1234') ->> 'ok' = 'true'; end $$;
select pg_temp.fails('select notepia_lock_password(''abcd'')', 'has_password');
do $$ declare k text := notepia_lock(current_setting('t.n')::uuid); begin
  assert length(k) = 44; assert notepia_lock(current_setting('t.n')::uuid) = k, 'same key';
  assert notepia_lock_state() -> 'notes' = jsonb_build_array(current_setting('t.n')); assert not (notepia_lock_state()::text like '%' || k || '%'); assert notepia_role(current_setting('t.n')::uuid) = 'owner', '잠근 화면은 열려 있음'; end $$;

-- 다른 로그인과, 닫은 뒤에는 모든 길이 막힌다
create function pg_temp.shut() returns void language plpgsql as $$
declare n text := current_setting('t.n'); q text;
begin
  foreach q in array array['notepia_pull(%L, 0)', 'notepia_info(%L)', 'notepia_push(%L, ''AAAA'')', 'notepia_compact(%L, 1, ''AAAA'')', 'notepia_rename(%L, ''x'')', 'notepia_trash(%L, true)', 'notepia_delete(%L)', 'notepia_share_info(%L)', 'notepia_settings(%L, false, ''view'')',
    'notepia_invite(%L, ''lb'')', 'notepia_set_role(%L, ''00000000-0000-0000-0000-0000000000b2'', ''view'')', 'notepia_remove(%L, ''00000000-0000-0000-0000-0000000000b2'')', 'notepia_uninvite(%L, ''a@b.co'')', 'notepia_versions(%L)', 'notepia_version(%L, gen_random_uuid())', 'notepia_version_save(%L, '''', ''{"type":"doc"}'')', 'notepia_lock_off(%L)', 'notepia_lock(%L)'] loop
    perform pg_temp.fails(format('select ' || q, n), 'notepia_locked'); end loop;
  perform pg_temp.fails(format('select notepia_chat(%L)', n), 'notepia_not_found');
  assert notepia_role(n::uuid) is null; assert not notepia_can_upload(n || '/00000000-0000-0000-0000-000000000002.png');
  assert not exists (select 1 from storage.objects where name like n || '%'), 'file';
  assert not notepia_lock_keep(n::uuid), '닫힌 것은 늘릴 수 없음';
end $$;
select pg_temp.login(:A, 's2'); select pg_temp.shut();
select pg_temp.login(:A); do $$ begin assert notepia_pull(current_setting('t.n')::uuid, 0) ->> 'seq' = '1'; assert exists (select 1 from storage.objects where name like current_setting('t.n') || '%'); assert notepia_lock_keep(current_setting('t.n')::uuid); end $$;
select notepia_relock(:'n'); select pg_temp.shut();
do $$ begin assert notepia_role(current_setting('t.o')::uuid) = 'owner'; assert (select count(*) from jsonb_array_elements(notepia_list())) = 2, '목록에는 있음'; end $$;
select notepia_star(:'n', true);

-- 함께 쓰는 사람은 그대로, 비밀번호는 사람마다 따로
select pg_temp.login(:B); do $$ begin assert notepia_role(current_setting('t.n')::uuid) = 'edit'; assert notepia_lock_state() ->> 'set' = 'false'; end $$;
select pg_temp.fails(format('select notepia_unlock(%L, ''비밀 1234'')', :'n'), 'no_password'); select notepia_lock_password('bbbb'); do $$ begin assert (notepia_unlock(current_setting('t.n')::uuid, 'bbbb') ->> 'key') is null; end $$;

-- 열기는 그 메모만, 그 로그인만
select pg_temp.login(:A); select notepia_lock(:'o'); select notepia_relock(:'o');
do $$ declare r jsonb; begin
  assert notepia_unlock(current_setting('t.n')::uuid, '틀림') = '{"ok": false, "wait": 0}'; assert notepia_unlock(current_setting('t.n')::uuid) ->> 'ok' = 'false'; assert notepia_role(current_setting('t.n')::uuid) is null;
  r := notepia_unlock(current_setting('t.n')::uuid, '비밀 1234'); assert r ->> 'ok' = 'true' and length(r ->> 'key') = 44; assert notepia_role(current_setting('t.n')::uuid) = 'owner'; assert notepia_role(current_setting('t.o')::uuid) is null; end $$;
select pg_temp.login(:A, 's2'); select pg_temp.shut(); select pg_temp.login(:A);
-- 잠근 메모는 공개할 수 없고, 공개 메모는 잠글 수 없다
select pg_temp.fails(format('select notepia_settings(%L, true, ''view'')', :'n'), 'lock_public'); select notepia_settings(:'n', false, 'edit');
-- 3분이 지나면 닫힌다
reset role; update notepia_unlocks set until = now() - interval '1 second'; set role authenticated; select pg_temp.shut();

-- 다섯 번 틀리면 맞는 비밀번호도 기다려야 하고, 지문은 된다
select notepia_lock_key('cred1', repeat('s', 44), '비밀 1234');
do $$ declare r jsonb; n uuid := current_setting('t.n')::uuid; begin
  assert notepia_lock_key('cred2', repeat('z', 44), 'x') ->> 'ok' = 'false'; assert jsonb_array_length(notepia_lock_state() -> 'keys') = 1;
  for i in 2..4 loop assert notepia_unlock(n, 'x') = '{"ok": false, "wait": 0}', i::text; end loop; assert notepia_unlock(n, 'x') ->> 'wait' = '60';
  r := notepia_unlock(n, '비밀 1234'); assert r ->> 'ok' = 'false' and (r ->> 'wait')::int between 1 and 60; assert notepia_unlock(n, null, repeat('x', 44)) ->> 'ok' = 'false';
  assert notepia_role(n) is null; end $$;
reset role; update notepia_lockers set wait_until = now() where user_id = :A; set role authenticated; do $$ begin assert notepia_unlock(current_setting('t.n')::uuid, 'x') ->> 'wait' = '120'; end $$;
do $$ begin assert notepia_unlock(current_setting('t.n')::uuid, null, repeat('s', 44)) ->> 'ok' = 'true'; perform notepia_relock(current_setting('t.n')::uuid); assert notepia_unlock(current_setting('t.n')::uuid, '비밀 1234') ->> 'ok' = 'true', '지문으로 열면 기다림도 풀림'; end $$;

-- 바꾸기와 잊었을 때
do $$ declare n uuid := current_setting('t.n')::uuid; t timestamptz; begin
  assert notepia_lock_password('새 비밀', '틀림') ->> 'ok' = 'false'; assert notepia_lock_password('새 비밀', '비밀 1234') ->> 'ok' = 'true'; assert notepia_unlock(n, '비밀 1234') ->> 'ok' = 'false'; assert notepia_unlock(n, null, repeat('s', 44)) ->> 'ok' = 'true', '지문은 그대로';
  t := notepia_lock_forgot(); assert t > now() + interval '23 hours' and notepia_lock_forgot() = t; assert notepia_unlock(n, '새 비밀') ->> 'ok' = 'true'; assert notepia_lock_state() ->> 'reset_at' is null, '열면 취소'; perform notepia_lock_forgot(); end $$;
select pg_temp.fails('select notepia_lock_password(''훔친 비밀'')', 'has_password');
reset role; update notepia_lockers set reset_at = now() - interval '1 second' where user_id = :A; set role authenticated;
do $$ begin assert notepia_lock_password('하루 뒤') ->> 'ok' = 'true'; assert notepia_lock_state() -> 'keys' = '[]'; assert notepia_unlock(current_setting('t.n')::uuid, '하루 뒤') ->> 'ok' = 'true'; end $$;

-- 잠금 없애기, 표는 직접 못 봄, 로그인 없이는 못 부름
select notepia_lock_off(:'n'); select notepia_relock(:'n'); do $$ begin assert notepia_role(current_setting('t.n')::uuid) = 'owner'; end $$;
select notepia_settings(:'n', true, 'view'); select pg_temp.fails(format('select notepia_lock(%L)', :'n'), 'lock_public');
select pg_temp.fails('select * from notepia_lockers', 'permission denied'); select pg_temp.fails('select * from notepia_locks', 'permission denied'); select pg_temp.fails('select notepia_lock_check(''x'', null)', 'permission denied'); select pg_temp.fails(format('select notepia_access(%L)', :'o'), 'permission denied');
set role anon; select pg_temp.login(null); select pg_temp.fails(format('select notepia_unlock(%L, ''x'')', :'o'), 'permission denied'); do $$ begin assert notepia_role(current_setting('t.n')::uuid) = 'view'; end $$;
reset role; delete from auth.users where id in (:A, :B); delete from storage.objects where name like :'n' || '%'; delete from realtime.messages;
\echo SQL_OK
