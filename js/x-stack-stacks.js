// X stack sales, step 2: the seller's side of Take and Stacks. Loaded after js/x-stack-events.js; same switch (xsEnabled()).
// A buyer taps Take on a card in a live sale (buyer site); all their takes from this seller in that sale make a Stack.
// Home shows "Stacks" (buyers, cards, who asked for their total); the Stacks dialog lists each buyer with their X handle,
// contact, cards (Let it go per card), the shipping from the seller's house rules (editable) and Send invoice, which turns
// the stack into an order (dealer_stacks / release_stack_item / send_stack_invoice). From there it's an ordinary order:
// mark it paid and shipped in Orders.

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
  if (!open.length) { box.innerHTML = ''; box.style.display = 'none'; return; }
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
    if (!open) {
      const o = s.order || {};
      return `<div class="xe-row xk-stack" data-stack="${_xsEsc(s.id)}">${head}
        <ul class="xk-items">${items}</ul>
        <span>${s.status === 'invoiced' ? `Invoice sent · ${_xkMoney(o.total_cents)} · ${_xsEsc(({ awaiting_payment: 'waiting for payment', paid: 'paid', shipped: 'shipped', completed: 'complete', cancelled: 'cancelled', expired: 'ran out' })[o.status] || o.status || '')}` : 'Closed · nothing left in it'}</span>
        <div class="xe-acts">${s.status === 'invoiced' && typeof openOrdersPanel === 'function' ? '<button type="button" class="btn btn-ghost" onclick="xkClosePanel(); openOrdersPanel()">Open in Orders</button>' : ''}${_xkReply(s)}</div>
      </div>`;
    }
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

async function _xkNotifyOrder(orderId) {
  if (typeof _ordNotify === 'function') { _ordNotify(orderId); return; }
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
