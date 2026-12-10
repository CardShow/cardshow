// Netlify Function: show-vendors-api. Show vendor directory, Phase 1 (platform owner only).
// The Admin → 🏷 Show vendors tab calls this to add a post and start reading it. Reviewing, publishing,
// ignoring and removing go straight to the database functions as the owner (20261228120000_show_vendors.sql).
//
// POST (Authorization: Bearer <platform owner's session token>)
//   { action: 'intake', post: { id, organizer, permalink?, caption?, posted_at?, image_paths?[] } }
//        → show_vendors_intake() + starts show-vendors-parse-background → { ok, post_id, duplicate, status }
//   { action: 'reread', post_id }  → back to 'new' and read again (ignored posts too; not published ones)
// Needs SHOW_VENDORS_ENABLED=true, SUPABASE_URL, SUPABASE_SERVICE_KEY.

const { createClient } = require('@supabase/supabase-js');
const SV = require('../lib/show-vendors');
const P = require('../lib/social-pipeline');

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

async function kick(base, postId, fetchImpl = fetch) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  try {
    const r = await fetchImpl(`${base.replace(/\/$/, '')}/.netlify/functions/show-vendors-parse-background`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cardshow-show-vendors': SV.jobToken(key) },
      body: JSON.stringify({ post_id: postId }), signal: AbortSignal.timeout(5000) });
    return r.status === 202 || r.ok;
  } catch (e) {
    console.warn('[show-vendors-api] kick failed:', e.message);
    return false;
  }
}

async function handle(event, deps = {}) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'post_only' });
  if (process.env.SHOW_VENDORS_ENABLED !== 'true') return json(503, { error: 'disabled' });
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  const db = deps.db || (url && key ? createClient(url, key, { auth: { persistSession: false } }) : null);
  if (!db) return json(503, { error: 'not_configured' });
  const user = deps.user || await requirePlatformAdmin(db, event);
  if (!user) return json(403, { error: 'platform_owner_only' });
  let b = {};
  try { b = JSON.parse(event.body || '{}'); } catch (_) { return json(400, { error: 'invalid_json' }); }
  const base = deps.base || P.siteBase(event);
  const doKick = deps.kick || kick;

  if (b.action === 'intake') {
    const post = b.post || {};
    const { data, error } = await db.rpc('show_vendors_intake', { p_post: {
      id: post.id, organizer: post.organizer, permalink: post.permalink || null, caption: post.caption || null,
      posted_at: post.posted_at || null, image_paths: Array.isArray(post.image_paths) ? post.image_paths : [],
      intake: Array.isArray(post.image_paths) && post.image_paths.length ? 'screenshot' : (post.permalink ? 'link' : 'screenshot') } });
    if (error) return json(500, { error: error.message });
    if (data?.error) return json(400, data);
    // Adding a post again that was ignored or failed opens it again and reads it.
    let reopened = false;
    if (data.duplicate && ['ignored', 'failed'].includes(data.status)) {
      const { data: rows } = await db.from('organizer_posts').update({ status: 'new', error: null, updated_at: new Date().toISOString() })
        .eq('id', data.post_id).in('status', ['ignored', 'failed']).select('id');
      reopened = !!(rows && rows.length);
    }
    const kicked = data.duplicate && !reopened ? false : await doKick(base, data.post_id);
    return json(200, Object.assign({}, data, { reopened, reading: kicked }));
  }
  if (b.action === 'reread') {
    if (!/^[0-9a-f-]{36}$/i.test(String(b.post_id || ''))) return json(400, { error: 'post_id' });
    const { data, error } = await db.from('organizer_posts').update({ status: 'new', error: null, updated_at: new Date().toISOString() })
      .eq('id', b.post_id).in('status', ['review', 'failed', 'new', 'parsed', 'parsing', 'ignored']).select('id');
    if (error) return json(500, { error: error.message });
    if (!data || !data.length) return json(409, { error: 'not_rereadable' });
    return json(200, { ok: true, reading: await doKick(base, b.post_id) });
  }
  return json(400, { error: 'unknown_action' });
}

exports.handler = require('../lib/oauth-guard').refuseOAuthClient((event) => handle(event));
exports._test = { handle, kick };
