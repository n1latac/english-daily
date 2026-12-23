-- English Daily: the free writing check on our server (P3-3 on top of P3-1).
-- One idempotent script: paste it into Supabase → SQL Editor and press Run. Running it again is safe
-- and keeps the counters. Needs 0003_ai_usage.sql first.
--
-- Same rules as 0003: only numbers are stored, never a text; nobody but the server (service_role) may run
-- the functions. The writing check has its own daily limit and does not touch the learner's conversations;
-- the cap of the whole site (ai_daily.calls) is shared.

alter table public.ai_usage add column if not exists texts      int not null default 0 check (texts >= 0);
-- every call to Claude for a text, failed ones that cost money included
alter table public.ai_usage add column if not exists text_calls int not null default 0 check (text_calls >= 0);

-- Checks the limits and counts one text, atomically, before Claude is asked. Locks as ai_take does: learner, site.
-- Returns {ok:true, day, left} or {ok:false, reason: 'daily' | 'global'}.
create or replace function public.ai_write_take(p_user uuid, p_max_texts int, p_max_calls int, p_max_global int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  today date := (pg_catalog.now() at time zone 'utc')::date;
  u public.ai_usage;
  g int;
begin
  insert into public.ai_usage (user_id, day) values (p_user, today) on conflict do nothing;
  select * into u from public.ai_usage where user_id = p_user and day = today for update;
  if u.texts >= p_max_texts or u.text_calls >= p_max_calls then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'daily');
  end if;
  insert into public.ai_daily (day) values (today) on conflict do nothing;
  select calls into g from public.ai_daily where day = today for update;
  if g >= p_max_global then return pg_catalog.jsonb_build_object('ok', false, 'reason', 'global'); end if;

  update public.ai_daily set calls = calls + 1 where day = today;
  update public.ai_usage set texts = texts + 1, text_calls = text_calls + 1
    where user_id = p_user and day = today returning * into u;
  return pg_catalog.jsonb_build_object('ok', true, 'day', today,
    'left', case when u.text_calls >= p_max_calls then 0 else greatest(p_max_texts - u.texts, 0) end);
end $$;

-- What became of the call; p_ok and p_billed mean the same as in ai_settle.
create or replace function public.ai_write_settle(p_user uuid, p_day date, p_ok boolean, p_billed boolean, p_input int, p_output int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not p_ok then
    update public.ai_usage set texts = greatest(texts - 1, 0),
      text_calls = greatest(text_calls - (case when p_billed then 0 else 1 end), 0)
      where user_id = p_user and day = p_day;
  end if;
  update public.ai_daily set
    calls         = greatest(calls - (case when not p_ok and not p_billed then 1 else 0 end), 0),
    failed        = failed + (case when p_ok then 0 else 1 end),
    input_tokens  = input_tokens + greatest(coalesce(p_input, 0), 0),
    output_tokens = output_tokens + greatest(coalesce(p_output, 0), 0)
    where day = p_day;
end $$;

create or replace function public.ai_write_left(p_user uuid, p_max_texts int, p_max_calls int, p_max_global int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object(
    'left', case when coalesce(u.text_calls, 0) >= p_max_calls then 0 else greatest(p_max_texts - coalesce(u.texts, 0), 0) end,
    'full', coalesce(d.calls, 0) >= p_max_global)
  from (select (pg_catalog.now() at time zone 'utc')::date as day) x
  left join public.ai_usage u on u.user_id = p_user and u.day = x.day
  left join public.ai_daily d on d.day = x.day;
$$;

revoke all on function public.ai_write_take(uuid, int, int, int) from public, anon, authenticated;
revoke all on function public.ai_write_settle(uuid, date, boolean, boolean, int, int) from public, anon, authenticated;
revoke all on function public.ai_write_left(uuid, int, int, int) from public, anon, authenticated;
grant execute on function public.ai_write_take(uuid, int, int, int) to service_role;
grant execute on function public.ai_write_settle(uuid, date, boolean, boolean, int, int) to service_role;
grant execute on function public.ai_write_left(uuid, int, int, int) to service_role;
-- PostgREST must notice the new functions at once
notify pgrst, 'reload schema';
