-- 파일 속 글자 시험. test/db.sh 가 돌린다.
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
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a3', 'ta@frenchfries777.com'), ('00000000-0000-0000-0000-0000000000b3', 'tb@frenchfries777.com');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000a3', 'ta', 'ta'), ('00000000-0000-0000-0000-0000000000b3', 'tb', 'tb');
\set A '''00000000-0000-0000-0000-0000000000a3'''
\set B '''00000000-0000-0000-0000-0000000000b3'''
set role authenticated; select pg_temp.login(:A);
select set_config('t.n', notepia_create()::text, false) as n \gset
select :'n' || '/11111111-1111-4111-8111-111111111111.pdf' as p \gset
select jsonb_build_array(:'p', 'x') as ps \gset
select pg_temp.fails(format('select notepia_text_save(%L, ''글'', ''[]'')', :'p'), 'not_found');   -- 올린 적 없는 파일
reset role; insert into storage.objects (bucket_id, name) values ('notepia', :'p'); set role authenticated;

-- 못 읽은 쪽이 줄 때만 바뀐다
select notepia_text_save(:'p', '하나', '[2, 3]'); select notepia_text_save(:'p', '덮기', '[2, 3]');
select set_config('t.ps', :'ps', false);
do $$ begin assert notepia_texts(current_setting('t.ps')::jsonb) -> 0 ->> 'text' = '하나'; assert jsonb_array_length(notepia_texts(current_setting('t.ps')::jsonb)) = 1; end $$;
select notepia_text_save(:'p', '하나둘', '[3]'); select notepia_text_save(:'p', '옛글', '[2, 3]');
do $$ begin assert notepia_texts(current_setting('t.ps')::jsonb) -> 0 = jsonb_build_object('path', current_setting('t.ps')::jsonb ->> 0, 'text', '하나둘', 'left', '[3]'::jsonb); end $$;
select pg_temp.fails(format('select notepia_text_save(%L, ''글'', ''{}'')', :'p'), 'notepia_bad');
select pg_temp.fails(format('select notepia_text_save(%L, repeat(''가'', 420001), ''[]'')', :'p'), 'too_big');
select pg_temp.fails('select notepia_text_save(''x'', '''', ''[]'')', 'not_found');
select pg_temp.fails('select * from notepia_texts', 'permission denied');

-- 권한: 남은 못 봄, 열람은 보기만, 편집은 남기기도, 로그인 없이는 못 부름
select pg_temp.login(:B);
do $$ begin assert notepia_texts(current_setting('t.ps')::jsonb) = '[]'::jsonb; end $$;
select pg_temp.fails(format('select notepia_text_save(%L, ''글'', ''[]'')', :'p'), 'not_found');
select pg_temp.login(:A); select notepia_invite(:'n', 'tb', 'view'); select pg_temp.login(:B);
do $$ begin assert jsonb_array_length(notepia_texts(current_setting('t.ps')::jsonb)) = 1; end $$;
select pg_temp.fails(format('select notepia_text_save(%L, ''글'', ''[]'')', :'p'), 'forbidden');
select pg_temp.login(:A); select notepia_set_role(:'n', :B, 'edit'); select pg_temp.login(:B); select notepia_text_save(:'p', '다 읽음', '[]');
do $$ begin assert notepia_texts(current_setting('t.ps')::jsonb) -> 0 ->> 'text' = '다 읽음'; end $$;
set role anon; select pg_temp.login(null);
select pg_temp.fails('select notepia_texts(''[]'')', 'permission denied');
set role authenticated; select pg_temp.login(:A); select notepia_trash(:'n', true); select notepia_delete(:'n');
reset role; do $$ begin assert not exists (select 1 from notepia_texts); end $$;
\echo SQL_OK
