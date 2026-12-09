// Seller Dashboard v2, Phase 7: phone pass. Every screen (marketplace switch off and on): no sideways
// scroll, nothing hidden behind the tab bar, tap targets ≥44px; the + sheet opens from every tab and from
// Show Mode unchanged; Sell / Add sheet restyle and Snap & Sell only on a show day.
//   node seller-v2-phone.e2e.mjs "iPhone 13"      (also "Pixel 7")
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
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
const vis = sel => page.isVisible(sel);
async function login() {
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth());
  await wait(2500);
}
const go = async path => { await page.evaluate(p => { location.hash = '#/s/' + p; }, path); await wait(700); };

// Small targets inside the given root (buttons, links, selects, inputs), ignoring text links inside a sentence.
const smallTargets = root => page.evaluate(sel => {
  const box = typeof sel === 'string' ? document.querySelector(sel) : document;
  const out = [];
  for (const el of box.querySelectorAll('button, a[href], select, input:not([type=checkbox]):not([type=radio]):not([type=hidden]), [role=tab]')) {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (getComputedStyle(el).display === 'inline' && el.parentElement && /\S/.test(el.parentElement.textContent.replace(el.textContent, ''))) continue;
    if (el.closest('table')) continue;
    if (el.closest('details:not([open])') && !el.closest('summary')) continue;   // folded away     // table rows are the target, not their cells' buttons
    if (r.height < 43.5) out.push((el.id ? '#' + el.id : el.className.toString().split(' ')[0] || el.tagName) + ' "' + (el.textContent || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 24) + '" ' + Math.round(r.height));
  }
  return out;
}, root);

// Scrolled to the bottom: the last thing on the page sits above the tab bar.
const clearOfTabBar = () => page.evaluate(() => {
  window.scrollTo(0, document.documentElement.scrollHeight);
  const bar = document.getElementById('sellerTabBarV2');
  const top = bar && bar.offsetParent ? bar.getBoundingClientRect().top : innerHeight;
  const panels = [...document.querySelectorAll('.ss2-panel, #adminInventoryPanel')].filter(p => p.offsetParent);
  let bottom = 0;
  panels.forEach(p => p.querySelectorAll('*').forEach(el => {
    if (!el.offsetParent || getComputedStyle(el).position === 'fixed') return;
    if (el.closest('details:not([open])') && !el.closest('summary')) return;
    const r = el.getBoundingClientRect(); if (r.height) bottom = Math.max(bottom, r.bottom);
  }));
  return { ok: bottom <= top + 1, bottom: Math.round(bottom), top: Math.round(top) };
});
const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function audit(name, root = 'body') {
  await wait(250);
  check(`${name}: no sideways scroll`, await noSideScroll());
  const c = await clearOfTabBar();
  check(`${name}: nothing hidden behind the tab bar`, c.ok, JSON.stringify(c));
  const small = await smallTargets(root);
  check(`${name}: targets ≥44px`, !small.length, small.join(' | '));
  await page.evaluate(() => window.scrollTo(0, 0));
}

await page.goto(BASE + '/app.html?seller_nav=1'); await wait(400);
await page.evaluate(() => {
  const S = window.__srv;
  S.inventory.push({ id: 'c5', seller_id: 'u1', card_title: '2021 Donruss Wander Franco', player: 'Wander Franco', year: 2021, card_set: 'Donruss', price: 0, status: 'Available' });
  localStorage.setItem('__srv', JSON.stringify(S));
});
await page.reload(); await wait(400);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();

// ── Switch off ──
for (const r of ['home', 'inventory', 'shows', 'sales', 'sales/shows', 'qr']) { await go(r); await audit(r, '#view-seller'); }
await page.click('#ss2TabMore'); await wait(300);
await audit('More sheet', '#ss2MoreSheet');
check('More: profile, Sales, Table QR, Settings, help, Sign out', /Profile/.test(await page.textContent('#ss2MoreSheet')) && /Sales & reports/.test(await page.textContent('#ss2MoreSheet'))
  && /Table QR/.test(await page.textContent('#ss2MoreSheet')) && /Settings/.test(await page.textContent('#ss2MoreSheet')) && /Replay the tour/.test(await page.textContent('#ss2MoreSheet'))
  && /Sign out/.test(await page.textContent('#ss2MoreSheet')));
check('More: switch off, nothing about the marketplace', !/market|order|offer|hold/i.test(await page.textContent('#ss2MoreSheet')));
await page.evaluate(() => ss2CloseMore());

// ── The + sheet from every tab ──
for (const r of ['home', 'inventory', 'shows']) {
  await go(r);
  await page.click('#sellerTabBarV2 .ss2-tab-plus'); await wait(300);
  check(`+ opens the Sell / Add sheet from ${r}`, await page.evaluate(() => document.getElementById('qaOverlay').classList.contains('open')));
  await page.evaluate(() => closeQuickActions());
}
await page.click('#sellerTabBarV2 .ss2-tab-plus'); await wait(300);
await audit('Sell / Add: root', '#qaOverlay');
check('Sell / Add: first option is the gold one', await page.evaluate(() => {
  const b = document.querySelector('#qaScreenRoot .qa-choice'); return getComputedStyle(b).backgroundColor !== getComputedStyle(document.querySelector('#qaScreenRoot .qa-choice:nth-child(2)')).backgroundColor;
}));
await page.evaluate(() => qaShow('sell')); await wait(150);
check('Sell: Snap & Sell shown on a show day', await vis('#qaScreenSell .qa-choice[onclick*="snap"]'));
check('Sell: Back + Cancel', await vis('#qaBackBtn') && await vis('#qaOverlay .qa-cancel'));
await audit('Sell / Add: sell', '#qaOverlay');
await page.evaluate(() => qaShow('add')); await wait(150);
check('Add: template link', await vis('#qaScreenAdd .qa-link'));
await audit('Sell / Add: add', '#qaOverlay');
await page.evaluate(() => qaShow('pick')); await wait(150);
await audit('Sell / Add: pick', '#qaOverlay');
await page.evaluate(() => closeQuickActions());
// No show today → no Snap & Sell
await page.evaluate(() => { const s = shows.show_a; s._was = [s.startDate, s.endDate, s.date]; s.startDate = s.endDate = '2020-01-04'; s.date = 'Jan 4, 2020'; });
await page.evaluate(() => openQuickActions('sell')); await wait(200);
check('Sell: no Snap & Sell without a show today', !(await vis('#qaScreenSell .qa-choice[onclick*="snap"]')));
await page.evaluate(() => { closeQuickActions(); const s = shows.show_a; [s.startDate, s.endDate, s.date] = s._was; });

// ── Show Mode's own entry points still open the classic sheet unchanged ──
await page.evaluate(() => openShowMode('show_a')); await wait(800);
check('Show Mode opens', await vis('#showModeRoot'));
await page.evaluate(() => openQuickActions('add')); await wait(300);
check('Sell / Add sheet opens above Show Mode on the Add screen', await page.evaluate(() => {
  const ov = document.getElementById('qaOverlay');
  return ov.classList.contains('open') && document.getElementById('qaScreenAdd').style.display !== 'none' && Number(getComputedStyle(ov).zIndex) > Number(getComputedStyle(document.getElementById('showModeRoot')).zIndex);
}));
await page.evaluate(() => { closeQuickActions(); closeShowMode(); }); await wait(500);

// ── Switch on ──
await page.evaluate(() => localStorage.setItem('marketplaceTest', '1'));
await page.reload(); await wait(500);
if (!(await page.evaluate(() => document.body.classList.contains('seller-v2')))) await login();
for (const r of ['home', 'market/buyers', 'market', 'sales']) { await go(r); await audit('switch on: ' + r, '#view-seller'); }
await go('home');
await page.click('#ss2AvatarBtn'); await wait(300);
await audit('switch on: avatar menu', '#ss2MoreSheet');
check('avatar menu: no Marketplace row (it\'s a tab)', !/marketplace/i.test(await page.textContent('#ss2MoreSheet')));
await page.evaluate(() => ss2CloseMore());
await go('market/buyers');
check('Market has no back chevron (top-level tab)', !(await page.evaluate(() => [...document.querySelectorAll('#ss2Market .ss2-back')].some(b => b.offsetParent))));
await go('sales');
check('Sales has a back chevron', await vis('#ss2SalesHead .ss2-back'));

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
