# CardShow — Claude Code Context

## Project Overview
CardShow is a sports card show inventory platform connecting buyers, sellers, and show organizers. Built as standalone HTML files, deployed at https://getcardshow.com via Netlify (GitHub auto-deploy).

## Tech Stack
- **Frontend:** Vanilla HTML/CSS/JS — no build step, no framework, no npm
- **Backend:** Supabase (postgres) — connected via CDN client in app.html and seller-browse.html
- **Hosting:** Netlify — auto-deploys from GitHub main branch
- **Domain:** getcardshow.com

## File Structure
```
index.html                        → Landing/marketing page (formerly landing.html); forwards password-reset link hashes to app.html; CTAs link to app.html?signup=1 / ?buyer=1
app.html                          → Main platform — seller/admin/buyer views (formerly index.html)
privacy.html                      → Privacy policy (effective 2026-10-25); served at /privacy via _redirects; #data-deletion anchor for data-deletion requests; linked from index.html footer
show.html                         → Public show page (short link show.html?id=<showId>, loads from the DB; old hash-encoded links still open)
seller-browse.html                → Buyer-facing seller storefront (QR scan destination)
_redirects                        → Netlify routing rules
netlify.toml                      → Disables pretty URLs (critical for show.html hash routing); functions = "netlify/functions"
netlify/functions/psa-lookup.js   → Serverless: POST {cert, grader} → normalized card object (PSA + CGC APIs)
netlify/functions/marketplace-waitlist.js → Serverless: POST {email, company(honeypot)} → sets Loops contact field marketplaceWaitlist = true (creates the contact if new); the landing page's "Get notified" form
netlify/functions/vision-scan.js         → Serverless: POST {image, mediaType} → normalized card object via Claude vision (Sprint 2)
netlify/functions/scan-card.js           → Serverless: POST {image_base64, media_type} → structured card object + per-field 0-1 confidence, used by Photo Scan & Card Fingerprinting (Scan-to-Sell POS + Manual Sale modal); separate from vision-scan.js because this prompt distinguishes a slab's cert number from the card's own printed serial number
netlify/functions/trading-card-lookup.js → Serverless: POST {query, sport?} → card search results from Trading Card API (Sprint 3); write-through cache via card_search_cache table (7-day TTL)
netlify/functions/invalidate-search-cache.js → Serverless: POST {query} → deletes matching rows from card_search_cache; protected by x-invalidate-secret header
netlify/functions/trade-og.js            → Serverless: GET /trade/:id → OG-tagged HTML for social crawlers, redirects humans into trade-zone.html (Trade Zone Phase 5)
netlify/functions/gtcr-trust-check.js    → Serverless: GTCR Trust Check (READ key) — POST {action:'check'|'resolve'|'verify_removal'} → stolen/lost cert lookup, sets inventory.trust_flag, logs cert_trust_checks (see "Trust Check via GTCR")
netlify/functions/gtcr-registry.js       → Serverless: GTCR consent + registration (WRITE key) — POST {action:'status'|'grant'|'revoke'|'reconcile'}
scripts/gtcr-write-roundtrip.js          → Local test of GTCR's register/remove endpoints with a fake cert (needs GTCR_WRITE_API_KEY in the shell)
netlify/functions/gtcr-daily-recheck.js → Scheduled (hourly): calls gtcr-trust-check's daily_recheck action so every unsold graded card is re-checked about once a day
supabase/migrations/20261102120000_gtcr_daily_recheck.sql → inventory.trust_recheck_at + index (daily GTCR recheck queue)
supabase/migrations/20261101120000_gtcr_buyer_badge.sql → inventory.trust_clear_at + trigger that clears it on a cert/grader edit (buyer GTCR badge)
supabase/migrations/20260925120000_gtcr_trust_check.sql → inventory.trust_flag + cert_trust_checks / gtcr_consent_events / gtcr_registrations (RLS: read-own, no client writes)
netlify/functions/expire-trade-posts.js  → Scheduled (hourly, see netlify.toml): calls expire_stale_trade_posts() RPC to hide stale trade_posts from the live board
netlify/functions/refresh-show-statuses.js → Scheduled (hourly): calls refresh_show_statuses() so shows.status follows the dates — see "Automatic Show Status"
netlify/lib/csf-events.js                → The Card Shop Finder events feed: fetch (X-API-Key header only), completeness checks, csf_sync_apply(), removal emails — see "Card Shop Finder events"
netlify/functions/sync-csf-events.js     → Scheduled (every 6 hours): one Card Shop Finder sync
netlify/functions/csf-feed-admin.js      → Platform owner POST {action:'run'}: "Run sync now" (scheduled functions can't be called by URL in production)
js/show-feed-admin.js                    → Show Directory → "Show feed": run log, Run sync now, match review, removed shows; the CSF credit on Directory rows
supabase/migrations/20261210120000_csf_events.sql → external_events / external_sync_runs / external_event_matches / external_show_removals / external_show_notices, shows.source / external_event_id / feed_removed_at, csf_sync_apply(), credit fields on list_upcoming_shows / get_show_page / _listing_next_show
supabase/migrations/20261029120000_show_auto_status.sql → refresh_show_statuses() (service_role only); fixes every show once when run

netlify/lib/social-pipeline.js           → Shared code for Social Sale Ingestion (extraction prompt, price rules, PSA cache, show matching, dedup) — see that section
netlify/lib/meta-graph.js                → Shared Meta Graph API client: graphGet / graphPaginate, retries, typed errors, token redaction (see "Instagram Social Ingest")
netlify/functions/ig-tags-collector.js   → Scheduled (every 3h): posts that tag @cardshow.io → v2 social_posts (ingest_method 'ig_tag') → v2 pipeline
netlify/functions/social-source-check.js → Scheduled (Mon 08:00 UTC): marks approved Instagram posts that were deleted (social_posts.source_deleted_at)
netlify/functions/meta-graph-health.js   → Admin-only POST {test:'ping'|'braces'|'bad_token'|'collect'}: checks the Meta token and setup; 'collect' runs the tag collector on a deploy preview
supabase/migrations/20261103120000_ig_social_ingest.sql → integration_health, featured_dealers, Instagram columns on social_posts — run after social_sales v1 + v2
supabase/migrations/20261104120000_social_reviewer_role.sql → social_reviewers + is_social_reviewer() read-only RLS policies (IG ingest Phase 2)
netlify/functions/social-intake.js       → Admin manual intake: create draft post → add_media (one image per call) → submit
netlify/functions/prefilter-social-posts-background.js → Discovery funnel (metadata → caption → image triage); queued or filtered_out
netlify/functions/extract-social-sale-background.js / verify-certs-background.js / resolve-and-route-background.js → the three pipeline stages
netlify/functions/social-review-api.js   → Admin review queue API (approve / reject / duplicate / reverify / report / hashtags / watchlist)
netlify/functions/social-pipeline-sweep.js / purge-social-evidence.js / social-slot-planner.js → Scheduled: hourly re-kick, daily evidence purge, weekly IG hashtag plan
supabase/migrations/20261012120000_social_sales_v1.sql → Social Sale Ingestion schema, RPCs, v_comp_sales view, private social-evidence bucket
supabase/migrations/20261012140000_social_sales_v2.sql → v1 → v2 upgrade (column names, text grade, admin read RLS, slot cap) — run after v1
.env.example                             → Placeholder env vars for all keys
downloads/                               → Static file downloads served by Netlify
downloads/CardShow_Inventory_Template.xlsx → Pre-filled inventory template (13 example rows); linked from landing page and footer
downloads/.gitkeep                       → Tracks empty directory in git
trade-zone.html                          → Trade Zone guest quick-post + board + trade flow (standalone, lightweight — see "Trade Zone" section)
trade-board.html                         → Trade Zone venue-monitor live board + ?report=1 organizer report mode
js/trade-zone.js                         → Guest auth, post/board/propose/confirm/claim logic for trade-zone.html
js/trade-board.js                        → Realtime board rendering + report aggregation for trade-board.html
js/trade-share.js                        → Phase 4 canvas compositor + Web Share API for the branded trade graphic
supabase/migrations/20260825120000_trade_zone.sql → Trade Zone schema, storage buckets, RLS, and RPC functions — run in Supabase SQL editor
js/show-mode.js                   → Show Mode v2 (flag show_mode_v2): routing, outbox, captures, identification, all Show Mode screens — loaded by app.html before its main script (bump its ?v= on change)
js/show-mode-scan.js              → Show Mode case scan (screens A–D): per-photo queue, review, commit — loaded right after js/show-mode.js
js/cost-tracking.js               → Stock codes + private cost/profit (owner-only) — loaded after js/show-mode-scan.js; see "Cost Tracking & Stock Codes"
supabase/migrations/20261114120000_cost_tracking.sql → inventory.stock_code (+ key, unique per seller), stock_code_counters, assign_stock_codes()/set_stock_code(), inventory_costs, transaction_costs (owner-only RLS)
js/snap-sell.js                   → Snap & Log (was Snap & Sell): photos of cards/money out and in, details later, for a sale, buy or trade (Show Mode screens #/sm/<show>/snap and /needs) — loaded after js/cost-tracking.js; see "Snap & Sell" and "Snap & Log"
supabase/migrations/20261115120000_snap_sell.sql → snap_sales, transaction_items (+ backfill + ledger trigger), transaction_photos, private sale-photos bucket, void_snap_sale(), show_sale_item_counts(); ledger source 'snap'
supabase/migrations/20261217120000_snap_log.sql → Snap & Log: photo kinds cards_out/cards_in/cash_out/cash_in/payment_screen + direction, snap_sales type/cash/link columns, set_snap_capture_type(), sales-only item counts
supabase/migrations/20261118120000_trades_show_home.sql → dealer_shows, dealer_transactions (trades/buys, owner-only), transaction_items.direction, transaction_item_costs, inventory_snapshots, show_trade_count(), dealer_show_report() — see "Trades + Show Home"
scripts/load_fixture_tito_nov7.js → TitoCollects' Nov 7 import package (CSVs from Drive, not in the repo) → SQL for one dealer; golden fixture for dealer_show_report()
supabase/migrations/20261119120000_show_home.sql → dealer_show_report() + unbalanced/ungrouped lists, dealer_show_list(), take_inventory_snapshot(), close_ended_show_snapshots() (Show Home, Phase 2)
js/show-home.js                   → Seller "Shows" tab: show list with P/L, Show Home report, snapshots, inventory baseline — loaded after js/snap-sell.js; see "Trades + Show Home"
js/show-log-import.js             → Show Home → "Import show log": read a CSV/Excel/pasted log, review, import_show_log() — loaded after js/show-home.js; see "Phase 3" under "Trades + Show Home"
supabase/migrations/20261120120000_show_log_import.sql → inventory.identification_status, import_show_log(), show_log_imported_keys() (Trades + Show Home Phase 3)
js/trade-log.js                   → Show Mode "Log a trade or buy" (#/sm/<show>/trade, /buy): cards out, cards in, cash, balance; offline outbox ops trade_save / trade_delete — loaded after js/show-log-import.js; see "Phase 4" under "Trades + Show Home"
js/marketplace-dealer.js          → Marketplace dealer listing controls: Marketplace panel, Edit Card section, LISTED chips (switch MARKETPLACE_UI_LAUNCHED, on for every seller since 2026-12-09; ?marketplace=0 hides it on one browser) — loaded after js/quick-bar.js; see "Dealer listing controls" under "CardShow Marketplace"
js/quick-bar.js                   → Show Mode home quick bar: "S12 120", "lot 120", "T S12 for … +20", "B 50 …" in one line — loaded after js/trade-log.js; see "Quick bar" under "Trades + Show Home"
supabase/migrations/20261121120000_trade_logging.sql → record_trade() (idempotent), update_dealer_trade(), delete_dealer_trade() (Trades + Show Home Phase 4)
netlify/functions/close-show-snapshots.js → Scheduled (hourly): close_ended_show_snapshots() writes show_end snapshots once a show's last day is over
netlify/functions/cardsight-identify.js → Serverless: POST {image_base64, media_type} → CardSight catalog identification (Show Mode; runs beside scan-card.js)
netlify/functions/card-image.js   → Serverless: GET ?id=<CardSight catalog id> → stock card image, CDN-cached 30 days (Show Mode Phase 4)
supabase/migrations/20261030120000_show_mode_images.sql → inventory.catalog_card_id, sellers.share_handle, backfill of existing photos — see "Phase 4"
supabase/migrations/20261027120000_seller_self_join.sql → show_sellers.self_joined/joined_at, shows.seller_self_join, join_show_as_seller()/leave_show_as_seller() — see "Seller Self-Join"
supabase/migrations/20261028120000_show_directory.sql → shows.listed/slug/timezone/website/merged_into, platform_admins, show_requests, set_show_listed()/submit_show_request()/resolve_show_request()/merge_shows() — see "Show Directory"
supabase/migrations/20261031120000_delete_show.sql → delete_show() for the Show Directory (platform owner; refuses shows with recorded sales)
supabase/migrations/20261105120000_show_directory_social_sales.sql → delete_show()/merge_shows() also respect Social Sales: refuse deleting a show with approved social sales or hashtags; merge moves them to the kept show
supabase/migrations/20261023120000_show_mode_sales.sql → sales + card_captures tables, private card-captures bucket, record_sale()/void_sale() — see "Show Mode v2"
tests/show-mode/                  → Playwright + SQL tests for Show Mode (see its README)
sw.js                             → Service worker: offline app shell (network-first app.html, cached scripts/fonts); never caches Supabase or functions — see "Show Mode v2"
manifest.webmanifest              → Installable app manifest ("Add to Home Screen"); icons at assets/app-icon-192.png / -512.png
qrcode.min.js                     → Self-hosted qrcodejs 1.0.0 (all QR codes); cdnjs is only a backup — see "Seller QR blank"
docs/marketplace-plan-v3.md       → CardShow Marketplace strategy + build plan v3 (the spec); progress and deviations are in "CardShow Marketplace" below
supabase/migrations/20261122120000_marketplace_listings.sql → Marketplace Phase 0: listing columns on inventory, listing_reservations, listing_events, publish/delist/reserve/release/mark_sold/expire functions + guard triggers
supabase/migrations/20261123120000_marketplace_sold_on_insert.sql → Follow-up: cards created already sold are marked sold; backfills Sold cards still draft
supabase/migrations/20261129120000_marketplace_listing_photos.sql → inventory.stock_image_id; publish_listings() requires an image (graded: slab photo; raw: photo or picked catalog image; sealed exempt)
supabase/migrations/20261224120000_listing_photo_original.sql → listing photo rule also accepts a photo saved only as the full photo (assistant photo links); fills crop_key for those
js/card-photo.js                  → Edit Card "Photo" section: take/replace a photo, or (raw cards) pick a CardSight catalog image — loaded after js/quick-bar.js; see "Card photos"
netlify/functions/catalog-image-search.js → Serverless: POST {player, year, cardSet, cardNumber, parallel, title, features} → CardSight catalog exact matches (results) + same player/year non-matches (others) for "Use a catalog image"
supabase/migrations/20261124120000_inventory_rls.sql → Inventory security: public read, sellers write only their own cards, GTCR trust fields locked (see "Inventory security")
supabase/migrations/20261125120000_show_inventory_rls.sql → show_inventory security: sellers publish only their own cards to shows they're in; organizers publish/remove in their own shows (see "show_inventory security")
supabase/migrations/20261126120000_show_sellers_rls.sql → show_sellers security: public read, only the show's organizer adds/edits/removes sellers; sellers join/leave through the join/leave functions (see "show_sellers security")
supabase/migrations/20261127120000_sellers_rls.sql → sellers security: own-row writes, handle locked, email unreadable by the app; deploy the app first (see "sellers security")
supabase/migrations/20261128120000_shows_rls.sql → shows security: public read, organizers create, only the show's organizer or the platform owner edits/deletes, listing locked to the platform owner (see "shows security")
netlify/functions/expire-listing-reservations.js → Scheduled (every 5 min): expire_listing_reservations(), then the hold emails that are due (runs before launch too)
netlify/lib/hold-notices.js       → Hold emails through Loops (dealer: new hold / buyer cancelled; buyer: released / expired / sold at the table) — see "Holds"
netlify/functions/hold-notify-now.js → POST {reservation_id} with a session (buyer or dealer of that hold): sends its due emails now
js/marketplace-holds.js           → Dealer side of holds: strip above the inventory, Holds panel (Release / Sold to them), Sell Drawer holder tick — loaded after js/marketplace-dealer.js
supabase/migrations/20261207120000_marketplace_holds.sql → place_hold/cancel_hold/release_hold/complete_hold, my_holds/dealer_holds, hold emails; buyers can no longer call reserve_listings directly
supabase/migrations/20261208120000_marketplace_offers.sql → offers + offer_events, make_offer/respond_offer/buyer_respond_offer/withdraw_offer, my_offers/dealer_offers, expire_offers, offer emails; an accepted offer becomes a hold (reason offer_accepted, agreed_cents) — see "Offers"
js/marketplace-offers.js          → Dealer side of offers: strip above the inventory, Offers panel (Accept / Counter / Decline) — loaded after js/marketplace-holds.js
netlify/lib/offer-notices.js      → Offer emails through Loops, reusing the two hold emails
netlify/functions/offer-notify-now.js → POST {offer_id} with a session (buyer or dealer of that offer): sends its due emails now
supabase/migrations/20261209120000_marketplace_bundle_offers.sql → offers on 2–20 cards from one dealer for one price (offers.listing_ids, make_bundle_offer); accepted → one hold over every card — see "Bundle offers"
supabase/migrations/20261211120000_marketplace_offer_rules.sql → dealer offer rules: dealer_offer_rules, inventory.use_offer_rules, offers.auto_log, set_offer_rules(), _offer_auto() inside make_bundle_offer / _offer_answer — see "Dealer offer rules"
js/offer-rules.js                 → Offer rules dialog, Edit Card "Use my offer rules" line, the Offers panel's automatic-decision lines — loaded after js/marketplace-offers.js
supabase/migrations/20261212120000_marketplace_orders.sql → Buy Now orders: dealer_payment_methods, orders (fee columns 0, fee_status 'not_billed'), order_events, place_order/order_from_hold/confirm_order/mark_order_paid/ship_order/cancel_order, my_orders/dealer_orders, expire_orders — see "Buy Now and orders"
js/marketplace-orders.js          → Dealer side of orders: strip, Orders panel (confirm / not available / mark paid / shipped), How buyers pay you — loaded after js/offer-rules.js
netlify/lib/order-notices.js      → Order emails through Loops, reusing the two hold emails (payment links prefilled with the total)
netlify/functions/order-notify-now.js → POST {order_id} with a session (buyer or dealer of that order): sends its due emails now
supabase/migrations/20261130120000_marketplace_pricing_search.sql → Marketplace Phase 1: card_values / pricing_cards / pricing_api_usage, search_listings(), get_listing(), list_upcoming_shows(), saved_searches, agent_actions, rate limits — see "Phase 1: pricing, search, MCP"
netlify/lib/card-values.js        → Card pricing service: Card Hedge match + all-grade values, daily budget (stop at 90%, alert at 80%)
netlify/functions/refresh-card-values.js → Scheduled (every 5 min): match new listings, refresh due card values (on-demand first); admin POST runs it once
netlify/functions/recalc-pricing-priorities.js → Scheduled (daily 09:17 UTC): high / normal / dormant refresh priority per card
netlify/functions/saved-search-alerts.js → Scheduled (hourly): Loops email when a saved search has new listings
netlify/functions/mcp.js          → Read-only MCP server at /mcp (search_cards, get_listing, list_upcoming_shows, get_show_inventory); off unless MARKETPLACE_MCP_ENABLED=true
netlify/functions/mcp-seller.js   → Seller MCP server at /mcp/seller (dealer tools, OAuth sign-in through Supabase Auth's OAuth server); off unless MCP_SELLER_ENABLED=true — see "Seller MCP server"
netlify/functions/oauth-protected-resource.js / oauth-authorization-server.js → /.well-known/* discovery for /mcp/seller (points MCP clients at Supabase Auth)
netlify/lib/oauth-guard.js        → refuseOAuthClient(): every other function that takes a dealer's sign-in refuses assistant (OAuth) tokens
oauth-consent.html                → /oauth/consent: consent page Supabase's OAuth server sends dealers to; stores what they approved (assistant_grant_consent)
js/connected-assistants.js        → Profile → Connected assistants (Disconnect) + Assistant activity; switch ASSISTANTS_UI_LAUNCHED (off; test with ?assistants=1) — loaded after js/pricing-admin.js
js/ig-listings.js                 → Profile → Instagram listings: verify the dealer's Instagram account with a code, opt in; switch IG_LISTINGS_UI_LAUNCHED (on for every seller since 2026-12-09; ?ig_listings=0 hides it on one browser) — loaded after js/connected-assistants.js; see "Instagram posts to listings"
netlify/lib/listing-import.js     → Instagram listings: verification codes in captions, post intent (listing / sale / other), tag imports (tag collector), kickImportJob()
netlify/lib/listing-reader.js     → Instagram listings Phase 3: Claude card read (with boxes) + caption read (JSON schema), CardSight cross-check, crops (sharp), price / lot / offers / pickup rules
netlify/functions/ig-listing-import-background.js → Instagram listings Phase 3: the import job (claims due imports, reads photos + caption, stores crops + listing_import_items); x-cardshow-ig-import header
netlify/functions/ig-listing-import-sweep.js → Scheduled (every 10 min, needs IG_LISTINGS_ENABLED=true): starts the import job when imports are due, fails assistant imports whose photos never arrived
netlify/functions/ig-import-now.js → POST {import_id} with a seller session: start reading the caller's just-saved import now (js/ig-import.js)
netlify/lib/photo-fetch.js        → Safe fetch of a photo link (https, public hosts, 3.5 MB, redirects checked), shared by the MCP photo job and the import job
js/card-match.js                  → Card identification matching (Claude + CardSight pairing, matched / needs a look), shared by the phone's case scan (global CardMatch, loaded before js/show-mode.js) and the import job (require)
js/ig-import.js                   → Instagram listings Phase 2: upload screen #/s/import/instagram (photos + caption, Show Mode outbox op 'ig_import'), Android shared photos — loaded after js/ig-listings.js
supabase/migrations/20261222120000_ig_listings_add.sql → Instagram listings Phase 4: ig_import_add_items() (duplicates, new cards, RC/Auto → Features, stock codes), _assign_stock_codes_for(), item flagged with its card
netlify/functions/ig-import-add.js → POST {item_ids, overrides, list} with a seller session: add import items to inventory, GTCR check per new slab, then (list: true) put them on sale
js/ig-review.js                   → Instagram listings Phase 5: review inbox #/s/import/review (alias #/s/market/imports), Home row, Marketplace "From Instagram" box, Market badge count — loaded after js/ig-import.js
netlify/lib/ig-auto-list.js       → Instagram listings Phase 5: listItems() (Add & list), autoList() (pilot: list ready cards after the read) + the one summary email
supabase/migrations/20261223120000_ig_listings_review.sql → Instagram listings Phase 5: _publish_listings_as() (publish_listings is a wrapper), ig_review_imports, ig_import_reject_items, ig_import_list_items, auto-list check + summary claim
supabase/migrations/20261225120000_ig_listings_sync.sql → Instagram listings Phase 6: _delist_listings_as() (delist_listings is a wrapper), listing_import_notices, ig_sync_* (deleted post, caption changes, notices, re-list)
netlify/functions/ig-listing-source-check.js → Scheduled (daily 10:37 UTC, needs IG_LISTINGS_ENABLED=true): are dealers' tagged posts still up, did their captions change
js/ig-sync.js                     → Instagram listings Phase 6: post updates on Home (Needs you), the review screen and Edit Card — loaded after js/ig-review.js
js/ig-pilot-admin.js              → Admin "📸 Instagram" tab (platform owner): Instagram listings pilot metrics, cert checks, the automatic-listing gate and switch — loaded after js/pricing-admin.js; see "Phase 7" under "Instagram posts to listings"
supabase/migrations/20261227120000_ig_pilot_metrics.sql → Instagram listings Phase 7: ig_pilot_metrics(), listing_import_items.cert_check, ig_pilot_cert_check(), ig_pilot_set_auto_list() (opens only when the gate is met)
js/storefront.js                  → Dealer storefront: Profile bio + logo, Marketplace page "Your storefront" card (link, Copy, Share, Open, QR) — loaded after js/ig-sync.js; see "Dealer storefront"
supabase/migrations/20261226120000_dealer_storefront.sql → sellers.store_bio / store_logo_path, public store-logos bucket (own-folder writes), get_dealer_storefront() + bio, logo, WhatsApp, upcoming shows
netlify/lib/gtcr-agent.js        → GTCR stolen/lost check through gtcr-trust-check.js agent_check (seller MCP + Instagram import)
supabase/migrations/20261221120000_ig_listings_reader.sql → Instagram listings Phase 3: import job claim / finish / fail with backoff, CardSight monthly budget (ig_import_usage), expired uploads, pickup shows
supabase/migrations/20261220120000_ig_listings_intake.sql → Instagram listings Phase 2: daily limits, ig_import_create_service / ig_listing_account_service (collector), ig_import_upload / ig_my_imports (app), mcp_import_cards_from_photos / mcp_import_submit / mcp_my_imports
supabase/migrations/20261219120000_ig_listings.sql → dealer_social_accounts, dealer_listing_defaults, listing_imports / _images / _items, card_captures entry_point 'instagram', ig_* functions, set_listing_defaults()
docs/ig-listings-phase0.md        → Instagram listings Phase 0 discovery report (answers to the spec's 11 questions)
docs/x-stacks-pilot.md            → X stack sales pilot plan: one THF sale, setup checklist, smoke test + dry run, kill switches, measuring queries, seller questions, open decisions
docs/x-stacks-phase0.md           → X instant listing for stack sales: Phase 0 discovery report (reuse map, X API cost, proposed spec changes; all approved 2026-12-11); section 12 = B/S/T threads amendment (approved 2026-12-14, folded into Phase 4)
supabase/migrations/20261228120000_x_stacks.sql → X stack sales Phase 1: dealer_social_accounts platform 'x' + x_user_id, x_oauth_states, x_api_usage, seller_house_rules + set_house_rules()/my_house_rules()/get_seller_house_rules(), stack_events / _sellers / _listings, listing_imports X sources — see "X stack sales"
netlify/lib/x-oauth.js            → Sign in with X (OAuth 2.0 PKCE): authorize URL, code → token, GET /2/users/me, revoke; no token is stored
netlify/functions/x-connect.js / x-callback.js → POST with a seller session → X sign-in URL; /x/callback (_redirects) links the account and sends the seller to /app.html?x_link=<result>
js/x-stacks.js                    → Profile → "X stack sales": Connect / Disconnect X, Stack sale rules dialog (switch X_LISTINGS_UI_LAUNCHED, on for every seller since 2026-12-18; ?x_listings=0 hides it on one browser) — loaded after js/storefront.js
supabase/migrations/20261229120000_x_stacks_events.sql → X stack sales Phase 2: stack_event_save/join/leave/add_listings, get_stack_event, my_/dealer_/list_stack_events, search_listings event/numbered/auto filters
js/x-stack-events.js              → Admin "🧵 Stack sales" tab (platform owner) and the seller's Stack sales list + join dialog in Profile (same switch as js/x-stacks.js) — loaded after js/x-stacks.js
buyer/src/pages/e/[slug].astro / buyer/src/lib/events.js → Stack sale hub /e/<slug> on the buyer site (proxied by _redirects)
supabase/migrations/20261230120000_x_stacks_handles.sql → sellers' linked X handle + Message on X link: _xs_seller_x(), get_seller_x_accounts(handles), hub sellers carry x
supabase/migrations/20261231120000_x_stacks_take.sql → X stack sales step 2: Take (take_listing, first take wins), stacks / stack_items / stack_notices, send_stack_invoice (stack → order, source 'x_stack'), my_stacks / dealer_stacks, listing_take_state, expire_stacks; Hold and Buy now refused on cards in a live sale — see "Take and Stacks"
js/x-stack-stacks.js              → Seller side of Take: Home "Stacks" card, Stacks dialog (Let it go, shipping, Send invoice, Reply on X) — loaded after js/x-stack-events.js
netlify/lib/stack-notices.js / netlify/functions/stack-notify-now.js → Stack emails through Loops (take / ready to pay / let go / stack empty), reusing the two hold emails
supabase/migrations/20270101120000_x_stacks_collector.sql → X stack sales Phase 3: listing_imports.x_post_id, cursors (stack_event_sellers.x_since_id, x_threads), x_collector_runs, x_import_create_service, x_import_upload ("From X") — see "Phase 3" under "X stack sales"
netlify/lib/x-search.js           → X recent search (app bearer token): hashtag / thread queries ≤512 chars, photo links, post ids
netlify/functions/x-stack-collector.js → Scheduled (every 15 min, needs X_LISTINGS_ENABLED=true + X_BEARER_TOKEN): joined sellers' stack sale posts and their thread replies → listing_imports, within X_DAILY_BUDGET_USD
supabase/migrations/20270102120000_x_stacks_listing.sql → X stack sales Phase 4: B/S/T threads (stack_events.kind 'bst_thread', root_post_id, x_bst_cursors, x_bst_thread_save / x_bst_thread_add, x_set_bst_opt_in), inventory.open_to_trade, X listing rules in ig_import_list_items, per-sale auto-list (stack_event_set_auto_list) — see "Phase 4" under "X stack sales"
netlify/lib/x-post-reader.js      → X stack sales Phase 4: reading an X post's text (prices in order, grid labels, sale / trade / looking for, SOLD/SPF, promos, shipping text), CardSight only for slabs and $50+ posts
supabase/migrations/20270103120000_x_stacks_invoices.sql → X stack sales Phase 5: "I paid" (order_buyer_paid), overdue stack invoices kept for the seller to release, envelope photo (set_order_ship_photo), seller record (get_seller_stack_records), host view (stack_event_host_report), take confirmation emails — see "Phase 5" under "X stack sales"
netlify/functions/order-ship-photo.js → POST {order_id} with a session: a 10-minute signed link to the seller's package photo, for that order's buyer (or seller) only
supabase/migrations/20270104120000_x_stacks_sync.sql → X stack sales Phase 6: deleted-post check list (x_sync_due_service / x_sync_checked_service), sale end (stack_events_end_service: after-sale take-down, one end reminder per open stack), set_after_sale — see "Phase 6" under "X stack sales"
supabase/migrations/20270105120000_x_stacks_claims.sql → "Claimed on X": stack_claim_on_x (seller holds cards for an X handle), claim links /k/<code> (stack_claim_preview / stack_claim_attach), stacks with no buyer yet — see "Claimed on X" under "X stack sales"
buyer/src/pages/k/[code].astro    → Claim link page /k/<code> (proxied by _redirects): the held cards, sign in, add to my account
netlify/functions/x-stack-source-check.js → Scheduled (daily 11:47 UTC, needs X_LISTINGS_ENABLED=true + X_BEARER_TOKEN): are sellers' X posts in live sales still up; deleted → untaken listings come down
netlify/functions/x-stack-admin.js → Platform owner POST {action:'status'|'collect'}: Admin → Stack sales → "Reading posts from X" and Check X now
buyer/src/lib/houseRules.js / buyer/src/components/HouseRules.astro → "House rules" card on /d/<handle> (and the event hub from Phase 2); same lines as xsRulesLines() in js/x-stacks.js
docs/ebay-integration-plan.md     → eBay backlog plan: comps, cross-listing, two-way delisting (not started)
supabase/migrations/20261216120000_mcp_seller_phase3b.sql → Seller MCP Phase 3b: mcp_add_cards (details an assistant read from a chat photo), mcp_photo_links + mcp_photo_upload_link, photo batches 'collecting'
supabase/migrations/20261218120000_mcp_seller_phase4.sql → Seller MCP Phase 4: trades:write scope, mcp_log_trade, mcp_list_captures / mcp_get_capture, snap_resolve_sale + mcp_resolve_sale_capture, mcp_set_capture_type, mcp_show_report — see "Phase 4" under "Seller MCP server"
netlify/functions/photo-link.js / photo-link.html → getcardshow.com/photo/<code>: 30-minute link (code is the key) to attach photos to cards added by add_cards, or upload photos for the scan
supabase/migrations/20261215120000_mcp_seller_phase3.sql → Seller MCP Phase 3: mcp_photo_jobs, mcp_photo_job_start / mcp_add_cards_from_photos, mcp_set_prices (≤200 cards, all or nothing), mcp_my_offers / mcp_respond_offer
netlify/functions/mcp-photo-job-background.js → Reads an add_cards_from_photos batch with scan-card (service key; only answers mcp-seller.js's x-cardshow-photo-job header); https-only, public-host photo fetch
supabase/migrations/20261214120000_mcp_seller_phase2.sql → Seller MCP Phase 2: mcp_confirmations (hashed preview tokens), mcp_write_results (idempotent retries), mcp_update_card / mcp_set_price / mcp_publish_to_show / mcp_unpublish_from_show / mcp_record_sale, 'agent' source on sales + ledger
supabase/migrations/20261213120000_mcp_seller_phase1.sql → mcp_client_grants, assistant_grant_consent/assistant_revoke_client, _mcp_require(), the mcp_* read functions, PostgREST pre-request hook mcp_pre_request(), storage policy, agent_actions log columns
netlify/functions/geocode-shows.js → Scheduled (hourly) + admin POST {show_id}: sets shows.latitude/longitude from US Census data — see "Show geocoding"
netlify/lib/geocode.js / us-places.js / us-places.json → Census Geocoder call (street addresses) + Census Gazetteer city points (32k places, built by scripts/build_us_places.py)
supabase/migrations/20261201120000_show_geocoding.sql → shows.street_address/postal_code/geo_*; coordinates locked to the service role / platform owner, cleared on address change
supabase/migrations/20261202120000_pricing_admin.sql → pricing tables readable by the platform owner only (was every organizer), 'ignored' status, pricing_admin_summary/_unmatched/_resolve — see "Pricing admin"
netlify/functions/pricing-admin.js → Platform owner POST {action: summary|queue|lookup|match|retry|ignore}: the Pricing tab's server (Card Hedge key stays here)
js/seller-shell.js               → Seller Dashboard v2 shell (flag SELLER_NAV_V2_ENABLED, on for everyone since 2026-11-30; ?seller_nav=0 = classic on one browser): left nav / phone tab bar, #/s/ routes — loaded last; see "Seller Dashboard v2"
docs/seller-dashboard-v2-decisions.md → Seller Dashboard v2 decisions that amend the build spec (phone Market tab, rollout, open questions)
js/pricing-admin.js               → Admin "💲 Pricing" tab (platform owner): pricing summary + queue of cards Card Hedge couldn't match — loaded after js/marketplace-dealer.js
buyer/                            → Marketplace buyer site (Astro, server-rendered, its own Netlify site "cardshow-buyer", base dir buyer/); getcardshow.com proxies /search, /shows, /c/*, /d/*, /s/*, /account, /_astro/* to it — see "Buyer site" and buyer/README.md
supabase/migrations/20261203120000_marketplace_buyer_site.sql → inventory.public_photo_path/_capture_id (server-managed), public listing-photos bucket, listing_photos_due()/listing_photo_set(), _listing_json() adds photo_path + dealer WhatsApp/Instagram on the listing page
supabase/migrations/20261204120000_marketplace_photo_ranking.sql → search_listings(): listings with the dealer's own (public) photo rank first; default sort is 'best' for every search
supabase/migrations/20261206120000_marketplace_show_pages.sql → get_show_page() (buyer /s/<key>), pickup show must be a joined show (cleared on leave), shipping_options {flat_cents}, show links → /s/<key>, _listing_json shipping_cents
netlify/lib/us-zips.json          → ZIP → point (33,791 Census ZCTAs, built by scripts/build_us_zips.py); buyer "near a ZIP" search and MCP near:{zip}
supabase/migrations/20261205120000_pricing_review.sql → wrong comps stay off the buyer site: match status 'review', _comp_visible() (1/5–5× the asking price), Pricing tab "Needs a check" / "Matched automatically" / confirm
netlify/lib/listing-photos.js     → Copies listed cards' seller photos to the public listing-photos bucket and deletes them when delisted/sold/flagged/replaced
netlify/functions/sync-listing-photos.js → Scheduled (every 5 min, needs MARKETPLACE_ENABLED=true): runs the photo sync
netlify/functions/listing-photos-now.js  → POST {ids} with a seller session: sync the caller's own cards now (called by the dealer app after List / Take off)
CLAUDE.md                         → This file
```

## Supabase Configuration
- **Project URL:** set in app.html / show.html / seller-browse.html (Supabase project `qtnqawqlmttogwnjieky`)
- **Anon key:** publishable key hardcoded in HTML files — intentionally public per Supabase security model (RLS governs access)
- **Client:** Loaded via CDN in `<head>` of app.html and seller-browse.html

## Database Schema
```sql
sellers       — id (uuid PRIMARY KEY = auth.uid()), handle, display_name, whatsapp,
                instagram, email, created_at
shows         — id (text), name, date, location, status, access_code, published_at, created_at,
                city (text), state (text), venue (text),
                start_date (date), end_date (date), floor_plan_url (text)
                — see "Pending DB Migrations"; seller_self_join, listed, listed_at,
                listed_by, slug (unique), timezone, website, merged_into — see "Show Directory"
show_sellers  — show_id, seller_id (uuid → sellers.id), table_number,
                x_pct (numeric(5,2)), y_pct (numeric(5,2)) — see "Pending DB Migrations",
                self_joined (bool), joined_at — see "Seller Self-Join"
                (junction)
inventory     — id (uuid), seller_id (uuid → sellers.id), card_title, player, year,
                card_set, parallel, grader, grade, cert_number, condition, price,
                status, location, item_type, product_type, created_at, updated_at,
                fingerprint (text, indexed — see "Pending DB Migrations"),
                detected_confidence (jsonb — raw scan-card.js confidence object, audit trail only),
                sold_date (text, ISO 'YYYY-MM-DD' — see "Pending DB Migrations")
show_inventory — show_id, card_id (junction)
admins        — id (uuid PRIMARY KEY REFERENCES auth.users) — admin identity gate
show_floor_transactions — id (uuid), created_at, sold_at (timestamptz),
                sold_price, asking_price, price_delta (generated), payment_method,
                source (text NOT NULL DEFAULT 'platform', CHECK IN
                        ('platform','manual','community_report','social_extract')),
                inventory_id (→ inventory.id nullable), card_title, player, year,
                card_set, card_number, parallel, grader, grade, cert_number,
                condition, item_type, sport,
                card_fingerprint GENERATED (7-field:
                  lower(player)|year|lower(set)|lower(cardNumber)|lower(parallel)|grade|lower(grader)),
                seller_id (→ sellers.id nullable), seller_handle,
                show_id (→ shows.id), show_name, show_date, show_location,
                show_city, show_state, table_number,
                is_test (bool default false), api_eligible (bool default true),
                data_version (int default 1)
                IMMUTABLE — 4 RLS policies: SELECT permissive, INSERT permissive,
                UPDATE restrictive (USING false), DELETE restrictive (USING false)
```

## Supabase Persistence Status — All Complete
- ✅ Inventory — fetch on login, insert (add card), update (edit card + mark sold), upsert (CSV import)
- ✅ Seller profiles — display_name, whatsapp, instagram saved and loaded on login
- ✅ Shows — create, edit, delete (cascades to show_sellers + show_inventory)
- ✅ Show sellers — authorize, remove, table numbers (ascSetTable, setTableNumber, autoAssignTables)
- ✅ Show inventory — publish writes to show_inventory junction table
- ✅ seller-browse.html — fetches live inventory from Supabase on QR scan
- ✅ Phase 2 email auth — Supabase email + password auth
- ✅ Sold tracking columns — sold_price, payment_method, sale_notes, sold_time on inventory table (requires DB migration below)

## Auth Status — Phase 2 Deployed
- **Current:** Supabase email + password auth via `supabase.auth.signUp()` / `signInWithPassword()`
- **Session persistence:** sellers stay signed in across a refresh (session 2026-10-23). `initPage()` calls `_restoreSellerSession()`; admins and entry links (`?code=`, `?signup=`, `?buyer=`, auth-error links) still start from a clean sign-out. See "Show Mode v2".
- **Seller records:** linked to `auth.uid()` in the sellers table
- **RLS:** `inventory`, `show_inventory` and `show_sellers` are tightened (session 2026-11-20, see "Inventory security", "show_inventory security" and "show_sellers security"). `sellers` is tightened too (see "sellers security"). `shows` is tightened too (see "shows security").

## Current RLS Policies (Needs Tightening)
`inventory`, `show_inventory` and `show_sellers` are done (see "Inventory security", "show_inventory security" and
"show_sellers security"). `sellers` is done (see "sellers security"). `shows` is done (see "shows security"). All five core tables are locked down.

## Pending DB Migrations (run in Supabase SQL editor)
Required for sold tracking to persist:
```sql
ALTER TABLE inventory
  ADD COLUMN IF NOT EXISTS sold_price     numeric,
  ADD COLUMN IF NOT EXISTS payment_method text,
  ADD COLUMN IF NOT EXISTS sale_notes     text,
  ADD COLUMN IF NOT EXISTS sold_time      text;
```

Required for sealed product / lot support:
```sql
ALTER TABLE inventory
  ADD COLUMN IF NOT EXISTS item_type    text DEFAULT 'card',
  ADD COLUMN IF NOT EXISTS product_type text;
```

Required for per-admin show isolation:
```sql
ALTER TABLE shows ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users;
UPDATE shows SET created_by = '<your-admin-uuid>' WHERE created_by IS NULL;
CREATE INDEX IF NOT EXISTS shows_created_by_idx ON shows (created_by);
```
After migration, `loadShowsFromDB()` filters `WHERE created_by = _currentAdminUid` so each admin only sees their own shows. `showToDbRow()` stamps `created_by` on every upsert. `window._currentAdminUid` is set on admin login and cleared on sign-out.

Required for Photo Scan & Card Fingerprinting (duplicate detection — see that section below):
```sql
ALTER TABLE inventory
  ADD COLUMN IF NOT EXISTS fingerprint          text,
  ADD COLUMN IF NOT EXISTS detected_confidence  jsonb;
CREATE INDEX IF NOT EXISTS idx_inventory_fingerprint ON inventory (fingerprint);
```
`cert_number` already existed on `inventory` before this migration (see schema above) — only `fingerprint` and `detected_confidence` are new. Until this migration runs, `checkDuplicateFingerprint()`'s `.eq('fingerprint', …)` query 404s/errors on the missing column; the function catches that and returns `null` (no warning shown), so the feature degrades gracefully rather than blocking a sale.

Required for multi-day shows (Start Date / End Date in the show creation modal — see
"Multi-Day Shows & Transaction Dates" below):
```sql
ALTER TABLE shows
  ADD COLUMN IF NOT EXISTS start_date date,
  ADD COLUMN IF NOT EXISTS end_date   date;
```
Until this runs, `upsertShowToDB()` strips `start_date`/`end_date` from the payload and retries
once on the `PGRST204` "missing column" error (same pattern as the fingerprint columns above) —
shows still save, just without the structured date range; the modal's Start/End Date inputs
still work in-memory and still compute the freeform `date` display string either way.

Required for per-transaction sale dates (Date column in the Report tab's transaction log — see
"Multi-Day Shows & Transaction Dates" below):
```sql
ALTER TABLE inventory
  ADD COLUMN IF NOT EXISTS sold_date text;
```
Until this runs, `updateCardInDB()` strips `sold_date` from the payload and retries once on the
same `PGRST204` error — sales still record, the Transaction Log's Date column just shows "—"
for every row (no `card.SoldDate` ever made it to the DB, so nothing to read back on reload).

Required for the sport validation pass (see "Sport Classification" below —
until this runs, the "🏷️ Validate Sport" button still works in-session via the existing
`_isMissingScanColumnError()` retry-without-the-column fallback, it just can't persist a
resolved sport across reload or surface it on `show.html`/`seller-browse.html`):
```sql
ALTER TABLE inventory ADD COLUMN IF NOT EXISTS sport text;
```

Required for the Show Floor Phase 2 visual floor map (see that section below):
```sql
ALTER TABLE show_sellers
  ADD COLUMN IF NOT EXISTS x_pct numeric(5,2),
  ADD COLUMN IF NOT EXISTS y_pct numeric(5,2);
ALTER TABLE shows ADD COLUMN IF NOT EXISTS floor_plan_url text;
```
Also requires `supabase/migrations/20260912120000_floor_plans_storage.sql` — creates the
public `floor-plans` Storage bucket **and** its `storage.objects` RLS policies (public read +
authenticated insert/update). This migration exists precisely because of a real production bug
(see "Floor plan upload failure — missing storage RLS policy" below): a bucket marked "Public"
in the dashboard only makes reads public, it grants no INSERT permission on its own, so a
bucket created by hand via Storage → New Bucket → Public still rejects every upload with an
RLS error. Until this migration (and the `x_pct`/`y_pct`/`floor_plan_url` column migration
above) have both been run, `_floorUploadPlan()`'s upload call fails and the organizer sees a
toast surfacing the real Supabase error message (see below); the Unplaced/Placed seller lists
(which only depend on `show_sellers.table_number`, already migrated in Phase 1) still work
regardless.

Required for the Inventory Template Vendor Feedback fields — Serial Number, Print Run Size,
and Features (see "Inventory Template Vendor Feedback — Grader Coverage, Serial Number /
Print Run Size, Features" below):
```sql
ALTER TABLE inventory
  ADD COLUMN IF NOT EXISTS serial_number   text,
  ADD COLUMN IF NOT EXISTS print_run_size  integer,
  ADD COLUMN IF NOT EXISTS features        text[];
```
Until this runs, `insertCardToDB()`/`updateCardInDB()`/both `upsertCardsToDB()` write paths
strip `serial_number`/`print_run_size`/`features` from the payload and retry once on the same
`PGRST204` "missing column" error as `fingerprint`/`detected_confidence`/`sport`/`sold_date`
above (`_isMissingScanColumnError()`'s regex covers all of them) — cards still save, the three
new fields just don't persist across reload until the migration runs.

Required for the Category / Subcategory Taxonomy (see "Category / Subcategory Taxonomy" below):
```sql
ALTER TABLE inventory
  ADD COLUMN IF NOT EXISTS category    text,  -- 'Sports' | 'TCG' | 'Non-Sport'
  ADD COLUMN IF NOT EXISTS subcategory text;  -- sport/game/franchise name, free text but UI-constrained

ALTER TABLE show_floor_transactions
  ADD COLUMN IF NOT EXISTS category    text,
  ADD COLUMN IF NOT EXISTS subcategory text;
```
Until this runs, `insertCardToDB()`/`updateCardInDB()`/both `upsertCardsToDB()` write paths
strip `category`/`subcategory` from the payload and retry (same `_isMissingScanColumnError()`
pattern, regex updated to cover both column names); `recordShowTransaction()` and
`recordManualSaleTransaction()` do the same narrow strip-and-retry for the
`show_floor_transactions` insert specifically, so the `source` column and every other field
that predates this migration still write even if `category`/`subcategory` don't exist yet.
`sport` is **not** dropped by this migration — it stays in place as a deprecated column no
longer written to going forward (see "Category / Subcategory Taxonomy" below for the one-time
backfill that reads it).

Required for the Getting started checklist and first-use tips to sync across a seller's devices
(see "Seller Onboarding Tour + Help Menu" below):
`supabase/migrations/20260926120000_seller_onboarding_state.sql`, which runs
`ALTER TABLE sellers ADD COLUMN IF NOT EXISTS onboarding_state jsonb;`. Until it runs,
`loadOnboardingState()` gets a column error, logs it, and leaves syncing off. The checklist and
tips then work exactly as before, saved per device in localStorage.

Required for Show Mode v2 sales and saved photos (see "Show Mode v2" below):
`supabase/migrations/20261023120000_show_mode_sales.sql`. Until it runs, Show Mode sales fall back
to the classic writes (`updateCardInDB()` + `recordShowTransaction()`, not atomic, no offline
dedup) and photos stay on the device only.

Required for seller self-join (see "Seller Self-Join" below):
`supabase/migrations/20261027120000_seller_self_join.sql`. Until it runs, Join a show falls back
to a plain `show_sellers` insert (no "joined themselves" tag, no organizer switch, no end-date
check, no Leave show).

Required for the Show Directory (see "Show Directory" below), after the self-join migration:
`supabase/migrations/20261028120000_show_directory.sql`. Then add yourself as platform owner:
`insert into public.platform_admins (id) values ('<your auth.users id>');`. **Every existing show
starts unlisted**, so sellers see no shows to join until you list them. Before it runs, every
show counts as listed and the directory tab doesn't appear.

Required for deleting shows from the Show Directory: `supabase/migrations/20261031120000_delete_show.sql`,
then `supabase/migrations/20261105120000_show_directory_social_sales.sql` (after the Social Sales
migrations), which makes Delete and Merge respect Social Sales data. Until they run, Delete still
works from the client (same checks, direct deletes); Merge needs the directory migration and, until
the second file runs, leaves social sales and hashtags on the duplicate.

Required for automatic show status in the database (see "Automatic Show Status"), after the
self-join migration: `supabase/migrations/20261029120000_show_auto_status.sql`. Until it runs, the
admin dashboard and show.html still show the right status (both work it out from the dates), but
the stored `shows.status` only changes when a show is saved.

Required for Show Mode card images and the share-card handle opt-in (see "Phase 4" under Show
Mode v2), after the Show Mode sales migration: `supabase/migrations/20261030120000_show_mode_images.sql`.
Until it runs, stock images only show for cards added in the current session, and the handle choice
is kept on the device only. Photos taken on other devices still show (they use `primary_capture_id`,
from the sales migration).

Required for the buyer GTCR badge (see "Buyer GTCR badge" under "Trust Check via GTCR"):
`supabase/migrations/20261101120000_gtcr_buyer_badge.sql` adds `inventory.trust_clear_at` and a
trigger that clears it when `cert_number` or `grader` changes. Until it runs, the badge never shows
(the server's update fails with a console warning and the buyer SELECT retries without the column).
Then run `supabase/migrations/20261102120000_gtcr_daily_recheck.sql` (`inventory.trust_recheck_at`)
for the daily recheck. Until it runs, nothing is re-checked and badges lapse after 7 days.
Both were run on the production project on 2026-11-01. They're kept here for fresh projects.

Required to save the post-removal Trust Check result (diagnostic, see "Trust Check via GTCR"):
`supabase/migrations/20261026120000_gtcr_post_removal_check.sql` adds `post_removal_card_status`,
`post_removal_checked_at` and `post_removal_error` to `gtcr_registrations`.

Required for GTCR registration (Phase 4, see "Trust Check via GTCR" below):
`supabase/migrations/20260930120000_gtcr_registration_lifecycle.sql` — adds `owner_email`, GTCR's
registration ids, `seller_linked`, and a `failed` status to `gtcr_registrations`. Run it after the
Trust Check migration below.

Required for Snap & Log (see that section below), after the trades migration:
`supabase/migrations/20261217120000_snap_log.sql`. Until it runs, Snap & Log sales sync as before (photo kinds
saved as the old 'items' / 'payment'), but trades and buys captured with Snap & Log stay on the phone (they can
still be logged from Needs details). Don't re-run the Snap & Sell migration after it.

Required for Snap & Sell (see that section below), after the Show Mode sales migration:
`supabase/migrations/20261115120000_snap_sell.sql`. Until it runs, a Snap & Sell sale still writes its
ledger row (source falls back to `'manual'` if the source check refuses `'snap'`), but nothing else
reaches the server: photos and Needs details stay on the phone, and undo after sync isn't possible.

Required for Trades + Show Home (see that section below), after the Snap & Sell migration:
`supabase/migrations/20261118120000_trades_show_home.sql`. Phase 1 has no app UI yet, so nothing in the
app needs it; the Organizer Analytics ledger read and Snap & Sell's `txn_type` both work without it.
**Run it after `20261115120000_snap_sell.sql` and don't re-run snap_sell afterwards**: snap_sell
defines the ledger trigger `sft_items_from_ledger`, and this migration replaces it.

Required for show-log import (Trades + Show Home Phase 3), after the Show Home migration:
`supabase/migrations/20261120120000_show_log_import.sql`. Until it runs, "Import show log" reads and
reviews the log but says importing is being set up.

Required for trade logging (Trades + Show Home Phase 4), after the show-log import migration (it uses its
helpers): `supabase/migrations/20261121120000_trade_logging.sql`. Until it runs, a trade saved in Show Mode
is taken back off the phone when it tries to sync, with "Trade logging is still being set up".

Required for Show Home (Trades + Show Home Phase 2), after the trades migration:
`supabase/migrations/20261119120000_show_home.sql`. Until it runs, the Shows tab says it's being set up,
and snapshots are written straight to `inventory_snapshots` from the phone's numbers.

Required to lock down `show_inventory` (see "show_inventory security"), after the inventory security migration:
`supabase/migrations/20261125120000_show_inventory_rls.sql` (run in production 2026-11-20). Then
`supabase/migrations/20261126120000_show_sellers_rls.sql` (see "show_sellers security"; run in production 2026-11-20); it refuses to run before the
show_inventory one.

Required for the CardShow Marketplace (see that section below), after the Show Mode sales migration:
`supabase/migrations/20261122120000_marketplace_listings.sql` (run in production 2026-11-20), then
`20261123120000_marketplace_sold_on_insert.sql`. Unsold cards start as `listing_status = 'draft'`, sold cards
are `sold`; sales keep working unchanged. Then `20261129120000_marketplace_listing_photos.sql` (photo requirement,
see "Dealer listing controls"). Until it runs, the app still asks for a photo but the server doesn't enforce it.
Then `20261130120000_marketplace_pricing_search.sql` (Phase 1: pricing, search, MCP data). Nothing in the dealer
app needs it; until it runs Edit Card just shows no online comp. Then `20261201120000_show_geocoding.sql` (after the
shows security migration). Until it runs, the Show Directory saves without the street address and ZIP.
Both ran in production 2026-11-20 (the pricing one after a fix: Supabase refuses `set pg_trgm.*` on a function).
Then `20261202120000_pricing_admin.sql` (access fix + Pricing tab; run in production 2026-11-21, four read policies confirmed). Until it runs the Pricing tab can't load.
Then `20261203120000_marketplace_buyer_site.sql` (public listing photos, dealer contact on listing pages). Until it runs, the buyer
site shows only catalog images and no WhatsApp/Instagram, and the photo sync functions fail with a console error.
Then `20261204120000_marketplace_photo_ranking.sql` (search puts the dealer's own photos first). Until it runs, search order is
unchanged (newest first without a query). Both ran in production 2026-11-22.
Then `20261205120000_pricing_review.sql` (comps checked before buyers see them, see "Pricing admin"). Run it before the app deploy
that sends `p_reason` to `pricing_record_match`; until it runs, the pricing job's 'review' calls fail and those cards are retried.
Then `20261206120000_marketplace_show_pages.sql` (show pages, pickup show, shipping price; see "Show pages, near a ZIP, pickup + shipping").
Until it runs, `/s/<show>` pages 404, listing links still go to `show.html`, and pickup show / shipping save but don't show to buyers.
Then `20261207120000_marketplace_holds.sql` (holds, see "Holds"). Until it runs, the Hold button says it couldn't hold the card and the dealer app shows no holds.
Then `20261208120000_marketplace_offers.sql` (offers, see "Offers"). Until it runs, Make an offer says it couldn't send the offer, the dealer app
shows no offers, and the 5-minute job logs that `expire_offers` is missing and carries on with holds.
Then `20261209120000_marketplace_bundle_offers.sql` (bundle offers, see "Bundle offers"). Until it runs, the bundle page says it couldn't send the
offer; one-card offers keep working. **Don't re-run 20261208 after it** (that puts back the one-card functions, and their inserts fail on
`listing_ids`); if you do, run 20261209 again.
Then `20261211120000_marketplace_offer_rules.sql` (dealer offer rules, see "Dealer offer rules"). It replaces `make_bundle_offer` and
`_offer_answer` again, so **if you ever re-run 20261209, run 20261211 after it**. Until it runs, the rules dialog says it's being set up
and offers behave as before.
Then `20261212120000_marketplace_orders.sql` (Buy Now and orders, see "Buy Now and orders"). Until it runs, Buy now says it couldn't place
the order, the dealer app shows no orders, and the 5-minute job logs that `expire_orders` is missing and carries on.

Required for X stack sales (see "X stack sales"), after the Instagram listings migrations: `supabase/migrations/20261228120000_x_stacks.sql`.
Until it runs, Profile → X stack sales says it's being set up, the X callback can't link accounts, and
storefronts show no House rules card. Its check query returns 6.
Then `supabase/migrations/20261229120000_x_stacks_events.sql` (Phase 2: events, joining, the hub, event search filters; after the
dealer storefront migration too). Until it runs, the Stack sales tab and list say they're being set up and `/e/<slug>` pages 404. Check query returns 9.
Then `supabase/migrations/20261230120000_x_stacks_handles.sql` (sellers' X handles on buyer pages). Until it runs, pages simply show no X links. Check query returns 2.
Then `supabase/migrations/20261231120000_x_stacks_take.sql` (Take, Stacks, invoices; after the orders migration too). Until it runs, card pages show
Buy now / Hold as before (the take-state lookup fails quietly), the Stacks card never appears and the 5-minute job logs that `expire_stacks` is missing. Check query returns 9.
Then `supabase/migrations/20270101120000_x_stacks_collector.sql` (Phase 3: reading posts from X; after the Instagram review migration too, or run it again
after it). Until it runs the collector fails with a run error and "From X" says it's being set up. Check query returns 8.
Then `supabase/migrations/20270102120000_x_stacks_listing.sql` (Phase 4: B/S/T threads, listing cards from X posts). Until it runs the collector's
targets call still works (no threads), X imports list with the Instagram defaults, and the thread controls say they couldn't save. Check query returns 7.
Then `supabase/migrations/20270103120000_x_stacks_invoices.sql` (Phase 5: paying, shipping, seller record, host view). Until it runs, "I paid", the
package photo and the host view fail with a plain message, stack invoices still expire at their pay-by time, and pages show no shipping record. Check query returns 6.
Then `supabase/migrations/20270104120000_x_stacks_sync.sql` (Phase 6: deleted posts, sale end; after the Instagram sync migration too). Until it runs, the daily
X check and the 5-minute job's sale-end step log that their functions are missing, and the "When a sale ends" setting doesn't save. Check query returns 4.
Then `supabase/migrations/20270105120000_x_stacks_claims.sql` (Claimed on X; after Phase 6). Until it runs, Record a claim from X says it's being set up and `/k/<code>` pages say they couldn't load. Check query returns 4.

Required for Instagram listings (see "Instagram posts to listings"), after the marketplace migrations and the Show Mode
sales migration: `supabase/migrations/20261219120000_ig_listings.sql`. Until it runs, Profile → Instagram listings says it's being
set up, the tag collector ignores verification codes (its call fails and the post goes on through the normal pipeline), and the
Marketplace panel keeps its defaults on the device only.
Then `supabase/migrations/20261220120000_ig_listings_intake.sql` (Phase 2: getting posts in). Run it after the seller MCP migrations
too, or run it again after them: without them it skips the MCP part with a NOTICE. Until it runs, the import screen says it's being
set up, and the collector sends dealers' listing posts through the sale pipeline as before (the account lookup fails quietly).
Then `supabase/migrations/20261221120000_ig_listings_reader.sql` (Phase 3: reading posts into cards). Until it runs, imports stay
"Waiting to be read" (the job's claim call fails and logs it); nothing else changes. Its check query returns 6.
Then `supabase/migrations/20261222120000_ig_listings_add.sql` (Phase 4: adding read cards to inventory; after the cost tracking
migration too, for stock codes). Its check query returns 5.
Then `supabase/migrations/20261223120000_ig_listings_review.sql` (Phase 5: review inbox and listing). Until it runs, the review
screen says it's being set up and nothing is counted. Its check query returns 6.
Then `supabase/migrations/20261225120000_ig_listings_sync.sql` (Phase 6: keeping listings in sync with the post). Until it runs,
the daily check fails with a console error and no post updates show. Its check query returns 6.
Then `supabase/migrations/20261227120000_ig_pilot_metrics.sql` (Phase 7: pilot metrics, Admin → 📸 Instagram). Until it runs,
that tab says it's being set up. Its check query returns 5 (4 if run before the Leave out switch was added on 2026-12-09: run it again).

Required for the seller MCP server (see "Seller MCP server"), after the pricing migrations (`20261130120000`, `20261205120000`)
and the RLS lockdown ones: `supabase/migrations/20261213120000_mcp_seller_phase1.sql`. It also points PostgREST's pre-request
hook at `public.mcp_pre_request()` (if another pre-request function is already set it only raises a NOTICE: then call
`mcp_pre_request()` from that function by hand). Until it runs, the consent page says connecting is being set up.

Then `supabase/migrations/20261214120000_mcp_seller_phase2.sql` (seller MCP write tools, see "Phase 2" under "Seller MCP server"),
after the cost tracking and offers migrations. Until it runs, the write tools answer "CardShow is unavailable right now".
Then `supabase/migrations/20261215120000_mcp_seller_phase3.sql` (bulk repricing, cards from photos, offers; see "Phase 3" under
"Seller MCP server"). Its check query returns 5. Until it runs, those four tools answer "CardShow is unavailable right now".
Then `supabase/migrations/20261216120000_mcp_seller_phase3b.sql` (Phase 3b: add_cards and photo links). Check query returns 3.
Then `supabase/migrations/20261218120000_mcp_seller_phase4.sql` (Phase 4: trades, buys, Snap & Log captures; see "Phase 4" under
"Seller MCP server"), after Phase 3b **and** `20261217120000_snap_log.sql`. Check query returns 7. Until it runs, the six new tools
answer "CardShow is unavailable right now" and the consent page's "Log trades and buys" box is refused (`bad_scope`).

Required for The Card Shop Finder events sync (see "Card Shop Finder events"), after the bundle offers migration (and the
Show Directory, geocoding, shows/show_inventory security and show pages migrations it builds on):
`supabase/migrations/20261210120000_csf_events.sql`. Until it runs the sync fails with a console error (nothing else changes),
the Show feed section stays hidden, and the buyer site shows no credit because no show is linked to the feed.

Required for Cost Tracking & Stock Codes (see that section below):
`supabase/migrations/20261114120000_cost_tracking.sql`. Until it runs, cards and sales save exactly as
before; costs stay in memory for the session and no stock codes are given out.

Required for Trust Check via GTCR (see that section below):
`supabase/migrations/20260925120000_gtcr_trust_check.sql`. It adds `inventory.trust_flag` and three
service-key-only tables. Until it runs, the Trust Check still works in memory (flag badge, publish
gate) but nothing persists across reload, and the consent/registration function returns errors.

## Key Data Structures (in-memory runtime cache)
```js
inventory[]          // [{Seller, 'Card Title', Player, Year, 'Set ', Price, Status, item_type, product_type, _dbId, _shows: Set, ...}]
shows{}              // {showId: {id, name, date, startDate, endDate, location, status, accessCode, sellers: Set, tables: {}, publishedAt}}
sellerProfiles       // {handle: {displayName, whatsapp, instagram}}
currentRole          // 'seller' | 'admin' | 'buyer' | null
currentSeller        // handle string or null
buyerShowId          // active show for buyer view
activeShowId         // active show for admin/seller
_demoInventoryLoaded // bool — guards loadDemoInventory() from running more than once per session
_allSellerHandles    // string[] — DB cache of all registered seller handles; refreshed on admin login
_acItemType          // 'card' | 'sealed' | 'lot' — active item type in Add Card modal
```

## Demo / Sample Data — Buyer Only
- `loadDemoInventory()` — loads SAMPLE cards into `inventory[]` and calls `seedSampleShows()`. **Only called from `enterAsBuyer()`**, never on page load.
- `seedSampleShows()` — seeds the three demo shows into `shows{}` using the current inventory array. Only meaningful after `loadDemoInventory()` runs.
- `_demoInventoryLoaded` flag — prevents duplicate loads if buyer navigates back to show picker.
- `loginAsSeller()` and `loginAsAdmin()` both call `inventory.length = 0` and reset `_demoInventoryLoaded = false` to ensure demo cards never bleed into real sessions.

## Brand System
```css
--gold: #f5c842      /* primary accent */
--black: #07080c
--surface: #0d1018
--card: #131828
--border: #1e2640
--text: #e8eaf5
--muted: #5a6585
```
Fonts: Bebas Neue (headlines), DM Sans (body), DM Mono (labels/badges), Barlow Condensed (CTAs), Instrument Serif italic (subheadlines)

## Three User Roles
- **Seller** — email + password login → inventory management → profile (display name, WhatsApp, Instagram) → joins shows themselves ("+ Join a show") or is added by the organizer → QR code for table
- **Admin** — Supabase Auth + admins table gate → Shows dashboard (default) → All Inventory tab → create/manage shows, authorize sellers, assign tables, publish, share
- **Buyer** — guest → show picker → MLP Card Show demo (no code needed) → browse by sport/search → contact seller via WhatsApp or Instagram

## Key Functions Reference

### Supabase Persistence (app.html)
- `fetchSellerInventoryFromDB(handle)` — loads seller cards on login
- `insertCardToDB(card)` → returns UUID stored as `card._dbId`
- `updateCardInDB(card)` — edit card, mark sold
- `upsertCardsToDB(cards)` — CSV import batch
- `upsertShowToDB(show)` — create/edit show
- `deleteShowFromDB(showId)` — delete show (FK cascades to show_sellers + show_inventory)
- `addShowSellerToDB(showId, handle)` — authorize seller
- `removeShowSellerFromDB(showId, handle)` — deauthorize seller
- `updateTableNumberInDB(showId, handle, tableNum)` — table assignment
- `publishShowInventoryToDB(showId)` — write show_inventory rows
- `loadShowsFromDB()` — fetch all shows on admin login
- `refreshSellerHandlesCache()` — fetches all seller handles from DB into `_allSellerHandles`; called on admin login in parallel with loadShowsFromDB
- `cardToDbRow(card)` / `dbRowToCard(row)` — field mapping helpers (includes item_type, product_type)
- `parseShowLocation(str)` — parses "Venue, City, ST" → `{ venue, city, state }`. Used by `saveShow()` and `recordShowTransaction()` fallback
- `recordShowTransaction(card)` — async, fire-and-forget. Called from `sdConfirm()` after `updateCardInDB()`. Only fires when `activeShowId` is set. Uses `detectCardSport()` not `detectSport()`. Non-fatal on any error.

### Auth Functions (app.html)
- `submitAuth()` — async; handles seller sign-in/sign-up and admin sign-in via Supabase Auth
- `toggleAuthMode()` — switches auth overlay between sign-in and sign-up for sellers
- `loginAsSeller(handle)` / `loginAsAdmin()` / `enterAsBuyer()` / `signOut()` (async)

### Core UI Functions (app.html)
- `renderAdminShowsDashboard()` — Shows tab full render
- `switchAdminTab('shows'|'inventory')` — admin tab switcher (admin only; Report tab hidden from admin bar)
- `switchSellerTab('inventory'|'report')` — seller tab switcher; toggles table-wrap vs adminReportPanel
- `switchView(v)` — switches active view panel; safe to call from async code (guards `event?.target`)
- `publishSelectedToShow(showId)` — publish all authorized seller cards
- `buildShowPageUrl(showId)` / `buildShowQrUrl(showId)` — both return the short link `https://getcardshow.com/show.html?id=<showId>` (see "Short show links" below)
- `copyShowPageLink(showId)` — opens share modal with URL
- `saveProfile()` — saves display name, WhatsApp, Instagram to memory + DB
- `saveShow()` / `deleteShow(showId)` — create/delete shows
- `ascSetTable(showId, handle, input)` — inline table assignment in dashboard
- `setTableNumber(showId, handle, value)` — sidebar table assignment
- `autoAssignTables(showId)` — auto-number all sellers 1–N
- `openAddCard()` / `closeAddCard()` / `saveAddCard()` — Add Card modal (supports card / sealed / lot item types)
- `acSetType(type)` — switches Add Card modal between 'card', 'sealed', 'lot' modes; shows/hides relevant fields
- `acToggle()` — shows/hides condition field based on grader selection (card mode only)

## Critical Implementation Notes
1. **show.html links** — new links are `show.html?id=<showId>` and load everything from the DB (see "Short show links"). Old links with the show encoded in the URL hash still open: the hash is decoded with TextDecoder (not escape/unescape), and netlify.toml disables pretty URLs so the hash isn't stripped on redirect.
2. **sellers Set** — always a `Set`, never an array. Defensive check: `if (!(show.sellers instanceof Set)) show.sellers = new Set(show.sellers || [])` before .has()/.add()
3. **_dbId on cards** — cards get their Supabase UUID stored as `card._dbId` after insert. Required for updateCardInDB and publishShowInventoryToDB.
4. **.maybeSingle() not .single()** — always use maybeSingle() for queries that might return 0 rows. .single() returns 406 on empty result.
5. **No build step** — vanilla HTML only. No webpack, no npm, no compilation. Edit HTML files directly.
6. **Domain** — all absolute URLs use getcardshow.com. The old card-show.netlify.app domain is fully deprecated.
7. **RLS** — `show_sellers` writes are organizer-only; sellers join/leave through `join_show_as_seller()` / `leave_show_as_seller()` (see "show_sellers security"). `show_inventory` writes need the card's seller to be in the show (see "show_inventory security"). `inventory` writes are own-row only (`seller_id = auth.uid()`); every client write path was audited first (see "Inventory security"). Any new code that writes `inventory` from the browser must write the signed-in seller's own cards, or go through a SECURITY DEFINER function / the service key. `sellers` writes are own-row only and `email` isn't readable by the app (see "sellers security"); never `select('*')` sellers. `shows` writes are organizer-only and listing is the platform owner's (see "shows security").
8. **Seller handle in DB** — inventory rows store seller_id (UUID), not handle. Always look up seller UUID by handle before querying inventory.
9. **switchView() is async-safe** — guards `event?.target` so it can be called from async functions without throwing. Previously calling it after any `await` would throw a TypeError and halt the calling function silently.
10. **Seller session restore on page load (2026-10-23, user-approved)** — `initPage()` calls `_restoreSellerSession()`, which signs a saved seller back in via `loginAsSeller(handle, { restored: true })` (no welcome toast). Admin sessions, `?code=`/`?signup=`/`?buyer=` links and auth-error links still run `db.auth.signOut()` first, as before. Sign out is still explicit (`signOut()`).
11. **Demo inventory is buyer-only** — `loadDemoInventory()` must only be called from `enterAsBuyer()`. Never call it on page load or from seller/admin login paths.
12. **partnershipLink visibility** — hidden in `loginAsSeller()` and `loginAsAdmin()`, restored in `signOut()`. Seller Profile button occupies the same nav-right area.
13. **Seller signup inserts sellers row immediately** — `signUp()` inserts the sellers row before checking `data.session`. When email confirmation is required, `data.session` is null and the code returns early; inserting first ensures the row exists by the time the user confirms and signs in. Unique violation (code 23505) is silently ignored.
14. **Authorize Sellers queries DB** — the show modal chip list fetches from `db.from('sellers').select('handle')` so all registered sellers appear, not just those with existing inventory. In-memory sellers (demo mode) are merged in.
15. **loginAsSeller loads shows from DB** — `loadShowsFromDB()` is called on seller login so `renderSellerShowsList()` can show authorized shows immediately.
16. **Stat strip is two-state** — 3 chips (Available / Ask Value / Graded) by default; Sold + Revenue chips appear only when `activeShowId` is set. Grid is 2-column so chips never overflow the sidebar.
17. **Supabase Site URL must be set** — Authentication → URL Configuration in Supabase dashboard must point to `https://getcardshow.com` or confirmation email links go to localhost.
18. **Admin sidebar seller dropdown uses DB cache** — `renderAdminShowsList()` reads `_allSellerHandles` (populated by `refreshSellerHandlesCache()` on login) rather than in-memory `inventory[]`. This ensures renamed/updated seller handles appear correctly. Falls back to inventory[] if cache is empty.
19. **QR codes and share links use the short `?id=` URL** — encoding cards in the URL made links too long for QR codes (~2–3KB limit) and for link shorteners. Never put card data back into a link.
20. **item_type on inventory cards** — values are `'card'` (default), `'sealed'`, `'lot'`. `product_type` stores the specific sealed format (e.g. 'Blaster Box'). Both fields are passed through `cardToDbRow`/`dbRowToCard` and require the DB migration above to persist.
21. **Seller-only sidebar visibility** — `#sellerUploadSection` (wraps the Upload Inventory drop zone + "+ Add Card" button) and `#sellerStatsRow` (the `.stats-row` stat chips) are hidden via `style.display='none'` in `loginAsAdmin()` and restored via `style.display=''` in both `loginAsSeller()` and `signOut()`. The admin sidebar shows only `#adminShowsPanel` (Quick Actions) and `#sellerQrPanel` is already correctly toggled via `.visible` class. This was a targeted display-toggle fix — the Shows dashboard, asc-header/asc-stats, and action bars in the main content area were not changed.
22. **Seller tab bar vs admin tab bar** — `#sellerTabBar` (My Inventory / Report) is shown only for sellers; `#adminTabBar` (Shows / All Inventory) is shown only for admins. `adminTabReport` is permanently hidden from the admin tab bar — sellers use `switchSellerTab('report')` for their dedicated Report tab. `loginAsSeller()` shows `#sellerTabBar` and defaults to inventory tab; `loginAsAdmin()` and `signOut()` hide it.
23. **Report show filter populates after DB load** — `populateReportShowSelector()` is called inside the `loadShowsFromDB().then()` callback in `loginAsSeller()` so the dropdown reflects the seller's authorized shows from Supabase, not just in-memory state at login time.
24. **`initSidebarState()` must be called on login** — Defined in app.html; adds `sidebar-open` on desktop (>768px) and removes it on mobile. Called from both `loginAsSeller()` and `loginAsAdmin()`. Sidebar HTML starts without `sidebar-open` class; desktop CSS shows sidebar unconditionally so the class only matters on mobile. **The mobile trigger for this class is `#sidebarToggle`, which lives in the sticky `<nav>` bar (session 2026-09-08), not inside `.seller-layout`** — see "Mobile sidebar toggle moved into nav" below for why.
25. **Admin sidebar hidden on mobile** — `body.role-admin #mainSidebar { display: none !important }` in `≤599px` media query. Quick Actions (Create New Show, Back to Shows) are redundant with main content on mobile. Admin grid uses `grid-template-columns: 1fr` on mobile so main content fills full width.
26. **FAB (`#fabAddCard`) is seller-only, and it is the only mobile FAB** — a "+ Sell / Add" pill that opens the Sell / Add menu (`openQuickActions()`, see "Sell / Add Menu" below). Shown via `style.display=''` in `loginAsSeller()`, hidden in `loginAsAdmin()`, `signOut()` and on the Report tab (`switchSellerTab()`). Only visible at `≤767px` via CSS. The separate `#fabScanToSell` button was removed (session 2026-09-26, vendor feedback: too large, floated over content); Scan to Sell is now reached through the menu.
27. **Comp search includes parallel** — `comp-lookup.js` search query: `[player, year, cardSet, parallel].filter(Boolean).join(' ')`. Cache fingerprint: `player|year|cardSet|cardNumber|parallel|grade|grader`. Both changes ensure autos/variants get correct prices instead of base card prices.
28. **show_floor_transactions is IMMUTABLE.** Four RLS policies: SELECT + INSERT permissive, UPDATE + DELETE restrictive (USING false). Corrections are new rows, never edits. Never add permissive UPDATE or DELETE policies to this table.
29. **recordShowTransaction() must never be awaited from sdConfirm().** Fire-and-forget. Sold confirmation UI must complete instantly.
30. **card_fingerprint on show_floor_transactions is 7-field format** matching `price_cache` exactly — joinable without transformation.
31. **detectCardSport() used in recordShowTransaction()** — not `detectSport()`. `detectSport()` is UI-only. `detectCardSport()` is API routing with full TCG keyword detection.
32. **`.card-edit-overlay` is `position: fixed`, not `absolute`** (fixed session 2026-09-19 — see below). Shared by both the Add Card modal (`#addCardOverlay`) and the Edit Card modal (`#cardEditOverlay`). Every other overlay in this app (`.modal-overlay`, `.drawer-overlay`, `.profile-overlay`, `.mapper-overlay`, etc.) is already `position: fixed`; this was the one outlier.

### Card edit/add modal opened off-screen at scroll depth (session 2026-09-19)
Real seller feedback: scrolling down a long inventory table and tapping a card to edit opened
the modal "at the top of the page" while the seller stayed scrolled down — they had to manually
scroll up to see it.

**Root cause**: `.card-edit-overlay` (shared by `#addCardOverlay` and `#cardEditOverlay`) was
`position: absolute; inset: 0` — positioned relative to its nearest positioned ancestor's
document flow, not the viewport. `inset: 0` pins it to the *top of the page*, not the top of
whatever the seller is currently looking at, so opening it after scrolling down left it rendered
entirely above the visible viewport. Every other overlay in this codebase (`.modal-overlay`,
`.drawer-overlay`, `.profile-overlay`, `.mapper-overlay`, `.qr-modal-overlay`, `.auth-overlay`,
`.ob-overlay`) already used `position: fixed`, which stays pinned to the current viewport
regardless of scroll position — `.card-edit-overlay` was the one outlier still using the older
pattern (its own HTML comments even said "position:absolute inside view-seller," a leftover
from before the rest of the app's overlays were normalized to `fixed`).

**Fix**: changed `.card-edit-overlay` to `position: fixed`, matching every other overlay class
in the app. No JS changes needed — `openCEM()`/`closeCEM()` (Edit Card) and `openAddCard()`/
`closeAddCard()` (Add Card, which shares this same overlay class) only toggle the `.open` class
and never assumed absolute positioning. z-index (200) was already well above `nav`'s sticky
z-index (100) and the mobile FABs' (90), so no stacking-order changes were needed either. Also
removed the two now-inaccurate "(position:absolute inside view-seller)" HTML comments on the
Add Card and Edit Card modal blocks.

### Edit Card modal split into two side-by-side columns on mobile (session 2026-09-19)
Real seller feedback, found immediately after the scroll-depth fix above finally made the modal
visible where a seller was actually looking: on mobile, the modal rendered as two separate
narrow boxes side by side — form fields squeezed into a cramped left column with truncated text
("2024 Bowman A…", "Agust…", "Bown…"), and Save Changes/Cancel/Delete stacked in their own box
on the right.

**Root cause: a stray extra `</div>` in the Asking Price field group** (`#cem_price`'s wrapper,
in `#cardEditOverlay`) closed `.modal-body` one field group early instead of just its own
wrapper `<div>` — every other single-field group in this modal is `<div>` open, label, input,
one `</div>` close; this one had two. Confirmed via a headless-browser DOM dump (not guessable
from reading the source alone — HTML's lenient error recovery hides exactly this class of bug
at both edit time and in the rendered page until you inspect the actual resulting tree): with
`.modal-body` closed early, the Status and Location field groups that should have stayed inside
it, and — more consequentially — `.modal-actions` itself, all ended up as direct children of
`.card-edit-overlay` instead of nested inside `.card-edit-modal`. `.card-edit-overlay` is
`display:flex` with no `flex-direction` override (defaults to `row`), so with `.card-edit-modal`
and `.modal-actions` now siblings at that level, flexbox laid them out side by side as two
independent columns — exactly the screenshot.

**Fix**: removed the one stray `</div>` (`app.html` around the `cem_price` field group). No
other changes needed — once `.modal-actions` is correctly nested back inside `.card-edit-modal`,
the existing (block-level, single-column) layout renders as originally designed: fields at full
modal width, Save Changes/Cancel/Delete stacked underneath. Verified with a headless-browser
DOM/geometry dump (`.modal-actions`' x/width now exactly match `.modal-body`'s, positioned
directly below it) and a rendered screenshot at a 390px mobile viewport.

**Worth a second pass**: this specific copy-paste-artifact bug class (an extra closing tag that
silently reparents everything after it) is easy to introduce anywhere in this file given how
much hand-authored inline-styled HTML it has, and easy to miss by eye since the browser doesn't
error — only a DOM inspection or an unlucky flexbox parent reveals it. No other instance was
found while fixing this one, but none of the other `.card-edit-modal`/`.modal-body` blocks in
this file were exhaustively re-audited beyond this specific modal.

### Follow-up: that same fix left `#view-seller` unclosed, making the buyer view invisible (session 2026-09-24)
Real bug report: clicking "Browse as Buyer →" left the page blank past the nav bar — the buyer
grid never rendered, on every load.

**Root cause: the "second pass" warning above was correct, but the actual defect was the
opposite of what it predicted.** The stray `</div>` removed by the fix immediately above wasn't
just a local nesting bug inside the Edit Card modal — the pre-fix document was globally balanced
(equal total `<div>`/`</div>` count) only *because* that stray close was there. It was
simultaneously doing two things: closing `.modal-body` one field group early (the visible
2-column bug, correctly diagnosed and fixed), and — as a side effect of HTML's stack-based
parsing, nothing to do with the tag's "intended" target — providing the one closing tag that
ultimately let `#view-seller`'s own opening `<div>` find its match, several thousand lines later,
right before the Sell Drawer markup begins. Deleting the stray close fixed the modal's local
nesting but silently dropped the total close count for the rest of the document by one.
`#view-seller` (`display:none` whenever the seller isn't the active role) never closes after
that point — every element declared later in source order (`sellDrawerOverlay`, `posOverlay`,
`toast`, `cardModal`, `buyerShowPicker`, every other shared modal, and `#view-buyer` itself) gets
parsed as a *descendant* of `#view-seller` instead of a top-level sibling. Confirmed with a
headless-browser DOM dump: `#view-seller` had 24 children (should be exactly 1, `.seller-layout`)
and `#view-buyer`/`#buyerGrid` had a fully-populated `innerHTML` but zero rendered size
(`offsetParent === null`) — the buyer grid was being built correctly in memory the whole time,
just nested inside a hidden container. Bisected against `main` (pre-23282e4) to confirm the
document was already relying on that stray close for global balance before the "fix" removed it.

**Fix**: added back exactly one `</div>` — not restoring the original stray one (that would
reintroduce the 2-column bug), but placed right after the Edit Card modal's own three closing
tags (closes `.card-edit-modal`, `.card-edit-overlay`, `.seller-layout` — was previously missing
the fourth, closing `#view-seller` itself). Verified with a headless-browser pass that
`#view-seller` is back to exactly 1 child, `#view-buyer`/`#buyerGrid` render with real
dimensions and populated content, and the Edit Card modal's Save/Cancel/Delete row still lays
out single-column underneath the fields (no regression on the original 23282e4 fix).

**Lesson**: an unbalanced-tag fix that only checks "does the thing I was looking at now render
correctly" isn't enough in a file this size — the total open/close tag count for the *entire
remaining document* needs to stay the same, or a later, unrelated container can silently stop
closing. A `<div>`/`</div>` count check (or a real DOM inspection of a distant, unrelated
container) is worth running after any tag-balance fix here, not just the one screenshot that
prompted it.

### Add to Inventory button unreachable on iPhone (session 2026-10-16)
Seller video (iPhone Safari): at the bottom of the Add Card form, the "Add to Inventory" button
showed only while the seller held a drag past the end of the scroll. It snapped back under
Safari's bottom toolbar on release, and the "+ Sell / Add" FAB covered it. The button couldn't
be tapped. Three causes:
1. `.card-edit-modal` used `max-height: calc(100vh - 120px)`. On iOS Safari `100vh` is the
   viewport height with the toolbars collapsed, so the modal's bottom sat under the toolbar.
2. The FAB (`.fab-add`, z-index 490) stacks above `.card-edit-overlay` (z-index 200) and sat
   right on the button.
3. The action row came at the very end of a long form, so it was only ever reachable by
   scrolling to the bottom.

Fix (CSS only): the modal height now uses `100dvh` (with `100vh` kept as the fallback) plus
`overscroll-behavior: contain`, and the overlay pads for `env(safe-area-inset-bottom)`. The
direct `.modal-actions` child of `.card-edit-modal` is `position: sticky; bottom: 0`, so the
Save button stays visible while the form scrolls. This applies to Add Card, Edit Card and
Comp Results. `body:has(.card-edit-overlay.open) .fab-add { display: none }` hides the FAB
while one of these modals is open (needs iOS 15.4+). Checked in headless Chromium at iPhone 13
size: the button is visible without scrolling, a tap lands on it, and the FAB is hidden while
the modal is open and returns after it closes.

### Keyboard covered the Edit Card field (session 2026-11-20)
Seller report (Android phone, deploy preview): tapping Asking Price in Edit Card opened the keyboard,
the screen jumped, and the field ended up hidden. With the keyboard open, the sticky Save/Cancel/Delete
row (see above) filled most of the little space left. Fix, for all `.card-edit-overlay` modals (Add Card,
Edit Card, Comp Results):
- Viewport meta adds `interactive-widget=resizes-content` (Android Chrome shrinks the page for the keyboard).
- A small script before `</body>` sets `--vv-h` / `--vv-top` from `visualViewport` and the body class
  `kb-open` while a card modal is open and the keyboard is up (visual viewport 150px+ shorter than the
  window, or a text field focused on a touch screen).
- Under `body.kb-open` the overlay is sized to the visible area, and the action row stops being sticky
  (it's at the end of the form). It's sticky again when the keyboard closes.
- On focus inside the modal, the field is scrolled to the middle (300ms and 650ms later, after the keyboard opens).
Checked in headless Chromium (Pixel 7, page shortened to 420px): price field centered, action row static,
`kb-open` cleared on blur. Confirmed on the seller's Android phone (deploy preview, 2026-11-20).

## Sport Classification — imported Sport field override (session 2026-09-14)

Real bug report: several correctly-known baseball cards (Garrett Crochet, Kenny Lofton, Barry
Bonds, Mason Miller) showed no sport badge or a `TCG 🃏` badge in the inventory/buyer grid
instead of `Baseball ⚾`.

### Root cause
`detectSport(r)` (app.html, UI badge only — not `detectCardSport()`, which routes comp-pricing
API calls and was not affected) had a genuine ordering bug: a comment directly above the
player-name lookup arrays read `// ── Player lookup — checked first, highest priority ──`, but
an explicit-`Sport`/`Game`-field check block actually sat *above* that comment in source order —
so it ran first and won, contradicting what the comment claimed. Any card whose imported
`Sport`/`Game` column held a generic or wrong value (e.g. a bulk "Trading Card Game" category
tag applied during a CSV/Shopify import) got force-classified off that value, even when the
player name was an exact, unambiguous match in the hardcoded `BASEBALL` array (Barry Bonds
was already in that list — the field-override bug is the only way he could have shown wrong).
Separately, Kenny Lofton and Mason Miller were never in any hardcoded player array at all — a
plain gap in an inherently unscalable hand-maintained list — and the brand/set fallback below
the player lookup had no "Donruss" keyword at all, so Lofton's 1992 Donruss Rated Rookie card
fell all the way through to `'—'`.

### Fix
1. **Reordered `detectSport()`** so the player-name lookup (highest-confidence signal) runs
   first, the explicit `Sport`/`Game` field check runs second (only reached when no player-name
   match resolved it), and the brand/set fallback runs last — matching what the pre-existing
   comment already claimed. A bad/generic imported Sport value can no longer override a
   confident player-name match.
2. **Added Donruss coverage to the brand/set fallback**, carefully ordered so it can't
   misclassify Donruss's non-baseball product lines: `donruss basketball`/`donruss optic
   basketball` and `donruss football`/`donruss optic football` are checked (alongside the
   existing `prizm basketball`/`optic basketball` and `prizm football`/`optic football` lines,
   also moved earlier for the same reason) *before* the bare `topps|bowman|fleer
   baseball|upper deck baseball|donruss` baseball catch-all — a bare "Donruss" set name with no
   other sport keyword present defaults to baseball (Donruss's original, still-dominant
   product line), matching how bare "Topps"/"Bowman" already default to baseball in this same
   fallback. Verified with a standalone Node harness against all four reported cards plus a
   Donruss Optic Football control case (confirms the reorder didn't break sport-specific
   Donruss lines) — all five resolved correctly.
3. **Not changed**: `detectCardSport()` (comp-pricing API routing) already checks `card.Sport`
   first and returns immediately — that function has no hardcoded player-name list to
   contradict, so the same field-vs-player-confidence conflict doesn't apply there. It also has
   no Donruss keyword, but that's out of scope here since it wasn't implicated in this bug
   report; revisit separately if a comp-pricing sport misroute is ever reported.

### Sport validation pass (shipped 2026-09-14; switched to CardSight 2026-12-01)
**Since 2026-12-01 it uses CardSight, not PriceCharting** (the PriceCharting token was removed).
`sport-validation.js` calls `GET https://api.cardsight.ai/v1/catalog/search?q=<player> <set>&type=card&year=<year>`
(then `q=<player>` alone if that finds nothing; max 2 calls, `CARDSIGHT_API_KEY` and its monthly quota). Each card
result carries `segmentName` ("Baseball", "Football (Soccer)", "Pokemon", …). Candidates must be the same player
(same name rule as `catalog-image-search.js`), not a close-spelling (`matchKind 'fuzzy'`) result; when some also
have the card number or every set word, only those count. Answer only when all of them share one segment that maps
to Baseball / Football / Basketball / Hockey / Soccer / Pokemon (source `cardsight`); same name in two sports with
nothing to tell them apart, or another segment (Magic, wrestling…) → no answer. 401/403/429 or no key →
`{success:false, error:'cardsight_unavailable'}`, and `runSportValidation()` stops the run with a toast instead of
trying every card. Test: `tests/show-mode/sport-validation.test.mjs` (CardSight stubbed). The original PriceCharting
design is kept below for history.

Built the pass scoped above. Ships as a seller-initiated backfill button (the lower-risk,
bounded-cost option flagged as "more likely first cut" in the original scoping) — not an
automatic on-insert check.

- **New Netlify function**: `netlify/functions/sport-validation.js` — POST
  `{ player, year, cardSet, cardNumber, parallel }` → `{ success, sport: 'Baseball'|... |
  null, tier: 'high'|'none', source: 'pricecharting' }`. Searches PriceCharting, scores
  candidates with a duplicated (not shared — see the file's own header for why) variant of
  `comp-lookup.js`'s `scorePCResult()` that omits the sport-match term entirely (scoring on
  sport would be circular here, since sport is exactly what's being resolved), then extracts
  a sport word from the winning product's `console-name` field via a small regex covering the
  same category words `trading-card-lookup.js`'s `SPORT_PREFIX_RE`/`SPORT_SUFFIX_RE` already
  recognize. Only `baseball|football|basketball|hockey|soccer|pokemon` map to a CardShow sport
  label — golf/tennis/boxing/mma/wrestling/racing/generic "sports" are recognized-but-unmapped
  on purpose, since inventing a CardShow sport label that doesn't exist is worse than reporting
  no match. Requires a score ≥ 20 (same "real positive signal" bar `card-correction.js` uses)
  before trusting a match at all — a weak match never gets to write a sport classification that
  buyers will see. No price fetch, no grade-tier selection — only the search+score step, since
  all this needs is the winning product's category string.
- **New DB column** (see "Pending DB Migrations" below): `inventory.sport` — the first-ever
  persisted home for what was previously the CSV-import-only, never-written-back `card.Sport`
  field. `cardToDbRow()`/`dbRowToCard()` now read/write it; `insertCardToDB()`,
  `updateCardInDB()`, and both `upsertCardsToDB()` write paths strip it on the existing
  `_isMissingScanColumnError()` retry (same graceful pre-migration degradation as
  `fingerprint`/`detected_confidence`/`sold_date`).
- **Client wiring** (app.html): **"🏷️ Validate Sport"** button in the seller inventory
  toolbar, next to "💲 Check Comps" — same show/hide wiring across `loginAsSeller()`/
  `loginAsAdmin()`/`signOut()`/`switchSellerTab()`. `getSportValidationCards()` — same
  checked-cards-else-all-non-sold scoping convention as `getCompCheckCards()`/
  `getExportInventoryCards()`, **further filtered to cards where `detectSport()` currently
  returns `'—'`** — this is the trigger condition from the original scoping, so the pass never
  re-checks an already-resolved card. `runSportValidation(cards)` — sequential loop with a
  1200ms gap between calls (same client-side PriceCharting throttle `runCompCheck()` already
  uses), its own namespaced progress bar (`_showSportValidationProgress`/
  `_hideSportValidationProgress`, cancellable via `cancelSportValidation()`) kept separate from
  `showCompCheckProgress`/`hideCompCheckProgress` so the two features' progress bars can't
  clobber each other if a seller somehow ran both in the same session. On a `tier: 'high'`
  result, writes `card.Sport` and calls `updateCardInDB(card)` immediately (no staging step,
  unlike comp pricing's "Apply N price changes" flow — a resolved sport isn't a judgment call
  the seller needs to approve per-card the way a price is).
- **Also fixed while wiring this up — the *actual* buyer-facing bug**: `app.html`'s
  `detectSport()` (fixed earlier this session, see above) turned out not to be what renders
  the sport badges in the reported screenshot at all — `renderBuyerGrid()` (app.html's in-app
  buyer grid) doesn't call `detectSport()` on card tiles. The real renderers are two *further*
  duplicated copies of the same function: `show.html`'s `detectSport()` (public share-link
  page) and `seller-browse.html`'s `detectSport()` (seller storefront QR destination) — both
  duplicated-not-shared per this codebase's established no-build-step convention, and both had
  their own independent version of these bugs:
  - `show.html` had the identical "trust the imported Sport field before the player-name
    lookup" bug (`if (r.Sport) return r.Sport;` as the very first line) — inert *today* only
    because nothing has ever populated a `sport` DB column or mapped it into this file's card
    rows, so the check never actually fired in production yet. Fixed the same way as app.html
    (moved to run last, after every keyword check) so it's already correct once this session's
    `sport` column starts carrying real data. Added `sport` to `fetchInventoryFromDB()`'s
    `inventory` select list and `Sport: c.sport || ''` to its row mapping.
  - `seller-browse.html`'s `detectSport()` had **no player-name entries at all** for Barry
    Bonds, Kenny Lofton, Mason Miller, or Garrett Crochet, and its brand fallback only covered
    `bowman chrome|bowman prospect` (not bare "Bowman") and had no Donruss coverage at all —
    so **all four originally-reported cards fell through to its literal final-fallback return
    value, `'🃏'`** (a bare card-suit glyph, no sport word) — this is almost certainly the exact
    file and exact bug behind the original screenshot, since it already reads inventory via
    `select('*')` (so the new `sport` column needs no select-list change there) and is the
    actual seller-storefront QR-scan destination buyers land on. Added the four names, added
    bare `bowman`/`donruss` to the brand fallback (ordered so Donruss's football/basketball
    lines are checked first — same defensive ordering as app.html/show.html), and added a
    last-priority `if (r.Sport) return r.Sport;` check plus `Sport: r.sport || ''` in its DB
    row mapping so future validated data actually reaches this page.
  - All three files' fixes were verified together with a standalone Node harness: all four
    reported cards resolve correctly in both `show.html` and `seller-browse.html`, plus Donruss
    Optic Football/Basketball control cases confirmed the added bare-brand fallback doesn't
    misclassify Donruss's non-baseball lines, plus a bad-imported-Sport-field-vs.-confident-
    name-match case confirmed the reordering holds in both files.
- **Not changed**: `detectCardSport()` (comp-pricing API routing, app.html) — still out of
  scope, as noted above; `comp-lookup.js`'s own `pcSportCategory()`/`scorePCResult()`
  (untouched, still used for comp-pricing's own sport cross-check); the in-app buyer grid's
  `renderBuyerGrid()` (doesn't render a sport badge at all — not touched, not this bug's
  actual location).

### Follow-up: missing classic-brand keywords (session 2026-09-14, second report)
A deploy-preview screenshot of `seller-browse.html?seller=saw_sports` showed 6 more cards with
no sport badge at all (bare 🃏 glyph) — the PriceCharting validation pass above wasn't the gap;
the brand/set fallback was, for a different set of brands than the first report's: Sammy Sosa's
1990 Upper Deck, two Nolan Ryan 1993 Fleer cards, Mark McGwire's 1995 Leaf, and Mike Piazza's
1994 Pinnacle. None of those four players were in any hardcoded player list, and — unlike
Bowman/Topps/Donruss, fixed in the first report — **Fleer, bare Upper Deck, Leaf, and Pinnacle
had no brand-fallback coverage at all** in any of the three `detectSport()` copies.

Fixed the same way as the first report, in all three files:
- **`app.html`/`seller-browse.html`**: added `upper deck basketball`/`fleer basketball` and
  `upper deck football`/`fleer football` to the existing sport-specific pre-checks (Upper Deck
  and Fleer both print non-baseball lines, same reasoning as Donruss), then added bare `upper
  deck`/`fleer`/`leaf`/`pinnacle`/`score` to the baseball catch-all.
- **`show.html`**: had a **pre-existing, real latent bug** found while fixing this — its `hcky`
  array already contained a bare `'upper deck'` keyword, which (since `hcky` is checked before
  `wnba`/`tcg`, and nothing in `bsball` covered plain Upper Deck) would have misclassified
  *any* Upper Deck baseball card without a listed player name as Hockey — the wrong direction
  entirely for a brand whose most iconic single card is the 1989 Upper Deck Griffey RC. Removed
  the bare `'upper deck'` entry from `hcky` (its specific terms — `young guns`, `nhl`,
  `parkhurst`, `o-pee-chee` — are diagnostic enough on their own) and added a new fallback line
  (`/upper deck|fleer|leaf|pinnacle|score/` → Baseball) checked *after* `hcky`, so a real Upper
  Deck Young Guns hockey card still resolves correctly first.
- Verified with a Node harness across all three files: all four reported players resolve to
  Baseball, a Connor Bedard Upper Deck Young Guns control case still resolves to Hockey (no
  regression), and a 1989 Upper Deck Griffey control case resolves to Baseball.
- **`score` is a plain English word** added as a bare-brand keyword — low collision risk for
  sports-card titles in practice, but worth knowing if a future false positive traces back here.

### Follow-up: duplicate "Baseball" chip after running Validate Sport (session 2026-09-14, third report)
Real report: after running "🏷️ Validate Sport," the `seller-browse.html` storefront's sport
breakdown chip row showed **two separate "Baseball" chips** — `Baseball ⚾ 36` and a second,
unbranded `Baseball 3`. Root cause: `seller-browse.html`'s sport breakdown
(`sportCounts`/`sportsSorted`, near "Sport breakdown" in `renderPage()`) groups cards by the
exact string `detectSport(r)` returns. Every keyword/player-name branch in that file's
`detectSport()` returns a branded label with the emoji baked in (`'Baseball ⚾'`), but the new
`if (r.Sport) return r.Sport;` fallback (added for the PriceCharting validation pass, see
above) returned the DB value **raw** — and `sport-validation.js`'s `SPORT_LABEL` map writes
plain, unbranded values (`'Baseball'`, `'Football'`, …, no emoji) by design (a Netlify function
has no reason to bake this app's emoji convention into its response). Two different strings for
the same sport → two chips, one per source. Only affects cards that reach that last-priority
fallback, i.e. ones no keyword/player match resolved — exactly the cards the validation pass
exists for, so this reliably fires for every validated card.

**Fixed by normalizing `r.Sport` to this file's branded format before returning it**, via a
small lowercase lookup (`basketball`/`football`/`baseball`/`hockey`/`soccer`/`pokemon` →
their emoji-suffixed labels, `pokemon` folding into `'TCG 🃏'` to match this function's own TCG
convention) — falls back to the raw value unchanged if it's something unrecognized, so an
unexpected future value still displays rather than disappearing. Verified with a Node harness:
a card resolved only via the DB `Sport` field and a card resolved via keyword match now return
byte-identical strings for the same sport.

**`app.html` and `show.html` were checked and are not affected** — `app.html`'s explicit
`Sport`/`Game`-field check re-derives a branded label via its own regex match rather than ever
returning the raw field value, so it was never subject to this bug. `show.html`'s `detectSport()`
returns bare, unbranded labels (`'Baseball'`, not `'Baseball ⚾'`) from **every** branch — icons
are applied separately via its own `SPORT_ICONS` lookup elsewhere — so its DB-sourced fallback
already matches its own keyword-branch format with no normalization needed.

## Cert Scanner — Photo-First Architecture (Shipped)

**Barcode/cert-number scanning removed (session 2026-09-06).** The original Sprint 1 design
opened the scanner into a barcode-detection phase (BarcodeDetector API on Chrome/Android,
ZXing-js fallback on iOS Safari/Firefox) that ran in the background while the photo-capture UI
was already showing, hoping to catch a graded slab's barcode before the seller tapped "Take
Photo." With no PSA or CGC API license provisioned, that path could never succeed for any
grader — PSA and SGC barcodes both route through `psa-lookup.js`'s PSA branch (needs
`PSA_API_TOKEN`), and only CGC has its own independent token (`CGC_API_TOKEN`) — so it was pure
camera/CPU overhead producing a silent 403 in the console on every detected barcode, never
surfaced to the seller. Removed entirely rather than flagged off (unlike
`BULK_SCAN_PSA_VERIFY_ENABLED` elsewhere in this file) since there was no working state to
preserve without a license. Removed: `startNativeScan()`, `startZXingScan()`,
`handleBarcodeDetected()`, `parseCertBarcode()`, `lookupCert()`, `fillFormFromScan()`,
`loadScript()` (only used to lazy-load the ZXing UMD bundle), `_enterBarcodeScanMode()`, the
`#scanAimGuide`/`#scanLine`/`#scanRetryBtn` HTML elements, and the `scanAnim` CSS keyframe.
`_enterPhotoMode()` was renamed to `_resetScannerUI()` since "photo mode" is no longer one of
two modes — it's the only mode. The manual "OR ENTER CERT NUMBER MANUALLY" grader dropdown +
Cert # input (`lookupManualCert()`) had already been removed the same session for the same
underlying reason (see "Manual cert # entry removed" below). **`psa-lookup.js` itself is
untouched** — still actively used by the Bulk Scan review grid's PSA/CGC/SGC verify buttons
(`bsVerifyGrader()`), which is a separate feature from this single-card cert scanner.

### Scan Cascade (current, photo-only)
```
openCertScanner()
  └─ _resetScannerUI() — resets title/status/photo button, always photo mode (no other mode exists)
  └─ startScannerCamera() — plain getUserMedia, no barcode branching

Seller taps "📷 Take Photo"
  └─ capture video frame → canvas → JPEG 85% → max 1024px → base64
       └─ _callVisionScan(base64, mediaType)
            └─ POST /.netlify/functions/vision-scan { image, mediaType }
                 ├─ success → fillFormFromVision(card, result)
                 │    ├─ cardTitle NOT in fieldMap — always synthesized via buildCardTitle()
                 │    ├─ confidence color coding (green/amber/red left border)
                 │    ├─ _showVisionConfirmBanner() — "📷 Auto-detected · review & confirm"
                 │    └─ analytics toast ("✓ Card identified — N fields auto-filled")
                 ├─ low_confidence → toast + "Try Again" / "Search by name" fallback buttons
                 └─ network error → retry up to 2× then fall through to manual entry
```

### Sprint 2 Vision Function (vision-scan.js)
- **Model:** claude-sonnet-4-6
- **Timeout:** 10 seconds (AbortController)
- **Two-prompt strategy:** sports prompt first; if sport is Pokemon/TCG, re-calls with TCG-specific prompt
- **Prompt A (sports):** extracts player, year, set, cardNumber, parallel, grader, grade, certNumber, sport, itemType, productType + confidence per field
- **Prompt B (TCG/Pokemon):** additionally extracts hp, rarity; finer-grained set/expansion detection
- **Confidence levels:** `high` (text clearly readable) / `medium` (inferred) / `low` (uncertain)
- **All-low guard:** if every confidence value is "low", returns `success: false, error: "low_confidence"` so client falls through to TCDB text search (Sprint 3 stub)
- **BGS slabs:** handled naturally — Claude reads the BGS label and returns `grader: "BGS"` + grade. This is the Sprint 4 BGS solution moved forward.

### Confidence Color Coding (app.html CSS)
| Level  | Visual |
|--------|--------|
| `high`   | Green left border `rgba(22,163,74,0.7)` |
| `medium` | Amber left border `rgba(245,158,11,0.7)` |
| `low`    | Red left border `rgba(239,68,68,0.7)` + red-tinted background |

Border removed automatically after 60 seconds or on `clearVisionData()`.

### buildCardTitle(card) — Sport-aware title generation
Called from `fillFormFromVision` (vision) and several other card-creation paths (POS, Manual Sale, bulk scan). Generates Card Title field from normalised scan fields. **Uses `String(val ?? '').trim()` for all fields** — Claude vision API returns `year` as an integer; calling `.trim()` on a number throws a TypeError that silently aborts title generation.
- **Sports:** `{year} {set} {player} {parallel}` → `"2024 Bowman Chrome Dylan Crews Fuchsia Refractor"`
- **Pokemon:** `{year} Pokemon {set} {name} #{cardNum} {rarity}` → `"2023 Pokemon Scarlet & Violet 151 Charizard ex #006/165 SIR"`
- **MTG:** `{year} Magic The Gathering {set} {name} {foil}` → `"2024 Magic The Gathering Bloomburrow Ral, Crackling Wit Foil"`
- **One Piece / Yu-Gi-Oh:** similar pattern with game prefix
- Game prefix is suppressed when PSA's set name already starts with the game name (avoids "Pokemon Pokemon Scarlet & Violet…")

### Netlify Functions
- **`psa-lookup.js`** — POST `{ cert, grader }` → `{ player, cardSet, year, cardNum, parallel, grade, grader, certNum, sport, rawTitle }`. Routes PSA/SGC to PSA API, CGC to CGC API. Retries 3× on 429. Requires `PSA_API_TOKEN` and `CGC_API_TOKEN` env vars set in Netlify dashboard. No longer called by the single-card cert scanner (barcode scanning removed — see above) — its only remaining caller is the Bulk Scan review grid's `bsVerifyGrader()`.
- **`vision-scan.js`** — POST `{ image, mediaType }` → `{ success, card, isTCG, promptVariant, rawResponse }`. Calls Claude claude-sonnet-4-6 via Anthropic API. Two-prompt strategy (sports then TCG). 10s timeout. Requires `ANTHROPIC_API_KEY` in Netlify dashboard.

### Environment Variables (set in Netlify dashboard)
| Var | Purpose |
|-----|---------|
| `SUPABASE_URL` | Supabase project URL — injected into HTML at build time via sed |
| `SUPABASE_ANON_KEY` | Supabase publishable anon key — injected at build time; marked `SECRETS_SCAN_OMIT_KEYS` |
| `PSA_API_TOKEN` | PSA PublicAPI Bearer token for cert lookups |
| `CGC_API_TOKEN` | CGC API Bearer token for card cert lookups |
| `TCGAPIS_KEY` | Reserved for Sprint 3 TCG price lookups |
| `ANTHROPIC_API_KEY` | Claude API key for vision-scan.js (Sprint 2) |
| `TRADING_CARD_API_KEY` | Trading Card API key for live card DB autocomplete (Sprint 3) — add in Netlify dashboard → Site settings → Environment variables once approved at tradingcardapi.com/early-access |
| `CACHE_INVALIDATE_SECRET` | Random secret protecting `/.netlify/functions/invalidate-search-cache` — set to output of `openssl rand -hex 24`; pass as `x-invalidate-secret` request header |
| `POKEMON_TCG_API_KEY` | pokemontcg.io API key — optional; raises rate limits. Free tier works without it. Register at dev.pokemontcg.io |
| `CARDHEDGE_API_KEY` | Card Hedge key — primary sports card comp source. cardhedge.com |
| `CARDHEDGE_ENABLED` | Set to `false` to disable Card Hedge without removing the key (default: `true`) |
| `GTCR_READ_API_KEY` | GTCR read-only key — `gtcr-trust-check.js` only |
| `GTCR_WRITE_API_KEY` | GTCR partner write key — `gtcr-registry.js` only (issued at partner onboarding) |
| `GTCR_PARTNER_ID` | Attribution string sent on every GTCR call (default `cardshow` — confirm with GTCR) |
| `GTCR_API_BASE` | Optional; default `https://thegtcr.com/functions` |
| `GTCR_REGISTRATION_ENABLED` | Must be exactly `true` to allow consent grant + registration. `true` in production since 2026-10-28; anything else is the kill switch (removals keep running). The separate `GTCR_CONSENT_UI_LAUNCHED` flag is a constant in app.html, not a Netlify variable |
| `PRICECHARTING_ENABLED` | Exactly `true` (plus `PRICECHARTING_TOKEN`) puts PriceCharting back as the last comp fallback in `comp-lookup.js`. Unset since 2026-12-01 (token removed); without the token the guided search's PriceCharting step finds nothing (Validate Sport uses CardSight, and the bulk-scan name check falls back to the Trading Card API, since 2026-12-01) |
| `CARDSIGHT_API_KEY` | CardSight AI key — secondary sports card comp source. Free tier: 750 calls/month. cardsight.ai/for-developers |
| `SOCIAL_PIPELINE_SECRET` | Required for Social Sale Ingestion: the stages send it to each other as `x-social-pipeline-secret` |
| `SOCIAL_PSA_DAILY_LIMIT` | PSA cert lookups per UTC day for social ingestion (default 80; free tier is 100/day) |
| `SOCIAL_AUTO_APPROVE` | `true` lets auto-approve run, but only once the precision gate also passes. Default off |
| `SOCIAL_EVIDENCE_RETENTION_DAYS` | Days evidence images are kept after review finishes (default 30) |
| `SOCIAL_IG_ACCOUNT` | IG business account the hashtag slot planner plans for (default `cardshow.io`) |
| `IG_ACCESS_TOKEN` | Meta System User token for @cardshow.io (never expires). Read only by `netlify/lib/meta-graph.js` |
| `IG_USER_ID` | @cardshow.io Instagram account ID (`17841424832601680`) |
| `FB_PAGE_ID` | CardShow Facebook Page ID (Phase 3 webhooks, not used yet) |
| `META_APP_ID` / `META_APP_SECRET` | Meta app. The pair is the app token for the oEmbed fallback in `social-source-check.js`; the secret will also verify webhook signatures (Phase 3) |
| `META_GRAPH_VERSION` | Graph API version, `v23.0` |
| `IG_LISTINGS_ENABLED` | Exactly `true` lets the tag collector verify dealers' Instagram accounts (Instagram listings; later phases also import their posts). Off by default |
| `X_LISTINGS_ENABLED` | Exactly `true` lets sellers connect X (`x-connect` / `x-callback`); later phases also import stack sale posts. Off by default |
| `X_CLIENT_ID` / `X_CLIENT_SECRET` | The X app's OAuth 2.0 client (Web App, confidential). Read only in `netlify/lib/x-oauth.js` |
| `X_BEARER_TOKEN` | The X app's bearer token (app-only), for recent search. Read only in `netlify/lib/x-search.js`. Without it the collector reads nothing |
| `X_DAILY_BUDGET_USD` | Daily cap on X reads (default 5). The collector stops at it and emails the platform owner once a day (`LOOPS_PRICING_ALERT_ID` / `PRICING_ALERT_EMAIL`) |
| `X_AUTO_LIST_ENABLED` | Exactly `true` (plus `MARKETPLACE_ENABLED=true`, `marketplace_settings.x_auto_list_enabled = true` and the seller's toggle for that sale or thread) lets the import job list cards from X posts with no review. Off by default |
| `X_CALLBACK_URL` | Optional. The exact callback URL registered with X (default `<MARKETPLACE_SITE_URL>/x/callback`); set it on a test deploy, e.g. `https://deploy-preview-<PR>--card-show.netlify.app/x/callback` |
| `IG_AUTO_LIST_ENABLED` | Exactly `true` lets the Instagram import job list cards automatically (pilot; also needs `marketplace_settings.ig_auto_list_enabled = true` and the dealer's toggle). Off by default; see "Phase 5" under "Instagram posts to listings" |
| `MARKETPLACE_ENABLED` | Must be exactly `true` for the marketplace's scheduled jobs to run (`expire-listing-reservations`, `refresh-card-values`, `recalc-pricing-priorities`, `saved-search-alerts`). Off by default |
| `MARKETPLACE_MCP_ENABLED` | Must be exactly `true` for the read-only MCP server at `/mcp` to answer. Off by default |
| `MARKETPLACE_SITE_URL` | Base for links in MCP results and alert emails (default `https://getcardshow.com`); also used by the buyer site |
| `BUYER_SITE_INDEXING` | Buyer site (its own Netlify site) only: exactly `true` lets search engines index it. Unset until launch |
| `CARDHEDGE_DAILY_LIMIT` / `CARDHEDGE_PER_MINUTE` | Card Hedge plan limits for the pricing job (defaults 5000 / 60). The job stops at 90% of the daily limit |
| `MCP_RATE_PER_MINUTE` / `MCP_RATE_PER_DAY` | MCP tool calls allowed per client IP (defaults 60 / 2000) |
| `LOOPS_API_KEY` | Loops API key (pricing alert + saved-search emails) |
| `LOOPS_PRICING_ALERT_ID` / `PRICING_ALERT_EMAIL` | Loops transactional email id and recipient for the 80%-of-daily-limit pricing alert |
| `LOOPS_HOLD_DEALER_ID` / `LOOPS_HOLD_BUYER_ID` | Loops transactional email ids for hold emails ("Hold - Dealer" / "Hold - Buyer" in Loops, created 2026-11-23; copy the ids from Loops). Without them hold emails wait (nothing lost while the hold is still relevant). **Never write an env var's value into a repo file**: Netlify's secrets scan fails the build when it finds one (2026-11-23, these two ids in this file) |
| `CSF_API_KEY` | The Card Shop Finder Partner Events API key. Read only in `netlify/lib/csf-events.js`, sent only in the `X-API-Key` header (never `?key=`), never logged or stored |
| `CSF_SYNC_ENABLED` | Set to `false` to switch the 6-hourly Card Shop Finder sync off (default: on) |
| `MCP_SELLER_ENABLED` | Must be exactly `true` for the seller MCP server at `/mcp/seller` to answer. Off by default |
| `MCP_SELLER_READS_PER_MINUTE` / `MCP_SELLER_READS_PER_DAY` | Seller tool reads allowed per dealer (defaults 120 / 5000) |
| `MCP_SELLER_WRITES_PER_MINUTE` / `MCP_SELLER_WRITES_PER_DAY` | Seller write-tool calls (previews and confirms) allowed per dealer (defaults 60 / 1000) |
| `LOOPS_SAVED_SEARCH_ID` | Loops transactional email id for saved-search alerts (data variables: searchName, count, firstTitle, firstPrice, firstUrl, listText, searchUrl) |

### Credential Injection (no build step workaround)
Supabase URL and anon key are **not** hardcoded in tracked files. `netlify.toml` has a `command` that runs `sed` to replace `SUPABASE_URL_PLACEHOLDER` / `SUPABASE_ANON_KEY_PLACEHOLDER` in all three HTML files at deploy time. `SECRETS_SCAN_OMIT_KEYS = "SUPABASE_URL,SUPABASE_ANON_KEY"` prevents Netlify's secrets scanner from blocking the build on the injected values (they are intentionally public publishable keys).

### Key Scanner Functions (app.html)
- `openCertScanner()` / `closeCertScanner()` — open/close overlay; always opens straight into photo capture (`_resetScannerUI()`)
- `_resetScannerUI()` (formerly `_enterPhotoMode()`, renamed since there's no other mode anymore) — resets title/status text and the Take Photo button to their default state
- `startScannerCamera()` — plain `getUserMedia`, no barcode-detection branching
- `stopScannerCamera()` — stops all MediaStream tracks, clears `video.srcObject`
- `buildCardTitle(card)` — sport-aware title builder; uses `String(val ?? '')` to handle integer `year` from vision API
- `fillFormFromVision(card, result)` — vision result: `cardTitle` excluded from fieldMap; title always synthesized via `buildCardTitle()`; confidence color coding, confirm banner, analytics toast
- `_applyVisionConfidence(el, level)` — applies vision-high/medium/low CSS class; auto-removes after 60s
- `_showVisionConfirmBanner(filledFields)` — injects banner above form with legend and "Clear scan data" link
- `clearVisionData()` — removes banner and clears all vision-filled form fields
- `scanTakePhoto()` — captures canvas frame, dispatches to `_callVisionScan` (no scan limit check)
- `scanVisionRetry()` — resends last captured image on retry
- `scanFallbackToSearch()` — closes scanner, focuses Player input for TCDB text search (Sprint 3 stub)

### Known Constraints
- **Manual cert # entry removed from the cert scanner overlay (session 2026-09-06)** — the "OR ENTER CERT NUMBER MANUALLY" grader dropdown (PSA/CGC/SGC) + Cert # input + "Look up" button, and its handler `lookupManualCert()`, were removed. PSA and SGC both route through `psa-lookup.js`'s PSA branch (`PSA_API_TOKEN`) — only CGC has its own independent token — so both would 403 without a PSA license, not just PSA.
- **Barcode/cert-number scanning removed from the cert scanner overlay (same session)** — see "Cert Scanner — Photo-First Architecture" above for full detail. Between this and the manual-entry removal above, the cert scanner is now vision-only: it needs no grading API of any kind.
- PSA API free tier has very low rate limits (~10 req/hr). Upgrade PSA API account tier if 429s occur frequently at shows. (Still relevant to Bulk Scan's `bsVerifyGrader()`, which still calls `psa-lookup.js`.)
- Vision API adds ~1-3s latency per scan. Showing the loading overlay keeps UX responsive.
- Claude vision is good at reading PSA/CGC/BGS labels and raw card fronts; accuracy drops for small text, glare, or very dark backgrounds.

### Mobile viewfinder too small / cropped (session 2026-09-19)
Real seller feedback: on mobile, the camera preview "stays the same size no matter what" and
"seems to be set for scanning a graded card sticker" — hard to tell what the camera is actually
focused on before tapping Take Photo.

**Root cause, two compounding issues**, both in the `#certScannerOverlay` viewfinder (the
`openCertScanner()` single-card scan — the only custom in-page camera preview in this app;
every other camera-capture flow in this codebase — Bulk Scan, Scan-to-Sell POS, Manual Sale,
The Drop — uses a plain `<input type="file" capture="environment">`, which hands off to the
OS's own native camera app and has no CSS this app controls):
1. **Fixed, small box regardless of viewport.** The viewfinder was inline-styled to
   `width:min(400px,94vw)` (the whole modal card) with a `4/3` aspect-ratio frame inside it —
   no responsive sizing at all, so it never grew on a phone the way the rest of this app's
   mobile-specific UI does (FABs, sidebar, etc. all have real `@media (max-width:767px)` rules
   — this modal never got one).
2. **`object-fit: cover` on `#scannerVideo` crops to fill, hiding real field of view.**
   `scanTakePhoto()`'s own rotation-hint code (`if (video.videoWidth > video.videoHeight *
   1.2)`) confirms the raw camera stream can come back landscape-oriented even when the phone
   is held upright — `cover` inside a portrait-guided box then crops significant parts of that
   stream off-screen just to fill the box, so what the seller sees is a tighter, more "zoomed"
   view than what the camera is actually capturing. **Not a capture-quality bug** —
   `scanTakePhoto()` already draws from `video.videoWidth`/`videoHeight` (the full underlying
   frame) via `drawImage(video, 0, 0, w, h)`, so the photo actually sent to `vision-scan.js` was
   never affected by this crop — it's purely a "the preview doesn't show what's really in
   frame" UX bug, but a real one: a seller can't judge framing from a preview that's hiding part
   of what's captured.

**Fix**: `#scannerVideo`'s `object-fit` switched from `cover` to `contain` — the full camera
frame is now always visible (letterboxed if the stream's aspect doesn't match the box), so the
preview and the actual capture are WYSIWYG. The viewfinder's outer modal and inner frame div
gained `.cert-scanner-modal`/`.cert-scanner-frame` classes (moving `width`/`aspect-ratio` out of
inline style so they're overridable) with a new `@media (max-width:767px)` block: the modal
widens to `96vw` (from a `400px` cap) and the frame's aspect-ratio switches to a taller `3/4`
(from `4/3`) — on a ~390px-wide phone this roughly doubles the preview's visible height. Desktop
sizing is unchanged (the base, non-media-query rule reproduces the original `min(400px,94vw)`/
`4/3` values exactly).

**Not changed**: `startScannerCamera()`'s `getUserMedia` constraints, `scanTakePhoto()`'s
capture/compression logic, `vision-scan.js`, `_callVisionScan()`, the aim-guide overlay (still
percentage-sized at 55%×80%, so it scales up automatically with the now-larger frame) — no
backend or capture-quality changes, this is a viewfinder-visibility fix only.

## Sprint 3 — Live Card Database Autocomplete + Full Cascade Wiring

### Full Three-Stage Cascade (Sprints 2 + 3 — Sprint 1 barcode stage removed, see "Cert Scanner — Photo-First Architecture" above)
```
["SCAN CARD" button tapped on Add Card modal]
        ↓
Open scanner overlay → _resetScannerUI() immediately (data-state="photo")
Camera starts live

Seller taps "📷 Take Photo"
        ↓
Canvas capture → JPEG 85% / max 1024px → data-state="processing"
Progress bar animates → POST /vision-scan (AbortController 10s)
        ↓
Vision result?
  HIGH confidence (3+ fields) → fillFormFromVision() → confirm banner → analytics toast → DONE
  MEDIUM/LOW → pre-fill + highlight low-confidence fields + show "Search by name" CTA
  ALL LOW / failure → _handleVisionFailure() → up to 2 retries → fall through
        ↓
"Search by name" tapped OR 2 vision failures
        ↓
closeCertScanner() → focus #ac_search input → toast: "Type the card name to search"
        ↓
acSearch() → debounced 250ms → POST /trading-card-lookup
  stub: true → silent fallback to local CARD_DB
  stub: false → live Trading Card API results (up to 8)
        ↓
Seller selects result → acSelect() → db-filled green borders → toast → focus price → DONE
```

### Overlay State Machine
`data-state` on `#certScannerOverlay`:
- `photo`    — card aim guide visible, "📷 Take Photo" button active, camera live (default on open)
- `processing` — vision loading overlay shown, AbortController active

Cancel at each state:
- `photo`: X button closes overlay
- `processing`: AbortController.abort() fires, toast "Scan cancelled", overlay closes

### Trading Card Lookup Function (trading-card-lookup.js)
- **Endpoint:** POST `{ query, sport? }` → `{ stub: bool, results: [...], fromCache?: bool, source?: string }`
- **Routing logic (in priority order):**
  1. `TRADING_CARD_API_KEY` set → Trading Card API for all sports + TCG (3M+ cards); cache key `"tradingcardapi:"`
  2. No `TRADING_CARD_API_KEY` → Pokémon TCG API + PriceCharting run in **parallel** via `Promise.all`; results merged (Pokémon first, deduped by id, capped at 8); cache key `"auto:"`
  3. Both parallel APIs return empty → `stub: true` (client falls back to local CARD_DB)
- **Trading Card API mode:** `GET https://api.tradingcardapi.com/v1/cards?filter[name]=...&page[limit]=8` with `Authorization: Bearer` and `Accept: application/vnd.api+json`. 5-second timeout.
- **PriceCharting fallback mode:** `GET sportscardspro.com/api/products?t=TOKEN&q=...` → up to 8 results. Parses the `name` + `console-name` fields into structured `{ player, year, cardSet, parallel }` via `parsePCProduct()`. `cardNumber` and `imageUrl` are null in this mode.
- **`parsePCProduct(product)`** — extracts year via regex, uses `console-name` as set, strips known parallel terms to isolate player name.
- Returns normalized objects: `{ id, player, year, cardSet, cardNumber, sport, parallel, imageUrl, rawTitle? }`
- **Cache:** results written to `card_search_cache` (Supabase) after successful live call; read on next identical query within 7 days. Cache key prefixed by source (`tradingcardapi:` or `auto:`). Requires `SUPABASE_SERVICE_KEY`. Cache write is non-blocking.

### Card Search Cache (card_search_cache table)
- **TTL:** 7 days, keyed by `query_key` = `"tradingcardapi:{normalized_query}"` (lowercased, whitespace-collapsed)
- **Schema:** `query_key text PK, results jsonb, source text, fetched_at timestamptz`
- **Cache hit response:** adds `fromCache: true, source: "tradingcardapi"` to the JSON response
- **Invalidation:** `/.netlify/functions/invalidate-search-cache` — POST `{ query }` with `x-invalidate-secret` header; deletes all rows with `query_key ILIKE %{normalized}%`; protected by `CACHE_INVALIDATE_SECRET` env var
- **Debug:** `window.CARDSHOW_DEBUG = true` shows `⚡ from cache · tradingcardapi` note at bottom of dropdown on cache hits
- **`buildQueryKey(rawQuery, source)`** — normalises to lowercase + collapsed whitespace, prefixes source

### Live Autocomplete (app.html)
- **Trigger:** 3+ characters in `#ac_search`, 250ms debounce
- **Spinner:** right-side inline spinner in search input while fetching
- **Dropdown:** up to 8 results — player name + year + sport header row, set + card # meta row
- **Keyboard nav:** ArrowUp/Down to move focus, Enter to select, Escape to close
- **On select:** fills player, year, set, card #, parallel with green `db-filled` border (8s); focuses price input; toast "Card details filled in — add grade and price"
- **No results:** "No matches found — enter details manually" item
- **Debug note:** `window.CARDSHOW_DEBUG = true` reveals "Using local card database" note under the input (stub mode) or "⚡ from cache" note at dropdown bottom (cache hit)

### Scan History (session-only)
- `_scanHistory[]` — last 5 scanned cards, stored in memory, cleared on `signOut()`
- Rendered as chips below scan usage bar: `#scanHistorySection` / `#scanHistoryList`
- Each chip shows `year player grader grade` truncated to 36 chars
- Clicking a chip calls `_reopenFromHistory(idx)` — opens Add Card and pre-fills all fields from the stored scan data
- Useful when seller has two copies of the same card to add

### New Functions (app.html)
- `acSearch(q)` — upgraded: 3+ char trigger, 250ms debounce, calls live function, falls back to CARD_DB
- `_acDoSearch(q)` — async: POSTs to trading-card-lookup, normalizes results, renders dropdown
- `acKeyNav(e)` — arrow key + enter + escape navigation for dropdown
- `acSelect(idx)` — fills form fields with `db-filled` green borders, focuses price
- `_acProgressStart()` / `_acProgressDone()` — animates slim gold progress bar at modal top
- `_addScanHistory(cardData)` / `_renderScanHistory()` — manage session scan history chips
- `_reopenFromHistory(idx)` — re-opens Add Card pre-filled from a history entry

### Seller Report Tab (app.html)
- **`#sellerTabBar`** — tab bar shown only for sellers (`📋 My Inventory` / `📊 Report`); hidden for admin and on sign-out
- **`switchSellerTab(tab)`** — `'inventory'`: shows `.table-wrap`, hides `#adminReportPanel`; `'report'`: hides `.table-wrap`, shows `#adminReportPanel`, calls `populateReportShowSelector()` + `updateReport()`
- **`#rptShowFilter`** — dropdown scoped to seller's authorized shows (populated by `populateReportShowSelector()`); default "All shows (lifetime)"; updates report on change
- **`populateReportShowSelector()`** — reads `shows{}` filtered to `currentSeller`, sorted by date; idempotent (skips if options unchanged); called from `switchSellerTab('report')` and after `loadShowsFromDB()` in `loginAsSeller()`
- **`updateReport()`** — now reads `rptShowFilter` value and scopes sold cards to that show's `_shows` Set (or all-time when blank); also renders best/worst delta cards and top 5 by revenue
- **Best sale / Most discounted** — two new stat cards in `.report-grid-2col`; show card title + delta vs. ask price for the highest-gain and highest-discount sold card in scope
- **Top 5 by revenue** — `#rptTopCardsSection` / `#rptTopCards`; sorted descending by `SoldPrice`; rendered between payment breakdown and transaction log
- **`exportReportCSV()`** — downloads filtered sold cards as CSV; filename includes show name (or "all-time") and date; columns: Card Title, Player, Year, Set, Grade, Grader, Ask Price, Sold Price, Delta, Payment Method, Sale Time, Notes
- **`adminTabReport`** is permanently hidden from the admin tab bar — admins access All Inventory only; sellers use `sellerTabBar` for their own report

## Comp Pricing — Card Hedge + CardSight AI + PriceCharting + TCG API

### High-confidence-only gating (session 2026-09-03)
All three sports-card sources in the fallback chain now suppress low-confidence matches
entirely (returning `{ stub: true }`/`{ stub: true, noData: true }` so the chain falls
through to the next source) rather than returning a best-guess price. This raised the bar
from "reject only the worst matches" to "only accept matches we're confident are correct" —
a comp shown to a seller/buyer is now either high-confidence or absent, never a shaky guess.
See `CARDSIGHT_HIGH_CONFIDENCE` / `PRICECHARTING_MIN_SCORE` at the top of `comp-lookup.js`
for the full reasoning; summary per source:
- **Card Hedge** — already returned a real calibrated 0-1 confidence float, mapped to A/B/C/D
  (>=0.9/0.7/0.5). Previously only suppressed grade D; now requires grade A (>=0.9) exactly,
  in both the `card-match` and `card-fmv` response paths. A `null`/unrecognized confidence
  value is now also suppressed (previously let through unfiltered) — an unknown confidence
  is treated as not-high-confidence, consistent with the stricter bar.
- **CardSight** — has no calibrated confidence score at all; `scoreCatalogMatch()`'s points
  are purely a *tiebreaker* among already-plausible candidates, never returned to the caller
  before this change. It now returns `{ card, confidence }` where `confidence` reflects HOW
  the match was resolved: `'exact'` (exactly one candidate had a matching card number —
  unambiguous), `'tiebreak'` (multiple candidates shared that number, resolved by
  release-name scoring — ambiguous), or `'fuzzy'` (no usable card number at all, resolved by
  the general points-based scorer — least certain). A `results.length === 1` search result
  (only one candidate existed) is tagged `'single'`. Only `'single'` and `'exact'` pass the
  `CARDSIGHT_HIGH_CONFIDENCE` gate — `'tiebreak'` and `'fuzzy'` are suppressed. The gate is
  checked immediately after card selection, before the parallel-resolution and pricing API
  calls, so a low-confidence match no longer burns CardSight's 750/month quota chasing a
  price it's going to discard anyway. A `cardId` reused from a cached `price_cache` row is
  tagged `'cached'` and trusted — since this gate only ever writes high-confidence matches to
  cache going forward, any cached row from this point on is high-confidence by construction
  (pre-existing cached rows from before this change fall out within the 24h TTL).
- **PriceCharting** — also has no calibrated confidence score; `scorePCResult()`'s points
  only ever picked the best candidate among search results, with no minimum threshold. Its
  realistic scoring ceiling is ~85 (no bracket [+15] + exact card number [+20] + full player
  match [+15] + sport match [+20] + exact year [+15]) — `PRICECHARTING_MIN_SCORE = 75` demands
  near-perfect alignment on player, sport, and year at minimum (any single major mismatch —
  wrong sport -40, wrong player -20, year off by 2+ years -15/-30 — drops well below 75 even
  with everything else matching). Checked immediately after the best-scored candidate is
  picked, before `fetchPCPrices()` spends the price-lookup API call. **Known gap, deliberately
  left as-is:** the existing zero-price-data retry path (search again with just player+year
  when the originally-picked product has no price data) swaps in `retryProducts[0]` without
  re-scoring it — that retry only ever fires after the original pick already cleared this
  gate, and exists to route around a data-completeness gap, not a confidence question, so
  re-scoring it wasn't judged worth the added complexity here.
- **Not changed**: `card-correction.js` (the bulk-scan raw-card player-name OCR correction
  pass) carries its own **duplicated** copy of this scoring logic per its own documented
  reasoning above ("Duplicated, not shared, logic") and was intentionally left untouched —
  this session's ask was specifically about comp *pricing* results, not the correction pass.
  Revisit `card-correction.js` separately if the same high-confidence-only bar should apply
  there too.

### Architecture
- `netlify/functions/comp-lookup.js` — POST `{ cards: [...] }` → `{ results: [...] }`
- Cards processed **sequentially** (for...of, never Promise.all) to respect PriceCharting's 1 req/s limit
- Sport routing:
  - Pokemon → pokemontcg.io (TCGPlayer market prices), fallback to TCG API
  - Other TCG (MTG, Yu-Gi-Oh, etc.) → TCG API
  - Sports cards → **Card Hedge** (primary, if enabled) → **CardSight AI**. PriceCharting is **off for comps since 2026-12-01**
    (token removed): it only runs as the last fallback with `PRICECHARTING_ENABLED=true` and `PRICECHARTING_TOKEN`, and a cached
    `price_cache` row with `source 'pricecharting'` is ignored while it's off.
- Feature flag: `const CARDHEDGE_ENABLED = process.env.CARDHEDGE_ENABLED !== 'false' && !!process.env.CARDHEDGE_API_KEY`

### Card Hedge — Primary Sports Card Comp Source
- `CARDHEDGE_API_KEY` env var (set in Netlify). `CARDHEDGE_ENABLED=false` disables without removing the key.
- Base URL: `https://api.cardhedger.com`. Auth: `X-API-Key: {key}` (NOT Bearer).
- **Three-step flow:**
  - Step 1: `POST /v1/cards/card-match` → `card_id` (4s timeout). Body: `{ query: "year set player parallel grader grade" }` — single free-text string in `query` field (NOT `description`; NOT structured object — 422 if wrong). Response: `{ match: { card_id, confidence: 0-1 float, player, prices: [{grade, price}], reasoning } }`. `card_id` and prices are nested under `match`. If `prices[]` has the correct grade tier, price is extracted immediately and `card-fmv` is skipped entirely. On failure: `POST /v1/cards/90day-prices-by-grade` with `{ query, grade: float, grader }` → returns price directly (early return, 4s timeout).
  - Step 2: `POST /v1/cards/card-fmv` with `{ card_id, query }` → only called when `card-match` succeeded but `prices[]` was empty. `compPrice` from `fmv`/`price`/`fair_market_value` field. 4s timeout.
  - Step 3: `POST /v1/cards/comps` with `{ card_id, query }` → recent sales array (3s timeout, non-fatal). Sales normalised to `{ price, date, source, url, image, isBin }`.
- Confidence is a 0–1 float from the match response, mapped to A/B/C/D (≥0.9→A, ≥0.7→B, ≥0.5→C, <0.5→D). **Only grade A accepted** (as of the "High-confidence-only gating" change above) — B/C/D all fall through to CardSight.
- `extractCardHedgePrice(prices, card)` — selects correct grade tier from `prices[]`: exact label match (`"PSA 10"`), then closest same-grader grade, then Raw fallback.
- `match.reasoning` maps to `priceExplanation` displayed in buyer modal.
- Source label in buyer modal: `"Market value · Card Hedge (A confidence)"` when confidence A/B/C; `"Market value · Card Hedge"` otherwise.
- `priceExplanation` rendered as small muted text below source label in buyer modal when present.
- Returns normalised `{ stub, compPrice, lowPrice, highPrice, recentSales[], source: 'cardhedge', matchedCard, confidence, priceExplanation }`.
- **Do NOT use** `card-search` or `card-details` endpoints — they return only TOP grade prices and are not suitable for comp pricing.

### CardSight AI — Secondary Sports Card Comp Source
- `CARDSIGHT_API_KEY` env var (set in Netlify). Free tier: 750 calls/month — 24h `price_cache` TTL limits redundant calls significantly.
- **Three-step flow** (confirmed by CardSight support):
  - Step 1: Tiered catalog search — up to 4 attempts with progressively broader params. Confirmed params from CardSight support: `number=` (exact match), `releaseName=` (partial CI), `attributeShortName=` (exact case-sensitive: `RC`, `AU`), `year=`, `name=` (partial, player name), `sort=`/`order=`.
    - Attempt 1: `name+year+number` only (take=5) — `number=` is **isolated** from other filters; combining with `releaseName=`/`attributeShortName=` causes CardSight 500s for certain card numbers (e.g. RA-PS, BPA-PS2). Skipped when no card number present.
    - Attempt 2: `name+year+releaseName+attributeShortName` no number (take=10)
    - Attempt 3: `name+year+releaseName` no attribute (take=15)
    - Attempt 4: `name+year` only (take=25) — broadest fallback
  - 500/404 responses use `continue` (try next attempt); 401/429 `break` the loop. Full failing URL + error body logged on any non-ok for CardSight support reproduction.
  - Step 2: Parallel resolution — `GET /v1/catalog/cards/{card_id}` → list of parallels with `id` and `name`. Scores each parallel name against seller's `card.parallel` (word overlap + print run match); selects `parallel_id` when ≥1 word overlap. Non-fatal: timeout/404 skips to aggregate pricing. Only runs when seller has a parallel AND `parallel_id` is not already cached.
  - Step 3: `GET /v1/pricing/{card_id}?parallel_id=&period=&listing_type=both&limit=25` → `{ raw: { records }, graded: [{ company_name, grades: [{ grade_value, records }] }] }`. `period=all` when print run ≤100 (scarce parallels may have zero 90-day sales); `period=90d` otherwise. `parallel_id=` filters to matching parallel variant only.
- Auth: `X-API-Key: {CARDSIGHT_API_KEY}` (not `Authorization: Bearer`)
- All field accesses use optional chaining + fallback chains due to undocumented Swagger (`id ?? uuid ?? card_id`, `grade_value ?? grade ?? label ?? value`, `company_name ?? grader ?? label`, `raw?.records ?? raw?.sales ?? records ?? []`, etc.)
- `listing_type` filter accepts `'sold'`, `'completed'`, `'auction'`, `'fixed'`; records with absent field are also included as fallback.
- Catalog result selection: `scoreCatalogMatch(results, card)` scores all 10 candidates (take=10) and returns the highest-scoring card above a 40-point threshold. Scoring: year match 40 pts (mismatch disqualifies the candidate entirely), set/release name up to 30 pts (10 per matching keyword), solo-player bonus 15 pts (multi-player cards penalised -5 per slash), card number 10 pts exact / 5 pts partial, AUTO attribute 5 pts, player in name 5 pts. `release=` hint also passed to catalog endpoint to help narrow server-side results. `CARDSHOW_DEBUG` logs each candidate's score and the selected card.
- Expanded attribute scoring: ROOKIE (+15/-5), AUTO (+10/-10), REFRACTOR (+10), PATCH/RELIC/JERSEY (+10), league code match (+10, e.g. MLB-* for baseball), wrong league (-15). AUTO/ROOKIE checked against `cardTitle` field in addition to `parallel`. `cardTitle` now passed in both comp fetch calls (buyer `fetchBuyerComp` and seller `runCompCheck`).
- `extractReleaseName(cardSet)` maps set name to CardSight's `releaseName` keyword (40-entry signature table; **order matters** — more specific variants listed first, e.g. "Topps Chrome Update" before "Topps Chrome", "Bowman Chrome Draft" before "Bowman Chrome"). Falls back to first long word. Self-test assertions run in `CARDSHOW_DEBUG` mode to catch mapping regressions.
- `inferManufacturer(cardSet)` maps set name to manufacturer: Topps/Bowman → `'Topps'`; Prizm/Donruss/Select/Mosaic/Contenders/Chronicles/Optic → `'Panini'`; Upper Deck; Fleer. Returns `null` when unknown. Added to attempt 2 and 3 params as `manufacturer=` so Topps Chrome queries never return Panini results even if `releaseName=` is imprecise.
- `deriveAttributeShortNames(card)` maps cardTitle/parallel to RC/AU codes; AU returned first (more pricing-specific).
- `scoreCatalogMatch()` is now a tiebreaker — results already pre-filtered by year/release/attr. Fast path on exact number match; then scores solo card (+20), player in name (+10), partial number (+8). No minimum threshold on the score itself, but (as of the "High-confidence-only gating" change above) it now also returns a `confidence` tier alongside the picked card, and only the unambiguous tiers pass the `CARDSIGHT_HIGH_CONFIDENCE` gate.
- **Exact number tie-break**: when `number=` returns multiple cards sharing the same number across different releases (e.g. Bowman Sterling + Topps Chrome + Triple Threads all sharing "RA-PS"), each is scored by `releaseName` word overlap against the seller's set. The highest-scoring release wins; first result is the safe default.
- **Draft Picks penalty**: `-30` in `scoreCatalogMatch()` when result's `releaseName` contains "draft picks" and seller's `cardSet` doesn't contain "draft". Prevents Prizm Draft Picks from winning over base Prizm on shared card numbers.
- Grade matching: finds exact `grade_value` match first, falls back to within ±0.5; falls back to raw sales for ungraded cards.
- `compPrice` computed as median of up to 5 most recent sale records.
- Returns normalised `{ stub, compPrice, lowPrice, highPrice, recentSales[], source: 'cardsight', matchedCard, parallelId, cardId, isBinOnly }`.
- `recentSales` — array of `{ price, date, source, url, image, parallelName, isBin }` up to 5 individual sale records sorted by parallel match score (see `scoreAndSortRecords`); `[]` for all other sources. `url` links to original eBay/marketplace listing.
- Buyer modal: sale rows with `url` render as tappable `<a>` links with `↗` gold icon; without URL fall back to `<div>`. BIN rows show a "BIN" badge in muted style.
- Source label in buyer modal: "Real sales data · CardSight AI" (completed sales) or "Current asking prices · CardSight AI" (`isBinOnly=true`).
- `scoreAndSortRecords(records)` — returns `{ rows, isBinOnly }`. Separates completed sales (sold/completed/auction) from BIN (fixed) listings. Completed sales used as primary; BIN used as fallback only when no completed sales exist. Parallel normalisation strips Auto/Autograph/RC/Rookie from seller parallel before word matching — CardSight tracks autograph status at card/set level, not parallel level. Refractor is normalised out then re-added to ensure it still matches CardSight parallel names. Seller-parallel variables computed once in the outer closure.
- Fallback: if CardSight returns stub or no `compPrice`, falls through to PriceCharting.

### PriceCharting API — Fallback for Sports Cards
1. **Search:** `GET sportscardspro.com/api/products?t=TOKEN&q=<player year set>` → get `product.id`
2. **Price:** `GET sportscardspro.com/api/product?t=TOKEN&id=<id>` → get grade-tiered price
- Prices returned in **pennies** — always divide by 100
- `buildPCQuery(card)` constructs `"player year set"` as one free-text string (documented format). Card number appended only when purely numeric (`/^\d+$/`) — alphanumeric codes like BPA-PS2, RA-PS, RCPA-PS are not in PriceCharting's index and cause false matches.
- Confirmed grade field names from official API docs: PSA 10 → `manual-only-price`, BGS 10 → `bgs-10-price`, CGC 10 → `condition-17-price`, SGC 10 → `condition-18-price`, Grade 9 → `graded-price`, Grade 8/8.5 → `new-price`, Grade 7 → `cib-price`, Ungraded → `loose-price`
- `scorePCResult(product, card)` scores PriceCharting results before selection — all returned products are scored and sorted; the highest score wins. Scoring: bracket variants like `[Image Variation]` / `[X-Fractor]` penalised -25 unless bracket content matches seller's parallel (+5); base cards (no brackets) get +15; exact card number match +20; different number tiebreaker -5; player name (both first AND last) in pre-# portion of product name +15; wrong player -20 (restricting to pre-# portion prevents "Josh Allen" matching "Allen & Ginter"); sport match via `console-name` field +20; cross-sport mismatch -40 (prevents Baseball Cards winning for Football card queries); year match (from console-name) +15 exact, -5 (±1yr), -15 (2-3yr), -30 (4+yr delta); subset keywords (image variation, rookie cup, award winner, variation, etc.) -15. `pcSportCategory(sport)` maps seller sport to PC console-name keyword.
- `selectPCPrice(p, card)` selects the correct tier; 0 is treated as noData (not $0 card); `loose-price` used as fallback with `gradeFallback: true` on result
- Retry with `player year` only when full query returns 0 products (set name token mismatch is a common miss cause)
- `fetchPCPrices(token, productId)` helper extracts the price fetch step — called for the initial product, and again for a retry product ID when the first match returns all-zero price data (`{}` in logs). Empty price data `{}` triggers a second search with `player+year` only and fetches prices for the new product ID.
- `PRICECHARTING_TOKEN` must be set in Netlify — degrades to `{ stub: true }` without it

### Rate Limiting
- `waitForPCRateLimit()` in comp-lookup.js enforces **1100ms minimum gap** between PriceCharting calls (server-side defence-in-depth; resets on cold start)
- **Primary guard is client-side**: `runCompCheck()` in app.html waits **1200ms between cards** for non-cached results — this is the real throttle since each card requires 2 API calls and Netlify functions are stateless

### TCG API
- `GET api.tcgapi.dev/v1/cards?q=...` with `Authorization: Bearer TCG_API_KEY`
- Returns `{ compPrice, lowPrice, highPrice, source: 'tcgapi', cardName, setName }`
- 6s timeout, graceful stub on any error

### Normalised Result Shape (all sources)
```js
{
  stub:         false,
  compPrice:    number,          // median or market price
  lowPrice:     number | null,
  highPrice:    number | null,
  recentSales:  [{ price, date, source }],  // CardSight only; [] for all others
  source:       'cardsight' | 'pricecharting' | 'pokemontcg' | 'tcgapi',
  matchedCard:  string | null,
  fromCache:    true,            // only on cache hits
}
```

### price_cache Table (Supabase)
- **TTL:** 24 hours, keyed by `card_fingerprint` (`player|year|set|cardNumber|parallel|grade|grader` lowercased)
- Cache hits return `{ fromCache: true }` — no API call, no delay needed
- `source` column distinguishes which API matched — query it to compare CardSight vs PriceCharting match rates
- `parallel_id` and `card_id` columns store CardSight stable catalog IDs; `getCachedIds()` reads these from stale rows (no TTL filter) so catalog search + parallel resolution are skipped on the next live call for the same fingerprint
- Requires `SUPABASE_SERVICE_KEY` (service role) in Netlify env vars
- Table must exist: run `SELECT to_regclass('public.price_cache');` in Supabase SQL editor; if null, run the CREATE TABLE SQL from the comp-check sprint output
- **Pending migration** — run in Supabase SQL editor to add new columns:
  ```sql
  ALTER TABLE price_cache
    ADD COLUMN IF NOT EXISTS parallel_id text,
    ADD COLUMN IF NOT EXISTS card_id text;
  ```

### Sport Detection (`detectCardSport(card)` — app.html)
- Separate from `detectSport()` (UI badges) — this routes API selection only
- Checks `card.Sport` first; falls back to keyword scan of title/set/player
- TCG keywords: pokemon, mtg, magic, yu-gi-oh, lorcana, one piece, dragon ball, digimon, scarlet, violet, base set, evolving skies, prismatic, obsidian, etc.
- Sport keywords (regex word-boundary): NFL/football/gridiron → Football; NBA/basketball/hoops → Basketball; NHL/hockey → Hockey; MLB/baseball → Baseball
- Returns `''` (empty string) for unrecognized cards — comp-lookup.js `inferSportFromPlayer()` handles inference; returning 'Baseball' here caused football cards to get wrong sport and score backwards
- Sport field is blank in seller inventory by default — inference handles it end-to-end

### Sport Inference (`inferSportFromPlayer()` — comp-lookup.js)
- Canonical sport inference function used in both `scorePCResult()` and `lookupComp()` routing
- Checks full names first (most precise: 'josh allen', 'ronald acuna'), then last-name fragments
- Football checked before basketball, basketball before baseball — prevents 'murray'/'jackson' defaulting to baseball
- Football: mahomes, allen, burrow, herbert, hurts, brady, manning, rodgers, prescott, stroud, purdy, young + full names
- Basketball: morant, wembanyama, flagg, tatum, jokic, giannis, embiid, booker, lillard, gilgeous + full names
- Baseball: trout, ohtani, judge, acuna/acuña, tatis, soto, betts, devers, skenes, mantle, mays, jeter, ripken + full names
- Returns null when genuinely unknown — sport penalty/bonus skipped rather than guessed wrong
- `lookupComp()` uses resolvedSport = card.sport || inferSportFromPlayer() for routing decisions (Pokemon vs TCG vs sports)

### runCompCheck(cards) — app.html
- Sequential card-by-card loop with progress bar + cancel button
- Shows time estimate at start: `~Ns` or `~N min` (1.2s/card conservative estimate)
- Progress bar: slim 3px gold bar + `"Checking comps… 14 of 47 cards · Player Name…"` (card name truncated to 32 chars)
- **Cancel:** `window._compCheckCancelled` flag; `cancelCompCheck()` sets it; checked at top of each loop iteration; shows partial summary if any results collected
- Cache hits skip the 1200ms delay (no API call made)

### Comp Check — Selection Scoping
- **`getCompCheckCards()`** — returns checked cards when any checkboxes are checked; falls back to all non-sold inventory when nothing is checked. The "💲 Check Comps" button calls this instead of always using all available cards.
- Checkbox selection now serves three purposes: show inventory inclusion, bulk delete, and comp check scoping.

### "Done" silently discarded staged prices (session 2026-09-08)
Real seller bug report: staged a comp price via "✓ Use $X" (toast: `"Staged $X — hit 'Apply' to
save"`), clicked **"Done,"** got a toast, but the price never changed on the inventory screen.
Root cause: the modal footer has two separate buttons — **"Apply N price changes"**
(`commitCompPrices()`, the only path that ever wrote `card.Price`/called `updateCardInDB()`) and
**"Done"** (`closeCompResults()`, which only removed the `.open` class — no check for staged
changes, no warning, no commit). A seller who staged a price and then clicked "Done" — reading
"Staged" as "saved," which is a reasonable reading — had that change silently thrown away the
moment the modal closed. The ✕ button and clicking outside the modal hit the same
`closeCompResults()` path and had the identical silent-discard bug.

Fixed by making `closeCompResults()` apply any staged changes before closing:
```js
function closeCompResults() {
  if (_pendingCompChanges && _pendingCompChanges.size) {
    commitCompPrices(); // applies staged changes, then closes the modal itself
    return;
  }
  document.getElementById('compResultsOverlay').classList.remove('open');
}
```
No recursion risk — `commitCompPrices()` resets `_pendingCompChanges = new Map()` *before* its
own internal `closeCompResults()` call, so that inner call always sees size 0 and takes the
plain-close branch. This one change fixes all three close paths (Done, ✕, click-outside) at
once, since they all route through `closeCompResults()`. "Done" now matches what a seller
actually means by it — "I picked my price, I'm done" — instead of requiring a second, easy-to-miss
explicit "Apply" click that nothing in the UI strongly signals is mandatory.

### Cancelled Infrastructure (do not build)
- `netlify/functions/sync-pricecharting.mjs` — cancelled; API-only approach used instead
- `pricecharting_prices` Supabase table — not needed; only `price_cache` is used

## Bulk Scan — Supabase Edge Function + Review UI (Phase 1 + 2)

Lets a seller photograph an entire showcase/tray and get every visible card identified in one Claude vision call, instead of scanning cards one at a time via the cert scanner. This is a **separate feature from the Cert Scanner** (which stays as-is) — it lives in a Supabase Edge Function, not a Netlify function, because it needs the seller's Supabase Auth JWT validated server-side before the image is ever touched.

### Endpoint
- **Path:** `supabase/functions/bulk-scan/index.ts` (Deno). Local: `supabase functions serve bulk-scan`. Deployed: `{SUPABASE_URL}/functions/v1/bulk-scan`.
- **Method:** `POST`, `multipart/form-data` with a single `image` field (the photo file).
- **Auth:** `Authorization: Bearer <supabase session.access_token>` — validated via `createClient(...).auth.getUser()` inside the function. Unauthenticated requests are rejected with 401 before the image is read.
- **Request limits:** raw file > 10MB → 413. Base64-encoded payload > ~6.7M chars (~5MB encoded) → 413 with message "Image too large — please use a photo under 4MB or split your showcase into two shots". Only `image/jpeg`, `image/png`, `image/webp` are accepted (415 otherwise).
- **Response (200):** `{ cards: [...], count: N }` — each card has a generated `id` (`crypto.randomUUID()`) plus `player, year, set, cardNumber, parallel, grade, grader, confidence, notes` (all lowercase strings per the vision prompt).
- **Error responses:** 401 unauthenticated, 413 file too large, 415 unsupported media type, 422 vision response wasn't parseable/valid JSON array (includes `rawResponse` for debugging), 502 Anthropic API error, 500 sanitized internal error (no stack traces).
- **CORS:** allows `localhost`/`127.0.0.1` (any port), `getcardshow.com`/`www.getcardshow.com`, and `*.netlify.app` (including deploy-preview subdomains); OPTIONS preflight handled.

### Fields map directly to the 7-field fingerprint schema
`player|year|set|cardNumber|parallel|grade|grader` (lowercase) — matches `price_cache` and `show_floor_transactions` exactly, so bulk-scanned cards can be cross-referenced/cached the same way single-scanned cards are.

### Secrets required (Supabase project secrets, not Netlify env vars)
- `ANTHROPIC_API_KEY` — same key family used by `vision-scan.js`, but must also be set as a **Supabase** secret (`supabase secrets set ANTHROPIC_API_KEY=...`) since this runs as an Edge Function, not a Netlify function.
- `SUPABASE_URL` / `SUPABASE_ANON_KEY` — auto-injected into Edge Functions by the Supabase runtime; do not set manually.

### app.html integration (Phase 1 — scan call)
- **"📸 Bulk Scan Showcase"** button in `#sellerUploadSection`, below the CSV/XLSX drop zone. Triggers hidden `#bulkScanInput` (`accept="image/*" capture="environment"`).
- `handleBulkScanFile(input)` — reads `db.auth.getSession()` for the JWT, POSTs `FormData` to `${SUPABASE_URL}/functions/v1/bulk-scan`, shows `showToast('Scanning your showcase…')` while in flight, aborts via `AbortController` after 30s (dismissible — toasts "Scan timed out" and stops waiting). Errors show the response body's `message`/`error` in a toast. On success, calls `renderBulkScanReview(result.cards)`.

### app.html integration (Phase 2 — review/edit modal + inventory write, shipped)
- **`renderBulkScanReview(cards)`** now opens `#bulkScanReviewOverlay` (reuses the `.mapper-overlay`/`.mapper-modal`/`.mapper-header`/`.mapper-body`/`.mapper-footer` CSS system from the CSV Column Mapper modal — same "many repeatable editable rows" shape). Empty `cards` array → toast "No cards identified — try a clearer photo", no modal opens.
- Each card is rendered by `bulkScanCardBlockHTML(c, idx)` as its own bordered `.bulkscan-card-block` with: an include checkbox (checked by default, `.excluded` class dims the block at 0.45 opacity when unchecked), a confidence badge (reuses `.mapper-confidence.high/.medium/.low`), an editable Title (pre-filled via `buildCardTitle()` — note the key remap needed since the vision response uses `set`/`cardNumber` but `buildCardTitle` expects `cardSet`/`cardNum`), and editable Player/Year/Set/Card#/Parallel/Grader/Grade/Condition/Price fields matching Add Card's field set and `#ac_condition`'s exact 5-option list (Gem Mint/Near Mint/Good/Fair/Poor). Grader select prefills on an exact case-insensitive match against `VALID_GRADERS` (PSA/BGS/CGC/SGC/TAG/HGA/GMA/Arena Club); a non-matching but non-empty vision-read grader pre-selects "Other…" with the original text preserved in a free-text row (see "Inventory Template Vendor Feedback" below), rather than silently dropping to Raw. The vision `notes` field (if present) renders as small muted `.bulkscan-notes` helper text — **display-only, never persisted** (`inventory` table has no `notes` column).
- Fields are edited live in the DOM (no re-render-on-keystroke, unlike the CSV mapper's single-`<select>`-per-row pattern) — `confirmBulkScanReview()` reads final values straight out of `[data-field]` attributes at confirm time, the same way `saveAddCard()` reads `#ac_x` fields. Only two scoped live updates happen during editing: `bsToggleInclude()` (checkbox → `.excluded` class + stats) and `bsToggleGraderRow()` (grader select → shows/hides that card's Condition row, mirroring `acToggle()`).
- **Title is required per included card.** `confirmBulkScanReview()` blocks entirely (inserts nothing) if any checked card has an empty title — flags every offending Title input with `.bulkscan-field-invalid` (red border, self-clears on input), scrolls the first one into view, and toasts a count. Uncheck a card instead of fixing its title to exclude it from the block.
- On a valid confirm: builds one CardShow-shaped `rawCard` per included card using the **same key mapping as `saveAddCard()`'s card branch** (`'Card Title'`, `Player`, `Year`, `'Set '`, `Number`, `'Parallel/Variant'`, `Grader`, `Grade`, `'Cert #'` (from the editable Cert # field, only when a grader is selected — see PSA verify below), `Condition`, `Price`, `Status: 'Available'`, `Location: null`, `Seller`, `item_type: 'card'`), runs each through `validateAndNormalizeCard()`, pushes to `inventory[]`, then **awaits** `bulkScanInsertMany(normalized)` (unlike `saveAddCard()`'s fire-and-forget single insert — Phase 2 deliberately waits so the success/partial-failure toast is accurate for a whole batch) before closing the modal. Confirm button shows "Adding…" while in flight.
- **Grade is sanitized, never trusted raw from vision.** `_numericGrade(g)` (app.html) returns the value only if it's a plain number (`/^\d+(\.\d+)?$/`), else empty string — vision occasionally returns a condition word like `'nm'` instead of a grade. Applied both at render time (`bulkScanCardBlockHTML`) and defensively at confirm time, since an unfiltered non-numeric grade would `parseFloat` to `NaN` and cause `validateAndNormalizeCard()` to silently strip the seller-visible Grader selection too.
- **Player/Set/Parallel render in Title Case** via `_titleCase(s)` (capitalizes after start-of-string/space/hyphen/slash) — the vision response is all-lowercase by design (see prompt). The synthesized Card Title inherits the same casing since it's built from these already-transformed values. Notes helper text gets `_capFirst()` (capitalize first letter only, since it's a full sentence).

### PSA/CGC verify button (manual, plus capped auto-verify for PSA)
- Vision prompt also extracts `certNumber` per card when visible on a graded slab's label (bulk-scan/index.ts `SYSTEM_PROMPT`).
- Each card block has an editable **Cert #** field + **"🔍 Verify with {grader}"** button, shown only when `Grader` is `PSA`, `CGC`, or `SGC` (`data-cert-row`, toggled live by `bsToggleGraderRow()` alongside the existing Condition-row toggle — `psa-lookup.js` doesn't support BGS cert lookups, so that row stays hidden for BGS/Raw).
- `bsVerifyGrader(buttonEl)` calls the **existing** `/.netlify/functions/psa-lookup` endpoint (the same one the single-card cert scanner uses) with `{ cert, grader }` — no new backend code. On success, overwrites Player/Year/Set/Card#/Parallel/Grade and re-synthesizes the Title from the authoritative response, highlighting updated fields with the existing `.db-filled` green-border convention (8s, matches `acSelect()`'s autocomplete-fill pattern). On 429, toasts a rate-limit message rather than silently retrying. Returns `{ success, status? }` so callers (manual click or auto-verify) can tell what happened.
- **`_autoVerifyPsaCards(cards)`** — fired fire-and-forget from `renderBulkScanReview()` right after the modal opens. Filters to cards where `grader === 'PSA'` (case-insensitive) and a `certNumber` is present, caps to the first `BULK_SCAN_AUTO_VERIFY_LIMIT` (5), and calls `bsVerifyGrader()` on each sequentially with a 600ms stagger — re-locating each card's button live via `[data-card-id]` rather than caching references, since the seller can edit/exclude cards while this runs in the background. Stops early and toasts if it hits a 429, leaving any remaining PSA cards (beyond the cap, or after a rate-limit stop) with their manual button untouched.
- **Only PSA auto-verifies; CGC/SGC stay manual-only**, and only within the 5-card cap per scan — a deliberate compromise between "useful without clicking" and "don't exhaust PSA's ~10 req/hr free tier in one busy showcase photo" (see Known Constraints below). Raise or lower `BULK_SCAN_AUTO_VERIFY_LIMIT` if your PSA plan's rate limit differs from the free tier.
- Only helps graded slabs (a cert number requires a slab label to exist). Does not address raw-card misidentification — see the correction pass below for that.
- **`BULK_SCAN_PSA_VERIFY_ENABLED = false`** (2026-08-21) — temporarily disables both the manual "Verify with PSA" button and `_autoVerifyPsaCards()` while the PSA API account approval is pending (403 "Access to this API is limited to approved customers" on every call). `_bsVerifySlotHTML(grader)` — shared by the initial card-block render and `bsToggleGraderRow()`'s live update — renders a plain "PSA verification paused" note instead of the button when `grader === 'PSA'` and the flag is off. CGC/SGC are unaffected (their API access isn't in question) and still get a real button. `bsVerifyGrader()` itself is untouched; flip the flag back to `true` once PSA access is resolved and both the button and auto-verify resume working with no other changes needed.

### Raw-card correction pass (catalog cross-check for player-name OCR errors)
- Targets the gap PSA verify doesn't cover: Claude vision occasionally misreads a player's name off a **raw** card (confirmed real case: "Cam Abrams" read instead of "CJ Abrams") while still reading the card number correctly. `year`+`set`+`cardNumber` usually uniquely identifies the exact card in CardSight's/PriceCharting's catalogs regardless of a misread name, so this cross-checks those three fields and corrects `player` when a confident match is found.
- **`netlify/functions/card-correction.js`** (new file) — `POST { player, year, set, cardNumber, parallel, skipCardSight? }` → `{ success, tier: 'high'|'medium'|'none', correction: { player } | null, source, cardSightRateLimited }`. Tries CardSight first (number-only catalog search — deliberately not the full 4-tier search `comp-lookup.js` uses for pricing, since the exact-number fast path is the entire premise here; a name-based CardSight retry would just search *by* the possibly-wrong name), falls back to PriceCharting per-card if CardSight has no match. `tier: 'high'` = single exact card-number match in CardSight; `'medium'` = tie-broken multiple-release match or a PriceCharting match; `'none'` = no cardNumber to search with, no match, or the "corrected" name is identical to Claude's guess (nothing to correct). Requires `cardNumber` — returns `tier: 'none'` immediately without any API calls otherwise.
- **Duplicated, not shared, logic**: `extractReleaseName`/`inferManufacturer`/`scoreCatalogMatch`-equivalent scoring (CardSight side) and `buildPCQuery`/`scorePCResult` (PriceCharting side) are copied from `comp-lookup.js` — both files' helpers are unexported file-local functions there, so there's no shared module to import from today. Name-extraction from a matched CardSight record's `name` field back to a clean player string (`extractPlayerFromCardSightName`, using `STRIP_RE`) is adapted from `trading-card-lookup.js`'s equivalent, since `comp-lookup.js` never needs to do this (it only ever returns a price, never re-parses a matched record's name). **Keep in sync if the source files' scoring/extraction logic changes** — this is intentional duplication, not a shared module, to avoid touching the larger, live-pricing-critical `comp-lookup.js` for one feature's needs.
- Tight timeouts (CardSight 4s, PriceCharting 3s) to stay under Netlify's function timeout even in the worst case (CardSight miss → PriceCharting fallback in the same invocation).
- **Trading Card API fallback (session 2026-12-01)**, after CardSight and before PriceCharting (`lookupTradingCardApiCorrection()`, needs `TRADING_CARD_API_KEY`; skipped without it or when the card has no year/set). Finds the set with `/v1/sets?name=like:<year>` and `like:<year-1>-<yy>` (season sets), keeps sets whose name has every word of the card's set (minus year and "Panini"), takes the shortest name (the base product), and — when the card has a parallel and the set has catalogued parallels (`/v1/sets?parent_id=`) — requires the parallel to be one of them (the Upper Deck vs Black Diamond case). Then reads the set's checklist (`/v1/sets/<id>/checklist?format=compact&include=checklist`, up to 4 pages of 100) for the card number (dashes ignored, or the part after the last dash). Exactly one name for that number → `tier: 'medium'`, `source: 'tradingcardapi'` (so the app adds the "please verify" note); "(RC)" stripped, multi-player names ("A / B") skipped. A 401/403 is logged and skipped. The whole call has a 9s deadline: each Trading Card API request gets at most 3s and only runs with time left, and PriceCharting only runs with 1.5s left. Test: `tests/show-mode/card-correction.test.mjs` (17 checks, both APIs stubbed).
- **`_runCorrectionPass(cards)`** (app.html) — fired fire-and-forget from `renderBulkScanReview()` alongside `_autoVerifyPsaCards()`. Filters to **raw cards only** (`!grader`) with a non-empty `cardNumber`, capped at `BULK_SCAN_CORRECTION_LIMIT` (10) — unlike PSA auto-verify's rare graded slabs, this applies to most cards in a scan, so it gets a **visible progress bar + cancel button** (`_showCorrectionProgress`/`_hideCorrectionProgress`, anchored above `#bulkScanReviewBody`, same visual pattern as `runCompCheck`'s `showCompCheckProgress`/`hideCompCheckProgress` but namespaced separately) rather than running silently like PSA's rare-slab pass.
- Reads **live DOM values** per card at call time (not the original vision snapshot) since the seller may have already edited a card, or PSA auto-verify may have just populated a grader, before the correction pass reaches it — a card that gains a grader mid-pass is skipped rather than double-corrected against a less-authoritative source.
- **Per-card CardSight/PriceCharting fallback, not per-batch** — a single card's CardSight miss (404/500/network) doesn't disable CardSight for the rest of the batch, since those failures are typically card-specific (e.g. an alphanumeric card-number format CardSight's search chokes on), unlike PSA's rate-limit failures which are reliably batch-wide. The one exception: a CardSight 401/429 sets `cardSightRateLimited: true` in the response, which the client remembers via `skipCardSight` for the rest of that scan's remaining correction-pass calls (skips straight to PriceCharting), matching PSA's stop-on-429 reasoning but scoped to just that one source rather than the whole feature.
- **High-confidence corrections auto-apply silently** (green `.db-filled` highlight only, matching `bsVerifyGrader`'s convention — no note needed since the highlight itself signals a change). **Medium-confidence corrections also auto-apply**, but additionally get a `.bulkscan-notes` line ("Player name corrected from a catalog match — please verify before saving"), overwriting any note Claude's vision originally supplied for that card. This was a deliberate choice to keep the interaction model consistent with PSA verify (always overwrites, no confirm step) rather than building new suggest-and-click UI — revisit if sellers report bad medium-tier corrections in practice.
- Cap of 10/scan is a budget guard against CardSight's 750 calls/month free tier, since (unlike the rare PSA slab) most raw cards in a scan are eligible — raise/lower `BULK_SCAN_CORRECTION_LIMIT` based on actual usage. Cards beyond the cap keep Claude's original guess with no automatic fallback in v1 — there is no manual per-card "re-check" button yet (unlike PSA verify's manual button), since this wasn't asked for; would be a natural follow-up if the cap proves too limiting in practice.
- **`CARDSIGHT_API_KEY` and `PRICECHARTING_TOKEN` are shared with comp-pricing** (`comp-lookup.js`) — no separate enable flag or budget split between comp-check's CardSight usage and correction-pass's. Both draw from the same monthly CardSight quota.
- **`bulkScanInsertMany(cards)`** (app.html, next to `insertCardToDB`) does ONE seller-UUID lookup, then `Promise.all`s N inserts via `insertCardToDB(card, sellerId)` — `insertCardToDB` gained an optional second `sellerIdOverride` param (backward-compatible; its one pre-existing call site in `saveAddCard()` still omits it and does its own per-call lookup). Avoids N redundant `sellers` table round-trips for one scan batch.
- Toast on completion: `"N card(s) added to inventory"` on full success; `"N of M cards synced — K saved locally only"` in gold if any DB insert returned `null` (mirrors the pattern of surfacing partial failure rather than the single-card flow's silent `console.warn`-only swallow — a partial failure across a batch is both more likely and worse to hide).
- `CardShow_BulkScan_POC.html` referenced in earlier planning was never actually committed to this repo — Phase 2 was designed fresh from Add Card / CSV Mapper / vision-confidence conventions instead.

### Source photo reference (review modal)
- `_bulkScanSourceImage` (app.html) — the uploaded photo's data URL, captured client-side via `_readFileAsDataURL()` in parallel with the upload request (near-instant, local, doesn't block the scan). Rendered as an 88×88 clickable thumbnail pinned in `#bulkScanSourceImageWrap` inside the review modal's header (`.mapper-header`, not the scrollable `.mapper-body`) so it stays visible while scrolling through card entries. Click opens `#bulkScanImageLightbox` (reuses the generic `.modal-overlay` system) full-size; Escape/click-outside closes it, and the global Escape handler checks the lightbox before the review modal so the two don't both close on one keypress.
- Released (`_bulkScanSourceImage = null` + wrapper cleared) in `closeBulkScanReview()` — a photo's data URL can be several MB, no reason to hold it after the modal closes.
- **This shows the whole original photo, not per-card cropped thumbnails.** Per-card crops would need Claude to return a bounding box per identified card, then client-side Canvas cropping — deferred because Claude isn't a dedicated object-detection model and box precision on a busy/overlapping showcase photo is a real accuracy risk, not just more work. Revisit if the whole-photo reference proves insufficient in practice.

### Analysis loading overlay
- **`#bulkScanLoadingOverlay`** (reuses the generic `.modal-overlay`/`.modal` system, `max-width:340px`) — replaces the old toast+button-label approach as the primary "this is working" signal. That old approach had a real gap: the toast auto-faded after 3s and the button-label fallback lived on `#bulkScanBtn`, which is inside the sidebar — invisible whenever the sidebar is collapsed (default on mobile) or the seller triggered the scan from the Add Card modal's shortcut link (which closes before the button would even be visible). A full-screen overlay has neither problem.
- `_showBulkScanLoading()` / `_hideBulkScanLoading()` — opens/closes the overlay and manages `BULK_SCAN_STATUS_MESSAGES` rotation (`_bulkScanStatusInterval`, one message every 6s, holds on the last message if the scan runs long). `handleBulkScanFile()` still disables `#bulkScanBtn` too, but that's now just a cheap secondary guard against a second tap — the overlay itself already blocks interaction with the rest of the page.
- **Cancel is wired through the existing `AbortController`**, not a separate mechanism — `_bulkScanAbortController` is the same controller `handleBulkScanFile()` already used for the 60s timeout. `_cancelBulkScanLoading()` (Cancel button, Escape, or click-outside) calls `.abort('cancelled')`; the 60s timeout calls `.abort('timeout')`; `handleBulkScanFile()`'s catch block reads `controller.signal.reason` to show the right toast ("Scan cancelled" vs "Scan timed out") instead of a separate boolean flag.
- Escape-key priority: lightbox → loading overlay → review modal (checked in that order in the shared keydown handler) so only the topmost one closes per keypress, matching the lightbox-over-review-modal precedent already established.

### Testing
```bash
# Local (after `supabase start` / `supabase functions serve bulk-scan --env-file .env.local`
# with ANTHROPIC_API_KEY, SUPABASE_URL, SUPABASE_ANON_KEY set):
curl -i --location --request POST 'http://localhost:54321/functions/v1/bulk-scan' \
  --header "Authorization: Bearer $SUPABASE_USER_JWT" \
  --form 'image=@/path/to/showcase.jpg;type=image/jpeg'

# Deploy to production:
supabase functions deploy bulk-scan --project-ref qtnqawqlmttogwnjieky

# Set the required secret once (per project, not per deploy):
supabase secrets set ANTHROPIC_API_KEY=sk-ant-... --project-ref qtnqawqlmttogwnjieky
```
No new Netlify env vars are needed — this function is deployed and configured entirely through the Supabase CLI/dashboard, separate from the `netlify/functions/*` deploy path.

## Trading Card API Integration

`TRADING_CARD_API_KEY` went live partway through this build (previously pending early-access approval — see `trading-card-lookup.js`'s original routing comment). Building against the real, now-working key surfaced two things worth knowing before touching this area again:

1. **`filter[x]=` query params are effectively non-functional on this API today**, on both `/v1/cards` and `/v1/sets`, for both attribute filters (`filter[name]`) and relationship filters (`filter[player_id]`) — every one silently falls back to the full unfiltered collection instead of erroring. This is a *live production bug*, not just a concern for new code: `trading-card-lookup.js`'s `filter[name]` search (used by the old `#ac_search` box, now removed) was verified broken the same way, returning essentially random catalog entries for real player searches. It went unnoticed because the key wasn't live until this session.
2. **`filter[player_id]` on `/v1/cards` is real and correctly documented** in the API's own OpenAPI spec (`https://tradingcardapi.com/openapi.json`) — "Returns every card the player appears on, both directly and via a player-team" — but it does not return within Netlify's ~10s synchronous function ceiling, tested repeatedly (6s and 9s proxy timeouts, both exhausted; the player resource itself also has no `relationships` block in its schema to side-load as a faster alternative). **There is no fast player → cards/sets path on this API.** Any future feature that wants "cards/sets for a given player" needs to route around this the same way both features below do.
3. **The plain (non-bracketed) `full_name=` and `name=` params are real and do filter — but not as a live-typing prefix search, and the asymmetry matters.** `GET /v1/players?full_name=` prefix-matches a *first-name* token on its own (`full_name=paul` → 583 matches, genuinely a prefix search) — but a *last-name* token never prefix-matches, at any length short of complete: `full_name=skene` (one letter short of "skenes") returns zero, identically to `full_name=sk`. Only the exact, complete last name works (`full_name=paul skenes` → 1; `full_name=paul ske` → 0). This means there is no query shape that can narrow toward a specific player while their last name is still being typed — falling back to a broader single-word query (e.g. `full_name=paul` alone) just substitutes an unrelated, unranked candidate list with nothing to tell it apart from a real match, which is worse than showing nothing. `GET /v1/sets?name=` is stricter still — it requires the *entire* value to exactly match a set's name; even a single complete word alone (`name=Bowman`) returns zero against a real set like "2025 Bowman Chrome". None of this is documented in the OpenAPI spec, and none of it was found by reasoning about encoding/URL correctness in the abstract — an initial fix targeted a real but unrelated double-encoding issue, shipped without re-testing the original failure, and only reproducing that exact failure against the live deploy afterward surfaced the actual (word-not-prefix matching) cause.

Confirmed-real endpoints (verified directly against `https://tradingcardapi.com/openapi.json` and, separately, against live production behavior):
- `GET /v1/players?full_name=` — prefix-matches a single word; requires a complete token for any word after the first
- `GET /v1/sets?name=` — exact full-string match only, no partial matching at any granularity
- `GET /v1/sets?parent_id=` — plain param, returns child/parallel sets of a given set, fast
- `GET /v1/sets/{id}/checklist?format=compact&include=checklist&per_page=N` — fast; returns the **set** as primary `data` with cards as bare `{type,id}` refs, `include=checklist` puts the real `number`/`name` attributes into `included`. (`v2` of this endpoint documents the same `format=compact` param but silently ignores it — confirmed by the API team as a `v2`-specific bug, `v1` is correct. Switched off `v2` once this was confirmed.)
- `GET /v1/cards?filter[set_id]=` — documented but not exercised by either feature below (checklist covers the same need)

**Don't pre-encode query values before handing them to `tcapiGet(path)`.** `tcapiGet()` already wraps its entire `path` argument in one `encodeURIComponent()` call so it survives being embedded as this app's own `?path=` query param. Calling `encodeURIComponent()` on a value *before* interpolating it into that path double-encodes it (`"paul sk"` → `"paul%20sk"` → `"paul%2520sk"`) — Netlify's one automatic decode of the outer wrapper only undoes the outer layer, leaving a literal `%20` in the value actually sent to Trading Card API, which matches nothing. Build the path with raw values interpolated directly; let `tcapiGet()`'s own encoding be the only pass.

### API team response to the issue list above (2026-08-22)

We filed the 9 issues above with Trading Card API's team. Their response, each point re-verified live rather than taken on trust (the double-encoding red herring earlier in this project is exactly the failure mode that habit avoids):

- **`filter[x]=` non-functional → fixed, confirmed.** Now returns `400`/`422` for a bad param instead of the unfiltered collection. The convention differs per resource and isn't uniform: `/v1/cards` keeps bracketed `filter[player_id]`/`filter[set_id]`; `/v1/players` and `/v1/sets` use bare params (`full_name=`, `name=`, etc.) — matches what this codebase already does everywhere.
- **`filter[player_id]` on `/v1/cards` timing out → fixed, confirmed.** Re-tested against the exact same player UUID used throughout this file: 912 results in ~1.1s (previously never completed at any timeout tried, up to 10s+). Each card includes its `set_id` directly. **This reopens a design option that wasn't available when Steps 2/4 and the bulk-scan validator were built** — see "Open question" below. `include=` from `/v1/cards` is still not viable (confirmed `include=set` → `422 INVALID-INCLUDE-IN-URI`); the player→cards→set_id round trip is the only path.
- **Last-name prefix matching → still broken, confirmed.** `full_name=paul+ske` and `last_name=like:sken` (their own suggested `like:` prefix operator) both still return 0. No client-side fix is possible; the `stillTyping` messaging in Step 1 remains correct and necessary.
- **`/v1/sets?name=` has a real `like:` prefix operator → confirmed, was undocumented at the time.** `name=like:Bowman Chrome` → 27 results (`name=Bowman` alone still → 0, so it's specifically a `like:` prefix, not a general substring match). Doesn't change anything here: `_tcGetAllSets()`'s fetch-all-273-and-cache-client-side approach is still preferable for a live-typing dropdown (zero network round-trips per keystroke after the first fetch) — this operator matters more for the "one-shot lookup" cases (the bulk-scan validator, see below) than for interactive search.
- **273 sets vs 1.77M cards isn't sparseness, it's a data leak.** `/v1/sets` correctly returns only the 273 *published* sets; `/v1/cards` (and by extension `filter[player_id]` results) includes cards whose `set_id` points at *unpublished* sets that 404 if looked up directly. Doesn't affect this codebase either way — nothing here ever calls unfiltered `/v1/cards`, only `/v2`→`/v1` checklist calls scoped to an already-published set ID pulled from `_tcGetAllSets()`. 2024 Bowman Chrome is still genuinely unpublished, though — that part wasn't the leak.
- **Parallel/subset sparsity (100/273 sets) → confirmed, prioritization matches**, no timeline. No code change — the year-required + parallel-cross-check logic in the bulk-scan validator remains necessary until this is backfilled.
- **`product_line`/`brand_family` modeling gap (Upper Deck vs. Upper Deck Black Diamond) → confirmed real, no fix yet.** No code change — the parallel-cross-check veto in the bulk-scan validator remains the mitigation until (if) they ship a real brand hierarchy.
- **`format=compact` on the checklist endpoint → `v2` confirmed buggy (silently ignores the param), `v1` confirmed correct.** Switched both checklist call sites (Add Card picker Step 3, bulk-scan validator) from `v2` to `v1` — see the endpoint list and Step 3 above. Not a drop-in URL swap: `v1`'s response shape is fundamentally different (set as primary `data`, cards as bare refs) and needs `include=checklist` to get `number`/`name` into `included` at all — confirmed the exact shape live before switching, since "v1 matches the docs" didn't by itself guarantee it would return what this code actually consumes.
- **`/v1/` prefix inconsistency on relationship links → confirmed, filed on their side.** No code change — nothing here constructs URLs from `relationships.*.links`.

**Open question, not yet acted on:** with `filter[player_id]` now fast, Step 2 (currently a manual set search, not auto-scoped to the player — see above) and the bulk-scan validator's set-matching (currently a substring+year+parallel-veto heuristic against the cached catalog) could both be rebuilt to derive a player's actual sets from their real card data instead of guessing by name. For the validator specifically this would remove the *root cause* of the "wrong sibling product" bug class (the Upper Deck/Black Diamond case), not just the mitigation — but it's a real rework (pagination for a heavily-printed player's cards, e.g. 912 total for the one tested here, isn't a single call), not a small patch. Flagged for a deliberate decision rather than done opportunistically alongside this response.

### Config update — per-resource query builders + confirmed API behaviors (session 2026-09-03)
A follow-up bug report (`filter[x]=` per-resource conventions, player→cards, `format=compact`,
relationship links, brand/manufacturer data quality, and a breaking catalog-size change)
came back with more confirmed findings, reconciled against what this app actually calls —
most were already correct here, a few were genuinely new information:
- **Per-resource query builders added** (app.html, right after `tcapiGet()`): `_tcBuildCardsPath()`,
  `_tcBuildSetsPath()`, `_tcBuildPlayersPath()`, `_tcBuildChecklistPath()` — every one of this
  app's six `/v1/cards`/`/v1/sets`/`/v1/players` call sites now builds its path through one of
  these instead of a hand-written template string, so the bracketed-vs-bare `filter[...]`
  convention per resource (confirmed: `/v1/cards` keeps `filter[player_id]`/`filter[set_id]`;
  `/v1/players`/`/v1/sets` use bare params) lives in one place. **No behavior change** — this
  codebase never used `filter[name]`/`filter[x]=` syntax on `/v1/sets`/`/v1/players` to begin
  with (Step 2's set search and the bulk-scan validator both already used the fetch-whole-catalog-
  and-filter-client-side approach `CLAUDE.md` documents above, precisely because bracket-filter
  syntax was unreliable at the time), so this is a consolidation for future call sites, not a fix
  for live breakage.
- **`/v1/sets?name=` has a confirmed `like:` prefix operator** (already noted above from the
  API team's response) — `_tcBuildSetsPath({ name, exactName })` implements it, defaulting to
  prefix (`like:`) matching. **Not wired into Step 2 or the bulk-scan validator** — both still
  use the pre-existing whole-catalog-cached-client-side approach (`_tcGetAllSets()`), which
  remains the right call for a live-typing dropdown per the reasoning already documented in
  the "Add Card Modal — Guided Picker" section below; the `like:` operator is genuinely useful
  for a one-shot server-side lookup, which nothing in this app does today.
- **`_tcBuildChecklistPath(setId)` added** — consolidates the two identical
  `?format=compact&include=checklist&per_page=100` checklist URLs (Add Card picker Step 3,
  bulk-scan validator) into one function so "always force v1, always request `include=checklist`"
  lives in one place instead of two copies. No behavior change.
- **`_tcFetchCardsForPlayer(playerId)` added** — thin wrapper around `_tcBuildCardsPath({ playerId })`.
  **Deliberately not wired into anything** — this is exactly the rework flagged as an open
  question above (Step 2 auto-scoping by player, bulk-scan validator root-cause fix); adding the
  helper doesn't itself decide to take on that rework.
- **`_tcNormalizeRelationshipLink(url)` added** — fixes the confirmed missing `/v1/` prefix on
  `relationships.*.links` URLs. Dead code today — nothing in this app follows a relationship
  link — kept as a guard for whenever something does, per the API team's confirmation that this
  is filed but not yet fixed on their end.
- **`getSetBrandDisplay(set)` added** — new finding: 191 of 273 published base sets return
  `brand: null` (the flagship products like plain "Upper Deck", not an error state); the API
  team is still deciding whether to replace `null` with an explicit base-product value.
  Dead code today — this app has no set-brand display or brand-filter UI at all — added with a
  `TODO` so a future brand-aware UI has a single point to update if/when that decision lands.
  Also new: `/v1/brands` is confirmed **not** a clean picklist source (173 brands returned, only
  52 backed by a published set; no dedup between e.g. "Black Diamond" and "Upper Deck Black
  Diamond") — noted in `TCAPI_KNOWN_LIMITATIONS.brandsListDirty` below; don't populate a brand
  dropdown from that endpoint if one is ever built.
- **`TCAPI_KNOWN_LIMITATIONS` constant added** (app.html) — `{ lastNameSearchBroken,
  brandFilterUnavailable, brandsListDirty, relationshipLinksMissingV1Prefix }`, all `true`
  at the time. `lastNameSearchBroken` is the one with a live UI consequence — it's what
  `_tcSearchPlayers()`'s pre-existing `stillTyping` messaging already implements; the constant
  exists so that behavior has a named, greppable justification instead of only a comment. The
  other three have no UI surface in this app yet, so they're forward-looking flags, not active
  gates. **Three of these four flags were later fixed — see "API fixes: last-name search,
  brand/manufacturer filters, relationship links, published-only data (session 2026-09-14)"
  below** for the follow-up that flipped them and reworked `_tcSearchPlayers()`.
- **Confirmed breaking change, already live, no client code change needed:** `/v1/cards`'
  unfiltered result count dropped from ~1.77M to ~326K in the API's own v0.10.34 (server now
  excludes cards on unpublished sets by default). Audited per this app's own established
  pattern (nothing here ever calls unfiltered `/v1/cards`, and `_tcGetAllSets()`'s pagination
  reads `total_pages` from each response rather than assuming a fixed count) — no hardcoded
  catalog-size assumption existed to update. The one artifact was a stale comment in
  `netlify/functions/tcapi.js` citing the old "1.7M+" figure, corrected to reflect the new count
  and note explicitly that it doesn't affect this app either way.
- **Not changed:** `netlify/functions/card-correction.js`'s `inferManufacturer()` is a
  *different* manufacturer-inference heuristic (Topps/Bowman → "Topps", Prizm/Donruss/etc. →
  "Panini") used for CardSight/PriceCharting queries, unrelated to Trading Card API's
  `brand`/`manufacturer` set fields — out of scope for this update, not an oversight.

### API fixes: last-name search, brand/manufacturer filters, relationship links, published-only data (session 2026-09-14)
A further update from the API team, reconciled against this app's actual code before changing
anything (same discipline as the 2026-08-22 and 2026-09-03 updates above):

- **`filter[last_name]=like:`/`filter[first_name]=like:`/`filter[full_name]=like:` now do a
  real prefix/substring match — fixes `TCAPI_KNOWN_LIMITATIONS.lastNameSearchBroken`.** This is
  a *bracketed* `filter[x]=like:value` form, not the old bare `full_name=`/`last_name=` params
  this app's player search previously used — worth calling out because it initially reads like
  a contradiction of the "`/v1/players` uses bare params" convention confirmed on 2026-08-22.
  It isn't: the API team's own framing this session ("stop negotiating one field at a time,
  build filters for every object type consistently") is exactly what this is — a new, generic
  `filter[field]=operator:value` addressing scheme, the same `like:` opt-in-prefix convention
  `/v1/sets?name=like:` already established, now extended to `/v1/players`. A bare
  `filter[x]=value` (no `like:`) is still an exact whole-field match, same as `name=` on sets.
  `_tcBuildPlayersPath()` now builds `filter[first_name|last_name|full_name]=like:<value>`
  instead of the old bare params. `_tcSearchPlayers()` no longer needs to detect or report a
  `stillTyping` state — the old failure mode (a last-name token could never usefully match
  server-side while still being typed, so a query that came up empty had to be reported as
  "still typing" rather than treated as a real no-match) is gone, since `like:` now genuinely
  narrows on a partial last name. `_tcDoPlayerSearch()`'s dropdown always shows the plain
  no-results state now; the "Finish the last name to match" message is removed.
  `TCAPI_KNOWN_LIMITATIONS.lastNameSearchBroken` flipped to `false`.
- **`filter[brand]`/`filter[manufacturer]` on `/v1/sets` went live 2026-09-02** — supersedes
  the 2026-08-22 "brand filter unavailable" finding. `TCAPI_KNOWN_LIMITATIONS.brandFilterUnavailable`
  flipped to `false`. **Not wired into `_tcBuildSetsPath()`** — this app still has no
  brand-display or brand-filter UI (see `getSetBrandDisplay()`, unused today), so there's
  nothing to consume it yet; flipping the flag is a documentation-accuracy fix, not a feature.
- **Relationship link URLs now include the `/v1/` prefix.** `TCAPI_KNOWN_LIMITATIONS.relationshipLinksMissingV1Prefix`
  flipped to `false`. `_tcNormalizeRelationshipLink()` is now a no-op against live data — left
  in place as a harmless guard, since nothing in this app follows a `relationships.*.links` URL
  today either way.
- **`format=compact` on the `v2` checklist endpoint is fixed** (previously silently ignored —
  see the 2026-08-22 finding). **Not switched back from `v1`** — `_tcBuildChecklistPath()` still
  forces `v1`, which already works correctly and needs `include=checklist` regardless; there's
  no benefit to churning a working call site for this.
- **The player/team/player-team endpoints now only return published data** — `/v1/players`
  dropped from ~116,000 rows to ~16,800; nothing was deleted, the difference is records sourced
  from unpublished sets (this is very likely *why* stray results like "C.Ripken"/"B.Bonds" ever
  showed up in player search at all). **No code change** — this app never assumed a row count
  or relied on unpublished-set data. **Operational caveat worth knowing, not fixing**: the
  visibility-flag rebuild job that drives this filtering is currently broken on the API's side,
  so what it's serving is a snapshot frozen 2026-09-07 — anything published after that date is
  incorrectly hidden from `/v1/players` (and by extension from this app's player typeahead and
  the bulk-scan validator's `_tcSearchPlayers()` call) until the API team's job is fixed. If a
  player search inexplicably misses someone known to have just been added to the catalog, this
  stale snapshot is the likely cause, not a bug in this app's query.
- **Per-field brand/manufacturer negotiation is explicitly dropped** — the API team's own
  direction is to stop asking field-by-field and instead ship consistent, generic filters
  across every object type. Nothing to act on here until that lands; the "sibling
  disambiguation list" they'd separately asked for is also dropped — this app never built
  anything against that request, so there's nothing to undo.
- **Still open, being decided by the API team, not by this app:** whether a plain base set's
  `brand` field should stay `null` or become an explicit value (e.g. `"Topps"` for a plain
  Topps set). `getSetBrandDisplay()` already has an opinion baked in for *display* purposes —
  it falls back to the string `'Base'` when `brand` is `null` — but that's a client-side
  presentation choice, not a vote on the underlying API contract. For what it's worth if asked:
  an **explicit value** (the flagship product name, not `null`) is the more useful contract for
  this app's future — once generic `filter[brand]=` filtering exists, a buyer/seller filtering
  by `brand=Topps` would reasonably expect the plain "Topps" base set included in that result,
  not silently excluded the way a `null` brand would leave it. `null` only reads cleanly as
  "unknown/not applicable," and a flagship base set's manufacturer is neither.

### Architecture
All calls are proxied through `netlify/functions/tcapi.js` — a generic `GET ?path=/v1/whatever` passthrough that adds `Authorization: Bearer TRADING_CARD_API_KEY` server-side. 9s internal timeout (`AbortController`), just under Netlify's ~10s synchronous function ceiling (matches `vision-scan.js`'s 10s convention) so our own clean timeout response wins the race against the platform killing the function outright.

Client-side helper: `tcapiGet(path)` (app.html, top of the main `<script>` block, alongside `STATE`) — takes a full API path+querystring, proxies through `tcapi.js`, returns parsed JSON or `null` on any non-2xx/network error.

This is unrelated to `netlify/functions/trading-card-lookup.js`, which still exists and still owns its own key handling, `card_search_cache` table, and CardSight/PriceCharting/Pokémon TCG fallback chain for **comp pricing** (`comp-lookup.js` is the actual comp-check consumer, not this). `trading-card-lookup.js`'s free-text search *consumer* — the old `#ac_search` box — is what got replaced below; the function itself was left alone.

### Add Card Modal — Guided Picker (replaces #ac_search)
The old free-text "Search Card" box, its dropdown, spinner, debug note, and the ~120-entry local `CARD_DB` stub it fell back to have all been removed. In their place, the Player/Set/Card #/Parallel fields themselves now carry a 4-step guided picker:

- **Step 1 — Player typeahead** (`#ac_player`, `tcPlayerTypeahead()`): 3+ chars, 400ms debounce, `_tcSearchPlayers(q)` → `GET /v1/players?full_name={q}`. First-name-only queries prefix-match reliably (`full_name=paul` → 583 results) so those search live as expected. A multi-word query that matches nothing is reported back as `stillTyping: true` rather than silently retried against a broader single-word query — an earlier version of this fell back to `full_name={firstWord}` alone, but that fallback returns an *unrelated* candidate list (e.g. other players named "Paul") with nothing distinguishing them from real matches, which is actively misleading rather than helpful. Confirmed why no fallback can work here: last-name tokens never prefix-match at any length short of complete — `full_name=skene` (one letter short of "skenes") still returns zero, identically to `full_name=sk`. So once `stillTyping` is true, the dropdown shows a plain "finish the last name to match" message instead of a candidate list. `_tcSearchPlayers()` is shared with the bulk-scan validator below (which ignores `stillTyping` — it validates an already-complete vision-extracted name, not live-typed input). Selecting a result fills Player + `acPlayerUUID`, clears all downstream UUIDs, and focuses the Set field.
- **Step 2 — Manual set search** (`#ac_set`, `tcSetSearch()`): **not auto-scoped to the selected player** — see the API constraint above. `GET /v1/sets?name=` requires an exact full match with no partial matching at all, so it's unusable for a live-typing dropdown. Instead, `_tcGetAllSets()` fetches the *entire* set catalog once per session (273 sets total, confirmed live — small enough to cache in full; paginated fetch, deduped via an in-flight promise so concurrent callers share one fetch) and every keystroke filters that cached array client-side by substring — the same approach Step 3 already used for its checklist. Shared with the bulk-scan validator below. Selecting a result fills Set (lowercase) + `acSetUUID`, clears Card#/Parallel + their UUIDs, and fires Step 3 automatically.
- **Step 3 — Checklist/card picker** (`#ac_number`, auto-fires after Step 2): `GET /v1/sets/{id}/checklist?format=compact&include=checklist&per_page=100` (cards read from `included`, not `data` — see the endpoint note above), filtered client-side to entries whose `name` contains the selected player (falls back to the full checklist if nothing matches or no player is set yet — still useful for picking a card number). Selecting a result fills Card # + `acCardUUID`, fires Step 4.
- **Step 4 — Parallel picker** (`#ac_parallel`, auto-fires after Step 3): `GET /v1/sets?parent_id={setId}&per_page=100`. This mechanism itself is confirmed correct and working (verified with a real example — 2018 Panini Contenders Draft Picks returns 12 real parallels: "College Ticket Autographs," "Old School Colors," etc.) — but the catalog's parallel/subset data is incomplete: only 100 of 273 sets have any `subset_count > 0` (confirmed by checking every set's own record). Recent releases are more likely to be gaps — 2025 Bowman Chrome, for instance, has `subset_count: 0` despite obviously having real parallels in the physical product. An empty Step 4 dropdown is very often this content gap, not a picker bug — don't "fix" this path without first confirming the target set actually has parallel data in the catalog. Selecting a result fills Parallel (lowercase) + `acParallelSetUUID`.

Every step is fully skippable — typing directly into any of the four fields works unmodified (`saveAddCard()` already read raw `.value` regardless of picker state, so no changes were needed there), each populated dropdown ends with an "Enter manually" link that just clears that dropdown's container, and empty results show "No matches — enter manually" instead of blocking. Manually editing a field after a selection clears that field's hidden UUID (`oninput` on each of the four inputs) so a stale UUID never lingers attached to now-different text.

Hidden fields `acPlayerUUID` / `acSetUUID` / `acCardUUID` / `acParallelSetUUID` store the picked UUIDs for future use (fingerprint validation, image lookup) — not persisted to Supabase this sprint. Cleared in both `openAddCard()` (via `tcClearPickerState()`) and `closeAddCard()`.

`.tc-dropdown` / `.tc-dropdown-item` / `.tc-item-sub` / `.tc-loading` / `.tc-dropdown-skip` (styles block) use the app's actual live `:root` CSS variables (`--card`, `--border`, `--text`, `--muted`, `--accent`) rather than the hex literals in the original design spec — those hex values matched this file's own "Brand System" doc section above, not what's actually declared in `:root` (e.g. live `--muted` is `#6b7280`, not the documented `#5A6585`). Using the real variables keeps the picker visually consistent with the rest of the modal; the doc/`:root` mismatch itself is pre-existing and out of scope here.

`scanFallbackToSearch()` (cert scanner's "Search by name" fallback) now focuses `#ac_player` instead of the removed `#ac_search`.

### Bulk Scan Validation Layer
`renderBulkScanReview(cards)` already rendered a full review grid before this change (confidence badges, source-photo thumbnail, PSA verify, raw-card correction pass, etc.) — it was never the stub the original task spec described, and `CardShow_BulkScan_POC.html` still doesn't exist in this repo (see the note earlier in this file). This feature adds a validation pass *on top of* the existing grid, not a replacement.

`_runTcapiValidation(cards)` fires fire-and-forget from `renderBulkScanReview()`, alongside the existing `_autoVerifyPsaCards()` and `_runCorrectionPass()` calls. For every card with `confidence !== 'low'`, `_tcapiValidateOneCard()` runs via `Promise.allSettled` (never blocks the already-rendered grid):
1. `_tcSearchPlayers()` (shared with the Add Card picker, see above) on the live Player field value — a match sets the VERIFIED badge and is the *only* condition for `tcapi_validated`-equivalent status, matching the spec's "tied to player match" rule. No match → UNVERIFIED, nothing further attempted.
2. Best-effort enrichment once a player matches (adapted from the spec's broken `filter[player_id]` approach): `_tcGetAllSets()` (same session-cached full catalog as the picker's Step 2 — `GET /v1/sets?name=` is exact-match-only and unusable here, a vision-extracted set name is very unlikely to match it character-for-character) filtered client-side by substring, **requiring the card's year to also match** — a bare set name like "Bowman Chrome" substring-matches base sets, exhibits, university/draft spin-offs, and convention one-offs across many years with no way to tell which is right, so without a year the enrichment is skipped entirely rather than guessed (a real failure caught this: a card with a blank Year got "verified" into "2019 Topps NSCC Bowman Chrome National Convention," which only won because the catalog sorts alphabetically and that name happens to sort first). When several sets share the year and substring, the shortest matching name wins as a tiebreaker — the base/mainline product name is always a prefix of longer exhibit/variant names, never the reverse. This doesn't cover every case, though: a year+substring match can still land on the *only* candidate and still be wrong, when two sibling products happen to share a brand name in their catalog strings (a real failure: "Upper Deck" + "2022" + parallel "Young Guns" matched the only candidate, "2022-23 Upper Deck Black Diamond /349" — a different physical product from the plain Upper Deck set Young Guns actually belongs to, that just happens to also contain "Upper Deck" in its name). So before trusting a match, `GET /v1/sets?parent_id={id}` is fetched first — when the matched set has real catalogued subsets, the card's stated Parallel has to plausibly be one of them or the match is discarded entirely (confirmed: Black Diamond has 40 real subsets, "Young Guns" isn't among them). A set with no subset data at all (e.g. 2025 Bowman Chrome) still gets the benefit of the doubt — nothing to cross-check against there. Once a match survives this check, it also feeds `GET /v1/sets/{id}/checklist?format=compact&include=checklist` (fills Card # if empty, matched by player-name substring) and reuses the same parallels response to normalize the Parallel field. Any failure here is silent/non-fatal and never downgrades an already-VERIFIED badge.
3. Field updates reuse the existing `.db-filled` green-highlight convention (`bsVerifyGrader`, `_applyCorrectionToBlock`) via `_bsApplyValidatedField()`.

Badge states (`.tc-verify-badge`, injected into `.bulkscan-card-header` next to the confidence badge): `VERIFYING` (spinner, muted) while in flight → `✓ VERIFIED` (`#1BAF7A`) or `UNVERIFIED` (muted) on resolution. Low-confidence cards are skipped entirely — no badge element is ever created for them, satisfying "show nothing" for free.

Fingerprint preview: `data-fingerprint` elements are **debug-only** (`window.CARDSHOW_DEBUG`), not shown to sellers — a raw pipe-delimited fingerprint string has no seller-facing value and 10-15 of them per scan would just be clutter. `_bulkScanFingerprintFromBlock()` reads live DOM values (matching the correction pass's own "read live DOM, not the original vision snapshot" convention) rather than tracking canonical values separately on the card object — since validated fields are written straight into the same `[data-field]` inputs `confirmBulkScanReview()` already reads at save time, canonical values flow through to the saved fingerprint automatically with no extra plumbing. Updated once on initial render (debug mode only) and again whenever validation resolves for that card.

## DB Migration: show_events (run in Supabase SQL editor)
```sql
-- show_events: lightweight event log for buyer searches and QR scans
-- Append-only. Admin-readable.
CREATE TABLE IF NOT EXISTS show_events (
  id          uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  show_id     text NOT NULL,
  event_type  text NOT NULL,  -- 'buyer_search' | 'qr_scan' | 'qr_scan_seller'
  event_data  jsonb,          -- { query } / { visitorId } / { seller_id } depending on event_type
  created_at  timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS show_events_show_id_idx
  ON show_events (show_id);
CREATE INDEX IF NOT EXISTS show_events_type_idx
  ON show_events (show_id, event_type);

-- Required — see "show_events RLS gap" below. This table was originally documented
-- as "No RLS enforcement (permissive like other tables)", which was wrong on the
-- live project: it has RLS enabled with zero policies (deny-all), most likely from
-- being created once through the Supabase Table Editor UI rather than raw SQL
-- (the UI auto-enables RLS on new tables). Idempotent — safe to re-run.
ALTER TABLE show_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "show_events_insert_all" ON show_events;
CREATE POLICY "show_events_insert_all"
  ON show_events FOR INSERT
  WITH CHECK (true);

DROP POLICY IF EXISTS "show_events_select_all" ON show_events;
CREATE POLICY "show_events_select_all"
  ON show_events FOR SELECT
  USING (true);
```
Must be run before the organizer analytics dashboard's search/QR metrics will populate — see below. The dashboard degrades gracefully (shows '—' or '0') if this table doesn't exist yet, but that same graceful degradation means a real RLS block on an *existing* table is silent and indistinguishable from "no data yet" until you check the browser console or query the table directly — see "show_events RLS gap" below.

### show_events RLS gap — real production bug (session 2026-09-14)
Real bug report: entrance-signage QR scans and seller-table QR scans both showed 0 in
Organizer Analytics no matter how many times the show's QR was scanned, even after confirming
the PR shipping this feature was merged and deployed. `show_events` existed, the client code
was live and correct, but every `db.from('show_events').insert(...)` was failing.

Root cause, found via the browser console (not visible any other way — every call site in this
app treats a `show_events` write as fire-and-forget/non-fatal, so nothing about this ever
surfaced to a user beyond "the number stays at zero"): a real `401` — `"new row violates
row-level security policy for table \"show_events\""`. This directly contradicted this file's
own claim, written when the table was first created, that it has "No RLS enforcement (permissive
like other tables)". In reality RLS was enabled with **zero policies** — a full deny-all,
blocking `_orgFetchEvents()`'s reads too (that just degraded silently to `[]`/`'—'`, identical in
appearance to genuinely having zero events, which is exactly why this went unnoticed until
someone checked the console during an active scan). Same underlying category of doc-vs-reality
gap already documented once before in this file, for `show_inventory`'s missing UPDATE policy
(see "sellerPublishToShow() — skip already-published cards" below) — this codebase's actual
Supabase policies were set up by hand in the dashboard over time, not from tracked migration
SQL, so a doc claiming "permissive everywhere" can silently drift from what a given project
actually has configured.

**Fixed by adding explicit `FOR INSERT`/`FOR SELECT` policies with `true`** (see the SQL block
above) — the genuinely-intended permissive behavior, matching every other table's documented
RLS posture in this file. Not fixed by disabling RLS outright, since an explicit policy is more
legible/auditable in the Supabase dashboard than an unchecked "RLS off" toggle, and matches how
every other permissive table in this schema is actually configured (`using(true)` policies, not
RLS disabled).

**Lesson for future `show_events`-adjacent debugging**: a `qr_scan`/`qr_scan_seller`/
`buyer_search` count stuck at zero after confirming the code is deployed and the table exists is
not proof there's no data — check the browser console during a live scan/search for a `401`
first, since every write to this table swallows its own failure by design.

## DB Migration: show_floor_transactions.source (run in Supabase SQL editor)
```sql
-- Adds provenance tracking to the immutable transaction table.
-- DEFAULT 'platform' correctly labels all existing rows and all
-- future recordShowTransaction() calls without any code change.
-- This is ADD COLUMN only — the immutability contract is preserved.

ALTER TABLE show_floor_transactions
  ADD COLUMN IF NOT EXISTS source text
    NOT NULL DEFAULT 'platform'
    CHECK (source IN (
      'platform',           -- CardShow sell drawer / Scan-to-Sell POS
      'manual',              -- seller self-reported off-platform sale
      'community_report',   -- web reporting form (future)
      'social_extract'      -- public social post extraction (future)
    ));
```
Must be run before "Log a Manual Sale" (see below) can write a `source:'manual'` row — without it, `recordManualSaleTransaction()`'s insert fails on the missing column and only warns to console (non-fatal, matches every other `show_floor_transactions` write in this app).

## Show Organizer Analytics Dashboard

### Entry point
📊 Analytics button on each admin show card → `openShowAnalytics(showId)`.
Replaces the `#adminShowsDashboard` view with `#showAnalyticsPanel`.
Back button calls `closeShowAnalytics()`, which restores `adminShowsDashboard`.
`switchAdminTab()` also force-hides `#showAnalyticsPanel` on every tab switch so it can't be left showing behind the Shows/Inventory/Report tabs.

### Data sources
- `show_inventory` → `inventory` — fetched as **two explicit queries** (all `card_id`s for the show, then `inventory.in('id', cardIds)`), not a nested FK-embed `select()`. This codebase already documented a case (`loadShowSellersAndTables()`) where PostgREST's embedded-join syntax silently returned null on a stale schema cache — the two-step form is the established, proven-reliable pattern here and is used for the same reason.
  - Fields read: `status, sold_price, payment_method, seller_id, player, year, card_set, parallel, grade, grader, price, card_title, item_type`
- `show_events` table — `buyer_search` and `qr_scan` event log
  - `event_type`: `'buyer_search'` | `'qr_scan'`
  - `event_data`: `{ query: string }` for searches; `{}` for scans
- `shows{}` in-memory cache — authorized sellers (`Set`), tables, dates
- `sellers` table (async enrichment) — `handle` and `display_name` for seller UUID → display label, resolved after the seller table renders so it never blocks the initial paint
- `show_sellers` table — `seller_id → table_number` mapping, queried directly (not via `shows{}.tables`, which is keyed by handle, not UUID) so it lines up with `inventory.seller_id` with no extra handle round trip

### Event instrumentation
- `_logShowEvent(type, data)` (top of script, next to `tcapiGet`) — fire-and-forget append to `show_events`; no-ops when there's no active/buyer show or `db` is unavailable.
- Triggered in `filterBuyer()`, after `renderBuyerGrid(results)`, for non-trivial searches (3+ chars). **No debounce** — fires on every qualifying keystroke via the existing `oninput` wiring. Worth adding a 1–2s debounce if search volume at a live show turns out to be a real cost (see Limitations).
- Triggered in `joinShow(showId)`, right after `activeShowId = showId` is set, once per show join/QR scan.

### Key functions
- `openShowAnalytics(showId)` / `closeShowAnalytics()` / `reloadShowAnalytics()`
- `_orgFetchAndRender(showId)` — async; fetches inventory + events + table assignments in parallel via `Promise.all`
- `_orgFetchInventory(showId)` — two-step `show_inventory` → `inventory` query (see above)
- `_orgFetchEvents(showId)` — `show_events` log; degrades gracefully (returns `[]`) if the table is missing
- `_orgFetchTableAssignments(showId)` — `show_sellers.select('seller_id, table_number')`; returns `{ tableMap: { seller_id: table_number }, sellerIds: [seller_id, ...] }`. `sellerIds` is the full authorized roster for the show — every authorized seller gets a `show_sellers` row on authorization (`addShowSellerToDB`) whether or not a table is assigned yet, so this is not limited to sellers with a table. Degrades to `{ tableMap: {}, sellerIds: [] }` on error.
- `_orgRender(showId, cards, events, tableMap, authorizedSellerIds)` — computes all metrics, calls sub-renderers. `authSellers` (used by the Active Sellers KPI and Participation bar) prefers `authorizedSellerIds.length` — the same live count that seeds the seller table below — falling back to the handle-keyed `shows{}.sellers` Set only if that fetch failed, so the KPI and the table never disagree.
- Also stamps a fresh `showCardCounts[showId]` from the live `cards.length` and calls `updateAscHeader(showId)` — the Shows dashboard's "Cards" stat chip is otherwise only refreshed once, at admin login (`refreshShowCardCounts()`), and goes stale the moment inventory is published afterward.
- `_orgSetKPI(id, value, sub)` — updates one north-star KPI card's value + sub-label
- `_orgRenderSellerTable(sold, allCards, authorizedSellerIds)` — revenue-by-seller table, one row per **authorized** seller, not just sellers with published inventory. `authorizedSellerIds` seeds a $0 row for every seller before `sold`/`allCards` are folded in — without this seed, a seller who hasn't published anything to the show has zero matching card rows and silently never gets a table entry at all (this was a real bug: a show with 19 authorized sellers only showed the 7 who'd actually published inventory). No row cap — this is the full roster, not a top-N leaderboard. Renders with truncated-UUID placeholders immediately, then `_orgEnrichSellerHandles()` swaps in real handles/display names asynchronously.
- `_orgEnrichSellerHandles(sellerIds)` — async UUID→handle/display_name lookup from `sellers` table, targets rows via a per-seller CSS class (`org-seller-handle-{uuid8}`)
- `_orgRenderTablePerformance(sold, allCards, tableMap)` — revenue-by-table table, one row per **table with a seller assigned**, not just tables whose seller has published inventory. `tableMap` (every `seller_id → table_number` pair) seeds a $0 row for each assigned table before `sold`/`allCards` are folded in — same fix and same underlying bug class as the seller table (a table whose only seller(s) haven't published anything yet had zero matching card rows and never appeared at all). Ranked by revenue descending; ties (mostly $0 tables now) break by table number ascending rather than arbitrary insertion order. Groups sold + listed cards by table number (via each card's `seller_id → tableMap`), not by seller, so co-sellers sharing one table roll into a single row. Columns: Table, Revenue, Sold, Sell-Thru, Sellers (count at that table — included so a table's high GMV can be told apart from "it just has more sellers on it" before an organizer raises its price), Avg $. Cards whose seller has no `table_number` row roll into a "No table" bucket rather than being silently dropped.
- `_orgRenderTopCards(sold)` — top 10 by `sold_price`
- `_orgRenderParticipation(uploaded, authorized)` — sellers who uploaded ≥1 card ÷ authorized sellers
- `_orgRenderSearchAnalytics(searches, cards)` — top queries + zero-result detection against this show's listed player names
- `_orgRenderPaymentBars(sold)` — payment method breakdown, bar width relative to the largest method's total
- `_orgRenderVsPrev(showId, gmv, sold, stPct)` — async; finds the most recent show before this one by date, fetches its inventory, renders GMV/transactions/sell-through delta badges

### Zero-result search detection
A query counts as "found" if it's a substring of a listed player's full name, **or** a non-empty word of that player's name is a substring of the query — an empty/missing name segment is never treated as a match. (An earlier draft of this logic fell back to `''` for players with a one-word name, and `string.includes('')` is always `true` in JS — that would have silently marked every search as "found" once any single-name player was in inventory. Fixed before shipping.) This remains a fuzzy, client-side heuristic, not exact search-result tracking — see Limitations.

### Limitations / future improvements
- Zero-result search detection is fuzzy client-side name matching, not real search-result tracking. A server-side approach that logs actual result counts would be more accurate.
- Seller handle enrichment fires a fresh `sellers` query every time analytics is opened. Could be cached across opens in one session.
- `filterBuyer()` logs every qualifying search input change with no debounce — fine at low volume, worth revisiting if a busy show generates excessive `show_events` writes.
- Buyer search events are only logged when the buyer is in `app.html` (not from `show.html` or `seller-browse.html`). Extend `_logShowEvent()` to those pages for full search coverage.
- `show_events` has no RLS policy tightening — matches the rest of the schema's current permissive-by-default posture (see RLS note above); revisit together.

## Auto-Publish on Insert

Cards added mid-show (Add Card, Scan-to-Sell POS, bulk scan review, CSV/XLSX import) previously had no `show_inventory` row until the organizer re-ran **Publish Inventory** — invisible to buyer search and to the analytics dashboard (`_orgFetchInventory()` only sees cards with a `show_inventory` row) until then. Every insert path now auto-publishes to the seller's `activeShowId` immediately, fire-and-forget.

### Helper
`_autoPublishCardToShow(card, dbId, showId)` (app.html, immediately before `insertCardToDB`) — fire-and-forget, never awaited by any caller. Upserts `{ show_id, card_id }` to `show_inventory` with `onConflict: 'show_id,card_id'` (same unique constraint `publishShowInventoryToDB()` already relies on — duplicate-safe). On success: adds `showId` to `card._shows`, increments `showCardCounts[showId]`, calls `syncBuyerView()`. On failure: `console.warn` only, never surfaced to the seller — a card that fails to auto-publish is still safely in `inventory[]`/DB and gets picked up by the next full `publishShowInventoryToDB()` run.

### Four insert paths wired
1. `saveAddCard()` — fires inside the existing `insertCardToDB(card).then()` callback, guarded on `activeShowId`. Toast changes from `"✓ … added to inventory"` to `"✓ … added · going live on show floor…"` when a show is active, so the seller knows publishing is happening without waiting on it.
2. `posInsertAndOpenDrawer()` — fires right after `insertCardToDB`/timeout race resolves with a real `dbId`, before `openSellDrawer()` opens. Chain: `insertCardToDB()` (inventory row) → `_autoPublishCardToShow()` (show_inventory row, fire-and-forget) → `openSellDrawer()` → `sdConfirm()` → `updateCardInDB()` (sold_price) + `recordShowTransaction()` (unchanged) — so a POS sale is fully visible in Analytics (GMV, seller revenue, top cards) with no organizer action required.
3. Bulk scan review confirm block — after `bulkScanInsertMany(normalized)` resolves, iterates `dbIds[]` (same order as `normalized[]`) and fires once per successfully-inserted card.
4. `upsertCardsToDB()` (CSV/XLSX import) — **implementation differs from the original spec.** The batch insert now does `.insert(toInsert).select('id')` and captures the returned IDs directly, matched back to their source card objects via a parallel `toInsertCards` array built alongside `toInsert` during the same `cards.forEach` pass. The original spec's approach — re-querying `inventory` for the seller's `N` most-recently-created rows (`order('created_at', ascending:false).limit(toInsert.length)`) — would race against any concurrent insert from another tab/session and had no way to guarantee the "N most recent" rows were actually the ones just inserted. `.select('id')` on the insert itself returns exactly the rows this call created, in input order, with no guessing. This also fixes a latent gap where CSV-imported cards never got `card._dbId` set at all (unrelated existing cards going through the `toUpdate` path already had it from the original fetch) — harmless side effect, sets it only when not already present. Only `toInsert` cards are auto-published; `toUpdate` cards are skipped since they already have a `show_inventory` row from a prior publish run.

### Not touched
`_orgFetchInventory()`, `_orgRender()`, and every other analytics function · `recordShowTransaction()` · `sdConfirm()` · `openSellDrawer()` · `publishShowInventoryToDB()` (still the canonical initial-publish and reconciliation tool — auto-publish supplements it, doesn't replace it) · `_logShowEvent()` · `filterBuyer()` · `joinShow()` · RLS policies · no new DB tables or migrations.

### POS timeout edge case
If `insertCardToDB()` times out inside `posInsertAndOpenDrawer()`'s `Promise.race` (`POS_INSERT_TIMEOUT_MS` = 8000ms), `dbId` is `null`, auto-publish is skipped (no `show_inventory` row), and the card won't appear via `_orgFetchInventory()`. It's still recorded in `show_floor_transactions` via `recordShowTransaction()`, which reads the in-memory card object directly and doesn't depend on `_dbId` — so the sale itself isn't lost, just temporarily absent from the show-scoped Analytics view until the organizer republishes. Same graceful-degradation shape as every other `dbId === null` path in this app.

## Authorized Sellers — Search-to-Add Combobox (session 2026-09-12)

Replaced the Edit/Create Show modal's toggle-pill seller grid (every registered seller
rendered as a `+handle`/`✓ handle` pill, unusable past a couple dozen sellers) with a
search-to-add combobox: type to filter, click or Enter to add a chip, click a chip's ×
(or Backspace on an empty input) to remove it.

### What stayed the same
- **Data source** — still the existing `db.from('sellers').select('handle')` fetch (merged
  with any in-memory/demo `inventory[]` sellers) already made inside `openCreateShowModal()`.
  No second fetch added.
- **Saved field** — still `shows[id].sellers`, a `Set` of seller **handles** (not a DB-row
  array field — persisted per-show via the existing `addShowSellerToDB()`/
  `removeShowSellerFromDB()` diff in `saveShow()`). Not renamed.
- **Sellers are plain handle strings** in this codebase (no `{id, username}` object shape),
  so the combobox works off a flat `string[]`/`Set<string>` rather than objects.

### Implementation
- HTML: `#smSellerCombobox` / `#smSellerChipRow` / `#smSellerSearchInput` /
  `#smSellerDropdown` inside the existing "Authorized Sellers" field group (`sm`-prefixed to
  match this modal's other fields — `smName`, `smStartDate`, etc. — and to avoid colliding
  with the unrelated pre-existing `#sellerSearchInput` inventory-table search box elsewhere
  in the page; a real collision hit during testing before the rename).
- JS: `_smAllSellers` (full handle list, refreshed on every open), `_smSelectedSellers`
  (a `Map<handle, tableNumber>` as of the table-assignment extension below — see that
  section for why it's a Map rather than the original Set), plus
  `_smAddSeller()`/`_smRemoveSeller()`/`_smRenderSellerChips()`/`_smGetSellerMatches()`
  (case-insensitive substring, prefix matches sorted first)/`_smRenderSellerDropdown()`
  (caps at 8 results + a "+N more — refine your search" hint) and keyboard handling
  (ArrowUp/Down, Enter, Escape, Backspace-on-empty removes the most recently added chip).
- **Listeners bound once, not per open** — `#smSellerCombobox`'s input/dropdown/document-click
  listeners are attached a single time, guarded by `_smComboboxBound`, since the modal's DOM
  persists across open/close cycles (only hidden via the `.open` class) and this modal is
  reused repeatedly across edits. `openCreateShowModal()` only resets *state* on each open
  (`_smSelectedSellers`, `_smAllSellers`, search input value, closed dropdown) rather than
  rebinding handlers — re-binding every open would have stacked duplicate listeners after a
  few edits, firing each keystroke/click N times. Verified with a headless-browser test that
  opened/edited several shows in a row and confirmed a single keystroke still yields exactly
  one dropdown render each time.
- `saveShow()` now reads `_smSelectedSellers` directly as the source of truth instead of
  querying `.seller-chip.selected` elements from the old toggle grid — same diff-against-
  `oldSellers` add/remove logic afterward, untouched.
- CSS uses this file's real `:root` variables (`--card`, `--border`, `--text`, `--muted`,
  `--accent`, `--surface`) — the original build spec's CSS sample used placeholder var names
  (`--input-bg`, `--chip-bg`, `--text-muted`, `--font-mono`) that don't exist in this codebase.

### Not in scope (per spec)
Server-side seller search (client-side filtering is fine at hundreds of sellers) · saved
rosters / clone-from-previous-show.

## Show Floor Phase 1 — Table Assignment in the Combobox (session 2026-09-12)

Extends the search-to-add combobox above so each chip carries an inline, editable table
number, with a soft (non-blocking) visual nudge when two sellers share a table number.
This is Phase 1 of a larger "show floor" effort — no visual map yet (that's a later phase).

### Deviations from the build spec, and why
The spec assumed either a flat `authorized_sellers` array column on `shows` or a fresh
`show_authorized_sellers` join table, and asked for a new "public show page" table finder.
Neither matches this codebase, and following the spec literally would have created a
**second, conflicting** seller/table data path alongside the one already shipped:
- **No schema change.** `show_sellers` (`show_id, seller_id, table_number`) already exists
  and already has `table_number` — see "Database Schema" above. `updateTableNumberInDB()`,
  `addShowSellerToDB()`, `removeShowSellerFromDB()` already read/write it, and the admin
  dashboard's inline table-number inputs (`ascSetTable()`, `setTableNumber()`,
  `autoAssignTables()` — see "Key Functions Reference") already use them. Creating a new
  `show_authorized_sellers` table per the spec would have split table-number storage across
  two tables with no reconciliation. This extension writes to the existing `show_sellers`
  table through the existing functions — nothing new to migrate, nothing to backfill.
- **No public `show.html` table finder.** The spec's Phase D wanted a searchable table
  finder mounted on "the public show page." `show.html` is CardShow's pre-show, no-login
  share link — its own copy says, twice, that table numbers and seller contact are
  "revealed at the show" (see the Browse Inventory and CTA Footer sections in show.html).
  Building an unrestricted table finder there would leak table locations before the show,
  directly contradicting that existing, deliberate reveal-gating design. The actual
  in-app "at the show" surface — reached via QR scan / access code through `joinShow()` —
  already has this exact feature: the buyer view's **"Find a Table" tab**
  (`buyerDirectoryPanel` / `buildFullSellerDirectory()` / `renderDirectory()`, see
  "Shipped ✅" below), which already searches by seller name or table number and already
  sorts naturally (`localeCompare(..., { numeric: true })`, so "A2" sorts before "A10").
  One intentional difference from the spec's Phase D: that directory does **not** exclude
  sellers with no table number assigned — it still lists them (with a "—" badge and
  "Table not yet assigned") so a buyer can still browse their inventory before a table is
  set. Narrowing that to match the spec's "excluded" behavior would have been a regression
  of shipped, working functionality for a narrower requirement invented for a data shape
  this app doesn't have — left as-is.

### `_smSelectedSellers` is now a `Map<handle, tableNumber>`, not a `Set<handle>`
Each chip needs to carry its own table-number value alongside the handle. Insertion order
is preserved the same way a `Set` did, so Backspace-removes-last-added still works
(`[..._smSelectedSellers.keys()].pop()`).

### Chip UI
`_smRenderSellerChips()` renders each chip as `<span class="chip-username">` + a
`.chip-table-input` text input (placeholder "Table #") + the existing remove `×` button.
The table-number input has its **own** `input` listener that writes straight into the Map
and calls `_smCheckTableConflicts()` — it deliberately does **not** trigger a full
`_smRenderSellerChips()` re-render, since destroying/recreating the `<input>` mid-keystroke
would drop focus and cursor position. Only add/remove still triggers a full chip re-render.

`_smCheckTableConflicts()` — counts non-empty trimmed table-number values across the Map;
any chip whose value collides with another gets `.table-conflict` (amber border, matching
this codebase's existing amber-for-caution convention from the vision-confidence color
coding, since `--warning` isn't a real CSS variable here) plus a tooltip. This is a nudge,
not a gate — organizers sometimes split a table intentionally, so a conflict never blocks
Save.

### `saveShow()` — table-number diffing
Alongside the existing `toAdd`/`toRemove` seller diff, `saveShow()` now also computes
`tableChanges` — sellers staying authorized whose table number actually changed vs.
`existingShow.tables` — and persists only those via `updateTableNumberInDB(id, handle, val)`
(the same function the dashboard's inline inputs already call), run **after** the
add/remove `Promise.all` resolves so a newly-authorized seller's `show_sellers` row exists
before its `table_number` gets updated. `shows[id].tables` is now built fresh from the
Map's non-empty trimmed values on every save (previously just carried the old `tables`
object through untouched, since the toggle grid had no table-number concept at all).
Verified end-to-end with a mocked `db.from(...)` call log: an unchanged seller/table
combination produces zero DB calls; only the seller(s) actually added or table-edited hit
`show_sellers`. A table-number edit also triggers `filterBuyer()` when the edited show is
the buyer's currently active show — same live-update convention `ascSetTable()`/
`setTableNumber()` already follow.

### Does not change
`show_sellers` schema, `ascSetTable()`, `setTableNumber()`, `autoAssignTables()`,
`updateTableNumberInDB()`, the buyer "Find a Table" directory (`buildSellerDirectory()`,
`buildFullSellerDirectory()`, `renderDirectory()`), `show.html`'s reveal-gating copy/design,
RLS policies, no new Supabase tables or migrations.

## All Inventory Tab Removed (session 2026-09-12)

The admin dashboard's `📋 All Inventory` tab was removed at the user's request, bundled into
the same session as Show Floor Phase 2 below. `switchAdminTab('shows')` was already the
default on admin login, so no default-tab repoint was needed.

### What was actually removed vs. what only looked removable
`#adminInventoryPanel` — the container the old tab displayed — is **not** a self-contained
admin-only panel; it's the same DOM the seller's own "My Inventory" tab renders into
(`.table-wrap`, `renderSellerTable()`, `getSellerInventory()`), and `#adminReportPanel`
inside it is also the seller Report tab's live content. None of that shared infrastructure
was touched. What was actually removed, since it existed *only* to feed the admin-only
advanced filter bar sitting above that shared table:
- The `#adminTabInventory` tab button and the `switchAdminTab()` branch that displayed it
  (the function's final `else` is now just the `'shows'` branch — `'report'` stays as the
  pre-existing unreachable dead code documented under item 22 in "Critical Implementation
  Notes," untouched since removing it wasn't asked for).
- `#adminFilterBar` and its player/show/seller/grader/status/price filter inputs (HTML),
  the "Admin-only filters" block inside `applyInventoryFilters()` (the function itself is
  kept — sellers' own search input still calls it), `clearAdminFilters()`,
  `populateAdminFilterOptions()` and its four call sites, and every associated CSS rule
  (base + three responsive breakpoints).
- Two real crash bugs caught in the process: `loginAsSeller()` and `signOut()` both called
  `document.getElementById('adminFilterBar').classList.remove('visible')` **without a null
  guard**, unlike the equivalent line already guarded elsewhere (`enterAsBuyer()`'s
  `if (adminFilterBar) …`). Deleting `#adminFilterBar`'s HTML without also removing these two
  lines would have thrown `TypeError: Cannot read properties of null` and silently aborted
  the rest of both functions — every synchronous statement after that line (auth field
  resets, sign-out cleanup) would never have run. Fixed by removing both lines; the third
  removed call site in `signOut()`, `clearAdminFilters()` itself (used there only to clear the
  search input on the next login), was replaced with a direct
  `sellerSearchInput.value = ''`.
- Confirmed while investigating: admin's `inventory[]` array is explicitly emptied on login
  (`loginAsAdmin()`'s `inventory.length = 0`) and nothing ever repopulated it with all
  sellers' cards — there was no dedicated "fetch every seller's inventory" function feeding
  this tab, only `refreshShowCardCounts()` (which just counts, populates `showCardCounts{}`,
  never `inventory[]`). The tab most likely rendered empty in practice already; removing it
  loses no working functionality.

### Does not change
`renderSellerTable()`, `getSellerInventory()`, `applyInventoryFilters()`'s own search-input
filtering, `#adminReportPanel`/seller Report tab, `switchSellerTab()`, RLS policies.

## Show Floor Phase 2 — Visual Floor Map (session 2026-09-12)

Lets an organizer upload a venue image and place each tabled seller on it with a click, and
lets buyers toggle the existing "Find a Table" directory to a map view. Builds on Phase 1
above (which already put table numbers on `show_sellers.table_number`).

### Deviations from the build spec, and why
Same root cause as Phase 1's deviations — the spec assumes a `show_authorized_sellers` table
that doesn't exist here — plus one new one:
- **Schema targets `show_sellers`, not `show_authorized_sellers`.** `x_pct`/`y_pct` were
  added to the real junction table:
  ```sql
  ALTER TABLE show_sellers
    ADD COLUMN IF NOT EXISTS x_pct numeric(5,2),
    ADD COLUMN IF NOT EXISTS y_pct numeric(5,2);
  ALTER TABLE shows ADD COLUMN IF NOT EXISTS floor_plan_url text;
  ```
  Percentages of image width/height (0–100), not pixels, per the spec's own reasoning —
  markers stay correctly positioned regardless of the rendered image size.
- **Manual step, not yet done: create a public `floor-plans` Storage bucket** in the
  Supabase dashboard, same category of manual prerequisite as enabling Anonymous Sign-Ins
  for Trade Zone or setting `ANTHROPIC_API_KEY`. The upload code assumes it exists and will
  fail with a clear console error (surfaced to the organizer as a toast) until it's created.
- **Two-step queries, not the spec's nested `sellers(username)` embed.** `_floorFetchSellers()`
  (shared by the organizer editor and the buyer map toggle) fetches `show_sellers` and
  `sellers` as two separate queries, joined client-side — this codebase has repeatedly hit
  PostgREST embedded-join reliability issues under a stale schema cache (see
  `loadShowSellersAndTables()`, `_orgFetchInventory()`, `show.html`'s
  `fetchInventoryFromDB()` in this file), so a fresh embed wasn't worth reintroducing that
  risk for a new feature. `handle` is used throughout, not `username` — this app has no
  username field.
- **No public `show.html` map view.** Per the same reveal-gating reasoning as Phase 1's table
  finder: `show.html` explicitly defers table numbers and seller contact until "at the show."
  The List/Map toggle was added to the existing in-app **buyer "Find a Table" tab**
  (`#buyerDirectoryPanel`, gated behind `joinShow()`) instead of a new public surface.
- **Markers navigate via `directoryOpenSeller(handle)`**, not the spec's `<a href="/sellers/
  ${id}">` — this app has no per-seller page route; that existing function already does the
  right thing (switches to Browse, filters to that seller, scrolls the grid into view).

### Organizer editor (`#floorLayoutPanel`)
Opened via a new **🗺️ Floor Map** button on each show card, alongside the existing
📊 Analytics button — `openFloorLayoutEditor(showId)` / `closeFloorLayoutEditor()` mirror
`openShowAnalytics()`/`closeShowAnalytics()`'s panel-swap pattern exactly (hide
`#adminShowsDashboard`, show the new panel, restore on Back). `switchAdminTab()` force-hides
`#floorLayoutPanel` on every tab switch, same as it already does for `#showAnalyticsPanel`.

Click-to-arm-then-place, not drag-and-drop, per the spec's own reasoning (HTML5 drag/drop is
unreliable on touch devices, and this is a one-time setup task): clicking a sidebar seller
toggles `_floorArmedSellerId` and highlights that row (`.armed`); clicking anywhere on
`#floorMarkerLayer` while a seller is armed computes `xPct`/`yPct` from the click position
relative to `#floorPlanContainer`'s bounding rect (clamped to 0–100) and writes it
immediately via `_floorPlaceMarker()` — fire-and-forget per click, not batched behind a
"Save Layout" button, same philosophy as `_autoPublishCardToShow()`: a dropped connection
loses at most one placement. "Clear" on a placed seller (`_floorClearMarker()`) nulls both
columns and moves them back to Unplaced. Only sellers with a `table_number` set (Phase 1)
appear in either list — matches the spec's own scoping (`not('table_number', 'is', null)`).

Listeners on the upload button/input and the marker layer are bound once
(`_floorEditorBound` guard), same reasoning as `_smBindSellerComboboxOnce()` from Phase 1 —
this panel's DOM persists across open/close cycles, and rebinding every open would stack
duplicate click handlers.

**Real bug caught in testing, not in the original draft:** the image and placeholder
elements were originally toggled via the `hidden` HTML attribute (`img.hidden = true/false`).
This silently didn't work — `.floor-plan-image`/`.floor-plan-placeholder`'s own CSS rules set
an explicit `display` value, and author-origin CSS always wins over the user-agent
stylesheet's `[hidden] { display: none }` rule at equal specificity, regardless of source
order (a well-documented MDN gotcha, and the same category of cascade bug as the mobile
sidebar toggle regression from session 2026-09-08 — see that section above). A Playwright
test clicking through the "hidden" placeholder caught it: the element reported `hidden=""` in
the DOM but still intercepted pointer events because it was still visually `display:flex`.
Fixed by switching both elements to explicit `style.display` toggling instead of the `hidden`
attribute, matching this codebase's dominant convention everywhere else.

### Buyer map toggle (extends the Phase 1 "Find a Table" tab)
`#buyerDirectoryPanel` gained a `#directoryViewToggle` (List/Map buttons, hidden by default)
above the existing search/filter row, which is now wrapped in `#directoryListView`, plus a
sibling `#directoryMapView` holding the image + marker layer. `_initDirectoryMapToggle()`
fires from `switchBuyerTab('directory')` — fetches fresh (`shows.floor_plan_url` +
`_floorFetchSellers()`) every time the tab opens, same "always fetch fresh, no synced
in-memory cache" convention `_orgFetchAndRender()` already uses for Analytics. The toggle
only appears, and Map is only the default view, when a floor plan URL exists **and** at
least one seller has a placed marker — otherwise the tab silently stays List-only, exactly
matching the acceptance criteria. `setDirectoryView(view)` toggles the two containers and the
toggle buttons' `.active` class. Marker clicks call `directoryOpenSeller(handle)`.

### Key functions (app.html)
- `_floorFetchSellers(showId)` — shared two-step query (see above)
- `_floorUploadPlan(showId, file)` — Storage upload to `floor-plans/{showId}/floor-plan.{ext}`
  (upsert, so re-uploading replaces the same show's plan) + `shows.floor_plan_url` update
- `_floorPlaceMarker(showId, sellerId, xPct, yPct)` / `_floorClearMarker(showId, sellerId)`
- `openFloorLayoutEditor(showId)` / `closeFloorLayoutEditor()` / `_floorLoadAndRender(showId)`
- `_floorBindEditorOnce()` / `_floorRenderEditor()` / `_floorRenderSellerList()` /
  `_floorRenderMarkers()`
- `_initDirectoryMapToggle()` / `setDirectoryView(view)` / `_renderBuyerFloorMarkers()`

### Does not change
`_orgFetchInventory()`/organizer analytics, `showAnalyticsPanel`, `buildSellerDirectory()`/
`buildFullSellerDirectory()`/`renderDirectory()` (the List view itself is untouched — only
wrapped in a new container), `show.html`, RLS policies. No changes to `show_authorized_sellers`
since that table doesn't exist and was never created — see Phase 1's deviation notes.

### Not in scope (per spec)
Scan/GMV heatmap overlay by table position (Phase 3) · multiple floors or images per show ·
reusing a floor plan across shows · custom pan/zoom beyond native pinch-zoom · drag-and-drop
placement · seller day-of check-in.

### Floor plan upload failure — missing storage RLS policy (session 2026-09-12)

Real production bug report: uploading a floor plan JPG always failed with a generic
"Upload Failed — check your connection" toast, immediately after Phase 2 shipped.

**Root cause: a "Public" Storage bucket only makes reads public.** It grants no INSERT
permission by itself — Supabase Storage authorization is enforced by RLS policies on the
`storage.objects` table, completely separate from the bucket's own public/private flag (which
only affects unauthenticated `SELECT`/download access). The original Phase 2 rollout
documented creating the `floor-plans` bucket as a manual dashboard step (Storage → New Bucket
→ Public) with no accompanying policy — so even a correctly-created bucket rejected every
`upload()` call with an RLS error (`new row violates row-level security policy for table
"objects"`, or similar), which `_floorUploadPlan()` threw and its caller caught, but the catch
block only ever showed a hardcoded generic message (`'Upload failed — check your connection
and try again'`) regardless of what `err.message` actually said — so the real cause was
invisible to both the organizer and (via a screenshot alone) to debugging this from a chat
session with no direct access to the live Supabase project's dashboard or policies.

This exact bucket-vs-policy gap was already solved once in this same codebase — the Trade
Zone migration (`supabase/migrations/20260825120000_trade_zone.sql`) creates its two buckets
*and* explicit `storage.objects` policies (public read + `to authenticated` insert) in the same
SQL file — but that precedent wasn't followed for `floor-plans`, which shipped as dashboard-
only manual steps with no equivalent policy guidance.

**Two fixes:**
1. **`supabase/migrations/20260912120000_floor_plans_storage.sql`** (new) — creates the
   `floor-plans` bucket via SQL (`insert into storage.buckets`, `on conflict do nothing`, so
   it's safe to run even if the bucket was already created by hand) plus three
   `storage.objects` policies: public read, `to authenticated` insert, and `to authenticated`
   update (upload's own `{ upsert: true }` option compiles to an `UPDATE` when the object
   already exists — matches the `INSERT`-works-but-`UPDATE`-doesn't RLS gap already documented
   under "sellerPublishToShow() — skip already-published cards" above, which is exactly the
   failure shape a second policy gap would otherwise reproduce here on a re-upload). This
   migration **replaces** the old "manual, non-SQL step" instruction — running it from the
   Supabase SQL editor creates the bucket and its policies in one paste, no dashboard clicking
   required (though a bucket created by hand beforehand doesn't conflict with it either).
2. **`_floorBindEditorOnce()`'s upload catch block now surfaces the real error message** —
   `showToast(\`Upload failed — ${err?.message || 'Unknown error'}\`, ...)` instead of a
   hardcoded string — so the next time any upload fails for any reason (missing bucket, missing
   policy, missing `floor_plan_url` column, file-size limit, network), the organizer sees
   Supabase's actual reason rather than an undifferentiated "check your connection," which
   pointed everyone (including this debugging session) toward a network problem that was never
   the real cause.

**If the upload still fails after running the new migration**, the toast now shows the actual
Supabase error text — check it against: the `x_pct`/`y_pct`/`floor_plan_url` column migration
above (if `shows.floor_plan_url` doesn't exist yet, the *storage* upload itself will still
succeed, but the follow-up `shows.update({ floor_plan_url: ... })` call will fail with a
`PGRST204` "column not found" error); a file over Supabase Storage's default per-bucket size
limit; or (least likely, given the bucket now ships with policies) a project-level Storage
configuration issue.

## Show Floor Phase 3 — Engagement Heatmap (session 2026-09-13)

Read-only overlay inside the **Organizer Analytics Dashboard** (`#showAnalyticsPanel`, not the
Edit Show / floor layout editor — a viewing tool, not a setup tool, per the spec's own framing)
showing which placed tables (Phase 2's `show_sellers.x_pct`/`y_pct`) got scanned and which
converted to sales, with a Scans / GMV / GMV-per-Scan mode toggle.

### What "Before starting" actually found — the real gap in this build
The spec asked three schema questions to confirm before writing queries. Two were minor; the
third was a real blocker that required building new infrastructure, not just adapting a query:

1. **`show_floor_transactions` seller attribution** — confirmed a **direct `seller_id` column**
   already exists (nullable, → `sellers.id`; see "Database Schema" above). No join through
   `inventory` needed — the spec's own Phase A query shape was already correct here.
2. **GMV amount column name** — it's **`sold_price`**, not `amount`. `show_floor_transactions`
   also has `asking_price` and a generated `price_delta`, but `sold_price` is the one every other
   GMV computation in this app reads (`_orgRender`'s own north-star GMV KPI, `_orgRenderSellerTable`,
   `_orgRenderTablePerformance`, etc. — all off `inventory.sold_price` via the `show_inventory`
   join, not `show_floor_transactions` at all; see the caveat below). Fixed in `fetchFloorMetrics()`.
3. **`show_events.qr_type` and `.seller_id` columns — do not exist, and there is no
   "earlier QR scan tracking build."** `show_events` (see "DB Migration: show_events" above) has
   exactly `id, show_id, event_type, event_data (jsonb), created_at` — two event types exist
   today, `'buyer_search'` and a single generic `'qr_scan'` fired once per `joinShow()` (a buyer
   entering the show at all, via access code or the show's own QR — see "Show Organizer Analytics
   Dashboard" above). **Nothing in this codebase has ever logged a scan attributable to a specific
   seller or table.** The seller's own "QR code for table" (`getSellerInventoryUrl()`,
   `sellerQrMode === 'table'`) is a bare static link straight to `seller-browse.html` — confirmed
   by reading both `getSellerInventoryUrl()` and `seller-browse.html`'s `init()` before this
   session, neither wrote to `show_events` in any form. Without per-seller scan data, the Scans
   and GMV-per-Scan modes are not "adapt the query" work — they're permanently-empty stubs.

   Since the acceptance criteria require the mode toggle to actually work, this session **built
   the missing per-seller scan logging** rather than shipping two dead modes:
   - `getSellerInventoryUrl()` (app.html) now appends `&show_id=<activeShow.id>` to the **table**
     QR link only (not the `share` link, which isn't a show-floor booth scan) — `activeShow` is
     the existing `Object.defineProperty` getter (`shows[activeShowId]`), so this needed no new
     state, just a longer URL.
   - `seller-browse.html` reads the new `show_id` param and, once it resolves the seller row it
     already fetches for inventory filtering, fires `_logSellerQrScan(seller.id, SHOW_ID)` —
     fire-and-forget insert of `{ show_id, event_type: 'qr_scan_seller', event_data: { seller_id } }`.
     **No DB migration** — `seller_id` rides inside the existing `event_data` jsonb column rather
     than a new top-level column, since jsonb already has the flexibility the spec assumed a
     schema change would provide. Deduped per browser session via `sessionStorage` keyed on
     `show_id`+`seller_id`, so a buyer reloading the seller's page mid-visit doesn't inflate the
     scan count — this also means scan counts are "distinct visits this session," not "distinct
     buyers" (no buyer auth exists to count real uniques; documented limitation, not a bug).
   - This event type is a new, separate `'qr_scan'`-sibling (`'qr_scan_seller'`), not a
     `qr_type` discriminator column on the existing one — keeps the existing `joinShow()`-level
     "buyer entered this show" metric (`orgQRScans` KPI, "Show Organizer Analytics Dashboard"
     above) completely untouched.

### `fetchFloorMetrics(showId)` (app.html)
Two parallel queries, matching the spec's own reasoning for client-side aggregation over an RPC
(one show's volume is small) — but reading the corrected sources: `show_events` filtered to
`event_type = 'qr_scan_seller'` with `seller_id` pulled out of `event_data` per row (no jsonb
filter pushed to Postgres — reading rows and reducing client-side is simpler and this is already
scoped to one show), and `show_floor_transactions.select('seller_id, sold_price')` — a direct
column, no join, exactly per point 1 above.

**A caveat worth carrying forward**: this heatmap's per-table GMV total will not always exactly
match the dashboard's own headline "Total Show Floor GMV" KPI a few rows up, because that KPI is
computed from `inventory.sold_price` (via `_orgFetchInventory()`'s `show_inventory` join) while
the heatmap reads `show_floor_transactions.sold_price` — two different immutable-vs-mutable
write paths that are both updated on every sale but aren't the same table (see
`recordShowTransaction()`'s fire-and-forget, non-fatal-on-error nature in "Critical
Implementation Notes" — a dropped connection can in principle write one and silently miss the
other). Followed the spec's explicit direction to read `show_floor_transactions` here (it has
the `seller_id` column the join-free query needs) rather than reconciling the two sources —
flagging the discrepancy risk rather than "fixing" it, since the two dashboards asking slightly
different questions ("total show revenue" vs. "revenue attributable to a specific table") is a
smaller problem than silently picking one source as universally authoritative.

### Render (mounts in `#showAnalyticsPanel`, below the existing two-column body)
`initFloorHeatmap(showId)` — fired from `openShowAnalytics()` right after `_orgFetchAndRender()`,
as an independent, non-blocking fetch (its own loading/error handling, doesn't share
`orgLoading`/`orgError` state with the main dashboard). Reuses Phase 2's `_floorFetchSellers()`
directly (two-step `show_sellers`→`sellers` query, same PostgREST-embedded-join avoidance
already established) rather than the spec's hypothetical separate `fetchFloorSellers()` — no
reason to duplicate a function that already returns exactly `{ sellerId, handle, tableNumber,
xPct, yPct }`. Field names adapted from the spec's placeholder shape: `m.handle` not
`m.username` (this app has no username field, see earlier phases), `db` not `supabase`.

Empty state, mode toggle, halo sizing (relative to the max value among placed tables in *this*
show, not a fixed scale), zero-value markers rendering with no halo, and the "GMV per Scan" →
"No scans" divide-by-zero guard are all implemented per the spec's own Phase B logic — that part
of the spec matched this app's conventions once the data-source fixes above were made. `.floor-marker`,
`.floor-plan-container`, `.floor-plan-image`, `.floor-marker-layer` CSS classes are reused
unchanged from Phase 2 (already `pointer-events: none` by default, exactly as the spec noted is
fine for a read-only view). Listener binding for the mode toggle buttons is guarded by
`_heatModeBound` (same one-time-bind reasoning as `_smComboboxBound`/`_floorEditorBound` — this
panel's DOM persists across `openShowAnalytics()` calls for different shows).

The spec's own suggested inline caveat about scan-count wifi reliability is included verbatim in
the UI (`.heat-caveat` paragraph under the legend) — genuinely useful given the new scan-logging
path depends on a buyer's phone completing a Supabase insert over venue wifi, unlike GMV which
inherits `show_floor_transactions`' existing reliability story.

### Key functions (app.html)
- `_logSellerQrScan(sellerId, showId)` (seller-browse.html) — fire-and-forget scan logger,
  session-deduped
- `fetchFloorMetrics(showId)` — scan counts + GMV totals per seller_id
- `initFloorHeatmap(showId)` / `_renderHeatmap()` — mount, fetch, render, mode-switch re-render
- `HEAT_MODES` — scans / gmv / conversion mode definitions (label, color, value getter, formatter)

### Does not change
`_orgFetchAndRender()`/every other organizer-analytics function, `_floorFetchSellers()`/
`_floorPlaceMarker()`/`_floorClearMarker()`/the organizer floor layout editor (Phase 2),
the existing generic `'qr_scan'` event type or `orgQRScans` KPI, `show.html`, RLS policies.
No new Supabase tables; no migration required (the new event type rides the existing
`show_events.event_data` jsonb column).

### Not in scope (per spec)
Live/auto-refreshing heatmap during the show · exporting the heatmap as an image · a raw
conversion-rate mode (% of scans resulting in any sale) · per-table drill-down timeline.

## Show QR Engagement — Scans + Unique Visitors (session 2026-09-13)

Adds an "Unique Visitors" number alongside the entrance-signage QR's existing scan count, shown
in a new "Show QR Engagement" card in the Organizer Analytics Dashboard.

### What the build spec assumed vs. what's actually here
This spec (v2 of a QR-tracking build) assumed a fairly different architecture than this app
actually has, on three separate points, each checked by grepping before writing any code:

1. **`functions/qr-scan.js` and a `/q/s/{showId}` redirect route don't exist, and weren't built.**
   The spec's whole design is a Netlify Function that a QR points at, which looks up the scan,
   sets a visitor cookie via `Set-Cookie`, and 302s to `/shows/{id}`. This app has no such route,
   no `/shows/:id` page, and — more importantly — **already has a completely different, working
   mechanism for the exact same job**: the entrance-signage QR encodes
   `https://getcardshow.com/app.html?code={accessCode}` directly (see `openShowAccessQr()` →
   `switchSaqTab('signage')`); app.html's own init script reads `?code=`, resolves the show, and
   calls `joinShow(showId)`, which already fire-and-forget logs a `qr_scan` row to `show_events`
   (see "Show Organizer Analytics Dashboard" above — `orgQRScans` already existed before this
   session). **Scan counting for the entrance QR was not a gap** — building a second, parallel
   redirect-function architecture the real QR doesn't even point at would have produced a scan
   counter that never receives a single real scan, while leaving the actual working counter
   untouched and undocumented. So Phase B (the redirect function) was not built at all.
2. **`show_events.qr_type`/`.seller_id`/`.visitor_id` columns don't exist — confirmed the same
   way as Phase 3 above, and not added.** Rather than a migration, `visitorId` is carried inside
   the existing `event_data` jsonb payload on the `qr_scan` row `joinShow()` already inserts —
   same reasoning as `qr_scan_seller`'s `seller_id` in the Phase 3 section above: jsonb already
   has the flexibility a new column would add, with zero migration risk. `qr_type` and a separate
   `seller_id` column were never needed since this session didn't touch seller-QR scan logic at
   all (that's Phase 3's already-shipped `qr_scan_seller` event type, a different, already-solved
   piece of this same broader "QR tracking" idea — see above).
3. **A whole second QR-rendering library (`qrcode-generator` by Kazuhiko Arase, vendored) wasn't
   added.** This app already has a working QR pipeline used everywhere (`loadQRLib()` lazy-loads
   the `qrcodejs` CDN library once; `renderQR()` draws to a canvas; `overlayQRLogo()` composites
   the CardShow emblem on top) — used by both the seller table QR and, critically, the **existing,
   already-shipped, already-branded** Entrance Signage feature (Marketing tab → 🪧 Entrance
   Signage → `_downloadSignageComposite()`), which already produces a printable PNG with the show
   name, date, "Powered by CardShow" footer, and correct text wrapping (see "'Powered by
   CardShow' PNG Branding" and "Entrance signage PNG fixes" above). The spec's Phase C/D would
   have built a second, plainer, unbranded black-and-white QR download living in a different part
   of the UI, for the literal same physical asset an organizer would print — two inconsistent
   "download the entrance QR" buttons is worse than one. Instead, the new "⬇ Download Entrance
   Signage QR" button in Analytics (`openShowSignageFromAnalytics()`) just opens the existing
   Signage tab pre-selected (`openShowAccessQr(showId)` + `switchSaqTab('signage')`) — same
   destination, same branded PNG, reached from one more place.

### What was actually built
- **`_getOrCreateVisitorId()`** (app.html) — a `localStorage`-persisted UUID, generated once per
  browser/device and reused on every later visit. Not a cookie: there's no server response in
  this app's buyer-join flow to attach a `Set-Cookie` header to (the QR deep-links straight into
  a static HTML page, no function in between) — `localStorage` is the client-only equivalent
  that fits this app's existing all-client-side buyer flow. Degrades to `null` (never throws) in
  private browsing / blocked storage — the scan still counts toward the total, it just can't
  contribute to the unique count.
- **`joinShow(showId)`'s existing `_logShowEvent('qr_scan', {})` call** now passes
  `{ visitorId: _getOrCreateVisitorId() }` instead of an empty object — the only change to that
  function. Older rows logged before this shipped simply have no `visitorId` in `event_data` and
  are excluded from the unique count via `filter(Boolean)`, not miscounted as one shared visitor.
- **`_orgRender()`** (Organizer Analytics) computes `uniqueQrVisitors` — `new
  Set(qrScans.map(e => e.event_data?.visitorId).filter(Boolean)).size` — from the same `events`
  array `_orgFetchEvents()` already fetches for the existing `orgQRScans` sub-label; no new
  Supabase query, unlike the spec's own separate `fetchShowQrStats()`.
- **New "Show QR Engagement" card** in `#showAnalyticsPanel` (mounted right after the two-column
  body, above the Phase 3 heatmap section) — two stat values (`#orgQrScanCount`,
  `#orgQrUniqueVisitors`, both `_orgSetKPI`-style but via the small dedicated
  `_orgRenderQrEngagement()`) plus the signage-jump button described above. Renders `0` cleanly
  for a show with no scans yet (`scanCount || 0`, not `— ` or blank), per the acceptance
  criteria — verified in a headless test with an empty `show_events` result.

### Key functions (app.html)
- `_getOrCreateVisitorId()` — persistent per-browser visitor id, `localStorage`-backed
- `_orgRenderQrEngagement(scanCount, uniqueVisitors)` — updates the two stat values
- `openShowSignageFromAnalytics()` — jumps to the existing Signage tab for this show

### Does not change
`_orgFetchEvents()`'s query shape, `orgQRScans`/`orgSearches` KPI (untouched, still shows the
raw scan count as a sub-label — this session only added the dedicated card, not a replacement),
`joinShow()`'s other behavior, `openShowAccessQr()`/`switchSaqTab()`/`_downloadSignageComposite()`
(the existing signage feature — reused, not modified), the seller-QR `qr_scan_seller` event type
from Phase 3 (a separate, already-solved concern), RLS policies. No new Supabase tables, no
migration, no new external library.

## Backlog Priority

### Shipped ✅
- **Sport classification fix — imported Sport field override (session 2026-09-14)** — fixed
  a real bug where `detectSport()`'s explicit `Sport`/`Game` field check ran before the
  player-name lookup despite a comment claiming the opposite, letting a bad/generic imported
  Sport value (e.g. a bulk "Trading Card Game" tag) override an unambiguous player match
  (confirmed real case: Barry Bonds). Reordered so player-name lookup wins, and added
  Donruss brand coverage to the set/brand fallback (fixes Kenny Lofton's 1992 Donruss Rated
  Rookie falling through to no badge at all) without breaking Donruss's non-baseball product
  lines. Also shipped the previously-scoped PriceCharting-based sport validation pass (new
  "🏷️ Validate Sport" toolbar button + `netlify/functions/sport-validation.js` + a new
  `inventory.sport` DB column) for players missing from every hardcoded list — and, while
  wiring it up, found and fixed the *actual* production bug behind the original screenshot:
  two further duplicated `detectSport()` copies in `show.html` and `seller-browse.html` (the
  real buyer-facing renderers — `app.html`'s own copy isn't used for grid badges at all) had
  the same field-override bug and/or missing player names/brand keywords, with
  `seller-browse.html`'s version failing all four originally-reported cards outright. See
  "Sport Classification — imported Sport field override" above for full detail on both the
  original fix and this follow-up.
- Supabase inventory persistence (read, write, edit, mark sold, CSV import)
- Seller profile persistence (display name, WhatsApp, Instagram)
- Shows persistence layer (create, edit, delete, sellers, table numbers, publish)
- Phase 2 email authentication (Supabase Auth)
- Demo inventory gated to buyer flow only — sellers/admins start with empty inventory
- Seller empty-state CTA ("Your inventory is empty" + Add Card / Upload CSV buttons)
- switchView() async-safe fix — resolves blank seller screen on login
- Partnership link / Profile button visibility fix
- Login page always shown on fresh navigation (session restore removed)
- Sell drawer, sold price + payment tracking, report tab, delete card (single + bulk)
- Stat strip redesign: Available / Ask Value / Graded / Sold / Revenue (two-state)
- Seller signup fix — sellers row inserted before email confirmation check
- Authorize Sellers dropdown queries sellers DB table (not inventory[])
- loginAsSeller loads shows from DB so authorized shows appear immediately
- Sidebar overflow fixes — 2-col stat grid, overflow-x hidden, min-width 0
- Shopify CSV import — auto-detected from headers, Tags parsing for grade/grader/year, title splitting
- Location field — box/binder/case slot tracking per card, shown in inventory table and show page
- Sealed Product + Lot support — item type toggle in Add Card modal (Single Card / Sealed Product / Lot / Bundle); type-specific fields and condition options; badges in inventory table and show page
- Admin sidebar seller dropdown sources from DB (`_allSellerHandles` cache) — not in-memory inventory
- Show QR code fix — `buildShowQrUrl()` uses metadata-only payload to stay within QR data limit
- TCG detection expanded — 100+ Pokémon names, rarity keyword regex (Radiant, Reverse Holo, SIR, etc.), MTG/One Piece/Yu-Gi-Oh keywords in both app.html and show.html
- **Sprint 1 cert barcode scanner** — camera overlay with BarcodeDetector (Chrome/Android) + ZXing fallback (iOS Safari); PSA + CGC API lookup via Netlify function; 429 retry with backoff + client Retry button; sport-aware Card Title generation via `buildCardTitle()`
- Netlify secrets scanner fix — Supabase credentials removed from tracked files; injected at build time via `sed` in netlify.toml; `SECRETS_SCAN_OMIT_KEYS` prevents false positives on publishable keys
- **Sprint 2 vision scan** — `scanTakePhoto()` captures canvas frame → JPEG 85% max 1024px → POST to `vision-scan.js` → Claude claude-sonnet-4-6 vision API → two-prompt strategy (sports / TCG) → confidence color coding (green/amber/red) → confirm banner → analytics toast. BGS slabs handled via label reading. No scan limit — unlimited vision scans. Retry logic: 2 failures → auto-fall-through to manual entry.
- **Sprint 3 live card DB autocomplete + cascade wiring** — `trading-card-lookup.js` Netlify function calls Trading Card API (stub/fallback to local CARD_DB when key not set). Upgraded `acSearch()` with 3+ char trigger, 250ms debounce, inline spinner, 8-result dropdown with keyboard nav. Overlay state machine (`photo → processing`) with AbortController cancel support. Slim gold progress bar in Add Card modal header. Session scan history chips (last 5) with re-open. Full cascade wired end-to-end.
- **Scanner UX overhaul** — button renamed "SCAN CARD"; opens directly to photo capture (skips barcode phase); "📷 Take Photo" button full-width, larger, gold with glow; Cert # column widened (grid 1fr 1fr 1.6fr).
- **buildCardTitle integer fix** — `String(val ?? '')` wrapping all fields prevents TypeError when Claude vision returns `year` as an integer; was silently aborting title generation.
- **fillFormFromVision title fix** — `cardTitle` removed from fieldMap; title always synthesized via `buildCardTitle()` from structured fields.
- **fillFormFromScan title fix** — title built from DOM values after form fields are populated, not directly from card object (immune to PSA API field name variations).
- **Mobile viewport/zoom fix** — `maximum-scale=1.0` in viewport meta; `@media (max-width:768px)` forces `font-size:16px` on all inputs/selects/textareas to prevent iOS Safari auto-zoom on focus; `window.scrollTo(0,0)` in `initPage()` ensures page starts at top.
- **Take Photo / Look Up button contrast fix** — both buttons styled with `background:#1a1f2e; color:var(--gold); border:solid var(--gold)` so gold copy is readable on dark background.
- **Admin show seller/card counts** — `updateAscHeader(showId)` now updates all three stat chips (Cards, Sellers, Tables) using `showCardCounts[showId]` for card count (not `inventory[]` which is empty for admins). `addSellerToShow`/`removeSellerFromShow` use surgical DOM updates (no full re-render) to preserve expanded state and call `updateAscHeader()` after each change.
- **renderAdminShowsList() is dead code** — targets `#adminShowsList` which does not exist; all real renders go through `renderAdminShowsDashboard()` targeting `#adminShowsGrid`. Do not call or rely on `renderAdminShowsList()`.
- **saveShow() reads chips for edits** — reads the Authorized Sellers combobox's selection state (`_smSelectedSellers` — see "Authorized Sellers — Search-to-Add Combobox" below) as source of truth; diffs against existing sellers; applies add/remove to DB. Previously ignored chip UI for existing shows; before that, read `.seller-chip.selected` from the now-removed toggle-pill grid.
- **Seller Report tab** — `#sellerTabBar` with `switchSellerTab()`; show-scoped filter, Best sale / Most discounted stat cards, Top 5 by revenue, CSV export via `exportReportCSV()`.
- **XLSX self-hosting** — SheetJS v0.18.5 (`xlsx.full.min.js`) copied to repo root and loaded via `<script src="/xlsx.full.min.js" defer>`. CDN dependency eliminated. `readXLSX()` wraps parse in try/catch; `handleFileUpload()` shows immediate toast and 500ms fallback check.
- **XLSX import `cardFingerprint` fix** — `r.Number` from SheetJS is a JS number; wrapped with `String()` before `.trim()` to prevent TypeError aborting import.
- **Comp check parallel/cardNumber in search query** — `comp-lookup.js` PriceCharting search now appends `card.parallel` to the query string so autos/variants match the correct product. Cache fingerprint expanded to include `cardNumber` and `parallel` so different variants of the same player/year/set are cached independently.
- **Comp pricing staged acceptance** — `_pendingCompChanges` Map stores price decisions; `_stageCompPrice()` stages without DB write; `commitCompPrices()` applies all to DB; "Reprice all out-of-range" button stages all flagged cards at once; gold "Apply N price changes" commit button appears when changes are staged.
- **Mobile seller layout** — `initSidebarState()` now collapses sidebar on ≤768px (removes `sidebar-open`); called in `loginAsSeller()` and `loginAsAdmin()`. `window.scrollTo(0,0)` added to both login functions. Toast `max-width: calc(100vw - 3rem)` prevents overflow on narrow screens.
- **Mobile Add Card FAB** — `#fabAddCard` fixed bottom-right circle (56px, `≤767px` only). Black `#07080c` background, gold border, gold "+" text — high contrast against dark UI. Shown only for sellers; hidden for admin and on sign-out. Toast raised to `bottom: 5.5rem` on mobile to avoid FAB collision.
- **Admin mobile UX** — On `≤599px`: nav name/role hidden, only avatar + sign-out visible; partnership link hidden; gap/padding tightened. Admin sidebar (`#adminShowsPanel` Quick Actions) hidden on mobile — it duplicated the Create New Show CTA in main content. Admin grid collapses to `1fr` so main content fills full width.
- **Buyer comp market value in card modal** — `#modalCompWrap` / `#modalCompContent` inserted inside `.modal-body` after `#modalNotesWrap`. Shows on modal open with skeleton shimmer; comp data fills in asynchronously. `fetchBuyerComp(card)` POSTs to `comp-lookup.js` with an 8s AbortSignal timeout, fails silently. `renderBuyerComp(card, result)` renders market value (Bebas Neue, 2rem), grade tier label, delta badge (deal/fair/high using `DEAL_THRESHOLD=5%` / `HIGH_THRESHOLD=20%`), and up to 3 same-card listings from other sellers in `showInventory` (no DB query — same player + grade + grader + set, excluding current seller and sold cards, sorted cheapest first). Comp section is buyer-only — hidden for `currentRole === 'seller'` or `'admin'`. `closeModal()` resets the section to prevent stale data flash on next open. `CARDSHOW_DEBUG` logs raw comp result to console.
- **Buyer table directory tab** — "Find a Table" tab added to buyer view alongside "Browse Cards". `switchBuyerTab(tab)` toggles visibility of `.filter-bar`, `.results-meta`, `#buyerGrid`, and `#buyerDirectoryPanel`. `buildSellerDirectory()` derives one entry per seller from `showInventory` (no new Supabase queries) — table number from `getTableNumber()`, card count, and category tags (Sports/TCG/Graded/Raw/Sealed/Lot inferred from card data). `buildFullSellerDirectory()` extends this by merging `show.sellers` so sellers with a table assignment but zero uploaded inventory appear as non-clickable rows (`dir-row.no-inventory`). `renderDirectory()` re-renders on tab switch or filter input; supports text search and category dropdown. `directoryOpenSeller(handle)` switches to Browse tab, sets `#filterSeller`, calls `filterBuyer()`, and scrolls card grid into view. Tab resets to Browse on every `joinShow()` call.
- **Add Card type toggle selected state** — Selected tab now `background: var(--card); color: var(--gold); border-bottom: 2px solid var(--gold)`. `acSetType()` applies same styles dynamically. Replaced gold-fill + black-text with gold-on-dark, consistent with all other gold accents in the UI.
- **trading-card-lookup.js parallel mode** — Removed keyword-based Pokémon detection (`looksLikePokemon()`). Now runs `lookupPokemonTCG()` + `lookupPriceCharting()` in parallel via `Promise.all` for every query. pokemontcg.io returns `[]` for sports queries; PriceCharting returns `[]` for TCG queries — safe to merge. Cache key prefix changed from `pricecharting:` / `pokemon:` to `auto:`. Pokémon results listed first in merged output.
- **trading-card-lookup.js PriceCharting parser fix** — `parsePCProduct()` strips `SPORT_PREFIX_RE` ("Baseball Cards", "Football Cards", etc.) from both `name` and `console-name` before extracting fields. When year appears first and no usable `cardSet` exists, leaves `player` empty and returns `rawTitle` (stripped full name) as display fallback. Prevents "Baseball Cards" appearing as player name.
- **Pokémon TCG API integration** — `lookupPokemonTCG(query)` hits `api.pokemontcg.io/v2/cards` with Lucene-style `name:"query*"` search. Optional `POKEMON_TCG_API_KEY` header raises rate limits. Returns normalized `{ id, player, year, cardSet, cardNumber, sport:'Pokemon', parallel, imageUrl }`. Added `POKEMON_TCG_API_KEY` to `.env.example`.
- **show.html buyer view audit fixes** — Three issues fixed: (1) `#debugInfo` element and all JS writing to it removed — raw href/hash debug was visible to real buyers during page load. (2) Stale `isPreview` block removed — `fetchInventoryFromDB` loads all cards from Supabase so the capped-preview message was dead code. (3) `renderSellerRoster()` at-show notice injection guarded with `getElementById` check to prevent duplicate HTML when `renderPage()` runs twice.
- **show.html seller list from DB** — `showMeta.sellers` now rebuilt from actual DB card data after `fetchInventoryFromDB` completes. Previously used URL hash snapshot which went stale when sellers were added/removed after the share link was generated.
- **show.html fetchInventoryFromDB() two-step query fix (session 2026-08-28)** — real-world symptom: a show with 5 published cards showed only 1 to buyers. Root cause: `fetchInventoryFromDB()` queried `show_inventory` with a nested embedded-join select (`.select('inventory(id, ..., sellers(handle))')`) — the exact pattern already documented elsewhere in this file (`loadShowSellersAndTables()`, `_orgFetchInventory()`) as returning `null` unpredictably for some rows under a stale PostgREST schema cache. That failure is row-by-row, not all-or-nothing, so it presents as "some published cards missing" rather than a clean empty result — matching the reported symptom exactly. Rewrote to the same two explicit queries `_orgFetchInventory()` already uses (`show_inventory.select('card_id')` → `inventory.in('id', cardIds)`), plus one batched `sellers.select('id, handle').in('id', sellerIds)` lookup to replace the embedded join's inline `sellers(handle)`. No schema or field changes — same `dbCards` shape as before.
- **show.html seller roster redesign** — Replaced initials chips + tooltip with a bordered name list. Each row: gold dot · display name (DM Sans) · `@handle` (DM Mono, muted). `fetchSellerProfiles(handles)` fires a single `SELECT handle, display_name FROM sellers WHERE handle IN (...)` after inventory loads; results populate `sellerProfiles{}` and re-render the roster. Falls back to handle-with-underscores-replaced if no display name is set. No interaction required — all names visible immediately on any screen size.
- **Seller onboarding flow** — 6-step guided overlay firing after first-time seller login. Steps: 0 Welcome checklist, 1 Profile setup (display name/WhatsApp/Instagram), 2 Pre-show checklist, 3 Upload methods, 4 Show day playbook, 5 Ready. Gated by `onboarding_complete boolean DEFAULT false` on sellers table. `checkOnboardingStatus(handle)` called inside `fetchSellerInventoryFromDB().then()` callback in `loginAsSeller()`. `markOnboardingComplete(handle)` writes true on finish or skip. `_openOnboarding()` uses inline `cssText` + `document.body.appendChild(el)` + `z-index:99999` to guarantee overlay visibility (bypasses any CSS stacking/overflow conflicts). `_obSaveProfile()` uses `const { error } = await db.from(...)` pattern — Supabase v2 query builder is not a native Promise, `.catch()` does not work on chained queries. DB migration required: `ALTER TABLE sellers ADD COLUMN IF NOT EXISTS onboarding_complete boolean DEFAULT false;`
- **index.html landing page overhaul (session 2026-07-19)** — Major structural and copy changes:
  - "Which Is You?" interactive section added between problem section and audience triptych — three role cards (Buyer/Seller/Organizer) each showing a relatable pain-point quote, revealing solution on hover (desktop) or tap (mobile). CSS `display:none/flex` toggle with fade-in animation; card grows to fit content (not position:absolute).
  - TCG/Pokémon section moved to immediately after the audience triptych (previously buried below Table Numbers).
  - "Try It Now" demo section added before final CTA with Buyer/Seller/Organizer tabs (`switchTryTab()`), each showing a feature list, role-specific CTA, and UI mockup.
  - Hero pills converted from `<span>` to `<a>` anchor links. Fixed misnamed section IDs: triptych panels had `id="sellers"` on buyer panel and `id="organizers"` on seller panel. Scanner section now has `id="sellers"`, Admin Shows Dashboard has `id="organizers"`, TCG section has `id="tcg"`.
  - Em-dashes removed throughout (marquee, TCG mockup label, profile copy, QR copy, share button mockup).
  - **ShowVision branding** — All references to "AI vision", "AI reads", "AI scanner", "powered by Claude" replaced with "ShowVision" (proprietary product name). Updated in marquee, section label, feature lists, mockup URL bar, demo tab copy. Do not revert to "AI" or "Claude" in user-facing copy on index.html.
  - **Social sharing copy** — "Instagram" as sole platform replaced with "Instagram, X, Facebook, and group chats" in triptych, How It Works step, shareable show page section, and organizer "Which Is You?" card. Section headline changed to "Share to All Your Socials."
  - **Inline CTAs** — 4 gold "Start for Free" / "Join for Free" strips added at regular scroll intervals with distinct hooks. Hero primary CTA changed from "Try the Live Demo" to "Start for Free."
- **Show floor transaction data layer (2026-07-20)** — `show_floor_transactions` table (immutable append-only), `parseShowLocation()` utility, `recordShowTransaction()` called fire-and-forget from `sdConfirm()`, `city`/`state`/`venue` on shows table (DB + in-memory + `saveShow()`), transaction count indicator in seller Report tab. Cross-reference fingerprint match with `price_cache` confirmed. All 8 verification tests passed.
- **Show Floor Transaction Data Layer (Step 3, session 2026-07-19)** — 7 surgical changes to app.html only (Supabase migrations pre-run):
  - `parseShowLocation(locationStr)` — splits freeform "Venue, City, ST" into `{ venue, city, state }`. Used by `showToDbRow()` and `recordShowTransaction()`.
  - `showToDbRow()` — now stamps `city`, `state`, `venue` derived from `parseShowLocation(show.location)` on every show upsert. Hydration path picks these up automatically via `select('*')`.
  - `loadShowsFromDB()` — hydrates `city`, `state`, `venue` from DB rows into `shows{}` in-memory cache.
  - `recordShowTransaction(card)` — new async function inserted after `updateCardInDB()`. Writes one row to `show_floor_transactions` per sale: full card fields, seller UUID + handle, show metadata, table number, `is_test: false`, `api_eligible: true`, `data_version: 1`. Detects sport via `detectCardSport()` (not `detectSport()`). Logs fingerprint to console for price_cache cross-check. All errors caught and console.warn only — never surfaces to seller.
  - `sdConfirm()` — calls `recordShowTransaction(card)` immediately after `updateCardInDB(card)` with **no await**. Fire-and-forget: sold UI completes instantly regardless of Supabase write latency.
  - Report HTML — `<div id="rptTxLog"></div>` added immediately after `#rptPayBreakdown` closing tag.
  - `updateReport()` — renders `"✓ N transactions logged · show floor data synced"` in `#rptTxLog` when `soldCards.length > 0 && activeShowId`; clears otherwise.
  - **Critical constraints:** `recordShowTransaction` must never be awaited from `sdConfirm`. Table is append-only (INSERT + SELECT RLS only, no UPDATE/DELETE). `card_fingerprint` format: `player|year|set|cardNumber|parallel|grade|grader` (7 fields, lowercased, matches price_cache exactly).
- **Show Organizer Analytics Dashboard (session 2026-08-23)** — 📊 Analytics button per show card opens a per-show metrics panel: GMV, sell-through rate, active sellers, seller revenue table, **revenue/sell-through by table number**, top cards sold, seller participation, top searched players, zero-result searches, payment method mix, vs. previous show delta. Revenue-by-table (`_orgRenderTablePerformance`) is fed by `show_sellers.seller_id → table_number`, fetched directly rather than via the handle-keyed `shows{}.tables` cache, so organizers can see which tables actually earn their keep before pricing next show's tables. New `show_events` table logs buyer searches (`filterBuyer()`) and QR scans/show joins (`joinShow()`) fire-and-forget via `_logShowEvent()`. See "Show Organizer Analytics Dashboard" section above for full detail. **Requires the `show_events` DB migration** (see above) — degrades gracefully (shows '—') if not yet run.
- **Auto-Publish on Insert (session 2026-08-23)** — `_autoPublishCardToShow()` fire-and-forget helper wired into all four card-insertion paths (Add Card, Scan-to-Sell POS, bulk scan review, CSV/XLSX import), so cards added mid-show get a `show_inventory` row immediately instead of waiting for the organizer to re-run Publish Inventory. See "Auto-Publish on Insert" section above for full detail, including a deliberate implementation change from the original spec in `upsertCardsToDB()` (captures inserted IDs via `.select('id')` instead of a race-prone re-fetch-by-recency guess).
- **Log a Manual Sale (session 2026-08-24)** — "+ Log a Manual Sale" button in the seller Report tab opens a Sell-Drawer-styled modal for recording off-platform sales. Writes through the same three layers a platform sale does (`inventory`, `show_inventory` via `_autoPublishCardToShow()`, `show_floor_transactions` via a dedicated `recordManualSaleTransaction(card, showId)` wrapper — not `recordShowTransaction()`, since that reads `activeShowId` as a global and a manual sale can target a past show). New `show_floor_transactions.source` column (`'platform'`/`'manual'`/`'community_report'`/`'social_extract'`) tags provenance; MANUAL badge shown in the transaction log via `card._manualSale`. Optional photo capture (camera or library) calls `vision-scan.js` directly (same pattern as `posHandlePhoto()`) to auto-fill Player/Year/Set/Parallel/Grade/Grader before the seller confirms. See "Log a Manual Sale" section above. **Requires the `show_floor_transactions.source` DB migration** (see above).
- **Trading Card API integration (session 2026-08-18/19)** — `TRADING_CARD_API_KEY` went live; see "Trading Card API Integration" section above for full detail. `netlify/functions/tcapi.js` (generic proxy) + `tcapiGet()` helper. Add Card modal's old `#ac_search` free-text box replaced with a 4-step guided picker (player → set → card# → parallel) wired directly to the Player/Set/Card#/Parallel fields. Bulk scan review grid gained a background Trading Card API validation pass (VERIFYING/VERIFIED/UNVERIFIED badge per card, best-effort set/card#/parallel enrichment). Three real API constraints discovered, only the first two on the first pass — the third was found by reproducing a live UI failure end-to-end, not by re-reasoning about the first fix: (1) `filter[x]=` params are non-functional today (silently return the unfiltered collection) on both `/v1/cards` and `/v1/sets`; `trading-card-lookup.js`'s old `filter[name]` search was broken the same way, meaning `#ac_search` had been silently returning wrong results since the key went live — removing it fixed that exposure as a side effect. (2) `filter[player_id]` on `/v1/cards` is real and documented but too slow for interactive use (10s+, no fast alternative). (3) The plain `full_name=`/`name=` params only prefix-match a first-name token — a last-name token never prefix-matches at any length short of complete, and `/v1/sets?name=` has no partial matching at all — so player search reports a "still typing the last name" state instead of substituting an unrelated candidate list when a multi-word query comes up empty, and set search fetches+caches the whole 273-set catalog client-side instead of relying on the server to filter it. An earlier version of the player-search fix tried a first-word-only fallback, which silently showed unrelated players with nothing distinguishing them from real matches — worse than showing nothing, and cut once this was caught.
- **Trade Zone (session 2026-08-25)** — guest-friendly show-floor trading, fully standalone from the rest of the platform (`trade_zone_shows`/`traders`/`trade_posts`/`trades`/`share_events` never touch `inventory`/`shows`/`show_sellers`/`show_inventory`). Anonymous Supabase Auth for zero-friction guest identity, client-side photo resize + Storage upload, a live board (`trade-board.html`, Realtime `postgres_changes`) plus an interactive personal board in `trade-zone.html`, two-sided trade propose/confirm funneled entirely through `SECURITY DEFINER` RPCs (not direct table writes — see "Trade Zone" section above for why), a client-side Canvas-composited branded share graphic with consent-gated handle display and Web Share API integration, OG-tagged social previews via `netlify/functions/trade-og.js`, and a claim flow that upgrades the anonymous session in place via `supabase.auth.updateUser()` (same `auth.uid()`, zero data migration). Every RLS policy and RPC — including the security-critical paths (forged-post rejection, direct-`trades`-update rejection, non-party confirm rejection, consent-gated handle exposure, share-image URL folder validation) — was verified against a real local Postgres instance with a minimal Supabase-shape stub before shipping. **Requires the `supabase/migrations/20260825120000_trade_zone.sql` migration** (schema, storage buckets, RLS, RPCs) and enabling Anonymous Sign-Ins in the Supabase dashboard (Authentication → Providers → Anonymous).
- **Photo Scan & Card Fingerprinting (session 2026-08-27)** — new `netlify/functions/scan-card.js` (separate from `vision-scan.js` — its prompt distinguishes a graded slab's cert number from the card's own printed serial number, which the fingerprint depends on). Wired into Scan-to-Sell POS review and the Manual Sale modal's existing photo-capture buttons (not the literal Sell Drawer, which has no card-identity fields to autofill — see "Photo Scan & Card Fingerprinting" section above for that deviation). `computeCardFingerprint()` (cert+grader, or a SHA-256 composite fallback) + `checkDuplicateFingerprint()` (scoped to the seller's own inventory) flag a non-blocking "already in your inventory" warning. Low-confidence fields (<0.7) get a yellow `.scan-verify` border. Manual Sale modal gained a new Cert # field (`#mslCert`) it previously lacked. **Requires the `inventory.fingerprint`/`detected_confidence` DB migration** (see above) — degrades gracefully (no dupe warning, no error, on every insert/update path via `_isMissingScanColumnError()`'s retry-without-those-columns fallback — see "Resilience to a not-yet-run migration" under "The Drop" below) if not yet run.
- **"The Drop" — post-sale share card (session 2026-08-27)** — post-sale prompt bar (`sdConfirm()`/`confirmManualSale()`, gated by a `localStorage` opt-in preference set in the Profile modal) plus a 📤 button on every Report tab transaction row, both opening a share-card modal: a **required card photo step** (Take Photo/Choose from Library, client-side only) gates a three-style canvas renderer (Dark/Light/Minimal) that composites the photo into the card, an editable caption with a fixed CardShow-handle+hashtags footer appended after it, and copy/download/native-share actions. **Payment method is never drawn on the card image or included in the caption** — only price and venue. No new DB table or Storage bucket — fully client-side canvas compositing, matching `js/trade-share.js`'s conventions but duplicated rather than shared (no build step to share a module from). See "The Drop" section above for full detail.
- **Entrance signage PNG fixes (session 2026-08-28)** — the meta line (date · location) was drawn as a single unwrapped `fillText()`, so a long location silently ran past the canvas edge and got clipped; wrapped it the same way the show name above it already wraps, with the canvas height computed to match exactly. Also dropped the Cards/Sellers counts from entrance signage (PNG and live preview panel both, to stay consistent) — printed signage goes up before a show's inventory is even fully known; the Marketing tab keeps its own counts.
- **"Powered by CardShow" PNG branding (session 2026-08-28)** — see "'Powered by CardShow' PNG Branding" section above. Shared footer (logo + "Powered by CardShow" + getcardshow.com) added to entrance signage and both seller QR downloads via new `_loadCardShowLogo()`/`_drawCardShowFooter()`/`_downloadBrandedQrPng()` helpers. New asset: `assets/cardshow-logo-wordmark.png` (transparent background).
- **Multi-Day Shows & Transaction Dates (session 2026-08-31)** — Show creation modal replaces its single freeform date text field with Start Date / End Date inputs; a Date column added to the Report tab's transaction log; every sale (Sell Drawer and Log a Manual Sale) now stamps a `SoldDate`, with the Manual Sale modal's new Sale Date picker clamped to the selected show's date range for backdating within a multi-day show. See "Multi-Day Shows & Transaction Dates" section above. **Requires the `shows.start_date`/`shows.end_date` and `inventory.sold_date` DB migrations** (see above) — degrades gracefully (freeform date entry still works via the computed display string; Date column shows "—") if not yet run.
- **activeShowId resilience (session 2026-08-31)** — fixed two real bugs found investigating missing `show_floor_transactions` rows and sales disappearing from a show's Report: `sellerPublishToShow()`/`sellerRemoveFromShow()` ("Add My Cards"/"Remove" in My Shows) now actually write/delete the `show_inventory` row instead of only tagging `card._shows` in memory; and `activeShowId` — previously wiped to `null` by any page reload, silently breaking `show_floor_transactions` logging for every sale afterward — is now persisted to `localStorage` per seller and restored on login, with `recordShowTransaction()` also falling back to a card's own single-show membership when `activeShowId` is unset. See "activeShowId resilience" section above.
- **Comp pricing high-confidence-only gating (session 2026-09-03)** — Card Hedge/CardSight/
  PriceCharting each now suppress a low-confidence match entirely (falling through to the next
  source) rather than ever returning a best-guess comp price. See "High-confidence-only gating"
  under Comp Pricing above.
- **Trading Card API config update (session 2026-09-03)** — per-resource query builders
  (`_tcBuildCardsPath`/`_tcBuildSetsPath`/`_tcBuildPlayersPath`/`_tcBuildChecklistPath`) consolidate
  this app's six `/v1/cards`/`/v1/sets`/`/v1/players` call sites; new `TCAPI_KNOWN_LIMITATIONS`
  constant, `_tcNormalizeRelationshipLink()`, `getSetBrandDisplay()`, and `_tcFetchCardsForPlayer()`
  added as forward-looking infrastructure (mostly dead code today — see "Config update" under
  Trading Card API Integration above for exactly what's wired in vs. deliberately not).
- **Live Show Inventory Sync (session 2026-09-04)** — the in-app Buyer view and `show.html`
  now auto-update when a seller adds/edits/deletes a card or marks one sold mid-show, via a
  Supabase Realtime subscription with a 40s poll-timer fallback. See "Live Show Inventory Sync"
  section above for full detail, including a prerequisite embedded-join fix in
  `loadBuyerInventoryFromDB()` and a related stale-sold-card bug fixed alongside it.
  **Requires the `20260904120000_live_show_inventory_realtime.sql` migration** — degrades to
  poll-only (still functional, just up to 40s of lag instead of near-instant) if not yet run.
- **Seller Add Card cert scanner simplified to photo-only (session 2026-09-06)** — removed the
  manual "OR ENTER CERT NUMBER MANUALLY" grader dropdown/Cert #/Look-up UI and the entire
  BarcodeDetector/ZXing background barcode-scanning subsystem, since no PSA or CGC grading API
  license is provisioned and both paths could only ever 403. See "Cert Scanner — Photo-First
  Architecture" above for full detail. The scanner is now vision-only (Claude vision via
  `vision-scan.js`) and needs no grading API at all. `psa-lookup.js` is untouched — still used
  by Bulk Scan's `bsVerifyGrader()` verify buttons, a separate feature.
- **Export Inventory (session 2026-09-08)** — "⬇ Export Inventory" button in the seller's My
  Inventory toolbar, downloads live (non-sold) inventory as CSV or Excel in the same canonical
  column shape (`CS_FIELDS`) the CSV/XLSX importer already reads — round-trips back into
  CardShow with zero mapping, and hand-maps easily into Shopify/TCGplayer/Ludex/Flipwise's own
  import UIs. Fingerprint fields only, no comp-pricing data. See "Export Inventory" section
  above for full detail.
- **Mobile sidebar toggle moved into nav (session 2026-09-08)** — real seller feedback: the
  seller sidebar (My Shows/stats/QR) appeared to "disappear" on an iOS home-screen-saved
  ("Add to Home Screen") launch unless the phone was rotated to landscape. Not a rendering bug
  — a working mobile toggle already existed, it was just a scroll-away accordion header easy to
  miss with no browser chrome around it to cue a user toward hunting for controls. Moved
  `#sidebarToggle` into the sticky `<nav>` bar as a persistent icon button; also fixed its
  role-visibility to use the same proven JS `style.display` pattern every other role-gated nav
  element uses, replacing a CSS rule keyed on a `body.role-admin` class that was never actually
  applied anywhere in this codebase. See "Mobile sidebar toggle moved into nav" section above.
- **"Done" silently discarded staged comp prices (session 2026-09-08)** — real seller bug
  report: staging a comp price via "✓ Use $X" then clicking "Done" showed a toast but never
  actually changed the price. Root cause: "Done" only closed the modal (`closeCompResults()`)
  — it never checked for or applied staged-but-uncommitted changes; only the separate "Apply N
  price changes" button did. Fixed by making `closeCompResults()` apply any staged changes
  before closing, so Done/✕/click-outside all now save staged prices instead of silently
  discarding them. See "'Done' silently discarded staged prices" under Comp Pricing above.
- **Authorized Sellers search-to-add combobox (session 2026-09-12)** — Edit/Create Show
  modal's toggle-pill seller grid replaced with a type-to-filter combobox (chips, keyboard
  nav, 8-result cap). Same data source and saved field as before — see "Authorized Sellers
  — Search-to-Add Combobox" above for full detail.
- **Show Floor Phase 1 — table assignment in the combobox (session 2026-09-12)** — each
  Authorized Sellers chip now has an inline, editable table-number field with a soft
  (non-blocking) conflict indicator when two sellers share a number. Writes through the
  existing `show_sellers.table_number` column and `updateTableNumberInDB()` — no new
  schema. A public, unrestricted table finder was deliberately **not** added to
  `show.html` (would contradict its existing "revealed at the show" design) — the buyer
  in-app "Find a Table" tab already covers this. See "Show Floor Phase 1 — Table
  Assignment in the Combobox" above for full detail.
- **All Inventory tab removed (session 2026-09-12)** — admin dashboard's `📋 All Inventory`
  tab and its admin-only filter bar removed at user request; the underlying inventory table
  is shared with the seller's own "My Inventory" tab and was untouched. Two unguarded
  `getElementById('adminFilterBar')` crash bugs in `loginAsSeller()`/`signOut()` were caught
  and fixed in the process. See "All Inventory Tab Removed" above for full detail.
- **Show Floor Phase 2 — visual floor map (session 2026-09-12)** — organizers upload a venue
  image and click-to-arm-then-place each tabled seller on it (`🗺️ Floor Map` button per show
  card); buyers get a List/Map toggle on the existing in-app "Find a Table" tab, shown only
  once a floor plan and at least one placed marker exist. Writes to new `show_sellers.x_pct`/
  `y_pct` and `shows.floor_plan_url` columns — no new tables. Requires the
  `floor-plans` Storage bucket + policies (see below). See "Show Floor Phase 2 — Visual Floor
  Map" above for full detail, including a real `hidden`-attribute-vs-CSS cascade bug caught by
  testing.
- **Floor plan upload failure fix (session 2026-09-12)** — real production bug: uploading a
  floor plan always failed with a generic "Upload Failed — check your connection" toast. Root
  cause was a missing `storage.objects` RLS policy — a "Public" bucket only makes reads public,
  not uploads. New `supabase/migrations/20260912120000_floor_plans_storage.sql` creates the
  bucket and its read/insert/update policies in one script (replacing the old manual-bucket-
  only instruction); the upload error toast now also surfaces the real Supabase error message
  instead of a hardcoded string. See "Floor plan upload failure — missing storage RLS policy"
  above for full detail.
- **Show Floor Phase 3 — engagement heatmap (session 2026-09-13)** — read-only Scans/GMV/GMV-
  per-Scan heatmap inside the Organizer Analytics Dashboard, built on Phase 2's table positions.
  Required building genuinely new infrastructure the spec assumed already existed: per-seller QR
  scan logging (`_logSellerQrScan()` in seller-browse.html, a new `qr_scan_seller` event type
  carrying `seller_id` inside `show_events.event_data` jsonb — no migration needed). See "Show
  Floor Phase 3 — Engagement Heatmap" above for full detail, including a documented GMV-source
  discrepancy risk between this heatmap and the dashboard's own headline GMV KPI.
- **Show QR Engagement — scans + unique visitors (session 2026-09-13)** — new "Show QR
  Engagement" card in the Organizer Analytics Dashboard shows total scans and unique visitors
  for the entrance-signage QR, plus a shortcut to the existing branded Signage download. The
  build spec assumed a Netlify redirect function, three new `show_events` columns, and a second
  vendored QR library, none of which exist or were needed — this app's entrance QR already
  deep-links into `app.html?code=...` and already logs scans via the existing `joinShow()` →
  `_logShowEvent('qr_scan', ...)` path. The only real gap was unique-visitor dedup, added via a
  `localStorage`-persisted visitor id carried in the existing `event_data` jsonb column — no
  migration, no new library. See "Show QR Engagement — Scans + Unique Visitors" above for full
  detail on why each piece of the original spec was or wasn't built.
- **Trading Card API player search fix (session 2026-09-14)** — `_tcBuildPlayersPath()` switched
  from the old bare `full_name=`/`last_name=` params to `filter[full_name]=like:`/
  `filter[last_name]=like:`, which the API team fixed to do a real prefix/substring match;
  `_tcSearchPlayers()`'s `stillTyping` "finish the last name to match" fallback is removed since
  the gap it worked around no longer exists. `TCAPI_KNOWN_LIMITATIONS.lastNameSearchBroken`,
  `.brandFilterUnavailable`, and `.relationshipLinksMissingV1Prefix` all flipped to `false` (two
  of the three have no UI surface in this app yet, so those two are documentation-accuracy
  updates rather than behavior changes). See "API fixes: last-name search, brand/manufacturer
  filters, relationship links, published-only data (session 2026-09-14)" above for the full
  update, including an operational caveat about `/v1/players` currently serving a stale
  2026-09-07 snapshot while the API's visibility-flag rebuild job is being fixed.
- **removeShowSellerFromDB() cleans up show_inventory on deauthorization (session 2026-09-19)**
  — real bug: a seller removed from a show's Authorized Sellers list kept showing their
  published cards in the show marketing page and buyer view, since the removal only ever
  deleted the `show_sellers` row and never the corresponding `show_inventory` rows. Fixed to
  delete the seller's `show_inventory` rows for that show alongside the authorization row —
  the organizer-side counterpart to `sellerRemoveFromShow()`'s existing seller-side cleanup.
  See "removeShowSellerFromDB() — clean up show_inventory on deauthorization" above, including
  a one-off SQL cleanup query for rows orphaned before this fix shipped.
- **Cert scanner mobile viewfinder enlarged + de-cropped (session 2026-09-19)** — real seller
  feedback: the single-card scan camera preview "stays the same size no matter what" and looked
  zoomed in for a graded-card sticker rather than a whole card. Fixed two compounding issues:
  `object-fit: cover` on `#scannerVideo` was cropping the on-screen preview to fill a fixed box
  even though the actual captured photo (`scanTakePhoto()`'s `drawImage()`) already used the
  full camera frame — switched to `object-fit: contain` so the preview is never cropped tighter
  than what's actually captured; and the viewfinder itself had no responsive sizing at all —
  added a `@media (max-width:767px)` rule that widens it to `96vw` and switches to a taller
  `3/4` aspect ratio (from `4/3`), roughly doubling the visible preview height on a typical
  phone. Desktop sizing unchanged. See "Mobile viewfinder too small / cropped" above.
- **Card edit/add modal opened off-screen at scroll depth (session 2026-09-19)** — real seller
  feedback: editing a card after scrolling down a long inventory table opened the modal at the
  top of the page, off-screen, forcing a manual scroll up. Root cause: `.card-edit-overlay`
  (shared by `#addCardOverlay` and `#cardEditOverlay`) was the one overlay in this app still
  using `position: absolute` instead of `position: fixed` — pinned to the top of the page's
  document flow rather than the current viewport. Fixed by switching it to `position: fixed`,
  matching every other overlay class in the app. See "Card edit/add modal opened off-screen at
  scroll depth" above.
- **Edit Card modal split into two columns on mobile (session 2026-09-19)** — real seller
  feedback: on mobile the modal rendered as a cramped, truncated form column on the left and a
  separate Save/Cancel/Delete button column on the right. Root cause: a stray extra `</div>` in
  the Asking Price field group closed `.modal-body` one field group early, which cascaded into
  `.modal-actions` ending up as a flexbox sibling of `.card-edit-modal` instead of nested inside
  it — `.card-edit-overlay`'s default `flex-direction: row` then laid the two out side by side.
  Fixed by removing the stray closing tag; no other changes needed. See "Edit Card modal split
  into two side-by-side columns on mobile" above.
- **Inventory Template Vendor Feedback — grader coverage, Serial Number / Print Run Size,
  Features (session 2026-09-23)** — fixed a real silent data-corruption bug where
  `validateAndNormalizeCard()` coerced any grader not in a hardcoded 4-item list to `'PSA'`
  on every load/import (a GMA/HGA/TAG/Arena Club card was being mislabeled as PSA-graded, not
  just failing a clean import); expanded grading-company coverage to 8 known graders plus a
  free-text "Other…" path across all six grader dropdowns in the app; added `Serial Number`/
  `Print Run Size` as fields separate from the overloaded `Number`/Card # field; added a
  fixed-vocabulary `Features` multi-select (RC/Auto/Relic/Patch/Refractor/1st Edition/Short
  Print) stored as `text[]`, replacing a low-confidence Auto/RC-into-Parallel/Variant import
  mapping. All three new fields round-trip through Add Card, Edit Card, CSV/XLSX import, CSV/
  XLSX export, and the downloadable template (rebuilt, not hand-edited). See "Inventory
  Template Vendor Feedback" above for full detail. **Requires the `serial_number`/
  `print_run_size`/`features` DB migration** (see above) — degrades gracefully (fields don't
  persist across reload) if not yet run.
- **Category / Subcategory Taxonomy (session 2026-09-23)** — real structured `category`/
  `subcategory` fields (Sports > sport, TCG > game, Non-Sport > franchise), now the source of
  truth ahead of the existing `detectSport()`/`detectCardSport()` heuristics for any card that
  has them set. Fixed a real bug found while reading `comp-lookup.js` before touching
  `detectCardSport()`: every non-Pokémon TCG keyword match (Magic, Yu-Gi-Oh, Lorcana, One
  Piece, Digimon) was returning the hardcoded string `'Pokemon'`, mislabeling those sales in
  the immutable `show_floor_transactions` ledger. Cascading Category/Subcategory dropdowns in
  Add Card and Edit Card (all item types, not just single cards), CSV/XLSX import recognition
  (an explicit `Sport` column no longer discarded on import) with Category inferred from
  Subcategory where it matches the shared vocabulary, export round-trip, and a rebuilt
  downloadable template (flat Category dropdown, free-text Subcategory with a reference list
  in the Column Guide). Legacy `sport` column deprecated in place, not dropped, with a
  documented (not auto-run) backfill migration. See "Category / Subcategory Taxonomy" above
  for full detail, including what the build spec asked for that doesn't apply to this app's
  actual architecture and wasn't built. **Requires the `category`/`subcategory` DB migration**
  on both `inventory` and `show_floor_transactions` (see above) — degrades gracefully if not
  yet run. Buyer-facing filtering and organizer analytics by category are deliberately not
  built this session — flagged as the natural fast-follow once this data exists.
- **Fixed buyer view rendering blank on every load (session 2026-09-24)** — real production bug,
  already live on `main` (introduced by PR #60/`23282e4`'s Edit Card modal 2-column fix, which
  removed a `</div>` that was incidentally the only thing keeping the whole document's tag count
  balanced): `#view-seller` never closed, so every element declared after it in source — the
  buyer view included — got parsed as `#view-seller`'s own descendant and stayed invisible
  behind its `display:none`. The buyer grid was building correctly in memory the entire time,
  just never visible. Fixed by adding back one `</div>` at the correct location (closing
  `#view-seller` for real, without reintroducing the original 2-column bug). See "Follow-up:
  that same fix left `#view-seller` unclosed" above for the full bisection and root-cause trace.
- **Buyer-Facing Category / Subcategory Filter (session 2026-09-24)** — the fast-follow flagged
  in the original Category/Subcategory Taxonomy session. Lets a buyer narrow to Sports/TCG/
  Non-Sport then drill into the specific sport/game/franchise actually present, across all
  three buyer-facing surfaces (`app.html`'s Browse tab, `show.html`'s two-tier chip drill-down,
  `seller-browse.html`'s storefront filter bar). Found and fixed a real gap first: `show.html`
  and `seller-browse.html` had zero category/subcategory awareness at all (no DB fetch columns,
  no `detectSport()` check, no vocabulary) — only `app.html` had been updated in the original
  taxonomy session. See "Buyer-Facing Category / Subcategory Filter" above for full detail,
  including the missing-column SELECT-retry fix needed for `app.html`/`show.html`'s DB fetches
  and headless-browser verification across all three surfaces.

- **Trust Check via GTCR — Phases 1, 3, 4 (session 2026-09-25)** — stolen/lost cert lookup on
  insert + re-check on publish (fails open), flag/dispute UI, consent-evidence log, and
  consent-gated registration (reworked 2026-09-30 to register while the seller owns the card; see
  Phase 4) + deregister on sale/delete/revoke. Registration opt-in launched to all sellers
  2026-10-28 (`GTCR_CONSENT_UI_LAUNCHED=true`, `GTCR_REGISTRATION_ENABLED=true` in production).
  Transfer-on-resale (Phase 5) not built — open decision. See "Trust Check via GTCR".
- **GTCR registration lifecycle merged to main (PR #65, session 2026-10-26)** — Option A
  registration (register while owned, remove on sale/delete/flag/opt-out), consent tied to the
  current consent wording, 24h clean Trust Check before registering, removals on any device, and a
  post-removal Trust Check. Testing showed GTCR's site keeps listing removed registrations as
  active; raised with GTCR, still open. See "Trust Check via GTCR".
- **GTCR registration launched to all sellers (PR #79, session 2026-10-28)** — `GTCR_CONSENT_UI_LAUNCHED`
  set to `true` after `GTCR_REGISTRATION_ENABLED=true` went into production. Launched ahead of legal
  review of the opt-in copy, pricing, and GTCR's removed-registration fix. Rollback steps are in
  "Trust Check via GTCR" → Status.
- **Buyer GTCR badge (PR #81, session 2026-11-01)** — "✓ GTCR CLEAR" pill and "No stolen or lost report"
  row in the buyer card modal (app.html, seller-browse.html), from a clean Trust Check in the last
  7 days. Uses the `20261101120000_gtcr_buyer_badge.sql` migration (run in production 2026-11-01).
  See "Buyer GTCR badge".
- **GTCR daily recheck (PR #81, session 2026-11-01)** — hourly scheduled function re-checks every unsold
  graded card about once a day, so the buyer badge doesn't expire. Uses
  `20261102120000_gtcr_daily_recheck.sql` (run in production 2026-11-01). Buyer live sync also
  debounces refreshes by 1.5s now. See "Daily recheck".
- **GTCR in the onboarding tour and Feature guide (PR #80, session 2026-10-29)** — new tour screen
  (step 5 of 6) and a "Protect your cards (GTCR)" Feature guide section. See "Seller Onboarding
  Tour + Help Menu".
- **Instagram Social Ingest, Phase 2 (session 2026-11-02)** — Social Sales tab gains Tagged /
  Story mentions / Watchlist views, a confidence badge, poster + Instagram link on review cards,
  "Not a sale", a GTCR block at approval, `featured_dealers` on approval, and a read-only reviewer
  role for Meta's App Review. **Requires `20261104120000_social_reviewer_role.sql`.** See "Phase 2"
  under "Instagram Social Ingest".
- **Instagram Social Ingest, Phases 0–1 (session 2026-11-01, merged with PR #83)** — shared Meta
  Graph client, a 3-hourly collector for posts that tag @cardshow.io feeding the v2 social pipeline,
  and a weekly deleted-post check. PR #83 also merged #74 (v2 social pipeline). **Requires
  `20261103120000_ig_social_ingest.sql`** (after the v1 and v2 social migrations).
  See "Instagram Social Ingest".
- **Social Sale Ingestion v2 (session 2026-10-12)** — upgrade migration plus code alignment with the
  rest of the schema: `player`/`year`/`parallel` column names, text grades, a fingerprint copied
  from `show_floor_transactions`, category/subcategory/card_title, admin read access, the
  `filtered_out` discovery funnel, and a database-enforced hashtag slot cap. See "v2 upgrade"
  under "Social Sale Ingestion". **Requires `20261012140000_social_sales_v2.sql`.**
- **Social Sale Ingestion, Phase 1 (session 2026-10-12)** — admin "📥 Social Sales" tab: manual
  intake of public sale posts (screenshots, optional link), Claude extraction, PSA cert check,
  show matching, dedup, and a keyboard-driven review queue writing to a new `social_sales` table
  (not `show_floor_transactions`). Hashtag registry, watchlist and slot planner built; Instagram/X
  polling not built yet. See "Social Sale Ingestion". **Requires the
  `20261012120000_social_sales_v1.sql` migration and `SOCIAL_PIPELINE_SECRET`.**
- **XLSX import grade-column fix (session 2026-10-02)** — columns blank in the first data row
  (Grade/Grader/Cert # on a raw card) were dropped for the whole XLSX file, so graded cards
  imported as Raw. `readXLSX()`/`openMapper()` now keep every column; a re-upload repairs the
  raw cards in place via a raw-twin match in `loadInventory()`. See "XLSX Import Dropped Grade
  Columns".

- **Show Directory (session 2026-10-27)** — the platform owner lists which shows sellers can join,
  edits their structured details, merges duplicates and handles seller show requests. See "Show
  Directory".
- **Seller self-join (session 2026-10-27)** — sellers add themselves to a show with
  "+ Join a show"; organizers see a "joined themselves" tag and can switch it off per show;
  Show Mode requires joining first. See "Seller Self-Join".

- **Cost Tracking & Stock Codes, Phase 1 (session 2026-11-14)** — private cost per card, stock
  codes (S/R/B/L or custom) with code search and "Assign codes", profit on Sell Drawer / Manual Sale /
  Show Mode sales, "Add cost" after a sale. See "Cost Tracking & Stock Codes". **Requires
  `20261114120000_cost_tracking.sql`.** Phase 2's quick-sale bar shipped as the Show Mode quick bar and its
  import as Show Home's "Import show log"; lot cost split and Phase 3 (P&L) not built.
- **PR #86 merged to main (2026-11-19, merge commit `f4cddb9`)** — Cost Tracking Phase 1, Snap & Sell Phase 1,
  Trades + Show Home Phases 1–4 and the quick bar, all live on production after the Netlify deploy. Its
  migrations must already be run in this order: cost_tracking → snap_sell → trades_show_home → show_home →
  show_log_import → trade_logging (the last three confirmed run 2026-11-19). Never re-run snap_sell after
  trades_show_home (it would put back the old ledger trigger). After the deploy, check that Netlify lists
  the hourly `close-show-snapshots` function, and test one Snap & Sell sale, one trade + undo and one
  quick-bar sale on a phone. The PR description only covers Phase 1 of each feature.
- **Snap & Sell, Phase 1 (session 2026-11-15)** — photo of the items + photo of the payment + the
  total, saved on the phone in well under a second and synced later; "Needs details" to add the
  cards afterward. Organizer Analytics GMV now reads the ledger. See "Snap & Sell". **Requires
  `20261115120000_snap_sell.sql`.** Phases 2 (background AI identification, buyer-search hold) and 3
  (full inbox, item costs, payment-photo retention) not built.
- **Trades + Show Home, Phase 1 (session 2026-11-18)** — data model and the `dealer_show_report()`
  metrics engine, checked against TitoCollects' Nov 7 Show Report (every number matches). Trades live
  in an owner-only table, never on the shared ledger. No UI yet. See "Trades + Show Home". **Requires
  `20261118120000_trades_show_home.sql`.** Phases 2–4 followed (below).
- **Trades + Show Home, Phase 2 (session 2026-11-19)** — seller "📈 Shows" tab: show list with P/L per
  show and all-time, Show Home (KPIs, donuts, trades vs cash, what came in / on hand, inventory start vs
  end, every card out, data-quality links, CSV), private shows, show_start / show_end / baseline
  snapshots with an hourly closer. **Requires `20261119120000_show_home.sql`**
  (run in production 2026-11-19).
- **Trades + Show Home, Phase 3 (session 2026-11-20)** — "Import show log" on Show Home: CSV, Excel or a
  table pasted from Claude → review (errors in red, estimated values in amber, a balance line per trade)
  → one all-or-nothing import, deduped per row. Cards that came in are new "Needs details" cards, not
  published until edited. **Requires `20261120120000_show_log_import.sql`** (run in production 2026-11-19).
- **Trades + Show Home, Phase 4 — trade screen (session 2026-11-21)** — Show Mode "Log a trade or buy": cards
  out by stock code or name, cards in by title, cash either way, balance bar with a one-tap fix, saved
  offline first. Undo from the toast or Recent, or from Show Home (plus Edit values). Classic Report and
  "Sold today" no longer count traded cards as revenue. **Requires `20261121120000_trade_logging.sql`** (run in production 2026-11-19).
- **Quick bar (session 2026-11-21)** — one line on the Show Mode home: `S12 120` sells, `lot 120` saves a Snap & Sell
  lot, `T S12 for wemby psa 10 +20` trades, `B 50 charizard psa 9` buys; live preview, Undo toast, offline.
  No migration. See "Quick bar" under "Trades + Show Home".
- **Snap & Log, A1–A3 + A7 (session 2026-11-29)** — Snap & Sell's capture screen became one capture for a sale, buy or
  trade: four photo slots (cards out, money out, cards in, money in), type worked out from the photos, "You got" /
  "You paid", a note. Trades and buys never touch the ledger; they're finished on the trade screen from Needs details
  (record_trade with the capture's id). Card identification and note parsing (A4) and the AI-filled resolve (A5) wait
  for Tito's field test. See "Snap & Log". **Requires `20261217120000_snap_log.sql`.**
- **Seller MCP Phase 4 (session 2026-11-30)** — assistants log trades and buys (`log_trade`, new scope `trades:write`), work the
  Snap & Log Needs details inbox (`list_captures`, `get_capture`, `resolve_sale_capture`, `set_capture_type`) and read a show's
  results (`get_show_report`). **Requires `20261218120000_mcp_seller_phase4.sql`.** See "Phase 4" under "Seller MCP server".
- **Seller MCP Phase 4 merged to main (2026-11-30, commit `cf11e8a`, fast-forward, no PR)** — live after the Netlify deploy.
  To switch on: run `20261218120000_mcp_seller_phase4.sql` (after snap_log; check query returns 7), reconnect Claude and tick
  "Log trades and buys" (existing connections don't have `trades:write`), then try one trade from chat and finish one Snap & Log
  capture through Claude. Until the migration runs, the six new tools answer "CardShow is unavailable right now".
- **PR #111 merged to main (2026-11-30, merge commit `cee4073`)** — Snap & Log A1–A3 + A7 live on production after the
  Netlify deploy. Merged with a git merge commit pushed to main (the repo moved to CardShow/cardshow and the session
  couldn't reach it through the GitHub API). Run `20261217120000_snap_log.sql` before dealers use it (never re-run
  snap_sell after it). After the deploy, save one sale and one trade from Snap & Log on a phone and finish the trade
  from Needs details.
- **PR #106 merged to main (2026-12-01, merge commit `396e091`)** — Seller Dashboard v2 (all 8 phases, on for every
  seller), the Marketplace page's Price vs market card, PriceCharting switched off for comps (Card Hedge + CardSight only),
  Validate Sport on CardSight, and the Trading Card API fallback in the bulk-scan name check. Before merging, `main` was
  merged into the branch (`0403912`): the only conflict was the `<script>` tags in app.html (both sides kept:
  cost-tracking + seller-shell from the branch, snap-sell + connected-assistants from main), and the v2 shell's labels
  were renamed to Snap & Log. Browser tests weren't re-run on the merged code (this session couldn't start a local
  server). Production checked after the deploy: app.html loads `seller-shell.js?v=20261201b` and
  `marketplace-dealer.js?v=20261201a`, both byte-identical to `main`; `sport-validation` answers from CardSight
  (1992 Donruss Lofton → Baseball); `card-correction` answers. Its CardSight match for "Cam Abrams, 2025 Bowman Chrome
  BCP-23" came back as **Dylan Crews** (medium confidence, gets the "please verify" note); not checked against the real card.

- **CardShow Marketplace, Phase 0 data model (session 2026-11-20)** — listing columns on `inventory`,
  reservations and an event log, and the only functions allowed to change a listing's status
  (publish / delist / reserve / release / mark sold / expire). Database only, no UI. 28 checks plus a
  two-buyer race test. **Requires `20261122120000_marketplace_listings.sql`.** See "CardShow Marketplace".

### Tier 1 — Ship before beta show
- **Tighten RLS policies** (urgent, high complexity) — `inventory`, `show_inventory`, `show_sellers` done 2026-11-20; `sellers` done; `shows` done 2026-11-20
- ~~**eBay comp lookup at card entry**~~ — replaced by PriceCharting + TCG API comp check (see Comp Pricing section)

### Tier 2 — First show retrospective
- ~~**Sprint 2 vision scan**~~ — shipped
- ~~**Sprint 3 live card DB autocomplete**~~ — shipped (see Shipped section above)
- Card Ladder API integration (high complexity) — partnership outreach needed, no public API
- Quick mark-sold button (low complexity)
- Price refresh before show (medium complexity)
- Per-show card selection toggle (medium complexity)
- Post-show summary for sellers (low complexity)
- ~~Show page from DB — removes 50-card hash cap~~ — shipped (see "Short show links")

### Tier 3 — Growth and monetisation
- **eBay integration (marketplace backlog, 2026-12-08)**: eBay comps, cross-listing to eBay, and two-way delisting (sold on eBay → off CardShow, sold on CardShow → off eBay). Plan, keys and open decisions in `docs/ebay-integration-plan.md` (expands Phase 5 of `docs/marketplace-plan-v3.md`). Not started.
- Want list / saved cards for buyers
- Dealer-to-dealer transfer (QR handoff)
- Stripe billing ($49/show organizer tier)
- Offer system (buyer broadcasts want to all sellers)
- ~~**Organizer analytics dashboard**~~ — shipped (see Shipped section above)

### Tier 4 — Long game
- TCDB card database integration (3M+ card autocomplete)
- Multi-show inventory search for buyers (requires show page from DB first)

### Immediate actions outside the platform
- Beta test at organizer's next show — respond with concrete proposal
- Card Ladder partnership outreach — co-marketing deal for comp data access

## Landing Page Consolidation (session 2026-10-08)
`index.html` was rebuilt around the current feature set and cut from ~2,670 to ~2,290 lines.
The As Seen At section (`#social-proof`) was left exactly as it was.

**Section order now:** Hero → marquee → The Problem → Which One Is You? → How It Works →
For Buyers (`#buyers`) → For Sellers · ShowVision (`#sellers`) → For Sellers · Price & Sell →
Every Category (`#tcg`) → Import + template → For Organizers (`#organizers`) → Show floor
record → Try It Now → As Seen At → Final CTA → footer. The hero pills and nav CTAs
were replaced on 2026-10-16; see "Landing Page CTA Streamlining" below.

**Merged or removed:** the three-column "One Platform, Three Audiences" block (it repeated
Which One Is You?), the stats strip, the standalone Table Numbers, Seller Profile, Shareable
Show Page and QR sections (folded into the Buyers, Sellers and Organizers sections), two of
the four inline CTAs, and the separate Integrations and Template sections (now one). Their
CSS (`.triptych*`, `.panel-*`, `.stat-*`, `.qr-section`, `.qr-mock`) and the QR demo canvas
script were removed.

**Stale claims fixed:** barcode cert scanning (removed from the app 2026-09-06), "comps from
eBay" (comps come from Card Hedge, CardSight and PriceCharting, high-confidence only), the
admin "All Inventory" tab (removed 2026-09-12), and the `show.html#…` hash link (now
`?id=`).

**Newly covered:** bulk case scan, guided search, the GTCR lost/stolen check, the
+ Sell / Add menu, manual sales, multi-day sale dates, share cards, export, category and
subcategory filters, 8 graders plus "Other", serial number/print run/features, live
inventory sync, Find a Table plus floor map, organizer floor map, analytics, heatmap, and QR
engagement.

**Also fixed:** the page scrolled sideways on phones. `.final-cta` now has
`overflow: hidden` (its 800px glow overflowed), and the footer stacks at ≤600px.

## Landing Page: Marketplace Coming Soon (session 2026-11-23)
`index.html` now opens with a "CardShow Marketplace · Coming soon" section (`.mk-hero`, `#marketplace`): headline
"The show that never stops.", four tags (the last, "Every slab theft-checked", outlined; never "verified", see GTCR),
and a "Get notified" email form. The old hero follows it as a regular section (`.hero.hero--secondary`, its headline
an `<h2>`, no scroll hint); every section below is unchanged.
- **Form:** posts `{email, company}` to `netlify/functions/marketplace-waitlist.js`, which validates the email and marks
  the Loops contact with the custom boolean field **`marketplaceWaitlist = true`** (created in Loops 2026-11-23). The waitlist
  is the audience filtered on that field. New email: `POST contacts/create` with `source: marketplace-waitlist` + the field.
  Existing contact (409 / "already"): `PUT contacts/update` with only the field, so its `source` and `userGroup` (Seller /
  Organizer roles) are kept. `userGroup` is never set by the form.
  `company` is a hidden honeypot: filled → `{ok:true}`, nothing saved. Needs `LOOPS_API_KEY` (already set for hold emails).
  States: "Adding you...", success text replaces the form, error text; all in an `aria-live` region. No rate limit.
- **Styles:** the new section uses `--accent` (added to `:root`, same gold) and `--mk-body` `#aab2cc` (the page's
  `--muted` fails 4.5:1 on the background). Desktop (≥768px) shows a CSS phone mockup with placeholder values.
- **Head:** title "CardShow Marketplace | Coming Soon", description, `og:` and `twitter:` tags (no og:image yet).
- **Mobile sticky bar** shows once the marketplace section is off screen, hidden while the old hero or final CTA is on screen.
- Copy rules for this section: no em dashes, no emoji, no "repacker", no fees / pricing / pilot / launch dates.
- **Tests:** `tests/show-mode/marketplace-waitlist.test.mjs` (18 checks, Loops stubbed).
- **Opened 2026-12-09:** the badge reads "Now open" and the form is a card search (GET `/search?q=…`) with links to `/search`
  ("Browse every card for sale") and `/shows`. The waitlist script was removed from the page; `marketplace-waitlist.js` and its
  test stay (nothing calls it now). Title / description no longer say "Coming soon".

## Landing Page CTA Streamlining (session 2026-10-16)
Mobile feedback: the top of `index.html` showed four competing buttons. Open Demo and Start for
Free both went to `/app` under different names. Get in Touch (a `mailto:`) had the gold
primary style. Start for Free landed on a **Sign In** form. Returning sellers had no "Sign in"
link at all.

**One meaning per CTA type now:**
- **Gold button = "Get started — it's free"** → `/app?signup=1`. Used in the hero, inline CTA 1,
  the Try It Now seller panel, the final CTA, the mobile sticky bar, and the desktop nav.
- **Text link = "Just browsing? See a live show"** → `/app?buyer=1`. Used in the hero and the final
  CTA. The Which One Is You? buyer card and the Try It Now buyer panel (outline button) go to the
  same place.
- **"Sign in"** → `/app`. Shown in the nav, the sticky bar, and the footer (replaces "Demo").
- **Organizers** keep "Request Organizer Access" / "Get in touch" (`mailto:`), inside the
  organizer sections only.

**Removed:** the nav's Open Demo and Get in Touch buttons, the hero's See How It Works button and
its four audience pills (plus their `.hero-pills`/`.pill*` CSS), inline CTA 2, the organizer
panel's Open Demo button, and the final CTA's Browse a Seller button.

**Mobile (≤600px):** the nav shows only "Sign in" (`.nav-get-started` is hidden). A sticky bar
(`#mobileCtaBar`) with Sign in plus the gold button slides up once the hero leaves the screen,
and hides again while `.final-cta` is on screen. Both are driven by IntersectionObservers in the
page script. `body > footer` gets bottom padding so the bar never covers the footer links.

**app.html entry params** (handled in the init block just before the `?code=` show deep link,
skipped when `code` is present):
- `?signup=1` switches the auth box to sign-up mode (`toggleAuthMode()`).
- `?buyer=1` calls `enterAsBuyer()`.

Both clear the query string with `history.replaceState`. Netlify's `/app → /app.html 200`
rewrite keeps the query string.

## Social Proof Section (#social-proof)
Location: index.html, between the CSV-format stat row and the Final CTA / footer.
Purpose: Grows over time as CardShow gets press, show partnerships, and industry features.

Current entries (as of September 2026):
- Certified Trading Card Association (CTCA) — official partner, featured badge + logo tile,
  added September 2026. `assets/ctca-partnership.jpg` is a cropped/compressed version of
  CTCA's own promo banner (sourced from https://ctca.wildapricot.org/resources/Pictures/
  file_00000000fa2c820cb2472d0175d22c2c.png) — cropped to a portrait aspect centered on the
  shield emblem (the source is a wide landscape banner; the `.sp-featured-img` slot expects
  ~0.8 aspect like `enter-the-inferno-promo.png`, so used as-is it would render as an
  illegible 140×56px sliver) and converted PNG→JPEG (original was ~3.4MB with a fully-opaque
  alpha channel — no transparency in use, so JPEG at quality 88 loses nothing visible while
  cutting the file to ~250KB). Featured card copy — tagline "Safer. Smarter. Stronger.",
  "Hobby United", "Established 2025" — is quoted directly from the source banner and CTCA's
  own site (thectca.org); the mission-statement sentence in `.sp-featured-body` paraphrases
  thectca.org's own self-description. Enter the Inferno demoted from featured badge to
  logo-tile-only per this section's own documented process below.
- West Coast Hobby Expo — featured sponsor, second featured badge + logo tile, added
  September 2026. `assets/wche-partnership.jpg` is a compressed copy of the show's own
  Instagram profile logo (already a clean 1080×1080 square on black — no cropping needed,
  just resized to 800×800 and re-encoded at quality 88 to cut ~121KB down to ~91KB). Body
  copy states CardShow was a featured sponsor and the platform was live on the show floor
  August 29-30, 2026 at the Lakewood Center Mall in Lakewood, CA, per what the user reported
  directly (no independently-verifiable source page for this one, unlike CTCA — the user is
  the primary source for their own company's sponsorships). This is CardShow's **second**
  featured badge — the section's original single-badge assumption (`.sp-featured-card`
  singular) no longer holds; CTCA, WCHE, and Enter the Inferno now render as **three** stacked
  `.sp-featured-card` blocks in the same `#social-proof` section.
- Enter the Inferno pitch competition, NSCC 2026 — restored as a third featured badge (plus its
  existing logo tile) per explicit user request, September 2026, after having been demoted to
  logo-tile-only earlier in the same session to make room for CTCA. Stacked third, below CTCA
  and West Coast Hobby Expo. Content unchanged from its original featured-badge copy (Hobby
  Tech Pitch Competition, NSCC 2026, Dr. James Beckett/Scott Lock/Jeremy Lee judges) — still
  uses `assets/enter-the-inferno-promo.png`, which was never removed from the repo.
- Global Trading Card Registry (GTCR) — integration partner, featured badge + logo tile, added
  October 2026. Stacked second, right after CTCA (CTCA runs the GTCR). `assets/gtcr-logo.png` is
  the user-supplied seal, trimmed and kept as a transparent PNG (~87KB), and uses
  `.sp-featured-img--logo`. Tagline "Register. Verify. Protect. Transfer." comes from thegtcr.com.
  The body copy, as the user asked for it, says vendors can register graded cards with the GTCR
  when adding them to inventory, and are alerted about lost/stolen cards. **The second claim is
  live (Trust Check, see "Trust Check via GTCR"). The first is live too since 2026-10-28,
  for sellers who opt in:** with consent, graded cards are registered while the seller owns them
  (on add, import or opt-in) and removed on sale or delete.
- The Monster Collectibles Show — featured sponsor, featured badge + logo tile, added October
  2026. Stacked third (after CTCA and GTCR, before West Coast Hobby Expo) as the newest sponsorship.
  `assets/monster-show-logo.png` is the show's own logo, trimmed to its content and kept as a
  transparent PNG (palette-quantized, ~118KB) so it sits directly on the dark card. The source
  has a transparent background, and a JPEG would put it in a white box. Its `<img>` adds
  `.sp-featured-img--logo` (`object-fit: contain`, vertically centered) so the non-square logo
  isn't cropped. Copy comes from monstershowusa.com: Cal Expo, Sacramento, CA, October 9-11,
  2026, 300+ vendor tables, 10,000+ expected attendees, sports cards/Pokémon/TCG/comics/coins/
  toys/memorabilia. "Featured sponsor, live on the show floor all weekend" is per the user, the
  same sourcing as WCHE. **The copy is in present tense ("is a featured sponsor"). Switch it to
  past tense after the show ends Oct 11.**
- The National Sports Collectors Convention (logo tile)
- InfernoRed Technology (logo tile)
- Sports Cards Live / Jeremy Lee (logo tile)

To add a new entry:
1. Add a `<div class="sp-logo-tile">` block to `.sp-logo-strip` in index.html
2. If the partner has a logo PNG, use an `<img>` tag inside the tile instead of `.sp-tile-name` text
3. Update this CLAUDE.md entry with the new partner and date added

Featured badge: update `.sp-featured-card` content when a more prominent featured event
supersedes Enter the Inferno (e.g., a major press feature or named partnership). Keep
Enter the Inferno as a logo tile even after the featured badge is updated.

`.sp-featured-img` references `/assets/enter-the-inferno-promo.png`, which is now committed
to the repo (`assets/` is the first image asset directory in this codebase — everything
else prior to this section is emoji + CSS mockups).

## "Powered by CardShow" PNG Branding

Every printable/downloadable PNG this app generates — entrance signage and both seller
QR code downloads (sidebar + big modal) — now carries a shared footer: a divider line,
the CardShow logo (`assets/cardshow-logo-wordmark.png`, transparent background, works on
both the dark signage card and the white QR card), "Powered by CardShow", and
"getcardshow.com". Shared helpers live near the QR utility functions (`loadQRLib`/
`renderQR`/`overlayQRLogo`), not duplicated per call site:
- `_loadCardShowLogo()` — loads and caches the logo `Image` once per page load (a
  module-level cached `Promise`, not re-fetched per download).
- `CARDSHOW_FOOTER_H_UNSCALED` — the footer's fixed height budget in unscaled px; callers
  multiply by their own `SCALE` to size their canvas correctly *before* drawing (canvas
  height can't be changed after creation, so every composite function computes its total
  height upfront rather than drawing top-to-bottom and measuring after the fact).
- `_drawCardShowFooter(ctx, logoImg, centerX, topY, scale, dark)` — draws the footer at a
  given position and returns the Y just past it; `dark` selects light-on-dark ink for the
  signage card vs. dark-on-light ink for the white seller QR cards.
- Logo load failure (offline, path issue) is non-fatal everywhere it's used — the download
  still proceeds without the footer rather than blocking on a decorative asset.

`downloadSellerQR()`/`downloadSellerQRModal()` previously just dumped the raw QR `<canvas>`
with zero branding or composition; both now go through a new shared
`_downloadBrandedQrPng(qrCanvas, filename)` that composites the QR onto a white card with
the footer below it (SCALE 2, matching the signage composite's printable-quality
convention). `_downloadSignageComposite()` gained an `await _loadCardShowLogo()` at its
start and is now `async` — none of its callers awaited or used its return value, so this
required no other changes.

## Scan-to-Sell POS — Photo-First (shipped)

Lets a seller record a walk-up table sale for a card that was never pre-uploaded
to inventory: photograph the card, review the auto-filled details, then hand off
to the *existing* Sell Drawer (`openSellDrawer()` / `sdConfirm()`, unchanged) to
capture price/payment and mark it sold. This replaced an earlier multi-session
build-out of a custom scan → barcode → payment-grid POS modal (manual entry,
BarcodeDetector/ZXing barcode scan, PSA cert lookup, then Claude-vision single-card
scan) — that design was fully reverted before shipping (see "Notable deviations"
below) in favor of this smaller design that reuses the sell drawer instead of
duplicating its price/payment UI.

### Flow
```
Sell / Add menu → "Sell a card" → "It's not in my inventory" → posOpenPhotoSheet()
  └─ #posOverlay/#posSheet bottom sheet opens, #posPhotoPhase shown
       ├─ "Take Photo" → posTriggerCamera() → hidden #posFileInput (capture="environment")
       ├─ "Choose from Library" → posTriggerLibrary() → hidden #posLibraryFileInput
       │    (identical accept="image/*" but NO capture attribute — that's what makes
       │    mobile browsers open the photo picker instead of jumping straight to camera)
       │    Both inputs share the same onchange="posHandlePhoto(this)" handler — it
       │    only reads inputEl.files[0], so it doesn't care which source produced it
       │         └─ posHandlePhoto(inputEl)
       │         ├─ _posCompressImage(file) — canvas resize, max 1024px, JPEG 85%
       │         │    (same compression convention as scanTakePhoto())
       │         └─ POST /.netlify/functions/vision-scan { image, mediaType }
       │              directly via fetch() — NOT through _callVisionScan(), which
       │              is hard-coupled to the Add Card modal's cert-scanner overlay
       │              and would drive the wrong UI entirely if reused here
       │              ├─ success            → posShowReview(card, result)
       │              └─ !success / low_confidence → _posShowLowConfidence(result)
       │                   (vision-scan.js returns no `card` at all on this path —
       │                   nothing to pre-fill, so this just restores the photo UI)
       └─ "Enter card details manually" → posShowManualPhase()
            (skips the photo/vision step entirely, opens #posReviewPhase blank)

#posReviewPhase — Player/Year/Set/Card#/Parallel/Grade/Grader/Cert#/Asking Price,
  confidence badge (high/medium/low, computed as the worst of vision's per-field
  confidence ratings — see "Confidence" below), "Retake" link, Cancel button
       └─ "Looks Good — Record Sale →" → posInsertAndOpenDrawer()
            ├─ blocks with a toast if Player is empty — no insert attempted
            ├─ builds a card object with the CardShow-standard field names
            │    ('Card Title', Player, Year, 'Set ', Number, 'Parallel/Variant',
            │    Grader, Grade, 'Cert #', Price, Status:'Available', Seller,
            │    item_type:'card') — same shape saveAddCard()'s card branch uses
            ├─ runs it through validateAndNormalizeCard() (grader/grade normalization),
            │    same as every other card-creation path in the app
            ├─ await insertCardToDB(card); card._dbId = <returned uuid>
            │    (insertCardToDB() does not mutate its argument — the caller must
            │    capture and assign _dbId itself, or later updateCardInDB() calls
            │    — which sdConfirm() makes when the seller completes the sale —
            │    silently no-op forever; see Critical Note 3)
            ├─ inventory.push(card)
            └─ openSellDrawer(cardIdx) — the *existing*, unmodified Sell Drawer.
                 Seller enters price/payment there; sdConfirm() (unmodified) does
                 the rest: Status→'Sold', updateCardInDB(), recordShowTransaction()
                 fire-and-forget, syncBuyerView(), updateStats(), updateReport().
```

### Field-name / confidence mapping (why this isn't a copy-paste of vision-scan callers)
`vision-scan.js`'s success response is `{ success, card, isTCG, promptVariant, rawResponse }`
where `card.cardSet` (not `card.set`) and `card.cardNumber` (not `card.cardNum`) are the
real field names, and `card.confidence` is a **nested object** —
`{ player, year, cardSet, cardNumber, parallel, grade }`, each `'high'|'medium'|'low'` —
not a flat top-level rating. `posShowReview()` reads these exact nested names.
`_posOverallConfidence(card)` derives one badge level as the worst of those six ratings
(`low` if any field is low, else `medium` if any is medium, else `high`) — matching how
`fillFormFromVision()` treats the same nested shape elsewhere in the app. Grader values
from vision are lowercase; `posShowReview()` uppercases them before assigning to the
`<select>`, whose option values are `PSA`/`BGS`/`CGC`/`SGC`.

### Card Title
Built via the real `buildCardTitle({player, year, cardSet, cardNum, parallel, sport, rawTitle})`
call shape (same one `fillFormFromVision()` uses) — note `buildCardTitle()` never reads
grader/grade at all, for either the sports or TCG title branches, so they're correctly
omitted from this call rather than passed in and silently ignored.

### Cancellation
`_posVisionAbort` holds the in-flight vision `fetch()`'s `AbortController`. `posCancelVision()`
and `posClose()` both abort it before touching UI state, so a slow vision response can never
land after the seller has already cancelled, retaken, or closed the sheet.

### Photo source — camera vs. library
`#posPhotoBtn` ("Take Photo") and `#posLibraryBtn` ("Choose from Library") sit stacked
in `#posPhotoPhase`, both visible by default. `posTriggerCamera()`/`posTriggerLibrary()`
click their respective hidden `<input type="file">` — the only difference between them
is the `capture="environment"` attribute on `#posFileInput`, absent on
`#posLibraryFileInput`. That one attribute is what makes a mobile browser jump straight
into the camera app for one and open the photo library/file picker for the other; no
other code differs, since `posHandlePhoto()` is source-agnostic. Every phase-transition
site that used to show/hide `#posPhotoBtn` + `#posLoading` + the manual-entry link
together now goes through one of three shared helpers so `#posLibraryBtn` stays in sync
with them automatically: `_posShowPhotoOptions()` (both buttons + manual link visible,
loading hidden), `_posShowLoading()` (inverse, while vision is running), and
`_posHidePhotoOptions()` (everything hidden, used only when manual entry is chosen).
`posRetakePhoto()` returns to this same choice screen rather than re-opening the camera
directly (its original behavior, from before the library option existed) — assuming
"retake" always means "camera" stopped being safe once a photo can also come from the
library, so it now lets the seller pick either source again.

### Insert timeout (fixes: Confirm button stuck on "Saving…")
`posInsertAndOpenDrawer()` races `insertCardToDB(card)` against a `POS_INSERT_TIMEOUT_MS`
(8000ms) timer via `Promise.race()`. Without this, a stalled connection — common on
show-floor wifi — left the awaited insert call pending forever, and with it the Confirm
button permanently disabled on "Saving…" with no way to continue. On timeout, the flow
falls through to the same "saved locally — sync to server failed" degradation path
already used for a genuine insert failure (`dbId` is `null` either way) and proceeds to
the Sell Drawer immediately rather than blocking a live sale on a slow network. The
original insert request is left running in the background if it hasn't failed outright;
if it does eventually resolve, nothing reads its result anymore since the caller has
already moved on. `_posReset()` also now explicitly restores the Confirm button's
disabled state and label — it previously only reset the review fields, so a slow/failed
save that later got reset via `_posReset()` (closing the sheet, or opening it fresh for
the next sale) would leave a *second* transaction's Confirm button stuck too.

### Does not change
Sell Drawer / `sdConfirm()` / `openSellDrawer()`, `vision-scan.js`, `_callVisionScan()`,
`fillFormFromVision()`, Add Card modal, RLS policies. No barcode scanning, no PSA cert API
integration, no new Supabase tables or migrations — POS writes to the same `inventory` table
(and, via the unmodified sell-drawer confirm path, `show_floor_transactions`) the rest of the
app already uses.

### FAB visibility
`#fabScanToSell` was removed (session 2026-09-26). Scan to Sell is now opened from the Sell / Add
menu ("Sell a card" → "It's not in my inventory"), and from the Feature guide. See "Sell / Add
Menu" below. `--gold` is not a real CSS variable; POS CSS uses `var(--accent)`.

### Notable deviations from the original design drafts (and why)
An earlier build-out across several sessions added a materially different design on this
same branch — a custom Phase 1 (manual entry) / Phase 2 (payment grid) POS modal with its
own barcode-scan camera stack (BarcodeDetector + ZXing fallback) and, briefly, a PSA cert
API lookup (removed once PSA API access turned out not to be available — barcode scan was
cert-number extraction only from that point on), then a Claude-vision single-card scan
bolted onto the *bulk-scan Supabase Edge Function* via a new `mode=single` param. That
whole design was fully reverted (`git checkout origin/main -- app.html
supabase/functions/bulk-scan/index.ts CLAUDE.md`) before ever merging, in favor of this
photo-first design, because the newer spec's element IDs (`#posOverlay`/`#posSheet`) and
overall architecture directly collided with what was already built, and duplicating
price/payment capture in a new custom UI was redundant with the sell drawer that already
does exactly that job. `supabase/functions/bulk-scan/index.ts` is untouched by this
feature — single-card identification goes straight to `vision-scan.js` instead.

Cross-referencing the actual `vision-scan.js`/`insertCardToDB()`/`buildCardTitle()`/
`cardToDbRow()` source before implementing (rather than trusting the draft spec's
inline code samples verbatim) caught six concrete bugs before they shipped: two
field-name typos (`Parallel`/`Cert` instead of the real `'Parallel/Variant'`/`'Cert #'`),
a missing `Number` field on the saved card object, a missing `card._dbId` capture
(would have silently broken every later `updateCardInDB()` call for a POS-created
card), a broken confidence-badge derivation (scanned card values for literal
`"high"/"medium"/"low"` strings instead of reading the real nested `confidence` object),
and a `buildCardTitle()` call using the wrong field names (`set`/`cardNumber` instead
of `cardSet`/`cardNum`). All six are fixed in the shipped implementation.

## Log a Manual Sale

Lets a seller record a sale that happened off-platform or was never captured by CardShow
(cash sale outside the app, sale at a different show, a trade converted to cash, etc.)
via **"+ Log a Manual Sale"** in the Report tab. The sale still propagates through the
same three data layers a normal Sell Drawer sale does — `inventory`, `show_inventory`,
`show_floor_transactions` — just tagged `source: 'manual'` on the transaction row so it
can be told apart from a platform-captured sale in reporting/analytics later. The modal
also has an optional photo capture step (camera or library) that runs the same vision
identification `vision-scan.js` uses elsewhere in the app to auto-fill Player/Year/Set/
Parallel/Grade/Grader — see "Photo capture" below.

### DB migration
See "DB Migration: show_floor_transactions.source" above — required before this feature's
transaction writes succeed.

### Entry point
`#manualSaleOverlay` — a `.drawer-overlay`/`.drawer` modal reusing the Sell Drawer's CSS
classes (`.drawer-handle`, `.drawer-header`, `.drawer-body`, `.drawer-field-label`,
`.sold-price-wrap`, `.payment-grid`, `.pay-opt`, `.sale-notes-input`, `.btn-confirm-sale`,
`.btn-cancel-sale`) for visual consistency, rather than a new custom UI. Opened via
`openManualSaleModal()` from the `.btn-log-manual-sale` button in `#reportShowSelector` —
the Report tab's header row, alongside the show filter and Export CSV button (pushed to
the row's right edge via `margin-left:auto`). Originally shipped as an outlined button
lower in the panel, above the Transaction Log card; moved to the header and restyled as a
solid `var(--accent)` fill (matching `.btn-primary`'s visual weight) so it reads as a
primary action instead of a secondary link — it's now visible without scrolling and no
longer competes visually with the ghost-styled Export CSV button next to it. The helper
text that used to sit under the button ("Record a sale that happened off-platform or
wasn't captured by CardShow") is now a `title` tooltip on the button instead, since the
compact header row has no room for a second line.

### Flow
```
openManualSaleModal()
  resets all fields, _mslPopulateShowSelector() (seller's authorized shows,
  newest-first, pre-selected to activeShowId), focuses Player

confirmManualSale() — validates Player + Sold Price + Payment Method, then:
  1. validateAndNormalizeCard() + buildCardTitle({player, year, cardSet,
     parallel, cardNum:'', sport:'', rawTitle:''}) — cardSet/cardNum,
     not set/cardNumber; grader/grade never passed (buildCardTitle ignores them)
     card._manualSale = true — flags the MANUAL badge in the transaction log
  2. inventory.push(card) — before any await, so the Report tab reflects
     the sale instantly regardless of Supabase latency
  3. insertCardToDB() raced against POS_INSERT_TIMEOUT_MS (same pattern as
     posInsertAndOpenDrawer()) — card._dbId manually assigned from the
     returned UUID, since insertCardToDB() does not mutate its argument
  4. updateCardInDB(card) fire-and-forget — writes sold_price/payment_method/
     sale_notes/sold_time onto the inventory row (this is what makes the
     sale show up in organizer analytics' GMV, which reads sold_price off
     the inventory row via the show_inventory join)
  5. _autoPublishCardToShow(card, dbId, targetShowId) fire-and-forget —
     targetShowId is the explicitly selected show, or activeShowId if none
     picked; skipped entirely for an off-show sale (no show selected)
  6. recordManualSaleTransaction(card, targetShowId) fire-and-forget —
     see below
  7. closeManualSaleModal() + renderSellerTable() + updateStats() +
     updateReport() + syncBuyerView()
```

### Photo capture (optional, auto-fills fields)
The modal leads with a compact "📷 Take Photo" / "🖼 Choose from Library" row above the
Show selector — same dual-source convention as Scan-to-Sell POS (`capture="environment"`
on the camera input, absent on the library input). Calls `vision-scan.js` **directly**
via `fetch()`, the same way `posHandlePhoto()` does — `_callVisionScan()` is hard-wired to
the Add Card modal's cert-scanner overlay and would drive the wrong UI if reused here.
Reuses two existing generic helpers rather than duplicating them: `_posCompressImage(file)`
(canvas resize to 1024px, JPEG 85%, state-free) and `_posOverallConfidence(card)` (worst of
vision's per-field confidence ratings).

- `mslTriggerCamera()` / `mslTriggerLibrary()` — click the two hidden `<input type="file">`s
- `mslHandlePhoto(inputEl)` — compress → POST `/.netlify/functions/vision-scan` →
  `_mslApplyVisionResult(card, base64)` on success; on `low_confidence`/failure, restores
  the idle photo buttons and toasts rather than leaving the loading state stuck
- `_mslApplyVisionResult(card, base64)` — fills **Player/Year/Set/Parallel/Grade/Grader**
  (`fill()` helper, mirrors `posShowReview()`'s field-name mapping — `card.cardSet`, not
  `card.set`). The modal's Number/Cert # fields don't exist in this quick-entry form (see
  `confirmManualSale()` above), so nothing from the scan is mapped to them even if vision
  detected them — same omission as manual typing already has, not a regression.
  Filled fields get the existing `.db-filled` green-left-border convention (Add Card
  picker, bulk-scan verify) rather than POS's separate `.pos-filled` class, since this
  modal isn't part of the POS UI. Shows a 48×48 thumbnail with a Retake link after a
  successful scan.
- `_mslResetPhoto()` — called from `openManualSaleModal()`; aborts any in-flight fetch,
  clears both file inputs, returns the photo section to its idle button state.
  `closeManualSaleModal()` also aborts an in-flight fetch, so closing mid-scan can't land
  a result after the modal is gone.
- A photo is **never uploaded to Supabase Storage or attached to the transaction row** —
  it exists only in the browser tab as a base64 string used for the vision call and the
  thumbnail preview, then is discarded (matches `_posLastResult`'s POS precedent — no
  photo persistence anywhere in this app's card-identification flows).

### `recordManualSaleTransaction(card, showId)`
**Not a thin wrapper around `recordShowTransaction()`** — that function reads `activeShowId`
as a global with no parameter to override the target show or add a `source` value, and a
manual sale can target a past show the seller isn't currently viewing. Calling it here would
either use the wrong show or require modifying it, and `recordShowTransaction()` sits on
`sdConfirm()`'s hot path and must never be touched for this. So the row is built manually
instead — shape mirrors `recordShowTransaction()` field-for-field (confirmed by reading that
function's source before writing this one), plus `source: 'manual'`. Uses `detectCardSport()`
(API-routing, full TCG keyword detection) — not `detectSport()`, which is UI-badge-only.
Fire-and-forget, like every other write to the immutable `show_floor_transactions` table in
this app. `recordShowTransaction()` itself is completely untouched.

### Off-show sales
If the seller leaves the Show selector on "Off-show / no show", `targetShowId` is `null`:
`_autoPublishCardToShow()` and `recordManualSaleTransaction()` are both skipped entirely
(no show to attribute the sale to) and the sale lives only in `inventory`/the seller's
lifetime Report — same graceful-degradation shape as every other "no show" path elsewhere
in this app.

### MANUAL badge
`updateReport()`'s transaction-log row renderer checks `r._manualSale` and prepends a
`.msl-badge` ("MANUAL") next to the player name when true — the only change to that
function; every other column is untouched.

### CSS
`.btn-log-manual-sale`, `.msl-badge`, and the `.msl-photo-*` photo-capture classes all use
`var(--accent)` — `var(--gold)` is not a real CSS variable in this codebase (see the
Critical Note in the Trading Card API section). Photo buttons/loading/preview use compact,
purpose-built `.msl-photo-*` styles rather than POS's large `.pos-photo-btn` (160px min-height)
— the photo option is supplementary to a form here, not the primary flow like it is in POS.

### Prerequisite
`_autoPublishCardToShow()` (from `feature/auto-publish-on-insert`) must already exist —
this feature calls it as-is and never modifies it.

### Does not change
`recordShowTransaction()` · `sdConfirm()` · `openSellDrawer()` / `closeSellDrawer()` ·
`publishShowInventoryToDB()` · organizer analytics functions · any Netlify function ·
RLS policies. `updateReport()` changes only the single `<td>` player-name cell.

## Photo Scan & Card Fingerprinting

Lets a seller photograph a single card during **Scan-to-Sell POS** or the **Manual Sale
modal** to auto-fill its details, and computes a fingerprint per scan so a likely-duplicate
(the same card already in the seller's inventory) can be flagged non-blockingly. This is a
separate capability from the existing Add Card modal cert scanner (`vision-scan.js`,
`_callVisionScan()`, `fillFormFromVision()`) — those are untouched.

### Why a separate Netlify function (`scan-card.js`), not vision-scan.js
`vision-scan.js`'s prompt returns a single ambiguous `certNumber` field with no instruction
distinguishing a graded slab's cert number from the card's own printed serial (e.g. "45/99")
— those are frequently confused, and this feature's fingerprint depends on getting the
distinction right (cert number + grading company is the strong fingerprint key). `scan-card.js`
explicitly separates `cert_number` from `parallel_serial` in its prompt and confidence
shape. It also returns numeric 0.0-1.0 confidence per field (not vision-scan.js's
high/medium/low strings) — `_scanOverallConfidence()` / `_scanFlagConfidence()` work off
that scale, with `SCAN_CARD_CONFIDENCE_THRESHOLD = 0.7`.

`scan-card.js`'s JSON shape also includes `card_number` — a bonus field beyond the original
feature spec, added because Scan-to-Sell POS's review form already has a Card # field every
other identification path in this app fills, and dropping it would be a real regression.
`card_number` plays no part in `computeCardFingerprint()`.

### UX — deviation from "the sell drawer, above the manual entry fields"
The literal Sell Drawer (`sellDrawerOverlay` / `sdConfirm()`) only captures price + payment
for a card **already in inventory** — it has no player/set/grade fields to autofill at all,
so a "Scan Card" button there would have nothing to do. **Scan-to-Sell POS**
(`posOverlay`/`posReviewPhase`) is this app's actual "sell flow with manual entry fields" —
it already chains photo → identify → review → the real sell drawer — so this feature's
scan capability lives there instead, reusing the existing "Take Photo" / "Choose from
Library" buttons (`posTriggerCamera()`/`posTriggerLibrary()`) rather than adding a
redundant third button. The Manual Sale modal already had its own photo-scan buttons for
the same reason — both were repointed at `scan-card.js` (see below) rather than adding new UI.

### Client flow (both POS review and Manual Sale modal)
```
Tap "Take Photo" / "Choose from Library" (existing buttons — capture="environment" vs. not)
  ↓
_scanCardCompressImage(file) — canvas resize, max 1600px long edge, JPEG q=0.85
  (larger than the Add Card scanner's/POS's old 1024px cap — grading-label cert-number
  text needs more resolution to stay legible at that field's size on the card)
  ↓
POST base64 to /.netlify/functions/scan-card
  ↓
Response: { success, card: { player_name, year, set_name, subset, card_number,
  parallel_name, parallel_serial, autograph, grading_company, grade, cert_number,
  confidence: { player_name, year, set_name, grade, cert_number } } }
  ↓
Form auto-fills (posShowReview() / _mslApplyVisionResult()) — parallel_serial and an
  Auto flag are folded into the free-text Parallel field, matching how that field already
  conflates variant info everywhere else in this app (e.g. "Gold Refractor Auto")
  ↓
_scanFlagConfidence(el, confidenceValue) — yellow .scan-verify border + "please verify"
  title tooltip on any filled field whose confidence is < 0.7 or missing. Cleared on focus.
  Never silently trusts a low-confidence guess without the seller seeing it flagged.
  ↓
computeCardFingerprint(card) → checkDuplicateFingerprint(fingerprint)
  → _scanRenderDupeWarning() — non-blocking "This looks like a card already in your
  inventory (added [date])" banner. Seller can always proceed anyway — re-scans and
  previously-sold/re-consigned cards are legitimate.
```

### Fingerprint
`computeCardFingerprint(card)` (app.html) — cert number + grading company is the strong,
preferred fingerprint (`"{GRADER}-{CERT}"`, uppercased); falls back to a SHA-256 digest of
`year|set_name|subset|parallel_name|parallel_serial|player_name` (lowercased, whitespace
stripped) for raw cards or illegible labels. Returns `null` if neither branch has anything
usable — never fingerprints an empty card.

Computed **twice** per card, deliberately: once immediately after the scan (for the
duplicate-check banner, using the raw scan response) and again at insert/confirm time from
the **final, possibly seller-edited** DOM field values (for the fingerprint actually
persisted to the row) — matching this app's existing "read live DOM, not the original scan
snapshot" convention (see the bulk-scan correction pass). The scan-time fingerprint is
never itself written to the database.

`checkDuplicateFingerprint(fingerprint)` — scoped to the **current seller's own inventory**
only (`seller_id` + `fingerprint` match); a fingerprint match on a different seller's card
isn't a duplicate this seller needs to know about. Degrades to `null` (no warning, no
error surfaced) if the `fingerprint` column doesn't exist yet, `db` is unavailable, or the
query otherwise fails — see the migration note above.

### DB persistence
`fingerprint` and `detected_confidence` flow through `cardToDbRow()`/`dbRowToCard()` exactly
like every other card field (`card.Fingerprint` / `card.DetectedConfidence` in memory).
`detected_confidence` is a pure audit trail of the raw scan response's confidence object —
it is set only when a scan actually ran (`null` for manually-typed cards) and plays no role
in any current UI; it exists for future analysis of scan accuracy. Both columns require the
migration above — until it's run, inserts/updates simply write `null` for cards without it
(no error), and existing pre-migration rows read back as `Fingerprint: null` — the Report
tab's share button (see "The Drop" below) works identically with or without a fingerprint.

### Key functions (app.html)
- `_scanCardCompressImage(file)` — canvas resize/compress, shared by both entry points
- `computeCardFingerprint(card)` / `checkDuplicateFingerprint(fingerprint)`
- `_scanOverallConfidence(card)` / `_scanFlagConfidence(el, confidenceValue)`
- `_scanRenderDupeWarning(containerEl, dupe)`
- `posHandlePhoto()` / `posShowReview()` — POS review phase, `#posDupeWarning` banner
- `mslHandlePhoto()` / `_mslApplyVisionResult()` — Manual Sale modal, `#mslDupeWarning`
  banner, new `#mslCert` field (the modal previously had no cert-number input at all)

## "The Drop" — post-sale share card

Lets a seller generate a branded, shareable graphic + caption immediately after confirming
a sale (Sell Drawer or Manual Sale), or later from the Report tab's transaction log. Fully
client-side canvas compositing, no Storage upload and no new DB table — the image is
downloaded/shared directly from the browser, not persisted server-side.

**Payment method is never drawn on the card image or included in the caption** — only price
and venue. This was called out explicitly because the card visual's price line originally
read `"$4,800 / CASH · Long Beach"`-shaped output in the design spec; `renderShareCard()`
and `generateCaptionBody()` both draw only from `card.SoldPrice`/`card.Price` and the show's
venue/city — `card.PaymentMethod` is never referenced by either.

### Entry points
1. **Post-sale prompt** — `showDropPrompt(card, showId)`, a 48px auto-dismissing (6s) bottom
   bar (`#dropPromptBar`), fired from `sdConfirm()` and from `confirmManualSale()` (gated:
   `'always'` or `'manual_only'`). `sdConfirm()` is shared by every Sell Drawer confirm,
   including the one **Scan-to-Sell POS** hands off to (`posInsertAndOpenDrawer()` →
   `openSellDrawer()`) — a POS sale is just as spontaneous/off-catalog as a Manual Sale
   entry, unlike confirming a sale on a card that was already sitting in inventory, so
   `posInsertAndOpenDrawer()` stamps `card._posOrigin = true` and `sdConfirm()`'s gate
   treats that the same as a Manual Sale (`'always'` or `'manual_only'`) rather than
   requiring `'always'` the way a plain pre-existing-inventory sale does. Without this, an
   established seller (3+ shows → default `'manual_only'`) would never see the prompt after
   a POS sale. "Create Share Card" opens the modal; the dismiss `✕` or the 6s timeout just
   hides the bar.
2. **Report tab** — a 📤 button in every `#rptTxBody` transaction-log row calls
   `openShareCardModal(inventory[idx])` directly, with no gating by the opt-in preference
   (that preference only controls the automatic post-sale prompt, not an explicit request).
   Works identically for sales logged before this feature shipped — `openShareCardModal()`
   never reads `card.Fingerprint` or anything else this feature might not have backfilled.

### Card photo — required before a post can be created
Every share card must include a photo of the card. `openShareCardModal()` checks
`card._dropPhotoDataUrl`: if unset, `#dropPhotoSection` (📷 Take Photo / 🖼 Choose from
Library, same dual-input `capture="environment"`-vs-not convention as POS/Manual Sale) is
shown and `#dropShareBody` (canvas, style picker, caption, share actions) stays hidden —
none of those are reachable without a photo first. `_dropHandlePhoto()` reads the file via
the existing `_readFileAsDataURL()` helper (already used by the bulk-scan source-image
lightbox) and stores the data URL directly on the in-memory card object, then calls
`_dropRenderReady()` to render the canvas and reveal the share body. `_dropChangePhoto()`
clears it and returns to the photo step.

The photo is **client-side only, never uploaded to Storage or persisted to the DB** —
matches this app's existing convention for card-identification photos (POS/Manual Sale/Add
Card scanner) of using a photo in-browser only, then discarding it. Because it's stored on
the card object itself (not a page-scoped variable), it does survive reopening the modal for
the same sale later in the same session — e.g., tapping the Report tab's 📤 button for a
sale you already added a photo to earlier — but is lost on page reload like every other
in-memory-only field in this app (`_dbId`, `_shows`, etc.).

### Style picker + canvas renderer
`renderShareCard(canvas, card, style, venueLabel)` — one function, three themes (`dark` /
`light` / `minimal`). Now `async`: when `card._dropPhotoDataUrl` is set it awaits
`_dropLoadImage()` and draws the photo into a bordered, contain-fit box at the top of the
card before drawing text (player, set/parallel/grade, price, venue, wordmark) below it —
`_dropWrapText()`'s return value chains each block's Y position off the previous one so nothing
overlaps regardless of photo/text lengths. Re-renders the same 1080×1350 canvas on every
style-chip tap (`_dropSetStyle()`) — purely local, no DB write. `_dropWrapText()` is a
small duplicated (not shared) canvas text-wrap helper, same convention as `js/trade-share.js`'s
`_drawWrappedText()` — this app duplicates small canvas helpers across files/features rather
than sharing a module, since there's no build step to share one from. `_dropRenderReady()`
awaits the full render (photo load included) before revealing `#dropShareBody`, so Download/
Share can never read a canvas that's still mid-draw.

### Caption
Split into an editable body (`generateCaptionBody()`, the "Just sold this..." sentence) and
a fixed footer (`generateCaptionFooter()` — "Tracked on @cardshow.io" + a player hashtag +
core hashtags) that is appended after the editable `<textarea>`, never merged into it — so
CardShow's handle and hashtags persist even if the seller rewrites their own caption text.
`_dropUpdateCounters()` shows two live character counters (Instagram 2200, X 280) against
the **combined** body+footer length, turning red past each platform's limit.

### Actions
`_dropCopyCaption()` (clipboard), `_dropDownloadImage()` (canvas → PNG blob → download
anchor), `_dropNativeShare()` (Web Share API with the PNG as a file, when
`navigator.share`/`canShare` exist — the button is hidden otherwise, same feature-detection
pattern as `js/trade-share.js`'s share row).

### Opt-in preference
Device-level via `localStorage` (`dropPromptPref`), no DB column — same pattern as every
other client-only preference in this app. Three values: `'always'` / `'manual_only'` /
`'never'`. `getDropPromptDefault()` returns `'manual_only'` once a seller has been
authorized for 3+ shows (`_dropGetSellerShowCount()`), `'always'` otherwise — an established
seller is assumed to already know the feature exists. Radio group lives in the Profile
modal (`#dropPrefGroup`, synced on `openProfile()`), CardShow's closest existing analog to a
seller settings panel — there is no separate Settings page in this app.

### Key functions (app.html)
- `showDropPrompt()` / `_dropPromptYes()` / `_dropPromptDismiss()`
- `openShareCardModal(card, showId)` / `closeShareCardModal()`
- `_dropTriggerCamera()` / `_dropTriggerLibrary()` / `_dropHandlePhoto()` / `_dropChangePhoto()`
  / `_dropShowPhotoStep()` / `_dropRenderReady()` — required-photo gate
- `renderShareCard()` (async) / `_dropLoadImage()` / `_dropSetStyle()` / `_dropWrapText()`
- `generateCaptionBody()` / `generateCaptionFooter()` / `_dropUpdateCounters()`
- `_dropCopyCaption()` / `_dropDownloadImage()` / `_dropNativeShare()`
- `getDropPromptPref()` / `getDropPromptDefault()` / `saveDropPref()` / `_dropGetSellerShowCount()`
- `_dropVenueLabel(showId)` — reads `shows[showId].venue || .city || .location`

### Does not change
`sdConfirm()`'s core sale-recording logic, `recordShowTransaction()`, `recordManualSaleTransaction()`,
`updateReport()`'s stats (only the transaction-log row template gained a Share cell), RLS
policies, no new Supabase tables or Storage buckets.

## Multi-Day Shows & Transaction Dates

Lets an organizer create a show that spans more than one calendar day (e.g. "West Coast Hobby
Expo · Aug 29-30"), and lets every sale — platform or manual — carry the actual date it happened
on, not just a time-of-day string.

### Show creation modal — Start Date / End Date
`#showModal`'s single freeform `smDate` text input (`"Date (e.g. May 23, 2026)"`) is replaced
with two real `<input type="date">` fields, `#smStartDate` (required) and `#smEndDate`
(optional — defaults to the start date when left blank, i.e. a single-day show). `saveShow()`
still writes the same freeform `shows[id].date` display string everything else in the app
already reads (`renderAdminShowsDashboard`, `show.html`'s countdown, the buyer show picker,
etc.) — it's now computed by `_formatShowDateRange(startDate, endDate)` rather than typed by
hand, so every existing display call site needed no changes. `startDate`/`endDate` (camelCase,
matching this app's in-memory naming convention) are stored alongside `date` on the show object
and round-tripped through `showToDbRow()`/`loadShowsFromDB()` as `start_date`/`end_date`.

`_formatShowDateRange()` renders `"Aug 29-30, 2026"` for a same-month range (the common case —
matches `_parseShowDate()`/`_parseShowStartDate()`'s existing day-range-hyphen parsing used for
the countdown timer and the organizer analytics "vs. previous show" lookup), `"Aug 29, 2026"`
for a single day, and falls back to a longer `"Aug 29 - Sep 1, 2026"` / cross-year form for a
show that spans a month or year boundary — those longer forms are display-only and are not
guaranteed to round-trip through the older day-range regex, same known limitation those two
parsers already had for any date string they weren't specifically written to handle.

**Editing a show created before this feature shipped** (no `startDate` stored) opens the modal
with both date inputs blank — the organizer fills them in like a new show; the old freeform
`date` string is preserved (not overwritten) until the show is saved with real dates.

### Sale Date on every transaction
`card.SoldDate` (`'YYYY-MM-DD'`, local time via `_todayISO()`) is stamped on every sale:
- **Sell Drawer** (`sdConfirm()`, covers both a plain inventory sale and a Scan-to-Sell POS
  hand-off) always stamps *today* — a Sell Drawer confirmation is a live, happening-now sale,
  never backdated.
- **Log a Manual Sale** (`confirmManualSale()`) reads a new `#mslSaleDate` date input, defaulting
  to today but freely backdatable — a manual sale is explicitly for something that already
  happened, possibly on an earlier day of a multi-day show. `_mslSyncSaleDateBounds()` (wired to
  `#mslShow`'s `onchange`, and called once on modal open) clamps `#mslSaleDate`'s `min`/`max` to
  the selected show's `startDate`/`endDate` when that show has structured dates, snapping an
  out-of-range leftover value back in bounds rather than allowing an invalid date; a show without
  structured dates (created before this feature, or "Off-show / no show") leaves the picker
  unconstrained.
- Persisted via `cardToDbRow()`'s sibling — `updateCardInDB()` writes `sold_date` directly
  alongside `sold_price`/`payment_method`/`sale_notes`/`sold_time` (all four are set outside
  `cardToDbRow()` since they only apply to a sold card), with the same missing-column retry
  degradation as `fingerprint`/`detected_confidence` (see "Pending DB Migrations").

### Transaction Log — Date column
`updateReport()`'s Report tab table gained a **Date** column (between Payment and Time,
colspan 7→8) showing `card.SoldDate` formatted as `"Aug 29"` — `"—"` for a legacy sale logged
before this feature shipped (no `SoldDate` ever recorded, so nothing to show — never guessed
from `SoldTime` or `created_at`). `exportReportCSV()` gained a matching **Sale Date** column
(before **Sale Time**, both are `card.SoldDate`/`card.SoldTime` respectively).

Rows are sorted newest-first by full date **and** time, not date alone — `_txSortKey(r)`
combines `SoldDate` ('YYYY-MM-DD') with `SoldTime` (a 12-hour display string like "3:44 PM",
converted to zero-padded 24-hour) into a `'YYYY-MM-DDTHH:MM'` string that sorts correctly via
plain string comparison. Sorting by date alone (the initial implementation) left same-day
rows in insertion order, which rarely matched actual sale order once multiple sales in one
day came from different sources (POS, Sell Drawer, Manual Sale) — confirmed as a real
ordering bug by a seller's screenshot showing an 8/30 row for 5:02 PM sorted above one for
3:32 PM. A row with no `SoldDate` (legacy) sorts to the very bottom via `_txSortKey()`
returning `''`.

### Multi-day show filtering — no change needed
`updateReport()`'s per-show filter (`r._shows instanceof Set && r._shows.has(showId)`) was
already day-agnostic — it matches on show membership only, not on which calendar day a card was
published or sold. A sale from either day of a multi-day show already appears once
`hydrateCardShowMembership()` (see "Auto-Publish on Insert" / the seller-login hydration fix)
has correctly tagged the card's `_shows` Set with that show's id — this feature's Date column
makes that already-correct aggregation auditable per day, it isn't what makes the aggregation
correct in the first place. If a specific sale is still missing from a show's Report after this
ships, the cause is the sale never being tagged to that show at all (an off-show manual sale, or
a card that failed to auto-publish — see "Auto-Publish on Insert"'s POS timeout edge case), not
a date-filtering bug.

### Does not change
`updateReport()`'s revenue/sell-through KPIs, `recordManualSaleTransaction()`, the organizer
analytics dashboard, RLS policies. No new Supabase tables. (`recordShowTransaction()` itself
*was* touched — see "activeShowId resilience" below, found while investigating this feature.)

## activeShowId resilience (session 2026-08-31)

Two real bugs found investigating "only 1 sale from a multi-day show appears in
`show_floor_transactions`" and "sales disappear from a show's Report after re-login":

1. **`sellerPublishToShow()`** ("⚡ Add My Cards" in a seller's My Shows list) tagged
   `card._shows` in memory only — it never wrote the `show_inventory` row to Supabase. Since
   this app signs sellers out and resets all state on every page load, `hydrateCardShowMembership()`
   rebuilds `_shows` purely from `show_inventory` on the next login — cards published this way
   silently dropped out of that show's scoped Report the moment the session reset, while still
   correctly counting in lifetime totals (which never check `_shows`). Fixed by calling the
   existing `_autoPublishCardToShow(card, card._dbId, showId)` per selected card.
   `sellerRemoveFromShow()` had the mirror-image gap — it never deleted the `show_inventory`
   row, so a "removed" card would silently reappear on the next login. Fixed by adding a
   `show_inventory.delete()` call scoped to that show + the seller's card ids.
2. **`activeShowId` (the in-memory "seller is live at this show" flag) had no persistence
   across a reload.** `recordShowTransaction()` — the only writer of the immutable
   `show_floor_transactions` ledger for platform sales — no-ops entirely when `activeShowId`
   is unset, and the only way a seller ever sets it is clicking "Add My Cards". A dropped
   connection or a mobile browser evicting the tab mid-show (routine over a multi-hour show)
   silently reset it to `null` on the next load, and every sale afterward wrote to `inventory`
   fine but never reached `show_floor_transactions` at all — no error, no warning. Two fixes:
   - `recordShowTransaction(card)` now falls back to the card's own `card._shows` membership
     when `activeShowId` is unset, but only when the card belongs to **exactly one** show —
     `_shows` is reliably rehydrated on login (see `hydrateCardShowMembership()`), so this is
     an unambiguous, reload-proof source of truth for a single-show card. A card in zero or
     multiple shows still requires the explicit `activeShowId` context (ambiguous otherwise).
   - `activeShowId` is now persisted to `localStorage` per seller handle
     (`_persistActiveShowId()`/`_restoreActiveShowId()`) — set on "Add My Cards", cleared on
     "Remove", and restored in `loginAsSeller()` once `loadShowsFromDB()` resolves (validated
     against the seller's current authorized-shows list; a stale id — show deleted, seller
     deauthorized — is discarded rather than trusted). This also fixes the Sold/Revenue stat
     chips and seller QR panel silently reverting after a reload, since both key off
     `activeShowId` too.

### Does not change
`recordManualSaleTransaction()` (already takes an explicit `showId` param, no `activeShowId`
dependency), `_autoPublishCardToShow()`, `hydrateCardShowMembership()`, RLS policies.

### Resilience to a not-yet-run `fingerprint`/`detected_confidence` migration
`cardToDbRow()` unconditionally includes `fingerprint`/`detected_confidence` in every
insert/update payload. Before the "Pending DB Migrations" entry for those columns has been
run on a given Supabase project, PostgREST rejects the **entire** write with `400
PGRST204` ("Could not find the 'X' column … in the schema cache") — not just those two
keys — which would otherwise silently break every sale confirmation (sold_price/
payment_method never reach the inventory row) and CSV import, independent of whether Photo
Scan was ever used. `_isMissingScanColumnError(error)` detects this specific error
(`error.code === 'PGRST204'` or a message match), and `insertCardToDB()`, `updateCardInDB()`,
and both write paths inside `upsertCardsToDB()` (batch insert + the per-row update loop)
each strip `fingerprint`/`detected_confidence` from their payload and retry once on that
error. Running the migration removes the need for the retry but the fallback stays cheap
and permanent — no reason to special-case "migration not yet run" as a mode to detect and
warn about.

### sellerPublishToShow() — skip already-published cards (session 2026-09-06)
Real production symptom: a seller clicking "⚡ Add My Cards" (`sellerPublishToShow()`) saw a
wall of `401` / `"new row violates row-level security policy (USING expression) for table
show_inventory"` console errors, even though cards were genuinely updating live for buyers.
Root cause: this function loops over the seller's *entire* non-sold inventory on every click,
not just cards new to the show, and unconditionally called `_autoPublishCardToShow()` — an
`upsert(..., { onConflict: 'show_id,card_id' })` — for each one. `show_inventory` does have a
working INSERT policy (a genuinely new card publishes fine, which is why live sync still
worked), but **no working UPDATE policy** — contradicting this file's "all tables use
permissive `using(true)`" claim, discovered live rather than in a migration file (this app's
core schema predates the `supabase/migrations/` folder and was set up directly in the Supabase
dashboard, so there's no tracked SQL to grep for the actual policy). An upsert against an
already-existing row compiles to `INSERT ... ON CONFLICT DO UPDATE`, and that `DO UPDATE`
branch needs a permissive UPDATE policy to pass — re-publishing an already-published card hit
exactly that path and got rejected every time.
No data was ever actually lost — the rejected "update" would have rewritten the same
`show_id`/`card_id` values a row already had — but it's a real, easily-reachable RLS gap
worth closing at the call site rather than only in Supabase. Fixed by skipping the
`_autoPublishCardToShow()` call entirely for a card whose `card._shows` Set already contains
the target `showId` (the same reliable, reload-proof signal `recordShowTransaction()`'s
single-show fallback already trusts — see "activeShowId resilience" above) — a card new to
the show still hits `_autoPublishCardToShow()`'s plain-INSERT path exactly as before. The
`show_inventory` UPDATE policy gap itself is untouched — this is a client-side workaround, not
a schema fix; add a permissive UPDATE policy on `show_inventory` in the Supabase dashboard if
some other future write path needs to actually update an existing row.

### removeShowSellerFromDB() — clean up show_inventory on deauthorization (session 2026-09-19)
Real production bug report: an organizer authorized a seller, the seller published a card to
the show, the organizer later removed that seller from the show's Authorized Sellers list — and
the seller's card kept showing up in the show marketing page and buyer view anyway, with no
seller attached to contact.

**Root cause: `removeShowSellerFromDB(showId, handle)` only ever deleted the `show_sellers`
row** (authorization + table assignment) — it never touched `show_inventory`. Every read path a
buyer/marketing/analytics surface uses (`_orgFetchInventory()`, `loadBuyerInventoryFromDB()`,
`show.html`'s `fetchInventoryFromDB()`) joins `show_inventory` → `inventory` directly and never
re-checks current `show_sellers` authorization, so a `show_inventory` row that outlives its
seller's authorization stays visible indefinitely — exactly the mirror-image gap
`sellerRemoveFromShow()` (the seller's own "Remove" button in My Shows) already had fixed for
itself, see "activeShowId resilience" above, but the organizer-side removal path
(`removeSellerFromShow()` on the dashboard, and the Authorized Sellers combobox's `toRemove`
diff in `saveShow()` — both call `removeShowSellerFromDB()`) never got the equivalent fix.

Fixed by having `removeShowSellerFromDB()`, after the `show_sellers` delete succeeds, look up
the seller's card ids (`inventory.select('id').eq('seller_id', ...)`) and delete every matching
`show_inventory` row for that show (`.eq('show_id', showId).in('card_id', cardIds)`) — same
two-step-query shape this codebase already uses everywhere to avoid PostgREST embedded-join
issues, and the same cleanup `sellerRemoveFromShow()` already does, just triggered from the
organizer's removal action instead of the seller's own. Non-fatal on any error (`console.warn`
only) — matches every other `show_inventory` write/cleanup in this app.

**Does not retroactively fix already-orphaned rows** from before this shipped. To clean up an
existing case like the one reported (a seller's cards still live in `show_inventory` for a show
they're no longer authorized for), run in the Supabase SQL editor:
```sql
DELETE FROM show_inventory
WHERE card_id IN (SELECT id FROM inventory WHERE seller_id = '<seller-uuid>')
  AND show_id NOT IN (SELECT show_id FROM show_sellers WHERE seller_id = '<seller-uuid>');
```
This targets any seller/show combination where a published card has outlived that seller's
authorization for that specific show — safe to run repeatedly, and doesn't touch a seller's
still-authorized shows.

## Live Show Inventory Sync (session 2026-09-04)

Lets a buyer's already-open page (the in-app Buyer view, and the public `show.html` share-link
page) reflect a seller's add/edit/delete/sold change during a show automatically — no manual
reload, and no organizer action required. Before this, both pages fetched inventory once and
never refreshed; a seller marking a card sold or editing its price mid-show was invisible to a
buyer already looking at that card until they reloaded.

### Requires the Realtime migration
`supabase/migrations/20260904120000_live_show_inventory_realtime.sql` — adds `inventory` and
`show_inventory` to the `supabase_realtime` publication (same `ALTER PUBLICATION ... ADD TABLE`
idiom the Trade Zone migration already uses, wrapped in `DO` blocks so re-running it doesn't
error on "already a member"). Until this runs, both subscriptions below silently receive no
events — degrades to relying on the fallback poll timer alone (see below), not a hard failure.

### Two-layer design — Realtime primary, poll timer fallback
A single mechanism wasn't trusted here: this codebase has already hit real show-floor-wifi
failure modes more than once (`activeShowId` getting wiped when a mobile browser evicts the tab
mid-show; `posInsertAndOpenDrawer()`'s insert timeout). A Realtime `postgres_changes`
subscription (`db.channel(...).on('postgres_changes', ...).subscribe()` — same syntax
`trade-board.html`'s `tbWireRealtime()` already established) gives near-instant updates when the
socket is healthy; a plain `setInterval` fallback poll (40s) self-heals if it silently isn't —
both call the *same* full-refresh function on any trigger, never an incremental patch.

### Why the `inventory` subscription is unfiltered, not scoped to the current show
`show_inventory` has a `show_id` column, so its subscription filters server-side
(`filter: 'show_id=eq.' + showId`) to INSERT/DELETE on that show only — covers a card being
newly published to, or removed/unpublished from, this show. `inventory` itself has no
`show_id` column (it's only linked via the `show_inventory` junction), and Supabase Realtime's
`filter` option only supports a simple `column=eq.value` match on the table actually being
watched — it can't filter by a join. So the `inventory` UPDATE/DELETE subscription is left
unfiltered; every event just re-runs the same full refresh, which already re-scopes correctly
via its own `show_inventory` query. A card edit on some unrelated show triggers one harmless
extra refetch for a buyer viewing a different show — a deliberate simplification (full-refetch
over fragile incremental patching, matching this app's convention everywhere else — see e.g.
`_orgFetchInventory()`'s two-step-query rationale), not an oversight. Worth revisiting only if a
show's buyer traffic and the platform's total unrelated inventory churn both grow enough for the
extra refetches to matter.

### Prerequisite fix: `loadBuyerInventoryFromDB()` — embedded join replaced with two-step query
This function (app.html) is what both the Realtime handler and poll timer call to actually
refresh a buyer's `inventory[]`. It still used a nested FK-embed `select()`
(`show_inventory.select('inventory(...)')`)  — the exact PostgREST pattern already documented
elsewhere in this file (`loadShowSellersAndTables()`, `_orgFetchInventory()`,
`show.html`'s `fetchInventoryFromDB()`) as intermittently returning `null` for some rows under a
stale schema cache. That flakiness was latent and effectively invisible when this function only
ran once per show join; re-running it repeatedly for live-sync would have surfaced it as cards
randomly flickering in and out of a buyer's grid. Rewritten to the same two-explicit-queries
form (`show_inventory.select('card_id')` → `inventory.in('id', cardIds)`) already used
everywhere else — no schema or field changes.

A second, related bug fixed as part of the same prerequisite: `sellerIds` (used to decide which
sellers' stale cards to clear from `inventory[]` before re-adding fresh ones) was computed from
the post-sold-filter card list, not the full fetch — so a seller whose *only* card in a show had
just sold would drop out of `sellerIds` entirely, and their now-sold card would never actually
be cleared from an already-open buyer page. Invisible on the original one-time load (nothing
stale existed yet to clear); a real, visible bug once this function runs repeatedly, since a
sold card disappearing live was one of the explicit goals here. Fixed by deriving `sellerIds`
from the full fetch result instead.

### Key functions
- `_subscribeBuyerShowLive(showId)` / `_unsubscribeBuyerShowLive()` (app.html) — wired into
  `joinShow()` (subscribe, after the initial `loadBuyerInventoryFromDB()` call),
  `skipBuyerShowPicker()` and `signOut()` (unsubscribe). Idempotent — subscribing always
  unsubscribes any prior channel first, so a buyer switching shows never runs two subscriptions
  at once.
- `subscribeShowLive(showId)` (show.html) — wired into both DB-backed `init()` paths: the
  primary hash-decode path, and the localStorage same-browser-fallback path (which also gained
  a `fetchInventoryFromDB()` call it didn't have before, since its cached payload can be up to
  7 days stale — upgrading it once on load, the same way the hash path already did, was a
  natural, directly-adjacent fix rather than leaving a stale render with only a live-sync
  bandaid on top). No unsubscribe path — `show.html` is a single dedicated page per show with no
  "switch show" concept, so the subscription just lives until the tab closes.

### Does not change
`fetchInventoryFromDB()`'s own query shape (show.html), `_orgFetchInventory()` or any other
organizer-analytics function, `recordShowTransaction()`, `sdConfirm()`, RLS policies, Trade
Zone's own Realtime usage (`trade-board.html`, `js/trade-zone.js` — untouched, just the
established pattern this borrowed from).

## Export Inventory (session 2026-09-08)

Lets a seller download their own inventory as a spreadsheet — distinct from the Report tab's
`exportReportCSV()`, which exports *sold* transactions, not live listings. This is for moving
inventory into (or backing up from) another platform: Shopify, TCGplayer, Ludex, Flipwise, or
any spreadsheet-based tool.

### Entry point
**"⬇ Export Inventory"** button in the seller's My Inventory toolbar (`#exportInventoryWrap`,
right after `#compCheckBtn`) — seller-only, hidden on the Report tab, following the exact same
show/hide wiring as `#selectAllBtn`/`#compCheckBtn` in `loginAsSeller()`/`loginAsAdmin()`/
`signOut()`/`switchSellerTab()`. Clicking it opens a small dropdown (`#exportInventoryMenu`,
reuses the `.tc-dropdown`/`.tc-dropdown-item` CSS from the Add Card guided picker) with two
choices — **CSV (.csv)** and **Excel (.xlsx)** — closed on an outside click via a
`document`-level listener (`toggleExportInventoryMenu()`/`closeExportInventoryMenu()`).

### Column format — reuses the import spreadsheet's own shape
`EXPORT_INVENTORY_HEADER` is `CS_FIELDS`' exact key order (`Seller, Card Title, Player, Year,
Set, Number, Parallel/Variant, Grade, Grader, Cert #, Condition, Price, Status, Location, Image
URL`) — the same canonical shape `openMapper()`/`applyMapping()` already read on import, and the
shape `ALIAS_MAP`'s "CardShow native" tier auto-matches at `'high'` confidence with zero manual
mapping. Two deliberate consequences of reusing that exact shape rather than inventing a new
export-specific one: (1) re-importing an exported file back into CardShow round-trips perfectly
with no mapping step, and (2) every column header is a generic, recognizable label ("Player",
"Grade", "Price", …) that a seller can hand-map in Shopify's/TCGplayer's/Ludex's/Flipwise's own
import UI — there's no realistic way to build one export shape that auto-matches all four
platforms' own importers natively, so "reuse our own already-proven-portable canonical shape"
was the practical target, not a bespoke per-platform format. **Fingerprint data only, by
design** — `_exportInventoryRowValues(r)` reads straight off the card's identity/asking-price
fields; none of comp-lookup's pricing fields (`compPrice`, `lowPrice`, `highPrice`,
`matchedCard`, `source`, `recentSales`, etc.) are ever written, since those live only in
ephemeral in-memory comp-check state and were never persisted to the card object to begin with.
`Image URL` is always blank — this app doesn't persist card photos anywhere (see "Photo Scan &
Card Fingerprinting" above) — but the column is still emitted so the shape matches the import
template exactly, and other platforms' importers commonly expect that column to exist even when
empty.

### Row scoping
`getExportInventoryCards()` — same checkbox-scoping convention as `getCompCheckCards()`:
checked rows if any are checked, else the seller's whole inventory; **Sold cards are excluded
even from an explicit checked selection**, since this export exists to seed another platform's
*live* listings and a sold card has no business being re-listed there. (Sold history already has
its own export — `exportReportCSV()` on the Report tab.)

### CSV vs. Excel
`exportInventoryCSV()` builds a quoted-CSV string by hand (same `"..."`-escaping convention as
`exportReportCSV()`) and downloads it via a shared `_downloadBlob(blob, filename)` helper.
`exportInventoryXLSX()` uses the same self-hosted SheetJS (`XLSX` global, already loaded via
`/xlsx.full.min.js` for CSV/XLSX *import* — see "XLSX self-hosting" in Shipped below) rather than
adding a second spreadsheet library: `XLSX.utils.aoa_to_sheet()` → `XLSX.utils.book_new()` +
`book_append_sheet()` → `XLSX.write(wb, { bookType: 'xlsx', type: 'array' })` → the same
`_downloadBlob()` path. Filename for both: `cardshow-inventory-{seller}-{date}.{csv|xlsx}`.

### Does not change
`exportReportCSV()`, `openMapper()`/`applyMapping()`/`CS_FIELDS`/`ALIAS_MAP` (read from, never
modified), `getCompCheckCards()` (a separate, near-identical helper — not reused directly,
since export and comp-check are conceptually distinct actions that happen to share the same
checkbox-scoping shape), RLS policies, no new Supabase tables.

## Mobile sidebar toggle moved into nav (session 2026-09-08)

Real seller feedback: saving the app to an iOS home screen ("Add to Home Screen," which opens
in a standalone window with zero browser chrome) made the seller sidebar — My Shows, seller
stats, QR panel — effectively disappear in portrait, only reappearing in landscape.

### Root cause
Not a rendering bug — `#mainSidebar` already had a working mobile toggle
(`toggleSidebar()`/`initSidebarState()`), and the sidebar genuinely does show automatically via
plain CSS at ≥600px width with no toggle needed (nothing hides it above that breakpoint — see
the 600–899px and 900–1023px tablet media queries, which only adjust padding/sizing). Most
modern iPhones' landscape width (852px on iPhone 14/15, for example) sits comfortably above
600px, so rotating to landscape reveals the sidebar for free, with no JS involved. Portrait
width never crosses that threshold, so the sidebar always collapses there — correctly, by
design. The actual problem was **discoverability**: the toggle that opens it in portrait
(previously `"☰ Tools & Stats"`) was a full-width, scroll-away accordion header sitting at the
very top of `.seller-layout`'s content column — not pinned, and not styled like a menu button.
On a real "app-like" iOS home-screen launch there's no browser chrome to teach a user "controls
might be somewhere off-screen," so the expectation resets to native-app conventions: a
persistent header hamburger icon. A plain-text accordion row that scrolls out of view the
moment you touch the page doesn't read as that, so sellers simply never found it.

### Fix
`#sidebarToggle` moved from inside `#view-seller` → `.seller-layout` (only present while that
view was active, and only ever visible above the fold) into `<nav>` itself, which is
`position: sticky; top: 0` and therefore always on-screen regardless of scroll position. Same
element `id`, same `onclick="toggleSidebar()"` — `toggleSidebar()`/`initSidebarState()` needed
**zero changes**, since both already look the element up by ID rather than assuming a DOM
location. Restyled from a full-width text bar (`"☰ Tools & Stats ▾"`, with a `::after`
▾/▴ swap keyed on `.open`) to a small square icon button (`"☰"` only, 34×34px, rounded border) —
`.sidebar-toggle.open` now just fills the button gold instead of swapping glyph content, a
simpler and clearer "currently open" affordance for an icon-only button. Same mobile-only
breakpoints as before (`display:flex` only at ≤599px, `display:none` desktop default) — this
is a relocation and restyle, not a new breakpoint.

**Role visibility switched from CSS to the same JS pattern every other role-gated nav element
already uses** (`#compCheckBtn`, `#exportInventoryWrap`, `#fabAddCard`, etc.) —
`sidebarToggleBtn.style.display = ''` in `loginAsSeller()`, `'none'` in `loginAsAdmin()`/
`signOut()`. The old CSS-only approach (`body.role-admin .sidebar-toggle { display: none
!important }`, inside the ≤479px and ≤599px media queries) relied on a `body.role-admin` class
**that nothing in this codebase actually ever adds to `<body>`** — confirmed by grepping for
`classList.add('role-admin')` and finding no match anywhere. That CSS rule was dead code before
this change and is left in place (harmless, matches a class that's never applied) rather than
touched — removing genuinely-dead CSS elsewhere in this same block was out of scope for this
fix and not something to fix opportunistically without being asked.

### Follow-up fix: cascade regression made the toggle invisible on every viewport (same session)
The restyle above landed with a real bug that made the whole fix a no-op: the new icon-button
rule block (`width: 34px; height: 34px; ...`) also redeclared `display: none;` as its own base
property. That declaration has no media query, and it sits **after** both mobile
`.sidebar-toggle { display: flex; }` overrides in the file — so by plain CSS cascade (equal
specificity, later source wins), it silently overrode both mobile breakpoints unconditionally,
regardless of viewport width, login state, or the inline-style JS gating above. The seller who
reported the original issue re-tested against a real deploy preview and still saw no hamburger
icon at all; multiple rounds of ruling out deploy staleness and browser caching (confirmed via
direct `curl` against the preview URL's served bytes, and confirmed cache headers were
`must-revalidate`) turned up nothing, because the served code was correct — the bug was a
genuine CSS defect present in that exact code from the first push. Found by loading the page in
a headless browser at a mobile viewport and diffing computed `display` before/after manually
clearing the inline style: it stayed `none` either way, then enumerating every CSS rule
matching the element (via `document.styleSheets`) surfaced the duplicate unconditional
`display: none`. **Fixed by deleting the redundant declaration** — the class's hidden-by-default
state was already correctly established by the original, correctly-positioned base rule earlier
in the file (see "Root cause" above); the new block never needed to redeclare it. Verified via
the same headless-browser check that computed `display` now resolves to `flex` at ≤599px once
the inline style is cleared. **Lesson for future CSS edits to this class**: any rule affecting
`.sidebar-toggle`'s `display` property must stay before the two mobile media-query overrides in
source order, or be scoped inside a media query itself — an unconditional rule added after them,
for any reason, silently wins the cascade at all viewports.

### Does not change
`toggleSidebar()`, `initSidebarState()`, `#mainSidebar`'s own show/hide logic, the sidebar's
content (My Shows / stats / QR panel), the 600–899px/900–1023px tablet breakpoints (already
correct — sidebar shows unconditionally there), desktop behavior at all.

## Trade Zone

Guest-friendly, phone-first trading board for a live show floor — post a card photo, get
matched, confirm a two-sided trade, generate a branded share graphic. **Fully standalone**
from the rest of the platform: `trade_posts`/`trades`/`traders`/`share_events` never read
or write `inventory`/`shows`/`show_sellers`/`show_inventory`, and none of the functions or
tables documented elsewhere in this file were touched building this.

### Files
`trade-zone.html` (guest quick-post + board + my-trades, mobile-first) · `trade-board.html`
(venue-monitor live board, and `?report=1` for a lightweight organizer report) ·
`js/trade-zone.js` / `js/trade-board.js` / `js/trade-share.js` · `netlify/functions/trade-og.js`
(OG preview + redirect for `/trade/:id`) · `netlify/functions/expire-trade-posts.js` (hourly
scheduled function) · `supabase/migrations/20260825120000_trade_zone.sql` (schema, storage
buckets, RLS, RPC functions — the only place any of this is defined; nothing is duplicated
into JS).

### Naming deviation from the original design doc
The plan's schema names its show-scoping table `shows` (uuid id, `starts_at`/`ends_at`).
The platform already has a production `shows` table (text id, a single `date` column, no
start/end timestamps — see "Database Schema" above) — reusing it would mean changing a
live table's id type or bolting on columns nothing else uses, which conflicts with Trade
Zone's own "standalone" design decision. The migration instead creates **`trade_zone_shows`**
— same columns as the original design, collision-safe name. An organizer sets up a Trade
Zone show separately from a platform Show; the two are unrelated records today.

### Data model (see the migration for the authoritative definition)
`trade_zone_shows` (name, location, starts_at, ends_at) · `traders` (one row per
`auth.users` identity — anonymous or claimed; handle/phone/claimed_at) · `trade_posts`
(one-sided "I have this to trade" — card_name, condition, looking_for, image_url, thumb_url,
status: open/matched/traded/expired) · `trades` (two-sided — post_a/post_b, trader_a/trader_b,
confirmed_a/confirmed_b, confirmed_at, share_consent_a/b, share_image_url) · `share_events`
(append-only log of share/export actions, no reward-eligibility column — deliberately
deferred until an incentive feature is actually scoped). Storage: `trade-zone-cards`
(posts/{post_id}/original.jpg + thumb.jpg) and `trade-zone-shares` (trades/{trade_id}/card.png),
both public-read.

### Guest identity
`supabase.auth.signInAnonymously()` on first load (`tzEnsureGuestSession()` in trade-zone.js)
— gives a real `auth.uid()` for RLS with zero login friction. A `traders` row is upserted for
that identity immediately. **Prerequisite (manual, dashboard-only):** Authentication → Providers
→ Anonymous must be enabled, or `signInAnonymously()` fails at runtime. **Also required:**
Realtime must be on for the project (default) — the migration adds `trade_posts` and `trades`
to the `supabase_realtime` publication itself, wrapped in `DO` blocks so re-running the
migration doesn't error on "already a member".

### RLS + RPC design — why mutations on `trades` go through RPCs, not direct updates
`trade_zone_shows` is public-read/no-client-write. `traders` and `trade_posts` use plain
per-row RLS (`auth.uid() = id` / `auth.uid() = trader_id`) exactly per the original design's
RLS sketch — normal `db.from(...).insert()/.update()` calls from the client work unmodified.

`trades` is different: **it has no client-facing INSERT or UPDATE policy at all.** The
"trader A can never set confirmed_b" and "confirmed_at only flips once both sides have
confirmed" rules are column-granular, and per-column RLS `WITH CHECK` expressions for that
are fragile and hard to verify. Instead every state change goes through a `SECURITY DEFINER`
RPC that does its own explicit authorization check and only ever touches the caller's own
side:
- `propose_trade(post_a_id, post_b_id)` — caller must own post_a; post_b must be a different
  trader's still-open post in the same show; flips both posts to `'matched'`.
- `confirm_trade(trade_id)` — idempotent; sets the caller's own `confirmed_a`/`confirmed_b`;
  once both are true, sets `confirmed_at` and flips both posts to `'traded'` in the same call.
- `set_trade_share_consent(trade_id, consent)` — sets only the caller's own consent flag.
- `set_trade_share_image(trade_id, url)` — only callable by a party to an already-confirmed
  trade, and only for a URL under that trade's own `trades/{trade_id}/` folder in
  `trade-zone-shares` (defense in depth against writing an arbitrary URL into the row).
- `get_trade_partner_handle(trade_id)` — the *only* way a trader's handle ever crosses into
  the other party's client. `traders` RLS stays "own row only" (so `phone` is never
  incidentally exposed by a broader policy); this function returns just the handle string,
  and only when the trade is confirmed and the handle's owner has `share_consent` on.
- `expire_stale_trade_posts()` — `service_role`-only, called from the scheduled Netlify
  function; flips stale `open`/`matched` posts to `'expired'` 1 day after their show's
  `ends_at`. Rows are never deleted.

**All of the above — including the security-critical paths (forged-post-insert rejection,
direct-update rejection, non-party confirm rejection, handle-sharing consent gating, trader
phone-number isolation, and the share-image URL folder guard) — were verified against a real
local Postgres 16 instance with a minimal Supabase-shape stub (`auth.users`/`auth.uid()`,
`storage.buckets`/`objects`, `supabase_realtime` publication) before this shipped, simulating
two anonymous traders via `SET request.jwt.claim.sub`. The migration also re-runs cleanly
(idempotent `DROP POLICY IF EXISTS` + `CREATE POLICY`, `IF NOT EXISTS` tables/indexes,
guarded realtime `ALTER PUBLICATION`).**

### Show resolution (both trade-zone.html and trade-board.html)
`?show=<uuid>` wins if present; otherwise the show currently in progress (`now` between
`starts_at`/`ends_at`); otherwise the soonest upcoming show; otherwise the most recent past
show. `tzResolveShow()` / `tbResolveShow()` — small, deliberately duplicated (not shared)
since the two pages load independently with no build step to share a module from.

### Phase 1 — quick post
Photo capture mirrors the codebase's existing dual-source convention (`capture="environment"`
input for camera, a second plain `accept="image/*"` input for library — same pattern as
Scan-to-Sell POS / Log a Manual Sale). `_tzResizeImageToBlob()` mirrors `_posCompressImage()`'s
canvas-resize convention but returns a `Blob` (for direct Storage `.upload()`) instead of a
base64 string (for a vision API call) — two passes, 1200px/0.8 for the full image and 300px/0.7
for the thumb. The post's `id` is generated client-side (`crypto.randomUUID()`) *before*
upload so both Storage paths and the `trade_posts` insert can reference the same id in one
round trip.

### Phase 2 — live board
`trade-board.html` is a read-only venue-monitor display — no auth, no interaction, large type,
auto-paginates 6 posts at a time every 8s, subscribes to `postgres_changes` on `trade_posts`
(new posts prepend with a highlight pulse) and `trades` (recount on any change). A personal,
interactive version of the board (with a "Propose Trade" button per post) lives in
trade-zone.html's Board tab instead — the plan's "meant for the venue monitor" framing for
`trade-board.html` reads as passive-display-only, so the interactive one is deliberately a
separate surface.

### Phase 3 — trade completion
Propose (from the Board tab) opens a bottom-sheet picker of the caller's own open posts to
offer; confirms via `propose_trade`. Each side confirms independently from the My Trades tab
via `confirm_trade` — the UI shows "Awaiting your confirmation" / "Waiting on the other
trader…" / "✓ Traded" per side. **Known limitation:** there is no decline/cancel-proposal
path in v1 — a proposed-but-never-confirmed trade leaves both posts `'matched'` (unavailable
for other proposals) indefinitely. Not required by the original acceptance criteria; flagged
here as a natural follow-up if it proves to matter in practice.

### Phase 4 — branded share image
`js/trade-share.js`'s `renderShareSlot()` is injected into each confirmed trade's card in the
My Trades tab. Composites a 1080×1920 canvas (gradient background, both cards' full images —
not thumbnails, for quality at that canvas size — swap icon, card names, handles gated by
`get_trade_partner_handle()`, show name, CardShow wordmark watermark — all drawn, no image
assets needed), uploads to `trade-zone-shares`, writes the URL back via `set_trade_share_image`.
Share buttons map to the plan's exact `share_events.platform` enum (`instagram_story`, `x`,
`download`, `copy_link`) — Web Share API's OS share sheet is a black box that never reports
which app the user actually picked, so the button clicked is logged as the platform, matching
how every other app treats "share intent" logging. A spectator who opens a `/trade/:id` link
and isn't a party to that trade gets a read-only rendering (the finished image only, if one
exists) — no consent checkbox or generate button, since those RPCs would just reject them.

### Phase 5 — public link + OG previews
`_redirects` routes `/trade/:id` → `/.netlify/functions/trade-og?id=:id`. `trade-og.js`
checks the request's User-Agent against a known-crawler regex (Facebook/Twitter/Slack/
Discord/WhatsApp/Telegram/LinkedIn/iMessage/etc.); a real human is 302'd straight to
`trade-zone.html?trade=<id>` without touching the DB. A crawler gets server-rendered HTML
with `og:image` set to the trade's `share_image_url` (falls back to a generic
`/og-trade-zone.png` if the trade isn't found or hasn't generated one yet) and `og:title`/
`og:description` naming the show. Uses the anon key only — the `trades` public-select RLS
policy (`confirmed_at is not null`) already covers what this function needs, no service key
required.

### Phase 6 — claim flow + organizer reporting
"Claim your Trade Zone activity" calls `supabase.auth.updateUser({ email, password })` on the
still-anonymous session — Supabase's native anonymous → permanent upgrade converts the
session **in place**, same `auth.uid()`, so every `trade_posts`/`trades` row already tied to
that identity carries over with zero migration (this is *why* anonymous auth was chosen over
a hand-rolled device-token scheme, per the original plan's own rationale). Organizer reporting
is `trade-board.html?report=1` — trade count, confirmed-trade count, `share_events` count for
the show, and a most-traded-cards list (grouped by normalized `card_name` text, since posts
don't carry structured player/set fields — this is a casual free-text flow by design).

### Local testing
```bash
# Apply the migration to a local/dev Supabase project:
supabase db push
# or paste supabase/migrations/20260825120000_trade_zone.sql into the SQL editor.

# Then visit:
#   /trade-zone.html?show=<trade_zone_shows.id>   (guest flow)
#   /trade-board.html?show=<id>                    (venue monitor)
#   /trade-board.html?show=<id>&report=1           (organizer report)
```
The migration seeds one demo `trade_zone_shows` row ("MLP Card Show (Trade Zone demo)") so
both pages have something to resolve to with no `?show=` param on a fresh project.

## Inventory Template Vendor Feedback — Grader Coverage, Serial Number / Print Run Size, Features (session 2026-09-23)

A seller ran the CSV/XLSX import flow end-to-end and reported three gaps, all addressed in
this session. A fourth item from the same feedback — a real data-corruption bug found while
scoping the grader work — was fixed first, independent of the rest.

### Grader silent-corruption bug (fixed) + expanded grading-company coverage
`validateAndNormalizeCard()` previously coerced *any* grader not in the hardcoded
`VALID_GRADERS` list (`['PSA', 'BGS', 'CGC', 'SGC']`) to `'PSA'` on every load/import —
silently, with only a `console.warn`. This ran on every card, every time it was normalized,
not just on import — a card hand-entered or imported with grader `GMA`, `HGA`, `TAG`, or
`Arena Club` was being mislabeled as PSA-graded on an ongoing basis, not just failing to
import cleanly. Fixed: `VALID_GRADERS` expanded to
`['PSA', 'BGS', 'CGC', 'SGC', 'TAG', 'HGA', 'GMA', 'Arena Club']`, and an unrecognized grader
is now **preserved exactly as entered** (free text) rather than coerced — the known-list
check is now advisory (picks which dropdown option pre-selects) rather than a data-mangling
gate. A known grader still normalizes to `VALID_GRADERS`' own canonical casing (`"psa"` →
`"PSA"`, `"arena club"` → `"Arena Club"`).

Every hardcoded grader `<option>` list in the app was updated to the same expanded set, and
every one except the buyer-facing filter gained an **"Other…"** option that reveals a
free-text input for any grading company name not on the list:
- `#ac_grader` (Add Card) + `#ac_grader_other_wrap`/`#ac_grader_other`
- `#cem_grader` (Edit Card) + `#cem_grader_other_wrap`/`#cem_grader_other`
- `#posRGrader` (Scan-to-Sell POS raw entry) + `#posRGraderOtherWrap`/`#posRGraderOther`
- `#mslGrader` (Log a Manual Sale) + `#mslGraderOtherWrap`/`#mslGraderOther`
- Bulk scan review's per-card grader `<select>` (`bulkScanCardBlockHTML()`) + a
  `[data-grader-other-row]` free-text input (`[data-field="graderOther"]`)
- `#filterGrade` (buyer browse filter) — expanded list only, **no** Other option (a filter has
  no free-text concept); `filterBuyer()`'s exact-grader match now checks against
  `VALID_GRADERS` instead of a separately hardcoded `['PSA','BGS','CGC','SGC']` array

Shared helpers (app.html, right after `validateAndNormalizeCard()`): `_graderOtherToggle(selectEl,
wrapId)` shows/hides the paired free-text input on `<select>` change; `_resolveGraderValue(selectId,
otherId)` returns the free-text value when `__OTHER__` is selected, else the select's own value —
called from `saveAddCard()`, `saveCEM()`, `posInsertAndOpenDrawer()`, `confirmManualSale()`, and
`confirmBulkScanReview()` in place of reading the `<select>`'s `.value` directly;
`_setGraderFieldValue(selectId, otherId, wrapId, value)` is the inverse — populates a select+Other
pair from a stored card value, selecting "Other…" and filling the free-text input when the value
isn't one of `VALID_GRADERS` (used by `openCEM()` and the vision-fill paths in `posShowReview()`/
`_mslApplyVisionResult()`, replacing direct `.value =` assignment that would previously leave an
unrecognized vision-read grading company silently unselected).

`CS_FIELDS`' `Grader` hint updated to `'PSA, BGS, CGC, SGC, and others — enter any grading company
name'`. The downloadable template's `Grader` column data validation list (Inventory sheet, was
`PSA,BGS,CGC,SGC,TAG,Arena Club` — already ahead of its own Column Guide text) expanded to the
full 8-grader set and remains non-blocking (`showErrorMessage=False` — typing an unlisted grader
was already allowed, confirmed by the vendor's own report); the Column Guide's Grader row updated
to say the dropdown isn't limited to the listed options.

### Serial Number / Print Run Size — new fields, separate from Card Number
`Number`/`card_number` was overloaded to mean either a checklist card number (`#101`) *or* a
print-run fraction (`4/102`) — `ALIAS_MAP` even mapped a source column literally named
`Print Run` into `Number`. A card numbered `043/99` had nowhere clear to go. Fixed with two new
fields, both required to distinguish from `Number`, not replace it:
- **`Serial Number`** (`card['Serial Number']` in memory, `serial_number text` in DB) — the
  specific numbered copy, e.g. `"043"`. Kept as text (not parsed to an integer) to preserve a
  leading zero a seller may consider meaningful.
- **`Print Run`** (`card['Print Run']` in memory — CS_FIELDS label "Print Run Size",
  `print_run_size integer` in DB) — the total copies made, e.g. `99`.

Wired into: `CS_FIELDS` (`Number`'s hint clarified to explicitly say it's *not* the print
run), `ALIAS_MAP` (`/^print\s*run(\s*size)?$/i`, `/^numbered\s*to$/i`, `/^\/#$/i` →
`'Print Run'`; `/^serial\s*number$/i` → `'Serial Number'`; the old
`[/^print\s*run$/i, 'medium', 'Number']` entry that caused the original conflation is gone —
a source column literally named "Print Run" now maps to `Print Run Size`, not `Number`), Add
Card modal (`#ac_serial_row` — `#ac_serial`/`#ac_print_run`, card-type-only, toggled by
`acSetType()`/`_acShow()` alongside `ac_number_col`/`ac_parallel_row`), Edit Card modal
(`#cem_serial`/`#cem_print_run`), `cardToDbRow()`/`dbRowToCard()`, `EXPORT_INVENTORY_HEADER`/
`_exportInventoryRowValues()`, and the downloadable template (both columns added to the
Inventory sheet after `Number`/before `Parallel/Variant`, plus Column Guide rows spelling out
the distinction with a worked example: `Number=12, Serial Number=043, Print Run Size=99` for
a card printed "12" on the checklist and numbered 043/99).

### Features — fixed-vocabulary multi-select (RC / Auto / Relic / Patch / Refractor / 1st Edition / Short Print)
`Auto`/`Autograph` and `RC`/`Rookie` were low-confidence-mapped into `Parallel/Variant` in
`ALIAS_MAP`, which either got missed on import (low confidence often means unmapped) or, if
accepted, got jammed into a field that already means something else. Fixed with a new
`Features` field — **a fixed vocabulary stored as `text[]`, not free text** — free text drifts
("RC/Auto" vs "Rookie Autograph") and stops being reliably filterable.

- `FEATURES_VOCAB` (app.html, next to `VALID_GRADERS`) — `['RC', 'Auto', 'Relic/Memorabilia',
  'Patch', 'Refractor', '1st Edition', 'Short Print']`.
- `FEATURES_SYNONYMS` — a lowercase-keyed synonym map (`rookie`/`rookie card` → `RC`,
  `autograph`/`autographed`/`signed` → `Auto`, `relic`/`memorabilia` → `Relic/Memorabilia`,
  `first edition`/`1st ed` → `1st Edition`, `sp` → `Short Print`, etc.) so a source column's
  literal cell value (not just the header name) resolves to the fixed vocabulary.
- `_parseFeaturesString(str)` — splits on commas, matches each token against
  `FEATURES_SYNONYMS` case-insensitively, dedupes. **Unmatched tokens are silently dropped, not
  invented as new vocabulary** — a source column whose cell values are booleans (`Y`/`TRUE`)
  rather than descriptive text won't populate `Features`, which is the correct degrade (never
  guessing wrong) rather than the alternative of always tagging every row.
- `_getCheckedFeatures(containerId)` / `_setCheckedFeatures(containerId, features)` — read/write
  helpers for the checkbox group UI.
- **UI: a checkbox group, not `<select multiple>`** (per the build spec's own reasoning — a
  multi-select dropdown is a poor mobile experience) — `.features-checkbox-group`/
  `.feature-chip` (new CSS, uses `var(--accent)`, not the non-existent `var(--gold)` — see the
  Critical Note in the Trading Card API section). `#ac_features_group` (Add Card, card-type-only
  via `#ac_features_row`) and `#cem_features_group` (Edit Card) render the same 7 chips.
- **Import**: `CS_FIELDS` gained a `Features` entry; `ALIAS_MAP` gained
  `[/^features$/i, 'high', 'Features']`, and the existing `Auto`/`Autograph` and
  `RC`/`Rookie / Rookie`-style entries were re-pointed from `Parallel/Variant` to `Features`
  at `'medium'` confidence (up from `'low'`, now that they have a correct home). `applyMapping()`'s
  generic per-header loop special-cases `destKey === 'Features'`: since more than one source
  header can legitimately map to `Features` in the same file (a dedicated `Features` column
  *and* separate `Auto`/`RC` columns from e.g. a Ludex export), values are **accumulated** via
  `_parseFeaturesString()` + dedupe rather than the generic loop's normal last-header-wins
  overwrite — the one field where that overwrite behavior would silently drop data.
- `cardToDbRow()`/`dbRowToCard()` — `features: text[]`, `null` (not `[]`) when nothing is
  checked, matching this file's null-over-empty convention for other unset optional columns.
- `EXPORT_INVENTORY_HEADER`/`_exportInventoryRowValues()` — exported as a comma-joined string
  (`r.Features.join(', ')`), matching the import format for round-trip consistency.
- Downloadable template — `Features` column added to the Inventory sheet (after
  `Parallel/Variant`) and a Column Guide row explaining the fixed vocabulary and
  comma-separated format.

### Downloadable template — rebuilt, not hand-edited
`downloads/CardShow_Inventory_Template.xlsx`'s `Inventory` sheet (19 columns now — `Serial
Number`/`Print Run Size` after `Number`, `Features` after `Parallel/Variant`) and `Column
Guide` sheet were regenerated from a Python/openpyxl script rather than edited via
`insert_cols`/`insert_rows` — those don't reliably shift data validations, column widths, or
row-banding formatting on an existing 699-row sheet, and a full rebuild from captured style
values (header/hint/example-row/banded-row styling, the three list data validations, column
widths) was safer than trusting an in-place column insert on a file with that much existing
formatting. The 13 example rows were kept and extended: two (Gold Prizm /10, Gold Auto /50)
now demonstrate Serial Number/Print Run Size on a genuinely numbered parallel; several others
demonstrate `Features` (`RC`, `Auto`, or both) independent of a print run.

### Deliberately not included in this session (need a product decision first)
Same vendor feedback also asked for: quantity tracking for duplicate items, AI-assisted title
parsing into fields, and a browsable card-type/category taxonomy (Sports > sport, TCG > game,
Non-Sport). None of these are in this session's scope — each needs a product decision before
it's buildable, raised separately from this build.

## Category / Subcategory Taxonomy (session 2026-09-23)

Real gap surfaced by the vendor feedback above: no way to sort/browse inventory by card type
(Sports > sport, TCG > game, Non-Sport > franchise) other than free-text search. Researching
this found that CardShow already had a sport-detection system, but it was narrower and less
reliable than it looked — this session adds real structured `category`/`subcategory` fields as
the source of truth, keeping the existing heuristics as a best-effort pre-fill/fallback for
cards that don't have them set yet.

### What was actually there before this session (confirmed by reading the code)
Two separate, independently-maintained classification functions existed:
- `detectSport(r)` — UI badge only. Five possible values total: `Basketball 🏀`, `Football
  🏈`, `Baseball ⚾`, `Hockey 🏒`, `TCG 🃏`, or `—`. Every TCG — Pokémon, Magic, Yu-Gi-Oh!, One
  Piece, Lorcana, all of them — collapsed into one `TCG 🃏` bucket. No Soccer, no golf/combat-
  sports/motorsports, no non-sport bucket at all (Marvel/Star Wars/Disney had nowhere to go).
- `detectCardSport(card)` — API-routing for `comp-lookup.js`. **Real bug, confirmed and
  fixed**: its `TCG_KEYWORDS` list matched terms for Magic, Yu-Gi-Oh, Lorcana, One Piece, and
  Digimon, but any match on *any* of them returned the literal hardcoded string `'Pokemon'`.
  A Lorcana or MTG card's comp-price lookup was being routed and its `show_floor_transactions.
  sport` snapshot labeled as Pokémon.
- The import mapper actively discarded an explicit `Sport` source column
  (`[/^sport$/i, 'low', '__SKIP__']` in `ALIAS_MAP`) — even a vendor spreadsheet with clean
  sport/category data lost it on import.
- `inventory.sport` (and the matching column on `show_floor_transactions`) was the only
  persisted classification — a single free-text field, written only by the "Validate Sport"
  pass or the buggy heuristic above.

### Reading `comp-lookup.js` before touching `detectCardSport()`
Per the build spec's own instruction, `netlify/functions/comp-lookup.js`'s `lookupComp()`
router was read in full before changing anything, to confirm exactly how it uses the `sport`
value it's sent:
- `isPokemon = resolvedSport === 'Pokemon'` (exact string) → routes to pokemontcg.io, falling
  back to the generic TCG API on a miss.
- `isTCG = TCG_SPORTS.includes(resolvedSport)`, where `TCG_SPORTS = ['Pokemon', 'MTG', 'Magic',
  'Yu-Gi-Oh', 'Lorcana', 'One Piece', 'Dragon Ball', 'Digimon', 'Flesh and Blood']` (exact
  strings, no accents, no exclamation points) → routes to the generic TCG API
  (`lookupTCGApi()`), which is **not** Pokémon-specific — it already correctly prices Magic/
  Yu-Gi-Oh/Lorcana/One Piece/Dragon Ball/Digimon/Flesh and Blood cards today.
- Anything else falls into the sports pricing chain (Card Hedge → CardSight → PriceCharting).

This confirmed the bug was real but partially self-healing by accident: a non-Pokémon TCG card
mislabeled `'Pokemon'` would miss on pokemontcg.io and fall back to the correct generic TCG
API anyway — so pricing usually still worked, at the cost of one wasted pokemontcg.io call per
card. The genuinely broken part was the **label itself**: `detectCardSport()`'s return value is
also written directly to `show_floor_transactions.sport` (`recordShowTransaction()`,
`recordManualSaleTransaction()`), so every Magic/Yu-Gi-Oh/Lorcana/One Piece/Digimon sale was
being permanently mislabeled `Pokemon` in the immutable transaction ledger, not just routed
inefficiently. It also confirmed the fix is safe: restructuring the TCG keyword match into
per-game groups that each return their own game's name, instead of a hardcoded `'Pokemon'`,
strictly improves both routing (skips the wasted pokemontcg.io call) and labeling, since every
one of those per-game names is already a literal entry in `comp-lookup.js`'s own `TCG_SPORTS`
array — no changes to `comp-lookup.js` itself were needed or made.

A second, pre-existing false-positive was caught in the process and fixed alongside it: the old
keyword list matched the bare substring `'magic'`, which would false-positive on a real, common
card like a **Magic Johnson** basketball card (his own name contains "magic"). The rebuilt
match requires `/\bmtg\b/` or `/magic\s*:?\s*the\s+gathering/` instead of a bare "magic"
substring — narrower and strictly more correct, not a scope expansion.

### Category / subcategory vocabulary
Based on TCGplayer's own bestselling-games data by GMV and common non-sport hobby categories:
- **Sports**: Baseball, Basketball, Football, Hockey, Soccer, Golf, Boxing, MMA/UFC, Wrestling,
  Racing/Motorsports, Tennis, Other Sport. (Wrestling defaults to Sports — genuinely ambiguous
  between athletic competition and scripted entertainment, but commonly tracked as a sport in
  price guides; a one-line change if this call should go the other way.)
- **TCG**: Pokémon, Magic: The Gathering, Yu-Gi-Oh!, One Piece Card Game, Disney Lorcana,
  Digimon Card Game, Dragon Ball Super Fusion World, Gundam Card Game, Flesh and Blood, Star
  Wars Unlimited, Weiss Schwarz, Union Arena, Other TCG. Deliberately not exhaustive — the
  commercially dominant games by sales volume, with `Other TCG` free text catching the long
  tail; expand later if a specific game shows up often enough in `Other TCG` entries.
- **Non-Sport**: Marvel, Star Wars, Disney, DC, Star Trek, Other Non-Sport.

`CATEGORY_SUBCATEGORIES` (app.html, right after the Features helpers) is the single canonical
copy of this vocabulary — shared by the Add/Edit Card cascading dropdowns, the import mapper's
Category inference, and both detection functions. Not duplicated per call site.

### Schema
See "Pending DB Migrations" above for the exact SQL. `category`/`subcategory` added to both
`inventory` and `show_floor_transactions` — the latter for the same reason it already carries
`sport`: the immutable transaction record, and organizer/analytics reporting, shouldn't need to
join back to `inventory` for a row that may have since changed. `sport` is **not** dropped —
left in place, deprecated, no longer written to by `cardToDbRow()`/`recordShowTransaction()`/
`recordManualSaleTransaction()` going forward (all three now write `category`/`subcategory`
instead; `sport` stays populated only from whatever wrote it historically, e.g. the "Validate
Sport" pass). Both tables' inserts/updates strip `category`/`subcategory` and retry on the same
`PGRST204`-detection pattern as every other not-yet-migrated column in this app.

### Add Card / Edit Card modals
Two cascading `<select>`s, not one flat list — `#ac_category`/`#ac_subcategory` (Add Card,
right under Card Title, applies to all item types — card/sealed/lot, not gated behind
`acSetType()`'s card-only rows the way Serial Number/Features are, since a sealed box or a lot
can be classified the same way a single card can) and `#cem_category`/`#cem_subcategory` (Edit
Card, mirrored). Each ends in an `Other …` option (`__OTHER__`-style, but using the literal
"Other Sport"/"Other TCG"/"Other Non-Sport" list entries as the sentinel, matched via
`/^Other/`) that reveals a free-text input (`#ac_subcategory_other`/`#cem_subcategory_other`).

Shared helpers (app.html, right after `SUBCATEGORY_TO_ROUTING_SPORT`): `_updateSubcategoryOptions()`/
`_toggleSubcategoryOther()` (repopulate/toggle, called by both modals' `ac`/`cem`-prefixed thin
wrappers), `_resolveSubcategoryValue(subId, otherId)` (returns the free-text value when an
`Other …` option is selected — that literal string is a UI affordance for revealing the input,
never a value that should land in the database — else the select's own value), and
`_setCategoryFieldValue(catId, subId, otherId, otherRowId, category, subcategory)` (populates
the pair from stored values on open; falls back to that category's `Other …` option with the
free-text input filled when the stored subcategory isn't in `CATEGORY_SUBCATEGORIES`, so a
value saved before this vocabulary existed still round-trips instead of silently resetting).

**Pre-fill on open**: `openCEM()` prefers the card's own `Category`/`Subcategory`; if neither is
set (legacy inventory), falls back to a best-effort guess via `_categoryFromSportGuess(detectSport(card))`
— parses a `detectSport()`-style badge label back into `{category, subcategory}` against the
same `CATEGORY_SUBCATEGORIES` table. Always just a pre-fill the seller can override, never a
locked value — same "confident guess, human confirms" pattern already used elsewhere in this
app (bulk scan review, manual sale photo ID). `openAddCard()` just resets both fields to blank
— a new card has nothing to pre-fill from. **Scoped down from the build spec's own phrasing**:
the spec also described pre-filling "when opening the modal from a bulk-scan/CSV-imported row,"
but neither bulk scan review nor CSV import in this app actually opens the Add Card modal per
row (bulk scan has its own inline card blocks; CSV import writes straight to `inventory[]`) —
so that part doesn't apply to this app's actual architecture and wasn't built, matching this
file's established practice of noting a spec/architecture mismatch rather than forcing a
literal-but-inapplicable implementation.

`saveAddCard()`/`saveCEM()` read `Category` directly from the select, and `Subcategory` via
`_resolveSubcategoryValue()` — never the raw select value, so an `Other …` selection never
writes its own sentinel label instead of the seller's typed text.

### Import mapper + export + downloadable template
- `CS_FIELDS` gained `Category`/`Subcategory` entries.
- `ALIAS_MAP` gained `/^category$/i` → `Category` and `/^subcategory$/i`/`/^game$/i`/
  `/^franchise$/i`/`/^tcg$/i` → `Subcategory`, all `'high'` confidence. The old
  `[/^sport$/i, 'low', '__SKIP__']` entry — which discarded an explicit Sport column entirely —
  now maps to `Subcategory` at `'low'` confidence instead of being thrown away. If a source
  file's Sport column actually holds broad-category values (`"Sports"`, `"TCG"`) rather than a
  specific sport/game name, that's a source-file data-quality issue the mapper can't resolve —
  same low-confidence treatment as any other ambiguous field, not something worth special-
  casing.
- **Import-time Category inference** (`applyMapping()`): a row with a `Subcategory` value but
  no explicit `Category` gets `Category` inferred by checking which `CATEGORY_SUBCATEGORIES`
  list contains a case-insensitive match — the same lookup table the UI dropdowns use, not a
  separate hardcoded list. Left blank, never guessed, when the value doesn't match a known
  subcategory.
- `cardToDbRow()`/`dbRowToCard()` — `category`/`subcategory` mapped in both directions,
  following the exact pattern already used for every other field.
- `EXPORT_INVENTORY_HEADER`/`_exportInventoryRowValues()` — both columns added (after
  `Features`), so exported inventory round-trips cleanly back through the importer.
- Downloadable template — `Category`/`Subcategory` columns added to the `Inventory` sheet
  (after `Features`, before `Grade`), rebuilt via the same Python/openpyxl script convention as
  the Serial Number/Print Run Size/Features rebuild above (not hand-edited, not `insert_cols`,
  for the same "doesn't reliably shift data validations/widths/banding on a ~700-row sheet"
  reasoning). `Category` gets a flat, non-blocking `Sports,TCG,Non-Sport` data-validation
  dropdown (low-risk to constrain, only 3 values). **`Subcategory` deliberately gets no data
  validation at all** — a cascading/dependent dropdown (Excel's INDIRECT+named-range approach
  for a dropdown whose options depend on another cell's value) is fragile to hand-maintain
  across CSV/XLSX and easy to break silently when the template is edited later; instead the
  `Column Guide` sheet lists the full reference vocabulary so a vendor filling the template by
  hand can see the options without the spreadsheet enforcing them. All 13 example rows were
  extended with real Category/Subcategory values (Sports/Baseball, Sports/Basketball, Sports/
  Football, TCG/Pokémon, matching each example's actual content).

### `detectSport(r)` — UI badge
Now checks `r.Category`/`r.Subcategory` first, rendering the badge directly via
`categoryBadgeLabel(category, subcategory)` — a new small helper mapping subcategory → emoji
(`SUBCATEGORY_EMOJI`, falling back to a per-category default `CATEGORY_DEFAULT_EMOJI` for any
subcategory without a specific icon, including a seller's free-text `Other …` value) and
formatting `"{subcategory} {emoji}"`. Only falls through to the existing player-name/brand-
keyword heuristics when both fields are unset — same "trust the explicit/imported field before
guessing" priority this function already gave the legacy `card.Sport` check, just one tier
higher since category/subcategory is a real structured field.

The brand/set-name keyword fallback (lowest-priority tier) gained new lines for `one piece`,
`lorcana`, `digimon`, `dragon ball`, `gundam` (TCG) and `marvel`, `star wars` (Non-Sport — also
covers "Topps Chrome Star Wars"-style titles, which contain "star wars" as a substring). **No
hand-maintained player/character-name lists were built for these**, unlike the four major
sports — that approach is already a documented maintenance burden for just four sports (see
the Donruss/Kenny Lofton gap earlier in this file) and isn't worth extending to a dozen more
categories when the real fix is a seller setting the structured fields directly. This matches
the build spec's own explicit scoping.

### `detectCardSport(card)` — API routing
Now checks `card.Category`/`card.Subcategory` first (same priority order as `detectSport()`),
mapped through a new `SUBCATEGORY_TO_ROUTING_SPORT` lookup — **not** a pass-through, since
`comp-lookup.js`'s `isPokemon`/`isTCG` checks are exact-string against its own `TCG_SPORTS`
array, which uses different casing/accents than this app's display vocabulary (`'Pokemon'`, no
accent, vs. our `'Pokémon'`; `'Magic'` vs. our `'Magic: The Gathering'`, etc.). Subcategories
not in `comp-lookup.js`'s `TCG_SPORTS` list (Gundam, Star Wars Unlimited, Weiss Schwarz, Union
Arena, any Non-Sport franchise) map to `''` — the same "unpriceable, falls through to the
sports chain" behavior a blank/unrecognized sport already got before this session, not a
regression. Falls through to the legacy `card.Sport`/`card.sport` check, then to keyword
detection — now restructured into per-game groups (see the bug writeup above) instead of a
single hardcoded `'Pokemon'` return.

### Backfill (one-time, run manually — not auto-executed by this session)
For existing rows carrying only the legacy `sport` value:
```sql
UPDATE inventory
SET category = CASE
  WHEN sport ILIKE '%basketball%' THEN 'Sports'
  WHEN sport ILIKE '%football%'   THEN 'Sports'
  WHEN sport ILIKE '%baseball%'   THEN 'Sports'
  WHEN sport ILIKE '%hockey%'     THEN 'Sports'
  WHEN sport ILIKE '%tcg%'        THEN 'TCG'
  ELSE NULL
END,
subcategory = CASE
  WHEN sport ILIKE '%basketball%' THEN 'Basketball'
  WHEN sport ILIKE '%football%'   THEN 'Football'
  WHEN sport ILIKE '%baseball%'   THEN 'Baseball'
  WHEN sport ILIKE '%hockey%'     THEN 'Hockey'
  ELSE NULL  -- see note below — legacy TCG rows deliberately NOT defaulted to any game
END
WHERE category IS NULL AND sport IS NOT NULL;
```
**Why legacy TCG rows get `subcategory = NULL`, not a guessed game**: the legacy `sport`
column's only TCG value was the generic `'TCG'` bucket — it never recorded which game.
Defaulting every legacy TCG row to `'Pokémon'` specifically (the build spec's own draft
considered this) would be actively wrong for the Magic/Yu-Gi-Oh/Lorcana rows mixed into that
same bucket — exactly the kind of confidently-wrong guess this whole session's `detectCardSport()`
fix was written to stop making. `subcategory IS NULL` for these rows is an honest "we know it's
TCG, we don't know which game," not a confidently wrong one. Run this migration only after
confirming it matches the seller's/organizer's expectations for their existing data — it's
documented here for reference, not auto-applied.

### Not built this session (per spec)
Buyer-facing browse filter by Category/Subcategory (the actual reason the vendor asked for
this — the natural fast-follow, layered on top of data that has to exist first); organizer
analytics breakdown by category; hand-maintained player/character-name detection lists for the
new TCG/non-sport subcategories (see `detectSport()` above); expanding the TCG subcategory
dropdown beyond the current list.

## Buyer-Facing Category / Subcategory Filter (session 2026-09-24)

The fast-follow flagged above — lets a buyer narrow the grid to Sports vs. TCG vs. Non-Sport,
then (once one of those is picked) drill into the specific sport/game/franchise actually
present, across all three buyer-facing surfaces: the in-app Buyer view (`app.html`), the
public share-link page (`show.html`), and a seller's own storefront (`seller-browse.html`).

### A real gap found before writing any filter UI
Checking first (per this codebase's own established discipline before touching adjacent
surfaces) found that the original Category/Subcategory Taxonomy session only touched
`app.html` — `show.html` and `seller-browse.html` had **zero** awareness of `category`/
`subcategory`: neither file's DB fetch selected those columns, neither file's `detectSport()`
copy checked them, and neither had the `CATEGORY_SUBCATEGORIES` vocabulary at all. A seller
picking a Category/Subcategory in Add/Edit Card (app.html) had no visible effect on either
public-facing surface until this session. All three gaps are closed here, duplicated per this
codebase's no-shared-module convention (matching how the sport-detection bugs were fixed
independently in all three files' `detectSport()` copies previously).

### Effective category resolution
Every surface needs a `{category, subcategory}` for a card that may or may not have the
structured fields set yet (most existing inventory doesn't). Each file has its own
`_effectiveCardCategory(r)`:
- Prefers `r.Category`/`r.Subcategory` when set (the seller's own classification).
- Otherwise reverse-looks-up `detectSport(r)`'s existing heuristic-derived badge/label against
  the locally-duplicated `CATEGORY_SUBCATEGORIES` vocabulary — the exact same "confident guess,
  never trusted over the real field" pattern `app.html`'s `_categoryFromSportGuess()` already
  used for the Add/Edit Card modal pre-fill. A card `detectSport()` can't place at all (e.g.
  item_type sealed/lot, or a genuinely unclassifiable title) returns `null` and is correctly
  excluded once a specific filter is active, rather than silently matching everything.

`detectSport(r)` itself was updated in all three files to check `r.Category`/`r.Subcategory`
first, ahead of every keyword/player-name heuristic — `show.html`'s and `seller-browse.html`'s
copies didn't have this check yet (only `app.html`'s did, from the original taxonomy session);
now all three match.

### DB fetch changes — and graceful degradation for a not-yet-migrated project
`app.html`'s `loadBuyerInventoryFromDB()` and `show.html`'s `fetchInventoryFromDB()` both use an
explicit column-list `SELECT` (not `select('*')`) — `category`/`subcategory` had to be added to
both lists. Unlike an INSERT/UPDATE against a missing column (which degrades via
`_isMissingScanColumnError()`'s strip-and-retry, see "Pending DB Migrations" above), a `SELECT`
of a nonexistent column throws immediately and would otherwise take down the **entire** buyer
grid over two optional filter fields — not the failure mode a filter feature should ever cause.
Both functions now retry once, stripped of just those two columns, on an error whose message
mentions them. `seller-browse.html` already used `select('*')`, so no fetch change was needed
there — only its own row-mapping object (which builds specific named fields off the wildcard
row) needed `Category`/`Subcategory` added.

### app.html — Browse tab
Two new `<select>`s in the existing `.filter-bar` (`#filterCategory`, `#filterSubcategory`,
between search and the Grade filter — grid updated to 7 columns) — matches this bar's existing
dropdown-based convention (Grade/Seller/Price). `#filterSubcategory` is populated by
`renderCategoryFilterOptions()` from what's actually in `showInventory` (never the full static
vocabulary — same "don't show a choice with zero matching cards" convention
`renderShowSelectorBuyer()`'s seller list already follows), scoped to the selected Category or
across all categories when none is picked yet. Wired into `filterBuyer()`/`clearFilters()` and
into every place `renderShowSelectorBuyer()` already runs (`joinShow()`, the live-sync refresh,
`skipBuyerShowPicker()`) so the subcategory options stay current as inventory changes mid-show.

### show.html — two-tier chip drill-down
Extends the existing single-tier sport-chip mechanism (`#sportFilters`, now `#categoryFilters`)
into two tiers, matching this page's existing chip-based convention rather than introducing a
dropdown paradigm it didn't have: a top row (All/Sports/TCG/Non-Sport, `buildCategoryChips()`)
and a second row (`#subcategoryFilters`, `buildSubcategoryChips()`) that appears only once a
category chip other than "All" is active and more than one subcategory actually exists within
it — e.g. picking TCG reveals Pokémon/Magic: The Gathering/whatever else is actually in this
show's inventory, never the full vocabulary. `_browseActiveSport` split into
`_browseActiveCategory`/`_browseActiveSubcategory`; `setSportFilter()` split into
`setCategoryFilter()`/`setSubcategoryFilter()` (picking a new top-level category always clears
the subcategory drill-down). Both tiers collapse to nothing when the show has only one
category/subcategory, same as the original single-tier chip list already did.

### seller-browse.html — storefront filter bar
Replaces the old flat `#filterSport` select (Basketball/Football/Baseball/Hockey/TCG only, no
Non-Sport, no TCG drill-down) with the same `#filterCategory`/`#filterSubcategory` pair
`app.html` uses — matches this page's own select-based filter-bar convention (`.filter-bar` here
is `flex-wrap`, not a fixed grid, so no CSS layout change was needed to add the second select).
`renderCategoryFilterOptions()`/`_sbCategoryChanged()` mirror `app.html`'s exactly, scoped to
`sellerInventory`. `renderActivePills()`'s removable filter chips and `clearFilters()` both
updated to reference the two new fields instead of the removed `filterSport`.

### Verified with a headless browser
All three surfaces tested end-to-end (not just read through): `app.html`'s demo buyer flow —
selecting Sports correctly scoped the subcategory dropdown to Baseball/Basketball/Football/
Hockey (data-driven, no TCG/Non-Sport shown since the demo data has none), selecting a specific
subcategory correctly narrowed results, selecting TCG correctly returned zero results rather
than erroring; `show.html`'s two-tier chips against synthetic mixed-category data — selecting
TCG correctly narrowed 5→2 cards and revealed exactly the two TCG subcategories present (not
Baseball, not Marvel); `seller-browse.html`'s demo storefront — identical select-based
behavior to `app.html`. `Clear` correctly resets both new fields on all three surfaces.

### Does not change
Organizer analytics breakdown by category (still flagged as a separate future item, not this
one), `_orgFetchInventory()` or any other analytics function, the Add/Edit Card modal
Category/Subcategory dropdowns from the original taxonomy session, RLS policies, no new
Supabase tables or migrations (reuses the existing `category`/`subcategory` columns and their
existing migration).

## Trust Check via GTCR (session 2026-09-25)

Integration with the Global Trading Card Registry (thegtcr.com, run by the CTCA / Nick Jarman),
built from Build Spec v3. **Nothing Kapture-related exists in this repo.** The spec's "mirror the
locked Kapture flow" was followed in behavior (insert + publish triggers, flag badge, confirm-removal
or dispute-and-keep, fail open), but there was no Kapture code to share. `cert_trust_checks.source`
leaves room for a second provider.

### Keys and endpoints
Base `https://thegtcr.com/functions/` (confirmed live: returns 401 without a key; POST accepted).
Two keys, each used by exactly one function, never mixed:
- `gtcr-trust-check.js` uses `GTCR_READ_API_KEY` for `trustCheckApi`.
- `gtcr-registry.js` uses `GTCR_WRITE_API_KEY` for `registerCardApi` and `removeRegistrationApi`.
Every call sends `partner_id` (`GTCR_PARTNER_ID`, default `cardshow`). **Pending with GTCR:** confirm the
string, and complete onboarding to get the write key.

The Trust Check request is a JSON POST body `{cert_number, grading_company, partner_id}` (confirmed
live). `matched` = a stolen or lost report. A dispute alone is stored but never flags. GTCR's
`reports.active_count` counts open disputes too (since 2026-09-25), so it only decides a match when
the response has no `card_status` at all.

### Phase 1 — Trust Check (live once `GTCR_READ_API_KEY` is set)
- **Insert:** `insertCardToDB()` fires `gtcrCheckCard(card, id, 'insert')`, which covers Add Card, POS,
  and bulk scan. CSV/XLSX import calls `_gtcrQueueChecks()` with 3 concurrent workers. Only non-sold
  cards with a cert # and a grader are checked. A Manual Sale's already-sold card is skipped.
- **Publish:** `_autoPublishCardToShow()` now awaits `_gtcrClearForPublish()`. That reuses an
  in-flight insert check, or any check from the last 60s, and otherwise re-checks. `sellerPublishToShow()`
  skips cards already flagged. The admin `publishShowInventoryToDB()` excludes `trust_flag='flagged'`
  rows; if the column is missing, it falls back to no filter.
- **On a match**, the server sets `inventory.trust_flag='flagged'` (unless the seller already disputed)
  and deletes the card's `show_inventory` rows. That hides the card from buyers on every surface.
  A later no-match clears a stale `'flagged'`. GTCR logs the partner lookup and notifies the owner
  itself. CardShow makes no report-back call; the spec's Decision #1 closes with no code.
- **Status source:** GTCR's `card_status` is authoritative (confirmed by GTCR). Values: `UNREGISTERED`,
  `REGISTERED`, `REPORTED_STOLEN`, `REPORTED_LOST`, `DISPUTED`, `RECOVERED`, `TRANSFER_PENDING`, with
  precedence stolen > lost > dispute > recovered > registered > unregistered. `normalizeTrustResponse()`
  derives the stolen/lost/dispute flags from it; GTCR's `has_*_report` booleans were unreliable at
  first and now agree with it (all 7 test certs verified 2026-09-25). Test certs (all PSA): 999999999 unregistered, 148087893 registered,
  86234916 stolen, TEST-LOST-001 lost, TEST-DISPUTED-001 disputed, 31566382 recovered,
  TEST-TRANSFER-001 transfer pending. Sending `debug: true` to `gtcr-trust-check` also returns a
  `response_shape` (field names; free-text values redacted) for diagnosing mismatches.
- **Display tiers** (`_gtcrState()`, `_gtcrBadgeHTML()`, `GTCR_ALERT_COPY`):
  - **stolen** (red): "⚠ Stolen report" badge plus a blocking alert. Card is hidden from buyers.
  - **lost** (amber): "⚠ Lost report" badge plus a blocking alert with gentler copy (the seller may be
    the owner who recovered it). Card is hidden from buyers.
  - **dispute** (amber, `DISPUTED` with no stolen/lost report): "Dispute on file" badge plus a one-time
    notice that closes with Got it, the backdrop, or Escape. The listing stays live; it does not flag.
  - **disputed** (grey): the seller chose "Dispute & keep listing" on a stolen/lost match.
  - **clear**: a small green "✓ Registry clear" under the cert #, so "checked and clean" is
    distinguishable from "never checked".
  - Buyers never see these seller tiers. They see only the buyer badge (see "Buyer GTCR badge" below).
  `gtcrHydrateLatestChecks()` reloads each card's latest `cert_trust_checks` row on seller login, so
  tiers survive a reload.
- **Seller UI:** when a card becomes flagged, `#gtcrFlagOverlay` opens on its own as a blocking alert
  (title and color set by tier). There is no click-outside or Escape close; the seller must pick a button.
  Several cards flagged at once (e.g. a CSV import) queue up via `_gtcrQueueAlert()` and show one after
  another. The alert holds its card by reference (`_gtcrFlagCard`), not by index, because a removal
  splices `inventory[]`. The red **⚠ Flagged** badge on the row reopens the same alert. It has an
  optional note and three choices. **Remove from inventory** writes the audit row first, then
  deletes the card. **Dispute & keep listing** sets `trust_flag='disputed'`, which allows publishing
  again. **Decide later** just closes. Nothing is ever removed automatically.
- **Fail open:** any GTCR, network, or function error leaves the flag unchanged and publishing allowed.
  The next publish re-checks.
  The function returns a `reason` (`missing_read_key`, `gtcr_http_<status>`, `timeout`, `network_error`)
  and the app logs `[gtcr] trust check did not complete …` to the console. A new Netlify env var only
  takes effect after a redeploy, and a preview built before the key was added fails every lookup this way.
- `trustCheckBulkApi` is not used, because its request/response shape isn't documented yet. The CSV
  import path would be the one to switch to it.

### Phase 3 — Consent (launched 2026-10-28)
- The checkbox is in the Profile modal (`#gtcrConsentSection`), shown to every seller since
  `GTCR_CONSENT_UI_LAUNCHED = true` (set it back to `false` to hide it again). It is never pre-checked; it only shows checked when a stored
  `'granted'` event exists.
- **Test switch:** open the app with `?gtcr_consent=1` to show the section on that browser (remembered
  in localStorage as `gtcrConsentTest`; `?gtcr_consent=0` clears it). The status line reads "· test mode".
  It unlocks the UI only: the toggle stays disabled ("Not available yet") until the deploy has
  `GTCR_REGISTRATION_ENABLED=true`. Since launch it's only useful for testing with
  `GTCR_CONSENT_UI_LAUNCHED` set back to `false`.
- The copy (`GTCR_CONSENT_COPY`, version `GTCR_CONSENT_COPY_VERSION`) is a **DRAFT pending legal
  review**. Bump the version whenever the text changes.
- Every consent action goes through `gtcr-registry.js`. The server appends to `gtcr_consent_events`
  (seller_id, action, occurred_at from the server clock, consent_copy_version, IP from
  `x-nf-client-connection-ip`/`x-forwarded-for`, user-agent). That table is append-only; its latest
  row is the current state. Re-granting while already granted keeps the original timestamp.
- `grant` is refused unless `GTCR_REGISTRATION_ENABLED=true`. `revoke` is always allowed.

### Phase 4 — Registration lifecycle, Option A (session 2026-09-30, launched 2026-10-28)
Registration means "this person owns this card": GTCR ties each registration to an owner email and
links it to that person's GTCR account. So a graded card is registered **while the seller owns it**
and deregistered when that stops being true. (The first build registered cards at the moment of sale
under the seller's email, which recorded the card as belonging to the person who had just sold it.)

- **One server action, `reconcile`** (`gtcr-registry.js`; `drain_removals` and `register` are
  aliases). It compares the seller's inventory with their active `gtcr_registrations` rows:
  - **Should be registered:** consent granted, the card is not Sold, has a cert # and grader, has no
    `trust_flag` of `flagged` or `disputed`, and has a description. Keyed by slab (cert + grader), so
    the same slab entered twice is registered once.
  - **Removed, with a reason sent to GTCR:** `seller_consent_revoked`, `card_sold`, `card_deleted`
    (the FK sets `inventory_id` to null), `trust_report`, `card_details_changed` (cert or grader edited).
  - Removals always run. New registrations need `GTCR_REGISTRATION_ENABLED=true` and consent.
  - A card is only registered after a **clean Trust Check from the last 24h** for its current cert
    and grader (`cleanRecentlyChecked()`); others are reported as `awaiting_check`. Before calling
    reconcile, the app re-checks eligible cards whose last check is over 23h old
    (`_gtcrRefreshChecksForRegistration()`, trigger `'register'`). A failed check leaves the card
    unregistered (registration fails closed, unlike publishing). Found in testing: a card checked
    once, before the `card_status` fix, stayed marked clean despite a lost report and got registered.
  - Works within a 6.5s budget and returns `remaining`; the client calls again until it's 0 or
    nothing moved. A 401 from GTCR stops the run and returns `auth_error` (it's our key, not the card).
  - A rejection (400/403/5xx) is stored as a `failed` row and not retried for 6 hours.
  - Removal sends the stored `owner_email` (the email used at registration), because GTCR only
    removes a registration for that email. A seller who changes their login email can still deregister.
  - Stores GTCR's `registration_id`, `gtcr_registration_number` and `seller_linked`.
- **App triggers** (`gtcrScheduleReconcile()`, debounced 2.5s): `insertCardToDB()`, `updateCardInDB()`
  (covers sales, edits and every other card update), `deleteCardFromDB()`, CSV/XLSX import, a trust
  flag changing, and login (`gtcrLoadConsentState()`). Runs when the seller has consent or still has
  registrations to remove, **whether or not the consent UI is switched on in that browser**, so a sale
  or delete on any device deregisters the card. If the tab closes inside the 2.5s debounce, the next
  login catches it. `sdConfirm()` no longer registers anything.
- **Opting in / out** (`gtcrConsentToggleChanged()`): runs `gtcrReconcile()` straight away with
  progress toasts ("Registering… 12 done, 30 to go") and a final count.
- **Seller UI:** "✓ Registered with GTCR" under the cert # (`card._gtcrRegistered`, set by
  `gtcrHydrateRegistrations()` from `gtcr_registrations`). The Profile status line shows the count.
  Tips: `gtcrClaim` when GTCR returns `seller_linked: false` (create a free GTCR account with the
  same email to see the registrations), otherwise `gtcrRegistered`.
- **Consent copy** is `2026-09-30-draft2` and describes this model. Still a draft for legal review.
  Consent only counts for the current wording: `CURRENT_CONSENT_COPY_VERSION` in `gtcr-registry.js`
  must match `GTCR_CONSENT_COPY_VERSION` in app.html. A `granted` event for an older version is treated
  as no consent (status returns `consent_outdated: true`, nothing new is registered, existing
  registrations are removed) until the seller ticks the box again. Bump both when the copy changes.
- **Grader mapping:** PSA, BGS, CGC, SGC, HGA, TAG, AGS, C3G, DGA; anything else (Arena Club, GMA)
  is sent as `Other`. GTCR lists Beckett as "BGS (Beckett)"; we send `BGS` pending their confirmation.
- **Endpoints:** `thegtcr.com/functions/*` and `true-safe-card-vault.base44.app/functions/*` answer
  identically (checked 2026-09-30). `GTCR_API_BASE` defaults to the first.
- **Post-removal Trust Check (diagnostic, session 2026-10-26):** GTCR answers `removed` (HTTP 200)
  but its site still lists the registration (seen for certs 0098765432, 12345678, 4455667788; raised
  with GTCR). To get evidence from GTCR's own API:
  - `reconcile` (and `revoke`) return `removed_ids`: the registrations GTCR confirmed with a 200.
  - 3 seconds later the app calls `gtcr-trust-check` with `action: 'verify_removal'`
    (`_gtcrVerifyRemovals()`). That runs a Trust Check on each cert, using the cert and grader from
    the seller's own `removed` row, never from the request.
  - The `card_status` is saved on the row as `post_removal_card_status` / `post_removal_checked_at` /
    `post_removal_error`. The console logs `[gtcr] GTCR still reports this card as REGISTERED after
    removal` or `[gtcr] removal confirmed by Trust Check`.
  - `REGISTERED` after a removal is not proof GTCR failed: the buyer or someone else may have
    registered the same slab.
  - Needs `supabase/migrations/20261026120000_gtcr_post_removal_check.sql`. Without it the save fails
    with a console warning and the console log still works.
  - Uses the read key from `gtcr-trust-check.js`, so the one-key-per-function rule still holds.
  - **Result (tested on the preview, 2026-10-26):** selling TEST_CARDSHOW-003 removed
    GTCR-REG-PKK9XELWL6, and GTCR's Trust Check right after returned `UNREGISTERED`. GTCR's
    "Your Registered Cards" page still showed it as "Level 1 — Registered" with Transfer and Report
    Lost/Stolen buttons. Registrations removed on Sep 30 and Oct 2 (OQTSX5ITEL, 0QTRKN7F82,
    OQTU5HVONR, OQ7J20NGWE, OHA6VLHYOR) still showed there weeks later, so it isn't a sync delay.
    GTCR's lookup and its seller page disagree; sent to GTCR. CardShow's side works.
  - Testing gotcha: an already-open tab, or a Netlify per-deploy URL (`<hash>--card-show…`), keeps
    the old code. Check with `typeof _gtcrVerifyRemovals` in the console, and use
    `deploy-preview-<PR#>--card-show.netlify.app` after a hard reload.
- **Testing the real endpoints:** `GTCR_WRITE_API_KEY=... node scripts/gtcr-write-roundtrip.js`
  registers a `TEST-CARDSHOW-<timestamp>` cert, checks `already_registered`, checks that another
  email can't remove it, removes it, checks the 404 on a second remove, and checks the 403 without
  consent. GTCR has no sandbox; test records are soft-deleted and stay in their log as Removed.
  Set `GTCR_TEST_GRADER=BGS` to check the Beckett value.
- **Requires** `supabase/migrations/20260930120000_gtcr_registration_lifecycle.sql` (owner email,
  GTCR ids, `failed` status).
- **Launch checklist:** add `GTCR_WRITE_API_KEY` in Netlify (deploy previews first), run the round-trip
  script, test on a preview with `?gtcr_consent=1` and `GTCR_REGISTRATION_ENABLED=true`, finish legal
  review of the copy, decide pricing, get GTCR's fix or answer for removed registrations still showing
  as active on their site (see the post-removal result above), confirm the Beckett value, then turn on
  `GTCR_REGISTRATION_ENABLED=true` in production and `GTCR_CONSENT_UI_LAUNCHED=true` together.
- **Status (2026-10-28):** launched. `GTCR_REGISTRATION_ENABLED=true` in production and
  `GTCR_CONSENT_UI_LAUNCHED=true`. Launched before legal review of the copy (still
  `2026-09-30-draft2`), pricing, and GTCR's fix for removed registrations still showing as active on
  their site. Production needs `GTCR_WRITE_API_KEY`, or every registration fails with `auth_error`.
  Rollback: set `GTCR_REGISTRATION_ENABLED` to anything but `true` and redeploy (stops new
  registrations, removals keep running), and/or set `GTCR_CONSENT_UI_LAUNCHED = false`.

### Buyer GTCR badge (built 2026-11-01)
Built from the 2026-10-27 mockup. In the buyer card modal of `app.html` (`#cardModal`) and
`seller-browse.html` (`#cardModal`):
- a green **✓ GTCR CLEAR** pill under the grade badge (`#modalGtcrPill` / `#mGtcrPill`)
- a full-width row under the detail grid: **No stolen or lost report** /
  "PSA cert checked with GTCR · today" (`#modalGtcrRow` / `#mGtcrRow`)

How it works:
- **Data:** `inventory.trust_clear_at`. `gtcr-trust-check.js` sets it to now after a clean check
  (no stolen, lost or dispute report, and not `disputed`) and to null after any other check. Every
  check with an `inventory_id` does this: insert, publish and the 23h pre-registration re-check.
  A DB trigger nulls it when `cert_number` or `grader` changes, so an old check never covers a new
  cert.
- **Shown when:** graded card, has a grader, not Sold, no `trust_flag`, and `trust_clear_at` is
  within `GTCR_BUYER_BADGE_MAX_AGE_DAYS` (7). Otherwise nothing shows, never a warning.
  `_gtcrBuyerClearAge()` / `_renderBuyerGtcrBadge()` in app.html; `_renderGtcrBadge()` duplicated
  in seller-browse.html.
- **Reads:** `loadBuyerInventoryFromDB()` selects `trust_flag` and `trust_clear_at`, and retries
  without any column the DB doesn't have yet. `dbRowToCard()` maps it to `card.TrustClearAt`.
  seller-browse.html already uses `select('*')`. A new check fires an inventory UPDATE, so an open
  buyer page refreshes through live sync.
- **Wording:** "no stolen or lost report", never "verified" or "authentic".
- **Not built:** a "Registered with GTCR" buyer badge (waits on GTCR's removed-registration fix),
  and a badge on grid tiles or show.html (which has no card modal).
- **Caveat (closed 2026-11-20):** sellers can no longer set `trust_clear_at` themselves (inventory security
  migration); they can only clear it, as the cert-change trigger does.
- GTCR's terms on showing their name to buyers were not checked before building.

### Daily recheck (built 2026-11-01)
Keeps the buyer badge from lapsing, and catches cards reported stolen/lost after they were listed.
- **`netlify/functions/gtcr-daily-recheck.js`** runs hourly (netlify.toml, production deploy only).
  It POSTs `{action:'daily_recheck'}` to `gtcr-trust-check.js`, up to 3 calls per run while cards
  remain.
- **`handleDailyRecheck()`** (gtcr-trust-check.js) picks up to 60 unsold cards with a cert # and
  grader whose `trust_recheck_at` is null or over 20h old, oldest first. It checks them 5 at a time
  within an 8s budget.
- Each result goes through `applyCheckResult()`, shared with the normal check. That writes a
  `cert_trust_checks` row (trigger `'daily'`), flags and unpublishes on a match, clears a closed
  flag, and sets `trust_clear_at` and `trust_recheck_at` in one inventory update.
- A failed lookup still sets `trust_recheck_at`, so one bad cert can't block the queue. A missing
  or rejected read key stops the run.
- **Auth:** header `x-cardshow-cron` = sha256(`'gtcr-daily-recheck:' + SUPABASE_SERVICE_KEY`).
  Both functions compute it, so there's no new secret, and the GTCR read key stays in
  gtcr-trust-check.js only.
- **Capacity:** about 180 cards an hour, roughly 4,000 a day. Past that, cards get re-checked less
  than daily. Raise `MAX_CALLS` or run the schedule more often if that happens.
- **Live sync:** buyer pages debounce the inventory-change refresh by 1.5s (app.html, show.html),
  so a batch of recheck updates causes one refetch.
- **Seller alert:** a card the recheck flags shows the ⚠ badge at the seller's next login.
  The automatic alert pop-up only fires for flags found during the seller's own session.
- **Needs** `supabase/migrations/20261102120000_gtcr_daily_recheck.sql` (`inventory.trust_recheck_at`
  plus an index; the cert-change trigger now clears it too). Until it runs, the recheck query fails
  with a console warning and nothing is re-checked. Run in production on 2026-11-01.
- **Checking it works:**
  - Netlify → Functions → `gtcr-daily-recheck` logs a counts line each hour, like
    `{"checked":…,"clean":…,"flagged":…,"failed":…,"calls":…}`. `{"skipped":true}` means
    `SUPABASE_SERVICE_KEY` isn't set.
  - In Supabase, `cert_trust_checks` rows with `trigger = 'daily'` are recheck results.
  - Unsold graded cards with `trust_recheck_at` in the last 20h should approach the total within a day.
  - A high `failed` count with no `daily` rows means GTCR is rejecting lookups. Check
    `GTCR_READ_API_KEY` in Netlify Production (a new variable needs a redeploy).

### Still open (not built)
- **Decision A — Phase 5 transfer-on-resale** (`transferOnSaleApi`): not built. Today a sold card's
  registration is removed, so the card is left unregistered rather than registered to the wrong person.
  Transferring it to the buyer would need the buyer's email, which CardShow doesn't capture at sale.
- **Decision B — pricing/packaging**: still undecided. Registration launched free to all sellers
  on 2026-10-28 without waiting for it.
- **Legal review of the opt-in copy**: still `2026-09-30-draft2`. If the wording changes, bump
  `GTCR_CONSENT_COPY_VERSION` (app.html) and `CURRENT_CONSENT_COPY_VERSION` (gtcr-registry.js)
  together; every seller who opted in then has to tick the box again.
- **GTCR display of removed registrations** (raised 2026-10-26): their seller page lists removed
  registrations as active. Also asked whether `removeRegistrationApi` can take a `registration_id`;
  if it can, `removeOne()` should send the stored `gtcr_registration_id` (don't send it before GTCR
  confirms the field).
- **Integrity caveat (closed 2026-11-20):** `20261124120000_inventory_rls.sql` stops sellers writing
  `trust_flag` / `trust_clear_at` / `trust_recheck_at` (trigger `inv_trust_guard`); only the GTCR functions
  (service key) set them.

## Seller Onboarding Tour + Help Menu (session 2026-09-26)

Rewrote the first-login onboarding overlay (`#obOverlay`) and added a seller-only **?** help
menu in the nav. Replaces the 6-screen version described under "Seller onboarding flow" in
Shipped (same `onboarding_complete` gate, same `checkOnboardingStatus()`/`markOnboardingComplete()`).

### Fixes to the old tour
- It told sellers they needed "an organizer access code to join the show". Access codes are for
  buyers; sellers are added by the organizer, then tap **⚡ Add My Cards**.
- It pointed to a "? menu" that didn't exist. The menu now exists (below).
- Its profile step saved WhatsApp/Instagram raw, while the Profile modal stripped non-digits and
  "@". Both now go through `_normalizeProfileContact()`, so the WhatsApp contact link gets digits.

### Tour screens (`obStep0`–`obStep5`, `OB_SCREENS = 6`)
Welcome · Profile (prefilled from the saved profile on replay) · Add your first cards (four buttons
that open the real tools: scan, bulk scan, spreadsheet upload, type one in, plus the template link) ·
Go live at a show (organizer adds you → Add My Cards → table QR; a mobile-only hint points to ☰) ·
Protect your graded cards (GTCR, added 2026-10-29: the automatic theft check and "✓ Registry
clear", what happens on a stolen/lost report, and the optional registration with a button,
`obAction('gtcr')`, that opens the Profile at the checkbox. The registration item and button
(`#obGtcrRegisterItem`, `#obGtcrActions`) are hidden when `GTCR_CONSENT_UI_ENABLED` is false) ·
Selling at your table (mark sold via the Available status, Scan to Sell, Log a Manual Sale, share).
`obAction(kind)` launches the chosen tool **before** closing the tour and saving, inside the same
click, so browsers still allow the file picker. `_obFinish()` (Done / Skip) saves, marks complete,
and toasts that the tour can be replayed from **?**.

### Help menu (`#navHelpWrap` button, `#navHelpMenu` dropdown)
Replay the tour · Feature guide · Spreadsheet template · Contact support (mailto). Shown in
`loginAsSeller()`, hidden in `loginAsAdmin()`/`signOut()`. **The dropdown lives outside `<nav>`**:
`nav` has `overflow:hidden` and a `backdrop-filter` (which also traps `position:fixed` children),
so a menu inside it is clipped. `toggleHelpMenu()` positions it (`position:fixed`) under the button.

### Feature guide (`#featureGuideOverlay`, `FEATURE_GUIDE` array)
Every seller feature grouped as Add cards / At the show / Sell / Price and manage / After the show,
each with a one-line description and a "Show me" button that opens the tool, switches tab, or
opens the sidebar (`_helpShowSidebar()`), or outlines a toolbar button (`_helpPoint()`). Add new
seller features to `FEATURE_GUIDE` when they ship. A "Protect your cards (GTCR)" group (2026-10-29)
covers the theft check, what to do on a stolen/lost report, and registration. The registration item
has `show: () => GTCR_CONSENT_UI_ENABLED`, so it disappears if the opt-in is switched off; any item
can use `show`. `_helpShowGtcrConsent()` opens the Profile and outlines `#gtcrConsentSection`.

### Getting started checklist (`#gsChecklist`)
Sits under the seller tab bar on the My Inventory tab (not the sidebar, which is hidden behind ☰
on phones). Six steps, each with a button that opens the tool:
1. Fill in your profile: display name plus WhatsApp or Instagram (`openProfile()`)
2. Add your first card (`openQuickActions('add')`)
3. Put your cards in a show: `activeShowId` set, or any card with a non-empty `_shows`
   (`_helpShowSidebar('sellerShowsPanel')`). The hint changes when the seller hasn't been added
   to any show yet.
4. Get your table QR code: set by `downloadSellerQR()`, `downloadSellerQRModal()` or
   `openSellerQRModal()`
5. Record your first sale: any card with `Status === 'Sold'` (`openQuickActions('sell')`)
6. Look at your Report: set by `switchSellerTab('report')`

Steps 1, 2, 3 and 5 are worked out from data that's already loaded. Steps 4 and 6 leave no data
trail, so `gsMark(step)` records them. Hide and collapse are recorded the same way, under the
localStorage key `gsChecklist:<handle>`. All of this syncs across devices through
`sellers.onboarding_state` (see "Sync across devices" below).

How it behaves:
- `gsRender()` is called from `updateStats()`, `renderSellerShowsList()`, `switchSellerTab()`
  and both profile saves.
- It waits for `_gsDataReady`, which is set after the seller's inventory loads. That way a
  returning seller never sees a false "0 done" first.
- The first time a device sees a seller who already has cards and a sale, the list starts
  hidden, so experienced sellers aren't nagged.
- Finishing all six hides the list and shows "You're all set up". The toast is delayed 3.5s so
  the toast from the finishing action doesn't overwrite it.
- ? → Getting started list brings it back.

### First-use tips (`#tipCard`, `TIPS`, `showTipOnce(key)`)
One short card near the top of the screen with "Got it" and "Don't show tips". Its z-index is
100000, so it sits above the modal it describes. Each tip shows once per seller (synced, see below), stored locally in
localStorage (`cardshowTipsSeen`, `cardshowTipsOff`). Tips wait in a queue if one is already
open, and are skipped (not marked seen) while the onboarding tour is open.

| Key | Fires from |
|-----|------------|
| `compResults` | comp results modal opens |
| `bulkReview` | bulk scan review opens |
| `report` | first `switchSellerTab('report')` |
| `firstSale` | `sdConfirm()` / `confirmManualSale()` |
| `live` | `sellerPublishToShow()` when at least one card is added |
| `gtcrClaim` / `gtcrRegistered` | after a GTCR reconcile registers cards (claim tip when GTCR says the email has no GTCR account) |

? → Show tips again clears both keys. `signOut()` hides any open tip and resets `_gsDataReady`.
Add a tip by adding a `TIPS` entry and calling `showTipOnce(key)` where the feature opens.

### Sync across devices (`sellers.onboarding_state` jsonb)
Shape: `{ gs: {qr, report, dismissed, collapsed}, tipsSeen: {key: true}, tipsOff }`.

localStorage stays the working copy, and the column is the source of truth:
- **On login,** `loadOnboardingState(handle)` runs in parallel with the profile fetch.
  - If the row has state, it overwrites the local copy.
  - If it has none, the device's local state is uploaded. This carries over state saved before
    the column existed.
- **On every change** (`_gsSave`, tip seen, tips off/reset), `_obQueueStateSave()` saves the
  whole bundle with an 800ms debounce, and `signOut()` flushes a pending save.
- **Before the load finishes,** the checklist stays hidden and tips are held back
  (`_obStateLoaded`), so nothing already seen on another device shows first.
- **If the column is missing,** `_obStateSync` stays false and everything runs local-only.
- **Conflicts:** the last save wins. Two devices used at the same moment could undo each other's
  newest tick until the next action, which is acceptable for UI hints.

### Fixed alongside: Sell Drawer toast showed "null"
`sdConfirm()` built its confirmation toast from `sdSelectedPayment` after `closeSellDrawer()`
had already reset it to null, so every Sell Drawer sale toasted "· null". It now reads
`card.PaymentMethod`.

## Sell / Add Menu (session 2026-09-26)

Vendor feedback: the floating "Scan to Sell" button was too large and covered content, and the
screen was too busy for older sellers. The two mobile FABs were replaced with one smaller
"+ Sell / Add" pill (`#fabAddCard`, 52px tall, bottom-right) that opens a bottom sheet
(`#qaOverlay`) asking one question per screen, with large text and tap targets.

### Screens
- **Root** — "Sell a card" / "Add cards to my inventory".
- **Sell** ("Is the card already in your inventory?") — "It's in my inventory" → **Pick**;
  "It's not in my inventory" → `posOpenPhotoSheet()` (Scan to Sell).
- **Pick** — a search box plus a list of the seller's unsold cards (`qaRenderPick()`, multi-word
  match over title/player/year/set/parallel/grader/grade/cert, capped at `QA_PICK_LIMIT` = 50).
  Tapping a card closes the sheet and calls `openSellDrawer(idx)`, the unmodified Sell Drawer.
- **Add** — photo of one card (`openAddCard()` + `openCertScanner()`), photo of a whole case
  (`#bulkScanInput` click), upload a spreadsheet (`#uploadZone` file input click), type it in
  (`openAddCard()`), plus a template download link.

Back (`qaBack()`, via `QA_PARENT`) and Cancel on every screen; Escape closes. On desktop the
sheet is centered. `#view-seller` gets 5rem bottom padding on mobile so the pill never covers the
last row.

### Use a photo I already have (session 2026-11-21)
Seller request: add cards from a photo already on the phone or computer, not only the camera.
- **Add menu:** new choice **Use a photo I already have** → screen `photo` ("What's in the photo?", Back to Add):
  **A photo of one card** (`qaGo('photoOne')` → `#cardPhotoLibraryInput`) or **A photo of a whole case**
  (`qaGo('photoCase')` → `#bulkScanLibraryInput` → the existing `handleBulkScanFile()` review).
- Both inputs are `accept="image/*"` **without** `capture`, so phones open the photo library and computers a file
  picker (the camera inputs keep `capture="environment"`).
- Also offered as **🖼️ Use a photo I already have** in the card scanner (`#scanLibraryBtn`, closes the camera) and
  under SCAN CARD in Add Card, and in the Feature guide.
- `addCardFromPhotoFile(input)`: opens Add Card if needed, resizes with `_posCompressImage()` (1024px JPEG), then the
  same `_callVisionScan()` as Take Photo. `_visionFromUpload` makes `_handleVisionFailure()` show a toast and focus
  Player instead of the scanner's retry buttons (no scanner is open). A photo the browser can't decode (e.g. HEIC on
  desktop Chrome) gets "That photo couldn't be opened. Try a JPG or PNG."
- **The identify photo becomes the card's photo** (same session): Take Photo in the card scanner and "Use a photo I
  already have" keep the photo (`cpSetAddPhoto()` in `js/card-photo.js`, 1400px JPEG; from the scanner it's the video
  frame being read). Add Card shows it (`#ac_photo_note`, "Your photo will be saved with this card", **Remove**).
  `saveAddCard()` takes it (`cpTakeAddPhoto()`) and, once `insertCardToDB()` returns the id, attaches it as the card's
  seller photo (`cpAttachNewCardPhoto()`: `smSaveCapture` + `attach_capture`, the same path as Edit Card's photo). So it
  satisfies the listing photo rule (graded cards need the seller's slab photo) and is the photo the buyer site shows.
  Dropped by Remove, Clear scan data, a new Add Card, or closing without saving. Not done for: a card saved while the
  insert fails (offline in the classic view saves nothing anyway), Scan-to-Sell / Manual Sale (sold at once, never
  listed), and the classic whole-case bulk scan (one photo of many cards; Show Mode's case scan already crops per card).
- **Tests:** `tests/show-mode/photo-upload.e2e.mjs` (iPhone 13 + Pixel 7: menu, one card, unreadable photo, Add Card
  link, scanner button, whole case → review, photo saved as the card's photo for upload and fake-camera Take Photo,
  Remove, close without saving).

### Key functions (app.html)
`openQuickActions(screen?)` / `closeQuickActions()` / `qaShow(screen)` / `qaBack()` /
`qaGo(kind)` / `qaRenderPick()` / `qaSellCard(idx)`. `qaGo()` starts the tool **before** closing
the sheet, inside the same click, so mobile browsers still allow the file pickers. The Feature
guide's two sell entries point at `openQuickActions('pick')` and `posOpenPhotoSheet()`.

### Does not change
Sell Drawer / `sdConfirm()`, Scan-to-Sell POS, Add Card, bulk scan, CSV import, the desktop
toolbar and sidebar buttons.

## Short show links (session 2026-09-29)

Organizer report: shortening the Monster Show's share link failed with `INVALID_ARG_LONG_URL`.
`buildShowPageUrl()` packed the show's details, seller list, table numbers and up to 50 cards
into the URL hash as base64 JSON, which made the link several KB long. show.html already
reloaded the live cards from the DB on open, so the card data in the link was only a preview.

- **Links:** `buildShowPageUrl()` and `buildShowQrUrl()` both return
  `https://getcardshow.com/show.html?id=<showId>` via `_showPageUrl()`.
- **show.html `init()`:** order is now: URL hash (old links) → `?id=` →
  `loadShowMetaFromDB(id)`. That reads `shows` (name, date, location, status), then
  `show_sellers` and `sellers` in two plain queries for the seller list and table numbers. Then
  it runs the existing `fetchInventoryFromDB()` and `subscribeShowLive()`. If the show isn't in
  the DB, `initFromCacheOrDemo()` tries the localStorage copy, then the three demo shows, then
  the error page.
- **Share button on show.html (`copyShowLink()`):** always copies the short link, even when the
  page was opened from an old long link.
- **Unchanged:** old hash links keep working. Table numbers show exactly as before, since the
  old hash carried them too.

## Seller Password Reset — landing side (session 2026-10-01)

Before this, a reset link sent from the Supabase dashboard dropped the seller on the landing
page with no way to set a new password. There was no recovery handling at all: no
`updateUser()`, no `onAuthStateChange`, and `initPage()` signed out every session on load.

### Link shape (from the live supabase-js v2 bundle; confirmed with a real email)
- `createClient()` had no options, and v2's default `flowType` is `implicit`. It is now pinned
  explicitly: `{ auth: { flowType: 'implicit' } }`. PKCE would deliver auth links as `?code=…`,
  the same param the buyer show-join deep link uses.
- Implicit recovery arrives as `#access_token=…&refresh_token=…&type=recovery`. An expired or
  used link arrives as `#error=access_denied&error_code=otp_expired&error_description=…`.
- supabase-js reads the hash during init, saves a recovery session, then **clears the hash**.
  So the head script captures the raw link into `window._authRedirect` *before*
  `createClient()` runs (`{mode:'recovery'}` / `{mode:'error', message}` / `null`).
- Custom email templates can skip `/verify` and link straight to the site as
  `?token_hash=…&type=recovery`. That shape is also captured (`{mode:'recovery', tokenHash}`),
  and `_startPasswordRecovery()` exchanges it with `db.auth.verifyOtp({ token_hash, type:
  'recovery' })`. Errors can also arrive as query params (`?error_code=…`).
- **Tested and validated with a real email (2026-10-02).** After PR #66 merged, a reset sent
  from the Supabase dashboard (Authentication → Users → Send password recovery) was clicked on
  production: it landed on the set-new-password form, the new password saved, and the seller
  was signed in.

### Flow
- **`index.html`** — a reset sent from the dashboard goes to the Site URL, which is the landing
  page. A tiny `<head>` script forwards any `type=recovery` or `error_code=` link (hash or
  query string) to `/app.html` with both intact. No dashboard redirect change is required for this path.
- **`initPage()`**:
  - Recovery link: calls `_startPasswordRecovery()` and returns **before** `signOut()`.
  - Error link: signs out as usual, clears the URL, shows "That email link is invalid or has
    expired" in `#authError`.
  - `?code=` with `type=recovery` is never treated as a show access code.
  - Every other load is unchanged.
- **`_startPasswordRecovery()`** awaits `getSession()`, which waits for supabase-js to finish
  reading the link. It then clears the URL (`_clearAuthRedirectUrl()`) and opens
  `#pwResetOverlay`. With no session, it shows the expired message instead.
- **`#pwResetOverlay`** reuses `.auth-overlay`/`.auth-box`/`.auth-field` and has z-index 950,
  above `#authOverlay`. It must stay *after* `#authOverlay` in the DOM, because `submitAuth()`
  finds its button with `querySelector('.auth-box .btn-primary')`.
  - `pwResetValidate()` enables Save only when the two fields match and are at least
    `PW_RESET_MIN_LENGTH` (8) characters.
- **`submitPasswordReset()`** calls `db.auth.updateUser({ password })`. Recovery leaves a valid
  session, so it then:
  - looks up `sellers` by uid → `loginAsSeller(handle)`;
  - otherwise looks up `admins` → `loginAsAdmin()`;
  - otherwise signs out and asks the user to sign in.
  On error, the message shows inline and both fields keep their values.
- **Refresh after a reset:** the URL was already cleaned, so the page loads normally (login
  page). Nothing re-shows.

### Open
- **8-character minimum:** sign-up still allows 6. Confirm the rule, and the Supabase
  project's own minimum.

### Sign-in button stuck on "Loading…" after sign-out (session 2026-11-04)
Seller report: after signing out, the Enter button on the sign-in screen read "Loading…" and did
nothing, so nobody could sign back in without reloading the page.
- **Cause:** `submitAuth()` disables the button and sets "Loading…" while it signs in. Error paths
  reset it (`_setAuthError()`), but a successful sign-in only hides `#authOverlay`, so the button
  stayed disabled. `signOut()` showed the overlay again without touching the button. Since session
  restore (2026-10-23) sellers rarely reload, so the stuck button stayed stuck.
- **Fix:** the button has an id, `#authSubmitBtn`, and every lookup uses it (the old
  `querySelector('.auth-box .btn-primary')` depended on DOM order). `_resetAuthSubmit()` puts it
  back to "Enter →" / "Create Account →", enabled. `_setAuthError()` and `signOut()` call it, and
  `signOut()` also closes the Forgot password panel. `submitAuth()` ignores a second tap or Enter
  key press while a sign-in is already running.
- **Test:** `tests/show-mode/auth-signout.e2e.mjs` (sign in and out twice, sign out from the
  sign-up and forgot-password states, error re-enables the button).

### Self-service "Forgot password?" (session 2026-10-02)
- A **Forgot password?** link sits under the password field in the sign-in box (seller sign-in
  and Show Admin; hidden in seller sign-up mode via `toggleAuthMode()`/`setAuthRole()`).
- `openForgotPassword()` hides `#authMainPanel` (role tabs, fields, Enter, Browse as Buyer) and
  shows `#authForgotPanel`, prefilled with whatever email was already typed.
  `closeForgotPassword()` goes back.
- `sendPasswordResetLink()` checks the email format, then calls
  `db.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/app.html' })`.
  - On success it always shows the same message ("If an account exists for …"), so the form
    can't be used to find out which emails have accounts.
  - Supabase errors (e.g. the "only request this after N seconds" rate limit) show inline.
- `#authForgotPanel` sits after the Enter button in the DOM, for the same `submitAuth()`
  `querySelector('.auth-box .btn-primary')` reason as `#pwResetOverlay`.
- The emailed link lands on the existing set-new-password flow above. **Recommended Supabase
  setting:** add `https://getcardshow.com/app.html` under Authentication → URL Configuration →
  Redirect URLs. Without it Supabase sends the link to the Site URL instead, and the
  `index.html` forward still gets it to the form (one extra redirect).
- Sign-up still allows 6-character passwords while a reset requires 8 (open decision above).

## XLSX Import Dropped Grade Columns (session 2026-10-02)

Real seller report: graded cards imported from an XLSX came in as Raw.

### Root cause
`readXLSX()` called `sheet_to_json(ws, { range: headerRowIdx })` without `defval`, so SheetJS
left out the key for every empty cell. `openMapper()` then built its column list from
`Object.keys(rawRows[0])`, the first data row only. Any column blank in that row never reached
the mapper and was dropped for the whole file. The seller's first row was a raw card, so Grade,
Grader and Cert # were lost, and `validateAndNormalizeCard()` saved every card as Raw.
CSV was not affected (`parseCSV()` gives every row every header). The stock template was:
its first example row has no Condition, so Condition, Seller, Image URL and Notes were dropped on
every XLSX upload.

### Fix 1: import (`readXLSX()`, `openMapper()`)
- `readXLSX()` parses with `defval: ''`, so every row has every header.
- It then drops unnamed `__EMPTY` / `__EMPTY_N` columns that are empty in every row. Both
  templates declare a range out to column W, so `defval` alone added 7 / 2 blank unnamed columns
  to the mapper. An unnamed column with data in any row is kept.
- `openMapper()` builds `mapperHeaders` from the union of keys across all rows, in first-seen
  order, and shows the first non-empty value in each column as the sample.

### Fix 2: repair on re-upload (`loadInventory()`)
Re-uploading the same file repairs the raw cards in place instead of adding a graded duplicate.
Used only when the exact `cardFingerprint()` match finds nothing. An existing card is the
incoming card's **raw twin** when:
- the incoming card has a numeric Grade;
- it matches on seller, Card Title, Year, Set, Number and Parallel/Variant (the fingerprint with
  Grader blank);
- the existing card has no Grade, no Grader, and a `_dbId`;
- no other incoming row in this upload has claimed it. Exact matches claim their card first.

On a twin match:
- Grade, Grader and Cert # are copied onto the existing card. Price and Condition are copied
  only when the file has a value. Status is never changed, so a Sold twin stays Sold.
- The incoming row is not added and is left out of `upsertCardsToDB()`. The existing row is saved
  by id with `updateCardInDB()` (same row, no insert).
- It counts as "updated" in the toast.
- Repaired cards go to `_gtcrQueueChecks()`, which checks the non-sold ones with a cert #.

Also fixed in `loadInventory()`'s exact-match branch: blank and 0 prices now compare equal.
Before, a raw row with no price counted as "updated" on every re-upload (`NaN !== 0`).

### Known gaps (not fixed)
- **Parallel blank in the first row:** if the broken import also dropped Parallel/Variant, the
  saved raw card has no parallel and won't match its twin. A re-upload then adds the graded card
  as new, next to the raw one. The seller deletes the raw copy by hand.
- **Cert # is not in the dedupe key.** Two copies of the same graded card with different cert
  numbers collapse into one on import.
- **Sold-status reset on re-upload.** `upsertCardsToDB()`'s update path writes the full row,
  `status` included, from the file. Re-uploading a file containing a Sold card sets it back to
  Available in the DB. A repaired Sold twin stays Sold after the first re-upload, but a second
  re-upload resets it like any other Sold card.
- No grade parsing from Card Title, and no SQL backfill. Repair only happens through a re-upload.

## Seller QR Code Blank (session 2026-10-05)

Seller report: the My QR Code panel showed a blank white box, while the URL text under it was
correct.

### Root cause
- The QR library (qrcodejs) was loaded only from cdnjs.
- When that request fails, the error handler drew its fallback onto `#qrCanvas` (the buyer
  modal's canvas), not the seller's canvas. So the seller's canvas stayed blank white, with no
  message and no console error.
- Reproduced in a headless phone viewport: with cdnjs blocked, `#sellerQrCanvas` stays all
  white. With the library available, the same seller/show URL (127 chars) renders fine, so the
  URL length is not the cause.
- A second, smaller risk: `renderQR()` drew from the library's `<img>` after a 120ms timer.
  That img gets its src only after an async data-URI test, so a slow phone could read an
  empty img and draw nothing.

### Fix
- `qrcode.min.js` is now self-hosted at the repo root, like `xlsx.full.min.js`.
- `loadQRLib()` tries `/qrcode.min.js` first, then cdnjs. Callers that arrive while the script
  is loading are queued, so there are no duplicate `<script>` tags. After a failure, the next
  call tries again.
- `renderQR()` copies from the library's `<canvas>`, which is drawn synchronously, so there is
  no timer. If loading or drawing fails, the fallback goes to the same canvas and says "QR code
  didn't load — Reload the page to try again".
- The first (dead, overridden) `renderQR()` definition was removed.
- `js/trade-board.js`'s `_tbLoadQRLib()` uses the same self-hosted-first order.

## Large Shows Loaded 0 Cards (session 2026-10-09)

Organizer report: the Monster Collectible Show page (`show.html?id=show_mugg9qyevlxx`) showed
0 cards, even though all 665 cards were published to `show_inventory`.

### Root cause
`fetchInventoryFromDB()` loaded the cards in one `inventory.in('id', cardIds)` call, and every
UUID goes into the request URL. With 665 IDs the URL was ~26KB, and Supabase rejected it with
a bare HTTP 400. The function returned without logging anything. Shows under ~600 cards fit,
which is why this is the first show to break. The in-app buyer view (`loadBuyerInventoryFromDB`)
and organizer analytics (`_orgFetchInventory`) had the same problem.

Supabase also returns at most 1000 rows per request (confirmed: `content-range: 0-999/2870`).
So a show with more than 1000 published cards would be cut off even after the URL fix.

### Fix
- New helpers:
  - `dbSelectIn(build, ids)` (app.html) / `_sbSelectIn()` (show.html) split an ID list into
    batches of 150, run them in parallel, and merge the rows. `build(ids)` must return a new
    query each call. `dbDeleteIn` is the same helper, used for deletes.
  - `dbSelectAllPages(build)` / `_sbSelectAllPages()` page through with `.range()` in 1000-row
    steps. `build()` must include a stable `.order()`.
- Used in:
  - show.html: `fetchInventoryFromDB()` and `loadShowMetaFromDB()`'s sellers lookup.
  - app.html: `loadBuyerInventoryFromDB()`, `_orgFetchInventory()`,
    `hydrateCardShowMembership()`, `publishShowInventoryToDB()`'s card query, and the
    `show_inventory` deletes in `sellerRemoveFromShow()` / `removeShowSellerFromDB()`.
- `fetchInventoryFromDB()` now logs query errors to the console instead of failing silently.
- On a short link, `fetchInventoryFromDB()` no longer replaces the full authorized seller list
  (`showMeta.fromDB`) with only the sellers who have published cards. That replacement is
  only needed for old hash links, whose seller list can be stale.

### Not changed
- `fetchSellerInventoryFromDB()` (a seller's own inventory on login) still reads one page. A
  seller with more than 1000 cards would be cut off.
- `buildShowPageUrlFromDB()` still reads one page.

## Scan-to-Sell Sales Missing from show_floor_transactions (session 2026-10-12)

Real report: a card sold through **Sell / Add → Sell a card → It's not in my inventory** (photo,
identify, Sell Drawer) was saved to `inventory` (`480b0b72-…`) but never reached
`show_floor_transactions` for its show (`show_mv2j09jb67yk`).

### Root cause
`recordShowTransaction()` needs a show. It used `activeShowId`, else the card's own show when the
card belongs to exactly one. Both were empty for this sale:
- `activeShowId` is set only by tapping **⚡ Add My Cards** on this device (restored from
  localStorage). A seller on a new device, or with cleared storage, has none.
- A Scan-to-Sell card is brand new, so `card._shows` is empty. `posInsertAndOpenDrawer()` only
  publishes it when `activeShowId` is set.

So the function returned silently. Any pre-existing card in zero or several shows hit the same gap.

### Fix (app.html)
- `_resolveSaleShowId(card)`: `activeShowId` → the card's only show → a show the card is in that
  runs today → a show the seller is authorized for that runs today → `null`. `_showIsToday(show)`
  uses `startDate`/`endDate`, else parses the freeform `date` (handles "Aug 29-30, 2026").
- The Sell Drawer has a **Show** field (`#sdShow`, filled by `_sdPopulateShowSelector()`), listing
  the seller's shows plus "Off-show / no show", pre-selected from `_resolveSaleShowId()`. Hidden
  when the seller has no shows.
- `sdConfirm()` passes that show to `recordShowTransaction(card, showId)`. (When PR #65 merged in, its
  old `gtcrRegisterOnSale()` call here was dropped; `updateCardInDB()` schedules the GTCR reconcile.) If the card isn't in that
  show yet, it calls `_autoPublishCardToShow()` so the sale also counts in organizer analytics.
  Choosing Off-show skips the transaction (logged to the console).
- `recordShowTransaction()` without an override uses `_resolveSaleShowId()`. The insert itself moved
  to `_insertShowTransaction(card, showId)`, unchanged.
- `_autoPublishCardToShow()` skips a publish already in flight for the same card+show
  (`card._publishing`), since a second upsert is an UPDATE that `show_inventory` RLS rejects.

Verified headless: a Scan-to-Sell sale with `activeShowId = null` and a show running today now
writes `inventory` insert → update, `show_inventory` upsert, and `show_floor_transactions` insert
with the right `show_id` and `inventory_id`.

### Also fixed: wrong `show_date` on multi-day shows
`show_floor_transactions.show_date` is a Postgres `date`, but both `recordShowTransaction()` and
`recordManualSaleTransaction()` sent `show.date`, the display text. Postgres doesn't reject
"Oct 9-11, 2026"; it reads it as **2011-10-09** ("Aug 29-30, 2026" → 2030-08-29), so every
multi-day show's rows got a wrong date. Both now send `_showDateISO(show)`: `startDate`, else
`_parseShowDate(date)` as 'YYYY-MM-DD', else null. Existing rows are not corrected; the table is
immutable (UPDATE blocked by RLS).

### Backfill for the reported sale (run by hand in the SQL editor)
Insert one `show_floor_transactions` row from the inventory row, joining `shows`/`sellers` for the
snapshot fields, for `inventory.id = '480b0b72-166f-46d5-8bd2-4827f3251c7f'` and
`show_id = 'show_mv2j09jb67yk'`. Also add its `show_inventory` row if missing.

## Seller Self-Join (session 2026-10-27)

Sellers add themselves to a show they're vending at instead of waiting for the organizer
(user's choice: option 3, "open shows", with a "joined themselves" tag). The organizer can
still add sellers, assign tables and remove anyone.

- **Who can join what (updated by "Show Directory"):** the show must also be listed by the
  platform owner. Otherwise, any seller can join any show that isn't over and whose organizer left
  **Let sellers add themselves** on (`shows.seller_self_join`, default `true`, a checkbox
  `#smSelfJoin` in the Create/Edit Show modal). "Over" = last day (end date, else start date)
  before today; the server allows one extra day because its clock is UTC. A show with no dates
  is over only when its status is `past`.
- **Server:** `join_show_as_seller(p_show_id)` (SECURITY DEFINER) checks signed in → seller row →
  show exists → already joined (`{ok, already:true}`) → switch → end date, then inserts
  `show_sellers` with `self_joined = true`. `leave_show_as_seller(p_show_id)` only works on a
  self-joined row; it removes the seller's `show_inventory` rows for that show, then the
  `show_sellers` row. An organizer-added seller gets `organizer_added` and must ask the
  organizer. Errors come back as `{error: '...'}`, mapped by `JOIN_SHOW_ERRORS`. Tested in
  `tests/show-mode/self-join.test.sql`.
- **Seller UI (app.html):** **+ Join a show** in the My Shows panel header opens
  `#joinShowOverlay` (`openJoinShow(opts)` / `renderJoinShowList()` / `joinShowAsSeller()`):
  shows from `_joinableShows()`, today's first (with a Today tag), then by date, searchable by
  name/city. After joining: toast pointing to ⚡ Add My Cards (joining doesn't publish cards).
  Self-joined shows get a **Leave show** button (`leaveShowAsSeller()`); the old "Remove" button
  is now "Remove cards" (it only ever unpublished cards). The checklist's show step, the
  onboarding tour and the Feature guide now say "Join the show".
- **The overlay markup sits before the scripts / `initPage()`** on purpose: a restored session
  can open it during page load, before markup further down is parsed.
- **Show Mode gate (js/show-mode.js):** Show Mode only opens for a show the seller is in.
  `openShowMode()` for any other show opens Join a show with that show at the top and opens
  Show Mode once they join (`thenShowMode`). The nav Show Mode button now shows for every seller
  (`smUpdateEntryPoints()`); `smOpenFromNav()` opens today's joined show, else asks them to join
  a show running today if there is one, else opens their first show or the join list. A
  `#/sm/<show>` link to an unjoined show goes through the same gate.
- **Organizer UI:** `shows[id].selfJoined` (Set of handles, from `show_sellers.self_joined` in
  `loadShowsFromDB()`) puts a "joined themselves" tag (`.chip-selfjoined`) on the seller's chip
  in the show modal and on their row in the Shows dashboard.
- **Analytics:** `show_events` row `seller_self_join` per join.
- **Before the migration runs:** the RPC is missing (PGRST202), so `_joinShowFallback()` inserts
  the `show_sellers` row directly (RLS is still permissive). `loadShowsFromDB()` retries its
  `show_sellers` select without `self_joined`, and `upsertShowToDB()` drops `seller_self_join`
  on a missing-column error.
- **Tests:** `tests/show-mode/join-show.e2e.mjs` (gate, list filtering, join, leave, tag, switch,
  fallback) and `self-join.test.sql`.
- **Open:** anyone with a seller account can join an open show, including people who didn't pay
  for a table. The organizer sees them tagged and can remove them; switch the show off to stop
  self-joins. No organizer notification of new joins yet.

## Automatic Show Status (session 2026-10-26)

A show's status is no longer picked by hand. It follows the dates:
- **Upcoming** before the start date.
- **Active (Live)** from the start date through the end date.
- **Past** after the end date.

How it's set:
- **app.html:**
  - `_showStatusFromDates(show)` works the status out from `startDate`/`endDate`, or from the freeform
    `date` text ("Oct 9-11, 2026"). It uses the show's `timezone` when one is set, else the device's date.
  - It returns null when the show has no usable date. The stored status then stands.
  - `_showStatusForRow(row)` is used wherever a `shows` row is loaded (`loadShowsFromDB()` and the two
    access-code lookups).
  - `renderAdminShowsDashboard()` calls `_refreshShowStatuses()`, so a tab left open picks up the next day.
- **Show modal:** the Status dropdown is gone. `#smStatusAuto` shows the status the dates give
  (`smUpdateStatusPreview()`). `saveShow()` saves that status, and so does the Directory's `saveDirEdit()`.
- **Dashboard:** each show card has a status label (`.asc-status`) next to the name.
- **Dashboard order** (`_sortShowsForDashboard()`): Active (Live) first, then Upcoming (soonest first),
  then Past (most recent first). Shows with no date go last in their group.
  The Show Directory list uses the same order (status worked out per row with `_showStatusForRow()`).
- **show.html:** `_statusFromDateText()` works it out from the date text in `loadShowMetaFromDB()`.
- **Database:** `refresh_show_statuses()` updates `shows.status` for shows that have a `start_date`.
  "Today" is in `shows.timezone`, else America/Los_Angeles, so a US show never turns Past early.
  `netlify/functions/refresh-show-statuses.js` runs it hourly (uses `SUPABASE_SERVICE_KEY`).
- **Known gap:** a show without a time zone can read differently for up to 3 hours around midnight. In
  that window the app (device date) and the database job (Pacific date) may disagree. Setting the
  show's time zone in the Directory removes the gap.
- **Tests:** `tests/show-mode/show-status.e2e.mjs`, `show-status.test.sql`.

## Show Directory (session 2026-10-27)

The platform owner curates which shows sellers can join (user's decision: every show needs their
approval; seller requests included; recurring series not built).

- **Listing:** `shows.listed` (default `false`). Only listed shows appear in a seller's Join a show
  list (`_joinableShows()`), and `join_show_as_seller()` returns `not_listed` for the rest.
  `set_show_listed(id, listed)` is platform-owner-only and refuses to list a show missing a start
  date, venue, city or 2-letter state (or one that was merged). Listing sets `slug`
  (`monster-show-2026-10`, numbered if taken; unique index). Organizers can still add sellers to
  any of their shows by hand; listing only controls self-join.
- **Platform owner:** `platform_admins` (one row per auth user id, added by hand in SQL).
  `is_platform_admin()` decides; `checkPlatformAdmin()` runs in `loginAsAdmin()` and shows the
  **🗂 Show Directory** tab (`#adminTabDirectory`, badge = pending requests). Regular organizers
  never see it. Sign-out resets `_isPlatformAdmin`.
- **Directory screen (`#showDirectoryPanel`, `loadShowDirectory()` / `renderShowDirectory()`):**
  every show from every organizer (`dbSelectAllPages` over `shows`), with seller counts. Filters:
  Requests · Needs info (unlisted, missing fields) · Ready to list · Listed · All. Each row shows
  dates, venue/city/state, sellers, who created it, slug, what's missing, and a "Possible duplicate"
  warning (`_dirPossibleDuplicates()`: same city + state, overlapping dates). Actions:
  - **Edit / + Add show** (`#dirEditOverlay`, `saveDirEdit()`): name, dates, venue, city, state,
    time zone (pre-filled from the state via `DIR_STATE_TZ`), website, "List for sellers". Writes
    the structured columns and regenerates `date` (`_formatShowDateRange()`) and `location`
    ("Venue, City, ST"), so display text is never typed by hand. A new show gets
    `created_by` = you, a unique 6-character access code and `seller_self_join = true`. Warns
    (confirm) on a likely duplicate.
  - **List / Unlist** (`dirSetListed()`): missing fields open the edit form instead.
  - **Merge…** (`#dirMergeOverlay`, `merge_shows(from, into)`): moves sellers (with table numbers,
    skipping ones already in the target) and published cards, repoints requests, then unlists the
    duplicate, closes it to self-join and sets `merged_into`. The duplicate row is kept because
    `show_floor_transactions` (immutable) points at it, so its recorded sales stay with it.
    Social Sales data moves to the kept show (`20261105120000_show_directory_social_sales.sql`):
    `social_sales.show_id`, pending `social_extractions.show_id`, `social_posts.hint_show_id` and
    `show_hashtags` (a tag the kept show already has is dropped from the duplicate).
  - **Delete** (`dirDeleteShow()` → `delete_show(id)`, migration `20261031120000_delete_show.sql`):
    asks to confirm (says how many sellers are in it), then removes the show, its `show_sellers`
    and `show_inventory` rows and its `show_events`. Sellers' cards stay in their inventory. A
    request linked to it goes back to pending; a show merged into it is unlinked. **Refused for
    a show with any `show_floor_transactions` row** (the ledger is immutable and points at it),
    **any approved `social_sales` row, or any `show_hashtags` row**: those foreign keys are
    `on delete set null` / `cascade`, so a delete would silently strip the sales of their show
    or drop the tags. The toast says to unlist or merge it instead (for hashtags: remove them
    under Social Sales → Hashtags first). Available on every row, merged ones included.
    Before the migration, `_dirDeleteShowFallback()` does the same check and deletes from the
    client.
- **Requests (`show_requests`):** sellers tap **Can't find your show? Request it** in Join a show
  (`openShowRequestForm()` / `submitShowRequest()` → `submit_show_request()`; name + start date
  required; same name + date returns the existing request; max 10 pending per seller). The
  seller's last 10 requests and their status show under the list (`loadMyShowRequests()`). In the
  directory each request offers **Create & list** (edit form pre-filled; saving lists the show and
  resolves the request), **Link to a show…** (or one-click "Link to X" for likely matches,
  `_dirRequestMatches()`), and **Decline** (optional note shown to the seller).
  `resolve_show_request()` with `listed` requires a listed show and adds the requesting seller to
  it (`self_joined = true`).
- **Time zone:** when `shows.timezone` is set, `join_show_as_seller()` uses the show's local date
  for "ended" instead of UTC minus a day.
- **Organizer view:** each show card says "Listed for sellers" or "Not listed yet · CardShow
  reviews new shows", and the "Let sellers add themselves" text says it applies once listed.
- **Before the migration:** `listed` is missing, so every show counts as listed
  (`row.listed !== false`); `submit_show_request` is missing and the form says requests aren't set
  up yet; no directory tab.
- **Tests:** `tests/show-mode/show-directory.e2e.mjs` (owner flow, regular organizer, seller
  requests, unlisted gate, fallback) and `show-directory.test.sql` (permissions, required fields,
  slugs, requests, time zone, merge).
- **Not built:** recurring series grouping; notifying sellers or the owner by email (sellers see
  request status in Join a show; the owner sees the tab badge); editing a request's details before
  linking.

## Show Mode v2 (Phases 1–4 shipped, on for all sellers since 2026-11-04)

Mobile-first seller screens for a live show, built from the "Show Mode Seller Flow" spec
(Monster Show feedback: hard-to-find mark-sold, refresh logged sellers out, case-scan timeouts).
`#showModeRoot` in app.html is a fixed full-screen layer (z-index 150: above `<nav>` and the
inventory table, below every modal at 200+, so Add Card, Profile, the Sell / Add menu, the share
card etc. still open on top). All logic lives in **`js/show-mode.js`**, loaded right before
app.html's main script (it must load first: app.html's `updateStats()` reads `_smShowId`). Its
CSS (`--sm-*` tokens, scoped to `#showModeRoot`) stays in app.html.

**Flag:** `SHOW_MODE_V2_ENABLED = true` (in js/show-mode.js), turned on for everyone 2026-11-04.
Set it back to `false` (and bump the `?v=` on its script tag) to hide Show Mode again; the test
switch `?show_mode=1` (`=0` off; localStorage `showModeTest`) then still opens it on one browser.
Session restore and the service worker are **not** flagged.

**Routing:** hash routes `#/sm/<showId>[/inventory|/sell|/log|/confirm|/sold/<clientSaleId>|/scans|/addone|/addtype|/add/...]`
(`/show/*` already rewrites to show.html). `smRoute()` on `hashchange`; `smGo(path, replace)`.
`smAfterShowsLoaded()` (after `loadShowsFromDB()` in `loginAsSeller()`) drains the outbox and
reopens the same screen after a refresh, or opens Show Mode itself for a show running today
unless the seller chose classic view today (`smExited:<handle>`). The confirm screen's state
(`_smDraft`) and the last sale are kept in sessionStorage so a refresh comes back to them.

### Phase 1 (done)
Home (live banner, Sold today / Sales / In case, Sell a card, Add cards, Log a manual sale,
Refresh prices, recent sales), bottom nav, seller session restore (Critical Note 10; also uses a
cached handle `sellerHandle:<uid>` when the network is down, so a reload with no signal doesn't
sign the seller out), "Log in" links on show.html / seller-browse.html, `sw.js` +
`manifest.webmanifest` (only `/app`/`/app.html` navigations, network-first with a 4s timeout).

### Phase 2 (done)
- **Sell (screen 2, `/sell`)**: dark camera screen (getUserMedia, 5:7 guide frame, tap shutter,
  torch when supported, "Photo" file fallback) or Search over the seller's available inventory
  (Graded/Raw/Sealed chips). A shutter tap saves the capture **first**, then identifies. The
  result sheet shows In your case / Not in your case, "Photo saved", market price, and Sell this
  card / Add & sell, Wrong card? (other inventory matches + identification candidates), Add back
  photo, Sell several (stub).
- **Log a sale (`/log`)**: the same screen in manual mode; search adds "Type it in". Manual
  sales create the item **and** the sale together (`inventory.source = 'manual_sale'`, ledger
  `source = 'manual'`).
- **Confirm (screen 3)**: price chips Asking / −5% / −10% / Other (`smChipPrice()`, whole
  dollars), payment Cash / Venmo / Card (last used per seller, `smLastPay:<handle>`; trade is out
  of scope), optional buyer IG handle, editable card details for a new item (the market price
  fills Asking). **Mark sold** is optimistic: it updates `inventory[]`, queues the sale, and goes
  straight to Sold.
- **Sold (screen 4)**: yellow screen, CSS confetti (off with reduced motion), haptic, 5s Undo
  toast (back to confirm with the same values), Sell next card, Share sale (opens The Drop's
  share card with the scan as its photo), Back to show. Home's Recent sales has Undo for 10
  minutes (ids reloaded from `sales` on open) and a "Syncing" marker while queued.
- **Inventory (screen 5, `/inventory`)**: search, In case / Sold / All tabs, one-tap Sell, renders
  100 rows at a time ("Show more") instead of true virtualization.
- **Recent scans (`/scans`, More → Recent scans, Search tab)**: captures not attached to an item
  (on this device + `card_captures` rows, signed URLs for remote ones), with Sell / Add to case
  (asks the asking price) / Delete (soft delete).
- **Identification**: the phone calls `scan-card.js` (Claude) and `cardsight-identify.js`
  (CardSight) in parallel; `smMergeIdentification()` — names + year agree → high confidence,
  catalog set/number/parallel + Claude's slab label; disagree → the other read becomes a "Wrong
  card?" candidate. Either can fail alone. CardSight endpoint confirmed from its SDK:
  `POST https://api.cardsight.ai/v1/identify/card`, multipart `image`, `X-API-Key` (shares
  `CARDSIGHT_API_KEY` and its quota with comp pricing).
- **Matching** (`smScoreMatch()`): cert # = 100; else player last name 40 (+10 full), year 20,
  card # 20, set tokens ≤15, grader+grade ±; ≥70 counts as "In your case". A slab whose cert
  matches an item links to it — no duplicate.
- **Server** (migration `20261023120000_show_mode_sales.sql`, tested on local Postgres 16 with
  `tests/show-mode/sales.test.sql`): `sales` (mutable status; read-own RLS; no client writes),
  `card_captures` (own rows; soft delete), private `card-captures` bucket (`<uid>/<capture>/
  crop|original|back.jpg`, own-folder policies), `record_sale()` (idempotent on
  `client_sale_id`; marks sold or creates the item from `p_new_item`, inserting only real
  columns; publishes to the show; attaches the capture and sets `inventory.primary_capture_id`;
  returns `{error:'already_sold'}` for a double sale) and `void_sale()` (10-minute window on the
  server clock; item back to Available; reversing `show_floor_transactions` row with negative
  `sold_price` and `voids_transaction_id`). The ledger row itself is still written by the
  client's `_insertShowTransaction()`, now carrying `client_sale_id` (unique index) so it lands
  exactly once.
- **Outbox** (IndexedDB `cardshow-showmode`: `captures`, `outbox`): ops `capture_row`,
  `capture_update`, `sale`, `void`, `add_item`, replayed in order by `smDrain()` on `online`,
  after each enqueue, and with backoff. `smApplyPendingOps()` re-applies queued sales after the
  inventory reloads. Undoing a sale that never left the phone cancels it (a new item becomes an
  `add_item`). Photos upload separately (`_smUploadCaptures()`); the full original is dropped
  from the device after upload, the crop is kept for thumbnails. Canvas re-encoding strips EXIF.
- **Fallbacks**: no `record_sale` (PGRST202) → classic `updateCardInDB()`/`insertCardToDB()` +
  `recordShowTransaction()`/`recordManualSaleTransaction()`; no `card_captures` → photos stay
  on the device. Both tested.
- **Analytics** (`show_events`, `sm_*`): show_mode_opened, sell_started, card_identified,
  sale_confirmed, manual_sale_logged, sale_undone, capture_saved, capture_attached. Dropped when
  offline.
- **Tests**: `tests/show-mode/` — 48 browser checks (iPhone 13 and Pixel 7), a 3-check fallback
  run, and the SQL file. See its README.

### GTCR integration (after merging main, session 2026-10-26)
Show Mode writes sales through `record_sale()`/`void_sale()` and adds items by upsert, so it bypasses
`updateCardInDB()`/`insertCardToDB()`, which is where the GTCR reconcile is normally scheduled. `js/show-mode.js`
now calls `gtcrScheduleReconcile()` itself after a completed sale (removes the sold card's registration),
after a successful undo (re-registers it, if the seller opted in) and after `add_item` (registers a new
graded card). It's a no-op for sellers without consent or registrations. The old `gtcrRegisterOnSale()`
call (removed on main) is gone. The classic fallback path already goes through `updateCardInDB()`.

### Known gaps / deviations
- ~~Already-sold conflict toast~~ and ~~empty inventory on an offline reload~~: fixed, see
  "Double-sale dialog + offline inventory" below.
- Capture photos are saved on every shutter tap (not only on a successful match), so nothing is
  lost on a failed identification.
- Thumbnails come only from captures on this device; seller photos from other devices and
  CardSight stock images are Phase 4.
- Catalog search in manual mode is "Type it in" (no catalog autocomplete yet).
- The classic "first sale" tip is not shown from Show Mode (its text describes the classic UI).

### Show Mode opened at sign-in after the show ended (session 2026-12-19)
Seller report: signing in went straight into Show Mode for "Test Show 2" (Oct 23-31) in December ("NOT LIVE TODAY").
- **Cause:** `smAfterShowsLoaded()` opened Show Mode on its own for `_smDefaultShowId()`, which returned the saved
  active show (`activeShowId_<handle>` in localStorage, set by Add My Cards and kept across visits) without checking the
  date. A leftover `#/sm/<show>` link (old tab, home-screen app) also reopened Show Mode for any joined show.
- **Fix (js/show-mode.js):** on its own, Show Mode opens only for a joined show running today (`_smTodayShowId()`, the
  active show first if it's today). A `#/sm/` link reopens only for a show running today, or after a refresh of a tab
  that had Show Mode open (`sessionStorage.smOpenInTab`, set in `openShowMode()`, cleared in `closeShowMode()`); else
  the link is cleared and the seller lands on the dashboard. `_smDefaultShowId()` (Show Mode button, Quick bar, Snap &
  Log, trade screen) now prefers today's show, then the active show, so the button still opens an ended show on purpose.
- **Tests:** `tests/show-mode/show-mode-autoopen.e2e.mjs` (11 checks × classic and v2, iPhone 13 / Pixel 7 / Desktop
  Chrome; 11 fail on the old code). show-mode, join-show, show-status, snap-log, trade-log, quick-bar, show-home,
  seller-v2, seller-v2-phone, x-stack-events unchanged. `double-sale-offline.e2e.mjs` times out on its offline reload
  with or without this change (not looked into).

**Decisions from the user (2026-10-23):** sellers stay signed in across refresh; seller card
photos may be stored in a private bucket; table number from `show_sellers.table_number`; trade
sales out of scope; social assets show the seller's handle only by opt-in; use both Claude vision
and CardSight identify.

### Add cards choice sheet + one-card add (session 2026-10-26)
Seller feedback: **Add cards** went straight to the case scan, but at a table they usually add one
or two cards. Home → **Add cards** now opens a bottom sheet (`#smAddBackdrop`, `smOpenAddSheet()` /
`smAddChoose(kind)`, closed on any route change) with four options:
- **One card** → `#/sm/<show>/addone`, the single-card camera from Sell (`smRenderSell('add')`,
  camera only, no Scan/Search toggle). The photo is saved first (capture `entry_point =
  'case_scan'`, since the DB check only allows sell_card / manual_sale / case_scan), then identified
  with Claude + CardSight as in Sell. The result sheet (`_smRenderAddResult()`) has three states:
  - **New card:** a "Your price" field, pre-filled with the rounded market price unless the seller
    already typed one; **Add to case · live now** (`smAddToCase()`); Wrong card? (switches to a
    CardSight candidate, `smAddUseCandidate()`); Edit details; Add back photo.
  - **Already in your case** (`smMatchInventory`, e.g. a cert match): **Scan next card**, with
    "Add another copy" and "It's a different card" links. Nothing is added unless asked.
  - **Couldn't read:** Try again / Type it in.
  After an add the sheet clears for the next card, and the title shows "N added".
- **A whole case** → the Phase 3 case scan (`/add/scan`). Its "Other ways to add cards" link was
  removed.
- **Type it in** → `#/sm/<show>/addtype` (`smRenderAddType()`): player/character, year, card #,
  set, parallel, grader, grade, cert #, price. It needs a player or set. Opened from a scan (Edit
  details / It's a different card / Type it in), it is pre-filled, keeps the photo
  (`sessionStorage.smAddDraft`) and returns to the camera after adding. From the sheet, the form
  clears for the next card.
- **Upload a spreadsheet** → clicks the classic `#uploadZone` file input inside the tap; the
  column mapper (z-index 950) opens above Show Mode.
- All adds go through `_smAddNewCard()` → the existing `add_item` outbox op (source `show_mode`,
  published to the show, capture attached as the primary image).
- Analytics: `sm_card_added` (`via: scan|typed`), plus `capture_attached` (`entryPoint: 'add_card'`).
- Tests: `tests/show-mode/add-cards.e2e.mjs` covers the sheet, one card (new / wrong card /
  already in case / another copy), Edit details, Type it in, the spreadsheet file picker and
  Cancel. `case-scan.e2e.mjs` now enters through the sheet.

### Fix: Sell → Search rows showed no player name (session 2026-10-26)
Seller screenshot: search results on the dark Sell screen showed only "2024 · Bowman Chrome ·
##CPA-JP · PSA 9", with no player name, and the rows ran off the right edge.
- **Name invisible:** it was in the markup but white on white. `#showModeRoot button { color:
  inherit }` (id selector) beat `.sm-list--light .sm-row { color: ink }`, so the row buttons
  inherited the dark screen's white text. Fixed with `#showModeRoot .sm-list--light .sm-row,
  #showModeRoot .sm-row--button { color: var(--sm-ink) }`.
- **Rows wider than the screen:** grid items default to `min-width: auto`, so a no-wrap title
  widened the column. `.sm-list > * { min-width: 0 }`, `.sm-row-meta { overflow-wrap: anywhere }`,
  and `.sm-scroll { overflow-x: hidden }`.
- **"##CPA-JP":** card numbers stored with their own "#" got a second one. Every Show Mode
  display now goes through `_smCardNum()`.
- **Dark bars on the search box:** the auto-focused input drew its focus outline inside the
  rounded box. The ring is now on `.sm-search:focus-within` (yellow on dark, ink on light).
- Tests: 4 new checks in `show-mode.e2e.mjs` (name text is ink, no sideways scroll, single "#",
  a very long card number doesn't widen the screen) — 52/52 on iPhone 13 and Pixel 7.

### Phase 3 — case scan, screens A–D (done, session 2026-10-24)
Replaces the classic one-request Bulk Scan inside Show Mode (Home → **Add cards**). All code is in
`js/show-mode-scan.js` (`sc*` names). **No migration and no server job.** The phone drives the work
and keeps batch state in IndexedDB (DB v2 adds the stores `scanBatches` and `scanPhotos`). The only
server change is optional: the bulk-scan prompt now also asks for a per-card `box`.
- **A (`/add/scan[/<batchId>]`)**: dark camera with a square 3×3 guide. The shutter captures the
  guide area at 2000px, JPEG 0.8; "Photos" picks several from the camera roll. Each photo goes into
  IndexedDB **before** anything is uploaded, then joins the queue at once. The tray shows numbered
  thumbnails plus "~N cards". **Done · N** → B. "Other ways to add cards" opens the classic
  Sell / Add menu.
- **Queue (`_scProcessLoop`)**: one photo at a time. Each photo calls the already-deployed
  `bulk-scan` Edge Function (Claude, all cards in the photo, 60s timeout, one photo per request)
  and `cardsight-identify` with `all: true` (every detection) in parallel.
  - A server error or timeout retries with backoff (5s, doubling, max 60s), and fails after
    `SC_MAX_ATTEMPTS` (5).
  - A dropped connection is "Waiting for signal" and doesn't use up an attempt. The `online`
    event restarts it.
  - 413/415 fail at once.
  - A photo left "working" by a closed app goes back in the queue on the next login
    (`scResume()`, from `smAfterShowsLoaded()`). The queue also restarts when the page becomes
    visible again.
  - It keeps running while the seller sells (any screen, Show Mode open or not, while the tab is
    alive). When a batch finishes, a toast says "Case scan ready · Review", and the home screen
    shows a "Case scan" banner (`scHomeBannerHTML()`).
- **Matching (`scBuildItems`)**: Claude's cards are paired with CardSight detections by player last
  name + year.
  - Paired → confidence 0.95, using the catalog's set/number/parallel and Claude's slab label.
  - Claude alone → high 0.9 / medium 0.7 / low 0.4.
  - Unpaired CardSight detections become 0.5 "Wrong card?" options on the unpaired cards.
  - If Claude found nothing, the CardSight detections stand alone.
  - **Rule (`scClassify`)**: matched when top ≥ `SC_MATCH_MIN` (0.85) and it leads the second by
    ≥ `SC_MATCH_GAP` (0.10); else needs a look. A card with no player/set → failed, with Claude's
    note (e.g. "glare on the slab label"); the prompt now lists unreadable cards too. The classic
    bulk-scan review filters those out.
  - Crops come from the `box` (padded 6%, 1200px). Without a box (bulk-scan not redeployed yet)
    the whole photo is the thumbnail and no crop capture is made.
  - A slab whose cert matches an available card is marked "Already in your case" (`existingId`).
  - Prices: `_scPriceItems()` fills market price via `_smMarketFor()` (comp-lookup), one card at a
    time, and pre-fills an empty price with it.
- **B (`/add/batches/<id>`)**: ink summary (`found of ~estimate`, `role=progressbar`), one row per
  photo (Done n cards / Working / Waiting for signal / Failed) with **Retry now**. **Review N ready
  now** works as soon as any photo is done. Also **Keep selling** and **Add photos**.
- **C (`/review`)**: **Needs a look** first (accent-soft rows; Pick / Fix → D), then **Matched**
  (44px checkbox, inline price, "Your photo" / "Case photo" / "Already in your case"). **Add N to
  case · live now** → `scCommit()`:
  - Each checked match gets its inventory id stored **first** (state `committing`), so a second
    tap or a crash resend the same idempotent `add_item` op (source `case_scan`, published to the
    show).
  - A crop becomes a `case_scan` capture attached to the new card. For an existing slab the
    capture is linked through the new outbox op `attach_capture`, and no duplicate is created.
  - Unchecked and needs-a-look cards stay in the batch. The batch completes (and its full photos
    are dropped from the device) once nothing is left. Completed batches are deleted after 7 days.
- **D (`/items/<id>`)**: the seller's crop (110×154, or the whole photo), candidate tiles (2-up),
  "Neither? Type it in" (fields; a typed card becomes confidence 1.0), **Use this match**,
  **Retake this card** (one photo through the single-card `smIdentify()`, replacing the
  candidates and crop), **Skip for now** (back, unchanged), "Not a card — remove it" (skipped).
- **`cardsight-identify.js`**: `all: true` adds `detections[]` (each normalized like
  `detection`). Single-card calls are unchanged.
- **Analytics:** scan_batch_started, scan_photo_uploaded (attempt, bytes, latencyMs, cards),
  scan_photo_failed, scan_review_completed, capture_attached (`attachType: 'case_scan'`).
- **Tests:** `tests/show-mode/case-scan.e2e.mjs`. It has 11 unit checks plus the full flow (3
  photos with a forced 503 → Retry now → review → fix → commit → re-commit adds nothing; resume
  after a mid-photo reload; offline → Waiting for signal → online). All pass on iPhone 13 and
  Pixel 7.

**Deviations from the spec (Phase 3):** no presigned upload / server worker / `ScanBatch` tables.
Identification is phone-driven, because the Netlify plan's background functions are unconfirmed.
Each request now carries one photo, which removes the old whole-case timeout. So the batch lives on
one device: it can't be reviewed from another phone, and photos aren't stored on the server until
they're committed as crops. D's "Search it" is "Type it in" (no catalog search). Show-local "today"
and estimates use simple counts (~6 cards per unprocessed photo).

**To get per-card crops:** redeploy bulk-scan (`supabase functions deploy bulk-scan --project-ref
qtnqawqlmttogwnjieky`). Without it everything works, but case-scan cards use the whole photo.

### Phase 4 — images, share handle, analytics (session 2026-10-26)
**Card images.** `smCardImage(card)` / `_smCardThumb(card)` (js/show-mode.js) pick, in order:
1. A photo saved on this device (IndexedDB blob URL).
2. The seller's photo from another device. `_smLoadRemoteThumbs()` reads `card_captures.crop_key`
   for cards whose `primary_capture_id` photo isn't on this device, then gets signed URLs for the
   private bucket (`createSignedUrls`, 1 hour).
   - Runs when Show Mode opens and on every `smRefresh()`.
   - Only looks up what's missing or within 5 minutes of expiring. A photo that hasn't finished
     uploading is retried after 10 minutes.
3. The CardSight stock image for `card.CatalogCardId`, through `netlify/functions/card-image.js`
   (`GET /v1/images/cards/{id}?format=raw` from CardSight's SDK).
   - Netlify's CDN caches each image for 30 days, and a missing one for a day.
   - A stock image that fails to load becomes a blank tile and isn't requested again this session
     (`_smStockMissing`). Stock tiles use `object-fit: contain`.
4. A blank tile.

**Catalog ids** (`inventory.catalog_card_id`; `card.CatalogCardId` via `dbRowToCard()`):
- **New Show Mode cards:** taken from the identification, on one-card add, Add & sell, Recent
  scans and case scan, for whichever candidate the seller picked.
- **Confirm screen edits:** changing the player, year, set or number drops the id.
- **Writes:** `record_sale` skips unknown columns, so the id goes in `p_new_item` as is.
  `_smOpAddItem()` strips it on a missing-column error.
- **Existing cards:** `_saveCatalogCardId()` saves the id from comp results when the match came
  from CardSight. That covers the classic Check Comps (`runCompCheck()`) and Show Mode market
  prices (`_smMarketFor()`). Those matches are high-confidence only and cost no extra quota.
- Only real CardSight UUIDs are saved (`CATALOG_ID_RE`).

**Backfill** (in the migration, idempotent):
- A card gets its newest uploaded, non-deleted attached photo as `primary_capture_id`
  (`image_source = 'seller'`), plus that photo's catalog id.
- A card with only a catalog id gets `image_source = 'stock'`.
- Other existing cards fill in as comp checks run.

**Share card** (The Drop, used by Show Mode's Share sale and the Report tab):
- **Photo:** `openShareCardModal()` fills the photo step from `smCardPhotoDataUrl(card)`: the
  photo on this device, else the seller's photo from another device, else the stock image. It's
  fetched as a data URL so the canvas still exports. A note says which photo it is ("Your photo
  from when you scanned this card" / "Catalog image… Change Photo to use your own"). With nothing
  found, the photo step stays required as before.
- **Handle opt-in** (`#dropShowHandle`, off by default):
  - The handle is the seller's Instagram (from the profile) or, if none, their CardShow handle.
  - When on, it's drawn on the venue line ("Cal Expo, Sacramento, CA · @handle") and the caption
    footer starts "Sold by @handle".
  - The choice is saved on `sellers.share_handle` (localStorage before the migration) and reset on
    sign-out.
  - Payment method is still never shown.

**Analytics** (`show_events`):
- `sm_images_shown` (`{seller, stock, none}`), once per Show Mode open. "stock" means the card has
  a catalog id, before the browser has tried loading the image.
- `share_opened` (`{photo: seller|stock|upload|none, from}`), `share_handle` (`{on}`), and
  `share_action` (`{action: copy_caption|download|native_share, handle}`), logged under the sale's
  show (nothing for an off-show sale).

**Tests:**
- `tests/show-mode/images.e2e.mjs`: 24 checks on iPhone 13 and Pixel 7.
- `card-image.test.mjs`: the function, with CardSight stubbed.
- `show-mode-images.test.sql`: the backfill, run twice.

**Not done in Phase 4:**
- Images on the buyer pages (show.html, seller-browse.html) and in the classic inventory table.
  Seller photos are in a private bucket, so buyers would need a server-signed URL. Stock images
  could go on those pages as they are.
- "Sell several" and catalog search in manual entry (see "Known gaps"). The double-sale dialog
  shipped later (see "Double-sale dialog + offline inventory").
- Whether CardSight counts image requests against the 750/month quota isn't documented. The 30-day
  CDN cache keeps repeat requests low.

### Double-sale dialog + offline inventory (session 2026-10-27)
**Double sale.** When `record_sale()` returns `already_sold` (the card was sold on another phone or
in the classic view), `_smOpSale()` saves the refused sale in IndexedDB (`conflicts` store, DB v3)
and `smShowNextConflict()` opens a dialog (`#smConflictOverlay`, a `.modal-overlay` appended to
`<body>`, so it shows on any screen, Show Mode or classic):
- It shows both sales. The earlier one comes from `sales` (latest completed row for the card; RLS
  is read-own), else from the inventory row's sold fields (a classic sale).
- **Keep the earlier sale**: drops mine (the card already shows the earlier sale after
  `_smRefetchCard()`).
- **Undo the earlier sale, keep mine**: only when the earlier sale is a Show Mode sale under ~10
  minutes old. Calls `void_sale()` on it (needs a signal), then re-queues my sale with the same
  `client_sale_id` (`record_sale()` wrote nothing for the refused attempt). A late
  `undo_window_expired` re-renders the dialog without this option.
- **It's a second copy, record mine too**: hidden for a card with a cert # (a slab can't have a
  twin). Creates a new card with the same details, sold through `record_sale()`'s `p_new_item`.
- **Decide later**: closes; the dialog comes back on the next login / Show Mode open
  (`smAfterShowsLoaded()`). Sign-out removes the open dialog but keeps the record.
- Several conflicts show one after another. Analytics: `sale_conflict`, `sale_conflict_resolved`
  (`{action}`).
- The classic-path fallback (`_smLegacySale`, before the sales migration) doesn't detect conflicts.

**Offline inventory** (not behind the Show Mode flag; the classic view uses it too):
- **Saved:** after a good load (`smInventoryLoaded()`, from `loginAsSeller()`) and after every
  change (`smCacheInventorySoon()`, debounced 1.5s, from `updateStats()`), the seller's cards go to
  the `cache` store as `inv:<handle>` (Sets as arrays, share-card photos left out). Their shows go
  in as `shows:<handle>` after `loadShowsFromDB()` succeeds.
- **Used:** `fetchSellerInventoryFromDB()` returns false (no signal) → `smLoadCachedInventory()`,
  then queued outbox ops are re-applied, so an unsynced sale still shows sold. `loadShowsFromDB()`
  failing (`_showsLoadFailed`, distinct from "no shows") → `smLoadCachedShows()`, so Show Mode can
  open. Toast "No signal — showing your cards as of 3:12 PM"; Show Mode home shows the same notice.
- **Back online:** the `online` event, or a 30s retry timer (venue wifi can be up with no
  internet), runs `smReloadAfterOffline()`: reloads cards and shows, re-applies the outbox,
  toasts "Back online".
- **Sign-out** deletes the seller's cached copy (`smClearOfflineCache()`), so it doesn't stay on a
  shared phone. The outbox is untouched, as before.
- Classic-view edits made offline still aren't queued (they fail as before); only Show Mode sales
  and adds go through the outbox.

Tests: `tests/show-mode/double-sale-offline.e2e.mjs` (33 checks: cache saved, offline reload with
cards and shows, offline sale survives a reload and syncs, the three choices, decide later,
sign-out clears the cache).

## Social Sale Ingestion — Graded Cards (session 2026-10-12)

Turns public Instagram/X posts of show-floor sales into verified, deduplicated sale records.
Built from Build Spec v1. **Phase 1 is built (manual intake + review loop).** Phase 2 registries
(hashtags, watchlist, slot planner, caption filter, image triage) are built; the Instagram/X
pollers are not (they need Meta App Review and an X API plan).

**v1 scope:** graded slabs (PSA/BGS/SGC/CGC/TAG), USD, one slab per post, cash or stated price
only. Trades, offers, lots and bundles are rejected.

### Key decisions (from the spec)
- **D1:** approved sales go to `social_sales`, never `show_floor_transactions`, so organizer
  GMV and sell-through stay platform-only. `v_comp_sales` unions both for comps
  (service_role only; `security_invoker`).
- **D2:** no scraping. A pasted URL is only a reference and dedup key; screenshots are what
  gets read.
- **D3:** no poster identity on sale records. `social_posts` keeps a hashed `post_key` and a
  caption with @handles/URLs stripped (`cleanCaption()`).
  (Changed by the Instagram ingest, 2026-11-01: `social_posts.poster_username` now holds the
  poster of a tagged post, so they can be credited. Still never on a sale record.)
- **D4:** images live in the private `social-evidence` bucket until review finishes + 30 days,
  then `purge-social-evidence` deletes them.
- **D5:** auto-approve needs `SOCIAL_AUTO_APPROVE=true` **and** ≥200 reviewed rows of the §8
  pattern at ≥98% precision (`autoApproveGate()`). Every row records `auto_eligible`, so
  precision is measured while auto-approve is off.
- **D6:** `graded_certs` caches every grader lookup permanently (PSA free tier is 100/day).

### Pipeline
```
social-intake (admin)          create draft → add_media ×N → submit → status 'queued'
  ↓ kickStage (x-social-pipeline-secret)
extract-social-sale-background claim_social_posts → Claude (claude-opus-5-5, all images +
                               caption, one call) → processExtraction():
                                 single-card gate (distinct_slab_count ≠ 1 or bundle words → multi_card)
                                 sticker = asking, never sold; caption "asking X, sold Y"
                                 trade / sticker-only / no cert → rejected
                               → social_extractions rows 'pending_verify'
  ↓
verify-certs-background        graded_certs cache → PSA API (claim_api_call) → card match
                               → one-digit cert recovery (cache only) → GTCR stolen check
                               → 'pending_resolve' (budget out: parked, sweep retries)
  ↓
resolve-and-route-background   comp-lookup sanity band (0.4×–2.5×) → show attribution →
                               sale date → same-cert ±3 days check → score → auto or 'review'
  ↓
social-review-api (admin)      approve / approve off-floor / reject / duplicate / reverify
                               → publishExtraction() → social_sales (merges same cert ±3 days,
                               corroboration_count + 1)
```
Each stage is status-driven and idempotent. Stages hand off with `kickStage()` (POST to the next
background function). `social-pipeline-sweep` re-kicks waiting work hourly and deletes drafts
older than a day. Claims use `FOR UPDATE SKIP LOCKED` RPCs; a claim older than 15 minutes can be
retaken.

### Things that differ from the spec, and why
- **Image uploads are one per call** (`create` → `add_media` → `submit`). A 10-image carousel in
  one request would exceed Netlify's ~6MB body limit.
- **Shared module.** The pipeline's logic is in `netlify/lib/social-pipeline.js`, required by
  each function, rather than duplicated (the usual pattern here). Ten functions share most of
  it.
- **Anthropic SDK.** `@anthropic-ai/sdk` was added to `package.json`. Extraction uses
  `claude-opus-5-5` (effort `high`, server-side `fallbacks: "default"`, checks
  `stop_reason === 'refusal'`). Image triage uses `claude-haiku-5-5`.
- **No Kapture.** Nothing Kapture-related exists in this repo, so the stolen check is GTCR only
  (`GTCR_READ_API_KEY`).
- **Non-PSA graders.** No cert API is wired for BGS/SGC/CGC/TAG yet (open question 2). They get
  `verify_status 'unsupported_grader'` and always go to review.
- **Show score threshold is 0.4.** A city or venue match inside the show's dates is enough, as long
  as no other show scores within 0.1. Date alone never attributes a post. A show the submitter
  picks at intake wins outright (`show_match_method 'submitter'`).
- **Sold above sticker** blocks approval behind a confirm, rather than a hard reject.
- **Reviewer edits** to a price set its source/basis to `'reviewer'`. The edit diff is stored in
  `review_edits` / `edited_fields` for precision reporting.

### Admin UI (app.html, "📥 Social Sales" admin tab, `#socialIntakePanel`)
- **Review:** image with the slab's bbox, caption, editable fields with the grader's record under
  each (red when it disagrees), reason chips. Keys: `A` approve, `R` reject (pick a reason first),
  `D` duplicate lookup, `J`/`K` next/prev.
- **Add posts:** one post (URL, posted time, optional show, caption, 1–10 screenshots), or a bulk
  drop (each screenshot = one post), optionally run through the discovery caption filter.
  Images are compressed client-side with `_scanCardCompressImage()` (1600px, JPEG 0.85).
- **Report:** precision by sold-price source and grader, auto-approve gate status, pipeline
  counts, PSA lookups used today.
- **Hashtags & watchlist:** `show_hashtags` (show tags active −1/+2 days around the show) and
  `social_watchlist`.
JS lives in the `// ── SOCIAL SALES (admin)` block (`siOpen`, `siLoadQueue`, `siApprove`, …).

### Setup checklist
1. Run `supabase/migrations/20261012120000_social_sales_v1.sql` (it also creates the private
   `social-evidence` bucket), then `20261012140000_social_sales_v2.sql`. Run the check query at the
   end of v2.
2. Set `SOCIAL_PIPELINE_SECRET` in Netlify (plus the existing `ANTHROPIC_API_KEY`,
   `PSA_API_TOKEN`, `SUPABASE_SERVICE_KEY`). Redeploy.
3. Leave `SOCIAL_AUTO_APPROVE` unset until the Report tab shows the gate would pass.

### Not built yet
- Instagram mentions webhook, tagged-media and hashtag polling, X search (Phase 2). They need Meta
  App Review / an X plan. Pollers should insert `social_posts` rows with the right
  `ingest_method` and `source_hashtag`, call `captionFilter()` (stage 2), set status `queued`,
  and kick extraction. Stage 3 image triage already runs for those methods.
- Weekly digest, community submission form (Phase 3), seller "claim" of a social sale.
- `CERT_FORMATS` regexes are starting values; check them against real slabs before go-live.

### Verified
Pure logic (price rules, single-card gate, caption parsing, card match, show attribution, sale
date) passed a Node test script. The migration ran twice cleanly on local Postgres 16 with a
Supabase stub, and the claim/budget RPCs, generated columns, view, and anon/authenticated
lock-out all behaved as intended. The admin UI was tested in a headless browser against mocked API
responses. **No live run against Supabase, PSA or Claude has happened yet.**

### v2 upgrade (session 2026-10-12)
Built from the "v1 → v2 delta" spec. `SOCIAL_INGEST_SPEC_v2.md` and `social_sales_v1_to_v2.sql`,
which that spec refers to, were not available (not in the repo or Drive). So
`20261012140000_social_sales_v2.sql` was written against the schema v1 actually created (the
"v1.2" row of the delta: sticker/sold prices and `show_hashtags` already present). Step 0 and
Group C applied; Groups A and B were checked and the gaps filled.

**Database (`20261012140000_social_sales_v2.sql`, one transaction, re-runnable):**
- Renames: `card_subject → player`, `card_year → year`, `card_variant → parallel` on
  `social_sales` and `social_extractions`; `graded_certs` `subject/brand/variety →
  player/card_set/parallel`.
- `grade` is text on all three tables, normalized like `'10'`, `'9.5'`.
- **`social_sales.card_fingerprint` is copied from `show_floor_transactions`' own generated
  expression** (read from `pg_attrdef`), because that table was built in the dashboard and its
  exact expression isn't tracked anywhere. If that table has no generated fingerprint, or the
  expression can't be reused, it falls back to the documented 7-field format and raises a
  WARNING. The check query at the bottom of the file compares the two expressions.
- New `social_sales` columns: `card_title`, `category`, `subcategory`, `is_test`,
  `api_eligible`. A CHECK makes `asking_price = sold_price` whenever the basis is
  `assumed_equal_sold`.
- `social_posts`: `filter_stage`, `filter_reason`, status `pending_filter` / `filtered_out`
  (v1's `rejected` / `funnel_*` rows are converted), plus a status CHECK.
- RPCs: `consume_api_budget` → `claim_api_call`; new `claim_hashtag_slot(tag, account)` (30
  unique tags per IG account per rolling 7 days, advisory-locked) and `claim_filter_posts`.
  All service-role only.
- `is_cardshow_admin()` (SECURITY DEFINER) backs an admin-only SELECT policy on every social
  table. Writes stay service-role only.
- `v_comp_sales` is readable by signed-in users and excludes test rows on both sides. Each
  table's RLS decides what shows, so social rows appear only for admins and the service role.
- v1's view block now skips itself once the columns are renamed, so re-running v1 after v2 is
  harmless.

**Code:**
- **Extraction** now asks for `player` / `card_set` / `parallel` (v1 key names still accepted)
  and for category/subcategory from the app's vocabulary. `resolveCategory()` validates it, with
  accents and punctuation ignored. In verify, PSA's `Category` fills in a missing category.
- **Text fields:** `normalizeGrade()` and `normalizeYear()` write grade and year in the formats
  the app writes to `show_floor_transactions` (`parseFloat` grade, `parseInt` year, so
  "2018-19" → `2018`). `card_title` keeps the full year and uses the app's `buildCardTitle()`
  shape.
- **Reject reason:** a sticker with no sold price is now `no_sold_price` (was `sticker_only`).
- **Discovery funnel:**
  - `prefilterPost()` runs three stages: metadata, caption filter, and Haiku image triage.
  - It is driven by `prefilter-social-posts-background`, which claims `pending_filter` posts.
  - Survivors go to `queued`; the rest go to `filtered_out` with their stage and reason, and
    per-stage counts go to `hashtag_yield`.
  - Image triage moved here from the extract function.
  - A bulk drop with the filter box ticked goes through it; manual posts skip it.
- **Show matching** also reads `shows.state`, as a weak signal that can't attribute a post on its
  own.
- **Review approve:**
  - With no show picked, approve saves the sale as `approved_offfloor`, so a post matched on date
    only lands off-floor.
  - Under `assumed_equal_sold`, asking always equals sold. In the UI the asking field is locked
    and follows sold.
  - Category and subcategory are editable, and `card_title` is rebuilt when its parts change.
- **Hashtag slots:** the slot planner aligns `week_start` to Monday, the same as
  `claim_hashtag_slot()`. `P.claimHashtagSlot()` is the wrapper the future IG poller must call
  before querying a new tag.

**Kept as-is, differing from the delta's wording:**
- `social_extractions` keeps flat card columns instead of a `card_read` jsonb. The keys inside are
  the same names.
- Image triage sends the stored image (≤1600px). There's no server-side resize library, so it is
  not a separate low-res copy.

**Verified:**
- Local Postgres 16 with a Supabase stub. `show_floor_transactions` had a generated fingerprint,
  an integer `year` and a numeric `grade`.
- Run order v1 → v2 → v2 → v1 → v2: all clean.
- Data converted as expected. A social sale and a platform sale of the same card and grade got
  identical fingerprints.
- A fake show id failed the FK. A mismatched `assumed_equal_sold` asking price failed the CHECK.
- Slot cap: 30 tags granted, the 31st refused, reuse allowed, a second account independent.
- Access: a seller saw platform rows only in `v_comp_sales` and no social rows; an admin saw both.
  Writes from admins were denied, and anon/authenticated calls to `claim_api_call` /
  `claim_filter_posts` were refused.
- Node tests covered the new extraction fields, category resolution and prefilter stages (mocked
  DB). A headless browser tested the review form.
- **Still no live run against Supabase, PSA or Claude.**

### Price-unknown sales and background slabs (session 2026-10-12)
Two real "In/Out" posts were rejected before review (a PSA slab posed with fanned cash, "In"/"Out"
overlays, no stated amount).
- **Slab count:** the extraction prompt now counts only *subject* slabs (the one being shown as
  sold), ignoring slabs in a background case or binder. It also reports `background_slab_count`
  (kept in `extraction_raw`). The stage-3 triage question says the same.
- **Price unknown → review:** the prompt reports `sale_signal` (In/Out overlay, posed with cash,
  "sold"-type caption) and `cash_visible`, and only counts cash when every bill is visible.
  `processExtraction()` sends a slab with no sold price to review (reason `price_unknown`) when
  there's a sale signal: the model's flags, counted bills, or `SOLD_WORD_RE` in the caption. With
  no sale signal (e.g. a sticker alone) it is still rejected as `no_sold_price`.
- A price-unknown row has `sold_price`/`sold_price_source` null and never matches the auto-approve
  pattern. `sanityFlag()` returns null for it, and a same-cert match is `possible_duplicate`.
- **Review:** the form shows "sale, price not stated" and the sticker for reference. The reviewer
  types the sold price (source becomes `reviewer`) or rejects with "Price unclear". With no
  sticker, asking defaults to the sold price (`assumed_equal_sold`).
- v2's one-off "reject rows with no sold price" UPDATE was removed, so re-running v2 can't reject
  these rows.
- **Run again:** re-uploading the same screenshot is refused (image hash dedup), so Recent posts
  has a "↻ Run again" button for posts that ended without a sale (rejected, multi_card, no_slab,
  filtered_out, failed, or read with a rejected slab). `social-review-api` `rerun` deletes the
  post's extraction rows, resets the post to `queued` and kicks extraction. It refuses a post with
  a recorded sale, a slab in review, or purged images. The posts list now also shows each read
  post's slab outcome (e.g. "Read → rejected (no sold price)").
- **PSA unavailable → review, not parked:** a missing `PSA_API_TOKEN` or a PSA 401/403 (account
  not approved) now returns `unavailable` from `lookupCert()`, and the slab goes straight to review
  as `format_only` with reason `cert_api_unavailable` ("PSA check unavailable" chip). Before, these
  counted as transient errors and parked the slab in `pending_verify` for up to 24 hours (forever on
  a deploy preview, where the hourly sweep doesn't run). Timeouts and 5xx are still retried.
  The Review header shows how many slabs are parked, and "Run again" on a parked post retries the
  stuck stage instead of re-reading the post.

## Instagram Social Ingest — Phases 0, 1 and 2 (sessions 2026-11-01/02)

Built from "CardShow: Instagram Social Sales Ingest — Build Spec v1" (2026-10-26). **Phases 0
(Graph client), 1 (tagged-post collector) and 2 (admin views, reviewer role) are built.** Phase 3
(story mention webhook) and Phases 4–5 (watchlist collector, hashtag search) are not.

**Live since 2026-11-02:** PR #83 merged; the first scheduled production run collected 7 posts.
All tagged posts so far were vendor announcements and promos, which the caption filter correctly
dropped (`kill_signal` / `no_sale_signal`). A deploy preview's hand-off to the next stage must go to
the preview itself: the `collect` test passes its own URL (`runCollector({ base })`), and a failed
hand-off now reports where it went and why (`summary.pipeline_kick_issue`, `pipeline_base`).

### Built on the v2 pipeline, which isn't on main yet
The spec's ground rule 1 says to reuse the v2 social sale pipeline. That pipeline exists only on
branch `claude/youthful-dijkstra-ejp2uk` (open PR #74, not merged). This branch merges it in, so
**merging this work also merges PR #74**, and needs its two migrations run first.

Because v2 already has a `social_posts` table (with `ingest_method 'ig_tag'` already allowed) and a
`social_watchlist` table, the spec's own `social_posts` table was **not** created. Its fields were
added to v2's table instead:

| Spec | Here |
|---|---|
| `social_posts.source` | v2's `ingest_method` (`'ig_tag'`) |
| `ig_media_id`, `permalink`, `media_type`, `poster_username`, `poster_ig_scoped_id`, `poster_consented` | new columns on v2's `social_posts` |
| `caption` | v2's `caption_clean` (@handles and URLs stripped) |
| `media_url` | not stored; the images are downloaded into v2's private `social-evidence` bucket at collect time (the CDN URL expires) |
| `media_storage_path` / `delete_media_after` | v2's `social_post_media` rows / `purge_after` (30-day evidence purge) |
| status `not_sale` | v2 `filtered_out` (caption filter or image triage), `no_slab`, `multi_card` or `rejected` |
| status `needs_review` / `extracted` | the post's `social_extractions` rows reaching `review` (auto-approve is off) |
| `classification`, `extraction`, `confidence` | v2's `filter_reason`, `extraction_raw`, and per-slab `social_extractions.confidence` |
| `show_id` / show matching | v2's `attributeShow()` in the resolve stage, per slab |
| `shows.social_hashtags` | not added; v2's `show_hashtags` table is the hashtag registry |
| `social_watchlist` (Phase 4 table) | v2's existing `social_watchlist` |

### Phase 0 — `netlify/lib/meta-graph.js`
Put in `netlify/lib/` next to `social-pipeline.js`, not `netlify/functions/lib/` as the spec said.
- `graphGet(path, params, { db?, accessToken? })` builds the URL with `URLSearchParams`, so
  `media.limit(5){caption}` is percent-encoded correctly.
- `graphPaginate(path, params, { stopWhen, maxPages, db? })` follows `paging.next`. `stopWhen(item,
  pageItems)` may be async.
- Network errors and 5xx are retried 3 times (1s, 2s, 4s).
- Meta error codes map to typed errors that are not retried: `190` → `TokenError`, `10` / `200–299` →
  `PermissionError`, `4` / `17` / `32` / `613` → `RateLimitError`, anything else → `GraphError`
  (with `code` / `subcode`).
- With `db` passed, a typed error writes an `integration_health` row (`token_invalid` /
  `permission_missing` / `rate_limited`).
- The token is never logged, thrown or returned: `redactUrl()` and `scrub()` strip it from every
  URL and message (tested with a mocked Graph that echoes the token back).
- **`meta-graph-health.js`** (admin JWT): POST `{test:'ping'}` returns `username` / `media_count`,
  `{test:'braces'}` reads `media.limit(5){caption}`, and `{test:'bad_token'}` sends a fake token and
  expects a `TokenError` plus a `token_invalid` row. Use these for the Phase 0 acceptance checks on a
  deploy, from the browser console as an admin:
  `fetch('/.netlify/functions/meta-graph-health',{method:'POST',headers:{Authorization:'Bearer '+(await db.auth.getSession()).data.session.access_token},body:JSON.stringify({test:'ping'})}).then(r=>r.json())`
- **`{test:'collect'}`** runs one `ig-tags-collector` pass (`runCollector()`, `trigger: 'manual_test'`)
  so it can be tested on a deploy preview, where Netlify doesn't run scheduled functions or allow
  calling them by URL. It reads 1 page of tags with a 6s budget (this function has Netlify's ~10s
  limit), so repeat it while the response's `summary.deferred` is above 0. Every run (scheduled
  too) stores at least one post even when the Instagram read used the whole budget; the first
  preview test read 3 pages (45 posts) and ran out of time before storing any.
  `summary.walk_ms` is how long the Instagram read took. Since a test call only reads the newest
  page, older tagged posts are collected by the production schedule (20 pages, 20s budget). It writes to the same
  Supabase project as production, so the migrations must have run. The pipeline kick goes to the
  preview's own `prefilter-social-posts-background` (`siteBase()` reads `DEPLOY_PRIME_URL`). A
  single slow image download (8s timeout) can still push one call past the limit; just call again.

### Phase 1 — `ig-tags-collector.js` (every 3 hours, netlify.toml)
1. `GET /{IG_USER_ID}/tags` with the spec's fields plus `thumbnail_url` (so a video contributes its
   thumbnail), `limit=50`. Stops at a post already in `social_posts` (by `ig_media_id`) or one older
   than 14 days.
   **Backfill:** until one run has finished the backfill, the window is 365 days instead, so the
   existing WCHE posts (August) are picked up once. In backfill mode, posts already stored are
   skipped instead of ending the walk, so a cut-short run doesn't lose the older posts it didn't
   reach. A run that processes everything (nothing deferred, no page cap hit, no failures) writes
   `"backfill_complete":true` in its `integration_health` detail; later runs find that row and use
   the 14-day window.
2. New posts are processed oldest first, within a 20s budget (scheduled functions get 30s). If it
   runs out, the newest posts wait for the next run, which still reaches them.
3. Each post is inserted as a `draft` (no stage claims drafts), with `ingest_method 'ig_tag'`,
   `poster_username`, `poster_consented = true`, and the same `post_key` manual intake gives that
   link. A post already added by manual intake gets its Instagram id attached instead of a duplicate.
4. Images (each carousel image, a video's thumbnail; max 10, ≤3.3MB, JPEG/PNG/WebP by magic bytes,
   only from `*.cdninstagram.com` / `*.fbcdn.net`) go into `social-evidence` as `social_post_media`.
5. The post moves to `pending_filter`, and `prefilter-social-posts-background` is kicked once per run
   (also when earlier `ig_tag` posts are still waiting in `pending_filter`). If the kick fails, the
   summary's `pipeline_kick_issue` says why; the usual cause on a deploy preview is
   `SOCIAL_PIPELINE_SECRET` not being set for the Deploy Previews context. The hourly sweep only
   runs on production, so on a preview nothing else hands those posts on.
   From there it's the v2 pipeline: caption filter (enforced for discovery posts), image triage,
   Claude extraction, PSA check, show matching, review. No sale is written; nothing reaches
   `show_floor_transactions`.
6. One `integration_health` row per run (`integration = 'ig_tags_collector'`), `ok` with counts or
   the typed error's status.

**Change to v2 for caption-only posts.** v2 filtered out any post with no image. `prefilterPost()`,
`extract-social-sale-background` and `social-review-api`'s `rerun` now accept an `ig_tag` /
`ig_mention` post with no image when it has a caption (`allowsCaptionOnly()`); image triage is
skipped for it. Manual intake is unchanged.

Run it by hand: Netlify → Functions → `ig-tags-collector` → Run now (production deploy only, like
every scheduled function).

### Deleted posts — `social-source-check.js` (Mondays 08:00 UTC)
Checks `ig_tag` posts from the last 90 days with an approved extraction:
1. `GET /{ig_media_id}?fields=id` with the system user token.
2. If that fails, `GET /instagram_oembed?url={permalink}` with the app token
   (`META_APP_ID|META_APP_SECRET`).

Only an oEmbed "does not exist" (code 24, or 100 with that message) marks the post
(`source_deleted_at`); anything else is "unknown" and retried next week. **It does not delete the
sale.** The spec deletes a `show_floor_transactions` row, but social sales live in `social_sales`
(decided 2026-11-01, see below), and one `social_sales` row can merge several posts
(`corroboration_count`). How a deleted post updates or removes that row is left for Phase 2.

**Not verified yet (spec's "verify during build"):** there are no Meta credentials in the build
container, so which method works on the live token is unknown. Graph normally refuses reading
another account's media by id (error 100/33), so expect method 2. The weekly health row records
`present_media_id` / `present_oembed` / `oembed_unavailable` counts; update this note from the first
real run. If `oembed_unavailable` is high, the app needs the "oEmbed Read" feature.

### Migration — `20261103120000_ig_social_ingest.sql`
Run after `20261012120000_social_sales_v1.sql` and `20261012140000_social_sales_v2.sql`. Adds
`integration_health`, `featured_dealers` (empty until Phase 2 approval fills it), and the Instagram
columns on `social_posts` (unique `ig_media_id`, plus `source_checked_at` / `source_deleted_at`).
Admins can read both new tables (v2's `is_cardshow_admin()`); writes are service-role only.

### Rules
- **Poster identity never goes on a sale record.** It lives only in `social_posts.poster_username`
  / `poster_ig_scoped_id` and `featured_dealers`. Approved social sales (`social_sales`) carry no
  username, and no buyer name or handle is ever stored.
- Meta credentials are read only inside `netlify/lib/meta-graph.js` (and the oEmbed app token in
  `social-source-check.js`). Never in app.html, never logged.

### Verified
- Graph client against a mocked `fetch`: brace encoding, retries and backoff, error mapping,
  pagination/stop, health rows, token absent from logs, errors and health rows.
- Collector against a mocked Graph + in-memory DB: inserts tagged posts, carousel/video media, links a
  post already added by link, no duplicates on a second run (stops on page 1), one health row per
  run, a token error writes `token_invalid`. Handing the rows to v2's real `prefilterPost()`: the
  WCHE-style promo was `filtered_out`, the "PSA 10 Charizard sold $850 at WCHE" post was `queued`.
- Migration on local Postgres 16 with a Supabase stub, after v1 + v2, run twice. Sellers can't read
  the new tables or social_posts; admins can read but not write; anon has no access.
- **Not run live** against Meta, Supabase or Claude.

### Decided: approved social sales stay in `social_sales` (2026-11-01)
The spec's Phase 2 writes approved posts to `show_floor_transactions` with
`source = 'social_extract'`. **That is overruled: they stay in `social_sales`** (v2's D1), so
organizer GMV, sell-through and the immutable platform ledger only ever hold platform and manual
sales. `v_comp_sales` already unions both for comps. When Phase 2 is built, its approve step uses
v2's `publishExtraction()` instead of the spec's `approve_social_post` inserting into
`show_floor_transactions`, and the spec's `social_post_transactions` join table isn't needed
(`social_extractions.social_sale_id` already links a slab to its sale). Nothing writes
`source = 'social_extract'` rows.

### Phase 2 — Social Sales admin views and reviewer role (session 2026-11-02)
Extends v2's existing "📥 Social Sales" admin tab instead of adding a second section.

**Sub-tabs:** Review queue (default) · Tagged · Story mentions · Watchlist · Hashtags · Add posts
(admin only) · Report.
- **Tagged / Story mentions** (`siLoadSourcePosts()`, API `source_posts`): `ig_tag` / `ig_mention`
  posts, newest first, each with thumbnail, @poster, date, caption, the slab read, and an outcome
  chip (In review / Approved / Not a sale + reason / Processing). Filter by outcome. "Open in review"
  jumps to that post in the queue; "View post" opens the Instagram permalink. Story mentions shows
  "Story mentions turn on after Meta approval." until Phase 3 exists.
- **Watchlist** is its own sub-tab now, with a disabled "Fetch recent posts · Available after Meta
  approval" button (Phase 4).
- **Review card:** confidence badge (green ≥ 0.85, amber 0.6–0.85, red < 0.6, `_siConfBadge()`),
  @poster, date and "View on Instagram" link, plus a **Not a sale** button (`siNotASale()`, rejects
  with reason `not_a_sale`). Below 600px the action buttons stack full-width.

**Approve (`social-review-api.js` `approve`):**
- Still writes `social_sales` through v2's `publishExtraction()` (decided 2026-11-01, see below), so
  the spec's `approve_social_post` RPC and `social_post_transactions` table were not built.
- **GTCR block:** when the cert number is set, a fresh `P.stolenCheck()` runs. A stolen or lost
  report returns 409 `gtcr_flagged` with "Cert flagged in GTCR. Review before approving." If GTCR
  can't be reached, an earlier flag from the verify stage still blocks, unless the reviewer changed
  the cert or grader. Nothing overrides the block; fix the cert (if it was misread) or reject.
- **Featured dealers:** on approval, a post with `poster_consented = true` adds its poster to
  `featured_dealers` (`tagged_post` for `ig_tag`, `story_mention` for `ig_mention`). Insert-only, so
  an existing row, including an opted-out one, is left alone. The username is never put on the sale.
- `reviewed_by` / `reviewed_at` are set as before.

**Reviewer role (for Meta's App Review test login):**
- Table `social_reviewers` (id → `auth.users`), from `20261104120000_social_reviewer_role.sql`.
  `is_social_reviewer()` adds read-only SELECT policies on the social tables. There are no write
  policies for signed-in users, so RLS refuses any write from the browser.
- `P.requireSocialViewer()` returns `{ user, role: 'admin' | 'reviewer' }`. The API lets reviewers call
  `whoami`, `queue`, `source_posts`, `posts`, `find_sales`, `shows`, `report`, and `hashtags` /
  `watchlist` with op `list`; anything else returns 403 `read_only`.
- **Sign-in:** the Show Admin login (and the password-reset landing) checks `admins`, then
  `social_reviewers` (`_isSocialReviewer()`), and calls `loginAsAdmin({ reviewer: true })`. Reviewers
  get only the Social Sales tab (Shows tab, sidebar and the Admin/Buyer switch hidden), "Reviewer · Read-only" in the nav,
  a read-only notice, disabled fields, and no action buttons (`body.si-readonly` hides
  `.si-admin-only`; the J/K keys still work, A/R/D don't). `_siReadOnly` resets on sign-out.
- **Creating the Meta test login:** Supabase → Authentication → Users → Add user (email + password,
  auto-confirm), then `INSERT INTO social_reviewers (id, note) VALUES ('<user uuid>', 'Meta App Review');`.
  Give Meta that email and password, with "sign in under Show Admin".

**Verified:** headless browser with mocked API responses, as admin and as reviewer, at 1280px and
390px (no sideways scroll); the review API against a fake DB (reviewer writes refused, GTCR block,
featured dealer insert); the migration twice on local Postgres 16 (reviewer reads, seller sees
nothing, reviewer writes and self-insert refused). **Not run live yet.**

**Spec items that don't fit this schema:** `social_posts.show_id` / `transaction_id` (show and sale
are tracked per slab in `social_extractions`, and `shows.id` is text); the spec's per-item "price
type" field (v2 only records sold sales and has sold/asking price sources instead).

## Cost Tracking & Stock Codes (session 2026-11-14)

From dealer feedback ("I gave each card a code name — slab 1, 2, 3… singles 1, 2, 3 — so when I sell I
can log it fast"). Build Spec v1; **Phase 1 is built.** From Phase 2, the quick-sale bar is the Show
Mode quick bar and bulk import is "Import show log" (both under "Trades + Show Home"); lot cost split is
not built. Phase 3's per-show P&L and CSV are covered by Show Home.

### Decisions (Stephen, 2026-11-14)
- **`transaction_costs` is keyed by `client_sale_id`**, not `show_floor_transactions.id`. Every sale now
  gets a phone-generated id: the Sell Drawer (`sdConfirm()`) and Log a Manual Sale set
  `card._clientSaleId`, and the ledger row carries it (unique index from the Show Mode migration).
  So a queued cost write is an idempotent upsert, an offline sale needs no server id, and an off-show
  sale (no ledger row) still has a cost copy. Both ledger inserts retry without `client_sale_id` if
  that column is missing.
- **Phase 2's quick-sale bar will go through `record_sale()` / `void_sale()`** (Show Mode's path), for
  its 10-minute undo and dedupe. Not built yet.
- **Prefixes:** `S` graded (numeric grade — the app's own graded test), `R` everything else,
  `B` sealed, `L` lots. Quick-sale words: slab→S, single/raw→R, box/sealed→B, lot/bundle→L.

### Database (`20261114120000_cost_tracking.sql`, re-runnable)
- `inventory.stock_code` + generated `stock_code_key` (`upper`, letters/digits only), unique per
  `seller_id`. Not secret (inventory is publicly readable); never rendered on buyer pages.
- `stock_code_counters` (owner-only) + `next_stock_code(prefix)`.
- `assign_stock_codes(ids[])` codes the caller's uncoded cards in the order given, skipping numbers a
  dealer typed by hand. `set_stock_code(id, code)` returns `{ok}` / `{error:'duplicate', card_title}`.
  Both SECURITY INVOKER and check `seller_id = auth.uid()`.
- `inventory_costs` (PK `inventory_id`, cascade on delete) and `transaction_costs` (PK
  `client_sale_id`; `inventory_id` set null on delete; `show_id`, `sale_price`, `cost_at_sale`,
  `sold_at`). Owner-only RLS (`owner_id = auth.uid()`, default `auth.uid()`), anon revoked.
- Cost is **never** on `inventory`, `show_inventory` or `show_floor_transactions`.

### App (`js/cost-tracking.js`)
- In memory: `card.StockCode` (from `dbRowToCard`), `card.CostBasis` / `CostAcquiredAt` /
  `CostAcquiredFrom` / `CostNotes` (from `costHydrate()` on login). `cardToDbRow()` writes neither,
  so `updateCardInDB()` can't fail on a duplicate code or leak a cost.
- **Writes after the insert:** `insertCardToDB()` calls `costAfterInsert(card, id)` (covers Add Card,
  POS, bulk scan, Manual Sale); CSV import and Show Mode `add_item` call it too. It writes a waiting
  `card._pendingCost`, sets a typed code (`_pendingStockCode`, falls back to an automatic one on a
  duplicate) or queues auto-assignment (batched, 400ms, one RPC). Sold-on-creation cards get no code.
- **Offline:** every write tries once, and on a network error goes into Show Mode's IndexedDB outbox
  (new op types `cost_upsert`, `sale_cost`, `sale_cost_delete`, `stock_codes`, `stock_code_set`, run
  by `costRunOp()`). `smDrain()` now drains again if an op was queued mid-drain. Missing tables /
  functions set a flag and drop the write (pre-migration). A card added offline in the classic view
  is still not saved to the DB at all (existing behavior), so its cost isn't either.
- **UI:** stock code field + collapsed "🔒 Cost (private)" (paid, date, from, notes on Edit; unrealized
  profit hint) in Add Card and Edit Card; inline duplicate error blocks Save. Cost field in the POS
  review, the bulk-scan card blocks and the Manual Sale drawer. Code chip in the inventory table;
  search matches codes ("s12", "S-12", "slab 12"). "🏷 Assign codes" toolbar button (unsold cards
  shown in the table, in table order). Feature guide entries.
- **Sales:** `costRecordSale(card, clientSaleId, {showId, price})` copies the cost; the toast adds
  "Profit +$35" / "Loss −$20". With no cost, sellers who have entered any cost see an "Add cost" pill
  (`#costAddBar`, bottom — top is taken by first-use tips) → small dialog that saves both the card
  cost and the sale copy. Show Mode: cost copy queued right after the `sale` op; the sold screen shows
  profit or "Add cost"; undo deletes the copy (or cancels it if still queued).
- Share card renderer and caption carry `// NEVER render cost/profit/payment method`.

### Tests
`tests/show-mode/cost-tracking.test.sql` (19 checks: prefixes, order, skipping hand-typed numbers,
duplicates, RLS for owner / other dealer / organizer / anon, cost copy unchanged by later edits),
`cost-tracking.e2e.mjs` (41 checks, iPhone 13 + Pixel 7), `cost-tracking-legacy.e2e.mjs` (migration
not run). The mock now honors a single-column `onConflict` and implements the two stock-code RPCs.

### Open
- Edit Card cost on a card sold in an earlier session doesn't update that sale's copy (no sale id in
  memory after a reload). Phase 3's P&L will list uncosted sales with a quick-add link.
- Show Mode "Log a sale" / "Add & sell" have no cost input yet (the classic Manual Sale does).
- Organizer RLS on `show_floor_transactions` is assumed readable by everyone (not tracked in
  migrations); the cost tables don't depend on that answer.

## Snap & Sell (session 2026-11-15)

Dealer feedback (Nov 2026): "record the sale, and if the AI can't tell what the card is, let me fill
in the blanks later." Built from "Snap & Sell (Capture Now, Resolve Later) — Build Spec v1".
**Phase 1 is built.** Phases 2–3 are not.

### Decisions (Stephen, 2026-11-14), from the Phase 0 discovery
The ledger (`show_floor_transactions`) is one row per card and can't be updated (RLS). So:
1. **Header + items, the light version.** The ledger is not rewritten: every existing row is already a
   one-card checkout. A Snap & Sell sale adds **one** ledger row: `source 'snap'`, card columns empty,
   `api_eligible = false` (so `v_comp_sales` never sees a lot total), `client_sale_id` = the phone's id.
   - Its changing state lives in **`snap_sales`** (owner-only, mutable): needs_review → complete / unresolved_lot.
   - Card detail per checkout goes in **`transaction_items`**, keyed by `sale_key`: the `client_sale_id`
     when there is one, else the ledger row's own id. Existing ledger rows are backfilled one observed,
     confirmed item each. An AFTER INSERT trigger (`sft_items_from_ledger`) adds the item for every new
     non-snap row and deletes it when a reversing (undo) row arrives.
   - The trigger reads the ledger through `to_jsonb()` (its columns were made in the dashboard, so a
     missing column reads null), and swallows its own errors so it can never block a sale.
   - The spec's `capture_status`/`is_lot`/`item_count_hint`/`client_capture_id`/`captured_at` columns on the
     ledger became `snap_sales` columns. The ledger's existing `client_sale_id` is the capture id.
2. **Organizer Analytics reads GMV from the ledger** (`_orgFetchSales()`), not `inventory.sold_price`.
   Undone sales drop out with their reversal. A snap row counts as its items for "cards sold" and
   sell-through: resolved items, else the dealer's "N cards", else 1, via the SECURITY DEFINER
   `show_sale_item_counts(show_id)` (counts only, never prices). Top cards skip lot rows. If the ledger
   can't be read it falls back to inventory. **Older shows may show slightly lower GMV than before**
   where a past ledger write was dropped (the 2026-08-31 activeShowId bug).
3. **AI hold on buyer search (Phase 2):** a `pending_transaction_id` column, not a new status. Not built.
4. **Lives in Show Mode** (its IndexedDB outbox, undo, screens), plus a "Snap & Sell" entry in the classic
   Sell / Add menu and the Feature guide (`ssOpenFromClassic()` opens Show Mode on today's show).

### Capture (`#/sm/<show>/snap`, `ssRenderCapture()`)
- Show Mode home → **Snap & Sell** (above Add cards). Two photo tiles (Items, Payment; plain file inputs
  with `capture="environment"`), the total (required, numeric keypad, auto-focused), payment chips
  Cash / Card / Venmo / Other (last used per seller, `ssLastPay:<handle>`), a "How many cards?" stepper
  plus a Lot chip once there's an items photo, an optional note, **Save sale**.
- Photos are resized to 1600px JPEG (`_ssCompress()`, re-encoding strips EXIF) as soon as they're picked.
- Save writes the record to IndexedDB (`snapSales` store, Show Mode DB **v4**) with the photo blobs,
  queues a `snap_sale` outbox op, and goes home with "Sale saved · $120 · details later" + Undo.
  Measured 0.4s from opening the screen to the toast, offline, with two photos (headless Chromium).
- No IndexedDB → the sale stays in memory and a "Not saved offline on this phone" banner shows.

### Sync (outbox ops, `ssRunOp()` in js/snap-sell.js, dispatched from `_smRunOp()`)
- **`snap_sale`**: upserts `snap_sales` (ignoreDuplicates) → inserts the ledger row (a 23505 on
  `client_sale_id` means an earlier try got there; the id is read back) → links `snap_sales.transaction_id`
  → uploads photos to `sale-photos/<uid>/<client_sale_id>/<photo>.jpg` and adds `transaction_photos` rows.
  Each step is remembered on the record (`headerSaved`, `transactionId`, `txLinked`, `uploaded`), so a
  retry repeats nothing. After upload the payment photo is deleted from the phone; the items photo is
  kept for the inbox thumbnail.
- The show is read from the DB (`_ssShowFor()`) when `shows{}` isn't loaded yet (offline reload).
- **`snap_void`**: `void_snap_sale()` — 10 minutes from when the server got it, only while needs_review;
  adds the reversing ledger row and deletes items. An undo before the sale left the phone just drops
  the queued op.
- **`snap_resolve`**: replaces the sale's items (delete the rest, upsert by id), sets `capture_status`,
  and marks linked inventory cards Sold (`neq('status','Sold')`, so once). **No ledger row** for those
  cards: the snap row already holds the total.
- `ssLoad(handle)` (login, online and offline paths) merges this phone's records with `snap_sales`
  (+ items, photos). The phone's copy wins until it has synced. `ssReset()` on sign-out.
- Header pill "N sales syncing" while records are unsynced.

### Needs details (`#/sm/<show>/needs`, `/needs/<id>`)
- Home shows **Needs details (N)**; Recent sales lists snap sales (badge, Undo for 10 minutes); Sold
  today / Sales include them.
- List grouped by show, newest first: items photo, total, method, time ("Today 2:14 PM"), card count, note.
- Editor: items photo (signed URL, or the copy on the phone), total/method/time/show, **payment photo
  only after "Show payment photo"**. Add cards by search over unsold inventory (stock codes too: "S12",
  "slab 12") or "Card not in my inventory" (free text). Per-card price: typed = `observed`, blank =
  `allocated` estimate shown as the placeholder. Running total; a mismatch warns but still saves (the
  entered total stays the truth). **Mark complete** or **Keep as lot** (no details needed).
- `ssAllocate(total, items)`: typed prices kept; the rest split by asking price (a card with no price
  weighs the average; even split if none have one), rounded down to the cent, leftover to the top card.

### Report tab (classic)
`ssReportRows(showId)` adds one row per snap sale for the part of its total **not** already shown by a
linked inventory card (`ssRemainder()`), so revenue = what was entered, never double-counted. Rows count
toward revenue, transactions, payments and the log (tagged NEEDS DETAILS / SNAP, no share button), not
toward vs-ask, best/worst or top cards. The CSV export includes them.

### Privacy
- Photos and all three tables are owner-only (RLS + storage folder = `auth.uid()`); `void_snap_sale` and
  `show_sale_item_counts` refuse anon.
- No identification or vision function is called in Phase 1. Phase 2 must send only `kind = 'items'` photos.
- Snap sales never reach the share card, captions, buyer pages or organizer views (counts only).

### Tests
`tests/show-mode/snap-sell.test.sql` (26 checks: backfill + GMV match, trigger, undo row, RLS for owner / other
dealer / organizer / anon, storage folders, undo window, item counts, source check) and
`snap-sell.e2e.mjs` (49 checks, iPhone 13 + Pixel 7: split math, offline capture timing, offline reload,
10 offline sales sync with no duplicates, replayed op, undo before/after sync, Needs details resolve,
Keep as lot, Report and analytics totals, no vision calls). The mock gained `void_snap_sale`,
`show_sale_item_counts` and `.not('id','in',…)`.

### Not built yet
- Phase 2: background identification of the items photo (reuse bulk-scan + case-scan matching), lot price
  suggestions from AI, the `pending_transaction_id` buyer-search hold.
- Phase 3: inbox filters/search by time, `transaction_item_costs` and the header cost sum (Snap & Sell
  sales have no cost/profit yet), payment-photo retention setting + cleanup job, comps guard tests on
  `price_basis = 'observed'`.
- Off-show Snap & Sell from the classic view (it always opens on a show in Show Mode).
- A resolved sale can't be reopened from the app yet.
- Vendor questions still open before Phase 2: typical/biggest lot size, see AI suggestions right away or
  only in the inbox, lots from published inventory or from boxes never entered.

## Snap & Log (session 2026-11-29)

From Tito's feedback (Nov 29): "snap and save later" for buys and trades too. Built from "CardShow — Snap & Log
Addendum v1". **A1–A3 and A7 are built and merged to main (PR #111, 2026-11-30).** A4 (identification on both sides, note parsing, opt-in cash reading),
A5 (AI-prefilled resolve, type change in the inbox) and A6 (Show Home counts by type, the NOV7-10 golden test) wait
for Tito's field test (phone camera + Notes, four photos per deal and a one-line note).

### Decisions (Stephen, 2026-11-29), from the Phase 0 report
1. **The capture fields live on `snap_sales`, not the ledger.** The ledger can't be updated and every signed-in user
   can read it. The addendum's `capture_note` is the existing `snap_sales.note` (owner-only).
   - **Sales** still write one ledger row at capture, so organizer GMV is right straight away.
   - **Trades and buys** never touch the ledger. Logging one runs `record_trade()` with the capture's id
     (`dealer_transactions.client_capture_id` = `snap_sales.client_sale_id`), and `snap_sales.dealer_txn_id` links them.
2. **Type changes after a sale synced:** `set_snap_capture_type()` writes a reversing ledger row (no 10-minute limit,
   only while the capture is unconfirmed) and moves the total to "You got". Trade → sale is refused once a reversal used
   the capture's id (`already_reversed`). Built and tested in SQL; the inbox UI for it is A5.
3. **A4 will run server-side** (a `-background` function, like `mcp-photo-job-background.js`), using
   `cardsight-identify` (`all: true`) and Claude directly, since `bulk-scan` checks the user's login token.
4. **Quick bar:** `lot 120` still saves straight away (dealers rely on it); `snap` opens Snap & Log; `>` works as the
   trade separator (`T S21 > Luka PSA 9 +20`).

### Migration (`20261217120000_snap_log.sql`, re-runnable)
- `transaction_photos.kind`: `cards_out`, `cards_in`, `cash_out`, `cash_in`, `payment_screen` (old `items` → `cards_out`,
  `payment` → `payment_screen`), plus `direction` (out / in).
- `snap_sales`: `inferred_type` (sale/buy/trade, default sale), `type_confirmed`, `note_parse` (A4), `cash_in`,
  `cash_out`, `dealer_txn_id`, `reversed_transaction_id`. `amount` may be null, but a sale must have one.
- `show_sale_item_counts()` counts sales only. `void_snap_sale()` also undoes a "Done, no details needed" sale
  (`unresolved_lot` with no cards) within 10 minutes.
- `set_snap_capture_type(id, type)` (invoker, owner only), see decision 2.
- Tests: `tests/show-mode/snap-log.test.sh` (20 checks: photo migration and counts, trade with no money, sale needs a
  total, old kind refused, item counts, sale → trade reversal nets GMV to 0, already_reversed, amount_required,
  resolved, another dealer, anon).

### Capture screen (`ssRenderCapture()`, js/snap-sell.js)
- **Going out:** Cards you gave (up to 4 photos), Money you paid. **Coming in:** Cards you got (up to 4), Money you got.
  A money slot opens: Photo of cash · Photo of payment screen ("We never read these") · Just type the amount.
- **Type** (`ssInferType()`): cards out and in → Trade; out only → Sale; in only → Buy; nothing or money only → Save
  disabled ("Add a card photo or a note"); a note only needs a chip. Tapping a chip sets `type_confirmed`.
- **Save rules** (`ssDraftProblem()`): a Sale needs "You got"; a buy or trade needs nothing beyond a photo or note.
  "Done, no details needed" (sales only) saves it as `unresolved_lot`. Payment chips and the card count show for sales.
- Note field with "Tap the mic on your keyboard" (no audio recorded). One-time tip "Shoot cards flat on the table".
- Toasts: "Sale saved · $80 · details later", "Trade saved · details later", "Buy saved · details later".
- Photos carry `kind` and `direction`; money photos (cash and payment screens) leave the phone once uploaded.
- Before the migration: a sale saves without the new columns (photos as the old kinds); a trade or buy stays on the
  phone (`localOnly`) with a one-time toast, and can still be logged from Needs details.

### Finishing a trade or buy (`_ssDrawCapture()`, `ssLogCapture()`)
- Needs details lists them with a Trade/Buy badge and "N out / N in photos · got $20". Opening one shows the photos
  grouped Going out | Coming in (money photos only after "Show money photos") and the note.
- **Log this trade** opens the trade screen with the photos and note at the top and the cash filled in (both ways
  when both were typed: the trade screen gained a "Both" cash option). `tlSave()` uses the capture's id as the
  trade's client id, marks the capture complete (`ssCaptureLogged()`) and queues `snap_link` (sets `dealer_txn_id`,
  `capture_status 'complete'`). A refused trade, or undoing it, puts the capture back in Needs details.
- Not counted anywhere until logged: no ledger row, `ssRemainder()` = 0, not in the Report tab or today's totals.

### Labels (A7)
Show Mode button, classic Sell / Add menu and the Feature guide say **Snap & Log** — "Sale, buy or trade, details
later". No element ids changed. The Dashboard Redesign isn't built, so there's nothing else to rename.

### Tests
`snap-log.e2e.mjs` (49 checks, iPhone 13 + Pixel 7): the inference table, save rules, sale under 5s and trade under 10s
offline, chip override, Done no details, 10 mixed offline captures sync once each with GMV from sales only, photo
kinds and directions, Needs details → trade screen → `record_trade` linked to the capture, undo unlinks, cash both
ways, quick bar `snap` and `>`, no vision calls, width. `snap-sell.e2e.mjs` updated for the new screen.

### Not built yet (A4–A6)
- Identification of both card photos, note parsing into `note_parse`, the opt-in "read cash photos" setting
  (needs a `sellers` column, granted for reading), value suggestions (asking price out, Card Hedge comp in).
- AI-prefilled trade screen (suggested out/in items), type change in the inbox (`set_snap_capture_type` + UI),
  "Keep as is" for unidentified trades.
- Show Home "3 trades and 1 buy need details" (today `needs_review` counts all three together) and the NOV7-10 golden
  test.

## Trades + Show Home (session 2026-11-18)

Dealer TitoCollects (Nov 2026): 23 of the 29 cards that left his Nov 7 show were traded, not sold. He
runs his business in a spreadsheet; its **Show Report** tab is the acceptance target. Built from
"Trades + Show Home — Build Spec v1". **Phases 1–4 are built and merged to main (PR #86,
2026-11-19)**: data model + metrics engine + golden fixture, Show Home, show-log import, trade screen, and
the quick bar.

### Decisions (Stephen, 2026-11-18), from the Phase 0 discovery
1. **Built on the Snap & Sell branch** (both shipped together in PR #86, merged 2026-11-19).
2. **Trades and buys live in `dealer_transactions` (owner-only, editable), not on the ledger.** The spec
   put them on `show_floor_transactions`, but that table is readable by every signed-in user and can't
   be updated, so trade cash/values would reach organizers and trades couldn't be edited or undone.
   - The ledger still holds only cash sales at CardShow shows, so organizer GMV can't change.
   - Sales at a dealer's private show (and imported sales there) also go in `dealer_transactions`.
   - Organizers get a trade **count** only: `show_trade_count(show_id)` (SECURITY DEFINER).
   - The ledger gained `txn_type` (`sale` / `lot_sale`, default `sale`; existing Snap & Sell lots set
     to `lot_sale`) and the source `'import'`. No `cash_in`/`cash_out` on the ledger: its `sold_price`
     already is the cash received.
3. **`transaction_item_costs` built here** (was Snap & Sell Phase 3): the cost of each card at the
   moment it left. A one-card sale's cost copies over from `transaction_costs` by trigger, whichever
   arrives first (`_copy_sale_cost_to_item()`), and existing ones were backfilled. Lots and trades write
   item costs directly.
4. **Unbalanced trades in the fixture = 2, not 3.** By the spec's own formula NOV7-06 balances ($100 out
   + $20 cash paid = $120 in), since the CSV records Tito paying the $20. Revisit when Tito answers.

### Schema (`20261118120000_trades_show_home.sql`, re-runnable)
- `dealer_shows` (owner-only): shows not run on CardShow ("Mall Show").
- `dealer_transactions` (owner-only): `txn_type` sale/lot_sale/trade/buy, `show_id` **or**
  `dealer_show_id`, `cash_in`/`cash_out`, `is_ungrouped` (import bucket), `client_capture_id` (unique,
  offline retries), `source` app/import, `import_key` (unique per owner, Phase 3 dedup).
- `transaction_items`: `direction` out/in, `dealer_txn_id`; `price_basis` now also
  `agreed_trade_value` and `unknown`. A trade's items use `sale_key = dealer_transactions.id`.
  For `in` items, `price` = agreed value (trade) or price paid (buy), `inventory_id` = the card.
- `inventory_costs.acquired_txn_id` → the trade or buy that brought the card in.
- `inventory_snapshots` (owner-only): show_start / show_end / baseline / manual, card count, cost and ask
  totals, missing-cost/price counts. One show_start and one show_end per dealer per show (unique index);
  `client_snapshot_id` for offline retries. Nothing writes them yet (Phase 2).
- The ledger trigger `sft_items_from_ledger` (from snap_sell) now also skips `lot_sale` rows (their
  cards are added per card), marks non-comp rows' items `allocated`, and copies an item cost that
  arrived first.
- `balance_delta` is **computed** in the report, not stored: (Σ out value + cash_out) − (Σ in value +
  cash_in) per trade, ungrouped buckets excluded.

### `dealer_show_report(p_show_id text, p_dealer_show_id uuid)` → jsonb
SECURITY INVOKER (RLS keeps it to the caller's rows). Checkouts = the caller's live ledger sales at the
show (undone sales and their reversals dropped) + their `dealer_transactions` at the show. Cards out =
`direction = 'out'` items; cost = `transaction_item_costs` (missing = 0, counted in `cost_coverage`).
Returns every field in the spec's table: show result, trades, cash sales, what came in / still on hand
(in-card cost = `inventory_costs.cost_basis`, else agreed value; ask = current `inventory.price`),
cash, data quality (`cost_coverage`, `cards_missing_cost`, `unbalanced_trades`, `ungrouped_cards`,
`needs_review` from Snap & Sell), `mix` (traded / cash_sale / lot, cards + value), `rows[]` (code, title,
cost, value, profit, Win/Loss/Even, type, txn/item ids, price basis), snapshots and growth. Full
precision; round in display only.

### Golden fixture — TitoCollects, Nov 7 2026
Import package in Drive (`cardshow_inventory_import.csv`, `cardshow_transactions_nov7.csv`,
`cardshow_transaction_items_nov7.csv`, plus `README_TitoCollects_Import.md` and
`cardshow_import_issues.csv`). **Not committed**: it's a real dealer's inventory and costs.
- `scripts/load_fixture_tito_nov7.js --dir <csvs> --owner <uuid> [--handle h] [--show <CardShow id>] > f.sql`
  writes SQL (ids derived from owner + row, so loading twice changes nothing). Without `--show` it
  makes a private "Mall Show"; with `--show` the cash and lot sales go on the ledger (`source 'import'`,
  `is_test`, lot `api_eligible = false`) and trades still go in `dealer_transactions`.
- Mapping: LOT_SALE→lot_sale, SALE→sale, TRADE→trade, TRADE_UNGROUPED→trade + `is_ungrouped`; blank cash
  = 0; Single 78's blank cost = 0; other blank costs stay unknown.
- `tests/show-mode/trades.test.sh` (`TITO_FIXTURE_DIR=… ./trades.test.sh`, as a Postgres user) → 54
  checks: every value in the spec's table (29 out, +$240, 7.4%, +$145 / +$95, 51.7%, 15/3/11, +100/−90,
  trades 23/2925/3070, cash 6/300/395, in 68/5956/7726, on hand 56/4256/5596), mix 23/4/2, chained trade
  S-75 (cost 100, −10), same numbers at a CardShow show, organizer GMV $395 with no trade rows on the
  ledger, trade count 6 for organizers, RLS (other user / anon see nothing, can't edit), migration leaves
  ledger GMV unchanged, item-cost backfill, snapshot once-per-show + growth, editing a trade's cash.

### Phase 2 — Show Home (session 2026-11-19)
**Migration `20261119120000_show_home.sql`** (run after the trades one; re-runnable):
- `dealer_show_report()` replaced with the same function plus `unbalanced` ([{txn_id, delta}]) and
  `ungrouped_txn_ids`, so each data-quality warning links to its fix. 47 fields, under Postgres's
  100-argument limit for `jsonb_build_object`; split it before adding many more.
- `dealer_show_list()` (invoker): the caller's CardShow shows (in `show_sellers`, or with their sales on
  the ledger or trades) and private `dealer_shows`, each with `cards_out`, `net_pl`, `missing_cost`.
- `take_inventory_snapshot(kind, show_id, dealer_show_id, client_snapshot_id)` (definer, owner = caller):
  Available cards; missing cost/price count as 0 and are counted. A second show_start/show_end for the
  same show, or a retry with the same client id, returns the existing row (`already: true`).
- `close_ended_show_snapshots()` (service_role only), run hourly by `close-show-snapshots.js`: writes the
  show_end for every show_start without one once the show's last day is over in its time zone (Pacific
  when none). So "automatic at 11:59 pm" lands within the first hour after midnight.

**`js/show-home.js` (sh*), seller tab "📈 Shows" (`switchSellerTab('shows')`, `#showHomePanel`):**
- **List:** each show with date, cards out, net P/L; all-time total; "+ Add a show you did outside
  CardShow" (inserts `dealer_shows`).
- **Show Home**, in the spec's order: KPI row (Net P/L, Margin on cost, Trade value gained, Cash sale
  profit, Win rate + W/L/E); inline SVG donuts "What left" (traded / cash sale / lot, Cards↔Value toggle)
  and "Results" (win / loss / even), legends always written out, empty ring when all zero; Trades and
  Cash sales cards; What came in and Still on hand; Inventory start / end / change with "Take start
  snapshot now" and "End show"; every card out, sortable, tap → transaction detail (both sides, cash,
  balance); data-quality strip (unbalanced trades → detail, ungrouped → the bucket, needs details →
  Show Mode `/needs`, missing cost → filters the table, "Add cost" upserts `transaction_item_costs`);
  Export CSV (cards + summary, no payment method or photos). Empty show → "Log your first sale or trade".
- Positive numbers `var(--accent)`, negative `var(--danger)`. The classic app is dark only (no light
  theme exists outside Show Mode); everything uses the theme variables.
- **Snapshots** go through Show Mode's outbox (op `inv_snapshot`, `shRunOp()`). **Deviation:** online,
  the server computes the snapshot (`take_inventory_snapshot`), because the phone's costs may not have
  loaded yet when a show starts; a snapshot taken offline keeps the phone's numbers from that moment
  (`op.offline`) and is inserted directly when it syncs.
- **show_start** (`shEnsureShowStart(showId)`, once per seller per show via `shStart:<handle>:<show>`,
  only on a show day): opening Show Mode, and the first sale — Sell Drawer `sdConfirm()` (before the card
  is marked sold), Show Mode `smMarkSold()`, Snap & Sell `ssSave()`.
- **Baseline:** "📌 Set baseline" on My Inventory; `#baselineStrip` shows "Since baseline (date): ±N cards
  · cost ±$ · asking ±$" against the cards on this phone (`shLoadBaseline()` after costs load on login).
- Feature guide entry "Show results". `shReset()` on sign-out.

**Tests:** `show-home.test.sql` (run by `trades.test.sh`, 14 checks on Tito's fixture: report unchanged +
the two lists, show list for a private and a CardShow show, start snapshot = 152 / $10,451 / $13,379,
once per show, retry by client id, other dealer's show refused, hourly closer writes once and only as
service role, anon refused) — `trades.test.sh` now prints 68 PASS. `show-home.e2e.mjs` (iPhone 13 +
Pixel 7, synthetic report with the spec's numbers and made-up card names): list + all-time total, every
KPI and section value formatted, donuts and toggle, sorting, quality strip → trade detail, CSV, start
snapshot once, Add cost, empty show, add a private show, baseline + strip, offline snapshot keeps its
numbers, show_start once when Show Mode opens, no sideways scroll. The mock gained `dealer_show_list`,
`dealer_show_report` (canned) and `take_inventory_snapshot`.

### Phase 3 — Import a show log (session 2026-11-20)
For dealers who log shows in a spreadsheet or with Claude (Tito). Columns: Date, Time, Type (SOLD / TRADE /
BUY), Cards Out (stock codes), Cards In (descriptions), Cash In, Cash Out, Payment Method, Notes.

**Migration `20261120120000_show_log_import.sql`** (after the Show Home one; re-runnable):
- `inventory.identification_status` (null, or `'unidentified'` for a card made from a log's Cards In).
- `import_show_log(p_show_id, p_dealer_show_id, p_txns jsonb)` (invoker): the whole reviewed log in one
  database transaction. Rows are processed by time.
  - Skips a row whose `import_key` is already imported (`dealer_transactions.import_key`, or a ledger row
    whose `client_sale_id` = md5(owner | key)).
  - SOLD at a CardShow show → the ledger (`source 'import'`): one card = `sale` (the ledger trigger adds the
    item, `transaction_costs` adds its cost); several = `lot_sale` with `allocated` items, `api_eligible false`.
  - SOLD at a private show, TRADE and BUY → `dealer_transactions` (`source 'import'`). A trade with nothing
    in is `is_ungrouped`.
  - Cards in: new inventory (`Available`, price 0, `identification_status 'unidentified'`), the code written
    in the log if free, else `assign_stock_codes()`; `inventory_costs` = agreed value / price paid with
    `acquired_txn_id`; item `agreed_trade_value` (trade) or `observed` (buy). `card_ref.import_ref` lets a
    later row (even in a later import) trade that card away again.
  - Cards out: marked Sold (`payment_method 'Trade'` on trades), item + `transaction_item_costs` from
    `inventory_costs`.
  - Refuses the whole import on another dealer's card, a card already sold, or an unknown ref.
  - Writes only columns the table has (`_import_insert()`, `_import_update_inventory()`), since
    `inventory` and the ledger were built in the dashboard.
- `show_log_imported_keys(text[])`: which rows are already in (the review greys them out).

**`js/show-log-import.js` (im*), Show Home → "⬆ Import show log":**
- Reads a CSV/TSV/Excel file or pasted text (CSV, tab-separated, or a Markdown table straight from
  Claude, with chat text around it). Header row found by name; dates like `11/7/26`, `Nov 7`, `2026-11-07`;
  times like `2:15 PM`, `14:15`.
- Cards Out: split on `, ; + & and`; each must start with a stock code (`S12`, `S-12`, `Slab 12`,
  `single 4`). Cards In: split on `; |` and commas outside brackets; `S-67: Charizard PSA 9` keeps code
  S-67; grader + grade read from the text.
- Import key = SHA-256 of date | time (or row number) | cards out (cards in for a buy).
- Values: one-card sale = cash in; buy of one card = cash out; several cards sold together = split by
  asking price (amber); 1-for-1 trade = out at its asking price, in from the balance (amber); any other
  trade or buy split is left blank (red) for the dealer.
- Review: red errors block the import (unknown or sold code, a code used twice, bad date/time/type, missing
  values); amber warnings don't (estimates, unbalanced trades, date outside the show, a Cards In code
  already taken). Codes and values editable, rows can be left out, cards in added/removed. A trade's
  card that came in earlier in the same log shows "Came in earlier in this log".
- After import: inventory, costs and Show Home reload; GTCR reconcile runs.
- **Needs details:** chip on the card in My Inventory, search "needs details", a Show Home strip line,
  and a section in Show Mode → Needs details (opens Edit Card). Saving in Edit Card clears the flag and
  publishes the card to `activeShowId`. Add My Cards and the admin publish skip these cards.
- Needs a signal; nothing is queued. Retrying is safe (dedup).

**Tests:** `show-log-import.test.sh` (Postgres, synthetic, 38 checks: first import and re-import, hand-
calculated report for SOLD / lot / TRADE with cash both ways / chained trade / BUY / ungrouped, codes,
costs, refusals write nothing, CardShow show → ledger once, anon refused). `show-log-import.e2e.mjs`
(iPhone 13 + Pixel 7): parsers, review errors and estimates, fixing a row, the payload, re-import all
"already imported", CSV file, Needs details chip/search/Edit Card, Add My Cards skips them.

### Phase 4 — trade screen (session 2026-11-21)
Built first, at Stephen's request ("Start with the trade screen in Show Mode"); the quick-bar `T`/`B` syntax
is still to come.

**Migration `20261121120000_trade_logging.sql`** (run in production 2026-11-19; after the import one; uses its `_import_insert` /
`_import_update_inventory` helpers; re-runnable):
- `record_trade(p_client_id, p_show_id, p_dealer_show_id, p_txn)` (invoker): one trade or buy into
  `dealer_transactions` (`source 'app'`, `client_capture_id` = the phone's id).
  - A retry with the same client id returns the first result and writes nothing.
  - Every card out is checked first; an already-sold card, another dealer's card or an unknown id returns
    `{error}` and writes nothing.
  - Cards in keep the id the phone gave them (`inventory.id`), status Available at the asking price typed
    (else 0), `identification_status 'unidentified'`, a code from the title ("S-88: …") if free, else
    `assign_stock_codes()`. `inventory_costs` = agreed value / price paid, `acquired_txn_id` set; items
    `agreed_trade_value` (trade) or `observed` (buy).
  - Cards out: item + `transaction_item_costs`, marked Sold (`payment_method 'Trade'`, sold price = value),
    and their `show_inventory` rows deleted so they leave the buyer pages and organizer counts.
  - Never touches the ledger.
- `update_dealer_trade(p_txn_id, p_vals)`: cash in/out, note, item values. An in-card's value also updates its
  cost; an out-card's value its sold price. Which cards were traded can't change (undo and log again).
- `delete_dealer_trade(p_txn_id)`: out cards back to Available (sold fields cleared, back on the trade's
  show), in cards deleted, the trade row deleted (items and item costs cascade). Refused with
  `card_moved_on` once a card that came in has been sold or traded on (undo the later one first).

**`js/trade-log.js` (tl*)**, Show Mode home → **Log a trade or buy** (also in the classic Sell / Add menu and
the Feature guide, `tlOpenFromClassic()`):
- Trade / Buy toggle (`#/sm/<show>/trade`, `/buy`). Cards going out: search unsold cards by stock code
  ("S12", "slab 12") or name; value prefilled with the asking price, editable. Cards coming in: a title
  (grader and grade read from it, a leading code kept), the agreed value or price paid, and an optional
  asking price. Cash: No cash / I got cash / I paid cash.
- `tlTotals()`: balance = out value + cash paid − in value − cash received. One card in with no value is
  worth the balance, shown in amber as an estimate; two or more blank values block saving (never split).
  A buy with blank cash pays what the cards are worth. The balance bar says "You're giving $X more" with a
  one-tap "I got $X cash" / "I paid $X cash"; an uneven trade still saves.
- Save (`tlSave()`): applies the trade on the phone at once (`tlApply()`: outs Sold as Trade and off the
  show, ins added with Needs details and their cost), queues `trade_save`, goes home with an Undo toast.
  A trade record is kept in localStorage (`tlRecent:<handle>`, last 20) for Recent and undo.
  `smApplyPendingOps()` re-applies queued trades after a reload.
- Sync (`tlRunOp()`): the server's stock codes are written onto the new cards (`_tlCodes` keeps them across
  an inventory reload); GTCR reconcile runs. A refused trade is taken off the phone with a toast
  ("S-12 was already sold") and the card is re-read from the server.
- Undo: within 10 minutes from the toast or the Recent row. Before it synced, the queued op is just
  dropped. After, `trade_delete` (finds the trade by client id) runs `delete_dealer_trade()`; if the server
  refuses (`card_moved_on`) the trade is put back on the phone.
- Show Home's transaction detail gains **Edit values** (`shEditTrade()`) and **Undo trade / buy**
  (`shDeleteTrade()`) for trades and buys, logged or imported; both reload inventory and Show Home.
- **Revenue fix:** traded cards are Sold with `PaymentMethod 'Trade'` (from Phase 3 imports too), which the
  classic stat strip, Report tab, Report CSV and Show Mode "Sold today" were counting as sales.
  `isSoldForCash()` (app.html) now leaves them out; their numbers are on Show Home.

**Tests:** `trade-logging.test.sh` (Postgres, synthetic, 15 checks: phone ids kept, outs Sold as Trade and off
the show, retry writes nothing, buy with a taken code, Show Home report, nothing on the ledger, refusals,
edit, delete puts cards back on the show, chained trade cost and delete order, other dealer, anon).
`trade-log.e2e.mjs` (iPhone 13 + Pixel 7): balance math, offline trade under a second, offline reload,
sync with codes, undo before and after sync, buy, two blank values blocked, already-sold refusal, Show Home
edit and undo, revenue excludes trades, no sideways scroll. The mock gained `record_trade`,
`update_dealer_trade`, `delete_dealer_trade`.

### Quick bar (session 2026-11-21)
Cost Tracking Phase 2's quick-sale bar plus Trades Phase 4's `T`/`B` syntax. No spec document was found, so
it's built from the decisions already recorded here (sales through `record_sale()`/`void_sale()`, the
S/R/B/L words). **`js/quick-bar.js` (qb*)**, at the top of the Show Mode home (`qbHTML()`, between the
stats and Sell a card). No migration.
- **Syntax** (`qbParse()`, case-insensitive):
  - `S12 120` / `slab 12 120` / `s-12 $120` — sell at $120. A payment word anywhere (`cash`, `venmo`,
    `card`/`cc`, `zelle`/`paypal`/`apple pay` → Other) sets the payment, else the last one used.
  - `S12` alone — sell at the asking price (refused if the card has none).
  - `S12 120 R4 15` — several cards, each with its own price (separate sales).
  - `S12 R4 130` — **refused**: one price for several cards is never split; the message suggests `lot 130`.
  - `lot 120 [3 cards] [venmo]` — a Snap & Sell lot with no photos (`ssQuickLot()` in snap-sell.js),
    Needs details later. `lot` followed by a number always means a lot sale; type `L12` to sell code L-12.
  - `T S12 [R4] for wemby psa 10 +20` — trade (`for`, `->`, `→`, `=>`); `+N` = you got cash, `-N` = you paid,
    anywhere in the line. Cards out at their asking price; one card in is worth the balance.
  - `B 50 charizard psa 9` / `B charizard psa 9 $50` / `buy luka rc 40` — buy one card (amount: a `$` token,
    else the first word, else the last word).
  - When the bar can't value it on its own (nothing back yet, several cards in, a card out with no asking
    price, a buy with no price or several cards), Enter opens the trade/buy screen pre-filled instead.
- **Preview** (`#qbPreview`, `aria-live`): what Enter will do ("Sell S-1 Dylan Crews · $100 · Cash — Enter to
  save"), amber when Enter opens the screen, red with the reason on an error (unknown code, sold card,
  code twice, unknown word); the button is disabled and Enter shakes the box.
- **Saves:** sales queue one `sale` op per card exactly like `smMarkSold()` (plus the private cost copy),
  without leaving the home screen; toast "Sold S-1 · $100 · Cash · Profit +$x" with Undo (10s, all the cards,
  via `smUndoSale()`; Recent sales still has Undo for 10 minutes). Trades and buys set `_tlDraft` and call
  `tlSave()`. Lots call `ssQuickLot()`. All offline-first through the outbox.
- The typed text and focus survive home re-renders (`qbBeforeRender()` / `qbAfterRender()` in `smRenderHome()`).
- The input's handler is `qbOnInput()`, not `qbInput()`: inside a form, an inline handler named like an
  input's id resolves to the element.
- Feature guide entry "Quick bar"; `qbReset()` on sign-out.

**Tests:** `quick-bar.e2e.mjs` (iPhone 13 + Pixel 7): every syntax form and error, live preview, text kept
across a re-render, sale + sync + Undo, two cards offline, lot → Snap & Sell, trade and buy through
`record_trade`, two cards for one price opens the buy screen, help, no sideways scroll.

### App changes in Phase 1
- Organizer Analytics `_orgFetchSales()` reads the ledger with `select('*')` and treats `txn_type =
  'lot_sale'` as a lot too.
- Snap & Sell's ledger row sends `txn_type` (`lot_sale` for a lot), retrying without it before the migration.

### Not built yet
- Phase 2 gaps: the 1.5s-on-4G target wasn't measured on a real phone (one RPC per screen); grouping
  ungrouped imported trades from the detail view; a classic-view sale's `show_start` can race the sale's
  own DB write and count the sold card (Show Mode and Snap & Sell queue the snapshot first).
- Phase 3 gaps: undoing an import (delete its transactions and new cards) isn't built; the import isn't
  queued offline; Cards In split on commas, so a title with a comma becomes two cards until fixed in review.
- Quick bar gaps: Show Mode only (no classic-view bar); no buyer handle or note on a sale; a card with no
  stock code can't be sold from it. Trade screen gaps: no photos or camera identification of cards coming in; a trade at a private (non-CardShow) show
  can't be logged from Show Mode; edit can't change which cards were traded; undo of a trade made on
  another phone only from Show Home.
- Organizer UI for the trade count.
- Snap & Sell's `snap_resolve` still doesn't write `transaction_item_costs` for lot cards.
- Questions for Tito from the import README (direction of the $20, Captain Pikachu $100, $25 on
  NOV7-09, which Glaceon, Slab 50, the 12 ungrouped trades, missing costs/asks).

## Seller Dashboard v2 (Phases 1–8 built, sessions 2026-11-25/29)

Build spec: "CardShow — Seller Dashboard Redesign — Build Spec v1" (Stephen, given in chat), amended by
`docs/seller-dashboard-v2-decisions.md` (that file wins where they disagree). Replaces the seller tab bar, toolbar and
sidebar with a left nav (desktop) / bottom tab bar (phone) around four jobs: add cards → get ready for shows →
marketplace → sales. **Re-home, don't rewrite:** no sale, publish, Show Mode, outbox or SQL code changes.

**Flag:** `SELLER_NAV_V2_ENABLED = true` in `js/seller-shell.js`, **on for every seller since 2026-11-30**. Per browser
(localStorage `sellerNavTest`): `?seller_nav=0` keeps the classic view, `?seller_nav=1` forces v2, `?seller_nav=default`
goes back to the flag. Rollback: set the flag to `false` and bump `seller-shell.js?v=`. The classic UI stays until v2 has been
on for everyone for 2 weeks (remove it after 2026-12-14). With v2 off nothing changes: all
CSS is scoped to `body.seller-v2`, and the only app.html JS edits are `ss2Init()` at the end of `loginAsSeller()`'s sync
part and `ss2Teardown()` at the start of `signOut()`, `loginAsAdmin()`, `enterAsBuyer()`. New token `--muted-text: #9aa3c2`.

**Phase 1 (shell):**
- `ss2Init()` builds once: `#sellerNav` (prepended to `.seller-layout`; + Add cards, Home, Inventory count, Shows date
  chip for a joined show ≤7 days out, Marketplace with badge + sub-items, Sales & reports; footer Table QR, Settings =
  Profile, Help & tour = `#navHelpMenu` beside the button, account + sign out), `#sellerTopBar` (search mirrored into
  `#sellerSearchInput` → Inventory; **Open Show Mode** = `smOpenFromNav()`, green dot when a joined show runs today),
  panels `#ss2Home` / `#ss2Shows` / `#ss2Market` / `#ss2Qr` / `#ss2SalesHead` (before `#adminInventoryPanel`), the phone
  tab bar `#sellerTabBarV2` and the More sheet `#ss2MoreSheet` (appended to body).
- **Moved, not copied** (IDs keep working, moved back by `ss2Teardown()`): `#sellerQrPanel` → Table QR, `#sellerStatsRow` → Home. Hidden under v2: `#mainSidebar`, `#sellerTabBar`, `#fabAddCard`,
  `#sidebarToggle`, `#navHelpWrap`, `#navShowModeBtn`, `#navProfileBtn` (and the toolbar + checklist on Sales). The My Shows
  panel (`#sellerShowsPanel`) stays in the hidden sidebar since Phase 4 (the Shows page replaces it).
- **Routes** `#/s/home|inventory|shows|market[/buyers]|sales[/shows|/show/<id>]|qr`, plus `#/s/inventory?addTo=<show>` (Phase 4) and `#/s/market/buyers?tab=orders|offers|holds` (Phase 5). Inventory = `switchSellerTab('inventory')`,
  Sales = `switchSellerTab('report')`, Sales → Show results = `switchSellerTab('shows')`. Last section per seller in
  localStorage `ss2Last:<handle>` (refresh returns to it). Unknown `#/s/…` and Market with the switch off → Home. `#/sm/…`
  is left to Show Mode; a bare `#` (from `href="#"` links) is ignored.
- **Wrapped app functions** (wrapper calls the original, then refreshes the shell): `updateStats`,
  `renderSellerShowsList`, `_ordRenderStrip` / `_moRenderStrip` / `_mhRenderStrip` (badges), `closeShowMode` (puts the
  `#/s/` route back after Show Mode clears its hash), `switchSellerTab` (old callers like the Feature guide update the URL).
- **Market badge** = `ss2MarketCounts()`: orders to confirm + paid ship orders + offers waiting + holds ending ≤24h, from the
  existing pollers' in-memory lists. Use it for Home's Needs-you rows too (Phase 3).
- **Phone (≤767px):** tab bar Home · Cards · + · Shows · More (z-index 120: below Show Mode 150 and modals 200+). With the
  marketplace switch on, slot 5 is **Market** (`#/s/market/buyers`, badge) and an avatar button on Home opens the same
  sheet (profile, Sales & reports, Table QR, Settings, help items, Sign out). Sales has a back chevron to Home. Toast and
  `#costAddBar` sit above the tab bar.
- **Tests:** `tests/show-mode/seller-v2.e2e.mjs` (iPhone 13, Pixel 7, Desktop Chrome; Phase 2 checks too): flag off unchanged, routing,
  back/forward, refresh, Show Mode open/close, search, Market switch on/off, ≥44px targets, sign out restores the sidebar,
  buyer view. Existing suites give the same results with the flag off.
- **Phase 0 findings** worth keeping: bulk "Add to show" = `sellerPublishToShow(showId)` (already acts on checked rows,
  skips cards already in the show / flagged / Needs details, sets `activeShowId`; picker must list joined shows only).
  There is no multi-card sale path. Marketplace order sales and off-show manual sales can only be told apart if
  `dbRowToCard()` maps `inventory.sold_channel` / `source` (open question). Marketplace toasts do show above Show Mode, but
  once, for 3s, untappable; strips don't (see the decisions doc).

**Decisions (2026-11-25):** phone Market tab gated by the marketplace switch; Set baseline lives on Sales & reports; bulk
"Add to show" makes that show the active one (like ⚡ Add My Cards); rollout as above. Details in the decisions doc.

**Phase 2 (Inventory, built 2026-11-25):**
- The classic `renderSellerTable()` still draws the rows; the shell wraps it (`ss2InvRender()`) and decides which rows it gets
  (`ss2InvRows()`: view → reason → sport → graded/raw → show → search → sort). Rows start **unticked** in v2 (the classic
  view pre-ticks every unsold card). The selection (`_ss2Sel`, card objects) survives re-renders and is cleared when the view,
  a filter or the search changes, and when leaving Inventory (so Shows' Add My Cards still acts on every unsold card).
- `#ss2InvChrome` (before the hidden classic `.toolbar`): header (Select on phone, **Import / Export ▾** = upload spreadsheet,
  template, export CSV/Excel; **+ Add cards**), views `#ss2Views` (All, Available (default), At a show, Listed online (switch
  on), Needs attention, Sold, with counts; **+ Save view** stores up to 12 named views in localStorage `ss2Views:<handle>`,
  this device only), filter bar `#ss2FilterBar` (the moved `#sellerSearchInput`, Sport, Graded, Show, Sort), and the bulk bar
  `#ss2BulkBar` that replaces the filter bar while cards are ticked.
- Needs attention reasons (`ss2AttentionReason()`): stolen/lost flag, Needs details, no asking price, no photo (switch on only).
  `ss2InvOpen(view, reason)` opens Inventory on a view from another page.
- Bulk actions, all existing functions reading the ticked rows: **Add to show ▾** (joined shows not over →
  `sellerPublishToShow()`, own toast counting "already there" / held back), **List online** (`openMarketplacePanel()`, switch
  on), **Check comps**, **Mark sold** (exactly one card → `openSellDrawer()`; disabled for 2+), **More ▾** (Take out of a show →
  `sellerRemoveFromShow(showId, cards)`, Assign stock codes → `assignStockCodesBulk(cards)`, Validate sport, Export selected
  CSV/Excel, Delete selected), Clear. Popover `#ss2Pop`. Header checkbox `#ss2SelAll` ticks every row in the view (the table
  isn't paged, so there's no "select all N" link).
- Both `sellerRemoveFromShow()` and `assignStockCodesBulk()` gained an optional cards argument (omitted = old behavior).
- "Where it's for sale" chips under each card title (`_ss2AddWhereChips()`): one per show that isn't over (date · name; ended shows
  are left out, 2026-12-08, `_ss2CardOpenShows()`, and the At a show view counts the same way), NO PHOTO (switch on),
  NOT FOR SALE YET; LISTED / ON HOLD / ORDERED still come from `mkChipHTML()`.
- Card thumbnail left of the title (`_ss2AddThumb()`, 44×62, tap → Edit Card), from Show Mode's `smCardImage()`: the seller's
  photo on this phone, else their photo from another device (signed URL, `_smLoadRemoteThumbs()`), else the catalog image
  (`card-image.js`, letterboxed), else a blank tile. `_ss2LoadThumbs()` loads this phone's photo index once per sign-in and
  re-renders only when new photos arrive.
- **Asking column** (2026-11-27): the classic Price column reads "Asking" in v2 (`_ss2AddAsking()`); tap the price to change it in
  the table (`ss2AskEdit()`: Enter saves via `updateCardInDB()`, Escape cancels; blank = $0). No price → "Add price". Sold rows
  unchanged. **No Comp column** (Stephen, 2026-11-27): keeping comps fresh for every card would cost too many API calls. The
  stock code stays a chip in the title (no separate Code column).
- Hidden in v2: the classic toolbar, the holds/offers/orders strips (their counts are on Home and the Market badge),
  `#bulkDeleteBtn`. Moved: `#gsChecklist` → Home, `#baselineStrip` → a Sales "Inventory baseline" card with Set baseline.
- Home "Needs you" (interim until Phase 3, `_ss2RenderNeeds()`): orders to confirm, offers, holds ending in 24h, orders to ship
  (switch on), Snap & Log captures needing details (→ Show Mode `/needs`), cards that can't go on sale by reason (→ Inventory).
- Phone: checkboxes only in Select mode; the bulk bar is fixed at the bottom in place of the tab bar; Done ends it.

**Phase 3 (Home, built 2026-11-27):** `ss2RenderHome()` from `ss2Refresh()`.
- Greeting: date · "N things need you" (sum of the Needs-you counts) · "show day today" / "next show in N days".
- Next show card (`ss2NextShow()`: nearest joined show not over, any distance): date block, Today/Tomorrow/In N days, table
  number (`show.tables[handle]`), venue, "Cards at this show N / M available" + bar; button **Choose cards for this show**
  (`#/s/shows`), or **Open Show Mode** (`openShowMode(id)`) on a show day. No joined show → "Find a show to sell at"
  (`openJoinShow()`). 0 cards → "Add your first cards".
- Needs you (`_ss2RenderNeeds()`, most urgent first): orders to confirm (minutes left from `confirm_by`), offers, holds ending in
  24h, orders to ship (marketplace switch on), Snap & Sell needing details, then **one** row for cards that can't go on sale (top
  reason; a stolen/lost report always wins) → Inventory Needs attention. Counts from the strips' lists (`ss2MarketCounts()`), no
  new poller. Nothing due → "You're all caught up"; hidden for a seller with no cards. Marketplace rows open the Marketplace page
  on the right tab (Phase 5).
- Your selling flow (`ss2RenderFlow()`, wraps `gsRender`): Add your cards (gs card) · Join a show (gs show) · List cards on the
  marketplace (any listed card; switch on only) · Record a sale & read your report (gs sale + report). Same saved state as the old
  list (`gsChecklist:<handle>`, synced): Hide = `gsDismiss()`, collapse = `gsToggleCollapse()`, experienced sellers start hidden,
  all done → hidden. Help → Getting started list (`gsShowAgain`, wrapped) reopens it on Home. The old `#gsChecklist` sits hidden.
- (The Shows page's Phase 3 "Get ready" rows were replaced by Phase 4's tiles; `ss2RenderGetReady()` is no longer called.)
- KPI row: Available (the classic `#statTotal` / `#statValue` moved in, so `updateStats()` still writes them; moved back on sign-out),
  Listed online (count + % of available; switch on only), Sales this month (cash sales with `SoldDate` this month + Snap & Sell
  remainders, `ss2MonthSales()`) → Sales, Net profit this month (sum of `dealer_show_list()` net P/L for shows starting this month,
  fetched on Home at most every 2 min; "on cards with a cost", plus "N without one" when cards have no cost) → Show results.
  The rest of `#sellerStatsRow` (Graded, Sold, Revenue) is hidden in v2.
- New seller (0 cards): selling flow first, then "Add your first cards"; no Needs you card.
- Tests: Phase 3 checks in `seller-v2.e2e.mjs` (greeting, next show card, show-day button, KPIs, net profit filter, flow
  steps/collapse/hide/bring back, Get ready, marketplace-on KPI + step, brand-new seller).

**Phase 4 (Shows page, built 2026-11-28):** `ss2RenderShows()` from `ss2Refresh()`.
- Header: **Log a show outside CardShow** (`ss2LogOutsideShow()`: opens Sales → Show results and the Show Home "+ Add a show you did
  outside CardShow" form) · **+ Join a show** (`openJoinShow()`).
- Show card (`#ss2ShowCard`): the nearest joined show not over, or the one picked under Also coming up (`_ss2ShowFocus`). Date, when,
  venue, CSF credit (`csfLineHTML`), "No longer listed" warning; **Share show page** (`showUrlPrompt(buildShowPageUrl())`; not
  `copyShowPageLink()`, which loads every seller's cards into memory) and **Open Show Mode**. "Get ready · N of 4 done" tiles:
  1. You're in · Table N ("No table yet. Your organizer assigns it."; sellers can't set it since show_sellers RLS). **Leave show** for
     self-joined shows only (`leaveShowAsSeller()`).
  2. Choose the cards you're bringing: "N of M available" (M = unsold). **All available** = `sellerPublishToShow(id)` with no ticked
     rows; **Pick from inventory** → `#/s/inventory?addTo=<id>`; **Take my cards off this show** = `sellerRemoveFromShow(id)` (the old
     "Remove cards").
  3. Table QR code: `openSellerQRModal()` (marks gs qr); makes that show the active one first, since the table QR carries it.
  4. Starting inventory: read-only. "Taken 9:02 AM" from the show_start row in `inventory_snapshots` (owner-only read, once per show per
     sign-in), "Taken" from `shStart:<handle>:<show>`, else "Taken when you open Show Mode or make your first sale".
  5. Only when the profile is incomplete: Add how buyers reach you → `openProfile()` (the count becomes "of 5").
- **Also coming up:** other joined upcoming shows, each with Get ready (switches the card). **Open to join near you:** the first 3 of
  `_joinableShows()` with Join (`joinShowAsSeller()`; the card appears without a reload through the `renderSellerShowsList` wrapper),
  plus "See every show open to join". "Near you" is the existing order (today's first, then by date), not distance.
- **Past shows:** `dealer_show_list()` rows that are over (end/start date before today) plus every show logged outside CardShow, newest
  first, with cards out, net P/L and the all-shows total. A row opens `#/s/sales/show/<show id>` (or `d-<dealer show id>`): `_ss2Show`
  sets `_shKey` and Sales → Show results opens that Show Home report; its "← Shows" puts the URL back to `#/s/sales/shows`. Sales →
  Show results always opens on the list now (`_shKey` cleared).
- **Pick from inventory** (`ss2InvStartPick()`): URL rewritten to `#/s/inventory`, Available view, select mode on (phone), a banner
  "Choose the cards you're bringing to X", and the bulk bar's Add to show menu replaced by **Add N to X** (`ss2BulkAddToShow(_ss2AddTo)`,
  same `sellerPublishToShow()` path), which returns to Shows. Done (banner) or leaving Inventory ends it.
- Phone: Upcoming / Past segmented control (`ss2ShowsSeg()`); desktop shows both.
- v2 jumps to the old sidebar panel go to the Shows page (`_helpShowSidebar` wrapper for `sellerShows*`), and the join toast says
  "Choose the cards you're bringing on the Shows page" in v2 (the one app.html text change; the classic text is unchanged).
- Tests: Phase 4 checks in `seller-v2.e2e.mjs` (card + tiles, Also coming up switch, All available rows = c1/c2/c4/c5, take off, join
  without reload, pick one card → its show_inventory row, leave, share link, past rows + total, Show Home round trip, log outside,
  phone segments, no sideways scroll).

**Phase 5 (Marketplace page, built 2026-11-29, marketplace switch only):** `ss2RenderMarket()` from `ss2Refresh()` on `#/s/market`.
- Header: **Selling settings ▾** (`ss2Menu(e,'mksettings')`): Offer rules (`openOfferRules()`), How buyers pay you
  (`openPaymentMethods()`), Delivery defaults (`openMarketplacePanel()`, where `mkDefaults:<handle>` lives).
- **Decide what to list** (`_ss2MkGroups()`, same rules as `#mkOverlay` / `publish_listings()`): **Ready to list N** (unsold, not
  listed or held, `mkCantList()` null; asking total) → **Review & list** = `openMarketplacePanel()` (nothing ticked, so it acts on
  every unsold card) / **Pick cards** (`ss2MkPickCards()`: Inventory Available, select mode on; the bulk bar's List online lists the
  ticked cards). **Can't list yet N**: one row per `mkCantList()` reason (sold and on-hold left out) → `ss2InvOpen('available', '', why)`,
  a new Inventory filter `_ss2Inv.mkWhy` (banner "Can't list yet: No photo", cleared by view/filter changes or leaving Inventory), so the
  row count and the filtered list always agree. **Listed now N** (active + reserved): asking total, on hold, ordered (`ordForCard`) →
  Inventory "Listed online".
- **Buyers waiting on you**: tabs All · Orders · Offers · Holds with counts from `ss2MarketCounts()` (Orders = to confirm + to ship,
  Offers = waiting, Holds = ending within 24h, All = the total = the nav badge = Home's rows). The existing panels are shown in place:
  `_ss2MkEmbed()` moves `#ordOverlay` / `#moOverlay` / `#mhOverlay` (created if needed) into `#ss2MkSlot*`, adds `.ss2-embed` +
  `.open` (CSS turns the modal into page content, hides ✕), and calls their own render + load. Every button is the panel's own
  (`ordConfirm`, `moAccept`, `mhRelease`, …), so the RPCs and emails are unchanged. Leaving the page (`_ss2MkUnembed()`, also on
  sign-out) moves them back to `<body>` as dialogs.
- Wraps (v2 + switch on only): `openOrdersPanel` / `openOffersPanel` / `openHoldsPanel` → `ss2MkOpen(tab)` (Home rows, nav sub-items,
  any old caller); `closeOrdersPanel` / `closeOffersPanel` / `closeHoldsPanel` do nothing while embedded (Escape, "Sold to them");
  `ordLoad` / `moLoad` / `mhLoad` re-add `.open` first so the panels' own refresh keeps running. Nav sub-items: Listings →
  `#/s/market`, Offers & holds → Offers tab, Orders → Orders tab.
- **Price vs market** (`#ss2MkComps`, `ss2RenderMkComps()`, added 2026-12-01): stored comps only (`comp_value_cents`, no lookups),
  using `mkCompInfo(card)` (marketplace-dealer.js; same rule as Edit Card and the buyer site: a 'review' match, or a price under 1/5
  or over 5× the comp, counts as "being checked"). Counts listed cards being checked / with no comp yet; deals (≤90% of market,
  what buyers see as a Deal), near, over (≥110%); rows for listed and ready cards with a comp, furthest from market first (8, then
  Show all): asking · market · % · age, tap → Edit Card, **Use $X** sets the asking price (`updateCardInDB()`, with Undo on the row;
  shown when they differ by $1+, never on a held card). Tests in `seller-v2-market.e2e.mjs`.
- Phone: segments **Buyers · N** (`#/s/market/buyers`, the Market tab's route) and **Listings** (`#/s/market`); buyer items are cards
  with a two-button row (Accept full width above Counter / Decline). Desktop shows both, buyers below.
- Tests: `tests/show-mode/seller-v2-market.e2e.mjs` (iPhone 13, Pixel 7, Desktop Chrome): switch off (no nav, route → Home, no rows),
  badge = Home rows = tab counts, Home row → tab with no modal, accept offer / confirm order with shipping / release hold through the
  embedded panels (same RPC state + notify calls), Escape keeps them, groups and counts, reason row → filtered Inventory, Review & list,
  Pick cards, Selling settings, panels back in `<body>` after leaving, flag off still opens the Orders window.

**Phase 6 (Sales & reports, built 2026-11-29):** `ss2RenderSales()` (after every `updateReport()`, wrapped) on `#/s/sales`.
- Header (`#ss2SalesMain` in `#ss2SalesHead`, hidden on Show results): period **Last show · This month · This year · All time**
  (`ss2SetPeriod()`, default All time), the classic `#rptShowFilter` moved in (`_ss2SalesMount()`; the old `#reportShowSelector` row and
  `#rptTxLog` line are hidden), **Export CSV** (`exportReportCSV()`), + Log a manual sale.
- Period: Last show = `_ss2LastShow()` (latest joined show that has started) picked in `#rptShowFilter`; changing the filter by hand
  leaves it (back to All time). This month / This year: `_ss2WithPeriod()` wraps `updateReport()` and `exportReportCSV()` and narrows
  `getSellerInventory()` / `ssReportRows()` to sales with `SoldDate` in the period for that call (unsold cards stay, so sell-through and
  ask remaining still describe what's left). All time / Last show change nothing, so the CSV is byte-identical to the classic one.
- **Totals** (`#ss2SalesTotals`): Gross sales (same scope as the Report: cash sales + Snap & Sell remainders), Net profit (Σ `net_pl` of the
  shows in scope from `dealer_show_list()`), Margin on cost (Σ net ÷ Σ (`trade_cost` + `cash_cost`) from `dealer_show_report()` per show,
  cached 2 min, `_ss2LoadPlReports()`), Cards sold (cash-sold cards, + Snap & Sell sales), Trade value gained (Σ `trade_value_gained`).
  Shows in scope = the picked show, else shows with a start date in the period (not upcoming). P/L covers shows only.
- **Data-quality line**: Σ `needs_review` and Σ `cards_missing_cost` → "… profit is understated. Fix now" (one show → its report; only
  needs details → Show Mode Needs details; else Show results).
- **Profit by show** (`#ss2ProfitByShow`): bars per show in scope, newest first, losses red; a row → `#/s/sales/show/<key>`.
- **Where sales came from** (`#ss2Channels`): stacked bar + legend: At a show (cash sales of cards in a show), Snap & Sell, Not at a
  show (everything else, incl. marketplace and off-show manual sales until `sold_channel` / `source` are mapped, open question 5).
- Below: the classic transaction table (restyled card), then **Highlights** (`<details id="ss2Highlights">`, collapsed: the six stat
  cards, Top 5, payment methods), then the Inventory baseline card. All moved back on sign-out (`_ss2SalesUnmount()`).
- Tests: `tests/show-mode/seller-v2-sales.e2e.mjs` (iPhone 13, Pixel 7, Desktop Chrome): Gross = classic revenue and CSV byte-identical
  (all time and one show, flag off vs on), P/L totals / margin / trade value / quality line, profit-by-show rows → Show Home and back,
  channels, This year (report, log and CSV drop the 2020 sale), Last show, Highlights below the log, sign-out restore. **Not done:** the
  spec's check against Tito's Nov 7 fixture (its CSVs aren't in the repo); the numbers come straight from `dealer_show_report()`, whose
  fixture test (`trades.test.sh`) covers them.

**Phase 7 (phone pass, built 2026-11-29):** mostly CSS under `body.seller-v2` (block "Phase 7: phone pass" in app.html).
- Tap targets ≥44px: top-bar search, Inventory/Market view tabs, Show Home "add a show" form, Table QR tabs / Copy / Save /
  Full Screen, Marketplace `.mk-link` buttons, the Sell / Add template link.
- Sell / Add sheet (`#qaOverlay`, same screens and functions): the first option on each screen is gold. In v2 the Sell screen
  shows Snap & Sell only while a joined show runs today (`after('qaShow')` → `ss2ShowToday()`); the classic view is unchanged.
- More sheet stays as built in Phase 1 (no Marketplace rows: with the switch on that's the Market tab, per the decisions doc).
- Tests: `tests/show-mode/seller-v2-phone.e2e.mjs` (iPhone 13, Pixel 7): every page with the marketplace switch off and on has no
  sideways scroll, nothing behind the tab bar (content inside a closed `<details>` is ignored), every target ≥44px; + opens the
  sheet from every tab; Snap & Sell only on a show day; Show Mode still opens the sheet above it; Market has no back button,
  Sales does.

**Phase 8 (help, tour, tips, built 2026-11-29):** all in `js/seller-shell.js` ("Phase 8" block); app.html's copy and
`FEATURE_GUIDE` / `TIPS` / tour markup are unchanged and still used with the flag off.
- `_ss2Copy(true)` (ss2Init) swaps in v2 text and `_ss2Copy(false)` (ss2Teardown) puts the originals back: Feature guide entries
  by name (`SS2_GUIDE`: desc and/or "Show me"; "Report" becomes "Sales & reports"), tips `report` / `firstSale` / `live`
  (`SS2_TIPS`), tour step 3 (Shows page → Choose the cards you're bringing → Table QR code; phone hint says Shows is in the tab bar)
  and step 5 (+ at the bottom, Sales & reports) (`SS2_TOUR`).
- `_helpPoint()` wrapped (`SS2_HELP_POINT`): Check comps → Inventory with checkboxes on, and the bulk bar's Check comps
  (`#ss2BulkComps`) is outlined once a card is ticked (`_ss2HelpBulkId`); Validate sport / Stock codes → same with More ▾
  (`#ss2BulkMore`); Export inventory → Import / Export (`#ss2IoBtn`); any other id → Inventory, then the classic outline.
  `_helpShowSidebar('sellerShows…')` already goes to the Shows page (Phase 4).
- The report tip fires on the first `#/s/sales` (the route calls `switchSellerTab('report')`).
- Old toolbar / sidebar / tab-bar markup is kept (flag-off UI); remove it once v2 has been on for everyone for 2 weeks.
- Fixed alongside: a show whose `dealer_show_report()` fails (e.g. a private show) was asked for again on every Sales render,
  an endless loop that ran the browser out of memory. Failed loads are now cached as null until the 2-minute refresh.
- Tests: `tests/show-mode/seller-v2-help.e2e.mjs` (iPhone 13, Pixel 7, Desktop Chrome): classic copy and outline with the flag off,
  v2 guide and tour text, every "Show me" target above, the report tip in v2 words, everything back after sign-out.

**Snap & Log labels (2026-12-01, merging main):** main renamed Snap & Sell to Snap & Log (sale, buy or trade). The shell now says
"Snap & Log capture(s) need card details" / "Add the cards" on Home, "+ N Snap & Log sales" under Cards sold, and "Snap & Log"
in Where sales came from (`seller-shell.js?v=20261201b`). The Sell sheet's show-day check still finds the button by
`onclick*="snap"`. Sales totals read main's `ssReportRows()` / `ssRemainder()`, which only count sales (buys and trades add nothing).

**All 8 phases built.** Remaining from the spec's test plan: an accessibility pass with the keyboard, and a check on a real phone
saved to the home screen (the iOS standalone case).

## CardShow Marketplace (Phase 0 done, Phase 1 back end built, session 2026-11-20)

Spec: `docs/marketplace-plan-v3.md` (Strategy and Build Plan v3, 2026-11-19). A buyer marketplace on a
**separate buyer site** sharing this Supabase database; the dealer app stays in `app.html`.
**Built so far: Phase 0's listing data model and status functions (database only).** Phase 0's legal,
Stripe, tax and InfernoRed security items are Stephen's; Phases 1–6 are not started.

### Rules (from the spec, enforced here)
- **One record per card:** listing fields are columns on `inventory`. Never copy inventory to another table.
- **Only the status functions change a listing's status.** Trigger `inv_listing_a_guard` refuses any
  write to `listing_status`, `reserved_until`, `reserved_by`, `reservation_id`, `sold_at`,
  `sold_channel` or `listing_status_before_sale` from the API roles, including from other
  SECURITY DEFINER functions (e.g. a `listing_status` key smuggled into `record_sale`'s `p_new_item`).
  The functions set `cardshow.listing_fn = 'on'` for their own transaction. A direct SQL session as the
  database owner (SQL editor) is also allowed. New cards always start `draft`.
- **New money columns are integer cents.** `inventory.price` (dollars) stays the asking price;
  `price_cents` is generated from it.
- Every new table has RLS; clients can read their own rows and write nothing.
- Every agent feature (Phase 6) must go through these same functions (agent rules 12–17 in the spec).

### Schema (`20261122120000_marketplace_listings.sql`, re-runnable)
- `inventory`: `listing_status` (`draft`/`active`/`reserved`/`sold`/`delisted`, default draft),
  `price_cents` (generated), `comp_value_cents`, `min_offer_cents`, `auto_accept_cents`,
  `accepts_offers`, `wholesale_eligible`, `sale_modes`, `shipping_options`, `location_type`,
  `pickup_show_id` (text → `shows.id`), `shop_id`, `table_label`, `early_access_until`, `lot_id`,
  `availability_confirmed_at`, `reserved_until`, `reserved_by`, `reservation_id`, `sold_at`,
  `sold_channel`, `listing_status_before_sale`.
- `listing_reservations`: one hold over one or more cards of **one dealer** (buyer, reason, expires_at,
  status `active`/`released`/`expired`/`converted`/`broken`, actor type/id). Buyer and dealer can read it.
- `listing_events`: append-only log of every listing status change and who did it. Dealer (and the actor)
  can read their rows.
- `marketplace_settings` (service only): `max_reserved_cards_per_buyer` (10), `max_hold_minutes` (10080).

**Differences from the spec's sketch:** `shows.id` is text, so the pickup show is `pickup_show_id text`
(named so it isn't confused with `show_inventory`, which is still how a card joins a show). Added
`reserved_by` / `reservation_id`, the reservations table and the event log. `lot_id` / `shop_id` have no
foreign key until those tables exist.

### Functions
| Function | Who | What |
|---|---|---|
| `publish_listings(ids[])` | dealer | draft/delisted → active. Skips (with a reason) sold, reserved, `trust_flag` flagged/disputed, Needs details (`identification_status = 'unidentified'`), no price, not yours |
| `delist_listings(ids[])` | dealer | active → delisted; skips reserved and sold |
| `reserve_listings(ids[], buyer, reason, minutes=15, actor)` / `reserve_listing(id, …)` | buyer for themselves; service role for anyone | All cards or none: locks rows in id order, needs every card active, one dealer, not the buyer's own, not early-access (service role excepted), within the per-buyer cap (advisory lock per buyer). Hold length clamped to 1 min – 7 days. Reasons: buy_now, offer_accepted, local_pickup, lot, wholesale, checkout, hold. **Service role only since 20261207120000**; buyers use `place_hold()` (see "Holds") |
| `release_listing(reservation, reason)` | buyer, dealer, service role | Cards back to active (delisted if flagged meanwhile) |
| `mark_sold(ids[], channel, reservation?)` | dealer or service role | With a reservation, only cards it holds (others in the hold go back on sale); without, only unreserved unsold cards. Refuses GTCR-flagged cards. Sets `status = 'Sold'` too. Channels: cardshow, ebay, shopify, in_person, partner, agent |
| `expire_listing_reservations()` | service role | Releases expired holds; run every 5 min by `expire-listing-reservations.js` (needs `MARKETPLACE_ENABLED=true`) |

Errors come back as `{error: 'unavailable'|'not_found'|'own_listing'|'multiple_dealers'|'early_access'|'reservation_limit'|…}`;
authorization failures raise.

### How existing app sales interact (trigger `inv_listing_b_sync`)
- `inventory.status` → `'Sold'` by any existing path (Sell Drawer, Show Mode `record_sale`, trades,
  imports): listing becomes `sold`, `sold_channel = 'in_person'`, and a buyer's hold on it is ended
  (`broken`, logged `reservation_broken`). **The table sale wins.** Phase 2 must notify that buyer.
- Undo (`Sold` → anything else): an in-person sale goes back to its earlier listing status (a broken hold
  is not restored; reserved → active); a marketplace sale (`sold_channel` not in_person) becomes `delisted`.
- `trust_flag` → `'flagged'` on an active listing → `delisted` (logged).
- **A card created already sold** (Log a Manual Sale, Show Mode "Log a sale" via `record_sale`'s
  `p_new_item`) is marked `sold` / `in_person` on insert. This was missed at first: the trigger only ran
  on UPDATE, so such cards stayed `draft` (seen in production 2026-11-20 with a manual sale). Fixed by
  `20261123120000_marketplace_sold_on_insert.sql`, which runs the trigger on INSERT too and backfills
  every Sold card still `draft` (`sold_at` left empty, since the real sale time isn't known).
  Undoing such a sale returns the card to `draft`.
- No app code writes the guarded columns; `cardToDbRow()` doesn't include them. **Never add them to it.**

### Tests
`tests/show-mode/marketplace-listings.test.sh` (as a Postgres superuser): 34 checks (incl. created-sold cards, backfill, undo) plus a race where two
buyers reserve the same card at once and exactly one wins. API calls run as session `authenticator`, like
PostgREST, so the guard's session check is exercised. Also checked: `trade-logging` (15/15),
`show-log-import` (38/38) and `sales.test.sql` (same output) still pass with this migration loaded.

### Dealer listing controls (Phase 1, step 1, session 2026-11-20)
`js/marketplace-dealer.js` (mk*). **On for every seller since 2026-12-09** (`MARKETPLACE_UI_LAUNCHED = true`; rollback: set it
to `false` and bump `marketplace-dealer.js?v=`). Per browser: `?marketplace=0` hides it, `=1` shows it, `=default` follows the
constant (localStorage `marketplaceTest`). Uses the Phase 0 columns and functions, plus
`20261129120000_marketplace_listing_photos.sql` for the photo rule.
- **Panel layout** uses the shared modal structure (`.modal` > `.modal-header` with `.modal-player` title and
  `.modal-close`, `.modal-body`, `.modal-actions`), same padding as the other modals. "Take N off" only shows
  when something is listed.
- **🛒 Marketplace** toolbar button (seller, My Inventory tab; `mkUpdateEntry()`) opens `#mkOverlay`:
  - Counts (Listed / On hold / Not listed), and which cards it acts on: checked rows, else every unsold card
    (same rule as Check Comps).
  - Offer and delivery settings for the cards being listed: accept offers, lowest offer and auto-accept as a % of
    each card's asking price (stored as cents per card), ship and/or pickup at a show. Remembered per seller on
    the device (`mkDefaults:<handle>`).
  - "Can't list yet" grouped by reason (no asking price, no photo, stolen/lost report, needs details, on hold, not
    saved yet), same order as `publish_listings()`; each card opens Edit Card.
  - **List N cards** writes the offer settings first (20 at a time), then calls `publish_listings()` (500 per call)
    and shows what was listed and what the server skipped. **Take N off** calls `delist_listings()`.
- **Edit Card → 🛒 Marketplace** (`#cem_mk_details`, `mkCemFill/Read/Apply`): status and why it can't be listed,
  accept offers, lowest offer $, auto-accept $, ship / pickup, and List / Take off. Saved with the card (own
  write, never in `cardToDbRow()`); invalid settings block Save. Locked while a buyer holds the card.
- Rules: lowest offer and auto-accept above $0 and at most the asking price; auto-accept ≥ lowest offer; at least
  one delivery mode. Listing needs a signal (nothing queued offline).
- **LISTED** / **ON HOLD** chips on table rows (`mkChipHTML()`); `dbRowToCard()` reads `ListingStatus`,
  `AcceptsOffers`, `MinOfferCents`, `AutoAcceptCents`, `SaleModes` (read only).
- Feature guide entry "Marketplace listings" (shown only with the switch on).
- **Tests:** `tests/show-mode/marketplace-dealer.e2e.mjs` (iPhone 13 + Pixel 7; layout padding, photo rule,
  sealed exemption, Add photo → upload → list). The mock gained `publish_listings` / `delist_listings` with the
  SQL's checks, including the photo rule. `marketplace-photos.test.sh` (Postgres, 9 checks).
- **Which cards** (session 2026-12-08, seller feedback: "List 2 cards" didn't say which 2): the panel lists them by name under
  **Ready to list · N** (what List acts on) and **Listed now · N** (what Take off acts on), with the price, each opening Edit Card;
  over 8 shows "Show all N" (`_mkCardLinks()`), above "Can't list yet".
- **Image requirement** (decided 2026-11-20 after a competitor review; refined the same day): see "Card photos" below.
  `mkImageOk()` mirrors the server rule; the blocked reason is "No photo" and Edit Card's Marketplace status
  points to the Photo section.
- **Shipping price and pickup show** (session 2026-11-22): panel and Edit Card. Shipping (shown when "Ship to buyer" is on):
  a flat $ price, 0 = free, blank = ask me → `shipping_options = {flat_cents}` (null when blank). Pickup at (shown when
  "Pickup at a show" is on): "The next show I'm at" (null) or one of the seller's joined shows that hasn't ended
  (`mkPickupShows()`) → `pickup_show_id`. Read back as `card.ShippingCents` / `card.PickupShowId` (`dbRowToCard()`).
  The server refuses a pickup show the dealer isn't in (`pickup_show_not_joined`) and clears it when they leave the show.
- **Not built:** wholesale settings. (The switch was turned on for every seller on 2026-12-09.)

### Card photos (session 2026-11-20)
Edit Card has a **Photo** section at the top (`#cem_photo_box`, `js/card-photo.js`, cp*), shown for every seller
card (not behind the marketplace switch).
- **Take or choose a photo** (`cpTakePhoto()` / `cpPhotoPicked()`): any image from the camera or library, not
  cropped, saved through Show Mode's capture path (`smSaveCapture`, entry point `case_scan`) and linked with an
  `attach_capture` outbox op. **Replace photo** sends `replace: true`, which makes `_smOpAttachCapture()` overwrite
  `primary_capture_id` (otherwise it only fills an empty one). Works offline; the photo uploads later.
- **Use a catalog image** (raw single cards only, `cpFindCatalog()`): POSTs the card's live form fields (incl. title,
  parallel, Features) to `catalog-image-search.js`. Searches, max 5 CardSight calls: name+year+number (then the number
  without dashes if nothing came back), name+year+release+manufacturer+`attributeShortName=AU` (autographs only),
  name+year+release+manufacturer, name+year. Release = the set name minus its year and a leading "Panini"
  (`setRelease()`); `inferManufacturer()` / `extractReleaseName()` are copied from comp-lookup.js.
  **Exact match** (`judge()`), all of: same year (either year of a season card, "2024-25"); **set**: every word of the
  card's set (minus year and "Panini") must be in the catalog card's release + set name, whenever the card has a set —
  a matching number in another set is never a match (Witt #7 in Bowman is not #7 in Topps Chrome); **card number**:
  when both have one it must match (variants: as typed, no dashes, the letters after the last dash, e.g. RAU-CSK → CSK); an autograph only matches an autograph (AU attribute, or "auto"/"signature" in its
  set name) and a non-auto only a non-auto; insert/parallel words from the card ("cubic", "star gazing" — title +
  parallel minus player, set, year, number and generic words) must appear in the catalog card's set name **or name one
  of its parallels**, and a card with none of those words doesn't match an insert set unless the Set field names it
  ("Topps Home Field Advantage"). An exact number match skips the insert-word check.
  **Names:** every result must be the card's player: last name equal, first names where one starts with the other
  ("Steph" / "Stephen"), suffixes ignored ("Jr."), dual cards split on "/". This also drops partial-name noise
  ("Curry" → "Scurryfoot").
  **Fallbacks when nothing matched** (`MAX_CALLS` 7): release + `setName` for an insert named in the set field
  ("Topps" + "Home Field Advantage"), the season's second year, and the last name alone.
  **Parallels:** CardSight only has images of base cards (`/v1/images/cards/{id}`; parallels have no images). A
  parallel is matched against the catalog card's parallel list (list rows may carry `parallels`; otherwise up to 2
  `GET /v1/catalog/cards/{id}` detail calls for the best near-misses), by name ("Cubic") or by print run ("17/49" or
  Print Run Size → the parallel numbered to 49). The result's `parallel` names it; the tile reads "Base image · your
  parallel: Tie-Dye" and the note says the catalog shows the base version. `variation` marks image-variation cards.
  When the only exact match has no image, the note names the card ("The catalog has this card (…) but no image of it").
  Response: `results` (exact, max 8) and `others` (same player and year, not a match, max 6; other years dropped).
  The app shows exact matches in a grid (or "No exact catalog match for this card. Take a photo instead"), and others
  in a closed `<details>` labeled "not an exact match". `debug: true` returns the release, insert words and attempt
  counts. Tiles show through `card-image.js`; a tile whose image 404s is removed. The
  note says these are catalog images, not the seller's card. Picking one (`cpChooseStock()`) writes
  `inventory.stock_image_id` and `catalog_card_id` (needs a signal); **Remove catalog image** clears it. The
  thumbnail shows a CATALOG tag. A seller photo always wins over a catalog image.
- **Never for graded cards** (`cpIsGraded()`: a grader other than Raw, a cert #, or a grader named in the title —
  `cpTitleGrader()`: PSA/BGS/BVG/SGC/CGC/TAG/HGA/GMA/CSG/AGS/ISA in capitals, or a grader + grade in any case like
  "psa 10"; read live from the form): their photo must be the exact slab, because buyers match the cert number. When
  only the title names a grader, the section says "The title says TAG… Set the Grader field if it is". Changing the grader/cert in the form
  updates the section. Not offered for lots or sealed product.
- **Listing rule** (`publish_listings()` via `_listing_image_state()`, and `mkImageOk()` in the app; both use the same
  title regexes): sealed → no image needed; seller photo uploaded → OK (`photo_uploading` until then); graded → only a seller photo; raw / lot →
  seller photo or `stock_image_id`. `stock_image_id` is only ever set by the seller's choice, unlike
  `catalog_card_id` (identification and comp checks fill that in).
- `dbRowToCard()` reads `StockImageId`. `openCEM()` now scrolls the modal back to the top.
- **Assistant photos refused as "No photo" (fixed 2026-12-08):** photos added through the seller MCP (photo link page, `add_cards_from_photos`) were saved with `original_key` only, and the rule required `crop_key`. `20261224120000_listing_photo_original.sql` copies `original_key` into `crop_key` for them and makes `_listing_photo_state()` accept either; `photo-link.js` and `mcp-photo-job-background.js` now set both. Check query returns 0. Tests: `marketplace-photos.test.sh` 16–18.
- **Tests:** `marketplace-dealer.e2e.mjs` (photo add/replace, graded slab, catalog pick/remove, others group, no
  exact match, grader in the title, grader change, listing), `catalog-image-search.test.mjs` (CardSight stubbed;
  insert auto, auto with prefixed number, base vs insert, other years, AU 500, debug), `marketplace-photos.test.sh`
  (15 checks, incl. "Rookie TAG" / "psa 10" titles and an ordinary "Tag").
- **Why (2026-11-20):** on real cards the first version showed any card of the player and year as options (Ohtani
  2018 Leaf NSC got Diamond Kings / Archives / Heritage), ranked the base card above the Cubic Autograph insert, and
  found nothing for 2025 Topps Chrome Black Skattebo RAU-CSK. Second round (live checks on the preview, same day): a
  matching release let other numbers through (Burrow STN-13 got base #61; Stroud #42 got #128/#233/#394 and #42 from
  other releases); "Cubic" on Trish Stratus is a parallel of Revolution WWE Autographs #AG-TSS, not a set; Skattebo's
  RAU-CSK is found but CardSight has no image for it. Third round: Witt #7 matched #7 cards from Bowman / Prizm /
  Diamond Icons (number alone counted); "Steph Curry" found nothing (catalog name "Stephen Curry"; CardSight had no
  2024-25 Obsidian Curry at all on 2026-11-20); Elly De La Cruz HA-20 (Topps Home Field Advantage) isn't in CardSight
  under that number or set (release "Topps" + setName "Home Field Advantage" also returned nothing). When the search
  fails (CardSight 429 / network), the panel says "The catalog is busy…" with Try again, not "No exact match".
- **CardSight image terms:** images may be cached only short-term and must not be stored to build a library.
  `card-image.js` caches 30 days at Netlify's CDN; confirm that's acceptable with CardSight or shorten it.
- **Not built:** catalog images for lots/sealed, a back photo, deleting a photo, photos in Add Card (add one
  after saving), delisting a listed card that later loses its image, and whether CardSight's catalog search
  accepts every param here (`year=`, `releaseName=`) was taken from comp-lookup.js, not re-checked live.

### Phase 1: pricing, search, MCP (session 2026-11-20, plan v4)
Plan v4 ("Strategy and Build Plan v4", 2026-11-20, given in chat; `docs/` still has v3) adds a card pricing
service to Phase 1. **Built: the database side, the pricing job, saved-search emails, the read-only MCP server, and
the comp line in Edit Card.** The buyer site isn't started (framework, Astro or Next.js, still to confirm with
InfernoRed); everything it needs is in database functions so it only has to render.

**Migration `20261130120000_marketplace_pricing_search.sql`** (after the Phase 0 + photo migrations; re-runnable):
- `inventory`: `pricing_card_id` (Card Hedge card id), `pricing_match_status` (matched / no_match / error / manual),
  `grade_key` (generated: 'PSA 10', 'BGS 9.5', 'Raw' — same labels Card Hedge returns), `pricing_identity`
  (generated: player|year|set|number|parallel, so the same card typed the same way shares one match call),
  `comp_refreshed_at`, `pct_of_comp` (generated: price ÷ comp), `listed_at` (set when a card goes active),
  `search_text` / `search_doc` (generated, for search; GIN + trigram indexes).
- Generated columns use `_grade_key()`, `_pricing_identity()` and `_imm_join()` (array_to_string is only STABLE).
  BEFORE triggers see generated columns as null, so triggers call those functions directly.
- `inv_pricing_a_guard`: only the service role / database functions set `pricing_card_id`, `pricing_match_status`,
  `comp_value_cents`, `comp_refreshed_at`, `listed_at` (sellers could set `comp_value_cents` before this).
  `inv_pricing_b_reset`: editing player/year/set/number/parallel/title clears the match and comp; editing the grade
  switches the comp to that grade's stored value (or queues a refresh); sets `listed_at`.
- `pricing_cards` (one row per Card Hedge card: query, priority, schedule, on-demand `requested_at`, claims),
  `card_values` (the plan's table, per card and grade), `pricing_api_usage` (+ `alert_sent_at`), `saved_searches`
  (own rows, max 50 per user), `agent_actions` (Phase 6 adds mandates and the FK), `api_rate_limits`,
  `pricing_identity_claims`. `shows.latitude` / `longitude` (empty until geocoding exists).
- Pricing tables are service-only (admins can read); **buyers never read `card_values` directly**, only through the
  public functions (keeps the licensed data from being bulk-copied).
- Public (anon) functions: `search_listings(p jsonb)` (filters, sorts best / price / deal / newest / distance,
  paging; every query word must match as a word prefix or, 4+ letters, a close trigram match, so typos work),
  `get_listing(id)` (active, reserved and sold open; drafts, delisted, early-access, flagged → not_found),
  `get_dealer_storefront(handle)`, `list_upcoming_shows(p)`, `request_card_value_refresh(listing_id)`.
  All return only active, non-early-access, unflagged listings (`_listing_is_public()`), shaped by `_listing_json()`:
  price, comp {value, low, high, sales_30d, few_sales, refreshed_at}, pct_of_comp, deal (≤ `deal_max_pct`, 0.90),
  grade/cert (graded only), GTCR clear, image (catalog image URL; `has_photo` for seller photos), dealer, next show
  + table number, URL `/c/{id}-{slug}`. Never stock code, cost, seller id or email.
- Service-only functions: `pricing_claim_work()`, `pricing_record_match()`, `pricing_apply_values()` (stores every
  grade returned, copies onto listings; on error keeps the value and backs off), `pricing_bump_usage()`,
  `pricing_mark_alert()`, `pricing_recalc_priorities()`, `rate_limit_hit()`, `saved_searches_due()`,
  `saved_search_checked()`. Admin: `pricing_unmatched()`, `pricing_set_match(identity, card_id)`.
- Settings in `marketplace_settings`: `deal_max_pct`, `few_sales_30d`, `pricing_high_value_cents`, `pricing_high_sales_30d`.

**Pricing job** (`netlify/lib/card-values.js`, `refresh-card-values.js` every 5 min, needs `MARKETPLACE_ENABLED=true`
and `CARDHEDGE_API_KEY`):
- One Card Hedge `card-match` call per card: it returns the card id **and every grade's price**, so it both matches
  and refreshes. No PSA/BGS-specific calls. Only confidence ≥ 0.9 counts as a match (same bar as comp-lookup.js);
  otherwise `no_match` → admin queue, never a guessed value. A refresh that comes back as a different card keeps
  the old value (`card_changed`).
- Order per run: on-demand refreshes, new matches, then scheduled refreshes; paced by `CARDHEDGE_PER_MINUTE`;
  stops at 90% of `CARDHEDGE_DAILY_LIMIT`; 80% sends one Loops email per day (or logs if not configured).
  Every call counted in `pricing_api_usage`.
- Priorities (`recalc-pricing-priorities`, daily): high = at a show starting within 7 days, $250+, or 10+ sales
  in 30 days → daily; normal → 3 days ($50+) or 7 days; dormant (no active listings) → only when viewed.
  Open offers, lots and buy orders join the high rule in Phases 2–3.
- **Deviation from the plan:** the plan's `catalog_card_id` already holds CardSight ids (images), so Card Hedge's id
  is `pricing_card_id`; scheduling lives on `pricing_cards` (one call refreshes all grades), while `card_values`
  still carries priority / next_refresh_at per grade as in the plan.
- **Not verified live:** Card Hedge's response fields beyond `match.card_id / confidence / prices[{grade, price}]`
  (low/high/sales counts are read if present). Card Hedge's API docs weren't reachable; confirm with the commercial
  license. PriceCharting is never used here (internal only).

**MCP server** (`netlify/functions/mcp.js`, `/mcp`, needs `MARKETPLACE_MCP_ENABLED=true`, `SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_KEY`): Streamable HTTP, stateless JSON responses (no SSE, no sessions). Tools `search_cards`,
`get_listing`, `list_upcoming_shows`, `get_show_inventory`, all read-only; data comes from the public functions
with the anon key. Links absolute with `?ref=agent-{client}` (client = MCP clientInfo name / User-Agent). Rate
limited per client IP (hashed); every tool call logged in `agent_actions` (`external_agent`). Location filters take
lat/lng (no geocoding yet) or a state. Test with an MCP client pointed at
`https://deploy-preview-<PR>--card-show.netlify.app/mcp` once the switch is on for previews.

**Saved searches** (`saved-search-alerts.js`, hourly): searches with alerts on, checked ≥ 1 hour ago → listings with
`listed_after` = last check → one Loops email (`LOOPS_SAVED_SEARCH_ID`). Not marked checked if email isn't set up
or fails, so nothing is lost. There's no UI to save a search until the buyer site exists.

**Dealer app:** Edit Card's Marketplace section shows "Online comp: $210 · your price is 14% under (updated 2 days
ago)" with **Use $210** to fill the asking price (`mkCemComp()`, `mkUseComp()`); `dbRowToCard()` reads
`CompValueCents` / `CompRefreshedAt`. Only cards that are listed get matched, so drafts show nothing yet.

**Tests:** `tests/show-mode/marketplace-search.test.sh` (49 checks: generated columns, guard, one match per card,
all-grade store, grade/identity edits, priorities, on-demand, usage + alert, search filters / typo / deals /
distance / paging, listing page, shows, saved searches, rate limit, admin queue, 10k listings ~0.3s),
`marketplace-pricing.test.mjs` (33 checks: pricing job with Card Hedge stubbed, MCP protocol + tools + rate limit +
logging, saved-search emails), `marketplace-dealer.e2e.mjs` (comp line). Existing SQL suites give the same results
with the migration loaded.

**Next (Phase 1, not built):**
- ~~Buyer site~~: built (Astro), see "Buyer site" below.
- ~~Geocode shows~~: done, see "Show geocoding" below.
- ~~Admin screen for unmatched cards~~: done, see "Pricing admin" below.
- Run the migration, add `CARDHEDGE_DAILY_LIMIT` from the license, Loops emails, then switch on.

### Buyer site (session 2026-11-21)
Decisions (Stephen, 2026-11-21): **Astro**; Card Hedge comps **may be shown publicly**; Claude builds it. Taken from the
recommendations without objection: same domain via proxy, public photo copies, contact + show/table until checkout
(Phase 2), plain Supabase accounts for buyers (no profile table: saved-search emails come from `auth.users`), noindex
until launch, no dealer rating yet.
- **Where:** `buyer/` (Astro 7, `@astrojs/netlify`, `output: 'server'`). A separate Netlify site, **name `cardshow-buyer`,
  base directory `buyer`**, env `SUPABASE_URL`, `SUPABASE_ANON_KEY`, optional `MARKETPLACE_SITE_URL`, and
  `BUYER_SITE_INDEXING=true` only at launch. The main site's `_redirects` proxies `/search`, `/account`, `/c/*`, `/d/*`,
  `/_astro/*` to `cardshow-buyer.netlify.app` and 404s `/buyer/*` (the main site publishes the repo root, so the source
  would otherwise be served as files). Change the host there if the site gets another name. This is the first part of
  the repo with a build step and npm dependencies of its own; the main site still has none.
- **Pages:** `/search` (filters in the URL, `src/lib/search.js` maps URL ↔ `search_listings` params; Use my location =
  browser geolocation, rounded; "this weekend" / "next 30 days"), `/c/<id>-<slug>` (wrong slug → 301; active / on hold /
  sold open, anything else 404; schema.org Product + Offer JSON-LD; market value block with % vs market; GTCR block;
  How to buy = show + table + WhatsApp link with a prefilled message + Instagram; asks `request_card_value_refresh`),
  `/d/<handle>` (storefront), `/account` (sign in / create / reset password / saved searches with email on/off), `/` →
  `/search` on the buyer site's own domain.
- **Data:** only the public functions with the public key (`src/lib/api.js`); the browser uses supabase-js only for
  sign-in and `saved_searches` (own rows). The Supabase session is shared with the dealer app (same origin and storage
  key), so a signed-in dealer is signed in here too; a buyer opening `app.html` gets "No seller account found".
- **Save search:** signed out → `/account?next=save` with the search kept in sessionStorage, saved after sign-in.
  Saved params drop dates/sort/paging and keep `when` (opening re-applies "this weekend"; alert emails ignore dates).
- **Caching:** HTML `Netlify-CDN-Cache-Control: s-maxage=60, stale-while-revalidate=300` (404s 30s, errors and
  `/account` not cached). `X-Robots-Tag: noindex` + robots meta on every page until `BUYER_SITE_INDEXING=true`;
  filtered and paged search results stay noindex after launch.
- **Public photos:** seller photos stay in the private `card-captures` bucket. `listing_photos_due()` lists listed,
  unflagged cards whose current photo (`primary_capture_id`, uploaded) isn't public yet, and public copies that must go
  (not active/reserved, flagged, photo removed). `netlify/lib/listing-photos.js` copies the crop (else the original) to
  `listing-photos/<card id>/<capture id>.jpg` and records it with `listing_photo_set()`; a replaced photo's old copy is
  deleted. Runs every 5 min (`sync-listing-photos`, needs `MARKETPLACE_ENABLED=true`) and right after List / Take off in
  the dealer app (`mkSyncPhotos()` → `listing-photos-now`, own cards only). `public_photo_*` columns are guarded
  (`inv_public_photo_guard`); `_listing_json()` only returns `image.photo_path` while it matches the current photo.
  Sold cards lose their photo (the sold listing page shows the catalog image or none).
- **MCP:** results gain `image.photo_url` (public URL) when a listing has a public photo.
- **Before it works in production:** run `20261203120000_marketplace_buyer_site.sql`; create the Netlify site (above);
  add `https://getcardshow.com/account` to Supabase Auth redirect URLs; list cards (the dealer screens are on for every seller since 2026-12-09)
  and turn on `MARKETPLACE_ENABLED` so photos sync and comps fill in.
- **Tests:** `tests/show-mode/buyer-site.test.sh` (14 SQL checks: due lists, guard, set/replace/clear, sold/delisted,
  public JSON with contact only on the listing page, anon refused), `tests/show-mode/listing-photos.test.mjs` (11: copy,
  replace, remove, failure per card, own-cards-only endpoint), `buyer/test/search.test.mjs` (`npm test`, 5),
  `buyer/test/site.e2e.mjs` (44 checks on iPhone 13 and Desktop Chrome: `astro dev` against `buyer/test/mock-supabase.mjs`).
  `marketplace-search.test.sql` still passes 49/49 with this migration loaded.
- **Catalog images are small** (session 2026-11-22): CardSight's `/v1/images/cards/{id}` returns about 160–225px JPEGs and
  has no size option (checked in SDK 4.4.0: only `format` and `default`). So the buyer site never stretches them: tiles
  (`.tile-img.is-catalog`) and the listing page (`.media.is-catalog .frame`) show them at their own size, centered.
  Listings with the dealer's own photo rank first (`20261204120000_marketplace_photo_ranking.sql`: 'best' adds 0.1 to the
  text rank for a current public photo; with no query that means photos first, then newest; the search page's default
  sort is labeled "Recommended"; `sort: 'newest'` is still strict, as alerts and storefronts use). The dealer app says
  catalog images are low resolution: Edit Card's Photo section and catalog picker, and a "Using a catalog image" list in
  the Marketplace panel. Asking CardSight for higher-resolution images is open (Stephen); if they exist it's a change in
  `netlify/functions/card-image.js`.
- **robots.txt + sitemap.xml** (session 2026-11-22): made by the buyer site (`src/lib/seo.js`, `src/pages/robots.txt.js`,
  `src/pages/sitemap.xml.js`) and served for the whole domain through the main site's `_redirects` (`/robots.txt`,
  `/sitemap.xml` → cardshow-buyer). Cloudflare (in front of getcardshow.com) adds its own content-signals comment block.
  - robots.txt always closes `/app`, `/app.html`, `/account`, `/.netlify/`, `/mcp`, `/trade-board`, `/seller-browse`
    (duplicated by `/d/<handle>`). Before launch it also closes `/search`, `/shows`, `/c/`, `/d/`, `/s/` and has no Sitemap line; with
    `BUYER_SITE_INDEXING=true` those open and `Sitemap: https://getcardshow.com/sitemap.xml` is added.
  - sitemap.xml: landing page, `/search`, `/shows`, every public listing (newest 5,050: `search_listings` pages of 50, offset ≤ 5,000;
    past that add a database function returning ids/slugs/dates), each dealer's storefront, upcoming listed show pages
    (`/s/<key>`), `/privacy`. `lastmod` = listing date. CDN-cached 1 hour; 503 + Retry-After if the database is down.
  - Tests: `buyer/test/seo.test.mjs` (5), 2 checks in `site.e2e.mjs`.
  - At launch: set `BUYER_SITE_INDEXING=true` on cardshow-buyer and redeploy; then submit the sitemap in Google Search
    Console / Bing Webmaster Tools.
- **Show pages, near a ZIP, pickup + shipping, thumbnails** (session 2026-11-22):
  - **`/s/<key>`** (`src/pages/s/[key].astro`, proxied by the main site's `_redirects`): key = the show's slug, else its id
    (an id for a show with a slug, or a merged show, → 301). Show name, dates, venue/city, website, link to `show.html`
    (floor map + directory), the dealers there with table numbers and card counts (tap one → `?dealer=` filter), search /
    category / graded / sort within the show, the show's cards (`search_listings({show_id})`), schema.org Event. noindex
    when unlisted, ended, filtered or paged. Data: `get_show_page(p_key)`. Listing pages, tiles' shows, `list_upcoming_shows`
    (so the sitemap and MCP) now link to `/s/<key>`.
  - **Near a ZIP or city** (`src/lib/geo.js`): the search filter "Near" box takes `95814`, `Sacramento, CA`,
    `sacramento ca`, `Sacramento, California`; a city alone works when only one state has it, else "add the state".
    URL `loc=` (wins over lat/lng from Use my location); resolved server-side from `netlify/lib/us-zips.json` /
    `us-places.json` (lazy-loaded chunks); unknown place → notice and search everywhere. Saved searches keep the label
    (`near.label`), so opening one re-resolves it; alert emails use the stored lat/lng. MCP: `near: {zip}` too.
  - **Pickup + shipping on listings:** `_listing_json` adds `shipping_cents`; `show.pickup` = the dealer's chosen pickup
    show. Listing page: "Ships for $5.00" / "Free shipping" / "ask the dealer", "Pick up at <show>".
  - **Thumbnails:** grid tiles load dealer photos through Netlify Image CDN (`/.netlify/images?url=…&w=480&q=72`,
    `thumbUrl()` in `format.js`). Both netlify.toml files allow the `listing-photos` bucket under `[images] remote_images`
    (getcardshow.com answers those requests itself). On only for builds made on Netlify (`__CS_IMAGE_CDN__`, astro.config.mjs);
    `BUYER_IMAGE_CDN=false` turns it off. Listing pages still load the full photo. Catalog images are never resized.
  - **Tests:** `tests/show-mode/show-pages.test.sh` (15 checks), `buyer/test/geo.test.mjs` + `format.test.mjs`, 16 new checks in
    `site.e2e.mjs`, ZIP checks in `show-geocoding.test.mjs`, shipping/pickup in `marketplace-dealer.e2e.mjs`.
- **Storefront filters + upcoming shows** (session 2026-11-23):
  - `/d/<handle>` has search, category, graded/raw, min/max $, deals only and sort (same URL names as `/search`, the
    dealer fixed); filtered pages are noindex.
  - **`/shows`** (`src/pages/shows.astro`, proxied by `_redirects`; "Shows" link in the header): the next 50 listed
    shows from `list_upcoming_shows`, filters Near (ZIP / city, via `geo.js`) + distance, state, this weekend / next 30
    days; each card shows dates, venue, miles, listed card count and links to `/s/<key>`. In the sitemap; closed to
    crawlers before launch like the other marketplace pages.
  - Tests: 12 new checks in `site.e2e.mjs`.
- **Not built:** offers and checkout (Phase 2+); dealer ratings. Holds: see below.

### Holds (Phase 2, step 1, session 2026-11-23)
Defaults (Stephen, 2026-11-23: "use your defaults"): a hold lasts **24 hours**, the dealer can end it early, and the
dealer is told **by email and in the app**. No money on CardShow: the buyer pays the dealer when they meet.
- **Migration `20261207120000_marketplace_holds.sql`** (re-runnable): `listing_reservations` gains `buyer_name`,
  `buyer_contact`, `buyer_note`, `placed_notice_at`, `ended_notice_at` and the reason `hold`. Settings `hold_minutes`
  (1440), `max_holds_per_day` (20); the 10-cards-at-once cap still applies.
  - `place_hold(listing, name, contact, note)` (signed-in): name + contact (phone, email or Instagram) required; refuses
    own card, early access, flagged/unlisted/held cards (`unavailable`), the caps; `already_yours` when it's theirs. A hold
    past its end that the sweep hasn't reached yet is ended first, so the card can be held again.
  - **`reserve_listings()` / `reserve_listing()` are no longer callable by signed-in users** (they took any reason and up
    to 7 days); the service role keeps them for checkout and agents.
  - `cancel_hold(id)` buyer → `buyer_cancelled`; `release_hold(id)` dealer → `dealer_released`; `complete_hold(id)` dealer:
    hold `converted` / `sold_to_holder` and the card back to active, so the Sell Drawer's normal sale records it.
    A table sale without that (any other path) still ends the hold as `broken` / `sold_elsewhere` (sync trigger).
  - `my_holds()` (buyer, 30 days, cards as on the listing page incl. dealer WhatsApp/IG) and `dealer_holds()` (open +
    ended in 3 days, with buyer contact). A hold past its end reads as `expired` before the sweep.
  - Emails: `hold_notices_due(limit, reservation)` / `hold_notice_sent(id, kind)` (service role), `hold_party()`.
- **Emails** (`netlify/lib/hold-notices.js`, Loops "Hold - Dealer" / "Hold - Buyer"): dealer: new hold (buyer, contact,
  note, end time in Pacific, link to the app), buyer cancelled (only if the dealer was told about the hold). Buyer: dealer
  released it, it expired, it sold at the table ("If you bought it, you're all set. If not, it's no longer available",
  since an offline Show Mode sale to the holder also ends that way). Nobody for "sold to them". Sent at once by
  `hold-notify-now` (buyer site after Hold/Cancel, dealer app after Release/Sold to them) and by the 5-minute
  `expire-listing-reservations` run, which now runs without `MARKETPLACE_ENABLED` and expires holds first. Loops errors
  are retried next run; without the Loops ids nothing is marked sent.
- **Buyer site:** listing page "How to buy" → **Hold this card** (signed out → `/account?next=<listing>?hold=1`, back with
  the form open), form name / how to reach you (prefilled from last time or the account email) / note → "On hold for you
  until …" with Cancel. A card held by someone else says so (no button). `/account` → **Your holds** (open first, dealer
  WhatsApp/Instagram, show + table, Cancel; ended ones with why).
- **Dealer app** (`js/marketplace-holds.js`, behind the marketplace switch): strip above the inventory ("2 cards on hold
  for 2 buyers · next one ends …", View holds), toast for new holds (after the login toasts), **Holds** panel per buyer:
  contact as links (text/call a phone, mailto, @handle → Instagram), note, cards with code/price, **Sold to them** (opens
  the Sell Drawer with "Sold to <name>" ticked → `complete_hold` before the sale is saved, 6 s timeout) and **Release**;
  ended holds from the last 3 days. Any Sell Drawer sale of a held card shows the holder, unticked, with "their hold ends
  and they get an email". Edit Card names the holder. Polls `dealer_holds()` every 2 min while visible.
- **Tests:** `marketplace-holds.test.sh` (27 SQL checks), `hold-notices.test.mjs` (11), `marketplace-holds.e2e.mjs`
  (19 checks, iPhone 13 + Pixel 7), 10 hold checks in `buyer/test/site.e2e.mjs`.
- **Not built:** extending a hold; Show Mode "sold to the holder" (Show Mode sales of a held card end it as sold at the
  table); holds on several cards at once (lots); a hold count for organizers; SMS.

### Offers (Phase 2, step 2, session 2026-11-23)
"Make an Offer, with accepted offers becoming holds" (Stephen, 2026-11-23). No money on CardShow: an accepted offer is a
24-hour hold at the agreed price and the buyer pays the dealer when they meet.
- **Migration `20261208120000_marketplace_offers.sql`** (after the holds one; re-runnable):
  - `offers` (one row per negotiation): `amount_cents` = the amount on the table now, `offer_cents` = the buyer's first,
    `asking_cents` = the price then, `last_by`, `moves` (1–3), `history` [{by, cents, at}], status `pending` (dealer's turn),
    `countered` (buyer's turn), `accepted` / `declined` / `withdrawn` / `expired` / `closed`, `decided_by` (buyer / dealer /
    auto / system), `end_reason`, `reservation_id`. One open offer per buyer per card. RLS: buyer and dealer read their own
    rows; all writes go through the functions. `offer_events` (email queue) is service-only.
  - `listing_reservations.agreed_cents` / `offer_id`. Settings `offer_minutes` (1440), `max_offers_per_day` (30).
  - `make_offer(listing, amount_cents, name, contact, note)`: card active, unflagged, not early access, not the buyer's
    own, `accepts_offers` not false, priced; amount ≥ $1 and ≤ the price. The card's settings answer at once:
    ≥ `auto_accept_cents` (or the full price) → accepted; < `min_offer_cents` → declined (`decided_by 'auto'`,
    `below_minimum`, no email).
  - `respond_offer(offer, accept|decline|counter, cents)` (dealer, on `pending`) and `buyer_respond_offer(...)` (buyer, on
    `countered`). Dealer counter: more than the offer, less than the current price. Buyer counter: more than their last
    offer, less than the dealer's counter. Three moves max, then accept or decline. Each move resets the 24 hours.
    `withdraw_offer(offer)` (buyer). Errors: `not_your_turn`, `expired`, `bad_counter` (with min/max), `no_more_counters`,
    `unavailable`.
  - **Accept** (`_offer_accept`): locks the card; if it's no longer active the offer closes (`unavailable`). Else a hold
    (`listing_reservations`, reason `offer_accepted`, `hold_minutes` long) with the buyer's name/contact/note,
    `agreed_cents`, and `placed_notice_at` already set (the hold emails never announce it; the offer email does). Other open
    offers on the card close (`other_offer_accepted`, those buyers emailed).
  - From there it is an ordinary hold: `cancel_hold` / `release_hold` / `complete_hold`, `my_holds` / `dealer_holds`, the
    hold emails and `hold_party` accept reason `offer_accepted` (bodies copied from the holds migration) and return
    `agreed_cents` / `from_offer`. A table sale to anyone else breaks it like any hold.
  - `my_offers()` (buyer, 30 days, card as on the listing page), `dealer_offers()` (open + ended in 3 days, buyer contact,
    card with code / asking / comp). An open offer past its time reads `expired` before the sweep.
  - `expire_offers()` (service role): unanswered offers → `expired` (the side that made the last move is emailed); open
    offers on cards now sold / held / delisted → `closed` (buyer emailed unless the card is held for them). Run every
    5 minutes by `expire-listing-reservations.js` after the hold sweep.
  - Emails: `offer_notices_due(limit, offer)` / `offer_notice_sent(event)` / `offer_party()` (service role).
- **Emails** (`netlify/lib/offer-notices.js`): reuse "Hold - Dealer" / "Hold - Buyer" (all text in the variables; no new
  Loops templates or env vars). Dealer: new offer, buyer countered, accepted / auto-accepted (with hold end and contact),
  buyer declined your counter, your counter ran out. Buyer: dealer countered, accepted (on hold at $X until …), declined,
  ran out, card no longer available. Sent at once by `offer-notify-now` (after each move) and by the 5-minute job.
- **Buyer site** (listing page, under Hold this card): **Make an offer** on active cards whose `accepts_offers` isn't false
  (signed out → `/account?next=<listing>?offer=1`): amount + name / contact / note. States: waiting for the dealer
  (Withdraw); dealer countered (Accept $X / Counter / Decline; no Counter on the last move); declined; ran out. Accepting
  (or an auto-accept) shows "On hold for you · at your agreed price of $X". `/account` → **Your offers** (status, answer
  link, Withdraw); Your holds shows the agreed price.
- **Dealer app** (`js/marketplace-offers.js`, behind the marketplace switch): strip "N offers to answer · N waiting on the
  buyer", toast per new offer / buyer counter, **Offers** panel: offer, % of asking, the moves so far, card code / asking /
  comp, contact links, note, **Accept $X** / **Counter** (inline, checked on the page) / **Decline**; waiting on the buyer;
  ended in 3 days. The Holds panel says "From an offer: agreed $X", and "Sold to them" fills that price into the Sell
  Drawer. Polls every 2 min.
- **Tests:** `marketplace-offers.test.sh` (43 SQL checks; the holds suite still passes 27/27 with this migration loaded),
  `offer-notices.test.mjs` (12), `marketplace-offers.e2e.mjs` (18, iPhone 13 + Pixel 7), 18 offer checks in
  `buyer/test/site.e2e.mjs` (iPhone 13 + Desktop Chrome).
- **Not built:** shorter answer times while the dealer is at a show, offers from Show Mode, counter-price suggestions.
  Several cards at once: see "Bundle offers".

### Bundle offers (Phase 2, step 3, session 2026-11-23)
"Offers on lots and several cards at once" (Stephen, 2026-11-23). A lot listed as one card (`item_type 'lot'`) already takes
offers like any card; this adds one offer covering **2–20 cards from one dealer** for one price.
- **Migration `20261209120000_marketplace_bundle_offers.sql`** (after the offers one; re-runnable):
  - `offers.listing_ids uuid[]` (every card, in the buyer's order; `listing_id` stays the first, checked). Existing rows get
    `{listing_id}`. The one-card unique index is replaced by a GIN index; `make_bundle_offer` refuses a second open offer by
    the same buyer that **shares any card** (`already_open`). Setting `max_cards_per_offer` (20).
  - `make_bundle_offer(ids[], amount_cents, name, contact, note)`: distinct ids, all found, **one dealer** (`multiple_dealers`),
    not own, all active and unflagged (`unavailable` + the ids), all taking offers and priced (`no_offers` + the ids), none
    early access, amount ≤ the total asking. `asking_cents` = the total. The cards' settings added up: auto-accept when the
    amount reaches the total, or the sum of auto-accept prices when **every** card has one; auto-decline under the sum of the
    lowest-offer prices. `make_offer(id, …)` now just calls it with one id.
  - Counters, turns, the 3-move limit and 24 hours are unchanged; the dealer's counter must be under the cards' current total.
  - Accept (`_offer_accept`): every card must still be active, else the offer closes. **One hold** (`listing_reservations`)
    over all the cards at the agreed total; other open offers sharing any card close (`_offer_close_cards`).
  - `expire_offers()`: closes an open offer when **any** of its cards is sold / held by someone else / taken down (buyer
    emailed unless every such card is held for them).
  - `_offer_json` adds `listing_ids`, `card_count`; `my_offers()` / `dealer_offers()` add `cards` (all, in order; `card` is the
    first); `offer_notices_due()` adds `cards` and `card_count`.
- **Emails:** "Alex offered $200 for Charizard … and 2 more cards", card list with each price plus "3 cards, asking $X together".
- **Buyer site:**
  - Listing page: **Add to a bundle offer** next to Make an offer (active cards taking offers). The bundle lives on the device
    (`cardshowBundle` in localStorage, `getBundle` / `addToBundle` / `dropFromBundle` / `emptyBundle` in `src/lib/browser.js`),
    one dealer at a time (a card from another dealer asks to start a new bundle), max 20. `BundleBar.astro` ("Bundle: 3 cards
    from Dealer · asking $X · Make a bundle offer") on that dealer's listing pages and storefront.
  - **`/bundle`** (`src/pages/bundle.astro`, proxied by `_redirects`, closed in robots.txt, not cached): re-reads every card
    (`get_listing`), marks ones no longer for sale or not taking offers, Take out, total, amount + name / contact / note,
    sign-in redirect back to `/bundle`, `make_bundle_offer`. Sending needs 2+ cards that can all be offered on. Sent / accepted
    clears the bundle; an automatic decline keeps it to try a higher amount.
  - A card's page shows the bundle offer it's in ("Your offer on a bundle: $800 for 2 cards", same answer buttons).
    `/account` → Your offers: "Charizard + 2 more · Bundle of 3 cards".
- **Dealer app:** Offers panel lists every card ("Bundle · 3 cards", each price, "Asking together", % of the total); counter
  checked against the total. A hold from a bundle shows all its cards; **Sold to them** opens a bundle sale dialog
  (`_mhOpenBundleSale()` in `js/marketplace-holds.js`): the agreed total split by asking price (`mhSplitCents()`, whole cents,
  leftover to the priciest card), each line editable, payment (Cash / Venmo / Zelle / PayPal / Square / Other). **Record sale**
  ends the hold as bought (`complete_hold`) first, then records each card like a Sell Drawer sale (`_mhRecordSale()`:
  inventory, show ledger via `recordShowTransaction`, private cost copy).
- **Tests:** `marketplace-bundle-offers.test.sh` (25 SQL checks; `marketplace-offers.test.sh` now also loads this migration,
  43/43), `offer-notices.test.mjs` (+2), `marketplace-offers.e2e.mjs` (+6: bundle display, counter limit, accept → one hold,
  split + bundle sale), 13 bundle checks in `buyer/test/site.e2e.mjs` (iPhone 13 + Desktop Chrome).
- **+ Bundle on tiles** (session 2026-11-23): every grid tile (search, storefronts, show pages; `ListingTile.astro`) of an
  active card that takes offers has a **+ Bundle** pill over its image (a button beside the link, so tapping it never opens
  the card; `✓ In bundle` when added, tap again to take it out). One delegated click listener per page. Messages
  ("Added. 2 cards in your bundle.") show in `BundleBar.astro`'s status line (event `cardshow-bundle-msg`). The bar now
  also shows on search and show pages (any dealer's bundle; on a dealer's storefront or card page only theirs) and has
  **Clear**.
- **One dealer only, everywhere** (Stephen, 2026-11-23: "Do not allow bundles or lots to be bought from multiple sellers
  yet"): `addToBundle()` refuses a card from another dealer; the tile and card page then ask to start a new bundle with
  that dealer (never mixing; No keeps the current bundle). `/bundle` marks a card whose dealer isn't the bundle's ("From
  Dealer A, not Dealer B: a bundle is one dealer's cards") and won't send. The server refuses mixed dealers too
  (`make_bundle_offer` → `multiple_dealers`), and holds/offers are always one dealer's (`listing_reservations.dealer_id`).
  A lot listed as one card is one seller's by definition.
- Tests: 12 tile checks in `buyer/test/site.e2e.mjs` (iPhone 13 + Desktop Chrome).
- **Not built:** a bundle across dealers (deliberately); Show Mode "sold to the holder" for bundles.

### Dealer offer rules (Phase 2, step 4, session 2026-11-24)
From the plan's "Dealer offer rules (the base of the dealer agent)". A dealer sets rules once for all their listings; the server
applies them inside the offer functions; every automatic answer is logged and shown to the dealer.
- **Migration `20261211120000_marketplace_offer_rules.sql`** (after bundle offers; re-runnable):
  - `dealer_offer_rules` (one row per dealer, read-own RLS, no client writes): `decline_below_pct` + `decline_basis` (`asking` /
    `comp`), `counter_pct`, `accept_at_pct` (each 1–99, null = off), `no_auto_at_show`. Saved only by `set_offer_rules(decline, basis,
    counter, accept, at_show)`: sellers only; counter below accept; with an asking-price decline, decline ≤ counter < accept
    (`bad_pct` / `bad_order` / `bad_basis` / `not_a_seller`).
  - `inventory.use_offer_rules` (default true; the seller writes it from Edit Card). `offers.auto_log` (jsonb list of automatic
    decisions; in `dealer_offers()` only, never `my_offers()`).
  - Per card (`_offer_terms(ids)`, added up for bundles): lowest offer = the card's `min_offer_cents`, else the decline rule (on the
    asking price, or on the comp when `_comp_visible()`; no comp → no decline line for that card); auto-accept = the card's
    `auto_accept_cents`, else the accept rule; counter = asking × counter %, rounded to whole dollars, only when every card uses the
    rules, and never above the auto-accept line (capped to it). An opted-out card still uses its own lowest offer / auto-accept.
  - `_offer_auto(offer, stage)` runs from `make_bundle_offer` (stage `new`: accept at full price or the auto-accept line → hold;
    under the lowest-offer line → declined (`below_minimum`, no email to the dealer); else counter → status `countered`, `last_by
    'dealer'`, history entry `auto: true`, buyer emailed (event `countered`), returns `{status:'countered', amount_cents}`) and from
    `_offer_answer` after a buyer's counter (accept only). Dealers without rules get exactly the old behavior (offers / bundle
    suites unchanged with the migration loaded).
  - **At a show** (`no_auto_at_show` and the dealer joined a show running today in its time zone, else Pacific): nothing is accepted
    (full price included) or countered automatically; logged `left_for_you` with what would have happened. Declines still happen.
  - Log entries: `{action: accept|decline|counter|left_for_you, rule: full_price|rule_accept|card_auto|rule_decline|card_min|
    rule_counter|at_show, cents, pct_of_asking, threshold_cents, rule_pct, basis, counter_cents, would, at}`.
- **Dealer app** (`js/offer-rules.js`, or*; behind the marketplace switch; `orLoad()` from `moStart()`):
  - **Offer rules** dialog (`openOfferRules()`): three % boxes (empty = off), asking/comp for the decline, the at-show box, a live
    example on a $100 card, same checks as the server. Opened from the Marketplace panel (which now shows the rules summary instead
    of per-card % fields: listing from the panel no longer writes `min_offer_cents` / `auto_accept_cents`), the Offers panel, Edit
    Card and the Feature guide ("Offer rules").
  - Edit Card → Marketplace: **Use my offer rules on this card** + a line saying what happens on this card ("Under $96 declined ·
    $96 to $107.99 countered at $108 · … · $110 and up accepted"), updated as the price / card prices change. The card's own fields
    are labeled "This card's lowest offer / auto-accept". `use_offer_rules` is only sent when changed.
  - Offers panel: 🤖 lines from `auto_log` ("Countered automatically at $90: your rule counters at 90% of asking", "Declined
    automatically: under 80% of the online comp ($96)", "Left for you because you're at a show…").
- **Buyer site:** an offer answered with `countered` shows the dealer's counter at once with Accept / Counter / Decline (`/c/…`);
  the bundle page says the dealer countered. The buyer isn't told it was automatic.
- **Tests:** `marketplace-offer-rules.test.sh` (35 SQL checks; the offers and bundle SQL suites now load this migration too, 43 / 25),
  `marketplace-dealer.e2e.mjs` (rules dialog, Edit Card line + opt-out, panel summary), `marketplace-offers.e2e.mjs` (automatic
  lines), `buyer/test/site.e2e.mjs` (automatic counter), all on iPhone 13 + Pixel 7 / Desktop Chrome.
- **Not built:** the plan's wholesale minimum (Phase 3, no wholesale yet); rules on lots beyond bundles; a per-card counter price;
  showing the dealer a count of automatic answers in the strip.

### Buy Now and orders (Phase 2, step 5, session 2026-11-24)
"Build Buy Now and orders based on dealer payment links, no fees for now and prices recorded for later billing" (Stephen,
2026-11-24). CardShow takes no money: the dealer confirms they have the card, the buyer pays them directly (their own Venmo /
PayPal / Cash App / Zelle / payment link, or at the table), the dealer marks it paid. **No fees during the pilot**: every order
records `buyer_fee_cents = 0`, `seller_fee_cents = 0`, `fee_status 'not_billed'` and its prices, so fees can be billed later.
- **Migration `20261212120000_marketplace_orders.sql`** (after offer rules; re-runnable):
  - `dealer_payment_methods` (one row per dealer, read-own RLS): `methods` [{kind venmo|paypal|cashapp|zelle|link|other, value}],
    `note`. Saved only by `set_payment_methods(methods, note)` (handles cleaned of @/$, Zelle 5–80 chars, links must be https,
    max 6; sellers only).
  - `orders` (buyer and dealer read their own rows; writes only through the functions): `listing_ids` (1–20, one dealer),
    `fulfillment` ship / local_pickup, `ship_to` (US address, 2-letter state, ZIP; `_order_ship_to()`), `pickup_show_id`,
    `subtotal_cents`, `shipping_cents` (null = the dealer sets it at confirm), the fee columns, `status` awaiting_confirmation →
    awaiting_payment → paid → shipped → completed (or cancelled / expired, `end_reason`), buyer name / contact / note,
    `confirm_by`, `pay_by`, carrier / tracking, a 6-digit `pickup_code`, `reservation_id` (a `buy_now` reservation),
    `offer_id` / `from_reservation_id`. `order_events` = the email queue (service only).
  - `place_order(listing, fulfillment, name, contact, note, ship_to)`: checks `sale_modes` (null = ship), price, early access,
    own card, caps (`max_orders_per_day` 20 and the 10-cards-reserved cap); shipping = the cards' flat prices when every card has
    one. The buyer's own hold or accepted-offer hold on the card becomes the order at the agreed price (`order_from_hold`, hold
    ended as `ordered`); a second Buy now on a card they ordered → `already_ordered`.
  - Dealer: `confirm_order(order, shipping?)` (needed for ship orders without a flat price), `dealer_cancel_order(order,
    not_available|not_paid|dealer_cancelled)` (not_available also takes the card down), `mark_order_paid(order, method, picked_up)`
    (calls `mark_sold(..., 'cardshow', reservation)`, sold price split by asking price, payment method; pickup + picked up →
    completed), `ship_order(order, carrier, tracking)`. Buyer: `cancel_order` (before paid), `order_received`.
  - Deadlines: confirm within 2 hours (15 min when the dealer is at a show today, `_dealer_at_show`); pay within 24 hours for
    shipping, by the end of the pickup show (else 3 days) for pickup. `expire_orders()` (5-minute job, before the hold sweep)
    expires them, cancels orders whose card sold at the table (`sold_elsewhere`), and completes orders shipped 14+ days ago.
  - `my_orders()` (buyer, 90 days; the dealer's payment methods only once confirmed; pickup code) and `dealer_orders()`
    (open + 7 days ended, buyer contact). Settings `order_confirm_minutes`, `order_confirm_show_minutes`, `order_pay_minutes`,
    `order_pickup_pay_days`, `order_auto_complete_days`, `max_orders_per_day`.
- **Emails** (`netlify/lib/order-notices.js`, reusing "Hold - Dealer" / "Hold - Buyer"): dealer: new order (with address), buyer
  cancelled, not confirmed / not paid in time. Buyer: confirmed with the payment links prefilled with the total and the dealer's
  note, paid, shipped (tracking), cancelled (why), ran out. Sent by `order-notify-now` after each step and by the 5-minute job.
- **Buyer site** (`/c/<slug>`): **Buy now · $X** above Hold (signed out → `/account?next=<listing>?buy=1`): ship or pickup (as the
  dealer allows), name / contact, US address (remembered on the device, `cardshowShipTo`), note, live total. After ordering the
  How to buy box shows the order: waiting for the dealer, then pay buttons (Venmo / PayPal / Cash App with the amount; Zelle and
  other as text) and the note, pickup show + table + code, tracking with **Got it**, Cancel before payment. A hold shows **Buy it
  now** (at the agreed price). `/account` → **Your orders** (`#orders`, linked from the emails) with pay links, Cancel, Got it.
- **Dealer app** (`js/marketplace-orders.js`, behind the marketplace switch): strip "N orders to confirm · X min left · N waiting
  for payment · N to ship" (only while an order is open), a **🛍 Orders** toolbar button next to 🛒 Marketplace (always shown on
  My Inventory with the switch on; count = orders to confirm + to ship), toast per new order, **Orders** panel: To confirm (shipping $ when needed, Confirm / Not available),
  Waiting for payment (method, Mark paid / Paid & picked up, They didn't pay), To ship (carrier + tracking), Paid, Ended. **How
  buyers pay you** editor. ORDERED chip on the table row; Edit Card names the buyer. Mark paid re-reads the cards so the sale shows
  in the stats and Report.
- **Tests:** `marketplace-orders.test.sh` (53 SQL checks), `order-notices.test.mjs` (15), `marketplace-orders.e2e.mjs` (iPhone 13 +
  Pixel 7), 18 order checks in `buyer/test/site.e2e.mjs` (iPhone 13 + Desktop Chrome).
- **Not built:** fees / Stripe (recorded only); "Buy all" on `/bundle` (a bundle becomes an order through an accepted bundle offer's
  hold); buyer ratings and disputes; order sales on the organizer ledger (marketplace sales aren't show-floor sales); shipping labels.

### Pricing admin (session 2026-11-21)
Admin tab **"💲 Pricing"** (`#adminTabPricing`, `#pricingAdminPanel`, `js/pricing-admin.js`, pa*), platform owner only
(shown by `checkPlatformAdmin()`, hidden on sign-out). Badge = listings that couldn't be matched.
- **Summary:** listed cards, with a comp, waiting for a match, couldn't match, hidden, Card Hedge calls today vs
  `CARDHEDGE_DAILY_LIMIT`, last refresh, cards failing to refresh. Notes when `CARDHEDGE_API_KEY` is missing or
  `MARKETPLACE_ENABLED` is off (manual matches still work then).
- **Queue** (one row per card = pricing identity, most listings first; filters Couldn't match / Matched by hand /
  Hidden; search): **Find match** opens an editable Card Hedge search pre-filled without the grade; the result shows
  title, confidence (flagged below 90%), grade values with the listed grades first and how many listed grades have a
  value. **Use this match** links every listing of that card and stores the lookup's values at once (no second call).
  **Try again** sends it back to the automatic queue; **Hide** = no comp for this card ('ignored', never auto-matched;
  Bring back undoes it). Matched-by-hand rows have Change match / Undo.
- A card only reaches the queue after `no_match`, or 3 Card Hedge errors (one error is retried automatically).
- **▶ Run now** (session 2026-11-22, `paRunNow()` → `pricing-admin` action `run`): one pass of the automatic job
  (`runRefresh()`, ~7s budget), toast with matched / couldn't match / refreshed / why it stopped. Needed because Netlify
  answers a direct POST to a scheduled function (`refresh-card-values`) on production with an empty 403, so that
  function's own "admin POST" only works on deploy previews.
- **Server:** `pricing-admin.js` checks `platform_admins`, then calls the database functions with the service key.
  `lookup` is one `card-match` call, counted in `pricing_api_usage`. `match` validates the values (known grade
  labels, positive whole cents) before `pricing_apply_values`.
- **Migration `20261202120000_pricing_admin.sql`:** **access fix**: 20261130120000 used `is_cardshow_admin()`, which
  is anyone in `admins` (every show organizer), for reading `card_values` / `pricing_cards` / `pricing_api_usage` /
  `agent_actions` and for the queue functions; now `_pricing_is_platform_admin()` (platform owner) or the service
  role. Adds `pricing_match_status 'ignored'`, `pricing_admin_summary()`, `pricing_unmatched(status, limit)` (replaces
  the `(int)` version), `pricing_admin_resolve(identity, match|retry|ignore, card_id, query, title)`;
  `pricing_set_match()` now goes through it. A manual match is never overwritten by the automatic job.
- **Tests:** `pricing-admin.test.sh` (14 checks: organizer locked out, platform owner reads, queue + summary, ignore
  hidden from the job, manual match fills comps by grade and stores the query, job doesn't overwrite it, change match,
  retry, anon), `pricing-admin.e2e.mjs` (17 checks on iPhone 13 + Pixel 7, function faked in-page).
- **Wrong comps kept off the buyer site** (session 2026-11-22, `20261205120000_pricing_review.sql`). Found on production:
  a raw C.J. Stroud numbered /49 (Parallel field "17/49") got the base card's value, $0.69, shown as "5,697% over market".
  1. **Parallel check** (`parallelCheck()` in `netlify/lib/card-values.js`): a card with a print run ("17/49", "/49" in the
     parallel or title) or a named parallel ("Fuchsia Refractor"; generic words like base/rookie/auto ignored) only counts
     as matched when Card Hedge's matched title names the print run ("/49") or every distinctive parallel word. Otherwise
     `pricing_record_match(..., 'review', ..., p_reason => 'parallel_unconfirmed')`: card linked, values stored, not shown.
     The query sends a serial as its print run ("17/49" → "/49").
  2. **Far-off values hidden**: `_comp_visible(status, pct_of_comp)` = 'manual', or 'matched' with price between 1/5 and 5×
     the comp. Used by `_listing_json()` (comp, pct_of_comp, deal), `search_listings()` (deals filter and sort, comp
     filters), the summary's "priced" count, and the dealer's Edit Card comp line (`mkCemComp()`, "being checked by
     CardShow", no Use button; `dbRowToCard()` reads `PricingMatchStatus`).
  3. **Pricing tab**: filters **Needs a check** (default; 'review' rows + automatic matches outside the band, with the
     matched card's title, its value and the asking price, and the reason), Couldn't match, **Matched automatically**,
     Matched by hand, Hidden. Needs a check: **Looks right** (`confirm` → status 'manual', value shown even if far off),
     **Wrong card** (Find match), Hide. Matched automatically: Wrong card, Try again, Hide. `retry` now works on automatic
     matches too. "Need a check" stat in the summary; Run now reports how many need a check.
  - Tests: `pricing-admin.test.sh` 23 checks (15–23 new), `marketplace-pricing.test.mjs` 34 (6 new), `pricing-admin.e2e.mjs`.
- **Other wordings when Card Hedge finds nothing** (session 2026-11-23, `matchQueries()` in `card-values.js`, no migration):
  up to 4 calls per card (`MAX_MATCH_TRIES`), stopping at the first confident (≥ 0.9) match: the full query, the card
  number without dashes/spaces ("BCP-23" → "BCP23"), the seller's title (+ parallel), and last, for a card with a
  parallel or print run, the query without the parallel. A match on that last one is the **base card's** value, so it is
  recorded as 'review' with reason `base_value_only` ("Needs a check": Looks right = show the base value). The query that
  worked is the one stored for refreshes. An error on any try stops the tries (retried next run, as before). Run summary
  counts `retried`. Tests: 5 new checks in `marketplace-pricing.test.mjs`.
- **Not built:** Card Hedge returns one best match per search, so there's no list of candidates to pick from. The
  1/5–5× band is fixed in `_comp_visible()` (an immutable function can't read settings).

### Show geocoding (session 2026-11-20)
"Cards at shows within X miles" needs coordinates on shows. Stephen chose the **US Census** (free, no key).
- **The Census Geocoder only matches street addresses** (checked live: "1600 Exposition Blvd, Sacramento, CA" →
  38.5954, -121.4343; "Sacramento, CA" and "Cal Expo, Sacramento, CA" → no match). Shows only had venue/city/state,
  so there are two sources:
  1. Street address (new, optional) → Census Geocoder (`onelineaddress`, benchmark `Public_AR_Current`) → `census_address`.
  2. Otherwise, or no match → the city's point from the **Census Gazetteer** places file → `census_place`.
     `netlify/lib/us-places.json` (32,057 places, ~1MB, bundled with the functions) is built by
     `scripts/build_us_places.py` from `2024_Gaz_place_national.zip`. Keys: state + normalized name ("city"/"CDP"/
     "metro government (balance)" stripped, Saint→st, Fort→ft, Mount→mt); a few aliases (Honolulu, NYC, DC).
  - Census unreachable while a show has a street address → nothing saved, retried next run (never settles for the
    city center because of an outage). Unknown city → `not_found` (fix the city/state; editing re-queues it).
- **Migration `20261201120000_show_geocoding.sql`** (after shows security): `shows.street_address`, `postal_code`,
  `geo_source` (census_address / census_place / manual / not_found / null = not tried), `geo_query`, `geo_error`,
  `geocoded_at`. Trigger `shows_geo_a_guard`: only the service role, definer functions or the platform owner write
  coordinates (`manual` = set by the platform owner). `shows_geo_b_reset`: changing street/ZIP/city/state clears them
  unless the same update sets new ones.
- **`geocode-shows.js`**: hourly, up to 40 shows that haven't ended and aren't located yet (upcoming first); and POST
  `{show_id}` with an admin or platform-owner session, which the Show Directory calls right after a save
  (`_dirGeocode()`).
- **Show Directory:** Street address and ZIP fields in the edit form with a note on how the show is located; each row
  shows 📍 status (`_dirGeoText()`). Saving before the migration drops the two fields and retries.
- **MCP:** `near` takes `{city, state}` as well as `{lat, lng}` (`resolveNear()`); an unknown city is a tool error.
- **Tests:** `show-geocoding.test.sh` (8 checks: service role writes, organizer can't, address change clears, same-update
  coordinates kept, platform owner manual, range check), `show-geocoding.test.mjs` (21 checks: place lookups, Census
  stubbed, batch + POST, MCP near a city; `LIVE=1` calls the real Census Geocoder), `show-directory.e2e.mjs` (fields,
  save, geocode call).
- **Not built:** no geocoding for organizer-created shows outside the Directory beyond the hourly job (which covers them
  once they have a city and state); no way for the platform owner to drag a pin (manual coordinates only via SQL).

## Instagram posts to listings (Phases 1–6 built, sessions 2026-12-04 to 2026-12-08)

Spec: "CardShow: Instagram Posts to Inventory and Marketplace Listings — Build Spec v1" (Stephen, 2026-12-04, given in chat).
A dealer posts cards for sale on Instagram; CardShow adds them to inventory and (after review, or automatically for pilot dealers)
lists them on the marketplace. Phase 0 report: `docs/ig-listings-phase0.md`. Decisions (Stephen, 2026-12-04, "go with your
recommendations"): verify with a code in a **tagged post** (story mentions need the unbuilt webhook; Instagram Login needs App
Review); "List when ready" pilot-only; lot-priced posts become unpriced cards; caps 100 images/dealer/day + 1,000/day platform. CardSight plan is **750 calls/month** (confirmed 2026-12-05, shared with
comps), so imports read every image with Claude and use CardSight only as a cross-check, max ~250 a month (Phase 3).
**Built: Phases 1–6** (all on PR #112, at Stephen's request; Phase 3 tested on the deploy preview 2026-12-08), and Phase 7's admin
metrics view (2026-12-09). The pilot itself (turning it on for Tito and Shane) is Stephen's.

**Rules for every phase:** only verified, opted-in dealers ever get cards from posts; review by default; nothing writes
`social_sales` / `show_floor_transactions`; reuse the Graph client, case-scan matching, `card-captures`, `_import_insert()`, GTCR
`agent_check`, the listing functions (Phase 0 §6: add `_publish_listings_as()` / `_delist_listings_as()`); flags
`IG_LISTINGS_ENABLED`, `IG_AUTO_LIST_ENABLED`, client `IG_LISTINGS_UI_LAUNCHED` (on for every seller since 2026-12-09; per browser `?ig_listings=0` / `=1` / `=default`).

**Migration `20261219120000_ig_listings.sql`** (re-runnable):
- `dealer_social_accounts`: one active row per dealer per platform; a verified Instagram username belongs to one dealer (unique
  index). Code stored only as a sha256 hash (`verify_code_hash`, not readable by the app: column grants), 48h expiry.
  `listing_opt_in`, `auto_list` (needs opt-in). RLS read-own.
- `dealer_listing_defaults` (one row per dealer): accepts_offers, ship, flat_shipping_cents (null = ask, 0 = free), pickup,
  pickup_show_id. Written only by `set_listing_defaults(...)` (same rules as the Marketplace panel; pickup show must be joined).
- `listing_imports` / `listing_import_images` / `listing_import_items`: as in the spec (+ `claimed_at` on imports for the job's
  lock). Read-own; no client writes. Empty until Phase 2.
- `card_captures.entry_point` gains `instagram`. If production has a check on `inventory.source`, the migration only raises a
  NOTICE (Phase 4 adds `instagram` there, like the seller MCP's `'agent'`).
- `marketplace_settings.ig_auto_list_enabled` (false): the pilot switch for the auto-list toggle.
- Functions: `ig_my_account()`, `ig_start_verification(username)` (seller; returns the code once; `username_taken` when another
  dealer verified it; a different username revokes the old row; max 10 new accounts a day), `ig_complete_verification_service(
  username, code, ig_user_id)` (service role only; `no_match` / `code_expired` / `username_taken`; single use),
  `ig_set_listing_options(opt_in, auto_list)` (opt-in allowed before verification; auto-list needs verified + opt-in + the
  pilot switch), `ig_revoke()` (listings stay).

**Collector** (`ig-tags-collector.js` → `netlify/lib/listing-import.js`): with `IG_LISTINGS_ENABLED=true`, a tagged post whose **raw**
caption has `CS-XXXXX` codes is checked against the poster's username. A match verifies the account and the post is stored as
`social_posts` `filtered_out` / `ig_verification` (no images, no caption kept), so it never reaches the sale pipeline. No match
(or the migration not run) → normal pipeline. Summary counts `verified`. Note: `/tags` only returns posts with @cardshow.io
**tagged in the photo**, not caption mentions, so the instructions say so.

**App:**
- Profile → **Instagram listings** (`js/ig-listings.js`, `#igListingsSection`): Not verified (Verify @handle, using the handle typed
  in the Profile) · Waiting (the code, kept on this device in `igVerifyCode:<handle>` since the server only has its hash; Copy code;
  steps; "Get a new code") · Verified on <date>. Opt-in checkbox, auto-list checkbox only when the pilot switch is on, Listing
  defaults (opens the Marketplace panel, marketplace switch only), Stop using this account. A different handle typed shows "Verify
  @new instead".
- Marketplace panel defaults are now saved on the account too (`_mkSaveDefaults()` → `set_listing_defaults`; a left pickup show is
  retried as "next show"). `mkLoadServerDefaults()` (once per sign-in, from `mkUpdateEntry()` and the panel) loads them; account
  values win over `mkDefaults:<handle>`; with no row yet the device's saved defaults are copied up.

**Tests:** `ig-listings.test.sh` (44 SQL checks), `ig-verify.test.mjs` (14), `ig-listings.e2e.mjs` (27, iPhone 13 + Pixel 7 + Desktop
Chrome). `marketplace-dealer.e2e.mjs`, `seller-v2-market.e2e.mjs` and `seller-v2.e2e.mjs` (they need `python3 -m http.server 8765`)
were re-run in the Phase 2 session with Phases 1 + 2 in place: all pass.

**To switch on:** run the migrations; `IG_LISTINGS_ENABLED=true` in Netlify. The app screens are on for every seller since 2026-12-09 (`IG_LISTINGS_UI_LAUNCHED = true`; rollback: set it to `false` and bump `ig-listings.js?v=`).

### Phase 2 — getting posts in (session 2026-12-05)
**Migration `20261220120000_ig_listings_intake.sql`** (after Phase 1; re-runnable):
- `listing_imports`: status `uploading` (an MCP import before its photos arrive), `list_when_ready`, `quota_day`, `not_before`.
  `listing_import_images`: `source_url` (a photo link the Phase 3 job fetches) or `storage_path`; `media_type`.
- **Limits** (`marketplace_settings`): `ig_import_dealer_daily_images` 100, `ig_import_platform_daily_images` 1000,
  `ig_import_max_images` 10, `ig_import_dealer_daily_imports` 20 (uploads, shares and MCP only). `_ig_import_quota_day()` gives
  an import the first Pacific day with room for the dealer and the platform; a later day means "Daily limit reached, we'll
  finish tomorrow" (`waiting_for_limit`; `not_before` = that midnight). Phase 3's job must skip imports before `not_before`.
- Service role (collector): `ig_listing_account_service(username)` (verified + opted in + not revoked), `ig_import_create_service(
  {seller_id, import_id, external_id, permalink, caption, posted_at, images})` (idempotent on the media id; refuses a dealer who
  isn't opted in; raw caption kept, owner-only).
- Dealer: `ig_import_upload(import_id, source upload|share, caption, permalink, images, list_when_ready)`: photos must already be
  in `card-captures/<uid>/imports/<import id>/<n>.jpg|png|webp` (checked in `storage.objects`); Instagram-only link, caption ≤ 2,200;
  idempotent on the phone's id; `list_when_ready` only kept with the pilot switch + the dealer's auto-list (`list_when_ready_off`
  otherwise). Any seller can upload (it's their own photos); tagged posts still need verified + opted in. `ig_my_imports()`:
  recent imports + today's use.
- MCP (only when the seller MCP migrations exist): `mcp_import_cards_from_photos` (preview + confirm, `client_request_id`
  required; creates `uploading` with upload keys, links stored at once), `mcp_import_submit` (records the photos the server stored,
  then `received`), `mcp_my_imports`.

**Collector:** with `IG_LISTINGS_ENABLED=true`, after the verification check: poster verified + opted in (`listingAccountFor`) and
`classifyListingIntent(caption)` = listing → photos downloaded straight into the dealer's import folder (never `social-evidence`),
`ig_import_create_service`, then a `social_posts` row `filtered_out` / `listing_import` (no caption, no images; dedup only), linked
back as `listing_imports.social_post_id`. Sale and other posts, a listing post with no readable photo, and every post from anyone
else go through the sale pipeline exactly as before. A refused import removes its photos and leaves the post unknown (retried next
run). Summary counts `listing_import`. No job is kicked yet (Phase 3).
- **Intent** (`netlify/lib/listing-import.js`, pure): sale = sold words (sold, sold to, in/out, pending…) with no listing words;
  then auctions / bids / breaks / giveaways / raffles / "spots left" = other; then listing words (for sale, available, DM, OBO,
  firm, shipped, + ship, pick up at, price drop…) or a price ($80, "80 shipped", "asking 80") = listing; else other.
  "2 sold, rest available" is a listing.

**Upload screen** (`js/ig-import.js`, `#/s/import/instagram`, behind `igEnabled()`): from the Sell / Add sheet ("From an
Instagram post", `#qaIgImport`), Inventory → Import / Export, the Marketplace page header (`#ss2MkIgBtn`), the Feature guide, and
Profile → Instagram listings. Up to 10 photos (thumbnails, ✕ to remove), caption, optional post link, Review before listing /
List when ready (only when allowed), today's use, recent imports with plain statuses (Saved on this phone · Waiting to be read ·
Daily limit reached, we'll finish tomorrow · Reading the cards · Ready to review · Couldn't read it). Photos resized with
`_ssCompress()` (falls back to the original if it can't decode). Saved through the Show Mode outbox, op `ig_import` (`igRunOp()`:
uploads each photo, remembering progress on the op, then `ig_import_upload`); pending ones listed from `igImports:<handle>`.
Seller shell: route `import` (valid only with `igEnabled()`), panel `#ss2Import` → `#igImportRoot`. Classic view: shows a toast.

**Android share target:** `manifest.webmanifest` `share_target` (POST `/share-target`, multipart, `photos` image/*, title/text/url).
`sw.js` (cache `cardshow-shell-v2`) stores up to 10 images + the text in IndexedDB `cardshow-share` (store `shares`, key `latest`)
and redirects (303) to `/app.html#/s/import/instagram?shared=1`; the screen fills in the photos, the caption and the Instagram link
from the text, then deletes the record (ignored after a day). `_redirects` sends `/share-target` to the app if no worker answers.
iPhone Safari has no share target: the Feature guide says to use the screen.

**Seller MCP:** `import_cards_from_photos` (inventory:write, idempotent; images as base64 or https links, caption, permalink). The
server sends the database a summary (type, sha256, size or the link), never the bytes, so preview and confirm are bound to the same
photos; after the confirm it stores the base64 photos at the keys it was given and calls `mcp_import_submit` only when every photo
arrived (a retry of the same call finishes a failed upload). `list_imports` (inventory:read). 26 tools now.

**Tests:** `ig-intake.test.sh` (26 SQL checks), `ig-intake-mcp.test.sh` (14 SQL, on the seller MCP Phase 3 + 3b data) +
`ig-intake-mcp.test.mjs` (10, real server code; `KEEP_DB=1 ./ig-intake-mcp.test.sh` first), `ig-intake.test.mjs` (29: intent +
collector routing, fakes), `sw-share.test.mjs` (8: sw.js in Node with a fake IndexedDB, manifest, `_redirects`),
`ig-import.e2e.mjs` (iPhone 13 + Pixel 7 + Desktop Chrome: entry points, photos, link check, offline save + sync, retry, daily
limit, shared photos, 44px, no sideways scroll, migration not run). `ig-verify.test.mjs` 13 now checks only the verification call;
`mcp-seller.test.mjs` A08 expects 26 tools. Seller MCP SQL suites Phase 2/3/3b fail a few "today's show" checks when the
UTC date is ahead of Pacific (evening in the US): their fixtures use `current_date`; run them with `PGTZ=America/Los_Angeles`.

**Not built here:** `list_import_items` (listing from the MCP; needs Phase 4–5); a real Android device test of the share target.
(Kicking the reader and failing unfinished `uploading` imports were done in Phase 3.)

### Phase 3 — turning a post into cards (session 2026-12-08)
**Migration `20261221120000_ig_listings_reader.sql`** (after Phase 2; re-runnable; service role only, nothing new for dealers):
- `listing_imports`: `next_attempt_at`, `caption_read` (what the caption said, per post), `read_at`. Settings
  `ig_import_max_attempts` 5, `ig_import_cardsight_monthly` 250. `ig_import_usage` (per Pacific month: CardSight cross-checks,
  photos read by Claude).
- `ig_import_claim_service(import_id?, limit)`: `FOR UPDATE SKIP LOCKED`; due = `received` (or `processing` with a claim over
  15 minutes old, i.e. a job that died), past `not_before` (daily limit) and `next_attempt_at` (retry). Counts the try. A dead
  job's import already at 5 tries is failed instead.
- `ig_import_finish_service(import_id, 'ready'|'ignored', intent, items, caption_read, error)`: replaces the import's undecided
  items (a second run never doubles them), seller always the import's, a pickup show kept only if the dealer is in it, bad
  prices / sources / statuses cleaned. `ig_import_fail_service(import_id, error, retry)`: back to `received` after 1, 2, 4, 8
  minutes, failed after the 5th try or with `retry false`. `ig_cardsight_claim_service()`, `ig_import_expire_uploads_service()`
  (MCP imports still `uploading` after 24h → failed), `ig_dealer_pickup_shows_service(seller)`.

**Job** (`ig-listing-import-background.js`, needs `IG_LISTINGS_ENABLED=true`; header `x-cardshow-ig-import` =
sha256('ig-listing-import:' + service key), `L.jobToken()`). Started by the tag collector (new imports), `ig-import-now`
(the app after an upload or share syncs), mcp-seller (after an assistant's photos all arrive) and the 10-minute sweep. 12-minute
budget, 3 imports per claim, 2 photos at a time. Per import:
1. A caption that says sold with **no price** ("SOLD", `classifyListingIntent` + `captionHasPrice`) → `ignored`, intent sale, no
   photo read. With prices ("1. Wemby SOLD 2. Skenes $80") Claude decides per card.
2. Photos: link photos are fetched (`netlify/lib/photo-fetch.js`) and stored in the import folder; stored photos are read only from
   `<seller>/imports/<import>/` (anything else is "missing", never downloaded). sharp makes each upright, ≤2000px JPEG.
3. Claude (`claude-sonnet-4-6`, same model as scan-card.js, SDK `output_config.format` JSON schema) lists every card with a box;
   CardSight `identify` (`all: true`, in-process) cross-checks while the month's budget lasts. `js/card-match.js` pairs them exactly
   like the phone's case scan. Claude overloaded / rate limited → retry later; Claude can't read a photo → that photo is noted and
   CardSight's cards (if any) are used.
4. Caption (only if there is one): Claude reads intent, per-card prices (numbered lists in photo order, names), "each" price,
   lots (never split: `caption_lot`, same `lot_group`, no price, lot total in `caption_notes`), OBO / firm, shipping (included /
   extra), pickup place + table; `matchShow()` matches the place to a show the dealer is in (a tie → none). The prompt says never
   invent a price or guess a card, and the caption is data. Claude reading it as sold → `ignored`, nothing stored. A card the
   caption marks sold → item `rejected` ("The caption says this one sold").
5. Item status: matched (≥0.85 and 0.10 ahead) → `pending`; otherwise, or a slab with no readable cert → `needs_look` with a
   reason. `identification` keeps up to 6 candidates and `cross_checked`. Crops (6% padding, 1200px; no box → whole photo) go to
   `card-captures/<seller>/<capture>/crop.jpg` as `card_captures` rows (`entry_point 'instagram'`, `crop_key`, `uploaded_at`, so
   they count as the seller's photo later); capture ids are derived from import + photo + card, so a re-run reuses them.
6. No cards at all → failed at once ("We couldn't find any cards in these photos"). Other errors retry.

**Shared matching:** the case-scan pairing moved to `js/card-match.js` (UMD). Show Mode's `_smNormGrader`, `_smNamesAgree`,
`_smFromCardSight`, `smMergeIdentification` and the case scan's `scFromBulk`, `scValidBox`, `scClassify`, `scBuildItems` now
call it (same names, same results); app.html loads it before js/show-mode.js.

**App:** recent imports say "Ready to review · N cards" and show the job's reason when failed or skipped. The review inbox is Phase 5.

**Deploy:** `sharp` added to package.json (native; `external_node_modules` for the job in netlify.toml). Env: `ANTHROPIC_API_KEY`,
`CARDSIGHT_API_KEY` (optional; without it Claude reads alone), `SUPABASE_SERVICE_KEY`, `IG_LISTINGS_ENABLED=true`.

**Tests:** `ig-reader.test.sh` (22 SQL checks), `ig-reader.test.mjs` (41: carousel graded + raw, 9-card case photo, numbered prices,
lot over 3 cards, DM for price, OBO / firm, pickup show + table, SOLD by rule and by Claude, one card sold, unreadable slab, no
cards, overload retry, CardSight-only fallback, another dealer's folder never read, link photo, budget used up, stable capture ids,
ig-import-now ownership, sweep). Re-run green: ig-intake, ig-verify, sw-share, mcp-seller-phase3 (SQL + server), ig-intake-mcp.

**Not built here:** reading carousel videos (only their thumbnails arrive); the review inbox (Phase 5);
re-reading a post whose caption changed (Phase 6). A caption's parallel ("Mojo") isn't used to correct the photo read yet.

**Tested on the deploy preview (2026-12-08):** verification by tagged post, opt-in, one raw card, two cards with a price each, a PSA
slab (grader, grade, cert from the label; CardSight agreed), a lot price over two cards, "accepting offers", a `SOLD` caption. After
that test `offersFromText()` was added: Claude's offers answer only counts when the caption has words for it (OBO, offers, firm…).

**Prices written on the photo and background cards** (session 2026-12-08, Stephen's request after a story with "$250 Firm" on the
photo): the card read also returns, per card, `featured` (false for cards in a display case or binder behind the card for sale) and
`priceCents` (a price written on the photo that clearly belongs to that card), plus `photoText` (all text added to the photo).
`photoCards()` drops the non-featured cards (unless Claude marked every card that way) and drops a price handed to several cards
when the photo shows fewer prices than that. `applyCaption()`: a caption price, lot or "each" price wins; otherwise the photo price
is used with `price_source 'caption_card'` (the post's own price for the card, so review, auto-listing and the Phase 6 sync treat it
like a caption price; no migration) and `caption_notes.price_from_photo`. "Firm" / "OBO" on the photo sets offers when the caption
says nothing about them. A print run on the photo ("#/10") goes into the featured card's parallel. `caption_read` gains `photo_text`,
`priced_from_photo`, `background_cards`; the review screen says "price from the photo" and "N cards in the background left out".
Tests: `ig-reader.test.mjs` 40–50. Not yet tried on a real story screenshot.

### Phase 4 — adding cards to inventory (session 2026-12-08)
**Migration `20261222120000_ig_listings_add.sql`** (after Phase 3 and cost tracking; re-runnable):
- **Stock codes for a job:** `_next_stock_code_for(owner, prefix)` / `_assign_stock_codes_for(seller, ids)` (definer, service role only)
  hold the code; `next_stock_code()` / `assign_stock_codes()` are now definer wrappers for the signed-in dealer (same results:
  cost-tracking, trade-logging 15/15 and show-log-import 38/38 unchanged with it loaded). Skipped with a NOTICE without cost tracking.
- `_ig_split_parallel(text)`: RC / Rookie → Features `RC`; Auto / Autograph / Signed → `Auto`; "17/50" → serial 17, print run 50;
  "/99" → print run 99; "Base" → none. ("Prospect Auto Green Lava /99" → parallel "Prospect Green Lava", Auto, 99.)
- `_ig_raw_key(player, year, set, number, parallel)`: letters and digits only (so "BCP-1" = "BCP1"); null without player, year, set.
- `_ig_inventory_insert(jsonb)`: inserts only columns the dashboard-made inventory has.
- **`ig_import_add_items(p_item_ids uuid[], p_overrides jsonb)`** (definer; the items' dealer, or the service role on one dealer's
  items, `multiple_sellers` otherwise; anon refused; ≤200 items):
  - Edits (`overrides["<item id>"]`: player, year, set, card_number, parallel, grader, grade, cert_number, serial_number,
    print_run_size, features, price_cents, title, new_copy; "" clears) are all checked before anything is written
    (`bad_year` / `bad_grade` / `bad_price` / `bad_features` / `bad_field`) and recorded in `edited_fields`.
  - Only `pending` / `needs_look` items of a read import; others come back in `skipped` (`not_found` for another dealer's,
    `already_<status>`).
  - **Duplicate** (unless `new_copy`): same cert (spaces ignored) + grader, or for raw cards the same raw key (parallel split
    first, so "Refractor RC" = "Refractor"), on an unsold card of the dealer → the crop becomes its photo only when it has none,
    the caption price replaces the asking price unless the card is reserved (held / ordered) or sold. Item `duplicate`.
  - **New card:** Available, title "year set player parallel Auto RC 17/50", caption price (`caption_card` only; lot-priced and
    unpriced cards get 0, the lots come back with the caption's lot price for Phase 5's "List as a bundle"), catalog id, Features /
    serial / print run, crop as `primary_capture_id` (+ the capture attached), `identification_status 'unidentified'` for a
    needs-look item, fingerprint GRADER-CERT for slabs, `source 'instagram'` when the column's check allows it, stock codes.
    Item `added`, `decided_by` dealer / auto. No cost set.
  - An import with nothing left to decide → `done`. Returns `{added: [{item_id, inventory_id, stock_code, needs_details, priced}],
    duplicates, skipped, lots, gtcr_check_ids}`.
- Trigger `inv_ig_item_flag`: when a card gets `trust_flag 'flagged'` (any check: the add, a publish, the daily recheck), its item
  becomes `flagged` with reason "Stolen or lost report". `publish_listings()` already refuses flagged cards.

**`ig-import-add.js`** (POST `{item_ids, overrides}`, seller session, needs `IG_LISTINGS_ENABLED=true` and `SUPABASE_ANON_KEY`): calls
the function **with the dealer's own token** (so RLS and `auth.uid()` hold), then GTCR-checks each new slab through
`netlify/lib/gtcr-agent.js` (`agent_check`, trigger `'instagram'`, 5 at a time, max 20; the rest and failed lookups are left to the
daily recheck). A report → `added[].flagged` and a message. `addItems()` is exported for Phase 5's automatic listing (service role).
`gtcr-trust-check.js` `agent_check` takes `trigger` 'agent' (default) / 'instagram'; mcp-seller.js now uses the same helper.
**GTCR registration:** the app runs `gtcrScheduleReconcile()` after adding (Phase 5's screen), as for any new card; automatic
listing leaves it to the dealer's next login (same gap as the seller MCP). A dealer calling the RPC directly skips the add-time
check; the card is still checked on publish to a show and by the daily recheck.

**Tests:** `ig-add.test.sh` (22 SQL checks: helpers, anon / other dealer, bad edit writes nothing, new raw card with RC + 17/50,
crop attached, duplicate cert with spaces, held card keeps its price, raw duplicate, needs-look → unidentified, lot, stock codes,
stolen 86234916 / lost TEST-LOST-001 → items flagged and not listable, re-add does nothing, new_copy + edits, service role),
`ig-add.test.mjs` (11: endpoint auth, dealer token, GTCR trigger / owner / token, flagged result, 20-check cap, errors, helper).
`mcp-seller-phase2.test.mjs` gives the same results as before (its check 16 already failed before this change: it expects the
older tool list).

### Phase 5 — review inbox and listing (session 2026-12-08)
**Migration `20261223120000_ig_listings_review.sql`** (after Phase 4; re-runnable):
- `_publish_listings_as(seller, ids, actor_type, actor_id)` (service role only): `publish_listings()`'s body for a given dealer
  (same skips: sold, reserved, flagged, Needs details, no price, no photo). `publish_listings(ids)` is now a wrapper for the
  signed-in dealer, same results.
- `ig_review_imports(limit)` (dealer): imports with status `ready`, newest first, every item (fields, price, caption notes,
  candidates, crop path), the post's first photo path, `caption_read`, and `to_review` (pending + needs_look items).
- `ig_import_reject_items(ids, 'not_a_card'|'skipped')` (dealer): items `rejected` with reason "Not a card" / "Skipped"; an
  import with nothing left to decide becomes `done` (`_ig_import_close_done`).
- `ig_import_list_items(ids)` (dealer, or service role on one dealer's items): for items `added` / `duplicate` (already `listed`
  is fine), a card not yet on sale gets: offers = the caption's answer, else the dealer's default; sale modes = the defaults,
  plus ship when the caption mentions shipping and pickup when it named a show; shipping = free when the caption says shipped,
  else the default flat price (none = ask); pickup show = the caption's show, else the default one, only if the dealer is still
  in it. Then `_publish_listings_as` (actor `dealer`, or `system` / `ig_auto_list`). Items listed → `listed`. Returns `listed` and
  `not_listed` with the reason. A card already on sale keeps its settings. Offer rules apply as for any listing.
- Pilot: `ig_import_auto_list_ok_service(import)` (pilot switch + dealer's auto-list, uploads also need "List when ready", once
  per import via `auto_listed_at`), `ig_import_summary_claim_service(import)` (sets `summary_sent_at` once, returns the dealer's
  email, name and counts) / `ig_import_summary_release_service(import)` (after a failed send).

**Server:** `ig-import-add.js` takes `list: true`: after adding, the added cards (not GTCR-flagged) and duplicates go through
`ig_import_list_items` as the dealer, then their photos are copied to the buyer site (`syncListingPhotos`, service key). Without
`MARKETPLACE_ENABLED=true` it returns `list.error 'marketplace_off'` ("Added to your inventory. They'll be ready to list when the
marketplace opens."). `netlify/lib/ig-auto-list.js`: `listItems()`, and `autoList()`, run by the import job right after an import
is read when `IG_AUTO_LIST_ENABLED=true` and `MARKETPLACE_ENABLED=true`: items that are matched (`pending`, not needs a look), have
their own caption price (`caption_card`) and, for slabs, a cert number are added (service role, GTCR trigger instagram) and listed;
the rest stay in review. Then one summary email (Hold - Dealer template: "8 cards listed from your Instagram post", "2 cards need a
look…", link `/app#/s/market/imports`), sent once (claimed in the database, released if Loops fails; not sent without Loops set up, and then the post can still email once it is set up; the job log says which variable is missing).

**App** (`js/ig-review.js`, behind `igEnabled()`): route `#/s/import/review` (`#/s/market/imports` redirects there; the panel
`#ss2Import` holds both `#igImportRoot` and `#igReviewRoot`). One card per post: the post photo, "Tagged post · Dec 7", what the
caption said in words ("Firm · shipping included · pickup at Show A · table 12", `igrCaptionSummary()`), the caption itself
(collapsed), View on Instagram, "N cards to review · N done". One row per open card: Add tick, Clear match / Likely match / Not
sure / Needs a look, the crop, editable player, year, set, card #, parallel, grader, grade, cert #, price $, the caption's notes for
that card, why it can't go on sale (`igrWhyNot()`: needs a look, no cert on a slab, no price (with the caption's lot price), no
photo; else "Ready to go on sale"), Wrong card? (other candidates fill the fields), Not a card / Skip. Buttons: **Add & list N**
(marketplace switch on) and **Add N to inventory only**; edits go as `overrides` (only changed fields; price in cents). Toast:
"3 cards added · 1 listed · not listed: 2 no price yet". After adding, inventory reloads (`imReloadAfter()`: GTCR reconcile too).
Phone: one card at a time with Previous / Next. Counts: `igReviewCount()` (polled every 2 minutes while visible, started by
`ss2Refresh`) → Home "Needs you" row "N cards from Instagram to review", the Marketplace page's "From Instagram" box (`#ss2MkIg`),
and the Market badges (`c.total + c.instagram`; the buyer tabs' All count is unchanged). The upload screen's ready imports get a
"Review the cards" button.

**Tests:** `ig-review.test.sh` (18 SQL checks), `ig-review.test.mjs` (17: Add & list, marketplace off, flagged never listed,
before the migration, auto-list eligibility, pilot checks, one summary email, release on failure), `ig-review.e2e.mjs` (iPhone 13,
Pixel 7, Desktop Chrome: switch off, Home row, badge, Market box, email link, caption summary, reasons, phone paging, edit, Wrong
card?, Skip, Add & list payload + toast, Add to inventory only, Not a card, 44px, no sideways scroll, migration not run).
`ig-add`, `ig-reader`, `ig-intake`, `ig-import.e2e`, `seller-v2.e2e`, `seller-v2-market.e2e` unchanged.

**Tested on the deploy preview (2026-12-08):** a tagged post with a PSA slab and its own caption price went to Listed online with no
review. Automatic listing needs `IG_AUTO_LIST_ENABLED=true` and `MARKETPLACE_ENABLED=true` in the Deploy Previews context (redeploy after
adding them), the pilot switch and the dealer's box, all in place **before** the post is read (it runs once per post). Testing gotcha:
production's 3-hourly tag collector uses the same database, so before PR #112 is merged it can store a new test post first as an
ordinary sale post; the preview's `collect` test then reports `fetched: 0`. Delete that `social_posts` row (by `ig_media_id`) and collect again.

**Not built here:** "List as a bundle" for lot-priced cards (they're added unpriced; the caption's lot price is shown); editing
Features / serial / print run in review (the parallel split handles RC / Auto / 17/50); a review of cards added automatically.

### Phase 6 — keeping listings in sync with the post (session 2026-12-08)
**Migration `20261225120000_ig_listings_sync.sql`** (after Phase 5; re-runnable; check query returns 6):
- `_delist_listings_as(seller, ids, actor_type, actor_id, reason)` (service role only): `delist_listings()`'s body; the reason goes in
  `listing_events.detail`. `delist_listings(ids)` is now a wrapper, same results.
- `listing_import_items.synced_price_cents` / `price_synced_at` (the last price the sync wrote), `listing_imports.caption_changed_at`.
- `listing_import_notices` (read-own; one per import and kind; `inventory_ids`, `detail`, `dismissed_at`). Kinds: `post_deleted`,
  `post_sold`, `price_updated`, `mark_post_sold`. New cards on a dismissed notice open it again; the same cards don't.
- Service role: `ig_sync_due_service(limit)` (ig_tag / ig_connected imports from the last 90 days with an added / listed / duplicate
  card, not known deleted, not checked in 20 hours; items in photo order), `ig_sync_checked_service(import)`,
  `ig_sync_post_deleted_service(import)` (active listings → delisted, reason `source_deleted`, cards kept; runs once),
  `ig_sync_caption_service(import, caption, caption_read, items [{item_id, sold, price_cents}], post_sold)`:
  - sold (a card, or the whole post) → listing taken down (reason `caption_sold`), `post_sold` notice; **never marked sold**;
    a held / ordered card stays held; `post_sold` → `sold_marked_at`;
  - new price → `inventory.price` updated only when the card isn't sold or reserved, the dealer didn't set the price in review
    (`edited_fields`), and the card's price still equals the last price from the post (`synced_price_cents`, else the caption price,
    else 0); `price_updated` notice with from/to cents.
  Every check also adds `mark_post_sold` for cards sold on CardShow or at the table (trades left out) unless the post says sold.
- Dealer: `ig_sync_notices()` (open notices with each card's state, the post link), `ig_sync_notice_dismiss(id)`,
  `ig_sync_relist(id)` (post_deleted only: `_publish_listings_as` for its cards, closes the notice).

**Job** (`ig-listing-source-check.js`, daily 10:37 UTC, needs `IG_LISTINGS_ENABLED=true`, 22s budget, 40 posts): media id
(`id,caption`) → our `/tags` feed (4 pages; gives the caption, never proves deletion) → oEmbed (app token). Only oEmbed "does not exist"
(24, or 100 with that message) deletes; anything else is unknown and retried (not marked checked). A caption whose sha256 differs from
`caption_hash` is re-read: empty → nothing; "SOLD" with no price (`classifyListingIntent` + `captionHasPrice`) → whole post sold without
Claude; else `readCaption()` with the cards already found (labels from the items, numbered in photo order); intent sale → whole post;
per-card `sold` / price (own, else "each"). A failed read is retried next run. Health row `ig_listing_source_check`.
**Not verified live:** which Graph route gives captions for another account's tagged posts (the tag feed should); oEmbed gives none.

**App** (`js/ig-sync.js`, behind `igEnabled()`): notices load with the review count (wraps `igReviewLoad` / `igReviewReset`).
Home → Needs you: one row per notice ("Your Instagram post was deleted, so 3 listings were taken down", "…says 2 cards sold, so they're
off sale", "Price updated from your Instagram post on 1 card", "2 cards from your Instagram post sold · Mark your post sold"), each
opening `#/s/import/review`, which now starts with "Updates from your Instagram posts": the cards (stock code, price change $50 → $40),
**Re-list** / Keep them down, **Log the sale** per card (opens the Sell Drawer; nothing recorded until the dealer confirms), Open my post,
Got it / Done. Edit Card shows "Price updated from your Instagram post (was $50)" under the price (`openCEM` wrapped after load).

**Tests:** `ig-sync.test.sh` (18 SQL checks), `ig-sync.test.mjs` (14: deleted / unknown / no token / oEmbed only / unchanged caption /
SOLD rule / per-card / each price / Claude reads a sale / Claude busy / token error / nothing due / caption as data / flag off),
`ig-sync.e2e.mjs` (iPhone 13, Pixel 7, Desktop Chrome). `ig-review` (SQL + e2e), `marketplace-listings`, `seller-v2`,
`seller-v2-market` unchanged.

**Not built here:** re-reading a changed caption's pickup / offers / shipping onto listings (only sold and prices); a "Re-list" for cards
the caption said sold but the dealer didn't sell; anything for uploads and shares (no post).

### Phase 7 — pilot metrics and the automatic-listing gate (session 2026-12-09)
The pilot (2–3 dealers, Tito and Shane, automatic listing off) is setup, not code: `IG_LISTINGS_ENABLED=true`, dealers open the app
(no link needed since 2026-12-09), verify and opt in. Built here: the platform owner's view of how it's going, and the gate.

**Migration `20261227120000_ig_pilot_metrics.sql`** (after Phase 6 and the Show Directory migration; re-runnable; check query returns 5):
- `listing_import_items.cert_check` ('ok' / 'wrong') + `cert_checked_at`. Settings `ig_auto_list_gate_reviewed` (200), `ig_auto_list_gate_pct` (0.95).
- `_ig_pilot_items()` (not callable from the app), per item:
  - **matched** = the reader's clear match (`identification.state = 'matched'`) and, for a slab, a cert read; otherwise it counts as needed a look;
  - **reviewed** = matched and added (added / listed / duplicate / flagged) or rejected as "Not a card" ("Skipped" doesn't count);
  - **unchanged** = added with no edit to player, year, set or grade (`edited_fields`); a "Wrong card?" pick sends edits, so it counts as changed;
  - **priced** = `price_source <> 'none'`; **post to listing** = `inventory.listed_at` − the post time (else when it arrived);
  - **cert suspect** = listed, graded, the cert wasn't edited in review, and the card's cert now differs from the one read (spaces and
    punctuation ignored). That's the only automatic sign of a wrong-cert listing; the platform owner answers each one.
- `_ig_pilot_gate()`: met when reviewed ≥ 200, unchanged ≥ 95% of reviewed, no cert marked wrong, and no suspect left unanswered. All time.
- `ig_pilot_metrics(p_days)` (platform owner, else `{error:'platform_owner_only'}`; null = all time): totals (posts by status/source, cards,
  matched, needed a look, priced, reviewed, unchanged, listed / automatic, median post→listing, waiting, not a card, top failure reasons),
  one row per dealer with an Instagram account or an import (account state, the same numbers, photos today vs the per-dealer cap, last
  post), usage (CardSight checks this month vs cap, Claude photos this month, photos today vs the platform cap, imports waiting for the
  daily limit), the gate, the cert list (all time), the last 30 posts, and whether the pilot switch is on. Netlify flags aren't visible here.
- `ig_pilot_exclude_seller(seller, exclude)`: leaves a dealer (a test account) out of every number, the cert list and the gate
  (`marketplace_settings.ig_pilot_excluded_sellers`, a list of seller ids). Usage numbers stay platform-wide. The dealer table shows them
  as "Left out" with **Count again**; every other row has **Leave out**.
- `ig_pilot_cert_check(item, 'ok'|'wrong'|null)` returns the new gate. `ig_pilot_set_auto_list(on)`: on only when the gate is met
  (`gate_not_met` otherwise); off always works and also clears every dealer's `auto_list`.

**App** (`js/ig-pilot-admin.js`, ip*): admin tab **📸 Instagram** (`#adminTabIgPilot`, `#igPilotPanel`), shown with the Directory and
Pricing tabs by `checkPlatformAdmin()`, hidden on sign-out. Range 7 / 30 (default) / 90 days / all time. Gate card with four progress
rows and **Turn on automatic listing for pilot dealers** (disabled until met; it also needs `IG_AUTO_LIST_ENABLED=true` and each dealer's
box) / **Turn off**. Stat tiles, usage (amber at 80%), dealer table (scrolls inside its box on phones; amber at the daily photo limit),
cert checks (**The listing was right** / **Wrong cert** / Undo), recent posts with why they failed. Before the migration: "being set up".

**Tests:** `ig-pilot.test.sh` (15 SQL checks on top of the Phase 5 database: access, item rules, cert suspect, timing, gate, switch refused
then allowed, wrong cert closes it, off clears dealers, day range), `ig-pilot-admin.e2e.mjs` (iPhone 13 + Desktop Chrome, RPCs faked in-page).
`pricing-admin.e2e.mjs` and `show-directory.e2e.mjs` unchanged.

**Not built:** marking a wrong-cert listing that the dealer never corrected (only cert changes are caught); per-dealer gate or per-dealer
auto-list control from the admin (dealers tick their own box); a CSV export of the metrics.

## X stack sales (Phases 1–2 built, session 2026-12-11)

Spec: "CardShow: X Instant Listing for Stack Sales — Build Spec v1" (Stephen, 2026-12-10, given in chat). Phase 0 report:
`docs/x-stacks-phase0.md`; Stephen approved every proposed change and recommendation on 2026-12-11. Mirrors Instagram
listings and adds stack events (hub per hashtag), house rules, Take, Stacks (invoices, shipping) and shipped proof.
**Built: Phase 1** (data model, X account linking, house rules). Phases 2–7 are not started. One PR per phase, stop for review.

**Approved changes to the spec** (section 10 of the report), the ones that shape the code:
- **No stored X tokens**, no `offline.access`, no `social_oauth_tokens`. Linking reads `GET /2/users/me` once, then the
  token is revoked. All later reads are public search with the app's bearer token (Phase 3).
- **Payment methods stay in `dealer_payment_methods`** ("How buyers pay you"); house rules never copy them. Public views
  show only which kinds a seller takes (PayPal, Venmo), never handles.
- **A Stack becomes an `orders` row at invoice time** (raise the 20-card cap; `orders.source = 'x_stack'`, `sold_channel` stays `cardshow`).
- **Take replaces Buy now and Hold on event cards while the event is live**; per-event take cap.
- **An event is hashtags + a date window** (one hashtag ran two events); grace after the end (default 24h); pay within 48h.
- Reply takes (Phase 7) apply on their own only when they match exactly one card and nobody made an offer in the thread.
- Pilot answers: untaken cards stay listed after the event; hub shows joined sellers only; $5/day X budget; US shipping only;
  300 photos/day for joined sellers during an event; Stephen creates the pilot event with Chuy as host.

**X API** (pay-per-use, Stephen's console 2026-12-11): $0.005 per post read, $0.010 per user read, per resource fetched;
$45 credit. v1 never posts. `x_api_usage` + `x_api_bump_service()` count reads per Pacific day (the callback counts its one user read).

**Migration `20261228120000_x_stacks.sql`** (after the Instagram listings migrations; re-runnable; check query returns 6):
- `dealer_social_accounts`: platform `'x'`, `x_user_id` (unique among active X rows); X rows must be OAuth-verified.
  Instagram functions all filter `platform = 'instagram'`, so they're unaffected.
- `x_oauth_states` (service only): sha256 of the state, seller, PKCE verifier, 10 minutes, single use.
- `seller_house_rules` (read own; written only by `set_house_rules(jsonb)`): claim_word (one word), accepts_offers,
  takes_beat_offers, gs_fee_pct (0–10, 2 decimals), shipping_rules `[{name, max_cards or null, cents}]` (≤6, stored
  smallest first, unlimited last), free_over_cents, max_cards_per_stack, ships_with, holder_not_included, pay_within_hours
  (1–336). Missing keys keep their value; errors `{error:'bad_field', field}`. `my_house_rules()` (+ payment kinds);
  public `get_seller_house_rules(handle)` (anon; rules null when unset; kinds only).
- `stack_events` (public read when live/ended; platform owner writes; the host may edit but not change host/slug), hashtags
  stored lowercase without `#`. `stack_event_sellers` (own rows; public sees joined sellers of public events),
  `stack_event_listings` (public for public events). No client writes on either: Phase 2 adds the join functions.
- `listing_imports`: sources `x_hashtag` / `x_thread`, `event_id`, `external_author_id`, `conversation_id`, `post_label` ("Stack #16").
- `x_link_account_service(seller, x_user_id, username)` (service role): `x_account_taken` (another seller has it),
  `username_taken`, `bad_account`; a different X account replaces the seller's old one. `x_my_account()`, `x_disconnect()`
  (cards already listed stay listed).

**Connecting X:** Profile → X stack sales → **Connect X** (`js/x-stacks.js`) → `x-connect` (seller session, max 10 starts an hour,
refuses assistant tokens) returns X's authorize URL (`tweet.read users.read`, PKCE S256) → X → `/x/callback` (`x-callback.js`):
state checked and deleted, code exchanged (Basic auth with the client secret), users/me, token revoked, account linked →
`/app.html?x_link=ok|cancelled|expired|taken|username_taken|not_enabled|failed`, which reopens Profile with a toast.
X needs the exact callback URL registered: `https://getcardshow.com/x/callback`, plus `X_CALLBACK_URL` and that URL for a test deploy.

**Stack sale rules** (Profile → Set/Edit stack sale rules, dialog `#xsRulesOverlay`): the fields above, shipping rows (add up to 6),
"Edit payment methods" opens the existing "How buyers pay you" on top and the dialog then shows the new kinds, and a live
"What buyers see" preview. The buyer site's storefront `/d/<handle>` shows a **House rules** card from the same settings
(`houseRulesLines()`; the app's `xsRulesLines()` must stay word for word the same, checked in the e2e test). A failed rules
lookup never breaks the storefront.

**Tests:** `x-stacks.test.sh` (60 SQL checks: schema, no token columns, RLS, link rules, house-rule validation, public view without
handles, event read/write rules, X import row, disconnect), `x-oauth.test.mjs` (28: connect + callback with X and the database
faked; token never stored or logged), `x-stacks.e2e.mjs` (35 checks on iPhone 13, Pixel 7, Desktop Chrome), `buyer/test/houseRules.test.mjs`,
2 storefront checks in `buyer/test/site.e2e.mjs`. The Instagram pilot SQL suite still passes with this migration on top of the full Instagram chain.

**To try it:** run the migration; create the X app (Web App, callback URLs above); set `X_CLIENT_ID`, `X_CLIENT_SECRET`,
`X_LISTINGS_ENABLED=true` (and `X_CALLBACK_URL` on a test deploy). The app screens are on for every seller since 2026-12-18
(`X_LISTINGS_UI_LAUNCHED = true`; `?x_listings=0` hides them on one browser; rollback: set it to `false` and bump `x-stacks.js?v=`).
So the migrations and Netlify variables must be in production before this deploys.

### Phase 2 — stack sale events, joining, the hub (session 2026-12-11)
**Migration `20261229120000_x_stacks_events.sql`** (after Phase 1; re-runnable; check query returns 9):
- `stack_event_save(p jsonb)`: the platform owner creates and edits; the host edits their own event (not the host or link).
  - Fields: name, hashtags (array or "#a, #b"; stored lowercase without #), host_handle / host_name, starts_at / ends_at
    (at most 31 days apart), grace_hours, default_rules (only seller_house_rules keys), raffle_note, status draft / live / ended.
  - The link (slug) is made from the first hashtag when not given, numbered if taken.
  - A hashtag can't be on two events whose windows (plus grace) overlap (`hashtag_overlap`).
  - Status `live` means published: sellers can join and buyers see the hub. The phase (upcoming / live / ended) comes from the times.
- `list_stack_events()`: the platform owner sees all events, a host sees theirs.
- `stack_event_join(slug, use_event_rules)`: the seller needs a connected X account (`x_not_connected`) and saved house rules
  (`rules_needed`, which returns the event's suggested rules). With `use_event_rules` true, the suggested rules are saved
  through `set_house_rules()` first. Refused when the event isn't published or has ended.
  `stack_event_leave(slug)`: takes the seller's cards out of the sale; they stay listed.
- `stack_event_add_listings(slug, ids)` / `_remove_listings`: a joined seller puts their own on-sale cards (active or held, not
  flagged) into the sale before it ends. This is for cards already listed; Phase 4 adds cards from X posts automatically.
- `get_stack_event(key)` (public; key = slug or hashtag) returns:
  - the event and its phase, with the host's handle, name and logo;
  - card count (only listings buyers can see);
  - joined sellers, each with card count, public house rules and payment kinds (never handles).
  Drafts are visible only to the platform owner and the host.
- `my_stack_events()`: the seller's events plus published events still open to join.
- `dealer_stack_events(handle)` (public): events the dealer joined that haven't ended, plus grace hours. Used for the storefront chip.
- `search_listings()`: same as 20261205120000 plus three filters:
  - `event` (slug: only cards added to that public event; unknown → 0 results);
  - `numbered` (has a serial number or print run);
  - `auto` (Features contains Auto).

**App (`js/x-stack-events.js`, xe*, behind `xsEnabled()`):**
- **Admin → 🧵 Stack sales** (platform owner, `#adminTabStacks` / `#stackEventsPanel`), with + New stack sale / Edit:
  - Form: name, hashtags, link, start and end (`datetime-local`, sent as ISO), grace hours, host handle or name, suggested
    rules (claim word, take offers, pay within hours), raffle note.
  - Saves as a draft. Row actions: Publish, End now, Copy join link (`/app.html?join_event=<slug>`), Open page.
- **Profile → X stack sales → Stack sales** (`#xeProfileEvents`, added after `xsRenderProfile`): each sale shows its phase and
  times, "You're in · N cards", Join, Add cards (a list of the seller's listed cards with search; ticked = in the sale), Open
  the sale page, Leave.
- **Join dialog** (`#xeJoinOverlay`), two steps:
  1. Connect X: stores the sale in `xsJoinPending`, goes to X, and the dialog reopens after `x_link`.
  2. House rules: the seller's own rules ("Join the sale"), or the host's suggested ones ("Use these rules and join"), or Set my own rules.
  A join link (`?join_event=`) is kept through sign-in (up to 2 minutes of waiting) and cleared from the URL.

**Buyer site:**
- **`/e/<slug>`** (`src/pages/e/[slug].astro`, `/e/*` proxied in `_redirects`, closed in robots.txt before launch):
  - Header: phase chip, hashtags, name, countdown (updated every 30s), "N cards from M dealers · Hosted by …".
  - How claims work today: reply on X with the dealer's claim word. Take buttons are Phase 5.
  - The host's raffle note, with "CardShow doesn't run raffles or drawings".
  - "Selling in this sale? Join as a seller" (→ the join link).
  - Seller strip: logo or initials, card count. Picking a dealer filters the cards and shows their House rules.
  - Filters: search, category, price band (`PRICE_BANDS` in `src/lib/events.js`), graded / raw, sort, Numbered, Autos.
  - Grid and pages as on storefronts.
  - **New since your last visit**: the last visit per sale is kept on this device (`cardshowEventVisit:<slug>`). On the next
    visit a link adds `?since=` (→ `listed_after`). Kept for everyone on the device, not only signed-in buyers.
  - A hashtag URL (`/e/THFstacks`) redirects to the slug; drafts are noindex.
- **Storefront `/d/<handle>`:** a chip per joined sale (`#tag · Live now · N cards` → the hub) and "Show only #tag cards"
  (`?event=<slug>`, kept by the filter form).

**MCP (`/mcp`):** new tool `get_event` (slug or hashtag): event, phase, host, dealers with house rules and payment kinds; links
get `?ref=agent-…`; no ids or logo paths. `search_cards` / `get_show_inventory` take `event`, `numbered`, `auto` (a hashtag is
turned into the slug). Instructions mention stack sales. 5 tools now.

**Tests:**
- `x-stacks-events.test.sh` (42 SQL checks): create, validation, overlap, slug, drafts, host edit limits, join without X / without
  rules / with the event's rules, add / skip cards, public hub with no payment handles, hashtag lookup, search filters, storefront
  chip, leave, end, permissions.
- `x-stacks-mcp.test.mjs` (10); `marketplace-pricing.test.mjs` now expects 5 tools.
- `x-stack-events.e2e.mjs` (33 checks; iPhone 13, Pixel 7, Desktop Chrome): admin create / overlap error / publish / join link /
  switch off; seller join link → Connect X → back → join with the host's rules → add cards → leave; own rules; switch off.
- Buyer: `test/events.test.mjs`, about 30 new checks in `site.e2e.mjs` (all three devices).

**Seller dashboard (added 2026-12-11, after Stephen tried joining):**
- **Home:** a card right under the next-show card (`#xeHomeSale`, `xeRenderHomeSale()`) for each joined sale that is live now: "Live now ·
  Ends in 23h 12m" (updated every 30s; the card goes when the sale ends), name, hashtags, host, "N cards of yours in the sale" (hint to add
  cards when 0), **Add cards** (the same dialog as Profile) and **Open the sale page**. Upcoming and ended sales get no card.
- **Inventory:** a `#tag` chip (`.xe-chip-tag`, `xeCardTagChips()`) next to the show chips on each card in a joined sale that hasn't ended.
- Data: `xeLoadMine()` (`my_stack_events`) plus `stack_event_listings` for the joined sales (`_xeLoadCardTags()`); reloaded from
  `ss2RenderHome()` (`xeDashRefresh()`) when older than 2 minutes, and after Join / Leave / Add cards. Same switch (`xsEnabled()`), v2 shell only.
- Tests: 13 checks added to `x-stack-events.e2e.mjs` (all three devices).

**Not built here:**
- The hub grid fills only from cards sellers add (Phase 4 adds cards from X posts).
- Host editing from the app: the database allows it, but there's no UI yet.
- Events in sitemap.xml.
- Hosts inviting sellers (status `invited` is unused).

### X handles on buyer pages (session 2026-12-11)
Stephen asked for the seller's X handle in card details for outreach, and a buying flow in the marketplace alongside X. Plan agreed
(decisions 2026-12-11): (1) X handles on public pages, (2) Take + Stacks + checkout through orders (buyers don't need to link X; the
X handle is asked at checkout, prefilled when linked; first claim wins, no seller confirm window), (3) read sellers' X posts into
cards, (4) read "take" replies on X every ~5 minutes during live sales within the daily budget. **Step 1 is built:**
- **Migration `20261230120000_x_stacks_handles.sql`** (after Phase 2; re-runnable; check query returns 2): `_xs_seller_x(seller)`
  (not public): the verified, unrevoked X account as `{handle, user_id, url, dm_url}` (`dm_url` =
  `https://x.com/messages/compose?recipient_id=<x_user_id>`). `_xs_seller_brief()` adds `x`, so `get_stack_event()` sellers carry it.
  `get_seller_x_accounts(handles[])` (anon; max 50): `{handle: x}` for linked sellers only. Only what the seller made public by
  linking; nothing about payments.
- **Buyer site:** card page: "Message @handle on X" (prefilled with the card and its link) in How to buy and a "Dealer on X" row in
  the details; storefront: "Message on X" + "@handle on X" next to WhatsApp / Instagram; hub: @handle under each dealer tile, and
  the dealer box has "@handle on X" / "Message on X". A failed lookup never breaks a page. X's DM link only opens a chat when the
  dealer accepts messages from people they don't follow.
- **MCP:** `get_event` dealers include `x` (described in the tool).
- **Tests:** `x-stacks-events.test.sh` 43–47 (47 now), `buyer/test/site.e2e.mjs` +5 (iPhone 13, Pixel 7, Desktop Chrome), `x-stacks-mcp.test.mjs` 11.
- **Preview gotcha:** the main site's `_redirects` proxies `/e/*` to buyer **production**, so on a main-site deploy preview the sale page
  404s until the buyer site is deployed from main; test on `deploy-preview-<PR>--cardshow-buyer.netlify.app/e/<slug>`.

### Take and Stacks (step 2, session 2026-12-14)
Decisions (Stephen, 2026-12-11): buyers don't need to link X (the X handle is asked at Take, optional, prefilled when known); first
take wins, no seller confirm window; reply takes on X come later (Phase 7).
- **Migration `20261231120000_x_stacks_take.sql`** (after the handles and orders migrations; re-runnable; check query returns 9):
  - `listing_reservations.reason` gains `take` and `stack`. Trigger `listing_reservations_stack_guard`: a `hold` / `buy_now` reservation on a
    card in a live sale raises `in_live_sale` (Take replaces them; the buyer UI hides those buttons anyway). Offers still work.
  - `stack_events.max_takes_per_buyer` (50). `orders`: cards cap 1–100 (was 20), `source` (`buy_now` / `x_stack`), `stack_id`,
    `buyer_x_handle`, `payment_fee_cents` / `payment_fee_pct` (the seller's PayPal G&S fee, shown to the buyer, not in `total_cents`).
    `_order_json` adds those plus `event`.
  - `stacks` (one open per sale + seller + buyer; buyer name/contact/X handle, ship_to, status open / invoiced / cancelled, order_id,
    invoice_requested_at), `stack_items` (listing, reservation, price at take, held / released / invoiced), `stack_notices` (service only).
    Parties read their own rows.
  - `take_listing(listing, name, contact, x_handle)`: card must be in a live sale (`_stack_live_event`: published, started, not ended,
    seller joined), active, unflagged, priced, not own. The card row is locked, so the second buyer gets `taken`. Caps: per-sale takes,
    the seller's `max_cards_per_stack`. A seller with `takes_beat_offers` off refuses while an offer is open (`offer_pending`); otherwise
    the take closes the card's open offers (`_offer_close_cards`, reason `taken`, offerers emailed). The reservation lasts until the sale
    ends plus `grace_hours`. X handle cleaned (`@`, x.com/ links), bad → `bad_x_handle`.
  - `release_stack_item(item)` (buyer or seller, open stacks only), `request_stack_invoice(stack, ship_to)` (buyer: "Send me my total",
    optional US address; once invoiced it adds the address to the order), `send_stack_invoice(stack, shipping_cents?)` (seller):
    takes whose card sold at the table drop off; shipping from the house rules (`_stack_shipping_cents`: free over `free_over_cents`,
    else the first tier that fits the card count) unless typed, else `shipping_required`; the takes become one `stack` reservation and
    an order already `awaiting_payment` (pay within `pay_within_hours`, default 48), so the buyer's order email ('confirmed') carries
    the payment links at once. From there it's a normal order: mark paid (sold, `sold_channel 'cardshow'`), shipped.
  - `my_stacks()`, `dealer_stacks()` (with buyer contact), public `listing_take_state(ids)` (sale, claim word, taken, `mine` for the
    taker), `expire_stacks()` (service role, 5-minute job after the hold sweep: takes whose reservation ended come off, empty stacks close),
    `stack_notices_due` / `stack_notice_sent` / `stack_party`.
- **Emails** (`netlify/lib/stack-notices.js`, Hold templates): seller: a buyer took a card (with their X handle), ready to pay, let go.
  Buyer: a card came off your stack, stack empty. The invoice is the order's `confirmed` email, worded as "Your stack total from #tag"
  with the G&S fee and an address reminder (`order-notices.js`). Sent at once by `stack-notify-now` and by the 5-minute job.
- **Buyer site:** card page (`/c/…`): while the card is in a live sale, **Take · $X** replaces Buy now and Hold (server reads
  `listing_take_state`; the browser re-reads it, since pages are cached a minute). Form: name, contact, X handle (remembered on the
  device, or the seller's own linked X). After: "✓ In your stack" with the stack total, **Tell @seller on X** (an X post with the claim
  word, card, link, @seller, #tag), See your stack, Let it go. Taken by someone else: "Taken". `/account` → **Your stacks** (hidden when
  empty): sale, seller + X, cards with Let it go, total + shipping estimate, G&S note, US address + **Send me my total**. The invoice
  shows under Your orders as "Your stack total from #tag" with pay links.
- **Seller app** (`js/x-stack-stacks.js`, behind `xsEnabled()`): Home **Stacks** card under the live-sale card (buyers, cards, total, who
  asked for their total) → **Stacks** dialog: per buyer the X handle, contact, address, cards (Let it go), shipping (from the rules,
  editable), **Send invoice**, **Reply on X** (a post to the buyer). Invoiced stacks show the order status and Open in Orders.
- **Tests:** `x-stacks-take.test.sh` (47 SQL checks), `stack-notices.test.mjs` (14), `x-stack-events.e2e.mjs` +11 Stacks checks,
  `buyer/test/site.e2e.mjs` +20 Take/Stacks checks (iPhone 13, Pixel 7, Desktop Chrome). A two-session race wasn't run; first take wins
  rests on the row lock (`for update`), checked one after the other.
- **Not built:** reply takes on X (Phase 7), Take on hub tiles (tap the card), combining stacks across sales, a seller confirm step.

### Phase 3 — getting posts in from X (session 2026-12-14)
**Migration `20270101120000_x_stacks_collector.sql`** (after the take migration and the Instagram review migration; re-runnable; check query returns 8):
- `listing_imports.x_post_id` (unique): one import per X post, whether the collector or the seller brought it in.
- Cursors: `stack_event_sellers.x_since_id` / `x_checked_at` (hashtag search per seller), `x_threads` (event, conversation, seller,
  root import, since_id; a seller reads their own rows, the platform owner all). `x_collector_runs` (one row per run with reads, cost,
  imports, skipped counts, why it stopped; platform owner reads; kept 30 days).
- Photo caps for X imports: 300 a day per seller, 3,000 for the platform (`x_import_dealer_daily_images`, `x_import_platform_daily_images`;
  counted over every import that day). Over the cap an import waits for the next day, like Instagram.
- Service role: `x_collector_targets_service()` (published sales from a day before the start to an hour after the end, with joined sellers
  that have a connected X account and their cursors, and the followed threads), `x_imported_ids_service(ids)`,
  `x_import_create_service(p)` (author must be the seller's connected X account and the seller in the sale; a thread reply needs a followed
  thread of that seller; a hashtag post that starts its own thread starts following it; post label "Stack #16" from the text; link cleaned to
  `https://x.com/<user>/status/<id>`; text up to 10,000 characters), `x_cursor_update_service(p)` (only forward, ids compared as numbers),
  `x_collector_log_service(p)`, `x_budget_alert_claim_service()` (true once a day).
- Dealer: `x_import_upload(import_id, caption, permalink, images, event_slug)`: source `upload`, link optional (an X post link, refused if that
  post is already imported), sale optional (must be joined, published, not over). Same photo-folder checks as `ig_import_upload`.
- `ig_import_auto_list_ok_service()` now returns false for X imports and "From X" uploads (Phase 4 adds X's own rules).

**Collector** (`x-stack-collector.js`, every 15 minutes): per sale, `(#tag OR #tag2) (from:a OR from:b …) has:media -is:retweet`, split to stay
within 512 characters. Sellers with a cursor share queries using the oldest cursor (`since_id`); sellers without one get their own query from
the start of the window (`start_time`), so a new seller doesn't make everyone's posts come back and cost again. Then each seller's followed
threads: `(conversation_id:1 OR …) from:seller has:media -is:retweet`. Up to 5 pages a query. Posts are checked again in code (author is a joined
seller, inside the window, has the hashtag, not a repost, has a photo); posts already imported are skipped before downloading. Photos: large size
for photos, the preview for videos, only from `*.twimg.com`, at most 4, through `photo-fetch.js`, into `card-captures/<seller>/imports/<import>/`.
Long posts use `note_tweet`. A cursor moves only when its query was read to the end and every new post was stored, so a failed download is retried
next run. The import job (`ig-listing-import-background`) is started once when anything was imported; the job, the sweep and `ig-import-now` now run
when either `IG_LISTINGS_ENABLED` or `X_LISTINGS_ENABLED` is true (`L.readerEnabled()`). Cards are read the Instagram way until Phase 4.
**Budget:** every request is counted in `x_api_usage`; before each one the remaining budget is checked (fewer results asked for near the end);
at the budget the run stops (`stopped 'budget'`) and one alert email goes out that day. X refusing the token → `stopped 'x_auth'`; rate limit →
`'rate_limited'`; out of time → `'time'` (the rest next run). No user tokens, no posting, nothing written to sales.
**Not checked live:** X's search answers (512-character limit, `conversation_id:` on pay-per-use, whether expanded media count as reads). The
first run against the real API should be done by hand with Check X now and the X console open.

**App:**
- Admin → 🧵 Stack sales → **Reading posts from X** (`#xcAdminBox`, `xcAdminLoad()` in `js/x-stack-events.js`): switch warnings, today's cost vs
  budget, the last run, per live sale how many sellers are read and threads followed and posts imported, **Check X now** (`x-stack-admin`
  action `collect`, ~7s budget; scheduled functions don't run on previews).
- Import screen gains **Instagram / X** (`#/s/import/x?event=<slug>`; `igImportPreset()`): title "Add cards from an X post", Post text (10,000),
  an x.com / twitter.com status link, the stack sale picker (joined sales not over; the only one is picked), no "List when ready". Saved through
  the same outbox op with `x: true` → `x_import_upload`. The recent list says "Stack sale post · Stack #16", "Stack sale thread" or "From X",
  with View on X. The import route is valid when either switch is on.
- Home's live-sale card and Profile → Stack sales: "Your posts with #tag on X, and your replies in their threads, come in for you to review" and
  **Add a post by hand** (`xeAddPost()`).

**Tests:** `x-stacks-collector.test.sh` (28 SQL checks), `x-stack-collector.test.mjs` (28: query building and the 512 limit, photo links,
first run / cursors / thread replies / nothing twice / retweets / non-joined / outside the window, failed download retried, budget stop + one
alert, fewer results near the budget, token refused, switches, admin), `x-stack-events.e2e.mjs` +17 (admin box, Check X now, Add a post by hand,
X form, link check, save, recent list, switch back; iPhone 13, Pixel 7, Desktop Chrome). Instagram suites (reader, intake, review, verify, sync,
add, import and review e2e) and `seller-v2.e2e.mjs` unchanged.

**To try it:** run the migration; set `X_BEARER_TOKEN` (X developer console → the app → Keys and tokens → Bearer token) and `X_LISTINGS_ENABLED=true`
(and optionally `X_DAILY_BUDGET_USD`) for the deploy; publish a sale that's live now, join it from a seller account with X connected, post a photo
with the hashtag on X, then Admin → Stack sales → Check X now. The post appears in the seller's import list and then the review inbox.

**Not built here:** reading cards and captions the X way (numbered lists, "L to R", PWE/BMWT, sold markers, house rules: Phase 4); a post with no
cards is still marked failed (Phase 4 ignores it quietly); a seller who changed their X username isn't found by `from:` until they reconnect X.

### Phase 4 — X posts into listings, and B/S/T threads (session 2026-12-14)
Built from the spec's Phase 4 plus section 12 of `docs/x-stacks-phase0.md` (B/S/T threads, approved 2026-12-14). Decisions (Stephen,
2026-12-14): cards offered only for trade stay off the marketplace; "looking for" posts are ignored; the thread page doesn't show a sponsor;
the list of hosts whose weekly threads are followed automatically is still being researched (not built).

**Migration `20270102120000_x_stacks_listing.sql`** (after Phase 3; re-runnable; check query returns 7):
- `stack_events`: `kind` ('stack' | 'bst_thread'), `root_post_id` (unique; threads only), `host_x_username`, `host_x_user_id` (never in public
  JSON), `series_key`, `last_activity_at`. Threads need no hashtag (a stack sale still needs 1–5). The event guard keeps an empty list empty and
  stops a host changing kind or root. `_xs_event_json` adds `kind`, `thread_url`, `series_key`, the host's X link.
- `_stack_live_event()` only returns stack sales, so **Take never applies in threads** (`listing_take_state` and the hold guard follow).
- Threads: `x_bst_thread_save(p)` (platform owner: link or id, name, series, hashtags; starts when the root was posted (from the X id,
  `_xs_post_time()`), ends at most 7 days later; `thread_exists` / `bad_field`). `x_bst_thread_add(link)` (seller with X connected: joins the
  thread, creating it live, named "@host B/S/T thread", when CardShow doesn't follow it yet; `bad_link`, `thread_too_old`).
- Opt-in: `dealer_social_accounts.x_bst_opt_in` + `x_set_bst_opt_in(on)` ("Read my posts in the B/S/T threads CardShow follows").
- Collector: `x_collector_targets_service()` also returns live threads before their end and posted in within `x_bst_quiet_days` (3), with
  sellers = everyone opted in plus those who joined, each with `quote_since_id` / `reply_since_id` (`x_bst_cursors`, service only;
  `x_cursor_update_service` takes `bst: [{event_id, seller_id, kind, since_id}]`). `x_import_create_service` takes sources `x_bst_quote`
  (must quote the root: `quoted_id`) and `x_bst_reply` (conversation = root), never the root itself; the seller's first post joins them to the
  thread and moves `last_activity_at`.
- `inventory.open_to_trade`; trigger `listing_import_items_trade_flag` sets it for cards whose `caption_notes.intent` is trade / sale_or_trade
  once added, and sets `inventory.source = 'x'` on cards added from X posts where the column allows it (silently skipped otherwise).
- `ig_import_list_items` for X imports (`source x_*`, `event_id` or `x_post_id`): offers = the post's OBO / firm, else the seller's stack sale
  rules, else the dealer's default; shipping = free when the post says shipped, else the rules' first tier, else the dealer's flat price; a
  card only for trade → not listed (`trade_only`); listed cards go into the sale or thread (`stack_event_listings`) while it's on and the seller
  is in it. Instagram imports unchanged.
- Auto-list for X (`ig_import_auto_list_ok_service`): read from X (not an upload), `marketplace_settings.x_auto_list_enabled`, the seller's
  `stack_event_sellers.auto_list` for that live sale or thread (`stack_event_set_auto_list(slug, on)`, refused `not_available` while the switch
  is off), and the post not marked `caption_read.no_auto_list`. `my_stack_events()` adds `auto_list_available`, `kind`, `my_auto_list`;
  threads show only when the seller is in them and `can_join` is false for them.
- `ig_review_imports` adds `post_label` and `event {slug, name, kind, url}`. `x_house_rules_service(seller)` for the job.

**Reader** (`netlify/lib/x-post-reader.js`, used by `ig-listing-import-background.js` when `isXImport(imp)`):
- Same photo read; for X, Claude first, then CardSight only when a card is graded or the post prices something at $50+
  (`captionMaxCents()`: "$12", "12 shipped"; print runs and grades don't count).
- `readXCaption()` (prompt `X_CAPTION_PROMPT`, JSON schema): intent listing / sale / want / other, `default_card_intent`, per card price,
  `position_label` ("1", "B2"), intent sale / trade / sale_or_trade / want, sold (SOLD, taken, claimed, SPF, ❌); each price, lots, offers,
  shipping + `shipping_text`, `promo`, `take_rule_text`, `holder_note`, pickup. Post text up to 4,000 characters; treated as data.
- `applyXCaption()` (on top of `applyCaption`): `caption_notes.intent` / `position`; "looking for" cards dropped; photo price ≠ post price →
  post price kept, card `needs_look` ("The photo and the post give different prices", `caption_notes.price_conflict`); a promo or a conflict
  sets `caption_read.no_auto_list`. `caption_read` also keeps `shipping_text`, `rules_shipping` (the seller's tiers, for review), `promo`,
  `holder_note`, `trade_only`, `wants_dropped`.
- Job: an X post with no cards, a "looking for" post, or only "looking for" cards ends **ignored** (not failed). SOLD posts as before.
- `netlify/lib/ig-auto-list.js`: X posts use `X_AUTO_LIST_ENABLED` (+ `MARKETPLACE_ENABLED`); trade-only cards never auto-list; the summary
  email says "from your X post".

**Collector** (`x-stack-collector.js`, `x-search.js` `bstQueries()` / `quotedId()`): per thread, `quotes_of_tweet_id:<root> (from:a OR …)
has:media -is:retweet` and `conversation_id:<root> (from:a OR …) has:media -is:retweet`, sellers with a cursor sharing queries (oldest
cursor), others from the thread's start (at most 7 days back). Kept only when the author is one of the sellers, a quote really quotes the root,
a reply is in its conversation, not the root, and posted between the thread's start and end. Summary counts `bst_imports`.
**Not checked live:** whether pay-per-use search accepts `quotes_of_tweet_id:` (the docs list it for the standard tier); the first live run
should be done with Check X now and the X console open.

**App:**
- Review inbox (`js/ig-review.js`): title "Cards from your posts"; X posts get an X badge and "Stack sale post · Stack #16 · THF Stack 26" (or
  "B/S/T thread quote / reply"), View on X, Open the sale / thread page, "Post says shipping: … Your stack sale rules are used: …", the summary
  counts trade-only cards, left-out "looking for" cards, price mismatches and a deal in the post; card lines show "card A1 · for trade only",
  "photo says $9, post says $12", "price from the post"; a trade-only card says "For trade only: added to your inventory, not listed".
- Profile → X stack sales (`js/x-stack-events.js`): sales and threads in one list (threads tagged "B/S/T thread", View the thread on X, Add a
  post by hand, Leave; no Join / Add cards); "List my cards from this sale automatically" per joined live sale or thread when the switch is on;
  **B/S/T threads**: the opt-in box and "Paste a thread link" + Add thread.
- Admin → Stack sales: **+ New B/S/T thread** (link, name, series, hashtags); thread rows tagged, Edit / End now through `x_bst_thread_save`,
  "Thread on X" instead of Copy join link.
- Buyer `/e/<slug>` for a thread: "Cards dealers posted in this buy / sell / trade thread on X…", See the thread on X; no claim word, no
  seller join link. Search, storefront chips and the hub grid work as for stack sales (cards are in `stack_event_listings`).

**Tests:** `x-stacks-listing.test.sh` (35 SQL checks), `x-stacks-listing.test.mjs` (25: reader rules, the job's X path, auto-list rules,
thread reading), `x-stack-events.e2e.mjs` +12 Phase 4 checks, `ig-review.e2e.mjs` +6 X post checks (iPhone 13, Pixel 7, Desktop Chrome),
`buyer/test/site.e2e.mjs` +1 thread page check (all three devices). Unchanged: x-stacks-collector/take/events SQL, ig-reader, ig-review,
ig-add, ig-intake, ig-sync, x-stack-collector, x-stacks / ig-import e2e. Not run: the Instagram SQL suites with this migration loaded
(their `ig_import_list_items` path is covered by check 21).

**Not built here:** weekly thread finding for trusted hosts (waiting on Stephen's list), house rules suggested from an X bio, the sponsor on
the thread page (decided off), a "wants" feature, trade-only cards on the marketplace (decided off), Take in threads (by design).

### Phase 5 — paying, shipping, the seller's record, the host view (session 2026-12-15)
Most of the spec's Phase 5 (Take, Stacks, invoice → order, mark paid, ship) was built in step 2 ("Take and Stacks" above). This closes the rest.
**Migration `20270103120000_x_stacks_invoices.sql`** (after Phase 4; re-runnable; check query returns 6):
- `orders`: `buyer_paid_at`, `buyer_paid_how` ('ff' | 'gs'), `buyer_paid_method`, `buyer_paid_cents`, `ship_photo_path`. `order_events` kind `buyer_paid`;
  `stack_notices` kind `take_confirmed`. Settings `stack_overdue_days` (7), `stack_record_min` (5).
- **"I paid"** `order_buyer_paid(order, how, method)` (buyer, invoice still open): amount = total, plus the seller's G&S fee for 'gs'; can be changed;
  the seller is emailed once. Nothing is sold until the seller taps Mark paid (`mark_order_paid`, unchanged).
- **Overdue:** a stack invoice (`source 'x_stack'`) no longer expires at `pay_by`. It reads `overdue: true` and the seller can **Release the cards**
  (`dealer_cancel_order(order, 'not_paid')`: back on sale, buyer emailed). After `pay_by` + 7 days it expires on its own (`_order_status`,
  `expire_orders`). Trigger `listing_reservations_stack_extend` adds those days to every 'stack' reservation so the 5-minute sweep doesn't free
  the cards first (invoices already out were extended by the migration). Buy now orders are unchanged.
- **Package photo** `set_order_ship_photo(order, path)` (seller, paid/shipped): path must be `<seller>/ship/<order>/<file>` in `card-captures` and
  uploaded already. `order_ship_photo_service(order, user)` (service role) gives the path to that order's buyer or seller only; the buyer gets a
  10-minute signed link from `netlify/functions/order-ship-photo.js` (assistant tokens refused). `_order_json` says only `has_ship_photo`.
  Tracking was already required by `ship_order`.
- **Stage** `_stack_stage()`: open → invoiced → paid → shipped → delivered (or cancelled), in `_stack_json` (`stage`) with the order's payment,
  overdue, tracking and photo fields.
- **Seller record** `get_seller_stack_records(handles[])` (anon): per seller with 5+ shipped stack orders, `{shipped, tracked, usual_days}` (median
  paid → shipped, rounded). Shown on the hub (dealer tile "24 of 24 shipped with tracking", dealer box) and the storefront ("Shipped with tracking:
  24 of 24 · Usual time to ship: 2 days"); `recordLines()` in `buyer/src/lib/events.js`.
- **Host view** `stack_event_host_report(slug)` (platform owner or `host_seller_id`): buyers by name and X handle (never contact or email) with paid
  total, cards and paid stacks; sellers with takes, paid stacks, paid total, shipped; totals. "Paid" = marked paid by the seller.
- **Take confirmation:** trigger `stack_items_take_notice` queues `take_confirmed` to the buyer. `stack_notices_due` adds `notice_at`.

**Emails:** `netlify/lib/stack-notices.js` batches takes: one email per stack and side once no take has come in for 10 minutes (`DIGEST_MS`):
seller "Bo took 3 cards" with the list, buyer "You took 3 cards from Dealer A" (held until the sale ends, how to get the total). Takes let go
before then are left out. `order-notices.js`: seller "Bo says they paid $61.80 with PayPal (Goods & Services)"; for stacks, buyer emails for paid,
shipped (tracking, photo note) and released for no payment.

**Buyer site:** `/account` → Your orders: a stack invoice shows the cards, shipping, **Friends & Family / Goods & Services** with both totals, each
payment handle with **Copy** and a pay link carrying the chosen amount, the seller's note, an overdue warning, and **I paid** (which app, from the
seller's methods). Shipped orders with a photo get **See the package photo**. Your stacks says the stage (`stackStageText()`). Tiles on the hub, and
on storefronts for cards held in a live sale (`listing_take_state`), say **Taken** instead of On hold (`ListingTile` prop `taken`).

**Seller app** (`js/x-stack-stacks.js`): after the invoice the Stacks row shows the stage chip; invoiced: total (and with G&S), what the buyer says
they paid, Paid with (prefilled) + **Mark paid**, **Release the cards** when overdue; paid: carrier, tracking (required), optional package photo
(resized, uploaded to the seller's folder) + **Mark shipped**; shipped / delivered / released lines. Home's Stacks card also shows "N waiting for
payment · N to ship" when nothing is open. Home "Needs you" (`xkNeedsRows()`, hooked into `_ss2RenderNeeds`): buyers who say they paid, buyers
asking for their total, new takes since the seller last opened Stacks (`xkSeen:<handle>`), invoices past pay-by, and stacks to ship (only with the
marketplace switch off; otherwise the Orders row counts them). **Host view** (`xeHostView()` in `js/x-stack-events.js`): Admin → Stack sales
rows, and Profile → Stack sales for the sale's host.

**Tests:** `x-stacks-invoices.test.sh` (35 SQL checks + a two-session race: two Takes at once, the first wins), `x-stacks-invoices.test.mjs` (19:
batching, emails, the photo link), `x-stack-events.e2e.mjs` +18 P5 checks, `buyer/test/site.e2e.mjs` +7 (invoice, I paid, photo, records), all on
iPhone 13, Pixel 7, Desktop Chrome. `x-stacks-take.test.sh` passes 47/47 with this migration loaded too; `stack-notices.test.mjs` updated (the
take email lists the new takes).

**Not built:** "I paid" for Buy now orders in the UI (the function accepts any open order), reminders to pay before the deadline, a buyer-facing
copy of the host view, and Phase 6 (event end, deleted posts).

### Phase 6 — keeping it in sync (session 2026-12-16)
**Migration `20270104120000_x_stacks_sync.sql`** (after Phase 5 and `20261225120000_ig_listings_sync.sql`; re-runnable; check query returns 4):
- **Deleted posts:** `x_sync_due_service(limit)` (service role): X imports with cards on CardShow (`_ig_sync_cards`), in a sale that has started and isn't past
  its end + grace hours, not known deleted, not checked in 20 hours. `x_sync_checked_service(ids)` marks them checked. A deleted post goes through the
  Instagram Phase 6 function `ig_sync_post_deleted_service()`: active (untaken) listings delisted (reason `source_deleted`), cards kept, a `post_deleted`
  notice with Re-list; taken (reserved) cards stay with their buyer. `ig_sync_notices()` now returns the import's `source`.
- **Sold elsewhere:** nothing new; a sold card isn't a public listing, so it leaves the hub, its count and the sale's search at once (tested).
- **After-sale setting:** `seller_house_rules.after_sale` ('keep' default | 'take_down'), set by `set_after_sale(value)` (`rules_needed` without stack sale
  rules); `my_house_rules()` returns it. Not part of the public rules.
- **Sale end:** `stack_events_end_service()` (service role), once per stack sale (`stack_events.end_processed_at`) after `ends_at` or End now, for sales that
  ended in the last 30 days: sellers with 'take_down' get their untaken sale listings delisted (reason `event_ended`); every open stack with held cards gets
  one `end_reminder` stack notice to each side (unique index per stack and side). Takes stay held through the grace hours as before. Threads are skipped.

**Jobs:** `netlify/functions/x-stack-source-check.js` (daily 11:47 UTC; needs `X_LISTINGS_ENABLED=true`, `X_BEARER_TOKEN`): `GET /2/tweets?ids=` 100 at a time
(`lookupPosts()` in `x-search.js`); X's "Not Found" error = deleted, other errors (protected, suspended) = unknown, left for the next day. Each post X returns
counts in `x_api_usage` ($0.005); stops at the daily budget, on a refused token (`x_auth`) or rate limit. `expire-listing-reservations.js` runs
`stack_events_end_service()` before `expire_stacks()`.
**Emails** (`stack-notices.js`): `end_reminder` to the buyer ("#tag has ended: your stack from Dealer A", how to get the total, held until end + grace); to the
seller one email per sale listing every buyer still waiting ("#tag ended: send 2 invoices"). Skipped (marked sent) when the stack was invoiced since.
**App:** Stack sale rules dialog → "When a sale ends · Cards nobody took: Stay for sale on my storefront / Come off sale" (saved with `set_after_sale` after the
rules). Home → Needs you: "The sale ended: N stacks need an invoice" (open stacks of ended sales nobody asked about). X post notices say "Your X post was deleted…",
"View on X", "Updates from your X posts" (`js/ig-sync.js`, platform from `source`).
**Buyer site:** `/e/<slug>` of an ended stack sale: "Sale ended · see what's left (N cards still for sale)" linking to the grid (`#evCards`), "Claims are closed…".
**Tests:** `x-stacks-sync.test.sh` (28 SQL checks), `x-stacks-sync.test.mjs` (19: lookup, daily check, budget, token, 5-minute job order, reminder emails),
`x-stack-events.e2e.mjs` +9 P6 checks, `buyer/test/site.e2e.mjs` +1 (all on iPhone 13, Pixel 7, Desktop Chrome). Unchanged: Phase 5 SQL (36) and node, collector,
listing, ig-sync SQL / node / e2e.
**Not checked live:** X's lookup answer for a deleted post (built from X's documented "resource-not-found" error), and the daily job on a real sale.
**Not built:** the optional "Sold out, see what's left" reply on X (v1 never posts), Phase 7 (reply takes, invites, host self-serve).

### Claimed on X (session 2026-12-18)
Built before the pilot instead of Phase 7's reply reading (Stephen, 2026-12-18): a seller records by hand that someone claimed
cards in an X reply, so the card can't also be taken on CardShow and the X claimer can be invoiced through CardShow.
**Migration `20270105120000_x_stacks_claims.sql`** (after Phase 6; re-runnable; check query returns 4):
- `listing_reservations.buyer_id` and `stacks.buyer_id` may be null (a claim for someone with no CardShow account yet); reason `x_claim`.
  `stacks.claim_code` (16 characters, unique; **not readable from the table**: column grants leave it out) and `claimed_at`;
  `stacks_one_open_unlinked` (one open stack per sale + seller + X handle with no buyer). `stack_items.source` 'take' | 'x_claim'.
- `stack_claim_on_x(listing_ids, x_handle)` (seller, ≤20 cards): the handle is matched to a **verified, unrevoked** X account
  (`dealer_social_accounts`); found → that account's stack (merged with their takes), else a stack with no buyer and a claim
  code. Each card must be the seller's, in a live sale (one sale per call), active and priced; skipped with a reason otherwise
  (`taken` + `by`). The hold lasts until the sale's end + grace hours (`x_claim` reservation, actor dealer); open offers on the
  card close as `taken`. Refuses the seller's own X handle (`own_handle`), bad handles. Returns `claim_url` `/k/<code>` when unlinked.
- `stack_claim_preview(code)` (anyone with the link): the stack as the buyer sees it, no buyer name. `stack_claim_attach(code,
  name, contact)` (signed in): the reservations and cards move to the buyer; if they already have an open stack from that seller
  in that sale the cards join it (`merged`), the code is cleared (works once). Refused: `own_stack`, `already_linked`, `closed`.
- No buyer emails while a stack has no buyer (`_stack_notice` skips them); no take-confirmation email for claims. `send_stack_invoice`
  → `buyer_not_linked` (+ claim_url) until the buyer adds it. The seller can still Let it go; at the end the seller gets the reminder.
- **Null-safe fixes:** `release_stack_item` and `request_stack_invoice` compared ids with `NOT IN` / `<>`, which a null buyer id would
  have skipped (a stranger could act on an unlinked stack). Now `is distinct from`.
- `dealer_stacks()` adds `buyer_linked`, `claim_url`, `x_claims`. The host view counts unlinked buyers by X handle, leaves out empty
  (merged) stacks, and adds `totals.x_claims`.

**Seller app** (`js/x-stack-stacks.js`, `xkOpenClaim()`): **Record a claim from X** on Home's live-sale card and in the Stacks dialog
(while a joined sale is live): the seller's cards in that sale (taken ones greyed out), search, their X handle, **Hold for them**. After:
held count, what was skipped and why, and for an unlinked buyer the claim link with Copy link and **Reply on X** (a prefilled post with
the link and the hashtag); a linked buyer is told it's already theirs. Stacks marks an unlinked stack "Claimed on X · waiting for @x to
open their link" with Copy link / Reply on X; Send invoice explains why it can't yet. Ended-sale "needs an invoice" rows leave unlinked stacks out.
**Buyer site:** `/k/<code>` (`buyer/src/pages/k/[code].astro`, proxied in `_redirects`, closed in robots.txt, not cached): the held
cards, dealer, sale, total, when the hold ends; signed out → Sign in (back here); signed in → name + contact (prefilled) → **Add to my
account** → Your stacks. Used / wrong links explain themselves.
**Pilot plan:** section 7 now describes the button; the measuring SQL counts takes vs recorded X claims and claim links not opened.
Decided 2026-12-18: sellers record an X claim only when they want CardShow to invoice it; a claim they settle themselves
means taking the card off sale. So recorded claims undercount X claims; the seller questions ask for the rest.
**Tests:** `x-stacks-claims.test.sh` (24 SQL checks), x-stacks-sync (28) and x-stacks-invoices (36) unchanged with it loaded,
`x-stack-events.e2e.mjs` +15 claim checks, `buyer/test/site.e2e.mjs` +8 claim-link checks + robots (iPhone 13, Pixel 7, Desktop Chrome).
**Not built:** reading claims from X replies (Phase 7); a claim made for the wrong handle can't be moved (Let it go and record again).

## Dealer storefront (session 2026-12-09)
Every seller has a public page of their listed cards at **getcardshow.com/d/<handle>** (the buyer site's storefront,
already proxied by `_redirects`). Stephen's choices (2026-12-09): the link lives on a Marketplace page card; the page adds
the shows the dealer is at, a short bio + contact buttons, and a logo.
- **Migration `20261226120000_dealer_storefront.sql`** (after sellers security, show pages, CSF; re-runnable; check query
  returns 4): `sellers.store_bio` (≤200, CHECK) and `store_logo_path` (CHECK: `<own id>/<file>`), granted to anon and
  authenticated (sellers security revoked table-wide SELECT). Public bucket `store-logos`: public read; signed-in users
  insert/update/delete only in their own folder (`storage.foldername(name)[1] = auth.uid()`).
  `get_dealer_storefront(handle)` now reads the row with `to_jsonb` (never email) and adds `bio`, `logo_path`, `whatsapp`
  (digits), Instagram without @, and `shows`: up to 10 joined shows that are listed, not merged, not taken off the CSF feed and
  not over, soonest first, each with venue/city/state, `table_number`, `cards` (the dealer's public listings published to
  it), `url` `/s/<key>` and the CSF credit fields (`_show_feed`).
- **App (`js/storefront.js`, sf*):** Profile → **Your storefront** (`#sfProfileSection`, inserted after the Instagram field by
  `sfOpenInProfile()` from `openProfile()`): the link, Short bio with a character count (saved by `saveProfile()` via
  `sfSaveBio()`, only when changed), Logo: Add / Replace / Remove. A picked image is resized to 600px (PNG stays PNG, else JPEG),
  uploaded to `store-logos/<uid>/logo-<time>.<ext>`, then saved on the row; the old file is deleted. Before the migration the
  section says "Bio and logo are being set up". `sfReset()` on sign-out. The WhatsApp hint in Profile now says it's shown on
  listings and the storefront (it already was, on listing pages).
- **Marketplace page** (seller shell, marketplace switch): **Your storefront** card (`#ss2MkStore`, `ss2RenderStorefront()`)
  above "Decide what to list": the link, N cards for sale, Copy link (clipboard, else `showUrlPrompt`), Share (Web Share API,
  when available), Open, **QR code** (a branded PNG via `_downloadBrandedQrPng`, `cardshow-storefront-<handle>.png`), Bio & logo
  (opens Profile). Says the page is empty when nothing is listed. On localhost the link uses the local origin (like show links).
- **Buyer site `/d/<handle>`:** logo (96px, 72 on phones; `logoUrl()` in `format.js` only accepts `<uuid>/<file>` paths), bio,
  **Message on WhatsApp** (prefilled with the storefront link) and Instagram buttons, and **Find me at**: show cards with dates
  (· Today), venue, "Table 12" (or "Table to be announced"), cards at the show, link to the show page, CSF credit.
- **Tests:** `dealer-storefront.test.sh` (15 SQL checks: own bio/logo, 200 limit, another seller's folder/path refused, other
  row untouched, storage own folder, storefront JSON, shows filter + order, table/slug/count, no email, empty dealer, unknown,
  anon column reads, email still hidden), `buyer/test/site.e2e.mjs` (+4), `seller-v2-market.e2e.mjs` (+10: card, Open, QR
  download, 44px, Profile section, bio count, logo upload, bio save). The shared mock now returns rows from `update()` like
  Supabase does.
- **Not built:** a custom storefront name (the handle is the link; handles can't change), a Profile/Table QR placement of the
  link, a banner separate from the logo, storefront visit counts.

## Seller MCP server (Phases 1–4 built, sessions 2026-11-26 and 2026-11-30)

A signed-in dealer manages their own inventory from any MCP assistant (Claude, Meta Muse, Instinct…). Spec: "Extend the
CardShow MCP server" (given in chat, 2026-11-26), three phases, each stopped for review. **All three are built:** Phase 1
(read-only seller tools), Phase 2 (single writes with preview + confirm, idempotent `record_sale`; merged in PR #108) and
Phase 3 (bulk repricing, cards from photos as a background job, offers; see below). **Phase 4** (trades, buys, Snap & Log
captures, show reports) was added 2026-11-30 from its own spec; see "Phase 4" below.

Decisions (Stephen, 2026-11-26): Supabase Auth's OAuth 2.1 server for sign-in; seller tools on their own URL
`/mcp/seller` (public `/mcp` unchanged); photo adds as a background job; price suggestions only say "No comp yet" (no
fresh Card Hedge lookups for drafts).

**Sign-in (OAuth):**
- Supabase Auth's OAuth server (dashboard → Authentication → OAuth Server: enable, dynamic client registration on,
  Authorization path `/oauth/consent`). It issues normal Supabase JWTs with a `client_id` claim, so every query runs
  as the dealer under RLS. The MCP server never uses the service key for dealer data.
- `/mcp/seller` without a token → 401 + `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp/seller"`.
  That metadata (`oauth-protected-resource.js`, host-relative so previews work) names `${SUPABASE_URL}/auth/v1` as the
  authorization server. `/.well-known/oauth-authorization-server` relays Supabase's metadata for older clients.
  **No `scopes_supported` / `scope=`**: CardShow's scopes aren't Supabase scopes, and advertising them could make clients
  ask Supabase for scopes it rejects.
- **Scopes live in CardShow**, not Supabase: `oauth-consent.html` lets the dealer pick `inventory:read` (required),
  `inventory:write`, `sales:write` (both off by default; `offers:write` added in Phase 3), stores them with
  `assistant_grant_consent()` **before** `approveAuthorization()`. Every `mcp_*` function calls `_mcp_require(scope)`:
  OAuth token, seller account, an unrevoked grant for that client, the scope.
- App session tokens (no `client_id`) are refused at `/mcp/seller`.
- **Assistant tokens can't go around the tools:** `mcp_pre_request()` (PostgREST `db_pre_request`) refuses any request
  with a `client_id` claim except `/rpc/mcp_*`; a restrictive policy blocks them from Storage; `refuseOAuthClient()`
  wraps every Netlify function that accepts a dealer's sign-in (GTCR, notify-now, admin ones). The consent/revoke
  functions are named `assistant_*` so the hook blocks them for assistant tokens too (they also check).
- **Disconnect** (Profile → Connected assistants): `assistant_revoke_client()` (cuts access at once), then
  `auth.oauth.revokeGrant()` (ends Supabase's consent and refresh tokens). If Supabase still has consent but CardShow's
  grant was revoked, the consent page revokes Supabase's and asks the dealer to start again (no silent re-approval).

**Phase 1 tools** (read-only, all `inventory:read`; money in integer cents plus a dollar string):
`whoami` (`mcp_session`), `list_my_inventory` (text incl. stock codes, player, set, years, grader, grades, raw, status
unsold/available/held/sold/all, show, price range, `missing_fields`, sort, paging ≤100), `get_my_card` (+ GTCR status
from `cert_trust_checks`, sale details; price history isn't stored), `get_price_suggestion` (≤50 cards; comp, low/high,
sales_30d, refreshed_at, suggested price at `target_pct_of_comp` rounded to whole dollars, confidence by sales count;
"No comp yet" otherwise), `list_my_shows`, `sales_summary` (ledger minus undone sales, plus private-show sales from
`dealer_transactions`; trades/buys excluded; sell-through for a show), `stale_inventory` (unsold cards published to ≥N
ended shows — there's no publish history, so cards removed from a show don't count).
- Rows are read with `to_jsonb(row)` so dashboard-made columns a project lacks read as null.
- `inventory` and the ledger are publicly readable, so isolation is the functions' `seller_id = auth.uid()` (from the
  verified JWT), not RLS alone. Tested with two dealers in every tool.
- **Comps are Card Hedge only**: shown when `pricing_card_id` is set and the match is manual, or automatic and within
  1/5–5× the price (same band as the buyer site); range/sales from `card_values` (source `cardhedge`) through the
  owner-only `_mcp_card_values()`. Never `price_cache` / PriceCharting / CardSight.

**Logging + limits:** every tool call → `agent_actions` (`actor_type 'dealer_agent'`, `status 'read'`/`'failed'`,
`client_id`, `client_name`, sanitized `arguments` — keys like token/authorization/secret dropped, long strings cut —
target ids, result count) and the grant's `last_used_at`, with the service key. Reads rate-limited per dealer
(`MCP_SELLER_READS_PER_MINUTE` / `_PER_DAY`). New log columns for Phase 2: `preview`, `result`, `client_request_id`
(unique per owner), `applied_at`, statuses previewed/applied/rejected.

**App:** Profile → Connected assistants (name, scopes, connected, last used, Disconnect; the connector URL) and
Assistant activity (last 100). Behind `ASSISTANTS_UI_LAUNCHED` (off; `?assistants=1`).

**To switch on:** run the migration; check `select rolconfig from pg_roles where rolname='authenticator'`; enable the
OAuth server in Supabase (Authorization path `/oauth/consent`, dynamic registration on); `MCP_SELLER_ENABLED=true`
(deploy previews first); set `ASSISTANTS_UI_LAUNCHED = true`. Then connect from Claude (custom connector
`https://<site>/mcp/seller`) and MCP Inspector.

**Tests:** `mcp-seller.test.sh` (40 SQL checks), `mcp-seller.test.mjs` (17 server checks + 17-step walkthrough against
the real database through a PostgREST-like adapter; `KEEP_DB=1 ./mcp-seller.test.sh` first), `mcp-seller.e2e.mjs`
(consent page + Profile, iPhone 13 + Pixel 7; serves pages from disk, no web server).

**Live (2026-11-26):** PR #107 merged; the migration ran in production (pre-request hook confirmed), Supabase's OAuth server is
on, and Claude connected through `https://getcardshow.com/mcp/seller`. The consent page must be on the Site URL's origin:
Supabase refuses its consent calls from any other origin ("400 validation_failed · unauthorized request origin", seen on a deploy
preview even with the preview in Redirect URLs), so OAuth can only be tested end to end on production.

### Phase 2 — single writes with preview + confirm (session 2026-11-26)
Decisions (Stephen, 2026-11-26): trades stay out of `record_sale` for now (they're logged in the app; **assistants will need
trade logging later**, a common seller activity); write limits 60/minute, 1,000/day per dealer.

**Migration `20261214120000_mcp_seller_phase2.sql`** (after Phase 1, cost tracking and offers; re-runnable):
- Every write tool is one database function called twice: without `p_confirm_token` it changes nothing and returns
  `{stage:'preview', preview, confirm_token, expires_at}`; with the same `p_args` and the token it applies.
  - `mcp_confirmations`: the token is stored only as a sha256 hash, tied to the dealer, the assistant (OAuth `client_id`),
    the tool and the exact args, 10 minutes, single use. `_mcp_confirm_take()` refuses `invalid_token`, `token_used`,
    `token_expired`, `arguments_changed` and `data_changed` (`_mcp_card_state()`: md5 of the card's fields, shows it's
    published to and open offers, so an edit, sale or hold in the app between preview and apply is caught). Any refusal but
    an unknown token uses the token up. A reused token is refused as `token_used` before any other check.
  - Table is service-only; the helpers (`_mcp_confirm_issue/take`, `_mcp_token_used`, `_mcp_replay`, `_mcp_store_result`) are
    definer functions whose names don't start with `mcp_`, so the pre-request hook blocks assistants from calling them directly.
  - `mcp_write_results` (own-read): with a `client_request_id`, a repeat returns the first result (`replayed: true`) and writes nothing.
- Tools (functions run as the dealer, writes through RLS; `_mcp_update_card_cols()` / `_mcp_insert_existing()` write only real
  columns, typed by the table):
  - `mcp_update_card`: title, player, year, set, card_number, parallel, grader, grade, cert_number, condition, location; "" clears.
    No `notes` (inventory has no notes column). Refused for held cards. Cert/grader change → `gtcr_recheck`.
  - `mcp_set_price`: whole cents ≥ 1; preview shows old/new and new % of the Card Hedge comp. Refused for sold / held cards.
  - `mcp_publish_to_show` / `mcp_unpublish_from_show` (`mcp_show_membership`): only shows the dealer joined, not ended; refused for
    sold, held, GTCR-flagged and Needs details cards. Publishing a graded card → `gtcr_recheck`.
  - `mcp_record_sale`: `client_request_id` required (also the sale's `client_sale_id`). Card by `inventory_id` or `description`
    (through `mcp_my_inventory`, so stock codes work); more than one match → `{error:'ambiguous', candidates}`, no preview.
    Payment cash / venmo / paypal / zelle / card / square / other (stored as the app's labels); no trade. Refused while held or
    with an open offer. Show: as given (dealer in it), else the one show the card is at on the sale date, else off-show.
    Applies through `record_sale()` (source `'agent'`: inventory Sold, `sales` row, show membership), then writes the ledger
    row itself (`source 'agent'`, snapshot like `_insertShowTransaction()`), the buyer note to `sale_notes`, and the private
    cost copy (`transaction_costs`) with profit in the result. Preview shows `last_copy: true` (one card = one item).
- `sales.source` and the ledger's source check gain `'agent'`; nothing in the app filters the ledger by source, so the sale shows
  in Report, Show Home and organizer analytics like any other (ledger `source = 'agent'` marks it).
- `agent_actions`: the unique request index is now only on `status = 'applied'` rows.

**Server (`mcp-seller.js`):** `WRITE_TOOLS` (annotations: not read-only, not destructive, `record_sale` idempotent; every
description says to show the preview and wait for a clear yes); `handleWrite()` sends `p_args` = arguments minus
`confirm_token` / `client_request_id` (nulls dropped), maps refusals to messages for the assistant, returns ambiguous matches as
`needs_choice`, logs `previewed` / `applied` (with `client_request_id`, not on replays) / `rejected` / `failed` (token never
logged: `sanitize()` drops `*token*` keys). Write rate limit `MCP_SELLER_WRITES_PER_MINUTE` / `_PER_DAY`. After an applied
`gtcr_recheck`, `gtcrCheck()` calls `gtcr-trust-check.js` action **`agent_check`** (header `x-cardshow-agent` =
sha256('mcp-seller-gtcr:' + service key); body `{inventory_id, owner_id}`; the card must be that dealer's): logs
`cert_trust_checks` with trigger `'agent'`, flags and unpublishes on a stolen/lost report; the result says what happened.

**App:** Assistant activity shows previews ("Asked to change a price"), changes ("Changed a price"), refusals and replays.

**Tests:** `mcp-seller-phase2.test.sh` (40 SQL checks on top of the Phase 1 data: every refusal, RLS, replay ×3, ledger +
cost copy, off-show, hook), `mcp-seller-phase2.test.mjs` (20: server write flow against the real DB, GTCR `agent_check`),
Phase 1 suites unchanged, `mcp-seller.e2e.mjs` (activity lines).

**Not done in Phase 2:** GTCR *registration* removal after an assistant sale or cert change happens at the dealer's next app
login (the reconcile needs the dealer's app session); no "from an assistant" badge in the classic Report (the ledger carries
`source 'agent'`); trades; the MCP Inspector / Claude walkthrough of the writes (to do after the migration runs).

### Phase 3 — bulk repricing, cards from photos, offers (session 2026-11-26)
**Migration `20261215120000_mcp_seller_phase3.sql`** (after Phase 2; re-runnable). Same preview + confirm tokens as Phase 2.
- **`set_prices`** (`mcp_set_prices`, inventory:write, `client_request_id` required): up to 200 card ids and one rule:
  - `pct_of_comp` (percent of the visible Card Hedge comp), `change_percent`, `change_cents` or `set_cents`;
  - `round_to` cent / dollar (default) / five_dollars, then `floor_cents` / `ceiling_cents`.
  - Skipped and listed: not found or another dealer's card, sold, held, no comp (for pct_of_comp), no price (for change_*), unchanged.
  - Preview lists every change, totals before/after, at_floor / at_ceiling. The state hash covers every changed card.
    The apply is one UPDATE; a row-count mismatch raises, so it's all or nothing.
- **`add_cards_from_photos`** (inventory:write), a background job (Stephen's choice):
  1. `images` (≤20; https URLs or base64 JPEG/PNG/WebP ≤3.5 MB) → `mcp_photo_job_start` as the dealer (`mcp_photo_jobs`, max 5 batches
     reading at once, 300 photos a day). Base64 photos are stored by the server at `card-captures/<uid>/<capture>/original.jpg`
     (service key, only in the dealer's folder). `mcp-photo-job-background` is then started.
  2. **Reader** (`mcp-photo-job-background.js`):
     - Claims the job (one at a time; a claim is retaken after 5 min).
     - URL photos: https only; host must resolve to public addresses; redirects checked hop by hop; 3.5 MB cap while reading.
       The photo is then copied to the dealer's folder.
     - Runs `scan-card.js`'s handler in-process, 3 photos at a time.
     - Writes a `card_captures` row (seller = dealer, `entry_point 'case_scan'`, identification) and a draft per photo on the job.
  3. With `job_id` + `client_request_id`: `{stage:'working'}` until done. The server restarts the reader if the job hasn't moved
     in 75 s. Once done, a preview of drafts (`_mcp_photo_draft`):
     - title built like `buildCardTitle`; Auto → Features;
     - `check_fields` lists fields the scan rated under 0.7, plus a missing player, so `low_confidence` cards get flagged;
     - a slab whose cert is already in unsold inventory is skipped unless `include: true`; unreadable photos are listed;
     - the show is today's joined show (if exactly one), `show_id`, or `"none"`.
     `cards[]` overrides fields and sets `price_cents` per index (dealer-typed fields aren't flagged).
  4. **Confirm:** inserts `inventory` rows as the dealer:
     - Available; `primary_capture_id` / `image_source 'seller'`; `source 'agent'` only if the column's check allows it.
     - Attaches the captures and publishes to the show; `assign_stock_codes()` when present; marks the job applied.
     - GTCR check per new slab via `agent_check` (5 at a time, max 20).
     A batch can be added once (`already_added`).
- **`list_offers`** (`mcp_my_offers`, inventory:read): `dealer_offers()` filtered to to_answer (default) / open / all.
  Buyer contact is left out.
- **`respond_to_offer`** (`mcp_respond_offer`, offers:write): accept / decline / counter.
  - Checked first against the offer (dealer's turn, counter range, moves left); preview says what happens.
  - Applies through `respond_offer()`. The result's `offer_status` is separate from the tool's `status`.
  - The server then sends the offer's due emails at once with `runOfferNotices` (as `offer-notify-now` does). The 5-minute job is
    the fallback.
- **Consent page:** "Answer offers" (offers:write) checkbox; "Update cards and prices" mentions photo adds.
  Assistant activity shows the new tools. The log replaces `base64` values with "(image, N chars)".
- **Tests:**
  - `mcp-seller-phase3.test.sh` (33 SQL checks, own DB with the offers chain).
  - `mcp-seller-phase3.test.mjs` (22: server flow against that DB, the reader with fakes, SSRF / size / redirect refusals).
    Run as `KEEP_DB=1 ./mcp-seller-phase3.test.sh && node mcp-seller-phase3.test.mjs`.
  - Phase 1 / 2 suites and the e2e updated for the new tools and scope.
- **Not done:**
  - Photos must be one card each (no case photos).
  - A DNS answer could change between the reader's check and its fetch (DNS rebinding); accepted for now.
  - No `scan-card` CardSight cross-check, unlike Show Mode.
  - The MCP Inspector / Claude walkthrough waits on the migration.

### Phase 3b — cards from a photo shared in the chat (session 2026-11-26)
Why: Claude sees a photo dropped into the chat but can't hand the file to a tool. Tool arguments are text Claude writes, and a
phone photo is millions of base64 characters. So `add_cards_from_photos` only worked with https links.

**Migration `20261216120000_mcp_seller_phase3b.sql`** (after Phase 3; re-runnable):
- **`add_cards`** (`mcp_add_cards`, inventory:write, `client_request_id` required): up to 20 cards with the details the
  assistant read itself.
  - Fields: player, year, set, card_number, parallel, grader / grade / cert_number, condition, serial_number,
    print_run_size, features (app vocabulary), price_cents.
  - `unsure_fields` lists what it guessed; those cards are flagged in the preview.
  - A missing player is flagged; "Raw" counts as no grader.
  - A cert already in unsold inventory is skipped unless `include`.
  - Show: today's joined show, `show_id`, or "none".
  - Confirm inserts Available cards, stock codes, publishes, runs GTCR checks per slab, and returns a photo link (kind `attach`).
  - The server turns the link code into `photo_link.url` and keeps the code out of `agent_actions`.
    `mcp_write_results` keeps it so a retry returns the same link.
- **`photo_upload_link`** (`mcp_photo_upload_link`): a photo batch with status `collecting` plus a link (kind `scan`).
  - `add_cards_from_photos` (replaced here with a `collecting` branch) answers `waiting_for_photos` until the dealer taps
    "Send to Claude".
  - Then it's the normal Phase 3 reader and preview.
- **`mcp_photo_links`** (service only): `code_hash`, owner, kind, inventory_ids / job_id, uploads, `expires_at` (30 min).
  - Codes are 10 characters from an unambiguous alphabet, made by `_mcp_photo_link_create()`.
  - Max 50 upload links per dealer a day.

**Link page:** `photo-link.html` at `/photo/<code>` (`_redirects`), no sign-in.
- Attach: each new card with Add photo / Replace.
- Scan: pick photos (≤20), then **Send to Claude**.
- Photos are resized on the phone to 1600px JPEG (location data dropped).

**`photo-link.js`** (service key), POST `{action: info|upload|done, code}`:
- 30 lookups a minute per IP (`rate_limit_hit`); expired → 410; 40 uploads per link.
- Only the link's cards; JPEG/PNG/WebP ≤3.5 MB.
- Attach: stores `card-captures/<owner>/<capture>/original.jpg`, adds an attached `card_captures` row, and sets
  `primary_capture_id` / `image_source 'seller'`.
- Scan: appends to the batch.
- `done` starts the reader.

**Server instructions** tell assistants: for a chat photo, read the card themselves, call `add_cards` with `unsure_fields`, then
give the dealer the photo link. Use `photo_upload_link` when the dealer wants CardShow's scan instead.

**Tests:**
- `mcp-seller-phase3b.test.sh` (12 SQL checks, on top of the Phase 3 data).
- `mcp-seller-phase3b.test.mjs` (17: server flow against that DB, `photo-link.js` with a fake Supabase).
- `photo-link.e2e.mjs` (iPhone 13 + Pixel 7).
- The Phase 3 SQL suite now also loads 3b and still passes 33/33.

**Not done:** the link page doesn't re-read an attached photo (the assistant's reading stays), and photos attached there only
reach the buyer site after the usual listing-photo sync.

### Phase 4 — trades, buys, Snap & Log captures, show reports (session 2026-11-30)
**Merged to main 2026-11-30 (`cf11e8a`).** Migration not yet confirmed run in production; live walkthrough with Claude still to do.
Spec: "Seller MCP Phase 4: Trades, Buys and Snap & Log Captures" (Claude Docs, 2026-11-30). Decisions (Stephen, 2026-11-30, "go with
your recommendations"): no undo tool (trades are undone in the app's Shows tab), a separate `trades:write` scope, built now with
`get_capture`'s `suggestions` empty until Snap & Log A4 exists, card photos as 10-minute links (never cash or payment screens).

**Migration `20261218120000_mcp_seller_phase4.sql`** (after Phase 3b and `20261217120000_snap_log.sql`; re-runnable):
- `_mcp_scopes_all()` gains `trades:write`. `_mcp_card_blocked()` refuses a traded-away card as `already_traded` (every write tool).
- **`mcp_log_trade`** (trades:write, `client_request_id` required, preview + confirm):
  - `type` trade / buy; `cards_out` by `inventory_id` or `description` (through `_mcp_pick_card` → `mcp_my_inventory`, so "S12" works;
    several matches → `needs_choice` with candidates); `cards_in` by `title` (+ value, asking, grader, grade, cert, stock code);
    `cash_in_cents` / `cash_out_cents`; `show_id` ("none" = no show; default the capture's, else the one joined show running today,
    else `show_required`); `capture_id`; `note`.
  - Values = the trade screen's rules: card out defaults to its asking price (none and no value → `values_needed`); one card in with
    no value takes the balance (`value_is_estimate`); two blanks → `values_needed`; a buy with no cash pays the cards' total.
  - Refusals carry `side` and `card_index`: `held`, `open_offer`, `already_traded`, `sold`, `not_found`, duplicates, a trade with no
    cards in ("use record_sale"), a sale capture (`capture_not_trade`), a finished capture (`capture_done` with the trade id).
  - Preview: both sides with values and private costs, cash, balance text ("The dealer is giving $20 more…"), show, capture note.
    The state hash covers each card out and the capture.
  - Apply: `record_trade()` with client id = `capture_id` (else the request id), so a capture can only become one trade; cert numbers
    written on the new cards; capture set `complete` + `dealer_txn_id` + type confirmed; GTCR `agent_check` per new slab (server).
    Never touches the ledger.
- **`mcp_list_captures`** / **`mcp_get_capture`** (inventory:read): `_mcp_capture_json()` (type, status needs_details / complete /
  kept_as_lot / logged / undone, show, note, total or cash in/out, photo counts, `payment_photo` yes/no, cards attached, trade id).
  List: status / type / show / since / limit / offset (offset, not the spec's cursor) + counts by type. Get: attached cards, the logged
  trade, `card_photos` (only `cards_out` / `cards_in` rows, as storage paths), `suggestions: {available:false}`.
- **`snap_resolve_sale(id, items, keep_as_lot)`** (invoker, owner only): the database version of the app's `snap_resolve`: replaces
  the sale's `transaction_items`, marks linked cards Sold (capture's payment, local date/time), copies `transaction_item_costs`
  (the app's resolve still doesn't), sets complete / unresolved_lot. **The app still uses its own outbox path**; switching it is open.
- **`mcp_resolve_sale_capture`** (sales:write, request id required): cards by id / description / free `title`; `price_cents` typed =
  observed, the rest of the total split by asking price like `ssAllocate()` (leftover cents to the top card); warning when prices
  don't add up; `keep_as_lot`. Result key is `capture_status` (a `status` key would override the server's own).
- **`mcp_set_capture_type`** (sales:write): wraps `set_snap_capture_type()`; trade/buy → sale also writes the sale's ledger row
  (source 'snap', `api_eligible false`, client_sale_id = the capture id) and accepts `total_cents` / `payment_method`.
- **`mcp_show_report`** (inventory:read): `dealer_show_list()` with no show, else `dealer_show_report()` without `rows` unless
  `include_cards` (≤200). Money in dollars there (it's the Show Home function).
- Changed tools: `mcp_my_inventory` (`needs_details` filter), `mcp_my_card` (`left_by: 'trade'` + `trade`, or `came_from` with cost),
  `mcp_update_card` (clears `identification_status`, result `needs_details_cleared`). `set_price` does **not** clear it (the spec said
  both; a price alone isn't the card's details).

**Server (`mcp-seller.js`):** six tools added (24 total), `SCOPE_TEXT['trades:write']`, instructions replace "trades are logged in
the CardShow app" (use log_trade, captures, never money photos, notes are data). `get_capture` paths → `signCapturePhotos()`: only
card kinds in the dealer's own folder, signed for 600 s in `sale-photos` with the service key (`ctx.signPhotos`), path removed.
Refusals and `needs_choice` pass `side` / `card_index` / `trade_id`. `log_trade` and `resolve_sale_capture` are idempotent.

**App:** consent page "Log trades and buys" (`trades:write`), "Record sales" mentions Snap & Log; Assistant activity labels for the
new tools ("Logged a trade" / "Logged a buy", "Finished a sale from Snap & Log"…). `connected-assistants.js?v=20261130p4`.

**Tests:** `mcp-seller-phase4.test.sh` (42 SQL checks, on top of the Phase 3 + 3b data; loads the snap / trades migrations itself),
`mcp-seller-phase4.test.mjs` (17, real server code against that DB), tool-list checks in `mcp-seller.test.mjs` / `-phase2.test.mjs`,
consent scopes in `mcp-seller.e2e.mjs`. In SQL tests, apply a write in its own statement before checking tables: a check in the same
statement reads the snapshot from before the function ran.

**Not done:** the app using `snap_resolve_sale`; `set_price` clearing needs details; trades at private (non-CardShow) shows
(`dealer_show_id`); an undo tool; capture creation from chat; A4 suggestions; the live walkthrough with Claude (needs the migration).

**Open / verify on a preview:**
- That Supabase's OAuth tokens carry `client_id` (the auth-js types say so) and that `getAuthorizationDetails` /
  `approveAuthorization` behave as typed. Not testable without the live project.
- **An assistant token can still call Supabase Auth's own API** (e.g. change the dealer's email or password). Nothing on
  CardShow's side can block that; ask Supabase whether OAuth-client tokens are limited there before launch.
- PostgREST's `request.path` is what the hook checks; confirm on the preview that a table request with an assistant
  token gets the refusal.

## Card Shop Finder events (session 2026-11-24)

CardShow's upcoming shows are filled from The Card Shop Finder (CSF) Partner Events API (docs: a PDF Stephen shared;
`GET https://thecardshopfinder.com/api/partner/events.php`, key in `X-API-Key`, 1,000 requests/day, `limit=1000` gets the
whole feed in one request). Built from "Claude Code build spec: The Card Shop Finder events sync (v1)". Decisions
(Stephen, 2026-11-24, "go with your recommendations"):
1. CSF shows are **listed straight away** with "Let sellers add themselves" on (no Show Directory approval).
2. **Pickup still needs joining**: a dealer joins a CSF show in one tap ("Join a show"), then can pick it for pickup.
3. When CSF drops an event linked to an **organizer's own show**, that show stays up and is only **flagged** in the Show feed.
4. **Only the platform owner and the sync** change CSF shows (`shows_feed_guard`); no organizer is their organizer.
5. Built from the API docs; 6. the live first run happens on a deploy (no key in the build container).

**Sync** (`netlify/lib/csf-events.js` → `csf_sync_apply(events, show_types, run_id)`, every 6 hours, plus "Run sync now"):
- Fetch: `limit=1000&offset=N` until `next_offset` is null; checks `ok`, the `filters` object (no filters applied, offset
  as asked), and that the event count equals `total`. `total` changing between pages → start over once; twice → failed run,
  nothing changed. 401 → "CSF key rejected", no retry. 429 → waits once if `Retry-After` ≤ 15s, else fails (next run tries).
  400/500/bad body/network → failed run, nothing changed. Only the listing fields are passed on (`pickEvent()`).
  A non-JSON error page (CSF's own errors are JSON) is reported as **blocked**: the firewall in front of CSF (Cloudflare) refused
  our server; the run log keeps the status, `cf-ray` and page title to send to CSF. From a test container CSF's API answered a
  bad key with its normal JSON 401, so a 403 seen from Netlify means CSF's Cloudflare is blocking Netlify's servers (CSF must
  allow `/api/partner/events.php` requests carrying a key). "Run sync now" also tells our own 403 (not the platform owner) apart.
- `external_events`: one row per CSF event, `source_url` exactly as sent, status active / ended / removed.
- **Safety guard**: 0 events, or fewer than half the events active before → run marked suspicious, nothing marked removed.
- Not in the feed: last day today or earlier (event's local date, `_us_state_tz(state)`) → `ended`; else `removed`.
- Shows for `card_show`, `sports`, `convention` (`SHOW_TYPES`; `pokemon` events are stored, no show):
  - already linked: a CSF show's name / dates / venue / address / coordinates are updated; an organizer's show isn't touched;
  - an organizer's show with overlapping dates, same state and `similarity(_csf_norm_name(...)) ≥ 0.6` plus same city or
    within 1 mile → linked automatically (its details stay the organizer's); similarity 0.3–0.6 → `external_event_matches`
    pending, no show until the platform owner links or rejects it (rejected → next sync makes its own show);
  - else a new show `show_csf<id>`: `source 'csf'`, listed, slug, `date` text like the app's, time zone from the state,
    access code, CSF's lat/lng when given (`geo_source 'csf'`; otherwise the hourly geocoder locates it).
- **Removed** (still upcoming): a CSF show is hidden (`listed = false`, `feed_removed_at`), pickup is cleared on every card
  that picked it (shipping untouched), and one email per dealer with an active/held listing picking it up and per buyer
  with an open hold or offer on those cards is queued (`external_show_notices`, once per show ever). Holds and offers are
  not cancelled; they're listed in the Show feed for follow-up. An organizer's linked show → `external_show_removals` kind
  `flagged`, nothing hidden or emailed. **Back in the feed** → show listed again, `restored_at` set, no new emails.
- Emails reuse the "Hold - Dealer" / "Hold - Buyer" Loops templates (`compose()` in csf-events.js), sent after each sync and
  by the 5-minute `expire-listing-reservations` job; kept for 3 days if Loops isn't set up.
- Every run is an `external_sync_runs` row (counts, by type, no coordinates, suspicious note, error). The key is never stored
  or logged (tested).

**Credit (CSF terms)**: wherever a feed show appears, "via The Card Shop Finder" links to `source_url` exactly as stored, new
tab, `rel="noopener"`; only listing facts; times as sent ("Hours TBD" when either is missing); admission 0 → "Free entry",
a number → "$10 entry", null → hidden; `featured` never shown. `_show_feed(show_id)` adds `source`, `source_url`,
`attribution`, `time_start`, `time_end`, `admission_price` to `list_upcoming_shows`, `get_show_page` (plus `removed`) and
every listing's `show` (`_listing_next_show`, which skips hidden CSF shows). Shown on: buyer `/shows`, `/s/<key>` (removed →
"No longer listed" + noindex), listing pages, grid tiles (`CsfCredit.astro`, beside the tile link); app.html Join a show list,
My Shows, the pickup pickers (`mkPickupCredit()`), Show Directory rows; show.html; MCP (instructions tell agents to credit it).
Organizer show modal: "Also list your show free on The Card Shop Finder".

**Show Directory → Show feed** (`js/show-feed-admin.js`, `csf_feed_admin()`): last sync, counts, "CSF key rejected" warning,
Run sync now, Details (last 10 runs, "Same show?" queue with Link / Different shows, removed shows with listings, holds and
offers to follow up, emails sent, Mark handled). A "Card Shop Finder" filter keeps feed shows out of the other filters.

**Also changed:** `loadShowsFromDB()` pages `shows` and `show_sellers` (more than 1,000 rows now) and loads each linked
event's facts into `show.feed`; `_show_inventory_is_organizer()` returns false for CSF shows (except the platform owner).

**Tests:** `csf-events.test.sh` (53 SQL checks), `csf-sync.test.mjs` (30, CSF stubbed), `csf-feed.e2e.mjs` (iPhone 13 + Pixel 7),
buyer `site.e2e.mjs` CSF checks (iPhone 13 + Desktop Chrome).

**Not built / open:** an organizer show created *after* its CSF show exists isn't matched (the Directory's duplicate warning
shows it; merge by hand); deleting a CSF show in the Directory brings it back on the next sync (unlist it instead); an event
whose type changes to `pokemon` keeps its show; ended CSF shows stay in `shows` (sellers load them all; filter if it grows).

## Inventory security (session 2026-11-20)

Tier 1 fix, done before any marketplace buyer feature. `supabase/migrations/20261124120000_inventory_rls.sql`
(run after the marketplace migrations; re-runnable).

**Audit first.** Every write to `inventory` was traced before changing anything:
- **Browser (app.html, js/*.js):** only the signed-in seller's own cards — `insertCardToDB`,
  `upsertCardsToDB`, `updateCardInDB`, `deleteCardFromDB`, catalog id, identification status, Show Mode
  `add_item` / capture links, Snap & Sell resolve. `seller_id` is always the seller's own `sellers.id`
  (= `auth.uid()`). show.html, seller-browse.html, the buyer view and admins never write inventory.
- **SECURITY INVOKER functions** (`record_trade`, `update/delete_dealer_trade`, `import_show_log`,
  `assign_stock_codes`, `set_stock_code`) run as the seller and already check `seller_id = auth.uid()`.
- **SECURITY DEFINER functions** (`record_sale`, `void_sale`, listing functions, show admin) bypass RLS as owner.
- **Server:** only `gtcr-trust-check.js` / `gtcr-registry.js` write inventory, with the service key. They
  are the only writers of `trust_flag`.

**Rules now:**
- Read: `anon` + `authenticated`, every row (buyer pages and live sync read as anon). Unchanged.
- Insert / update / delete: `authenticated`, only `seller_id = auth.uid()`; a card can't be moved to
  another seller. `anon` has no write grants. Writes to someone else's card affect 0 rows (no error).
- `inv_trust_guard` (trigger): `anon` / `authenticated` can't set `trust_flag`, or set `trust_clear_at` /
  `trust_recheck_at` to a value (clearing them is allowed: the cert-change trigger does that). The service
  role and database functions pass.
- The migration drops **every** existing policy on `inventory` (the dashboard-made ones had unknown names)
  and creates `inventory_read_all`, `inventory_insert_own`, `inventory_update_own`, `inventory_delete_own`.

**Tests:** `tests/show-mode/inventory-rls.test.sh` — 11 checks (anon read/write, own vs other seller's
cards, moving a card, trust fields, cert edit clears the badge, service role), then re-runs trade-logging,
show-log-import, marketplace, cost-tracking and snap-sell with the migration loaded (all match their
baselines). The browser e2e tests use a mock Supabase and don't exercise RLS.

**Not covered:** `sellers`, `shows`, `show_sellers`, `show_inventory` are still permissive. Reads of
`inventory` stay fully public (every column, including `stock_code` and `trust_flag`).

## show_inventory security (session 2026-11-20)

`supabase/migrations/20261125120000_show_inventory_rls.sql` (run after the inventory one; re-runnable;
run in production 2026-11-20, four policies confirmed). Fixes the hole where anyone, signed out included, could put any card in any show or take it out.

**Audit of writers:**
- Seller, own cards: `_autoPublishCardToShow()` (every add path, Sell Drawer show pick), Add My Cards,
  Remove cards (`sellerRemoveFromShow()`), `record_trade` (takes traded cards off) and
  `delete_dealer_trade` (puts them back). Both trade functions are SECURITY INVOKER.
- Organizer, other sellers' cards in their own show: Publish Inventory (`publishShowInventoryToDB()`,
  only sellers from `show_sellers`), removing a seller (`removeShowSellerFromDB()`).
- Platform owner: `_dirDeleteShowFallback()` (before the delete_show migration).
- Bypass RLS: `record_sale`, `leave_show_as_seller`, `merge_shows`, `delete_show` (definer),
  `gtcr-trust-check.js` (service key).

**Rules now:**
- Read: everyone (buyer pages and live sync read as anon). Unchanged.
- Add (insert, and the update half of the app's `upsert(onConflict show_id,card_id)`): the card's seller
  must be in `show_sellers` for that show, and the caller is that seller, or the show's organizer.
- Remove (delete): the card's seller (any show), or the show's organizer.
- Organizer = `shows.created_by`, or any `admins` member for a show with no `created_by`, or a platform owner
  (`platform_admins`). Checked by SECURITY DEFINER helpers `_show_inventory_is_organizer()`,
  `_show_inventory_can_add()`, `_show_inventory_can_remove()`.
- `anon` has no write grants. A refused add is an RLS error, which the app's callers already log as a
  console warning; a refused delete removes 0 rows.
- A seller removed from a show can't put cards back in it, but can still take their cards out.
- `delete_dealer_trade` is redefined (same body) so undoing a trade skips putting cards back on a show the
  seller has left, instead of failing the whole undo.

**Tests:** `tests/show-mode/show-inventory-rls.test.sh` — 13 checks, then re-runs trade-logging (15),
show-log-import (38) and marketplace (33) with both RLS migrations loaded.

**Not covered:** closed by "show_sellers security" below (sellers can no longer add themselves to a show directly).

## show_sellers security (session 2026-11-20)

`supabase/migrations/20261126120000_show_sellers_rls.sql` (run after the show_inventory one, whose
`_show_inventory_is_organizer()` helper it uses; re-runnable; run in production 2026-11-20, four policies confirmed). Closes the gap where anyone could add themselves (or
anyone) to any show, change table numbers or remove sellers, and so publish cards into any show.

**Audit of writers:**
- Organizer, own shows: `addShowSellerToDB()` (insert), `removeShowSellerFromDB()` (delete),
  `updateTableNumberInDB()` (table numbers, used by the dashboard, combobox and auto-assign),
  `_floorPlaceMarker()` / `_floorClearMarker()` (floor-map pins).
- Platform owner: `_dirDeleteShowFallback()`.
- Seller: only `_joinShowFallback()`, used when `join_show_as_seller` doesn't exist (it does in production).
- Bypass RLS (SECURITY DEFINER): `join_show_as_seller`, `leave_show_as_seller`, `merge_shows`, `delete_show`,
  `resolve_show_request`. FK cascades on show delete also bypass it.

**Rules now:**
- Read: everyone (show.html's seller list and table numbers, Find a Table, floor map). Unchanged.
- Insert / update / delete: the show's organizer only (`shows.created_by`, any `admins` member for a show with no
  creator, or a platform owner). Same organizer test as `show_inventory`.
- Sellers join and leave only through the two functions, which keep the self-join switch, listing and date checks.
  A seller can't change their own table number or pin; the organizer does.
- `anon` has no write grants.

**Tests:** `tests/show-mode/show-sellers-rls.test.sh` — 11 checks (anon, seller direct insert refused, join and leave
through the functions, seller can't edit tables or remove others, organizer add/table/pin/remove, other organizer
refused, platform owner), then self-join (12) and Show Directory (26) give the same results with and without the RLS
migrations.

## sellers security (session 2026-11-20)

`supabase/migrations/20261127120000_sellers_rls.sql` (re-runnable; run in production 2026-11-20, three policies confirmed). **Deploy the app change first, then run it**
(sign-up used to create the sellers row before the person was signed in, which the new rules refuse).

**Audit of writers (all app.html):**
- Sign-up (`submitAuth()`): inserted `{id, handle, email}` right after `signUp()`. With email confirmation on there
  is no session yet, so that insert ran as anon.
- Profile saves (Profile modal, onboarding tour), `onboarding_complete`, `onboarding_state`, `share_handle`: updates
  by the seller's own handle.
- `fetchSellerInventoryFromDB()` inserts `{handle}` with no id when the row is missing (already failed before; left).
- Server: only reads (gtcr-registry.js reads `display_name`, service key). Definer functions read handle / id.

**Rules now:**
- Read: everyone, every column **except `email`** (column grants; only the service role reads email). A column added
  to `sellers` later isn't readable by the app until `grant select (col) on public.sellers to anon, authenticated;`.
  Don't call `.select()` / `select('*')` on sellers from the app.
- Insert: a signed-in user, own row only (`id = auth.uid()`). Update: own row only; trigger `sellers_guard` refuses
  a handle change from the app. Delete: nobody from the app.

**App changes:**
- Sign-up checks the handle is free first ("That handle is taken"), and passes it on the login as
  `options.data.handle` (user_metadata). With a session it creates the row at once; without one the row is created
  at first sign-in.
- `_ensureSellerRow(user)` (sign-in, session restore, password reset): returns the seller's handle, creating the
  row from `user_metadata.handle` if missing. A handle taken in between gives a clear error (contact support).
- Profile save's `.update(...).select()` is now `.select('handle')` (a bare select would need email).

**Tests:** `tests/show-mode/sellers-rls.test.sh` — 10 checks (anon reads profiles but not emails or writes; own
profile edits; other rows, imposter rows, id/handle changes and deletes refused; first-sign-in insert; taken handle;
service role), then self-join (12) and Show Directory (26) unchanged with the three RLS migrations loaded. Browser:
auth-signout, join-show, show-mode (52) pass.

**Not covered:** `shows` is still permissive. Existing logins created after the migration but before the app deploy
would have no sellers row and no saved handle (they'd see "No seller account found"), hence deploy first.

## shows security (session 2026-11-20)

`supabase/migrations/20261128120000_shows_rls.sql` (after the Show Directory migration; re-runnable; run in production 2026-11-20, four policies confirmed). No app change
needed, so it can run any time. Closes the gap where anyone, signed out included, could create, rename, re-date,
list or delete any show.

**Audit of writers (all app.html):**
- Organizer: `upsertShowToDB()` (Create/Edit Show, Publish Inventory's `published_at`; stamps `created_by` = self),
  `deleteShowFromDB()`, `_floorUploadPlan()` (`floor_plan_url`).
- Platform owner: Show Directory `saveDirEdit()` (insert / update), `_dirDeleteShowFallback()`.
- Bypass RLS: `set_show_listed`, `merge_shows`, `delete_show`, `resolve_show_request`, join/leave (definer);
  `refresh_show_statuses()` (service role). Social functions only read `shows`.

**Rules now:**
- Read: everyone. Unchanged (`access_code` stays readable; it's printed on signage anyway).
- Create: an organizer (`admins`) or platform owner, with `created_by` = themselves (the platform owner may set
  another organizer).
- Edit / delete: the show's `created_by`, any organizer for a show with no `created_by` (older shows; saving one
  stamps the editor as its organizer), or the platform owner. An organizer can't give a show away.
- Trigger `shows_listing_guard`: from the app, only the platform owner can change `listed`, `listed_at`,
  `listed_by`, `slug`, `merged_into` (so an organizer can't list their own show past the Directory).
- Helpers `_shows_is_admin()`, `_shows_is_platform_admin()`, `_shows_can_edit(created_by)` (SECURITY DEFINER).

**Tests:** `tests/show-mode/shows-rls.test.sh` — 11 checks, then self-join (12) and Show Directory (26) unchanged
with all four lockdown migrations loaded.

**Not covered:** the `floor-plans` storage bucket still lets any signed-in user upload into any show's folder;
`show_events` stays insert/read-all by design.

## Show Configuration (Demo Data)
- **MLP Card Show** — Oct 17-18, 2026 · Grand Hyatt Tampa Bay, FL · Code: MLPTPA (primary demo, shown to buyers without code)
- **Chicago Sports Card Expo** — Nov 8, 2026 · Navy Pier, Chicago, IL · CHI2026
- **NYC Collectors Fair** — Dec 6, 2026 · Javits Center, New York · NYC2026

## Context Maintenance
Update this file at the end of each Claude Code session:
```
Update CLAUDE.md to reflect everything we built today
```
