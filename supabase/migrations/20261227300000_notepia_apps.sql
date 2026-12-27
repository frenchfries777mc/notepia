-- Notepia: 커넥터(다른 앱이 메모를 읽고 고치게 연결하기)와 인증(✓).
-- 여러 번 실행해도 안전하다. notepia_app 으로 시작하는 표 넷과 notepia_app, notepia_api 로 시작하는 함수만 만들고, 이미 있는 표와 함수는 바꾸지 않는다.
-- 잠금 파일(notepia-lock.sql)과 순서가 상관없다. 이 파일은 notepia_role, notepia_need 를 부르기만 하므로 잠금이 켜지면 앱에도 그대로 걸린다.
--
-- 앱은 누구나 만들고 바로 쓴다. 심사는 없다. 인증은 원하는 사람만 신청하고, 관리자(taloric_admins)가 시험해 본 뒤 준다.
-- 이 DB 는 다른 사이트와 같이 쓰므로 앱에 Supabase 로그인 토큰을 주지 않는다. 여기서 만든 토큰은 아래 notepia_api_ 함수에서만 통하고,
-- 그 함수는 메모 읽기, 만들기, 고치기만 한다(지우기, 공유 설정, 이전 버전, 파일은 없다). 토큰, 시크릿, 코드는 sha256 만 저장한다.

create table if not exists public.notepia_apps (
  id          text primary key,
  owner_id    uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  about       text not null default '' check (char_length(about) <= 80),
  home        text not null check (char_length(home) <= 500),   -- 「연결」을 누르면 열리는 앱 주소
  redirects   text[] not null check (cardinality(redirects) between 1 and 10),
  can_write   boolean not null default true,
  secret      text,                                  -- 시크릿의 sha256. 서버가 없는 앱은 null 이고 PKCE 로만 연결한다
  rev         int not null default 1,                -- 보이는 내용이나 주소가 바뀔 때마다 는다. 시험한 것과 인증한 것이 같은지 본다
  proof       text not null default 'none' check (proof in ('none', 'asked', 'verified', 'returned')),
  asked_at    timestamptz,
  proved_at   timestamptz,                           -- 인증하거나 돌려보낸 때
  what        text not null default '',
  how         text not null default '',
  tester      text not null default '',              -- 시험용 계정. 결과가 나오면 지운다
  email       text not null default '',              -- 만든 사람에게 연락할 이메일. 만든 사람과 시험하는 관리자만 본다
  why         text not null default '',              -- 돌려보낸 까닭
  created_at  timestamptz not null default now()
);
create index if not exists notepia_apps_owner_idx on public.notepia_apps (owner_id);
create index if not exists notepia_apps_asked_idx on public.notepia_apps (asked_at) where proof = 'asked';

create table if not exists public.notepia_app_grants (
  app_id     text not null references public.notepia_apps (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  can_write  boolean not null,
  created_at timestamptz not null default now(),
  used_at    timestamptz,
  win        timestamptz not null default now(),     -- 1분에 부른 횟수
  hits       int not null default 0,
  primary key (app_id, user_id)
);
create index if not exists notepia_app_grants_user_idx on public.notepia_app_grants (user_id);

create table if not exists public.notepia_app_codes (
  hash       text primary key,
  app_id     text not null,
  user_id    uuid not null,
  redirect   text not null,
  challenge  text,
  used       boolean not null default false,
  expires_at timestamptz not null,
  foreign key (app_id, user_id) references public.notepia_app_grants (app_id, user_id) on delete cascade
);
create table if not exists public.notepia_app_tokens (
  hash       text primary key,
  kind       text not null check (kind in ('access', 'refresh')),
  app_id     text not null,
  user_id    uuid not null,
  line       uuid not null,                          -- 한 번의 로그인에서 이어진 토큰들
  spent_at   timestamptz,                            -- 새것으로 바꾼 때(refresh)
  expires_at timestamptz not null,
  foreign key (app_id, user_id) references public.notepia_app_grants (app_id, user_id) on delete cascade
);
create index if not exists notepia_app_codes_grant_idx on public.notepia_app_codes (app_id, user_id);
create index if not exists notepia_app_tokens_grant_idx on public.notepia_app_tokens (app_id, user_id);

alter table public.notepia_apps       enable row level security;
alter table public.notepia_app_grants enable row level security;
alter table public.notepia_app_codes  enable row level security;
alter table public.notepia_app_tokens enable row level security;
revoke all on public.notepia_apps, public.notepia_app_grants, public.notepia_app_codes, public.notepia_app_tokens from public, anon, authenticated;
grant all on public.notepia_apps, public.notepia_app_grants, public.notepia_app_codes, public.notepia_app_tokens to service_role;

-- ---------- 안쪽 도우미 (누가 불러도 새는 것이 없게 만들었다) ----------

create or replace function public.notepia_app_hash(p text) returns text
language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;

create or replace function public.notepia_app_random(p_head text) returns text
language sql volatile set search_path = '' as $$ select p_head || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); $$;

-- 인증을 주는 사람인지
create or replace function public.notepia_app_judge() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare r boolean := false;
begin
  if auth.uid() is null or to_regclass('public.taloric_admins') is null then return false; end if;
  execute 'select exists (select 1 from public.taloric_admins where user_id = $1)' into r using auth.uid();
  return r;
end $$;

-- 이름에 적힌 체크 모양은 인증 표시로 속을 수 있어서 뺀다. 안 보이는 글자와 글 방향을 뒤집는 글자도 뺀다
create or replace function public.notepia_app_text(p text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(coalesce(p, ''), U&'[\2713\2714\2611\2705\221A\2BBD\+01F5F8\+01F5F9\200B-\200F\202A-\202E\2060-\2069\FEFF\FE0F]', '', 'g'), '[[:cntrl:][:space:]]+', ' ', 'g'));
$$;

-- 돌아갈 주소로 쓸 수 있는지: https, 내 컴퓨터의 http, 앱이 등록한 주소(myapp://). 브라우저나 운영체제가 실행하는 주소는 막는다
create or replace function public.notepia_app_url_ok(p text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(char_length(p) between 6 and 500 and p !~ '[[:space:][:cntrl:]#\\"<>^`{|}]' and (
       p ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?([/?].*)?$'
    or p ~* '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?([/?].*)?$'
    or (p ~ '^[a-z][a-z0-9+.-]{1,60}:/' and p !~ '^(https?|javascript|data|vbscript|blob|file|filesystem|about|view-source|intent|content|jar|ftps?|sftp|wss?|mailto|tel|sms|chrome|chrome-extension|edge|moz-extension|resource|search|search-ms|shell|ldap|ms-[a-z0-9.-]*|x-apple[a-z0-9.-]*|itms[a-z-]*|market|ssh|telnet|vscode[a-z-]*):')), false);
$$;
-- 내 컴퓨터 주소는 앱이 켤 때마다 번호(포트)가 달라지므로 번호를 빼고 견준다. 나머지는 글자까지 같아야 한다
create or replace function public.notepia_app_url_key(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(p, '^(http://(?:localhost|127\.0\.0\.1|\[::1\])):[0-9]{1,5}(?=[/?]|$)', '\1', 'i');
$$;

create or replace function public.notepia_app_row(p public.notepia_apps) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'about', p.about, 'home', p.home, 'maker', coalesce(nullif(public.notepia_app_text(public.notepia_name(p.owner_id)), ''), '이름 없음'), 'verified', p.proof = 'verified', 'write', p.can_write,
    'mine', p.owner_id is not distinct from auth.uid(),
    'linked', (select jsonb_build_object('write', g.can_write and p.can_write, 'at', g.created_at, 'used_at', g.used_at) from public.notepia_app_grants g where g.app_id = p.id and g.user_id = auth.uid()));
$$;

-- ---------- 커넥터 페이지 ----------

-- p_tab: all(모든 앱) linked(연결된 앱) mine(내가 만든 앱) asks(인증 신청, 관리자만). 한 번에 50개
create or replace function public.notepia_apps(p_tab text default 'all', p_q text default '', p_skip int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); judge boolean := public.notepia_app_judge(); q text := lower(btrim(coalesce(p_q, ''))); items jsonb;
begin
  if p_tab = 'asks' and not judge then raise exception 'notepia_forbidden'; end if;
  select coalesce(jsonb_agg(t.x order by t.n), '[]'::jsonb) into items from (
    select row_number() over w as n, public.notepia_app_row(a) || case when p_tab in ('mine', 'asks') then jsonb_build_object('proof', a.proof, 'asked_at', a.asked_at) else '{}'::jsonb end as x
      from public.notepia_apps a left join public.notepia_app_grants g on g.app_id = a.id and g.user_id = me
     where case p_tab when 'mine' then a.owner_id = me when 'linked' then g.user_id is not null when 'asks' then a.proof = 'asked' else true end
       and (q = '' or position(q in lower(a.name || ' ' || a.about || ' ' || public.notepia_name(a.owner_id))) > 0)
    window w as (order by case when p_tab = 'asks' then a.asked_at end, case when p_tab = 'linked' then g.created_at end desc, case when p_tab = 'all' then a.proof = 'verified' end desc, a.created_at desc, a.id)
    order by n offset greatest(coalesce(p_skip, 0), 0) limit 51) t;
  return jsonb_build_object('items', case when jsonb_array_length(items) > 50 then items - 50 else items end, 'more', jsonb_array_length(items) > 50, 'judge', judge,
    'linked', (select count(*) from public.notepia_app_grants g where g.user_id = me), 'mine', (select count(*) from public.notepia_apps a where a.owner_id = me),
    'asks', case when judge then (select count(*) from public.notepia_apps a where a.proof = 'asked') end);
end $$;

-- 왼쪽 단추에 붙는 숫자: 기다리는 인증 신청. 관리자가 아니면 0
create or replace function public.notepia_app_waiting() returns int
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.notepia_me();
  return case when public.notepia_app_judge() then (select count(*)::int from public.notepia_apps where proof = 'asked') else 0 end;
end $$;

-- 앱 하나. 만든 사람은 설정과 신청 내용까지, 관리자는 신청한 동안 신청 내용까지 본다
create or replace function public.notepia_app(p_app text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); a public.notepia_apps%rowtype; r jsonb; judge boolean := public.notepia_app_judge();
begin
  select * into a from public.notepia_apps where id = p_app;
  if not found then raise exception 'notepia_no_app'; end if;
  r := public.notepia_app_row(a) || jsonb_build_object('judge', judge);
  if a.owner_id = me or (judge and a.proof = 'asked') then
    r := r || jsonb_build_object('redirects', a.redirects, 'rev', a.rev, 'proof', a.proof, 'asked_at', a.asked_at, 'proved_at', a.proved_at, 'what', a.what, 'how', a.how, 'tester', a.tester, 'email', a.email, 'why', a.why, 'secret', a.secret is not null);
  end if;
  return r;
end $$;

-- 만들기(p_app 이 null)와 고치기. 만들 때 서버가 있는 앱이면 시크릿을 한 번만 돌려준다.
-- 이름, 소개, 주소, 권한을 바꾸면 인증이 풀린다. 인증받은 뒤 다른 앱으로 바꿔치기하지 못하게
create or replace function public.notepia_app_save(p_app text, p_name text, p_about text, p_home text, p_redirects jsonb, p_write boolean, p_server boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); a public.notepia_apps%rowtype; nm text := public.notepia_app_text(p_name); ab text := public.notepia_app_text(p_about); hm text := btrim(coalesce(p_home, '')); urls text[]; s text; v text;
begin
  if char_length(nm) not between 1 and 40 or char_length(ab) > 80 then raise exception 'notepia_bad'; end if;
  if not public.notepia_app_url_ok(hm) or hm !~* '^https?://' then raise exception 'notepia_app_home'; end if;
  if jsonb_typeof(p_redirects) is distinct from 'array' then raise exception 'notepia_app_redirect'; end if;
  select array_agg(t.u order by t.n) into urls from (select btrim(x.u) as u, min(x.n) as n from jsonb_array_elements_text(p_redirects) with ordinality x(u, n) where btrim(x.u) <> '' group by 1) t;
  if urls is null or cardinality(urls) > 10 or exists (select 1 from unnest(urls) u where not public.notepia_app_url_ok(u)) then raise exception 'notepia_app_redirect'; end if;
  if p_app is null then
    perform pg_advisory_xact_lock(hashtextextended('notepia_app:' || me::text, 0));
    if (select count(*) from public.notepia_apps where owner_id = me) >= 100 then raise exception 'notepia_app_limit'; end if;
    v := 'ntp_' || left(replace(gen_random_uuid()::text, '-', ''), 20);
    if p_server then s := public.notepia_app_random('nts_'); end if;
    insert into public.notepia_apps (id, owner_id, name, about, home, redirects, can_write, secret) values (v, me, nm, ab, hm, urls, coalesce(p_write, true), public.notepia_app_hash(s));
    return public.notepia_app(v) || jsonb_build_object('new_secret', s);
  end if;
  select * into a from public.notepia_apps where id = p_app and owner_id = me for update;
  if not found then raise exception 'notepia_no_app'; end if;
  if (a.name, a.about, a.home, a.redirects, a.can_write) is distinct from (nm, ab, hm, urls, coalesce(p_write, true)) then
    update public.notepia_apps set name = nm, about = ab, home = hm, redirects = urls, can_write = coalesce(p_write, true), rev = rev + 1, proof = case when proof = 'verified' then 'none' else proof end where id = p_app;
  end if;
  return public.notepia_app(p_app);
end $$;

-- 시크릿을 새로 만든다. 옛것은 바로 못 쓴다
create or replace function public.notepia_app_secret(p_app text) returns text
language plpgsql security definer set search_path = '' as $$
declare s text := public.notepia_app_random('nts_');
begin
  update public.notepia_apps set secret = public.notepia_app_hash(s) where id = p_app and owner_id = public.notepia_me() and secret is not null;
  if not found then raise exception 'notepia_no_app'; end if;
  return s;
end $$;

create or replace function public.notepia_app_drop(p_app text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notepia_apps where id = p_app and owner_id = public.notepia_me();
  if not found then raise exception 'notepia_no_app'; end if;
end $$;

-- ---------- 인증 ----------

create or replace function public.notepia_app_prove(p_app text, p_what text, p_how text, p_email text, p_tester text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if char_length(btrim(coalesce(p_what, ''))) not between 1 and 1000 or char_length(btrim(coalesce(p_how, ''))) not between 1 and 2000 or char_length(coalesce(p_tester, '')) > 300 then raise exception 'notepia_bad'; end if;
  if char_length(coalesce(btrim(p_email), '')) not between 5 and 254 or btrim(p_email) !~ '^[^@[:space:]<>"]+@[^@[:space:]<>"]+\.[^@[:space:]<>"]+$' then raise exception 'notepia_bad_email'; end if;
  update public.notepia_apps set proof = 'asked', asked_at = now(), proved_at = null, why = '', what = btrim(p_what), how = btrim(p_how), email = btrim(p_email), tester = btrim(coalesce(p_tester, ''))
   where id = p_app and owner_id = public.notepia_me() and proof <> 'verified';
  if not found then raise exception 'notepia_no_app'; end if;
  return public.notepia_app(p_app);
end $$;

create or replace function public.notepia_app_unprove(p_app text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.notepia_apps set proof = 'none', asked_at = null, tester = '' where id = p_app and owner_id = public.notepia_me() and proof = 'asked';
  if not found then raise exception 'notepia_no_app'; end if;
  return public.notepia_app(p_app);
end $$;

-- 인증을 주거나(p_ok) 까닭을 적어 돌려보낸다. 시험하는 사이에 앱이 바뀌었으면 다시 보게 한다. 이미 준 인증을 거두는 것도 여기서 한다
create or replace function public.notepia_app_decide(p_app text, p_rev int, p_ok boolean, p_why text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare a public.notepia_apps%rowtype;
begin
  if not public.notepia_app_judge() then raise exception 'notepia_forbidden'; end if;
  if p_ok is null or char_length(coalesce(p_why, '')) > 1000 or (not p_ok and btrim(coalesce(p_why, '')) = '') then raise exception 'notepia_bad'; end if;
  select * into a from public.notepia_apps where id = p_app for update;
  if not found or a.proof not in ('asked', case when p_ok then 'asked' else 'verified' end) then raise exception 'notepia_no_app'; end if;
  if a.proof = 'asked' and a.rev is distinct from p_rev then raise exception 'notepia_app_changed'; end if;
  update public.notepia_apps set proof = case when p_ok then 'verified' else 'returned' end, proved_at = now(), tester = '', why = case when p_ok then '' else btrim(p_why) end where id = p_app;
end $$;

-- ---------- 연결 허용 ----------

-- 허용 화면에 보일 것. 주소가 등록된 것과 다르면 여기서 멈춘다(그 주소로 돌려보내지도 않는다)
create or replace function public.notepia_app_consent(p_app text, p_redirect text, p_write boolean, p_challenge text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare a public.notepia_apps%rowtype;
begin
  perform public.notepia_me();
  select * into a from public.notepia_apps where id = p_app;
  if not found then raise exception 'notepia_no_app'; end if;
  if not public.notepia_app_url_ok(p_redirect) or not exists (select 1 from unnest(a.redirects) u where public.notepia_app_url_key(u) = public.notepia_app_url_key(p_redirect)) then raise exception 'notepia_app_redirect_unknown'; end if;
  if (p_challenge is null and a.secret is null) or p_challenge !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'notepia_app_pkce'; end if;
  return public.notepia_app_row(a) || jsonb_build_object('write', a.can_write and coalesce(p_write, false));
end $$;

create or replace function public.notepia_app_allow(p_app text, p_redirect text, p_write boolean, p_challenge text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); r jsonb := public.notepia_app_consent(p_app, p_redirect, p_write, p_challenge); c text := public.notepia_app_random('ntc_');
begin
  insert into public.notepia_app_grants (app_id, user_id, can_write) values (p_app, me, (r ->> 'write')::boolean)
    on conflict (app_id, user_id) do update set can_write = excluded.can_write;
  delete from public.notepia_app_codes where expires_at < now() - interval '1 day';
  delete from public.notepia_app_tokens where user_id = me and expires_at < now();
  insert into public.notepia_app_codes (hash, app_id, user_id, redirect, challenge, expires_at) values (public.notepia_app_hash(c), p_app, me, p_redirect, p_challenge, now() + interval '5 minutes');
  return c;
end $$;

create or replace function public.notepia_app_unlink(p_app text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notepia_app_grants where app_id = p_app and user_id = public.notepia_me();
end $$;

-- ---------- 토큰 (서버만 부른다) ----------
-- 틀렸을 때도 기록을 남겨야 하는 곳이 있어서 오류를 내지 않고 {error} 를 돌려준다. 이름은 OAuth 2.0 규칙(RFC 6749)대로다

create or replace function public.notepia_api_token(p_app text, p_secret text, p_grant text, p_code text default null, p_redirect text default null, p_verifier text default null, p_refresh text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.notepia_apps%rowtype; c public.notepia_app_codes%rowtype; t public.notepia_app_tokens%rowtype; g public.notepia_app_grants%rowtype; who uuid; ln uuid; acc text := public.notepia_app_random('nta_'); ref text := public.notepia_app_random('ntr_');
begin
  select * into a from public.notepia_apps where id = p_app;
  if not found or (a.secret is not null and a.secret is distinct from public.notepia_app_hash(p_secret)) or (a.secret is null and coalesce(p_secret, '') <> '') then return jsonb_build_object('error', 'invalid_client'); end if;
  if p_grant = 'authorization_code' then
    select * into c from public.notepia_app_codes where hash = public.notepia_app_hash(p_code) and app_id = p_app for update;
    if not found then return jsonb_build_object('error', 'invalid_grant'); end if;
    if c.used then   -- 한 번 쓴 코드가 또 왔다: 새어 나갔을 수 있으니 그 코드로 받은 토큰을 거둔다
      delete from public.notepia_app_tokens where app_id = p_app and user_id = c.user_id and line = md5(c.hash)::uuid;
      return jsonb_build_object('error', 'invalid_grant');
    end if;
    if c.expires_at < now() or c.redirect is distinct from p_redirect
       or (c.challenge is not null and c.challenge is distinct from rtrim(translate(encode(sha256(convert_to(coalesce(p_verifier, ''), 'UTF8')), 'base64'), '+/', '-_'), '='))
       or (c.challenge is null and p_verifier is not null) then return jsonb_build_object('error', 'invalid_grant'); end if;
    update public.notepia_app_codes set used = true where hash = c.hash;
    who := c.user_id; ln := md5(c.hash)::uuid;
  elsif p_grant = 'refresh_token' then
    select * into t from public.notepia_app_tokens where hash = public.notepia_app_hash(p_refresh) and kind = 'refresh' and app_id = p_app for update;
    if not found or t.expires_at < now() then return jsonb_build_object('error', 'invalid_grant'); end if;
    if t.spent_at < now() - interval '1 minute' then   -- 이미 바꾼 것이 늦게 또 왔다. 바로 다시 온 것은 답을 못 받은 앱일 수 있어 봐준다
      delete from public.notepia_app_tokens where line = t.line;
      return jsonb_build_object('error', 'invalid_grant');
    end if;
    update public.notepia_app_tokens set spent_at = coalesce(spent_at, now()) where hash = t.hash;
    who := t.user_id; ln := t.line;
  else return jsonb_build_object('error', 'unsupported_grant_type');
  end if;
  select * into g from public.notepia_app_grants where app_id = p_app and user_id = who;
  delete from public.notepia_app_tokens where app_id = p_app and user_id = who and (expires_at < now() or spent_at < now() - interval '30 days');
  if (select count(*) from public.notepia_app_tokens where app_id = p_app and user_id = who and expires_at > now()) >= 1000 then return jsonb_build_object('error', 'slow_down'); end if;
  insert into public.notepia_app_tokens (hash, kind, app_id, user_id, line, expires_at) values
    (public.notepia_app_hash(acc), 'access', p_app, who, ln, now() + interval '1 hour'), (public.notepia_app_hash(ref), 'refresh', p_app, who, ln, now() + interval '180 days');
  return jsonb_build_object('access_token', acc, 'token_type', 'Bearer', 'expires_in', 3600, 'refresh_token', ref, 'scope', case when g.can_write and a.can_write then 'read write' else 'read' end);
end $$;

-- 앱이 스스로 연결을 끊는다. 가진 토큰 하나면 그 로그인의 토큰이 모두 끝난다
create or replace function public.notepia_api_revoke(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.notepia_app_tokens where line in (select line from public.notepia_app_tokens where hash = public.notepia_app_hash(p_token));
$$;

-- ---------- 메모 API (서버만 부른다) ----------

-- 토큰을 확인하고, 이 거래 동안만 그 사람이 부른 것으로 한다. 그래서 권한과 잠금은 화면이 쓰는 것과 같은 함수가 정한다
create or replace function public.notepia_api_enter(p_token text, p_write boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.notepia_app_tokens%rowtype; a public.notepia_apps%rowtype; g public.notepia_app_grants%rowtype; able boolean;
begin
  select * into t from public.notepia_app_tokens where hash = public.notepia_app_hash(p_token) and kind = 'access' and expires_at > now();
  if not found then raise exception 'notepia_token'; end if;
  select * into a from public.notepia_apps where id = t.app_id;
  select * into g from public.notepia_app_grants where app_id = t.app_id and user_id = t.user_id for update;
  if not found then raise exception 'notepia_token'; end if;
  able := a.can_write and g.can_write;
  if p_write and not able then raise exception 'notepia_scope'; end if;
  if g.win > now() - interval '1 minute' and g.hits >= 120 then raise exception 'notepia_slow'; end if;
  update public.notepia_app_grants set used_at = now(), hits = case when win > now() - interval '1 minute' then hits + 1 else 1 end, win = case when win > now() - interval '1 minute' then win else now() end where app_id = t.app_id and user_id = t.user_id;
  perform set_config('request.jwt.claim.sub', t.user_id::text, true), set_config('request.jwt.claims', jsonb_build_object('sub', t.user_id, 'role', 'authenticated', 'session_id', 'app')::text, true);
  return jsonb_build_object('app', t.app_id, 'name', a.name, 'write', able);
end $$;

-- 내 메모와 초대받은 메모만. 주소만 아는 공개 메모, 잠긴 메모, 지우는 중인 메모는 없는 것으로 답한다
create or replace function public.notepia_api_has(p_note uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.notepia_role(p_note) is not null and exists (select 1 from public.notepia_notes n where n.id = p_note and n.trashed_at is null
    and (n.owner_id = auth.uid() or exists (select 1 from public.notepia_members m where m.note_id = n.id and m.user_id = auth.uid())));
$$;

create or replace function public.notepia_api_me(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i jsonb := public.notepia_api_enter(p_token, false);
begin   -- 번호는 앱마다 다르게 준다. 다른 앱이나 다른 사이트의 번호와 맞춰 볼 수 없게
  return jsonb_build_object('id', left(public.notepia_app_hash((i ->> 'app') || ':' || auth.uid()::text), 32), 'name', public.notepia_name(auth.uid()), 'scope', case when (i ->> 'write')::boolean then 'read write' else 'read' end);
end $$;

create or replace function public.notepia_api_list(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_api_enter(p_token, false);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x -> 'id', 'title', x -> 'title', 'updated_at', x -> 'updated_at', 'role', x -> 'role', 'shared', x -> 'shared') order by n)
    from jsonb_array_elements(public.notepia_list()) with ordinality l(x, n) where not (x ->> 'trashed')::boolean and public.notepia_role((x ->> 'id')::uuid) is not null), '[]'::jsonb);
end $$;

create or replace function public.notepia_api_read(p_token text, p_note uuid, p_write boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_api_enter(p_token, p_write);
  if not public.notepia_api_has(p_note) then raise exception 'notepia_not_found'; end if;
  if p_write then perform public.notepia_need(p_note, 'edit'); end if;
  return public.notepia_info(p_note) || public.notepia_pull(p_note, 0);
end $$;

create or replace function public.notepia_api_new(p_token text, p_title text, p_data text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform public.notepia_api_enter(p_token, true);
  v := public.notepia_create();
  if p_data is not null then perform public.notepia_push(v, p_data); end if;
  if coalesce(p_title, '') <> '' then perform public.notepia_rename(v, p_title); end if;
  return public.notepia_info(v);
end $$;

-- p_was: 고치기 전 글(편집기 JSON). 앱이 글을 망가뜨려도 되돌릴 수 있게 이전 버전으로 남긴다. 이전 버전 기능이 없는 DB 면 그냥 넘어간다
create or replace function public.notepia_api_edit(p_token text, p_note uuid, p_title text default null, p_data text default null, p_was json default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_api_enter(p_token, true);
  if not public.notepia_api_has(p_note) then raise exception 'notepia_not_found'; end if;
  perform public.notepia_need(p_note, 'edit');
  if p_was is not null and to_regprocedure('public.notepia_version_save(uuid,text,json,timestamptz,boolean)') is not null then
    begin
      execute 'select public.notepia_version_save($1, (select title from public.notepia_notes where id = $1), $2, null, not exists (select 1 from public.notepia_versions where note_id = $1 and keep and saved_at > now() - interval ''10 minutes''))' using p_note, p_was;
    exception when raise_exception then null;   -- 너무 자주 남겼을 때. 고치기는 막지 않는다
    end;
  end if;
  if p_data is not null then perform public.notepia_push(p_note, p_data); end if;
  if p_title is not null then perform public.notepia_rename(p_note, p_title); end if;
  return public.notepia_info(p_note);
end $$;

-- ---------- 부를 수 있는 사람 ----------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'notepia\_app%' or p.proname like 'notepia\_api\_%') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'notepia\_api\_%' then execute format('grant execute on function %s to service_role', f.sig);
    elsif f.proname in ('notepia_apps', 'notepia_app', 'notepia_app_waiting', 'notepia_app_save', 'notepia_app_secret', 'notepia_app_drop', 'notepia_app_prove', 'notepia_app_unprove', 'notepia_app_decide', 'notepia_app_consent', 'notepia_app_allow', 'notepia_app_unlink') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
notify pgrst, 'reload schema';

-- ---------- 확인: 표 4, 함수 28 이 나오면 끝 ----------
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'notepia\_app%') as "표",
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'notepia\_app%' or proname like 'notepia\_api\_%')) as "함수";
