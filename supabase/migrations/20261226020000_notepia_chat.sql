-- Notepia: 메모 옆 AI 대화를 계정에 저장해서 다른 기기에서도 이어지게 한다.
-- 여러 번 실행해도 안전하다. notepia_chats 표와 함수 둘만 만들고, 다른 표는 건드리지 않는다.
-- 대화는 쓴 사람만 본다. 함께 쓰는 메모라도 주인이나 다른 사람에게는 보이지 않는다. 메모나 계정을 지우면 같이 지워진다.

create table if not exists public.notepia_chats (
  note_id uuid not null references public.notepia_notes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  id      uuid not null,                       -- 화면이 만든다. 같은 말을 두 번 보내도 하나만 남는다
  mine    boolean not null,                    -- 내가 쓴 말이면 참, AI 답이면 거짓
  body    text not null check (char_length(body) between 1 and 20000),
  quote   text check (char_length(quote) <= 1000),
  said_at timestamptz not null,
  primary key (note_id, user_id, id)
);
create index if not exists notepia_chats_user_idx on public.notepia_chats (user_id);
alter table public.notepia_chats enable row level security;
revoke all on public.notepia_chats from public, anon, authenticated;
grant all on public.notepia_chats to service_role;

-- 새로 생긴 말(p_add)을 넣고, 내 최근 대화 80개를 오래된 순서로 돌려준다. 메모 하나에 200개까지 남긴다.
create or replace function public.notepia_chat(p_note uuid, p_add jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or public.notepia_role(p_note) is null then raise exception 'notepia_not_found'; end if;
  if jsonb_typeof(p_add) = 'array' and jsonb_array_length(p_add) > 0 then
    insert into public.notepia_chats (note_id, user_id, id, mine, body, quote, said_at)
    select p_note, me, public.notepia_uuid(e ->> 'i'), e ->> 'r' = 'me', left(e ->> 't', 20000), left(e ->> 'q', 1000), least(to_timestamp((e ->> 'a')::bigint / 1000.0), now())
    from jsonb_array_elements(p_add) with ordinality x (e, n)
    where n <= 100 and public.notepia_uuid(e ->> 'i') is not null and e ->> 'r' in ('me', 'ai') and e ->> 't' <> '' and e ->> 'a' ~ '^[0-9]{1,14}$'
    on conflict do nothing;
    delete from public.notepia_chats c where c.note_id = p_note and c.user_id = me and c.id in
      (select o.id from public.notepia_chats o where o.note_id = p_note and o.user_id = me order by o.said_at desc, o.mine, o.id offset 200);
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('i', c.id, 'r', case when c.mine then 'me' else 'ai' end, 't', c.body, 'q', c.quote, 'a', floor(extract(epoch from c.said_at) * 1000)::bigint) order by c.said_at, c.mine desc, c.id), '[]')
    from (select * from public.notepia_chats o where o.note_id = p_note and o.user_id = me order by o.said_at desc, o.mine, o.id limit 80) c);
end $$;

create or replace function public.notepia_chat_clear(p_note uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.notepia_chats where note_id = p_note and user_id = auth.uid();
$$;

revoke execute on function public.notepia_chat(uuid, jsonb), public.notepia_chat_clear(uuid) from public, anon, authenticated;
grant execute on function public.notepia_chat(uuid, jsonb), public.notepia_chat_clear(uuid) to authenticated;
notify pgrst, 'reload schema';

-- ---------- 확인: 표 1, 함수 2 가 나오면 끝 ----------
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname = 'notepia_chats') as "표",
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('notepia_chat', 'notepia_chat_clear')) as "함수";
