// listing-import.js — shared code for "Instagram posts to inventory and marketplace listings"
// (spec v1, 2026-12-04; Phase 0 report: docs/ig-listings-phase0.md).
//
// Phase 1: account verification. A dealer gets a code (ig_start_verification) and posts it in
// the caption of a post that tags @cardshow.io in the photo. The tag collector finds it here and
// calls ig_complete_verification_service with the service key.

// CS- plus 5 characters from the same alphabet the database uses (no I, L, O, 0, 1).
const CODE_RE = /\bCS-([A-HJKMNP-Z2-9]{5})\b/gi;

function enabled() {
  return process.env.IG_LISTINGS_ENABLED === 'true';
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

module.exports = { enabled, extractVerifyCodes, tryVerifyFromCaption, CODE_RE };
