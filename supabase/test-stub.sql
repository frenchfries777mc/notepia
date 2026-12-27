-- 로컬 시험용 가짜 Supabase 바탕(auth, storage, realtime 의 필요한 부분만)
create schema auth; create schema storage; create schema realtime; create schema extensions;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; create role authenticated nologin; create role service_role nologin; end if; end $$;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create table auth.identities (user_id uuid, provider text, identity_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.profiles (id uuid primary key, username text unique, display_name text);
create table public.taloric_admins (user_id uuid primary key);   -- 커넥터 인증을 주는 사람
create type storage.buckettype as enum ('STANDARD');
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, metadata jsonb);
alter table storage.objects enable row level security;
create table realtime.messages (id uuid default gen_random_uuid(), topic text, extension text, payload jsonb, event text, private boolean);
alter table realtime.messages enable row level security;
create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql as $$
begin
  insert into realtime.messages (topic, extension, payload, event, private) values (topic, 'broadcast', payload, event, private);
  perform pg_notify('rt', jsonb_build_object('topic', topic, 'event', event, 'payload', payload)::text);
end $$;
grant usage on schema auth, storage, realtime, extensions, public to anon, authenticated;
grant all on storage.objects, realtime.messages to anon, authenticated;
grant execute on all functions in schema auth, realtime to anon, authenticated;
