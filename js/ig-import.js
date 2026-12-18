// Instagram listings, Phase 2 (spec v1, 2026-12-04): the upload screen and the Android share target.
// Seller route #/s/import/instagram (js/seller-shell.js mounts #ss2Import). The dealer picks up to 10 photos of
// a post they made, pastes the caption and (optionally) the post link. Photos are resized like Snap & Log
// (_ssCompress: 1600px JPEG, EXIF dropped) and saved through the Show Mode outbox (op 'ig_import'), so a weak
// signal never loses them: the photos go to card-captures/<uid>/imports/<import id>/<n>.jpg, then
// ig_import_upload() records the import (idempotent on the phone's id) and ig-import-now starts the reader
// (Phase 3); the cards then wait in the review list (Phase 5). Shared photos (Android, sw.js → IndexedDB 'cardshow-share') fill the
// screen in. Behind the same switch as Profile → Instagram listings (igEnabled, js/ig-listings.js).
// X stack sales Phase 3: the same screen has a "From X" choice (xsEnabled, js/x-stacks.js; route #/s/import/x): post
// link, post text, photos and the stack sale; saved through x_import_upload() instead (op 'ig_import' with x: true).
// Loaded after js/ig-listings.js.

const IGI_MAX_PHOTOS = 10;
const IGI_CAPTION_MAX = 2200;
const IGI_LINK_RE = /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9_./?=&%-]+$/;
const IGI_X_TEXT_MAX = 10000;
const IGI_X_LINK_RE = /^https:\/\/(www\.|mobile\.)?(x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status(es)?\/[0-9]{1,25}([/?#].*)?$/;
let _igiPresetNext = null;  // { from, event } from #/s/import/x?event=<slug>
let _igiSales = null;       // joined stack sales that aren't over, for the "From X" picker
let _igi = null;            // the form: { photos: [{id, blob, url}], caption, link, lwr, source, error }
let _igiServer = null;      // last ig_my_imports() answer, or { unavailable: true }
let _igiLoading = false;

function _igiEsc(s) { return typeof _igEsc === 'function' ? _igEsc(s) : String(s ?? ''); }
function _igiNew() { return { photos: [], caption: '', link: '', lwr: false, source: 'upload', error: '', from: _igiDefaultFrom(), event: '' }; }
function _igiIgOn() { return typeof igEnabled === 'function' && igEnabled(); }
function _igiXOn() { return typeof xsEnabled === 'function' && xsEnabled(); }
function _igiDefaultFrom() { return _igiIgOn() || !_igiXOn() ? 'instagram' : 'x'; }
// Called by the seller shell for #/s/import/x?event=<slug> (Home's live-sale card, Profile → Stack sales).
function igImportPreset(p) { _igiPresetNext = p || null; }
function igiSetFrom(from) {
  if (!_igi || (from === 'x' && !_igiXOn()) || (from === 'instagram' && !_igiIgOn())) return;
  _igi.from = from; _igi.error = '';
  if (from === 'x') _igiLoadSales();
  _igiDraw();
}
async function _igiLoadSales() {
  if (typeof db === 'undefined') return;
  try {
    const { data, error } = await db.rpc('my_stack_events');
    if (error) throw error;
    const now = Date.now();
    _igiSales = ((data && data.events) || []).filter(e => e.my_status === 'joined' && e.status === 'live'
      && new Date(e.ends_at).getTime() + (Number(e.grace_hours ?? 24) * 3600e3) > now);
    if (_igi && !_igi.event && _igiSales.length === 1) _igi.event = _igiSales[0].slug;
  } catch (_) { _igiSales = _igiSales || []; }
  _igiDraw();
}
function _igiLocalKey() { return 'igImports:' + (currentSeller || ''); }
// Asks the server to read a just-saved import now (otherwise the 10-minute sweep does). Best effort.
async function _igiKickReader(importId) {
  try {
    const { data } = await db.auth.getSession();
    const token = data && data.session && data.session.access_token;
    if (!token) return;
    await fetch('/.netlify/functions/ig-import-now', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ import_id: importId }) });
  } catch (_) { /* the sweep reads it */ }
}
function _igiLocal() { try { return JSON.parse(localStorage.getItem(_igiLocalKey()) || '[]'); } catch (_) { return []; } }
function _igiSetLocal(list) { try { localStorage.setItem(_igiLocalKey(), JSON.stringify(list.slice(0, 30))); } catch (_) {} }
function _igiLocalUpdate(id, patch) {
  const list = _igiLocal();
  const i = list.findIndex(x => x.id === id);
  if (i < 0) return;
  if (patch === null) list.splice(i, 1); else Object.assign(list[i], patch);
  _igiSetLocal(list);
}

// Entry points: the Sell / Add sheet, Inventory → Import / Export, the Marketplace page, the Feature guide.
function igImportOpen() {
  if (typeof _ss2On !== 'undefined' && _ss2On && typeof ss2Go === 'function') { ss2Go('import/instagram'); return; }
  showToast('Open the seller dashboard to add cards from an Instagram post.');
}
function igImportSyncEntry() {
  const on = _igiIgOn() || _igiXOn();
  const b = document.getElementById('qaIgImport');
  if (b) b.style.display = on ? '' : 'none';
  const m = document.getElementById('ss2MkIgBtn');
  if (m) m.style.display = on ? '' : 'none';
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', igImportSyncEntry); else igImportSyncEntry();

// Called by the seller shell when #/s/import/instagram opens.
async function igImportRender(sub) {
  igImportSyncEntry();
  if (!_igi) _igi = _igiNew();
  const pre = _igiPresetNext; _igiPresetNext = null;
  const want = (pre && pre.from) || (sub === 'x' ? 'x' : null);
  if (want === 'x' && _igiXOn()) _igi.from = 'x';
  else if (want === 'instagram' && _igiIgOn()) _igi.from = 'instagram';
  if (_igi.from === 'x' && !_igiXOn()) _igi.from = 'instagram';
  if (_igi.from === 'instagram' && !_igiIgOn() && _igiXOn()) _igi.from = 'x';
  if (pre && pre.event) _igi.event = String(pre.event).toLowerCase();
  if (_igi.from === 'x') _igiLoadSales();
  _igiDraw();
  await _igiTakeShared();
  _igiLoadServer();
}

async function _igiLoadServer() {
  if (_igiLoading || typeof db === 'undefined') return;
  _igiLoading = true;
  try {
    const { data, error } = await db.rpc('ig_my_imports', { p_limit: 20 });
    if (error) throw error;
    _igiServer = data && data.ok ? data : { unavailable: true };
  } catch (e) {
    const missing = /could not find the function|PGRST202/i.test(String(e && (e.message || e.code) || ''));
    _igiServer = missing ? { unavailable: true } : (_igiServer && !_igiServer.unavailable ? _igiServer : { offline: true });
  } finally { _igiLoading = false; }
  _igiDraw();
}

function _igiDraw() {
  const root = document.getElementById('igImportRoot');
  if (!root || !_igi) return;
  const f = _igi;
  const unavailable = _igiServer && _igiServer.unavailable;
  const lim = _igiServer && _igiServer.limits;
  const isX = f.from === 'x';
  const lwrOk = !isX && _igiServer && _igiServer.list_when_ready_available;
  const n = f.photos.length;
  const both = _igiIgOn() && _igiXOn();
  const sales = _igiSales || [];
  const fromToggle = both ? `<div class="igi-from" role="group" aria-label="Where you posted">
      <button type="button" class="igi-from-btn${isX ? '' : ' on'}" aria-pressed="${!isX}" onclick="igiSetFrom('instagram')">Instagram</button>
      <button type="button" class="igi-from-btn${isX ? ' on' : ''}" aria-pressed="${isX}" onclick="igiSetFrom('x')">X</button></div>` : '';
  const salePick = isX ? `<label class="igi-label" for="igiSale">Stack sale <span class="igi-muted">(optional)</span></label>
      ${sales.length ? `<select id="igiSale" class="igi-input" onchange="igiField('event', this.value)">
        <option value="">Not part of a sale</option>
        ${sales.map(e => `<option value="${_igiEsc(e.slug)}" ${f.event === e.slug ? 'selected' : ''}>${_igiEsc(e.name)} · #${_igiEsc((e.hashtags || [])[0] || e.slug)}</option>`).join('')}
      </select>` : `<div class="igi-muted igi-lim">${_igiSales ? 'You\'re not in a stack sale right now. Join one in Profile → X stack sales.' : 'Loading your stack sales…'}</div>`}` : '';
  const thumbs = f.photos.map((p, i) => `
    <div class="igi-thumb"><img src="${p.url}" alt="Photo ${i + 1}">
      <button type="button" class="igi-x" onclick="igiRemovePhoto('${p.id}')" aria-label="Remove photo ${i + 1}">✕</button></div>`).join('');
  root.innerHTML = `
    <div class="ss2-head">
      <h1 class="ss2-title">${isX ? 'Add cards from an X post' : 'Add cards from an Instagram post'}</h1>
      <p class="ss2-lede">${isX
        ? 'For a stack sale post CardShow didn\'t pick up. Pick the photos, paste the post\'s text and link. CardShow finds the cards and reads your prices, then you review them.'
        : 'Pick the photos from your post and paste its caption. CardShow finds the cards and reads your prices, then you review them before anything is listed.'}</p>
      ${fromToggle}
    </div>
    <div class="ss2-card igi-form">
      ${unavailable ? `<div class="igi-note">Adding cards from ${isX ? 'X' : 'Instagram'} posts is still being set up.</div>` : ''}
      <div class="igi-label">Photos <span class="igi-muted">(${n} of ${IGI_MAX_PHOTOS})</span></div>
      <div class="igi-thumbs">${thumbs}
        ${n < IGI_MAX_PHOTOS ? `<label class="igi-add" tabindex="0" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.querySelector('input').click()}">
          <input type="file" accept="image/*" multiple onchange="igiPickPhotos(this)" hidden>
          <span aria-hidden="true">＋</span><span>${n ? 'Add more' : 'Add photos'}</span></label>` : ''}
      </div>
      <label class="igi-label" for="igiCaption">${isX ? 'Post text' : 'Caption'}</label>
      <textarea id="igiCaption" class="igi-input" rows="5" maxlength="${isX ? IGI_X_TEXT_MAX : IGI_CAPTION_MAX}" oninput="igiField('caption', this.value)"
        placeholder="${isX ? 'Paste your post: prices, numbering, shipping (PWE / BMWT), OBO' : 'Paste your caption: prices, OBO, shipping, pickup at a show'}">${_igiEsc(f.caption)}</textarea>
      <label class="igi-label" for="igiLink">Post link <span class="igi-muted">(optional)</span></label>
      <input id="igiLink" class="igi-input" type="url" inputmode="url" autocomplete="off" value="${_igiEsc(f.link)}"
        placeholder="${isX ? 'https://x.com/you/status/…' : 'https://www.instagram.com/p/…'}" oninput="igiField('link', this.value)">
      ${salePick}
      <div class="igi-label">When the cards are ready</div>
      <label class="drop-pref-opt igi-opt"><input type="radio" name="igiLwr" ${f.lwr && !isX ? '' : 'checked'} onchange="igiField('lwr', false)">
        <span>Review before listing <span class="igi-muted">You check each card, then list them.</span></span></label>
      ${lwrOk ? `<label class="drop-pref-opt igi-opt"><input type="radio" name="igiLwr" ${f.lwr ? 'checked' : ''} onchange="igiField('lwr', true)">
        <span>List when ready <span class="igi-muted">Cards with a clear match and a price go live; the rest wait for you.</span></span></label>` : ''}
      ${f.error ? `<div class="igi-err" role="alert">${_igiEsc(f.error)}</div>` : ''}
      <button type="button" class="btn btn-primary igi-save" onclick="igiSave()" ${n && !unavailable && !f.busy ? '' : 'disabled'}>
        ${f.busy ? 'Saving…' : n ? `Add ${n} photo${n === 1 ? '' : 's'}` : 'Add photos first'}</button>
      ${lim ? `<div class="igi-muted igi-lim">Today: ${lim.images_today} of ${lim.daily_images} photos. Past that, imports are read the next day.</div>` : ''}
    </div>
    <div class="ss2-card igi-recent">
      <div class="ss2-card-title">Your recent imports</div>
      ${_igiRecentHTML()}
    </div>`;
}

function _igiStatusText(x) {
  if (x.status === 'local') return x.error ? `Not saved: ${x.error}` : 'Saved on this phone · uploads when there\'s a signal';
  if ((x.status === 'uploading' || x.status === 'received') && x.waiting_for_limit) return 'Daily limit reached, we\'ll finish tomorrow';
  const n = x.items && x.items.total;
  const ready = n ? `Ready to review · ${n} card${n === 1 ? '' : 's'}${x.items.pending < n ? ` (${n - x.items.pending} done)` : ''}` : 'Ready to review';
  return ({ uploading: 'Uploading', received: 'Waiting to be read', processing: 'Reading the cards', ready,
    failed: `Couldn't read it${x.error ? ': ' + x.error : ''}`, ignored: x.error || 'Skipped', done: 'Done' })[x.status] || x.status;
}
function _igiRecentHTML() {
  const local = _igiLocal();
  const server = (_igiServer && _igiServer.imports) || [];
  const ids = new Set(server.map(x => x.id));
  const rows = [...local.filter(x => !ids.has(x.id)), ...server];
  if (!rows.length) {
    return _igiServer && _igiServer.offline ? '<div class="ss2-row-meta">Can\'t load your imports without a signal.</div>'
      : '<div class="ss2-row-meta">Nothing yet. Imports from posts that tag @cardshow.io show up here too.</div>';
  }
  return rows.slice(0, 20).map(x => {
    const when = x.created_at ? new Date(x.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const onX = /^https:\/\/x\.com\//.test(x.permalink || '') || /^x_/.test(x.source || '');
    const from = x.source === 'ig_tag' ? 'Tagged post' : x.source === 'share' ? 'Shared' : x.source === 'mcp' ? 'From your assistant'
      : x.source === 'x_hashtag' ? `Stack sale post${x.post_label ? ' · ' + x.post_label : ''}` : x.source === 'x_thread' ? 'Stack sale thread'
      : onX ? 'From X' : 'Uploaded';
    const bad = x.status === 'failed' || (x.status === 'local' && x.error);
    return `<div class="igi-row${bad ? ' igi-row-bad' : ''}">
      <div class="igi-row-main"><span class="igi-row-status">${_igiEsc(_igiStatusText(x))}</span>
        <span class="igi-muted">${_igiEsc(from)} · ${x.image_count || 0} photo${x.image_count === 1 ? '' : 's'}${when ? ' · ' + _igiEsc(when) : ''}</span></div>
      ${x.caption_excerpt ? `<div class="igi-row-cap">${_igiEsc(x.caption_excerpt)}</div>` : ''}
      ${x.permalink ? `<a class="igi-link" href="${_igiEsc(x.permalink)}" target="_blank" rel="noopener">View on ${onX ? 'X' : 'Instagram'}</a>` : ''}
      ${x.status === 'ready' && x.items && x.items.pending ? `<button type="button" class="btn btn-ghost igr-btn" onclick="ss2Go('import/review')">Review the cards</button>` : ''}
    </div>`;
  }).join('');
}

function igiField(k, v) {
  if (!_igi) return;
  _igi[k] = v;
  if (_igi.error) { _igi.error = ''; const e = document.querySelector('#igImportRoot .igi-err'); if (e) e.remove(); }
}

async function igiPickPhotos(input) {
  const files = [...(input.files || [])].filter(f => /^image\//.test(f.type) || !f.type);
  input.value = '';
  _igiAddFiles(files);
}
function _igiAddFiles(files, keepError) {
  if (!_igi) _igi = _igiNew();
  const room = IGI_MAX_PHOTOS - _igi.photos.length;
  if (files.length > room) _igi.error = `A post can have up to ${IGI_MAX_PHOTOS} photos. The first ${Math.max(room, 0)} were added.`;
  else if (!keepError) _igi.error = '';
  for (const f of files.slice(0, Math.max(room, 0))) {
    _igi.photos.push({ id: (typeof _smUuid === 'function' ? _smUuid() : String(Math.random()).slice(2)), blob: f, url: URL.createObjectURL(f) });
  }
  _igiDraw();
}
function igiRemovePhoto(id) {
  const i = _igi.photos.findIndex(p => p.id === id);
  if (i < 0) return;
  URL.revokeObjectURL(_igi.photos[i].url);
  _igi.photos.splice(i, 1);
  _igiDraw();
}

// Photos and text shared to CardShow from another app (Android, sw.js). Used once, then deleted.
function _igiShareDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('no_indexeddb')); return; }
    const r = indexedDB.open('cardshow-share', 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('shares')) r.result.createObjectStore('shares'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function _igiTakeShared() {
  let rec = null;
  try {
    const d = await _igiShareDb();
    rec = await new Promise((resolve, reject) => {
      const tx = d.transaction('shares', 'readwrite');
      const st = tx.objectStore('shares');
      const g = st.get('latest');
      g.onsuccess = () => { if (g.result) st.delete('latest'); };
      tx.oncomplete = () => resolve(g.result || null);
      tx.onerror = () => reject(tx.error);
    });
    d.close();
  } catch (_) { return; }
  if (!rec || Date.now() - (rec.at || 0) > 86400000) return;
  const text = String(rec.text || '');
  const link = (text.match(/https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9_./?=&%-]+/) || [])[0] || '';
  _igi.source = 'share';
  if (!_igi.caption) _igi.caption = text.replace(link, '').trim().slice(0, IGI_CAPTION_MAX);
  if (!_igi.link && link) _igi.link = link;
  const files = (rec.files || []).filter(Boolean);
  _igiAddFiles(files, true);
  showToast(files.length ? `${files.length} shared photo${files.length === 1 ? '' : 's'} added. Check the caption, then save.` : 'Shared text added. Add the post\'s photos, then save.');
}

async function igiSave() {
  const f = _igi;
  if (!f || f.busy || !f.photos.length) return;
  const caption = String(f.caption || '').trim();
  const link = String(f.link || '').trim();
  const isX = f.from === 'x';
  if (isX) {
    if (caption.length > IGI_X_TEXT_MAX) { f.error = 'The post text is too long (10,000 characters at most).'; _igiDraw(); return; }
    if (link && !IGI_X_LINK_RE.test(link)) { f.error = 'The post link should look like https://x.com/you/status/…'; _igiDraw(); return; }
  } else {
    if (caption.length > IGI_CAPTION_MAX) { f.error = 'The caption is longer than Instagram allows (2,200 characters).'; _igiDraw(); return; }
    if (link && !IGI_LINK_RE.test(link)) { f.error = 'The post link should look like https://www.instagram.com/p/…'; _igiDraw(); return; }
  }
  const lim = _igiServer && _igiServer.limits;
  if (lim && lim.imports_today >= lim.daily_imports) { f.error = 'That\'s the most imports for today. Try again tomorrow.'; _igiDraw(); return; }
  f.busy = true; _igiDraw();
  const importId = typeof _smUuid === 'function' ? _smUuid() : crypto.randomUUID();
  const photos = [];
  for (let i = 0; i < f.photos.length; i++) {
    let blob = f.photos[i].blob;
    try { if (typeof _ssCompress === 'function') blob = await _ssCompress(blob); } catch (_) { /* send the original */ }
    photos.push({ idx: i, blob, type: blob.type || 'image/jpeg' });
  }
  const local = _igiLocal();
  local.unshift({ id: importId, status: 'local', source: f.source, image_count: photos.length,
    caption_excerpt: caption.replace(/\s+/g, ' ').slice(0, 140), permalink: link || null, created_at: new Date().toISOString() });
  _igiSetLocal(local);
  const op = { type: 'ig_import', importId, source: f.source, caption, link, lwr: !isX && !!f.lwr, photos, uploaded: [] };
  if (isX) { op.x = true; op.event = f.event || null; }
  f.photos.forEach(p => URL.revokeObjectURL(p.url));
  _igi = _igiNew();
  if (isX) { _igi.from = 'x'; _igi.event = f.event || ''; }
  _igiDraw();
  showToast('Saved. CardShow will read the cards and put them in your review list.');
  if (typeof smEnqueue === 'function') await smEnqueue(op); else await igRunOp(op);
}

// Outbox op 'ig_import' (dispatched from _smRunOp in js/show-mode.js). Returns 'done' or 'retry'.
async function igRunOp(op) {
  const { data: sess } = await db.auth.getSession();
  const uid = sess && sess.session && sess.session.user && sess.session.user.id;
  if (!uid) return 'retry';
  const failNow = (msg) => { _igiLocalUpdate(op.importId, { error: msg }); _igiDraw(); showToast(`Couldn't save your ${op.x ? 'X' : 'Instagram'} import: ${msg}`); return 'done'; };
  const ext = t => (t === 'image/png' ? 'png' : t === 'image/webp' ? 'webp' : 'jpg');
  const images = op.photos.map(p => ({ idx: p.idx, path: `${uid}/imports/${op.importId}/${p.idx}.${ext(p.type)}` }));
  for (const p of op.photos) {
    if ((op.uploaded || []).includes(p.idx)) continue;
    const path = images.find(x => x.idx === p.idx).path;
    const res = await db.storage.from('card-captures').upload(path, p.blob, { contentType: p.type, upsert: true });
    if (res.error) {
      if (typeof _smIsNetworkError === 'function' ? _smIsNetworkError(res) : !navigator.onLine) return 'retry';
      return failNow('a photo was refused. Try again with JPEG photos.');
    }
    op.uploaded = [...(op.uploaded || []), p.idx];
    if (op.seq != null && typeof smStore !== 'undefined') { try { await smStore.put('outbox', op); } catch (_) {} }
  }
  const res = op.x
    ? await db.rpc('x_import_upload', { p_import_id: op.importId, p_caption: op.caption || null,
        p_permalink: op.link || null, p_images: images, p_event_slug: op.event || null })
    : await db.rpc('ig_import_upload', { p_import_id: op.importId, p_source: op.source, p_caption: op.caption || null,
        p_permalink: op.link || null, p_images: images, p_list_when_ready: !!op.lwr });
  if (res.error) {
    if (typeof _smIsNetworkError === 'function' && _smIsNetworkError(res)) return 'retry';
    if (typeof _smIsMissingFunction === 'function' && _smIsMissingFunction(res)) return failNow('this is still being set up.');
    return failNow('something went wrong. Try again.');
  }
  const d = res.data || {};
  if (d.error) {
    const msg = ({ too_many_imports: 'that\'s the most imports for today.', too_many_photos: 'too many photos.',
      bad_link: op.x ? 'the post link isn\'t an X post link.' : 'the post link isn\'t an Instagram link.', caption_too_long: 'the caption is too long.',
      already_imported: 'that post is already in CardShow.', not_joined: 'you\'re not in that stack sale.',
      sale_over: 'that stack sale is over.', sale_not_found: 'that stack sale wasn\'t found.',
      photo_missing: 'a photo didn\'t arrive.', not_a_seller: 'only seller accounts can import posts.' })[d.error] || 'something went wrong.';
    return failNow(msg);
  }
  _igiLocalUpdate(op.importId, null);
  _igiKickReader(op.importId);
  if (d.import && d.import.waiting_for_limit) showToast('Daily limit reached, we\'ll finish tomorrow.');
  if (document.getElementById('igImportRoot')) _igiLoadServer();
  return 'done';
}
