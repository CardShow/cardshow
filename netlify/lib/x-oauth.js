// Sign in with X (OAuth 2.0 + PKCE) for linking a seller's X account. X stack sales Phase 1.
// Linking only proves the seller owns the account: the callback reads GET /2/users/me once, stores the
// X user id and username, and throws the token away (revoked right after). No X token is ever stored.
// Secrets: X_CLIENT_ID, X_CLIENT_SECRET (Netlify env only). Scopes: tweet.read users.read (no offline.access).

const crypto = require('crypto');

const AUTHORIZE_URL = 'https://x.com/i/oauth2/authorize';
const TOKEN_URL = 'https://api.x.com/2/oauth2/token';
const REVOKE_URL = 'https://api.x.com/2/oauth2/revoke';
const ME_URL = 'https://api.x.com/2/users/me';
const SCOPES = 'tweet.read users.read';
const TIMEOUT_MS = 8000;

const b64url = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256hex = s => crypto.createHash('sha256').update(String(s)).digest('hex');

function enabled(env = process.env) { return env.X_LISTINGS_ENABLED === 'true'; }

function siteUrl(env = process.env) {
  return String(env.MARKETPLACE_SITE_URL || 'https://getcardshow.com').replace(/\/+$/, '');
}
// X needs the exact callback URL registered in the developer console.
function callbackUrl(env = process.env) {
  return env.X_CALLBACK_URL || `${siteUrl(env)}/x/callback`;
}
// Where the callback sends the seller back to: the app on the callback's own site.
function appUrl(env = process.env, result = 'failed') {
  let origin = siteUrl(env);
  try { origin = new URL(callbackUrl(env)).origin; } catch (_) {}
  return `${origin}/app.html?x_link=${encodeURIComponent(result)}`;
}

function newPkce() {
  const state = b64url(crypto.randomBytes(32));
  const verifier = b64url(crypto.randomBytes(48));                 // 64 characters
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { state, verifier, challenge, stateHash: sha256hex(state) };
}

function authorizeUrl({ clientId, state, challenge, redirectUri }) {
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: SCOPES,
    state, code_challenge: challenge, code_challenge_method: 'S256',
  });
  return `${AUTHORIZE_URL}?${q}`;
}

function basicAuth(env) {
  if (!env.X_CLIENT_SECRET) return {};
  return { Authorization: 'Basic ' + Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString('base64') };
}

async function timed(fetchImpl, url, opts) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try { return await fetchImpl(url, { ...opts, signal: ctl.signal }); }
  finally { clearTimeout(t); }
}

// Code → access token. Returns { token } or { error, status }. Never logs the token.
async function exchangeCode({ code, verifier, env = process.env, fetchImpl = fetch }) {
  const body = new URLSearchParams({ code, grant_type: 'authorization_code', redirect_uri: callbackUrl(env),
    code_verifier: verifier, client_id: env.X_CLIENT_ID });
  let res;
  try {
    res = await timed(fetchImpl, TOKEN_URL, { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...basicAuth(env) }, body: body.toString() });
  } catch (e) { return { error: 'token_network' }; }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) return { error: 'token_refused', status: res.status };
  return { token: j.access_token };
}

async function readMe({ token, fetchImpl = fetch }) {
  let res;
  try { res = await timed(fetchImpl, ME_URL, { headers: { Authorization: `Bearer ${token}` } }); }
  catch (e) { return { error: 'me_network' }; }
  const j = await res.json().catch(() => ({}));
  const id = j?.data?.id, username = j?.data?.username;
  if (!res.ok || !id || !username) return { error: 'me_failed', status: res.status };
  return { id: String(id), username: String(username) };
}

// Best effort: the token is no longer needed.
async function revoke({ token, env = process.env, fetchImpl = fetch }) {
  try {
    const res = await timed(fetchImpl, REVOKE_URL, { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...basicAuth(env) },
      body: new URLSearchParams({ token, token_type_hint: 'access_token', client_id: env.X_CLIENT_ID }).toString() });
    return res.ok;
  } catch (_) { return false; }
}

module.exports = { enabled, siteUrl, callbackUrl, appUrl, newPkce, authorizeUrl, exchangeCode, readMe, revoke,
  sha256hex, SCOPES, AUTHORIZE_URL, TOKEN_URL, REVOKE_URL, ME_URL };
