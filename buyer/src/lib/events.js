// Stack sales on the buyer site: the hub /e/<slug> and the storefront chip. Shared helpers.

// Price bands on the hub (the spec's "price bands"), as search_listings cents.
export const PRICE_BANDS = {
  u5: { label: 'Under $5', max: 500 },
  '5-20': { label: '$5 to $20', min: 500, max: 2000 },
  '20-50': { label: '$20 to $50', min: 2000, max: 5000 },
  '50-100': { label: '$50 to $100', min: 5000, max: 10000 },
  '100+': { label: '$100 and up', min: 10000 },
};

export const PHASE_LABEL = { upcoming: 'Starts soon', live: 'Live now', ended: 'Ended' };

// "2 days 3 hours", "3 hours 12 minutes", "12 minutes", "less than a minute"
export function countdown(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const unit = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  if (d > 0) return h ? `${unit(d, 'day')} ${unit(h, 'hour')}` : unit(d, 'day');
  if (h > 0) return mm ? `${unit(h, 'hour')} ${unit(mm, 'minute')}` : unit(h, 'hour');
  return mm > 0 ? unit(mm, 'minute') : 'less than a minute';
}

// The line under the event name: "Ends in 1 day 4 hours", "Starts in 3 hours", "Ended Dec 14".
export function whenLine(e, now = Date.now()) {
  const start = Date.parse(e.starts_at), end = Date.parse(e.ends_at);
  if (e.phase === 'upcoming') return `Starts in ${countdown(start - now) || 'a moment'}`;
  if (e.phase === 'live') return `Ends in ${countdown(end - now) || 'a moment'}`;
  const d = new Date(Number.isFinite(end) ? end : now);
  return `Ended ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })}`;
}

// A `since` value from the URL (last visit), only when it's a real time in the last 60 days.
export function sinceParam(v, now = Date.now()) {
  const t = Date.parse(String(v || ''));
  if (!Number.isFinite(t) || t > now || now - t > 60 * 86400000) return null;
  return new Date(t).toISOString();
}

export const initials = name => String(name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2)
  .map(w => w[0].toUpperCase()).join('') || '?';

// A seller's record from their stacks (get_seller_stack_records; only sellers with 5+ shipped stacks have one).
// → ["Shipped with tracking: 24 of 24", "Usual time to ship: 2 days"], or [] when there's no record.
export function recordLines(rec) {
  if (!rec || !Number(rec.shipped)) return [];
  const d = Number(rec.usual_days);
  const days = !Number.isFinite(d) ? '' : d <= 0 ? 'Usually ships within a day' : `Usual time to ship: ${d} ${d === 1 ? 'day' : 'days'}`;
  return [`Shipped with tracking: ${Number(rec.tracked) || 0} of ${Number(rec.shipped)}`, days].filter(Boolean);
}
