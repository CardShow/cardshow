// X stack sales Phase 2: platform owner's Stack sales tab and the seller's join flow (js/x-stack-events.js).
//   node x-stack-events.e2e.mjs "iPhone 13"     (also "Pixel 7", "Desktop Chrome"; pages served from disk)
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
const wait = ms => new Promise(r => setTimeout(r, ms));

// Server side of the Phase 1 + 2 functions, kept in localStorage (__xe) like the rest of the mock.
const extra = `;(() => { const orig = window.supabase.createClient; window.supabase.createClient = function () {
  const c = orig.apply(this, arguments); const rpc = c.rpc;
  const st = () => JSON.parse(localStorage.getItem('__xe') || 'null') || { acc: null, rules: null, events: [], members: {}, cards: {} };
  const put = s => localStorage.setItem('__xe', JSON.stringify(s));
  const pub = (s, e) => ({ ...e, sellers_count: Object.values(s.members[e.slug] || {}).filter(v => v === 'joined').length,
    cards: (s.cards[e.slug] || []).length, url: '/e/' + e.slug });
  const from = c.from.bind(c);
  c.from = t => {
    if (t !== 'stack_event_listings') return from(t);
    const f = []; const q = { select() { return q; }, eq(k, v) { f.push(r => r[k] === v); return q; }, in(k, v) { f.push(r => v.includes(r[k])); return q; },
      then(res, rej) { const s = st(); const rows = [];
        Object.entries(s.cards).forEach(([slug, ids]) => { const e = s.events.find(x => x.slug === slug); if (e) ids.forEach(id => rows.push({ event_id: e.id, inventory_id: id })); });
        return Promise.resolve({ data: rows.filter(r => f.every(fn => fn(r))), error: null }).then(res, rej); } };
    return q;
  };
  c.rpc = (n, a) => {
    const known = ['x_my_account', 'my_house_rules', 'set_house_rules', 'my_stack_events', 'get_stack_event', 'stack_event_join',
      'stack_event_leave', 'stack_event_add_listings', 'stack_event_remove_listings', 'list_stack_events', 'stack_event_save',
      'dealer_stacks', 'send_stack_invoice', 'release_stack_item', 'x_import_upload', 'ig_my_imports',
      'x_set_bst_opt_in', 'x_bst_thread_add', 'stack_event_set_auto_list', 'x_bst_thread_save',
      'mark_order_paid', 'dealer_cancel_order', 'ship_order', 'set_order_ship_photo', 'stack_event_host_report',
      'set_after_sale', 'ig_sync_notices', 'stack_claim_on_x'];
    if (!known.includes(n)) return rpc(n, a);
    window.__mockLog.push({ table: 'rpc', op: n, payload: a });
    const s = st(); let data;
    const ev = k => s.events.find(e => e.slug === String(k || '').toLowerCase().replace(/^#/, '') || (e.hashtags || []).includes(String(k).toLowerCase().replace(/^#/, '')));
    if (n === 'x_my_account') data = { account: s.acc };
    if (n === 'my_house_rules') data = { rules: s.rules, payment_kinds: [], after_sale: s.afterSale || 'keep' };
    if (n === 'set_after_sale') { s.afterSale = a.p_value; data = { ok: true, after_sale: a.p_value }; }
    if (n === 'ig_sync_notices') data = s.notices || [];
    if (n === 'set_house_rules') { s.rules = a.p_rules; data = { ok: true, rules: a.p_rules }; }
    if (n === 'my_stack_events') data = { auto_list_available: !!s.autoAvail, events: s.events.filter(e => (e.status === 'live' && e.kind !== 'bst_thread') || s.members[e.slug]?.u1).map(e => ({ ...pub(s, e),
      my_status: s.members[e.slug]?.u1 || null, my_cards: (s.cards[e.slug] || []).length, my_auto_list: !!(s.auto || {})[e.slug],
      can_join: e.status === 'live' && e.kind !== 'bst_thread' })) };
    if (n === 'x_set_bst_opt_in') { if (!s.acc) data = { error: 'x_not_connected' }; else { s.acc.bst_opt_in = !!a.p_on; data = { ok: true, account: s.acc }; } }
    if (n === 'stack_event_set_auto_list') { (s.auto ||= {})[a.p_slug] = !!a.p_on; data = { ok: true, auto_list: !!a.p_on }; }
    if (n === 'x_bst_thread_add') {
      const m = String(a.p_link).match(/x\\.com\\/([A-Za-z0-9_]+)\\/status\\/([0-9]+)/);
      if (!m) data = { error: 'bad_link' };
      else { const e = { id: 'evt' + m[2].slice(-4), slug: 'bst-' + m[1].toLowerCase(), name: '@' + m[1] + ' B/S/T thread', hashtags: [], kind: 'bst_thread',
          thread_url: 'https://x.com/' + m[1] + '/status/' + m[2], starts_at: new Date(Date.now() - 3600e3).toISOString(),
          ends_at: new Date(Date.now() + 6 * 864e5).toISOString(), status: 'live', phase: 'live' };
        s.events.push(e); (s.members[e.slug] ||= {}).u1 = 'joined'; data = { ok: true, created: true, event: pub(s, e) }; }
    }
    if (n === 'x_bst_thread_save') {
      const p = a.p; const m = String(p.link || '').match(/status\\/([0-9]+)/);
      if (!p.id && !m) data = { error: 'bad_field', field: 'link' };
      else { const e = p.id ? s.events.find(x => x.id === p.id) : { id: 'evb' + s.events.length, slug: 'bst-host-' + s.events.length, kind: 'bst_thread', hashtags: [],
          thread_url: p.link, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 7 * 864e5).toISOString(), status: 'live', phase: 'live' };
        Object.assign(e, { name: p.name || e.name || 'B/S/T thread', series_key: p.series_key || e.series_key }, p.status ? { status: p.status } : {});
        if (!p.id) s.events.push(e); data = { ok: true, event: pub(s, e) }; }
    }
    if (n === 'get_stack_event') { const e = ev(a.p_key); data = e && e.status !== 'draft' ? pub(s, e) : { error: 'not_found' }; }
    if (n === 'stack_event_join') {
      const e = ev(a.p_slug);
      if (!e) data = { error: 'not_found' };
      else if (!s.acc) data = { error: 'x_not_connected' };
      else if (!s.rules && !a.p_use_event_rules) data = { error: 'rules_needed' };
      else { if (!s.rules) s.rules = { ...e.default_rules }; (s.members[e.slug] ||= {}).u1 = 'joined'; data = { ok: true, event: pub(s, e) }; }
    }
    if (n === 'stack_event_leave') { s.members[a.p_slug].u1 = 'left'; const k = (s.cards[a.p_slug] || []).length; s.cards[a.p_slug] = []; data = { ok: true, cards_removed: k }; }
    if (n === 'stack_event_add_listings') { const l = (s.cards[a.p_slug] ||= []); let added = 0; a.p_ids.forEach(id => { if (!l.includes(id)) { l.push(id); added++; } }); data = { ok: true, added, skipped: [] }; }
    if (n === 'stack_event_remove_listings') { s.cards[a.p_slug] = (s.cards[a.p_slug] || []).filter(id => !a.p_ids.includes(id)); data = { ok: true, removed: a.p_ids.length }; }
    if (n === 'dealer_stacks') data = (s.stacks || []).map(k => { const held = k.items.filter(i => i.status !== 'released');
      return { ...k, held_count: held.length, subtotal_cents: held.reduce((a, i) => a + i.price_cents, 0), shipping_estimate_cents: held.length && !k.no_estimate ? 500 : null }; });
    if (n === 'release_stack_item') { const k = (s.stacks || []).find(x => x.items.some(i => i.id === a.p_item_id)); k.items.find(i => i.id === a.p_item_id).status = 'released';
      data = { ok: true, stack: { id: k.id } }; }
    if (n === 'send_stack_invoice') { const k = s.stacks.find(x => x.id === a.p_stack_id);
      if (a.p_shipping_cents == null && k.no_estimate) data = { error: 'shipping_required' };
      else { const sub = k.items.filter(i => i.status !== 'released').reduce((x, i) => x + i.price_cents, 0); const ship = a.p_shipping_cents ?? 500;
        k.status = 'invoiced'; k.items.forEach(i => { if (i.status === 'held') i.status = 'invoiced'; });
        k.order = { status: 'awaiting_payment', total_cents: sub + ship }; data = { ok: true, order_id: 'o-' + k.id, total_cents: sub + ship }; } }
    const byOrder = id => (s.stacks || []).find(k => k.order_id === id);
    if (n === 'mark_order_paid') { const k = byOrder(a.p_order_id); k.stage = 'paid'; k.order.status = 'paid'; k.order.paid_method = a.p_payment_method; data = { ok: true, status: 'paid' }; }
    if (n === 'dealer_cancel_order') { const k = byOrder(a.p_order_id); k.stage = 'cancelled'; k.order.status = 'cancelled'; k.order.end_reason = a.p_reason; data = { ok: true, status: 'cancelled' }; }
    if (n === 'ship_order') { if (String(a.p_tracking || '').length < 4) data = { error: 'missing_tracking' };
      else { const k = byOrder(a.p_order_id); k.stage = 'shipped'; Object.assign(k.order, { status: 'shipped', carrier: a.p_carrier, tracking_number: a.p_tracking }); data = { ok: true, status: 'shipped' }; } }
    if (n === 'set_order_ship_photo') { const k = byOrder(a.p_order_id); k.order.has_ship_photo = true; k.order.photo_path = a.p_path; data = { ok: true, has_ship_photo: true }; }
    if (n === 'stack_claim_on_x') {
      const h = String(a.p_x_handle || '').trim().replace(/^@/, '');
      if (!/^[A-Za-z0-9_]{1,15}$/.test(h)) data = { error: 'bad_x_handle' };
      else if (h.toLowerCase() === 'dealer_x') data = { error: 'own_handle' };
      else { const linked = h.toLowerCase() === 'fan_f'; const id = 'kx' + ((s.stacks || []).length + 1);
        (s.stacks ||= []).push({ id, status: 'open', stage: 'open', buyer_name: '@' + h, buyer_contact: '@' + h + ' on X', buyer_x_handle: h,
          buyer_linked: linked, claim_url: linked ? null : '/k/abcd1234efgh5678', x_claims: a.p_listing_ids.length,
          event: { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'] },
          items: a.p_listing_ids.map((x, j) => ({ id: id + 'i' + j, status: 'held', source: 'x_claim', price_cents: 1000, card: { title: 'Card ' + x } })) });
        data = { ok: true, stack_id: id, buyer_linked: linked, claim_url: linked ? null : '/k/abcd1234efgh5678', x_handle: h, claimed: a.p_listing_ids, skipped: [] }; }
    }
    if (n === 'send_stack_invoice' && (s.stacks || []).find(x => x.id === a.p_stack_id)?.buyer_linked === false) { put(s); return Promise.resolve({ data: { error: 'buyer_not_linked', claim_url: '/k/abcd1234efgh5678' }, error: null }); }
    if (n === 'stack_event_host_report') data = s.hostReport || { error: 'not_allowed' };
    if (n === 'x_import_upload') { (s.xImports ||= []).push(a); data = { ok: true, import: { id: a.p_import_id, source: 'upload', status: 'received',
      image_count: a.p_images.length, permalink: a.p_permalink, created_at: new Date().toISOString() } }; }
    if (n === 'ig_my_imports') data = { ok: true, imports: (s.xImports || []).map(x => ({ id: x.p_import_id, source: 'upload', status: 'received',
      image_count: x.p_images.length, permalink: x.p_permalink ? 'https://x.com/dealer_x/status/' + x.p_permalink.match(/status\\/([0-9]+)/)[1] : null,
      created_at: new Date().toISOString() })),
      limits: { max_images: 10, daily_images: 100, images_today: 0, daily_imports: 20, imports_today: 0 }, list_when_ready_available: false };
    if (n === 'list_stack_events') data = { events: s.events.map(e => pub(s, e)), platform_owner: true };
    if (n === 'stack_event_save') {
      const p = a.p;
      if (p.id) { const e = s.events.find(x => x.id === p.id); Object.assign(e, p.status ? { status: p.status, phase: p.status === 'ended' ? 'ended' : e.phase } : p,
          p.hashtags ? { hashtags: String(p.hashtags).split(/[\\s,]+/).map(h => h.replace(/^#/, '').toLowerCase()).filter(Boolean) } : {}); data = { ok: true, event: pub(s, e) }; }
      else {
        const tags = String(p.hashtags).split(/[\\s,]+/).map(h => h.replace(/^#/, '').toLowerCase()).filter(Boolean);
        if (s.events.some(e => e.hashtags.some(h => tags.includes(h)))) data = { error: 'hashtag_overlap', hashtag: tags[0], event: 'old-sale' };
        else { const e = { id: 'ev' + (s.events.length + 1), slug: p.slug || tags[0], name: p.name, hashtags: tags, starts_at: p.starts_at, ends_at: p.ends_at,
          grace_hours: Number(p.grace_hours), status: 'draft', phase: 'upcoming', raffle_note: p.raffle_note || null, default_rules: p.default_rules,
          host: p.host_handle ? { handle: p.host_handle, display_name: p.host_handle } : null };
          s.events.push(e); data = { ok: true, event: pub(s, e) }; }
      }
    }
    put(s);
    return Promise.resolve({ data, error: null });
  };
  return c; }; })();`;

async function setup({ url = '/app.html', xe = null, admin = false } = {}) {
  const ctx = await browser.newContext({ ...devices[deviceName], serviceWorkers: 'block' });
  const today = new Date().toLocaleDateString('en-CA');
  await ctx.addInitScript(([today, xe]) => {
    localStorage.setItem('smExited:tester', 'show_a|' + today); window.confirm = () => true;
    localStorage.setItem('xListingsTest', '1');
    if (xe && !localStorage.getItem('__xe')) localStorage.setItem('__xe', JSON.stringify(xe));
  }, [today, xe]);
  await ctx.route(BASE + '/**', r => {
    let p = decodeURIComponent(new URL(r.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile()) r.fulfill({ path: f });
    else r.fulfill({ status: 404, body: '' });
  });
  await ctx.route('**/.netlify/functions/**', r => {
    if (r.request().url().includes('x-stack-admin')) {
      const b = JSON.parse(r.request().postData() || '{}'); xcCalls.push(b.action);
      const ran = xcCalls.includes('collect');
      const runs = ran ? [{ started_at: new Date().toISOString(), trigger: 'manual', posts_read: 3, imported: 2, thread_imports: 1, stopped: null }] : [];
      const body = b.action === 'collect' ? { ok: true, summary: { posts_read: 3, imported: 2 } }
        : { enabled: true, bearer_set: true, budget_cents: 500, today: { post_reads: ran ? 3 : 0, cost_cents: ran ? 2 : 0 },
            runs, sales: [{ name: 'THF Stack 26', sellers: 3, sellers_reading: 2, threads: 1, imports: 2 }] };
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    }
    if (r.request().url().includes('x-connect')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, url: 'https://x.com/i/oauth2/authorize?s=1' }) });
    r.fulfill({ contentType: 'application/json', body: '{}' });
  });
  await ctx.route('https://x.com/**', r => r.fulfill({ contentType: 'text/html', body: '<h1>X</h1>' }));
  await ctx.route('**/supabase-js@2*', r => r.fulfill({ contentType: 'application/javascript', body: mock + extra }));
  await ctx.route('https://fonts.**', r => r.fulfill({ body: '' }));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + url); await wait(400);
  await page.evaluate(admin => {
    const S = window.__srv;
    S.inventory.forEach(r => { if (r.status !== 'Sold') r.listing_status = 'active'; });
    S.stack_event_listings = [];
    if (admin) { S.admins = [{ id: 'u1' }]; S.platform_admins = [{ id: 'u1' }]; S.shows = []; authRoleSelected = 'admin';
      document.getElementById('authAdminEmail').value = 't@x.com'; document.getElementById('authAdminPass').value = 'password1'; }
    else { document.getElementById('authEmail').value = 't@x.com'; document.getElementById('authPassword').value = 'password1'; }
    localStorage.setItem('__srv', JSON.stringify(S));
  }, admin);
  await page.evaluate(() => submitAuth()); await wait(2500);
  return { ctx, page, errors };
}
const xcCalls = [];
const xe = (s) => (s.page).evaluate(() => JSON.parse(localStorage.getItem('__xe')));
const small = (page, sel) => page.$$eval(sel, els => els.filter(e => e.offsetParent && getComputedStyle(e).visibility !== 'hidden')
  .filter(e => e.getBoundingClientRect().height < 43.5).map(e => (e.getAttribute('aria-label') || e.textContent || e.name || '').trim().slice(0, 30)));
const noSide = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

// ── Platform owner: create, publish, copy link ──
{
  const s = await setup({ admin: true, xe: { acc: null, rules: null, events: [{ id: 'ev0', slug: 'old-sale', name: 'Old', hashtags: ['oldtag'],
    starts_at: new Date(Date.now() - 9e8).toISOString(), ends_at: new Date(Date.now() - 8e8).toISOString(), status: 'ended', phase: 'ended' }], members: {}, cards: {} } });
  const { page } = s;
  check('owner: Stack sales tab shown (switch on)', await page.isVisible('#adminTabStacks'));
  await page.click('#adminTabStacks'); await wait(400);
  check('owner: list shows existing sales', /Old/.test(await page.textContent('#xeAdminList')) && /Ended/.test(await page.textContent('#xeAdminList')));
  await page.waitForSelector('#xcAdminBox .xc-head', { timeout: 4000 }).catch(() => {});
  let xc = (await page.textContent('#xcAdminBox')).replace(/\s+/g, ' ');
  check('owner: "Reading posts from X": budget, no runs yet, the live sale', /Reading posts from X/.test(xc) && /Today: \$0\.00 of \$5\.00/.test(xc)
    && /No runs yet/.test(xc) && /THF Stack 26 · 2 of 3 sellers read so far · 1 thread followed · 2 posts imported/.test(xc), xc);
  await page.click('#xcRunBtn'); await wait(700);
  xc = (await page.textContent('#xcAdminBox')).replace(/\s+/g, ' ');
  check('owner: Check X now runs the collector, then shows the run', xcCalls.includes('collect') && /3 posts read, 2 imported \(1 from threads\)/.test(xc)
    && /Today: \$0\.02/.test(xc), xc);
  check('owner: X box button 44px', (await small(page, '#xcAdminBox .btn')).length === 0);
  await page.click('text=+ New stack sale'); await wait(300);
  await page.fill('#xeEditForm [name=name]', 'THF Stack 26');
  await page.fill('#xeEditForm [name=hashtags]', '#oldtag');
  await page.fill('#xeEditForm [name=starts_at]', '2030-12-12T10:00');
  await page.fill('#xeEditForm [name=ends_at]', '2030-12-13T21:00');
  await page.fill('#xeEditForm [name=host_handle]', 'chuy');
  await page.fill('#xeEditForm [name=raffle_note]', 'Raffle on the host\'s X.');
  await page.click('#xeEditSave'); await wait(400);
  check('owner: hashtag already used → plain error', /#oldtag is already used by \/e\/old-sale/.test(await page.textContent('#xeEditErr')));
  await page.fill('#xeEditForm [name=hashtags]', '#THFstack26, #THFstacks');
  await page.fill('#xeEditForm [name=claim_word]', 'Sold!');
  await page.click('#xeEditSave'); await wait(300);
  check('owner: claim word checked in the form', /claim word/.test(await page.textContent('#xeEditErr')));
  await page.fill('#xeEditForm [name=claim_word]', 'sold');
  check('owner: form controls 44px', (await small(page, '#xeEditOverlay .btn, #xeEditOverlay .show-input, #xeEditOverlay .modal-close')).length === 0,
    JSON.stringify(await small(page, '#xeEditOverlay .btn, #xeEditOverlay .show-input, #xeEditOverlay .modal-close')));
  await page.click('#xeEditSave'); await wait(600);
  const saved = (await xe(s)).events.find(e => e.slug === 'thfstack26');
  const call = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'stack_event_save').pop().payload.p);
  check('owner: saved as a draft with hashtags, host, rules, ISO times', saved && saved.status === 'draft' && call.host_handle === 'chuy'
    && call.default_rules.claim_word === 'sold' && call.default_rules.pay_within_hours === 48 && /Z$/.test(call.starts_at), JSON.stringify(call));
  check('owner: draft row has Publish, no join link', /Draft/.test(await page.textContent('.xe-admin-row[data-slug="thfstack26"]'))
    && await page.isVisible('.xe-admin-row[data-slug="thfstack26"] >> text=Publish') && !(await page.isVisible('.xe-admin-row[data-slug="thfstack26"] >> text=Copy join link')));
  await page.click('.xe-admin-row[data-slug="thfstack26"] >> text=Publish'); await wait(600);
  check('owner: publish → live', (await xe(s)).events.find(e => e.slug === 'thfstack26').status === 'live');
  await ctx_clip(page);
  await page.click('.xe-admin-row[data-slug="thfstack26"] >> text=Copy join link'); await wait(300);
  const clip = await page.evaluate(() => window.__clip || '');
  check('owner: join link copied', clip === BASE + '/app.html?join_event=thfstack26', clip);
  check('owner: page link goes to /e/<slug>', (await page.getAttribute('.xe-admin-row[data-slug="thfstack26"] a', 'href')).endsWith('/e/thfstack26'));
  check('owner: admin rows 44px, no sideways scroll', (await small(page, '.xe-admin-row .btn')).length === 0 && await noSide(page));
  await page.evaluate(() => { localStorage.setItem('xListingsTest', '0'); checkPlatformAdmin(); }); await wait(400);
  check('owner: switch off → no tab', !(await page.isVisible('#adminTabStacks')));
  check('owner: no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
async function ctx_clip(page) {
  await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__clip = t; return Promise.resolve(); } } }); });
}

// ── Seller: join link → connect X → back → join with the host's rules → add cards → leave ──
const live = { id: 'ev1', slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], starts_at: new Date(Date.now() - 36e5).toISOString(),
  ends_at: new Date(Date.now() + 864e5).toISOString(), status: 'live', phase: 'live', raffle_note: 'Raffle on the host\'s X.',
  default_rules: { claim_word: 'sold', accepts_offers: true, pay_within_hours: 48 }, host: { handle: 'chuy', display_name: 'Chuy' } };
{
  const s = await setup({ url: '/app.html?join_event=THFstack26', xe: { acc: null, rules: null, events: [live], members: {}, cards: {} } });
  const { page } = s;
  check('join link: removed from the URL', !/join_event/.test(page.url()));
  await page.waitForSelector('#xeJoinOverlay.open', { timeout: 5000 }).catch(() => {});
  let txt = (await page.textContent('#xeJoinOverlay')).replace(/\s+/g, ' ');
  check('join dialog opens after sign-in: name, tag, host, steps', /Join THF Stack 26/.test(txt) && /#thfstack26/.test(txt) && /Host Chuy/.test(txt)
    && /1\. Connect X/.test(txt) && /2\. Set your house rules/.test(txt) && /From the host: Raffle/.test(txt), txt);
  check('join dialog: suggested rules shown, Join disabled until X is connected', /Claim a card with "sold"/.test(txt) && await page.isDisabled('#xeJoinBtn'));
  check('join dialog: controls 44px, no sideways scroll', (await small(page, '#xeJoinOverlay .btn, #xeJoinOverlay .modal-close, #xeJoinOverlay .ig-link')).length === 0 && await noSide(page),
    JSON.stringify(await small(page, '#xeJoinOverlay .btn, #xeJoinOverlay .modal-close, #xeJoinOverlay .ig-link')));
  await page.click('#xeJoinOverlay button:has-text("Connect X")');
  await page.waitForURL(/x\.com/);
  check('Connect X from the dialog goes to X and remembers the sale', /x\.com/.test(page.url()));
  // back from X: the account is linked
  await page.goto(BASE + '/manifest.webmanifest');
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('__xe')); s.acc = { username: 'dealer_x' }; localStorage.setItem('__xe', JSON.stringify(s)); });
  await page.goto(BASE + '/app.html?x_link=ok'); await wait(400);
  // the seller's session is restored on load (no sign-in again)
  await page.waitForSelector('#xeJoinOverlay.open', { timeout: 6000 }).catch(() => {});
  txt = (await page.textContent('#xeJoinOverlay')).replace(/\s+/g, ' ');
  check('back from X: join dialog reopens, X connected', /Connected · @dealer_x/.test(txt) && !(await page.isDisabled('#xeJoinBtn'))
    && /Use these rules and join/.test(await page.textContent('#xeJoinBtn')), txt);
  await page.click('#xeJoinBtn'); await wait(800);
  const st = await xe(s);
  const jc = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'stack_event_join').pop().payload);
  check('joined with the host\'s rules', st.members.thfstack26.u1 === 'joined' && jc.p_use_event_rules === true && st.rules.claim_word === 'sold'
    && !(await page.evaluate(() => localStorage.getItem('xsJoinPending'))));
  await page.evaluate(() => openProfile()); await wait(800);
  let prof = (await page.textContent('#xeProfileEvents')).replace(/\s+/g, ' ');
  check('Profile: the sale with "You\'re in" and Add cards / Leave', /THF Stack 26/.test(prof) && /You're in · 0 cards/.test(prof)
    && await page.isVisible('#xeProfileEvents >> text=Add cards') && await page.isVisible('#xeProfileEvents >> text=Leave'), prof);
  await page.click('#xeProfileEvents >> text=Add cards'); await wait(500);
  const boxes = await page.locator('#xeAddList input[type=checkbox]').count();
  check('Add cards: only listed, unsold cards', boxes === 2, String(boxes));
  await page.fill('#xeAddSearch', 'crews');
  check('Add cards: search narrows the list', (await page.locator('#xeAddList .xe-card:visible').count()) === 1);
  await page.check('#xeAddList input[value=c1]');
  await page.click('#xeAddSave'); await wait(800);
  check('Add cards: saved through stack_event_add_listings', (await xe(s)).cards.thfstack26.join() === 'c1');
  await page.evaluate(() => openProfile()); await wait(600);
  check('Profile: card count updated', /You're in · 1 card in the sale/.test(await page.textContent('#xeProfileEvents')));
  check('Profile: sale page link', (await page.getAttribute('#xeProfileEvents a.xe-link', 'href')).endsWith('/e/thfstack26'));
  await page.click('#xeProfileEvents >> text=Leave'); await wait(800);
  check('Leave: left, cards off the sale, Join offered again', (await xe(s)).members.thfstack26.u1 === 'left'
    && await page.isVisible('#xeProfileEvents >> text=Join'));
  check('seller: profile list 44px', (await small(page, '#xeProfileEvents .btn, #xeProfileEvents .xe-link')).length === 0);
  check('seller: no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
// ── Seller with own rules joins straight from Profile; switch off hides everything ──
{
  const s = await setup({ xe: { acc: { username: 'dealer_x' }, rules: { claim_word: 'take', accepts_offers: false }, events: [live], members: {}, cards: {} } });
  const { page } = s;
  await page.evaluate(() => openProfile()); await wait(800);
  await page.click('#xeProfileEvents >> text=Join'); await wait(600);
  const txt = (await page.textContent('#xeJoinOverlay')).replace(/\s+/g, ' ');
  check('own rules: "Check your house rules" with their lines, plain Join', /Check your house rules/.test(txt) && /Claim a card with "take"/.test(txt)
    && /No offers/.test(txt) && (await page.textContent('#xeJoinBtn')).trim() === 'Join the sale');
  await page.click('#xeJoinBtn'); await wait(600);
  const jc = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'stack_event_join').pop().payload);
  check('own rules: joined without replacing them', jc.p_use_event_rules === false && (await xe(s)).rules.claim_word === 'take');
  await page.evaluate(() => { localStorage.setItem('xListingsTest', '0'); closeProfile(); openProfile(); }); await wait(500);
  check('switch off: no X section, no stack sales', !(await page.isVisible('#xsProfileSection')) && !(await page.isVisible('#xeProfileEvents')));
  check('no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
// ── Seller dashboard: live sale card on Home, #tag chips in Inventory ──
{
  const soon = { ...live, id: 'ev2', slug: 'nextstack', name: 'Next Stack', hashtags: ['nextstack'], starts_at: new Date(Date.now() + 2 * 864e5).toISOString(),
    ends_at: new Date(Date.now() + 3 * 864e5).toISOString(), phase: 'upcoming' };
  const done = { ...live, id: 'ev3', slug: 'oldstack', name: 'Old Stack', hashtags: ['oldstack'], starts_at: new Date(Date.now() - 3 * 864e5).toISOString(),
    ends_at: new Date(Date.now() - 864e5).toISOString(), status: 'ended', phase: 'ended' };
  const s = await setup({ xe: { acc: { username: 'dealer_x' }, rules: { claim_word: 'sold' }, events: [live, soon, done],
    members: { thfstack26: { u1: 'joined' }, nextstack: { u1: 'joined' }, oldstack: { u1: 'joined' } },
    cards: { thfstack26: ['c1'], nextstack: ['c2'], oldstack: ['c2'] } } });
  const { page } = s;
  await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(900);
  await page.waitForSelector('#xeHomeSale .xe-home-sale', { timeout: 5000 }).catch(() => {});
  const txt = ((await page.textContent('#xeHomeSale').catch(() => '')) || '').replace(/\s+/g, ' ');
  check('Home: card for the live joined sale', await page.isVisible('#xeHomeSale') && /Live now · Ends in 23h/.test(txt) && /THF Stack 26/.test(txt)
    && /#thfstack26/.test(txt) && /Hosted by Chuy/.test(txt) && /1 card of yours in the sale/.test(txt), txt);
  check('Home: upcoming and ended sales get no card', (await page.locator('#xeHomeSale .xe-home-sale').count()) === 1 && !/Next Stack|Old Stack/.test(txt));
  check('Home: card sits right under the next show card', await page.evaluate(() => document.getElementById('ss2NextShow').nextElementSibling.id === 'xeHomeSale'));
  check('Home: sale page link', (await page.getAttribute('#xeHomeSale a', 'href')).endsWith('/e/thfstack26'));
  check('Home: buttons 44px, no sideways scroll', (await small(page, '#xeHomeSale .btn')).length === 0 && await noSide(page),
    JSON.stringify(await small(page, '#xeHomeSale .btn')));
  await page.click('#xeHomeSale button:has-text("Add cards")'); await wait(600);
  check('Home: Add cards opens the dialog with the card ticked', await page.isVisible('#xeAddOverlay.open') && await page.isChecked('#xeAddList input[value=c1]'));
  await page.check('#xeAddList input[value=c2]'); await page.click('#xeAddSave'); await wait(900);
  check('Home: count updates after adding', /2 cards of yours in the sale/.test(await page.textContent('#xeHomeSale')));
  await page.evaluate(() => { location.hash = '#/s/inventory'; }); await wait(900);
  const chipsOf = id => page.evaluate(id => { const i = inventory.findIndex(c => c._dbId === id);
    return [...(document.querySelectorAll(`#inv-row-${i} .xe-chip-tag`) || [])].map(e => e.textContent); }, id);
  const c1 = await chipsOf('c1'), c2 = await chipsOf('c2');
  check('Inventory: #tag chip on a card in the live sale', c1.join() === '#thfstack26', JSON.stringify(c1));
  check('Inventory: chips for live and upcoming sales, none for an ended one', c2.join() === '#thfstack26,#nextstack', JSON.stringify(c2));
  const others = await page.evaluate(() => inventory.filter(c => !['c1', 'c2'].includes(c._dbId)).map(c => inventory.indexOf(c))
    .some(i => document.querySelector(`#inv-row-${i} .xe-chip-tag`)));
  check('Inventory: no chip on cards not in a sale', !others);
  check('no sideways scroll on Inventory', await noSide(page));
  await page.evaluate(() => { localStorage.setItem('xListingsTest', '0'); location.hash = '#/s/home'; }); await wait(900);
  check('switch off: no Home card', !(await page.isVisible('#xeHomeSale')));
  check('dashboard: no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
// ── Seller: a post by hand (Phase 3: "From X" on the import screen) ──
{
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAEklEQVR4nGM4oaHxHx9mGBkKAOdkhcFs8Kk4AAAAAElFTkSuQmCC', 'base64');
  const s = await setup({ xe: { acc: { username: 'dealer_x' }, rules: { claim_word: 'take' }, events: [live], members: { thfstack26: { u1: 'joined' } }, cards: {} } });
  const { page } = s;
  await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(900);
  await page.waitForSelector('#xeHomeSale .xe-home-sale', { timeout: 5000 }).catch(() => {});
  const ht = (await page.textContent('#xeHomeSale')).replace(/\s+/g, ' ');
  check('Home sale card: says posts with the tag come in for review', /Your posts with #thfstack26 on X, and your replies in their threads, come in for you to review/.test(ht), ht);
  await page.click('#xeHomeSale button:has-text("Add a post by hand")'); await wait(900);
  let t = (await page.textContent('#igImportRoot')).replace(/\s+/g, ' ');
  check('By hand: the import screen opens on "From X" with the sale picked', await page.evaluate(() => location.hash === '#/s/import/x')
    && /Add cards from an X post/.test(t) && (await page.inputValue('#igiSale')) === 'thfstack26' && /Post text/.test(t), t);
  check('By hand: Instagram / X choice, no "List when ready" for X', await page.isVisible('.igi-from') && (await page.$$('input[name=igiLwr]')).length === 1);
  await page.setInputFiles('.igi-add input[type=file]', [{ name: 'a.png', mimeType: 'image/png', buffer: PNG }]); await wait(300);
  await page.fill('#igiCaption', 'Stack #4 #THFstack26 1. Wemby $8');
  await page.fill('#igiLink', 'https://www.instagram.com/p/abc');
  await page.click('.igi-save'); await wait(300);
  check('By hand: an Instagram link is refused for an X post', /x\.com\/you\/status/.test(await page.textContent('#igImportRoot .igi-err')));
  await page.fill('#igiLink', 'https://twitter.com/dealer_x/status/1800000000000000123?s=20');
  await page.click('.igi-save'); await wait(1800);
  const up = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'x_import_upload').map(l => l.payload));
  check('By hand: saved through x_import_upload with text, link, photo and the sale', up.length === 1 && up[0].p_event_slug === 'thfstack26'
    && /Stack #4/.test(up[0].p_caption) && /status\/1800000000000000123/.test(up[0].p_permalink)
    && up[0].p_images.length === 1 && /\/imports\/[0-9a-f-]+\/0\.(jpg|png)$/.test(up[0].p_images[0].path), JSON.stringify(up));
  await wait(600);
  t = (await page.textContent('#igImportRoot')).replace(/\s+/g, ' ');
  check('By hand: the recent list says "From X" and links to X', /From X · 1 photo/.test(t) && /View on X/.test(t), t);
  check('By hand: the form stays on X with the sale for the next post', /Add cards from an X post/.test(t) && (await page.inputValue('#igiSale')) === 'thfstack26');
  check('By hand: controls 44px, no sideways scroll', (await small(page, '#igImportRoot .igi-from-btn, #igImportRoot .igi-save, #igImportRoot select')).length === 0 && await noSide(page),
    JSON.stringify(await small(page, '#igImportRoot .igi-from-btn, #igImportRoot .igi-save, #igImportRoot select')));
  await page.click('.igi-from-btn:has-text("Instagram")'); await wait(300);
  check('By hand: switching to Instagram puts the Instagram form back', /Add cards from an Instagram post/.test(await page.textContent('#igImportRoot')) && !(await page.isVisible('#igiSale')));
  await page.evaluate(() => openProfile()); await wait(800);
  check('Profile: "Add a post by hand" on a joined sale', await page.isVisible('#xeProfileEvents >> text=Add a post by hand'));
  check('By hand: no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
// ── Seller: Stacks (Take, step 2) ──
{
  const stacks = [{ id: 'st1', status: 'open', buyer_name: 'Bo', buyer_contact: 'bo@example.test', buyer_x_handle: 'Bo_Buys',
      invoice_requested_at: new Date().toISOString(), ship_to: { name: 'Bo B', line1: '1 Main St', city: 'Austin', state: 'TX', postal: '78701' },
      event: { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'] }, rules: { gs_fee_pct: 3 },
      items: [{ id: 'i1', status: 'held', price_cents: 5000, card: { title: 'Wemby Auto', stock_code: 'S-1' } },
              { id: 'i2', status: 'held', price_cents: 500, card: { title: 'Skenes Base' } }] },
    { id: 'st2', status: 'open', buyer_name: 'Cy', buyer_contact: 'cy@example.test', no_estimate: true,
      event: { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'] },
      items: [{ id: 'i3', status: 'held', price_cents: 900, card: { title: 'C Card' } }] }];
  const s = await setup({ xe: { acc: { username: 'dealer_x' }, rules: { claim_word: 'take' }, events: [live], members: { thfstack26: { u1: 'joined' } },
    cards: { thfstack26: ['c1'] }, stacks } });
  const { page } = s;
  const notes = [];
  await page.route('**/.netlify/functions/*-notify-now', r => { notes.push({ url: r.request().url(), body: JSON.parse(r.request().postData() || '{}') }); r.fulfill({ body: '{}' }); });
  await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(900);
  await page.waitForSelector('#xkHomeStacks .xe-home-sale', { timeout: 5000 }).catch(() => {});
  const ht = ((await page.textContent('#xkHomeStacks').catch(() => '')) || '').replace(/\s+/g, ' ');
  check('Stacks: Home card counts buyers, cards and who asked for their total', /2 buyers · 3 cards taken · \$64/.test(ht) && /1 asked for their total/.test(ht), ht);
  check('Stacks: Home card sits under the live sale card', await page.evaluate(() => document.getElementById('xeHomeSale').nextElementSibling.id === 'xkHomeStacks'));
  await page.click('#xkHomeStacks button:has-text("Open stacks")'); await wait(700);
  const pt = (await page.textContent('#xkOverlay')).replace(/\s+/g, ' ');
  check('Stacks: buyer, X handle, contact, cards with codes, asked badge, address', /Bo/.test(pt) && /@Bo_Buys/.test(pt) && /bo@example\.test/.test(pt)
    && /S-1 · Wemby Auto · \$50/.test(pt) && /Asked for total/.test(pt) && /Ship to: Bo B, 1 Main St, Austin, TX 78701/.test(pt), pt);
  check('Stacks: shipping filled from the house rules', (await page.inputValue('#xkShip_st1')) === '5');
  const reply = await page.getAttribute('.xk-stack[data-stack="st1"] a:has-text("Reply on X")', 'href');
  check('Stacks: Reply on X opens a post to the buyer', /x\.com\/intent\/post\?text=/.test(reply) && /@Bo_Buys got it: 2 cards in your stack/.test(decodeURIComponent(reply)), reply);
  check('Stacks: no Reply on X without a buyer handle', (await page.locator('.xk-stack[data-stack="st2"] a:has-text("Reply on X")').count()) === 0);
  await page.click('.xk-stack[data-stack="st2"] button:has-text("Send invoice")'); await wait(500);
  check('Stacks: no shipping rule → asks for shipping', /Enter the shipping/.test(await page.textContent('#xkErr_st2')));
  await page.fill('#xkShip_st2', '4.5'); await page.click('.xk-stack[data-stack="st2"] button:has-text("Send invoice")'); await wait(800);
  const inv2 = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'send_stack_invoice').pop().payload);
  check('Stacks: typed shipping sent in cents', inv2.p_shipping_cents === 450);
  await page.click('.xk-stack[data-stack="st1"] button:has-text("Let it go") >> nth=1'); await wait(800);
  check('Stacks: Let it go releases one card and tells the buyer', (await xe(s)).stacks[0].items[1].status === 'released'
    && notes.some(n => /stack-notify-now/.test(n.url) && n.body.stack_id === 'st1'));
  await page.click('.xk-stack[data-stack="st1"] button:has-text("Send invoice")'); await wait(900);
  const t1 = (await page.textContent('.xk-stack[data-stack="st1"]')).replace(/\s+/g, ' ');
  check('Stacks: Send invoice → invoice sent, the buyer emailed through the order', /Invoice sent/.test(t1) && /\$55 · pay by/.test(t1)
    && notes.some(n => /order-notify-now/.test(n.url) && n.body.order_id === 'o-st1'), t1);
  check('Stacks: controls 44px, no sideways scroll', (await small(page, '#xkOverlay .btn, #xkOverlay .show-input')).length === 0 && await noSide(page),
    JSON.stringify(await small(page, '#xkOverlay .btn, #xkOverlay .show-input')));
  await page.evaluate(() => xkClosePanel()); await page.evaluate(() => { location.hash = '#/s/inventory'; }); await wait(400);
  await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(900);
  check('Stacks: nothing open → no Home card', !(await page.isVisible('#xkHomeStacks')));
  check('Stacks: no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
// ── Claimed on X: the seller records a claim made in an X reply ──
{
  const s = await setup({ xe: { acc: { username: 'dealer_x' }, rules: { claim_word: 'take' }, events: [live], members: { thfstack26: { u1: 'joined' } },
    cards: { thfstack26: ['c1', 'c2'] }, stacks: [] } });
  const { page } = s;
  await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(900);
  await page.waitForSelector('#xeHomeSale button:has-text("Record a claim from X")', { timeout: 5000 }).catch(() => {});
  check('Claim: Home live-sale card has "Record a claim from X"', await page.isVisible('#xeHomeSale button:has-text("Record a claim from X")'));
  await page.evaluate(() => { const c = inventory.find(x => x._dbId === 'c2'); if (c) c.ListingStatus = 'reserved'; });
  await page.click('#xeHomeSale button:has-text("Record a claim from X")'); await wait(700);
  const dt = (await page.textContent('#xkClaimOverlay')).replace(/\s+/g, ' ');
  check('Claim: dialog lists the cards in the sale; a held card is marked taken and can\'t be ticked',
    /Dylan Crews/.test(dt) && /Elly De La Cruz/.test(dt) && /taken/.test(dt) && await page.isDisabled('#xkClaimList input[value="c2"]'), dt.slice(0, 300));
  await page.click('#xkClaimSave'); await wait(300);
  check('Claim: needs a handle', /Type their X handle/.test(await page.textContent('#xkClaimErr')));
  await page.fill('#xkClaimHandle', '@dealer_x'); await page.check('#xkClaimList input[value="c1"]'); await page.click('#xkClaimSave'); await wait(600);
  check('Claim: the seller\'s own handle is refused', /your own X account/.test(await page.textContent('#xkClaimErr')));
  await page.fill('#xkClaimHandle', '@Bo_Buys'); await page.click('#xkClaimSave'); await wait(800);
  const call = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'stack_claim_on_x').pop().payload);
  check('Claim: sends the ticked cards and the handle', JSON.stringify(call.p_listing_ids) === '["c1"]' && call.p_x_handle === '@Bo_Buys', JSON.stringify(call));
  const done = (await page.textContent('#xkClaimOverlay')).replace(/\s+/g, ' ');
  check('Claim: held, with the claim link to reply with', /Held for @Bo_Buys/.test(done) && /1 card is in @Bo_Buys's stack/.test(done)
    && (await page.inputValue('#xkClaimLink')).endsWith('/k/abcd1234efgh5678'), done);
  const href = decodeURIComponent(await page.getAttribute('#xkClaimOverlay a:has-text("Reply on X")', 'href'));
  check('Claim: Reply on X carries the link and the hashtag', /@Bo_Buys got it: 1 card held for you/.test(href) && /\/k\/abcd1234efgh5678/.test(href) && /#thfstack26/.test(href), href);
  check('Claim: the card shows as held in the app', await page.evaluate(() => inventory.find(x => x._dbId === 'c1').ListingStatus === 'reserved'));
  check('Claim: controls 44px, no sideways scroll', (await small(page, '#xkClaimOverlay .btn, #xkClaimOverlay .show-input')).length === 0 && await noSide(page),
    JSON.stringify(await small(page, '#xkClaimOverlay .btn, #xkClaimOverlay .show-input')));
  await page.click('#xkClaimOverlay button:has-text("Record another")'); await wait(700);
  await page.evaluate(() => { const c = inventory.find(x => x._dbId === 'c2'); if (c) c.ListingStatus = 'active'; });
  await page.evaluate(() => xkOpenClaim('thfstack26')); await wait(700);
  await page.fill('#xkClaimHandle', 'fan_f'); await page.check('#xkClaimList input[value="c2"]'); await page.click('#xkClaimSave'); await wait(800);
  const linked = (await page.textContent('#xkClaimOverlay')).replace(/\s+/g, ' ');
  check('Claim: a handle with a connected CardShow account: already theirs, no link', /already theirs/.test(linked) && !(await page.isVisible('#xkClaimLink')), linked);
  await page.evaluate(() => xkCloseClaim()); await wait(200);
  await page.evaluate(() => xkOpenPanel()); await wait(900);
  const pt = (await page.textContent('#xkOverlay')).replace(/\s+/g, ' ');
  check('Claim: Stacks says the unlinked stack waits for the buyer to open their link', /Claimed on X · waiting for @Bo_Buys to open their link/.test(pt), pt.slice(0, 400));
  check('Claim: Stacks has Record a claim from X while a sale is live', await page.isVisible('#xkOverlay button:has-text("Record a claim from X")'));
  const r2 = decodeURIComponent(await page.getAttribute('.xk-stack[data-stack="kx1"] a:has-text("Reply on X")', 'href'));
  check('Claim: the stack\'s Reply on X carries the claim link', /\/k\/abcd1234efgh5678/.test(r2), r2);
  await page.click('.xk-stack[data-stack="kx1"] button:has-text("Send invoice")'); await wait(700);
  check('Claim: Send invoice before they open the link explains why', /haven't opened their claim link/.test(await page.textContent('#xkErr_kx1')));
  check('Claim: no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
// ── Phase 4: B/S/T threads, automatic listing per sale (seller), new thread (owner) ──
{
  const live = { id: 'ev1', slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], kind: 'stack', status: 'live', phase: 'live',
    starts_at: new Date(Date.now() - 3600e3).toISOString(), ends_at: new Date(Date.now() + 864e5).toISOString() };
  const s = await setup({ xe: { acc: { username: 'dealer_x', bst_opt_in: false }, rules: { claim_word: 'take' }, events: [live],
    members: { thfstack26: { u1: 'joined' } }, cards: {}, autoAvail: true } });
  const { page } = s;
  await page.evaluate(() => openProfile()); await wait(900);
  let t = (await page.textContent('#xeProfileEvents')).replace(/\s+/g, ' ');
  check('P4: Profile has B/S/T threads with the opt-in and a thread link box', /B\/S\/T threads/.test(t) && await page.isVisible('#xeBstOptIn')
    && await page.isVisible('#xeThreadLink'), t);
  check('P4: automatic listing toggle on a joined live sale', /List my cards from this sale automatically/.test(t));
  await page.check('.xe-row[data-slug="thfstack26"] .xe-auto input'); await wait(500);
  const al = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'stack_event_set_auto_list').pop().payload);
  check('P4: toggle sends the sale and on', al.p_slug === 'thfstack26' && al.p_on === true);
  await page.check('#xeBstOptIn'); await wait(500);
  check('P4: opt-in saved', (await xe(s)).acc.bst_opt_in === true);
  await page.fill('#xeThreadLink', 'https://x.com/GotdemCards'); await page.click('button:has-text("Add thread")'); await wait(500);
  check('P4: a link that isn\'t a post → plain error', /isn't a link to a post on X/.test(await page.textContent('#xeThreadErr')));
  await page.fill('#xeThreadLink', 'https://x.com/GotdemCards/status/2132088413994074562'); await page.click('button:has-text("Add thread")'); await wait(900);
  t = (await page.textContent('#xeProfileEvents')).replace(/\s+/g, ' ');
  check('P4: the thread shows as a B/S/T thread you\'re in, with its X link, no Join or Add cards',
    /B\/S\/T thread @GotdemCards B\/S\/T thread/.test(t) && /You're in · 0 cards in the thread/.test(t)
    && (await page.getAttribute('.xe-row[data-slug="bst-gotdemcards"] a:has-text("View the thread on X")', 'href')) === 'https://x.com/GotdemCards/status/2132088413994074562'
    && (await page.locator('.xe-row[data-slug="bst-gotdemcards"] button:has-text("Join")').count()) === 0
    && (await page.locator('.xe-row[data-slug="bst-gotdemcards"] button:has-text("Add cards")').count()) === 0, t);
  check('P4: Profile controls 44px, no sideways scroll', (await small(page, '#xeProfileEvents .ig-btn, #xeProfileEvents .igi-input, #xeProfileEvents .xe-auto')).length === 0
    && await noSide(page), JSON.stringify(await small(page, '#xeProfileEvents .ig-btn, #xeProfileEvents .igi-input, #xeProfileEvents .xe-auto')));
  check('P4: no page errors (seller)', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();

  const o = await setup({ admin: true, xe: { acc: null, rules: null, events: [], members: {}, cards: {} } });
  await o.page.click('#adminTabStacks'); await wait(400);
  await o.page.click('text=+ New B/S/T thread'); await wait(300);
  await o.page.fill('#xetLink', 'nope'); await o.page.click('#xetSave'); await wait(400);
  check('P4 owner: a bad thread link → plain error', /isn't a link to a post on X/.test(await o.page.textContent('#xetErr')));
  await o.page.fill('#xetLink', 'https://x.com/GotdemCards/status/2132088413994074562');
  await o.page.fill('#xetName', 'Sunday Cards on Cards'); await o.page.fill('#xetSeries', 'gotdem-sunday');
  await o.page.click('#xetSave'); await wait(700);
  const sv = await o.page.evaluate(() => window.__mockLog.filter(l => l.op === 'x_bst_thread_save').pop().payload.p);
  check('P4 owner: Follow this thread sends link, name and series; the list shows a B/S/T thread row',
    sv.link === 'https://x.com/GotdemCards/status/2132088413994074562' && sv.name === 'Sunday Cards on Cards' && sv.series_key === 'gotdem-sunday'
    && /B\/S\/T thread Sunday Cards on Cards/.test((await o.page.textContent('#xeAdminList')).replace(/\s+/g, ' '))
    && (await o.page.locator('#xeAdminList a:has-text("Thread on X")').count()) === 1);
  check('P4 owner: dialog controls 44px', (await small(o.page, '#xeThreadOverlay .btn, #xeThreadOverlay .igi-input')).length === 0);
  check('P4: no page errors (owner)', o.errors.length === 0, JSON.stringify(o.errors));
  await o.ctx.close();
}

// ── Phase 5: paying, shipping, release, Needs you, host view ──
{
  const live = { id: 'ev1', slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], kind: 'stack', status: 'live', phase: 'live',
    starts_at: new Date(Date.now() - 3600e3).toISOString(), ends_at: new Date(Date.now() + 864e5).toISOString(), host: { handle: 'tester', display_name: 'Tester' } };
  const ev = { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'] };
  const past = new Date(Date.now() - 7200e3).toISOString(), soon = new Date(Date.now() + 864e5).toISOString();
  const stacks = [
    { id: 'p1', status: 'invoiced', stage: 'invoiced', order_id: 'o-p1', buyer_name: 'Bo', buyer_contact: 'bo@example.test', buyer_x_handle: 'Bo_Buys', event: ev,
      ship_to: { name: 'Bo B', line1: '1 Main St', city: 'Austin', state: 'TX', postal: '78701' },
      order: { status: 'awaiting_payment', total_cents: 6000, payment_fee_cents: 180, payment_fee_pct: 3, pay_by: soon,
               buyer_paid_at: past, buyer_paid_how: 'gs', buyer_paid_method: 'Venmo', buyer_paid_cents: 6180 },
      items: [{ id: 'q1', status: 'invoiced', price_cents: 5500, card: { title: 'Wemby Auto' } }] },
    { id: 'p2', status: 'invoiced', stage: 'invoiced', order_id: 'o-p2', buyer_name: 'Cy', buyer_contact: 'cy@example.test', event: ev,
      order: { status: 'awaiting_payment', total_cents: 900, pay_by: past, overdue: true },
      items: [{ id: 'q2', status: 'invoiced', price_cents: 900, card: { title: 'C Card' } }] },
    { id: 'p3', status: 'invoiced', stage: 'paid', order_id: 'o-p3', buyer_name: 'Di', buyer_contact: 'di@example.test', event: ev,
      ship_to: { name: 'Di D', line1: '2 Oak', city: 'Reno', state: 'NV', postal: '89501' },
      order: { status: 'paid', total_cents: 1500 }, items: [{ id: 'q3', status: 'invoiced', price_cents: 1500, card: { title: 'D Card' } }] }];
  const hostReport = { event: { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'] },
    totals: { takes: 7, buyers: 3, paid_stacks: 2, paid_cents: 7000 },
    buyers: [{ name: 'Bo', x_handle: 'Bo_Buys', paid_cents: 5500, cards: 2, paid_stacks: 1 }, { name: 'Cy', paid_cents: 0, cards: 0, paid_stacks: 0, open_stacks: 1 }],
    sellers: [{ handle: 'tester', display_name: 'Tester', takes: 7, stacks: 3, paid_stacks: 2, paid_cents: 7000, shipped: 1 }] };
  const s = await setup({ xe: { acc: { username: 'dealer_x' }, rules: { claim_word: 'take' }, events: [live], members: { thfstack26: { u1: 'joined' } },
    cards: { thfstack26: [] }, stacks, hostReport } });
  const { page } = s;
  const notes = [];
  await page.route('**/.netlify/functions/*-notify-now', r => { notes.push({ url: r.request().url(), body: JSON.parse(r.request().postData() || '{}') }); r.fulfill({ body: '{}' }); });
  await page.evaluate(() => { location.hash = '#/s/home'; }); await wait(900);
  await page.waitForSelector('#xkHomeStacks .xe-home-sale', { timeout: 5000 }).catch(() => {});
  await wait(600);
  const needs = ((await page.textContent('#ss2HomeNeeds').catch(() => '')) || '').replace(/\s+/g, ' ');
  check('P5: Needs you: buyer says they paid, invoice past pay-by', /1 buyer says they paid/.test(needs) && /1 stack invoice is past the pay-by time/.test(needs), needs);
  check('P5: Home Stacks card with nothing open: waiting for payment and to ship', /2 waiting for payment · 1 to ship/.test((await page.textContent('#xkHomeStacks')).replace(/\s+/g, ' ')));
  await page.click('#xkHomeStacks button:has-text("Open stacks")'); await wait(700);
  const r1 = (await page.textContent('.xk-stack[data-stack="p1"]')).replace(/\s+/g, ' ');
  check('P5: the buyer\'s "I paid" shows: amount, app, Goods & Services', /Bo says they paid \$61\.80 with Venmo \(Goods & Services\)/.test(r1)
    && /\$60 \(\$61\.80 with Goods & Services\)/.test(r1), r1);
  check('P5: Paid with is prefilled from what the buyer said', (await page.inputValue('#xkMethod_p1')) === 'Venmo');
  check('P5: no Release on an invoice that isn\'t overdue', (await page.locator('.xk-stack[data-stack="p1"] button:has-text("Release the cards")').count()) === 0);
  await page.click('.xk-stack[data-stack="p1"] button:has-text("Mark paid")'); await wait(800);
  const mp = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'mark_order_paid').pop().payload);
  check('P5: Mark paid sends the order and method; buyer emailed', mp.p_order_id === 'o-p1' && mp.p_payment_method === 'Venmo'
    && notes.some(n => /order-notify-now/.test(n.url) && n.body.order_id === 'o-p1'));
  check('P5: after Mark paid the row asks for tracking', await page.isVisible('#xkTrack_p1'));
  const r2 = (await page.textContent('.xk-stack[data-stack="p2"]')).replace(/\s+/g, ' ');
  check('P5: overdue invoice says so and offers Release the cards', /Past the pay-by time/.test(r2)
    && (await page.locator('.xk-stack[data-stack="p2"] button:has-text("Release the cards")').count()) === 1, r2);
  await page.click('.xk-stack[data-stack="p2"] button:has-text("Release the cards")'); await wait(800);
  const rel = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'dealer_cancel_order').pop().payload);
  check('P5: Release cancels for not paid; row says released', rel.p_reason === 'not_paid'
    && /Released: payment didn't arrive/.test(await page.textContent('.xk-stack[data-stack="p2"]')));
  await page.click('.xk-stack[data-stack="p3"] button:has-text("Mark shipped")'); await wait(400);
  check('P5: Mark shipped needs a tracking number', /Add the tracking number/.test(await page.textContent('#xkErr_p3'))
    && !(await page.evaluate(() => window.__mockLog.some(l => l.op === 'ship_order'))));
  await page.fill('#xkTrack_p3', '9400111899223');
  await page.setInputFiles('#xkPhoto_p3', { name: 'env.jpg', mimeType: 'image/jpeg',
    buffer: Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64') });
  await page.click('.xk-stack[data-stack="p3"] button:has-text("Mark shipped")'); await wait(1200);
  const sh = await page.evaluate(() => window.__mockLog.filter(l => l.op === 'ship_order').pop().payload);
  const ph = await page.evaluate(() => (window.__mockLog.filter(l => l.op === 'set_order_ship_photo').pop() || {}).payload);
  check('P5: shipped with carrier and tracking', sh.p_carrier === 'USPS' && sh.p_tracking === '9400111899223');
  check('P5: package photo goes to the seller\'s own ship folder', ph && /^u1\/ship\/o-p3\/envelope\.jpg$/.test(ph.p_path), JSON.stringify(ph));
  check('P5: shipped row shows tracking and the photo', /tracking 9400111899223 · package photo added/.test((await page.textContent('.xk-stack[data-stack="p3"]')).replace(/\s+/g, ' ')));
  check('P5: controls 44px, no sideways scroll', (await small(page, '#xkOverlay .btn, #xkOverlay .show-input')).length === 0 && await noSide(page),
    JSON.stringify(await small(page, '#xkOverlay .btn, #xkOverlay .show-input')));
  await page.evaluate(() => xkClosePanel());
  await page.evaluate(() => openProfile()); await wait(900);
  check('P5: the host sees Host view on their sale', await page.isVisible('#xeProfileEvents button:has-text("Host view")'));
  await page.click('#xeProfileEvents button:has-text("Host view")'); await wait(700);
  const hv = (await page.textContent('#xeHostOverlay')).replace(/\s+/g, ' ');
  check('P5: host view lists buyers\' paid totals and sellers\' takes', /7 takes · 3 buyers · 2 paid stacks · \$70 paid/.test(hv) && /Bo @Bo_Buys \$5521/.test(hv)
    && /Tester7 2 of 3\$701/.test(hv) && /doesn't run raffles/.test(hv), hv);
  check('P5: host view: no sideways scroll', await noSide(page));
  check('P5: no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
// ── Phase 6: sale ended, deleted X post, after-sale setting ──
{
  const ended = { id: 'ev1', slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], kind: 'stack', status: 'live', phase: 'ended',
    starts_at: new Date(Date.now() - 3 * 864e5).toISOString(), ends_at: new Date(Date.now() - 3600e3).toISOString() };
  const ev = { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], phase: 'ended' };
  const stacks = [{ id: 'e1', status: 'open', stage: 'open', buyer_name: 'Bo', buyer_contact: 'bo@example.test', event: ev,
    items: [{ id: 'z1', status: 'held', price_cents: 1200, taken_at: new Date(Date.now() - 2 * 864e5).toISOString(), card: { title: 'Wemby Auto' } }] }];
  const notices = [{ id: 'nx1', import_id: 'i1', kind: 'post_deleted', source: 'x_hashtag', permalink: 'https://x.com/dealer_x/status/501',
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    cards: [{ id: 'c1', title: 'A One', status: 'Available', listing_status: 'delisted', price: 10 }] }];
  const s = await setup({ xe: { acc: { username: 'dealer_x' }, rules: { claim_word: 'take', shipping_rules: [{ name: 'PWE', max_cards: 3, cents: 100 }] }, events: [ended], members: { thfstack26: { u1: 'joined' } },
    cards: { thfstack26: [] }, stacks, notices } });
  const { page } = s;
  await page.evaluate(() => { localStorage.setItem('xkSeen:' + currentSeller, String(Date.now())); location.hash = '#/s/home'; }); await wait(900);
  await page.evaluate(() => typeof igReviewLoad === 'function' && igReviewLoad()); await wait(600);
  await page.evaluate(() => typeof ss2Refresh === 'function' && ss2Refresh()); await wait(600);
  const needs = ((await page.textContent('#ss2HomeNeeds').catch(() => '')) || '').replace(/\s+/g, ' ');
  check('P6: Needs you: the sale ended and a stack needs an invoice', /The sale ended: 1 stack needs an invoice/.test(needs), needs);
  check('P6: Needs you: the X post was deleted and its listing came down', /Your X post was deleted, so 1 listing was taken down/.test(needs), needs);
  await page.evaluate(() => { location.hash = '#/s/import/review'; }); await wait(1200);
  const rev = ((await page.textContent('#igReviewRoot').catch(() => '')) || '').replace(/\s+/g, ' ');
  check('P6: review screen: "Updates from your X posts", View on X, Re-list', /Updates from your X posts/.test(rev) && /View on X/.test(rev)
    && /Re-list it/.test(rev) && !/Instagram post/.test(rev), rev.slice(0, 300));
  await page.evaluate(() => xsOpenRules()); await wait(700);
  check('P6: rules dialog: "When a sale ends", cards stay for sale by default', await page.isVisible('#xsAfterSale')
    && (await page.inputValue('#xsAfterSale')) === 'keep' && /Only you see this/.test(await page.textContent('#xsRulesForm')));
  check('P6: the after-sale choice isn\'t in what buyers see', !/storefront|off sale/i.test(await page.textContent('#xsPreviewList')));
  await page.selectOption('#xsAfterSale', 'take_down');
  await page.click('#xsRulesSave'); await wait(900);
  const saveErr = await page.textContent('#xsRulesErr').catch(() => '');
  const sa = await page.evaluate(() => (window.__mockLog.filter(l => l.op === 'set_after_sale').pop() || {}).payload);
  check('P6: saving sends set_after_sale take_down', sa && sa.p_value === 'take_down', JSON.stringify(sa) + ' ' + saveErr);
  await page.evaluate(() => xsOpenRules()); await wait(600);
  check('P6: reopened, the dialog shows Come off sale', (await page.inputValue('#xsAfterSale')) === 'take_down');
  check('P6: select 44px, no sideways scroll', (await small(page, '#xsAfterSale')).length === 0 && await noSide(page));
  await page.evaluate(() => xsCloseRules());
  check('P6: no page errors', s.errors.length === 0, JSON.stringify(s.errors));
  await s.ctx.close();
}
await browser.close();
console.log(fails ? `${fails} FAILED (${deviceName})` : `all passed (${deviceName})`);
process.exit(fails ? 1 : 0);
