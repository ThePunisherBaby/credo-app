// credo-one-sheet.js — Global Interactive Bottom Sheet "Familia Credo One"
// PayPal Web SDK v6 Core (6.72.6+) Full Repertoire:
//   <paypal-button>, <paypal-pay-later-button>, <paypal-credit-button>, <paypal-basic-card-button>,
//   <venmo-button>, <paypal-message>, PCI-DSS Card Fields (3DS/SCA), Subscriptions v6, Apple/Google Pay,
//   Vaulting 1-click, Presentation Mode Cascade (payment-handler -> popup -> modal -> redirect) & Return Resume,
//   plus seamless non-top-layer Live Smart Checkout fallback when server secret is awaiting pairing.

import {
  attachDismissableSheet,
  attachSegSpringPills,
  animateSpring,
  springMorphPanel,
  springPopElement,
  choreographContainer,
  syncSheetDepthState,
  MOTION,
} from './springs.mjs?v=114';
import { mountWhopCheckoutElement } from './whop-elements-helper.js?v=114';

// Zero critical prices or quotas hardcoded on the client:
// All plan prices, quotas, and limits are served exclusively from the compiled F# 8 kernel via /api/v1/credo-one/plans.
const INITIAL_PLANS = [];
const PENDING_RETURN_KEY = 'credo_pp_pending_v6';

let v6CorePromise = null;
let v6CoreLoadedUrl = '';
const v5SdkPromises = {};

function isEmbeddedWebView() {
  const ua = navigator.userAgent || '';
  return /CredoAndroid|; wv\)|\bFBAN\b|\bFBAV\b|\bInstagram\b/i.test(ua);
}

function getPresentationCascade() {
  // In Android WebView / in-app webviews skip Web Payment Handler API so popup/modal/redirect fires immediately
  if (isEmbeddedWebView()) {
    return ['popup', 'modal', 'redirect'];
  }
  return ['auto', 'popup', 'modal', 'redirect'];
}

function safePaymentGatewayUrl(rawUrl, app) {
  const safe = app.safeUrl(rawUrl, { allowHash: false, allowRelative: false });
  if (!safe) return '';
  try {
    const u = new URL(safe);
    if (u.protocol !== 'https:') return '';
    const h = u.hostname.toLowerCase();
    const ok =
      h === location.hostname.toLowerCase() ||
      h === 'paypal.com' ||
      h.endsWith('.paypal.com') ||
      h === 'whop.com' ||
      h.endsWith('.whop.com');
    return ok ? u.toString() : '';
  } catch {
    return '';
  }
}

const ALLOWED_PAYPAL_SDK_ORIGINS = new Set(['https://www.paypal.com', 'https://www.sandbox.paypal.com']);

function resolveTrustedPayPalV6Url(rawUrl) {
  const fallback = 'https://www.paypal.com/web-sdk/v6/core';
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (ALLOWED_PAYPAL_SDK_ORIGINS.has(u.origin) && u.pathname.startsWith('/web-sdk/v6/')) {
      return `${u.origin}${u.pathname}`;
    }
  } catch {}
  return fallback;
}

function loadPayPalSdkV6Core(coreUrl = 'https://www.paypal.com/web-sdk/v6/core') {
  const safeCoreUrl = resolveTrustedPayPalV6Url(coreUrl);
  if (window.paypal?.createInstance && v6CoreLoadedUrl === safeCoreUrl) {
    return Promise.resolve(window.paypal);
  }
  if (v6CorePromise && v6CoreLoadedUrl === safeCoreUrl) {
    return v6CorePromise;
  }
  v6CoreLoadedUrl = safeCoreUrl;
  v6CorePromise = new Promise((resolve, reject) => {
    // Only remove legacy un-namespaced v5 script if present; namespaced paypal_pay/paypal_sub coexist cleanly
    const legacy = document.getElementById('credo-paypal-sdk-v5');
    if (legacy) {
      legacy.remove();
      try { delete window.paypal; } catch {}
    }
    const existing = document.getElementById('credo-paypal-sdk-v6');
    if (existing) existing.remove();

    const s = document.createElement('script');
    s.id = 'credo-paypal-sdk-v6';
    s.src = safeCoreUrl;
    s.async = true;
    s.onload = () => {
      if (window.paypal?.createInstance) resolve(window.paypal);
      else reject(new Error('El módulo de billetera digital no está disponible'));
    };
    s.onerror = () => {
      v6CorePromise = null;
      reject(new Error('No se pudo cargar el módulo de billetera digital (verifica tu conexión)'));
    };
    document.head.appendChild(s);
  });
  return v6CorePromise;
}

function loadPayPalSdkV5Fallback(clientId, mode = 'capture') {
  if (!clientId) return Promise.reject(new Error('PAYPAL_CLIENT_ID no configurado'));
  const isSub = mode === 'subscription';
  const ns = isSub ? 'paypal_sub' : 'paypal_pay';
  const scriptId = isSub ? 'credo-paypal-sdk-v5-sub' : 'credo-paypal-sdk-v5-pay';
  const key = `${clientId}:${ns}`;

  if (window[ns]?.Buttons) {
    return Promise.resolve(window[ns]);
  }
  if (v5SdkPromises[key]) {
    return v5SdkPromises[key];
  }

  v5SdkPromises[key] = new Promise((resolve, reject) => {
    const existing = document.getElementById(scriptId);
    if (existing) existing.remove();

    const s = document.createElement('script');
    s.id = scriptId;
    s.setAttribute('data-namespace', ns);
    const qs = isSub
      ? `client-id=${encodeURIComponent(clientId)}&vault=true&intent=subscription&currency=USD&components=buttons,messages&locale=es_DO`
      : `client-id=${encodeURIComponent(clientId)}&intent=capture&currency=USD&components=buttons,messages&enable-funding=card,paylater&disable-funding=sepa,giropay,sofort,bancontact,eps,ideal,mybank,p24&locale=es_DO`;
    s.src = `https://www.paypal.com/sdk/js?${qs}`;
    s.async = true;
    s.onload = () => (window[ns]?.Buttons ? resolve(window[ns]) : reject(new Error('Módulo de billetera digital no disponible')));
    s.onerror = () => {
      delete v5SdkPromises[key];
      reject(new Error('No se pudo cargar el módulo de billetera digital'));
    };
    document.head.appendChild(s);
  });
  return v5SdkPromises[key];
}

// Accessible post-interaction ARIA validation sync (MWG validate-input-after-interaction)
let ariaAnnouncer = null;
function bindAccessibleFormValidation(formEl) {
  if (!formEl) return;
  if (!ariaAnnouncer) {
    ariaAnnouncer = document.createElement('div');
    ariaAnnouncer.setAttribute('aria-live', 'polite');
    ariaAnnouncer.className = 'co-visually-hidden';
    document.body.appendChild(ariaAnnouncer);
  }

  const flagged = new WeakSet();
  const linkError = (el, shown) => {
    const errId = el.dataset.error;
    if (!errId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errId);
    if (shown) ids.push(errId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const sync = (el, announce = false) => {
    if (!el?.matches?.('input, select, textarea')) return;
    const supportsUI = window.CSS?.supports?.('selector(:user-invalid)');
    const invalid = supportsUI ? el.matches(':user-invalid') : el.classList.contains('co-user-invalid');
    if (invalid) {
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
      if (announce && el.dataset.error) {
        const msg = document.getElementById(el.dataset.error)?.textContent?.trim();
        if (msg) {
          ariaAnnouncer.textContent = '';
          setTimeout(() => { ariaAnnouncer.textContent = msg; }, 350);
        }
      }
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
    }
  };

  formEl.querySelectorAll('input, select, textarea').forEach((el) => {
    el.setAttribute('aria-invalid', 'false');
  });

  formEl.addEventListener('blur', (e) => {
    const el = e.target;
    if (!window.CSS?.supports?.('selector(:user-invalid)') && el.checkValidity) {
      el.classList.toggle('co-user-invalid', !el.validity.valid);
    }
    sync(el, true);
  }, true);

  formEl.addEventListener('input', (e) => {
    const el = e.target;
    if (!window.CSS?.supports?.('selector(:user-invalid)') && el.classList.contains('co-user-invalid')) {
      el.classList.toggle('co-user-invalid', !el.validity.valid);
    }
    if (el.hasAttribute('aria-invalid')) sync(el, false);
  });

  formEl.addEventListener('invalid', (e) => {
    const el = e.target;
    if (!window.CSS?.supports?.('selector(:user-invalid)')) {
      el.classList.add('co-user-invalid');
    }
    sync(el, false);
  }, true);
}

export function createCredoOneController(app) {
  const state = {
    audience: 'user', // 'user' | 'business' | 'ads'
    cycle: 'monthly', // 'monthly' | 'annual'
    view: 'plans', // 'plans' | 'checkout' | 'enterprise' | 'success'
    paymentEngine: 'whop', // 'whop' | 'paypal'
    checkoutFlow: 'subscription', // 'subscription' | 'direct'
    termsAcceptedInSession: false,
    adsBudgetUsd: 25,
    adsDurationDays: 3,
    vaultPaymentMethod: false,
    selectedPlan: null,
    plans: INITIAL_PLANS,
    kernelSeal: '',
    paypal: {
      mode: 'live',
      client_id: '',
      configured: false,
      v6_ready: false,
      subscriptions_ready: false,
      sdk_v6_url: 'https://www.paypal.com/web-sdk/v6/core',
    },
    whop: {
      mode: 'live',
      configured: false,
      checkout_ready: false,
      embedded_ready: false,
      subscriptions_ready: false,
      embed_loader_url: 'https://cdn.whop.com/elements/amber/elements.js',
      company_id: '',
      webhook_ready: false,
    },
    whopInstance: null,
    enterpriseWhatsapp: '18095550199',
    enterpriseSuccess: null,
    activatedSub: null,
    billingData: null,
    billingLoading: false,
    sheetCtrl: null,
    loadedRemote: false,
    prevFocus: null,
    mountSeq: 0,
  };

  const getDialog = () => document.getElementById('credoOneDialog');
  const getBackdrop = () => document.getElementById('coSheetBackdrop');
  const getAppShell = () => document.querySelector('.app-shell');
  const isMobileNativeApp = () =>
    Boolean(
      app.isNativeApp?.() ||
      (typeof window !== 'undefined' && window.CredoNative) ||
      /CredoAndroid\/|CredoPlay\b/i.test(navigator.userAgent || '')
    );

  const formatUsd = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;

  async function loadMyBilling() {
    if (!app.user) return;
    state.billingLoading = true;
    renderSheet();
    try {
      const res = await app.api('/api/v1/credo-one/my-billing', { noCache: true });
      state.billingData = res;
      if (res?.paypal) {
        state.paypal = { ...state.paypal, ...res.paypal };
      }
    } catch {
      state.billingData = { subscriptions: [], transactions: [] };
    } finally {
      state.billingLoading = false;
      renderSheet();
    }
  }

  let escBound = false;
  function ensureGlobalSheetListeners() {
    if (escBound) return;
    escBound = true;

    const backdrop = getBackdrop();
    if (backdrop) {
      let pressed = false;
      backdrop.addEventListener('pointerdown', (e) => {
        pressed = e.target === backdrop;
      });
      backdrop.addEventListener('pointerup', (e) => {
        if (pressed && e.target === backdrop) closeSheet();
        pressed = false;
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const dlg = getDialog();
      if (!dlg || !dlg.open) return;
      // Do not close Credo One sheet if PayPal or Whop 3DS modal overlay is currently active above us
      if (
        document.querySelector(
          'dialog[data-whop-checkout-overlay], paypal-sdk-modal, [id^="zoid-paypal-checkout"], .paypal-checkout-sandbox'
        )
      ) {
        return;
      }
      e.preventDefault();
      closeSheet();
    });
  }

  function destroyWhopInstance() {
    if (state.whopInstance) {
      try { state.whopInstance.destroy(); } catch {}
      state.whopInstance = null;
    }
  }

  function showSheetSurface() {
    ensureGlobalSheetListeners();
    const dlg = getDialog();
    const backdrop = getBackdrop();
    const shell = getAppShell();
    if (!dlg) return;

    try { dlg.getAnimations?.().forEach((a) => a.cancel()); } catch {}
    dlg.style.opacity = '';
    dlg.style.transform = '';
    state.prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dlg.removeAttribute('data-closing');
    if (backdrop) {
      backdrop.hidden = false;
      backdrop.style.opacity = '';
      backdrop.classList.add('is-open');
    }
    if (shell) shell.setAttribute('inert', '');
    document.body.classList.add('co-sheet-open');

    // CRITICAL: Use non-modal dlg.show() (with backdrop + inert + Escape) instead of dlg.showModal().
    // Browser top-layer from showModal() traps PayPal v6/v5 modals, Pay Later calculators, and 3DS overlays
    // BEHIND the dialog regardless of z-index. With show() at z-index:960, PayPal/Whop overlays render unobstructed on top!
    if (!dlg.open) {
      dlg.show();
      syncSheetDepthState();
      choreographContainer(dlg, { forceVisible: true });
      const isMobile = window.innerWidth < 720;
      animateSpring(
        dlg,
        isMobile
          ? (p) => ({
              opacity: Math.min(1, 0.45 + p * 0.7),
              transform: `translate3d(0, ${((1 - p) * 100).toFixed(2)}%, 0)`,
            })
          : (p) => {
              const sc = 0.93 + 0.07 * p;
              const ty = (1 - p) * 42;
              return {
                opacity: Math.max(0, Math.min(1, p * 1.18)),
                transform: `translate3d(0, ${ty.toFixed(2)}px, 0) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`,
              };
            },
        MOTION.appleSheet
      );
    } else {
      syncSheetDepthState();
    }
  }

  async function closeSheet() {
    const dlg = getDialog();
    const backdrop = getBackdrop();
    const shell = getAppShell();
    if (!dlg || !dlg.open) {
      syncSheetDepthState();
      return;
    }
    if (dlg.hasAttribute('data-closing')) return;
    dlg.setAttribute('data-closing', '');
    syncSheetDepthState();

    destroyWhopInstance();
    if (state.sheetCtrl) {
      state.sheetCtrl.destroy();
      state.sheetCtrl = null;
    }

    if (backdrop) {
      backdrop.style.opacity = '';
      backdrop.classList.remove('is-open');
    }

    const finish = () => {
      try { dlg.getAnimations?.().forEach((a) => a.cancel()); } catch {}
      dlg.removeAttribute('data-closing');
      dlg.style.opacity = '';
      dlg.style.transform = '';
      try { dlg.close(); } catch {}
      if (backdrop) backdrop.hidden = true;
      if (shell) shell.removeAttribute('inert');
      document.body.classList.remove('co-sheet-open');
      syncSheetDepthState();
      if (state.prevFocus && document.contains(state.prevFocus)) {
        try { state.prevFocus.focus({ preventScroll: true }); } catch {}
      }
      state.prevFocus = null;
    };

    const isMobile = window.innerWidth < 720;
    await animateSpring(
      dlg,
      isMobile
        ? (p) => ({
            opacity: Math.max(0, 1 - p * 0.8),
            transform: `translate3d(0, ${(p * 104).toFixed(2)}%, 0)`,
          })
        : (p) => {
            const sc = 1 - 0.055 * p;
            const ty = p * 30;
            return {
              opacity: Math.max(0, 1 - p),
              transform: `translate3d(0, ${ty.toFixed(2)}px, 0) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`,
            };
          },
      MOTION.appleSheetClose,
      { fill: 'forwards' }
    );
    finish();
  }

  async function refreshPlans() {
    try {
      const data = await app.api('/api/v1/credo-one/plans', { noCache: true });
      if (Array.isArray(data.plans) && data.plans.length > 0) {
        state.plans = data.plans;
      }
      if (data.kernel?.integrity_seal) state.kernelSeal = data.kernel.integrity_seal;
      if (isMobileNativeApp()) {
        // Mobile app never loads PayPal or Whop SDKs; purchases hand off securely to the web version
        state.paypal = { ...state.paypal, client_id: '', configured: false, v6_ready: false, subscriptions_ready: false };
        state.whop = { ...state.whop, configured: false, checkout_ready: false, embedded_ready: false, subscriptions_ready: false };
      } else {
        if (data.paypal) state.paypal = { ...state.paypal, ...data.paypal };
        if (data.whop) {
          state.whop = { ...state.whop, ...data.whop };
          if (state.whop.checkout_ready) {
            state.paymentEngine = 'whop';
          } else if (state.paypal.client_id) {
            state.paymentEngine = 'paypal';
          }
        }
      }
      if (data.enterprise_whatsapp) state.enterpriseWhatsapp = data.enterprise_whatsapp;
      state.loadedRemote = true;
    } catch {
      // Handled gracefully by retry / cached state
    }
  }

  function savePendingReturnMeta(plan, cycle, orgName, flow) {
    try {
      sessionStorage.setItem(
        PENDING_RETURN_KEY,
        JSON.stringify({
          plan_sku: plan.sku,
          billing_cycle: cycle,
          organization_name: orgName || '',
          flow,
          ts: Date.now(),
        })
      );
    } catch {}
  }

  function readPendingReturnMeta() {
    try {
      const raw = sessionStorage.getItem(PENDING_RETURN_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || Date.now() - (parsed.ts || 0) > 60 * 60 * 1000) {
        sessionStorage.removeItem(PENDING_RETURN_KEY);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function clearPendingReturnMeta() {
    try { sessionStorage.removeItem(PENDING_RETURN_KEY); } catch {}
  }

  async function finalizeActivationSuccess(plan, sub) {
    clearPendingReturnMeta();
    state.selectedPlan = plan;
    state.activatedSub = sub || null;
    await app.refreshSession?.();
    state.view = 'success';
    const dlg = getDialog();
    if (dlg && !dlg.open) showSheetSurface();
    renderSheet();
    app.toast(`¡${plan?.display_name || 'Credo One'} activado!`);
  }

  // Runs automatically on app startup to resume PayPal redirect-mode returns (plans, subscriptions, & Studio campaigns)
  async function handlePayPalReturnIfPresent() {
    if (isMobileNativeApp()) return;
    const params = new URLSearchParams(window.location.search);
    const isOrderReturn = params.get('paypal_return') === '1';
    const isSubReturn = params.get('paypal_sub_return') === '1';
    const isCampaignReturn = params.get('paypal_campaign_return') === '1';
    const isWhopReturn = params.get('whop_return') === '1';
    const isWhopCampaignReturn = params.get('whop_campaign_return') === '1';
    const isCancel = params.get('paypal_cancel') === '1' || params.get('paypal_campaign_cancel') === '1';

    if (!isOrderReturn && !isSubReturn && !isCampaignReturn && !isWhopReturn && !isWhopCampaignReturn && !isCancel) return;

    const cleanUrl = `${window.location.pathname}${window.location.hash || '#/feed'}`;
    try {
      history.replaceState(null, '', cleanUrl);
    } catch {}

    if (isCancel) {
      clearPendingReturnMeta();
      app.toast('Pago cancelado. Puedes intentarlo cuando gustes.');
      return;
    }

    if (!app.token) {
      app.toast('Inicia sesión para completar la activación de tu pago.');
      return;
    }

    if (isWhopCampaignReturn) {
      const campId = Number(params.get('campaign_id') || 0);
      const orgId = Number(params.get('org_id') || 0);
      const whopPayId = params.get('payment') || params.get('payment_id') || params.get('receipt_id') || '';
      const whopStatus = String(params.get('status') || '').toLowerCase();
      if (whopStatus && whopStatus !== 'succeeded' && whopStatus !== 'paid' && whopStatus !== 'completed') {
        app.toast('El pago no se completó. Puedes intentarlo nuevamente.');
        return;
      }
      if (campId && whopPayId) {
        try {
          app.toast('Confirmando pago de tu campaña…');
          await app.api(`/api/v1/studio/campaigns/${campId}/whop-confirm`, {
            method: 'POST',
            body: { org_id: orgId || undefined, payment_id: whopPayId },
          });
          app.toast('¡Pago confirmado! Tu anuncio está en revisión por Credo OS.');
        } catch (err) {
          app.toast(err?.message || 'Pago recibido; sincronizando campaña…');
        }
      } else {
        app.toast('Pago procesado. Actualizando estado de tu campaña…');
      }
      if (location.hash.startsWith('#/studio')) app.navigate?.();
      else location.hash = '#/studio/campaigns';
      return;
    }

    if (isWhopReturn) {
      await refreshPlans();
      const pending = readPendingReturnMeta() || {};
      const sku = params.get('plan_sku') || pending.plan_sku;
      const cycle = params.get('billing_cycle') || pending.billing_cycle || 'monthly';
      const orgName = params.get('org_name') || pending.organization_name || '';
      const plan = state.plans.find((p) => p.sku === sku) || state.plans[0];
      const whopPayId = params.get('payment') || params.get('payment_id') || params.get('receipt_id') || '';
      const whopStatus = String(params.get('status') || '').toLowerCase();
      if (whopStatus && whopStatus !== 'succeeded' && whopStatus !== 'paid' && whopStatus !== 'completed') {
        clearPendingReturnMeta();
        app.toast('El pago no se completó.');
        return;
      }
      try {
        if (whopPayId) {
          app.toast('Verificando tu pago…');
          const res = await app.api('/api/v1/credo-one/whop/confirm', {
            method: 'POST',
            body: {
              payment_id: whopPayId,
              plan_sku: sku,
              billing_cycle: cycle,
              organization_name: orgName,
            },
          });
          await finalizeActivationSuccess(plan, res.subscription);
        } else {
          await app.refreshSession?.();
          if (app.user?.active_plan_sku) {
            await finalizeActivationSuccess(plan, null);
          } else {
            app.toast('Pago en verificación; recarga en unos segundos si tu plan aún no aparece activo.');
          }
        }
      } catch (err) {
        app.toast(err?.message || 'Pago recibido; si no se refleja al instante, recarga en unos segundos.');
      }
      return;
    }

    if (isCampaignReturn) {
      const campId = Number(params.get('campaign_id') || 0);
      const orgId = Number(params.get('org_id') || 0);
      const orderId = params.get('token') || params.get('order_id') || '';
      if (campId && orderId) {
        try {
          app.toast('Confirmando pago de tu campaña…');
          await app.api(`/api/v1/studio/campaigns/${campId}/paypal-capture`, {
            method: 'POST',
            body: { org_id: orgId || undefined, order_id: orderId },
          });
          app.toast('¡Pago confirmado! Tu anuncio está en revisión por Credo OS.');
          if (location.hash.startsWith('#/studio')) {
            app.navigate?.();
          } else {
            location.hash = '#/studio/campaigns';
          }
        } catch (err) {
          app.toast(err?.message || 'No se pudo verificar el pago de la campaña.');
        }
      }
      return;
    }

    await refreshPlans();
    const pending = readPendingReturnMeta() || {};
    const sku = params.get('plan_sku') || pending.plan_sku;
    const cycle = params.get('billing_cycle') || pending.billing_cycle || 'monthly';
    const orgName = params.get('org_name') || pending.organization_name || '';
    const plan = state.plans.find((p) => p.sku === sku) || state.plans[0];

    try {
      if (isOrderReturn) {
        const orderId = params.get('token') || params.get('order_id');
        if (!orderId) return;
        app.toast('Confirmando tu pago…');
        const res = await app.api(`/api/v1/credo-one/paypal/orders/${encodeURIComponent(orderId)}/capture`, {
          method: 'POST',
          body: {
            plan_sku: sku,
            billing_cycle: cycle,
            organization_name: orgName,
            payment_method: 'Pago en línea',
          },
        });
        await finalizeActivationSuccess(plan, res.subscription);
      } else if (isSubReturn) {
        const subId = params.get('subscription_id') || params.get('ba_token') || params.get('token');
        if (!subId) return;
        app.toast('Activando tu suscripción Credo One…');
        const res = await app.api('/api/v1/credo-one/subscriptions/confirm', {
          method: 'POST',
          body: {
            subscription_id: subId,
            plan_sku: sku,
            billing_cycle: cycle,
            organization_name: orgName,
          },
        });
        await finalizeActivationSuccess(plan, res.subscription);
      }
    } catch (err) {
      app.toast(err?.message || 'No se pudo completar la verificación del pago.');
    }
  }

  function renderPlanCard(plan) {
    const isAnnual = state.cycle === 'annual';
    const isEnt = Boolean(plan.is_enterprise);
    const isCurrent = app.user?.active_plan_sku === plan.sku;
    const priceCents = isAnnual ? plan.price_annual_cents : plan.price_monthly_cents;
    const monthlyEquiv = isAnnual ? Math.round(plan.price_annual_cents / 12) : plan.price_monthly_cents;
    const features = Array.isArray(plan.features) ? plan.features : [];

    const tierClass = isEnt
      ? 'co-card--enterprise'
      : plan.is_popular
        ? 'co-card--popular'
        : 'co-card--standard';

    return `
      <article class="co-card ${tierClass}" data-sku="${app.esc(plan.sku)}">
        <div class="co-card-top">
          ${plan.is_popular || isEnt || isCurrent ? `
            <div class="co-card-badges">
              ${plan.is_popular ? '<span class="co-badge-popular">Popular</span>' : ''}
              ${isEnt ? '<span class="co-badge-gold">Corporativo</span>' : ''}
              ${isCurrent ? '<span class="co-badge-active">Activo</span>' : ''}
            </div>
          ` : ''}
          <h3 class="co-card-title">${app.esc(plan.display_name)}</h3>
          <p class="co-card-sub">${app.esc(plan.subtitle)}</p>
        </div>

        <div class="co-card-price-block">
          ${isEnt ? `
            <div class="co-price-row">
              <span class="co-price-val co-price-gold">${formatUsd(plan.price_monthly_cents)}</span>
              <span class="co-price-unit">/ mes</span>
            </div>
            <p class="co-price-note">Suscripción mensual directa · Activación inmediata</p>
          ` : `
            <div class="co-price-row">
              <span class="co-price-val">${formatUsd(priceCents)}</span>
              <span class="co-price-unit">/ ${isAnnual ? 'año' : 'mes'}</span>
            </div>
            <p class="co-price-note">${
              isAnnual
                ? `Equivale a ${formatUsd(monthlyEquiv)} al mes`
                : `${formatUsd(plan.price_annual_cents)} al año (2 meses gratis)`
            }</p>
          `}
        </div>

        <ul class="co-feature-list">
          ${features.map((ft) => `
            <li>
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
                <circle cx="10" cy="10" r="9" fill="${isEnt ? 'rgba(212,175,55,0.16)' : 'rgba(56,189,248,0.14)'}"/>
                <path d="M6.2 10.2 8.7 12.6 13.8 7.5" stroke="${isEnt ? '#D4AF37' : '#38BDF8'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
              <span>${app.esc(ft)}</span>
            </li>`).join('')}
        </ul>

        <div class="co-card-foot">
          <button type="button" class="co-cta-btn ${isEnt ? 'co-cta-gold' : plan.is_popular ? 'co-cta-sapphire' : 'co-cta-glass'}" data-choose-plan="${app.esc(plan.sku)}" ${isEnt ? 'data-force-monthly="1"' : ''} ${isCurrent ? 'disabled' : ''}>
            <span>${isCurrent ? 'Plan actual' : 'Suscribirme'}</span>
          </button>
        </div>
      </article>
    `;
  }

  function renderIndependentAdsView() {
    const budget = Math.max(1, Math.min(2500, Math.round(Number(state.adsBudgetUsd) || 25)));
    const days = Math.max(1, Math.min(30, Math.round(Number(state.adsDurationDays) || 3)));
    const reach = budget * 500;
    const dailyApprox = (budget / days).toFixed(2);
    const presets = [5, 15, 30, 50, 100, 250, 500];

    return `
      <div class="co-card co-card--rotating-blue" style="max-width:640px;margin:0 auto;padding:24px">
        <h3 class="co-card-title" style="font-size:1.22rem;margin-bottom:4px">Elige cuánto deseas invertir</h3>
        <p class="co-card-sub" style="margin-bottom:16px">
          Promociona tu evento, negocio o comunidad sin suscripción mensual. Cada $1 llega a 500 personas.
        </p>

        <div style="display:flex;flex-wrap:wrap;gap:7px;margin-bottom:16px" role="group" aria-label="Montos rápidos">
          ${presets
            .map(
              (amt) => `
            <button type="button" class="co-cycle-btn${budget === amt ? ' is-active' : ''}" data-co-ad-preset="${amt}" style="padding:6px 13px;font-size:0.82rem">
              $${amt}
            </button>`
            )
            .join('')}
        </div>

        <div class="co-form-grid" style="margin-bottom:16px">
          <div class="co-field">
            <label for="coAdCustomUsd">Presupuesto (USD)</label>
            <input id="coAdCustomUsd" type="number" min="1" max="2500" step="1" value="${budget}" />
            <input id="coAdCustomRange" type="range" min="1" max="1000" step="1" value="${Math.min(1000, budget)}" style="padding:0;accent-color:#38BDF8;margin-top:6px" />
          </div>
          <div class="co-field">
            <label for="coAdDurationDays">Duración</label>
            <select id="coAdDurationDays">
              ${[1, 2, 3, 5, 7, 10, 14, 21, 30]
                .map((d) => `<option value="${d}"${days === d ? ' selected' : ''}>${d} día${d === 1 ? '' : 's'} (~$${(budget / d).toFixed(2)}/día)</option>`)
                .join('')}
            </select>
          </div>
        </div>

        <div class="co-summary-box" style="margin-bottom:16px">
          <div class="co-summary-row">
            <span>Inversión</span>
            <strong id="coAdSummaryUsd">$${budget.toLocaleString('en-US')} USD</strong>
          </div>
          <div class="co-summary-row co-summary-total">
            <span>Alcance estimado</span>
            <strong id="coAdSummaryReach" style="color:#38BDF8">${reach.toLocaleString('es-DO')} personas</strong>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
          <button type="button" class="co-cta-btn co-cta-sapphire" id="coLaunchSelfServeAdBtn" style="flex:1;min-width:220px">
            <span id="coLaunchSelfServeAdTxt">Crear anuncio · $${budget.toLocaleString('en-US')} USD</span>
          </button>
          <button type="button" class="co-cta-btn co-cta-glass" id="coOpenExistingAdsBtn" style="width:auto;padding-inline:16px">
            <span>Mis anuncios</span>
          </button>
        </div>
      </div>
    `;
  }

  function getPlansHeaderCopy() {
    const activeMeta = app.getPlanMeta?.(app.user) || null;
    const title = activeMeta ? activeMeta.name : 'Credo One';
    const subtitle =
      state.audience === 'business'
        ? 'Herramientas y alcance para parroquias, negocios e instituciones.'
        : 'Disfruta Credo sin anuncios, con audio continuo e insignia en tu perfil.';
    return { isAdsTab: false, activeMeta, title, subtitle };
  }

  function renderPlansDynamicBody() {
    const visiblePlans = state.plans.filter((p) => p.audience === state.audience);
    return `
      <div class="co-plans-grid ${state.audience === 'user' ? 'co-grid-2' : 'co-grid-3'}">
        ${visiblePlans.length > 0
          ? visiblePlans.map(renderPlanCard).join('')
          : Array.from({ length: state.audience === 'user' ? 2 : 3 }, () => `
              <div class="co-card" style="min-height:340px">
                <div class="skeleton" style="height:22px;width:45%;border-radius:8px;margin-bottom:12px"></div>
                <div class="skeleton" style="height:36px;width:55%;border-radius:10px;margin-bottom:18px"></div>
                <div class="skeleton" style="height:14px;width:90%;border-radius:6px;margin-bottom:10px"></div>
                <div class="skeleton" style="height:14px;width:82%;border-radius:6px;margin-bottom:10px"></div>
                <div class="skeleton" style="height:14px;width:74%;border-radius:6px"></div>
              </div>`).join('')}
      </div>
    `;
  }

  function renderPlansView() {
    const { isAdsTab, activeMeta, title, subtitle } = getPlansHeaderCopy();

    return `
      <div class="co-sheet-head">
        <h1 class="co-sheet-title" id="coSheetTitle">${app.esc(title)}</h1>
        <p class="co-sheet-subtitle" id="coSheetSubtitle">${subtitle}</p>
        ${activeMeta ? `
          <div class="co-active-sheet-banner">
            ${app.renderPlanInsignia(app.user)}
            <span>Plan activo</span>
            <button type="button" id="coOpenBillingBtn" style="margin-left:6px;padding:3px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.22);background:rgba(255,255,255,0.12);color:#fff;font-size:0.74rem;font-weight:700;cursor:pointer">Mi suscripción ›</button>
          </div>` : (app.user ? `
          <div style="margin-top:8px">
            <button type="button" class="co-back-btn" id="coOpenBillingBtn" style="margin:0;padding:5px 12px;font-size:0.78rem">Mis pagos ›</button>
          </div>` : '')}

        <div class="co-controls-bar">
          <div class="seg-tabs co-seg-audience" role="tablist" aria-label="Categoría">
            <button type="button" role="tab" class="seg-tab${state.audience === 'user' ? ' is-active' : ''}" aria-selected="${state.audience === 'user'}" data-co-audience="user">Personal</button>
            <button type="button" role="tab" class="seg-tab${state.audience === 'business' ? ' is-active' : ''}" aria-selected="${state.audience === 'business'}" data-co-audience="business">Empresas</button>
          </div>

          <div class="co-cycle-switch" id="coCycleSwitch" role="group" aria-label="Frecuencia">
            <button type="button" class="co-cycle-btn${state.cycle === 'monthly' ? ' is-active' : ''}" data-co-cycle="monthly">Mensual</button>
            <button type="button" class="co-cycle-btn${state.cycle === 'annual' ? ' is-active' : ''}" data-co-cycle="annual">
              <span>Anual</span>
              <span class="co-save-chip">-17%</span>
            </button>
          </div>
        </div>
      </div>

      <div id="coPlansDynamicStage">
        ${renderPlansDynamicBody()}
      </div>
    `;
  }

  function renderCheckoutView() {
    const plan = state.selectedPlan;
    if (!plan) return renderPlansView();
    const isAnnual = state.cycle === 'annual';
    const priceCents = isAnnual ? plan.price_annual_cents : plan.price_monthly_cents;
    const hasWhop = Boolean(state.whop.checkout_ready);
    const hasPayPal = Boolean(state.paypal.client_id);
    const activeEngine =
      state.paymentEngine === 'whop' && hasWhop
        ? 'whop'
        : hasPayPal
          ? 'paypal'
          : hasWhop
            ? 'whop'
            : 'none';

    return `
      <div class="co-subview co-subview--narrow co-slide-in">
        <button type="button" class="co-back-btn" id="coBackToPlans">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>
          <span>Planes</span>
        </button>

        <div class="co-clean-checkout-card">
          <div class="co-clean-plan-bar">
            <div>
              <div class="co-clean-plan-name" id="coSheetTitle">${app.esc(plan.display_name)}</div>
              <div class="co-clean-plan-cycle">Suscripción ${isAnnual ? 'anual' : 'mensual'} · Cancela cuando quieras</div>
            </div>
            <div class="co-clean-plan-price">
              <strong>${formatUsd(priceCents)}</strong>
              <span>USD / ${isAnnual ? 'año' : 'mes'}</span>
            </div>
          </div>

          ${plan.audience === 'business' ? `
            <div class="co-field">
              <label for="coOrgName">Nombre de tu organización o negocio</label>
              <input id="coOrgName" type="text" placeholder="Ej. Parroquia San José" value="${app.esc(app.user?.full_name || '')}" />
            </div>` : ''}

          ${!app.user ? `
            <div class="co-auth-prompt">
              <p>Inicia sesión para activar tu suscripción.</p>
              <button type="button" class="co-cta-btn co-cta-sapphire" id="coCheckoutLoginBtn">Iniciar sesión</button>
            </div>
          ` : isMobileNativeApp() ? `
            <div style="padding:14px 4px 4px;display:flex;flex-direction:column;gap:12px;text-align:center">
              <p style="margin:0;font-size:0.86rem;line-height:1.5;color:#CBD5E1">
                Para completar tu compra de forma segura, abriremos la versión web de Credo en tu navegador con tu sesión ya iniciada.
              </p>
              <button type="button" class="co-cta-btn co-cta-sapphire" id="coOpenWebCheckoutBtn">
                <span>Continuar compra en la web ↗</span>
              </button>
            </div>
          ` : activeEngine === 'none' ? `
            <div class="co-paypal-pending">
              <strong>Pagos no disponibles temporalmente</strong>
              <p>Intenta nuevamente en unos minutos.</p>
            </div>
          ` : `
            ${hasWhop && hasPayPal ? `
              <div class="co-flow-tabs" role="tablist" aria-label="Método de pago" style="margin-bottom:0">
                <button type="button" role="tab" class="co-flow-tab${activeEngine === 'whop' ? ' is-active' : ''}" data-co-engine="whop">Tarjeta</button>
                <button type="button" role="tab" class="co-flow-tab${activeEngine === 'paypal' ? ' is-active' : ''}" data-co-engine="paypal">Billetera digital</button>
              </div>
            ` : ''}

            <label class="credo-legal-check" style="font-size:0.8rem;color:#D1D5DB;padding:2px 2px">
              <input type="checkbox" id="coCheckoutTerms" ${state.termsAcceptedInSession ? 'checked' : ''} />
              <span>
                Acepto los <a href="/terminos" target="_blank" rel="noopener noreferrer" style="color:#7DD3FC">Términos</a> y la
                <a href="/pagos" target="_blank" rel="noopener noreferrer" style="color:#7DD3FC">Política de Pagos (No Reembolsos)</a>.
              </span>
            </label>

            <div id="coPayPalStatus" class="co-pp-status" hidden></div>
            <div id="coPayPalError" class="co-inline-error" hidden></div>

            ${activeEngine === 'whop' ? `
              <div id="coWhopEmbedWrap">
                <div id="coWhopEmbedHost" style="min-height:110px;border-radius:16px;overflow:hidden;border:1px solid rgba(255,255,255,0.1);background:rgba(9,11,16,0.75)">
                  ${state.termsAcceptedInSession ? `
                    <div class="co-paypal-loading">Cargando formulario de pago…</div>
                  ` : `
                    <div style="padding:16px;text-align:center">
                      <button type="button" class="co-cta-btn co-cta-sapphire" id="coUnlockWhopEngineBtn">
                        <span>Continuar al pago</span>
                      </button>
                    </div>
                  `}
                </div>
                <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:14px;margin-top:10px">
                  <a id="coWhopHostedFallback" href="#" target="_self" hidden style="font-size:0.78rem;color:#9CA3AF;text-decoration:underline">
                    Abrir pago en pantalla completa ↗
                  </a>
                </div>
              </div>
            ` : `
              <div id="coPayPalMessageSlot" class="co-pp-msg-slot" hidden></div>
              <div id="coPayPalVaultRow" class="co-vault-row" hidden>
                <label class="co-vault-check">
                  <input type="checkbox" id="coVaultCheckbox" ${state.vaultPaymentMethod ? 'checked' : ''} />
                  <span>Guardar método para próximos pagos</span>
                </label>
              </div>
              <div id="coPayPalButtonsHost" class="co-paypal-host">
                <div class="co-paypal-loading">Cargando pasarela de pago…</div>
              </div>
              <div id="coCardFieldsSection" class="co-cardfields-wrap" hidden></div>
              <button type="button" class="co-cta-btn co-cta-glass" id="coDirectHostedPayBtn" style="min-height:40px;font-size:0.8rem">
                <span>Abrir pago en pantalla completa ↗</span>
              </button>
              <div id="coPayPalNotice" class="co-pp-notice" hidden></div>
            `}
          `}
        </div>
      </div>
    `;
  }

  function renderEnterpriseView() {
    return renderCheckoutView();
  }

  function renderSuccessView() {
    const plan = state.selectedPlan;
    const canStudio = Boolean(plan?.studio_access);
    return `
      <div class="co-subview co-slide-in co-success-box">
        <div class="co-sapphire-seal">✓</div>
        <h1 class="co-sheet-title" id="coSheetTitle">¡Bienvenido a ${app.esc(plan?.display_name || 'Credo One')}!</h1>
        <p class="co-sheet-subtitle" style="max-width:520px">
          Tu pago ha sido verificado y tus beneficios ya se aplicaron a tu cuenta en tiempo real.
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:20px">
          ${canStudio ? `
            <button type="button" class="co-cta-btn co-cta-sapphire" style="width:auto;padding-inline:24px" id="coGoStudioBtn">
              <span>Abrir Credo One Studio</span>
            </button>` : ''}
          <button type="button" class="co-cta-btn co-cta-glass" style="width:auto;padding-inline:22px" id="coDoneBtn">Ver mi plan y recibo</button>
        </div>
      </div>
    `;
  }

  function renderBillingView() {
    const subs = state.billingData?.subscriptions || [];
    const txs = state.billingData?.transactions || [];
    const activeSub = subs.find((s) => s.status === 'active') || null;
    const isSandboxKey = state.paypal?.effective_env === 'sandbox';
    const fmtDate = (iso) => {
      if (!iso) return '—';
      try {
        return new Date(iso).toLocaleString('es-DO', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      } catch {
        return iso;
      }
    };

    return `
      <div class="co-subview co-subview--narrow co-slide-in">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px">
          <button type="button" class="co-back-btn" id="coBackToPlans" style="margin:0">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>
            <span>Planes</span>
          </button>
        </div>

        <h1 class="co-sheet-title" id="coSheetTitle" style="text-align:left;font-size:1.45rem;margin-bottom:14px">Mi suscripción</h1>

        ${state.billingLoading && !state.billingData ? `
          <div class="co-billing-card">
            <div class="skeleton" style="height:22px;width:45%;border-radius:8px;margin-bottom:10px"></div>
            <div class="skeleton" style="height:16px;width:72%;border-radius:6px"></div>
          </div>
        ` : activeSub ? `
          <div class="co-billing-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
              <div>
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
                  ${app.renderPlanInsignia(app.user)}
                  <strong style="font-size:1.06rem;color:#fff">${app.esc(activeSub.display_name || 'Credo One')}</strong>
                  <span class="co-badge-active">Activo</span>
                </div>
                <p class="co-card-sub" style="margin:0">
                  Renovación ${activeSub.billing_cycle === 'annual' ? 'anual' : 'mensual'} · Vigente hasta <strong>${app.esc(fmtDate(activeSub.current_period_end))}</strong>
                </p>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="co-cta-btn co-cta-glass" id="coChangePlanBtn" style="width:auto;min-height:36px;padding:6px 13px;font-size:0.78rem">Cambiar</button>
                <button type="button" class="co-cta-btn co-cta-glass" id="coCancelMySubBtn" style="width:auto;min-height:36px;padding:6px 13px;font-size:0.78rem;color:#FCA5A5;border-color:rgba(248,113,113,0.32)">Cancelar</button>
              </div>
            </div>
          </div>
        ` : `
          <div class="co-billing-card">
            <strong style="color:#fff">Sin suscripción activa</strong>
            <p class="co-card-sub" style="margin:4px 0 12px">Elige un plan para disfrutar Credo sin anuncios.</p>
            <button type="button" class="co-cta-btn co-cta-sapphire" id="coChangePlanBtn" style="width:auto;padding-inline:18px">Ver planes</button>
          </div>
        `}

        <h2 style="font-size:0.92rem;font-weight:700;color:#D1D5DB;margin:16px 0 10px">Historial de pagos</h2>
        ${txs.length === 0 ? `
          <div class="co-billing-card" style="text-align:center;color:#9CA3AF;font-size:0.84rem">
            Aún no tienes pagos registrados.
          </div>
        ` : `
          <div class="co-tx-list">
            ${txs.map((tx) => {
              const st = String(tx.status || 'completed').toLowerCase();
              const isRefunded = st === 'refunded' || st === 'failed';
              const stLabel = st === 'refunded' ? 'Reembolsado' : st === 'failed' ? 'Fallido' : 'Completado';
              const pillCls = isRefunded ? 'co-status-pill co-status-rejected' : 'co-badge-active';
              const cleanTxTitle = String(tx.display_name || tx.description || 'Credo One')
                .replace(/\b(paypal|whop)(\s+sdk\s+v\d+|\s+checkout|\s+sandbox|\s+live|\s+smart\s+checkout)?\s*[·:-]?\s*/gi, '')
                .trim() || 'Credo One';
              return `
              <div class="co-tx-item">
                <div class="co-tx-meta">
                  <strong>${app.esc(cleanTxTitle)}</strong>
                  <small>${app.esc(fmtDate(tx.created_at))}</small>
                </div>
                <div class="co-tx-amt">
                  <strong>${formatUsd(tx.amount_cents)} ${app.esc(tx.currency || 'USD')}</strong>
                  <span class="${pillCls}" style="font-size:0.66rem">
                    ${stLabel}
                  </span>
                </div>
              </div>`;
            }).join('')}
          </div>
        `}
      </div>
    `;
  }

  // =========================================================================
  // ENGINE A: FULL PAYPAL WEB SDK v6 (6.72.6+) — ALL AUTOMATIONS & AMENITIES
  // =========================================================================
  async function mountPayPalV6({ dlg, host, errBox, statusBox, msgSlot, vaultRow, cardWrap, sdkBadge, tokenData, plan, seq }) {
    const isAnnual = state.cycle === 'annual';
    const amountUsd = ((isAnnual ? plan.price_annual_cents : plan.price_monthly_cents) / 100).toFixed(2);
    const ppPlanId = isAnnual ? plan.paypal_plan_id_annual : plan.paypal_plan_id_monthly;
    const useSubscription = state.checkoutFlow === 'subscription' && Boolean(ppPlanId && state.paypal.subscriptions_ready);

    const setStatus = (msg) => {
      if (!statusBox) return;
      if (!msg) {
        statusBox.hidden = true;
        statusBox.textContent = '';
      } else {
        statusBox.textContent = msg;
        statusBox.hidden = false;
      }
    };
    const setErr = (msg) => {
      if (!errBox) return;
      if (!msg) {
        errBox.hidden = true;
        errBox.textContent = '';
      } else {
        errBox.textContent = msg;
        errBox.hidden = false;
      }
    };

    const getOrgName = () => dlg.querySelector('#coOrgName')?.value?.trim() || '';

    const paypalV6 = await loadPayPalSdkV6Core(tokenData.sdk_v6_url || state.paypal.sdk_v6_url);
    if (seq !== state.mountSeq) return;

    const fullComponents = [
      'paypal-payments',
      'paypal-subscriptions',
      'paypal-guest-payments',
      'paypal-messages',
      'card-fields',
      'venmo-payments',
      'applepay-payments',
      'googlepay-payments',
    ];
    const coreComponents = [
      'paypal-payments',
      'paypal-subscriptions',
      'paypal-guest-payments',
      'paypal-messages',
      'card-fields',
    ];

    let sdkInstance;
    try {
      sdkInstance = await paypalV6.createInstance({
        clientToken: tokenData.client_token,
        components: fullComponents,
        pageType: 'checkout',
        locale: 'es-DO',
      });
    } catch {
      sdkInstance = await paypalV6.createInstance({
        clientToken: tokenData.client_token,
        components: coreComponents,
        pageType: 'checkout',
        locale: 'es-DO',
      });
    }
    if (seq !== state.mountSeq) return;

    if (sdkBadge) {
      sdkBadge.textContent = `SDK v6 · ${paypalV6.version || 'Live'}`;
      sdkBadge.classList.add('is-v6');
    }

    let eligibleMethods;
    try {
      eligibleMethods = await sdkInstance.findEligibleMethods({
        currencyCode: 'USD',
        ...(useSubscription ? { paymentFlow: 'RECURRING_PAYMENT' } : {}),
      });
    } catch {
      eligibleMethods = {
        _fallback: true,
        isEligible: (method) => method === 'paypal' || method === 'card',
        getDetails: () => ({}),
      };
    }
    if (seq !== state.mountSeq) return;

    // 1. Dynamic Pay Later promotional messaging (<paypal-message>)
    if (!useSubscription && !eligibleMethods._fallback && msgSlot && Number(amountUsd) >= 30 && typeof sdkInstance.createPayPalMessages === 'function') {
      try {
        sdkInstance.createPayPalMessages({ currencyCode: 'USD' });
        msgSlot.innerHTML = `<paypal-message amount="${app.esc(amountUsd)}" currency-code="USD" logo-position="inline" text-color="MONOCHROME" auto-bootstrap></paypal-message>`;
        msgSlot.hidden = false;
      } catch {}
    }

    // 2. Show 1-click PayPal Vaulting toggle ONLY when merchant account actually reports vault eligibility
    const vaultEligible = Boolean(!eligibleMethods._fallback && eligibleMethods.isEligible?.('vault'));
    if (!useSubscription && vaultEligible && vaultRow) {
      vaultRow.hidden = false;
      const chk = dlg.querySelector('#coVaultCheckbox');
      if (chk) {
        chk.onchange = () => {
          state.vaultPaymentMethod = Boolean(chk.checked);
        };
      }
    } else if (vaultRow) {
      vaultRow.hidden = true;
      state.vaultPaymentMethod = false;
    }

    // Helper: create Orders v2 on server (strictly F# 8 PricingKernel amounts, multi-funding ready)
    const assertCheckoutTerms = () => {
      const cb = dlg.querySelector('#coCheckoutTerms');
      if (cb && !cb.checked) {
        setErr('Marca la casilla de aceptación de Términos y Condiciones y Política de Pagos antes de pagar.');
        cb.focus();
        throw new Error('Debes aceptar los Términos y Condiciones y la Política de Pagos antes de continuar.');
      }
    };

    const createServerOrder = async (paymentSource = 'auto') => {
      assertCheckoutTerms();
      const res = await app.api('/api/v1/credo-one/paypal/orders', {
        method: 'POST',
        body: {
          plan_sku: plan.sku,
          billing_cycle: state.cycle,
          vault: state.vaultPaymentMethod,
          payment_source: paymentSource,
          organization_name: getOrgName(),
          terms_accepted: true,
        },
      });
      return { orderId: res.orderId || res.id, approve_url: res.approve_url || '' };
    };

    const captureServerOrder = async (orderId, methodLabel) => {
      setErr('');
      setStatus('Verificando y activando tu plan Credo One…');
      const res = await app.api(`/api/v1/credo-one/paypal/orders/${encodeURIComponent(orderId)}/capture`, {
        method: 'POST',
        body: {
          plan_sku: plan.sku,
          billing_cycle: state.cycle,
          organization_name: getOrgName(),
          payment_method: methodLabel,
        },
      });
      setStatus('');
      await finalizeActivationSuccess(plan, res.subscription);
    };

    const startWithPresentationCascade = async (session, payloadPromiseFactory, flowTag) => {
      setErr('');
      setStatus('Conectando con pasarela de pago segura…');
      const modes = getPresentationCascade();
      let lastErr = null;

      // CRITICAL PayPal Web SDK v6 contract:
      // session.start({ presentationMode }, orderOrSubPromise) MUST receive an INVOKED Promise
      // resolving to { orderId } or { subscriptionId } — NEVER an un-invoked callback function!
      const rawPromise = Promise.resolve().then(() => payloadPromiseFactory());
      const sdkPayloadPromise = rawPromise.then((res) => {
        if (res?.subscriptionId) return { subscriptionId: res.subscriptionId };
        if (res?.orderId) return { orderId: res.orderId };
        throw new Error('El servidor no devolvió un identificador de pago válido.');
      });
      // Prevent unhandled rejection warning if session.start fails before awaiting sdkPayloadPromise
      sdkPayloadPromise.catch(() => {});

      for (const presentationMode of modes) {
        try {
          if (presentationMode === 'redirect') {
            savePendingReturnMeta(plan, state.cycle, getOrgName(), flowTag);
          }
          await session.start({ presentationMode }, sdkPayloadPromise);
          setStatus('');
          return;
        } catch (err) {
          lastErr = err;
          if (err?.isRecoverable || /popup|blocked|payment-handler|presentation/i.test(err?.message || '')) {
            continue;
          }
          break;
        }
      }

      // Ultimate safety net: if every embedded/popup mode was blocked by browser policy,
      // redirect directly to official hosted approval URL returned by our server!
      try {
        const resolved = await rawPromise;
        const safeApprove = safePaymentGatewayUrl(resolved?.approve_url, app);
        if (safeApprove) {
          savePendingReturnMeta(plan, state.cycle, getOrgName(), flowTag);
          setStatus('Abriendo pasarela segura…');
          window.location.href = safeApprove;
          return;
        }
      } catch (serverErr) {
        lastErr = serverErr;
      }

      setStatus('');
      if (lastErr) {
        setErr(String(lastErr?.message || 'No se pudo iniciar la sesión de pago.').replace(/paypal|whop/gi, 'la pasarela'));
      }
    };

    host.innerHTML = '';
    host.classList.add('co-paypal-host--v6');
    const stack = document.createElement('div');
    stack.className = 'co-v6-btn-stack';
    host.appendChild(stack);

    // 3. SUBSCRIPTION SESSION (<paypal-button type="subscribe">)
    if (useSubscription && typeof sdkInstance.createPayPalSubscriptionPaymentSession === 'function') {
      const subSession = sdkInstance.createPayPalSubscriptionPaymentSession({
        onApprove: async (data) => {
          try {
            setStatus('Confirmando suscripción recurrente…');
            const res = await app.api('/api/v1/credo-one/subscriptions/confirm', {
              method: 'POST',
              body: {
                subscription_id: data.subscriptionId || data.subscriptionID,
                plan_sku: plan.sku,
                billing_cycle: state.cycle,
                organization_name: getOrgName(),
              },
            });
            setStatus('');
            await finalizeActivationSuccess(plan, res.subscription);
          } catch (err) {
            setStatus('');
            setErr(err?.message || 'No se pudo confirmar tu suscripción.');
          }
        },
        onCancel: () => {
          setStatus('');
        },
        onError: (err) => {
          setStatus('');
          setErr(String(err?.message || 'Error al procesar la suscripción.').replace(/paypal/gi, 'pasarela'));
        },
      });

      const subBtn = document.createElement('paypal-button');
      subBtn.setAttribute('type', 'subscribe');
      subBtn.className = 'paypal-blue co-v6-el';
      subBtn.addEventListener('click', () => {
        startWithPresentationCascade(
          subSession,
          async () => {
            assertCheckoutTerms();
            const created = await app.api('/api/v1/credo-one/paypal/subscriptions', {
              method: 'POST',
              body: {
                plan_sku: plan.sku,
                billing_cycle: state.cycle,
                organization_name: getOrgName(),
                terms_accepted: true,
              },
            });
            return {
              subscriptionId: created.subscriptionId || created.id,
              approve_url: created.approve_url || '',
            };
          },
          'subscription'
        );
      });
      stack.appendChild(subBtn);

      const altCardBtn = document.createElement('button');
      altCardBtn.type = 'button';
      altCardBtn.className = 'co-cta-btn co-cta-glass';
      altCardBtn.style.cssText = 'margin-top:2px;min-height:42px;font-size:0.85rem;';
      altCardBtn.innerHTML = '<span>💳 Pagar con Tarjeta de Débito o Crédito</span>';
      altCardBtn.addEventListener('click', () => {
        state.checkoutFlow = 'direct';
        renderSheet();
      });
      stack.appendChild(altCardBtn);
      return;
    }

    // 4. STANDARD PAYPAL BUTTON (<paypal-button type="pay">)
    if (eligibleMethods.isEligible('paypal') && typeof sdkInstance.createPayPalOneTimePaymentSession === 'function') {
      const ppSession = sdkInstance.createPayPalOneTimePaymentSession({
        onApprove: async (data) => {
          try {
            await captureServerOrder(data.orderId || data.orderID, 'Billetera digital');
          } catch (err) {
            setStatus('');
            setErr(err?.message || 'Error confirmando el pago.');
          }
        },
        onCancel: () => setStatus(''),
        onError: (err) => {
          setStatus('');
          setErr(String(err?.message || 'Error procesando el pago.').replace(/paypal/gi, 'pasarela'));
        },
      });

      if (typeof ppSession.hasReturned === 'function' && ppSession.hasReturned()) {
        ppSession.resume().catch(() => {});
      }

      const ppBtn = document.createElement('paypal-button');
      ppBtn.setAttribute('type', 'pay');
      ppBtn.className = 'paypal-blue co-v6-el';
      ppBtn.addEventListener('click', () => {
        startWithPresentationCascade(ppSession, () => createServerOrder('auto'), 'order');
      });
      stack.appendChild(ppBtn);
    }

    // 5. PAY LATER BUTTON (<paypal-pay-later-button>)
    if (eligibleMethods.isEligible('paylater') && typeof sdkInstance.createPayLaterOneTimePaymentSession === 'function') {
      const plSession = sdkInstance.createPayLaterOneTimePaymentSession({
        onApprove: async (data) => {
          try {
            await captureServerOrder(data.orderId || data.orderID, 'Pago a plazos');
          } catch (err) {
            setStatus('');
            setErr(err?.message || 'Error capturando pago a plazos.');
          }
        },
        onCancel: () => setStatus(''),
        onError: (err) => {
          setStatus('');
          setErr(err?.message || 'Error iniciando pago a plazos.');
        },
      });
      const plDetails = eligibleMethods.getDetails?.('paylater') || {};
      const plBtn = document.createElement('paypal-pay-later-button');
      if (plDetails.countryCode) plBtn.setAttribute('country-code', plDetails.countryCode);
      if (plDetails.productCode) plBtn.setAttribute('product-code', plDetails.productCode);
      plBtn.className = 'paypal-gold co-v6-el';
      plBtn.addEventListener('click', () => {
        startWithPresentationCascade(plSession, () => createServerOrder('auto'), 'paylater');
      });
      stack.appendChild(plBtn);
    }

    // 6. CREDIT BUTTON
    if (eligibleMethods.isEligible('credit') && typeof sdkInstance.createPayPalCreditOneTimePaymentSession === 'function') {
      const crSession = sdkInstance.createPayPalCreditOneTimePaymentSession({
        onApprove: async (data) => {
          try {
            await captureServerOrder(data.orderId || data.orderID, 'Línea de crédito');
          } catch (err) {
            setStatus('');
            setErr(err?.message || 'Error capturando el pago.');
          }
        },
        onCancel: () => setStatus(''),
        onError: (err) => {
          setStatus('');
          setErr(err?.message || 'Error procesando línea de crédito.');
        },
      });
      const crDetails = eligibleMethods.getDetails?.('credit') || {};
      const crBtn = document.createElement('paypal-credit-button');
      if (crDetails.countryCode) crBtn.setAttribute('country-code', crDetails.countryCode);
      crBtn.className = 'paypal-blue co-v6-el';
      crBtn.addEventListener('click', () => {
        startWithPresentationCascade(crSession, () => createServerOrder('auto'), 'credit');
      });
      stack.appendChild(crBtn);
    }

    // 7. VENMO BUTTON (<venmo-button>)
    if (eligibleMethods.isEligible('venmo') && typeof sdkInstance.createVenmoOneTimePaymentSession === 'function') {
      const venmoSession = sdkInstance.createVenmoOneTimePaymentSession({
        onApprove: async (data) => {
          try {
            await captureServerOrder(data.orderId || data.orderID, 'Billetera digital');
          } catch (err) {
            setStatus('');
            setErr(err?.message || 'Error capturando pago con Venmo.');
          }
        },
        onCancel: () => setStatus(''),
        onError: (err) => {
          setStatus('');
          setErr(err?.message || 'Error procesando Venmo.');
        },
      });
      const vBtn = document.createElement('venmo-button');
      vBtn.setAttribute('type', 'pay');
      vBtn.className = 'co-v6-el';
      vBtn.addEventListener('click', () => {
        startWithPresentationCascade(venmoSession, () => createServerOrder('auto'), 'venmo');
      });
      stack.appendChild(vBtn);
    }

    // 8. APPLE PAY (Safari / iOS / macOS when eligible)
    if (
      eligibleMethods.isEligible('applepay') &&
      window.ApplePaySession?.canMakePayments?.() &&
      typeof sdkInstance.createApplePayOneTimePaymentSession === 'function'
    ) {
      try {
        const appleSessionApi = await sdkInstance.createApplePayOneTimePaymentSession();
        const appleCfg = await appleSessionApi.config();
        if (appleCfg?.isEligible) {
          const apBtn = document.createElement('button');
          apBtn.type = 'button';
          apBtn.className = 'co-wallet-btn co-wallet-apple';
          apBtn.innerHTML = '<span>Pagar con  Pay</span>';
          apBtn.addEventListener('click', () => {
            try {
              const apReq = {
                countryCode: appleCfg.countryCode || 'US',
                currencyCode: 'USD',
                merchantCapabilities: appleCfg.merchantCapabilities || ['supports3DS'],
                supportedNetworks: appleCfg.supportedNetworks || ['visa', 'masterCard', 'amex'],
                total: { label: `Credo One · ${plan.display_name}`, amount: amountUsd, type: 'final' },
              };
              const session = new window.ApplePaySession(4, apReq);
              session.onvalidatemerchant = async (ev) => {
                try {
                  const res = await appleSessionApi.validateMerchant({ validationUrl: ev.validationURL });
                  session.completeMerchantValidation(res.merchantSession);
                } catch (e) {
                  session.abort();
                  setErr(e?.message || 'No se pudo validar Apple Pay.');
                }
              };
              session.onpaymentauthorized = async (ev) => {
                try {
                  const { orderId } = await createServerOrder('auto');
                  await appleSessionApi.confirmOrder({
                    orderId,
                    token: ev.payment.token,
                    billingContact: ev.payment.billingContact,
                  });
                  session.completePayment(window.ApplePaySession.STATUS_SUCCESS);
                  await captureServerOrder(orderId, 'Apple Pay');
                } catch (e) {
                  session.completePayment(window.ApplePaySession.STATUS_FAILURE);
                  setErr(e?.message || 'Error completando pago con Apple Pay.');
                }
              };
              session.begin();
            } catch (e) {
              setErr(e?.message || 'Apple Pay no pudo iniciarse en este dispositivo.');
            }
          });
          stack.appendChild(apBtn);
        }
      } catch {}
    }

    // 9. GUEST DEBIT / CREDIT CARD BUTTON (<paypal-basic-card-button>)
    if (typeof sdkInstance.createPayPalGuestOneTimePaymentSession === 'function') {
      try {
        const guestSession = await sdkInstance.createPayPalGuestOneTimePaymentSession({
          onApprove: async (data) => {
            try {
              await captureServerOrder(data.orderId || data.orderID, 'Tarjeta');
            } catch (err) {
              setStatus('');
              setErr(err?.message || 'Error capturando pago con tarjeta.');
            }
          },
          onCancel: () => setStatus(''),
          onError: (err) => {
            setStatus('');
            setErr(err?.message || 'Error en checkout con tarjeta.');
          },
        });
        if (seq !== state.mountSeq) return;
        if (guestSession && typeof guestSession.start === 'function') {
          const guestContainer = document.createElement('paypal-basic-card-container');
          guestContainer.className = 'co-v6-el';
          const guestBtn = document.createElement('paypal-basic-card-button');
          guestBtn.className = 'co-v6-el';
          guestBtn.addEventListener('click', () => {
            startWithPresentationCascade(guestSession, () => createServerOrder('auto'), 'guest_card');
          });
          guestContainer.appendChild(guestBtn);
          stack.appendChild(guestContainer);
        }
      } catch (guestErr) {
        console.warn('[credo-one] Guest card button unavailable:', guestErr?.message || guestErr);
      }
    }

    // 10. PCI-DSS INLINE CARD FIELDS — ONLY mount when merchant account has ACDC (advanced_cards) enabled!
    // Dominican Republic / non-ACDC accounts use <paypal-basic-card-button> & Smart Checkout seamlessly.
    if (
      cardWrap &&
      !eligibleMethods._fallback &&
      eligibleMethods.isEligible('advanced_cards') &&
      typeof sdkInstance.createCardFieldsOneTimePaymentSession === 'function'
    ) {
      try {
        const cardSession = sdkInstance.createCardFieldsOneTimePaymentSession();
        const cfStyle = {
          input: { color: '#09090B' },
          '.invalid': { color: '#DC2626' },
        };

        cardWrap.innerHTML = `
          <div class="co-cf-divider"><span>O paga directamente con tu tarjeta</span></div>
          <div class="co-cf-box">
            <div class="co-cf-head">
              <strong>Tarjeta de Débito o Crédito</strong>
              <span id="coCfBrand" class="co-cf-brand">Visa · Mastercard · Amex</span>
            </div>
            <div class="co-cf-grid">
              <div class="co-cf-slot co-cf-full"><label>Titular</label><div id="coCfName" class="co-cf-iframe-slot"></div></div>
              <div class="co-cf-slot co-cf-full"><label>Número de tarjeta</label><div id="coCfNumber" class="co-cf-iframe-slot"></div></div>
              <div class="co-cf-slot"><label>Vencimiento</label><div id="coCfExpiry" class="co-cf-iframe-slot"></div></div>
              <div class="co-cf-slot"><label>CVV / CVC</label><div id="coCfCvv" class="co-cf-iframe-slot"></div></div>
            </div>
            <button type="button" class="co-cta-btn co-cta-sapphire" id="coCfSubmitBtn" style="margin-top:12px">
              <span>Pagar ${app.esc(formatUsd(isAnnual ? plan.price_annual_cents : plan.price_monthly_cents))} USD con Tarjeta</span>
            </button>
          </div>
        `;

        const nameEl = cardSession.createCardFieldsComponent({ type: 'name', placeholder: 'Nombre del titular', style: cfStyle });
        const numEl = cardSession.createCardFieldsComponent({ type: 'number', placeholder: '0000 0000 0000 0000', style: cfStyle });
        const expEl = cardSession.createCardFieldsComponent({ type: 'expiry', placeholder: 'MM / AA', style: cfStyle });
        const cvvEl = cardSession.createCardFieldsComponent({ type: 'cvv', placeholder: 'CVV', style: cfStyle });

        cardWrap.querySelector('#coCfName')?.appendChild(nameEl);
        cardWrap.querySelector('#coCfNumber')?.appendChild(numEl);
        cardWrap.querySelector('#coCfExpiry')?.appendChild(expEl);
        cardWrap.querySelector('#coCfCvv')?.appendChild(cvvEl);

        numEl.addEventListener?.('cardtypechange', (ev) => {
          const nice = ev?.detail?.cards?.[0]?.niceType;
          const bEl = cardWrap.querySelector('#coCfBrand');
          if (bEl && nice) bEl.textContent = nice;
        });

        const cfBtn = cardWrap.querySelector('#coCfSubmitBtn');
        cfBtn?.addEventListener('click', async () => {
          setErr('');
          cfBtn.disabled = true;
          const span = cfBtn.querySelector('span');
          const origLabel = span?.textContent || '';
          if (span) span.textContent = 'Procesando pago…';
          try {
            const { orderId } = await createServerOrder('card');
            const submitRes = await cardSession.submit(orderId);
            if (submitRes?.state === 'failed' || submitRes?.state === 'canceled') {
              throw new Error('La tarjeta no pudo ser verificada o el proceso fue cancelado.');
            }
            await captureServerOrder(orderId, 'Tarjeta');
          } catch (err) {
            setErr(err?.message || 'No se pudo procesar el pago con tarjeta.');
            cfBtn.disabled = false;
            if (span) span.textContent = origLabel;
          }
        });

        cardWrap.hidden = false;
      } catch {
        cardWrap.hidden = true;
      }
    } else if (cardWrap) {
      cardWrap.hidden = true;
    }

    if (stack.children.length === 0) {
      throw new Error('NO_V6_BUTTONS_MOUNTED');
    }
  }

  // =========================================================================
  // ENGINE B: RESILIENT LIVE SMART CHECKOUT (Server-Side Orders v2 & Subs v1)
  // =========================================================================
  async function mountPayPalV5Fallback({ dlg, host, errBox, statusBox, msgSlot, noticeBox, sdkBadge, plan, seq }) {
    const isAnnual = state.cycle === 'annual';
    const amountUsd = ((isAnnual ? plan.price_annual_cents : plan.price_monthly_cents) / 100).toFixed(2);
    const ppPlanId = isAnnual ? plan.paypal_plan_id_annual : plan.paypal_plan_id_monthly;
    const useSubscription = state.checkoutFlow === 'subscription' && Boolean(ppPlanId && state.paypal.subscriptions_ready);
    const getOrgName = () => dlg.querySelector('#coOrgName')?.value?.trim() || '';

    const setStatus = (msg) => {
      if (!statusBox) return;
      statusBox.textContent = msg || '';
      statusBox.hidden = !msg;
    };
    const setErr = (msg) => {
      if (!errBox) return;
      errBox.textContent = msg || '';
      errBox.hidden = !msg;
    };

    const paypal = await loadPayPalSdkV5Fallback(state.paypal.client_id, useSubscription ? 'subscription' : 'capture');
    if (seq !== state.mountSeq) return;

    if (sdkBadge) {
      const isSb = state.paypal?.effective_env === 'sandbox';
      sdkBadge.textContent = isSb ? 'Modo Prueba' : 'Pago Seguro';
      sdkBadge.classList.add(isSb ? 'is-sandbox' : 'is-live');
    }

    if (!useSubscription && msgSlot && Number(amountUsd) >= 30) {
      msgSlot.innerHTML = `<div data-pp-message data-pp-placement="payment" data-pp-amount="${app.esc(amountUsd)}" data-pp-style-layout="text" data-pp-style-text-color="white" data-pp-style-logo-type="inline"></div>`;
      msgSlot.hidden = false;
    } else if (msgSlot) {
      msgSlot.innerHTML = '';
      msgSlot.hidden = true;
    }

    host.innerHTML = '';
    host.classList.remove('co-paypal-host--v6');

    const buttonCfg = {
      style: {
        shape: 'pill',
        color: 'blue',
        layout: 'vertical',
        label: useSubscription ? 'subscribe' : 'pay',
        height: 46,
      },
      onClick: () => {
        setErr('');
        setStatus('Conectando con pasarela de pago segura…');
      },
      onCancel: () => {
        setStatus('');
      },
      onError: (err) => {
        setStatus('');
        const raw = err?.message || String(err || '');
        setErr(
          raw.includes('popup') || raw.includes('window')
            ? 'Tu navegador bloqueó la ventana emergente de pago. Permite ventanas emergentes para credoapp.tech e intenta de nuevo.'
            : String(raw || 'Error procesando el pago.').replace(/paypal/gi, 'la pasarela')
        );
      },
    };

    if (useSubscription) {
      buttonCfg.createSubscription = async () => {
        const cb = dlg.querySelector('#coCheckoutTerms');
        if (cb && !cb.checked) {
          setErr('Marca la casilla de aceptación de Términos y Condiciones y Política de Pagos antes de continuar.');
          cb.focus();
          throw new Error('Debes aceptar los Términos y Condiciones y la Política de Pagos.');
        }
        const res = await app.api('/api/v1/credo-one/paypal/subscriptions', {
          method: 'POST',
          body: {
            plan_sku: plan.sku,
            billing_cycle: state.cycle,
            organization_name: getOrgName(),
            terms_accepted: true,
          },
        });
        return res.subscriptionId || res.id;
      };
      buttonCfg.onApprove = async (data) => {
        try {
          setStatus('Activando tu suscripción Credo One…');
          const res = await app.api('/api/v1/credo-one/subscriptions/confirm', {
            method: 'POST',
            body: {
              subscription_id: data.subscriptionID || data.subscriptionId,
              plan_sku: plan.sku,
              billing_cycle: state.cycle,
              organization_name: getOrgName(),
            },
          });
          setStatus('');
          await finalizeActivationSuccess(plan, res.subscription);
        } catch (err) {
          setStatus('');
          setErr(err?.message || 'No se pudo confirmar tu suscripción con Credo.');
        }
      };
    } else if (state.paypal.oauth_healthy) {
      buttonCfg.createOrder = async () => {
        const cb = dlg.querySelector('#coCheckoutTerms');
        if (cb && !cb.checked) {
          setErr('Marca la casilla de aceptación de Términos y Condiciones y Política de Pagos antes de continuar.');
          cb.focus();
          throw new Error('Debes aceptar los Términos y Condiciones y la Política de Pagos.');
        }
        const res = await app.api('/api/v1/credo-one/paypal/orders', {
          method: 'POST',
          body: {
            plan_sku: plan.sku,
            billing_cycle: state.cycle,
            payment_source: 'auto',
            organization_name: getOrgName(),
            terms_accepted: true,
          },
        });
        return res.orderId || res.id;
      };
      buttonCfg.onApprove = async (data) => {
        try {
          setStatus('Confirmando tu pago…');
          const res = await app.api(`/api/v1/credo-one/paypal/orders/${encodeURIComponent(data.orderID || data.orderId)}/capture`, {
            method: 'POST',
            body: {
              plan_sku: plan.sku,
              billing_cycle: state.cycle,
              organization_name: getOrgName(),
              payment_method: 'Billetera digital',
            },
          });
          setStatus('');
          await finalizeActivationSuccess(plan, res.subscription);
        } catch (err) {
          setStatus('');
          setErr(err?.message || 'No se pudo confirmar tu pago con Credo.');
        }
      };
    } else {
      setErr('La pasarela de pago segura del servidor no está disponible temporalmente. Intenta con el botón de pago directo o más tarde.');
      return;
    }

    const buttons = paypal.Buttons(buttonCfg);
    if (buttons.isEligible && !buttons.isEligible()) {
      setErr('Esta modalidad de pago no está disponible para tu región o moneda.');
      return;
    }

    await buttons.render(host);

    if (noticeBox) {
      noticeBox.hidden = true;
    }
  }

  async function mountPayPalCheckout(dlg) {
    if (isMobileNativeApp()) return;
    const host = dlg.querySelector('#coPayPalButtonsHost');
    const errBox = dlg.querySelector('#coPayPalError');
    const statusBox = dlg.querySelector('#coPayPalStatus');
    const msgSlot = dlg.querySelector('#coPayPalMessageSlot');
    const vaultRow = dlg.querySelector('#coPayPalVaultRow');
    const cardWrap = dlg.querySelector('#coCardFieldsSection');
    const noticeBox = dlg.querySelector('#coPayPalNotice');
    const sdkBadge = dlg.querySelector('#coSdkBadge');
    const plan = state.selectedPlan;
    if (!host || !plan || !state.paypal.client_id) return;

    const seq = ++state.mountSeq;

    try {
      const tokenData = await app.api('/api/v1/credo-one/paypal/client-token', { noCache: true });
      if (seq !== state.mountSeq) return;

      if (tokenData?.v6_ready && tokenData?.client_token) {
        try {
          await mountPayPalV6({
            dlg,
            host,
            errBox,
            statusBox,
            msgSlot,
            vaultRow,
            cardWrap,
            sdkBadge,
            tokenData,
            plan,
            seq,
          });
          return;
        } catch (v6Err) {
          console.warn('[credo-one] SDK v6 fallback to Live Smart Checkout:', v6Err?.message || v6Err);
          if (seq !== state.mountSeq) return;
        }
      }

      await mountPayPalV5Fallback({
        dlg,
        host,
        errBox,
        statusBox,
        msgSlot,
        noticeBox,
        sdkBadge,
        plan,
        seq,
      });
    } catch (err) {
      if (seq !== state.mountSeq) return;
      host.innerHTML = '';
      if (errBox) {
        errBox.textContent = String(err?.message || 'No se pudo inicializar la pasarela de pago.').replace(/paypal/gi, 'la pasarela');
        errBox.hidden = false;
      }
    }
  }

  function bindPlansStageActions(dlg) {
    // Wire Independent Publicidad Calculator inside Credo One Sheet
    const syncAdsCalcDom = () => {
      const b = Math.max(1, Math.min(2500, Math.round(Number(state.adsBudgetUsd) || 25)));
      const d = Math.max(1, Math.min(30, Math.round(Number(state.adsDurationDays) || 3)));
      state.adsBudgetUsd = b;
      state.adsDurationDays = d;
      const reach = b * 500;
      const inp = dlg.querySelector('#coAdCustomUsd');
      const rng = dlg.querySelector('#coAdCustomRange');
      if (inp && Number(inp.value) !== b) inp.value = String(b);
      if (rng) rng.value = String(Math.min(1000, b));
      dlg.querySelectorAll('[data-co-ad-preset]').forEach((chip) => {
        chip.classList.toggle('is-active', Number(chip.dataset.coAdPreset) === b);
      });
      const usdEl = dlg.querySelector('#coAdSummaryUsd');
      if (usdEl) usdEl.textContent = `$${b.toLocaleString('en-US')} USD`;
      const dayEl = dlg.querySelector('#coAdSummaryDaily');
      if (dayEl) dayEl.textContent = `~$${(b / d).toFixed(2)} USD / día`;
      const durSel = dlg.querySelector('#coAdDurationDays');
      if (durSel) {
        Array.from(durSel.options).forEach((opt) => {
          const od = Math.max(1, Number(opt.value) || 1);
          opt.textContent = `${od} día${od === 1 ? '' : 's'} (~$${(b / od).toFixed(2)} USD/día)`;
        });
      }
      const rchEl = dlg.querySelector('#coAdSummaryReach');
      if (rchEl) rchEl.textContent = `${reach.toLocaleString('es-DO')} personas`;
      const btnTxt = dlg.querySelector('#coLaunchSelfServeAdTxt');
      if (btnTxt) btnTxt.textContent = `Crear anuncio · $${b.toLocaleString('en-US')} USD`;
    };

    dlg.querySelectorAll('[data-co-ad-preset]').forEach((chip) => {
      chip.addEventListener('click', () => {
        springPopElement(chip, 1.09);
        state.adsBudgetUsd = Number(chip.dataset.coAdPreset) || 25;
        syncAdsCalcDom();
      });
    });
    dlg.querySelector('#coAdCustomUsd')?.addEventListener('input', (e) => {
      state.adsBudgetUsd = Math.max(1, Math.min(2500, Math.round(Number(e.target.value) || 1)));
      syncAdsCalcDom();
    });
    dlg.querySelector('#coAdCustomRange')?.addEventListener('input', (e) => {
      state.adsBudgetUsd = Math.max(1, Math.min(2500, Math.round(Number(e.target.value) || 1)));
      syncAdsCalcDom();
    });
    dlg.querySelector('#coAdDurationDays')?.addEventListener('change', (e) => {
      state.adsDurationDays = Math.max(1, Math.min(30, Math.round(Number(e.target.value) || 3)));
      syncAdsCalcDom();
    });
    dlg.querySelector('#coLaunchSelfServeAdBtn')?.addEventListener('click', async () => {
      if (isMobileNativeApp()) {
        if (!app.user) {
          closeSheet();
          app.openAuthModal();
          return;
        }
        const ok = await app.openWebWithSession({
          next: 'ads',
          budget: state.adsBudgetUsd,
          days: state.adsDurationDays,
        });
        if (ok) closeSheet();
        return;
      }
      const targetHash = `#/publicidad?budget=${state.adsBudgetUsd}&days=${state.adsDurationDays}`;
      closeSheet();
      if (!app.user) {
        location.hash = targetHash;
        app.openAuthModal();
        return;
      }
      location.hash = targetHash;
    });
    dlg.querySelector('#coOpenExistingAdsBtn')?.addEventListener('click', () => {
      closeSheet();
      if (!app.user) {
        location.hash = '#/studio/campaigns';
        app.openAuthModal();
        return;
      }
      location.hash = '#/studio/campaigns';
    });

    // Choose Plan -> Embedded Checkout Slide (or secure external web handoff when running inside mobile app)
    dlg.querySelectorAll('[data-choose-plan]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sku = btn.dataset.choosePlan;
        const chosen = state.plans.find((p) => p.sku === sku) || null;
        state.selectedPlan = chosen;
        if (btn.dataset.forceMonthly === '1' || chosen?.is_enterprise) {
          state.cycle = 'monthly';
        }
        if (isMobileNativeApp()) {
          if (!app.user) {
            closeSheet();
            app.openAuthModal();
            return;
          }
          const origHtml = btn.innerHTML;
          btn.disabled = true;
          btn.textContent = 'Abriendo versión web…';
          const ok = await app.openWebWithSession({
            next: 'checkout',
            plan_sku: sku,
            cycle: state.cycle,
          });
          btn.disabled = false;
          btn.innerHTML = origHtml;
          if (ok) closeSheet();
          return;
        }
        if (state.whop.checkout_ready) {
          state.paymentEngine = 'whop';
          state.checkoutFlow = 'subscription';
        } else {
          state.paymentEngine = 'paypal';
          state.checkoutFlow = state.paypal.subscriptions_ready ? 'subscription' : 'direct';
        }
        state.view = 'checkout';
        renderSheet({ morphDir: 1 });
      });
    });
  }

  function updatePlansStageInPlace(dlg, { xDir = 0 } = {}) {
    const stageEl = dlg.querySelector('#coPlansDynamicStage');
    if (!stageEl) {
      renderSheet({ morphDir: xDir });
      return;
    }
    const { isAdsTab, title, subtitle } = getPlansHeaderCopy();
    const titleEl = dlg.querySelector('#coSheetTitle');
    const subEl = dlg.querySelector('#coSheetSubtitle');
    if (titleEl) titleEl.textContent = title;
    if (subEl) subEl.textContent = subtitle;

    dlg.querySelectorAll('[data-co-audience]').forEach((btn) => {
      const on = btn.dataset.coAudience === state.audience;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    dlg.querySelectorAll('[data-co-cycle]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.coCycle === state.cycle);
    });

    const cycleWrap = dlg.querySelector('#coCycleSwitch');
    if (cycleWrap) {
      const wasHidden = cycleWrap.hidden;
      cycleWrap.hidden = isAdsTab;
      if (wasHidden && !isAdsTab) {
        attachSegSpringPills(dlg);
      }
    }

    stageEl.innerHTML = renderPlansDynamicBody();
    bindPlansStageActions(dlg);
    springMorphPanel(stageEl, { xOffset: xDir * 22, yOffset: 10 });
  }

  function renderSheet({ morphDir = 0 } = {}) {
    const dlg = getDialog();
    if (!dlg) return;

    destroyWhopInstance();
    const backdrop = getBackdrop();

    const bodyHtml =
      state.view === 'checkout'
        ? renderCheckoutView()
        : state.view === 'enterprise'
          ? renderEnterpriseView()
          : state.view === 'success'
            ? renderSuccessView()
            : state.view === 'billing'
              ? renderBillingView()
              : renderPlansView();

    dlg.innerHTML = `
      <div class="co-sheet-surface">
        <div class="co-sheet-chrome" id="coDragHandle">
          <div class="co-drag-pill" aria-hidden="true"></div>
          <button type="button" class="co-close-circle" id="coCloseBtn" aria-label="Cerrar Credo One">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="co-sheet-scroll">
          ${bodyHtml}
        </div>
      </div>
    `;

    const closeBtnEl = dlg.querySelector('#coCloseBtn');
    closeBtnEl?.addEventListener('pointerdown', (e) => e.stopPropagation());
    closeBtnEl?.addEventListener('click', closeSheet);

    // Swipe-down to dismiss on the drag bar with 1:1 3D spatial background depth interpolation
    if (state.sheetCtrl) {
      state.sheetCtrl.destroy();
      state.sheetCtrl = null;
    }
    const handle = dlg.querySelector('#coDragHandle');
    const surface = dlg.querySelector('.co-sheet-surface');
    if (handle && surface) {
      state.sheetCtrl = attachDismissableSheet(surface, handle, {
        threshold: 110,
        onDismiss: () => closeSheet(),
        onProgress: (p) => {
          if (backdrop) backdrop.style.opacity = String(1 - p);
          syncSheetDepthState(p);
        },
      });
    }

    // Wire Segmented Controls with continuous Liquid Glass Spring Pills
    attachSegSpringPills(dlg);
    if (morphDir !== 0) {
      const scrollInner = dlg.querySelector('.co-sheet-scroll > *') || dlg.querySelector('.co-sheet-scroll');
      springMorphPanel(scrollInner, { xOffset: morphDir * 22, yOffset: 10 });
    }

    const AUD_ORDER = ['user', 'business', 'ads'];
    dlg.querySelectorAll('[data-co-audience]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.coAudience;
        if (next && next !== state.audience) {
          const dir = AUD_ORDER.indexOf(next) >= AUD_ORDER.indexOf(state.audience) ? 1 : -1;
          state.audience = next;
          updatePlansStageInPlace(dlg, { xDir: dir });
        }
      });
    });

    // Wire Billing Cycle Toggle (Mensual | Anual) in-place so pill flies smoothly!
    dlg.querySelectorAll('[data-co-cycle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.coCycle;
        if (next && next !== state.cycle) {
          const dir = next === 'annual' ? 1 : -1;
          state.cycle = next;
          updatePlansStageInPlace(dlg, { xDir: dir });
        }
      });
    });

    bindPlansStageActions(dlg);

    // Wire Payment Engine Tabs (Whop | PayPal)
    dlg.querySelectorAll('[data-co-engine]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.coEngine;
        if (next && next !== state.paymentEngine) {
          const dir = next === 'paypal' ? 1 : -1;
          state.paymentEngine = next;
          state.mountSeq += 1;
          renderSheet({ morphDir: dir });
        }
      });
    });

    // Wire Checkout Flow Tabs (Subscription | Direct/Card/Wallets)
    dlg.querySelectorAll('[data-co-flow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.coFlow;
        if (next && next !== state.checkoutFlow) {
          state.checkoutFlow = next;
          state.mountSeq += 1;
          renderSheet({ morphDir: 1 });
        }
      });
    });

    dlg.querySelector('#coEntInstantWhopBtn')?.addEventListener('click', async () => {
      if (isMobileNativeApp()) {
        const ok = await app.openWebWithSession({
          next: 'checkout',
          plan_sku: 'biz_one_enterprise',
          cycle: 'monthly',
        });
        if (ok) closeSheet();
        return;
      }
      state.selectedPlan = state.plans.find((p) => p.sku === 'biz_one_enterprise') || state.selectedPlan;
      state.paymentEngine = 'whop';
      state.checkoutFlow = 'subscription';
      state.view = 'checkout';
      renderSheet({ morphDir: 1 });
    });

    dlg.querySelector('#coOpenWebCheckoutBtn')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const plan = state.selectedPlan;
      if (!plan) return;
      btn.disabled = true;
      const ok = await app.openWebWithSession({
        next: 'checkout',
        plan_sku: plan.sku,
        cycle: state.cycle,
      });
      btn.disabled = false;
      if (ok) closeSheet();
    });

    // Open Billing & Movements View
    dlg.querySelector('#coOpenBillingBtn')?.addEventListener('click', () => {
      state.view = 'billing';
      loadMyBilling();
    });

    dlg.querySelector('#coChangePlanBtn')?.addEventListener('click', () => {
      state.view = 'plans';
      renderSheet({ morphDir: -1 });
    });

    dlg.querySelector('#coCancelMySubBtn')?.addEventListener('click', async (ev) => {
      const confirmed = window.confirm(
        '¿Deseas cancelar la renovación automática de tu plan Credo One? Mantendrás el acceso hasta finalizar el período ya pagado. Todas las ventas son definitivas y no reembolsables (/pagos).'
      );
      if (!confirmed) return;
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Cancelando…';
      try {
        await app.api('/api/v1/credo-one/subscriptions/cancel', {
          method: 'POST',
          body: { reason: 'Cancelado por el usuario desde Mi Plan y Movimientos', terms_accepted: true },
        });
        await app.refreshSession?.();
        app.toast('Suscripción cancelada.');
        await loadMyBilling();
      } catch (err) {
        app.toast(err?.message || 'No se pudo cancelar la suscripción.');
        btn.disabled = false;
        btn.textContent = 'Cancelar plan';
      }
    });

    // Back to Plans
    dlg.querySelector('#coBackToPlans')?.addEventListener('click', () => {
      state.mountSeq += 1;
      state.view = 'plans';
      state.enterpriseSuccess = null;
      renderSheet({ morphDir: -1 });
    });

    // Checkout Login Gate
    dlg.querySelector('#coCheckoutLoginBtn')?.addEventListener('click', () => {
      closeSheet();
      app.openAuthModal();
    });

    // Success buttons
    dlg.querySelector('#coGoStudioBtn')?.addEventListener('click', () => {
      closeSheet();
      location.hash = '#/studio/overview';
    });
    dlg.querySelector('#coDoneBtn')?.addEventListener('click', () => {
      state.view = 'billing';
      loadMyBilling();
    });

    // Native Embedded Whop Payment Engine (@whop/elements 1.10+ official hosted Checkout Element)
    async function mountWhopEmbeddedCheckout() {
      if (isMobileNativeApp()) return;
      const host = dlg.querySelector('#coWhopEmbedHost');
      const errBox = dlg.querySelector('#coPayPalError');
      const statusBox = dlg.querySelector('#coPayPalStatus');
      const sdkBadge = dlg.querySelector('#coSdkBadge');
      const fallbackLink = dlg.querySelector('#coWhopHostedFallback');
      const plan = state.selectedPlan;
      if (!host || !plan || !app.user) return;

      const seq = ++state.mountSeq;
      destroyWhopInstance();
      if (errBox) { errBox.hidden = true; errBox.textContent = ''; }
      host.innerHTML = `<div class="co-paypal-loading">Cargando formulario de pago…</div>`;

      let checkoutRes = null;
      try {
        const orgName = dlg.querySelector('#coOrgName')?.value?.trim() || '';
        const res = await app.api('/api/v1/credo-one/whop/checkout', {
          method: 'POST',
          body: {
            plan_sku: plan.sku,
            billing_cycle: state.cycle,
            payment_mode: state.checkoutFlow === 'subscription' ? 'subscription' : 'one_time',
            organization_name: orgName,
            terms_accepted: true,
          },
        });
        if (seq !== state.mountSeq) return;

        if (!res?.checkout_id) {
          throw new Error('No se pudo crear la sesión de pago.');
        }
        checkoutRes = res;

        savePendingReturnMeta(plan, state.cycle, orgName, 'whop');
        const safePurchase = safePaymentGatewayUrl(res.purchase_url, app);
        if (fallbackLink && safePurchase) {
          fallbackLink.href = safePurchase;
          fallbackLink.hidden = false;
        }

        // Do NOT pre-fill buyerName with social display names (e.g. "Daniel :)") because card fraud filters reject non-legal cardholder names!
        const inst = await mountWhopCheckoutElement({
          hostEl: host,
          checkoutId: res.checkout_id,
          planId: res.plan_id || '',
          returnUrl: res.return_url || '',
          mode: state.whop.mode || 'live',
          themeMode: 'dark',
          locale: app.locale || 'es',
          buyerEmail: app.user.email || '',
          buyerName: '',
          sdkUrl: state.whop.embed_loader_url || 'https://cdn.whop.com/elements/amber/elements.js',
          onComplete: async (payload) => {
            if (payload?.result && payload.result !== 'payment') return;
            const paymentId = String(payload?.paymentId || payload?.receipt_id || '').trim();
            if (statusBox) {
              statusBox.textContent = 'Activando tu suscripción…';
              statusBox.hidden = false;
            }
            let confirmed = null;
            if (paymentId) {
              for (let attempt = 0; attempt < 3; attempt += 1) {
                try {
                  confirmed = await app.api('/api/v1/credo-one/whop/confirm', {
                    method: 'POST',
                    body: {
                      payment_id: paymentId,
                      plan_sku: plan.sku,
                      billing_cycle: state.cycle,
                      organization_name: orgName,
                    },
                  });
                  break;
                } catch (confirmErr) {
                  if (attempt < 2) {
                    await new Promise((r) => setTimeout(r, 1200));
                  } else {
                    console.warn('[whop/confirm]', confirmErr?.message || confirmErr);
                  }
                }
              }
            }
            await finalizeActivationSuccess(plan, confirmed?.subscription || null);
          },
          onError: (e) => {
            if (seq !== state.mountSeq) return;
            if (errBox && e?.message) {
              errBox.textContent =
                'El procesador rechazó el cargo. Escribe el nombre exacto impreso en tu tarjeta (sin símbolos) o usa la pestaña Billetera digital.';
              errBox.hidden = false;
            }
          },
        });

        if (seq !== state.mountSeq) {
          inst.destroy();
          return;
        }
        state.whopInstance = inst;
      } catch (err) {
        if (seq !== state.mountSeq) return;
        const safeFallbackPurchase = safePaymentGatewayUrl(checkoutRes?.purchase_url, app);
        if (safeFallbackPurchase) {
          if (errBox) { errBox.hidden = true; errBox.textContent = ''; }
          if (fallbackLink) fallbackLink.hidden = true;
          host.innerHTML = `
            <div style="padding:22px 18px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px">
              <div style="font-size:0.9rem;font-weight:700;color:#F8FAFC">Sesión de pago segura lista</div>
              <p style="margin:0;font-size:0.82rem;color:#94A3B8;line-height:1.45;max-width:420px">
                Continúa en un toque con nuestra pasarela cifrada y regresarás automáticamente a Credo al finalizar.
              </p>
              <a href="${app.esc(safeFallbackPurchase)}" target="_self" class="co-cta-btn co-cta-sapphire" style="max-width:360px;text-decoration:none">
                <span>Continuar al pago seguro →</span>
              </a>
            </div>
          `;
        } else {
          host.innerHTML = `<div style="padding:16px;text-align:center;color:#FCA5A5;font-size:0.84rem">No se pudo iniciar la sesión de pago.</div>`;
          if (errBox) {
            errBox.textContent = String(err?.message || 'Error iniciando la pasarela de pago.').replace(/whop|paypal/gi, 'la pasarela');
            errBox.hidden = false;
          }
        }
      }
    }

    const termsCheckoutCb = dlg.querySelector('#coCheckoutTerms');
    termsCheckoutCb?.addEventListener('change', () => {
      state.termsAcceptedInSession = Boolean(termsCheckoutCb.checked);
      if (dlg.querySelector('#coWhopEmbedHost')) {
        if (state.termsAcceptedInSession) {
          mountWhopEmbeddedCheckout();
        } else {
          renderSheet();
        }
      }
    });

    dlg.querySelector('#coUnlockWhopEngineBtn')?.addEventListener('click', () => {
      state.termsAcceptedInSession = true;
      if (termsCheckoutCb) termsCheckoutCb.checked = true;
      mountWhopEmbeddedCheckout();
    });

    dlg.querySelector('#coSwitchToPayPalQuickBtn')?.addEventListener('click', () => {
      state.paymentEngine = 'paypal';
      state.checkoutFlow = state.paypal.subscriptions_ready ? 'subscription' : 'direct';
      state.mountSeq += 1;
      renderSheet();
    });

    // Direct hosted PayPal.com redirect fallback (works even with strict popup/ad-blockers)
    const directPayBtn = dlg.querySelector('#coDirectHostedPayBtn');
    if (directPayBtn && state.selectedPlan && app.user) {
      directPayBtn.addEventListener('click', async () => {
        const plan = state.selectedPlan;
        const errBox = dlg.querySelector('#coPayPalError');
        const statusBox = dlg.querySelector('#coPayPalStatus');
        const orgName = dlg.querySelector('#coOrgName')?.value?.trim() || '';
        const isAnnual = state.cycle === 'annual';
        const ppPlanId = isAnnual ? plan.paypal_plan_id_annual : plan.paypal_plan_id_monthly;
        const useSub = state.checkoutFlow === 'subscription' && Boolean(ppPlanId && state.paypal.subscriptions_ready);

        if (errBox) { errBox.hidden = true; errBox.textContent = ''; }
        const termsCb = dlg.querySelector('#coCheckoutTerms');
        if (termsCb && !termsCb.checked) {
          if (errBox) {
            errBox.textContent = 'Debes marcar la casilla de Términos y Condiciones y Política de Pagos antes de continuar.';
            errBox.hidden = false;
          }
          termsCb.focus();
          return;
        }
        if (statusBox) { statusBox.textContent = 'Generando sesión de pago segura…'; statusBox.hidden = false; }
        directPayBtn.disabled = true;
        try {
          const endpoint = useSub ? '/api/v1/credo-one/paypal/subscriptions' : '/api/v1/credo-one/paypal/orders';
          const res = await app.api(endpoint, {
            method: 'POST',
            body: {
              plan_sku: plan.sku,
              billing_cycle: state.cycle,
              organization_name: orgName,
              terms_accepted: true,
              ...(useSub ? {} : { payment_source: 'auto', vault: false }),
            },
          });
          const safeHostedApprove = safePaymentGatewayUrl(res?.approve_url, app);
          if (!safeHostedApprove) {
            throw new Error('No se pudo obtener el enlace directo de pago.');
          }
          savePendingReturnMeta(plan, state.cycle, orgName, useSub ? 'subscription' : 'order');
          window.location.href = safeHostedApprove;
        } catch (err) {
          if (statusBox) { statusBox.hidden = true; statusBox.textContent = ''; }
          if (errBox) { errBox.textContent = String(err?.message || 'No se pudo abrir la sesión de pago.').replace(/paypal/gi, 'la pasarela'); errBox.hidden = false; }
          directPayBtn.disabled = false;
        }
      });
    }

    // Mount active payment engine if on checkout view (never inside mobile app)
    if (state.view === 'checkout' && app.user && !isMobileNativeApp()) {
      const hasWhop = Boolean(state.whop.checkout_ready);
      const hasPayPal = Boolean(state.paypal.client_id);
      const activeEngine =
        state.paymentEngine === 'whop' && hasWhop
          ? 'whop'
          : hasPayPal
            ? 'paypal'
            : hasWhop
              ? 'whop'
              : 'none';
      if (activeEngine === 'whop' && state.termsAcceptedInSession) {
        mountWhopEmbeddedCheckout();
      } else if (activeEngine === 'paypal' && state.paypal.client_id) {
        mountPayPalCheckout(dlg);
      }
    }

    // Wire Enterprise Executive Form with MWG post-interaction validation
    const entForm = dlg.querySelector('#coEnterpriseForm');
    if (entForm) {
      bindAccessibleFormValidation(entForm);
      entForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const errBox = dlg.querySelector('#coEntSubmitErr');
        if (errBox) errBox.hidden = true;
        if (!entForm.checkValidity()) {
          const firstBad = entForm.querySelector(':invalid');
          if (firstBad && firstBad.id === 'coEntTerms' && errBox) {
            errBox.textContent = 'Debes aceptar los Términos y Condiciones y la Política de Privacidad para enviar la solicitud.';
            errBox.hidden = false;
          }
          firstBad?.focus();
          return;
        }
        const submitBtn = dlg.querySelector('#coEntSubmitBtn');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.querySelector('span').textContent = 'Registrando solicitud…';
        }
        try {
          const fd = new FormData(entForm);
          const payload = Object.fromEntries(fd.entries());
          payload.terms_accepted = Boolean(dlg.querySelector('#coEntTerms')?.checked);
          const res = await app.api('/api/v1/credo-one/enterprise-leads', {
            method: 'POST',
            body: payload,
          });
          state.enterpriseSuccess = {
            ...(res.lead || {}),
            whatsapp_url: res.whatsapp_url,
          };
          renderSheet();
        } catch (err) {
          if (errBox) {
            errBox.textContent = err.message || 'No se pudo enviar la solicitud.';
            errBox.hidden = false;
          }
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.querySelector('span').textContent = 'Registrar Solicitud y Contactar';
          }
        }
      });
    }
  }

  async function open({ audience = null, cycle = null, planSku = null, view = null } = {}) {
    const dlg = getDialog();
    if (!dlg) return;

    if (audience === 'user' || audience === 'business') state.audience = audience;
    else if (audience === 'ads') state.audience = 'business';
    if (cycle === 'monthly' || cycle === 'annual') state.cycle = cycle;
    const defaultView = view === 'billing' ? 'billing' : 'plans';
    state.view = defaultView;
    state.enterpriseSuccess = null;

    if (!state.loadedRemote) {
      renderSheet();
      showSheetSurface();
      await refreshPlans();
      if (planSku) {
        const match = state.plans.find((p) => p.sku === planSku);
        if (match) {
          state.audience = match.audience;
          state.selectedPlan = match;
          if (match.is_enterprise) state.cycle = 'monthly';
          state.checkoutFlow = state.paypal.subscriptions_ready ? 'subscription' : 'direct';
          state.view = 'checkout';
        }
      } else if (state.view === 'billing') {
        await loadMyBilling();
        return;
      }
      if (state.view === 'plans' && dlg.querySelector('#coPlansDynamicStage')) {
        updatePlansStageInPlace(dlg, { xDir: 0 });
      } else {
        renderSheet({ morphDir: 1 });
      }
      return;
    }

    if (planSku) {
      const match = state.plans.find((p) => p.sku === planSku);
      if (match) {
        state.audience = match.audience;
        state.selectedPlan = match;
        if (match.is_enterprise) state.cycle = 'monthly';
        state.checkoutFlow = state.paypal.subscriptions_ready ? 'subscription' : 'direct';
        state.view = 'checkout';
      }
    }
    renderSheet();
    showSheetSurface();
    if (state.view === 'billing') {
      loadMyBilling();
    }
  }

  return { open, close: closeSheet, refreshPlans, handlePayPalReturnIfPresent };
}
