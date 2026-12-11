const crypto = require('crypto');
const {
  WHOP_MODE,
  WHOP_API_KEY,
  WHOP_COMPANY_ID,
  WHOP_WEBHOOK_SECRET,
  WHOP_PLAN_MAP_JSON,
} = require('../config');
const { getSetting } = require('./systemState');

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
    company_id: cfg.companyId || '',
    webhook_ready: Boolean(cfg.webhookSecret),
    webhook_url: 'https://credoapp.tech/api/webhooks/whop',
    plan_mappings_count: Object.keys(cfg.planMap || {}).filter((k) => Boolean(cfg.planMap[k])).length,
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
    headers['Content-Type'] = 'application/json';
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
      text.slice(0, 220) ||
      `HTTP ${res.status}`;
    const err = new Error(`Whop API (${res.status}): ${detail}`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

async function createCheckoutConfiguration({
  planId = '',
  inlinePlan = null,
  redirectUrl = 'https://credoapp.tech/#/feed',
  metadata = {},
} = {}) {
  const cfg = getWhopConfig();
  if (!cfg.apiKey || !cfg.companyId) {
    throw new Error('Whop no está configurado completamente (se requiere WHOP_API_KEY y WHOP_COMPANY_ID).');
  }

  // Stringify all metadata values cleanly (Whop requires flat string-friendly metadata)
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
    const variantPayload = {
      account_id: cfg.companyId,
      currency: String(inlinePlan.currency || 'usd').toLowerCase(),
      billing_type: isRenewal ? 'renewal' : 'one_time',
      initial_price: priceStr,
      ...(inlinePlan.title ? { title: String(inlinePlan.title).slice(0, 100) } : {}),
      ...(isRenewal
        ? {
            renewal_price: priceStr,
            billing_period: Number(inlinePlan.billing_period || 30),
            product: {
              title: String(inlinePlan.product_title || inlinePlan.title || 'Credo One').slice(0, 100),
              ...(inlinePlan.product_external_id
                ? { external_identifier: String(inlinePlan.product_external_id).slice(0, 64) }
                : {}),
            },
          }
        : inlinePlan.product_title
          ? {
              product: {
                title: String(inlinePlan.product_title).slice(0, 100),
                ...(inlinePlan.product_external_id
                  ? { external_identifier: String(inlinePlan.product_external_id).slice(0, 64) }
                  : {}),
              },
            }
          : {}),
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
  if (!purchaseUrl) {
    throw new Error('Whop no devolvió purchase_url para iniciar el checkout.');
  }

  return {
    id: String(data.id || ''),
    purchase_url: String(purchaseUrl),
    plan_id: String(data?.variant?.id || data?.plan?.id || data?.plan_id || planId || ''),
    raw: data,
  };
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
    // Fallback probe via products list if company scope isn't granted
    try {
      const prods = await whopRequest('GET', `/products?company_id=${encodeURIComponent(cfg.companyId)}&first=1`);
      return {
        ok: true,
        mode: cfg.mode,
        company_id: cfg.companyId,
        company_title: `Whop (${Array.isArray(prods?.data) ? prods.data.length : 0} productos accesibles)`,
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

// Extract USD cents reliably from Whop v1 payment objects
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

// Standard Webhooks cryptographic HMAC-SHA256 verification (compatible with Whop ws_ & Standard whsec_ secrets)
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
  const candidates = [];

  // Primary: Whop ws_ secrets are signed with raw UTF-8 secret bytes (per Whop Standard Webhooks docs)
  candidates.push(Buffer.from(activeSecret, 'utf8'));
  // Secondary: Standard Webhooks whsec_<base64> format
  if (activeSecret.startsWith('whsec_')) {
    candidates.push(Buffer.from(activeSecret.slice(6), 'base64'));
  } else if (activeSecret.startsWith('ws_')) {
    try {
      const stripped = activeSecret.slice(3);
      const b64 = Buffer.from(stripped, 'base64');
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

module.exports = {
  getWhopConfig,
  isWhopConfigured,
  getWhopStatusSnapshot,
  resolveMappedWhopPlanId,
  createCheckoutConfiguration,
  getPayment,
  getMembership,
  cancelMembership,
  testWhopConnection,
  extractWhopPaymentCents,
  verifyWhopWebhookSignature,
};
