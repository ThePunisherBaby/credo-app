const crypto = require('crypto');
const { pool } = require('../db/pool');
const { isClergyRank, MEDIA_STORAGE_URL, MEDIA_STORAGE_SECRET } = require('../config');
const { VALID_AGE_GROUP_CODES, resolveUserAgeGroup } = require('../utils/ageGroups');

const DEFAULT_WELCOME_VIDEO_DESKTOP =
  'https://media.credoapp.tech/credo-media/files/2026/12/5c7f77f1934b743076bff0fc94908188.mp4';
const DEFAULT_WELCOME_VIDEO_MOBILE =
  'https://media.credoapp.tech/credo-media/files/2026/12/bd79b9f7d8fcfbeea669dd2ce963b5bd.mp4';

const VALID_SPLASH_SEGMENTS = new Set([
  'all',
  'guests',
  'authenticated',
  'prereg_basic',
  'free',
  'credo_one',
  'clergy',
  'lay',
]);

const VALID_SPLASH_FREQUENCIES = new Set([
  'every_visit',
  'once_per_session',
  'once_per_day',
  'once_per_week',
  'once_ever',
]);

const VALID_SPLASH_DEVICES = new Set(['all', 'desktop', 'mobile']);
const VALID_SPLASH_MEDIA_TYPES = new Set(['video', 'image', 'card']);
const VALID_SPLASH_STATUSES = new Set(['active', 'paused', 'archived']);

const ALLOWED_SPLASH_UPLOAD_MIMES = new Map([
  ['video/mp4', { ext: 'mp4', kind: 'video' }],
  ['video/webm', { ext: 'webm', kind: 'video' }],
  ['video/quicktime', { ext: 'mov', kind: 'video' }],
  ['video/x-m4v', { ext: 'm4v', kind: 'video' }],
  ['image/jpeg', { ext: 'jpg', kind: 'image' }],
  ['image/jpg', { ext: 'jpg', kind: 'image' }],
  ['image/png', { ext: 'png', kind: 'image' }],
  ['image/webp', { ext: 'webp', kind: 'image' }],
]);

let splashSchemaReadyPromise = null;

/**
 * Ensures splash_announcements schema exists and seeds the default 5-month launch takeover campaign.
 */
function ensureSplashAdsSchema() {
  if (!splashSchemaReadyPromise) {
    splashSchemaReadyPromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS splash_announcements (
          id SERIAL PRIMARY KEY,
          slug TEXT UNIQUE,
          title TEXT NOT NULL,
          subtitle TEXT NOT NULL DEFAULT '',
          media_type TEXT NOT NULL DEFAULT 'video',
          video_url_desktop TEXT NOT NULL DEFAULT '',
          video_url_mobile TEXT NOT NULL DEFAULT '',
          image_url_desktop TEXT NOT NULL DEFAULT '',
          image_url_mobile TEXT NOT NULL DEFAULT '',
          cta_label TEXT NOT NULL DEFAULT '',
          cta_url TEXT NOT NULL DEFAULT '',
          autoplay_with_sound BOOLEAN NOT NULL DEFAULT TRUE,
          allow_skip BOOLEAN NOT NULL DEFAULT TRUE,
          skip_after_sec INTEGER NOT NULL DEFAULT 0,
          auto_advance_on_end BOOLEAN NOT NULL DEFAULT TRUE,
          show_prereg_after BOOLEAN NOT NULL DEFAULT TRUE,
          user_segment TEXT NOT NULL DEFAULT 'all',
          target_age_groups TEXT[] NOT NULL DEFAULT '{}',
          target_countries TEXT[] NOT NULL DEFAULT '{}',
          target_devices TEXT NOT NULL DEFAULT 'all',
          frequency_cap TEXT NOT NULL DEFAULT 'once_ever',
          priority INTEGER NOT NULL DEFAULT 10,
          status TEXT NOT NULL DEFAULT 'active',
          starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          ends_at TIMESTAMPTZ,
          impressions_count BIGINT NOT NULL DEFAULT 0,
          completions_count BIGINT NOT NULL DEFAULT 0,
          skips_count BIGINT NOT NULL DEFAULT 0,
          clicks_count BIGINT NOT NULL DEFAULT 0,
          created_by INTEGER,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_splash_announcements_active
          ON splash_announcements (status, priority DESC, starts_at, ends_at);
        CREATE TABLE IF NOT EXISTS splash_announcement_views (
          announcement_id INTEGER NOT NULL REFERENCES splash_announcements(id) ON DELETE CASCADE,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (announcement_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_splash_views_user
          ON splash_announcement_views (user_id, announcement_id);
      `);

      await pool.query(
        `INSERT INTO splash_announcements (
           slug, title, subtitle, media_type,
           video_url_desktop, video_url_mobile,
           autoplay_with_sound, allow_skip, skip_after_sec,
           auto_advance_on_end, show_prereg_after,
           user_segment, target_age_groups, target_countries, target_devices,
           frequency_cap, priority, status, starts_at, ends_at
         ) VALUES (
           'welcome-launch-5m',
           'Bienvenida Oficial Credo',
           'Tu espacio de fe, oración, radio en vivo y comunidad.',
           'video',
           $1, $2,
           TRUE, TRUE, 0,
           TRUE, TRUE,
           'all', '{}'::text[], '{}'::text[], 'all',
           'once_ever', 100, 'active', NOW(), NOW() + INTERVAL '5 months'
         )
         ON CONFLICT (slug) DO NOTHING`,
        [DEFAULT_WELCOME_VIDEO_DESKTOP, DEFAULT_WELCOME_VIDEO_MOBILE]
      );
    })().catch((err) => {
      splashSchemaReadyPromise = null;
      console.warn('[splashAds/ensureSplashAdsSchema]', err.message);
      throw err;
    });
  }
  return splashSchemaReadyPromise;
}
ensureSplashAdsSchema().catch(() => {});

function normalizeStringArray(raw, { uppercase = false, allowedSet = null } = {}) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',').map((s) => s.trim())
      : [];
  const cleaned = [];
  for (const item of arr) {
    let val = String(item || '').trim();
    if (!val) continue;
    if (uppercase) val = val.toUpperCase();
    if (allowedSet && !allowedSet.has(val)) continue;
    if (!cleaned.includes(val)) cleaned.push(val);
  }
  return cleaned;
}

function parseDateOrNull(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Validates and normalizes admin splash ad input for creation or update.
 */
function normalizeSplashPayload(body = {}, existing = null) {
  const b = body || {};
  const title = String(b.title !== undefined ? b.title : existing?.title || '').trim().slice(0, 140);
  if (!title) {
    const err = new Error('El título del anuncio principal es obligatorio.');
    err.status = 400;
    throw err;
  }

  const subtitle = String(b.subtitle !== undefined ? b.subtitle : existing?.subtitle || '')
    .trim()
    .slice(0, 400);

  const rawMediaType = String(b.media_type !== undefined ? b.media_type : existing?.media_type || 'video').trim();
  const media_type = VALID_SPLASH_MEDIA_TYPES.has(rawMediaType) ? rawMediaType : 'video';

  const video_url_desktop = String(
    b.video_url_desktop !== undefined ? b.video_url_desktop : existing?.video_url_desktop || ''
  )
    .trim()
    .slice(0, 700);
  const video_url_mobile = String(
    b.video_url_mobile !== undefined ? b.video_url_mobile : existing?.video_url_mobile || ''
  )
    .trim()
    .slice(0, 700);
  const image_url_desktop = String(
    b.image_url_desktop !== undefined ? b.image_url_desktop : existing?.image_url_desktop || ''
  )
    .trim()
    .slice(0, 700);
  const image_url_mobile = String(
    b.image_url_mobile !== undefined ? b.image_url_mobile : existing?.image_url_mobile || ''
  )
    .trim()
    .slice(0, 700);

  const cta_label = String(b.cta_label !== undefined ? b.cta_label : existing?.cta_label || '')
    .trim()
    .slice(0, 60);
  const cta_url = String(b.cta_url !== undefined ? b.cta_url : existing?.cta_url || '')
    .trim()
    .slice(0, 700);

  const autoplay_with_sound =
    b.autoplay_with_sound !== undefined ? Boolean(b.autoplay_with_sound) : existing ? Boolean(existing.autoplay_with_sound) : true;
  const allow_skip =
    b.allow_skip !== undefined ? Boolean(b.allow_skip) : existing ? Boolean(existing.allow_skip) : true;
  const skip_after_sec = Math.max(
    0,
    Math.min(60, Number.parseInt(String(b.skip_after_sec ?? existing?.skip_after_sec ?? 0), 10) || 0)
  );
  const auto_advance_on_end =
    b.auto_advance_on_end !== undefined ? Boolean(b.auto_advance_on_end) : existing ? Boolean(existing.auto_advance_on_end) : true;
  const show_prereg_after =
    b.show_prereg_after !== undefined ? Boolean(b.show_prereg_after) : existing ? Boolean(existing.show_prereg_after) : true;

  const rawSegment = String(b.user_segment !== undefined ? b.user_segment : existing?.user_segment || 'all').trim();
  const user_segment = VALID_SPLASH_SEGMENTS.has(rawSegment) ? rawSegment : 'all';

  const target_age_groups =
    b.target_age_groups !== undefined
      ? normalizeStringArray(b.target_age_groups, { allowedSet: VALID_AGE_GROUP_CODES })
      : existing?.target_age_groups || [];

  const target_countries =
    b.target_countries !== undefined
      ? normalizeStringArray(b.target_countries, { uppercase: true }).map((c) => c.slice(0, 4))
      : existing?.target_countries || [];

  const rawDevice = String(b.target_devices !== undefined ? b.target_devices : existing?.target_devices || 'all').trim();
  const target_devices = VALID_SPLASH_DEVICES.has(rawDevice) ? rawDevice : 'all';

  const rawFreq = String(
    b.frequency_cap !== undefined ? b.frequency_cap : existing?.frequency_cap || 'once_ever'
  ).trim();
  const frequency_cap = VALID_SPLASH_FREQUENCIES.has(rawFreq) ? rawFreq : 'once_ever';

  const priority = Math.max(1, Math.min(1000, Number.parseInt(String(b.priority ?? existing?.priority ?? 10), 10) || 10));

  const rawStatus = String(b.status !== undefined ? b.status : existing?.status || 'active').trim();
  const status = VALID_SPLASH_STATUSES.has(rawStatus) ? rawStatus : 'active';

  const starts_at =
    b.starts_at !== undefined
      ? parseDateOrNull(b.starts_at) || new Date().toISOString()
      : existing?.starts_at
        ? new Date(existing.starts_at).toISOString()
        : new Date().toISOString();

  let ends_at = existing?.ends_at ? new Date(existing.ends_at).toISOString() : null;
  if (b.ends_at !== undefined) {
    ends_at = parseDateOrNull(b.ends_at);
  } else if (Number(b.duration_months) > 0) {
    const endDate = new Date(starts_at);
    endDate.setMonth(endDate.getMonth() + Math.min(60, Math.round(Number(b.duration_months))));
    ends_at = endDate.toISOString();
  } else if (Number(b.duration_days) > 0) {
    const endDate = new Date(starts_at);
    endDate.setDate(endDate.getDate() + Math.min(1825, Math.round(Number(b.duration_days))));
    ends_at = endDate.toISOString();
  } else if (!existing && ends_at === null) {
    const endDate = new Date(starts_at);
    endDate.setMonth(endDate.getMonth() + 5);
    ends_at = endDate.toISOString();
  }

  return {
    title,
    subtitle,
    media_type,
    video_url_desktop,
    video_url_mobile,
    image_url_desktop,
    image_url_mobile,
    cta_label,
    cta_url,
    autoplay_with_sound,
    allow_skip,
    skip_after_sec,
    auto_advance_on_end,
    show_prereg_after,
    user_segment,
    target_age_groups,
    target_countries,
    target_devices,
    frequency_cap,
    priority,
    status,
    starts_at,
    ends_at,
  };
}

/**
 * Evaluates whether a splash takeover announcement matches the current viewer & device.
 */
function matchesSplashAudience(ad, { user = null, country = 'DO', device = 'desktop' } = {}) {
  if (!ad) return false;
  const dev = ad.target_devices || 'all';
  if (dev !== 'all' && dev !== device) return false;

  const seg = ad.user_segment || 'all';
  const hasUser = Boolean(user && user.id);
  const hasPlan = Boolean(user && user.active_plan_sku);

  if (seg === 'guests' && hasUser) return false;
  if (seg === 'authenticated' && !hasUser) return false;
  if (seg === 'prereg_basic' && user?.security_tier !== 'prereg_basic') return false;
  if (seg === 'free' && hasPlan) return false;
  if (seg === 'credo_one' && !hasPlan) return false;
  if (seg === 'clergy' && (!hasUser || !isClergyRank(user.ecclesiastical_rank))) return false;
  if (seg === 'lay' && (!hasUser || isClergyRank(user.ecclesiastical_rank))) return false;

  const ageTargets = Array.isArray(ad.target_age_groups) ? ad.target_age_groups.filter(Boolean) : [];
  if (ageTargets.length > 0) {
    if (!hasUser) return false;
    const viewerAgeCode = resolveUserAgeGroup(user).code;
    if (!ageTargets.includes(viewerAgeCode)) return false;
  }

  const countryTargets = Array.isArray(ad.target_countries)
    ? ad.target_countries.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
    : [];
  if (countryTargets.length > 0 && !countryTargets.includes('ALL')) {
    const cCode = String(country || 'DO').trim().toUpperCase();
    if (!countryTargets.includes(cCode)) return false;
  }

  return true;
}

/**
 * Uploads raw video/image buffer directly to Credo 4TB Edge Storage and returns Cloudflare CDN URL.
 */
async function uploadMediaBufferToEdge(buffer, { mimeType, uploaderId = null } = {}) {
  const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const spec = ALLOWED_SPLASH_UPLOAD_MIMES.get(cleanMime);
  if (!spec) {
    const err = new Error('Formato no compatible. Usa MP4, WebM, MOV, JPG, PNG o WebP.');
    err.status = 400;
    throw err;
  }
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    const err = new Error('Archivo vacío o inválido.');
    err.status = 400;
    throw err;
  }
  if (!MEDIA_STORAGE_URL || !MEDIA_STORAGE_SECRET) {
    const err = new Error('El almacenamiento Edge de Credo no está configurado.');
    err.status = 503;
    throw err;
  }

  const bodyHash = crypto.createHash('sha256').update(buffer).digest('hex');
  const now = new Date();
  const prefix = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const key = `${prefix}/${bodyHash.slice(0, 32)}.${spec.ext}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const payload = `put\n${key}\n${ts}\n${bodyHash}`;
  const sig = crypto.createHmac('sha256', MEDIA_STORAGE_SECRET).update(payload).digest('hex');

  const res = await fetch(MEDIA_STORAGE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Credo-Action': 'put',
      'X-Credo-Key': key,
      'X-Credo-Ts': ts,
      'X-Credo-Sig': sig,
    },
    body: buffer,
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Error subiendo al Edge (${res.status}): ${txt.slice(0, 120)}`);
  }

  const cdnUrl = `https://media.credoapp.tech/credo-media/files/${key}`;
  await pool
    .query(
      `INSERT INTO media_objects (
         sha256_hash, storage_node_key, object_key, public_url, uploader_id,
         media_kind, mime_type, size_bytes, status
       ) VALUES ($1, 'interserver-4tb-edge', $2, $3, $4, $5, $6, $7, 'ready')
       ON CONFLICT (object_key) DO UPDATE SET
         public_url = EXCLUDED.public_url,
         status = 'ready',
         ref_count = media_objects.ref_count + 1,
         updated_at = NOW()`,
      [bodyHash, key, cdnUrl, uploaderId || null, spec.kind, cleanMime, buffer.length]
    )
    .catch(() => {});

  return {
    url: cdnUrl,
    key,
    bytes: buffer.length,
    mime_type: cleanMime,
    media_kind: spec.kind,
  };
}

/**
 * Records in PostgreSQL that an authenticated user has already seen a splash announcement.
 */
async function recordSplashUserView(announcementId, userId) {
  const aid = Number(announcementId);
  const uid = Number(userId);
  if (!Number.isInteger(aid) || aid <= 0 || !Number.isInteger(uid) || uid <= 0) return;
  await pool
    .query(
      `INSERT INTO splash_announcement_views (announcement_id, user_id, seen_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (announcement_id, user_id) DO UPDATE SET seen_at = NOW()`,
      [aid, uid]
    )
    .catch(() => {});
}

/**
 * Filters out splash announcements an authenticated account has already seen under once_ever / day / week rules.
 */
async function filterSeenSplashForUser(ads = [], userId = null) {
  const uid = Number(userId);
  if (!Number.isInteger(uid) || uid <= 0 || !Array.isArray(ads) || ads.length === 0) {
    return ads;
  }
  const ids = ads.map((a) => Number(a.id)).filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return ads;

  const { rows } = await pool
    .query(
      `SELECT announcement_id, seen_at
         FROM splash_announcement_views
        WHERE user_id = $1 AND announcement_id = ANY($2::int[])`,
      [uid, ids]
    )
    .catch(() => ({ rows: [] }));
  const seenMap = new Map(rows.map((r) => [Number(r.announcement_id), new Date(r.seen_at).getTime()]));
  const now = Date.now();

  return ads.filter((ad) => {
    const cap = ad.frequency_cap || 'once_ever';
    if (cap === 'every_visit' || cap === 'once_per_session') return true;
    const seenAt = seenMap.get(Number(ad.id));
    if (!seenAt) return true;
    if (cap === 'once_ever') return false;
    if (cap === 'once_per_day') return now - seenAt >= 86400 * 1000;
    if (cap === 'once_per_week') return now - seenAt >= 7 * 86400 * 1000;
    return true;
  });
}

module.exports = {
  DEFAULT_WELCOME_VIDEO_DESKTOP,
  DEFAULT_WELCOME_VIDEO_MOBILE,
  VALID_SPLASH_SEGMENTS,
  VALID_SPLASH_FREQUENCIES,
  VALID_SPLASH_DEVICES,
  VALID_SPLASH_MEDIA_TYPES,
  ensureSplashAdsSchema,
  normalizeSplashPayload,
  matchesSplashAudience,
  uploadMediaBufferToEdge,
  recordSplashUserView,
  filterSeenSplashForUser,
};
