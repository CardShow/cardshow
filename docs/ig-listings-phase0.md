# Instagram Posts to Inventory and Marketplace Listings: Phase 0 discovery report

Spec: "CardShow: Instagram Posts to Inventory and Marketplace Listings, Build Spec v1" (2026-12-04).
No code changed. Stop for review before Phase 1.

## 1. Tag collector

- **What it stores per post** (`netlify/functions/ig-tags-collector.js`): one v2 `social_posts` row. Fields:
  - `post_key`, `platform 'instagram'`, `post_url` = permalink, `ingest_method 'ig_tag'`
  - `caption_clean`, `posted_at`
  - `ig_media_id`, `permalink`, `media_type`, `poster_username`, `poster_consented = true`
  - status `draft`, then `pending_filter`
- **Images:** up to 10 go into the private `social-evidence` bucket at `<post id>/<n>.<ext>`. Each one gets a
  `social_post_media` row (sha256 deduped across all posts). A video contributes its thumbnail.
- **The raw caption isn't stored.** Only `cleanCaption()` output is kept, which strips every URL and every
  `@handle`. Prices, "OBO" and "table 42" survive. "@ table 42" survives too (a space follows the @). But
  "pickup at @collectacon" loses the show's handle, and so does any code typed as an @handle.
- **`purge_after`** is set 30 days after every extraction of a post is final (`maybeSchedulePurge`). It's also set
  at once when the prefilter drops the post (`filtered_out`). Then `purge-social-evidence` deletes the images.
- **The raw caption can be kept for opted-in dealers.** The collector holds `item.caption` in memory, so it can
  write it to `listing_imports.caption`, which is owner-only. That respects rule D3: no poster identity on sale
  records, and `social_posts` keeps the cleaned caption.
- **Images:** copy them into the dealer's folder in `card-captures` at branch time. Don't point at
  `social-evidence`, because the sale pipeline purges those after 30 days.
- **Where to branch:** in `ingestItem()`, right after the images are stored and before the post moves to
  `pending_filter`:
  - poster is a verified, opted-in dealer and intent is listing → create the `listing_imports` row, then move the
    `social_posts` row to `filtered_out` (`filter_stage 0`, reason `listing_import`), so the sale pipeline never
    reads it;
  - otherwise → `pending_filter` as today.

  Keeping the `social_posts` row has two benefits: dedup by `ig_media_id` keeps working, and the 30-day
  evidence purge still runs.
- **One thing to know:** `/{ig-user}/tags` returns posts where @cardshow.io is **tagged in the photo**. A caption
  `@cardshow.io` mention isn't returned. Caption mentions are a separate webhook that isn't built (Phase 3 of the
  IG ingest needs App Review). Dealer instructions must say "tag @cardshow.io in the photo".

## 2. Post intent

- **How the v2 filter works** (`captionFilter()` in `netlify/lib/social-pipeline.js`):
  1. `KILL_RE` (for sale, available, dm for price, obo, taking offers, best offer, auction, bid, lot of,
     bundle…) → `kill_signal`.
  2. Otherwise sale words (`SALE_RE`: sold, pick up, paid, cash, a `$` amount…) plus grader words → pass.
  3. Otherwise → `no_sale_signal` / `no_grader_signal`.

  So today a dealer's "for sale" post is dropped as `kill_signal`, which is exactly the post this feature wants.
- **Proposal:** a new pure function `classifyListingIntent(caption)` in a new `netlify/lib/listing-import.js`.
  It's only called for verified, opted-in posters, and `captionFilter()` isn't changed. Checks, in this order:
  1. **sale**: `SOLD_WORD_RE` (sold, let it go, in/out…) with no listing words, or a caption that is "SOLD" only.
  2. **listing**: `KILL_RE`'s listing words (for sale, available, dm, obo, taking offers, best offer), plus `$`
     amounts, "shipped", "firm", "price drop", or a numbered list with amounts.
  3. **other**: everything else (show announcements, promos, pulls). These go to the sale pipeline as today, which
     drops them.

  A post with both "sold" and listing words ("2 sold, rest available") counts as a **listing**. The sold cards get
  sorted out in review.
- **Excluded from listing intent:** "auction", "bid", "break", "giveaway" and "raffle" stay **other**. Auctions
  aren't fixed-price listings.
- The function is pure, so it gets unit tests with real dealer captions. The Phase 3 caption read with Claude is
  the second check: a "SOLD" verdict there sets `intent 'sale'`.

## 3. Account verification

| Option | Possible today? | Notes |
|---|---|---|
| (a) Code in a **tagged post** caption | **Yes.** The collector already reads tag captions every 3h | Code must survive `cleanCaption`: use the raw caption, or a plain code like `CS-7F3K2`, not an @handle |
| (a) Code in a **story mention** | No | Needs the story-mention webhook (IG ingest Phase 3, Meta App Review). Not built |
| (b) Business Discovery of the bio | Probably, not checked live | Business/creator accounts only. Uses `instagram_basic` + Page permissions on our token. No Meta credentials in this container to confirm. Personal accounts can't be checked |
| (c) Instagram Login | No | Needs App Review |

**Recommendation for v1: (a), a code in a tagged post's caption.** Business Discovery could be a second method
later. It needs one live call from `meta-graph-health` to confirm it.

The copy changes from the spec's text: "Post (or edit a post) that tags @cardshow.io **in the photo**, with this
code in the caption". Drop "story" until the webhook exists.

Editing an existing post's caption to add the code works if the post is still inside the collector's window. But
the 14-day walk stops at the first post it already has, so an edited older post isn't re-read. **A new post is
the reliable path.**

## 4. Captures

- **Entry points:** `card_captures.entry_point` only allows `sell_card`, `manual_sale` and `case_scan`
  (`20261023120000_show_mode_sales.sql`, inline check). Phase 1 drops that check and re-adds it with `instagram`.
  Its auto-generated name is `card_captures_entry_point_check`; look it up first, like the Phase 2 sales migration
  did for `sales_source_check`.
- **Writing as a server job:** a server job can write captures. The bucket policies only limit `authenticated`
  users to their own folder, and the service role bypasses storage RLS. `mcp-photo-job-background.js` already does
  exactly this: it uploads to `<owner uid>/<capture>/original.jpg` with the service key and upserts a
  `card_captures` row with an explicit `seller_id`. The column default is `auth.uid()`, so the job must always set
  `seller_id` itself.
- **Counts as a seller photo:** `_listing_photo_state()` accepts a capture whose `crop_key` is set, `uploaded_at`
  is set and `deleted_at` is null. So the job must set **`crop_key`** (the crop path) and `uploaded_at` when it
  writes the row. Then `_listing_image_state()` treats it as a seller photo, for graded cards too.
- **Public listing photo:** the photo sync (`listing-photos.js`) copies the crop to the public bucket once the card
  is listed.

## 5. Server-side inserts

- **`_import_insert(regclass, jsonb)`** is SECURITY **INVOKER**. Execute is revoked from public and anon and
  granted to `authenticated`. Supabase's default privileges also leave it executable by `service_role`. Confirm
  with `\df+` on production; a one-line `grant ... to service_role` makes it certain.
- **Called by the service role**, it inserts any `seller_id` it's given:
  - `service_role` bypasses RLS;
  - `inv_trust_guard` and the listing guard allow the service role;
  - new cards start `draft`, as required.
- **Use from a SECURITY DEFINER function** (`ig_import_add_items`) the same way, with `seller_id` set explicitly.
  The function must check the item's `seller_id` against `auth.uid()` (a dealer call) or require the service role
  (auto-list).
- **`assign_stock_codes(ids[])`** reads `auth.uid()` and returns `not_signed_in` for a job. Phase 4 needs an
  internal `_assign_stock_codes_for(p_seller uuid, p_ids uuid[])`. Proposal: move the body there and make
  `assign_stock_codes` a thin wrapper, so there's one code path. Its execute stays service-role/definer-only.
- **`inventory.source`:** the column was added by `20261023120000_show_mode_sales.sql` with no check in the
  migrations. A check may exist on production, since Phase 3 of the seller MCP tests for one before writing
  `'agent'`. Values written today:
  - `show_mode`, `case_scan`, `manual_sale` (app);
  - `agent` (MCP, only if a check allows it);
  - null (classic paths).

  Phase 1 should look for a check on production and add `instagram` to it the same way. Without a check,
  `'instagram'` just works.

## 6. Listing as the service role

`publish_listings` / `delist_listings` both start with `v_uid := auth.uid()` (`not_signed_in` when null) and are
granted to `authenticated` only. A background job can't use them.

**Proposal:** refactor each into an internal `_publish_listings_as(p_seller uuid, p_ids uuid[], p_actor_type text,
p_actor_id text)`, and the same for `_delist_listings_as(..., p_reason text)`. They hold today's checks:

- sold, reserved, trust flag, needs details, price, `_listing_image_state`;
- `cardshow.listing_fn`;
- the `_listing_log` call.

The public functions become `select _publish_listings_as(auth.uid(), p_ids, 'dealer', auth.uid()::text)`.
`actor_type 'system'` is already an allowed value in `listing_events`. Revoke the `_as` functions from public,
anon and authenticated, and grant them to `service_role` only.

**Re-run note:** two migrations define `publish_listings` (listings and listing_photos). The new one replaces the
later definition and keeps the photo rule. `marketplace-listings.test.sh` and `marketplace-photos.test.sh` must
still pass.

## 7. GTCR from a job

**Already exists:** `gtcr-trust-check.js` action **`agent_check`**:

- header `x-cardshow-agent` = sha256(`'mcp-seller-gtcr:' + SUPABASE_SERVICE_KEY`);
- body `{inventory_id, owner_id}`.

It reads `cert_number` and `grader` from the inventory row, never from the request, and refuses when the row's
`seller_id` isn't `owner_id`. Through `applyCheckResult()` it logs `cert_trust_checks`, flags and unpublishes on a
stolen or lost report, and sets `trust_clear_at`.

**Proposal:** reuse it as is. Add a trigger value so the audit trail says where the check came from:
`cert_trust_checks.trigger 'instagram'`, sent as `body.trigger` and validated against a small list. The header
name is MCP-specific but the check is generic; a renamed shared secret isn't worth it.

**GTCR registration** (reconcile) still runs at the dealer's next app login, the same gap the seller MCP has
(the reconcile uses the dealer's session).

## 8. Listing defaults

Confirmed:

- Offer and delivery defaults live only in localStorage `mkDefaults:<handle>` (`js/marketplace-dealer.js`), so a
  job can't read them.
- `shipping_options {flat_cents}` and `pickup_show_id` are per-card columns.
- Offer rules are on the server already (`dealer_offer_rules`) and apply inside the offer functions, so imported
  listings get them with no extra work.

Phase 1's `dealer_listing_defaults` table works as specified. One question: when a dealer has no row yet, the
first app open should copy their localStorage defaults into it, so auto-listing uses what they already chose.

## 9. Quotas and costs

- **CardSight:**
  - `identify/card` uses the same `CARDSIGHT_API_KEY` and monthly quota as comps and catalog search
    (`cardsight-identify.js` says so).
  - **Plan: 750 calls a month** (confirmed by Stephen, 2026-12-05). That's about 25 a day, shared with comp
    checks, catalog image search, Validate Sport and Show Mode identification.
  - With `all: true` one image is one call, whatever the number of cards.
  - So CardSight can't read every imported image. Phase 3 plan: Claude (`scan-card`) reads every image; CardSight
    is only a cross-check, counted in a monthly budget for imports (proposed 250 calls a month, a
    `marketplace_settings` value) and skipped once it's used up. Without the cross-check a card can still be
    matched, but never at the "auto-list" confidence level.
- **Claude:**
  - `scan-card.js` uses `claude-sonnet-4-6`, and so would per-image identification.
  - Each image costs roughly 1.5–2k input tokens plus about 1k output for a case photo: about 1–3 cents an image.
  - The caption read is small text, under a cent.
  - The case-scan path used the `bulk-scan` Edge Function, which needs the user's JWT. A job calls Claude directly
    with the same prompt (and the per-card `box`), moved into a shared Netlify lib.
- **Meta:** the collector already paces itself (20 pages per run, 3-hourly). Listing imports add no Graph calls
  beyond the image downloads. Phase 6's source check costs 1–2 calls per post per day (media id, then oEmbed).
- **Proposed caps:**
  - 10 images per import;
  - 100 images per dealer per day (the spec's number; the MCP photo jobs allow 300). These are Claude reads;
  - a platform-wide 1,000 images a day in `marketplace_settings` as a cost ceiling (Claude);
  - CardSight cross-checks for imports: 250 a month platform-wide (see above);
  - 20 imports per dealer per day.
- **Separate finding:** `cardsight-identify.js` and `scan-card.js` have **no sign-in check**. Anyone can call them
  and spend the CardSight quota and Claude credits. Out of scope here, but the new job will call their logic
  in-process (as `mcp-photo-job-background` does with scan-card), not over HTTP, so this feature adds no new open
  endpoint. Worth fixing separately.

## 10. Share target

Confirmed it can be added:

- `manifest.webmanifest` has no `share_target`, and `scope "/"` covers it.
- `sw.js`'s fetch handler only handles GET (`if (req.method !== 'GET') return;`). The share target needs a
  `share_target` entry (POST, `multipart/form-data`, `files` image/* + `text` + `url`) and a branch in the handler
  for POST `/share-target`. That branch reads `formData()`, stores the files and text in IndexedDB (the Show Mode
  DB, a new store), and redirects to `/app.html#/s/import/instagram?shared=1`. Bump the `sw.js` cache version.

**Support:** Android Chrome supports it when CardShow is installed (Add to Home Screen). iPhone Safari doesn't
support Web Share Target, so iPhone users get the upload screen. The Feature guide says so.

**Caution:** `sw.js` caches the app shell. A broken POST branch could break the installed app, so it gets its own
browser test.

## 11. Seller MCP photo job

How `mcp-photo-job-background.js` works:

1. `add_cards_from_photos` (or `photo_upload_link` + `/photo/<code>`) creates an `mcp_photo_jobs` row as the dealer.
2. `mcp-seller.js` kicks the background function with header `x-cardshow-photo-job`.
3. The function claims the job with the service key and fetches URL photos (https, public hosts, 3.5 MB,
   redirects checked hop by hop).
4. It copies each photo to `card-captures/<owner>/<capture>/original.jpg` and runs **`scan-card.js`'s handler
   in-process**, 3 at a time.
5. It upserts a `card_captures` row (`entry_point 'case_scan'`) and writes a draft per photo on the job.
6. The dealer confirms through the tool, which inserts the cards as the dealer.

Limits: **one card per photo**, and no CardSight cross-check.

**For Phase 2's `import_cards_from_photos`:** reuse the input side (base64 / URL photos, the same SSRF-safe fetch,
the Phase 3b photo link for chat photos). Create a `listing_imports` row (`source 'mcp'`) instead of an
`mcp_photo_jobs` row, and kick the new `ig-listing-import-background`, which does multi-card identification. The
URL checks (`checkUrl`, `fetchPhoto`, `privateIp`) should move to `netlify/lib/` so both jobs share them.
`mcp_photo_jobs` is left as it is.

## Points for the open questions

1. **Verification:** a code in a tagged post now (see 3). Instagram Login later, after App Review.
2. **"List when ready":** keep it pilot-only, behind `IG_AUTO_LIST_ENABLED` + the dealer's `auto_list`. Everyone
   else gets "Review before listing".
3. **Lot-priced posts:** create the cards unpriced, as proposed. They can't list (no price), which is safe, and
   review offers "set each price".
4. **Caps:** 100 images per dealer a day plus a 1,000 a day platform ceiling. Revisit after the pilot numbers.
   CardSight (750 calls a month, confirmed 2026-12-05): imports get at most 250 cross-checks a month; Claude reads
   every image (section 9).
