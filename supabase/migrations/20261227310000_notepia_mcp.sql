-- Notepia: MCP. Claude, ChatGPT 같은 AI 앱이 주소 하나로 연결하게 한다. notepia-apps.sql 을 먼저 실행해야 한다.
-- 여러 번 실행해도 안전하다. notepia-apps.sql 을 나중에 다시 실행했으면 이 파일도 다시 실행한다(안 그러면 「모든 앱」에 AI 앱이 섞여 보인다).
--
-- AI 앱은 사람이 만들어 두지 않고 연결할 때 스스로 등록한다(OAuth 동적 등록). 그런 앱은 notepia_apps 에 만든 사람(owner_id) 없이 번호 ntm_ 으로 들어간다.
-- 번호는 이름과 돌아갈 주소로 정해져서, 같은 앱이 몇 번을 등록해도 한 줄이다. 권한, 토큰, 잠금은 다른 앱과 똑같이 사람마다 따로다.

do $$ begin if to_regclass('public.notepia_apps') is null then raise exception 'notepia-apps.sql 을 먼저 실행해 주세요.'; end if; end $$;
alter table public.notepia_apps alter column owner_id drop not null;

-- AI 앱의 등록(서버만 부른다). 쓸 수 없는 주소는 빼고, 남는 것이 없으면 오류
create or replace function public.notepia_api_client(p_name text, p_redirects jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := coalesce(nullif(btrim(left(public.notepia_app_text(p_name), 40)), ''), 'MCP 앱'); urls text[]; v text;
begin
  if jsonb_typeof(p_redirects) is distinct from 'array' then return jsonb_build_object('error', 'invalid_redirect_uri'); end if;
  select array_agg(t.u order by t.k) into urls from (
    select public.notepia_app_url_key(x.u) as k, min(x.u) as u from jsonb_array_elements_text(p_redirects) x(u) where public.notepia_app_url_ok(x.u) group by 1 order by 1 limit 10) t;
  if urls is null then return jsonb_build_object('error', 'invalid_redirect_uri'); end if;
  v := 'ntm_' || left(public.notepia_app_hash(nm || E'\n' || (select string_agg(public.notepia_app_url_key(u), E'\n' order by public.notepia_app_url_key(u)) from unnest(urls) u)), 40);
  -- 등록만 하고 아무도 허용하지 않은 것은 7일 뒤에, 또는 5000개를 넘으면 오래된 것부터 지운다
  delete from public.notepia_apps a where a.owner_id is null and a.id <> v and not exists (select 1 from public.notepia_app_grants g where g.app_id = a.id)
    and (a.created_at < now() - interval '7 days' or a.id in (select b.id from public.notepia_apps b where b.owner_id is null and not exists (select 1 from public.notepia_app_grants g where g.app_id = b.id) order by b.created_at desc offset 5000));
  insert into public.notepia_apps (id, owner_id, name, home, redirects, can_write) values (v, null, nm, '', urls, true) on conflict (id) do update set created_at = now();
  return jsonb_build_object('id', v, 'name', nm, 'redirects', urls);
end $$;

-- 찾기용으로 여러 메모를 한 번에(서버만 부른다). 6MB 쯤에서 끊고, 다음에 읽을 차례를 next 로 준다. 볼 수 없는 메모는 빠진다
create or replace function public.notepia_api_many(p_token text, p_notes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x text; v uuid; r jsonb; items jsonb := '[]'::jsonb; total bigint := 0; i int := 0;
begin
  perform public.notepia_api_enter(p_token, false);
  if jsonb_typeof(p_notes) is distinct from 'array' or jsonb_array_length(p_notes) > 50 then raise exception 'notepia_bad'; end if;
  for x in select jsonb_array_elements_text(p_notes) loop
    exit when total > 6000000;
    i := i + 1; v := public.notepia_uuid(x);
    if v is null or not public.notepia_api_has(v) then continue; end if;
    r := public.notepia_pull(v, 0); total := total + length(r::text);
    items := items || jsonb_build_array(r || jsonb_build_object('id', v));
  end loop;
  return jsonb_build_object('items', items, 'next', i);
end $$;

-- 메모 지우기(서버만 부른다). 스스로 등록한 AI 앱만, 주인만. 엉뚱한 메모를 지우지 않게 제목이 맞을 때만 지운다(빈칸은 견주지 않는다).
-- 화면처럼 먼저 표시해서 함께 보던 사람을 내보내고 지운다. 파일은 SQL 로 지울 수 없어서 이름을 돌려주고, 서버가 저장소 API 로 지운다
create or replace function public.notepia_api_delete(p_token text, p_note uuid, p_title text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i jsonb := public.notepia_api_enter(p_token, true); t text; files jsonb; gap text := '[[:space:]\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]+';
begin
  if i ->> 'app' not like 'ntm\_%' then raise exception 'notepia_forbidden'; end if;
  if not public.notepia_api_has(p_note) then raise exception 'notepia_not_found'; end if;
  perform public.notepia_need(p_note, 'owner');
  select n.title into t from public.notepia_notes n where n.id = p_note for update;
  if regexp_replace(normalize(coalesce(t, '')), gap, '', 'g') <> regexp_replace(normalize(coalesce(p_title, '')), gap, '', 'g') then raise exception 'notepia_title'; end if;
  select coalesce(jsonb_agg(o.name), '[]'::jsonb) into files from storage.objects o where o.bucket_id = 'notepia' and o.name like p_note::text || '/%';
  perform public.notepia_trash(p_note, true), public.notepia_delete(p_note);
  return jsonb_build_object('title', t, 'files', files);
end $$;

-- 커넥터 목록: notepia-apps.sql 의 것에서, 스스로 등록한 AI 앱을 「모든 앱」에서만 뺐다
create or replace function public.notepia_apps(p_tab text default 'all', p_q text default '', p_skip int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := public.notepia_me(); judge boolean := public.notepia_app_judge(); q text := lower(btrim(coalesce(p_q, ''))); items jsonb;
begin
  if p_tab = 'asks' and not judge then raise exception 'notepia_forbidden'; end if;
  select coalesce(jsonb_agg(t.x order by t.n), '[]'::jsonb) into items from (
    select row_number() over w as n, public.notepia_app_row(a) || case when p_tab in ('mine', 'asks') then jsonb_build_object('proof', a.proof, 'asked_at', a.asked_at) else '{}'::jsonb end as x
      from public.notepia_apps a left join public.notepia_app_grants g on g.app_id = a.id and g.user_id = me
     where case p_tab when 'mine' then a.owner_id = me when 'linked' then g.user_id is not null when 'asks' then a.proof = 'asked' else a.owner_id is not null end
       and (q = '' or position(q in lower(a.name || ' ' || a.about || ' ' || public.notepia_name(a.owner_id))) > 0)
    window w as (order by case when p_tab = 'asks' then a.asked_at end, case when p_tab = 'linked' then g.created_at end desc, case when p_tab = 'all' then a.proof = 'verified' end desc, a.created_at desc, a.id)
    order by n offset greatest(coalesce(p_skip, 0), 0) limit 51) t;
  return jsonb_build_object('items', case when jsonb_array_length(items) > 50 then items - 50 else items end, 'more', jsonb_array_length(items) > 50, 'judge', judge,
    'linked', (select count(*) from public.notepia_app_grants g where g.user_id = me), 'mine', (select count(*) from public.notepia_apps a where a.owner_id = me),
    'asks', case when judge then (select count(*) from public.notepia_apps a where a.proof = 'asked') end);
end $$;

revoke execute on function public.notepia_api_client(text, jsonb), public.notepia_api_many(text, jsonb), public.notepia_api_delete(text, uuid, text), public.notepia_apps(text, text, int) from public, anon, authenticated;
grant execute on function public.notepia_api_client(text, jsonb), public.notepia_api_many(text, jsonb), public.notepia_api_delete(text, uuid, text) to service_role;
grant execute on function public.notepia_apps(text, text, int) to authenticated;
notify pgrst, 'reload schema';

-- ---------- 확인: 함수 3 이 나오면 끝 ----------
select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('notepia_api_client', 'notepia_api_many', 'notepia_api_delete')) as "함수";
