// Offline-Cache: sofort aus dem Cache antworten, im Hintergrund auffrischen.
// Eine neue Version ist dadurch beim übernächsten Öffnen da. CACHE hochzählen, wenn Dateien wegfallen.
const CACHE = 'abi-v1';
const FILES = ['./', 'index.html', 'style.css', 'config.js', 'manifest.webmanifest',
  'js/app.js', 'js/rules.js', 'js/store.js', 'js/sync.js'];
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all([c.addAll(FILES), c.add(LIB).catch(() => {})])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('abi-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || (url.origin !== location.origin && url.href !== LIB)) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request, { cache: 'no-cache' }).then((r) => {
      if (r.ok) c.put(e.request, r.clone());
      return r;
    });
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  }));
});
