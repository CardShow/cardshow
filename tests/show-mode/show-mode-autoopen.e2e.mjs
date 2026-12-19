// Show Mode opens on its own only on a show day (bug 2026-12-19: a seller whose saved
// active show had ended was sent straight into Show Mode at sign-in).
//   node show-mode-autoopen.e2e.mjs "iPhone 13"   (needs: python3 -m http.server 8765 at the repo root)
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${extra}`); };
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA');

// shows: [{id, start, end}] the seller is in; active: the saved Add My Cards show; hash: URL hash on load
async function run({ showList, active, hash = '', v2 = false }) {
  const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
  await ctx.addInitScript(v => { if (!localStorage.getItem('sellerNavTest')) localStorage.setItem('sellerNavTest', v ? '1' : '0'); }, v2);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await ctx.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock }));
  await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
  await ctx.route('**/.netlify/functions/**', r => r.fulfill({ contentType: 'application/json', body: '{"success":false}' }));
  await page.goto(BASE + '/app.html');
  await page.waitForTimeout(400);
  await page.evaluate(({ showList, active }) => {
    const S = window.__srv;
    S.shows = showList.map(s => ({ id: s.id, name: s.id, date: '', location: 'Sacramento, CA', status: 'upcoming', start_date: s.start, end_date: s.end }));
    S.show_sellers = showList.map(s => ({ show_id: s.id, seller_id: 'u1', table_number: '1' }));
    S.show_inventory = [];
    localStorage.setItem('__srv', JSON.stringify(S));
    if (active) localStorage.setItem('activeShowId_tester', active);
  }, { showList, active });
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth());
  await page.waitForTimeout(1500);
  if (hash) {   // a fresh launch with a leftover link: new tab, so nothing in sessionStorage
    const p2 = await ctx.newPage();
    p2.on('pageerror', e => errors.push(e.message));
    await p2.goto(BASE + '/app.html' + hash);
    await p2.waitForTimeout(2000);
    await page.close();
    return { ctx, page: p2, errors };
  }
  return { ctx, page, errors };
}
const open = page => page.isVisible('#showModeRoot.open');
const openOn = page => page.evaluate(() => (typeof _smShowId !== 'undefined' && _smShowId) || null);

for (const v2 of [false, true]) {
  const tag = v2 ? '[v2]' : '[classic]';

  // 1. The reported case: saved active show is over, nothing today.
  {
    const { ctx, page, errors } = await run({ v2, showList: [{ id: 'old', start: day(-40), end: day(-32) }], active: 'old' });
    check(`${tag} ended active show → Show Mode stays closed at sign-in`, !(await open(page)));
    check(`${tag} no #/sm/ link left in the URL`, !(await page.evaluate(() => location.hash.startsWith('#/sm/'))));
    await page.evaluate(() => smOpenFromNav()); await page.waitForTimeout(500);
    check(`${tag} the Show Mode button still opens it on purpose`, (await open(page)) && (await openOn(page)) === 'old');
    await page.reload(); await page.waitForTimeout(2000);
    check(`${tag} refresh while it's open in this tab comes back to it`, (await open(page)) && (await openOn(page)) === 'old');
    await page.evaluate(() => smOpenClassic('inventory')); await page.waitForTimeout(300);
    await page.reload(); await page.waitForTimeout(2000);
    check(`${tag} after leaving it, a refresh stays on the dashboard`, !(await open(page)));
    check(`${tag} no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 2. A leftover #/sm/ link to an ended show, opened in a new tab.
  {
    const { ctx, page } = await run({ v2, showList: [{ id: 'old', start: day(-40), end: day(-32) }], hash: '#/sm/old' });
    check(`${tag} leftover link to an ended show → dashboard`, !(await open(page)) && !(await page.evaluate(() => location.hash.startsWith('#/sm/'))));
    await ctx.close();
  }

  // 3. Show day: opens by itself, on today's show even when the saved active show is an old one.
  {
    const { ctx, page } = await run({ v2, showList: [{ id: 'old', start: day(-40), end: day(-32) }, { id: 'today', start: day(0), end: day(1) }], active: 'old' });
    check(`${tag} show day → opens on its own`, await open(page));
    check(`${tag} opens on today's show, not the old active one`, (await openOn(page)) === 'today');
    await ctx.close();
  }

  // 4. An upcoming show isn't a show day.
  {
    const { ctx, page } = await run({ v2, showList: [{ id: 'soon', start: day(3), end: day(4) }], active: 'soon' });
    check(`${tag} upcoming active show → stays closed`, !(await open(page)));
    await ctx.close();
  }

  // 5. Leftover link to today's show still opens (mid-show reload on a phone).
  {
    const { ctx, page } = await run({ v2, showList: [{ id: 'today', start: day(0), end: day(0) }], hash: '#/sm/today/inventory' });
    check(`${tag} link to today's show reopens its screen`, (await open(page)) && (await page.evaluate(() => location.hash)) === '#/sm/today/inventory');
    await ctx.close();
  }
}

await browser.close();
console.log(fails ? `${fails} FAILED` : 'All passed');
process.exit(fails ? 1 : 0);
