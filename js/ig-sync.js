// ig-sync.js — Instagram listings, Phase 6: what changed on the dealer's Instagram posts.
// The daily check (ig-listing-source-check.js) leaves notices (ig_sync_notices()):
//   post_deleted   → "Your post was deleted, so 3 listings were taken down."  Re-list / Keep them down
//   post_sold      → "Your post says 2 cards sold, so they're off sale."      Log the sale (Sell Drawer) per card
//   price_updated  → "Price updated from your post"                           also noted in Edit Card
//   mark_post_sold → "2 cards from your post sold. Mark your post sold."      View on Instagram
// Shown on Home (Needs you) and at the top of the review screen (#/s/import/review). Nothing is marked sold here.
// Loaded after js/ig-review.js; wraps its load / reset / draw so the notices refresh with the review count.

let _igs = [];                     // open notices
let _igsAvailable = true;          // false before the Phase 6 migration
const _igsBusy = {};

function _igsOn() { return typeof _igrOn === 'function' && _igrOn(); }
function _igsEsc(s) { return typeof _igrEsc === 'function' ? _igrEsc(s) : String(s ?? ''); }
function _igsMoney(c) { return typeof _igrMoney === 'function' ? _igrMoney(c) : '$' + (c / 100); }
// X imports (stack sales, Phase 6) use the same notices; only the wording differs.
function _igsIsX(n) { return /^x_/.test(String(n && n.source || '')); }
function _igsWhere(n) { return _igsIsX(n) ? 'X' : 'Instagram'; }
function _igsPlural(n, w) { return `${n} ${w}${n === 1 ? '' : 's'}`; }
function _igsCardIdx(id) { return (typeof inventory !== 'undefined' ? inventory : []).findIndex(c => c && c._dbId === id); }

async function igSyncLoad() {
  if (!_igsOn() || !_igsAvailable || typeof db === 'undefined' || !currentSeller) return;
  try {
    const { data, error } = await db.rpc('ig_sync_notices');
    if (error) throw error;
    _igs = Array.isArray(data) ? data : [];
  } catch (e) {
    if (/could not find the function|PGRST202/i.test(String(e && (e.message || e.code) || ''))) { _igsAvailable = false; _igs = []; }
  }
}
function igSyncReset() { _igs = []; _igsAvailable = true; Object.keys(_igsBusy).forEach(k => delete _igsBusy[k]); }
function igSyncNotices() { return _igsOn() ? _igs : []; }

// Cards still waiting for the dealer in a notice.
function _igsOpenCards(n) {
  const cards = n.cards || [];
  if (n.kind === 'post_sold') return cards.filter(c => c.status !== 'Sold');
  if (n.kind === 'post_deleted') return cards.filter(c => c.status !== 'Sold' && c.listing_status !== 'active');
  return cards;
}

function _igsText(n) {
  const k = (n.cards || []).length;
  const open = _igsOpenCards(n).length;
  switch (n.kind) {
    case 'post_deleted': return { title: `Your ${_igsWhere(n)} post was deleted, so ${_igsPlural(k, 'listing')} ${k === 1 ? 'was' : 'were'} taken down`,
      meta: 'The cards are still in your inventory. Re-list them?' };
    case 'post_sold': return { title: `Your ${_igsWhere(n)} post says ${_igsPlural(k, 'card')} sold, so ${k === 1 ? 'it\'s' : 'they\'re'} off sale`,
      meta: open ? 'Log the sale so your report is right' : 'All logged' };
    case 'price_updated': return { title: `Price updated from your ${_igsWhere(n)} post on ${_igsPlural(k, 'card')}`,
      meta: 'Your post has a new price, so the asking price changed' };
    case 'mark_post_sold': return { title: `${_igsPlural(k, 'card')} from your ${_igsWhere(n)} post sold`,
      meta: 'Mark your post sold so buyers don\'t ask about it' };
  }
  return { title: `Update from your ${_igsWhere(n)} post`, meta: '' };
}

// Rows for Home → Needs you (seller-shell.js).
function igSyncNeedsRows() {
  return igSyncNotices().map(n => Object.assign({ n: Math.max(1, (n.cards || []).length), js: "ss2Go('import/review')" }, _igsText(n)));
}

function _igsCardLine(n, c) {
  const code = c.stock_code ? `<span class="igs-code">${_igsEsc(c.stock_code)}</span> ` : '';
  let right = '';
  if (n.kind === 'price_updated') {
    const d = (n.detail || {})[c.id];
    right = d ? `${_igsMoney(Number(d.from_cents))} → <b>${_igsMoney(Number(d.to_cents))}</b>` : '';
  } else if (n.kind === 'post_sold') {
    right = c.status === 'Sold' ? 'Sale logged'
      : `<button type="button" class="btn btn-ghost igs-btn" onclick="igSyncLogSale('${c.id}')">Log the sale</button>`;
  } else if (c.status === 'Sold') right = 'Sold';
  else if (c.listing_status === 'active') right = 'On sale';
  else if (c.listing_status === 'reserved') right = 'On hold';
  else if (n.kind === 'post_deleted') right = 'Taken down';
  return `<div class="igs-card"><span class="igs-card-title">${code}${_igsEsc(c.title || 'Card')}</span><span class="igs-card-right">${right}</span></div>`;
}

function _igsNoticeHTML(n) {
  const t = _igsText(n);
  const busy = _igsBusy[n.id];
  const post = n.permalink ? `<a class="mk-link" href="${_igsEsc(n.permalink)}" target="_blank" rel="noopener">View on ${_igsWhere(n)}</a>` : '';
  const open = _igsOpenCards(n).length;
  let actions = '';
  if (n.kind === 'post_deleted') {
    actions = open ? `<button type="button" class="btn btn-primary igs-btn" ${busy ? 'disabled' : ''} onclick="igSyncRelist('${n.id}')">${busy ? 'Listing…' : `Re-list ${open === 1 ? 'it' : open}`}</button>
      <button type="button" class="btn btn-ghost igs-btn" onclick="igSyncDismiss('${n.id}')">Keep ${open === 1 ? 'it' : 'them'} down</button>`
      : `<button type="button" class="btn btn-ghost igs-btn" onclick="igSyncDismiss('${n.id}')">Done</button>`;
  } else if (n.kind === 'post_sold') {
    actions = `<button type="button" class="btn btn-ghost igs-btn" onclick="igSyncDismiss('${n.id}')">${open ? 'Not sold, close this' : 'Done'}</button>`;
  } else if (n.kind === 'price_updated') {
    actions = `<button type="button" class="btn btn-ghost igs-btn" onclick="igSyncDismiss('${n.id}')">Got it</button>`;
  } else {
    actions = `${n.permalink ? `<a class="btn btn-primary igs-btn" href="${_igsEsc(n.permalink)}" target="_blank" rel="noopener" onclick="igSyncDismiss('${n.id}')">Open my post</a>` : ''}
      <button type="button" class="btn btn-ghost igs-btn" onclick="igSyncDismiss('${n.id}')">Done</button>`;
  }
  return `<div class="ss2-card igs-notice" data-notice="${n.id}">
    <div class="igs-title">${_igsEsc(t.title)}</div>
    <div class="ss2-row-meta">${_igsEsc(t.meta)} ${post}</div>
    <div class="igs-cards">${(n.cards || []).map(c => _igsCardLine(n, c)).join('')}</div>
    <div class="igs-actions">${actions}</div></div>`;
}

// Section at the top of the review screen.
function igSyncHTML() {
  const list = igSyncNotices();
  if (!list.length) return '';
  const where = list.every(_igsIsX) ? 'X posts' : list.some(_igsIsX) ? 'posts' : 'Instagram posts';
  return `<div class="igs-section"><div class="ss2-card-title">Updates from your ${where}</div>${list.map(_igsNoticeHTML).join('')}</div>`;
}

async function _igsAfter(reloadInventory) {
  await igSyncLoad();
  if (reloadInventory && typeof imReloadAfter === 'function') await imReloadAfter();
  if (typeof _igrDraw === 'function' && document.getElementById('igReviewRoot')) _igrDraw();
  if (typeof ss2Refresh === 'function') ss2Refresh();
}

async function igSyncDismiss(id) {
  try {
    const { error } = await db.rpc('ig_sync_notice_dismiss', { p_id: id });
    if (error) throw error;
  } catch (e) { showToast('Couldn\'t close that. Check your signal and try again.', 'var(--danger)'); return; }
  _igs = _igs.filter(n => n.id !== id);
  await _igsAfter(false);
}

async function igSyncRelist(id) {
  if (_igsBusy[id]) return;
  _igsBusy[id] = true; _igsAfter(false);
  let res = null;
  try {
    const { data, error } = await db.rpc('ig_sync_relist', { p_id: id });
    if (error) throw error;
    res = data || {};
  } catch (e) { showToast('Couldn\'t re-list those cards. Check your signal and try again.', 'var(--danger)'); }
  delete _igsBusy[id];
  if (res) {
    const listed = Array.isArray(res.published) ? res.published.length : 0;
    const skipped = Array.isArray(res.skipped) ? res.skipped : [];
    const why = { no_price: 'no price', no_photo: 'no photo', photo_uploading: 'photo still uploading', sold: 'sold',
      reserved: 'on hold', trust_flag: 'stolen or lost report', needs_details: 'needs details', not_found: 'not found' };
    let msg = listed ? `${_igsPlural(listed, 'card')} back on sale` : 'No cards were listed';
    if (skipped.length) msg += ` · not listed: ${skipped.map(s => why[s.reason] || s.reason).join(', ')}`;
    showToast(msg);
    if (listed && typeof mkSyncPhotos === 'function') { try { mkSyncPhotos(res.published); } catch (_) {} }
  }
  await _igsAfter(!!res);
}

// Opens the Sell Drawer for a card the post says sold. Nothing is recorded until the dealer confirms there.
function igSyncLogSale(cardId) {
  const idx = _igsCardIdx(cardId);
  if (idx < 0) { showToast('That card isn\'t loaded yet. Try again in a moment.'); return; }
  if (inventory[idx].Status === 'Sold') { showToast('That sale is already logged.'); return; }
  if (typeof openSellDrawer === 'function') openSellDrawer(idx);
}

// "Price updated from your post" in Edit Card.
function igSyncPriceNote(card) {
  const id = card && card._dbId;
  if (!id) return null;
  for (const n of igSyncNotices()) {
    if (n.kind !== 'price_updated') continue;
    const d = (n.detail || {})[id];
    if (d) return `Price updated from your Instagram post (was ${_igsMoney(Number(d.from_cents))})`;
  }
  return null;
}

// ── Hooks into ig-review.js and Edit Card ──
(function () {
  if (typeof igReviewLoad === 'function') {
    const load = igReviewLoad;
    igReviewLoad = async function (opts) { await igSyncLoad(); return load(opts); };
  }
  if (typeof igReviewReset === 'function') {
    const reset = igReviewReset;
    igReviewReset = function () { igSyncReset(); return reset(); };
  }
  // openCEM is in app.html's main script, which loads after this file: wrap it once the page has loaded.
  window.addEventListener('DOMContentLoaded', () => {
  if (typeof openCEM === 'function' && !openCEM._igs) {
    const open = openCEM;
    openCEM = function (idx) {
      const r = open.apply(this, arguments);
      try {
        const old = document.getElementById('igsPriceNote');
        if (old) old.remove();
        const note = igSyncPriceNote(typeof inventory !== 'undefined' ? inventory[idx] : null);
        const price = document.getElementById('cem_price');
        if (note && price && price.parentElement) {
          const el = document.createElement('div');
          el.id = 'igsPriceNote'; el.className = 'igs-price-note'; el.textContent = note;
          price.parentElement.appendChild(el);
        }
      } catch (_) {}
      return r;
    };
    openCEM._igs = true;
  }
  });
})();
