// Dealer storefront (getcardshow.com/d/<handle>): the seller's own page of listed cards.
// - Profile → "Your storefront": a short bio (200 characters) and a logo, saved on the sellers row
//   (store_bio, store_logo_path; migration 20261226120000_dealer_storefront.sql). The logo goes to the
//   public store-logos bucket in the seller's own folder (<auth uid>/logo-<time>.jpg|png).
// - Marketplace page (seller shell): "Your storefront" card with the link, Copy, Share, Open and a QR code.
// Before the migration runs, the Profile section says it's being set up; the link card still works.
// See CLAUDE.md "Dealer storefront".

const SF_BIO_MAX = 200;
const SF_LOGO_MAX_PX = 600;
let _sfState = null;          // { bio, logoPath } loaded for the signed-in seller, or { unavailable: true }
let _sfLoading = null;
let _sfUploading = false;

function sfStoreUrl(handle) {
  const h = handle || (typeof currentSeller !== 'undefined' ? currentSeller : '');
  if (!h) return '';
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  return (local ? location.origin : 'https://getcardshow.com') + '/d/' + encodeURIComponent(h);
}

function _sfEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function sfLogoUrl(path) {
  if (!path || typeof db === 'undefined') return '';
  try { return db.storage.from('store-logos').getPublicUrl(path).data.publicUrl; } catch (e) { return ''; }
}

function sfReset() { _sfState = null; _sfLoading = null; _sfUploading = false; }

// Loads the seller's bio and logo once per sign-in.
function sfLoad(force) {
  if (typeof db === 'undefined' || typeof currentSeller === 'undefined' || !currentSeller) return Promise.resolve(null);
  if (_sfState && !force) return Promise.resolve(_sfState);
  if (_sfLoading && !force) return _sfLoading;
  const handle = currentSeller;
  _sfLoading = db.from('sellers').select('store_bio, store_logo_path').eq('handle', handle).maybeSingle()
    .then(({ data, error }) => {
      if (handle !== currentSeller) return null;
      if (error) {
        console.warn('[storefront] load:', error.message);
        _sfState = /store_bio|store_logo_path|42703|PGRST204/.test(String(error.message) + error.code) ? { unavailable: true } : null;
      } else {
        _sfState = { bio: (data && data.store_bio) || '', logoPath: (data && data.store_logo_path) || '' };
      }
      return _sfState;
    })
    .catch(e => { console.warn('[storefront] load failed', e); return null; })
    .finally(() => { _sfLoading = null; });
  return _sfLoading;
}

// ── Profile section ──
function _sfSection() {
  let sec = document.getElementById('sfProfileSection');
  if (sec) return sec;
  const anchor = document.getElementById('prof_ig');
  const field = anchor && anchor.closest('.profile-body > div');
  if (!field) return null;
  sec = document.createElement('div');
  sec.id = 'sfProfileSection';
  field.insertAdjacentElement('afterend', sec);
  return sec;
}

function sfOpenInProfile() {
  const sec = _sfSection();
  if (!sec) return;
  _sfRenderProfile();
  sfLoad(true).then(_sfRenderProfile);
}

function _sfRenderProfile() {
  const sec = _sfSection();
  if (!sec) return;
  const url = sfStoreUrl();
  const st = _sfState;
  const head = `<div class="profile-field-label">Your storefront</div>
    <div class="profile-field-hint">Buyers see your listed cards at <a href="${_sfEsc(url)}" target="_blank" rel="noopener" class="sf-link">${_sfEsc(url.replace(/^https?:\/\//, ''))}</a></div>`;
  if (st && st.unavailable) { sec.innerHTML = head + '<div class="profile-field-hint">Bio and logo are being set up.</div>'; return; }
  const bio = document.getElementById('sf_bio');
  const typed = bio ? bio.value : null;        // keep what's typed across a re-render
  const logo = st && st.logoPath ? sfLogoUrl(st.logoPath) : '';
  sec.innerHTML = head + `
    <label class="sf-label" for="sf_bio">Short bio</label>
    <textarea class="profile-input sf-bio" id="sf_bio" maxlength="${SF_BIO_MAX}" rows="3"
      placeholder="e.g. Vintage baseball and Pokemon slabs. Shipping daily, pickup at shows in NorCal."
      oninput="sfBioCount()">${_sfEsc(typed != null ? typed : (st ? st.bio : ''))}</textarea>
    <div class="profile-field-hint sf-count" id="sf_bio_count"></div>
    <div class="sf-label">Logo</div>
    <div class="sf-logo-row">
      <div class="sf-logo-box">${logo ? `<img src="${_sfEsc(logo)}" alt="Your storefront logo" id="sf_logo_img">` : '<span>No logo</span>'}</div>
      <div class="sf-logo-acts">
        <button type="button" class="btn btn-ghost sf-btn" onclick="document.getElementById('sf_logo_input').click()"${_sfUploading || !st ? ' disabled' : ''}>${_sfUploading ? 'Uploading…' : logo ? 'Replace logo' : 'Add a logo'}</button>
        ${logo ? `<button type="button" class="btn btn-ghost sf-btn" onclick="sfRemoveLogo()"${_sfUploading ? ' disabled' : ''}>Remove</button>` : ''}
        <input type="file" id="sf_logo_input" accept="image/*" style="display:none" onchange="sfLogoPicked(this)">
      </div>
    </div>
    <div class="profile-field-hint">Shown at the top of your storefront. Square or wide images work best.</div>`;
  sfBioCount();
}

function sfBioCount() {
  const bio = document.getElementById('sf_bio');
  const out = document.getElementById('sf_bio_count');
  if (!bio || !out) return;
  const left = SF_BIO_MAX - bio.value.length;
  out.textContent = left + ' characters left';
}

// Called from saveProfile(): saves the bio when it changed.
function sfSaveBio() {
  const bio = document.getElementById('sf_bio');
  if (!bio || !_sfState || _sfState.unavailable || typeof db === 'undefined') return;
  const v = bio.value.replace(/\s+/g, ' ').trim().slice(0, SF_BIO_MAX);
  if (v === (_sfState.bio || '')) return;
  const handle = currentSeller;
  db.from('sellers').update({ store_bio: v || null }).eq('handle', handle).select('handle')
    .then(({ data, error }) => {
      if (error || !data || !data.length) {
        console.warn('[storefront] bio save failed', error && error.message);
        showToast('⚠ Storefront bio didn’t save. Try again.', '#ef4444');
        return;
      }
      if (_sfState) _sfState.bio = v;
    });
}

async function _sfUid() {
  try { const { data } = await db.auth.getSession(); return data && data.session && data.session.user && data.session.user.id; }
  catch (e) { return null; }
}

// Resizes the picked image (longest side 600px). PNG stays PNG (logos often have transparency).
function _sfResize(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, SF_LOGO_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const ctx = c.getContext('2d');
      const png = /png|webp|gif/i.test(file.type);
      if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? resolve({ blob: b, ext: png ? 'png' : 'jpg', type: png ? 'image/png' : 'image/jpeg' }) : reject(new Error('encode')),
        png ? 'image/png' : 'image/jpeg', 0.88);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

async function sfLogoPicked(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file || _sfUploading || !_sfState || _sfState.unavailable) return;
  _sfUploading = true; _sfRenderProfile();
  try {
    let pic;
    try { pic = await _sfResize(file); }
    catch (e) { showToast('That image couldn’t be opened. Try a JPG or PNG.', '#ef4444'); return; }
    const uid = await _sfUid();
    if (!uid) { showToast('Sign in again to add a logo', '#ef4444'); return; }
    const path = `${uid}/logo-${Date.now()}.${pic.ext}`;
    const up = await db.storage.from('store-logos').upload(path, pic.blob, { contentType: pic.type, upsert: false, cacheControl: '31536000' });
    if (up.error) { console.warn('[storefront] upload', up.error.message); showToast('⚠ Logo didn’t upload: ' + up.error.message, '#ef4444'); return; }
    const old = _sfState.logoPath;
    const { data, error } = await db.from('sellers').update({ store_logo_path: path }).eq('handle', currentSeller).select('handle');
    if (error || !data || !data.length) {
      db.storage.from('store-logos').remove([path]).catch(() => {});
      showToast('⚠ Logo didn’t save. Try again.', '#ef4444');
      return;
    }
    _sfState.logoPath = path;
    if (old && old !== path) db.storage.from('store-logos').remove([old]).catch(() => {});
    showToast('✓ Logo added to your storefront');
  } finally {
    _sfUploading = false; _sfRenderProfile();
    if (typeof ss2RenderStorefront === 'function') ss2RenderStorefront();
  }
}

async function sfRemoveLogo() {
  if (!_sfState || !_sfState.logoPath || _sfUploading) return;
  const old = _sfState.logoPath;
  const { data, error } = await db.from('sellers').update({ store_logo_path: null }).eq('handle', currentSeller).select('handle');
  if (error || !data || !data.length) { showToast('⚠ Couldn’t remove the logo. Try again.', '#ef4444'); return; }
  _sfState.logoPath = '';
  db.storage.from('store-logos').remove([old]).catch(() => {});
  _sfRenderProfile();
  showToast('Logo removed');
}

// ── Marketplace page card ──
function sfStorefrontCardHTML() {
  const url = sfStoreUrl();
  if (!url) return '';
  const listed = (typeof inventory !== 'undefined' ? inventory : [])
    .filter(c => c.ListingStatus === 'active' || c.ListingStatus === 'reserved').length;
  return `
    <div class="ss2-mk-box-head"><b>Your storefront</b><span class="ss2-row-meta">${listed} ${listed === 1 ? 'card' : 'cards'} for sale</span></div>
    <p class="ss2-row-meta ss2-mk-p">One link to every card you have listed. Put it in your Instagram bio, send it to buyers, or print the QR code for your table.</p>
    <div class="sf-url" id="sfStoreUrl">${_sfEsc(url.replace(/^https?:\/\//, ''))}</div>
    <div class="ss2-mk-acts sf-acts">
      <button type="button" class="btn btn-primary ss2-cta" onclick="sfCopyLink()">Copy link</button>
      ${navigator.share ? '<button type="button" class="btn btn-ghost ss2-cta" onclick="sfShareLink()">Share</button>' : ''}
      <a class="btn btn-ghost ss2-cta" href="${_sfEsc(url)}" target="_blank" rel="noopener">Open</a>
      <button type="button" class="btn btn-ghost ss2-cta" onclick="sfDownloadQr()">QR code</button>
      <button type="button" class="btn btn-ghost ss2-cta" onclick="openProfile()">Bio &amp; logo</button>
    </div>
    ${listed ? '' : '<p class="ss2-row-meta ss2-mk-p">Nothing is listed yet, so buyers will see an empty page. List cards above first.</p>'}`;
}

function sfCopyLink() {
  const url = sfStoreUrl();
  const done = () => showToast('✓ Storefront link copied');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(done).catch(() => { if (typeof showUrlPrompt === 'function') showUrlPrompt(url); });
  } else if (typeof showUrlPrompt === 'function') showUrlPrompt(url);
}

function sfShareLink() {
  const url = sfStoreUrl();
  const p = typeof getProfile === 'function' ? getProfile(currentSeller) : {};
  navigator.share({ title: `${p.displayName || currentSeller}'s cards on CardShow`, text: 'Cards I have for sale:', url }).catch(() => {});
}

// Draws the storefront link as a QR code (same library and branded PNG as the table QR).
function sfDownloadQr() {
  const url = sfStoreUrl();
  if (typeof loadQRLib !== 'function' || typeof _downloadBrandedQrPng !== 'function') { sfCopyLink(); return; }
  loadQRLib(() => {
    try {
      const holder = document.createElement('div');
      holder.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(holder);
      new QRCode(holder, { text: url, width: 480, height: 480, correctLevel: QRCode.CorrectLevel.M });
      const qr = holder.querySelector('canvas');
      const out = document.createElement('canvas');
      out.width = 520; out.height = 520;
      const ctx = out.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 520, 520);
      if (qr) ctx.drawImage(qr, 20, 20, 480, 480);
      holder.remove();
      _downloadBrandedQrPng(out, `cardshow-storefront-${currentSeller}.png`);
    } catch (e) {
      console.warn('[storefront] QR', e);
      showToast('QR code didn’t load. Reload the page to try again.', '#ef4444');
    }
  }, () => showToast('QR code didn’t load. Reload the page to try again.', '#ef4444'));
}
