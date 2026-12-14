// Instagram listings, Phase 5 (spec v1): the review inbox. Seller route #/s/import/review (also opened from
// #/s/market/imports, the link in the automatic-listing email). Behind igEnabled() (js/ig-listings.js).
// One card per post: its photo, date, "View on Instagram", what the caption said in plain words (and the caption
// itself), then one row per card found: the crop, editable details and price, confidence, "Wrong card?" (other
// matches), and why it can't go on sale yet. Actions: Add & list (marketplace switch on) / Add to inventory only
// for the ticked cards (ig-import-add.js, with the dealer's edits), and per card Not a card / Skip
// (ig_import_reject_items). On a phone one card shows at a time with Previous / Next.
// The count of cards waiting (igReviewCount) feeds Home's Needs you, the Marketplace page and the Market badge.
// Loaded after js/ig-import.js.

const IGR_POLL_MS = 2 * 60 * 1000;
let _igr = null;              // last ig_review_imports() answer
let _igrCount = 0;            // cards waiting for review
let _igrLoading = false, _igrPoll = null, _igrRendering = false;
const _igrState = {};         // item id → { include, fields, cand }   (edits survive a redraw)
const _igrPos = {};           // import id → item shown on a phone
const _igrUrls = {};          // storage path → signed URL
const _igrBusy = {};          // import id → true while saving

const IGR_FIELDS = [
  ['player', 'Player'], ['year', 'Year'], ['card_set', 'Set'], ['card_number', 'Card #'], ['parallel', 'Parallel'],
  ['grader', 'Grader'], ['grade', 'Grade'], ['cert_number', 'Cert #'],
];
const IGR_OVERRIDE_KEY = { card_set: 'set' };   // ig_import_add_items calls the set "set"

function _igrEsc(s) { return typeof _igEsc === 'function' ? _igEsc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
function _igrMoney(c) { return c == null ? '' : '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 }); }
function _igrOn() { return (typeof igEnabled === 'function' && igEnabled()) || (typeof xsEnabled === 'function' && xsEnabled()); }
function _igrMk() { return typeof _ss2Mk === 'function' ? _ss2Mk() : (typeof mkEnabled === 'function' && mkEnabled()); }
function _igrPhone() { return window.matchMedia && window.matchMedia('(max-width: 767px)').matches; }

function igReviewCount() { return _igrOn() ? _igrCount : 0; }

// ── Loading ──
async function igReviewLoad({ redraw = false } = {}) {
  if (!_igrOn() || _igrLoading || typeof db === 'undefined' || !currentSeller) return;
  _igrLoading = true;
  try {
    const { data, error } = await db.rpc('ig_review_imports', { p_limit: 30 });
    if (error) throw error;
    if (data && data.ok) { _igr = data; _igrCount = Number(data.to_review) || 0; }
    else _igr = { unavailable: true };
  } catch (e) {
    const missing = /could not find the function|PGRST202/i.test(String(e && (e.message || e.code) || ''));
    if (missing) { _igr = { unavailable: true }; _igrCount = 0; }
    else if (!_igr) _igr = { offline: true };
  } finally { _igrLoading = false; }
  if (typeof ss2Refresh === 'function') ss2Refresh();
  if (redraw) { await _igrSign(); _igrDraw(); }
}

// Polls the count every 2 minutes while the page is visible (started by the shell's refresh).
function igReviewStart() {
  if (_igrPoll || !_igrOn()) return;
  igReviewLoad();
  _igrPoll = setInterval(() => { if (document.visibilityState === 'visible') igReviewLoad({ redraw: _igrRendering && !_igrAnyBusy() }); }, IGR_POLL_MS);
}
function igReviewReset() {
  if (_igrPoll) clearInterval(_igrPoll);
  _igrPoll = null; _igr = null; _igrCount = 0; _igrRendering = false;
  [_igrState, _igrPos, _igrUrls, _igrBusy].forEach(o => Object.keys(o).forEach(k => delete o[k]));
}
function _igrAnyBusy() { return Object.values(_igrBusy).some(Boolean) || !!document.activeElement?.closest?.('#igReviewRoot'); }

async function _igrSign() {
  if (!_igr || !_igr.imports) return;
  const paths = [];
  _igr.imports.forEach(imp => {
    if (imp.photo && !_igrUrls[imp.photo]) paths.push(imp.photo);
    (imp.items || []).forEach(it => { if (it.crop_path && !_igrUrls[it.crop_path]) paths.push(it.crop_path); });
  });
  if (!paths.length) return;
  try {
    const { data } = await db.storage.from('card-captures').createSignedUrls(paths, 3600);
    (data || []).forEach(d => { if (d && d.signedUrl && d.path) _igrUrls[d.path] = d.signedUrl; });
  } catch (_) { /* photos just don't show */ }
}

// Called by the seller shell when #/s/import/review opens.
async function igReviewRender() {
  _igrRendering = true;
  _igrDraw();
  await igReviewLoad();
  await _igrSign();
  _igrDraw();
}
function igReviewLeave() { _igrRendering = false; }

// ── What the caption said ──
const IGR_X_SOURCES = { x_hashtag: 'Stack sale post', x_thread: 'Stack sale thread', x_bst_quote: 'B/S/T thread quote',
  x_bst_reply: 'B/S/T thread reply' };
function igrIsX(imp) { return !!imp && (!!IGR_X_SOURCES[imp.source] || !!imp.event); }
// The post's title line: where it came from, its label ("Stack #16") and the sale or thread.
function igrPostTitle(imp) {
  if (!igrIsX(imp)) return imp.source === 'ig_tag' ? 'Tagged post' : imp.source === 'mcp' ? 'From your assistant' : 'Your post';
  const bits = [IGR_X_SOURCES[imp.source] || 'From X'];
  if (imp.post_label) bits.push(imp.post_label);
  if (imp.event && imp.event.name) bits.push(imp.event.name);
  return bits.join(' · ');
}

function igrCaptionSummary(cr) {
  const r = cr || {};
  const bits = [];
  if (r.each_price_cents) bits.push(`${_igrMoney(r.each_price_cents)} each`);
  (r.lots || []).forEach(l => bits.push(`${l.cards ? l.cards.length : 'Several'} cards together for ${_igrMoney(l.price_cents)}`));
  if (r.accepts_offers === true) bits.push('offers OK');
  if (r.accepts_offers === false) bits.push('firm');
  if (r.shipping === 'included') bits.push('shipping included');
  if (r.shipping === 'extra') bits.push('plus shipping');
  if (r.pickup_show && r.pickup_show.name) bits.push(`pickup at ${r.pickup_show.name}`);
  else if (r.pickup && r.pickup.place) bits.push(`pickup at ${r.pickup.place}`);
  if (r.pickup && r.pickup.table) bits.push(`table ${r.pickup.table}`);
  if (r.priced_from_photo) bits.push(`${r.priced_from_photo === 1 ? 'price' : r.priced_from_photo + ' prices'} written on the photo`);
  if (r.background_cards) bits.push(`${r.background_cards} card${r.background_cards === 1 ? '' : 's'} in the background left out`);
  if (r.trade_only) bits.push(`${r.trade_only} card${r.trade_only === 1 ? '' : 's'} for trade only`);
  if (r.wants_dropped) bits.push(`${r.wants_dropped} "looking for" card${r.wants_dropped === 1 ? '' : 's'} left out`);
  if (r.price_conflicts) bits.push(`${r.price_conflicts} price${r.price_conflicts === 1 ? ' on the photo doesn\'t' : 's on the photos don\'t'} match the post`);
  if (r.promo) bits.push(`deal in the post: ${r.promo}`);
  if (r.holder_note) bits.push(r.holder_note);
  if (!bits.length) return r.priced ? '' : (r.default_card_intent ? 'No prices in the post' : 'No prices in the caption');
  const s = bits.join(' · ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ── One card's state ──
function _igrItemState(it) {
  if (!_igrState[it.id]) {
    const fields = {};
    IGR_FIELDS.forEach(([k]) => { fields[k] = it[k] == null ? '' : String(it[k]); });
    fields.price = it.price_cents ? String(it.price_cents / 100) : '';
    _igrState[it.id] = { include: true, fields, cand: 0 };
  }
  return _igrState[it.id];
}
function _igrOriginal(it) {
  const o = {};
  IGR_FIELDS.forEach(([k]) => { o[k] = it[k] == null ? '' : String(it[k]); });
  o.price = it.price_cents ? String(it.price_cents / 100) : '';
  return o;
}

// Why a card can't go on sale yet, in words (null = it can, once added).
function igrWhyNot(it, f) {
  if (it.status === 'needs_look') return it.reason || 'Needs a look';
  if (it.caption_notes && it.caption_notes.intent === 'trade') return 'For trade only: added to your inventory, not listed';
  const graded = f.grader && !/^(raw|ungraded|none)$/i.test(f.grader);
  if (graded && !f.cert_number.trim()) return 'Couldn\'t read the cert number';
  if (!(Number(f.price) > 0)) {
    if (it.price_source === 'caption_lot' && it.caption_notes && it.caption_notes.lot_price_cents) {
      return `No price yet (the caption has ${_igrMoney(it.caption_notes.lot_price_cents)} for ${it.caption_notes.lot_cards || 'several'} cards together)`;
    }
    return 'No price yet';
  }
  if (!it.crop_path) return 'No photo';
  return null;
}

function _igrConf(it) {
  if (it.status === 'needs_look') return '<span class="igr-conf igr-conf-low">Needs a look</span>';
  const c = Number(it.confidence) || 0;
  return c >= 0.85 ? '<span class="igr-conf igr-conf-high">Clear match</span>'
    : c >= 0.6 ? '<span class="igr-conf igr-conf-mid">Likely match</span>' : '<span class="igr-conf igr-conf-low">Not sure</span>';
}

function _igrCandText(c) {
  const f = (c && c.fields) || {};
  return [f.year, f.cardSet, f.player, f.number ? '#' + String(f.number).replace(/^#/, '') : '', f.parallel,
          f.grader ? `${f.grader} ${f.grade || ''}`.trim() : ''].filter(Boolean).join(' ');
}

// ── Drawing ──
function _igrDraw() {
  const root = document.getElementById('igReviewRoot');
  if (!root) return;
  const head = `<div class="ss2-head ss2-head-row ss2-shows-head">
      <h1 class="ss2-title">Cards from your posts</h1>
      <div class="ss2-shows-actions"><button type="button" class="btn btn-ghost ss2-cta" onclick="ss2Go('import/instagram')">Add a post</button></div>
    </div>`;
  const sync = typeof igSyncHTML === 'function' ? igSyncHTML() : '';
  if (!_igr) { root.innerHTML = head + sync + '<div class="ss2-card"><div class="ss2-row-meta">Loading…</div></div>'; return; }
  if (_igr.unavailable) { root.innerHTML = head + sync + '<div class="ss2-card"><div class="igi-note">Reviewing cards from Instagram is still being set up.</div></div>'; return; }
  if (_igr.offline && !_igr.imports) { root.innerHTML = head + sync + '<div class="ss2-card"><div class="ss2-row-meta">Can\'t load your cards without a signal.</div></div>'; return; }
  const imports = (_igr.imports || []).filter(imp => (imp.items || []).some(it => it.status === 'pending' || it.status === 'needs_look'));
  if (!imports.length) {
    root.innerHTML = head + sync + `<div class="ss2-card"><div class="ss2-caught-up">Nothing to review</div>
      <p class="ss2-row-meta">Cards from your Instagram and X posts show up here once they're read.</p></div>`;
    return;
  }
  root.innerHTML = head + sync + `<p class="ss2-lede">Check each card, fix anything that's wrong, then add them. Nothing goes on sale until you say so.</p>`
    + imports.map(_igrImportHTML).join('');
}

function _igrImportHTML(imp) {
  const open = (imp.items || []).filter(it => it.status === 'pending' || it.status === 'needs_look');
  const done = (imp.items || []).length - open.length;
  const when = imp.posted_at || imp.created_at;
  const whenTxt = when ? new Date(when).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
  const photo = imp.photo && _igrUrls[imp.photo];
  const summary = igrCaptionSummary(imp.caption_read);
  const phone = _igrPhone();
  let pos = _igrPos[imp.id] || 0;
  if (pos >= open.length) pos = _igrPos[imp.id] = 0;
  const ticked = open.filter(it => _igrItemState(it).include);
  const nList = ticked.filter(it => !igrWhyNot(it, _igrItemState(it).fields)).length;
  const busy = _igrBusy[imp.id];
  const mk = _igrMk();
  return `<section class="ss2-card igr-import" data-import="${imp.id}">
    <div class="igr-post">
      ${photo ? `<img class="igr-post-img" src="${_igrEsc(photo)}" alt="">` : '<div class="igr-post-img igr-blank"></div>'}
      <div class="igr-post-main">
        <div class="igr-post-title">${igrIsX(imp) ? '<span class="igr-x" aria-label="From X">X</span> ' : ''}${_igrEsc(igrPostTitle(imp))}${whenTxt ? ' · ' + _igrEsc(whenTxt) : ''}</div>
        ${summary ? `<div class="igr-post-sum">${_igrEsc(summary)}</div>` : ''}
        ${igrIsX(imp) && imp.caption_read && imp.caption_read.shipping_text ? `<div class="igi-muted">Post says shipping: ${_igrEsc(imp.caption_read.shipping_text)}.
          ${imp.caption_read.rules_shipping ? `Your stack sale rules are used: ${_igrEsc(imp.caption_read.rules_shipping)}.` : 'Set your stack sale rules to use your own shipping prices.'}</div>` : ''}
        ${imp.caption ? `<details class="igr-cap"><summary>${igrIsX(imp) ? 'Post text' : 'Caption'}</summary><div>${_igrEsc(imp.caption)}</div></details>` : ''}
        ${imp.permalink ? `<a class="igi-link" href="${_igrEsc(imp.permalink)}" target="_blank" rel="noopener">View on ${igrIsX(imp) ? 'X' : 'Instagram'}</a>` : ''}
        ${imp.event && imp.event.url ? `<a class="igi-link" href="${_igrEsc(imp.event.url)}" target="_blank" rel="noopener">Open the ${imp.event.kind === 'bst_thread' ? 'thread' : 'sale'} page</a>` : ''}
        <div class="igi-muted">${open.length} card${open.length === 1 ? '' : 's'} to review${done ? ` · ${done} done` : ''}</div>
      </div>
    </div>
    ${phone && open.length > 1 ? `<div class="igr-pager">
      <button type="button" class="btn btn-ghost" onclick="igrStep('${imp.id}',-1)" ${pos === 0 ? 'disabled' : ''}>Previous</button>
      <span>Card ${pos + 1} of ${open.length}</span>
      <button type="button" class="btn btn-ghost" onclick="igrStep('${imp.id}',1)" ${pos >= open.length - 1 ? 'disabled' : ''}>Next</button></div>` : ''}
    <div class="igr-items">${open.map((it, i) => _igrItemHTML(imp, it, phone && i !== pos)).join('')}</div>
    <div class="igr-acts">
      ${mk ? `<button type="button" class="btn btn-primary igr-btn" onclick="igrAdd('${imp.id}', true)" ${busy || !ticked.length ? 'disabled' : ''}>
        ${busy === 'list' ? 'Adding…' : `Add &amp; list ${ticked.length}`}</button>` : ''}
      <button type="button" class="btn ${mk ? 'btn-ghost' : 'btn-primary'} igr-btn" onclick="igrAdd('${imp.id}', false)" ${busy || !ticked.length ? 'disabled' : ''}>
        ${busy === 'add' ? 'Adding…' : `Add ${ticked.length} to inventory only`}</button>
      ${mk && ticked.length && nList < ticked.length ? `<div class="igi-muted">${nList} of ${ticked.length} can go on sale now; the rest are added and wait for a price, photo or details.</div>` : ''}
      ${!mk ? '<div class="igi-muted">Cards are added to your inventory. They\'ll be ready to list when the marketplace opens.</div>' : ''}
    </div>
  </section>`;
}

function _igrItemHTML(imp, it, hidden) {
  const st = _igrItemState(it);
  const f = st.fields;
  const crop = it.crop_path && _igrUrls[it.crop_path];
  const why = igrWhyNot(it, f);
  const cands = (it.candidates || []).filter(c => c && c.fields);
  const notes = it.caption_notes || {};
  const word = igrIsX(imp) ? 'post' : 'caption';
  const capLine = [notes.position ? `card ${notes.position}` : '',
    notes.intent === 'trade' ? 'for trade only' : notes.intent === 'sale_or_trade' ? 'for sale or trade' : '',
    notes.price_conflict ? `photo says ${_igrMoney(notes.price_conflict.photo_cents)}, post says ${_igrMoney(notes.price_conflict.post_cents)}` : '',
    notes.price_from_photo ? 'price from the photo' : notes.each_price ? `each price from the ${word}` : (it.price_source === 'caption_card' ? `price from the ${word}` : ''),
    notes.shipping === 'included' ? 'shipping included' : notes.shipping === 'extra' ? 'plus shipping' : '',
    it.accepts_offers === true ? 'offers OK' : it.accepts_offers === false ? 'firm' : '',
    notes.pickup_place ? `pickup at ${notes.pickup_place}` : ''].filter(Boolean).join(' · ');
  return `<div class="igr-item${hidden ? ' igr-hide' : ''}${st.include ? '' : ' igr-off'}" data-item="${it.id}">
    <div class="igr-item-top">
      <label class="igr-inc"><input type="checkbox" ${st.include ? 'checked' : ''} onchange="igrInclude('${it.id}', this.checked)"
        aria-label="Add this card"><span>Add</span></label>
      ${_igrConf(it)}
    </div>
    <div class="igr-item-body">
      ${crop ? `<img class="igr-crop" src="${_igrEsc(crop)}" alt="Card ${it.image_idx != null ? 'from photo ' + (it.image_idx + 1) : ''}">` : '<div class="igr-crop igr-blank">No photo</div>'}
      <div class="igr-fields">
        ${IGR_FIELDS.map(([k, label]) => `<label class="igr-f"><span>${label}</span>
          <input class="igi-input" value="${_igrEsc(f[k])}" ${k === 'year' ? 'inputmode="numeric"' : ''} ${k === 'grade' ? 'inputmode="decimal"' : ''}
            oninput="igrField('${it.id}','${k}',this.value)"></label>`).join('')}
        <label class="igr-f igr-price"><span>Price $</span>
          <input class="igi-input" inputmode="decimal" value="${_igrEsc(f.price)}" placeholder="No price yet" oninput="igrField('${it.id}','price',this.value)"></label>
      </div>
    </div>
    ${capLine ? `<div class="igi-muted">${_igrEsc(capLine)}</div>` : ''}
    <div class="igr-why${why ? '' : ' igr-ok'}" data-why="${it.id}">${why ? _igrEsc(why) : 'Ready to go on sale'}</div>
    ${cands.length > 1 ? `<details class="igr-cands"><summary>Wrong card?</summary>
      ${cands.slice(0, 6).map((c, i) => `<button type="button" class="igr-cand${i === st.cand ? ' on' : ''}" onclick="igrUseCandidate('${it.id}', ${i})">
        ${_igrEsc(_igrCandText(c) || 'Unnamed card')}</button>`).join('')}</details>` : ''}
    <div class="igr-item-acts">
      <button type="button" class="btn btn-ghost igr-btn" onclick="igrReject('${it.id}','not_a_card')">Not a card</button>
      <button type="button" class="btn btn-ghost igr-btn" onclick="igrReject('${it.id}','skipped')">Skip</button>
    </div>
  </div>`;
}

function _igrFind(itemId) {
  for (const imp of (_igr && _igr.imports) || []) {
    const it = (imp.items || []).find(x => x.id === itemId);
    if (it) return { imp, it };
  }
  return {};
}

function igrField(itemId, k, v) {
  const { it } = _igrFind(itemId);
  if (!it) return;
  const st = _igrItemState(it);
  st.fields[k] = v;
  const el = document.querySelector(`[data-why="${itemId}"]`);
  if (el) { const why = igrWhyNot(it, st.fields); el.textContent = why || 'Ready to go on sale'; el.classList.toggle('igr-ok', !why); }
}
function igrInclude(itemId, on) {
  const { it } = _igrFind(itemId);
  if (!it) return;
  _igrItemState(it).include = !!on;
  _igrDraw();
}
function igrStep(importId, d) { _igrPos[importId] = Math.max(0, (_igrPos[importId] || 0) + d); _igrDraw(); }
function igrUseCandidate(itemId, i) {
  const { it } = _igrFind(itemId);
  const c = it && (it.candidates || [])[i];
  if (!c) return;
  const st = _igrItemState(it), f = c.fields || {};
  st.cand = i;
  Object.assign(st.fields, { player: f.player || '', year: f.year != null ? String(f.year) : '', card_set: f.cardSet || '',
    card_number: f.number || '', parallel: f.parallel || '', grader: f.grader || '', grade: f.grade != null ? String(f.grade) : '',
    cert_number: f.cert || st.fields.cert_number });
  _igrDraw();
}

// The dealer's edits for one card, in ig_import_add_items' terms. Returns { edits } or { error }.
function igrEdits(it) {
  const st = _igrItemState(it), f = st.fields, o = _igrOriginal(it), edits = {};
  IGR_FIELDS.forEach(([k]) => { if (f[k].trim() !== o[k].trim()) edits[IGR_OVERRIDE_KEY[k] || k] = f[k].trim(); });
  if (edits.year && !/^\d{4}(-\d{2,4})?$/.test(edits.year)) return { error: 'Year must be 4 digits, like 2024.' };
  if (edits.grade && !/^\d{1,2}(\.\d)?$/.test(edits.grade)) return { error: 'Grade must be a number, like 9.5.' };
  if (f.price.trim() !== o.price.trim()) {
    const p = f.price.replace(/[$,\s]/g, '');
    if (p === '') edits.price_cents = '';
    else if (!/^\d+(\.\d{1,2})?$/.test(p) || Number(p) > 100000) return { error: 'Price must be a dollar amount, like 25 or 25.50.' };
    else edits.price_cents = String(Math.round(Number(p) * 100));
  }
  return { edits };
}

async function _igrToken() {
  const { data } = await db.auth.getSession();
  return data && data.session && data.session.access_token;
}

async function igrAdd(importId, list) {
  const imp = ((_igr && _igr.imports) || []).find(x => x.id === importId);
  if (!imp || _igrBusy[importId]) return;
  const items = (imp.items || []).filter(it => (it.status === 'pending' || it.status === 'needs_look') && _igrItemState(it).include);
  if (!items.length) return;
  const overrides = {};
  for (const it of items) {
    const r = igrEdits(it);
    if (r.error) { showToast(r.error); return; }
    if (Object.keys(r.edits).length) overrides[it.id] = r.edits;
  }
  _igrBusy[importId] = list ? 'list' : 'add';
  _igrDraw();
  let res = null;
  try {
    const token = await _igrToken();
    if (!token) throw new Error('Sign in again to add these cards.');
    const r = await fetch('/.netlify/functions/ig-import-add', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ item_ids: items.map(it => it.id), overrides, list: !!list }) });
    res = await r.json().catch(() => ({}));
    if (res.error) throw new Error(res.message || 'The cards couldn\'t be added. Try again.');
  } catch (e) {
    delete _igrBusy[importId];
    _igrDraw();
    showToast(e.message && !/fetch|network/i.test(e.message) ? e.message : 'No signal. Try again when you\'re back online.');
    return;
  }
  delete _igrBusy[importId];
  items.forEach(it => { delete _igrState[it.id]; });
  showToast(igrResultText(res, list));
  await igReviewLoad();
  await _igrSign();
  _igrDraw();
  if (typeof imReloadAfter === 'function') imReloadAfter();   // new cards in the inventory, GTCR reconcile
  else if (typeof gtcrScheduleReconcile === 'function') gtcrScheduleReconcile();
}

// The toast after adding: what was added, listed, and why the rest weren't listed.
function igrResultText(res, list) {
  const added = (res.added || []).length, dups = (res.duplicates || []).length;
  const parts = [];
  if (added) parts.push(`${added} card${added === 1 ? '' : 's'} added`);
  if (dups) parts.push(`${dups} already in your inventory`);
  if (!parts.length) parts.push('Nothing new to add');
  if (list && res.list) {
    if (res.list.error) parts.push(res.list.message || 'not listed yet');
    else {
      const n = (res.list.listed || []).length;
      parts.push(`${n} listed`);
      const why = {};
      (res.list.not_listed || []).forEach(x => { why[x.why] = (why[x.why] || 0) + 1; });
      const w = Object.entries(why).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ');
      if (w) parts.push(`not listed: ${w}`);
    }
  }
  let s = parts.join(' · ');
  if (res.gtcr && res.gtcr.message) s += '. ' + res.gtcr.message;
  return s;
}

async function igrReject(itemId, reason) {
  const { imp } = _igrFind(itemId);
  if (!imp) return;
  try {
    const { data, error } = await db.rpc('ig_import_reject_items', { p_item_ids: [itemId], p_reason: reason });
    if (error) throw error;
    if (data && data.error) throw new Error(data.error);
  } catch (e) {
    showToast(/fetch|network/i.test(String(e.message)) ? 'No signal. Try again when you\'re back online.' : 'That didn\'t save. Try again.');
    return;
  }
  delete _igrState[itemId];
  const it = (imp.items || []).find(x => x.id === itemId);
  if (it) { it.status = 'rejected'; it.reason = reason === 'not_a_card' ? 'Not a card' : 'Skipped'; }
  _igrCount = Math.max(0, _igrCount - 1);
  showToast(reason === 'not_a_card' ? 'Removed: not a card' : 'Skipped');
  _igrDraw();
  if (typeof ss2Refresh === 'function') ss2Refresh();
}

// The "From Instagram" box on the Marketplace page (#ss2MkIg).
function igReviewMarketHTML() {
  const n = igReviewCount();
  if (!n) return '';
  return `<div class="ss2-card-title">From Instagram</div>
    <button type="button" class="ss2-row" onclick="ss2Go('import/review')">
      <span>${n} card${n === 1 ? '' : 's'} from Instagram to review</span><span class="ss2-row-meta">Check them, then add and list</span></button>`;
}
