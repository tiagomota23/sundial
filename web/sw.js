// Offline support for the sundial web app. __VERSION__ and __SHELL__ are filled in by scripts/assemble.py.
const CACHE = 'sundial-__VERSION__';
const SHELL = __SHELL__;
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('sundial-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return; // climate data etc. go straight to the network
  if (req.mode === 'navigate') {
    // the page: newest when online (3 s limit), cached copy when offline
    e.respondWith(new Promise(resolve => {
      let done = false; const fallback = () => caches.match('index.html').then(r => { if (!done) { done = true; resolve(r || Response.error()); } });
      const t = setTimeout(fallback, 3000);
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => {   // revalidate past the HTTP cache so a new release shows at once if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put('index.html', copy)); }
        if (!done) { done = true; clearTimeout(t); resolve(r); } }).catch(() => { clearTimeout(t); fallback(); });
    }));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req)));
});
