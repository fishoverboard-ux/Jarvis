// Keeps the app itself available offline. Your data always comes from GitHub.
// Bump CACHE whenever the app's files change, and keep VERSION in step with
// the ?v= on style.css and app.js in index.html and on the imports in app.js,
// calendar.js, apartment.js and urgent.js.
const CACHE = 'jarvis-v12';
const VERSION = '12';
const SHELL = ['./', './index.html', `./style.css?v=${VERSION}`, `./app.js?v=${VERSION}`, `./store.js?v=${VERSION}`, `./crew.js?v=${VERSION}`, `./calendar.js?v=${VERSION}`, `./apartment.js?v=${VERSION}`, `./notes.js?v=${VERSION}`, `./urgent.js?v=${VERSION}`, './manifest.webmanifest', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's own short-term cache, so a new
  // version never gets stored alongside old copies of the other files.
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('jarvis-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  const navigate = e.request.mode === 'navigate';
  // Network first, checking with the server every time (no-cache), so updates
  // arrive straight away and every file matches; use the saved copy when offline.
  // Page loads get a fresh plain request, as some browsers refuse options on them.
  const req = navigate ? new Request(url.href, { cache: 'no-cache', credentials: 'same-origin' }) : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok && !res.redirected) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
      }
      return res;
    }).catch(() => caches.match(e.request)
      .then((hit) => hit || caches.match(e.request, { ignoreSearch: true }))
      .then((hit) => hit || (navigate ? caches.match('./') : undefined))
      .then((hit) => hit || Response.error()))
  );
});

// Urgent reminders, sent by pipeline/urgent_alerts.py. Something must be shown every time, or
// the iPhone stops letting Jarvis send any.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* shown as a plain reminder */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Something urgent to do', { body: d.body || 'Open Jarvis to see it.', icon: './icons/icon-192.png', data: { go: d.go || '#/shopping' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const go = e.notification.data?.go || '#/shopping';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((open) => {
    if (!open.length) return self.clients.openWindow(new URL(`./${go}`, self.registration.scope).href);
    open[0].postMessage({ go });
    return open[0].focus();
  }));
});
