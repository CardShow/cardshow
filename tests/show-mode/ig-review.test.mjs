// Instagram listings Phase 5: "Add & list" in netlify/functions/ig-import-add.js and netlify/lib/ig-auto-list.js
// (automatic listing + summary email). Database calls are stubbed (the SQL is tested in ig-review.test.sh).
//   cd tests/show-mode && node ig-review.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const ADD = require('../../netlify/functions/ig-import-add.js');
const AL = require('../../netlify/lib/ig-auto-list.js');

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

process.env.IG_LISTINGS_ENABLED = 'true';
process.env.SUPABASE_SERVICE_KEY = 'service-key-for-tests';
process.env.SUPABASE_URL = 'https://db.example';
process.env.SUPABASE_ANON_KEY = 'anon';
const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const I1 = '77777777-0000-0000-0000-000000000001';
const I2 = '77777777-0000-0000-0000-000000000002';
const I3 = '77777777-0000-0000-0000-000000000003';
const INV1 = '88888888-0000-0000-0000-000000000001';
const INV2 = '88888888-0000-0000-0000-000000000002';
const IMP = '99999999-0000-0000-0000-000000000001';

// A fake Supabase client: rpc results by function name, a table of items, a storage stub for the photo copy.
function fakeDb(results = {}, items = []) {
  const calls = [];
  return {
    calls,
    auth: { getUser: async (t) => t === 'good' ? { data: { user: { id: A } }, error: null } : { data: null, error: { message: 'bad' } } },
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      const r = results[fn];
      if (typeof r === 'function') return r(args);
      return r && r.error && r.isError ? { data: null, error: r.error } : { data: r === undefined ? null : r, error: null };
    },
    from: () => ({ select: () => ({ eq: async () => ({ data: items, error: null }) }) }),
    storage: { from: () => ({ download: async () => ({ data: null, error: { message: 'none' } }), upload: async () => ({ error: null }), remove: async () => ({ error: null }) }) },
  };
}
const post = (body, token = 'good') => ({ httpMethod: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const addResult = { added: [{ item_id: I1, inventory_id: INV1 }, { item_id: I2, inventory_id: INV2 }], duplicates: [{ item_id: I3, inventory_id: 'dup' }], skipped: [] };

// 1. Add & list
{
  const user = fakeDb({ ig_import_add_items: addResult,
    ig_import_list_items: { ok: true, listed: [{ item_id: I1, inventory_id: INV1 }], not_listed: [{ item_id: I2, inventory_id: INV2, reason: 'no_price' }] } });
  const svc = fakeDb({ listing_photos_due: { add: [], remove: [] } });
  const res = await ADD._test.handle(post({ item_ids: [I1, I2, I3], list: true }), { db: svc, userDb: () => user, base: 'x', env: { MARKETPLACE_ENABLED: 'true' } });
  const b = JSON.parse(res.body);
  ok('01 list: true lists the added cards and the duplicate, as the dealer',
    res.statusCode === 200 && user.calls[1].fn === 'ig_import_list_items' && user.calls[1].args.p_item_ids.join() === [I1, I2, I3].join());
  ok('02 the result says which listed and why the others didn\'t ("No price yet")',
    b.list.listed.length === 1 && b.list.not_listed[0].why === 'No price yet');
  ok('03 the listed card\'s photo is sent to the buyer site (service client, only that card)',
    svc.calls.some(c => c.fn === 'listing_photos_due' && c.args.p_ids.join() === INV1));
}
{
  const user = fakeDb({ ig_import_add_items: addResult });
  const res = await ADD._test.handle(post({ item_ids: [I1], list: true }), { db: fakeDb(), userDb: () => user, base: 'x', env: {} });
  const b = JSON.parse(res.body);
  ok('04 marketplace off: cards stay in inventory with a plain message, nothing listed',
    b.list.error === 'marketplace_off' && /ready to list when the marketplace opens/.test(b.list.message)
    && !user.calls.some(c => c.fn === 'ig_import_list_items'));
}
{
  const user = fakeDb({ ig_import_add_items: { added: [{ item_id: I1, inventory_id: INV1 }], duplicates: [], skipped: [], gtcr_check_ids: [INV1] } });
  const res = await ADD._test.handle(post({ item_ids: [I1], list: true }), { db: fakeDb(), userDb: () => user, base: 'x',
    env: { MARKETPLACE_ENABLED: 'true' }, fetchImpl: async () => ({ json: async () => ({ success: true, matched: true, card_status: 'REPORTED_STOLEN' }) }) });
  const b = JSON.parse(res.body);
  ok('05 a card with a stolen report is never listed', b.added[0].flagged === true && !user.calls.some(c => c.fn === 'ig_import_list_items'));
}
{
  const user = fakeDb({ ig_import_add_items: addResult });
  const res = await ADD._test.handle(post({ item_ids: [I1] }), { db: fakeDb(), userDb: () => user, base: 'x', env: { MARKETPLACE_ENABLED: 'true' } });
  ok('06 "Add to inventory only" (no list flag) lists nothing', !('list' in JSON.parse(res.body)) && user.calls.length === 1);
}
{
  const user = fakeDb({ ig_import_list_items: { isError: true, error: { message: 'Could not find the function public.ig_import_list_items', code: 'PGRST202' } } });
  const r = await AL.listItems({ db: user, itemIds: [I1] });
  ok('07 before the migration: "still being set up"', r.error === 'not_set_up');
}

// 2. Which items may list with no review
ok('08 eligible: matched, own caption price; not: needs a look, lot price, no price, graded without a cert',
  AL.autoEligible({ status: 'pending', price_source: 'caption_card', price_cents: 5000 })
  && AL.autoEligible({ status: 'pending', price_source: 'caption_card', price_cents: 5000, grader: 'PSA', cert_number: '123' })
  && !AL.autoEligible({ status: 'needs_look', price_source: 'caption_card', price_cents: 5000 })
  && !AL.autoEligible({ status: 'pending', price_source: 'caption_lot', price_cents: null })
  && !AL.autoEligible({ status: 'pending', price_source: 'none', price_cents: null })
  && !AL.autoEligible({ status: 'pending', price_source: 'caption_card', price_cents: 5000, grader: 'PSA', cert_number: '' }));

// 3. Automatic listing
const items = [
  { id: I1, status: 'pending', price_source: 'caption_card', price_cents: 5000 },
  { id: I2, status: 'needs_look', price_source: 'caption_card', price_cents: 5000 },
  { id: I3, status: 'pending', price_source: 'none', price_cents: null },
];
const ENV = { IG_AUTO_LIST_ENABLED: 'true', MARKETPLACE_ENABLED: 'true', LOOPS_API_KEY: 'k', LOOPS_HOLD_DEALER_ID: 'tid' };
const quiet = { log() {}, warn() {} };
{
  const db = fakeDb();
  const r = await AL.autoList(db, { id: IMP, seller_id: A }, { env: {}, log: quiet });
  const r2 = await AL.autoList(db, { id: IMP, seller_id: A }, { env: { IG_AUTO_LIST_ENABLED: 'true' }, log: quiet });
  ok('09 switched off (or marketplace off): nothing happens', r.skipped === 'off' && r2.skipped === 'off' && db.calls.length === 0);
}
{
  const db = fakeDb({ ig_import_auto_list_ok_service: false }, items);
  const r = await AL.autoList(db, { id: IMP, seller_id: A }, { env: ENV, log: quiet });
  ok('10 dealer not in the pilot / upload without "List when ready": nothing added', r.skipped === 'not_allowed');
}
{
  let added = null; const mails = [];
  const db = fakeDb({ ig_import_auto_list_ok_service: true,
    ig_import_list_items: { listed: [{ item_id: I1, inventory_id: INV1 }], not_listed: [] },
    listing_photos_due: { add: [], remove: [] },
    ig_import_summary_claim_service: { import_id: IMP, email: 'a@example.com', listed: 1, need_look: 2, added_not_listed: 0, permalink: 'https://www.instagram.com/p/x/' } }, items);
  const r = await AL.autoList(db, { id: IMP, seller_id: A }, { env: ENV, log: quiet,
    addItems: async (o) => { added = o; return { added: [{ item_id: I1, inventory_id: INV1 }], duplicates: [], skipped: [] }; },
    fetchImpl: async (url, init) => { mails.push({ url, body: JSON.parse(init.body) }); return { ok: true }; } });
  ok('11 only the ready card is added, as the service role, GTCR trigger instagram', added.itemIds.join() === I1 && added.rpcDb === db
    && added.ownerId === A && added.trigger === 'instagram');
  ok('12 then listed (decided automatically) and the result counts it', r.listed === 1 && db.calls.some(c => c.fn === 'ig_import_list_items'));
  ok('13 one summary email: counts, link to the review inbox, Hold - Dealer template',
    mails.length === 1 && mails[0].body.transactionalId === 'tid' && mails[0].body.email === 'a@example.com'
    && mails[0].body.dataVariables.headline === '1 card listed from your Instagram post'
    && /2 cards need a look/.test(mails[0].body.dataVariables.message)
    && mails[0].body.dataVariables.actionUrl.endsWith('/app#/s/market/imports') && r.email.sent);
}
{
  const db = fakeDb({ ig_import_summary_claim_service: null });
  const m = await AL.sendSummary(db, IMP, { env: ENV, log: quiet, fetchImpl: async () => { throw new Error('should not send'); } });
  ok('14 already sent: no second email', m.reason === 'already_sent');
}
{
  const db = fakeDb({ ig_import_summary_claim_service: { import_id: IMP, email: 'a@example.com', listed: 2 } });
  const m = await AL.sendSummary(db, IMP, { env: ENV, log: quiet, fetchImpl: async () => ({ ok: false, status: 500 }) });
  ok('15 Loops fails: the claim is released', m.reason === 'send_failed' && db.calls.some(c => c.fn === 'ig_import_summary_release_service'));
}
{
  const db = fakeDb({ ig_import_summary_claim_service: { import_id: IMP, email: 'a@example.com', listed: 1 } });
  const m = await AL.sendSummary(db, IMP, { env: { ...ENV, LOOPS_HOLD_DEALER_ID: '' }, log: quiet, fetchImpl: async () => { throw new Error('should not send'); } });
  ok('15b Loops not set up: the post\'s one email is not used up', m.reason === 'not_set_up'
    && !db.calls.some(c => c.fn === 'ig_import_summary_claim_service'));
}
{
  const db = fakeDb({ ig_import_summary_claim_service: { import_id: IMP, email: null, listed: 1 } });
  const m = await AL.sendSummary(db, IMP, { env: ENV, log: quiet, fetchImpl: async () => { throw new Error('should not send'); } });
  ok('15c dealer has no email: the claim is released', m.reason === 'no_email' && db.calls.some(c => c.fn === 'ig_import_summary_release_service'));
}
{
  const db = fakeDb({ ig_import_auto_list_ok_service: true }, [items[1], items[2]]);
  let called = false;
  const r = await AL.autoList(db, { id: IMP, seller_id: A }, { env: ENV, log: quiet, addItems: async () => { called = true; return {}; } });
  ok('16 nothing clearly ready: everything stays in review, no email', r.skipped === 'nothing_ready' && !called
    && !db.calls.some(c => c.fn === 'ig_import_summary_claim_service'));
}
{
  const t = AL.composeSummary({ listed: 0, need_look: 3, added_not_listed: 1 });
  ok('17 no card listed: the email says the post is ready to review', t.vars.headline === 'Your Instagram post is ready to review'
    && /1 card was added to your inventory but can't be listed yet/.test(t.vars.message) && !/—/.test(t.vars.message));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
