// x-search.js — reading stack sale posts from X (X stack sales, Phase 3).
// Recent search (GET /2/tweets/search/recent) with the app's bearer token (X_BEARER_TOKEN). Pay-per-use: every post
// returned costs $0.005, an empty answer costs nothing. Nothing here posts to X, and no user token is used.
//
// Queries are built per sale: (#tag OR #tag2) (from:a OR from:b …) has:media -is:retweet, at most 512 characters
// (the pay-per-use limit), so a big sale is split into several queries. Thread replies:
// (conversation_id:1 OR conversation_id:2 …) from:seller has:media -is:retweet.

const API = 'https://api.x.com/2/tweets/search/recent';
const MAX_QUERY = 512;
const POST_CENTS = 0.5;
const MEDIA_HOST_RE = /(^|\.)twimg\.com$/i;
const TWEET_FIELDS = 'created_at,author_id,conversation_id,entities,attachments,referenced_tweets,note_tweet';
const MEDIA_FIELDS = 'url,preview_image_url,type,width,height';

class XAuthError extends Error {}
class XRateLimitError extends Error { constructor(msg, resetAt) { super(msg); this.resetAt = resetAt; } }

function budgetCents(env = process.env) {
  const usd = Number(env.X_DAILY_BUDGET_USD);
  return Math.round((Number.isFinite(usd) && usd > 0 ? usd : 5) * 100);
}

// Splits terms into OR groups so that prefix + (a OR b …) + suffix stays within the limit.
function orGroups(terms, prefix, suffix, maxLen = MAX_QUERY) {
  const out = []; let cur = [];
  const build = list => `${prefix}${list.length > 1 ? `(${list.join(' OR ')})` : list[0]}${suffix}`;
  for (const t of terms) {
    if (cur.length && build([...cur, t]).length > maxLen) { out.push(cur); cur = []; }
    cur.push(t);
  }
  if (cur.length) out.push(cur);
  return out.map(list => ({ terms: list, query: build(list) }));
}

function cleanTag(h) { return String(h || '').replace(/^#+/, '').toLowerCase().replace(/[^a-z0-9_]/g, ''); }
function cleanUser(u) { return String(u || '').replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 15); }

// One query per group of sellers. Returns [{ query, usernames }].
function hashtagQueries(hashtags, usernames, maxLen = MAX_QUERY) {
  const tags = [...new Set((hashtags || []).map(cleanTag).filter(Boolean))].map(t => '#' + t);
  if (!tags.length) return [];
  const tagPart = tags.length > 1 ? `(${tags.join(' OR ')}) ` : `${tags[0]} `;
  const users = [...new Set((usernames || []).map(cleanUser).filter(Boolean))];
  return orGroups(users.map(u => 'from:' + u), tagPart, ' has:media -is:retweet', maxLen)
    .map(g => ({ query: g.query, usernames: g.terms.map(t => t.slice(5)) }));
}

// One query per group of a seller's threads. Returns [{ query, conversationIds }].
function threadQueries(username, conversationIds, maxLen = MAX_QUERY) {
  const u = cleanUser(username);
  const ids = [...new Set((conversationIds || []).filter(id => /^[0-9]{1,25}$/.test(String(id))))];
  if (!u || !ids.length) return [];
  return orGroups(ids.map(id => 'conversation_id:' + id), '', ` from:${u} has:media -is:retweet`, maxLen)
    .map(g => ({ query: g.query, conversationIds: g.terms.map(t => t.slice('conversation_id:'.length)) }));
}

// B/S/T threads (Phase 4): the sellers' quote posts of the thread's root, or their replies in its thread.
// kind 'quote' → quotes_of_tweet_id:<root>, kind 'reply' → conversation_id:<root>. Returns [{ query, usernames }].
function bstQueries(kind, rootId, usernames, maxLen = MAX_QUERY) {
  if (!/^[0-9]{1,25}$/.test(String(rootId || ''))) return [];
  const op = kind === 'quote' ? `quotes_of_tweet_id:${rootId} ` : `conversation_id:${rootId} `;
  const users = [...new Set((usernames || []).map(cleanUser).filter(Boolean))];
  return orGroups(users.map(u => 'from:' + u), op, ' has:media -is:retweet', maxLen)
    .map(g => ({ query: g.query, usernames: g.terms.map(t => t.slice(5)) }));
}

// The post this one quotes, if any.
function quotedId(p) { const r = (p.referenced_tweets || []).find(x => x.type === 'quoted'); return r ? String(r.id) : null; }

// Larger of two post ids (they're increasing numbers, longer than a JS number can hold exactly).
function newerId(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  try { return BigInt(a) >= BigInt(b) ? a : b; } catch { return a; }
}
function olderId(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  try { return BigInt(a) <= BigInt(b) ? a : b; } catch { return a; }
}

// One search request. { sinceId } or { startTime } (ISO). Returns { posts, media, meta }.
async function search({ query, sinceId = null, startTime = null, maxResults = 100, nextToken = null,
  bearer = process.env.X_BEARER_TOKEN, fetchImpl = fetch }) {
  const qs = new URLSearchParams({ query, max_results: String(Math.max(10, Math.min(100, maxResults))),
    'tweet.fields': TWEET_FIELDS, expansions: 'attachments.media_keys', 'media.fields': MEDIA_FIELDS });
  if (sinceId) qs.set('since_id', sinceId); else if (startTime) qs.set('start_time', startTime);
  if (nextToken) qs.set('next_token', nextToken);
  let r;
  try {
    r = await fetchImpl(`${API}?${qs}`, { headers: { Authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(8000) });
  } catch (e) { throw new Error(`X search failed: ${e.message}`); }
  if (r.status === 401 || r.status === 403) throw new XAuthError(`X refused the app's token (${r.status})`);
  if (r.status === 429) {
    const reset = Number(r.headers && r.headers.get && r.headers.get('x-rate-limit-reset')) || null;
    throw new XRateLimitError('X rate limit reached', reset ? new Date(reset * 1000).toISOString() : null);
  }
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  if (!r.ok || !body) {
    const detail = body && (body.detail || body.title || (body.errors && body.errors[0] && body.errors[0].message));
    throw new Error(`X search answered ${r.status}${detail ? `: ${String(detail).slice(0, 200)}` : ''}`);
  }
  const media = new Map(((body.includes && body.includes.media) || []).map(m => [m.media_key, m]));
  return { posts: Array.isArray(body.data) ? body.data : [], media, meta: body.meta || {} };
}

// Phase 6: are these posts still up? GET /2/tweets?ids= (up to 100). X bills each post it returns. A post X says is
// "not found" was deleted (or its account is gone); anything else it can't show (protected, suspended) is unknown.
// Returns { found: [ids], deleted: [ids], unknown: [ids] }.
const LOOKUP_API = 'https://api.x.com/2/tweets';
async function lookupPosts(ids, { bearer = process.env.X_BEARER_TOKEN, fetchImpl = fetch } = {}) {
  const want = [...new Set((ids || []).map(String).filter(id => /^[0-9]{1,25}$/.test(id)))].slice(0, 100);
  if (!want.length) return { found: [], deleted: [], unknown: [] };
  const qs = new URLSearchParams({ ids: want.join(','), 'tweet.fields': 'id' });
  let r;
  try {
    r = await fetchImpl(`${LOOKUP_API}?${qs}`, { headers: { Authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(8000) });
  } catch (e) { throw new Error(`X lookup failed: ${e.message}`); }
  if (r.status === 401 || r.status === 403) throw new XAuthError(`X refused the app's token (${r.status})`);
  if (r.status === 429) {
    const reset = Number(r.headers && r.headers.get && r.headers.get('x-rate-limit-reset')) || null;
    throw new XRateLimitError('X rate limit reached', reset ? new Date(reset * 1000).toISOString() : null);
  }
  let body = null;
  try { body = await r.json(); } catch { body = null; }
  if (!r.ok || !body) throw new Error(`X lookup answered ${r.status}`);
  const found = new Set((Array.isArray(body.data) ? body.data : []).map(p => String(p.id)));
  const deleted = new Set();
  for (const e of (Array.isArray(body.errors) ? body.errors : [])) {
    const id = String(e.resource_id || e.value || '');
    if (!want.includes(id) || found.has(id)) continue;
    if (/resource-not-found/.test(String(e.type || '')) || /not found/i.test(String(e.title || ''))) deleted.add(id);
  }
  return { found: [...found], deleted: [...deleted], unknown: want.filter(id => !found.has(id) && !deleted.has(id)) };
}

// The post's full text (long posts from X Premium accounts come in note_tweet).
function postText(p) { return (p.note_tweet && p.note_tweet.text) || p.text || ''; }

function isRetweet(p) { return (p.referenced_tweets || []).some(r => r.type === 'retweeted'); }

// Photo links for a post, in order: photos at the large size, a video's preview image. At most 4 (X's limit).
function photoUrls(p, media) {
  const out = [];
  for (const key of ((p.attachments && p.attachments.media_keys) || [])) {
    const m = media.get(key);
    if (!m) continue;
    let u = m.type === 'photo' ? m.url : m.preview_image_url;
    if (!u) continue;
    try {
      const url = new URL(u);
      if (url.protocol !== 'https:' || !MEDIA_HOST_RE.test(url.hostname)) continue;
      if (m.type === 'photo') { url.search = ''; url.searchParams.set('name', 'large'); }
      u = url.toString();
    } catch { continue; }
    out.push({ url: u, width: m.width || null, height: m.height || null });
    if (out.length >= 4) break;
  }
  return out;
}

function hasHashtag(p, hashtags) {
  const want = new Set((hashtags || []).map(cleanTag));
  const tags = ((p.entities && p.entities.hashtags) || []).map(h => cleanTag(h.tag));
  if (tags.some(t => want.has(t))) return true;
  const text = postText(p).toLowerCase();
  return [...want].some(t => t && new RegExp(`#${t}(?![a-z0-9_])`).test(text));
}

function permalink(username, id) { return `https://x.com/${cleanUser(username)}/status/${id}`; }

module.exports = { API, MAX_QUERY, POST_CENTS, MEDIA_HOST_RE, XAuthError, XRateLimitError, budgetCents,
  orGroups, hashtagQueries, threadQueries, bstQueries, quotedId, newerId, olderId, search, postText, isRetweet, photoUrls, hasHashtag,
  permalink, cleanTag, cleanUser, lookupPosts, LOOKUP_API };
