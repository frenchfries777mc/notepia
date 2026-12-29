-- 댓글 시험. test/db.sh 가 돌린다.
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
create function pg_temp.id(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0001-' || lpad(n::text, 12, '0'))::uuid $$;
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'c' || x || '@frenchfries777.com' from unnest(array['c1', 'c2', 'c3', 'c4']) x;
insert into public.profiles select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'u' || x, '이름' || x from unnest(array['c1', 'c2', 'c3', 'c4']) x;
\set A '''00000000-0000-0000-0000-0000000000c1'''
\set V '''00000000-0000-0000-0000-0000000000c2'''
\set E '''00000000-0000-0000-0000-0000000000c3'''
\set X '''00000000-0000-0000-0000-0000000000c4'''
set role authenticated; select pg_temp.login(:A);
select notepia_create() as n \gset
select notepia_create() as o \gset
select notepia_invite(:'n', 'uc2', 'view'); select notepia_invite(:'n', 'uc3', 'edit');

-- 열람으로 초대받은 사람도 남기고, 같은 번호로 두 번 보내도 하나
select pg_temp.login(:V);
select notepia_comment_add(:'n', pg_temp.id(1), E'  의견\n둘째 줄 \n', null, '고른 글', 'AAAA', 'AAAB');
select notepia_comment_add(:'n', pg_temp.id(1), '의견', null, '고른 글', 'AAAA', 'AAAB');
select pg_temp.fails(format('select notepia_comment_add(%L, %L, '' '', null, ''글'', ''AAAA'', ''AAAA'')', :'n', pg_temp.id(9)), 'notepia_bad');
select pg_temp.fails(format('select notepia_comment_add(%L, %L, ''글'')', :'n', pg_temp.id(9)), 'notepia_bad');
select pg_temp.fails(format('select notepia_comment_add(%L, %L, ''글'', null, ''글'', ''<b>'', ''AAAA'')', :'n', pg_temp.id(9)), 'notepia_bad');
select pg_temp.fails(format('select notepia_comment_add(%L, %L, %L, null, ''글'', ''AAAA'', ''AAAA'')', :'n', pg_temp.id(9), repeat('가', 2001)), 'notepia_bad');
select pg_temp.fails(format('select notepia_comment_move(%L, ''AAAA'', ''AAAA'')', pg_temp.id(1)), 'forbidden');
select pg_temp.fails('select * from notepia_comments', 'permission denied');
select pg_temp.fails(format('select notepia_comment_need(%L)', :'n'), 'permission denied');

-- 주인이 답하고, 답글에는 답글을 못 달고, 다른 메모의 댓글에는 못 단다. 남의 글은 못 고친다
select pg_temp.login(:A);
select notepia_comment_add(:'n', pg_temp.id(2), '답글', pg_temp.id(1));
select pg_temp.fails(format('select notepia_comment_add(%L, %L, ''x'', %L)', :'n', pg_temp.id(9), pg_temp.id(2)), 'no_comment');
select pg_temp.fails(format('select notepia_comment_add(%L, %L, ''x'', %L)', :'o', pg_temp.id(9), pg_temp.id(1)), 'no_comment');
select pg_temp.fails(format('select notepia_comment_edit(%L, ''x'')', pg_temp.id(1)), 'forbidden');
select set_config('t.n', :'n', false);
do $$ declare l jsonb := notepia_comments(current_setting('t.n')::uuid); begin
  assert jsonb_array_length(l) = 2; assert l -> 0 ->> 'body' = E'의견\n둘째 줄'; assert l -> 0 ->> 'name' = '이름c2'; assert not (l -> 0 ->> 'mine')::boolean; assert (l -> 1 ->> 'mine')::boolean; assert (l -> 1 ->> 'parent')::uuid = (l -> 0 ->> 'id')::uuid; assert not l -> 0 ? 'user_id'; end $$;

-- 해결: 편집하는 사람과 처음 쓴 사람. 답하면 다시 열린다
select pg_temp.login(:E); select notepia_comment_add(:'n', pg_temp.id(3), '편집자 의견', null, '다른 글', 'AAAA', 'AAAA'); select notepia_comment_resolve(pg_temp.id(1), true); select notepia_comment_move(pg_temp.id(1), 'BBBB', 'CCCC=');
do $$ declare l jsonb := notepia_comments(current_setting('t.n')::uuid); begin assert (l -> 0 ->> 'resolved')::boolean; assert l -> 0 ->> 'from' = 'BBBB' and l -> 0 ->> 'to' = 'CCCC='; end $$;
select pg_temp.fails(format('select notepia_comment_resolve(%L, true)', pg_temp.id(2)), 'no_comment');
select pg_temp.login(:V); select pg_temp.fails(format('select notepia_comment_resolve(%L, true)', pg_temp.id(3)), 'forbidden');
select notepia_comment_resolve(pg_temp.id(1), false); select notepia_comment_resolve(pg_temp.id(1), true); select notepia_comment_edit(pg_temp.id(1), '고친 의견');
select notepia_comment_add(:'n', pg_temp.id(4), '한마디 더', pg_temp.id(1));
do $$ declare l jsonb := notepia_comments(current_setting('t.n')::uuid); begin assert not (l -> 0 ->> 'resolved')::boolean; assert (l -> 0 ->> 'edited')::boolean and l -> 0 ->> 'body' = '고친 의견'; end $$;
select pg_temp.fails(format('select notepia_comment_delete(%L)', pg_temp.id(2)), 'forbidden');

-- 남: 없는 메모처럼. 공개 열람: 댓글은 안 보임. 공개 편집: 보임. 로그인 안 함: 못 부름
select pg_temp.login(:X); select pg_temp.fails(format('select notepia_comments(%L)', :'n'), 'not_found'); select pg_temp.fails(format('select notepia_comment_edit(%L, ''x'')', pg_temp.id(1)), 'not_found');
select pg_temp.login(:A); select notepia_settings(:'n', true, 'view'); select pg_temp.login(:X); select pg_temp.fails(format('select notepia_comments(%L)', :'n'), 'forbidden');
select pg_temp.fails(format('select notepia_comment_add(%L, %L, ''x'', %L)', :'n', pg_temp.id(9), pg_temp.id(1)), 'forbidden');
select pg_temp.login(:A); select notepia_settings(:'n', true, 'edit'); select pg_temp.login(:X); select jsonb_array_length(notepia_comments(:'n')) = 4 as ok \gset
\if :ok
\else
  \quit 3
\endif
select pg_temp.login(null); set role anon; select pg_temp.fails(format('select notepia_comments(%L)', :'n'), 'permission denied'); set role authenticated;
select pg_temp.login(:A); select notepia_settings(:'n', false, 'view');

-- 잠근 메모: 잠근 사람에게만 막히고, 다른 사람은 그대로
select pg_temp.login(:V); select notepia_lock_password('1234'); select notepia_lock(:'n'); select notepia_relock(:'n');
select pg_temp.fails(format('select notepia_comments(%L)', :'n'), 'locked'); select pg_temp.fails(format('select notepia_comment_add(%L, %L, ''x'', %L)', :'n', pg_temp.id(9), pg_temp.id(1)), 'locked');
select pg_temp.fails(format('select notepia_comment_delete(%L)', pg_temp.id(1)), 'locked');
select pg_temp.login(:E); select notepia_comments(:'n') is not null;

-- 휴지통에서는 더 못 남기고, 주인은 누구 것이든 지우고, 첫 댓글을 지우면 답글도 간다. 메모를 지우면 모두 간다
select pg_temp.login(:A); select notepia_trash(:'n', true); select pg_temp.fails(format('select notepia_comment_add(%L, %L, ''x'', %L)', :'n', pg_temp.id(9), pg_temp.id(1)), 'forbidden'); select notepia_trash(:'n', false);
select notepia_comment_delete(pg_temp.id(1));
do $$ declare l jsonb := notepia_comments(current_setting('t.n')::uuid); begin assert jsonb_array_length(l) = 1 and l -> 0 ->> 'body' = '편집자 의견'; end $$;
select notepia_trash(:'n', true); select notepia_delete(:'n');
reset role;
do $$ begin assert not exists (select 1 from public.notepia_comments where note_id = current_setting('t.n')::uuid); assert (select count(*) from realtime.messages where topic = 'notepia:' || current_setting('t.n') and event = 'comment' and payload = '{}') >= 8; end $$;
select 'SQL_OK comments';
