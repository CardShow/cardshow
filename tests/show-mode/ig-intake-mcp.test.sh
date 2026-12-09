#!/usr/bin/env bash
# Instagram listings Phase 2: the seller MCP tool import_cards_from_photos (mcp_import_cards_from_photos,
# mcp_import_submit, mcp_my_imports). Builds on the seller MCP Phase 3 + 3b test data. Needs Postgres 16.
#   ./ig-intake-mcp.test.sh      (KEEP_DB=1 keeps the database for ig-intake-mcp.test.mjs)
set -euo pipefail
cd "$(dirname "$0")"
DB=${DB:-cs_ig_intake_mcp}
dropdb --if-exists "$DB" >/dev/null 2>&1 || true
createdb "$DB"
psql -q -d "$DB" -f supabase-stub.sql >/dev/null
psql -q -d "$DB" -f mcp-seller-phase3.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f mcp-seller-phase3b.test.sql >/dev/null 2>&1
psql -q -d "$DB" -f ig-intake-mcp.test.sql 2>&1 | grep -E 'PASS|FAIL|ERROR' || true
[ -n "${KEEP_DB:-}" ] || dropdb "$DB"
