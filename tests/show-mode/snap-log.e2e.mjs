// Snap & Log (Snap & Log Addendum v1, A1–A3 + A7): one capture for a sale, a buy or a trade.
//   node snap-log.e2e.mjs "iPhone 13"     (also "Pixel 7")
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
await ctx.addInitScript(() => {
  Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get() { return localStorage.getItem('__offline') !== '1'; } });
  window.confirm = () => true;
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${extra}`); };
const wait = ms => page.waitForTimeout(ms);
const srv = () => page.evaluate(() => JSON.parse(localStorage.getItem('__srv')));
const setOffline = on => page.evaluate(on => { localStorage.setItem('__offline', on ? '1' : '0'); if (!on) window.dispatchEvent(new Event('online')); }, on);
const view = () => page.textContent('#smView');
const fnCalls = [];

await ctx.route('**/.netlify/functions/**', r => { fnCalls.push(r.request().url()); r.fulfill({ contentType: 'application/json', body: '{"success":false}' }); });
await ctx.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock }));
await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
await ctx.route('**/__signed/**', r => r.fulfill({ contentType: 'image/jpeg', body: Buffer.alloc(0) }));

await page.goto(BASE + '/app.html');
await wait(400);
const photo = await page.screenshot({ type: 'jpeg', quality: 50 });
await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
await page.evaluate(() => submitAuth());
await wait(2500);
await page.reload(); await wait(2200);
check('Show Mode opened for today\'s show', await page.isVisible('#showModeRoot'));
check('A7: home button says Snap & Log, "Sale, buy or trade, details later"', (await view()).includes('Snap & Log') && (await view()).includes('Sale, buy or trade, details later'));

// ── A2 inference table ──
const inf = await page.evaluate(() => ({
  outMoney: ssInferType({ cardsOut: 1 }), outOnly: ssInferType({ cardsOut: 2 }), inOnly: ssInferType({ cardsIn: 1 }),
  both: ssInferType({ cardsOut: 2, cardsIn: 4 }), none: ssInferType({}),
  pMoney: ssDraftProblem({ type: null, amount: '50', paid: '', note: '', photos: { cards_out: [], cards_in: [] } }),
  pNote: ssDraftProblem({ type: null, amount: '', paid: '', note: 'traded the luka', photos: { cards_out: [], cards_in: [] } }),
  pNoteChip: ssDraftProblem({ type: 'trade', amount: '', paid: '', note: 'traded the luka', photos: { cards_out: [], cards_in: [] } }),
  pSale: ssDraftProblem({ type: null, amount: '', paid: '', note: '', photos: { cards_out: [{}], cards_in: [] } }),
  pBuy: ssDraftProblem({ type: null, amount: '', paid: '', note: '', photos: { cards_out: [], cards_in: [{}] } }),
  pTrade: ssDraftProblem({ type: null, amount: '', paid: '', note: '', photos: { cards_out: [{}], cards_in: [{}] } }),
}));
check('cards out (with or without money in) → Sale', inf.outMoney === 'sale' && inf.outOnly === 'sale');
check('cards in only → Buy', inf.inOnly === 'buy');
check('cards out and in → Trade', inf.both === 'trade');
check('nothing / money only → no type, Save says "Add a card photo or a note"', inf.none === null && inf.pMoney === 'Add a card photo or a note');
check('note only → type chip required, then saveable', inf.pNote === 'Pick Sale, Buy or Trade' && inf.pNoteChip === null);
check('a sale needs "You got"; a buy or trade needs no cash', /what you got/.test(inf.pSale) && inf.pBuy === null && inf.pTrade === null);

// ── A sale offline: 1 photo + typed $ ──
await setOffline(true);
let t0 = Date.now();
await page.click('.sm-sec-btn--snap');
await page.waitForSelector('[data-ssslot="cards_out"] input');
check('first-use tip: shoot cards flat', (await view()).includes('Shoot cards flat on the table'));
await page.click('#smView .sm-notice button');
await page.setInputFiles('[data-ssslot="cards_out"] input', { name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo });
await page.waitForSelector('[data-ssslot="cards_out"] img');
check('one card-out photo → Sale picked', (await page.getAttribute('[data-sstype="sale"]', 'aria-pressed')) === 'true');
check('Save blocked until "You got" is filled', await page.isDisabled('#ssSaveBtn'));
await page.fill('#ssAmount', '80');
await page.click('#ssSaveBtn');
await page.waitForSelector('#ssToast');
let ms = Date.now() - t0;
check('sale (1 photo + $) saves offline under 5s', ms < 5000, `${ms}ms`);
check('toast: Sale saved · $80 · details later', (await page.textContent('#ssToast')).includes('Sale saved · $80 · details later'));

// ── A trade offline: 2 card photos + note ──
t0 = Date.now();
await page.click('.sm-sec-btn--snap');
await page.waitForSelector('[data-ssslot="cards_out"] input');
await page.setInputFiles('[data-ssslot="cards_out"] input', { name: 'o.jpg', mimeType: 'image/jpeg', buffer: photo });
await page.waitForSelector('[data-ssslot="cards_out"] img');
await page.setInputFiles('[data-ssslot="cards_in"] input', { name: 'i.jpg', mimeType: 'image/jpeg', buffer: photo });
await page.waitForSelector('[data-ssslot="cards_in"] img');
check('cards out + in → Trade picked', (await page.getAttribute('[data-sstype="trade"]', 'aria-pressed')) === 'true');
await page.setInputFiles('[data-ssslot="cards_in"] input', { name: 'i2.jpg', mimeType: 'image/jpeg', buffer: photo });
await page.waitForFunction(() => document.querySelectorAll('[data-ssslot="cards_in"] img').length === 2);
await page.click('[data-ssslot="cash_in"] .ss-shot--add');
check('money slot offers cash photo, payment screen (never read) and typing', (await page.textContent('[data-ssslot="cash_in"]')).includes('We never read these'));
await page.click('[data-ssslot="cash_in"] button:has-text("Just type the amount")');
await page.fill('#ssAmount', '20');
await page.fill('#ssNote', 'slab 1 for the wemby plus 20');
check('a trade with photos saves with no type chip tapped', !(await page.isDisabled('#ssSaveBtn')) && (await page.textContent('#ssSaveBtn')).includes('Save trade'));
await page.click('#ssSaveBtn');
await page.waitForFunction(() => (document.getElementById('ssToast')?.textContent || '').includes('Trade saved'));
ms = Date.now() - t0;
check('trade (3 photos + note) saves offline under 10s', ms < 10000, `${ms}ms`);
check('toast: Trade saved · details later', (await page.textContent('#ssToast')).includes('Trade saved · details later'));

// ── A buy, chip override, Done no details, and fill to 10 ──
await page.click('.sm-sec-btn--snap'); await page.waitForSelector('[data-ssslot="cards_in"] input');
await page.setInputFiles('[data-ssslot="cards_in"] input', { name: 'b.jpg', mimeType: 'image/jpeg', buffer: photo });
await page.waitForSelector('[data-ssslot="cards_in"] img');
check('cards in only → Buy picked', (await page.getAttribute('[data-sstype="buy"]', 'aria-pressed')) === 'true');
await page.fill('#ssPaid', '150');
await page.click('#ssSaveBtn'); await page.waitForSelector('#ssToast');

await page.click('.sm-sec-btn--snap'); await page.waitForSelector('[data-ssslot="cards_in"] input');
await page.setInputFiles('[data-ssslot="cards_in"] input', { name: 'b2.jpg', mimeType: 'image/jpeg', buffer: photo });
await page.waitForSelector('[data-ssslot="cards_in"] img');
await page.click('[data-sstype="trade"]');
check('tapping a chip overrides the photos', (await page.getAttribute('[data-sstype="trade"]', 'aria-pressed')) === 'true' && (await page.textContent('#ssTypeHint')).includes('You picked'));
await page.fill('#ssNote', 'trade, cards out not shot'); await page.click('#ssSaveBtn'); await page.waitForSelector('#ssToast');

await page.click('.sm-sec-btn--snap'); await page.waitForSelector('[data-ssslot="cards_out"] input');
await page.setInputFiles('[data-ssslot="cards_out"] input', { name: 'd.jpg', mimeType: 'image/jpeg', buffer: photo });
await page.waitForSelector('[data-ssslot="cards_out"] img');
await page.fill('#ssAmount', '25');
check('"Done, no details needed" shows for a sale', await page.isVisible('#ssDoneBtn'));
await page.click('#ssDoneBtn'); await wait(500);
check('toast says no details needed', (await page.textContent('#ssToast')).includes('no details needed'));

for (let i = 0; i < 5; i++) {   // sales and trades from notes only
  await page.evaluate(() => ssStart('test')); await wait(60);
  const trade = i % 2 === 1;
  await page.fill('#ssNote', (trade ? 'trade ' : 'sale ') + i);
  await page.click(trade ? '[data-sstype="trade"]' : '[data-sstype="sale"]');
  if (!trade) await page.fill('#ssAmount', String(10 + i));
  await page.click('#ssSaveBtn'); await wait(80);
}
const counts = await page.evaluate(() => { const m = ssMine(); return { all: m.length, sale: m.filter(r => r.type === 'sale').length, trade: m.filter(r => r.type === 'trade').length, buy: m.filter(r => r.type === 'buy').length, sync: ssSyncingCount() }; });
check('10 mixed captures queued offline (5 sales, 4 trades, 1 buy)', counts.all === 10 && counts.sale === 5 && counts.trade === 4 && counts.buy === 1 && counts.sync === 10, JSON.stringify(counts));
check('nothing reached the server offline', ((await srv()).snap_sales || []).length === 0);
await page.reload(); await wait(2500);
check('after an offline reload, all 10 are still on the phone', await page.evaluate(() => ssMine().length) === 10);

// ── Sync ──
await setOffline(false);
await page.waitForFunction(() => ssSyncingCount() === 0, null, { timeout: 20000 }).catch(() => {});
let S = await srv();
const snapTx = S.show_floor_transactions.filter(t => t.source === 'snap');
check('10 snap_sales rows, each once', (S.snap_sales || []).length === 10 && new Set(S.snap_sales.map(r => r.client_sale_id)).size === 10);
check('only the 5 sales wrote ledger rows', snapTx.length === 5);
check('organizer GMV moves only for sales ($80 + $25 + $10 + $12 + $14 = $141)', snapTx.reduce((s, t) => s + t.sold_price, 0) === 141);
const trade = S.snap_sales.find(r => r.note === 'slab 1 for the wemby plus 20');
check('trade row: type trade, unconfirmed, no amount, got $20', trade && trade.inferred_type === 'trade' && trade.type_confirmed === false && trade.amount == null && Number(trade.cash_in) === 20, JSON.stringify(trade));
const buy = S.snap_sales.find(r => r.inferred_type === 'buy');
check('buy row: paid $150, no ledger row', buy && Number(buy.cash_out) === 150 && !S.show_floor_transactions.some(t => t.client_sale_id === buy.client_sale_id));
check('chip override saved as confirmed', S.snap_sales.some(r => r.note === 'trade, cards out not shot' && r.inferred_type === 'trade' && r.type_confirmed === true));
check('"Done, no details needed" saved as unresolved_lot', S.snap_sales.some(r => Number(r.amount) === 25 && r.capture_status === 'unresolved_lot'));
const tp = (S.transaction_photos || []).filter(p => p.sale_key === trade.client_sale_id);
check('trade photos stored by slot with direction (1 out, 2 in)', tp.length === 3 && tp.filter(p => p.kind === 'cards_out' && p.direction === 'out').length === 1
  && tp.filter(p => p.kind === 'cards_in' && p.direction === 'in').length === 2, JSON.stringify(tp.map(p => p.kind + '/' + p.direction)));

// ── Needs details → trade screen → record_trade, linked to the capture ──
await page.evaluate(() => smGo('/needs')); await wait(300);
let v = await view();
check('Needs details lists trades and buys with a type badge', v.includes('Trade') && v.includes('Buy'));
await page.evaluate(id => ssOpenEditor(id), trade.client_sale_id); await wait(400);
check('trade details: photos grouped Going out / Coming in, note shown', (await view()).includes('Going out') && (await view()).includes('Coming in') && (await view()).includes('slab 1 for the wemby'));
await page.click('text=Log this trade');
await page.waitForSelector('#tlSearch');
check('trade screen opens with the photos and the note', (await view()).includes('Going out') && await page.inputValue('#tlNote') === 'slab 1 for the wemby plus 20');
check('cash from the capture: I got $20', (await page.getAttribute('[data-tlcash="in"]', 'aria-pressed')) === 'true' && await page.inputValue('#tlCash') === '20');
await page.fill('#tlSearch', 'crews');
await page.click('#tlResults .sm-row--button');
await page.click('text=Add a card coming in');
await page.fill('[data-tl="title:0"]', 'Wemby Prizm RC PSA 10');
await page.fill('[data-tl="value:0"]', '100');
await page.click('#tlSaveBtn');
await wait(1500);
S = await srv();
const dt = (S.dealer_transactions || []).find(d => d.client_capture_id === trade.client_sale_id);
check('record_trade ran with the capture\'s id', !!dt && dt.txn_type === 'trade');
const sr = S.snap_sales.find(r => r.client_sale_id === trade.client_sale_id);
check('capture marked complete and linked to the trade', sr.capture_status === 'complete' && sr.dealer_txn_id === dt.id, JSON.stringify(sr));
check('still no ledger row for the trade', !S.show_floor_transactions.some(t => t.client_sale_id === trade.client_sale_id));
check('Needs details no longer lists it', await page.evaluate(id => !ssNeedsDetails().some(r => r.clientSaleId === id), trade.client_sale_id));

// Undo that trade: the capture goes back to Needs details.
await page.evaluate(id => tlUndo(id), trade.client_sale_id); await wait(1500);
S = await srv();
check('undoing the trade puts the capture back in Needs details', await page.evaluate(id => ssNeedsDetails().some(r => r.clientSaleId === id), trade.client_sale_id)
  && S.snap_sales.find(r => r.client_sale_id === trade.client_sale_id).capture_status === 'needs_review');

// Cash both ways on the trade screen.
const both = await page.evaluate(() => tlTotals({ type: 'trade', outs: [{ value: '100' }], ins: [{ value: '90' }], cashDir: 'both', cash: '30', cash2: '20' }));
check('trade screen: cash both ways counts both (got 30, paid 20 → even)', both.cashIn === 30 && both.cashOut === 20 && both.delta === 0, JSON.stringify(both));

// ── Quick bar ──
await page.evaluate(() => smGoHome()); await wait(300);
const q = await page.evaluate(() => {
  const c = getSellerInventory().find(x => x.Status !== 'Sold');
  if (!c.StockCode) c.StockCode = 'S-1';
  return [qbParse('snap'), qbParse('T ' + c.StockCode + ' > wemby psa 10 +20')];
});
check('quick bar: "snap" opens Snap & Log', q[0] && q[0].kind === 'snap');
check('quick bar: ">" works as the trade separator', q[1] && q[1].kind === 'trade' && !q[1].error, JSON.stringify(q[1] && (q[1].error || q[1].summary)));
await page.fill('#qbInput', 'snap'); await page.press('#qbInput', 'Enter'); await wait(300);
check('Enter on "snap" opens the capture screen', await page.isVisible('[data-ssslot="cards_out"]'));

// ── Privacy, layout ──
const visionCalls = fnCalls.filter(u => /vision-scan|scan-card|cardsight-identify|bulk-scan/.test(u));
check('no identification / vision call (A4 isn\'t built; payment screens never read)', visionCalls.length === 0, visionCalls.join(','));
check('capture screen fits the width', await page.evaluate(() => document.getElementById('smScroll').scrollWidth <= document.getElementById('smScroll').clientWidth + 1));
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
check('no page errors', errors.length === 0, errors.join(' | '));

await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
