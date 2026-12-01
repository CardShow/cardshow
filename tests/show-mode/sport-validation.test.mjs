// netlify/functions/sport-validation.js with CardSight's catalog search stubbed. Run: node sport-validation.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${extra}`); };

// Fake catalog: CardSight /v1/catalog/search card results.
const CATALOG = [
  { name: 'Kenny Lofton', year: '1992', releaseName: 'Donruss', setName: 'Rated Rookies', cardNumber: '16', segmentName: 'Baseball' },
  { name: 'Kenny Lofton', year: '1992', releaseName: 'Fleer', setName: 'Base Set', cardNumber: '115', segmentName: 'Baseball' },
  { name: 'Mason Miller', year: '2023', releaseName: 'Topps Chrome', setName: 'Base Set', cardNumber: '50', segmentName: 'Baseball' },
  // Same name in two sports (fictional)
  { name: 'Chris Johnson', year: '2010', releaseName: 'Topps', setName: 'Base Set', cardNumber: '12', segmentName: 'Football' },
  { name: 'Chris Johnson', year: '2010', releaseName: 'Bowman', setName: 'Base Set', cardNumber: '88', segmentName: 'Baseball' },
  { name: 'Victor Wembanyama', year: '2023', releaseName: 'Panini Prizm', setName: 'Base Set', cardNumber: '136', segmentName: 'Basketball' },
  { name: 'Charizard', year: '2023', releaseName: 'Scarlet & Violet 151', setName: 'Base Set', cardNumber: '6', segmentName: 'Pokemon' },
  { name: 'Lionel Messi', year: '2022', releaseName: 'Panini Prizm World Cup', setName: 'Base Set', cardNumber: '1', segmentName: 'Football (Soccer)' },
  { name: 'Ral Crackling Wit', year: '2024', releaseName: 'Bloomburrow', setName: 'Base Set', cardNumber: '230', segmentName: 'Magic The Gathering' },
  { name: 'Bobby Witt Jr.', year: '2022', releaseName: 'Topps', setName: 'Base Set', cardNumber: '7', segmentName: 'Baseball' },
  { name: 'Connor Bedard', year: '2023', releaseName: 'Upper Deck', setName: 'Young Guns', cardNumber: '201', segmentName: 'Hockey' },
  // Close spelling only
  { name: 'Shohei Ohtanni', year: '2018', releaseName: 'Topps', setName: 'Base Set', cardNumber: '700', segmentName: 'Baseball', matchKind: 'fuzzy' },
];

let calls = [];
let mode = 'ok';
globalThis.fetch = async (url, opts) => {
  const u = new URL(url);
  calls.push({ path: u.pathname, q: u.searchParams.get('q'), year: u.searchParams.get('year'), type: u.searchParams.get('type'), key: opts.headers['X-API-Key'] });
  if (mode === '429') return { ok: false, status: 429, json: async () => ({}) };
  if (mode === '500') return { ok: false, status: 500, json: async () => ({}) };
  const q = (u.searchParams.get('q') || '').toLowerCase();
  const year = u.searchParams.get('year');
  const qw = q.split(/\s+/);
  const results = CATALOG.filter(c => (!year || c.year === year)
    && qw.every(w => `${c.name} ${c.releaseName} ${c.setName}`.toLowerCase().includes(w))).map(c => ({ type: 'card', ...c }));
  return { ok: true, status: 200, json: async () => ({ results, total_count: results.length }) };
};

process.env.CARDSIGHT_API_KEY = 'test-key';
const fn = require('../../netlify/functions/sport-validation.js');
const run = async body => JSON.parse((await fn.handler({ httpMethod: 'POST', body: JSON.stringify(body) })).body);

let r = await run({ player: 'Kenny Lofton', year: '1992', cardSet: 'Donruss', cardNumber: '16' });
check('Kenny Lofton 1992 Donruss → Baseball', r.success && r.tier === 'high' && r.sport === 'Baseball' && r.source === 'cardsight', JSON.stringify(r));
check('first call: player + set, year filter, card type, key header', calls[0].q === 'Kenny Lofton Donruss' && calls[0].year === '1992' && calls[0].type === 'card' && calls[0].key === 'test-key', JSON.stringify(calls[0]));
check('one call when the first answers', calls.length === 1);

calls = [];
r = await run({ player: 'Mason Miller', year: '2023', cardSet: 'Mystery Set' });
check('set not in catalog → falls back to the player alone → Baseball', r.sport === 'Baseball' && calls.length === 2 && calls[1].q === 'Mason Miller', JSON.stringify(calls));

r = await run({ player: 'Chris Johnson', year: '2010' });
check('same name in two sports, nothing to tell them apart → no answer', r.success && r.tier === 'none' && r.sport === null, JSON.stringify(r));
r = await run({ player: 'Chris Johnson', year: '2010', cardNumber: '12' });
check('…the card number picks the football card', r.sport === 'Football', JSON.stringify(r));
r = await run({ player: 'Chris Johnson', year: '2010', cardSet: 'Bowman' });
check('…the set picks the baseball card', r.sport === 'Baseball', JSON.stringify(r));

r = await run({ player: 'Victor Wembanyama', year: '2023', cardSet: 'Panini Prizm' });
check('Wembanyama → Basketball', r.sport === 'Basketball');
r = await run({ player: 'Charizard', year: '2023' });
check('Charizard → Pokemon', r.sport === 'Pokemon');
r = await run({ player: 'Lionel Messi', year: '2022' });
check('"Football (Soccer)" segment → Soccer', r.sport === 'Soccer', JSON.stringify(r));
r = await run({ player: 'Ral Crackling Wit', year: '2024' });
check('a segment CardShow has no badge for (Magic) → no answer', r.tier === 'none' && r.sport === null);
r = await run({ player: 'Bobby Witt', year: '2022', cardSet: 'Topps' });
check('"Bobby Witt" matches "Bobby Witt Jr."', r.sport === 'Baseball');
r = await run({ player: 'Connor Bedard', year: '2023', cardSet: 'Upper Deck Young Guns' });
check('Bedard → Hockey', r.sport === 'Hockey');
r = await run({ player: 'Shohei Ohtani', year: '2018' });
check('close-spelling result only → no answer', r.tier === 'none', JSON.stringify(r));
r = await run({ player: 'Kenny Lofton', year: '2001' });
check('wrong year → no answer', r.tier === 'none');
r = await run({ player: 'Kenny Loftus', year: '1992', cardSet: 'Donruss' });
check('different player in the same set → no answer', r.tier === 'none', JSON.stringify(r));

calls = [];
r = await run({ player: '', cardSet: '' });
check('nothing to search with → no call', r.success && r.tier === 'none' && calls.length === 0);

mode = '429';
r = await run({ player: 'Kenny Lofton', year: '1992' });
check('rate limited → cardsight_unavailable', !r.success && r.error === 'cardsight_unavailable', JSON.stringify(r));
mode = '500';
r = await run({ player: 'Kenny Lofton', year: '1992' });
check('server error → no answer, not unavailable', r.success && r.tier === 'none');
mode = 'ok';
delete process.env.CARDSIGHT_API_KEY;
r = await run({ player: 'Kenny Lofton', year: '1992' });
check('no key → cardsight_unavailable', !r.success && r.error === 'cardsight_unavailable');

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
