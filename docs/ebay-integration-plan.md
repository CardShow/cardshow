# eBay integration — backlog plan (2026-12-08)

Stephen has eBay Developer keys (Sandbox and Production). Goal: **comps from eBay, cross-listing CardShow cards
to eBay, and two-way delisting** (sold on eBay → off CardShow; sold on CardShow → off eBay). This expands
"Phase 5: eBay and Shopify sync" in `docs/marketplace-plan-v3.md`. Nothing is built yet. Already in place:
`mark_sold()` accepts the `'ebay'` channel, and `inventory.sold_channel` allows it.

## Keys
- **Comps:** Production keys (read-only, app token). Sandbox has too little data to test against.
  - The Browse API only returns **active listings** (asking prices).
  - **Sold prices** need the Marketplace Insights API (limited release, separate application). Apply early.
- **Cross-listing and sync:** Sandbox first, then Production (these calls change a dealer's real listings).
- **Production keys stay off** until eBay's marketplace account deletion notices are handled. CardShow will
  store each dealer's eBay account link, so it can't take the exemption: build the endpoint.
- Netlify env vars (never in the repo or chat): `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `EBAY_RUNAME`,
  `EBAY_VERIFICATION_TOKEN`, `EBAY_ENV` (`sandbox` | `production`).

## Phases (one PR each, stop for review)
0. **Setup**
   - Account deletion endpoint: answers eBay's challenge, verifies signed notices, deletes that eBay user's data.
   - "Connect eBay" in Profile (OAuth sign-in to eBay). The dealer's token is stored encrypted, server only.
1. **Comps (dealer only)**
   - "eBay asking prices" line in Edit Card and the Marketplace page: low, median and count of active listings
     matching the card and grade.
   - Sold comps added if Marketplace Insights is approved.
   - Kept off the buyer site until eBay's terms on showing and caching their data are checked (buyer site stays
     on Card Hedge).
2. **Cross-list to eBay**
   - Pick cards; CardShow builds the eBay listing through the Sell Inventory API: title, trading-card category,
     grader/grade/cert or raw condition, photos (public listing photos), price, and the dealer's eBay
     shipping/payment/return policies.
   - eBay fees stay on the dealer's eBay account.
3. **Two-way delist**
   - Check eBay orders every 2–3 minutes. A card sold on eBay → `mark_sold(..., 'ebay')`, dealer alerted.
   - Any CardShow-side sale (table, Show Mode, marketplace order, trade) ends the eBay listing within a minute,
     through a queue written when the listing status changes.
4. **Conflicts and reporting**
   - First sale wins; the dealer is told to cancel the other order. Double-sell count per dealer.
   - eBay sales in Sales & reports.

## Open decisions (recommendation first)
1. CardShow holds / accepted offers take the card off eBay, and put it back if the hold is released: **yes**.
2. eBay sales show in Sales & reports with profit and the private cost copy: **yes**.
3. Rollout behind a switch, pilot with Stephen's own eBay seller account first: **yes**.
4. Its own branch and PR, separate from the Instagram listings work: **yes**.
