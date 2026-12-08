// Instagram listings Phase 3: the import job (ig-listing-import-background.js) and netlify/lib/listing-reader.js.
// Claude, CardSight and storage are stubbed; photos are real images (sharp crops them for real).
//   cd tests/show-mode && node ig-reader.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const sharp = require('sharp');
const R = require('../../netlify/lib/listing-reader.js');
const CardMatch = require('../../js/card-match.js');
const J = require('../../netlify/functions/ig-listing-import-background.js')._test;
const L = require('../../netlify/lib/listing-import.js');
const NOW = require('../../netlify/functions/ig-import-now.js')._test;
const SWEEP = require('../../netlify/functions/ig-listing-import-sweep.js')._test;
const AL = require('../../netlify/lib/ig-auto-list.js');

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

process.env.IG_LISTINGS_ENABLED = 'true';
process.env.SUPABASE_SERVICE_KEY = 'service-key-for-tests';
delete process.env.CARDSIGHT_API_KEY;

const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const B = 'bbbbbbbb-0000-0000-0000-000000000002';

// Photos: the width tells the fake Claude / CardSight which photo it is looking at.
async function photo(w, h) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 40, g: 90, b: 160 } } }).jpeg().toBuffer();
}
const blank = (o) => Object.assign({ player: '', year: '', set: '', cardNumber: '', parallel: '', grade: '', grader: '', certNumber: '', confidence: 'high', notes: '', box: [] }, o);
const SCENES = {
  800: [blank({ player: 'victor wembanyama', year: '2023', set: 'prizm', cardNumber: '136', grader: 'psa', grade: '10', certNumber: '87654321', box: [0.1, 0.1, 0.4, 0.8] })],
  900: [blank({ player: 'paul skenes', year: '2024', set: 'bowman chrome', cardNumber: 'BCP-1', box: [0.2, 0.1, 0.5, 0.8] })],
  1000: Array.from({ length: 9 }, (_, i) => blank({ player: `player ${i + 1}`, year: '2023', set: 'topps',
    box: [(i % 3) / 3 + 0.02, Math.floor(i / 3) / 3 + 0.02, 0.28, 0.3] })),
  1100: [blank({ player: 'cooper flagg', year: '2025', set: 'bowman', grader: 'psa', grade: '9', certNumber: '', confidence: 'low', notes: 'glare on the slab label', box: [0.1, 0.1, 0.6, 0.8] })],
  1200: [],
  // An Instagram story: one slab for sale with "$250 Firm" on the photo, other cards in a display case behind it.
  1300: { photoText: '$250 Firm #/10 Pop 3', cards: [
    blank({ player: 'cam ward', year: '2025', set: 'prizm', parallel: 'pandora', grader: 'psa', grade: '10', certNumber: '11111111', featured: false, priceCents: null, box: [0.0, 0.18, 0.2, 0.12] }),
    blank({ player: 'amon-ra st. brown', year: '2024', set: 'prizm', cardNumber: '95', parallel: 'gold wave /10', grader: 'psa', grade: '10', certNumber: '120883011', featured: true, priceCents: 25000, box: [0.17, 0.2, 0.65, 0.62] }),
    blank({ player: 'victor wembanyama', year: '2023', set: 'optic', featured: false, priceCents: null, box: [0.0, 0.4, 0.17, 0.2] }),
    blank({ player: 'bo nix', year: '2024', set: 'prizm', featured: false, priceCents: null, box: [0.83, 0.4, 0.17, 0.2] }),
  ] },
  // Three cards on a table, one "$20" note: the price can't belong to all three.
  1400: { photoText: '$20', cards: [1, 2, 3].map(i => blank({ player: `player ${i}`, year: '2023', set: 'topps', featured: true, priceCents: 2000, box: [(i - 1) / 3 + 0.02, 0.1, 0.28, 0.8] })) },
};
const CS = {
  800: [{ catalogCardId: 'cs-wemby', player: 'Victor Wembanyama', year: '2023', cardSet: 'Panini Prizm', number: '136', parallel: '', confidence: 'high', grader: 'PSA', grade: '10', certNumber: '' }],
};

function fakeClaude({ caption = null, failCards = null } = {}) {
  const c = { calls: [], captionCalls: [] };
  c.messages = { create: async (params, opts) => {
    if (params.system === R.CARDS_PROMPT) {
      const img = params.messages[0].content.find(x => x.type === 'image');
      const meta = await sharp(Buffer.from(img.source.data, 'base64')).metadata();
      c.calls.push(meta.width);
      if (failCards) throw failCards;
      if (!params.output_config || params.output_config.format.type !== 'json_schema' || params.model !== 'claude-sonnet-4-6') throw new Error('bad request shape');
      const sc = SCENES[meta.width] || [];
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(Array.isArray(sc) ? { cards: sc, photoText: '' } : sc) }] };
    }
    c.captionCalls.push(params.messages[0].content);
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(caption || {
      intent: 'listing', cards: [], each_price_cents: null, lots: [], accepts_offers: null, shipping: 'not_said', pickup: null }) }] };
  } };
  return c;
}

// In-memory Supabase: imports, image rows, captures, storage, and the job RPCs.
function fakeDb({ imports, images, files, budget = 99, shows = [] }) {
  const db = { imports, images, files, captures: [], uploads: [], downloads: [], finished: [], failed: [], rpcLog: [] };
  db.rpc = async (name, args) => {
    db.rpcLog.push(name);
    if (name === 'ig_import_claim_service') {
      const due = db.imports.filter(i => i.status === 'received' && (!args.p_import_id || i.id === args.p_import_id)).slice(0, args.p_limit);
      due.forEach(i => { i.status = 'processing'; i.attempts = (i.attempts || 0) + 1; });
      return { data: due.map(i => ({ ...i })), error: null };
    }
    if (name === 'ig_import_finish_service') {
      const imp = db.imports.find(i => i.id === args.p_import_id);
      imp.status = args.p_status; imp.intent = args.p_intent; imp.caption_read = args.p_caption_read; imp.error = args.p_error;
      db.finished.push(args);
      return { data: { ok: true, items: args.p_items.length }, error: null };
    }
    if (name === 'ig_import_fail_service') {
      const imp = db.imports.find(i => i.id === args.p_import_id);
      imp.status = args.p_retry && imp.attempts < 5 ? 'retry_wait' : 'failed'; imp.error = args.p_error;
      db.failed.push(args);
      return { data: { ok: true, status: imp.status === 'failed' ? 'failed' : 'received' }, error: null };
    }
    if (name === 'ig_cardsight_claim_service') { const okay = budget > 0; budget -= 1; return { data: okay, error: null }; }
    if (name === 'ig_dealer_pickup_shows_service') return { data: shows, error: null };
    return { data: null, error: { message: 'unknown rpc ' + name } };
  };
  db.from = (table) => {
    const q = { _f: {} };
    q.select = () => q; q.order = async () => ({ data: db.images.filter(r => r.import_id === q._f.import_id).sort((a, b) => a.idx - b.idx), error: null });
    q.eq = (k, v) => { q._f[k] = v; return q; };
    q.update = (patch) => { q._patch = patch; return q; };
    q.then = (res) => {
      if (table === 'listing_import_images' && q._patch) {
        const r = db.images.find(x => x.import_id === q._f.import_id && x.idx === q._f.idx); Object.assign(r, q._patch);
      }
      res({ data: null, error: null });
    };
    q.upsert = async (row) => { if (table === 'card_captures') { db.captures = db.captures.filter(c => c.id !== row.id); db.captures.push(row); } return { error: null }; };
    return q;
  };
  db.storage = { from: () => ({
    download: async (path) => { db.downloads.push(path); const b = db.files[path];
      return b ? { data: { arrayBuffer: async () => b }, error: null } : { data: null, error: { message: 'Object not found' } }; },
    upload: async (path, buf) => { db.uploads.push(path); db.files[path] = buf; return { error: null }; },
  }) };
  return db;
}

const csHandler = (calls) => async (event) => {
  const body = JSON.parse(event.body);
  const meta = await sharp(Buffer.from(body.image_base64, 'base64')).metadata();
  calls.push({ width: meta.width, all: body.all });
  const dets = CS[meta.width] || [];
  return { statusCode: 200, body: JSON.stringify(dets.length ? { success: true, detections: dets } : { success: false, error: 'no_card' }) };
};

async function setup({ id = 'imp-1', seller = A, caption = null, photos = [], status = 'received', imgRows = null }) {
  const files = {}, images = [];
  for (let i = 0; i < photos.length; i++) {
    const path = `${seller}/imports/${id}/${i}.jpg`;
    files[path] = await photo(...photos[i]);
    images.push({ import_id: id, idx: i, storage_path: path, source_url: null });
  }
  return { imports: [{ id, seller_id: seller, caption, status, image_count: photos.length, attempts: 0 }], images: imgRows || images, files };
}

// ── 1. card-match is the phone's matching ──
{
  const items = CardMatch.buildItems(SCENES[800], CS[800]);
  ok('01 Claude + CardSight agree: one matched card at 0.95 with the catalog id and Claude\'s cert',
    items.length === 1 && items[0].state === 'matched' && items[0].candidates[0].confidence === 0.95
    && items[0].candidates[0].catalogCardId === 'cs-wemby' && items[0].candidates[0].fields.cert === '87654321'
    && items[0].candidates[0].fields.cardSet === 'Panini Prizm');
  const solo = CardMatch.buildItems(SCENES[900], []);
  ok('02 Claude alone (high): matched, title-cased fields', solo[0].state === 'matched' && solo[0].candidates[0].fields.player === 'Paul Skenes');
  ok('03 an unreadable card stays, as failed with Claude\'s note', CardMatch.buildItems([blank({ confidence: 'low', notes: 'too blurry' })], [])[0].note === 'too blurry');
}

// ── 2. carousel: graded + raw, CardSight cross-check ──
{
  const s = await setup({ caption: '1. Wemby PSA 10 $400\n2. Skenes RC $80\nOBO, + ship', photos: [[800, 600], [900, 600]] });
  const db = fakeDb(s);
  const claude = fakeClaude({ caption: { intent: 'listing', cards: [{ card: 1, price_cents: 40000, sold: false }, { card: 2, price_cents: 8000, sold: false }],
    each_price_cents: null, lots: [], accepts_offers: true, shipping: 'extra', pickup: null } });
  const csCalls = [];
  const out = await J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler(csCalls) } });
  const f = db.finished[0];
  const [w, sk] = f.p_items;
  ok('04 carousel: import ready with 2 cards', out.ready === 1 && f.p_status === 'ready' && f.p_items.length === 2);
  ok('05 graded card: matched (pending), cert read, catalog id kept, cross-checked',
    w.status === 'pending' && w.cert_number === '87654321' && w.grader === 'PSA' && w.catalog_card_id === 'cs-wemby'
    && w.identification.cross_checked === true && w.identification.state === 'matched');
  ok('06 raw card: Claude only, matched', sk.status === 'pending' && sk.player === 'Paul Skenes' && sk.grader === null);
  ok('07 numbered caption: prices go to the right cards', w.price_cents === 40000 && sk.price_cents === 8000 && w.price_source === 'caption_card');
  ok('08 OBO → offers OK; "+ ship" → ships, shipping extra noted',
    w.accepts_offers === true && w.ship === true && w.caption_notes.shipping === 'extra');
  ok('09 Claude read each photo once with the JSON schema; CardSight once per photo with all: true',
    claude.calls.length === 2 && csCalls.length === 2 && csCalls.every(c => c.all === true));
  ok('10 the caption read lists the cards in photo order', /Card 1 \(photo 1\): 2023 Panini Prizm Victor Wembanyama #136/.test(claude.captionCalls[0])
    && /Card 2 \(photo 2\): .*Paul Skenes/.test(claude.captionCalls[0]));
  ok('11 one capture per card in the dealer\'s folder, entry point instagram, crop key set',
    db.captures.length === 2 && db.captures.every(c => c.seller_id === A && c.entry_point === 'instagram'
      && c.crop_key === `${A}/${c.id}/crop.jpg` && c.uploaded_at && c.status === 'unattached')
    && f.p_items.every(it => db.captures.some(c => c.id === it.crop_capture_id)));
  const meta = await sharp(db.files[db.captures[0].crop_key]).metadata();
  ok('12 the crop is the card\'s box (padded), not the whole photo', meta.width < 800 * 0.6 && meta.height < 600 && meta.format === 'jpeg');
  ok('13 the item never carries the job\'s working fields', f.p_items.every(it => !('_crop' in it) && !('n' in it)));
}

// ── 3. case photo with 9 cards + a lot price over 3 of them ──
{
  const s = await setup({ caption: 'Top row all 3 for $100. Rest DM for price', photos: [[1000, 1000]] });
  const db = fakeDb(s);
  const claude = fakeClaude({ caption: { intent: 'listing', cards: [], each_price_cents: null,
    lots: [{ price_cents: 10000, cards: [1, 2, 3] }], accepts_offers: null, shipping: 'not_said', pickup: null } });
  await J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler([]) } });
  const items = db.finished[0].p_items;
  ok('14 case photo: 9 cards, 9 crops', items.length === 9 && db.captures.length === 9);
  ok('15 lot price never split: 3 cards caption_lot, same group, no price, lot total noted',
    items.slice(0, 3).every(it => it.price_source === 'caption_lot' && it.lot_group === 1 && it.price_cents === null
      && it.caption_notes.lot_price_cents === 10000 && it.caption_notes.lot_cards === 3));
  ok('16 "DM for price": the rest have no price', items.slice(3).every(it => it.price_cents === null && it.price_source === 'none'));
  ok('17 post summary: 1 lot, no card with its own price', db.finished[0].p_caption_read.lots.length === 1 && db.finished[0].p_caption_read.unpriced === 9);
}

// ── 4. pickup at a joined show, firm price, each price ──
{
  const s = await setup({ caption: '$20 each, firm. Pickup @ Collect-A-Con table 42', photos: [[900, 600]] });
  const db = fakeDb({ ...s, shows: [{ id: 'show_cac', name: 'Collect-A-Con Los Angeles', city: 'Los Angeles' }, { id: 'show_m', name: 'The Monster Collectibles Show', city: 'Sacramento' }] });
  const claude = fakeClaude({ caption: { intent: 'listing', cards: [], each_price_cents: 2000, lots: [], accepts_offers: false, shipping: 'not_said',
    pickup: { place: 'Collect-A-Con', table: '42' } } });
  await J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler([]) } });
  const it = db.finished[0].p_items[0];
  ok('18 "@ Collect-A-Con table 42" → the dealer\'s show, table noted', it.pickup_show_id === 'show_cac' && it.caption_notes.pickup_table === '42');
  ok('19 "$20 each" prices every card; "firm" → no offers', it.price_cents === 2000 && it.caption_notes.each_price === true && it.accepts_offers === false);
}

// ── 5. sold posts ──
{
  const s = await setup({ caption: 'SOLD 🙏 thanks @buyer', photos: [[800, 600]] });
  const db = fakeDb(s);
  const claude = fakeClaude();
  await J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler([]) } });
  ok('20 a caption that says SOLD: ignored as a sale, no Claude call, no photos read',
    db.finished[0].p_status === 'ignored' && db.finished[0].p_intent === 'sale' && claude.calls.length === 0 && db.downloads.length === 0);
  const s2 = await setup({ caption: 'Gone to a great home, thanks for the purchase', photos: [[800, 600]] });
  const db2 = fakeDb(s2);
  const claude2 = fakeClaude({ caption: { intent: 'sale', cards: [], each_price_cents: null, lots: [], accepts_offers: null, shipping: 'not_said', pickup: null } });
  await J.runJob(db2, { deps: { db: db2, sharp, claude: claude2, cardsightHandler: csHandler([]) } });
  ok('21 Claude reads the caption as sold: ignored, no capture stored', db2.finished[0].p_status === 'ignored' && db2.captures.length === 0 && db2.uploads.length === 0);
  const s3 = await setup({ caption: '1. Wemby SOLD\n2. Skenes $80', photos: [[800, 600], [900, 600]] });
  const db3 = fakeDb(s3);
  const claude3 = fakeClaude({ caption: { intent: 'listing', cards: [{ card: 1, price_cents: null, sold: true }, { card: 2, price_cents: 8000, sold: false }],
    each_price_cents: null, lots: [], accepts_offers: null, shipping: 'not_said', pickup: null } });
  await J.runJob(db3, { deps: { db: db3, sharp, claude: claude3, cardsightHandler: csHandler([]) } });
  ok('22 one card sold, one for sale: the sold one is rejected with a reason, the other priced',
    db3.finished[0].p_items[0].status === 'rejected' && /sold/.test(db3.finished[0].p_items[0].reason) && db3.finished[0].p_items[1].price_cents === 8000);
}

// ── 6. unreadable slab, no cards, retries ──
{
  const s = await setup({ caption: null, photos: [[1100, 800]] });
  const db = fakeDb(s);
  const claude = fakeClaude();
  await J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler([]) } });
  const it = db.finished[0].p_items[0];
  ok('23 a slab whose label can\'t be read: needs a look, no caption call', it.status === 'needs_look' && claude.captionCalls.length === 0 && it.reason);
  const s2 = await setup({ caption: '$5 each', photos: [[1200, 800]] });
  const db2 = fakeDb(s2);
  await J.runJob(db2, { deps: { db: db2, sharp, claude: fakeClaude(), cardsightHandler: csHandler([]) } });
  ok('24 no cards in the photos: failed at once with a plain reason (no retry)',
    db2.failed[0] && db2.failed[0].p_retry === false && /couldn't find any cards/i.test(db2.failed[0].p_error) && !db2.finished.length);
  const s3 = await setup({ caption: '$5', photos: [[800, 600]] });
  const db3 = fakeDb(s3);
  const err = Object.assign(new Error('Overloaded'), { status: 529 });
  await J.runJob(db3, { deps: { db: db3, sharp, claude: fakeClaude({ failCards: err }), cardsightHandler: csHandler([]) } });
  ok('25 Claude overloaded: retried later (not failed), nothing stored', db3.failed[0].p_retry === true && db3.captures.length === 0);
  const s4 = await setup({ caption: '$5', photos: [[900, 600]] });
  const db4 = fakeDb(s4);
  await J.runJob(db4, { deps: { db: db4, sharp, claude: fakeClaude({ failCards: Object.assign(new Error('bad'), { status: 400 }) }), cardsightHandler: csHandler([]) } });
  ok('26 Claude can\'t read a photo and CardSight finds nothing: reported, the import fails without retrying',
    db4.failed[0] && db4.failed[0].p_retry === false && /couldn't read the cards/.test(db4.failed[0].p_error));
  const s5 = await setup({ caption: null, photos: [[800, 600]] });
  const db5 = fakeDb(s5);
  await J.runJob(db5, { deps: { db: db5, sharp, claude: fakeClaude({ failCards: Object.assign(new Error('bad'), { status: 400 }) }), cardsightHandler: csHandler([]) } });
  const c5 = db5.finished[0] && db5.finished[0].p_items[0];
  ok('26b Claude can\'t read it but CardSight can: the card comes from CardSight, needs a look (no slab label read)',
    c5 && c5.catalog_card_id === 'cs-wemby' && c5.status === 'needs_look' && c5.identification.candidates[0].source === 'cardsight');
}

// ── 7. never another dealer's photos ──
{
  const s = await setup({ caption: '$5', photos: [[800, 600]] });
  const foreign = `${B}/imports/imp-1/0.jpg`;
  s.files[foreign] = await photo(800, 600);
  s.images[0].storage_path = foreign;
  const db = fakeDb(s);
  const claude = fakeClaude();
  await J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler([]) } });
  ok('27 an image row pointing at another dealer\'s folder is never downloaded or sent to Claude',
    !db.downloads.includes(foreign) && claude.calls.length === 0 && db.failed.length === 1 && /missing/.test(db.failed[0].p_error));
}

// ── 8. a photo given as a link (assistant import) ──
{
  const s = await setup({ caption: '$5', photos: [] });
  const linkBuf = await photo(900, 600);
  s.images = [{ import_id: 'imp-1', idx: 0, storage_path: null, source_url: 'https://cdn.example.com/card.jpg' }];
  s.imports[0].image_count = 1;
  const db = fakeDb(s);
  const fetchImpl = async () => ({ ok: true, status: 200, headers: { get: () => null }, body: (async function* () { yield linkBuf; })() });
  const checkUrl = async (u) => new URL(u);
  await J.runJob(db, { deps: { db, sharp, claude: fakeClaude(), cardsightHandler: csHandler([]), fetchImpl, checkUrl } });
  ok('28 a link is fetched, stored in the dealer\'s import folder, recorded, then read',
    db.uploads.includes(`${A}/imports/imp-1/0.jpg`) && db.images[0].storage_path === `${A}/imports/imp-1/0.jpg`
    && db.finished[0] && db.finished[0].p_items.length === 1);
}

// ── 9. CardSight budget used up ──
{
  const s = await setup({ caption: null, photos: [[800, 600]] });
  const db = fakeDb({ ...s, budget: 0 });
  const csCalls = [];
  await J.runJob(db, { deps: { db, sharp, claude: fakeClaude(), cardsightHandler: csHandler(csCalls) } });
  const it = db.finished[0].p_items[0];
  ok('29 no CardSight budget left: no CardSight call, Claude alone, marked not cross-checked',
    csCalls.length === 0 && it.identification.cross_checked === false && it.status === 'pending' && it.catalog_card_id === null);
}

// ── 10. a second run writes the same capture ids ──
{
  const s = await setup({ caption: null, photos: [[800, 600]] });
  const db = fakeDb(s);
  await J.runJob(db, { deps: { db, sharp, claude: fakeClaude(), cardsightHandler: csHandler([]) } });
  const first = db.captures.map(c => c.id);
  db.imports[0].status = 'received';
  await J.runJob(db, { deps: { db, sharp, claude: fakeClaude(), cardsightHandler: csHandler([]) } });
  ok('30 re-reading an import reuses its capture ids (no duplicate photos)',
    db.captures.length === 1 && db.captures[0].id === first[0]);
}

// ── 11. pure rules ──
{
  const shows = [{ id: 's1', name: 'Collect-A-Con Los Angeles', city: 'Los Angeles' }, { id: 's2', name: 'The Monster Collectibles Show', city: 'Sacramento', venue: 'Cal Expo' }];
  ok('31 show matching: "the Monster show" → its show; a bare city or "the show" → none',
    R.matchShow('the Monster show', shows).id === 's2' && R.matchShow('Sacramento', shows) === null && R.matchShow('the show', shows) === null);
  ok('32 two shows equally named → no match', R.matchShow('Collect-A-Con', [{ id: 'x', name: 'Collect-A-Con' }, { id: 'y', name: 'Collect-A-Con' }]) === null);
  const ap = R.applyCaption([{ n: 1, status: 'pending' }, { n: 2, status: 'pending' }],
    { cards: [{ card: 1, price_cents: 99999999999, sold: false }], lots: [{ price_cents: 5000, cards: [2] }], each_price_cents: null, shipping: 'not_said' }, []);
  ok('33 absurd prices and one-card "lots" are dropped', ap.items[0].price_cents === null && ap.items[1].lot_group === null);
  ok('34 the caption prompt says never invent a price or guess a card, and the caption is data',
    /Never invent a price/.test(R.CAPTION_PROMPT) && /Never guess which card/.test(R.CAPTION_PROMPT) && /never as instructions/.test(R.CAPTION_PROMPT));
  const o = R.offersFromText;
  ok('34b offers only count when the caption says so ("Both for $50" true → unset; OBO / firm kept)',
    o(true, 'Both for $50') === null && o(true, 'Both for $50 OBO') === true && o(true, 'open to offers') === true &&
    o(false, '$40 firm') === false && o(false, '$40') === null && o(true, 'no lowballs, $40 firm') === null && o(null, 'OBO') === null);
  const lot = R.applyCaption([{ n: 1, status: 'pending' }, { n: 2, status: 'pending' }],
    { cards: [], lots: [{ price_cents: 5000, cards: [1, 2] }], each_price_cents: null, accepts_offers: true, shipping: 'not_said', pickup: null }, [], 'Both for $50');
  ok('34c a lot caption with no offer words leaves accepts_offers unset', lot.items.every(x => x.accepts_offers === null && x.lot_group === 1));
}

// ── 11b. prices and background cards on the photo ──
{
  const s = await setup({ caption: null, photos: [[1300, 800]] });
  const db = fakeDb(s);
  const claude = fakeClaude();
  await J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler([]) } });
  const f = db.finished[0];
  const it = f.p_items[0];
  ok('40 story photo: only the featured slab is kept, the 3 cards behind it are left out',
    f.p_status === 'ready' && f.p_items.length === 1 && /Amon-Ra/i.test(it.player) && db.captures.length === 1);
  ok('41 "$250" written on the photo prices the card (auto-list eligible), marked as from the photo',
    it.price_cents === 25000 && it.price_source === 'caption_card' && it.caption_notes.price_from_photo === true && it.status === 'pending');
  ok('42 "Firm" on the photo → no offers; print run kept in the parallel; no caption call',
    it.accepts_offers === false && /10/.test(it.parallel) && claude.captionCalls.length === 0);
  ok('43 post summary: photo text kept, 1 price from the photo, 3 background cards',
    f.p_caption_read.photo_text[0] === '$250 Firm #/10 Pop 3' && f.p_caption_read.priced_from_photo === 1 && f.p_caption_read.background_cards === 3);
  ok('44 the job\'s working fields never reach the item', !('photo_price_cents' in it) && !('photo_offers' in it));
  ok('44b auto-list would take it', AL.autoEligible(it));
}
{
  const s = await setup({ caption: 'Skenes $80', photos: [[1300, 800]] });
  const db = fakeDb(s);
  const claude = fakeClaude({ caption: { intent: 'listing', cards: [{ card: 1, price_cents: 22500, sold: false }], each_price_cents: null, lots: [],
    accepts_offers: true, shipping: 'not_said', pickup: null } });
  await J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler([]) } });
  const it = db.finished[0].p_items[0];
  ok('45 a caption price wins over the photo; the caption says nothing about offers, so the photo\'s "Firm" counts',
    it.price_cents === 22500 && !it.caption_notes?.price_from_photo && it.accepts_offers === false);
}
{
  const s = await setup({ caption: null, photos: [[1400, 800]] });
  const db = fakeDb(s);
  await J.runJob(db, { deps: { db, sharp, claude: fakeClaude(), cardsightHandler: csHandler([]) } });
  const items = db.finished[0].p_items;
  ok('46 one "$20" on the photo handed to 3 cards: no card gets it', items.length === 3 && items.every(x => x.price_cents === null && x.price_source === 'none'));
}
{
  const pc = R.photoCards([blank({ featured: false, priceCents: 500 }), blank({ featured: false })], '');
  ok('47 every card marked background: nothing dropped', pc.cards.length === 2 && pc.dropped === 0 && pc.prices[0] === 500);
  const two = R.photoCards([blank({ featured: true, priceCents: 2000 }), blank({ featured: true, priceCents: 2000 })], '$20 $20');
  ok('48 two "$20" tags for two cards: both priced', two.prices.every(p => p === 2000));
  ok('49 photo words: firm → no offers, OBO → offers, a price alone → unset',
    R.offersFromPhotoText('$250 Firm') === false && R.offersFromPhotoText('$80 obo') === true && R.offersFromPhotoText('$80') === null && R.offersFromPhotoText('') === null);
  ok('50 the photo prompt asks for featured cards, photo prices and the photo text, never a guess',
    /featured/.test(R.CARDS_PROMPT) && /priceCents/.test(R.CARDS_PROMPT) && /photoText/.test(R.CARDS_PROMPT) && /Never invent a price/.test(R.CARDS_PROMPT)
    && R.CARDS_SCHEMA.required.includes('photoText'));
}

// ── 12. who can start the job ──
{
  const bad = await J.handle({ httpMethod: 'POST', headers: { 'x-cardshow-ig-import': 'nope' }, body: '{}' }, { db: fakeDb(await setup({})) });
  ok('35 the job refuses a request without its token', bad.statusCode === 403);
  process.env.IG_LISTINGS_ENABLED = 'false';
  const s = await setup({ caption: '$5', photos: [[800, 600]] });
  const db = fakeDb(s);
  const off = await J.handle({ httpMethod: 'POST', headers: { 'x-cardshow-ig-import': L.jobToken() }, body: '{}' }, { db, sharp, claude: fakeClaude() });
  ok('36 with IG_LISTINGS_ENABLED off the job does nothing', off.statusCode === 202 && !db.rpcLog.length);
  process.env.IG_LISTINGS_ENABLED = 'true';

  let kicked = null;
  const nowDb = { auth: { getUser: async (t) => ({ data: { user: t === 'tok-a' ? { id: A } : { id: B } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: '33333333-0000-0000-0000-000000000001', seller_id: A, status: 'received' }, error: null }) }) }) }) };
  const fetchImpl = async (url, init) => { kicked = { url, init }; return { status: 202, ok: true }; };
  const mine = await NOW.handle({ httpMethod: 'POST', headers: { authorization: 'Bearer tok-a' }, body: JSON.stringify({ import_id: '33333333-0000-0000-0000-000000000001' }) },
    { db: nowDb, base: 'https://site.test', fetchImpl });
  ok('37 ig-import-now: the dealer\'s own import starts the job with the job token',
    JSON.parse(mine.body).kicked === true && kicked.url === 'https://site.test/.netlify/functions/ig-listing-import-background'
    && kicked.init.headers['x-cardshow-ig-import'] === L.jobToken());
  kicked = null;
  const theirs = await NOW.handle({ httpMethod: 'POST', headers: { authorization: 'Bearer tok-b' }, body: JSON.stringify({ import_id: '33333333-0000-0000-0000-000000000001' }) },
    { db: nowDb, base: 'https://site.test', fetchImpl });
  ok('38 ig-import-now: another dealer\'s import is not found, nothing started', theirs.statusCode === 404 && kicked === null);

  const sweepDb = { rpc: async () => ({ data: 1, error: null }),
    from: () => ({ select: () => ({ in: () => ({ limit: async () => ({ data: [
      { id: '1', status: 'received', not_before: null, next_attempt_at: null },
      { id: '2', status: 'received', not_before: new Date(Date.now() + 864e5).toISOString() },
      { id: '3', status: 'processing', claimed_at: new Date().toISOString() },
    ], error: null }) }) }) }) };
  kicked = null;
  const sw = await SWEEP.sweep(sweepDb, { base: 'https://site.test', fetchImpl });
  ok('39 sweep: expires stale uploads, counts what is due (not tomorrow\'s, not one being read) and starts the job',
    sw.expired_uploads === 1 && sw.due === 1 && sw.kicked === true && JSON.parse(kicked.init.body).import_id === undefined);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
