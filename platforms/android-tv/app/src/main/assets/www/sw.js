/* atelier · SCORE — Offline-first Service Worker */
'use strict';

var CACHE_NAME = 'atelier-score-v1.2';

var CORE_ASSETS = [
  './index.html',
  './remote.html',
  './about.html',
  './install.html',
  './privacy.html',
  './terms.html',
  './css/atelier.css',
  './assets/fonts/inter-cyrillic.woff2',
  './assets/fonts/inter-latin.woff2',
  './css/remote.css',
  './js/presets.js',
  './js/rules-engine.js',
  './js/i18n.js',
  './js/audio-engine.js',
  './js/qr-generator.js',
  './js/spatial-nav.js',
  './js/tv-app.js',
  './js/remote-app.js',
  './manifest.webmanifest'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        CORE_ASSETS.map(function (asset) {
          return cache.add(asset).catch(function () {
            // Skip missing optional pages during partial builds
            return null;
          });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (key) {
          return key !== CACHE_NAME;
        }).map(function (key) {
          return caches.delete(key);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (!req || req.method !== 'GET') return;

  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Bypass API, WebSocket, and SSE endpoints
  var accept = (req.headers && req.headers.get('accept')) || '';
  if (
    url.pathname.indexOf('/api/') !== -1 ||
    url.pathname === '/ws' ||
    accept.indexOf('text/event-stream') !== -1
  ) {
    return;
  }

  // Only handle same-origin http/https requests
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then(function (cached) {
      var networkFetch = fetch(req).then(function (response) {
        if (response && response.status === 200 && response.type === 'basic') {
          var clone = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, clone).catch(function () {});
          });
        }
        return response;
      }).catch(function () {
        if (cached) return cached;
        if (req.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
      });

      return cached || networkFetch;
    })
  );
});
