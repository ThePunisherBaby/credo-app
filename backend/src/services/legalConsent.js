const crypto = require('crypto');
const { pool } = require('../db/pool');
const { JWT_SECRET } = require('../config');
const { getClientIp } = require('./systemState');

const CURRENT_TERMS_VERSION = '2026-12-12.v3';

function getLegalHmacKey() {
  return String(JWT_SECRET || 'credo-legal-hmac-v1');
}

function isTermsAccepted(body) {
  const v = body?.terms_accepted;
  return v === true || v === 'true' || v === 'on' || v === 1 || v === '1';
}

function requireTermsAccepted(req, res, customMessage) {
  if (!isTermsAccepted(req.body)) {
    res.status(400).json({
      error_code: 'TERMS_REQUIRED',
      field: 'terms_accepted',
      error:
        customMessage ||
        'Debes aceptar los Términos y Condiciones y la Política de Privacidad para continuar.',
    });
    return false;
  }
  return true;
}

function extractRequestGeo(req) {
  if (!req) return { countryCode: '', city: '' };
  const rawCountry =
    req.headers?.['cf-ipcountry'] ||
    req.headers?.['x-vercel-ip-country'] ||
    req.headers?.['x-country-code'] ||
    req.user?.country_code ||
    '';
  const rawCity =
    req.headers?.['cf-ipcity'] ||
    req.headers?.['x-vercel-ip-city'] ||
    '';
  const countryCode = String(rawCountry || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);
  const city = String(rawCity || '').trim().slice(0, 80);
  return { countryCode: countryCode === 'XX' ? '' : countryCode, city };
}

function computeCanonicalLegalHash({
  userId = null,
  email = '',
  actionType = 'general',
  termsVersion = CURRENT_TERMS_VERSION,
  ip = '',
  countryCode = '',
  city = '',
  userAgent = '',
  acceptedIso = '',
}) {
  const uid = userId ? Number(userId) : 0;
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 180);
  const cleanAction = String(actionType || 'general').trim().slice(0, 60);
  const ver = String(termsVersion || CURRENT_TERMS_VERSION).trim().slice(0, 40);
  const uaHash = crypto.createHash('sha256').update(String(userAgent || '')).digest('hex').slice(0, 32);
  const ts = acceptedIso || new Date().toISOString();
  const canonicalPayload = [
    'credo-legal-sig-v1',
    `uid=${uid}`,
    `email=${cleanEmail}`,
    `action=${cleanAction}`,
    `ver=${ver}`,
    `ip=${String(ip || '').slice(0, 64)}`,
    `geo=${countryCode}:${city}`,
    `ts=${ts}`,
    `ua=${uaHash}`,
  ].join('|');

  const signatureHash = crypto
    .createHmac('sha256', getLegalHmacKey())
    .update(canonicalPayload)
    .digest('hex');

  return { canonicalPayload, signatureHash, acceptedIso: ts };
}

function verifyLegalSignature(row) {
  const storedHash = String(row?.signature_hash || '').trim().toLowerCase();
  const canonical = String(row?.canonical_payload || '');
  if (!storedHash || !canonical || storedHash.length !== 64) {
    return {
      verified: false,
      legacy: true,
      algorithm: 'HMAC-SHA256',
      signature_hash: storedHash,
    };
  }
  const expected = crypto
    .createHmac('sha256', getLegalHmacKey())
    .update(canonical)
    .digest('hex')
    .toLowerCase();
  let verified = false;
  try {
    verified = crypto.timingSafeEqual(Buffer.from(storedHash, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    verified = false;
  }
  return {
    verified,
    legacy: false,
    algorithm: 'HMAC-SHA256',
    signature_hash: storedHash,
  };
}

async function recordLegalAcceptance({
  req,
  userId = null,
  email = '',
  actionType = 'general',
  termsVersion = CURRENT_TERMS_VERSION,
  metadata = {},
}) {
  try {
    const ip = req ? String(getClientIp(req) || '').slice(0, 64) : '';
    const ua = req ? String(req.headers['user-agent'] || '').slice(0, 260) : '';
    const ver = String(termsVersion || CURRENT_TERMS_VERSION).slice(0, 40);
    const { countryCode, city } = extractRequestGeo(req);
    const uid = userId ? Number(userId) : null;
    const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 180);
    const cleanAction = String(actionType || 'general').slice(0, 60);

    const { canonicalPayload, signatureHash, acceptedIso } = computeCanonicalLegalHash({
      userId: uid,
      email: cleanEmail,
      actionType: cleanAction,
      termsVersion: ver,
      ip,
      countryCode,
      city,
      userAgent: ua,
    });

    const enrichedMeta = {
      ...(metadata || {}),
      signed_at_iso: acceptedIso,
      geo_country: countryCode || null,
      geo_city: city || null,
    };

    const { rows } = await pool.query(
      `INSERT INTO legal_acceptances (
         user_id, email, action_type, terms_version,
         ip_address, country_code, city, user_agent,
         signature_hash, canonical_payload, metadata_json, accepted_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::timestamptz)
       RETURNING id, signature_hash, accepted_at`,
      [
        uid,
        cleanEmail,
        cleanAction,
        ver,
        ip,
        countryCode,
        city,
        ua,
        signatureHash,
        canonicalPayload,
        JSON.stringify(enrichedMeta),
        acceptedIso,
      ]
    );

    if (uid) {
      await pool
        .query(
          `UPDATE users
              SET terms_accepted_version = $2,
                  terms_accepted_at = $6::timestamptz,
                  last_terms_hash = $3,
                  last_terms_ip = $4,
                  last_terms_country = CASE WHEN $5 <> '' THEN $5 ELSE COALESCE(last_terms_country, country_code, '') END,
                  last_terms_at = $6::timestamptz
            WHERE id = $1`,
          [uid, ver, signatureHash, ip, countryCode, acceptedIso]
        )
        .catch(() => {});
    }

    return {
      id: rows[0]?.id || null,
      signature_hash: signatureHash,
      accepted_at: rows[0]?.accepted_at || acceptedIso,
      ip_address: ip,
      country_code: countryCode,
      city,
    };
  } catch (err) {
    console.warn('[legalConsent] audit insert failed:', err.message);
    return null;
  }
}

module.exports = {
  CURRENT_TERMS_VERSION,
  isTermsAccepted,
  requireTermsAccepted,
  recordLegalAcceptance,
  verifyLegalSignature,
};
