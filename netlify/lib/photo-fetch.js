// Fetching a photo someone gave us as a link, safely: https only, public hosts only (every redirect hop is
// checked), 3.5 MB max while reading, JPEG/PNG/WebP by magic bytes. Shared by the seller MCP photo job
// (mcp-photo-job-background.js) and the Instagram listings import job (ig-listing-import-background.js).
// A DNS answer could change between the check and the fetch (DNS rebinding); accepted for now.

const dns = require('dns').promises;
const net = require('net');

const MAX_BYTES = 3.5 * 1024 * 1024;

function imageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

// Private, loopback, link-local and other non-public addresses.
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9')
    || v.startsWith('fea') || v.startsWith('feb') || v.startsWith('ff');
}
async function checkUrl(u) {
  let url;
  try { url = new URL(u); } catch { throw new Error('Not a valid URL'); }
  if (url.protocol !== 'https:') throw new Error('Only https links are accepted');
  if (url.username || url.password) throw new Error('Links with a username or password are not accepted');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$|\.local$|\.internal$/i.test(host)) throw new Error('That address is not public');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some(a => privateIp(a.address))) throw new Error('That address is not public');
  return url;
}
// Fetches a photo: redirects followed by hand (each hop checked), size capped while reading.
async function fetchPhoto(u, fetchImpl = fetch, lookup = checkUrl) {
  let url = await lookup(u);
  for (let hop = 0; hop < 4; hop++) {
    const r = await fetchImpl(url.toString(), { redirect: 'manual', signal: AbortSignal.timeout(10000),
      headers: { Accept: 'image/jpeg,image/png,image/webp' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      url = await lookup(new URL(r.headers.get('location'), url).toString());
      continue;
    }
    if (!r.ok) throw new Error(`The photo link answered ${r.status}`);
    if (Number(r.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('The photo is over 3.5 MB');
    const chunks = []; let size = 0;
    for await (const c of r.body) {
      size += c.length;
      if (size > MAX_BYTES) throw new Error('The photo is over 3.5 MB');
      chunks.push(Buffer.from(c));
    }
    return Buffer.concat(chunks);
  }
  throw new Error('Too many redirects');
}

module.exports = { MAX_BYTES, imageType, privateIp, checkUrl, fetchPhoto };
