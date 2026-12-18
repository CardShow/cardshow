// ══════ SELLER DASHBOARD v2 SHELL (flag: seller_nav_v2) ══════
// Left nav (desktop) / bottom tab bar (phone) around the four seller jobs:
// add cards → get ready for shows → marketplace → sales. Build spec:
// "Seller Dashboard Redesign — Build Spec v1" + docs/seller-dashboard-v2-decisions.md.
//
// Phase 1: shell, routing, phone tab bar. It re-homes entry points only: every
// panel shows existing markup (moved, never copied, so IDs other code reads keep
// working) or calls an existing function. On for every seller since 2026-11-30.
// Per browser: ?seller_nav=0 keeps the classic view, ?seller_nav=1 forces v2,
// ?seller_nav=default goes back to the default (localStorage sellerNavTest).
//
// Routes: #/s/home · #/s/inventory · #/s/shows · #/s/market[/buyers] ·
// #/s/sales[/shows] · #/s/qr. Show Mode's #/sm/… hashes are never touched.
// Loaded before app.html's main script, so wrapping app functions happens in
// ss2Init() (first login), not at load time.

const SELLER_NAV_V2_ENABLED = true;   // on for every seller since 2026-11-30
const SELLER_NAV_TEST_KEY = 'sellerNavTest';
// ?seller_nav=1 / =0 picks v2 / classic on this browser (stored as '1' / '0'); ?seller_nav=default forgets it.
// Returns true / false for a stored choice, null for none.
function _ss2TestOverride() {
  try {
    const url = new URL(location.href);
    const p = url.searchParams.get('seller_nav');
    if (p === '1' || p === '0') localStorage.setItem(SELLER_NAV_TEST_KEY, p);
    else if (p !== null) localStorage.removeItem(SELLER_NAV_TEST_KEY);
    if (p !== null) {
      url.searchParams.delete('seller_nav');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    const v = localStorage.getItem(SELLER_NAV_TEST_KEY);
    return v === '1' ? true : v === '0' ? false : null;
  } catch (_) { return null; }
}
const _ss2Choice = _ss2TestOverride();
const SELLER_NAV_ON = _ss2Choice === null ? SELLER_NAV_V2_ENABLED : _ss2Choice;
function ss2IsEnabled() { return SELLER_NAV_ON; }

let _ss2On = false;            // shell mounted for the signed-in seller
let _ss2Route = 'home';
let _ss2Sub = '';
let _ss2Built = false;
let _ss2Wrapped = false;
let _ss2Routing = false;       // set while the router itself calls switchSellerTab()
let _ss2Moved = [];            // [{ el, parent, next }] for teardown
const SS2_HASH_RE = /^#\/s\/([a-z]+)(?:\/([a-z]+))?(?:\/([A-Za-z0-9_-]+))?\/?(?:\?(.*))?$/;
const SS2_ROUTES = ['home', 'inventory', 'shows', 'market', 'sales', 'qr', 'import'];

function _ss2Mk() { return typeof mkEnabled === 'function' && mkEnabled(); }
function _ss2Esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Inline stroke icons (no emoji in the chrome).
const SS2_ICON = (() => {
  const s = p => `<svg class="ss2-ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  return {
    home: s('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>'),
    cards: s('<rect x="6" y="3" width="12" height="17" rx="2"/><path d="M3 7v12a2 2 0 0 0 2 2h10"/>'),
    shows: s('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
    market: s('<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="8" r="1.4"/>'),
    sales: s('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    more: s('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>'),
    plus: s('<path d="M12 5v14M5 12h14"/>'),
    qr: s('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>'),
    settings: s('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    help: s('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>'),
    signout: s('<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/>'),
    search: s('<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>'),
    play: s('<path d="M7 4v16l13-8z"/>'),
    user: s('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    chev: s('<path d="m15 18-6-6 6-6"/>'),
  };
})();

// ── Counts shared by the nav badge, the phone Market tab and (Phase 3) Home ──
function ss2MarketCounts() {
  const toConfirm = typeof ordToConfirm === 'function' ? ordToConfirm().length : 0;
  const toShip = typeof ordToDo === 'function' ? ordToDo().filter(o => o.status === 'paid').length : 0;
  const offers = typeof moWaiting === 'function' ? moWaiting().length : 0;
  const soon = Date.now() + 24 * 3600 * 1000;
  const holds = typeof mhActive === 'function'
    ? mhActive().filter(h => h.expires_at && new Date(h.expires_at).getTime() <= soon).length : 0;
  // Cards from Instagram posts waiting for review (js/ig-review.js): in the Market badge, not in the buyer tabs.
  const instagram = typeof igReviewCount === 'function' ? igReviewCount() : 0;
  return { toConfirm, toShip, offers, holds, instagram, total: toConfirm + toShip + offers + holds };
}

function _ss2MyShows() {
  return Object.values(typeof shows === 'object' && shows ? shows : {})
    .filter(s => s && s.sellers instanceof Set && s.sellers.has(currentSeller));
}
function _ss2ShowRange(s) {
  const start = s.startDate || (typeof _showDateISO === 'function' ? _showDateISO(s) : null);
  return start ? { start, end: s.endDate || start } : null;
}
// A show whose last day is before today (no dates: its stored status says past).
function _ss2ShowOver(s) {
  const r = _ss2ShowRange(s);
  if (!r) return s.status === 'past';
  return r.end < (typeof _todayISO === 'function' ? _todayISO() : new Date().toLocaleDateString('en-CA'));
}
// Shows a card is in that aren't over yet (cards stay in show_inventory after a show ends).
function _ss2CardOpenShows(c) {
  const out = [];
  if (c._shows instanceof Set) for (const id of c._shows) { const s = shows[id]; if (s && !_ss2ShowOver(s)) out.push(s); }
  return out;
}
// Nearest joined show that isn't over, if it starts within 7 days.
function ss2NextShowSoon() {
  const today = typeof _todayISO === 'function' ? _todayISO() : new Date().toLocaleDateString('en-CA');
  const limit = new Date(today + 'T12:00:00'); limit.setDate(limit.getDate() + 7);
  const lim = limit.toLocaleDateString('en-CA');
  let best = null;
  for (const s of _ss2MyShows()) {
    const r = _ss2ShowRange(s);
    if (!r || r.end < today || r.start > lim) continue;
    if (!best || r.start < best.r.start) best = { s, r };
  }
  if (!best) return null;
  const label = best.r.start <= today ? 'Today'
    : new Date(best.r.start + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return { show: best.s, label };
}
function ss2ShowToday() {
  return typeof _showIsToday === 'function' && _ss2MyShows().some(s => _showIsToday(s));
}

// ── Build (once) ──
function _ss2NavItem(route, icon, label, extra) {
  return `<a class="ss2-nav-item" href="#/s/${route}" data-route="${route}">${SS2_ICON[icon]}<span class="ss2-nav-label">${label}</span>${extra || ''}</a>`;
}
function _ss2Build() {
  if (_ss2Built) return;
  _ss2Built = true;
  const layout = document.querySelector('#view-seller .seller-layout');
  const main = layout && layout.querySelector('.main-content');
  if (!layout || !main) return;

  const nav = document.createElement('aside');
  nav.id = 'sellerNav';
  nav.innerHTML = `
    <button type="button" class="ss2-add-btn" onclick="openQuickActions('add')">${SS2_ICON.plus}<span>Add cards</span></button>
    <div class="ss2-nav" role="navigation" aria-label="Seller sections">
      ${_ss2NavItem('home', 'home', 'Home')}
      ${_ss2NavItem('inventory', 'cards', 'Inventory', '<span class="ss2-count" id="ss2InvCount"></span>')}
      ${_ss2NavItem('shows', 'shows', 'Shows', '<span class="ss2-chip" id="ss2ShowChip" style="display:none"></span>')}
      <div id="ss2NavMarket">
        ${_ss2NavItem('market', 'market', 'Marketplace', '<span class="ss2-badge" id="ss2MarketBadge" style="display:none"></span>')}
        <div class="ss2-nav-sub">
          <a class="ss2-nav-subitem" href="#/s/market" data-route="market" data-sub="">Listings</a>
          <a class="ss2-nav-subitem" href="#/s/market/buyers" onclick="event.preventDefault();ss2MkOpen('offers')" data-route="market" data-sub="buyers">Offers &amp; holds</a>
          <a class="ss2-nav-subitem" href="#/s/market/buyers" onclick="event.preventDefault();ss2MkOpen('orders')">Orders</a>
        </div>
      </div>
      ${_ss2NavItem('sales', 'sales', 'Sales &amp; reports')}
    </div>
    <div class="ss2-nav-foot">
      ${_ss2NavItem('qr', 'qr', 'Table QR &amp; storefront')}
      <button type="button" class="ss2-nav-item" onclick="openProfile()">${SS2_ICON.settings}<span class="ss2-nav-label">Settings</span></button>
      <button type="button" class="ss2-nav-item" onclick="ss2OpenHelp(event)" aria-haspopup="true">${SS2_ICON.help}<span class="ss2-nav-label">Help &amp; tour</span></button>
      <div class="ss2-account">
        <span class="ss2-avatar" aria-hidden="true">${SS2_ICON.user}</span>
        <span class="ss2-account-name" id="ss2AccountName"></span>
        <button type="button" class="ss2-signout" onclick="signOut()" aria-label="Sign out" title="Sign out">${SS2_ICON.signout}</button>
      </div>
    </div>`;
  layout.insertBefore(nav, layout.firstChild);

  const top = document.createElement('div');
  top.id = 'sellerTopBar';
  top.innerHTML = `
    <label class="ss2-search">${SS2_ICON.search}
      <input type="search" id="ss2Search" placeholder="Search cards, players, codes…" autocomplete="off" aria-label="Search your cards" oninput="ss2Search(this.value)">
    </label>
    <button type="button" class="ss2-sm-btn" id="ss2ShowModeBtn" onclick="smOpenFromNav()"><span class="ss2-dot" id="ss2ShowModeDot" style="display:none"></span>${SS2_ICON.play}<span>Open Show Mode</span></button>
    <button type="button" class="ss2-avatar-btn" id="ss2AvatarBtn" onclick="ss2OpenMore()" aria-label="Account and settings" style="display:none">${SS2_ICON.user}</button>`;
  main.insertBefore(top, main.firstChild);

  const inv = document.getElementById('adminInventoryPanel');
  const panel = (id, html) => {
    const d = document.createElement('section');
    d.id = id; d.className = 'ss2-panel'; d.style.display = 'none'; d.innerHTML = html;
    main.insertBefore(d, inv);
    return d;
  };
  panel('ss2Home', `
    <div class="ss2-head"><h1 class="ss2-title">Home</h1><p class="ss2-lede" id="ss2HomeLede"></p></div>
    <div class="ss2-home" id="ss2HomeBody">
      <div class="ss2-card ss2-next" id="ss2NextShow"></div>
      <div class="ss2-card xe-home-sales" id="xeHomeSale" style="display:none"></div>
      <div class="ss2-card ss2-rows" id="ss2HomeNeeds" style="display:none"></div>
      <div class="ss2-card ss2-flow" id="ss2Flow" style="display:none"></div>
      <div class="ss2-kpis" id="ss2Kpis">
        <a class="ss2-kpi" href="#/s/inventory" id="ss2KpiAvail"><span class="ss2-kpi-lbl">Available</span><span class="ss2-kpi-val" id="ss2KpiAvailVal"></span><span class="ss2-kpi-sub" id="ss2KpiAvailSub"></span></a>
        <a class="ss2-kpi ss2-mk-only-block" href="#/s/inventory" onclick="ss2InvOpen('listed');return false" id="ss2KpiListed"><span class="ss2-kpi-lbl">Listed online</span><span class="ss2-kpi-val" id="ss2KpiListedVal">0</span><span class="ss2-kpi-sub" id="ss2KpiListedSub"></span></a>
        <a class="ss2-kpi" href="#/s/sales" id="ss2KpiSales"><span class="ss2-kpi-lbl">Sales this month</span><span class="ss2-kpi-val" id="ss2KpiSalesVal">$0</span><span class="ss2-kpi-sub" id="ss2KpiSalesSub"></span></a>
        <a class="ss2-kpi" href="#/s/sales/shows" id="ss2KpiProfit"><span class="ss2-kpi-lbl">Net profit this month</span><span class="ss2-kpi-val" id="ss2KpiProfitVal">—</span><span class="ss2-kpi-sub" id="ss2KpiProfitSub">on cards with a cost</span></a>
      </div>
    </div>
    <div id="ss2HomeChecklist" class="ss2-hidden-holder"></div>
    <div id="ss2HomeStats" class="ss2-hidden-holder"></div>`);
  panel('ss2Shows', `
    <div class="ss2-head ss2-head-row ss2-shows-head">
      <h1 class="ss2-title">Shows</h1>
      <div class="ss2-shows-actions">
        <button type="button" class="btn btn-ghost ss2-cta" onclick="ss2LogOutsideShow()">Log a show outside CardShow</button>
        <button type="button" class="btn btn-primary ss2-cta" onclick="openJoinShow()">+ Join a show</button>
      </div>
    </div>
    <div class="ss2-seg ss2-shows-seg" role="tablist" aria-label="Upcoming or past shows">
      <button type="button" role="tab" class="ss2-seg-btn active" data-seg="up" aria-selected="true" onclick="ss2ShowsSeg('up')">Upcoming</button>
      <button type="button" role="tab" class="ss2-seg-btn" data-seg="past" aria-selected="false" onclick="ss2ShowsSeg('past')">Past</button>
    </div>
    <div class="ss2-shows-up">
      <div class="ss2-card ss2-showcard" id="ss2ShowCard"></div>
      <div class="ss2-card ss2-rows" id="ss2AlsoShows" style="display:none"></div>
      <div class="ss2-card ss2-rows" id="ss2OpenShows" style="display:none"></div>
    </div>
    <div class="ss2-shows-past">
      <div class="ss2-card ss2-rows" id="ss2PastShows"><div class="ss2-card-title">Past shows</div><div class="ss2-row-meta">Loading…</div></div>
    </div>
    <div id="ss2GetReady" style="display:none"></div>`);
  panel('ss2Market', `
    <div class="ss2-head ss2-head-row ss2-shows-head">
      <h1 class="ss2-title">Marketplace</h1>
      <div class="ss2-shows-actions">
        <button type="button" class="btn btn-ghost ss2-cta" id="ss2MkIgBtn" style="display:none" onclick="ss2Go('import/instagram')">From an Instagram post</button>
        <button type="button" class="btn btn-ghost ss2-cta" aria-haspopup="menu" aria-expanded="false" onclick="ss2Menu(event,'mksettings')">Selling settings ▾</button>
      </div>
    </div>
    <div class="ss2-seg ss2-mk-seg" role="tablist" aria-label="Buyers or listings">
      <a role="tab" href="#/s/market/buyers" class="ss2-seg-btn" data-mkseg="buyers">Buyers <span id="ss2MkSegN"></span></a>
      <a role="tab" href="#/s/market" class="ss2-seg-btn" data-mkseg="">Listings</a>
    </div>
    <div class="ss2-mk-listings">
      <div class="ss2-card ss2-rows" id="ss2MkIg" style="display:none"></div>
      <div class="ss2-card ss2-mk-box ss2-mk-store" id="ss2MkStore" style="display:none"></div>
      <div class="ss2-card-title ss2-mk-h">Decide what to list</div>
      <div class="ss2-mk-decide" id="ss2MkDecide"></div>
      <div class="ss2-card ss2-mk-comps" id="ss2MkComps"></div>
    </div>
    <div class="ss2-mk-buyers ss2-card" id="ss2MkBuyers">
      <div class="ss2-card-title ss2-mk-h">Buyers waiting on you</div>
      <div class="ss2-mk-tabs" role="tablist" aria-label="Buyer requests" id="ss2MkTabs"></div>
      <div id="ss2MkSlotOrders" class="ss2-mk-slot" data-tab="orders"></div>
      <div id="ss2MkSlotOffers" class="ss2-mk-slot" data-tab="offers"></div>
      <div id="ss2MkSlotHolds" class="ss2-mk-slot" data-tab="holds"></div>
    </div>`);
  panel('ss2Qr', `<div class="ss2-head"><h1 class="ss2-title">Table QR &amp; storefront</h1></div><div class="ss2-card" id="ss2QrBody"></div>`);
  // #/s/import/instagram (js/ig-import.js) and #/s/import/review (js/ig-review.js)
  panel('ss2Import', `<div id="igImportRoot"></div><div id="igReviewRoot" style="display:none"></div>`);
  panel('ss2SalesHead', `
    <div class="ss2-head ss2-head-row">
      <a class="ss2-back" href="#/s/home" aria-label="Back to Home">${SS2_ICON.chev}</a>
      <h1 class="ss2-title">Sales &amp; reports</h1>
      <div class="ss2-seg" role="tablist">
        <a role="tab" href="#/s/sales" data-sub="" class="ss2-seg-btn">Sales</a>
        <a role="tab" href="#/s/sales/shows" data-sub="shows" class="ss2-seg-btn">Show results</a>
      </div>
    </div>
    <div id="ss2SalesMain">
      <div class="ss2-sales-ctl">
        <div class="ss2-seg ss2-period" id="ss2Period" role="group" aria-label="Period">
          <button type="button" class="ss2-seg-btn" data-period="last" onclick="ss2SetPeriod('last')">Last show</button>
          <button type="button" class="ss2-seg-btn" data-period="month" onclick="ss2SetPeriod('month')">This month</button>
          <button type="button" class="ss2-seg-btn" data-period="year" onclick="ss2SetPeriod('year')">This year</button>
          <button type="button" class="ss2-seg-btn" data-period="all" onclick="ss2SetPeriod('all')">All time</button>
        </div>
        <span class="ss2-sales-filter" id="ss2ShowFilterSlot"></span>
        <button type="button" class="btn btn-ghost ss2-cta" onclick="exportReportCSV()">Export CSV</button>
        <button type="button" class="btn btn-ghost ss2-cta" onclick="openManualSaleModal()">+ Log a manual sale</button>
      </div>
      <div class="ss2-kpis ss2-sales-totals" id="ss2SalesTotals"></div>
      <div class="ss2-card ss2-sales-quality" id="ss2SalesQuality" role="status" style="display:none"></div>
      <div class="ss2-sales-grid">
        <div class="ss2-card" id="ss2ProfitByShow"></div>
        <div class="ss2-card" id="ss2Channels"></div>
      </div>
    </div>
    <div class="ss2-card ss2-baseline" id="ss2BaselineCard">
      <div class="ss2-baseline-text"><b>Inventory baseline</b><span id="ss2BaselineHolder"></span><span class="ss2-row-meta" id="ss2BaselineNone">Set a baseline to see how your inventory grows from today.</span></div>
      <button type="button" class="btn btn-ghost ss2-cta" onclick="shSetBaseline()">Set baseline</button>
    </div>`);

  const tabs = document.createElement('div');   // not <nav>: app.html styles every <nav> as the sticky top bar
  tabs.id = 'sellerTabBarV2';
  tabs.setAttribute('role', 'navigation');
  tabs.setAttribute('aria-label', 'Seller sections');
  tabs.innerHTML = `
    <a class="ss2-tab" href="#/s/home" data-route="home">${SS2_ICON.home}<span>Home</span></a>
    <a class="ss2-tab" href="#/s/inventory" data-route="inventory">${SS2_ICON.cards}<span>Cards</span></a>
    <button type="button" class="ss2-tab ss2-tab-plus" onclick="openQuickActions()" aria-label="Sell or add cards">${SS2_ICON.plus}</button>
    <a class="ss2-tab" href="#/s/shows" data-route="shows">${SS2_ICON.shows}<span>Shows</span></a>
    <a class="ss2-tab" href="#/s/market/buyers" data-route="market" id="ss2TabMarket">${SS2_ICON.market}<span>Market</span><span class="ss2-badge" id="ss2TabMarketBadge" style="display:none"></span></a>
    <button type="button" class="ss2-tab" data-route="more" id="ss2TabMore" onclick="ss2OpenMore()">${SS2_ICON.more}<span>More</span></button>`;
  document.body.appendChild(tabs);

  const sheet = document.createElement('div');
  sheet.id = 'ss2MoreSheet';
  sheet.className = 'ss2-sheet-overlay';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'More');
  sheet.addEventListener('click', e => { if (e.target === sheet) ss2CloseMore(); });
  sheet.innerHTML = `<div class="ss2-sheet">
    <div class="ss2-sheet-grab" aria-hidden="true"></div>
    <button type="button" class="ss2-sheet-row ss2-sheet-profile" onclick="ss2CloseMore();openProfile()">${SS2_ICON.user}<span><b id="ss2MoreName"></b><small>Profile &amp; how buyers reach you</small></span></button>
    <a class="ss2-sheet-row" href="#/s/sales" onclick="ss2CloseMore()">${SS2_ICON.sales}<span>Sales &amp; reports</span></a>
    <a class="ss2-sheet-row" href="#/s/qr" onclick="ss2CloseMore()">${SS2_ICON.qr}<span>Table QR &amp; storefront</span></a>
    <button type="button" class="ss2-sheet-row" onclick="ss2CloseMore();openProfile()">${SS2_ICON.settings}<span>Settings</span></button>
    <div class="ss2-sheet-label">Help &amp; tour</div>
    <button type="button" class="ss2-sheet-row" onclick="ss2CloseMore();replayOnboarding()">${SS2_ICON.play}<span>Replay the tour</span></button>
    <button type="button" class="ss2-sheet-row" onclick="ss2CloseMore();openFeatureGuide()">${SS2_ICON.help}<span>Feature guide</span></button>
    <button type="button" class="ss2-sheet-row" onclick="ss2CloseMore();tipsReset()">${SS2_ICON.help}<span>Show tips again</span></button>
    <a class="ss2-sheet-row" href="/downloads/CardShow_Inventory_Template.xlsx" download onclick="ss2CloseMore()">${SS2_ICON.cards}<span>Spreadsheet template</span></a>
    <a class="ss2-sheet-row" href="mailto:support@getcardshow.com?subject=CardShow%20help" onclick="ss2CloseMore()">${SS2_ICON.help}<span>Contact support</span></a>
    <button type="button" class="ss2-sheet-row" onclick="ss2CloseMore();signOut()">${SS2_ICON.signout}<span>Sign out</span></button>
    <button type="button" class="btn btn-ghost ss2-sheet-close" onclick="ss2CloseMore()">Close</button>
  </div>`;
  document.body.appendChild(sheet);

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet.classList.contains('open')) ss2CloseMore(); });
}

// Wraps app functions so the shell hears about changes. Each wrapper calls the
// original unchanged, then refreshes the shell (only while it's mounted).
function _ss2Wrap() {
  if (_ss2Wrapped) return;
  if (typeof gsRender === 'function') {
    const orig = gsRender;
    window.gsRender = function () { const r = orig.apply(this, arguments); if (_ss2On) ss2RenderFlow(); return r; };
  }
  if (typeof gsShowAgain === 'function') {
    const orig = gsShowAgain;
    window.gsShowAgain = function () {
      if (!_ss2On) return orig.apply(this, arguments);
      if (typeof closeHelpMenu === 'function') closeHelpMenu();
      _gsSave({ dismissed: false, collapsed: false });
      ss2Go('home');
      ss2RenderFlow();
      const box = document.getElementById('ss2Flow');
      if (box && box.style.display !== 'none') box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else showToast("✓ You've done every step");
    };
  }
  // Phase 5: in v2 with the marketplace switch on, Orders / Offers / Holds live on the Marketplace page.
  [['openOrdersPanel', 'orders'], ['openOffersPanel', 'offers'], ['openHoldsPanel', 'holds']].forEach(([n, tab]) => {
    const orig = window[n];
    if (typeof orig !== 'function') return;
    window[n] = function () { if (_ss2On && _ss2Mk()) { ss2MkOpen(tab); return; } return orig.apply(this, arguments); };
  });
  [['closeOrdersPanel', 'ordOverlay'], ['closeOffersPanel', 'moOverlay'], ['closeHoldsPanel', 'mhOverlay']].forEach(([n, id]) => {
    const orig = window[n];
    if (typeof orig !== 'function') return;
    window[n] = function () { if (document.getElementById(id)?.classList.contains('ss2-embed')) return; return orig.apply(this, arguments); };
  });
  [['ordLoad', 'ordOverlay'], ['moLoad', 'moOverlay'], ['mhLoad', 'mhOverlay']].forEach(([n, id]) => {
    const orig = window[n];
    if (typeof orig !== 'function') return;
    window[n] = function () {
      const ov = document.getElementById(id);
      if (ov && ov.classList.contains('ss2-embed')) ov.classList.add('open');   // keeps the original re-render on
      return orig.apply(this, arguments);
    };
  });
  // Phase 6: This month / This year scope the classic report and its CSV by sale date.
  ['updateReport', 'exportReportCSV'].forEach(n => {
    const orig = window[n];
    if (typeof orig !== 'function') return;
    window[n] = function () {
      const r = _ss2WithPeriod(() => orig.apply(this, arguments));
      if (n === 'updateReport' && _ss2On && _ss2Route === 'sales') { try { ss2RenderSales(); } catch (e) { console.warn('[seller-shell]', e); } }
      return r;
    };
  });
  if (typeof _helpShowSidebar === 'function') {
    const orig = _helpShowSidebar;
    window._helpShowSidebar = function (elId) {
      if (_ss2On && /^sellerShows/.test(String(elId))) { ss2Go('shows'); return; }
      return orig.apply(this, arguments);
    };
  }
  _ss2Wrapped = true;
  _ss2HelpWrap();
  const after = (name, fn) => {
    const orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function () { const r = orig.apply(this, arguments); try { if (_ss2On) fn.apply(this, arguments); } catch (e) { console.warn('[seller-shell]', e); } return r; };
  };
  ['updateStats', 'renderSellerShowsList', '_ordRenderStrip', '_moRenderStrip', '_mhRenderStrip'].forEach(n => after(n, ss2Refresh));
  // Inventory (Phase 2): the shell picks the rows (view + filters + search) and keeps the selection.
  const origRender = window.renderSellerTable;
  if (typeof origRender === 'function') {
    window.renderSellerTable = function (rows) {
      if (!_ss2On || currentRole !== 'seller') return origRender.apply(this, arguments);
      return ss2InvRender(origRender);
    };
  }
  // Show Home's "← Shows" goes back to the list: keep the URL in step.
  after('shRenderListView', () => { if (_ss2Route === 'sales' && _ss2Sub === 'show') { _ss2Routing = true; try { history.replaceState(null, '', location.pathname + location.search + '#/s/sales/shows'); _ss2Sub = 'shows'; } finally { _ss2Routing = false; } } });
  // Show Mode closing clears its hash; put the seller back where they were.
  after('closeShowMode', () => { if (!location.hash || location.hash === '#') _ss2Replace(_ss2Route + (_ss2Sub ? '/' + _ss2Sub : '')); });
  // Phase 7: in v2, the Sell screen offers Snap & Log only while a joined show runs today.
  after('qaShow', screen => {
    if (screen !== 'sell') return;
    const b = document.querySelector('#qaScreenSell .qa-choice[onclick*="snap"]');
    if (b) b.style.display = _ss2On && !ss2ShowToday() ? 'none' : '';
  });
  // Old callers (Feature guide, tips, tests) still switch tabs; keep the URL in step.
  after('switchSellerTab', tab => {
    if (_ss2Routing) return;
    const r = tab === 'report' ? 'sales' : tab === 'shows' ? 'sales/shows' : 'inventory';
    _ss2Replace(r);
  });
}

// ── Mount / unmount ──
function ss2Init() {
  if (!ss2IsEnabled() || currentRole !== 'seller') return;
  _ss2Build();
  _ss2Wrap();
  if (!document.getElementById('sellerNav')) return;
  _ss2On = true;
  document.body.classList.add('seller-v2');
  _ss2MoveInto('sellerQrPanel', 'ss2QrBody');
  _ss2MoveInto('sellerStatsRow', 'ss2HomeStats');
  _ss2MoveInto('statTotal', 'ss2KpiAvailVal');
  _ss2MoveInto('statValue', 'ss2KpiAvailSub');
  _ss2MoveInto('gsChecklist', 'ss2HomeChecklist');
  _ss2MoveInto('baselineStrip', 'ss2BaselineHolder');
  _ss2InvMount();
  _ss2SalesMount();
  _ss2Copy(true);
  const name = document.getElementById('ss2AccountName'); if (name) name.textContent = '@' + currentSeller;
  const more = document.getElementById('ss2MoreName'); if (more) more.textContent = '@' + currentSeller;
  const m = location.hash.match(SS2_HASH_RE);
  if (/^#\/sm\//.test(location.hash)) {
    _ss2Show(_ss2Last());            // Show Mode is (re)opening on top; this is what's under it
  } else if (m) {
    ss2Route();
  } else {
    _ss2Replace(_ss2Last());
  }
  ss2Refresh();
}

function ss2Teardown() {
  if (typeof igReviewReset === 'function') igReviewReset();
  if (!_ss2Built) return;
  _ss2ThumbIndexLoaded = false;
  _ss2Pl = null; _ss2PlAt = 0;
  _ss2MkUnembed(); _ss2MkTab = 'all';
  _ss2SalesUnmount(); _ss2Period = 'all'; _ss2PlReports = {}; _ss2PlReportsAt = 0; _ss2PlLoading = new Set();
  _ss2ShowFocus = null; _ss2AddTo = null; _ss2PastAt = 0; _ss2PastList = null; _ss2SnapTimes = {};
  _ss2InvUnmount();
  _ss2Copy(false); _ss2HelpBulkId = null;
  _ss2On = false;
  document.body.classList.remove('seller-v2');
  document.body.className = document.body.className.replace(/\bss2-route-\S+/g, '').trim();
  ss2CloseMore();
  for (const { el, parent, next } of _ss2Moved.reverse()) {
    if (next && next.parentNode === parent) parent.insertBefore(el, next); else parent.appendChild(el);
  }
  _ss2Moved = [];
  document.querySelectorAll('.ss2-panel').forEach(p => { p.style.display = 'none'; });
  if (SS2_HASH_RE.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  const inp = document.getElementById('ss2Search'); if (inp) inp.value = '';
  const menu = document.getElementById('navHelpMenu'); if (menu) { menu.style.left = ''; menu.style.display = 'none'; }
}

function _ss2MoveInto(id, targetId) {
  const el = document.getElementById(id), target = document.getElementById(targetId);
  if (!el || !target || target.contains(el)) return;
  _ss2Moved.push({ el, parent: el.parentNode, next: el.nextSibling });
  target.appendChild(el);
}

// ── Routing ──
function _ss2LastKey() { return 'ss2Last:' + (currentSeller || ''); }
function _ss2Last() {
  try {
    const v = localStorage.getItem(_ss2LastKey()) || 'home';
    return _ss2Valid(v.split('/')[0]) ? v : 'home';
  } catch (_) { return 'home'; }
}
function _ss2Valid(r) {
  return SS2_ROUTES.includes(r) && (r !== 'market' || _ss2Mk())
    && (r !== 'import' || (typeof igEnabled === 'function' && igEnabled())       // Instagram imports (js/ig-import.js)
        || (typeof xsEnabled === 'function' && xsEnabled()));                   // and "From X" (X stack sales)
}
function _ss2Replace(path) {
  history.replaceState(null, '', location.pathname + location.search + '#/s/' + path);
  ss2Route();
}
function ss2Go(path) {
  if (location.hash === '#/s/' + path) ss2Route(); else location.hash = '#/s/' + path;
}

function ss2Route() {
  if (!_ss2On) return;
  const m = location.hash.match(SS2_HASH_RE);
  if (!m) return;
  const route = m[1], sub = m[2] || '', third = m[3] || '', query = m[4] || '';
  if (route === 'market' && sub === 'imports') { _ss2Replace('import/review'); return; }   // link in the auto-list email
  if (!_ss2Valid(route)) { _ss2Replace('home'); return; }
  if (route === 'market' && query) {
    const tab = new URLSearchParams(query).get('tab');
    if (tab && SS2_MK_TABS.some(t => t.id === tab)) _ss2MkTab = tab;
    _ss2Replace('market' + (sub ? '/' + sub : ''));
    return;
  }
  if (route === 'import' && query) {        // #/s/import/x?event=<slug>: the "From X" form for that sale
    const q = new URLSearchParams(query);
    if (typeof igImportPreset === 'function') igImportPreset({ from: sub === 'x' ? 'x' : q.get('from'), event: q.get('event') });
    _ss2Replace('import/' + (sub || 'instagram'));
    return;
  }
  if (route === 'inventory' && query) {
    const addTo = new URLSearchParams(query).get('addTo');
    _ss2Replace('inventory');                 // keep the URL plain; the pick lives in memory
    if (addTo && shows[addTo]) ss2InvStartPick(addTo);
    return;
  }
  _ss2Show(route + (sub ? '/' + sub : '') + (third ? '/' + third : ''));
}

function _ss2Show(path) {
  const [route, sub = '', third = ''] = path.split('/');
  _ss2Route = _ss2Valid(route) ? route : 'home';
  _ss2Sub = sub;
  try { localStorage.setItem(_ss2LastKey(), _ss2Route + (sub ? '/' + sub : '') + (third ? '/' + third : '')); } catch (_) {}
  document.body.className = document.body.className.replace(/\bss2-route-\S+/g, '').trim();
  document.body.classList.add('ss2-route-' + _ss2Route);

  if (_ss2Route !== 'inventory') { ss2InvClearSelection(); _ss2AddTo = null; }
  if (_ss2Route !== 'inventory' && _ss2Inv) _ss2Inv.mkWhy = '';
  if (_ss2Route === 'market') _ss2MkEmbed(); else _ss2MkUnembed();
  const mkPanel = document.getElementById('ss2Market');
  if (mkPanel) mkPanel.classList.toggle('ss2-mk-onbuyers', _ss2Route === 'market' && sub === 'buyers');
  document.querySelectorAll('.ss2-mk-seg .ss2-seg-btn').forEach(a => {
    const on = a.dataset.mkseg === (sub === 'buyers' ? 'buyers' : '');
    a.classList.toggle('active', on); a.setAttribute('aria-selected', on ? 'true' : 'false');
  });   // other pages act on all cards, never a stale selection
  const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? '' : 'none'; };
  show('ss2Home', _ss2Route === 'home');
  show('ss2Shows', _ss2Route === 'shows');
  show('ss2Market', _ss2Route === 'market');
  show('ss2Qr', _ss2Route === 'qr');
  show('ss2Import', _ss2Route === 'import');
  show('ss2SalesHead', _ss2Route === 'sales');
  const invPanel = document.getElementById('adminInventoryPanel');
  const usesInv = _ss2Route === 'inventory' || _ss2Route === 'sales';
  if (invPanel) invPanel.style.display = usesInv ? 'block' : 'none';
  if (usesInv) {
    _ss2Routing = true;
    // sales/shows = the list; sales/show/<id> (or d-<dealer show id>) = that show's Show Home report.
    if (_ss2Route === 'sales' && sub === 'shows') { try { _shKey = null; } catch (_) {} }
    if (_ss2Route === 'sales' && sub === 'show' && third && typeof shOpenShow === 'function') {
      const dealer = third.startsWith('d-') ? third.slice(2) : null, showId = dealer ? null : third;
      try { _shKey = null; } catch (_) {}
      const s = showId && shows[showId];
      const row = (_ss2PastList || []).find(x => dealer ? x.dealer_show_id === dealer : x.show_id === showId);
      try {
        _shKey = { showId, dealerShowId: dealer, name: (row && row.name) || (s && s.name) || 'Show', kind: dealer ? 'private' : 'cardshow',
          date: s ? (s.date || '') : (row && row.start_date ? new Date(row.start_date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''),
          endDate: s ? (s.endDate || s.startDate) : (row && (row.end_date || row.start_date)) };
      } catch (_) {}
    }
    try { switchSellerTab(_ss2Route === 'inventory' ? 'inventory' : (sub === 'shows' || sub === 'show' ? 'shows' : 'report')); }
    finally { _ss2Routing = false; }
    if (_ss2Route === 'inventory' && typeof applyInventoryFilters === 'function') applyInventoryFilters();   // current view + filters
  }
  if (_ss2Route === 'qr' && typeof buildSellerQrPanel === 'function') buildSellerQrPanel();
  if (_ss2Route === 'import') {
    const review = sub === 'review';
    const a = document.getElementById('igImportRoot'), b = document.getElementById('igReviewRoot');
    if (a) a.style.display = review ? 'none' : '';
    if (b) b.style.display = review ? '' : 'none';
    if (review && typeof igReviewRender === 'function') igReviewRender();
    else if (typeof igImportRender === 'function') igImportRender(sub);
  }
  if (!(_ss2Route === 'import' && sub === 'review') && typeof igReviewLeave === 'function') igReviewLeave();
  if (_ss2Route === 'sales' && typeof shRenderBaseline === 'function') {
    shRenderBaseline();
    const strip = document.getElementById('baselineStrip'), none = document.getElementById('ss2BaselineNone');
    if (none) none.style.display = strip && strip.style.display !== 'none' && strip.innerHTML ? 'none' : '';
  }
  document.querySelectorAll('#sellerNav [data-route], #sellerTabBarV2 [data-route]').forEach(a => {
    const on = a.dataset.route === _ss2Route && (a.dataset.sub === undefined || a.dataset.sub === sub);
    a.classList.toggle('active', on);
    if (on && !a.classList.contains('ss2-nav-subitem')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  const salesHead = document.getElementById('ss2SalesHead');
  if (salesHead) salesHead.classList.toggle('ss2-sub-shows', sub === 'shows' || sub === 'show');
  document.querySelectorAll('#ss2SalesHead .ss2-seg-btn[data-sub]').forEach(a => {
    const on = a.dataset.sub === (sub === 'show' ? 'shows' : sub);
    a.classList.toggle('active', on);
    a.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  ss2CloseMore();
  window.scrollTo(0, 0);
  ss2Refresh();
  if (_ss2Route === 'shows') _ss2LoadPast();
  if (_ss2Route === 'market' && sub === 'buyers' && window.innerWidth >= 768) {
    document.getElementById('ss2MkBuyers')?.scrollIntoView({ block: 'start' });
  }
}

window.addEventListener('hashchange', () => {
  if (!_ss2On) return;
  if (/^#\/sm\//.test(location.hash)) return;          // Show Mode's own routes
  if (!location.hash || location.hash === '#') return;  // href="#" links: stay put
  if (SS2_HASH_RE.test(location.hash)) ss2Route();
});

// ── Refresh badges / counts (cheap, in-memory only) ──
function ss2Refresh() {
  if (!_ss2On) return;
  const mk = _ss2Mk();
  document.body.classList.toggle('ss2-mk', mk);
  const inv = typeof getSellerInventory === 'function' ? getSellerInventory() : [];
  const invCount = document.getElementById('ss2InvCount');
  if (invCount) invCount.textContent = inv.length ? inv.length.toLocaleString() : '';

  const soon = ss2NextShowSoon();
  const chip = document.getElementById('ss2ShowChip');
  if (chip) { chip.textContent = soon ? soon.label : ''; chip.style.display = soon ? '' : 'none'; }
  const dot = document.getElementById('ss2ShowModeDot');
  if (dot) dot.style.display = ss2ShowToday() ? '' : 'none';
  if (typeof igImportSyncEntry === 'function') igImportSyncEntry();
  const smBtn = document.getElementById('ss2ShowModeBtn');
  if (smBtn) smBtn.style.display = (typeof smIsEnabled === 'function' && smIsEnabled()) ? '' : 'none';

  const c = ss2MarketCounts();
  const setBadge = (id, n) => { const b = document.getElementById(id); if (b) { b.textContent = n > 99 ? '99+' : String(n); b.style.display = mk && n ? '' : 'none'; } };
  setBadge('ss2MarketBadge', c.total + c.instagram);
  setBadge('ss2TabMarketBadge', c.total + c.instagram);
  if (typeof igReviewStart === 'function') igReviewStart();   // keeps igReviewCount fresh (js/ig-review.js)
  const tm = document.getElementById('ss2TabMarket');
  if (tm) tm.setAttribute('aria-label', 'Market' + (c.total ? ', ' + c.total + ' need you' : ''));

  const needCount = _ss2RenderNeeds(c, mk);
  if (_ss2Route === 'inventory') ss2InvRefreshChrome();
  ss2RenderHome(needCount);
  ss2RenderShows();
  if (_ss2Route === 'market') ss2RenderMarket(c);
}

// ── Search (top bar) → the existing inventory filter ──
function ss2Search(v) {
  _ss2Sel.clear();
  const inp = document.getElementById('sellerSearchInput');
  if (inp) inp.value = v;
  if (_ss2Route !== 'inventory') ss2Go('inventory');
  if (typeof applyInventoryFilters === 'function') applyInventoryFilters();
}

// ── More sheet (phone More tab; the avatar button when Market takes slot 5) ──
function ss2OpenMore() {
  const s = document.getElementById('ss2MoreSheet');
  if (!s) return;
  s.classList.add('open');
  setTimeout(() => s.querySelector('.ss2-sheet-row')?.focus(), 30);
}
function ss2CloseMore() {
  const s = document.getElementById('ss2MoreSheet');
  if (s) s.classList.remove('open');
}

// Desktop nav "Help & tour": the existing help menu, opened beside the button.
function ss2OpenHelp(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('navHelpMenu');
  if (!menu) return;
  if (menu.style.display !== 'none') { menu.style.display = 'none'; return; }
  const r = (e && e.currentTarget ? e.currentTarget : document.body).getBoundingClientRect();
  menu.style.right = 'auto';
  menu.style.left = (r.right + 8) + 'px';
  menu.style.top = Math.max(8, Math.min(r.top - 120, window.innerHeight - 280)) + 'px';
  menu.style.display = 'block';
  const close = ev => { if (!menu.contains(ev.target)) { menu.style.display = 'none'; menu.style.left = ''; document.removeEventListener('click', close, true); } };
  setTimeout(() => document.addEventListener('click', close, true), 0);
}

// ══════ Phase 2: Inventory — saved views, filter bar, bulk-action bar ══════
// The classic table renderer (renderSellerTable) is kept; the shell decides which
// rows it gets (view + filters + search, ss2InvRows) and keeps a selection that
// survives re-renders. Rows start unchecked in v2 (the classic view pre-checks every
// unsold card). Every bulk action calls an existing function, which reads the checked
// rows, so the selection is always what's checked in the table.

const SS2_VIEWS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'available', label: 'Available', test: c => c.Status !== 'Sold' },
  { id: 'atshow', label: 'At a show', test: c => c.Status !== 'Sold' && _ss2CardOpenShows(c).length > 0 },
  { id: 'listed', label: 'Listed online', mk: true, test: c => _ss2Listed(c) },
  { id: 'attention', label: 'Needs attention', test: c => c.Status !== 'Sold' && !!ss2AttentionReason(c) },
  { id: 'sold', label: 'Sold', test: c => c.Status === 'Sold' },
];
const SS2_REASONS = {
  trust_flag: 'Stolen / lost report', needs_details: 'Needs details', no_price: 'No asking price', no_photo: 'No photo',
};
const SS2_SORTS = { recent: 'Recently added', price_desc: 'Price: high to low', price_asc: 'Price: low to high', player: 'Player A–Z', code: 'Stock code' };

let _ss2Inv = { view: 'available', custom: null, sport: '', graded: '', show: '', sort: 'recent', reason: '' };
let _ss2Sel = new Set();          // selected card objects
let _ss2InvBuilt = false;
let _ss2InvMoved = [];

function _ss2Listed(c) {
  if (typeof mkListing !== 'function' || c.Status === 'Sold') return false;
  const l = mkListing(c);
  return l === 'active' || l === 'reserved' || (typeof ordForCard === 'function' && !!ordForCard(c));
}
// Why a card can't go on sale yet, most serious first (null = fine).
function ss2AttentionReason(c) {
  if (c._trustFlag === 'flagged') return 'trust_flag';
  if (c.IdentificationStatus === 'unidentified') return 'needs_details';
  if (!(Number(c.Price) > 0)) return 'no_price';
  if (_ss2Mk() && typeof mkImageOk === 'function' && !mkImageOk(c)) return 'no_photo';
  return null;
}
function _ss2SportOf(c) {
  const e = typeof _effectiveCardCategory === 'function' ? _effectiveCardCategory(c) : null;
  return e ? (e.subcategory || e.category || '') : '';
}
function _ss2Graded(c) { return c.Grade !== '' && c.Grade != null && !isNaN(Number(c.Grade)); }
function _ss2ViewsKey() { return 'ss2Views:' + (currentSeller || ''); }
function ss2CustomViews() { try { return JSON.parse(localStorage.getItem(_ss2ViewsKey()) || '[]'); } catch (_) { return []; } }
function _ss2SaveCustomViews(v) { try { localStorage.setItem(_ss2ViewsKey(), JSON.stringify(v)); } catch (_) {} }

function _ss2Query() { return (document.getElementById('sellerSearchInput')?.value || '').trim().toLowerCase(); }
function _ss2MatchQuery(r, q) {
  if (!q) return true;
  const qKey = typeof stockCodeQueryKey === 'function' ? stockCodeQueryKey(q) : '';
  const qNeeds = q.length >= 4 && 'needs details'.startsWith(q);
  return (qNeeds && r.IdentificationStatus === 'unidentified' && r.Status !== 'Sold')
    || (qKey && r.StockCode && stockCodeKey(r.StockCode).startsWith(qKey))
    || [r.Player, r['Card Title'], typeof getSet === 'function' ? getSet(r) : '', r['Cert #'], r['Parallel/Variant']]
         .some(v => String(v || '').toLowerCase().includes(q));
}

// The rows the table shows: base view, then filters, then search, then sort.
function ss2InvRows() {
  const all = typeof getSellerInventory === 'function' ? getSellerInventory() : [];
  const view = SS2_VIEWS.find(v => v.id === _ss2Inv.view) || SS2_VIEWS[1];
  const q = _ss2Query();
  let rows = all.filter(c => view.test(c)
    && (!_ss2Inv.reason || ss2AttentionReason(c) === _ss2Inv.reason)
    && (!_ss2Inv.mkWhy || (typeof mkCantList === 'function' && mkListing(c) !== 'active' && mkCantList(c) === _ss2Inv.mkWhy))
    && (!_ss2Inv.sport || _ss2SportOf(c) === _ss2Inv.sport)
    && (!_ss2Inv.graded || (_ss2Inv.graded === 'graded') === _ss2Graded(c))
    && (!_ss2Inv.show || (_ss2Inv.show === '__none'
          ? !(c._shows instanceof Set && c._shows.size) : (c._shows instanceof Set && c._shows.has(_ss2Inv.show))))
    && _ss2MatchQuery(c, q));
  const pos = new Map(inventory.map((c, i) => [c, i]));
  const idx = c => pos.get(c) ?? -1;
  const by = {
    recent: (a, b) => idx(b) - idx(a),
    price_desc: (a, b) => (Number(b.Price) || 0) - (Number(a.Price) || 0),
    price_asc: (a, b) => (Number(a.Price) || 0) - (Number(b.Price) || 0),
    player: (a, b) => String(a.Player || a['Card Title'] || '').localeCompare(String(b.Player || b['Card Title'] || '')),
    code: (a, b) => String(a.StockCode || '~').localeCompare(String(b.StockCode || '~'), undefined, { numeric: true }),
  }[_ss2Inv.sort] || null;
  if (by) rows = rows.slice().sort(by);
  return rows;
}

// Replaces renderSellerTable's body while v2 is on (see _ss2Wrap).
function ss2InvRender(origRender) {
  const all = getSellerInventory();
  const rows = ss2InvRows();
  const tbody = document.getElementById('inventoryBody');
  if (!all.length || rows.length) origRender(rows);
  else if (tbody) {
    tbody.innerHTML = `<tr><td colspan="8"><div class="ss2-empty"><b>No cards in this view</b>
      <span>${_ss2Query() || _ss2Inv.sport || _ss2Inv.graded || _ss2Inv.show || _ss2Inv.reason ? 'Try clearing the search or filters.' : 'Cards show up here as soon as they match.'}</span>
      <button type="button" class="btn btn-ghost ss2-cta" onclick="ss2InvResetFilters()">Clear filters</button></div></td></tr>`;
  }
  // Keep only selected cards that are still shown, then restore the ticks.
  const shown = new Set(rows);
  for (const c of [..._ss2Sel]) if (!shown.has(c)) _ss2Sel.delete(c);
  if (tbody) tbody.querySelectorAll('.card-check').forEach(cb => {
    const card = inventory[parseInt(cb.dataset.idx, 10)];
    cb.checked = _ss2Sel.has(card);
    cb.setAttribute('aria-label', 'Select ' + ((card && card['Card Title']) || 'card'));
  });
  rows.forEach(_ss2AddWhereChips);
  rows.forEach(_ss2AddThumb);
  rows.forEach(_ss2AddAsking);
  _ss2LoadThumbs();
  ss2InvRefreshChrome();
}

// Card thumbnail beside the title (spec 2.5). Same lookup as Show Mode:
// the seller's photo (this device, or another device via a signed URL), then
// the catalog image, then a blank tile. Tap it to open Edit Card.
function _ss2ThumbHTML(c, idx) {
  const img = typeof smCardImage === 'function' ? smCardImage(c) : null;
  const label = _ss2Esc('Edit ' + (c['Card Title'] || 'card'));
  const inner = img
    ? `<img src="${_ss2Esc(img.url)}" alt="" loading="lazy"${img.source === 'stock' ? ` data-catalog="${_ss2Esc(c.CatalogCardId || '')}"` : ''} onerror="_ss2ThumbFailed(this)">`
    : '';
  return `<button type="button" class="ss2-thumb${img && img.source === 'stock' ? ' ss2-thumb--stock' : ''}${img ? '' : ' ss2-thumb--none'}" aria-label="${label}" onclick="openCEM(${idx})">${inner}</button>`;
}
function _ss2ThumbFailed(img) {
  if (img.dataset.catalog && navigator.onLine && typeof _smStockMissing !== 'undefined') _smStockMissing.add(img.dataset.catalog);
  const b = img.parentElement;
  if (b) b.classList.add('ss2-thumb--none');
  img.remove();
}
function _ss2AddThumb(c) {
  const idx = inventory.indexOf(c);
  const tr = document.getElementById('inv-row-' + idx);
  const cell = tr && tr.children[1];
  if (!cell || cell.querySelector('.ss2-cardcell')) return;
  const wrap = document.createElement('div');
  wrap.className = 'ss2-cardcell';
  wrap.innerHTML = _ss2ThumbHTML(c, idx) + '<div class="ss2-cardtext"></div>';
  const text = wrap.lastChild;
  while (cell.firstChild) text.appendChild(cell.firstChild);
  cell.appendChild(wrap);
  if (c.Status === 'Sold') wrap.firstChild.style.opacity = '0.4';
}
// Asking column: the classic Price cell, tappable to change the price right in the table.
// A card with no price says "Add price" (it can't be listed or sold at an asking price).
function _ss2AddAsking(c) {
  const idx = inventory.indexOf(c);
  const tr = document.getElementById('inv-row-' + idx);
  const td = tr && tr.querySelector('td[data-label="Price"]');
  if (!td || td.querySelector('.ss2-ask') || c.Status === 'Sold') return;
  const price = Number(c.Price) || 0;
  td.innerHTML = `<button type="button" class="ss2-ask${price ? '' : ' ss2-ask--none'}" aria-label="Asking price for ${_ss2Esc(c['Card Title'] || 'card')}: ${price ? '$' + price.toLocaleString() : 'none'}. Tap to change"
    onclick="ss2AskEdit(${idx}, this)">${price ? '$' + price.toLocaleString() : 'Add price'}</button>`;
}
function ss2AskEdit(idx, btn) {
  const c = inventory[idx];
  const td = btn && btn.parentNode;
  if (!c || !td) return;
  const was = Number(c.Price) || 0;
  td.innerHTML = `<input type="number" inputmode="decimal" min="0" step="1" class="ss2-ask-input" value="${was || ''}" placeholder="$" aria-label="Asking price">`;
  const input = td.firstChild;
  input.focus(); input.select();
  let done = false;
  const finish = save => {
    if (done) return; done = true;
    const v = input.value.trim();
    const n = v === '' ? 0 : parseFloat(v);
    if (save && (!Number.isFinite(n) || n < 0)) { showToast('Enter a price of $0 or more'); done = false; input.focus(); return; }
    if (save && n !== was) {
      c.Price = n;
      updateCardInDB(c);
      if (typeof syncBuyerView === 'function') syncBuyerView();
      updateStats();
      showToast(n ? `Asking price set to $${n.toLocaleString()}` : 'Asking price cleared');
    }
    applyInventoryFilters();
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

// Photos saved on this phone (once per sign-in) and signed URLs for photos
// taken on other devices; re-render only when something new arrived.
let _ss2ThumbIndexLoaded = false, _ss2ThumbBusy = false;
async function _ss2LoadThumbs() {
  if (_ss2ThumbBusy || typeof _smLoadRemoteThumbs !== 'function') return;
  _ss2ThumbBusy = true;
  let changed = false;
  try {
    if (!_ss2ThumbIndexLoaded && typeof _smLoadCaptureIndex === 'function') {
      _ss2ThumbIndexLoaded = true;
      const before = typeof _smThumbUrls !== 'undefined' ? _smThumbUrls.size : 0;
      await _smLoadCaptureIndex();
      changed = typeof _smThumbUrls !== 'undefined' && _smThumbUrls.size !== before;
    }
    if (await _smLoadRemoteThumbs()) changed = true;
  } catch (e) { console.warn('[seller-v2] thumbnails', e); }
  _ss2ThumbBusy = false;
  if (changed && _ss2On && _ss2Route === 'inventory' && typeof applyInventoryFilters === 'function') applyInventoryFilters();
}

// "Where it's for sale" chips under the card title: shows, and not-for-sale-yet.
function _ss2AddWhereChips(c) {
  const tr = document.getElementById('inv-row-' + inventory.indexOf(c));
  const cell = tr && tr.children[1];
  if (!cell || cell.querySelector('.ss2-where') || c.Status === 'Sold') return;
  const chips = [];
  for (const s of _ss2CardOpenShows(c)) {
    const r = _ss2ShowRange(s);
    const day = r ? new Date(r.start + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
    chips.push(`<span class="ss2-chip-show" title="${_ss2Esc(s.name || '')}">${_ss2Esc([day, (s.name || 'Show').slice(0, 18)].filter(Boolean).join(' · '))}</span>`);
  }
  if (typeof xeCardTagChips === 'function') chips.push(...xeCardTagChips(c));   // #tag of a joined stack sale
  if (_ss2Mk() && typeof mkImageOk === 'function' && !mkImageOk(c) && c.item_type !== 'sealed') chips.push('<span class="ss2-chip-warn">No photo</span>');
  if (!chips.length && !_ss2Listed(c)) chips.push('<span class="ss2-chip-muted">Not for sale yet</span>');
  const d = document.createElement('div');
  d.className = 'ss2-where';
  d.innerHTML = chips.join('');
  cell.appendChild(d);
}

function ss2InvSelected() { return [..._ss2Sel].filter(c => inventory.includes(c)); }
function ss2InvClearSelection() {
  _ss2Sel.clear();
  document.querySelectorAll('#inventoryBody .card-check').forEach(cb => { cb.checked = false; });
  _ss2ClosePop();
  ss2InvRefreshChrome();
}
function ss2InvToggleAll(on) {
  document.querySelectorAll('#inventoryBody .card-check').forEach(cb => {
    cb.checked = on;
    const card = inventory[parseInt(cb.dataset.idx, 10)];
    if (card) { if (on) _ss2Sel.add(card); else _ss2Sel.delete(card); }
  });
  ss2InvRefreshChrome();
}

// Counts, view tabs, filter options, header checkbox and the bulk bar. Never re-renders the table.
function ss2InvRefreshChrome() {
  if (!_ss2On || !_ss2InvBuilt) return;
  const all = getSellerInventory();
  const mk = _ss2Mk();
  const custom = ss2CustomViews();
  const tabs = document.getElementById('ss2Views');
  if (tabs) {
    tabs.innerHTML = SS2_VIEWS.filter(v => !v.mk || mk).map(v => {
      const on = !_ss2Inv.custom && _ss2Inv.view === v.id;
      return `<button type="button" role="tab" class="ss2-view${on ? ' active' : ''}" aria-selected="${on}" onclick="ss2InvSetView('${v.id}')">${v.label} <span class="ss2-view-n">${all.filter(v.test).length.toLocaleString()}</span></button>`;
    }).join('') + custom.map(v => {
      const on = _ss2Inv.custom === v.id;
      return `<span class="ss2-view-custom${on ? ' active' : ''}"><button type="button" role="tab" class="ss2-view${on ? ' active' : ''}" aria-selected="${on}" onclick="ss2InvApplyCustom('${_ss2Esc(v.id)}')">${_ss2Esc(v.name)}</button><button type="button" class="ss2-view-x" aria-label="Delete view ${_ss2Esc(v.name)}" onclick="ss2InvDeleteCustom('${_ss2Esc(v.id)}')">×</button></span>`;
    }).join('') + `<button type="button" class="ss2-view ss2-view-save" onclick="ss2InvSaveView()">+ Save view</button>`;
  }
  // Filter options from the cards the seller actually has.
  const setOpts = (id, opts, cur) => {
    const el = document.getElementById(id); if (!el) return;
    const html = opts.map(([v, l]) => `<option value="${_ss2Esc(v)}"${v === cur ? ' selected' : ''}>${_ss2Esc(l)}</option>`).join('');
    if (el.innerHTML !== html) el.innerHTML = html;
  };
  const sports = [...new Set(all.map(_ss2SportOf).filter(Boolean))].sort();
  setOpts('ss2FSport', [['', 'All sports'], ...sports.map(x => [x, x])], _ss2Inv.sport);
  setOpts('ss2FGraded', [['', 'Graded & raw'], ['graded', 'Graded'], ['raw', 'Raw']], _ss2Inv.graded);
  const myShows = _ss2MyShows().sort((a, b) => String((_ss2ShowRange(a) || {}).start || '').localeCompare(String((_ss2ShowRange(b) || {}).start || '')));
  setOpts('ss2FShow', [['', 'Any show'], ['__none', 'Not at a show'], ...myShows.map(s => [s.id, s.name || s.id])], _ss2Inv.show);
  setOpts('ss2FSort', Object.entries(SS2_SORTS), _ss2Inv.sort);
  const reason = document.getElementById('ss2Reason');
  if (reason) {
    const why = _ss2Inv.mkWhy;
    reason.style.display = _ss2Inv.reason || why ? '' : 'none';
    reason.innerHTML = why
      ? `Can't list yet: ${_ss2Esc((typeof MK_REASONS === 'object' && MK_REASONS[why]) || why)} <button type="button" class="ss2-view-x" aria-label="Show all available cards" onclick="ss2InvSetMkWhy('')">×</button>`
      : _ss2Inv.reason ? `Showing: ${_ss2Esc(SS2_REASONS[_ss2Inv.reason] || _ss2Inv.reason)} <button type="button" class="ss2-view-x" aria-label="Show all reasons" onclick="ss2InvSetReason('')">×</button>` : '';
  }

  const sel = ss2InvSelected();
  const boxes = [...document.querySelectorAll('#inventoryBody .card-check')];
  const head = document.getElementById('ss2SelAll');
  if (head) {
    head.checked = boxes.length > 0 && boxes.every(b => b.checked);
    head.indeterminate = !head.checked && boxes.some(b => b.checked);
  }
  const bar = document.getElementById('ss2BulkBar'), filters = document.getElementById('ss2FilterBar');
  document.body.classList.toggle('ss2-has-sel', sel.length > 0);
  if (bar) bar.style.display = sel.length ? '' : 'none';
  if (filters) filters.style.display = sel.length ? 'none' : '';
  const count = document.getElementById('ss2BulkCount');
  if (count) count.textContent = `${sel.length} selected`;
  if (sel.length && _ss2HelpBulkId) { const id = _ss2HelpBulkId; _ss2HelpBulkId = null; setTimeout(() => _ss2Pulse(document.getElementById(id)), 50); }
  const pick = _ss2AddTo && shows[_ss2AddTo];
  const pickBar = document.getElementById('ss2PickBar');
  if (pickBar) {
    pickBar.style.display = pick ? '' : 'none';
    pickBar.innerHTML = pick ? `<span>Choose the cards you're bringing to <b>${_ss2Esc(pick.name || 'the show')}</b>, then tap Add.</span>
      <button type="button" class="btn btn-ghost ss2-cta" onclick="ss2InvEndPick(true)">Done</button>` : '';
  }
  const showBtn = document.getElementById('ss2BulkShowBtn'), pickBtn = document.getElementById('ss2BulkPickBtn');
  if (showBtn) showBtn.style.display = pick ? 'none' : '';
  if (pickBtn) { pickBtn.style.display = pick ? '' : 'none'; if (pick) pickBtn.textContent = `Add ${sel.length} to ${pick.name || 'the show'}`; }
  const sell = document.getElementById('ss2BulkSell');
  if (sell) {
    const ok = sel.length === 1 && sel[0].Status !== 'Sold';
    sell.disabled = !ok;
    sell.title = sel.length > 1 ? 'Select one card to sell' : (sel.length === 1 && !ok ? 'This card is already sold' : '');
  }
}

// ── View / filter changes (each clears the selection) ──
function _ss2InvChanged() { _ss2Sel.clear(); if (typeof applyInventoryFilters === 'function') applyInventoryFilters(); }
function ss2InvSetView(id) { _ss2Inv.view = id; _ss2Inv.custom = null; _ss2Inv.reason = ''; _ss2Inv.mkWhy = ''; _ss2InvChanged(); }
function ss2InvSetMkWhy(w) { _ss2Inv.mkWhy = w || ''; _ss2InvChanged(); }
function ss2InvSetReason(r) { _ss2Inv.reason = r; if (r) { _ss2Inv.view = 'attention'; _ss2Inv.custom = null; } _ss2InvChanged(); }
function ss2InvFilter(key, value) { _ss2Inv[key] = value; if (key !== 'sort') _ss2Inv.custom = null; _ss2InvChanged(); }
function ss2InvResetFilters() {
  Object.assign(_ss2Inv, { custom: null, sport: '', graded: '', show: '', reason: '', mkWhy: '' });
  const q = document.getElementById('sellerSearchInput'); if (q) q.value = '';
  const top = document.getElementById('ss2Search'); if (top) top.value = '';
  _ss2InvChanged();
}
// Opens Inventory on a view, from another page (Home, Marketplace, Shows).
function ss2InvOpen(view, reason, mkWhy) {
  _ss2Inv.view = view || 'available'; _ss2Inv.custom = null; _ss2Inv.reason = reason || ''; _ss2Inv.mkWhy = mkWhy || '';
  _ss2Sel.clear();
  if (_ss2Route === 'inventory') applyInventoryFilters(); else ss2Go('inventory');
}
function ss2InvSaveView() {
  const name = (prompt('Name this view (it\'s saved on this device):') || '').trim().slice(0, 30);
  if (!name) return;
  const views = ss2CustomViews();
  const v = { id: 'v' + Date.now().toString(36), name, view: _ss2Inv.view, reason: _ss2Inv.reason, sport: _ss2Inv.sport,
    graded: _ss2Inv.graded, show: _ss2Inv.show, sort: _ss2Inv.sort, q: _ss2Query() };
  views.push(v);
  _ss2SaveCustomViews(views.slice(-12));
  _ss2Inv.custom = v.id;
  ss2InvRefreshChrome();
  showToast(`View "${name}" saved`);
}
function ss2InvApplyCustom(id) {
  const v = ss2CustomViews().find(x => x.id === id); if (!v) return;
  Object.assign(_ss2Inv, { view: v.view || 'available', reason: v.reason || '', sport: v.sport || '', graded: v.graded || '',
    show: v.show || '', sort: v.sort || 'recent', custom: v.id });
  const q = document.getElementById('sellerSearchInput'); if (q) q.value = v.q || '';
  _ss2Sel.clear();
  applyInventoryFilters();
}
function ss2InvDeleteCustom(id) {
  _ss2SaveCustomViews(ss2CustomViews().filter(v => v.id !== id));
  if (_ss2Inv.custom === id) _ss2Inv.custom = null;
  ss2InvRefreshChrome();
}

// ── Bulk actions ──
function ss2BulkSell() {
  const sel = ss2InvSelected();
  if (sel.length !== 1 || sel[0].Status === 'Sold') return;
  openSellDrawer(inventory.indexOf(sel[0]));
}
function ss2BulkAddToShow(showId) {
  _ss2ClosePop();
  const sel = ss2InvSelected(), show = shows[showId];
  if (!sel.length || !show) return;
  const already = sel.filter(c => c._shows instanceof Set && c._shows.has(showId)).length;
  const flagged = sel.filter(c => !(c._shows instanceof Set && c._shows.has(showId)) && c._trustFlag === 'flagged').length;
  const details = sel.filter(c => !(c._shows instanceof Set && c._shows.has(showId)) && c._trustFlag !== 'flagged' && c.IdentificationStatus === 'unidentified').length;
  const sold = sel.filter(c => c.Status === 'Sold').length;
  sellerPublishToShow(showId);   // reads the checked rows; skips cards already there; makes this the active show
  const added = Math.max(0, sel.length - already - flagged - details - sold);
  showToast(`Added ${added} card${added !== 1 ? 's' : ''} to ${show.name || 'the show'}`
    + (already ? ` · ${already} ${already === 1 ? 'was' : 'were'} already there` : '')
    + (flagged ? ` · ${flagged} held back (stolen/lost report)` : '')
    + (details ? ` · ${details} need details first` : ''));
  ss2InvClearSelection();
  if (_ss2AddTo === showId) { ss2InvEndPick(false); ss2Go('shows'); return; }
  applyInventoryFilters();
}
function ss2BulkRemoveFromShow(showId) {
  _ss2ClosePop();
  const sel = ss2InvSelected().filter(c => c._shows instanceof Set && c._shows.has(showId));
  if (!sel.length) return;
  sellerRemoveFromShow(showId, sel);
  ss2InvClearSelection();
  applyInventoryFilters();
}
function ss2BulkRun(kind) {
  _ss2ClosePop();
  const sel = ss2InvSelected();
  if (kind === 'codes') return assignStockCodesBulk(sel.filter(c => c.Status !== 'Sold' && !c.StockCode && c._dbId));
  if (kind === 'sport') return runSportValidation(getSportValidationCards());
  if (kind === 'csv') return exportInventoryCSV();
  if (kind === 'xlsx') return exportInventoryXLSX();
  if (kind === 'delete') { confirmBulkDelete(); _ss2Sel = new Set(ss2InvSelected()); return ss2InvRefreshChrome(); }
}

// ── Small popover menus (Add to show, More, Import / Export) ──
function _ss2ClosePop() {
  const p = document.getElementById('ss2Pop');
  if (p) { p.style.display = 'none'; p.innerHTML = ''; }
  document.querySelectorAll('[aria-expanded="true"][data-ss2-menu]').forEach(b => b.setAttribute('aria-expanded', 'false'));
}
function ss2Menu(e, kind) {
  if (e) e.stopPropagation();
  const btn = e && e.currentTarget;
  let pop = document.getElementById('ss2Pop');
  if (!pop) {
    pop = document.createElement('div');
    pop.id = 'ss2Pop'; pop.className = 'tc-dropdown ss2-pop'; pop.setAttribute('role', 'menu');
    document.body.appendChild(pop);
    document.addEventListener('click', ev => { if (!pop.contains(ev.target)) _ss2ClosePop(); });
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && pop.style.display !== 'none') _ss2ClosePop(); });
  }
  if (pop.style.display === 'block' && pop.dataset.kind === kind) { _ss2ClosePop(); return; }
  const item = (label, js, extra) => `<button type="button" role="menuitem" class="tc-dropdown-item ss2-pop-item" onclick="${js}"${extra || ''}>${label}</button>`;
  const today = typeof _todayISO === 'function' ? _todayISO() : new Date().toLocaleDateString('en-CA');
  const sel = ss2InvSelected();
  let html = '';
  if (kind === 'show') {
    const open = _ss2MyShows().filter(s => { const r = _ss2ShowRange(s); return !r || r.end >= today; });
    html = open.length
      ? '<div class="ss2-pop-label">Add the selected cards to</div>' + open.map(s => item(_ss2Esc(s.name || s.id), `ss2BulkAddToShow('${_ss2Esc(s.id)}')`)).join('')
      : '<div class="ss2-pop-label">You haven\'t joined a show that\'s coming up.</div>' + item('Join a show', 'ss2ClosePopAnd(openJoinShow)');
  } else if (kind === 'more') {
    const inShows = [...new Set(sel.flatMap(c => c._shows instanceof Set ? [...c._shows] : []))].filter(id => shows[id]);
    html = inShows.map(id => item('Take out of ' + _ss2Esc(shows[id].name || id), `ss2BulkRemoveFromShow('${_ss2Esc(id)}')`)).join('')
      + item('Assign stock codes', "ss2BulkRun('codes')")
      + item('Validate sport', "ss2BulkRun('sport')")
      + item('Export selected (CSV)', "ss2BulkRun('csv')")
      + item('Export selected (Excel)', "ss2BulkRun('xlsx')")
      + item('Delete selected', "ss2BulkRun('delete')", ' style="color:var(--danger)"');
  } else if (kind === 'mksettings') {
    html = item('Offer rules', "ss2ClosePopAnd(openOfferRules)")
      + item('How buyers pay you', "ss2ClosePopAnd(openPaymentMethods)")
      + item('Delivery defaults', "ss2ClosePopAnd(openMarketplacePanel)")
      + '<div class="ss2-pop-label">Delivery defaults (shipping, pickup) are set in the listing window.</div>';
  } else if (kind === 'io') {
    html = item('Upload a spreadsheet', "ss2ClosePopAnd(()=>document.querySelector('#uploadZone input[type=file]').click())")
      + `<a role="menuitem" class="tc-dropdown-item ss2-pop-item" href="/downloads/CardShow_Inventory_Template.xlsx" download onclick="_ss2ClosePop()">Download the template</a>`
      + (typeof igEnabled === 'function' && igEnabled() ? item('Add cards from an Instagram post', "ss2ClosePopAnd(()=>ss2Go('import/instagram'))") : '')
      + item('Export inventory (CSV)', 'ss2ClosePopAnd(exportInventoryCSV)')
      + item('Export inventory (Excel)', 'ss2ClosePopAnd(exportInventoryXLSX)');
  }
  pop.innerHTML = html;
  pop.dataset.kind = kind;
  pop.style.display = 'block';
  if (btn) {
    btn.setAttribute('aria-expanded', 'true'); btn.setAttribute('data-ss2-menu', '');
    const r = btn.getBoundingClientRect(), w = Math.min(280, window.innerWidth - 16);
    pop.style.width = w + 'px';
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    const h = pop.offsetHeight;
    pop.style.top = (r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  }
  pop.querySelector('.ss2-pop-item')?.focus();
}
// File pickers must open inside the click, so close the menu and run the action in the same turn.
function ss2ClosePopAnd(fn) { _ss2ClosePop(); try { fn(); } catch (e) { console.warn('[seller-shell]', e); } }

// Phone: checkboxes show only in select mode.
function ss2InvToggleSelectMode() {
  const on = !document.body.classList.contains('ss2-selecting');
  document.body.classList.toggle('ss2-selecting', on);
  const b = document.getElementById('ss2SelectBtn');
  if (b) { b.textContent = on ? 'Done' : 'Select'; b.setAttribute('aria-pressed', String(on)); }
  if (!on) ss2InvClearSelection();
}

// ── Build / mount ──
function _ss2InvBuild() {
  if (_ss2InvBuilt) return;
  const panel = document.getElementById('adminInventoryPanel');
  const toolbar = panel && panel.querySelector('.toolbar');
  if (!panel || !toolbar) return;
  _ss2InvBuilt = true;
  const box = document.createElement('div');
  box.id = 'ss2InvChrome';
  box.innerHTML = `
    <div class="ss2-head ss2-head-row ss2-inv-head">
      <h1 class="ss2-title">Inventory</h1>
      <div class="ss2-inv-actions">
        <button type="button" class="btn btn-ghost ss2-cta ss2-select-btn" id="ss2SelectBtn" aria-pressed="false" onclick="ss2InvToggleSelectMode()">Select</button>
        <button type="button" class="btn btn-ghost ss2-cta" id="ss2IoBtn" aria-haspopup="menu" aria-expanded="false" onclick="ss2Menu(event,'io')">Import / Export ▾</button>
        <button type="button" class="btn btn-primary ss2-cta" onclick="openQuickActions('add')">+ Add cards</button>
      </div>
    </div>
    <div class="ss2-views" id="ss2Views" role="tablist" aria-label="Saved views"></div>
    <div class="ss2-reason" id="ss2Reason" style="display:none"></div>
    <div class="ss2-pick" id="ss2PickBar" style="display:none" role="status"></div>
    <div class="ss2-filterbar" id="ss2FilterBar">
      <div class="ss2-filter-search" id="ss2SearchSlot"></div>
      <select id="ss2FSport" class="filter-select" aria-label="Sport" onchange="ss2InvFilter('sport',this.value)"></select>
      <select id="ss2FGraded" class="filter-select" aria-label="Graded or raw" onchange="ss2InvFilter('graded',this.value)"></select>
      <select id="ss2FShow" class="filter-select" aria-label="Show" onchange="ss2InvFilter('show',this.value)"></select>
      <select id="ss2FSort" class="filter-select" aria-label="Sort" onchange="ss2InvFilter('sort',this.value)"></select>
    </div>
    <div class="ss2-bulk" id="ss2BulkBar" role="toolbar" aria-label="Actions for the selected cards" style="display:none">
      <span class="ss2-bulk-count" id="ss2BulkCount" aria-live="polite"></span>
      <button type="button" class="btn btn-primary ss2-cta" id="ss2BulkShowBtn" aria-haspopup="menu" aria-expanded="false" onclick="ss2Menu(event,'show')">Add to show ▾</button>
      <button type="button" class="btn btn-primary ss2-cta" id="ss2BulkPickBtn" style="display:none" onclick="ss2BulkAddToShow(_ss2AddTo)"></button>
      <button type="button" class="btn btn-ghost ss2-cta ss2-mk-only" onclick="openMarketplacePanel()">List online</button>
      <button type="button" class="btn btn-ghost ss2-cta" id="ss2BulkComps" onclick="runCompCheck(getCompCheckCards())">Check comps</button>
      <button type="button" class="btn btn-ghost ss2-cta" id="ss2BulkSell" onclick="ss2BulkSell()">Mark sold</button>
      <button type="button" class="btn btn-ghost ss2-cta" id="ss2BulkMore" aria-haspopup="menu" aria-expanded="false" onclick="ss2Menu(event,'more')">More ▾</button>
      <button type="button" class="btn btn-ghost ss2-cta" onclick="ss2InvClearSelection()">Clear</button>
    </div>`;
  panel.insertBefore(box, toolbar);
  const tbody = document.getElementById('inventoryBody');
  if (tbody) tbody.addEventListener('change', e => {
    if (!_ss2On || !e.target.classList || !e.target.classList.contains('card-check')) return;
    const card = inventory[parseInt(e.target.dataset.idx, 10)];
    if (card) { if (e.target.checked) _ss2Sel.add(card); else _ss2Sel.delete(card); }
    ss2InvRefreshChrome();
  });
  const search = document.getElementById('sellerSearchInput');
  if (search) search.addEventListener('input', () => { if (_ss2On) { _ss2Sel.clear(); ss2InvRefreshChrome(); } });
}

function _ss2InvMount() {
  _ss2InvBuild();
  if (!_ss2InvBuilt) return;
  // Search box into the filter bar, header checkbox into the table head.
  const search = document.getElementById('sellerSearchInput'), slot = document.getElementById('ss2SearchSlot');
  if (search && slot && !slot.contains(search)) {
    _ss2InvMoved.push({ el: search, parent: search.parentNode, next: search.nextSibling, placeholder: search.placeholder });
    search.placeholder = 'Search player, set, cert or code…';
    search.setAttribute('aria-label', 'Search your cards');
    slot.appendChild(search);
  }
  const th = document.querySelector('#adminInventoryPanel .table-wrap thead th');
  if (th && !document.getElementById('ss2SelAll')) {
    th.innerHTML = '<input type="checkbox" id="ss2SelAll" aria-label="Select every card in this view" onchange="ss2InvToggleAll(this.checked)">';
  }
  const priceTh = [...document.querySelectorAll('#adminInventoryPanel .table-wrap thead th')].find(t => t.textContent.trim() === 'Price');
  if (priceTh) { priceTh.textContent = 'Asking'; priceTh.setAttribute('data-ss2-asking', '1'); }
  _ss2Sel.clear();
  _ss2Inv = { view: 'available', custom: null, sport: '', graded: '', show: '', sort: 'recent', reason: '', mkWhy: '' };
}
function _ss2InvUnmount() {
  _ss2Sel.clear();
  _ss2ClosePop();
  document.body.classList.remove('ss2-selecting', 'ss2-has-sel');
  for (const m of _ss2InvMoved.reverse()) {
    m.el.placeholder = m.placeholder;
    if (m.next && m.next.parentNode === m.parent) m.parent.insertBefore(m.el, m.next); else m.parent.appendChild(m.el);
  }
  _ss2InvMoved = [];
  const askTh = document.querySelector('#adminInventoryPanel .table-wrap thead th[data-ss2-asking]');
  if (askTh) { askTh.textContent = 'Price'; askTh.removeAttribute('data-ss2-asking'); }
  const head = document.getElementById('ss2SelAll'); if (head) head.parentNode.innerHTML = '';
}

// ══════ Phase 3: Home ══════
// Needs you: one list, most urgent first; each row opens the place where it's fixed
// (the existing panels until the Phase 5 Marketplace page exists). Counts come from
// the strips' own in-memory lists (no new poller). Returns the number of items.
function _ss2RenderNeeds(c, mk) {
  const el = document.getElementById('ss2HomeNeeds');
  if (!el) return 0;
  const rows = [];
  let total = 0;
  const row = (n, label, meta, js, urgent) => {
    total += n;
    rows.push(`<button type="button" class="ss2-row${urgent ? ' ss2-row-urgent' : ''}" onclick="${js}"><span>${label}</span><span class="ss2-row-meta">${meta}</span></button>`);
  };
  const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  if (mk) {
    if (c.toConfirm) {
      const soonest = ordToConfirm().map(o => o.confirm_by).filter(Boolean).sort()[0];
      const left = soonest && typeof _ordMinutesLeft === 'function' ? _ordMinutesLeft(soonest) : null;
      const leftTxt = left == null ? 'Confirm or say it\'s not available'
        : left >= 120 ? `Confirm within ${Math.round(left / 60)} hours` : `${left} min left to confirm`;
      row(c.toConfirm, plural(c.toConfirm, 'order') + ' to confirm', leftTxt, 'openOrdersPanel()', true);
    }
    if (c.offers) row(c.offers, plural(c.offers, 'offer') + ' waiting on you', 'Accept, counter or decline', 'openOffersPanel()');
    if (c.holds) row(c.holds, plural(c.holds, 'hold') + ' ending in 24 hours', 'Sold to them or release', 'openHoldsPanel()');
    if (c.toShip) row(c.toShip, plural(c.toShip, 'order') + ' to ship', 'Add tracking', 'openOrdersPanel()');
  }
  const igN = typeof igReviewCount === 'function' ? igReviewCount() : 0;
  if (igN) row(igN, `${igN} card${igN === 1 ? '' : 's'} from Instagram to review`, 'Check them, then add and list', "ss2Go('import/review')");
  if (typeof igSyncNeedsRows === 'function') igSyncNeedsRows().forEach(r => row(r.n, _ss2Esc(r.title), _ss2Esc(r.meta), r.js));
  if (typeof xkNeedsRows === 'function') xkNeedsRows(mk).forEach(r => row(r.n, _ss2Esc(r.title), _ss2Esc(r.meta), r.js, r.urgent));
  const snap = typeof ssNeedsDetails === 'function' ? ssNeedsDetails().length : 0;
  if (snap) row(snap, plural(snap, 'Snap &amp; Log capture') + ' need card details', 'Add the cards', 'ss2OpenSnapNeeds()');
  const counts = {};
  let blocked = 0;
  getSellerInventory().forEach(card => {
    if (card.Status === 'Sold') return;
    const r = ss2AttentionReason(card);
    if (r) { counts[r] = (counts[r] || 0) + 1; blocked++; }
  });
  if (blocked) {
    // Most serious reason first (stolen/lost report), else the most common one.
    const top = counts.trust_flag ? 'trust_flag' : Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const label = blocked === 1 ? '1 card can\'t go on sale' : `${blocked} cards can't go on sale`;
    const meta = blocked === counts[top] ? SS2_REASONS[top] : `${SS2_REASONS[top]} (${counts[top]}) and more`;
    row(blocked, label, meta, `ss2InvOpen('attention'${blocked === counts[top] ? `,'${top}'` : ''})`, top === 'trust_flag');
  }
  const hasCards = getSellerInventory().length > 0;
  if (rows.length) {
    el.innerHTML = '<div class="ss2-card-title">Needs you</div>' + rows.join('');
    el.style.display = '';
  } else if (hasCards) {
    el.innerHTML = '<div class="ss2-caught-up">You\'re all caught up</div>';
    el.style.display = '';
  } else {
    el.innerHTML = '';
    el.style.display = 'none';
  }
  return total;
}

// Nearest joined show that isn't over (any distance away).
function ss2NextShow() {
  const today = typeof _todayISO === 'function' ? _todayISO() : new Date().toLocaleDateString('en-CA');
  let best = null;
  for (const s of _ss2MyShows()) {
    const r = _ss2ShowRange(s);
    if (!r || r.end < today) continue;
    if (!best || r.start < best.r.start) best = { s, r };
  }
  if (!best) return null;
  const days = Math.round((new Date(best.r.start + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
  return { show: best.s, start: best.r.start, end: best.r.end, days: Math.max(0, days), today: best.r.start <= today };
}

function ss2RenderHome(needCount) {
  const body = document.getElementById('ss2HomeBody');
  if (!body) return;
  const inv = getSellerInventory();
  const isNew = inv.length === 0;
  body.classList.toggle('ss2-home-new', isNew);
  const next = ss2NextShow();

  const lede = document.getElementById('ss2HomeLede');
  if (lede) {
    const parts = [new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })];
    if (needCount) parts.push(needCount === 1 ? '1 thing needs you' : `${needCount} things need you`);
    if (next) parts.push(next.today ? 'show day today' : next.days === 1 ? 'next show tomorrow' : `next show in ${next.days} days`);
    lede.textContent = parts.join(' · ');
  }

  const card = document.getElementById('ss2NextShow');
  if (card) {
    if (isNew) {
      card.innerHTML = `<div class="ss2-next-empty"><b>Add your first cards</b>
        <span>Take a photo of a card or a whole case, upload a spreadsheet, or type one in.</span></div>
        <button type="button" class="btn btn-primary ss2-cta" onclick="openQuickActions('add')">+ Add cards</button>`;
    } else if (!next) {
      card.innerHTML = `<div class="ss2-next-empty"><b>No show coming up</b>
        <span>Join the show you're selling at, then choose which cards to bring.</span></div>
        <button type="button" class="btn btn-primary ss2-cta" onclick="openJoinShow()">Find a show to sell at</button>`;
    } else {
      const s = next.show;
      const d = new Date(next.start + 'T12:00:00');
      const avail = inv.filter(c => c.Status !== 'Sold');
      const atShow = avail.filter(c => c._shows instanceof Set && c._shows.has(s.id)).length;
      const table = s.tables && s.tables[currentSeller];
      const where = s.venue || (typeof parseShowLocation === 'function' && s.location ? parseShowLocation(s.location).venue : '') || s.location || '';
      const when = next.today ? 'Today' : next.days === 1 ? 'Tomorrow' : `In ${next.days} days`;
      const smOk = typeof smIsEnabled === 'function' && smIsEnabled() && typeof openShowMode === 'function';
      const btn = next.today && smOk
        ? `<button type="button" class="btn btn-primary ss2-cta" onclick="openShowMode('${_ss2Esc(s.id)}')">Open Show Mode</button>`
        : `<a class="btn btn-primary ss2-cta" href="#/s/shows">Choose cards for this show</a>`;
      card.innerHTML = `
        <div class="ss2-next-date" aria-hidden="true"><span>${d.toLocaleDateString(undefined, { month: 'short' })}</span><b>${d.getDate()}</b></div>
        <div class="ss2-next-main">
          <span class="ss2-next-when">${when}${table ? ` · Table ${_ss2Esc(table)}` : ''}</span>
          <b class="ss2-next-name">${_ss2Esc(s.name || 'Show')}</b>
          ${where ? `<span class="ss2-next-where">${_ss2Esc(where)}</span>` : ''}
          <span class="ss2-next-progress">Cards at this show <b>${atShow}</b> / ${avail.length} available</span>
          <span class="ss2-bar" aria-hidden="true"><span style="width:${avail.length ? Math.round(atShow / avail.length * 100) : 0}%"></span></span>
        </div>
        <div class="ss2-next-cta">${btn}</div>`;
    }
  }
  ss2RenderFlow();
  _ss2RenderKpis(inv);
  if (typeof xeDashRefresh === 'function') xeDashRefresh();   // live stack sale card (js/x-stack-events.js)
}

// Your selling flow: 4 steps over the Getting started list's own state (gs).
// Hide and collapse are the same saved flags as before.
function _ss2FlowSteps() {
  if (typeof _gsSteps !== 'function') return [];
  const g = {}; _gsSteps().forEach(x => { g[x.id] = x; });
  const mk = _ss2Mk();
  const joined = _ss2MyShows().length > 0;
  const steps = [
    { id: 'card', label: 'Add your cards', hint: 'Take a photo, upload a spreadsheet, or type one in.',
      done: !!(g.card && g.card.done), go: 'Add', js: "openQuickActions('add')" },
    { id: 'show', label: 'Join a show', hint: joined ? 'Choose which of your cards go to the show.' : 'Join the show you\'re selling at.',
      done: !!(g.show && g.show.done), go: joined ? 'Choose cards' : 'Join', js: joined ? "ss2Go('shows')" : 'openJoinShow()' },
  ];
  if (mk) steps.push({ id: 'listed', label: 'List cards on the marketplace', hint: 'Buyers can find, hold and buy them online.',
    done: getSellerInventory().some(_ss2Listed), go: 'List', js: 'openMarketplacePanel()' });
  const sale = !!(g.sale && g.sale.done), report = !!(g.report && g.report.done);
  steps.push({ id: 'sale', label: 'Record a sale & read your report', hint: sale ? 'See your sales and totals.' : 'Pick the card, then the price and how they paid.',
    done: sale && report, go: sale ? 'Open report' : 'Sell', js: sale ? "ss2Go('sales')" : "openQuickActions('sell')" });
  return steps;
}
function ss2RenderFlow() {
  const box = document.getElementById('ss2Flow');
  if (!box) return;
  const st = typeof _gsState === 'function' ? (_gsState() || {}) : {};
  const ready = typeof _gsDataReady !== 'undefined' && _gsDataReady && (typeof _obStateLoaded === 'undefined' || _obStateLoaded);
  const steps = _ss2FlowSteps();
  const done = steps.filter(x => x.done).length;
  if (!ready || !steps.length || st.dismissed || done === steps.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  box.style.display = '';
  box.classList.toggle('collapsed', !!st.collapsed);
  box.innerHTML = `
    <div class="ss2-flow-head">
      <button type="button" class="ss2-flow-toggle" onclick="gsToggleCollapse()" aria-expanded="${st.collapsed ? 'false' : 'true'}">
        <b>Your selling flow</b><span class="ss2-row-meta">${done} of ${steps.length} done</span></button>
      <button type="button" class="ss2-flow-hide" onclick="gsDismiss()">Hide</button>
    </div>
    <span class="ss2-bar" aria-hidden="true"><span style="width:${Math.round(done / steps.length * 100)}%"></span></span>
    <ol class="ss2-flow-list">${steps.map((x, i) => `
      <li class="ss2-flow-item${x.done ? ' done' : ''}">
        <span class="ss2-flow-check" aria-hidden="true">${x.done ? '✓' : i + 1}</span>
        <span class="ss2-flow-text"><b>${x.label}${x.done ? '<span class="sr-only"> (done)</span>' : ''}</b><small>${x.hint}</small></span>
        ${x.done ? '' : `<button type="button" class="btn btn-ghost ss2-cta ss2-flow-go" onclick="${x.js}">${x.go}</button>`}
      </li>`).join('')}</ol>`;
}

// Shows page "Get ready": profile and table QR, the two Getting started steps
// that aren't in the selling flow. Hidden once both are done.
function ss2RenderGetReady() {
  const el = document.getElementById('ss2GetReady');
  if (!el || typeof _gsSteps !== 'function') return;
  const g = {}; _gsSteps().forEach(x => { g[x.id] = x; });
  const items = [
    { s: g.profile, label: 'Fill in your profile', meta: 'Name plus WhatsApp or Instagram, so buyers can reach you', js: 'openProfile()' },
    { s: g.qr, label: 'Get your table QR code', meta: 'Buyers scan it at your table', js: "ss2Go('qr')" },
  ].filter(x => x.s);
  if (!items.length || items.every(x => x.s.done)) { el.style.display = 'none'; el.innerHTML = ''; return; }
  el.style.display = '';
  el.innerHTML = '<div class="ss2-card-title">Get ready</div>' + items.map(x => `
    <button type="button" class="ss2-row${x.s.done ? ' ss2-row-done' : ''}" onclick="${x.js}">
      <span>${x.s.done ? '✓ ' : ''}${x.label}</span><span class="ss2-row-meta">${x.s.done ? 'Done' : x.meta}</span></button>`).join('');
}

// KPI row. Available keeps the classic #statTotal / #statValue (moved in, updateStats writes them).
function _ss2Money(n) { return '$' + Math.round(Number(n) || 0).toLocaleString(); }
function _ss2MonthKey() { return (typeof _todayISO === 'function' ? _todayISO() : new Date().toLocaleDateString('en-CA')).slice(0, 7); }
function ss2MonthSales() {
  const m = _ss2MonthKey();
  const cards = getSellerInventory().filter(c => (typeof isSoldForCash === 'function' ? isSoldForCash(c) : c.Status === 'Sold') && String(c.SoldDate || '').slice(0, 7) === m);
  const snaps = typeof ssReportRows === 'function' ? ssReportRows(null).filter(r => String(r.SoldDate || '').slice(0, 7) === m) : [];
  const rows = cards.concat(snaps);
  return { count: rows.length, total: rows.reduce((t, r) => t + (Number(r.SoldPrice) || 0), 0) };
}
let _ss2Pl = null, _ss2PlAt = 0, _ss2PlBusy = false;
function _ss2RenderKpis(inv) {
  const avail = inv.filter(c => c.Status !== 'Sold');
  const sub = document.getElementById('ss2KpiAvailSub');
  if (sub && !sub.querySelector('.ss2-kpi-suffix')) sub.insertAdjacentHTML('beforeend', '<span class="ss2-kpi-suffix"> asking</span>');
  const listed = avail.filter(_ss2Listed).length;
  const set = (id, t) => { const e = document.getElementById(id); if (e) e.textContent = t; };
  set('ss2KpiListedVal', listed.toLocaleString());
  set('ss2KpiListedSub', avail.length ? `${Math.round(listed / avail.length * 100)}% of available` : 'of available');
  const ms = ss2MonthSales();
  set('ss2KpiSalesVal', _ss2Money(ms.total));
  set('ss2KpiSalesSub', ms.count === 1 ? '1 sale' : `${ms.count} sales`);
  if (_ss2Pl) {
    const pl = _ss2Pl;
    set('ss2KpiProfitVal', pl.shows ? (pl.net > 0 ? '+' : pl.net < 0 ? '−' : '') + _ss2Money(Math.abs(pl.net)) : '$0');
    const v = document.getElementById('ss2KpiProfitVal');
    if (v) v.className = 'ss2-kpi-val' + (pl.net > 0 ? ' ss2-pos' : pl.net < 0 ? ' ss2-neg' : '');
    set('ss2KpiProfitSub', pl.missing ? `on cards with a cost · ${pl.missing} without one` : 'on cards with a cost');
  }
  if (_ss2Route === 'home' && Date.now() - _ss2PlAt > 120000) _ss2LoadPl();
}
// Net profit this month = the Show Home P/L of this month's shows (dealer_show_list()).
async function _ss2LoadPl() {
  if (_ss2PlBusy || typeof db === 'undefined' || !db) return;
  _ss2PlBusy = true; _ss2PlAt = Date.now();
  try {
    const res = await db.rpc('dealer_show_list');
    if (!res.error && Array.isArray(res.data)) {
      const m = _ss2MonthKey();
      const mine = res.data.filter(x => String(x.start_date || '').slice(0, 7) === m);
      _ss2Pl = { shows: mine.length, net: mine.reduce((t, x) => t + (Number(x.net_pl) || 0), 0), missing: mine.reduce((t, x) => t + (Number(x.missing_cost) || 0), 0) };
      if (_ss2On) _ss2RenderKpis(getSellerInventory());
    } else if (res.error) {
      const sub = document.getElementById('ss2KpiProfitSub'); if (sub) sub.textContent = 'See Show results';
    }
  } catch (e) { console.warn('[seller-shell] show P/L', e); }
  _ss2PlBusy = false;
}
function ss2OpenSnapNeeds() {
  const rec = typeof ssNeedsDetails === 'function' ? ssNeedsDetails()[0] : null;
  const showId = (rec && rec.showId) || (typeof _smDefaultShowId === 'function' && _smDefaultShowId()) || (_ss2MyShows()[0] || {}).id;
  if (showId && typeof openShowMode === 'function') openShowMode(showId, '/needs');
}

// ══════ Phase 4: Shows ══════
let _ss2ShowFocus = null;    // show id the "Get ready" card is on (null = the next one)
let _ss2AddTo = null;        // Inventory "Pick from inventory" target show
let _ss2PastList = null;     // dealer_show_list() rows
let _ss2PastAt = 0;
let _ss2SnapTimes = {};      // showId → taken_at of its show_start snapshot ('' = none, undefined = not asked)
let _ss2Seg = 'up';

function _ss2Today() { return typeof _todayISO === 'function' ? _todayISO() : new Date().toLocaleDateString('en-CA'); }
function _ss2Upcoming() {
  const today = _ss2Today();
  return _ss2MyShows().map(s => ({ s, r: _ss2ShowRange(s) }))
    .filter(x => x.r ? x.r.end >= today : x.s.status !== 'past')
    .sort((a, b) => String((a.r || {}).start || '9').localeCompare(String((b.r || {}).start || '9')))
    .map(x => x.s);
}
function _ss2ShowWhen(s) {
  const r = _ss2ShowRange(s), today = _ss2Today();
  if (!r) return s.date || '';
  if (r.start <= today) return 'Today';
  const days = Math.round((new Date(r.start + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}
function _ss2ShowWhere(s) {
  return s.venue || (typeof parseShowLocation === 'function' && s.location ? parseShowLocation(s.location).venue : '') || s.location || '';
}
function _ss2Csf(s) { try { return typeof csfLineHTML === 'function' ? csfLineHTML(s) : ''; } catch (_) { return ''; } }

function ss2ShowsSeg(seg) {
  _ss2Seg = seg === 'past' ? 'past' : 'up';
  const panel = document.getElementById('ss2Shows');
  if (panel) panel.classList.toggle('ss2-seg-past', _ss2Seg === 'past');
  document.querySelectorAll('.ss2-shows-seg .ss2-seg-btn').forEach(b => {
    const on = b.dataset.seg === _ss2Seg;
    b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  if (_ss2Seg === 'past') _ss2LoadPast();
}
function ss2ShowsFocus(id) {
  _ss2ShowFocus = id;
  ss2RenderShows();
  document.getElementById('ss2ShowCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function ss2RenderShows() {
  const card = document.getElementById('ss2ShowCard');
  if (!card) return;
  const up = _ss2Upcoming();
  const focus = (_ss2ShowFocus && up.find(s => s.id === _ss2ShowFocus)) || up[0] || null;
  if (!focus) _ss2ShowFocus = null;
  card.innerHTML = focus ? _ss2ShowCardHTML(focus) : `<div class="ss2-next-empty"><b>No show coming up</b>
    <span>Join the show you're selling at, then choose which cards to bring.</span></div>
    <button type="button" class="btn btn-primary ss2-cta" onclick="openJoinShow()">Find a show to sell at</button>`;
  if (focus) _ss2LoadSnapTime(focus.id);

  const also = document.getElementById('ss2AlsoShows');
  const others = up.filter(s => s !== focus);
  if (also) {
    also.style.display = others.length ? '' : 'none';
    also.innerHTML = others.length ? '<div class="ss2-card-title">Also coming up</div>' + others.map(s => `
      <div class="ss2-row ss2-show-row">
        <span class="ss2-show-row-main"><b>${_ss2Esc(s.name || 'Show')}</b>
          <span class="ss2-row-meta">${_ss2Esc([s.date, _ss2ShowWhere(s)].filter(Boolean).join(' · '))} · ${_ss2Esc(_ss2ShowWhen(s))}</span>${_ss2Csf(s)}</span>
        <button type="button" class="btn btn-ghost ss2-cta" onclick="ss2ShowsFocus('${_ss2Esc(s.id)}')">Get ready</button>
      </div>`).join('') : '';
  }

  const open = document.getElementById('ss2OpenShows');
  const joinable = typeof _joinableShows === 'function' ? _joinableShows().slice(0, 3) : [];
  if (open) {
    open.style.display = joinable.length ? '' : 'none';
    open.innerHTML = joinable.length ? '<div class="ss2-card-title">Open to join near you</div>' + joinable.map(s => `
      <div class="ss2-row ss2-show-row">
        <span class="ss2-show-row-main"><b>${_ss2Esc(s.name || 'Show')}</b>
          <span class="ss2-row-meta">${_ss2Esc([s.date, s.location].filter(Boolean).join(' · '))}</span>${_ss2Csf(s)}</span>
        <button type="button" class="btn btn-primary ss2-cta" onclick="joinShowAsSeller('${_ss2Esc(s.id)}', this)">Join</button>
      </div>`).join('') + `<button type="button" class="ss2-row ss2-row-link" onclick="openJoinShow()"><span>See every show open to join</span><span class="ss2-row-meta">Search by name or city</span></button>` : '';
  }
  _ss2RenderPast();
}

function _ss2ShowCardHTML(s) {
  const me = currentSeller;
  const inv = getSellerInventory();
  const avail = inv.filter(c => c.Status !== 'Sold');
  const atShow = avail.filter(c => c._shows instanceof Set && c._shows.has(s.id)).length;
  const table = s.tables && s.tables[me];
  const selfJoined = s.selfJoined instanceof Set && s.selfJoined.has(me);
  const g = {}; if (typeof _gsSteps === 'function') _gsSteps().forEach(x => { g[x.id] = x; });
  const snapKey = `shStart:${me}:${s.id}`;
  let snapLocal = false; try { snapLocal = !!localStorage.getItem(snapKey); } catch (_) {}
  const snapAt = _ss2SnapTimes[s.id];
  const snapDone = snapLocal || !!snapAt;
  const id = _ss2Esc(s.id);
  const tiles = [
    { done: true, title: `You're in${table ? ` · Table ${_ss2Esc(table)}` : ''}`,
      text: table ? 'Your organizer set your table.' : 'No table yet. Your organizer assigns it.',
      actions: selfJoined ? `<button type="button" class="ss2-link" onclick="leaveShowAsSeller('${id}')">Leave show</button>` : '' },
    { done: atShow > 0, title: 'Choose the cards you\'re bringing', text: `<b>${atShow}</b> of ${avail.length} available`,
      actions: `<button type="button" class="btn btn-primary ss2-cta" onclick="ss2ShowAddAll('${id}')"${avail.length ? '' : ' disabled'}>All available</button>
        <a class="btn btn-ghost ss2-cta" href="#/s/inventory?addTo=${encodeURIComponent(s.id)}">Pick from inventory</a>
        ${atShow ? `<button type="button" class="ss2-link" onclick="ss2ShowRemoveAll('${id}')">Take my cards off this show</button>` : ''}` },
    { done: !!(g.qr && g.qr.done), title: 'Table QR code', text: 'Buyers scan it to browse your cards.',
      actions: `<button type="button" class="btn btn-ghost ss2-cta" onclick="ss2ShowQr('${id}')">Open QR code</button>` },
    { done: snapDone, title: 'Starting inventory',
      text: snapAt ? `Taken ${new Date(snapAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : snapLocal ? 'Taken'
        : 'Taken when you open Show Mode or make your first sale', actions: '' },
  ];
  if (g.profile && !g.profile.done) tiles.push({ done: false, title: 'Add how buyers reach you', text: 'Your name plus WhatsApp or Instagram.',
    actions: '<button type="button" class="btn btn-ghost ss2-cta" onclick="openProfile()">Open profile</button>' });
  const done = tiles.filter(t => t.done).length;
  const r = _ss2ShowRange(s);
  const d = r ? new Date(r.start + 'T12:00:00') : null;
  const smOk = typeof smIsEnabled === 'function' && smIsEnabled() && typeof openShowMode === 'function';
  return `
    <div class="ss2-showcard-top">
      ${d ? `<div class="ss2-next-date" aria-hidden="true"><span>${d.toLocaleDateString(undefined, { month: 'short' })}</span><b>${d.getDate()}</b></div>` : ''}
      <div class="ss2-next-main">
        <span class="ss2-next-when">${_ss2Esc(_ss2ShowWhen(s))}${s.date && s.date !== _ss2ShowWhen(s) ? ' · ' + _ss2Esc(s.date) : ''}</span>
        <b class="ss2-next-name">${_ss2Esc(s.name || 'Show')}</b>
        ${_ss2ShowWhere(s) ? `<span class="ss2-next-where">${_ss2Esc(_ss2ShowWhere(s))}</span>` : ''}
        ${_ss2Csf(s)}
        ${s.feedRemovedAt ? '<span class="ss2-warn">No longer listed: it may be cancelled</span>' : ''}
      </div>
      <div class="ss2-showcard-actions">
        <button type="button" class="btn btn-ghost ss2-cta" onclick="ss2ShareShow('${id}')">Share show page</button>
        ${smOk ? `<button type="button" class="btn btn-primary ss2-cta" onclick="openShowMode('${id}')">Open Show Mode</button>` : ''}
      </div>
    </div>
    <div class="ss2-ready-head"><b>Get ready</b><span class="ss2-row-meta">${done} of ${tiles.length} done</span></div>
    <span class="ss2-bar" aria-hidden="true"><span style="width:${Math.round(done / tiles.length * 100)}%"></span></span>
    <ol class="ss2-tiles">${tiles.map(t => `
      <li class="ss2-tile${t.done ? ' done' : ''}">
        <span class="ss2-flow-check" aria-hidden="true">${t.done ? '✓' : ''}</span>
        <span class="ss2-tile-text"><b>${t.title}${t.done ? '<span class="sr-only"> (done)</span>' : ''}</b><small>${t.text}</small></span>
        ${t.actions ? `<span class="ss2-tile-actions">${t.actions}</span>` : ''}
      </li>`).join('')}</ol>`;
}

// Starting snapshot time, once per show per sign-in (owner-only table).
async function _ss2LoadSnapTime(showId) {
  if (_ss2SnapTimes[showId] !== undefined || typeof db === 'undefined') return;
  _ss2SnapTimes[showId] = '';
  try {
    const res = await db.from('inventory_snapshots').select('taken_at').eq('kind', 'show_start').eq('show_id', showId).limit(1);
    const at = !res.error && res.data && res.data[0] && res.data[0].taken_at;
    if (at) { _ss2SnapTimes[showId] = at; if (_ss2On) ss2RenderShows(); }
  } catch (_) {}
}

function ss2ShowAddAll(showId) {
  ss2InvClearSelection();                    // no ticked rows → sellerPublishToShow takes every unsold card
  sellerPublishToShow(showId);
  ss2RenderShows();
}
function ss2ShowRemoveAll(showId) {
  const s = shows[showId];
  if (!s || !confirm(`Take all your cards off ${s.name || 'this show'}? You stay in the show.`)) return;
  sellerRemoveFromShow(showId);
  ss2RenderShows();
}
function ss2ShowQr(showId) {
  // The table QR points at the active show, like ⚡ Add My Cards sets it.
  if (activeShowId !== showId && shows[showId]) {
    activeShowId = showId;
    if (typeof _persistActiveShowId === 'function') _persistActiveShowId(currentSeller, showId);
    if (typeof buildSellerQrPanel === 'function') buildSellerQrPanel();
  }
  openSellerQRModal();
  setTimeout(() => { if (_ss2On) ss2RenderShows(); }, 50);
}
function ss2ShareShow(showId) {
  const url = typeof buildShowPageUrl === 'function' ? buildShowPageUrl(showId) : null;
  if (!url) { showToast('Could not build the show link', 'var(--danger)'); return; }
  showUrlPrompt(url);
}

// "Log a show outside CardShow" = Show Home's "+ Add a show you did outside CardShow".
function ss2LogOutsideShow() {
  ss2Go('sales/shows');
  let tries = 0;
  const t = setInterval(() => {
    const box = document.getElementById('shAddShow');
    if (box || ++tries > 30) {
      clearInterval(t);
      if (box) { box.open = true; box.scrollIntoView({ behavior: 'smooth', block: 'center' }); document.getElementById('shNewName')?.focus(); }
    }
  }, 100);
}

// Past shows: dealer_show_list() rows that are over (and every show logged outside CardShow).
async function _ss2LoadPast() {
  if (typeof db === 'undefined' || Date.now() - _ss2PastAt < 60000) return _ss2RenderPast();
  _ss2PastAt = Date.now();
  try {
    const res = await db.rpc('dealer_show_list');
    _ss2PastList = res.error ? (_ss2PastList || []) : (res.data || []);
    if (res.error) console.warn('[seller-shell] dealer_show_list', res.error.message);
  } catch (e) { _ss2PastList = _ss2PastList || []; }
  if (_ss2On) _ss2RenderPast();
}
function _ss2RenderPast() {
  const el = document.getElementById('ss2PastShows');
  if (!el) return;
  if (!_ss2PastList) { el.innerHTML = '<div class="ss2-card-title">Past shows</div><div class="ss2-row-meta ss2-pad">Loading…</div>'; return; }
  const today = _ss2Today();
  const past = _ss2PastList.filter(x => {
    if (x.kind === 'private') return true;
    const live = x.show_id && shows[x.show_id];
    const end = x.end_date || x.start_date || (live && _ss2ShowRange(live) && _ss2ShowRange(live).end);
    return end ? end < today : false;
  }).sort((a, b) => String(b.start_date || '').localeCompare(String(a.start_date || '')));
  const total = past.reduce((n, x) => n + (Number(x.net_pl) || 0), 0);
  const cards = past.reduce((n, x) => n + (Number(x.cards_out) || 0), 0);
  const money = v => (typeof shSigned === 'function' ? shSigned(v) : (v >= 0 ? '+' : '−') + '$' + Math.abs(Math.round(v)).toLocaleString());
  const cls = v => v > 0 ? 'ss2-pos' : v < 0 ? 'ss2-neg' : '';
  el.innerHTML = `<div class="ss2-card-title ss2-past-head"><span>Past shows</span>
      ${past.length ? `<span class="ss2-past-total">All shows <b class="${cls(total)}">${money(total)}</b> · ${cards} card${cards === 1 ? '' : 's'} out</span>` : ''}</div>`
    + (past.length ? past.map(x => {
      const key = x.kind === 'private' ? 'd-' + x.dealer_show_id : x.show_id;
      const when = x.start_date ? new Date(x.start_date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : (x.date_text || '');
      const pl = Number(x.net_pl) || 0;
      return `<a class="ss2-row ss2-past-row" href="#/s/sales/show/${encodeURIComponent(key)}">
        <span class="ss2-show-row-main"><b>${_ss2Esc(x.name || 'Show')}${x.kind === 'private' ? ' <span class="ss2-chip">Outside CardShow</span>' : ''}</b>
          <span class="ss2-row-meta">${_ss2Esc(when)} · ${Number(x.cards_out) || 0} card${Number(x.cards_out) === 1 ? '' : 's'} out</span></span>
        <span class="ss2-past-pl ${cls(pl)}">${Number(x.cards_out) ? money(pl) : '—'}</span></a>`;
    }).join('') : '<div class="ss2-row-meta ss2-pad">No past shows yet. Your results show here after each show.</div>');
}

// Inventory "Pick from inventory": Available view, select mode on, the Add button aimed at one show.
function ss2InvStartPick(showId) {
  _ss2AddTo = showId;
  _ss2Inv.view = 'available'; _ss2Inv.custom = null; _ss2Inv.reason = '';
  _ss2Sel.clear();
  document.body.classList.add('ss2-selecting');
  const b = document.getElementById('ss2SelectBtn');
  if (b) { b.textContent = 'Done'; b.setAttribute('aria-pressed', 'true'); }
  if (typeof applyInventoryFilters === 'function') applyInventoryFilters();
  ss2InvRefreshChrome();
}
function ss2InvEndPick(back) {
  _ss2AddTo = null;
  document.body.classList.remove('ss2-selecting');
  const b = document.getElementById('ss2SelectBtn');
  if (b) { b.textContent = 'Select'; b.setAttribute('aria-pressed', 'false'); }
  ss2InvClearSelection();
  if (back) ss2Go('shows');
}

// ══════ Phase 5: Marketplace page (switch-gated) ══════
// "Decide what to list" uses the same grouping as the Marketplace panel (#mkOverlay, publish_listings() order).
// "Buyers waiting on you" shows the existing Orders / Offers / Holds panels in place (their overlays are moved
// into the page and restyled), so every button calls the same functions, RPCs and emails as before.
const SS2_MK_TABS = [
  { id: 'all', label: 'All' }, { id: 'orders', label: 'Orders' }, { id: 'offers', label: 'Offers' }, { id: 'holds', label: 'Holds' },
];
const SS2_MK_EMBEDS = [
  { id: 'ordOverlay', label: 'ordTitle', slot: 'ss2MkSlotOrders', render: () => typeof _ordRenderPanel === 'function' && _ordRenderPanel(), load: () => typeof ordLoad === 'function' && ordLoad({ quiet: true }) },
  { id: 'moOverlay', label: 'moTitle', slot: 'ss2MkSlotOffers', render: () => typeof _moRenderPanel === 'function' && _moRenderPanel(), load: () => typeof moLoad === 'function' && moLoad({ quiet: true }) },
  { id: 'mhOverlay', label: 'mhTitle', slot: 'ss2MkSlotHolds', render: () => typeof _mhRenderPanel === 'function' && _mhRenderPanel(), load: () => typeof mhLoad === 'function' && mhLoad({ quiet: true }) },
];
let _ss2MkTab = 'all';

// Opens the Marketplace page on the buyers part, at one tab (Home rows, nav sub-items, old panel callers).
function ss2MkOpen(tab) {
  _ss2MkTab = SS2_MK_TABS.some(t => t.id === tab) ? tab : 'all';
  if (_ss2Route === 'market' && _ss2Sub === 'buyers') { ss2RenderMarket(); ss2Route(); } else ss2Go('market/buyers');
}
function ss2MkSetTab(tab) { _ss2MkTab = tab; ss2RenderMarket(); }

function _ss2MkEmbed() {
  if (!_ss2Mk()) return;
  let loaded = false;
  SS2_MK_EMBEDS.forEach(e => {
    const slot = document.getElementById(e.slot);
    if (!slot) return;
    let ov = document.getElementById(e.id);
    if (!ov) {
      ov = document.createElement('div');
      ov.id = e.id;
      ov.className = 'modal-overlay';
      document.body.appendChild(ov);
    }
    if (!slot.contains(ov)) {
      slot.appendChild(ov);
      ov.classList.add('ss2-embed', 'open');
      ov.setAttribute('role', 'region');
      ov.removeAttribute('aria-modal');
      ov.setAttribute('aria-labelledby', e.label);
      e.render();
      e.load();
      loaded = true;
    } else {
      ov.classList.add('open');
    }
  });
  return loaded;
}
function _ss2MkUnembed() {
  SS2_MK_EMBEDS.forEach(e => {
    const ov = document.getElementById(e.id);
    if (!ov || !ov.classList.contains('ss2-embed')) return;
    ov.classList.remove('ss2-embed', 'open');
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    document.body.appendChild(ov);
  });
}

function _ss2MkGroups() {
  const all = getSellerInventory();
  const unsold = all.filter(c => c.Status !== 'Sold' && mkListing(c) !== 'sold');
  const listed = unsold.filter(c => mkListing(c) === 'active' || mkListing(c) === 'reserved');
  const ready = unsold.filter(c => mkListing(c) !== 'active' && mkListing(c) !== 'reserved' && !mkCantList(c));
  const blocked = {};
  unsold.forEach(c => {
    if (mkListing(c) === 'active' || mkListing(c) === 'reserved') return;
    const why = mkCantList(c);
    if (why && why !== 'sold' && why !== 'reserved') (blocked[why] = blocked[why] || []).push(c);
  });
  const ordered = listed.filter(c => typeof ordForCard === 'function' && ordForCard(c));
  const onHold = listed.filter(c => mkListing(c) === 'reserved' && !ordered.includes(c));
  return { ready, blocked, listed, ordered, onHold };
}

function ss2RenderMarket(counts) {
  const box = document.getElementById('ss2MkDecide');
  if (!box || !_ss2Mk() || typeof mkCantList !== 'function') return;
  const c = counts || ss2MarketCounts();
  const igBox = document.getElementById('ss2MkIg');   // "From Instagram" (js/ig-review.js)
  if (igBox) { const h = typeof igReviewMarketHTML === 'function' ? igReviewMarketHTML() : ''; igBox.innerHTML = h; igBox.style.display = h ? '' : 'none'; }
  const g = _ss2MkGroups();
  const money = cards => _ss2Money(cards.reduce((n, x) => n + (Number(x.Price) || 0), 0));
  const blockedRows = Object.entries(g.blocked).sort((a, b) => b[1].length - a[1].length);
  const nBlocked = blockedRows.reduce((n, [, v]) => n + v.length, 0);
  box.innerHTML = `
    <div class="ss2-card ss2-mk-box">
      <div class="ss2-mk-box-head"><b>Ready to list</b><span class="ss2-mk-n">${g.ready.length}</span></div>
      <p class="ss2-row-meta ss2-mk-p">${g.ready.length ? `${money(g.ready)} asking. Each has a price and a photo.` : 'No cards are ready. Give a card a price and a photo to list it.'}</p>
      <div class="ss2-mk-acts">
        <button type="button" class="btn btn-primary ss2-cta" onclick="openMarketplacePanel()"${g.ready.length ? '' : ' disabled'}>Review &amp; list</button>
        <button type="button" class="btn btn-ghost ss2-cta" onclick="ss2MkPickCards()">Pick cards</button>
      </div>
    </div>
    <div class="ss2-card ss2-mk-box">
      <div class="ss2-mk-box-head"><b>Can't list yet</b><span class="ss2-mk-n">${nBlocked}</span></div>
      ${blockedRows.length ? `<div class="ss2-rows ss2-mk-reasons">${blockedRows.map(([why, cards]) => `
        <button type="button" class="ss2-row" onclick="ss2InvOpen('available', '', '${_ss2Esc(why)}')">
          <span>${_ss2Esc((typeof MK_REASONS === 'object' && MK_REASONS[why]) || why)}</span><span class="ss2-row-meta">${cards.length} ›</span></button>`).join('')}</div>`
        : '<p class="ss2-row-meta ss2-mk-p">Nothing is held back.</p>'}
    </div>
    <div class="ss2-card ss2-mk-box">
      <div class="ss2-mk-box-head"><b>Listed now</b><span class="ss2-mk-n">${g.listed.length}</span></div>
      <p class="ss2-row-meta ss2-mk-p">${money(g.listed)} asking · ${g.onHold.length} on hold · ${g.ordered.length} ordered</p>
      <div class="ss2-mk-acts"><button type="button" class="btn btn-ghost ss2-cta" onclick="ss2InvOpen('listed')">See listed cards</button></div>
    </div>`;
  ss2RenderMkComps(g);
  ss2RenderStorefront();

  const tabs = document.getElementById('ss2MkTabs');
  const n = { all: c.total, orders: c.toConfirm + c.toShip, offers: c.offers, holds: c.holds };
  if (tabs) tabs.innerHTML = SS2_MK_TABS.map(t => `<button type="button" role="tab" class="ss2-view${_ss2MkTab === t.id ? ' active' : ''}"
    aria-selected="${_ss2MkTab === t.id}" data-mktab="${t.id}" onclick="ss2MkSetTab('${t.id}')">${t.label}${n[t.id] ? ` <span class="ss2-view-n">${n[t.id]}</span>` : ''}</button>`).join('');
  document.querySelectorAll('#ss2MkBuyers .ss2-mk-slot').forEach(s => { s.style.display = _ss2MkTab === 'all' || s.dataset.tab === _ss2MkTab ? '' : 'none'; });
  const segN = document.getElementById('ss2MkSegN');
  if (segN) segN.textContent = c.total ? '\u00a0· ' + c.total : '';
  if (_ss2Route === 'market') _ss2MkEmbed();
}

// "Your storefront" card (js/storefront.js): the seller's /d/<handle> link, Copy / Share / Open / QR.
function ss2RenderStorefront() {
  const box = document.getElementById('ss2MkStore');
  if (!box) return;
  const h = _ss2Mk() && typeof sfStorefrontCardHTML === 'function' ? sfStorefrontCardHTML() : '';
  box.innerHTML = h; box.style.display = h ? '' : 'none';
}

// ── Price vs market (comps on the Marketplace page) ──
// Reads the comp already stored on each card (Card Hedge, filled in by the pricing job for listed cards);
// no comp lookups from here. Same visibility rule as Edit Card and the buyer site (mkCompInfo).
const SS2_MK_DEAL_PCT = 90;            // buyers see a "Deal" badge at 90% of market or less (deal_max_pct)
const SS2_MK_OVER_PCT = 110;
let _ss2MkCompsAll = false;
let _ss2MkCompUndo = new Map();        // card _dbId → previous price, for the row's Undo

function ss2RenderMkComps(g) {
  const box = document.getElementById('ss2MkComps');
  if (!box || typeof mkCompInfo !== 'function') return;
  g = g || _ss2MkGroups();
  const rows = g.listed.concat(g.ready).map(c => ({ c, info: mkCompInfo(c) }));
  const listedRows = rows.filter(r => g.listed.includes(r.c));
  const ok = rows.filter(r => r.info.state === 'ok' && r.info.pct != null);
  const checking = listedRows.filter(r => r.info.state === 'checking').length;
  const none = listedRows.filter(r => r.info.state === 'none').length;
  const deal = ok.filter(r => r.info.pct <= SS2_MK_DEAL_PCT).length;
  const over = ok.filter(r => r.info.pct >= SS2_MK_OVER_PCT).length;
  const near = ok.length - deal - over;
  const head = `<div class="ss2-mk-box-head"><b>Price vs market</b><span class="ss2-mk-n">${ok.length}</span></div>`;
  if (!g.listed.length && !ok.length) {
    box.innerHTML = head + '<p class="ss2-row-meta ss2-mk-p">Once you list cards, CardShow looks up each one\'s online market value (Card Hedge) and shows here how your prices compare.</p>';
    return;
  }
  const extra = [checking ? `${checking} being checked by CardShow` : '', none ? `${none} with no comp yet` : ''].filter(Boolean).join(' · ');
  const sorted = ok.slice().sort((a, b) => Math.abs(b.info.pct - 100) - Math.abs(a.info.pct - 100) || (b.info.comp - a.info.comp));
  const shown = _ss2MkCompsAll ? sorted : sorted.slice(0, 8);
  box.innerHTML = head + `
    <p class="ss2-row-meta ss2-mk-p">${ok.length ? `${ok.length} card${ok.length === 1 ? '' : 's'} with a market comp` : 'No market comps yet'}${extra ? ' · ' + extra : ''}.${none ? ' Comps fill in a few hours after a card is listed.' : ''}</p>
    ${ok.length ? `<div class="ss2-mk-compbar">
      <span class="ss2-mk-cb ss2-mk-deal"><b>${deal}</b> deal${deal === 1 ? '' : 's'} <small>(${100 - SS2_MK_DEAL_PCT}%+ under market)</small></span>
      <span class="ss2-mk-cb"><b>${near}</b> near market</span>
      <span class="ss2-mk-cb ss2-mk-over"><b>${over}</b> over market <small>(${SS2_MK_OVER_PCT - 100}%+)</small></span>
    </div>
    <div class="ss2-mk-complist" role="list">${shown.map(r => _ss2MkCompRow(r.c, r.info)).join('')}</div>
    ${sorted.length > 8 ? `<div class="ss2-mk-acts"><button type="button" class="btn btn-ghost ss2-cta" onclick="ss2MkCompsToggle()">${_ss2MkCompsAll ? 'Show fewer' : `Show all ${sorted.length}`}</button></div>` : ''}` : ''}`;
}
function _ss2MkCompRow(c, info) {
  const idx = inventory.indexOf(c);
  const held = mkListing(c) === 'reserved';
  const listed = held || mkListing(c) === 'active';
  const diff = info.pct - 100;
  const rel = diff === 0 ? 'matches market' : diff < 0 ? `${-diff}% under` : `${diff}% over`;
  const cls = info.pct <= SS2_MK_DEAL_PCT ? ' ss2-mk-deal' : info.pct >= SS2_MK_OVER_PCT ? ' ss2-mk-over' : '';
  let act = '';
  if (c._dbId && _ss2MkCompUndo.has(c._dbId)) act = `<span class="ss2-row-meta">Price set</span><button type="button" class="ss2-mk-use" onclick="ss2MkCompUndo(${idx})">Undo</button>`;
  else if (held) act = '<span class="ss2-row-meta">On hold</span>';
  else if (Math.abs(info.price - info.comp) >= 100) act = `<button type="button" class="ss2-mk-use" onclick="ss2MkUseComp(${idx})" aria-label="Set the asking price to ${_mkMoney(info.comp)}">Use ${_mkMoney(info.comp)}</button>`;
  return `<div class="ss2-mk-comprow" role="listitem">
    <button type="button" class="ss2-mk-compcard" onclick="openCEM(${idx})">
      <span class="ss2-mk-comptitle">${_ss2Esc(c['Card Title'] || c.Player || 'Card')}${listed ? '' : ' <small class="ss2-row-meta">· not listed</small>'}</span>
      <span class="ss2-row-meta">Asking ${_mkMoney(info.price)} · market ${_mkMoney(info.comp)} · <span class="ss2-mk-rel${cls}">${rel}</span>${c.CompRefreshedAt ? ' · ' + mkCompAge(c.CompRefreshedAt) : ''}</span>
    </button>
    <span class="ss2-mk-compact">${act}</span>
  </div>`;
}
function ss2MkCompsToggle() { _ss2MkCompsAll = !_ss2MkCompsAll; ss2RenderMkComps(); }
function _ss2MkSetPrice(c, dollars) {
  c.Price = dollars;
  updateCardInDB(c);
  if (typeof syncBuyerView === 'function') syncBuyerView();
  updateStats();
}
function ss2MkUseComp(idx) {
  const c = inventory[idx];
  if (!c || !c._dbId || mkListing(c) === 'reserved') return;
  const info = mkCompInfo(c);
  if (info.state !== 'ok') return;
  _ss2MkCompUndo.set(c._dbId, Number(c.Price) || 0);
  _ss2MkSetPrice(c, info.comp / 100);
  showToast(`Asking price set to ${_mkMoney(info.comp)}`);
  ss2RenderMkComps();
}
function ss2MkCompUndo(idx) {
  const c = inventory[idx];
  if (!c || !c._dbId || !_ss2MkCompUndo.has(c._dbId)) return;
  const was = _ss2MkCompUndo.get(c._dbId);
  _ss2MkCompUndo.delete(c._dbId);
  _ss2MkSetPrice(c, was);
  showToast(`Asking price back to $${was.toLocaleString()}`);
  ss2RenderMkComps();
}

// "Pick cards": Inventory on Available with checkboxes on; the bulk bar's "List online" lists the ticked cards.
function ss2MkPickCards() {
  ss2InvOpen('available');
  document.body.classList.add('ss2-selecting');
  const b = document.getElementById('ss2SelectBtn');
  if (b) { b.textContent = 'Done'; b.setAttribute('aria-pressed', 'true'); }
  showToast('Tick the cards to list, then tap List online');
}

// ══════ Phase 6: Sales & reports ══════
// One page: the classic Report (#adminReportPanel, updateReport(), #rptShowFilter, exportReportCSV()) plus
// the P/L from Show Home (dealer_show_list() / dealer_show_report()). No new SQL: a period the old
// functions can't scope (This month / This year) is applied client-side to rows already loaded.
let _ss2Period = 'all';               // last | month | year | all
let _ss2PlReports = {};               // show key → dealer_show_report() result
let _ss2PlReportsAt = 0;
let _ss2SalesMoved = [];

function _ss2PeriodRange(p = _ss2Period) {
  const today = _ss2Today();
  if (p === 'month') return { from: today.slice(0, 7) + '-01', to: today };
  if (p === 'year') return { from: today.slice(0, 4) + '-01-01', to: today };
  return null;
}
function _ss2InPeriod(dateStr, p = _ss2Period) {
  const r = _ss2PeriodRange(p);
  if (!r) return true;
  return !!dateStr && dateStr.slice(0, 10) >= r.from && dateStr.slice(0, 10) <= r.to;
}
// Runs fn with getSellerInventory / ssReportRows narrowed to sales inside the period (unsold cards stay,
// so sell-through and ask remaining still describe what's left). Nothing changes for Last show / All time.
function _ss2WithPeriod(fn) {
  if (!_ss2On || !_ss2PeriodRange()) return fn();
  const gi = window.getSellerInventory, sr = window.ssReportRows;
  window.getSellerInventory = function () { return gi.apply(this, arguments).filter(c => c.Status !== 'Sold' || _ss2InPeriod(c.SoldDate)); };
  if (typeof sr === 'function') window.ssReportRows = function () { return sr.apply(this, arguments).filter(r => _ss2InPeriod(r.SoldDate)); };
  try { return fn(); } finally { window.getSellerInventory = gi; if (typeof sr === 'function') window.ssReportRows = sr; }
}

// The most recent joined CardShow show that has started.
function _ss2LastShow() {
  const today = _ss2Today();
  return _ss2MyShows().map(s => ({ s, r: _ss2ShowRange(s) })).filter(x => x.r && x.r.start <= today)
    .sort((a, b) => b.r.start.localeCompare(a.r.start)).map(x => x.s)[0] || null;
}
function ss2SetPeriod(p) {
  _ss2Period = p;
  const sel = document.getElementById('rptShowFilter');
  if (sel) {
    if (p === 'last') { const last = _ss2LastShow(); if (typeof populateReportShowSelector === 'function') populateReportShowSelector(); sel.value = last ? last.id : ''; }
    else if (sel.dataset.ss2Last) sel.value = '';
    sel.dataset.ss2Last = p === 'last' ? '1' : '';
  }
  updateReport();
}

function _ss2SalesMount() {
  const slot = document.getElementById('ss2ShowFilterSlot');
  const sel = document.getElementById('rptShowFilter');
  const panel = document.getElementById('adminReportPanel');
  if (!slot || !sel || !panel || slot.contains(sel)) return;
  const move = (el, target, before) => {
    if (!el || !target) return;
    _ss2SalesMoved.push({ el, parent: el.parentNode, next: el.nextSibling });
    if (before) target.insertBefore(el, before); else target.appendChild(el);
  };
  move(sel, slot);
  sel.setAttribute('aria-label', 'Show');
  if (!sel.dataset.ss2Bound) {
    sel.dataset.ss2Bound = '1';
    sel.addEventListener('change', () => { if (_ss2On && _ss2Period === 'last') { _ss2Period = 'all'; sel.dataset.ss2Last = ''; ss2RenderSales(); } });
  }
  // Transactions first, then a collapsible Highlights (stat cards, top 5, payment mix), then the baseline card.
  let hl = document.getElementById('ss2Highlights');
  if (!hl) {
    hl = document.createElement('details');
    hl.id = 'ss2Highlights';
    hl.className = 'ss2-card ss2-highlights';
    hl.innerHTML = '<summary>Highlights <span class="ss2-row-meta">Best sale, most discounted, top 5 cards, payment methods</span></summary><div class="ss2-hl-body"></div>';
  }
  _ss2SalesMoved.push({ el: hl, parent: null, next: null });
  panel.appendChild(hl);
  const body = hl.querySelector('.ss2-hl-body');
  move(panel.querySelector(':scope > .report-grid-2col'), body);
  move(document.getElementById('rptTopCardsSection'), body);
  const pay = document.getElementById('rptPayBreakdown');
  move(pay && pay.closest('.report-stat-card'), body);
  move(document.getElementById('ss2BaselineCard'), panel);
  const tx = document.getElementById('rptTxTable');
  const txCard = tx && tx.closest('.report-stat-card');
  if (txCard) txCard.classList.add('ss2-tx-card');
}
function _ss2SalesUnmount() {
  for (const m of _ss2SalesMoved.reverse()) {
    if (!m.parent) { m.el.remove(); continue; }
    if (m.next && m.next.parentNode === m.parent) m.parent.insertBefore(m.el, m.next); else m.parent.appendChild(m.el);
  }
  _ss2SalesMoved = [];
  document.querySelector('.ss2-tx-card')?.classList.remove('ss2-tx-card');
}

// Rows the totals use: same scoping as updateReport() (show filter + period).
function _ss2SalesScope() {
  const showId = (document.getElementById('rptShowFilter') || {}).value || '';
  return _ss2WithPeriod(() => {
    const all = getSellerInventory();
    const scoped = showId ? all.filter(r => r._shows instanceof Set && r._shows.has(showId)) : all;
    const sold = scoped.filter(isSoldForCash);
    const snap = typeof ssReportRows === 'function' ? ssReportRows(showId) : [];
    return { showId, sold, snap };
  });
}
// Shows the P/L covers: the picked show, else every show in the period (by its start date).
function _ss2PlScope() {
  const showId = (document.getElementById('rptShowFilter') || {}).value || '';
  const list = _ss2PastList || [];
  if (showId) return list.filter(x => x.show_id === showId);
  const today = _ss2Today();
  return list.filter(x => (x.start_date || '9') <= today && _ss2InPeriod(x.start_date || ''));
}
const _ss2PlKey = x => x.kind === 'private' ? 'd-' + x.dealer_show_id : x.show_id;

let _ss2PlLoading = new Set();
async function _ss2LoadPlReports(rows) {
  if (typeof db === 'undefined') return;
  if (Date.now() - _ss2PlReportsAt > 120000) { _ss2PlReports = {}; _ss2PlReportsAt = Date.now(); }
  // A report that fails to load is remembered as null (until the 2-minute refresh), or every render would ask again.
  const todo = rows.filter(x => !(_ss2PlKey(x) in _ss2PlReports) && !_ss2PlLoading.has(_ss2PlKey(x)));
  if (!todo.length) return;
  todo.forEach(x => _ss2PlLoading.add(_ss2PlKey(x)));
  await Promise.all(todo.map(async x => {
    try {
      const res = await db.rpc('dealer_show_report', { p_show_id: x.kind === 'private' ? null : x.show_id, p_dealer_show_id: x.kind === 'private' ? x.dealer_show_id : null });
      _ss2PlReports[_ss2PlKey(x)] = !res.error && res.data && !res.data.error ? res.data : null;
    } catch (_) { _ss2PlReports[_ss2PlKey(x)] = null; }
    _ss2PlLoading.delete(_ss2PlKey(x));
  }));
  if (_ss2On && _ss2Route === 'sales') ss2RenderSales(true);
}

function ss2RenderSales(fromLoad) {
  const totals = document.getElementById('ss2SalesTotals');
  if (!totals) return;
  if (!_ss2PastList && !fromLoad) { _ss2PastAt = 0; _ss2LoadPast().then(() => { if (_ss2Route === 'sales') ss2RenderSales(true); }); }
  document.querySelectorAll('#ss2Period .ss2-seg-btn').forEach(b => {
    const on = b.dataset.period === _ss2Period;
    b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const lastBtn = document.querySelector('#ss2Period [data-period="last"]');
  if (lastBtn) lastBtn.disabled = !_ss2LastShow();

  const { sold, snap } = _ss2SalesScope();
  const gross = sold.concat(snap).reduce((n, r) => n + (Number(r.SoldPrice) || 0), 0);
  const plRows = _ss2PlScope();
  _ss2LoadPlReports(plRows);
  const reps = plRows.map(x => _ss2PlReports[_ss2PlKey(x)]).filter(Boolean);
  const loaded = reps.length === plRows.length;
  const sum = k => reps.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const net = plRows.reduce((n, x) => n + (Number(x.net_pl) || 0), 0);
  const cost = sum('trade_cost') + sum('cash_cost');
  const missing = sum('cards_missing_cost'), needs = sum('needs_review');
  const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + _ss2Money(Math.abs(v));
  const cls = v => v > 0 ? 'ss2-pos' : v < 0 ? 'ss2-neg' : '';
  const kpi = (label, val, sub, c) => `<div class="ss2-kpi"><span class="ss2-kpi-lbl">${label}</span><span class="ss2-kpi-val ${c || ''}">${val}</span><span class="ss2-kpi-sub">${sub}</span></div>`;
  totals.innerHTML =
    kpi('Gross sales', _ss2Money(gross), `${sold.length + snap.length} sale${sold.length + snap.length === 1 ? '' : 's'}`)
    + kpi('Net profit', plRows.length ? signed(net) : '—', plRows.length ? `${plRows.length} show${plRows.length === 1 ? '' : 's'} · on cards with a cost` : 'No show results in this period', cls(net))
    + kpi('Margin on cost', loaded && cost > 0 ? (Math.round(net / cost * 1000) / 10).toFixed(1) + '%' : '—', loaded ? 'profit ÷ what the cards cost you' : 'loading…', cls(net))
    + kpi('Cards sold', String(sold.length), snap.length ? `+ ${snap.length} Snap &amp; Log sale${snap.length === 1 ? '' : 's'}` : 'sold for cash')
    + kpi('Trade value gained', loaded && plRows.length ? signed(sum('trade_value_gained')) : '—', 'traded for, minus what you paid', cls(sum('trade_value_gained')));

  const q = document.getElementById('ss2SalesQuality');
  if (q) {
    const parts = [];
    if (needs) parts.push(`${needs} sale${needs === 1 ? ' needs' : 's need'} details`);
    if (missing) parts.push(`${missing} card${missing === 1 ? '' : 's'} missing cost`);
    q.style.display = parts.length ? '' : 'none';
    const one = plRows.length === 1 ? _ss2PlKey(plRows[0]) : null;
    const fix = needs && !missing ? 'ss2OpenSnapNeeds()' : one ? `ss2Go('sales/show/${_ss2Esc(one)}')` : "ss2Go('sales/shows')";
    q.innerHTML = parts.length ? `<span>${parts.join(' · ')}: profit is understated.</span> <button type="button" class="ss2-link" onclick="${fix}">Fix now</button>` : '';
  }

  const pbs = document.getElementById('ss2ProfitByShow');
  if (pbs) {
    const rows = plRows.slice().sort((a, b) => String(b.start_date || '').localeCompare(String(a.start_date || '')));
    const max = Math.max(1, ...rows.map(x => Math.abs(Number(x.net_pl) || 0)));
    pbs.innerHTML = '<div class="ss2-card-title">Profit by show</div>' + (rows.length ? rows.map(x => {
      const v = Number(x.net_pl) || 0;
      const when = x.start_date ? new Date(x.start_date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
      return `<a class="ss2-pbs-row" href="#/s/sales/show/${encodeURIComponent(_ss2PlKey(x))}">
        <span class="ss2-pbs-name"><b>${_ss2Esc(x.name || 'Show')}</b><small>${_ss2Esc(when)} · ${Number(x.cards_out) || 0} out</small></span>
        <span class="ss2-pbs-bar" aria-hidden="true"><span class="${v < 0 ? 'neg' : ''}" style="width:${Math.max(2, Math.round(Math.abs(v) / max * 100))}%"></span></span>
        <span class="ss2-pbs-val ${cls(v)}">${Number(x.cards_out) ? signed(v) : '—'}</span></a>`;
    }).join('') : `<p class="ss2-row-meta ss2-pad">${_ss2PastList ? 'No show results in this period.' : 'Loading…'}</p>`);
  }

  // Where sales came from: only what the app can tell apart today (Phase 0): cash sales of cards in a show,
  // other cash sales, and Snap & Log sales. Marketplace and manual off-show sales count as "Not at a show".
  const ch = document.getElementById('ss2Channels');
  if (ch) {
    const at = sold.filter(r => r._shows instanceof Set && r._shows.size).reduce((n, r) => n + (Number(r.SoldPrice) || 0), 0);
    const off = sold.reduce((n, r) => n + (Number(r.SoldPrice) || 0), 0) - at;
    const sn = snap.reduce((n, r) => n + (Number(r.SoldPrice) || 0), 0);
    const parts = [['At a show', at, 'var(--accent)'], ['Snap & Log', sn, 'var(--success, #22c55e)'], ['Not at a show', off, 'var(--muted-text)']].filter(x => x[1] > 0);
    const tot = parts.reduce((n, x) => n + x[1], 0);
    ch.innerHTML = '<div class="ss2-card-title">Where sales came from</div>' + (tot ? `
      <div class="ss2-stack" role="img" aria-label="${_ss2Esc(parts.map(x => `${x[0]} ${Math.round(x[1] / tot * 100)}%`).join(', '))}">
        ${parts.map(x => `<span style="width:${x[1] / tot * 100}%;background:${x[2]}"></span>`).join('')}</div>
      <ul class="ss2-legend">${parts.map(x => `<li><i style="background:${x[2]}"></i><span>${_ss2Esc(x[0])}</span><b>${_ss2Money(x[1])}</b><small>${Math.round(x[1] / tot * 100)}%</small></li>`).join('')}</ul>`
      : '<p class="ss2-row-meta ss2-pad">No sales in this period.</p>');
  }
}

// ══════ Phase 8: help, tour and tips ══════
// The Feature guide's "Show me", the onboarding tour and three tips point at the v2 layout while it's on.
// Everything is swapped in place on ss2Init() and put back on ss2Teardown(), so the flag-off UI is untouched.
let _ss2HelpBulkId = null;   // bulk-bar button to outline once the seller ticks a card

function _ss2Pulse(el) {
  if (!el || !el.offsetParent) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('help-pulse');
  setTimeout(() => el.classList.remove('help-pulse'), 2500);
}
// Inventory with checkboxes on; the bulk-bar button is outlined once a card is ticked.
function _ss2HelpBulk(btnId, msg) {
  ss2Go('inventory');
  document.body.classList.add('ss2-selecting');
  const b = document.getElementById('ss2SelectBtn');
  if (b) { b.textContent = 'Done'; b.setAttribute('aria-pressed', 'true'); }
  const btn = document.getElementById(btnId);
  if (btn && btn.offsetParent) _ss2Pulse(btn); else _ss2HelpBulkId = btnId;
  showToast(msg);
}
const SS2_HELP_POINT = {
  compCheckBtn: () => _ss2HelpBulk('ss2BulkComps', 'Tick the cards you want, then tap Check comps'),
  sportValidateBtn: () => _ss2HelpBulk('ss2BulkMore', 'Tick the cards, then tap More ▾ → Validate sport'),
  assignCodesBtn: () => _ss2HelpBulk('ss2BulkMore', 'Tick the cards, then tap More ▾ → Assign stock codes'),
  exportInventoryBtn: () => { ss2Go('inventory'); setTimeout(() => _ss2Pulse(document.getElementById('ss2IoBtn')), 50); },
};
function _ss2HelpWrap() {
  const orig = window._helpPoint;
  if (typeof orig !== 'function') return;
  window._helpPoint = function (elId) {
    if (!_ss2On) return orig.apply(this, arguments);
    if (SS2_HELP_POINT[elId]) return SS2_HELP_POINT[elId]();
    ss2Go('inventory');
    return orig.apply(this, arguments);
  };
}

function _ss2HelpShowsChoose() {
  ss2Go('shows');
  setTimeout(() => _ss2Pulse(document.querySelector('#ss2ShowCard .ss2-tile:nth-child(2)') || document.getElementById('ss2ShowCard')), 80);
}
// Feature guide entries by name: v2 text and/or "Show me".
const SS2_GUIDE = {
  'Upload a spreadsheet': { desc: 'CSV or Excel. Columns are matched automatically, including Shopify, Ludex and Flipwise exports. Inventory → Import / Export.' },
  'Join a show': { desc: "Add yourself to a show you're vending at. It then appears on the Shows page, and you can open Show Mode for it." },
  'Go live at a show': { desc: "On the Shows page, under Choose the cards you're bringing, tap All available or Pick from inventory. Your cards go live for buyers at that show.", action: _ss2HelpShowsChoose },
  'Sell a card from your inventory': { desc: "Find the card and enter the price and how they paid. On a phone: tap + → Sell a card. You can also tap a card's Available status." },
  'Show results': { desc: 'Profit on every card that left a show, sales and trades, plus what came in and your inventory at the start and end. Sales & reports → Show results.', action: () => ss2Go('sales/shows') },
  'Import a show log': { action: () => ss2Go('sales/shows') },
  'Share a sale': { desc: 'Turn any sale into an image and caption for Instagram or X. Use the 📤 button next to it in Sales & reports.', action: () => ss2Go('sales') },
  'Check comps': { desc: 'Select cards in Inventory, then tap Check comps to look up recent market prices and update your prices.' },
  'Validate sport': { desc: 'Fills in the sport for cards that show no sport badge. Select cards in Inventory, then More ▾ → Validate sport.' },
  'Stock codes': { desc: 'Short codes like S-12 (slabs), R-40 (raw), B-3 (sealed), L-1 (lots). New cards get one automatically; select cards, then More ▾ → Assign stock codes to number the rest. Search "slab 12" to find a card fast.' },
  'Export inventory': { desc: 'Download your unsold cards as CSV or Excel to list them on other platforms. Inventory → Import / Export.' },
  'Marketplace listings': { action: () => ss2Go('market') },
  'Report': { name: 'Sales & reports', desc: 'Sales, profit and every transaction, for one show, this month, this year or all time. Export it as CSV.', action: () => ss2Go('sales') },
};
const SS2_TIPS = {
  report: { title: 'Sales & reports', body: 'Pick a period or a show at the top. Use + Log a manual sale for a sale you made outside CardShow. Tap 📤 on a sale to make a picture to share.' },
  firstSale: { body: 'The card is marked Sold and your totals are updated. Every sale is listed in Sales & reports.' },
  live: { body: 'Buyers at the show can now see your cards. Set out your table QR code (on the Shows page) so they can scan it and browse.' },
};
const SS2_TOUR = [
  ['#obStep3 .ob-steps', `
        <li><strong>Join the show.</strong> On the <em>Shows</em> page, tap <em>+ Join a show</em> and pick the show you're vending at. If the organizer already added you, it's there already.</li>
        <li><strong>Choose the cards you're bringing.</strong> On that show, tap <em>All available</em> or <em>Pick from inventory</em>. Your cards go live for buyers there, and your sales count toward the show.</li>
        <li><strong>Put your QR code on your table.</strong> Tap <em>Table QR code</em> on the show, then download or print it. Buyers scan it to see your cards.</li>`],
  ['#obStep3 .ob-hint-mobile', 'On a phone, <strong>Shows</strong> is in the tab bar at the bottom of the screen.'],
  ['#obStep5 .ob-subtitle', 'On a phone, tap <strong>+</strong> at the bottom of the screen and choose <strong>Sell a card</strong>. Every sale lands in <strong>Sales &amp; reports</strong>.'],
  ['#obStep5 .ob-tip:nth-child(3) span', 'Forgot to record one? Add it later from Sales &amp; reports, with the date it happened.'],
];
let _ss2CopySaved = null;
function _ss2Copy(on) {
  if (on) {
    if (_ss2CopySaved) return;
    const saved = _ss2CopySaved = { tour: [], guide: [], tips: [] };
    SS2_TOUR.forEach(([sel, html]) => {
      const el = document.querySelector(sel);
      if (el) { saved.tour.push([el, el.innerHTML]); el.innerHTML = html; }
    });
    if (typeof FEATURE_GUIDE !== 'undefined') FEATURE_GUIDE.forEach(g => g.items.forEach(it => {
      const v2 = SS2_GUIDE[it.name];
      if (!v2) return;
      saved.guide.push([it, { name: it.name, desc: it.desc, action: it.action }]);
      Object.assign(it, v2);
    }));
    if (typeof TIPS !== 'undefined') Object.entries(SS2_TIPS).forEach(([k, v2]) => {
      if (!TIPS[k]) return;
      saved.tips.push([TIPS[k], { title: TIPS[k].title, body: TIPS[k].body }]);
      Object.assign(TIPS[k], v2);
    });
  } else {
    if (!_ss2CopySaved) return;
    _ss2CopySaved.tour.forEach(([el, html]) => { el.innerHTML = html; });
    _ss2CopySaved.guide.forEach(([it, orig]) => Object.assign(it, orig));
    _ss2CopySaved.tips.forEach(([t, orig]) => Object.assign(t, orig));
    _ss2CopySaved = null;
  }
}
