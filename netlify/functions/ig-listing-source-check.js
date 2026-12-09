// ig-listing-source-check.js — daily check that dealers' Instagram posts still match their CardShow listings
// (Instagram posts to listings, Phase 6). Scheduled daily in netlify.toml; needs IG_LISTINGS_ENABLED=true.
// See "Instagram posts to listings" in CLAUDE.md.
//
// For tagged posts from the last 90 days whose cards were added or listed (ig_sync_due_service):
//   1. Is the post still up? Same methods as social-source-check.js:
//        A. GET /{ig_media_id}?fields=id,caption with the system user token (Graph often refuses this for
//           another account's media, so a failure proves nothing);
//        B. the post in our own /tags feed (also gives its current caption);
//        C. GET /instagram_oembed?url={permalink} with the app token.
//      Only oEmbed saying "does not exist" counts as deleted → ig_sync_post_deleted_service (listings taken
//      down, cards kept, notice). Anything else unknown → retried on the next run.
//   2. Caption changed (hash differs) → re-read it with Claude against the cards already found:
//        "SOLD" with no price (rule) or Claude reading the post as a sale → every card sold;
//        a card marked sold → its listing taken down and "Log the sale?";
//        a new price → ig_sync_caption_service decides whether the asking price may change.
//   3. Otherwise → ig_sync_checked_service (also adds the "Mark your Instagram post sold" reminder).
// Nothing is marked sold automatically. Uploads and shares are never checked (no post).

const crypto = require('crypto');
const P = require('../lib/social-pipeline');
const G = require('../lib/meta-graph');
const L = require('../lib/listing-import');
const R = require('../lib/listing-reader');

const INTEGRATION = 'ig_listing_source_check';
const TIME_BUDGET_MS = 22000;
const MAX_POSTS = 40;
const TAG_PAGES = 4;

const sha = s => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');

exports.handler = async () => {
  if (!L.enabled()) return { statusCode: 200, body: JSON.stringify({ skipped: 'IG_LISTINGS_ENABLED is off' }) };
  const db = P.getDb();
  if (!db) { console.error('[ig-listing-source-check] no service key'); return { statusCode: 503 }; }
  try {
    const stats = await runCheck(db);
    console.log('[ig-listing-source-check]', JSON.stringify(stats));
    return { statusCode: 200, body: JSON.stringify(stats) };
  } catch (err) {
    console.error('[ig-listing-source-check] stopped:', G.scrub(err.message));
    return { statusCode: 500 };
  }
};

async function runCheck(db, deps = {}) {
  const started = Date.now();
  const budget = deps.budgetMs || TIME_BUDGET_MS;
  const stats = { due: 0, checked: 0, deleted: 0, unknown: 0, caption_changed: 0, delisted: 0, priced: 0, sold: 0, read_failed: 0 };
  try {
    const { data: due, error } = await db.rpc('ig_sync_due_service', { p_limit: deps.limit || MAX_POSTS });
    if (error) throw new Error(`due query failed: ${error.message}`);
    const posts = Array.isArray(due) ? due : [];
    stats.due = posts.length;
    if (!posts.length) { await G.recordHealth(db, 'ok', stats, INTEGRATION); return stats; }

    const graph = deps.graph || G;
    const tagCaptions = await tagFeed(graph, db, deps);
    for (const post of posts) {
      if (Date.now() - started > budget) break;
      const look = await lookUp(graph, post, tagCaptions, deps);
      if (look.outcome === 'deleted') {
        const { data, error: dErr } = await db.rpc('ig_sync_post_deleted_service', { p_import: post.id });
        if (dErr) throw new Error(`deleted update failed: ${dErr.message}`);
        stats.deleted++; stats.delisted += Number(data?.delisted || 0);
        continue;
      }
      if (look.outcome === 'unknown') { stats.unknown++; continue; }
      stats.checked++;
      const caption = look.caption;
      if (typeof caption === 'string' && sha(caption) !== post.caption_hash) {
        stats.caption_changed++;
        const r = await syncCaption(db, post, caption, deps);
        if (r.error) { stats.read_failed++; continue; }    // retried next run (not marked checked)
        stats.delisted += Number(r.delisted || 0); stats.priced += Number(r.priced || 0); stats.sold += Number(r.sold || 0);
        continue;
      }
      const { error: cErr } = await db.rpc('ig_sync_checked_service', { p_import: post.id });
      if (cErr) throw new Error(`checked update failed: ${cErr.message}`);
    }
    await G.recordHealth(db, 'ok', stats, INTEGRATION);
    return stats;
  } catch (err) {
    const status = G.healthStatusFor(err);
    await G.recordHealth(db, status, { message: err.message, ...stats }, INTEGRATION);
    throw err;
  }
}

// Captions of the newest posts that tag us: { media id → caption }. Never decides "deleted" (a post can be untagged).
async function tagFeed(graph, db, deps) {
  const userId = deps.igUserId || process.env.IG_USER_ID;
  const map = new Map();
  if (!userId) return map;
  try {
    const items = await graph.graphPaginate(`${userId}/tags`, { fields: 'id,caption', limit: 50 },
      { maxPages: deps.tagPages || TAG_PAGES, db });
    (items || []).forEach(item => { if (item && item.id) map.set(String(item.id), item.caption == null ? '' : String(item.caption)); });
  } catch (err) {
    if (err instanceof G.TokenError || err instanceof G.RateLimitError) throw err;
    console.warn('[ig-listing-source-check] tag feed unavailable:', G.scrub(err.message));
  }
  return map;
}

// → { outcome: 'present', caption?: string } | { outcome: 'deleted' } | { outcome: 'unknown' }
async function lookUp(graph, post, tagCaptions, deps) {
  if (post.external_id) {
    try {
      const r = await graph.graphGet(post.external_id, { fields: 'id,caption' });
      if (r && r.id) return { outcome: 'present', caption: typeof r.caption === 'string' ? r.caption : (tagCaptions.get(String(post.external_id))) };
    } catch (err) {
      if (err instanceof G.TokenError || err instanceof G.RateLimitError) throw err;
    }
    if (tagCaptions.has(String(post.external_id))) return { outcome: 'present', caption: tagCaptions.get(String(post.external_id)) };
  }
  const env = deps.env || process.env;
  if (!post.permalink || !env.META_APP_ID || !env.META_APP_SECRET) return { outcome: 'unknown' };
  try {
    const r = await graph.graphGet('instagram_oembed', { url: post.permalink, fields: 'author_name' },
      { accessToken: `${env.META_APP_ID}|${env.META_APP_SECRET}` });
    return r ? { outcome: 'present' } : { outcome: 'unknown' };      // oEmbed gives no caption
  } catch (err) {
    if (err instanceof G.RateLimitError) throw err;
    if (err instanceof G.TokenError || err instanceof G.PermissionError) return { outcome: 'unknown' };
    if (err.code === 24 || (err.code === 100 && /exist|not found|private/i.test(err.message || ''))) return { outcome: 'deleted' };
    return { outcome: 'unknown' };
  }
}

// Re-reads a changed caption against the cards already found, then lets the database apply it.
async function syncCaption(db, post, caption, deps) {
  const items = Array.isArray(post.items) ? post.items : [];
  let postSold = false, read = null;
  const perItem = [];
  if (!caption.trim() || (L.classifyListingIntent(caption) === 'sale' && !L.captionHasPrice(caption))) {
    postSold = !!caption.trim();     // an empty caption just has nothing to apply
  } else {
    const cards = items.map((it, i) => ({ n: i + 1, image_idx: Number(it.image_idx) || 0,
      label: R.cardLabel({ year: it.year, cardSet: it.card_set, player: it.player, number: it.card_number,
        parallel: it.parallel, grader: it.grader, grade: it.grade }) }));
    const client = deps.claude || R.anthropicClient();
    const res = await R.readCaption({ client, caption, cards });
    if (!res.ok) { console.warn(`[ig-listing-source-check] caption read failed for ${post.id}: ${res.error}`); return { error: res.error }; }
    read = res.read || {};
    if (read.intent === 'sale') postSold = true;
    const byCard = new Map((Array.isArray(read.cards) ? read.cards : []).filter(c => Number.isInteger(c.card)).map(c => [c.card, c]));
    const each = R.okCents(read.each_price_cents);
    items.forEach((it, i) => {
      const c = byCard.get(i + 1);
      const own = c ? R.okCents(c.price_cents) : null;
      perItem.push({ item_id: it.id, sold: !!(c && c.sold), price_cents: own || each || null });
    });
  }
  const summary = read ? { intent: read.intent || null, each_price_cents: R.okCents(read.each_price_cents),
    shipping: read.shipping || null, accepts_offers: R.offersFromText(read.accepts_offers, caption), resynced: true } : null;
  const { data, error } = await db.rpc('ig_sync_caption_service', {
    p_import: post.id, p_caption: caption, p_caption_read: summary, p_items: perItem, p_post_sold: postSold,
  });
  if (error) throw new Error(`caption update failed: ${error.message}`);
  return data || {};
}

exports._internal = { runCheck, lookUp, syncCaption, tagFeed, sha };
