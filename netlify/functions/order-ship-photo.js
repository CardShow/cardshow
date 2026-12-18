// Netlify Function: order-ship-photo. The envelope photo a seller added when they shipped a stack (X stack sales
// Phase 5). The photo sits in the seller's private card-captures folder; only that order's buyer (or the seller) gets a
// signed link, valid 10 minutes. POST { order_id } with Authorization: Bearer <session token> → { url } or an error.

const { createClient } = require('@supabase/supabase-js');
const { refuseOAuthClient } = require('../lib/oauth-guard');

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function handle(event, deps = {}) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'post_only' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  const db = deps.db || (url && key ? createClient(url, key) : null);
  if (!db) return json(503, { error: 'not_configured' });

  const token = String(event.headers?.authorization || event.headers?.Authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json(401, { error: 'sign_in_required' });
  const { data: u, error: uErr } = await db.auth.getUser(token);
  if (uErr || !u?.user) return json(401, { error: 'sign_in_required' });

  let body = {};
  try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'bad_json' }); }
  const id = String(body.order_id || '');
  if (!UUID_RE.test(id)) return json(400, { error: 'order_id_required' });

  const { data: path, error } = await db.rpc('order_ship_photo_service', { p_order_id: id, p_user: u.user.id });
  if (error) return json(500, { error: 'lookup_failed' });
  if (!path) return json(404, { error: 'not_found' });
  const { data: signed, error: sErr } = await db.storage.from('card-captures').createSignedUrl(path, 600);
  if (sErr || !signed?.signedUrl) return json(404, { error: 'photo_missing' });
  return json(200, { url: signed.signedUrl, expires_in: 600 });
}

exports.handler = refuseOAuthClient(event => handle(event));
exports._test = { handle };
