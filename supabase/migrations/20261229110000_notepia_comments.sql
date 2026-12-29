-- Notepia: 댓글. 메모의 글을 골라 의견을 남기고, 답글을 달고, 해결한 것은 접어 둔다.
-- 여러 번 실행해도 안전하다. notepia_comments 표와 함수 일곱만 만들고, 다른 표와 함수는 건드리지 않아서 다른 SQL 과의 순서는 상관없다(맨 처음 notepia.sql 뒤이면 된다).
--
-- 보고 쓰는 사람: 주인, 초대받은 사람(열람도), 공개 메모를 편집할 수 있는 사람. 링크로 읽기만 하는 사람에게는 댓글이 있는지도 보이지 않는다.
-- 해결하기: 편집할 수 있는 사람과 그 댓글을 처음 쓴 사람. 고치기: 쓴 사람. 지우기: 쓴 사람과 메모 주인. 첫 댓글을 지우면 답글도 지워진다.
-- 권한을 notepia_need 로 확인하므로 잠근 메모의 댓글은 열기 전에는 나오지 않는다. 메모를 지우면 같이 지워진다.

create table if not exists public.notepia_comments (
  id          uuid primary key,                -- 화면이 정한다. 응답을 못 받아 다시 보내도 두 번 남지 않는다
  note_id     uuid not null references public.notepia_notes (id) on delete cascade,
  parent_id   uuid references public.notepia_comments (id) on delete cascade,   -- 답글이면 첫 댓글
  user_id     uuid references auth.users (id) on delete set null,
  body        text not null check (char_length(body) between 1 and 2000),
  quote       text check (char_length(quote) <= 300),   -- 고른 글. 자리를 잃었을 때 찾고 보여 준다
  at_from     text check (length(at_from) <= 400),      -- 고른 자리(Yjs 의 상대 위치, base64). 앞에 글을 더 써도 같은 글을 가리킨다
  at_to       text check (length(at_to) <= 400),
  created_at  timestamptz not null default now(),
  edited_at   timestamptz,
  resolved_at timestamptz,
  check (parent_id is not null or (quote is not null and at_from is not null and at_to is not null))
);
create index if not exists notepia_comments_note_idx on public.notepia_comments (note_id, created_at);
create index if not exists notepia_comments_parent_idx on public.notepia_comments (parent_id);
alter table public.notepia_comments enable row level security;
revoke all on public.notepia_comments from public, anon, authenticated;
grant all on public.notepia_comments to service_role;

-- 댓글을 볼 수 있는지. 권한을 돌려준다
create or replace function public.notepia_comment_need(p_note uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); r text := public.notepia_need(p_note, 'view');
begin
  if r = 'view' and not exists (select 1 from public.notepia_members m where m.note_id = p_note and m.user_id = me) then raise exception 'notepia_forbidden'; end if;
  return r;
end $$;

create or replace function public.notepia_comments(p_note uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.notepia_comment_need(p_note);
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'parent', c.parent_id, 'name', case when c.user_id is not null then public.notepia_name(c.user_id) end, 'mine', c.user_id is not distinct from auth.uid(),
      'body', c.body, 'quote', c.quote, 'from', c.at_from, 'to', c.at_to, 'at', c.created_at, 'edited', c.edited_at is not null, 'resolved', c.resolved_at is not null) order by c.created_at, c.id)
    from public.notepia_comments c where c.note_id = p_note), '[]'::jsonb);
end $$;

-- p_parent 가 있으면 답글(자리는 쓰지 않는다). 해결한 댓글에 답하면 다시 열린다
create or replace function public.notepia_comment_add(p_note uuid, p_id uuid, p_body text, p_parent uuid default null, p_quote text default null, p_from text default null, p_to text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare b text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  perform public.notepia_comment_need(p_note);
  if exists (select 1 from public.notepia_notes where id = p_note and trashed_at is not null) then raise exception 'notepia_forbidden'; end if;
  if p_id is null or char_length(b) not between 1 and 2000 then raise exception 'notepia_bad'; end if;
  if (select count(*) from public.notepia_comments where note_id = p_note) >= 1000 then raise exception 'notepia_comment_limit'; end if;
  if p_parent is null then
    if coalesce(btrim(p_quote), '') = '' or coalesce(p_from, '') !~ '^[A-Za-z0-9+/]+={0,2}$' or coalesce(p_to, '') !~ '^[A-Za-z0-9+/]+={0,2}$' or length(p_from) > 400 or length(p_to) > 400 then raise exception 'notepia_bad'; end if;
    insert into public.notepia_comments (id, note_id, user_id, body, quote, at_from, at_to) values (p_id, p_note, auth.uid(), b, left(p_quote, 300), p_from, p_to) on conflict (id) do nothing;
  else
    update public.notepia_comments set resolved_at = null where id = p_parent and note_id = p_note and parent_id is null;
    if not found then raise exception 'notepia_no_comment'; end if;
    insert into public.notepia_comments (id, note_id, parent_id, user_id, body) values (p_id, p_note, p_parent, auth.uid(), b) on conflict (id) do nothing;
  end if;
  perform public.notepia_signal(p_note, 'comment', '{}'::jsonb);
end $$;

create or replace function public.notepia_comment_edit(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.notepia_comments%rowtype; b text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  perform public.notepia_me();
  select * into c from public.notepia_comments where id = p_id;
  if not found then raise exception 'notepia_no_comment'; end if;
  perform public.notepia_comment_need(c.note_id);
  if c.user_id is distinct from auth.uid() then raise exception 'notepia_forbidden'; end if;
  if char_length(b) not between 1 and 2000 then raise exception 'notepia_bad'; end if;
  update public.notepia_comments set body = b, edited_at = now() where id = p_id and body <> b;
  perform public.notepia_signal(c.note_id, 'comment', '{}'::jsonb);
end $$;

create or replace function public.notepia_comment_resolve(p_id uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.notepia_comments%rowtype;
begin
  perform public.notepia_me();
  select * into c from public.notepia_comments where id = p_id and parent_id is null;
  if not found then raise exception 'notepia_no_comment'; end if;
  if public.notepia_comment_need(c.note_id) = 'view' and c.user_id is distinct from auth.uid() then raise exception 'notepia_forbidden'; end if;
  update public.notepia_comments set resolved_at = case when p_on then coalesce(resolved_at, now()) end where id = p_id;
  perform public.notepia_signal(c.note_id, 'comment', '{}'::jsonb);
end $$;

-- 문단을 나누는 것처럼 글이 새로 만들어지는 편집 뒤에, 편집한 화면이 같은 글의 새 자리를 적는다
create or replace function public.notepia_comment_move(p_id uuid, p_from text, p_to text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.notepia_comments%rowtype;
begin
  perform public.notepia_me();
  select * into c from public.notepia_comments where id = p_id and parent_id is null;
  if not found then raise exception 'notepia_no_comment'; end if;
  perform public.notepia_need(c.note_id, 'edit');
  if coalesce(p_from, '') !~ '^[A-Za-z0-9+/]+={0,2}$' or coalesce(p_to, '') !~ '^[A-Za-z0-9+/]+={0,2}$' or length(p_from) > 400 or length(p_to) > 400 then raise exception 'notepia_bad'; end if;
  update public.notepia_comments set at_from = p_from, at_to = p_to where id = p_id;
  perform public.notepia_signal(c.note_id, 'comment', '{}'::jsonb);
end $$;

create or replace function public.notepia_comment_delete(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.notepia_comments%rowtype;
begin
  perform public.notepia_me();
  select * into c from public.notepia_comments where id = p_id;
  if not found then return; end if;
  if public.notepia_comment_need(c.note_id) <> 'owner' and c.user_id is distinct from auth.uid() then raise exception 'notepia_forbidden'; end if;
  delete from public.notepia_comments where id = p_id;
  perform public.notepia_signal(c.note_id, 'comment', '{}'::jsonb);
end $$;

revoke execute on function public.notepia_comment_need(uuid), public.notepia_comments(uuid), public.notepia_comment_add(uuid, uuid, text, uuid, text, text, text), public.notepia_comment_edit(uuid, text),
  public.notepia_comment_resolve(uuid, boolean), public.notepia_comment_move(uuid, text, text), public.notepia_comment_delete(uuid) from public, anon, authenticated;
grant execute on function public.notepia_comments(uuid), public.notepia_comment_add(uuid, uuid, text, uuid, text, text, text), public.notepia_comment_edit(uuid, text),
  public.notepia_comment_resolve(uuid, boolean), public.notepia_comment_move(uuid, text, text), public.notepia_comment_delete(uuid) to authenticated;
notify pgrst, 'reload schema';

-- ---------- 확인: 표 1, 함수 7 이 나오면 끝 ----------
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname = 'notepia_comments') as "표",
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and (proname = 'notepia_comments' or proname like 'notepia\_comment\_%')) as "함수";
