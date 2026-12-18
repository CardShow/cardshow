// Instagram listings Phase 6: post updates (js/ig-sync.js) on Home, the review screen and Edit Card.
//   node ig-sync.e2e.mjs "iPhone 13"     (also "Pixel 7", "Desktop Chrome"; pages served from disk)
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

const N = n => `99990000-0000-0000-0000-00000000000${n}`;
const NOTICES = [
  { id: N(1), kind: 'post_deleted', import_id: 'i1', permalink: 'https://www.instagram.com/p/DEL/', detail: null,
    cards: [{ id: 'c2', title: '2023 Topps Chrome Elly De La Cruz', price: 40, status: 'Available', listing_status: 'delisted', stock_code: 'R-2' }] },
  { id: N(2), kind: 'post_sold', import_id: 'i2', permalink: 'https://www.instagram.com/p/SOLD/', detail: null,
    cards: [{ id: 'c1', title: '2024 Bowman Chrome Dylan Crews', price: 120, status: 'Available', listing_status: 'delisted' }] },
  { id: N(3), kind: 'price_updated', import_id: 'i2', permalink: 'https://www.instagram.com/p/SOLD/',
    detail: { c2: { from_cents: 5000, to_cents: 4000 } },
    cards: [{ id: 'c2', title: '2023 Topps Chrome Elly De La Cruz', price: 40, status: 'Available', listing_status: 'active' }] },
  { id: N(4), kind: 'mark_post_sold', import_id: 'i3', permalink: 'https://www.instagram.com/p/MARK/', detail: null,
    cards: [{ id: 'c3', title: '2018 Prizm Luka Doncic', price: 300, status: 'Sold', listing_status: 'sold' }] },
];

const extra = `;(() => { const orig = window.supabase.createClient; window.supabase.createClient = function () {
  const c = orig.apply(this, arguments); const rpc = c.rpc;
  c.rpc = (n, a) => {
    const names = ['ig_sync_notices', 'ig_sync_notice_dismiss', 'ig_sync_relist', 'ig_review_imports', 'ig_my_imports', 'ig_my_account'];
    if (!names.includes(n)) return rpc(n, a);
    window.__mockLog.push({ table: 'rpc', op: n, payload: a });
    const cfg = JSON.parse(localStorage.getItem('__igscfg') || '{}');
    if (cfg.missing && n.startsWith('ig_sync')) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + n } });
    const list = JSON.parse(localStorage.getItem('__igs') || '[]');
    let data;
    if (n === 'ig_my_account') data = { ok: true, account: null };
    if (n === 'ig_my_imports') data = { ok: true, imports: [], limits: { daily_images: 100, images_today: 0 } };
    if (n === 'ig_review_imports') data = { ok: true, to_review: 0, imports: [] };
    if (n === 'ig_sync_notices') data = list;
    if (n === 'ig_sync_notice_dismiss') { localStorage.setItem('__igs', JSON.stringify(list.filter(x => x.id !== a.p_id))); data = { ok: true }; }
    if (n === 'ig_sync_relist') { localStorage.setItem('__igs', JSON.stringify(list.filter(x => x.id !== a.p_id))); data = { ok: true, published: ['c2'], skipped: [] }; }
    return Promise.resolve({ data, error: null });
  };
  return c; };
})();`;

const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
const today = new Date().toLocaleDateString('en-CA');
await ctx.addInitScript(([today, list]) => {
  localStorage.setItem('smExited:tester', 'show_a|' + today); window.confirm = () => true;
  if (!localStorage.getItem('__igs')) localStorage.setItem('__igs', JSON.stringify(list));
}, [today, NOTICES]);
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

// ── switch off: nothing loaded ──
await signIn('/app.html?ig_listings=0&x_listings=0');
check('switch off: notices not loaded', (await log('ig_sync_notices')).length === 0);
check('switch off: no post rows on Home', !/Instagram post/.test(await text('#ss2Home')));
await page.evaluate(() => signOut()); await wait(500);

// ── switch on ──
await signIn('/app.html?ig_listings=1&marketplace=1');
await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(900);
let h = await text('#ss2Home');
check('Home: deleted post row', /Your Instagram post was deleted, so 1 listing was taken down/.test(h));
check('Home: post says sold row', /Your Instagram post says 1 card sold/.test(h));
check('Home: price updated row', /Price updated from your Instagram post on 1 card/.test(h));
check('Home: mark your post sold row', /1 card from your Instagram post sold/.test(h) && /Mark your post sold/.test(h));

await page.evaluate(() => { location.hash = '#/s/import/review'; }); await wait(900);
let t = await text('#igReviewRoot');
check('review screen: "Updates from your Instagram posts" above "Nothing to review"',
  t.indexOf('Updates from your Instagram posts') >= 0 && t.indexOf('Updates from your Instagram posts') < t.indexOf('Nothing to review'));
check('price notice shows $50 → $40 with the stock code elsewhere', /\$50 → \$40/.test(t) && /R-2/.test(t));
check('post links open Instagram in a new tab', await page.$$eval('#igReviewRoot .igs-notice a[target="_blank"]', els => els.some(a => a.href.includes('/p/DEL/'))));

// Log the sale → Sell Drawer for that card, nothing recorded yet.
await page.click(`[data-notice="${N(2)}"] button:has-text("Log the sale")`); await wait(500);
check('Log the sale opens the Sell Drawer for that card', await page.evaluate(() => document.getElementById('sellDrawerOverlay').classList.contains('open'))
  && /Dylan Crews/.test(await text('#sellDrawerOverlay')));
check('nothing marked sold by opening it', (await log('record_sale')).length === 0
  && await page.evaluate(() => inventory.find(c => c._dbId === 'c1').Status !== 'Sold'));
await page.evaluate(() => closeSellDrawer()); await wait(300);

// Re-list.
await page.click(`[data-notice="${N(1)}"] button:has-text("Re-list")`); await wait(1500);
check('Re-list calls ig_sync_relist and the notice goes away', (await log('ig_sync_relist')).length === 1
  && !(await page.$(`[data-notice="${N(1)}"]`)));
check('toast: "1 card back on sale"', /1 card back on sale/.test(await text('#toast')));

// Dismiss.
await page.click(`[data-notice="${N(4)}"] button:has-text("Done")`); await wait(800);
check('Done dismisses the reminder', (await log('ig_sync_notice_dismiss')).some(p => p.p_id === N(4)) && !(await page.$(`[data-notice="${N(4)}"]`)));

// Edit Card note.
await page.evaluate(() => openCEM(inventory.findIndex(c => c._dbId === 'c2'))); await wait(400);
check('Edit Card: "Price updated from your Instagram post (was $50)"', await page.isVisible('#igsPriceNote')
  && /Price updated from your Instagram post \(was \$50\)/.test(await text('#igsPriceNote')));
await page.evaluate(() => closeCEM()); await wait(200);
await page.evaluate(() => openCEM(inventory.findIndex(c => c._dbId === 'c1'))); await wait(300);
check('Edit Card: no note on other cards', !(await page.$('#igsPriceNote')));
await page.evaluate(() => closeCEM()); await wait(200);

// Layout.
await page.evaluate(() => { location.hash = '#/s/import/review'; }); await wait(600);
check('buttons are at least 44px tall', await page.$$eval('#igReviewRoot .igs-btn', els => els.every(e => e.getBoundingClientRect().height >= 43.5)));
check('no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

// Before the migration.
await page.evaluate(() => signOut()); await wait(500);
await page.evaluate(() => localStorage.setItem('__igscfg', JSON.stringify({ missing: true })));
await signIn('/app.html?ig_listings=1&marketplace=1');
await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(800);
check('migration not run: no rows, no errors', !/Instagram post/.test(await text('#ss2Home')));

check('no page errors', errors.length === 0, errors.join(' | '));
console.log(fails ? `\n${fails} failed (${deviceName})` : `\nall passed (${deviceName})`);
await browser.close();
process.exit(fails ? 1 : 0);
