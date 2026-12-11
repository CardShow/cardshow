#!/usr/bin/env bash
# X stack sales, Phase 1 (X accounts, house rules, events, imports). Needs Postgres 16.
#   ./x-stacks.test.sh      (run as a Postgres superuser, from tests/show-mode)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_x_stacks}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -d "$DB" -f supabase-stub.sql >/dev/null
psql -q -d "$DB" -f x-stacks.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR|NOTICE' || true
[ -n "${KEEP_DB:-}" ] || dropdb "$DB"
