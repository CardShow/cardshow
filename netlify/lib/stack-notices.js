// Stack sale emails (X stack sales step 2, see CLAUDE.md "Take and Stacks"). Reads stack_notices_due(), sends each
// through Loops and marks it with stack_notice_sent(). Reuses "Hold - Dealer" / "Hold - Buyer" (LOOPS_HOLD_DEALER_ID /
// LOOPS_HOLD_BUYER_ID): all the text is in the data variables. Kinds:
//   take               → seller: a buyer took a card      } batched per stack: sent once no take has come in for
//   take_confirmed     → buyer: you took a card             } DIGEST_MS (10 min), one email listing every new take
//   invoice_requested  → seller: the buyer asked for their total
//   released           → the other side: a take was let go (or, to the buyer, the card sold at the table)
//   ended              → buyer: nothing left in their stack
//   end_reminder       → the sale ended with cards in the stack (Phase 6): the buyer is told how to get their total;
//                        the seller gets one email per sale listing every buyer still waiting for an invoice
// The invoice itself goes out as the order's 'confirmed' email (order-notices.js). Without LOOPS_API_KEY or an
// email's id nothing is marked sent.

const { whenText } = require('./hold-notices');

const SITE = () => (process.env.MARKETPLACE_SITE_URL || 'https://getcardshow.com').replace(/\/$/, '');
const money = c => (c == null ? '' : `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);

function itemsText(n) {
  const items = (n.items || []).filter(i => i.status !== 'released');
  return items.map(i => `${i.card?.stock_code ? i.card.stock_code + ' · ' : ''}${i.card?.title || 'Card'} · ${money(i.price_cents)}`).join('\n');
}

const DIGEST_MS = 10 * 60 * 1000;

// When the sale's takes are let go: its end plus the grace hours ("Dec 18, 5:00 PM PT").
function holdEndText(n) {
  const end = Date.parse(n.event?.ends_at || '');
  if (!Number.isFinite(end)) return '';
  return whenText(new Date(end + Number(n.event?.grace_hours || 0) * 3600000).toISOString());
}
const TAKE_KINDS = new Set(['take', 'take_confirmed']);

// → { templateEnv, vars } or null when nobody is emailed. n.cards (takes batched together) wins over n.card.
function compose(n) {
  const dealer = n.dealer?.display_name || n.dealer?.handle || 'The seller';
  const buyer = n.buyer_name || 'A buyer';
  const xb = n.buyer_x_handle ? ` (@${n.buyer_x_handle} on X)` : '';
  const tag = n.event?.hashtags?.[0] ? `#${n.event.hashtags[0]}` : 'your stack sale';
  const card = n.card?.title || 'a card';
  const batch = (n.cards || []).filter(Boolean);
  const many = batch.length > 1;
  const tookWhat = many ? `${batch.length} cards` : card;
  const tookList = (many ? batch : [n.card].filter(Boolean)).map(c => `${c.stock_code ? c.stock_code + ' · ' : ''}${c.title || 'Card'} · ${money(c.price_cents)}`).join('\n');
  const tookCents = (many ? batch : [n.card].filter(Boolean)).reduce((a, c) => a + Number(c.price_cents || 0), 0);
  const count = Number(n.held_count || 0);
  const stackLine = `${count} ${count === 1 ? 'card' : 'cards'} · ${money(Number(n.subtotal_cents || 0))}`;
  if (n.to === 'dealer') {
    const vars = { cardList: itemsText(n), buyerName: n.buyer_name || '', buyerContact: n.buyer_contact || '', buyerNote: '',
                   holdEnds: n.event?.ends_at ? whenText(n.event.ends_at) : '', actionUrl: `${SITE()}/app`, actionLabel: 'Open your stacks' };
    if (n.kind === 'take') return { templateEnv: 'LOOPS_HOLD_DEALER_ID', vars: { ...vars,
      cardList: tookList || vars.cardList,
      headline: `${buyer} took ${tookWhat}`,
      message: `${buyer}${xb} took ${tookWhat} for ${money(tookCents)} in ${tag}. Their stack: ${stackLine}. Send the invoice from Stacks in the CardShow app when they ask or when the sale ends.` } };
    if (n.kind === 'invoice_requested') return { templateEnv: 'LOOPS_HOLD_DEALER_ID', vars: { ...vars,
      headline: `${buyer} is ready to pay`,
      message: `${buyer}${xb} asked for their total in ${tag} (${stackLine}). Open Stacks in the CardShow app, check shipping and tap Send invoice.` } };
    if (n.kind === 'end_reminder') {
      const stacks = (n.stacks || [n]).filter(Boolean);
      const lines = stacks.map(x => `${x.buyer_name || 'A buyer'}${x.buyer_x_handle ? ` (@${x.buyer_x_handle})` : ''} · ${Number(x.held_count || 0)} ${Number(x.held_count) === 1 ? 'card' : 'cards'} · ${money(Number(x.subtotal_cents || 0))}`);
      const k = stacks.length;
      return { templateEnv: 'LOOPS_HOLD_DEALER_ID', vars: { ...vars,
        cardList: lines.join('\n'), holdEnds: holdEndText(n),
        headline: `${tag} ended: send ${k === 1 ? 'your invoice' : `${k} invoices`}`,
        message: `${tag} has ended. ${k === 1 ? 'One buyer has' : `${k} buyers have`} cards waiting for an invoice. Open Stacks in the CardShow app, check shipping and tap Send invoice. Takes are held for them${holdEndText(n) ? ` until ${holdEndText(n)}` : ''}.` } };
    }
    if (n.kind === 'released') return { templateEnv: 'LOOPS_HOLD_DEALER_ID', vars: { ...vars,
      headline: `${buyer} let ${card} go`,
      message: `${buyer} let ${card} go, so it's back on sale in ${tag}.` } };
    return null;
  }
  const vars = { cardList: itemsText(n), actionUrl: `${SITE()}/account#stacks`, actionLabel: 'See your stack' };
  if (n.kind === 'take_confirmed') return { templateEnv: 'LOOPS_HOLD_BUYER_ID', vars: { ...vars,
    cardList: tookList || vars.cardList,
    headline: `You took ${tookWhat} from ${dealer}`,
    message: `You took ${tookWhat} for ${money(tookCents)} in ${tag}. They're held for you until the sale ends. Your stack from ${dealer}: ${stackLine}. When you're done, ask for your total on your CardShow account; ${dealer} sends it with shipping and you pay them directly. CardShow doesn't charge you anything.` } };
  if (n.kind === 'released') return { templateEnv: 'LOOPS_HOLD_BUYER_ID', vars: { ...vars,
    headline: `${card} came off your stack`,
    message: `${card} is no longer in your stack from ${dealer} (${tag}). It may have sold at their table, or they let it go. You haven't been charged.` } };
  if (n.kind === 'end_reminder') return { templateEnv: 'LOOPS_HOLD_BUYER_ID', vars: { ...vars,
    headline: `${tag} has ended: your stack from ${dealer}`,
    message: `${tag} has ended. Your stack from ${dealer}: ${stackLine}. Ask for your total on your CardShow account, or wait for ${dealer} to send it; it comes with shipping and you pay them directly. Your cards are held for you${holdEndText(n) ? ` until ${holdEndText(n)}` : ''}. CardShow doesn't charge you anything.` } };
  if (n.kind === 'ended') return { templateEnv: 'LOOPS_HOLD_BUYER_ID', vars: { ...vars,
    headline: `Your stack from ${dealer} is empty`,
    message: `Nothing is left in your stack from ${dealer} in ${tag}, so it's closed. You haven't been charged.`,
    actionUrl: n.event?.url ? SITE() + n.event.url : `${SITE()}/search`, actionLabel: 'Back to the sale' } };
  return null;
}

async function runStackNotices(db, { stackId = null, fetchImpl = fetch, budgetMs = 8000, now = () => Date.now(), log = console } = {}) {
  const started = now();
  const out = { due: 0, emailed: 0, skipped: 0, failed: 0, waiting: 0 };
  const { data: due, error } = await db.rpc('stack_notices_due', { p_limit: 300, p_stack_id: stackId });
  if (error) throw new Error(`stack_notices_due: ${error.message}`);
  const key = process.env.LOOPS_API_KEY;
  // Takes: one email per stack and side, once no new take has come in for DIGEST_MS.
  const groups = new Map();
  const list = [];
  for (const n of due || []) {
    // End reminders: skip stacks invoiced (or emptied) since; the seller's are grouped into one email per sale.
    if (n.kind === 'end_reminder') {
      if (n.status !== 'open') { await db.rpc('stack_notice_sent', { p_notice_id: n.notice_id }); out.skipped += 1; continue; }
      if (n.to === 'dealer') {
        const k = `end|${n.event?.id || ''}|${n.dealer?.handle || ''}|${n.email || ''}`;
        if (!groups.has(k)) { groups.set(k, { n: { ...n, stacks: [] }, ids: [] }); list.push(groups.get(k)); }
        const g = groups.get(k);
        g.ids.push(n.notice_id); g.n.stacks.push(n);
        continue;
      }
      list.push({ n, ids: [n.notice_id] }); continue;
    }
    if (!TAKE_KINDS.has(n.kind)) { list.push({ n, ids: [n.notice_id] }); continue; }
    const k = `${n.stack_id}|${n.kind}`;
    if (!groups.has(k)) { groups.set(k, { n: { ...n, cards: [] }, ids: [], newest: 0 }); list.push(groups.get(k)); }
    const g = groups.get(k);
    g.ids.push(n.notice_id);
    g.newest = Math.max(g.newest, Date.parse(n.notice_at || 0) || 0);
    const held = (n.items || []).some(i => i.card?.id === n.card?.id && i.status !== 'released');
    if (n.card && held && !g.n.cards.some(c => c.id === n.card.id)) g.n.cards.push(n.card);
  }
  const markAll = async ids => { for (const id of ids) await db.rpc('stack_notice_sent', { p_notice_id: id }); };
  for (const g of list) {
    if (now() - started > budgetMs) break;
    const n = g.n;
    out.due += 1;
    if (TAKE_KINDS.has(n.kind)) {
      if (g.newest && now() - g.newest < DIGEST_MS) { out.batching = (out.batching || 0) + 1; continue; }
      if (!n.cards.length) { await markAll(g.ids); out.skipped += 1; continue; }
      if (n.cards.length === 1) n.card = n.cards[0];
    }
    const mail = compose(n);
    if (!mail || !n.email) { await markAll(g.ids); out.skipped += 1; continue; }
    const tid = process.env[mail.templateEnv];
    if (!key || !tid) { out.waiting += 1; log.log?.(`[stack-notices] email not set up (${mail.templateEnv}); kept for later`); continue; }
    try {
      const r = await fetchImpl('https://app.loops.so/api/v1/transactional', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionalId: tid, email: n.email, dataVariables: mail.vars }),
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) { out.failed += 1; continue; }
    } catch { out.failed += 1; continue; }
    await markAll(g.ids);
    out.emailed += 1;
  }
  return out;
}

module.exports = { runStackNotices, compose, DIGEST_MS, holdEndText };
