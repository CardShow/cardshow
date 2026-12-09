// Instagram listings, Phase 1 (spec v1, 2026-12-04; Phase 0 report docs/ig-listings-phase0.md).
// Profile → "Instagram listings": verify the dealer's Instagram account with a code posted in a
// post that tags @cardshow.io, and opt in to cards being added from their posts. The import itself
// is Phase 2+. Loaded after js/connected-assistants.js.

// On for every seller since 2026-12-09. One browser can still be switched: ?ig_listings=0 hides it,
// ?ig_listings=1 shows it, ?ig_listings=default follows the constant again (localStorage igListingsTest).
const IG_LISTINGS_UI_LAUNCHED = true;

function igEnabled() {
  try {
    const t = localStorage.getItem('igListingsTest');
    if (t === '1') return true;
    if (t === '0') return false;
  } catch (_) {}
  return IG_LISTINGS_UI_LAUNCHED;
}
(function igReadTestSwitch() {
  try {
    const v = new URLSearchParams(location.search).get('ig_listings');
    if (v === '1' || v === '0') localStorage.setItem('igListingsTest', v);
    if (v === 'default') localStorage.removeItem('igListingsTest');
  } catch (_) {}
})();

let _igState = null;   // last ig_my_account() result
let _igBusy = false;

const IG_ERRORS = {
  bad_username: 'That doesn\'t look like an Instagram handle.',
  username_taken: 'That Instagram account is already linked to another CardShow seller. Contact support if it\'s yours.',
  too_many_codes: 'Too many codes today. Try again tomorrow.',
  not_verified: 'Verify your account first.',
  auto_list_unavailable: 'Automatic listing isn\'t available yet.',
  auto_list_needs_opt_in: 'Turn on "Add cards from my Instagram posts" first.',
  no_account: 'Verify your account first.',
  not_a_seller: 'Only seller accounts can do this.',
};

function _igEsc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function _igHandle(v) { return String(v || '').trim().replace(/^@+/, '').toLowerCase(); }
function _igProfileHandle() {
  const typed = document.getElementById('prof_ig')?.value;
  return _igHandle(typed != null ? typed : (typeof getProfile === 'function' ? getProfile(currentSeller || '').instagram : ''));
}
function _igDate(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}
function _igDateTime(iso) {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}

// The code is shown once by the server (only its hash is stored), so this device keeps it to show again.
function _igCodeKey() { return 'igVerifyCode:' + (currentSeller || ''); }
function _igSavedCode(username) {
  try {
    const c = JSON.parse(localStorage.getItem(_igCodeKey()) || 'null');
    if (c && c.username === username && new Date(c.expires_at) > new Date()) return c;
  } catch (_) {}
  return null;
}

async function igOpenInProfile() {
  const sec = document.getElementById('igListingsSection');
  if (!sec) return;
  const on = igEnabled() && currentRole === 'seller';
  sec.style.display = on ? '' : 'none';
  if (!on) return;
  document.getElementById('igListingsBody').innerHTML = '<div class="ig-muted">Loading…</div>';
  await igLoad();
}

async function igLoad() {
  try {
    const { data, error } = await db.rpc('ig_my_account');
    if (error) throw error;
    _igState = data && !data.error ? data : null;
  } catch (e) {
    _igState = { unavailable: true };
  }
  igRender();
}

function igRender(msg) {
  const box = document.getElementById('igListingsBody');
  if (!box) return;
  if (!_igState || _igState.unavailable) {
    box.innerHTML = '<div class="ig-muted">Instagram listings are still being set up.</div>';
    return;
  }
  const acc = _igState.account;
  const profile = _igProfileHandle();
  const parts = [];

  if (!acc) {
    if (!profile) {
      parts.push('<div class="ig-status">Not verified</div>',
        '<div class="ig-muted">Add your Instagram handle above, then verify it here.</div>');
    } else {
      parts.push(`<div class="ig-status">Not verified · @${_igEsc(profile)}</div>`,
        '<div class="ig-muted">Prove this Instagram account is yours so CardShow can add the cards you post for sale.</div>',
        `<button type="button" class="btn btn-ghost ig-btn" onclick="igStartVerify()">Verify @${_igEsc(profile)}</button>`);
    }
  } else if (!acc.verified) {
    const saved = _igSavedCode(acc.username);
    parts.push(`<div class="ig-status">Waiting · @${_igEsc(acc.username)}</div>`);
    if (saved) {
      parts.push(`<div class="ig-code" aria-label="Your code">${_igEsc(saved.code)}</div>
        <button type="button" class="btn btn-ghost ig-btn" onclick="igCopyCode()">Copy code</button>`);
    }
    parts.push(`<ol class="ig-steps">
        <li>Make a new Instagram post${saved ? ' with this code in the caption' : ' with your code in the caption'}.</li>
        <li>Tag <b>@cardshow.io</b> in the photo (a tag on the picture, not just a mention in the caption).</li>
        <li>We check every few hours and confirm it here.</li>
      </ol>`);
    if (acc.code_pending) {
      parts.push(`<div class="ig-muted">The code works until ${_igEsc(_igDateTime(acc.code_expires_at))}.${saved ? '' : ' It was shown on another device; get a new one to see it here.'}</div>`);
    } else {
      parts.push('<div class="ig-muted">Your code ran out. Get a new one.</div>');
    }
    parts.push(`<button type="button" class="btn btn-ghost ig-btn" onclick="igStartVerify()">Get a new code</button>`);
  } else {
    parts.push(`<div class="ig-status ig-ok">Verified on ${_igEsc(_igDate(acc.verified_at))} · @${_igEsc(acc.username)}</div>`);
  }

  if (acc && profile && profile !== acc.username) {
    parts.push(`<div class="ig-warn">Your profile says @${_igEsc(profile)}.
      <button type="button" class="ig-link" onclick="igStartVerify()">Verify @${_igEsc(profile)} instead</button></div>`);
  }

  if (acc) {
    parts.push(`<label class="drop-pref-opt ig-opt">
        <input type="checkbox" id="igOptIn" ${acc.listing_opt_in ? 'checked' : ''} onchange="igSetOptions()">
        <span>Add cards from my Instagram posts${acc.verified ? '' : ' <span class="ig-muted">(starts once your account is verified)</span>'}
        <span class="ig-muted ig-sub">When you post cards for sale and tag @cardshow.io, we add them to your inventory for you to review before they're listed.</span></span>
      </label>`);
    if (_igState.auto_list_available) {
      parts.push(`<label class="drop-pref-opt ig-opt">
          <input type="checkbox" id="igAutoList" ${acc.auto_list ? 'checked' : ''} ${acc.verified && acc.listing_opt_in ? '' : 'disabled'} onchange="igSetOptions()">
          <span>List them automatically when CardShow is confident
          <span class="ig-muted ig-sub">Cards with a clear match and a price in your caption go live right away. Everything else waits for you.</span></span>
        </label>`);
    }
    const links = [];
    if (typeof igImportOpen === 'function') links.push('<button type="button" class="ig-link" onclick="closeProfile(); igImportOpen()">Add cards from a post</button>');
    if (typeof mkEnabled === 'function' && mkEnabled()) links.push('<button type="button" class="ig-link" onclick="igOpenDefaults()">Listing defaults</button>');
    links.push('<button type="button" class="ig-link ig-danger" onclick="igRevoke()">Stop using this account</button>');
    parts.push(`<div class="ig-links">${links.join(' · ')}</div>`);
  }
  if (msg) parts.push(`<div class="ig-err" role="alert">${_igEsc(msg)}</div>`);
  box.innerHTML = parts.join('');
}

async function igStartVerify() {
  if (_igBusy) return;
  const handle = _igProfileHandle();
  if (!handle) { igRender('Add your Instagram handle above first.'); return; }
  _igBusy = true;
  try {
    const { data, error } = await db.rpc('ig_start_verification', { p_username: handle });
    if (error) throw error;
    if (data?.error) { igRender(IG_ERRORS[data.error] || 'Couldn\'t start verification.'); return; }
    if (data?.code) {
      try { localStorage.setItem(_igCodeKey(), JSON.stringify({ username: handle, code: data.code, expires_at: data.expires_at })); } catch (_) {}
    }
    await igLoad();
  } catch (e) {
    igRender('Couldn\'t start verification. Check your connection and try again.');
  } finally { _igBusy = false; }
}

function igCopyCode() {
  const code = _igSavedCode(_igState?.account?.username)?.code;
  if (!code) return;
  try { navigator.clipboard.writeText(code); showToast('Code copied'); } catch (_) { showToast(code); }
}

async function igSetOptions() {
  if (_igBusy) return;
  const optIn = !!document.getElementById('igOptIn')?.checked;
  const auto = optIn && !!document.getElementById('igAutoList')?.checked;
  _igBusy = true;
  try {
    const { data, error } = await db.rpc('ig_set_listing_options', { p_opt_in: optIn, p_auto_list: auto });
    if (error) throw error;
    if (data?.error) { await igLoad(); igRender(IG_ERRORS[data.error] || 'Couldn\'t save that.'); return; }
    _igState.account = data.account;
    igRender();
    showToast(optIn ? 'Instagram listings on' : 'Instagram listings off');
  } catch (e) {
    await igLoad();
    igRender('Couldn\'t save that. Check your connection and try again.');
  } finally { _igBusy = false; }
}

async function igRevoke() {
  const u = _igState?.account?.username;
  if (!u || !confirm(`Stop using @${u}? New posts won't be added. Cards already listed stay listed.`)) return;
  try {
    const { data, error } = await db.rpc('ig_revoke');
    if (error || !data?.ok) throw error || new Error('revoke');
    try { localStorage.removeItem(_igCodeKey()); } catch (_) {}
    showToast(`@${u} disconnected`);
    await igLoad();
  } catch (e) {
    igRender('Couldn\'t do that. Check your connection and try again.');
  }
}

function igOpenDefaults() {
  if (typeof closeProfile === 'function') closeProfile();
  if (typeof openMarketplacePanel === 'function') openMarketplacePanel();
}

// Keep the section in step with the handle typed above it.
document.addEventListener('input', e => {
  if (e.target?.id === 'prof_ig' && igEnabled() && _igState && !_igState.unavailable) igRender();
});
