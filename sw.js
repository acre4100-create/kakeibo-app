// オフラインで開けるように、アプリのファイルだけを端末にキャッシュする。
// 入力したデータはここでは扱わない（localStorage にのみ保存）。
// 単体の買い物メモ・TODOと同じオリジンなので、触るのは kakeibo- で始まるキャッシュだけ。
const PREFIX = 'kakeibo-';
const CACHE = PREFIX + 'v17';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'css/base.css', 'css/calendar.css', 'css/kaimono.css', 'css/kakeibo.css',
  'js/main.js', 'js/util.js', 'js/swipe.js', 'js/wheel.js', 'js/backup.js', 'js/holidays.js',
  'js/calendar.js', 'js/todo.js', 'js/kaimono.js', 'js/kakeibo.js',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // ネットにつながるときは最新版、つながらないときはキャッシュ。
  // 新旧のファイルが混ざらないように、ブラウザ側の一時保存は使わず毎回確かめる
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(res => {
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
