# X stack sales: pilot plan

Plan for the first live run of X stack sales (spec "CardShow: X Instant Listing for Stack Sales — Build Spec v1",
Phases 1–6, PR #114). Written 2026-12-16. Decisions still open are marked **Decide**.

## 1. What the pilot answers

One question: **will stack sellers let CardShow turn their X posts into listings and use Take + Stacks to get paid,
instead of running the sale by hand in replies and DMs?**

The pilot is a success if, for one real THF stack sale:

| Measure | Target |
|---|---|
| Joined sellers who posted at least once | 5 or more |
| Cards from their posts that reached a listing | 70% or more of the cards posted |
| Cards listed with no edit to player, year, set or grade | 80% or more |
| Time from post to listed (median) | under 15 minutes |
| Takes | 25 or more, from 10 or more buyers |
| Stack invoices sent that got paid | 80% or more |
| Paid stacks shipped with tracking | 95% or more |
| X read cost for the whole sale | under $10 |
| Sellers who say they'd use it again | most of them |

Below target on listing or edits → fix the reader before a second run. Below target on takes → the buyer side (X
claims still winning: compare takes with the X claims sellers report in section 9) matters more than the reader, and
reply takes (Phase 7) move up.

## 2. Shape of the pilot

- **One THF stack sale**, one weekend, hosted by Chuy, created by Stephen as platform owner (approved 2026-12-11).
- **5–10 sellers**: Chuy plus sellers he recommends. Each needs a seller account, X connected, stack sale rules and
  "How buyers pay you" set before the sale.
- **Take + Stacks on. Automatic listing off**: every card goes through the seller's review inbox ("Add & list").
- **B/S/T threads**: off for the pilot (fewer moving parts). Run them in the second pilot.
- **US shipping only.** Untaken cards stay listed after the sale (default "keep").
- **Budget**: `X_DAILY_BUDGET_USD=5` (the $45 X credit covers several pilot weekends).
- **No posting to X** by CardShow. Sellers keep claiming in replies as they do today; Take is the new option.

**Decide:** the weekend. Suggested: a THF sale in mid-January, so there's time for the dry run after the holidays.

## 3. Timeline

| When | What | Who |
|---|---|---|
| Week −3 | Review and merge PR #114. Run the migrations (section 4). Set the env vars. Register the X callback. | Stephen |
| Week −3 | Production smoke test (section 5) with a test seller and a test buyer account. | Stephen + Claude |
| Week −2 | Ask Chuy for the date, the hashtag and 5–10 sellers, and which 2 of them will do the dry run. Send each seller the onboarding note (section 6). | Stephen, Chuy |
| Week −2 | Create the sale in Admin → Stack sales as a draft (hashtag, start/end, grace 24h, Chuy as host, suggested rules). | Stephen |
| Week −1 | Dry run: a small test sale with 2 of Chuy's sellers posting real cards for one evening (section 5). Fix anything found. | Stephen, 2 of Chuy's sellers |
| Week −1 | Sellers connect X, set rules, join from the join link. Check every seller shows on the sale page. | Sellers |
| Day −1 | Publish the sale. Chuy posts the sale page link with the hashtag. | Stephen, Chuy |
| Sale | Run as in section 7. | Everyone |
| Day +1 | Grace ends. Remind sellers to send invoices. | Stephen |
| Day +3 | Most stacks paid; check shipping. | Stephen |
| Day +10 | Pull the numbers (section 8). Short call or form with each seller (section 9). Write up. | Stephen + Claude |

## 4. Setup checklist (production)

**Migrations**, in order, each after the ones before it (check query in brackets):
1. `20261228120000_x_stacks.sql` (6)
2. `20261229120000_x_stacks_events.sql` (9)
3. `20261230120000_x_stacks_handles.sql` (2)
4. `20261231120000_x_stacks_take.sql` (9)
5. `20270101120000_x_stacks_collector.sql` (8)
6. `20270102120000_x_stacks_listing.sql` (7)
7. `20270103120000_x_stacks_invoices.sql` (6)
8. `20270104120000_x_stacks_sync.sql` (4)
9. `20270105120000_x_stacks_claims.sql` (4)

The Instagram listings migrations and the orders migration must already be in (they are).

**X developer app** (Web App, confidential client):
- Callback URL `https://getcardshow.com/x/callback`.
- Copy the client id, client secret and the app's bearer token.

**Netlify (main site, Production):**
- `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_BEARER_TOKEN`
- `X_LISTINGS_ENABLED=true`, `X_DAILY_BUDGET_USD=5`
- Leave `X_AUTO_LIST_ENABLED` unset.
- Already needed and already set: `ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_KEY`, `LOOPS_API_KEY`,
  `LOOPS_HOLD_DEALER_ID` / `LOOPS_HOLD_BUYER_ID`, `MARKETPLACE_ENABLED=true`, `CARDSIGHT_API_KEY`.
- Redeploy after adding them.

**Buyer site:** redeploy `cardshow-buyer` from main so `/e/<slug>` and Take exist in production.

**App switch:** `X_LISTINGS_UI_LAUNCHED` is **on for every seller** (decided 2026-12-18). Every seller sees Profile → X
stack sales and can join a published sale. So, before PR #114 reaches production: run the migrations above and set the
Netlify variables. Otherwise sellers see "being set up" and Connect X fails with "not enabled". `?x_listings=0` hides it
on one browser; rollback for everyone: set the constant to `false` in `js/x-stacks.js` and bump its `?v=`.
Keep sales as drafts until the pilot weekend: only published sales can be joined.

## 5. Smoke test and dry run

**Smoke test** (one evening, test accounts, a sale that's live for an hour):
1. Test seller: Connect X, set rules and payment methods, join the sale from the join link.
2. Post one photo of two cards on X with the hashtag and "1. $10 2. $15 shipped".
3. Admin → Stack sales → Check X now. The post shows in "Reading posts from X"; the seller's review inbox shows two cards
   with prices.
4. Add & list. Both cards on `/e/<slug>` and on the seller's storefront with the hashtag chip.
5. Test buyer (signed in): Take one card. Seller gets the take email after ~10 minutes; Home shows the Stacks card.
6. End the sale (End now). Both sides get the end reminder. Buyer asks for their total; seller sends the invoice.
7. Buyer: pay links show, "I paid". Seller: Mark paid, ship with tracking and a package photo. Buyer sees the photo.
8. Delete the X post. Run the daily check (or wait for 11:47 UTC). The untaken card comes off sale with a notice.
9. Check `x_api_usage` and `x_collector_runs`: cost of the evening.

**Dry run** (2 of Chuy's sellers who are also in the real sale, real cards, one evening; decided 2026-12-18): the same
flow at real volume. Things to watch: cards the reader gets wrong, captions it misreads ("L to R", lot prices, SOLD
markers), time from post to inbox, and whether sellers find the review inbox without help.

Setup:
- Its own sale in Admin → Stack sales with a hashtag nobody else uses (e.g. `#csdryrun`), a 3-hour window, Chuy as
  host. It has to be published to be joined, and the X screens are on for every seller, so any seller could see it in
  Profile → Stack sales while it runs. Keep the window short and End now when done.
- Send the two sellers the join link and the onboarding note the week before, so connecting X and setting rules is
  part of what's tested.
- Stephen (or a test buyer account) takes a few cards, records one X claim, and walks one stack through invoice → paid
  → shipped with each seller.
- Tell the sellers up front: the sale page is public, so a real buyer could Take a card. Takes and invoices are real;
  nothing is sold unless the seller marks it paid. Let go of test takes afterwards.

Fix anything found before the real sale. Their cards can stay listed or be taken down after (their "When a sale ends"
setting).

## 6. Seller onboarding

Send each seller (short, plain words):
- What it is: "Post your stack like you always do with #tag. CardShow reads your post, you check the cards and tap Add &
  list, and buyers can Take cards on the sale page. When the sale ends you send each buyer one invoice."
- The link: `https://getcardshow.com/app.html?join_event=<slug>` (opens the join dialog; sellers can also join from Profile).
- The three steps: Connect X, set your stack sale rules (shipping, claim word, pay-within), add how buyers pay you.
- During the sale: someone claims a card in an X reply and you want CardShow to invoice them → **Record a claim from X**.
  Settling it yourself instead → take that card off sale, so nobody can Take it on CardShow too.
- What doesn't change: replies on X still work; CardShow never posts for them; payment handles are never shown publicly.
- Who to ask: Stephen (text or DM).

Do a 15-minute screen-share with any seller who wants one. Watch the first one closely: where they get stuck is the
best onboarding feedback.

## 7. During the sale

**Stephen, every couple of hours:**
- Admin → Stack sales → Reading posts from X: last run, today's cost vs $5, posts imported per seller.
- Sellers with posts on X but none imported: check they're joined, X is connected, the post has the hashtag and a photo.
- Review inboxes: any seller with cards waiting a long time gets a nudge.
- Host view (Admin → Stack sales → host view): takes, buyers, sellers.

**Kill switches, from smallest to biggest:**
- One seller has trouble: they leave the sale (cards stay listed) and run it by hand.
- Reader or X costs misbehave: set `X_LISTINGS_ENABLED` to anything but `true` and redeploy. Collecting stops; listed
  cards, takes and stacks keep working.
- Take causes problems: End now on the sale. Takes stop; existing stacks continue to invoices.

**Known limits to tell sellers up front:**
- New posts take up to 15 minutes to show (collector runs every 15 minutes), plus reading time.
- A seller who changed their X username must reconnect X.
- Claims made in X replies don't reach CardShow on their own (reading replies is Phase 7). Sellers record an X claim
  **only when they want CardShow to invoice it** (decided 2026-12-18). To do that the seller taps **Record a claim from X** (Home's live-sale card, or Stacks), ticks the cards and types the
  buyer's X handle. The cards are held for that buyer so nobody can Take them, and they go into a stack.
  - A buyer whose CardShow account has that X account connected gets the stack straight away.
  - Anyone else gets a claim link (getcardshow.com/k/...). The seller replies on X with it (the dialog has Reply on X);
    the buyer opens it, signs in, and the stack is theirs. No invoice can go out until they do.
  - If the buyer never opens it, the cards come back on sale after the grace hours, like any take.

- An X claim the seller settles themselves (their own PayPal invoice, DMs) isn't recorded. The card is still for sale on
  CardShow, so the seller takes it off sale (Edit Card → Take off, or Marketplace → Take off) as soon as it's claimed.

Tell sellers this in onboarding (section 6) and in the pre-sale message. Double claims left (a card claimed on X and
taken on CardShow before the seller recorded it or took it down) are settled by hand: first claim wins, by time.

## 8. Measuring

All numbers come from the database (no new screens needed). Run in the SQL editor with the sale's slug. A small admin
view can come later if the pilot goes ahead.

```sql
-- The sale
with ev as (select id from stack_events where slug = '<slug>'),

-- Posts and cards read
imp as (
  select li.* from listing_imports li join ev on li.event_id = ev.id
),
items as (select i.* from listing_import_items i join imp on imp.id = i.import_id)
select
  (select count(*) from imp)                                                   as posts_read,
  (select count(*) from imp where status = 'failed')                           as posts_failed,
  (select count(*) from items)                                                 as cards_read,
  (select count(*) from items where status in ('listed'))                      as cards_listed,
  (select count(*) from items where status in ('added','listed','duplicate')
     and not (edited_fields && array['player','year','set','grade']))         as cards_unedited,
  (select count(*) from items where status in ('added','listed','duplicate'))  as cards_added,
  (select percentile_cont(0.5) within group (order by inv.listed_at - imp.posted_at)
     from items join imp on imp.id = items.import_id
     join inventory inv on inv.id = items.inventory_id
     where items.status = 'listed' and inv.listed_at is not null)             as median_post_to_listed;

-- Takes, stacks, money, shipping
with ev as (select id from stack_events where slug = '<slug>')
select
  (select count(*) from stack_items si join stacks s on s.id = si.stack_id join ev on s.event_id = ev.id
     where si.source = 'take')                                                                          as takes,
  -- only X claims sellers chose to invoice through CardShow; the rest are asked in section 9
  (select count(*) from stack_items si join stacks s on s.id = si.stack_id join ev on s.event_id = ev.id
     where si.source = 'x_claim')                                                                       as x_claims_recorded,
  (select count(*) from stacks s join ev on s.event_id = ev.id
     where s.status = 'open' and s.buyer_id is null)                                                    as claim_links_not_opened,
  (select count(distinct coalesce(s.buyer_id::text, lower(s.buyer_x_handle))) from stacks s join ev on s.event_id = ev.id
     where exists (select 1 from stack_items si where si.stack_id = s.id))                              as buyers,
  (select count(*) from stacks s join ev on s.event_id = ev.id where s.order_id is not null)            as invoices_sent,
  (select count(*) from stacks s join ev on s.event_id = ev.id join orders o on o.id = s.order_id
     where o.paid_at is not null)                                                                       as invoices_paid,
  (select sum(o.subtotal_cents + coalesce(o.shipping_cents, 0)) from stacks s join ev on s.event_id = ev.id join orders o on o.id = s.order_id
     where o.paid_at is not null) / 100.0                                                               as paid_dollars,
  (select count(*) from stacks s join ev on s.event_id = ev.id join orders o on o.id = s.order_id
     where o.shipped_at is not null and o.tracking_number is not null)                                  as shipped_tracked,
  (select percentile_cont(0.5) within group (order by o.shipped_at - o.paid_at)
     from stacks s join ev on s.event_id = ev.id join orders o on o.id = s.order_id
     where o.shipped_at is not null)                                                                    as median_paid_to_shipped;

-- X cost over the sale's days ($0.005 per post read, $0.010 per user read)
select day, post_reads, user_reads, requests,
       round(post_reads * 0.005 + user_reads * 0.010, 2) as dollars
from x_api_usage where day between '<start date>' and '<end date + 2>' order by day;
```

Also keep by hand during the sale: cards the reader got wrong (screenshot the post and the card), posts that never
showed up, and anything a seller or buyer asked about.

## 9. Seller feedback (after the sale)

Five questions, by call or a short form:
1. Would you use CardShow for your next stack sale? (yes / maybe / no, and why)
2. How long did checking your cards in the review inbox take, compared with how you usually list?
3. Did any buyer use Take? Did it save you replies or DMs? Roughly how many cards were claimed on X instead, and how
   many of those did you invoice through CardShow?
4. Was sending invoices and marking paid / shipped easier or harder than how you do it now?
5. What would make you turn on automatic listing (no review)?

Ask Chuy separately: did the sale page and host view help him run the sale, and would he host the next one this way?

## 10. After the pilot

- Write up the numbers against section 1, with the reader's mistakes grouped by kind.
- Decide on: a second pilot with B/S/T threads, automatic listing for sellers
  whose cards needed no edits, and whether reply takes (Phase 7) come next.
- Thread hosts to follow automatically: still waiting on Stephen's list.

## Open decisions

1. The pilot weekend (section 2).
2. ~~App switch~~: decided 2026-12-18, on for every seller (section 4).
3. ~~Claims made on X during the sale~~: built as **Record a claim from X** (section 7). Decided 2026-12-18: sellers
   record an X claim only when they want CardShow to invoice it; others they take off sale.
4. ~~Who runs the dry run~~: decided 2026-12-18, two of Chuy's sellers who are also in the real sale (section 5).
