// A seller's stack sale rules as plain lines (storefront and, from Phase 2, the event hub).
// Keep in step with xsRulesLines() in js/x-stacks.js (the seller's preview in the app).
// Never payment handles: the database only returns payment kinds (venmo, paypal...).

const PAY_LABELS = { venmo: 'Venmo', paypal: 'PayPal', cashapp: 'Cash App', zelle: 'Zelle', link: 'a payment link', other: 'other ways' };

function money(cents) {
  const n = Number(cents) / 100;
  return '$' + (Number.isInteger(n) ? n.toString() : n.toFixed(2));
}
function list(words) {
  if (words.length <= 1) return words.join('');
  return words.slice(0, -1).join(', ') + ' or ' + words[words.length - 1];
}

export function houseRulesLines(r, kinds = []) {
  if (!r) return [];
  const out = [];
  const claim = r.claim_word || 'take';
  out.push(`Claim a card with "${claim}".` + (r.takes_beat_offers && r.accepts_offers ? ' A take beats any offer.' : ''));
  out.push(r.accepts_offers ? 'Offers welcome.' : 'No offers. Prices are firm.');
  const tiers = Array.isArray(r.shipping_rules) ? r.shipping_rules : [];
  if (tiers.length) {
    out.push('Shipping: ' + tiers.map(t => `${t.name} ${t.cents ? money(t.cents) : 'free'}`
      + (t.max_cards ? ` (up to ${t.max_cards} card${t.max_cards === 1 ? '' : 's'})` : '')).join(' · ') + '.');
  }
  if (r.free_over_cents) out.push(`Free shipping over ${money(r.free_over_cents)}.`);
  if (r.ships_with) out.push(`Ships with ${r.ships_with}.`);
  if (r.holder_not_included) out.push('Holders shown in the photos don\'t ship.');
  const k = (kinds || []).map(x => PAY_LABELS[x] || x);
  if (k.length) out.push(`Pay with ${list(k)}.` + (Number(r.gs_fee_pct) > 0 ? ` PayPal Goods & Services adds ${Number(r.gs_fee_pct)}%.` : ''));
  else if (Number(r.gs_fee_pct) > 0) out.push(`PayPal Goods & Services adds ${Number(r.gs_fee_pct)}%.`);
  if (r.pay_within_hours) out.push(`Pay within ${r.pay_within_hours} hours of your invoice.`);
  if (r.max_cards_per_stack) out.push(`Up to ${r.max_cards_per_stack} cards per stack.`);
  return out;
}
