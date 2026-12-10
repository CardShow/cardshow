// Netlify Background Function: show-vendors-parse-background. Show vendor directory, Phase 1.
// Reads one organizer post (organizer_posts row) into a show + vendor list for the platform owner to review.
// Nothing is published here.
//
// POST { post_id } with header x-cardshow-show-vendors = sha256('show-vendors:' + SUPABASE_SERVICE_KEY)
// (netlify/lib/show-vendors.js jobToken). Sent by show-vendors-api.js after an intake or "Read again".
// Needs SHOW_VENDORS_ENABLED=true, ANTHROPIC_API_KEY, SUPABASE_SERVICE_KEY; IG_ACCESS_TOKEN + IG_USER_ID for
// link posts and vendor lookups (without them screenshots still work, handles are just not checked).
//
// Steps:
//   1. A link post: the organizer's recent posts through business discovery, matched by shortcode → caption,
//      date, up to 6 photos. Screenshots: read from show-vendor-posts/<post id>/ only.
//   2. Claude reads the show and the vendors (lib/show-vendors.js parsePost).
//   3. Each handle: a vendor_profiles row checked in the last 30 days is reused; otherwise business discovery
//      (name, bio, website, last 12 captions); then one Claude call tags the new ones sports / tcg / other.
//   4. show_vendors_match_show() picks the show (or leaves candidates for review).
//   5. organizer_posts.parsed is written and the status set to 'review' (or 'failed' with a reason).
//   6. Phase 2, posts found by show-vendors-collector (intake 'collector') with SHOW_VENDORS_AUTO_COLLECT=true:
//      not a vendor announcement → 'ignored'; otherwise lib autoPublishable(): confidence ≥ 0.85 + a matched show →
//      the verified vendors (handle written in the post and found on Instagram) are published as confirmed; any
//      other vendor keeps the post in review. Photos are only sent to Claude when the caption names no accounts.

const { createClient } = require('@supabase/supabase-js');
const SV = require('../lib/show-vendors');
const G = require('../lib/meta-graph');
const { imageType, fetchPhoto } = require('../lib/photo-fetch');

const BUCKET = 'show-vendor-posts';
const LOOKUP_CONCURRENCY = 4;
const RECHECK_DAYS = 30;

const ERRORS = {
  instagram_not_configured: 'Instagram isn\'t set up on this site, so links can\'t be read. Paste the caption and screenshots instead.',
  organizer_not_found: 'That organizer account wasn\'t found (it may be a personal account). Paste the caption and screenshots instead.',
  post_not_in_recent: 'That post isn\'t among the organizer\'s recent posts. Paste the caption and screenshots instead.',
  token_invalid: 'The Instagram token was refused. Check IG_ACCESS_TOKEN.',
  permission_missing: 'Instagram refused the lookup (permission). Paste the caption and screenshots instead.',
  rate_limited: 'Instagram is rate limiting us. Try Read again in an hour.',
  nothing_to_read: 'There was no caption and no photo to read.',
  refused: 'Claude wouldn\'t read this post.',
};

function header(event, name) {
  const h = event.headers || {};
  return h[name] || Object.entries(h).find(([k]) => k.toLowerCase() === name)?.[1] || '';
}

async function loadImages(db, post, urls, deps) {
  const out = []; const notes = [];
  if (post.intake === 'link' || post.intake === 'collector') {
    for (const u of urls.slice(0, SV.MAX_IMAGES)) {
      try {
        const buf = await fetchPhoto(u, deps.fetchImpl, deps.checkUrl);
        const t = imageType(buf);
        if (t) out.push({ data: buf, mediaType: t }); else notes.push('A photo wasn\'t a JPEG, PNG or WebP.');
      } catch (e) { notes.push('A photo couldn\'t be fetched.'); }
    }
    return { images: out, notes };
  }
  for (const p of (post.image_paths || []).slice(0, SV.MAX_IMAGES)) {
    if (!p.startsWith(post.id + '/')) continue;   // only this post's own folder
    const { data, error } = await db.storage.from(BUCKET).download(p);
    if (error || !data) { notes.push('A screenshot couldn\'t be read.'); continue; }
    const buf = Buffer.from(await data.arrayBuffer());
    const t = imageType(buf);
    if (t) out.push({ data: buf, mediaType: t }); else notes.push('A screenshot wasn\'t a JPEG, PNG or WebP.');
  }
  return { images: out, notes };
}

// Looks up each handle (reusing recent vendor_profiles), then categorizes the new ones.
async function enrichVendors(db, vendors, deps) {
  const handles = vendors.map(v => v.handle).filter(Boolean);
  const known = {};
  if (handles.length) {
    const { data } = await db.from('vendor_profiles')
      .select('username, display_name, bio, website, is_professional, ig_user_id, categories, category_confidence, categories_checked_at, suppressed')
      .in('username', handles);
    for (const r of data || []) known[r.username] = r;
  }
  const fresh = r => r && r.categories_checked_at && (Date.now() - new Date(r.categories_checked_at).getTime()) < RECHECK_DAYS * 864e5;
  let metaNote = null;
  const toLook = vendors.filter(v => v.handle && !fresh(known[v.handle]));
  const canLook = SV.igConfigured();
  if (!canLook && toLook.length) metaNote = 'Handles weren\'t checked: Instagram isn\'t set up on this site.';
  const looked = {};
  let blocked = false;
  for (let i = 0; canLook && i < toLook.length && !blocked; i += LOOKUP_CONCURRENCY) {
    await Promise.all(toLook.slice(i, i + LOOKUP_CONCURRENCY).map(async v => {
      if (blocked) return;
      try { looked[v.handle] = await SV.lookupVendor(v.handle, deps.graph); }
      catch (err) { blocked = true; metaNote = ERRORS[G.healthStatusFor(err)] || 'Instagram lookups stopped.'; }
    }));
  }
  const newProfiles = Object.entries(looked).filter(([, r]) => r.found)
    .map(([username, r]) => ({ username, display_name: r.profile.display_name, bio: r.profile.bio, captions: r.profile.captions }));
  const cats = newProfiles.length ? await SV.categorize({ client: deps.client, accounts: newProfiles }) : {};

  const out = vendors.map(v => {
    const k = v.handle && known[v.handle];
    const l = v.handle && looked[v.handle];
    let r;
    if (k && fresh(k)) {
      r = Object.assign({}, v, { found: k.is_professional !== false, display_name: k.display_name || v.name || null,
        bio: k.bio, website: k.website, is_professional: k.is_professional, ig_user_id: k.ig_user_id,
        categories: k.categories || [], category_confidence: k.category_confidence, from_cache: true, suppressed: !!k.suppressed });
    } else if (l && l.found) {
      const c = cats[v.handle];
      r = Object.assign({}, v, { found: true, display_name: l.profile.display_name || v.name || null, bio: l.profile.bio,
        website: l.profile.website, is_professional: true, ig_user_id: l.profile.ig_user_id, followers: l.profile.followers,
        categories: c && c.categories.length ? c.categories : (v.category_hint ? [v.category_hint] : []),
        category_confidence: c ? c.confidence : (v.category_hint ? 0.4 : null), suppressed: !!(k && k.suppressed) });
    } else {
      r = Object.assign({}, v, { found: false, checked: !!l, display_name: v.name || null,
        categories: v.category_hint ? [v.category_hint] : [], category_confidence: v.category_hint ? 0.4 : null,
        suppressed: !!(k && k.suppressed) });
    }
    r.suggested_status = SV.suggestedStatus(r);
    return r;
  });
  return { vendors: out, metaNote, lookups: Object.keys(looked).length };
}

async function processPost(db, postId, deps) {
  const { data: post, error } = await db.from('organizer_posts').select('*').eq('id', postId).maybeSingle();
  if (error || !post) return { error: 'post_not_found' };
  if (['published', 'ignored', 'parsing'].includes(post.status)) return { skipped: post.status };
  const { data: org } = await db.from('organizer_accounts').select('id, username').eq('id', post.organizer_id).maybeSingle();
  await db.from('organizer_posts').update({ status: 'parsing', attempts: (post.attempts || 0) + 1, error: null,
    updated_at: new Date().toISOString() }).eq('id', postId);
  const fail = async (code, extra) => {
    await db.from('organizer_posts').update({ status: 'failed', error: (ERRORS[code] || code) + (extra || ''),
      updated_at: new Date().toISOString() }).eq('id', postId);
    return { failed: code };
  };

  let caption = post.caption || '';
  let urls = [];
  if (post.intake === 'link' && !caption) {
    const f = await SV.findPost(org.username, post.permalink, deps.graph);
    if (!f.ok) {
      let extra = '';
      if (f.error === 'post_not_in_recent' && f.checked) {
        const d = f.oldest ? new Date(f.oldest) : null;
        const when = d && !isNaN(d) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' }) : null;
        extra = ` (checked their last ${f.checked} posts${when ? ', back to ' + when : ''}. A collab post that the vendor shared and the organizer was added to may not show up here.)`;
      }
      return fail(f.error, extra);
    }
    caption = f.post.caption;
    urls = f.post.image_urls;
    const upd = { caption: caption || null, posted_at: f.post.posted_at, updated_at: new Date().toISOString() };
    const { error: e2 } = await db.from('organizer_posts').update(Object.assign({ external_id: f.post.external_id }, upd)).eq('id', postId);
    if (e2) await db.from('organizer_posts').update(upd).eq('id', postId);   // the same media id from another row
    post.posted_at = f.post.posted_at;
    if (f.organizer.ig_user_id || f.organizer.display_name) {
      await db.from('organizer_accounts').update({ ig_user_id: f.organizer.ig_user_id, display_name: f.organizer.display_name,
        last_checked_at: new Date().toISOString() }).eq('id', org.id);
    }
  }
  if (post.intake === 'collector') {
    // Phase 0 cost rule: a vendor graphic usually repeats the caption, so photos only when it names no accounts.
    urls = SV.captionNamesHandles(caption) ? [] : (post.media_urls || []);
  }
  const { images, notes } = await loadImages(db, post, urls, deps);
  if (!caption && !images.length) return fail('nothing_to_read');

  const read = await SV.parsePost({ client: deps.client, caption, images, organizer: org.username, postedAt: post.posted_at || post.created_at });
  if (!read.ok) {
    if (read.retry) {
      await db.from('organizer_posts').update({ status: 'failed', error: 'Claude was busy. Try Read again.' }).eq('id', postId);
      return { failed: read.error };
    }
    return fail(read.error);
  }
  const show = SV.cleanShow(read.parsed.show);
  const vendors = SV.cleanVendors(read.parsed.vendors, org.username);
  const enriched = await enrichVendors(db, vendors, deps);
  const { data: match, error: mErr } = await db.rpc('show_vendors_match_show', { p: {
    organizer_id: org.id, name: show.name, date_from: show.date_from, date_to: show.date_to,
    city: show.city, state: show.state, venue: show.venue, posted_at: post.posted_at || post.created_at } });
  const parsed = {
    is_vendor_announcement: !!read.parsed.is_vendor_announcement,
    confidence: Math.max(0, Math.min(1, Number(read.parsed.confidence) || 0)),
    show, show_notes: String(read.parsed.show_notes || '').slice(0, 200),
    vendors: enriched.vendors,
    match: mErr ? { show_id: null, candidates: [], error: mErr.message } : match,
    notes: [...notes, enriched.metaNote].filter(Boolean),
    images_read: images.length, lookups: enriched.lookups, read_at: new Date().toISOString(),
  };
  await db.from('organizer_posts').update({ status: 'review', parsed, is_vendor_announcement: parsed.is_vendor_announcement,
    matched_show_id: match && match.show_id || null, error: null, updated_at: new Date().toISOString() }).eq('id', postId);
  const out = { ok: true, vendors: parsed.vendors.length, show_id: match && match.show_id || null };
  if (post.intake === 'collector' && process.env.SHOW_VENDORS_AUTO_COLLECT === 'true') {
    Object.assign(out, await autoPublish(db, postId, parsed));
  }
  return out;
}

const vendorRow = (v, status) => ({ username: v.handle, display_name: v.display_name || v.name || null, categories: v.categories || [],
  category_confidence: v.category_confidence ?? null, status, evidence: v.evidence, bio: v.bio || null, website: v.website || null,
  is_professional: v.is_professional ?? null, ig_user_id: v.ig_user_id || null });

// Phase 2: what the collector's post does after it is read (see step 6 above).
async function autoPublish(db, postId, parsed) {
  const at = new Date().toISOString();
  if (!parsed.is_vendor_announcement) {
    await db.from('organizer_posts').update({ status: 'ignored', updated_at: at }).eq('id', postId);
    return { auto: 'ignored' };
  }
  const rule = SV.autoPublishable(parsed);
  if (!rule.ok) return { auto: 'review', reason: rule.reason };
  const { data: r, error } = await db.rpc('show_vendors_publish', { p_post: postId, p_show: parsed.match.show_id,
    p_vendors: rule.publish.map(v => vendorRow(v, 'confirmed')) });
  if (error || !r || r.error) {
    console.warn('[show-vendors-parse] auto publish failed:', (error && error.message) || (r && r.error));
    return { auto: 'review', reason: 'publish_failed' };
  }
  const skipped = new Set((r.skipped || []).map(x => x.username));
  const published = rule.publish.map(v => v.handle).filter(h => !skipped.has(h));
  const auto = { published, skipped: [...skipped], at, rest: rule.rest.length };
  const upd = { parsed: Object.assign({}, parsed, { auto }), auto_published_at: published.length ? at : null, updated_at: at };
  if (rule.rest.length) upd.status = 'review';   // the vendors that couldn't be verified still need a look
  await db.from('organizer_posts').update(upd).eq('id', postId);
  return { auto: rule.rest.length ? 'partly_published' : 'published', published: published.length };
}

async function handle(event, deps = {}) {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'post_only' };
  if (process.env.SHOW_VENDORS_ENABLED !== 'true') return { statusCode: 200, body: JSON.stringify({ skipped: 'disabled' }) };
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!key || header(event, 'x-cardshow-show-vendors') !== SV.jobToken(key)) return { statusCode: 401, body: 'unauthorized' };
  let b = {};
  try { b = JSON.parse(event.body || '{}'); } catch (_) { return { statusCode: 400, body: 'invalid_json' }; }
  if (!/^[0-9a-f-]{36}$/i.test(String(b.post_id || ''))) return { statusCode: 400, body: 'post_id' };
  const db = deps.db || createClient(process.env.SUPABASE_URL, key, { auth: { persistSession: false } });
  const d = Object.assign({ client: deps.client || SV.anthropicClient(), graph: deps.graph || G }, deps);
  try {
    const r = await processPost(db, b.post_id, d);
    console.log('[show-vendors-parse]', JSON.stringify(r));
    return { statusCode: 200, body: JSON.stringify(r) };
  } catch (err) {
    console.error('[show-vendors-parse] failed:', G.scrub(err.message));
    await db.from('organizer_posts').update({ status: 'failed', error: 'Something went wrong reading this post. Try Read again.' })
      .eq('id', b.post_id);
    return { statusCode: 500, body: 'error' };
  }
}

exports.handler = (event) => handle(event);
exports._test = { handle, processPost, enrichVendors, loadImages, autoPublish };
