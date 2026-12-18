// X stack sales, Phase 2: stack sale events (spec v1, 2026-12-10). Loaded after js/x-stacks.js.
// Platform owner: Admin → "🧵 Stack sales" tab: create a sale (name, hashtags, host, times, suggested rules, raffle note),
//   publish it, end it, copy its join link (stack_event_save / list_stack_events).
// Seller: Profile → X stack sales → "Stack sales": Join (needs X connected and house rules: confirm or adopt the sale's
//   suggested ones), Leave, "Add cards" (own listed cards into the sale). A join link app.html?join_event=<slug>
//   opens the join dialog after sign-in, and after connecting X when that was needed.
// Buyers see the sale at getcardshow.com/e/<slug> (buyer site). Same switch as js/x-stacks.js (xsEnabled()).

let _xeEvents = undefined;      // seller: my_stack_events() list
let _xeAdmin = undefined;       // platform owner: list_stack_events() list
let _xeBusy = false;
const XE_PHASE = { upcoming: 'Starts soon', live: 'Live now', ended: 'Ended' };
let _xeAutoAvail = false;      // automatic listing for X posts switched on for the platform (Phase 4)
function _xeIsThread(e) { return e && e.kind === 'bst_thread'; }

function _xeSite() {
  return /^(localhost|127\.)/.test(location.hostname) || /deploy-preview|--card-show/.test(location.hostname)
    ? location.origin : 'https://getcardshow.com';
}
function _xeWhen(e) {
  const f = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `${f(e.starts_at)} to ${f(e.ends_at)}`;
}
function _xeTags(e) { return (e.hashtags || []).map(h => '#' + h).join(' '); }

// ── Join link: app.html?join_event=<slug> ─────────────────────────────────────
(function xeReadJoinLink() {
  try {
    const u = new URL(location.href);
    const slug = (u.searchParams.get('join_event') || '').toLowerCase().replace(/^#+/, '');
    if (slug) {
      if (/^[a-z0-9][a-z0-9-]{2,59}$/.test(slug)) localStorage.setItem('xsJoinPending', slug);
      u.searchParams.delete('join_event');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    }
  } catch (_) {}
  // A join left pending (link, or connecting X from the join dialog) resumes once the seller is signed in.
  try { if (!localStorage.getItem('xsJoinPending')) return; } catch (_) { return; }
  let tries = 0;
  const wait = setInterval(() => {
    tries++;
    const ready = typeof currentRole !== 'undefined' && currentRole === 'seller';
    if (!ready && tries < 240) return;     // up to 2 minutes for the seller to sign in
    clearInterval(wait);
    if (ready && xsEnabled()) setTimeout(xeResumeJoin, 900);
  }, 500);
})();

async function xeResumeJoin() {
  let slug = null;
  try { slug = localStorage.getItem('xsJoinPending'); } catch (_) {}
  if (!slug || !xsEnabled()) return;
  await xeOpenJoin(slug);
}

// ── Seller: list in Profile ───────────────────────────────────────────────────
function _xeBox() {
  const body = document.getElementById('xsProfileBody');
  if (!body) return null;
  let box = document.getElementById('xeProfileEvents');
  if (!box) {
    box = document.createElement('div');
    box.id = 'xeProfileEvents';
    box.className = 'xe-events';
    box.setAttribute('aria-live', 'polite');
  }
  if (box.parentNode !== body) body.appendChild(box);
  return box;
}

async function xeLoadMine() {
  _xeDashLoading = true;
  try {
    const { data, error } = await db.rpc('my_stack_events');
    if (error || data?.error) throw error || new Error(data.error);
    _xeEvents = data.events || [];
    _xeAutoAvail = !!data.auto_list_available;
  } catch (_) { _xeEvents = null; }
  try { await _xeLoadCardTags(); } catch (_) {}
  _xeDashLoading = false; _xeDashLoadedAt = Date.now();
  xeRenderMine();
  _xeAfterDashLoad();
}

function xeRenderMine() {
  const box = _xeBox();
  if (!box) return;
  if (_xeEvents === undefined) { box.innerHTML = '<div class="xe-h">Stack sales</div><div class="ig-muted">Loading…</div>'; return; }
  if (_xeEvents === null) { box.innerHTML = '<div class="xe-h">Stack sales</div><div class="ig-muted">Stack sales are still being set up.</div>'; return; }
  const rows = _xeEvents.map(e => {
    const joined = e.my_status === 'joined';
    const thread = _xeIsThread(e);
    const open = e.phase !== 'ended';
    const acts = [];
    if (joined && e.can_join) acts.push(`<button type="button" class="btn btn-ghost ig-btn" onclick="xeOpenAddCards('${e.slug}')">Add cards</button>`);
    if (joined && (e.can_join || (thread && open))) acts.push(`<button type="button" class="btn btn-ghost ig-btn" onclick="xeAddPost('${e.slug}')">Add a post by hand</button>`);
    if (!joined && e.can_join) acts.push(`<button type="button" class="btn btn-primary ig-btn" onclick="xeOpenJoin('${e.slug}')">Join</button>`);
    acts.push(`<a class="ig-link xe-link" href="${_xeSite()}/e/${e.slug}" target="_blank" rel="noopener">Open the ${thread ? 'thread' : 'sale'} page</a>`);
    if (thread && e.thread_url) acts.push(`<a class="ig-link xe-link" href="${_xsEsc(e.thread_url)}" target="_blank" rel="noopener">View the thread on X</a>`);
    if (!thread && e.host?.handle && typeof currentSeller !== 'undefined' && e.host.handle === currentSeller)
      acts.push(`<button type="button" class="btn btn-ghost ig-btn" onclick="xeHostView('${e.slug}')">Host view</button>`);
    if (joined) acts.push(`<button type="button" class="ig-link ig-danger xe-link" onclick="xeLeave('${e.slug}')">Leave</button>`);
    const auto = joined && open && _xeAutoAvail ? `<label class="xe-auto"><input type="checkbox" ${e.my_auto_list ? 'checked' : ''}
        onchange="xeSetAutoList('${e.slug}', this.checked, this)"> List my cards from ${thread ? 'this thread' : 'this sale'} automatically
        <span class="ig-muted">(clear matches with their own price; the rest wait for you)</span></label>` : '';
    return `<div class="xe-row" data-slug="${_xsEsc(e.slug)}">
      <div>${thread ? '<span class="chip xe-kind">B/S/T thread</span> ' : ''}<b>${_xsEsc(e.name)}</b> <span class="ig-muted">${_xsEsc(_xeTags(e))}</span></div>
      <div class="ig-muted">${_xsEsc(XE_PHASE[e.phase] || e.phase)} · ${_xsEsc(_xeWhen(e))}${e.host?.display_name ? ' · Host ' + _xsEsc(e.host.display_name) : ''}</div>
      ${joined ? `<div class="ig-status ig-ok">You're in · ${e.my_cards} ${e.my_cards === 1 ? 'card' : 'cards'} in the ${thread ? 'thread' : 'sale'}</div>` : ''}
      ${auto}
      <div class="xe-acts">${acts.join('')}</div>
    </div>`;
  });
  const optIn = !!(typeof _xsAccount !== 'undefined' && _xsAccount && _xsAccount.bst_opt_in);
  const connected = !!(typeof _xsAccount !== 'undefined' && _xsAccount);
  const bst = `<div class="xe-h">B/S/T threads</div>
    <div class="ig-muted">Buy / sell / trade threads on X. Quote the thread or reply in it with photos of your cards, and they come in
      for you to review. Cards you offer only for trade are added to your inventory but not listed. Threads are read for up to 7 days.</div>
    ${connected ? `<label class="xe-auto"><input type="checkbox" id="xeBstOptIn" ${optIn ? 'checked' : ''} onchange="xeSetBstOptIn(this.checked, this)">
        Read my posts in the B/S/T threads CardShow follows</label>
      <div class="xe-thread-add"><input class="igi-input" id="xeThreadLink" type="url" inputmode="url" placeholder="Paste a thread link (x.com/…/status/…)"
        aria-label="Thread link"><button type="button" class="btn btn-ghost ig-btn" onclick="xeAddThread()">Add thread</button></div>
      <div class="ig-err" id="xeThreadErr" role="alert"></div>`
      : '<div class="ig-muted">Connect X above to use B/S/T threads.</div>'}`;
  box.innerHTML = `<div class="xe-h">Stack sales</div>${rows.length ? rows.join('') : '<div class="ig-muted">No stack sales open to join right now.</div>'}${bst}`;
}

// ── Seller: automatic listing per sale, thread opt-in, adding a thread by link (Phase 4) ──
async function xeSetAutoList(slug, on, el) {
  try {
    const { data, error } = await db.rpc('stack_event_set_auto_list', { p_slug: slug, p_on: !!on });
    if (error || data?.error) throw new Error(data?.error || error.message);
    const e = (_xeEvents || []).find(x => x.slug === slug); if (e) e.my_auto_list = !!on;
    showToast(on ? 'Clear matches with a price will be listed automatically' : 'Cards from your posts wait for you to review');
  } catch (ex) {
    if (el) el.checked = !on;
    showToast(/not_available/.test(ex.message) ? 'Automatic listing isn\'t available yet.' : 'Couldn\'t change that. Try again.', '#f87171');
  }
}
async function xeSetBstOptIn(on, el) {
  try {
    const { data, error } = await db.rpc('x_set_bst_opt_in', { p_on: !!on });
    if (error || data?.error) throw new Error(data?.error || error.message);
    if (typeof _xsAccount !== 'undefined' && _xsAccount) _xsAccount.bst_opt_in = !!on;
    showToast(on ? 'Your posts in B/S/T threads will come in for review' : 'B/S/T threads off');
  } catch (ex) {
    if (el) el.checked = !on;
    showToast(/x_not_connected/.test(ex.message) ? 'Connect X first.' : 'Couldn\'t change that. Try again.', '#f87171');
  }
}
const XE_THREAD_ERR = { bad_link: 'That isn\'t a link to a post on X. Open the thread\'s first post and copy its link.',
  thread_too_old: 'That thread is more than 7 days old, so it isn\'t read any more.', x_not_connected: 'Connect X first.' };
async function xeAddThread() {
  const input = document.getElementById('xeThreadLink'); const err = document.getElementById('xeThreadErr');
  const link = (input?.value || '').trim();
  if (err) err.textContent = '';
  if (!link) { if (err) err.textContent = 'Paste the link to the thread\'s first post.'; return; }
  try {
    const { data, error } = await db.rpc('x_bst_thread_add', { p_link: link });
    if (error) throw error;
    if (data?.error) { if (err) err.textContent = XE_THREAD_ERR[data.error] || 'Couldn\'t add that thread.'; return; }
    if (input) input.value = '';
    showToast(data.created ? 'Thread added. Your quotes and replies there come in for review.' : 'You\'re in this thread');
    await xeLoadMine();
  } catch (_) { if (err) err.textContent = 'Couldn\'t add that thread. Check your connection and try again.'; }
}

// After the Profile section renders (js/x-stacks.js), add the list.
(function xeHookProfile() {
  if (typeof xsRenderProfile !== 'function') return;
  const orig = xsRenderProfile;
  xsRenderProfile = function () {
    orig.apply(this, arguments);
    if (!xsEnabled() || _xsUnavailable) return;
    xeRenderMine();
    if (_xeEvents === undefined) xeLoadMine();
  };
})();

// ── Seller: join dialog ───────────────────────────────────────────────────────
function _xeOverlay(id, labelId) {
  let ov = document.getElementById(id);
  if (!ov) {
    ov = document.createElement('div');
    ov.id = id;
    ov.className = 'modal-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', labelId);
    ov.addEventListener('click', e => { if (e.target === ov) ov.classList.remove('open'); });
    document.body.appendChild(ov);
  }
  return ov;
}
function xeCloseJoin() { document.getElementById('xeJoinOverlay')?.classList.remove('open'); }

async function xeOpenJoin(slug) {
  if (typeof closeProfile === 'function') closeProfile();
  const ov = _xeOverlay('xeJoinOverlay', 'xeJoinTitle');
  ov.innerHTML = '<div class="modal xs-modal" style="max-width:480px;text-align:left"><div class="modal-body"><div class="ig-muted">Loading…</div></div></div>';
  ov.classList.add('open');
  let ev = null;
  try {
    const [r] = await Promise.all([db.rpc('get_stack_event', { p_key: slug }), _xsAccount === undefined ? xsLoad() : null]);
    if (r.error) throw r.error;
    ev = r.data;
  } catch (_) { ev = { error: 'unavailable' }; }
  if (!ev || ev.error) {
    try { localStorage.removeItem('xsJoinPending'); } catch (_) {}
    ov.innerHTML = `<div class="modal xs-modal" style="max-width:480px;text-align:left">
      <div class="modal-header"><div class="modal-player" id="xeJoinTitle">Join a stack sale</div>
        <button class="modal-close" type="button" onclick="xeCloseJoin()" aria-label="Close">✕</button></div>
      <div class="modal-body"><p>${ev?.error === 'unavailable' ? 'Stack sales are still being set up.' : 'That sale wasn\'t found. Check the link with the host.'}</p>
        <div class="modal-actions"><button type="button" class="btn btn-primary" onclick="xeCloseJoin()">OK</button></div></div></div>`;
    return;
  }
  const ended = ev.phase === 'ended' || ev.status !== 'live';
  const steps = [];
  const xOk = !!_xsAccount;
  steps.push(`<li class="${xOk ? 'xe-done' : ''}"><b>1. Connect X</b><div class="ig-muted">${xOk
    ? `Connected · @${_xsEsc(_xsAccount.username)}. Only your own posts in this sale are added.`
    : 'Connect the X account you post stack sales from. You come back here after.'}</div>
    ${xOk ? '' : `<button type="button" class="btn btn-ghost ig-btn" onclick="xeConnectForJoin('${ev.slug}')">Connect X</button>`}</li>`);
  const mine = _xsRules;
  const suggested = ev.default_rules && Object.keys(ev.default_rules).length ? ev.default_rules : null;
  const rulesLines = mine ? xsRulesLines(mine, _xsKinds) : suggested ? xsRulesLines({ ...XS_DEFAULT_RULES, ...suggested }, _xsKinds) : [];
  steps.push(`<li class="${mine ? 'xe-done' : ''}"><b>2. ${mine ? 'Check your house rules' : 'Set your house rules'}</b>
    <div class="ig-muted">${mine ? 'Buyers see these on the sale page and your storefront.'
      : suggested ? 'You haven\'t set rules yet. You can use the host\'s suggested rules (and edit them later), or set your own.'
      : 'Buyers see these on the sale page. Set them before you join.'}</div>
    ${rulesLines.length ? `<ul class="xs-preview">${rulesLines.map(l => `<li>${_xsEsc(l)}</li>`).join('')}</ul>` : ''}
    <button type="button" class="ig-link" onclick="xeCloseJoin(); xsOpenRules()">${mine ? 'Edit my rules' : 'Set my own rules'}</button></li>`);
  const canJoin = xOk && (mine || suggested) && !ended;
  ov.innerHTML = `<div class="modal xs-modal" style="max-width:520px;text-align:left">
    <div class="modal-header">
      <div><div class="modal-player" id="xeJoinTitle">Join ${_xsEsc(ev.name)}</div>
      <div class="mh-sub">${_xsEsc(_xeTags(ev))} · ${_xsEsc(XE_PHASE[ev.phase] || ev.phase)} · ${_xsEsc(_xeWhen(ev))}${ev.host?.display_name ? ` · Host ${_xsEsc(ev.host.display_name)}` : ''}</div></div>
      <button class="modal-close" type="button" onclick="xeCloseJoin()" aria-label="Close">✕</button>
    </div>
    <div class="modal-body">
      ${ended ? '<p class="mo-err">This sale has ended.</p>' : ''}
      <ol class="xe-steps">${steps.join('')}</ol>
      ${ev.raffle_note ? `<p class="ig-muted"><b>From the host:</b> ${_xsEsc(ev.raffle_note)}</p>` : ''}
      <p class="ig-muted">Joining puts a ${_xsEsc(_xeTags(ev).split(' ')[0])} chip on your storefront. Cards you add show on the sale page.</p>
      <div class="mo-err" id="xeJoinErr" role="alert"></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" onclick="xeCloseJoin()">Not now</button>
        <button type="button" class="btn btn-primary" id="xeJoinBtn" ${canJoin ? '' : 'disabled'}
          onclick="xeJoin('${ev.slug}', ${mine ? 'false' : 'true'})">${mine || !suggested ? 'Join the sale' : 'Use these rules and join'}</button>
      </div>
    </div></div>`;
}

function xeConnectForJoin(slug) {
  try { localStorage.setItem('xsJoinPending', slug); } catch (_) {}
  xeCloseJoin();
  xsConnect();
}

const XE_JOIN_ERRORS = {
  x_not_connected: 'Connect X first.', rules_needed: 'Set your house rules first.', ended: 'This sale has ended.',
  not_found: 'That sale wasn\'t found.', not_a_seller: 'Only seller accounts can join.', bad_event_rules: 'The suggested rules couldn\'t be used. Set your own rules.',
};
async function xeJoin(slug, useEventRules) {
  if (_xeBusy) return;
  _xeBusy = true;
  const btn = document.getElementById('xeJoinBtn'), err = document.getElementById('xeJoinErr');
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('stack_event_join', { p_slug: slug, p_use_event_rules: !!useEventRules });
    if (error) throw error;
    if (data?.error) { if (err) err.textContent = XE_JOIN_ERRORS[data.error] || 'Couldn\'t join. Try again.'; if (btn) btn.disabled = false; return; }
    try { localStorage.removeItem('xsJoinPending'); } catch (_) {}
    xeCloseJoin();
    showToast(`You joined ${data.event?.name || 'the sale'}`);
    _xsRules = undefined;
    await xsLoad();
    await xeLoadMine();
  } catch (e) {
    if (err) err.textContent = 'Couldn\'t join. Check your connection and try again.';
    if (btn) btn.disabled = false;
  } finally { _xeBusy = false; }
}

async function xeLeave(slug) {
  const e = (_xeEvents || []).find(x => x.slug === slug);
  if (!confirm(`Leave ${e ? e.name : 'this sale'}? Your cards come off the sale page. They stay listed on CardShow.`)) return;
  try {
    const { data, error } = await db.rpc('stack_event_leave', { p_slug: slug });
    if (error || data?.error) throw error || new Error(data.error);
    showToast('You left the sale');
    await xeLoadMine();
  } catch (_) { showToast('Couldn\'t do that. Try again.', '#f87171'); }
}

// ── Seller: add cards ─────────────────────────────────────────────────────────
let _xeAddSlug = null, _xeInSale = new Set();
function xeCloseAdd() { document.getElementById('xeAddOverlay')?.classList.remove('open'); }
function _xeListedCards() {
  if (typeof inventory === 'undefined') return [];
  return inventory.filter(c => c._dbId && c.Status !== 'Sold' && (c.ListingStatus === 'active' || c.ListingStatus === 'reserved')
    && (typeof currentSeller === 'undefined' || !c.Seller || c.Seller === currentSeller));
}

async function xeOpenAddCards(slug) {
  if (typeof closeProfile === 'function') closeProfile();
  _xeAddSlug = slug;
  const ev = (_xeEvents || []).find(x => x.slug === slug);
  const ov = _xeOverlay('xeAddOverlay', 'xeAddTitle');
  ov.innerHTML = '<div class="modal xs-modal" style="max-width:520px"><div class="modal-body"><div class="ig-muted">Loading…</div></div></div>';
  ov.classList.add('open');
  _xeInSale = new Set();
  try {
    const { data, error } = await db.from('stack_event_listings').select('inventory_id').eq('event_id', ev?.id);
    if (!error) (data || []).forEach(r => _xeInSale.add(r.inventory_id));
  } catch (_) {}
  const cards = _xeListedCards();
  ov.innerHTML = `<div class="modal xs-modal" style="max-width:560px;text-align:left">
    <div class="modal-header">
      <div><div class="modal-player" id="xeAddTitle">Cards in ${_xsEsc(ev?.name || 'the sale')}</div>
      <div class="mh-sub">Tick the listed cards buyers should find on the sale page. Cards you post on X will be added for you later.</div></div>
      <button class="modal-close" type="button" onclick="xeCloseAdd()" aria-label="Close">✕</button>
    </div>
    <div class="modal-body">
      ${cards.length ? `<input type="search" class="show-input" id="xeAddSearch" placeholder="Search your listed cards" oninput="xeFilterAdd()" autocomplete="off">
      <div class="xe-cards" id="xeAddList">${cards.map(c => `<label class="drop-pref-opt xe-card" data-text="${_xsEsc(((c.StockCode || '') + ' ' + (c['Card Title'] || '')).toLowerCase())}">
        <input type="checkbox" value="${c._dbId}" ${_xeInSale.has(c._dbId) ? 'checked' : ''}>
        <span>${c.StockCode ? `<b>${_xsEsc(c.StockCode)}</b> ` : ''}${_xsEsc(c['Card Title'] || '')} <span class="ig-muted">$${Number(c.Price || 0)}</span></span></label>`).join('')}</div>`
      : '<p class="ig-muted">You have no cards listed on the marketplace yet. List cards first, then add them here.</p>'}
      <div class="mo-err" id="xeAddErr" role="alert"></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" onclick="xeCloseAdd()">Cancel</button>
        ${cards.length ? '<button type="button" class="btn btn-primary" id="xeAddSave" onclick="xeSaveAdd()">Save</button>' : ''}
      </div>
    </div></div>`;
}
function xeFilterAdd() {
  const q = (document.getElementById('xeAddSearch')?.value || '').trim().toLowerCase();
  document.querySelectorAll('#xeAddList .xe-card').forEach(el => { el.style.display = !q || el.dataset.text.includes(q) ? '' : 'none'; });
}
async function xeSaveAdd() {
  const ticked = [...document.querySelectorAll('#xeAddList input:checked')].map(i => i.value);
  const add = ticked.filter(id => !_xeInSale.has(id));
  const remove = [..._xeInSale].filter(id => !ticked.includes(id) && _xeListedCards().some(c => c._dbId === id));
  const btn = document.getElementById('xeAddSave'), err = document.getElementById('xeAddErr');
  btn.disabled = true;
  try {
    let added = 0, skipped = 0;
    if (add.length) {
      const { data, error } = await db.rpc('stack_event_add_listings', { p_slug: _xeAddSlug, p_ids: add });
      if (error) throw error;
      if (data?.error) { err.textContent = XE_JOIN_ERRORS[data.error] || (data.error === 'not_joined' ? 'Join the sale first.' : 'Couldn\'t add the cards.'); btn.disabled = false; return; }
      added = data.added; skipped = (data.skipped || []).length;
    }
    if (remove.length) {
      const { error } = await db.rpc('stack_event_remove_listings', { p_slug: _xeAddSlug, p_ids: remove });
      if (error) throw error;
    }
    xeCloseAdd();
    showToast([added ? `${added} added` : '', remove.length ? `${remove.length} taken off` : '', skipped ? `${skipped} couldn't be added` : '']
      .filter(Boolean).join(' · ') || 'No changes');
    await xeLoadMine();
  } catch (_) {
    err.textContent = 'Couldn\'t save. Check your connection and try again.';
    btn.disabled = false;
  }
}

// ── Platform owner: admin tab ─────────────────────────────────────────────────
async function xeAdminLoad() {
  const list = document.getElementById('xeAdminList');
  if (!list) return;
  list.innerHTML = '<div class="ig-muted">Loading…</div>';
  try {
    const { data, error } = await db.rpc('list_stack_events');
    if (error || data?.error) throw error || new Error(data.error);
    _xeAdmin = data.events || [];
  } catch (e) {
    _xeAdmin = null;
    list.innerHTML = `<div class="ig-muted">${/list_stack_events|PGRST202|schema cache/i.test(e?.message || '') ? 'Stack sales are still being set up.' : 'Couldn\'t load stack sales. Try again.'}</div>`;
    return;
  }
  xeAdminRender();
  xcAdminLoad();
}

// ── Platform owner: reading posts from X (Phase 3, netlify/functions/x-stack-admin.js) ──
let _xcStatus = null;
async function _xcCall(action) {
  const { data } = await db.auth.getSession();
  const token = data && data.session && data.session.access_token;
  const r = await fetch('/.netlify/functions/x-stack-admin', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token || ''}` }, body: JSON.stringify({ action }) });
  let body = null;
  try { body = await r.json(); } catch (_) {}
  if (!r.ok) throw new Error((body && (body.message || body.error)) || `HTTP ${r.status}`);
  return body;
}
async function xcAdminLoad() {
  const box = document.getElementById('xcAdminBox');
  if (!box) return;
  try { _xcStatus = await _xcCall('status'); }
  catch (e) { _xcStatus = { failed: e.message }; }
  xcAdminRender();
}
const XC_STOPPED = { budget: 'stopped at the daily budget', time: 'out of time (the rest next run)', x_auth: 'X refused the app\'s token',
  rate_limited: 'X rate limit', error: 'failed' };
function xcAdminRender() {
  const box = document.getElementById('xcAdminBox');
  if (!box || !_xcStatus) return;
  const s = _xcStatus;
  if (s.failed) {
    box.innerHTML = `<div class="xc-head"><b>Reading posts from X</b></div><div class="xc-line ig-muted">${
      /platform_owner_only|403/.test(s.failed) ? 'Only the platform owner can see this.' : 'Couldn\'t load the X reading status. Try Refresh.'}</div>`;
    return;
  }
  const $ = c => '$' + (c / 100).toFixed(2);
  const warn = [];
  if (!s.enabled) warn.push('X_LISTINGS_ENABLED isn\'t true, so nothing is read.');
  if (!s.bearer_set) warn.push('X_BEARER_TOKEN isn\'t set.');
  const last = (s.runs || [])[0];
  const lastLine = last ? `Last run ${new Date(last.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
    + ` (${last.trigger === 'manual' ? 'by hand' : 'scheduled'}): ${last.posts_read} ${last.posts_read === 1 ? 'post' : 'posts'} read, ${last.imported} imported`
    + `${last.thread_imports ? ` (${last.thread_imports} from threads)` : ''}${last.stopped ? ', ' + _xsEsc(XC_STOPPED[last.stopped] || last.stopped) : ''}` : 'No runs yet.';
  const sales = (s.sales || []).map(x => `<div class="xc-sale"><b>${_xsEsc(x.name)}</b> · ${x.sellers_reading} of ${x.sellers} ${x.sellers === 1 ? 'seller' : 'sellers'} read so far`
    + ` · ${x.threads} ${x.threads === 1 ? 'thread' : 'threads'} followed · ${x.imports} ${x.imports === 1 ? 'post' : 'posts'} imported</div>`).join('');
  box.innerHTML = `<div class="xc-head"><b>Reading posts from X</b>
      <button type="button" class="btn btn-ghost" id="xcRunBtn" style="width:auto" onclick="xcAdminRun()" ${s.enabled && s.bearer_set ? '' : 'disabled'}>Check X now</button></div>
    ${warn.map(w => `<div class="xc-line xc-warn">${w}</div>`).join('')}
    <div class="xc-line">Today: ${$(s.today.cost_cents)} of ${$(s.budget_cents)} (${s.today.post_reads} ${s.today.post_reads === 1 ? 'post' : 'posts'} read)${s.today.alert_sent_at ? ' · <span class="xc-warn">budget reached, reading stopped for today</span>' : ''}</div>
    <div class="xc-line">${lastLine}</div>
    ${sales || '<div class="xc-sale">No sale is being read right now (published sales are read from a day before they start until an hour after they end).</div>'}`;
}
async function xcAdminRun() {
  const btn = document.getElementById('xcRunBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
  try {
    const out = await _xcCall('collect');
    const sm = out.summary || {};
    if (out.skipped) showToast(`Not read: ${out.skipped}`);
    else showToast(`${sm.posts_read || 0} ${sm.posts_read === 1 ? 'post' : 'posts'} read, ${sm.imported || 0} imported${sm.stopped ? ' · ' + (XC_STOPPED[sm.stopped] || sm.stopped) : ''}`);
  } catch (e) { showToast('Couldn\'t check X: ' + e.message); }
  await xcAdminLoad();
}

function xeAdminRender() {
  const list = document.getElementById('xeAdminList');
  if (!list || !_xeAdmin) return;
  if (!_xeAdmin.length) { list.innerHTML = '<div class="ig-muted">No stack sales yet. Add the first one.</div>'; return; }
  list.innerHTML = _xeAdmin.map(e => {
    const status = e.status === 'draft' ? 'Draft' : e.status === 'ended' ? 'Ended' : XE_PHASE[e.phase] || e.phase;
    const thread = _xeIsThread(e);
    const acts = [`<button type="button" class="btn btn-ghost" onclick="${thread ? `xeAdminThread('${e.id}')` : `xeAdminEdit('${e.id}')`}">Edit</button>`];
    if (e.status === 'draft') acts.push(`<button type="button" class="btn btn-primary" onclick="xeAdminStatus('${e.id}','live')">Publish</button>`);
    if (e.status === 'live') acts.push(`<button type="button" class="btn btn-ghost" onclick="xeAdminStatus('${e.id}','ended')">End now</button>`);
    if (e.status !== 'draft' && !thread) acts.push(`<button type="button" class="btn btn-ghost" onclick="xeCopyJoin('${e.slug}')">Copy join link</button>`);
    if (thread && e.thread_url) acts.push(`<a class="btn btn-ghost" href="${_xsEsc(e.thread_url)}" target="_blank" rel="noopener">Thread on X</a>`);
    acts.push(`<a class="btn btn-ghost" href="${_xeSite()}/e/${e.slug}" target="_blank" rel="noopener">Open page</a>`);
    if (!thread && e.status !== 'draft') acts.push(`<button type="button" class="btn btn-ghost" onclick="xeHostView('${e.slug}')">Host view</button>`);
    return `<div class="xe-admin-row" data-slug="${_xsEsc(e.slug)}">
      <div class="xe-admin-main">${thread ? '<span class="chip xe-kind">B/S/T thread</span> ' : ''}<b>${_xsEsc(e.name)}</b> <span class="chip xe-status">${_xsEsc(status)}</span>
        <div class="ig-muted">${_xsEsc(_xeTags(e))} · ${_xsEsc(_xeWhen(e))}${e.host?.display_name ? ' · Host ' + _xsEsc(e.host.display_name) : ''}</div>
        <div class="ig-muted">${e.sellers_count} ${e.sellers_count === 1 ? 'seller' : 'sellers'} · ${e.cards} ${e.cards === 1 ? 'card' : 'cards'} · /e/${_xsEsc(e.slug)}</div></div>
      <div class="xe-acts">${acts.join('')}</div></div>`;
  }).join('');
}

// ── Platform owner: B/S/T threads (Phase 4) ──
function xeCloseThread() { document.getElementById('xeThreadOverlay')?.classList.remove('open'); }
function xeAdminThread(id) {
  const e = id ? (_xeAdmin || []).find(x => x.id === id) : null;
  const ov = _xeOverlay('xeThreadOverlay', 'xeThreadTitle');
  ov.innerHTML = `<form class="modal" style="max-width:520px" onsubmit="xeAdminThreadSave(event, ${e ? `'${e.id}'` : 'null'})">
    <div class="modal-header"><div><div class="modal-player" id="xeThreadTitle">${e ? 'Edit B/S/T thread' : 'New B/S/T thread'}</div></div>
      <button type="button" class="modal-close" onclick="xeCloseThread()" aria-label="Close">✕</button></div>
    <div class="modal-body">
      ${e ? `<div class="ig-muted">Thread: <a class="ig-link" href="${_xsEsc(e.thread_url || '#')}" target="_blank" rel="noopener">${_xsEsc(e.thread_url || '')}</a></div>`
        : `<label class="ig-label">Link to the thread's first post<input class="igi-input" id="xetLink" required placeholder="https://x.com/host/status/…"></label>`}
      <label class="ig-label">Name<input class="igi-input" id="xetName" maxlength="100" value="${_xsEsc(e?.name || '')}" placeholder="Sunday Cards on Cards"></label>
      <label class="ig-label">Series (optional, for weekly threads)<input class="igi-input" id="xetSeries" maxlength="60" value="${_xsEsc(e?.series_key || '')}" placeholder="gotdem-sunday"></label>
      <label class="ig-label">Hashtags (optional)<input class="igi-input" id="xetTags" value="${_xsEsc((e?.hashtags || []).map(h => '#' + h).join(' '))}" placeholder="#THFpro"></label>
      <div class="ig-muted">Opted-in sellers' quote posts and replies with photos are read for 7 days from the thread's post, and stop after 3 days with no new post. No Take in threads.</div>
      <div class="ig-err" id="xetErr" role="alert"></div>
    </div>
    <div class="modal-actions"><button type="submit" class="btn btn-primary" id="xetSave">${e ? 'Save' : 'Follow this thread'}</button>
      <button type="button" class="btn btn-ghost" onclick="xeCloseThread()">Cancel</button></div></form>`;
  ov.classList.add('open');
}
async function xeAdminThreadSave(ev, id) {
  ev.preventDefault();
  const err = document.getElementById('xetErr'); const btn = document.getElementById('xetSave');
  const p = { name: document.getElementById('xetName').value.trim(), series_key: document.getElementById('xetSeries').value.trim(),
    hashtags: document.getElementById('xetTags').value.trim() };
  if (id) p.id = id; else p.link = document.getElementById('xetLink').value.trim();
  if (!p.name) delete p.name;
  err.textContent = ''; btn.disabled = true;
  try {
    const { data, error } = await db.rpc('x_bst_thread_save', { p });
    if (error) throw error;
    if (data?.error) {
      err.textContent = data.error === 'thread_exists' ? 'CardShow already follows that thread.'
        : data.field === 'link' ? 'That isn\'t a link to a post on X.' : data.field ? `Check the ${data.field.replace(/_/g, ' ')}.` : 'Couldn\'t save.';
      btn.disabled = false; return;
    }
    xeCloseThread(); showToast(id ? 'Thread saved' : 'Thread followed'); xeAdminLoad();
  } catch (_) { err.textContent = 'Couldn\'t save. Check your connection and try again.'; btn.disabled = false; }
}

function xeCopyJoin(slug) {
  const url = `${location.origin}/app.html?join_event=${slug}`;
  const done = () => showToast('Join link copied');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done, () => (typeof showUrlPrompt === 'function' ? showUrlPrompt(url) : prompt('Join link', url)));
  else if (typeof showUrlPrompt === 'function') showUrlPrompt(url); else prompt('Join link', url);
}

async function xeAdminStatus(id, status) {
  const e = (_xeAdmin || []).find(x => x.id === id);
  if (status === 'ended' && !confirm(`End ${e ? e.name : 'this sale'} now? Sellers can't join or add cards after this.`)) return;
  try {
    const { data, error } = await db.rpc(_xeIsThread(e) ? 'x_bst_thread_save' : 'stack_event_save', { p: { id, status } });
    if (error) throw error;
    if (data?.error) { showToast(_xeSaveError(data), '#f87171'); return; }
    showToast(status === 'live' ? 'Published. Sellers can join now.' : 'Sale ended');
    xeAdminLoad();
  } catch (_) { showToast('Couldn\'t do that. Try again.', '#f87171'); }
}

function _xeLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function xeCloseEdit() { document.getElementById('xeEditOverlay')?.classList.remove('open'); }

function xeAdminEdit(id) {
  const e = id ? (_xeAdmin || []).find(x => x.id === id) : null;
  const r = e?.default_rules || {};
  const ov = _xeOverlay('xeEditOverlay', 'xeEditTitle');
  ov.innerHTML = `<div class="modal xs-modal" style="max-width:540px;text-align:left">
    <div class="modal-header">
      <div><div class="modal-player" id="xeEditTitle">${e ? 'Edit stack sale' : 'New stack sale'}</div>
      <div class="mh-sub">${e ? `/e/${_xsEsc(e.slug)}` : 'Saved as a draft. Publish it when sellers can join.'}</div></div>
      <button class="modal-close" type="button" onclick="xeCloseEdit()" aria-label="Close">✕</button>
    </div>
    <form class="modal-body" id="xeEditForm" onsubmit="xeAdminSave(event)" data-id="${e ? e.id : ''}">
      <label class="or-row"><span class="or-label">Name</span><input class="show-input" name="name" maxlength="100" required value="${_xsEsc(e?.name || '')}" placeholder="THF Stack Sale"></label>
      <label class="or-row"><span class="or-label">Hashtags</span><input class="show-input" name="hashtags" required value="${_xsEsc(e ? _xeTags(e) : '')}" placeholder="#THFstack26" autocomplete="off"></label>
      ${e ? '' : '<label class="or-row"><span class="or-label">Link (optional)</span><input class="show-input" name="slug" maxlength="60" placeholder="made from the first hashtag" autocomplete="off"></label>'}
      <label class="or-row"><span class="or-label">Starts</span><input class="show-input" type="datetime-local" name="starts_at" required value="${_xeLocalInput(e?.starts_at)}"></label>
      <label class="or-row"><span class="or-label">Ends</span><input class="show-input" type="datetime-local" name="ends_at" required value="${_xeLocalInput(e?.ends_at)}"></label>
      <label class="or-row"><span class="or-label">Grace after the end (hours)</span><input class="show-input" type="number" name="grace_hours" min="0" max="168" step="1" value="${e?.grace_hours ?? 24}"></label>
      <label class="or-row"><span class="or-label">Host (seller handle)</span><input class="show-input" name="host_handle" maxlength="40" value="${_xsEsc(e?.host?.handle || '')}" placeholder="optional" autocomplete="off"></label>
      <label class="or-row"><span class="or-label">Host name (if not a seller)</span><input class="show-input" name="host_name" maxlength="60" value="${_xsEsc(e?.host && !e.host.handle ? e.host.display_name : '')}" placeholder="optional"></label>
      <div class="xs-h">Suggested house rules</div>
      <div class="ig-muted">Sellers without rules can use these when they join. They can change them after.</div>
      <label class="or-row"><span class="or-label">Claim word</span><input class="show-input" name="claim_word" maxlength="12" value="${_xsEsc(r.claim_word || 'take')}" autocomplete="off"></label>
      <label class="drop-pref-opt"><input type="checkbox" name="accepts_offers" ${r.accepts_offers === false ? '' : 'checked'}><span>Take offers</span></label>
      <label class="or-row"><span class="or-label">Pay within (hours)</span><input class="show-input" type="number" name="pay_within_hours" min="1" max="336" step="1" value="${r.pay_within_hours ?? 48}"></label>
      <label class="or-row"><span class="or-label">Raffle note (optional)</span><textarea class="show-input sf-bio" name="raffle_note" maxlength="500" placeholder="Run by the host on X. CardShow doesn't run drawings.">${_xsEsc(e?.raffle_note || '')}</textarea></label>
      <div class="mo-err" id="xeEditErr" role="alert"></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" onclick="xeCloseEdit()">Cancel</button>
        <button type="submit" class="btn btn-primary" id="xeEditSave">Save</button>
      </div>
    </form></div>`;
  ov.classList.add('open');
}

function _xeSaveError(d) {
  const f = d.field;
  if (d.error === 'hashtag_overlap') return `#${d.hashtag} is already used by /e/${d.event} at the same time.`;
  if (d.error === 'slug_taken') return 'That link is taken. Pick another.';
  if (d.error === 'host_not_found') return 'No seller has that handle.';
  if (d.error === 'not_allowed') return 'Only the platform owner can do this.';
  if (d.error === 'bad_field') return ({ name: 'Give the sale a name (2 to 100 characters).', hashtags: 'Add 1 to 5 hashtags: letters, numbers and _ only.',
    starts_at: 'Pick a start time.', ends_at: 'The end must be after the start, at most 31 days later.', slug: 'The link is 3 to 60 lowercase letters, numbers or -.',
    grace_hours: 'Grace is 0 to 168 hours.', raffle_note: 'The raffle note is up to 500 characters.', default_rules: 'Check the suggested rules.' })[f] || 'Check the form and try again.';
  return 'Couldn\'t save. Try again.';
}

async function xeAdminSave(ev) {
  ev.preventDefault();
  const f = document.getElementById('xeEditForm'), err = document.getElementById('xeEditErr'), btn = document.getElementById('xeEditSave');
  const v = n => f.elements[n] ? f.elements[n].value.trim() : '';
  const claim = v('claim_word').toLowerCase();
  if (!/^[a-z]{2,12}$/.test(claim)) { err.textContent = 'The claim word is one word, letters only (like take).'; return; }
  const start = v('starts_at') ? new Date(v('starts_at')) : null, end = v('ends_at') ? new Date(v('ends_at')) : null;
  if (!start || isNaN(start) || !end || isNaN(end) || end <= start) { err.textContent = 'The end must be after the start.'; return; }
  const pay = v('pay_within_hours') === '' ? null : Number(v('pay_within_hours'));
  const p = { name: v('name'), hashtags: v('hashtags'), starts_at: start.toISOString(), ends_at: end.toISOString(),
    grace_hours: v('grace_hours') || '24', host_handle: v('host_handle'), host_name: v('host_name'), raffle_note: v('raffle_note'),
    default_rules: { claim_word: claim, accepts_offers: f.elements.accepts_offers.checked, ...(pay ? { pay_within_hours: pay } : {}) } };
  if (f.dataset.id) p.id = f.dataset.id; else if (v('slug')) p.slug = v('slug').toLowerCase();
  btn.disabled = true; err.textContent = '';
  try {
    const { data, error } = await db.rpc('stack_event_save', { p });
    if (error) throw error;
    if (data?.error) { err.textContent = _xeSaveError(data); return; }
    xeCloseEdit();
    showToast(f.dataset.id ? 'Saved' : `Saved as a draft · /e/${data.event.slug}`);
    xeAdminLoad();
  } catch (e) {
    err.textContent = /stack_event_save|PGRST202|schema cache/i.test(e?.message || '') ? 'Stack sales are still being set up.' : 'Couldn\'t save. Check your connection and try again.';
  } finally { btn.disabled = false; }
}

// Tab shown with the other platform-owner tabs, only when the X switch is on for this browser.
function xeAdminTabVisible(on) {
  const tab = document.getElementById('adminTabStacks');
  if (tab) tab.style.display = on && xsEnabled() ? '' : 'none';
}

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  for (const id of ['xeEditOverlay', 'xeAddOverlay', 'xeJoinOverlay']) {
    const ov = document.getElementById(id);
    if (ov?.classList.contains('open')) { ov.classList.remove('open'); return; }
  }
});

function xeReset() {
  _xeEvents = undefined; _xeAdmin = undefined;
  _xeCardTags = new Map(); _xeDashLoadedAt = 0;
  if (_xeTick) { clearInterval(_xeTick); _xeTick = null; }
  const hb = document.getElementById('xeHomeSale'); if (hb) { hb.innerHTML = ''; hb.style.display = 'none'; }
  xeCloseJoin(); xeCloseAdd(); xeCloseEdit();
  xeAdminTabVisible(false);
}

// ── Seller dashboard (js/seller-shell.js): a card on Home while a joined sale is live,
//    and a #tag chip on Inventory rows for cards in a joined sale that hasn't ended. ──
let _xeCardTags = new Map();        // inventory id -> ['#tag', ...]
let _xeDashLoading = false, _xeDashLoadedAt = 0, _xeTick = null;
const XE_DASH_REFRESH_MS = 2 * 60 * 1000;

function _xeJoinedOpen() {
  const now = Date.now();
  return (_xeEvents || []).filter(e => e.my_status === 'joined' && e.status !== 'draft' && now < new Date(e.ends_at).getTime());
}
function _xeJoinedLive() {
  const now = Date.now();
  return _xeJoinedOpen().filter(e => e.status === 'live' && now >= new Date(e.starts_at).getTime());
}
async function _xeLoadCardTags() {
  const evs = _xeJoinedOpen(), m = new Map();
  if (evs.length) {
    const { data, error } = await db.from('stack_event_listings').select('event_id, inventory_id').in('event_id', evs.map(e => e.id));
    if (error) throw error;
    (data || []).forEach(r => {
      const e = evs.find(x => x.id === r.event_id);
      const tag = e && e.hashtags && e.hashtags[0] ? '#' + e.hashtags[0] : (e ? e.name : '');
      if (!tag) return;
      const list = m.get(r.inventory_id) || [];
      if (!list.includes(tag)) list.push(tag);
      m.set(r.inventory_id, list);
    });
  }
  _xeCardTags = m;
}

// Chips for one Inventory row (called from _ss2AddWhereChips).
function xeCardTagChips(c) {
  if (!xsEnabled() || !c || !c._dbId) return [];
  return (_xeCardTags.get(c._dbId) || []).map(t =>
    `<span class="ss2-chip-show xe-chip-tag" title="In the ${_xsEsc(t)} stack sale">${_xsEsc(t)}</span>`);
}

function _xeLeft(ms) {
  if (ms <= 60000) return 'less than a minute';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${mm}m`;
  return `${mm}m`;
}

// Called at the end of ss2RenderHome(): loads the seller's sales when needed and draws the card.
function xeDashRefresh() {
  if (!xsEnabled()) { const b = document.getElementById('xeHomeSale'); if (b) b.style.display = 'none'; return; }
  const stale = !_xeDashLoadedAt || Date.now() - _xeDashLoadedAt > XE_DASH_REFRESH_MS;
  if (!_xeDashLoading && (_xeEvents === undefined || (stale && document.visibilityState !== 'hidden'))) xeLoadMine();
  xeRenderHomeSale();
}

// "Add a post by hand": the import screen's "From X" form with this sale picked (for a post CardShow didn't pick up).
function xeAddPost(slug) {
  if (typeof closeProfile === 'function') { try { closeProfile(); } catch (_) {} }
  if (typeof ss2Go === 'function' && typeof _ss2On !== 'undefined' && _ss2On) { ss2Go('import/x?event=' + encodeURIComponent(slug)); return; }
  showToast('Open the seller dashboard to add a post.');
}

function xeRenderHomeSale() {
  const box = document.getElementById('xeHomeSale');
  if (!box) return;
  const live = xsEnabled() ? _xeJoinedLive() : [];
  if (!live.length) { box.innerHTML = ''; box.style.display = 'none'; return; }
  box.style.display = '';
  box.innerHTML = live.map(e => {
    const n = e.my_cards || 0;
    return `<div class="xe-home-sale" data-slug="${_xsEsc(e.slug)}">
      <div class="xe-home-main">
        <span class="xe-home-when"><span class="xe-live-dot" aria-hidden="true"></span>Live now · Ends in <span data-xe-ends="${_xsEsc(e.ends_at)}">${_xeLeft(new Date(e.ends_at) - Date.now())}</span></span>
        <b class="xe-home-name">${_xsEsc(e.name)}</b>
        <span class="xe-home-sub">${_xsEsc(_xeTags(e))}${e.host?.display_name ? ' · Hosted by ' + _xsEsc(e.host.display_name) : ''}</span>
        <span class="xe-home-sub"><b>${n}</b> ${n === 1 ? 'card' : 'cards'} of yours in the sale${n ? '' : '. Add your listed cards so buyers find them on the sale page.'}</span>
        <span class="xe-home-sub">Your posts with ${_xsEsc(_xeTags(e))} on X, and your replies in their threads, come in for you to review.</span>
      </div>
      <div class="xe-home-cta">
        <button type="button" class="btn btn-primary ss2-cta" onclick="xeOpenAddCards('${_xsEsc(e.slug)}')">Add cards</button>
        <button type="button" class="btn btn-ghost ss2-cta" onclick="xkOpenClaim('${_xsEsc(e.slug)}')">Record a claim from X</button>
        <button type="button" class="btn btn-ghost ss2-cta" onclick="xeAddPost('${_xsEsc(e.slug)}')">Add a post by hand</button>
        <a class="btn btn-ghost ss2-cta" href="${_xeSite()}/e/${_xsEsc(e.slug)}" target="_blank" rel="noopener">Open the sale page</a>
      </div>
    </div>`;
  }).join('');
  if (!_xeTick) _xeTick = setInterval(_xeTickNow, 30000);
}
function _xeTickNow() {
  const spans = document.querySelectorAll('#xeHomeSale [data-xe-ends]');
  if (!spans.length) { clearInterval(_xeTick); _xeTick = null; return; }
  let over = false;
  spans.forEach(sp => { const ms = new Date(sp.dataset.xeEnds) - Date.now(); if (ms <= 0) over = true; else sp.textContent = _xeLeft(ms); });
  if (over) xeRenderHomeSale();
}

function _xeAfterDashLoad() {
  xeRenderHomeSale();
  if (typeof _ss2On !== 'undefined' && _ss2On && _ss2Route === 'inventory' && typeof applyInventoryFilters === 'function') applyInventoryFilters();
}


// ── Host view (X stack sales Phase 5): each buyer's paid total (for raffles the host runs) and each seller's takes and
// paid stacks. Platform owner or the sale's host (stack_event_host_report). Buyers by name and X handle only.
async function xeHostView(slug) {
  const ov = _xeOverlay('xeHostOverlay', 'xeHostTitle');
  const money = c => '$' + (Number(c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
  const frame = body => `<div class="modal xs-modal xe-host-modal">
    <div class="modal-header"><div><div class="modal-player" id="xeHostTitle">Host view</div>
      <div class="muted small">Paid = the seller marked the stack paid. CardShow doesn't run raffles or drawings; this is for the host's own.</div></div>
      <button class="modal-close" type="button" onclick="document.getElementById('xeHostOverlay').classList.remove('open')" aria-label="Close">✕</button></div>
    <div class="modal-body">${body}</div></div>`;
  ov.innerHTML = frame('<p class="muted">Loading…</p>');
  ov.classList.add('open');
  let r;
  try {
    const { data, error } = await db.rpc('stack_event_host_report', { p_slug: slug });
    if (error) throw error;
    r = data;
  } catch (e) {
    const missing = /could not find the function|PGRST202/i.test(String(e && (e.message || e.code) || ''));
    ov.innerHTML = frame(`<p class="muted">${missing ? 'The host view is being set up.' : 'Couldn\'t load the host view. Try again.'}</p>`);
    return;
  }
  if (!r || r.error) { ov.innerHTML = frame(`<p class="muted">${r && r.error === 'not_allowed' ? 'Only the host can see this.' : 'That sale wasn\'t found.'}</p>`); return; }
  const tag = r.event?.hashtags?.[0] ? '#' + r.event.hashtags[0] : '';
  const t = r.totals || {};
  const buyers = (r.buyers || []).map(b => `<tr><td>${_xsEsc(b.name || 'Buyer')}${b.x_handle ? ` <a class="xe-link" href="https://x.com/${encodeURIComponent(b.x_handle)}" target="_blank" rel="noopener">@${_xsEsc(b.x_handle)}</a>` : ''}</td>
      <td class="num">${money(b.paid_cents)}</td><td class="num">${b.cards || 0}</td><td class="num">${b.paid_stacks || 0}${b.open_stacks ? ` <span class="muted small">(+${b.open_stacks} open)</span>` : ''}</td></tr>`).join('');
  const sellers = (r.sellers || []).map(s => `<tr><td>${_xsEsc(s.display_name || s.handle)}</td><td class="num">${s.takes || 0}</td>
      <td class="num">${s.paid_stacks || 0} of ${s.stacks || 0}</td><td class="num">${money(s.paid_cents)}</td><td class="num">${s.shipped || 0}</td></tr>`).join('');
  ov.innerHTML = frame(`<p><b>${_xsEsc(r.event?.name || '')}</b> ${_xsEsc(tag)}</p>
    <p class="xe-host-tot">${t.takes || 0} takes · ${t.buyers || 0} buyers · ${t.paid_stacks || 0} paid stacks · ${money(t.paid_cents)} paid</p>
    <h3 class="xe-host-h">Buyers</h3>
    ${buyers ? `<div class="xe-host-scroll"><table class="xe-host-table"><thead><tr><th>Buyer</th><th class="num">Paid</th><th class="num">Cards</th><th class="num">Paid stacks</th></tr></thead><tbody>${buyers}</tbody></table></div>` : '<p class="muted">No takes yet.</p>'}
    <h3 class="xe-host-h">Sellers</h3>
    ${sellers ? `<div class="xe-host-scroll"><table class="xe-host-table"><thead><tr><th>Seller</th><th class="num">Takes</th><th class="num">Paid stacks</th><th class="num">Paid</th><th class="num">Shipped</th></tr></thead><tbody>${sellers}</tbody></table></div>` : '<p class="muted">No sellers yet.</p>'}`);
}
