// X stack sales Phase 1: Profile → "X stack sales" (connect X, js/x-stacks.js) and the Stack sale rules dialog.
//   node x-stacks.e2e.mjs "iPhone 13"     (also "Pixel 7", "Desktop Chrome"; pages served from disk)
import { chromium, devices } from 'playwright';
import fs from 'fs';
import path from 'path';
import { houseRulesLines } from '../../buyer/src/lib/houseRules.js';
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
  const st = () => JSON.parse(localStorage.getItem('__xs') || '{"acc":null,"rules":null,"missing":false}');
  const put = s => localStorage.setItem('__xs', JSON.stringify(s));
  const kinds = () => [...new Set(((window.__srv.dealer_payment_methods || [])[0]?.methods || []).map(m => m.kind))];
  c.rpc = (n, a) => {
    const known = ['x_my_account', 'my_house_rules', 'set_house_rules', 'x_disconnect'];
    if (!known.includes(n)) return rpc(n, a);
    window.__mockLog.push({ table: 'rpc', op: n, payload: a });
    const s = st();
    if (s.missing) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + n } });
    let data;
    if (n === 'x_my_account') data = { account: s.acc };
    if (n === 'my_house_rules') data = { rules: s.rules, payment_kinds: kinds() };
    if (n === 'set_house_rules') {
      const r = { ...a.p_rules, shipping_rules: [...a.p_rules.shipping_rules].sort((x, y) => (x.max_cards ?? 1e9) - (y.max_cards ?? 1e9)) };
      s.rules = r; put(s); data = { ok: true, rules: r };
    }
    if (n === 'x_disconnect') { const had = !!s.acc; s.acc = null; put(s); data = { ok: true, disconnected: had }; }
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
const connectCalls = [];
await ctx.route('**/.netlify/functions/**', r => {
  const u = new URL(r.request().url());
  if (u.pathname.endsWith('/x-connect')) {
    connectCalls.push({ auth: r.request().headers().authorization || '' });
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true,
      url: 'https://x.com/i/oauth2/authorize?response_type=code&client_id=c&scope=tweet.read%20users.read&state=s' }) });
  }
  r.fulfill({ contentType: 'application/json', body: '{}' });
});
let xVisited = '';
await ctx.route('https://x.com/**', r => { xVisited = r.request().url(); r.fulfill({ contentType: 'text/html', body: '<h1>X sign in</h1>' }); });
await ctx.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock + extra }));
await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const signIn = async (url) => {
  await page.goto(BASE + url); await page.waitForTimeout(400);
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth()); await page.waitForTimeout(2500);
};
const body = () => page.textContent('#xsProfileBody').then(t => t.replace(/\s+/g, ' ').trim());
const rpcs = (n) => page.evaluate((n) => window.__mockLog.filter(l => l.op === n).map(l => l.payload), n);
const setState = (s) => page.evaluate((s) => localStorage.setItem('__xs', JSON.stringify(s)), s);
const reopen = async () => { await page.evaluate(() => { closeProfile(); openProfile(); }); await page.waitForTimeout(500); };
const small = (sel) => page.$$eval(sel, els => els.filter(e => e.offsetParent && getComputedStyle(e).visibility !== 'hidden')
  .filter(e => e.getBoundingClientRect().height < 44).map(e => (e.getAttribute('aria-label') || e.textContent || e.name || '').trim().slice(0, 30)));

// ── on by default (2026-12-18); ?x_listings=0 hides it on one browser ──
await signIn('/app.html?x_listings=default');
await page.evaluate(() => openProfile()); await page.waitForTimeout(400);
check('on by default: X stack sales section shown', await page.isVisible('#xsProfileSection'));
await page.evaluate(() => { closeProfile(); signOut(); }); await page.waitForTimeout(500);
await signIn('/app.html?x_listings=0');
await page.evaluate(() => openProfile()); await page.waitForTimeout(400);
check('?x_listings=0: no X stack sales section', !(await page.isVisible('#xsProfileSection')));
await page.evaluate(() => { closeProfile(); signOut(); }); await page.waitForTimeout(500);

// ── not connected ──
await signIn('/app.html?x_listings=1');
await page.evaluate(() => openProfile()); await page.waitForTimeout(500);
check('section shown with the test switch, under Instagram listings', await page.isVisible('#xsProfileSection')
  && await page.evaluate(() => document.getElementById('igListingsSection').nextElementSibling?.id === 'xsProfileSection'));
check('not connected: Connect X, says only the username is read', /X not connected/.test(await body()) && /only reads your username/.test(await body())
  && await page.isVisible('#xsConnectBtn'));
check('rules not set yet: Set stack sale rules', /Not set yet/.test(await body()) && /Set stack sale rules/.test(await body()));
check('profile section: tap targets at least 44px', (await small('#xsProfileBody button')).length === 0, JSON.stringify(await small('#xsProfileBody button')));

// ── Connect X ──
await page.click('#xsConnectBtn'); await page.waitForTimeout(1200);
check('Connect X calls x-connect with the seller\'s session', connectCalls.length === 1 && /^Bearer \S+/.test(connectCalls[0].auth));
check('then sends the seller to X\'s sign-in page', xVisited.startsWith('https://x.com/i/oauth2/authorize'), xVisited);

// X sends them back through x-callback.js, which redirects to /app.html?x_link=ok
await page.goto(BASE + '/manifest.webmanifest');
await setState({ acc: { username: 'chuy_cards', x_user_id: '1234567', verified_at: '2026-12-11T18:00:00Z', connected: true }, rules: null });
await page.goto(BASE + '/app.html?x_listings=1&x_link=ok'); await page.waitForTimeout(400);
if (await page.isVisible('#authEmail')) { await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1'); await page.evaluate(() => submitAuth()); }
await page.waitForFunction(() => document.getElementById('profileOverlay')?.classList.contains('open'), null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(800);
check('back from X: Profile opens showing the connected account', /Connected · @chuy_cards/.test(await body()), await body());
check('back from X: "X account connected" toast', /X account connected/.test(await page.textContent('#toast').catch(() => '')));
check('back from X: x_link removed from the address', !page.url().includes('x_link'));

await page.evaluate(() => closeProfile());
await page.goto(BASE + '/app.html?x_listings=1&x_link=taken'); await page.waitForTimeout(400);
if (await page.isVisible('#authEmail')) { await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1'); await page.evaluate(() => submitAuth()); }
await page.waitForFunction(() => /another CardShow seller/.test(document.getElementById('toast')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
check('X account linked to another seller: plain message', /already connected to another CardShow seller/.test(await page.textContent('#toast').catch(() => '')));
await page.evaluate(() => closeProfile());

// ── Stack sale rules ──
await page.evaluate(() => openProfile()); await page.waitForTimeout(500);
await page.click('#xsProfileBody .ig-btn'); await page.waitForTimeout(500);
check('rules dialog opens (Profile closes behind it)', await page.isVisible('#xsRulesOverlay .modal') && !(await page.evaluate(() => document.getElementById('profileOverlay').classList.contains('open'))));
check('starts with PWE and BMWT rows, prices empty', (await page.$$eval('#xsTiers .xs-tier-name', els => els.map(e => e.value))).join() === 'PWE,BMWT'
  && (await page.$$eval('#xsTiers .xs-tier-price', els => els.map(e => e.value))).join() === ',');
check('preview asks for the missing price first', /Add a price for PWE/.test(await page.textContent('#xsPreviewList')));
await page.click('#xsRulesSave'); await page.waitForTimeout(300);
check('saving with a missing price is refused, nothing sent', /Add a price for PWE/.test(await page.textContent('#xsRulesErr')) && (await rpcs('set_house_rules')).length === 0);

const prices = page.locator('#xsTiers .xs-tier-price');
await prices.nth(0).fill('2'); await prices.nth(1).fill('7.5');
await page.fill('#xsRulesForm [name=gs_fee_pct]', '3');
await page.fill('#xsRulesForm [name=pay_within_hours]', '48');
await page.fill('#xsRulesForm [name=free_over]', '50');
await page.check('#xsRulesForm [name=holder_not_included]');
await page.waitForTimeout(200);
const prev = (await page.textContent('#xsPreviewList')).replace(/\s+/g, ' ');
check('preview: what buyers will see', /Claim a card with "take"\. A take beats any offer\./.test(prev) && /PWE \$2 \(up to 3 cards\) · BMWT \$7\.50/.test(prev)
  && /Free shipping over \$50/.test(prev) && /Pay within 48 hours/.test(prev) && /Holders shown in the photos don't ship/.test(prev), prev);
check('no payment methods yet: says so, fee still shown', /You haven't added how buyers pay you yet/.test(await page.textContent('#xsRulesForm'))
  && /Goods & Services adds 3%/.test(prev));

await page.fill('#xsRulesForm [name=claim_word]', 'take it'); await page.waitForTimeout(100);
await page.click('#xsRulesSave'); await page.waitForTimeout(300);
check('two-word claim word refused', /one word, letters only/.test(await page.textContent('#xsRulesErr')) && (await rpcs('set_house_rules')).length === 0);
await page.fill('#xsRulesForm [name=claim_word]', 'TAKE');

for (let i = 0; i < 4; i++) await page.click('#xsAddTierBtn');
check('up to 6 shipping options, then the add button hides', (await page.locator('#xsTiers .xs-tier').count()) === 6 && !(await page.isVisible('#xsAddTierBtn')));
for (let i = 0; i < 4; i++) await page.locator('#xsTiers .xs-tier-del').last().click();
check('removing options keeps the filled rows', (await page.locator('#xsTiers .xs-tier').count()) === 2
  && (await page.$$eval('#xsTiers .xs-tier-price', els => els.map(e => e.value))).join() === '2,7.5');
check('rules dialog: tap targets at least 44px', (await small('#xsRulesOverlay button, #xsRulesOverlay input:not([type=checkbox]), #xsRulesOverlay label.drop-pref-opt')).length === 0,
  JSON.stringify(await small('#xsRulesOverlay button, #xsRulesOverlay input:not([type=checkbox]), #xsRulesOverlay label.drop-pref-opt')));
check('rules dialog: no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1
  && [...document.querySelectorAll('#xsRulesOverlay .modal *')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)));

// Payment methods live in "How buyers pay you", private to invoices
await page.click('#xsRulesForm .ig-link'); await page.waitForTimeout(500);
check('Edit payment methods opens How buyers pay you on top', await page.isVisible('#ordPayOverlay .modal')
  && await page.evaluate(() => document.body.lastElementChild?.id === 'ordPayOverlay' || [...document.body.children].indexOf(document.getElementById('ordPayOverlay')) > [...document.body.children].indexOf(document.getElementById('xsRulesOverlay'))));
await page.fill('#ordPayForm [name=venmo]', '@chuy-venmo');
await page.fill('#ordPayForm [name=paypal]', 'paypal.me/chuy');
await page.click('#ordPaySave'); await page.waitForTimeout(500);
const prev2 = (await page.textContent('#xsPreviewList')).replace(/\s+/g, ' ');
check('after saving payment methods the rules dialog shows the kinds, never the handles',
  /You take Venmo or PayPal/.test(await page.textContent('#xsRulesForm')) && /Pay with Venmo or PayPal\. PayPal Goods & Services adds 3%/.test(prev2)
  && !/chuy-venmo|paypal\.me/.test(prev2), prev2);

await page.click('#xsRulesSave'); await page.waitForTimeout(500);
const saved = (await rpcs('set_house_rules')).pop();
check('rules saved: claim word lowercased, money in cents, blanks as null', saved && saved.p_rules.claim_word === 'take' && saved.p_rules.gs_fee_pct === 3
  && saved.p_rules.pay_within_hours === 48 && saved.p_rules.free_over_cents === 5000 && saved.p_rules.max_cards_per_stack === null
  && JSON.stringify(saved.p_rules.shipping_rules) === JSON.stringify([{ name: 'PWE', max_cards: 3, cents: 200 }, { name: 'BMWT', max_cards: null, cents: 750 }])
  && saved.p_rules.holder_not_included === true && saved.p_rules.ships_with === 'USPS', JSON.stringify(saved));
check('payment handles are never part of the rules', !JSON.stringify(saved).includes('chuy-venmo'));
check('dialog closes with a toast', !(await page.isVisible('#xsRulesOverlay .modal')) && /Stack sale rules saved/.test(await page.textContent('#toast')));

// The seller's preview and the buyer site's House rules card use the same words
const r0 = { ...saved.p_rules, max_cards_per_stack: 20, accepts_offers: false };
const appLines = await page.evaluate((r) => xsRulesLines(r, ['venmo', 'paypal', 'zelle']), r0);
check('app preview lines = buyer site House rules lines', JSON.stringify(appLines) === JSON.stringify(houseRulesLines(r0, ['venmo', 'paypal', 'zelle'])),
  JSON.stringify(appLines));

await page.evaluate(() => openProfile()); await page.waitForTimeout(500);
check('profile shows the rules summary and Edit stack sale rules', /Stack sale rules · Claim a card with "take"/.test(await body()) && /Edit stack sale rules/.test(await body()));
await page.click('#xsProfileBody .ig-btn'); await page.waitForTimeout(400);
check('reopening the dialog shows the saved rules', (await page.inputValue('#xsRulesForm [name=free_over]')) === '50'
  && (await page.$$eval('#xsTiers .xs-tier-price', els => els.map(e => e.value))).join() === '2,7.5');
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
check('Escape closes the dialog', !(await page.isVisible('#xsRulesOverlay .modal')));

// ── Disconnect ──
await page.evaluate(() => openProfile()); await page.waitForTimeout(500);
await page.click('#xsProfileBody .ig-danger'); await page.waitForTimeout(500);
check('disconnect: x_disconnect called, back to Connect X', (await rpcs('x_disconnect')).length === 1 && /X not connected/.test(await body()));

// ── migration not run ──
await setState({ missing: true });
await reopen();
check('migration not run: being set up', /still being set up/.test(await body()));
await page.evaluate(() => closeProfile());

// ── sign-out clears it ──
await page.evaluate(() => signOut()); await page.waitForTimeout(500);
check('sign-out resets the X state', await page.evaluate(() => _xsAccount === undefined && _xsRules === undefined));

check('no script errors', errors.length === 0, errors.join(' | '));
await ctx.close();
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
