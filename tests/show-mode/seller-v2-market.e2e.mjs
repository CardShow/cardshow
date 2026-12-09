// Seller Dashboard v2, Phase 5: the Marketplace page (js/seller-shell.js). Decide what to list, and the
// Orders / Offers / Holds panels shown in place, with the same RPC calls as from the old panels.
//   node seller-v2-market.e2e.mjs "iPhone 13"      (also "Pixel 7", "Desktop Chrome")
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const phone = deviceName !== 'Desktop Chrome';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
const today = new Date().toLocaleDateString('en-CA');
await ctx.addInitScript(([today]) => {
  localStorage.setItem('smExited:tester', 'show_a|' + today);
  localStorage.setItem('cardshowTipsOff', '1');
  window.confirm = () => true;
}, [today]);
const notifies = { order: [], offer: [], hold: [] };
await ctx.route('**/.netlify/functions/**', r => r.fulfill({ contentType: 'application/json', body: '{"success":false}' }));
for (const [kind, fn, key] of [['order', 'order-notify-now', 'order_id'], ['offer', 'offer-notify-now', 'offer_id'], ['hold', 'hold-notify-now', 'reservation_id']]) {
  await ctx.route(`**/.netlify/functions/${fn}`, r => { notifies[kind].push(JSON.parse(r.request().postData() || '{}')[key]); r.fulfill({ contentType: 'application/json', body: '{}' }); });
}
await ctx.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock }));
await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${deviceName}] ${label} ${ok ? '' : extra}`); };
const wait = ms => page.waitForTimeout(ms);
const hash = () => page.evaluate(() => location.hash);
const vis = sel => page.isVisible(sel);
const srv = () => page.evaluate(() => JSON.parse(localStorage.getItem('__srv')));
const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function login() {
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth());
  await wait(2500);
}
const inH = h => new Date(Date.now() + h * 3600e3).toISOString();

await page.goto(BASE + '/app.html'); await wait(400);
await page.evaluate(([in5, in20, in1]) => {
  const S = window.__srv;
  const c = id => S.inventory.find(r => r.id === id);
  c('c1').listing_status = 'reserved';                                        // held (h1)
  Object.assign(c('c2'), { listing_status: 'active', stock_image_id: '11111111-2222-4333-8444-555555555555' });
  S.inventory.push(
    { id: 'c4', seller_id: 'u1', card_title: '2022 Topps Bobby Witt Jr.', player: 'Bobby Witt Jr.', year: 2022, card_set: 'Topps', price: 25, status: 'Available', stock_image_id: '11111111-2222-4333-8444-555555555556' },
    { id: 'c5', seller_id: 'u1', card_title: '2021 Donruss Wander Franco', player: 'Wander Franco', year: 2021, card_set: 'Donruss', price: 0, status: 'Available' },
    { id: 'c6', seller_id: 'u1', card_title: '2020 Prizm Justin Herbert PSA 9', player: 'Justin Herbert', year: 2020, card_set: 'Prizm', grader: 'PSA', grade: 9, price: 50, status: 'Available' },
    { id: 'c7', seller_id: 'u1', card_title: '2023 Bowman Jackson Holliday', player: 'Jackson Holliday', year: 2023, card_set: 'Bowman', price: 30, status: 'Available', listing_status: 'reserved', stock_image_id: '11111111-2222-4333-8444-555555555557' });
  S.orders = [{ id: 'or1', dealer_id: 'u1', listing_ids: ['c7'], fulfillment: 'ship', ship_to: { name: 'Cal B', line1: '1 Main St', city: 'Austin', state: 'TX', postal: '78701' },
    subtotal_cents: 3000, shipping_cents: null, status: 'awaiting_confirmation', confirm_by: in1, buyer_name: 'Cal B', buyer_contact: 'cal@example.test', created_at: new Date().toISOString() }];
  S.offers = [{ id: 'o1', dealer_id: 'u1', listing_id: 'c2', buyer_name: 'Alex P', buyer_contact: '(555) 010-0100', status: 'pending',
    amount_cents: 3500, offer_cents: 3500, last_by: 'buyer', moves: 1, history: [{ by: 'buyer', cents: 3500 }], expires_at: in20 }];
  S.holds = [{ id: 'h1', dealer_id: 'u1', buyer_name: 'Dee', buyer_contact: '@dee_cards', status: 'active', expires_at: in5, listing_ids: ['c1'] }];
  localStorage.setItem('__srv', JSON.stringify(S));
  localStorage.setItem('marketplaceTest', '0');
}, [inH(5), inH(20), inH(1)]);

// ── Switch off ──
await page.goto(BASE + '/app.html?seller_nav=1'); await wait(400);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
check('switch off: no Marketplace nav item or tab', !(await vis('#ss2NavMarket')) && !(await vis('#ss2TabMarket')));
await page.evaluate(() => { location.hash = '#/s/market/buyers'; }); await wait(400);
check('switch off: #/s/market goes Home', (await hash()) === '#/s/home', await hash());
check('switch off: no marketplace rows on Home', !/order|offer|hold/i.test(await page.textContent('#ss2HomeNeeds') || ''));

// ── Switch on ──
await page.evaluate(() => localStorage.setItem('marketplaceTest', '1'));
await page.reload(); await wait(500);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
await page.evaluate(() => Promise.all([ordLoad({ quiet: true }), moLoad({ quiet: true }), mhLoad({ quiet: true })])); await wait(500);
const badge = (await page.textContent(phone ? '#ss2TabMarketBadge' : '#ss2MarketBadge')).trim();
const needs = await page.textContent('#ss2HomeNeeds');
check('badge counts 1 order + 1 offer + 1 hold', badge === '3', badge);
check('Home Needs you has the same marketplace rows', /1 order to confirm/.test(needs) && /1 offer waiting/.test(needs) && /1 hold ending/.test(needs), needs.replace(/\s+/g, ' '));

// Home row → the Marketplace page on that tab (no modal)
await page.click('#ss2HomeNeeds .ss2-row:has-text("offer waiting")'); await wait(500);
check('Needs-you offer row opens Marketplace → Offers tab', (await hash()) === '#/s/market/buyers'
  && await page.evaluate(() => _ss2MkTab === 'offers' && document.querySelector('#ss2MkTabs [data-mktab="offers"]').classList.contains('active')), await hash());
check('no modal overlay opened', await page.evaluate(() => !document.querySelector('.modal-overlay.open:not(.ss2-embed)')));
check('Offers tab shows only the offers panel', await vis('#ss2MkSlotOffers [data-offer="o1"]') && !(await vis('#ss2MkSlotOrders')) && !(await vis('#ss2MkSlotHolds')));
const tabTxt = await page.textContent('#ss2MkTabs');
check('tab counts = badge parts (All 3, Orders 1, Offers 1, Holds 1)', /All\s*3/.test(tabTxt) && /Orders\s*1/.test(tabTxt) && /Offers\s*1/.test(tabTxt) && /Holds\s*1/.test(tabTxt), tabTxt);
if (phone) check('phone: Buyers · 3 segment active, listings hidden', /Buyers\s*· 3/.test(await page.textContent('.ss2-mk-seg')) && !(await vis('#ss2MkDecide')));

// Offers: Accept → same RPC + email as the old panel
await page.click('#ss2MkSlotOffers [data-offer="o1"] button:has-text("Accept")'); await wait(900);
check('Accept: respond_offer accepted the offer', (await srv()).offers.find(o => o.id === 'o1').status === 'accepted');
check('Accept: offer email sent', notifies.offer.includes('o1'), JSON.stringify(notifies.offer));
check('Escape doesn\'t hide the embedded panels', await page.keyboard.press('Escape').then(() => wait(150)).then(() => vis('#ss2MkSlotOffers .modal')));

// Orders: confirm with shipping
await page.click('#ss2MkTabs [data-mktab="orders"]'); await wait(200);
check('Orders tab', await vis('#ss2MkSlotOrders [data-order="or1"]') && !(await vis('#ss2MkSlotOffers')));
await page.fill('#ordShip_or1', '5');
await page.click('#ss2MkSlotOrders [data-order="or1"] button:has-text("I have it")'); await wait(900);
const or1 = (await srv()).orders.find(o => o.id === 'or1');
check('Confirm: confirm_order with shipping', or1.status === 'awaiting_payment' && or1.shipping_cents === 500, JSON.stringify(or1));
check('Confirm: order email sent', notifies.order.includes('or1'), JSON.stringify(notifies.order));

// Holds: Release
await page.click('#ss2MkTabs [data-mktab="holds"]'); await wait(200);
await page.click('#ss2MkSlotHolds [data-hold="h1"] button:has-text("Release")'); await wait(900);
check('Release: release_hold', (await srv()).holds.find(h => h.id === 'h1').status === 'released');
check('Release: hold email sent', notifies.hold.includes('h1'), JSON.stringify(notifies.hold));
await page.click('#ss2MkTabs [data-mktab="all"]'); await wait(200);
check('All tab shows the three panels', await vis('#ss2MkSlotOrders .modal') && await vis('#ss2MkSlotOffers .modal') && await vis('#ss2MkSlotHolds .modal'));
check('buyer action buttons ≥44px', await page.evaluate(() => [...document.querySelectorAll('#ss2MkBuyers .mh-actions .btn')].filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 44)));
check('Marketplace page: no sideways scroll', await noSideScroll());

// ── Decide what to list ──
await page.evaluate(() => { location.hash = '#/s/market'; }); await wait(500);
// Reload card state from the server (the actions above changed it), then look at the groups.
await page.evaluate(() => fetchSellerInventoryFromDB(currentSeller).then(() => ss2Refresh())); await wait(600);
const dec = await page.textContent('#ss2MkDecide');
check('Ready to list 1 (c4)', /Ready to list\s*1/.test(dec), dec.replace(/\s+/g, ' '));
check('Can\'t list yet: No asking price 1 · No photo 1', /Can't list yet\s*2/.test(dec) && /No asking price\s*1/.test(dec) && /No photo\s*1/.test(dec), dec.replace(/\s+/g, ' '));
check('Listed now: count, asking, on hold, ordered', /Listed now\s*3/.test(dec) && /\$190 asking · 1 on hold · 1 ordered/.test(dec), dec.replace(/\s+/g, ' '));
if (phone) check('phone: Listings segment hides buyers', !(await vis('#ss2MkBuyers')) && await vis('#ss2MkDecide'));
await page.click('#ss2MkDecide button:has-text("Review & list")'); await wait(300);
check('Review & list opens the listing window', await page.evaluate(() => document.getElementById('mkOverlay').classList.contains('open')) && /List 1 card/.test(await page.textContent('#mkListBtn')));
await page.evaluate(() => closeMarketplacePanel());
await page.click('#ss2MkDecide .ss2-row:has-text("No photo")'); await wait(500);
check('reason row → Inventory filtered to that reason', (await hash()) === '#/s/inventory' && /Can't list yet: No photo/.test(await page.textContent('#ss2Reason'))
  && await page.evaluate(() => ss2InvRows().map(c => c._dbId).join() === 'c6'), await page.evaluate(() => ss2InvRows().map(c => c._dbId).join()));
await page.evaluate(() => { location.hash = '#/s/market'; }); await wait(400);
await page.click('#ss2MkDecide button:has-text("See listed cards")'); await wait(400);
check('Listed now → Inventory "Listed online"', (await hash()) === '#/s/inventory' && await page.evaluate(() => _ss2Inv.view === 'listed' && !_ss2Inv.mkWhy));
await page.evaluate(() => { location.hash = '#/s/market'; }); await wait(400);
await page.click('#ss2MkDecide button:has-text("Pick cards")'); await wait(400);
check('Pick cards → Inventory Available, select mode on', (await hash()) === '#/s/inventory' && await page.evaluate(() => _ss2Inv.view === 'available' && document.body.classList.contains('ss2-selecting')));

// Price vs market: stored comps (no lookups), same visibility rule as Edit Card
await page.evaluate(() => {
  const set = (id, v) => Object.assign(inventory.find(c => c._dbId === id), v);
  set('c4', { CompValueCents: 5000, PricingMatchStatus: 'manual', CompRefreshedAt: new Date().toISOString() }); // $25, not listed → 50% under
  set('c7', { CompValueCents: 2000, PricingMatchStatus: 'matched' });     // $30, held → 50% over
  set('c2', { CompValueCents: 4000, PricingMatchStatus: 'matched' });     // $40, on hold since the accepted offer → matches
  set('c1', { CompValueCents: 9000, PricingMatchStatus: 'review' });      // being checked
  location.hash = '#/s/market';
}); await wait(400);
await page.evaluate(() => ss2RenderMkComps());
const comps = (await page.textContent('#ss2MkComps')).replace(/\s+/g, ' ');
check('comps: 3 with a comp, 1 being checked', /Price vs market\s*3/.test(comps) && /1 being checked by CardShow/.test(comps), comps);
check('comps: 1 deal, 1 near, 1 over market', /1 deal/.test(comps) && /1 near market/.test(comps) && /1 over market/.test(comps), comps);
const rows = await page.$$eval('#ss2MkComps .ss2-mk-comprow', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
check('comps: furthest from market first', rows.length === 3 && /Witt/.test(rows[0]) && /50% under/.test(rows[0]) && /Holliday/.test(rows[1]) && /50% over/.test(rows[1]) && /De La Cruz/.test(rows[2]) && /matches market/.test(rows[2]), rows.join(' | '));
check('comps: held cards say On hold, unlisted card is labeled and has Use $50',
  /On hold/.test(rows[1]) && /On hold/.test(rows[2]) && !/Use \$/.test(rows[1] + rows[2]) && /not listed/.test(rows[0]) && /Use \$50/.test(rows[0]) && !/not listed/.test(rows[1]), rows.join(' | '));
await page.click('#ss2MkComps button:has-text("Use $50")'); await wait(500);
check('Use $50 sets the asking price', await page.evaluate(() => inventory.find(c => c._dbId === 'c4').Price === 50)
  && (await srv()).inventory.find(r => r.id === 'c4').price === 50);
await page.click('#ss2MkComps button:has-text("Undo")'); await wait(500);
check('Undo puts the price back', await page.evaluate(() => inventory.find(c => c._dbId === 'c4').Price === 25)
  && (await srv()).inventory.find(r => r.id === 'c4').price === 25);
check('comps: buttons are at least 44px', await page.$$eval('#ss2MkComps button', bs => bs.every(b => b.getBoundingClientRect().height >= 43.5)));
await page.click('#ss2MkComps .ss2-mk-compcard:has-text("De La Cruz")'); await wait(400);
check('tapping a row opens Edit Card', await page.evaluate(() => document.getElementById('cardEditOverlay').classList.contains('open')));
await page.evaluate(() => closeCEM()); await wait(200);
check('comps: no sideways scroll', await noSideScroll());

// ── Your storefront ──
await page.evaluate(() => { location.hash = '#/s/market'; }); await wait(400);
const store = (await page.textContent('#ss2MkStore')).replace(/\s+/g, ' ');
check('storefront card: link to /d/<handle> and the listed count', await vis('#ss2MkStore') && /(getcardshow\.com|localhost:8765)\/d\/tester/.test(store) && /3 cards for sale/.test(store), store);
check('storefront card: Open goes to the storefront', /^(https:\/\/getcardshow\.com|http:\/\/localhost:8765)\/d\/tester$/.test(await page.getAttribute('#ss2MkStore a:has-text("Open")', 'href')));
const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
await page.click('#ss2MkStore button:has-text("QR code")');
const file = await dl;
check('storefront card: QR code downloads a PNG', !!file && /cardshow-storefront-tester\.png$/.test(file.suggestedFilename()));
check('storefront card: buttons ≥44px', await page.$$eval('#ss2MkStore .ss2-cta', bs => bs.every(b => b.getBoundingClientRect().height >= 43.5)));
await page.click('#ss2MkStore button:has-text("Bio")'); await wait(500);
check('Bio & logo opens Profile with the storefront section', await page.evaluate(() => document.getElementById('profileOverlay').classList.contains('open')) && await vis('#sf_bio'));
await page.fill('#sf_bio', 'Vintage baseball slabs. Pickup at NorCal shows.');
check('bio counter', /153 characters left/.test(await page.textContent('#sf_bio_count')), await page.textContent('#sf_bio_count'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
await page.setInputFiles('#sf_logo_input', { name: 'logo.png', mimeType: 'image/png', buffer: png }); await wait(1200);
let me = (await srv()).sellers.find(r => r.handle === 'tester');
check('logo uploads to the seller\'s own folder and is saved', /^[\w-]+\/logo-\d+\.png$/.test(me.store_logo_path || '') && me.store_logo_path.startsWith(me.id + '/')
  && (await srv()).storage.includes(me.store_logo_path), JSON.stringify(me));
const sfHtml = await page.innerHTML('#sfProfileSection');
check('logo shows in Profile with Replace / Remove', /id="sf_logo_img"/.test(sfHtml) && /Replace logo/.test(sfHtml), sfHtml.slice(0, 600));
await page.evaluate(() => saveProfile()); await wait(500);
me = (await srv()).sellers.find(r => r.handle === 'tester');
check('Save Profile saves the bio', me.store_bio === 'Vintage baseball slabs. Pickup at NorCal shows.', JSON.stringify(me));
check('Profile: no sideways scroll', await noSideScroll());

// Selling settings menu
await page.evaluate(() => { location.hash = '#/s/market'; }); await wait(400);
await page.click('#ss2Market button:has-text("Selling settings")'); await wait(200);
const menu = await page.textContent('#ss2Pop');
check('Selling settings: offer rules, payment methods, delivery defaults', /Offer rules/.test(menu) && /How buyers pay you/.test(menu) && /Delivery defaults/.test(menu));
await page.click('#ss2Pop button:has-text("How buyers pay you")'); await wait(300);
check('How buyers pay you opens the editor', await page.evaluate(() => document.getElementById('ordPayOverlay')?.classList.contains('open')));
await page.evaluate(() => closePaymentMethods());

// Leaving the page puts the panels back; the old functions still work outside v2
await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(400);
check('leaving the page moves the panels back to <body>', await page.evaluate(() => ['ordOverlay', 'moOverlay', 'mhOverlay']
  .every(id => document.getElementById(id).parentNode === document.body && !document.getElementById(id).classList.contains('ss2-embed'))));
await page.evaluate(() => signOut()); await wait(600);
await page.evaluate(() => localStorage.removeItem('sellerNavTest'));
await page.goto(BASE + '/app.html?seller_nav=0'); await wait(400);
if (await page.isVisible('#authEmail')) await login();
await page.evaluate(() => openOrdersPanel()); await wait(400);
check('flag off: Orders still opens as a window', await page.evaluate(() => document.getElementById('ordOverlay').classList.contains('open') && !document.getElementById('ordOverlay').classList.contains('ss2-embed')));

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
