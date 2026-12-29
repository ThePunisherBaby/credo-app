// sw.js — Credo Offline-First Shell & Zero-Latency Local Image Cache (v131)
const SHELL_CACHE = 'credo-shell-v131';
const IMG_CACHE = 'credo-img-v2';
const MAX_IMG_ENTRIES = 160;

const SHELL_ASSETS = [
  '/',
  '/theme-boot.js?v=131',
  '/styles.css?v=130',
  '/credo-one.css?v=124',
  '/app.js?v=130',
  '/avatar-cropper.js?v=124',
  '/credo-one-sheet.js?v=130',
  '/whop-elements-helper.js?v=124',
  '/springs.mjs?v=124',
  '/glass.js?v=23',
  '/audio-engine.js?v=124',
  '/radar-map.js?v=124',
  '/i18n.js?v=124',
  '/views/feed.js?v=130',
  '/views/explore.js?v=130',
  '/views/organizer.js?v=130',
  '/views/prayer.js?v=130',
  '/views/profile.js?v=124',
  '/views/studio.js?v=130',
  '/views/vids.js?v=130',
  '/views/parishes.js?v=124',
  '/views/settings.js?v=124',
  '/icons/credo-192.png?v=88',
  '/icons/art_rosary.jpg',
  '/icons/art_music.jpg',
  '/icons/art_morning.jpg',
  '/icons/art_gospel.jpg',
  '/icons/art_sorrow.jpg',
  '/icons/art_glory.jpg',
  '/icons/anfiteatro-luisito-marti-hero.jpg',
  '/icons/credo-fest-2027-hero.jpg',
  '/icons/credo-church-news.jpg',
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

  const pathLower = url.pathname.toLowerCase();

  // Never intercept internal admin/vault paths, Whop Elements Mirror, Admin API, Legal pages, or well-known files
  if (
    pathLower.startsWith('/_qvault-') ||
    pathLower.startsWith('/whop-elements/') ||
    pathLower === '/diosesmiguia' ||
    pathLower.startsWith('/diosesmiguia/') ||
    pathLower.startsWith('/api/admin') ||
    pathLower === '/admin' ||
    pathLower.startsWith('/admin/') ||
    pathLower.startsWith('/.well-known/') ||
    pathLower === '/robots.txt' ||
    pathLower === '/delete-account.js' ||
    /^\/(?:legal|privacidad|privacy|politica-de-privacidad|terminos|terms|terminos-y-condiciones|reembolsos|refunds|pagos|comunidad|normas|seguridad-infantil|csae|child-safety|eliminar-cuenta|desactivar-cuenta|delete-account|baja|eliminar-datos|solicitud-eliminacion-datos|data-deletion)\/?$/i.test(pathLower)
  ) {
    return;
  }

  // Never touch live radio / audio / TTS streams
  if (
    pathLower.includes('/stream') ||
    pathLower.startsWith('/api/v1/rosary/audio') ||
    pathLower.startsWith('/api/v1/rosary/tts')
  ) {
    return;
  }

  // 1. Proxied & uploaded images -> Cache-First (skip authenticated, Vary:*, private/no-store, or SVG/HTML responses)
  if (pathLower.startsWith('/api/v1/media/')) {
    if (req.headers.has('Authorization')) return;
    event.respondWith(
      caches.open(IMG_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const net = await fetch(req);
        const cc = String(net?.headers?.get('Cache-Control') || '').toLowerCase();
        const vary = String(net?.headers?.get('Vary') || '');
        const ct = String(net?.headers?.get('Content-Type') || '').toLowerCase();
        const isPrivateOrNoStore = cc.includes('no-store') || cc.includes('private') || vary.includes('*');
        const isSafeMediaMime = /^(?:image\/(?:jpeg|jpg|png|webp|gif|avif|x-icon)|video\/|audio\/)/.test(ct) && !ct.includes('svg') && !ct.includes('html');
        if (net && net.ok && net.status === 200 && !isPrivateOrNoStore && isSafeMediaMime) {
          cache.put(req, net.clone()).then(() => trimImageCache(cache));
        }
        return net;
      })
    );
    return;
  }

  // Never intercept JSON API calls (handled by app.js 2-tier Memory + localStorage SWR cache)
  if (pathLower.startsWith('/api/')) return;

  // 2. Navigation / HTML -> Network-First (ALWAYS fetch by URL string — fetch(navigateReq, init) throws TypeError in Chromium!)
  if (req.mode === 'navigate' || pathLower === '/' || pathLower === '/index.html') {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        try {
          const net = await fetch(url.pathname + url.search, {
            cache: 'no-store',
            credentials: 'same-origin',
          });
          if (net && net.ok && (pathLower === '/' || pathLower === '/index.html')) {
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

  // 3. Versioned static assets (JS, MJS, CSS, Icons) -> Cache-First (0ms!) — strict static extension allowlist
  if (
    req.headers.has('Authorization') ||
    !/\.(?:js|mjs|css|png|jpe?g|webp|gif|svg|ico|woff2?|json)$/i.test(pathLower)
  ) {
    return;
  }

  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;
      const net = await fetch(req);
      const cc = String(net?.headers?.get('Cache-Control') || '').toLowerCase();
      const ct = String(net?.headers?.get('Content-Type') || '').toLowerCase();
      if (
        net &&
        net.ok &&
        net.status === 200 &&
        !cc.includes('no-store') &&
        !cc.includes('private') &&
        !ct.includes('text/html')
      ) {
        cache.put(req, net.clone());
      }
      return net;
    })
  );
});

self.addEventListener('message', (event) => {
  if (event?.origin && event.origin !== self.location.origin) return;
  if (event?.data?.type === 'CLEAR_AUTH_CACHE') {
    event.waitUntil(caches.delete(IMG_CACHE).catch(() => {}));
  }
});
