# Show Mode tests

Browser tests run app.html against an in-page fake of Supabase (`mock-supabase.js`) that
implements `record_sale` / `void_sale` with the same rules as the SQL, returns network
errors while the browser is offline, and enforces the ledger's unique `client_sale_id`.
`mock-supabase-legacy.js` is the same fake with the Show Mode migration missing.

```bash
cd tests/show-mode && npm install
python3 -m http.server 8765 --directory ../..   # serve the repo root, in another terminal
node show-mode.e2e.mjs "iPhone 13"
node show-mode.e2e.mjs "Pixel 7"
node show-mode-legacy.e2e.mjs
node case-scan.e2e.mjs "iPhone 13"           # Phase 3: case scan A–D (also "Pixel 7")
node add-cards.e2e.mjs "iPhone 13"           # Add cards sheet: one card, type it in, spreadsheet
node join-show.e2e.mjs "iPhone 13"           # Seller self-join + the Show Mode gate
node show-directory.e2e.mjs "iPhone 13"      # Show Directory (platform owner) + seller show requests
node show-status.e2e.mjs "iPhone 13"         # Show status follows the dates (Upcoming / Active / Past)
node images.e2e.mjs "iPhone 13"              # Phase 4: card images, catalog ids, share-card photo + handle opt-in
node double-sale-offline.e2e.mjs "iPhone 13" # double-sale dialog + offline inventory (cards and shows saved on the device)
node auth-signout.e2e.mjs "iPhone 13"        # sign out → the sign-in button works again (was stuck on "Loading…")
node cost-tracking.e2e.mjs "iPhone 13"      # stock codes, private cost, profit on sales, offline replay
node cost-tracking-legacy.e2e.mjs "iPhone 13" # same, before the cost migration has run
node snap-sell.e2e.mjs "iPhone 13"          # Snap & Sell: offline capture, sync without duplicates, undo, Needs details, report + analytics totals
node snap-log.e2e.mjs "iPhone 13"           # Snap & Log: four slots, type inference, sale/buy/trade offline, sync, trade screen link, quick bar
node show-home.e2e.mjs "iPhone 13"          # Show Home: show list, report sections, donuts, quality strip, CSV, snapshots, baseline
node show-log-import.e2e.mjs "iPhone 13"    # Show log import: parsing, review, payload, re-import, Needs details
node trade-log.e2e.mjs "iPhone 13"          # Trade screen: balance, offline save, sync, undo, buy, Show Home edit/undo
node quick-bar.e2e.mjs "iPhone 13"          # Quick bar: syntax, preview, sale/lot/trade/buy, undo, offline
node seller-v2.e2e.mjs "iPhone 13"          # Seller Dashboard v2 shell: flag off/on, routes, back/forward, refresh, Show Mode, phone tabs (also "Pixel 7", "Desktop Chrome")
node csf-feed.e2e.mjs "iPhone 13"           # Card Shop Finder: Show feed (owner), Directory filter + credit, seller join list + pickup credit
node csf-sync.test.mjs                       # Card Shop Finder sync with the CSF API stubbed: paging, errors, emails, key never logged (no browser)
./csf-events.test.sh                         # Card Shop Finder sync in Postgres: shows, matching, removals, emails, security (run as a Postgres superuser)
node card-image.test.mjs                     # netlify/functions/card-image.js with CardSight stubbed (no browser)
node show-vendors.e2e.mjs "iPhone 13"        # Show vendors admin tab + "Who's vending" on show.html (also "Pixel 7", "Desktop Chrome")
node show-vendors.test.mjs                   # show vendor parse job + API with Graph, Claude and the DB faked (no browser)
./show-vendors.test.sh                       # show vendor directory in Postgres: intake, matching, publish, remove, public list, access
```
Set `CHROMIUM_PATH` to use a specific Chromium (the cloud container has `/opt/pw-browsers/chromium`).
Each line prints PASS or FAIL. The camera is Chromium's fake device.

Database tests (Postgres 16, no Supabase needed; `supabase-stub.sql` stands in for the
`auth` and `storage` schemas and the existing tables):
```bash
createdb cs_test
psql -d cs_test -f supabase-stub.sql
psql -d cs_test -f ../../supabase/migrations/20261023120000_show_mode_sales.sql
psql -d cs_test -f sales.test.sql
psql -d cs_test -f ../../supabase/migrations/20261027120000_seller_self_join.sql
psql -d cs_test -f self-join.test.sql
psql -d cs_test -f ../../supabase/migrations/20261028120000_show_directory.sql
psql -d cs_test -f show-directory.test.sql
psql -d cs_test -f show-status.test.sql      # runs 20261029120000_show_auto_status.sql itself
psql -d cs_test -f show-mode-images.test.sql # runs 20261030120000_show_mode_images.sql itself (twice)
psql -d cs_test -f delete-show.test.sql      # runs 20261031120000_delete_show.sql itself (twice)
psql -d cs_test -f show-directory-social.test.sql # runs 20261105120000_show_directory_social_sales.sql itself (twice)
psql -d cs_cost -f cost-tracking.test.sql    # fresh db + supabase-stub.sql; runs 20261114120000_cost_tracking.sql itself (twice)
psql -d cs_snap -f snap-sell.test.sql        # fresh db + supabase-stub.sql; seeds ledger rows, runs 20261115120000_snap_sell.sql itself (twice)
./snap-log.test.sh                          # Snap & Log: photo kinds, capture types, set_snap_capture_type() (fresh db)
./show-log-import.test.sh                   # import_show_log(): synthetic log, hand-checked report, dedup, refusals (fresh db)
./inventory-rls.test.sh                     # Inventory security: own-row writes, trust fields, then 5 suites re-run with it (fresh db)
./show-inventory-rls.test.sh                # show_inventory security: who can publish/remove cards, then 3 suites re-run with it (fresh db)
./show-sellers-rls.test.sh                  # show_sellers security: organizer-only writes, join/leave via functions, then self-join + directory re-run
./shows-rls.test.sh                         # shows security: organizer-only writes, listing locked, then self-join + directory re-run
node marketplace-dealer.e2e.mjs "iPhone 13"   # marketplace listing controls (panel, Edit Card, chips); also "Pixel 7"
./sellers-rls.test.sh                       # sellers security: own-row writes, email hidden, handle locked, then self-join + directory re-run
./shows-rls.test.sh                         # shows security: organizer-only writes, listing locked, then self-join + directory re-run
node marketplace-dealer.e2e.mjs "iPhone 13"   # marketplace listing controls (panel, Edit Card, chips); also "Pixel 7"
./marketplace-listings.test.sh              # Marketplace Phase 0: listing guard, publish/reserve/release/mark_sold/expire, race (fresh db)
./marketplace-search.test.sh                # Marketplace Phase 1: pricing tables/guard, search, listing page, shows, saved searches, 10k timing (fresh db)
node marketplace-pricing.test.mjs           # Pricing job (Card Hedge stubbed), read-only MCP server, saved-search emails (run npm install at the repo root first)
./show-geocoding.test.sh                    # Show coordinates: guard, reset on address change, platform owner (fresh db)
node show-geocoding.test.mjs                # Census places + geocoder (stubbed; LIVE=1 for the real one), geocode-shows, MCP near a city
./pricing-admin.test.sh                     # Pricing admin: organizers locked out, queue, match / retry / ignore (fresh db)
node pricing-admin.e2e.mjs "iPhone 13"      # Pricing tab (platform owner), function faked in-page; also "Pixel 7"
./marketplace-photos.test.sh                # Listing image rule: slab photo for graded, photo or picked catalog image for raw, sealed exempt (fresh db)
node catalog-image-search.test.mjs          # catalog-image-search.js with CardSight stubbed (exact vs other matches, autos, inserts, number variants)
./trade-logging.test.sh                     # record_trade / update / delete: ids, idempotency, refusals, undo order (fresh db)
./marketplace-offer-rules.test.sh           # Dealer offer rules: saving, decline / counter / accept, card overrides and opt-out, at a show, comp basis, bundles (fresh db, 35 checks)
./marketplace-orders.test.sh                # Buy Now orders: payment methods, place / confirm / paid / shipped, holds and offers into orders, the sweep, privacy (fresh db, 53 checks)
node order-notices.test.mjs                 # Order emails and order-notify-now with Supabase and Loops stubbed (15 checks)
node marketplace-orders.e2e.mjs "iPhone 13" # Dealer Orders panel, payment methods, confirm / not available / paid / shipped; also "Pixel 7"
TITO_FIXTURE_DIR=/path/to/csvs ./trades.test.sh # Trades + Show Home: Tito's Nov 7 Show Report via dealer_show_report(), then show-home.test.sql (fresh db, runs the migrations itself)
./mcp-seller-phase4.test.sh                 # Seller MCP Phase 4: log_trade, captures, resolve / change type, show report, access (builds on the Phase 3 + 3b data, 42 checks)
KEEP_DB=1 ./mcp-seller-phase4.test.sh && node mcp-seller-phase4.test.mjs  # Phase 4 through the real server code (17 checks)
./ig-listings.test.sh                        # Instagram listings Phase 1: verification codes, options, defaults, import tables, access (44 checks)
node ig-verify.test.mjs                     # Instagram listings Phase 1: codes in the tag collector (fake Supabase, 14 checks; npm install at the repo root first)
node ig-listings.e2e.mjs "iPhone 13"        # Profile → Instagram listings + listing defaults on the account (serves pages from disk; also "Pixel 7", "Desktop Chrome")
./ig-intake.test.sh                          # Instagram listings Phase 2: tag imports, uploads, daily limits, access (builds on the Phase 1 data, 26 checks)
./ig-intake-mcp.test.sh                      # Phase 2 MCP functions on the seller MCP Phase 3 + 3b data (14 checks)
KEEP_DB=1 ./ig-intake-mcp.test.sh && node ig-intake-mcp.test.mjs  # import_cards_from_photos / list_imports through the real server code (10 checks)
node ig-intake.test.mjs                     # post intent + the tag collector's listing routing (fakes, 29 checks)
./ig-reader.test.sh                          # Instagram listings Phase 3: claim / finish / retry, CardSight budget, pickup shows (22 checks)
node ig-reader.test.mjs                     # the import job: card + caption reading, lots, pickup, sold posts, retries (Claude, CardSight, storage stubbed; real sharp crops, 42 checks)
./ig-add.test.sh                            # Instagram listings Phase 4: adding items to inventory, duplicates, stock codes, GTCR flags, permissions (22 checks)
node ig-add.test.mjs                        # ig-import-add.js + the GTCR helper (database and gtcr-trust-check stubbed, 11 checks)
./ig-review.test.sh                         # Instagram listings Phase 5: review inbox, Not a card / Skip, listing with defaults + caption, auto-list checks, summary claim (18 checks)
node ig-review.test.mjs                     # Add & list, ig-auto-list.js (automatic listing + summary email), stubbed (17 checks)
node ig-review.e2e.mjs "iPhone 13"          # review inbox #/s/import/review, Home row, Market box + badge (also "Pixel 7", "Desktop Chrome")
./ig-sync.test.sh                           # Instagram listings Phase 6: deleted post, caption sold / new price, notices, re-list (18 checks)
node ig-sync.test.mjs                       # the daily post check (ig-listing-source-check.js), Graph + Claude faked (14 checks)
node ig-sync.e2e.mjs "iPhone 13"            # post updates on Home, the review screen and Edit Card (also "Pixel 7", "Desktop Chrome")
node sw-share.test.mjs                      # Android share target: sw.js in Node with a fake IndexedDB, manifest, _redirects (8 checks)
node ig-import.e2e.mjs "iPhone 13"          # upload screen #/s/import/instagram: entry points, offline save + sync, limits, shared photos (also "Pixel 7", "Desktop Chrome")
```

## Buyer site support
- `./buyer-site.test.sh` — public listing photos and dealer contact (`20261203120000_marketplace_buyer_site.sql`), 14 checks.
- `./show-pages.test.sh` — show pages, pickup show, shipping price (`20261206120000_marketplace_show_pages.sql`), 15 checks.
- `node listing-photos.test.mjs` — photo sync library and `listing-photos-now` against a fake Supabase, 11 checks.
- The buyer site's own tests live in `buyer/test/` (see `buyer/README.md`).
