#!/usr/bin/env bash
# Instagram listings, Phase 3 (20261221120000_ig_listings_reader.sql): claiming, finishing and retrying
# imports, the CardSight budget, expired uploads, pickup shows. Builds on the Phase 1 + 2 test data.
#   ./ig-reader.test.sh      (run as a Postgres superuser, from tests/show-mode; Postgres 16)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_ig_reader}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -d "$DB" -f supabase-stub.sql >/dev/null
psql -q -d "$DB" -f ig-listings.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-intake.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-reader.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true
[ -n "${KEEP_DB:-}" ] || dropdb "$DB"
