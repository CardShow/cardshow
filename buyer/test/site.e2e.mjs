// Buyer site end to end: `astro dev` against test/mock-supabase.mjs, driven by Playwright.
//   node test/site.e2e.mjs ["iPhone 13" | "Desktop Chrome"]      (from buyer/, after npm install)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright'); // pre-installed globally
import { start , CSF_URL } from './mock-supabase.mjs';

const deviceName = process.argv[2] || 'iPhone 13';
const PORT = 4300 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}`;
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${ok ? '' : extra}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

const mock = await start();
const dev = spawn('npx', ['astro', 'dev', '--port', String(PORT), '--host', 'localhost', '--ignore-lock'], {
  detached: true,
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, SUPABASE_URL: mock.url, SUPABASE_ANON_KEY: 'anon-test', MARKETPLACE_SITE_URL: mock.url, ASTRO_TELEMETRY_DISABLED: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let devLog = '';
dev.stdout.on('data', d => { devLog += d; }); dev.stderr.on('data', d => { devLog += d; });
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/search')).status) break; } catch {} await wait(500); }

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const tiles = () => page.locator('.grid .tile').count();
const CHAR = '11111111-1111-4111-8111-111111111111';
const CHAR_URL = `/c/${CHAR}-1999-pokemon-base-set-charizard-holo-psa-10`;

try {
  // ── search ──
  let res = await page.goto(BASE + '/search');
  check('search: 200, noindex until launch (meta + header)', res.status() === 200
    && (await page.getAttribute('meta[name=robots]', 'content')) === 'noindex, nofollow' && res.headers()['x-robots-tag'] === 'noindex, nofollow');
  check('search: CDN caches the page for a minute', /s-maxage=60/.test(res.headers()['netlify-cdn-cache-control'] || ''), JSON.stringify(res.headers()));
  check('search: active listings only, with the count', (await tiles()) === 2 && /2 cards/.test(await page.textContent('.results-head')));
  const t0 = page.locator(`.tile[data-listing="${CHAR}"]`);
  const t0text = await t0.textContent();
  check('tile: grade, deal, GTCR, price, market and % under, show', /PSA 10/.test(t0text) && /Deal/.test(t0text) && /GTCR/.test(t0text)
    && /\$18,000/.test(t0text) && /Market \$21,000/.test(t0text) && /14% under market/.test(t0text) && /Monster Show/.test(t0text), t0text);
  {
    const tc = page.locator('.tile-cell:has([data-listing="22222222-2222-4222-8222-222222222222"]) a.csf-credit');
    check('tile at a Card Shop Finder show: credit link beside the card', (await tc.count()) === 1 && (await tc.getAttribute('href')) === CSF_URL);
  }
  check('tile: dealer photo from the public bucket', (await t0.locator('img').getAttribute('src')) === `${mock.url}/storage/v1/object/public/listing-photos/${CHAR}/cap.jpg`);
  check('tile: catalog image is labeled', /Catalog image/.test(await page.locator('.tile[data-listing^="2222"]').textContent()));
  const catImg = page.locator('.tile[data-listing^="2222"] img');
  await catImg.evaluate(img => img.complete || new Promise(r => { img.onload = r; img.onerror = r; }));
  const catW = await catImg.evaluate(img => [img.getBoundingClientRect().width, img.naturalWidth]);
  check('tile: catalog image shown at most its own size, not stretched', catW[1] === 160 && catW[0] <= 160.5, JSON.stringify(catW));
  check('search: no sideways scroll', await noSideScroll());

  await page.fill('#headQ', 'charizard'); await page.press('#headQ', 'Enter'); await page.waitForURL(/q=charizard/);
  check('header search: one result, heading shows the query', (await tiles()) === 1 && /charizard/.test(await page.textContent('h1')));
  await page.goto(BASE + '/search?q=zzzz');
  check('no results: explained, with save-search nudge', (await tiles()) === 0 && /No cards match yet/.test(await page.textContent('main')));

  // filters
  await page.goto(BASE + '/search');
  if (!(await page.isVisible('#filterForm'))) await page.click('#filterBox summary');
  await page.selectOption('select[name=graded]', 'raw');
  await Promise.all([page.waitForNavigation(), page.click('#filterForm button[type=submit]')]);
  const u = new URL(page.url());
  check('filters: only filled fields in the URL', u.searchParams.get('graded') === 'raw' && !u.searchParams.has('category') && !u.searchParams.has('miles') && !u.searchParams.has('min'), u.search);
  check('filters: raw only → the raw card, Clear shown', (await tiles()) === 1 && await page.isVisible('a.btn:has-text("Clear")'));
  check('filtered pages are noindex anyway', (await page.getAttribute('meta[name=robots]', 'content')).startsWith('noindex'));

  // near a ZIP code or city
  mock.state.calls.length = 0;
  await page.goto(BASE + '/search?loc=95814&miles=25');
  const nearCall = mock.state.calls.find(c => c.path.endsWith('/search_listings'));
  check('near a ZIP: looked up, searched by distance, heading names it', nearCall && Math.abs(nearCall.body.p.near.lat - 38.58) < 0.05
    && nearCall.body.p.near.miles === 25 && /Cards near 95814/.test(await page.textContent('h1')) && /3\.2 mi/.test(await page.textContent('.grid')),
    JSON.stringify(nearCall?.body));
  check('near a ZIP: Nearest sort offered, box keeps the ZIP', (await page.locator('select[name=sort] option[value=distance]').count()) === 1
    && (await page.inputValue('#locInput')) === '95814');
  await page.goto(BASE + '/search?loc=Nowhereville%2C%20CA');
  check('unknown place: explained, searches everywhere', /couldn’t find “Nowhereville, CA”/.test(await page.textContent('#locError')) && (await tiles()) === 2);
  await page.goto(BASE + '/search?loc=springfield');
  check('city in several states: asks for the state', /Add the state/.test(await page.textContent('#locError')));
  await page.goto(BASE + '/search');
  if (!(await page.isVisible('#filterForm'))) await page.click('#filterBox summary');
  await page.fill('#locInput', 'Sacramento, CA');
  await Promise.all([page.waitForNavigation(), page.click('#filterForm button[type=submit]')]);
  const nu = new URL(page.url());
  check('typing a city in the filters', nu.searchParams.get('loc') === 'Sacramento, CA' && nu.searchParams.get('miles') === '50' && /Cards near Sacramento, CA/.test(await page.textContent('h1')), nu.search);

  // ── listing page ──
  res = await page.goto(BASE + CHAR_URL);
  check('listing: 200, title, price', res.status() === 200 && /Charizard Holo PSA 10/.test(await page.textContent('h1')) && (await page.textContent('.price')).trim() === '$18,000');
  const comp = await page.textContent('.comp');
  check('listing: market value, % under, range, sales, updated', /\$21,000/.test(comp) && /14% under market/.test(comp) && /\$19,000–\$23,000/.test(comp)
    && /last 30 days\s*6/.test(comp.replace(/\s+/g, ' ')) && /2 days ago/.test(comp), comp);
  check('listing: GTCR clear with the cert', /No stolen or lost report/.test(await page.textContent('.gtcr')) && /12345678/.test(await page.textContent('.gtcr')));
  const buy = await page.textContent('.buy');
  check('listing: how to buy — show, dates, table', /Monster Show/.test(buy) && /Table 12/.test(buy) && /Sacramento, CA/.test(buy), buy);
  const wa = await page.getAttribute('a:has-text("WhatsApp")', 'href');
  check('listing: WhatsApp link with a prefilled message', wa.startsWith('https://wa.me/15551234567?text=') && decodeURIComponent(wa).includes('$18,000'), wa);
  const del = await page.textContent('.delivery');
  check('listing: shipping price and pickup show', /Ships for \$5\.00/.test(del) && /Pick up at Monster Show/.test(del), del);
  check('listing: show links to its show page', (await page.getAttribute('.show a', 'href')) === '/s/monster-show-2026' && /Pickup show/.test(buy));
  check('listing: Instagram link', (await page.getAttribute('a:has-text("Instagram")', 'href')) === 'https://instagram.com/dealer_a');
  const ld = JSON.parse(await page.textContent('script[type="application/ld+json"]'));
  check('listing: schema.org Product + Offer', ld['@type'] === 'Product' && ld.offers.price === '18000.00' && ld.offers.priceCurrency === 'USD'
    && ld.offers.availability === 'https://schema.org/InStock' && ld.sku === CHAR && ld.offers.seller.name === 'Dealer A', JSON.stringify(ld));
  check('listing: canonical + link preview image', (await page.getAttribute('link[rel=canonical]', 'href')).endsWith(CHAR_URL)
    && (await page.getAttribute('meta[property="og:image"]', 'content')).includes('/listing-photos/'));
  check('listing: details table', /Card #\s*4/.test((await page.textContent('.details')).replace(/\s+/g, ' ')) && /RC/.test(await page.textContent('.details')));
  await wait(500);
  check('listing: asks for a fresh market value', mock.state.refresh.includes(CHAR));
  check('listing: no sideways scroll', await noSideScroll());
  const xDm = await page.getAttribute('.contact a[data-x-dm]', 'href');
  check('listing: Message the dealer on X, prefilled with the card and its link', /Message @dealera_cards on X/.test(await page.textContent('.contact'))
    && xDm.startsWith('https://x.com/messages/compose?recipient_id=1234567&text=') && decodeURIComponent(xDm).includes(CHAR_URL), xDm);
  check('listing: "Dealer on X" row links the handle', /Dealer on X\s*@dealera_cards/.test(await page.textContent('.details'))
    && (await page.getAttribute('.details a[data-x-handle]', 'href')) === 'https://x.com/dealera_cards');

  res = await page.goto(BASE + `/c/${CHAR}-wrong-slug?ref=x`);
  check('old slug → canonical URL (301), query kept', page.url() === BASE + CHAR_URL + '?ref=x');
  await page.goto(BASE + '/c/33333333-3333-4333-8333-333333333333-wemby-prizm-bgs-9-5');
  check('on hold: chip, few-sales note, over market, no WhatsApp, LimitedAvailability', /On hold/.test(await page.textContent('.chips'))
    && /less certain/.test(await page.textContent('.comp')) && /12% over market/.test(await page.textContent('.comp'))
    && !(await page.isVisible('a:has-text("WhatsApp")')) && (await page.locator('[data-x-handle], [data-x-dm]').count()) === 0
    && JSON.parse(await page.textContent('script[type="application/ld+json"]')).offers.availability.endsWith('LimitedAvailability'));
  mock.state.refresh.length = 0;
  await page.goto(BASE + '/c/22222222-2222-4222-8222-222222222222-2024-prizm-jayden-daniels-silver');
  const lp = page.locator('.media.is-catalog .frame img');
  await lp.evaluate(img => img.complete || new Promise(r => { img.onload = r; img.onerror = r; }));
  const lpW = await lp.evaluate(img => [img.getBoundingClientRect().width, img.naturalWidth]);
  check('listing: catalog image framed at its own size, not stretched', lpW[1] === 160 && lpW[0] <= 160.5
    && /Catalog image/.test(await page.textContent('.media')), JSON.stringify(lpW));
  check('listing: no sideways scroll with a catalog image', await noSideScroll());
  check('listing at a Card Shop Finder show: credit linked to the exact url, hours, admission',
    (await page.getAttribute('.show a.csf-credit', 'href')) === CSF_URL && /Hours TBD · Free entry/.test(await page.textContent('.show')));
  await wait(300); const refreshBefore = mock.state.refresh.length;
  await page.goto(BASE + '/c/44444444-4444-4444-8444-444444444444-sold-card'); await wait(300);
  check('sold: chip, no how-to-buy, SoldOut, no refresh asked', /Sold/.test(await page.textContent('.chips')) && !(await page.isVisible('.buy'))
    && JSON.parse(await page.textContent('script[type="application/ld+json"]')).offers.availability.endsWith('SoldOut') && mock.state.refresh.length === refreshBefore);
  res = await page.goto(BASE + '/c/55555555-5555-4555-8555-555555555555-gone');
  check('unknown listing → 404 page', res.status() === 404 && /isn’t listed any more/.test(await page.textContent('h1')));
  res = await page.goto(BASE + '/c/not-a-uuid');
  check('bad id → 404', res.status() === 404, String(res.status()));

  // ── storefront ──
  res = await page.goto(BASE + '/d/dealer_a');
  check('storefront: name, count, Instagram, their cards', res.status() === 200 && /Dealer A/.test(await page.textContent('h1'))
    && /1 card listed/.test(await page.textContent('.store-head')) && (await tiles()) === 1);
  check('storefront: the seller\'s shipping record from their stacks', /Shipped with tracking: 24 of 24/.test(await page.textContent('.store-record'))
    && /Usual time to ship: 2 days/.test(await page.textContent('.store-record')));
  check('storefront: logo, bio, contact buttons', (await page.getAttribute('.store-logo', 'src') || '').endsWith('/storage/v1/object/public/store-logos/aaaaaaaa-0000-4000-8000-000000000001/logo-1.png')
    && /Vintage baseball & Pokemon slabs/.test(await page.textContent('.store-bio'))
    && /^https:\/\/wa\.me\/15550102000\?text=/.test(await page.getAttribute('.store-contact a >> nth=0', 'href'))
    && decodeURIComponent(await page.getAttribute('.store-contact a >> nth=0', 'href')).includes('/d/dealer_a')
    && (await page.locator('.store-contact a[href="https://instagram.com/dealer_a"]').count()) === 1);
  check('storefront: X handle and Message on X', (await page.getAttribute('.store-contact a[data-x-handle]', 'href')) === 'https://x.com/dealera_cards'
    && /@dealera_cards on X/.test(await page.textContent('.store-contact'))
    && (await page.getAttribute('.store-contact a[data-x-dm]', 'href')).startsWith('https://x.com/messages/compose?recipient_id=1234567&text='));
  check('storefront: Find me at shows with table and link', /Find me at/.test(await page.textContent('#storeShowsH'))
    && (await page.locator('.store-shows li').count()) === 1 && /Table 12/.test(await page.textContent('.store-shows li'))
    && (await page.getAttribute('.store-shows li a', 'href')) === '/s/monster-show-2026');
  const rulesText = (await page.locator('.house-rules').count()) ? await page.textContent('.house-rules') : '';
  check('storefront: House rules card from the seller\'s settings', /House rules/.test(rulesText)
    && /Claim a card with "take"\. A take beats any offer\./.test(rulesText) && /PWE \$2 \(up to 3 cards\) · BMWT \$7/.test(rulesText)
    && /Free shipping over \$50/.test(rulesText) && /Pay with PayPal or Venmo\. PayPal Goods & Services adds 3%/.test(rulesText)
    && /Pay within 48 hours/.test(rulesText) && /Holders shown in the photos don't ship/.test(rulesText), rulesText);
  check('storefront: no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.goto(BASE + '/d/dealer_b');
  check('storefront: no House rules card when the seller has none', (await page.locator('.house-rules').count()) === 0);
  check('storefront: dealer without bio, logo or shows', (await page.locator('.store-logo').count()) === 0
    && (await page.locator('.store-bio').count()) === 0 && (await page.locator('.store-shows').count()) === 0
    && (await page.locator('.store-contact').count()) === 0);
  await page.goto(BASE + '/d/DEALER_A');
  check('storefront: handle case → canonical', page.url() === BASE + '/d/dealer_a');
  res = await page.goto(BASE + '/d/nobody');
  check('storefront: unknown dealer → 404', res.status() === 404);

  // ── stack sale: storefront chip + toggle, hub /e/<slug> ──
  await page.goto(BASE + '/d/dealer_a');
  check('storefront: stack sale chip links to the hub', (await page.getAttribute('.ev-chip', 'href')) === '/e/thfstack26'
    && /#thfstack26 · Live now · 1 card/.test(await page.textContent('.ev-chip')));
  await page.click('.ev-toggle');
  await page.waitForURL(/event=thfstack26/);
  check('storefront: "Show only" toggle filters to the sale', /Showing only #thfstack26 cards/.test(await page.textContent('.ev-toggle'))
    && (await tiles()) === 1 && mock.state.calls.filter(c => c.path.endsWith('/search_listings')).pop().body.p.event === 'thfstack26');
  await page.click('.ev-toggle');
  await page.waitForURL(u => !/event=/.test(String(u)));
  check('storefront: toggle back shows every card', !/event=/.test(page.url()));
  const ensure44 = async sel => page.$$eval(sel, els => els.filter(e => e.offsetParent).every(e => e.getBoundingClientRect().height >= 43.5));
  check('storefront: chip and toggle are 44px', await ensure44('.ev-chip, .ev-toggle'));

  await page.evaluate(() => localStorage.removeItem('cardshowEventVisit:thfstack26'));
  res = await page.goto(BASE + '/e/thfstack26');
  check('hub: 200, noindex before launch', res.status() === 200 && (await page.getAttribute('meta[name=robots]', 'content')).startsWith('noindex'));
  const head = await page.textContent('.ev-head');
  check('hub: name, phase, hashtags, countdown, host, counts', /THF Stack 26/.test(head) && /Live now/.test(head) && /#thfstack26/.test(head)
    && /#thfstacks/.test(head) && /Ends in 1 day \d+ hour/.test(head) && /Hosted by Chuy/.test(head) && /2 cards from 2 dealers/.test(head), head);
  check('hub: raffle note says CardShow doesn\'t run drawings', /From the host:/.test(head) && /CardShow doesn't run raffles or drawings/.test(head));
  check('hub: seller strip with logo or initials and card counts', (await page.locator('.ev-seller').count()) === 3
    && (await page.getAttribute('.ev-seller >> nth=1 >> img', 'src')).endsWith('store-logos/aaaaaaaa-0000-4000-8000-000000000001/logo-1.png')
    && (await page.textContent('.ev-seller >> nth=2 >> .ev-av')).trim() === 'DB');
  check('hub: dealer tiles show their X handle when linked', (await page.textContent('.ev-seller >> nth=1 >> .ev-sx')).trim() === '@dealera_cards'
    && (await page.locator('.ev-seller >> nth=2 >> .ev-sx').count()) === 0);
  check('hub: grid has the sale\'s cards', (await tiles()) === 2);
  check('hub: sellers can join from the page', (await page.getAttribute('.ev-join a', 'href')) === '/app.html?join_event=thfstack26');
  check('hub: no "new since" link on a first visit', await page.locator('#evNewLink').count() === 0);
  await page.click('.ev-seller >> nth=1');
  await page.waitForURL(/seller=dealer_a/);
  const dealerBox = await page.textContent('.ev-dealer');
  check('hub: the dealer\'s shipping record (tile and box)', /Shipped with tracking: 24 of 24/.test(dealerBox)
    && /24 of 24 shipped with tracking/.test(await page.textContent('.ev-sellers')));
  check('hub: picking a dealer filters and shows their house rules', (await tiles()) === 1 && /Claim a card with "take"/.test(dealerBox) && /Pay with PayPal/.test(dealerBox));
  check('hub: dealer box links their X profile and Message on X', (await page.getAttribute('.ev-dealer a[data-x-handle]', 'href')) === 'https://x.com/dealera_cards'
    && (await page.getAttribute('.ev-dealer a[data-x-dm]', 'href')).startsWith('https://x.com/messages/compose?recipient_id=1234567&text=')
    && await ensure44('.ev-dx .btn'));
  res = await page.goto(BASE + '/e/bst-gotdemcards-20261214');
  const bstHead = await page.textContent('.ev-head');
  check('thread page: B/S/T wording, link to the thread on X, no claim word, no seller join link',
    res.status() === 200 && /buy \/ sell \/ trade thread/.test(bstHead) && !/claim word/.test(bstHead)
    && (await page.getAttribute('.ev-join a', 'href')) === 'https://x.com/GotdemCards/status/2132088413994074562'
    && (await page.locator('a[href*="join_event"]').count()) === 0);
  res = await page.goto(BASE + '/e/thfstack25');
  const endHead = await page.textContent('.ev-head');
  check('ended sale: "Sale ended · see what\'s left" with the cards still for sale, claims closed, no join link',
    res.status() === 200 && /Sale ended · see what's left/.test(endHead) && /2 cards still for sale/.test(endHead)
    && /Claims are closed/.test(endHead) && !/claim word/.test(endHead) && /Ended /.test(endHead)
    && (await page.getAttribute('.ev-ended a', 'href')) === '#evCards' && (await page.locator('#evCards').count()) === 1
    && (await page.locator('a[href*="join_event"]').count()) === 0, endHead);
  await page.goto(BASE + '/e/thfstack26?seller=dealer_b');
  check('hub: a dealer with no rules says so', /hasn't posted house rules/.test(await page.textContent('.ev-dealer')));
  await page.goto(BASE + '/e/thfstack26');
  await page.selectOption('select[name=price]', '5-20');
  await page.click('#evFilters button[type=submit]');
  await page.waitForURL(/price=5-20/);
  let sp = mock.state.calls.filter(c => c.path.endsWith('/search_listings')).pop().body.p;
  check('hub: price band → min/max cents, empty fields left out of the URL', sp.price_min_cents === 500 && sp.price_max_cents === 2000 && sp.event === 'thfstack26'
    && !new URL(page.url()).searchParams.has('q'));
  await page.goto(BASE + '/e/thfstack26?numbered=1');
  check('hub: numbered filter', (await tiles()) === 1 && (await page.locator('.tile[data-listing^="2222"]').count()) === 1 && (await page.isChecked('input[name=numbered]')));
  await page.goto(BASE + '/e/thfstack26?auto=1&graded=graded');
  sp = mock.state.calls.filter(c => c.path.endsWith('/search_listings')).pop().body.p;
  check('hub: autos + graded filters', sp.auto === true && sp.raw === false && (await tiles()) === 1);
  // second visit: the "new since" link appears and filters by listed time
  await page.goto(BASE + '/e/thfstack26');
  await page.waitForSelector('#evNewLink');
  await page.evaluate(() => localStorage.setItem('cardshowEventVisit:thfstack26', new Date(Date.now() - 2 * 86400000).toISOString()));
  await page.goto(BASE + '/e/thfstack26');
  await page.click('#evNewLink');
  await page.waitForURL(/since=/);
  sp = mock.state.calls.filter(c => c.path.endsWith('/search_listings')).pop().body.p;
  check('hub: "New since your last visit" filters by listed time', !!sp.listed_after && /New since your last visit/.test(await page.textContent('#evSince')) && (await tiles()) === 1);
  check('hub: no sideways scroll', await noSideScroll());
  check('hub: seller buttons and filters 44px', await ensure44('.ev-seller, .ev-filters .check, .ev-filters .btn'));
  await page.goto(BASE + '/e/THFstacks');
  check('hub: a hashtag redirects to the sale', page.url() === BASE + '/e/thfstack26');
  res = await page.goto(BASE + '/e/nothing-here');
  check('hub: unknown sale → 404', res.status() === 404);

  // ── show page ──
  res = await page.goto(BASE + '/s/monster-show-2026');
  check('show page: 200, name, dates, place, card count', res.status() === 200 && /Monster Show/.test(await page.textContent('h1'))
    && /Cal Expo, Sacramento, CA/.test(await page.textContent('.when')) && /1\s*card listed/.test(await page.textContent('.count')));
  check('show page: dealers with table numbers', (await page.locator('.dealer-chip').count()) === 2 && /Table 12/.test(await page.textContent('.dealer-chip >> nth=0')));
  check('show page: its cards', (await tiles()) === 1 && (await page.locator(`.tile[data-listing="${CHAR}"]`).count()) === 1);
  check('show page: links to the floor map and website', (await page.getAttribute('.links a >> nth=0', 'href')).endsWith('/show.html?id=show_monster')
    && (await page.getAttribute('.links a >> nth=1', 'href')) === 'https://monster.example');
  const ev = JSON.parse(await page.textContent('script[type="application/ld+json"]'));
  check('show page: schema.org Event', ev['@type'] === 'Event' && ev.location.address.addressLocality === 'Sacramento' && ev.startDate, JSON.stringify(ev));
  check('show page: no sideways scroll', await noSideScroll());
  await Promise.all([page.waitForNavigation(), page.click('.dealer-chip >> nth=1')]);
  check('show page: tap a dealer → only their cards here', /dealer=dealer_b/.test(page.url()) && (await tiles()) === 0 && /from Dealer B/.test(await page.textContent('#showResults')));
  await page.goto(BASE + '/s/monster-show-2026?q=zzz');
  check('show page: search within the show', (await tiles()) === 0 && /No cards match/.test(await page.textContent('main')));
  await page.goto(BASE + '/s/show_monster?x=1');
  check('show page: id → slug (301)', page.url() === BASE + '/s/monster-show-2026?x=1');
  res = await page.goto(BASE + '/s/bay-area-card-show-2026');
  check('CSF show page: credit to the exact url, hours and admission', res.status() === 200
    && (await page.getAttribute('.show-head a.csf-credit', 'href')) === CSF_URL && /Hours TBD · Free entry/.test(await page.textContent('.show-head'))
    && !/No longer listed/.test(await page.textContent('.show-head')));
  await page.goto(BASE + '/s/gone-show-2026');
  check('removed CSF show: page says so, not indexed', /No longer listed/.test(await page.textContent('.show-head'))
    && /may be cancelled/.test(await page.textContent('.show-head'))
    && (await page.getAttribute('meta[name=robots]', 'content') || '').includes('noindex'));
  res = await page.goto(BASE + '/s/nope');
  check('show page: unknown show → 404', res.status() === 404);

  // ── storefront filters ──
  await page.goto(BASE + '/d/dealer_a');
  await page.fill('#storeFilters [name=q]', 'zzz');
  await Promise.all([page.waitForNavigation(), page.click('#storeFilters button[type=submit]')]);
  let su = new URL(page.url());
  check('storefront: search within a dealer, empty fields left out of the URL', su.pathname === '/d/dealer_a' && su.searchParams.get('q') === 'zzz'
    && !su.searchParams.has('category') && !su.searchParams.has('sort') && (await tiles()) === 0 && /No cards match/.test(await page.textContent('main')), su.search);
  check('storefront: filtered page is noindex, with a clear link', (await page.getAttribute('meta[name=robots]', 'content')).startsWith('noindex')
    && (await page.getAttribute('#storeResults a', 'href')) === '/d/dealer_a');
  mock.state.calls.length = 0;
  await page.goto(BASE + '/d/dealer_a?category=TCG&graded=graded&max=20000');
  const sc = mock.state.calls.find(c => c.path.endsWith('/search_listings'));
  check('storefront: category, graded and price go to search with the dealer', sc && sc.body.p.dealer === 'dealer_a' && sc.body.p.category === 'TCG'
    && sc.body.p.raw === false && sc.body.p.price_max_cents === 2000000 && (await tiles()) === 1, JSON.stringify(sc?.body));
  await page.goto(BASE + '/d/dealer_a?graded=raw');
  check('storefront: raw only → none for this dealer', (await tiles()) === 0);
  check('storefront: no sideways scroll with filters', await noSideScroll());

  // ── upcoming shows ──
  res = await page.goto(BASE + '/shows');
  check('shows: 200, the show with dates, place and card count, linked to its page', res.status() === 200
    && /Upcoming card shows/.test(await page.textContent('h1')) && (await page.locator('.show-card').count()) === 2
    && /Cal Expo · Sacramento, CA/.test(await page.textContent('.show-card')) && /1\s*card listed/.test(await page.textContent('.show-card'))
    && (await page.getAttribute('.show-card .show-main', 'href')) === '/s/monster-show-2026');
  check('header links to Shows', (await page.getAttribute('.site-head a[href="/shows"]', 'href')) === '/shows');
  {
    const card = page.locator('.show-card[data-show=show_csf77]');
    const credit = card.locator('a.csf-credit');
    check('shows: Card Shop Finder show credited, linked to its exact url in a new tab, hours TBD, free entry',
      (await credit.count()) === 1 && (await credit.textContent()) === 'via The Card Shop Finder'
      && (await credit.getAttribute('href')) === CSF_URL && (await credit.getAttribute('target')) === '_blank'
      && /noopener/.test(await credit.getAttribute('rel')) && /Hours TBD · Free entry/.test(await card.textContent())
      && (await page.locator('.show-card[data-show=show_monster] a.csf-credit').count()) === 0);
  }
  check('shows: no sideways scroll', await noSideScroll());
  await page.fill('#showFilters [name=loc]', '95814');
  await Promise.all([page.waitForNavigation(), page.click('#showFilters button[type=submit]')]);
  check('shows near a ZIP: looked up, distance shown, heading names it', Math.abs(mock.state.showArgs.near.lat - 38.58) < 0.05
    && mock.state.showArgs.near.miles === 50 && /near 95814/.test(await page.textContent('h1')) && /4\.1 mi/.test(await page.textContent('.show-card'))
    && !new URL(page.url()).searchParams.has('state'));
  await page.goto(BASE + '/shows?state=TX');
  check('shows in another state: none, explained', (await page.locator('.show-card').count()) === 0 && /No listed shows match/.test(await page.textContent('main'))
    && mock.state.showArgs.state === 'TX');
  await page.goto(BASE + '/shows?when=weekend');
  check('shows this weekend: date window sent', !!mock.state.showArgs.date_from && !!mock.state.showArgs.date_to);
  await page.goto(BASE + '/shows?loc=Nowhereville%2C%20CA');
  check('shows: unknown place explained', /couldn’t find/.test(await page.textContent('#locError')) && (await page.locator('.show-card').count()) === 2);

  // ── save a search (sign in first) ──
  await page.goto(BASE + '/search?q=charizard&deals=1');
  await page.click('#saveSearch');
  await page.waitForURL(/\/account\?next=save/);
  check('save while signed out → sign in page', await page.isVisible('#signedOut'));
  await page.fill('#authForm [name=email]', 'buyer@example.test');
  await page.fill('#authForm [name=password]', 'wrong-pass');
  await page.click('#authSubmit'); await wait(400);
  check('wrong password explained', /Wrong email or password/.test(await page.textContent('#acctMsg')));
  await page.fill('#authForm [name=password]', 'password123');
  await page.click('#authSubmit');
  await page.waitForSelector('#signedIn:not([hidden])');
  await wait(400);
  check('after sign-in the search is saved', mock.state.saved.length === 1 && mock.state.saved[0].name === '"charizard" · deals'
    && JSON.stringify(mock.state.saved[0].params) === '{"q":"charizard","deals_only":true}' && /Saved/.test(await page.textContent('#acctMsg')), JSON.stringify(mock.state.saved));
  check('account lists it; header says Account', (await page.locator('.saved-row').count()) === 1 && (await page.textContent('#headAccount')) === 'Account');
  await page.uncheck('.saved-row [data-act=alerts]'); await wait(300);
  check('turn off email alerts', mock.state.saved[0].alerts === false);
  await Promise.all([page.waitForNavigation(), page.click('.saved-row a.name')]);
  check('open a saved search', /q=charizard/.test(page.url()) && /deals=1/.test(page.url()));

  // signed in: saves straight away
  await page.goto(BASE + '/search?graded=raw');
  await page.click('#saveSearch'); await wait(500);
  check('signed in: Save search saves right away', mock.state.saved.length === 2 && /Saved/.test(await page.textContent('#saveMsg')));
  // alert-email link
  await page.goto(BASE + `/search?saved=${mock.state.saved[1].id}`);
  await page.waitForURL(/graded=raw/);
  check('alert email link opens the saved search', /sort=newest/.test(page.url()));
  await page.goto(BASE + '/account'); await page.waitForSelector('.saved-row');
  await page.click('.saved-row >> nth=0 >> [data-act=delete]'); await wait(300);
  check('remove a saved search', mock.state.saved.length === 1);
  await page.click('#signOut'); await wait(300);
  check('sign out', await page.isVisible('#signedOut'));
  check('account: no sideways scroll', await noSideScroll());

  // ── holds ──
  const notifies = [];
  await page.route('**/.netlify/functions/hold-notify-now', r => { notifies.push(JSON.parse(r.request().postData() || '{}')); r.fulfill({ body: '{}' }); });
  page.on('dialog', dlg => dlg.accept());
  await page.goto(BASE + CHAR_URL);
  check('hold: button and how it works shown on an active card', await page.isVisible('#holdBtn')
    && /Nothing is charged on CardShow/.test(await page.textContent('#holdStart')));
  await page.click('#holdBtn');
  await page.waitForURL(/\/account\?next=/);
  await page.fill('#authForm [name=email]', 'buyer@example.test'); await page.fill('#authForm [name=password]', 'password123');
  await page.click('#authSubmit');
  await page.waitForURL(/hold=1/);
  await page.waitForSelector('#holdForm:not([hidden])');
  check('hold: after sign-in, back on the card with the form open, contact prefilled with the email',
    (await page.inputValue('#holdForm [name=contact]')) === 'buyer@example.test');
  await page.fill('#holdForm [name=name]', '');
  await page.click('#holdSubmit');
  check('hold: name required', mock.state.holdCalls.length === 0);
  await page.fill('#holdForm [name=name]', 'Alex P'); await page.fill('#holdForm [name=note]', 'Saturday works');
  await page.click('#holdSubmit');
  await page.waitForSelector('#holdMine:not([hidden])');
  await wait(300);
  check('hold: placed with name, contact, note; shown as yours with the end time; dealer emailed at once',
    mock.state.holdCalls[0]?.p_name === 'Alex P' && mock.state.holdCalls[0]?.p_contact === 'buyer@example.test'
    && mock.state.holdCalls[0]?.p_note === 'Saturday works' && /Until /.test(await page.textContent('#holdUntil'))
    && /Done/.test(await page.textContent('#holdMsg')) && notifies[0]?.reservation_id === mock.state.holds[0].id
    && await page.isHidden("#holdForm"), JSON.stringify({ msg: await page.textContent("#holdMsg"), until: await page.textContent("#holdUntil"), form: await page.isHidden("#holdForm") }));
  await page.goto(BASE + CHAR_URL);
  await page.waitForSelector('#holdMine:not([hidden])');
  check('hold: reopening the card shows it is held for you, not for "another buyer"', await page.isHidden('#holdOther')
    && (await page.locator('.chip-hold').count()) === 0);
  check('hold: no sideways scroll', await noSideScroll());
  await page.goto(BASE + '/account');
  await page.waitForSelector('.hold-row');
  const hr = await page.textContent('.hold-row');
  check('account: your holds lists it with dealer contact and the end time', /Charizard/.test(hr) && /On hold until/.test(hr) && /WhatsApp/.test(hr) && /Table 12/.test(hr), hr);
  await page.click('.hold-row [data-act=cancel]');
  await page.waitForSelector('.hold-row.ended');
  check('account: cancel a hold; the dealer is told', mock.state.holds[0].status === 'released' && /You cancelled/.test(await page.textContent('.hold-row'))
    && notifies.length === 2);
  await page.goto(BASE + '/c/33333333-3333-4333-8333-333333333333-wemby-prizm-bgs-9-5');
  check('a card someone else holds: no Hold button, says so', (await page.locator('#holdBtn').count()) === 0
    && /Another buyer is holding/.test(await page.textContent('#holdBox')));
  await page.goto(BASE + '/c/44444444-4444-4444-8444-444444444444-sold-card');
  check('a sold card has no hold box', (await page.locator('#holdBox').count()) === 0);
  await page.goto(BASE + '/account'); await page.click('#signOut'); await wait(300);

  // ── offers ──
  const onotes = [];
  await page.route('**/.netlify/functions/offer-notify-now', r => { onotes.push(JSON.parse(r.request().postData() || '{}')); r.fulfill({ body: '{}' }); });
  await page.goto(BASE + CHAR_URL);
  check('offer: Make an offer shown on an active card that takes offers', await page.isVisible('#offerBtn'));
  await page.click('#offerBtn');
  await page.waitForURL(/\/account\?next=/);
  await page.fill('#authForm [name=email]', 'buyer@example.test'); await page.fill('#authForm [name=password]', 'password123');
  await page.click('#authSubmit');
  await page.waitForURL(/offer=1/);
  await page.waitForSelector('#offerForm:not([hidden])');
  check('offer: after sign-in, back on the card with the offer form open and contact prefilled',
    (await page.inputValue('#offerForm [name=contact]')) === 'buyer@example.test' && (await page.inputValue('#offerForm [name=name]')) === 'Alex P');
  await page.fill('#offerForm [name=amount]', '20,000');
  await page.click('#offerSubmit');
  check('offer: above the asking price stopped on the page', /more than the asking price/.test(await page.textContent('#offerMsg')) && mock.state.offerCalls.filter(c => c.name === 'make_offer').length === 0,
    JSON.stringify({ msg: await page.textContent('#offerMsg'), calls: mock.state.offerCalls }));
  await page.fill('#offerForm [name=amount]', '$15,000');
  await page.click('#offerSubmit');
  await page.waitForSelector('#offerMine:not([hidden])'); await wait(300);
  check('offer: sent in cents; shown as waiting for the dealer; dealer emailed at once',
    mock.state.offerCalls.find(c => c.name === 'make_offer')?.p_amount_cents === 1500000 && /Your offer: \$15,000/.test(await page.textContent('#offerHead'))
    && /Waiting for the dealer/.test(await page.textContent('#offerSub')) && onotes[0]?.offer_id === mock.state.offers[0].id
    && await page.isHidden('#offerStart') && await page.isVisible('#holdBtn'),
    JSON.stringify({ calls: mock.state.offerCalls, head: await page.textContent('#offerHead'), sub: await page.textContent('#offerSub'), onotes }));
  await page.goto(BASE + '/account'); await page.waitForSelector('#offers .hold-row');
  check('account: your offers lists it as waiting', /waiting for the dealer/.test(await page.textContent('#offers')));
  await page.click('#offers [data-act=withdraw]'); await wait(400);
  check('account: withdraw an offer', mock.state.offers[0].status === 'withdrawn' && /You withdrew it/.test(await page.textContent('#offers')));
  await page.goto(BASE + CHAR_URL); await page.waitForSelector('#offerBtn');
  await page.click('#offerBtn'); await page.waitForSelector('#offerForm:not([hidden])');
  await page.fill('#offerForm [name=amount]', '15000'); await page.click('#offerSubmit');
  await page.waitForSelector('#offerMine:not([hidden])');
  const o2 = mock.state.offers[1];
  Object.assign(o2, { status: 'countered', amount_cents: 1700000, last_by: 'dealer', moves: 2, history: [...o2.history, { by: 'dealer', cents: 1700000 }] });
  await page.goto(BASE + CHAR_URL); await page.waitForSelector('#offerAnswer:not([hidden])');
  check('offer: dealer counter shown with Accept / Counter / Decline and your offer',
    /countered at \$17,000/.test(await page.textContent('#offerHead')) && /You offered \$15,000/.test(await page.textContent('#offerSub'))
    && (await page.textContent('#offerAccept')) === 'Accept $17,000' && await page.isVisible('#offerCounterBtn'));
  await page.click('#offerCounterBtn'); await page.fill('#offerCounterForm [name=amount]', '18000');
  await page.click('#offerCounterSend'); await wait(300);
  check('offer: counter above the dealer\'s is refused', /less than the dealer/.test(await page.textContent('#offerMsg')));
  await page.fill('#offerCounterForm [name=amount]', '16000'); await page.click('#offerCounterSend');
  await page.waitForFunction(() => /Your offer: \$16,000/.test(document.getElementById('offerHead')?.textContent || ''));
  check('offer: counter sent; back to waiting; dealer emailed', o2.amount_cents === 1600000 && o2.status === 'pending' && onotes.some(n => n.offer_id === o2.id));
  Object.assign(o2, { status: 'countered', amount_cents: 1650000, last_by: 'dealer', moves: 3, history: [...o2.history, { by: 'dealer', cents: 1650000 }] });
  await page.goto(BASE + CHAR_URL); await page.waitForSelector('#offerAnswer:not([hidden])');
  check('offer: no counter button on the last move', await page.isHidden('#offerCounterBtn'));
  await page.click('#offerAccept');
  await page.waitForSelector('#holdMine:not([hidden])');
  check('offer: accepting makes it a hold for you at the agreed price', /agreed price of \$16,500/.test(await page.textContent('#holdMine'))
    && await page.isHidden('#offerBox') && /on hold for you at \$16,500/.test(await page.textContent('#holdMsg')));
  check('offer: no sideways scroll', await noSideScroll());
  await page.goto(BASE + CHAR_URL); await page.waitForSelector('#holdMine:not([hidden])');
  check('offer: reopening shows the hold at the agreed price', /agreed price of \$16,500/.test(await page.textContent('#holdMine')));
  await page.goto(BASE + '/account'); await page.waitForSelector('#offers .hold-row');
  check('account: accepted offer and the hold with its price', /Accepted · now a hold/.test(await page.textContent('#offers'))
    && /agreed \$16,500/.test(await page.textContent('#holds')));
  await page.click('#holds .hold-row:not(.ended) [data-act=cancel]'); await page.waitForFunction(() => !document.querySelector('#holds .hold-row:not(.ended)'));
  check('account: an offer hold can be cancelled like any hold', mock.state.holds.at(-1).status === 'released');
  await page.goto(BASE + '/c/22222222-2222-4222-8222-222222222222-2024-prizm-jayden-daniels-silver');
  check('offer: no offer box on a card that takes no offers', (await page.locator('#offerBox').count()) === 0 && await page.isVisible('#holdBtn'));
  await page.goto(BASE + '/c/33333333-3333-4333-8333-333333333333-wemby-prizm-bgs-9-5');
  check('offer: no offer box on a held card', (await page.locator('#offerBox').count()) === 0);
  // The dealer's offer rules counter at once (20261211120000): the answer buttons show straight away.
  mock.all.find(x => x.id === '22222222-2222-4222-8222-222222222222').accepts_offers = true;
  mock.state.autoCounterCents = 4000;
  await page.goto(BASE + '/c/22222222-2222-4222-8222-222222222222-2024-prizm-jayden-daniels-silver'); await page.waitForSelector('#offerBtn');
  await page.click('#offerBtn'); await page.waitForSelector('#offerForm:not([hidden])');
  await page.fill('#offerForm [name=amount]', '30'); await page.click('#offerSubmit');
  await page.waitForSelector('#offerAnswer:not([hidden])');
  check('offer: an automatic counter shows at once with Accept / Counter / Decline', /countered at \$40/.test(await page.textContent('#offerHead'))
    && /You offered \$30/.test(await page.textContent('#offerSub')) && (await page.textContent('#offerAccept')) === 'Accept $40'
    && await page.isVisible('#offerCounterBtn') && /The dealer countered at \$40/.test(await page.textContent('#offerMsg')));
  delete mock.state.autoCounterCents;
  mock.state.offers.at(-1).status = 'withdrawn';
  mock.all.find(x => x.id === '22222222-2222-4222-8222-222222222222').accepts_offers = false;
  await page.goto(BASE + '/account'); await page.click('#signOut'); await wait(300);

  // ── bundle offers: several cards from one dealer, one price ──
  const JAY = '22222222-2222-4222-8222-222222222222', WEM = '33333333-3333-4333-8333-333333333333';
  const JAY_URL = '/c/22222222-2222-4222-8222-222222222222-2024-prizm-jayden-daniels-silver';
  const WEM_URL = '/c/33333333-3333-4333-8333-333333333333-wemby-prizm-bgs-9-5';
  const jay = mock.all.find(x => x.id === JAY), wem = mock.all.find(x => x.id === WEM);
  jay.accepts_offers = true; wem.listing_status = 'active';
  await page.goto(BASE + '/account'); await page.waitForSelector('#authForm');
  await page.fill('#authForm [name=email]', 'buyer@example.test'); await page.fill('#authForm [name=password]', 'password123');
  await page.click('#authSubmit'); await page.waitForSelector('#signedIn:not([hidden])');
  await page.goto(BASE + CHAR_URL); await page.waitForSelector('#bundleBtn');
  await page.click('#bundleBtn'); await wait(200);
  check('bundle: add a card; the bar shows the bundle from this dealer', /Bundle: 1 card from Dealer A · asking \$18,000/.test(await page.textContent('#bundleBar'))
    && (await page.textContent('#bundleBtn')).includes('In your bundle'));
  await page.goto(BASE + JAY_URL); await page.waitForSelector('#bundleBtn');
  check('bundle: another dealer\'s card shows no bar for the first dealer\'s bundle', await page.isHidden('#bundleBar'));
  await page.click('#bundleBtn'); await wait(200);   // confirm "start a new bundle" (dialogs are accepted)
  await page.goto(BASE + WEM_URL); await page.waitForSelector('#bundleBtn');
  await page.click('#bundleBtn'); await wait(200);
  check('bundle: a second card from the same dealer; total asking', /Bundle: 2 cards from Dealer B · asking \$945/.test(await page.textContent('#bundleBar')),
    await page.textContent('#bundleBar'));
  await page.goto(BASE + '/d/dealer_b'); await wait(300);
  check('bundle: the bar shows on the dealer\'s storefront too', /2 cards from Dealer B/.test(await page.textContent('#bundleBar')));
  await page.click('#bundleBar a'); await page.waitForURL(/\/bundle$/);
  await page.waitForFunction(() => document.querySelectorAll('#bList li').length === 2);
  check('bundle page: both cards, the total, name and contact prefilled', /\$945/.test(await page.textContent('#bTotal'))
    && (await page.inputValue('#bForm [name=contact]')) === 'buyer@example.test' && (await page.inputValue('#bForm [name=name]')) === 'Alex P');
  await page.fill('#bForm [name=amount]', '1,000'); await page.click('#bSubmit'); await wait(200);
  check('bundle page: above the total stopped on the page', /more than the cards/.test(await page.textContent('#bMsg'))
    && !mock.state.offerCalls.some(c => c.name === 'make_bundle_offer'));
  await page.fill('#bForm [name=amount]', '800'); await page.click('#bSubmit');
  await page.waitForSelector('#bDone:not([hidden])'); await wait(300);
  const bcall = mock.state.offerCalls.find(c => c.name === 'make_bundle_offer');
  check('bundle page: one offer for both cards in cents; dealer emailed; bundle cleared',
    JSON.stringify(bcall?.p_listing_ids) === JSON.stringify([JAY, WEM]) && bcall.p_amount_cents === 80000
    && /Offer sent/.test(await page.textContent('#bMsg')) && onotes.some(n => n.offer_id === mock.state.offers.at(-1).id)
    && (await page.evaluate(() => localStorage.getItem('cardshowBundle'))) === null, JSON.stringify(bcall));
  await page.goto(BASE + WEM_URL); await page.waitForSelector('#offerMine:not([hidden])');
  check('listing page: shows the bundle offer the card is in', /Your offer on a bundle: \$800 for 2 cards/.test(await page.textContent('#offerHead')));
  await page.goto(BASE + '/account'); await page.waitForSelector('#offers .hold-row');
  check('account: the bundle offer, "+ 1 more", bundle of 2', /\+ 1 more/.test(await page.textContent('#offers')) && /Bundle of 2 cards/.test(await page.textContent('#offers')));
  check('bundle: no sideways scroll on the account page', await noSideScroll());
  // a card in a saved bundle that's no longer for sale is marked and blocks sending
  wem.listing_status = 'reserved';
  await page.evaluate(([a, b]) => localStorage.setItem('cardshowBundle', JSON.stringify({ dealer: { handle: 'dealer_b', name: 'Dealer B' },
    items: [{ id: a, title: 'JD', price_cents: 4500, url: '/c/' + a }, { id: b, title: 'Wemby', price_cents: 90000, url: '/c/' + b }] })), [JAY, WEM]);
  await page.goto(BASE + '/bundle'); await page.waitForFunction(() => /No longer for sale/.test(document.getElementById('bList')?.textContent || ''));
  check('bundle page: a card no longer for sale is marked; sending is blocked until it\'s taken out', await page.isDisabled('#bSubmit')
    && /Take out the card/.test(await page.textContent('#bWarn')));
  await page.click('#bList li.gone [data-act=drop]'); await wait(200);
  check('bundle page: one card left → asks for another card', await page.isDisabled('#bSubmit') && /at least one more card/.test(await page.textContent('#bWarn')));
  check('bundle page: no sideways scroll', await noSideScroll());
  await page.evaluate(() => localStorage.removeItem('cardshowBundle'));
  jay.accepts_offers = false; wem.listing_status = 'reserved';
  await page.goto(BASE + '/account'); await page.click('#signOut'); await wait(300);

  // ── + Bundle on search / storefront / show tiles ──
  await page.goto(BASE + '/search'); await page.waitForSelector('.grid .tile');
  check('tiles: + Bundle only on active cards that take offers', (await page.locator(`.tile-bundle[data-id="${CHAR}"]`).count()) === 1
    && (await page.locator(`.tile-bundle[data-id="${JAY}"]`).count()) === 0 && (await page.locator('.grid .tile').count()) >= 2);
  await page.click(`.tile-bundle[data-id="${CHAR}"]`); await wait(250);
  check('tiles: tapping + Bundle adds the card without opening it; bar + message', /\/search$/.test(page.url())
    && (await page.getAttribute(`.tile-bundle[data-id="${CHAR}"]`, 'aria-pressed')) === 'true'
    && /1 card from Dealer A/.test(await page.textContent('#bundleBar')) && /Added/.test(await page.textContent('#bundleMsg')));
  check('tiles: no sideways scroll with the bundle bar', await noSideScroll());
  jay.accepts_offers = true; wem.listing_status = 'active';
  await page.goto(BASE + '/search'); await page.waitForSelector(`.tile-bundle[data-id="${JAY}"]`);
  check('tiles: the bundle is remembered across pages', (await page.getAttribute(`.tile-bundle[data-id="${CHAR}"]`, 'aria-pressed')) === 'true');
  await page.click(`.tile-bundle[data-id="${JAY}"]`); await wait(250);   // another dealer → "start a new bundle?" (accepted)
  const nb = await page.evaluate(() => JSON.parse(localStorage.getItem('cardshowBundle') || 'null'));
  check('tiles: a card from another dealer starts a new bundle instead of mixing dealers', nb?.dealer?.handle === 'dealer_b'
    && JSON.stringify(nb.items.map(i => i.id)) === JSON.stringify([JAY])
    && (await page.getAttribute(`.tile-bundle[data-id="${CHAR}"]`, 'aria-pressed')) === 'false', JSON.stringify(nb));
  await page.goto(BASE + '/d/dealer_b'); await page.waitForSelector(`.tile-bundle[data-id="${WEM}"]`);
  await page.click(`.tile-bundle[data-id="${WEM}"]`); await wait(250);
  check('storefront tiles: second card from the same dealer → 2 cards, total', /2 cards from Dealer B · asking \$945/.test(await page.textContent('#bundleBar')));
  await page.click(`.tile-bundle[data-id="${WEM}"]`); await wait(250);
  check('storefront tiles: tapping again takes it out', /1 card from Dealer B/.test(await page.textContent('#bundleBar'))
    && (await page.getAttribute(`.tile-bundle[data-id="${WEM}"]`, 'aria-pressed')) === 'false');
  await page.click(`.tile-bundle[data-id="${WEM}"]`); await wait(250);
  await page.goto(BASE + '/d/dealer_a'); await wait(300);
  check('another dealer\'s storefront doesn\'t show dealer B\'s bundle bar', await page.isHidden('#bundleBar'));
  // an old saved bundle that mixes dealers: the bundle page marks the stray card and won't send
  await page.evaluate(([a, c]) => localStorage.setItem('cardshowBundle', JSON.stringify({ dealer: { handle: 'dealer_b', name: 'Dealer B' },
    items: [{ id: a, title: 'JD', price_cents: 4500, url: '/c/' + a }, { id: c, title: 'Charizard', price_cents: 1800000, url: '/c/' + c }] })), [JAY, CHAR]);
  await page.goto(BASE + '/bundle'); await page.waitForFunction(() => /one dealer’s cards/.test(document.getElementById('bList')?.textContent || ''));
  check('bundle page: a card from another dealer is marked and sending is blocked', await page.isDisabled('#bSubmit')
    && /From Dealer A, not Dealer B/.test(await page.textContent('#bList')));
  await page.goto(BASE + '/search'); await page.waitForSelector('#bundleBar:not([hidden])');
  await page.click('#bundleClear'); await wait(250);
  check('bundle bar: Clear empties the bundle', await page.isHidden('#bundleBar') && (await page.evaluate(() => localStorage.getItem('cardshowBundle'))) === null);
  jay.accepts_offers = false; wem.listing_status = 'reserved';

  // ── Buy now / orders ──
  {
    const char = mock.all.find(x => x.id === CHAR);
    char.listing_status = 'active'; mock.state.holds = []; mock.state.offers = []; mock.state.orders = [];
    await page.evaluate(() => { localStorage.removeItem('cardshowBundle'); localStorage.removeItem('cardshowShipTo'); });
    await page.goto(BASE + '/account'); await wait(300);
    if (await page.isVisible('#signOut')) { await page.click('#signOut'); await wait(300); }
    const ornotes = [];
    await page.route('**/.netlify/functions/order-notify-now', r => { ornotes.push(JSON.parse(r.request().postData() || '{}')); r.fulfill({ body: '{}' }); });
    await page.goto(BASE + CHAR_URL);
    check('buy: Buy now with the price on an active card, explains paying the dealer', /Buy now · \$18,000/.test(await page.textContent('#buyBtn'))
      && /CardShow charges you nothing/.test(await page.textContent('#buyStart')));
    await page.click('#buyBtn');
    await page.waitForURL(/\/account\?next=/);
    await page.fill('#authForm [name=email]', 'buyer@example.test'); await page.fill('#authForm [name=password]', 'password123');
    await page.click('#authSubmit');
    await page.waitForURL(/buy=1/);
    await page.waitForSelector('#buyForm:not([hidden])');
    check('buy: back on the card with the form open, ship chosen, address asked, total with shipping',
      (await page.inputValue('#buyForm [name=contact]')) === 'buyer@example.test' && await page.isVisible('#buyAddr')
      && /\$18,005 total \(\$5 shipping\)/.test(await page.textContent('#buyTotal')), await page.textContent('#buyTotal'));
    await page.fill('#buyForm [name=name]', 'Alex P'); await page.fill('#buyForm [name=line1]', '1 Main St'); await page.fill('#buyForm [name=city]', 'Austin');
    await page.fill('#buyForm [name=state]', 'tx'); await page.fill('#buyForm [name=postal]', '12');
    await page.click('#buySubmit'); await wait(400);
    check('buy: a bad address is refused with a message', /Check the address/.test(await page.textContent('#buyMsg')) && mock.state.orders.length === 0);
    await page.fill('#buyForm [name=postal]', '78701');
    await page.click('#buySubmit');
    await page.waitForSelector('#orderMine:not([hidden])');
    const oc = mock.state.orderCalls.filter(c => c.name === 'place_order').at(-1);
    check('buy: order placed (ship, address with the state in capitals), shown as waiting for the dealer, dealer emailed',
      oc?.p_fulfillment === 'ship' && oc.p_ship_to?.state === 'TX' && oc.p_ship_to?.name === 'Alex P' && /Waiting for Dealer A to confirm/.test(await page.textContent('#orderStatus'))
      && ornotes.some(n => n.order_id === mock.state.orders[0].id) && await page.isHidden('#holdBox') && await page.isVisible('#orderCancel'),
      JSON.stringify({ oc, st: await page.textContent('#orderStatus') }));
    check('buy: no sideways scroll', await noSideScroll());
    // the dealer confirms
    Object.assign(mock.state.orders[0], { status: 'awaiting_payment', pay_by: new Date(Date.now() + 864e5).toISOString(),
      payment: { methods: [{ kind: 'venmo', value: 'dealer-a' }, { kind: 'zelle', value: 'a@example.test' }], note: 'Put the order # in the note' } });
    await page.goto(BASE + CHAR_URL); await page.waitForSelector('#orderMine:not([hidden])');
    const ven = await page.getAttribute('#orderPay a', 'href');
    check('confirmed: pay links with the total filled in, Zelle and the note shown; Buy now gone',
      ven === 'https://venmo.com/dealer-a?txn=pay&amount=18005.00' && /Zelle: a@example\.test/.test(await page.textContent('#orderPay'))
      && /order #/.test(await page.textContent('#orderPayNote')) && /Confirmed\. Pay Dealer A/.test(await page.textContent('#orderStatus'))
      && (await page.locator('#buyBtn').count()) === 0, String(ven));
    await page.goto(BASE + '/account#orders'); await page.waitForSelector('#orders .hold-row');
    let orow = await page.textContent('#orders .hold-row');
    check('account: your orders lists it with the total and a Venmo link', /Charizard/.test(orow) && /\$18,005/.test(orow)
      && (await page.getAttribute('#orders .hold-row a[href^="https://venmo"]', 'href'))?.includes('amount=18005.00'), orow);
    await page.click('#orders [data-act=cancel]');
    await page.waitForSelector('#orders .hold-row.ended');
    check('account: cancel an order; the dealer is told', mock.state.orders[0].status === 'cancelled' && /You cancelled it/.test(await page.textContent('#orders .hold-row'))
      && ornotes.filter(n => n.order_id === mock.state.orders[0].id).length >= 2);
    // pickup
    char.listing_status = 'active';
    await page.goto(BASE + CHAR_URL); await page.click('#buyBtn'); await page.waitForSelector('#buyForm:not([hidden])');
    check('pickup: name and address remembered', (await page.inputValue('#buyForm [name=name]')) === 'Alex P' && (await page.inputValue('#buyForm [name=postal]')) === '78701');
    await page.check('#buyForm input[value=local_pickup]');
    check('pickup: no address, pay at pickup', await page.isHidden('#buyAddr') && /pay at pickup/.test(await page.textContent('#buyTotal')));
    await page.click('#buySubmit'); await page.waitForSelector('#orderMine:not([hidden])');
    const pc = mock.state.orderCalls.filter(c => c.name === 'place_order').at(-1);
    check('pickup: order sent without an address; pickup show, table and code shown', pc.p_fulfillment === 'local_pickup' && pc.p_ship_to === null
      && /Monster Show, table 12/.test(await page.textContent('#orderPickup')) && /482913/.test(await page.textContent('#orderPickup')));
    // shipped → Got it
    Object.assign(mock.state.orders[1], { status: 'shipped', carrier: 'USPS', tracking_number: '9400 1' });
    await page.goto(BASE + CHAR_URL); await page.waitForSelector('#orderGot:not([hidden])');
    check('shipped: carrier and tracking shown, no cancel', /USPS · tracking 9400 1/.test(await page.textContent('#orderStatus')) && await page.isHidden('#orderCancel'));
    await page.click('#orderGot'); await wait(300);
    check('Got it: order completed', mock.state.orders[1].status === 'completed' && /Order complete/.test(await page.textContent('#orderHead')));
    // a hold (from an offer) becomes an order at the agreed price
    mock.state.orders = []; char.listing_status = 'reserved';
    mock.state.holds.push({ id: 'ae000000-0000-4000-8000-000000000001', listing_id: CHAR, status: 'active', agreed_cents: 1500000, from_offer: true,
      created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 864e5).toISOString() });
    await page.goto(BASE + CHAR_URL); await page.waitForSelector('#holdMine:not([hidden])');
    await page.click('#holdBuy'); await page.waitForSelector('#buyForm:not([hidden])');
    check('hold → buy: total at the agreed price', /\$15,005 total/.test(await page.textContent('#buyTotal')), await page.textContent('#buyTotal'));
    await page.check('#buyForm input[value=ship]');
    await page.click('#buySubmit'); await page.waitForSelector('#orderMine:not([hidden])');
    check('hold → buy: the hold becomes the order at $15,000', mock.state.orders[0]?.subtotal_cents === 1500000 && mock.state.holds.at(-1).status === 'converted'
      && await page.isHidden('#holdBox'));
    mock.state.orders = []; mock.state.holds = []; char.listing_status = 'active';
    await page.goto(BASE + '/account'); await page.click('#signOut'); await wait(300);
  }

  // ── stack sale: Take replaces Buy now and Hold while the card is in a live sale ──
  {
    const char = mock.all.find(x => x.id === CHAR);
    mock.state.takeLive.add(CHAR);
    const snotes = [];
    await page.route('**/.netlify/functions/stack-notify-now', r => { snotes.push(JSON.parse(r.request().postData() || '{}')); r.fulfill({ body: '{}' }); });
    await page.goto(BASE + CHAR_URL);
    check('take: Take button with the price, live sale link; no Buy now or Hold', /Take · \$18,000/.test(await page.textContent('#takeBtn'))
      && (await page.getAttribute('.take-live a', 'href')) === '/e/thfstack26' && /#thfstack26/.test(await page.textContent('.take-live'))
      && (await page.locator('#buyBtn').count()) === 0 && (await page.locator('#holdBtn').count()) === 0
      && /First to tap Take gets it/.test(await page.textContent('#takeStart')));
    const tb = await page.locator('#takeBtn').boundingBox();
    check('take: button is at least 44px tall', tb && tb.height >= 44, JSON.stringify(tb));
    check('take: no sideways scroll', await noSideScroll());
    await page.click('#takeBtn');
    await page.waitForURL(/\/account\?next=/);
    await page.fill('#authForm [name=email]', 'buyer@example.test'); await page.fill('#authForm [name=password]', 'password123');
    await page.click('#authSubmit');
    await page.waitForURL(/take=1/);
    await page.waitForSelector('#takeForm:not([hidden])');
    check('take: back on the card with the form open and contact filled', (await page.inputValue('#takeForm [name=contact]')) === 'buyer@example.test');
    await page.fill('#takeForm [name=name]', 'Alex P'); await page.fill('#takeForm [name=x]', 'not ok!!');
    await page.click('#takeSubmit'); await page.waitForSelector('#takeMsg:not([hidden])');
    check('take: a bad X handle is explained', /doesn’t look like an X handle/.test(await page.textContent('#takeMsg')));
    await page.fill('#takeForm [name=x]', '@alex_p');
    await page.click('#takeSubmit'); await page.waitForSelector('#takeMine:not([hidden])');
    const tellHref = await page.getAttribute('#takeTell', 'href');
    const tellText = decodeURIComponent((tellHref || '').split('text=')[1] || '');
    check('take: in your stack, with the stack total and a "Tell @seller on X" post', mock.state.stackCalls.some(c => c.name === 'take_listing' && c.p_x_handle === '@alex_p')
      && /In your stack/.test(await page.textContent('#takeMine')) && /1 card, \$18,000/.test(await page.textContent('#takeMineSub'))
      && /Tell @dealera_cards on X/.test(await page.textContent('#takeTell'))
      && /^https:\/\/x\.com\/intent\/post\?text=/.test(tellHref || '') && /^take 1999 Pokemon Base Set Charizard/.test(tellText)
      && /@dealera_cards #thfstack26/.test(tellText) && tellText.includes(CHAR_URL), tellText);
    check('take: the seller is emailed at once', snotes.some(n => n.stack_id === 'ac000000-0000-4000-8000-000000000001'));
    await page.reload(); await page.waitForSelector('#takeMine:not([hidden])');
    check('take: after a reload it still shows as yours (live state, not the cached page)', await page.isHidden('#takeStart'));
    await page.click('#takeRelease'); await page.waitForSelector('#takeStart:not([hidden])');
    check('take: let it go puts it back on sale', char.listing_status === 'active' && /back on sale/.test(await page.textContent('#takeMsg')));
    // Someone else took it first.
    char.listing_status = 'reserved'; mock.state.takes = [];
    await page.reload(); await page.waitForSelector('#takeTaken:not([hidden])');
    check('take: taken by someone else says so, no Take button', /Taken/.test(await page.textContent('#takeTaken')) && await page.isHidden('#takeStart'));
    char.listing_status = 'active';
    await page.reload(); await page.waitForSelector('#takeBtn');
    await page.click('#takeBtn'); await page.waitForSelector('#takeForm:not([hidden])');
    check('take: the X handle is remembered on this device', (await page.inputValue('#takeForm [name=x]')) === '@alex_p');
    await page.click('#takeSubmit'); await page.waitForSelector('#takeMine:not([hidden])');
    // Your stacks on the account page.
    await page.goto(BASE + '/account#stacks'); await page.waitForSelector('#stacksWrap:not([hidden]) .hold-row');
    const st = await page.textContent('#stacks');
    check('account: Your stacks shows the sale, seller, X handle, card, total + shipping, G&S note',
      /#thfstack26 · Dealer A/.test(st) && /@dealera_cards/.test(st) && /Charizard/.test(st) && /1 card · \$18,000 \+ \$5 shipping/.test(st)
      && /Goods & Services adds 3%/.test(st), st);
    await page.fill('.stack-pay [name=name]', 'Alex P'); await page.fill('.stack-pay [name=line1]', '1 Main St');
    await page.fill('.stack-pay [name=city]', 'Austin'); await page.fill('.stack-pay [name=state]', 'tx'); await page.fill('.stack-pay [name=postal]', '12');
    await page.click('.stack-pay button'); await page.waitForSelector('#acctMsg:not([hidden])');
    check('account: a bad address is explained', /Check the address/.test(await page.textContent('#acctMsg')));
    await page.fill('.stack-pay [name=postal]', '78701');
    await page.click('.stack-pay button');
    await page.waitForFunction(() => /seller will send your total/.test(document.getElementById('acctMsg')?.textContent || ''));
    check('account: Send me my total sends the address and asks the seller', mock.state.stackShipTo?.state === 'TX' && mock.state.stackShipTo?.postal === '78701'
      && /You asked for your total/.test(await page.textContent('#stacks')) && snotes.length >= 2);
    const sb = await page.locator('.stack-pay button').boundingBox();
    check('account: no sideways scroll; button 44px', await noSideScroll() && sb && sb.height >= 44, JSON.stringify(sb));
    // An invoice is an order: pay links and the stack wording.
    mock.state.orders = [{ id: 'ae000000-0000-4000-8000-000000000001', status: 'awaiting_payment', source: 'x_stack', fulfillment: 'ship',
      listing_ids: [CHAR], subtotal_cents: 1800000, shipping_cents: 500, payment_fee_cents: 54015, payment_fee_pct: 3,
      event: { hashtags: ['thfstack26'] }, pay_by: new Date(Date.now() + 86400000).toISOString(), ship_to: { state: 'TX' },
      payment: { methods: [{ kind: 'paypal', value: 'DealerA' }] }, created_at: new Date().toISOString() }];
    await page.goto(BASE + '/account'); await page.waitForSelector('#orders .hold-row');
    const ot = await page.textContent('#orders');
    check('account: the invoice shows as "Your stack total from #thfstack26" with a pay link', /Your stack total from #thfstack26/.test(ot)
      && /Goods & Services adds 3%/.test(ot) && (await page.locator('#orders a[href*="paypal.me/DealerA/18005.00"]').count()) === 1, ot);
    check('invoice: cards, shipping, both ways to pay with totals, the handle with Copy', /Cards \$18,000 · Shipping \$5/.test(ot)
      && /Friends & Family · \$18,005/.test(ot) && /Goods & Services · \$18,545\.15/.test(ot) && /paypal\.me\/DealerA/.test(ot)
      && (await page.locator('#orders button[data-act="copy"]').count()) === 1, ot);
    await page.check('#orders input[value="gs"]'); await page.waitForSelector('#orders a[href*="paypal.me/DealerA/18545.15"]');
    check('invoice: Goods & Services puts the fee into the pay link and the total', /Total \$18,545\.15/.test(await page.textContent('#orders')));
    const onotes = [];
    await page.route('**/.netlify/functions/order-notify-now', r => { onotes.push(1); r.fulfill({ body: '{}' }); });
    await page.click('#orders button[data-act="ipaid"]');
    await page.waitForFunction(() => /seller has been told/.test(document.getElementById('acctMsg')?.textContent || ''));
    const bpc = mock.state.orderCalls.filter(c => c.name === 'order_buyer_paid').pop();
    check('invoice: I paid sends Goods & Services and the app; the seller is told', bpc?.p_how === 'gs' && bpc?.p_method === 'PayPal' && onotes.length === 1
      && /You said you paid \$18,545\.15/.test(await page.textContent('#orders')), JSON.stringify(bpc));
    const ib = await page.locator('#orders button[data-act="ipaid"]').boundingBox();
    check('invoice: no sideways scroll; I paid 44px', await noSideScroll() && !!ib && ib.height >= 44);
    mock.state.orders[0] = { ...mock.state.orders[0], status: 'shipped', tracking_number: '9400111', carrier: 'USPS', has_ship_photo: true };
    await page.route('**/.netlify/functions/order-ship-photo', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ url: BASE + '/search' }) }));
    await page.reload(); await page.waitForSelector('#orders button[data-act="photo"]');
    const pop = page.waitForEvent('popup');
    await page.click('#orders button[data-act="photo"]');
    check('shipped stack: tracking shown; See the package photo opens a signed link', /tracking 9400111/.test(await page.textContent('#orders')) && !!(await pop.catch(() => null)));
    mock.state.orders = []; mock.state.takes = []; mock.state.takeLive.clear(); mock.state.stackShipTo = undefined; mock.state.invoiceAsked = undefined;
    char.listing_status = 'active';
    await page.goto(BASE + CHAR_URL); await page.waitForSelector('#buyBtn');
    check('take: once the sale is over, Buy now and Hold are back', (await page.locator('#takeBox').count()) === 0 && await page.isVisible('#holdBtn'));
    await page.goto(BASE + '/account'); await page.click('#signOut'); await wait(300);
  }

  // ── Claimed on X: a claim link (/k/<code>) adds the seller's held cards to the buyer's account ──
  {
    const char = mock.all.find(x => x.id === CHAR);
    mock.state.claim = { code: 'abcd1234efgh5678', x: 'Bo_Buys', ids: [CHAR] };
    let res2 = await page.goto(BASE + '/k/abcd1234efgh5678'); await page.waitForSelector('#kBody:not([hidden])');
    const kt = (await page.textContent('.claim')).replace(/\s+/g, ' ');
    check('claim link: cards held for the X handle, dealer, sale, total; noindex, not cached', /Cards held for @Bo_Buys/.test(kt) && /Dealer A is holding these cards for you from #thfstack26 on X/.test(kt)
      && /\$18,000/.test(kt) && /no-store/.test(res2.headers()['cache-control'] || '') && /noindex/.test(await page.getAttribute('meta[name=robots]', 'content') || ''), kt.slice(0, 300));
    check('claim link: signed out → sign in to add them, coming back here', /\/account\?next=%2Fk%2Fabcd1234efgh5678/.test(await page.getAttribute('#kSignIn', 'href')));
    await page.click('#kSignIn'); await page.waitForURL(/\/account\?next=/);
    await page.fill('#authForm [name=email]', 'buyer@example.test'); await page.fill('#authForm [name=password]', 'password123');
    await page.click('#authSubmit'); await page.waitForURL(/\/k\/abcd1234efgh5678/); await page.waitForSelector('#kForm:not([hidden])');
    check('claim link: back from sign-in with the contact filled', (await page.inputValue('#kForm [name=contact]')).length > 0);
    await page.fill('#kForm [name=buyername]', 'Bo'); await page.click('#kSubmit'); await page.waitForSelector('#kDone:not([hidden])');
    check('claim link: added to the account', /Added to your account/.test(await page.textContent('#kTitle')) && mock.state.claimCalls?.at(-1)?.p_name === 'Bo'
      && mock.state.takes.some(t => t.listing_id === CHAR && t.status === 'held'));
    const kb = await page.locator('#kDone .btn-primary').boundingBox();
    check('claim link: no sideways scroll; buttons 44px', await noSideScroll() && !!kb && kb.height >= 44);
    await page.click('#kDone .btn-primary'); await page.waitForSelector('#stacks .ac-row, #stacks li, #stacks [data-stack]', { timeout: 5000 }).catch(() => {});
    check('claim link: the stack shows under Your stacks', /THF Stack 26|#thfstack26/.test(await page.textContent('#stacks').catch(() => '')));
    await page.goto(BASE + '/k/abcd1234efgh5678'); await page.waitForSelector('#kMsg:not([hidden])');
    check('claim link: opened again, says it\'s already in your account', /already in your account/.test(await page.textContent('#kMsg')));
    await page.goto(BASE + '/k/zzzzzzzzzzzzzzzz'); await page.waitForSelector('#kMsg:not([hidden])');
    check('claim link: a wrong code explains the link doesn\'t work', /doesn’t work any more/.test(await page.textContent('#kMsg')));
    mock.state.claim = null; mock.state.takes = []; mock.state.takeX = undefined; char.listing_status = 'active';
    await page.goto(BASE + '/account'); await page.click('#signOut'); await wait(300);
  }

  // ── search down ──
  mock.state.failSearch = true;
  res = await page.goto(BASE + '/search?q=down');
  check('search down → 503 with a message, not cached', res.status() === 503 && /isn’t available/.test(await page.textContent('main'))
    && /no-store/.test(res.headers()['netlify-cdn-cache-control'] || ''));
  mock.state.failSearch = false;

  // robots.txt and sitemap.xml (served at getcardshow.com through the main site's proxy rules)
  let rr = await page.request.get(BASE + '/robots.txt');
  const robots = await rr.text();
  check('robots.txt before launch: marketplace closed, no sitemap line, private pages closed', rr.status() === 200
    && /text\/plain/.test(rr.headers()['content-type']) && /^Disallow: \/c\/$/m.test(robots) && /^Disallow: \/s\/$/m.test(robots) && /^Disallow: \/shows$/m.test(robots) && /^Disallow: \/e\/$/m.test(robots) && /^Disallow: \/account$/m.test(robots) && /^Disallow: \/k\/$/m.test(robots)
    && !/Sitemap:/.test(robots), robots);
  rr = await page.request.get(BASE + '/sitemap.xml');
  const sm = await rr.text();
  check('sitemap.xml: active listings, their dealers, search and the landing page; no sold or unlisted cards', rr.status() === 200
    && /xml/.test(rr.headers()['content-type']) && /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/.test(sm)
    && sm.includes(`${mock.url}/c/${CHAR}-`) && sm.includes(`${mock.url}/d/`) && sm.includes(`<loc>${mock.url}/search</loc>`)
    && sm.includes(`<loc>${mock.url}/</loc>`) && sm.includes(`<loc>${mock.url}/s/monster-show-2026</loc>`) && sm.includes(`<loc>${mock.url}/shows</loc>`) && !sm.includes('44444444-4444-4444-8444-444444444444'), sm);
  check('no page errors', errors.length === 0, JSON.stringify(errors));
} catch (e) {
  fails++; console.log('FAIL  crashed:', e.message);
} finally {
  await browser.close(); try { process.kill(-dev.pid, 'SIGTERM'); } catch {} await mock.close();
}
if (fails && process.env.DEBUG) console.log(devLog.slice(-3000));
console.log(fails ? `${fails} FAILED (${deviceName})` : `all passed (${deviceName})`);
process.exit(fails ? 1 : 0);
