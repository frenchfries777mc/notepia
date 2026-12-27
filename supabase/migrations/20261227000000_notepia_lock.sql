-- Notepia: 메모 잠금. 잠근 메모는 비밀번호나 지문·얼굴로 열기 전에는 서버가 내용을 주지 않는다.
-- 여러 번 실행해도 안전하다. 새 표 넷과 함수들을 만들고, 이미 있는 notepia_role, notepia_need 를 "잠겨 있으면 거절" 하도록 바꾼다.
-- notepia.sql(맨 처음 것)이나 notepia-folders.sql 을 나중에 다시 실행했으면 이 파일도 다시 실행해야 한다. 그 두 함수가 옛것으로 돌아가 잠금이 풀리기 때문이다.
--
-- 잠금은 건 사람에게만 걸린다. 함께 쓰는 메모를 내가 잠가도 다른 사람은 그대로 본다. 공개 메모는 로그인 없이도 열리므로 잠글 수 없다.
-- 열면 그 로그인(session_id)에서 그 메모만 3분 동안 열리고, 화면이 열어 둔 동안 계속 늘린다. 나가면 바로 닫는다.
-- 권한을 notepia_role, notepia_need 로 확인하는 것(본문, 이전 버전, AI 대화, 파일, 실시간, 공유, 지우기)은 모두 같이 막힌다.
-- 암호화는 아니다. DB 를 직접 볼 수 있는 관리자는 내용을 볼 수 있다.

create extension if not exists pgcrypto with schema extensions;

-- 사람마다 하나인 잠금 비밀번호
create table if not exists public.notepia_lockers (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  hash       text not null,                 -- bcrypt
  fails      int not null default 0,        -- 잇달아 틀린 횟수
  wait_until timestamptz,                   -- 이때까지는 맞는 비밀번호도 받지 않는다
  reset_at   timestamptz                    -- 비밀번호를 잊었다고 한 뒤 하루. 지나면 새로 정할 수 있고, 그 전에 제대로 열면 취소된다
);
-- 지문·얼굴: 패스키(WebAuthn PRF)가 지문을 확인한 뒤에만 내주는 비밀값의 sha256. 비밀값 자체는 어디에도 저장하지 않는다
create table if not exists public.notepia_lock_keys (
  user_id uuid not null references public.notepia_lockers (user_id) on delete cascade,
  cred    text not null check (char_length(cred) between 1 and 1400),
  hash    text not null,
  primary key (user_id, cred)
);
create table if not exists public.notepia_locks (
  user_id uuid not null references public.notepia_lockers (user_id) on delete cascade,
  note_id uuid not null references public.notepia_notes (id) on delete cascade,
  key     text not null default encode(extensions.gen_random_bytes(32), 'base64'),   -- 기기에 남는 못 올린 편집을 감추는 열쇠. 연 사람에게만 준다
  primary key (user_id, note_id)
);
create index if not exists notepia_locks_note_idx on public.notepia_locks (note_id);
create table if not exists public.notepia_unlocks (
  user_id    uuid not null,
  note_id    uuid not null,
  session_id text not null,
  until      timestamptz not null,
  primary key (user_id, note_id, session_id),
  foreign key (user_id, note_id) references public.notepia_locks (user_id, note_id) on delete cascade
);

alter table public.notepia_lockers   enable row level security;
alter table public.notepia_lock_keys enable row level security;
alter table public.notepia_locks     enable row level security;
alter table public.notepia_unlocks   enable row level security;
revoke all on public.notepia_lockers, public.notepia_lock_keys, public.notepia_locks, public.notepia_unlocks from public, anon, authenticated;
grant all on public.notepia_lockers, public.notepia_lock_keys, public.notepia_locks, public.notepia_unlocks to service_role;

-- ---------- 안쪽 도우미 ----------

create or replace function public.notepia_session() returns text
language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '');
$$;

-- 지금 부른 사람에게 닫혀 있는 메모인지
create or replace function public.notepia_shut(p_note uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.notepia_locks l where l.user_id = auth.uid() and l.note_id = p_note
    and not exists (select 1 from public.notepia_unlocks u where u.user_id = l.user_id and u.note_id = l.note_id and u.session_id = public.notepia_session() and u.until > now()));
$$;

-- 잠금을 빼고 본 권한. notepia.sql 의 notepia_role 과 같다
create or replace function public.notepia_access(p_note uuid) returns text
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

create or replace function public.notepia_role(p_note uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when not public.notepia_shut(p_note) then public.notepia_access(p_note) end;
$$;

create or replace function public.notepia_need(p_note uuid, p_level text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare r text := public.notepia_access(p_note);
begin
  if r is null then raise exception 'notepia_not_found'; end if;
  if public.notepia_shut(p_note) then raise exception 'notepia_locked'; end if;
  if (p_level = 'owner' and r <> 'owner') or (p_level = 'edit' and r = 'view') then raise exception 'notepia_forbidden'; end if;
  return r;
end $$;

-- 비밀번호나 지문의 비밀값을 확인한다. 맞으면 {ok: true}, 틀리면 {ok: false, wait: 기다릴 초}.
-- 오류를 내면 틀린 횟수까지 되돌아가므로 값으로 돌려준다. 다섯 번 틀리면 1분, 그 뒤로 두 배씩 한 시간까지 기다린다.
create or replace function public.notepia_lock_check(p_password text, p_secret text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); k public.notepia_lockers%rowtype; good boolean; w int;
begin
  select * into k from public.notepia_lockers where user_id = me for update;   -- 한꺼번에 여러 번 넣어 보지 못하게 줄을 세운다
  if not found then raise exception 'notepia_no_password'; end if;
  if p_secret is not null then
    good := exists (select 1 from public.notepia_lock_keys y where y.user_id = me and y.hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex'));
    if not good then return jsonb_build_object('ok', false, 'wait', 0); end if;   -- 찍어서 맞힐 수 없는 값이라 세지 않는다
  else
    if k.wait_until > now() then return jsonb_build_object('ok', false, 'wait', ceil(extract(epoch from k.wait_until - now()))::int); end if;
    good := coalesce(k.hash = extensions.crypt(p_password, k.hash), false);
    if not good then
      w := case when k.fails >= 4 then least(3600, 60 * power(2, least(k.fails - 4, 10)))::int else 0 end;
      update public.notepia_lockers set fails = fails + 1, wait_until = now() + make_interval(secs => w) where user_id = me;
      return jsonb_build_object('ok', false, 'wait', w);
    end if;
  end if;
  update public.notepia_lockers set fails = 0, wait_until = null, reset_at = null where user_id = me;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- 화면이 부르는 함수 ----------

-- 비밀번호가 있는지, 언제 새로 정할 수 있는지, 등록한 지문들, 내가 잠근 메모들
create or replace function public.notepia_lock_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.notepia_me();
begin
  return jsonb_build_object(
    'set', exists (select 1 from public.notepia_lockers where user_id = me),
    'reset_at', (select reset_at from public.notepia_lockers where user_id = me),
    'keys', coalesce((select jsonb_agg(cred) from public.notepia_lock_keys where user_id = me), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(note_id) from public.notepia_locks where user_id = me), '[]'::jsonb));
end $$;

-- 비밀번호 정하기와 바꾸기. 잊었다고 한 지 하루가 지났으면 지금 비밀번호 없이 정하고, 등록한 지문은 모두 지운다
create or replace function public.notepia_lock_password(p_new text, p_old text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); k public.notepia_lockers%rowtype; r jsonb;
begin
  if p_new is null or char_length(p_new) < 4 or octet_length(p_new) > 72 then raise exception 'notepia_bad_password'; end if;   -- bcrypt 는 72바이트까지만 본다
  select * into k from public.notepia_lockers where user_id = me for update;
  if not found then
    insert into public.notepia_lockers (user_id, hash) values (me, extensions.crypt(p_new, extensions.gen_salt('bf', 10))) on conflict do nothing;
    if not found then raise exception 'notepia_has_password'; end if;
    return jsonb_build_object('ok', true);
  end if;
  if p_old is null and k.reset_at <= now() then
    delete from public.notepia_lock_keys where user_id = me;
  elsif p_old is null then raise exception 'notepia_has_password';
  else
    r := public.notepia_lock_check(p_old, null); if not (r ->> 'ok')::boolean then return r; end if;
  end if;
  update public.notepia_lockers set hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), fails = 0, wait_until = null, reset_at = null where user_id = me;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.notepia_lock_forgot() returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare t timestamptz;
begin
  update public.notepia_lockers set reset_at = coalesce(reset_at, now() + interval '1 day') where user_id = public.notepia_me() returning reset_at into t;
  return t;
end $$;

-- 지문 등록. 열어 둔 화면을 잠깐 만진 사람이 자기 지문을 넣지 못하게 비밀번호를 같이 받는다
create or replace function public.notepia_lock_key(p_cred text, p_secret text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); r jsonb;
begin
  if p_cred is null or p_secret is null or char_length(p_secret) < 43 or char_length(p_secret) > 200 then raise exception 'notepia_bad'; end if;
  r := public.notepia_lock_check(p_password, null); if not (r ->> 'ok')::boolean then return r; end if;
  if (select count(*) from public.notepia_lock_keys where user_id = me) >= 20 then raise exception 'notepia_bad'; end if;
  insert into public.notepia_lock_keys (user_id, cred, hash) values (me, p_cred, encode(sha256(convert_to(p_secret, 'UTF8')), 'hex')) on conflict (user_id, cred) do update set hash = excluded.hash;
  return r;
end $$;
create or replace function public.notepia_lock_key_drop(p_cred text) returns void
language sql security definer set search_path = '' as $$
  delete from public.notepia_lock_keys where user_id = auth.uid() and cred = p_cred;
$$;

-- 메모 잠그기. 보고 있던 화면은 나갈 때까지 열어 둔다. 돌려주는 값은 notepia_locks.key
create or replace function public.notepia_lock(p_note uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); v text;
begin
  perform 1 from public.notepia_notes where id = p_note for update;   -- 그 사이에 공개로 바뀌지 않게
  perform public.notepia_need(p_note, 'view');
  if not exists (select 1 from public.notepia_lockers where user_id = me) then raise exception 'notepia_no_password'; end if;
  if (select is_public from public.notepia_notes where id = p_note) then raise exception 'notepia_lock_public'; end if;
  insert into public.notepia_locks (user_id, note_id) values (me, p_note) on conflict do nothing;
  select key into v from public.notepia_locks where user_id = me and note_id = p_note;
  insert into public.notepia_unlocks values (me, p_note, public.notepia_session(), now() + interval '3 minutes') on conflict (user_id, note_id, session_id) do update set until = excluded.until;
  return v;
end $$;
-- 잠금을 아예 없애기. 열어 둔 메모만
create or replace function public.notepia_lock_off(p_note uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_need(p_note, 'view');
  delete from public.notepia_locks where user_id = public.notepia_me() and note_id = p_note;
end $$;

create or replace function public.notepia_unlock(p_note uuid, p_password text default null, p_secret text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); r jsonb; v text;
begin
  r := public.notepia_lock_check(p_password, p_secret); if not (r ->> 'ok')::boolean then return r; end if;
  delete from public.notepia_unlocks where user_id = me and until < now();
  select key into v from public.notepia_locks where user_id = me and note_id = p_note;
  if v is not null then
    insert into public.notepia_unlocks values (me, p_note, public.notepia_session(), now() + interval '3 minutes') on conflict (user_id, note_id, session_id) do update set until = excluded.until;
  end if;
  return r || jsonb_build_object('key', v);
end $$;
-- 열어 둔 동안 늘리기. 이미 닫혔으면 거짓이고 다시 열리지 않는다
create or replace function public.notepia_lock_keep(p_note uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.notepia_unlocks set until = now() + interval '3 minutes' where user_id = auth.uid() and note_id = p_note and session_id = public.notepia_session() and until > now();
  return found;
end $$;
create or replace function public.notepia_relock(p_note uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.notepia_unlocks where user_id = auth.uid() and note_id = p_note and session_id = public.notepia_session();
$$;

-- 주인이 잠근 메모는 공개로 바꿀 수 없다. 공개하면 로그인하지 않고도 열리기 때문이다
create or replace function public.notepia_lock_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.notepia_locks where note_id = new.id and user_id = new.owner_id) then raise exception 'notepia_lock_public'; end if;
  return new;
end $$;
drop trigger if exists notepia_lock_guard on public.notepia_notes;
create trigger notepia_lock_guard before update of is_public on public.notepia_notes for each row when (new.is_public and not old.is_public) execute function public.notepia_lock_guard();

-- 폴더와 즐겨찾기는 내용을 보여 주지 않으므로 잠긴 채로도 옮길 수 있게 한다(notepia-folders.sql 의 두 함수에서 확인하는 곳만 바뀜)
create or replace function public.notepia_put(p_note uuid, p_folder uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me();
begin
  if public.notepia_access(p_note) is null then raise exception 'notepia_not_found'; end if;
  if p_folder is not null and not exists (select 1 from public.notepia_folders where id = p_folder and user_id = me) then raise exception 'notepia_no_folder'; end if;
  insert into public.notepia_places (user_id, note_id, folder_id) values (me, p_note, p_folder)
    on conflict (user_id, note_id) do update set folder_id = excluded.folder_id;
end $$;
create or replace function public.notepia_star(p_note uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me();
begin
  if public.notepia_access(p_note) is null then raise exception 'notepia_not_found'; end if;
  insert into public.notepia_places (user_id, note_id, starred) values (me, p_note, coalesce(p_on, false))
    on conflict (user_id, note_id) do update set starred = excluded.starred;
end $$;

-- ---------- 부를 수 있는 사람 ----------

revoke execute on function public.notepia_session(), public.notepia_shut(uuid), public.notepia_access(uuid), public.notepia_lock_check(text, text), public.notepia_lock_guard(),
  public.notepia_lock_state(), public.notepia_lock_password(text, text), public.notepia_lock_forgot(), public.notepia_lock_key(text, text, text), public.notepia_lock_key_drop(text),
  public.notepia_lock(uuid), public.notepia_lock_off(uuid), public.notepia_unlock(uuid, text, text), public.notepia_lock_keep(uuid), public.notepia_relock(uuid),
  public.notepia_put(uuid, uuid), public.notepia_star(uuid, boolean) from public, anon, authenticated;
grant execute on function
  public.notepia_lock_state(), public.notepia_lock_password(text, text), public.notepia_lock_forgot(), public.notepia_lock_key(text, text, text), public.notepia_lock_key_drop(text),
  public.notepia_lock(uuid), public.notepia_lock_off(uuid), public.notepia_unlock(uuid, text, text), public.notepia_lock_keep(uuid), public.notepia_relock(uuid),
  public.notepia_put(uuid, uuid), public.notepia_star(uuid, boolean) to authenticated;
notify pgrst, 'reload schema';

-- ---------- 확인: 표 4, 잠금 1 이 나오면 끝 ----------
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relname in ('notepia_lockers', 'notepia_lock_keys', 'notepia_locks', 'notepia_unlocks')) as "표",
       (select count(*) from pg_proc where oid = 'public.notepia_role(uuid)'::regprocedure and prosrc like '%notepia_shut%') as "잠금";
