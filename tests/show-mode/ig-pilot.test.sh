#!/usr/bin/env bash
# Instagram listings, Phase 7 (20261227120000_ig_pilot_metrics.sql): pilot metrics, cert checks and the
# automatic-listing gate. Builds on the Phase 5 test database.
#   ./ig-pilot.test.sh      (run as a Postgres superuser, from tests/show-mode; Postgres 16)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_ig_pilot}
DB="$DB" KEEP_DB=1 ./ig-review.test.sh >/dev/null
psql -q -d "$DB" -f ig-pilot.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true
[ -n "${KEEP_DB:-}" ] || dropdb "$DB"
