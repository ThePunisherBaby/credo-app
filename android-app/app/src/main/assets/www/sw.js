// sw.js — Credo Offline-First Shell & Zero-Latency Local Image Cache (v100)
const SHELL_CACHE = 'credo-shell-v100';
const IMG_CACHE = 'credo-img-v2';
const MAX_IMG_ENTRIES = 160;

const SHELL_ASSETS = [
  '/',
  '/styles.css?v=100',
  '/credo-one.css?v=83',
  '/app.js?v=100',
  '/avatar-cropper.js?v=100',
  '/credo-one-sheet.js?v=100',
  '/whop-elements-helper.js?v=100',
  '/springs.mjs?v=100',
  '/glass.js?v=23',
  '/audio-engine.js?v=100',
  '/i18n.js?v=100',
  '/views/feed.js?v=100',
  '/views/explore.js?v=100',
  '/views/prayer.js?v=100',
  '/views/profile.js?v=100',
  '/views/studio.js?v=100',
  '/views/vids.js?v=100',
  '/views/parishes.js?v=100',
  '/views/settings.js?v=100',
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

  // Never intercept Credo Core OS (/diosesmiguia), Whop Elements Mirror, Admin API, /admin 404 trap, Legal pages, or robots.txt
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

  // 1. Proxied & uploaded images -> Cache-First (0ms instant feed/profile/radio photos!)
  if (url.pathname.startsWith('/api/v1/media/')) {
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const net = await fetch(req);
        if (net && net.ok && net.status === 200) {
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
