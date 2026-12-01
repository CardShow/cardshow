// sport-validation.js — CardSight-based sport validation pass (was PriceCharting until 2026-12-01)
//
// Backs the seller inventory "🏷️ Validate Sport" action. Only called for cards where detectSport() (app.html)
// returned '—': no player-name match and no set/brand keyword. Resolves the sport from CardSight's own
// catalog: GET /v1/catalog/search returns a `segmentName` ("Baseball", "Football", "Pokemon", …) on every
// card result.
//
// POST { player, year, cardSet, cardNumber, parallel }
// Returns { success: true, sport: 'Baseball'|... | null, tier: 'high'|'none', source: 'cardsight' | null }
//         { success: false, error: 'cardsight_unavailable' } when the key is missing or rejected / rate limited
//
// A sport is only returned when every catalog card that fits the seller's card agrees on it:
//   - the name must be the same player (last name equal, first names where one starts with the other,
//     suffixes like "Jr." ignored; same rule as catalog-image-search.js);
//   - the year is a search filter when the seller has one;
//   - when some of those cards also have the seller's card number, or every word of the set, only those count;
//   - close-spelling ("fuzzy") results don't count.
// Two players with the same name in different sports (and no number/set to tell them apart) → no answer.
// At most 2 CardSight calls per card (player + set, then player alone). Uses CARDSIGHT_API_KEY and its quota.

const CS_BASE = 'https://api.cardsight.ai/v1';
const TIMEOUT_MS = 4000;

// CardSight segment → CardShow sport. Only the sports CardShow has a badge for; any other segment
// (Magic, golf, wrestling, …) is recognized but gives no answer rather than a made-up label.
// Soccer is checked first (in sportFromSegment) so a "Football (Soccer)" segment isn't read as Football.
const SEGMENT_SPORT = [
  [/\bbaseball\b/i, 'Baseball'],
  [/\bfootball\b/i, 'Football'],
  [/\bbasketball\b/i, 'Basketball'],
  [/\bhockey\b/i, 'Hockey'],
  [/\bpok[eé]mon\b/i, 'Pokemon'],
];
function sportFromSegment(seg) {
  const s = String(seg || '');
  if (!s) return null;
  if (/\bsoccer\b/i.test(s)) return 'Soccer';
  for (const [re, label] of SEGMENT_SPORT) if (re.test(s)) return label;
  return null;
}

const clean = v => String(v == null ? '' : v).trim();
const alnum = v => clean(v).toLowerCase().replace(/[^a-z0-9]/g, '');
const words = v => clean(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

const SUFFIX_RE = /\b(jr|sr|ii|iii|iv)\.?$/i;
function nameParts(n) {
  const w = words(clean(n).replace(SUFFIX_RE, '')).filter(x => !/^(jr|sr|ii|iii|iv)$/.test(x));
  return { first: w[0] || '', last: w[w.length - 1] || '' };
}
function nameMatches(candName, player) {
  const p = nameParts(player);
  if (!p.last) return false;
  return clean(candName).split(/\s*\/\s*/).some(one => {
    const c = nameParts(one);
    return c.last === p.last && (!p.first || !c.first || p.first === p.last || c.first.startsWith(p.first) || p.first.startsWith(c.first));
  });
}
// Card number variants: as typed, without dashes, and the part after the last dash (RAU-CSK → CSK).
function numberMatches(candNum, num) {
  const a = alnum(candNum), b = alnum(num);
  if (!a || !b) return false;
  if (a === b) return true;
  const tail = v => alnum(clean(v).split('-').pop());
  return tail(candNum) === b || a === tail(num);
}
// Every word of the seller's set (minus the year and "Panini") is in the catalog card's release + set name.
function setMatches(cand, cardSet) {
  const want = words(cardSet).filter(w => !/^(19|20)\d{2}(-\d{2})?$/.test(w) && w !== 'panini');
  if (!want.length) return false;
  const have = new Set(words(`${cand.releaseName || ''} ${cand.setName || ''} ${cand.manufacturerName || ''}`));
  return want.every(w => have.has(w));
}
const yearOf = card => (clean(card.year).match(/\b(19|20)\d{2}\b/) || [])[0] || '';

class Unavailable extends Error {}

async function search(apiKey, q, year) {
  const params = new URLSearchParams({ q, type: 'card', take: '25' });
  if (year) params.set('year', year);
  let res;
  try {
    res = await fetch(`${CS_BASE}/catalog/search?${params}`, {
      headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.warn('[sport-validation] CardSight request failed:', err.message);
    return [];
  }
  if (res.status === 401 || res.status === 403 || res.status === 429) throw new Unavailable(`cardsight_${res.status}`);
  if (!res.ok) { console.warn('[sport-validation] CardSight search', res.status); return []; }
  let data;
  try { data = await res.json(); } catch { return []; }
  const rows = Array.isArray(data?.results) ? data.results : [];
  return rows.filter(r => r && (!r.type || r.type === 'card') && r.matchKind !== 'fuzzy');
}

// The one sport every fitting candidate agrees on, else null. Narrows to number / set matches when any exist.
function agreeOn(cands, card) {
  if (!cands.length) return null;
  let pool = cands;
  const byNum = clean(card.cardNumber) ? pool.filter(c => numberMatches(c.cardNumber, card.cardNumber)) : [];
  if (byNum.length) pool = byNum;
  const bySet = clean(card.cardSet) ? pool.filter(c => setMatches(c, card.cardSet)) : [];
  if (bySet.length) pool = bySet;
  const segs = new Set(pool.map(c => clean(c.segmentName).toLowerCase()).filter(Boolean));
  if (segs.size !== 1) return null;
  return sportFromSegment(pool.find(c => c.segmentName).segmentName);
}

async function resolveSport(card, apiKey) {
  const year = yearOf(card);
  const player = clean(card.player);
  const fits = r => (player ? nameMatches(r.name, player) : true)
    && (!year || !r.year || String(r.year).includes(year));
  const queries = [];
  if (player && clean(card.cardSet)) queries.push(`${player} ${clean(card.cardSet)}`);
  if (player) queries.push(player);
  else if (clean(card.cardSet)) queries.push(clean(card.cardSet));
  let calls = 0;
  for (const q of [...new Set(queries)].slice(0, 2)) {
    if (q.length < 2) continue;
    calls++;
    const rows = (await search(apiKey, q, year)).filter(fits);
    // A set-only search can't tell apart cards of different players: the segment still has to agree.
    const sport = agreeOn(rows, card);
    if (sport) return { tier: 'high', sport, calls };
    if (rows.length) return { tier: 'none', calls };   // found the card(s) but no single answer: don't widen
  }
  return { tier: 'none', calls };
}

const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { success: false, error: 'method_not_allowed' });
  let body;
  try { body = JSON.parse(event.body || '{}'); } catch { return json(400, { success: false, error: 'invalid_json' }); }

  const card = {
    player:     clean(body.player),
    year:       clean(body.year),
    cardSet:    clean(body.cardSet),
    cardNumber: clean(body.cardNumber),
    parallel:   clean(body.parallel),
  };
  if (!card.player && !card.cardSet) return json(200, { success: true, sport: null, tier: 'none', source: null });

  const apiKey = process.env.CARDSIGHT_API_KEY;
  if (!apiKey) return json(200, { success: false, error: 'cardsight_unavailable', sport: null, tier: 'none' });

  try {
    const r = await resolveSport(card, apiKey);
    return json(200, { success: true, sport: r.tier === 'high' ? r.sport : null, tier: r.tier, source: r.tier === 'high' ? 'cardsight' : null });
  } catch (err) {
    if (err instanceof Unavailable) return json(200, { success: false, error: 'cardsight_unavailable', reason: err.message, sport: null, tier: 'none' });
    console.error('[sport-validation] unexpected error:', err.message);
    return json(500, { success: false, error: 'server_error', message: 'Sport validation lookup failed' });
  }
};

exports._test = { sportFromSegment, nameMatches, numberMatches, setMatches, agreeOn };
