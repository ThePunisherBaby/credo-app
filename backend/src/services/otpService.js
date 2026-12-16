const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { pool } = require('../db/pool');
const { JWT_SECRET } = require('../config');

const OTP_TTL_MINUTES = 10;
const OTP_COOLDOWN_SECONDS = 60;
const OTP_MAX_PER_EMAIL_HOUR = 6;
const OTP_MAX_PER_IP_HOUR = 20;
const OTP_MAX_ATTEMPTS = 5;

const VALID_PURPOSES = new Set([
  'register',
  'password_reset',
  'login_2fa',
  'account_deactivate',
  'account_delete',
]);

let otpPurposeSchemaReady = null;
function ensureOtpPurposeSchema() {
  if (!otpPurposeSchemaReady) {
    otpPurposeSchemaReady = pool
      .query(
        `ALTER TABLE email_otp_codes DROP CONSTRAINT IF EXISTS email_otp_codes_purpose_check;
         ALTER TABLE email_otp_codes ADD CONSTRAINT email_otp_codes_purpose_check
           CHECK (purpose IN ('register', 'password_reset', 'login_2fa', 'account_deactivate', 'account_delete'));`
      )
      .catch((err) => {
        otpPurposeSchemaReady = null;
        console.warn('[otpService/ensureOtpPurposeSchema]', err.message);
      });
  }
  return otpPurposeSchemaReady;
}
ensureOtpPurposeSchema();

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function hashOtpCode(email, purpose, code) {
  return crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`credo-otp-v1:${normalizeEmail(email)}|${purpose}|${String(code || '').trim()}`)
    .digest('hex');
}

function createOtpError(status, code, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

async function issueOtp({ email, purpose, ip = '', userAgent = '' }) {
  await ensureOtpPurposeSchema();
  const cleanEmail = normalizeEmail(email);
  if (!VALID_PURPOSES.has(purpose)) {
    throw createOtpError(400, 'INVALID_OTP_PURPOSE', 'Propósito de código no válido.');
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw createOtpError(400, 'INVALID_EMAIL', 'Ingresa un correo electrónico válido.');
  }

  // Enforce 60s resend cooldown per email + purpose
  const latestRes = await pool.query(
    `SELECT EXTRACT(EPOCH FROM (NOW() - created_at))::int AS age_sec
       FROM email_otp_codes
      WHERE LOWER(email) = $1 AND purpose = $2
      ORDER BY created_at DESC
      LIMIT 1`,
    [cleanEmail, purpose]
  );
  if (latestRes.rows[0] && latestRes.rows[0].age_sec < OTP_COOLDOWN_SECONDS) {
    const wait = Math.max(1, OTP_COOLDOWN_SECONDS - latestRes.rows[0].age_sec);
    throw createOtpError(
      429,
      'OTP_COOLDOWN',
      `Espera ${wait} segundos antes de solicitar otro código.`,
      { cooldown_seconds: wait }
    );
  }

  // Enforce hourly anti-abuse caps per email & per IP
  const [emailCntRes, ipCntRes] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS cnt FROM email_otp_codes
        WHERE LOWER(email) = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
      [cleanEmail]
    ),
    ip
      ? pool.query(
          `SELECT COUNT(*)::int AS cnt FROM email_otp_codes
            WHERE ip_address = $1 AND created_at > NOW() - INTERVAL '1 hour'`,
          [String(ip).slice(0, 64)]
        )
      : Promise.resolve({ rows: [{ cnt: 0 }] }),
  ]);

  if ((emailCntRes.rows[0]?.cnt || 0) >= OTP_MAX_PER_EMAIL_HOUR) {
    throw createOtpError(
      429,
      'OTP_RATE_EMAIL',
      'Has solicitado demasiados códigos para este correo. Intenta de nuevo en una hora.'
    );
  }
  if ((ipCntRes.rows[0]?.cnt || 0) >= OTP_MAX_PER_IP_HOUR) {
    throw createOtpError(
      429,
      'OTP_RATE_IP',
      'Demasiadas solicitudes seguidas desde tu red. Espera unos minutos e inténtalo nuevamente.'
    );
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashOtpCode(cleanEmail, purpose, code);

  // Invalidate previous unconsumed codes for this email & purpose
  await pool.query(
    `UPDATE email_otp_codes
        SET consumed_at = NOW()
      WHERE LOWER(email) = $1 AND purpose = $2 AND consumed_at IS NULL`,
    [cleanEmail, purpose]
  );

  const insRes = await pool.query(
    `INSERT INTO email_otp_codes (
       email, purpose, code_hash, max_attempts, ip_address, user_agent, expires_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, NOW() + ($7 || ' minutes')::interval
     )
     RETURNING id, expires_at`,
    [
      cleanEmail,
      purpose,
      codeHash,
      OTP_MAX_ATTEMPTS,
      String(ip || '').slice(0, 64),
      String(userAgent || '').slice(0, 220),
      String(OTP_TTL_MINUTES),
    ]
  );

  return {
    id: insRes.rows[0].id,
    code,
    expiresAt: insRes.rows[0].expires_at,
    cooldownSeconds: OTP_COOLDOWN_SECONDS,
    expiresMinutes: OTP_TTL_MINUTES,
  };
}

function signEmailProofToken({ email, purpose, otpId }) {
  return jwt.sign(
    {
      kind: 'email_otp_proof',
      email: normalizeEmail(email),
      purpose,
      otpId: Number(otpId),
    },
    JWT_SECRET,
    { expiresIn: '20m' }
  );
}

async function verifyOtp({ email, purpose, code, consume = false }) {
  await ensureOtpPurposeSchema();
  const cleanEmail = normalizeEmail(email);
  const cleanCode = String(code || '').replace(/\D/g, '');
  if (!VALID_PURPOSES.has(purpose)) {
    throw createOtpError(400, 'INVALID_OTP_PURPOSE', 'Propósito de código no válido.');
  }
  if (!cleanEmail || cleanCode.length !== 6) {
    throw createOtpError(400, 'INVALID_OTP_FORMAT', 'Ingresa el código completo de 6 dígitos.');
  }

  const { rows } = await pool.query(
    `SELECT *
       FROM email_otp_codes
      WHERE LOWER(email) = $1
        AND purpose = $2
        AND consumed_at IS NULL
        AND expires_at > NOW()
      ORDER BY created_at DESC
      LIMIT 1`,
    [cleanEmail, purpose]
  );

  const row = rows[0];
  if (!row) {
    throw createOtpError(
      400,
      'OTP_EXPIRED',
      'El código expiró o no es válido. Solicita uno nuevo.'
    );
  }
  if (Number(row.attempts) >= Number(row.max_attempts || OTP_MAX_ATTEMPTS)) {
    await pool.query(`UPDATE email_otp_codes SET consumed_at = NOW() WHERE id = $1`, [row.id]);
    throw createOtpError(
      429,
      'OTP_LOCKED',
      'Superaste el máximo de intentos para este código. Solicita un código nuevo.'
    );
  }

  const expectedHex = String(row.code_hash || '');
  const actualHex = hashOtpCode(cleanEmail, purpose, cleanCode);
  const bufA = Buffer.from(expectedHex, 'hex');
  const bufB = Buffer.from(actualHex, 'hex');
  const matched = bufA.length > 0 && bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);

  if (!matched) {
    const nextAttempts = Number(row.attempts) + 1;
    const remaining = Math.max(0, Number(row.max_attempts || OTP_MAX_ATTEMPTS) - nextAttempts);
    await pool.query(
      `UPDATE email_otp_codes
          SET attempts = $2,
              consumed_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE consumed_at END
        WHERE id = $1`,
      [row.id, nextAttempts]
    );
    throw createOtpError(
      400,
      'OTP_MISMATCH',
      remaining > 0
        ? `Código incorrecto. Te ${remaining === 1 ? 'queda 1 intento' : `quedan ${remaining} intentos`}.`
        : 'Código incorrecto. Agotaste los intentos; solicita un código nuevo.',
      { remaining_attempts: remaining }
    );
  }

  await pool.query(
    `UPDATE email_otp_codes
        SET verified_at = COALESCE(verified_at, NOW()),
            consumed_at = CASE WHEN $2 THEN NOW() ELSE consumed_at END
      WHERE id = $1`,
    [row.id, Boolean(consume)]
  );

  const proofToken = signEmailProofToken({ email: cleanEmail, purpose, otpId: row.id });
  return {
    ok: true,
    otpId: row.id,
    email: cleanEmail,
    proofToken,
  };
}

async function verifyEmailProofToken(token, expectedEmail, expectedPurpose) {
  if (!token) return { ok: false, reason: 'missing' };
  try {
    const payload = jwt.verify(String(token), JWT_SECRET);
    if (payload.kind !== 'email_otp_proof') return { ok: false, reason: 'kind' };
    if (payload.purpose !== expectedPurpose) return { ok: false, reason: 'purpose' };
    if (normalizeEmail(payload.email) !== normalizeEmail(expectedEmail)) {
      return { ok: false, reason: 'email_mismatch' };
    }
    const { rows } = await pool.query(
      `SELECT id, verified_at, consumed_at
         FROM email_otp_codes
        WHERE id = $1 AND LOWER(email) = $2 AND purpose = $3
        LIMIT 1`,
      [Number(payload.otpId), normalizeEmail(expectedEmail), expectedPurpose]
    );
    const row = rows[0];
    if (!row || !row.verified_at || row.consumed_at) {
      return { ok: false, reason: 'already_used_or_missing' };
    }
    return { ok: true, otpId: row.id, email: normalizeEmail(expectedEmail) };
  } catch {
    return { ok: false, reason: 'invalid_or_expired' };
  }
}

async function consumeEmailProof(otpId) {
  if (!otpId) return;
  await pool.query(
    `UPDATE email_otp_codes SET consumed_at = COALESCE(consumed_at, NOW()) WHERE id = $1`,
    [Number(otpId)]
  );
}

module.exports = {
  OTP_TTL_MINUTES,
  OTP_COOLDOWN_SECONDS,
  ensureOtpPurposeSchema,
  issueOtp,
  verifyOtp,
  verifyEmailProofToken,
  consumeEmailProof,
};
