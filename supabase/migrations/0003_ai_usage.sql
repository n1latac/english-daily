-- English Daily: usage limits of the AI conversation partner (P3-1).
-- One idempotent script: paste it into Supabase → SQL Editor and press Run. Running it again is safe
-- and keeps the counters. Needs nothing from 0002; 0001 only for «delete my account».
--
-- The Edge Function `talk` calls Claude with the project's key; these tables only count how often.
-- No message text is ever stored: just numbers, days and the id of the learner.
--
-- Who can do what: nobody but the functions below touches the tables, and only the server
-- (service_role, i.e. the Edge Function) may run the functions. A signed-in learner has no rights
-- here at all, so they can neither raise nor reset their own usage.

-- ---------- tables ----------

-- One row per learner per day (UTC): conversations started and calls to Claude.
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  talks   int  not null default 0 check (talks >= 0),
  calls   int  not null default 0 check (calls >= 0),
  primary key (user_id, day)
);

-- One row per conversation: how many answers and reviews it has used. Old rows are cleaned up by ai_take.
create table if not exists public.ai_talks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  day        date not null,
  turns      int  not null default 0 check (turns >= 0),
  reviews    int  not null default 0 check (reviews >= 0),
  created_at timestamptz not null default now()
);
create index if not exists ai_talks_user on public.ai_talks (user_id, created_at);

-- One row per day for the whole site: the global cap, and the tokens to compare with the bill.
create table if not exists public.ai_daily (
  day           date primary key,
  calls         int    not null default 0 check (calls >= 0),
  failed        int    not null default 0,
  input_tokens  bigint not null default 0,
  output_tokens bigint not null default 0
);

-- ---------- closed to everyone ----------

alter table public.ai_usage enable row level security;
alter table public.ai_talks enable row level security;
alter table public.ai_daily enable row level security;
-- no policies on purpose: with RLS on, that means «no rows for anyone» even if a grant slips in later
revoke all on table public.ai_usage, public.ai_talks, public.ai_daily from public, anon, authenticated;

-- ---------- take: check every limit and count one call, atomically ----------

-- p_kind: 'start' (a new conversation), 'turn' (one answer), 'review' (the review at the end).
-- The rows are locked in one order (learner, conversation, site), so parallel requests queue up and
-- none of them can slip past a limit. The call is counted BEFORE Claude is asked: if the function
-- dies halfway, the call stays counted.
-- Returns {ok:true, talk, turn, left} or {ok:false, reason}:
--   'daily'  — the learner's conversations or calls for today are used up;
--   'global' — the whole site's calls for today are used up;
--   'over'   — this conversation has no answers (or reviews) left;
--   'gone'   — no such conversation of this learner in the last 24 hours.
create or replace function public.ai_take(
  p_user uuid, p_kind text, p_talk uuid,
  p_max_talks int, p_max_calls int, p_max_global int, p_max_turns int, p_max_reviews int
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  today date := (pg_catalog.now() at time zone 'utc')::date;
  u public.ai_usage;
  t public.ai_talks;
  g int;
begin
  if p_kind is null or p_kind not in ('start', 'turn', 'review') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;

  insert into public.ai_usage (user_id, day) values (p_user, today) on conflict do nothing;
  select * into u from public.ai_usage where user_id = p_user and day = today for update;

  if p_kind = 'start' then
    if u.talks >= p_max_talks then return pg_catalog.jsonb_build_object('ok', false, 'reason', 'daily'); end if;
  else
    select * into t from public.ai_talks
      where id = p_talk and user_id = p_user and created_at > pg_catalog.now() - interval '24 hours' for update;
    if not found then return pg_catalog.jsonb_build_object('ok', false, 'reason', 'gone'); end if;
    if (p_kind = 'turn' and (t.turns >= p_max_turns or t.reviews > 0)) or (p_kind = 'review' and t.reviews >= p_max_reviews) then
      return pg_catalog.jsonb_build_object('ok', false, 'reason', 'over');
    end if;
  end if;
  if u.calls >= p_max_calls then return pg_catalog.jsonb_build_object('ok', false, 'reason', 'daily'); end if;

  insert into public.ai_daily (day) values (today) on conflict do nothing;
  select calls into g from public.ai_daily where day = today for update;
  if g >= p_max_global then return pg_catalog.jsonb_build_object('ok', false, 'reason', 'global'); end if;

  update public.ai_daily set calls = calls + 1 where day = today;
  update public.ai_usage set calls = calls + 1, talks = talks + (case when p_kind = 'start' then 1 else 0 end)
    where user_id = p_user and day = today returning * into u;
  if p_kind = 'start' then
    -- a day or two of old conversations is all that is ever needed
    delete from public.ai_talks where user_id = p_user and created_at < pg_catalog.now() - interval '2 days';
    insert into public.ai_talks (user_id, day) values (p_user, today) returning * into t;
  elsif p_kind = 'turn' then
    update public.ai_talks set turns = turns + 1 where id = t.id returning * into t;
  else
    update public.ai_talks set reviews = reviews + 1 where id = t.id returning * into t;
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'talk', t.id, 'day', today, 'turn', t.turns,
    'left', greatest(p_max_talks - u.talks, 0));
end $$;

-- ---------- settle: what became of the call ----------

-- p_ok     — the learner got an answer. If not, the answer (review, conversation) is given back to them.
-- p_billed — Claude did the work and it costs money. A billed failure still counts towards the daily calls
--            of the learner and the site, so failures can't be used to spend without end; an unbilled one
--            (Claude unreachable or overloaded) is taken off again.
create or replace function public.ai_settle(
  p_user uuid, p_kind text, p_talk uuid, p_day date,
  p_ok boolean, p_billed boolean, p_input int, p_output int
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- the same lock order as ai_take
  perform 1 from public.ai_usage where user_id = p_user and day = p_day for update;
  if not p_ok then
    if p_kind = 'start' then
      delete from public.ai_talks where id = p_talk and user_id = p_user;
      if found then
        update public.ai_usage set talks = greatest(talks - 1, 0) where user_id = p_user and day = p_day;
      end if;
    elsif p_kind = 'turn' then
      update public.ai_talks set turns = greatest(turns - 1, 0) where id = p_talk and user_id = p_user;
    elsif p_kind = 'review' then
      update public.ai_talks set reviews = greatest(reviews - 1, 0) where id = p_talk and user_id = p_user;
    end if;
    if not p_billed then
      update public.ai_usage set calls = greatest(calls - 1, 0) where user_id = p_user and day = p_day;
    end if;
  end if;
  update public.ai_daily set
    calls         = greatest(calls - (case when not p_ok and not p_billed then 1 else 0 end), 0),
    failed        = failed + (case when p_ok then 0 else 1 end),
    input_tokens  = input_tokens + greatest(coalesce(p_input, 0), 0),
    output_tokens = output_tokens + greatest(coalesce(p_output, 0), 0)
    where day = p_day;
end $$;

-- ---------- status: how many conversations are left today (no call to Claude) ----------

create or replace function public.ai_left(p_user uuid, p_max_talks int, p_max_calls int, p_max_global int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'left', case when coalesce(u.calls, 0) >= p_max_calls then 0 else greatest(p_max_talks - coalesce(u.talks, 0), 0) end,
    'full', coalesce(d.calls, 0) >= p_max_global)
  from (select (pg_catalog.now() at time zone 'utc')::date as day) x
  left join public.ai_usage u on u.user_id = p_user and u.day = x.day
  left join public.ai_daily d on d.day = x.day;
$$;

-- ---------- only the server may call them ----------

revoke all on function public.ai_take(uuid, text, uuid, int, int, int, int, int) from public, anon, authenticated;
revoke all on function public.ai_settle(uuid, text, uuid, date, boolean, boolean, int, int) from public, anon, authenticated;
revoke all on function public.ai_left(uuid, int, int, int) from public, anon, authenticated;
grant execute on function public.ai_take(uuid, text, uuid, int, int, int, int, int) to service_role;
grant execute on function public.ai_settle(uuid, text, uuid, date, boolean, boolean, int, int) to service_role;
grant execute on function public.ai_left(uuid, int, int, int) to service_role;
