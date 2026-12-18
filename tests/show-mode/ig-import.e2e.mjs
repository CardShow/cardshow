// Instagram listings Phase 2: the upload screen #/s/import/instagram (js/ig-import.js) with the Show Mode outbox,
// the entry points, and the shared-photos prefill (sw.js writes IndexedDB 'cardshow-share').
//   node ig-import.e2e.mjs "iPhone 13"     (also "Pixel 7", "Desktop Chrome"; pages served from disk)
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

// Server side of ig_my_imports / ig_import_upload, kept in the mock's localStorage store.
const extra = `;(() => { const orig = window.supabase.createClient; window.supabase.createClient = function () {
  const c = orig.apply(this, arguments); const rpc = c.rpc;
  c.rpc = (n, a) => {
    if (!['ig_my_imports', 'ig_import_upload', 'ig_my_account'].includes(n)) return rpc(n, a);
    window.__mockLog.push({ table: 'rpc', op: n, payload: a });
    if (!navigator.onLine) return Promise.resolve({ data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 });
    const cfg = JSON.parse(localStorage.getItem('__igi') || '{}');
    if (cfg.missing) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.' + n } });
    const S = window.__srv; S.listing_imports = S.listing_imports || [];
    const today = S.listing_imports.reduce((t, x) => t + x.image_count, 0);
    const json = x => ({ ...x, waiting_for_limit: !!x.waiting_for_limit });
    let data;
    if (n === 'ig_my_account') data = { ok: true, account: null, auto_list_available: false };
    if (n === 'ig_my_imports') data = { ok: true, imports: S.listing_imports.slice().reverse().map(json),
      limits: { max_images: 10, daily_images: 100, images_today: today, daily_imports: 20, imports_today: S.listing_imports.length },
      list_when_ready_available: false };
    if (n === 'ig_import_upload') {
      const have = S.listing_imports.find(x => x.id === a.p_import_id);
      if (have) data = { ok: true, already: true, import: json(have) };
      else if (a.p_images.some(im => !S.storage.includes(im.path))) data = { error: 'photo_missing' };
      else {
        const row = { id: a.p_import_id, source: a.p_source, status: 'received', image_count: a.p_images.length, permalink: a.p_permalink,
          caption_excerpt: (a.p_caption || '').slice(0, 140), created_at: new Date().toISOString(), waiting_for_limit: !!cfg.limit };
        S.listing_imports.push(row); localStorage.setItem('__srv', JSON.stringify(S));
        data = { ok: true, import: json(row) };
      }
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
const wait = ms => page.waitForTimeout(ms);
const signIn = async (url) => {
  await page.goto(BASE + url); await wait(400);
  await page.fill('#authEmail', 't@x.com'); await page.fill('#authPassword', 'password1');
  await page.evaluate(() => submitAuth()); await wait(2500);
};
const rpcs = n => page.evaluate(n => window.__mockLog.filter(l => l.op === n).map(l => l.payload), n);
const srv = () => page.evaluate(() => JSON.parse(localStorage.getItem('__srv')));
const root = () => page.textContent('#igImportRoot').then(t => t.replace(/\s+/g, ' ').trim());
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR4nGM4oaHxHx9mGBkKAOdkhcFs8Kk4AAAAAElFTkSuQmCC', 'base64');
const pngs = n => Array.from({ length: n }, (_, i) => ({ name: `p${i}.png`, mimeType: 'image/png', buffer: PNG }));

// ── switch off ──
await signIn('/app.html?ig_listings=0&x_listings=0');
await page.evaluate(() => { location.hash = '#/s/import/instagram'; }); await wait(400);
check('switch off: the import route goes Home', await page.evaluate(() => location.hash === '#/s/home'));
await page.evaluate(() => openQuickActions('add')); await wait(300);
check('switch off: no Instagram choice in Sell / Add', !(await page.isVisible('#qaIgImport')));
await page.evaluate(() => { closeQuickActions(); signOut(); }); await wait(500);

// ── switch on ──
await signIn('/app.html?ig_listings=1');
await page.evaluate(() => openQuickActions('add')); await wait(300);
check('Sell / Add → Add cards shows "From an Instagram post"', await page.isVisible('#qaIgImport'));
await page.click('#qaIgImport'); await wait(700);
check('it opens the import screen', await page.evaluate(() => location.hash === '#/s/import/instagram') && await page.isVisible('#igImportRoot'));
let t = await root();
check('screen: title, plain explanation, empty state, daily use', /Add cards from an Instagram post/.test(t) && /review them before anything is listed/.test(t)
  && /Nothing yet/.test(t) && /Today: 0 of 100 photos/.test(t));
check('save waits for photos', await page.isDisabled('.igi-save'));
check('"List when ready" hidden unless auto-list is on', (await page.$$('input[name=igiLwr]')).length === 1);

await page.setInputFiles('.igi-add input[type=file]', pngs(3)); await wait(300);
check('three photos picked: thumbnails and "Add 3 photos"', (await page.$$('.igi-thumb')).length === 3 && /Add 3 photos/.test(await page.textContent('.igi-save')));
await page.click('.igi-thumb:nth-child(2) .igi-x'); await wait(200);
check('remove one photo', (await page.$$('.igi-thumb')).length === 2);
await page.setInputFiles('.igi-add input[type=file]', pngs(12)); await wait(300);
check('more than 10: only 10 kept, with a note', (await page.$$('.igi-thumb')).length === 10 && /up to 10 photos/.test(await root())
  && !(await page.isVisible('.igi-add')));
for (let i = 0; i < 8; i++) { await page.click('.igi-thumbs div.igi-thumb:last-of-type .igi-x'); await wait(60); }
await page.fill('#igiCaption', '1. Wemby PSA 10 $400 OBO\n2. Luka $60 shipped');
await page.fill('#igiLink', 'https://evil.example/p/1');
await page.click('.igi-save'); await wait(300);
check('a link that is not Instagram is refused before saving', /should look like https:\/\/www\.instagram\.com/.test(await root())
  && (await rpcs('ig_import_upload')).length === 0);
await page.fill('#igiLink', 'https://www.instagram.com/p/ABC123/');

// Offline: saved on the phone, nothing sent
await ctx.setOffline(true);
await page.click('.igi-save'); await wait(1500);
check('offline save: toast, form cleared, "Saved on this phone" in the list',
  /Saved\. CardShow will read the cards/.test(await page.textContent('#toast')) && (await page.$$('.igi-thumb')).length === 0
  && /Saved on this phone/.test(await root()));
check('offline: no photo uploaded, no import recorded', (await srv()).storage.filter(k => /\/imports\//.test(k)).length === 0
  && !(await srv()).listing_imports?.length);
const queued = await page.evaluate(async () => (await smStore.all('outbox')).filter(o => o.type === 'ig_import'));
check('the import waits in the Show Mode outbox with its photos', queued.length === 1 && queued[0].photos.length === 2 && queued[0].source === 'upload');

// Back online: photos upload, then the import is recorded once
await ctx.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(2500);
const s1 = await srv();
const keys = s1.storage.filter(k => /\/imports\//.test(k));
const up = (await rpcs('ig_import_upload')).filter(p => p.p_images);
check('online: two photos in the dealer\'s import folder', keys.length === 2 && keys.every(k => /^u1\/imports\/[0-9a-f-]{36}\/[01]\.jpg$/.test(k)), JSON.stringify(keys));
check('import recorded with the caption, link, both photos, review before listing',
  s1.listing_imports?.length === 1 && up.at(-1).p_caption.startsWith('1. Wemby PSA 10 $400 OBO') && up.at(-1).p_permalink === 'https://www.instagram.com/p/ABC123/'
  && up.at(-1).p_images.length === 2 && up.at(-1).p_list_when_ready === false && up.at(-1).p_source === 'upload');
check('outbox empty, list says "Waiting to be read" with "View on Instagram"', (await page.evaluate(async () => (await smStore.all('outbox')).length)) === 0
  && /Waiting to be read/.test(await root()) && /View on Instagram/.test(await root()) && !/Saved on this phone/.test(await root()));
await page.evaluate(async (id) => igRunOp({ type: 'ig_import', importId: id, source: 'upload', caption: 'x', link: '', photos: [], uploaded: [] }), s1.listing_imports[0].id);
check('a repeat of the same import (outbox retry) adds nothing', (await srv()).listing_imports.length === 1);

// Daily limit reached
await page.evaluate(() => localStorage.setItem('__igi', JSON.stringify({ limit: true })));
await page.setInputFiles('.igi-add input[type=file]', pngs(1)); await wait(200);
await page.click('.igi-save'); await wait(2500);
check('over the daily limit: "Daily limit reached, we\'ll finish tomorrow"', /Daily limit reached, we'll finish tomorrow/.test(await root()));
await page.evaluate(() => localStorage.setItem('__igi', '{}'));

// Shared from another app (Android): the service worker stored photos + text in IndexedDB
await page.evaluate(async () => {
  const blob = await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR4nGM4oaHxHx9mGBkKAOdkhcFs8Kk4AAAAAElFTkSuQmCC')).blob();
  const files = [new File([blob], 'a.png', { type: 'image/png' }), new File([blob], 'b.png', { type: 'image/png' })];
  await new Promise((res, rej) => { const r = indexedDB.open('cardshow-share', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('shares');
    r.onsuccess = () => { const tx = r.result.transaction('shares', 'readwrite');
      tx.objectStore('shares').put({ files, text: 'Skenes RC $60 firm\nhttps://www.instagram.com/p/SHARED9/', at: Date.now() }, 'latest');
      tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = rej; }; });
  location.hash = '#/s/home';
}); await wait(300);
await page.evaluate(() => { location.hash = '#/s/import/instagram?shared=1'; }); await wait(1200);
check('shared photos and caption filled in, link pulled out of the text',
  (await page.$$('.igi-thumb')).length === 2 && (await page.inputValue('#igiCaption')) === 'Skenes RC $60 firm'
  && (await page.inputValue('#igiLink')) === 'https://www.instagram.com/p/SHARED9/' && /2 shared photos added/.test(await page.textContent('#toast')));
const left = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('cardshow-share', 1);
  r.onsuccess = () => { const g = r.result.transaction('shares').objectStore('shares').get('latest'); g.onsuccess = () => { r.result.close(); res(!!g.result); }; }; }));
check('the share is used once (deleted)', left === false);
await page.click('.igi-save'); await wait(2500);
check('a shared import is saved as source "share"', (await rpcs('ig_import_upload')).at(-1).p_source === 'share');

// Other entry points
await page.evaluate(() => ss2Go('inventory')); await wait(500);
await page.click('#ss2IoBtn'); await wait(200);
check('Inventory → Import / Export lists "Add cards from an Instagram post"', /Add cards from an Instagram post/.test(await page.textContent('#ss2Pop')));
await page.evaluate(() => _ss2ClosePop());
check('Feature guide entry shown with the switch on', await page.evaluate(() => FEATURE_GUIDE.flatMap(g => g.items)
  .some(i => i.name === 'Add cards from an Instagram post' && i.show && i.show())));

// Layout
await page.evaluate(() => ss2Go('import/instagram')); await wait(600);
await page.setInputFiles('.igi-add input[type=file]', pngs(2)); await wait(300);
const small = await page.$$eval('#igImportRoot button, #igImportRoot .igi-add, #igImportRoot .igi-input, #igImportRoot label.igi-opt, #igImportRoot a',
  els => els.filter(e => e.offsetParent).filter(e => e.getBoundingClientRect().height < 44).map(e => (e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 20)));
check('tap targets at least 44px', small.length === 0, JSON.stringify(small));
check('no sideways scroll', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

// Migration not run
await page.evaluate(() => localStorage.setItem('__igi', JSON.stringify({ missing: true })));
await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(200);
await page.evaluate(() => { _igiServer = null; location.hash = '#/s/import/instagram'; }); await wait(800);
check('before the migration: "still being set up", save disabled', /still being set up/.test(await root()) && await page.isDisabled('.igi-save'));

check('no page errors', errors.length === 0, JSON.stringify(errors));
await browser.close();
console.log(fails ? `\n${fails} FAILED (${deviceName})` : `\nAll passed (${deviceName})`);
process.exit(fails ? 1 : 0);
