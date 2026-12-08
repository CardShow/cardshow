#!/usr/bin/env bash
# Instagram listings, Phase 4 (20261222120000_ig_listings_add.sql): adding read items to inventory, duplicates,
# stock codes, GTCR flags, permissions. Builds on the Phase 1-3 test data and the cost tracking migration.
#   ./ig-add.test.sh      (run as a Postgres superuser, from tests/show-mode; Postgres 16)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_ig_add}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -d "$DB" -f supabase-stub.sql >/dev/null
psql -q -d "$DB" -f ig-listings.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-intake.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-reader.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ../../supabase/migrations/20261114120000_cost_tracking.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-add.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true
[ -n "${KEEP_DB:-}" ] || dropdb "$DB"
