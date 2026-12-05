#!/usr/bin/env bash
# Instagram listings, Phase 2 (20261220120000_ig_listings_intake.sql): imports from tagged posts, the upload
# screen and Android share, daily limits. Builds on the Phase 1 test data. Needs Postgres 16.
#   ./ig-intake.test.sh      (run as a Postgres superuser, from tests/show-mode)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_ig_intake}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -d "$DB" -f supabase-stub.sql >/dev/null
psql -q -d "$DB" -f ig-listings.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-intake.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR|NOTICE' || true
[ -n "${KEEP_DB:-}" ] || dropdb "$DB"
