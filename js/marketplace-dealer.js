// CardShow Marketplace — dealer listing controls (Phase 1, step 1). See CLAUDE.md "CardShow Marketplace".
// Dealers choose which cards go on the marketplace, and how buyers may make offers or get the card.
// Listing status only ever changes through the database functions publish_listings() / delist_listings()
// (never written from here). Offer settings (min_offer_cents, auto_accept_cents, accepts_offers,
// sale_modes) are plain columns on the seller's own inventory rows. Loaded after js/quick-bar.js.

// On for every seller since 2026-12-09. One browser can still be switched: ?marketplace=0 hides it,
// ?marketplace=1 shows it, ?marketplace=default follows the constant again (localStorage marketplaceTest).
const MARKETPLACE_UI_LAUNCHED = true;

function mkEnabled() {
  try {
    const t = localStorage.getItem('marketplaceTest');
    if (t === '1') return true;
    if (t === '0') return false;
  } catch (_) {}
  return MARKETPLACE_UI_LAUNCHED;
}
(function mkReadTestSwitch() {
  try {
    const v = new URLSearchParams(location.search).get('marketplace');
    if (v === '1' || v === '0') localStorage.setItem('marketplaceTest', v);
    if (v === 'default') localStorage.removeItem('marketplaceTest');
  } catch (_) {}
})();

const MK_REASONS = {
  sold: 'Sold',
  reserved: 'On hold for a buyer',
  trust_flag: 'Stolen / lost report',
  needs_details: 'Needs details',
  no_price: 'No asking price',
  no_photo: 'No photo',
  photo_uploading: 'Photo still uploading',
  not_synced: 'Not saved yet',
  not_found: 'Not found',
};
const MK_MISSING_RE = /listing_status|use_offer_rules|min_offer_cents|auto_accept_cents|accepts_offers|sale_modes|publish_listings|delist_listings|PGRST202|PGRST204|schema cache/i;

let _mkBusy = false;

// ── Reading a card ──
function mkListing(card) { return (card && card.ListingStatus) || 'draft'; }

// Every listing needs an image (same rule as publish_listings(); see js/card-photo.js):
// sealed product needs none; graded cards need the seller's photo of the slab; raw cards and lots
// need the seller's photo or a catalog image the seller picked (StockImageId).
function mkImageOk(card) {
  if (!card) return false;
  if (cpItemType(card) === 'sealed') return true;
  if (cpSellerPhotoId(card)) return true;
  return !cpIsGraded(card) && !!card.StockImageId;
}

// Why this card can't be listed right now (same order as publish_listings()), or null.
function mkCantList(card) {
  if (!card) return 'not_found';
  if (card.Status === 'Sold' || mkListing(card) === 'sold') return 'sold';
  if (mkListing(card) === 'reserved') return 'reserved';
  if (card._trustFlag === 'flagged' || card._trustFlag === 'disputed') return 'trust_flag';
  if (card.IdentificationStatus === 'unidentified') return 'needs_details';
  if (!(Number(card.Price) > 0)) return 'no_price';
  if (!mkImageOk(card)) return 'no_photo';
  if (!card._dbId) return 'not_synced';
  return null;
}

function mkChipHTML(card) {
  if (!mkEnabled() || currentRole !== 'seller') return '';
  const s = mkListing(card);
  if (s === 'active')   return '<span class="mk-chip mk-chip--on" title="Listed on the CardShow marketplace">LISTED</span>';
  if (s === 'reserved') return typeof ordForCard === 'function' && ordForCard(card)
    ? '<span class="mk-chip mk-chip--hold" title="A buyer bought this card: see Orders">ORDERED</span>'
    : '<span class="mk-chip mk-chip--hold" title="A buyer is holding this card">ON HOLD</span>';
  return '';
}

// ── Toolbar button ──
function mkUpdateEntry(tab) {
  const btn = document.getElementById('mkBtn');
  if (!btn) return;
  const onInventory = tab ? tab === 'inventory'
    : !document.getElementById('sellerTabInventory') || document.getElementById('sellerTabInventory').classList.contains('active');
  btn.style.display = (mkEnabled() && currentRole === 'seller' && onInventory) ? '' : 'none';
  if (mkEnabled() && currentRole === 'seller') mkLoadServerDefaults();
  if (typeof _mhRenderStrip === 'function') _mhRenderStrip(onInventory ? 'inventory' : (tab || 'other'));
  if (typeof _moRenderStrip === 'function') _moRenderStrip(onInventory ? 'inventory' : (tab || 'other'));
  if (typeof _ordRenderStrip === 'function') _ordRenderStrip(onInventory ? 'inventory' : (tab || 'other'));
}

// ── Defaults for cards listed from the panel ──
// Saved on the account (dealer_listing_defaults, set_listing_defaults()) so background jobs (Instagram
// listings) use them too, and kept on this device as a fallback (mkDefaults:<handle>) until the server
// copy has loaded or if the table isn't there yet.
function _mkDefaultsKey() { return 'mkDefaults:' + (currentSeller || ''); }
let _mkServerDef = null;      // { seller, opts } once loaded; opts null = no row on the server
let _mkServerDefLoading = null;
function mkDefaults() {
  const d = { acceptsOffers: true, ship: true, pickup: false, shipPrice: '', pickupShow: '' };
  try { Object.assign(d, JSON.parse(localStorage.getItem(_mkDefaultsKey()) || '{}')); } catch (_) {}
  if (_mkServerDef?.seller === currentSeller && _mkServerDef.opts) Object.assign(d, _mkServerDef.opts);
  return d;
}
function _mkDefFromRow(r) {
  return { acceptsOffers: r.accepts_offers !== false, ship: !!r.ship, pickup: !!r.pickup,
    shipPrice: r.flat_shipping_cents == null ? '' : String(r.flat_shipping_cents / 100), pickupShow: r.pickup_show_id || '' };
}
function _mkSaveDefaults(d) {
  try { localStorage.setItem(_mkDefaultsKey(), JSON.stringify(d)); } catch (_) {}
  _mkSaveServerDefaults(d);
}
async function _mkSaveServerDefaults(d) {
  if (typeof db === 'undefined' || !currentSeller) return;
  const seller = currentSeller;
  const cents = _mkShipCents(d.shipPrice);
  const args = { p_accepts_offers: d.acceptsOffers !== false, p_ship: !!d.ship,
    p_flat_shipping_cents: Number.isNaN(cents) ? null : cents, p_pickup: !!d.pickup, p_pickup_show_id: d.pickupShow || null };
  try {
    let { data, error } = await db.rpc('set_listing_defaults', args);
    // A pickup show the dealer has since left: keep the rest ("the next show I'm at").
    if (!error && data?.error === 'pickup_show_not_joined') ({ data, error } = await db.rpc('set_listing_defaults', { ...args, p_pickup_show_id: null }));
    if (error) throw error;
    if (data?.ok && seller === currentSeller) _mkServerDef = { seller, opts: _mkDefFromRow(data.defaults || {}) };
  } catch (e) { console.warn('[marketplace] listing defaults not saved on the account:', e?.message || e); }
}
// Once per sign-in. With no row yet, this device's saved defaults are copied up.
function mkLoadServerDefaults() {
  if (typeof db === 'undefined' || !currentSeller) return Promise.resolve(false);
  if (_mkServerDef?.seller === currentSeller) return Promise.resolve(false);
  if (_mkServerDefLoading) return _mkServerDefLoading;
  const seller = currentSeller;
  _mkServerDefLoading = (async () => {
    try {
      const { data, error } = await db.from('dealer_listing_defaults')
        .select('accepts_offers, ship, flat_shipping_cents, pickup, pickup_show_id').maybeSingle();
      if (error) throw error;
      if (seller !== currentSeller) return false;
      _mkServerDef = { seller, opts: data ? _mkDefFromRow(data) : null };
      if (!data) {
        let local = null;
        try { local = JSON.parse(localStorage.getItem(_mkDefaultsKey()) || 'null'); } catch (_) {}
        if (local) _mkSaveServerDefaults(mkDefaults());
      }
      return !!data;
    } catch (e) {
      _mkServerDef = { seller, opts: null };   // table missing (migration not run): local only
      return false;
    } finally { _mkServerDefLoading = null; }
  })();
  return _mkServerDefLoading;
}

// Cards the panel acts on: checked rows, else every unsold card (same rule as Check Comps).
function _mkScope() {
  const checked = [...document.querySelectorAll('.card-check:checked')]
    .map(el => inventory[Number(el.dataset.idx)]).filter(Boolean);
  const mine = c => c && c.Seller === currentSeller;
  return (checked.length ? checked : inventory.filter(c => c.Status !== 'Sold')).filter(mine);
}

function _mkEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// Shows this seller is in that haven't ended, soonest first: the choices for "Pickup at".
function mkPickupShows() {
  if (typeof shows === 'undefined' || !currentSeller) return [];
  return Object.values(shows).filter(sh => {
    if (!sh || !sh.id) return false;
    const sellers = sh.sellers instanceof Set ? sh.sellers : new Set(sh.sellers || []);
    if (!sellers.has(currentSeller)) return false;
    if (sh.feedRemovedAt) return false;   // a Card Shop Finder show that left the feed (maybe cancelled)
    return typeof _showStatusFromDates !== 'function' || _showStatusFromDates(sh) !== 'past';
  }).sort((a, b) => String(a.startDate || '9999').localeCompare(String(b.startDate || '9999')));
}
// Under a pickup-show picker: the credit for a Card Shop Finder show (their terms), for the show picked.
function mkPickupCredit(sel, targetId) {
  const el = document.getElementById(targetId);
  if (!el) return;
  const sh = sel && sel.value && typeof shows !== 'undefined' ? shows[sel.value] : null;
  el.innerHTML = sh && typeof csfCreditHTML === 'function' && csfCreditHTML(sh)
    ? `${_mkEsc(csfFactsText(sh))} · ${csfCreditHTML(sh)}` : '';
}
function mkPickupOptionsHTML(selected) {
  const list = mkPickupShows();
  if (selected && !list.some(sh => sh.id === selected) && typeof shows !== 'undefined' && shows[selected]) list.unshift(shows[selected]);
  return `<option value="">The next show I'm at</option>` + list.map(sh =>
    `<option value="${_mkEsc(sh.id)}" ${sh.id === selected ? 'selected' : ''}>${_mkEsc(sh.name || sh.id)}${sh.date ? ' · ' + _mkEsc(sh.date) : ''}</option>`).join('');
}
// '' → null (ask me); otherwise whole cents, or NaN when it isn't a price.
function _mkShipCents(v) {
  v = String(v == null ? '' : v).trim().replace(/^\$/, '');
  if (v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 1000 ? Math.round(n * 100) : NaN;
}

function _mkMoney(cents) { return '$' + (cents / 100).toLocaleString(undefined, { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }); }

// ── Panel ──
function openMarketplacePanel() {
  if (!mkEnabled()) return;
  let ov = document.getElementById('mkOverlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'mkOverlay';
    ov.className = 'modal-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'mkTitle');
    ov.addEventListener('click', e => { if (e.target === ov) closeMarketplacePanel(); });
    document.body.appendChild(ov);
  }
  _mkRenderPanel();
  ov.classList.add('open');
  // First open this sign-in: redraw with the account's defaults once they arrive.
  mkLoadServerDefaults().then(changed => {
    if (changed && !_mkBusy && document.getElementById('mkOverlay')?.classList.contains('open')) _mkRenderPanel();
  });
}
function closeMarketplacePanel() {
  const ov = document.getElementById('mkOverlay');
  if (ov) ov.classList.remove('open');
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('mkOverlay')?.classList.contains('open')) closeMarketplacePanel();
});

// Card names as links to Edit Card. Long lists show 8, then "Show all N" (kept open across redraws).
const _mkShowAll = {};
function _mkCardLinks(cards, key, limit = 8) {
  const open = _mkShowAll[key] || cards.length <= limit;
  const shown = open ? cards : cards.slice(0, limit);
  return `<div class="mk-blocked-cards">${shown.map(c => {
      const price = Number(c.Price) > 0 ? ' · $' + Number(c.Price).toLocaleString(undefined, { maximumFractionDigits: 2 }) : '';
      return `<button type="button" class="mk-link" onclick="closeMarketplacePanel();openCEM(${inventory.indexOf(c)})">${_mkEsc(c['Card Title'] || c.Player || 'Card')}${_mkEsc(price)}</button>`;
    }).join('')}
    ${open ? '' : `<button type="button" class="mk-link mk-more" onclick="_mkShowAll['${key}']=true;_mkRenderPanel()">Show all ${cards.length}</button>`}</div>`;
}

function _mkRenderPanel(result) {
  const ov = document.getElementById('mkOverlay');
  if (!ov) return;
  const scope = _mkScope();
  const all = inventory.filter(c => c.Seller === currentSeller);
  const listed = all.filter(c => mkListing(c) === 'active').length;
  const held = all.filter(c => mkListing(c) === 'reserved').length;
  const toList = scope.filter(c => mkListing(c) !== 'active' && !mkCantList(c));
  const toDelist = scope.filter(c => mkListing(c) === 'active');
  const blocked = {};
  scope.forEach(c => {
    if (mkListing(c) === 'active') return;
    const why = mkCantList(c);
    if (why && why !== 'sold') (blocked[why] = blocked[why] || []).push(c);
  });
  const checkedCount = document.querySelectorAll('.card-check:checked').length;
  const d = mkDefaults();

  // The cards "List N cards" and "Take N off" act on, by name.
  const readyHTML = toList.length ? `
    <div class="mk-section">
      <div class="section-label">Ready to list · ${toList.length}</div>
      <div class="mk-blocked">
        <div class="mk-blocked-hint">"List ${toList.length} card${toList.length === 1 ? '' : 's'}" puts ${toList.length === 1 ? 'this card' : 'these cards'} on sale. Uncheck cards in the table to leave some out.</div>
        ${_mkCardLinks(toList, 'ready')}
      </div>
    </div>` : '';
  const listedHTML = toDelist.length ? `
    <div class="mk-section">
      <div class="section-label">Listed now · ${toDelist.length}</div>
      <div class="mk-blocked">
        <div class="mk-blocked-hint">"Take ${toDelist.length} off" removes ${toDelist.length === 1 ? 'this card' : 'these cards'} from the marketplace.</div>
        ${_mkCardLinks(toDelist, 'listed')}
      </div>
    </div>` : '';

  const blockedHTML = Object.keys(blocked).length ? `
    <div class="mk-section">
      <div class="section-label">Can't list yet</div>
      ${Object.entries(blocked).map(([why, cards]) => `
        <div class="mk-blocked">
          <div class="mk-blocked-head">${_mkEsc(MK_REASONS[why] || why)} · ${cards.length}</div>
          ${why === 'no_photo' ? '<div class="mk-blocked-hint">Open a card to add a photo. Raw cards can use a catalog image instead; graded cards need a photo of the slab. Sealed product doesn\'t need one.</div>' : ''}
          <div class="mk-blocked-cards">${cards.slice(0, 5).map(c =>
            `<button type="button" class="mk-link" onclick="closeMarketplacePanel();openCEM(${inventory.indexOf(c)})">${_mkEsc(c['Card Title'] || c.Player || 'Card')}</button>`).join('')}
            ${cards.length > 5 ? `<span class="mk-more">+${cards.length - 5} more</span>` : ''}</div>
        </div>`).join('')}
    </div>` : '';

  // Listed (or about to be) with only a catalog image: those are low resolution and blurry on the buyer
  // site, and search shows cards with the dealer's own photo first.
  const catalogOnly = scope.filter(c => c.Status !== 'Sold' && c.StockImageId && !cpSellerPhotoId(c)
    && (mkListing(c) === 'active' || toList.includes(c)));
  const catalogHTML = catalogOnly.length ? `
    <div class="mk-section">
      <div class="section-label">Using a catalog image · ${catalogOnly.length}</div>
      <div class="mk-blocked">
        <div class="mk-blocked-hint">Catalog images are low resolution and look blurry to buyers. A photo of your own card sells better, and search shows cards with your own photo first.</div>
        <div class="mk-blocked-cards">${catalogOnly.slice(0, 5).map(c =>
          `<button type="button" class="mk-link" onclick="closeMarketplacePanel();openCEM(${inventory.indexOf(c)})">${_mkEsc(c['Card Title'] || c.Player || 'Card')}</button>`).join('')}
          ${catalogOnly.length > 5 ? `<span class="mk-more">+${catalogOnly.length - 5} more</span>` : ''}</div>
      </div>
    </div>` : '';

  const resultHTML = result ? `<div class="mk-result ${result.bad ? 'mk-result--bad' : ''}" role="status">${result.html}</div>` : '';

  const notListed = all.filter(c => c.Status !== 'Sold' && mkListing(c) !== 'active' && mkListing(c) !== 'reserved').length;
  ov.innerHTML = `
    <div class="modal mk-modal">
      <div class="modal-header">
        <div>
          <div class="modal-player" id="mkTitle">Marketplace listings</div>
          <div class="modal-title">Listed cards appear in CardShow buyer search once the marketplace opens. You confirm every order, and a card sold at your table comes off automatically.</div>
        </div>
        <button type="button" class="modal-close mk-x" aria-label="Close" onclick="closeMarketplacePanel()">✕</button>
      </div>
      <div class="modal-body">
        <div class="mk-stats">
          <div><b>${listed}</b><span>Listed</span></div>
          <div><b>${held}</b><span>On hold</span></div>
          <div><b>${notListed}</b><span>Not listed</span></div>
        </div>
        ${resultHTML}
        <div class="mk-scope">${checkedCount ? `Working on the <b>${scope.length}</b> card${scope.length === 1 ? '' : 's'} you checked.` : `Working on all <b>${scope.length}</b> unsold cards. Check cards in the table to pick some.`}</div>

        <div class="mk-section">
          <div class="section-label">Offers and delivery for cards you list now</div>
          <label class="mk-check"><input type="checkbox" id="mkAccept" ${d.acceptsOffers ? 'checked' : ''} onchange="_mkToggleOfferRows()"> Accept offers</label>
          <div class="or-summary" id="mkOfferRows" style="${d.acceptsOffers ? '' : 'display:none'}">
            ${typeof orSummaryText === 'function' ? _mkEsc(orSummaryText()) : ''}
            <button type="button" class="mk-link" onclick="openOfferRules()">${typeof orHasRules === 'function' && orHasRules() ? 'Change offer rules' : 'Set offer rules'}</button>
          </div>
          <div class="mk-row">
            <label class="mk-check"><input type="checkbox" id="mkShip" ${d.ship ? 'checked' : ''} onchange="_mkToggleDeliveryRows()"> Ship to buyer</label>
            <label class="mk-check"><input type="checkbox" id="mkPickup" ${d.pickup ? 'checked' : ''} onchange="_mkToggleDeliveryRows()"> Pickup at a show</label>
          </div>
          <div class="mk-grid">
            <label id="mkShipRow" style="${d.ship ? '' : 'display:none'}">Shipping price
              <span class="mk-pct"><span>$</span><input type="number" id="mkShipPrice" inputmode="decimal" min="0" step="0.01" placeholder="Ask me" value="${_mkEsc(d.shipPrice)}"></span>
              <span class="mk-hint">0 = free shipping. Blank = buyers ask you.</span></label>
            <label id="mkPickupRow" style="${d.pickup ? '' : 'display:none'}">Pickup at
              <select id="mkPickupShow" class="show-input" style="margin:0" onchange="mkPickupCredit(this, 'mkPickupCredit')">${mkPickupOptionsHTML(d.pickupShow)}</select>
              <span class="mk-hint" id="mkPickupCredit"></span></label>
          </div>
          <div class="cost-field-err" id="mkErr"></div>
        </div>

        ${readyHTML}
        ${listedHTML}
        ${blockedHTML}
        ${catalogHTML}
      </div>
      <div class="modal-actions mk-actions">
        <button type="button" class="btn btn-ghost" id="mkDelistBtn" ${toDelist.length ? '' : 'disabled style="display:none"'} onclick="mkDelistFromPanel()">Take ${toDelist.length} off</button>
        <button type="button" class="btn btn-primary" id="mkListBtn" ${toList.length ? '' : 'disabled'} onclick="mkListFromPanel()">List ${toList.length} card${toList.length === 1 ? '' : 's'}</button>
      </div>
    </div>`;
  mkPickupCredit(document.getElementById('mkPickupShow'), 'mkPickupCredit');
}

function _mkToggleDeliveryRows() {
  document.getElementById('mkShipRow').style.display = document.getElementById('mkShip').checked ? '' : 'none';
  document.getElementById('mkPickupRow').style.display = document.getElementById('mkPickup').checked ? '' : 'none';
}

function _mkToggleOfferRows() {
  const on = document.getElementById('mkAccept').checked;
  document.getElementById('mkOfferRows').style.display = on ? '' : 'none';
}

// Offer and delivery settings for a card listed from the panel. How offers are answered comes from the
// dealer's offer rules (js/offer-rules.js); a card's own lowest-offer / auto-accept prices (Edit Card) are
// left as they are.
function mkSettingsFromPct(card, opts) {
  const modes = [opts.ship && 'ship', opts.pickup && 'local_pickup'].filter(Boolean);
  return {
    accepts_offers: !!opts.acceptsOffers,
    sale_modes: modes,
    shipping_options: opts.ship && _mkShipCents(opts.shipPrice) != null ? { flat_cents: _mkShipCents(opts.shipPrice) } : null,
    pickup_show_id: opts.pickup && opts.pickupShow ? opts.pickupShow : null,
  };
}

// Checks shared by the panel and the Edit Card section. Returns an error message or ''.
function mkValidate(s, priceCents) {
  if (!s.sale_modes.length) return 'Pick at least one way for buyers to get the card.';
  if (s.shipping_options && !Number.isFinite(s.shipping_options.flat_cents)) return 'Shipping must be a price from $0 to $1,000 (or blank).';
  if (s.min_offer_cents != null && !(s.min_offer_cents > 0)) return 'The lowest offer must be more than $0.';
  if (s.min_offer_cents != null && priceCents && s.min_offer_cents > priceCents) return 'The lowest offer can\'t be above your asking price.';
  if (s.auto_accept_cents != null && !(s.auto_accept_cents > 0)) return 'The auto-accept price must be more than $0.';
  if (s.auto_accept_cents != null && priceCents && s.auto_accept_cents > priceCents) return 'Auto-accept can\'t be above your asking price.';
  if (s.min_offer_cents != null && s.auto_accept_cents != null && s.auto_accept_cents < s.min_offer_cents)
    return 'Auto-accept must be at or above the lowest offer you\'ll consider.';
  return '';
}

function _mkReadPanelOpts() {
  const v = id => document.getElementById(id)?.value.trim() ?? '';
  return {
    acceptsOffers: document.getElementById('mkAccept').checked,
    ship: document.getElementById('mkShip').checked,
    pickup: document.getElementById('mkPickup').checked,
    shipPrice: v('mkShipPrice'),
    pickupShow: document.getElementById('mkPickupShow')?.value || '',
  };
}

function _mkNeedSignal() {
  if (navigator.onLine === false) { showToast('Listing needs a signal. Try again when you\'re online.', '#f59e0b'); return true; }
  if (typeof db === 'undefined') { showToast('Not connected', '#ef4444'); return true; }
  return false;
}

async function mkListFromPanel() {
  if (_mkBusy || _mkNeedSignal()) return;
  const opts = _mkReadPanelOpts();
  const err = document.getElementById('mkErr');
  if (!opts.ship && !opts.pickup) { err.textContent = 'Pick at least one way for buyers to get the card.'; return; }
  if (opts.ship && Number.isNaN(_mkShipCents(opts.shipPrice))) { err.textContent = 'Shipping must be a price from $0 to $1,000 (or blank).'; return; }
  err.textContent = '';
  _mkSaveDefaults(opts);
  const cards = _mkScope().filter(c => mkListing(c) !== 'active' && !mkCantList(c));
  if (!cards.length) return;
  await _mkRun(document.getElementById('mkListBtn'), 'Listing…', async () => {
    const res = await mkListCards(cards, c => mkSettingsFromPct(c, opts));
    _mkRenderPanel(res);
  });
}

async function mkDelistFromPanel() {
  if (_mkBusy || _mkNeedSignal()) return;
  const cards = _mkScope().filter(c => mkListing(c) === 'active');
  if (!cards.length) return;
  await _mkRun(document.getElementById('mkDelistBtn'), 'Taking off…', async () => {
    const res = await mkDelistCards(cards);
    _mkRenderPanel(res);
  });
}

async function _mkRun(btn, label, fn) {
  _mkBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = label; }
  try { await fn(); }
  catch (e) {
    console.warn('[marketplace]', e);
    _mkRenderPanel({ bad: true, html: _mkErrText(e) });
  } finally { _mkBusy = false; }
}

function _mkErrText(e) {
  const m = (e && (e.message || e.code)) || String(e);
  if (/pickup_show_not_joined/.test(m)) return 'You aren\'t in that pickup show any more. Pick another show or "The next show I\'m at".';
  if (/inventory_shipping_options_check/.test(m)) return 'Shipping must be a price from $0 to $1,000 (or blank).';
  return MK_MISSING_RE.test(m) ? 'The marketplace isn\'t set up on the server yet.' : 'Couldn\'t update your listings: ' + _mkEsc(m);
}

// Writes offer settings, then lists. settingsFor(card) → columns, or null to leave them as they are.
async function mkListCards(cards, settingsFor) {
  const byId = new Map(cards.map(c => [c._dbId, c]));
  // Offer settings first, a few at a time, so a listed card never goes live with old settings.
  const jobs = cards.map(c => [c, settingsFor ? settingsFor(c) : null]).filter(([, s]) => s);
  for (let i = 0; i < jobs.length; i += 20) {
    const res = await Promise.all(jobs.slice(i, i + 20).map(([c, s]) =>
      db.from('inventory').update(s).eq('id', c._dbId).then(r => ({ c, s, error: r.error }))));
    const bad = res.find(r => r.error);
    if (bad) throw bad.error;
    res.forEach(({ c, s }) => _mkApplySettings(c, s));
  }
  const published = [], skipped = [];
  const ids = [...byId.keys()];
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await db.rpc('publish_listings', { p_ids: ids.slice(i, i + 500) });
    if (error) throw error;
    (data && data.published || []).forEach(id => published.push(id));
    (data && data.skipped || []).forEach(s => skipped.push(s));
  }
  published.forEach(id => { const c = byId.get(id); if (c) c.ListingStatus = 'active'; });
  _mkAfterChange();
  mkSyncPhotos(published);
  let html = published.length ? `✓ ${published.length} card${published.length === 1 ? '' : 's'} listed.` : 'No cards were listed.';
  if (skipped.length) {
    const counts = {};
    skipped.forEach(s => { counts[s.reason] = (counts[s.reason] || 0) + 1; });
    html += ' Not listed: ' + Object.entries(counts).map(([r, n]) => `${_mkEsc(MK_REASONS[r] || r)} (${n})`).join(', ') + '.';
  }
  return { html, bad: !published.length, published, skipped };
}

// Put listed cards' photos on the buyer site now (or take them off), instead of on the next 5-minute run
// of sync-listing-photos. Fire and forget: a failure just leaves it to the scheduled run.
async function mkSyncPhotos(ids) {
  try {
    if (!ids || !ids.length || typeof db === 'undefined' || !db) return;
    const { data } = await db.auth.getSession();
    const token = data && data.session && data.session.access_token;
    if (!token) return;
    for (let i = 0; i < ids.length; i += 200) {
      fetch('/.netlify/functions/listing-photos-now', { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ ids: ids.slice(i, i + 200) }) }).catch(() => {});
    }
  } catch (e) { console.warn('[marketplace] photo sync', e); }
}

async function mkDelistCards(cards) {
  const byId = new Map(cards.map(c => [c._dbId, c]));
  const { data, error } = await db.rpc('delist_listings', { p_ids: [...byId.keys()] });
  if (error) throw error;
  const done = (data && data.delisted) || [], skipped = (data && data.skipped) || [];
  done.forEach(id => { const c = byId.get(id); if (c && mkListing(c) === 'active') c.ListingStatus = 'delisted'; });
  _mkAfterChange();
  mkSyncPhotos(done);
  let html = `✓ ${done.length} card${done.length === 1 ? '' : 's'} taken off the marketplace.`;
  if (skipped.length) html += ` ${skipped.length} couldn't be taken off (on hold for a buyer or sold).`;
  return { html, bad: !done.length, delisted: done, skipped };
}

function _mkApplySettings(card, s) {
  card.AcceptsOffers = s.accepts_offers;
  if ('min_offer_cents' in s) card.MinOfferCents = s.min_offer_cents;
  if ('auto_accept_cents' in s) card.AutoAcceptCents = s.auto_accept_cents;
  if ('use_offer_rules' in s) card.UseOfferRules = s.use_offer_rules;
  card.SaleModes = s.sale_modes;
  if ('shipping_options' in s) card.ShippingCents = s.shipping_options ? s.shipping_options.flat_cents : null;
  if ('pickup_show_id' in s) card.PickupShowId = s.pickup_show_id;
}

function _mkAfterChange() {
  if (typeof applyInventoryFilters === 'function') applyInventoryFilters();
  else if (typeof renderSellerTable === 'function') renderSellerTable(getSellerInventory());
}

// ── Edit Card section (#cem_mk_details) ──
function mkCemFill(card) {
  const box = document.getElementById('cem_mk_details');
  if (!box) return;
  const on = mkEnabled() && currentRole === 'seller';
  box.style.display = on ? '' : 'none';
  if (!on) return;
  box.dataset.dbid = card._dbId || '';
  const s = mkListing(card);
  const why = mkCantList(card);
  const status = document.getElementById('cem_mk_status');
  const btn = document.getElementById('cem_mk_btn');
  const sum = document.getElementById('cem_mk_summary');
  const label = s === 'active' ? 'Listed' : s === 'reserved' ? 'On hold for a buyer' : s === 'sold' ? 'Sold' : 'Not listed';
  sum.textContent = label;
  status.textContent = s === 'active' ? 'Listed on the marketplace.'
    : s === 'reserved' ? _mkHeldText(card)
    : why === 'no_photo' ? (cpIsGraded(card) ? 'Can\'t list yet: add a photo of the slab (Photo, at the top).'
                                             : 'Can\'t list yet: add a photo or pick a catalog image (Photo, at the top).')
    : why && why !== 'sold' ? `Can't list yet: ${MK_REASONS[why] || why}.` : s === 'sold' ? 'Sold.' : 'Not listed.';
  mkCemComp(card);
  btn.style.display = (s === 'active' || (!why && s !== 'reserved')) ? '' : 'none';
  btn.textContent = s === 'active' ? 'Take off marketplace' : 'List on marketplace';
  btn.dataset.action = s === 'active' ? 'delist' : 'list';
  const accepts = card.AcceptsOffers !== false;
  document.getElementById('cem_mk_accept').checked = accepts;
  document.getElementById('cem_mk_min').value = card.MinOfferCents != null ? (card.MinOfferCents / 100) : '';
  document.getElementById('cem_mk_auto').value = card.AutoAcceptCents != null ? (card.AutoAcceptCents / 100) : '';
  const modes = Array.isArray(card.SaleModes) && card.SaleModes.length ? card.SaleModes : ['ship'];
  document.getElementById('cem_mk_ship').checked = modes.includes('ship');
  document.getElementById('cem_mk_pickup').checked = modes.includes('local_pickup');
  document.getElementById('cem_mk_ship_price').value = card.ShippingCents != null ? (card.ShippingCents / 100) : '';
  document.getElementById('cem_mk_pickup_show').innerHTML = mkPickupOptionsHTML(card.PickupShowId || '');
  mkPickupCredit(document.getElementById('cem_mk_pickup_show'), 'cem_mk_pickup_credit');
  mkCemToggleDelivery();
  document.getElementById('cem_mk_offer_rows').style.display = accepts ? '' : 'none';
  document.getElementById('cem_mk_err').textContent = '';
  if (typeof orCemFill === 'function') orCemFill(card);
  box.querySelectorAll('input, select').forEach(i => { i.disabled = s === 'reserved' || s === 'sold'; });
  box.open = s === 'active';
}

function _mkHeldText(card) {
  const ord = typeof ordForCard === 'function' ? ordForCard(card) : null;
  if (ord) return `${ord.buyer_name || 'A buyer'} bought this card (Buy Now). See Orders (above your inventory) to confirm, mark it paid or ship it.`;
  const h = typeof mhHoldForCard === 'function' ? mhHoldForCard(card) : null;
  return h ? `${h.buyer_name || 'A buyer'} is holding this card until ${_mhWhen(h.expires_at)}. See Holds (above your inventory) for their contact.`
           : 'A buyer is holding this card. It can\'t be changed until the hold ends.';
}

// Online comp (Card Hedge, via the marketplace pricing service) and a one-tap suggested price.
function mkCompAge(iso) {
  if (!iso) return '';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return days <= 0 ? 'updated today' : days === 1 ? 'updated yesterday' : `updated ${days} days ago`;
}
// A card's online comp as the dealer may use it. Same rule as the buyer site (_comp_visible): an automatic comp
// that isn't confirmed, or is far from the asking price (under 1/5 or over 5 times), is being checked.
// → { state: 'none' | 'checking' | 'ok', comp (cents), price (cents), pct (price as % of comp, or null) }
function mkCompInfo(card) {
  const comp = card && card.CompValueCents;
  const price = Math.round((parseFloat(card && card.Price) || 0) * 100);
  if (!comp) return { state: 'none', comp: null, price, pct: null };
  const ratio = price > 0 ? price / comp : null;
  const st = card.PricingMatchStatus;
  if (st && st !== 'manual' && (st !== 'matched' || ratio == null || ratio < 0.2 || ratio > 5))
    return { state: 'checking', comp, price, pct: null };
  return { state: 'ok', comp, price, pct: price > 0 ? Math.round(ratio * 100) : null };
}
function mkCemComp(card) {
  const el = document.getElementById('cem_mk_comp');
  if (!el) return;
  const info = mkCompInfo(card);
  if (info.state === 'none') {
    el.innerHTML = card.ListingStatus === 'active' || card.ListingStatus === 'reserved'
      ? '<span class="mk-comp-muted">Online comp: not available yet</span>' : '';
    return;
  }
  if (info.state === 'checking') {
    el.innerHTML = '<span class="mk-comp-muted">Online comp: being checked by CardShow</span>';
    return;
  }
  const { comp, price, pct } = info;
  const rel = pct == null ? '' : pct < 100 ? ` · your price is ${100 - pct}% under` : pct > 100 ? ` · your price is ${pct - 100}% over` : ' · your price matches';
  el.innerHTML = `Online comp: <b>${_mkMoney(comp)}</b>${rel} <span class="mk-comp-muted">(${mkCompAge(card.CompRefreshedAt)})</span>`
    + (Math.abs(price - comp) >= 100 ? ` <button type="button" class="mk-comp-use" onclick="mkUseComp(${comp})">Use ${_mkMoney(comp)}</button>` : '');
}
function mkUseComp(cents) {
  const input = document.getElementById('cem_price');
  if (!input) return;
  input.value = (cents / 100).toFixed(2).replace(/\.00$/, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  showToast(`Price set to ${_mkMoney(cents)} — Save to keep it`);
}

function mkCemToggleDelivery() {
  document.getElementById('cem_mk_ship_row').style.display = document.getElementById('cem_mk_ship').checked ? '' : 'none';
  document.getElementById('cem_mk_pickup_row').style.display = document.getElementById('cem_mk_pickup').checked ? '' : 'none';
}

function mkCemToggleOffers() {
  document.getElementById('cem_mk_offer_rows').style.display = document.getElementById('cem_mk_accept').checked ? '' : 'none';
}

// Reads the section. Returns the settings to save, null when nothing changed or the section is off,
// or false when invalid (error shown; Save is blocked).
function mkCemRead(card) {
  const box = document.getElementById('cem_mk_details');
  if (!box || box.style.display === 'none' || !card || ['reserved', 'sold'].includes(mkListing(card))) return null;
  const dollars = id => { const v = document.getElementById(id).value.trim(); return v === '' ? null : Math.round(Number(v) * 100); };
  const accepts = document.getElementById('cem_mk_accept').checked;
  const s = {
    accepts_offers: accepts,
    min_offer_cents: accepts ? dollars('cem_mk_min') : null,
    auto_accept_cents: accepts ? dollars('cem_mk_auto') : null,
    sale_modes: [document.getElementById('cem_mk_ship').checked && 'ship',
                 document.getElementById('cem_mk_pickup').checked && 'local_pickup'].filter(Boolean),
  };
  const ship = s.sale_modes.includes('ship') ? _mkShipCents(document.getElementById('cem_mk_ship_price').value) : null;
  s.shipping_options = ship == null ? null : { flat_cents: ship };
  s.pickup_show_id = s.sale_modes.includes('local_pickup') ? (document.getElementById('cem_mk_pickup_show').value || null) : null;
  // Only sent when changed, so saving still works before the offer-rules migration has run.
  const rulesBox = document.getElementById('cem_mk_rules');
  if (rulesBox && document.getElementById('cem_mk_rules_box')?.style.display !== 'none'
      && rulesBox.checked !== (card.UseOfferRules !== false)) s.use_offer_rules = rulesBox.checked;
  const priceInput = document.getElementById('cem_price');
  const priceCents = Math.round(Number((priceInput && priceInput.value) || card.Price || 0) * 100);
  const err = (Number.isNaN(s.min_offer_cents) || Number.isNaN(s.auto_accept_cents)) ? 'Enter prices as numbers.' : mkValidate(s, priceCents);
  document.getElementById('cem_mk_err').textContent = err;
  if (err) { box.open = true; return false; }
  const same = (card.AcceptsOffers !== false) === s.accepts_offers
    && (card.MinOfferCents ?? null) === s.min_offer_cents
    && (card.AutoAcceptCents ?? null) === s.auto_accept_cents
    && JSON.stringify(Array.isArray(card.SaleModes) && card.SaleModes.length ? card.SaleModes : ['ship']) === JSON.stringify(s.sale_modes)
    && (card.ShippingCents ?? null) === (s.shipping_options ? s.shipping_options.flat_cents : null)
    && (card.PickupShowId || null) === s.pickup_show_id
    && !('use_offer_rules' in s);
  return same ? null : s;
}

// Saves the settings read by mkCemRead() (own write, separate from updateCardInDB()).
async function mkCemApply(card, s) {
  if (!s || !card || !card._dbId || typeof db === 'undefined') return;
  const { error } = await db.from('inventory').update(s).eq('id', card._dbId);
  if (error) { console.warn('[marketplace] offer settings not saved', error); showToast('Marketplace settings not saved: ' + _mkErrText(error).replace(/<[^>]+>/g, ''), '#ef4444'); return; }
  _mkApplySettings(card, s);
}

// List / take off from the Edit Card section. Saves its settings first.
async function mkCemListToggle() {
  if (_mkBusy || _mkNeedSignal()) return;
  const card = inventory.find(c => c._dbId && c._dbId === document.getElementById('cem_mk_details').dataset.dbid);
  if (!card) return;
  const btn = document.getElementById('cem_mk_btn');
  const delist = btn.dataset.action === 'delist';
  let s = null;
  if (!delist) { s = mkCemRead(card); if (s === false) return; }
  _mkBusy = true; btn.disabled = true;
  try {
    const res = delist ? await mkDelistCards([card]) : await mkListCards([card], () => s);
    showToast(res.html.replace(/<[^>]+>/g, ''), res.bad ? '#f59e0b' : undefined);
  } catch (e) {
    console.warn('[marketplace]', e);
    showToast(_mkErrText(e).replace(/<[^>]+>/g, ''), '#ef4444');
  } finally {
    _mkBusy = false; btn.disabled = false;
    mkCemFill(card);
  }
}
