// x-stack-collector.js — X stack sales, Phase 3: getting posts in from X. Scheduled every 15 minutes (netlify.toml).
// Needs X_LISTINGS_ENABLED=true, X_BEARER_TOKEN (the X app's bearer token) and SUPABASE_SERVICE_KEY.
//
// For every published sale from a day before it starts until an hour after it ends:
// 1. Hashtag posts: recent search for the sale's hashtags from the joined sellers' X accounts, with photos, no
//    reposts, newer than each seller's cursor (since_id). Sellers without a cursor yet get their own query from the
//    start of the window, so a new seller never makes everyone else's posts come back (and cost) again.
// 2. Thread replies: the seller's own replies with photos in their followed threads (a hashtag post that starts a
//    thread is followed automatically).
// 3. Each new post: photos downloaded into the seller's folder of card-captures, then x_import_create_service
//    (author must be the seller's connected X account; one import per post). The import job is started once.
// 4. B/S/T threads (Phase 4): for each followed thread, the opted-in (or joined) sellers' quote posts of its root
//    (quotes_of_tweet_id:) and their replies in it (conversation_id:), with photos, no reposts. Each seller has its
//    own quote and reply cursors. Threads stop being read after 7 days, or 3 days with no new post.
// Posts from anyone else using the hashtag are never imported. Nothing posts to X.
//
// Budget: X bills $0.005 per post returned. The run stops when today's reads reach X_DAILY_BUDGET_USD (default $5)
// and the platform owner gets one alert email a day (LOOPS_PRICING_ALERT_ID / PRICING_ALERT_EMAIL). Every request is
// counted in x_api_usage, every run in x_collector_runs.
//
// A cursor only moves when its whole query was read and every new post in it was stored; otherwise the next run
// asks again (posts already stored are skipped without downloading).

const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const X = require('../lib/x-search');
const L = require('../lib/listing-import');
const { fetchPhoto, imageType } = require('../lib/photo-fetch');

const TIME_BUDGET_MS = 22000;     // scheduled functions get 30s
const MAX_PAGES = 5;              // per query per run (100 posts a page)
const MAX_CAPTION = 10000;
const DAY_MS = 24 * 3600 * 1000;

class Stop extends Error { constructor(reason) { super(reason); this.reason = reason; } }

function xEnabled(env = process.env) { return env.X_LISTINGS_ENABLED === 'true'; }

function siteBase(env = process.env) {
  return (env.DEPLOY_PRIME_URL || env.URL || env.MARKETPLACE_SITE_URL || 'https://getcardshow.com').replace(/\/$/, '');
}

async function sendBudgetAlert({ costCents, budget, fetchImpl = fetch, env = process.env }) {
  const msg = `X reads today: $${(costCents / 100).toFixed(2)} of the $${(budget / 100).toFixed(2)} daily budget. `
    + 'The X stack sale collector stopped reading for today; it starts again after midnight Pacific.';
  console.warn('[x-collector] budget reached:', msg);
  const key = env.LOOPS_API_KEY, tid = env.LOOPS_PRICING_ALERT_ID, to = env.PRICING_ALERT_EMAIL;
  if (!key || !tid || !to) { console.warn('[x-collector] alert email not configured (LOOPS_API_KEY / LOOPS_PRICING_ALERT_ID / PRICING_ALERT_EMAIL)'); return false; }
  try {
    const r = await fetchImpl('https://app.loops.so/api/v1/transactional', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactionalId: tid, email: to, dataVariables: { provider: 'X', calls: costCents,
        limit: budget, percent: Math.round((costCents / budget) * 100), message: msg } }),
      signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch (e) { console.warn('[x-collector] alert email failed:', e.message); return false; }
}

// Downloads a post's photos into the seller's folder and records the import. Returns 'imported' | 'already' |
// an error key. Removes its photos when the import isn't created.
async function importPost(db, { event, seller, post, source, media, photoFetch }) {
  const urls = X.photoUrls(post, media);
  if (!urls.length) return 'no_photos';
  const importId = crypto.randomUUID();
  const images = [];
  const cleanup = () => images.length && db.storage.from(L.CAPTURE_BUCKET).remove(images.map(i => i.path)).catch(() => {});
  try {
    for (const u of urls) {
      const buf = await photoFetch(u.url);
      const type = imageType(buf);
      if (!type) continue;
      const idx = images.length;
      const path = L.importImagePath(seller.seller_id, importId, idx, type);
      const { error } = await db.storage.from(L.CAPTURE_BUCKET).upload(path, buf, { contentType: type, upsert: true });
      if (error) throw new Error(`photo upload failed: ${error.message}`);
      images.push({ idx, path, media_type: type, width: u.width, height: u.height });
    }
  } catch (e) {
    await cleanup();
    console.warn('[x-collector] photos for post', post.id, 'failed:', e.message);
    return 'photo_failed';
  }
  if (!images.length) return 'no_photos';
  const { data, error } = await db.rpc('x_import_create_service', { p: {
    event_id: event.event_id, seller_id: seller.seller_id, import_id: importId, source,
    post_id: String(post.id), author_id: String(post.author_id), conversation_id: post.conversation_id || null,
    quoted_id: X.quotedId(post),
    permalink: X.permalink(seller.username, post.id), caption: X.postText(post).slice(0, MAX_CAPTION) || null,
    posted_at: post.created_at || null, images } });
  if (error || !data || data.error) {
    await cleanup();
    const why = (data && data.error) || (error && error.message) || 'no_answer';
    console.warn('[x-collector] import for post', post.id, 'not created:', why);
    return data && data.error ? data.error : 'create_failed';
  }
  if (data.already) { await cleanup(); return 'already'; }
  return 'imported';
}

async function runCollector({ trigger = 'schedule', budgetMs = TIME_BUDGET_MS, base = null, deps = {} } = {}) {
  const env = deps.env || process.env;
  const started = Date.now();
  const startedIso = new Date(started).toISOString();
  const now = deps.now ? deps.now() : new Date();
  const summary = { trigger, events: 0, requests: 0, posts_read: 0, imported: 0, thread_imports: 0, skipped: {},
    cost_cents: 0, day_cost_cents: null, budget_cents: X.budgetCents(env), stopped: null, error: null };
  const skip = k => { summary.skipped[k] = (summary.skipped[k] || 0) + 1; };
  if (!xEnabled(env)) return { ok: false, skipped: 'X_LISTINGS_ENABLED is not true' };
  if (!env.X_BEARER_TOKEN) return { ok: false, skipped: 'X_BEARER_TOKEN is not set' };
  const db = deps.db || (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY
    ? createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } }) : null);
  if (!db) return { ok: false, skipped: 'no service key' };
  const fetchImpl = deps.fetchImpl || fetch;
  const photoFetch = deps.photoFetch || (u => fetchPhoto(u));
  const budget = summary.budget_cents;

  const log = async () => {
    const { error } = await db.rpc('x_collector_log_service', { p: Object.assign({}, summary, { started_at: startedIso }) });
    if (error) console.warn('[x-collector] run log failed:', error.message);
  };

  const { data: targets, error: tErr } = await db.rpc('x_collector_targets_service');
  if (tErr) { summary.error = tErr.message; summary.stopped = 'error'; await log(); return { ok: false, summary }; }
  const events = (targets || []).filter(e => (e.sellers || []).length);
  summary.events = events.length;
  if (!events.length) return { ok: true, summary };   // nothing to read: no request, no log row

  const { data: day } = await db.rpc('x_api_bump_service', { p_post_reads: 0, p_user_reads: 0, p_requests: 0 });
  let dayCost = (day && day.cost_cents) || 0;

  const request = async (opts) => {
    if (Date.now() - started > budgetMs) throw new Stop('time');
    const remaining = budget - dayCost;
    if (remaining < 5) throw new Stop('budget');
    const maxResults = Math.max(10, Math.min(100, Math.floor(remaining / X.POST_CENTS)));
    const res = await X.search(Object.assign({ maxResults, bearer: env.X_BEARER_TOKEN, fetchImpl }, opts));
    const n = res.posts.length;
    summary.requests++; summary.posts_read += n;
    const { data: u } = await db.rpc('x_api_bump_service', { p_post_reads: n, p_user_reads: 0, p_requests: 1 });
    const before = dayCost;
    dayCost = (u && u.cost_cents != null) ? u.cost_cents : dayCost + Math.ceil(n * X.POST_CENTS);
    summary.cost_cents += Math.max(0, dayCost - before);
    return res;
  };

  // Reads one query through all its pages. Returns { posts, media, newest, complete }.
  const readAll = async ({ query, sinceId, startTime }) => {
    const posts = []; const media = new Map(); let newest = null; let token = null; let pages = 0;
    do {
      const res = await request({ query, sinceId, startTime, nextToken: token });
      for (const p of res.posts) posts.push(p);
      for (const [k, v] of res.media) media.set(k, v);
      newest = X.newerId(newest, res.meta.newest_id || null);
      token = res.meta.next_token || null;
      pages++;
    } while (token && pages < MAX_PAGES);
    return { posts, media, newest, complete: !token };
  };

  // Imports the posts that pass `accept`. Returns true when every one was stored (or already was).
  const importAll = async (event, posts, media, pick) => {
    let allStored = true;
    const candidates = [];
    for (const p of posts) {
      const why = pick(p);
      if (why) { skip(why); continue; }
      candidates.push(p);
    }
    if (!candidates.length) return true;
    const { data: have } = await db.rpc('x_imported_ids_service', { p_ids: candidates.map(p => String(p.id)) });
    const already = new Set(have || []);
    candidates.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
    for (const p of candidates) {
      if (already.has(String(p.id))) { skip('already'); continue; }
      if (Date.now() - started > budgetMs) throw new Stop('time');
      const seller = event.byAuthor.get(String(p.author_id));
      const source = p._source;
      const r = await importPost(db, { event, seller, post: p, source, media, photoFetch });
      if (r === 'imported') {
        summary.imported++;
        if (source === 'x_thread') summary.thread_imports++;
        if (source === 'x_bst_quote' || source === 'x_bst_reply') summary.bst_imports = (summary.bst_imports || 0) + 1;
      }
      else if (r === 'already') skip('already');
      else { skip(r); if (r === 'photo_failed' || r === 'create_failed') allStored = false; }
    }
    return allStored;
  };

  const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS + 5 * 60 * 1000);

  // A B/S/T thread: quote posts and replies, each seller with its own cursors (sellers without one yet read from
  // the thread's start, at most 7 days back).
  const readThread = async (ev) => {
    const root = String(ev.root_post_id || '');
    const tStart = new Date(ev.starts_at), tEnd = new Date(ev.ends_at);
    const startTime = new Date(Math.max(tStart.getTime(), sevenDaysAgo.getTime())).toISOString();
    for (const kind of ['quote', 'reply']) {
      const key = kind === 'quote' ? 'quote_since_id' : 'reply_since_id';
      const source = kind === 'quote' ? 'x_bst_quote' : 'x_bst_reply';
      const groups = [ev.sellers.filter(s => s[key]), ev.sellers.filter(s => !s[key])];
      for (const group of groups) {
        for (const q of X.bstQueries(kind, root, group.map(s => s.username))) {
          const inQ = group.filter(s => q.usernames.includes(X.cleanUser(s.username)));
          const since = inQ.reduce((m, s) => X.olderId(m, s[key]), null);
          const res = await readAll({ query: q.query, sinceId: since, startTime: since ? null : startTime });
          for (const p of res.posts) p._source = source;
          const stored = await importAll(ev, res.posts, res.media, p => {
            if (X.isRetweet(p)) return 'retweet';
            const s = ev.byAuthor.get(String(p.author_id));
            if (!s || !inQ.includes(s)) return 'not_joined';
            if (String(p.id) === root) return 'root_post';
            if (kind === 'quote' && X.quotedId(p) !== root) return 'not_a_quote';
            if (kind === 'reply' && String(p.conversation_id) !== root) return 'not_a_reply';
            const t = new Date(p.created_at || 0);
            if (t < tStart || t > tEnd) return 'outside_window';
            return null;
          });
          if (res.complete && stored) {
            await db.rpc('x_cursor_update_service', { p: { bst: inQ.map(s => ({ event_id: ev.event_id,
              seller_id: s.seller_id, kind, since_id: res.newest })) } });
          }
        }
      }
    }
  };
  try {
    for (const ev of events) {
      const windowStart = new Date(new Date(ev.starts_at).getTime() - DAY_MS);
      const windowEnd = new Date(new Date(ev.ends_at).getTime() + 3600 * 1000);
      const startTime = new Date(Math.max(windowStart.getTime(), sevenDaysAgo.getTime())).toISOString();
      ev.byAuthor = new Map(ev.sellers.map(s => [String(s.x_user_id), s]));
      if (ev.kind === 'bst_thread') { await readThread(ev); continue; }
      const inWindow = p => { const t = new Date(p.created_at || 0); return t >= windowStart && t <= windowEnd; };

      // 1. Hashtag posts. Sellers with a cursor share queries; sellers without one get their own.
      const groups = [ev.sellers.filter(s => s.since_id), ev.sellers.filter(s => !s.since_id)];
      for (const group of groups) {
        for (const q of X.hashtagQueries(ev.hashtags, group.map(s => s.username))) {
          const inQ = group.filter(s => q.usernames.includes(X.cleanUser(s.username)));
          const since = inQ.reduce((m, s) => X.olderId(m, s.since_id), null);
          const res = await readAll({ query: q.query, sinceId: since, startTime: since ? null : startTime });
          for (const p of res.posts) p._source = 'x_hashtag';
          const stored = await importAll(ev, res.posts, res.media, p => {
            if (X.isRetweet(p)) return 'retweet';
            const s = ev.byAuthor.get(String(p.author_id));
            if (!s || !inQ.includes(s)) return 'not_joined';
            if (!inWindow(p)) return 'outside_window';
            if (!X.hasHashtag(p, ev.hashtags)) return 'no_hashtag';
            return null;
          });
          if (res.complete && stored) {
            await db.rpc('x_cursor_update_service', { p: { sellers: inQ.map(s => ({ event_id: ev.event_id,
              seller_id: s.seller_id, since_id: res.newest })) } });
          }
        }
      }

      // 2. Thread replies, per seller.
      for (const s of ev.sellers) {
        const threads = (ev.threads || []).filter(t => t.seller_id === s.seller_id);
        if (!threads.length) continue;
        for (const q of X.threadQueries(s.username, threads.map(t => t.conversation_id))) {
          const inQ = threads.filter(t => q.conversationIds.includes(String(t.conversation_id)));
          const since = inQ.reduce((m, t) => X.olderId(m, t.since_id), null);
          const res = await readAll({ query: q.query, sinceId: since, startTime: since ? null : startTime });
          const convs = new Set(inQ.map(t => String(t.conversation_id)));
          for (const p of res.posts) p._source = 'x_thread';
          const stored = await importAll(ev, res.posts, res.media, p => {
            if (X.isRetweet(p)) return 'retweet';
            if (String(p.author_id) !== String(s.x_user_id)) return 'not_joined';
            if (!convs.has(String(p.conversation_id)) || String(p.id) === String(p.conversation_id)) return 'not_a_reply';
            if (!inWindow(p)) return 'outside_window';
            return null;
          });
          if (res.complete && stored) {
            await db.rpc('x_cursor_update_service', { p: { threads: inQ.map(t => ({ event_id: ev.event_id,
              conversation_id: t.conversation_id, since_id: res.newest })) } });
          }
        }
      }
    }
  } catch (e) {
    if (e instanceof Stop) summary.stopped = e.reason;
    else if (e instanceof X.XAuthError) { summary.stopped = 'x_auth'; summary.error = e.message; }
    else if (e instanceof X.XRateLimitError) { summary.stopped = 'rate_limited'; summary.error = e.resetAt ? `until ${e.resetAt}` : null; }
    else { summary.stopped = 'error'; summary.error = e.message; console.error('[x-collector]', e.message); }
  }
  summary.day_cost_cents = dayCost;

  if (summary.stopped === 'budget') {
    const { data: first } = await db.rpc('x_budget_alert_claim_service');
    if (first) await (deps.sendAlert || sendBudgetAlert)({ costCents: dayCost, budget, fetchImpl, env });
  }
  if (summary.imported) {
    summary.job_started = await (deps.kick || L.kickImportJob)(base || siteBase(env), null);
  }
  await log();
  return { ok: !summary.error, summary };
}

exports.handler = async () => {
  const out = await runCollector();
  console.log('[x-collector]', JSON.stringify(out.summary || out));
  return { statusCode: 200, body: JSON.stringify(out) };
};
exports.runCollector = runCollector;
exports._test = { importPost, sendBudgetAlert, Stop };
