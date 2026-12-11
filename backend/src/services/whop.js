const crypto = require('crypto');
const {
  WHOP_MODE,
  WHOP_API_KEY,
  WHOP_COMPANY_ID,
  WHOP_WEBHOOK_SECRET,
  WHOP_PLAN_MAP_JSON,
} = require('../config');
const { pool } = require('../db/pool');
const { getSetting, setSetting } = require('./systemState');
const fsharpKernel = require('./fsharpKernel');

const WHOP_EMBED_LOADER_URL = 'https://cdn.whop.com/elements/amber/elements.js';
const WHOP_WEBHOOK_EVENTS = [
  'payment.succeeded',
  'payment.failed',
  'membership.activated',
  'membership.deactivated',
  'refund.created',
  'dispute.created',
];

let lastCatalogSyncSummary = null;
let lastSyncError = '';

function parsePlanMap(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// Whop API v1 enforces <= 30 chars on Product & Plan `title` and <= 80 chars on `headline`
function safeWhopTitle(raw, fallback = 'Credo') {
  const s = String(raw || fallback).replace(/\s+/g, ' ').trim();
  if (!s) return fallback;
  return s.length <= 30 ? s : s.slice(0, 30).trim();
}

function safeWhopHeadline(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.length <= 78 ? s : `${s.slice(0, 75).trim()}…`;
}

function getWhopConfig() {
  const dbCfg = getSetting('whop_config') || {};
  const enabled = dbCfg.enabled !== false;
  const mode =
    String(dbCfg.mode || WHOP_MODE || 'live').trim().toLowerCase() === 'sandbox'
      ? 'sandbox'
      : 'live';
  const apiKey = String(dbCfg.api_key || WHOP_API_KEY || '').trim();
  const companyId = String(dbCfg.company_id || WHOP_COMPANY_ID || '').trim();
  const webhookSecret = String(dbCfg.webhook_secret || WHOP_WEBHOOK_SECRET || '').trim();
  const studioProductId = String(dbCfg.studio_product_id || '').trim();
  const envMap = parsePlanMap(WHOP_PLAN_MAP_JSON);
  const dbMap = parsePlanMap(dbCfg.plan_map);
  const planMap = { ...envMap, ...dbMap };
  const apiBase =
    mode === 'sandbox'
      ? 'https://sandbox-api.whop.com/api/v1'
      : 'https://api.whop.com/api/v1';

  return {
    enabled,
    mode,
    apiBase,
    apiKey,
    companyId,
    webhookSecret,
    studioProductId,
    planMap,
  };
}

function isWhopConfigured() {
  const cfg = getWhopConfig();
  return Boolean(cfg.enabled && cfg.apiKey && cfg.companyId);
}

function getWhopStatusSnapshot() {
  const cfg = getWhopConfig();
  const configured = Boolean(cfg.enabled && cfg.apiKey && cfg.companyId);
  const paused = Boolean(getSetting('pause_whop_checkout')?.enabled);
  return {
    enabled: cfg.enabled,
    paused,
    mode: cfg.mode,
    configured,
    checkout_ready: Boolean(configured && !paused),
    embedded_ready: Boolean(configured && !paused),
    embed_loader_url: WHOP_EMBED_LOADER_URL,
    company_id: cfg.companyId || '',
    studio_product_id: cfg.studioProductId || '',
    webhook_ready: Boolean(cfg.webhookSecret),
    webhook_url: 'https://credoapp.tech/api/webhooks/whop',
    plan_mappings_count: Object.keys(cfg.planMap || {}).filter((k) => Boolean(cfg.planMap[k])).length,
    last_sync_error: lastSyncError || '',
  };
}

function resolveMappedWhopPlanId(planSku, cycle, dbPlanRow = null) {
  const cfg = getWhopConfig();
  const safeCycle = cycle === 'annual' ? 'annual' : 'monthly';
  const dbCol = safeCycle === 'annual' ? dbPlanRow?.whop_plan_id_annual : dbPlanRow?.whop_plan_id_monthly;
  if (dbCol && String(dbCol).trim()) return String(dbCol).trim();
  const mapKey = `${planSku}:${safeCycle}`;
  if (cfg.planMap?.[mapKey]) return String(cfg.planMap[mapKey]).trim();
  if (cfg.planMap?.[planSku]) return String(cfg.planMap[planSku]).trim();
  return '';
}

async function whopRequest(method, apiPath, body = null, extraHeaders = {}) {
  const cfg = getWhopConfig();
  if (!cfg.apiKey) {
    throw new Error('WHOP_API_KEY no está configurado en el servidor.');
  }
  const url = `${cfg.apiBase}${apiPath.startsWith('/') ? apiPath : `/${apiPath}`}`;
  const headers = {
    Authorization: `Bearer ${cfg.apiKey}`,
    Accept: 'application/json',
    ...extraHeaders,
  };
  if (body !== null) {
    headers['Content-Type'] = 'application/json; charset=utf-8';
  }
  const res = await fetch(url, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text().catch(() => '');
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const detail =
      data?.error?.message ||
      data?.message ||
      (Array.isArray(data?.errors) ? data.errors.map((e) => e.message || e).join('; ') : '') ||
      text.slice(0, 240) ||
      `HTTP ${res.status}`;
    const err = new Error(`Whop API (${res.status}): ${detail}`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

/**
 * Creates a server-bound Whop Checkout Configuration (`ch_...`) for either:
 *   - An official provisioned Whop Subscription Plan (`plan_...`), OR
 *   - A dynamic inline variant (e.g. one-time period or Studio paid-reach campaign $1–$1,000 USD).
 * NOTE: In Whop's v1 schema:
 *   - For `renewal` plans, `initial_price` is a ONE-TIME setup fee (`0.00`) and `renewal_price` is the subscription price!
 *   - For `one_time` plans, `initial_price` is the total charge (`priceStr`) and `renewal_price` is omitted/`0.00`!
 */
async function createCheckoutConfiguration({
  planId = '',
  inlinePlan = null,
  redirectUrl = 'https://credoapp.tech/#/feed',
  metadata = {},
} = {}) {
  const cfg = getWhopConfig();
  if (!cfg.apiKey || !cfg.companyId) {
    throw new Error('Whop no está configurado completamente (WHOP_API_KEY y WHOP_COMPANY_ID requeridos).');
  }

  const cleanMeta = {};
  for (const [k, v] of Object.entries(metadata || {})) {
    if (v !== undefined && v !== null) {
      cleanMeta[String(k)] = String(v).slice(0, 240);
    }
  }

  let data = null;
  if (planId) {
    data = await whopRequest('POST', '/checkout_configurations', {
      account_id: cfg.companyId,
      variant_id: planId,
      redirect_url: redirectUrl,
      metadata: cleanMeta,
    });
  } else if (inlinePlan) {
    const isRenewal = inlinePlan.plan_type === 'renewal';
    const priceStr = (Number(inlinePlan.amount_cents || 100) / 100).toFixed(2);
    const productRef = inlinePlan.product_id
      ? { product_id: String(inlinePlan.product_id) }
      : inlinePlan.product_title || isRenewal
        ? {
            product: {
              title: safeWhopTitle(inlinePlan.product_title || inlinePlan.title, 'Credo One'),
              ...(inlinePlan.product_external_id
                ? { external_identifier: String(inlinePlan.product_external_id).slice(0, 64) }
                : {}),
            },
          }
        : {};

    const variantPayload = {
      account_id: cfg.companyId,
      currency: String(inlinePlan.currency || 'usd').toLowerCase(),
      billing_type: isRenewal ? 'renewal' : 'one_time',
      initial_price: isRenewal ? '0.00' : priceStr,
      three_ds_level: 'mandate_if_required',
      ...(inlinePlan.title ? { title: safeWhopTitle(inlinePlan.title) } : {}),
      ...(isRenewal
        ? {
            renewal_price: priceStr,
            billing_period: Number(inlinePlan.billing_period || 30),
          }
        : {}),
      ...productRef,
    };

    data = await whopRequest('POST', '/checkout_configurations', {
      account_id: cfg.companyId,
      variant: variantPayload,
      redirect_url: redirectUrl,
      metadata: cleanMeta,
    });
  } else {
    throw new Error('Se requiere planId o inlinePlan para crear una sesión de pago en Whop.');
  }

  const purchaseUrl = data?.purchase_url || data?.direct_link || data?.checkout_url || '';
  const checkoutId = String(data?.id || '');
  if (!checkoutId && !purchaseUrl) {
    throw new Error('Whop no devolvió checkout_id ni purchase_url.');
  }

  return {
    id: checkoutId,
    purchase_url: String(purchaseUrl),
    plan_id: String(data?.variant?.id || data?.plan?.id || data?.plan_id || planId || ''),
    raw: data,
  };
}

/**
 * Idempotently provisions ALL Official Credo One Products (5 tiers) + 10 Subscription Plans
 * (Monthly 30d & Annual 365d with exact F# 8 PricingKernel USD prices, initial_price=0)
 * + 1 Official "Credo One Studio · Campañas" Product directly inside the Whop Business Account.
 */
async function setupWhopProductsAndPlans() {
  const cfg = getWhopConfig();
  if (!cfg.apiKey || !cfg.companyId) {
    throw new Error('Configura WHOP_API_KEY y WHOP_COMPANY_ID antes de sincronizar el catálogo.');
  }

  const kernel = fsharpKernel.getKernelCatalog();
  const { rows: dbRows } = await pool.query(`SELECT * FROM subscription_plans ORDER BY sort_order ASC`);
  const dbMap = new Map(dbRows.map((r) => [r.sku, r]));

  const existingProdsRes = await whopRequest(
    'GET',
    `/products?account_id=${encodeURIComponent(cfg.companyId)}`
  ).catch(() => ({ data: [] }));
  const existingProds = Array.isArray(existingProdsRes?.data) ? existingProdsRes.data : [];

  const existingPlansRes = await whopRequest(
    'GET',
    `/plans?account_id=${encodeURIComponent(cfg.companyId)}`
  ).catch(() => ({ data: [] }));
  const existingPlans = Array.isArray(existingPlansRes?.data) ? existingPlansRes.data : [];

  const summary = [];

  const WHOP_SKU_TITLES = {
    user_one_plus: { prod: 'Credo One Plus', short: 'Credo One Plus' },
    user_one_pro: { prod: 'Credo One Pro', short: 'Credo One Pro' },
    biz_one_plus: { prod: 'Credo Empresas Plus', short: 'Empresas Plus' },
    biz_one_pro: { prod: 'Credo Empresas Pro', short: 'Empresas Pro' },
    biz_one_enterprise: { prod: 'Credo Enterprise', short: 'Credo Enterprise' },
  };

  for (const kp of kernel.plans) {
    const dbRow = dbMap.get(kp.sku) || {};
    const names = WHOP_SKU_TITLES[kp.sku] || {
      prod: safeWhopTitle(kp.display_name, 'Credo One'),
      short: safeWhopTitle(kp.display_name, 'Credo'),
    };
    const prodTitle = safeWhopTitle(names.prod, 'Credo One');
    const shortTitle = names.short;
    const extId = `credo_${kp.sku}`;
    const featuresText = Array.isArray(kp.features) && kp.features.length
      ? `\n\nIncluye:\n${kp.features.map((f) => `• ${f}`).join('\n')}`
      : '';
    const prodDesc = `${kp.subtitle}${featuresText}`.slice(0, 1400);

    // 1. Resolve or create official Whop Product (<= 30-char title)
    let productId = String(dbRow.whop_product_id || '').trim();
    if (productId && !existingProds.some((p) => p.id === productId)) {
      productId = '';
    }
    if (!productId) {
      const foundProd = existingProds.find(
        (p) =>
          p.external_identifier === extId ||
          String(p.title || '').trim().toLowerCase() === prodTitle.trim().toLowerCase()
      );
      if (foundProd) {
        productId = foundProd.id;
      } else {
        const createdProd = await whopRequest('POST', '/products', {
          company_id: cfg.companyId,
          account_id: cfg.companyId,
          title: prodTitle,
          headline: safeWhopHeadline(kp.subtitle),
          description: prodDesc,
          external_identifier: extId,
          visibility: 'visible',
          collect_shipping_address: false,
        });
        productId = createdProd.id;
        existingProds.push(createdProd);
      }
    }

    // 2. Helper to resolve or create official Monthly / Annual Subscription Plan with exact F# price
    const ensurePlan = async (cycle, existingPlanId, expectedCents) => {
      const isAnnual = cycle === 'annual';
      const periodDays = isAnnual ? 365 : 30;
      const expectedUsd = Number((Number(expectedCents) / 100).toFixed(2));
      const cycleLabel = isAnnual ? 'Anual (2 meses gratis)' : 'Mensual';
      const planTitle = safeWhopTitle(`${shortTitle} · ${isAnnual ? 'Anual' : 'Mensual'}`);

      if (existingPlanId) {
        const matchById = existingPlans.find((pl) => pl.id === existingPlanId);
        if (
          matchById &&
          matchById.billing_type === 'renewal' &&
          Number(matchById.billing_period) === periodDays &&
          Math.abs(Number(matchById.renewal_price) - expectedUsd) < 0.01 &&
          Number(matchById.initial_price || 0) === 0
        ) {
          if (matchById.three_ds_level !== 'mandate_if_required') {
            await whopRequest('PATCH', `/plans/${encodeURIComponent(matchById.id)}`, {
              three_ds_level: 'mandate_if_required',
            }).catch(() => {});
          }
          return matchById.id;
        }
      }

      const matchExisting = existingPlans.find(
        (pl) =>
          (pl.product?.id === productId || pl.product_id === productId) &&
          pl.billing_type === 'renewal' &&
          Number(pl.billing_period) === periodDays &&
          Math.abs(Number(pl.renewal_price) - expectedUsd) < 0.01 &&
          Number(pl.initial_price || 0) === 0
      );
      if (matchExisting) {
        if (matchExisting.three_ds_level !== 'mandate_if_required') {
          await whopRequest('PATCH', `/plans/${encodeURIComponent(matchExisting.id)}`, {
            three_ds_level: 'mandate_if_required',
          }).catch(() => {});
        }
        return matchExisting.id;
      }

      const createdPlan = await whopRequest('POST', '/plans', {
        company_id: cfg.companyId,
        account_id: cfg.companyId,
        product_id: productId,
        title: planTitle,
        description: `${prodTitle} — Suscripción ${cycleLabel} ($${expectedUsd.toFixed(2)} USD)`,
        plan_type: 'renewal',
        billing_type: 'renewal',
        billing_period: periodDays,
        currency: 'usd',
        initial_price: 0,
        renewal_price: expectedUsd,
        three_ds_level: 'mandate_if_required',
        visibility: 'visible',
      });
      existingPlans.push(createdPlan);
      return createdPlan.id;
    };

    const monthlyPlanId = await ensurePlan('monthly', dbRow.whop_plan_id_monthly, kp.price_monthly_cents);
    let annualPlanId = dbRow.whop_plan_id_annual || '';
    try {
      annualPlanId = await ensurePlan('annual', dbRow.whop_plan_id_annual, kp.price_annual_cents);
    } catch (annErr) {
      // Whop caps standard card renewals at $2,500 USD on standard accounts (e.g. Enterprise $3,500/yr, which uses wire/ACH)
      if (kp.price_annual_cents > 250000) {
        const expectedAnnualUsd = Number((kp.price_annual_cents / 100).toFixed(2));
        const existingWire = existingPlans.find(
          (pl) =>
            (pl.product?.id === productId || pl.product_id === productId) &&
            (pl.billing_type === 'one_time' || pl.plan_type === 'one_time') &&
            Math.abs(Number(pl.initial_price) - expectedAnnualUsd) < 0.01
        );
        if (existingWire) {
          annualPlanId = existingWire.id;
        } else {
          const oneTimeWire = await whopRequest('POST', '/plans', {
            company_id: cfg.companyId,
            account_id: cfg.companyId,
            product_id: productId,
            title: safeWhopTitle(`${shortTitle} · Anual`),
            description: `${prodTitle} — Anual ($${expectedAnnualUsd.toFixed(2)} USD vía Wire/ACH)`,
            plan_type: 'one_time',
            billing_type: 'one_time',
            currency: 'usd',
            initial_price: expectedAnnualUsd,
            visibility: 'visible',
          }).catch(() => null);
          if (oneTimeWire) existingPlans.push(oneTimeWire);
          annualPlanId = oneTimeWire?.id || '';
        }
      } else {
        throw annErr;
      }
    }

    await pool.query(
      `UPDATE subscription_plans
          SET whop_product_id = $2,
              whop_plan_id_monthly = $3,
              whop_plan_id_annual = $4
        WHERE sku = $1`,
      [kp.sku, productId, monthlyPlanId, annualPlanId]
    );

    summary.push({
      sku: kp.sku,
      title: prodTitle,
      whop_product_id: productId,
      whop_plan_id_monthly: monthlyPlanId,
      monthly_usd: (kp.price_monthly_cents / 100).toFixed(2),
      whop_plan_id_annual: annualPlanId,
      annual_usd: (kp.price_annual_cents / 100).toFixed(2),
    });
  }

  // 3. Provision official Independent Advertising Product (`Credo Publicidad`, <= 30 chars) + Preset Ad Packages
  const studioTitle = 'Credo Publicidad';
  let studioProdId = cfg.studioProductId;
  if (studioProdId && !existingProds.some((p) => p.id === studioProdId)) {
    studioProdId = '';
  }
  if (!studioProdId) {
    const foundStudio = existingProds.find(
      (p) =>
        p.external_identifier === 'credo_studio_campaigns' ||
        String(p.title || '').trim().toLowerCase() === 'credo publicidad' ||
        String(p.title || '').toLowerCase().includes('campañas')
    );
    if (foundStudio) {
      studioProdId = foundStudio.id;
    } else {
      const createdStudio = await whopRequest('POST', '/products', {
        company_id: cfg.companyId,
        account_id: cfg.companyId,
        title: studioTitle,
        headline: 'Anuncios con alcance garantizado en Credo ($1 USD = 500 personas)',
        description:
          'Sistema de Publicidad Independiente de Credo: promociona tus eventos, comercios, ministerios o publicaciones eligiendo libremente cuánto deseas invertir ($1 USD = 500 personas reales alcanzadas en el feed), sin suscripción obligatoria.',
        external_identifier: 'credo_studio_campaigns',
        visibility: 'visible',
        collect_shipping_address: false,
      });
      studioProdId = createdStudio.id;
    }
  }

  // Ensure standard starter ad packages exist on Whop catalog alongside dynamic custom-amount checkout
  const AD_PACKS = [
    { usd: 5, reach: '2,500' },
    { usd: 15, reach: '7,500' },
    { usd: 50, reach: '25,000' },
    { usd: 150, reach: '75,000' },
    { usd: 500, reach: '250,000' },
  ];
  for (const pack of AD_PACKS) {
    const packTitle = safeWhopTitle(`Publicidad · $${pack.usd} USD`);
    const existingPack = existingPlans.find(
      (pl) =>
        (pl.product?.id === studioProdId || pl.product_id === studioProdId) &&
        pl.billing_type === 'one_time' &&
        Math.abs(Number(pl.initial_price) - pack.usd) < 0.01
    );
    if (existingPack) {
      if (existingPack.three_ds_level !== 'mandate_if_required') {
        await whopRequest('PATCH', `/plans/${encodeURIComponent(existingPack.id)}`, {
          three_ds_level: 'mandate_if_required',
        }).catch(() => {});
      }
    } else if (studioProdId) {
      const createdPack = await whopRequest('POST', '/plans', {
        company_id: cfg.companyId,
        account_id: cfg.companyId,
        product_id: studioProdId,
        title: packTitle,
        description: `Campaña de publicidad independiente en Credo: $${pack.usd} USD (${pack.reach} personas de alcance garantizado en el feed).`,
        plan_type: 'one_time',
        billing_type: 'one_time',
        currency: 'usd',
        initial_price: pack.usd,
        three_ds_level: 'mandate_if_required',
        visibility: 'visible',
      }).catch(() => null);
      if (createdPack) existingPlans.push(createdPack);
    }
  }

  if (studioProdId && studioProdId !== cfg.studioProductId) {
    const rawCur = getSetting('whop_config') || {};
    await setSetting('whop_config', { ...rawCur, studio_product_id: studioProdId });
  }

  lastCatalogSyncSummary = {
    synced_at: new Date().toISOString(),
    company_id: cfg.companyId,
    studio_product_id: studioProdId,
    plans: summary,
  };
  lastSyncError = '';
  return lastCatalogSyncSummary;
}

async function ensureWhopWebhookRegistered(webhookUrl = 'https://credoapp.tech/api/webhooks/whop') {
  const cfg = getWhopConfig();
  if (!cfg.apiKey || !cfg.companyId) {
    return { ok: false, reason: 'WHOP_NOT_CONFIGURED' };
  }
  const list = await whopRequest('GET', `/webhooks?company_id=${encodeURIComponent(cfg.companyId)}`).catch(() => ({
    data: [],
  }));
  const hooks = Array.isArray(list?.data) ? list.data : [];
  const existing = hooks.find((h) => String(h.url || '').trim() === webhookUrl);
  if (existing) {
    if (!existing.enabled) {
      await whopRequest('PATCH', `/webhooks/${encodeURIComponent(existing.id)}`, {
        enabled: true,
        events: WHOP_WEBHOOK_EVENTS,
      }).catch(() => {});
    }
    if (existing.webhook_secret && !cfg.webhookSecret) {
      const rawCur = getSetting('whop_config') || {};
      await setSetting('whop_config', { ...rawCur, webhook_secret: existing.webhook_secret });
    }
    return { ok: true, id: existing.id, url: existing.url, existed: true };
  }

  const created = await whopRequest('POST', '/webhooks', {
    resource_id: cfg.companyId,
    url: webhookUrl,
    enabled: true,
    events: WHOP_WEBHOOK_EVENTS,
  });
  if (created?.webhook_secret) {
    const rawCur = getSetting('whop_config') || {};
    await setSetting('whop_config', { ...rawCur, webhook_secret: created.webhook_secret });
  }
  return { ok: true, id: created?.id || '', url: webhookUrl, created: true };
}

async function bootstrapWhopAutomation() {
  if (!isWhopConfigured()) {
    return { ok: false, skipped: true, reason: 'Whop credentials not yet configured' };
  }
  try {
    const catalog = await setupWhopProductsAndPlans();
    const webhook = await ensureWhopWebhookRegistered('https://credoapp.tech/api/webhooks/whop').catch((e) => ({
      ok: false,
      error: e.message,
    }));
    console.log(
      `[whop-boot] Provisioned ${catalog.plans.length} Credo One products (${catalog.plans.length * 2} subscription plans) + Studio product (${catalog.studio_product_id}) on Whop (${catalog.company_id}).`
    );
    return { ok: true, catalog, webhook };
  } catch (err) {
    lastSyncError = err.message || String(err);
    console.warn('[whop-boot] Sync warning:', lastSyncError);
    return { ok: false, error: lastSyncError };
  }
}

async function getPayment(paymentId) {
  return whopRequest('GET', `/payments/${encodeURIComponent(String(paymentId || '').trim())}`);
}

async function getMembership(membershipId) {
  return whopRequest('GET', `/memberships/${encodeURIComponent(String(membershipId || '').trim())}`);
}

async function cancelMembership(membershipId) {
  return whopRequest(
    'POST',
    `/memberships/${encodeURIComponent(String(membershipId || '').trim())}/cancel`,
    { cancellation_mode: 'at_period_end' },
    { 'Idempotency-Key': `credo-cancel-${membershipId}-${Math.floor(Date.now() / 60000)}` }
  );
}

async function testWhopConnection() {
  const cfg = getWhopConfig();
  if (!cfg.apiKey || !cfg.companyId) {
    return {
      ok: false,
      error: 'Configura WHOP_API_KEY y WHOP_COMPANY_ID (biz_...) primero.',
    };
  }
  try {
    const company = await whopRequest('GET', `/companies/${encodeURIComponent(cfg.companyId)}`);
    return {
      ok: true,
      mode: cfg.mode,
      company_id: company?.id || cfg.companyId,
      company_title: company?.title || company?.name || 'Whop Company',
    };
  } catch (err) {
    try {
      const prods = await whopRequest('GET', `/products?account_id=${encodeURIComponent(cfg.companyId)}`);
      return {
        ok: true,
        mode: cfg.mode,
        company_id: cfg.companyId,
        company_title: `Whop (${Array.isArray(prods?.data) ? prods.data.length : 0} productos)`,
      };
    } catch {
      return {
        ok: false,
        mode: cfg.mode,
        error: err.message || 'No se pudo conectar con Whop API.',
      };
    }
  }
}

function extractWhopPaymentCents(payment) {
  if (!payment || typeof payment !== 'object') return 0;
  if (payment.total && payment.total.amount !== undefined && payment.total.amount !== null) {
    const val = Number(payment.total.amount);
    if (Number.isFinite(val) && val > 0) return Math.round(val * 100);
  }
  for (const key of ['usd_total', 'final_amount', 'subtotal', 'amount_after_fees']) {
    const v = payment[key];
    if (v !== undefined && v !== null && v !== '') {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return Math.round(n * 100);
    }
  }
  return 0;
}

function verifyWhopWebhookSignature({ rawBody, headers, secret }) {
  const cfg = getWhopConfig();
  const activeSecret = String(secret || cfg.webhookSecret || '').trim();
  if (!activeSecret) {
    return { verified: false, reason: 'WHOP_WEBHOOK_SECRET_NOT_CONFIGURED' };
  }

  const h = {};
  for (const [k, v] of Object.entries(headers || {})) {
    h[String(k).toLowerCase()] = Array.isArray(v) ? v[0] : String(v || '');
  }

  const msgId = String(h['webhook-id'] || '').trim();
  const msgTs = String(h['webhook-timestamp'] || '').trim();
  const sigHeader = String(h['webhook-signature'] || '').trim();
  if (!msgId || !msgTs || !sigHeader) {
    return { verified: false, reason: 'MISSING_STANDARD_WEBHOOK_HEADERS' };
  }

  const tsSec = Number(msgTs);
  if (!Number.isFinite(tsSec) || Math.abs(Math.floor(Date.now() / 1000) - tsSec) > 300) {
    return { verified: false, reason: 'WEBHOOK_TIMESTAMP_OUT_OF_WINDOW' };
  }

  const signedPayload = `${msgId}.${msgTs}.${typeof rawBody === 'string' ? rawBody : ''}`;
  const candidates = [Buffer.from(activeSecret, 'utf8')];
  if (activeSecret.startsWith('whsec_')) {
    candidates.push(Buffer.from(activeSecret.slice(6), 'base64'));
  } else if (activeSecret.startsWith('ws_')) {
    try {
      const b64 = Buffer.from(activeSecret.slice(3), 'base64');
      if (b64.length >= 16) candidates.push(b64);
    } catch {}
  }

  const providedSigs = sigHeader
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const idx = part.indexOf(',');
      if (idx === -1) return null;
      return { version: part.slice(0, idx), sig: part.slice(idx + 1) };
    })
    .filter((entry) => entry && entry.version === 'v1' && entry.sig);

  if (providedSigs.length === 0) {
    return { verified: false, reason: 'NO_V1_SIGNATURE_PRESENT' };
  }

  for (const keyBuf of candidates) {
    const expectedB64 = crypto
      .createHmac('sha256', keyBuf)
      .update(signedPayload, 'utf8')
      .digest('base64');
    const expBuf = Buffer.from(expectedB64, 'utf8');
    for (const item of providedSigs) {
      const provBuf = Buffer.from(item.sig, 'utf8');
      if (provBuf.length === expBuf.length && crypto.timingSafeEqual(provBuf, expBuf)) {
        return { verified: true, webhook_id: msgId, timestamp: tsSec };
      }
    }
  }

  return { verified: false, reason: 'SIGNATURE_MISMATCH' };
}

function getLastCatalogSyncSummary() {
  return lastCatalogSyncSummary;
}

module.exports = {
  WHOP_EMBED_LOADER_URL,
  getWhopConfig,
  isWhopConfigured,
  getWhopStatusSnapshot,
  resolveMappedWhopPlanId,
  createCheckoutConfiguration,
  setupWhopProductsAndPlans,
  ensureWhopWebhookRegistered,
  bootstrapWhopAutomation,
  getLastCatalogSyncSummary,
  getPayment,
  getMembership,
  cancelMembership,
  testWhopConnection,
  extractWhopPaymentCents,
  verifyWhopWebhookSignature,
};
