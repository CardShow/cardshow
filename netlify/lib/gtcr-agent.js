// GTCR stolen / lost check for one card, through gtcr-trust-check.js's agent_check action (the GTCR key stays
// there). Used by the seller MCP server and the Instagram import. Never throws; says what happened:
//   { checked: true, flagged, status: 'report_on_file' | 'clear', card_status }  or  { checked: false, note }.

const crypto = require('crypto');

function agentToken(key = process.env.SUPABASE_SERVICE_KEY || '') {
  return crypto.createHash('sha256').update('mcp-seller-gtcr:' + key).digest('hex');
}

async function agentCheck({ base, inventoryId, ownerId, trigger = 'agent', fetchImpl = fetch }) {
  const later = 'GTCR check couldn\'t run; it will run again in the daily recheck.';
  try {
    const key = process.env.SUPABASE_SERVICE_KEY || '';
    if (!key || !base) return { checked: false, note: 'GTCR check not set up' };
    const r = await fetchImpl(`${String(base).replace(/\/$/, '')}/.netlify/functions/gtcr-trust-check`, {
      method: 'POST', signal: AbortSignal.timeout(6000),
      headers: { 'Content-Type': 'application/json', 'x-cardshow-agent': agentToken(key) },
      body: JSON.stringify({ action: 'agent_check', inventory_id: inventoryId, owner_id: ownerId, trigger }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.success) return { checked: false, note: later };
    if (j.skipped) return { checked: false, note: 'Not a graded card with a cert number.' };
    return { checked: true, flagged: !!j.matched, status: j.matched ? 'report_on_file' : 'clear', card_status: j.card_status || null };
  } catch {
    return { checked: false, note: later };
  }
}

// Up to `max` cards, `batch` at a time. Returns { checks: [{inventory_id, ...}], flagged: [ids] }.
async function agentCheckMany({ base, ids, ownerId, trigger, fetchImpl, max = 20, batch = 5 }) {
  const list = (ids || []).slice(0, max);
  const checks = [];
  for (let i = 0; i < list.length; i += batch) {
    const part = list.slice(i, i + batch);
    const res = await Promise.all(part.map(id => agentCheck({ base, inventoryId: id, ownerId, trigger, fetchImpl })));
    res.forEach((r, n) => checks.push(Object.assign({ inventory_id: part[n] }, r)));
  }
  return { checks, flagged: checks.filter(c => c.flagged).map(c => c.inventory_id), skipped: (ids || []).length - list.length };
}

module.exports = { agentToken, agentCheck, agentCheckMany };
