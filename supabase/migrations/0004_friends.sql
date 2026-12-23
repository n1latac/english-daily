-- English Daily: friends, 30-day groups and reactions (P2-6).
-- One idempotent script: paste it into Supabase → SQL Editor and press Run. Running it again is safe.
-- Needs 0001_accounts.sql. Does not touch its tables or policies.
--
-- How access works
--   * Every table here has RLS on, NO policies and NO grants: nobody can read or write them through the
--     API, not even their own rows. The only way in is the friends_* functions below, and each of
--     them starts from auth.uid(). So the whole answer to «who sees what» is in this one file.
--   * What another learner can ever see is built in two places only: friends_view() (friends) and the
--     members list in friends_overview() (a group). A name, the streak, «studied today», days this week;
--     in a group also how many of the 30 days are done. Never the email, notes, writing, phrases, level,
--     time zone or the list of dates.
--   * anon (not signed in) can call one function: friends_invite_preview(token), which answers
--     «who invites» to someone who holds an unexpired link. Tokens are 122 random bits, stored as sha-256.
--
-- Honest limits
--   * The figures come from the learner's own browser. Someone who edits requests can claim any streak;
--     the server only keeps them in sane ranges and drops dates outside the last 45 days or in the future.
--   * «Today» is the learner's own calendar day: the server's clock plus the UTC offset their device sent
--     last. A viewer in another time zone sees the friend's day, not their own.

-- ---------- tables ----------

-- A row here = the learner has turned friends on. Deleting it turns everything off (cascades below).
create table if not exists public.friend_profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  name         text not null,
  streak       int not null default 0,
  -- the last day the streak still holds if nothing more is done (rest days and freezes counted by the app)
  streak_until date,
  -- minutes east of UTC on the learner's device; never shown to anyone
  utc_offset   int not null default 0,
  -- days with any study within the last 45 days, and the first day that window covers; only counts leave the server
  days         date[] not null default '{}',
  days_from    date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint friend_profiles_name check (char_length(name) between 1 and 24),
  constraint friend_profiles_streak check (streak between 0 and 5000),
  constraint friend_profiles_offset check (utc_offset between -720 and 840),
  constraint friend_profiles_days check (cardinality(days) <= 45)
);

-- A friendship: one row per pair, the smaller id first.
create table if not exists public.friend_links (
  a          uuid not null references public.friend_profiles (user_id) on delete cascade,
  b          uuid not null references public.friend_profiles (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  constraint friend_links_order check (a < b)
);
create index if not exists friend_links_b on public.friend_links (b);

-- Blocks hang on the account, not on friend_profiles: turning friends off and on again does not lift one.
create table if not exists public.friend_blocks (
  blocker    uuid not null references auth.users (id) on delete cascade,
  blocked    uuid not null references auth.users (id) on delete cascade,
  -- the name at that moment, so the blocker can find the person in the list
  name       text not null,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);
create index if not exists friend_blocks_blocked on public.friend_blocks (blocked);

create table if not exists public.friend_groups (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null references public.friend_profiles (user_id) on delete cascade,
  name       text not null,
  start_date date not null,
  created_at timestamptz not null default now(),
  constraint friend_groups_name check (char_length(name) between 1 and 40)
);
create index if not exists friend_groups_owner on public.friend_groups (owner);

create table if not exists public.friend_group_members (
  group_id  uuid not null references public.friend_groups (id) on delete cascade,
  user_id   uuid not null references public.friend_profiles (user_id) on delete cascade,
  -- days studied within the 30 days of the challenge
  done      int not null default 0,
  joined_at timestamptz not null default clock_timestamp(),
  primary key (group_id, user_id),
  constraint friend_group_members_done check (done between 0 and 30)
);
create index if not exists friend_group_members_user on public.friend_group_members (user_id);

-- group_id is null for «be my friend», set for «join my group».
create table if not exists public.friend_invites (
  token_hash text primary key,
  owner      uuid not null references public.friend_profiles (user_id) on delete cascade,
  group_id   uuid references public.friend_groups (id) on delete cascade,
  uses       int not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked    boolean not null default false
);
create index if not exists friend_invites_owner on public.friend_invites (owner, created_at);
create index if not exists friend_invites_group on public.friend_invites (group_id);

-- One reaction per person per day of the receiver; a fixed set, no text.
create table if not exists public.friend_reactions (
  from_user  uuid not null references public.friend_profiles (user_id) on delete cascade,
  to_user    uuid not null references public.friend_profiles (user_id) on delete cascade,
  day        date not null,
  kind       text not null,
  seen       boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (to_user, day, from_user),
  constraint friend_reactions_kind check (kind in ('star', 'flame', 'heart', 'sun')),
  constraint friend_reactions_other check (from_user <> to_user)
);
create index if not exists friend_reactions_from on public.friend_reactions (from_user);

-- ---------- closed by default ----------

alter table public.friend_profiles      enable row level security;
alter table public.friend_links         enable row level security;
alter table public.friend_blocks        enable row level security;
alter table public.friend_groups        enable row level security;
alter table public.friend_group_members enable row level security;
alter table public.friend_invites       enable row level security;
alter table public.friend_reactions     enable row level security;

revoke all on table public.friend_profiles, public.friend_links, public.friend_blocks, public.friend_groups,
  public.friend_group_members, public.friend_invites, public.friend_reactions from public, anon, authenticated;

-- ---------- helpers (internal: nobody may call them through the API) ----------

create or replace function public.friends_uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in' using errcode = '28000'; end if;
  return uid;
end $$;

-- The calendar day of a learner right now.
create or replace function public.friends_day(p_offset int) returns date
language sql stable set search_path = '' as $$
  select ((clock_timestamp() at time zone 'UTC') + make_interval(mins => p_offset))::date
$$;

-- Trims, joins spaces; refuses empty, too long, and anything that could pass for a link, an address or markup.
create or replace function public.friends_name(p_name text, p_max int) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if char_length(v) not between 1 and p_max
     or v ~ '[<>@/\\:#[:cntrl:]]'
     or v ~ '[\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]' then
    raise exception 'friends_name' using errcode = 'P0001';
  end if;
  return v;
end $$;

create or replace function public.friends_hash(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
$$;

create or replace function public.friends_blocked(x uuid, y uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.friend_blocks where (blocker = x and blocked = y) or (blocker = y and blocked = x))
$$;

create or replace function public.friends_linked(x uuid, y uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.friend_links where a = least(x, y) and b = greatest(x, y))
$$;

-- Friends, or members of one group, and neither has blocked the other.
create or replace function public.friends_related(x uuid, y uuid) returns boolean
language sql stable set search_path = '' as $$
  select x <> y and not public.friends_blocked(x, y) and (
    public.friends_linked(x, y)
    or exists (select 1 from public.friend_group_members m join public.friend_group_members n using (group_id)
               where m.user_id = x and n.user_id = y))
$$;

create or replace function public.friends_count(x uuid) returns int
language sql stable set search_path = '' as $$
  select count(*)::int from public.friend_links where a = x or b = x
$$;

-- What a friend sees, all of it.
create or replace function public.friends_view(p public.friend_profiles) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.user_id,
    'name', p.name,
    'streak', case when p.streak_until >= d then p.streak else 0 end,
    'today', d = any (p.days),
    'week', (select count(*) from unnest(p.days) x where x between date_trunc('week', d::timestamp)::date and d))
  from (select public.friends_day(p.utc_offset) as d) t
$$;

-- Days done in each of the learner's challenges. One that began before the 45-day window keeps its number.
create or replace function public.friends_recount(x uuid) returns void
language sql set search_path = '' as $$
  update public.friend_group_members m
  set done = (select count(*) from unnest(p.days) d where d between g.start_date and g.start_date + 29)
  from public.friend_groups g, public.friend_profiles p
  where m.user_id = x and g.id = m.group_id and p.user_id = x and g.start_date >= p.days_from
$$;

-- What an invite means for this person: ok | own | already | full | mine_full | blocked | expired | gone.
-- «gone» also answers someone the owner has blocked: they are not told.
create or replace function public.friends_invite_state(i public.friend_invites, x uuid) returns text
language plpgsql stable set search_path = '' as $$
begin
  if i.token_hash is null or i.revoked then return 'gone'; end if;
  if i.expires_at <= now() then return 'expired'; end if;
  if x is not null then
    if i.owner = x then return 'own'; end if;
    if exists (select 1 from public.friend_blocks where blocker = i.owner and blocked = x) then return 'gone'; end if;
    if exists (select 1 from public.friend_blocks where blocker = x and blocked = i.owner) then return 'blocked'; end if;
  end if;
  if i.group_id is null then
    if x is not null and public.friends_linked(i.owner, x) then return 'already'; end if;
    if i.uses >= 10 or public.friends_count(i.owner) >= 50 then return 'full'; end if;
    if x is not null and public.friends_count(x) >= 50 then return 'mine_full'; end if;
  else
    if x is not null and exists (select 1 from public.friend_group_members where group_id = i.group_id and user_id = x) then return 'already'; end if;
    if i.uses >= 30 or (select count(*) from public.friend_group_members where group_id = i.group_id) >= 12 then return 'full'; end if;
    if x is not null and (select count(*) from public.friend_group_members where user_id = x) >= 5 then return 'mine_full'; end if;
  end if;
  return 'ok';
end $$;

-- ---------- me ----------

-- Turns friends on, or changes the name. Nobody sees the row until there is a friend or a group.
create or replace function public.friends_save_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid(); v text := public.friends_name(p_name, 24);
begin
  insert into public.friend_profiles (user_id, name) values (uid, v)
  on conflict (user_id) do update set name = excluded.name, updated_at = now();
end $$;

-- The learner's own figures, sent by their browser. False = friends are off, nothing was stored.
create or replace function public.friends_publish(p_streak int, p_until date, p_offset int, p_days date[]) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid(); d date;
begin
  if p_streak is null or p_streak not between 0 and 5000 or p_offset is null or p_offset not between -720 and 840
     or p_days is null or cardinality(p_days) > 60 then
    raise exception 'friends_bad' using errcode = 'P0001';
  end if;
  d := public.friends_day(p_offset);
  update public.friend_profiles set
    streak = p_streak,
    streak_until = least(p_until, d + 60),
    utc_offset = p_offset,
    days = (select coalesce(array_agg(distinct x), '{}') from unnest(p_days) x where x between d - 44 and d),
    days_from = d - 44,
    updated_at = now()
  where user_id = uid;
  if not found then return false; end if;
  perform public.friends_recount(uid);
  return true;
end $$;

-- Everything off: friendships, own groups, memberships, links and reactions go with the row. Blocks stay.
create or replace function public.friends_off() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  delete from public.friend_profiles where user_id = uid;
end $$;

-- ---------- the one read ----------

create or replace function public.friends_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.friends_uid(); me public.friend_profiles;
begin
  select * into me from public.friend_profiles where user_id = uid;
  if me.user_id is null then return jsonb_build_object('me', null); end if;
  return jsonb_build_object(
    'me', public.friends_view(me),
    'friends', coalesce((
      select jsonb_agg(public.friends_view(p) || jsonb_build_object('reacted', r.kind) order by l.created_at, p.user_id)
      from public.friend_links l
      join public.friend_profiles p on p.user_id = case when l.a = uid then l.b else l.a end
      left join public.friend_reactions r on r.from_user = uid and r.to_user = p.user_id and r.day = public.friends_day(p.utc_offset)
      where l.a = uid or l.b = uid), '[]'),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'name', g.name, 'start', g.start_date, 'mine', g.owner = uid,
        'members', (
          select jsonb_agg(jsonb_build_object(
            'id', p.user_id, 'name', p.name, 'done', n.done, 'today', public.friends_day(p.utc_offset) = any (p.days),
            'me', p.user_id = uid, 'reacted', r.kind) order by n.joined_at, p.user_id)
          from public.friend_group_members n
          join public.friend_profiles p on p.user_id = n.user_id
          left join public.friend_reactions r on r.from_user = uid and r.to_user = p.user_id and r.day = public.friends_day(p.utc_offset)
          where n.group_id = g.id and not public.friends_blocked(uid, p.user_id))) order by g.created_at, g.id)
      from public.friend_group_members m join public.friend_groups g on g.id = m.group_id
      where m.user_id = uid), '[]'),
    'reactions', coalesce((
      select jsonb_agg(x.j) from (
        select jsonb_build_object('id', p.user_id, 'name', p.name, 'kind', r.kind, 'day', r.day, 'seen', r.seen) as j
        from public.friend_reactions r join public.friend_profiles p on p.user_id = r.from_user
        where r.to_user = uid and r.day > public.friends_day(me.utc_offset) - 7 and public.friends_related(uid, r.from_user)
        order by r.day desc, r.created_at desc limit 30) x), '[]'),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('group', i.group_id, 'expires', i.expires_at))
      from public.friend_invites i where i.owner = uid and not i.revoked and i.expires_at > now()), '[]'),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.blocked, 'name', b.name) order by b.created_at)
      from public.friend_blocks b where b.blocker = uid), '[]'));
end $$;

-- ---------- invites ----------

-- A new link; the previous one for the same purpose stops working. The token is returned once and kept only as a hash.
create or replace function public.friends_invite_create(p_group uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public.friends_uid();
  tok text := translate(encode(decode(replace(gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '+/=', '-_');
  till timestamptz := now() + interval '7 days';
begin
  perform 1 from public.friend_profiles where user_id = uid for update;
  if not found then raise exception 'friends_off' using errcode = 'P0001'; end if;
  if p_group is not null and not exists (select 1 from public.friend_groups where id = p_group and owner = uid) then
    raise exception 'friends_unknown' using errcode = 'P0001';
  end if;
  delete from public.friend_invites where owner = uid and created_at < now() - interval '30 days';
  if (select count(*) from public.friend_invites where owner = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'friends_rate' using errcode = 'P0001';
  end if;
  if p_group is null and public.friends_count(uid) >= 50 then raise exception 'friends_limit' using errcode = 'P0001'; end if;
  update public.friend_invites set revoked = true where owner = uid and group_id is not distinct from p_group;
  insert into public.friend_invites (token_hash, owner, group_id, expires_at) values (public.friends_hash(tok), uid, p_group, till);
  return jsonb_build_object('token', tok, 'expires', till);
end $$;

create or replace function public.friends_invite_revoke(p_group uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  update public.friend_invites set revoked = true where owner = uid and group_id is not distinct from p_group;
end $$;

-- The only function open to anon. Names are given only while the link works for this person.
create or replace function public.friends_invite_preview(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i public.friend_invites; s text;
begin
  select * into i from public.friend_invites where token_hash = public.friends_hash(p_token);
  s := public.friends_invite_state(i, auth.uid());
  if s in ('gone', 'expired') then return jsonb_build_object('status', s); end if;
  return jsonb_build_object('status', s,
    'name', (select name from public.friend_profiles where user_id = i.owner),
    'group', (select name from public.friend_groups where id = i.group_id));
end $$;

-- Accepting turns friends on for the caller (under p_name) and makes the friendship or the membership.
create or replace function public.friends_invite_accept(p_token text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid(); v text := public.friends_name(p_name, 24); i public.friend_invites; s text;
begin
  select * into i from public.friend_invites where token_hash = public.friends_hash(p_token) for update;
  s := public.friends_invite_state(i, uid);
  if s <> 'ok' then return jsonb_build_object('status', s); end if;
  insert into public.friend_profiles (user_id, name) values (uid, v)
  on conflict (user_id) do update set name = excluded.name, updated_at = now();
  -- two people accepting at once must not pass a limit together: lock, then look again
  perform 1 from public.friend_profiles where user_id in (uid, i.owner) order by user_id for update;
  if public.friends_invite_state(i, uid) <> 'ok' then raise exception 'friends_limit' using errcode = 'P0001'; end if;
  if i.group_id is null then
    insert into public.friend_links (a, b) values (least(uid, i.owner), greatest(uid, i.owner));
  else
    insert into public.friend_group_members (group_id, user_id) values (i.group_id, uid);
    perform public.friends_recount(uid);
  end if;
  update public.friend_invites set uses = uses + 1 where token_hash = i.token_hash;
  return jsonb_build_object('status', 'ok', 'group', i.group_id);
end $$;

-- ---------- friends ----------

-- Ends a friendship for both. My open link stops working too, or the ex-friend could come back through it.
create or replace function public.friends_remove(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  delete from public.friend_links where a = least(uid, p_user) and b = greatest(uid, p_user);
  if not found then return; end if;
  delete from public.friend_reactions where (from_user = uid and to_user = p_user) or (from_user = p_user and to_user = uid);
  update public.friend_invites set revoked = true where owner = uid and group_id is null;
end $$;

-- Blocks a friend or a group-mate: no friendship, no reactions, neither sees the other in shared groups;
-- they leave my groups and I leave theirs. Strangers can't be named here, so ids can't be probed.
create or replace function public.friends_block(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  if not coalesce(public.friends_related(uid, p_user), false) then raise exception 'friends_unknown' using errcode = 'P0001'; end if;
  insert into public.friend_blocks (blocker, blocked, name)
  select uid, p_user, name from public.friend_profiles where user_id = p_user on conflict do nothing;
  delete from public.friend_links where a = least(uid, p_user) and b = greatest(uid, p_user);
  delete from public.friend_reactions where (from_user = uid and to_user = p_user) or (from_user = p_user and to_user = uid);
  delete from public.friend_group_members m using public.friend_groups g
  where g.id = m.group_id and ((g.owner = uid and m.user_id = p_user) or (g.owner = p_user and m.user_id = uid));
end $$;

create or replace function public.friends_unblock(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  delete from public.friend_blocks where blocker = uid and blocked = p_user;
end $$;

-- ---------- reactions ----------

-- One per person per their day; another kind replaces it, null takes it back.
create or replace function public.friends_react(p_user uuid, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid(); d date;
begin
  if not coalesce(public.friends_related(uid, p_user), false) then raise exception 'friends_unknown' using errcode = 'P0001'; end if;
  if p_kind is not null and p_kind not in ('star', 'flame', 'heart', 'sun') then raise exception 'friends_bad' using errcode = 'P0001'; end if;
  select public.friends_day(utc_offset) into d from public.friend_profiles where user_id = p_user;
  delete from public.friend_reactions where to_user = p_user and day < d - 30;
  if p_kind is null then
    delete from public.friend_reactions where from_user = uid and to_user = p_user and day = d;
  else
    insert into public.friend_reactions (from_user, to_user, day, kind) values (uid, p_user, d, p_kind)
    on conflict (to_user, day, from_user) do update set kind = excluded.kind, seen = false, created_at = now()
    where public.friend_reactions.kind <> excluded.kind;
  end if;
end $$;

create or replace function public.friends_reactions_seen() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  update public.friend_reactions set seen = true where to_user = uid and not seen;
end $$;

-- ---------- groups ----------

create or replace function public.friends_group_create(p_name text, p_start date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid(); v text := public.friends_name(p_name, 40); d date; gid uuid;
begin
  select public.friends_day(utc_offset) into d from public.friend_profiles where user_id = uid for update;
  if d is null then raise exception 'friends_off' using errcode = 'P0001'; end if;
  if p_start is null or p_start not between d - 1 and d + 14 then raise exception 'friends_bad' using errcode = 'P0001'; end if;
  if (select count(*) from public.friend_group_members where user_id = uid) >= 5 then raise exception 'friends_limit' using errcode = 'P0001'; end if;
  insert into public.friend_groups (owner, name, start_date) values (uid, v, p_start) returning id into gid;
  insert into public.friend_group_members (group_id, user_id) values (gid, uid);
  perform public.friends_recount(uid);
  return gid;
end $$;

-- For members. The creator closes the group instead.
create or replace function public.friends_group_leave(p_group uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  if exists (select 1 from public.friend_groups where id = p_group and owner = uid) then raise exception 'friends_bad' using errcode = 'P0001'; end if;
  delete from public.friend_group_members where group_id = p_group and user_id = uid;
end $$;

-- The creator removes a member; the group's link stops working, so they can't walk back in.
create or replace function public.friends_group_remove(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  if p_user = uid or not exists (select 1 from public.friend_groups where id = p_group and owner = uid) then
    raise exception 'friends_unknown' using errcode = 'P0001';
  end if;
  delete from public.friend_group_members where group_id = p_group and user_id = p_user;
  update public.friend_invites set revoked = true where group_id = p_group;
end $$;

create or replace function public.friends_group_close(p_group uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.friends_uid();
begin
  delete from public.friend_groups where id = p_group and owner = uid;
  if not found then raise exception 'friends_unknown' using errcode = 'P0001'; end if;
end $$;

-- ---------- grants: every friends_* function is closed, then the public ones are opened by name ----------

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'friends\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

grant execute on function
  public.friends_save_name(text), public.friends_publish(int, date, int, date[]), public.friends_off(), public.friends_overview(),
  public.friends_invite_create(uuid), public.friends_invite_revoke(uuid), public.friends_invite_preview(text), public.friends_invite_accept(text, text),
  public.friends_remove(uuid), public.friends_block(uuid), public.friends_unblock(uuid),
  public.friends_react(uuid, text), public.friends_reactions_seen(),
  public.friends_group_create(text, date), public.friends_group_leave(uuid), public.friends_group_remove(uuid, uuid), public.friends_group_close(uuid)
to authenticated;

grant execute on function public.friends_invite_preview(text) to anon;

-- PostgREST learns about new functions at once
notify pgrst, 'reload schema';
