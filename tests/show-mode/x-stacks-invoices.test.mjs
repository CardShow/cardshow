// X stack sales Phase 5: batched take emails, buyer take confirmation, "I paid", stack paid / shipped / released emails,
// and the envelope photo link. Supabase and Loops stubbed.   node x-stacks-invoices.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { runStackNotices, compose, DIGEST_MS } = require('../../netlify/lib/stack-notices.js');
const orderNotices = require('../../netlify/lib/order-notices.js');
const photo = require('../../netlify/functions/order-ship-photo.js');

let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${ok ? '' : extra}`); };
const S1 = '11111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2026-12-15T12:00:00Z');
const card = (id, title, cents) => ({ id, title, price_cents: cents });
const items = [{ status: 'held', price_cents: 5000, card: card('c1', 'Wemby Auto', 5000) },
               { status: 'held', price_cents: 800, card: card('c2', 'Skenes Base', 800) },
               { status: 'released', price_cents: 900, card: card('c3', 'Gone', 900) }];
const base = { stack_id: S1, buyer_name: 'Bo', buyer_x_handle: 'Bo_Buys', held_count: 2, subtotal_cents: 5800, items,
  event: { hashtags: ['thfstack26'], url: '/e/thfstack26', ends_at: '2026-12-16T03:00:00Z' }, dealer: { display_name: 'Dealer A' } };
const notice = (id, kind, to, c, minsAgo) => ({ ...base, notice_id: id, kind, to, card: c, email: to === 'dealer' ? 'a@x.test' : 'b@x.test',
  notice_at: new Date(NOW - minsAgo * 60000).toISOString() });
function fakeDb(due) {
  const st = { sent: [] };
  return { st, rpc: async (name, args) => {
    if (name === 'stack_notices_due') return { data: due };
    if (name === 'stack_notice_sent') { st.sent.push(args.p_notice_id); return { data: null }; }
    return { data: null };
  } };
}
const loops = calls => async (url, opts) => { calls.push(JSON.parse(opts.body)); return new Response('{}', { status: 200 }); };
process.env.LOOPS_API_KEY = 'k'; process.env.LOOPS_HOLD_DEALER_ID = 'd'; process.env.LOOPS_HOLD_BUYER_ID = 'b';

check('batching window is 10 minutes', DIGEST_MS === 600000);
{ // two takes 12 and 11 minutes ago → one email each side, both cards listed
  const due = [notice('t1', 'take', 'dealer', card('c1', 'Wemby Auto', 5000), 12), notice('t2', 'take', 'dealer', card('c2', 'Skenes Base', 800), 11),
               notice('b1', 'take_confirmed', 'buyer', card('c1', 'Wemby Auto', 5000), 12), notice('b2', 'take_confirmed', 'buyer', card('c2', 'Skenes Base', 800), 11)];
  const db = fakeDb(due); const calls = [];
  const out = await runStackNotices(db, { fetchImpl: loops(calls), now: () => NOW, log: {} });
  const d = calls.find(c => c.email === 'a@x.test'), b = calls.find(c => c.email === 'b@x.test');
  check('two takes → one email to the seller and one to the buyer', out.emailed === 2 && calls.length === 2 && db.st.sent.length === 4, JSON.stringify(out));
  check('seller: "Bo took 2 cards", both listed, $58', d?.dataVariables.headline === 'Bo took 2 cards'
    && d.dataVariables.cardList === 'Wemby Auto · $50\nSkenes Base · $8' && d.dataVariables.message.includes('for $58'), JSON.stringify(d));
  check('buyer: take confirmation, held until the sale ends, nothing charged', b?.dataVariables.headline === 'You took 2 cards from Dealer A'
    && b.dataVariables.message.includes('held for you until the sale ends') && b.dataVariables.message.includes("doesn't charge you"), JSON.stringify(b));
  check('emails sent once: a second run sends nothing', (await runStackNotices(fakeDb([]), { fetchImpl: loops(calls), now: () => NOW, log: {} })).emailed === 0);
}
{ // newest take 3 minutes ago → wait for more
  const due = [notice('t1', 'take', 'dealer', card('c1', 'Wemby Auto', 5000), 12), notice('t2', 'take', 'dealer', card('c2', 'Skenes Base', 800), 3)];
  const db = fakeDb(due); const calls = [];
  const out = await runStackNotices(db, { fetchImpl: loops(calls), now: () => NOW, log: {} });
  check('a take 3 minutes ago: nothing sent yet, nothing marked', calls.length === 0 && db.st.sent.length === 0 && out.batching === 1);
}
{ // a take let go before the email: dropped from the list; all let go → nothing sent, marked
  const due = [notice('t3', 'take', 'dealer', card('c3', 'Gone', 900), 20)];
  const db = fakeDb(due); const calls = [];
  await runStackNotices(db, { fetchImpl: loops(calls), now: () => NOW, log: {} });
  check('a take already let go: no email, notice cleared', calls.length === 0 && db.st.sent.includes('t3'));
}
{ // one take → named card
  const m = compose({ ...notice('t1', 'take_confirmed', 'buyer', card('c1', 'Wemby Auto', 5000), 20), cards: [card('c1', 'Wemby Auto', 5000)] });
  check('one take: the buyer email names the card', m.vars.headline === 'You took Wemby Auto from Dealer A');
}
// ── Order emails ──
const order = { to: 'dealer', source: 'x_stack', card_count: 2, subtotal_cents: 5500, shipping_cents: 500, total_cents: 6000, fulfillment: 'ship',
  buyer_name: 'Bo', buyer_x_handle: 'Bo_Buys', cards: [{ title: 'Wemby Auto', price_cents: 5000 }, { title: 'Skenes Base', price_cents: 500 }],
  dealer: { display_name: 'Dealer A' }, event: { hashtags: ['thfstack26'] } };
const bp = orderNotices.compose({ ...order, kind: 'buyer_paid', buyer_paid_how: 'gs', buyer_paid_method: 'PayPal', buyer_paid_cents: 6180 });
check('"I paid" → seller: amount, app, Goods & Services, mark paid in Stacks', bp.templateEnv === 'LOOPS_HOLD_DEALER_ID'
  && bp.vars.headline === 'Bo says they paid $61.80' && bp.vars.message.includes('with PayPal (Goods & Services)')
  && bp.vars.message.includes('Mark paid in Stacks'), JSON.stringify(bp));
const paid = orderNotices.compose({ ...order, to: 'buyer', kind: 'paid' });
check('stack paid → buyer', paid.vars.headline === 'Dealer A got your payment' && paid.vars.message.includes('stack from #thfstack26'));
const sh = orderNotices.compose({ ...order, to: 'buyer', kind: 'shipped', carrier: 'USPS', tracking_number: '9400', has_ship_photo: true });
check('stack shipped → buyer with tracking and the photo note', sh.vars.headline === 'Your stack from #thfstack26 has shipped'
  && sh.vars.message.includes('Tracking: 9400') && sh.vars.message.includes('photo of the package'));
const rel = orderNotices.compose({ ...order, to: 'buyer', kind: 'cancelled', end_reason: 'not_paid' });
check('stack released for no payment → buyer', rel.vars.headline === 'Your stack from #thfstack26 was released' && rel.vars.message.includes('back on sale'));
const plainPaid = orderNotices.compose({ ...order, source: undefined, to: 'buyer', kind: 'paid' });
check('a Buy now order keeps its paid wording', plainPaid.vars.message.includes('marked your order for'));
check('no em dashes', ![bp, paid, sh, rel].some(m => JSON.stringify(m.vars).includes('—')));

// ── Envelope photo link ──
const O = '22222222-2222-4222-8222-222222222222';
function photoDb(path) {
  const st = { signed: [] };
  return { st,
    auth: { getUser: async t => (t === 'tok-b' ? { data: { user: { id: 'buyer' } } } : { error: { message: 'bad' } }) },
    rpc: async (name, args) => ({ data: name === 'order_ship_photo_service' && args.p_user === 'buyer' && args.p_order_id === O ? path : null }),
    storage: { from: b => ({ createSignedUrl: async (p, secs) => { st.signed.push({ b, p, secs }); return { data: { signedUrl: 'https://s/' + p } }; } }) } };
}
const ev = (tok, body) => ({ httpMethod: 'POST', headers: tok ? { authorization: 'Bearer ' + tok } : {}, body: JSON.stringify(body) });
{
  const db = photoDb('a/ship/' + O + '/envelope.jpg');
  const r = await photo._test.handle(ev('tok-b', { order_id: O }), { db });
  check('the buyer gets a 10-minute signed link from card-captures', r.statusCode === 200 && JSON.parse(r.body).url.endsWith('/envelope.jpg')
    && db.st.signed[0].b === 'card-captures' && db.st.signed[0].secs === 600);
  check('signed out: 401', (await photo._test.handle(ev(null, { order_id: O }), { db })).statusCode === 401);
  check('bad order id: 400', (await photo._test.handle(ev('tok-b', { order_id: 'x' }), { db })).statusCode === 400);
  check('not their order or no photo: 404', (await photo._test.handle(ev('tok-b', { order_id: '33333333-3333-4333-8333-333333333333' }), { db })).statusCode === 404);
  const tok = 'x.' + Buffer.from(JSON.stringify({ client_id: 'claude' })).toString('base64url') + '.y';
  check('assistant tokens are refused', (await photo.handler(ev(tok, { order_id: O }))).statusCode === 403);
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
