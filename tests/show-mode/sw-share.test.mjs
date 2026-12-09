// Instagram listings Phase 2: the Android share target in sw.js (POST /share-target), run in Node with a fake
// service worker scope and a small fake IndexedDB. Also checks the manifest entry.
//   cd tests/show-mode && node sw-share.test.mjs
import fs from 'fs';
import vm from 'vm';

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };
const ROOT = new URL('../../', import.meta.url);

// ── fake IndexedDB: one database, object stores as Maps ──
const stores = {};
const indexedDB = {
  open(name) {
    const req = {};
    setTimeout(() => {
      const db = {
        objectStoreNames: { contains: n => !!stores[`${name}/${n}`] },
        createObjectStore: n => { stores[`${name}/${n}`] = new Map(); },
        transaction(n) {
          const tx = {};
          tx.objectStore = () => ({ put: (v, k) => { stores[`${name}/${n}`].set(k, v); setTimeout(() => tx.oncomplete && tx.oncomplete()); } });
          return tx;
        },
        close() {},
      };
      req.result = db;
      if (!stores[`${name}/shares`] && req.onupgradeneeded) req.onupgradeneeded();
      req.onsuccess && req.onsuccess();
    });
    return req;
  },
};

const handlers = {};
const self = { location: { origin: 'https://getcardshow.com' }, addEventListener: (t, fn) => { handlers[t] = fn; },
  skipWaiting() {}, clients: { claim() {} } };
const ctx = vm.createContext({ self, indexedDB, caches: { open: async () => ({}), match: async () => null, keys: async () => [] },
  fetch: async () => { throw new Error('network should not be used'); }, Response, Request, URL, FormData, Blob, File, setTimeout, console });
vm.runInContext(fs.readFileSync(new URL('sw.js', ROOT), 'utf8'), ctx);

async function share(form) {
  let responded = null;
  const req = new Request('https://getcardshow.com/share-target', { method: 'POST', body: form });
  handlers.fetch({ request: req, respondWith: p => { responded = p; } });
  return responded && await responded;
}

const jpg = new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2])], 'a.jpg', { type: 'image/jpeg' });
const form = new FormData();
form.append('title', 'Post');
form.append('text', 'Wemby PSA 10 $400 OBO');
form.append('url', 'https://www.instagram.com/p/SHARE1/');
for (let i = 0; i < 12; i++) form.append('photos', jpg);
form.append('photos', new File(['hello'], 'notes.txt', { type: 'text/plain' }));
const res = await share(form);
ok('01 share answered with a 303 to the import screen', res && res.status === 303
  && res.headers.get('location') === 'https://getcardshow.com/app.html#/s/import/instagram?shared=1');
const rec = stores['cardshow-share/shares']?.get('latest');
ok('02 photos kept (images only, at most 10)', rec && rec.files.length === 10 && rec.files.every(f => f.type === 'image/jpeg'));
ok('03 title, text and link kept for the caption and post link', rec && /Wemby PSA 10 \$400 OBO/.test(rec.text)
  && rec.text.includes('https://www.instagram.com/p/SHARE1/') && rec.at > 0);

const bad = await share('not a form');
ok('04 a share that can\'t be read still lands on the import screen', bad && bad.status === 303);

let other = 'untouched';
handlers.fetch({ request: new Request('https://getcardshow.com/.netlify/functions/x', { method: 'POST', body: 'x' }), respondWith: () => { other = 'handled'; } });
ok('05 other POSTs are left to the network', other === 'untouched');

const sw = fs.readFileSync(new URL('sw.js', ROOT), 'utf8');
ok('06 cache name bumped so installed apps pick up the new worker', /cardshow-shell-v2/.test(sw));
const m = JSON.parse(fs.readFileSync(new URL('manifest.webmanifest', ROOT), 'utf8'));
ok('07 manifest share_target: POST multipart to /share-target with image files',
  m.share_target?.action === '/share-target' && m.share_target.method === 'POST' && m.share_target.enctype === 'multipart/form-data'
  && m.share_target.params.files[0].name === 'photos' && m.share_target.params.files[0].accept.includes('image/*'));
const redirects = fs.readFileSync(new URL('_redirects', ROOT), 'utf8');
ok('08 without the service worker, /share-target still opens the app', /^\/share-target\s+\/app\.html\S*\s+303/m.test(redirects));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
