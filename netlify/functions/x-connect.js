// Netlify Function: x-connect. Profile → "Connect X" (js/x-stacks.js) calls this, then sends the seller to
// the URL it returns (X's sign-in page). POST {} with Authorization: Bearer <seller session>.
// Saves the hashed state and the PKCE verifier for 10 minutes (x_oauth_states); x-callback.js finishes.
// Needs X_LISTINGS_ENABLED=true, X_CLIENT_ID, SUPABASE_SERVICE_KEY.

const { createClient } = require('@supabase/supabase-js');
const X = require('../lib/x-oauth');

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body) });
const MAX_STARTS_PER_HOUR = 10;

async function handle(event, deps = {}) {
  const env = deps.env || process.env;
  if (event.httpMethod !== 'POST') return json(405, { error: 'post_only' });
  if (!X.enabled(env)) return json(200, { ok: false, reason: 'not_enabled' });
  if (!env.X_CLIENT_ID) return json(503, { error: 'not_configured' });
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_KEY;
  const db = deps.db || (url && key ? createClient(url, key, { auth: { persistSession: false } }) : null);
  if (!db) return json(503, { error: 'not_configured' });

  const token = String(event.headers?.authorization || event.headers?.Authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json(401, { error: 'sign_in_required' });
  const { data: u, error: uErr } = await db.auth.getUser(token);
  if (uErr || !u?.user) return json(401, { error: 'sign_in_required' });
  const sellerId = u.user.id;

  const { data: seller } = await db.from('sellers').select('id').eq('id', sellerId).maybeSingle();
  if (!seller) return json(403, { error: 'not_a_seller' });

  const now = deps.now || new Date();
  await db.from('x_oauth_states').delete().lt('expires_at', now.toISOString());
  const { count } = await db.from('x_oauth_states').select('state_hash', { count: 'exact', head: true })
    .eq('seller_id', sellerId).gte('created_at', new Date(now.getTime() - 3600e3).toISOString());
  if ((count || 0) >= MAX_STARTS_PER_HOUR) return json(429, { error: 'too_many_tries' });

  const p = (deps.newPkce || X.newPkce)();
  const { error } = await db.from('x_oauth_states').insert({ state_hash: p.stateHash, seller_id: sellerId, code_verifier: p.verifier });
  if (error) return json(500, { error: 'save_failed' });
  return json(200, { ok: true, url: X.authorizeUrl({ clientId: env.X_CLIENT_ID, state: p.state, challenge: p.challenge,
    redirectUri: X.callbackUrl(env) }) });
}

exports.handler = event => handle(event);
exports._test = { handle };

// Assistant (OAuth) tokens are for the seller MCP server only.
exports.handler = require('../lib/oauth-guard').refuseOAuthClient(exports.handler);
