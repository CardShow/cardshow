// X stack sales, Phase 1 (spec v1, 2026-12-10; Phase 0 report docs/x-stacks-phase0.md).
// Profile → "X stack sales": connect the seller's X account (Sign in with X, netlify/functions/x-connect.js and
// x-callback.js) and set their Stack sale rules (set_house_rules). The rules show as a "House rules" card on the
// storefront (buyer site); payment handles never do. Imports from X are Phase 3+. Loaded after js/storefront.js.

// On for every seller since 2026-12-18. One browser can be switched: ?x_listings=1 shows it, ?x_listings=0 hides it,
// ?x_listings=default follows the constant again (localStorage xListingsTest).
const X_LISTINGS_UI_LAUNCHED = true;

function xsEnabled() {
  try {
    const t = localStorage.getItem('xListingsTest');
    if (t === '1') return true;
    if (t === '0') return false;
  } catch (_) {}
  return X_LISTINGS_UI_LAUNCHED;
}
(function xsReadTestSwitch() {
  try {
    const v = new URLSearchParams(location.search).get('x_listings');
    if (v === '1' || v === '0') localStorage.setItem('xListingsTest', v);
    if (v === 'default') localStorage.removeItem('xListingsTest');
  } catch (_) {}
})();

let _xsAccount = undefined;   // undefined = not loaded, null = none, {username, ...}
let _xsUnavailable = false;
let _xsRules = undefined;     // saved rules (null = none yet)
let _xsKinds = [];            // payment kinds the seller set up (never handles)
let _xsBusy = false;

const XS_PAY_LABELS = { venmo: 'Venmo', paypal: 'PayPal', cashapp: 'Cash App', zelle: 'Zelle', link: 'a payment link', other: 'other ways' };
const XS_LINK_RESULTS = {
  ok: ['X account connected', null],
  cancelled: ['X sign-in was cancelled. Nothing changed.', null],
  expired: ['That X sign-in took too long. Try Connect X again.', '#f87171'],
  taken: ['That X account is already connected to another CardShow seller. Contact support if it\'s yours.', '#f87171'],
  username_taken: ['That X username is connected to another CardShow seller. Contact support.', '#f87171'],
  not_enabled: ['Connecting X isn\'t available yet.', '#f87171'],
  failed: ['Couldn\'t connect your X account. Try again.', '#f87171'],
};
const XS_DEFAULT_RULES = { claim_word: 'take', accepts_offers: true, takes_beat_offers: true, gs_fee_pct: 0, shipping_rules: [],
  free_over_cents: null, max_cards_per_stack: null, ships_with: 'USPS', holder_not_included: false, pay_within_hours: null };

function _xsEsc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function _xsMoney(cents) {
  const n = Number(cents) / 100;
  return '$' + (Number.isInteger(n) ? n.toString() : n.toFixed(2));
}
function _xsList(words) {
  if (words.length <= 1) return words.join('');
  return words.slice(0, -1).join(', ') + ' or ' + words[words.length - 1];
}

// The same lines the buyer site shows (buyer/src/lib/houseRules.js). Keep the two in step.
function xsRulesLines(r, kinds) {
  if (!r) return [];
  const out = [];
  const claim = r.claim_word || 'take';
  out.push(`Claim a card with "${claim}".` + (r.takes_beat_offers && r.accepts_offers ? ' A take beats any offer.' : ''));
  out.push(r.accepts_offers ? 'Offers welcome.' : 'No offers. Prices are firm.');
  const tiers = Array.isArray(r.shipping_rules) ? r.shipping_rules : [];
  if (tiers.length) {
    out.push('Shipping: ' + tiers.map(t => `${t.name} ${t.cents ? _xsMoney(t.cents) : 'free'}`
      + (t.max_cards ? ` (up to ${t.max_cards} card${t.max_cards === 1 ? '' : 's'})` : '')).join(' · ') + '.');
  }
  if (r.free_over_cents) out.push(`Free shipping over ${_xsMoney(r.free_over_cents)}.`);
  if (r.ships_with) out.push(`Ships with ${r.ships_with}.`);
  if (r.holder_not_included) out.push('Holders shown in the photos don\'t ship.');
  const k = (kinds || []).map(x => XS_PAY_LABELS[x] || x);
  if (k.length) out.push(`Pay with ${_xsList(k)}.` + (Number(r.gs_fee_pct) > 0 ? ` PayPal Goods & Services adds ${Number(r.gs_fee_pct)}%.` : ''));
  else if (Number(r.gs_fee_pct) > 0) out.push(`PayPal Goods & Services adds ${Number(r.gs_fee_pct)}%.`);
  if (r.pay_within_hours) out.push(`Pay within ${r.pay_within_hours} hours of your invoice.`);
  if (r.max_cards_per_stack) out.push(`Up to ${r.max_cards_per_stack} cards per stack.`);
  return out;
}

// ── Profile section ───────────────────────────────────────────────────────────
function _xsSection() {
  let sec = document.getElementById('xsProfileSection');
  if (sec) return sec;
  const anchor = document.getElementById('igListingsSection') || document.getElementById('sfProfileSection');
  if (!anchor) return null;
  sec = document.createElement('div');
  sec.id = 'xsProfileSection';
  sec.innerHTML = '<div class="profile-field-label">X stack sales</div><div id="xsProfileBody" class="ig-body" aria-live="polite"></div>';
  anchor.insertAdjacentElement('afterend', sec);
  return sec;
}

async function xsOpenInProfile() {
  const on = xsEnabled() && typeof currentRole !== 'undefined' && currentRole === 'seller';
  const sec = on ? _xsSection() : document.getElementById('xsProfileSection');
  if (!sec) return;
  sec.style.display = on ? '' : 'none';
  if (!on) return;
  if (_xsAccount === undefined) document.getElementById('xsProfileBody').innerHTML = '<div class="ig-muted">Loading…</div>';
  await xsLoad();
}

// Phase 6: what happens to cards nobody took when a sale ends ('keep' or 'take_down'). Not part of the public rules.
let _xsAfterSale = 'keep';

async function xsLoad() {
  try {
    const [acc, rules] = await Promise.all([db.rpc('x_my_account'), db.rpc('my_house_rules')]);
    if (acc.error || rules.error) throw acc.error || rules.error;
    _xsUnavailable = false;
    _xsAccount = acc.data?.account || null;
    _xsRules = rules.data?.rules || null;
    _xsKinds = rules.data?.payment_kinds || [];
    _xsAfterSale = rules.data?.after_sale || 'keep';
  } catch (e) {
    _xsUnavailable = true;
  }
  xsRenderProfile();
}

function xsRenderProfile(msg) {
  const box = document.getElementById('xsProfileBody');
  if (!box) return;
  if (_xsUnavailable) { box.innerHTML = '<div class="ig-muted">X stack sales are still being set up.</div>'; return; }
  const parts = [];
  if (_xsAccount) {
    parts.push(`<div class="ig-status ig-ok">Connected · @${_xsEsc(_xsAccount.username)}</div>`,
      '<div class="ig-muted">Your own posts in stack sales you join (and in B/S/T threads, if you turn that on below) come in for you to review. CardShow never posts to X.</div>',
      '<div class="ig-links"><button type="button" class="ig-link ig-danger" onclick="xsDisconnect()">Disconnect X</button></div>');
  } else {
    parts.push('<div class="ig-status">X not connected</div>',
      '<div class="ig-muted">Connect the X account you post stack sales from. You sign in on X; CardShow only reads your username.</div>',
      `<button type="button" class="btn btn-ghost ig-btn" id="xsConnectBtn" onclick="xsConnect()">Connect X</button>`);
  }
  const lines = xsRulesLines(_xsRules, _xsKinds);
  parts.push(`<div class="xs-rules-sum">${_xsRules
      ? `<b>Stack sale rules</b><span class="ig-muted"> · ${_xsEsc(lines.slice(0, 2).join(' '))}</span>`
      : '<b>Stack sale rules</b><span class="ig-muted"> · Not set yet. Buyers see these on your storefront.</span>'}</div>
    <button type="button" class="btn btn-ghost ig-btn" onclick="xsOpenRules()">${_xsRules ? 'Edit stack sale rules' : 'Set stack sale rules'}</button>`);
  if (msg) parts.push(`<div class="ig-err" role="alert">${_xsEsc(msg)}</div>`);
  box.innerHTML = parts.join('');
}

async function xsConnect() {
  if (_xsBusy) return;
  _xsBusy = true;
  const btn = document.getElementById('xsConnectBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Opening X…'; }
  try {
    const { data: s } = await db.auth.getSession();
    const token = s?.session?.access_token;
    if (!token) { xsRenderProfile('Sign in again, then connect X.'); return; }
    const res = await fetch('/.netlify/functions/x-connect', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: '{}' });
    const j = await res.json().catch(() => ({}));
    if (j.ok && j.url) { location.assign(j.url); return; }
    xsRenderProfile(j.reason === 'not_enabled' || res.status === 503 ? 'Connecting X isn\'t available yet.'
      : res.status === 429 ? 'Too many tries. Wait a bit and try again.' : 'Couldn\'t start connecting X. Try again.');
  } catch (e) {
    xsRenderProfile('Couldn\'t start connecting X. Check your connection and try again.');
  } finally { _xsBusy = false; }
}

async function xsDisconnect() {
  const u = _xsAccount?.username;
  if (!u || !confirm(`Disconnect @${u}? CardShow stops adding cards from your X posts. Cards already listed stay listed.`)) return;
  try {
    const { data, error } = await db.rpc('x_disconnect');
    if (error || !data?.ok) throw error || new Error('disconnect');
    showToast(`@${u} disconnected`);
    await xsLoad();
  } catch (e) {
    xsRenderProfile('Couldn\'t do that. Check your connection and try again.');
  }
}

// Back from X (x-callback.js sends the seller to /app.html?x_link=<result>).
(function xsHandleReturn() {
  let result = null;
  try { result = new URLSearchParams(location.search).get('x_link'); } catch (_) {}
  if (!result) return;
  try {
    const u = new URL(location.href); u.searchParams.delete('x_link');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  } catch (_) {}
  const msg = XS_LINK_RESULTS[result] || XS_LINK_RESULTS.failed;
  let tries = 0;
  const wait = setInterval(() => {
    tries++;
    const ready = typeof currentRole !== 'undefined' && currentRole === 'seller' && typeof openProfile === 'function';
    if (!ready && tries < 60) return;
    clearInterval(wait);
    if (!ready || !xsEnabled()) return;
    setTimeout(() => { openProfile(); showToast(msg[0], msg[1] || undefined); }, 600);
  }, 500);
})();

// ── Stack sale rules dialog ───────────────────────────────────────────────────
function _xsOverlay() {
  let ov = document.getElementById('xsRulesOverlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'xsRulesOverlay';
    ov.className = 'modal-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'xsRulesTitle');
    ov.addEventListener('click', e => { if (e.target === ov) xsCloseRules(); });
    document.body.appendChild(ov);
  }
  return ov;
}

function _xsTierRow(t, i) {
  return `<div class="xs-tier" data-tier="${i}">
    <input type="text" class="show-input xs-tier-name" maxlength="30" placeholder="e.g. PWE" aria-label="Shipping name" value="${_xsEsc(t.name || '')}">
    <input type="number" class="show-input xs-tier-max" min="1" max="500" step="1" inputmode="numeric" placeholder="Any number" aria-label="Up to how many cards" value="${t.max_cards ?? ''}">
    <input type="number" class="show-input xs-tier-price" min="0" max="1000" step="0.01" inputmode="decimal" placeholder="$" aria-label="Price in dollars" value="${t.cents != null ? (t.cents / 100) : ''}">
    <button type="button" class="xs-tier-del" onclick="xsRemoveTier(${i})" aria-label="Remove this shipping option">✕</button>
  </div>`;
}

let _xsDraftTiers = [];
async function xsOpenRules() {
  if (typeof closeProfile === 'function') closeProfile();
  if (_xsRules === undefined) await xsLoad();
  const r = { ...XS_DEFAULT_RULES, ...(_xsRules || {}) };
  _xsDraftTiers = (r.shipping_rules || []).map(t => ({ ...t }));
  if (!_xsDraftTiers.length) _xsDraftTiers = [{ name: 'PWE', max_cards: 3, cents: null }, { name: 'BMWT', max_cards: null, cents: null }];
  const ov = _xsOverlay();
  const kinds = _xsKinds.map(k => XS_PAY_LABELS[k] || k);
  ov.innerHTML = `
    <div class="modal xs-modal" style="max-width:520px;text-align:left">
      <div class="modal-header">
        <div><div class="modal-player" id="xsRulesTitle">Stack sale rules</div>
        <div class="mh-sub">Buyers see these as "House rules" on your storefront. They replace the rules image you post on X.</div></div>
        <button class="modal-close" type="button" onclick="xsCloseRules()" aria-label="Close">✕</button>
      </div>
      <form class="modal-body" id="xsRulesForm" onsubmit="xsSaveRules(event)" oninput="xsPreview()" onchange="xsPreview()">
        <label class="or-row"><span class="or-label">Claim word</span>
          <input type="text" class="show-input" name="claim_word" maxlength="12" autocomplete="off" value="${_xsEsc(r.claim_word)}"></label>
        <label class="drop-pref-opt"><input type="checkbox" name="accepts_offers" ${r.accepts_offers ? 'checked' : ''}><span>Take offers</span></label>
        <label class="drop-pref-opt"><input type="checkbox" name="takes_beat_offers" ${r.takes_beat_offers ? 'checked' : ''}><span>A take at full price beats any offer</span></label>

        <div class="xs-h">Payment</div>
        <div class="ig-muted">${kinds.length ? `You take ${_xsEsc(_xsList(kinds))}.` : 'You haven\'t added how buyers pay you yet.'}
          Your handles only show on a buyer's invoice, never on public pages.</div>
        <button type="button" class="ig-link" onclick="xsEditPayments()">Edit payment methods</button>
        <label class="or-row"><span class="or-label">PayPal Goods &amp; Services fee (%)</span>
          <input type="number" class="show-input" name="gs_fee_pct" min="0" max="10" step="0.5" inputmode="decimal" value="${Number(r.gs_fee_pct) || ''}" placeholder="0"></label>
        <label class="or-row"><span class="or-label">Pay within (hours of the invoice)</span>
          <input type="number" class="show-input" name="pay_within_hours" min="1" max="336" step="1" inputmode="numeric" value="${r.pay_within_hours ?? ''}" placeholder="No deadline"></label>

        <div class="xs-h">Shipping</div>
        <div class="xs-tier xs-tier-head" aria-hidden="true"><span>Name</span><span>Up to cards</span><span>Price</span><span></span></div>
        <div id="xsTiers">${_xsDraftTiers.map(_xsTierRow).join('')}</div>
        <button type="button" class="ig-link" id="xsAddTierBtn" onclick="xsAddTier()">+ Add a shipping option</button>
        <label class="or-row"><span class="or-label">Free shipping over ($)</span>
          <input type="number" class="show-input" name="free_over" min="1" step="1" inputmode="decimal" value="${r.free_over_cents ? r.free_over_cents / 100 : ''}" placeholder="Never free"></label>
        <label class="or-row"><span class="or-label">Ships with</span>
          <input type="text" class="show-input" name="ships_with" maxlength="30" value="${_xsEsc(r.ships_with || 'USPS')}"></label>
        <label class="drop-pref-opt"><input type="checkbox" name="holder_not_included" ${r.holder_not_included ? 'checked' : ''}><span>Holders shown in my photos don't ship</span></label>
        <label class="or-row"><span class="or-label">Most cards in one stack</span>
          <input type="number" class="show-input" name="max_cards" min="1" max="500" step="1" inputmode="numeric" value="${r.max_cards_per_stack ?? ''}" placeholder="No limit"></label>

        <div class="xs-h">When a sale ends</div>
        <label class="or-row"><span class="or-label">Cards nobody took</span>
          <select class="show-input" name="after_sale" id="xsAfterSale">
            <option value="keep" ${_xsAfterSale !== 'take_down' ? 'selected' : ''}>Stay for sale on my storefront</option>
            <option value="take_down" ${_xsAfterSale === 'take_down' ? 'selected' : ''}>Come off sale</option>
          </select></label>
        <div class="ig-muted">Only you see this. Cards buyers took stay held for them either way.</div>

        <div class="xs-h">What buyers see</div>
        <ul class="xs-preview" id="xsPreviewList"></ul>
        <div class="mo-err" id="xsRulesErr" role="alert"></div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" onclick="xsCloseRules()">Cancel</button>
          <button type="submit" class="btn btn-primary" id="xsRulesSave">Save rules</button>
        </div>
      </form>
    </div>`;
  ov.classList.add('open');
  xsPreview();
}

function xsCloseRules() { document.getElementById('xsRulesOverlay')?.classList.remove('open'); }

function _xsReadTiers() {
  return [...document.querySelectorAll('#xsTiers .xs-tier')].map(row => ({
    name: row.querySelector('.xs-tier-name').value.trim(),
    max: row.querySelector('.xs-tier-max').value.trim(),
    price: row.querySelector('.xs-tier-price').value.trim(),
  }));
}
function xsAddTier() {
  _xsDraftTiers = _xsReadTiers().map(t => ({ name: t.name, max_cards: t.max || null, cents: t.price === '' ? null : Math.round(Number(t.price) * 100) }));
  if (_xsDraftTiers.length >= 6) return;
  _xsDraftTiers.push({ name: '', max_cards: null, cents: null });
  document.getElementById('xsTiers').innerHTML = _xsDraftTiers.map(_xsTierRow).join('');
  document.getElementById('xsAddTierBtn').style.display = _xsDraftTiers.length >= 6 ? 'none' : '';
  document.querySelector('#xsTiers .xs-tier:last-child .xs-tier-name')?.focus();
  xsPreview();
}
function xsRemoveTier(i) {
  _xsDraftTiers = _xsReadTiers().map(t => ({ name: t.name, max_cards: t.max || null, cents: t.price === '' ? null : Math.round(Number(t.price) * 100) }));
  _xsDraftTiers.splice(i, 1);
  document.getElementById('xsTiers').innerHTML = _xsDraftTiers.map(_xsTierRow).join('');
  document.getElementById('xsAddTierBtn').style.display = '';
  xsPreview();
}

// Reads the form. Returns { rules } or { error, field }.
function _xsReadForm() {
  const f = document.getElementById('xsRulesForm');
  if (!f) return { error: 'Form missing' };
  const num = (v) => v.trim() === '' ? null : Number(v);
  const claim = f.elements.claim_word.value.trim().toLowerCase();
  if (!/^[a-z]{2,12}$/.test(claim)) return { error: 'The claim word is one word, letters only (like take).', field: 'claim_word' };
  const fee = num(f.elements.gs_fee_pct.value) ?? 0;
  if (!(fee >= 0 && fee <= 10) || Math.round(fee * 100) !== fee * 100) return { error: 'The Goods & Services fee is 0 to 10%.', field: 'gs_fee_pct' };
  const pay = num(f.elements.pay_within_hours.value);
  if (pay != null && !(Number.isInteger(pay) && pay >= 1 && pay <= 336)) return { error: 'Pay within is 1 to 336 hours, or blank.', field: 'pay_within_hours' };
  const freeOver = num(f.elements.free_over.value);
  if (freeOver != null && !(freeOver >= 1 && freeOver <= 100000)) return { error: 'Free shipping over is a dollar amount, or blank.', field: 'free_over' };
  const maxCards = num(f.elements.max_cards.value);
  if (maxCards != null && !(Number.isInteger(maxCards) && maxCards >= 1 && maxCards <= 500)) return { error: 'Most cards in one stack is 1 to 500, or blank.', field: 'max_cards' };
  const ships = f.elements.ships_with.value.trim() || 'USPS';
  const tiers = [];
  for (const t of _xsReadTiers()) {
    if (!t.name && t.price === '' && t.max === '') continue;          // an empty row is ignored
    const price = num(t.price), max = num(t.max);
    if (!t.name) return { error: 'Give each shipping option a name (like PWE or BMWT).', field: 'tiers' };
    if (price == null || !(price >= 0 && price <= 1000)) return { error: `Add a price for ${t.name} ($0 is free).`, field: 'tiers' };
    if (max != null && !(Number.isInteger(max) && max >= 1 && max <= 500)) return { error: `Up to cards for ${t.name} is a whole number, or blank for any number.`, field: 'tiers' };
    tiers.push({ name: t.name, max_cards: max, cents: Math.round(price * 100) });
  }
  return { rules: { claim_word: claim, accepts_offers: f.elements.accepts_offers.checked,
    takes_beat_offers: f.elements.takes_beat_offers.checked, gs_fee_pct: fee, pay_within_hours: pay,
    shipping_rules: tiers, free_over_cents: freeOver == null ? null : Math.round(freeOver * 100),
    ships_with: ships, holder_not_included: f.elements.holder_not_included.checked, max_cards_per_stack: maxCards } };
}

function xsPreview() {
  const box = document.getElementById('xsPreviewList');
  if (!box) return;
  const r = _xsReadForm();
  const err = document.getElementById('xsRulesErr');
  if (r.error) { if (err) err.textContent = ''; box.innerHTML = `<li class="ig-muted">${_xsEsc(r.error)}</li>`; return; }
  const sorted = { ...r.rules, shipping_rules: [...r.rules.shipping_rules].sort((a, b) =>
    (a.max_cards ?? Infinity) - (b.max_cards ?? Infinity) || a.cents - b.cents) };
  box.innerHTML = xsRulesLines(sorted, _xsKinds).map(l => `<li>${_xsEsc(l)}</li>`).join('');
}

async function xsSaveRules(e) {
  e.preventDefault();
  const err = document.getElementById('xsRulesErr');
  const r = _xsReadForm();
  if (r.error) { err.textContent = r.error; return; }
  const btn = document.getElementById('xsRulesSave');
  btn.disabled = true; err.textContent = '';
  try {
    const { data, error } = await db.rpc('set_house_rules', { p_rules: r.rules });
    if (error) throw error;
    if (data?.error) { err.textContent = data.error === 'not_a_seller' ? 'Only seller accounts can do this.' : 'Check the highlighted field and try again.'; return; }
    _xsRules = data.rules;
    const after = document.getElementById('xsAfterSale')?.value || 'keep';
    if (after !== _xsAfterSale) {
      const res = await db.rpc('set_after_sale', { p_value: after });
      if (!res.error && res.data?.ok) _xsAfterSale = after;
      else console.warn('[x-stacks] after-sale setting', res.error || res.data);
    }
    xsCloseRules();
    showToast('Stack sale rules saved');
    xsRenderProfile();
  } catch (ex) {
    console.warn('[x-stacks] save rules', ex);
    err.textContent = /set_house_rules|PGRST202|schema cache/i.test(ex.message || '') ? 'Stack sale rules are still being set up.'
      : 'Couldn\'t save. Check your connection and try again.';
  } finally { btn.disabled = false; }
}

// Payment methods live in the existing "How buyers pay you" (js/marketplace-orders.js), private to invoices.
async function xsEditPayments() {
  if (typeof openPaymentMethods !== 'function') { showToast('Payment methods aren\'t available yet.'); return; }
  try {
    if (typeof _ordPay !== 'undefined' && !_ordPay) {
      const { data, error } = await db.from('dealer_payment_methods').select('methods, note').maybeSingle();
      if (!error) _ordPay = data || { methods: [], note: null };
    }
  } catch (_) {}
  openPaymentMethods();
  const pay = document.getElementById('ordPayOverlay');
  if (pay) document.body.appendChild(pay);   // above this dialog
}
// After "How buyers pay you" closes, show the new payment kinds here.
(function xsWatchPayments() {
  if (typeof closePaymentMethods !== 'function') return;
  const orig = closePaymentMethods;
  closePaymentMethods = function () {
    orig.apply(this, arguments);
    if (document.getElementById('xsRulesOverlay')?.classList.contains('open') && typeof _ordPay !== 'undefined' && _ordPay) {
      _xsKinds = [...new Set((_ordPay.methods || []).map(m => m.kind))];
      const f = document.getElementById('xsRulesForm');
      const line = f && f.querySelector('.ig-muted');
      const kinds = _xsKinds.map(k => XS_PAY_LABELS[k] || k);
      if (line) line.textContent = (kinds.length ? `You take ${_xsList(kinds)}.` : 'You haven\'t added how buyers pay you yet.')
        + ' Your handles only show on a buyer\'s invoice, never on public pages.';
      xsPreview();
    }
  };
})();

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('xsRulesOverlay')?.classList.contains('open')
      && !document.getElementById('ordPayOverlay')?.classList.contains('open')) xsCloseRules();
});

function xsReset() { _xsAccount = undefined; _xsRules = undefined; _xsKinds = []; _xsAfterSale = 'keep'; _xsUnavailable = false; xsCloseRules(); }
