// Netlify Function: x-callback, served at /x/callback (_redirects). X sends the seller here after they
// approve (or cancel) "Connect X". Checks the state, swaps the code for a token, reads GET /2/users/me once,
// revokes the token, and links the account (x_link_account_service). The token is never stored or logged.
// Always ends with a redirect to /app.html?x_link=<result>:
//   ok · cancelled · expired · taken (another seller has that X account) · username_taken · not_enabled · failed

const { createClient } = require('@supabase/supabase-js');
const X = require('../lib/x-oauth');

function redirect(env, result) {
  return { statusCode: 302, headers: { Location: X.appUrl(env, result), 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer' }, body: '' };
}

async function handle(event, deps = {}) {
  const env = deps.env || process.env;
  const fetchImpl = deps.fetchImpl || fetch;
  if (event.httpMethod !== 'GET') return { statusCode: 405, body: 'GET only' };
  if (!X.enabled(env) || !env.X_CLIENT_ID) return redirect(env, 'not_enabled');
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_KEY;
  const db = deps.db || (url && key ? createClient(url, key, { auth: { persistSession: false } }) : null);
  if (!db) return redirect(env, 'failed');

  const q = event.queryStringParameters || {};
  const state = String(q.state || '');
  if (!state || state.length > 200) return redirect(env, 'expired');

  // Single use: the state row is deleted whatever happens next.
  const hash = X.sha256hex(state);
  const { data: row } = await db.from('x_oauth_states').select('seller_id, code_verifier, expires_at')
    .eq('state_hash', hash).maybeSingle();
  await db.from('x_oauth_states').delete().eq('state_hash', hash);
  if (!row) return redirect(env, 'expired');
  const now = deps.now || new Date();
  if (new Date(row.expires_at) < now) return redirect(env, 'expired');

  if (q.error) return redirect(env, 'cancelled');
  const code = String(q.code || '');
  if (!code || code.length > 500) return redirect(env, 'failed');

  const tok = await X.exchangeCode({ code, verifier: row.code_verifier, env, fetchImpl });
  if (!tok.token) { console.warn('[x-callback] token exchange failed', tok.error, tok.status || ''); return redirect(env, 'failed'); }

  const me = await X.readMe({ token: tok.token, fetchImpl });
  try { await db.rpc('x_api_bump_service', { p_post_reads: 0, p_user_reads: me.id ? 1 : 0, p_requests: 1 }); } catch (_) {}
  await X.revoke({ token: tok.token, env, fetchImpl });
  if (!me.id) { console.warn('[x-callback] users/me failed', me.error, me.status || ''); return redirect(env, 'failed'); }

  const { data: res, error } = await db.rpc('x_link_account_service',
    { p_seller: row.seller_id, p_x_user_id: me.id, p_username: me.username });
  if (error) { console.warn('[x-callback] link failed', error.message); return redirect(env, 'failed'); }
  if (res?.error === 'x_account_taken') return redirect(env, 'taken');
  if (res?.error === 'username_taken') return redirect(env, 'username_taken');
  if (!res?.ok) return redirect(env, 'failed');
  return redirect(env, 'ok');
}

exports.handler = event => handle(event);
exports._test = { handle };
