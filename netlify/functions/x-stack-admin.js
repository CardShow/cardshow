// Netlify Function: x-stack-admin. Admin → Stack sales → "Reading posts from X" (platform owner only).
// POST { action: 'status' } → switches, today's X reads and cost vs the daily budget, the last runs, imports per live sale.
// POST { action: 'collect' } → one collector run now (scheduled functions can't be called by URL in production, and
// don't run on deploy previews), with the ~10s budget a plain function has.

const { createClient } = require('@supabase/supabase-js');
const X = require('../lib/x-search');
const { runCollector } = require('./x-stack-collector');

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

async function requirePlatformAdmin(db, event) {
  const auth = event?.headers?.authorization || event?.headers?.Authorization || '';
  const token = auth.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: row } = await db.from('platform_admins').select('id').eq('id', data.user.id).maybeSingle();
  return row ? data.user : null;
}

function pacificDay() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
}

async function status(db, env) {
  const [{ data: usage }, { data: runs }, { data: targets }] = await Promise.all([
    db.from('x_api_usage').select('day, post_reads, user_reads, requests, alert_sent_at').eq('day', pacificDay()).maybeSingle(),
    db.from('x_collector_runs').select('*').order('started_at', { ascending: false }).limit(10),
    db.rpc('x_collector_targets_service'),
  ]);
  const u = usage || { post_reads: 0, user_reads: 0, requests: 0 };
  const sales = [];
  for (const e of (targets || [])) {
    const { data: imps } = await db.from('listing_imports').select('status, source').eq('event_id', e.event_id);
    const byStatus = {};
    for (const r of imps || []) byStatus[r.status] = (byStatus[r.status] || 0) + 1;
    sales.push({ slug: e.slug, name: e.name, hashtags: e.hashtags, sellers: (e.sellers || []).length,
      sellers_reading: (e.sellers || []).filter(s => s.since_id).length, threads: (e.threads || []).length,
      imports: (imps || []).length, by_status: byStatus });
  }
  return {
    enabled: env.X_LISTINGS_ENABLED === 'true', bearer_set: !!env.X_BEARER_TOKEN, reader_on: env.X_LISTINGS_ENABLED === 'true' || env.IG_LISTINGS_ENABLED === 'true',
    budget_cents: X.budgetCents(env),
    today: { post_reads: u.post_reads, user_reads: u.user_reads, requests: u.requests,
      cost_cents: Math.ceil(u.post_reads * 0.5 + u.user_reads * 1.0), alert_sent_at: u.alert_sent_at || null },
    runs: runs || [], sales,
  };
}

async function handle(event, deps = {}) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'post_only' });
  const env = deps.env || process.env;
  const db = deps.db || (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY ? createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY) : null);
  if (!db) return json(503, { error: 'not_configured' });
  if (!(deps.skipAuth || await requirePlatformAdmin(db, event))) return json(403, { error: 'platform_owner_only' });
  let b = {};
  try { b = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'bad_json' }); }
  try {
    if (b.action === 'status') return json(200, await status(db, env));
    if (b.action === 'collect') {
      const out = await (deps.runCollector || runCollector)({ trigger: 'manual', budgetMs: 7000,
        deps: Object.assign({ db, env }, deps.collectorDeps || {}) });
      return json(200, out);
    }
    return json(400, { error: 'bad_action' });
  } catch (e) {
    return json(500, { error: 'failed', message: e.message });
  }
}

exports.handle = handle;
// Assistant (OAuth) tokens are for the seller MCP server only.
exports.handler = require('../lib/oauth-guard').refuseOAuthClient(event => handle(event));
