// Show vendor directory, Phases 1–2: the 🏷 Show vendors admin tab (platform owner) and the "Who's vending" section
// on show.html. The database functions are answered in-page (window.__rpcHook), the API function by a route.
//   node show-vendors.e2e.mjs "iPhone 13"     (serve the repo root on :8765 first; also "Pixel 7", "Desktop Chrome")
import { chromium, devices } from 'playwright';
import fs from 'fs';
const mock = fs.readFileSync(new URL('./mock-supabase.js', import.meta.url), 'utf8');
const BASE = process.env.BASE_URL || 'http://localhost:8765';
const deviceName = process.argv[2] || 'iPhone 13';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${ok ? '' : extra}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// The server side, faked in the page: posts, published lists and every call.
const FAKE = () => {
  const st = window.__sv = { calls: [], posts: [], lists: [] };
  const parsed = () => ({ is_vendor_announcement: true, confidence: 0.92, show_notes: 'All things sports and TCG',
    show: { name: 'SoCal Card Con', date_from: '2030-12-11', date_to: '2030-12-13', venue: 'Anaheim Convention Center', city: 'Anaheim', state: 'CA' },
    match: { show_id: 'show_socal', method: 'name', score: 0.9, candidates: [{ id: 'show_socal', name: 'SoCal Card Con', start_date: '2030-12-11', end_date: '2030-12-13', city: 'Anaheim', state: 'CA', score: 0.9 }] },
    notes: [], vendors: [
      { handle: 'zcards', name: 'Z', display_name: 'Z Cards', evidence: 'caption', found: true, categories: ['sports'], suggested_status: 'confirmed', bio: 'Vintage baseball' },
      { handle: 'pokepals', name: 'Poke Pals', display_name: 'Poke Pals', evidence: 'image', found: false, checked: true, categories: ['tcg'], suggested_status: 'likely' },
      { handle: null, name: "Joe's Cards", display_name: "Joe's Cards", evidence: 'image', found: false, categories: [], suggested_status: 'likely' }] });
  st.finishReading = () => st.posts.forEach(p => { if (p.status === 'parsing' && p.intake === 'link') Object.assign(p, { status: 'review', parsed: parsed(), matched_show_id: 'show_socal' }); });
  window.__rpcHook = (name, a) => {
    if (!name.startsWith('show_vendors_') && name !== 'get_show_vendors') return undefined;
    st.calls.push({ name, a });
    if (name === 'show_vendors_organizers') return { data: { organizers: st.orgs || [], auto: { vendors: 4, removed: 0 },
      last_run: { status: 'ok', detail: '{"organizers":2,"stored":1,"meta_calls":2}', created_at: new Date().toISOString() } }, error: null };
    if (name === 'show_vendors_set_organizer') {
      const u = String(a.p_username).replace(/^@/, '').toLowerCase();
      if (!/^[a-z0-9._]+$/.test(u)) return { data: { error: 'bad_organizer' }, error: null };
      st.orgs = st.orgs || [];
      const o = st.orgs.find(x => x.username === u);
      if (o) o.active = a.p_active; else st.orgs.push({ id: 'o' + st.orgs.length, username: u, active: a.p_active, collected: 0, published: 0, auto_published: 0, to_review: 0 });
      return { data: { ok: true, username: u, active: a.p_active }, error: null };
    }
    if (name === 'show_vendors_admin_list') return { data: { posts: st.posts.slice().reverse(), shows: st.lists }, error: null };
    if (name === 'show_vendors_publish') {
      const p = st.posts.find(x => x.id === a.p_post); p.status = 'published'; p.show_name = 'SoCal Card Con';
      st.lists = [{ id: a.p_show, name: 'SoCal Card Con', start_date: '2030-12-11', end_date: '2030-12-13', confirmed: a.p_vendors.filter(v => v.status === 'confirmed').length,
        likely: a.p_vendors.filter(v => v.status !== 'confirmed').length, removed: 0,
        vendors: a.p_vendors.map((v, i) => ({ id: 'sv' + i, vendor_id: 'vp' + i, username: v.username, display_name: v.display_name, categories: v.categories, status: v.status, suppressed: false })) }];
      return { data: { ok: true, added: a.p_vendors.length, updated: 0, skipped: [] }, error: null };
    }
    if (name === 'show_vendors_set') {
      const v = st.lists[0].vendors.find(x => x.id === a.p_id);
      if (a.p_action === 'remove') { v.status = 'removed'; v.suppressed = true; }
      return { data: { ok: true }, error: null };
    }
    if (name === 'show_vendors_ignore') { st.posts.find(x => x.id === a.p_post).status = 'ignored'; return { data: { ok: true }, error: null }; }
    return { data: { ok: true }, error: null };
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
  const api = [];
  await ctx.route('**/.netlify/functions/**', async r => {
    const url = r.request().url();
    if (!/show-vendors-api/.test(url)) return r.fulfill({ contentType: 'application/json', body: '{"success":false}' });
    const body = JSON.parse(r.request().postData() || '{}');
    api.push(body);
    const out = await page.evaluate(b => {
      const st = window.__sv;
      if (b.action === 'intake') {
        st.posts.push({ id: b.post.id, organizer: b.post.organizer, permalink: b.post.permalink, intake: b.post.image_paths.length ? 'screenshot' : 'link',
          status: b.post.image_paths.length ? 'failed' : 'parsing', error: b.post.image_paths.length ? 'Claude was busy. Try Read again.' : null,
          caption: b.post.caption, image_paths: b.post.image_paths, created_at: new Date().toISOString() });
        return { ok: true, post_id: b.post.id, duplicate: false, status: 'new', reading: true };
      }
      if (b.action === 'reread') { const p = st.posts.find(x => x.id === b.post_id); p.status = 'parsing'; return { ok: true, reading: true }; }
      return { error: 'unknown_action' };
    }, body);
    return r.fulfill({ contentType: 'application/json', status: out.error ? 400 : 200, body: JSON.stringify(out) });
  });
  await page.goto(BASE + '/app.html');
  await wait(400);
  await page.evaluate(po => {
    const S = window.__srv;
    S.admins = [{ id: 'u1' }];
    S.platform_admins = po ? [{ id: 'u1' }] : [];
    S.shows = [{ id: 'show_socal', name: 'SoCal Card Con', start_date: '2030-12-11', end_date: '2030-12-13', city: 'Anaheim', state: 'CA' },
               { id: 'show_other', name: 'Texas Card Show', start_date: '2030-12-11', end_date: '2030-12-12', city: 'Dallas', state: 'TX' }];
    localStorage.setItem('__srv', JSON.stringify(S));
    authRoleSelected = 'admin';
    document.getElementById('authAdminEmail').value = 't@x.com';
    document.getElementById('authAdminPass').value = 'password1';
  }, platformOwner);
  await page.evaluate(() => submitAuth());
  await wait(1500);
  await page.evaluate(FAKE);
  return { ctx, page, errors, api };
}

const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const smallTargets = (page, sel) => page.$$eval(sel, els => els.filter(e => {
  const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5; }).map(e => e.textContent.trim().slice(0, 30) || e.className));

try {
  {
    const { ctx, page } = await setup(false);
    check('organizer: no Show vendors tab', !(await page.isVisible('#adminTabShowVendors')));
    await ctx.close();
  }

  const { ctx, page, errors, api } = await setup(true);
  check('platform owner sees the Show vendors tab', await page.isVisible('#adminTabShowVendors'));
  await page.click('#adminTabShowVendors'); await wait(400);
  check('empty: nothing to review', /Nothing to review/.test(await page.textContent('#svaBody')));

  // Add a link post.
  await page.click('#svaSubmitBtn');
  check('needs the organizer handle', /organizer/.test(await page.textContent('#svaAddError')));
  await page.fill('#svaOrganizer', 'socalcardcon');
  await page.fill('#svaLink', 'https://www.instagram.com/p/ABCDE1/');
  await page.click('#svaSubmitBtn'); await wait(500);
  check('intake sent: organizer + link, no images', api[0]?.action === 'intake' && api[0].post.organizer === 'socalcardcon'
    && api[0].post.permalink === 'https://www.instagram.com/p/ABCDE1/' && api[0].post.image_paths.length === 0, JSON.stringify(api[0]));
  check('post shows "Reading the post…"', /Reading the post/.test(await page.textContent('#svaBody')));

  // The job finishes; the tab polls and picks it up.
  await page.evaluate(() => window.__sv.finishReading());
  await page.waitForFunction(() => /SoCal Card Con/.test(document.getElementById('svaBody').textContent), null, { timeout: 8000 }).catch(() => {});
  let body = await page.textContent('#svaBody');
  check('review card: show read + matched show picked', /Read: SoCal Card Con/.test(body)
    && (await page.$eval('select[id^="svaShow-"]', s => s.value)) === 'show_socal', body.slice(0, 300));
  check('review card: badges (found / not found / image / no handle)', /Found on Instagram/.test(body) && /Not found \(personal account\?\)/.test(body)
    && /Read from the image/.test(body) && /No handle in the post/.test(body));
  const pubBtn = page.locator('button[id^="svaPub-"]');
  check('publish button: 2 included (the one with no handle is left out), 1 public', /Publish 2 vendors \(1 public\)/.test(await pubBtn.textContent()), await pubBtn.textContent());
  check('phone: no sideways scroll', await noSideScroll(page));
  const small = await smallTargets(page, '#showVendorsPanel button, #showVendorsPanel select, .sva-inc');
  check('tap targets are 44px', small.length === 0, JSON.stringify(small));

  // Edit: give Joe's a handle and include it; tag Poke Pals as Other too; make Poke Pals public.
  const rows = page.locator('.sva-vendor');
  await rows.nth(2).locator('.sva-handle').fill('joescards');
  await rows.nth(2).locator('.sva-inc input').check();
  await rows.nth(1).locator('.sva-cat', { hasText: 'Other' }).click();
  await rows.nth(1).locator('.sva-status').selectOption('confirmed');
  check('publish button updates', /Publish 3 vendors \(2 public\)/.test(await pubBtn.textContent()), await pubBtn.textContent());
  await pubBtn.click(); await wait(600);
  const pub = await page.evaluate(() => window.__sv.calls.find(c => c.name === 'show_vendors_publish'));
  check('publish: the show and every edited vendor', pub && pub.a.p_show === 'show_socal' && pub.a.p_vendors.length === 3
    && pub.a.p_vendors[1].categories.join() === 'tcg,other' && pub.a.p_vendors[1].status === 'confirmed'
    && pub.a.p_vendors[2].username === 'joescards' && pub.a.p_vendors[2].status === 'likely', JSON.stringify(pub?.a));
  body = await page.textContent('#svaBody');
  check('after publish: the vendor list for the show, post under Done', /Vendor lists \(1\)/.test(body) && /2 public, 1 likely/.test(body) && /Done \(1\)/.test(body), body.slice(0, 400));

  // Remove a vendor from the list.
  await page.click('.sva-showlist summary');
  await page.locator('.sva-showlist .sva-listrow', { hasText: 'zcards' }).locator('button', { hasText: 'Remove' }).click(); await wait(500);
  const rm = await page.evaluate(() => window.__sv.calls.find(c => c.name === 'show_vendors_set'));
  check('remove → show_vendors_set remove', rm && rm.a.p_action === 'remove' && rm.a.p_id === 'sv0');

  // Screenshots.
  await page.click('text=No link, or the organizer is a personal account?');
  await page.fill('#svaOrganizer', 'westcoasthobbyexpo');
  await page.fill('#svaCaption', 'Vendor spotlight: welcome @zcards!');
  await page.setInputFiles('#svaFiles', [{ name: 'a.png', mimeType: 'image/png', buffer: PNG }, { name: 'b.png', mimeType: 'image/png', buffer: PNG }]);
  await page.click('#svaSubmitBtn'); await wait(800);
  const intake2 = api.filter(x => x.action === 'intake')[1];
  const stored = await page.evaluate(() => window.__srv.storage);
  check('screenshots uploaded to the post\'s own folder, then sent with the caption', intake2 && intake2.post.image_paths.length === 2
    && intake2.post.image_paths[0] === intake2.post.id + '/0.jpg' && stored.includes(intake2.post.id + '/1.jpg') && /zcards/.test(intake2.post.caption),
    JSON.stringify(intake2));
  body = await page.textContent('#svaBody');
  check('a failed read shows the reason and Read again', /Claude was busy/.test(body));
  await page.locator('.sva-post', { hasText: 'Claude was busy' }).locator('button', { hasText: 'Read again' }).click(); await wait(500);
  check('Read again calls the API', api.some(x => x.action === 'reread' && x.post_id === intake2.post.id));

  // ── Phase 2: organizers checked automatically, and an automatically published post ──────────────────────────
  await page.click('.sva-orgs > summary'); await wait(200);
  let orgs = await page.textContent('#svaOrgs');
  check('phase 2: organizer section with the last run and the gate', /Last run just now: 2 organizers checked, 1 new posts, 2 Instagram calls/.test(orgs)
    && /4 vendors published automatically, 0 later removed/.test(orgs), orgs.slice(0, 300));
  await page.fill('#svaOrgNew', 'two words'); await page.click('text=Add organizer'); await wait(300);
  check('phase 2: a bad handle is refused', /isn't an Instagram handle/.test(await page.textContent('#svaOrgError')));
  await page.fill('#svaOrgNew', '@SoCalCardCon'); await page.press('#svaOrgNew', 'Enter'); await wait(400);
  orgs = await page.textContent('#svaOrgs');
  check('phase 2: organizer added, field cleared', /@socalcardcon/.test(orgs) && await page.inputValue('#svaOrgNew') === '');
  await page.locator('#svaOrgs .sva-listrow', { hasText: 'socalcardcon' }).locator('button', { hasText: 'Pause' }).click(); await wait(400);
  check('phase 2: pause an organizer', /Paused/.test(await page.textContent('#svaOrgs'))
    && (await page.evaluate(() => window.__sv.calls.filter(c => c.name === 'show_vendors_set_organizer').pop().a.p_active)) === false);
  await page.evaluate(() => {
    const st = window.__sv;
    st.posts.push({ id: 'c0000000-0000-0000-0000-00000000000c', organizer: 'socalcardcon', intake: 'collector', status: 'review',
      permalink: 'https://www.instagram.com/p/COLL1/', created_at: new Date().toISOString(), image_paths: [], matched_show_id: 'show_socal',
      parsed: { is_vendor_announcement: true, confidence: 0.95, show: { name: 'SoCal Card Con' }, match: { show_id: 'show_socal', candidates: [] }, notes: [],
        auto: { published: ['autovendor'], rest: 1 },
        vendors: [{ handle: 'autovendor', display_name: 'Auto V', evidence: 'caption', found: true, categories: ['sports'], suggested_status: 'confirmed' },
                  { handle: 'unknownv', display_name: 'Unknown', evidence: 'caption', found: false, checked: true, categories: [], suggested_status: 'likely' }] } });
  });
  await page.click('#showVendorsPanel >> text=↻ Refresh'); await wait(600);
  const autoCard = page.locator('.sva-post', { hasText: 'Found automatically' });
  const autoText = await autoCard.textContent();
  check('phase 2: collected post says which vendors were published automatically', /Published automatically: @autovendor/.test(autoText));
  check('phase 2: the auto-published vendor starts unticked, the unchecked one waits',
    !(await autoCard.locator('.sva-vendor', { hasText: 'Published automatically' }).locator('input[type=checkbox]').isChecked())
    && /^Publish 1 vendor\b/.test((await autoCard.locator('button.btn-primary').textContent()).trim()));
  check('phase 2: no sideways scroll, 44px targets', await noSideScroll(page) && (await smallTargets(page, '#svaOrgs button, #svaOrgs summary, #svaOrgs input')).length === 0,
    JSON.stringify(await smallTargets(page, '#svaOrgs button, #svaOrgs summary, #svaOrgs input')));
  check('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // ── show.html: Who's vending ────────────────────────────────────────────────────────────────────────────────
  for (const on of [false, true]) {
    const c2 = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
    const p2 = await c2.newPage();
    const err2 = [];
    p2.on('pageerror', e => err2.push(e.message));
    await c2.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock }));
    await c2.route('https://fonts.**', r => r.fulfill({ body: '' }));
    await c2.addInitScript(() => {
      localStorage.setItem('__srv', JSON.stringify({ sellers: [{ id: 'u1', handle: 'tester', display_name: 'Tester' }], admins: [],
        shows: [{ id: 'show_a', name: 'Monster Show', date: 'Dec 11-13, 2030', location: 'Cal Expo, Sacramento, CA', status: 'upcoming' }],
        show_sellers: [{ show_id: 'show_a', seller_id: 'u1', table_number: '12' }], inventory: [], show_inventory: [], sales: [], card_captures: [],
        show_floor_transactions: [], storage: [], show_events: [], cert_trust_checks: [], gtcr_consent_events: [] }));
      window.__rpcHook = (name) => name === 'get_show_vendors' ? { data: { count: 3, vendors: [
        { username: 'tester_ig', display_name: 'Tester', categories: ['sports'], claimed: false, dealer_handle: 'tester' },
        { username: 'zcards', display_name: 'Z Cards', categories: ['sports', 'tcg'], claimed: false, dealer_handle: null },
        { username: 'pokepals', display_name: 'Poke Pals', categories: ['tcg'], claimed: true, dealer_handle: null }],
        sources: [{ organizer: 'monstershow', permalink: 'https://www.instagram.com/p/ABC124/', posted_at: '2030-10-02T12:00:00Z' }] }, error: null } : undefined;
    });
    await p2.goto(BASE + '/show.html?id=show_a' + (on ? '&show_vendors=1' : '&show_vendors=0'));
    await wait(1500);
    const t = await p2.textContent('#sellerRoster');
    if (!on) {
      check('show.html: off → the seller list only, no announced vendors', (await p2.textContent('#sellerLabel')) === 'Confirmed Sellers'
        && (await p2.locator('#sellerRoster .seller-row').count()) === 1 && !/Z Cards/.test(t));
      check('show.html: off → the category tiles count cards, labelled By category', (await p2.textContent('#sportLabel')) === 'By category');
    } else {
      check('show.html: one list: sellers and announced vendors, the seller once', (await p2.textContent('#sellerLabel')) === "Who's vending"
        && (await p2.locator('#sellerRoster .vendor-row').count()) === 3 && (await p2.textContent('#sellerCount')) === '3'
        && (await p2.textContent('#sellerNoun')) === 'Vendors', t);
      const first = await p2.locator('#sellerRoster .vendor-row').first().textContent();
      check('show.html: the CardShow seller comes first, marked as announced too', /tester/i.test(first) && /Cards on CardShow/.test(first) && /Confirmed/.test(first), first);
      const tiles = await p2.$$eval('#sportGrid .sport-card', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
      check('show.html: What you\'ll find counts vendors by category', (await p2.textContent('#sportLabel')) === "What you'll find"
        && tiles.some(t => /Sports 2 vendors/.test(t)) && tiles.some(t => /Pokémon & TCG 2 vendors/.test(t)) && tiles.length === 2, JSON.stringify(tiles));
      check('show.html: hero counts vendors', (await p2.textContent('#heroSellerCount')) === '3' && (await p2.textContent('#heroSellerLbl')) === 'Vendors');
      check('show.html: categories, claim only for unclaimed, remove-me only on announced vendors', /Pokémon & TCG/.test(t)
        && (await p2.locator('.vendor-claim').count()) === 1 && (await p2.locator('.vendor-remove').count()) === 2);
      check('show.html: source credit', /announced by @monstershow/.test(await p2.textContent('#vendorSource')) && (await p2.getAttribute('#vendorSource a', 'href')) === 'https://www.instagram.com/p/ABC124/');
      check('show.html: no sideways scroll', await noSideScroll(p2));
      const s2 = await smallTargets(p2, '#sellerRoster .vendor-acts a');
      check('show.html: links are 44px tall', s2.length === 0, JSON.stringify(s2));
      check('show.html: no page errors', err2.length === 0, err2.join(' | '));
    }
    await c2.close();
  }
} catch (e) {
  fails++; console.log('FAIL  crashed:', e.message);
}
await browser.close();
console.log(fails ? `${fails} FAILED (${deviceName})` : `all passed (${deviceName})`);
process.exit(fails ? 1 : 0);
