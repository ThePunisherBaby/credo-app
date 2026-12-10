const { pool } = require('../db/pool');
const { getClientIp } = require('./systemState');

const CURRENT_TERMS_VERSION = '2026-12-09.v1';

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
    await pool.query(
      `INSERT INTO legal_acceptances (user_id, email, action_type, terms_version, ip_address, user_agent, metadata_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [
        userId ? Number(userId) : null,
        String(email || '').trim().toLowerCase().slice(0, 180),
        String(actionType || 'general').slice(0, 60),
        ver,
        ip,
        ua,
        JSON.stringify(metadata || {}),
      ]
    );
  } catch (err) {
    console.warn('[legalConsent] audit insert failed:', err.message);
  }
}

module.exports = {
  CURRENT_TERMS_VERSION,
  isTermsAccepted,
  requireTermsAccepted,
  recordLegalAcceptance,
};
