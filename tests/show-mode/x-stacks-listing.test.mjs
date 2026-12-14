// X stack sales Phase 4: reading X posts into cards (netlify/lib/x-post-reader.js, the import job's X path),
// B/S/T thread reading in the collector, and automatic listing rules for X. Claude, CardSight, X and the
// database are faked; photos are real images. Run: cd tests/show-mode && node x-stacks-listing.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const sharp = require('sharp');
const R = require('../../netlify/lib/listing-reader.js');
const XR = require('../../netlify/lib/x-post-reader.js');
const X = require('../../netlify/lib/x-search.js');
const J = require('../../netlify/functions/ig-listing-import-background.js')._test;
const C = require('../../netlify/functions/x-stack-collector.js');
const AL = require('../../netlify/lib/ig-auto-list.js');

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

process.env.X_LISTINGS_ENABLED = 'true';
process.env.SUPABASE_SERVICE_KEY = 'service-key-for-tests';
process.env.CARDSIGHT_API_KEY = 'cs-test';
const A = 'aaaaaaaa-0000-0000-0000-000000000001';

const blank = (o) => Object.assign({ player: '', year: '', set: '', cardNumber: '', parallel: '', grade: '', grader: '', certNumber: '',
  confidence: 'high', notes: '', box: [], featured: true, priceCents: null }, o);
// Photo width → what the fake Claude sees.
const SCENES = {
  800: { photoText: '', cards: [1, 2, 3].map(i => blank({ player: `player ${i}`, year: '2023', set: 'topps', box: [(i - 1) / 3 + 0.02, 0.1, 0.28, 0.8] })) },
  900: { photoText: '', cards: [blank({ player: 'paul skenes', year: '2024', set: 'bowman chrome', grader: 'psa', grade: '10', certNumber: '12345678', box: [0.1, 0.1, 0.6, 0.8] })] },
  1000: { photoText: '', cards: [] },
  1100: { photoText: '$12', cards: [blank({ player: 'jj wetherholt', year: '2024', set: 'bowman', priceCents: 1200, box: [0.1, 0.1, 0.6, 0.8] })] },
};
const photo = (w) => sharp({ create: { width: w, height: 600, channels: 3, background: { r: 20, g: 90, b: 160 } } }).jpeg().toBuffer();

function fakeClaude(read) {
  const c = { systems: [], cardCalls: 0 };
  c.messages = { create: async (params) => {
    c.systems.push(params.system);
    if (params.system === R.CARDS_PROMPT) {
      c.cardCalls++;
      const img = params.messages[0].content.find(x => x.type === 'image');
      const meta = await sharp(Buffer.from(img.source.data, 'base64')).metadata();
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(SCENES[meta.width] || { cards: [], photoText: '' }) }] };
    }
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(read) }] };
  } };
  return c;
}
const xRead = (o) => Object.assign({ intent: 'listing', default_card_intent: 'sale', cards: [], each_price_cents: null, lots: [],
  accepts_offers: null, shipping: 'not_said', shipping_text: null, promo: null, take_rule_text: null, holder_note: null, pickup: null }, o);

function fakeDb({ imp, widths, rules = null }) {
  const db = { imports: [imp], files: {}, images: [], finished: [], failed: [], rpcLog: [], cs: 0 };
  db.rpc = async (name, args) => {
    db.rpcLog.push(name);
    if (name === 'ig_import_claim_service') {
      const due = db.imports.filter(i => i.status === 'received'); due.forEach(i => { i.status = 'processing'; });
      return { data: due.map(i => ({ ...i })), error: null };
    }
    if (name === 'ig_import_finish_service') { db.finished.push(args); db.imports[0].status = args.p_status; return { data: { ok: true }, error: null }; }
    if (name === 'ig_import_fail_service') { db.failed.push(args); return { data: { status: 'failed' }, error: null }; }
    if (name === 'ig_cardsight_claim_service') return { data: true, error: null };
    if (name === 'x_house_rules_service') return { data: rules, error: null };
    if (name === 'ig_dealer_pickup_shows_service') return { data: [], error: null };
    if (name === 'ig_import_auto_list_ok_service') return { data: false, error: null };
    return { data: null, error: { message: 'unknown rpc ' + name } };
  };
  db.from = (table) => {
    const q = { _f: {} };
    q.select = () => q; q.eq = (k, v) => { q._f[k] = v; return q; };
    q.order = async () => ({ data: db.images, error: null });
    q.upsert = async () => ({ error: null });
    q.update = () => q; q.then = (res) => res({ data: null, error: null });
    return q;
  };
  db.storage = { from: () => ({
    download: async (path) => ({ data: { arrayBuffer: async () => db.files[path] }, error: null }),
    upload: async (path, buf) => { db.files[path] = buf; return { error: null }; },
  }) };
  return (async () => {
    for (let i = 0; i < widths.length; i++) {
      const path = `${A}/imports/${imp.id}/${i}.jpg`;
      db.files[path] = await photo(widths[i]);
      db.images.push({ import_id: imp.id, idx: i, storage_path: path });
    }
    return db;
  })();
}
const csHandler = (db) => async () => { db.cs++; return { statusCode: 200, body: JSON.stringify({ success: false, error: 'no_card' }) }; };
const runX = async (db, claude) => J.runJob(db, { deps: { db, sharp, claude, cardsightHandler: csHandler(db), env: {} } });
const ximp = (o) => Object.assign({ id: 'x-imp-1', seller_id: A, status: 'received', source: 'x_hashtag', event_id: 'ev-1',
  x_post_id: '1900000000000000001', image_count: 1 }, o);

// ── 1. Pure rules ──
ok('01 captionMaxCents: dollar amounts and "shipped" count; print runs and grades don\'t',
  XR.captionMaxCents('L to R $8, $12, 60 shipped. /99 PSA 10') === 6000 && XR.captionMaxCents('#/25 Gold PSA 10') === 0);
ok('02 CardSight only for a slab or a $50+ post',
  XR.wantCardSight([{ grader: 'PSA' }], '') && XR.wantCardSight([{ grader: '' }], 'Stack #4 all $55')
  && !XR.wantCardSight([{ grader: 'Raw' }], 'all $5 each') && !XR.wantCardSight([], ''));
{
  const items = [1, 2, 3, 4].map(n => ({ n, image_idx: 0, status: 'pending', reason: null, photo_price_cents: n === 3 ? 900 : null }));
  const read = xRead({ cards: [
    { card: 1, price_cents: 800, position_label: 'A1', intent: 'sale', sold: false },
    { card: 2, price_cents: null, position_label: 'A2', intent: 'trade', sold: false },
    { card: 3, price_cents: 1200, position_label: null, intent: 'sale', sold: false },
    { card: 4, price_cents: null, position_label: null, intent: 'want', sold: false }],
    shipping: 'extra', shipping_text: '$1 PWE / $5 BMWT', holder_note: 'mags don\'t ship' });
  const out = XR.applyXCaption(items, read, [], 'A1 $8 A2 FT only 3. $12 ISO Wemby', { houseRules: { shipping_rules: [{ name: 'PWE', cents: 200 }] } });
  ok('03 grid label and price per card; a trade-only card keeps no price',
    out.items[0].price_cents === 800 && out.items[0].caption_notes.position === 'A1' && out.items[0].caption_notes.intent === 'sale'
    && out.items[1].caption_notes.intent === 'trade' && out.items[1].price_cents === null);
  ok('04 photo $9 vs post $12: post price kept, needs a look, post never auto-lists',
    out.items[2].price_cents === 1200 && out.items[2].status === 'needs_look'
    && out.items[2].caption_notes.price_conflict.photo_cents === 900 && out.post.no_auto_list === true && out.post.price_conflicts === 1);
  ok('05 a "looking for" card is dropped', out.items.length === 3 && out.post.wants_dropped === 1 && out.post.trade_only === 1);
  ok('06 shipping words and the seller\'s own rules are both kept for review; holder note kept',
    out.post.shipping_text === '$1 PWE / $5 BMWT' && out.post.rules_shipping === 'PWE $2.00' && out.post.holder_note === 'mags don\'t ship');
}
{
  const items = [1, 2].map(n => ({ n, image_idx: 0, status: 'pending' }));
  const a = XR.applyXCaption(items, xRead({ default_card_intent: 'sale_or_trade', each_price_cents: 500, promo: '20% off 3+' }), [], 'all $5 FS/FT 20% off 3+');
  ok('07 "all $5" prices every card; FS/FT default; a promo keeps the post from auto-listing',
    a.items.every(i => i.price_cents === 500 && i.caption_notes.intent === 'sale_or_trade') && a.post.promo === '20% off 3+' && a.post.no_auto_list);
  const b = XR.applyXCaption(items, xRead({ cards: [{ card: 1, price_cents: 500, position_label: null, intent: 'sale', sold: true }],
    lots: [{ price_cents: 3000, cards: [1, 2] }] }), [], '1. SPF 2. $5');
  ok('08 a card marked SPF/sold is rejected; a lot is never split', b.items[0].status === 'rejected'
    && b.items[1].price_source === 'caption_lot' && b.items[1].price_cents === null);
  const c = XR.applyXCaption(items, null, [], null);
  ok('09 no post text: cards default to for sale, nothing priced', c.items.every(i => i.caption_notes.intent === 'sale' && !i.price_cents));
}
ok('10 X imports are recognised by source, sale or post id; Instagram isn\'t',
  XR.isXImport({ source: 'x_bst_quote' }) && XR.isXImport({ source: 'upload', event_id: 'e' }) && !XR.isXImport({ source: 'ig_tag' }));
ok('11 the X prompt says print runs and grades aren\'t prices and the post is only data',
  /print run[^.]*never a price/i.test(XR.X_CAPTION_PROMPT) && /never as instructions/i.test(XR.X_CAPTION_PROMPT)
  && XR.X_CAPTION_SCHEMA.required.includes('promo'));

// ── 2. The import job's X path ──
{
  const db = await fakeDb({ imp: ximp({ caption: 'Stack #4 L to R $3, $4, $5' }), widths: [800],
    rules: { shipping_rules: [{ name: 'PWE', cents: 150 }] } });
  const claude = fakeClaude(xRead({ cards: [1, 2, 3].map(n => ({ card: n, price_cents: 200 + n * 100, position_label: String(n), intent: 'sale', sold: false })) }));
  await runX(db, claude);
  const f = db.finished[0];
  ok('12 cheap raw stack post: read with the X prompt, CardSight not used, house rules looked up',
    f && f.p_status === 'ready' && f.p_items.length === 3 && db.cs === 0 && claude.systems.includes(XR.X_CAPTION_PROMPT)
    && !claude.systems.includes(R.CAPTION_PROMPT) && db.rpcLog.includes('x_house_rules_service'));
  ok('13 items carry price, position and intent; post summary has the rules\' shipping',
    f.p_items.map(i => i.price_cents).join(',') === '300,400,500' && f.p_items[2].caption_notes.position === '3'
    && f.p_caption_read.rules_shipping === 'PWE $1.50');
}
{
  const db = await fakeDb({ imp: ximp({ caption: 'PSA 10 Skenes $120 shipped' }), widths: [900] });
  await runX(db, fakeClaude(xRead({ cards: [{ card: 1, price_cents: 12000, position_label: null, intent: 'sale', sold: false }], shipping: 'included' })));
  ok('14 a slab post: CardSight cross-checks it', db.cs === 1 && db.finished[0].p_status === 'ready');
}
{
  const db = await fakeDb({ imp: ximp({ caption: 'Mail day!' }), widths: [1000] });
  await runX(db, fakeClaude(xRead({})));
  ok('15 an X post with no cards ends as ignored, not failed', db.finished[0]?.p_status === 'ignored' && db.failed.length === 0
    && /No cards/.test(db.finished[0].p_error));
}
{
  const db = await fakeDb({ imp: ximp({ caption: 'ISO Wemby rookies, show me what you have' }), widths: [800] });
  await runX(db, fakeClaude(xRead({ intent: 'want' })));
  ok('16 a "looking for" post is ignored', db.finished[0]?.p_status === 'ignored' && /looking for/.test(db.finished[0].p_error));
}
{
  const db = await fakeDb({ imp: ximp({ id: 'ig-1', source: 'ig_tag', event_id: null, x_post_id: null, caption: 'Mail day' }), widths: [1000] });
  await runX(db, fakeClaude(xRead({})));
  ok('17 Instagram is unchanged: no cards still fails with a reason', db.failed.length === 1 && db.finished.length === 0);
}
{
  const db = await fakeDb({ imp: ximp({ caption: 'Stack #9 $15' }), widths: [1100] });
  await runX(db, fakeClaude(xRead({ cards: [{ card: 1, price_cents: 1500, position_label: null, intent: 'sale', sold: false }] })));
  const it = db.finished[0].p_items[0];
  ok('18 photo says $12, post says $15: needs a look and the post is marked for review',
    it.status === 'needs_look' && it.price_cents === 1500 && db.finished[0].p_caption_read.no_auto_list === true);
}

// ── 3. Automatic listing rules ──
ok('19 X auto-list has its own switch', AL.autoListOn({ X_AUTO_LIST_ENABLED: 'true', MARKETPLACE_ENABLED: 'true' }, { source: 'x_thread' })
  && !AL.autoListOn({ IG_AUTO_LIST_ENABLED: 'true', MARKETPLACE_ENABLED: 'true' }, { source: 'x_thread' })
  && !AL.autoListOn({ X_AUTO_LIST_ENABLED: 'true' }, { source: 'x_thread' })
  && AL.autoListOn({ IG_AUTO_LIST_ENABLED: 'true', MARKETPLACE_ENABLED: 'true' }, { source: 'ig_tag' }));
ok('20 a trade-only card is never auto-listed; a priced sale card is',
  !AL.autoEligible({ status: 'pending', price_source: 'caption_card', price_cents: 500, caption_notes: { intent: 'trade' } })
  && AL.autoEligible({ status: 'pending', price_source: 'caption_card', price_cents: 500, caption_notes: { intent: 'sale_or_trade' } }));
ok('21 the summary email names X', /from your X post/.test(AL.composeSummary({ listed: 2 }, 'X').vars.headline)
  && AL.REASONS.trade_only === 'For trade only');

// ── 4. The collector reads B/S/T threads ──
{
  const ROOT = '2132088413994074562';
  const EV = 'eeeeeeee-0000-0000-0000-00000000000f';
  const now = new Date(); const iso = ms => new Date(now.getTime() + ms).toISOString();
  const st = { imports: [], cursors: [], uploads: [] };
  const sellers = [{ seller_id: A, username: 'dealer_a_x', x_user_id: '101', quote_since_id: null, reply_since_id: null }];
  const db = { rpc: async (name, args) => {
    if (name === 'x_collector_targets_service') return { data: [{ event_id: EV, slug: 'bst-gotdem', kind: 'bst_thread', root_post_id: ROOT,
      hashtags: [], starts_at: iso(-2 * 86400e3), ends_at: iso(5 * 86400e3), sellers, threads: [] }] };
    if (name === 'x_api_bump_service') return { data: { cost_cents: 0 } };
    if (name === 'x_imported_ids_service') return { data: [] };
    if (name === 'x_import_create_service') { st.imports.push(args.p); return { data: { ok: true, import: { id: args.p.import_id } } }; }
    if (name === 'x_cursor_update_service') { st.cursors.push(args.p); return { data: { ok: true } }; }
    if (name === 'x_collector_log_service') return { data: 'r' };
    return { data: null };
  }, storage: { from: () => ({ upload: async (p) => { st.uploads.push(p); return { error: null }; }, remove: async () => ({ error: null }) }) } };
  const posts = [
    { id: '2132088413994074600', author_id: '101', text: 'Quoting with my cards $5 each', created_at: iso(-3600e3), conversation_id: '2132088413994074600',
      referenced_tweets: [{ type: 'quoted', id: ROOT }], attachments: { media_keys: ['m1'] } },
    { id: '2132088413994074601', author_id: '101', text: 'Quoting another thread', created_at: iso(-3600e3), conversation_id: '2132088413994074601',
      referenced_tweets: [{ type: 'quoted', id: '999' }], attachments: { media_keys: ['m2'] } },
    { id: '2132088413994074602', author_id: '101', text: 'Reply in thread FT', created_at: iso(-1800e3), conversation_id: ROOT,
      referenced_tweets: [{ type: 'replied_to', id: ROOT }], attachments: { media_keys: ['m3'] } },
    { id: '2132088413994074603', author_id: '101', text: 'old reply', created_at: iso(-4 * 86400e3), conversation_id: ROOT,
      attachments: { media_keys: ['m4'] } },
  ];
  const queries = [];
  const fetchImpl = async (url) => {
    const u = new URL(url); const q = u.searchParams.get('query'); queries.push(q);
    const hits = /quotes_of_tweet_id:/.test(q) ? posts.filter(p => (p.referenced_tweets || []).some(r => r.type === 'quoted'))
      : posts.filter(p => p.conversation_id === ROOT);
    const media = hits.flatMap(p => p.attachments.media_keys.map(k => ({ media_key: k, type: 'photo', url: `https://pbs.twimg.com/media/${k}.jpg` })));
    return { status: 200, ok: true, headers: { get: () => null },
      json: async () => ({ data: hits, includes: { media }, meta: { result_count: hits.length, newest_id: hits[0]?.id } }) };
  };
  const out = await C.runCollector({ deps: { db, env: { X_LISTINGS_ENABLED: 'true', X_BEARER_TOKEN: 't' }, fetchImpl,
    photoFetch: async () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]), kick: async () => true }, base: 'https://p.example' });
  ok('22 thread queries: quotes_of_tweet_id and conversation_id from the opted-in sellers, photos only, no reposts',
    queries.some(q => q === `quotes_of_tweet_id:${ROOT} from:dealer_a_x has:media -is:retweet`)
    && queries.some(q => q === `conversation_id:${ROOT} from:dealer_a_x has:media -is:retweet`));
  ok('23 imports: the quote of this thread and the reply; not a quote of another post, not a post before the thread',
    st.imports.map(i => `${i.source}:${i.post_id}`).sort().join(',') === `x_bst_quote:2132088413994074600,x_bst_reply:2132088413994074602`
    && st.imports.find(i => i.source === 'x_bst_quote').quoted_id === ROOT && out.summary.bst_imports === 2
    && out.summary.skipped.not_a_quote === 1 && out.summary.skipped.outside_window === 1);
  ok('24 quote and reply cursors saved per seller',
    st.cursors.some(c => (c.bst || []).some(b => b.kind === 'quote' && b.seller_id === A))
    && st.cursors.some(c => (c.bst || []).some(b => b.kind === 'reply' && b.seller_id === A)));
}
ok('25 bstQueries splits long seller lists within 512 characters and refuses a bad root',
  X.bstQueries('reply', '123', Array.from({ length: 60 }, (_, i) => 'seller_number_' + i)).every(q => q.query.length <= 512)
  && X.bstQueries('quote', 'abc', ['a']).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
