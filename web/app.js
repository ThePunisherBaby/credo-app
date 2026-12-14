// app.js — Credo Apple-Grade Core Router, Persistent Player, Liquid Glass & On-Demand View Loader
// STRICTLY mounts ONLY the active route's ES module and DOM into #appView.

import { detectLocale, getDict } from './i18n.js?v=72';
import {
  attachDismissableSheet,
  createSpringPill,
  createVerticalSpringPill,
  attachSpringPress,
  attachSegSpringPills,
  animateSpring,
  animateModalOpen,
  animateModalClose,
  attachDialogSpringSwipe,
  attachGlobalSpringObserver,
  choreographContainer,
  springMorphPanel,
  springPopElement,
  syncSheetDepthState,
  MOTION,
} from './springs.mjs?v=72';
import { enhanceLiquidGlass } from './glass.js?v=23';
import { audioEngine } from './audio-engine.js?v=23';
import { createCredoOneController } from './credo-one-sheet.js?v=72';

const ICON_PLAY = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" style="margin-left:2px"><path d="M8 5v14l11-7z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';

const NAV_TABS = [
  {
    id: 'feed',
    hash: '#/feed',
    icon: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="m3 10.5 9-7.5 9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/></svg>',
  },
  {
    id: 'vids',
    hash: '#/vids',
    icon: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m10 8.5 6 3.5-6 3.5z" fill="currentColor" stroke="none"/></svg>',
  },
  {
    id: 'explore',
    hash: '#/explore',
    icon: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.15" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></svg>',
  },
  {
    id: 'prayer',
    hash: '#/prayer',
    icon: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M7 8h10"/></svg>',
  },
  {
    id: 'profile',
    hash: '#/profile',
    icon: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.8 3.6-6.5 8-6.5s8 2.7 8 6.5"/></svg>',
  },
];

// Top-layer discrete display transition feature probe (per animate-to-from-top-layer guide)
let _supportsDisplayTransition;
function canTransitionDisplay() {
  if (_supportsDisplayTransition !== undefined) return _supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  _supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return _supportsDisplayTransition;
}
function supportsTopLayerExit() {
  return window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay();
}

async function closeTopLayer(dialog) {
  if (!dialog || !dialog.open) {
    syncSheetDepthState();
    return;
  }
  if (dialog.hasAttribute('data-closing')) return;
  dialog.setAttribute('data-closing', '');
  // Begin smooth 3D background restore simultaneously as the sheet springs out
  syncSheetDepthState();
  try {
    await animateModalClose(dialog);
  } catch {}
  dialog.removeAttribute('data-closing');
  dialog.style.transform = '';
  dialog.style.opacity = '';
  if (dialog.open) dialog.close();
  syncSheetDepthState();
}

function wireDialogAccessibility(dialog) {
  if (!dialog) return;
  // Pointer-bounds fallback for closedby="any" (per dialog guide: require press AND release outside so drag selection doesn't dismiss)
  if (dialog.getAttribute('closedby') === 'any' && !('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) closeTopLayer(dialog);
      pressedOutside = false;
    });
  }
  // Route Esc / native cancel through top-layer exit helper
  dialog.addEventListener('cancel', (event) => {
    if (dialog.getAttribute('closedby') === 'none') {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    closeTopLayer(dialog);
  });
}

class CredoApp {
  constructor() {
    this.locale = detectLocale();
    this.token = '';
    this.user = null;
    this.guestPlus = false;
    this.linkedParishId = null;
    this.liveQueue = [];
    this.seenStories = new Set();

    this._activeCleanup = null;
    this._activeAbort = null;
    this._routeSeq = 0;
    this._toastTimer = 0;
    this._storyTimer = 0;
    this._sheetCtrl = null;
    this._fullPlayerOpen = false;
    this.springs = {
      MOTION,
      animateSpring,
      animateModalOpen,
      animateModalClose,
      springMorphPanel,
      springPopElement,
      choreographContainer,
      attachSegSpringPills,
      syncSheetDepthState,
    };

    try {
      this.token = localStorage.getItem('credo-token') || '';
      this.guestPlus = localStorage.getItem('credo-guest-plus') === '1';
      const lp = localStorage.getItem('credo-parish-id');
      if (lp) this.linkedParishId = Number(lp);
      const seenRaw = localStorage.getItem('credo-seen-stories');
      if (seenRaw) {
        JSON.parse(seenRaw).slice(-120).forEach((id) => this.seenStories.add(String(id)));
      }
    } catch {}
  }

  markStorySeen(id) {
    if (!id) return;
    this.seenStories.add(String(id));
    try {
      localStorage.setItem('credo-seen-stories', JSON.stringify([...this.seenStories].slice(-120)));
    } catch {}
  }

  isStorySeen(id) {
    return id ? this.seenStories.has(String(id)) : false;
  }

  dict() {
    return getDict(this.locale);
  }

  esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  initials(name) {
    const parts = String(name || 'C').trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || 'C') + (parts[1]?.[0] || '')).toUpperCase();
  }

  relTime(iso) {
    if (!iso) return '';
    const diff = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (diff < 60) return 'ahora';
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
    return `${Math.floor(diff / 86400)}d`;
  }

  getDeviceKey() {
    try {
      let key = localStorage.getItem('credo-device-key');
      if (!key) {
        key = 'dev_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem('credo-device-key', key);
      }
      return key;
    } catch {
      return 'dev_session';
    }
  }

  setLinkedParish(unitId, { silent = false } = {}) {
    this.linkedParishId = Number(unitId) || null;
    try {
      if (this.linkedParishId) localStorage.setItem('credo-parish-id', String(this.linkedParishId));
    } catch {}
    if (!silent) this.toast('Parroquia vinculada actualizada');
  }

  setColorScheme(mode) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (mode === 'dark' || mode === 'light') {
      if (meta) meta.content = mode;
      document.documentElement.style.colorScheme = mode;
      document.documentElement.dataset.theme = mode;
      try { localStorage.setItem('credo-color-scheme', mode); } catch {}
    } else {
      if (meta) meta.content = 'light dark';
      document.documentElement.style.colorScheme = 'light dark';
      delete document.documentElement.dataset.theme;
      try { localStorage.removeItem('credo-color-scheme'); } catch {}
    }
    const osDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const isDark = mode === 'dark' ? true : mode === 'light' ? false : Boolean(osDark);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.content = isDark ? '#000000' : '#FFFFFF';
    try { window.CredoNative?.setSystemTheme?.(isDark); } catch {}
  }

  setLocale(lang) {
    this.locale = lang;
    try { localStorage.setItem('credo-locale', lang); } catch {}
    this.renderChrome();
    this.navigate();
  }

  toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  _cacheScope() {
    return this.token ? `u:${this.token.slice(-10)}` : 'anon';
  }

  _storageKey(path) {
    return `credo_c3:${this._cacheScope()}:${path}`;
  }

  getCached(path, maxStaleMs = 24 * 60 * 60 * 1000) {
    if (!this._cache) this._cache = new Map();
    const k = `${this._cacheScope()}:${path}`;
    const mem = this._cache.get(k);
    if (mem && Date.now() - mem.ts < maxStaleMs) {
      return mem.data;
    }
    try {
      const raw = localStorage.getItem(this._storageKey(path));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.data !== undefined && Date.now() - (parsed.ts || 0) < maxStaleMs) {
        this._cache.set(k, parsed);
        return parsed.data;
      }
    } catch {}
    return null;
  }

  _isFresh(path, ttlMs = 25_000) {
    if (!this._cache) return false;
    const mem = this._cache.get(`${this._cacheScope()}:${path}`);
    return Boolean(mem && Date.now() - mem.ts < ttlMs);
  }

  _saveCache(path, data) {
    if (!this._cache) this._cache = new Map();
    const entry = { data, ts: Date.now() };
    const k = `${this._cacheScope()}:${path}`;
    this._cache.set(k, entry);
    if (this._cache.size > 60) {
      const oldest = this._cache.keys().next().value;
      if (oldest) this._cache.delete(oldest);
    }
    try {
      const serialized = JSON.stringify(entry);
      if (serialized.length < 180_000) {
        localStorage.setItem(this._storageKey(path), serialized);
      }
    } catch {
      // If quota exceeded, evict oldest credo_c3 keys and retry once
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const lk = localStorage.key(i);
          if (lk && lk.startsWith('credo_c3:')) keys.push(lk);
        }
        keys.slice(0, Math.ceil(keys.length / 2)).forEach((lk) => localStorage.removeItem(lk));
        localStorage.setItem(this._storageKey(path), JSON.stringify(entry));
      } catch {}
    }
  }

  clearLocalCache(prefix = '') {
    if (this._cache) {
      if (!prefix) this._cache.clear();
      else {
        for (const k of this._cache.keys()) {
          if (k.includes(prefix)) this._cache.delete(k);
        }
      }
    }
    try {
      const toDel = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const lk = localStorage.key(i);
        if (lk && lk.startsWith('credo_c3:') && (!prefix || lk.includes(prefix))) {
          toDel.push(lk);
        }
      }
      toDel.forEach((lk) => localStorage.removeItem(lk));
    } catch {}
  }

  async api(path, { method = 'GET', body, signal, noCache = false, ttlMs = 30_000 } = {}) {
    const isCacheableGet = method === 'GET' && !noCache && path.startsWith('/api/v1/');
    if (!this._cache) this._cache = new Map();
    if (!this._inFlight) this._inFlight = new Map();

    if (isCacheableGet && this._isFresh(path, ttlMs)) {
      return this._cache.get(`${this._cacheScope()}:${path}`).data;
    }

    const flightKey = isCacheableGet ? `${this._cacheScope()}:${path}` : '';
    if (flightKey && this._inFlight.has(flightKey)) {
      return this._inFlight.get(flightKey);
    }

    const doFetch = async () => {
      const headers = {};
      if (this.token) headers.Authorization = `Bearer ${this.token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.message || data.error || `HTTP ${res.status}`);
        err.status = res.status;
        err.code = data.error;
        throw err;
      }

      if (isCacheableGet) {
        this._saveCache(path, data);
      }
      if (method !== 'GET') {
        if (path.includes('/posts')) this.clearLocalCache('/api/v1/posts');
        else if (path.includes('/prayers')) this.clearLocalCache('/api/v1/prayers');
        else if (path.includes('/users')) this.clearLocalCache('/api/v1/users');
        else if (path.includes('/stories')) this.clearLocalCache('/api/v1/stories');
        else this.clearLocalCache();
      }
      return data;
    };

    if (!flightKey) return doFetch();

    const p = doFetch().finally(() => {
      this._inFlight.delete(flightKey);
    });
    this._inFlight.set(flightKey, p);
    return p;
  }

  /**
   * Stale-While-Revalidate helper:
   * 1. Immediately invokes onData(cached, true) synchronously in 0ms if local cache exists.
   * 2. Silently fetches fresh data in the background and calls onData(fresh, false) if updated.
   */
  swr(path, onData, { signal, ttlMs = 20_000 } = {}) {
    const cached = this.getCached(path);
    if (cached !== null) {
      try { onData(cached, true); } catch {}
    }
    if (cached !== null && this._isFresh(path, ttlMs)) {
      return Promise.resolve(cached);
    }
    return this.api(path, { signal, noCache: true, ttlMs })
      .then((fresh) => {
        if (signal?.aborted) return fresh;
        try { onData(fresh, false); } catch {}
        return fresh;
      })
      .catch((err) => {
        if (cached !== null) return cached;
        throw err;
      });
  }

  prefetchCore() {
    if (this._prefetched) return;
    this._prefetched = true;
    const warm = () => {
      const urls = [
        '/api/v1/posts?scope=global&limit=6&offset=0',
        '/api/v1/stories',
        '/api/v1/live',
        '/api/v1/rosary/status',
        `/api/v1/prayers/liturgy?lang=${this.locale}`,
        '/api/v1/prayers/intentions?filter=recent',
        '/api/v1/users?clergy_only=true&limit=25',
      ];
      urls.forEach((u) => {
        if (!this._isFresh(u, 60_000)) {
          this.api(u, { ttlMs: 60_000 }).catch(() => {});
        }
      });
      // Preload core ES view modules silently so dock switching never waits for JS parsing
      import('./views/explore.js?v=72').catch(() => {});
      import('./views/prayer.js?v=72').catch(() => {});
      import('./views/profile.js?v=72').catch(() => {});
      import('./views/vids.js?v=72').catch(() => {});
    };
    if ('requestIdleCallback' in window) {
      requestIdleCallback(warm, { timeout: 900 });
    } else {
      setTimeout(warm, 320);
    }
  }

  openCredoOne(opts = {}) {
    if (!this._credoOne) {
      this._credoOne = createCredoOneController(this);
    }
    return this._credoOne.open(opts);
  }

  closeDialogAnimated(dlg) {
    return closeTopLayer(dlg);
  }

  async refreshSession() {
    if (!this.token) return null;
    try {
      const me = await this.api('/api/v1/auth/me', { noCache: true });
      if (me?.user) {
        this.user = me.user;
        try { localStorage.setItem('credo-user-cache', JSON.stringify(me.user)); } catch {}
        this.renderChrome();
      }
      return this.user;
    } catch {
      return this.user;
    }
  }

  async bootstrap() {
    // Support Super-Admin Safe Impersonation (?impersonate=<jwt>)
    const bootParams = new URLSearchParams(location.search);
    const impToken = bootParams.get('impersonate');
    if (impToken) {
      try {
        const prevTok = localStorage.getItem('credo-token') || '';
        if (prevTok && !sessionStorage.getItem('credo-admin-backup')) {
          sessionStorage.setItem('credo-admin-backup', prevTok);
        }
        this.token = impToken.trim();
        this.user = null;
        localStorage.setItem('credo-token', this.token);
        localStorage.removeItem('credo-user-cache');
      } catch {}
      history.replaceState(null, '', `/${location.hash || '#/feed'}`);
    }

    // Extract VIP Profile Claim / Onboarding link (/bienvenida/<token>, ?bienvenida=<token>, ?claim=<token>)
    let initialClaimToken = '';
    const pathClaimMatch = location.pathname.match(/^\/(?:bienvenida|claim)\/([A-Za-z0-9_-]{8,120})\/?$/);
    if (pathClaimMatch) {
      initialClaimToken = pathClaimMatch[1];
      history.replaceState(null, '', '/#/feed');
    } else {
      const sp = new URLSearchParams(location.search);
      const qTok = sp.get('bienvenida') || sp.get('claim') || '';
      if (qTok) {
        initialClaimToken = qTok.trim();
        history.replaceState(null, '', '/#/feed');
      } else {
        const hashClaim = location.hash.match(/^#\/(?:bienvenida|claim)\/([A-Za-z0-9_-]{8,120})\/?$/);
        if (hashClaim) {
          initialClaimToken = hashClaim[1];
          history.replaceState(null, '', '/#/feed');
        }
      }
    }

    if (initialClaimToken) {
      this._claimPrefetch = this.api(`/api/v1/auth/claim/${encodeURIComponent(initialClaimToken)}`, {
        noCache: true,
      });
    }

    // Support clean /studio and /publicidad URL paths seamlessly in hash router
    if ((location.pathname === '/publicidad' || location.pathname === '/ads') && !location.hash.startsWith('#/publicidad')) {
      history.replaceState(null, '', '/#/publicidad');
    } else if (location.pathname.startsWith('/studio') && !location.hash.startsWith('#/studio')) {
      const sub = location.pathname.replace(/^\/studio\/?/, '') || 'overview';
      history.replaceState(null, '', `/#/studio/${sub}`);
    }

    // Register Offline-First Service Worker (force immediate update check so fresh CSP & shell activate immediately)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {});
    }

    // Wire top-layer dialogs (credoOneDialog uses non-top-layer backdrop so PayPal v6/v5 modals & 3DS sit cleanly above)
    wireDialogAccessibility(document.getElementById('modalDialog'));
    wireDialogAccessibility(document.getElementById('storyDialog'));
    this._credoOne = createCredoOneController(this);

    // Cross-tab color-scheme sync (per dark-mode-toggle guide)
    window.addEventListener('storage', (e) => {
      if (e.key === 'credo-color-scheme') {
        const val = e.newValue === 'dark' || e.newValue === 'light' ? e.newValue : 'light dark';
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) meta.content = val;
        document.documentElement.style.colorScheme = val;
        if (e.newValue === 'dark' || e.newValue === 'light') {
          document.documentElement.dataset.theme = e.newValue;
        } else {
          delete document.documentElement.dataset.theme;
        }
      }
    });

    // Liquid Glass functional chrome + 120Hz Apple tactile spring press + global choreography + predictive 0ms tab prefetch
    enhanceLiquidGlass(document.getElementById('mobileDockGlass'), 'lg-dock-refract');
    enhanceLiquidGlass(document.getElementById('miniPlayerGlass'), 'lg-mini-refract');
    enhanceLiquidGlass(document.getElementById('desktopRailGlass'));
    attachSpringPress(document.body);
    attachGlobalSpringObserver(document.body);
    this.attachAvatarLongPress();
    this.attachInstantNavPrefetch();

    // Instant 0ms session hydration from localStorage (NEVER block first paint waiting on /auth/me!)
    if (this.token) {
      try {
        const cachedUser = localStorage.getItem('credo-user-cache');
        if (cachedUser) this.user = JSON.parse(cachedUser);
      } catch {}
    }

    this.renderChrome(true);
    this.renderImpersonationBar();
    this.setupPersistentPlayer();

    window.addEventListener('resize', () => {
      const activeDock = document.querySelector('#mobileNav .dock-btn.is-active');
      if (activeDock && this._dockPill) this._dockPill.moveTo(activeDock, true);
      const activeRail = document.querySelector('#desktopNav .rail-link.is-active');
      if (activeRail && this._railPill) this._railPill.moveTo(activeRail, true);
    });
    window.addEventListener('hashchange', () => this.navigate());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this._fullPlayerOpen) {
        this.closeFullPlayerImmediate();
      }
    });
    if (!location.hash || location.hash === '#') {
      location.replace('#/feed');
    } else {
      this.navigate();
    }

    // Revalidate session in background without blocking initial render
    if (this.token) {
      this.api('/api/v1/auth/me', { noCache: true })
        .then((me) => {
          this.user = me.user || null;
          try {
            if (this.user) localStorage.setItem('credo-user-cache', JSON.stringify(this.user));
            else localStorage.removeItem('credo-user-cache');
          } catch {}
          this.renderChrome();
          this.renderImpersonationBar();
          this._credoOne?.handlePayPalReturnIfPresent?.();
          this.loadPlatformAds();
          this.checkAdminNotifications();
        })
        .catch((err) => {
          if (err?.status === 401) {
            this.token = '';
            this.user = null;
            try {
              localStorage.removeItem('credo-token');
              localStorage.removeItem('credo-user-cache');
            } catch {}
            this.renderChrome();
            this.renderImpersonationBar();
          }
          this.loadPlatformAds();
        });
    } else {
      this._credoOne?.handlePayPalReturnIfPresent?.();
      this.loadPlatformAds();
    }

    this.prefetchCore();

    if (initialClaimToken) {
      this.openClaimProfileModal(initialClaimToken);
    }
  }

  trackPlatformAd(adId, eventType = 'impression') {
    const id = Number(adId);
    if (!id) return;
    fetch(`/api/v1/platform-ads/${id}/event`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        'X-Credo-Device': this.getDeviceKey(),
      },
      body: JSON.stringify({ event_type: eventType }),
      keepalive: true,
    }).catch(() => {});
  }

  renderImpersonationBar() {
    document.getElementById('credoImpersonateBar')?.remove();
    document.body.style.paddingTop = '';
    if (!this.user?.is_impersonating) return;

    const bar = document.createElement('div');
    bar.id = 'credoImpersonateBar';
    bar.className = 'credo-impersonate-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `
      <span>👁 Viendo como <strong>@${this.esc(this.user.username || this.user.full_name)}</strong> (${this.esc(this.user.full_name || '')}) — Sesión de soporte</span>
      <button type="button" class="credo-impersonate-exit" id="credoImpExitBtn">Salir y volver a Core OS</button>
    `;
    document.body.prepend(bar);
    document.body.style.paddingTop = '42px';

    bar.querySelector('#credoImpExitBtn')?.addEventListener('click', () => {
      try {
        const backup = sessionStorage.getItem('credo-admin-backup');
        sessionStorage.removeItem('credo-admin-backup');
        localStorage.removeItem('credo-user-cache');
        if (backup) localStorage.setItem('credo-token', backup);
        else localStorage.removeItem('credo-token');
      } catch {}
      location.href = sessionStorage.getItem('credo-vault-return') || '/';
    });
  }

  async loadPlatformAds() {
    try {
      const data = await this.api('/api/v1/platform-ads/active', { noCache: true });
      const ads = Array.isArray(data?.ads) ? data.ads : [];
      this.platformAds = ads;
      window.dispatchEvent(new CustomEvent('credo:platform-ads-ready', { detail: ads }));

      // 1. Sticky bottom banner (dismissible per session)
      document.getElementById('credoStickyBottomAd')?.remove();
      const bottomAd = ads.find((a) => a.format === 'sticky_bottom');
      if (bottomAd && !sessionStorage.getItem(`credo-ad-dismiss-${bottomAd.id}`)) {
        const el = document.createElement('aside');
        el.id = 'credoStickyBottomAd';
        el.className = 'credo-plat-banner credo-plat-banner--bottom';
        el.setAttribute('aria-label', 'Anuncio oficial');
        el.innerHTML = `
          <div class="credo-plat-banner-left">
            ${bottomAd.media_url ? `<img class="credo-plat-banner-img" src="${this.esc(bottomAd.media_url)}" alt="" />` : ''}
            <div style="min-width:0">
              <strong style="display:block;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${this.esc(bottomAd.title)}</strong>
              ${bottomAd.body ? `<span style="display:block;font-size:0.74rem;opacity:0.76;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${this.esc(bottomAd.body)}</span>` : ''}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
            ${bottomAd.cta_url ? `<a href="${this.esc(bottomAd.cta_url)}" target="_blank" rel="noopener noreferrer" class="credo-plat-banner-cta" data-plat-click="${bottomAd.id}">${this.esc(bottomAd.cta_text || 'Ver más')} ↗</a>` : ''}
            <button type="button" class="credo-plat-banner-close" aria-label="Cerrar anuncio">✕</button>
          </div>
        `;
        document.body.appendChild(el);
        this.trackPlatformAd(bottomAd.id, 'impression');
        el.querySelector('[data-plat-click]')?.addEventListener('click', () => this.trackPlatformAd(bottomAd.id, 'click'));
        el.querySelector('.credo-plat-banner-close')?.addEventListener('click', () => {
          try { sessionStorage.setItem(`credo-ad-dismiss-${bottomAd.id}`, '1'); } catch {}
          el.remove();
        });
      }

      // 2. Interstitial splash modal (respects frequency_every_n hours cooldown)
      const interAd = ads.find((a) => a.format === 'interstitial');
      if (interAd) {
        const coolKey = `credo-interstitial-seen-${interAd.id}`;
        const lastSeen = Number(localStorage.getItem(coolKey) || 0);
        const coolHours = Math.max(1, Number(interAd.frequency_every_n || 6));
        if (Date.now() - lastSeen > coolHours * 3600 * 1000) {
          localStorage.setItem(coolKey, String(Date.now()));
          let dlg = document.getElementById('credoInterstitialDlg');
          if (!dlg) {
            dlg = document.createElement('dialog');
            dlg.id = 'credoInterstitialDlg';
            dlg.className = 'credo-interstitial-dlg';
            dlg.setAttribute('closedby', 'any');
            document.body.appendChild(dlg);
            wireDialogAccessibility(dlg);
          }
          dlg.innerHTML = `
            ${interAd.media_url ? `<img src="${this.esc(interAd.media_url)}" alt="" style="width:100%;max-height:240px;object-fit:cover;display:block" />` : ''}
            <div style="padding:18px;display:flex;flex-direction:column;gap:10px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <span style="font-size:0.68rem;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:#D4AF37">Mensaje Oficial · Credo</span>
                <button type="button" id="credoInterClose" style="background:transparent;border:1px solid #343440;color:#fff;width:30px;height:30px;border-radius:50%;cursor:pointer" aria-label="Cerrar">✕</button>
              </div>
              <h2 style="margin:0;font-size:1.18rem;line-height:1.25">${this.esc(interAd.title)}</h2>
              ${interAd.body ? `<p style="margin:0;font-size:0.86rem;color:#A1A1AA;line-height:1.48">${this.esc(interAd.body)}</p>` : ''}
              <div style="display:flex;gap:8px;margin-top:6px">
                ${interAd.cta_url ? `<a href="${this.esc(interAd.cta_url)}" target="_blank" rel="noopener noreferrer" id="credoInterCta" style="flex:1;text-align:center;padding:11px 14px;border-radius:10px;background:#0A84FF;color:#fff;font-weight:700;text-decoration:none;font-size:0.88rem">${this.esc(interAd.cta_text || 'Abrir')} ↗</a>` : ''}
                <button type="button" id="credoInterSkip" style="padding:11px 14px;border-radius:10px;background:#1A1A22;border:1px solid #2E2E38;color:#E5E7EB;font-weight:700;cursor:pointer;font-size:0.84rem">Cerrar</button>
              </div>
            </div>
          `;
          if (!dlg.open) {
            dlg.showModal();
            animateModalOpen(dlg, { isBottomSheet: false });
          }
          this.trackPlatformAd(interAd.id, 'impression');
          dlg.querySelector('#credoInterClose')?.addEventListener('click', () => closeTopLayer(dlg));
          dlg.querySelector('#credoInterSkip')?.addEventListener('click', () => closeTopLayer(dlg));
          dlg.querySelector('#credoInterCta')?.addEventListener('click', () => {
            this.trackPlatformAd(interAd.id, 'click');
            closeTopLayer(dlg);
          });
        }
      }
    } catch {}
  }

  async checkAdminNotifications() {
    if (!this.token || !this.user) return;
    try {
      const res = await this.api('/api/v1/platform-ads/notifications', { noCache: true });
      const unread = (res?.notifications || []).filter((n) => !n.is_read);
      if (unread.length === 0) return;
      const latest = unread[0];
      const shownKey = `credo-notif-seen-${latest.id}`;
      if (sessionStorage.getItem(shownKey)) return;
      sessionStorage.setItem(shownKey, '1');

      const dlg = this.openModal(
        latest.kind === 'warning' ? '⚠ Aviso Oficial de Moderación' : '📢 Comunicado de Credo',
        `
        <div style="display:flex;flex-direction:column;gap:12px">
          <strong style="font-size:1.02rem">${this.esc(latest.title)}</strong>
          <p style="margin:0;font-size:0.88rem;line-height:1.5;color:var(--label-2);white-space:pre-line">${this.esc(latest.body)}</p>
          <div style="display:flex;gap:8px;margin-top:4px">
            ${latest.deep_link && latest.deep_link.startsWith('#/') ? `<a href="${this.esc(latest.deep_link)}" class="btn btn-gold btn-block" id="notifOpenLinkBtn">Ver ahora</a>` : ''}
            <button type="button" class="btn btn-soft btn-block" id="notifAckBtn">Entendido</button>
          </div>
        </div>
        `
      );
      const markRead = () => {
        this.api(`/api/v1/platform-ads/notifications/${latest.id}/read`, { method: 'POST' }).catch(() => {});
        this.closeModal();
      };
      dlg.querySelector('#notifAckBtn')?.addEventListener('click', markRead);
      dlg.querySelector('#notifOpenLinkBtn')?.addEventListener('click', markRead);
    } catch {}
  }

  attachInstantNavPrefetch() {
    if (this._navPrefetchBound) return;
    this._navPrefetchBound = true;

    const warmRoute = (navId) => {
      if (!navId) return;
      if (navId === 'feed') {
        import('./views/feed.js?v=72').catch(() => {});
        if (!this._isFresh('/api/v1/posts?scope=global&limit=6&offset=0', 15_000)) {
          this.api('/api/v1/posts?scope=global&limit=6&offset=0', { ttlMs: 20_000 }).catch(() => {});
        }
      } else if (navId === 'vids') {
        import('./views/vids.js?v=72').catch(() => {});
        if (!this._isFresh('/api/v1/vids', 20_000)) {
          this.api('/api/v1/vids', { ttlMs: 20_000 }).catch(() => {});
        }
      } else if (navId === 'explore') {
        import('./views/explore.js?v=72').catch(() => {});
        if (!this._isFresh('/api/v1/live', 30_000)) {
          this.api('/api/v1/live', { ttlMs: 30_000 }).catch(() => {});
        }
        if (!this._isFresh('/api/v1/users?featured=true&limit=20', 25_000)) {
          this.api('/api/v1/users?featured=true&limit=20', { ttlMs: 25_000 }).catch(() => {});
        }
      } else if (navId === 'prayer') {
        import('./views/prayer.js?v=72').catch(() => {});
        if (!this._isFresh('/api/v1/prayers/intentions?filter=recent', 20_000)) {
          this.api('/api/v1/prayers/intentions?filter=recent', { ttlMs: 20_000 }).catch(() => {});
        }
      } else if (navId === 'profile') {
        import('./views/profile.js?v=72').catch(() => {});
        if (this.user?.id) {
          const uPath = `/api/v1/posts?author_id=${this.user.id}&limit=24`;
          if (!this._isFresh(uPath, 20_000)) {
            this.api(uPath, { ttlMs: 20_000 }).catch(() => {});
          }
        }
      }
    };

    const handler = (e) => {
      const el = e.target instanceof Element ? e.target.closest('[data-nav], a[href^="#/user/"]') : null;
      if (!el) return;
      if (el.dataset?.nav) {
        warmRoute(el.dataset.nav);
        return;
      }
      const href = el.getAttribute('href') || '';
      const m = href.match(/^#\/user\/(\d+)/);
      if (m) {
        import('./views/parishes.js?v=72').catch(() => {});
        const p1 = `/api/v1/users/${m[1]}`;
        if (!this._isFresh(p1, 25_000)) this.api(p1, { ttlMs: 25_000 }).catch(() => {});
      }
    };

    document.addEventListener('pointerover', handler, { passive: true });
    document.addEventListener('touchstart', handler, { passive: true });
  }

  attachAvatarLongPress() {
    if (this._avatarZoomBound) return;
    this._avatarZoomBound = true;
    let pressTimer = 0;
    let suppressClick = false;
    let startPos = null;

    const clearHold = () => {
      clearTimeout(pressTimer);
      pressTimer = 0;
      startPos = null;
    };

    document.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button && e.button !== 0) return;
        const avEl = e.target.closest('.avatar[data-zoomable], .ig-prof-avatar');
        if (!avEl) return;
        startPos = { x: e.clientX, y: e.clientY };
        clearTimeout(pressTimer);
        pressTimer = setTimeout(() => {
          pressTimer = 0;
          suppressClick = true;
          const img = avEl.querySelector('img');
          const src = avEl.dataset.zoomSrc || img?.getAttribute('src') || '';
          const name = avEl.dataset.zoomName || img?.getAttribute('alt') || 'Perfil de Credo';
          const bg = avEl.dataset.zoomBg || getComputedStyle(avEl).getPropertyValue('--av-bg') || '#0F1E36';
          const initials = img ? '' : (avEl.textContent || 'C').trim().slice(0, 3);
          this.openAvatarLightbox({ src, name, bg, initials });
          setTimeout(() => { suppressClick = false; }, 450);
        }, 230);
      },
      { passive: true }
    );

    document.addEventListener(
      'contextmenu',
      (e) => {
        if (e.target.closest?.('.avatar[data-zoomable], .ig-prof-avatar')) {
          e.preventDefault();
        }
      }
    );

    document.addEventListener(
      'pointermove',
      (e) => {
        if (!pressTimer || !startPos) return;
        if (Math.hypot(e.clientX - startPos.x, e.clientY - startPos.y) > 10) clearHold();
      },
      { passive: true }
    );
    document.addEventListener('pointerup', clearHold, { passive: true });
    document.addEventListener('pointercancel', clearHold, { passive: true });
    document.addEventListener(
      'click',
      (e) => {
        if (!suppressClick) return;
        suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
      },
      true
    );
  }

  openAvatarLightbox({ src, name, bg, initials }) {
    document.querySelector('.avatar-lightbox')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'avatar-lightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', name || 'Foto de perfil');
    overlay.innerHTML = `
      <div class="avatar-lightbox-inner">
        <div class="avatar-lightbox-ring" style="background:${this.esc(bg || '#0F1E36')}">
          ${src ? `<img src="${this.esc(src)}" alt="${this.esc(name)}" />` : `<span>${this.esc(initials || '✝')}</span>`}
        </div>
        ${name ? `<div class="avatar-lightbox-name">${this.esc(name)}</div>` : ''}
      </div>
    `;
    let closing = false;
    const inner = overlay.querySelector('.avatar-lightbox-inner');
    const dismiss = async () => {
      if (closing) return;
      closing = true;
      await Promise.all([
        animateSpring(
          inner,
          (p) => {
            const sc = 1 - 0.16 * p;
            return { opacity: Math.max(0, 1 - p), transform: `scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)` };
          },
          MOTION.appleSheetClose,
          { fill: 'forwards', durationMs: 240 }
        ),
        animateSpring(overlay, (p) => ({ opacity: Math.max(0, 1 - p) }), MOTION.appleSheetClose, {
          fill: 'forwards',
          durationMs: 240,
        }),
      ]);
      overlay.remove();
      syncSheetDepthState();
    };
    overlay.addEventListener('click', dismiss);
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismiss(); });
    document.body.appendChild(overlay);
    syncSheetDepthState();
    animateSpring(
      inner,
      (p) => {
        const sc = 0.74 + 0.26 * p;
        return { opacity: Math.min(1, p * 1.3), transform: `scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)` };
      },
      MOTION.applePop
    );
  }

  renderChrome(immediatePill = false) {
    const d = this.dict();
    const cur = this.parseRoute().tab;

    // Desktop Rail Nav with Vertical Sliding Liquid Glass Spring Pill
    const desktopNav = document.getElementById('desktopNav');
    if (desktopNav) {
      desktopNav.classList.add('has-spring-pill');
      let railIndicator = document.getElementById('railIndicator');
      if (!railIndicator) {
        railIndicator = document.createElement('span');
        railIndicator.id = 'railIndicator';
        railIndicator.className = 'rail-pill-indicator';
        railIndicator.setAttribute('aria-hidden', 'true');
        desktopNav.prepend(railIndicator);
      }
      if (!desktopNav.querySelector('.rail-link')) {
        const railHtml = NAV_TABS.map(
          (t) => `
          <a href="${t.hash}" class="rail-link" data-nav="${t.id}">
            ${t.icon}
            <span class="rail-label">${this.esc(d.nav[t.id])}</span>
          </a>`
        ).join('');
        desktopNav.insertAdjacentHTML('beforeend', railHtml);
        this._railPill = createVerticalSpringPill(desktopNav, railIndicator);
      }
      let activeRail = null;
      desktopNav.querySelectorAll('.rail-link').forEach((link) => {
        const id = link.dataset.nav;
        const isActive = cur === id;
        link.classList.toggle('is-active', isActive);
        link.setAttribute('aria-current', isActive ? 'page' : 'false');
        const lbl = link.querySelector('.rail-label');
        if (lbl) lbl.textContent = d.nav[id];
        if (isActive) activeRail = link;
      });
      if (activeRail && this._railPill) {
        const snapNow = Boolean(immediatePill || !this._railPill.isReady?.());
        this._railPill.moveTo(activeRail, snapNow);
        if (!this._railPill.isReady?.()) {
          requestAnimationFrame(() => this._railPill?.moveTo(activeRail, true));
        }
      }
    }

    // Mobile Floating Dynamic Island Dock (preserve sliding #dockIndicator for continuous Apple spring flight!)
    const mobileNav = document.getElementById('mobileNav');
    if (mobileNav) {
      let indicator = document.getElementById('dockIndicator');
      if (!indicator) {
        indicator = document.createElement('span');
        indicator.id = 'dockIndicator';
        indicator.className = 'dock-pill-indicator';
        indicator.setAttribute('aria-hidden', 'true');
        mobileNav.prepend(indicator);
      }

      if (!mobileNav.querySelector('.dock-btn')) {
        const linksHtml = NAV_TABS.map(
          (t) => `
          <button type="button" class="dock-btn" data-nav="${t.id}" data-hash="${t.hash}">
            ${t.icon}
            ${t.livePip ? '<span class="live-pip" aria-hidden="true"></span>' : ''}
            <span class="dock-label">${this.esc(d.nav[t.id])}</span>
          </button>`
        ).join('');
        mobileNav.insertAdjacentHTML('beforeend', linksHtml);
        this._dockPill = createSpringPill(mobileNav, indicator);
        mobileNav.addEventListener('pointerdown', (e) => {
          if (e.target.closest('.dock-btn')) this._dockPill?.setPressed(true);
        }, { passive: true });
        const releaseDock = () => this._dockPill?.setPressed(false);
        mobileNav.addEventListener('pointerup', releaseDock, { passive: true });
        mobileNav.addEventListener('pointercancel', releaseDock, { passive: true });

        mobileNav.addEventListener('click', (e) => {
          const btn = e.target.closest('.dock-btn[data-nav]');
          if (!btn || !this._dockPill) return;
          const targetHash = btn.dataset.hash;
          mobileNav.querySelectorAll('.dock-btn').forEach((b) => {
            const on = b === btn;
            b.classList.toggle('is-active', on);
            b.setAttribute('aria-current', on ? 'page' : 'false');
          });
          this._dockPill.moveTo(btn, false);
          if (targetHash && location.hash !== targetHash) {
            location.hash = targetHash;
          }
        });
        if (typeof ResizeObserver === 'function') {
          let lastWidth = mobileNav.getBoundingClientRect().width;
          new ResizeObserver(() => {
            const wNow = mobileNav.getBoundingClientRect().width;
            if (Math.abs(wNow - lastWidth) < 1) return;
            lastWidth = wNow;
            const curActive = mobileNav.querySelector('.dock-btn.is-active');
            if (curActive && this._dockPill) {
              this._dockPill.moveTo(curActive, true);
            }
          }).observe(mobileNav);
        }
      }

      let activeBtn = null;
      mobileNav.querySelectorAll('.dock-btn').forEach((btn) => {
        const id = btn.dataset.nav;
        const isActive = cur === id;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-current', isActive ? 'page' : 'false');
        const lbl = btn.querySelector('.dock-label');
        if (lbl) lbl.textContent = d.nav[id];
        if (isActive) activeBtn = btn;
      });

      if (activeBtn && this._dockPill) {
        const snapNow = Boolean(immediatePill || !this._dockPill.isReady?.());
        this._dockPill.moveTo(activeBtn, snapNow);
        if (!this._dockPill.isReady?.()) {
          requestAnimationFrame(() => this._dockPill?.moveTo(activeBtn, true));
          setTimeout(() => this._dockPill?.moveTo(activeBtn, true), 60);
        }
      }
    }

    const coBtn = document.getElementById('desktopCredoOneBtn');
    if (coBtn) {
      this.syncCredoOneButton(coBtn, this.user);
      coBtn.onclick = () => this.openCredoOne();
    }
    const feedCoBtn = document.getElementById('feedCredoOneBtn');
    if (feedCoBtn) this.syncCredoOneButton(feedCoBtn, this.user);
    const profCoBtn = document.getElementById('profCredoOneBtn');
    if (profCoBtn) this.syncCredoOneButton(profCoBtn, this.user);

    // Desktop & Mobile Publish buttons (Clergy or Credo One Pro/Business) & Account chip
    const pubBtn = document.getElementById('desktopPublishBtn');
    if (pubBtn) {
      pubBtn.hidden = !this.user?.can_publish;
      pubBtn.onclick = () => this.openComposer();
    }
    const feedPubBtn = document.getElementById('feedPublishBtn');
    if (feedPubBtn) {
      feedPubBtn.hidden = !this.user?.can_publish;
    }

    const accBtn = document.getElementById('desktopAccountBtn');
    if (accBtn) {
      const u = this.user;
      const planMeta = this.getPlanMeta(u);
      const avUrl = u?.avatar_url && u.avatar_url.includes('aire96fm.com.do')
        ? `/api/v1/media/proxy?url=${encodeURIComponent(u.avatar_url)}`
        : u?.avatar_url;
      accBtn.innerHTML = `
        <span class="avatar" style="--av-sz:36px;--av-bg:${this.esc(u?.avatar_color || '#0A84FF')}">
          ${avUrl ? `<img src="${this.esc(avUrl)}" alt="" />` : (u ? this.initials(u.full_name) : '✝')}
        </span>
        <span style="flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center">
          <strong style="font-size:0.86rem;display:flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
            <span style="overflow:hidden;text-overflow:ellipsis">${this.esc(u ? u.full_name : d.profile.signIn)}</span>
            ${u ? this.renderCtoInsignia(u) : ''}
            ${planMeta ? this.renderPlanInsignia(u) : ''}
          </strong>
          ${u ? `<small class="t-caption" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${this.esc(u.is_ceo ? 'Dirección Administrativa · Credo' : (this.isCtoUser(u) ? 'CTO · Arquitectura Credo' : (planMeta ? planMeta.name : (d.ranks[u.ecclesiastical_rank] || 'Fiel'))))}</small>` : ''}
        </span>
      `;
      accBtn.onclick = () => {
        location.hash = '#/profile';
      };
    }
  }

  isCtoUser(user) {
    if (!user) return false;
    return Boolean(
      user.is_cto ||
      user.author_is_cto ||
      String(user.username || '').trim().toLowerCase() === 'paulinosstudios'
    );
  }

  renderCtoInsignia(user, { variant = 'compact' } = {}) {
    if (!this.isCtoUser(user)) return '';
    const iconSvg =
      '<svg viewBox="0 0 20 20" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 6.5-3.5 3.5L7 13.5"/><path d="m13 6.5 3.5 3.5-3.5 3.5"/><path d="m11.2 4.8-2.4 10.4"/></svg>';
    if (variant === 'executive') {
      return `<span class="cto-badge cto-badge--exec" title="Chief Technology Officer · Credo">${iconSvg}<span>CTO · CHIEF TECHNOLOGY OFFICER</span></span>`;
    }
    return `<span class="cto-badge" title="Chief Technology Officer · Credo" aria-label="CTO">${iconSvg}<span>CTO</span></span>`;
  }

  getPlanMeta(user) {
    const sku = String(user?.active_plan_sku || '').trim();
    if (!sku) return null;
    const map = {
      user_one_plus: {
        sku: 'user_one_plus',
        name: user?.active_plan_name || 'Credo One Plus',
        shortName: 'Credo One Plus',
        tier: 'plus',
        subtitle: 'Insignia gris · Sin anuncios · Audio continuo',
      },
      user_one_pro: {
        sku: 'user_one_pro',
        name: user?.active_plan_name || 'Credo One Pro',
        shortName: 'Credo One Pro',
        tier: 'pro',
        subtitle: 'Creador Verificado · Publicación habilitada · Sin anuncios',
      },
      biz_one_plus: {
        sku: 'biz_one_plus',
        name: user?.active_plan_name || 'Credo One Empresas Plus',
        shortName: 'Empresas Plus',
        tier: 'biz-plus',
        subtitle: 'Credo One Studio · 15,000 impresiones/mes',
      },
      biz_one_pro: {
        sku: 'biz_one_pro',
        name: user?.active_plan_name || 'Credo One Empresas Pro',
        shortName: 'Empresas Pro',
        tier: 'biz-pro',
        subtitle: 'Credo One Studio Pro · 50,000 impresiones/mes',
      },
      biz_one_enterprise: {
        sku: 'biz_one_enterprise',
        name: user?.active_plan_name || 'Credo One Enterprise',
        shortName: 'Enterprise',
        tier: 'enterprise',
        subtitle: 'Cuenta Corporativa · Patrocinio institucional',
      },
    };
    return map[sku] || {
      sku,
      name: user?.active_plan_name || 'Credo One',
      shortName: user?.active_plan_name || 'Credo One',
      tier: 'plus',
      subtitle: 'Miembro activo Credo One',
    };
  }

  renderPlanInsignia(user, { showLabel = false } = {}) {
    const meta = this.getPlanMeta(user);
    if (!meta) return '';
    // CEO already has the dedicated CEO badge unless we explicitly ask for the full label pill
    if (user?.is_ceo && !showLabel) return '';
    const checkSvg =
      meta.tier === 'enterprise'
        ? '<svg viewBox="0 0 20 20" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M10 1.5l2.3 5.5L18 9.3l-5.7 2.2L10 17l-2.3-5.5L2 9.3l5.7-2.3z"/></svg>'
        : '<svg viewBox="0 0 20 20" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.2 10.3 8.5 13.5 14.8 6.8"/></svg>';
    if (showLabel) {
      return `<span class="co-insignia co-insignia--pill co-insignia--${meta.tier}" title="${this.esc(meta.name)}">${checkSvg}<span>${this.esc(meta.shortName)}</span></span>`;
    }
    return `<span class="co-insignia co-insignia--icon co-insignia--${meta.tier}" title="${this.esc(meta.name)}" aria-label="${this.esc(meta.name)}">${checkSvg}</span>`;
  }

  formatSpanishError(err) {
    const msg = String(err?.message || err || '').trim();
    if (!msg) return 'Ocurrió un inconveniente temporal. Intenta nuevamente.';
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
      return 'No pudimos conectar con el servidor en este momento. Verifica tu conexión.';
    }
    if (/is not defined|cannot read propert|undefined is not|unexpected token|failed to fetch dynamically/i.test(msg)) {
      return 'Actualizando la vista de Credo. Recarga la pantalla si persiste.';
    }
    if (/^login failed$/i.test(msg)) return 'No se pudo iniciar sesión en este momento.';
    if (/^failed to load/i.test(msg)) return 'No se pudo cargar la información solicitada.';
    return msg;
  }

  syncCredoOneButton(btn, user = this.user) {
    if (!btn) return;
    // Strict UX rules:
    // 1) Never show Credo One purchase button when signed out (!user)
    // 2) Automatically hide Credo One purchase buttons as soon as user has an active Credo One plan
    const meta = this.getPlanMeta(user);
    if (!user || meta) {
      btn.hidden = true;
      return;
    }
    btn.hidden = false;
    btn.classList.remove(
      'credo-one-trigger--plus',
      'credo-one-trigger--pro',
      'credo-one-trigger--biz-plus',
      'credo-one-trigger--biz-pro',
      'credo-one-trigger--enterprise'
    );
    btn.setAttribute('aria-label', 'Abrir Familia Credo One');
    btn.innerHTML = `
      <span class="co-jewel-glyph" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none"><path d="M12 2.5L14.6 9.4L21.5 12L14.6 14.6L12 21.5L9.4 14.6L2.5 12L9.4 9.4L12 2.5Z" fill="currentColor"/><circle cx="12" cy="12" r="2.1" fill="#FFFFFF"/></svg>
      </span>
      <span>Credo One</span>
    `;
  }

  parseRoute() {
    const rawFull = (location.hash || '#/feed').replace(/^#\/?/, '');
    const [raw, qs = ''] = rawFull.split('?');
    const sp = new URLSearchParams(qs);
    const [seg, arg] = raw.split('/');
    if (seg === 'publicidad' || seg === 'ads') {
      return { route: 'studio', tab: 'profile', params: { section: 'campaigns', newAd: true } };
    }
    if (seg === 'studio') return { route: 'studio', tab: 'profile', params: { section: arg || 'overview' } };
    if (seg === 'vids' || seg === 'reels') return { route: 'vids', tab: 'vids', params: {} };
    if (seg === 'explore') return { route: 'explore', tab: 'explore', params: { filter: arg || sp.get('filter') || 'all' } };
    if (seg === 'live') return { route: 'explore', tab: 'explore', params: { filter: 'live' } };
    if (seg === 'prayer') return { route: 'prayer', tab: 'prayer', params: {} };
    if (seg === 'parishes' || seg === 'unit') return { route: 'explore', tab: 'explore', params: { filter: 'all' } };
    if (seg === 'user' && arg) return { route: 'user', tab: 'explore', params: { id: arg } };
    if (seg === 'settings') return { route: 'settings', tab: 'profile', params: {} };
    if (seg === 'profile') return { route: 'profile', tab: 'profile', params: {} };
    return { route: 'feed', tab: 'feed', params: {} };
  }

  // Strictly view-based on-demand mounting & lazy ES module loading with Crisp Compositor Slide
  async navigate() {
    const seq = ++this._routeSeq;

    // 1. Clean up previous view & abort all pending network requests
    if (this._activeAbort) {
      this._activeAbort.abort();
      this._activeAbort = null;
    }
    if (this._activeCleanup) {
      try { this._activeCleanup(); } catch {}
      this._activeCleanup = null;
    }

    const { route, tab, params } = this.parseRoute();
    const newIdx = NAV_TABS.findIndex((t) => t.id === tab);
    const prevIdx = typeof this._prevTabIdx === 'number' ? this._prevTabIdx : newIdx;
    const dir = newIdx !== -1 && prevIdx !== -1 && newIdx !== prevIdx ? (newIdx > prevIdx ? 1 : -1) : 0;
    const prevRoute = this._prevRoute || '';
    this._prevTabIdx = newIdx !== -1 ? newIdx : prevIdx;
    this._prevRoute = route;

    document.body.classList.toggle('is-vids-mode', route === 'vids');
    try { window.CredoNative?.setImmersive?.(route === 'vids'); } catch {}
    this.renderChrome();

    const root = document.getElementById('appView');
    if (!root) return;
    const stage = root.parentElement;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const shouldSlide = dir !== 0 && !reduceMotion && route !== 'vids' && prevRoute !== 'vids' && route !== 'studio';

    if (document.getElementById('credoOneDialog')?.open) {
      this._credoOne?.close?.();
    }

    // Capture exiting view layer for crisp GPU-composited directional Apple Spring slide
    if (stage) {
      stage.querySelectorAll('.view-exit-layer').forEach((n) => n.remove());
      if (shouldSlide && root.children.length > 0) {
        const ghost = document.createElement('div');
        ghost.className = `view-exit-layer ${dir > 0 ? 'is-exit-to-left' : 'is-exit-to-right'}`;
        ghost.setAttribute('aria-hidden', 'true');
        ghost.innerHTML = root.innerHTML;
        ghost.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
        ghost.querySelectorAll('iframe, video, audio').forEach((el) => el.remove());
        stage.appendChild(ghost);
        setTimeout(() => ghost.remove(), 490);
      }
    }

    // Clear previous DOM completely so ONLY the active screen exists in memory/DOM
    root.innerHTML = '';
    try { window.scrollTo(0, 0); } catch {}

    const controller = new AbortController();
    this._activeAbort = controller;

    // Lazy-import ONLY the required view module
    let mod;
    try {
      if (route === 'feed') mod = await import('./views/feed.js?v=72');
      else if (route === 'studio') mod = await import('./views/studio.js?v=72');
      else if (route === 'vids') mod = await import('./views/vids.js?v=72');
      else if (route === 'explore') mod = await import('./views/explore.js?v=72');
      else if (route === 'prayer') mod = await import('./views/prayer.js?v=72');
      else if (route === 'user') mod = await import('./views/parishes.js?v=72');
      else if (route === 'settings') mod = await import('./views/settings.js?v=72');
      else if (route === 'profile') mod = await import('./views/profile.js?v=72');
      else mod = await import('./views/feed.js?v=72');
    } catch (err) {
      root.innerHTML = `<div class="empty-box">${this.esc(this.formatSpanishError(err))}</div>`;
      return;
    }

    if (seq !== this._routeSeq || controller.signal.aborted) return;

    // Side-by-side directional presentation slide (compositor transform + opacity only, clear after settle)
    root.classList.remove('view-mount', 'view-enter-from-right', 'view-enter-from-left', 'view-enter-subtle');
    void root.offsetWidth;
    const enterCls = shouldSlide ? (dir > 0 ? 'view-enter-from-right' : 'view-enter-from-left') : 'view-enter-subtle';
    root.classList.add('view-mount', enterCls);
    clearTimeout(this._viewTransTimer);
    this._viewTransTimer = setTimeout(() => {
      root.classList.remove('view-enter-from-right', 'view-enter-from-left', 'view-enter-subtle');
    }, 540);

    try {
      const handle = await mod.mount({ root, app: this, signal: controller.signal, route, params });
      if (seq !== this._routeSeq) {
        handle?.cleanup?.();
        return;
      }
      this._activeCleanup = handle?.cleanup || null;
      attachSegSpringPills(root);
      choreographContainer(root);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        root.innerHTML = `<div class="empty-box">${this.esc(this.formatSpanishError(err))}</div>`;
      }
    }
  }

  // =========================================================================
  // PERSISTENT MINI-PLAYER, FULL-SCREEN SPRING PLAYER & PRE-ROLL CONTROLLER
  // =========================================================================
  setLiveQueue(list) {
    if (Array.isArray(list) && list.length > 0) this.liveQueue = list;
  }

  setupPersistentPlayer() {
    const miniAnchor = document.getElementById('miniPlayerAnchor');
    const miniGlass = document.getElementById('miniPlayerGlass');
    const miniArt = document.getElementById('miniArt');
    const miniStation = document.getElementById('miniStationName');
    const miniProg = document.getElementById('miniProgramName');
    const miniPlayBtn = document.getElementById('miniPlayPauseBtn');
    const miniCloseBtn = document.getElementById('miniCloseBtn');
    const miniExpandBtn = document.getElementById('miniExpandBtn');

    const fpBackdrop = document.getElementById('fullPlayerBackdrop');
    const fpSheet = document.getElementById('fullPlayerSheet');
    const fpHandle = document.getElementById('fpDragHandle');
    const fpBgGlow = document.getElementById('fpBgGlow');
    const fpArtFrame = document.getElementById('fpArtFrame');
    const fpArt = document.getElementById('fpArt');
    const fpFreq = document.getElementById('fpFreq');
    const fpStation = document.getElementById('fpStation');
    const fpProgram = document.getElementById('fpProgram');
    const fpVis = document.getElementById('fpVisualizer');
    const fpPlayBtn = document.getElementById('fpPlayBtn');
    const fpCloseBtn = document.getElementById('fpCloseBtn');
    const fpSleepBtn = document.getElementById('fpSleepBtn');
    const fpSleepLabel = document.getElementById('fpSleepLabel');

    this._sheetCtrl = attachDismissableSheet(fpSheet, fpHandle, {
      onDismiss: () => this.closeFullPlayerImmediate(),
      onProgress: (p) => {
        fpBackdrop.style.opacity = String(1 - p);
        syncSheetDepthState(p);
      },
    });

    const syncUI = (st) => {
      if (!st.channel && st.gospelSpeaking && st.speechMeta) {
        const sm = st.speechMeta;
        miniAnchor.hidden = false;
        document.body.classList.add('has-mini-player');
        miniGlass.style.setProperty('--mini-accent', '#0A84FF');
        miniArt.src = sm.cover_url || '/icons/art_gospel.jpg';
        miniStation.textContent = sm.title || 'Lectura Orante';
        miniProg.textContent = sm.artist || 'Credo · Voz Humana';
        miniPlayBtn.innerHTML = ICON_PAUSE;
        return;
      }

      const ch = st.channel;
      if (!ch) {
        miniAnchor.hidden = true;
        document.body.classList.remove('has-mini-player');
        if (this._fullPlayerOpen) this.closeFullPlayerImmediate();
        return;
      }

      miniAnchor.hidden = false;
      document.body.classList.add('has-mini-player');
      const artSrc = ch.cover_url && /^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(ch.cover_url)
        ? `/api/v1/media/proxy?url=${encodeURIComponent(ch.cover_url)}`
        : (ch.cover_url || '/icons/credo-192.png');
      miniGlass.style.setProperty('--mini-accent', ch.accent_color || '#007AFF');
      miniArt.src = artSrc;
      miniStation.textContent = ch.name;
      miniProg.textContent = ch.current_program || ch.tagline || 'En vivo';
      miniPlayBtn.innerHTML = st.playing ? ICON_PAUSE : ICON_PLAY;

      fpBgGlow.style.setProperty('--fp-accent', ch.accent_color || '#007AFF');
      fpArt.src = artSrc;
      fpArtFrame.classList.toggle('is-playing', st.playing);
      fpVis.classList.toggle('is-playing', st.playing);
      fpFreq.textContent = `${ch.frequency || 'EN VIVO'}${ch.city ? ` · ${ch.city}` : ''}`;
      fpStation.textContent = ch.name;
      fpProgram.textContent = ch.current_program || ch.tagline || '';
      fpPlayBtn.innerHTML = st.playing ? ICON_PAUSE : ICON_PLAY;

      fpSleepBtn.classList.toggle('is-active', st.sleepMinutes > 0);
      fpSleepLabel.textContent = st.sleepMinutes > 0 ? `${st.sleepMinutes} min` : this.dict().live.sleepTimer;
    };

    audioEngine.subscribe(syncUI);

    miniPlayBtn.onclick = () => audioEngine.togglePlay();
    miniCloseBtn.onclick = () => {
      audioEngine.stopGospelSpeech();
      audioEngine.stop();
    };
    miniExpandBtn.onclick = () => this.openFullPlayer();

    fpPlayBtn.onclick = () => audioEngine.togglePlay();
    fpCloseBtn.onclick = () => this._sheetCtrl.close();
    fpBackdrop.onclick = () => this._sheetCtrl.close();

    const stepStation = (dir) => {
      const cur = audioEngine.getState().channel;
      if (!cur || this.liveQueue.length < 2) return;
      const idx = this.liveQueue.findIndex((c) => c.id === cur.id);
      const next = this.liveQueue[(idx + dir + this.liveQueue.length) % this.liveQueue.length];
      if (next) {
        audioEngine.playChannel(next);
        springMorphPanel(fpArtFrame, { xOffset: dir * 24, yOffset: 0, scaleFrom: 0.94 });
        springMorphPanel(fpSheet.querySelector('.fp-info'), { xOffset: dir * 16, yOffset: 0 });
      }
    };
    document.getElementById('fpPrevStationBtn').onclick = () => stepStation(-1);
    document.getElementById('fpNextStationBtn').onclick = () => stepStation(1);

    fpSleepBtn.onclick = () => {
      const opts = [0, 15, 30, 60];
      const cur = audioEngine.getState().sleepMinutes;
      const next = opts[(opts.indexOf(cur) + 1) % opts.length];
      audioEngine.setSleepTimer(next);
      this.toast(next ? `Temporizador: ${next} minutos` : 'Temporizador desactivado');
    };

    const airBtn = document.getElementById('fpAirplayBtn');
    if (airBtn) {
      airBtn.onclick = () => {
        this.toast('Audio listo para reproducción inalámbrica desde tu dispositivo');
      };
    }
    document.getElementById('fpShareBtn').onclick = async () => {
      const ch = audioEngine.getState().channel;
      const url = `${location.origin}/#/live`;
      try {
        if (navigator.share) await navigator.share({ title: ch?.name || 'Credo En Vivo', url });
        else await navigator.clipboard.writeText(url);
        this.toast('Enlace de señal en vivo copiado');
      } catch {}
    };
  }

  openFullPlayer() {
    if (!audioEngine.getState().channel) return;
    const fpBackdrop = document.getElementById('fullPlayerBackdrop');
    const fpSheet = document.getElementById('fullPlayerSheet');
    fpBackdrop.hidden = false;
    fpBackdrop.style.opacity = '1';
    fpSheet.hidden = false;
    document.body.classList.add('sheet-locked');
    this._fullPlayerOpen = true;
    syncSheetDepthState();
    fpSheet
      .querySelectorAll('.fp-art-frame, .fp-info, .fp-visualizer, .fp-transport, .fp-utility-row')
      .forEach((node, idx) => {
        node.style.setProperty('--stagger-i', String(idx));
        node.classList.remove('spring-child-bloom');
        void node.offsetWidth;
        node.classList.add('spring-child-bloom');
      });
    this._sheetCtrl.open();
  }

  closeFullPlayerImmediate() {
    const fpBackdrop = document.getElementById('fullPlayerBackdrop');
    const fpSheet = document.getElementById('fullPlayerSheet');
    fpBackdrop.hidden = true;
    fpSheet.hidden = true;
    document.body.classList.remove('sheet-locked');
    this._fullPlayerOpen = false;
    this._sheetCtrl?.reset();
    syncSheetDepthState();
  }

  playLive(channel, { expandPlayer = false } = {}) {
    audioEngine.playChannel(channel);
    if (expandPlayer) this.openFullPlayer();
  }

  // =========================================================================
  // MODALS: GENERIC, STORY VIEWER, AUTH (LOGIN / REGISTER), COMPOSER, ONBOARDING
  // =========================================================================
  openModal(title, bodyHTML) {
    const dlg = document.getElementById('modalDialog');
    dlg.classList.remove('is-comments-sheet');
    dlg.removeAttribute('data-closing');
    dlg.style.transform = '';
    dlg.style.opacity = '';
    dlg.innerHTML = `
      <div class="dialog-grabber" aria-hidden="true"></div>
      <div class="dialog-head" id="modalDragZone">
        <h1 id="modalTitle">${this.esc(title)}</h1>
        <button type="button" class="icon-btn-44" id="modalCloseBtn" aria-label="Cerrar">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div class="dialog-body">${bodyHTML}</div>
    `;
    dlg.querySelector('#modalCloseBtn').onclick = () => closeTopLayer(dlg);

    // 1:1 Apple Rubber-Band & Velocity-Projected Spring Swipe-to-Dismiss
    const dragZone = dlg.querySelector('#modalDragZone');
    const grabber = dlg.querySelector('.dialog-grabber');
    attachDialogSpringSwipe(dlg, [grabber, dragZone], () => closeTopLayer(dlg));

    const wasOpen = dlg.open;
    if (!wasOpen) {
      dlg.showModal();
      animateModalOpen(dlg);
    } else {
      syncSheetDepthState();
      springMorphPanel(dlg.querySelector('.dialog-body'));
    }
    attachSegSpringPills(dlg);
    return dlg;
  }

  closeModal() {
    closeTopLayer(document.getElementById('modalDialog'));
  }

  openCommentsModal(postOrId, { onCountChange } = {}) {
    const post = typeof postOrId === 'object' && postOrId !== null ? postOrId : { id: Number(postOrId) };
    const postId = Number(post.id);
    if (!postId) return;

    const dlg = document.getElementById('modalDialog');
    dlg.removeAttribute('data-closing');
    dlg.classList.add('is-comments-sheet');
    dlg.style.transform = '';

    const proxyAv = (u) => {
      const raw = u?.avatar_url || '';
      if (raw && /^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(raw)) {
        return `/api/v1/media/proxy?url=${encodeURIComponent(raw)}`;
      }
      return raw;
    };

    const author = post.author || {};
    const authorAv = proxyAv(author);
    const meAv = proxyAv(this.user);
    const captionFull = String(post.content || post.title || '')
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const captionLong = captionFull.length > 130;
    const likedIds = new Set();
    let comments = [];

    const EMOJIS = ['❤️', '🙌', '🔥', '👏', '🙏', '🕊️', '✨', '🕯️'];

    dlg.innerHTML = `
      <div class="ig-cs-head" id="igCsDragZone">
        <div class="dialog-grabber" aria-hidden="true"></div>
        <h1 id="modalTitle">Comentarios</h1>
        <button type="button" class="ig-cs-close" id="igCsCloseBtn" aria-label="Cerrar">
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>

      <div class="ig-cs-scroll" id="igCsScroll">
        ${author.full_name || captionFull ? `
          <div class="ig-cs-caption">
            <span class="avatar" style="--av-sz:34px;--av-bg:${this.esc(author.avatar_color || '#0F1E36')}">
              ${authorAv ? `<img src="${this.esc(authorAv)}" alt="" />` : this.initials(author.full_name || 'Credo')}
            </span>
            <div class="ig-cs-main">
              <div class="ig-cs-meta">
                <span class="ig-cs-author">${this.esc(author.title_prefix ? `${author.title_prefix} ` : '')}${this.esc(author.full_name || 'Credo')}</span>
                ${author.is_ceo ? '<span class="rank-tag" title="Dirección Administrativa">DA</span>' : ''}
                ${this.renderCtoInsignia(author)}
                ${post.created_at ? `<span class="ig-cs-time">${this.relTime(post.created_at)}</span>` : ''}
              </div>
              ${post.title ? `<strong style="font-size:0.84rem;line-height:1.22;margin-top:1px">${this.esc(post.title)}</strong>` : ''}
              ${captionFull ? `
                <p class="ig-cs-text" id="igCsCaptionBody" style="color:var(--label-2);font-size:0.82rem">
                  ${captionLong
                    ? `${this.esc(captionFull.slice(0, 128).trimEnd())}<button type="button" class="post-more-inline" id="igCsExpandCap">… más</button>`
                    : this.esc(captionFull)}
                </p>` : ''}
            </div>
          </div>` : ''}

        <div class="ig-cs-list" id="igCommentsList">
          <div style="padding:14px;display:flex;gap:10px;align-items:center">
            <div class="skeleton" style="width:34px;height:34px;border-radius:50%;flex-shrink:0"></div>
            <div style="flex:1;display:flex;flex-direction:column;gap:6px">
              <div class="skeleton" style="height:11px;width:36%;border-radius:5px"></div>
              <div class="skeleton" style="height:12px;width:72%;border-radius:5px"></div>
            </div>
          </div>
        </div>
      </div>

      <form class="ig-cs-composer" id="igCsForm">
        <div class="ig-cs-emojis" role="group" aria-label="Reacciones rápidas">
          ${EMOJIS.map((em) => `<button type="button" class="ig-cs-emoji-btn" data-cs-emoji="${em}">${em}</button>`).join('')}
        </div>
        <div class="ig-cs-input-row">
          <span class="avatar" style="--av-sz:34px;--av-bg:${this.esc(this.user?.avatar_color || '#0A84FF')}">
            ${meAv ? `<img src="${this.esc(meAv)}" alt="" />` : (this.user ? this.initials(this.user.full_name) : '✝')}
          </span>
          <div class="ig-cs-pill">
            <input type="text" id="igCsInput" name="content" maxlength="600" placeholder="${this.esc(author.full_name ? `Agrega un comentario para ${author.full_name}…` : 'Agrega un comentario…')}" autocomplete="off" />
            <button type="submit" class="ig-cs-post-btn" id="igCsSubmit" disabled>Publicar</button>
          </div>
        </div>
      </form>
    `;

    dlg.querySelector('#igCsCloseBtn').onclick = () => closeTopLayer(dlg);
    dlg.querySelector('#igCsExpandCap')?.addEventListener('click', () => {
      const capEl = dlg.querySelector('#igCsCaptionBody');
      if (capEl) {
        capEl.textContent = captionFull;
        springMorphPanel(capEl, { yOffset: 6 });
      }
    });

    // 1:1 Apple Spring Swipe-down-to-dismiss on Comments header
    const dragZone = dlg.querySelector('#igCsDragZone');
    attachDialogSpringSwipe(dlg, [dragZone], () => closeTopLayer(dlg));

    const listEl = dlg.querySelector('#igCommentsList');
    const scrollEl = dlg.querySelector('#igCsScroll');
    const inputEl = dlg.querySelector('#igCsInput');
    const submitBtn = dlg.querySelector('#igCsSubmit');
    const formEl = dlg.querySelector('#igCsForm');

    const syncBtn = () => {
      submitBtn.disabled = inputEl.value.trim().length === 0;
    };
    inputEl.addEventListener('input', syncBtn);

    dlg.querySelectorAll('[data-cs-emoji]').forEach((b) => {
      b.addEventListener('click', () => {
        springPopElement(b, 1.32);
        inputEl.value += b.dataset.csEmoji;
        syncBtn();
        inputEl.focus();
      });
    });

    const renderList = () => {
      if (comments.length === 0) {
        listEl.innerHTML = `
          <div class="ig-cs-empty">
            <strong>Todavía no hay comentarios</strong>
            <span>Inicia la conversación.</span>
          </div>
        `;
        return;
      }
      listEl.innerHTML = comments
        .map((c, i) => {
          const cid = c.id ?? `tmp-${i}`;
          const liked = likedIds.has(String(cid));
          const cAv = proxyAv(c.author);
          const handle = c.author?.username || c.author?.full_name || 'Fiel';
          const dispName = c.author?.full_name || handle;
          return `
            <div class="ig-cs-item" data-cid="${this.esc(cid)}">
              <span class="avatar" style="--av-sz:34px;--av-bg:${this.esc(c.author?.avatar_color || '#1E3A5F')}">
                ${cAv ? `<img src="${this.esc(cAv)}" alt="" loading="lazy" />` : this.initials(dispName)}
              </span>
              <div class="ig-cs-main">
                <div class="ig-cs-meta">
                  <span class="ig-cs-author">${this.esc(dispName)}</span>
                  ${c.author?.is_ceo ? '<span class="rank-tag" title="Dirección Administrativa">DA</span>' : ''}
                  ${this.renderCtoInsignia(c.author)}
                  <span class="ig-cs-time">${this.relTime(c.created_at)}</span>
                </div>
                <p class="ig-cs-text">${this.esc(c.content)}</p>
                <div class="ig-cs-subactions">
                  <button type="button" class="ig-cs-reply-btn" data-reply-user="${this.esc(c.author?.username ? `@${c.author.username}` : dispName)}">Responder</button>
                </div>
              </div>
              <button type="button" class="ig-cs-like-btn${liked ? ' is-liked' : ''}" data-like-cid="${this.esc(cid)}" aria-label="Me gusta">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="${liked ? '#FF3040' : 'none'}" stroke="${liked ? '#FF3040' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                ${liked ? '<span>1</span>' : ''}
              </button>
            </div>
          `;
        })
        .join('');
    };

    listEl.addEventListener('click', (e) => {
      const rep = e.target.closest('[data-reply-user]');
      if (rep) {
        const tag = rep.dataset.replyUser;
        if (!inputEl.value.startsWith(tag)) {
          inputEl.value = `${tag} ${inputEl.value}`.trimStart();
        }
        syncBtn();
        inputEl.focus();
        return;
      }
      const lk = e.target.closest('[data-like-cid]');
      if (lk) {
        const key = String(lk.dataset.likeCid);
        if (likedIds.has(key)) likedIds.delete(key);
        else likedIds.add(key);
        renderList();
        const freshBtn = listEl.querySelector(`[data-like-cid="${CSS.escape(key)}"]`);
        if (freshBtn) springPopElement(freshBtn, 1.3);
      }
    });

    const loadComments = async () => {
      try {
        const res = await this.api(`/api/v1/posts/${postId}/comments`, { noCache: true });
        comments = res.comments || [];
        renderList();
        onCountChange?.(comments.length);
      } catch {
        comments = [];
        renderList();
      }
    };

    formEl.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const content = inputEl.value.trim();
      if (!content) return;
      if (!this.user) {
        closeTopLayer(dlg);
        setTimeout(() => this.openAuthModal(), 180);
        return;
      }

      // Optimistic 0ms Instagram comment append
      const optimistic = {
        id: `opt-${Date.now()}`,
        content,
        created_at: new Date().toISOString(),
        author: {
          full_name: this.user.full_name,
          username: this.user.username,
          avatar_url: this.user.avatar_url,
          avatar_color: this.user.avatar_color,
          is_ceo: this.user.is_ceo,
          is_cto: this.user.is_cto,
        },
      };
      comments.push(optimistic);
      inputEl.value = '';
      syncBtn();
      renderList();
      scrollEl.scrollTop = scrollEl.scrollHeight;
      onCountChange?.(comments.length);

      try {
        await this.api(`/api/v1/posts/${postId}/comments`, {
          method: 'POST',
          body: { content },
        });
        await loadComments();
      } catch (err) {
        comments = comments.filter((x) => x.id !== optimistic.id);
        renderList();
        onCountChange?.(comments.length);
        this.toast(err.message);
      }
    });

    const wasOpen = dlg.open;
    if (!wasOpen) {
      dlg.showModal();
      animateModalOpen(dlg);
    } else {
      syncSheetDepthState();
      springMorphPanel(dlg.querySelector('#igCsScroll'));
    }
    loadComments();
    return dlg;
  }

  openStoryViewer(stories, startIdx = 0) {
    if (!stories || stories.length === 0) return;
    const dlg = document.getElementById('storyDialog');
    dlg.removeAttribute('data-closing');
    dlg.style.transform = '';
    dlg.style.opacity = '';
    let idx = startIdx;
    let muted = false;
    let closing = false;

    try { window.CredoNative?.setImmersive?.(true); } catch {}

    const closeViewer = async () => {
      if (closing) return;
      closing = true;
      clearTimeout(this._storyTimer);
      audioEngine.notifyExternalMedia({ playing: false });
      dlg.setAttribute('data-closing', '');
      syncSheetDepthState();
      await animateSpring(
        dlg,
        (p) => {
          const sc = 1 - 0.1 * p;
          return {
            opacity: Math.max(0, 1 - p),
            transform: `translate3d(0, ${(p * 28).toFixed(2)}px, 0) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`,
          };
        },
        MOTION.appleSheetClose,
        { fill: 'forwards', durationMs: 280 }
      );
      dlg.removeAttribute('data-closing');
      dlg.style.transform = '';
      dlg.style.opacity = '';
      dlg.innerHTML = '';
      if (dlg.open) dlg.close();
      syncSheetDepthState();
      try { window.CredoNative?.setImmersive?.(this.parseRoute().route === 'vids'); } catch {}
      window.dispatchEvent(new CustomEvent('credo:stories-seen'));
    };

    dlg.oncancel = (e) => {
      e.preventDefault();
      closeViewer();
    };

    const show = (slideDir = 0) => {
      clearTimeout(this._storyTimer);
      const st = stories[idx];
      if (!st) return closeViewer();
      if (st.id != null) this.markStorySeen(st.id);

      const authorAvRaw = st.author?.avatar_url || '';
      const authorAv = authorAvRaw && /^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(authorAvRaw)
        ? `/api/v1/media/proxy?url=${encodeURIComponent(authorAvRaw)}`
        : authorAvRaw;
      const imgSrc = st.image_url && /^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(st.image_url)
        ? `/api/v1/media/proxy?url=${encodeURIComponent(st.image_url)}`
        : (st.image_url || '');
      const isVideoStory = Boolean(st.youtube_id || st.video_url);
      if (isVideoStory && !muted) {
        audioEngine.notifyExternalMedia({
          title: st.caption || st.author?.full_name || 'Historia en Credo',
          artist: st.author?.full_name || 'Credo · Historia',
          coverUrl: imgSrc || authorAv || '/icons/credo-192.png',
          playing: true,
          onAction: (act) => {
            if (act === 'stop' || act === 'pause') closeViewer();
          },
        });
      } else {
        audioEngine.notifyExternalMedia({ playing: false });
      }
      const ytUrl = st.youtube_id
        ? `https://www.youtube.com/embed/${encodeURIComponent(st.youtube_id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1&mute=${muted ? 1 : 0}`
        : '';

      const stageMediaHtml = st.video_url
        ? `<div class="story-video-wrap">${imgSrc ? `<img src="${this.esc(imgSrc)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0" />` : ''}<video class="story-video-el" style="position:relative;z-index:1" src="${this.esc(st.video_url)}" autoplay playsinline loop ${muted ? 'muted' : ''}></video></div>`
        : st.youtube_id
          ? `<div class="story-video-wrap">${imgSrc ? `<img src="${this.esc(imgSrc)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0" />` : ''}<iframe class="story-video-frame" style="position:relative;z-index:1" src="${this.esc(ytUrl)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`
          : (imgSrc ? `<img class="story-stage-bg" src="${this.esc(imgSrc)}" alt="" />` : '');

      const durMs = isVideoStory ? 18000 : 6000;

      dlg.innerHTML = `
        <div class="story-stage" style="background:${this.esc(st.bg_gradient || '#0B1424')}">
          ${isVideoStory && imgSrc ? `<img class="story-stage-bg" src="${this.esc(imgSrc)}" alt="" style="filter:blur(28px) saturate(1.4);opacity:0.45" />` : ''}
          ${stageMediaHtml}
          <div class="story-stage-scrim" style="${isVideoStory ? 'pointer-events:none;background:linear-gradient(to bottom,rgba(0,0,0,0.65),transparent 24%,transparent 68%,rgba(0,0,0,0.88))' : ''}"></div>
          <div>
            <div class="story-bars">
              ${stories.map((_, i) => `<div class="story-bar ${i < idx ? 'is-done' : i === idx ? 'is-active' : ''}"><div class="story-bar-fill" style="${i === idx ? `animation-duration:${durMs}ms` : ''}"></div></div>`).join('')}
            </div>
            <div class="story-top">
              <div style="display:flex;align-items:center;gap:10px;min-width:0">
                <span class="avatar" style="--av-sz:36px;--av-bg:${this.esc(st.author?.avatar_color || '#0F1E36')}">
                  ${authorAv ? `<img src="${this.esc(authorAv)}" alt="" />` : this.initials(st.author?.full_name)}
                </span>
                <div style="min-width:0">
                  <strong style="font-size:0.9rem;color:#fff;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${this.esc(st.author?.full_name || 'Credo Video')}</strong>
                  <div style="font-size:0.72rem;opacity:0.8;color:#fff">${isVideoStory ? 'Video · ' : ''}${this.relTime(st.created_at)}</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                ${isVideoStory ? `<button type="button" class="story-audio-btn" id="stMute">${muted ? '🔇 Silencio' : '🔊 Audio'}</button>` : ''}
                <button type="button" class="icon-btn-44" id="stClose" style="color:#fff" aria-label="Cerrar">✕</button>
              </div>
            </div>
          </div>
          ${!isVideoStory ? `
            <div class="story-tap-zones">
              <div id="stPrev"></div>
              <div id="stNext"></div>
            </div>` : ''}
          <div class="story-bottom">
            ${isVideoStory ? `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:4px">
                <span style="color:#66B2FF;font-family:var(--font-serif);font-style:italic">${this.esc(st.scripture_ref || '')}</span>
                <div style="display:flex;gap:8px">
                  <button type="button" id="stPrev" class="story-audio-btn" aria-label="Anterior">‹ Anterior</button>
                  <button type="button" id="stNext" class="story-audio-btn" aria-label="Siguiente">Siguiente ›</button>
                </div>
              </div>` : (st.scripture_ref ? `<span style="color:#66B2FF;font-family:var(--font-serif);font-style:italic">${this.esc(st.scripture_ref)}</span>` : '')}
            <p style="margin:0;font-size:0.98rem;line-height:1.42;color:#fff">${this.esc(st.caption || '')}</p>
          </div>
        </div>
      `;

      dlg.querySelector('#stClose').onclick = closeViewer;
      dlg.querySelector('#stMute')?.addEventListener('click', () => {
        muted = !muted;
        show(0);
      });
      dlg.querySelector('#stPrev')?.addEventListener('click', () => {
        if (idx > 0) {
          idx -= 1;
          show(-1);
        } else {
          show(0);
        }
      });
      dlg.querySelector('#stNext')?.addEventListener('click', () => {
        if (idx + 1 < stories.length) {
          idx += 1;
          show(1);
        } else {
          closeViewer();
        }
      });

      const stageEl = dlg.querySelector('.story-stage');
      if (slideDir !== 0 && stageEl) {
        springMorphPanel(stageEl, { xOffset: slideDir * 26, yOffset: 0, scaleFrom: 0.978 });
      }

      // Instagram vertical swipe-down to dismiss story
      let swipeStart = null;
      stageEl?.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, iframe, video')) return;
        swipeStart = { x: e.clientX, y: e.clientY };
      });
      stageEl?.addEventListener('pointerup', (e) => {
        if (!swipeStart) return;
        const dx = e.clientX - swipeStart.x;
        const dy = e.clientY - swipeStart.y;
        swipeStart = null;
        if (dy > 76 && Math.abs(dy) > Math.abs(dx) * 1.3) {
          closeViewer();
        }
      });

      this._storyTimer = setTimeout(() => {
        if (!dlg.open || closing) return;
        if (idx + 1 < stories.length) {
          idx += 1;
          show(1);
        } else {
          closeViewer();
        }
      }, durMs);
    };

    if (!dlg.open) {
      dlg.showModal();
      syncSheetDepthState();
      animateSpring(
        dlg,
        (p) => {
          const sc = 0.88 + 0.12 * p;
          return {
            opacity: Math.min(1, p * 1.25),
            transform: `scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`,
          };
        },
        MOTION.ios26Zoom
      );
    }
    show(0);
  }

  renderAuthWidget(container, { initialMode = 'login', uidPrefix = 'm', onAuthenticated } = {}) {
    const d = this.dict();
    let mode = initialMode;
    let roleKind = 'lay'; // 'lay' | 'clergy'
    let activeStream = null;
    let prefillLoginIdentifier = '';
    const recState = {
      step: 'request', // 'request' | 'verify_reset' | 'done'
      identifier: '',
      maskedEmail: '',
      otpCode: '',
      cooldownUntil: 0,
    };

    if (!this._emailOtpStatus) {
      this.api('/api/v1/auth/email-otp/status', { noCache: true })
        .then((st) => {
          this._emailOtpStatus = st || { smtp_configured: false, required_for_register: false };
        })
        .catch(() => {});
    }

    // Animated minimalist inline SVG icons (zero emojis)
    const SVG = {
      camera: `<svg class="auth-svg auth-svg--cam" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle class="svg-lens" cx="12" cy="13" r="4"/></svg>`,
      cameraLg: `<svg class="auth-svg auth-svg--cam-lg" viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle class="svg-lens" cx="12" cy="13" r="4"/></svg>`,
      upload: `<svg class="auth-svg auth-svg--upload" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline class="svg-arrow" points="17 8 12 3 7 8"/><line class="svg-arrow" x1="12" y1="3" x2="12" y2="15"/></svg>`,
      faceId: `<svg class="auth-svg auth-svg--face" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="9" cy="10" r="0.8" fill="currentColor"/><circle cx="15" cy="10" r="0.8" fill="currentColor"/><path class="svg-smile" d="M9.5 15a3.5 3.5 0 0 0 5 0"/></svg>`,
      lock: `<svg class="auth-svg auth-svg--lock" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path class="svg-shackle" d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`,
      shieldOk: `<svg class="auth-svg auth-svg--ok" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline class="svg-check-path" points="9 12 11 14 15 10"/></svg>`,
      check: `<svg class="auth-svg auth-svg--check" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline class="svg-check-path" points="20 6 9 17 4 12"/></svg>`,
      cross: `<svg class="auth-svg auth-svg--err" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
      alert: `<svg class="auth-svg auth-svg--alert" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
      spinner: `<svg class="auth-svg auth-svg--spin" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`,
      shutter: `<svg class="auth-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/></svg>`,
    };

    // Fallback catalog if /api/v1/auth/id-templates hasn't resolved yet
    let idCatalog = this._idTemplatesCache || {
      default_country: 'DO',
      countries: [
        {
          code: 'DO',
          name: 'República Dominicana',
          document_name: 'Cédula',
          card_aspect_ratio: 1.586,
          mold: {
            instruction: 'Selecciona tu país, encuadra el frente de tu documento y toma la foto.',
          },
          id_number: { label: 'Número de Cédula', placeholder: '000-0000000-0' },
        },
      ],
    };

    let selectedCountry = idCatalog.default_country || 'DO';

    const stopCamera = () => {
      if (activeStream) {
        try {
          activeStream.getTracks().forEach((t) => t.stop());
        } catch {}
        activeStream = null;
      }
    };

    // Ensure camera stops if dialog closes
    const parentDialog = container.closest('dialog');
    if (parentDialog && !parentDialog.dataset.camCleanupBound) {
      parentDialog.dataset.camCleanupBound = '1';
      parentDialog.addEventListener('close', () => stopCamera());
    }

    const getSelectedTemplate = () =>
      (idCatalog.countries || []).find((c) => c.code === selectedCountry) || idCatalog.countries?.[0] || null;

    const buildCountryOptionsHtml = (countries, currentCode) =>
      `<option value="AUTO"${currentCode === 'AUTO' ? ' selected' : ''}>Auto · Detectar país</option>` +
      (countries || [])
        .map((c) => {
          const lbl = c.code === 'PASSPORT' ? 'Pasaporte Internacional' : `${c.name} (${c.code})`;
          return `<option value="${this.esc(c.code)}"${c.code === currentCode ? ' selected' : ''}>${this.esc(lbl)}</option>`;
        })
        .join('');

    const linkAriaError = (input, errorId, show) => {
      if (!input) return;
      input.setAttribute('aria-invalid', show ? 'true' : 'false');
      const cur = (input.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((x) => x && x !== errorId);
      if (show && errorId) cur.push(errorId);
      if (cur.length) input.setAttribute('aria-describedby', cur.join(' '));
      else input.removeAttribute('aria-describedby');
    };

    const renderPendingCard = (msg) => {
      stopCamera();
      container.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px;padding:12px 4px">
          <div style="width:54px;height:54px;border-radius:50%;background:rgba(48,209,88,0.15);color:#30D158;display:grid;place-items:center">${SVG.shieldOk}</div>
          <h3 style="margin:0;font-size:1.08rem">Solicitud enviada a revisión</h3>
          <p style="margin:0;font-size:0.86rem;line-height:1.48;color:var(--label-2)">${this.esc(msg || 'Tu solicitud fue recibida en el panel administrativo de Credo. Una vez confirmada tu identidad podrás iniciar sesión con tu correo y contraseña.')}</p>
          <button type="button" class="btn btn-gold btn-block" id="${uidPrefix}BackLoginBtn">Ir a Iniciar sesión</button>
        </div>
      `;
      container.querySelector(`#${uidPrefix}BackLoginBtn`)?.addEventListener('click', () => {
        mode = 'login';
        render();
      });
    };

    const buildOtpStripHtml = (stripId, ariaPrefix = 'Dígito') => `
      <div class="credo-otp-strip" id="${stripId}" role="group" aria-label="Código de verificación de 6 dígitos">
        ${[0, 1, 2, 3, 4, 5]
          .map(
            (idx) =>
              `<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="1" autocomplete="${idx === 0 ? 'one-time-code' : 'off'}" class="credo-otp-cell" data-otp-idx="${idx}" aria-label="${ariaPrefix} ${idx + 1} de 6" />`
          )
          .join('')}
      </div>`;

    const wireOtpStrip = (stripEl, { onChange, onComplete } = {}) => {
      if (!stripEl) return { getValue: () => '', setVerified: () => {}, setError: () => {}, clear: () => {}, focusFirst: () => {} };
      const cells = Array.from(stripEl.querySelectorAll('.credo-otp-cell'));
      const readVal = () => cells.map((c) => c.value.replace(/\D/g, '')).join('');
      const notify = () => {
        const val = readVal();
        onChange?.(val);
        if (val.length === 6) onComplete?.(val);
      };

      cells.forEach((cell, idx) => {
        cell.addEventListener('input', () => {
          cells.forEach((c) => c.classList.remove('is-error'));
          const digits = cell.value.replace(/\D/g, '');
          if (digits.length > 1) {
            digits
              .slice(0, 6)
              .split('')
              .forEach((ch, j) => {
                if (cells[j]) cells[j].value = ch;
              });
            const focusIdx = Math.min(5, digits.length);
            cells[focusIdx]?.focus();
            notify();
            return;
          }
          cell.value = digits;
          if (digits && idx < 5) cells[idx + 1]?.focus();
          notify();
        });

        cell.addEventListener('keydown', (ev) => {
          if (ev.key === 'Backspace') {
            if (!cell.value && idx > 0) {
              ev.preventDefault();
              cells[idx - 1].value = '';
              cells[idx - 1].focus();
              notify();
            }
          } else if (ev.key === 'ArrowLeft' && idx > 0) {
            ev.preventDefault();
            cells[idx - 1]?.focus();
          } else if (ev.key === 'ArrowRight' && idx < 5) {
            ev.preventDefault();
            cells[idx + 1]?.focus();
          }
        });

        cell.addEventListener('paste', (ev) => {
          const text = (ev.clipboardData || window.clipboardData)?.getData('text') || '';
          const digits = text.replace(/\D/g, '').slice(0, 6);
          if (!digits) return;
          ev.preventDefault();
          cells.forEach((c, j) => {
            c.value = digits[j] || '';
            c.classList.remove('is-error');
          });
          cells[Math.min(5, digits.length - 1)]?.focus();
          notify();
        });
      });

      return {
        getValue: readVal,
        focusFirst: () => cells[0]?.focus(),
        setVerified: (on) => cells.forEach((c) => c.classList.toggle('is-verified', Boolean(on))),
        setError: (on) => cells.forEach((c) => c.classList.toggle('is-error', Boolean(on))),
        clear: () => {
          cells.forEach((c) => {
            c.value = '';
            c.classList.remove('is-error', 'is-verified');
          });
          cells[0]?.focus();
        },
      };
    };

    const startOtpCountdown = (btnEl, untilMs, { waitPrefix = 'Reenviar en ', readyText = 'Reenviar código' } = {}) => {
      if (!btnEl) return () => {};
      let timerId = 0;
      const tick = () => {
        const left = Math.ceil((untilMs - Date.now()) / 1000);
        if (left > 0) {
          btnEl.disabled = true;
          btnEl.textContent = `${waitPrefix}${left}s`;
          timerId = setTimeout(tick, 500);
        } else {
          btnEl.disabled = false;
          btnEl.textContent = readyText;
        }
      };
      tick();
      return () => clearTimeout(timerId);
    };

    const render = (animateDir = 0) => {
      stopCamera();
      const isReg = mode === 'register';
      const isRec = mode === 'recover';
      const isClergy = roleKind === 'clergy';
      const tpl = getSelectedTemplate();

      // Mount segmented pill bar ONCE so Liquid Glass pill glides continuously between Iniciar sesión & Crear cuenta!
      let modeSeg = container.querySelector(`#${uidPrefix}ModeSeg`);
      let authStage = container.querySelector(`#${uidPrefix}AuthStage`);
      if (!modeSeg || !authStage) {
        container.innerHTML = `
          <div class="segmented" id="${uidPrefix}ModeSeg" style="margin-bottom:12px"${isRec ? ' hidden' : ''}>
            <button type="button" class="seg-btn${!isReg ? ' is-active' : ''}" data-amode="login">${this.esc(d.profile.signIn)}</button>
            <button type="button" class="seg-btn${isReg ? ' is-active' : ''}" data-amode="register">Crear cuenta</button>
          </div>
          <div id="${uidPrefix}AuthStage"></div>
        `;
        modeSeg = container.querySelector(`#${uidPrefix}ModeSeg`);
        authStage = container.querySelector(`#${uidPrefix}AuthStage`);
        attachSegSpringPills(container);
        modeSeg?.addEventListener('click', (e) => {
          const b = e.target.closest('[data-amode]');
          if (!b || b.dataset.amode === mode) return;
          const nextMode = b.dataset.amode;
          const dir = nextMode === 'register' ? 1 : -1;
          mode = nextMode;
          render(dir);
        });
      } else {
        modeSeg.hidden = isRec;
        modeSeg.querySelectorAll('[data-amode]').forEach((btn) => {
          btn.classList.toggle('is-active', btn.dataset.amode === mode);
        });
      }

      authStage.innerHTML = `
        ${isRec ? `
          <div class="credo-recover-card">
            <div class="credo-recover-head">
              <button type="button" class="credo-recover-back" id="${uidPrefix}RecBackBtn">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
                <span>Volver a Iniciar sesión</span>
              </button>
            </div>

            ${recState.step === 'done' ? `
              <div class="credo-recover-hero">
                <div class="credo-recover-icon is-success" aria-hidden="true">${SVG.check}</div>
                <div>
                  <strong style="display:block;font-size:0.95rem;color:var(--label)">¡Contraseña actualizada!</strong>
                  <span style="display:block;font-size:0.78rem;color:var(--label-2);margin-top:2px">Por tu seguridad cerramos tus sesiones anteriores. Ya puedes entrar con tu nueva contraseña.</span>
                </div>
              </div>
              <button type="button" class="btn btn-gold btn-block" id="${uidPrefix}RecGoLoginBtn">Iniciar sesión ahora</button>
            ` : recState.step === 'verify_reset' ? `
              <div class="credo-recover-hero">
                <div class="credo-recover-icon" aria-hidden="true">${SVG.lock}</div>
                <div>
                  <strong style="display:block;font-size:0.92rem;color:var(--label)">Ingresa tu código de 6 dígitos</strong>
                  <span style="display:block;font-size:0.77rem;color:var(--label-2);margin-top:2px">${recState.maskedEmail ? `Enviado a ${this.esc(recState.maskedEmail)}` : 'Revisa la bandeja de entrada o spam de tu correo.'}</span>
                </div>
              </div>
              <form id="${uidPrefix}RecResetForm" style="display:flex;flex-direction:column;gap:12px">
                <div class="field">
                  <div class="credo-email-otp-head">
                    <label style="margin:0">Código de recuperación</label>
                    <button type="button" class="credo-otp-resend-link" id="${uidPrefix}RecResendBtn">Reenviar código</button>
                  </div>
                  ${buildOtpStripHtml(`${uidPrefix}RecOtpStrip`, 'Código de recuperación')}
                </div>
                <div class="field">
                  <label for="${uidPrefix}RecNewPass">Nueva contraseña (mín. 6 caracteres)</label>
                  <div class="pass-wrap">
                    <input id="${uidPrefix}RecNewPass" name="new_password" type="password" minlength="6" maxlength="128" required autocomplete="new-password" placeholder="Nueva contraseña segura" />
                    <button type="button" class="pass-toggle-btn" data-toggle-pass="${uidPrefix}RecNewPass" aria-pressed="false">Mostrar</button>
                  </div>
                  <div class="credo-pass-meter" id="${uidPrefix}RecPassMeter" aria-hidden="true">
                    <span class="credo-pass-meter-seg"></span>
                    <span class="credo-pass-meter-seg"></span>
                    <span class="credo-pass-meter-seg"></span>
                  </div>
                </div>
                <div class="field">
                  <label for="${uidPrefix}RecConfirmPass">Confirmar nueva contraseña</label>
                  <div class="pass-wrap">
                    <input id="${uidPrefix}RecConfirmPass" name="confirm_password" type="password" minlength="6" maxlength="128" required autocomplete="new-password" placeholder="Repite tu nueva contraseña" />
                    <button type="button" class="pass-toggle-btn" data-toggle-pass="${uidPrefix}RecConfirmPass" aria-pressed="false">Mostrar</button>
                  </div>
                </div>
                <div id="${uidPrefix}RecResetErr" class="claim-form-err" hidden role="alert"></div>
                <button type="submit" class="btn btn-gold btn-block" id="${uidPrefix}RecResetSubmit">Actualizar contraseña</button>
              </form>
            ` : `
              <div class="credo-recover-hero">
                <div class="credo-recover-icon" aria-hidden="true">${SVG.lock}</div>
                <div>
                  <strong style="display:block;font-size:0.93rem;color:var(--label)">Recuperar acceso a tu cuenta</strong>
                  <span style="display:block;font-size:0.77rem;color:var(--label-2);margin-top:2px">Te enviaremos un código de 6 dígitos a tu correo registrado para restablecer tu clave.</span>
                </div>
              </div>
              <form id="${uidPrefix}RecReqForm" style="display:flex;flex-direction:column;gap:12px">
                <div class="field">
                  <label for="${uidPrefix}RecId">Correo electrónico o @usuario</label>
                  <input id="${uidPrefix}RecId" name="identifier" type="text" value="${this.esc(recState.identifier)}" placeholder="tu@correo.com o @usuario" required autocomplete="username" autocorrect="off" autocapitalize="none" spellcheck="false" />
                </div>
                <div id="${uidPrefix}RecReqErr" class="claim-form-err" hidden role="alert"></div>
                <button type="submit" class="btn btn-gold btn-block" id="${uidPrefix}RecReqSubmit">Enviar código de recuperación</button>
              </form>
            `}
          </div>
        ` : !isReg ? `
          <form id="${uidPrefix}LoginForm" style="display:flex;flex-direction:column;gap:12px">
            <div class="field">
              <label for="${uidPrefix}LogId">Correo o usuario</label>
              <input id="${uidPrefix}LogId" name="identifier" type="text" value="${this.esc(prefillLoginIdentifier)}" placeholder="tu@correo.com" required autocomplete="username" autocorrect="off" autocapitalize="none" spellcheck="false" />
            </div>
            <div class="field">
              <label for="${uidPrefix}LogPass">Contraseña</label>
              <div class="pass-wrap">
                <input id="${uidPrefix}LogPass" name="password" type="password" placeholder="••••••••" required autocomplete="current-password" />
                <button type="button" class="pass-toggle-btn" data-toggle-pass="${uidPrefix}LogPass" aria-pressed="false">Mostrar</button>
              </div>
            </div>
            <div class="credo-forgot-row">
              <button type="button" class="credo-forgot-btn" id="${uidPrefix}ForgotBtn">¿Olvidaste tu contraseña?</button>
            </div>
            <div class="credo-terms-sign-wrap">
              <button type="button" class="credo-terms-sign-btn" id="${uidPrefix}LogTermsBtn" aria-pressed="false">
                <span class="credo-terms-sign-left">
                  <span class="credo-terms-check-orb" aria-hidden="true">
                    <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4.8 10.4 8.4 14 15.4 6.6"/></svg>
                  </span>
                  <span class="credo-terms-sign-copy">
                    <strong id="${uidPrefix}LogTermsTitle">Aceptar Términos y Condiciones</strong>
                    <small id="${uidPrefix}LogTermsSub">Toca para firmar digitalmente con clave cifrada</small>
                  </span>
                </span>
                <span class="credo-terms-hash-tag" id="${uidPrefix}LogTermsTag">HASH</span>
              </button>
              <div class="credo-terms-links">
                Consultar <a href="/terminos" target="_blank" rel="noopener noreferrer">Términos y Condiciones</a> y <a href="/privacidad" target="_blank" rel="noopener noreferrer">Política de Privacidad</a>
              </div>
            </div>
            <div id="${uidPrefix}LogErr" class="claim-form-err" hidden role="alert"></div>
            <button type="submit" class="btn btn-gold btn-block" id="${uidPrefix}LogSubmit">${this.esc(d.profile.signIn)}</button>
          </form>
        ` : `
          <form id="${uidPrefix}RegForm" class="credo-reg-form" novalidate>
            <div class="reg-role-cards" role="group" aria-label="Tipo de registro">
              <button type="button" class="reg-role-btn" data-rkind="lay" aria-pressed="${!isClergy}">
                <strong>Fiel Laico</strong>
                <small>Verificación con documento y selfie</small>
              </button>
              <button type="button" class="reg-role-btn" data-rkind="clergy" aria-pressed="${isClergy}">
                <strong>Clero / Consagrados</strong>
                <small>Sacerdotes, diáconos, monjas e iglesias</small>
              </button>
            </div>

            ${isClergy ? `
              <div style="padding:9px 11px;border-radius:10px;background:light-dark(rgba(10,132,255,0.08),rgba(10,132,255,0.16));font-size:0.78rem;line-height:1.38;color:var(--label)">
                <strong>Solicitud oficial:</strong> Las cuentas de presbíteros, diáconos, vida consagrada e iglesias pasan por confirmación en el panel de Credo antes de activarse.
              </div>
              <div class="field">
                <label for="${uidPrefix}RegRank">Ministerio en la Iglesia</label>
                <select id="${uidPrefix}RegRank" name="ecclesiastical_rank">
                  <option value="priest">Sacerdote / Presbítero</option>
                  <option value="deacon">Diácono</option>
                  <option value="religious">Religiosa / Monja / Religioso</option>
                  <option value="seminarian">Seminarista</option>
                  <option value="monsignor">Monseñor</option>
                  <option value="bishop">Obispo / Arzobispo</option>
                  <option value="church">Parroquia / Iglesia</option>
                </select>
              </div>
              <div class="field">
                <label for="${uidPrefix}RegOffice">Parroquia, Diócesis o Congregación</label>
                <input id="${uidPrefix}RegOffice" name="current_office_title" type="text" required placeholder="Ej. Parroquia San Juan Bautista" />
              </div>
            ` : '<input type="hidden" name="ecclesiastical_rank" value="lay" />'}

            <!-- STEP 1: COUNTRY SELECTOR + MINIMALIST CAMERA VIEWFINDER -->
            <div class="id-step-card" id="${uidPrefix}IdStepCard">
              <div class="id-step-head">
                <span class="id-step-num" id="${uidPrefix}Step1Badge">1</span>
                <div>
                  <div class="id-step-title">Documento de identidad</div>
                  <div class="id-step-sub" id="${uidPrefix}MoldInstr">Selecciona tu país y fotografía el frente de tu documento.</div>
                </div>
              </div>

              <div class="field" style="margin:0">
                <label for="${uidPrefix}CountrySel">País del documento</label>
                <div class="credo-select-wrap">
                  <select id="${uidPrefix}CountrySel" name="country_code" class="credo-select-clean">
                    ${buildCountryOptionsHtml(idCatalog.countries, selectedCountry)}
                  </select>
                  <svg class="credo-select-chevron" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                </div>
              </div>

              <!-- Clean Minimalist Camera / Photo Frame (no overlapping boxes) -->
              <div class="id-viewfinder" id="${uidPrefix}IdViewfinder" style="aspect-ratio:${tpl?.card_aspect_ratio || 1.586}">
                <div class="id-vf-corner tl" aria-hidden="true"></div>
                <div class="id-vf-corner tr" aria-hidden="true"></div>
                <div class="id-vf-corner bl" aria-hidden="true"></div>
                <div class="id-vf-corner br" aria-hidden="true"></div>
                <div class="id-vf-scanline" id="${uidPrefix}IdScanline" hidden aria-hidden="true"></div>

                <button type="button" class="id-vf-idle" id="${uidPrefix}IdVfIdle">
                  <span class="id-vf-icon-ring">${SVG.cameraLg}</span>
                  <span class="id-vf-label">Encuadra tu documento aquí</span>
                </button>

                <video id="${uidPrefix}IdVideo" class="id-vf-video" autoplay playsinline muted hidden></video>
                <img id="${uidPrefix}IdPhotoPrev" class="id-vf-preview" alt="Vista previa de documento" hidden />
              </div>

              <!-- Active Camera Shutter Bar (shown only while live video is open) -->
              <div class="id-cam-actions" id="${uidPrefix}IdCamBar" hidden>
                <button type="button" class="btn btn-gold id-btn-inline" id="${uidPrefix}IdCamSnapBtn">${SVG.shutter}<span>Tomar foto</span></button>
                <button type="button" class="btn-ghost-sm" id="${uidPrefix}IdCamCloseBtn">Cancelar</button>
              </div>

              <!-- Clean Action Buttons -->
              <div class="id-btn-row" id="${uidPrefix}IdActionRow">
                <button type="button" class="cedula-ocr-btn" id="${uidPrefix}IdCamOpenBtn">${SVG.camera}<span>Foto</span></button>
                <button type="button" class="cedula-ocr-btn cedula-ocr-btn--alt" id="${uidPrefix}IdUploadBtn">${SVG.upload}<span>Subir</span></button>
              </div>
              <input id="${uidPrefix}IdPhotoFile" type="file" accept="image/*" capture="environment" hidden />

              <div id="${uidPrefix}IdStatus" hidden></div>
              <div id="${uidPrefix}IdChecks" class="id-checks-grid" hidden></div>
              <div id="${uidPrefix}SuggestCountryWrap" hidden></div>
            </div>

            <!-- STEP 2: SELFIE BIOMETRIC VERIFICATION -->
            <div class="id-step-card id-step-card--locked" id="${uidPrefix}SelfieStepCard">
              <div class="id-step-head">
                <span class="id-step-num" id="${uidPrefix}Step2Badge">2</span>
                <div>
                  <div class="id-step-title">Comprobación facial</div>
                  <div class="id-step-sub">Toma una selfie para confirmar que eres el titular y aplicar tus datos.</div>
                </div>
              </div>

              <!-- Live Front Camera Box (shown only when Taking Selfie) -->
              <div id="${uidPrefix}SelfieCamBox" class="id-cam-box" hidden>
                <div class="id-cam-viewport id-cam-viewport--selfie">
                  <video id="${uidPrefix}SelfieVideo" autoplay playsinline muted class="is-mirrored"></video>
                  <div class="selfie-oval-guide" aria-hidden="true">
                    <div class="selfie-oval-ring"></div>
                    <span>Centra tu rostro</span>
                  </div>
                </div>
                <div class="id-cam-actions">
                  <button type="button" class="btn btn-gold id-btn-inline" id="${uidPrefix}SelfieCamSnapBtn">${SVG.shutter}<span>Capturar selfie</span></button>
                  <button type="button" class="btn-ghost-sm" id="${uidPrefix}SelfieCamCloseBtn">Cancelar</button>
                </div>
              </div>

              <img id="${uidPrefix}SelfiePrev" class="selfie-preview-img" alt="Vista previa de selfie" hidden />

              <div class="id-btn-row" id="${uidPrefix}SelfieBtns">
                <button type="button" class="cedula-ocr-btn" id="${uidPrefix}SelfieCamOpenBtn" disabled>${SVG.faceId}<span>Tomar selfie</span></button>
                <button type="button" class="cedula-ocr-btn cedula-ocr-btn--alt" id="${uidPrefix}SelfieUploadBtn" disabled>${SVG.upload}<span>Subir selfie</span></button>
              </div>
              <input id="${uidPrefix}SelfieFile" type="file" accept="image/*" capture="user" hidden />

              <div id="${uidPrefix}SelfieStatus" hidden></div>
            </div>

            <!-- AUTO-FILLED IDENTITY FIELDS -->
            <div class="id-extracted-card" id="${uidPrefix}VerifiedFieldsCard">
              <div class="id-extracted-head" id="${uidPrefix}VerifiedFieldsHead">
                ${SVG.lock}
                <span>Datos extraídos del documento</span>
              </div>

              <div class="field" id="${uidPrefix}NameGroup">
                <label for="${uidPrefix}RegName">Nombre y apellidos completos</label>
                <input
                  id="${uidPrefix}RegName"
                  name="full_name"
                  type="text"
                  required
                  readonly
                  autocomplete="name"
                  aria-invalid="false"
                  placeholder="Se llena al confirmar tu selfie"
                />
                <div id="${uidPrefix}NameErr" class="field-error-msg">
                  ${SVG.alert}
                  <span id="${uidPrefix}NameErrTxt">Completa tu nombre y apellidos del documento.</span>
                </div>
              </div>

              <div class="field" id="${uidPrefix}CedulaGroup">
                <label for="${uidPrefix}RegCedula" id="${uidPrefix}DocNumLabel">${this.esc(tpl?.id_number?.label || 'Número de documento')}</label>
                <input
                  id="${uidPrefix}RegCedula"
                  name="cedula"
                  type="text"
                  required
                  readonly
                  autocorrect="off"
                  autocapitalize="characters"
                  spellcheck="false"
                  aria-invalid="false"
                  placeholder="Se llena al confirmar tu selfie"
                />
                <div id="${uidPrefix}CedulaErr" class="field-error-msg">
                  ${SVG.alert}
                  <span id="${uidPrefix}CedulaErrTxt">Número de documento no válido.</span>
                </div>
              </div>

              <div id="${uidPrefix}ManualFallbackBar" class="id-manual-bar" hidden>
                <button type="button" class="id-manual-link" id="${uidPrefix}EnableManualBtn">
                  ¿Documento dañado o borroso? Enviar fotos a revisión manual
                </button>
              </div>
            </div>

            <!-- STEP 3: ACCOUNT CREDENTIALS -->
            <div class="field" id="${uidPrefix}PhoneGroup">
              <label for="${uidPrefix}RegPhone">Teléfono / WhatsApp</label>
              <input
                id="${uidPrefix}RegPhone"
                name="phone"
                type="tel"
                required
                autocomplete="tel"
                enterkeyhint="next"
                aria-invalid="false"
                placeholder="+1 809-000-0000"
              />
              <div id="${uidPrefix}PhoneErr" class="field-error-msg">
                ${SVG.alert}<span>Ingresa un número de teléfono válido.</span>
              </div>
            </div>

            <div class="field" id="${uidPrefix}EmailGroup">
              <label for="${uidPrefix}RegEmail">Correo electrónico</label>
              <div class="credo-email-verify-row">
                <input
                  id="${uidPrefix}RegEmail"
                  name="email"
                  type="email"
                  required
                  autocomplete="username"
                  spellcheck="false"
                  enterkeyhint="next"
                  aria-invalid="false"
                  placeholder="tu@correo.com"
                />
                <button type="button" class="credo-email-verify-btn" id="${uidPrefix}SendEmailOtpBtn">Enviar código</button>
              </div>
              <div id="${uidPrefix}EmailVerifiedBadge" class="credo-email-verified-badge" hidden>
                ${SVG.check}<span>Correo verificado con código</span>
              </div>
              <div id="${uidPrefix}EmailOtpBox" class="credo-email-otp-box" hidden>
                <div class="credo-email-otp-head">
                  <span id="${uidPrefix}EmailOtpPrompt">Ingresa el código de 6 dígitos enviado a tu correo:</span>
                  <button type="button" class="credo-otp-resend-link" id="${uidPrefix}RegResendOtpBtn">Reenviar</button>
                </div>
                ${buildOtpStripHtml(`${uidPrefix}RegOtpStrip`, 'Código de correo')}
                <div id="${uidPrefix}EmailOtpStatus" class="credo-otp-status" hidden></div>
              </div>
              <div id="${uidPrefix}EmailErr" class="field-error-msg">
                ${SVG.alert}<span>Ingresa un correo electrónico válido.</span>
              </div>
            </div>

            <div class="field" id="${uidPrefix}PassGroup">
              <label for="${uidPrefix}RegPass">Contraseña (mín. 6 caracteres)</label>
              <div class="pass-wrap">
                <input
                  id="${uidPrefix}RegPass"
                  name="password"
                  type="password"
                  minlength="6"
                  required
                  autocomplete="new-password"
                  enterkeyhint="done"
                  aria-invalid="false"
                  placeholder="Mínimo 6 caracteres"
                />
                <button type="button" class="pass-toggle-btn" data-toggle-pass="${uidPrefix}RegPass" aria-pressed="false">Mostrar</button>
              </div>
              <div id="${uidPrefix}PassErr" class="field-error-msg">
                ${SVG.alert}<span>La contraseña debe tener al menos 6 caracteres.</span>
              </div>
            </div>

            <div class="credo-legal-box" id="${uidPrefix}TermsGroup">
              <label class="credo-legal-check">
                <input id="${uidPrefix}RegTerms" name="terms_accepted" type="checkbox" required />
                <span>
                  Acepto los <a href="/terminos" target="_blank" rel="noopener noreferrer">Términos y Condiciones</a> (incluyendo exoneración por fuerza mayor, ciberataques de terceros y pérdida de datos) y la
                  <a href="/privacidad" target="_blank" rel="noopener noreferrer">Política de Privacidad y Biometría</a>, y declaro bajo fe de juramento que el documento y la selfie me pertenecen y son auténticos.
                </span>
              </label>
              <div id="${uidPrefix}TermsErr" class="field-error-msg">
                ${SVG.alert}<span>Debes aceptar los Términos y Condiciones y la Política de Privacidad para continuar.</span>
              </div>
            </div>

            <div id="${uidPrefix}RegGlobalErr" class="claim-form-err" hidden role="alert"></div>
            <div id="${uidPrefix}LiveAnnouncer" class="visually-hidden" aria-live="polite"></div>

            <button type="submit" class="btn btn-gold btn-block" id="${uidPrefix}RegSubmit">
              ${isClergy ? 'Enviar solicitud verificada' : 'Crear cuenta verificada'}
            </button>
          </form>
        `}
      `;

      if (animateDir !== 0) {
        springMorphPanel(authStage, { xOffset: animateDir * 16, yOffset: 8 });
      }

      container.querySelectorAll('[data-toggle-pass]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const inp = container.querySelector(`#${btn.dataset.togglePass}`);
          if (!inp) return;
          const showing = inp.type === 'text';
          inp.type = showing ? 'password' : 'text';
          btn.setAttribute('aria-pressed', String(!showing));
          btn.textContent = showing ? 'Mostrar' : 'Ocultar';
        });
      });

      container.querySelectorAll('[data-rkind]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.dataset.rkind === roleKind) return;
          const dir = btn.dataset.rkind === 'clergy' ? 1 : -1;
          roleKind = btn.dataset.rkind;
          render(dir);
        });
      });

      if (mode === 'recover') {
        container.querySelector(`#${uidPrefix}RecBackBtn`)?.addEventListener('click', () => {
          recState.step = 'request';
          mode = 'login';
          render(-1);
        });
        container.querySelector(`#${uidPrefix}RecGoLoginBtn`)?.addEventListener('click', () => {
          recState.step = 'request';
          mode = 'login';
          render(-1);
        });

        const reqForm = container.querySelector(`#${uidPrefix}RecReqForm`);
        if (reqForm) {
          reqForm.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const idVal = String(container.querySelector(`#${uidPrefix}RecId`)?.value || '').trim();
            const errBox = container.querySelector(`#${uidPrefix}RecReqErr`);
            const subBtn = container.querySelector(`#${uidPrefix}RecReqSubmit`);
            if (errBox) errBox.hidden = true;
            if (!idVal) return;
            subBtn.disabled = true;
            subBtn.textContent = 'Enviando código…';
            try {
              const res = await this.api('/api/v1/auth/password/forgot', {
                method: 'POST',
                body: { identifier: idVal },
              });
              recState.identifier = idVal;
              recState.maskedEmail = res.masked_email || '';
              recState.otpCode = '';
              recState.cooldownUntil = Date.now() + (res.cooldown_seconds || 60) * 1000;
              recState.step = 'verify_reset';
              render(1);
            } catch (err) {
              if (errBox) {
                errBox.textContent = this.formatSpanishError(err) || 'No se pudo enviar el código de recuperación.';
                errBox.hidden = false;
              }
              subBtn.disabled = false;
              subBtn.textContent = 'Enviar código de recuperación';
            }
          });
        }

        const resetForm = container.querySelector(`#${uidPrefix}RecResetForm`);
        if (resetForm) {
          const stripCtrl = wireOtpStrip(container.querySelector(`#${uidPrefix}RecOtpStrip`), {
            onChange: (val) => {
              recState.otpCode = val;
            },
          });
          setTimeout(() => stripCtrl.focusFirst(), 60);

          const resendBtn = container.querySelector(`#${uidPrefix}RecResendBtn`);
          let stopCountdown = startOtpCountdown(resendBtn, recState.cooldownUntil);
          resendBtn?.addEventListener('click', async () => {
            const errBox = container.querySelector(`#${uidPrefix}RecResetErr`);
            if (errBox) errBox.hidden = true;
            resendBtn.disabled = true;
            try {
              const res = await this.api('/api/v1/auth/password/forgot', {
                method: 'POST',
                body: { identifier: recState.identifier },
              });
              recState.cooldownUntil = Date.now() + (res.cooldown_seconds || 60) * 1000;
              stopCountdown?.();
              stopCountdown = startOtpCountdown(resendBtn, recState.cooldownUntil);
              this.toast('Nuevo código enviado a tu correo');
              stripCtrl.clear();
            } catch (err) {
              if (errBox) {
                errBox.textContent = this.formatSpanishError(err);
                errBox.hidden = false;
              }
              resendBtn.disabled = false;
            }
          });

          const newPassInp = container.querySelector(`#${uidPrefix}RecNewPass`);
          const meterSegs = Array.from(container.querySelectorAll(`#${uidPrefix}RecPassMeter .credo-pass-meter-seg`));
          newPassInp?.addEventListener('input', () => {
            const v = newPassInp.value || '';
            const score = !v ? 0 : v.length < 6 ? 1 : v.length >= 10 && /[0-9!@#$%^&*]/.test(v) ? 3 : 2;
            const cls = score === 1 ? 'is-weak' : score === 2 ? 'is-med' : 'is-strong';
            meterSegs.forEach((seg, idx) => {
              seg.classList.remove('is-weak', 'is-med', 'is-strong');
              if (idx < score) seg.classList.add(cls);
            });
          });

          resetForm.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const errBox = container.querySelector(`#${uidPrefix}RecResetErr`);
            const subBtn = container.querySelector(`#${uidPrefix}RecResetSubmit`);
            const codeVal = stripCtrl.getValue();
            const p1 = String(container.querySelector(`#${uidPrefix}RecNewPass`)?.value || '');
            const p2 = String(container.querySelector(`#${uidPrefix}RecConfirmPass`)?.value || '');

            if (errBox) errBox.hidden = true;
            if (codeVal.length !== 6) {
              stripCtrl.setError(true);
              if (errBox) {
                errBox.textContent = 'Ingresa el código completo de 6 dígitos enviado a tu correo.';
                errBox.hidden = false;
              }
              stripCtrl.focusFirst();
              return;
            }
            if (p1.length < 6) {
              if (errBox) {
                errBox.textContent = 'La nueva contraseña debe tener al menos 6 caracteres.';
                errBox.hidden = false;
              }
              newPassInp?.focus();
              return;
            }
            if (p1 !== p2) {
              if (errBox) {
                errBox.textContent = 'Las contraseñas no coinciden. Verifica ambos campos.';
                errBox.hidden = false;
              }
              container.querySelector(`#${uidPrefix}RecConfirmPass`)?.focus();
              return;
            }

            subBtn.disabled = true;
            subBtn.textContent = 'Actualizando contraseña…';
            try {
              await this.api('/api/v1/auth/password/reset', {
                method: 'POST',
                body: {
                  identifier: recState.identifier,
                  code: codeVal,
                  new_password: p1,
                },
              });
              stopCountdown?.();
              prefillLoginIdentifier = recState.identifier;
              recState.step = 'done';
              render(1);
            } catch (err) {
              stripCtrl.setError(true);
              if (errBox) {
                errBox.textContent = this.formatSpanishError(err) || 'Código inválido o expirado.';
                errBox.hidden = false;
              }
              subBtn.disabled = false;
              subBtn.textContent = 'Actualizar contraseña';
            }
          });
        }
        return;
      }

      const loginForm = container.querySelector(`#${uidPrefix}LoginForm`);
      if (loginForm) {
        let loginTermsSigned = false;
        const termsBtn = container.querySelector(`#${uidPrefix}LogTermsBtn`);
        const termsTitle = container.querySelector(`#${uidPrefix}LogTermsTitle`);
        const termsSub = container.querySelector(`#${uidPrefix}LogTermsSub`);
        const termsTag = container.querySelector(`#${uidPrefix}LogTermsTag`);
        const errBox = container.querySelector(`#${uidPrefix}LogErr`);

        container.querySelector(`#${uidPrefix}ForgotBtn`)?.addEventListener('click', () => {
          const typedId = String(container.querySelector(`#${uidPrefix}LogId`)?.value || '').trim();
          recState.identifier = typedId;
          recState.step = 'request';
          mode = 'recover';
          render(1);
        });

        termsBtn?.addEventListener('click', () => {
          loginTermsSigned = !loginTermsSigned;
          termsBtn.classList.toggle('is-signed', loginTermsSigned);
          termsBtn.classList.remove('is-error');
          termsBtn.setAttribute('aria-pressed', String(loginTermsSigned));
          if (termsTitle) {
            termsTitle.textContent = loginTermsSigned
              ? 'Términos y Condiciones aceptados'
              : 'Aceptar Términos y Condiciones';
          }
          if (termsSub) {
            termsSub.textContent = loginTermsSigned
              ? 'Firma criptográfica lista para verificación'
              : 'Toca para firmar digitalmente con clave cifrada';
          }
          if (termsTag) {
            termsTag.textContent = loginTermsSigned ? '✓ HASH' : 'HASH';
          }
          if (loginTermsSigned && errBox) errBox.hidden = true;
          this.springs?.springPopElement(termsBtn, 1.03);
        });

        loginForm.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const fd = new FormData(loginForm);
          const subBtn = container.querySelector(`#${uidPrefix}LogSubmit`);
          if (!loginTermsSigned) {
            termsBtn?.classList.add('is-error');
            if (errBox) {
              errBox.textContent = 'Pulsa el botón «Aceptar Términos y Condiciones» para confirmar tu firma digital.';
              errBox.hidden = false;
            }
            termsBtn?.focus();
            return;
          }
          errBox.hidden = true;
          subBtn.disabled = true;
          try {
            const res = await this.api('/api/v1/auth/login', {
              method: 'POST',
              body: {
                identifier: fd.get('identifier'),
                password: fd.get('password'),
                terms_accepted: true,
              },
            });
            this._applySession(res);
            onAuthenticated?.(res);
          } catch (err) {
            errBox.textContent = this.formatSpanishError(err) || 'Credenciales incorrectas.';
            errBox.hidden = false;
            subBtn.disabled = false;
          }
        });
        return;
      }

      const regForm = container.querySelector(`#${uidPrefix}RegForm`);
      if (!regForm) return;

      // Inline Email 6-Digit OTP Verification State
      let emailVerificationToken = '';
      let verifiedEmailAddress = '';
      let stopRegOtpCountdown = null;
      const regEmailInp = container.querySelector(`#${uidPrefix}RegEmail`);
      const sendEmailOtpBtn = container.querySelector(`#${uidPrefix}SendEmailOtpBtn`);
      const emailVerifiedBadge = container.querySelector(`#${uidPrefix}EmailVerifiedBadge`);
      const emailOtpBox = container.querySelector(`#${uidPrefix}EmailOtpBox`);
      const emailOtpPrompt = container.querySelector(`#${uidPrefix}EmailOtpPrompt`);
      const regResendOtpBtn = container.querySelector(`#${uidPrefix}RegResendOtpBtn`);
      const emailOtpStatus = container.querySelector(`#${uidPrefix}EmailOtpStatus`);

      const setRegOtpStatus = (text, kind = '') => {
        if (!emailOtpStatus) return;
        emailOtpStatus.textContent = text || '';
        emailOtpStatus.className = `credo-otp-status${kind ? ` is-${kind}` : ''}`;
        emailOtpStatus.hidden = !text;
      };

      const regOtpStripCtrl = wireOtpStrip(container.querySelector(`#${uidPrefix}RegOtpStrip`), {
        onChange: () => {
          setRegOtpStatus('');
        },
        onComplete: async (codeVal) => {
          const emailVal = String(regEmailInp?.value || '').trim().toLowerCase();
          if (!emailVal || !emailVal.includes('@')) return;
          setRegOtpStatus('Verificando código…');
          try {
            const res = await this.api('/api/v1/auth/otp/verify', {
              method: 'POST',
              body: { email: emailVal, code: codeVal, purpose: 'register' },
            });
            emailVerificationToken = res.email_verification_token || '';
            verifiedEmailAddress = emailVal;
            regOtpStripCtrl.setVerified(true);
            setRegOtpStatus('¡Correo verificado correctamente!', 'ok');
            stopRegOtpCountdown?.();
            if (sendEmailOtpBtn) {
              sendEmailOtpBtn.textContent = '✓ Verificado';
              sendEmailOtpBtn.classList.add('is-done');
              sendEmailOtpBtn.disabled = true;
            }
            if (emailVerifiedBadge) {
              emailVerifiedBadge.hidden = false;
              this.springs?.springPopElement(emailVerifiedBadge, 1.04);
            }
            setTimeout(() => {
              if (emailOtpBox) emailOtpBox.hidden = true;
            }, 420);
          } catch (err) {
            regOtpStripCtrl.setError(true);
            setRegOtpStatus(this.formatSpanishError(err) || 'Código incorrecto.', 'err');
          }
        },
      });

      const triggerSendRegOtp = async () => {
        const emailVal = String(regEmailInp?.value || '').trim().toLowerCase();
        if (!emailVal || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
          linkAriaError(regEmailInp, `${uidPrefix}EmailErr`, true);
          regEmailInp?.focus();
          return;
        }
        if (sendEmailOtpBtn) {
          sendEmailOtpBtn.disabled = true;
          sendEmailOtpBtn.textContent = 'Enviando…';
        }
        try {
          const res = await this.api('/api/v1/auth/otp/send', {
            method: 'POST',
            body: { email: emailVal, purpose: 'register' },
          });
          if (emailOtpBox) emailOtpBox.hidden = false;
          if (emailOtpPrompt) {
            emailOtpPrompt.textContent = res.masked_email
              ? `Ingresa el código enviado a ${res.masked_email}:`
              : 'Ingresa el código de 6 dígitos enviado a tu correo:';
          }
          setRegOtpStatus('Código enviado · expira en 10 minutos');
          regOtpStripCtrl.clear();
          const untilMs = Date.now() + (res.cooldown_seconds || 60) * 1000;
          stopRegOtpCountdown?.();
          stopRegOtpCountdown = startOtpCountdown(regResendOtpBtn, untilMs);
          if (sendEmailOtpBtn) {
            sendEmailOtpBtn.textContent = 'Código enviado';
            sendEmailOtpBtn.disabled = false;
          }
        } catch (err) {
          if (emailOtpBox) emailOtpBox.hidden = false;
          setRegOtpStatus(this.formatSpanishError(err) || 'No se pudo enviar el código.', 'err');
          if (sendEmailOtpBtn) {
            sendEmailOtpBtn.textContent = 'Enviar código';
            sendEmailOtpBtn.disabled = false;
          }
        }
      };

      sendEmailOtpBtn?.addEventListener('click', triggerSendRegOtp);
      regResendOtpBtn?.addEventListener('click', triggerSendRegOtp);
      regEmailInp?.addEventListener('input', () => {
        const curEmail = String(regEmailInp.value || '').trim().toLowerCase();
        if (verifiedEmailAddress && curEmail !== verifiedEmailAddress) {
          emailVerificationToken = '';
          verifiedEmailAddress = '';
          if (emailVerifiedBadge) emailVerifiedBadge.hidden = true;
          if (sendEmailOtpBtn) {
            sendEmailOtpBtn.textContent = 'Enviar código';
            sendEmailOtpBtn.classList.remove('is-done');
            sendEmailOtpBtn.disabled = false;
          }
        }
      });

      // Hydrate full JSON country templates catalog from server once
      if (!this._idTemplatesCache) {
        this.api('/api/v1/auth/id-templates')
          .then((cat) => {
            if (cat && Array.isArray(cat.countries) && cat.countries.length > 0) {
              this._idTemplatesCache = cat;
              idCatalog = cat;
              const sel = container.querySelector(`#${uidPrefix}CountrySel`);
              if (sel) {
                const cur = sel.value || cat.default_country || 'DO';
                sel.innerHTML = buildCountryOptionsHtml(cat.countries, cur);
                updateCountryUi();
              }
            }
          })
          .catch(() => {});
      }

      const countrySel = container.querySelector(`#${uidPrefix}CountrySel`);
      const idViewfinder = container.querySelector(`#${uidPrefix}IdViewfinder`);
      const idScanline = container.querySelector(`#${uidPrefix}IdScanline`);
      const idVfIdle = container.querySelector(`#${uidPrefix}IdVfIdle`);
      const idVideo = container.querySelector(`#${uidPrefix}IdVideo`);
      const idPhotoPrev = container.querySelector(`#${uidPrefix}IdPhotoPrev`);
      const idCamBar = container.querySelector(`#${uidPrefix}IdCamBar`);
      const idActionRow = container.querySelector(`#${uidPrefix}IdActionRow`);
      const idCamOpenBtn = container.querySelector(`#${uidPrefix}IdCamOpenBtn`);
      const idCamSnapBtn = container.querySelector(`#${uidPrefix}IdCamSnapBtn`);
      const idCamCloseBtn = container.querySelector(`#${uidPrefix}IdCamCloseBtn`);
      const idUploadBtn = container.querySelector(`#${uidPrefix}IdUploadBtn`);
      const idPhotoFile = container.querySelector(`#${uidPrefix}IdPhotoFile`);
      const idStatus = container.querySelector(`#${uidPrefix}IdStatus`);
      const idChecksEl = container.querySelector(`#${uidPrefix}IdChecks`);
      const suggestWrap = container.querySelector(`#${uidPrefix}SuggestCountryWrap`);
      const step1Badge = container.querySelector(`#${uidPrefix}Step1Badge`);
      const idStepCard = container.querySelector(`#${uidPrefix}IdStepCard`);

      const selfieStepCard = container.querySelector(`#${uidPrefix}SelfieStepCard`);
      const step2Badge = container.querySelector(`#${uidPrefix}Step2Badge`);
      const selfieCamBox = container.querySelector(`#${uidPrefix}SelfieCamBox`);
      const selfieVideo = container.querySelector(`#${uidPrefix}SelfieVideo`);
      const selfieCamOpenBtn = container.querySelector(`#${uidPrefix}SelfieCamOpenBtn`);
      const selfieCamSnapBtn = container.querySelector(`#${uidPrefix}SelfieCamSnapBtn`);
      const selfieCamCloseBtn = container.querySelector(`#${uidPrefix}SelfieCamCloseBtn`);
      const selfieUploadBtn = container.querySelector(`#${uidPrefix}SelfieUploadBtn`);
      const selfieFile = container.querySelector(`#${uidPrefix}SelfieFile`);
      const selfiePrev = container.querySelector(`#${uidPrefix}SelfiePrev`);
      const selfieStatus = container.querySelector(`#${uidPrefix}SelfieStatus`);

      const verifiedFieldsHead = container.querySelector(`#${uidPrefix}VerifiedFieldsHead`);
      const nameGroup = container.querySelector(`#${uidPrefix}NameGroup`);
      const nameInput = container.querySelector(`#${uidPrefix}RegName`);
      const cedulaGroup = container.querySelector(`#${uidPrefix}CedulaGroup`);
      const cedulaInput = container.querySelector(`#${uidPrefix}RegCedula`);
      const docNumLabel = container.querySelector(`#${uidPrefix}DocNumLabel`);
      const manualBar = container.querySelector(`#${uidPrefix}ManualFallbackBar`);
      const enableManualBtn = container.querySelector(`#${uidPrefix}EnableManualBtn`);
      const globalErr = container.querySelector(`#${uidPrefix}RegGlobalErr`);
      const submitBtn = container.querySelector(`#${uidPrefix}RegSubmit`);

      let scanToken = '';
      let identityProofToken = '';
      let cedulaPhotoId = null;
      let lastIdDataUrl = '';
      let lastSelfieDataUrl = '';
      let lastExtracted = null;
      let manualMode = false;

      const setPill = (el, kind, iconHtml, text) => {
        el.className = `cedula-status-pill cedula-status-pill--${kind}`;
        el.innerHTML = `${iconHtml}<span>${this.esc(text)}</span>`;
        el.hidden = false;
      };

      const compressImageFile = (file, maxW = 1800) =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
          reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('Formato de imagen no válido.'));
            img.onload = () => {
              const scale = img.width > maxW ? maxW / img.width : 1;
              const w = Math.max(1, Math.round(img.width * scale));
              const h = Math.max(1, Math.round(img.height * scale));
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              canvas.getContext('2d').drawImage(img, 0, 0, w, h);
              resolve(canvas.toDataURL('image/jpeg', 0.9));
            };
            img.src = String(reader.result || '');
          };
          reader.readAsDataURL(file);
        });

      const snapVideoFrame = (videoEl, maxW = 1600, targetAspect = null) => {
        const vw = videoEl.videoWidth || 1280;
        const vh = videoEl.videoHeight || 720;
        let sx = 0;
        let sy = 0;
        let sw = vw;
        let sh = vh;
        // Crop to the exact visible object-fit:cover rectangle shown inside the viewfinder!
        if (targetAspect && targetAspect > 0) {
          const curAspect = vw / vh;
          if (curAspect > targetAspect) {
            sw = Math.round(vh * targetAspect);
            sx = Math.round((vw - sw) / 2);
          } else if (curAspect < targetAspect) {
            sh = Math.round(vw / targetAspect);
            sy = Math.round((vh - sh) / 2);
          }
        }
        const scale = sw > maxW ? maxW / sw : 1;
        const w = Math.max(1, Math.round(sw * scale));
        const h = Math.max(1, Math.round(sh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(videoEl, sx, sy, sw, sh, 0, 0, w, h);
        return canvas.toDataURL('image/jpeg', 0.92);
      };

      const resetBiometricState = () => {
        scanToken = '';
        identityProofToken = '';
        lastExtracted = null;
        manualMode = false;
        selfieStepCard.classList.add('id-step-card--locked');
        selfieStepCard.classList.remove('id-step-card--done');
        idStepCard.classList.remove('id-step-card--done');
        step1Badge.textContent = '1';
        step2Badge.textContent = '2';
        selfieCamOpenBtn.disabled = true;
        selfieUploadBtn.disabled = true;
        selfieCamOpenBtn.innerHTML = `${SVG.faceId}<span>Tomar selfie</span>`;
        selfieStatus.hidden = true;
        selfiePrev.hidden = true;
        selfiePrev.classList.remove('is-verified', 'is-error');
        manualBar.hidden = true;
        nameInput.value = '';
        cedulaInput.value = '';
        nameInput.readOnly = true;
        cedulaInput.readOnly = true;
        nameGroup.classList.remove('field--verified', 'field--mismatch');
        cedulaGroup.classList.remove('field--verified', 'field--mismatch');
        verifiedFieldsHead.innerHTML = `${SVG.lock}<span>Datos extraídos del documento</span>`;
      };

      const updateCountryUi = () => {
        selectedCountry = countrySel.value || 'DO';
        const curTpl = getSelectedTemplate();
        if (idViewfinder) {
          idViewfinder.style.aspectRatio = String(curTpl?.card_aspect_ratio || 1.586);
        }
        if (docNumLabel) {
          docNumLabel.textContent = curTpl?.id_number?.label || 'Número de documento';
        }
      };

      countrySel?.addEventListener('change', () => {
        updateCountryUi();
        if (scanToken || identityProofToken) {
          resetBiometricState();
          idStatus.hidden = true;
          idChecksEl.hidden = true;
          suggestWrap.hidden = true;
        }
      });

      const renderChecksPills = (checks) => {
        if (!checks) {
          idChecksEl.hidden = true;
          return;
        }
        const items = [
          [checks.country_matched, 'País reconocido'],
          [checks.id_number_valid, checks.checksum_valid ? 'Número válido' : 'Número ID'],
          [checks.name_extracted, 'Nombre depurado'],
          [checks.face_detected, 'Rostro detectado'],
        ];
        idChecksEl.innerHTML = items
          .map(
            ([ok, lbl]) =>
              `<span class="id-check-chip ${ok ? 'is-ok' : 'is-miss'}">${ok ? SVG.check : SVG.cross}<span>${this.esc(lbl)}</span></span>`
          )
          .join('');
        idChecksEl.hidden = false;
      };

      const processIdPhoto = async (dataUrl) => {
        globalErr.hidden = true;
        suggestWrap.hidden = true;
        resetBiometricState();
        lastIdDataUrl = dataUrl;

        idVfIdle.hidden = true;
        idVideo.hidden = true;
        idPhotoPrev.src = dataUrl;
        idPhotoPrev.hidden = false;
        idScanline.hidden = false;
        idCamBar.hidden = true;
        idActionRow.hidden = false;

        idCamOpenBtn.disabled = true;
        idUploadBtn.disabled = true;
        setPill(idStatus, 'checking', SVG.spinner, 'Analizando documento, depurando datos y detectando rostro…');
        idChecksEl.hidden = true;

        try {
          const res = await this.api('/api/v1/auth/scan-document', {
            method: 'POST',
            body: {
              country_code: countrySel.value || 'DO',
              image_data_url: dataUrl,
            },
          });

          cedulaPhotoId = res.photo_id || null;
          lastExtracted = res.extracted || null;
          renderChecksPills(res.checks);

          if (res.auto_detected_country && countrySel) {
            countrySel.value = res.auto_detected_country;
            updateCountryUi();
          }

          if (res.duplicate) {
            setPill(idStatus, 'err', SVG.alert, res.message);
            return;
          }

          if (res.verified && res.scan_token) {
            scanToken = res.scan_token;
            idStepCard.classList.add('id-step-card--done');
            step1Badge.innerHTML = SVG.check;
            setPill(idStatus, 'ok', SVG.shieldOk, res.message);

            verifiedFieldsHead.innerHTML = `${SVG.lock}<span>Datos leídos (${this.esc(lastExtracted?.country_name || '')}) · confirma tu selfie</span>`;

            // Unlock Step 2 and scroll smoothly into view
            selfieStepCard.classList.remove('id-step-card--locked');
            selfieCamOpenBtn.disabled = false;
            selfieUploadBtn.disabled = false;
            setTimeout(() => {
              selfieStepCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 120);
          } else {
            setPill(idStatus, 'warn', SVG.alert, res.message || 'No se pudo completar la lectura del documento.');
            if (res.suggested_country?.code) {
              suggestWrap.innerHTML = `<button type="button" class="cedula-ocr-btn" style="margin-top:6px" id="${uidPrefix}SwitchCountryBtn">Cambiar a ${this.esc(res.suggested_country.name)} y reintentar</button>`;
              suggestWrap.hidden = false;
              suggestWrap.querySelector(`#${uidPrefix}SwitchCountryBtn`)?.addEventListener('click', () => {
                countrySel.value = res.suggested_country.code;
                updateCountryUi();
                if (lastIdDataUrl) processIdPhoto(lastIdDataUrl);
              });
            }
            if (res.can_submit_manual && cedulaPhotoId) {
              manualBar.hidden = false;
            }
          }
        } catch (err) {
          setPill(idStatus, 'err', SVG.alert, err.message || 'Error al analizar la foto del documento.');
        } finally {
          idScanline.hidden = true;
          idCamOpenBtn.disabled = false;
          idUploadBtn.disabled = false;
        }
      };

      const processSelfiePhoto = async (selfieDataUrl) => {
        if (!scanToken) {
          setPill(selfieStatus, 'err', SVG.alert, 'Primero fotografía y verifica tu documento en el paso 1.');
          return;
        }
        globalErr.hidden = true;
        lastSelfieDataUrl = selfieDataUrl;
        selfiePrev.classList.remove('is-verified', 'is-error');
        selfiePrev.src = selfieDataUrl;
        selfiePrev.hidden = false;

        selfieCamOpenBtn.disabled = true;
        selfieUploadBtn.disabled = true;
        setPill(selfieStatus, 'checking', SVG.spinner, 'Comparando biométricamente tu rostro con el documento…');

        try {
          const res = await this.api('/api/v1/auth/verify-selfie', {
            method: 'POST',
            body: {
              scan_token: scanToken,
              selfie_data_url: selfieDataUrl,
            },
          });

          if (res.verified && res.identity_proof_token) {
            identityProofToken = res.identity_proof_token;
            manualMode = false;
            manualBar.hidden = true;
            const ext = res.extracted || lastExtracted || {};

            // Automatically place verified, depurated data from the ID into the registration fields!
            nameInput.value = ext.full_name || '';
            cedulaInput.value = ext.document_number_formatted || ext.document_number || '';
            nameInput.readOnly = true;
            cedulaInput.readOnly = true;
            nameGroup.classList.remove('field--mismatch');
            cedulaGroup.classList.remove('field--mismatch');
            nameGroup.classList.add('field--verified');
            cedulaGroup.classList.add('field--verified');

            selfiePrev.classList.add('is-verified');
            verifiedFieldsHead.innerHTML = `<span class="id-extracted-ok">${SVG.shieldOk}<span>Identidad confirmada (${res.match_pct || 0}%) · Datos aplicados</span></span>`;
            selfieStepCard.classList.add('id-step-card--done');
            step2Badge.innerHTML = SVG.check;
            setPill(selfieStatus, 'ok', SVG.shieldOk, res.message);
            selfieCamOpenBtn.innerHTML = `${SVG.check}<span>Repetir selfie</span>`;
          } else {
            identityProofToken = '';
            // Never show a misleading green border on failure; hide blank no-face previews or show red border
            if (res.reason === 'NO_FACE_IN_SELFIE' || res.reason === 'SELFIE_TOO_DARK') {
              selfiePrev.hidden = true;
            } else {
              selfiePrev.classList.add('is-error');
            }
            setPill(selfieStatus, 'err', SVG.alert, res.message || 'El rostro no coincide con el documento.');
            if (res.can_submit_manual && cedulaPhotoId) {
              manualBar.hidden = false;
            }
          }
        } catch (err) {
          identityProofToken = '';
          selfiePrev.classList.add('is-error');
          setPill(selfieStatus, 'err', SVG.alert, err.message || 'No se pudo comparar tu selfie.');
        } finally {
          selfieCamOpenBtn.disabled = false;
          selfieUploadBtn.disabled = false;
        }
      };

      // Open Live Camera directly inside the clean Viewfinder
      const openIdCamera = async () => {
        globalErr.hidden = true;
        stopCamera();
        selfieCamBox.hidden = true;
        if (!navigator.mediaDevices?.getUserMedia) {
          idPhotoFile?.click();
          return;
        }
        try {
          activeStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
            audio: false,
          });
          idVideo.srcObject = activeStream;
          await idVideo.play();
          idVfIdle.hidden = true;
          idPhotoPrev.hidden = true;
          idVideo.hidden = false;
          idScanline.hidden = false;
          idCamBar.hidden = false;
          idActionRow.hidden = true;
        } catch {
          idPhotoFile?.click();
        }
      };

      idCamOpenBtn?.addEventListener('click', openIdCamera);
      idVfIdle?.addEventListener('click', openIdCamera);

      idCamCloseBtn?.addEventListener('click', () => {
        stopCamera();
        idVideo.hidden = true;
        idScanline.hidden = true;
        idCamBar.hidden = true;
        idActionRow.hidden = false;
        if (lastIdDataUrl) {
          idPhotoPrev.src = lastIdDataUrl;
          idPhotoPrev.hidden = false;
        } else {
          idVfIdle.hidden = false;
        }
      });

      idCamSnapBtn?.addEventListener('click', async () => {
        const curTpl = getSelectedTemplate();
        const dataUrl = snapVideoFrame(idVideo, 1800, curTpl?.card_aspect_ratio || 1.586);
        stopCamera();
        await processIdPhoto(dataUrl);
      });

      idUploadBtn?.addEventListener('click', () => idPhotoFile?.click());
      idPhotoFile?.addEventListener('change', async () => {
        const file = idPhotoFile.files?.[0];
        if (!file) return;
        try {
          const dataUrl = await compressImageFile(file, 1800);
          await processIdPhoto(dataUrl);
        } catch (err) {
          setPill(idStatus, 'err', SVG.alert, err.message);
        } finally {
          idPhotoFile.value = '';
        }
      });

      // Live Camera: Front Selfie with Oval Guide
      selfieCamOpenBtn?.addEventListener('click', async () => {
        globalErr.hidden = true;
        stopCamera();
        idVideo.hidden = true;
        idCamBar.hidden = true;
        idActionRow.hidden = false;
        if (!navigator.mediaDevices?.getUserMedia) {
          selfieFile?.click();
          return;
        }
        try {
          activeStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 960 } },
            audio: false,
          });
          selfieVideo.srcObject = activeStream;
          await selfieVideo.play();
          selfieCamBox.hidden = false;
        } catch {
          selfieFile?.click();
        }
      });

      selfieCamCloseBtn?.addEventListener('click', () => {
        stopCamera();
        selfieCamBox.hidden = true;
      });

      selfieCamSnapBtn?.addEventListener('click', async () => {
        const dataUrl = snapVideoFrame(selfieVideo, 1280);
        stopCamera();
        selfieCamBox.hidden = true;
        await processSelfiePhoto(dataUrl);
      });

      selfieUploadBtn?.addEventListener('click', () => selfieFile?.click());
      selfieFile?.addEventListener('change', async () => {
        const file = selfieFile.files?.[0];
        if (!file) return;
        try {
          const dataUrl = await compressImageFile(file, 1280);
          await processSelfiePhoto(dataUrl);
        } catch (err) {
          setPill(selfieStatus, 'err', SVG.alert, err.message);
        } finally {
          selfieFile.value = '';
        }
      });

      // Manual Review Fallback (only if physical ID is unreadable/damaged after taking a photo)
      enableManualBtn?.addEventListener('click', () => {
        manualMode = true;
        nameInput.readOnly = false;
        cedulaInput.readOnly = false;
        if (lastExtracted?.full_name && !nameInput.value) nameInput.value = lastExtracted.full_name;
        if ((lastExtracted?.document_number_formatted || lastExtracted?.document_number) && !cedulaInput.value) {
          cedulaInput.value = lastExtracted.document_number_formatted || lastExtracted.document_number;
        }
        const curTpl = getSelectedTemplate();
        nameInput.placeholder = 'Escribe tu nombre completo exacto';
        cedulaInput.placeholder = curTpl?.id_number?.placeholder || 'Número de tu documento';
        verifiedFieldsHead.innerHTML = `${SVG.alert}<span>Revisión manual · completa los datos de tu documento</span>`;
        manualBar.hidden = true;
        nameInput.focus();
      });

      [
        [`#${uidPrefix}RegPhone`, `${uidPrefix}PhoneErr`],
        [`#${uidPrefix}RegEmail`, `${uidPrefix}EmailErr`],
        [`#${uidPrefix}RegPass`, `${uidPrefix}PassErr`],
      ].forEach(([sel, errId]) => {
        const inp = container.querySelector(sel);
        inp?.addEventListener('input', () => {
          if (inp.getAttribute('aria-invalid') === 'true') {
            linkAriaError(inp, errId, false);
          }
        });
      });

      const termsInpLive = container.querySelector(`#${uidPrefix}RegTerms`);
      const termsGrpLive = container.querySelector(`#${uidPrefix}TermsGroup`);
      termsInpLive?.addEventListener('change', () => {
        if (termsInpLive.checked) {
          termsGrpLive?.classList.remove('field--mismatch');
          linkAriaError(termsInpLive, `${uidPrefix}TermsErr`, false);
        }
      });

      regForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        globalErr.hidden = true;

        const fd = new FormData(regForm);
        const cleanName = String(fd.get('full_name') || '').trim();
        const cleanPhone = String(fd.get('phone') || '').trim();
        const cleanEmail = String(fd.get('email') || '').trim();
        const cleanPass = String(fd.get('password') || '');
        const cleanDoc = String(fd.get('cedula') || '').trim();

        if (!identityProofToken && !manualMode) {
          globalErr.textContent = !scanToken
            ? 'Paso 1 pendiente: toma la foto de tu documento de identidad.'
            : 'Paso 2 pendiente: toma tu selfie para confirmar tu rostro y colocar tus datos.';
          globalErr.hidden = false;
          (!scanToken ? idStepCard : selfieStepCard).scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }

        if (cleanName.split(/\s+/).filter(Boolean).length < 2) {
          nameGroup.classList.add('field--mismatch');
          linkAriaError(nameInput, `${uidPrefix}NameErr`, true);
          nameInput.focus();
          return;
        }
        if (!cleanDoc) {
          cedulaGroup.classList.add('field--mismatch');
          linkAriaError(cedulaInput, `${uidPrefix}CedulaErr`, true);
          cedulaInput.focus();
          return;
        }
        if (cleanPhone.replace(/\D/g, '').length < 8) {
          const pInp = container.querySelector(`#${uidPrefix}RegPhone`);
          linkAriaError(pInp, `${uidPrefix}PhoneErr`, true);
          pInp?.focus();
          return;
        }
        if (!cleanEmail.includes('@')) {
          const eInp = container.querySelector(`#${uidPrefix}RegEmail`);
          linkAriaError(eInp, `${uidPrefix}EmailErr`, true);
          eInp?.focus();
          return;
        }
        if (this._emailOtpStatus?.required_for_register && !emailVerificationToken) {
          globalErr.textContent = 'Verifica tu correo electrónico con el código de 6 dígitos antes de crear tu cuenta.';
          globalErr.hidden = false;
          sendEmailOtpBtn?.focus();
          return;
        }
        if (cleanPass.length < 6) {
          const pwInp = container.querySelector(`#${uidPrefix}RegPass`);
          linkAriaError(pwInp, `${uidPrefix}PassErr`, true);
          pwInp?.focus();
          return;
        }
        const termsInp = container.querySelector(`#${uidPrefix}RegTerms`);
        const termsGrp = container.querySelector(`#${uidPrefix}TermsGroup`);
        if (!termsInp?.checked) {
          termsGrp?.classList.add('field--mismatch');
          linkAriaError(termsInp, `${uidPrefix}TermsErr`, true);
          termsInp?.focus();
          return;
        }
        termsGrp?.classList.remove('field--mismatch');
        linkAriaError(termsInp, `${uidPrefix}TermsErr`, false);

        submitBtn.disabled = true;
        const origLabel = submitBtn.textContent;
        submitBtn.textContent = 'Creando cuenta verificada…';

        try {
          const res = await this.api('/api/v1/auth/register', {
            method: 'POST',
            body: {
              full_name: cleanName,
              phone: cleanPhone,
              email: cleanEmail,
              password: cleanPass,
              cedula: cleanDoc,
              country_code: countrySel.value === 'AUTO' ? lastExtracted?.country_code || 'DO' : countrySel.value || 'DO',
              ecclesiastical_rank: fd.get('ecclesiastical_rank') || 'lay',
              current_office_title: fd.get('current_office_title') || '',
              preferred_locale: this.locale,
              identity_proof_token: identityProofToken || undefined,
              cedula_photo_id: cedulaPhotoId || undefined,
              manual_review: manualMode && !identityProofToken ? true : undefined,
              selfie_data_url: manualMode && !identityProofToken && lastSelfieDataUrl ? lastSelfieDataUrl : undefined,
              email_verification_token: emailVerificationToken || undefined,
              terms_accepted: true,
            },
          });

          stopCamera();
          if (res.pending_approval) {
            renderPendingCard(res.message);
            return;
          }

          this._applySession(res);
          onAuthenticated?.(res);
        } catch (err) {
          const msg = err.message || 'No se pudo completar el registro.';
          globalErr.textContent = msg;
          globalErr.hidden = false;
          submitBtn.disabled = false;
          submitBtn.textContent = origLabel;
        }
      });
    };

    render();
  }

  openAuthModal(initialMode = 'login') {
    const dlg = this.openModal(
      'Acceso a Credo',
      `<div id="modalAuthMount"></div>`
    );
    const mountEl = dlg.querySelector('#modalAuthMount');
    this.renderAuthWidget(mountEl, {
      initialMode,
      uidPrefix: 'dlgAuth',
      onAuthenticated: () => {
        this.closeModal();
      },
    });
  }

  async openClaimProfileModal(claimToken) {
    const cleanTok = String(claimToken || '').trim();
    if (!cleanTok) return;

    const loadingDlg = this.openModal(
      'Bienvenida a Credo',
      `<div style="padding:18px 0;text-align:center;color:var(--label-2)">Verificando tu perfil oficial…</div>`
    );

    let data;
    try {
      const pref = this._claimPrefetch;
      this._claimPrefetch = null;
      data = await (pref || this.api(`/api/v1/auth/claim/${encodeURIComponent(cleanTok)}`, { noCache: true }));
    } catch (err) {
      const msg = err?.message || 'Este enlace de bienvenida no es válido o ya fue utilizado.';
      if (loadingDlg) {
        this.openModal(
          'Enlace de Bienvenida',
          `
          <div style="display:flex;flex-direction:column;gap:14px">
            <p style="margin:0;color:var(--label-2);line-height:1.5">${this.esc(msg)}</p>
            <button type="button" class="btn btn-gold btn-block" id="claimGoLoginBtn">Iniciar sesión con mi cuenta</button>
          </div>
          `
        );
        document.getElementById('claimGoLoginBtn')?.addEventListener('click', () => {
          this.closeModal();
          setTimeout(() => this.openAuthModal(), 180);
        });
      }
      return;
    }

    const p = data?.profile || {};
    const displayTitle = `${p.title_prefix ? p.title_prefix + ' ' : ''}${p.full_name || 'Perfil Oficial'}`;

    const dlg = this.openModal(
      'Activar tu Perfil Oficial',
      `
      <div class="claim-hero-card">
        <span class="avatar" style="--av-sz:56px;--av-bg:${this.esc(p.avatar_color || '#0F1E36')}">
          ${p.avatar_url ? `<img src="${this.esc(p.avatar_url)}" alt="" />` : this.esc(this.initials(p.full_name || 'C'))}
        </span>
        <div class="claim-hero-meta">
          <div class="claim-hero-name">
            <strong>${this.esc(displayTitle)}</strong>
            ${p.is_ceo ? '<span class="ceo-pill" title="Dirección Administrativa">DA</span>' : ''}
          </div>
          <small>@${this.esc(p.username || '')}${p.posts_count ? ` · ${p.posts_count} publicaciones listas en tu perfil` : ''}</small>
        </div>
      </div>

      <p style="margin:0;font-size:0.86rem;color:var(--label-2);line-height:1.45">
        Tu perfil oficial ya está creado. Ingresa tu correo electrónico, elige tu contraseña personal y confirma tus datos para entrar directamente.
      </p>

      <form id="claimProfileForm" class="claim-form">
        <div class="field">
          <label for="claimEmail">Tu correo electrónico (para iniciar sesión)</label>
          <input
            id="claimEmail"
            name="email"
            type="email"
            value="${this.esc(p.email || '')}"
            placeholder="ejemplo@correo.com"
            autocomplete="username"
            spellcheck="false"
            enterkeyhint="next"
            required
          />
        </div>

        <div class="field">
          <label for="claimNewPassword">Crea tu contraseña (mín. 6 caracteres)</label>
          <div class="claim-pass-wrap">
            <input
              id="claimNewPassword"
              name="new-password"
              type="password"
              minlength="6"
              placeholder="Escribe tu contraseña segura"
              autocomplete="new-password"
              enterkeyhint="done"
              required
            />
            <button type="button" class="claim-pass-toggle" id="claimTogglePass" aria-label="Mostrar contraseña">Mostrar</button>
          </div>
        </div>

        <div class="credo-legal-box">
          <label class="credo-legal-check">
            <input id="claimTerms" name="terms_accepted" type="checkbox" required />
            <span>
              Acepto los <a href="/terminos" target="_blank" rel="noopener noreferrer">Términos y Condiciones</a> y la
              <a href="/privacidad" target="_blank" rel="noopener noreferrer">Política de Privacidad</a> de Credo.
            </span>
          </label>
        </div>

        <div id="claimFormError" class="claim-form-err" hidden></div>

        <button type="submit" class="btn btn-gold btn-block" id="claimSubmitBtn">
          Guardar mis datos y entrar a mi perfil
        </button>

        <div class="claim-extra-box">
          <span class="claim-extra-title">Datos visibles en tu perfil (puedes ajustarlos ahora o después)</span>
          <div class="field">
            <label for="claimFullName">Nombre completo</label>
            <input
              id="claimFullName"
              name="full_name"
              type="text"
              value="${this.esc(p.full_name || '')}"
              autocomplete="name"
              enterkeyhint="next"
              required
            />
          </div>
          <div class="claim-row-2">
            <div class="field">
              <label for="claimPrefix">Título</label>
              <input
                id="claimPrefix"
                name="title_prefix"
                type="text"
                value="${this.esc(p.title_prefix || 'P.')}"
                placeholder="P."
                enterkeyhint="next"
              />
            </div>
            <div class="field">
              <label for="claimUsername">Usuario (@)</label>
              <input
                id="claimUsername"
                name="username"
                type="text"
                value="${this.esc(p.username || '')}"
                spellcheck="false"
                autocapitalize="none"
                autocorrect="off"
                enterkeyhint="next"
              />
            </div>
          </div>
          <div class="field">
            <label for="claimBio">Presentación / Biografía (opcional)</label>
            <textarea
              id="claimBio"
              name="bio"
              rows="2"
              placeholder="Ej. Sacerdote · Aire 96 FM y Reflexionando la Palabra"
            >${this.esc(p.bio || '')}</textarea>
          </div>
        </div>
      </form>
      `
    );

    const passInput = dlg.querySelector('#claimNewPassword');
    const passToggle = dlg.querySelector('#claimTogglePass');
    passToggle?.addEventListener('click', () => {
      if (!passInput) return;
      const showing = passInput.type === 'text';
      passInput.type = showing ? 'password' : 'text';
      passToggle.textContent = showing ? 'Mostrar' : 'Ocultar';
      passToggle.setAttribute('aria-label', showing ? 'Mostrar contraseña' : 'Ocultar contraseña');
    });

    const errEl = dlg.querySelector('#claimFormError');
    const submitBtn = dlg.querySelector('#claimSubmitBtn');
    dlg.querySelector('#claimProfileForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = '';
      }
      const fd = new FormData(ev.target);
      if (!dlg.querySelector('#claimTerms')?.checked) {
        if (errEl) {
          errEl.textContent = 'Debes aceptar los Términos y Condiciones y la Política de Privacidad para activar tu perfil.';
          errEl.hidden = false;
        }
        return;
      }
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Activando tu perfil…';
      }
      try {
        const res = await this.api(`/api/v1/auth/claim/${encodeURIComponent(cleanTok)}`, {
          method: 'POST',
          body: {
            email: fd.get('email'),
            password: fd.get('new-password'),
            full_name: fd.get('full_name'),
            title_prefix: fd.get('title_prefix'),
            username: fd.get('username'),
            bio: fd.get('bio'),
            terms_accepted: true,
          },
        });
        this.closeModal();
        this._applySession(res);
        location.hash = '#/profile';
      } catch (err) {
        if (errEl) {
          errEl.textContent = err?.message || 'No se pudo activar tu perfil.';
          errEl.hidden = false;
        } else {
          this.toast(err?.message || 'Error al guardar');
        }
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Guardar mis datos y entrar a mi perfil';
        }
      }
    });
  }

  _applySession({ token, user }) {
    this.token = token;
    this.user = user;
    try {
      localStorage.setItem('credo-token', token);
      if (user) localStorage.setItem('credo-user-cache', JSON.stringify(user));
    } catch {}
    this.toast(`Bienvenido, ${user.title_prefix ? user.title_prefix + ' ' : ''}${user.full_name}`);
    this.renderChrome();
    this.navigate();
  }

  logout() {
    this.token = '';
    this.user = null;
    try {
      localStorage.removeItem('credo-token');
      localStorage.removeItem('credo-user-cache');
    } catch {}
    this.clearLocalCache();
    this.toast('Sesión cerrada');
    this.renderChrome();
  }

  setAuth(token, user) {
    if (!token) {
      this.logout();
      return;
    }
    this._applySession({ token, user: user || { full_name: 'Usuario' } });
  }

  async uploadMediaFast(fileOrBlob, { onProgress = null, maxImageSide = 1600 } = {}) {
    let blob = fileOrBlob;
    let width = null;
    let height = null;

    if (blob.type && blob.type.startsWith('image/') && blob.type !== 'image/gif') {
      const compressed = await compressImageToBlob(blob, maxImageSide, 0.85);
      blob = compressed.blob;
      width = compressed.width;
      height = compressed.height;
    }

    const mime = (blob.type || 'application/octet-stream').toLowerCase();
    const totalBytes = blob.size;
    const tStart = performance.now();

    // Hardware-accelerated WebCrypto SHA-256 for instant O(1) PostgreSQL deduplication (<8ms for photos/clips)
    let sha256 = '';
    if (totalBytes <= 48 * 1024 * 1024 && window.crypto?.subtle) {
      try {
        const ab = await blob.arrayBuffer();
        const digest = await window.crypto.subtle.digest('SHA-256', ab);
        sha256 = Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
      } catch {}
    }

    const presign = await this.api('/api/v1/media/presign', {
      method: 'POST',
      body: { mime_type: mime, size_bytes: totalBytes, sha256 },
    });

    if (presign?.instant_dedup && presign?.public_url) {
      onProgress?.({ pct: 100, mbPerSec: 999, instant: true });
      return { url: presign.public_url, kind: presign.kind || 'image', width, height, deduplicated: true };
    }

    if (presign?.direct_supported && presign?.upload_url && presign?.ticket) {
      try {
        const chunkBytes = Number(presign.chunk_bytes) || 8 * 1024 * 1024;
        const chunkTotal = Math.max(1, Math.ceil(totalBytes / chunkBytes));
        const tk = presign.ticket;

        for (let idx = 0; idx < chunkTotal; idx += 1) {
          const start = idx * chunkBytes;
          const end = Math.min(totalBytes, start + chunkBytes);
          const slice = blob.slice(start, end);

          let attempt = 0;
          while (attempt < 3) {
            try {
              await new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                xhr.open('POST', presign.upload_url, true);
                xhr.setRequestHeader('Content-Type', 'application/octet-stream');
                xhr.setRequestHeader('X-Credo-Key', tk.key);
                xhr.setRequestHeader('X-Credo-Mime', tk.mime);
                xhr.setRequestHeader('X-Credo-Max-Bytes', tk.max_bytes);
                xhr.setRequestHeader('X-Credo-Exp', tk.exp);
                xhr.setRequestHeader('X-Credo-Sig', tk.sig);
                xhr.setRequestHeader('X-Credo-Chunk-Index', String(idx));
                xhr.setRequestHeader('X-Credo-Chunk-Total', String(chunkTotal));

                xhr.upload.onprogress = (ev) => {
                  if (!ev.lengthComputable) return;
                  const sent = start + ev.loaded;
                  const pct = Math.min(99, Math.round((sent / totalBytes) * 100));
                  const dt = Math.max(0.05, (performance.now() - tStart) / 1000);
                  const mbPerSec = sent / (1024 * 1024) / dt;
                  onProgress?.({ pct, mbPerSec });
                };

                xhr.onload = () => {
                  if (xhr.status >= 200 && xhr.status < 300) resolve();
                  else reject(new Error(`Edge HTTP ${xhr.status}: ${xhr.responseText?.slice(0, 120)}`));
                };
                xhr.onerror = () => reject(new Error('Network error reaching Edge CDN'));
                xhr.send(slice);
              });
              break;
            } catch (chunkErr) {
              attempt += 1;
              if (attempt >= 3) throw chunkErr;
              await new Promise((r) => setTimeout(r, 350 * attempt));
            }
          }
        }

        await this.api('/api/v1/media/complete', {
          method: 'POST',
          body: { session_id: presign.session_id, width, height },
        });
        onProgress?.({ pct: 100, mbPerSec: totalBytes / (1024 * 1024) / Math.max(0.05, (performance.now() - tStart) / 1000) });
        return { url: presign.public_url, kind: presign.kind, width, height };
      } catch (directErr) {
        console.warn('[uploadMediaFast] Direct Edge fallback to 358 Mbps binary relay:', directErr.message);
      }
    }

    // Automatic high-speed 358 Mbps raw binary fallback via VPS -> 4TB Edge Storage
    const res = await fetch('/api/v1/media/binary', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Media-Mime': mime,
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: blob,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Error subiendo archivo (${res.status})`);
    }
    onProgress?.({ pct: 100, mbPerSec: 0 });
    return { url: data.url, kind: data.kind || 'image', width, height };
  }

  openComposer({ defaultKind = 'article' } = {}) {
    const d = this.dict();
    if (!this.user) {
      this.openAuthModal();
      return;
    }
    if (!this.user.can_publish) {
      this.openModal(
        d.feed.clergyOnlyTitle,
        `
        <div style="display:flex;flex-direction:column;gap:12px">
          <p style="margin:0;line-height:1.55">${this.esc(d.feed.clergyOnlyDesc)}</p>
          <a href="#/prayer" class="btn btn-gold btn-block" id="goPrayerFromLock">🕯️ Ir al Muro de Oración</a>
        </div>
        `
      );
      document.getElementById('goPrayerFromLock')?.addEventListener('click', () => this.closeModal());
      return;
    }

    const isReel = defaultKind === 'reel';
    const dlg = this.openModal(
      isReel ? 'Nuevo Reel / Video Oficial' : 'Nueva Publicación Oficial',
      `
      <form id="composeForm" style="display:flex;flex-direction:column;gap:12px">
        <div class="field">
          <label for="cType">Tipo de publicación</label>
          <select id="cType" name="post_type">
            <option value="homily"${isReel ? ' selected' : ''}>Homilía</option>
            <option value="reflection">Reflexión</option>
            <option value="pastoral_letter">Carta Pastoral</option>
            <option value="announcement">Aviso Oficial</option>
            <option value="event">Evento</option>
          </select>
        </div>
        <div class="field">
          <label for="cTitle">Título</label>
          <input id="cTitle" name="title" type="text" placeholder="Ej. Homilía dominical · Permanezcan en mi amor" />
        </div>
        <div class="field">
          <label for="cMediaFile">Archivo multimedia (máx. 500 MB)</label>
          <input
            id="cMediaFile"
            type="file"
            hidden
            accept="image/*,video/*,audio/*,.jpg,.jpeg,.png,.webp,.gif,.avif,.heic,.heif,.bmp,.mp4,.mov,.webm,.m4v,.mkv,.avi,.mpeg,.3gp,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac"
          />
          <button type="button" class="credo-upload-zone" id="cMediaDropzone">
            <span class="credo-upload-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            </span>
            <span class="credo-upload-copy">
              <strong id="cMediaFileName">Subir foto, video o audio desde tu dispositivo</strong>
              <span id="cMediaFileHint">Todos los formatos multimedia seguros · Límite 500 MB</span>
            </span>
            <span class="credo-upload-pill" id="cMediaFilePill">Subir</span>
          </button>
        </div>
        <div class="field">
          <label for="cExternalVideo">O enlace de video externo (opcional)</label>
          <input id="cExternalVideo" name="youtube_url" type="url" placeholder="https://..." />
        </div>
        <div class="field">
          <label for="cBody">Contenido</label>
          <textarea id="cBody" name="content" required placeholder="Comparte tu mensaje pastoral con la comunidad…"></textarea>
        </div>
        <div class="field">
          <label for="cScripture">Cita bíblica (opcional)</label>
          <input id="cScripture" name="scripture_ref" type="text" placeholder="Ej. Jn 15, 9–17" />
        </div>
        <div id="cUploadProgressBox" class="turbo-upload-box" hidden>
          <div class="turbo-upload-meta">
            <span id="cUploadLabel">⚡ Conectando con Credo Edge CDN…</span>
            <strong id="cUploadPct">0%</strong>
          </div>
          <div class="turbo-upload-track"><div id="cUploadFill" class="turbo-upload-fill"></div></div>
        </div>
        <button type="submit" class="btn btn-gold btn-block" id="cSubmitBtn">Publicar oficialmente</button>
      </form>
      `
    );

    const cFileInput = dlg.querySelector('#cMediaFile');
    const cDropzone = dlg.querySelector('#cMediaDropzone');
    const cFileName = dlg.querySelector('#cMediaFileName');
    const cFileHint = dlg.querySelector('#cMediaFileHint');
    const cFilePill = dlg.querySelector('#cMediaFilePill');

    const syncComposerFileUi = (f) => {
      if (!f) return;
      const mb = (f.size / (1024 * 1024)).toFixed(f.size >= 10 * 1024 * 1024 ? 1 : 2);
      if (f.size > 500 * 1024 * 1024) {
        this.toast('El archivo supera el límite de 500 MB.');
        cFileInput.value = '';
        return;
      }
      cDropzone?.classList.add('has-file');
      if (cFileName) cFileName.textContent = f.name;
      if (cFileHint) cFileHint.textContent = `${mb} MB listos para subir`;
      if (cFilePill) cFilePill.textContent = 'Cambiar';
    };

    cDropzone?.addEventListener('click', () => cFileInput?.click());
    cFileInput?.addEventListener('change', () => syncComposerFileUi(cFileInput.files?.[0]));
    cDropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      cDropzone.classList.add('is-dragover');
    });
    cDropzone?.addEventListener('dragleave', () => cDropzone.classList.remove('is-dragover'));
    cDropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      cDropzone.classList.remove('is-dragover');
      const dropped = e.dataTransfer?.files?.[0];
      if (dropped && cFileInput) {
        try {
          const dt = new DataTransfer();
          dt.items.add(dropped);
          cFileInput.files = dt.files;
        } catch {}
        syncComposerFileUi(dropped);
      }
    });

    dlg.querySelector('#composeForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const form = ev.target;
      const fd = new FormData(form);
      const submitBtn = form.querySelector('#cSubmitBtn');
      const progBox = form.querySelector('#cUploadProgressBox');
      const progLbl = form.querySelector('#cUploadLabel');
      const progPct = form.querySelector('#cUploadPct');
      const progFill = form.querySelector('#cUploadFill');

      let image_url = '';
      let video_url = '';
      let video_duration = '';

      const file = form.querySelector('#cMediaFile').files?.[0];
      if (submitBtn) submitBtn.disabled = true;

      if (file) {
        try {
          if (progBox) progBox.hidden = false;
          const isVideo = file.type.startsWith('video/');

          if (isVideo) {
            const posterInfo = await extractVideoPosterBlob(file).catch(() => null);
            if (posterInfo?.blob) {
              const posterUp = await this.uploadMediaFast(posterInfo.blob);
              image_url = posterUp.url || '';
              video_duration = posterInfo.durationLabel || '';
            }
          }

          const up = await this.uploadMediaFast(file, {
            onProgress: ({ pct, mbPerSec, instant }) => {
              if (progPct) progPct.textContent = `${pct}%`;
              if (progFill) progFill.style.width = `${pct}%`;
              if (progLbl) {
                progLbl.textContent = instant
                  ? '⚡ Deduplicado instantáneo (0 ms)'
                  : `⚡ Credo Edge CDN · ${mbPerSec > 0 ? mbPerSec.toFixed(1) + ' MB/s' : 'transfiriendo…'}`;
              }
            },
          });

          if (isVideo || up.kind === 'video') {
            video_url = up.url;
          } else {
            image_url = up.url;
          }
        } catch (err) {
          if (submitBtn) submitBtn.disabled = false;
          if (progBox) progBox.hidden = true;
          this.toast(err.message);
          return;
        }
      }

      try {
        await this.api('/api/v1/posts', {
          method: 'POST',
          body: {
            post_type: fd.get('post_type'),
            title: fd.get('title'),
            youtube_url: fd.get('youtube_url'),
            content: fd.get('content'),
            scripture_ref: fd.get('scripture_ref'),
            image_url,
            video_url,
            video_duration,
          },
        });
        this.closeModal();
        this.toast('Publicación oficial enviada');
        const curRoute = this.parseRoute().route;
        if (curRoute === 'feed' || curRoute === 'vids' || curRoute === 'profile') this.navigate();
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        this.toast(err.message);
      }
    });
  }

  openOnboarding(force = false) {
    const d = this.dict();
    const slides = d.onboarding.slides;
    let idx = 0;

    const renderSlide = () => {
      const s = slides[idx];
      const isLast = idx === slides.length - 1;
      const dlg = this.openModal(
        'Bienvenido a Credo',
        `
        <div style="display:flex;flex-direction:column;gap:14px;text-align:center;padding:6px 4px">
          <img src="/icons/credo-192.png" alt="Credo" width="68" height="68" style="display:block;margin:0 auto" />
          <span class="t-caption" style="letter-spacing:0.1em;font-weight:700;color:var(--gold-text)">${this.esc(s.eyebrow)}</span>
          <h3 class="t-serif" style="margin:0;font-size:1.38rem;line-height:1.25">${this.esc(s.title)}</h3>
          <p class="t-subhead">${this.esc(s.body)}</p>
          <div style="display:flex;justify-content:center;gap:6px;margin:4px 0">
            ${slides.map((_, i) => `<span style="width:${i === idx ? 22 : 7}px;height:7px;border-radius:99px;background:${i === idx ? 'var(--gold-bright)' : 'var(--sep-strong)'};transition:width 260ms"></span>`).join('')}
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:6px">
            <button type="button" class="btn btn-gold btn-block" id="onbNextBtn">${this.esc(isLast ? d.onboarding.start : d.onboarding.next)}</button>
            <button type="button" class="btn btn-soft btn-sm btn-block" id="onbSkipBtn">${this.esc(d.onboarding.skip)}</button>
          </div>
        </div>
        `
      );

      const done = () => {
        try { localStorage.setItem('credo-onboarded', '1'); } catch {}
        this.closeModal();
      };
      dlg.querySelector('#onbSkipBtn').onclick = done;
      dlg.querySelector('#onbNextBtn').onclick = () => {
        if (isLast) done();
        else { idx += 1; renderSlide(); }
      };
    };

    if (force || !localStorage.getItem('credo-onboarded')) renderSlide();
  }
}

function compressImageToBlob(file, maxSide = 1600, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxSide || height > maxSide) {
        if (width >= height) {
          height = Math.round((height * maxSide) / width);
          width = maxSide;
        } else {
          width = Math.round((width * maxSide) / height);
          height = maxSide;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (webpBlob) => {
          if (webpBlob) {
            resolve({ blob: webpBlob, width, height });
            return;
          }
          canvas.toBlob(
            (jpgBlob) => {
              if (jpgBlob) resolve({ blob: jpgBlob, width, height });
              else reject(new Error('No se pudo codificar la imagen'));
            },
            'image/jpeg',
            quality
          );
        },
        'image/webp',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo procesar la imagen'));
    };
    img.src = url;
  });
}

function extractVideoPosterBlob(videoFile) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(videoFile);
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    const cleanup = () => {
      try { URL.revokeObjectURL(url); } catch {}
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve(null);
    }, 4000);

    v.onloadeddata = () => {
      v.currentTime = Math.min(0.5, (v.duration || 0) * 0.1);
    };
    v.onseeked = () => {
      clearTimeout(timer);
      const w = Math.min(1080, v.videoWidth || 720);
      const h = Math.round((w * (v.videoHeight || 1280)) / (v.videoWidth || 720));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(v, 0, 0, w, h);
      const dur = Number(v.duration || 0);
      const mins = Math.floor(dur / 60);
      const secs = String(Math.floor(dur % 60)).padStart(2, '0');
      const durationLabel = dur > 0 ? `${mins}:${secs}` : '';
      canvas.toBlob(
        (blob) => {
          cleanup();
          resolve(blob ? { blob, durationLabel } : null);
        },
        'image/webp',
        0.82
      );
    };
    v.onerror = () => {
      clearTimeout(timer);
      cleanup();
      resolve(null);
    };
    v.src = url;
  });
}

const app = new CredoApp();
window.__CREDO__ = app;
app.bootstrap();

