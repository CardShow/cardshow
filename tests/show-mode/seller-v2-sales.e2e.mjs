// Seller Dashboard v2, Phase 6: Sales & reports (js/seller-shell.js). Totals and the CSV must match the
// classic Report tab for the same filter; P/L comes from dealer_show_list() / dealer_show_report().
//   node seller-v2-sales.e2e.mjs "iPhone 13"      (also "Pixel 7", "Desktop Chrome")
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block', acceptDownloads: true });
const today = new Date().toLocaleDateString('en-CA');
await ctx.addInitScript(([today]) => { if (localStorage.getItem('marketplaceTest') === null) localStorage.setItem('marketplaceTest', '0');
  localStorage.setItem('smExited:tester', 'show_a|' + today);
  localStorage.setItem('cardshowTipsOff', '1');
  window.confirm = () => true;
}, [today]);
await ctx.route('**/.netlify/functions/**', r => r.fulfill({ contentType: 'application/json', body: '{"success":false}' }));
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
const txt = async sel => (await page.innerText(sel) || '').replace(/\s+/g, ' ').trim();
const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function login() {
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth());
  await wait(2500);
}
// Totals in their written case (labels are upper-cased by CSS).
const tots = () => page.evaluate(() => [...document.querySelectorAll('#ss2SalesTotals .ss2-kpi')].map(k => [...k.children].map(c => c.textContent.trim()).join(' ')).join(' '));
async function csv(fn) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(fn)]);
  return fs.readFileSync(await dl.path(), 'utf8');
}
const setShow = id => page.evaluate(id => { const s = document.getElementById('rptShowFilter'); s.value = id; s.dispatchEvent(new Event('change')); }, id);

await page.goto(BASE + '/app.html'); await wait(400);
await page.evaluate(today => {
  const S = window.__srv;
  S.inventory.push(
    { id: 'c8', seller_id: 'u1', card_title: '2023 Topps Gunnar Henderson', player: 'Gunnar Henderson', year: 2023, card_set: 'Topps', price: 60, status: 'Sold', sold_price: 50, payment_method: 'Cash', sold_time: '2:10 PM', sold_date: today },
    { id: 'c9', seller_id: 'u1', card_title: '2019 Prizm Ja Morant', player: 'Ja Morant', year: 2019, card_set: 'Prizm', price: 80, status: 'Sold', sold_price: 70, payment_method: 'Zelle', sold_time: '1:00 PM', sold_date: '2020-05-01' });
  S.show_inventory.push({ show_id: 'show_a', card_id: 'c8' });
  S.__showList = [
    { show_id: 'show_a', name: 'Monster Show', start_date: today, kind: 'cardshow', cards_out: 3, net_pl: 95, missing_cost: 1 },
    { show_id: 'old', name: 'Old Show', start_date: '2020-01-04', end_date: '2020-01-05', kind: 'cardshow', cards_out: 5, net_pl: 400, missing_cost: 0 }];
  S.__reports = {
    show_a: { cards_out: 3, net_pl: 95, trade_cost: 100, cash_cost: 200, trade_value_gained: 30, cards_missing_cost: 1, needs_review: 0, rows: [], mix: {} },
    old: { cards_out: 5, net_pl: 400, trade_cost: 500, cash_cost: 300, trade_value_gained: 100, cards_missing_cost: 0, needs_review: 0, rows: [], mix: {} } };
  localStorage.setItem('__srv', JSON.stringify(S));
}, today);

// ── Flag off: the classic Report ──
await page.goto(BASE + '/app.html?seller_nav=0'); await wait(400);
if (await page.isVisible('#authEmail')) await login();
await page.evaluate(() => switchSellerTab('report')); await wait(300);
const classicAll = await txt('#rptRevenue');
const csvAllOld = await csv(() => exportReportCSV());
await setShow('show_a'); await wait(200);
const classicShow = await txt('#rptRevenue');
const csvShowOld = await csv(() => exportReportCSV());
check('classic: all-time and show revenue read', classicAll === '$400' && classicShow === '$50', classicAll + ' / ' + classicShow);
await page.evaluate(() => signOut()); await wait(600);

// ── Flag on ──
await page.goto(BASE + '/app.html?seller_nav=1'); await wait(400);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
await page.evaluate(() => { location.hash = '#/s/sales'; }); await wait(1200);
check('All time is the default', await page.evaluate(() => document.querySelector('#ss2Period [data-period="all"]').classList.contains('active')));
check('show filter moved into the header, old selector row hidden', await page.evaluate(() => document.getElementById('ss2ShowFilterSlot').contains(document.getElementById('rptShowFilter')))
  && !(await vis('#reportShowSelector')));
let tot = await tots();
check('Gross sales = classic Report revenue (all time)', tot.includes('Gross sales ' + classicAll), tot);
check('Net profit = sum of show P/L (+$495)', /Net profit \+\$495 2 shows/.test(tot), tot);
check('Margin on cost = 495 ÷ 1,100 = 45.0%', /Margin on cost 45\.0%/.test(tot), tot);
check('Cards sold = cash-sold cards (3)', /Cards sold 3/.test(tot), tot);
check('Trade value gained = +$130', /Trade value gained \+\$130/.test(tot), tot);
check('data-quality line: 1 card missing cost', await vis('#ss2SalesQuality') && /1 card missing cost: profit is understated\. Fix now/.test(await txt('#ss2SalesQuality')));
const pbs = await txt('#ss2ProfitByShow');
check('Profit by show: both shows with P/L', /Monster Show.*\+\$95/.test(pbs) && /Old Show.*\+\$400/.test(pbs), pbs);
const ch = await txt('#ss2Channels');
check('Where sales came from: at a show $50 + not at a show $350', /At a show \$50 13%/.test(ch) && /Not at a show \$350 88%/.test(ch), ch);
check('CSV byte-identical to the classic one (all time)', (await csv(() => exportReportCSV())) === csvAllOld);
check('transactions visible, highlights collapsed below them', await vis('#rptTxTable') && !(await vis('#rptBestVal'))
  && await page.evaluate(() => { const t = document.getElementById('rptTxTable'), h = document.getElementById('ss2Highlights');
    return !!(t.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) && h.contains(document.getElementById('rptBestVal')) && h.contains(document.getElementById('rptTopCards')); }));
await page.click('#ss2Highlights summary'); await wait(150);
check('Highlights opens: best sale, top 5', await vis('#rptBestVal') && await vis('#rptTopCards'));
check('Inventory baseline card on the page', await vis('#ss2BaselineCard'));

// Same show filter as the classic run
await setShow('show_a'); await wait(600);
tot = await tots();
check('show filter: Gross = classic show revenue, P/L just that show', tot.includes('Gross sales ' + classicShow) && /Net profit \+\$95 1 show/.test(tot) && /Margin on cost 31\.7%/.test(tot), tot);
check('CSV byte-identical to the classic one (show)', (await csv(() => exportReportCSV())) === csvShowOld);
check('one show: Fix now opens its report', /ss2Go\('sales\/show\/show_a'\)/.test(await page.getAttribute('#ss2SalesQuality .ss2-link', 'onclick')));
await setShow(''); await wait(300);

// This year: the 2020 sale and the 2020 show drop out (classic report too, through the same filter)
await page.click('#ss2Period [data-period="year"]'); await wait(600);
tot = await tots();
check('This year: Gross excludes the 2020 sale ($330)', tot.includes('Gross sales $330') && (await txt('#rptRevenue')) === '$330', tot);
check('This year: P/L only this year\'s show', /Net profit \+\$95 1 show/.test(tot) && /Trade value gained \+\$30/.test(tot), tot);
check('This year: the transaction log has no 2020 row', !(await txt('#rptTxBody')).includes('Morant'));
const yearCsv = await csv(() => exportReportCSV());
check('This year: CSV has this year\'s sales only', !yearCsv.includes('Morant') && yearCsv.includes('Henderson'));

// Last show = the most recent show that has started
await page.click('#ss2Period [data-period="last"]'); await wait(600);
tot = await tots();
check('Last show: picks Monster Show in the filter', await page.evaluate(() => document.getElementById('rptShowFilter').value === 'show_a') && tot.includes('Gross sales ' + classicShow), tot);
await setShow(''); await wait(300);
check('changing the show filter leaves Last show', await page.evaluate(() => _ss2Period === 'all'));

// Profit by show row → Show Home report
await page.click('#ss2ProfitByShow a:has-text("Old Show")'); await wait(700);
check('Profit by show row opens that show\'s report', (await hash()) === '#/s/sales/show/old' && await vis('#showHomePanel') && !(await vis('#ss2SalesMain')));
await page.click('#showHomePanel .sh-back'); await wait(600);
check('Back → Show results list', (await hash()) === '#/s/sales/shows');
await page.evaluate(() => { location.hash = '#/s/sales'; }); await wait(500);
check('Sales page: no sideways scroll', await noSideScroll());
check('controls ≥44px', await page.evaluate(() => [...document.querySelectorAll('#ss2SalesMain .ss2-sales-ctl button, #rptShowFilter')]
  .filter(b => b.offsetParent).every(b => b.getBoundingClientRect().height >= 43.5)));

// Sign out puts the classic report back together
await page.evaluate(() => signOut()); await wait(600);
check('sign out: report back as before', await page.evaluate(() => document.getElementById('reportShowSelector').contains(document.getElementById('rptShowFilter'))
  && !document.getElementById('ss2Highlights')
  && document.querySelector('#adminReportPanel > .report-grid-2col') !== null
  && document.querySelector('#adminReportPanel > #rptTopCardsSection') !== null
  && document.getElementById('ss2SalesHead').contains(document.getElementById('ss2BaselineCard'))));

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
