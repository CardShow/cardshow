#!/usr/bin/env bash
# Show vendor directory, Phases 1 and 2 (20261228120000_show_vendors.sql, 20261229120000_show_vendors_collect.sql). Needs Postgres 16.
# Builds on the Card Shop Finder test database + the Instagram listings migration (dealer_social_accounts).
#   ./show-vendors.test.sh   (run as a Postgres superuser, from tests/show-mode)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_show_vendors}
DB="$DB" KEEP=1 ./csf-events.test.sh >/dev/null
psql -q -d "$DB" -f ../../supabase/migrations/20261219120000_ig_listings.sql >/dev/null 2>&1
psql -q -d "$DB" -f show-vendors.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true
# Phase 2 (automatic collection)
psql -q -d "$DB" -f show-vendors-collect.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true
[ -n "${KEEP:-}" ] || dropdb "$DB"
