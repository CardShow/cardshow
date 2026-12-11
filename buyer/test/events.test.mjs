// Stack sale helpers (src/lib/events.js).   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { countdown, whenLine, sinceParam, initials, PRICE_BANDS } from '../src/lib/events.js';

const H = 3600000, D = 24 * H;
test('countdown in plain words', () => {
  assert.equal(countdown(D + 4 * H + 10 * 60000), '1 day 4 hours');
  assert.equal(countdown(2 * D), '2 days');
  assert.equal(countdown(3 * H + 12 * 60000), '3 hours 12 minutes');
  assert.equal(countdown(H), '1 hour');
  assert.equal(countdown(12 * 60000), '12 minutes');
  assert.equal(countdown(20000), 'less than a minute');
  assert.equal(countdown(-5), '');
});
test('when line by phase', () => {
  const now = Date.parse('2026-12-12T18:00:00Z');
  assert.equal(whenLine({ phase: 'upcoming', starts_at: '2026-12-12T21:00:00Z', ends_at: '2026-12-14T05:00:00Z' }, now), 'Starts in 3 hours');
  assert.equal(whenLine({ phase: 'live', starts_at: '2026-12-12T17:00:00Z', ends_at: '2026-12-13T20:00:00Z' }, now), 'Ends in 1 day 2 hours');
  assert.equal(whenLine({ phase: 'ended', starts_at: '2026-12-12T17:00:00Z', ends_at: '2026-12-14T05:00:00Z' }, now), 'Ended Dec 13');
});
test('since: only a real time in the last 60 days', () => {
  const now = Date.parse('2026-12-12T18:00:00Z');
  assert.equal(sinceParam('2026-12-10T00:00:00Z', now), '2026-12-10T00:00:00.000Z');
  assert.equal(sinceParam('2026-01-01T00:00:00Z', now), null);
  assert.equal(sinceParam('2027-01-01T00:00:00Z', now), null);
  assert.equal(sinceParam('nope', now), null);
});
test('initials and price bands', () => {
  assert.equal(initials('Dealer B'), 'DB');
  assert.equal(initials('chuy'), 'C');
  assert.equal(initials(''), '?');
  assert.deepEqual(PRICE_BANDS['5-20'], { label: '$5 to $20', min: 500, max: 2000 });
  assert.equal(PRICE_BANDS.u5.min, undefined);
});
