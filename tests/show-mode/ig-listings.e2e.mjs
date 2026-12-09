// Instagram listings Phase 1: Profile → "Instagram listings" (js/ig-listings.js) and the Marketplace
// panel's defaults saved on the account (js/marketplace-dealer.js).
//   node ig-listings.e2e.mjs "iPhone 13"     (also "Pixel 7", "Desktop Chrome"; pages served from disk)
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

// The server side of the Phase 1 functions, kept in localStorage like the rest of the mock.
const extra = `;(() => { const orig = window.supabase.createClient; window.supabase.createClient = function () {
  const c = orig.apply(this, arguments); const rpc = c.rpc;
  const st = () => JSON.parse(localStorage.getItem('__ig') || '{"acc":null,"auto":false,"missing":false}');
  const put = s => localStorage.setItem('__ig', JSON.stringify(s));
  const accJson = a => a && { username: a.username, verified: !!a.verified_at, verified_at: a.verified_at,
    code_pending: !a.verified_at && a.expires > new Date().toISOString(), code_expires_at: a.verified_at ? null : a.expires,
    listing_opt_in: a.opt, auto_list: a.auto };
  c.rpc = (n, a) => {
    const known = ['ig_my_account', 'ig_start_verification', 'ig_set_listing_options', 'ig_revoke', 'set_listing_defaults'];
    if (!known.includes(n)) return rpc(n, a);
    window.__mockLog.push({ table: 'rpc', op: n, payload: a });
    const s = st();
    if (s.missing) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + n } });
    let data;
    if (n === 'ig_my_account') data = { ok: true, account: accJson(s.acc), auto_list_available: s.auto };
    if (n === 'ig_start_verification') {
      if (a.p_username === 'taken') data = { error: 'username_taken' };
      else {
        const code = 'CS-' + 'ABCDE23456'.split('').sort(() => Math.random() - 0.5).slice(0, 5).join('');
        const expires = new Date(Date.now() + 48 * 3600e3).toISOString();
        if (!s.acc || s.acc.username !== a.p_username) s.acc = { username: a.p_username, opt: false, auto: false };
        Object.assign(s.acc, { expires, verified_at: null });
        put(s); data = { ok: true, code, expires_at: expires, account: accJson(s.acc) };
      }
    }
    if (n === 'ig_set_listing_options') {
      if (!s.acc) data = { error: 'no_account' };
      else if (a.p_auto_list && !s.auto) data = { error: 'auto_list_unavailable' };
      else { s.acc.opt = a.p_opt_in; s.acc.auto = a.p_auto_list; put(s); data = { ok: true, account: accJson(s.acc) }; }
    }
    if (n === 'ig_revoke') { const had = !!s.acc; s.acc = null; put(s); data = { ok: true, revoked: had }; }
    if (n === 'set_listing_defaults') {
      const S = window.__srv; const row = { seller_id: 'u1', accepts_offers: a.p_accepts_offers, ship: a.p_ship,
        flat_shipping_cents: a.p_ship ? a.p_flat_shipping_cents : null, pickup: a.p_pickup, pickup_show_id: a.p_pickup_show_id };
      S.dealer_listing_defaults = [row]; localStorage.setItem('__srv', JSON.stringify(S));
      data = { ok: true, defaults: row };
    }
    return Promise.resolve({ data, error: null });
  };
  return c; }; })();`;

const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
const today = new Date().toLocaleDateString('en-CA');
await ctx.addInitScript(([today]) => { localStorage.setItem('smExited:tester', 'show_a|' + today); window.confirm = () => true; }, [today]);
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
const signIn = async (url) => {
  await page.goto(BASE + url); await page.waitForTimeout(400);
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth()); await page.waitForTimeout(2500);
};
const body = () => page.textContent('#igListingsBody').then(t => t.replace(/\s+/g, ' ').trim());
const rpcs = (n) => page.evaluate((n) => window.__mockLog.filter(l => l.op === n).map(l => l.payload), n);
const ig = (fn) => page.evaluate(fn);

// ── switch off ──
await signIn('/app.html?ig_listings=0');
await page.evaluate(() => openProfile()); await page.waitForTimeout(400);
check('switch off: no Instagram listings section', !(await page.isVisible('#igListingsSection')));
await page.evaluate(() => { closeProfile(); signOut(); }); await page.waitForTimeout(500);

// ── not verified ──
await signIn('/app.html?ig_listings=1');
await page.evaluate(() => { document.getElementById('prof_ig') && (getProfile(currentSeller).instagram = ''); openProfile(); }); await page.waitForTimeout(500);
check('section shown with the test switch', await page.isVisible('#igListingsSection'));
check('no handle: asks for one first', /Add your Instagram handle above/.test(await body()));
await page.fill('#prof_ig', '@Dealer_A'); await page.waitForTimeout(100);
check('handle typed: Verify @dealer_a', /Not verified · @dealer_a/.test(await body()) && await page.isVisible('#igListingsBody .ig-btn'));
await page.click('#igListingsBody .ig-btn'); await page.waitForTimeout(500);
const start = await rpcs('ig_start_verification');
check('verification started for the lowercased handle', start.length === 1 && start[0].p_username === 'dealer_a');
const code = (await page.textContent('#igListingsBody .ig-code').catch(() => '')).trim();
check('code shown', /^CS-[A-Z0-9]{5}$/.test(code), code);
const b1 = await body();
check('waiting state with instructions: tag in the photo', /Waiting · @dealer_a/.test(b1) && /Tag @cardshow\.io in the photo/.test(b1) && /works until/.test(b1));
check('opt-in offered before verification, explained', /starts once your account is verified/.test(b1));
await page.check('#igOptIn'); await page.waitForTimeout(400);
const opt = await rpcs('ig_set_listing_options');
check('opt-in saved (no auto-list)', opt.length === 1 && opt[0].p_opt_in === true && opt[0].p_auto_list === false);
check('auto-list hidden while the pilot switch is off', !(await page.isVisible('#igAutoList')));
const small = await page.$$eval('#igListingsBody button, #igListingsBody label.ig-opt', els =>
  els.filter(e => e.offsetParent).filter(e => e.getBoundingClientRect().height < 44).map(e => e.textContent.trim().slice(0, 30)));
check('tap targets at least 44px', small.length === 0, JSON.stringify(small));
check('no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

// Reopen: the code is still shown from this device
await page.evaluate(() => { closeProfile(); openProfile(); }); await page.waitForTimeout(500);
check('code shown again after reopening', (await page.textContent('#igListingsBody .ig-code')).trim() === code);

// Another device: no saved code
await page.evaluate(() => localStorage.removeItem('igVerifyCode:' + currentSeller));
await page.evaluate(() => { closeProfile(); openProfile(); }); await page.waitForTimeout(500);
check('other device: says the code was shown elsewhere', /shown on another device/.test(await body()) && !(await page.isVisible('#igListingsBody .ig-code')));

// Different handle typed
await page.fill('#prof_ig', 'other_cards'); await page.waitForTimeout(100);
check('different handle: offers to verify it instead', /Your profile says @other_cards/.test(await body()));
await page.fill('#prof_ig', 'taken'); await page.waitForTimeout(100);
await page.click('#igListingsBody .ig-warn .ig-link'); await page.waitForTimeout(400);
check('taken handle: plain message', /already linked to another CardShow seller/.test(await body()));
await page.fill('#prof_ig', 'dealer_a');

// ── verified (the collector did it) ──
await ig(() => { const s = JSON.parse(localStorage.getItem('__ig')); s.acc.verified_at = '2026-12-04T15:00:00Z'; s.acc.opt = true; localStorage.setItem('__ig', JSON.stringify(s)); });
await page.evaluate(() => { closeProfile(); openProfile(); }); await page.waitForTimeout(500);
check('verified: date and handle', /Verified on Dec 4, 2026 · @dealer_a/.test(await body()));
check('opt-in stays on', await page.isChecked('#igOptIn'));
await ig(() => { const s = JSON.parse(localStorage.getItem('__ig')); s.auto = true; localStorage.setItem('__ig', JSON.stringify(s)); });
await page.evaluate(() => { closeProfile(); openProfile(); }); await page.waitForTimeout(500);
check('auto-list offered when the pilot allows it', await page.isVisible('#igAutoList') && !(await page.isDisabled('#igAutoList')));
await page.check('#igAutoList'); await page.waitForTimeout(400);
const opt2 = (await rpcs('ig_set_listing_options')).pop();
check('auto-list saved with opt-in', opt2.p_opt_in === true && opt2.p_auto_list === true);
await page.uncheck('#igOptIn'); await page.waitForTimeout(400);
const opt3 = (await rpcs('ig_set_listing_options')).pop();
check('turning opt-in off turns auto-list off too', opt3.p_opt_in === false && opt3.p_auto_list === false);

// ── revoke ──
await page.fill('#prof_ig', 'dealer_a'); await page.click('#igListingsBody .ig-danger'); await page.waitForTimeout(500);
{ const r = await rpcs('ig_revoke'), b = await body(); check('stop using: revoked, back to not verified', r.length === 1 && /Not verified · @dealer_a/.test(b), r.length + ' ' + b); }

// ── migration not run ──
await ig(() => localStorage.setItem('__ig', JSON.stringify({ missing: true })));
await page.evaluate(() => { closeProfile(); openProfile(); }); await page.waitForTimeout(500);
check('migration not run: being set up', /still being set up/.test(await body()));
await page.evaluate(() => closeProfile());

// ── Listing defaults on the account (Marketplace panel) ──
await ig(() => localStorage.setItem('__ig', JSON.stringify({ acc: null, auto: false })));
await ig(() => { localStorage.setItem('mkDefaults:' + currentSeller, JSON.stringify({ acceptsOffers: false, ship: true, pickup: false, shipPrice: '4', pickupShow: '' }));
  window.__srv.dealer_listing_defaults = []; localStorage.setItem('__srv', JSON.stringify(window.__srv)); _mkServerDef = null; });
await ig(() => mkLoadServerDefaults()); await page.waitForTimeout(300);
const up = (await rpcs('set_listing_defaults')).pop();
check('no row on the account: this device\'s defaults copied up', up && up.p_accepts_offers === false && up.p_flat_shipping_cents === 400 && up.p_ship === true);
await ig(() => { window.__srv.dealer_listing_defaults = [{ seller_id: 'u1', accepts_offers: true, ship: false, flat_shipping_cents: null, pickup: true, pickup_show_id: null }];
  localStorage.setItem('__srv', JSON.stringify(window.__srv)); _mkServerDef = null; });
await ig(() => mkLoadServerDefaults());
const d = await ig(() => mkDefaults());
check('account defaults win over this device', d.acceptsOffers === true && d.ship === false && d.pickup === true, JSON.stringify(d));
await ig(() => _mkSaveDefaults({ acceptsOffers: true, ship: true, pickup: false, shipPrice: '0', pickupShow: '' })); await page.waitForTimeout(300);
const sv = (await rpcs('set_listing_defaults')).pop();
check('saving from the panel saves on the account (free shipping = 0)', sv.p_ship === true && sv.p_flat_shipping_cents === 0 && sv.p_pickup === false);

check('no script errors', errors.length === 0, errors.join(' | '));
await ctx.close();
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
