-- English Daily: a keep-alive ping (P2-3).
-- One idempotent script: paste it into Supabase → SQL Editor and press Run. Running it again is safe.
--
-- The GitHub Actions workflow .github/workflows/keepalive.yml calls this function every two days
-- through the REST API (POST /rest/v1/rpc/ping, with the publishable key). Each call runs a real
-- query in the database, which is what keeps a Free project from being paused for inactivity.
--
-- The function reads no user data and no table: it returns the server time and nothing else.
-- security invoker: it runs with the caller's rights, which are none beyond EXECUTE.
-- search_path is empty, so every name it uses must be schema-qualified.

create or replace function public.ping()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.now();
$$;

-- Only the anon role (the publishable key used by the workflow) may call it.
-- Revoke first, then grant, so re-running the script leaves exactly this state.
revoke all on function public.ping() from public, anon, authenticated;
grant execute on function public.ping() to anon;
