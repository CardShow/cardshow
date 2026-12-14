// Instagram listings, Phase 5: putting cards from a post on sale.
//
// listItems(): after cards are added (ig-import-add.js "Add & list"), ig_import_list_items() gives each card the
//   dealer's listing defaults and what the caption said (offers, shipping, pickup show) and lists it; then the
//   dealer's photos are copied to the public listing-photos bucket for the buyer site.
// autoList(): pilot only. Right after the import job reads a post, cards that are clearly ready are added and
//   listed with no review, and the dealer gets one summary email (once per post). Needs IG_AUTO_LIST_ENABLED=true,
//   MARKETPLACE_ENABLED=true, the pilot switch (marketplace_settings.ig_auto_list_enabled) and the dealer's
//   auto-list toggle; uploads also need "List when ready" ticked. A card qualifies when it was matched (not
//   "needs a look"), the caption gave it its own price, and a graded card's cert number was read. Everything else
//   stays in the review inbox.

// X stack sales (Phase 4): posts read from X auto-list under their own switch (X_AUTO_LIST_ENABLED=true plus
// marketplace_settings.x_auto_list_enabled) and the seller's toggle for that sale or thread; a card offered only for
// trade is never listed; a post with a price conflict or a promo always goes to review.

const { syncListingPhotos } = require('./listing-photos');
const XR = require('./x-post-reader');

const SITE = () => (process.env.MARKETPLACE_SITE_URL || 'https://getcardshow.com').replace(/\/$/, '');

const REASONS = {
  no_price: 'No price yet',
  no_photo: 'No photo',
  photo_uploading: 'Photo still uploading',
  needs_details: 'Needs details',
  trust_flag: 'Stolen or lost report',
  reserved: 'On hold',
  sold: 'Sold',
  not_added: 'Not added yet',
  not_found: 'Not found',
  trade_only: 'For trade only',
};

function marketplaceOn(env = process.env) { return env.MARKETPLACE_ENABLED === 'true'; }
function autoListOn(env = process.env, imp = null) {
  const flag = imp && XR.isXImport(imp) ? env.X_AUTO_LIST_ENABLED : env.IG_AUTO_LIST_ENABLED;
  return flag === 'true' && marketplaceOn(env);
}

// db: the client to call ig_import_list_items with (the dealer's own, or the service role).
// photoDb: a service-role client for the photo copy (optional; skipped without it).
async function listItems({ db, photoDb = null, itemIds }) {
  const { data, error } = await db.rpc('ig_import_list_items', { p_item_ids: itemIds });
  if (error) {
    if (/ig_import_list_items/.test(error.message || '') && /not find|does not exist|PGRST202/i.test(`${error.message} ${error.code}`)) {
      return { error: 'not_set_up', message: 'Listing cards from Instagram is still being set up.' };
    }
    return { error: 'failed', message: 'The cards were added but couldn\'t be listed. Try again from the Marketplace page.' };
  }
  if (data && data.error) return data;
  const out = { listed: data.listed || [], not_listed: (data.not_listed || []).map(n => Object.assign({}, n, { why: REASONS[n.reason] || 'Can\'t list yet' })) };
  const ids = out.listed.map(l => l.inventory_id).filter(Boolean);
  if (photoDb && ids.length) {
    try { out.photos = await syncListingPhotos(photoDb, { ids, limit: ids.length + 5, budgetMs: 6000 }); }
    catch (e) { console.warn('[ig-list] photo sync', e.message); }
  }
  return out;
}

// An item that may be listed with no review.
function autoEligible(it) {
  if (it.status !== 'pending') return false;
  if (it.caption_notes && it.caption_notes.intent === 'trade') return false;
  if (it.price_source !== 'caption_card' || !(Number(it.price_cents) > 0)) return false;
  const graded = it.grader && !/^(raw|ungraded|none)$/i.test(String(it.grader));
  if (graded && !String(it.cert_number || '').trim()) return false;
  return true;
}

function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

// The summary email (Hold - Dealer template, all text in its variables).
function composeSummary(s, where = 'Instagram') {
  const listed = Number(s.listed) || 0, look = Number(s.need_look) || 0, waiting = Number(s.added_not_listed) || 0;
  const headline = listed ? `${plural(listed, 'card', 'cards')} listed from your ${where} post` : `Your ${where} post is ready to review`;
  const parts = [];
  if (listed) parts.push(`${plural(listed, 'card is', 'cards are')} now on sale on CardShow.`);
  if (look) parts.push(`${plural(look, 'card needs', 'cards need')} a look before ${look === 1 ? 'it goes' : 'they go'} on sale.`);
  if (waiting) parts.push(`${plural(waiting, 'card was', 'cards were')} added to your inventory but can't be listed yet (no photo or no price).`);
  parts.push('Open CardShow to review them.');
  return {
    templateEnv: 'LOOPS_HOLD_DEALER_ID',
    vars: { headline, message: parts.join(' '), cardList: s.permalink ? `Post: ${s.permalink}` : '',
            actionUrl: `${SITE()}/app#/s/market/imports`, actionLabel: 'Review in CardShow',
            buyerName: '', buyerContact: '', buyerNote: '', holdEnds: '' },
  };
}

async function sendSummary(db, importId, { fetchImpl = fetch, env = process.env, log = console, where = 'Instagram' } = {}) {
  // Check the email is set up before claiming, so a missing Loops variable doesn't use up this post's one email.
  const key = env.LOOPS_API_KEY, tid = env.LOOPS_HOLD_DEALER_ID;
  if (!key || !tid) {
    log.warn?.(`[ig-auto-list] summary not sent: ${!key ? 'LOOPS_API_KEY' : 'LOOPS_HOLD_DEALER_ID'} is not set`);
    return { sent: false, reason: 'not_set_up' };
  }
  const { data: s, error } = await db.rpc('ig_import_summary_claim_service', { p_import_id: importId });
  if (error) { log.warn?.('[ig-auto-list] summary claim', error.message); return { sent: false, reason: 'claim_failed' }; }
  if (!s) return { sent: false, reason: 'already_sent' };
  const mail = composeSummary(s, where);
  if (!s.email) {
    log.warn?.('[ig-auto-list] summary not sent: the dealer has no email');
    await db.rpc('ig_import_summary_release_service', { p_import_id: importId }).catch(() => {});
    return { sent: false, reason: 'no_email' };
  }
  try {
    const r = await fetchImpl('https://app.loops.so/api/v1/transactional', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactionalId: tid, email: s.email, dataVariables: mail.vars }),
    });
    if (!r.ok) throw new Error(`loops ${r.status}`);
    return { sent: true };
  } catch (e) {
    log.warn?.('[ig-auto-list] summary send failed', e.message);
    await db.rpc('ig_import_summary_release_service', { p_import_id: importId }).catch(() => {});
    return { sent: false, reason: 'send_failed' };
  }
}

// db: service-role client. addItems: ig-import-add.js's addItems.
async function autoList(db, imp, { addItems, base, fetchImpl = fetch, env = process.env, log = console } = {}) {
  if (!autoListOn(env, imp)) return { skipped: 'off' };
  const { data: ok, error: okErr } = await db.rpc('ig_import_auto_list_ok_service', { p_import_id: imp.id });
  if (okErr) { log.warn?.('[ig-auto-list] check', okErr.message); return { skipped: 'check_failed' }; }
  if (!ok) return { skipped: 'not_allowed' };
  const { data: items, error } = await db.from('listing_import_items')
    .select('id, status, price_source, price_cents, grader, cert_number, caption_notes').eq('import_id', imp.id);
  if (error) { log.warn?.('[ig-auto-list] items', error.message); return { skipped: 'items_failed' }; }
  const ids = (items || []).filter(autoEligible).map(it => it.id);
  if (!ids.length) return { skipped: 'nothing_ready' };
  const added = await addItems({ rpcDb: db, itemIds: ids, ownerId: imp.seller_id, base, trigger: 'instagram', fetchImpl });
  if (added.error) { log.warn?.('[ig-auto-list] add', added.error); return { skipped: 'add_failed' }; }
  const toList = [...(added.added || []).filter(a => !a.flagged), ...(added.duplicates || [])].map(a => a.item_id);
  const listed = toList.length ? await listItems({ db, photoDb: db, itemIds: toList }) : { listed: [], not_listed: [] };
  const mail = await sendSummary(db, imp.id, { fetchImpl, env, log, where: XR.isXImport(imp) ? 'X' : 'Instagram' });
  return { added: (added.added || []).length, duplicates: (added.duplicates || []).length,
           listed: (listed.listed || []).length, email: mail };
}

module.exports = { listItems, autoList, autoEligible, composeSummary, sendSummary, marketplaceOn, autoListOn, REASONS };
