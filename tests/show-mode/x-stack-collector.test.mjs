// X stack sales Phase 3: the collector (netlify/functions/x-stack-collector.js) and the X search client, with X and
// the database faked. Run: node tests/show-mode/x-stack-collector.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const X = require('../../netlify/lib/x-search.js');
const C = require('../../netlify/functions/x-stack-collector.js');
const A = require('../../netlify/functions/x-stack-admin.js');

let pass = 0, fail = 0;
const ok = (label, cond) => { if (cond) { pass++; console.log('PASS ', label); } else { fail++; console.log('FAIL ', label); } };

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const EV = 'eeeeeeee-0000-0000-0000-00000000000e';
const A_ID = 'aaaaaaaa-0000-0000-0000-000000000001', C_ID = 'cccccccc-0000-0000-0000-000000000003';
const now = new Date();
const iso = ms => new Date(now.getTime() + ms).toISOString();

// ── A fake database: just the functions the collector calls ──
function fakeDb({ costCents = 0 } = {}) {
  const st = {
    sellers: [{ seller_id: A_ID, username: 'dealer_a_x', x_user_id: '101', since_id: null },
              { seller_id: C_ID, username: 'dealer_c_x', x_user_id: '103', since_id: '1800000000000000050' }],
    threads: [], imports: [], uploads: [], removed: [], cursors: [], runs: [], postReads: Math.round(costCents * 2), alert: false,
  };
  const rpc = async (name, args) => {
    if (name === 'x_collector_targets_service') return { data: [{ event_id: EV, slug: 'thfstack26', name: 'THF', hashtags: ['thfstack26'],
      starts_at: iso(-3600e3), ends_at: iso(2 * 86400e3), sellers: st.sellers.map(s => ({ ...s })), threads: st.threads.map(t => ({ ...t })) }] };
    if (name === 'x_api_bump_service') { st.postReads += args.p_post_reads; return { data: { cost_cents: Math.ceil(st.postReads * 0.5) } }; }
    if (name === 'x_imported_ids_service') return { data: args.p_ids.filter(id => st.imports.some(i => i.post_id === id)) };
    if (name === 'x_import_create_service') {
      const p = args.p;
      if (st.imports.some(i => i.post_id === p.post_id)) return { data: { ok: true, already: true } };
      const s = st.sellers.find(x => x.seller_id === p.seller_id);
      if (!s || s.x_user_id !== p.author_id) return { data: { error: 'not_joined' } };
      st.imports.push(p);
      let started = false;
      if (p.source === 'x_hashtag' && p.conversation_id === p.post_id) {
        st.threads.push({ conversation_id: p.post_id, seller_id: p.seller_id, since_id: p.post_id, created_at: now.toISOString() });
        started = true;
      }
      return { data: { ok: true, import: { id: p.import_id }, thread_started: started } };
    }
    if (name === 'x_cursor_update_service') {
      st.cursors.push(args.p);
      for (const c of args.p.sellers || []) { const s = st.sellers.find(x => x.seller_id === c.seller_id); if (s && c.since_id) s.since_id = X.newerId(s.since_id, c.since_id); }
      for (const c of args.p.threads || []) { const t = st.threads.find(x => x.conversation_id === c.conversation_id); if (t && c.since_id) t.since_id = X.newerId(t.since_id, c.since_id); }
      return { data: { ok: true } };
    }
    if (name === 'x_collector_log_service') { st.runs.push(args.p); return { data: 'run-id' }; }
    if (name === 'x_budget_alert_claim_service') { const first = !st.alert; st.alert = true; return { data: first }; }
    return { error: { message: 'unknown rpc ' + name } };
  };
  const storage = { from: () => ({
    upload: async (path) => { st.uploads.push(path); return { error: null }; },
    remove: async (paths) => { st.removed.push(...paths); return { error: null }; } }) };
  return { st, db: { rpc, storage } };
}

// ── A fake X: answers searches from a list of posts ──
function fakeX(posts, { status = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = new URL(url);
    const q = u.searchParams.get('query'); const since = u.searchParams.get('since_id');
    calls.push({ query: q, since_id: since, start_time: u.searchParams.get('start_time'), max_results: u.searchParams.get('max_results'),
      auth: true });
    if (status !== 200) return { status, ok: false, headers: { get: () => null }, json: async () => ({ title: 'nope' }) };
    const users = [...q.matchAll(/from:([A-Za-z0-9_]+)/g)].map(m => m[1]);
    const convs = [...q.matchAll(/conversation_id:([0-9]+)/g)].map(m => m[1]);
    const ids = { dealer_a_x: '101', dealer_c_x: '103', dealer_e_x: '105' };
    const hits = posts.filter(p => (p.always || users.map(x => ids[x]).includes(p.author_id))
      && (!since || BigInt(p.id) > BigInt(since))
      && (convs.length ? convs.includes(p.conversation_id) : /#thfstack26/i.test(p.text)));
    const media = hits.flatMap(p => (p.attachments?.media_keys || []).map(k => ({ media_key: k, type: k.startsWith('v') ? 'video' : 'photo',
      url: `https://pbs.twimg.com/media/${k}.jpg?format=jpg&name=small`, preview_image_url: `https://pbs.twimg.com/thumb/${k}.jpg`, width: 1200, height: 900 })));
    const sorted = hits.slice().sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1));
    return { status: 200, ok: true, headers: { get: () => null },
      json: async () => ({ data: sorted.length ? sorted : undefined, includes: { media }, meta: { result_count: sorted.length, newest_id: sorted[0]?.id } }) };
  };
  return { calls, fetchImpl };
}

const ENV = { X_LISTINGS_ENABLED: 'true', X_BEARER_TOKEN: 'test-bearer', X_DAILY_BUDGET_USD: '5' };
const post = (id, author, text, extra = {}) => Object.assign({ id, author_id: author, text, created_at: iso(-600e3),
  conversation_id: id, attachments: { media_keys: ['m' + id] } }, extra);

async function run(db, x, more = {}) {
  const kicks = [];
  const out = await C.runCollector({ deps: Object.assign({ db, env: ENV, fetchImpl: x.fetchImpl, photoFetch: async () => JPEG,
    kick: async (base) => { kicks.push(base); return true; }, sendAlert: async () => true }, more), base: 'https://preview.example' });
  return { out, kicks };
}

// ── Query building ──
{
  const q = X.hashtagQueries(['#THFstack26', 'evilstacks'], ['dealer_a_x', '@dealer_c_x']);
  ok('01 hashtag query: tags, from:, photos only, no reposts', q.length === 1
    && q[0].query === '(#thfstack26 OR #evilstacks) (from:dealer_a_x OR from:dealer_c_x) has:media -is:retweet');
  const many = Array.from({ length: 40 }, (_, i) => `seller_no_${String(i).padStart(2, '0')}`);
  const split = X.hashtagQueries(['thfstack26'], many);
  ok('02 a big sale is split into queries of at most 512 characters, every seller once',
    split.length > 1 && split.every(s => s.query.length <= 512) && split.flatMap(s => s.usernames).length === 40);
  const tq = X.threadQueries('dealer_a_x', Array.from({ length: 30 }, (_, i) => String(1800000000000000000n + BigInt(i))));
  ok('03 thread queries: conversation_id groups from the seller, ≤512', tq.length >= 2 && tq.every(t => t.query.length <= 512
    && t.query.endsWith(' from:dealer_a_x has:media -is:retweet')));
  const media = new Map([['p1', { type: 'photo', url: 'https://pbs.twimg.com/media/A.jpg?format=jpg&name=small' }],
    ['v1', { type: 'video', preview_image_url: 'https://pbs.twimg.com/ext_tw_video_thumb/B.jpg' }],
    ['e1', { type: 'photo', url: 'https://evil.example/x.jpg' }]]);
  const urls = X.photoUrls({ attachments: { media_keys: ['p1', 'v1', 'e1'] } }, media);
  ok('04 photos at the large size, a video’s preview, other hosts ignored', urls.length === 2
    && urls[0].url === 'https://pbs.twimg.com/media/A.jpg?name=large' && urls[1].url.includes('ext_tw_video_thumb'));
  ok('05 long posts: note_tweet text', X.postText({ text: 'short…', note_tweet: { text: 'the whole price list' } }) === 'the whole price list');
  ok('06 ids compared as numbers', X.newerId('999', '1800000000000000001') === '1800000000000000001' && X.olderId('999', '1800000000000000001') === '999');
}

// ── A run ──
{
  const posts = [
    post('1800000000000000101', '101', 'Stack #16 #THFstack26 1. Wemby $8'),
    post('1800000000000000102', '105', 'Not joined #THFstack26', { always: true }),
    post('1800000000000000103', '101', 'RT #THFstack26', { referenced_tweets: [{ type: 'retweeted', id: '1' }] }),
    post('1800000000000000104', '101', 'old one #THFstack26', { created_at: iso(-5 * 86400e3) }),
    post('1800000000000000040', '103', 'Before C’s cursor #THFstack26'),
    post('1800000000000000105', '103', 'C new #THFstack26', { conversation_id: '1700000000000000000' }),
  ];
  const { st, db } = fakeDb();
  const x = fakeX(posts);
  const { out, kicks } = await run(db, x);
  const s = out.summary;
  ok('07 the joined sellers’ new posts are imported once (A’s post, C’s reply elsewhere)',
    st.imports.map(i => i.post_id).sort().join(',') === '1800000000000000101,1800000000000000105' && s.imported === 2);
  ok('08 not joined, reposts and posts before the window are skipped',
    s.skipped.not_joined >= 1 && s.skipped.retweet === 1 && s.skipped.outside_window === 1);
  ok('09 C (cursor) and A (no cursor) are read in separate queries: since_id vs start_time',
    x.calls.some(c => c.query.includes('from:dealer_c_x') && !c.query.includes('dealer_a_x') && c.since_id === '1800000000000000050')
    && x.calls.some(c => c.query.includes('from:dealer_a_x') && !c.query.includes('dealer_c_x') && c.start_time && !c.since_id));
  const imp = st.imports.find(i => i.post_id === '1800000000000000101');
  ok('10 the import: x_hashtag, event, author, cleaned link, text, photos in the seller’s import folder',
    imp.source === 'x_hashtag' && imp.event_id === EV && imp.author_id === '101'
    && imp.permalink === 'https://x.com/dealer_a_x/status/1800000000000000101' && imp.caption.startsWith('Stack #16')
    && imp.images.length === 1 && imp.images[0].path === `${A_ID}/imports/${imp.import_id}/0.jpg` && st.uploads.length === 2);
  ok('11 cursors move to the newest post of each query', st.sellers.find(x => x.seller_id === A_ID).since_id === '1800000000000000104'
    && st.sellers.find(x => x.seller_id === C_ID).since_id === '1800000000000000105');
  ok('12 A’s post started a followed thread; C’s reply in someone else’s thread didn’t',
    st.threads.length === 1 && st.threads[0].conversation_id === '1800000000000000101');
  ok('13 the import job is started once; the run is logged with reads and cost',
    kicks.length === 1 && kicks[0] === 'https://preview.example' && st.runs.length === 1 && st.runs[0].posts_read === s.posts_read
    && s.cost_cents === Math.ceil(s.posts_read * 0.5) && st.runs[0].trigger === 'schedule');

  // Second run: the thread reply arrives; nothing old comes back.
  posts.push(post('1800000000000000110', '101', 'more cards, no hashtag', { conversation_id: '1800000000000000101' }));
  posts.push(post('1800000000000000111', '103', 'C replying in A’s thread', { conversation_id: '1800000000000000101' }));
  const before = x.calls.length;
  const r2 = await run(db, x);
  ok('14 second run: since_id for both sellers now (no start_time)', x.calls.slice(before).filter(c => c.query.includes('#thfstack26'))
    .every(c => c.since_id && !c.start_time));
  ok('15 the seller’s own thread reply is imported as x_thread; nothing imported twice',
    r2.out.summary.thread_imports === 1 && st.imports.filter(i => i.post_id === '1800000000000000110' && i.source === 'x_thread').length === 1
    && new Set(st.imports.map(i => i.post_id)).size === st.imports.length);
  ok('16 someone else’s reply in the thread isn’t (the thread query only asks for the seller)',
    !st.imports.some(i => i.post_id === '1800000000000000111'));
  ok('17 the thread cursor moved to the reply', st.threads[0].since_id === '1800000000000000110');
  const r3 = await run(db, x);
  ok('18 a third run reads nothing new and starts no job', r3.out.summary.imported === 0 && r3.kicks.length === 0 && r3.out.summary.posts_read === 0);
}

// ── Failures ──
{
  const { st, db } = fakeDb();
  const x = fakeX([post('1800000000000000201', '101', '#THFstack26 cards')]);
  const { out } = await run(db, x, { photoFetch: async () => { throw new Error('timeout'); } });
  ok('19 a photo that fails to download: nothing stored, the cursor stays for next time',
    st.imports.length === 0 && out.summary.skipped.photo_failed === 1 && st.sellers.find(s => s.seller_id === A_ID).since_id === null);
  const again = await run(db, x);
  ok('20 next run picks it up', st.imports.length === 1 && again.out.summary.imported === 1);
}
{
  const { st, db } = fakeDb({ costCents: 498 });
  const x = fakeX([post('1800000000000000301', '101', '#THFstack26 cards')]);
  let alerts = 0;
  const { out } = await run(db, x, { sendAlert: async () => { alerts++; return true; } });
  ok('21 at the daily budget: no request, stopped "budget", one alert', x.calls.length === 0 && out.summary.stopped === 'budget' && alerts === 1);
  const r2 = await run(db, x, { sendAlert: async () => { alerts++; return true; } });
  ok('22 the alert is sent once a day', r2.out.summary.stopped === 'budget' && alerts === 1 && st.runs.length === 2);
}
{
  const { db } = fakeDb({ costCents: 470 });
  const x = fakeX([post('1800000000000000401', '101', '#THFstack26 cards')]);
  await run(db, x);
  ok('23 close to the budget, fewer results are asked for', Number(x.calls[0].max_results) === 60);
}
{
  const { st, db } = fakeDb();
  const x = fakeX([], { status: 401 });
  const { out } = await run(db, x);
  ok('24 X refuses the token: stopped "x_auth", logged', out.summary.stopped === 'x_auth' && st.runs.length === 1 && !out.ok);
}
{
  const { db } = fakeDb();
  const x = fakeX([]);
  const off = await C.runCollector({ deps: { db, env: { X_BEARER_TOKEN: 'b' }, fetchImpl: x.fetchImpl } });
  const noKey = await C.runCollector({ deps: { db, env: { X_LISTINGS_ENABLED: 'true' }, fetchImpl: x.fetchImpl } });
  ok('25 switched off / no bearer token: nothing read', off.skipped && noKey.skipped && x.calls.length === 0);
}
{
  const { st, db } = fakeDb();
  st.sellers = [];
  const x = fakeX([]);
  const { out } = await run(db, x);
  ok('26 no joined sellers: no request, no log row', x.calls.length === 0 && st.runs.length === 0 && out.ok);
}

// ── Admin ──
{
  const { db } = fakeDb();
  const denied = await A.handle({ httpMethod: 'POST', headers: {}, body: '{"action":"status"}' }, { db: Object.assign({}, db,
    { auth: { getUser: async () => ({ data: { user: null } }) } }), env: ENV });
  ok('27 admin: not signed in as the platform owner → 403', denied.statusCode === 403);
  let ran = null;
  const res = await A.handle({ httpMethod: 'POST', body: '{"action":"collect"}' }, { db, env: ENV, skipAuth: true,
    runCollector: async (o) => { ran = o; return { ok: true, summary: { imported: 0 } }; } });
  ok('28 admin "Check X now": a manual run with a short budget', res.statusCode === 200 && ran.trigger === 'manual' && ran.budgetMs <= 8000);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
