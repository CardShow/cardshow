// CardShow service worker — keeps the app shell (app.html + its scripts, fonts
// and icons) loadable on weak or no show-floor signal. See CLAUDE.md
// "Show Mode v2 — Phase 1".
//
// Only the shell is cached. Supabase and Netlify function requests always go
// to the network (live inventory, sales and auth are never served from cache).
// app.html is network-first, so a fresh deploy is picked up on the next online
// load; the cached copy is only used when the network fails or is too slow.
//
// Share target (Android, installed app; manifest.webmanifest "share_target"):
// POST /share-target with photos + text is stored in IndexedDB 'cardshow-share'
// and the seller lands on the Instagram import screen, which picks it up
// (js/ig-import.js). Nothing is uploaded here.

const CACHE = 'cardshow-shell-v2';
const SHELL = [
  '/app.html',
  '/qrcode.min.js',
  '/manifest.webmanifest',
  '/assets/app-icon-192.png',
  '/assets/cardshow-emblem.png',
];
const NETWORK_TIMEOUT_MS = 4000;
const CDN_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.all(SHELL.map(url => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isAppNavigation(req, url) {
  return req.mode === 'navigate' && url.origin === self.location.origin &&
    (url.pathname === '/app' || url.pathname === '/app.html');
}

// Network-first with a timeout. A successful response refreshes the cache even
// if it arrives after the timeout already fell back to the cached copy.
function appShell(req) {
  const network = fetch(req).then(res => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(cache => cache.put('/app.html', copy));
    }
    return res;
  });
  const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS));
  return Promise.race([network.catch(() => null), timeout]).then(res =>
    res || caches.match('/app.html').then(cached => cached || network)
  );
}

// Stale-while-revalidate for static scripts, fonts and images.
function staleWhileRevalidate(req) {
  return caches.open(CACHE).then(cache =>
    cache.match(req).then(cached => {
      const network = fetch(req).then(res => {
        if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
}

const SHARE_DB = 'cardshow-share';
const SHARE_MAX_FILES = 10;
const SHARE_LANDING = '/app.html#/s/import/instagram?shared=1';

function shareDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(SHARE_DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('shares')) r.result.createObjectStore('shares'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

// Keeps the shared photos (images only, at most 10) and text for the import screen,
// then sends the seller there. Always redirects, even if reading the share fails.
async function handleShare(req) {
  try {
    const form = await req.formData();
    const files = form.getAll('photos')
      .filter(f => f && typeof f === 'object' && /^image\//.test(f.type || ''))
      .slice(0, SHARE_MAX_FILES);
    const text = ['title', 'text', 'url'].map(k => form.get(k)).filter(v => typeof v === 'string' && v.trim())
      .join('\n').slice(0, 4000);
    const d = await shareDb();
    await new Promise((resolve, reject) => {
      const tx = d.transaction('shares', 'readwrite');
      tx.objectStore('shares').put({ files, text, at: Date.now() }, 'latest');
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    d.close();
  } catch (e) { /* the import screen opens empty */ }
  return Response.redirect(new URL(SHARE_LANDING, self.location.origin).href, 303);
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method === 'POST' && new URL(req.url).pathname === '/share-target') {
    event.respondWith(handleShare(req));
    return;
  }
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (isAppNavigation(req, url)) {
    event.respondWith(appShell(req));
    return;
  }
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/.netlify/')) return;
    if (/\.(js|png|jpg|svg|webmanifest|woff2?)$/.test(url.pathname)) {
      event.respondWith(staleWhileRevalidate(req));
    }
    return; // other pages (index, show, seller-browse) are untouched
  }
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req));
  }
  // Everything else (Supabase, comp APIs) goes straight to the network.
});
