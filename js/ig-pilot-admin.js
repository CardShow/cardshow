// ── INSTAGRAM PILOT METRICS (platform owner) ───────────────────────────────────
// "📸 Instagram" admin tab: how the Instagram posts → listings pilot is doing, and the gate for automatic listing
// (enough reviewed cards, almost all accepted unchanged, no listing with a wrong cert).
// Data: ig_pilot_metrics(days), ig_pilot_cert_check(item, ok|wrong|null), ig_pilot_set_auto_list(on)
// (20261227120000_ig_pilot_metrics.sql; all platform owner only). Loaded after js/pricing-admin.js.
// Uses app.html globals: db, showToast, _escHtml.

let _ipDays = 30;           // null = all time
let _ipData = null;
let _ipLoading = false;

function ipReset() { _ipDays = 30; _ipData = null; }

const ipPct = (n, d) => d > 0 ? Math.round((n / d) * 1000) / 10 + '%' : '—';
const ipNum = n => (Number(n) || 0).toLocaleString();
function ipMinutes(m) {
  if (m == null) return '—';
  m = Number(m);
  if (m < 60) return Math.round(m) + ' min';
  if (m < 48 * 60) return (Math.round(m / 6) / 10) + ' hr';
  return Math.round(m / 1440) + ' days';
}
function ipWhen(t) {
  if (!t) return '—';
  return new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

async function ipLoad() {
  if (_ipLoading) return;
  _ipLoading = true;
  const box = document.getElementById('ipBody');
  if (box && !_ipData) box.innerHTML = '<div class="dir-empty">Loading…</div>';
  try {
    const { data, error } = await db.rpc('ig_pilot_metrics', { p_days: _ipDays });
    if (error) throw error;
    if (data?.error) throw new Error(data.error === 'platform_owner_only' ? 'Only the platform owner can see this.' : data.error);
    _ipData = data;
  } catch (e) {
    _ipLoading = false;
    const missing = /ig_pilot_metrics|PGRST202|does not exist/i.test(e?.message || '') || e?.code === 'PGRST202';
    if (box) box.innerHTML = `<div class="dir-empty">${missing
      ? 'Pilot metrics are being set up (run 20261227120000_ig_pilot_metrics.sql).'
      : 'Couldn\'t load the metrics: ' + _escHtml(e?.message || 'Something went wrong')}</div>`;
    return;
  }
  _ipLoading = false;
  ipRender();
}

function ipSetDays(v) {
  _ipDays = v === 'all' ? null : Number(v);
  ipLoad();
}

function ipStat(v, label, warn) {
  return `<div class="pa-stat"><div class="pa-stat-val${warn ? ' warn' : ''}">${v}</div><div class="pa-stat-label">${label}</div></div>`;
}

function ipBar(label, value, max, okWhen, text) {
  const w = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  return `<div class="ip-gate-row${okWhen ? ' ok' : ''}">
    <div class="ip-gate-top"><span>${okWhen ? '✓' : '○'} ${label}</span><span>${text}</span></div>
    <div class="ip-bar"><div style="width:${w}%"></div></div></div>`;
}

function ipGateHTML(d) {
  const g = d.gate || {};
  const pct = g.unchanged_pct == null ? null : Number(g.unchanged_pct);
  const need = Number(g.pct_needed || 0.95);
  const on = !!d.pilot_switch;
  const btn = on
    ? `<button class="btn btn-ghost dir-btn" onclick="ipSetAutoList(false, this)">Turn off automatic listing</button>`
    : `<button class="btn btn-primary dir-btn" ${g.met ? '' : 'disabled'} onclick="ipSetAutoList(true, this)">Turn on automatic listing for pilot dealers</button>`;
  return `<div class="sf-box">
    <div class="sf-head"><div>
      <div class="sf-title">Gate for automatic listing · <span class="sf-status ${g.met ? 'ok' : 'bad'}">${g.met ? 'Met' : 'Not met yet'}</span></div>
      <div class="dir-row-meta">All time, every dealer. Automatic listing is ${on ? '<b style="color:#22c55e">on</b>' : 'off'}.
        It also needs IG_AUTO_LIST_ENABLED=true in Netlify and each dealer's own box in Profile → Instagram listings.</div>
    </div><div class="dir-row-actions">${btn}</div></div>
    ${ipBar('Reviewed cards', g.reviewed || 0, g.reviewed_needed || 200, (g.reviewed || 0) >= (g.reviewed_needed || 200),
      `${ipNum(g.reviewed)} of ${ipNum(g.reviewed_needed)}`)}
    ${ipBar('Accepted unchanged (player, year, set, grade)', pct == null ? 0 : pct, 1, pct != null && pct >= need,
      `${pct == null ? '—' : Math.round(pct * 1000) / 10 + '%'} · need ${Math.round(need * 100)}%`)}
    ${ipBar('No listing with a wrong cert', g.wrong_cert ? 0 : 1, 1, !g.wrong_cert,
      g.wrong_cert ? `${g.wrong_cert} wrong` : 'None')}
    ${ipBar('Cert cards checked', g.cert_to_check ? 0 : 1, 1, !g.cert_to_check,
      g.cert_to_check ? `${g.cert_to_check} to check below` : 'None waiting')}
  </div>`;
}

function ipTotalsHTML(d) {
  const t = d.totals || {};
  return `<div class="pa-summary">
    ${ipStat(ipNum(t.imports), 'Posts and uploads')}
    ${ipStat(ipNum(t.items), 'Cards found')}
    ${ipStat(ipPct(t.needs_look, t.items), 'Needed a look', t.items && t.needs_look / t.items > 0.3)}
    ${ipStat(ipPct(t.priced, t.items), 'Price read from the post')}
    ${ipStat(ipNum(t.reviewed), 'Matched cards reviewed')}
    ${ipStat(ipPct(t.unchanged, t.reviewed), 'Accepted unchanged')}
    ${ipStat(ipNum(t.listed), 'Listed' + (t.auto_listed ? ` (${ipNum(t.auto_listed)} automatic)` : ''))}
    ${ipStat(ipMinutes(t.median_post_to_list_minutes), 'Median post to listing')}
    ${ipStat(ipNum(t.open), 'Waiting for the dealer', t.open > 0)}
    ${ipStat(ipNum(t.not_a_card), '"Not a card"')}
  </div>`;
}

function ipUsageHTML(d) {
  const u = d.usage || {};
  const cs = Number(u.cardsight_calls || 0), csCap = Number(u.cardsight_cap || 0);
  const today = Number(u.images_today || 0), dayCap = Number(u.platform_daily_cap || 0);
  return `<div class="sf-section">Usage</div><div class="pa-summary">
    ${ipStat(`${ipNum(cs)} / ${ipNum(csCap)}`, 'CardSight checks this month', csCap && cs / csCap >= 0.8)}
    ${ipStat(ipNum(u.claude_images), 'Photos read by Claude this month')}
    ${ipStat(`${ipNum(today)} / ${ipNum(dayCap)}`, 'Photos today (all dealers)', dayCap && today / dayCap >= 0.8)}
    ${ipStat(ipNum(u.dealer_daily_cap), 'Photos a day per dealer')}
    ${ipStat(ipNum(u.waiting_for_limit), 'Waiting for tomorrow (limit)', u.waiting_for_limit > 0)}
  </div>`;
}

function ipDealersHTML(d) {
  const rows = d.dealers || [];
  if (!rows.length) return '<div class="sf-section">Dealers</div><div class="dir-empty">No dealer has connected Instagram yet.</div>';
  const cap = Number(d.usage?.dealer_daily_cap || 100);
  return `<div class="sf-section">Dealers</div><div class="ip-table-wrap"><table class="ip-table">
    <thead><tr><th>Dealer</th><th>Account</th><th>Posts</th><th>Cards</th><th>Needed a look</th><th>Price read</th>
      <th>Unchanged</th><th>Listed</th><th>Post → listing</th><th>Photos today</th><th>Last post</th><th></th></tr></thead><tbody>
    ${rows.map(r => {
      if (r.excluded) return `<tr class="ip-excluded">
        <td><b>${_escHtml(r.display_name || r.handle || '')}</b><div class="dir-row-meta">@${_escHtml(r.handle || '')}</div></td>
        <td>${r.instagram ? '@' + _escHtml(r.instagram) : '—'}</td>
        <td colspan="9" class="dir-row-meta">Left out of the pilot numbers and the gate</td>
        <td><button class="btn btn-ghost dir-btn" onclick="ipExclude('${r.seller_id}', false, this)">Count again</button></td></tr>`;
      const acct = r.instagram
        ? `@${_escHtml(r.instagram)} · ${r.revoked ? 'stopped' : r.verified_at ? 'verified' : 'not verified'}${r.opt_in ? ' · opted in' : ''}${r.auto_list ? ' · <b>auto</b>' : ''}`
        : '—';
      return `<tr>
        <td><b>${_escHtml(r.display_name || r.handle || '')}</b><div class="dir-row-meta">@${_escHtml(r.handle || '')}</div></td>
        <td>${acct}</td>
        <td>${ipNum(r.imports)}${r.failed ? ` <span class="ip-warn">(${r.failed} failed)</span>` : ''}</td>
        <td>${ipNum(r.items)}${r.open ? `<div class="dir-row-meta">${r.open} waiting</div>` : ''}</td>
        <td>${ipPct(r.needs_look, r.items)}</td>
        <td>${ipPct(r.priced, r.items)}</td>
        <td>${ipPct(r.unchanged, r.reviewed)}<div class="dir-row-meta">of ${ipNum(r.reviewed)}</div></td>
        <td>${ipNum(r.listed)}</td>
        <td>${ipMinutes(r.median_post_to_list_minutes)}</td>
        <td${r.images_today >= cap ? ' class="ip-warn"' : ''}>${ipNum(r.images_today)} / ${ipNum(cap)}</td>
        <td>${ipWhen(r.last_import_at)}</td>
        <td><button class="btn btn-ghost dir-btn" onclick="ipExclude('${r.seller_id}', true, this)" title="For test accounts">Leave out</button></td></tr>`;
    }).join('')}
  </tbody></table></div>`;
}

function ipCertsHTML(d) {
  const rows = d.cert_checks || [];
  const head = '<div class="sf-section">Cert checks</div>';
  if (!rows.length) return head + '<div class="dir-empty">Nothing to check. A listed slab shows up here when the cert on the card no longer matches the cert that was read from the post.</div>';
  return head + `<div class="dir-row-meta" style="margin-bottom:0.5rem">The cert on these listed cards was changed after they were listed. Was the listing's cert wrong?</div>
    <div class="dir-list">${rows.map(r => {
      const state = r.cert_check === 'wrong' ? '<span class="dir-badge req">Wrong cert</span>'
        : r.cert_check === 'ok' ? '<span class="dir-badge listed">Checked: OK</span>' : '<span class="dir-badge">To check</span>';
      const btns = r.cert_check
        ? `<button class="btn btn-ghost dir-btn" onclick="ipCertCheck('${r.item_id}', null, this)">Undo</button>`
        : `<button class="btn btn-ghost dir-btn" onclick="ipCertCheck('${r.item_id}', 'ok', this)">The listing was right</button>
           <button class="btn btn-ghost dir-btn dir-btn-danger" onclick="ipCertCheck('${r.item_id}', 'wrong', this)">Wrong cert</button>`;
      return `<div class="dir-row"><div class="dir-row-main">
        <div class="dir-row-name">${_escHtml(r.title || 'Card')} ${state}</div>
        <div class="dir-row-meta">@${_escHtml(r.handle || '')} · ${_escHtml([r.grader, r.grade].filter(Boolean).join(' '))}
          · read <b>${_escHtml(r.cert_read || '—')}</b> · now <b>${_escHtml(r.cert_now || '—')}</b> · listed ${ipWhen(r.listed_at)}
          ${r.permalink ? ` · <a href="${_escHtml(r.permalink)}" target="_blank" rel="noopener">Post</a>` : ''}</div>
      </div><div class="dir-row-actions">${btns}</div></div>`;
    }).join('')}</div>`;
}

const IP_STATUS = { received: 'Waiting to be read', processing: 'Reading', ready: 'Ready to review', done: 'Done',
                    failed: 'Failed', ignored: 'Not a listing', uploading: 'Uploading' };
const IP_SOURCE = { ig_tag: 'Tagged post', ig_connected: 'Instagram', share: 'Shared', upload: 'Upload', mcp: 'Assistant' };

function ipImportsHTML(d) {
  const rows = d.recent_imports || [];
  const fails = d.totals?.failed_reasons || [];
  let h = '<div class="sf-section">Recent posts</div>';
  if (fails.length) h += `<div class="dir-row-meta" style="margin-bottom:0.5rem">Why posts failed: ${fails.map(f => `${_escHtml(f.error)} (${f.n})`).join(' · ')}</div>`;
  if (!rows.length) return h + '<div class="dir-empty">No posts in this range.</div>';
  return h + `<div class="dir-list">${rows.map(r => `<div class="dir-row"><div class="dir-row-main">
      <div class="dir-row-name">@${_escHtml(r.handle || '')} · ${_escHtml(IP_SOURCE[r.source] || r.source)}
        <span class="dir-badge${r.status === 'failed' ? ' req' : r.status === 'done' ? ' listed' : ''}">${_escHtml(IP_STATUS[r.status] || r.status)}</span></div>
      <div class="dir-row-meta">${ipWhen(r.created_at)} · ${ipNum(r.images)} photo${r.images === 1 ? '' : 's'} · ${ipNum(r.items)} card${r.items === 1 ? '' : 's'} · ${ipNum(r.listed)} listed
        ${r.error ? ` · <span class="ip-warn">${_escHtml(r.error)}</span>` : ''}
        ${r.permalink ? ` · <a href="${_escHtml(r.permalink)}" target="_blank" rel="noopener">Post</a>` : ''}</div>
    </div></div>`).join('')}</div>`;
}

function ipRender() {
  const box = document.getElementById('ipBody');
  const sel = document.getElementById('ipRange');
  if (sel) sel.value = _ipDays == null ? 'all' : String(_ipDays);
  if (!box || !_ipData) return;
  const d = _ipData;
  box.innerHTML = ipGateHTML(d) + ipTotalsHTML(d) + ipUsageHTML(d) + ipDealersHTML(d) + ipCertsHTML(d) + ipImportsHTML(d)
    + `<div class="dir-row-meta" style="margin-top:0.8rem">Updated ${ipWhen(d.generated_at)}. "Matched" means the reader was sure of the card (and read the cert on a slab). "Unchanged" means the dealer added it without editing the player, year, set or grade.</div>`;
}

async function ipCertCheck(itemId, result, btn) {
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('ig_pilot_cert_check', { p_item: itemId, p_result: result });
    if (error || data?.error) throw new Error(error?.message || data.error);
    showToast(result === 'wrong' ? 'Marked as a wrong cert. The gate stays closed.' : result === 'ok' ? 'Marked as right' : 'Undone');
  } catch (e) {
    showToast('Couldn\'t save: ' + (e?.message || 'try again'), '#ef4444');
  }
  ipLoad();
}

async function ipExclude(sellerId, exclude, btn) {
  if (exclude && !confirm('Leave this dealer out of the pilot numbers and the gate? Use it for test accounts. Their posts still work as usual.')) return;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('ig_pilot_exclude_seller', { p_seller: sellerId, p_exclude: exclude });
    if (error || data?.error) throw new Error(error?.message || data.error);
    showToast(exclude ? 'Left out of the pilot numbers' : 'Counted in the pilot numbers again');
  } catch (e) {
    showToast('Couldn\'t change it: ' + (e?.message || 'try again'), '#ef4444');
  }
  ipLoad();
}

async function ipSetAutoList(on, btn) {
  if (on && !confirm('Turn on automatic listing? Pilot dealers who tick "List when ready" will have matched, priced cards listed without review.')) return;
  if (!on && !confirm('Turn off automatic listing? Every dealer\'s automatic listing box is turned off too.')) return;
  if (btn) btn.disabled = true;
  try {
    const { data, error } = await db.rpc('ig_pilot_set_auto_list', { p_on: on });
    if (error) throw error;
    if (data?.error === 'gate_not_met') { showToast('The gate isn\'t met yet', '#ef4444'); }
    else if (data?.error) throw new Error(data.error);
    else showToast(on ? 'Automatic listing is on for pilot dealers' : `Automatic listing is off${data.dealers_turned_off ? ` (${data.dealers_turned_off} dealers)` : ''}`);
  } catch (e) {
    showToast('Couldn\'t change it: ' + (e?.message || 'try again'), '#ef4444');
  }
  ipLoad();
}
