// Seller Dashboard v2, Phase 8: Feature guide "Show me" targets, onboarding tour copy and tips point at the
// v2 layout while it's on, and are back to the classic ones with the flag off / after sign-out.
//   node seller-v2-help.e2e.mjs "iPhone 13"      (also "Pixel 7", "Desktop Chrome")
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
const today = new Date().toLocaleDateString('en-CA');
await ctx.addInitScript(([today]) => { if (localStorage.getItem('marketplaceTest') === null) localStorage.setItem('marketplaceTest', '0'); localStorage.setItem('smExited:tester', 'show_a|' + today); window.confirm = () => true; }, [today]);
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
async function login() {
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth());
  await wait(2500);
}
// "Show me" for a Feature guide entry, by name.
const showMe = name => page.evaluate(name => {
  openFeatureGuide();
  const item = [...document.querySelectorAll('#featureGuideBody .fg-item')].find(i => i.querySelector('strong').textContent === name);
  item.querySelector('.fg-try').click();
}, name);
const guideText = () => page.evaluate(() => { openFeatureGuide(); const t = document.getElementById('featureGuideBody').innerText; closeFeatureGuide(); return t; });
const tour = () => page.evaluate(() => document.getElementById('obStep3').innerText + ' | ' + document.getElementById('obStep5').innerText);
const pulsed = id => page.evaluate(id => { const el = document.getElementById(id); return !!el && el.classList.contains('help-pulse'); }, id);
const clearTips = () => page.evaluate(() => { localStorage.removeItem('cardshowTipsSeen'); localStorage.removeItem('cardshowTipsOff'); _tipQueue = []; if (_tipCurrent) tipDismiss(); });

// ── Flag off: classic copy and targets ──
await page.goto(BASE + '/app.html?seller_nav=0'); await wait(400);
if (await page.isVisible('#authEmail')) await login();
const classicGuide = await guideText(), classicTour = await tour();
check('classic: guide says Report tab and My Shows', /Report tab/.test(classicGuide) && /Under My Shows/.test(classicGuide) && /\nReport\n/.test(classicGuide));
check('classic: tour says ⚡ Add My Cards and ☰', /Add My Cards/.test(classicTour) && /☰/.test(classicTour));
await showMe('Check comps'); await wait(300);
check('classic: Check comps outlines the toolbar button', await pulsed('compCheckBtn'));
await page.evaluate(() => signOut()); await wait(600);

// ── Flag on ──
await page.goto(BASE + '/app.html?seller_nav=1'); await wait(400);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
const g = await guideText(), t = await tour();
check('v2: guide names Sales & reports and the Shows page, no Report tab / My Shows', /Sales & reports/.test(g) && /Shows page/.test(g) && !/Report tab/.test(g) && !/My Shows/.test(g), g.slice(0, 300));
check('v2: tour says Shows → Choose the cards, no ☰ / Add My Cards', /Choose the cards you're bringing/.test(t) && /Shows/.test(t) && !/☰/.test(t) && !/Add My Cards/.test(t) && !/Report tab/.test(t), t);

await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(400);
await showMe('Check comps'); await wait(500);
check('Check comps → Inventory with checkboxes on', (await hash()) === '#/s/inventory' && await page.evaluate(() => document.body.classList.contains('ss2-selecting')));
await page.evaluate(() => { const b = document.querySelector('#inventoryBody .card-check'); b.click(); }); await wait(400);
check('ticking a card outlines Check comps in the bulk bar', await vis('#ss2BulkComps') && await pulsed('ss2BulkComps'));
await page.evaluate(() => ss2InvClearSelection()); await wait(200);
await showMe('Stock codes'); await wait(300);
await page.evaluate(() => document.querySelector('#inventoryBody .card-check').click()); await wait(400);
check('Stock codes → More ▾ outlined once a card is ticked', await pulsed('ss2BulkMore'));
await page.evaluate(() => ss2InvClearSelection()); await wait(200);
await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(300);
await showMe('Export inventory'); await wait(500);
check('Export inventory → Inventory, Import / Export outlined', (await hash()) === '#/s/inventory' && await pulsed('ss2IoBtn'));
await showMe('Go live at a show'); await wait(600);
check('Go live at a show → Shows page', (await hash()) === '#/s/shows');
await showMe('Show results'); await wait(600);
check('Show results → Sales / Show results', (await hash()) === '#/s/sales/shows');
await showMe('Sales & reports'); await wait(600);
check('Sales & reports → Sales', (await hash()) === '#/s/sales');

// Report tip on the first visit to Sales
await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(300);
await clearTips();
await page.evaluate(() => { location.hash = '#/s/sales'; }); await wait(900);
const tip = await page.evaluate(() => { const c = document.getElementById('tipCard'); return c && c.style.display !== 'none' ? c.innerText : ''; });
check('first #/s/sales shows the report tip in v2 words', /Sales & reports/.test(tip) && /period or a show/.test(tip), tip);

// Sign out puts the classic copy back
await page.evaluate(() => signOut()); await wait(600);
check('sign out: guide and tour copy back to classic', (await guideText()) === classicGuide && (await tour()) === classicTour);
check('sign out: tips back to classic', await page.evaluate(() => TIPS.report.title === 'Your Report' && /Report tab/.test(TIPS.firstSale.body)));

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
