# X Instant Listing for Stack Sales: Phase 0 discovery report

Spec: "CardShow: X Instant Listing for Stack Sales, Build Spec v1" (Stephen, 2026-12-10).
No code changed. Stop for review before Phase 1.

Short version: most of the pipeline already exists from Instagram listings, holds, offers and orders. Four of the spec's
pieces would duplicate something already built, so section 10 proposes reusing those instead. Some things need
Stephen's X developer account, which this session can't reach. They are marked **(needs Stephen)**.

## 1. Reusing the Instagram pipeline

Each shared piece, and what has to change for `source = 'x_hashtag'` / `'x_thread'`:

| Piece | Where | Change for X |
|---|---|---|
| Import rows | `listing_imports` / `_images` / `_items` (20261219120000) | `source` check gains `x_hashtag`, `x_thread`; add `event_id`, `external_author_id`, `conversation_id`. Dedup index `(source, external_id)` is per source. Use one X index on `external_id` across both X sources, so a post can't be imported twice |
| Creating an import | `ig_import_create_service()` (20261220120000) | Requires a **verified Instagram** account (`platform = 'instagram'` is hardcoded). Needs a platform-aware version (`x_import_create_service`) that checks the X account **and** that the seller joined the event |
| Daily limits | `_ig_import_quota_day()`: 100 images/dealer/day, 1,000/day platform | Shared across platforms, keep it shared. A busy stack seller can post 100+ cards in one night. The per-dealer cap may need raising for event days (see open questions) |
| Reader job | `ig-listing-import-background.js` + `netlify/lib/listing-reader.js` + `js/card-match.js` | Card read (Claude + CardSight cross-check) is source-agnostic. Hardcoded `'instagram'`: capture `entry_point`, `identification.source`. `CAPTION_PROMPT` says "Instagram caption"; X needs its own prompt for stack wording (section 9). Strip `t.co` links before reading |
| Card captures | `card_captures.entry_point` check | Add `'x'` |
| Adding to inventory | `ig_import_add_items()` (20261222120000) | Source-agnostic except `inventory.source = 'instagram'` (only when the dashboard check allows it); add `'x'` the same way. Duplicate check, Features / serial split, stock codes all reuse as is |
| GTCR | `netlify/lib/gtcr-agent.js` `agentCheckMany()` | Add trigger `'x'` (the `cert_trust_checks.trigger` value) |
| Listing | `ig_import_list_items()` (20261223120000) | Uses `dealer_listing_defaults` + caption. For event cards it must use the event's rules instead: Take, stack shipping, offers per house rules (section 5) |
| Auto-list | `netlify/lib/ig-auto-list.js` `autoEligible()` / `autoList()` | Works as is. The gate is per platform: add `X_AUTO_LIST_ENABLED` and the seller's per-event `auto_list` |
| Photo sync | `netlify/lib/listing-photos.js` | No change |
| Review inbox | `js/ig-review.js`, `ig_review_imports()` | The function doesn't filter by source. The UI label (`'Tagged post'` / `'Your post'`) needs an X case plus the event name. Rename "From Instagram" to "From your posts" |
| Keeping in sync | `ig-listing-source-check.js`, `ig_sync_*` (20261225120000) | `ig_sync_due_service()` only picks `ig_tag` / `ig_connected`. X needs its own checker (X post lookup, not oEmbed). The notices table and dealer screens can be reused |
| Admin metrics | `ig_pilot_metrics()` | Instagram-only. Add a source filter later; not needed for the pilot |

So the reuse is real but not free. Several functions are named `ig_*` and check `platform = 'instagram'`. I'd add thin
X versions that share the private helpers, not rename the `ig_*` functions (they're live, and their tests pin the names).

## 2. X developer setup

- **App type:** a Web App (confidential client) with OAuth 2.0 + PKCE. The client secret stays in Netlify
  (`X_CLIENT_ID`, `X_CLIENT_SECRET`), and an app-only bearer token (`X_BEARER_TOKEN`) for search.
- **Scopes:** `users.read` needs `tweet.read`, so `tweet.read users.read`. **I recommend not asking for
  `offline.access` and not storing tokens** (spec asks for an encrypted refresh token). Linking only proves the seller
  owns the account: call `GET /2/users/me` once, store the id and username, then throw the token away. Every read in
  v1 (and the Phase 7 reply takes) is public-post search with the app's bearer token, so a user token is never used again.
  No stored tokens means nothing to encrypt, leak or revoke.
- **Our own OAuth flow, not Supabase Auth's X provider.** Supabase's X provider would add a sign-in identity to the
  seller's login (they could then sign in with X). A small Netlify function pair (`x-connect` start / `x-callback`) keeps
  login unchanged. The `state` value and PKCE verifier go in a short-lived signed cookie.
- **Callback URL:** X needs exact callback URLs registered. Deploy preview URLs change per PR, so register
  `https://getcardshow.com/x/callback` plus one fixed branch-deploy URL for testing. (Same lesson as the seller MCP's
  OAuth consent page, which could only be tested on production.)
- **Pricing (pay-per-use, launched 2026-02-06; from third-party write-ups, not X's own page):** post reads $0.005
  per post returned, user reads $0.010, billed per resource returned, not per request; monthly cap about 3M post reads.
- **Current credit balance, app tier, and whether the account is on pay-per-use or a legacy Basic plan: (needs Stephen).**
  Please check console.x.com and confirm the per-post read price shown there.

**Cost estimate for the pilot** (10 sellers, one weekend event): if they post 1,000 cards across ~400 posts and
thread replies, every post is returned once (`since_id`), so about 400 × $0.005 = **$2**. Empty polls cost nothing
(billing is per post returned). Deleted-post checks (section 6 of the spec, `GET /2/tweets?ids=`) cost $0.005 per post
per check, so a daily check of 400 posts over 3 days is **$6**. Recommend checking only posts with untaken cards, and
only while the event is live. A `X_DAILY_BUDGET_USD` of **$5** covers the pilot with room.

## 3. Search shape

- **Recent search** (`GET /2/tweets/search/recent`) covers the last 7 days, which fits stack events if we poll every
  15 minutes. Operators `from:`, `has:media`, `-is:retweet`, hashtags (case-insensitive), `conversation_id:` and
  `since_id` all work on recent search. **The query limit is 512 characters on pay-per-use** (4,096 on Enterprise).
- The spec's query: `(#thfstack26) has:media -is:retweet (from:a OR from:b OR …)`. The fixed part is about 40
  characters; each `from:username OR ` is up to 23 (X usernames are max 15 characters). So **about 20 sellers per
  query**. The pilot (5 to 10) fits in one. Larger events split into several queries, each with its own `since_id`.
- **Fields to request:** `tweet.fields=created_at,author_id,conversation_id,entities,attachments,referenced_tweets`,
  `expansions=attachments.media_keys,author_id`, `media.fields=url,preview_image_url,type,width,height`,
  `max_results=100`. `referenced_tweets` tells a reply from a quote. A post has at most 4 photos.
- **Media:** photo `url` is `pbs.twimg.com`; for a video use `preview_image_url` (same as Instagram's thumbnail rule).
  `netlify/lib/photo-fetch.js` (https, public IPs, 3.5 MB, redirects checked) works for these. Ask for the large size
  (`?name=large` / `format=jpg&name=4096x4096`) so slab labels stay readable.
- **Posts longer than 280 characters** (X Premium sellers) need `note_tweet` in `tweet.fields` or the price list gets
  cut. Add it.
- The exact search semantics above (512 limit, `conversation_id:` on pay-per-use) should be confirmed with one live
  query once credentials exist **(needs Stephen)**.

## 4. Threads

- Sellers usually post the hashtag only on the thread's first post. Later replies with more cards often carry no
  hashtag, so the hashtag query misses them.
- `conversation_id:<id> from:<seller>` on recent search returns the seller's own replies in that thread.
  To save queries, batch threads: `(conversation_id:1 OR conversation_id:2 …) from:seller has:media`. Post ids are
  19 digits, so about 15 threads per 512-character query.
- **Cost:** the same $0.005 per post returned. No extra cost for the query itself.
- **Alternative I'd avoid:** dropping the hashtag and reading every media post the joined sellers make during the
  event. It's simpler but reads (and bills for) unrelated posts, and it breaks the "only what's needed" rule.
- **Thread structure:** a thread reply's `conversation_id` is the first post's id. If a seller replies to someone
  else's thread (a host's "drop your stack sale here" thread, common on X), the conversation isn't theirs. Recommend:
  import a reply only when it's by a joined seller **and** either its conversation started with an imported event
  post, or the reply itself carries the hashtag.

## 5. Holds for a Take

- Today: `place_hold()` (buyer) is fixed at `hold_minutes` (1,440 = 24h). `reserve_listings()` (service role) takes
  any length up to `max_hold_minutes` (10,080 = 7 days), a reason from a fixed list, and caps one buyer at
  `max_reserved_cards_per_buyer` (10) cards at once.
- **What a Take needs:**
  1. New reason `'take'` in the `listing_reservations.reason` check.
  2. A new function `take_listing(listing, event)`: hold until `ends_at` + grace (computed, clamped to
     `max_hold_minutes`), one row lock so the first Take wins (`reserve_listings` already locks rows by id), then
     close pending offers on the card at once with `_offer_close_cards()` (bundle offers migration; today the
     5-minute `expire_offers()` would close them anyway, but up to 5 minutes later and with "no longer available"
     wording, not "taken").
  3. **The 10-card cap doesn't fit stacks.** Stack sales routinely run 15+ cards per buyer ("maximum 15 cards per
     stack" in a real post below). Recommend a per-event cap (default 50) that replaces the global one for takes.
  4. A table sale already breaks a hold (`inv_listing_b_sync`), so a seller selling a taken card in person is handled.
- **An event card shouldn't also be Buy now / Hold.** Two ways to claim at full price race each other. Recommend:
  during a live event, an event card's buyer buttons are **Take** and Make an offer (if the house rules allow); Buy
  now and Hold come back after the event if the card stays listed.

## 6. Orders and offers, as the base for Stacks

- **Orders** (`20261212120000_marketplace_orders.sql`) already do most of a Stack's back half: one dealer,
  `listing_ids`, `shipping_cents`, status `awaiting_payment → paid → shipped → completed`, `pay_by`, carrier +
  tracking (required by `ship_order`), the buyer's "Got it" (`order_received`), payment methods shown only on that
  buyer's order, emails through Loops, `mark_order_paid()` → `mark_sold()`.
- **What doesn't fit:** an order's card list is fixed when placed and capped at 20 (`listing_ids` check). A Stack
  grows for days, often past 20 cheap cards.
- **Recommendation:** a Stack is an open basket of Takes (`stacks` + `stack_items`, each item one take reservation).
  "Send invoice" turns it into an `orders` row created already confirmed (`awaiting_payment`, shipping from the tiers,
  `source = 'x_stack'`, `stack_id`). From there it's an ordinary order: Mark paid, Mark shipped, emails, the dealer's
  Orders panel. Changes to orders: raise the card cap (e.g. 100), add `source`, `stack_id`,
  `payment_fee_cents` (the G&S fee, kept apart from `buyer_fee_cents`, which is reserved for CardShow's own fees),
  and an optional shipping photo path.
- **`sold_channel`:** the spec says channel `x_stack`. `inventory.sold_channel` means where the card sold
  (`cardshow`, `ebay`, `in_person`…), and a paid stack is a CardShow sale. Recommend `sold_channel = 'cardshow'`
  and `orders.source = 'x_stack'` for reporting, instead of adding a new channel.
- **Offers:** `make_bundle_offer` / `respond_offer` work on event cards as is. Offer rules (auto-accept at X%) apply
  too, which could auto-accept a low offer while the seller expected Takes at full price. Recommend: house rules'
  "accepts offers" off → `accepts_offers = false` on event cards.

## 7. Storefronts

- Page: `buyer/src/pages/d/[handle].astro`, data from `get_dealer_storefront(handle)` (latest version in
  `20261226120000_dealer_storefront.sql`), which already returns the dealer's upcoming **shows** with links.
- **Event chip:** add `events` to that function's JSON the same way (joined, live or upcoming events: name, slug,
  `ends_at`, card count). The page shows "In #THFstack26 · ends Sun 8 PM PT".
- **"Show only this event's cards":** the storefront calls `search_listings({dealer, …})`. Add an `event` filter
  there (join `stack_event_listings`) and pass `?event=<slug>` through, like the existing `show_id` filter. The same
  filter serves the hub and the public MCP's `search_cards`.
- **Hub:** `/e/<slug>` is free on the main site (`_redirects` has no `/e` rule). Add the proxy line next to `/s/*`
  and `/d/*`, plus the robots / sitemap entries.

## 8. Seller payment methods

- Already built: `dealer_payment_methods` (one row per dealer; `[{kind: venmo|paypal|cashapp|zelle|link|other,
  value}]` + note), saved only through `set_payment_methods()`, readable only by the dealer (RLS). Buyers see it only
  inside `my_orders()`, and only once their order is confirmed. Edited in the dealer app's "How buyers pay you".
- **That's exactly the spec's rule 4.** Recommend `seller_house_rules` doesn't get its own `payment_methods`. The
  Stack rules screen edits the same row, and the invoice reads it the way `my_orders()` does. One list, no drift
  between what Buy now orders and stack invoices show.
- PayPal Friends & Family vs Goods & Services can't be set by a link; the invoice shows the right amount for the
  choice and says which to pick.

## 9. Real stack sale posts

**Partly done.** X post pages need a logged-in browser or API credentials; neither is available here, so I couldn't
read Chuy's or THF's latest posts directly. Web search found these real patterns from recent stack sale posts tagged
`#THFpro` and similar:

1. "STACK SALE · $0.50 each, discount on multiple purchases (see pinned tweet) · Maximum 15 cards per stack ·
   Shipping $5 within Canada / $10 to US" ([post](https://x.com/vividblue2008/status/2043812145738199238)):
   one price for every card, a per-buyer card cap, rules in a pinned post, shipping by country.
2. "Stack Sale til Sunday · see previous posts · $5.50 BMWT, exact shipping for Priority · 2015-16 Fleer Showcase
   Artemi Panarin #192 Hot Prospects RPA /299 RC · $85" ([post](https://x.com/BofaCards/status/2073476991895171375)):
   end day in the text, one card + price per post, "see previous posts" (a thread), carrier tiers.
3. "PWE $1.50 (1-2 cards) · BMWT $5 (3+ cards) · Spend $150+ free shipping · take responsibly · you can always ask
   to ship your cards whenever you want" (seller rules post, 2022): count-based tiers, a free-shipping threshold,
   ship-early on request.
4. A multi-night event ("4 Night Hockey Only Stack Sale … Monday–Thursday 8:30 PM EST start time each night · every
   night starts at $1", [post](https://x.com/danvincent78/status/2053914293972934757/photo/1)): one event over
   several nights; prices that drop or start low.

What this means for the build:
- **Shipping tiers need a free-shipping threshold** (`free_over_cents`) and possibly by country. The spec's tiers
  are count-based only.
- **A per-buyer card cap per seller** ("max 15 per stack") belongs in house rules.
- **"All $X" and "each" prices** are common; the Instagram reader already handles "each" (`each_price`).
- **Rules live in a pinned post,** so most posts carry little text; house rules must fill in what posts leave out.
- **Takes happen in replies.** The buyer-side Take button only helps once buyers use the hub; Phase 7's reply takes
  are what matches how the hobby works today.

**Still to do (needs Stephen):** paste or screenshot 5 recent posts (THF event and Chuy's latest, including one
thread and the pinned rules post), so the caption prompt is built and tested against real wording before Phase 4.

## 10. Proposed changes to the spec

1. **No stored X tokens; no `offline.access`.** Drop `social_oauth_tokens` (section 2).
2. **Payment methods stay in `dealer_payment_methods`.** `seller_house_rules` doesn't duplicate them (section 8).
3. **A Stack becomes an `orders` row at invoice time** instead of a second order system; raise the 20-card cap
   (section 6).
4. **`sold_channel` stays `cardshow`;** `orders.source = 'x_stack'` (section 6).
5. **Take replaces Buy now and Hold on event cards while the event is live** (section 5).
6. **Per-event take cap** instead of the global 10 (section 5).
7. **House rules add** `free_over_cents` and `max_cards_per_stack` (section 9).
8. **`dealer_social_accounts.platform` gains `'x'`** (its username check `^[a-z0-9._]{1,30}$` already fits X
   usernames lowercased; `verify_method 'oauth'` already exists).

## 11. Open questions

The spec's five, with my recommendations:
1. **Hold after the event:** 24 hours grace; pay within 48 hours of the invoice.
2. **Untaken cards after the event:** stay listed on the storefront (as normal listings with Buy now / Hold back on).
3. **Hub sellers:** joined sellers only in v1. Listing non-joined accounts by name invites confusion ("why can't I
   take this?").
4. **Daily X budget:** $5 for the pilot (section 2).
5. **Reply takes:** after the pilot, as the spec says, but it's the feature most likely to decide adoption (section 9).

New ones:
6. **Daily image cap on event days:** raise the per-dealer cap from 100 to 300 for joined sellers while an event is
   live?
7. **Shipping by country** ("$5 Canada / $10 US"): needed in v1, or US-only for the pilot?
8. **Who creates the pilot event:** you (platform owner), with Chuy named as host?

## Sources

- X API pay-per-use pricing: [DEV Community](https://dev.to/xcropio/twitter-x-api-pricing-2026-pay-per-use-rates-enterprise-and-cost-per-tweet-2eam),
  [Postproxy](https://postproxy.dev/blog/x-api-pricing-2026/), [OpenTweet](https://opentweet.io/how-to/x-api-pay-per-use-explained)
- X search query rules: [docs.x.com build a query](https://docs.x.com/x-api/posts/search/integrate/build-a-query),
  [search introduction](https://docs.x.com/x-api/posts/search/introduction)
- Stack sale posts: linked in section 9
