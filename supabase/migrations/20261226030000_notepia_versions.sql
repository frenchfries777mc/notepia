-- Notepia: 메모의 이전 버전. 되돌리기 직전의 글도 버전으로 남으므로, 되돌린 것도 다시 되돌릴 수 있다.
-- 여러 번 실행해도 안전하다. notepia_versions 표와 함수 셋만 만들고, 다른 표와 함수는 건드리지 않는다.
-- 이전 버전에는 지운 글도 들어 있으므로 편집할 수 있는 사람만 본다(열람, 로그인 안 한 사람은 못 본다). 메모를 지우면 같이 지워진다.

create table if not exists public.notepia_versions (
  id       uuid primary key default gen_random_uuid(),
  note_id  uuid not null references public.notepia_notes (id) on delete cascade,
  title    text not null default '' check (char_length(title) <= 200),
  doc      json not null,                       -- 편집기 문서(JSON)
  hash     text not null,                       -- 같은 글을 두 번 남기지 않으려고 둔다
  keep     boolean not null default false,      -- 되돌리거나 많이 지우기 직전
  at       timestamptz not null default now(),  -- 글이 이 모습이던 때
  saved_at timestamptz not null default now()
);
create index if not exists notepia_versions_note_idx on public.notepia_versions (note_id, at desc, id desc);
alter table public.notepia_versions enable row level security;
revoke all on public.notepia_versions from public, anon, authenticated;
grant all on public.notepia_versions to service_role;

-- 지금 글을 버전으로 남긴다. 남겼거나 같은 버전이 이미 있으면 참, 바로 앞 버전과 너무 가까우면 거짓(p_keep 이면 늘 남긴다).
create or replace function public.notepia_version_save(p_note uuid, p_title text, p_doc json, p_at timestamptz default null, p_keep boolean default false) returns boolean
language plpgsql security definer set search_path = '' as $$
declare t text := left(regexp_replace(coalesce(p_title, ''), '[[:cntrl:]]+', ' ', 'g'), 200); k boolean := coalesce(p_keep, false); v_hash text;
begin
  perform public.notepia_me();
  if p_doc is null or json_typeof(p_doc) <> 'object' or p_doc ->> 'type' is distinct from 'doc' then raise exception 'notepia_bad'; end if;
  if octet_length(p_doc::text) > 8000000 then raise exception 'notepia_too_big'; end if;
  perform 1 from public.notepia_notes where id = p_note for update;   -- 함께 쓰는 사람들이 동시에 남겨도 하나만 남게
  perform public.notepia_need(p_note, 'edit');
  v_hash := md5(t || chr(10) || p_doc::text);
  if exists (select 1 from public.notepia_versions v where v.note_id = p_note and v.hash = v_hash
              and (v.saved_at > now() - interval '10 minutes' or v.id = (select l.id from public.notepia_versions l where l.note_id = p_note order by l.at desc, l.id desc limit 1))) then return true; end if;
  if not k and exists (select 1 from public.notepia_versions v where v.note_id = p_note and v.saved_at > now() - interval '150 seconds') then return false; end if;
  if k and (select count(*) from public.notepia_versions v where v.note_id = p_note and v.keep and v.saved_at > now() - interval '1 hour') >= 60 then raise exception 'notepia_busy'; end if;
  insert into public.notepia_versions (note_id, title, doc, hash, keep, at) values (p_note, t, p_doc, v_hash, k, least(coalesce(p_at, now()), now()));

  -- 하루가 지나면 한 시간에 하나, 두 주가 지나면 하루에 하나. 메모 하나에 200개, 20MB 까지
  delete from public.notepia_versions v where v.note_id = p_note and v.at < now() - interval '1 day' and exists (
    select 1 from public.notepia_versions w where w.note_id = p_note and (w.at, w.id) > (v.at, v.id)
       and date_trunc(case when v.at < now() - interval '14 days' then 'day' else 'hour' end, w.at) = date_trunc(case when v.at < now() - interval '14 days' then 'day' else 'hour' end, v.at));
  delete from public.notepia_versions v using (
    select o.id, row_number() over w as n, sum(pg_column_size(o.doc)) over w as size from public.notepia_versions o where o.note_id = p_note window w as (order by o.at desc, o.id desc)) x
   where v.id = x.id and (x.n > 200 or (x.size > 20000000 and x.n > 3));
  return true;
end $$;

create or replace function public.notepia_versions(p_note uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.notepia_me();
  perform public.notepia_need(p_note, 'edit');
  return coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'at', v.at) order by v.at desc, v.id desc) from public.notepia_versions v where v.note_id = p_note), '[]'::jsonb);
end $$;

create or replace function public.notepia_version(p_note uuid, p_id uuid) returns json
language plpgsql stable security definer set search_path = '' as $$
declare r json;
begin
  perform public.notepia_me();
  perform public.notepia_need(p_note, 'edit');
  select json_build_object('title', v.title, 'doc', v.doc) into r from public.notepia_versions v where v.id = p_id and v.note_id = p_note;
  if r is null then raise exception 'notepia_no_version'; end if;
  return r;
end $$;

revoke execute on function public.notepia_version_save(uuid, text, json, timestamptz, boolean), public.notepia_versions(uuid), public.notepia_version(uuid, uuid) from public, anon, authenticated;
grant execute on function public.notepia_version_save(uuid, text, json, timestamptz, boolean), public.notepia_versions(uuid), public.notepia_version(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';

-- ---------- 확인: 표 1, 함수 3 이 나오면 끝 ----------
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname = 'notepia_versions') as "표",
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('notepia_version_save', 'notepia_versions', 'notepia_version')) as "함수";
