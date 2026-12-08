#!/usr/bin/env bash
# Instagram listings, Phase 5 (20261223120000_ig_listings_review.sql): review inbox, Not a card / Skip, listing with
# the dealer's defaults and the caption, automatic listing checks and the summary email claim.
#   ./ig-review.test.sh      (run as a Postgres superuser, from tests/show-mode; Postgres 16)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_ig_review}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -d "$DB" -f supabase-stub.sql >/dev/null
psql -q -d "$DB" -f ig-listings.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-intake.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-reader.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ../../supabase/migrations/20261114120000_cost_tracking.sql >/dev/null 2>&1
psql -q -d "$DB" -f ../../supabase/migrations/20261129120000_marketplace_listing_photos.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-review.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true
[ -n "${KEEP_DB:-}" ] || dropdb "$DB"
