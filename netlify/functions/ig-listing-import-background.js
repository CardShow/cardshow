// Netlify Background Function: ig-listing-import-background. Instagram listings, Phase 3: turns a listing
// import (a tagged post, an upload, an Android share or an assistant's photos) into listing_import_items
// for the dealer to review. Nothing goes into inventory here (Phase 4).
//
// POST {} (every import that's due) or { import_id } with header x-cardshow-ig-import =
// sha256('ig-listing-import:' + SUPABASE_SERVICE_KEY) (netlify/lib/listing-import.js jobToken). Sent by the
// tag collector, ig-import-now.js (the app, after an upload), mcp-seller.js (after an assistant's photos
// arrive) and the 10-minute sweep. Needs IG_LISTINGS_ENABLED=true.
//
// Per import (claimed with ig_import_claim_service, one job per import):
//   1. A caption that plainly says sold and gives no price ("SOLD", classifyListingIntent 'sale') stops at once:
//      intent 'sale', ignored. With prices ("1. Wemby SOLD 2. Skenes $80") Claude reads it card by card.
//   2. Each photo: fetched if it's a link (https, public hosts, 3.5 MB), read only from this dealer's own
//      import folder, made upright and resized, read by Claude, cross-checked by CardSight while this month's
//      import budget lasts. js/card-match.js pairs the two like the phone's case scan.
//   3. The caption: Claude reads prices, lots, offers, shipping and pickup (netlify/lib/listing-reader.js).
//      If it says the cards sold, the import is ignored and nothing is stored.
//   4. A crop per card goes to card-captures/<seller>/<capture>/crop.jpg as a card_captures row
//      (entry_point 'instagram'); the items are written with ig_import_finish_service.
// API trouble (rate limits, timeouts) retries with backoff, 5 tries in all; a photo Claude can't read
// is skipped; no cards at all fails the import with a reason the dealer sees.
// X posts (X stack sales Phase 4, netlify/lib/x-post-reader.js): CardSight only for slabs and $50+ posts, the post
// read with the X rules (order, grid labels, trade / looking for, SOLD/SPF, promos), and a post with no cards or only
// "looking for" cards ends as ignored instead of failed.

const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const L = require('../lib/listing-import');
const R = require('../lib/listing-reader');
const CardMatch = require('../../js/card-match.js');
const { imageType, fetchPhoto, MAX_BYTES } = require('../lib/photo-fetch');
const P = require('../lib/social-pipeline');
const AL = require('../lib/ig-auto-list');
const XR = require('../lib/x-post-reader');

const BUCKET = 'card-captures';
const TIME_BUDGET_MS = 12 * 60 * 1000;   // background functions get 15 minutes
const PHOTO_CONCURRENCY = 2;
const BATCH = 3;

class RetryLater extends Error {}
class GiveUp extends Error {}

function header(event, name) {
  const h = event.headers || {};
  return h[name] || Object.entries(h).find(([k]) => k.toLowerCase() === name)?.[1] || '';
}

async function rpc(db, fn, args) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

// The photo bytes for one image row, from this dealer's own import folder only. A link is fetched first and
// stored there.
async function loadImage(db, imp, row, deps) {
  const folder = `${imp.seller_id}/imports/${imp.id}/`;
  let path = row.storage_path;
  if (!path && row.source_url) {
    let buf;
    try { buf = await fetchPhoto(row.source_url, deps.fetchImpl, deps.checkUrl); }
    catch (e) { return { error: `Photo ${row.idx + 1}: ${String(e.message || 'couldn\'t fetch it').slice(0, 80)}` }; }
    const type = imageType(buf);
    if (!type) return { error: `Photo ${row.idx + 1} isn't a JPEG, PNG or WebP image` };
    path = L.importImagePath(imp.seller_id, imp.id, row.idx, type);
    const { error } = await db.storage.from(BUCKET).upload(path, buf, { contentType: type, upsert: true });
    if (error) throw new RetryLater('Couldn\'t save a photo');
    await db.from('listing_import_images').update({ storage_path: path, media_type: type })
      .eq('import_id', imp.id).eq('idx', row.idx);
    return { buf, type };
  }
  if (!path || !path.startsWith(folder) || path.includes('..')) return { error: `Photo ${row.idx + 1} is missing` };
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (error || !data) {
    if (/not.?found|404/i.test(String(error && (error.message || error.statusCode)))) return { error: `Photo ${row.idx + 1} is missing` };
    throw new RetryLater('Couldn\'t load a photo');
  }
  const buf = Buffer.from(await data.arrayBuffer());
  if (buf.length > MAX_BYTES * 2) return { error: `Photo ${row.idx + 1} is too large` };
  const type = imageType(buf);
  if (!type) return { error: `Photo ${row.idx + 1} isn't a JPEG, PNG or WebP image` };
  return { buf, type };
}

// One photo → built items with their crops (in memory), or an error note.
async function readPhoto(db, imp, row, deps) {
  const loaded = await loadImage(db, imp, row, deps);
  if (loaded.error) return { idx: row.idx, error: loaded.error, items: [] };
  let photo;
  try { photo = await R.normalizePhoto(deps.sharp, loaded.buf); }
  catch (_) { return { idx: row.idx, error: `Photo ${row.idx + 1} couldn't be opened`, items: [] }; }

  const canCardSight = !!(process.env.CARDSIGHT_API_KEY || deps.cardsightHandler);
  const cardSight = () => R.readCardSight({ image: photo.buf, mediaType: photo.mediaType, handler: deps.cardsightHandler || require('./cardsight-identify').handler });
  let claude, detections = [], useCardSight = false;
  if (XR.isXImport(imp)) {
    // X: Claude first; CardSight only for a slab or a post priced at $50 or more (stack posts are many cheap cards).
    claude = await R.readCards({ client: deps.claude, image: photo.buf, mediaType: photo.mediaType });
    if (canCardSight && (!claude.ok || XR.wantCardSight(claude.cards, imp.caption))) {
      useCardSight = await rpc(db, 'ig_cardsight_claim_service', {}).catch(() => false);
      if (useCardSight) detections = await cardSight();
    }
  } else {
    useCardSight = canCardSight && await rpc(db, 'ig_cardsight_claim_service', {}).catch(() => false);
    [claude, detections] = await Promise.all([
      R.readCards({ client: deps.claude, image: photo.buf, mediaType: photo.mediaType }),
      useCardSight ? cardSight() : Promise.resolve([]),
    ]);
  }
  if (!claude.ok && claude.retry) throw new RetryLater('Card reading is busy right now');
  if (!claude.ok && !detections.length) {
    return { idx: row.idx, error: `Photo ${row.idx + 1}: ${claude.error === 'too_many_cards' ? 'too many cards in one photo' : 'couldn\'t read the cards'}`, items: [] };
  }
  // Cards in the background (a display case behind the card for sale) are left out; prices written on the photo
  // stay with their card. buildItems keeps Claude's cards in order, so built[i] is kept[i].
  const pc = claude.ok ? R.photoCards(claude.cards, claude.photoText) : { cards: [], prices: [], dropped: 0, offers: null };
  const built = CardMatch.buildItems(pc.cards, detections);
  const items = [];
  for (let i = 0; i < built.length; i++) {
    const b = built[i];
    const crop = await R.cropCard(deps.sharp, photo, b.box);
    items.push({ built: b, crop, crossChecked: useCardSight, photoPrice: i < pc.prices.length ? pc.prices[i] : null, photoOffers: pc.offers });
  }
  return { idx: row.idx, items, cardsight: useCardSight, photoText: claude.ok ? claude.photoText : '', background: pc.dropped };
}

async function mapLimit(list, n, fn) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); }
  }));
  return out;
}

async function storeCrops(db, imp, items) {
  for (const it of items) {
    const captureId = R.stableUuid(imp.id, it.image_idx, it.n);
    const cropKey = `${imp.seller_id}/${captureId}/crop.jpg`;
    const { error: upErr } = await db.storage.from(BUCKET).upload(cropKey, it._crop, { contentType: 'image/jpeg', upsert: true });
    if (upErr) throw new RetryLater('Couldn\'t save a card photo');
    const top = it.identification.candidates[0] || {};
    const { error } = await db.from('card_captures').upsert({
      id: captureId, seller_id: imp.seller_id, entry_point: 'instagram', crop_key: cropKey, original_key: null,
      catalog_card_id: top.catalog_card_id || null, cert_number: it.cert_number, grader: it.grader, grade: it.grade,
      confidence: it.status === 'pending' ? 'high' : 'low',
      identification: { source: 'instagram', import_id: imp.id, image_idx: it.image_idx, ...it.identification },
      status: 'unattached', uploaded_at: new Date().toISOString(),
    }, { onConflict: 'id' });
    if (error) throw new RetryLater('Couldn\'t save a card photo record');
    it.crop_capture_id = captureId;
  }
}

async function finishIgnored(db, imp, intent, by, message) {
  await rpc(db, 'ig_import_finish_service', { p_import_id: imp.id, p_status: 'ignored', p_intent: intent, p_items: [],
    p_caption_read: { intent: by === 'no_cards' ? 'other' : intent, by }, p_error: message });
}

async function processImport(db, imp, deps) {
  const isX = XR.isXImport(imp);
  // 1. A post that says sold belongs to the sale pipeline.
  if (imp.caption && L.classifyListingIntent(imp.caption) === 'sale' && !L.captionHasPrice(imp.caption)) {
    await rpc(db, 'ig_import_finish_service', { p_import_id: imp.id, p_status: 'ignored', p_intent: 'sale', p_items: [],
      p_caption_read: { intent: 'sale', by: 'rule' }, p_error: 'This post says the cards sold, so no cards were added.' });
    return { status: 'ignored', reason: 'sold' };
  }
  // 2. Photos.
  const { data: rows, error } = await db.from('listing_import_images').select('*').eq('import_id', imp.id).order('idx');
  if (error) throw new RetryLater('Couldn\'t load the photos');
  if (!rows || !rows.length) throw new GiveUp('This post has no photos to read.');
  const photos = await mapLimit(rows, PHOTO_CONCURRENCY, row => readPhoto(db, imp, row, deps));
  let n = 0;
  const items = [];
  for (const p of photos) {
    for (const it of p.items) {
      n += 1;
      items.push(Object.assign(R.itemFields(it.built, { imageIdx: p.idx, n, crossChecked: it.crossChecked }),
        { _crop: it.crop, photo_price_cents: it.photoPrice, photo_offers: it.photoOffers }));
    }
  }
  const photoErrors = photos.filter(p => p.error).map(p => p.error);
  if (!items.length && isX && photoErrors.length < rows.length) {
    // X posts are often chatter with a photo (a mail day, a pack): no cards is a normal outcome, not a failure.
    await finishIgnored(db, imp, 'other', 'no_cards', 'No cards for sale in this post.');
    return { status: 'ignored', reason: 'no_cards' };
  }
  if (!items.length) throw new GiveUp(photoErrors.length === rows.length && photoErrors[0] ? photoErrors.join(' · ').slice(0, 280)
    : 'We couldn\'t find any cards in these photos.');

  // 3. Caption.
  let read = null, captionError = null;
  let houseRules = null;
  if (imp.caption && imp.caption.trim()) {
    const cards = items.map(it => ({ n: it.n, image_idx: it.image_idx, label: R.cardLabel({ player: it.player, year: it.year, cardSet: it.card_set, number: it.card_number, parallel: it.parallel, grader: it.grader, grade: it.grade }) }));
    const cap = isX ? await XR.readXCaption({ client: deps.claude, caption: imp.caption, cards })
      : await R.readCaption({ client: deps.claude, caption: imp.caption, cards });
    if (!cap.ok && cap.retry) throw new RetryLater('Caption reading is busy right now');
    if (cap.ok) read = cap.read; else captionError = cap.error;
  }
  if (read && read.intent === 'sale') {
    await rpc(db, 'ig_import_finish_service', { p_import_id: imp.id, p_status: 'ignored', p_intent: 'sale', p_items: [],
      p_caption_read: { intent: 'sale', by: 'claude' }, p_error: 'This post says the cards sold, so no cards were added.' });
    return { status: 'ignored', reason: 'sold' };
  }
  if (isX && read && read.intent === 'want') {
    await finishIgnored(db, imp, 'other', 'want', 'This post is looking for cards, so nothing was added.');
    return { status: 'ignored', reason: 'want' };
  }
  const shows = read && read.pickup ? await rpc(db, 'ig_dealer_pickup_shows_service', { p_seller: imp.seller_id }).catch(() => []) : [];
  if (isX) houseRules = await rpc(db, 'x_house_rules_service', { p_seller: imp.seller_id }).catch(() => null);
  const applied = isX ? XR.applyXCaption(items, read, shows, imp.caption, { houseRules })
    : R.applyCaption(items, read, shows, imp.caption);
  if (isX && !applied.items.length) {
    await finishIgnored(db, imp, 'other', 'want', 'This post is looking for cards, so nothing was added.');
    return { status: 'ignored', reason: 'want' };
  }

  // 4. Crops and items.
  await storeCrops(db, imp, applied.items);
  const post = Object.assign({}, applied.post, {
    cards: applied.items.length, photo_errors: photoErrors, caption_error: captionError,
    cross_checked: photos.some(p => p.cardsight),
    photo_text: photos.map(p => p.photoText).filter(Boolean),
    background_cards: photos.reduce((a, p) => a + (p.background || 0), 0),
  });
  const out = await rpc(db, 'ig_import_finish_service', { p_import_id: imp.id, p_status: 'ready',
    p_intent: read && read.intent === 'other' ? 'other' : 'listing',
    p_items: applied.items.map(it => { const x = Object.assign({}, it); delete x._crop; delete x.n; delete x.photo_price_cents; delete x.photo_offers; return x; }),
    p_caption_read: post, p_error: photoErrors.length ? photoErrors.join(' · ').slice(0, 280) : null });
  if (out && out.error) throw new Error(`finish: ${out.error}`);
  return { status: 'ready', items: applied.items.length };
}

async function runJob(db, { importId = null, deps = {} } = {}) {
  const started = Date.now();
  const summary = { claimed: 0, ready: 0, ignored: 0, retry: 0, failed: 0 };
  const sharp = deps.sharp || require('sharp');
  const claude = deps.claude || R.anthropicClient();
  const d = Object.assign({}, deps, { sharp, claude });
  while (Date.now() - started < TIME_BUDGET_MS) {
    const claimed = await rpc(db, 'ig_import_claim_service', { p_import_id: importId, p_limit: importId ? 1 : BATCH });
    if (!claimed || !claimed.length) break;
    for (const imp of claimed) {
      summary.claimed += 1;
      try {
        const r = await processImport(db, imp, d);
        summary[r.status] += 1;
        if (r.status === 'ready') {
          // Pilot: list the cards that are clearly ready, with no review (netlify/lib/ig-auto-list.js).
          const a = await AL.autoList(db, imp, { addItems: d.addItems || require('./ig-import-add').addItems,
            base: d.base, fetchImpl: d.fetchImpl || fetch, env: d.env || process.env }).catch(e => {
            console.error('[ig-import] auto-list', imp.id, e.message); return null; });
          if (a && a.listed != null) { summary.auto_listed = (summary.auto_listed || 0) + a.listed; }
        }
      } catch (e) {
        const retry = !(e instanceof GiveUp);
        const message = e instanceof GiveUp || e instanceof RetryLater ? e.message : 'Something went wrong reading this post.';
        if (!(e instanceof GiveUp) && !(e instanceof RetryLater)) console.error('[ig-import]', imp.id, e.message);
        const out = await rpc(db, 'ig_import_fail_service', { p_import_id: imp.id, p_error: message, p_retry: retry }).catch(err => {
          console.error('[ig-import] fail_service', imp.id, err.message); return null;
        });
        summary[out && out.status === 'failed' ? 'failed' : 'retry'] += 1;
      }
    }
    if (importId) break;
  }
  return summary;
}

async function handle(event, deps = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY || '';
  if (event.httpMethod !== 'POST' || !key) return { statusCode: 404, body: '' };
  const got = String(header(event, 'x-cardshow-ig-import'));
  const want = L.jobToken(key);
  if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return { statusCode: 403, body: '' };
  if (!L.readerEnabled()) return { statusCode: 202, body: '' };
  let body = {};
  try { body = JSON.parse(event.body || '{}'); } catch { return { statusCode: 400, body: '' }; }
  const importId = body.import_id ? String(body.import_id) : null;
  if (importId && !/^[0-9a-f-]{36}$/i.test(importId)) return { statusCode: 400, body: '' };
  const db = deps.db || createClient(process.env.SUPABASE_URL, key, { auth: { persistSession: false } });
  try {
    const out = await runJob(db, { importId, deps: Object.assign({ base: P.siteBase(event) }, deps) });
    console.log('[ig-import]', importId || 'due', JSON.stringify(out));
  } catch (e) {
    console.error('[ig-import]', importId || 'due', e.message);
  }
  return { statusCode: 202, body: '' };
}

exports.handler = (event) => handle(event);
exports._test = { handle, runJob, processImport, readPhoto, loadImage, RetryLater, GiveUp };
