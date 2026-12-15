// Stack sale emails: netlify/lib/stack-notices.js, netlify/functions/stack-notify-now.js, and the invoice wording in
// order-notices.js, with Supabase and Loops stubbed.   node stack-notices.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { runStackNotices, compose } = require('../../netlify/lib/stack-notices.js');
const orderNotices = require('../../netlify/lib/order-notices.js');
const { handle } = require('../../netlify/functions/stack-notify-now.js')._test;

let fails = 0;
const check = (label, ok, extra = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} ${ok ? '' : extra}`); };
const S1 = '11111111-1111-4111-8111-111111111111';
const base = { stack_id: S1, buyer_name: 'Bo', buyer_contact: 'bo@x.test', buyer_x_handle: 'Bo_Buys', held_count: 2, subtotal_cents: 5500,
  event: { slug: 'thfstack26', hashtags: ['thfstack26'], ends_at: '2026-12-15T03:00:00Z', url: '/e/thfstack26' },
  dealer: { handle: 'dealer_a', display_name: 'Dealer A', x: { handle: 'dealer_a_x' } },
  items: [{ status: 'held', price_cents: 5000, card: { title: 'Wemby Auto', stock_code: 'S-1' } },
          { status: 'held', price_cents: 500, card: { title: 'Skenes Base' } },
          { status: 'released', price_cents: 900, card: { title: 'Gone' } }],
  card: { title: 'Wemby Auto', price_cents: 5000 } };
const rows = () => [
  { ...base, notice_id: 'n1', kind: 'take', to: 'dealer', email: 'a@x.test' },
  { ...base, notice_id: 'n2', kind: 'invoice_requested', to: 'dealer', email: 'a@x.test' },
  { ...base, notice_id: 'n3', kind: 'released', to: 'buyer', email: null },
];
function fakeDb(due, users = {}) {
  const st = { sent: [], args: [] };
  return { st,
    rpc: async (name, args) => {
      if (name === 'stack_notices_due') { st.args.push(args); return { data: args.p_stack_id ? due.filter(r => r.stack_id === args.p_stack_id) : due }; }
      if (name === 'stack_notice_sent') { st.sent.push(args.p_notice_id); return { data: null }; }
      if (name === 'stack_party') return { data: users[args.p_user]?.includes(args.p_stack_id) || false };
      return { data: null };
    },
    auth: { getUser: async t => (t === 'tok-buyer' ? { data: { user: { id: 'buyer' } } } : t === 'tok-x' ? { data: { user: { id: 'x' } } } : { error: { message: 'bad' } }) },
  };
}
const loops = calls => async (url, opts) => { calls.push(JSON.parse(opts.body)); return new Response('{}', { status: 200 }); };

const take = compose(rows()[0]);
check('take → seller email with the X handle, hashtag and stack total', take.templateEnv === 'LOOPS_HOLD_DEALER_ID'
  && take.vars.headline === 'Bo took Wemby Auto' && take.vars.message.includes('@Bo_Buys on X') && take.vars.message.includes('#thfstack26')
  && take.vars.message.includes('2 cards · $55'), JSON.stringify(take));
check('card list leaves out released takes', compose(rows()[1]).vars.cardList === 'S-1 · Wemby Auto · $50\nSkenes Base · $5');
check('take email lists the card that was taken', take.vars.cardList === 'Wemby Auto · $50');
check('ready to pay → seller', compose(rows()[1]).vars.headline === 'Bo is ready to pay');
const rel = compose({ ...base, kind: 'released', to: 'buyer' });
check('released → buyer, nothing charged', rel.templateEnv === 'LOOPS_HOLD_BUYER_ID' && rel.vars.message.includes("haven't been charged"));
check('ended → buyer, back to the sale', compose({ ...base, kind: 'ended', to: 'buyer' }).vars.actionUrl.endsWith('/e/thfstack26'));
check('no em dashes in any text', ![take, rel, compose(rows()[1])].some(m => JSON.stringify(m.vars).includes('—')));

const inv = orderNotices.compose({ kind: 'confirmed', to: 'buyer', source: 'x_stack', card_count: 2, subtotal_cents: 5500, shipping_cents: 500,
  total_cents: 6000, payment_fee_cents: 180, payment_fee_pct: 3, pay_by: '2026-12-16T03:00:00Z', fulfillment: 'ship',
  event: { hashtags: ['thfstack26'] }, dealer: { display_name: 'Dealer A' }, cards: [{ title: 'Wemby Auto', price_cents: 5000 }, { title: 'Skenes Base', price_cents: 500 }],
  payment: { methods: [{ kind: 'paypal', value: 'DealerA' }] } });
check('invoice email: stack total, payment link, G&S fee, address reminder', inv.vars.headline === 'Your stack total from #thfstack26: $60'
  && inv.vars.message.includes('paypal.me/DealerA/60.00') && inv.vars.message.includes('add $1.80 (3% fee)')
  && inv.vars.message.includes('Add your shipping address'), JSON.stringify(inv));
const plain = orderNotices.compose({ kind: 'confirmed', to: 'buyer', card_count: 1, subtotal_cents: 100, total_cents: 100, fulfillment: 'ship',
  shipping_cents: 0, cards: [{ title: 'X', price_cents: 100 }], dealer: { display_name: 'D' } });
check('a Buy now order keeps its old wording', plain.vars.headline === 'D confirmed your order');

{ // run: sends, skips without an email, keeps when Loops isn't set up
  process.env.LOOPS_API_KEY = 'k'; process.env.LOOPS_HOLD_DEALER_ID = 'd'; process.env.LOOPS_HOLD_BUYER_ID = 'b';
  const db = fakeDb(rows()); const calls = [];
  const out = await runStackNotices(db, { fetchImpl: loops(calls), log: {} });
  check('sends 2, skips the one with no address', out.emailed === 2 && out.skipped === 1 && db.st.sent.length === 3 && calls[0].email === 'a@x.test');
  delete process.env.LOOPS_HOLD_DEALER_ID;
  const db2 = fakeDb(rows()); const out2 = await runStackNotices(db2, { fetchImpl: loops([]), log: {} });
  check('without the email id, kept for later', out2.waiting === 2 && !db2.st.sent.includes('n1'));
  process.env.LOOPS_HOLD_DEALER_ID = 'd';
}
{ // notify-now
  const db = fakeDb(rows(), { buyer: [S1] }); const calls = [];
  const r = await handle({ httpMethod: 'POST', headers: { authorization: 'Bearer tok-buyer' }, body: JSON.stringify({ stack_id: S1 }) }, { db, fetchImpl: loops(calls) });
  check("notify-now: a party gets that stack's emails sent", r.statusCode === 200 && db.st.args[0].p_stack_id === S1 && calls.length === 2);
  const r2 = await handle({ httpMethod: 'POST', headers: { authorization: 'Bearer tok-x' }, body: JSON.stringify({ stack_id: S1 }) }, { db: fakeDb(rows()) });
  check('notify-now: anyone else gets 404', r2.statusCode === 404);
  const r3 = await handle({ httpMethod: 'POST', headers: {}, body: '{}' }, { db: fakeDb(rows()) });
  check('notify-now: signed out gets 401', r3.statusCode === 401);
  const r4 = await handle({ httpMethod: 'POST', headers: { authorization: 'Bearer tok-buyer' }, body: '{"stack_id":"nope"}' }, { db: fakeDb(rows()) });
  check('notify-now: bad id gets 400', r4.statusCode === 400);
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
