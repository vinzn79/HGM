// Offline support: caches the app itself so dashboards open without internet.
// Health data is never cached here (it lives in IndexedDB), and server calls always go to the network.
const VERSION = 'ht-v6';
const SHELL = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon-192.png',
  'js/app.js', 'js/api.js', 'js/config.js', 'js/catalog.js', 'js/normalize.js', 'js/analysis.js', 'js/charts.js', 'js/db.js', 'js/backup.js', 'js/files.js',
  'js/vendor/chart.js', 'js/vendor/supabase.js'];

self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname.endsWith('supabase.co') || url.hostname.endsWith('supabase.in')) return; // never cache API/auth
  if (url.origin !== location.origin) return;
  // App files: network first (so updates arrive), cache as fallback. Bundled libraries: cache first.
  if (url.pathname.includes('/js/vendor/')) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    })));
  } else {
    e.respondWith(fetch(e.request).then(res => {
      if (res.ok && !url.search) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit || caches.match('index.html'))));
  }
});
