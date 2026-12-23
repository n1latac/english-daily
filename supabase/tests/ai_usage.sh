#!/bin/bash
# Tests migrations/0003_ai_usage.sql and 0005_ai_writing.sql in a throwaway local Postgres (needs initdb/pg_ctl/psql in PATH).
# Nothing touches the real project: a new cluster in a temp folder, a unix socket only, removed at the end.
# Usage: bash supabase/tests/ai_usage.sh
set -euo pipefail
export LC_ALL=C
here="$(cd "$(dirname "$0")/.." && pwd)"
dir="$(mktemp -d /tmp/ed-pg.XXXXXX)"
cleanup() { pg_ctl -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT
initdb -D "$dir/data" -U postgres -A trust --no-sync >/dev/null
pg_ctl -D "$dir/data" -o "-c listen_addresses='' -k $dir -c max_connections=100" -l "$dir/log" -w start >/dev/null
export PGHOST="$dir" PGUSER=postgres PGDATABASE=postgres PGOPTIONS="-c client_min_messages=warning"
q() { psql -XqAt -v ON_ERROR_STOP=1 -c "$1"; }
fails=0
is() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got «$2», want «$3»"; fails=$((fails+1)); fi; }
denied() { if out="$(q "$2" 2>&1)"; then echo "FAIL $1: allowed ($out)"; fails=$((fails+1)); else case "$out" in *"permission denied"*) echo "ok   $1";; *) echo "FAIL $1: $out"; fails=$((fails+1));; esac; fi; }

# what Supabase provides: roles, auth.users, auth.uid()
q "create role anon; create role authenticated; create role service_role bypassrls;
   create schema auth; create table auth.users (id uuid primary key);
   grant usage on schema auth to authenticated;
   create function auth.uid() returns uuid language sql stable as \$f\$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid \$f\$;"
q "grant usage on schema public to anon, authenticated, service_role"

A=00000000-0000-0000-0000-00000000000a; B=00000000-0000-0000-0000-00000000000b; C=00000000-0000-0000-0000-00000000000c
q "insert into auth.users values ('$A'), ('$B'), ('$C')"
psql -Xq -v ON_ERROR_STOP=1 -f "$here/migrations/0001_accounts.sql"
psql -Xq -v ON_ERROR_STOP=1 -f "$here/migrations/0003_ai_usage.sql"

# take <user> <kind> <talk|null> [talks calls global turns reviews]
take() { local talk="null"; [ "$3" != null ] && talk="'$3'"; q "set role service_role; select public.ai_take('$1', '$2', $talk, ${4:-2}, ${5:-40}, ${6:-1000}, ${7:-3}, ${8:-1})"; }
f() { printf '%s' "$1" | sed -n "s/.*\"$2\": \"\{0,1\}\([^\",}]*\).*/\1/p"; }
settle() { q "set role service_role; select public.ai_settle('$1', '$2', '$3', (now() at time zone 'utc')::date, $4, $5, $6, $7)" >/dev/null; }

r="$(take $A start null)"; T="$(f "$r" talk)"
is "start is allowed" "$(f "$r" ok)/$(f "$r" left)" "true/1"
is "turns count up" "$(f "$(take $A turn $T)" turn)$(f "$(take $A turn $T)" turn)$(f "$(take $A turn $T)" turn)" "123"
is "no turn past the limit" "$(f "$(take $A turn $T)" reason)" over
settle $A turn $T false true 100 0
is "a failed turn is given back" "$(f "$(take $A turn $T)" turn)" 3
is "somebody else's talk" "$(f "$(take $B turn $T)" reason)" gone
is "review once" "$(f "$(take $A review $T)" ok)/$(f "$(take $A review $T)" reason)" "true/over"
settle $A turn $T false true 0 0
is "no turns after the review" "$(f "$(take $A turn $T)" reason)" over
r="$(take $A start null)"; T2="$(f "$r" talk)"
is "daily talks run out" "$(f "$(take $A start null)" reason)" daily
settle $A start $T2 false false 0 0
is "a failed start is given back" "$(f "$(take $A start null)" ok)" true
is "daily calls limit" "$(f "$(take $A start null 99 1)" reason)" daily
q "update public.ai_talks set created_at = now() - interval '25 hours' where id = '$T'"
is "an old talk is gone" "$(f "$(take $A turn $T 9 99 1000 9)" reason)" gone
is "left for a new learner" "$(q "set role service_role; select public.ai_left('$C', 2, 40, 1000)")" '{"full": false, "left": 2}'
is "tokens are summed" "$(q "select input_tokens from public.ai_daily")" 100

# billed and unbilled failures
before="$(q "select calls from public.ai_usage where user_id='$A'")"
r="$(take $A start null 99 99)"; settle $A start "$(f "$r" talk)" false true 5 5
is "a billed failure still counts as a call" "$(q "select calls from public.ai_usage where user_id='$A'")" $((before+1))
r="$(take $A start null 99 99)"; settle $A start "$(f "$r" talk)" false false 0 0
is "an unbilled one does not" "$(q "select calls from public.ai_usage where user_id='$A'")" $((before+1))

# parallel requests can't pass a limit
par() { local pids=() i; : > "$dir/out"; for i in $(seq 1 "$1"); do ( eval "$2" >> "$dir/out" ) & pids+=($!); done; for i in "${pids[@]}"; do wait "$i" || true; done; grep -c '"ok": true' "$dir/out" || true; }
is "40 parallel starts, 2 allowed" "$(par 40 "take $B start null 2")" 2
TB="$(q "select id from public.ai_talks where user_id='$B' limit 1")"
is "40 parallel turns, 3 allowed" "$(par 40 "take $B turn $TB 2 40 1000 3")" 3
g="$(q "select calls from public.ai_daily")"
is "parallel starts of two learners, global cap leaves 5" "$(par 40 "take \$( [ \$((i%2)) = 0 ] && echo $B || echo $C ) start null 99 99 $((g+5))")" 5
is "the cap has its own reason" "$(f "$(take $C start null 99 99 $((g+5)))" reason)" global

# rights
for role in anon authenticated; do
  for t in ai_usage ai_talks ai_daily; do
    denied "$role can't read $t" "set role $role; select * from public.$t"
    denied "$role can't change $t" "set role $role; delete from public.$t"
  done
  denied "$role can't run ai_take" "set role $role; select public.ai_take('$A','start',null,9,9,9,9,9)"
  denied "$role can't run ai_settle" "set role $role; select public.ai_settle('$A','turn',null,current_date,false,false,0,0)"
  denied "$role can't run ai_left" "set role $role; select public.ai_left('$A',1,1,1)"
done
is "RLS is on" "$(q "select count(*) from pg_class where relname in ('ai_usage','ai_talks','ai_daily') and relrowsecurity")" 3
is "search_path is empty" "$(q "select count(*) from pg_proc where proname in ('ai_take','ai_settle','ai_left') and proconfig::text like '%search_path=%'")" 3

# a second run keeps the counters; deleting the account removes the rows
n="$(q "select sum(calls) from public.ai_usage")"
psql -Xq -v ON_ERROR_STOP=1 -f "$here/migrations/0003_ai_usage.sql"
is "a second run keeps the counters" "$(q "select sum(calls) from public.ai_usage")" "$n"
q "set role authenticated; set request.jwt.claims = '{\"sub\":\"$B\"}'; select public.delete_my_account()" >/dev/null
is "account deletion removes the usage" "$(q "select (select count(*) from public.ai_usage where user_id='$B') + (select count(*) from public.ai_talks where user_id='$B')")" 0

# ---------- 0005: the writing check ----------
D=00000000-0000-0000-0000-0000000000d0
q "insert into auth.users values ('$D')"
before="$(q "select public.ai_left('$C', 99, 99, 9999)")"
for i in 1 2; do psql -Xq -v ON_ERROR_STOP=1 -f "$here/migrations/0005_ai_writing.sql"; done
is "0005 keeps the talk counters" "$(q "select public.ai_left('$C', 99, 99, 9999)")" "$before"
wtake() { q "set role service_role; select public.ai_write_take('$1', ${2:-3}, ${3:-6}, ${4:-9999})"; }
wsettle() { q "set role service_role; select public.ai_write_settle('$1', (now() at time zone 'utc')::date, $2, $3, 100, 50)" >/dev/null; }
wleft() { q "set role service_role; select public.ai_write_left('$1', 3, 6, 9999)"; }
is "texts count down" "$(f "$(wtake $D)" left)$(f "$(wtake $D)" left)$(f "$(wtake $D)" left)" 210
is "no text past the limit" "$(f "$(wtake $D)" reason)" daily
wsettle $D false false
is "a failed check is given back" "$(f "$(wleft $D)" left)" 1
for i in 1 2 3 4; do wtake $D >/dev/null; wsettle $D false true; done
is "billed failures run out" "$(f "$(wtake $D)" reason)/$(f "$(wleft $D)" left)" "daily/0"
is "conversations are not touched" "$(q "select talks || '/' || calls from public.ai_usage where user_id='$D'")" "0/0"
g="$(q "select calls from public.ai_daily")"
is "the site's cap is shared" "$(f "$(wtake $C 9 9 "$g")" reason)" global
wpar() { local d; d="$(mktemp -d "$dir/p.XXXX")"; for i in $(seq 1 20); do (wtake $C 4 99 > "$d/$i" 2>&1) & done; wait; cat "$d"/* | grep -c '"ok": true'; }
is "20 at once: only 4 pass" "$(wpar)" 4
for role in anon authenticated; do
  denied "$role can't run ai_write_take" "set role $role; select public.ai_write_take('$A',9,9,9)"
  denied "$role can't run ai_write_settle" "set role $role; select public.ai_write_settle('$A',current_date,false,false,0,0)"
  denied "$role can't run ai_write_left" "set role $role; select public.ai_write_left('$A',9,9,9)"
done
is "0005: search_path is empty" "$(q "select count(*) from pg_proc where proname like 'ai\_write\_%' and proconfig::text like '%search_path=%'")" 3

# the function itself on top of this database (Node 22.18+ runs its TypeScript as is)
node --no-warnings --experimental-strip-types "$here/tests/talk_function.mjs" || fails=$((fails+1))
# and in Deno, the runtime of Supabase, when it is installed (DENO=/path/to/deno)
if command -v "${DENO:-deno}" >/dev/null; then node "$here/tests/talk_deno.mjs" || fails=$((fails+1)); else echo "skip Deno is not installed"; fi

echo; [ "$fails" = 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
