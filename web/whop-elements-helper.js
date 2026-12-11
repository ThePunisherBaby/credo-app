// whop-elements-helper.js — Official Whop Elements (@whop/elements 1.10+) Vanilla JS Mount Helper
// Loads https://cdn.whop.com/elements/amber/elements.js and mounts the native Spanish Checkout Element
// directly inside Credo One & Credo Publicidad containers with clean lifecycle destruction.

const DEFAULT_WHOP_ELEMENTS_URL = 'https://cdn.whop.com/elements/amber/elements.js';
let whopElementsPromise = null;

export function loadWhopElements(sdkUrl = DEFAULT_WHOP_ELEMENTS_URL) {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('WhopElements requiere navegador.'));
  }
  if (typeof window.WhopElements === 'function') {
    return Promise.resolve(window.WhopElements);
  }
  if (whopElementsPromise) {
    return whopElementsPromise;
  }

  whopElementsPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-whop-elements]');
    if (existing && existing.__whopFailed) {
      existing.remove();
    } else if (existing && typeof window.WhopElements === 'function') {
      resolve(window.WhopElements);
      return;
    }

    const s = existing || document.createElement('script');
    if (!existing) {
      s.src = sdkUrl && sdkUrl.includes('cdn.whop.com/elements') ? sdkUrl : DEFAULT_WHOP_ELEMENTS_URL;
      s.async = true;
      s.setAttribute('data-whop-elements', '');
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      s.__whopFailed = true;
      whopElementsPromise = null;
      reject(new Error('Tiempo de espera agotado cargando Whop Elements (cdn.whop.com).'));
    }, 14000);

    const finishOk = () => {
      if (settled) return;
      if (typeof window.WhopElements === 'function') {
        settled = true;
        clearTimeout(timer);
        resolve(window.WhopElements);
      } else {
        settled = true;
        clearTimeout(timer);
        s.__whopFailed = true;
        whopElementsPromise = null;
        reject(new Error('Whop Elements cargó pero no inicializó window.WhopElements.'));
      }
    };

    const finishErr = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      s.__whopFailed = true;
      whopElementsPromise = null;
      reject(new Error('No se pudo cargar el motor oficial de Whop Elements (cdn.whop.com).'));
    };

    s.addEventListener('load', finishOk, { once: true });
    s.addEventListener('error', finishErr, { once: true });

    if (!existing) {
      document.head.appendChild(s);
    } else if (typeof window.WhopElements === 'function') {
      finishOk();
    }
  });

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
  sdkUrl = DEFAULT_WHOP_ELEMENTS_URL,
  onReady = null,
  onComplete = null,
  onError = null,
}) {
  if (!hostEl) throw new Error('Contenedor de Whop Checkout no encontrado.');
  if (!checkoutId && !planId) throw new Error('Se requiere checkoutId o planId para iniciar Whop Checkout.');

  const WhopElements = await loadWhopElements(sdkUrl);
  const safeLocale = ['es', 'en', 'pt', 'fr', 'it', 'de'].includes(String(locale || '').slice(0, 2).toLowerCase())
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
