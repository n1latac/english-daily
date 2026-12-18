-- English Daily: accounts and sync (P2-2).
-- One idempotent script: paste it into Supabase → SQL Editor and press Run. Running it again is safe.
--
-- The app is local-first: the browser keeps everything in localStorage; these tables are a backup
-- and a way to carry the same data to other devices. Every row belongs to one user (user_id),
-- row level security lets a signed-in user see and change only their own rows, and the anon role
-- gets nothing at all. The learner's Claude API key is never sent here.
--
-- Rows are small and merge-friendly: one row per day, per phrase card, per settings blob, each with
--   updated_at — the device's time of the change, used to pick the newer copy in a conflict
--                (clamped so a device with a clock far in the future can't win forever);
--   server_at  — set by the server on every write, so a device asks only for rows changed since its last pull.

-- ---------- tables ----------

-- The learner's profile (level, goals, schedule, plan history): one row per user.
create table if not exists public.profiles (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  server_at  timestamptz not null default now(),
  constraint profiles_data_object check (jsonb_typeof(data) = 'object'),
  constraint profiles_data_size check (octet_length(data::text) <= 262144)
);

-- One row per calendar day: done tasks, minutes, note, phrases, writing.
create table if not exists public.days (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day        date not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  server_at  timestamptz not null default now(),
  primary key (user_id, day),
  constraint days_range check (day between date '2000-01-01' and date '2100-12-31'),
  constraint days_data_object check (jsonb_typeof(data) = 'object'),
  constraint days_data_size check (octet_length(data::text) <= 65536)
);

-- Phrase cards (spaced repetition). A deleted card stays as a small tombstone (deleted = true),
-- so other devices learn about the deletion on their next pull.
create table if not exists public.cards (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id    text not null,
  data       jsonb not null,
  deleted    boolean not null default false,
  updated_at timestamptz not null default now(),
  server_at  timestamptz not null default now(),
  primary key (user_id, card_id),
  constraint cards_id_format check (card_id ~ '^[A-Za-z0-9_:.-]{1,80}$'),
  constraint cards_data_object check (jsonb_typeof(data) = 'object'),
  constraint cards_data_size check (octet_length(data::text) <= 8192)
);

-- Awards and motivation, deck settings, writing-check settings and other small app state,
-- one row per key ('awards', 'deck', 'week_seen', 'writing_prefs', 'adapt_hint', …).
-- Never the Claude key: the app has no code path that sends it.
create table if not exists public.app_state (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key        text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  server_at  timestamptz not null default now(),
  primary key (user_id, key),
  constraint app_state_key_format check (key ~ '^[a-z][a-z0-9_]{0,31}$' and key !~ 'claude|secret|token|password'),
  constraint app_state_data_size check (octet_length(data::text) <= 131072)
);

create index if not exists days_pull on public.days (user_id, server_at);
create index if not exists cards_pull on public.cards (user_id, server_at);
create index if not exists app_state_pull on public.app_state (user_id, server_at);

-- ---------- triggers ----------

-- server_at = now on every write; updated_at no later than a few minutes ahead of the server; user_id never moves.
create or replace function public.sync_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.server_at := clock_timestamp();
  new.updated_at := least(coalesce(new.updated_at, clock_timestamp()), clock_timestamp() + interval '10 minutes');
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
    raise exception 'user_id cannot change' using errcode = '42501';
  end if;
  return new;
end $$;

-- Row limits per user, so an account can't be used to fill the database.
create or replace function public.sync_limit() returns trigger
language plpgsql set search_path = '' as $$
declare
  cap int := tg_argv[0]::int;
  n int;
begin
  if tg_table_name = 'days' then
    if exists (select 1 from public.days where user_id = new.user_id and day = new.day) then return new; end if;
    select count(*) into n from public.days where user_id = new.user_id;
  elsif tg_table_name = 'cards' then
    if exists (select 1 from public.cards where user_id = new.user_id and card_id = new.card_id) then return new; end if;
    select count(*) into n from public.cards where user_id = new.user_id;
  else
    if exists (select 1 from public.app_state where user_id = new.user_id and key = new.key) then return new; end if;
    select count(*) into n from public.app_state where user_id = new.user_id;
  end if;
  if n >= cap then
    raise exception 'row limit reached (%)', cap using errcode = '54000';
  end if;
  return new;
end $$;

drop trigger if exists profiles_stamp on public.profiles;
create trigger profiles_stamp before insert or update on public.profiles for each row execute function public.sync_stamp();
drop trigger if exists days_stamp on public.days;
create trigger days_stamp before insert or update on public.days for each row execute function public.sync_stamp();
drop trigger if exists cards_stamp on public.cards;
create trigger cards_stamp before insert or update on public.cards for each row execute function public.sync_stamp();
drop trigger if exists app_state_stamp on public.app_state;
create trigger app_state_stamp before insert or update on public.app_state for each row execute function public.sync_stamp();

drop trigger if exists days_limit on public.days;
create trigger days_limit before insert on public.days for each row execute function public.sync_limit('5000');
drop trigger if exists cards_limit on public.cards;
create trigger cards_limit before insert on public.cards for each row execute function public.sync_limit('10000');
drop trigger if exists app_state_limit on public.app_state;
create trigger app_state_limit before insert on public.app_state for each row execute function public.sync_limit('32');

-- ---------- row level security ----------

alter table public.profiles  enable row level security;
alter table public.days      enable row level security;
alter table public.cards     enable row level security;
alter table public.app_state enable row level security;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'days', 'cards', 'app_state'] loop
    execute format('drop policy if exists own_select on public.%I', t);
    execute format('drop policy if exists own_insert on public.%I', t);
    execute format('drop policy if exists own_update on public.%I', t);
    execute format('drop policy if exists own_delete on public.%I', t);
    execute format('create policy own_select on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy own_insert on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy own_update on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy own_delete on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- ---------- grants: signed-in users only ----------

revoke all on table public.profiles, public.days, public.cards, public.app_state from anon, public;
grant select, insert, update, delete on table public.profiles, public.days, public.cards, public.app_state to authenticated;

revoke all on function public.sync_stamp() from public, anon, authenticated;
revoke all on function public.sync_limit() from public, anon, authenticated;

-- ---------- delete my account ----------

-- Deletes every row of the signed-in user and the user itself (auth.users). Runs as the owner
-- (security definer) because a user can't delete from auth.users; the search_path is fixed and
-- every name is schema-qualified, so nothing can be swapped in.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  delete from public.cards where user_id = uid;
  delete from public.days where user_id = uid;
  delete from public.app_state where user_id = uid;
  delete from public.profiles where user_id = uid;
  delete from auth.users where id = uid;
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
