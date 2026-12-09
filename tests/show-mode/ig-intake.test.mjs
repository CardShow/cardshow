// Instagram listings Phase 2: post intent and the tag collector's routing (fake Supabase and Instagram).
//   cd tests/show-mode && node ig-intake.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const L = require('../../netlify/lib/listing-import.js');
const C = require('../../netlify/functions/ig-tags-collector.js')._internal;

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

// ── classifyListingIntent (real-style dealer captions) ──
const cases = [
  ['Wemby PSA 10 $400 OBO, DM me', 'listing'],
  ['1. Elly De La Cruz Bowman Chrome 80 shipped\n2. Skenes RC 60\nDM to buy', 'listing'],
  ['Price drop! Charizard PSA 9 $250 firm', 'listing'],
  ['Still available, make me an offer', 'listing'],
  ['Pickup at Collect-A-Con table 42 or $5 shipping', 'listing'],
  ['2 sold, rest still available', 'listing'],
  ['SOLD', 'sale'],
  ['Sold to @collector for $300 🙏', 'sale'],
  ['In/Out at the Monster Show', 'sale'],
  ['Huge break tonight, 4 spots left $30', 'other'],
  ['Auction ends Sunday, bids in comments', 'other'],
  ['Giveaway! Tag 3 friends', 'other'],
  ['Come see us at table 42 this weekend!', 'other'],
  ['Pulled this beauty today 🔥', 'other'],
  ['', 'other'],
];
cases.forEach(([c, want], i) => ok(`${String(i + 1).padStart(2, '0')} intent "${c.slice(0, 40)}" → ${want}`, L.classifyListingIntent(c) === want));

// ── fake db + Instagram CDN ──
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
globalThis.fetch = async (url) => ({ ok: true, status: 200, headers: { get: () => null },
  arrayBuffer: async () => (url.includes('bad') ? Buffer.from('nope') : JPEG) });
function fakeDb({ account = null, createErr = null, already = false } = {}) {
  const db = { inserted: [], rpcCalls: [], updates: [], uploads: [], removed: [] };
  db.rpc = async (name, args) => {
    db.rpcCalls.push({ name, args });
    if (name === 'ig_listing_account_service') return { data: account ? { ok: true, seller_id: account, auto_list: false } : { error: 'no_account' }, error: null };
    if (name === 'ig_import_create_service') {
      if (createErr) return { data: { error: createErr }, error: null };
      return { data: { ok: true, already, import: { id: args.p_args.import_id } }, error: null };
    }
    if (name === 'ig_complete_verification_service') return { data: { error: 'no_match' }, error: null };
    return { data: null, error: { message: 'unknown ' + name } };
  };
  db.storage = { from: (b) => ({
    upload: async (path) => { db.uploads.push({ bucket: b, path }); return { error: null }; },
    remove: async (paths) => { db.removed.push(...paths); return { error: null }; },
  }) };
  db.from = (table) => ({
    insert(row) {
      db.inserted.push({ table, row });
      const res = { data: { id: table + '-' + db.inserted.length }, error: null };
      return Object.assign(Promise.resolve(res), { select: () => ({ single: async () => res }) });
    },
    update(vals) { db.updates.push({ table, vals }); return { eq: async () => ({ error: null }) }; },
    select() { return { eq: () => ({ maybeSingle: async () => ({ data: null }) }) }; },
  });
  return db;
}
const SELLER = 'aaaaaaaa-0000-0000-0000-000000000001';
const item = (caption, extra = {}) => ({ id: 'm1', caption, username: 'dealer_a.cards', permalink: 'https://www.instagram.com/p/ABC123/',
  timestamp: '2026-12-04T10:00:00Z', media_type: 'CAROUSEL_ALBUM', children: { data: [
    { media_type: 'IMAGE', media_url: 'https://scontent.cdninstagram.com/a.jpg' },
    { media_type: 'IMAGE', media_url: 'https://scontent.cdninstagram.com/b.jpg' }] }, ...extra });

process.env.IG_LISTINGS_ENABLED = 'true';
{
  const db = fakeDb({ account: SELLER });
  const r = await C.ingestItem(db, item('Wemby PSA 10 $400 OBO'));
  ok('16 verified dealer listing post → listing import', r.result === 'listing_import' && r.images === 2);
  const call = db.rpcCalls.find(c => c.name === 'ig_import_create_service')?.args.p_args;
  ok('17 import gets the raw caption, media id, link, both photos', call?.caption === 'Wemby PSA 10 $400 OBO' && call.external_id === 'm1'
    && call.permalink === 'https://www.instagram.com/p/ABC123/' && call.images.length === 2 && call.seller_id === SELLER);
  ok('18 photos stored in the dealer\'s own folder of card-captures (never social-evidence)',
    db.uploads.length === 2 && db.uploads.every(u => u.bucket === 'card-captures' && u.path.startsWith(`${SELLER}/imports/${call.import_id}/`)));
  const post = db.inserted.find(i => i.table === 'social_posts')?.row;
  ok('19 social_posts row kept for dedup only: filtered_out / listing_import, no caption, no evidence images',
    post?.status === 'filtered_out' && post.filter_reason === 'listing_import' && post.caption_clean === null
    && !db.inserted.some(i => i.table === 'social_post_media'));
  ok('20 nothing queued for the sale pipeline', !db.updates.some(u => u.table === 'social_posts' && u.vals.status === 'pending_filter'));
  ok('21 the import is linked to its social_posts row', db.updates.some(u => u.table === 'listing_imports' && u.vals.social_post_id));
}
{
  const db = fakeDb({ account: SELLER });
  const r = await C.ingestItem(db, item('SOLD to @bob for $300'));
  ok('22 verified dealer sale post → sale pipeline unchanged', r.result === 'inserted'
    && db.inserted[0].row.status === 'draft' && db.updates.some(u => u.vals.status === 'pending_filter')
    && !db.rpcCalls.some(c => c.name === 'ig_import_create_service'));
}
{
  const db = fakeDb({ account: SELLER });
  const r = await C.ingestItem(db, item('Come see us at table 42!'));
  ok('23 verified dealer other post (show announcement) → sale pipeline as before', r.result === 'inserted' && !db.uploads.some(u => u.bucket === 'card-captures'));
}
{
  const db = fakeDb({ account: null });
  const r = await C.ingestItem(db, item('Wemby PSA 10 $400 OBO'));
  ok('24 unverified / not opted-in poster → untouched (sale pipeline)', r.result === 'inserted'
    && !db.rpcCalls.some(c => c.name === 'ig_import_create_service') && !db.uploads.some(u => u.bucket === 'card-captures'));
}
{
  const db = fakeDb({ account: SELLER });
  const r = await C.ingestItem(db, item('Wemby $400 OBO', { media_type: 'IMAGE', media_url: 'https://scontent.cdninstagram.com/bad.jpg', children: undefined }));
  ok('25 listing post with no readable photo → sale pipeline (nothing to read cards from)', r.result === 'inserted');
}
{
  const db = fakeDb({ account: SELLER, createErr: 'not_opted_in' });
  let threw = false;
  try { await C.ingestItem(db, item('Wemby $400 OBO')); } catch { threw = true; }
  ok('26 import refused → photos removed, post not marked known (retried next run)', threw && db.removed.length === 2
    && !db.inserted.some(i => i.table === 'social_posts'));
}
{
  const db = fakeDb({ account: SELLER, already: true });
  const r = await C.ingestItem(db, item('Wemby $400 OBO'));
  ok('27 import already exists → duplicate photos removed', r.result === 'listing_import' && r.images === 0 && db.removed.length === 2);
}
{
  const db = fakeDb({ account: SELLER });
  db.rpc = async (name) => (name === 'ig_complete_verification_service' ? { data: { ok: true, seller_id: SELLER }, error: null }
    : { data: { ok: true, seller_id: SELLER }, error: null });
  const r = await C.ingestItem(db, item('Verifying CS-7F3K2 $400'));
  ok('28 code post → verification only, never imported', r.result === 'verified' && !db.uploads.length);
}
process.env.IG_LISTINGS_ENABLED = '';
{
  const db = fakeDb({ account: SELLER });
  const r = await C.ingestItem(db, item('Wemby PSA 10 $400 OBO'));
  ok('29 switch off: no account lookup, sale pipeline', r.result === 'inserted' && !db.rpcCalls.length);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
