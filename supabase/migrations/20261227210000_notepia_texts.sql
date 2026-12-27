-- Notepia: 올린 사진과 파일 속 글자. 찾기가 쓴다. 파일 하나를 한 번만 읽고, 그 메모를 볼 수 있는 사람이 같이 쓴다.
-- 여러 번 실행해도 안전하다. notepia_texts 표와 함수 둘만 만들고, 다른 표와 함수는 건드리지 않는다.
-- 권한은 파일이 든 메모(경로의 앞부분)를 따른다. 메모를 지우면 같이 지워진다.

create table if not exists public.notepia_texts (
  path       text primary key,                     -- 저장소 경로 <메모 번호>/<무작위>.<확장자>. 경로가 같으면 내용도 같다
  note_id    uuid not null references public.notepia_notes (id) on delete cascade,
  body       text not null default '',             -- PDF 는 쪽 사이에 \f
  pages_left jsonb not null default '[]'::jsonb,   -- 그림이라서 아직 못 읽은 쪽
  at         timestamptz not null default now()
);
create index if not exists notepia_texts_note_idx on public.notepia_texts (note_id);
alter table public.notepia_texts enable row level security;
revoke all on public.notepia_texts from public, anon, authenticated;
grant all on public.notepia_texts to service_role;

-- 읽어 둔 글. 볼 수 없는 메모의 파일과 아직 안 읽은 파일은 빠진다
create or replace function public.notepia_texts(p_paths jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.notepia_me();
  if p_paths is null or jsonb_typeof(p_paths) <> 'array' or jsonb_array_length(p_paths) > 50 then raise exception 'notepia_bad'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('path', t.path, 'text', t.body, 'left', t.pages_left)) from public.notepia_texts t
    where t.path in (select jsonb_array_elements_text(p_paths)) and public.notepia_role(t.note_id) is not null), '[]'::jsonb);
end $$;

-- 읽은 글 남기기. 이미 있으면 못 읽은 쪽이 줄었을 때만 바꾼다
create or replace function public.notepia_text_save(p_path text, p_text text, p_left jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid := public.notepia_uuid(split_part(coalesce(p_path, ''), '/', 1));
begin
  perform public.notepia_me();
  perform public.notepia_need(v, 'edit');
  if p_text is null or p_left is null or jsonb_typeof(p_left) <> 'array' or jsonb_array_length(p_left) > 200 or length(p_left::text) > 2000 then raise exception 'notepia_bad'; end if;
  if length(p_text) > 420000 then raise exception 'notepia_too_big'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'notepia' and o.name = p_path) then raise exception 'notepia_not_found'; end if;
  insert into public.notepia_texts as t (path, note_id, body, pages_left) values (p_path, v, p_text, p_left)
    on conflict (path) do update set body = excluded.body, pages_left = excluded.pages_left, at = now()
    where jsonb_array_length(excluded.pages_left) < jsonb_array_length(t.pages_left);
end $$;

revoke execute on function public.notepia_texts(jsonb), public.notepia_text_save(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.notepia_texts(jsonb), public.notepia_text_save(text, text, jsonb) to authenticated;
notify pgrst, 'reload schema';

-- ---------- 확인: 표 1, 함수 2 가 나오면 끝 ----------
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname = 'notepia_texts') as "표",
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('notepia_texts', 'notepia_text_save')) as "함수";
