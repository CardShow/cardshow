// Stack sale emails (X stack sales step 2, see CLAUDE.md "Take and Stacks"). Reads stack_notices_due(), sends each
// through Loops and marks it with stack_notice_sent(). Reuses "Hold - Dealer" / "Hold - Buyer" (LOOPS_HOLD_DEALER_ID /
// LOOPS_HOLD_BUYER_ID): all the text is in the data variables. Kinds:
//   take               → seller: a buyer took a card
//   invoice_requested  → seller: the buyer asked for their total
//   released           → the other side: a take was let go (or, to the buyer, the card sold at the table)
//   ended              → buyer: nothing left in their stack
// The invoice itself goes out as the order's 'confirmed' email (order-notices.js). Without LOOPS_API_KEY or an
// email's id nothing is marked sent.

const { whenText } = require('./hold-notices');

const SITE = () => (process.env.MARKETPLACE_SITE_URL || 'https://getcardshow.com').replace(/\/$/, '');
const money = c => (c == null ? '' : `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`);

function itemsText(n) {
  const items = (n.items || []).filter(i => i.status !== 'released');
  return items.map(i => `${i.card?.stock_code ? i.card.stock_code + ' · ' : ''}${i.card?.title || 'Card'} · ${money(i.price_cents)}`).join('\n');
}

// → { templateEnv, vars } or null when nobody is emailed.
function compose(n) {
  const dealer = n.dealer?.display_name || n.dealer?.handle || 'The seller';
  const buyer = n.buyer_name || 'A buyer';
  const xb = n.buyer_x_handle ? ` (@${n.buyer_x_handle} on X)` : '';
  const tag = n.event?.hashtags?.[0] ? `#${n.event.hashtags[0]}` : 'your stack sale';
  const card = n.card?.title || 'a card';
  const count = Number(n.held_count || 0);
  const stackLine = `${count} ${count === 1 ? 'card' : 'cards'} · ${money(Number(n.subtotal_cents || 0))}`;
  if (n.to === 'dealer') {
    const vars = { cardList: itemsText(n), buyerName: n.buyer_name || '', buyerContact: n.buyer_contact || '', buyerNote: '',
                   holdEnds: n.event?.ends_at ? whenText(n.event.ends_at) : '', actionUrl: `${SITE()}/app`, actionLabel: 'Open your stacks' };
    if (n.kind === 'take') return { templateEnv: 'LOOPS_HOLD_DEALER_ID', vars: { ...vars,
      headline: `${buyer} took ${card}`,
      message: `${buyer}${xb} took ${card} for ${money(n.card?.price_cents)} in ${tag}. Their stack: ${stackLine}. Send the invoice from Stacks in the CardShow app when they ask or when the sale ends.` } };
    if (n.kind === 'invoice_requested') return { templateEnv: 'LOOPS_HOLD_DEALER_ID', vars: { ...vars,
      headline: `${buyer} is ready to pay`,
      message: `${buyer}${xb} asked for their total in ${tag} (${stackLine}). Open Stacks in the CardShow app, check shipping and tap Send invoice.` } };
    if (n.kind === 'released') return { templateEnv: 'LOOPS_HOLD_DEALER_ID', vars: { ...vars,
      headline: `${buyer} let ${card} go`,
      message: `${buyer} let ${card} go, so it's back on sale in ${tag}.` } };
    return null;
  }
  const vars = { cardList: itemsText(n), actionUrl: `${SITE()}/account#stacks`, actionLabel: 'See your stack' };
  if (n.kind === 'released') return { templateEnv: 'LOOPS_HOLD_BUYER_ID', vars: { ...vars,
    headline: `${card} came off your stack`,
    message: `${card} is no longer in your stack from ${dealer} (${tag}). It may have sold at their table, or they let it go. You haven't been charged.` } };
  if (n.kind === 'ended') return { templateEnv: 'LOOPS_HOLD_BUYER_ID', vars: { ...vars,
    headline: `Your stack from ${dealer} is empty`,
    message: `Nothing is left in your stack from ${dealer} in ${tag}, so it's closed. You haven't been charged.`,
    actionUrl: n.event?.url ? SITE() + n.event.url : `${SITE()}/search`, actionLabel: 'Back to the sale' } };
  return null;
}

async function runStackNotices(db, { stackId = null, fetchImpl = fetch, budgetMs = 8000, now = () => Date.now(), log = console } = {}) {
  const started = now();
  const out = { due: 0, emailed: 0, skipped: 0, failed: 0, waiting: 0 };
  const { data: due, error } = await db.rpc('stack_notices_due', { p_limit: 100, p_stack_id: stackId });
  if (error) throw new Error(`stack_notices_due: ${error.message}`);
  const key = process.env.LOOPS_API_KEY;
  for (const n of due || []) {
    if (now() - started > budgetMs) break;
    out.due += 1;
    const mail = compose(n);
    if (!mail || !n.email) { await db.rpc('stack_notice_sent', { p_notice_id: n.notice_id }); out.skipped += 1; continue; }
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
    await db.rpc('stack_notice_sent', { p_notice_id: n.notice_id });
    out.emailed += 1;
  }
  return out;
}

module.exports = { runStackNotices, compose };
