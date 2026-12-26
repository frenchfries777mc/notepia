-- 권한 시험. test/db.sh 가 돌린다. 하나라도 틀리면 멈춘다.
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
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'owner@frenchfries777.com'), ('00000000-0000-0000-0000-00000000000b', 'bob@frenchfries777.com'),
  ('00000000-0000-0000-0000-00000000000c', 'c@gmail.com'), ('00000000-0000-0000-0000-00000000000d', 'c@gmail.com');
insert into public.profiles values ('00000000-0000-0000-0000-00000000000a', 'owner', '주인'), ('00000000-0000-0000-0000-00000000000b', 'Bob', '밥');
insert into auth.identities values ('00000000-0000-0000-0000-00000000000c', 'google', '{"email":"C@gmail.com","email_verified":true}'),
  ('00000000-0000-0000-0000-00000000000d', 'email', '{"email":"c@gmail.com","email_verified":true}');   -- 구글이 아닌데 같은 이메일을 적은 사람
\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set D '''00000000-0000-0000-0000-00000000000d'''
set role authenticated;
select pg_temp.login(:A);
select notepia_create() as n \gset
select set_config('t.n', :'n', false);
do $$ begin assert notepia_push(current_setting('t.n')::uuid, 'AAAA') = 1; assert notepia_push(current_setting('t.n')::uuid, 'BBBB') = 2; end $$;
select pg_temp.fails('select * from notepia_notes', 'permission denied');
select pg_temp.fails(format('select notepia_signal(%L, ''u'', ''{}'')', :'n'), 'permission denied');

-- 남: 비공개 메모는 없는 것처럼
select pg_temp.login(:B);
select pg_temp.fails(format('select notepia_pull(%L, 0)', :'n'), 'not_found');
select pg_temp.fails(format('select notepia_push(%L, ''AAAA'')', :'n'), 'not_found');
select pg_temp.fails(format('select notepia_share_info(%L)', :'n'), 'not_found');

-- 열람으로 초대: 읽기만
select pg_temp.login(:A); do $$ begin assert notepia_invite(current_setting('t.n')::uuid, 'bob') = 'added'; end $$;
select pg_temp.login(:B);
do $$ declare n uuid := current_setting('t.n')::uuid; begin
  assert notepia_role(n) = 'view'; assert jsonb_array_length(notepia_pull(n, 0) -> 'updates') = 2; assert jsonb_array_length(notepia_pull(n, 1) -> 'updates') = 1; assert jsonb_array_length(notepia_list()) = 1;
  assert not notepia_can_upload(n || '/11111111-1111-1111-1111-111111111111.png'); end $$;
select pg_temp.fails(format('select notepia_push(%L, ''AAAA'')', :'n'), 'forbidden');
select pg_temp.fails(format('select notepia_compact(%L, 1, ''AAAA'')', :'n'), 'forbidden');
select pg_temp.fails(format('select notepia_rename(%L, ''x'')', :'n'), 'forbidden');
select pg_temp.fails(format('select notepia_set_role(%L, %L, ''edit'')', :'n', :B), 'forbidden');
select pg_temp.fails(format('select notepia_settings(%L, true, ''edit'')', :'n'), 'forbidden');

-- 편집으로 바꾸면 쓸 수 있지만 공유 설정은 못 한다
select pg_temp.login(:A); select notepia_set_role(:'n', :B, 'edit');
select pg_temp.login(:B);
do $$ declare n uuid := current_setting('t.n')::uuid; begin
  assert notepia_push(n, 'CCCC') = 3; assert notepia_can_upload(n || '/11111111-1111-1111-1111-111111111111.png');
  assert not notepia_can_upload(n || '/../x.png'); assert notepia_compact(n, 2, 'DDDD'); assert not notepia_compact(n, 1, 'EEEE'); assert not notepia_compact(n, 99, 'EEEE');
  assert notepia_pull(n, 0) ->> 'snapshot' = 'DDDD'; assert jsonb_array_length(notepia_pull(n, 0) -> 'updates') = 1; assert notepia_pull(n, 2) ->> 'snapshot' is null; end $$;
select pg_temp.fails(format('select notepia_invite(%L, ''bob'')', :'n'), 'forbidden');
select pg_temp.fails(format('select notepia_trash(%L, true)', :'n'), 'forbidden');

-- 실시간 채널과 파일 정책
select set_config('realtime.topic', 'notepia:' || :'n', false);
insert into realtime.messages (topic, extension, event) values ('notepia:' || :'n', 'broadcast', 'cursor');
reset role; insert into storage.objects (bucket_id, name) values ('notepia', :'n' || '/11111111-1111-1111-1111-111111111111.png'), ('other', :'n' || '/x'); set role authenticated;
do $$ begin assert (select count(*) from realtime.messages) > 0; assert (select count(*) from storage.objects) = 1; end $$;
select pg_temp.login(:C);
do $$ begin assert (select count(*) from realtime.messages) = 0; assert (select count(*) from storage.objects) = 0; end $$;
select pg_temp.fails(format('insert into realtime.messages (topic, extension, event) values (%L, ''broadcast'', ''cursor'')', 'notepia:' || :'n'), 'row-level security');

-- 이메일 초대는 구글이 확인한 계정만 받는다
select pg_temp.login(:A); do $$ begin assert notepia_invite(current_setting('t.n')::uuid, 'c@gmail.com', 'edit') = 'invited'; end $$;
select pg_temp.login(:D); do $$ begin assert jsonb_array_length(notepia_list()) = 0; end $$;
select pg_temp.login(:C); do $$ begin assert jsonb_array_length(notepia_list()) = 1; assert notepia_role(current_setting('t.n')::uuid) = 'edit'; end $$;
select notepia_remove(:'n', :C);   -- 스스로 나가기
do $$ begin assert notepia_role(current_setting('t.n')::uuid) is null; end $$;

-- 공개: 로그인 없으면 읽기만, 기본 권한이 편집이면 로그인한 사람은 편집
select pg_temp.login(:A); select notepia_settings(:'n', true, 'edit'); select notepia_set_role(:'n', :B, 'view');
select pg_temp.login(:C); do $$ begin assert notepia_role(current_setting('t.n')::uuid) = 'edit'; end $$;
select pg_temp.login(:B); do $$ begin assert notepia_role(current_setting('t.n')::uuid) = 'view'; end $$;   -- 직접 정한 권한이 먼저
set role anon; select pg_temp.login(null);
do $$ declare n uuid := current_setting('t.n')::uuid; begin assert notepia_role(n) = 'view'; assert notepia_info(n) ->> 'owner' = '주인'; assert jsonb_array_length(notepia_pull(n, 0) -> 'updates') = 1; end $$;
select pg_temp.fails(format('select notepia_push(%L, ''AAAA'')', :'n'), 'permission denied');

-- AI 대화: 쓴 사람만 보고, 같은 말은 하나만 남고, 지우면 내 것만 지워진다
select pg_temp.fails(format('select notepia_chat(%L)', :'n'), 'permission denied');
set role authenticated; select pg_temp.login(:A);
do $$ declare n uuid := current_setting('t.n')::uuid; m jsonb := '[{"i":"11111111-1111-1111-1111-111111111111","r":"me","t":"질문","q":"고른 글","a":1000},{"i":"22222222-2222-2222-2222-222222222222","r":"ai","t":"답","a":1000},{"i":"x","r":"me","t":"틀린 꼴","a":1}]'; r jsonb; begin
  perform notepia_chat(n, m); r := notepia_chat(n, m); assert jsonb_array_length(r) = 2; assert r -> 0 ->> 't' = '질문' and r -> 0 ->> 'q' = '고른 글' and (r -> 0 ->> 'a')::bigint = 1000 and r -> 1 ->> 'r' = 'ai';
  perform notepia_chat(n, (select jsonb_agg(jsonb_build_object('i', gen_random_uuid(), 'r', 'me', 't', 'm' || g, 'a', 2000 + g)) from generate_series(1, 100) g)); r := notepia_chat(n, (select jsonb_agg(jsonb_build_object('i', gen_random_uuid(), 'r', 'me', 't', 'm' || g, 'a', 2000 + g)) from generate_series(101, 210) g));
  assert jsonb_array_length(r) = 80; assert r -> 79 ->> 't' = 'm200'; end $$;
select pg_temp.fails('select * from notepia_chats', 'permission denied');
select pg_temp.login(:B);
do $$ declare n uuid := current_setting('t.n')::uuid; begin assert notepia_chat(n) = '[]'; assert jsonb_array_length(notepia_chat(n, '[{"i":"11111111-1111-1111-1111-111111111111","r":"me","t":"밥","a":1}]')) = 1; end $$;
select notepia_chat_clear(:'n');
do $$ begin assert notepia_chat(current_setting('t.n')::uuid) = '[]'; end $$;
select pg_temp.login(:A); do $$ begin assert jsonb_array_length(notepia_chat(current_setting('t.n')::uuid)) = 80; end $$;
select pg_temp.fails('select notepia_chat(gen_random_uuid())', 'not_found');
reset role; do $$ begin assert (select count(*) from notepia_chats) = 200; end $$;

-- 폴더와 즐겨찾기: 사람마다 따로이고, 남의 폴더나 못 보는 메모에는 쓸 수 없다. 폴더를 지워도 메모는 남는다
set role authenticated; select pg_temp.login(:A);
do $$ declare n uuid := current_setting('t.n')::uuid; f uuid; s jsonb; begin
  f := notepia_folder(null, '  수학' || chr(10) || '1  '); perform set_config('t.f', f::text, false); perform notepia_put(n, f); perform notepia_star(n, true); perform notepia_star(n, true);
  s := notepia_shelf(); assert s -> 'folders' -> 0 ->> 'name' = '수학 1'; assert s -> 'places' = jsonb_build_array(jsonb_build_object('note', n, 'folder', f, 'star', true));
  assert notepia_folder(f, '과학') = f; assert notepia_shelf() -> 'folders' -> 0 ->> 'name' = '과학'; end $$;
select pg_temp.fails('select notepia_folder(null, '' '')', 'notepia_bad');
select pg_temp.fails('select * from notepia_places', 'permission denied');
select pg_temp.login(:B);
do $$ begin assert notepia_shelf() = '{"folders": [], "places": []}'; perform notepia_folder_drop(current_setting('t.f')::uuid); end $$;
select pg_temp.fails(format('select notepia_put(%L, %L)', :'n', current_setting('t.f')), 'no_folder');
select pg_temp.fails(format('select notepia_folder(%L, ''x'')', current_setting('t.f')), 'no_folder');
select pg_temp.fails('select notepia_star(gen_random_uuid(), true)', 'not_found');
do $$ begin for i in 1..100 loop perform notepia_folder(null, 'f' || i); end loop; end $$;
select pg_temp.fails('select notepia_folder(null, ''x'')', 'folder_limit');
select pg_temp.login(:A);
do $$ declare n uuid := current_setting('t.n')::uuid; begin
  assert jsonb_array_length(notepia_shelf() -> 'folders') = 1; perform notepia_folder_drop(current_setting('t.f')::uuid);
  assert notepia_shelf() -> 'places' = jsonb_build_array(jsonb_build_object('note', n, 'folder', null, 'star', true)); perform notepia_star(n, false); assert notepia_shelf() -> 'places' = '[]'; perform notepia_star(n, true); end $$;
set role anon; select pg_temp.fails('select notepia_shelf()', 'permission denied');
reset role;

-- 휴지통: 주인 말고는 못 본다. 비운 뒤에만 완전히 지운다
set role authenticated; select pg_temp.login(:A);
select pg_temp.fails(format('select notepia_delete(%L)', :'n'), 'not_trashed');
select notepia_trash(:'n', true);
select pg_temp.login(:B); do $$ begin assert notepia_role(current_setting('t.n')::uuid) is null; end $$;
select pg_temp.login(:A); select notepia_delete(:'n');
do $$ begin assert jsonb_array_length(notepia_list()) = 0; end $$;
reset role; do $$ begin assert (select count(*) from notepia_updates) + (select count(*) from notepia_members) + (select count(*) from notepia_chats) + (select count(*) from notepia_places) = 0; end $$;
\echo SQL_OK
