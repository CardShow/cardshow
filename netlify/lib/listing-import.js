// listing-import.js — shared code for "Instagram posts to inventory and marketplace listings"
// (spec v1, 2026-12-04; Phase 0 report: docs/ig-listings-phase0.md).
//
// Phase 1: account verification. A dealer gets a code (ig_start_verification) and posts it in
// the caption of a post that tags @cardshow.io in the photo. The tag collector finds it here and
// calls ig_complete_verification_service with the service key.
// Phase 2: a verified, opted-in dealer's tagged post is sorted into listing / sale / other
// (classifyListingIntent). Listing posts become listing_imports (createTagImport); the rest go
// through the sale pipeline exactly as before.

// CS- plus 5 characters from the same alphabet the database uses (no I, L, O, 0, 1).
const CODE_RE = /\bCS-([A-HJKMNP-Z2-9]{5})\b/gi;

function enabled() {
  return process.env.IG_LISTINGS_ENABLED === 'true';
}
// The import job reads Instagram posts and X stack sale posts alike: it runs when either is switched on.
function readerEnabled() {
  return enabled() || process.env.X_LISTINGS_ENABLED === 'true';
}

// Every distinct code in a raw caption, uppercased. At most 3 (nobody needs more).
function extractVerifyCodes(caption) {
  const out = [];
  const text = String(caption || '');
  let m;
  CODE_RE.lastIndex = 0;
  while ((m = CODE_RE.exec(text)) && out.length < 3) {
    const code = `CS-${m[1].toUpperCase()}`;
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

// Tries each code in the caption for this poster. Returns { verified: true, seller_id } on the
// first match, { verified: false, tried, errors } otherwise, or null when there is nothing to try.
async function tryVerifyFromCaption(db, username, caption, igUserId = null) {
  const codes = extractVerifyCodes(caption);
  const user = String(username || '').trim();
  if (!codes.length || !user) return null;
  const errors = [];
  for (const code of codes) {
    const { data, error } = await db.rpc('ig_complete_verification_service',
      { p_username: user, p_code: code, p_ig_user_id: igUserId });
    if (error) { errors.push(error.message); continue; }
    if (data?.ok) return { verified: true, seller_id: data.seller_id };
    errors.push(data?.error || 'no_match');
  }
  return { verified: false, tried: codes.length, errors };
}

// ── Phase 2: post intent ─────────────────────────────────────────────────────
// Only called for verified, opted-in dealers; the sale pipeline's captionFilter() is unchanged.
// Words that say the cards are for sale (not a price alone).
const LISTING_WORDS_RE = new RegExp([
  'for sale', '(?:still )?available', 'avail', 'dm (?:me )?(?:to buy|for (?:price|prices|pricing)|if interested)?',
  'dms? (?:are )?open', 'pm (?:me|for price)', 'hmu', 'taking offers', 'open to offers', '(?:or )?best offer', 'obo',
  'firm', 'price drop', 'price(?:d)? to (?:sell|move)', 'shipped', 'ships? free', 'free ship(?:ping)?', '\\+ ?ship(?:ping)?',
  'plus ship(?:ping)?', 'pick ?up (?:at|@)', 'local pick ?up', 'make (?:me )?an offer', 'first to (?:claim|comment)',
  'claim(?:ed)? in (?:the )?comments', 'up for grabs', 'selling', 'listed',
].map(w => `\\b${w}\\b`).join('|'), 'i');
const PRICE_RE = /\$\s?\d|\b\d{1,5}\s?(?:shipped|obo|firm|each|ea)\b|\b(?:asking|price:?|bin)\s?\$?\s?\d/i;
const SOLD_RE = /\b(sold|sold to|closed (out )?(the|a|this) deal|let (it|this|her|him) go|cashed out|in\s*\/\s*out|pending)\b/i;
// Auctions, breaks and giveaways aren't fixed-price listings.
const NOT_LISTING_RE = /\b(auction|bid(s|ding)?|break(s)?|giveaway|raffle|spots? (left|open))\b/i;

// 'listing' | 'sale' | 'other'. A post with both sold and listing words ("2 sold, rest available")
// is a listing; review sorts out the sold cards.
function classifyListingIntent(caption) {
  const text = String(caption || '').replace(/\s+/g, ' ').trim();
  if (!text) return 'other';
  const listingWords = LISTING_WORDS_RE.test(text);
  if (SOLD_RE.test(text) && !listingWords) return 'sale';
  if (NOT_LISTING_RE.test(text)) return 'other';
  if (listingWords || PRICE_RE.test(text)) return 'listing';
  return 'other';
}

// A price anywhere in the caption ("$80", "80 shipped", "asking 80").
function captionHasPrice(caption) { return PRICE_RE.test(String(caption || '')); }

// The dealer behind an Instagram username, if verified, opted in and not revoked; else null.
async function listingAccountFor(db, username) {
  const user = String(username || '').trim();
  if (!user) return null;
  const { data, error } = await db.rpc('ig_listing_account_service', { p_username: user });
  if (error) {
    if (!/could not find the function|does not exist/i.test(error.message || '')) console.warn('[listing-import] account lookup failed:', error.message);
    return null;
  }
  return data && data.ok ? { sellerId: data.seller_id, autoList: !!data.auto_list } : null;
}

// Photos of a listing import go in the dealer's own folder of the private card-captures bucket.
const CAPTURE_BUCKET = 'card-captures';
function importImagePath(sellerId, importId, idx, mediaType) {
  const ext = mediaType === 'image/png' ? 'png' : mediaType === 'image/webp' ? 'webp' : 'jpg';
  return `${sellerId}/imports/${importId}/${idx}.${ext}`;
}

// Stores the photos (already downloaded: [{buf, mediaType}]) and records the import.
// Returns { importId, already, images } or throws. Removes its photos if the import isn't created.
async function createTagImport(db, { sellerId, item, permalink, postedAt, photos }) {
  const importId = require('crypto').randomUUID();
  const images = [];
  for (const p of photos.slice(0, 10)) {
    const idx = images.length;
    const path = importImagePath(sellerId, importId, idx, p.mediaType);
    const { error } = await db.storage.from(CAPTURE_BUCKET).upload(path, p.buf, { contentType: p.mediaType, upsert: true });
    if (error) throw new Error(`photo upload failed: ${error.message}`);
    images.push({ idx, path, media_type: p.mediaType });
  }
  const cleanup = () => images.length && db.storage.from(CAPTURE_BUCKET).remove(images.map(i => i.path)).catch(() => {});
  const { data, error } = await db.rpc('ig_import_create_service', { p_args: {
    seller_id: sellerId, import_id: importId, external_id: String(item.id), permalink,
    caption: item.caption || null, posted_at: postedAt, images } });
  if (error || !data || data.error) {
    await cleanup();
    throw new Error(`import not created: ${(error && error.message) || (data && data.error) || 'no answer'}`);
  }
  if (data.already) await cleanup();
  return { importId: data.import && data.import.id, already: !!data.already, images: data.already ? 0 : images.length };
}

// The import job (ig-listing-import-background.js) only answers this header: sha256 of a fixed label and the
// service key, so nothing new has to be configured and the key itself never travels.
const JOB_FN = 'ig-listing-import-background';
function jobToken(key = process.env.SUPABASE_SERVICE_KEY || '') {
  return require('crypto').createHash('sha256').update('ig-listing-import:' + key).digest('hex');
}
// Starts the import job (one import, or every import that's due). Background functions answer 202 at once.
// Returns true when the request was accepted; the 10-minute sweep picks up anything a failed kick missed.
async function kickImportJob(base, importId = null, fetchImpl = fetch) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!key || !base) return false;
  try {
    const r = await fetchImpl(`${base.replace(/\/$/, '')}/.netlify/functions/${JOB_FN}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cardshow-ig-import': jobToken(key) },
      body: JSON.stringify(importId ? { import_id: importId } : {}), signal: AbortSignal.timeout(5000) });
    return r.status === 202 || r.ok;
  } catch (e) {
    console.warn('[listing-import] job kick failed:', e.message);
    return false;
  }
}

module.exports = { enabled, readerEnabled, extractVerifyCodes, tryVerifyFromCaption, CODE_RE,
  classifyListingIntent, captionHasPrice, listingAccountFor, createTagImport, importImagePath, CAPTURE_BUCKET,
  jobToken, kickImportJob, JOB_FN };
