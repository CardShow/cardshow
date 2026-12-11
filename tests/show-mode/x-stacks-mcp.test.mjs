// X stack sales Phase 2: the public MCP server's get_event tool and the event / numbered / auto filters.
// node x-stacks-mcp.test.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
process.env.MARKETPLACE_MCP_ENABLED = 'true';
process.env.MARKETPLACE_SITE_URL = 'https://getcardshow.com';
const MCP = require('../../netlify/functions/mcp.js')._test;
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !extra ? '' : ' — ' + extra}`); };

const event = { id: 'e1', slug: 'thfstack26', name: 'THF Stack 26', hashtags: ['thfstack26'], phase: 'live', url: '/e/thfstack26',
  starts_at: '2026-12-12T17:00:00Z', ends_at: '2026-12-14T05:00:00Z', cards: 3, sellers_count: 1,
  host: { handle: 'chuy', display_name: 'Chuy', url: '/d/chuy' },
  sellers: [{ handle: 'dealer_a', display_name: 'Dealer A', url: '/d/dealer_a', logo_path: 'a/logo.jpg', cards: 3,
    rules: { claim_word: 'take', accepts_offers: true }, payment_kinds: ['paypal'],
    x: { handle: 'dealera_cards', url: 'https://x.com/dealera_cards', dm_url: 'https://x.com/messages/compose?recipient_id=1' } }] };
const calls = [];
const data = { rpc: async (name, args) => {
  calls.push([name, args]);
  if (name === 'get_stack_event') return { data: args.p_key === 'thfstack26' ? event : { error: 'not_found' } };
  if (name === 'search_listings') return { data: { total: 0, offset: 0, results: [] } };
  return { data: null };
} };
const svc = { rpc: async () => ({ data: { allowed: true } }), from: () => ({ insert: async () => ({ error: null }) }) };
const post = body => MCP.handle({ httpMethod: 'POST', headers: { 'x-nf-client-connection-ip': '1.2.3.4', 'user-agent': 'Claude-User/1.0' }, body: JSON.stringify(body) }, { data, svc });
const call = async (name, args) => JSON.parse((await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).body).result;

const list = JSON.parse((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).body).result.tools;
const ge = list.find(t => t.name === 'get_event');
check('get_event listed, read-only, event required', ge && ge.annotations.readOnlyHint && ge.inputSchema.required[0] === 'event');
const sc = list.find(t => t.name === 'search_cards');
check('search_cards takes event, numbered, auto', ['event', 'numbered', 'auto'].every(k => sc.inputSchema.properties[k]));

let r = await call('get_event', { event: '#THFstack26' });
const e = r.structuredContent;
check('get_event: hashtag → slug lookup', calls.find(([n]) => n === 'get_stack_event')[1].p_key === 'thfstack26');
check('get_event: links absolute with ref, hashtags with #', e.url === 'https://getcardshow.com/e/thfstack26?ref=agent-claude-user'
  && e.sellers[0].url === 'https://getcardshow.com/d/dealer_a?ref=agent-claude-user' && e.hashtags[0] === '#thfstack26');
check('get_event: house rules and payment kinds, no ids or logo paths', e.sellers[0].rules.claim_word === 'take'
  && e.sellers[0].payment_kinds[0] === 'paypal' && !('id' in e) && !('logo_path' in e.sellers[0]));
check('get_event: dealer X handle passed through for outreach', e.sellers[0].x?.handle === 'dealera_cards' && e.sellers[0].x.url === 'https://x.com/dealera_cards');
r = await call('get_event', { event: 'nope' });
check('get_event: unknown → not_found', r.structuredContent.error === 'not_found');
r = await call('get_event', { event: 'bad tag!' });
check('get_event: bad value → tool error, no DB call', r.isError === true && !calls.some(([, a]) => a?.p_key === 'bad tag!'));
await call('search_cards', { query: 'wemby', event: '#THFstack26', numbered: true, auto: true, price_max_cents: 2000 });
const p = calls.filter(([n]) => n === 'search_listings').pop()[1].p;
check('search_cards: event normalized, filters passed', p.event === 'thfstack26' && p.numbered === true && p.auto === true && p.price_max_cents === 2000 && p.q === 'wemby');
r = await call('search_cards', { event: '!!' });
check('search_cards: bad event → tool error', r.isError === true);
check('instructions mention stack sales', /stack sale/i.test(JSON.parse((await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).body).result.instructions));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
