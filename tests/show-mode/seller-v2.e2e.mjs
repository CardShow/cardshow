// Seller Dashboard v2, Phase 1: shell, routing, phone tab bar (js/seller-shell.js).
//   node seller-v2.e2e.mjs "iPhone 13"      (also "Pixel 7", "Desktop Chrome")
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const phone = deviceName !== 'Desktop Chrome';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
const today = new Date().toLocaleDateString('en-CA');
await ctx.addInitScript(([today]) => { if (localStorage.getItem('marketplaceTest') === null) localStorage.setItem('marketplaceTest', '0');
  localStorage.setItem('smExited:tester', 'show_a|' + today);   // start in the seller view, not Show Mode
  localStorage.setItem('cardshowTipsOff', '1');                  // first-use tips would cover the buttons
  window.confirm = () => true;
}, [today]);
await ctx.route('**/.netlify/functions/**', r => r.fulfill({ contentType: 'application/json', body: '{"success":false}' }));
// Registered after the catch-all above: Playwright tries the newest route first.
await ctx.route('**/.netlify/functions/card-image**', r => r.fulfill({ status: 200, contentType: 'image/png',
  body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64') }));
await ctx.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock }));
await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  [${deviceName}] ${label} ${extra}`); };
const wait = ms => page.waitForTimeout(ms);
const hash = () => page.evaluate(() => location.hash);
const vis = sel => page.isVisible(sel);
const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function login() {
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth());
  await wait(2200);
}
async function go(route) {
  // Phone: tab bar or More sheet. Desktop: left nav.
  if (!phone) { await page.click(`#sellerNav .ss2-nav-item[data-route="${route}"]`); }
  else if (['home', 'inventory', 'shows'].includes(route)) { await page.click(`#sellerTabBarV2 [data-route="${route}"]`); }
  else if (route === 'market') { await page.click('#ss2TabMarket'); }
  else {
    if (await vis('#ss2TabMore')) await page.click('#ss2TabMore'); else { await go('home'); await page.click('#ss2AvatarBtn'); }
    await wait(150);
    await page.click(`#ss2MoreSheet a[href="#/s/${route}"]`);
  }
  await wait(350);
}

// ── Classic view (?seller_nav=0; v2 is on by default since 2026-11-30) ──
await page.goto(BASE + '/app.html?seller_nav=0'); await wait(400);
await login();
check('flag off: no v2 class', !(await page.evaluate(() => document.body.classList.contains('seller-v2'))));
check('flag off: classic tab bar shown', await vis('#sellerTabBar'));
check('flag off: no left nav / tab bar', !(await vis('#sellerNav')) && !(await vis('#sellerTabBarV2')));
check('flag off: no #/s/ hash', !(await hash()).startsWith('#/s/'));
if (phone) check('flag off: FAB still there', await vis('#fabAddCard'));
check('flag off: unsold rows start ticked, as before', await page.evaluate(() =>
  [...document.querySelectorAll('#inventoryBody .card-check')].filter(b => b.checked).length === 2));
await page.evaluate(() => signOut()); await wait(600);
// Two more cards for Phase 2: one not at any show, one with no asking price.
await page.evaluate(() => {
  const S = window.__srv;
  S.inventory.push({ id: 'c4', seller_id: 'u1', card_title: '2022 Topps Bobby Witt Jr.', player: 'Bobby Witt Jr.', year: 2022, card_set: 'Topps', price: 25, status: 'Available', catalog_card_id: '11111111-2222-4333-8444-555555555555' });
  S.inventory.push({ id: 'c5', seller_id: 'u1', card_title: '2021 Donruss Wander Franco', player: 'Wander Franco', year: 2021, card_set: 'Donruss', price: 0, status: 'Available' });
  // Phase 4: a joined show later (self-joined) and one open to join.
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  S.shows.push({ id: 'show_b', name: 'Fall Card Expo', date: 'Soon', location: 'Expo Hall, Reno, NV', status: 'upcoming', access_code: 'FAL', start_date: day(5), end_date: day(6) });
  S.shows.push({ id: 'show_c', name: 'Winter Classic', date: 'Later', location: 'Civic Center, Fresno, CA', status: 'upcoming', access_code: 'WIN', start_date: day(12), end_date: day(12) });
  S.show_sellers.push({ show_id: 'show_b', seller_id: 'u1', table_number: null, self_joined: true });
  // A show that's over, with c4 still in it: it must not count as "at a show" or get a chip.
  S.shows.push({ id: 'show_old', name: 'Last Month Show', date: 'Past', location: 'Hall, Fresno, CA', status: 'past', access_code: 'OLD', start_date: day(-20), end_date: day(-19) });
  S.show_sellers.push({ show_id: 'show_old', seller_id: 'u1', table_number: 3, self_joined: false });
  S.show_inventory.push({ show_id: 'show_old', card_id: 'c4' });
  localStorage.setItem('__srv', JSON.stringify(S));
});

// ── Default: v2 for everyone once the stored choice is gone ──
await page.goto(BASE + '/app.html?seller_nav=default'); await wait(400);
check('?seller_nav=default forgets the choice', await page.evaluate(() => localStorage.getItem('sellerNavTest') === null));
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
check('default (no choice stored): v2 is on', await page.evaluate(() => document.body.classList.contains('seller-v2')));
await page.evaluate(() => signOut()); await wait(600);

// ── Flag on ──
await page.goto(BASE + '/app.html?seller_nav=1'); await wait(400);
check('test switch stripped from the URL and remembered', !(await page.evaluate(() => location.search.includes('seller_nav'))) && await page.evaluate(() => localStorage.getItem('sellerNavTest') === '1'));
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
check('flag on: v2 class', await page.evaluate(() => document.body.classList.contains('seller-v2')));
check('opens on Home', (await hash()) === '#/s/home' && await vis('#ss2Home'), await hash());
check('classic chrome hidden (sidebar, tab bar, FAB, ☰)', !(await vis('#mainSidebar')) && !(await vis('#sellerTabBar')) && !(await vis('#fabAddCard')) && !(await vis('#sidebarToggle')));
check(phone ? 'phone: bottom tab bar, no left nav' : 'desktop: left nav, no tab bar',
  phone ? (await vis('#sellerTabBarV2')) && !(await vis('#sellerNav')) : (await vis('#sellerNav')) && !(await vis('#sellerTabBarV2')));
check('marketplace hidden while the switch is off', !(await vis('#ss2TabMarket')) && !(await vis('#ss2NavMarket')) && !(await page.evaluate(() => /market/i.test(document.getElementById(innerWidth < 768 ? 'sellerTabBarV2' : 'sellerNav').innerText))));
if (phone) check('phone: More tab shown', await vis('#ss2TabMore'));
check('Available KPI uses the classic stat values (same IDs, still updated)', await page.evaluate(() =>
  document.getElementById('ss2KpiAvail').contains(document.getElementById('statTotal')) && document.getElementById('statTotal').textContent === '4'
  && document.getElementById('ss2KpiAvail').contains(document.getElementById('statValue')) && /\$185/.test(document.getElementById('ss2KpiAvailSub').textContent)));
check('Home greeting: date, things that need you, show day', /need/.test(await page.textContent('#ss2HomeLede')) && /show day today/.test(await page.textContent('#ss2HomeLede')), await page.textContent('#ss2HomeLede'));
const nextTxt = await page.textContent('#ss2NextShow');
check('next show card: name, table, cards at the show', /Monster Show/.test(nextTxt) && /Table 12/.test(nextTxt) && /Cards at this show\s*2\s*\/\s*4 available/.test(nextTxt), nextTxt.replace(/\s+/g, ' '));
check('show day: primary button opens Show Mode', await vis('#ss2NextShow button:has-text("Open Show Mode")'));
check('KPIs: sales this month from this month\'s sales', (await page.textContent('#ss2KpiSalesVal')).trim() === '$280' && /1 sale/.test(await page.textContent('#ss2KpiSalesSub')));
check('KPIs: Listed online hidden with the switch off', !(await vis('#ss2KpiListed')));
check('experienced seller (cards + a sale): selling flow starts hidden, like the old list', !(await vis('#ss2Flow')));
await page.evaluate(() => { _gsSave({ dismissed: false }); ss2RenderFlow(); });
check('selling flow: 3 steps without the marketplace step', await page.evaluate(() => {
  const b = document.getElementById('ss2Flow');
  return b.style.display !== 'none' && b.querySelectorAll('.ss2-flow-item').length === 3 + (mkEnabled() ? 1 : 0) && !/marketplace/i.test(b.textContent);
}));
check('old Getting started list hidden in v2', !(await vis('#gsChecklist')));
check('Home: no sideways scroll', await noSideScroll());

const routes = [
  ['inventory', async () => (await vis('.table-wrap')) && !(await vis('#ss2Home'))],
  ['shows', async () => (await vis('#ss2Shows')) && (await vis('#ss2ShowCard')) && await vis('#ss2Shows button:has-text("+ Join a show")')],
  ['sales', async () => (await vis('#adminReportPanel')) && (await vis('#ss2SalesHead')) && !(await vis('.table-wrap'))],
  ['qr', async () => (await vis('#ss2Qr')) && await vis('#sellerQrPanel')],
];
for (const [r, ok] of routes) {
  await go(r);
  check(`route ${r}: right panel`, (await hash()).startsWith('#/s/' + r) && await ok(), await hash());
  check(`route ${r}: no sideways scroll`, await noSideScroll());
  if (!phone) check(`route ${r}: nav item marked current`, await page.evaluate(r => document.querySelector(`#sellerNav .ss2-nav-item[data-route="${r}"]`)?.getAttribute('aria-current') === 'page', r));
}
await go('sales');
await page.click('#ss2SalesHead .ss2-seg-btn[data-sub="shows"]'); await wait(400);
check('Sales → Show results shows Show Home', (await hash()) === '#/s/sales/shows' && await vis('#showHomePanel'));
check('Sales: toolbar hidden', !(await vis('#adminInventoryPanel .toolbar')));

// back / forward
await page.goBack(); await wait(300);
check('back goes to the previous section', (await hash()) === '#/s/sales' && await vis('#adminReportPanel'), await hash());
await page.goForward(); await wait(300);
check('forward', (await hash()) === '#/s/sales/shows');

// Old callers of switchSellerTab keep the URL in step
await page.evaluate(() => switchSellerTab('inventory')); await wait(200);
check('switchSellerTab("inventory") → #/s/inventory', (await hash()) === '#/s/inventory' && await vis('.table-wrap'));

// href="#" links don't throw the seller back to Home
await page.evaluate(() => { location.hash = '#'; }); await wait(200);
check('a bare "#" leaves the current section alone', await vis('.table-wrap'));

// Unknown route and Market with the switch off → Home
await page.evaluate(() => { location.hash = '#/s/nope'; }); await wait(250);
check('unknown #/s/ route → Home', (await hash()) === '#/s/home');
await page.evaluate(() => { location.hash = '#/s/market'; }); await wait(250);
check('#/s/market with the switch off → Home', (await hash()) === '#/s/home');

// Search in the top bar filters the inventory
await page.fill('#ss2Search', 'zzzz-no-card'); await wait(300);
check('top bar search opens Inventory and filters', (await hash()) === '#/s/inventory' && await page.evaluate(() => document.getElementById('sellerSearchInput').value === 'zzzz-no-card'));
await page.fill('#ss2Search', ''); await wait(150);

// Refresh comes back to the same section
await go('shows');
await page.reload(); await wait(2500);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
check('refresh returns to the same section', (await hash()) === '#/s/shows' && await vis('#ss2Shows'), await hash());

// Show Mode: opens on top with its own hash, and closing it returns here
await page.evaluate(() => openShowMode('show_a')); await wait(500);
check('Show Mode opens with its own #/sm/ route', /^#\/sm\//.test(await hash()) && await vis('#showModeRoot'));
await page.evaluate(() => { location.hash = '#/sm/show_a/inventory'; }); await wait(300);
check('Show Mode routes still work under v2', await vis('#showModeRoot') && (await hash()) === '#/sm/show_a/inventory');
await page.evaluate(() => closeShowMode({ remember: true })); await wait(300);
check('closing Show Mode returns to the section', (await hash()) === '#/s/shows' && await vis('#ss2Shows'), await hash());

// Phone: touch targets
if (phone) {
  const small = await page.evaluate(() => [...document.querySelectorAll('#sellerTabBarV2 .ss2-tab, #sellerTopBar button, #sellerTopBar .ss2-search')]
    .filter(e => e.offsetParent).map(e => e.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).length);
  check('tab bar and top bar targets ≥ 44px', small === 0, small + ' too small');
  await page.click('#ss2TabMore'); await wait(200);
  const rows = await page.evaluate(() => [...document.querySelectorAll('#ss2MoreSheet .ss2-sheet-row')].filter(r => r.getBoundingClientRect().height < 44).length);
  check('More sheet open, rows ≥ 44px', await vis('#ss2MoreSheet .ss2-sheet') && rows === 0);
  await page.keyboard.press('Escape'); await wait(150);
  check('Escape closes More', !(await vis('#ss2MoreSheet .ss2-sheet')));
}

// ── Phase 2: Inventory views, filters, bulk bar ──
await page.evaluate(() => { window.prompt = () => 'Graded only'; });
await go('inventory');
const rowsShown = () => page.locator('#inventoryBody tr[id^="inv-row-"]').count();
const tickRow = async id => {
  const idx = await page.evaluate(id => inventory.findIndex(c => c._dbId === id), id);
  await page.click(`#inventoryBody .card-check[data-idx="${idx}"]`); await wait(120);
};
check('inventory: classic toolbar and strips hidden', !(await vis('#adminInventoryPanel > .toolbar')) && !(await vis('#mhStrip')));
check('inventory: header, views and filter bar shown', await vis('#ss2InvChrome .ss2-inv-head') && await vis('#ss2Views') && await vis('#ss2FilterBar'));
check('Available view by default: 4 cards, none ticked', (await rowsShown()) === 4 && await page.evaluate(() => !document.querySelector('#inventoryBody .card-check:checked')), String(await rowsShown()));
const viewText = await page.textContent('#ss2Views');
check('view counts: All 5 · Available 4 · At a show 2 · Needs attention 1 · Sold 1',
  /All\s*5/.test(viewText) && /Available\s*4/.test(viewText) && /At a show\s*2/.test(viewText) && /Needs attention\s*1/.test(viewText) && /Sold\s*1/.test(viewText), viewText.replace(/\s+/g, ' '));
check('no Listed online view with the switch off', !/Listed online/.test(viewText));
check('past show: card still in the ended show, but no chip for it', await page.evaluate(() => { const i = inventory.findIndex(c => c._dbId === 'c4'); const t = document.getElementById('inv-row-' + i)?.textContent || ''; return inventory[i]._shows.has('show_old') && t.includes('Bobby Witt') && !t.includes('Last Month'); }));
await page.click('#ss2Views .ss2-view:has-text("At a show")'); await wait(200);
check('At a show view: 2 cards with a show chip', (await rowsShown()) === 2 && (await page.locator('#inventoryBody .ss2-chip-show').count()) === 2);
await page.click('#ss2Views .ss2-view:has-text("Needs attention")'); await wait(200);
check('Needs attention view: the card with no price', (await rowsShown()) === 1 && (await page.textContent('#inventoryBody')).includes('Wander Franco'));
await page.click('#ss2Views .ss2-view:has-text("Available")'); await wait(200);
await page.selectOption('#ss2FGraded', 'graded'); await wait(200);
check('Graded filter: 1 card', (await rowsShown()) === 1);
await page.click('#ss2Views .ss2-view-save'); await wait(200);
check('Save view adds a tab', (await page.textContent('#ss2Views')).includes('Graded only'));
await page.selectOption('#ss2FGraded', ''); await wait(200);
await page.fill('#sellerSearchInput', 'crews'); await wait(200);
check('search inside the filter bar: 1 card', (await rowsShown()) === 1);
await page.fill('#sellerSearchInput', ''); await page.dispatchEvent('#sellerSearchInput', 'input'); await wait(200);
await wait(600);
const thumbs = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#inventoryBody tr[id^="inv-row-"]')];
  const c4 = rows.find(tr => tr.id === 'inv-row-' + inventory.findIndex(c => c._dbId === 'c4'));
  const img = c4 && c4.querySelector('.ss2-thumb img');
  return { rows: rows.length, withThumb: rows.filter(tr => tr.querySelector('.ss2-thumb')).length,
           catalog: !!(img && img.complete && img.naturalWidth > 0 && /card-image\?id=/.test(img.src)),
           blank: rows.filter(tr => tr.querySelector('.ss2-thumb--none')).length };
});
check('every row has a thumbnail; catalog image for the card with a catalog id, blank tiles for the rest',
  thumbs.rows > 0 && thumbs.withThumb === thumbs.rows && thumbs.catalog && thumbs.blank === thumbs.rows - 1, JSON.stringify(thumbs));
const thumbBox = await page.locator('#inventoryBody .ss2-thumb').first().boundingBox();
check('thumbnail is at least 44px', thumbBox && thumbBox.width >= 44 && thumbBox.height >= 44, JSON.stringify(thumbBox));
await page.locator('#inventoryBody .ss2-thumb').first().click(); await wait(200);
check('tapping a thumbnail opens Edit Card', await page.evaluate(() => document.getElementById('cardEditOverlay').classList.contains('open')));
await page.evaluate(() => closeCEM()); await wait(150);
check('table header says Asking', await page.evaluate(() =>
  [...document.querySelectorAll('#adminInventoryPanel .table-wrap thead th')].some(t => t.textContent.trim() === 'Asking')));
check('card with no price shows Add price', await page.evaluate(() => {
  const tr = document.getElementById('inv-row-' + inventory.findIndex(c => c._dbId === 'c5'));
  return !!tr && /Add price/.test(tr.querySelector('.ss2-ask')?.textContent || '');
}));
const askSel = await page.evaluate(() => '#inv-row-' + inventory.findIndex(c => c._dbId === 'c4') + ' .ss2-ask');
await page.click(askSel); await wait(100);
await page.keyboard.press('Escape'); await wait(150);
check('Escape leaves the price unchanged', await page.evaluate(() => Number(inventory.find(c => c._dbId === 'c4').Price) === 25));
await page.click(askSel); await wait(100);
await page.fill('.ss2-ask-input', '30'); await page.keyboard.press('Enter'); await wait(400);
check('typing a price in the Asking column saves it', await page.evaluate(() =>
  Number(inventory.find(c => c._dbId === 'c4').Price) === 30 &&
  Number(window.__srv.inventory.find(r => r.id === 'c4').price) === 30 &&
  /\$30/.test(document.querySelector('#inv-row-' + inventory.findIndex(c => c._dbId === 'c4') + ' .ss2-ask').textContent)));
const askBox = await page.locator(askSel).boundingBox();
check('Asking button is at least 44px tall', askBox && askBox.height >= 44, JSON.stringify(askBox));
await page.click(askSel); await wait(100);
await page.fill('.ss2-ask-input', '25'); await page.keyboard.press('Enter'); await wait(300);
check('Not for sale yet chip on a card at no show', (await page.textContent('#inventoryBody')).includes('Not for sale yet'));

if (phone) {
  check('phone: no checkboxes until Select', !(await vis('#inventoryBody .card-check')));
  await page.click('#ss2SelectBtn'); await wait(150);
}
await tickRow('c4');
check('one ticked: bulk bar replaces the filter bar', await vis('#ss2BulkBar') && !(await vis('#ss2FilterBar')) && (await page.textContent('#ss2BulkCount')).includes('1 selected'));
if (phone) check('phone: bulk bar replaces the tab bar', !(await vis('#sellerTabBarV2')));
check('Mark sold enabled with one card', await page.isEnabled('#ss2BulkSell'));
await tickRow('c2');
check('Mark sold disabled with two cards', !(await page.isEnabled('#ss2BulkSell')) && (await page.getAttribute('#ss2BulkSell', 'title')) === 'Select one card to sell');
const before = await page.evaluate(() => window.__srv.show_inventory.length);
const errs0 = errors.length;
await page.click('#ss2BulkBar button:has-text("Add to show")'); await wait(150);
await page.click('#ss2Pop .ss2-pop-item:has-text("Monster Show")'); await wait(700);
const st = await page.evaluate(() => ({ rows: window.__srv.show_inventory.map(r => r.card_id), active: activeShowId, toast: document.getElementById('toast').textContent }));
check('Add to show: only the new card is published', st.rows.length === before + 1 && st.rows.includes('c4'), JSON.stringify(st.rows));
check('Add to show: toast says one was already there', /Added 1 card to Monster Show · 1 was already there/.test(st.toast), st.toast);
check('Add to show: that show becomes the active show', st.active === 'show_a');
check('Add to show: selection cleared, no errors', !(await vis('#ss2BulkBar')) && errors.length === errs0);
if (phone && !(await page.evaluate(() => document.body.classList.contains('ss2-selecting')))) { await page.click('#ss2SelectBtn'); await wait(150); }
await tickRow('c4');
await page.click('#ss2BulkBar button:has-text("More")'); await wait(150);
await page.click('#ss2Pop .ss2-pop-item:has-text("Take out of Monster Show")'); await wait(500);
check('Take out of show: just that card', await page.evaluate(() => {
  const c = id => inventory.find(x => x._dbId === id);
  return !c('c4')._shows.has('show_a') && c('c1')._shows.has('show_a') && !window.__srv.show_inventory.some(r => r.card_id === 'c4' && r.show_id === 'show_a');
}));
if (phone && !(await page.evaluate(() => document.body.classList.contains('ss2-selecting')))) { await page.click('#ss2SelectBtn'); await wait(150); }
await tickRow('c2');
await page.click('#ss2BulkSell'); await wait(300);
check('Mark sold opens the Sell Drawer for that card', await page.evaluate(() => document.getElementById('sellDrawerOverlay').classList.contains('open')));
await page.evaluate(() => closeSellDrawer()); await wait(200);
await page.click('#ss2SelAll').catch(() => {}); await wait(150);
if (!phone) check('header checkbox selects every card in the view', (await page.textContent('#ss2BulkCount')).includes(String(await rowsShown())));
check('inventory: no sideways scroll with the bulk bar', await noSideScroll());
if (phone) { await page.click('#ss2SelectBtn'); await wait(150); check('phone: Done ends select mode and brings the tab bar back', await vis('#sellerTabBarV2')); }
await go('home');
check('leaving Inventory clears the selection', await page.evaluate(() => !document.querySelector('#inventoryBody .card-check:checked') && !document.body.classList.contains('ss2-has-sel')));
check('Home: Needs you lists the card with no price', /1 card can't go on sale/.test(await page.textContent('#ss2HomeNeeds')) && /No asking price/.test(await page.textContent('#ss2HomeNeeds')));
await page.click('#ss2HomeNeeds .ss2-row:has-text("can\'t go on sale")'); await wait(400);
check('Needs you → Inventory filtered to that reason', (await hash()) === '#/s/inventory' && (await rowsShown()) === 1 && await vis('#ss2Reason'));
check('Getting started checklist moved to Home', await page.evaluate(() => document.getElementById('ss2HomeChecklist').contains(document.getElementById('gsChecklist'))));
// Selling flow: collapse and hide use the same saved flags as the old list.
await go('home');
check('every step done: selling flow hidden', !(await vis('#ss2Flow')));
await page.evaluate(() => { _gsSave({ dismissed: false, report: false }); ss2RenderFlow(); });
await page.click('#ss2Flow .ss2-flow-toggle'); await wait(150);
check('selling flow collapses', await page.evaluate(() => document.getElementById('ss2Flow').classList.contains('collapsed') && JSON.parse(localStorage.getItem('gsChecklist:tester')).collapsed === true));
await page.click('#ss2Flow .ss2-flow-toggle'); await wait(150);
await page.click('#ss2Flow .ss2-flow-hide'); await wait(150);
check('selling flow hides (saved flag)', !(await vis('#ss2Flow')) && await page.evaluate(() => JSON.parse(localStorage.getItem('gsChecklist:tester')).dismissed === true));
await page.evaluate(() => gsShowAgain()); await wait(300);
check('Help → Getting started list brings it back on Home', (await hash()) === '#/s/home' && await vis('#ss2Flow'));
// Net profit this month from Show Home's P/L list.
await page.evaluate(() => { window.__srv.__showList = [
  { show_id: 'show_a', name: 'Monster Show', start_date: new Date().toLocaleDateString('en-CA'), kind: 'cardshow', cards_out: 3, net_pl: 95, missing_cost: 1 },
  { show_id: 'old', name: 'Old Show', start_date: '2020-01-04', kind: 'cardshow', cards_out: 5, net_pl: 400, missing_cost: 0 }];
  _ss2PlAt = 0; ss2Refresh(); });
await wait(400);
check('KPIs: net profit this month from this month\'s shows only', (await page.textContent('#ss2KpiProfitVal')).trim() === '+$95' && /1 without one/.test(await page.textContent('#ss2KpiProfitSub')), await page.textContent('#ss2KpiProfitVal'));
await page.click('#ss2KpiSales'); await wait(350);
check('Sales KPI opens Sales & reports', (await hash()) === '#/s/sales');
// ── Phase 4: Shows page ──
await go('shows');
const card = () => page.textContent('#ss2ShowCard');
let ct = await card();
check('Shows: next show card is the nearest joined show, with table', /Monster Show/.test(ct) && /You're in · Table 12/.test(ct), ct.replace(/\s+/g, ' ').slice(0, 160));
check('Shows: Get ready N of M done + cards at the show', /Get ready\s*\d of [45] done/.test(ct) && /2 of 4 available/.test(ct), ct.replace(/\s+/g, ' ').slice(0, 300));
check('Shows: organizer-added show has no Leave link', !(await vis('#ss2ShowCard button:has-text("Leave show")')));
check('Shows: snapshot tile explains when it is taken', /Starting inventory/.test(ct) && /Taken/.test(ct));
check('Shows: Also coming up lists the other joined show', /Fall Card Expo/.test(await page.textContent('#ss2AlsoShows')));
check('Shows: Open to join lists a joinable show with Join', /Winter Classic/.test(await page.textContent('#ss2OpenShows')) && await vis('#ss2OpenShows button:has-text("Join")'));
check('Shows page: no sideways scroll', await noSideScroll());
await page.click('#ss2AlsoShows button:has-text("Get ready")'); await wait(250);
ct = await card();
check('Get ready switches the card to that show', /Fall Card Expo/.test(ct) && /No table yet/.test(ct) && /0 of 4 available/.test(ct), ct.replace(/\s+/g, ' ').slice(0, 200));
check('self-joined show has Leave show', await vis('#ss2ShowCard button:has-text("Leave show")'));
await page.click('#ss2ShowCard button:has-text("All available")'); await wait(500);
check('All available: same show_inventory rows as Add My Cards (every unsold card)', await page.evaluate(() =>
  JSON.stringify(window.__srv.show_inventory.filter(r => r.show_id === 'show_b').map(r => r.card_id).sort()) === JSON.stringify(['c1', 'c2', 'c4', 'c5'])),
  await page.evaluate(() => JSON.stringify(window.__srv.show_inventory.filter(r => r.show_id === 'show_b'))));
check('card updates to 4 of 4', /4 of 4 available/.test(await card()));
await page.click('#ss2ShowCard button:has-text("Take my cards off this show")'); await wait(500);
check('Take my cards off removes them', await page.evaluate(() => !window.__srv.show_inventory.some(r => r.show_id === 'show_b')) && /0 of 4 available/.test(await card()));
// Join from the page: the show appears without a reload
await page.click('#ss2OpenShows .ss2-show-row:has-text("Winter Classic") button:has-text("Join")'); await wait(900);
check('Join: show appears in Also coming up without a reload', /Winter Classic/.test(await page.textContent('#ss2AlsoShows')) && !/Winter Classic/.test(await page.textContent('#ss2OpenShows') || ''));
// Pick from inventory → one card → back to Shows
await page.click('#ss2AlsoShows .ss2-show-row:has-text("Winter Classic") button:has-text("Get ready")'); await wait(250);
await page.click('#ss2ShowCard a:has-text("Pick from inventory")'); await wait(600);
check('Pick from inventory: Inventory, Available view, pick banner', (await hash()) === '#/s/inventory' && await vis('#ss2PickBar') && /Winter Classic/.test(await page.textContent('#ss2PickBar'))
  && await page.evaluate(() => _ss2Inv.view === 'available'), await hash());
await page.click('#inventoryBody .card-check[data-idx]:visible >> nth=0'); await wait(200);
check('Pick: bulk button aims at the show', /Add 1 to Winter Classic/.test(await page.textContent('#ss2BulkPickBtn')) && !(await vis('#ss2BulkShowBtn')));
const picked = await page.evaluate(() => ss2InvSelected()[0]._dbId);
await page.click('#ss2BulkPickBtn'); await wait(600);
check('Pick: that card is in the show, back on Shows', (await hash()) === '#/s/shows' && await page.evaluate(id =>
  JSON.stringify(window.__srv.show_inventory.filter(r => r.show_id === 'show_c').map(r => r.card_id)) === JSON.stringify([id]), picked)
  && /1 of 4 available/.test(await card()));
check('Pick: banner gone after adding', !(await page.evaluate(() => _ss2AddTo)));
await page.click('#ss2ShowCard button:has-text("Leave show")'); await wait(700);
check('Leave show: gone from the page, row removed', !(await page.evaluate(() => window.__srv.show_sellers.some(r => r.show_id === 'show_c' && r.seller_id === 'u1')))
  && !/Winter Classic/.test((await page.textContent('#ss2AlsoShows')) + (await card())));
// Share + log outside
await page.click('#ss2ShowCard button:has-text("Share show page")'); await wait(250);
check('Share show page: short link', await page.evaluate(() => [...document.querySelectorAll('input, textarea, div')].some(e => /show\.html\?id=show_a/.test(e.value || (e.children.length ? '' : e.textContent)))));
await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === '✕' && b.closest('[style*=fixed]')).forEach(b => b.closest('[style*=fixed]').remove()));
// Past shows
await page.evaluate(() => { window.__srv.__showList = [
  { show_id: 'show_a', name: 'Monster Show', start_date: new Date().toLocaleDateString('en-CA'), kind: 'cardshow', cards_out: 3, net_pl: 95 },
  { show_id: 'old', name: 'Old Show', start_date: '2020-01-04', end_date: '2020-01-05', kind: 'cardshow', cards_out: 5, net_pl: 400 },
  { show_id: null, dealer_show_id: 'ds1', name: 'Mall Show', start_date: '2020-02-01', kind: 'private', cards_out: 2, net_pl: -20 }];
  _ss2PastAt = 0; _ss2LoadPast(); });
await wait(400);
if (phone) {
  check('phone: Past hidden until the Past segment', !(await vis('#ss2PastShows')) && await vis('.ss2-shows-seg'));
  await page.click('.ss2-shows-seg button:has-text("Past")'); await wait(200);
  check('phone: Past segment hides Upcoming', !(await vis('#ss2ShowCard')));
}
const past = await page.textContent('#ss2PastShows');
check('Past shows: only finished shows, with P/L and all-time total', /Old Show/.test(past) && /Mall Show/.test(past) && !/Monster Show/.test(past) && /\+\$380/.test(past) && /7 cards out/.test(past), past.replace(/\s+/g, ' '));
await page.click('#ss2PastShows a:has-text("Old Show")'); await wait(600);
check('past row opens Show Home under Sales', (await hash()) === '#/s/sales/show/old' && await vis('#showHomePanel') && await page.evaluate(() => _shKey && _shKey.showId === 'old'), await hash());
await page.click('#showHomePanel .sh-back'); await wait(600);
check('Show Home back → Sales / Show results list', (await hash()) === '#/s/sales/shows');
await go('shows');
if (phone) await page.click('.ss2-shows-seg button:has-text("Upcoming")');
await page.click('#ss2Shows button:has-text("Log a show outside CardShow")'); await wait(900);
check('Log a show outside CardShow → the Add-a-show form', (await hash()) === '#/s/sales/shows' && await page.evaluate(() => document.getElementById('shAddShow') && document.getElementById('shAddShow').open));
check('v2: the My Shows sidebar panel is never shown', !(await vis('#sellerShowsPanel')));
await go('sales');
check('Sales: Inventory baseline card with Set baseline', await vis('#ss2BaselineCard') && await vis('#ss2BaselineCard button:has-text("Set baseline")'));
await go('inventory');
check('saved view survives on the device', (await page.textContent('#ss2Views')).includes('Graded only'));
await page.click('#ss2Views .ss2-view:has-text("Graded only")'); await wait(200);
check('saved view reapplies its filters', (await rowsShown()) === 1 && (await page.inputValue('#ss2FGraded')) === 'graded');
await page.click('#ss2Views .ss2-view-x'); await wait(150);
check('saved view can be deleted', !(await page.textContent('#ss2Views')).includes('Graded only'));
// Marketplace switch on: Market tab replaces More (phone), nav item + badge (desktop)
await page.evaluate(() => localStorage.setItem('marketplaceTest', '1'));
await page.reload(); await wait(2500);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
if (phone) {
  check('switch on: Market tab, no More tab', (await vis('#ss2TabMarket')) && !(await vis('#ss2TabMore')));
  await go('home');
  check('switch on: avatar button on Home', await vis('#ss2AvatarBtn'));
  await page.click('#ss2AvatarBtn'); await wait(200);
  check('avatar menu: Sales & reports and Table QR reachable', await vis('#ss2MoreSheet a[href="#/s/sales"]') && await vis('#ss2MoreSheet a[href="#/s/qr"]'));
  await page.click('#ss2MoreSheet a[href="#/s/sales"]'); await wait(350);
  check('Sales in 2 taps from Home', (await hash()) === '#/s/sales');
  await page.click('#ss2TabMarket'); await wait(350);
  check('Market tab → #/s/market/buyers', (await hash()) === '#/s/market/buyers' && await vis('#ss2Market'));
} else {
  check('switch on: Marketplace in the nav', await vis('#ss2NavMarket'));
  await go('market');
  check('Marketplace route', (await hash()).startsWith('#/s/market') && await vis('#ss2Market'));
}
const badge = await page.evaluate(() => {
  const c = ss2MarketCounts();
  return c.total === 0 && document.getElementById(innerWidth < 768 ? 'ss2TabMarketBadge' : 'ss2MarketBadge').style.display === 'none';
});
check('no badge when nothing needs the dealer', badge);
await page.evaluate(() => localStorage.setItem('marketplaceTest', '0'));

// Marketplace on: Listed online KPI + flow's 4th step
await page.evaluate(() => localStorage.setItem('marketplaceTest', '1'));
await page.reload(); await wait(2500);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
await go('home');
check('switch on: Listed online KPI', await vis('#ss2KpiListed') && /of available/.test(await page.textContent('#ss2KpiListedSub')));
check('switch on: selling flow has the marketplace step', await page.evaluate(() => /marketplace/i.test(document.getElementById('ss2Flow').textContent)));
await page.evaluate(() => localStorage.setItem('marketplaceTest', '0'));

// Brand-new seller: no cards → "Add your first cards", selling flow first
await page.evaluate(() => signOut()); await wait(600);
await page.evaluate(() => { const S = window.__srv; S.__saved = S.inventory; S.inventory = []; localStorage.setItem('__srv', JSON.stringify(S)); localStorage.removeItem('gsChecklist:tester'); });
await page.goto(BASE + '/app.html'); await wait(500);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
await go('home');
check('new seller: next-show card says Add your first cards', /Add your first cards/.test(await page.textContent('#ss2NextShow')));
check('new seller: selling flow is first, then Add your first cards', await page.evaluate(() => {
  const f = document.getElementById('ss2Flow').getBoundingClientRect(), n = document.getElementById('ss2NextShow').getBoundingClientRect();
  return document.getElementById('ss2Flow').style.display !== 'none' && f.top < n.top;
}));
check('new seller: no Needs you card', !(await vis('#ss2HomeNeeds')));
check('new seller Home: no sideways scroll', await noSideScroll());
await page.evaluate(() => signOut()); await wait(600);
await page.evaluate(() => { const S = window.__srv; S.inventory = S.__saved; localStorage.setItem('__srv', JSON.stringify(S)); });
await page.goto(BASE + '/app.html'); await wait(500);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();

// Sign out puts everything back for the next user
await page.evaluate(() => signOut()); await wait(600);
check('sign out: v2 removed, moved panels back in the sidebar', await page.evaluate(() =>
  !document.body.classList.contains('seller-v2') && !location.hash.startsWith('#/s/')
  && document.getElementById('mainSidebar').contains(document.getElementById('sellerShowsPanel'))
  && document.getElementById('mainSidebar').contains(document.getElementById('sellerQrPanel'))
  && document.getElementById('mainSidebar').contains(document.getElementById('sellerStatsRow'))
  && document.getElementById('sellerStatsRow').contains(document.getElementById('statTotal'))
  && document.getElementById('sellerStatsRow').contains(document.getElementById('statValue'))
  && !!document.querySelector('#adminInventoryPanel > .toolbar #sellerSearchInput')
  && !document.getElementById('ss2SelAll')));

// Buyer view never mounts the shell
await page.evaluate(() => enterAsBuyer()); await wait(500);
check('buyer view: no v2 shell', !(await page.evaluate(() => document.body.classList.contains('seller-v2'))) && !(await vis('#sellerTabBarV2')));

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
