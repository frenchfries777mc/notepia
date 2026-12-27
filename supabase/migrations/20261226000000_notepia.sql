-- Notepia (메모 앱, notepia/): 메모, 공유(열람/편집), 공개, 실시간 편집, 파일.
-- 여러 번 실행해도 안전하다. 다만 다시 실행했으면 notepia_lock.sql 도 다시 실행해야 메모 잠금이 유지된다. notepia_ 로 시작하는 표·함수와 notepia 버킷만 만들고, 다른 표는 건드리지 않는다(profiles 는 읽기만).
--
-- 권한은 전부 여기(DB)에서 정한다. 표에는 RLS 를 켜고 정책을 두지 않아서, 화면은 아래 함수로만 읽고 쓴다.
--   owner: 전부 / edit: 읽고 쓰기 / view: 읽기만 / null: 없는 메모와 똑같이 보인다
-- 실시간 편집: 화면이 Yjs 변경분을 notepia_push 로 보내면 권한을 확인하고 순번(seq)을 매겨 저장한 뒤, 같은 메모를 보는 사람에게
--   "새 변경이 있다"는 신호만 보낸다(내용은 안 싣는다). 받은 쪽이 notepia_pull 로 읽을 때 권한을 다시 확인하므로, 내보낸 사람에게 내용이 새지 않는다.

create table if not exists public.notepia_notes (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references auth.users (id) on delete cascade,
  title        text not null default '' check (char_length(title) <= 200),
  is_public    boolean not null default false,
  default_role text not null default 'view' check (default_role in ('view', 'edit')),
  snapshot     text,                          -- 합쳐진 Yjs 상태(base64). snapshot_seq 까지의 변경이 들어 있다
  snapshot_seq bigint not null default 0,
  last_seq     bigint not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  trashed_at   timestamptz
);
create index if not exists notepia_notes_owner_idx on public.notepia_notes (owner_id, updated_at desc);

create table if not exists public.notepia_updates (
  note_id    uuid not null references public.notepia_notes (id) on delete cascade,
  seq        bigint not null,
  user_id    uuid references auth.users (id) on delete set null,
  data       text not null,
  created_at timestamptz not null default now(),
  primary key (note_id, seq)
);

create table if not exists public.notepia_members (
  note_id  uuid not null references public.notepia_notes (id) on delete cascade,
  user_id  uuid not null references auth.users (id) on delete cascade,
  role     text not null check (role in ('view', 'edit')),
  added_at timestamptz not null default now(),
  primary key (note_id, user_id)
);
create index if not exists notepia_members_user_idx on public.notepia_members (user_id);

-- 구글 이메일 초대: 그 이메일의 구글 계정으로 들어왔을 때 notepia_members 로 옮겨진다.
create table if not exists public.notepia_invites (
  note_id    uuid not null references public.notepia_notes (id) on delete cascade,
  email      text not null check (email = lower(email) and char_length(email) between 5 and 254),
  role       text not null check (role in ('view', 'edit')),
  created_at timestamptz not null default now(),
  primary key (note_id, email)
);
create index if not exists notepia_invites_email_idx on public.notepia_invites (email);

alter table public.notepia_notes   enable row level security;
alter table public.notepia_updates enable row level security;
alter table public.notepia_members enable row level security;
alter table public.notepia_invites enable row level security;
revoke all on public.notepia_notes, public.notepia_updates, public.notepia_members, public.notepia_invites from public, anon, authenticated;
grant all on public.notepia_notes, public.notepia_updates, public.notepia_members, public.notepia_invites to service_role;

-- ---------- 안쪽 도우미 ----------

create or replace function public.notepia_uuid(p text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid end;
$$;

-- 지금 부른 사람의 권한. 직접 초대된 권한이 공개 메모의 기본 권한보다 먼저다. 로그인하지 않은 사람은 공개 메모도 읽기만 된다.
create or replace function public.notepia_role(p_note uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when n.owner_id = auth.uid() then 'owner'
    when n.trashed_at is not null then null
    when m.role is not null then m.role
    when n.is_public then case when auth.uid() is null then 'view' else n.default_role end
  end
  from public.notepia_notes n
  left join public.notepia_members m on m.note_id = n.id and m.user_id = auth.uid()
  where n.id = p_note;
$$;

create or replace function public.notepia_need(p_note uuid, p_level text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare r text := public.notepia_role(p_note);
begin
  if r is null then raise exception 'notepia_not_found'; end if;
  if (p_level = 'owner' and r <> 'owner') or (p_level = 'edit' and r = 'view') then raise exception 'notepia_forbidden'; end if;
  return r;
end $$;

create or replace function public.notepia_me() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'notepia_login'; end if;
  return auth.uid();
end $$;

create or replace function public.notepia_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select coalesce(nullif(p.display_name, ''), p.username) from public.profiles p where p.id = p_user),
    (select left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'), 30) from auth.users u where u.id = p_user),
    '이름 없음');
$$;

create or replace function public.notepia_signal(p_note uuid, p_event text, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(p_payload, p_event, 'notepia:' || p_note::text, true);
end $$;

-- ---------- 메모 ----------

create or replace function public.notepia_list() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me();
begin
  -- 내 구글 이메일로 온 초대를 받는다. 구글이 확인한 이메일만 믿는다(아이디 계정의 이메일은 본인 확인이 안 된 값일 수 있다).
  with mine as (
    delete from public.notepia_invites i
     using auth.identities g
     where g.user_id = me and g.provider = 'google' and i.email = lower(g.identity_data ->> 'email')
       and coalesce((g.identity_data ->> 'email_verified')::boolean, false)
    returning i.note_id, i.role)
  insert into public.notepia_members (note_id, user_id, role)
    select mine.note_id, me, mine.role from mine join public.notepia_notes n on n.id = mine.note_id and n.owner_id <> me
    on conflict (note_id, user_id) do nothing;

  return coalesce((
    select jsonb_agg(x order by x ->> 'updated_at' desc) from (
      select jsonb_build_object('id', n.id, 'title', n.title, 'updated_at', n.updated_at, 'is_public', n.is_public, 'role', 'owner', 'trashed', n.trashed_at is not null,
               'shared', exists (select 1 from public.notepia_members m where m.note_id = n.id)) as x
        from public.notepia_notes n where n.owner_id = me
      union all
      select jsonb_build_object('id', n.id, 'title', n.title, 'updated_at', n.updated_at, 'is_public', n.is_public, 'role', m.role, 'trashed', false, 'shared', true, 'owner', public.notepia_name(n.owner_id))
        from public.notepia_members m join public.notepia_notes n on n.id = m.note_id
       where m.user_id = me and n.trashed_at is null) t), '[]'::jsonb);
end $$;

create or replace function public.notepia_create() returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); v uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('notepia:' || me::text, 0));
  if (select count(*) from public.notepia_notes where owner_id = me) >= 500 then raise exception 'notepia_note_limit'; end if;
  insert into public.notepia_notes (owner_id) values (me) returning id into v;
  return v;
end $$;

-- p_after 이후의 변경. 그 사이가 이미 합쳐졌으면 snapshot 을 함께 준다.
create or replace function public.notepia_pull(p_note uuid, p_after bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare n public.notepia_notes%rowtype; snap boolean;
begin
  perform public.notepia_need(p_note, 'view');
  select * into n from public.notepia_notes where id = p_note;
  snap := coalesce(p_after, 0) < n.snapshot_seq;
  return jsonb_build_object('seq', n.last_seq, 'snapshot_seq', n.snapshot_seq, 'snapshot', case when snap then n.snapshot end,
    'updates', coalesce((select jsonb_agg(u.data order by u.seq) from public.notepia_updates u where u.note_id = p_note and u.seq > greatest(coalesce(p_after, 0), n.snapshot_seq)), '[]'::jsonb));
end $$;

create or replace function public.notepia_info(p_note uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r text := public.notepia_need(p_note, 'view');
begin
  return (select jsonb_build_object('id', n.id, 'title', n.title, 'role', r, 'is_public', n.is_public, 'default_role', n.default_role, 'trashed', n.trashed_at is not null, 'owner', public.notepia_name(n.owner_id), 'updated_at', n.updated_at)
            from public.notepia_notes n where n.id = p_note);
end $$;

create or replace function public.notepia_push(p_note uuid, p_data text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); s bigint; total bigint;
begin
  if p_data is null or p_data !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'notepia_bad'; end if;
  if length(p_data) > 1500000 then raise exception 'notepia_too_big'; end if;
  perform 1 from public.notepia_notes where id = p_note for update;   -- 순번이 저장된 순서와 같도록 메모마다 줄을 세운다
  perform public.notepia_need(p_note, 'edit');
  select coalesce(sum(length(u.data)), 0) + (select coalesce(length(n.snapshot), 0) from public.notepia_notes n where n.id = p_note)
    into total from public.notepia_updates u where u.note_id = p_note;
  if total + length(p_data) > 8000000 then raise exception 'notepia_too_big'; end if;
  update public.notepia_notes set last_seq = last_seq + 1, updated_at = now() where id = p_note returning last_seq into s;
  insert into public.notepia_updates (note_id, seq, user_id, data) values (p_note, s, me, p_data);
  perform public.notepia_signal(p_note, 'u', jsonb_build_object('seq', s));
  return s;
end $$;

-- 쌓인 변경을 하나로 합친 상태로 바꾼다(열 때 빨라지게). 다른 사람이 먼저 합쳤으면 아무 일도 하지 않는다.
create or replace function public.notepia_compact(p_note uuid, p_upto bigint, p_snapshot text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n public.notepia_notes%rowtype;
begin
  perform public.notepia_me();
  if p_snapshot is null or p_snapshot !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'notepia_bad'; end if;
  if length(p_snapshot) > 6000000 then raise exception 'notepia_too_big'; end if;
  select * into n from public.notepia_notes where id = p_note for update;
  perform public.notepia_need(p_note, 'edit');
  if p_upto is null or p_upto <= n.snapshot_seq or p_upto > n.last_seq then return false; end if;
  update public.notepia_notes set snapshot = p_snapshot, snapshot_seq = p_upto where id = p_note;
  delete from public.notepia_updates where note_id = p_note and seq <= p_upto;
  return true;
end $$;

create or replace function public.notepia_rename(p_note uuid, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_me();
  perform public.notepia_need(p_note, 'edit');
  update public.notepia_notes set title = left(regexp_replace(coalesce(p_title, ''), '[[:cntrl:]]+', ' ', 'g'), 200), updated_at = now() where id = p_note;
  perform public.notepia_signal(p_note, 'meta', '{}'::jsonb);
end $$;

create or replace function public.notepia_trash(p_note uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_need(p_note, 'owner');
  update public.notepia_notes set trashed_at = case when p_on then coalesce(trashed_at, now()) end where id = p_note;
  perform public.notepia_signal(p_note, 'meta', '{}'::jsonb);
end $$;

-- 완전히 지우기: 휴지통에 있는 메모만. 파일은 화면이 저장소 API 로 먼저 지운다.
create or replace function public.notepia_delete(p_note uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_need(p_note, 'owner');
  delete from public.notepia_notes where id = p_note and trashed_at is not null;
  if not found then raise exception 'notepia_not_trashed'; end if;
end $$;

-- ---------- 공유 ----------

create or replace function public.notepia_share_info(p_note uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.notepia_need(p_note, 'owner');
  return jsonb_build_object(
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', public.notepia_name(m.user_id), 'role', m.role) order by m.added_at) from public.notepia_members m where m.note_id = p_note), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('email', i.email, 'role', i.role) order by i.created_at) from public.notepia_invites i where i.note_id = p_note), '[]'::jsonb));
end $$;

create or replace function public.notepia_settings(p_note uuid, p_public boolean, p_default text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_need(p_note, 'owner');
  if p_public is null or p_default is null or p_default not in ('view', 'edit') then raise exception 'notepia_bad'; end if;
  update public.notepia_notes set is_public = p_public, default_role = p_default where id = p_note;
  perform public.notepia_signal(p_note, 'meta', '{}'::jsonb);
end $$;

-- p_who: Frenchfries777 아이디 또는 구글 이메일. 권한을 안 주면 메모의 기본 권한.
create or replace function public.notepia_invite(p_note uuid, p_who text, p_role text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare who text := lower(btrim(coalesce(p_who, ''))); target uuid; own uuid; r text;
begin
  perform 1 from public.notepia_notes where id = p_note for update;
  perform public.notepia_need(p_note, 'owner');
  select owner_id, coalesce(p_role, default_role) into own, r from public.notepia_notes where id = p_note;
  if r not in ('view', 'edit') then raise exception 'notepia_bad'; end if;
  if (select count(*) from public.notepia_members where note_id = p_note) + (select count(*) from public.notepia_invites where note_id = p_note) >= 50 then raise exception 'notepia_member_limit'; end if;
  if who like '%@%' then
    -- 그 이메일의 계정이 있는지는 알려 주지 않는다. 받는 사람이 구글로 들어오면 목록에 나타난다.
    if who !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or who like '%@frenchfries777.com' then raise exception 'notepia_bad_email'; end if;
    insert into public.notepia_invites (note_id, email, role) values (p_note, who, r) on conflict (note_id, email) do update set role = excluded.role;
    return 'invited';
  end if;
  select p.id into target from public.profiles p where lower(p.username) = who order by (p.username = who) desc limit 1;
  if target is null then raise exception 'notepia_no_user'; end if;
  if target = own then raise exception 'notepia_self'; end if;
  insert into public.notepia_members (note_id, user_id, role) values (p_note, target, r) on conflict (note_id, user_id) do update set role = excluded.role;
  perform public.notepia_signal(p_note, 'meta', '{}'::jsonb);
  return 'added';
end $$;

create or replace function public.notepia_set_role(p_note uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_need(p_note, 'owner');
  if p_role is null or p_role not in ('view', 'edit') then raise exception 'notepia_bad'; end if;
  update public.notepia_members set role = p_role where note_id = p_note and user_id = p_user;
  perform public.notepia_signal(p_note, 'meta', '{}'::jsonb);
end $$;

-- 주인은 누구든 내보내고, 초대받은 사람은 스스로 나갈 수 있다.
create or replace function public.notepia_remove(p_note uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is distinct from public.notepia_me() then perform public.notepia_need(p_note, 'owner'); end if;
  delete from public.notepia_members where note_id = p_note and user_id = p_user;
  perform public.notepia_signal(p_note, 'meta', '{}'::jsonb);
end $$;

create or replace function public.notepia_uninvite(p_note uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_need(p_note, 'owner');
  delete from public.notepia_invites where note_id = p_note and email = lower(p_email);
end $$;

-- ---------- 파일 (저장소 버킷 notepia, 경로 <메모 번호>/<무작위>.<확장자>) ----------

insert into storage.buckets (id, name, public, file_size_limit) values ('notepia', 'notepia', false, 10485760)
  on conflict (id) do nothing;

-- 무료 저장 공간(1GB)을 다른 사이트와 같이 쓰므로 한 사람 100MB, 전체 600MB 에서 멈춘다.
create or replace function public.notepia_can_upload(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-z-]{36}(\.[a-z0-9]{1,8})?$'
     and coalesce(public.notepia_role(public.notepia_uuid(split_part(p_name, '/', 1))) in ('owner', 'edit'), false)
     and auth.uid() is not null
     and (select coalesce(sum((o.metadata ->> 'size')::bigint) filter (where o.owner_id = auth.uid()::text), 0) < 104857600
             and coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 629145600
            from storage.objects o where o.bucket_id = 'notepia');
$$;

drop policy if exists notepia_files_read on storage.objects;
create policy notepia_files_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'notepia' and public.notepia_role(public.notepia_uuid(split_part(name, '/', 1))) is not null);
drop policy if exists notepia_files_add on storage.objects;
create policy notepia_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'notepia' and public.notepia_can_upload(name));
drop policy if exists notepia_files_del on storage.objects;
create policy notepia_files_del on storage.objects for delete to authenticated
  using (bucket_id = 'notepia' and public.notepia_role(public.notepia_uuid(split_part(name, '/', 1))) = 'owner');

-- ---------- 실시간 통로 (비공개 채널 notepia:<메모 번호>) ----------
-- 듣기: 그 메모를 볼 수 있는 사람. 보내기(커서 위치): 편집할 수 있는 사람만. 다른 이름의 채널에는 영향이 없다.

drop policy if exists notepia_live_listen on realtime.messages;
create policy notepia_live_listen on realtime.messages for select to anon, authenticated
  using (extension = 'broadcast' and (select realtime.topic()) like 'notepia:%'
         and public.notepia_role(public.notepia_uuid(substr((select realtime.topic()), 9))) is not null);
drop policy if exists notepia_live_cursor on realtime.messages;
create policy notepia_live_cursor on realtime.messages for insert to authenticated
  with check (extension = 'broadcast' and (select realtime.topic()) like 'notepia:%'
              and public.notepia_role(public.notepia_uuid(substr((select realtime.topic()), 9))) in ('owner', 'edit'));

-- ---------- 부를 수 있는 사람 ----------

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'notepia\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname not in ('notepia_signal', 'notepia_name', 'notepia_need', 'notepia_me') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    if f.proname in ('notepia_role', 'notepia_uuid', 'notepia_pull', 'notepia_info') then   -- 공개 메모는 로그인 없이 읽는다
      execute format('grant execute on function %s to anon', f.sig);
    end if;
  end loop;
end $$;

-- ---------- 확인: 표 4, 함수 22, 파일 저장소 1, 정책 5 가 나오면 끝 ----------
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'notepia\_%') as "표",
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'notepia\_%') as "함수",
       (select count(*) from storage.buckets where id = 'notepia') as "파일 저장소",
       (select count(*) from pg_policies where policyname like 'notepia\_%') as "정책";
