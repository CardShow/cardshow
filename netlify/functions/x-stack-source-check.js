// x-stack-source-check.js — X stack sales, Phase 6: deleted posts. Scheduled daily (netlify.toml).
// Needs X_LISTINGS_ENABLED=true, X_BEARER_TOKEN and SUPABASE_SERVICE_KEY.
//
// For X posts imported into sales that are live (or in their grace hours) and not checked in the last 20 hours
// (x_sync_due_service), asks X whether they're still up, 100 ids per request (GET /2/tweets?ids=). A post X says is
// not found → ig_sync_post_deleted_service(): untaken listings come down, cards stay in inventory, the seller gets a
// "post deleted" notice in the app (with Re-list). Taken cards stay with their buyer. Posts that are up are marked
// checked; posts X couldn't show (protected, suspended account) are left for the next run.
// Budget: every post X returns costs $0.005 and is counted in x_api_usage; the run stops at X_DAILY_BUDGET_USD.
// Nothing posts to X.

const { createClient } = require('@supabase/supabase-js');
const X = require('../lib/x-search');

const TIME_BUDGET_MS = 22000;

async function runSourceCheck({ budgetMs = TIME_BUDGET_MS, deps = {} } = {}) {
  const env = deps.env || process.env;
  const started = Date.now();
  if (env.X_LISTINGS_ENABLED !== 'true') return { ok: false, skipped: 'X_LISTINGS_ENABLED is not true' };
  if (!env.X_BEARER_TOKEN) return { ok: false, skipped: 'X_BEARER_TOKEN is not set' };
  const db = deps.db || (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY
    ? createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } }) : null);
  if (!db) return { ok: false, skipped: 'no service key' };
  const fetchImpl = deps.fetchImpl || fetch;
  const summary = { due: 0, requests: 0, up: 0, deleted: 0, unknown: 0, delisted: 0, cost_cents: 0, stopped: null, error: null };

  const { data: due, error } = await db.rpc('x_sync_due_service', { p_limit: 1000 });
  if (error) { summary.error = error.message; summary.stopped = 'error'; return { ok: false, summary }; }
  summary.due = (due || []).length;
  if (!summary.due) return { ok: true, summary };

  const budget = X.budgetCents(env);
  const { data: day } = await db.rpc('x_api_bump_service', { p_post_reads: 0, p_user_reads: 0, p_requests: 0 });
  let dayCost = (day && day.cost_cents) || 0;

  for (let i = 0; i < due.length; i += 100) {
    if (Date.now() - started > budgetMs) { summary.stopped = 'time'; break; }
    const batch = due.slice(i, i + 100);
    if (budget - dayCost < Math.ceil(batch.length * X.POST_CENTS)) { summary.stopped = 'budget'; break; }
    let res;
    try {
      res = await X.lookupPosts(batch.map(b => b.x_post_id), { bearer: env.X_BEARER_TOKEN, fetchImpl });
    } catch (e) {
      summary.stopped = e instanceof X.XAuthError ? 'x_auth' : e instanceof X.XRateLimitError ? 'rate_limited' : 'error';
      summary.error = e.message;
      break;
    }
    summary.requests++;
    const { data: u } = await db.rpc('x_api_bump_service', { p_post_reads: res.found.length, p_user_reads: 0, p_requests: 1 });
    const before = dayCost;
    dayCost = (u && u.cost_cents != null) ? u.cost_cents : dayCost + Math.ceil(res.found.length * X.POST_CENTS);
    summary.cost_cents += Math.max(0, dayCost - before);

    const deleted = new Set(res.deleted), found = new Set(res.found);
    const upIds = [];
    for (const imp of batch) {
      const id = String(imp.x_post_id);
      if (deleted.has(id)) {
        const { data: d, error: dErr } = await db.rpc('ig_sync_post_deleted_service', { p_import: imp.id });
        if (dErr) { console.warn('[x-source-check] delist failed for', imp.id, dErr.message); continue; }
        summary.deleted++; summary.delisted += Number((d && d.delisted) || 0);
      } else if (found.has(id)) upIds.push(imp.id);
      else summary.unknown++;
    }
    if (upIds.length) {
      const { error: cErr } = await db.rpc('x_sync_checked_service', { p_ids: upIds });
      if (cErr) console.warn('[x-source-check] mark checked failed:', cErr.message);
      else summary.up += upIds.length;
    }
  }
  return { ok: !summary.error, summary };
}

exports.handler = async () => {
  try {
    const out = await runSourceCheck();
    console.log('[x-source-check]', JSON.stringify(out));
    return { statusCode: 200, body: JSON.stringify(out) };
  } catch (e) {
    console.error('[x-source-check] failed:', e.message);
    return { statusCode: 500, body: JSON.stringify({ error: e.message }) };
  }
};
exports._test = { runSourceCheck };
