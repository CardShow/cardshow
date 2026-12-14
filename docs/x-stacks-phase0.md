# X Instant Listing for Stack Sales: Phase 0 discovery report

Spec: "CardShow: X Instant Listing for Stack Sales, Build Spec v1" (Stephen, 2026-12-10).
No code changed. Stop for review before Phase 1.

**Decided (Stephen, 2026-12-11): "Go with your recommendations."** Every change in section 10 and every
recommendation in section 11 is approved. Phase 1 is built on that basis (see CLAUDE.md "X stack sales").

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
- **Pricing (confirmed 2026-12-11 from Stephen's console, pay-per-use plan):** Posts: Read $0.005 and User: Read
  $0.010, each **per resource fetched** (not per request); DM Event: Read $0.010; Post: Create $0.015 and Content:
  Create (summoned replies) $0.010 per request. v1 only uses Posts: Read and User: Read (one `GET /2/users/me` per
  seller link, $0.01); nothing posts to X.
- **Credit balance: $45** (Stephen, 2026-12-11), about 9,000 post reads. At the estimate below that covers several
  pilot weekends.

**Cost estimate for the pilot** (10 sellers, one weekend event): if they post 1,000 cards across ~400 posts and
thread replies, every post is returned once (`since_id`), so about 400 × $0.005 = **$2**. Empty polls cost nothing
(billing is per post returned). Deleted-post checks (section 6 of the spec, `GET /2/tweets?ids=`) cost $0.005 per post
per check, so a daily check of 400 posts over 3 days is **$6**. Recommend checking only posts with untaken cards, and
only while the event is live. A `X_DAILY_BUDGET_USD` of **$5** covers the pilot with room.
Phase 7 reply takes add every reply in a watched thread as a post read: the four threads in section 9 had 1 to 5
replies each, so roughly 3 replies per post adds about $6 a weekend at the same volume.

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

### Two #THFstack26 posts Stephen sent (2026-12-11)

Read through a public post mirror (api.fxtwitter.com, no X credits used), photos viewed.

**A. Host post, @chuybaca, 2026-12-10** ([post](https://x.com/chuybaca/status/2130891399688282444)):
"If you're looking for great deals on Pokémon cards this weekend, than follow #THFstack26 … give a follow to the
confirmed vendors below! Deals all weekend long! @evildrprkchp @smitherboss @EandE_Shop @HGoobs @chuybaca". One photo:
a promo graphic ("#THF Stack26 · Stack Sale · HPM Collectibles · Pokémon all weekend long"), no cards.

**B. Seller post, @dbergs73, 2026-11-28** ([post](https://x.com/dbergs73/status/2126703947662479528)):
"Day 2 of #THFstack26 Sale! PLEASE READ PINNED TWEET FOR RULES · STACK # 16 · 2025 Resurgence Inserts! · $1 EACH!
Comment "TAKE" + player name. @CodiDaReposter #THFpro". Two photos: 11 raw football inserts in toploaders on a
display tray (two at the top partly cut off), and a "Vendor Spotlight" graphic ("#THF Stack26 · The Hobby Family Stack
Sale · Multiple vendors · One hashtag · Endless stacks · Black Friday Weekend November 27th–29th").

What they change:
1. **One hashtag, several events.** #THFstack26 was the Black Friday sports weekend (Nov 27–29) and is now a Pokémon
   weekend (Dec 12–14, from A). So an event is **hashtag + date window**, not hashtag alone. Two events can share a
   hashtag; a post belongs to the event whose window holds its `created_at`. The unique key on `stack_events` is the
   slug, never the hashtag.
2. **The host's post is the vendor list.** A lists the confirmed vendors by @handle. Phase 2's event setup can take
   a pasted host post (or its @handles) to pre-fill who to invite. Only sellers who connect X and join are imported,
   as the spec says.
3. **Promo graphics come with card photos.** Both posts carry a branded graphic, and A has no cards at all. The
   reader must drop photos with no cards (it already can: `photoCards()` keeps only featured cards), and **a post with
   no cards must end as `ignored`, not `failed`**, with no notice to the seller. Today the Instagram job fails it
   ("We couldn't find any cards in these photos"), which would flood the review inbox during an event.
4. **"STACK #16" means the seller's numbered post,** not the buyer's basket. The spec's "Stack" (a buyer's running tab
   with one seller) collides with the hobby's own word. Recommend: call the buyer's basket **"Your stack with @seller"**
   in buyer copy but keep the seller's post number as `post_label` ("Stack #16") on the import, shown on the hub so
   buyers can match what they saw on X.
5. **Takes are by player name, not number.** "Comment TAKE + player name". Phase 7's reply matcher matches the name
   against that post's cards (11 here, two from the same team); an unclear name goes to the seller to confirm.
6. **Prices per post, not per card.** "$1 EACH" covers all 11; no per-card prices. The Instagram "each" price rule
   applies. Cards partly out of frame (the two cut off at the top) must come through as Needs a look, not guessed.
7. **Rules live in the pinned post.** B says so in capitals. Recommend reading the seller's pinned post once when they
   join (`GET /2/users/:id?expansions=pinned_tweet_id`, one user read + one post read, ~$0.015) and pre-filling house
   rules from it for the seller to confirm. Couldn't read dbergs73's pinned post here (the mirror doesn't serve it).
8. **Repost accounts and side hashtags** (@CodiDaReposter, #THFpro) appear in seller posts. They don't matter for
   import (only joined sellers' own posts are read), but quote-reposts by those accounts must not be imported:
   `-is:retweet -is:quote` and `from:` handle that.
9. **"Day 2"** confirms multi-day events with daily drops; the 15-minute poll fits.

### Two more from @smitherboss (2026-12-11)

**C. Seller post, 2026-11-27** ([post](https://x.com/smitherboss/status/2126178588642951587)): "Please read pinned tweet
for rules. Add $2 PWE 3card max or $7 unlimited shipping. #THFstack26 Good luck. Each card this stack is $2". One photo:
9 raw WNBA Prizm cards on poster board, with **a grid drawn on the board** (columns 1–3, rows A–C, so each card has a
spot like "B2"), and a sticky note on the photo: **"Stack 2 · $1 each"**.

**D. Rules post, 2026-11-25** ([post](https://x.com/smitherboss/status/2125421491067953410)): text is only
"STACK SALE INFO". **All the rules are in one image:** claim by typing "take", and on multi-card posts "take" plus the
card description; offers welcome but "can be sniped by a take at full price"; PayPal (an email) and Venmo (a handle);
"If you send payment via Goods and Services add 3% to your total"; USPS only; "Once item/items ship I'll send a
picture of envelope or of in a package, with tracking #"; "Mags do not ship, they're just for show". Posted two days
before the sale, **without the hashtag**.

What they change:
10. **The rules match the spec closely.** Take beats offers, G&S fee %, USPS, shipped-photo-plus-tracking and
    "holders don't ship" are all here, from a real seller. That's good evidence the house-rules screen has the right
    fields.
11. **Rules are an image, and may not carry the hashtag.** Reading the pinned post (finding 7) has to read its
    **image** with Claude, not only its text. The hashtag search never finds D. The seller confirms what was read.
    The image includes payment handles; CardShow copies them into the private payment list for the seller to confirm,
    never shows them on public pages (the seller posted them publicly, but the spec's rule 4 still applies on
    CardShow).
12. **Grid labels.** Sellers draw positions on the board ("A1"…"C3") so buyers can say "take B2". The card read should
    return the label nearest each card (`position_label`), shown on the hub and used by Phase 7's reply matcher
    before trying a player name.
13. **The caption and the photo disagree on price.** C's caption says $2 each; the sticky note in the photo says
    $1 each (and "Stack 2"). The Instagram rule (caption price wins, photo price only when the caption has none)
    would silently list them at $2. For X, **when the caption and photo prices disagree, every card goes to Needs a
    look** with both prices shown, and auto-list never runs on that post.
14. **Shipping is in the post, not only the rules.** C's caption is the only place with shipping prices ("$2 PWE 3
    card max or $7 unlimited"), a count limit plus an unlimited flat rate. House rules need tiers shaped like
    `{name, max_cards or null, cents}`. When the seller has no tiers yet, the first post's shipping text fills them in
    for the seller to confirm; after that, a post that differs is flagged (the spec's "house rules win").
15. **"Stack 2" can be written on the photo** (C) as well as in the caption ("STACK # 16", B). The label comes from
    whichever has it.

### Four posts with take replies (2026-12-11)

Replies read through the same public mirror, no X credits.

**E. @chuybaca, 2026-11-28** ([post](https://x.com/chuybaca/status/2126648802153017612)): "Cards priced as marked. Claim
with "TAKE" and card name. Feel free to make offers, but a "TAKE" will beat any offers. Shipping is $2 PWE or $7 BMWT
... Invoices will be sent out on Sunday, Nov 29th." Photo: two 1960 Topps Sandy Koufax #343 slabs, an SGC 5 and a
BVG 5.5, with **prices written in circles on the photo, no "$"** ("195", "230"). Replies: a buyer offers "$180
shipped for Sandy SGC 5?", the seller counters "$180 if you cover shipping?", the buyer replies "TAKE Sandy SGC 5",
and the seller answers "Yours! Thank you for joining my stack sale." (The take was posted before the counter in the
feed order, but 17 minutes after the offer.)

**F. @chuybaca, 2026-11-29** ([post](https://x.com/chuybaca/status/2127075652923011535)): "FINAL SALES DAY!! Cards
priced as marked. Flagg + 20% OFF! Bueckers + FREE SHIPPING! ... Invoices sent out TOMORROW." Photo: two raw cards in
top loaders, "$130 /199" over a Paige Bueckers Rated Rookie and "$7" over a Cooper Flagg Topps Now. Reply: "Take
Flagg", about 10 hours after the post.

**G. @evildrprkchp, 2026-11-29** ([post](https://x.com/evildrprkchp/status/2126895304813519026)): "#86: $1 each
#thfpro #THFstack26 #evilstacks". Photo: 10 raw LeBron James cards, no grid. Replies: "Take t minus" (the T-Minus
insert); "Take 2 silver Select cards"; the seller: "Only bottom right is silver and yours"; the buyer: "Can i get the
other one anyhow?"; the seller: "Sure!"

**H. @evildrprkchp, 2026-11-28** ([post](https://x.com/evildrprkchp/status/2126815092616659199)): "#69: $2 each".
Photo: 5 raw 1990–91 cards. Reply: "Take Bulls Teamwork & Shawn Kemp" (two cards in one reply; "Bulls Teamwork" is
the SkyBox Pippen/Jordan card, which shows no player name on the front).

What they change:
16. **Take replies are short and loose.** Seen: "Take Flagg", "TAKE Sandy SGC 5", "Take t minus", "Take Bulls
    Teamwork & Shawn Kemp", "Take 2 silver Select cards". The word is any case, first in the reply after the @
    mentions. After it comes a last name, a first name, an insert name, a team/nickname, a parallel and set, or a
    grade, and sometimes **two cards joined by "&"**. Phase 7's matcher has to score each candidate card on player,
    insert/set/parallel words and grader+grade, split on "&" / "and" / ",", and handle counts ("2 ...").
17. **The seller confirms in the replies.** Both sellers answer each take ("Yours!", "Only bottom right is silver
    and yours", "Sure!"). That's the human check the spec's review step stands in for. **A reply take that doesn't
    match exactly one card should never be applied on its own**: it goes to the seller as "@buyer wrote 'Take 2
    silver Select cards'. Which cards?" with the post's cards to tick. In G the buyer asked for 2 cards, only 1
    matched, and the seller gave both anyway; only the seller can decide that.
18. **Offers and counters happen in replies, and a take can follow at a price nobody wrote down.** In E the buyer
    offered $180 shipped, the seller countered $180 plus shipping, then the buyer typed "TAKE". The marked price was
    $195, so the agreed price is unclear from the text. Reply takes after a price discussion must go to the seller
    to set the price; the take is recorded at the marked price only when no offer is in the thread.
19. **"Priced as marked": prices only on the photo,** sometimes with no "$" ("195" in a circle on the slab sleeve).
    So for these sellers the photo price is the only price and must count like a caption price (the Instagram
    reader's `caption_card` rule from 2026-12-08 already does this). The reader also has to keep **print runs apart
    from prices**: "/199" under "$130" is the Bueckers print run, not a price.
20. **Per-card promotions in the caption:** "Flagg + 20% OFF", "Bueckers + FREE SHIPPING". The first changes that
    card's price ($7 becomes $5.60); the second changes how the stack's shipping is worked out. v1 should read these
    into `caption_notes` and send the card to Needs a look with the note shown, not apply them automatically.
21. **Invoices go out after the sale ends** ("Invoices sent out TOMORROW", "on Sunday, Nov 29th"). That matches the
    spec's invoice-after-event model, and the date the seller states is a good default for the invoice step.
22. **Takes arrive hours later,** including after a "final day" post (F's take came about 10 hours later, past
    midnight UTC). The event window needs a grace period in the seller's time zone, not a cutoff at the hashtag's last
    post.
23. **Graders we must read:** BVG (Beckett's vintage label) as well as SGC, PSA, BGS. The card read already returns the
    grader text; check that BVG maps to Beckett (GTCR's grader list only has "BGS"; send BGS for a BVG slab, same
    open question as Beckett in the GTCR section).
24. **Sellers add their own hashtags** (#evilstacks, #HPMStacks, #thfpro) and tag reposter accounts
    (@CodiDaReposter). Search must key on the event hashtag only and ignore the rest; mentions are not sellers.
25. **The cards themselves are mostly cheap raw cards** ($1–$2 each, 5–10 per photo), with a few slabs. The
    CardSight cross-check budget won't cover every card in an event; Claude-only reads with CardSight saved for slabs
    and higher prices is the right default.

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
9. **An event is hashtag + date window;** the same hashtag can run several events (section 9, finding 1).
10. **A post with no cards is ignored quietly** for X imports, not failed (section 9, finding 3).
11. **Keep the seller's "Stack #16" label** on the import (`post_label`); buyer copy says "Your stack with @seller"
    (section 9, finding 4).
12. **Read the seller's pinned post on join** to pre-fill house rules (section 9, finding 7).
13. **Event setup can import the host's vendor list** from their announcement post (section 9, finding 2).
14. **Read the pinned rules image with Claude** (rules can be image-only and lack the hashtag) (findings 7, 11).
15. **Card read returns grid labels** ("B2") when the board has them (finding 12).
16. **Caption and photo prices that disagree send the post to review**, never auto-list (finding 13).
17. **Shipping tiers are `{name, max_cards or null, cents}`**, seeded from the seller's first post (finding 14).
18. **Phase 7 reply takes never apply on their own unless the reply matches exactly one available card and no offer
    is in the thread;** everything else goes to the seller to confirm (findings 16–18).
19. **Photo prices count as the post's own price** for X imports, and print runs ("/199") are never read as prices
    (finding 19).
20. **Per-card promotions** ("20% OFF", "FREE SHIPPING") are read into notes and sent to review, not applied
    (finding 20).
21. **The event window ends with a grace period** in the seller's time zone (finding 22); the invoice step defaults
    to the date the seller stated, when there is one (finding 21).

## 11. Open questions

The spec's five, with my recommendations:
1. **Hold after the event:** 24 hours grace; pay within 48 hours of the invoice.
2. **Untaken cards after the event:** stay listed on the storefront (as normal listings with Buy now / Hold back on).
3. **Hub sellers:** joined sellers only in v1. Listing non-joined accounts by name invites confusion ("why can't I
   take this?").
4. **Daily X budget:** $5 for the pilot (section 2); the $45 balance covers several pilot weekends.
5. **Reply takes:** after the pilot, as the spec says, but it's the feature most likely to decide adoption (section 9).

New ones:
6. **Daily image cap on event days:** raise the per-dealer cap from 100 to 300 for joined sellers while an event is
   live?
7. **Shipping by country** ("$5 Canada / $10 US"): needed in v1, or US-only for the pilot?
8. **Who creates the pilot event:** you (platform owner), with Chuy named as host?

## 12. Amendment: B/S/T threads (2026-12-14, approved 2026-12-14)

Stephen asked for X selling to cover Buy/Sell/Trade threads as well as stack sales. Example:
[@GotdemCards "Sunday Cards on Cards"](https://x.com/GotdemCards/status/2132088413994074562) (2026-12-13; read through a
public mirror, the replies and quote posts weren't visible).

### What that thread looks like
- A host's post opens the thread: "B/S/T/ Buy Sell Trade thread", a sponsor link, and rules. Rule 1: "If you are going to post
  in this thread QUOTE REPOST The original Thread". So sellers' posts are **quote posts of the host's post**, plus some
  replies under it (42 replies and 2 quotes when read).
- **No sale hashtag**: only #THFpro and #TheHobbyFamily, general hobby tags. The thread is identified by its first post.
- **Weekly**: a new "Sunday Cards on Cards" post each Sunday.
- **No set end time, no claim word**; each seller sets their own terms.
- **Buy, sell and trade**: posts can be for sale, trade only, or "looking for" lists.
- Sellers' terms are often in their X bio already (the host's: "$2 PWE / $6 BMWT").

### Quote search: checked (2026-12-14)
- X's [search operators page](https://docs.x.com/x-api/posts/search/integrate/operators) (standard tier, the one that covers
  self-serve / pay-per-use) lists `quotes_of_tweet_id:` as a **standalone** operator ("Matches Quote Tweets of a specific
  Post"), next to `in_reply_to_tweet_id:` and `conversation_id:`. So recent search can run
  `quotes_of_tweet_id:<root> (from:a OR from:b …) has:media -is:retweet`, under the same 512-character limit.
- Search matches the quoting post's own text, not the quoted post's ([build a query](https://docs.x.com/x-api/posts/search/integrate/build-a-query)),
  which is what we want: the seller's caption.
- There's also `GET /2/tweets/{id}/quote_tweets` ([Get Quoted Posts](https://docs.x.com/x-api/posts/get-quoted-posts); bearer
  token, 10–100 a page, `exclude=replies,retweets`). It has **no author filter**, so we'd pay for every quote from everyone.
  Use it only as a fallback if the operator is refused on our plan.
- **Still to confirm live** (first run, X console open): that the operator is accepted on pay-per-use, and the cost per post
  returned. Recent search only reaches back 7 days, so a thread can't be read past that.

### Proposed changes
1. **One sale with two kinds.** `stack_events.kind`: `stack` (as built: hashtags, a start and end, Take, Stacks) or
   `bst_thread` (a root post and its host; hashtags and end time optional). Hub page, search filter, storefront chip and
   MCP `get_event` work for both. New columns: `kind`, `root_post_id` (unique among bst_thread rows), `host_x_user_id`,
   `series_key`, `last_activity_at`.
2. **Reading a thread.** Per followed thread, two queries limited to our connected, opted-in sellers:
   `quotes_of_tweet_id:<root> …` and `conversation_id:<root> …` (replies), both `has:media -is:retweet`, with a
   `since_id` cursor per thread and query. Sellers' own replies under their quote post are followed like today's
   `x_threads`. We only pay for our sellers' posts.
3. **Sellers opt in once.** Joining a new thread every week is too much work. A seller setting,
   `x_bst_opt_in` ("Bring in my posts from B/S/T threads CardShow follows"), applies to every followed thread. Joining stays
   for stack sales. Same rule as the spec: nothing is imported for a seller who hasn't connected X and opted in.
4. **Finding threads.**
   - A seller pastes a thread link ("Add a B/S/T thread" on the import screen); it's followed for opted-in sellers.
   - The platform owner adds, approves or stops threads in Admin → Stack sales (renamed "X sales").
   - **Series**: for a host the platform owner trusts, a daily check of that account's recent posts for "B/S/T", "Buy Sell
     Trade" or the series name (`from:host` search, a few posts a day) starts following each new thread.
   - A thread stops being read after 3 days with no new posts from our sellers, and never past 7 days (search's limit).
5. **What each post means.** The Phase 4 reader adds an intent per card:
   - **for sale** → import and list (review by default, auto-list behind the pilot flag, as now);
   - **trade only** ("FT", "for trade", "trade only", "NFS/NFT" handled as not for sale) → into inventory marked
     "Open to trades", not listed unless it has a price;
   - **looking for** ("LF", "ISO", "wants") → not imported (later: buyer wants or saved searches);
   - no cards → ignored quietly.
   New inventory column `open_to_trade` (bool), shown on listings as "Open to trades".
6. **No Take in B/S/T threads.** Take, first-take-wins and Stacks need a fixed window. Cards from a thread are normal
   listings: Buy now, Make an offer, Hold, with the seller's house rules. Take stays for stack sales, and Phase 7 (reply
   takes) stays stack-only.
7. **House rules from the X bio.** When a seller connects X, CardShow reads the bio (it already reads the profile) and
   suggests rules ("$2 PWE / $6 BMWT" → two shipping prices). The seller confirms; nothing is saved without that.
8. **Thread page** (`/e/<slug>`): the host's name and a link to the thread, and the CardShow cards from it. Never the
   sponsor's link or affiliate code. Copy says it's the host's thread on X, not a CardShow event.
9. **Import sources**: `x_bst_quote` and `x_bst_reply` on `listing_imports`; the post label is the thread name and date.
10. **Budget**: the same daily cap covers both kinds. Series checks and thread reads count like any other read.

### Effect on the build plan
Approved by Stephen on 2026-12-14 and folded into Phase 4:
- Phases 1–3 stand as built.
- **Phase 4** now covers:
  - reading X stack posts into cards (caption rules, inventory, listing with the sale's settings);
  - the `bst_thread` kind with its root post, host and quote + reply reads;
  - the once-only `x_bst_opt_in` setting;
  - the sale / trade / looking-for intent and `open_to_trade`;
  - seller-pasted thread links.
- **After Phase 4** (small phase): weekly thread finding for trusted hosts, and house rules suggested from the X bio.
- Phases 5–7 (Take, Stacks, reply takes) are stack-only.

### Open questions
1. **Which hosts get series following** in the pilot (@GotdemCards and who else)? Still open: Stephen is researching hosts (2026-12-14).
2. **Trade-only cards**: decided 2026-12-14, kept off the marketplace for now (added to inventory as open to trade, not listed).
3. **Looking-for posts**: decided 2026-12-14, ignored for now.
4. **Sponsor credit**: decided 2026-12-14, left off the thread page for now.

## Sources

- X API pay-per-use pricing: [DEV Community](https://dev.to/xcropio/twitter-x-api-pricing-2026-pay-per-use-rates-enterprise-and-cost-per-tweet-2eam),
  [Postproxy](https://postproxy.dev/blog/x-api-pricing-2026/), [OpenTweet](https://opentweet.io/how-to/x-api-pay-per-use-explained)
- X search query rules: [docs.x.com build a query](https://docs.x.com/x-api/posts/search/integrate/build-a-query),
  [search introduction](https://docs.x.com/x-api/posts/search/introduction)
- Stack sale posts: linked in section 9
- X quote search: [search operators](https://docs.x.com/x-api/posts/search/integrate/operators), [Get Quoted Posts](https://docs.x.com/x-api/posts/get-quoted-posts)
- B/S/T thread example: [@GotdemCards](https://x.com/GotdemCards/status/2132088413994074562)
