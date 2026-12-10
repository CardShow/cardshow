# Show Vendor Directory from Organizer Posts: Phase 0 discovery report

Spec: "CardShow: Show Vendor Directory from Organizer Posts, Build Spec v1" (2026-12-09).
No code changed. Stop for review before Phase 1.

**Could not run live:** this container has no Meta credentials (`IG_ACCESS_TOKEN`, `IG_USER_ID`, `META_APP_*`) and no
Supabase service key, so items 1–3 are answered from the code and Meta's documented behavior. Each "confirm live"
item below is one Graph API Explorer call (or a small `meta-graph-health` test added at the start of Phase 1).

## 1. Meta app and permissions

- **Login type:** Instagram API **with Facebook Login**. `netlify/lib/meta-graph.js` calls `graph.facebook.com`
  (not `graph.instagram.com`) with a never-expiring **System User token** for @cardshow.io (`IG_ACCESS_TOKEN`,
  `IG_USER_ID` 17841424832601680, `FB_PAGE_ID`). Used today for `/{ig-user}/tags`, `/{media}?fields=id`, and
  oEmbed with the app token.
- **Business discovery** is a field on our own IG user:
  `GET /{IG_USER_ID}?fields=business_discovery.username(socalcardcon){username,name,biography,website,followers_count,media_count,media.limit(12){id,caption,timestamp,permalink,media_type,media_url,children{media_url}}}`.
  It needs `instagram_basic` + `pages_read_engagement` (or `pages_show_list`), which this token must already have
  to read `/tags`. No new permission is needed for our own System User token. **Confirm live:** one call on
  `socalcardcon`. If it returns error 10/200 (permission), the app needs Advanced Access for `instagram_basic`
  (App Review), the same review the story-mention webhook is waiting on.
- **Only professional accounts are visible.** Business discovery returns nothing for a personal account (error 110
  "invalid user" or empty). So "not found" means "not a business/creator account *or* doesn't exist"; it can't tell
  them apart. Many hobby vendors use personal accounts, so in Phase 2 they stay `likely` and never auto-publish
  (spec rule 6). Expect a real share of vendors in review.
- **More access** (collaborators, a vendor's own media) needs the account owner's token: an organizer or dealer
  logging in with Facebook Login for Business or Instagram Login. Both need App Review for live users (see 3–4).

## 2. Live test

Run the call above for `socalcardcon`, `westcoasthobbyexpo` and the LACS account. What to expect and check:

| Field | Expected | Check |
|---|---|---|
| `caption`, `timestamp`, `permalink`, `media_type` | returned for each media | yes/no per account |
| `children{media_url}` | returned for carousels | Meta documents `children` on business discovery media; confirm |
| `media_url` | missing for some reels (copyrighted audio) and when the owner restricted it | count misses |
| `@` in captions | stripped ("socalcardcon", not "@socalcardcon") because we don't administer the account | confirm on a vendor-spotlight post |
| collab posts | a collab post shows on both grids; check it comes back in the **organizer's** media even when the vendor is the post's owner | key for Phase 2 recall |

**Results (2026-12-10, deploy preview of CardShow/cardshow#113, `{test:'discover'}`):**

| Account | Found | Total posts | Last 5 posts | Images | `@` in captions |
|---|---|---|---|---|---|
| socalcardcon | yes (SoCal Card Con, website socalcardcon.expofp.com) | 5,424 | all carousels of 2, Dec 2026, "⭐ Vendor…" spotlights | every carousel image returned | none |
| westcoasthobbyexpo | yes (West Coast Hobby Expo, website westcoasthobbyexpo.com) | 308 | all carousels of 3, Dec 2026, one vendor named per post ("Cozy Q…", "Akuma P…") | every carousel image returned | none |
| lacardshow | yes (LA CARD SHOW) | 857 | carousels of 2 to 5, Dec 2026: signing-guest posts ("ISAAC BRU…", "ERIC DICK…", "NWA's OG…") and show news ("LACS IS T…", "The LACS…") | every carousel image returned | none |

What this means:
- Both organizers can be added **by link**, and the screenshots come with it (no manual screenshots needed).
- Both post **one vendor per post** in show week, so each post adds one vendor; the parser handles that already.
- Captions have no `@` (as expected), so handles are read as plain words and confirmed with a lookup.
- A link is found among the organizer's **last 50 posts**. SoCal posts many times a day in show week, so add its
  posts the same day or use caption + screenshots for older ones. Phase 2's collector removes the problem.
- LACS's latest posts announce **signing guests**, not vendors. The parser should mark those "not a vendor
  announcement" (worth checking on the first real one); only add LACS posts that list vendors.
- Collab posts weren't checked (none in the last 5).

Because `@` is stripped, handle detection can't rely on "@". Phase 2 parses candidate handles with Claude (it knows
the post is a vendor announcement) and confirms each one with a business discovery lookup. Words like "vendor",
"table", "pokemon" will be candidates too; only ones that resolve to a real account are kept.

**Note:** `cleanCaption()` (social pipeline) strips handles and URLs. The vendor parser must use the raw caption
(stored admin-only in `organizer_posts.caption`), never `social_posts.caption_clean`.

## 3. Collaborators

- `GET /{ig-media-id}/collaborators` is documented for media **owned by the app user** (creator's token). Business
  discovery doesn't expose collaborators or coauthors. So Phase 1–2 can't read the collab header; confirm by
  requesting `media{collaborators}` inside business discovery and expecting an error.
- Photo tags (who is tagged in the image) are also only readable on your own media. Our `/{ig-user}/tags` edge is the
  reverse (posts that tag @cardshow.io).
- **Practical workaround before Phase 5:** ask organizers to tag @cardshow.io in vendor-spotlight photos. The existing
  tag collector then receives those posts with full raw captions (owner `username` known). It's one more source
  (`organizer_tag`), no new permission.

## 4. Dealer Instagram connection

There is **no Instagram login for dealers.** Instagram listings verify a handle with a code in a post that tags
@cardshow.io (`dealer_social_accounts`, `ig_complete_verification_service`), so CardShow has **no dealer token** and
can't call `/{ig-user-id}/collaborative_media` or anything else as the dealer. Phase 5's vendor side needs a real
login (Instagram Login with `instagram_business_basic`, or Facebook Login for Business) and App Review. Whether a
`collaborative_media` edge exists on the Instagram Login API should be checked against Meta's docs at that point;
I could not confirm it.

**What we can use now for Phase 4 claims:** `dealer_social_accounts` (verified, not revoked) already proves a dealer
owns a handle. A claim = that dealer's verified username equals `vendor_profiles.username`. No new login needed.

## 5. Shows and matching

- **Storage:** everything is in `public.shows` (text id). Organizer-made shows: `source 'cardshow'`, `created_by`.
  Card Shop Finder shows: `source 'csf'`, `external_event_id`, synced every 6 hours. Useful columns: `name`,
  `start_date`, `end_date`, `venue`, `city`, `state`, `timezone`, `listed`, `merged_into`, `slug`, lat/lng.
  Nothing stores an organizer's Instagram handle.
- **Proposed rule** (reuses the CSF sync's tested pieces: `_csf_norm_name()`, `pg_trgm` `similarity()`, `_miles()`):
  1. Parsed show dates overlap the show's `start_date..end_date` (if the post gives no dates: the show starts within
     45 days after the post).
  2. Same state, and same city or venue within 1 mile.
  3. Name similarity ≥ 0.6 → match. 0.3–0.6, or two candidates within 0.1 → review.
  4. Skip `merged_into` shows and shows that are over.
  5. **Organizer memory:** after a reviewed match, store the show on the organizer (`organizer_shows`: organizer_id,
     show_id). A later post from that organizer whose dates fall in a remembered show's range matches it even when the
     post doesn't name the city. This is what makes most posts auto-match.
- **Never create a show automatically.** CSF already lists most shows; a show made from a post would be a duplicate
  the CSF sync can't see once it links its own. "Create show" stays a review action (platform owner, Show Directory
  form), and the CSF sync's existing match step can still link it to a CSF event later.

## 6. Reuse

| Need | Reuse |
|---|---|
| Graph calls, retries, typed errors, token redaction, health rows | `netlify/lib/meta-graph.js` as is (`graphGet`; business discovery is a `fields` param on `IG_USER_ID`) |
| Live checks on a deploy preview | add `{test:'discover', username}` to `meta-graph-health.js` |
| Post intake, Claude JSON output, image compression | `social-intake.js` pattern + `_scanCardCompressImage()` in app.html; Claude call pattern from `listing-reader.js` (`output_config.format` JSON schema) |
| Admin auth / platform owner | `P.requireAdmin`, `_pricing_is_platform_admin()` / `platform_admins` |
| Show matching | `_csf_norm_name`, `similarity`, `_miles`, `_us_state_tz` |
| Admin UI | a new admin tab like 💲 Pricing / 📸 Instagram (`checkPlatformAdmin()` shows it) |
| Show page section | buyer `/s/<key>` (`buyer/src/pages/s/[key].astro`) already has a "Dealers (N)" section from `get_show_page()` (`show_sellers`). "Who's vending" goes there, and on `show.html` next to `renderSellerRoster()` |
| Claim | `dealer_social_accounts` (see 4) |
| Featured inventory | `search_listings({show_id})` / `_listing_json()` (listing rules already applied) |
| MCP | add `vendors` to `list_upcoming_shows` / `get_show_page` JSON; public `/mcp` reads them for free |

**Merge, don't duplicate:** a CardShow dealer who joined the show (Dealers section) and is also an announced vendor
must show once. Join on `vendor_profiles.claimed_seller_id = show_sellers.seller_id`, or on the dealer's verified
Instagram username. Proposal: one "Who's vending" list on the show page, CardShow dealers first (with table numbers
and cards), then announced vendors. The existing Dealers section becomes part of it.

**show.html:** its copy says table numbers are "revealed at the show". Vendor names and handles don't conflict with
that; table numbers stay out of the vendor list unless the dealer joined on CardShow (as today).

## 7. Rate limits and cost

- **Meta:** Instagram Graph uses Business Use Case limits per IG account (our @cardshow.io): 4,800 × impressions per
  24 hours. Business discovery calls count against our account. Estimate at full Phase 2:
  - posts: 50 organizers × 6 runs a day = 300 calls (12 media each, one call);
  - vendor checks: about 10 new handles a day per active organizer in show week; with a 30-day cache, roughly
    100–300 calls a day; the same call returns bio + last 12 captions, so categorizing costs no extra call;
  - total well under 1,000 calls a day. `meta-graph.js` doesn't read the `X-Business-Use-Case-Usage` header today;
    Phase 2 should log it and back off at 75%.
- **Claude** (per post, `claude-sonnet-4-6` like the listing reader):
  - caption only: under 1 cent;
  - caption + up to 10 images (≈1.5k tokens each): about 4–6 cents;
  - Phase 2 sends images only when the caption names no handles (a "vendor spotlight" graphic).
- **Categorizing a vendor** (bio + 12 captions, about 2–3k tokens): about 1 cent with Sonnet, under half a cent with
  Haiku (`claude-haiku-5-5`, already used for image triage). Once per vendor per 30 days.
- Rough monthly total at 50 organizers: low tens of dollars for Claude.

## Points for the open questions

1. **Seed organizers:** start with the three from item 2 once the live call confirms they're professional accounts.
2. **"Likely" vendors** (image-only or unverified handle): review only, not public. A wrong name on a show page is
   worse than a missing one.
3. **Unclaimed vendors listed publicly:** workable since the business account and the organizer's post are both
   public, with remove-me and the source credit. The privacy policy (`privacy.html`) should get a short line on this
   and how to be removed before launch.
4. **Organizer dashboard price:** no recommendation from the code.

## Proposed changes to the spec

- Phase 1 adds `organizer_shows` (organizer memory, item 5) and a `{test:'discover'}` health check.
- Phase 1 adds source `organizer_tag` (organizers tagging @cardshow.io, item 3) as a cheap extra source; collection
  of it can wait for Phase 2.
- Phase 4 claim uses `dealer_social_accounts` instead of a new Instagram connection.
- Phase 5 depends on App Review and a real Instagram/Facebook login for organizers and dealers; scope it after review.
