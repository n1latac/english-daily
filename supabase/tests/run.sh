#!/usr/bin/env bash
# Access rules of 0004_friends.sql, checked on a throwaway local Postgres (needs initdb/pg_ctl/psql in PATH).
# Makes a cluster in a temp folder with a stand-in for Supabase's auth schema and roles, runs the migrations
# (0004 twice: it must be idempotent), then friends.sql. Never talks to the real project. Usage: supabase/tests/run.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dir="$(mktemp -d /tmp/ed-pg.XXXXXX)"
export PGHOST="$dir" PGPORT=54329 PGUSER=postgres PGDATABASE=postgres LC_ALL=en_US.UTF-8
unset PGPASSWORD PGSERVICE DATABASE_URL || true
cleanup() { pg_ctl -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT
initdb -D "$dir/data" -U postgres -A trust -E UTF8 --locale=en_US.UTF-8 >/dev/null
# only a socket inside the temp folder: nothing listens on the network
pg_ctl -D "$dir/data" -o "-k $dir -p $PGPORT -c listen_addresses=''" -l "$dir/log" -w start >/dev/null
run() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }
run -f "$here/stub.sql"
export PGOPTIONS="-c client_min_messages=warning"
for m in 0001_accounts 0004_friends 0004_friends; do run -f "$here/../migrations/$m.sql"; done
unset PGOPTIONS
run -f "$here/friends.sql"
