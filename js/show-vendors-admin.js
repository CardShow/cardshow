// ── SHOW VENDORS (platform owner) ──────────────────────────────────────────────────────────────────────────────
// "🏷 Show vendors" admin tab: add an organizer's vendor announcement (a post link, or the caption + screenshots),
// review what was read (the show, each vendor, categories) and publish the vendor list to the show page.
// Server: netlify/functions/show-vendors-api.js (intake, read again) and the database functions in
// 20261228120000_show_vendors.sql (list, publish, ignore, remove, hide; platform owner only).
// Loaded after js/ig-pilot-admin.js. Uses app.html globals: db, showToast, _escHtml, _scanCardCompressImage,
// switchAdminTab, openDirEdit. See "Show vendor directory" in CLAUDE.md.

const SVA_CATS = [['sports', 'Sports'], ['tcg', 'Pokémon & TCG'], ['other', 'Other']];
let _svaData = null;          // show_vendors_admin_list()
let _svaShows = null;         // shows to pick from (id, name, dates, city, state)
let _svaDrafts = {};          // post id → edited vendor rows / picked show
let _svaPoll = null;
let _svaPollUntil = 0;
let _svaBusy = false;
let _svaOrgs = null;          // show_vendors_organizers() (Phase 2), null = not loaded, false = not set up
let _svaOrgsOpen = false;

function svaReset() {
  _svaData = null; _svaShows = null; _svaDrafts = {}; _svaOrgs = null; _svaOrgsOpen = false;
  if (_svaPoll) { clearTimeout(_svaPoll); _svaPoll = null; }
}

const svaEsc = s => (typeof _escHtml === 'function' ? _escHtml(String(s ?? '')) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
function svaDate(d, withYear) {
  if (!d) return '';
  const t = new Date(String(d).length === 10 ? d + 'T12:00:00' : d);
  return t.toLocaleDateString([], withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' });
}
function svaRange(a, b) {
  if (!a) return 'no dates';
  if (!b || a === b) return svaDate(a, true);
  return svaDate(a) + ' – ' + svaDate(b, true);
}

async function svaApi(action, payload = {}) {
  const { data } = await db.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error('Sign in again');
  const res = await fetch('/.netlify/functions/show-vendors-api', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ action, ...payload }),
  });
  let body = {};
  try { body = await res.json(); } catch { /* empty */ }
  if (!res.ok || body.error) {
    const msg = { disabled: 'Show vendors is switched off on this site (SHOW_VENDORS_ENABLED).', bad_link: 'That isn\'t an Instagram post link.',
      bad_organizer: 'Enter the organizer\'s Instagram handle.', link_required: 'Add a post link, or the caption and screenshots.',
      nothing_to_read: 'Add the caption or at least one screenshot.', platform_owner_only: 'Only the platform owner can do this.',
      not_rereadable: 'This post was already published.' }[body.error];
    throw new Error(msg || body.error || ('Request failed (' + res.status + ')'));
  }
  return body;
}

async function svaRpc(fn, args) {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw error;
  if (data && data.error) throw new Error({ platform_owner_only: 'Only the platform owner can do this.', show_not_found: 'Pick a show first.',
    not_read_yet: 'This post is still being read.' }[data.error] || data.error);
  return data;
}

// ── Loading ───────────────────────────────────────────────────────────────────────────────────────────────────
async function svaLoad() {
  const box = document.getElementById('svaBody');
  if (!box) return;
  if (!_svaData) box.innerHTML = '<div class="dir-empty">Loading…</div>';
  try {
    _svaData = await svaRpc('show_vendors_admin_list', { p_limit: 60 });
  } catch (e) {
    const missing = /show_vendors_admin_list|PGRST202|does not exist/i.test(e?.message || '') || e?.code === 'PGRST202';
    box.innerHTML = '<div class="dir-empty">' + (missing ? 'Show vendors is being set up (run the show_vendors migration).'
      : 'Couldn\'t load: ' + svaEsc(e.message || e)) + '</div>';
    return;
  }
  if (!_svaShows) await svaLoadShows();
  await svaLoadOrgs();
  svaRender();
  svaSchedulePoll();
}

async function svaLoadShows() {
  try {
    // Only shows that aren't over yet: organizers announce vendors before a show.
    const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const { data } = await db.from('shows').select('id, name, start_date, end_date, city, state')
      .gte('start_date', from).order('start_date', { ascending: true }).limit(1000);
    _svaShows = (data || []).filter(s => (s.end_date || s.start_date) >= today);
  } catch (_) { _svaShows = []; }
}

function svaSchedulePoll() {
  if (_svaPoll) { clearTimeout(_svaPoll); _svaPoll = null; }
  const reading = (_svaData?.posts || []).some(p => p.status === 'new' || p.status === 'parsing');
  if (!reading || Date.now() > _svaPollUntil) return;
  _svaPoll = setTimeout(() => {
    const panel = document.getElementById('showVendorsPanel');
    if (panel && panel.style.display !== 'none') svaLoad();
  }, 4000);
}

// ── Adding a post ─────────────────────────────────────────────────────────────────────────────────────────────
function svaToggleManual() {
  const box = document.getElementById('svaManual');
  if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
}

function svaFilesChanged(input) {
  const n = input.files ? input.files.length : 0;
  const note = document.getElementById('svaFilesNote');
  if (note) note.textContent = n ? n + ' screenshot' + (n === 1 ? '' : 's') + (n > 10 ? ' (only the first 10 are used)' : '') : '';
}

async function svaSubmit() {
  if (_svaBusy) return;
  const organizer = (document.getElementById('svaOrganizer').value || '').trim();
  const link = (document.getElementById('svaLink').value || '').trim();
  const caption = (document.getElementById('svaCaption').value || '').trim();
  const posted = document.getElementById('svaPosted').value || null;
  const files = Array.from(document.getElementById('svaFiles').files || []).slice(0, 10);
  const err = document.getElementById('svaAddError');
  err.textContent = '';
  if (!organizer) { err.textContent = 'Enter the organizer\'s Instagram handle.'; return; }
  if (!link && !caption && !files.length) { err.textContent = 'Add a post link, or the caption and screenshots.'; return; }
  _svaBusy = true;
  const btn = document.getElementById('svaSubmitBtn');
  btn.disabled = true; btn.textContent = files.length ? 'Uploading…' : 'Adding…';
  try {
    const id = crypto.randomUUID();
    const paths = [];
    for (let i = 0; i < files.length; i++) {
      const b64 = await _scanCardCompressImage(files[i]);
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const path = id + '/' + i + '.jpg';
      const { error } = await db.storage.from('show-vendor-posts').upload(path, new Blob([bytes], { type: 'image/jpeg' }),
        { contentType: 'image/jpeg', upsert: true });
      if (error) throw new Error('Upload failed: ' + error.message);
      paths.push(path);
    }
    const r = await svaApi('intake', { post: { id, organizer, permalink: link || null, caption: caption || null,
      posted_at: posted ? posted + 'T12:00:00' : null, image_paths: paths } });
    if (r.reopened) showToast('You ignored that post before. Reading it again…', 'var(--accent)');
    else if (r.duplicate) showToast('That post was already added', 'var(--accent)');
    else showToast(r.reading ? 'Reading the post… it shows up below in a minute' : 'Added. Use Read again if it doesn\'t start', 'var(--accent)');
    ['svaLink', 'svaCaption', 'svaPosted'].forEach(k => { document.getElementById(k).value = ''; });
    document.getElementById('svaFiles').value = ''; svaFilesChanged(document.getElementById('svaFiles'));
    _svaPollUntil = Date.now() + 3 * 60 * 1000;
    await svaLoad();
  } catch (e) {
    err.textContent = e.message || String(e);
  } finally {
    _svaBusy = false; btn.disabled = false; btn.textContent = 'Read this post';
  }
}

async function svaReread(postId) {
  try {
    delete _svaDrafts[postId];
    await svaApi('reread', { post_id: postId });
    _svaPollUntil = Date.now() + 3 * 60 * 1000;
    showToast('Reading it again…', 'var(--accent)');
    await svaLoad();
  } catch (e) { showToast(e.message || String(e), 'var(--danger, #ef4444)'); }
}

async function svaIgnore(postId) {
  try {
    await svaRpc('show_vendors_ignore', { p_post: postId });
    delete _svaDrafts[postId];
    showToast('Ignored', 'var(--accent)');
    await svaLoad();
  } catch (e) { showToast(e.message || String(e), 'var(--danger, #ef4444)'); }
}

// ── Review drafts ─────────────────────────────────────────────────────────────────────────────────────────────
function svaDraft(post) {
  if (_svaDrafts[post.id]) return _svaDrafts[post.id];
  const parsed = post.parsed || {};
  const d = {
    showId: parsed.match?.show_id || post.matched_show_id || '',
    vendors: (parsed.vendors || []).map(v => ({
      auto: !!(parsed.auto && (parsed.auto.published || []).includes(v.handle)),
      include: !v.suppressed && !(parsed.auto && (parsed.auto.published || []).includes(v.handle))
        && (v.suggested_status === 'confirmed' || !!v.handle),
      handle: v.handle || '', name: v.display_name || v.name || '',
      categories: Array.isArray(v.categories) ? v.categories.slice() : [],
      status: v.suggested_status || 'likely', evidence: v.evidence || 'caption', found: !!v.found, checked: !!v.checked,
      suppressed: !!v.suppressed, bio: v.bio || '', website: v.website || '', is_professional: v.is_professional ?? null,
      ig_user_id: v.ig_user_id || null, category_confidence: v.category_confidence ?? null, from_cache: !!v.from_cache,
    })),
  };
  _svaDrafts[post.id] = d;
  return d;
}

function svaSetField(postId, idx, key, value) {
  const d = _svaDrafts[postId];
  if (!d || !d.vendors[idx]) return;
  d.vendors[idx][key] = value;
  if (key === 'handle') d.vendors[idx].found = false;   // a typed handle hasn't been looked up
  svaUpdatePublishBtn(postId);
}
function svaToggleCat(postId, idx, cat, btn) {
  const v = _svaDrafts[postId]?.vendors[idx];
  if (!v) return;
  v.categories = v.categories.includes(cat) ? v.categories.filter(c => c !== cat) : v.categories.concat(cat);
  btn.classList.toggle('on', v.categories.includes(cat));
  btn.setAttribute('aria-pressed', v.categories.includes(cat) ? 'true' : 'false');
}
function svaAddVendor(postId) {
  const d = _svaDrafts[postId];
  if (!d) return;
  d.vendors.push({ include: true, handle: '', name: '', categories: [], status: 'confirmed', evidence: 'manual', found: false });
  svaRender();
  const inputs = document.querySelectorAll(`[data-sva-post="${postId}"] .sva-handle`);
  if (inputs.length) inputs[inputs.length - 1].focus();
}
function svaPickShow(postId, value) {
  const d = _svaDrafts[postId];
  if (d) d.showId = value;
  svaUpdatePublishBtn(postId);
}
function svaUpdatePublishBtn(postId) {
  const d = _svaDrafts[postId];
  const btn = document.getElementById('svaPub-' + postId);
  if (!d || !btn) return;
  const n = d.vendors.filter(v => v.include && v.handle.trim()).length;
  const confirmed = d.vendors.filter(v => v.include && v.handle.trim() && v.status === 'confirmed').length;
  btn.textContent = n ? `Publish ${n} vendor${n === 1 ? '' : 's'}` + (confirmed < n ? ` (${confirmed} public)` : '') : 'Publish';
  btn.disabled = !n || !d.showId;
}

async function svaPublish(postId) {
  const d = _svaDrafts[postId];
  if (!d) return;
  if (!d.showId) { showToast('Pick the show first', 'var(--danger, #ef4444)'); return; }
  const rows = d.vendors.filter(v => v.include);
  const missing = rows.filter(v => !v.handle.trim());
  if (missing.length) { showToast('Add the Instagram handle for ' + (missing[0].name || 'every vendor') + ', or untick it', 'var(--danger, #ef4444)'); return; }
  const vendors = rows.map(v => ({ username: v.handle.trim(), display_name: v.name || null, categories: v.categories,
    category_confidence: v.category_confidence, status: v.status, evidence: v.evidence, bio: v.bio || null,
    website: v.website || null, is_professional: v.is_professional, ig_user_id: v.ig_user_id }));
  const btn = document.getElementById('svaPub-' + postId);
  if (btn) { btn.disabled = true; btn.textContent = 'Publishing…'; }
  try {
    const r = await svaRpc('show_vendors_publish', { p_post: postId, p_show: d.showId, p_vendors: vendors });
    const skipped = (r.skipped || []).length;
    showToast(`Published · ${r.added} added, ${r.updated} updated` + (skipped ? `, ${skipped} skipped (removed or hidden)` : ''), 'var(--accent)');
    delete _svaDrafts[postId];
    const post = (_svaData?.posts || []).find(p => p.id === postId);
    if (post && post.image_paths && post.image_paths.length) {
      db.storage.from('show-vendor-posts').remove(post.image_paths).catch(() => {});
    }
    await svaLoad();
  } catch (e) {
    showToast(e.message || String(e), 'var(--danger, #ef4444)');
    svaUpdatePublishBtn(postId);
  }
}

// ── Published lists: remove / restore / hide everywhere ──────────────────────────────────────────────────────
async function svaSetVendor(id, action) {
  try {
    await svaRpc('show_vendors_set', { p_id: id, p_action: action });
    showToast({ remove: 'Removed from this show', restore: 'Back on the list', confirm: 'Now public', likely: 'Hidden until confirmed' }[action], 'var(--accent)');
    await svaLoad();
  } catch (e) { showToast(e.message || String(e), 'var(--danger, #ef4444)'); }
}
async function svaHideVendor(vendorId, hide) {
  if (hide && !confirm('Hide this vendor from every show\'s list? Later posts won\'t bring them back.')) return;
  try {
    await svaRpc('show_vendors_suppress_vendor', { p_vendor: vendorId, p_suppress: hide });
    showToast(hide ? 'Hidden everywhere' : 'Shown again', 'var(--accent)');
    await svaLoad();
  } catch (e) { showToast(e.message || String(e), 'var(--danger, #ef4444)'); }
}

// ── Phase 2: organizer accounts the collector checks every 4 hours ────────────────────────────────────────────
async function svaLoadOrgs() {
  try {
    const { data, error } = await db.rpc('show_vendors_organizers');
    if (error) throw error;
    _svaOrgs = data && !data.error ? data : false;
  } catch (_) { _svaOrgs = false; }
}

function svaAgo(ts) {
  if (!ts) return 'never';
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  if (m < 48 * 60) return Math.round(m / 60) + ' h ago';
  return svaDate(ts, true);
}

function svaRenderOrgs() {
  const box = document.getElementById('svaOrgs');
  if (!box) return;
  if (_svaOrgs === null) { box.innerHTML = ''; return; }
  if (_svaOrgs === false) {
    box.innerHTML = '<div class="si-card sva-muted">Automatic collection is being set up (run the show_vendors_collect migration).</div>';
    return;
  }
  const orgs = _svaOrgs.organizers || [];
  const active = orgs.filter(o => o.active).length;
  const run = _svaOrgs.last_run;
  let runText = 'The collector hasn\'t run yet. It runs every 4 hours once SHOW_VENDORS_AUTO_COLLECT=true.';
  if (run) {
    let d = {}; try { d = JSON.parse(run.detail || '{}'); } catch (_) { /* text */ }
    runText = `Last run ${svaAgo(run.created_at)}: ` + (run.status === 'ok'
      ? `${d.organizers ?? 0} organizers checked, ${d.stored ?? 0} new posts, ${d.meta_calls ?? 0} Instagram calls`
      : `stopped (${svaEsc(run.status)})`) + '.';
  }
  const auto = _svaOrgs.auto || { vendors: 0, removed: 0 };
  const gate = auto.vendors ? `${auto.vendors} vendors published automatically, ${auto.removed} later removed`
    + ` (${Math.round(100 * auto.removed / auto.vendors)}%; the goal is under 10%).` : 'No vendors published automatically yet.';
  const rows = orgs.map(o => `<div class="sva-listrow">
      <div><strong>@${svaEsc(o.username)}</strong>${o.display_name ? ' <span class="sva-muted">' + svaEsc(o.display_name) + '</span>' : ''}
        ${o.active ? '' : ' <span class="si-chip">Paused</span>'}
        <div class="sva-muted">Checked ${svaEsc(svaAgo(o.last_checked_at))} · ${o.collected} found automatically · ${o.published} published${o.auto_published ? ' (' + o.auto_published + ' automatically)' : ''}${o.to_review ? ' · ' + o.to_review + ' to review' : ''}</div>
        ${o.last_error ? `<div class="sva-err">${svaEsc(o.last_error)}</div>` : ''}</div>
      <div class="sva-listacts"><button class="btn btn-ghost sva-small" onclick="svaSetOrg('${svaEsc(o.username)}', ${!o.active})">${o.active ? 'Pause' : 'Check again'}</button></div>
    </div>`).join('');
  box.innerHTML = `<details class="si-card sva-orgs" ${_svaOrgsOpen ? 'open' : ''} ontoggle="_svaOrgsOpen = this.open">
    <summary><strong>Organizers checked automatically</strong> <span class="sva-muted">· ${active} active</span></summary>
    <div class="sva-muted" style="margin:0.4rem 0">${runText} ${gate}</div>
    <div class="sva-muted">The collector reads the newest 12 posts of each organizer. A post is published on its own only when it is
      clearly a vendor announcement, the show matched, and the vendor's handle is in the caption and found on Instagram. Everything else
      shows up below to review. The organizer must be a business or creator account.</div>
    <div class="sva-org-add"><input class="show-input" id="svaOrgNew" placeholder="Organizer's Instagram, e.g. socalcardcon" autocomplete="off" autocapitalize="none"
        aria-label="Organizer's Instagram" onkeydown="if (event.key === 'Enter') svaAddOrg()">
      <button class="btn btn-primary" style="width:auto" onclick="svaAddOrg()">Add organizer</button></div>
    <div class="sva-err" id="svaOrgError" role="alert"></div>
    ${rows || '<div class="dir-empty">No organizers yet. Add one above, or add a post (its organizer is added too).</div>'}
  </details>`;
}

async function svaSetOrg(username, active) {
  try {
    const r = await svaRpc('show_vendors_set_organizer', { p_username: username, p_active: active });
    if (r && r.error === 'bad_organizer') throw new Error('That isn\'t an Instagram handle.');
    showToast(active ? '@' + r.username + ' will be checked on the next run' : 'Paused @' + r.username, 'var(--accent)');
    await svaLoadOrgs(); svaRenderOrgs();
    return true;
  } catch (e) {
    const err = document.getElementById('svaOrgError');
    if (err) err.textContent = /bad_organizer/.test(e.message) ? 'That isn\'t an Instagram handle.' : (e.message || String(e));
    return false;
  }
}
async function svaAddOrg() {
  const input = document.getElementById('svaOrgNew');
  const v = (input && input.value || '').trim();
  const err = document.getElementById('svaOrgError');
  if (err) err.textContent = '';
  if (!v) { if (err) err.textContent = 'Enter the organizer\'s Instagram handle.'; return; }
  _svaOrgsOpen = true;
  if (await svaSetOrg(v, true) && input) input.value = '';
}

// ── Render ────────────────────────────────────────────────────────────────────────────────────────────────────
function svaShowOptions(post, d) {
  const cands = post.parsed?.match?.candidates || [];
  const seen = new Set();
  const opt = (s, tag) => {
    if (!s || seen.has(s.id)) return '';
    seen.add(s.id);
    return `<option value="${svaEsc(s.id)}"${d.showId === s.id ? ' selected' : ''}>${svaEsc(s.name)} · ${svaEsc(svaRange(s.start_date, s.end_date))}`
      + `${s.city ? ' · ' + svaEsc(s.city) + (s.state ? ', ' + svaEsc(s.state) : '') : ''}${tag ? ' · ' + tag : ''}</option>`;
  };
  let html = `<option value="">Pick the show…</option>`;
  const candHtml = cands.map(c => opt(c, c.remembered ? 'this organizer\'s show' : Math.round((c.score || 0) * 100) + '% name match')).join('');
  if (candHtml) html += `<optgroup label="Likely shows">${candHtml}</optgroup>`;
  const rest = (_svaShows || []).map(s => opt(s, '')).join('');
  if (rest) html += `<optgroup label="All shows">${rest}</optgroup>`;
  return html;
}

function svaVendorRow(post, v, i) {
  const pid = post.id;
  const badges = [];
  if (v.auto) badges.push('<span class="si-chip good">Published automatically</span>');
  if (v.suppressed) badges.push('<span class="si-chip bad">Hidden everywhere</span>');
  if (v.found) badges.push(`<span class="si-chip good">${v.from_cache ? 'Known account' : 'Found on Instagram'}</span>`);
  else if (v.handle && v.checked) badges.push('<span class="si-chip warn" title="Business discovery only finds business and creator accounts">Not found (personal account?)</span>');
  else if (v.handle && v.evidence !== 'manual') badges.push('<span class="si-chip">Not checked</span>');
  if (v.evidence === 'image') badges.push('<span class="si-chip warn">Read from the image</span>');
  if (v.evidence === 'header') badges.push('<span class="si-chip">Collab</span>');
  if (!v.handle) badges.push('<span class="si-chip warn">No handle in the post</span>');
  const cats = SVA_CATS.map(([k, label]) => `<button type="button" class="sva-cat${v.categories.includes(k) ? ' on' : ''}" aria-pressed="${v.categories.includes(k)}"
      onclick="svaToggleCat('${pid}', ${i}, '${k}', this)">${label}</button>`).join('');
  return `<div class="sva-vendor${v.include ? '' : ' off'}">
    <label class="sva-inc"><input type="checkbox" ${v.include ? 'checked' : ''} aria-label="Include this vendor"
      onchange="svaSetField('${pid}', ${i}, 'include', this.checked); this.closest('.sva-vendor').classList.toggle('off', !this.checked)"></label>
    <div class="sva-vmain">
      <div class="sva-vline">
        <span class="sva-at">@</span><input class="show-input sva-handle" value="${svaEsc(v.handle)}" placeholder="instagram handle" aria-label="Instagram handle"
          oninput="svaSetField('${pid}', ${i}, 'handle', this.value)">
        <input class="show-input sva-name" value="${svaEsc(v.name)}" placeholder="Business name" aria-label="Business name"
          oninput="svaSetField('${pid}', ${i}, 'name', this.value)">
        <select class="show-input sva-status" aria-label="Status" onchange="svaSetField('${pid}', ${i}, 'status', this.value)">
          <option value="confirmed"${v.status === 'confirmed' ? ' selected' : ''}>Confirmed · public</option>
          <option value="likely"${v.status !== 'confirmed' ? ' selected' : ''}>Likely · not public</option>
        </select>
      </div>
      <div class="sva-vline sva-cats">${cats} ${badges.join(' ')}</div>
      ${v.bio ? `<div class="sva-bio">${svaEsc(v.bio.slice(0, 160))}</div>` : ''}
    </div>
  </div>`;
}

function svaPostCard(post) {
  const parsed = post.parsed || {};
  const head = `<div class="sva-post-head"><div><strong>@${svaEsc(post.organizer)}</strong>
      <span class="sva-muted">· ${svaEsc(svaDate(post.posted_at || post.created_at, true))}</span>
      ${post.permalink ? ` · <a href="${svaEsc(post.permalink)}" target="_blank" rel="noopener">View post</a>` : ''}
      ${post.intake === 'screenshot' ? ' <span class="si-chip">Screenshots</span>' : ''}
      ${post.intake === 'collector' ? ' <span class="si-chip">Found automatically</span>' : ''}</div></div>`;
  if (post.status === 'new' || post.status === 'parsing') {
    return `<div class="si-card sva-post" data-sva-post="${post.id}">${head}<div class="sva-muted">Reading the post…</div>
      <div class="sva-actions"><button class="btn btn-ghost" onclick="svaReread('${post.id}')">Read again</button></div></div>`;
  }
  if (post.status === 'failed') {
    return `<div class="si-card sva-post" data-sva-post="${post.id}">${head}<div class="sva-err">${svaEsc(post.error || 'Couldn\'t read this post.')}</div>
      <div class="sva-actions"><button class="btn btn-ghost" onclick="svaReread('${post.id}')">Read again</button>
      <button class="btn btn-ghost" onclick="svaIgnore('${post.id}')">Ignore</button></div></div>`;
  }
  const d = svaDraft(post);
  const s = parsed.show || {};
  const conf = Math.round((parsed.confidence || 0) * 100);
  const where = [s.venue, [s.city, s.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  const notAnn = parsed.is_vendor_announcement === false
    ? '<div class="sva-err">This doesn\'t look like a vendor announcement. Ignore it unless it is.</div>' : '';
  const notes = (parsed.notes || []).map(n => `<div class="sva-muted">${svaEsc(n)}</div>`).join('');
  return `<div class="si-card sva-post" data-sva-post="${post.id}">${head}
    ${notAnn}
    ${parsed.auto && (parsed.auto.published || []).length ? `<div class="sva-muted">Published automatically: ${parsed.auto.published.map(h => '@' + svaEsc(h)).join(', ')}.
      The vendors below couldn't be checked, so they wait for you.</div>` : ''}
    <div class="sva-read">Read: <strong>${svaEsc(s.name || 'no show name')}</strong> · ${svaEsc(svaRange(s.date_from, s.date_to))}${where ? ' · ' + svaEsc(where) : ''}
      <span class="si-chip">${conf}% sure</span>${parsed.show_notes ? `<div class="sva-muted">"${svaEsc(parsed.show_notes)}"</div>` : ''}</div>
    ${notes}
    <div class="sva-showpick"><label class="sva-muted" for="svaShow-${post.id}">Show</label>
      <select class="show-input" id="svaShow-${post.id}" onchange="svaPickShow('${post.id}', this.value)">${svaShowOptions(post, d)}</select>
      <button class="btn btn-ghost" type="button" onclick="svaCreateShow()">Not listed? Add it in Show Directory</button></div>
    ${post.caption ? `<details class="sva-caption"><summary>Caption</summary><div>${svaEsc(post.caption)}</div></details>` : ''}
    <div class="sva-vendors">${d.vendors.map((v, i) => svaVendorRow(post, v, i)).join('') || '<div class="sva-muted">No vendors were read from this post.</div>'}</div>
    <button class="btn btn-ghost sva-add" type="button" onclick="svaAddVendor('${post.id}')">+ Add a vendor</button>
    <div class="sva-actions">
      <button class="btn btn-primary" id="svaPub-${post.id}" style="width:auto" onclick="svaPublish('${post.id}')">Publish</button>
      <button class="btn btn-ghost" onclick="svaReread('${post.id}')">Read again</button>
      <button class="btn btn-ghost" onclick="svaIgnore('${post.id}')">Ignore</button>
    </div>
  </div>`;
}

function svaCreateShow() {
  if (typeof switchAdminTab === 'function') switchAdminTab('directory');
  if (typeof openDirEdit === 'function') setTimeout(() => openDirEdit(null), 50);
}

function svaShowList(s) {
  const pageKey = encodeURIComponent(s.id);
  const rows = (s.vendors || []).map(v => {
    const off = v.status === 'removed' || v.suppressed;
    const state = off ? '<span class="si-chip bad">Removed</span>' : v.status === 'confirmed' ? '<span class="si-chip good">Public</span>' : '<span class="si-chip warn">Likely · not public</span>';
    const actions = off
      ? `<button class="btn btn-ghost sva-small" onclick="svaSetVendor('${v.id}', 'restore')">Restore</button>`
      : (v.status === 'likely' ? `<button class="btn btn-ghost sva-small" onclick="svaSetVendor('${v.id}', 'confirm')">Make public</button>` : '')
        + `<button class="btn btn-ghost sva-small" onclick="svaSetVendor('${v.id}', 'remove')">Remove</button>`;
    return `<div class="sva-listrow"><div><strong>${svaEsc(v.display_name || v.username)}</strong> <span class="sva-muted">@${svaEsc(v.username)}</span>
      ${(v.categories || []).map(c => `<span class="si-chip">${svaEsc((SVA_CATS.find(x => x[0] === c) || [c, c])[1])}</span>`).join(' ')} ${state}</div>
      <div class="sva-listacts">${actions}<button class="btn btn-ghost sva-small" onclick="svaHideVendor('${v.vendor_id}', ${!v.suppressed})">${v.suppressed ? 'Show again' : 'Hide everywhere'}</button></div></div>`;
  }).join('');
  return `<details class="si-card sva-showlist"><summary><strong>${svaEsc(s.name)}</strong> <span class="sva-muted">· ${svaEsc(svaRange(s.start_date, s.end_date))}
      · ${s.confirmed} public${s.likely ? ', ' + s.likely + ' likely' : ''}${s.removed ? ', ' + s.removed + ' removed' : ''}</span></summary>
    <div class="sva-muted" style="margin:0.4rem 0">Show page: <a href="/s/${pageKey}?show_vendors=1" target="_blank" rel="noopener">buyer site</a> ·
      <a href="/show.html?id=${pageKey}&show_vendors=1" target="_blank" rel="noopener">show.html</a></div>${rows}</details>`;
}

function svaRender() {
  const box = document.getElementById('svaBody');
  if (!box || !_svaData) return;
  svaRenderOrgs();
  const posts = _svaData.posts || [];
  const open = posts.filter(p => ['new', 'parsing', 'review', 'failed', 'parsed'].includes(p.status));
  const done = posts.filter(p => p.status === 'published' || p.status === 'ignored');
  const shows = _svaData.shows || [];
  box.innerHTML = `
    <h3 class="sva-h">To review (${open.length})</h3>
    ${open.map(svaPostCard).join('') || '<div class="dir-empty">Nothing to review. Add an organizer post above.</div>'}
    <h3 class="sva-h">Vendor lists (${shows.length})</h3>
    ${shows.map(svaShowList).join('') || '<div class="dir-empty">No vendor lists yet.</div>'}
    ${done.length ? `<details class="sva-done"><summary class="sva-h">Done (${done.length})</summary>${done.map(p =>
      `<div class="sva-listrow"><div>@${svaEsc(p.organizer)} · ${svaEsc(svaDate(p.posted_at || p.created_at, true))}
       ${p.status === 'published' ? `→ ${svaEsc(p.show_name || '')}` : '<span class="si-chip">Ignored</span>'}
       ${p.parsed && p.parsed.auto ? ' <span class="si-chip good">Automatic</span>' : ''}</div>
       <div>${p.permalink ? `<a href="${svaEsc(p.permalink)}" target="_blank" rel="noopener">View post</a>` : ''}
       ${p.status === 'ignored' ? ` <button class="btn btn-ghost" onclick="svaReread('${svaEsc(p.id)}')">Read again</button>` : ''}</div></div>`).join('')}</details>` : ''}`;
  open.forEach(p => { if (_svaDrafts[p.id]) svaUpdatePublishBtn(p.id); });
}
