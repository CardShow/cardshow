// Instagram pilot admin tab (platform owner). The three pilot RPCs are faked in-page.
//   node ig-pilot-admin.e2e.mjs "iPhone 13"     (serve the repo root on :8765 first)
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${extra}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

const FAKE = () => {
  const st = window.__ip = { calls: [], certCheck: null, on: false, met: false, excluded: false };
  const gate = () => ({ reviewed: st.met ? 210 : 120, reviewed_needed: 200, unchanged: 0, unchanged_pct: st.met ? 0.97 : 0.9,
    pct_needed: 0.95, wrong_cert: st.certCheck === 'wrong' ? 1 : 0, cert_to_check: st.certCheck ? 0 : 1, met: st.met && st.certCheck === 'ok' });
  const metrics = days => ({ ok: true, days, generated_at: new Date().toISOString(), pilot_switch: st.on, gate: gate(),
    totals: { imports: 14, items: 60, matched: 48, needs_look: 12, priced: 40, reviewed: 45, unchanged: 41, listed: 33, auto_listed: 0,
      median_post_to_list_minutes: 95, open: 3, not_a_card: 1, failed_reasons: [{ error: "We couldn't find any cards in these photos", n: 2 }] },
    usage: { month: '2026-12-01', cardsight_calls: 210, cardsight_cap: 250, claude_images: 80, images_today: 30,
      platform_daily_cap: 1000, dealer_daily_cap: 100, waiting_for_limit: 1 },
    dealers: [{ seller_id: 's1', handle: 'titocollects', display_name: 'Tito', instagram: 'titocollects', verified_at: '2026-12-05', opt_in: true,
      auto_list: false, excluded: st.excluded, imports: 10, failed: 2, items: 50, matched: 40, needs_look: 10, priced: 35, reviewed: 40, unchanged: 37, listed: 30,
      open: 3, median_post_to_list_minutes: 95, images_today: 100, last_import_at: new Date().toISOString() }],
    cert_checks: [{ item_id: 'it1', cert_check: st.certCheck, handle: 'titocollects', title: '2024 Topps Chrome Skenes', grader: 'PSA',
      grade: '10', cert_read: '12345678', cert_now: '12345679', listed_at: new Date().toISOString(), permalink: 'https://www.instagram.com/p/x/' }],
    recent_imports: [{ id: 'i1', handle: 'titocollects', source: 'ig_tag', status: 'failed', images: 2, items: 0, listed: 0,
      error: "We couldn't find any cards in these photos", created_at: new Date().toISOString() }] });
  const orig = db.rpc.bind(db);
  db.rpc = (name, a) => {
    if (!name.startsWith('ig_pilot_')) return orig(name, a);
    st.calls.push({ name, a });
    let data;
    if (name === 'ig_pilot_metrics') data = metrics(a.p_days);
    if (name === 'ig_pilot_cert_check') { st.certCheck = a.p_result; data = { ok: true, gate: gate() }; }
    if (name === 'ig_pilot_exclude_seller') { st.excluded = a.p_exclude; data = { ok: true }; }
    if (name === 'ig_pilot_set_auto_list') {
      if (a.p_on && !gate().met) data = { error: 'gate_not_met' }; else { st.on = a.p_on; data = { ok: true, on: a.p_on, dealers_turned_off: a.p_on ? 0 : 2 }; }
    }
    return Promise.resolve({ data, error: null });
  };
};

async function setup(platformOwner) {
  const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await ctx.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock }));
  await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
  await ctx.route('**/.netlify/functions/**', r => r.fulfill({ contentType: 'application/json', body: '{"success":false}' }));
  await page.goto(BASE + '/app.html');
  await wait(400);
  await page.evaluate(po => {
    const S = window.__srv;
    S.admins = [{ id: 'u1' }];
    S.platform_admins = po ? [{ id: 'u1' }] : [];
    S.shows = [];
    localStorage.setItem('__srv', JSON.stringify(S));
    authRoleSelected = 'admin';
    document.getElementById('authAdminEmail').value = 't@x.com';
    document.getElementById('authAdminPass').value = 'password1';
  }, platformOwner);
  await page.evaluate(() => submitAuth());
  await wait(1500);
  await page.evaluate(FAKE);
  return { ctx, page, errors };
}

{
  const { ctx, page } = await setup(false);
  check('organizer: no Instagram tab', !(await page.isVisible('#adminTabIgPilot')));
  await ctx.close();
}

const { ctx, page, errors } = await setup(true);
check('platform owner sees the Instagram tab', await page.isVisible('#adminTabIgPilot'));
await page.click('#adminTabIgPilot'); await wait(400);
let body = await page.textContent('#ipBody');
check('asks for the last 30 days', (await page.evaluate(() => window.__ip.calls[0])).a.p_days === 30);
check('gate: not met, 120 of 200, 90% vs 95%, 1 cert to check', /Not met yet/.test(body) && /120 of 200/.test(body)
  && /90% · need 95%/.test(body) && /1 to check below/.test(body), body.slice(0, 300));
check('turn-on button disabled while not met', await page.isDisabled('button:has-text("Turn on automatic listing")'));
check('totals: posts, cards, needed a look 20%, price read 66.7%, unchanged 91.1%, median 1.6 hr',
  /Posts and uploads/.test(body) && /20%/.test(body) && /66\.7%/.test(body) && /91\.1%/.test(body) && /1\.6 hr/.test(body));
check('usage: CardSight 210 / 250 warned, photos today 30 / 1,000', /210 \/ 250/.test(body) && /30 \/ 1,000/.test(body)
  && await page.locator('.pa-stat-val.warn', { hasText: '210 / 250' }).count() === 1);
check('dealer row: Tito, verified, opted in, 2 failed, at the daily photo limit', /Tito/.test(body) && /@titocollects · verified · opted in/.test(body)
  && /\(2 failed\)/.test(body) && await page.locator('.ip-table td.ip-warn').count() === 1);
check('cert check row: read vs now, post link', /read 12345678/.test(body) && /now 12345679/.test(body)
  && await page.locator('#ipBody a[href="https://www.instagram.com/p/x/"]').count() >= 1);
check('recent posts with why they failed', /Why posts failed: We couldn't find any cards in these photos \(2\)/.test(body) && /Failed/.test(body));

await page.selectOption('#ipRange', 'all'); await wait(300);
check('All time asks for no day limit', (await page.evaluate(() => window.__ip.calls.at(-1))).a.p_days === null);

await page.click('button:has-text("Wrong cert")'); await wait(300);
check('Wrong cert is saved and shown', (await page.evaluate(() => window.__ip.certCheck)) === 'wrong'
  && /Wrong cert/.test(await page.textContent('#ipBody .dir-badge.req')));
await page.click('#ipBody button:has-text("Undo")'); await wait(300);
await page.evaluate(() => { window.__ip.met = true; });
await page.click('button:has-text("The listing was right")'); await wait(300);
body = await page.textContent('#ipBody');
check('after marking OK with enough reviews, the gate is met', /Met/.test(body) && !/Not met yet/.test(body)
  && !(await page.isDisabled('button:has-text("Turn on automatic listing")')));
await page.click('button:has-text("Turn on automatic listing")'); await wait(300);
check('turning on calls the switch and shows Turn off', (await page.evaluate(() => window.__ip.on)) === true
  && await page.isVisible('button:has-text("Turn off automatic listing")'));
await page.click('button:has-text("Turn off automatic listing")'); await wait(300);
check('turning off works', (await page.evaluate(() => window.__ip.on)) === false);

await page.click('.ip-table button:has-text("Leave out")'); await wait(300);
check('Leave out marks the dealer left out', (await page.evaluate(() => window.__ip.excluded)) === true
  && /Left out of the pilot numbers/.test(await page.textContent('.ip-table')));
await page.click('.ip-table button:has-text("Count again")'); await wait(300);
check('Count again brings them back', (await page.evaluate(() => window.__ip.excluded)) === false
  && await page.isVisible('.ip-table button:has-text("Leave out")'));

const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
check('no sideways scroll (the dealer table scrolls inside its box)', !sideways);
await page.evaluate(() => signOut()); await wait(500);
check('sign-out hides the tab', !(await page.isVisible('#adminTabIgPilot')));
check('no page errors', errors.length === 0, errors.join(' | '));
await ctx.close();
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
