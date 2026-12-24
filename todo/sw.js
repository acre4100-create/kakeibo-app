// オフラインで開けるように、アプリのファイルだけを端末にキャッシュする。
// TODOの中身はここでは扱わない（localStorage にのみ保存）。
// 家計簿・買い物メモと同じオリジンなので、触るのは todo- で始まるキャッシュだけ。
const PREFIX = 'todo-';
const CACHE = PREFIX + 'v4';
const FILES = ['./', 'index.html', 'style.css?v=3', 'app.js?v=3', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // ネットにつながるときは最新版、つながらないときはキャッシュ
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
      }
      return res;
    }).catch(() => caches.open(CACHE)
      .then(c => c.match(e.request, { ignoreSearch: true }))
      .then(res => res || Response.error()))
  );
});
