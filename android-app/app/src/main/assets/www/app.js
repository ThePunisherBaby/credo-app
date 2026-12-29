// app.js — Credo Apple-Grade Core Router, Persistent Player, Liquid Glass & On-Demand View Loader
// STRICTLY mounts ONLY the active route's ES module and DOM into #appView.

import { detectLocale, getDict } from './i18n.js?v=124';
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
} from './springs.mjs?v=124';
import { enhanceLiquidGlass } from './glass.js?v=23';
import { audioEngine } from './audio-engine.js?v=124';
import { createCredoOneController } from './credo-one-sheet.js?v=130';

const ICON_PLAY = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" style="margin-left:2px"><path d="M8 5v14l11-7z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>';
const ICON_GOOGLE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>';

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

const EVENT_PRODUCER_TAB = {
  id: 'organizer',
  hash: '#/eventos',
  icon: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/><path d="M8 14h4M8 17h2"/></svg>',
};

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
  const openGen = dialog._credoOpenGen || 0;
  // Begin smooth 3D background restore simultaneously as the sheet springs out
  syncSheetDepthState();
  try {
    await animateModalClose(dialog);
  } catch {}
  // Re-opened while the exit spring was running: keep the new sheet open
  if ((dialog._credoOpenGen || 0) !== openGen) return;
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

  safeUrl(raw, { allowHash = true, allowRelative = true, fallback = '' } = {}) {
    const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!s) return fallback;
    if (allowHash && /^#\/[A-Za-z0-9_/?=&.%-]*$/.test(s)) return s;
    if (allowRelative && s.startsWith('/') && !s.startsWith('//')) return s;
    try {
      const u = new URL(s);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
    } catch {}
    return fallback;
  }

  safeCssColor(raw, fallback = '#0F1E36') {
    const s = String(raw ?? '').trim();
    if (!s || s.length > 180) return fallback;
    if (/[;{}<>'"\\]|url\s*\(|expression\s*\(|@import|javascript:/i.test(s)) return fallback;
    if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return s;
    if (/^(?:rgb|rgba|hsl|hsla|linear-gradient|radial-gradient)\([a-z0-9#%,.\s+-]+\)$/i.test(s)) return s;
    if (/^var\(--[a-z0-9-]+\)$/i.test(s)) return s;
    return fallback;
  }

  initials(name) {
    const clean = String(name || 'C').replace(/[<>&"'`]/g, '').trim();
    const parts = clean.split(/\s+/).filter(Boolean);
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
        if (window.crypto?.randomUUID) {
          key = 'dev_' + window.crypto.randomUUID().replace(/-/g, '');
        } else if (window.crypto?.getRandomValues) {
          const buf = new Uint8Array(16);
          window.crypto.getRandomValues(buf);
          key = 'dev_' + Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
        } else {
          key = 'dev_' + Date.now().toString(36);
        }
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
    if (metaTheme) metaTheme.content = isDark ? '#0C0C0C' : '#FFFFFF';
    try { window.CredoNative?.setSystemTheme?.(isDark); } catch {}
  }

  setTextScale(scale) {
    const clean = ['large', 'xlarge'].includes(scale) ? scale : 'normal';
    if (clean === 'normal') {
      delete document.documentElement.dataset.textScale;
      try { localStorage.removeItem('credo-text-scale'); } catch {}
    } else {
      document.documentElement.dataset.textScale = clean;
      try { localStorage.setItem('credo-text-scale', clean); } catch {}
    }
  }

  attachClientErrorMonitor() {
    if (this._errorMonitorAttached) return;
    this._errorMonitorAttached = true;
    let sentCount = 0;
    const sendErr = (msg, stack = '') => {
      if (sentCount >= 5) return;
      const cleanMsg = String(msg || '').trim();
      if (!cleanMsg) return;
      sentCount += 1;
      const payload = JSON.stringify({
        message: cleanMsg.slice(0, 500),
        stack: String(stack || '').slice(0, 2000),
        route: location.hash || location.pathname || '',
        app_version: 'v90',
      });
      try {
        fetch('/api/v1/telemetry/client-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      } catch {}
    };
    window.addEventListener('error', (ev) => {
      sendErr(ev?.message || 'Script error', ev?.error?.stack || `${ev?.filename || ''}:${ev?.lineno || ''}`);
    });
    window.addEventListener('unhandledrejection', (ev) => {
      const r = ev?.reason;
      sendErr(r?.message || String(r || 'Unhandled rejection'), r?.stack || '');
    });
  }

  async _getFirebaseAuthModule() {
    if (!this._firebaseAuthPromise) {
      this._firebaseAuthPromise = (async () => {
        const cfg = await this.api('/api/v1/auth/google/config', { noCache: true });
        if (!cfg?.enabled || !cfg?.apiKey || !cfg?.authDomain || !cfg?.projectId || !cfg?.appId) {
          throw new Error('El acceso con Google no está configurado en el servidor.');
        }
        const [fbAppMod, fbAuthMod] = await Promise.all([
          import('https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js'),
          import('https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js'),
        ]);
        const apps = fbAppMod.getApps();
        const fbApp = apps.length > 0 ? apps[0] : fbAppMod.initializeApp(cfg);
        const auth = fbAuthMod.getAuth(fbApp);
        return {
          auth,
          GoogleAuthProvider: fbAuthMod.GoogleAuthProvider,
          signInWithPopup: fbAuthMod.signInWithPopup,
        };
      })().catch((err) => {
        this._firebaseAuthPromise = null;
        throw err;
      });
    }
    return this._firebaseAuthPromise;
  }

  async getGoogleFreshIdToken() {
    const { auth, GoogleAuthProvider, signInWithPopup } = await this._getFirebaseAuthModule();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    let result;
    try {
      result = await signInWithPopup(auth, provider);
    } catch (err) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return { cancelled: true, idToken: '' };
      }
      if (code === 'auth/popup-blocked') {
        throw new Error('Tu navegador bloqueó la ventana de Google. Permite las ventanas emergentes e intenta de nuevo.');
      }
      if (code === 'auth/unauthorized-domain') {
        throw new Error('Este dominio aún no está autorizado en Firebase Authentication.');
      }
      throw new Error(err?.message || 'No se pudo conectar con tu cuenta de Google.');
    }
    return { cancelled: false, idToken: await result.user.getIdToken(true) };
  }

  async authenticateWithGoogle({ termsAccepted = true, totpCode = '', cachedIdToken = '' } = {}) {
    let idToken = String(cachedIdToken || '').trim();
    if (!idToken) {
      const fresh = await this.getGoogleFreshIdToken();
      if (fresh.cancelled) return { cancelled: true };
      idToken = fresh.idToken;
    }

    const res = await this.api('/api/v1/auth/google', {
      method: 'POST',
      body: {
        id_token: idToken,
        terms_accepted: Boolean(termsAccepted),
        totp_code: String(totpCode || '').trim(),
      },
    });
    return { ...res, idToken };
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
      import('./views/explore.js?v=130').catch(() => {});
      import('./views/prayer.js?v=130').catch(() => {});
      import('./views/profile.js?v=124').catch(() => {});
      import('./views/vids.js?v=130').catch(() => {});
      if (this.isEventProducerUser()) {
        import('./views/organizer.js?v=130').catch(() => {});
      }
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

  hasNativeOffline() {
    try {
      return Boolean(window.CredoNative && typeof window.CredoNative.isOfflineCapable === 'function' && window.CredoNative.isOfflineCapable());
    } catch {
      return false;
    }
  }

  isNativeOnline() {
    if (this.hasNativeOffline()) {
      try { return Boolean(window.CredoNative.isOnline()); } catch {}
    }
    return navigator.onLine !== false;
  }

  listOfflineDownloads() {
    if (!this.hasNativeOffline()) return [];
    try {
      const raw = window.CredoNative.listDownloads();
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  isItemDownloaded(id) {
    if (!this.hasNativeOffline() || !id) return false;
    try {
      return Boolean(window.CredoNative.isDownloaded(String(id)));
    } catch {
      return false;
    }
  }

  getLocalMediaUrlFor(id) {
    if (!this.hasNativeOffline() || !id) return '';
    const match = this.listOfflineDownloads().find((d) => String(d.id) === String(id));
    return match?.local_media_url || '';
  }

  startOfflineDownload(item) {
    if (!this.hasNativeOffline() || !item?.id) return false;
    try {
      const payload = {
        id: String(item.id),
        kind: String(item.kind || 'post'),
        title: String(item.title || 'Contenido de Credo'),
        subtitle: String(item.subtitle || ''),
        author_name: String(item.author_name || ''),
        body_text: String(item.body_text || ''),
        media_url: String(item.media_url || ''),
        thumb_url: String(item.thumb_url || ''),
        auth_header: this.token ? `Bearer ${this.token}` : '',
        meta: item.meta || {},
      };
      const started = Boolean(window.CredoNative.downloadItem(JSON.stringify(payload)));
      if (started) {
        this._offlineDownloadProgress = this._offlineDownloadProgress || new Map();
        this._offlineDownloadProgress.set(String(item.id), 1);
        this.toast('Descargando para modo sin conexión…');
        window.dispatchEvent(new CustomEvent('credo:offline-progress', { detail: { id: String(item.id), percent: 1 } }));
      }
      return started;
    } catch (err) {
      this.toast(err?.message || 'No se pudo iniciar la descarga.');
      return false;
    }
  }

  deleteOfflineDownload(id) {
    if (!this.hasNativeOffline() || !id) return false;
    try {
      const ok = Boolean(window.CredoNative.deleteDownload(String(id)));
      window.dispatchEvent(new CustomEvent('credo:offline-changed', { detail: { id: String(id), deleted: true } }));
      return ok;
    } catch {
      return false;
    }
  }

  _initNativeOfflineBridge() {
    if (!this.hasNativeOffline()) return;
    this._offlineDownloadProgress = new Map();

    const syncBanner = (online) => {
      let pill = document.getElementById('credoOfflinePill');
      if (online) {
        pill?.remove();
        return;
      }
      if (!pill) {
        pill = document.createElement('div');
        pill.id = 'credoOfflinePill';
        pill.className = 'credo-offline-pill';
        pill.setAttribute('role', 'status');
        pill.innerHTML = `
          <span class="credo-offline-dot" aria-hidden="true"></span>
          <span>Sin conexión · Modo local</span>
          <button type="button" class="credo-offline-pill-btn" id="credoOfflineOpenBtn">Descargas</button>
        `;
        document.body.appendChild(pill);
        pill.querySelector('#credoOfflineOpenBtn')?.addEventListener('click', () => this.openOfflineDownloadsModal());
      }
    };

    window.__CREDO_OFFLINE__ = {
      onConnectivity: (p) => syncBanner(Boolean(p?.online)),
      onPackSync: (p) => {
        window.dispatchEvent(new CustomEvent('credo:offline-pack', { detail: p || {} }));
      },
      onProgress: (p) => {
        if (!p?.id) return;
        this._offlineDownloadProgress.set(String(p.id), Number(p.percent || 0));
        window.dispatchEvent(new CustomEvent('credo:offline-progress', { detail: p }));
      },
      onComplete: (p) => {
        if (p?.id) this._offlineDownloadProgress.delete(String(p.id));
        this.toast(`Guardado sin conexión: ${p?.title || 'Listo'}`);
        window.dispatchEvent(new CustomEvent('credo:offline-changed', { detail: { ...(p || {}), completed: true } }));
      },
      onError: (p) => {
        if (p?.id) this._offlineDownloadProgress.delete(String(p.id));
        this.toast(p?.error || 'Error al descargar contenido.');
        window.dispatchEvent(new CustomEvent('credo:offline-changed', { detail: { ...(p || {}), error: true } }));
      },
    };

    syncBanner(this.isNativeOnline());
  }

  openOfflinePlayerModal(item) {
    if (!item) return;
    const isVideo = Boolean(item.local_media_url && (/video\//i.test(item.media_mime || '') || /\.(mp4|webm)$/i.test(item.local_media_url)));
    const isImage = Boolean(item.local_media_url && !isVideo && (/image\//i.test(item.media_mime || '') || /\.(jpg|jpeg|png|webp|gif)$/i.test(item.local_media_url)));
    const mediaHtml = isVideo
      ? `<video src="${this.esc(item.local_media_url)}" ${item.local_thumb_url ? `poster="${this.esc(item.local_thumb_url)}"` : ''} controls playsinline autoplay style="width:100%;max-height:62dvh;border-radius:14px;background:#000;display:block"></video>`
      : isImage
        ? `<img src="${this.esc(item.local_media_url)}" alt="${this.esc(item.title || '')}" style="width:100%;max-height:56dvh;object-fit:contain;border-radius:14px;background:#000;display:block" />`
        : item.local_thumb_url
          ? `<img src="${this.esc(item.local_thumb_url)}" alt="${this.esc(item.title || '')}" style="width:100%;max-height:46dvh;object-fit:cover;border-radius:14px;display:block" />`
          : '';

    this.openModal(
      item.title || 'Contenido sin conexión',
      `
      <div style="display:flex;flex-direction:column;gap:12px">
        ${mediaHtml}
        ${item.author_name ? `<div style="font-size:0.82rem;font-weight:700;color:var(--label-2)">${this.esc(item.author_name)} · Guardado en este dispositivo</div>` : ''}
        ${item.body_text ? `<p style="margin:0;font-size:0.9rem;line-height:1.52;white-space:pre-line;color:var(--label)">${this.esc(item.body_text)}</p>` : ''}
      </div>
      `
    );
  }

  openOfflineDownloadsModal() {
    const fmtMb = (b) => `${(Number(b || 0) / (1024 * 1024)).toFixed(1)} MB`;
    const renderBody = () => {
      let stats = {
        downloads_count: 0,
        downloads_bytes: 0,
        pack_bytes: 0,
        pack_vids_count: 0,
        pack_posts_count: 0,
        pack_vids_target: 15,
        pack_posts_target: 100,
        pack_syncing: false,
        cache_bytes: 0,
        rosary_bundled_clips: 37,
        online: this.isNativeOnline(),
      };
      try {
        const raw = window.CredoNative?.getStorageStats?.();
        if (raw) stats = { ...stats, ...JSON.parse(raw) };
      } catch {}
      const items = this.listOfflineDownloads();

      const itemsHtml = items.length
        ? items
            .map(
              (it) => `
          <div class="dl-item-row" data-dl-open="${this.esc(it.id)}">
            ${
              it.local_thumb_url || (it.local_media_url && /image\//i.test(it.media_mime || ''))
                ? `<img class="dl-item-thumb" src="${this.esc(it.local_thumb_url || it.local_media_url)}" alt="" />`
                : `<span class="dl-item-thumb dl-item-thumb--ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><polygon points="6 4 20 12 6 20 6 4"/></svg></span>`
            }
            <div class="dl-item-copy">
              <strong>${this.esc(it.title || 'Contenido temporal')}</strong>
              <small>${this.esc(it.author_name || (it.kind === 'vid' ? 'Credo Vids' : 'Publicación'))} · ${fmtMb(it.media_bytes)}</small>
            </div>
            <button type="button" class="dl-del-btn" data-dl-del="${this.esc(it.id)}" aria-label="Eliminar descarga">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>`
            )
            .join('')
        : `<div class="dl-empty">Los videos y publicaciones descargados aquí son temporales: se borran y renuevan automáticamente al recuperar la conexión.</div>`;

      return `
        <div class="dl-sheet">
          <div class="dl-storage-card">
            <div class="dl-storage-top">
              <strong>Paquete offline temporal (comprimido)</strong>
              <span class="dl-status-pill ${stats.online ? 'is-online' : 'is-offline'}">${stats.online ? (stats.pack_syncing ? 'Renovando…' : 'En línea') : 'Modo sin conexión'}</span>
            </div>
            <div class="dl-storage-meta">
              <span>Vids: <strong>${stats.pack_vids_count}/${stats.pack_vids_target}</strong></span>
              <span>Posts: <strong>${stats.pack_posts_count}/${stats.pack_posts_target}</strong></span>
              <span>Tamaño: <strong>${fmtMb((stats.pack_bytes || 0) + (stats.downloads_bytes || 0))}</strong></span>
            </div>
            <p class="dl-section-sub">Contenido temporal comprimido: cuando recuperas internet se eliminan los videos anteriores y se descargan 15 Vids nuevos y 100 publicaciones frescas automáticamente.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">
              <button type="button" class="btn btn-primary btn-sm" id="dlRefreshPackBtn" ${!stats.online || stats.pack_syncing ? 'disabled' : ''}>${stats.pack_syncing ? 'Descargando paquete…' : 'Renovar 15 Vids y 100 posts'}</button>
              <button type="button" class="btn btn-soft btn-sm" id="dlClearCacheBtn">Limpiar caché (${fmtMb(stats.cache_bytes)})</button>
            </div>
          </div>

          <div class="dl-section">
            <div class="dl-section-head">Santo Rosario Offline · Voces integradas</div>
            <p class="dl-section-sub">Disponible siempre sin internet (${stats.rosary_bundled_clips || 37} audios integrados en la app).</p>
            <div class="dl-rosary-grid">
              <button type="button" class="btn btn-soft btn-sm dl-rosary-btn" data-off-rosary="joyful">Gozosos</button>
              <button type="button" class="btn btn-soft btn-sm dl-rosary-btn" data-off-rosary="sorrowful">Dolorosos</button>
              <button type="button" class="btn btn-soft btn-sm dl-rosary-btn" data-off-rosary="glorious">Gloriosos</button>
              <button type="button" class="btn btn-soft btn-sm dl-rosary-btn" data-off-rosary="luminous">Luminosos</button>
            </div>
          </div>

          <div class="dl-section">
            <div class="dl-section-head">Guardados temporales adicionales (${items.length})</div>
            <div class="dl-list">${itemsHtml}</div>
          </div>
        </div>
      `;
    };

    const dlg = this.openModal('Descargas y modo sin conexión', renderBody());
    const rerender = () => {
      const body = dlg.querySelector('.modal-body');
      if (body) { body.innerHTML = renderBody(); bindEvents(); }
    };
    const onPackEvt = () => {
      if (dlg.open) rerender();
    };
    window.addEventListener('credo:offline-pack', onPackEvt);
    dlg.addEventListener('close', () => window.removeEventListener('credo:offline-pack', onPackEvt), { once: true });

    const bindEvents = () => {
      dlg.querySelector('#dlRefreshPackBtn')?.addEventListener('click', () => {
        try {
          const ok = window.CredoNative?.refreshOfflinePack?.(true);
          if (ok) this.toast('Borrando videos anteriores y descargando 15 Vids y 100 posts nuevos…');
        } catch {}
        rerender();
      });
      dlg.querySelector('#dlClearCacheBtn')?.addEventListener('click', () => {
        try { window.CredoNative?.clearOfflineCache?.(); } catch {}
        this.toast('Caché temporal limpiado');
        rerender();
      });
      dlg.querySelectorAll('[data-off-rosary]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.offRosary;
          this.closeModal();
          window.__CREDO_AUDIO__?.playOfflineRosary?.(key);
          this.toast('Reproduciendo Santo Rosario sin conexión');
        });
      });
      dlg.querySelectorAll('[data-dl-del]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const id = btn.dataset.dlDel;
          this.deleteOfflineDownload(id);
          this.toast('Descarga eliminada del dispositivo');
          rerender();
        });
      });
      dlg.querySelectorAll('[data-dl-open]').forEach((row) => {
        row.addEventListener('click', () => {
          const id = row.dataset.dlOpen;
          const item = this.listOfflineDownloads().find((x) => String(x.id) === String(id));
          if (item) this.openOfflinePlayerModal(item);
        });
      });
    };
    bindEvents();
  }

  isNativeApp() {
    try {
      return Boolean(
        (typeof window !== 'undefined' && window.CredoNative) ||
        /CredoAndroid\/|CredoPlay\b/i.test(navigator.userAgent || '')
      );
    } catch {
      return false;
    }
  }

  async openWebWithSession(payload = {}) {
    if (!this.token || !this.user) {
      this.toast('Inicia sesión para continuar en la versión web.');
      this.openAuthModal();
      return false;
    }
    try {
      const res = await this.api('/api/v1/auth/web-handoff', {
        method: 'POST',
        body: payload,
      });
      const rawUrl = String(res?.url || '').trim();
      let safeWebUrl = '';
      if (rawUrl) {
        try {
          const parsed = new URL(rawUrl, location.origin);
          const host = parsed.hostname.toLowerCase();
          if (
            parsed.protocol === 'https:' &&
            (host === location.hostname.toLowerCase() || host === 'credoapp.tech' || host.endsWith('.credoapp.tech'))
          ) {
            safeWebUrl = parsed.toString();
          }
        } catch {}
      }
      if (!safeWebUrl) throw new Error('No se pudo preparar el acceso seguro a la web.');
      if (window.CredoNative && typeof window.CredoNative.openExternalBrowser === 'function') {
        const ok = window.CredoNative.openExternalBrowser(safeWebUrl);
        if (ok !== false) {
          this.toast('Abriendo Credo Web con tu sesión iniciada…');
          return true;
        }
      }
      const opened = window.open(safeWebUrl, '_blank', 'noopener');
      if (!opened) window.location.href = safeWebUrl;
      return true;
    } catch (err) {
      this.toast(err?.message || 'No se pudo abrir la versión web en este momento.');
      return false;
    }
  }

  async bootstrap() {
    // Support Super-Admin Safe Single-Use Impersonation (?imp_code=<64-hex>)
    const bootParams = new URLSearchParams(location.search);
    const impCode = String(bootParams.get('imp_code') || '').trim();
    if (/^[a-f0-9]{64}$/i.test(impCode)) {
      history.replaceState(null, '', `/${location.hash || '#/feed'}`);
      try {
        const ex = await this.api('/api/v1/auth/impersonate/exchange', {
          method: 'POST',
          body: { code: impCode },
        });
        if (ex?.token) {
          try {
            const prevTok = localStorage.getItem('credo-token') || '';
            if (prevTok && !sessionStorage.getItem('credo-admin-backup')) {
              sessionStorage.setItem('credo-admin-backup', prevTok);
            }
            this.token = String(ex.token).trim();
            this.user = null;
            localStorage.setItem('credo-token', this.token);
            localStorage.removeItem('credo-user-cache');
            localStorage.removeItem('credo-user');
            this.clearLocalCache();
          } catch {}
        }
      } catch (err) {
        this.toast(err?.message || 'El código de impersonación expiró o no es válido.');
      }
    }

    // Capture Paid Event Ticket checkout returns (?event_paypal_return=1 / ?event_whop_return=1)
    if (bootParams.get('event_paypal_return') === '1' && bootParams.get('ticket_id')) {
      window.__credoPendingEventReturn = {
        provider: 'paypal',
        ticketId: Number(bootParams.get('ticket_id')),
        eventId: Number(bootParams.get('event_id') || 0),
        orderId: String(bootParams.get('token') || '').trim(),
      };
      history.replaceState(null, '', '/#/explore?filter=events');
    } else if (bootParams.get('event_whop_return') === '1' && bootParams.get('ticket_id')) {
      window.__credoPendingEventReturn = {
        provider: 'whop',
        ticketId: Number(bootParams.get('ticket_id')),
        eventId: Number(bootParams.get('event_id') || 0),
        paymentId: String(bootParams.get('payment_id') || bootParams.get('receipt_id') || '').trim(),
      };
      history.replaceState(null, '', '/#/explore?filter=events');
    }

    // Support Secure One-Time Mobile App -> External Web Browser Session Handoff (?handoff=<64-hex>)
    let pendingHandoffPayload = null;
    const handoffToken = String(bootParams.get('handoff') || '').trim();
    if (handoffToken) {
      try {
        sessionStorage.setItem('credo-launch-dismissed', '1');
      } catch {}
      history.replaceState(null, '', `/${location.hash || '#/feed'}`);
      try {
        const ex = await this.api('/api/v1/auth/web-handoff/exchange', {
          method: 'POST',
          body: { token: handoffToken },
        });
        if (ex?.token && ex?.user) {
          this.token = ex.token;
          this.user = ex.user;
          try {
            localStorage.setItem('credo-token', this.token);
            localStorage.setItem('credo-user-cache', JSON.stringify(this.user));
          } catch {}
          pendingHandoffPayload = ex.payload || {};
        }
      } catch (err) {
        console.warn('[web-handoff/exchange]', err?.message || err);
      }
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

    // Native local Android app uses CredoOfflineEngine (assets/www + SQLite + 206 streaming);
    // skip Service Worker in native offline builds to avoid stale SW cache conflicts.
    if (this.hasNativeOffline()) {
      this._initNativeOfflineBridge();
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations?.().then((regs) => {
          regs.forEach((r) => r.unregister().catch(() => {}));
        }).catch(() => {});
      }
    } else if ('serviceWorker' in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let swReloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController && !swReloaded) {
          swReloaded = true;
          window.location.reload();
        }
      });
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {});
    }

    this.attachClientErrorMonitor();
    try {
      const savedScale = localStorage.getItem('credo-text-scale') || 'normal';
      if (savedScale === 'large' || savedScale === 'xlarge') {
        document.documentElement.dataset.textScale = savedScale;
      }
    } catch {}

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
    this.attachPostLongPress();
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
          if (!this.isNativeApp()) this._credoOne?.handlePayPalReturnIfPresent?.();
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
              localStorage.removeItem('credo-user');
              sessionStorage.removeItem('credo-admin-backup');
              sessionStorage.removeItem('credo-launch-dismissed');
            } catch {}
            this.clearLocalCache();
            try { navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_AUTH_CACHE' }); } catch {}
            try { window.CredoNative?.clearOfflineCache?.(); } catch {}
            this.renderChrome();
            this.renderImpersonationBar();
            const launchGate = document.getElementById('credoLaunchGate');
            if (!launchGate || launchGate.hidden !== false) {
              this.maybeShowLaunchGate();
            }
          }
          this.loadPlatformAds();
        });
    } else {
      if (!this.isNativeApp()) this._credoOne?.handlePayPalReturnIfPresent?.();
      this.loadPlatformAds();
    }

    this.prefetchCore();

    if (pendingHandoffPayload) {
      this.toast('Sesión iniciada automáticamente en Credo Web');
      const p = pendingHandoffPayload;
      if (p.next === 'checkout' && p.plan_sku) {
        this.openCredoOne({ planSku: p.plan_sku, cycle: p.cycle || 'monthly' });
      } else if (p.next === 'plans') {
        this.openCredoOne({ audience: p.audience || 'user', cycle: p.cycle || 'monthly' });
      } else if (p.next === 'billing') {
        this.openCredoOne({ view: 'billing' });
      } else if (p.next === 'ads') {
        location.hash = `#/publicidad?budget=${Number(p.budget || 25)}&days=${Number(p.days || 3)}`;
      } else if (p.next === 'studio_campaign' && p.campaign_id) {
        location.hash = `#/studio/campaigns?pay_campaign=${Number(p.campaign_id)}${p.org_id ? `&org_id=${Number(p.org_id)}` : ''}`;
      } else if (p.next === 'event_checkout' && p.event_id) {
        location.hash = `#/explore?filter=events&openEvent=${Number(p.event_id)}&qty=${Number(p.quantity || 1)}`;
      }
    } else if (initialClaimToken) {
      this.openClaimProfileModal(initialClaimToken);
    } else {
      this.maybeShowLaunchGate();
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
        localStorage.removeItem('credo-user');
        if (backup) localStorage.setItem('credo-token', backup);
        else localStorage.removeItem('credo-token');
      } catch {}
      this.clearLocalCache();
      let ret = '/';
      try {
        const storedRet = String(sessionStorage.getItem('credo-vault-return') || '').trim();
        if (storedRet.startsWith('/') && !/^\/[\\/]/.test(storedRet)) {
          const parsedRet = new URL(storedRet, location.origin);
          if (parsedRet.origin === location.origin) {
            ret = parsedRet.pathname + parsedRet.search + parsedRet.hash;
          }
        }
      } catch {}
      location.href = ret;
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
            ${(() => {
              const safeBottomCta = this.safeUrl(bottomAd.cta_url, { allowHash: true, allowRelative: false });
              return safeBottomCta
                ? `<a href="${this.esc(safeBottomCta)}" target="_blank" rel="noopener noreferrer" class="credo-plat-banner-cta" data-plat-click="${bottomAd.id}">${this.esc(bottomAd.cta_text || 'Ver más')} ↗</a>`
                : '';
            })()}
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
                ${(() => {
                  const safeInterCta = this.safeUrl(interAd.cta_url, { allowHash: true, allowRelative: false });
                  return safeInterCta
                    ? `<a href="${this.esc(safeInterCta)}" target="_blank" rel="noopener noreferrer" id="credoInterCta" style="flex:1;text-align:center;padding:11px 14px;border-radius:10px;background:#0A84FF;color:#fff;font-weight:700;text-decoration:none;font-size:0.88rem">${this.esc(interAd.cta_text || 'Abrir')} ↗</a>`
                    : '';
                })()}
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
        import('./views/feed.js?v=130').catch(() => {});
        if (!this._isFresh('/api/v1/posts?scope=global&limit=6&offset=0', 15_000)) {
          this.api('/api/v1/posts?scope=global&limit=6&offset=0', { ttlMs: 20_000 }).catch(() => {});
        }
      } else if (navId === 'vids') {
        import('./views/vids.js?v=130').catch(() => {});
        if (!this._isFresh('/api/v1/vids', 20_000)) {
          this.api('/api/v1/vids', { ttlMs: 20_000 }).catch(() => {});
        }
      } else if (navId === 'explore') {
        import('./views/explore.js?v=130').catch(() => {});
        if (!this._isFresh('/api/v1/live', 30_000)) {
          this.api('/api/v1/live', { ttlMs: 30_000 }).catch(() => {});
        }
        if (!this._isFresh('/api/v1/users?featured=true&limit=20', 25_000)) {
          this.api('/api/v1/users?featured=true&limit=20', { ttlMs: 25_000 }).catch(() => {});
        }
      } else if (navId === 'organizer') {
        import('./views/organizer.js?v=130').catch(() => {});
      } else if (navId === 'prayer') {
        import('./views/prayer.js?v=130').catch(() => {});
        if (!this._isFresh('/api/v1/prayers/intentions?filter=recent', 20_000)) {
          this.api('/api/v1/prayers/intentions?filter=recent', { ttlMs: 20_000 }).catch(() => {});
        }
      } else if (navId === 'profile') {
        import('./views/profile.js?v=124').catch(() => {});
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
        import('./views/parishes.js?v=124').catch(() => {});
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

  // =========================================================================
  // POST OPTIONS: long-press / right-click / "..." -> Editar, Eliminar, Subir a historia, Compartir
  // =========================================================================
  registerPosts(list) {
    if (!this._postRegistry) this._postRegistry = new Map();
    for (const p of Array.isArray(list) ? list : []) {
      if (p && p.id != null) this._postRegistry.set(Number(p.id), p);
    }
  }

  _canModeratePosts() {
    const me = this.user;
    return Boolean(me && (me.is_admin || me.is_ceo || me.is_cto || me.is_platform_ceo || me.role === 'super_admin'));
  }

  _isPostOwner(post) {
    const me = this.user;
    const authorId = Number(post?.author?.id ?? post?.author_id ?? 0);
    return Boolean(me && authorId && authorId === Number(me.id));
  }

  async _resolvePost(postId) {
    const id = Number(postId);
    if (!id) return null;
    const cached = this._postRegistry?.get(id);
    if (cached) return cached;
    try {
      const res = await this.api(`/api/v1/posts/${id}`, { noCache: true });
      if (res?.post) {
        this.registerPosts([res.post]);
        return res.post;
      }
    } catch {}
    return null;
  }

  attachPostLongPress() {
    if (this._postPressBound) return;
    this._postPressBound = true;

    const TARGET_SEL = '.ig-post[data-post-id], .ig-prof-tile[data-post-id]';
    const IGNORE_SEL = '.avatar, video, iframe, input, textarea, select, a[href], [data-post-more]';
    const HOLD_MS = 480;
    let pressTimer = 0;
    let pressEl = null;
    let startPos = null;
    let suppressClick = false;
    let lastOpenAt = 0;

    const isEligible = (el) => el && !el.hasAttribute('data-platform-ad') && !el.hasAttribute('data-sponsored-campaign');
    let pointerIsDown = false;
    document.addEventListener('pointerdown', () => { pointerIsDown = true; }, { passive: true, capture: true });
    const markUp = () => { pointerIsDown = false; };
    document.addEventListener('pointerup', markUp, { passive: true, capture: true });
    document.addEventListener('pointercancel', markUp, { passive: true, capture: true });

    // Native <dialog closedby="any"> light-dismisses on the pointerup of a press that started
    // before the sheet existed (the long-press finger lift). Suspend light dismiss until that
    // press is over, then restore it so tapping the backdrop still closes the sheet.
    const guardLightDismiss = (dlg) => {
      if (!dlg) return;
      dlg.setAttribute('closedby', 'closerequest');
      const restore = () => {
        setTimeout(() => {
          if (dlg.getAttribute('closedby') === 'closerequest') dlg.setAttribute('closedby', 'any');
        }, 60);
      };
      if (pointerIsDown) {
        const onUp = () => {
          document.removeEventListener('pointerup', onUp, true);
          document.removeEventListener('pointercancel', onUp, true);
          restore();
        };
        document.addEventListener('pointerup', onUp, true);
        document.addEventListener('pointercancel', onUp, true);
        setTimeout(onUp, 6000);
      } else {
        setTimeout(restore, 300);
      }
    };

    const clearHold = () => {
      clearTimeout(pressTimer);
      pressTimer = 0;
      startPos = null;
      if (pressEl) pressEl.classList.remove('is-pressing');
      pressEl = null;
    };

    const openFor = async (el) => {
      const now = Date.now();
      if (now - lastOpenAt < 900) return;
      lastOpenAt = now;
      try { navigator.vibrate?.(12); } catch {}
      const post = await this._resolvePost(el.dataset.postId);
      if (post) guardLightDismiss(this.openPostActions(post));
    };

    document.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button && e.button !== 0) return;
        const el = e.target.closest?.(TARGET_SEL);
        if (!isEligible(el) || e.target.closest(IGNORE_SEL)) return;
        clearHold();
        pressEl = el;
        startPos = { x: e.clientX, y: e.clientY };
        el.classList.add('is-pressing');
        pressTimer = setTimeout(() => {
          const target = pressEl;
          pressTimer = 0;
          clearHold();
          if (!target) return;
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 600);
          openFor(target);
        }, HOLD_MS);
      },
      { passive: true }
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
    window.addEventListener('scroll', clearHold, { passive: true, capture: true });

    // Desktop right-click and Android native long-press both fire contextmenu
    document.addEventListener('contextmenu', (e) => {
      const el = e.target.closest?.(TARGET_SEL);
      if (!isEligible(el) || e.target.closest('video, iframe, input, textarea, a[href]')) return;
      e.preventDefault();
      clearHold();
      openFor(el);
    });

    document.addEventListener(
      'click',
      (e) => {
        const moreBtn = e.target.closest?.('[data-post-more]');
        if (moreBtn) {
          e.preventDefault();
          e.stopPropagation();
          this.springs?.springPopElement?.(moreBtn, 1.15);
          this._resolvePost(moreBtn.dataset.postMore).then((post) => {
            if (post) guardLightDismiss(this.openPostActions(post));
          });
          return;
        }
        if (!suppressClick) return;
        // Swallow the click generated when the finger lifts after a long-press
        // (it could otherwise land on the new sheet's backdrop and close it)
        suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
      },
      true
    );
  }

  openPostActions(post) {
    if (!post) return;
    const isOwner = this._isPostOwner(post);
    const isMod = this._canModeratePosts();
    const canEdit = isOwner || isMod;
    const canDelete = isOwner || isMod;
    const canStory = isOwner && Boolean(this.user?.can_publish);

    const ICON = {
      edit: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
      story: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke-dasharray="3.2 2.4"/><path d="M12 8v8M8 12h8"/></svg>',
      download: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
      share: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/></svg>',
      del: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
    };

    const offlineItemId = `post_${post.id}`;
    const alreadyOffline = this.isItemDownloaded(offlineItemId);
    const rows = [];
    if (canEdit) rows.push(`<button type="button" class="post-action-row" data-pa="edit">${ICON.edit}<span>Editar</span></button>`);
    if (canStory) rows.push(`<button type="button" class="post-action-row" data-pa="story">${ICON.story}<span>Subir a historia</span></button>`);
    if (this.hasNativeOffline()) {
      rows.push(`<button type="button" class="post-action-row" data-pa="offline">${ICON.download}<span>${alreadyOffline ? 'Guardado sin conexión · Ver descargas' : 'Guardar sin conexión'}</span></button>`);
    }
    rows.push(`<button type="button" class="post-action-row" data-pa="share">${ICON.share}<span>Compartir</span></button>`);
    if (canDelete) rows.push(`<button type="button" class="post-action-row post-action-row--danger" data-pa="delete">${ICON.del}<span>Eliminar</span></button>`);

    const dlg = this.openModal('Opciones', `<div class="post-action-list" role="menu">${rows.join('')}</div>`);
    dlg.querySelectorAll('[data-pa]').forEach((btn) => {
      btn.setAttribute('role', 'menuitem');
      btn.addEventListener('click', () => {
        const act = btn.dataset.pa;
        if (act === 'edit') this.openPostEditor(post);
        else if (act === 'story') this.sharePostToStory(post, btn);
        else if (act === 'offline') {
          this.closeModal();
          if (alreadyOffline) {
            this.openOfflineDownloadsModal();
          } else {
            this.startOfflineDownload({
              id: offlineItemId,
              kind: post.video_url ? 'vid' : 'post',
              title: post.title || (post.content || '').slice(0, 72) || 'Publicación de Credo',
              author_name: post.author_name || post.channel_name || '',
              body_text: post.content || '',
              media_url: post.video_url || post.image_url || '',
              thumb_url: post.image_url || '',
            });
          }
        }
        else if (act === 'share') { this.closeModal(); this.sharePost(post); }
        else if (act === 'delete') this.confirmDeletePost(post);
      });
    });
    return dlg;
  }

  async sharePost(post) {
    const url = `${location.origin}/p/${encodeURIComponent(post.id)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title || 'Credo', url });
        return;
      }
      await navigator.clipboard.writeText(url);
      this.toast('Enlace copiado');
    } catch (err) {
      if (err?.name !== 'AbortError') this.toast('No se pudo compartir');
    }
  }

  async sharePostToStory(post, btn) {
    if (btn) {
      btn.disabled = true;
      btn.querySelector('span').textContent = 'Subiendo…';
    }
    const caption = String(post.title || post.content || '').trim().slice(0, 600);
    try {
      await this.api('/api/v1/stories', {
        method: 'POST',
        body: {
          image_url: post.image_url || '',
          video_url: post.video_url || '',
          youtube_id: post.youtube_id || '',
          caption,
          scripture_ref: post.scripture_ref || '',
        },
      });
      this.clearLocalCache('/api/v1/stories');
      window.dispatchEvent(new CustomEvent('credo:stories-changed'));
      this.closeModal();
      this.toast('Publicado en tu historia por 24 horas');
    } catch (err) {
      if (btn) {
        btn.disabled = false;
        btn.querySelector('span').textContent = 'Subir a historia';
      }
      this.toast(err.message || 'No se pudo subir a tu historia');
    }
  }

  confirmDeletePost(post) {
    const dlg = this.openModal(
      'Eliminar publicación',
      `
      <div class="post-confirm-box">
        <p>¿Seguro que quieres eliminar esta publicación? También se borrarán sus comentarios y reacciones. Esta acción no se puede deshacer.</p>
        <div class="post-confirm-actions">
          <button type="button" class="btn btn-soft" id="pdCancelBtn">Cancelar</button>
          <button type="button" class="btn post-danger-btn" id="pdConfirmBtn">Eliminar</button>
        </div>
      </div>
      `
    );
    dlg.querySelector('#pdCancelBtn')?.addEventListener('click', () => this.closeModal());
    const confirmBtn = dlg.querySelector('#pdConfirmBtn');
    confirmBtn?.addEventListener('click', async () => {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Eliminando…';
      try {
        await this.api(`/api/v1/posts/${post.id}`, { method: 'DELETE' });
        this._postRegistry?.delete(Number(post.id));
        this.clearLocalCache('/api/v1/vids');
        this.closeModal();
        document.querySelectorAll(`.ig-post[data-post-id="${Number(post.id)}"]`).forEach((el) => {
          el.style.height = `${el.offsetHeight}px`;
          el.classList.add('is-removing');
          requestAnimationFrame(() => { el.style.height = '0px'; });
          setTimeout(() => el.remove(), 380);
        });
        window.dispatchEvent(new CustomEvent('credo:post-deleted', { detail: { id: Number(post.id) } }));
        this.toast('Publicación eliminada');
      } catch (err) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Eliminar';
        this.toast(err.message || 'No se pudo eliminar');
      }
    });
  }

  openPostEditor(post) {
    const dlg = this.openModal(
      'Editar publicación',
      `
      <form id="postEditForm" class="post-edit-form" novalidate>
        <div class="field">
          <label for="peTitle">Título (opcional)</label>
          <input id="peTitle" name="title" maxlength="200" value="${this.esc(post.title || '')}" autocomplete="off" />
        </div>
        <div class="field">
          <label for="peContent">Texto</label>
          <textarea id="peContent" name="content" rows="6" maxlength="8000" required>${this.esc(post.content || '')}</textarea>
        </div>
        <div class="field">
          <label for="peScripture">Cita bíblica (opcional)</label>
          <input id="peScripture" name="scripture_ref" maxlength="120" value="${this.esc(post.scripture_ref || '')}" placeholder="Ej. Jn 3,16" autocomplete="off" />
        </div>
        <div id="peErr" class="claim-form-err" hidden role="alert"></div>
        <div class="post-confirm-actions">
          <button type="button" class="btn btn-soft" id="peCancelBtn">Cancelar</button>
          <button type="submit" class="btn btn-gold" id="peSaveBtn">Guardar cambios</button>
        </div>
      </form>
      `
    );
    dlg.querySelector('#peCancelBtn')?.addEventListener('click', () => this.closeModal());
    dlg.querySelector('#postEditForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const form = ev.currentTarget;
      const errEl = dlg.querySelector('#peErr');
      const saveBtn = dlg.querySelector('#peSaveBtn');
      const fd = new FormData(form);
      const content = String(fd.get('content') || '').trim();
      errEl.hidden = true;
      if (!content) {
        errEl.textContent = 'El texto no puede quedar vacío.';
        errEl.hidden = false;
        return;
      }
      saveBtn.disabled = true;
      saveBtn.textContent = 'Guardando…';
      try {
        const res = await this.api(`/api/v1/posts/${post.id}`, {
          method: 'PATCH',
          body: {
            title: String(fd.get('title') || '').trim(),
            content,
            scripture_ref: String(fd.get('scripture_ref') || '').trim(),
          },
        });
        const updated = { ...post, ...(res.post || {}) };
        this.registerPosts([updated]);
        this.clearLocalCache('/api/v1/vids');
        this.closeModal();
        window.dispatchEvent(new CustomEvent('credo:post-updated', { detail: { post: updated } }));
        this.toast('Publicación actualizada');
      } catch (err) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Guardar cambios';
        errEl.textContent = err.message || 'No se pudo guardar.';
        errEl.hidden = false;
      }
    });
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
        <div class="avatar-lightbox-ring" style="background:${this.esc(this.safeCssColor(bg, '#0F1E36'))}">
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

  isEventProducerUser(user = this.user) {
    if (!user) return false;
    const uname = String(user.username || '').trim().toLowerCase();
    const email = String(user.email || '').trim().toLowerCase();
    return Boolean(
      user.is_admin ||
      user.is_ceo ||
      user.is_cto ||
      user.is_platform_ceo ||
      user.role === 'super_admin' ||
      uname === 'paulino_s_studios_8058' ||
      uname === 'paulinosstudios' ||
      uname.startsWith('paulino_s_studios') ||
      email === 'paulinosstudios@gmail.com'
    );
  }

  isAdminUser(user = this.user) {
    return this.isEventProducerUser(user);
  }

  getNavTabs() {
    if (!this.isEventProducerUser()) return NAV_TABS;
    return [NAV_TABS[0], NAV_TABS[1], NAV_TABS[2], EVENT_PRODUCER_TAB, NAV_TABS[3], NAV_TABS[4]];
  }

  renderChrome(immediatePill = false) {
    const d = this.dict();
    const parsedRoute = this.parseRoute();
    const tabs = this.getNavTabs();
    const navSig = tabs.map((t) => t.id).join(',');
    const cur = parsedRoute.tab === 'organizer' && !this.isEventProducerUser() ? 'explore' : parsedRoute.tab;
    const desktopActiveNav = parsedRoute.route === 'settings' ? 'settings' : cur;
    const labelFor = (id) => {
      if (id === 'organizer') return d.nav.organizer || 'Eventos';
      if (id === 'settings') return d.profile.settings || 'Configuración';
      return d.nav[id] || id;
    };

    // Desktop Rail Nav — Tema 05 Carbon & Signal Blue (inverted monochrome active pill + #007AFF signal dot)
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
      if (desktopNav.dataset.navSig !== navSig || !desktopNav.querySelector('.rail-link')) {
        desktopNav.querySelectorAll('.rail-link').forEach((n) => n.remove());
        const settingsGearSvg =
          '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
        const railHtml =
          tabs
            .map(
              (t) => `
          <a href="${t.hash}" class="rail-link" data-nav="${t.id}">
            ${t.icon}
            <span class="rail-label">${this.esc(labelFor(t.id))}</span>
            <span class="nav-signal-dot" aria-hidden="true"></span>
          </a>`
            )
            .join('') +
          `
          <a href="#/settings" class="rail-link" data-nav="settings">
            ${settingsGearSvg}
            <span class="rail-label">${this.esc(labelFor('settings'))}</span>
            <span class="nav-signal-dot" aria-hidden="true"></span>
          </a>`;
        desktopNav.insertAdjacentHTML('beforeend', railHtml);
        desktopNav.dataset.navSig = navSig;
        this._railPill = createVerticalSpringPill(desktopNav, railIndicator);
      }
      let activeRail = null;
      desktopNav.querySelectorAll('.rail-link').forEach((link) => {
        const id = link.dataset.nav;
        const isActive = desktopActiveNav === id;
        link.classList.toggle('is-active', isActive);
        link.setAttribute('aria-current', isActive ? 'page' : 'false');
        const lbl = link.querySelector('.rail-label');
        if (lbl) lbl.textContent = labelFor(id);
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

    // Mobile Floating Dynamic Island Dock — Tema 05 Carbon & Signal Blue (auto 5 or 6 cols for Producer)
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

      if (mobileNav.dataset.navSig !== navSig || !mobileNav.querySelector('.dock-btn')) {
        mobileNav.querySelectorAll('.dock-btn').forEach((n) => n.remove());
        mobileNav.style.setProperty('--dock-cols', String(tabs.length));
        mobileNav.classList.toggle('has-producer-tab', tabs.length > 5);
        const linksHtml = tabs
          .map(
            (t) => `
          <button type="button" class="dock-btn" data-nav="${t.id}" data-hash="${t.hash}">
            ${t.icon}
            ${t.livePip ? '<span class="live-pip" aria-hidden="true"></span>' : ''}
            <span class="dock-label">${this.esc(labelFor(t.id))}</span>
            <span class="nav-signal-dot" aria-hidden="true"></span>
          </button>`
          )
          .join('');
        mobileNav.insertAdjacentHTML('beforeend', linksHtml);
        mobileNav.dataset.navSig = navSig;
        this._dockPill = createSpringPill(mobileNav, indicator);
        immediatePill = true;

        if (!mobileNav.dataset.bound) {
          mobileNav.dataset.bound = '1';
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
      }

      let activeBtn = null;
      mobileNav.querySelectorAll('.dock-btn').forEach((btn) => {
        const id = btn.dataset.nav;
        const isActive = cur === id;
        btn.classList.toggle('is-active', isActive);
        btn.setAttribute('aria-current', isActive ? 'page' : 'false');
        const lbl = btn.querySelector('.dock-label');
        if (lbl) lbl.textContent = labelFor(id);
        if (isActive) activeBtn = btn;
      });

      if (activeBtn && this._dockPill) {
        const snapNow = Boolean(immediatePill || !this._dockPill.isReady?.());
        this._dockPill.moveTo(activeBtn, snapNow);
        if (!this._dockPill.isReady?.() || immediatePill) {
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
        <span class="avatar" style="--av-sz:36px;--av-bg:${this.esc(this.safeCssColor(u?.avatar_color, '#0A84FF'))}">
          ${avUrl ? `<img src="${this.esc(avUrl)}" alt="" />` : (u ? this.initials(u.full_name) : '✝')}
        </span>
        <span style="flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center">
          <strong style="font-size:0.86rem;display:flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
            <span style="overflow:hidden;text-overflow:ellipsis">${this.esc(u ? u.full_name : d.profile.signIn)}</span>
            ${u ? this.renderCtoInsignia(u) : ''}
            ${planMeta ? this.renderPlanInsignia(u) : ''}
          </strong>
          ${u ? `<small class="t-caption" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${this.esc(u.is_ceo ? 'Dirección Administrativa · Credo' : (this.isCtoUser(u) ? 'CEO · Credo' : (planMeta ? planMeta.name : (d.ranks[u.ecclesiastical_rank] || 'Fiel'))))}</small>` : ''}
        </span>
      `;
      accBtn.onclick = () => {
        location.hash = '#/profile';
      };
    }
  }

  isCtoUser(user) {
    if (!user) return false;
    return Boolean(user.is_platform_ceo || user.author_is_platform_ceo);
  }

  renderCtoInsignia(user) {
    if (!this.isCtoUser(user)) return '';
    const iconSvg =
      '<svg viewBox="0 0 20 20" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M10 1.8l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 7.1l5-.7L10 1.8z"/></svg>';
    return `<span class="ceo-insignia-badge" title="CEO · Credo" aria-label="CEO">${iconSvg}<span>CEO</span></span>`;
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
    if (seg === 'eventos' || seg === 'events' || seg === 'organizer' || seg === 'organizador') {
      return { route: 'organizer', tab: 'organizer', params: { eventId: arg || sp.get('event') || null } };
    }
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
    const newIdx = this.getNavTabs().findIndex((t) => t.id === tab);
    const prevIdx = typeof this._prevTabIdx === 'number' ? this._prevTabIdx : newIdx;
    const dir = newIdx !== -1 && prevIdx !== -1 && newIdx !== prevIdx ? (newIdx > prevIdx ? 1 : -1) : 0;
    const prevRoute = this._prevRoute || '';
    this._prevTabIdx = newIdx !== -1 ? newIdx : prevIdx;
    this._prevRoute = route;

    document.body.dataset.route = route || 'feed';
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
      if (route === 'feed') mod = await import('./views/feed.js?v=130');
      else if (route === 'studio') mod = await import('./views/studio.js?v=130');
      else if (route === 'organizer') mod = await import('./views/organizer.js?v=130');
      else if (route === 'vids') mod = await import('./views/vids.js?v=130');
      else if (route === 'explore') mod = await import('./views/explore.js?v=130');
      else if (route === 'prayer') mod = await import('./views/prayer.js?v=130');
      else if (route === 'user') mod = await import('./views/parishes.js?v=124');
      else if (route === 'settings') mod = await import('./views/settings.js?v=124');
      else if (route === 'profile') mod = await import('./views/profile.js?v=124');
      else mod = await import('./views/feed.js?v=130');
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
        : (ch.cover_url || '/icons/credo-192.png?v=88');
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
    const wasClosing = dlg.hasAttribute('data-closing');
    if (wasClosing) {
      dlg._credoOpenGen = (dlg._credoOpenGen || 0) + 1;
      if (dlg._credoSpringAnim) {
        try { dlg._credoSpringAnim.cancel(); } catch {}
        dlg._credoSpringAnim = null;
      }
    }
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
    } else if (wasClosing) {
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
            <span class="avatar" style="--av-sz:34px;--av-bg:${this.esc(this.safeCssColor(author.avatar_color, '#0F1E36'))}">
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
          <span class="avatar" style="--av-sz:34px;--av-bg:${this.esc(this.safeCssColor(this.user?.avatar_color, '#0A84FF'))}">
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
              <span class="avatar" style="--av-sz:34px;--av-bg:${this.esc(this.safeCssColor(c.author?.avatar_color, '#1E3A5F'))}">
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
      try { dlg.getAnimations?.().forEach((a) => a.cancel()); } catch {}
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
          coverUrl: imgSrc || authorAv || '/icons/credo-192.png?v=88',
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
          ? `<div class="story-video-wrap">${imgSrc ? `<img src="${this.esc(imgSrc)}" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0" />` : ''}<iframe class="story-video-frame" style="position:relative;z-index:1" src="${this.esc(ytUrl)}" sandbox="allow-scripts allow-same-origin allow-presentation" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>`
          : (imgSrc ? `<img class="story-stage-bg" src="${this.esc(imgSrc)}" alt="" />` : '');

      const durMs = isVideoStory ? 18000 : 6000;

      dlg.innerHTML = `
        <div class="story-stage" style="background:${this.esc(this.safeCssColor(st.bg_gradient, '#0B1424'))}">
          ${isVideoStory && imgSrc ? `<img class="story-stage-bg" src="${this.esc(imgSrc)}" alt="" style="filter:blur(28px) saturate(1.4);opacity:0.45" />` : ''}
          ${stageMediaHtml}
          <div class="story-stage-scrim" style="${isVideoStory ? 'pointer-events:none;background:linear-gradient(to bottom,rgba(0,0,0,0.65),transparent 24%,transparent 68%,rgba(0,0,0,0.88))' : ''}"></div>
          <div>
            <div class="story-bars">
              ${stories.map((_, i) => `<div class="story-bar ${i < idx ? 'is-done' : i === idx ? 'is-active' : ''}"><div class="story-bar-fill" style="${i === idx ? `animation-duration:${durMs}ms` : ''}"></div></div>`).join('')}
            </div>
            <div class="story-top">
              <div style="display:flex;align-items:center;gap:10px;min-width:0">
                <span class="avatar" style="--av-sz:36px;--av-bg:${this.esc(this.safeCssColor(st.author?.avatar_color, '#0F1E36'))}">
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

  _buildLegalSummaryCardsHtml(prefix, { prechecked = false } = {}) {
    const chk = prechecked ? ' checked' : '';
    const checkSvg = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 10.5 8.2 14.2 15.6 6.4"/></svg>`;
    return `
      <div class="credo-terms-cards" id="${prefix}TermsCards">
        <div class="credo-terms-card credo-terms-card--simple">
          <label class="credo-terms-simple-row" for="${prefix}TermTos">
            <span class="credo-terms-circle-check">
              <input id="${prefix}TermTos" name="terms_tos" type="checkbox"${chk} required />
              <span class="credo-terms-circle-ui" aria-hidden="true">${checkSvg}</span>
            </span>
            <span class="credo-terms-simple-copy">
              Acepto los <a class="credo-terms-inline-link" href="/terminos" target="_blank" rel="noopener noreferrer">Términos y Condiciones</a> y la <a class="credo-terms-inline-link" href="/privacidad" target="_blank" rel="noopener noreferrer">Política de Privacidad</a> del registro en Credo.
            </span>
          </label>
        </div>
      </div>
    `;
  }

  _bindLegalSummaryCards(root, prefix, onChange) {
    const wrap = root?.querySelector(`#${prefix}TermsCards`);
    if (!wrap || wrap.dataset.boundLegal === '1') return;
    wrap.dataset.boundLegal = '1';
    wrap.querySelectorAll('.credo-terms-inline-link').forEach((a) => {
      a.addEventListener('click', (e) => e.stopPropagation());
    });
    wrap.querySelectorAll('.credo-terms-card input[type="checkbox"]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const card = inp.closest('.credo-terms-card');
        if (inp.checked) card?.classList.remove('is-error');
        onChange?.(inp);
      });
    });
  }

  _validateLegalSummaryCards(root, prefix) {
    const wrap = root?.querySelector(`#${prefix}TermsCards`);
    if (!wrap) return { ok: true, firstMissing: null };
    let firstMissing = null;
    wrap.querySelectorAll('.credo-terms-card').forEach((card) => {
      if (card.hidden) {
        card.classList.remove('is-error');
        return;
      }
      const inp = card.querySelector('input[type="checkbox"]');
      if (!inp) return;
      if (!inp.checked) {
        card.classList.add('is-error');
        if (!firstMissing) firstMissing = inp;
      } else {
        card.classList.remove('is-error');
      }
    });
    return { ok: !firstMissing, firstMissing };
  }

  renderAuthWidget(container, { initialMode = 'login', uidPrefix = 'm', onAuthenticated } = {}) {
    const d = this.dict();
    let mode = initialMode;
    let roleKind = 'lay'; // 'lay' | 'clergy'
    let activeStream = null;
    let prefillLoginIdentifier = '';
    let pendingGoogleIdToken = '';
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

    let topBackHandler = null;

    const ICON_LAY = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;
    const ICON_CLERGY = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v4"/><path d="M10 4h4"/><path d="M6 10l6-4 6 4v11H6V10Z"/><path d="M10 21v-5a2 2 0 0 1 4 0v5"/></svg>`;
    const ICON_GLOBE = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5a14.5 14.5 0 0 1 0 19"/><path d="M12 2.5a14.5 14.5 0 0 0 0 19"/></svg>`;
    const ICON_CHEVRON_LEFT = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>`;
    const ICON_GALLERY_SM = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-6 6-2-2-5 5"/></svg>`;
    const ICON_ROLE_CHECK = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 10.5 8.2 14.2 15.6 6.4"/></svg>`;

    const updateTopChrome = ({
      step = 1,
      total = 2,
      showProgress = true,
      showHero = true,
      showSeg = true,
      heroTitle = 'Entrar a Credo',
      heroSub = 'Tu espacio de fe y comunidad',
      heroBeforeSeg = true,
      showBack = false,
      onBack = null,
    } = {}) => {
      const topBar = container.querySelector(`#${uidPrefix}TopBar`);
      const topBackBtn = container.querySelector(`#${uidPrefix}TopBackBtn`);
      const hairlineTrack = container.querySelector(`#${uidPrefix}HairlineTrack`);
      const heroEl = container.querySelector(`#${uidPrefix}AuthHero`);
      const heroTitleEl = container.querySelector(`#${uidPrefix}HeroTitle`);
      const heroSubEl = container.querySelector(`#${uidPrefix}HeroSub`);
      const modeSegEl = container.querySelector(`#${uidPrefix}ModeSeg`);

      topBackHandler = showBack ? onBack : null;
      if (topBar) topBar.hidden = !showProgress && !showBack;
      if (topBackBtn) topBackBtn.hidden = !showBack;
      if (hairlineTrack) {
        hairlineTrack.hidden = !showProgress;
        hairlineTrack.setAttribute('aria-valuemax', String(total));
        hairlineTrack.setAttribute('aria-valuenow', String(step));
        hairlineTrack.innerHTML = Array.from({ length: total }, (_, idx) => {
          const filled = idx < step;
          return `<span class="auth-hairline-seg${filled ? ' is-filled' : ''}"></span>`;
        }).join('');
      }
      if (heroEl) {
        heroEl.hidden = !showHero;
        heroEl.classList.toggle('auth-hero--compact', !heroBeforeSeg);
      }
      if (heroTitleEl) heroTitleEl.textContent = heroTitle;
      if (heroSubEl) heroSubEl.textContent = heroSub;
      if (modeSegEl) {
        modeSegEl.hidden = !showSeg;
        modeSegEl.style.order = heroBeforeSeg ? '3' : '2';
      }
      if (heroEl) {
        heroEl.style.order = heroBeforeSeg ? '2' : '3';
      }
    };

    const render = (animateDir = 0) => {
      stopCamera();
      const isReg = mode === 'register';
      const isRec = mode === 'recover';
      const isClergy = roleKind === 'clergy';
      const tpl = getSelectedTemplate();

      // Mount top chrome + segmented pill bar ONCE so Liquid Glass pill glides continuously between Iniciar sesión & Crear cuenta!
      let modeSeg = container.querySelector(`#${uidPrefix}ModeSeg`);
      let authStage = container.querySelector(`#${uidPrefix}AuthStage`);
      if (!modeSeg || !authStage) {
        container.innerHTML = `
          <div class="auth-shell-root">
            <div class="auth-top-bar" id="${uidPrefix}TopBar" style="order:1">
              <button type="button" class="auth-top-back" id="${uidPrefix}TopBackBtn" aria-label="Volver" hidden>${ICON_CHEVRON_LEFT}</button>
              <div class="auth-hairline-track" id="${uidPrefix}HairlineTrack" role="progressbar" aria-label="Progreso" aria-valuemin="1" aria-valuemax="2" aria-valuenow="1"></div>
            </div>

            <div class="auth-hero" id="${uidPrefix}AuthHero" style="order:2">
              <img class="auth-hero-icon" src="/icons/credo-192.png?v=88" alt="Credo" width="60" height="60" />
              <h1 class="auth-hero-title" id="${uidPrefix}HeroTitle">Entrar a Credo</h1>
              <p class="auth-hero-sub" id="${uidPrefix}HeroSub">Tu espacio de fe y comunidad</p>
            </div>

            <div class="segmented auth-mode-seg" id="${uidPrefix}ModeSeg" style="order:3"${isRec ? ' hidden' : ''}>
              <button type="button" class="seg-btn${!isReg ? ' is-active' : ''}" data-amode="login">Iniciar sesión</button>
              <button type="button" class="seg-btn${isReg ? ' is-active' : ''}" data-amode="register">Crear cuenta</button>
            </div>

            <div id="${uidPrefix}AuthStage" style="order:4"></div>
          </div>
        `;
        modeSeg = container.querySelector(`#${uidPrefix}ModeSeg`);
        authStage = container.querySelector(`#${uidPrefix}AuthStage`);
        attachSegSpringPills(container);
        container.querySelector(`#${uidPrefix}TopBackBtn`)?.addEventListener('click', () => {
          topBackHandler?.();
        });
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

      if (isRec) {
        updateTopChrome({
          showProgress: false,
          showHero: false,
          showSeg: false,
          showBack: false,
        });
      } else if (!isReg) {
        updateTopChrome({
          step: 1,
          total: 2,
          showProgress: true,
          showHero: true,
          showSeg: true,
          heroTitle: 'Entrar a Credo',
          heroSub: 'Tu espacio de fe y comunidad',
          heroBeforeSeg: true,
          showBack: false,
        });
      } else {
        updateTopChrome({
          step: 1,
          total: 4,
          showProgress: true,
          showHero: true,
          showSeg: true,
          heroTitle: 'Crea tu cuenta',
          heroSub: 'Elige cómo quieres unirte a la comunidad',
          heroBeforeSeg: true,
          showBack: false,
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
          <form id="${uidPrefix}LoginForm" class="auth-wiz-form" novalidate>
            <section class="auth-wiz-step" id="${uidPrefix}LogStep1" data-lstep="1">
              <button type="button" class="credo-google-btn" id="${uidPrefix}LogGoogleBtn">${ICON_GOOGLE}<span>Continuar con Google</span></button>
              <div class="credo-oauth-divider"><span>o inicia sesión con tu correo</span></div>

              <div class="field">
                <label for="${uidPrefix}LogId">Correo o usuario</label>
                <input id="${uidPrefix}LogId" name="identifier" type="text" value="${this.esc(prefillLoginIdentifier)}" placeholder="tu@correo.com" required autocomplete="username" enterkeyhint="next" autocorrect="off" autocapitalize="none" spellcheck="false" />
              </div>
              <div class="field">
                <label for="${uidPrefix}LogPass">Contraseña</label>
                <div class="pass-wrap">
                  <input id="${uidPrefix}LogPass" name="password" type="password" placeholder="••••••••" required autocomplete="current-password" enterkeyhint="next" />
                  <button type="button" class="pass-toggle-btn" data-toggle-pass="${uidPrefix}LogPass" aria-pressed="false">Mostrar</button>
                </div>
              </div>
              <div class="credo-forgot-row">
                <button type="button" class="credo-forgot-btn" id="${uidPrefix}ForgotBtn">¿Olvidaste tu contraseña?</button>
              </div>
              <div id="${uidPrefix}LogStep1Err" class="claim-form-err" hidden role="alert"></div>
              <button type="button" class="btn btn-gold btn-block auth-cta-pill" id="${uidPrefix}LogNextBtn">Siguiente</button>
            </section>

            <section class="auth-wiz-step" id="${uidPrefix}LogStep2" data-lstep="2" hidden>
              <div class="auth-wiz-header">
                <h2 class="auth-wiz-head" id="${uidPrefix}LogStep2Head" tabindex="-1">Último paso</h2>
                <p class="auth-wiz-sub" id="${uidPrefix}LogStep2Sub">Confirma para completar tu acceso a Credo</p>
              </div>
              ${this._buildLegalSummaryCardsHtml(`${uidPrefix}Log`)}
              <div class="field" id="${uidPrefix}Log2faWrap" hidden>
                <label for="${uidPrefix}Log2fa">Código A2F (Google Authenticator)</label>
                <input id="${uidPrefix}Log2fa" name="totp_code" type="text" inputmode="numeric" maxlength="12" autocomplete="one-time-code" enterkeyhint="done" placeholder="000000" />
              </div>
              <div id="${uidPrefix}LogErr" class="claim-form-err" hidden role="alert"></div>
              <div class="auth-wiz-nav">
                <button type="button" class="btn btn-soft auth-wiz-back" id="${uidPrefix}LogBackBtn">Atrás</button>
                <button type="submit" class="btn btn-gold auth-wiz-submit auth-cta-pill" id="${uidPrefix}LogSubmit">Entrar a Credo</button>
              </div>
            </section>
          </form>
        ` : `
          <form id="${uidPrefix}RegForm" class="credo-reg-form auth-wiz-form" novalidate>
            <!-- STEP 1: CLEAN PROFILE SELECTION + GOOGLE AT TOP (NO CAMERA CLUTTER) -->
            <section class="auth-wiz-step" id="${uidPrefix}RegStep1" data-rstep="1">
              <button type="button" class="credo-google-btn" id="${uidPrefix}RegGoogleBtn">${ICON_GOOGLE}<span>Continuar con Google</span></button>
              <div class="credo-oauth-divider"><span>o elige tu tipo de perfil</span></div>

              <div class="auth-role-stack" role="group" aria-label="Tipo de perfil">
                <button type="button" class="auth-role-card" data-rkind="lay" aria-pressed="${!isClergy}">
                  <span class="auth-role-ico" aria-hidden="true">${ICON_LAY}</span>
                  <span class="auth-role-copy">
                    <strong>Fiel Laico</strong>
                    <small>Comunidad, oración y perfil verificado</small>
                  </span>
                  <span class="auth-role-radio" aria-hidden="true">${ICON_ROLE_CHECK}</span>
                </button>
                <button type="button" class="auth-role-card" data-rkind="clergy" aria-pressed="${isClergy}">
                  <span class="auth-role-ico" aria-hidden="true">${ICON_CLERGY}</span>
                  <span class="auth-role-copy">
                    <strong>Clero / Consagrados</strong>
                    <small>Sacerdotes, diáconos, religiosas e iglesias</small>
                  </span>
                  <span class="auth-role-radio" aria-hidden="true">${ICON_ROLE_CHECK}</span>
                </button>
              </div>

              <button type="button" class="btn btn-gold btn-block auth-cta-pill" id="${uidPrefix}RegNext1Btn">Siguiente</button>
            </section>

            <!-- STEP 2: DEDICATED APPLE-WALLET IDENTITY VERIFICATION -->
            <section class="auth-wiz-step" id="${uidPrefix}RegStep2" data-rstep="2" hidden>
              <div class="auth-wiz-header">
                <h2 class="auth-wiz-head" id="${uidPrefix}RegStep2Head" tabindex="-1">Verifica tu identidad</h2>
                <p class="auth-wiz-sub" id="${uidPrefix}MoldInstr">Fotografía el frente de tu documento oficial</p>
              </div>

              <div class="auth-clergy-box" id="${uidPrefix}ClergyFieldsBox"${isClergy ? '' : ' hidden'}>
                <div class="auth-clergy-notice">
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
                  <input id="${uidPrefix}RegOffice" name="current_office_title" type="text" placeholder="Ej. Parroquia San Juan Bautista" />
                </div>
              </div>

              <div class="auth-id-stage" id="${uidPrefix}IdStepCard">
                <div class="auth-country-pill">
                  <span class="auth-country-ico" aria-hidden="true">${ICON_GLOBE}</span>
                  <select id="${uidPrefix}CountrySel" name="country_code" class="auth-country-select" aria-label="País del documento">
                    ${buildCountryOptionsHtml(idCatalog.countries, selectedCountry)}
                  </select>
                  <svg class="auth-country-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                </div>

                <!-- Clean Obsidian Document Scanner Viewfinder -->
                <div class="id-viewfinder auth-id-scanner" id="${uidPrefix}IdViewfinder" style="aspect-ratio:${Number(tpl?.card_aspect_ratio) || 1.586}">
                  <div class="auth-id-silhouette" aria-hidden="true">
                    <div class="auth-id-sil-bar"></div>
                    <div class="auth-id-sil-row">
                      <div class="auth-id-sil-photo"></div>
                      <div class="auth-id-sil-lines"><span></span><span></span><span></span></div>
                    </div>
                  </div>
                  <div class="auth-id-beam" aria-hidden="true"></div>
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

                <div class="id-cam-actions" id="${uidPrefix}IdCamBar" hidden>
                  <button type="button" class="btn btn-gold id-btn-inline" id="${uidPrefix}IdCamSnapBtn">${SVG.shutter}<span>Capturar</span></button>
                  <button type="button" class="btn-ghost-sm" id="${uidPrefix}IdCamCloseBtn">Cancelar</button>
                </div>

                <div class="auth-id-actions" id="${uidPrefix}IdActionRow">
                  <button type="button" class="auth-id-btn auth-id-btn--primary" id="${uidPrefix}IdCamOpenBtn">${SVG.camera}<span>Tomar foto</span></button>
                  <button type="button" class="auth-id-btn auth-id-btn--neutral" id="${uidPrefix}IdUploadBtn">${ICON_GALLERY_SM}<span>Subir imagen</span></button>
                </div>
                <input id="${uidPrefix}IdPhotoFile" type="file" accept="image/*" hidden />

                <div id="${uidPrefix}IdStatus" hidden></div>
                <div id="${uidPrefix}IdChecks" class="id-checks-grid" hidden></div>
                <div id="${uidPrefix}SuggestCountryWrap" hidden></div>
              </div>

              <!-- Calm Face-ID next-step teaser (expands automatically after ID scan) -->
              <div class="auth-selfie-teaser" id="${uidPrefix}SelfieTeaserRow">
                ${SVG.faceId}
                <span>Siguiente paso: comprobación facial (selfie)</span>
              </div>

              <!-- Progressive Selfie Verification Card (revealed after ID scan) -->
              <div class="id-step-card id-step-card--locked" id="${uidPrefix}SelfieStepCard" hidden>
                <div class="id-step-head">
                  <span class="id-step-num" id="${uidPrefix}Step2Badge">2</span>
                  <div>
                    <div class="id-step-title">Comprobación facial</div>
                    <div class="id-step-sub">Toma una selfie para confirmar que eres el titular y aplicar tus datos.</div>
                  </div>
                </div>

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
                <input id="${uidPrefix}SelfieFile" type="file" accept="image/*" hidden />

                <div id="${uidPrefix}SelfieStatus" hidden></div>
              </div>

              <!-- Progressive Extracted Identity Fields (revealed after ID scan / manual review) -->
              <div class="id-extracted-card" id="${uidPrefix}VerifiedFieldsCard" hidden>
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

              <div id="${uidPrefix}RegStep2IdErr" class="claim-form-err" hidden role="alert"></div>
              <div class="auth-wiz-nav">
                <button type="button" class="btn btn-soft auth-wiz-back" id="${uidPrefix}RegBack2Btn">Atrás</button>
                <button type="button" class="btn btn-gold auth-wiz-next auth-cta-pill" id="${uidPrefix}RegNext2Btn">Siguiente</button>
              </div>
            </section>

            <!-- STEP 3: DEDICATED ACCOUNT CREDENTIALS -->
            <section class="auth-wiz-step" id="${uidPrefix}RegStep3" data-rstep="3" hidden>
              <div class="auth-wiz-header">
                <h2 class="auth-wiz-head" id="${uidPrefix}RegStep3Head" tabindex="-1">Tus datos de acceso</h2>
                <p class="auth-wiz-sub">Protege tu cuenta con tu teléfono, correo y clave</p>
              </div>

              <div class="field" id="${uidPrefix}PhoneGroup">
                <label for="${uidPrefix}RegPhone">Teléfono</label>
                <input
                  id="${uidPrefix}RegPhone"
                  name="phone"
                  type="tel"
                  required
                  autocomplete="tel"
                  enterkeyhint="next"
                  aria-invalid="false"
                  placeholder="+1 809 555 0142"
                />
                <div id="${uidPrefix}PhoneErr" class="field-error-msg">
                  ${SVG.alert}<span>Ingresa un número de teléfono válido.</span>
                </div>
              </div>

              <div class="field" id="${uidPrefix}EmailGroup">
                <label for="${uidPrefix}RegEmail">Correo electrónico</label>
                <div class="auth-email-combo">
                  <input
                    id="${uidPrefix}RegEmail"
                    name="email"
                    type="email"
                    required
                    autocomplete="username"
                    spellcheck="false"
                    enterkeyhint="next"
                    aria-invalid="false"
                    placeholder="maria@correo.com"
                  />
                  <button type="button" class="auth-email-pill-btn" id="${uidPrefix}SendEmailOtpBtn">Enviar código</button>
                </div>
                <p class="auth-field-helper">Enviaremos un código de 6 dígitos</p>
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
                <label for="${uidPrefix}RegPass">Contraseña</label>
                <div class="pass-wrap">
                  <input
                    id="${uidPrefix}RegPass"
                    name="password"
                    type="password"
                    minlength="6"
                    required
                    autocomplete="new-password"
                    enterkeyhint="next"
                    aria-invalid="false"
                    placeholder="••••••••"
                  />
                  <button type="button" class="pass-toggle-btn" data-toggle-pass="${uidPrefix}RegPass" aria-pressed="false">Mostrar</button>
                </div>
                <div class="auth-pass-strength" aria-hidden="true">
                  <span class="auth-pass-strength-fill" id="${uidPrefix}PassStrengthFill"></span>
                </div>
                <p class="auth-field-helper">Mínimo 6 caracteres</p>
                <div id="${uidPrefix}PassErr" class="field-error-msg">
                  ${SVG.alert}<span>La contraseña debe tener al menos 6 caracteres.</span>
                </div>
              </div>

              <div id="${uidPrefix}RegStep3Err" class="claim-form-err" hidden role="alert"></div>
              <div class="auth-wiz-nav">
                <button type="button" class="btn btn-soft auth-wiz-back" id="${uidPrefix}RegBack3Btn">Atrás</button>
                <button type="button" class="btn btn-gold auth-wiz-next auth-cta-pill" id="${uidPrefix}RegNext3Btn">Siguiente</button>
              </div>
            </section>

            <!-- STEP 4: FINAL TERMS & 4-LINE BLUE LEGAL SUMMARIES -->
            <section class="auth-wiz-step" id="${uidPrefix}RegStep4" data-rstep="4" hidden>
              <div class="auth-wiz-header">
                <h2 class="auth-wiz-head" id="${uidPrefix}RegStep4Head" tabindex="-1">Último paso</h2>
                <p class="auth-wiz-sub" id="${uidPrefix}RegStep4Sub">Confirma para crear tu cuenta y entrar a Credo</p>
              </div>
              ${this._buildLegalSummaryCardsHtml(`${uidPrefix}Reg`, { includeIdentityOath: true })}
              <div id="${uidPrefix}RegGlobalErr" class="claim-form-err" hidden role="alert"></div>
              <div id="${uidPrefix}LiveAnnouncer" class="visually-hidden" aria-live="polite"></div>
              <div class="auth-wiz-nav">
                <button type="button" class="btn btn-soft auth-wiz-back" id="${uidPrefix}RegBack4Btn">Atrás</button>
                <button type="submit" class="btn btn-gold auth-wiz-submit auth-cta-pill" id="${uidPrefix}RegSubmit">
                  ${isClergy ? 'Enviar solicitud verificada' : 'Entrar a Credo'}
                </button>
              </div>
            </section>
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

      const clergyBox = container.querySelector(`#${uidPrefix}ClergyFieldsBox`);
      container.querySelectorAll('[data-rkind]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.dataset.rkind === roleKind) return;
          roleKind = btn.dataset.rkind;
          container.querySelectorAll('[data-rkind]').forEach((b) => {
            b.setAttribute('aria-pressed', String(b.dataset.rkind === roleKind));
          });
          if (clergyBox) clergyBox.hidden = roleKind !== 'clergy';
          const regSub = container.querySelector(`#${uidPrefix}RegSubmit`);
          if (regSub && regSub.textContent !== 'Continuar con Google') {
            regSub.textContent = roleKind === 'clergy' ? 'Enviar solicitud verificada' : 'Entrar a Credo';
          }
          this.springs?.springPopElement(btn, 1.02);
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
        let logStep = 1;
        let pendingAuthMethod = pendingGoogleIdToken ? 'google' : 'password';
        const step1El = container.querySelector(`#${uidPrefix}LogStep1`);
        const step2El = container.querySelector(`#${uidPrefix}LogStep2`);
        const step2Head = container.querySelector(`#${uidPrefix}LogStep2Head`);
        const step2Sub = container.querySelector(`#${uidPrefix}LogStep2Sub`);
        const step1Err = container.querySelector(`#${uidPrefix}LogStep1Err`);
        const errBox = container.querySelector(`#${uidPrefix}LogErr`);
        const logGoogleBtn = container.querySelector(`#${uidPrefix}LogGoogleBtn`);
        const logNextBtn = container.querySelector(`#${uidPrefix}LogNextBtn`);
        const logBackBtn = container.querySelector(`#${uidPrefix}LogBackBtn`);
        const subBtn = container.querySelector(`#${uidPrefix}LogSubmit`);
        const logIdInp = container.querySelector(`#${uidPrefix}LogId`);
        const logPassInp = container.querySelector(`#${uidPrefix}LogPass`);

        const syncStep2Copy = () => {
          const isGoogle = pendingAuthMethod === 'google' || Boolean(pendingGoogleIdToken);
          if (step2Sub) {
            step2Sub.textContent = isGoogle
              ? 'Un paso más para continuar con Google. Marca para aceptar los términos del registro.'
              : 'Marca para confirmar y entrar a Credo';
          }
          if (subBtn) {
            subBtn.textContent = pendingGoogleIdToken
              ? 'Verificar código y entrar'
              : isGoogle
                ? 'Continuar con Google'
                : 'Entrar a Credo';
          }
        };

        const goToLoginStep = (nextStep, dir = 1, { focusTarget } = {}) => {
          logStep = nextStep;
          if (step1El) step1El.hidden = nextStep !== 1;
          if (step2El) step2El.hidden = nextStep !== 2;
          if (step1Err) step1Err.hidden = true;
          if (errBox && !pendingGoogleIdToken) errBox.hidden = true;
          updateTopChrome({
            step: nextStep,
            total: 2,
            showProgress: true,
            showHero: nextStep === 1,
            showSeg: nextStep === 1,
            heroTitle: 'Entrar a Credo',
            heroSub: 'Tu espacio de fe y comunidad',
            heroBeforeSeg: true,
            showBack: nextStep > 1,
            onBack: () => logBackBtn?.click(),
          });
          syncStep2Copy();
          const activeEl = nextStep === 1 ? step1El : step2El;
          if (activeEl) {
            springMorphPanel(activeEl, { xOffset: dir * 18, yOffset: 6 });
          }
          setTimeout(() => {
            if (focusTarget) focusTarget.focus();
            else if (nextStep === 2) step2Head?.focus();
            else logIdInp?.focus();
          }, 40);
        };

        this._bindLegalSummaryCards(loginForm, `${uidPrefix}Log`, () => {
          if (errBox) errBox.hidden = true;
        });

        if (pendingGoogleIdToken) {
          loginForm.querySelectorAll(`#${uidPrefix}LogTermsCards input[type="checkbox"]`).forEach((inp) => {
            inp.checked = true;
          });
          const otpWrap = container.querySelector(`#${uidPrefix}Log2faWrap`);
          const otpInp = container.querySelector(`#${uidPrefix}Log2fa`);
          if (otpWrap) otpWrap.hidden = false;
          goToLoginStep(2, 0, { focusTarget: otpInp });
          if (errBox) {
            errBox.textContent = 'Ingresa el código de 6 dígitos de tu Google Authenticator para completar tu acceso con Google.';
            errBox.hidden = false;
          }
        }

        [logIdInp, logPassInp].forEach((inp) => {
          inp?.addEventListener('input', () => {
            if (step1Err) step1Err.hidden = true;
            if (pendingGoogleIdToken) {
              pendingGoogleIdToken = '';
              pendingAuthMethod = 'password';
            }
          });
          inp?.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (inp === logIdInp && !String(logPassInp?.value || '')) {
              logPassInp?.focus();
            } else {
              advanceLoginStep1();
            }
          });
        });

        container.querySelector(`#${uidPrefix}ForgotBtn`)?.addEventListener('click', () => {
          const typedId = String(logIdInp?.value || '').trim();
          recState.identifier = typedId;
          recState.step = 'request';
          mode = 'recover';
          render(1);
        });

        const advanceLoginStep1 = () => {
          const idVal = String(logIdInp?.value || '').trim();
          const passVal = String(logPassInp?.value || '');
          if (!idVal) {
            if (step1Err) {
              step1Err.textContent = 'Ingresa tu correo electrónico o nombre de usuario.';
              step1Err.hidden = false;
            }
            logIdInp?.focus();
            return;
          }
          if (!passVal) {
            if (step1Err) {
              step1Err.textContent = 'Ingresa tu contraseña para continuar.';
              step1Err.hidden = false;
            }
            logPassInp?.focus();
            return;
          }
          pendingAuthMethod = 'password';
          goToLoginStep(2, 1);
        };

        logNextBtn?.addEventListener('click', advanceLoginStep1);

        logGoogleBtn?.addEventListener('click', () => {
          pendingAuthMethod = 'google';
          goToLoginStep(2, 1);
        });

        logBackBtn?.addEventListener('click', () => {
          pendingGoogleIdToken = '';
          pendingAuthMethod = 'password';
          const otpWrap = container.querySelector(`#${uidPrefix}Log2faWrap`);
          if (otpWrap) otpWrap.hidden = true;
          goToLoginStep(1, -1);
        });

        loginForm.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          if (logStep === 1) {
            advanceLoginStep1();
            return;
          }
          const legalCheck = this._validateLegalSummaryCards(loginForm, `${uidPrefix}Log`);
          if (!legalCheck.ok) {
            if (errBox) {
              errBox.textContent = 'Marca la casilla para aceptar los términos del registro y continuar.';
              errBox.hidden = false;
            }
            legalCheck.firstMissing?.focus();
            return;
          }
          if (errBox) errBox.hidden = true;
          const fd = new FormData(loginForm);
          const origLabel = subBtn ? subBtn.textContent : d.profile.signIn;
          if (subBtn) {
            subBtn.disabled = true;
            subBtn.textContent = pendingAuthMethod === 'google' && !pendingGoogleIdToken
              ? 'Conectando con Google…'
              : 'Verificando…';
          }
          try {
            const res = pendingGoogleIdToken
              ? await this.authenticateWithGoogle({
                  termsAccepted: true,
                  totpCode: String(fd.get('totp_code') || '').trim(),
                  cachedIdToken: pendingGoogleIdToken,
                })
              : pendingAuthMethod === 'google'
                ? await this.authenticateWithGoogle({ termsAccepted: true })
                : await this.api('/api/v1/auth/login', {
                    method: 'POST',
                    body: {
                      identifier: fd.get('identifier'),
                      password: fd.get('password'),
                      totp_code: String(fd.get('totp_code') || '').trim(),
                      terms_accepted: true,
                    },
                  });
            if (res?.cancelled) {
              if (subBtn) {
                subBtn.disabled = false;
                subBtn.textContent = origLabel;
              }
              return;
            }
            if (res?.requires_2fa) {
              if (res.idToken) pendingGoogleIdToken = res.idToken;
              const otpWrap = container.querySelector(`#${uidPrefix}Log2faWrap`);
              const otpInp = container.querySelector(`#${uidPrefix}Log2fa`);
              if (otpWrap) otpWrap.hidden = false;
              syncStep2Copy();
              if (errBox) {
                errBox.textContent = res.message || 'Ingresa tu código A2F de Google Authenticator.';
                errBox.hidden = false;
              }
              if (subBtn) subBtn.disabled = false;
              otpInp?.focus();
              return;
            }
            pendingGoogleIdToken = '';
            this._applySession(res);
            onAuthenticated?.(res);
          } catch (err) {
            if (errBox) {
              errBox.textContent = this.formatSpanishError(err) || 'Credenciales incorrectas.';
              errBox.hidden = false;
            }
            if (subBtn) {
              subBtn.disabled = false;
              subBtn.textContent = origLabel;
            }
          }
        });
        return;
      }

      const regForm = container.querySelector(`#${uidPrefix}RegForm`);
      if (!regForm) return;

      let regStep = 1;
      let regViaGoogle = false;
      const regStep1El = container.querySelector(`#${uidPrefix}RegStep1`);
      const regStep2El = container.querySelector(`#${uidPrefix}RegStep2`);
      const regStep3El = container.querySelector(`#${uidPrefix}RegStep3`);
      const regStep4El = container.querySelector(`#${uidPrefix}RegStep4`);
      const regStep2Head = container.querySelector(`#${uidPrefix}RegStep2Head`);
      const regStep3Head = container.querySelector(`#${uidPrefix}RegStep3Head`);
      const regStep4Head = container.querySelector(`#${uidPrefix}RegStep4Head`);
      const regStep4Sub = container.querySelector(`#${uidPrefix}RegStep4Sub`);
      const regStep2IdErr = container.querySelector(`#${uidPrefix}RegStep2IdErr`);
      const regStep3Err = container.querySelector(`#${uidPrefix}RegStep3Err`);
      const regNext1Btn = container.querySelector(`#${uidPrefix}RegNext1Btn`);
      const regBack2Btn = container.querySelector(`#${uidPrefix}RegBack2Btn`);
      const regNext2Btn = container.querySelector(`#${uidPrefix}RegNext2Btn`);
      const regBack3Btn = container.querySelector(`#${uidPrefix}RegBack3Btn`);
      const regNext3Btn = container.querySelector(`#${uidPrefix}RegNext3Btn`);
      const regBack4Btn = container.querySelector(`#${uidPrefix}RegBack4Btn`);
      const regOathCard = container.querySelector(`#${uidPrefix}RegTermsCards [data-oath-card]`);
      const regSubmitBtnEarly = container.querySelector(`#${uidPrefix}RegSubmit`);
      const selfieTeaserRow = container.querySelector(`#${uidPrefix}SelfieTeaserRow`);
      const verifiedFieldsCard = container.querySelector(`#${uidPrefix}VerifiedFieldsCard`);
      const passStrengthFill = container.querySelector(`#${uidPrefix}PassStrengthFill`);

      const goToRegStep = (nextStep, dir = 1) => {
        if (regStep === 2 && nextStep !== 2) stopCamera();
        regStep = nextStep;
        if (regStep1El) regStep1El.hidden = nextStep !== 1;
        if (regStep2El) regStep2El.hidden = nextStep !== 2;
        if (regStep3El) regStep3El.hidden = nextStep !== 3;
        if (regStep4El) regStep4El.hidden = nextStep !== 4;
        if (regStep2IdErr) regStep2IdErr.hidden = true;
        if (regStep3Err) regStep3Err.hidden = true;
        const gErr = container.querySelector(`#${uidPrefix}RegGlobalErr`);
        if (gErr) gErr.hidden = true;
        if (regOathCard) regOathCard.hidden = regViaGoogle;
        if (regStep4Sub) {
          regStep4Sub.textContent = regViaGoogle
            ? 'Un paso más para continuar con Google. Revisa y acepta estos resúmenes breves.'
            : 'Revisa estos resúmenes breves y marca para entrar a Credo';
        }
        if (regSubmitBtnEarly) {
          regSubmitBtnEarly.textContent = regViaGoogle
            ? 'Continuar con Google'
            : roleKind === 'clergy'
              ? 'Enviar solicitud verificada'
              : 'Entrar a Credo';
        }
        updateTopChrome({
          step: nextStep,
          total: 4,
          showProgress: true,
          showHero: nextStep === 1,
          showSeg: nextStep === 1,
          heroTitle: 'Crea tu cuenta',
          heroSub: 'Elige cómo quieres unirte a la comunidad',
          heroBeforeSeg: true,
          showBack: nextStep > 1,
          onBack: () => {
            if (regStep === 4) regBack4Btn?.click();
            else if (regStep === 3) regBack3Btn?.click();
            else if (regStep === 2) regBack2Btn?.click();
          },
        });
        const activeEl =
          nextStep === 1 ? regStep1El : nextStep === 2 ? regStep2El : nextStep === 3 ? regStep3El : regStep4El;
        if (activeEl) springMorphPanel(activeEl, { xOffset: dir * 18, yOffset: 6 });
        setTimeout(() => {
          if (nextStep === 2) regStep2Head?.focus();
          else if (nextStep === 3) regStep3Head?.focus();
          else if (nextStep === 4) regStep4Head?.focus();
        }, 40);
      };

      const regGoogleBtn = container.querySelector(`#${uidPrefix}RegGoogleBtn`);
      regGoogleBtn?.addEventListener('click', () => {
        regViaGoogle = true;
        goToRegStep(4, 1);
      });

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
        selfieStepCard.hidden = true;
        if (verifiedFieldsCard) verifiedFieldsCard.hidden = true;
        if (selfieTeaserRow) selfieTeaserRow.hidden = false;
        idStepCard.classList.remove('id-step-card--done');
        if (step1Badge) step1Badge.textContent = '1';
        if (step2Badge) step2Badge.textContent = '2';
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
          idViewfinder.style.aspectRatio = String(Number(curTpl?.card_aspect_ratio) || 1.586);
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
            if (step1Badge) step1Badge.innerHTML = SVG.check;
            setPill(idStatus, 'ok', SVG.shieldOk, res.message);

            verifiedFieldsHead.innerHTML = `${SVG.lock}<span>Datos leídos (${this.esc(lastExtracted?.country_name || '')}) · confirma tu selfie</span>`;

            // Reveal progressive Selfie + Extracted Fields cards cleanly
            if (selfieTeaserRow) selfieTeaserRow.hidden = true;
            selfieStepCard.hidden = false;
            if (verifiedFieldsCard) verifiedFieldsCard.hidden = false;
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
              if (verifiedFieldsCard) verifiedFieldsCard.hidden = false;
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
          idPhotoFile?.setAttribute('capture', 'environment');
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
          idPhotoFile?.setAttribute('capture', 'environment');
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

      idUploadBtn?.addEventListener('click', () => {
        idPhotoFile?.removeAttribute('capture');
        idPhotoFile?.click();
      });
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
          selfieFile?.setAttribute('capture', 'user');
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
          selfieFile?.setAttribute('capture', 'user');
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

      selfieUploadBtn?.addEventListener('click', () => {
        selfieFile?.removeAttribute('capture');
        selfieFile?.click();
      });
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

      this._bindLegalSummaryCards(regForm, `${uidPrefix}Reg`, () => {
        if (globalErr) globalErr.hidden = true;
      });

      const regPassInp = container.querySelector(`#${uidPrefix}RegPass`);
      regPassInp?.addEventListener('input', () => {
        if (!passStrengthFill) return;
        const val = String(regPassInp.value || '');
        const pct = Math.min(100, Math.round((val.length / 10) * 100));
        passStrengthFill.style.width = `${val.length ? Math.max(14, pct) : 0}%`;
        passStrengthFill.classList.toggle('is-strong', val.length >= 8);
      });

      const validateRegStep2Id = () => {
        if (regStep2IdErr) regStep2IdErr.hidden = true;
        if (roleKind === 'clergy') {
          const officeInp = container.querySelector(`#${uidPrefix}RegOffice`);
          if (!String(officeInp?.value || '').trim()) {
            if (regStep2IdErr) {
              regStep2IdErr.textContent = 'Indica tu parroquia, diócesis o congregación para continuar.';
              regStep2IdErr.hidden = false;
            }
            officeInp?.focus();
            return false;
          }
        }
        if (!identityProofToken && !manualMode) {
          if (regStep2IdErr) {
            regStep2IdErr.textContent = !scanToken
              ? 'Fotografía o sube el frente de tu documento de identidad para continuar.'
              : 'Toma o sube tu selfie para confirmar tu rostro y cargar tus datos.';
            regStep2IdErr.hidden = false;
          }
          (!scanToken ? idStepCard : selfieStepCard)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return false;
        }
        const cleanName = String(nameInput?.value || '').trim();
        const cleanDoc = String(cedulaInput?.value || '').trim();
        if (cleanName.split(/\s+/).filter(Boolean).length < 2) {
          if (verifiedFieldsCard) verifiedFieldsCard.hidden = false;
          nameGroup?.classList.add('field--mismatch');
          linkAriaError(nameInput, `${uidPrefix}NameErr`, true);
          nameInput?.focus();
          return false;
        }
        if (!cleanDoc) {
          if (verifiedFieldsCard) verifiedFieldsCard.hidden = false;
          cedulaGroup?.classList.add('field--mismatch');
          linkAriaError(cedulaInput, `${uidPrefix}CedulaErr`, true);
          cedulaInput?.focus();
          return false;
        }
        return true;
      };

      const validateRegStep3Creds = () => {
        if (regStep3Err) regStep3Err.hidden = true;
        const pInp = container.querySelector(`#${uidPrefix}RegPhone`);
        const eInp = container.querySelector(`#${uidPrefix}RegEmail`);
        const pwInp = container.querySelector(`#${uidPrefix}RegPass`);
        const cleanPhone = String(pInp?.value || '').trim();
        const cleanEmail = String(eInp?.value || '').trim();
        const cleanPass = String(pwInp?.value || '');
        if (cleanPhone.replace(/\D/g, '').length < 8) {
          linkAriaError(pInp, `${uidPrefix}PhoneErr`, true);
          pInp?.focus();
          return false;
        }
        if (!cleanEmail.includes('@')) {
          linkAriaError(eInp, `${uidPrefix}EmailErr`, true);
          eInp?.focus();
          return false;
        }
        if (this._emailOtpStatus?.required_for_register && !emailVerificationToken) {
          if (regStep3Err) {
            regStep3Err.textContent = 'Verifica tu correo electrónico con el código de 6 dígitos antes de continuar.';
            regStep3Err.hidden = false;
          }
          sendEmailOtpBtn?.focus();
          return false;
        }
        if (cleanPass.length < 6) {
          linkAriaError(pwInp, `${uidPrefix}PassErr`, true);
          pwInp?.focus();
          return false;
        }
        return true;
      };

      regNext1Btn?.addEventListener('click', () => {
        regViaGoogle = false;
        goToRegStep(2, 1);
      });
      regBack2Btn?.addEventListener('click', () => {
        goToRegStep(1, -1);
      });
      regNext2Btn?.addEventListener('click', () => {
        if (!validateRegStep2Id()) return;
        regViaGoogle = false;
        goToRegStep(3, 1);
      });
      regBack3Btn?.addEventListener('click', () => {
        goToRegStep(2, -1);
      });
      regNext3Btn?.addEventListener('click', () => {
        if (!validateRegStep3Creds()) return;
        regViaGoogle = false;
        goToRegStep(4, 1);
      });
      regPassInp?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        regNext3Btn?.click();
      });
      regBack4Btn?.addEventListener('click', () => {
        if (regViaGoogle) {
          regViaGoogle = false;
          goToRegStep(1, -1);
        } else {
          goToRegStep(3, -1);
        }
      });

      regForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (regStep === 1) {
          regNext1Btn?.click();
          return;
        }
        if (regStep === 2) {
          regNext2Btn?.click();
          return;
        }
        if (regStep === 3) {
          regNext3Btn?.click();
          return;
        }

        globalErr.hidden = true;
        const legalCheck = this._validateLegalSummaryCards(regForm, `${uidPrefix}Reg`);
        if (!legalCheck.ok) {
          globalErr.textContent = 'Marca la casilla para aceptar los términos del registro y continuar.';
          globalErr.hidden = false;
          legalCheck.firstMissing?.focus();
          return;
        }

        if (regViaGoogle) {
          submitBtn.disabled = true;
          const origLabel = submitBtn.textContent;
          submitBtn.textContent = 'Conectando con Google…';
          try {
            const res = await this.authenticateWithGoogle({ termsAccepted: true });
            if (res?.cancelled) {
              submitBtn.disabled = false;
              submitBtn.textContent = origLabel;
              return;
            }
            if (res?.requires_2fa) {
              pendingGoogleIdToken = res.idToken || '';
              mode = 'login';
              render(-1);
              return;
            }
            stopCamera();
            this._applySession(res);
            onAuthenticated?.(res);
          } catch (err) {
            globalErr.textContent = this.formatSpanishError(err) || 'No se pudo completar el registro con Google.';
            globalErr.hidden = false;
            submitBtn.disabled = false;
            submitBtn.textContent = origLabel;
          }
          return;
        }

        if (!validateRegStep2Id()) {
          goToRegStep(2, -1);
          return;
        }
        if (!validateRegStep3Creds()) {
          goToRegStep(3, -1);
          return;
        }

        const fd = new FormData(regForm);
        const cleanName = String(fd.get('full_name') || '').trim();
        const cleanPhone = String(fd.get('phone') || '').trim();
        const cleanEmail = String(fd.get('email') || '').trim();
        const cleanPass = String(fd.get('password') || '');
        const cleanDoc = String(fd.get('cedula') || '').trim();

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
              ecclesiastical_rank: roleKind === 'clergy' ? (fd.get('ecclesiastical_rank') || 'priest') : 'lay',
              current_office_title: roleKind === 'clergy' ? (fd.get('current_office_title') || '') : '',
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
        <span class="avatar" style="--av-sz:56px;--av-bg:${this.esc(this.safeCssColor(p.avatar_color, '#0F1E36'))}">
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

  _applySession({ token, user, reactivated = false }) {
    this.token = token;
    this.user = user;
    try {
      localStorage.setItem('credo-token', token);
      if (user) localStorage.setItem('credo-user-cache', JSON.stringify(user));
    } catch {}
    if (reactivated) {
      this.toast('¡Bienvenido de vuelta! Tu cuenta ha sido reactivada.');
    } else {
      this.toast(`Bienvenido, ${user.title_prefix ? user.title_prefix + ' ' : ''}${user.full_name}`);
    }
    this.renderChrome();
    this.navigate();
  }

  logout() {
    this.token = '';
    this.user = null;
    try {
      localStorage.removeItem('credo-token');
      localStorage.removeItem('credo-user-cache');
      localStorage.removeItem('credo-user');
      sessionStorage.removeItem('credo-admin-backup');
    } catch {}
    this.clearLocalCache();
    try { navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_AUTH_CACHE' }); } catch {}
    try { window.CredoNative?.clearOfflineCache?.(); } catch {}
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
          <img src="/icons/credo-192.png?v=88" alt="Credo" width="68" height="68" style="display:block;margin:0 auto" />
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

  async maybeShowLaunchGate() {
    const gate = document.getElementById('credoLaunchGate');
    if (!gate) return;

    const isMobileViewport = window.matchMedia('(max-width: 768px)').matches;
    const device = isMobileViewport ? 'mobile' : 'desktop';

    let splashRes = null;
    try {
      splashRes = await this.api(`/api/v1/platform-ads/splash/active?device=${device}`, { noCache: true });
    } catch {}

    let legacyCfg = null;
    if (!splashRes) {
      try {
        legacyCfg = await this.api('/api/v1/auth/launch-config', { noCache: true });
      } catch {
        legacyCfg = {
          enabled: true,
          video_url: 'https://media.credoapp.tech/credo-media/files/2026/12/bd79b9f7d8fcfbeea669dd2ce963b5bd.mp4',
          video_url_desktop: 'https://media.credoapp.tech/credo-media/files/2026/12/5c7f77f1934b743076bff0fc94908188.mp4',
          video_url_mobile: 'https://media.credoapp.tech/credo-media/files/2026/12/bd79b9f7d8fcfbeea669dd2ce963b5bd.mp4',
          autoplay_with_sound: true,
          headline: 'Bienvenido a Credo',
          subtitle: 'Tu espacio de fe, oración, radio en vivo y comunidad.',
        };
      }
    }

    const preregEnabled = splashRes ? splashRes.prereg_enabled !== false : legacyCfg?.enabled !== false;
    const headlineFallback = splashRes?.headline || legacyCfg?.headline || 'Bienvenido a Credo';
    const subtitleFallback =
      splashRes?.subtitle ||
      legacyCfg?.subtitle ||
      'Tu espacio de fe, oración, radio en vivo y comunidad.';

    const isFrequencyEligible = (ad) => {
      if (!ad?.id) return true;
      const cap = ad.frequency_cap || 'once_per_session';
      if (cap === 'every_visit') return true;
      if (!this.user?.id) {
        const gKey = `credo-splash-seen-${ad.id}-guest`;
        try { return sessionStorage.getItem(gKey) !== '1'; } catch { return true; }
      }
      const uKey = `credo-splash-seen-${ad.id}-u${this.user.id}`;
      if (cap === 'once_per_session') {
        try { return sessionStorage.getItem(uKey) !== '1'; } catch { return true; }
      }
      try {
        const lastTs = Number(localStorage.getItem(uKey) || '0');
        if (!lastTs) return true;
        if (cap === 'once_ever') return false;
        const diffMs = Date.now() - lastTs;
        if (cap === 'once_per_day') return diffMs >= 86400 * 1000;
        if (cap === 'once_per_week') return diffMs >= 7 * 86400 * 1000;
      } catch {}
      return true;
    };

    const markSplashSeen = (ad) => {
      if (!ad?.id) return;
      if (!this.user?.id) {
        try { sessionStorage.setItem(`credo-splash-seen-${ad.id}-guest`, '1'); } catch {}
        return;
      }
      const uKey = `credo-splash-seen-${ad.id}-u${this.user.id}`;
      try { sessionStorage.setItem(uKey, '1'); } catch {}
      try { localStorage.setItem(uKey, String(Date.now())); } catch {}
    };

    const trackSplash = (adId, eventType) => {
      if (!adId) return;
      fetch(`/api/v1/platform-ads/splash/${adId}/event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: JSON.stringify({ event_type: eventType }),
        keepalive: true,
      }).catch(() => {});
    };

    let activeAd = null;
    const adsList = Array.isArray(splashRes?.ads) ? splashRes.ads : [];
    for (const candidate of adsList) {
      if (isFrequencyEligible(candidate)) {
        activeAd = candidate;
        break;
      }
    }

    if (!activeAd && legacyCfg && legacyCfg.enabled !== false) {
      let seenLegacy = false;
      try { seenLegacy = localStorage.getItem('credo-splash-seen-legacy') === '1'; } catch {}
      if (!seenLegacy) {
        activeAd = {
          id: null,
          title: headlineFallback,
          subtitle: subtitleFallback,
          media_type: 'video',
          video_url_desktop: legacyCfg.video_url_desktop || legacyCfg.video_url,
          video_url_mobile: legacyCfg.video_url_mobile || legacyCfg.video_url,
          autoplay_with_sound: legacyCfg.autoplay_with_sound !== false,
          allow_skip: true,
          skip_after_sec: Number(legacyCfg.skip_after_sec || 0),
          auto_advance_on_end: true,
          frequency_cap: 'once_ever',
          show_prereg_after: !this.token,
        };
      }
    }

    let lastSplashAdId = activeAd?.id || null;

    const canShowPreregFallback = !this.token && preregEnabled && sessionStorage.getItem('credo-launch-dismissed') !== '1';
    if (!activeAd && !canShowPreregFallback) return;

    const svgSkip = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>`;
    const svgCam = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>`;
    const svgGallery = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>`;
    const svgUser = `<svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;
    const svgShield = `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`;
    const svgVol = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
    const svgVolMuted = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`;
    const svgBolt = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`;
    const svgRadio = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/></svg>`;

    let activeStream = null;
    let countdownTimer = null;
    const stopCam = () => {
      if (countdownTimer) {
        clearInterval(countdownTimer);
        countdownTimer = null;
      }
      if (activeStream) {
        activeStream.getTracks().forEach((t) => {
          try { t.stop(); } catch {}
        });
        activeStream = null;
      }
    };

    const dismissGate = (rememberSession = true) => {
      stopCam();
      if (rememberSession) {
        try { sessionStorage.setItem('credo-launch-dismissed', '1'); } catch {}
      }
      gate.hidden = true;
      gate.innerHTML = '';
    };

    const renderWelcomeDone = (user, bioRes) => {
      stopCam();
      const firstName = String(user?.full_name || 'Hermano/a').trim().split(/\s+/)[0];
      const faceMsg = bioRes?.face_secured
        ? 'Tu rostro quedó protegido con modelo cifrado de 50 puntos.'
        : 'Tu cuenta quedó creada. Más adelante podrás agregar foto o seguridad extra.';

      gate.innerHTML = `
        <div class="prereg-card prereg-card--done" style="text-align:center;align-items:center">
          <div class="prereg-avatar-ring ${bioRes?.face_secured ? 'is-secured' : ''}">
            ${user?.avatar_url ? `<img src="${this.esc(user.avatar_url)}" alt="" />` : svgUser}
          </div>
          <h2 style="margin:0;font-size:1.6rem;font-weight:800">¡Bienvenido a Credo, ${this.esc(firstName)}!</h2>
          <p style="margin:0;font-size:1.05rem;line-height:1.5;color:var(--label-2)">${this.esc(faceMsg)}</p>
          <div class="prereg-bio-pill is-ok">${svgShield}<span>Listo para ver oraciones, noticias y radio en vivo</span></div>
          <button type="button" class="prereg-submit-btn" id="preregEnterBtn">Entrar a Credo</button>
        </div>
      `;
      gate.querySelector('#preregEnterBtn')?.addEventListener('click', () => {
        dismissGate(true);
        if (!location.hash || location.hash === '#') location.replace('#/feed');
        else this.navigate();
      });
    };

    const renderPreregPanel = () => {
      gate.hidden = false;
      gate.innerHTML = `
        <div class="prereg-card">
          <aside class="prereg-desktop-aside" aria-label="Bienvenida Credo">
            <div class="prereg-aside-brand">
              <img src="/icons/credo-192.png?v=88" alt="Credo" />
              <div>
                <span class="prereg-aside-kicker">PLATAFORMA CATÓLICA</span>
                <h3>Bienvenido a Credo</h3>
              </div>
            </div>
            <p class="prereg-aside-sub">${this.esc(subtitleFallback)}</p>
            <div class="prereg-aside-list">
              <div class="prereg-aside-item">
                <span class="prereg-aside-ico">${svgBolt}</span>
                <div>
                  <strong>Pre-registro en 30 segundos</strong>
                  <span>Solo tu nombre, edad y teléfono para empezar al instante.</span>
                </div>
              </div>
              <div class="prereg-aside-item">
                <span class="prereg-aside-ico">${svgShield}</span>
                <div>
                  <strong>Identidad cifrada con 50 puntos</strong>
                  <span>Tu foto de perfil protege tu cuenta; podrás añadir clave o cédula después.</span>
                </div>
              </div>
              <div class="prereg-aside-item">
                <span class="prereg-aside-ico">${svgRadio}</span>
                <div>
                  <strong>Radio en vivo, Rosario y Noticias</strong>
                  <span>Aire 96 FM, Liturgia del Día y comunidad católica verificada.</span>
                </div>
              </div>
            </div>
            <div class="prereg-aside-foot">Acceso gratuito y seguro · Comunidad Credo</div>
          </aside>

          <div class="prereg-form-pane">
            <div class="prereg-head">
              <img src="/icons/credo-192.png?v=88" alt="Credo" class="prereg-head-mobile-logo" />
              <div>
                <h2>Crea tu cuenta fácil</h2>
                <p>Escribe tus datos básicos para entrar. Podrás activar clave o cédula después.</p>
              </div>
            </div>

            <form id="launchPreregForm" class="prereg-form auth-wiz-form" novalidate>
              <div class="auth-hairline-track auth-hairline-track--prereg" id="preregProgress" role="progressbar" aria-label="Pasos de registro rápido" aria-valuemin="1" aria-valuemax="2" aria-valuenow="1">
                <span class="auth-hairline-seg is-filled" data-pstep-dot="1"></span>
                <span class="auth-hairline-seg" data-pstep-dot="2"></span>
              </div>

              <section class="auth-wiz-step" id="preregStep1" data-pstep="1">
                <button type="button" class="credo-google-btn credo-google-btn--prereg" id="preregGoogleBtn">${ICON_GOOGLE}<span>Continuar con Google</span></button>
                <div class="credo-oauth-divider"><span>o crea tu cuenta fácil</span></div>

                <div class="prereg-field">
                  <label for="preregName">Tu nombre completo</label>
                  <input id="preregName" name="full_name" type="text" required autocomplete="name" enterkeyhint="next" placeholder="Ej. María Altagracia Pérez" />
                </div>

                <div class="prereg-row-2">
                  <div class="prereg-field">
                    <label for="preregAge">Edad</label>
                    <input id="preregAge" name="age" type="number" min="13" max="120" required inputmode="numeric" enterkeyhint="next" placeholder="65" />
                  </div>
                  <div class="prereg-field">
                    <label for="preregWhats">Número de teléfono</label>
                    <input id="preregWhats" name="whatsapp" type="tel" required autocomplete="tel" enterkeyhint="next" placeholder="Ej. 809 555 1234" />
                  </div>
                </div>

                <div class="prereg-photo-box">
                  <div class="prereg-avatar-ring" id="preregAvatarRing">
                    <span id="preregAvatarFallback">${svgUser}</span>
                    <img id="preregAvatarImg" alt="Tu foto de perfil" hidden />
                    <svg id="preregMeshOverlay" class="prereg-mesh-svg" viewBox="0 0 100 100" hidden></svg>
                  </div>

                  <div class="prereg-photo-controls">
                    <div id="preregCamWrap" class="prereg-cam-wrap" hidden>
                      <video id="preregCamVideo" autoplay playsinline muted></video>
                      <div class="prereg-photo-actions">
                        <button type="button" class="prereg-photo-btn" id="preregSnapBtn">${svgCam}<span>Tomar ahora</span></button>
                        <button type="button" class="prereg-photo-btn" id="preregCancelCamBtn">Cancelar</button>
                      </div>
                    </div>

                    <div class="prereg-photo-actions" id="preregPhotoBtns">
                      <button type="button" class="prereg-photo-btn" id="preregCamBtn">${svgCam}<span>Tomar foto</span></button>
                      <button type="button" class="prereg-photo-btn" id="preregGalleryBtn">${svgGallery}<span>Elegir foto</span></button>
                    </div>
                    <input id="preregPhotoFile" type="file" accept="image/*" hidden />

                    <div class="prereg-bio-pill" id="preregBioStatus">
                      ${svgShield}
                      <span>Foto de perfil (si se ve tu rostro, lo protegemos con 50 puntos cifrados)</span>
                    </div>
                  </div>
                </div>

                <div id="preregStep1Err" class="prereg-err" hidden role="alert"></div>
                <button type="button" class="prereg-submit-btn" id="preregNextBtn">Siguiente</button>
              </section>

              <section class="auth-wiz-step" id="preregStep2" data-pstep="2" hidden>
                <div class="auth-wiz-header">
                  <h3 class="auth-wiz-head" id="preregStep2Head" tabindex="-1">Último paso</h3>
                  <p class="auth-wiz-sub" id="preregStep2Sub">Confirma para crear tu cuenta y entrar a Credo.</p>
                </div>
                ${this._buildLegalSummaryCardsHtml('prereg')}
                <div id="preregErr" class="prereg-err" hidden role="alert"></div>
                <div class="auth-wiz-nav">
                  <button type="button" class="btn btn-soft auth-wiz-back" id="preregBackBtn">Atrás</button>
                  <button type="submit" class="prereg-submit-btn auth-wiz-submit" id="preregSubmitBtn">Crear mi cuenta y entrar</button>
                </div>
              </section>
            </form>

            <div class="prereg-alt-links">
              <button type="button" class="prereg-link-btn" id="preregHasAccountBtn">Ya tengo cuenta · Iniciar sesión</button>
              <button type="button" class="prereg-link-btn" id="preregGuestBtn">Entrar como invitado</button>
            </div>
          </div>
        </div>
      `;

      const form = gate.querySelector('#launchPreregForm');
      const nameInput = gate.querySelector('#preregName');
      const ageInput = gate.querySelector('#preregAge');
      const waInput = gate.querySelector('#preregWhats');
      const step1El = gate.querySelector('#preregStep1');
      const step2El = gate.querySelector('#preregStep2');
      const step2Head = gate.querySelector('#preregStep2Head');
      const step2Sub = gate.querySelector('#preregStep2Sub');
      const step1Err = gate.querySelector('#preregStep1Err');
      const errBox = gate.querySelector('#preregErr');
      const nextBtn = gate.querySelector('#preregNextBtn');
      const backBtn = gate.querySelector('#preregBackBtn');
      const submitBtn = gate.querySelector('#preregSubmitBtn');
      const preregDots = [...gate.querySelectorAll('#preregProgress [data-pstep-dot]')];
      let preregStep = 1;
      let preregViaGoogle = false;

      const ring = gate.querySelector('#preregAvatarRing');
      const fallbackEl = gate.querySelector('#preregAvatarFallback');
      const imgEl = gate.querySelector('#preregAvatarImg');
      const meshSvg = gate.querySelector('#preregMeshOverlay');
      const bioPill = gate.querySelector('#preregBioStatus');

      const camWrap = gate.querySelector('#preregCamWrap');
      const camVideo = gate.querySelector('#preregCamVideo');
      const photoBtns = gate.querySelector('#preregPhotoBtns');
      const camBtn = gate.querySelector('#preregCamBtn');
      const galleryBtn = gate.querySelector('#preregGalleryBtn');
      const snapBtn = gate.querySelector('#preregSnapBtn');
      const cancelCamBtn = gate.querySelector('#preregCancelCamBtn');
      const fileInput = gate.querySelector('#preregPhotoFile');

      let photoDataUrl = '';

      const setBioState = (ok, text, points = []) => {
        bioPill.classList.toggle('is-ok', ok);
        bioPill.innerHTML = `${svgShield}<span>${this.esc(text)}</span>`;
        ring.classList.toggle('is-secured', ok);
        if (ok && Array.isArray(points) && points.length > 0) {
          meshSvg.innerHTML = points
            .slice(0, 50)
            .map(([px, py]) => {
              const cx = (18 + Number(px || 0.5) * 64).toFixed(1);
              const cy = (16 + Number(py || 0.5) * 68).toFixed(1);
              return `<circle cx="${cx}" cy="${cy}" r="1.25" fill="#4ADE80" fill-opacity="0.9" />`;
            })
            .join('');
          meshSvg.hidden = false;
        } else {
          meshSvg.hidden = true;
          meshSvg.innerHTML = '';
        }
      };

      const applySelectedPhoto = async (dataUrl) => {
        photoDataUrl = dataUrl;
        imgEl.src = dataUrl;
        imgEl.hidden = false;
        fallbackEl.hidden = true;
        setBioState(false, 'Analizando rostro y generando modelo de 50 puntos…');
        try {
          const res = await this.api('/api/v1/auth/pre-register/analyze-photo', {
            method: 'POST',
            body: { photo_data_url: dataUrl },
          });
          if (res.face_detected && Number(res.points_count || 0) >= 50) {
            setBioState(true, 'Rostro protegido · 50 puntos cifrados listos', res.preview_points || []);
          } else {
            setBioState(false, res.message || 'Foto cargada (sin rostro detectado).');
          }
        } catch {
          setBioState(false, 'Foto cargada. Se procesará al crear tu cuenta.');
        }
      };

      const closeInlineCam = () => {
        stopCam();
        camWrap.hidden = true;
        photoBtns.hidden = false;
      };

      camBtn?.addEventListener('click', async () => {
        if (!navigator.mediaDevices?.getUserMedia) {
          fileInput?.setAttribute('capture', 'user');
          fileInput?.click();
          return;
        }
        try {
          activeStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'user' }, width: { ideal: 960 }, height: { ideal: 960 } },
            audio: false,
          });
          camVideo.srcObject = activeStream;
          await camVideo.play();
          photoBtns.hidden = true;
          camWrap.hidden = false;
        } catch {
          fileInput?.setAttribute('capture', 'user');
          fileInput?.click();
        }
      });

      cancelCamBtn?.addEventListener('click', closeInlineCam);

      snapBtn?.addEventListener('click', async () => {
        const vw = camVideo.videoWidth || 720;
        const vh = camVideo.videoHeight || 720;
        const side = Math.min(vw, vh);
        const sx = Math.floor((vw - side) / 2);
        const sy = Math.floor((vh - side) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 640;
        const ctx = canvas.getContext('2d');
        ctx.translate(640, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(camVideo, sx, sy, side, side, 0, 0, 640, 640);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        closeInlineCam();
        await applySelectedPhoto(dataUrl);
      });

      galleryBtn?.addEventListener('click', () => {
        fileInput?.removeAttribute('capture');
        fileInput?.click();
      });

      fileInput?.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        try {
          const { openAvatarCropper } = await import('./avatar-cropper.js?v=124');
          const cropped = await openAvatarCropper(file, {
            title: 'Encuadrar tu foto',
            outputSize: 640,
            quality: 0.88,
          });
          if (cropped?.dataUrl) {
            await applySelectedPhoto(cropped.dataUrl);
          }
        } catch {
          errBox.textContent = 'No se pudo leer esa foto. Elige otra imagen.';
          errBox.hidden = false;
        }
      });

      const goToPreregStep = (nextStep, dir = 1) => {
        if (preregStep === 1 && nextStep !== 1) closeInlineCam();
        preregStep = nextStep;
        if (step1El) step1El.hidden = nextStep !== 1;
        if (step2El) step2El.hidden = nextStep !== 2;
        if (step1Err) step1Err.hidden = true;
        if (errBox) errBox.hidden = true;
        if (step2Sub) {
          step2Sub.textContent = preregViaGoogle
            ? 'Un paso más para continuar con Google. Marca para aceptar los términos del registro.'
            : 'Marca para confirmar y entrar a Credo.';
        }
        if (submitBtn) {
          submitBtn.textContent = preregViaGoogle ? 'Continuar con Google' : 'Crear mi cuenta y entrar';
        }
        preregDots.forEach((seg) => {
          const n = Number(seg.dataset.pstepDot);
          seg.classList.toggle('is-filled', n <= preregStep);
        });
        gate.querySelector('#preregProgress')?.setAttribute('aria-valuenow', String(preregStep));
        const activeEl = nextStep === 1 ? step1El : step2El;
        if (activeEl) springMorphPanel(activeEl, { xOffset: dir * 18, yOffset: 6 });
        setTimeout(() => {
          if (nextStep === 2) step2Head?.focus();
          else nameInput?.focus();
        }, 40);
      };

      this._bindLegalSummaryCards(form, 'prereg', () => {
        if (errBox) errBox.hidden = true;
      });

      const validatePreregStep1 = () => {
        if (step1Err) step1Err.hidden = true;
        const fullName = String(nameInput.value || '').trim();
        const ageVal = Number(ageInput.value);
        const waVal = String(waInput.value || '').trim();
        if (fullName.length < 2) {
          step1Err.textContent = 'Por favor escribe tu nombre completo.';
          step1Err.hidden = false;
          nameInput.focus();
          return false;
        }
        if (!Number.isInteger(ageVal) || ageVal < 13 || ageVal > 120) {
          step1Err.textContent = 'Por favor escribe tu edad (por ejemplo 62).';
          step1Err.hidden = false;
          ageInput.focus();
          return false;
        }
        if (waVal.replace(/\D/g, '').length < 8) {
          step1Err.textContent = 'Por favor escribe tu número de teléfono.';
          step1Err.hidden = false;
          waInput.focus();
          return false;
        }
        return true;
      };

      [nameInput, ageInput, waInput].forEach((inp) => {
        inp?.addEventListener('input', () => {
          if (step1Err) step1Err.hidden = true;
        });
        inp?.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (inp === nameInput && !String(ageInput?.value || '').trim()) ageInput?.focus();
          else if (inp === ageInput && !String(waInput?.value || '').trim()) waInput?.focus();
          else nextBtn?.click();
        });
      });

      nextBtn?.addEventListener('click', () => {
        if (!validatePreregStep1()) return;
        preregViaGoogle = false;
        goToPreregStep(2, 1);
      });

      backBtn?.addEventListener('click', () => {
        preregViaGoogle = false;
        goToPreregStep(1, -1);
      });

      gate.querySelector('#preregGoogleBtn')?.addEventListener('click', () => {
        preregViaGoogle = true;
        goToPreregStep(2, 1);
      });

      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (preregStep === 1) {
          nextBtn?.click();
          return;
        }
        errBox.hidden = true;
        const legalCheck = this._validateLegalSummaryCards(form, 'prereg');
        if (!legalCheck.ok) {
          errBox.textContent = 'Marca la casilla para aceptar los términos del registro y continuar.';
          errBox.hidden = false;
          legalCheck.firstMissing?.focus();
          return;
        }

        if (preregViaGoogle) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Conectando con Google…';
          try {
            const res = await this.authenticateWithGoogle({ termsAccepted: true });
            if (res?.cancelled) {
              submitBtn.disabled = false;
              submitBtn.textContent = 'Continuar con Google';
              return;
            }
            if (res?.requires_2fa) {
              dismissGate(true);
              this.openAuthModal('login');
              this.toast(res.message || 'Ingresa tu código A2F para continuar.');
              return;
            }
            this._applySession(res);
            if (lastSplashAdId) {
              trackSplash(lastSplashAdId, 'impression');
              try { localStorage.setItem(`credo-splash-seen-${lastSplashAdId}-u${res.user.id}`, String(Date.now())); } catch {}
            }
            if (res.is_new_user) {
              renderWelcomeDone(res.user, { face_secured: false });
            } else {
              dismissGate(true);
              this.toast('¡Bienvenido/a a Credo!');
            }
          } catch (err) {
            errBox.textContent = this.formatSpanishError(err) || 'No se pudo iniciar sesión con Google.';
            errBox.hidden = false;
            submitBtn.disabled = false;
            submitBtn.textContent = 'Continuar con Google';
          }
          return;
        }

        if (!validatePreregStep1()) {
          goToPreregStep(1, -1);
          return;
        }
        const fullName = String(nameInput.value || '').trim();
        const ageVal = Number(ageInput.value);
        const waVal = String(waInput.value || '').trim();

        submitBtn.disabled = true;
        submitBtn.textContent = 'Creando tu cuenta…';
        try {
          const res = await this.api('/api/v1/auth/pre-register', {
            method: 'POST',
            body: {
              full_name: fullName,
              age: ageVal,
              whatsapp: waVal,
              photo_data_url: photoDataUrl,
              terms_accepted: true,
            },
          });
          this.token = res.token;
          this.user = res.user;
          try {
            localStorage.setItem('credo-token', this.token);
            localStorage.setItem('credo-user-cache', JSON.stringify(this.user));
          } catch {}
          if (lastSplashAdId) {
            trackSplash(lastSplashAdId, 'impression');
            try { localStorage.setItem(`credo-splash-seen-${lastSplashAdId}-u${res.user.id}`, String(Date.now())); } catch {}
          }
          this.renderChrome();
          this.loadPlatformAds();
          renderWelcomeDone(res.user, res);
        } catch (err) {
          errBox.textContent = err.message || 'No se pudo completar el registro.';
          errBox.hidden = false;
          submitBtn.disabled = false;
          submitBtn.textContent = 'Crear mi cuenta y entrar';
        }
      });

      gate.querySelector('#preregHasAccountBtn')?.addEventListener('click', () => {
        dismissGate(true);
        this.openAuthModal('login');
      });

      gate.querySelector('#preregGuestBtn')?.addEventListener('click', () => {
        dismissGate(true);
      });
    };

    const renderSplashStage = (ad) => {
      if (ad.id) {
        lastSplashAdId = ad.id;
        markSplashSeen(ad);
      } else {
        try { localStorage.setItem('credo-splash-seen-legacy', '1'); } catch {}
      }
      trackSplash(ad.id, 'impression');

      const mediaType = ad.media_type || 'video';
      const videoUrl = isMobileViewport
        ? ad.video_url_mobile || ad.video_url_desktop || ''
        : ad.video_url_desktop || ad.video_url_mobile || '';
      const imageUrl = isMobileViewport
        ? ad.image_url_mobile || ad.image_url_desktop || ''
        : ad.image_url_desktop || ad.image_url_mobile || '';

      const wantSound = ad.autoplay_with_sound !== false;
      const allowSkip = ad.allow_skip !== false;
      const skipAfter = Math.max(0, Number(ad.skip_after_sec || 0));
      const orientationClass = isMobileViewport ? 'is-mobile' : 'is-desktop';

      let mediaMarkup = '';
      if (mediaType === 'video' && videoUrl) {
        mediaMarkup = `
          <video id="launchIntroVideo" class="launch-video-el ${orientationClass}" src="${this.esc(videoUrl)}" autoplay playsinline preload="auto" ${wantSound ? '' : 'muted'}></video>
          <button type="button" class="launch-mute-btn" id="launchMuteBtn">
            ${wantSound ? svgVol : svgVolMuted}<span>${wantSound ? 'Silenciar' : 'Activar sonido'}</span>
          </button>
        `;
      } else if (mediaType === 'image' && imageUrl) {
        mediaMarkup = `
          <img src="${this.esc(imageUrl)}" alt="${this.esc(ad.title || 'Credo')}" class="launch-image-el ${orientationClass}" />
          ${
            ad.title || ad.subtitle
              ? `<div class="launch-overlay-caption"><h2>${this.esc(ad.title || '')}</h2>${ad.subtitle ? `<p>${this.esc(ad.subtitle)}</p>` : ''}</div>`
              : ''
          }
        `;
      } else {
        mediaMarkup = `
          <div class="launch-video-hero">
            <img src="/icons/credo-192.png?v=88" alt="Credo" />
            <h1>${this.esc(ad.title || headlineFallback)}</h1>
            <p>${this.esc(ad.subtitle || subtitleFallback)}</p>
            <button type="button" class="prereg-submit-btn" id="launchContinueBtn" style="max-width:300px">Continuar</button>
          </div>
        `;
      }

      gate.hidden = false;
      gate.innerHTML = `
        <div class="launch-video-stage">
          ${mediaMarkup}
          ${
            ad.cta_label && ad.cta_url
              ? `<button type="button" class="launch-cta-btn" id="launchCtaBtn">${this.esc(ad.cta_label)}</button>`
              : ''
          }
          ${
            allowSkip
              ? `<button type="button" class="launch-skip-btn" id="launchSkipBtn" ${skipAfter > 0 ? 'disabled' : ''} aria-label="Saltar">
                   <span>${skipAfter > 0 ? `Saltar en ${skipAfter}s` : 'Saltar'}</span>
                   ${svgSkip}
                 </button>`
              : ''
          }
          <div class="launch-progress-track"><div class="launch-progress-fill" id="launchProgressFill"></div></div>
        </div>
      `;

      const vid = gate.querySelector('#launchIntroVideo');
      const fill = gate.querySelector('#launchProgressFill');
      const skipBtn = gate.querySelector('#launchSkipBtn');
      const contBtn = gate.querySelector('#launchContinueBtn');
      const muteBtn = gate.querySelector('#launchMuteBtn');
      const ctaBtn = gate.querySelector('#launchCtaBtn');

      let closed = false;
      let cleanupSoundUnlock = null;
      const finishSplash = (reason = 'skip') => {
        if (closed) return;
        closed = true;
        if (cleanupSoundUnlock) cleanupSoundUnlock();
        if (countdownTimer) {
          clearInterval(countdownTimer);
          countdownTimer = null;
        }
        try { vid?.pause(); } catch {}
        trackSplash(ad.id, reason === 'complete' ? 'complete' : 'skip');
        if (!this.token && ad.show_prereg_after !== false && preregEnabled) {
          renderPreregPanel();
        } else {
          dismissGate(false);
        }
      };

      if (skipBtn && skipAfter > 0) {
        let left = skipAfter;
        countdownTimer = setInterval(() => {
          left -= 1;
          if (left <= 0) {
            clearInterval(countdownTimer);
            countdownTimer = null;
            skipBtn.disabled = false;
            const sp = skipBtn.querySelector('span');
            if (sp) sp.textContent = 'Saltar';
          } else {
            const sp = skipBtn.querySelector('span');
            if (sp) sp.textContent = `Saltar en ${left}s`;
          }
        }, 1000);
      }

      skipBtn?.addEventListener('click', () => {
        if (!skipBtn.disabled) finishSplash('skip');
      });
      contBtn?.addEventListener('click', () => finishSplash('complete'));

      ctaBtn?.addEventListener('click', () => {
        trackSplash(ad.id, 'click');
        const rawTarget = String(ad.cta_url || '').trim();
        const normalizedTarget = rawTarget.startsWith('/#') ? rawTarget.slice(1) : rawTarget;
        const safeTarget = this.safeUrl(normalizedTarget, { allowHash: true, allowRelative: false });
        dismissGate(false);
        if (safeTarget.startsWith('#/')) {
          location.hash = safeTarget;
        } else if (safeTarget) {
          window.open(safeTarget, '_blank', 'noopener,noreferrer');
        }
      });

      if (vid) {
        const updateMuteUi = () => {
          if (!muteBtn) return;
          muteBtn.innerHTML = `${vid.muted ? svgVolMuted : svgVol}<span>${vid.muted ? 'Activar sonido' : 'Silenciar'}</span>`;
          muteBtn.classList.toggle('is-attention', Boolean(vid.muted && wantSound));
        };

        vid.addEventListener('ended', () => {
          if (ad.auto_advance_on_end !== false) finishSplash('complete');
        });
        vid.addEventListener('error', () => finishSplash('skip'));
        vid.addEventListener('timeupdate', () => {
          if (fill && vid.duration > 0) {
            fill.style.width = `${Math.min(100, (vid.currentTime / vid.duration) * 100)}%`;
          }
        });
        muteBtn?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (cleanupSoundUnlock) cleanupSoundUnlock();
          vid.muted = !vid.muted;
          if (!vid.muted) {
            vid.volume = 1;
            vid.play().catch(() => {});
          }
          updateMuteUi();
        });

        const startPlayback = async () => {
          vid.volume = 1;
          vid.muted = !wantSound;
          try {
            await vid.play();
            updateMuteUi();
          } catch {
            // Browser autoplay policy blocked unmuted playback on a cold visit:
            // start playing immediately without pausing or showing any center overlay, and auto-unmute on first gesture.
            vid.muted = true;
            vid.play().catch(() => {});
            updateMuteUi();
            if (wantSound) {
              const unlockSound = (ev) => {
                if (ev?.target && ev.target.closest?.('#launchSkipBtn, #launchCtaBtn, #launchMuteBtn')) return;
                vid.muted = false;
                vid.volume = 1;
                if (vid.paused) vid.play().catch(() => {});
                updateMuteUi();
                if (cleanupSoundUnlock) cleanupSoundUnlock();
              };
              const unlockEvents = ['pointerdown', 'touchstart', 'click', 'keydown'];
              cleanupSoundUnlock = () => {
                unlockEvents.forEach((evt) => window.removeEventListener(evt, unlockSound, true));
                cleanupSoundUnlock = null;
              };
              unlockEvents.forEach((evt) => window.addEventListener(evt, unlockSound, { capture: true }));
            }
          }
        };
        startPlayback();
      }
    };

    if (activeAd) {
      renderSplashStage(activeAd);
    } else if (canShowPreregFallback) {
      renderPreregPanel();
    }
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

