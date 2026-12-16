const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pool } = require('../db/pool');
const { JWT_SECRET } = require('../config');
const { isUserSuperAdmin, signAdminMfaToken, buildAdminSessionCookieString } = require('../middleware/auth');
const { getMasterOperator } = require('./coreOperator');

const GATE_COOKIE_NAME = '__Secure-credo_qgate';
const VAULT_UI_DIR = path.join(__dirname, '..', 'vault-ui');
const VAULT_SETTING_KEY = 'credo_os_vault_config';

let cachedVaultCfg = null;
let cachedVaultAt = 0;
let cachedAssetsSlug = '';
let cachedIndexHtml = '';
let cachedCoreJs = '';
let cachedCoreCss = null;

function getMasterKeyMaterial() {
  const apiKey = String(process.env.API_KEY || '').trim();
  if (!apiKey && !JWT_SECRET) {
    throw new Error('Missing cryptographic key material for Quantum Portal Gate');
  }
  return `${apiKey}::${JWT_SECRET}`;
}

function deriveVaultKeys() {
  const ikm = Buffer.from(getMasterKeyMaterial(), 'utf8');
  const salt = Buffer.from('credo-pq-hybrid-vault-2026-v1', 'utf8');
  const raw = Buffer.from(
    crypto.hkdfSync('sha512', ikm, salt, Buffer.from('aes256gcm+chacha20poly1305+hmacsha3-512', 'utf8'), 128)
  );
  return {
    aesKey: raw.subarray(0, 32),
    chachaKey: raw.subarray(32, 64),
    macKey: raw.subarray(64, 128),
  };
}

function uaFamily(uaRaw) {
  const ua = String(uaRaw || '');
  const os = /Android/i.test(ua)
    ? 'android'
    : /iPhone|iPad|iOS/i.test(ua)
      ? 'ios'
      : /Linux/i.test(ua)
        ? 'linux'
        : /Mac OS|Macintosh/i.test(ua)
          ? 'mac'
          : /Windows/i.test(ua)
            ? 'win'
            : 'other';
  const br = /Edg\//i.test(ua)
    ? 'edge'
    : /Firefox\//i.test(ua)
      ? 'firefox'
      : /Chrome\/|CriOS\//i.test(ua)
        ? 'chromium'
        : /Safari\//i.test(ua)
          ? 'safari'
          : 'other';
  return `${os}:${br}`;
}

/**
 * Dual-Cascade 256-Bit AEAD (AES-256-GCM -> ChaCha20-Poly1305) + Quantum-Resistant HMAC-SHA3-512
 */
function sealQuantumEnvelope(payloadObj, aadText = 'credo-qgate') {
  const { aesKey, chachaKey, macKey } = deriveVaultKeys();
  const aad = Buffer.from(aadText, 'utf8');
  const plain = Buffer.from(JSON.stringify(payloadObj), 'utf8');

  // Layer 1: AES-256-GCM
  const iv1 = crypto.randomBytes(12);
  const c1 = crypto.createCipheriv('aes-256-gcm', aesKey, iv1);
  c1.setAAD(aad);
  const enc1 = Buffer.concat([c1.update(plain), c1.final()]);
  const tag1 = c1.getAuthTag();
  const inner = Buffer.concat([iv1, tag1, enc1]);

  // Layer 2: ChaCha20-Poly1305
  const iv2 = crypto.randomBytes(12);
  const c2 = crypto.createCipheriv('chacha20-poly1305', chachaKey, iv2, { authTagLength: 16 });
  c2.setAAD(aad);
  const enc2 = Buffer.concat([c2.update(inner), c2.final()]);
  const tag2 = c2.getAuthTag();
  const body = Buffer.concat([iv2, tag2, enc2]);

  // Layer 3: Outer Quantum-Resistant HMAC-SHA3-512 (512-bit tag -> 256-bit Grover resistance)
  const mac = crypto.createHmac('sha3-512', macKey).update(aad).update(body).digest();
  return Buffer.concat([mac, body]).toString('base64url');
}

function openQuantumEnvelope(tokenB64Url, aadText = 'credo-qgate') {
  if (!tokenB64Url || typeof tokenB64Url !== 'string' || tokenB64Url.length < 140) return null;
  try {
    const raw = Buffer.from(tokenB64Url, 'base64url');
    if (raw.length < 64 + 12 + 16 + 28) return null;
    const { aesKey, chachaKey, macKey } = deriveVaultKeys();
    const aad = Buffer.from(aadText, 'utf8');

    const providedMac = raw.subarray(0, 64);
    const body = raw.subarray(64);
    const expectedMac = crypto.createHmac('sha3-512', macKey).update(aad).update(body).digest();
    if (providedMac.length !== expectedMac.length || !crypto.timingSafeEqual(providedMac, expectedMac)) {
      return null;
    }

    // Peel Layer 2: ChaCha20-Poly1305
    const iv2 = body.subarray(0, 12);
    const tag2 = body.subarray(12, 28);
    const enc2 = body.subarray(28);
    const d2 = crypto.createDecipheriv('chacha20-poly1305', chachaKey, iv2, { authTagLength: 16 });
    d2.setAAD(aad);
    d2.setAuthTag(tag2);
    const inner = Buffer.concat([d2.update(enc2), d2.final()]);

    // Peel Layer 1: AES-256-GCM
    const iv1 = inner.subarray(0, 12);
    const tag1 = inner.subarray(12, 28);
    const enc1 = inner.subarray(28);
    const d1 = crypto.createDecipheriv('aes-256-gcm', aesKey, iv1);
    d1.setAAD(aad);
    d1.setAuthTag(tag1);
    const plain = Buffer.concat([d1.update(enc1), d1.final()]);
    return JSON.parse(plain.toString('utf8'));
  } catch {
    return null;
  }
}

async function ensurePortalNoncesTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS portal_ticket_nonces (
      jti TEXT PRIMARY KEY,
      expires_at TIMESTAMPTZ NOT NULL
    )
  `);
}

function generateVaultSlug() {
  return `_qvault-${crypto.randomBytes(24).toString('hex')}`;
}

async function getOrInitVaultConfig({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedVaultCfg && now - cachedVaultAt < 10_000) {
    return cachedVaultCfg;
  }
  await ensurePortalNoncesTable();
  const { rows } = await pool.query(`SELECT value_json FROM system_settings WHERE key = $1 LIMIT 1`, [VAULT_SETTING_KEY]);
  let val = rows[0]?.value_json;
  if (typeof val === 'string') {
    try {
      val = JSON.parse(val);
    } catch {
      val = null;
    }
  }
  if (!val || typeof val.slug !== 'string' || !/^_qvault-[a-f0-9]{32,64}$/.test(val.slug)) {
    val = {
      slug: generateVaultSlug(),
      gen: 1,
      rotated_at: new Date().toISOString(),
    };
    await pool.query(
      `INSERT INTO system_settings (key, value_json, updated_at)
       VALUES ($1, $2::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
      [VAULT_SETTING_KEY, JSON.stringify(val)]
    );
  }
  cachedVaultCfg = val;
  cachedVaultAt = now;
  return val;
}

async function rotateVaultSlug() {
  const current = await getOrInitVaultConfig({ forceRefresh: true });
  const next = {
    slug: generateVaultSlug(),
    gen: Number(current.gen || 1) + 1,
    rotated_at: new Date().toISOString(),
  };
  await pool.query(
    `INSERT INTO system_settings (key, value_json, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
    [VAULT_SETTING_KEY, JSON.stringify(next)]
  );
  cachedVaultCfg = next;
  cachedVaultAt = Date.now();
  cachedAssetsSlug = '';
  return next;
}

async function issuePortalLaunchTicket({ email, userAgent, keep60d = false, autoSso = true }) {
  const cfg = await getOrInitVaultConfig();
  const jti = crypto.randomBytes(24).toString('base64url');
  const expMs = Date.now() + 60_000; // 60 seconds single-use window
  const payload = {
    jti,
    exp: expMs,
    gen: cfg.gen,
    email: String(email || '').trim().toLowerCase(),
    uaf: uaFamily(userAgent),
    keep60d: Boolean(keep60d),
    sso: Boolean(autoSso),
  };
  const ticket = sealQuantumEnvelope(payload, 'credo-portal-launch-ticket-v1');
  return {
    vault_slug: cfg.slug,
    vault_gen: cfg.gen,
    rotated_at: cfg.rotated_at,
    ticket,
    expires_in_sec: 60,
  };
}

async function consumePortalLaunchTicket(ticket, req) {
  const data = openQuantumEnvelope(ticket, 'credo-portal-launch-ticket-v1');
  if (!data || !data.jti || typeof data.exp !== 'number') return null;
  if (Date.now() > data.exp) return null;

  const cfg = await getOrInitVaultConfig({ forceRefresh: true });
  if (Number(data.gen) !== Number(cfg.gen)) return null;

  const callerUaf = uaFamily(req.headers['user-agent']);
  if (data.uaf && data.uaf !== 'other:other' && callerUaf !== data.uaf) {
    return null;
  }

  // Atomic single-use nonce consumption in PostgreSQL (prevents replay across workers/restarts)
  await pool.query(`DELETE FROM portal_ticket_nonces WHERE expires_at < NOW()`).catch(() => {});
  const ins = await pool
    .query(
      `INSERT INTO portal_ticket_nonces (jti, expires_at)
       VALUES ($1, $2)
       ON CONFLICT (jti) DO NOTHING
       RETURNING jti`,
      [data.jti, new Date(data.exp + 120_000).toISOString()]
    )
    .catch(() => ({ rowCount: 0 }));
  if (!ins.rowCount) return null;

  return { ...data, cfg };
}

function parseRawCookies(req) {
  const raw = req.headers?.cookie || '';
  const out = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = v;
  }
  return out;
}

function buildGateCookieString(req, { gen, keep60d }) {
  const maxAge = keep60d ? 60 * 86400 : 12 * 3600;
  const token = sealQuantumEnvelope(
    {
      gen: Number(gen),
      uaf: uaFamily(req.headers['user-agent']),
      keep60d: Boolean(keep60d),
      exp: Date.now() + maxAge * 1000,
    },
    'credo-portal-gate-cookie-v1'
  );
  const isLocal = req?.hostname === 'localhost' || req?.hostname === '127.0.0.1';
  const name = isLocal ? 'credo_qgate' : GATE_COOKIE_NAME;
  const parts = [`${name}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (!isLocal) parts.push('Secure');
  return parts.join('; ');
}

async function verifyPortalGateRequest(req) {
  const cookies = parseRawCookies(req);
  const raw = cookies[GATE_COOKIE_NAME] || cookies.credo_qgate;
  if (!raw) return null;
  const data = openQuantumEnvelope(raw, 'credo-portal-gate-cookie-v1');
  if (!data || typeof data.exp !== 'number' || Date.now() > data.exp) return null;
  const cfg = await getOrInitVaultConfig();
  if (Number(data.gen) !== Number(cfg.gen)) return null;
  const callerUaf = uaFamily(req.headers['user-agent']);
  if (data.uaf && callerUaf !== data.uaf) return null;
  return data;
}

async function requirePortalGateMiddleware(req, res, next) {
  const gate = await verifyPortalGateRequest(req);
  if (!gate) {
    return res.status(404).type('text/plain').send('Not Found');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const sfs = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
    if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
      return res.status(403).json({ error: 'Bloqueado por política CSRF de Credo OS.' });
    }
    const origin = String(req.headers.origin || '').trim().toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    if (origin && expectedHost) {
      try {
        const u = new URL(origin);
        if (u.host.toLowerCase() !== expectedHost) {
          return res.status(403).json({ error: 'Origen no autorizado para Credo OS.' });
        }
      } catch {
        return res.status(403).json({ error: 'Origen inválido.' });
      }
    }
  }
  req.portalGate = gate;
  return next();
}

function getRewrittenVaultAssets(slug) {
  if (cachedAssetsSlug === slug && cachedIndexHtml && cachedCoreJs) {
    return { indexHtml: cachedIndexHtml, coreJs: cachedCoreJs, coreCss: cachedCoreCss };
  }
  const rawHtml = fs.readFileSync(path.join(VAULT_UI_DIR, 'index.html'), 'utf8');
  const rawJs = fs.readFileSync(path.join(VAULT_UI_DIR, 'core-os.js'), 'utf8');
  if (cachedCoreCss === null) {
    cachedCoreCss = fs.readFileSync(path.join(VAULT_UI_DIR, 'core-os.css'), 'utf8');
  }
  const base = `/${slug}`;
  cachedIndexHtml = rawHtml.split('/diosesmiguia').join(base);
  cachedCoreJs = rawJs.split('/diosesmiguia').join(base);
  cachedAssetsSlug = slug;
  return { indexHtml: cachedIndexHtml, coreJs: cachedCoreJs, coreCss: cachedCoreCss };
}

function timingSafeSlugMatch(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function mountQuantumVaultRoutes(app) {
  // 1. Permanently mask legacy /diosesmiguia* path with indistinguishable 404 Not Found
  app.all(['/diosesmiguia', '/diosesmiguia/*'], (_req, res) => {
    res.status(404).type('text/plain').send('Not Found');
  });

  // 2. Dynamic Obfuscated Quantum-Gated Vault Router (/_qvault-<192-bit-hex>/*)
  app.get(/^\/(_qvault-[a-f0-9]{32,64})(\/.*)?$/, async (req, res) => {
    try {
      const candidateSlug = req.params[0];
      const subPath = req.params[1] || '';
      const cfg = await getOrInitVaultConfig();

      if (!timingSafeSlugMatch(candidateSlug, cfg.slug)) {
        return res.status(404).type('text/plain').send('Not Found');
      }

      // Single-use encrypted portal ticket exchange from voxon.cloud/diosesmiguia
      const gateMatch = subPath.match(/^\/gate\/([A-Za-z0-9_-]{80,})$/);
      if (gateMatch) {
        const consumed = await consumePortalLaunchTicket(gateMatch[1], req);
        if (!consumed) {
          return res.status(404).type('text/plain').send('Not Found');
        }
        const setCookies = [buildGateCookieString(req, { gen: cfg.gen, keep60d: consumed.keep60d })];

        // If voxon.cloud/diosesmiguia attested an active verified Master Admin session, prefer the decoupled Master Operator
        if (consumed.sso && consumed.email) {
          const masterOp = await getMasterOperator();
          const emailLower = String(consumed.email || '').trim().toLowerCase();
          let adminUser = null;
          if (
            masterOp &&
            masterOp.totp_enabled &&
            (!emailLower || String(masterOp.email || '').trim().toLowerCase() === emailLower)
          ) {
            adminUser = masterOp;
          } else {
            const { rows } = await pool.query(
              `SELECT * FROM users WHERE LOWER(email) = $1 OR is_cto = TRUE ORDER BY (LOWER(email) = $1) DESC, id ASC LIMIT 1`,
              [emailLower]
            );
            adminUser = rows[0] || masterOp || null;
          }
          if (adminUser && isUserSuperAdmin(adminUser)) {
            const maxAgeSec = consumed.keep60d ? 60 * 86400 : 12 * 3600;
            const expiresIn = consumed.keep60d ? '60d' : '12h';
            const adminJwt = signAdminMfaToken(adminUser, expiresIn);
            setCookies.push(buildAdminSessionCookieString(adminJwt, req, maxAgeSec));
          }
        }

        res.setHeader('Set-Cookie', setCookies);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        return res.redirect(302, `/${cfg.slug}`);
      }

      // Every asset & SPA route inside Credo OS strictly requires the encrypted portal gate cookie!
      const gate = await verifyPortalGateRequest(req);
      if (!gate) {
        return res.status(404).type('text/plain').send('Not Found');
      }

      const assets = getRewrittenVaultAssets(cfg.slug);
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

      if (subPath === '/core-os.css') {
        return res.type('text/css; charset=utf-8').send(assets.coreCss);
      }
      if (subPath === '/core-os.js') {
        return res.type('application/javascript; charset=utf-8').send(assets.coreJs);
      }
      if (/\.[a-z0-9]{1,8}$/i.test(subPath)) {
        return res.status(404).type('text/plain').send('Not Found');
      }

      return res.type('text/html; charset=utf-8').send(assets.indexHtml);
    } catch (err) {
      console.error('[quantumPortalGate]', err);
      return res.status(404).type('text/plain').send('Not Found');
    }
  });
}

module.exports = {
  getOrInitVaultConfig,
  rotateVaultSlug,
  issuePortalLaunchTicket,
  verifyPortalGateRequest,
  requirePortalGateMiddleware,
  mountQuantumVaultRoutes,
  sealQuantumEnvelope,
  openQuantumEnvelope,
};
