const SHELL_CACHE = 'despensa-shell-v4';
const DATA_CACHE = 'despensa-data-v1';
const ACTIVE_CACHES = [SHELL_CACHE, DATA_CACHE];

const INDEX_PATH = './index.html';
const CONFIG_PATH = './data/config.json';
const CONFIG_URL_SUFFIX = '/data/config.json';
const GOOGLE_FONTS_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);

const APP_SHELL_ASSETS = [
  './',
  INDEX_PATH,
  './manifest.json',
  CONFIG_PATH,
  './css/tokens.css',
  './css/layout.css',
  './css/components.css',
  './js/vendor/chart.umd.min.js',
  './js/config.js',
  './js/db.js',
  './js/sync.js',
  './js/format.js',
  './js/icons.js',
  './js/camera.js',
  './js/purchase-extras.js',
  './js/charts.js',
  './js/views.js',
  './js/modals.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    precacheAppShell().then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    cleanupStaleCaches().then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNetworkFirst(request, INDEX_PATH));
    return;
  }

  if (url.origin === self.location.origin && url.pathname.endsWith(CONFIG_URL_SUFFIX)) {
    event.respondWith(handleNetworkFirst(request, CONFIG_PATH));
    return;
  }

  if (GOOGLE_FONTS_HOSTS.has(url.hostname)) {
    event.respondWith(handleFontCacheFirst(request));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(handleCacheFirst(request));
  }
});

async function precacheAppShell() {
  const shellCache = await caches.open(SHELL_CACHE);
  await shellCache.addAll(APP_SHELL_ASSETS);

  // Duplicar config.json en DATA_CACHE evita depender de una segunda petición en frío.
  const cachedConfig = await shellCache.match(CONFIG_PATH);
  if (!cachedConfig) return;

  const dataCache = await caches.open(DATA_CACHE);
  await dataCache.put(CONFIG_PATH, cachedConfig.clone());
}

async function cleanupStaleCaches() {
  const cacheNames = await caches.keys();
  const deletions = cacheNames
    .filter((name) => !ACTIVE_CACHES.includes(name))
    .map((name) => caches.delete(name));

  await Promise.all(deletions);
}

async function matchFreshCachedResponse(primaryCache, request, fallbackUrl) {
  // Consultar primero DATA_CACHE evita devolver una copia más vieja guardada en SHELL_CACHE.
  const exactFresh = await primaryCache.match(request);
  if (exactFresh) return exactFresh;

  const looseFresh = await primaryCache.match(request, { ignoreSearch: true });
  if (looseFresh) return looseFresh;

  const exactAny = await caches.match(request);
  if (exactAny) return exactAny;

  const looseAny = await caches.match(request, { ignoreSearch: true });
  if (looseAny) return looseAny;

  if (!fallbackUrl) return null;

  return (await primaryCache.match(fallbackUrl)) || (await caches.match(fallbackUrl));
}

async function handleNetworkFirst(request, fallbackUrl) {
  const dataCache = await caches.open(DATA_CACHE);

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      await dataCache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (error) {
    const cachedResponse = await matchFreshCachedResponse(dataCache, request, fallbackUrl);
    if (cachedResponse) return cachedResponse;

    throw error;
  }
}

async function handleCacheFirst(request) {
  const cachedResponse = await caches.match(request);
  if (cachedResponse) return cachedResponse;

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      const shellCache = await caches.open(SHELL_CACHE);
      await shellCache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch (error) {
    const looseCached = await caches.match(request, { ignoreSearch: true });
    if (looseCached) return looseCached;

    throw error;
  }
}

async function handleFontCacheFirst(request) {
  const cachedResponse = await caches.match(request);
  if (cachedResponse) return cachedResponse;

  try {
    const networkResponse = await fetch(request);
    // El CSS de Google Fonts llega como respuesta opaca (no-cors); también es cacheable.
    if (networkResponse && (networkResponse.ok || networkResponse.type === 'opaque')) {
      const shellCache = await caches.open(SHELL_CACHE);
      await shellCache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    return Response.error();
  }
}
