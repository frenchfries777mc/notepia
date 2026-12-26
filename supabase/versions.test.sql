-- 이전 버전 시험. test/db.sh 가 돌린다.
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
create function pg_temp.doc(t text) returns json language sql as $$ select json_build_object('type', 'doc', 'content', json_build_array(json_build_object('type', 'text', 'text', t))) $$;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'va@frenchfries777.com'), ('00000000-0000-0000-0000-0000000000b1', 'vb@frenchfries777.com');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000a1', 'va', 'va'), ('00000000-0000-0000-0000-0000000000b1', 'vb', 'vb');
\set A '''00000000-0000-0000-0000-0000000000a1'''
\set B '''00000000-0000-0000-0000-0000000000b1'''
set role authenticated; select pg_temp.login(:A);
select set_config('t.n', notepia_create()::text, false) as n \gset
select set_config('t.o', notepia_create()::text, false) as o \gset

-- 남기기: 같은 글은 하나만, 너무 가까우면 건너뛰고, keep 은 늘 남는다
do $$ declare n uuid := current_setting('t.n')::uuid; l jsonb; begin
  assert notepia_version_save(n, '제목', pg_temp.doc('하나'), now() - interval '3 days'); assert notepia_version_save(n, '제목', pg_temp.doc('하나'));
  assert not notepia_version_save(n, '제목', pg_temp.doc('둘')); assert notepia_version_save(n, '제목', pg_temp.doc('둘'), null, true);
  l := notepia_versions(n); assert jsonb_array_length(l) = 2; assert (l -> 0 ->> 'at')::timestamptz > now() - interval '1 minute'; assert (l -> 1 ->> 'at')::timestamptz < now() - interval '2 days';
  assert notepia_version(n, (l -> 1 ->> 'id')::uuid) -> 'doc' -> 'content' -> 0 ->> 'text' = '하나'; assert notepia_version(n, (l -> 1 ->> 'id')::uuid) ->> 'title' = '제목';
  perform set_config('t.v', l -> 0 ->> 'id', false);
  assert notepia_version_save(n, '제목', pg_temp.doc('미래'), now() + interval '9 days', true); assert (notepia_versions(n) -> 0 ->> 'at')::timestamptz <= now(); end $$;
select pg_temp.fails(format('select notepia_version_save(%L, '''', ''[1]'')', :'n'), 'notepia_bad');
select pg_temp.fails(format('select notepia_version_save(%L, '''', ''{"type":"x"}'')', :'n'), 'notepia_bad');
select pg_temp.fails(format('select notepia_version(%L, %L)', :'o', current_setting('t.v')), 'no_version');   -- 다른 메모 번호로는 못 연다
select pg_temp.fails('select * from notepia_versions', 'permission denied');

-- 권한: 남은 없는 메모처럼, 열람은 못 봄, 편집은 봄, 공개해도 로그인 없이는 못 봄
select pg_temp.login(:B);
select pg_temp.fails(format('select notepia_versions(%L)', :'n'), 'not_found');
select pg_temp.fails(format('select notepia_version_save(%L, '''', ''{"type":"doc"}'')', :'n'), 'not_found');
select pg_temp.login(:A); select notepia_invite(:'n', 'vb', 'view'); select pg_temp.login(:B);
select pg_temp.fails(format('select notepia_versions(%L)', :'n'), 'forbidden');
select pg_temp.fails(format('select notepia_version(%L, %L)', :'n', current_setting('t.v')), 'forbidden');
select pg_temp.fails(format('select notepia_version_save(%L, '''', ''{"type":"doc"}'')', :'n'), 'forbidden');
select pg_temp.login(:A); select notepia_set_role(:'n', :B, 'edit'); select notepia_settings(:'n', true, 'edit'); select pg_temp.login(:B);
do $$ begin assert jsonb_array_length(notepia_versions(current_setting('t.n')::uuid)) = 3; end $$;
set role anon; select pg_temp.login(null);
select pg_temp.fails(format('select notepia_versions(%L)', :'n'), 'permission denied');
select pg_temp.fails(format('select notepia_version(%L, %L)', :'n', current_setting('t.v')), 'permission denied');

-- 솎기: 하루 뒤 한 시간에 하나, 두 주 뒤 하루에 하나, 모두 200개. 다른 메모는 그대로
reset role; delete from notepia_versions;
insert into notepia_versions (note_id, doc, hash, at, saved_at) select :'n', '{"type":"doc"}', 'h' || g, date_trunc('hour', now()) - interval '3 days' + g * interval '10 minutes', now() - interval '1 day' from generate_series(0, 11) g;
insert into notepia_versions (note_id, doc, hash, at, saved_at) select :'n', '{"type":"doc"}', 'd' || g, date_trunc('day', now()) - interval '30 days' + g * interval '1 hour', now() - interval '1 day' from generate_series(0, 23) g;
insert into notepia_versions (note_id, doc, hash, at, saved_at) select :'o', '{"type":"doc"}', 'o' || g, date_trunc('hour', now()) - interval '3 days' + g * interval '1 minute', now() - interval '1 day' from generate_series(0, 4) g;
set role authenticated; select pg_temp.login(:A); select notepia_version_save(:'n', '', pg_temp.doc('새'));
reset role; do $$ begin
  assert (select count(*) from notepia_versions where hash like 'h%' and saved_at < now() - interval '1 hour') = 2, 'hour'; assert (select array_agg(hash) from notepia_versions where hash like 'd%' and length(hash) < 4) = array['d23'], 'day'; assert (select count(*) from notepia_versions where note_id = current_setting('t.o')::uuid) = 5; end $$;
insert into notepia_versions (note_id, doc, hash, at, saved_at) select :'n', '{"type":"doc"}', 'm' || g, now() - g * interval '1 minute', now() - interval '1 hour' from generate_series(1, 230) g;
set role authenticated; select notepia_version_save(:'n', '', pg_temp.doc('또'), null, true);
do $$ begin assert jsonb_array_length(notepia_versions(current_setting('t.n')::uuid)) = 200; end $$;
-- 한 시간에 60번 넘게는 못 밀어 넣는다
do $$ begin for i in 1..59 loop perform notepia_version_save(current_setting('t.n')::uuid, '', pg_temp.doc('k' || i), null, true); end loop; end $$;
select pg_temp.fails(format('select notepia_version_save(%L, '''', ''{"type":"doc","x":1}'', null, true)', :'n'), 'notepia_busy');
select notepia_trash(:'n', true); select notepia_delete(:'n');
reset role; do $$ begin assert not exists (select 1 from notepia_versions where note_id = current_setting('t.n')::uuid); end $$;
\echo SQL_OK
