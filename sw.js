'use strict';
/*
 * 서비스 워커: 프로그램 파일을 기기에 보관해서 인터넷이 끊겨도 열리게 한다.
 * 조리법과 사진은 여기가 아니라 IndexedDB에 있으므로 이 파일과 상관없이 남는다.
 *
 * 프로그램을 고치면 VERSION을 올린다 (js/version.js의 APP_VERSION과 똑같이).
 * 그래야 설치한 앱이 새 파일을 받고 "새 버전이 있습니다" 안내를 띄운다.
 */
const VERSION = '2026.12.27-59';
const CACHE = `my-recipe-book-${VERSION}`;
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/version.js',
  './js/theme.js',
  './js/errors.js',
  './js/storage.js',
  './js/photo.js',
  './js/samples.js',
  './js/backup.js',
  './js/amount.js',
  './js/units.js',
  './js/model.js',
  './js/fridge.js',
  './js/video.js',
  './js/holidays.js',
  './js/art.js',
  './js/dog.js',
  './img/dangchu.jpg',
  './img/fridge-top.jpg',
  './img/fridge-shelf.jpg',
  './img/fridge-bottom.jpg',
  './img/samples/sundubu-0.jpg',
  './img/samples/sundubu-1.jpg',
  './img/samples/sundubu-2.jpg',
  './img/samples/sundubu-3.jpg',
  './img/samples/sundubu-4.jpg',
  './img/samples/sundubu-5.jpg',
  './img/samples/sundubu-6.jpg',
  './img/samples/carbonara-0.jpg',
  './img/samples/carbonara-1.jpg',
  './img/samples/carbonara-2.jpg',
  './img/samples/carbonara-3.jpg',
  './img/samples/carbonara-4.jpg',
  './img/samples/carbonara-5.jpg',
  './img/samples/tteokbokki-0.jpg',
  './img/samples/tteokbokki-1.jpg',
  './img/samples/tteokbokki-2.jpg',
  './img/samples/tteokbokki-3.jpg',
  './img/samples/pantry-egg.jpg',
  './img/samples/pantry-greenonion.jpg',
  './img/samples/pantry-bacon.jpg',
  './img/help/pick.jpg',
  './img/help/recipe.jpg',
  './img/help/cook.jpg',
  './img/help/form.jpg',
  './img/help/fridge.jpg',
  './img/help/records.jpg',
  './img/help/board.jpg',
  './img/help/me.jpg',
  './img/items/korean.jpg',
  './img/items/chinese.jpg',
  './img/items/japanese.jpg',
  './img/items/western.jpg',
  './img/items/snack.jpg',
  './img/items/sea.jpg',
  './img/items/dessert.jpg',
  './img/items/etc.jpg',
  './img/items/spicy.jpg',
  './img/items/hot.jpg',
  './img/items/soup.jpg',
  './img/items/fried.jpg',
  './img/items/light.jpg',
  './img/items/sweet.jpg',
  './img/items/cool.jpg',
  './img/items/hearty.jpg',
  './js/vendor/qrcode.js',
  './js/vendor/supabase.js',
  './js/legal.js',
  './js/drive.js',
  './js/sync.js',
  './js/share.js',
  './js/app.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // 브라우저에 남은 옛 파일이 섞이지 않도록 새로 받아 보관한다.
  e.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('my-recipe-book-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

// 사용자가 "새로고침"을 눌렀을 때만 새 버전으로 바꾼다. 작성 중인 내용이 갑자기 사라지지 않게 하려는 것이다.
self.addEventListener('message', (e) => {
  if (e.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // 화면 주소는 모두 index.html 하나로 연다 (#/recipes 같은 뒷부분은 브라우저 안에서 처리).
    if (req.mode === 'navigate') return (await cache.match('./index.html')) || fetch(req);
    return (await cache.match(req, { ignoreSearch: true })) || fetch(req);
  })());
});
