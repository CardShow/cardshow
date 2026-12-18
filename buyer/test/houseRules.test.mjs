// House rules lines (src/lib/houseRules.js).   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { houseRulesLines } from '../src/lib/houseRules.js';

const full = { claim_word: 'take', accepts_offers: true, takes_beat_offers: true, gs_fee_pct: 3,
  shipping_rules: [{ name: 'PWE', max_cards: 3, cents: 200 }, { name: 'BMWT', max_cards: null, cents: 750 }],
  free_over_cents: 5000, max_cards_per_stack: 20, ships_with: 'USPS', holder_not_included: true, pay_within_hours: 48 };

test('every rule becomes a plain line', () => {
  assert.deepEqual(houseRulesLines(full, ['paypal', 'venmo']), [
    'Claim a card with "take". A take beats any offer.',
    'Offers welcome.',
    'Shipping: PWE $2 (up to 3 cards) · BMWT $7.50.',
    'Free shipping over $50.',
    'Ships with USPS.',
    'Holders shown in the photos don\'t ship.',
    'Pay with PayPal or Venmo. PayPal Goods & Services adds 3%.',
    'Pay within 48 hours of your invoice.',
    'Up to 20 cards per stack.',
  ]);
});

test('no offers: firm prices, no "beats any offer"', () => {
  const l = houseRulesLines({ ...full, accepts_offers: false }, []);
  assert.equal(l[0], 'Claim a card with "take".');
  assert.equal(l[1], 'No offers. Prices are firm.');
  assert.ok(l.includes('PayPal Goods & Services adds 3%.'));
});

test('nothing set: no lines; a $0 tier reads free; one card is singular', () => {
  assert.deepEqual(houseRulesLines(null), []);
  const l = houseRulesLines({ claim_word: 'mine', shipping_rules: [{ name: 'Local', max_cards: 1, cents: 0 }] });
  assert.equal(l[0], 'Claim a card with "mine".');
  assert.equal(l[2], 'Shipping: Local free (up to 1 card).');
});

test('lines never carry a payment handle', () => {
  const l = houseRulesLines(full, ['venmo']).join(' ');
  assert.ok(!/@/.test(l));
});
