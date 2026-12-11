// X stack sales Phase 1: netlify/functions/x-connect.js + x-callback.js (Sign in with X, PKCE).
// X and the database are stubbed; the SQL is tested in x-stacks.test.sh.
//   cd tests/show-mode && node x-oauth.test.mjs
import { createRequire } from 'module';
import crypto from 'crypto';
const require = createRequire(import.meta.url);
const CONNECT = require('../../netlify/functions/x-connect.js');
const CALLBACK = require('../../netlify/functions/x-callback.js');
const X = require('../../netlify/lib/x-oauth.js');

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const ENV = { X_LISTINGS_ENABLED: 'true', X_CLIENT_ID: 'client-123', X_CLIENT_SECRET: 'shh-secret',
  SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_KEY: 'svc', MARKETPLACE_SITE_URL: 'https://getcardshow.com' };
const TOKEN = 'x-access-token-SENSITIVE';

// A fake Supabase client with an x_oauth_states table, a sellers table and rpc results.
function fakeDb({ sellers = [A], rpc = {}, startsLastHour = 0 } = {}) {
  const states = [];
  const calls = [];
  const q = (table) => {
    const f = { filters: [], op: 'select' };
    const run = async () => {
      if (table === 'sellers') {
        const id = f.filters.find(x => x[0] === 'id')?.[1];
        return { data: sellers.includes(id) ? { id } : null, error: null };
      }
      if (table === 'x_oauth_states') {
        if (f.op === 'delete') {
          for (let i = states.length - 1; i >= 0; i--) {
            const s = states[i];
            if (f.filters.every(([k, v, how]) => how === 'lt' ? s[k] < v : s[k] === v)) states.splice(i, 1);
          }
          return { error: null };
        }
        if (f.head) return { count: startsLastHour, error: null };
        const m = states.find(s => f.filters.every(([k, v]) => s[k] === v));
        return { data: m || null, error: null };
      }
      return { data: null, error: null };
    };
    const api = {
      select: (_c, opts) => { if (opts?.head) f.head = true; return api; },
      delete: () => { f.op = 'delete'; return api; },
      insert: async (row) => { calls.push({ insert: table, row }); states.push({ ...row, created_at: new Date().toISOString(),
        expires_at: row.expires_at || new Date(Date.now() + 600e3).toISOString() }); return { error: null }; },
      eq: (k, v) => { f.filters.push([k, v]); return api; },
      lt: (k, v) => { f.filters.push([k, v, 'lt']); return api; },
      gte: (k, v) => { f.filters.push([k, v, 'gte']); return api; },
      maybeSingle: run,
      then: (res, rej) => run().then(res, rej),
    };
    return api;
  };
  return {
    states, calls,
    auth: { getUser: async (t) => t === 'good' ? { data: { user: { id: A } }, error: null } : { data: null, error: { message: 'bad' } } },
    from: q,
    rpc: async (fn, args) => { calls.push({ fn, args }); const r = rpc[fn]; return { data: typeof r === 'function' ? r(args) : r ?? null, error: null }; },
  };
}

// A fake X: token, users/me, revoke.
function fakeX({ tokenOk = true, meOk = true, id = '1234567', username = 'Chuy_Cards' } = {}) {
  const calls = [];
  const fx = async (url, opts = {}) => {
    calls.push({ url, opts });
    const body = String(opts.body || '');
    if (url === X.TOKEN_URL) return { ok: tokenOk, status: tokenOk ? 200 : 400, json: async () => tokenOk ? { access_token: TOKEN, token_type: 'bearer' } : { error: 'invalid_grant' } };
    if (url === X.ME_URL) return { ok: meOk, status: meOk ? 200 : 401, json: async () => meOk ? { data: { id, username, name: 'Chuy' } } : {} };
    if (url === X.REVOKE_URL) return { ok: true, status: 200, json: async () => ({ revoked: true }), body };
    throw new Error('unexpected ' + url);
  };
  fx.calls = calls;
  return fx;
}

const post = (token = 'good') => ({ httpMethod: 'POST', headers: { authorization: `Bearer ${token}` }, body: '{}' });
const get = (qs) => ({ httpMethod: 'GET', headers: {}, queryStringParameters: qs });
const loc = r => new URL(r.headers.Location);

const logs = []; const origWarn = console.warn, origLog = console.log, origErr = console.error;
console.warn = (...a) => { logs.push(a.join(' ')); };
console.error = (...a) => { logs.push(a.join(' ')); };

// ── x-connect ────────────────────────────────────────────────────────────────
{
  const r = await CONNECT._test.handle(post(), { db: fakeDb(), env: { ...ENV, X_LISTINGS_ENABLED: '' } });
  ok('01 switched off: not_enabled, nothing saved', JSON.parse(r.body).reason === 'not_enabled');
}
{
  const r = await CONNECT._test.handle(post('bad'), { db: fakeDb(), env: ENV });
  ok('02 no session: 401', r.statusCode === 401);
}
{
  const db = fakeDb({ sellers: [] });
  const r = await CONNECT._test.handle(post(), { db, env: ENV });
  ok('03 a buyer (no seller row) is refused', r.statusCode === 403 && JSON.parse(r.body).error === 'not_a_seller');
}
{
  const r = await CONNECT._test.handle(post(), { db: fakeDb({ startsLastHour: 10 }), env: ENV });
  ok('04 more than 10 starts an hour refused', r.statusCode === 429);
}
let state, verifierSaved, db1;
{
  db1 = fakeDb();
  const r = await CONNECT._test.handle(post(), { db: db1, env: ENV });
  const b = JSON.parse(r.body);
  const u = new URL(b.url);
  state = u.searchParams.get('state');
  verifierSaved = db1.states[0]?.code_verifier;
  const challenge = Buffer.from(crypto.createHash('sha256').update(verifierSaved).digest()).toString('base64url');
  ok('05 returns X\'s sign-in URL with client id, exact callback and both scopes',
    u.origin + u.pathname === X.AUTHORIZE_URL && u.searchParams.get('client_id') === 'client-123'
    && u.searchParams.get('redirect_uri') === 'https://getcardshow.com/x/callback' && u.searchParams.get('scope') === 'tweet.read users.read');
  ok('06 no offline.access asked for', !b.url.includes('offline'));
  ok('07 PKCE S256: the challenge is the hash of the stored verifier',
    u.searchParams.get('code_challenge_method') === 'S256' && u.searchParams.get('code_challenge') === challenge && verifierSaved.length >= 43);
  ok('08 the state is stored only as a hash', db1.states.length === 1 && db1.states[0].state_hash === X.sha256hex(state)
    && !JSON.stringify(db1.states).includes(state));
}
{
  const ev = post(); ev.headers.authorization = 'Bearer aaa.' + Buffer.from(JSON.stringify({ client_id: 'mcp-client', sub: A })).toString('base64url') + '.sig';
  const r = await CONNECT.handler(ev);
  ok('09 an assistant (OAuth) token is refused', r.statusCode === 403);
}

// ── x-callback ───────────────────────────────────────────────────────────────
{
  const fx = fakeX();
  const r = await CALLBACK._test.handle(get({ state: 'not-a-real-state', code: 'c' }), { db: fakeDb(), env: ENV, fetchImpl: fx });
  ok('10 unknown state: back to the app with x_link=expired, X never called', loc(r).searchParams.get('x_link') === 'expired' && fx.calls.length === 0);
}
{
  const db = fakeDb(); db.states.push({ state_hash: X.sha256hex('old'), seller_id: A, code_verifier: 'v'.repeat(43),
    expires_at: new Date(Date.now() - 1000).toISOString() });
  const fx = fakeX();
  const r = await CALLBACK._test.handle(get({ state: 'old', code: 'c' }), { db, env: ENV, fetchImpl: fx });
  ok('11 expired state refused and removed', loc(r).searchParams.get('x_link') === 'expired' && db.states.length === 0 && fx.calls.length === 0);
}
{
  const db = fakeDb(); db.states.push({ state_hash: X.sha256hex('s1'), seller_id: A, code_verifier: 'v'.repeat(43),
    expires_at: new Date(Date.now() + 60e3).toISOString() });
  const fx = fakeX();
  const r = await CALLBACK._test.handle(get({ state: 's1', error: 'access_denied' }), { db, env: ENV, fetchImpl: fx });
  ok('12 seller cancelled on X: x_link=cancelled, state used up', loc(r).searchParams.get('x_link') === 'cancelled' && db.states.length === 0);
}
{
  const fx = fakeX();
  db1.rpc = async (fn, args) => { db1.calls.push({ fn, args }); return { data: fn === 'x_link_account_service' ? { ok: true, account: {} } : {}, error: null }; };
  const r = await CALLBACK._test.handle(get({ state, code: 'the-code' }), { db: db1, env: ENV, fetchImpl: fx });
  const tokenCall = fx.calls.find(c => c.url === X.TOKEN_URL);
  const form = new URLSearchParams(tokenCall.opts.body);
  ok('13 success: redirect to the app with x_link=ok', r.statusCode === 302 && loc(r).href === 'https://getcardshow.com/app.html?x_link=ok');
  ok('14 token request: code, verifier from the state row, same callback, client secret in Basic auth',
    form.get('code') === 'the-code' && form.get('code_verifier') === verifierSaved && form.get('redirect_uri') === 'https://getcardshow.com/x/callback'
    && tokenCall.opts.headers.Authorization === 'Basic ' + Buffer.from('client-123:shh-secret').toString('base64'));
  ok('15 users/me read once with the token', fx.calls.filter(c => c.url === X.ME_URL).length === 1
    && fx.calls.find(c => c.url === X.ME_URL).opts.headers.Authorization === `Bearer ${TOKEN}`);
  ok('16 the token is revoked right after', new URLSearchParams(fx.calls.find(c => c.url === X.REVOKE_URL)?.opts.body).get('token') === TOKEN);
  const link = db1.calls.find(c => c.fn === 'x_link_account_service');
  ok('17 linked to the seller who started it, with X\'s id and username', link.args.p_seller === A && link.args.p_x_user_id === '1234567' && link.args.p_username === 'Chuy_Cards');
  ok('18 one user read counted', db1.calls.find(c => c.fn === 'x_api_bump_service')?.args.p_user_reads === 1);
  ok('19 the token is never saved', !JSON.stringify(db1.calls).includes(TOKEN) && !JSON.stringify(db1.states).includes(TOKEN));
  ok('20 the state is single use', db1.states.length === 0);
  const again = await CALLBACK._test.handle(get({ state, code: 'the-code' }), { db: db1, env: ENV, fetchImpl: fakeX() });
  ok('21 replaying the callback does nothing', loc(again).searchParams.get('x_link') === 'expired');
  ok('22 no-store and no-referrer on the redirect', r.headers['Cache-Control'] === 'no-store' && r.headers['Referrer-Policy'] === 'no-referrer');
}
{
  const db = fakeDb({ rpc: { x_link_account_service: { error: 'x_account_taken' } } });
  db.states.push({ state_hash: X.sha256hex('s2'), seller_id: A, code_verifier: 'v'.repeat(43), expires_at: new Date(Date.now() + 60e3).toISOString() });
  const r = await CALLBACK._test.handle(get({ state: 's2', code: 'c' }), { db, env: ENV, fetchImpl: fakeX() });
  ok('23 X account linked to another seller: x_link=taken', loc(r).searchParams.get('x_link') === 'taken');
}
{
  const db = fakeDb();
  db.states.push({ state_hash: X.sha256hex('s3'), seller_id: A, code_verifier: 'v'.repeat(43), expires_at: new Date(Date.now() + 60e3).toISOString() });
  const fx = fakeX({ tokenOk: false });
  const r = await CALLBACK._test.handle(get({ state: 's3', code: 'c' }), { db, env: ENV, fetchImpl: fx });
  ok('24 X refuses the code: x_link=failed, no link', loc(r).searchParams.get('x_link') === 'failed' && !db.calls.some(c => c.fn === 'x_link_account_service'));
}
{
  const db = fakeDb();
  db.states.push({ state_hash: X.sha256hex('s4'), seller_id: A, code_verifier: 'v'.repeat(43), expires_at: new Date(Date.now() + 60e3).toISOString() });
  const fx = fakeX({ meOk: false });
  const r = await CALLBACK._test.handle(get({ state: 's4', code: 'c' }), { db, env: ENV, fetchImpl: fx });
  ok('25 users/me fails: x_link=failed, token still revoked', loc(r).searchParams.get('x_link') === 'failed' && fx.calls.some(c => c.url === X.REVOKE_URL));
}
{
  const r = await CALLBACK._test.handle(get({ state: 'x', code: 'c' }), { db: fakeDb(), env: { ...ENV, X_LISTINGS_ENABLED: 'false' }, fetchImpl: fakeX() });
  ok('26 switched off: x_link=not_enabled', loc(r).searchParams.get('x_link') === 'not_enabled');
}
{
  const r = await CALLBACK._test.handle(get({}), { db: fakeDb(), env: { ...ENV, X_CALLBACK_URL: 'https://branch--card-show.netlify.app/x/callback' }, fetchImpl: fakeX() });
  ok('27 a test callback URL sends the seller back to that site', loc(r).origin === 'https://branch--card-show.netlify.app');
}
ok('28 nothing logged contains the token or the client secret', !logs.join('\n').includes(TOKEN) && !logs.join('\n').includes('shh-secret'));

console.warn = origWarn; console.error = origErr;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
