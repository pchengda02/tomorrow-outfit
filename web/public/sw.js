// 明日穿搭 Service Worker（手写零依赖）
// 策略：
// - install：预缓存应用外壳（/、manifest、图标）
// - activate：清理旧版本缓存
// - fetch：
//   - /api/*：一律 network-only，不缓存（保证天气、衣柜、穿搭数据实时）
//   - 页面导航：network-first，离线时回退到缓存外壳 /
//   - 带 hash 的 JS/CSS 与静态资源：cache-first，运行时自动缓存

const CACHE_VERSION = 'tomorrow-outfit-v1';
const APP_SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // /api/* 与 sw.js 自身一律 network-only，不拦截、不缓存
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') {
    return;
  }

  // 页面导航请求：network-first，离线回退缓存外壳
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches
              .open(CACHE_VERSION)
              .then((cache) => cache.put('/', copy))
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached || Response.error();
        }),
    );
    return;
  }

  // 静态资源（含 Vite 带 hash 的 /assets/*.js、*.css 及图标等）：cache-first + 运行时缓存
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches
            .open(CACHE_VERSION)
            .then((cache) => cache.put(request, copy))
            .catch(() => {});
        }
        return response;
      });
    }),
  );
});
