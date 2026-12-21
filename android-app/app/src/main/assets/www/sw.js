// sw.js — Credo Offline-First Shell & Zero-Latency Local Image Cache (v114)
const SHELL_CACHE = 'credo-shell-v114';
const IMG_CACHE = 'credo-img-v2';
const MAX_IMG_ENTRIES = 160;

const SHELL_ASSETS = [
  '/',
  '/styles.css?v=114',
  '/credo-one.css?v=114',
  '/app.js?v=114',
  '/avatar-cropper.js?v=114',
  '/credo-one-sheet.js?v=114',
  '/whop-elements-helper.js?v=114',
  '/springs.mjs?v=114',
  '/glass.js?v=23',
  '/audio-engine.js?v=114',
  '/i18n.js?v=114',
  '/views/feed.js?v=114',
  '/views/explore.js?v=114',
  '/views/prayer.js?v=114',
  '/views/profile.js?v=114',
  '/views/studio.js?v=114',
  '/views/vids.js?v=114',
  '/views/parishes.js?v=114',
  '/views/settings.js?v=114',
  '/icons/credo-192.png?v=88',
  '/icons/art_rosary.jpg',
  '/icons/art_music.jpg',
  '/icons/art_morning.jpg',
  '/icons/art_gospel.jpg',
  '/icons/art_sorrow.jpg',
  '/icons/art_glory.jpg',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled(SHELL_ASSETS.map((u) => cache.add(u)))
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== IMG_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

async function trimImageCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_IMG_ENTRIES) {
      const excess = keys.length - MAX_IMG_ENTRIES;
      for (let i = 0; i < excess; i += 1) {
        await cache.delete(keys[i]);
      }
    }
  } catch {}
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept internal admin/vault paths, Whop Elements Mirror, Admin API, Legal pages, or robots.txt
  if (
    url.pathname.startsWith('/_qvault-') ||
    url.pathname.startsWith('/whop-elements/') ||
    url.pathname === '/diosesmiguia' ||
    url.pathname.startsWith('/diosesmiguia/') ||
    url.pathname.startsWith('/api/admin') ||
    url.pathname === '/admin' ||
    url.pathname.startsWith('/admin/') ||
    url.pathname === '/robots.txt' ||
    url.pathname === '/delete-account.js' ||
    /^\/(?:legal|privacidad|privacy|politica-de-privacidad|terminos|terms|terminos-y-condiciones|reembolsos|refunds|pagos|comunidad|normas|seguridad-infantil|csae|child-safety|eliminar-cuenta|desactivar-cuenta|delete-account|baja|eliminar-datos|solicitud-eliminacion-datos|data-deletion)\/?$/i.test(url.pathname)
  ) {
    return;
  }

  // Never touch live radio / audio / TTS streams
  if (
    url.pathname.includes('/stream') ||
    url.pathname.startsWith('/api/v1/rosary/audio') ||
    url.pathname.startsWith('/api/v1/rosary/tts')
  ) {
    return;
  }

  // 1. Proxied & uploaded images -> Cache-First (skip private/no-store responses)
  if (url.pathname.startsWith('/api/v1/media/')) {
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const net = await fetch(req);
        const cc = String(net?.headers?.get('Cache-Control') || '').toLowerCase();
        const isPrivateOrNoStore = cc.includes('no-store') || cc.includes('private');
        if (net && net.ok && net.status === 200 && !isPrivateOrNoStore) {
          cache.put(req, net.clone()).then(() => trimImageCache(cache));
        }
        return net;
      })
    );
    return;
  }

  // Never intercept JSON API calls (handled by app.js 2-tier Memory + localStorage SWR cache)
  if (url.pathname.startsWith('/api/')) return;

  // 2. Navigation / HTML -> Network-First (ALWAYS fetch by URL string — fetch(navigateReq, init) throws TypeError in Chromium!)
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        try {
          const net = await fetch(url.pathname + url.search, {
            cache: 'no-store',
            credentials: 'same-origin',
          });
          if (net && net.ok && (url.pathname === '/' || url.pathname === '/index.html')) {
            cache.put('/', net.clone());
          }
          return net;
        } catch {
          return (await cache.match('/')) || new Response('Offline', { status: 503 });
        }
      })
    );
    return;
  }

  // 3. Versioned static assets (JS, MJS, CSS, Icons) -> Cache-First (0ms!)
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;
      const net = await fetch(req);
      if (net && net.ok && net.status === 200) {
        cache.put(req, net.clone());
      }
      return net;
    })
  );
});

self.addEventListener('message', (event) => {
  if (event?.data?.type === 'CLEAR_AUTH_CACHE') {
    event.waitUntil(caches.delete(IMG_CACHE).catch(() => {}));
  }
});
