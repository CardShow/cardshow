#!/usr/bin/env bash
# Snap & Log (A1: photo kinds, capture types, type changes). Needs Postgres 16. Synthetic data only.
#   ./snap-log.test.sh          (run as a Postgres superuser, from tests/show-mode)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_snap_log}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -d "$DB" -f supabase-stub.sql >/dev/null
psql -q -d "$DB" -f snap-log.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true
