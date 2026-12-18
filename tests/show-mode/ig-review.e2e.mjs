// Instagram listings Phase 5: the review inbox #/s/import/review (js/ig-review.js), the Home "Needs you" row,
// the Marketplace page's "From Instagram" box and the Market badge.
//   node ig-review.e2e.mjs "iPhone 13"     (also "Pixel 7", "Desktop Chrome"; pages served from disk)
import { chromium, devices } from 'playwright';
import fs from 'fs';
import path from 'path';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const ROOT = new URL('../../', import.meta.url).pathname;
const BASE = 'http://cardshow.test';
const deviceName = process.argv[2] || 'iPhone 13';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${ok ? '' : extra}`); };

const I = n => `77777777-0000-0000-0000-00000000000${n}`;
const IMPORTS = [{
  id: '88888888-0000-0000-0000-000000000001', source: 'ig_tag', permalink: 'https://www.instagram.com/p/ABC/',
  posted_at: '2026-12-07T18:00:00Z', created_at: '2026-12-07T18:05:00Z', photo: 'u1/imports/x/0.jpg',
  caption: '1. Skenes $80\n2. Wemby PSA 10 $400\nfirm, shipped, pickup at Show A',
  caption_read: { accepts_offers: false, shipping: 'included', pickup_show: { id: 'show_a', name: 'Show A' }, pickup: { place: 'Show A', table: '12' } },
  items: [
    { id: I(1), status: 'pending', confidence: 0.95, player: 'Paul Skenes', year: '2024', card_set: 'Topps Chrome', card_number: '1', parallel: null,
      grader: null, grade: null, cert_number: null, price_cents: 8000, price_source: 'caption_card', accepts_offers: false,
      caption_notes: { shipping: 'included', pickup_place: 'Show A' }, crop_path: 'u1/c1/crop.jpg',
      candidates: [{ fields: { player: 'Paul Skenes', year: 2024, cardSet: 'Topps Chrome', number: '1' }, confidence: 0.95 },
                   { fields: { player: 'Paul Skenes', year: 2024, cardSet: 'Bowman Chrome', number: 'BCP-1', parallel: 'Refractor' }, confidence: 0.5 }] },
    { id: I(2), status: 'pending', confidence: 0.9, player: 'Victor Wembanyama', year: '2023', card_set: 'Prizm', card_number: '136', parallel: null,
      grader: 'PSA', grade: '10', cert_number: null, price_cents: 40000, price_source: 'caption_card', crop_path: 'u1/c2/crop.jpg', candidates: [] },
    { id: I(3), status: 'needs_look', confidence: 0.4, player: 'Somebody', year: '2021', card_set: 'Donruss', card_number: '9', parallel: null,
      price_cents: null, price_source: 'caption_lot', caption_notes: { lot_price_cents: 5000, lot_cards: 2 }, reason: 'Not sure which card this is',
      crop_path: 'u1/c3/crop.jpg', candidates: [] },
    { id: I(4), status: 'pending', confidence: 0.9, player: 'Glare', year: '2020', card_set: 'Prizm', card_number: '5', price_cents: null,
      price_source: 'none', crop_path: null, candidates: [] },
    { id: I(5), status: 'added', player: 'Done Already', inventory_id: 'x', candidates: [] },
  ],
}];

const extra = `;(() => { const orig = window.supabase.createClient; window.supabase.createClient = function () {
  const c = orig.apply(this, arguments); const rpc = c.rpc;
  const st = () => JSON.parse(localStorage.getItem('__igr') || 'null');
  c.rpc = (n, a) => {
    if (!['ig_review_imports', 'ig_import_reject_items', 'ig_my_imports', 'ig_my_account'].includes(n)) return rpc(n, a);
    window.__mockLog.push({ table: 'rpc', op: n, payload: a });
    const cfg = JSON.parse(localStorage.getItem('__igrcfg') || '{}');
    if (cfg.missing) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + n } });
    const imps = st() || [];
    const open = it => it.status === 'pending' || it.status === 'needs_look';
    let data;
    if (n === 'ig_my_account') data = { ok: true, account: null };
    if (n === 'ig_my_imports') data = { ok: true, imports: [], limits: { daily_images: 100, images_today: 0 } };
    if (n === 'ig_review_imports') data = { ok: true, to_review: imps.flatMap(i => i.items).filter(open).length,
      imports: imps.filter(i => i.items.some(open)) };
    if (n === 'ig_import_reject_items') {
      imps.forEach(i => i.items.forEach(it => { if (a.p_item_ids.includes(it.id) && open(it)) it.status = 'rejected'; }));
      localStorage.setItem('__igr', JSON.stringify(imps)); data = { ok: true, rejected: a.p_item_ids, skipped: [] };
    }
    return Promise.resolve({ data, error: null });
  };
  return c; };
  const f = window.fetch;
  window.fetch = async (url, init) => {
    if (String(url).includes('ig-import-add')) {
      const body = JSON.parse(init.body); window.__mockLog.push({ table: 'fn', op: 'ig-import-add', payload: body });
      const imps = JSON.parse(localStorage.getItem('__igr') || '[]');
      const added = [];
      imps.forEach(i => i.items.forEach(it => { if (body.item_ids.includes(it.id)) { it.status = 'added'; added.push({ item_id: it.id, inventory_id: 'inv-' + it.id.slice(-1) }); } }));
      localStorage.setItem('__igr', JSON.stringify(imps));
      const res = { added, duplicates: [], skipped: [] };
      if (body.list) res.list = { listed: added.slice(0, 1), not_listed: added.slice(1).map(a => ({ ...a, reason: 'no_price', why: 'No price yet' })) };
      return new Response(JSON.stringify(res), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return f(url, init);
  };
})();`;

const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
const today = new Date().toLocaleDateString('en-CA');
await ctx.addInitScript(([today, imps]) => {
  localStorage.setItem('smExited:tester', 'show_a|' + today); window.confirm = () => true;
  if (!localStorage.getItem('__igr')) localStorage.setItem('__igr', JSON.stringify(imps));
}, [today, IMPORTS]);
await ctx.route(BASE + '/**', r => {
  let p = decodeURIComponent(new URL(r.request().url()).pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile()) r.fulfill({ path: f });
  else r.fulfill({ status: 404, body: '' });
});
await ctx.route('**/.netlify/functions/**', r => r.fulfill({ contentType: 'application/json', body: '{}' }));
await ctx.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock + extra }));
await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const wait = ms => page.waitForTimeout(ms);
const signIn = async (url) => {
  await page.goto(BASE + url); await wait(400);
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth()); await wait(2500);
};
const log = op => page.evaluate(op => window.__mockLog.filter(l => l.op === op).map(l => l.payload), op);
const text = sel => page.textContent(sel).then(t => t.replace(/\s+/g, ' ').trim());
const phone = deviceName !== 'Desktop Chrome';

// ── switch off: nothing shows ──
await signIn('/app.html?ig_listings=0&x_listings=0');
await page.evaluate(() => { location.hash = '#/s/import/review'; }); await wait(400);
check('switch off: the review route goes Home', await page.evaluate(() => location.hash === '#/s/home'));
check('switch off: no Instagram row on Home', !/from Instagram to review/.test(await text('#ss2Home')));
check('switch off: nothing loaded', (await log('ig_review_imports')).length === 0);
await page.evaluate(() => signOut()); await wait(500);

// ── switch on, marketplace on ──
await signIn('/app.html?ig_listings=1&marketplace=1');
await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(800);
check('Home "Needs you": "4 cards from Instagram to review"', /4 cards from Instagram to review/.test(await text('#ss2Home')));
check('Market badge counts them', await page.evaluate(() => {
  const b = document.getElementById(window.innerWidth < 768 ? 'ss2TabMarketBadge' : 'ss2MarketBadge'); return b && b.textContent === '4' && b.style.display !== 'none'; }));
await page.evaluate(() => { location.hash = '#/s/market'; }); await wait(600);
check('Marketplace page: "From Instagram" box', await page.isVisible('#ss2MkIg') && /4 cards from Instagram to review/.test(await text('#ss2MkIg')));
await page.evaluate(() => { location.hash = '#/s/market/imports'; }); await wait(1000);
check('the email link #/s/market/imports opens the review screen', await page.evaluate(() => location.hash === '#/s/import/review')
  && await page.isVisible('#igReviewRoot') && !(await page.isVisible('#igImportRoot')));
let t = await text('#igReviewRoot');
check('post card: date, what the caption said in words, View on Instagram, caption, counts',
  /Tagged post · Dec 7/.test(t) && /Firm · shipping included · pickup at Show A · table 12/.test(t) && /View on Instagram/.test(t)
  && /Caption/.test(t) && /4 cards to review · 1 done/.test(t));
check('crops and the post photo are signed URLs from the dealer\'s folder',
  await page.$$eval('#igReviewRoot img', els => els.map(e => e.getAttribute('src'))).then(s => s.some(x => x.includes('/__signed/u1/c1/crop.jpg')) && s.some(x => x.includes('/__signed/u1/imports/x/0.jpg'))));
const why = () => page.$$eval('#igReviewRoot [data-why]', els => els.map(e => e.textContent.trim()));
const w = await why();
check('why each card can or can\'t go on sale', w[0] === 'Ready to go on sale' && w[1] === 'Couldn\'t read the cert number'
  && w[2] === 'Not sure which card this is' && /No price yet/.test(w[3]));
check('confidence: clear match / needs a look', /Clear match/.test(t) && /Needs a look/.test(t));
check('caption line on a card: firm · shipping included · pickup', /shipping included · firm · pickup at Show A/.test(t));

// one card at a time on a phone
const visibleItems = () => page.$$eval('#igReviewRoot .igr-item', els => els.filter(e => e.offsetParent).length);
if (phone) {
  check('phone: one card at a time, "Card 1 of 4"', (await visibleItems()) === 1 && /Card 1 of 4/.test(t));
  await page.click('.igr-pager button:last-child'); await wait(200);
  check('phone: Next shows card 2', /Card 2 of 4/.test(await text('#igReviewRoot')) && await page.isVisible(`[data-item="${I(2)}"]`));
} else {
  check('desktop: every card shown', (await visibleItems()) === 4);
}

// edit: cert → ready
await page.fill(`[data-item="${I(2)}"] .igr-f:nth-child(8) input`, '12345678'); await wait(100);
check('typing the cert number makes it ready', (await why())[1] === 'Ready to go on sale');
// wrong card
if (phone) { await page.click('.igr-pager button:first-child'); await wait(200); }
await page.click(`[data-item="${I(1)}"] .igr-cands summary`); await wait(100);
await page.click(`[data-item="${I(1)}"] .igr-cand:nth-of-type(2)`); await wait(200);
check('"Wrong card?" fills in the other match', (await page.inputValue(`[data-item="${I(1)}"] .igr-f:nth-child(3) input`)) === 'Bowman Chrome'
  && (await page.inputValue(`[data-item="${I(1)}"] .igr-f:nth-child(2) input`)) === '2024');
// edit price and bad grade
await page.fill(`[data-item="${I(1)}"] .igr-price input`, '75');

// Not a card on the 4th? it's pending with no photo: reject as Not a card (phone: go to card 3? no, card 4 isn't open). Use item 3: Skip.
if (phone) { await page.click('.igr-pager button:last-child'); await wait(100); await page.click('.igr-pager button:last-child'); await wait(200); }
await page.click(`[data-item="${I(3)}"] .igr-item-acts button:last-child`); await wait(500);
check('Skip: rejected through ig_import_reject_items, card gone, count down to 3',
  (await log('ig_import_reject_items')).at(-1)?.p_reason === 'skipped' && !(await page.$(`[data-item="${I(3)}"]`))
  && await page.evaluate(() => igReviewCount()) === 3);

// Add & list the three that are left
await page.click('.igr-acts .btn-primary'); await wait(1500);
const add = (await log('ig-import-add')).at(-1);
check('Add & list sends the ticked cards, the edits (set, year, number, parallel, price, cert) and list: true',
  add && add.list === true && add.item_ids.join() === [I(1), I(2), I(4)].join()
  && add.overrides[I(1)].set === 'Bowman Chrome' && add.overrides[I(1)].card_number === 'BCP-1' && add.overrides[I(1)].parallel === 'Refractor'
  && add.overrides[I(1)].price_cents === '7500' && add.overrides[I(2)].cert_number === '12345678'
  && !('player' in add.overrides[I(1)]), JSON.stringify(add));
check('toast: added, listed, why not', /3 cards added · 1 listed · not listed: 2 no price yet/.test(await page.textContent('#toast')), await page.textContent('#toast'));
check('the post leaves the inbox: "Nothing to review"', /Nothing to review/.test(await text('#igReviewRoot')));
check('Home row gone', await page.evaluate(() => igReviewCount()) === 0);

// Add to inventory only (fresh data, marketplace off)
await page.evaluate((imps) => { localStorage.setItem('__igr', JSON.stringify(imps)); }, IMPORTS);
await page.evaluate(() => signOut()); await wait(500);
await signIn('/app.html?ig_listings=1&marketplace=0');
await page.evaluate(() => { location.hash = '#/s/import/review'; }); await wait(1200);
t = await text('#igReviewRoot');
check('marketplace off: no "Add & list", plain note', !/Add & list/.test(t) && /ready to list when the marketplace opens/.test(t));
await page.evaluate((ids) => ids.forEach(id => igrInclude(id, false)), [I(3), I(4)]); await wait(200);
check('unticked cards: button says "Add 2 to inventory only"', /Add 2 to inventory only/.test(await text('.igr-acts')));
await page.click('.igr-acts .btn-primary'); await wait(1500);
const add2 = (await log('ig-import-add')).at(-1);
check('Add to inventory only: no list flag, only the ticked cards', add2.list === false && add2.item_ids.join() === [I(1), I(2)].join());
if (phone) { await page.click('.igr-pager button:last-child'); await wait(200); }
await page.click(`[data-item="${I(4)}"] .igr-item-acts button:first-child`);
await wait(500);
check('Not a card: rejected with reason not_a_card', (await log('ig_import_reject_items')).at(-1)?.p_reason === 'not_a_card');

// layout
await page.evaluate((imps) => { localStorage.setItem('__igr', JSON.stringify(imps)); igReviewRender(); }, IMPORTS); await wait(1200);
const small = await page.$$eval('#igReviewRoot button, #igReviewRoot .igi-input, #igReviewRoot label.igr-inc, #igReviewRoot a, #igReviewRoot summary',
  els => els.filter(e => e.offsetParent).filter(e => e.getBoundingClientRect().height < 44).map(e => (e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 20)));
check('tap targets at least 44px', small.length === 0, JSON.stringify(small));
check('no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

// X posts (X stack sales Phase 4): badge, post label, sale, shipping vs rules, trade only, price conflict
const XIMP = { id: '88888888-0000-0000-0000-0000000000x1', source: 'x_hashtag', permalink: 'https://x.com/dealer_x/status/1800000000000000001',
  posted_at: '2026-12-13T18:00:00Z', created_at: '2026-12-13T18:05:00Z', photo: null, post_label: 'Stack #16', caption: 'Stack #16 L to R $8, FT, $12',
  event: { slug: 'thfstack26', name: 'THF Stack 26', kind: 'stack', url: '/e/thfstack26' },
  caption_read: { shipping_text: '$1 PWE / $5 BMWT', rules_shipping: 'PWE $2.00', trade_only: 1, price_conflicts: 1, default_card_intent: 'sale', priced: 2 },
  items: [
    { id: I(6), status: 'pending', confidence: 0.95, player: 'JJ Wetherholt', year: '2024', card_set: 'Bowman', price_cents: 800, price_source: 'caption_card',
      caption_notes: { intent: 'sale', position: 'A1' }, crop_path: 'u1/c6/crop.jpg', candidates: [] },
    { id: I(7), status: 'pending', confidence: 0.95, player: 'Trade Guy', year: '2023', card_set: 'Topps', price_cents: null, price_source: 'none',
      caption_notes: { intent: 'trade', position: 'A2' }, crop_path: 'u1/c7/crop.jpg', candidates: [] },
    { id: I(8), status: 'needs_look', confidence: 0.9, player: 'Mixed Price', year: '2024', card_set: 'Bowman', price_cents: 1200, price_source: 'caption_card',
      reason: 'The photo and the post give different prices', caption_notes: { intent: 'sale', price_conflict: { post_cents: 1200, photo_cents: 900 } },
      crop_path: 'u1/c8/crop.jpg', candidates: [] },
  ] };
await page.evaluate((imps) => { localStorage.setItem('__igr', JSON.stringify(imps)); igReviewRender(); }, [XIMP]); await wait(1200);
t = await text('#igReviewRoot');
check('X post: title "Cards from your posts", X badge, label and sale, View on X, sale page link',
  /Cards from your posts/.test(t) && await page.isVisible('.igr-x') && /Stack sale post · Stack #16 · THF Stack 26/.test(t)
  && /View on X/.test(t) && (await page.getAttribute('#igReviewRoot a:has-text("Open the sale page")', 'href')) === '/e/thfstack26' && /Post text/.test(t), t);
check('X post: the post\'s shipping words beside the seller\'s rules', /Post says shipping: \$1 PWE \/ \$5 BMWT\. Your stack sale rules are used: PWE \$2\.00\./.test(t), t);
check('X post: summary counts trade-only cards and the price mismatch', /1 card for trade only/.test(t) && /1 price on the photo doesn't match the post/.test(t), t);
const xw = await why();
check('X post: trade-only card is added but not listed; mismatch needs a look', xw.some(x => /For trade only: added to your inventory, not listed/.test(x))
  && xw.some(x => /photo and the post give different prices/.test(x)), JSON.stringify(xw));
if (!phone) check('X post: card label, intent and both prices in the card line', /card A1/.test(t) && /card A2 · for trade only/.test(t)
  && /photo says \$9, post says \$12/.test(t) && /price from the post/.test(t), t);
const xsmall = await page.$$eval('#igReviewRoot button, #igReviewRoot .igi-input, #igReviewRoot label.igr-inc, #igReviewRoot a, #igReviewRoot summary',
  els => els.filter(e => e.offsetParent).filter(e => e.getBoundingClientRect().height < 44).map(e => (e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 20)));
check('X post: tap targets at least 44px, no sideways scroll', xsmall.length === 0 && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), JSON.stringify(xsmall));

// migration not run
await page.evaluate(() => { localStorage.setItem('__igrcfg', JSON.stringify({ missing: true })); _igr = null; igReviewRender(); }); await wait(800);
check('before the migration: "still being set up"', /still being set up/.test(await text('#igReviewRoot')));

check('no page errors', errors.length === 0, JSON.stringify(errors));
await browser.close();
console.log(fails ? `\n${fails} FAILED (${deviceName})` : `\nAll passed (${deviceName})`);
process.exit(fails ? 1 : 0);
