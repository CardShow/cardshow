// Show vendor directory, Phase 1: the parse job (show-vendors-parse-background.js), the admin API and the shared
// helpers, with the database, Instagram (Graph) and Claude faked. Run: node show-vendors.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
process.env.SUPABASE_SERVICE_KEY = 'svc-key';
process.env.SUPABASE_URL = 'https://x.supabase.co';
process.env.SHOW_VENDORS_ENABLED = 'true';
process.env.IG_ACCESS_TOKEN = 'EAAtoken123456';
process.env.IG_USER_ID = '17841424832601680';
const G = require('../../netlify/lib/meta-graph.js');
const SV = require('../../netlify/lib/show-vendors.js');
const { _test: J } = require('../../netlify/functions/show-vendors-parse-background.js');
const { _test: A } = require('../../netlify/functions/show-vendors-api.js');
const { _test: C } = require('../../netlify/functions/show-vendors-collector.js');

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };

// ── A tiny chainable fake of the parts of supabase-js the job uses ─────────────────────────────────────────────
function fakeDb(tables, { files = {}, match = { show_id: 'sv_socal', method: 'name', score: 0.9, candidates: [] }, rpcs = {} } = {}) {
  const log = [];
  function q(table) {
    const st = { table, filters: [], op: 'select', vals: null };
    const rows = () => (tables[table] || []).filter(r => st.filters.every(f => f(r)));
    const api = {
      select() { return api; },
      order() { return api; },
      limit() { return api; },
      insert(vals) { st.op = 'insert'; (tables[table] = tables[table] || []).push(vals); log.push({ table, insert: vals }); return api; },
      eq(k, v) { st.filters.push(r => r[k] === v); return api; },
      in(k, vs) { st.filters.push(r => vs.includes(r[k])); return api; },
      update(vals) { st.op = 'update'; st.vals = vals; return api; },
      maybeSingle: async () => ({ data: rows()[0] || null, error: null }),
      then(res, rej) {
        let out;
        if (st.op === 'insert') out = { data: null, error: null };
        else if (st.op === 'update') {
          const hit = rows();
          if (st.vals.external_id && (tables[table] || []).some(r => r.external_id === st.vals.external_id && !hit.includes(r))) {
            out = { data: null, error: { message: 'duplicate key' } };
          } else { hit.forEach(r => Object.assign(r, st.vals)); log.push({ table, update: st.vals }); out = { data: hit, error: null }; }
        } else out = { data: rows(), error: null };
        return Promise.resolve(out).then(res, rej);
      },
    };
    return api;
  }
  return {
    log, tables,
    from: q,
    rpc: async (fn, args) => { log.push({ rpc: fn, args }); if (rpcs[fn]) return { data: await rpcs[fn](args), error: null };
      return fn === 'show_vendors_match_show' ? { data: match, error: null } : { data: null, error: null }; },
    storage: { from: (b) => ({ download: async (p) => { log.push({ download: b + '/' + p });
      return files[p] ? { data: { arrayBuffer: async () => files[p] }, error: null } : { data: null, error: { message: 'nf' } }; } }) },
  };
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function fakeClaude(parseAnswer, catAnswer = { vendors: [] }) {
  const calls = [];
  return { calls, messages: { create: async (req) => {
    calls.push(req);
    if (req.model === SV.PARSE_MODEL) {
      if (parseAnswer instanceof Error) throw parseAnswer;
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(parseAnswer) }] };
    }
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(catAnswer) }] };
  } } };
}
function fakeGraph(accounts, { throwErr = null } = {}) {
  const calls = [];
  return { calls, graphGet: async (path, params) => {
    calls.push(params.fields);
    if (throwErr) throw throwErr;
    const u = params.fields.match(/username\(([^)]+)\)/)[1];
    if (!accounts[u]) { const e = new G.GraphError('Invalid user id'); e.code = 110; throw e; }
    return { business_discovery: accounts[u] };
  } };
}
const announcement = (vendors, show = {}) => ({ is_vendor_announcement: true, confidence: 0.93,
  show: Object.assign({ name: 'SoCal Card Con', date_from: '2026-12-11', date_to: '2026-12-13', venue: 'Anaheim Convention Center', city: 'Anaheim', state: 'CA' }, show),
  show_notes: 'All things sports and TCG', vendors });
const basePost = (over = {}) => Object.assign({ id: 'a0000000-0000-0000-0000-000000000001', organizer_id: 'o1', intake: 'link',
  permalink: 'https://www.instagram.com/p/ABCDE1/', caption: null, status: 'new', attempts: 0, image_paths: [], created_at: '2026-12-09T10:00:00Z' }, over);

// ── Helpers ───────────────────────────────────────────────────────────────────────────────────────────────────
ok('01 cleanHandle', SV.cleanHandle('@ZCards') === 'zcards' && SV.cleanHandle('https://instagram.com/zcards/') === 'zcards'
  && SV.cleanHandle('two words') === null && SV.cleanHandle('.bad') === null);
ok('02 shortcodeOf', SV.shortcodeOf('https://www.instagram.com/reel/ABCDE1/?igsh=1') === 'ABCDE1'
  && SV.shortcodeOf('https://www.instagram.com/socalcardcon/p/XYZ123/') === 'XYZ123' && SV.shortcodeOf('https://x.com/p/ABCDE1') === null);
const cleaned = SV.cleanVendors([{ handle: '@ZCards', name: 'Z', evidence: 'caption', category_hint: 'sports' },
  { handle: 'zcards', name: 'dup', evidence: 'image', category_hint: 'unknown' }, { handle: 'socalcardcon', name: 'org' },
  { handle: 'cardshow.io', name: 'us' }, { handle: '', name: 'Joe\'s Cards', evidence: 'image', category_hint: 'unknown' }], 'socalcardcon');
ok('03 cleanVendors drops the organizer, CardShow and duplicates; keeps a name-only vendor',
  cleaned.length === 2 && cleaned[0].handle === 'zcards' && cleaned[1].handle === null && cleaned[1].category_hint === null);
ok('04 cleanShow', (() => { const s = SV.cleanShow({ name: ' X ', date_from: '2026-12-11', date_to: '', state: 'ca', city: '' });
  return s.name === 'X' && s.date_to === '2026-12-11' && s.state === 'CA' && s.city === null; })());
ok('05 suggestedStatus', SV.suggestedStatus({ handle: 'a', found: true, evidence: 'caption' }) === 'confirmed'
  && SV.suggestedStatus({ handle: 'a', found: true, evidence: 'image' }) === 'likely'
  && SV.suggestedStatus({ handle: 'a', found: false, evidence: 'caption' }) === 'likely');

// ── A link post: found through business discovery, vendors looked up and categorized ─────────────────────────
{
  const tables = { organizer_posts: [basePost()], organizer_accounts: [{ id: 'o1', username: 'socalcardcon' }], vendor_profiles: [] };
  const db = fakeDb(tables);
  const graph = fakeGraph({
    socalcardcon: { id: '9001', username: 'socalcardcon', name: 'SoCal Card Con', media: { data: [
      { id: 'm1', permalink: 'https://www.instagram.com/p/OTHER1/', caption: 'other', media_type: 'IMAGE', media_url: 'https://cdn.example/1.jpg' },
      { id: 'm2', permalink: 'https://www.instagram.com/p/ABCDE1/', caption: 'Vendor spotlight! Welcome zcards and pokepals', timestamp: '2026-12-08T18:00:00+0000',
        media_type: 'CAROUSEL_ALBUM', children: { data: [{ media_type: 'IMAGE', media_url: 'https://cdn.example/a.jpg' }, { media_type: 'VIDEO', media_url: 'https://cdn.example/v.mp4' }] } }] } },
    zcards: { id: '77', username: 'zcards', name: 'Z Cards', biography: 'Vintage baseball + Pokémon', website: 'https://z.example', media: { data: [{ caption: '1952 Topps Mantle' }] } },
  });
  const claude = fakeClaude(announcement([{ handle: 'zcards', name: 'Z Cards', evidence: 'caption', category_hint: 'unknown' },
    { handle: 'pokepals', name: 'Poke Pals', evidence: 'caption', category_hint: 'tcg' },
    { handle: 'socalcardcon', name: 'org', evidence: 'caption', category_hint: 'unknown' }]),
    { vendors: [{ username: 'zcards', categories: ['sports', 'tcg'], confidence: 0.9 }] });
  const fetched = [];
  const r = await J.processPost(db, basePost().id, { client: claude, graph,
    fetchImpl: async (u) => { fetched.push(u); return { status: 200, ok: true, headers: new Map([['content-length', '8']]), body: [JPEG] }; },
    checkUrl: async (u) => new URL(u) });
  const p = tables.organizer_posts[0];
  ok('06 link post read: status review, caption + media id saved', r.ok && p.status === 'review' && p.external_id === 'm2'
    && p.caption.startsWith('Vendor spotlight') && p.posted_at === '2026-12-08T18:00:00+0000');
  ok('07 only the carousel\'s images are fetched (video skipped)', fetched.length === 1 && fetched[0] === 'https://cdn.example/a.jpg');
  ok('08 Claude got the photo + caption, told the post date', claude.calls[0].messages[0].content[0].type === 'image'
    && /Post date: 2026-12-08/.test(claude.calls[0].messages[0].content[1].text));
  const vz = p.parsed.vendors.find(v => v.handle === 'zcards'), vp = p.parsed.vendors.find(v => v.handle === 'pokepals');
  ok('09 organizer dropped from vendors', p.parsed.vendors.length === 2);
  ok('10 found vendor: profile + categories + confirmed', vz.found && vz.display_name === 'Z Cards' && vz.bio.includes('baseball')
    && vz.categories.join() === 'sports,tcg' && vz.suggested_status === 'confirmed');
  ok('11 not-found vendor: post hint, likely', !vp.found && vp.categories.join() === 'tcg' && vp.suggested_status === 'likely');
  ok('12 show matched through the database', p.matched_show_id === 'sv_socal'
    && db.log.some(x => x.rpc === 'show_vendors_match_show' && x.args.p.city === 'Anaheim' && x.args.p.organizer_id === 'o1'));
  ok('13 organizer account details saved', db.log.some(x => x.table === 'organizer_accounts' && x.update.ig_user_id === '9001'));
  ok('14 only one categorize call, only for the vendor that was found',
    claude.calls.length === 2 && /zcards/.test(claude.calls[1].messages[0].content) && !/pokepals/.test(claude.calls[1].messages[0].content));
}

// ── A recently checked vendor is reused (no Instagram call, no categorize call) ──────────────────────────────
{
  const tables = { organizer_posts: [basePost({ intake: 'screenshot', caption: 'Welcome zcards!', permalink: null })],
    organizer_accounts: [{ id: 'o1', username: 'socalcardcon' }],
    vendor_profiles: [{ username: 'zcards', display_name: 'Z Cards', is_professional: true, categories: ['sports'], category_confidence: 0.8,
      categories_checked_at: new Date().toISOString() }] };
  const db = fakeDb(tables);
  const graph = fakeGraph({});
  const claude = fakeClaude(announcement([{ handle: 'zcards', name: 'Z', evidence: 'caption', category_hint: 'unknown' }]));
  await J.processPost(db, basePost().id, { client: claude, graph });
  const v = tables.organizer_posts[0].parsed.vendors[0];
  ok('15 cached vendor reused: no lookup, no categorize', graph.calls.length === 0 && claude.calls.length === 1
    && v.from_cache && v.categories.join() === 'sports' && v.suggested_status === 'confirmed');
}

// ── Screenshots: only the post's own folder is read ──────────────────────────────────────────────────────────
{
  const id = 'a0000000-0000-0000-0000-000000000002';
  const tables = { organizer_posts: [basePost({ id, intake: 'screenshot', permalink: null, caption: null,
    image_paths: [`${id}/0.jpg`, 'someone-else/1.jpg'] })], organizer_accounts: [{ id: 'o1', username: 'wche' }], vendor_profiles: [] };
  const db = fakeDb(tables, { files: { [`${id}/0.jpg`]: JPEG, 'someone-else/1.jpg': JPEG } });
  const claude = fakeClaude(announcement([]));
  await J.processPost(db, id, { client: claude, graph: fakeGraph({}) });
  ok('16 screenshots: only this post\'s folder downloaded', db.log.filter(x => x.download).length === 1
    && db.log.some(x => x.download === `show-vendor-posts/${id}/0.jpg`) && claude.calls[0].messages[0].content.filter(c => c.type === 'image').length === 1);
}

// ── Failures ──────────────────────────────────────────────────────────────────────────────────────────────────
{
  const tables = { organizer_posts: [basePost()], organizer_accounts: [{ id: 'o1', username: 'socalcardcon' }], vendor_profiles: [] };
  const graph = fakeGraph({ socalcardcon: { id: '9', media: { data: [] } } });
  const r = await J.processPost(fakeDb(tables), basePost().id, { client: fakeClaude(announcement([])), graph });
  ok('17 link not in recent posts → failed with a plain reason', r.failed === 'post_not_in_recent'
    && tables.organizer_posts[0].status === 'failed' && /recent posts/.test(tables.organizer_posts[0].error));
}
{
  // Post on the second page of 50: found by paging (media.after(cursor)).
  const p1 = Array.from({ length: 50 }, (_, i) => ({ id: 'm' + i, permalink: 'https://www.instagram.com/p/OLD' + i + '/', timestamp: '2026-12-09T10:00:00Z' }));
  const target = { id: 'm99', permalink: 'https://www.instagram.com/p/ABCDE1/', caption: 'Welcome zcards_ca', media_type: 'IMAGE', media_url: 'https://scontent.cdninstagram.com/x.jpg', timestamp: '2026-12-01T10:00:00Z' };
  const calls = [];
  const graph = { calls, graphGet: async (path, params) => {
    calls.push(params.fields);
    if (/media\.after\(CUR1\)/.test(params.fields)) return { business_discovery: { id: '9', media: { data: [target], paging: { cursors: { after: 'CUR2' } } } } };
    return { business_discovery: { id: '9', name: 'SoCal', media: { data: p1, paging: { cursors: { after: 'CUR1' }, next: 'x' } } } };
  } };
  const f = await SV.findPost('socalcardcon', 'https://www.instagram.com/p/ABCDE1/?gwpx=abc', graph);
  ok('17b a post past the newest 50 is found on the next page', f.ok && f.post.external_id === 'm99' && calls.length === 2);
  const g2 = { graphGet: async (path, params) => /after/.test(params.fields)
      ? { business_discovery: { id: '9', media: { data: [{ id: 'z', permalink: 'https://www.instagram.com/p/ZZZZZ/', timestamp: '2026-11-20T10:00:00Z' }] } } }
      : { business_discovery: { id: '9', media: { data: p1, paging: { cursors: { after: 'CUR1' }, next: 'x' } } } } };
  const f2 = await SV.findPost('socalcardcon', 'https://www.instagram.com/p/NOPE1/', g2);
  ok('17c not found: says how many posts were checked and how far back', !f2.ok && f2.checked === 51 && f2.oldest === '2026-11-20T10:00:00Z');
}
{
  const tables = { organizer_posts: [basePost()], organizer_accounts: [{ id: 'o1', username: 'personalacct' }], vendor_profiles: [] };
  const r = await J.processPost(fakeDb(tables), basePost().id, { client: fakeClaude(announcement([])), graph: fakeGraph({}) });
  ok('18 organizer not a professional account → failed', r.failed === 'organizer_not_found' && /personal account/.test(tables.organizer_posts[0].error));
}
{
  const tables = { organizer_posts: [basePost({ intake: 'screenshot', caption: 'Welcome a1, b2, c3', permalink: null })],
    organizer_accounts: [{ id: 'o1', username: 'org' }], vendor_profiles: [] };
  const tok = new G.TokenError('bad token EAAtoken123456'); tok.code = 190;
  const graph = fakeGraph({}, { throwErr: tok });
  await J.processPost(fakeDb(tables), basePost().id, { client: fakeClaude(announcement([
    { handle: 'a1', name: '', evidence: 'caption', category_hint: 'unknown' }, { handle: 'b2', name: '', evidence: 'caption', category_hint: 'unknown' },
    { handle: 'c3', name: '', evidence: 'caption', category_hint: 'unknown' }])), graph });
  const p = tables.organizer_posts[0];
  ok('19 token refused: lookups stop, post still reaches review with a note, all likely',
    p.status === 'review' && p.parsed.notes.some(n => /token/.test(n)) && p.parsed.vendors.every(v => v.suggested_status === 'likely')
    && !JSON.stringify(p.parsed).includes('EAAtoken123456'));
}
{
  const tables = { organizer_posts: [basePost({ intake: 'screenshot', caption: 'hi', permalink: null })],
    organizer_accounts: [{ id: 'o1', username: 'org' }], vendor_profiles: [] };
  const e = new Error('overloaded'); e.status = 529;
  await J.processPost(fakeDb(tables), basePost().id, { client: fakeClaude(e), graph: fakeGraph({}) });
  ok('20 Claude busy → failed, "Read again"', tables.organizer_posts[0].status === 'failed' && /Read again/.test(tables.organizer_posts[0].error));
}
{
  const tables = { organizer_posts: [basePost({ status: 'published' })], organizer_accounts: [{ id: 'o1', username: 'org' }], vendor_profiles: [] };
  const claude = fakeClaude(announcement([]));
  const r = await J.processPost(fakeDb(tables), basePost().id, { client: claude, graph: fakeGraph({}) });
  ok('21 a published post isn\'t read again', r.skipped === 'published' && claude.calls.length === 0);
}
{
  delete process.env.IG_ACCESS_TOKEN;
  const tables = { organizer_posts: [basePost()], organizer_accounts: [{ id: 'o1', username: 'org' }], vendor_profiles: [] };
  const r = await J.processPost(fakeDb(tables), basePost().id, { client: fakeClaude(announcement([])), graph: fakeGraph({}) });
  ok('22 no Instagram token: link posts fail with "paste the caption"', r.failed === 'instagram_not_configured'
    && /Paste the caption/.test(tables.organizer_posts[0].error));
  process.env.IG_ACCESS_TOKEN = 'EAAtoken123456';
}

// ── The job's door ────────────────────────────────────────────────────────────────────────────────────────────
{
  const db = fakeDb({ organizer_posts: [], organizer_accounts: [], vendor_profiles: [] });
  const bad = await J.handle({ httpMethod: 'POST', headers: { 'x-cardshow-show-vendors': 'nope' }, body: '{"post_id":"a0000000-0000-0000-0000-000000000001"}' }, { db });
  const good = await J.handle({ httpMethod: 'POST', headers: { 'x-cardshow-show-vendors': SV.jobToken('svc-key') }, body: '{"post_id":"a0000000-0000-0000-0000-000000000001"}' }, { db, client: fakeClaude({}) });
  ok('23 job refuses a wrong token, accepts the right one', bad.statusCode === 401 && good.statusCode === 200);
  process.env.SHOW_VENDORS_ENABLED = 'false';
  const off = await J.handle({ httpMethod: 'POST', headers: { 'x-cardshow-show-vendors': SV.jobToken('svc-key') }, body: '{}' }, { db });
  ok('24 job does nothing when SHOW_VENDORS_ENABLED is off', /disabled/.test(off.body));
  const apiOff = await A.handle({ httpMethod: 'POST', headers: {}, body: '{}' }, { db });
  ok('25 API answers 503 when off', apiOff.statusCode === 503);
  process.env.SHOW_VENDORS_ENABLED = 'true';
}

// ── Admin API ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const rpcCalls = [];
  const db = { rpc: async (fn, args) => { rpcCalls.push(args); return { data: { ok: true, post_id: args.p_post.id, duplicate: false, status: 'new' }, error: null }; },
    auth: { getUser: async () => ({ data: null, error: { message: 'x' } }) } };
  const noAuth = await A.handle({ httpMethod: 'POST', headers: { authorization: 'Bearer x' }, body: '{"action":"intake"}' }, { db });
  ok('26 API refuses someone who isn\'t the platform owner', noAuth.statusCode === 403);
  const kicks = [];
  const r = await A.handle({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ action: 'intake', post: { id: 'a0000000-0000-0000-0000-000000000003',
    organizer: 'socalcardcon', permalink: 'https://www.instagram.com/p/ABCDE9/' } }) },
    { db, user: { id: 'u' }, base: 'https://preview.example', kick: async (b, id) => { kicks.push([b, id]); return true; } });
  ok('27 intake: link → intake "link", job started for that post', r.statusCode === 200 && rpcCalls[0].p_post.intake === 'link'
    && kicks[0][1] === 'a0000000-0000-0000-0000-000000000003' && JSON.parse(r.body).reading === true);
  const r2 = await A.handle({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ action: 'intake', post: { id: 'a0000000-0000-0000-0000-000000000004',
    organizer: 'wche', caption: 'hi', image_paths: ['a0000000-0000-0000-0000-000000000004/0.jpg'] } }) },
    { db, user: { id: 'u' }, base: 'x', kick: async () => true });
  ok('28 intake: screenshots → intake "screenshot"', r2.statusCode === 200 && rpcCalls[1].p_post.intake === 'screenshot');
  let sent = null;
  await A.kick('https://preview.example/', 'pid', async (u, o) => { sent = { u, o }; return { status: 202 }; });
  ok('29 kick sends the job token to the preview\'s own job', sent.u === 'https://preview.example/.netlify/functions/show-vendors-parse-background'
    && sent.o.headers['x-cardshow-show-vendors'] === SV.jobToken('svc-key'));
}

// ── An ignored post added again, or Read again on it ───────────────────────────────────────────────────────────
{
  const updates = [];
  const mkDb = (status) => ({
    rpc: async () => ({ data: { ok: true, duplicate: true, post_id: 'a0000000-0000-0000-0000-000000000009', status }, error: null }),
    from: () => { const q = { _in: null, update(v) { q.v = v; return q; }, eq() { return q; }, in(c, vals) { q._in = vals; return q; },
      select: async () => { updates.push({ v: q.v, allowed: q._in }); return { data: q._in.includes(status) ? [{ id: 'x' }] : [], error: null }; } }; return q; } });
  const kicks = [];
  const call = (db, body) => A.handle({ httpMethod: 'POST', headers: {}, body: JSON.stringify(body) },
    { db, user: { id: 'u' }, base: 'x', kick: async (b, id) => { kicks.push(id); return true; } });
  const r = JSON.parse((await call(mkDb('ignored'), { action: 'intake', post: { organizer: 'socalcardcon', permalink: 'https://www.instagram.com/p/DgwUgItlniU/' } })).body);
  ok('30 adding an ignored post again reopens it and reads it', r.reopened === true && r.reading === true && updates[0].v.status === 'new' && kicks.length === 1);
  const r2 = JSON.parse((await call(mkDb('review'), { action: 'intake', post: { organizer: 'socalcardcon', permalink: 'https://www.instagram.com/p/DgwUgItlniU/' } })).body);
  ok('31 adding a post that is waiting for review again changes nothing', r2.reopened === false && r2.reading === false && kicks.length === 1);
  const r3 = await call(mkDb('ignored'), { action: 'reread', post_id: 'a0000000-0000-0000-0000-000000000009' });
  ok('32 Read again works on an ignored post', r3.statusCode === 200 && kicks.length === 2);
  const r4 = await call(mkDb('published'), { action: 'reread', post_id: 'a0000000-0000-0000-0000-000000000009' });
  ok('33 Read again is still refused for a published post', r4.statusCode === 409);
}

// ── Phase 2: helpers ──────────────────────────────────────────────────────────────────────────────────────────
ok('34 prefilter: vendor words pass, other posts don\'t', SV.looksLikeVendorPost('Vendor spotlight: zcards')
  && SV.looksLikeVendorPost('Welcome Joe\'s Cards to the show!') && SV.looksLikeVendorPost('See you at table 12')
  && !SV.looksLikeVendorPost('Doors open at 9am, tickets on sale now'));
ok('35 captionNamesHandles: handles with or without @; grades and links don\'t count',
  SV.captionNamesHandles('Welcome zcards_ca!') && SV.captionNamesHandles('@joe') && !SV.captionNamesHandles('PSA 9.5 slabs at https://x.com/a_b')
  && !SV.captionNamesHandles('Welcome Joe to the show. See you.'));
const parsedOk = (over = {}) => Object.assign({ is_vendor_announcement: true, confidence: 0.9, match: { show_id: 'sv_socal' }, vendors: [
  { handle: 'zcards', found: true, evidence: 'caption' }, { handle: 'pokepals', found: false, evidence: 'caption' },
  { handle: 'imgonly', found: true, evidence: 'image' }, { handle: 'hidden', found: true, evidence: 'caption', suppressed: true }] }, over);
{
  const r = SV.autoPublishable(parsedOk());
  ok('36 autoPublishable: only verified written handles; not-found, image-only and hidden vendors held back',
    r.ok && r.publish.map(v => v.handle).join() === 'zcards' && r.rest.map(v => v.handle).join() === 'pokepals,imgonly');
  ok('37 autoPublishable: confidence < 0.85 or no matched show → review',
    SV.autoPublishable(parsedOk({ confidence: 0.84 })).reason === 'low_confidence'
    && SV.autoPublishable(parsedOk({ match: { show_id: null } })).reason === 'no_show_match');
}

// ── Phase 2: the collector ────────────────────────────────────────────────────────────────────────────────────
const NOW = Date.parse('2026-12-10T12:00:00Z');
function collectorSetup(media, { known = [], accounts = null, graphErr = null } = {}) {
  const tables = { organizer_accounts: [{ id: 'o1', username: 'socalcardcon', active: true }], organizer_posts: known.map(id => ({ id: 'k' + id, external_id: id })),
    integration_health: [] };
  const stored = [];
  const db = fakeDb(tables, { rpcs: { show_vendors_collect_post: (a) => { stored.push(a.p); return { ok: true, duplicate: false, post_id: 'p' + stored.length }; } } });
  const graph = fakeGraph(accounts || { socalcardcon: { id: '9001', name: 'SoCal Card Con', media: { data: media } } }, { throwErr: graphErr });
  const kicks = [];
  return { tables, db, graph, stored, kicks, deps: { graph, now: NOW, base: 'https://site.example', kick: async (b, id) => { kicks.push(id); return true; } } };
}
const M = (id, caption, days = 1, extra = {}) => Object.assign({ id, caption, timestamp: new Date(NOW - days * 864e5).toISOString(),
  permalink: `https://www.instagram.com/p/${id}AAAA/`, media_type: 'IMAGE', media_url: `https://scontent.cdninstagram.com/${id}.jpg` }, extra);
{
  const t = collectorSetup([M('m1', 'Vendor spotlight! Welcome zcards_ca'), M('m2', 'Tickets on sale now'), M('m3', 'Official vendor: joescards', 60),
    M('m4', 'Welcome pokepals to the show')], { known: ['m4'] });
  const sum = await C.runCollector(t.db, t.deps);
  ok('38 collector: a new vendor post is stored with its photo link and the reader started',
    t.stored.length === 1 && t.stored[0].external_id === 'm1' && t.stored[0].media_urls[0] === 'https://scontent.cdninstagram.com/m1.jpg'
    && t.kicks.join() === 'p1' && sum.stored === 1 && sum.kicked === 1);
  ok('39 collector: already-stored posts skipped, non-vendor posts and old posts not stored', sum.known === 1 && sum.filtered === 1 && sum.old === 1);
  ok('40 collector: one Meta call per organizer, organizer marked checked, one health row with counts',
    t.graph.calls.length === 1 && /media\.limit\(12\)/.test(t.graph.calls[0]) && t.tables.organizer_accounts[0].last_checked_at
    && t.tables.integration_health.length === 1 && t.tables.integration_health[0].integration === 'show_vendors_collector'
    && JSON.parse(t.tables.integration_health[0].detail).meta_calls === 1);
}
{
  const t = collectorSetup([M('m1', 'Vendor spotlight! Welcome zcards_ca')]);
  t.tables.organizer_accounts.push({ id: 'o2', username: 'wche', active: true });
  const rl = new G.RateLimitError('Application request limit reached'); rl.code = 4;
  t.deps.graph = fakeGraph({}, { throwErr: rl });
  const sum = await C.runCollector(t.db, t.deps);
  ok('41 collector: rate limit stops the run (no more Meta calls), logged as rate_limited',
    sum.stopped === 'rate_limited' && t.deps.graph.calls.length === 1 && t.stored.length === 0
    && t.tables.integration_health[0].status === 'rate_limited' && /stopped/.test(t.tables.organizer_accounts[0].last_error));
}
{
  const t = collectorSetup([], { accounts: {} });
  const sum = await C.runCollector(t.db, t.deps);
  ok('42 collector: organizer not found → noted on the account, run goes on', sum.not_found === 1 && /personal account/.test(t.tables.organizer_accounts[0].last_error));
}
{
  process.env.SHOW_VENDORS_AUTO_COLLECT = 'false';
  const off = await C.handle({}, { db: fakeDb({}) });
  ok('43 collector does nothing unless SHOW_VENDORS_AUTO_COLLECT=true', /disabled/.test(off.body));
  process.env.SHOW_VENDORS_AUTO_COLLECT = 'true';
}

// ── Phase 2: reading a collected post and the auto-publish rule ──────────────────────────────────────────────
function collectedSetup(parse, { matchId = 'sv_socal', vendorsKnown = [], caption = 'Vendor spotlight! Welcome @zcards and @pokepals', publishSkip = [] } = {}) {
  const id = 'c0000000-0000-0000-0000-000000000001';
  const tables = { organizer_posts: [basePost({ id, intake: 'collector', caption, permalink: 'https://www.instagram.com/p/COLL1/',
    media_urls: ['https://scontent.cdninstagram.com/x.jpg'], posted_at: '2026-12-08T18:00:00Z' })],
    organizer_accounts: [{ id: 'o1', username: 'socalcardcon' }], vendor_profiles: vendorsKnown };
  const published = [];
  const db = fakeDb(tables, { match: { show_id: matchId, method: matchId ? 'name' : null, score: 0.9, candidates: [] },
    rpcs: { show_vendors_publish: (a) => { published.push(a); tables.organizer_posts[0].status = 'published';
      return { ok: true, added: a.p_vendors.length, updated: 0, skipped: publishSkip.map(u => ({ username: u, reason: 'suppressed' })) }; } } });
  const graph = fakeGraph({ zcards: { id: '77', username: 'zcards', name: 'Z Cards', biography: 'Vintage baseball', media: { data: [] } } });
  const fetched = [];
  return { id, tables, db, published, fetched, deps: { client: fakeClaude(parse, { vendors: [{ username: 'zcards', categories: ['sports'], confidence: 0.9 }] }), graph,
    fetchImpl: async (u) => { fetched.push(u); return { status: 200, ok: true, headers: new Map([['content-length', '8']]), body: [JPEG] }; },
    checkUrl: async (u) => new URL(u) } };
}
process.env.SHOW_VENDORS_AUTO_COLLECT = 'true';
{
  const t = collectedSetup(announcement([{ handle: 'zcards', name: 'Z Cards', evidence: 'caption', category_hint: 'unknown' }]));
  const r = await J.processPost(t.db, t.id, t.deps);
  const p = t.tables.organizer_posts[0];
  ok('44 collected post, all verified + show matched + sure → published automatically as confirmed',
    r.auto === 'published' && t.published.length === 1 && t.published[0].p_show === 'sv_socal'
    && t.published[0].p_vendors[0].username === 'zcards' && t.published[0].p_vendors[0].status === 'confirmed'
    && p.status === 'published' && p.auto_published_at && p.parsed.auto.published.join() === 'zcards');
  ok('45 caption names the accounts → the photo isn\'t fetched or sent', t.fetched.length === 0
    && t.deps.client.calls[0].messages[0].content.every(c => c.type !== 'image'));
}
{
  const t = collectedSetup(announcement([{ handle: 'zcards', name: 'Z Cards', evidence: 'caption', category_hint: 'unknown' },
    { handle: 'pokepals', name: 'Poke Pals', evidence: 'caption', category_hint: 'tcg' }]));
  const r = await J.processPost(t.db, t.id, t.deps);
  const p = t.tables.organizer_posts[0];
  ok('46 a handle not found → never published; the post stays in review for it, the verified one is published',
    r.auto === 'partly_published' && t.published[0].p_vendors.map(v => v.username).join() === 'zcards'
    && p.status === 'review' && p.parsed.auto.rest === 1);
}
{
  const t = collectedSetup(announcement([{ handle: 'zcards', name: 'Z Cards', evidence: 'caption', category_hint: 'unknown' }]), { matchId: null });
  const r = await J.processPost(t.db, t.id, t.deps);
  ok('47 no show match → review, nothing published', r.auto === 'review' && r.reason === 'no_show_match' && !t.published.length
    && t.tables.organizer_posts[0].status === 'review');
}
{
  const t = collectedSetup(Object.assign(announcement([{ handle: 'zcards', name: 'Z', evidence: 'caption', category_hint: 'unknown' }]), { confidence: 0.7 }));
  const r = await J.processPost(t.db, t.id, t.deps);
  ok('48 confidence under 0.85 → review', r.reason === 'low_confidence' && !t.published.length);
}
{
  const t = collectedSetup(announcement([{ handle: 'zcards', name: 'Z', evidence: 'caption', category_hint: 'unknown' }]),
    { vendorsKnown: [{ username: 'zcards', display_name: 'Z', is_professional: true, categories: ['sports'], categories_checked_at: new Date().toISOString(), suppressed: true }] });
  const r = await J.processPost(t.db, t.id, t.deps);
  ok('49 a hidden (removed) vendor is never added back', !t.published.length && r.reason === 'no_verified_vendors'
    && t.tables.organizer_posts[0].status === 'review');
}
{
  const t = collectedSetup(Object.assign(announcement([]), { is_vendor_announcement: false, confidence: 0.2 }), { caption: 'Welcome to the show weekend!' });
  const r = await J.processPost(t.db, t.id, t.deps);
  ok('50 Claude says it isn\'t a vendor announcement → ignored; the photo was read (caption names nobody)',
    r.auto === 'ignored' && t.tables.organizer_posts[0].status === 'ignored' && t.fetched.length === 1);
}
{
  process.env.SHOW_VENDORS_AUTO_COLLECT = 'false';
  const t = collectedSetup(announcement([{ handle: 'zcards', name: 'Z', evidence: 'caption', category_hint: 'unknown' }]));
  const r = await J.processPost(t.db, t.id, t.deps);
  ok('51 with SHOW_VENDORS_AUTO_COLLECT off, a collected post only goes to review', !r.auto && !t.published.length
    && t.tables.organizer_posts[0].status === 'review');
  process.env.SHOW_VENDORS_AUTO_COLLECT = 'true';
}
{
  const t = collectedSetup(announcement([{ handle: 'zcards', name: 'Z', evidence: 'caption', category_hint: 'unknown' }]));
  t.tables.organizer_posts[0].intake = 'link'; t.tables.organizer_posts[0].caption = 'Welcome zcards';
  const r = await J.processPost(t.db, t.id, t.deps);
  ok('52 a post the owner added by hand is never published automatically', !r.auto && !t.published.length);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
