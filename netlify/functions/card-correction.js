// card-correction.js — bulk-scan raw-card identification correction pass
//
// Claude vision occasionally misreads a player's name off a raw card (e.g.
// "Cam Abrams" instead of "CJ Abrams") while still reading the card number
// correctly. This function cross-checks year+set+cardNumber (fields OCR
// handles more reliably than a stylized printed name) against CardSight's
// catalog, falling back to the Trading Card API (set checklist by card number,
// added 2026-12-01) and then PriceCharting (only while PRICECHARTING_TOKEN is set),
// and returns a corrected player name when a confident match is found.
//
// POST { player, year, set, cardNumber, parallel, skipCardSight? }
// Returns { success: true, tier: 'high'|'medium'|'none', correction: { player } | null,
//           source: 'cardsight'|'tradingcardapi'|'pricecharting'|null }
//
// Deliberately narrow compared to comp-lookup.js's full lookupCardSight():
// only the number-only search attempt is tried (CardSight's exact-number
// fast path is the entire premise of this feature — a name-based retry
// would just search *by* the possibly-wrong name it's trying to fix), to
// stay well under Netlify's function timeout with room for a PriceCharting
// fallback in the same invocation.
//
// buildCardSightParams/scoreCatalogMatch/extractReleaseName/inferManufacturer
// (CardSight side) and buildPCQuery/scorePCResult (PriceCharting side) are
// duplicated from netlify/functions/comp-lookup.js — both files are
// unexported file-local functions there today, so there is no shared module
// to import from. Keep these in sync if that file's scoring logic changes.
// Name-extraction from a matched CardSight record's `name` field is adapted
// from netlify/functions/trading-card-lookup.js's STRIP_RE approach, which
// comp-lookup.js doesn't need since it never turns a match back into a name.

const CARDSIGHT_TIMEOUT_MS = 4000;
const PC_TIMEOUT_MS        = 3000;

// ── CardSight helpers (duplicated from comp-lookup.js:132-244) ──

function extractReleaseName(cardSet) {
  const s = (cardSet || '').toLowerCase().replace(/^\d{4}[-\s]*/, '');
  const signatures = [
    ['topps chrome update sapphire', 'Topps Chrome Update Sapphire Edition'],
    ['chrome update sapphire',       'Topps Chrome Update Sapphire Edition'],
    ['topps chrome update',          'Topps Chrome Update'],
    ['chrome update',                'Topps Chrome Update'],
    ['bowman chrome draft',          'Bowman Chrome Draft'],
    ['bowman chrome',                'Bowman Chrome'],
    ['topps chrome',                 'Topps Chrome'],
    ['chrome',                       'Topps Chrome'],
    ['bowman platinum',              'Bowman Platinum'],
    ['bowman sterling',              'Bowman Sterling'],
    ["bowman's best",                "Bowman's Best"],
    ['bowman',                       'Bowman'],
    ['prizm draft picks',            'Prizm Draft Picks'],
    ['prizm draft',                  'Prizm Draft'],
    ['panini prizm',                 'Prizm'],
    ['prizm',                        'Prizm'],
    ['donruss optic',                'Donruss Optic'],
    ['panini contenders optic',      'Panini Contenders Optic'],
    ['panini contenders',            'Panini Contenders'],
    ['select',                       'Select'],
    ['donruss',                      'Donruss'],
    ['panini chronicles',            'Chronicles'],
    ['topps update',                 'Topps Update'],
    ['topps series 2',               'Topps Series 2'],
    ['topps series 1',               'Topps Series 1'],
    ['topps heritage',               'Topps Heritage'],
    ['topps finest',                 'Topps Finest'],
    ['topps stadium club',           'Stadium Club'],
    ['topps pro debut',              'Topps Pro Debut'],
    ['topps',                        'Topps'],
    ['upper deck',                   'Upper Deck'],
    ['fleer ultra',                  'Fleer Ultra'],
    ['fleer',                        'Fleer'],
    ['score',                        'Score'],
  ];
  for (const [key, val] of signatures) {
    if (s.includes(key)) return val;
  }
  const words = s.split(/\s+/).filter(w => w.length > 3);
  return words[0] ? words[0].charAt(0).toUpperCase() + words[0].slice(1) : null;
}

function inferManufacturer(cardSet) {
  const s = (cardSet || '').toLowerCase();
  if (s.includes('topps') || s.includes('bowman')) return 'Topps';
  if (s.includes('panini') || s.includes('prizm') || s.includes('donruss') ||
      s.includes('select') || s.includes('mosaic') || s.includes('contenders') ||
      s.includes('chronicles') || s.includes('optic'))
    return 'Panini';
  if (s.includes('upper deck') || s.includes(' ud ')) return 'Upper Deck';
  if (s.includes('fleer')) return 'Fleer';
  return null;
}

// Turn a matched CardSight catalog record's `name` field (a full card title,
// e.g. "CJ Abrams Gold Refractor") into a clean player name. Multi-player
// leader/combo cards ("A / B / C") have no single "the" player — return null
// rather than guess. Adapted from trading-card-lookup.js:234-261.
const STRIP_RE = /\b(refractor|prizm|auto|autograph|rookie|rc|gold|silver|red|blue|green|orange|purple|black|white|pink|yellow|holo|foil|chrome|wave|atomic|superfractor|variation|short\s+print|sp|ssp|insert|patch|relic|jersey|bat|base|optic|topps|bowman|panini|select|donruss|mosaic)\b/gi;

function extractPlayerFromCardSightName(name) {
  const cardName = (name || '').trim();
  if (!cardName) return null;
  if (cardName.includes(' / ')) return null; // multi-player combo card — no single player to correct to

  const cleaned = cardName.replace(STRIP_RE, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || /^\d/.test(cleaned)) return null; // stripped to nothing usable or starts with a digit
  return cleaned;
}

// ── CardSight number-only search + match (adapted from comp-lookup.js:214-336) ──

async function lookupCardSightByNumber(card) {
  const apiKey = process.env.CARDSIGHT_API_KEY;
  if (!apiKey) return { available: false };

  const cardNumber = (card.cardNumber || '').trim();
  if (!cardNumber) return { available: true, tier: 'none' };

  const params = new URLSearchParams();
  params.set('number', cardNumber);
  params.set('take', '5');
  params.set('sort', 'name');
  params.set('order', 'asc');

  let res;
  try {
    res = await fetch(`https://api.cardsight.ai/v1/catalog/cards?${params}`, {
      headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(CARDSIGHT_TIMEOUT_MS),
    });
  } catch (err) {
    console.warn('[card-correction] CardSight request failed:', err.message);
    return { available: true, tier: 'none' };
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 429) {
      console.warn('[card-correction] CardSight blocked:', res.status);
      return { available: true, tier: 'none', rateLimited: true };
    }
    // 404/500 etc — card-specific, not a batch-wide condition
    return { available: true, tier: 'none' };
  }

  let data;
  try { data = await res.json(); } catch { return { available: true, tier: 'none' }; }
  const results = data?.cards || data?.data || [];
  if (!results.length) return { available: true, tier: 'none' };

  const targetNumber = cardNumber.toLowerCase();
  const exactMatches = results.filter(c => (c.number || '').toLowerCase().trim() === targetNumber);

  let matched;
  let tier;
  if (exactMatches.length === 1) {
    matched = exactMatches[0];
    tier = 'high';
  } else if (exactMatches.length > 1) {
    // Multiple releases share this number — tie-break by release name overlap
    const release = card.set ? extractReleaseName(card.set) : '';
    const releaseWords = release.toLowerCase().split(/\s+/).filter(w => w.length > 2);
    let bestScore = -1;
    for (const c of exactMatches) {
      const cRelease = (c.releaseName || '').toLowerCase();
      const score = releaseWords.filter(w => cRelease.includes(w)).length;
      if (score > bestScore) { bestScore = score; matched = c; }
    }
    tier = 'medium';
  } else {
    return { available: true, tier: 'none' };
  }

  const correctedPlayer = extractPlayerFromCardSightName(matched.name);
  if (!correctedPlayer) return { available: true, tier: 'none' };

  return { available: true, tier, player: correctedPlayer, source: 'cardsight' };
}

// ── PriceCharting search + score (duplicated from comp-lookup.js:724-738, 824-934) ──

function buildPCQuery(card) {
  const parts = [card.player || '', card.year ? String(card.year) : '', card.set || '']
    .map(s => s.trim()).filter(Boolean);
  const num = (card.cardNumber || '').trim();
  if (num && /^\d+$/.test(num)) parts.push(num);
  return parts.join(' ').trim();
}

function scorePCResult(product, card) {
  const pName    = (product['product-name'] || '').toLowerCase();
  const pConsole = (product['console-name'] || '').toLowerCase();
  let score = 0;

  const bracketMatch = (product['product-name'] || '').match(/\[([^\]]+)\]/);
  if (bracketMatch) {
    const bracketContent = bracketMatch[1].toLowerCase();
    const sellerParallel = (card.parallel || '').toLowerCase();
    score += (sellerParallel && sellerParallel.includes(bracketContent)) ? 5 : -25;
  } else {
    score += 15;
  }

  const num = (card.cardNumber || '').trim();
  if (num) {
    if (pName.includes('#' + num.toLowerCase())) {
      score += 20;
    } else {
      const productNumMatch = pName.match(/#(\w+)/);
      const productNum = productNumMatch?.[1] || '';
      if (productNum && productNum !== num.toLowerCase()) score -= 5;
    }
  }

  const sellerYear = parseInt(card.year) || 0;
  if (sellerYear > 0) {
    const yearMatch = pConsole.match(/\b(19|20)\d{2}\b/);
    const productYear = yearMatch ? parseInt(yearMatch[0]) : 0;
    if (productYear > 0) {
      const delta = Math.abs(productYear - sellerYear);
      score += delta === 0 ? 15 : delta <= 1 ? -5 : delta <= 3 ? -15 : -30;
    }
  }

  const subsetKeywords = ['image variation', 'photo variation', 'rookie cup', 'award winner',
    'all star', 'short print', 'super short print', 'variation', 'error'];
  if (subsetKeywords.some(kw => pName.includes(kw))) score -= 15;

  return score;
}

// Turn a matched PriceCharting product-name back into a clean player name.
// Deliberately simpler than trading-card-lookup.js's parsePCProduct (which
// handles ambiguous ordering for a raw autocomplete query) — here we already
// know year+set, so we can just strip them plus parallel terms.
const PARALLEL_TERMS_RE = /\b(refractor|prizm|auto|autograph|rookie|rc|gold|silver|red|blue|green|orange|purple|black|white|pink|yellow|holo|foil|chrome|wave|atomic|superfractor|numbered|variation|short\s+print|sp|ssp|sse|insert|patch|relic|jersey|bat|base)\b/gi;

function extractPlayerFromPCProduct(product, card) {
  let name = (product['product-name'] || '').trim();
  if (!name) return null;
  name = name.split(/\s*#/)[0].trim(); // drop card number suffix
  if (card.year) name = name.replace(new RegExp(String(card.year), 'g'), '');
  if (card.set) name = name.replace(new RegExp(card.set.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '');
  name = name.replace(PARALLEL_TERMS_RE, '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || /^\d/.test(name)) return null;
  return name;
}

async function lookupPriceChartingCorrection(card) {
  const token = process.env.PRICECHARTING_TOKEN;
  if (!token) return { available: false };

  const query = buildPCQuery(card);
  if (!query) return { available: true, tier: 'none' };

  let res;
  try {
    res = await fetch(
      `https://www.sportscardspro.com/api/products?t=${token}&q=${encodeURIComponent(query)}`,
      { signal: AbortSignal.timeout(PC_TIMEOUT_MS) }
    );
  } catch (err) {
    console.warn('[card-correction] PriceCharting request failed:', err.message);
    return { available: true, tier: 'none' };
  }

  if (!res.ok) return { available: true, tier: 'none' };

  let data;
  try { data = await res.json(); } catch { return { available: true, tier: 'none' }; }
  const products = data?.products || [];
  if (!products.length) return { available: true, tier: 'none' };

  let best = null;
  let bestScore = -Infinity;
  for (const p of products) {
    const score = scorePCResult(p, card);
    if (score > bestScore) { bestScore = score; best = p; }
  }

  // No result stood out enough to trust — PriceCharting's catalog is less
  // structured than CardSight's, so require a real positive signal.
  if (!best || bestScore < 20) return { available: true, tier: 'none' };

  const correctedPlayer = extractPlayerFromPCProduct(best, card);
  if (!correctedPlayer) return { available: true, tier: 'none' };

  return { available: true, tier: 'medium', player: correctedPlayer, source: 'pricecharting' };
}

// ── Trading Card API fallback (added 2026-12-01) ──
// Runs after CardSight finds nothing. Finds the set by year + set name, then the card with the seller's
// card number in that set's checklist, and takes the player from that card. Same set rules as the
// bulk-scan validator in app.html (_tcapiValidateOneCard): the year must match, the shortest matching
// set name wins (the base product), and when the set has catalogued parallels the card's stated
// parallel must be one of them (the Upper Deck vs Upper Deck Black Diamond case).
// Endpoints (see "Trading Card API Integration" in CLAUDE.md): /v1/sets?name=like:<prefix> (prefix
// match on the set name), /v1/sets?parent_id=<id> (parallels), /v1/sets/<id>/checklist?format=compact&include=checklist
// (cards in `included`, v1 only). Values are interpolated raw and encoded once by URLSearchParams.
const TCAPI_ORIGIN = 'https://api.tradingcardapi.com';
const TCAPI_MAX_CHECKLIST_PAGES = 4;

class TcapiAuthError extends Error {}

async function tcapiFetch(path, deadline) {
  const left = deadline - Date.now();
  if (left < 600) return null;                       // not enough time left for a useful call
  let res;
  try {
    res = await fetch(TCAPI_ORIGIN + path, {
      headers: { Authorization: `Bearer ${process.env.TRADING_CARD_API_KEY}`, Accept: 'application/vnd.api+json' },
      signal: AbortSignal.timeout(Math.min(3000, left - 300)),
    });
  } catch (err) {
    console.warn('[card-correction] Trading Card API request failed:', err.message);
    return null;
  }
  if (res.status === 401 || res.status === 403) throw new TcapiAuthError(`tcapi_${res.status}`);
  if (!res.ok) { console.warn('[card-correction] Trading Card API', res.status, path.split('?')[0]); return null; }
  try { return await res.json(); } catch { return null; }
}

const tcWords = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
const tcAlnum = v => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function tcNumberMatches(a, b) {
  const x = tcAlnum(a), y = tcAlnum(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const tail = v => tcAlnum(String(v).split('-').pop());
  return tail(a) === y || x === tail(b);
}

async function lookupTradingCardApiCorrection(card, deadline) {
  if (!process.env.TRADING_CARD_API_KEY) return { available: false };
  const year = (String(card.year).match(/\b(19|20)\d{2}\b/) || [])[0];
  const setWords = tcWords(card.set).filter(w => !/^(19|20)\d{2}$/.test(w) && w !== 'panini');
  if (!year || !setWords.length) return { available: true, tier: 'none' };

  // Sets whose name starts with the year ("2022 Topps") or the season that ends in it ("2021-22 …").
  const prev = String(Number(year) - 1);
  const prefixes = [year, `${prev}-${year.slice(2)}`];
  const pages = await Promise.all(prefixes.map(p =>
    tcapiFetch(`/v1/sets?${new URLSearchParams({ name: `like:${p}`, per_page: '100' })}`, deadline)));
  const sets = [];
  const seen = new Set();
  pages.forEach(d => (d?.data || []).forEach(s => { if (s?.id && !seen.has(s.id)) { seen.add(s.id); sets.push(s); } }));
  const candidates = sets.filter(s => {
    const have = new Set(tcWords(s.attributes?.name));
    return setWords.every(w => have.has(w));
  });
  if (!candidates.length) return { available: true, tier: 'none' };
  const set = candidates.reduce((best, s) =>
    (s.attributes?.name || '').length < (best.attributes?.name || '').length ? s : best);

  const checklistPath = page => `/v1/sets/${encodeURIComponent(set.id)}/checklist?` +
    new URLSearchParams({ format: 'compact', include: 'checklist', per_page: '100', page: String(page) });
  const [first, parallelData] = await Promise.all([
    tcapiFetch(checklistPath(1), deadline),
    card.parallel ? tcapiFetch(`/v1/sets?${new URLSearchParams({ parent_id: set.id, per_page: '100' })}`, deadline) : null,
  ]);
  if (!first) return { available: true, tier: 'none' };

  // A set with catalogued parallels must list the card's stated parallel, else it's probably a sibling product.
  const parallels = parallelData?.data || [];
  if (card.parallel && parallels.length) {
    const want = card.parallel.toLowerCase();
    const ok = parallels.some(p => {
      const n = (p.attributes?.name || '').toLowerCase();
      return n && (n.includes(want) || want.includes(n));
    });
    if (!ok) return { available: true, tier: 'none' };
  }

  let cards = first.included || [];
  const totalPages = Math.min(first.meta?.pagination?.total_pages || 1, TCAPI_MAX_CHECKLIST_PAGES);
  for (let p = 2; p <= totalPages; p++) {
    if (cards.some(c => tcNumberMatches(c.attributes?.number, card.cardNumber))) break;
    const more = await tcapiFetch(checklistPath(p), deadline);
    if (!more) break;
    cards = cards.concat(more.included || []);
  }

  const matches = cards.filter(c => tcNumberMatches(c.attributes?.number, card.cardNumber));
  const names = [...new Set(matches.map(c => String(c.attributes?.name || '').trim()).filter(Boolean))];
  // Exactly one name for that number; multi-player cards ("A / B") are left alone.
  if (names.length !== 1 || names[0].includes('/')) return { available: true, tier: 'none' };
  const player = names[0].replace(/\s*\((rc|rookie)\)\s*$/i, '').replace(/\s+(rc)$/i, '').trim();
  if (player.length < 2 || /^\d/.test(player)) return { available: true, tier: 'none' };
  return { available: true, tier: 'medium', player, source: 'tradingcardapi', set: set.attributes?.name || null };
}

// ── Handler ──

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ success: false, error: 'method_not_allowed' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, body: JSON.stringify({ success: false, error: 'invalid_json' }) };
  }

  const card = {
    player:     body.player     || '',
    year:       body.year       || '',
    set:        body.set        || '',
    cardNumber: body.cardNumber || '',
    parallel:   body.parallel   || '',
  };

  if (!card.cardNumber.trim()) {
    // No number to search by — the entire premise of this feature (number
    // uniquely identifies the card regardless of a misread name) doesn't
    // apply. Return "no match" without spending any API calls.
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ success: true, tier: 'none', correction: null, source: null }),
    };
  }

  // Whole lookup stays under Netlify's ~10s limit: CardSight (4s max), then the Trading Card API and
  // PriceCharting only with time left.
  const deadline = Date.now() + 9000;
  try {
    let result = { tier: 'none' };
    let rateLimited = false;

    if (!body.skipCardSight) {
      const cs = await lookupCardSightByNumber(card);
      if (cs.rateLimited) rateLimited = true;
      if (cs.available && cs.tier !== 'none') result = cs;
    }

    if (result.tier === 'none') {
      try {
        const tc = await lookupTradingCardApiCorrection(card, deadline);
        if (tc.available && tc.tier !== 'none') result = tc;
      } catch (err) {
        if (!(err instanceof TcapiAuthError)) throw err;
        console.warn('[card-correction] Trading Card API key rejected:', err.message);
      }
    }

    if (result.tier === 'none' && Date.now() < deadline - 1500) {
      const pc = await lookupPriceChartingCorrection(card);
      if (pc.available && pc.tier !== 'none') result = pc;
    }

    // Don't "correct" a name back to what Claude already guessed
    if (result.player && result.player.trim().toLowerCase() === card.player.trim().toLowerCase()) {
      result = { tier: 'none' };
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        success: true,
        tier: result.tier,
        correction: result.tier !== 'none' ? { player: result.player } : null,
        source: result.source || null,
        cardSightRateLimited: rateLimited,
      }),
    };
  } catch (err) {
    console.error('[card-correction] unexpected error:', err.message);
    return {
      statusCode: 500,
      body: JSON.stringify({ success: false, error: 'server_error', message: 'Correction lookup failed' }),
    };
  }
};

exports._test = { lookupTradingCardApiCorrection, tcNumberMatches };
