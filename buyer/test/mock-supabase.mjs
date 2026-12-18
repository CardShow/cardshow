// A tiny stand-in for Supabase used by the buyer-site tests: the public RPCs, saved_searches, password
// sign-in, and public storage. Synthetic data only. start() → { url, state, close }.
import http from 'node:http';

// A catalog image is small, like CardSight's (160x224).
const CATALOG_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAKAAAADgCAIAAAAL9foWAAABYklEQVR42u3RAREAAAQAMcSUSWg5uH2EX3ZP6G9lAWABFmABFmABFmDAAizAAizAAizAgAVYgAVYgAVYgAUYsAALsAALsAALMGABFmABFmABFmDAAizAAizAAizAAgxYgAVYgAVYgAUYsAALsAALsAALMGABFmABFmABFmABBizAAizAAizAAgxYgAVYgAVYgAVYgAELsAALsAALsAADFmABFmABFmABBizAAizAAizAAizAgAVYgAVYgAVYgAELsAALsAALsAADFmABFmABFmABFmDAAizAAizAAizAgAVYgAVYgAVYgAUYsAALsAALsAALMGABFmABFmABFmDAAizAAizAAizAAgxYgAVYgAVYgAUYsAALsAALsAALMGABFmABFmABFmABBizAAizAAizAAgxYgAVYgAVYgAVYgAELsAALsAALsAADFmABFmABFmABBizAAizAAizAAizAgHW9BTKuAwApJTkQAAAAAElFTkSuQmCC', 'base64');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const now = Date.now();
const day = 86400000;
const iso = t => new Date(t).toISOString();
const d = n => iso(now + n * day).slice(0, 10);

// A show from The Card Shop Finder: credit + url exactly as CSF sent it, local times, admission.
export const CSF_URL = 'https://thecardshopfinder.com/event/bay-area-card-show/?utm_source=cardshow&utm_medium=partner_feed&utm_campaign=events';
export function csfShow() {
  return { id: 'show_csf77', name: 'Bay Area Card Show', start_date: d(9), end_date: d(9), venue: 'Fairgrounds', city: 'San Jose', state: 'CA',
    url: '/s/bay-area-card-show-2026', source: 'csf', source_url: CSF_URL, attribution: 'via The Card Shop Finder',
    time_start: '09:00', admission_price: 0 };
}

export function listings() {
  const show = { id: 'show_monster', name: 'Monster Show', start_date: d(2), end_date: d(4), venue: 'Cal Expo', city: 'Sacramento', state: 'CA', table_number: '12',
    url: '/s/monster-show-2026', pickup: true };
  const csf = csfShow();
  const dealerA = { handle: 'dealer_a', display_name: 'Dealer A', url: '/d/dealer_a' };
  const dealerB = { handle: 'dealer_b', display_name: 'Dealer B', url: '/d/dealer_b' };
  return [
    { id: '11111111-1111-4111-8111-111111111111', url: '/c/11111111-1111-4111-8111-111111111111-1999-pokemon-base-set-charizard-holo-psa-10',
      title: '1999 Pokemon Base Set Charizard Holo PSA 10', player: 'Charizard', year: 1999, set: 'Base Set', number: '4', parallel: 'Holo',
      grader: 'PSA', grade: 10, grade_key: 'PSA 10', cert_number: '12345678', category: 'TCG', subcategory: 'Pokémon',
      listing_status: 'active', price_cents: 1800000, comp: { value_cents: 2100000, low_cents: 1900000, high_cents: 2300000, sales_30d: 6, few_sales: false, refreshed_at: iso(now - 2 * day) },
      pct_of_comp: 0.857, deal: true, accepts_offers: true, sale_modes: ['ship', 'local_pickup'], shipping_cents: 500, gtcr_clear: true,
      image: { photo_path: '11111111-1111-4111-8111-111111111111/cap.jpg', has_photo: true }, dealer: dealerA, show, listed_at: iso(now - day),
      _whatsapp: '15551234567', _instagram: 'dealer_a', features: ['RC'], _events: ['thfstack26'], _auto: true },
    { id: '22222222-2222-4222-8222-222222222222', url: '/c/22222222-2222-4222-8222-222222222222-2024-prizm-jayden-daniels-silver',
      title: '2024 Prizm Jayden Daniels Silver', player: 'Jayden Daniels', year: 2024, set: 'Prizm', number: '331', parallel: 'Silver',
      grade_key: 'Raw', category: 'Sports', subcategory: 'Football', listing_status: 'active', price_cents: 4500, comp_unavailable: true,
      deal: false, sale_modes: ['ship'], gtcr_clear: false, accepts_offers: false,
      image: { stock_image_url: '/.netlify/functions/card-image?id=abc', catalog_image: true }, dealer: dealerB, show: csf, listed_at: iso(now - 3 * day),
      _events: ['thfstack26'], _numbered: true },
    { id: '33333333-3333-4333-8333-333333333333', url: '/c/33333333-3333-4333-8333-333333333333-wemby-prizm-bgs-9-5',
      title: 'Wemby Prizm BGS 9.5', player: 'Victor Wembanyama', grader: 'BGS', grade: 9.5, grade_key: 'BGS 9.5', cert_number: '999',
      listing_status: 'reserved', price_cents: 90000, comp: { value_cents: 80000, sales_30d: 1, few_sales: true, refreshed_at: iso(now) },
      pct_of_comp: 1.125, deal: false, sale_modes: ['ship'], image: {}, dealer: dealerB, listed_at: iso(now - 5 * day) },
    { id: '44444444-4444-4444-8444-444444444444', url: '/c/44444444-4444-4444-8444-444444444444-sold-card',
      title: 'Sold card', grade_key: 'Raw', listing_status: 'sold', price_cents: 1000, image: {}, dealer: dealerA, listed_at: iso(now - 9 * day) },
  ];
}

// Dealer A has linked X (dealer B hasn't).
export const X_DEALER_A = { handle: 'dealera_cards', user_id: '1234567', url: 'https://x.com/dealera_cards',
  dm_url: 'https://x.com/messages/compose?recipient_id=1234567' };

// A live stack sale with two dealers (dealer A has house rules and a logo).
export function stackEvent() {
  return { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26', 'thfstacks'], status: 'live', phase: 'live',
    starts_at: iso(now - 3600000), ends_at: iso(now + day + 4 * 3600000), url: '/e/thfstack26', cards: 2, sellers_count: 2,
    raffle_note: 'Every stack over $50 gets a raffle entry. Drawing on the host\'s X live.',
    host: { handle: 'chuy', display_name: 'Chuy', url: '/d/chuy' },
    sellers: [
      { handle: 'dealer_a', display_name: 'Dealer A', url: '/d/dealer_a', logo_path: 'aaaaaaaa-0000-4000-8000-000000000001/logo-1.png', cards: 1,
        x: X_DEALER_A,
        payment_kinds: ['paypal'], rules: { claim_word: 'take', accepts_offers: true, takes_beat_offers: true, gs_fee_pct: 0, shipping_rules: [],
          ships_with: 'USPS', holder_not_included: false } },
      { handle: 'dealer_b', display_name: 'Dealer B', url: '/d/dealer_b', cards: 1, payment_kinds: [], rules: null },
    ] };
}

export async function start({ port = 0 } = {}) {
  const state = { calls: [], saved: [], refresh: [], holds: [], holdCalls: [], offers: [], offerCalls: [], orders: [], orderCalls: [], takeLive: new Set(), takes: [], stackCalls: [], users: { 'buyer@example.test': 'password123' }, failSearch: false };
  const all = listings();
  const pub = l => { const { _whatsapp, _instagram, features, _events, _auto, _numbered, ...rest } = l; return rest; };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let body = '';
    for await (const c of req) body += c;
    const j = body ? JSON.parse(body) : {};
    const send = (status, data, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    if (req.method === 'OPTIONS') return send(204, '', 'text/plain');
    state.calls.push({ method: req.method, path: url.pathname, body: j, query: url.search });

    if (url.pathname === '/.netlify/functions/card-image') return send(200, CATALOG_PNG, 'image/png');
    if (url.pathname.startsWith('/storage/v1/object/public/') || url.pathname.startsWith('/assets/')) return send(200, PNG, 'image/png');
    const m = /^\/rest\/v1\/rpc\/(\w+)$/.exec(url.pathname);
    if (m) {
      const name = m[1];
      if (name === 'search_listings') {
        if (state.failSearch) return send(500, { message: 'boom' });
        const p = j.p || {};
        let rows = all.filter(l => l.listing_status === 'active');
        if (p.q) rows = rows.filter(l => p.q.toLowerCase().split(/\s+/).every(w => l.title.toLowerCase().includes(w)));
        if (p.dealer) rows = rows.filter(l => l.dealer.handle === p.dealer);
        if (p.show_id) rows = rows.filter(l => l.show?.id === p.show_id);
        if (p.near) rows = rows.filter(l => l.show).map(l => ({ ...l, miles: 3.2 }));
        if (p.category) rows = rows.filter(l => l.category === p.category);
        if (p.raw === true) rows = rows.filter(l => l.grade_key === 'Raw');
        if (p.raw === false) rows = rows.filter(l => l.grade_key !== 'Raw');
        if (p.deals_only) rows = rows.filter(l => l.deal);
        if (p.price_max_cents != null) rows = rows.filter(l => l.price_cents <= p.price_max_cents);
        if (p.price_min_cents != null) rows = rows.filter(l => l.price_cents >= p.price_min_cents);
        if (p.event) rows = rows.filter(l => (l._events || []).includes(p.event));
        if (p.numbered) rows = rows.filter(l => l._numbered);
        if (p.auto) rows = rows.filter(l => l._auto);
        if (p.listed_after) rows = rows.filter(l => Date.parse(l.listed_at) > Date.parse(p.listed_after));
        if (p.sort === 'price_asc') rows = [...rows].sort((a, b) => a.price_cents - b.price_cents);
        const off = p.offset || 0, lim = p.limit || 24;
        return send(200, { total: rows.length, limit: lim, offset: off, results: rows.slice(off, off + lim).map(pub) });
      }
      if (name === 'get_listing') {
        const l = all.find(x => x.id === j.p_id);
        if (!l) return send(200, { error: 'not_found' });
        const { _whatsapp, _instagram, ...rest } = l;
        return send(200, { ...rest, dealer: { ...l.dealer, ...(_whatsapp ? { whatsapp: _whatsapp } : {}), ...(_instagram ? { instagram: _instagram } : {}) } });
      }
      if (name === 'get_dealer_storefront') {
        const h = String(j.p_handle || '').toLowerCase();
        if (h === 'dealer_a') return send(200, { handle: 'dealer_a', display_name: 'Dealer A', instagram: 'dealer_a', listings: 1, url: '/d/dealer_a',
          bio: 'Vintage baseball & Pokemon slabs. Pickup at NorCal shows.', whatsapp: '15550102000',
          logo_path: 'aaaaaaaa-0000-4000-8000-000000000001/logo-1.png',
          shows: [{ id: 'show_monster', name: 'Monster Show', start_date: '2030-10-09', end_date: '2030-10-11', venue: 'Cal Expo',
                    city: 'Sacramento', state: 'CA', table_number: '12', cards: 1, url: '/s/monster-show-2026', source: 'cardshow' }] });
        if (h === 'dealer_b') return send(200, { handle: 'dealer_b', display_name: 'Dealer B', listings: 1, url: '/d/dealer_b' });
        return send(200, { error: 'not_found' });
      }
      if (name === 'get_stack_event') {
        const k = String(j.p_key || '').toLowerCase().replace(/^#+/, '');
        if (k === 'thfstack26' || k === 'thfstacks') return send(200, stackEvent());
        if (k === 'thfstack25') return send(200, Object.assign(stackEvent(), { slug: 'thfstack25', name: 'THF Stack 25', hashtags: ['thfstack25'],
          phase: 'ended', starts_at: iso(now - 3 * day), ends_at: iso(now - day), url: '/e/thfstack25' }));
        if (k === 'bst-gotdemcards-20261214') return send(200, Object.assign(stackEvent(), { slug: 'bst-gotdemcards-20261214',
          name: 'Sunday Cards on Cards', kind: 'bst_thread', hashtags: [], raffle_note: null, url: '/e/bst-gotdemcards-20261214',
          thread_url: 'https://x.com/GotdemCards/status/2132088413994074562',
          host: { display_name: '@GotdemCards', x: { handle: 'GotdemCards', url: 'https://x.com/GotdemCards' } } }));
        return send(200, { error: 'not_found' });
      }
      if (name === 'dealer_stack_events') {
        const h = String(j.p_handle || '').toLowerCase();
        if (h === 'dealer_a' || h === 'dealer_b') return send(200, [{ slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'],
          url: '/e/thfstack26', phase: 'live', cards: 1, starts_at: iso(now - 3600000), ends_at: iso(now + day) }]);
        return send(200, []);
      }
      if (name === 'get_seller_stack_records') {
        const hs = (j.p_handles || []).map(h => String(h).toLowerCase());
        return send(200, hs.includes('dealer_a') ? { dealer_a: { shipped: 24, tracked: 24, usual_days: 2 } } : {});
      }
      if (name === 'get_seller_x_accounts') {
        const hs = (j.p_handles || []).map(h => String(h).toLowerCase());
        return send(200, hs.includes('dealer_a') ? { dealer_a: X_DEALER_A } : {});
      }
      if (name === 'get_seller_house_rules') {
        const h = String(j.p_handle || '').toLowerCase();
        if (h === 'dealer_a') return send(200, { handle: 'dealer_a', payment_kinds: ['paypal', 'venmo'], rules: {
          claim_word: 'take', accepts_offers: true, takes_beat_offers: true, gs_fee_pct: 3,
          shipping_rules: [{ name: 'PWE', max_cards: 3, cents: 200 }, { name: 'BMWT', max_cards: null, cents: 700 }],
          free_over_cents: 5000, max_cards_per_stack: null, ships_with: 'USPS', holder_not_included: true, pay_within_hours: 48 } });
        if (h === 'dealer_b') return send(200, { handle: 'dealer_b', rules: null, payment_kinds: [] });
        return send(200, { error: 'not_found' });
      }
      if (name === 'get_show_page') {
        const k = String(j.p_key || '');
        if (k === 'show_monster') return send(200, { redirect: '/s/monster-show-2026' });
        if (k === 'bay-area-card-show-2026' || k === 'gone-show-2026') {
          const c = csfShow();
          return send(200, { ...c, key: k, url: '/s/' + k, listed: k !== 'gone-show-2026', removed: k === 'gone-show-2026', ended: false,
            listed_cards: 1, show_page: '/show.html?id=show_csf77', dealers: [] });
        }
        if (k !== 'monster-show-2026') return send(200, { error: 'not_found' });
        return send(200, { id: 'show_monster', key: k, url: '/s/' + k, name: 'Monster Show', start_date: d(2), end_date: d(4),
          venue: 'Cal Expo', city: 'Sacramento', state: 'CA', street_address: '1600 Exposition Blvd', website: 'https://monster.example',
          listed: true, ended: false, listed_cards: 1, show_page: '/show.html?id=show_monster',
          dealers: [{ handle: 'dealer_a', display_name: 'Dealer A', table_number: '12', url: '/d/dealer_a', listings: 1 },
                    { handle: 'dealer_b', display_name: 'Dealer B', url: '/d/dealer_b', listings: 0 }] });
      }
      if (name === 'list_upcoming_shows') {
        const p = j.p || {};
        state.showArgs = p;
        if (p.state && p.state !== 'CA') return send(200, []);
        return send(200, [{ id: 'show_monster', name: 'Monster Show', url: '/s/monster-show-2026', start_date: d(2), end_date: d(4),
          venue: 'Cal Expo', city: 'Sacramento', state: 'CA', listed_cards: 1, source: 'cardshow', ...(p.near ? { miles: 4.1 } : {}) },
          { ...csfShow(), listed_cards: 1 }]);
      }
      // holds (signed-in only; the token stands in for auth.uid())
      if (['place_hold', 'cancel_hold', 'my_holds'].includes(name)) {
        if (!/tok-buyer/.test(req.headers.authorization || '')) return send(401, { message: 'JWT required' });
        const full = l => { const { _whatsapp, _instagram, ...rest } = l;
          return { ...rest, dealer: { ...l.dealer, ...(_whatsapp ? { whatsapp: _whatsapp } : {}), ...(_instagram ? { instagram: _instagram } : {}) } }; };
        if (name === 'my_holds') return send(200, state.holds.map(h => ({ ...h, cards: [full(all.find(x => x.id === h.listing_id))] })));
        if (name === 'cancel_hold') {
          const h = state.holds.find(x => x.id === j.p_reservation_id);
          if (!h) return send(200, { error: 'not_found' });
          h.status = 'released'; h.end_reason = 'buyer_cancelled';
          all.find(x => x.id === h.listing_id).listing_status = 'active';
          return send(200, { ok: true });
        }
        const l = all.find(x => x.id === j.p_listing_id);
        if (!l) return send(200, { error: 'not_found' });
        if (!String(j.p_name || '').trim()) return send(200, { error: 'missing_name' });
        const mine = state.holds.find(h => h.listing_id === l.id && h.status === 'active');
        if (mine) return send(200, { error: 'already_yours', reservation_id: mine.id, expires_at: mine.expires_at });
        if (l.listing_status !== 'active') return send(200, { error: 'unavailable' });
        const h = { id: `ab000000-0000-4000-8000-00000000000${state.holds.length}`, listing_id: l.id, status: 'active',
          created_at: iso(Date.now()), expires_at: iso(Date.now() + day), name: j.p_name, contact: j.p_contact, note: j.p_note };
        state.holds.push(h); state.holdCalls.push(j); l.listing_status = 'reserved';
        return send(200, { ok: true, reservation_id: h.id, expires_at: h.expires_at });
      }
      // Claimed on X (20270105120000): tests set state.claim = { code, x, ids }; attaching moves the cards into the buyer's stack.
      if (name === 'stack_claim_preview' || name === 'stack_claim_attach') {
        const me = /tok-buyer/.test(req.headers.authorization || '');
        const c = state.claim;
        if (!c || c.code !== j.p_code || c.closed) return send(200, { error: 'not_found' });
        if (c.used) return send(200, { error: 'already_linked', ...(me ? { yours: true } : {}) });
        const cards = c.ids.map(id => all.find(x => x.id === id));
        const st = { id: 'ae000000-0000-4000-8000-000000000001', status: 'open', buyer_x_handle: c.x, held_count: cards.length,
          subtotal_cents: cards.reduce((a, l) => a + l.price_cents, 0),
          event: { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], ends_at: iso(now + day), grace_hours: 24, url: '/e/thfstack26' },
          dealer: { handle: 'dealer_a', display_name: 'Dealer A', x: X_DEALER_A },
          items: cards.map((l, i) => ({ id: 'af00000' + i, status: 'held', price_cents: l.price_cents, card: pub(l) })) };
        if (name === 'stack_claim_preview') return send(200, { stack: st, own: false });
        if (!me) return send(401, { message: 'JWT required' });
        state.claimCalls = [...(state.claimCalls || []), j];
        if (!String(j.p_name || '').trim()) return send(200, { error: 'missing_name' });
        c.used = true; state.takeX = c.x;
        cards.forEach(l => { l.listing_status = 'reserved'; state.takes.push({ id: `ad100000-0000-4000-8000-00000000000${state.takes.length}`, listing_id: l.id, status: 'held', price_cents: l.price_cents }); });
        return send(200, { ok: true, stack_id: st.id, merged: false, stack: st });
      }
      // stack sales: Take (enough of 20261231120000_x_stacks_take.sql; tests put card ids in state.takeLive)
      if (name === 'listing_take_state') {
        const me = /tok-buyer/.test(req.headers.authorization || '');
        const out = {};
        for (const id of j.p_ids || []) {
          if (!state.takeLive.has(id)) continue;
          const l = all.find(x => x.id === id); if (!l) continue;
          const mine = me && state.takes.some(t => t.listing_id === id && t.status === 'held');
          out[id] = { event: { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], ends_at: iso(now + day), url: '/e/thfstack26' },
            claim_word: 'take', taken: l.listing_status !== 'active', ...(mine ? { mine: true } : {}) };
        }
        return send(200, out);
      }
      if (['take_listing', 'my_stacks', 'release_stack_item', 'request_stack_invoice', 'x_my_account'].includes(name)) {
        if (!/tok-buyer/.test(req.headers.authorization || '')) return send(401, { message: 'JWT required' });
        state.stackCalls.push({ name, ...j });
        const SID = 'ac000000-0000-4000-8000-000000000001';
        const stack = () => {
          const held = state.takes.filter(t => t.status === 'held');
          return { id: SID, status: state.stackStatus || 'open', buyer_x_handle: state.takeX || undefined, invoice_requested_at: state.invoiceAsked || undefined,
            ship_to: state.stackShipTo, held_count: held.length, subtotal_cents: held.reduce((a, t) => a + t.price_cents, 0),
            shipping_estimate_cents: held.length ? 500 : undefined, rules: { claim_word: 'take', gs_fee_pct: 3 },
            event: { slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], url: '/e/thfstack26' },
            dealer: { handle: 'dealer_a', display_name: 'Dealer A', x: X_DEALER_A },
            items: state.takes.map(t => ({ id: t.id, status: t.status, price_cents: t.price_cents, card: pub(all.find(x => x.id === t.listing_id)) })) };
        };
        if (name === 'x_my_account') return send(200, { error: 'not_a_seller' });
        if (name === 'my_stacks') return send(200, state.takes.length ? [stack()] : []);
        if (name === 'release_stack_item') {
          const t = state.takes.find(x => x.id === j.p_item_id);
          if (!t || t.status !== 'held') return send(200, { error: 'not_open' });
          t.status = 'released'; all.find(x => x.id === t.listing_id).listing_status = 'active';
          return send(200, { ok: true, stack: stack() });
        }
        if (name === 'request_stack_invoice') {
          const a = j.p_ship_to || {};
          if (!/^[A-Z]{2}$/.test(a.state || '') || !/^\d{5}$/.test(a.postal || '') || !a.line1) return send(200, { error: 'bad_address' });
          state.stackShipTo = a; state.invoiceAsked = iso(Date.now());
          return send(200, { ok: true, stack: stack() });
        }
        const l = all.find(x => x.id === j.p_listing_id);
        if (!l) return send(200, { error: 'not_found' });
        if (!state.takeLive.has(l.id)) return send(200, { error: 'not_in_live_sale' });
        if (!String(j.p_name || '').trim()) return send(200, { error: 'missing_name' });
        const x = String(j.p_x_handle || '').trim().replace(/^@/, '');
        if (x && !/^[A-Za-z0-9_]{1,15}$/.test(x)) return send(200, { error: 'bad_x_handle' });
        if (state.takes.some(t => t.listing_id === l.id && t.status === 'held')) return send(200, { error: 'already_yours' });
        if (l.listing_status !== 'active') return send(200, { error: 'taken' });
        if (x) state.takeX = x;
        const t = { id: `ad000000-0000-4000-8000-00000000000${state.takes.length}`, listing_id: l.id, status: 'held', price_cents: l.price_cents };
        state.takes.push(t); l.listing_status = 'reserved';
        return send(200, { ok: true, stack_id: SID, item_id: t.id, expires_at: iso(now + 2 * day), stack: stack() });
      }
      // orders (enough of 20261212120000_marketplace_orders.sql; tests move the dealer's side by editing state.orders)
      if (['place_order', 'my_orders', 'cancel_order', 'order_received', 'order_buyer_paid'].includes(name)) {
        if (!/tok-buyer/.test(req.headers.authorization || '')) return send(401, { message: 'JWT required' });
        state.orderCalls.push({ name, ...j });
        if (name === 'my_orders') return send(200, state.orders.map(o => ({ ...o, total_cents: o.subtotal_cents + (o.shipping_cents || 0),
          cards: o.listing_ids.map(id => pub(all.find(x => x.id === id))), dealer: { handle: 'dealer_a', display_name: 'Dealer A' } })));
        if (name !== 'place_order') {
          const o = state.orders.find(x => x.id === j.p_order_id);
          if (!o) return send(200, { error: 'not_found' });
          if (name === 'order_buyer_paid') {
            if (!['ff', 'gs'].includes(j.p_how)) return send(200, { error: 'bad_how' });
            const amt = o.subtotal_cents + (o.shipping_cents || 0) + (j.p_how === 'gs' ? (o.payment_fee_cents || 0) : 0);
            Object.assign(o, { buyer_paid_at: iso(Date.now()), buyer_paid_how: j.p_how, buyer_paid_method: j.p_method, buyer_paid_cents: amt });
            return send(200, { ok: true, amount_cents: amt });
          }
          if (name === 'cancel_order') { o.status = 'cancelled'; o.end_reason = 'buyer_cancelled'; all.find(x => x.id === o.listing_ids[0]).listing_status = 'active'; return send(200, { ok: true, status: 'cancelled' }); }
          o.status = 'completed'; return send(200, { ok: true });
        }
        const l = all.find(x => x.id === j.p_listing_id);
        if (!l) return send(200, { error: 'not_found' });
        if (!String(j.p_name || '').trim()) return send(200, { error: 'missing_name' });
        const modes = l.sale_modes || ['ship'];
        if (!modes.includes(j.p_fulfillment)) return send(200, { error: 'fulfillment_not_offered' });
        const a = j.p_ship_to;
        if (j.p_fulfillment === 'ship' && !(a && a.name && a.line1 && a.city && /^[A-Z]{2}$/.test(a.state || '') && /^\d{5}(-\d{4})?$/.test(a.postal || '')))
          return send(200, { error: 'bad_address' });
        const hold = state.holds.find(h => h.listing_id === l.id && h.status === 'active');
        if (l.listing_status !== 'active' && !hold) return send(200, { error: 'unavailable' });
        if (hold) { hold.status = 'converted'; hold.end_reason = 'ordered'; }
        const o = { id: `0d000000-0000-4000-8000-00000000000${state.orders.length}`, listing_ids: [l.id], card_count: 1, status: 'awaiting_confirmation',
          fulfillment: j.p_fulfillment, subtotal_cents: hold?.agreed_cents ?? l.price_cents, shipping_cents: j.p_fulfillment === 'ship' ? (l.shipping_cents ?? null) : null,
          ship_to: a || undefined, confirm_by: iso(Date.now() + 2 * 3600e3), created_at: iso(Date.now()), buyer_name: j.p_name,
          ...(j.p_fulfillment === 'local_pickup' ? { pickup_code: '482913', pickup_show: { id: 'show_monster', name: 'Monster Show', table_number: '12' } } : {}) };
        state.orders.push(o); l.listing_status = 'reserved';
        return send(200, { ok: true, order_id: o.id, status: o.status, confirm_by: o.confirm_by });
      }
      // offers (enough of 20261208120000_marketplace_offers.sql; tests move the dealer's side by editing state.offers)
      if (['make_offer', 'make_bundle_offer', 'my_offers', 'buyer_respond_offer', 'withdraw_offer'].includes(name)) {
        if (!/tok-buyer/.test(req.headers.authorization || '')) return send(401, { message: 'JWT required' });
        state.offerCalls.push({ name, ...j });
        const full = l => { const { _whatsapp, _instagram, ...rest } = l;
          return { ...rest, dealer: { ...l.dealer, ...(_whatsapp ? { whatsapp: _whatsapp } : {}), ...(_instagram ? { instagram: _instagram } : {}) } }; };
        const accept = (o, l) => {
          const h = { id: `ac000000-0000-4000-8000-00000000000${state.holds.length}`, listing_id: l.id, status: 'active', created_at: iso(Date.now()),
            expires_at: iso(Date.now() + day), agreed_cents: o.amount_cents, from_offer: true };
          state.holds.push(h); l.listing_status = 'reserved';
          Object.assign(o, { status: 'accepted', updated_at: iso(Date.now()), hold: { id: h.id, status: 'active', expires_at: h.expires_at } });
          return { ok: true, status: 'accepted', offer_id: o.id, reservation_id: h.id, hold_expires_at: h.expires_at, agreed_cents: o.amount_cents };
        };
        if (name === 'my_offers') return send(200, state.offers.map(o => { const ids = o.listing_ids || [o.listing_id];
          return { ...o, listing_ids: ids, card_count: ids.length, can_counter: o.moves < 3,
                   card: full(all.find(x => x.id === ids[0])), cards: ids.map(id => full(all.find(x => x.id === id))) }; }));
        if (name === 'make_bundle_offer') {
          const ids = [...new Set(j.p_listing_ids || [])];
          const ls = ids.map(id => all.find(x => x.id === id));
          if (ls.some(x => !x)) return send(200, { error: 'not_found' });
          if (new Set(ls.map(x => x.dealer.handle)).size > 1) return send(200, { error: 'multiple_dealers' });
          const bad = ls.filter(x => x.listing_status !== 'active').map(x => x.id);
          if (bad.length) return send(200, { error: 'unavailable', unavailable: bad });
          const noff = ls.filter(x => x.accepts_offers === false).map(x => x.id);
          if (noff.length) return send(200, { error: 'no_offers', no_offers: noff });
          const total = ls.reduce((t, x) => t + x.price_cents, 0);
          if (!(j.p_amount_cents >= 100)) return send(200, { error: 'bad_amount' });
          if (j.p_amount_cents > total) return send(200, { error: 'above_price', price_cents: total });
          const open = state.offers.find(x => ['pending', 'countered'].includes(x.status) && (x.listing_ids || [x.listing_id]).some(id => ids.includes(id)));
          if (open) return send(200, { error: 'already_open', offer_id: open.id });
          const n = { id: `0f000000-0000-4000-8000-0000000000${10 + state.offers.length}`, listing_id: ids[0], listing_ids: ids, status: 'pending',
            amount_cents: j.p_amount_cents, offer_cents: j.p_amount_cents, asking_cents: total, last_by: 'buyer', moves: 1,
            history: [{ by: 'buyer', cents: j.p_amount_cents }], expires_at: iso(Date.now() + day), created_at: iso(Date.now()), updated_at: iso(Date.now()), buyer_name: j.p_name };
          state.offers.push(n);
          return send(200, { ok: true, status: 'pending', offer_id: n.id, expires_at: n.expires_at });
        }
        const o = state.offers.find(x => x.id === j.p_offer_id);
        if (name === 'withdraw_offer') { if (!o) return send(200, { error: 'not_found' }); o.status = 'withdrawn'; return send(200, { ok: true, status: 'withdrawn' }); }
        if (name === 'buyer_respond_offer') {
          if (!o) return send(200, { error: 'not_found' });
          if (o.status !== 'countered') return send(200, { error: 'not_your_turn' });
          const l = all.find(x => x.id === o.listing_id);
          if (j.p_action === 'accept') return send(200, accept(o, l));
          if (j.p_action === 'decline') { o.status = 'declined'; o.decided_by = 'buyer'; return send(200, { ok: true, status: 'declined' }); }
          if (o.moves >= 3) return send(200, { error: 'no_more_counters' });
          const last = Math.max(...o.history.filter(h => h.by === 'buyer').map(h => h.cents));
          if (!(j.p_counter_cents > last && j.p_counter_cents < o.amount_cents)) return send(200, { error: 'bad_counter' });
          Object.assign(o, { status: 'pending', amount_cents: j.p_counter_cents, last_by: 'buyer', moves: o.moves + 1, updated_at: iso(Date.now()),
            history: [...o.history, { by: 'buyer', cents: j.p_counter_cents }] });
          return send(200, { ok: true, status: 'pending', amount_cents: j.p_counter_cents });
        }
        const l = all.find(x => x.id === j.p_listing_id);
        if (!l) return send(200, { error: 'not_found' });
        if (l.accepts_offers === false) return send(200, { error: 'no_offers' });
        if (l.listing_status !== 'active') return send(200, { error: 'unavailable' });
        if (!(j.p_amount_cents >= 100)) return send(200, { error: 'bad_amount' });
        if (j.p_amount_cents > l.price_cents) return send(200, { error: 'above_price' });
        const open = state.offers.find(x => x.listing_id === l.id && ['pending', 'countered'].includes(x.status));
        if (open) return send(200, { error: 'already_open', offer_id: open.id });
        const n = { id: `0f000000-0000-4000-8000-00000000000${state.offers.length}`, listing_id: l.id, status: 'pending', amount_cents: j.p_amount_cents,
          offer_cents: j.p_amount_cents, asking_cents: l.price_cents, last_by: 'buyer', moves: 1, history: [{ by: 'buyer', cents: j.p_amount_cents }],
          expires_at: iso(Date.now() + day), created_at: iso(Date.now()), updated_at: iso(Date.now()), buyer_name: j.p_name };
        state.offers.push(n);
        if (state.autoAcceptCents && j.p_amount_cents >= state.autoAcceptCents) return send(200, accept(n, l));
        if (state.autoCounterCents && j.p_amount_cents < state.autoCounterCents) {   // the dealer's offer rules counter at once
          Object.assign(n, { status: 'countered', amount_cents: state.autoCounterCents, last_by: 'dealer', moves: 2,
            history: [...n.history, { by: 'dealer', cents: state.autoCounterCents, auto: true }] });
          return send(200, { ok: true, status: 'countered', auto: true, offer_id: n.id, amount_cents: n.amount_cents, expires_at: n.expires_at, can_counter: true });
        }
        return send(200, { ok: true, status: 'pending', offer_id: n.id, expires_at: n.expires_at });
      }
      if (name === 'request_card_value_refresh') { state.refresh.push(j.p_listing_id); return send(200, { ok: true }); }
      return send(404, { message: 'no such function' });
    }

    // auth (password sign-in only)
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      if (state.users[j.email] !== j.password) return send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' });
      const user = { id: 'cccccccc-0000-4000-8000-000000000003', email: j.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: iso(now) };
      return send(200, { access_token: 'tok-buyer', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(now / 1000) + 3600, refresh_token: 'r1', user });
    }
    if (url.pathname === '/auth/v1/user') {
      return send(200, { id: 'cccccccc-0000-4000-8000-000000000003', email: 'buyer@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} });
    }
    if (url.pathname === '/auth/v1/logout') return send(204, '', 'text/plain');

    // saved_searches (own rows; the token stands in for RLS)
    if (url.pathname === '/rest/v1/saved_searches') {
      if (!/tok-buyer/.test(req.headers.authorization || '')) return send(401, { message: 'JWT required' });
      const idEq = (url.searchParams.get('id') || '').replace(/^eq\./, '');
      if (req.method === 'POST') {
        const rows = (Array.isArray(j) ? j : [j]).map((r, i) => ({ id: `5a0000${state.saved.length + i}-0000-4000-8000-000000000000`, alerts: true, created_at: iso(now + state.saved.length), ...r }));
        state.saved.push(...rows);
        const one = (req.headers.accept || '').includes('vnd.pgrst.object');
        return send(201, one ? rows[0] : rows);
      }
      if (req.method === 'PATCH') { state.saved.filter(s => s.id === idEq).forEach(s => Object.assign(s, j)); return send(204, '', 'text/plain'); }
      if (req.method === 'DELETE') { state.saved = state.saved.filter(s => s.id !== idEq); return send(204, '', 'text/plain'); }
      let rows = state.saved; if (idEq) rows = rows.filter(s => s.id === idEq);
      const one = (req.headers.accept || '').includes('vnd.pgrst.object');
      if (one) return rows[0] ? send(200, rows[0]) : send(406, { code: 'PGRST116', message: 'no rows' });
      return send(200, [...rows].reverse());
    }
    send(404, { message: `not mocked: ${url.pathname}` });
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, state, all, close: () => new Promise(r => server.close(r)) };
}
