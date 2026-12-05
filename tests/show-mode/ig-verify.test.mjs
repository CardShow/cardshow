// Instagram listings Phase 1: verification codes in the tag collector (fake Supabase, no network).
//   cd tests/show-mode && node ig-verify.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const L = require('../../netlify/lib/listing-import.js');
const C = require('../../netlify/functions/ig-tags-collector.js')._internal;

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

// ── extractVerifyCodes ──
ok('01 finds a code', JSON.stringify(L.extractVerifyCodes('Verifying my CardShow account CS-7F3K2 #hobby')) === '["CS-7F3K2"]');
ok('02 lowercase code uppercased', L.extractVerifyCodes('cs-7f3k2')[0] === 'CS-7F3K2');
ok('03 ambiguous letters (O, I, 1, 0) are not codes', L.extractVerifyCodes('CS-OI10L').length === 0);
ok('04 no code in a normal caption', L.extractVerifyCodes('Wemby PSA 10 $400 OBO, DM me').length === 0);
ok('05 duplicates collapse, max 3', L.extractVerifyCodes('CS-AAAAA CS-aaaaa CS-BBBBB CS-CCCCC CS-DDDDD').length === 3);
ok('06 longer token is not a code', L.extractVerifyCodes('CS-7F3K2X').length === 0);

// ── fake db ──
function fakeDb({ rpc }) {
  const db = { inserted: [], rpcCalls: [], updates: [] };
  db.rpc = async (name, args) => { db.rpcCalls.push({ name, args }); return rpc(name, args); };
  db.from = (table) => ({
    insert(row) {
      db.inserted.push({ table, row });
      const res = { data: { id: 'post-1' }, error: null };
      return Object.assign(Promise.resolve(res), { select: () => ({ single: async () => res }) });
    },
    update(vals) { db.updates.push({ table, vals }); return { eq: async () => ({ error: null }) }; },
  });
  return db;
}
const item = (caption) => ({ id: 'm1', caption, username: 'dealer_a.cards', permalink: 'https://www.instagram.com/p/ABC123/',
  timestamp: '2026-12-04T10:00:00Z', media_type: 'IMAGE' });

// ── enabled: a matching code verifies and never reaches the sale pipeline ──
process.env.IG_LISTINGS_ENABLED = 'true';
{
  const db = fakeDb({ rpc: async (_n, a) => ({ data: a.p_code === 'CS-7F3K2' ? { ok: true, seller_id: 'A' } : { error: 'no_match' }, error: null }) });
  const r = await C.ingestItem(db, item('Linking my account CS-7F3K2'));
  ok('07 result verified', r.result === 'verified');
  ok('08 completion called with poster + code', db.rpcCalls[0]?.name === 'ig_complete_verification_service'
    && db.rpcCalls[0].args.p_username === 'dealer_a.cards' && db.rpcCalls[0].args.p_code === 'CS-7F3K2');
  const row = db.inserted.find(i => i.table === 'social_posts')?.row;
  ok('09 post stored filtered_out / ig_verification (dedup, no pipeline)', row?.status === 'filtered_out' && row.filter_reason === 'ig_verification');
  ok('10 no caption kept, no images downloaded', row?.caption_clean === null && !db.inserted.some(i => i.table === 'social_post_media'));
}
{
  const db = fakeDb({ rpc: async () => ({ data: { error: 'no_match' }, error: null }) });
  const r = await C.ingestItem(db, item('CS-AAAAA PSA 10 Charizard sold $850'));
  ok('11 wrong code falls through to the normal pipeline', r.result === 'inserted'
    && db.inserted[0].row.status === 'draft' && db.updates.some(u => u.vals.status === 'pending_filter'));
}
{
  const db = fakeDb({ rpc: async () => ({ data: null, error: { message: 'function does not exist' } }) });
  const r = await C.ingestItem(db, item('CS-AAAAA'));
  ok('12 migration not run: collector keeps going', r.result === 'inserted');
}
{
  const db = fakeDb({ rpc: async () => ({ data: { ok: true }, error: null }) });
  await C.ingestItem(db, item('Wemby PSA 10 sold $850'));
  ok('13 no code: no completion call', !db.rpcCalls.some(c => c.name === 'ig_complete_verification_service'));
}
// ── disabled: codes are ignored ──
process.env.IG_LISTINGS_ENABLED = '';
{
  const db = fakeDb({ rpc: async () => ({ data: { ok: true, seller_id: 'A' }, error: null }) });
  const r = await C.ingestItem(db, item('CS-7F3K2'));
  ok('14 switch off: nothing verified', r.result === 'inserted' && db.rpcCalls.length === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
