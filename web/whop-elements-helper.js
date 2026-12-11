// whop-elements-helper.js — Official Whop Elements (@whop/elements 1.10+) Resilient Multi-Origin Loader
// Cascade order:
//   1. https://cdn.whop.com/elements/amber/elements.js (Primary Whop CDN)
//   2. https://js.whop.cloud/elements/amber/elements.js (Official Whop Backup CDN — bypasses whop.com DNS blocks)
//   3. /whop-elements/elements/amber/elements.js (First-party Credo mirror — bypasses AdBlockers & stale cached 'self' CSP)

const WHOP_ELEMENTS_SOURCES = [
  'https://cdn.whop.com/elements/amber/elements.js',
  'https://js.whop.cloud/elements/amber/elements.js',
  '/whop-elements/elements/amber/elements.js',
];

let whopElementsPromise = null;

function buildCandidateList(preferredUrl) {
  const list = [];
  const clean = String(preferredUrl || '').trim();
  if (
    clean &&
    (clean.includes('/elements/amber/elements.js') || clean.startsWith('/whop-elements/'))
  ) {
    list.push(clean);
  }
  for (const src of WHOP_ELEMENTS_SOURCES) {
    if (!list.includes(src)) list.push(src);
  }
  return list;
}

function tryLoadSingleScript(src, timeoutMs = 8500) {
  return new Promise((resolve, reject) => {
    if (typeof window.WhopElements === 'function') {
      resolve(window.WhopElements);
      return;
    }

    document.querySelectorAll('script[data-whop-elements]').forEach((el) => el.remove());

    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.setAttribute('data-whop-elements', src);

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { s.remove(); } catch {}
      reject(new Error(`Timeout (${src})`));
    }, timeoutMs);

    s.addEventListener(
      'load',
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (typeof window.WhopElements === 'function') {
          resolve(window.WhopElements);
        } else {
          try { s.remove(); } catch {}
          reject(new Error(`window.WhopElements ausente (${src})`));
        }
      },
      { once: true }
    );

    s.addEventListener(
      'error',
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { s.remove(); } catch {}
        reject(new Error(`Bloqueado o sin red (${src})`));
      },
      { once: true }
    );

    document.head.appendChild(s);
  });
}

export function loadWhopElements(sdkUrl = WHOP_ELEMENTS_SOURCES[0]) {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('WhopElements requiere navegador.'));
  }
  if (typeof window.WhopElements === 'function') {
    return Promise.resolve(window.WhopElements);
  }
  if (whopElementsPromise) {
    return whopElementsPromise;
  }

  // Trigger silent Service Worker update in case an old cached document CSP blocked cdn.whop.com
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.update().catch(() => {})))
      .catch(() => {});
  }

  const candidates = buildCandidateList(sdkUrl);

  whopElementsPromise = (async () => {
    const errors = [];
    for (const candidate of candidates) {
      try {
        const fn = await tryLoadSingleScript(candidate, 8500);
        if (typeof fn === 'function') return fn;
      } catch (err) {
        errors.push(err?.message || String(candidate));
        console.warn('[whop-elements] Fallback from', candidate, '->', err?.message || err);
      }
    }
    whopElementsPromise = null;
    throw new Error(
      `No se pudo inicializar el formulario integrado de Whop (${errors.join(' · ')}). Usa el botón directo de pago seguro.`
    );
  })();

  return whopElementsPromise;
}

export async function mountWhopCheckoutElement({
  hostEl,
  checkoutId,
  planId = '',
  returnUrl = '',
  mode = 'live',
  themeMode = 'dark',
  locale = 'es',
  buyerEmail = '',
  buyerName = '',
  sdkUrl = WHOP_ELEMENTS_SOURCES[0],
  onReady = null,
  onComplete = null,
  onError = null,
}) {
  if (!hostEl) throw new Error('Contenedor de Whop Checkout no encontrado.');
  if (!checkoutId && !planId) throw new Error('Se requiere checkoutId o planId para iniciar Whop Checkout.');

  const WhopElements = await loadWhopElements(sdkUrl);
  const safeLocale = ['es', 'en', 'pt', 'fr', 'it', 'de'].includes(
    String(locale || '').slice(0, 2).toLowerCase()
  )
    ? String(locale).slice(0, 2).toLowerCase()
    : 'es';

  const whop = WhopElements({
    locale: safeLocale,
    environment: mode === 'sandbox' ? 'sandbox' : 'production',
    appearance: {
      theme: {
        appearance: themeMode === 'light' ? 'light' : 'dark',
        accentColor: 'blue',
        grayColor: 'slate',
      },
    },
  });

  const checkoutOpts = {};
  if (checkoutId) {
    checkoutOpts.checkoutConfiguration = checkoutId;
  } else if (planId) {
    checkoutOpts.plan = planId;
  }
  if (returnUrl) {
    checkoutOpts.returnUrl = returnUrl;
  }
  if (typeof onComplete === 'function') {
    checkoutOpts.onComplete = (payload) => {
      onComplete(payload);
    };
  }

  const checkoutCtrl = whop.checkout.create(checkoutOpts);

  hostEl.innerHTML = '';
  const mountSlot = document.createElement('div');
  mountSlot.className = 'credo-whop-elements-slot';
  mountSlot.style.minHeight = '280px';
  mountSlot.style.width = '100%';
  hostEl.appendChild(mountSlot);

  const createOpts = {};
  if (buyerEmail) {
    createOpts.buyerEmail = String(buyerEmail).trim();
  }
  if (buyerName) {
    createOpts.defaultValues = {
      billingDetails: {
        name: String(buyerName).trim(),
      },
    };
  }
  if (typeof onReady === 'function') {
    createOpts.onReady = onReady;
  }
  if (typeof onError === 'function') {
    createOpts.onError = onError;
  }

  const elementHandle = checkoutCtrl.create('checkout', createOpts);
  elementHandle.mount(mountSlot);

  let destroyed = false;
  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      try { elementHandle.destroy?.(); } catch {}
      try { checkoutCtrl.destroy?.(); } catch {}
    },
  };
}
