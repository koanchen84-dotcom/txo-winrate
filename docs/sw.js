/* Service Worker：靜態檔快取優先（離線可開），資料檔網路優先（失敗才用快取） */
const CACHE = 'txo-v2';
const STATIC = ['./', 'index.html', 'style.css', 'model.js', 'charts.js', 'app.js', 'icon.svg', 'manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isData = url.pathname.includes('/api/') || url.pathname.includes('/data/');
  if (isData) {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok && url.pathname.endsWith('market.json')) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(url.pathname, cp)); }
      return r;
    }).catch(() => caches.match(url.pathname)));
  } else {
    // 靜態檔：先回快取、背景更新（stale-while-revalidate）
    e.respondWith(caches.match(e.request).then(hit => {
      const net = fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); } return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});
