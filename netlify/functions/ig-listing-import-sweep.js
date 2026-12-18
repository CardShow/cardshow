// Scheduled (every 10 minutes, netlify.toml): Instagram listings, Phase 3.
// - Fails assistant imports whose photos never arrived (24 hours, ig_import_expire_uploads_service).
// - Starts the import job when any import is due: waiting to be read, a retry whose time has come, a day's
//   limit that has passed, or a job that died mid-import. The job itself claims them (no double reads).
// Needs IG_LISTINGS_ENABLED=true and SUPABASE_SERVICE_KEY.

const { createClient } = require('@supabase/supabase-js');
const L = require('../lib/listing-import');
const P = require('../lib/social-pipeline');

async function sweep(db, { base, fetchImpl = fetch } = {}) {
  const out = { expired_uploads: 0, due: 0, kicked: false };
  const { data: expired, error: eErr } = await db.rpc('ig_import_expire_uploads_service');
  if (eErr) console.warn('[ig-import-sweep] expire uploads:', eErr.message); else out.expired_uploads = expired || 0;
  const now = new Date().toISOString();
  const stale = new Date(Date.now() - 15 * 60000).toISOString();
  const { data: due, error } = await db.from('listing_imports').select('id, status, not_before, next_attempt_at, claimed_at')
    .in('status', ['received', 'processing']).limit(200);
  if (error) { out.error = error.message; return out; }
  out.due = (due || []).filter(r => (r.status === 'received' || (r.claimed_at && r.claimed_at < stale))
    && (!r.not_before || r.not_before <= now) && (!r.next_attempt_at || r.next_attempt_at <= now)).length;
  if (out.due) out.kicked = await L.kickImportJob(base, null, fetchImpl);
  return out;
}

exports.handler = async () => {
  if (!L.readerEnabled()) return { statusCode: 200, body: JSON.stringify({ skipped: 'IG_LISTINGS_ENABLED / X_LISTINGS_ENABLED are not true' }) };
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) return { statusCode: 200, body: JSON.stringify({ skipped: 'no service key' }) };
  const db = createClient(url, key, { auth: { persistSession: false } });
  const out = await sweep(db, { base: P.siteBase() });
  console.log('[ig-import-sweep]', JSON.stringify(out));
  return { statusCode: 200, body: JSON.stringify(out) };
};
exports._test = { sweep };
