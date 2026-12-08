// Instagram listings Phase 4: netlify/functions/ig-import-add.js and netlify/lib/gtcr-agent.js.
// The database call and gtcr-trust-check are stubbed (the SQL is tested in ig-add.test.sh).
//   cd tests/show-mode && node ig-add.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const crypto = require('crypto');
const ADD = require('../../netlify/functions/ig-import-add.js');
const G = require('../../netlify/lib/gtcr-agent.js');

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

process.env.IG_LISTINGS_ENABLED = 'true';
process.env.SUPABASE_SERVICE_KEY = 'service-key-for-tests';
process.env.SUPABASE_URL = 'https://db.example';
process.env.SUPABASE_ANON_KEY = 'anon';
const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const I1 = '77777777-0000-0000-0000-000000000001';
const I2 = '77777777-0000-0000-0000-000000000002';
const INV1 = '88888888-0000-0000-0000-000000000001';
const INV2 = '88888888-0000-0000-0000-000000000002';

// Fakes: the service client (checks the session), the dealer's client (records the RPC), gtcr-trust-check.
function deps({ rpcResult, rpcError, gtcr = {} } = {}) {
  const calls = { rpc: [], tokens: [], gtcr: [] };
  return {
    calls,
    db: { auth: { getUser: async (t) => t === 'good' ? { data: { user: { id: A } }, error: null } : { data: null, error: { message: 'bad' } } } },
    userDb: (token) => { calls.tokens.push(token); return { rpc: async (fn, args) => { calls.rpc.push({ fn, args }); return { data: rpcResult, error: rpcError || null }; } }; },
    base: 'https://site.example',
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      calls.gtcr.push({ url, headers: init.headers, body });
      const r = gtcr[body.inventory_id] || { success: true, matched: false, card_status: 'UNREGISTERED' };
      return { json: async () => r };
    },
  };
}
const post = (body, token = 'good') => ({ httpMethod: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

// 1. Who can call it
{
  const d = deps();
  const h = ADD._test.handle;
  ok('01 GET refused, no session 401, a bad session 401',
    (await h({ httpMethod: 'GET' }, d)).statusCode === 405 && (await h(post({ item_ids: [I1] }, ''), d)).statusCode === 401
    && (await h(post({ item_ids: [I1] }, 'nope'), d)).statusCode === 401);
  ok('02 item ids must be UUIDs; overrides must be an object',
    (await h(post({ item_ids: ['x'] }), d)).statusCode === 400 && (await h(post({ item_ids: [] }), d)).statusCode === 400
    && (await h(post({ item_ids: [I1], overrides: [1] }), d)).statusCode === 400 && d.calls.rpc.length === 0);
  process.env.IG_LISTINGS_ENABLED = 'false';
  const off = await h(post({ item_ids: [I1] }), d);
  process.env.IG_LISTINGS_ENABLED = 'true';
  ok('03 switched off: nothing happens', JSON.parse(off.body).error === 'not_enabled' && d.calls.rpc.length === 0);
}

// 2. Adding: the database call runs as the dealer; graded cards are checked with GTCR.
{
  const d = deps({
    rpcResult: { added: [{ item_id: I1, inventory_id: INV1, stock_code: 'S-1' }, { item_id: I2, inventory_id: INV2, stock_code: 'S-2' }],
      duplicates: [], skipped: [], gtcr_check_ids: [INV1, INV2] },
    gtcr: { [INV2]: { success: true, matched: true, card_status: 'REPORTED_STOLEN' } },
  });
  const res = await ADD._test.handle(post({ item_ids: [I1, I2], overrides: { [I1]: { price_cents: '2500' } } }), d);
  const b = JSON.parse(res.body);
  ok('04 the RPC gets the item ids and edits, through the dealer\'s own session',
    res.statusCode === 200 && d.calls.tokens[0] === 'good' && d.calls.rpc[0].fn === 'ig_import_add_items'
    && d.calls.rpc[0].args.p_item_ids.join() === [I1, I2].join() && d.calls.rpc[0].args.p_overrides[I1].price_cents === '2500');
  const tok = crypto.createHash('sha256').update('mcp-seller-gtcr:service-key-for-tests').digest('hex');
  ok('05 each graded card is checked: agent_check, trigger instagram, owner = the dealer, the job token',
    d.calls.gtcr.length === 2 && d.calls.gtcr.every(c => c.url === 'https://site.example/.netlify/functions/gtcr-trust-check'
      && c.body.action === 'agent_check' && c.body.trigger === 'instagram' && c.body.owner_id === A && c.headers['x-cardshow-agent'] === tok));
  ok('06 a stolen report marks that card flagged and says so; the check ids aren\'t passed back',
    b.added[1].flagged === true && !b.added[0].flagged && b.gtcr.checked === 2 && b.gtcr.flagged === 1
    && /stolen or lost report/.test(b.gtcr.message) && !('gtcr_check_ids' in b));
}

// 3. GTCR that can't run, many cards, errors
{
  const d = deps({ rpcResult: { added: [], duplicates: [], skipped: [], gtcr_check_ids: Array.from({ length: 23 }, (_, i) => `id-${i}`) },
    gtcr: { 'id-0': { success: false, error: 'lookup_failed' } } });
  const b = JSON.parse((await ADD._test.handle(post({ item_ids: [I1] }), d)).body);
  ok('07 at most 20 checks a call; the rest and failed lookups are left to the daily recheck',
    d.calls.gtcr.length === 20 && b.gtcr.checked === 19 && b.gtcr.not_checked === 4 && !b.gtcr.message);
  const e1 = await ADD._test.handle(post({ item_ids: [I1] }), deps({ rpcResult: { error: 'bad_year', item_id: I1 } }));
  ok('08 a refused edit comes back with plain words (400)', e1.statusCode === 400 && /4 digits/.test(JSON.parse(e1.body).message));
  const e2 = await ADD._test.handle(post({ item_ids: [I1] }), deps({ rpcError: { message: 'Could not find the function public.ig_import_add_items', code: 'PGRST202' } }));
  ok('09 before the migration: "still being set up"', JSON.parse(e2.body).error === 'not_set_up');
  const e3 = await ADD._test.handle(post({ item_ids: [I1] }), deps({ rpcError: { message: 'boom' } }));
  ok('10 any other database error: 500, nothing about the error leaks', e3.statusCode === 500 && !/boom/.test(e3.body));
}

// 4. The shared helper on its own
{
  const r = await G.agentCheck({ base: 'https://x', inventoryId: INV1, ownerId: A, fetchImpl: async () => { throw new Error('down'); } });
  const skip = await G.agentCheck({ base: 'https://x', inventoryId: INV1, ownerId: A, fetchImpl: async () => ({ json: async () => ({ success: true, skipped: 'not_graded' }) }) });
  let body;
  await G.agentCheck({ base: 'https://x/', inventoryId: INV1, ownerId: A, fetchImpl: async (u, i) => { body = JSON.parse(i.body); return { json: async () => ({ success: true }) }; } });
  ok('11 helper: never throws, says not graded, defaults to the seller MCP trigger',
    r.checked === false && /daily recheck/.test(r.note) && /Not a graded card/.test(skip.note) && body.trigger === 'agent');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
