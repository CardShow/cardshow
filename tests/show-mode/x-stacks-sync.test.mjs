// X stack sales Phase 6: x-stack-source-check.js (X lookup stubbed), the lookup helper, the sale-end step of
// expire-listing-reservations.js and the end-reminder emails.   node x-stacks-sync.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const X = require('../../netlify/lib/x-search.js');
const { runSourceCheck } = require('../../netlify/functions/x-stack-source-check.js')._test;
const { runStackNotices, compose } = require('../../netlify/lib/stack-notices.js');

let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${ok ? '' : extra}`); };
const env = { X_LISTINGS_ENABLED: 'true', X_BEARER_TOKEN: 'bearer-secret', X_DAILY_BUDGET_USD: '5' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const notFound = id => ({ value: id, resource_id: id, title: 'Not Found Error', resource_type: 'tweet',
  type: 'https://api.twitter.com/2/problems/resource-not-found', detail: `Could not find tweet with ids: [${id}].` });
const notAuth = id => ({ value: id, resource_id: id, title: 'Authorization Error', type: 'https://api.twitter.com/2/problems/not-authorized-for-resource' });

// ── lookupPosts ──
let seen = null;
const xFetch = (body, status = 200) => async (url, opts) => { seen = { url, opts }; return json(body, status); };
const r1 = await X.lookupPosts(['501', '502', '503', 'bad', '501'], { bearer: 'b', fetchImpl: xFetch({ data: [{ id: '502', text: 'hi' }], errors: [notFound('501'), notAuth('503')] }) });
check('lookup: one request for every id (bad ids and repeats dropped), the bearer in the header',
  /ids=501%2C502%2C503&/.test(seen.url) && seen.url.startsWith('https://api.x.com/2/tweets?') && seen.opts.headers.Authorization === 'Bearer b', seen && seen.url);
check('lookup: up / deleted / unknown (protected or suspended)', r1.found.join() === '502' && r1.deleted.join() === '501' && r1.unknown.join() === '503', JSON.stringify(r1));
let err = null;
try { await X.lookupPosts(['1'], { bearer: 'b', fetchImpl: xFetch({}, 401) }); } catch (e) { err = e; }
check('lookup: a refused token is an XAuthError', err instanceof X.XAuthError);
err = null;
try { await X.lookupPosts(['1'], { bearer: 'b', fetchImpl: xFetch({}, 429) }); } catch (e) { err = e; }
check('lookup: rate limit is an XRateLimitError', err instanceof X.XRateLimitError);

// ── runSourceCheck ──
function fakeDb({ due, dayCost = 0 }) {
  const st = { deleted: [], checked: [], bumps: [], cost: dayCost };
  return { st, rpc: async (name, args) => {
    if (name === 'x_sync_due_service') return { data: due };
    if (name === 'x_api_bump_service') { st.bumps.push(args); st.cost += Math.ceil((args.p_post_reads || 0) * 0.5); return { data: { cost_cents: st.cost } }; }
    if (name === 'ig_sync_post_deleted_service') { st.deleted.push(args.p_import); return { data: { ok: true, delisted: 2 } }; }
    if (name === 'x_sync_checked_service') { st.checked.push(...args.p_ids); return { data: args.p_ids.length }; }
    return { data: null };
  } };
}
const due = [{ id: 'i1', x_post_id: '501' }, { id: 'i2', x_post_id: '502' }, { id: 'i3', x_post_id: '503' }];
let calls = 0;
const fx = async url => { calls++; return json({ data: [{ id: '502' }], errors: [notFound('501'), notAuth('503')] }); };
let db = fakeDb({ due });
let out = await runSourceCheck({ deps: { env, db, fetchImpl: fx } });
check('deleted post → its listings come down (through the Instagram delete function)', db.st.deleted.join() === 'i1' && out.summary.deleted === 1 && out.summary.delisted === 2, JSON.stringify(out));
check("posts still up are marked checked; the one X couldn't show is left for tomorrow",
  db.st.checked.join() === 'i2' && out.summary.unknown === 1 && out.summary.up === 1);
check("one request, the posts X returned counted in the day's usage", calls === 1 && db.st.bumps.some(b => b.p_post_reads === 1 && b.p_requests === 1));
check('the token never appears in the summary', !JSON.stringify(out).includes('bearer-secret'));

calls = 0;
const many = Array.from({ length: 150 }, (_, i) => ({ id: 'm' + i, x_post_id: String(9000 + i) }));
db = fakeDb({ due: many });
out = await runSourceCheck({ deps: { env, db, fetchImpl: async url => { calls++; const ids = new URL(url).searchParams.get('ids').split(','); return json({ data: ids.map(id => ({ id })) }); } } });
check('150 posts → two requests of at most 100', calls === 2 && db.st.checked.length === 150);

calls = 0;
db = fakeDb({ due, dayCost: 499 });
out = await runSourceCheck({ deps: { env, db, fetchImpl: fx } });
check('at the daily budget: no request, stops with "budget"', calls === 0 && out.summary.stopped === 'budget');

db = fakeDb({ due });
out = await runSourceCheck({ deps: { env, db, fetchImpl: async () => json({}, 401) } });
check('token refused → stops with x_auth, nothing changed', out.summary.stopped === 'x_auth' && !db.st.deleted.length && !db.st.checked.length);

calls = 0;
out = await runSourceCheck({ deps: { env, db: fakeDb({ due: [] }), fetchImpl: fx } });
check('nothing due → no request to X', calls === 0 && out.ok && out.summary.due === 0);
out = await runSourceCheck({ deps: { env: { ...env, X_LISTINGS_ENABLED: 'false' }, db: fakeDb({ due }), fetchImpl: fx } });
check('switch off → skipped', out.skipped === 'X_LISTINGS_ENABLED is not true');
out = await runSourceCheck({ deps: { env: { ...env, X_BEARER_TOKEN: '' }, db: fakeDb({ due }), fetchImpl: fx } });
check('no bearer token → skipped', out.skipped === 'X_BEARER_TOKEN is not set');

// ── expire-listing-reservations runs the sale-end step ──
{
  const Module = require('module');
  const orig = Module._load;
  const rpcs = [];
  Module._load = function (req, ...rest) {
    if (req === '@supabase/supabase-js') return { createClient: () => ({ rpc: async n => { rpcs.push(n); return { data: n === 'stack_events_end_service' ? { events: 1 } : 0 }; } }) };
    return orig.call(this, req, ...rest);
  };
  process.env.SUPABASE_URL = 'http://db.test'; process.env.SUPABASE_SERVICE_KEY = 'svc';
  delete require.cache[require.resolve('../../netlify/functions/expire-listing-reservations.js')];
  const job = require('../../netlify/functions/expire-listing-reservations.js');
  const res = await job.handler();
  Module._load = orig;
  const body = JSON.parse(res.body);
  check('the 5-minute job ends sales before it frees takes', rpcs.indexOf('stack_events_end_service') > -1
    && rpcs.indexOf('stack_events_end_service') < rpcs.indexOf('expire_stacks') && body.sales_ended.events === 1, rpcs.join());
}

// ── End reminders ──
const base = { buyer_name: 'Bo', buyer_x_handle: 'Bo_Buys', held_count: 2, subtotal_cents: 5500, status: 'open',
  event: { id: 'e1', hashtags: ['thfstack26'], ends_at: '2026-12-15T03:00:00Z', grace_hours: 24, url: '/e/thfstack26' },
  dealer: { handle: 'dealer_a', display_name: 'Dealer A' }, items: [] };
const buyerMail = compose({ ...base, kind: 'end_reminder', to: 'buyer' });
check('buyer reminder: the sale ended, how to get the total, held until the end + grace',
  buyerMail.templateEnv === 'LOOPS_HOLD_BUYER_ID' && buyerMail.vars.headline === '#thfstack26 has ended: your stack from Dealer A'
  && buyerMail.vars.message.includes('2 cards · $55') && buyerMail.vars.message.includes('Ask for your total')
  && /Dec 15|Dec 16/.test(buyerMail.vars.message), JSON.stringify(buyerMail));
const due2 = [
  { ...base, notice_id: 'd1', stack_id: 's1', kind: 'end_reminder', to: 'dealer', email: 'a@x.test' },
  { ...base, notice_id: 'd2', stack_id: 's2', buyer_name: 'Fran', buyer_x_handle: null, held_count: 1, subtotal_cents: 900, kind: 'end_reminder', to: 'dealer', email: 'a@x.test' },
  { ...base, notice_id: 'b1', stack_id: 's1', kind: 'end_reminder', to: 'buyer', email: 'bo@x.test' },
  { ...base, notice_id: 'b3', stack_id: 's3', status: 'invoiced', kind: 'end_reminder', to: 'buyer', email: 'zed@x.test' },
];
const sent = []; const sentMail = [];
process.env.LOOPS_API_KEY = 'k'; process.env.LOOPS_HOLD_DEALER_ID = 'tpl-d'; process.env.LOOPS_HOLD_BUYER_ID = 'tpl-b';
const ndb = { rpc: async (n, a) => { if (n === 'stack_notices_due') return { data: due2 }; if (n === 'stack_notice_sent') sent.push(a.p_notice_id); return { data: null }; } };
const nout = await runStackNotices(ndb, { fetchImpl: async (u, o) => { sentMail.push(JSON.parse(o.body)); return new Response('{}'); } });
const dealerMail = sentMail.find(m => m.email === 'a@x.test');
check('seller: one email for the sale listing both buyers waiting', sentMail.filter(m => m.email === 'a@x.test').length === 1
  && dealerMail.dataVariables.headline === '#thfstack26 ended: send 2 invoices'
  && dealerMail.dataVariables.cardList === 'Bo (@Bo_Buys) · 2 cards · $55\nFran · 1 card · $9', JSON.stringify(dealerMail));
check('a stack invoiced since gets no reminder; every notice is marked sent once',
  !sentMail.some(m => m.email === 'zed@x.test') && sent.sort().join() === 'b1,b3,d1,d2' && nout.emailed === 2, JSON.stringify(nout));
check('no em dashes', !JSON.stringify([buyerMail, dealerMail]).includes('—'));

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
