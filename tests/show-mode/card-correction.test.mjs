// netlify/functions/card-correction.js with CardSight and the Trading Card API stubbed.
// Run: node card-correction.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${extra}`); };

// Fake Trading Card API catalog (JSON:API shape, as the app reads it).
const SETS = [
  { id: 's-bc25', name: '2025 Bowman Chrome', parallels: [] },
  { id: 's-bc25x', name: '2025 Bowman Chrome National Convention', parallels: [] },
  { id: 's-ud22', name: '2022-23 Upper Deck Black Diamond /349', parallels: ['Pure Black', 'Single Diamond'] },
  { id: 's-t24', name: '2024 Topps', parallels: ['Gold', 'Rainbow Foil'] },
];
const CHECKLISTS = {
  's-bc25': { pages: [[{ number: 'BCP-1', name: 'Dylan Crews' }, { number: 'BCP-23', name: 'CJ Abrams' }],
                      [{ number: 'BCP-150', name: 'Paul Skenes (RC)' }, { number: 'BCP-151', name: 'Leaders / Two Guys' }]] },
  's-bc25x': { pages: [[{ number: 'BCP-23', name: 'Someone Else' }]] },
  's-ud22': { pages: [[{ number: '201', name: 'Connor Bedard' }]] },
  's-t24': { pages: [[{ number: '7', name: 'Bobby Witt Jr.' }]] },
};

let calls = [];
let tcMode = 'ok';
let csResults = [];
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  calls.push({ host: u.host, path: u.pathname, q: Object.fromEntries(u.searchParams), auth: opts.headers?.Authorization });
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body });
  if (u.host === 'api.cardsight.ai') return json(200, { cards: csResults });
  if (u.host === 'api.tradingcardapi.com') {
    if (tcMode === '401') return json(401, {});
    if (tcMode === '500') return json(500, {});
    if (u.pathname === '/v1/sets') {
      const parent = u.searchParams.get('parent_id');
      if (parent) {
        const s = SETS.find(x => x.id === parent);
        return json(200, { data: (s?.parallels || []).map((n, i) => ({ id: `${parent}-p${i}`, attributes: { name: n } })) });
      }
      const prefix = (u.searchParams.get('name') || '').replace(/^like:/, '').toLowerCase();
      return json(200, { data: SETS.filter(s => s.name.toLowerCase().startsWith(prefix)).map(s => ({ id: s.id, attributes: { name: s.name } })) });
    }
    const m = u.pathname.match(/^\/v1\/sets\/([^/]+)\/checklist$/);
    if (m) {
      const cl = CHECKLISTS[decodeURIComponent(m[1])];
      const page = Number(u.searchParams.get('page') || 1);
      const cards = cl?.pages[page - 1] || [];
      return json(200, { data: { id: m[1] }, included: cards.map((c, i) => ({ type: 'cards', id: `${m[1]}-${page}-${i}`, attributes: c })),
        meta: { pagination: { total_pages: cl?.pages.length || 1 } } });
    }
  }
  return json(404, {});
};

process.env.CARDSIGHT_API_KEY = 'cs-test';
process.env.TRADING_CARD_API_KEY = 'tc-test';
delete process.env.PRICECHARTING_TOKEN;
const fn = require('../../netlify/functions/card-correction.js');
const run = async body => JSON.parse((await fn.handler({ httpMethod: 'POST', body: JSON.stringify(body) })).body);
const tcCalls = () => calls.filter(c => c.host === 'api.tradingcardapi.com');

let r = await run({ player: 'Cam Abrams', year: '2025', set: 'Bowman Chrome', cardNumber: 'BCP-23' });
check('CardSight empty → Trading Card API corrects Cam Abrams to CJ Abrams', r.success && r.tier === 'medium' && r.correction?.player === 'CJ Abrams' && r.source === 'tradingcardapi', JSON.stringify(r));
check('CardSight was asked first', calls[0].host === 'api.cardsight.ai');
check('key sent as Bearer, set searched by year prefix', tcCalls().every(c => c.auth === 'Bearer tc-test') && tcCalls().some(c => c.q.name === 'like:2025'), JSON.stringify(tcCalls().map(c => c.q)));
check('shortest matching set wins over the convention set', !tcCalls().some(c => c.path.includes('s-bc25x')));

calls = [];
r = await run({ player: 'Paul Skene', year: '2025', set: 'Bowman Chrome', cardNumber: 'BCP150' });
check('number on page 2, dashes ignored, "(RC)" stripped', r.correction?.player === 'Paul Skenes', JSON.stringify(r));
check('… second checklist page fetched', tcCalls().some(c => c.q.page === '2'));

r = await run({ player: 'X', year: '2025', set: 'Bowman Chrome', cardNumber: 'BCP-151' });
check('multi-player card → no correction', r.tier === 'none' && r.correction === null);

r = await run({ player: 'Conor Bedard', year: '2023', set: 'Upper Deck', cardNumber: '201', parallel: 'Young Guns' });
check('season set "2022-23" found for year 2023, but parallel not in that set → no correction (sibling product)', r.tier === 'none', JSON.stringify(r));
r = await run({ player: 'Conor Bedard', year: '2023', set: 'Upper Deck Black Diamond', cardNumber: '201', parallel: 'Pure Black' });
check('season set + listed parallel → Connor Bedard', r.correction?.player === 'Connor Bedard', JSON.stringify(r));

r = await run({ player: 'Bobby Witt Jr.', year: '2024', set: 'Topps', cardNumber: '7' });
check('same name as the vision read → no correction', r.tier === 'none');
r = await run({ player: 'Bobby Wit', year: '2024', set: 'Topps', cardNumber: '99' });
check('number not in the checklist → no correction', r.tier === 'none');
r = await run({ player: 'Bobby Wit', year: '2024', set: 'Fleer', cardNumber: '7' });
check('set not in the catalog → no correction', r.tier === 'none');

calls = [];
r = await run({ player: 'Bobby Wit', set: 'Topps', cardNumber: '7' });
check('no year → no Trading Card API calls', r.tier === 'none' && tcCalls().length === 0);

csResults = [{ id: '11111111-1111-4111-8111-111111111111', name: 'CJ Abrams', number: 'BCP-23', releaseName: 'Bowman Chrome', releaseYear: '2025' }];
calls = [];
r = await run({ player: 'Cam Abrams', year: '2025', set: 'Bowman Chrome', cardNumber: 'BCP-23' });
check('CardSight match → Trading Card API not called', r.source === 'cardsight' && tcCalls().length === 0, JSON.stringify(r));
csResults = [];

tcMode = '401';
r = await run({ player: 'Cam Abrams', year: '2025', set: 'Bowman Chrome', cardNumber: 'BCP-23' });
check('Trading Card API key rejected → no correction, no error', r.success && r.tier === 'none', JSON.stringify(r));
tcMode = '500';
r = await run({ player: 'Cam Abrams', year: '2025', set: 'Bowman Chrome', cardNumber: 'BCP-23' });
check('Trading Card API down → no correction, no error', r.success && r.tier === 'none');
tcMode = 'ok';
delete process.env.TRADING_CARD_API_KEY;
calls = [];
r = await run({ player: 'Cam Abrams', year: '2025', set: 'Bowman Chrome', cardNumber: 'BCP-23' });
check('no Trading Card API key → skipped', r.success && r.tier === 'none' && tcCalls().length === 0);

console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
