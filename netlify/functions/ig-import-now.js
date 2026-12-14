// Netlify Function: ig-import-now. The app calls this right after an upload or an Android share has been saved
// (js/ig-import.js), so the post is read now instead of at the next 10-minute sweep.
// POST { import_id } with Authorization: Bearer <seller session>. The import must be the caller's and waiting
// to be read; then the import job is started for it. Needs IG_LISTINGS_ENABLED=true.

const { createClient } = require('@supabase/supabase-js');
const L = require('../lib/listing-import');
const P = require('../lib/social-pipeline');

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handle(event, deps = {}) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'post_only' });
  if (!L.readerEnabled()) return json(200, { ok: false, reason: 'not_enabled' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  const db = deps.db || (url && key ? createClient(url, key, { auth: { persistSession: false } }) : null);
  if (!db) return json(503, { error: 'not_configured' });

  const token = String(event.headers?.authorization || event.headers?.Authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json(401, { error: 'sign_in_required' });
  const { data: u, error: uErr } = await db.auth.getUser(token);
  if (uErr || !u?.user) return json(401, { error: 'sign_in_required' });

  let body = {};
  try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'bad_json' }); }
  const id = String(body.import_id || '');
  if (!UUID_RE.test(id)) return json(400, { error: 'import_id_required' });

  const { data: imp, error } = await db.from('listing_imports').select('id, seller_id, status').eq('id', id).maybeSingle();
  if (error) return json(500, { error: 'lookup_failed' });
  if (!imp || imp.seller_id !== u.user.id) return json(404, { error: 'not_found' });
  if (imp.status !== 'received') return json(200, { ok: true, kicked: false, status: imp.status });
  const kicked = await L.kickImportJob(deps.base || P.siteBase(event), id, deps.fetchImpl || fetch);
  return json(200, { ok: true, kicked });
}

exports.handler = event => handle(event);
exports._test = { handle };

// Assistant (OAuth) tokens are for the seller MCP server only.
exports.handler = require('../lib/oauth-guard').refuseOAuthClient(exports.handler);
