#!/usr/bin/env bash
# X stack sales Phase 5 (20270103120000). Needs Postgres 16.
# Synthetic data only.   ./x-stacks-invoices.test.sh   (run as a Postgres superuser, from tests/show-mode)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_x_inv}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -d "$DB" -f supabase-stub.sql >/dev/null
psql -q -d "$DB" -f x-stacks-invoices.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true

# Two buyers tap Take on the same card at the same moment: the first holds the row lock, the second is told it's taken.
RA=$(mktemp); RB=$(mktemp)
CARD=22222222-0000-0000-0000-000000000002
take() {  # $1 user id, $2 name, $3 seconds to keep the transaction open
  psql -qAt -d "$DB" -v ON_ERROR_STOP=1 <<SQL
set session authorization authenticator; set role authenticated;
select set_config('request.jwt.claim.sub', '$1', false) \\g /dev/null
begin;
select coalesce(take_listing('$CARD', '$2', '$2@example.test')->>'error', 'ok');
select pg_sleep($3) \\g /dev/null
commit;
SQL
}
take ffffffff-0000-0000-0000-000000000006 Fran 1.5 > "$RA" &
sleep 0.4
take bbbbbbbb-0000-0000-0000-000000000002 Bo 0 > "$RB"
wait
A=$(cat "$RA"); B=$(cat "$RB"); rm -f "$RA" "$RB"
WHO=$(psql -qAt -d "$DB" -c "select reserved_by from inventory where id = '$CARD'")
if [ "$A" = ok ] && [ "$B" = taken ] && [ "$WHO" = ffffffff-0000-0000-0000-000000000006 ]; then
  echo "PASS  36 two Takes at once: the first wins, the second is told it's taken"
else
  echo "FAIL  36 two Takes at once (first: $A, second: $B, held by: $WHO)"
fi
[ -n "${KEEP:-}" ] || dropdb "$DB"
