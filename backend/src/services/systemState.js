const crypto = require('crypto');
const { pool } = require('../db/pool');
const { MEDIA_STORAGE_URL, MEDIA_STORAGE_SECRET } = require('../config');
const { encryptSettingsObject, decryptSettingsObject } = require('./secretCrypto');

const DEFAULT_SETTINGS = {
  maintenance_mode: { enabled: false, message: 'Credo está en mantenimiento programado. Volveremos en unos minutos.' },
  block_registrations: { enabled: false },
  pause_media_uploads: { enabled: false },
  pause_live_streams: { enabled: false },
  pause_global_ads: { enabled: false },
  pause_paypal_checkout: { enabled: false },
  pause_whop_checkout: { enabled: false },
  whop_config: {
    enabled: true,
    mode: 'live',
    company_id: '',
    api_key: '',
    webhook_secret: '',
    plan_map: {},
  },
  min_mobile_version: { version: '1.0.0', force_update: false },
  banned_words: { words: [] },
  launch_prereg_config: {
    enabled: true,
    video_url: 'https://media.credoapp.tech/credo-media/files/2026/12/bd79b9f7d8fcfbeea669dd2ce963b5bd.mp4',
    video_url_desktop: 'https://media.credoapp.tech/credo-media/files/2026/12/5c7f77f1934b743076bff0fc94908188.mp4',
    video_url_mobile: 'https://media.credoapp.tech/credo-media/files/2026/12/bd79b9f7d8fcfbeea669dd2ce963b5bd.mp4',
    autoplay_with_sound: true,
    skip_after_sec: 0,
    headline: 'Bienvenido a Credo',
    subtitle: 'Tu espacio de fe, oración, radio en vivo y comunidad.',
  },
  cedula_providers: {
    verifik_token: '',
    custom_api_url: '',
    custom_api_key: '',
    enable_dgii: true,
    enable_photo_ocr: true,
  },
};

let settingsCache = { ...DEFAULT_SETTINGS };
let ipBansCache = [];
let lastLoadedAt = 0;

// Official Cloudflare Edge IPv4 & IPv6 CIDR ranges (used to verify CF-Connecting-IP authenticity & Origin Cloaking)
const CLOUDFLARE_CIDRS = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

function normalizeIp(raw) {
  let ip = String(raw || '').split(',')[0].trim().toLowerCase();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  return ip;
}

function ipv4ToInt(ip) {
  const parts = String(ip).split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return (((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + parts[3]) >>> 0;
}

function ipv6ToBigInt(ip) {
  const s = normalizeIp(ip);
  if (!s.includes(':') || s.includes('.')) return null;
  const dbl = s.split('::');
  if (dbl.length > 2) return null;
  const left = dbl[0] ? dbl[0].split(':') : [];
  const right = dbl.length === 2 && dbl[1] ? dbl[1].split(':') : [];
  const missing = dbl.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0) return null;
  const groups = dbl.length === 2 ? [...left, ...Array(missing).fill('0'), ...right] : left;
  if (groups.length !== 8) return null;
  let val = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    val = (val << 16n) + BigInt(parseInt(g, 16));
  }
  return val;
}

function ipMatchesRule(ip, rule) {
  const cleanIp = normalizeIp(ip);
  const cleanRule = normalizeIp(rule);
  if (!cleanIp || !cleanRule) return false;
  if (cleanIp === cleanRule) return true;

  if (!cleanRule.includes('/')) {
    const v6a = ipv6ToBigInt(cleanIp);
    const v6b = ipv6ToBigInt(cleanRule);
    if (v6a !== null && v6b !== null) return v6a === v6b;
    return false;
  }

  const [base, bitsStr] = cleanRule.split('/');
  const bits = Number(bitsStr);
  const ipInt = ipv4ToInt(cleanIp);
  const baseInt = ipv4ToInt(base);
  if (ipInt !== null && baseInt !== null && Number.isInteger(bits) && bits >= 0 && bits <= 32) {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (ipInt & mask) === (baseInt & mask);
  }

  const ipV6 = ipv6ToBigInt(cleanIp);
  const baseV6 = ipv6ToBigInt(base);
  if (ipV6 !== null && baseV6 !== null && Number.isInteger(bits) && bits >= 0 && bits <= 128) {
    if (bits === 0) return true;
    const shift = BigInt(128 - bits);
    return (ipV6 >> shift) === (baseV6 >> shift);
  }
  return false;
}

function isPrivateOrLoopbackIp(ip) {
  const clean = normalizeIp(ip);
  if (!clean) return false;
  if (clean === '127.0.0.1' || clean === '::1' || clean === 'localhost') return true;
  return (
    ipMatchesRule(clean, '10.0.0.0/8') ||
    ipMatchesRule(clean, '172.16.0.0/12') ||
    ipMatchesRule(clean, '192.168.0.0/16') ||
    ipMatchesRule(clean, 'fc00::/7') ||
    ipMatchesRule(clean, 'fe80::/10')
  );
}

function isCloudflareEdgeIp(ip) {
  const clean = normalizeIp(ip);
  if (!clean) return false;
  return CLOUDFLARE_CIDRS.some((cidr) => ipMatchesRule(clean, cidr));
}

// Returns the true TCP peer IP observed by Traefik (last X-Forwarded-For hop / X-Real-IP) or local socket
function getUpstreamProxyPeerIp(req) {
  const realIp = String(req.headers['x-real-ip'] || '').trim();
  if (realIp) return normalizeIp(realIp);
  const xff = String(req.headers['x-forwarded-for'] || '').trim();
  if (xff) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return normalizeIp(parts[parts.length - 1]);
  }
  return normalizeIp(req.socket?.remoteAddress || req.ip || '');
}

// Anti-spoofing Client IP resolver: ONLY trusts CF-Connecting-IP when connection arrived via verified Cloudflare Edge (or local loopback)
function getClientIp(req) {
  const peerIp = getUpstreamProxyPeerIp(req);
  const cf = req.headers['cf-connecting-ip'];
  if (cf && (isCloudflareEdgeIp(peerIp) || isPrivateOrLoopbackIp(peerIp))) {
    return normalizeIp(cf);
  }
  return peerIp || normalizeIp(req.ip || req.socket?.remoteAddress || '');
}

async function refreshSystemState() {
  try {
    const [setRes, banRes] = await Promise.all([
      pool.query('SELECT key, value_json FROM system_settings'),
      pool.query('SELECT id, ip_or_cidr, reason, expires_at FROM ip_bans WHERE expires_at IS NULL OR expires_at > NOW()'),
    ]);
    const nextSettings = { ...DEFAULT_SETTINGS };
    for (const row of setRes.rows) {
      nextSettings[row.key] = decryptSettingsObject(row.key, row.value_json);
    }
    settingsCache = nextSettings;
    ipBansCache = banRes.rows;
    lastLoadedAt = Date.now();
  } catch (err) {
    console.warn('[systemState/refresh]', err.message);
  }
}

function ensureBackgroundRefresh() {
  if (Date.now() - lastLoadedAt > 30_000) {
    refreshSystemState().catch(() => {});
  }
}

function getAllSettings() {
  ensureBackgroundRefresh();
  return settingsCache;
}

function getSetting(key) {
  ensureBackgroundRefresh();
  return settingsCache[key] ?? DEFAULT_SETTINGS[key] ?? null;
}

async function setSetting(key, valueObj, adminUser) {
  const persistedObj = encryptSettingsObject(key, valueObj);
  const cachedObj = decryptSettingsObject(key, persistedObj);
  await pool.query(
    `INSERT INTO system_settings (key, value_json, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (key) DO UPDATE SET
       value_json = EXCLUDED.value_json,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()`,
    [key, JSON.stringify(persistedObj), adminUser?.id || null]
  );
  settingsCache = { ...settingsCache, [key]: cachedObj };
  return cachedObj;
}

function findActiveIpBan(ip) {
  ensureBackgroundRefresh();
  const now = Date.now();
  for (const ban of ipBansCache) {
    if (ban.expires_at && new Date(ban.expires_at).getTime() <= now) continue;
    if (ipMatchesRule(ip, ban.ip_or_cidr)) return ban;
  }
  return null;
}

function containsBannedWord(text) {
  const words = getSetting('banned_words')?.words || [];
  if (!Array.isArray(words) || words.length === 0) return null;
  const hay = String(text || '').toLowerCase();
  for (const raw of words) {
    const w = String(raw || '').trim().toLowerCase();
    if (w && hay.includes(w)) return w;
  }
  return null;
}

async function writeAdminAudit({ admin, action, targetType = '', targetId = '', before = null, after = null, ip = '' }) {
  try {
    await pool.query(
      `INSERT INTO admin_audit_logs (admin_id, admin_name, action, target_type, target_id, before_json, after_json, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)`,
      [
        admin?.id || null,
        String(admin?.full_name || admin?.username || 'Super-Admin').slice(0, 120),
        String(action || 'unknown').slice(0, 120),
        String(targetType || '').slice(0, 60),
        String(targetId || '').slice(0, 80),
        before !== null ? JSON.stringify(before) : null,
        after !== null ? JSON.stringify(after) : null,
        String(ip || '').slice(0, 64),
      ]
    );
  } catch (err) {
    console.warn('[adminAudit]', err.message);
  }
}

async function deleteEdgeMediaByUrl(publicUrl) {
  if (!publicUrl || !MEDIA_STORAGE_URL || !MEDIA_STORAGE_SECRET) return false;
  try {
    const hit = await pool.query(
      `SELECT id, object_key FROM media_objects WHERE public_url = $1 AND status = 'ready' LIMIT 1`,
      [publicUrl]
    );
    const objKey = hit.rows[0]?.object_key;
    if (!objKey) return false;

    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto
      .createHmac('sha256', MEDIA_STORAGE_SECRET)
      .update(`delete\n${objKey}\n${ts}\n`)
      .digest('hex');

    await fetch(MEDIA_STORAGE_URL, {
      method: 'POST',
      headers: {
        'X-Credo-Action': 'delete',
        'X-Credo-Key': objKey,
        'X-Credo-Ts': ts,
        'X-Credo-Sig': sig,
      },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});

    await pool.query(`UPDATE media_objects SET status = 'deleted', updated_at = NOW() WHERE id = $1`, [hit.rows[0].id]);
    return true;
  } catch {
    return false;
  }
}

// Express middleware: immediately blocks banned IPs / CIDRs
function ipBanMiddleware(req, res, next) {
  if (req.path === '/health') return next();
  const ip = getClientIp(req);
  const ban = findActiveIpBan(ip);
  if (ban) {
    return res.status(403).json({
      error: 'IP_BANNED',
      message: ban.reason || 'Acceso bloqueado por la administración de Credo.',
    });
  }
  return next();
}

// Express middleware: Maintenance Mode (allows /health, /diosesmiguia, /api/admin/*, /api/v1/auth/login)
function maintenanceMiddleware(req, res, next) {
  const m = getSetting('maintenance_mode');
  if (!m?.enabled) return next();

  const p = req.path || '';
  if (
    p === '/health' ||
    p === '/robots.txt' ||
    p.startsWith('/_qvault-') ||
    p.startsWith('/api/admin') ||
    p.startsWith('/api/v1/panel-admin') ||
    p.startsWith('/api/webhooks') ||
    p === '/api/v1/auth/login'
  ) {
    return next();
  }

  if (p.startsWith('/api/')) {
    return res.status(503).json({
      error: 'MAINTENANCE_MODE',
      message: m.message || 'Credo está en mantenimiento programado.',
    });
  }

  // Allow static assets for maintenance screen/logo
  if (/\.(css|js|mjs|png|jpg|svg|webp|ico|woff2?)$/i.test(p)) return next();

  const safeMsg = String(m.message || 'Credo está en mantenimiento programado. Volveremos en unos minutos.')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return res.status(503).send(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Credo — Mantenimiento</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#000;color:#fff;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}.card{max-width:460px;padding:32px;border:1px solid #1F1F26;border-radius:16px;background:#0A0A0D}h1{margin:12px 0 8px;font-size:1.4rem}p{color:#9CA3AF;line-height:1.5;margin:0}</style></head><body><div class="card"><img src="/icons/credo-192.png" alt="Credo" width="56" height="56" style="border-radius:14px"><h1>Mantenimiento en curso</h1><p>${safeMsg}</p></div></body></html>`);
}

module.exports = {
  CLOUDFLARE_CIDRS,
  normalizeIp,
  getClientIp,
  getUpstreamProxyPeerIp,
  isPrivateOrLoopbackIp,
  isCloudflareEdgeIp,
  ipMatchesRule,
  refreshSystemState,
  getAllSettings,
  getSetting,
  setSetting,
  findActiveIpBan,
  containsBannedWord,
  writeAdminAudit,
  deleteEdgeMediaByUrl,
  ipBanMiddleware,
  maintenanceMiddleware,
};
