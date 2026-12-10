// Netlify Scheduled Function: show-vendors-collector. Show vendor directory, Phase 2 (every 4 hours, netlify.toml).
// Finds new vendor announcements in the captions of organizer accounts the platform owner added, and starts the
// reader (show-vendors-parse-background) on each. The reader publishes automatically only under the Phase 2 rule
// (lib/show-vendors.js autoPublishable); everything else waits for review in Admin → 🏷 Show vendors.
//
// Needs SHOW_VENDORS_ENABLED=true and SHOW_VENDORS_AUTO_COLLECT=true, IG_ACCESS_TOKEN + IG_USER_ID,
// SUPABASE_URL + SUPABASE_SERVICE_KEY (and ANTHROPIC_API_KEY for the reader).
//
// Per run, oldest-checked organizers first, within a 20s budget and at most MAX_ORGANIZERS:
//   1. one business discovery call: the organizer's last 12 posts (caption, date, link, photo links)
//   2. posts already stored (media id) and posts older than MAX_AGE_DAYS are skipped
//   3. keyword prefilter (vendor, spotlight, welcome, see you at, table, booth); the rest is never stored
//   4. show_vendors_collect_post() stores it; the reader is started
// A Meta token / permission / rate-limit error stops the run (the next run, 4 hours later, is the back-off).
// One integration_health row per run ('show_vendors_collector') with counts and Meta calls.

const { createClient } = require('@supabase/supabase-js');
const SV = require('../lib/show-vendors');
const G = require('../lib/meta-graph');
const P = require('../lib/social-pipeline');

const BUDGET_MS = 20000;
const MAX_ORGANIZERS = 25;
const MAX_AGE_DAYS = 45;
const INTEGRATION = 'show_vendors_collector';

async function runCollector(db, deps = {}) {
  const graph = deps.graph || G;
  const kick = deps.kick || SV.kickParse;
  const base = deps.base || P.siteBase(deps.event);
  const now = deps.now || Date.now();
  const started = Date.now();
  const sum = { organizers: 0, meta_calls: 0, seen: 0, known: 0, old: 0, filtered: 0, stored: 0, kicked: 0, not_found: 0, deferred: 0, stopped: null };

  const { data: orgs, error } = await db.from('organizer_accounts').select('id, username, last_checked_at')
    .eq('active', true).order('last_checked_at', { ascending: true, nullsFirst: true }).limit(MAX_ORGANIZERS);
  if (error) throw new Error('organizer_accounts: ' + error.message);

  for (const org of orgs || []) {
    if (Date.now() - started > BUDGET_MS) { sum.deferred = (orgs.length - sum.organizers); break; }
    sum.organizers++;
    let d;
    try {
      sum.meta_calls++;
      d = await SV.discover(org.username, SV.COLLECT_FIELDS, graph);
    } catch (err) {
      sum.stopped = G.healthStatusFor(err) || 'meta_error';
      await db.from('organizer_accounts').update({ last_error: 'Instagram stopped the run (' + sum.stopped + ')' }).eq('id', org.id);
      sum.deferred = orgs.length - sum.organizers;
      break;
    }
    const checkedAt = new Date(now).toISOString();
    if (!d.found) {
      sum.not_found++;
      await db.from('organizer_accounts').update({ last_checked_at: checkedAt,
        last_error: 'Not found through business discovery (a personal account, or the handle changed)' }).eq('id', org.id);
      continue;
    }
    const ids = d.media.map(m => String(m.id)).filter(Boolean);
    const known = new Set();
    if (ids.length) {
      const { data: rows } = await db.from('organizer_posts').select('external_id').in('external_id', ids);
      for (const r of rows || []) known.add(String(r.external_id));
    }
    for (const m of d.media) {
      sum.seen++;
      if (!m.id || known.has(String(m.id))) { sum.known++; continue; }
      const t = m.timestamp ? new Date(m.timestamp).getTime() : now;
      if (now - t > MAX_AGE_DAYS * 864e5) { sum.old++; continue; }
      if (!SV.looksLikeVendorPost(m.caption)) { sum.filtered++; continue; }
      const { data: r, error: e2 } = await db.rpc('show_vendors_collect_post', { p: {
        organizer_id: org.id, external_id: String(m.id), permalink: m.permalink || null, caption: m.caption || '',
        posted_at: m.timestamp || null, media_urls: SV.mediaImageUrls(m) } });
      if (e2 || !r || r.error) { console.warn('[show-vendors-collector] store failed:', G.scrub((e2 && e2.message) || (r && r.error) || '')); continue; }
      if (r.duplicate) { sum.known++; continue; }
      sum.stored++;
      if (await kick(base, r.post_id)) sum.kicked++;
    }
    await db.from('organizer_accounts').update({ last_checked_at: checkedAt, posts_checked_at: checkedAt, last_error: null,
      ig_user_id: d.account.id ? String(d.account.id) : undefined, display_name: d.account.name || undefined }).eq('id', org.id);
  }

  const status = sum.stopped && ['token_invalid', 'permission_missing', 'rate_limited'].includes(sum.stopped) ? sum.stopped
    : sum.stopped ? 'error' : 'ok';
  await G.recordHealth(db, status, sum, INTEGRATION);
  return sum;
}

async function handle(event = {}, deps = {}) {
  if (process.env.SHOW_VENDORS_ENABLED !== 'true' || process.env.SHOW_VENDORS_AUTO_COLLECT !== 'true') {
    return { statusCode: 200, body: JSON.stringify({ skipped: 'disabled' }) };
  }
  if (!SV.igConfigured()) return { statusCode: 200, body: JSON.stringify({ skipped: 'instagram_not_configured' }) };
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!deps.db && !(url && key)) return { statusCode: 200, body: JSON.stringify({ skipped: 'not_configured' }) };
  const db = deps.db || createClient(url, key, { auth: { persistSession: false } });
  try {
    const sum = await runCollector(db, Object.assign({ event }, deps));
    console.log('[show-vendors-collector]', JSON.stringify(sum));
    return { statusCode: 200, body: JSON.stringify(sum) };
  } catch (err) {
    console.error('[show-vendors-collector] failed:', G.scrub(err.message));
    await G.recordHealth(db, 'error', G.scrub(err.message), INTEGRATION);
    return { statusCode: 500, body: 'error' };
  }
}

exports.handler = (event) => handle(event);
exports._test = { handle, runCollector, MAX_AGE_DAYS };
