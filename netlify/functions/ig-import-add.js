// Netlify Function: ig-import-add. Instagram listings, Phase 4: adds read import items to the dealer's inventory.
// POST { item_ids: [uuid], overrides?: { "<item id>": { player, year, set, ... , price_cents, new_copy } } }
// with Authorization: Bearer <seller session>.
//
// 1. ig_import_add_items() runs as the dealer (their own session, so it only ever touches their items):
//    duplicates get the crop and the caption price, new cards are created with stock codes.
// 2. Each new graded card is checked against GTCR (stolen / lost) through gtcr-trust-check.js's agent_check,
//    trigger 'instagram'. A report flags the card (hidden from buyers, alert at the dealer's next login) and the
//    item becomes 'flagged' (database trigger). A check that can't run is left to the daily recheck.
// GTCR registration for dealers who opted in runs in the app afterwards (gtcrScheduleReconcile), as for any card.
// 3. With list: true (Phase 5, "Add & list"): the added cards (and duplicates) are put on sale with
//    ig_import_list_items() (dealer defaults + what the caption said), then their photos go to the buyer site.
//    Needs MARKETPLACE_ENABLED=true; otherwise the result says list.error 'marketplace_off' and the cards stay in
//    inventory, ready to list when the marketplace opens.
// Needs IG_LISTINGS_ENABLED=true. Automatic listing (netlify/lib/ig-auto-list.js) calls addItems() with the service role.

const { createClient } = require('@supabase/supabase-js');
const L = require('../lib/listing-import');
const P = require('../lib/social-pipeline');
const G = require('../lib/gtcr-agent');
const AL = require('../lib/ig-auto-list');

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERRORS = {
  no_items: 'Pick at least one card to add.',
  too_many: 'Add up to 200 cards at a time.',
  not_signed_in: 'Sign in again to add these cards.',
  bad_overrides: 'Some of the edits couldn\'t be read.',
  bad_field: 'One of the edits is for a field that can\'t be changed here.',
  bad_year: 'Year must be 4 digits, like 2024.',
  bad_grade: 'Grade must be a number, like 9.5.',
  bad_print_run: 'Print run must be a whole number.',
  bad_price: 'Price must be a whole number of cents, up to $100,000.',
  bad_features: 'Features can be RC, Auto, Relic/Memorabilia, Patch, Refractor, 1st Edition or Short Print.',
  multiple_sellers: 'These cards belong to more than one dealer.',
  not_found: 'Those cards weren\'t found.',
};

// rpcDb: a client that calls the database as the dealer (or the service role for automatic listing).
async function addItems({ rpcDb, itemIds, overrides = {}, ownerId, base, trigger = 'instagram', fetchImpl = fetch, maxChecks = 20 }) {
  const { data, error } = await rpcDb.rpc('ig_import_add_items', { p_item_ids: itemIds, p_overrides: overrides || {} });
  if (error) {
    if (/ig_import_add_items/.test(error.message || '') && /not find|does not exist|PGRST202/i.test(`${error.message} ${error.code}`)) {
      return { error: 'not_set_up', message: 'Adding cards from Instagram is still being set up.' };
    }
    return { error: 'failed', message: 'The cards couldn\'t be added. Try again.' };
  }
  if (data && data.error) return Object.assign({ message: ERRORS[data.error] || 'The cards couldn\'t be added.' }, data);
  const out = Object.assign({ added: [], duplicates: [], skipped: [] }, data);
  const ids = out.gtcr_check_ids || [];
  delete out.gtcr_check_ids;
  if (ids.length) {
    const r = await G.agentCheckMany({ base, ids, ownerId, trigger, fetchImpl, max: maxChecks });
    const flagged = new Set(r.flagged);
    out.added.forEach(a => { if (flagged.has(a.inventory_id)) a.flagged = true; });
    out.gtcr = {
      checked: r.checks.filter(c => c.checked).length,
      flagged: r.flagged.length,
      not_checked: r.checks.filter(c => !c.checked).length + r.skipped,
    };
    if (r.flagged.length) out.gtcr.message = `${r.flagged.length} card${r.flagged.length === 1 ? ' has' : 's have'} a stolen or lost report in GTCR. ${r.flagged.length === 1 ? 'It was' : 'They were'} added but hidden from buyers.`;
  }
  return out;
}

async function handle(event, deps = {}) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'post_only' });
  if (!L.enabled()) return json(200, { ok: false, error: 'not_enabled' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY, anon = process.env.SUPABASE_ANON_KEY;
  const svc = deps.db || (url && key ? createClient(url, key, { auth: { persistSession: false } }) : null);
  if (!svc || (!deps.userDb && !anon)) return json(503, { error: 'not_configured' });

  const token = String(event.headers?.authorization || event.headers?.Authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json(401, { error: 'sign_in_required' });
  const { data: u, error: uErr } = await svc.auth.getUser(token);
  if (uErr || !u?.user) return json(401, { error: 'sign_in_required' });

  let body = {};
  try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'bad_json' }); }
  const itemIds = Array.isArray(body.item_ids) ? body.item_ids.map(String) : [];
  if (!itemIds.length || itemIds.some(id => !UUID_RE.test(id))) return json(400, { error: 'item_ids_required' });
  if (body.overrides != null && (typeof body.overrides !== 'object' || Array.isArray(body.overrides))) {
    return json(400, { error: 'bad_overrides' });
  }

  const rpcDb = deps.userDb ? deps.userDb(token) : createClient(url, anon, {
    auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const res = await addItems({ rpcDb, itemIds, overrides: body.overrides || {}, ownerId: u.user.id,
    base: deps.base || P.siteBase(event), fetchImpl: deps.fetchImpl || fetch });
  if (!res.error && body.list === true) {
    const toList = [...(res.added || []).filter(a => !a.flagged), ...(res.duplicates || [])].map(a => a.item_id);
    if (!AL.marketplaceOn(deps.env || process.env)) {
      res.list = { error: 'marketplace_off', message: 'Added to your inventory. They\'ll be ready to list when the marketplace opens.' };
    } else if (toList.length) {
      res.list = await AL.listItems({ db: rpcDb, photoDb: svc, itemIds: toList });
    } else {
      res.list = { listed: [], not_listed: [] };
    }
  }
  return json(res.error ? (res.error === 'failed' ? 500 : 400) : 200, res);
}

exports.handler = event => handle(event);
exports.addItems = addItems;
exports._test = { handle, addItems };

// Assistant (OAuth) tokens are for the seller MCP server only.
exports.handler = require('../lib/oauth-guard').refuseOAuthClient(exports.handler);
