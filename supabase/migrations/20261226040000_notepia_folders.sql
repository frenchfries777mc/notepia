-- Notepia: 폴더와 즐겨찾기.
-- 여러 번 실행해도 안전하다. notepia_folders, notepia_places 표와 함수 다섯만 만들고, 다른 표는 건드리지 않는다.
-- 둘 다 사람마다 따로다. 함께 쓰는 메모를 내 폴더에 넣거나 즐겨찾기해도 다른 사람의 목록은 그대로이고, 남에게 보이지도 않는다.

create table if not exists public.notepia_folders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);
create index if not exists notepia_folders_user_idx on public.notepia_folders (user_id);

create table if not exists public.notepia_places (
  user_id   uuid not null references auth.users (id) on delete cascade,
  note_id   uuid not null references public.notepia_notes (id) on delete cascade,
  folder_id uuid references public.notepia_folders (id) on delete set null,   -- 폴더를 지워도 메모는 남는다
  starred   boolean not null default false,
  primary key (user_id, note_id)
);
create index if not exists notepia_places_note_idx on public.notepia_places (note_id);
create index if not exists notepia_places_folder_idx on public.notepia_places (folder_id);

alter table public.notepia_folders enable row level security;
alter table public.notepia_places  enable row level security;
revoke all on public.notepia_folders, public.notepia_places from public, anon, authenticated;
grant all on public.notepia_folders, public.notepia_places to service_role;

-- 내 폴더와, 폴더에 넣었거나 즐겨찾기한 메모
create or replace function public.notepia_shelf() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.notepia_me();
begin
  return jsonb_build_object(
    'folders', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name) order by f.created_at) from public.notepia_folders f where f.user_id = me), '[]'::jsonb),
    'places', coalesce((select jsonb_agg(jsonb_build_object('note', p.note_id, 'folder', p.folder_id, 'star', p.starred)) from public.notepia_places p where p.user_id = me and (p.starred or p.folder_id is not null)), '[]'::jsonb));
end $$;

-- 폴더 만들기(p_id 가 null) 또는 이름 바꾸기
create or replace function public.notepia_folder(p_id uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); v uuid; nm text := btrim(left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]+', ' ', 'g')), 60));
begin
  if nm = '' then raise exception 'notepia_bad'; end if;
  if p_id is not null then
    update public.notepia_folders set name = nm where id = p_id and user_id = me returning id into v;
    if v is null then raise exception 'notepia_no_folder'; end if;
    return v;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('notepia:' || me::text, 0));
  if (select count(*) from public.notepia_folders where user_id = me) >= 100 then raise exception 'notepia_folder_limit'; end if;
  insert into public.notepia_folders (user_id, name) values (me, nm) returning id into v;
  return v;
end $$;

create or replace function public.notepia_folder_drop(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.notepia_folders where id = p_id and user_id = auth.uid();
$$;

-- 메모를 내 폴더에 넣기. p_folder 가 null 이면 폴더에서 빼기
create or replace function public.notepia_put(p_note uuid, p_folder uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me();
begin
  perform public.notepia_need(p_note, 'view');
  if p_folder is not null and not exists (select 1 from public.notepia_folders where id = p_folder and user_id = me) then raise exception 'notepia_no_folder'; end if;
  insert into public.notepia_places (user_id, note_id, folder_id) values (me, p_note, p_folder)
    on conflict (user_id, note_id) do update set folder_id = excluded.folder_id;
end $$;

create or replace function public.notepia_star(p_note uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me();
begin
  perform public.notepia_need(p_note, 'view');
  insert into public.notepia_places (user_id, note_id, starred) values (me, p_note, coalesce(p_on, false))
    on conflict (user_id, note_id) do update set starred = excluded.starred;
end $$;

revoke execute on function public.notepia_shelf(), public.notepia_folder(uuid, text), public.notepia_folder_drop(uuid), public.notepia_put(uuid, uuid), public.notepia_star(uuid, boolean) from public, anon, authenticated;
grant execute on function public.notepia_shelf(), public.notepia_folder(uuid, text), public.notepia_folder_drop(uuid), public.notepia_put(uuid, uuid), public.notepia_star(uuid, boolean) to authenticated;
notify pgrst, 'reload schema';

-- ---------- 확인: 표 2, 함수 5 가 나오면 끝 ----------
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname in ('notepia_folders', 'notepia_places')) as "표",
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('notepia_shelf', 'notepia_folder', 'notepia_folder_drop', 'notepia_put', 'notepia_star')) as "함수";
