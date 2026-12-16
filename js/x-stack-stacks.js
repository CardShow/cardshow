// X stack sales, step 2: the seller's side of Take and Stacks. Loaded after js/x-stack-events.js; same switch (xsEnabled()).
// A buyer taps Take on a card in a live sale (buyer site); all their takes from this seller in that sale make a Stack.
// Home shows "Stacks" (buyers, cards, who asked for their total); the Stacks dialog lists each buyer with their X handle,
// contact, cards (Let it go per card), the shipping from the seller's house rules (editable) and Send invoice, which turns
// the stack into an order (dealer_stacks / release_stack_item / send_stack_invoice).
// Phase 5: after the invoice the same row walks the stack through paying and shipping: "Bo says they paid $61.80 with
// PayPal (Goods & Services)" (order_buyer_paid), Mark paid (mark_order_paid), Release the cards once it's past the pay-by
// time (dealer_cancel_order 'not_paid'), Mark shipped with a tracking number (required) and an optional package photo
// (card-captures/<seller>/ship/<order>/envelope.jpg, set_order_ship_photo; only that buyer sees it), then Delivered when
// the buyer taps Got it. Home "Needs you" gets rows from xkNeedsRows() (new takes, buyers asking for their total, buyers
// who say they paid, invoices past the pay-by time).

let _xkStacks = undefined;   // dealer_stacks()
let _xkLoading = false, _xkLoadedAt = 0, _xkUnavailable = false;
const XK_REFRESH_MS = 2 * 60 * 1000;
const _xkMoney = c => '$' + (Number(c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });

async function xkLoad() {
  if (!xsEnabled() || _xkLoading) return;
  _xkLoading = true;
  try {
    const { data, error } = await db.rpc('dealer_stacks');
    if (error) { if (/dealer_stacks|PGRST202|does not exist/i.test(error.message || '')) _xkUnavailable = true; throw error; }
    _xkStacks = Array.isArray(data) ? data : [];
    _xkLoadedAt = Date.now();
  } catch (e) { console.warn('[stacks] load', e && e.message); if (_xkStacks === undefined) _xkStacks = []; }
  finally { _xkLoading = false; }
  xkRenderHome();
  if (typeof ss2Refresh === 'function') ss2Refresh();   // Needs you rows (xkNeedsRows)
  if (document.getElementById('xkOverlay')?.classList.contains('open')) xkRenderPanel();
}

function _xkOpen() { return (_xkStacks || []).filter(s => s.status === 'open'); }

// ── Home: one card while any stack is open ─────────────────────────────────────
function _xkHomeBox() {
  let box = document.getElementById('xkHomeStacks');
  const anchor = document.getElementById('xeHomeSale');
  if (!anchor) return null;
  if (!box) {
    box = document.createElement('div');
    box.id = 'xkHomeStacks';
    box.className = 'ss2-card xk-home';
    box.style.display = 'none';
  }
  if (box.previousElementSibling !== anchor) anchor.insertAdjacentElement('afterend', box);
  return box;
}
function xkRenderHome() {
  const box = _xkHomeBox();
  if (!box) return;
  const open = xsEnabled() ? _xkOpen() : [];
  const after = xsEnabled() ? (_xkStacks || []).filter(s => s.stage === 'invoiced' || s.stage === 'paid') : [];
  if (!open.length && !after.length) { box.innerHTML = ''; box.style.display = 'none'; return; }
  if (!open.length) {
    const toPay = after.filter(s => s.stage === 'invoiced').length, toShip = after.filter(s => s.stage === 'paid').length;
    box.style.display = '';
    box.innerHTML = `<div class="xe-home-sale"><div class="xe-home-main"><span class="xe-home-when">Stacks</span>
        <b class="xe-home-name">${toPay ? `${toPay} waiting for payment` : ''}${toPay && toShip ? ' · ' : ''}${toShip ? `${toShip} to ship` : ''}</b>
        <span class="xe-home-sub">Mark stacks paid when the money arrives, then ship them with tracking.</span></div>
      <div class="xe-home-cta"><button type="button" class="btn btn-primary ss2-cta" onclick="xkOpenPanel()">Open stacks</button></div></div>`;
    return;
  }
  const cards = open.reduce((a, s) => a + Number(s.held_count || 0), 0);
  const asked = open.filter(s => s.invoice_requested_at).length;
  const total = open.reduce((a, s) => a + Number(s.subtotal_cents || 0), 0);
  box.style.display = '';
  box.innerHTML = `<div class="xe-home-sale">
      <div class="xe-home-main">
        <span class="xe-home-when">Stacks</span>
        <b class="xe-home-name">${open.length} ${open.length === 1 ? 'buyer' : 'buyers'} · ${cards} ${cards === 1 ? 'card' : 'cards'} taken · ${_xkMoney(total)}</b>
        <span class="xe-home-sub">${asked ? `<b>${asked}</b> asked for their total. Send it so they can pay.` : 'Send each buyer their total when they ask or when the sale ends.'}</span>
      </div>
      <div class="xe-home-cta"><button type="button" class="btn btn-primary ss2-cta" onclick="xkOpenPanel()">Open stacks</button></div>
    </div>`;
}

// ── The Stacks dialog ─────────────────────────────────────────────────────────
function xkClosePanel() { document.getElementById('xkOverlay')?.classList.remove('open'); }
function xkOpenPanel() {
  try { localStorage.setItem(_xkSeenKey(), String(Date.now())); } catch (_) {}
  const ov = _xeOverlay('xkOverlay', 'xkTitle');
  ov.classList.add('open');
  xkRenderPanel();
  xkLoad();
}
function _xkXLink(h) { return h ? `<a class="xe-link" href="https://x.com/${encodeURIComponent(h)}" target="_blank" rel="noopener">@${_xsEsc(h)}</a>` : ''; }
function _xkReply(s) {
  if (!s.buyer_x_handle) return '';
  const n = Number(s.held_count || 0);
  const tag = s.event?.hashtags?.[0] ? ' #' + s.event.hashtags[0] : '';
  const text = s.status === 'invoiced'
    ? `@${s.buyer_x_handle} your total is in your CardShow account (getcardshow.com/account). Thanks!${tag}`
    : `@${s.buyer_x_handle} got it: ${n} ${n === 1 ? 'card' : 'cards'} in your stack.${tag}`;
  return `<a class="btn btn-ghost" href="https://x.com/intent/post?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Reply on X</a>`;
}
function _xkAddr(a) {
  return a ? [a.name, a.line1, a.line2, `${a.city}, ${a.state} ${a.postal}`].filter(Boolean).map(_xsEsc).join(', ') : '';
}
function xkRenderPanel() {
  const ov = document.getElementById('xkOverlay');
  if (!ov) return;
  const list = _xkStacks;
  let body;
  if (_xkUnavailable) body = '<p class="muted">Stacks are being set up.</p>';
  else if (list === undefined) body = '<p class="muted">Loading…</p>';
  else if (!list.length) body = '<p class="muted">No stacks yet. When a buyer taps Take on one of your cards in a live sale, it shows here.</p>';
  else body = list.map(s => {
    const tag = s.event?.hashtags?.[0] ? '#' + s.event.hashtags[0] : (s.event?.name || 'Stack sale');
    const held = (s.items || []).filter(i => i.status === 'held' || i.status === 'invoiced');
    const open = s.status === 'open';
    const items = held.map(i => `<li class="xk-item"><span>${i.card?.stock_code ? `<b>${_xsEsc(i.card.stock_code)}</b> · ` : ''}${_xsEsc(i.card?.title || 'Card')} · ${_xkMoney(i.price_cents)}</span>${
      open ? `<button type="button" class="btn btn-ghost xk-let" onclick="xkRelease('${_xsEsc(i.id)}', this)">Let it go</button>` : ''}</li>`).join('');
    const est = s.shipping_estimate_cents;
    const head = `<div class="xk-head"><b>${_xsEsc(s.buyer_name || 'Buyer')}</b> ${_xkXLink(s.buyer_x_handle)}
        <span class="xe-status chip">${_xsEsc(tag)}</span>${s.invoice_requested_at && open ? ' <span class="xe-status chip xk-asked">Asked for total</span>' : ''}</div>
      <span class="muted small">${_xsEsc(s.buyer_contact || '')}</span>`;
    if (!open) return _xkAfterInvoice(s, head, items);
    return `<div class="xe-row xk-stack" data-stack="${_xsEsc(s.id)}">${head}
      <ul class="xk-items">${items}</ul>
      <span>${held.length} ${held.length === 1 ? 'card' : 'cards'} · <b>${_xkMoney(s.subtotal_cents)}</b></span>
      <span class="muted small">${s.ship_to ? 'Ship to: ' + _xkAddr(s.ship_to) : 'No address yet. The buyer adds it from their CardShow account.'}</span>
      <label class="xk-ship">Shipping $<input class="show-input" type="text" inputmode="decimal" id="xkShip_${_xsEsc(s.id)}"
        value="${est != null ? (est / 100).toFixed(2).replace(/\.00$/, '') : ''}" placeholder="${est != null ? '' : 'Set shipping'}" aria-label="Shipping for ${_xsEsc(s.buyer_name || 'this buyer')}"></label>
      ${s.rules?.gs_fee_pct ? `<span class="muted small">Your ${_xsEsc(s.rules.gs_fee_pct)}% PayPal Goods & Services fee is shown to the buyer if they pay that way.</span>` : ''}
      <p class="xk-err" id="xkErr_${_xsEsc(s.id)}" role="status" hidden></p>
      <div class="xe-acts">
        <button type="button" class="btn btn-primary" onclick="xkSendInvoice('${_xsEsc(s.id)}', this)">Send invoice</button>
        ${_xkReply(s)}
      </div>
    </div>`;
  }).join('');
  ov.innerHTML = `<div class="modal xs-modal xk-modal">
    <div class="modal-header"><div><div class="modal-player" id="xkTitle">Stacks</div>
      <div class="muted small">Cards buyers took in your stack sales. Send each buyer their total; they pay you directly.</div></div>
      <button class="modal-close" type="button" onclick="xkClosePanel()" aria-label="Close">✕</button></div>
    <div class="modal-body xe-events">${body}</div>
  </div>`;
}

const XK_STAGE = { invoiced: 'Invoice sent', paid: 'Paid', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Closed' };
const _xkWhen = iso => iso ? new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const XK_METHODS = ['PayPal', 'Venmo', 'Cash App', 'Zelle', 'Cash', 'Other'];
// The stack's row once the invoice is out: paying, shipping, delivered.
function _xkAfterInvoice(s, head, items) {
  const o = s.order || {};
  const id = _xsEsc(s.id), oid = _xsEsc(s.order_id || '');
  const stage = s.stage || (s.status === 'invoiced' ? 'invoiced' : 'cancelled');
  const chip = `<span class="xe-status chip xk-stage xk-stage-${_xsEsc(stage)}">${_xsEsc(XK_STAGE[stage] || stage)}</span>`;
  let body = '', acts = '';
  if (stage === 'invoiced') {
    const how = o.buyer_paid_how === 'gs' ? 'Goods & Services' : o.buyer_paid_how === 'ff' ? 'Friends & Family' : '';
    body = `<span>${_xkMoney(o.total_cents)}${o.payment_fee_cents ? ` (${_xkMoney(o.total_cents + o.payment_fee_cents)} with Goods & Services)` : ''} · pay by ${_xsEsc(_xkWhen(o.pay_by))}</span>`
      + (o.buyer_paid_at ? `<span class="xk-said">${_xsEsc(s.buyer_name || 'The buyer')} says they paid <b>${_xkMoney(o.buyer_paid_cents)}</b>${o.buyer_paid_method ? ' with ' + _xsEsc(o.buyer_paid_method) : ''}${how ? ' (' + how + ')' : ''}. Check it arrived, then mark it paid.</span>` : '')
      + (o.overdue && !o.buyer_paid_at ? `<span class="xk-overdue">Past the pay-by time. Remind them, or release the cards so they go back on sale.</span>` : '');
    const pre = XK_METHODS.includes(o.buyer_paid_method) ? o.buyer_paid_method : 'PayPal';
    acts = `<label class="xk-ship">Paid with <select class="show-input" id="xkMethod_${id}">${XK_METHODS.map(m => `<option${m === pre ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
      <button type="button" class="btn btn-primary" onclick="xkMarkPaid('${id}','${oid}', this)">Mark paid</button>
      ${o.overdue ? `<button type="button" class="btn btn-ghost" onclick="xkReleaseUnpaid('${id}','${oid}', this)">Release the cards</button>` : ''}`;
  } else if (stage === 'paid') {
    body = `<span>Paid ${_xkMoney(o.total_cents)} · ${s.ship_to ? 'ship to ' + _xkAddr(s.ship_to) : 'no address yet: ask the buyer to add it in their CardShow account'}</span>`;
    acts = `<label class="xk-ship">Carrier <input class="show-input" type="text" id="xkCarrier_${id}" value="USPS" maxlength="30"></label>
      <label class="xk-ship">Tracking number <input class="show-input" type="text" id="xkTrack_${id}" maxlength="60" autocomplete="off" aria-required="true"></label>
      <label class="xk-ship xk-photo">Package photo (optional, only this buyer sees it) <input type="file" accept="image/*" capture="environment" id="xkPhoto_${id}"></label>
      <button type="button" class="btn btn-primary" onclick="xkShip('${id}','${oid}', this)">Mark shipped</button>`;
  } else if (stage === 'shipped') {
    body = `<span>Shipped${o.carrier ? ' with ' + _xsEsc(o.carrier) : ''} · tracking <b>${_xsEsc(o.tracking_number || '')}</b>${o.has_ship_photo ? ' · package photo added' : ''}</span><span class="muted small">Waiting for the buyer to tap Got it.</span>`;
  } else if (stage === 'delivered') {
    body = `<span>Delivered · tracking ${_xsEsc(o.tracking_number || '')}</span>`;
  } else {
    body = `<span>${o.end_reason === 'not_paid' ? 'Released: payment didn\'t arrive. The cards are back on sale.' : 'Closed · nothing left in it'}</span>`;
  }
  return `<div class="xe-row xk-stack" data-stack="${id}" data-stage="${_xsEsc(stage)}">${head.replace('</div>', ' ' + chip + '</div>')}
    <ul class="xk-items">${items}</ul>
    ${body}
    <p class="xk-err" id="xkErr_${id}" role="status" hidden></p>
    <div class="xe-acts">${acts}${_xkReply(s)}</div>
  </div>`;
}
function _xkErr(stackId, text) { const e = document.getElementById('xkErr_' + stackId); if (e) { e.hidden = !text; e.textContent = text || ''; } }

async function xkMarkPaid(stackId, orderId, btn) {
  const method = document.getElementById('xkMethod_' + stackId)?.value || null;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('mark_order_paid', { p_order_id: orderId, p_payment_method: method });
    if (error) throw error;
    if (data && data.error) { _xkErr(stackId, data.error === 'shipping_required' ? 'Set shipping first.' : 'Couldn\'t mark it paid. It may have changed; refresh and try again.'); return; }
    showToast('Marked paid. The cards are sold; ship them with tracking.');
    _xkNotifyOrder(orderId);
    if (typeof fetchSellerInventoryFromDB === 'function' && typeof currentSeller !== 'undefined' && currentSeller) fetchSellerInventoryFromDB(currentSeller).then(() => { if (typeof updateStats === 'function') updateStats(); if (typeof renderSellerTable === 'function') renderSellerTable(); }).catch(() => {});
    await xkLoad();
  } catch (_) { _xkErr(stackId, 'Couldn\'t mark it paid. Check your connection and try again.'); }
  finally { if (btn) btn.disabled = false; }
}

async function xkReleaseUnpaid(stackId, orderId, btn) {
  if (!confirm('Release the cards? The invoice is cancelled, the cards go back on sale and the buyer is told.')) return;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('dealer_cancel_order', { p_order_id: orderId, p_reason: 'not_paid' });
    if (error || (data && data.error)) throw (error || new Error(data.error));
    showToast('Cards released and back on sale.');
    _xkNotifyOrder(orderId);
    await xkLoad();
  } catch (_) { _xkErr(stackId, 'Couldn\'t release the cards. Try again.'); if (btn) btn.disabled = false; }
}

async function xkShip(stackId, orderId, btn) {
  const carrier = (document.getElementById('xkCarrier_' + stackId)?.value || '').trim();
  const tracking = (document.getElementById('xkTrack_' + stackId)?.value || '').trim();
  const file = document.getElementById('xkPhoto_' + stackId)?.files?.[0] || null;
  if (tracking.length < 4) { _xkErr(stackId, 'Add the tracking number. Stack sales always ship with tracking.'); document.getElementById('xkTrack_' + stackId)?.focus(); return; }
  if (btn) btn.disabled = true;
  _xkErr(stackId, '');
  try {
    const { data, error } = await db.rpc('ship_order', { p_order_id: orderId, p_carrier: carrier, p_tracking: tracking });
    if (error) throw error;
    if (data && data.error) { _xkErr(stackId, data.error === 'missing_tracking' ? 'Add the tracking number.' : 'Couldn\'t mark it shipped. Refresh and try again.'); return; }
    let photoNote = '';
    if (file) {
      try {
        const blob = typeof _ssCompress === 'function' ? await _ssCompress(file).catch(() => file) : file;
        const { data: sess } = await db.auth.getSession();
        const uid = sess && sess.session && sess.session.user && sess.session.user.id;
        const path = `${uid}/ship/${orderId}/envelope.jpg`;
        const up = await db.storage.from('card-captures').upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        const r = await db.rpc('set_order_ship_photo', { p_order_id: orderId, p_path: path });
        if (r.error || (r.data && r.data.error)) throw (r.error || new Error(r.data.error));
      } catch (_) { photoNote = ' The photo didn\'t upload; the tracking number was sent.'; }
    }
    showToast('Shipped. The buyer has the tracking number.' + photoNote);
    _xkNotifyOrder(orderId);
    await xkLoad();
  } catch (_) { _xkErr(stackId, 'Couldn\'t mark it shipped. Check your connection and try again.'); }
  finally { if (btn) btn.disabled = false; }
}

// Home "Needs you" rows (js/seller-shell.js). mk = marketplace switch on (its Orders row already counts stacks to ship).
function _xkSeenKey() { return 'xkSeen:' + (typeof currentSeller !== 'undefined' && currentSeller ? currentSeller : ''); }
function xkNeedsRows(mk) {
  if (!xsEnabled() || !Array.isArray(_xkStacks)) return [];
  const out = [];
  const seen = Number(localStorage.getItem(_xkSeenKey()) || 0);
  const fresh = _xkOpen().reduce((a, s) => a + (s.items || []).filter(i => i.status === 'held' && Date.parse(i.taken_at) > seen).length, 0);
  const asked = _xkOpen().filter(s => s.invoice_requested_at).length;
  // Phase 6: the sale ended with cards still in these stacks and nobody asked yet.
  const ended = _xkOpen().filter(s => s.event?.phase === 'ended' && !s.invoice_requested_at).length;
  const said = _xkStacks.filter(s => s.stage === 'invoiced' && s.order?.buyer_paid_at).length;
  const overdue = _xkStacks.filter(s => s.stage === 'invoiced' && s.order?.overdue && !s.order?.buyer_paid_at).length;
  const ship = _xkStacks.filter(s => s.stage === 'paid').length;
  const pl = (n, one, many) => n === 1 ? one : many;
  if (said) out.push({ n: said, title: `${said} ${pl(said, 'buyer says they paid', 'buyers say they paid')}`, meta: 'Check it arrived, then mark it paid', js: 'xkOpenPanel()', urgent: true });
  if (asked) out.push({ n: asked, title: `${asked} ${pl(asked, 'buyer wants their total', 'buyers want their total')}`, meta: 'Send the invoice', js: 'xkOpenPanel()' });
  if (ended) out.push({ n: ended, title: `The sale ended: ${ended} ${pl(ended, 'stack needs', 'stacks need')} an invoice`, meta: 'Send invoices so buyers can pay', js: 'xkOpenPanel()', urgent: true });
  if (fresh) out.push({ n: fresh, title: `${fresh} new ${pl(fresh, 'take', 'takes')} in your stack sales`, meta: 'See who took what', js: 'xkOpenPanel()' });
  if (overdue) out.push({ n: overdue, title: `${overdue} stack ${pl(overdue, 'invoice is', 'invoices are')} past the pay-by time`, meta: 'Remind them or release the cards', js: 'xkOpenPanel()' });
  if (ship && !mk) out.push({ n: ship, title: `${ship} ${pl(ship, 'stack', 'stacks')} to ship`, meta: 'Add tracking', js: 'xkOpenPanel()' });
  return out;
}

async function _xkNotifyOrder(orderId) {
  if (typeof _ordNotify === 'function') { _ordNotify(orderId); return; }
  try {
    const { data } = await db.auth.getSession();
    const t = data && data.session && data.session.access_token;
    if (!t || !orderId) return;
    fetch('/.netlify/functions/order-notify-now', { method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ order_id: orderId }) }).catch(() => {});
  } catch (_) {}
}
async function _xkNotifyStack(stackId) {
  try {
    const { data } = await db.auth.getSession();
    const t = data && data.session && data.session.access_token;
    if (!t || !stackId) return;
    fetch('/.netlify/functions/stack-notify-now', { method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ stack_id: stackId }) }).catch(() => {});
  } catch (_) {}
}

const XK_ERRORS = {
  shipping_required: 'Enter the shipping you\'ll charge (0 for free).', bad_shipping: 'Shipping must be $0 to $1,000.',
  empty: 'Nothing is left in this stack.', not_open: 'This stack was already invoiced.', not_found: 'That stack is gone.',
};
async function xkSendInvoice(stackId, btn) {
  const inp = document.getElementById('xkShip_' + stackId);
  const err = document.getElementById('xkErr_' + stackId);
  const raw = String(inp && inp.value || '').replace(/[$,\s]/g, '');
  let cents = null;
  if (raw !== '') {
    const n = parseFloat(raw);
    if (!Number.isFinite(n) || n < 0) { if (err) { err.hidden = false; err.textContent = XK_ERRORS.bad_shipping; } return; }
    cents = Math.round(n * 100);
  }
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('send_stack_invoice', { p_stack_id: stackId, p_shipping_cents: cents });
    if (error) throw error;
    if (data && data.error) { if (err) { err.hidden = false; err.textContent = XK_ERRORS[data.error] || 'Couldn\'t send the invoice. Try again.'; } return; }
    showToast(`Invoice sent · ${_xkMoney(data.total_cents)}. The buyer has your payment links.`);
    _xkNotifyOrder(data.order_id);
    if (typeof ordLoad === 'function') ordLoad();
    await xkLoad();
  } catch (e) {
    if (err) { err.hidden = false; err.textContent = 'Couldn\'t send the invoice. Check your connection and try again.'; }
  } finally { if (btn) btn.disabled = false; }
}

async function xkRelease(itemId, btn) {
  if (!confirm('Let this card go? It goes back on sale and the buyer is told.')) return;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('release_stack_item', { p_item_id: itemId });
    if (error || (data && data.error)) throw (error || new Error(data.error));
    showToast('Card back on sale.');
    _xkNotifyStack(data && data.stack && data.stack.id);
    await xkLoad();
  } catch (_) { showToast('Couldn\'t let it go. Try again.'); if (btn) btn.disabled = false; }
}

// Load with the Home refresh (js/seller-shell.js calls xeDashRefresh after every Home render).
(function xkHook() {
  if (typeof xeDashRefresh !== 'function') return;
  const orig = xeDashRefresh;
  xeDashRefresh = function () {
    orig.apply(this, arguments);
    if (!xsEnabled() || _xkUnavailable) { const b = document.getElementById('xkHomeStacks'); if (b) b.style.display = 'none'; return; }
    const stale = !_xkLoadedAt || Date.now() - _xkLoadedAt > XK_REFRESH_MS;
    if (_xkStacks === undefined || (stale && document.visibilityState !== 'hidden')) xkLoad();
    xkRenderHome();
  };
  if (typeof xeReset === 'function') {
    const r = xeReset;
    xeReset = function () {
      r.apply(this, arguments);
      _xkStacks = undefined; _xkLoadedAt = 0; _xkUnavailable = false;
      const b = document.getElementById('xkHomeStacks'); if (b) { b.innerHTML = ''; b.style.display = 'none'; }
      xkClosePanel();
    };
  }
})();
