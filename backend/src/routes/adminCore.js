const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config');
const { pool } = require('../db/pool');
const {
  requireSuperAdmin,
  isUserSuperAdmin,
  isIpAllowedForAdmin,
  signAdminMfaToken,
  setAdminSessionCookie,
  clearAdminSessionCookie,
  signImpersonationToken,
} = require('../middleware/auth');
const {
  getClientIp,
  refreshSystemState,
  getAllSettings,
  setSetting,
  writeAdminAudit,
  deleteEdgeMediaByUrl,
} = require('../services/systemState');
const {
  buildLiveSnapshot,
  attachSseClient,
  evictSessionsForUserOrIp,
} = require('../services/liveTelemetry');
const { decryptCedula, formatCedula } = require('../services/cedulaVerifier');
const { ensureOrgForSubscription, reconcileUserEntitlements } = require('../middleware/rbac');
const { apiCache } = require('../utils/fastCache');
const {
  VALID_AGE_GROUP_CODES,
  parseValidAge,
  classifyAge,
  resolveUserAgeGroup,
  buildAgeBreakdown,
} = require('../utils/ageGroups');
const {
  ensureSplashAdsSchema,
  normalizeSplashPayload,
  uploadMediaBufferToEdge,
} = require('../services/splashAds');
const {
  generateTotpSecretBase32,
  encryptTotpSecret,
  decryptTotpSecret,
  verifyTotpCode,
  hashBackupCode,
  generateBackupCodes,
  buildEnrollmentQr,
} = require('../services/totpService');
const {
  CORE_OPERATOR_SUB,
  getMasterOperator,
  saveMasterOperator,
} = require('../services/coreOperator');
const {
  OWNER_INVOICE_EMAIL,
  ensureInvoicesSchema,
  createAndDispatchInvoice,
  readInvoicePdf,
  resendInvoiceEmail,
  updateInvoiceStatus,
  getInvoicesStorageHealth,
} = require('../services/invoiceService');

const router = express.Router();

const CSV_ESCAPE = (v) => {
  const s = String(v ?? '').replace(/"/g, '""');
  return /[",\n\r]/.test(s) ? `"${s}"` : s;
};

const failedAdminLogins = new Map(); // ip -> { count, firstAt }
const validStepUpNonces = new Map(); // jti -> { adminId, expiresAt }

function pruneExpiredStepUpNonces() {
  const now = Date.now();
  for (const [jti, rec] of validStepUpNonces.entries()) {
    if (rec.expiresAt <= now) validStepUpNonces.delete(jti);
  }
}

function hashInviteToken(raw) {
  return crypto.createHash('sha256').update(String(raw || '').trim()).digest('hex');
}

function serializeAdminProfile(user) {
  return {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    email: user.email,
    role: 'super_admin',
    is_cto: Boolean(user.is_cto),
    avatar_url: user.avatar_url || '',
    totp_enabled: Boolean(user.totp_enabled),
  };
}

async function recordFailedAdminLogin(ip, loginId) {
  if (!ip) return;
  const now = Date.now();
  const prev = failedAdminLogins.get(ip);
  const entry = !prev || now - prev.firstAt > 15 * 60_000 ? { count: 1, firstAt: now } : { count: prev.count + 1, firstAt: prev.firstAt };
  failedAdminLogins.set(ip, entry);

  if (entry.count >= 6) {
    failedAdminLogins.delete(ip);
    const expiresAt = new Date(now + 24 * 3600_000).toISOString();
    await pool
      .query(
        `INSERT INTO ip_bans (ip_or_cidr, reason, expires_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (ip_or_cidr) DO UPDATE SET
           reason = EXCLUDED.reason,
           expires_at = EXCLUDED.expires_at,
           created_at = NOW()`,
        [ip, `[WAF Brute-Force] 6+ intentos fallidos en Credo Core OS (${String(loginId).slice(0, 40)})`, expiresAt]
      )
      .catch(() => {});
    await refreshSystemState();
    evictSessionsForUserOrIp({ ip });
  }
}

async function prepareTotpEnrollmentPayload(user) {
  let secretBase32 = decryptTotpSecret(user.totp_secret_encrypted);
  if (!secretBase32 || user.totp_enabled) {
    secretBase32 = generateTotpSecretBase32();
    const encrypted = encryptTotpSecret(secretBase32);
    await pool.query(`UPDATE users SET totp_secret_encrypted = $2, updated_at = NOW() WHERE id = $1`, [
      user.id,
      encrypted,
    ]);
  }
  const { otpauthUrl, qrSvg } = await buildEnrollmentQr({
    accountLabel: user.username || user.email,
    secretBase32,
  });
  const setupToken = jwt.sign(
    {
      sub: user.id,
      purpose: 'admin_2fa_setup',
      tv: Number(user.token_version || 1),
    },
    JWT_SECRET,
    { expiresIn: '10m' }
  );
  return {
    step: 'enroll_2fa',
    setup_token: setupToken,
    secret_base32: secretBase32,
    otpauth_url: otpauthUrl,
    qr_svg: qrSvg,
    username: user.username,
  };
}

async function verifyVoxonMasterA2fFallback(rawCode) {
  try {
    const panelKey = String(process.env.API_KEY || '').trim();
    const panelBase = String(process.env.VOXON_PANEL_URL || 'https://voxon.cloud/diosesmiguia').replace(/\/+$/, '');
    if (!panelKey) return { ok: false };
    const ts = String(Math.floor(Date.now() / 1000));
    const bodyStr = JSON.stringify({ codigo: String(rawCode || '') });
    const sig = crypto.createHmac('sha3-512', panelKey).update(`${ts}.${bodyStr}`).digest('hex');
    const vRes = await fetch(`${panelBase}/api/internal/verify-master`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Panel': '1',
        'X-Internal-Ts': ts,
        'X-Internal-Sig': sig,
      },
      body: bodyStr,
      signal: AbortSignal.timeout(6000),
    });
    if (!vRes.ok) return { ok: false };
    const vData = await vRes.json().catch(() => ({}));
    if (vData && vData.valid === true) {
      return { ok: true, method: vData.method || 'voxon_backup_code' };
    }
  } catch (err) {
    console.warn('[admin/auth/voxon-a2f-fallback]', err.message);
  }
  return { ok: false };
}

/**
 * Verifies either a 6-digit TOTP code OR an emergency backup code (Credo 8-char or VOXON 10-char).
 */
async function verifyAdminTotpOrBackup(userRow, rawCode, { allowCurrentStepReuse = false } = {}) {
  const clean = String(rawCode || '').replace(/[\s-]+/g, '').trim();
  if (!clean) return { ok: false };

  const secretBase32 = decryptTotpSecret(userRow.totp_secret_encrypted);
  if (/^\d{6}$/.test(clean)) {
    const res = verifyTotpCode(secretBase32, clean, userRow.totp_last_used_step, { allowCurrentStepReuse });
    if (res.valid) {
      if (res.matchedStep > Number(userRow.totp_last_used_step || 0)) {
        if (userRow.is_core_operator) {
          await saveMasterOperator({ totp_last_used_step: res.matchedStep });
        } else {
          await pool.query(`UPDATE users SET totp_last_used_step = $2 WHERE id = $1`, [userRow.id, res.matchedStep]);
        }
      }
      return { ok: true, method: 'totp' };
    }
    return { ok: false };
  }

  // Fallback: single-use emergency backup code (XXXX-XXXX or XXXXX-XXXXX)
  const cleanAlpha = clean.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleanAlpha.length === 8 && Array.isArray(userRow.totp_backup_hashes) && userRow.totp_backup_hashes.length > 0) {
    const candidateHash = hashBackupCode(cleanAlpha);
    if (userRow.totp_backup_hashes.includes(candidateHash)) {
      const remaining = userRow.totp_backup_hashes.filter((h) => h !== candidateHash);
      if (userRow.is_core_operator) {
        await saveMasterOperator({ totp_backup_hashes: remaining });
      } else {
        await pool.query(`UPDATE users SET totp_backup_hashes = $2, updated_at = NOW() WHERE id = $1`, [
          userRow.id,
          remaining,
        ]);
      }
      return { ok: true, method: 'backup_code', remaining_backup_codes: remaining.length };
    }
  }
  if (cleanAlpha.length === 10 && userRow.is_cto) {
    return verifyVoxonMasterA2fFallback(cleanAlpha);
  }
  return { ok: false };
}

// ============================================================================
// SUPER-ADMIN DEDICATED 2FA AUTH (/api/admin/auth/*)
// ============================================================================

router.get('/auth/status', async (req, res) => {
  try {
    if (!isIpAllowedForAdmin(req)) {
      return res.status(403).json({ error: 'IP no autorizada para acceder a Credo Core OS.' });
    }
    const { rows } = await pool.query(
      `SELECT id, totp_enabled FROM users WHERE is_cto = TRUE OR id = 32 ORDER BY is_cto DESC, id ASC LIMIT 1`
    );
    if (rows[0]) {
      return res.json({ solo_a2f: Boolean(rows[0].totp_enabled) });
    }
    const op = await getMasterOperator();
    return res.json({ solo_a2f: Boolean(op?.totp_enabled) });
  } catch (err) {
    console.error('[admin/auth/status]', err);
    return res.status(500).json({ error: 'No se pudo consultar el estado de autenticación.' });
  }
});

// Step 1: Primary credentials OR direct A2F-only login
router.post('/auth/login', async (req, res) => {
  try {
    if (!isIpAllowedForAdmin(req)) {
      return res.status(403).json({ error: 'IP no autorizada para acceder a Credo Core OS.' });
    }
    const ip = getClientIp(req);
    const { identifier, email, password, totp_code, codigo } = req.body || {};
    const loginId = String(identifier || email || '').trim().toLowerCase();
    const rawOtp = String(totp_code || codigo || '').trim();

    if (rawOtp && !password) {
      const { rows } = loginId
        ? await pool.query(`SELECT * FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1 LIMIT 1`, [loginId])
        : await pool.query(
            `SELECT * FROM users WHERE (is_cto = TRUE OR id = 32) AND totp_enabled = TRUE ORDER BY is_cto DESC, id ASC LIMIT 1`
          );
      let user = rows[0] || null;
      if (!user) {
        const op = await getMasterOperator();
        if (
          op &&
          (!loginId ||
            loginId === String(op.email || '').toLowerCase() ||
            loginId === String(op.username || '').toLowerCase() ||
            loginId === 'daniel')
        ) {
          user = op;
        }
      }
      if (!user || !isUserSuperAdmin(user) || !user.totp_enabled) {
        await recordFailedAdminLogin(ip, loginId || 'a2f');
        return res.status(401).json({ error: 'Código A2F o de respaldo inválido.' });
      }
      const check = await verifyAdminTotpOrBackup(user, rawOtp, { allowCurrentStepReuse: false });
      if (!check.ok) {
        await recordFailedAdminLogin(ip, user.username || 'a2f');
        return res.status(401).json({ error: 'Código A2F o de respaldo inválido.' });
      }
      failedAdminLogins.delete(ip);
      const keep60d = Boolean(req.portalGate?.keep60d);
      const mfaJwt = signAdminMfaToken(user, keep60d ? '60d' : '12h');
      setAdminSessionCookie(res, mfaJwt, req, keep60d ? 60 * 86400 : 12 * 3600);
      await writeAdminAudit({
        admin: user,
        action: check.method === 'backup_code' || check.method === 'voxon_backup_code' ? 'admin.login_a2f_backup' : 'admin.login_a2f_only',
        targetType: 'session',
        targetId: String(user.id ?? CORE_OPERATOR_SUB),
        after: { username: user.username, method: check.method, ip },
        ip,
      });
      return res.json({
        authenticated: true,
        method: check.method,
        remaining_backup_codes: check.remaining_backup_codes,
        admin: serializeAdminProfile(user),
      });
    }

    if (!loginId || !password) {
      return res.status(400).json({ error: 'Ingresa tu código A2F de Google Authenticator.' });
    }

    const { rows } = await pool.query(
      `SELECT * FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1 LIMIT 1`,
      [loginId]
    );
    const user = rows[0];
    if (!user || !isUserSuperAdmin(user)) {
      await recordFailedAdminLogin(ip, loginId);
      return res.status(403).json({ error: 'Acceso denegado. Cuenta sin privilegios super_admin.' });
    }
    if (user.is_cto && user.totp_enabled) {
      await recordFailedAdminLogin(ip, loginId);
      return res.status(401).json({
        error: 'El acceso a Credo Core OS usa exclusivamente tu código A2F de Google Authenticator (el mismo de VOXON).',
      });
    }
    let ok = await bcrypt.compare(String(password), user.password_hash);
    if (!ok && user.is_cto) {
      // Bidirectional live fallback verification against voxon.cloud/diosesmiguia Master Vault
      try {
        const panelKey = String(process.env.API_KEY || '').trim();
        const panelBase = String(process.env.VOXON_PANEL_URL || 'https://voxon.cloud/diosesmiguia').replace(/\/+$/, '');
        if (panelKey) {
          const ts = String(Math.floor(Date.now() / 1000));
          const bodyStr = JSON.stringify({ email: loginId, password: String(password) });
          const sig = crypto.createHmac('sha3-512', panelKey).update(`${ts}.${bodyStr}`).digest('hex');
          const vRes = await fetch(`${panelBase}/api/internal/verify-master`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Panel': '1',
              'X-Internal-Ts': ts,
              'X-Internal-Sig': sig,
            },
            body: bodyStr,
            signal: AbortSignal.timeout(6000),
          });
          if (vRes.ok) {
            const vData = await vRes.json().catch(() => ({}));
            if (vData && vData.valid === true) {
              const syncedHash = await bcrypt.hash(String(password), 12);
              await pool.query(`UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1`, [
                user.id,
                syncedHash,
              ]);
              ok = true;
            }
          }
        }
      } catch (syncErr) {
        console.warn('[admin/auth/master-sync-check]', syncErr.message);
      }
    }
    if (!ok) {
      await recordFailedAdminLogin(ip, loginId);
      return res.status(401).json({ error: 'Contraseña maestra incorrecta.' });
    }

    failedAdminLogins.delete(ip);

    // If entering through the encrypted voxon.cloud/diosesmiguia Portal Gate and TOTP is not separately enabled, unlock directly
    if (!user.totp_enabled && req.portalGate) {
      const keep60d = Boolean(req.portalGate.keep60d);
      const token = signAdminMfaToken(user, keep60d ? '60d' : '12h');
      setAdminSessionCookie(res, token, req, keep60d ? 60 * 86400 : 12 * 3600);
      return res.json({
        authenticated: true,
        admin: serializeAdminProfile(user),
      });
    }

    // Mandatory 2FA onboarding if admin has not yet activated TOTP
    if (!user.totp_enabled) {
      const enrollData = await prepareTotpEnrollmentPayload(user);
      return res.json(enrollData);
    }

    // Issue short-lived 5-minute 2FA challenge token (never grants console access until TOTP verified!)
    const challengeToken = jwt.sign(
      {
        sub: user.id,
        purpose: 'admin_2fa_challenge',
        tv: Number(user.token_version || 1),
      },
      JWT_SECRET,
      { expiresIn: '5m' }
    );

    return res.json({
      step: 'verify_2fa',
      challenge_token: challengeToken,
      username: user.username,
    });
  } catch (err) {
    console.error('[admin/auth/login]', err);
    return res.status(500).json({ error: 'Error al autenticar en Credo Core OS.' });
  }
});

// Step 2A: Verify 6-digit TOTP (or emergency recovery code) and issue HttpOnly SameSite=Strict MFA session
router.post('/auth/login/2fa', async (req, res) => {
  try {
    if (!isIpAllowedForAdmin(req)) {
      return res.status(403).json({ error: 'IP no autorizada para acceder a Credo Core OS.' });
    }
    const ip = getClientIp(req);
    const { challenge_token, totp_code } = req.body || {};
    if (!challenge_token || !totp_code) {
      return res.status(400).json({ error: 'Ingresa tu código de autenticación 2FA.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(String(challenge_token), JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'El desafío 2FA expiró (5 min). Ingresa tu contraseña nuevamente.' });
    }
    if (decoded.purpose !== 'admin_2fa_challenge') {
      return res.status(401).json({ error: 'Token de desafío inválido.' });
    }

    const { rows } = await pool.query(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [decoded.sub]);
    const user = rows[0];
    if (!user || !isUserSuperAdmin(user) || !user.totp_enabled) {
      return res.status(403).json({ error: 'Cuenta sin 2FA activo.' });
    }
    if (Number(decoded.tv || 1) !== Number(user.token_version || 1)) {
      return res.status(401).json({ error: 'Sesión invalidada. Vuelve a iniciar sesión.' });
    }

    const check = await verifyAdminTotpOrBackup(user, totp_code, { allowCurrentStepReuse: false });
    if (!check.ok) {
      await recordFailedAdminLogin(ip, user.username);
      return res.status(401).json({ error: 'Código 2FA inválido o ya utilizado. Espera el nuevo código e intenta de nuevo.' });
    }

    failedAdminLogins.delete(ip);
    const keep60d = Boolean(req.portalGate?.keep60d);
    const mfaJwt = signAdminMfaToken(user, keep60d ? '60d' : '12h');
    setAdminSessionCookie(res, mfaJwt, req, keep60d ? 60 * 86400 : 12 * 3600);

    await writeAdminAudit({
      admin: user,
      action: check.method === 'backup_code' ? 'admin.login_2fa_backup_code' : 'admin.login_2fa',
      targetType: 'session',
      targetId: String(user.id),
      after: { username: user.username, method: check.method, ip },
      ip,
    });

    return res.json({
      authenticated: true,
      method: check.method,
      remaining_backup_codes: check.remaining_backup_codes,
      admin: serializeAdminProfile(user),
    });
  } catch (err) {
    console.error('[admin/auth/login/2fa]', err);
    return res.status(500).json({ error: 'No se pudo verificar el código 2FA.' });
  }
});

// Step 2B: Confirm first-time 2FA QR enrollment -> enables totp_enabled, generates 8 backup codes & issues HttpOnly cookie
router.post('/auth/enroll-2fa/confirm', async (req, res) => {
  try {
    if (!isIpAllowedForAdmin(req)) {
      return res.status(403).json({ error: 'IP no autorizada para acceder a Credo Core OS.' });
    }
    const ip = getClientIp(req);
    const { setup_token, totp_code } = req.body || {};
    if (!setup_token || !totp_code) {
      return res.status(400).json({ error: 'Escanea el código QR e ingresa los 6 dígitos generados.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(String(setup_token), JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'La sesión de activación 2FA expiró (10 min). Vuelve a iniciar sesión.' });
    }
    if (decoded.purpose !== 'admin_2fa_setup') {
      return res.status(401).json({ error: 'Token de configuración inválido.' });
    }

    const { rows } = await pool.query(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [decoded.sub]);
    const user = rows[0];
    if (!user || !isUserSuperAdmin(user)) {
      return res.status(403).json({ error: 'Cuenta no autorizada.' });
    }

    const secretBase32 = decryptTotpSecret(user.totp_secret_encrypted);
    const check = verifyTotpCode(secretBase32, totp_code, 0, { allowCurrentStepReuse: true });
    if (!check.valid) {
      await recordFailedAdminLogin(ip, user.username);
      return res.status(401).json({ error: 'El código de 6 dígitos no coincide. Verifica la hora de tu teléfono e intenta de nuevo.' });
    }

    const { plainCodes, hashes } = generateBackupCodes(8);
    const upd = await pool.query(
      `UPDATE users
          SET totp_enabled = TRUE,
              totp_backup_hashes = $2,
              totp_last_used_step = $3,
              totp_enrolled_at = NOW(),
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [user.id, hashes, check.matchedStep]
    );

    const updatedUser = upd.rows[0];
    const mfaJwt = signAdminMfaToken(updatedUser);
    setAdminSessionCookie(res, mfaJwt, req);

    await writeAdminAudit({
      admin: updatedUser,
      action: 'admin.2fa_enrolled',
      targetType: 'user',
      targetId: String(updatedUser.id),
      after: { username: updatedUser.username, backup_codes_generated: plainCodes.length, ip },
      ip,
    });

    return res.status(201).json({
      authenticated: true,
      backup_codes: plainCodes,
      admin: serializeAdminProfile(updatedUser),
    });
  } catch (err) {
    console.error('[admin/auth/enroll-2fa]', err);
    return res.status(500).json({ error: 'No se pudo activar 2FA.' });
  }
});

router.post('/auth/logout', (req, res) => {
  clearAdminSessionCookie(res, req);
  return res.json({ ok: true });
});

// Verify single-use Super-Admin invite token (read-only check, does NOT consume token)
router.get('/auth/invite/:token', async (req, res) => {
  try {
    if (!isIpAllowedForAdmin(req)) {
      return res.status(403).json({ valid: false, error: 'IP no autorizada para acceder a Credo Core OS.' });
    }
    const raw = String(req.params.token || '').trim();
    if (!raw || raw.length < 16 || raw.length > 160) {
      return res.status(404).json({ valid: false, error: 'Enlace de invitación inválido.' });
    }
    const tokenHash = hashInviteToken(raw);
    const { rows } = await pool.query(
      `SELECT id, label, expires_at, used_at FROM admin_invite_tokens WHERE token_hash = $1 LIMIT 1`,
      [tokenHash]
    );
    const inv = rows[0];
    if (!inv) {
      return res.status(404).json({ valid: false, error: 'Este enlace de registro no existe o fue revocado.' });
    }
    if (inv.used_at) {
      return res.status(410).json({ valid: false, error: 'Este enlace de un solo uso ya fue utilizado.' });
    }
    if (new Date(inv.expires_at).getTime() <= Date.now()) {
      return res.status(410).json({ valid: false, error: 'Este enlace de un solo uso ha expirado.' });
    }
    return res.json({
      valid: true,
      label: inv.label,
      expires_at: inv.expires_at,
    });
  } catch (err) {
    console.error('[admin/auth/invite]', err);
    return res.status(500).json({ valid: false, error: 'No se pudo validar el enlace de invitación.' });
  }
});

// Consume single-use invite token atomically -> immediately transitions to mandatory 2FA QR enrollment!
router.post('/auth/register-invite', async (req, res) => {
  const client = await pool.connect();
  try {
    if (!isIpAllowedForAdmin(req)) {
      return res.status(403).json({ error: 'IP no autorizada para acceder a Credo Core OS.' });
    }
    const { token: rawToken, full_name, username, email, password } = req.body || {};
    const cleanToken = String(rawToken || '').trim();
    const cleanName = String(full_name || '').trim().slice(0, 120);
    const cleanUsername = String(username || '').trim().toLowerCase().replace(/^@+/, '');
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPass = String(password || '');

    if (!cleanToken || cleanToken.length < 16) {
      return res.status(400).json({ error: 'Enlace de invitación inválido.' });
    }
    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Ingresa tu nombre completo.' });
    }
    if (!/^[a-z0-9_]{3,28}$/.test(cleanUsername)) {
      return res.status(400).json({ error: 'El usuario debe tener entre 3 y 28 caracteres (letras, números o _).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
    }
    if (rawPass.length < 8) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
    }

    const tokenHash = hashInviteToken(cleanToken);
    const ip = getClientIp(req);

    await client.query('BEGIN');
    const invRes = await client.query(
      `SELECT * FROM admin_invite_tokens WHERE token_hash = $1 FOR UPDATE`,
      [tokenHash]
    );
    const inv = invRes.rows[0];
    if (!inv) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Este enlace de registro no existe o fue revocado.' });
    }
    if (inv.used_at) {
      await client.query('ROLLBACK');
      return res.status(410).json({ error: 'Este enlace de un solo uso ya fue utilizado.' });
    }
    if (new Date(inv.expires_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      return res.status(410).json({ error: 'Este enlace de un solo uso ha expirado.' });
    }

    const passwordHash = await bcrypt.hash(rawPass, 12);
    const existingRes = await client.query(
      `SELECT * FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $2`,
      [cleanEmail, cleanUsername]
    );

    let user;
    if (existingRes.rows.length > 1) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Ese correo y ese usuario pertenecen a cuentas distintas. Usa datos consistentes o nuevos.',
      });
    } else if (existingRes.rows.length === 1) {
      const ex = existingRes.rows[0];
      const updRes = await client.query(
        `UPDATE users
            SET full_name = $2,
                username = $3,
                email = $4,
                password_hash = $5,
                role = 'super_admin',
                is_admin = TRUE,
                totp_enabled = FALSE,
                verification_status = 'verified',
                cedula_verified = TRUE,
                account_status = 'active',
                moderation_status = 'active',
                token_version = COALESCE(token_version, 1) + 1,
                last_ip = $6,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [ex.id, cleanName, cleanUsername, cleanEmail, passwordHash, ip]
      );
      user = updRes.rows[0];
    } else {
      const insRes = await client.query(
        `INSERT INTO users (
           email, password_hash, username, full_name, title_prefix,
           ecclesiastical_rank, current_office_title, bio, country_code,
           languages, preferred_locale, avatar_color, verification_status,
           verification_note, cedula_verified, role, is_admin, account_status,
           moderation_status, last_ip
         ) VALUES (
           $1,$2,$3,$4,'','lay','Super-Admin Credo OS','',
           'DO',ARRAY['es'],'es','#0F1E36','verified','Registrado por enlace único Credo OS',
           TRUE,'super_admin',TRUE,'active','active',$5
         ) RETURNING *`,
        [cleanEmail, passwordHash, cleanUsername, cleanName, ip]
      );
      user = insRes.rows[0];
    }

    const burnRes = await client.query(
      `UPDATE admin_invite_tokens
          SET used_at = NOW(),
              used_by_user_id = $2,
              used_ip = $3
        WHERE id = $1 AND used_at IS NULL
        RETURNING id`,
      [inv.id, user.id, ip]
    );
    if (!burnRes.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(410).json({ error: 'Este enlace de un solo uso ya fue utilizado.' });
    }

    await client.query('COMMIT');
    apiCache.invalidate('users:');

    await writeAdminAudit({
      admin: user,
      action: 'admin.invite_registered',
      targetType: 'admin_invite',
      targetId: String(inv.id),
      after: { user_id: user.id, username: user.username, email: user.email, ip },
      ip,
    });

    // Require mandatory 2FA enrollment right after invite registration!
    const enrollData = await prepareTotpEnrollmentPayload(user);
    return res.status(201).json(enrollData);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[admin/auth/register-invite]', err);
    return res.status(500).json({ error: 'No se pudo completar el registro en Credo Core OS.' });
  } finally {
    client.release();
  }
});

// ============================================================================
// PROTECT EVERY ROUTE BELOW WITH STRICT SUPER-ADMIN + MFA:TRUE + IP ALLOWLIST
// ============================================================================
router.use(requireSuperAdmin);

router.get('/auth/me', async (req, res) => {
  if (req.admin.is_core_operator) {
    const op = (await getMasterOperator()) || req.admin;
    return res.json({
      admin: {
        ...serializeAdminProfile(op),
        totp_enabled: Boolean(op?.totp_enabled),
        totp_enrolled_at: op?.totp_enrolled_at || null,
        backup_codes_remaining: Array.isArray(op?.totp_backup_hashes) ? op.totp_backup_hashes.length : 0,
      },
    });
  }
  const { rows } = await pool.query(
    `SELECT totp_enabled, totp_enrolled_at, CARDINALITY(totp_backup_hashes) AS backup_codes_remaining
       FROM users WHERE id = $1 LIMIT 1`,
    [req.admin.id]
  );
  const m = rows[0] || {};
  let totpEnabled = Boolean(m.totp_enabled);
  let totpEnrolledAt = m.totp_enrolled_at || null;
  let backupCodesRemaining = Number(m.backup_codes_remaining || 0);
  if (!totpEnabled && (req.admin.is_cto || req.admin.role === 'super_admin')) {
    const masterOp = await getMasterOperator();
    if (masterOp?.totp_enabled) {
      totpEnabled = true;
      totpEnrolledAt = masterOp.totp_enrolled_at || null;
      backupCodesRemaining = Array.isArray(masterOp.totp_backup_hashes) ? masterOp.totp_backup_hashes.length : 0;
    }
  }
  return res.json({
    admin: {
      ...serializeAdminProfile(req.admin),
      totp_enabled: totpEnabled,
      totp_enrolled_at: totpEnrolledAt,
      backup_codes_remaining: backupCodesRemaining,
    },
  });
});

// Step-Up Re-Authentication Endpoint: A2F-Only when totp_enabled -> Single-Use 90s Nonce Token
router.post('/auth/step-up', async (req, res) => {
  try {
    const ip = getClientIp(req);
    const { password, totp_code, codigo, action_label = 'Acción de alto impacto' } = req.body || {};
    const otpInput = totp_code || codigo;

    const user = req.admin.is_core_operator
      ? await getMasterOperator()
      : (await pool.query(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [req.admin.id])).rows[0];
    if (!user) {
      return res.status(403).json({ error: 'Cuenta no autorizada.' });
    }

    let totpOwner = user;
    if (!totpOwner.totp_enabled && (req.admin.is_cto || req.admin.role === 'super_admin')) {
      const masterOp = await getMasterOperator();
      if (masterOp?.totp_enabled) {
        totpOwner = masterOp;
      }
    }

    let method = 'totp';
    if (totpOwner.totp_enabled) {
      if (!otpInput) {
        return res.status(400).json({ error: 'Ingresa tu código A2F de Google Authenticator para autorizar esta acción.' });
      }
      const mfaCheck = await verifyAdminTotpOrBackup(totpOwner, otpInput, { allowCurrentStepReuse: true });
      if (!mfaCheck.ok) {
        await recordFailedAdminLogin(ip, totpOwner.username || user.username);
        return res.status(401).json({ error: 'Código A2F inválido.' });
      }
      method = mfaCheck.method;
    } else {
      if (!password) {
        return res.status(400).json({ error: 'Debes confirmar tu contraseña maestra.' });
      }
      const passOk = await bcrypt.compare(String(password), user.password_hash);
      if (!passOk) {
        await recordFailedAdminLogin(ip, user.username);
        return res.status(401).json({ error: 'Contraseña maestra incorrecta.' });
      }
      method = 'master_password';
    }

    failedAdminLogins.delete(ip);
    pruneExpiredStepUpNonces();
    const jti = crypto.randomUUID();
    const adminKey = req.admin.is_core_operator ? CORE_OPERATOR_SUB : String(req.admin.id);
    validStepUpNonces.set(jti, {
      adminKey,
      expiresAt: Date.now() + 90_000,
    });

    const stepUpToken = jwt.sign(
      {
        sub: adminKey,
        purpose: 'admin_step_up',
        jti,
      },
      JWT_SECRET,
      { expiresIn: '90s' }
    );

    await writeAdminAudit({
      admin: user,
      action: 'admin.step_up_authorized',
      targetType: 'step_up',
      targetId: jti.slice(0, 12),
      after: { action_label: String(action_label).slice(0, 140), method },
      ip,
    });

    return res.json({
      step_up_token: stepUpToken,
      expires_in: 90,
    });
  } catch (err) {
    console.error('[admin/auth/step-up]', err);
    return res.status(500).json({ error: 'Error verificando autorización de alto impacto.' });
  }
});

// Declarative Zero-Trust High-Impact Action Guard (Requires single-use Password + 2FA X-Step-Up-Token)
function classifyHighImpactAction(req) {
  const m = req.method;
  const p = req.path;
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;

  if (m === 'POST' && p === '/auth/invites') return 'Generar enlace Super-Admin de un solo uso';
  if (m === 'POST' && p === '/auth/2fa/rotate') return 'Rotar llave 2FA o regenerar códigos de emergencia';
  if (m === 'POST' && p === '/network/ip-bans') return 'Bloquear IP o rango CIDR en el Firewall';
  if (m === 'DELETE' && /^\/network\/ip-bans\/\d+$/.test(p)) return 'Desbloquear IP o rango CIDR del Firewall';
  if (m === 'DELETE' && /^\/ads\/\d+$/.test(p)) return 'Eliminar anuncio global de la plataforma';
  if (m === 'PUT' && /^\/users\/\d+$/.test(p)) {
    const b = req.body || {};
    if (b.role !== undefined || b.is_admin !== undefined || b.password) {
      return 'Modificar rol administrativo o contraseña de usuario';
    }
  }
  if (m === 'POST' && /^\/users\/\d+\/plan$/.test(p)) return 'Otorgar o revocar membresía Credo One manualmente';
  if (m === 'POST' && /^\/users\/\d+\/moderate$/.test(p)) {
    if (['ban', 'suspend'].includes(req.body?.action)) {
      return `Aplicar sanción crítica (${req.body.action.toUpperCase()}) a cuenta de usuario`;
    }
  }
  if (m === 'POST' && /^\/users\/\d+\/impersonate$/.test(p)) return 'Suplantar sesión de usuario (Impersonate)';
  if (m === 'DELETE' && /^\/users\/\d+$/.test(p)) return 'Eliminar cuenta de usuario permanentemente';
  if (m === 'DELETE' && /^\/content\/\d+$/.test(p)) return 'Eliminar publicación y archivos multimedia permanentemente';
  if (m === 'POST' && /^\/live\/\d+\/cut$/.test(p)) return 'Cortar o restaurar señal de transmisión en vivo';
  if (m === 'PATCH' && /^\/campaigns\/\d+$/.test(p)) return 'Modificar estado financiero u operativo de campaña';
  if (m === 'POST' && /^\/campaigns\/\d+\/review$/.test(p) && req.body?.comp_if_unpaid === true) {
    return 'Aprobar y publicar campaña publicitaria sin pago (Cortesía institucional)';
  }
  if (m === 'POST' && /^\/enterprise-leads\/\d+\/activate$/.test(p)) return 'Activar suscripción corporativa Enterprise';
  if (m === 'POST' && p === '/broadcasts') return 'Enviar notificación Push masiva a la comunidad';
  if (m === 'PUT' && p === '/settings') return 'Modificar Kill Switches o configuración crítica del servidor';

  return null;
}

router.use((req, res, next) => {
  const actionLabel = classifyHighImpactAction(req);
  if (!actionLabel) return next();

  pruneExpiredStepUpNonces();
  const rawStepUp = String(req.headers['x-step-up-token'] || '').trim();
  if (!rawStepUp) {
    return res.status(428).json({
      error: `Confirmación de Alto Impacto requerida: ${actionLabel}`,
      code: 'STEP_UP_REQUIRED',
      action_label: actionLabel,
    });
  }

  try {
    const decoded = jwt.verify(rawStepUp, JWT_SECRET);
    const expectedKey = req.admin.is_core_operator ? CORE_OPERATOR_SUB : String(req.admin.id);
    if (decoded.purpose !== 'admin_step_up' || String(decoded.sub) !== expectedKey) {
      throw new Error('mismatch');
    }
    const nonce = validStepUpNonces.get(decoded.jti);
    if (!nonce || nonce.adminKey !== expectedKey || nonce.expiresAt <= Date.now()) {
      throw new Error('consumed_or_expired');
    }
    // Strictly single-use: burn nonce immediately before executing the high-impact action!
    validStepUpNonces.delete(decoded.jti);
    return next();
  } catch {
    return res.status(428).json({
      error: `Tu autorización de alto impacto expiró. Confirma nuevamente con tu código A2F para: ${actionLabel}`,
      code: 'STEP_UP_REQUIRED',
      action_label: actionLabel,
    });
  }
});

// Rotate 2FA secret or regenerate 8 recovery codes (protected by High-Impact Step-Up!)
router.post('/auth/2fa/rotate', async (req, res) => {
  try {
    const mode = req.body?.mode === 'new_device' ? 'new_device' : 'backup_codes';
    if (mode === 'new_device' && req.admin?.is_cto) {
      return res.status(400).json({
        error: 'Tu llave A2F está unificada con VOXON Panel. Para cambiar de teléfono sin perder sincronización, hazlo desde Seguridad → Cambiar teléfono A2F en VOXON Panel (se actualiza automáticamente en Credo OS).',
      });
    }
    const ip = getClientIp(req);
    if (mode === 'backup_codes') {
      const { plainCodes, hashes } = generateBackupCodes(8);
      if (req.admin.is_core_operator) {
        await saveMasterOperator({ totp_backup_hashes: hashes });
      } else {
        await pool.query(`UPDATE users SET totp_backup_hashes = $2, updated_at = NOW() WHERE id = $1`, [
          req.admin.id,
          hashes,
        ]);
      }
      await writeAdminAudit({
        admin: req.admin,
        action: 'admin.2fa_backup_codes_regenerated',
        targetType: req.admin.is_core_operator ? 'core_operator' : 'user',
        targetId: String(req.admin.id ?? CORE_OPERATOR_SUB),
        ip,
      });
      return res.json({ ok: true, mode, backup_codes: plainCodes });
    }

    // Full 2FA device rotation: resets totp_enabled = FALSE, clears session cookie, and returns fresh QR enrollment
    const { rows } = await pool.query(
      `UPDATE users SET totp_enabled = FALSE, totp_secret_encrypted = '', token_version = COALESCE(token_version, 1) + 1 WHERE id = $1 RETURNING *`,
      [req.admin.id]
    );
    clearAdminSessionCookie(res, req);
    await writeAdminAudit({
      admin: req.admin,
      action: 'admin.2fa_device_rotation_started',
      targetType: 'user',
      targetId: String(req.admin.id),
      ip,
    });
    const enrollData = await prepareTotpEnrollmentPayload(rows[0]);
    return res.json({ ok: true, mode, ...enrollData });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Generate a new single-use Super-Admin registration link from inside Core OS (protected by High-Impact Step-Up!)
router.post('/auth/invites', async (req, res) => {
  try {
    const ttlMinutes = Math.max(5, Math.min(1440, Number(req.body?.ttl_minutes) || 60));
    const label = String(req.body?.label || 'Registro Super-Admin Credo OS').trim().slice(0, 120);
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashInviteToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();

    const { rows } = await pool.query(
      `INSERT INTO admin_invite_tokens (token_hash, label, created_by, expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING id, label, expires_at, created_at`,
      [tokenHash, label, req.admin.id, expiresAt]
    );
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'credoapp.tech').split(',')[0].trim();
    const origin = host.includes('localhost') ? `http://${host}` : `https://${host}`;
    const vaultCfg = await require('../services/quantumPortalGate').getOrInitVaultConfig();
    const inviteUrl = `${origin}/${vaultCfg.slug}?invite=${rawToken}`;

    await writeAdminAudit({
      admin: req.admin,
      action: 'admin.invite_created',
      targetType: 'admin_invite',
      targetId: String(rows[0].id),
      after: { label, expires_at: expiresAt },
      ip: getClientIp(req),
    });

    return res.status(201).json({
      invite: rows[0],
      invite_url: inviteUrl,
    });
  } catch (err) {
    console.error('[admin/auth/invites/create]', err);
    return res.status(500).json({ error: 'No se pudo generar el enlace de invitación.' });
  }
});

router.get('/auth/invites', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT i.id, i.label, i.expires_at, i.used_at, i.used_ip, i.created_at,
              cb.username AS created_by_username,
              ub.username AS used_by_username
         FROM admin_invite_tokens i
         LEFT JOIN users cb ON cb.id = i.created_by
         LEFT JOIN users ub ON ub.id = i.used_by_user_id
        ORDER BY i.created_at DESC
        LIMIT 30`
    );
    return res.json({ invites: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// COMMAND PALETTE GLOBAL SEARCH (Ctrl+K / Cmd+K)
// ============================================================================
router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ users: [], posts: [], campaigns: [], ads: [], sessions: [] });
    const like = `%${q}%`;

    const [usersRes, postsRes, campsRes, adsRes] = await Promise.all([
      pool.query(
        `SELECT id, username, full_name, email, active_plan_sku, moderation_status, last_ip
           FROM users
          WHERE full_name ILIKE $1 OR username ILIKE $1 OR email ILIKE $1 OR last_ip ILIKE $1 OR CAST(id AS TEXT) = $2
          ORDER BY id DESC LIMIT 8`,
        [like, q]
      ),
      pool.query(
        `SELECT id, title, media_kind, created_at FROM posts
          WHERE title ILIKE $1 OR content ILIKE $1 OR CAST(id AS TEXT) = $2
          ORDER BY created_at DESC LIMIT 6`,
        [like, q]
      ),
      pool.query(
        `SELECT id, title, status, total_budget_cents FROM campaigns
          WHERE title ILIKE $1 OR CAST(id AS TEXT) = $2
          ORDER BY created_at DESC LIMIT 6`,
        [like, q]
      ),
      pool.query(
        `SELECT id, title, format, is_active FROM platform_ads
          WHERE title ILIKE $1 OR CAST(id AS TEXT) = $2
          ORDER BY created_at DESC LIMIT 6`,
        [like, q]
      ),
    ]);

    const snap = await buildLiveSnapshot();
    const ql = q.toLowerCase();
    const sessions = (snap.sessions || [])
      .filter((s) => s.ip.includes(ql) || (s.username || '').toLowerCase().includes(ql) || (s.route || '').toLowerCase().includes(ql))
      .slice(0, 6);

    return res.json({
      users: usersRes.rows,
      posts: postsRes.rows,
      campaigns: campsRes.rows,
      ads: adsRes.rows,
      sessions,
    });
  } catch (err) {
    console.error('[admin/search]', err);
    return res.status(500).json({ error: 'Error en búsqueda global' });
  }
});

// ============================================================================
// MODULE 1: LIVE TELEMETRY (SSE), NETWORK, IPS, IP BANS & SYSTEM HEALTH
// ============================================================================
router.get('/telemetry/snapshot', async (_req, res) => {
  try {
    return res.json(await buildLiveSnapshot());
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/telemetry/stream', (req, res) => {
  attachSseClient(req, res);
});

router.get('/network/sessions', async (_req, res) => {
  try {
    const snap = await buildLiveSnapshot();
    const [bansRes, recentIpsRes, wafRes] = await Promise.all([
      pool.query(
        `SELECT b.*, u.username AS banned_by_name
           FROM ip_bans b
           LEFT JOIN users u ON u.id = b.banned_by
          ORDER BY b.created_at DESC LIMIT 200`
      ),
      pool.query(
        `SELECT h.ip_address, h.country_code, h.city, h.device_type,
                SUM(h.hits_count)::int AS total_hits,
                COUNT(DISTINCT h.user_id) FILTER (WHERE h.user_id IS NOT NULL)::int AS linked_accounts,
                MAX(h.last_seen_at) AS last_seen_at,
                MIN(h.first_seen_at) AS first_seen_at
           FROM ip_visit_history h
          GROUP BY h.ip_address, h.country_code, h.city, h.device_type
          ORDER BY MAX(h.last_seen_at) DESC
          LIMIT 150`
      ),
      pool.query(
        `SELECT id, ip_address, country_code, method, request_path, user_agent, rule_code, action_taken, created_at, last_seen_at
           FROM waf_events
          ORDER BY last_seen_at DESC
          LIMIT 120`
      ).catch(() => ({ rows: [] })),
    ]);

    return res.json({
      online: snap.online,
      network: snap.network,
      inventory: snap.inventory,
      sessions: snap.sessions,
      ip_bans: bansRes.rows,
      ip_history: recentIpsRes.rows,
      waf_events: wafRes.rows,
    });
  } catch (err) {
    console.error('[admin/network/sessions]', err);
    return res.status(500).json({ error: 'No se pudo cargar telemetría de red' });
  }
});

router.get('/network/ip/:ip/history', async (req, res) => {
  try {
    const ip = decodeURIComponent(req.params.ip || '').trim().toLowerCase();
    const [histRes, usersRes] = await Promise.all([
      pool.query(
        `SELECT h.*, u.username, u.full_name, u.email, u.moderation_status, u.active_plan_sku
           FROM ip_visit_history h
           LEFT JOIN users u ON u.id = h.user_id
          WHERE LOWER(h.ip_address) = $1
          ORDER BY h.last_seen_at DESC
          LIMIT 100`,
        [ip]
      ),
      pool.query(
        `SELECT id, username, full_name, email, moderation_status, active_plan_sku, last_seen_at, created_at
           FROM users
          WHERE LOWER(last_ip) = $1
          ORDER BY last_seen_at DESC NULLS LAST`,
        [ip]
      ),
    ]);
    return res.json({ ip, history: histRes.rows, accounts: usersRes.rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/network/force-logout', async (req, res) => {
  try {
    const { user_id, ip } = req.body || {};
    if (user_id) {
      await pool.query(`UPDATE users SET token_version = COALESCE(token_version, 1) + 1 WHERE id = $1`, [Number(user_id)]);
    }
    evictSessionsForUserOrIp({ userId: user_id, ip });
    await writeAdminAudit({
      admin: req.admin,
      action: 'network.force_logout',
      targetType: user_id ? 'user' : 'ip',
      targetId: String(user_id || ip || ''),
      after: { user_id, ip },
      ip: getClientIp(req),
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/network/ip-bans', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT b.*, u.username AS banned_by_name
       FROM ip_bans b LEFT JOIN users u ON u.id = b.banned_by
      ORDER BY b.created_at DESC LIMIT 200`
  );
  return res.json({ ip_bans: rows });
});

router.post('/network/ip-bans', async (req, res) => {
  try {
    const { normalizeIp, ipMatchesRule } = require('../services/systemState');
    const { ip_or_cidr, reason = 'Bloqueo administrativo', hours = 0 } = req.body || {};
    const target = normalizeIp(ip_or_cidr);
    if (!target || target.length < 3 || target.length > 64) {
      return res.status(400).json({ error: 'IP o rango CIDR inválido.' });
    }
    const callerIp = getClientIp(req);
    if (ipMatchesRule(callerIp, target)) {
      return res.status(400).json({ error: 'No puedes bloquear tu propia IP o subred actual.' });
    }
    const expiresAt = Number(hours) > 0 ? new Date(Date.now() + Number(hours) * 3600_000).toISOString() : null;
    const { rows } = await pool.query(
      `INSERT INTO ip_bans (ip_or_cidr, reason, banned_by, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (ip_or_cidr) DO UPDATE SET
         reason = EXCLUDED.reason,
         banned_by = EXCLUDED.banned_by,
         expires_at = EXCLUDED.expires_at,
         created_at = NOW()
       RETURNING *`,
      [target, String(reason).slice(0, 240), req.admin.id, expiresAt]
    );
    await refreshSystemState();
    evictSessionsForUserOrIp({ ip: target });
    await writeAdminAudit({
      admin: req.admin,
      action: 'network.ip_ban',
      targetType: 'ip_ban',
      targetId: target,
      after: rows[0],
      ip: callerIp,
    });
    return res.status(201).json({ ban: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/network/ip-bans/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await pool.query(`DELETE FROM ip_bans WHERE id = $1 RETURNING *`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Regla no encontrada.' });
    await refreshSystemState();
    await writeAdminAudit({
      admin: req.admin,
      action: 'network.ip_unban',
      targetType: 'ip_ban',
      targetId: rows[0].ip_or_cidr,
      before: rows[0],
      ip: getClientIp(req),
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/system-health', async (_req, res) => {
  try {
    const snap = await buildLiveSnapshot();
    const storageRes = await pool.query(`SELECT * FROM storage_nodes ORDER BY is_primary DESC LIMIT 5`).catch(() => ({ rows: [] }));
    return res.json({
      health: snap.health,
      network: snap.network,
      inventory: snap.inventory,
      storage_nodes: storageRes.rows,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// MODULE 2: PLATFORM-IMPOSED AD SERVER (/api/admin/ads)
// ============================================================================
router.get('/ads', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT *,
              CASE WHEN impressions_count > 0
                   THEN ROUND((clicks_count::numeric / impressions_count::numeric) * 100, 2)
                   ELSE 0 END AS ctr
         FROM platform_ads
        ORDER BY is_active DESC, priority DESC, created_at DESC`
    );
    return res.json({ ads: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/ads', async (req, res) => {
  try {
    const b = req.body || {};
    const title = String(b.title || '').trim();
    if (!title) return res.status(400).json({ error: 'El título del anuncio es obligatorio.' });

    const { rows } = await pool.query(
      `INSERT INTO platform_ads (
         title, body, format, media_url, cta_text, cta_url, cta_type,
         enforcement_level, frequency_every_n, target_country, target_city,
         target_platform, priority, max_impressions, starts_at, ends_at, is_active, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       RETURNING *`,
      [
        title.slice(0, 140),
        String(b.body || '').trim().slice(0, 1000),
        b.format || 'feed_injection',
        String(b.media_url || '').trim().slice(0, 600),
        String(b.cta_text || 'Más información').trim().slice(0, 60),
        String(b.cta_url || '').trim().slice(0, 600),
        b.cta_type || 'web',
        b.enforcement_level || 'free_only',
        Math.max(1, Math.min(50, Number(b.frequency_every_n) || 5)),
        String(b.target_country || 'ALL').trim().toUpperCase().slice(0, 8),
        String(b.target_city || '').trim().slice(0, 80),
        b.target_platform || 'all',
        Math.max(1, Math.min(10, Number(b.priority) || 5)),
        Math.max(0, Number(b.max_impressions) || 0),
        b.starts_at ? new Date(b.starts_at).toISOString() : null,
        b.ends_at ? new Date(b.ends_at).toISOString() : null,
        b.is_active !== false,
        req.admin.id,
      ]
    );
    apiCache.invalidate('posts:');
    await writeAdminAudit({
      admin: req.admin,
      action: 'ads.created',
      targetType: 'platform_ad',
      targetId: String(rows[0].id),
      after: rows[0],
      ip: getClientIp(req),
    });
    return res.status(201).json({ ad: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.put('/ads/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const prev = await pool.query('SELECT * FROM platform_ads WHERE id = $1', [id]);
    if (!prev.rows[0]) return res.status(404).json({ error: 'Anuncio no encontrado.' });
    const b = req.body || {};
    const { rows } = await pool.query(
      `UPDATE platform_ads SET
         title = COALESCE(NULLIF($2, ''), title),
         body = COALESCE($3, body),
         format = COALESCE($4, format),
         media_url = COALESCE($5, media_url),
         cta_text = COALESCE($6, cta_text),
         cta_url = COALESCE($7, cta_url),
         cta_type = COALESCE($8, cta_type),
         enforcement_level = COALESCE($9, enforcement_level),
         frequency_every_n = COALESCE($10, frequency_every_n),
         target_country = COALESCE($11, target_country),
         target_city = COALESCE($12, target_city),
         target_platform = COALESCE($13, target_platform),
         priority = COALESCE($14, priority),
         max_impressions = COALESCE($15, max_impressions),
         starts_at = $16,
         ends_at = $17,
         is_active = COALESCE($18, is_active),
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        b.title !== undefined ? String(b.title).trim().slice(0, 140) : '',
        b.body !== undefined ? String(b.body).trim().slice(0, 1000) : null,
        b.format || null,
        b.media_url !== undefined ? String(b.media_url).trim().slice(0, 600) : null,
        b.cta_text !== undefined ? String(b.cta_text).trim().slice(0, 60) : null,
        b.cta_url !== undefined ? String(b.cta_url).trim().slice(0, 600) : null,
        b.cta_type || null,
        b.enforcement_level || null,
        b.frequency_every_n !== undefined ? Math.max(1, Math.min(50, Number(b.frequency_every_n) || 5)) : null,
        b.target_country !== undefined ? String(b.target_country).trim().toUpperCase().slice(0, 8) : null,
        b.target_city !== undefined ? String(b.target_city).trim().slice(0, 80) : null,
        b.target_platform || null,
        b.priority !== undefined ? Math.max(1, Math.min(10, Number(b.priority) || 5)) : null,
        b.max_impressions !== undefined ? Math.max(0, Number(b.max_impressions) || 0) : null,
        b.starts_at ? new Date(b.starts_at).toISOString() : prev.rows[0].starts_at,
        b.ends_at ? new Date(b.ends_at).toISOString() : prev.rows[0].ends_at,
        typeof b.is_active === 'boolean' ? b.is_active : null,
      ]
    );
    apiCache.invalidate('posts:');
    await writeAdminAudit({
      admin: req.admin,
      action: 'ads.updated',
      targetType: 'platform_ad',
      targetId: String(id),
      before: prev.rows[0],
      after: rows[0],
      ip: getClientIp(req),
    });
    return res.json({ ad: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.patch('/ads/:id/toggle', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await pool.query(
      `UPDATE platform_ads SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Anuncio no encontrado.' });
    apiCache.invalidate('posts:');
    await writeAdminAudit({
      admin: req.admin,
      action: rows[0].is_active ? 'ads.enabled' : 'ads.paused',
      targetType: 'platform_ad',
      targetId: String(id),
      after: { is_active: rows[0].is_active },
      ip: getClientIp(req),
    });
    return res.json({ ad: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/ads/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await pool.query('DELETE FROM platform_ads WHERE id = $1 RETURNING *', [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Anuncio no encontrado.' });
    apiCache.invalidate('posts:');
    await writeAdminAudit({
      admin: req.admin,
      action: 'ads.deleted',
      targetType: 'platform_ad',
      targetId: String(id),
      before: rows[0],
      ip: getClientIp(req),
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/ads/:id/analytics', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const [adRes, dailyRes] = await Promise.all([
      pool.query('SELECT * FROM platform_ads WHERE id = $1', [id]),
      pool.query(
        `WITH days AS (
           SELECT generate_series(CURRENT_DATE - 13, CURRENT_DATE, '1 day')::date AS d
         )
         SELECT to_char(days.d, 'YYYY-MM-DD') AS date,
                COUNT(e.id) FILTER (WHERE e.event_type = 'impression')::int AS impressions,
                COUNT(e.id) FILTER (WHERE e.event_type = 'click')::int AS clicks,
                COUNT(DISTINCT COALESCE(CAST(e.user_id AS TEXT), e.ip)) FILTER (WHERE e.event_type = 'impression')::int AS unique_reach
           FROM days
           LEFT JOIN platform_ad_events e ON e.ad_id = $1 AND e.created_at::date = days.d
          GROUP BY days.d
          ORDER BY days.d ASC`,
        [id]
      ),
    ]);
    if (!adRes.rows[0]) return res.status(404).json({ error: 'Anuncio no encontrado.' });
    return res.json({ ad: adRes.rows[0], daily: dailyRes.rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// MODULE 2B: MAIN SPLASH TAKEOVER ANNOUNCEMENTS (/api/admin/splash-ads)
// ============================================================================
router.get('/splash-ads', async (_req, res) => {
  try {
    await ensureSplashAdsSchema();
    const { rows } = await pool.query(
      `SELECT *,
              CASE WHEN impressions_count > 0
                   THEN ROUND((completions_count::numeric / impressions_count::numeric) * 100, 1)
                   ELSE 0 END AS completion_rate
         FROM splash_announcements
        ORDER BY (status = 'active') DESC, priority DESC, created_at DESC`
    );
    const summary = {
      total: rows.length,
      active: rows.filter(
        (r) =>
          r.status === 'active' &&
          (!r.ends_at || new Date(r.ends_at).getTime() > Date.now())
      ).length,
      impressions: rows.reduce((s, r) => s + Number(r.impressions_count || 0), 0),
      completions: rows.reduce((s, r) => s + Number(r.completions_count || 0), 0),
      skips: rows.reduce((s, r) => s + Number(r.skips_count || 0), 0),
      clicks: rows.reduce((s, r) => s + Number(r.clicks_count || 0), 0),
    };
    return res.json({ ads: rows, summary });
  } catch (err) {
    console.error('[admin/splash-ads/list]', err);
    return res.status(500).json({ error: err.message });
  }
});

router.post(
  '/splash-ads/upload-media',
  express.raw({ type: '*/*', limit: '100mb' }),
  async (req, res) => {
    try {
      const mimeType =
        String(req.headers['x-file-mime'] || req.headers['content-type'] || '').trim() ||
        'video/mp4';
      const uploaded = await uploadMediaBufferToEdge(req.body, {
        mimeType,
        uploaderId: req.admin.id,
      });
      await writeAdminAudit({
        admin: req.admin,
        action: 'splash_ads.media_uploaded',
        targetType: 'media_object',
        targetId: uploaded.key,
        after: { url: uploaded.url, bytes: uploaded.bytes, mime_type: uploaded.mime_type },
        ip: getClientIp(req),
      });
      return res.status(201).json({ ok: true, ...uploaded });
    } catch (err) {
      return res.status(err.status || 500).json({ error: err.message });
    }
  }
);

router.post('/splash-ads', async (req, res) => {
  try {
    await ensureSplashAdsSchema();
    const spec = normalizeSplashPayload(req.body || {});
    const { rows } = await pool.query(
      `INSERT INTO splash_announcements (
         title, subtitle, media_type,
         video_url_desktop, video_url_mobile, image_url_desktop, image_url_mobile,
         cta_label, cta_url,
         autoplay_with_sound, allow_skip, skip_after_sec, auto_advance_on_end, show_prereg_after,
         user_segment, target_age_groups, target_countries, target_devices,
         frequency_cap, priority, status, starts_at, ends_at, created_by
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::text[],$17::text[],$18,$19,$20,$21,$22,$23,$24
       )
       RETURNING *`,
      [
        spec.title,
        spec.subtitle,
        spec.media_type,
        spec.video_url_desktop,
        spec.video_url_mobile,
        spec.image_url_desktop,
        spec.image_url_mobile,
        spec.cta_label,
        spec.cta_url,
        spec.autoplay_with_sound,
        spec.allow_skip,
        spec.skip_after_sec,
        spec.auto_advance_on_end,
        spec.show_prereg_after,
        spec.user_segment,
        spec.target_age_groups,
        spec.target_countries,
        spec.target_devices,
        spec.frequency_cap,
        spec.priority,
        spec.status,
        spec.starts_at,
        spec.ends_at,
        req.admin.id,
      ]
    );
    await writeAdminAudit({
      admin: req.admin,
      action: 'splash_ads.created',
      targetType: 'splash_announcement',
      targetId: String(rows[0].id),
      after: rows[0],
      ip: getClientIp(req),
    });
    return res.status(201).json({ ad: rows[0] });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

router.put('/splash-ads/:id', async (req, res) => {
  try {
    await ensureSplashAdsSchema();
    const id = Number(req.params.id);
    const prevRes = await pool.query('SELECT * FROM splash_announcements WHERE id = $1 LIMIT 1', [id]);
    const prev = prevRes.rows[0];
    if (!prev) return res.status(404).json({ error: 'Anuncio principal no encontrado.' });

    const spec = normalizeSplashPayload(req.body || {}, prev);
    const { rows } = await pool.query(
      `UPDATE splash_announcements SET
         title = $2,
         subtitle = $3,
         media_type = $4,
         video_url_desktop = $5,
         video_url_mobile = $6,
         image_url_desktop = $7,
         image_url_mobile = $8,
         cta_label = $9,
         cta_url = $10,
         autoplay_with_sound = $11,
         allow_skip = $12,
         skip_after_sec = $13,
         auto_advance_on_end = $14,
         show_prereg_after = $15,
         user_segment = $16,
         target_age_groups = $17::text[],
         target_countries = $18::text[],
         target_devices = $19,
         frequency_cap = $20,
         priority = $21,
         status = $22,
         starts_at = $23,
         ends_at = $24,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        spec.title,
        spec.subtitle,
        spec.media_type,
        spec.video_url_desktop,
        spec.video_url_mobile,
        spec.image_url_desktop,
        spec.image_url_mobile,
        spec.cta_label,
        spec.cta_url,
        spec.autoplay_with_sound,
        spec.allow_skip,
        spec.skip_after_sec,
        spec.auto_advance_on_end,
        spec.show_prereg_after,
        spec.user_segment,
        spec.target_age_groups,
        spec.target_countries,
        spec.target_devices,
        spec.frequency_cap,
        spec.priority,
        spec.status,
        spec.starts_at,
        spec.ends_at,
      ]
    );
    await writeAdminAudit({
      admin: req.admin,
      action: 'splash_ads.updated',
      targetType: 'splash_announcement',
      targetId: String(id),
      before: prev,
      after: rows[0],
      ip: getClientIp(req),
    });
    return res.json({ ad: rows[0] });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message });
  }
});

router.patch('/splash-ads/:id/toggle', async (req, res) => {
  try {
    await ensureSplashAdsSchema();
    const id = Number(req.params.id);
    const { rows } = await pool.query(
      `UPDATE splash_announcements
          SET status = CASE WHEN status = 'active' THEN 'paused' ELSE 'active' END,
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Anuncio principal no encontrado.' });
    await writeAdminAudit({
      admin: req.admin,
      action: rows[0].status === 'active' ? 'splash_ads.enabled' : 'splash_ads.paused',
      targetType: 'splash_announcement',
      targetId: String(id),
      after: { status: rows[0].status },
      ip: getClientIp(req),
    });
    return res.json({ ad: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/splash-ads/:id', async (req, res) => {
  try {
    await ensureSplashAdsSchema();
    const id = Number(req.params.id);
    const { rows } = await pool.query('DELETE FROM splash_announcements WHERE id = $1 RETURNING *', [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Anuncio principal no encontrado.' });
    await writeAdminAudit({
      admin: req.admin,
      action: 'splash_ads.deleted',
      targetType: 'splash_announcement',
      targetId: String(id),
      before: rows[0],
      ip: getClientIp(req),
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// MODULE 3: GOD MODE USERS CRM + PLAN BYPASS + IMPERSONATION + CÉDULA QUEUE
// ============================================================================
router.get('/users', async (req, res) => {
  try {
    const { q = '', plan = 'all', status = 'all', age_group = 'all', ip = '', limit = 120 } = req.query;
    const clauses = [];
    const params = [];

    if (String(q).trim()) {
      params.push(`%${String(q).trim()}%`);
      const idx = params.length;
      clauses.push(
        `(full_name ILIKE $${idx} OR username ILIKE $${idx} OR email ILIKE $${idx} OR phone ILIKE $${idx} OR cedula_official_name ILIKE $${idx} OR last_ip ILIKE $${idx} OR CAST(id AS TEXT) = $${params.push(String(q).trim())})`
      );
    }
    if (plan && plan !== 'all') {
      if (plan === 'free') clauses.push(`COALESCE(active_plan_sku, '') = ''`);
      else if (plan === 'credo_one') clauses.push(`COALESCE(active_plan_sku, '') <> ''`);
      else {
        params.push(String(plan));
        clauses.push(`active_plan_sku = $${params.length}`);
      }
    }
    if (status && status !== 'all') {
      params.push(String(status));
      clauses.push(`COALESCE(moderation_status, 'active') = $${params.length}`);
    }
    if (age_group && age_group !== 'all' && VALID_AGE_GROUP_CODES.has(String(age_group))) {
      params.push(String(age_group));
      clauses.push(`COALESCE(NULLIF(age_group, ''), 'unknown') = $${params.length}`);
    }
    if (String(ip).trim()) {
      params.push(String(ip).trim());
      clauses.push(`last_ip = $${params.length}`);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(Math.min(250, Math.max(10, Number(limit) || 120)));

    const [usersRes, breakdownRes, statsRes] = await Promise.all([
      pool.query(
        `SELECT id, username, full_name, title_prefix, email, phone, age, age_group, security_tier,
                face_points_count, face_mesh_hash, face_mesh_created_at, ecclesiastical_rank,
                current_office_title, country_code, avatar_url, avatar_color, avatar_style,
                verification_status, is_ceo, is_cto, is_admin, role,
                active_plan_sku, ad_free, studio_eligible, one_badge, plan_expires_at,
                cedula_encrypted, cedula_masked, cedula_official_name, cedula_verified,
                terms_accepted_version, terms_accepted_at, last_terms_hash, last_terms_ip, last_terms_country, last_terms_at,
                account_status, moderation_status, muted_until, suspended_until, moderation_reason,
                last_ip, last_seen_at, posts_count, followers_count, created_at
           FROM users
           ${where}
          ORDER BY created_at DESC
          LIMIT $${params.length}`,
        params
      ),
      pool.query(
        `SELECT COALESCE(NULLIF(age_group, ''), 'unknown') AS age_group, COUNT(*)::int AS count
           FROM users
          GROUP BY 1`
      ),
      pool.query(
        `SELECT ROUND(AVG(age)::numeric, 1) AS avg_age, MIN(age) AS min_age, MAX(age) AS max_age
           FROM users
          WHERE age IS NOT NULL`
      ),
    ]);

    const users = usersRes.rows.map((u) => {
      const rawCed = decryptCedula(u.cedula_encrypted);
      const ageInfo = resolveUserAgeGroup(u);
      return {
        ...u,
        age: ageInfo.age,
        age_group: ageInfo.code,
        age_group_label: ageInfo.label,
        cedula_encrypted: undefined,
        cedula: rawCed ? formatCedula(rawCed) : u.cedula_masked || '',
      };
    });

    return res.json({
      users,
      age_breakdown: buildAgeBreakdown(breakdownRes.rows, statsRes.rows[0]),
    });
  } catch (err) {
    console.error('[admin/users/list]', err);
    return res.status(500).json({ error: 'No se pudo cargar el padrón de usuarios' });
  }
});

router.get('/users/age-breakdown', async (_req, res) => {
  try {
    const [countRes, statsRes] = await Promise.all([
      pool.query(
        `SELECT COALESCE(NULLIF(age_group, ''), 'unknown') AS age_group, COUNT(*)::int AS count
           FROM users
          GROUP BY 1`
      ),
      pool.query(
        `SELECT ROUND(AVG(age)::numeric, 1) AS avg_age, MIN(age) AS min_age, MAX(age) AS max_age
           FROM users
          WHERE age IS NOT NULL`
      ),
    ]);
    return res.json(buildAgeBreakdown(countRes.rows, statsRes.rows[0]));
  } catch (err) {
    console.error('[admin/users/age-breakdown]', err);
    return res.status(500).json({ error: 'No se pudo calcular la clasificación demográfica por edad' });
  }
});

router.get('/users/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: 'ID inválido' });

    const [uRes, postsRes, ipsRes, subsRes, txRes, repRes, orgsRes] = await Promise.all([
      pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]),
      pool.query(
        `SELECT id, title, content, media_kind, image_url, video_url, is_pinned, is_hidden, comments_disabled, amen_count, comments_count, created_at
           FROM posts WHERE author_id = $1 ORDER BY created_at DESC LIMIT 60`,
        [id]
      ),
      pool.query(
        `SELECT ip_address, country_code, city, device_type, user_agent, hits_count, first_seen_at, last_seen_at
           FROM ip_visit_history WHERE user_id = $1 ORDER BY last_seen_at DESC LIMIT 40`,
        [id]
      ),
      pool.query(
        `SELECT s.*, p.display_name FROM subscriptions s LEFT JOIN subscription_plans p ON p.sku = s.plan_sku
          WHERE s.user_id = $1 ORDER BY s.updated_at DESC LIMIT 20`,
        [id]
      ),
      pool.query(
        `SELECT * FROM billing_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
        [id]
      ),
      pool.query(
        `SELECT * FROM content_reports WHERE (target_type = 'user' AND target_id = $1) OR reporter_id = $1 ORDER BY created_at DESC LIMIT 25`,
        [id]
      ),
      pool.query(`SELECT id, name, slug, org_type, badge_type, avatar_style FROM organizations WHERE owner_user_id = $1`, [id]),
    ]);

    const u = uRes.rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });

    const { verifyLegalSignature } = require('../services/legalConsent');
    const legalRes = await pool
      .query(
        `SELECT id, user_id, email, action_type, terms_version,
                ip_address, country_code, city, user_agent,
                signature_hash, canonical_payload, metadata_json, accepted_at
           FROM legal_acceptances
          WHERE user_id = $1 OR (LOWER(email) = LOWER($2) AND $2 <> '')
          ORDER BY accepted_at DESC
          LIMIT 50`,
        [id, String(u.email || '').trim()]
      )
      .catch(() => ({ rows: [] }));

    const legalSignatures = legalRes.rows.map((row) => {
      const check = verifyLegalSignature(row);
      return {
        id: row.id,
        action_type: row.action_type,
        terms_version: row.terms_version,
        ip_address: row.ip_address || '',
        country_code: row.country_code || '',
        city: row.city || '',
        user_agent: row.user_agent || '',
        signature_hash: row.signature_hash || '',
        hmac_verified: Boolean(check.verified),
        legacy: Boolean(check.legacy),
        algorithm: check.algorithm,
        metadata: row.metadata_json || {},
        accepted_at: row.accepted_at,
      };
    });

    const rawCed = decryptCedula(u.cedula_encrypted);
    const ageInfo = resolveUserAgeGroup(u);
    return res.json({
      user: {
        ...u,
        age: ageInfo.age,
        age_group: ageInfo.code,
        age_group_label: ageInfo.label,
        password_hash: undefined,
        cedula_encrypted: undefined,
        cedula: rawCed ? formatCedula(rawCed) : u.cedula_masked || '',
      },
      posts: postsRes.rows,
      videos: postsRes.rows.filter((p) => p.media_kind === 'video' || p.video_url),
      ip_history: ipsRes.rows,
      subscriptions: subsRes.rows,
      transactions: txRes.rows,
      reports: repRes.rows,
      organizations: orgsRes.rows,
      legal_signatures: legalSignatures,
    });
  } catch (err) {
    console.error('[admin/users/detail]', err);
    return res.status(500).json({ error: err.message });
  }
});

// Full Profile Editor + Optional Password Reset
router.put('/users/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const prevRes = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    const prev = prevRes.rows[0];
    if (!prev) return res.status(404).json({ error: 'Usuario no encontrado' });

    const b = req.body || {};
    let nextPasswordHash = prev.password_hash;
    if (b.new_password && String(b.new_password).length >= 6) {
      nextPasswordHash = await bcrypt.hash(String(b.new_password), 10);
    }

    const nextLinks = b.website_url !== undefined
      ? (String(b.website_url).trim() ? JSON.stringify([{ label: 'Sitio web', url: String(b.website_url).trim() }]) : '[]')
      : null;

    let nextAge = parseValidAge(prev.age);
    let nextAgeGroup = resolveUserAgeGroup(prev).code;
    if (b.age !== undefined) {
      if (b.age === null || String(b.age).trim() === '') {
        nextAge = null;
        nextAgeGroup = 'unknown';
      } else {
        const validatedAge = parseValidAge(b.age);
        if (validatedAge === null) {
          return res.status(400).json({ error: 'La edad debe ser un número entero entre 13 y 120 años.' });
        }
        const ageInfo = classifyAge(validatedAge);
        nextAge = ageInfo.age;
        nextAgeGroup = ageInfo.code;
      }
    }

    const { rows } = await pool.query(
      `UPDATE users SET
         full_name = COALESCE(NULLIF($2, ''), full_name),
         username = COALESCE(NULLIF($3, ''), username),
         email = COALESCE(NULLIF($4, ''), email),
         phone = COALESCE($5, phone),
         bio = COALESCE($6, bio),
         motto = COALESCE($7, motto),
         avatar_url = COALESCE($8, avatar_url),
         cover_url = COALESCE($9, cover_url),
         country_code = COALESCE(NULLIF($10, ''), country_code),
         ecclesiastical_rank = COALESCE(NULLIF($11, ''), ecclesiastical_rank),
         current_office_title = COALESCE($12, current_office_title),
         role = COALESCE(NULLIF($13, ''), role),
         is_admin = CASE WHEN $13 = 'super_admin' THEN TRUE WHEN $13 = 'user' THEN FALSE ELSE is_admin END,
         password_hash = $14,
         website_links = COALESCE($15::jsonb, website_links),
         age = $16,
         age_group = $17,
         updated_at = NOW()
       WHERE id = $1
       RETURNING id, username, full_name, email, phone, age, age_group, bio, motto, avatar_url, cover_url, country_code, ecclesiastical_rank, current_office_title, role, is_admin`,
      [
        id,
        b.full_name !== undefined ? String(b.full_name).trim().slice(0, 120) : '',
        b.username !== undefined ? String(b.username).trim().toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 32) : '',
        b.email !== undefined ? String(b.email).trim().toLowerCase().slice(0, 160) : '',
        b.phone !== undefined ? String(b.phone).trim().slice(0, 40) : null,
        b.bio !== undefined ? String(b.bio).trim().slice(0, 600) : null,
        b.motto !== undefined ? String(b.motto).trim().slice(0, 180) : null,
        b.avatar_url !== undefined ? String(b.avatar_url).trim().slice(0, 500) : null,
        b.cover_url !== undefined ? String(b.cover_url).trim().slice(0, 500) : null,
        b.country_code !== undefined ? String(b.country_code).trim().toUpperCase().slice(0, 4) : '',
        b.ecclesiastical_rank || '',
        b.current_office_title !== undefined ? String(b.current_office_title).trim().slice(0, 160) : null,
        ['user', 'super_admin'].includes(b.role) ? b.role : '',
        nextPasswordHash,
        nextLinks,
        nextAge,
        nextAgeGroup,
      ]
    );

    apiCache.invalidate('users:');
    apiCache.invalidate('posts:');
    const savedAgeInfo = resolveUserAgeGroup(rows[0]);
    const savedUser = { ...rows[0], age: savedAgeInfo.age, age_group: savedAgeInfo.code, age_group_label: savedAgeInfo.label };
    await writeAdminAudit({
      admin: req.admin,
      action: 'user.profile_edited',
      targetType: 'user',
      targetId: String(id),
      before: { full_name: prev.full_name, username: prev.username, email: prev.email, age: prev.age, age_group: prev.age_group, role: prev.role, ecclesiastical_rank: prev.ecclesiastical_rank },
      after: savedUser,
      ip: getClientIp(req),
    });
    return res.json({ user: savedUser });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// MANUAL CREDO ONE PLAN & BADGES BYPASS ("PONERLES CREDO SI SE ME PEGA LA GANA")
router.post('/users/:id/plan', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const uRes = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    const user = uRes.rows[0];
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    const {
      plan_sku = '',
      expires_at = null,
      verified_badge,
      one_badge,
      avatar_style,
      is_cto,
      is_ceo,
      impressions_delta = 0,
      note = 'Otorgado manualmente por Super-Admin (Bypass PayPal)',
    } = req.body || {};

    const cleanSku = String(plan_sku || '').trim();
    const validSkus = ['', 'user_one_plus', 'user_one_pro', 'biz_one_plus', 'biz_one_pro', 'biz_one_enterprise'];
    if (!validSkus.includes(cleanSku)) {
      return res.status(400).json({ error: 'Plan Credo One no válido.' });
    }

    const beforeSnap = {
      active_plan_sku: user.active_plan_sku,
      verification_status: user.verification_status,
      one_badge: user.one_badge,
      avatar_style: user.avatar_style,
      plan_expires_at: user.plan_expires_at,
    };

    const expDate = expires_at ? new Date(expires_at) : new Date(Date.now() + 365 * 86400 * 1000);
    const resolveOneBadge = (rawVal, fallbackBadge) => {
      if (rawVal === undefined) return fallbackBadge;
      if (rawVal === true) return fallbackBadge || 'one_plus';
      if (rawVal === false) return '';
      return String(rawVal);
    };

    if (!cleanSku) {
      // Revoke Credo One subscription cleanly
      await pool.query(
        `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW() WHERE user_id = $1 AND status = 'active'`,
        [id]
      );
      const revBadge = resolveOneBadge(one_badge, '');
      await pool.query(
        `UPDATE users
            SET active_plan_sku = '',
                ad_free = FALSE,
                studio_eligible = FALSE,
                is_credo_plus = FALSE,
                credo_plus_plan = '',
                one_badge = $2,
                plan_expires_at = NULL,
                updated_at = NOW()
          WHERE id = $1`,
        [id, revBadge]
      );
    } else {
      const planRes = await pool.query('SELECT * FROM subscription_plans WHERE sku = $1 LIMIT 1', [cleanSku]);
      const plan = planRes.rows[0];
      let org = null;
      if (plan && (plan.studio_access || plan.audience === 'business')) {
        org = await ensureOrgForSubscription(user, plan);
        if (avatar_style && ['circle', 'square', 'squircle_blue', 'squircle_gold'].includes(avatar_style)) {
          await pool.query('UPDATE organizations SET avatar_style = $2 WHERE id = $1', [org.id, avatar_style]);
        }
      }

      const subKey = `MANUAL-${id}-${cleanSku}`;
      const baseQuota = Number(plan?.monthly_impressions || 0) + Number(impressions_delta || 0);
      await pool.query(
        `UPDATE subscriptions SET status = 'cancelled', updated_at = NOW() WHERE user_id = $1 AND status = 'active' AND plan_sku <> $2`,
        [id, cleanSku]
      );
      await pool.query(
        `INSERT INTO subscriptions (
           user_id, organization_id, plan_sku, billing_cycle, paypal_subscription_id,
           status, impressions_quota, impressions_used, current_period_start, current_period_end, updated_at
         ) VALUES ($1,$2,$3,'custom',$4,'active',$5,0,NOW(),$6,NOW())
         ON CONFLICT (paypal_subscription_id) DO UPDATE SET
           status = 'active',
           impressions_quota = GREATEST(0, subscriptions.impressions_quota + $7),
           current_period_end = EXCLUDED.current_period_end,
           updated_at = NOW()`,
        [id, org ? org.id : null, cleanSku, subKey, Math.max(0, baseQuota), expDate.toISOString(), Number(impressions_delta || 0)]
      );

      await reconcileUserEntitlements(id);
      const nextBadge = resolveOneBadge(one_badge, plan?.badge_type || cleanSku);
      await pool.query(
        `UPDATE users SET
           active_plan_sku = $2,
           ad_free = $3,
           studio_eligible = $4,
           is_credo_plus = TRUE,
           credo_plus_plan = $2,
           one_badge = $5,
           plan_expires_at = $6,
           updated_at = NOW()
         WHERE id = $1`,
        [
          id,
          cleanSku,
          Boolean(plan?.ad_free),
          Boolean(plan?.studio_access || plan?.audience === 'business'),
          nextBadge,
          expDate.toISOString(),
        ]
      );
    }

    // Apply optional badge / avatar style / executive flags independently
    const updates = [];
    const uParams = [id];
    if (typeof verified_badge === 'boolean') {
      uParams.push(verified_badge ? 'verified' : 'unverified');
      updates.push(`verification_status = $${uParams.length}`);
    }
    if (one_badge !== undefined && typeof one_badge !== 'boolean') {
      uParams.push(String(one_badge));
      updates.push(`one_badge = $${uParams.length}`);
    }
    if (avatar_style && ['circle', 'square', 'squircle_blue', 'squircle_gold'].includes(avatar_style)) {
      uParams.push(avatar_style);
      updates.push(`avatar_style = $${uParams.length}`);
    }
    if (typeof is_cto === 'boolean') {
      uParams.push(is_cto);
      updates.push(`is_cto = $${uParams.length}`);
    }
    if (typeof is_ceo === 'boolean') {
      uParams.push(is_ceo);
      updates.push(`is_ceo = $${uParams.length}`);
    }
    if (updates.length > 0) {
      await pool.query(`UPDATE users SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $1`, uParams);
    }

    apiCache.invalidate('users:');
    apiCache.invalidate('posts:');

    const afterRes = await pool.query(
      `SELECT id, username, active_plan_sku, ad_free, studio_eligible, one_badge, verification_status, avatar_style, is_cto, is_ceo, plan_expires_at FROM users WHERE id = $1`,
      [id]
    );
    await writeAdminAudit({
      admin: req.admin,
      action: 'user.plan_manual_override',
      targetType: 'user',
      targetId: String(id),
      before: beforeSnap,
      after: { ...afterRes.rows[0], impressions_delta, note },
      ip: getClientIp(req),
    });

    return res.json({ ok: true, user: afterRes.rows[0] });
  } catch (err) {
    console.error('[admin/users/plan]', err);
    return res.status(500).json({ error: err.message });
  }
});

// Disciplinary Moderation (Warn / Mute / Shadowban / Suspend / Ban + optional Ban IP & Hide Content)
router.post('/users/:id/moderate', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const uRes = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    const user = uRes.rows[0];
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });

    const { action, reason = '', hours = 0, ban_ip = false, hide_content = false } = req.body || {};
    if (['suspend', 'ban'].includes(action) && (user.is_cto || user.is_ceo || (req.admin.id != null && Number(user.id) === Number(req.admin.id)))) {
      return res.status(400).json({ error: 'No puedes suspender o banear cuentas ejecutivas ni tu propia cuenta.' });
    }

    const before = {
      moderation_status: user.moderation_status,
      account_status: user.account_status,
      muted_until: user.muted_until,
      suspended_until: user.suspended_until,
    };

    if (action === 'warn') {
      await pool.query(
        `INSERT INTO user_notifications (user_id, kind, title, body, deep_link)
         VALUES ($1, 'warning', 'Advertencia Oficial de Credo', $2, '#/profile')`,
        [id, String(reason || 'Tu cuenta ha recibido una advertencia oficial de moderación.').slice(0, 500)]
      );
    } else if (action === 'mute') {
      const until = Number(hours) > 0 ? new Date(Date.now() + Number(hours) * 3600_000).toISOString() : null;
      await pool.query(
        `UPDATE users SET moderation_status = 'muted', muted_until = $2, moderation_reason = $3, updated_at = NOW() WHERE id = $1`,
        [id, until, String(reason).slice(0, 240)]
      );
    } else if (action === 'shadowban') {
      await pool.query(
        `UPDATE users SET moderation_status = 'shadowbanned', moderation_reason = $2, updated_at = NOW() WHERE id = $1`,
        [id, String(reason).slice(0, 240)]
      );
    } else if (action === 'suspend') {
      const until = Number(hours) > 0 ? new Date(Date.now() + Number(hours) * 3600_000).toISOString() : null;
      await pool.query(
        `UPDATE users SET moderation_status = 'suspended', account_status = 'suspended', suspended_until = $2, moderation_reason = $3, token_version = COALESCE(token_version, 1) + 1, updated_at = NOW() WHERE id = $1`,
        [id, until, String(reason).slice(0, 240)]
      );
      evictSessionsForUserOrIp({ userId: id });
    } else if (action === 'ban') {
      await pool.query(
        `UPDATE users SET moderation_status = 'banned', account_status = 'suspended', moderation_reason = $2, token_version = COALESCE(token_version, 1) + 1, updated_at = NOW() WHERE id = $1`,
        [id, String(reason || 'Cuenta baneada permanentemente').slice(0, 240)]
      );
      evictSessionsForUserOrIp({ userId: id });
      if (ban_ip && user.last_ip && user.last_ip !== getClientIp(req)) {
        await pool.query(
          `INSERT INTO ip_bans (ip_or_cidr, reason, banned_by) VALUES ($1, $2, $3) ON CONFLICT (ip_or_cidr) DO NOTHING`,
          [user.last_ip, `Baneo asociado a @${user.username}: ${reason}`.slice(0, 240), req.admin.id]
        );
        await refreshSystemState();
      }
      if (hide_content) {
        await pool.query(`UPDATE posts SET is_hidden = TRUE WHERE author_id = $1`, [id]);
      }
    } else if (action === 'restore') {
      await pool.query(
        `UPDATE users SET moderation_status = 'active', account_status = 'active', muted_until = NULL, suspended_until = NULL, moderation_reason = '', updated_at = NOW() WHERE id = $1`,
        [id]
      );
      if (hide_content) {
        await pool.query(`UPDATE posts SET is_hidden = FALSE WHERE author_id = $1`, [id]);
      }
    } else {
      return res.status(400).json({ error: 'Acción disciplinaria no reconocida.' });
    }

    apiCache.invalidate('users:');
    apiCache.invalidate('posts:');
    await writeAdminAudit({
      admin: req.admin,
      action: `user.moderate_${action}`,
      targetType: 'user',
      targetId: String(id),
      before,
      after: { action, reason, hours, ban_ip, hide_content },
      ip: getClientIp(req),
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/users/:id/force-logout', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await pool.query(`UPDATE users SET token_version = COALESCE(token_version, 1) + 1 WHERE id = $1`, [id]);
    evictSessionsForUserOrIp({ userId: id });
    await writeAdminAudit({
      admin: req.admin,
      action: 'user.force_logout',
      targetType: 'user',
      targetId: String(id),
      ip: getClientIp(req),
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/users/:id/impersonate', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Usuario no encontrado' });

    const token = signImpersonationToken(rows[0], req.admin);
    await writeAdminAudit({
      admin: req.admin,
      action: 'user.impersonate_started',
      targetType: 'user',
      targetId: String(id),
      after: { target_username: rows[0].username },
      ip: getClientIp(req),
    });

    return res.json({
      token,
      url: `/?impersonate=${encodeURIComponent(token)}#/feed`,
      username: rows[0].username,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/users/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'ID de usuario inválido.' });
  }

  let client = null;
  try {
    const uRes = await pool.query(
      `SELECT id, username, full_name, email, cedula_hash, cedula_photo_id, avatar_url, cover_url, is_cto, is_ceo
         FROM users WHERE id = $1 LIMIT 1`,
      [id]
    );
    const u = uRes.rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
    if (u.is_cto || u.is_ceo || (req.admin.id != null && id === Number(req.admin.id))) {
      return res.status(400).json({ error: 'No puedes eliminar cuentas ejecutivas ni tu propia cuenta.' });
    }

    const userEmail = String(u.email || '').trim();
    const cedulaHash = String(u.cedula_hash || '').trim();

    // Collect all Edge/R2 media URLs, post IDs, biometric photo IDs, and conversations before deleting DB rows
    const [postsRes, storiesRes, campRes, mediaObjRes, regPhotosRes, convRes] = await Promise.all([
      pool.query('SELECT id, image_url, video_url FROM posts WHERE author_id = $1', [id]),
      pool.query('SELECT image_url FROM stories WHERE author_id = $1', [id]),
      pool.query(
        `SELECT media_url FROM campaigns
          WHERE creator_user_id = $1
             OR organization_id IN (SELECT id FROM organizations WHERE owner_user_id = $1)`,
        [id]
      ),
      pool.query(`SELECT public_url FROM media_objects WHERE uploader_id = $1 AND status = 'ready'`, [id]).catch(() => ({ rows: [] })),
      pool
        .query(
          `SELECT cedula_photo_id FROM registration_requests
            WHERE approved_user_id = $1
               OR ($2 <> '' AND LOWER(email) = LOWER($2))
               OR ($3 <> '' AND cedula_hash = $3)`,
          [id, userEmail, cedulaHash]
        )
        .catch(() => ({ rows: [] })),
      pool.query('SELECT DISTINCT conversation_id FROM conversation_members WHERE user_id = $1', [id]).catch(() => ({ rows: [] })),
    ]);

    const postIds = postsRes.rows.map((p) => Number(p.id)).filter((n) => Number.isInteger(n) && n > 0);
    const edgeUrlSet = new Set();
    const collectUrl = (val) => {
      const s = String(val || '').trim();
      if (s && (/^https?:\/\//i.test(s) || s.startsWith('/media/'))) edgeUrlSet.add(s);
    };
    collectUrl(u.avatar_url);
    collectUrl(u.cover_url);
    for (const p of postsRes.rows) {
      collectUrl(p.image_url);
      collectUrl(p.video_url);
    }
    for (const st of storiesRes.rows) collectUrl(st.image_url);
    for (const cp of campRes.rows) collectUrl(cp.media_url);
    for (const mo of mediaObjRes.rows) collectUrl(mo.public_url);
    const edgeUrls = [...edgeUrlSet];

    const photoIdSet = new Set();
    if (Number.isInteger(Number(u.cedula_photo_id)) && Number(u.cedula_photo_id) > 0) {
      photoIdSet.add(Number(u.cedula_photo_id));
    }
    for (const rr of regPhotosRes.rows) {
      const pid = Number(rr.cedula_photo_id);
      if (Number.isInteger(pid) && pid > 0) photoIdSet.add(pid);
    }
    const cedulaPhotoIds = [...photoIdSet];
    const convIds = convRes.rows.map((c) => Number(c.conversation_id)).filter((n) => Number.isInteger(n) && n > 0);

    client = await pool.connect();
    await client.query('BEGIN');

    const purged = {};
    let spIdx = 0;
    const safeDelete = async (label, sql, params) => {
      spIdx += 1;
      const sp = `sp_wipe_${spIdx}`;
      await client.query(`SAVEPOINT ${sp}`);
      try {
        const r = await client.query(sql, params);
        purged[label] = r.rowCount || 0;
        await client.query(`RELEASE SAVEPOINT ${sp}`);
      } catch (e) {
        await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        if (!['42P01', '42703'].includes(e?.code)) {
          console.warn(`[admin/obliterate:${label}]`, e.message);
        }
      }
    };

    await safeDelete(
      'content_reports',
      `DELETE FROM content_reports
        WHERE reporter_id = $1
           OR (target_type = 'user' AND target_id = $1)
           OR (target_type = 'post' AND target_id = ANY($2::int[]))`,
      [id, postIds]
    );
    await safeDelete('prayer_intentions', 'DELETE FROM prayer_intentions WHERE user_id = $1', [id]);
    await safeDelete('parish_offerings', 'DELETE FROM parish_offerings WHERE user_id = $1', [id]);
    await safeDelete('rosary_audio_tracks', 'DELETE FROM rosary_audio_tracks WHERE uploader_id = $1', [id]);
    await safeDelete('billing_transactions', 'DELETE FROM billing_transactions WHERE user_id = $1', [id]);
    await safeDelete('campaigns', 'DELETE FROM campaigns WHERE creator_user_id = $1', [id]);
    await safeDelete('approval_requests', 'DELETE FROM approval_requests WHERE submitted_by = $1', [id]);
    await safeDelete('audit_logs', 'DELETE FROM audit_logs WHERE actor_user_id = $1', [id]);
    await safeDelete(
      'enterprise_leads',
      `DELETE FROM enterprise_leads WHERE user_id = $1 OR ($2 <> '' AND LOWER(corporate_email) = LOWER($2))`,
      [id, userEmail]
    );
    await safeDelete('campaign_leads', 'DELETE FROM campaign_leads WHERE user_id = $1', [id]);
    await safeDelete('media_assets', 'DELETE FROM media_assets WHERE uploader_id = $1', [id]);
    await safeDelete('media_objects', 'DELETE FROM media_objects WHERE uploader_id = $1', [id]);
    await safeDelete('ip_visit_history', 'DELETE FROM ip_visit_history WHERE user_id = $1', [id]);
    await safeDelete('platform_ad_events', 'DELETE FROM platform_ad_events WHERE user_id = $1', [id]);
    await safeDelete(
      'legal_acceptances',
      `DELETE FROM legal_acceptances WHERE user_id = $1 OR ($2 <> '' AND LOWER(email) = LOWER($2))`,
      [id, userEmail]
    );
    if (userEmail) {
      await safeDelete('email_otp_codes', 'DELETE FROM email_otp_codes WHERE LOWER(email) = LOWER($1)', [userEmail]);
    }
    await safeDelete(
      'registration_requests',
      `DELETE FROM registration_requests
        WHERE approved_user_id = $1
           OR ($2 <> '' AND LOWER(email) = LOWER($2))
           OR ($3 <> '' AND cedula_hash = $3)`,
      [id, userEmail, cedulaHash]
    );

    const userDelRes = await client.query('DELETE FROM users WHERE id = $1', [id]);
    purged.users = userDelRes.rowCount || 0;

    if (cedulaPhotoIds.length > 0 || cedulaHash) {
      await safeDelete(
        'cedula_photos',
        `DELETE FROM cedula_photos WHERE id = ANY($1::int[]) OR ($2 <> '' AND cedula_hash = $2)`,
        [cedulaPhotoIds, cedulaHash]
      );
    }
    if (cedulaHash) {
      await safeDelete('cedula_lookup_cache', 'DELETE FROM cedula_lookup_cache WHERE cedula_hash = $1', [cedulaHash]);
    }
    if (convIds.length > 0) {
      await safeDelete(
        'conversations_orphaned',
        `DELETE FROM conversations c
          WHERE c.id = ANY($1::int[])
            AND NOT EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id)`,
        [convIds]
      );
    }

    await client.query('COMMIT');
    client.release();
    client = null;

    // Best-effort purge of all 4TB Edge/R2 media files owned by the user
    let edgeFilesDeleted = 0;
    for (let i = 0; i < edgeUrls.length; i += 5) {
      const batch = edgeUrls.slice(i, i + 5);
      const results = await Promise.all(batch.map((url) => deleteEdgeMediaByUrl(url).catch(() => false)));
      edgeFilesDeleted += results.filter(Boolean).length;
    }

    evictSessionsForUserOrIp({ userId: id });
    apiCache.invalidate('users:');
    apiCache.invalidate('posts:');
    apiCache.invalidate('vids:');
    apiCache.invalidate('stories:');
    apiCache.invalidate('prayers:');
    apiCache.invalidate('explore:');

    await writeAdminAudit({
      admin: req.admin,
      action: 'user.obliterated_permanently',
      targetType: 'user',
      targetId: String(id),
      before: { id: u.id, username: u.username, email: u.email, full_name: u.full_name },
      after: { edge_files_deleted: edgeFilesDeleted, posts_deleted: postIds.length, purged },
      ip: getClientIp(req),
    });

    return res.json({
      ok: true,
      obliterated: true,
      deleted_user: { id: u.id, username: u.username },
      stats: {
        edge_files_deleted: edgeFilesDeleted,
        posts_deleted: postIds.length,
        purged,
      },
    });
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
    console.error('[admin/obliterate-user]', err);
    return res.status(500).json({ error: err.message });
  }
});

// Private Super-Admin-only Cédula Photo Vault viewer (never publicly accessible)
router.get('/cedula-photo/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).end();
    const { rows } = await pool.query(`SELECT mime_type, data FROM cedula_photos WHERE id = $1 LIMIT 1`, [id]);
    if (!rows[0]) return res.status(404).end();
    res.setHeader('Content-Type', rows[0].mime_type || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.send(rows[0].data);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Private Super-Admin-only Selfie Photo Vault viewer
router.get('/cedula-selfie/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).end();
    const { rows } = await pool.query(
      `SELECT selfie_mime_type, selfie_data FROM cedula_photos WHERE id = $1 AND selfie_data IS NOT NULL LIMIT 1`,
      [id]
    );
    if (!rows[0]) return res.status(404).end();
    res.setHeader('Content-Type', rows[0].selfie_mime_type || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.send(rows[0].selfie_data);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Pending Cédula & Clergy Registration Requests inside Credo Core OS
router.get('/registration-requests', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.id, r.request_kind, r.full_name, r.username, r.email, r.phone, r.ecclesiastical_rank,
              r.title_prefix, r.current_office_title, r.bio, r.country_code,
              r.cedula_encrypted, r.cedula_masked, r.cedula_official_name, r.cedula_name_matched,
              r.cedula_photo_id, r.cedula_ocr_text, r.cedula_verified_source,
              r.id_document_country, r.id_document_type, r.face_verified, r.face_match_pct,
              (cp.selfie_data IS NOT NULL) AS has_selfie,
              r.status, r.review_note, r.approved_user_id, r.ip_address, r.reviewed_at, r.created_at
         FROM registration_requests r
         LEFT JOIN cedula_photos cp ON cp.id = r.cedula_photo_id
        ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, r.created_at DESC
        LIMIT 200`
    );
    return res.json({
      requests: rows.map((r) => {
        const rawCed = decryptCedula(r.cedula_encrypted);
        return {
          ...r,
          cedula_encrypted: undefined,
          cedula: rawCed ? formatCedula(rawCed, r.id_document_country || r.country_code || 'DO') : r.cedula_masked || '',
        };
      }),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/registration-requests/:id/approve', async (req, res) => {
  const client = await pool.connect();
  try {
    const reqId = Number(req.params.id);
    await client.query('BEGIN');
    const { rows } = await client.query(`SELECT * FROM registration_requests WHERE id = $1 FOR UPDATE`, [reqId]);
    const r = rows[0];
    if (!r) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Solicitud no encontrada.' });
    }
    if (r.status === 'approved' && r.approved_user_id) {
      await client.query('COMMIT');
      return res.json({ ok: true, user_id: r.approved_user_id });
    }

    let candidateUsername = (r.username || r.email.split('@')[0]).toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 24) || `fiel_${reqId}`;
    const uCheck = await client.query(`SELECT 1 FROM users WHERE LOWER(username) = $1 LIMIT 1`, [candidateUsername]);
    if (uCheck.rows.length > 0) candidateUsername = `${candidateUsername}_${reqId}`;

    const ins = await client.query(
      `INSERT INTO users (
         email, password_hash, username, full_name, title_prefix,
         ecclesiastical_rank, current_office_title, bio, country_code,
         languages, preferred_locale, avatar_color, verification_status,
         verification_note, phone, cedula_hash, cedula_encrypted,
         cedula_masked, cedula_official_name, cedula_verified,
         cedula_photo_id, cedula_ocr_text, cedula_verified_source,
         id_document_country, id_document_type, face_verified, face_match_pct,
         account_status, last_ip
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,ARRAY[$10],$10,'#0F1E36','verified','Confirmado en Credo Core OS',$11,$12,$13,$14,$15,TRUE,$16,$17,$18,$19,$20,$21,$22,'active',$23)
       ON CONFLICT (email) DO UPDATE SET
         ecclesiastical_rank = EXCLUDED.ecclesiastical_rank,
         verification_status = 'verified',
         cedula_verified = TRUE,
         cedula_photo_id = COALESCE(EXCLUDED.cedula_photo_id, users.cedula_photo_id),
         face_verified = COALESCE(EXCLUDED.face_verified, users.face_verified),
         face_match_pct = COALESCE(EXCLUDED.face_match_pct, users.face_match_pct),
         account_status = 'active',
         updated_at = NOW()
       RETURNING id`,
      [
        r.email.toLowerCase(), r.password_hash, candidateUsername, r.full_name, r.title_prefix || '',
        r.ecclesiastical_rank, r.current_office_title || '', r.bio || '', r.country_code || 'DO',
        r.preferred_locale || 'es', r.phone || '', r.cedula_hash, r.cedula_encrypted,
        r.cedula_masked, r.cedula_official_name || '',
        r.cedula_photo_id || null, r.cedula_ocr_text || '', r.cedula_verified_source || 'manual_admin',
        r.id_document_country || r.country_code || 'DO', r.id_document_type || 'national_id',
        Boolean(r.face_verified), r.face_match_pct || null,
        r.ip_address || '',
      ]
    );
    await client.query(
      `UPDATE registration_requests SET status = 'approved', approved_user_id = $2, review_note = $3, reviewed_at = NOW() WHERE id = $1`,
      [reqId, ins.rows[0].id, String(req.body?.note || 'Aprobado en Credo Core OS').slice(0, 240)]
    );
    await client.query('COMMIT');
    apiCache.invalidate('users:');
    apiCache.invalidate('stats:');
    await writeAdminAudit({
      admin: req.admin,
      action: 'registration.approved',
      targetType: 'registration_request',
      targetId: String(reqId),
      after: { email: r.email, rank: r.ecclesiastical_rank, user_id: ins.rows[0].id },
      ip: getClientIp(req),
    });
    return res.json({ ok: true, user_id: ins.rows[0].id });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

router.post('/registration-requests/:id/reject', async (req, res) => {
  try {
    const reqId = Number(req.params.id);
    const { rows } = await pool.query(
      `UPDATE registration_requests SET status = 'rejected', review_note = $2, reviewed_at = NOW() WHERE id = $1 RETURNING id, email, full_name`,
      [reqId, String(req.body?.note || 'Rechazado en Credo Core OS').slice(0, 240)]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Solicitud no encontrada.' });
    await writeAdminAudit({
      admin: req.admin,
      action: 'registration.rejected',
      targetType: 'registration_request',
      targetId: String(reqId),
      after: rows[0],
      ip: getClientIp(req),
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// MODULE 4: CONTENT, MEDIA, LIVE STREAMS, MODERATION & DAILY EDITORIAL
// ============================================================================
router.get('/content', async (req, res) => {
  try {
    const { kind = 'all', q = '' } = req.query;
    const clauses = [];
    const params = [];
    if (kind === 'video') clauses.push(`(p.media_kind = 'video' OR p.video_url <> '' OR p.youtube_id <> '')`);
    else if (kind === 'photo') clauses.push(`(p.media_kind = 'photo' OR (p.image_url <> '' AND p.media_kind <> 'video'))`);
    else if (kind === 'article') clauses.push(`p.media_kind = 'article' AND p.image_url = '' AND p.video_url = ''`);
    else if (kind === 'hidden') clauses.push(`p.is_hidden = TRUE`);

    if (String(q).trim()) {
      params.push(`%${String(q).trim()}%`);
      clauses.push(`(p.title ILIKE $${params.length} OR p.content ILIKE $${params.length} OR u.full_name ILIKE $${params.length})`);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const [postsRes, prayersRes] = await Promise.all([
      pool.query(
        `SELECT p.id, p.post_type, p.title, p.content, p.image_url, p.video_url, p.youtube_id, p.video_duration,
                p.media_kind, p.scripture_ref, p.is_pinned, p.comments_disabled, p.is_hidden,
                p.amen_count, p.comments_count, p.created_at,
                u.id AS author_id, u.full_name AS author_name, u.username AS author_username,
                COALESCE(m.size_bytes, 0)::bigint AS media_bytes
           FROM posts p
           JOIN users u ON u.id = p.author_id
           LEFT JOIN media_objects m ON (m.public_url = p.video_url OR m.public_url = p.image_url) AND m.status = 'ready'
          ${where}
          ORDER BY p.is_pinned DESC, p.created_at DESC
          LIMIT 120`,
        params
      ),
      pool.query(
        `SELECT id, author_display, category, is_urgent, content, prayers_count, created_at
           FROM prayer_intentions ORDER BY created_at DESC LIMIT 40`
      ),
    ]);
    return res.json({ posts: postsRes.rows, prayers: prayersRes.rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.patch('/content/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { is_pinned, comments_disabled, is_hidden } = req.body || {};
    const { rows } = await pool.query(
      `UPDATE posts SET
         is_pinned = COALESCE($2, is_pinned),
         comments_disabled = COALESCE($3, comments_disabled),
         is_hidden = COALESCE($4, is_hidden)
       WHERE id = $1
       RETURNING id, title, is_pinned, comments_disabled, is_hidden`,
      [
        id,
        typeof is_pinned === 'boolean' ? is_pinned : null,
        typeof comments_disabled === 'boolean' ? comments_disabled : null,
        typeof is_hidden === 'boolean' ? is_hidden : null,
      ]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Publicación no encontrada' });
    apiCache.invalidate('posts:');
    apiCache.invalidate('vids:');
    await writeAdminAudit({
      admin: req.admin,
      action: 'content.updated',
      targetType: 'post',
      targetId: String(id),
      after: rows[0],
      ip: getClientIp(req),
    });
    return res.json({ post: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/content/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await pool.query(`DELETE FROM posts WHERE id = $1 RETURNING id, title, image_url, video_url`, [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Publicación no encontrada' });
    if (rows[0].image_url) await deleteEdgeMediaByUrl(rows[0].image_url);
    if (rows[0].video_url) await deleteEdgeMediaByUrl(rows[0].video_url);
    apiCache.invalidate('posts:');
    apiCache.invalidate('vids:');
    apiCache.invalidate('stats:');
    await writeAdminAudit({
      admin: req.admin,
      action: 'content.deleted_with_storage',
      targetType: 'post',
      targetId: String(id),
      before: rows[0],
      ip: getClientIp(req),
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/prayers/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await pool.query('DELETE FROM prayer_intentions WHERE id = $1', [id]);
    await writeAdminAudit({ admin: req.admin, action: 'prayer.deleted', targetType: 'prayer', targetId: String(id), ip: getClientIp(req) });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Live Streams Console
router.get('/live', async (_req, res) => {
  const { rows } = await pool.query(`SELECT * FROM live_channels ORDER BY is_hero DESC, sort_order ASC, id ASC`);
  return res.json({ channels: rows });
});

router.post('/live/:id/pin', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await pool.query(`UPDATE live_channels SET is_hero = (id = $1), sort_order = CASE WHEN id = $1 THEN 0 ELSE GREATEST(sort_order, 1) END`, [id]);
    apiCache.invalidate('live:');
    await writeAdminAudit({ admin: req.admin, action: 'live.pinned_first', targetType: 'live_channel', targetId: String(id), ip: getClientIp(req) });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/live/:id/highlight', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const chRes = await pool.query('SELECT * FROM live_channels WHERE id = $1 LIMIT 1', [id]);
    const ch = chRes.rows[0];
    if (!ch) return res.status(404).json({ error: 'Canal no encontrado' });

    const title = `🔴 En Vivo Ahora: ${ch.name}`;
    const body = ch.current_program || ch.tagline || 'Únete a la transmisión en vivo en Credo.';
    const uRes = await pool.query(`SELECT id FROM users WHERE COALESCE(account_status, 'active') = 'active'`);
    const brRes = await pool.query(
      `INSERT INTO push_broadcasts (title, body, deep_link, segment_filter, sent_count, created_by)
       VALUES ($1,$2,'#/explore?filter=live','{"audience":"all"}'::jsonb,$3,$4) RETURNING id`,
      [title, body, uRes.rows.length, req.admin.id]
    );
    for (const u of uRes.rows) {
      await pool.query(
        `INSERT INTO user_notifications (user_id, broadcast_id, kind, title, body, deep_link) VALUES ($1,$2,'live',$3,$4,'#/explore?filter=live')`,
        [u.id, brRes.rows[0].id, title, body]
      );
    }
    await writeAdminAudit({ admin: req.admin, action: 'live.highlighted_push', targetType: 'live_channel', targetId: String(id), after: { sent: uRes.rows.length }, ip: getClientIp(req) });
    return res.json({ ok: true, sent: uRes.rows.length });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/live/:id/cut', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { is_live } = req.body || {};
    const nextLive = typeof is_live === 'boolean' ? is_live : false;
    const { rows } = await pool.query(`UPDATE live_channels SET is_live = $2 WHERE id = $1 RETURNING *`, [id, nextLive]);
    if (!rows[0]) return res.status(404).json({ error: 'Canal no encontrado' });
    apiCache.invalidate('live:');
    await writeAdminAudit({
      admin: req.admin,
      action: nextLive ? 'live.restored' : 'live.cut_emergency',
      targetType: 'live_channel',
      targetId: String(id),
      after: { is_live: nextLive },
      ip: getClientIp(req),
    });
    return res.json({ channel: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Moderation Queue & Banned Words
router.get('/moderation/reports', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.*,
              rep.username AS reporter_username, rep.full_name AS reporter_name,
              p.title AS post_title, p.content AS post_content, p.author_id AS post_author_id,
              u.username AS target_username, u.full_name AS target_full_name
         FROM content_reports r
         LEFT JOIN users rep ON rep.id = r.reporter_id
         LEFT JOIN posts p ON r.target_type = 'post' AND p.id = r.target_id
         LEFT JOIN users u ON (r.target_type = 'user' AND u.id = r.target_id) OR (r.target_type = 'post' AND u.id = p.author_id)
        ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
        LIMIT 120`
    );
    const bannedWords = getAllSettings().banned_words?.words || [];
    return res.json({ reports: rows, banned_words: bannedWords });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/moderation/reports/:id/resolve', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { resolution = 'dismiss', note = '' } = req.body || {};
    const repRes = await pool.query('SELECT * FROM content_reports WHERE id = $1 LIMIT 1', [id]);
    const r = repRes.rows[0];
    if (!r) return res.status(404).json({ error: 'Reporte no encontrado' });

    let authorId = r.target_type === 'user' ? r.target_id : null;
    if (r.target_type === 'post') {
      const pRes = await pool.query('SELECT author_id FROM posts WHERE id = $1', [r.target_id]);
      authorId = pRes.rows[0]?.author_id || null;
    }

    if (resolution === 'delete_warn' && r.target_type === 'post') {
      await pool.query('DELETE FROM posts WHERE id = $1', [r.target_id]);
      apiCache.invalidate('posts:');
      if (authorId) {
        await pool.query(
          `INSERT INTO user_notifications (user_id, kind, title, body) VALUES ($1,'warning','Contenido eliminado por moderación',$2)`,
          [authorId, note || 'Tu publicación fue eliminada por incumplir las normas de la comunidad.']
        );
      }
    } else if (resolution === 'shadowban' && authorId) {
      await pool.query(`UPDATE users SET moderation_status = 'shadowbanned', moderation_reason = $2 WHERE id = $1`, [authorId, note || r.reason]);
      apiCache.invalidate('posts:');
    } else if (resolution === 'ban' && authorId) {
      await pool.query(`UPDATE users SET moderation_status = 'banned', account_status = 'suspended', moderation_reason = $2, token_version = COALESCE(token_version,1)+1 WHERE id = $1`, [authorId, note || r.reason]);
      evictSessionsForUserOrIp({ userId: authorId });
      apiCache.invalidate('users:');
      apiCache.invalidate('posts:');
    }

    await pool.query(
      `UPDATE content_reports SET status = $2, resolved_by = $3, resolution_note = $4, resolved_at = NOW() WHERE id = $1`,
      [id, resolution === 'dismiss' ? 'dismissed' : 'actioned', req.admin.id, String(note || resolution).slice(0, 240)]
    );
    await writeAdminAudit({ admin: req.admin, action: `moderation.${resolution}`, targetType: 'content_report', targetId: String(id), after: { resolution, note, authorId }, ip: getClientIp(req) });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.put('/moderation/banned-words', async (req, res) => {
  try {
    const words = Array.isArray(req.body?.words)
      ? req.body.words.map((w) => String(w || '').trim().toLowerCase()).filter(Boolean).slice(0, 300)
      : String(req.body?.words || '').split(/[,\n]+/).map((w) => w.trim().toLowerCase()).filter(Boolean).slice(0, 300);
    await setSetting('banned_words', { words }, req.admin);
    await writeAdminAudit({ admin: req.admin, action: 'moderation.banned_words_updated', targetType: 'system_settings', targetId: 'banned_words', after: { count: words.length }, ip: getClientIp(req) });
    return res.json({ ok: true, words });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Editorial Manager (Daily Gospel / Official Platform Announcements)
router.get('/editorial', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT id, post_type, title, content, scripture_ref, image_url, is_pinned, created_at
       FROM posts
      WHERE post_type IN ('reflection', 'announcement', 'homily')
      ORDER BY is_pinned DESC, created_at DESC LIMIT 30`
  );
  return res.json({ posts: rows });
});

router.post('/editorial', async (req, res) => {
  try {
    const { title, content, scripture_ref = '', image_url = '', post_type = 'reflection', is_pinned = true } = req.body || {};
    if (!String(title || '').trim() || !String(content || '').trim()) {
      return res.status(400).json({ error: 'Título y contenido son obligatorios.' });
    }
    let authorId = req.admin.id;
    if (!authorId) {
      const ceoRes = await pool.query(`SELECT id FROM users WHERE is_ceo = TRUE ORDER BY id ASC LIMIT 1`);
      authorId = ceoRes.rows[0]?.id || null;
      if (!authorId) {
        return res.status(400).json({ error: 'No hay cuenta editorial institucional disponible para firmar la publicación.' });
      }
    }
    const { rows } = await pool.query(
      `INSERT INTO posts (author_id, post_type, title, content, scripture_ref, image_url, media_kind, is_pinned)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        authorId,
        ['reflection', 'announcement', 'homily'].includes(post_type) ? post_type : 'reflection',
        String(title).trim().slice(0, 180),
        String(content).trim().slice(0, 4000),
        String(scripture_ref).trim().slice(0, 120),
        String(image_url).trim().slice(0, 500),
        image_url ? 'photo' : 'article',
        Boolean(is_pinned),
      ]
    );
    apiCache.invalidate('posts:');
    await writeAdminAudit({ admin: req.admin, action: 'editorial.published', targetType: 'post', targetId: String(rows[0].id), after: { title }, ip: getClientIp(req) });
    return res.status(201).json({ post: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// MODULE 5: FINANCE, ACCOUNTING, CLIENT CAMPAIGNS, PAYPAL WEBHOOKS & CRM
// ============================================================================
router.get('/finance/overview', async (_req, res) => {
  try {
    const [mrrRes, revRes, churnRes, byPlanRes, monthlyRes, txRes] = await Promise.all([
      pool.query(`
        SELECT COALESCE(SUM(
          CASE WHEN s.billing_cycle = 'annual' THEN ROUND(p.price_annual_cents / 12.0)
               ELSE p.price_monthly_cents END
        ), 0)::bigint AS mrr_cents,
        COUNT(*)::int AS active_subs
        FROM subscriptions s
        JOIN subscription_plans p ON p.sku = s.plan_sku
        WHERE s.status = 'active'
          AND s.paypal_subscription_id NOT LIKE 'MANUAL-%'
          AND (s.current_period_end IS NULL OR s.current_period_end > NOW() - INTERVAL '2 days')
      `),
      pool.query(`
        SELECT
          COALESCE(SUM(amount_cents) FILTER (WHERE created_at >= CURRENT_DATE), 0)::bigint AS today_cents,
          COALESCE(SUM(amount_cents) FILTER (WHERE date_trunc('month', created_at) = date_trunc('month', NOW())), 0)::bigint AS month_cents,
          COALESCE(SUM(amount_cents), 0)::bigint AS all_time_cents,
          COALESCE(SUM(amount_cents) FILTER (WHERE plan_sku = 'campaign_reach'), 0)::bigint AS campaigns_cents
        FROM billing_transactions
        WHERE status IN ('completed', 'succeeded')
      `),
      pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'active' AND created_at > NOW() - INTERVAL '30 days')::int AS new_30d,
          COUNT(*) FILTER (WHERE status IN ('cancelled', 'expired', 'suspended') AND updated_at > NOW() - INTERVAL '30 days')::int AS churn_30d
        FROM subscriptions
      `),
      pool.query(`
        SELECT COALESCE(NULLIF(plan_sku, ''), 'other') AS plan_sku,
               COUNT(*)::int AS tx_count,
               COALESCE(SUM(amount_cents), 0)::bigint AS total_cents
          FROM billing_transactions
         WHERE status IN ('completed', 'succeeded')
         GROUP BY plan_sku
         ORDER BY total_cents DESC
      `),
      pool.query(`
        WITH months AS (
          SELECT generate_series(date_trunc('month', NOW()) - INTERVAL '5 months', date_trunc('month', NOW()), '1 month') AS m
        )
        SELECT to_char(months.m, 'YYYY-MM') AS month,
               COALESCE(SUM(bt.amount_cents), 0)::bigint AS cents
          FROM months
          LEFT JOIN billing_transactions bt
            ON date_trunc('month', bt.created_at) = months.m AND bt.status IN ('completed', 'succeeded')
         GROUP BY months.m
         ORDER BY months.m ASC
      `),
      pool.query(`
        SELECT bt.*, u.username, u.full_name, u.email
          FROM billing_transactions bt
          LEFT JOIN users u ON u.id = bt.user_id
         ORDER BY bt.created_at DESC
         LIMIT 100
      `),
    ]);

    const mrrCents = Number(mrrRes.rows[0]?.mrr_cents || 0);
    const rev = revRes.rows[0] || {};
    const ch = churnRes.rows[0] || {};

    return res.json({
      kpis: {
        mrr_usd: Number((mrrCents / 100).toFixed(2)),
        arr_usd: Number(((mrrCents * 12) / 100).toFixed(2)),
        today_usd: Number((Number(rev.today_cents || 0) / 100).toFixed(2)),
        month_usd: Number((Number(rev.month_cents || 0) / 100).toFixed(2)),
        all_time_usd: Number((Number(rev.all_time_cents || 0) / 100).toFixed(2)),
        campaigns_usd: Number((Number(rev.campaigns_cents || 0) / 100).toFixed(2)),
        active_subs: Number(mrrRes.rows[0]?.active_subs || 0),
        new_subs_30d: Number(ch.new_30d || 0),
        churn_30d: Number(ch.churn_30d || 0),
      },
      by_plan: byPlanRes.rows.map((r) => ({ ...r, total_usd: Number((Number(r.total_cents) / 100).toFixed(2)) })),
      monthly_series: monthlyRes.rows.map((r) => ({ month: r.month, usd: Number((Number(r.cents) / 100).toFixed(2)) })),
      transactions: txRes.rows,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/finance/export.csv', async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT bt.id, bt.created_at, u.email, u.full_name, bt.plan_sku, bt.amount_cents, bt.currency, bt.status, bt.paypal_sale_id, bt.description
         FROM billing_transactions bt LEFT JOIN users u ON u.id = bt.user_id
        ORDER BY bt.created_at DESC LIMIT 2000`
    );
    const header = 'id,fecha,email,cliente,plan,monto_usd,moneda,estado,paypal_sale_id,descripcion';
    const lines = rows.map((r) =>
      [r.id, r.created_at?.toISOString?.() || r.created_at, r.email, r.full_name, r.plan_sku, (Number(r.amount_cents || 0) / 100).toFixed(2), r.currency, r.status, r.paypal_sale_id, r.description].map(CSV_ESCAPE).join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="credo-contabilidad.csv"');
    return res.send([header, ...lines].join('\n'));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// PDF INVOICES SYSTEM (Hostinger SSD Archive + sends@credoapp.tech -> paulinosstudios@gmail.com)
// ============================================================================
router.get('/invoices', async (req, res) => {
  try {
    await ensureInvoicesSchema();
    const q = String(req.query?.q || '').trim();
    const status = String(req.query?.status || 'all').trim().toLowerCase();
    const limit = Math.min(Math.max(Number(req.query?.limit || 100), 1), 250);

    const clauses = [];
    const params = [];
    if (['paid', 'refunded', 'void', 'pending'].includes(status)) {
      params.push(status);
      clauses.push(`i.status = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      const idx = params.length;
      clauses.push(
        `(i.invoice_number ILIKE $${idx} OR i.customer_name ILIKE $${idx} OR i.customer_email ILIKE $${idx} OR i.customer_username ILIKE $${idx} OR i.concept ILIKE $${idx} OR i.provider_reference ILIKE $${idx})`
      );
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);

    const [listRes, kpiRes] = await Promise.all([
      pool.query(
        `SELECT i.id, i.invoice_number, i.billing_transaction_id, i.user_id, i.organization_id,
                i.customer_name, i.customer_email, i.customer_username, i.organization_name,
                i.plan_sku, i.concept, i.line_items, i.subtotal_cents, i.tax_cents, i.total_cents,
                i.currency, i.status, i.provider, i.provider_reference,
                i.ssd_path, i.ssd_json_path, i.pdf_size_bytes, i.pdf_sha256,
                i.emailed_owner_at, i.emailed_owner_to, i.emailed_customer_at, i.emailed_customer_to,
                i.email_last_error, i.notes, i.issued_at, i.created_at
           FROM invoices i
           ${whereSql}
          ORDER BY i.issued_at DESC, i.id DESC
          LIMIT $${params.length}`,
        params
      ),
      pool.query(`
        SELECT
          COUNT(*)::int AS total_count,
          COUNT(*) FILTER (WHERE status = 'paid')::int AS paid_count,
          COALESCE(SUM(total_cents) FILTER (WHERE status = 'paid'), 0)::bigint AS paid_cents,
          COALESCE(SUM(total_cents) FILTER (WHERE status = 'paid' AND date_trunc('month', issued_at) = date_trunc('month', NOW())), 0)::bigint AS month_cents,
          COUNT(*) FILTER (WHERE emailed_owner_at IS NOT NULL)::int AS emailed_owner_count
        FROM invoices
      `),
    ]);

    const k = kpiRes.rows[0] || {};
    return res.json({
      kpis: {
        total_count: Number(k.total_count || 0),
        paid_count: Number(k.paid_count || 0),
        paid_usd: Number((Number(k.paid_cents || 0) / 100).toFixed(2)),
        month_usd: Number((Number(k.month_cents || 0) / 100).toFixed(2)),
        emailed_owner_count: Number(k.emailed_owner_count || 0),
      },
      storage: getInvoicesStorageHealth(),
      owner_email: OWNER_INVOICE_EMAIL,
      invoices: listRes.rows,
    });
  } catch (err) {
    console.error('[admin/invoices/list]', err);
    return res.status(500).json({ error: err.message });
  }
});

router.get('/invoices/export.csv', async (_req, res) => {
  try {
    await ensureInvoicesSchema();
    const { rows } = await pool.query(
      `SELECT invoice_number, issued_at, customer_name, customer_email, customer_username,
              plan_sku, concept, subtotal_cents, tax_cents, total_cents, currency, status,
              provider, provider_reference, ssd_path, emailed_owner_to, emailed_owner_at
         FROM invoices
        ORDER BY issued_at DESC, id DESC
        LIMIT 5000`
    );
    const header =
      'numero,fecha,cliente,email,usuario,plan,concepto,subtotal_usd,impuesto_usd,total_usd,moneda,estado,proveedor,referencia,archivo_ssd,correo_ceo,enviado_ceo_en';
    const lines = rows.map((r) =>
      [
        r.invoice_number,
        r.issued_at?.toISOString?.() || r.issued_at,
        r.customer_name,
        r.customer_email,
        r.customer_username,
        r.plan_sku,
        r.concept,
        (Number(r.subtotal_cents || 0) / 100).toFixed(2),
        (Number(r.tax_cents || 0) / 100).toFixed(2),
        (Number(r.total_cents || 0) / 100).toFixed(2),
        r.currency,
        r.status,
        r.provider,
        r.provider_reference,
        r.ssd_path,
        r.emailed_owner_to,
        r.emailed_owner_at?.toISOString?.() || r.emailed_owner_at || '',
      ]
        .map(CSV_ESCAPE)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="credo-facturas.csv"');
    return res.send([header, ...lines].join('\n'));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/invoices', async (req, res) => {
  try {
    await ensureInvoicesSchema();
    const body = req.body || {};
    const amountUsd = Number(body.amount_usd);
    const taxUsd = Math.max(0, Number(body.tax_usd || 0));
    if (!Number.isFinite(amountUsd) || amountUsd < 0) {
      return res.status(400).json({ error: 'Ingresa un monto USD válido.' });
    }
    const concept = String(body.concept || '').trim();
    if (!concept) {
      return res.status(400).json({ error: 'El concepto o descripción de la factura es obligatorio.' });
    }

    let userId = body.user_id ? Number(body.user_id) : null;
    let customerName = String(body.customer_name || '').trim();
    let customerEmail = String(body.customer_email || '').trim().toLowerCase();
    let customerUsername = String(body.customer_username || '').replace(/^@/, '').trim();

    if (userId || customerUsername || (!customerName && customerEmail)) {
      const lookup = await pool.query(
        `SELECT id, full_name, email, username
           FROM users
          WHERE ($1::int IS NOT NULL AND id = $1)
             OR ($2 <> '' AND LOWER(username) = LOWER($2))
             OR ($3 <> '' AND LOWER(email) = LOWER($3))
          LIMIT 1`,
        [Number.isInteger(userId) ? userId : null, customerUsername, customerEmail]
      );
      if (lookup.rows[0]) {
        const u = lookup.rows[0];
        userId = u.id;
        if (!customerName) customerName = u.full_name || u.username;
        if (!customerEmail && u.email && !/@prereg\.credoapp\.tech$/i.test(u.email)) customerEmail = u.email;
        if (!customerUsername) customerUsername = u.username || '';
      }
    }

    if (!customerName) {
      return res.status(400).json({ error: 'Ingresa el nombre del cliente o un @usuario válido.' });
    }

    const subtotalCents = Math.round(amountUsd * 100);
    const taxCents = Math.round(taxUsd * 100);
    const totalCents = subtotalCents + taxCents;

    const result = await createAndDispatchInvoice({
      userId,
      customerName,
      customerEmail,
      customerUsername,
      organizationName: String(body.organization_name || '').trim(),
      planSku: String(body.plan_sku || 'custom').trim(),
      concept,
      subtotalCents,
      taxCents,
      totalCents,
      currency: String(body.currency || 'USD').trim().toUpperCase(),
      status: ['paid', 'pending', 'refunded', 'void'].includes(String(body.status || 'paid'))
        ? String(body.status || 'paid')
        : 'paid',
      provider: String(body.provider || 'Facturación Credo').trim(),
      providerReference: String(body.provider_reference || '').trim(),
      notes: String(body.notes || '').trim(),
      sendToOwner: body.send_to_owner !== false,
      sendToCustomer: Boolean(body.send_to_customer),
    });

    const inv = result.invoice;
    await writeAdminAudit({
      admin: req.admin,
      action: 'invoice.issued',
      targetType: 'invoice',
      targetId: String(inv.id),
      after: {
        invoice_number: inv.invoice_number,
        total_cents: inv.total_cents,
        customer_name: inv.customer_name,
        ssd_path: inv.ssd_path,
        emailed_owner_to: inv.emailed_owner_to,
      },
      ip: getClientIp(req),
    });

    const { pdf_data: _omit, ...safeInvoice } = inv;
    return res.status(201).json({
      ok: true,
      invoice: safeInvoice,
      email_errors: result.email_errors || [],
    });
  } catch (err) {
    console.error('[admin/invoices/create]', err);
    return res.status(500).json({ error: err.message });
  }
});

router.get('/invoices/:id/pdf', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ID inválido.' });
    const loaded = await readInvoicePdf(id);
    if (!loaded) return res.status(404).json({ error: 'Factura no encontrada.' });
    const filename = `${loaded.invoice.invoice_number}.pdf`;
    const disp = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disp}; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Credo-Invoice-Source', loaded.source);
    return res.send(loaded.pdfBuffer);
  } catch (err) {
    console.error('[admin/invoices/pdf]', err);
    return res.status(500).json({ error: err.message });
  }
});

router.post('/invoices/:id/resend', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ID inválido.' });
    const target = String(req.body?.target || 'owner').trim().toLowerCase();
    const customEmail = String(req.body?.email || '').trim();
    const out = await resendInvoiceEmail(id, { target, customEmail });
    await writeAdminAudit({
      admin: req.admin,
      action: 'invoice.resent_email',
      targetType: 'invoice',
      targetId: String(id),
      after: out,
      ip: getClientIp(req),
    });
    return res.json(out);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

router.post('/invoices/:id/status', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'ID inválido.' });
    const nextStatus = String(req.body?.status || '').trim().toLowerCase();
    const updated = await updateInvoiceStatus(id, nextStatus);
    await writeAdminAudit({
      admin: req.admin,
      action: 'invoice.status_updated',
      targetType: 'invoice',
      targetId: String(id),
      after: { invoice_number: updated.invoice_number, status: updated.status },
      ip: getClientIp(req),
    });
    const { pdf_data: _omit, ...safeInvoice } = updated;
    return res.json({ ok: true, invoice: safeInvoice });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// Client Campaigns Monitor & Credo Core OS Advertising Approval Queue
router.get('/campaigns', async (req, res) => {
  try {
    const { filter = 'all', q = '' } = req.query || {};
    const clauses = [];
    const params = [];

    if (filter === 'pending_paid') {
      clauses.push(`(c.payment_status IN ('paid', 'comped') AND (COALESCE(c.admin_approval_status, 'pending') = 'pending' OR c.status = 'pending_approval'))`);
    } else if (filter === 'active') {
      clauses.push(`(c.status = 'active' AND COALESCE(c.admin_approval_status, 'pending') = 'approved')`);
    } else if (filter === 'rejected') {
      clauses.push(`(COALESCE(c.admin_approval_status, 'pending') = 'rejected' OR c.status = 'rejected')`);
    } else if (filter === 'unpaid') {
      clauses.push(`c.payment_status = 'unpaid'`);
    } else if (filter === 'paused') {
      clauses.push(`c.status = 'paused'`);
    }

    if (String(q || '').trim()) {
      params.push(`%${String(q).trim()}%`);
      const idx = params.length;
      clauses.push(
        `(c.title ILIKE $${idx} OR c.body ILIKE $${idx} OR o.name ILIKE $${idx} OR u.username ILIKE $${idx} OR u.full_name ILIKE $${idx} OR c.whop_payment_id ILIKE $${idx} OR c.paypal_capture_id ILIKE $${idx})`
      );
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const [listRes, summaryRes] = await Promise.all([
      pool.query(
        `SELECT c.*,
                o.name AS org_name, o.slug AS org_slug, o.avatar_url AS org_avatar_url,
                o.avatar_color AS org_avatar_color, o.badge_type AS org_badge_type,
                u.username AS creator_username, u.full_name AS creator_full_name,
                u.email AS creator_email, u.avatar_url AS creator_avatar_url,
                rev.username AS reviewer_username, rev.full_name AS reviewer_full_name,
                CASE WHEN c.impressions_served > 0
                     THEN ROUND((c.clicks_count::numeric / c.impressions_served::numeric) * 100, 2)
                     ELSE 0 END AS ctr
           FROM campaigns c
           LEFT JOIN organizations o ON o.id = c.organization_id
           LEFT JOIN users u ON u.id = c.creator_user_id
           LEFT JOIN users rev ON rev.id = c.admin_reviewed_by
           ${whereSql}
          ORDER BY
            CASE
              WHEN c.payment_status IN ('paid', 'comped') AND COALESCE(c.admin_approval_status, 'pending') = 'pending' THEN 0
              WHEN c.status = 'pending_approval' THEN 1
              WHEN c.status = 'active' THEN 2
              ELSE 3
            END ASC,
            c.created_at DESC
          LIMIT 200`,
        params
      ),
      pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE payment_status IN ('paid', 'comped') AND (COALESCE(admin_approval_status, 'pending') = 'pending' OR status = 'pending_approval'))::int AS pending_paid,
          COUNT(*) FILTER (WHERE status = 'active' AND COALESCE(admin_approval_status, 'pending') = 'approved')::int AS active_live,
          COUNT(*) FILTER (WHERE COALESCE(admin_approval_status, 'pending') = 'rejected' OR status = 'rejected')::int AS rejected,
          COUNT(*) FILTER (WHERE payment_status = 'unpaid')::int AS unpaid_drafts,
          COUNT(*)::int AS total_all,
          COALESCE(SUM(total_budget_cents) FILTER (WHERE payment_status = 'paid'), 0)::bigint AS paid_revenue_cents
        FROM campaigns
      `),
    ]);

    const s = summaryRes.rows[0] || {};
    return res.json({
      campaigns: listRes.rows,
      summary: {
        pending_paid: Number(s.pending_paid || 0),
        active_live: Number(s.active_live || 0),
        rejected: Number(s.rejected || 0),
        unpaid_drafts: Number(s.unpaid_drafts || 0),
        total_all: Number(s.total_all || 0),
        paid_revenue_usd: Number((Number(s.paid_revenue_cents || 0) / 100).toFixed(2)),
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Dedicated Credo Core OS Advertising Moderation Decision (Approve & Publish / Reject with Reason / Pause)
router.post('/campaigns/:id/review', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const prev = await pool.query('SELECT * FROM campaigns WHERE id = $1 LIMIT 1', [id]);
    const camp = prev.rows[0];
    if (!camp) return res.status(404).json({ error: 'Campaña publicitaria no encontrada.' });

    const decision = String(req.body?.decision || '').trim().toLowerCase();
    const cleanNote = String(req.body?.note || '').trim().slice(0, 500);
    const compIfUnpaid = req.body?.comp_if_unpaid === true;

    if (!['approve', 'reject', 'pause'].includes(decision)) {
      return res.status(400).json({ error: 'Decisión inválida. Usa approve, reject o pause.' });
    }

    let updatedRow = null;

    if (decision === 'approve') {
      const isPaidOrComped = camp.payment_status === 'paid' || camp.payment_status === 'comped';
      if (!isPaidOrComped && !compIfUnpaid) {
        return res.status(400).json({
          error: 'Esta campaña aún no registra pago confirmado en Whop ni PayPal. Si deseas publicarla sin cobro, activa Cortesía Institucional.',
        });
      }
      const durationDays = Math.max(1, Math.min(90, Number(camp.duration_days || 1)));
      const upd = await pool.query(
        `UPDATE campaigns
            SET admin_approval_status = 'approved',
                status = 'active',
                payment_status = CASE WHEN payment_status IN ('paid', 'comped') THEN payment_status ELSE 'comped' END,
                admin_reviewed_by = $2,
                admin_reviewed_at = NOW(),
                admin_review_note = $3,
                starts_at = GREATEST(COALESCE(starts_at, NOW()), NOW()),
                ends_at = GREATEST(COALESCE(starts_at, NOW()), NOW()) + ($4::int * INTERVAL '1 day'),
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, req.admin.id, cleanNote || 'Aprobado por Credo Core OS', durationDays]
      );
      updatedRow = upd.rows[0];

      if (camp.creator_user_id) {
        await pool
          .query(
            `INSERT INTO user_notifications (user_id, kind, title, body, deep_link)
             VALUES ($1, 'campaign_approved', $2, $3, '#/studio/campaigns')`,
            [
              camp.creator_user_id,
              '¡Tu anuncio fue aprobado por Credo OS!',
              `Tu campaña "${String(camp.title || '').slice(0, 80)}" ya está activa en el feed público con ${Number(camp.impressions_allocated || 0).toLocaleString('es-DO')} personas de alcance garantizado.${cleanNote ? ` Nota: ${cleanNote}` : ''}`,
            ]
          )
          .catch(() => {});
      }
    } else if (decision === 'reject') {
      if (!cleanNote) {
        return res.status(400).json({ error: 'Indica el motivo de rechazo para informar al anunciante.' });
      }
      const upd = await pool.query(
        `UPDATE campaigns
            SET admin_approval_status = 'rejected',
                status = 'rejected',
                admin_reviewed_by = $2,
                admin_reviewed_at = NOW(),
                admin_review_note = $3,
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, req.admin.id, cleanNote]
      );
      updatedRow = upd.rows[0];

      if (camp.creator_user_id) {
        await pool
          .query(
            `INSERT INTO user_notifications (user_id, kind, title, body, deep_link)
             VALUES ($1, 'campaign_rejected', $2, $3, '#/studio/campaigns')`,
            [
              camp.creator_user_id,
              'Anuncio no aprobado por Credo OS',
              `Tu campaña "${String(camp.title || '').slice(0, 80)}" no superó la revisión editorial. Motivo: ${cleanNote}`,
            ]
          )
          .catch(() => {});
      }
    } else if (decision === 'pause') {
      const upd = await pool.query(
        `UPDATE campaigns
            SET status = 'paused',
                admin_reviewed_by = $2,
                admin_reviewed_at = NOW(),
                admin_review_note = COALESCE(NULLIF($3, ''), admin_review_note),
                updated_at = NOW()
          WHERE id = $1
          RETURNING *`,
        [id, req.admin.id, cleanNote]
      );
      updatedRow = upd.rows[0];
    }

    apiCache.invalidate('posts:');
    try { require('../services/liveTelemetry').invalidateInventoryCache?.(); } catch {}
    await writeAdminAudit({
      admin: req.admin,
      action: `campaign.credo_os_${decision}`,
      targetType: 'campaign',
      targetId: String(id),
      before: { status: camp.status, admin_approval_status: camp.admin_approval_status, payment_status: camp.payment_status },
      after: { status: updatedRow?.status, admin_approval_status: updatedRow?.admin_approval_status, note: cleanNote, comp_if_unpaid: compIfUnpaid },
      ip: getClientIp(req),
    });

    return res.json({ ok: true, campaign: updatedRow });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.patch('/campaigns/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const prev = await pool.query('SELECT * FROM campaigns WHERE id = $1', [id]);
    if (!prev.rows[0]) return res.status(404).json({ error: 'Campaña no encontrada' });
    const {
      status,
      impressions_allocated,
      payment_status,
      admin_approval_status,
      admin_review_note,
      title,
      body,
      media_url,
      cta_label,
      cta_url,
    } = req.body || {};

    const nextAdminApproval =
      admin_approval_status ||
      (status === 'active' ? 'approved' : status === 'rejected' ? 'rejected' : prev.rows[0].admin_approval_status || 'pending');

    const { rows } = await pool.query(
      `UPDATE campaigns SET
         status = COALESCE($2, status),
         impressions_allocated = COALESCE($3, impressions_allocated),
         payment_status = COALESCE($4, payment_status),
         admin_approval_status = COALESCE($5, admin_approval_status),
         admin_review_note = COALESCE($6, admin_review_note),
         title = COALESCE($7, title),
         body = COALESCE($8, body),
         media_url = COALESCE($9, media_url),
         cta_label = COALESCE($10, cta_label),
         cta_url = COALESCE($11, cta_url),
         admin_reviewed_by = $12,
         admin_reviewed_at = NOW(),
         updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        id,
        status || null,
        impressions_allocated ? Number(impressions_allocated) : null,
        payment_status || null,
        nextAdminApproval || null,
        admin_review_note !== undefined ? String(admin_review_note).slice(0, 500) : null,
        title !== undefined ? String(title).trim().slice(0, 140) : null,
        body !== undefined ? String(body).trim().slice(0, 1200) : null,
        media_url !== undefined ? String(media_url).trim().slice(0, 500) : null,
        cta_label !== undefined ? String(cta_label).trim().slice(0, 50) : null,
        cta_url !== undefined ? String(cta_url).trim().slice(0, 500) : null,
        req.admin.id,
      ]
    );
    apiCache.invalidate('posts:');
    try { require('../services/liveTelemetry').invalidateInventoryCache?.(); } catch {}
    await writeAdminAudit({ admin: req.admin, action: 'campaign.admin_updated', targetType: 'campaign', targetId: String(id), before: prev.rows[0], after: rows[0], ip: getClientIp(req) });
    return res.json({ campaign: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PayPal Webhook Inspector
router.get('/webhooks/paypal', async (_req, res) => {
  const { rows } = await pool.query(`SELECT * FROM paypal_webhook_events ORDER BY created_at DESC LIMIT 100`);
  return res.json({ events: rows });
});

router.post('/webhooks/paypal/:id/reprocess', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await pool.query('SELECT * FROM paypal_webhook_events WHERE id = $1 LIMIT 1', [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Evento webhook no encontrado' });

    const credoOne = require('./credoOne');
    let resultStatus = 200;
    let resultBody = {};
    const fakeRes = {
      status(code) { resultStatus = code; return this; },
      json(body) { resultBody = body; return this; },
    };
    await credoOne.handlePayPalWebhook(
      { body: rows[0].payload_json, headers: rows[0].headers_json || {}, _skipSignatureForAdminReplay: true },
      fakeRes
    );
    await pool.query(
      `UPDATE paypal_webhook_events SET status = $2, error_message = $3, processed_at = NOW() WHERE id = $1`,
      [id, resultStatus < 400 ? 'processed' : 'error', resultStatus < 400 ? '' : String(resultBody.error || '')]
    );
    await writeAdminAudit({ admin: req.admin, action: 'webhook.reprocessed', targetType: 'paypal_webhook', targetId: String(id), after: { resultStatus }, ip: getClientIp(req) });
    return res.json({ ok: resultStatus < 400, status: resultStatus, result: resultBody });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Whop Webhook Inspector + Runtime Config
router.get('/webhooks/whop', async (_req, res) => {
  const { rows } = await pool.query(`SELECT * FROM whop_webhook_events ORDER BY created_at DESC LIMIT 100`);
  return res.json({ events: rows });
});

router.post('/webhooks/whop/:id/reprocess', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { rows } = await pool.query('SELECT * FROM whop_webhook_events WHERE id = $1 LIMIT 1', [id]);
    if (!rows[0]) return res.status(404).json({ error: 'Evento webhook de Whop no encontrado' });

    const credoOne = require('./credoOne');
    let resultStatus = 200;
    let resultBody = {};
    const fakeRes = {
      status(code) { resultStatus = code; return this; },
      json(body) { resultBody = body; return this; },
    };
    await credoOne.handleWhopWebhook(
      { body: rows[0].payload_json, headers: rows[0].headers_json || {}, _skipSignatureForAdminReplay: true },
      fakeRes
    );
    await pool.query(
      `UPDATE whop_webhook_events SET status = $2, error_message = $3, processed_at = NOW() WHERE id = $1`,
      [id, resultStatus < 400 ? 'processed' : 'error', resultStatus < 400 ? '' : String(resultBody.error || '')]
    );
    await writeAdminAudit({ admin: req.admin, action: 'webhook.reprocessed', targetType: 'whop_webhook', targetId: String(id), after: { resultStatus }, ip: getClientIp(req) });
    return res.json({ ok: resultStatus < 400, status: resultStatus, result: resultBody });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/whop/test', async (_req, res) => {
  try {
    const { testWhopConnection, getWhopStatusSnapshot } = require('../services/whop');
    const result = await testWhopConnection();
    return res.status(result.ok ? 200 : 400).json({ ...result, snapshot: getWhopStatusSnapshot() });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/smtp/test', async (req, res) => {
  try {
    const mailer = require('../services/mailer');
    const check = await mailer.verifySmtpConnection();
    const to = String(req.body?.to || '').trim();
    if (to && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      await mailer.sendTestEmail({ to });
      return res.json({
        ok: true,
        verified: true,
        sent_to: to,
        from: check.from,
      });
    }
    return res.json({
      ok: true,
      verified: true,
      from: check.from,
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message || 'No se pudo conectar al servidor SMTP.' });
  }
});

// ============================================================================
// INSTITUTIONAL WEBMAIL CLIENT (sends@credoapp.tech · IMAP + Eternal HTML Design)
// ============================================================================
function parseCommaEmailList(raw) {
  const parts = String(raw || '')
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const valid = parts.filter((e) => emailRe.test(e));
  return { valid, invalidCount: parts.length - valid.length };
}

function buildAnnouncementLeadHtml(message) {
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const paragraphs = String(message || '')
    .split(/\r?\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return '<p style="margin:0;"></p>';
  return paragraphs
    .map(
      (p, idx) =>
        `<p style="margin:${idx === 0 ? '0' : '14px 0 0 0'};">${esc(p).replace(/\r?\n/g, '<br />')}</p>`
    )
    .join('');
}

router.get('/mail/folders', async (_req, res) => {
  try {
    const mailClient = require('../services/mailClient');
    const data = await mailClient.listFolders();
    return res.json(data);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'No se pudieron consultar las carpetas del buzón.' });
  }
});

router.get('/mail/messages', async (req, res) => {
  try {
    const mailClient = require('../services/mailClient');
    const data = await mailClient.listMessages({
      folder: req.query.folder || 'inbox',
      page: req.query.page || 1,
      limit: req.query.limit || 30,
      search: req.query.q || '',
    });
    return res.json(data);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'No se pudieron cargar los mensajes.' });
  }
});

router.get('/mail/messages/:uid', async (req, res) => {
  try {
    const mailClient = require('../services/mailClient');
    const msg = await mailClient.getMessage({
      folder: req.query.folder || 'inbox',
      uid: req.params.uid,
    });
    return res.json({ message: msg });
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'No se pudo leer el correo.' });
  }
});

router.patch('/mail/messages/:uid/flags', async (req, res) => {
  try {
    const mailClient = require('../services/mailClient');
    const out = await mailClient.setMessageFlags({
      folder: req.body?.folder || req.query.folder || 'inbox',
      uid: req.params.uid,
      seen: typeof req.body?.seen === 'boolean' ? req.body.seen : undefined,
      flagged: typeof req.body?.flagged === 'boolean' ? req.body.flagged : undefined,
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'No se pudo actualizar el estado del correo.' });
  }
});

router.delete('/mail/messages/:uid', async (req, res) => {
  try {
    const mailClient = require('../services/mailClient');
    const folder = String(req.query.folder || 'inbox');
    const permanent = String(req.query.permanent || '').toLowerCase() === 'true' || req.query.permanent === '1';
    const out = await mailClient.deleteMessage({
      folder,
      uid: req.params.uid,
      permanent,
    });
    await writeAdminAudit({
      admin: req.admin,
      action: out.action === 'deleted_permanently' ? 'mail.deleted_permanent' : 'mail.moved_trash',
      targetType: 'email_uid',
      targetId: `${folder}:${req.params.uid}`,
      ip: getClientIp(req),
    });
    return res.json(out);
  } catch (err) {
    return res.status(err.status || 500).json({ error: err.message || 'No se pudo eliminar el correo.' });
  }
});

router.post('/mail/preview', (req, res) => {
  try {
    const mailer = require('../services/mailer');
    const b = req.body || {};
    const subject = String(b.subject || 'Comunicado de Credo').trim();
    const eyebrow = String(b.eyebrow || 'Comunicado Oficial').trim().slice(0, 50);
    const title = String(b.title || subject || 'Credo').trim().slice(0, 140);
    const message = String(b.message || '').trim();
    const ctaUrl = String(b.cta_url || '').trim();
    const ctaLabel = String(b.cta_label || '').trim().slice(0, 50);
    const securityNote = String(b.security_note || '').trim().slice(0, 400);

    const html = mailer.wrapEmailShell({
      preheader: subject,
      eyebrow,
      title,
      leadHtml: buildAnnouncementLeadHtml(message || 'Vista previa de tu mensaje institucional.'),
      ctaUrl: /^https?:\/\//i.test(ctaUrl) ? ctaUrl : '',
      ctaLabel: /^https?:\/\//i.test(ctaUrl) ? ctaLabel : '',
      securityNote,
    });
    return res.json({ ok: true, html });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'No se pudo generar la vista previa.' });
  }
});

router.post('/mail/send', async (req, res) => {
  try {
    const mailer = require('../services/mailer');
    const mailClient = require('../services/mailClient');
    const b = req.body || {};
    const { valid: toList, invalidCount: toInvalid } = parseCommaEmailList(b.to);
    if (toList.length === 0 || toInvalid > 0) {
      return res.status(400).json({ error: 'Ingresa al menos un correo destinatario válido (separados por coma si son varios).' });
    }
    const { valid: ccList, invalidCount: ccInvalid } = parseCommaEmailList(b.cc);
    if (ccInvalid > 0) {
      return res.status(400).json({ error: 'Alguna dirección en CC no tiene formato válido.' });
    }

    const cleanSubject = String(b.subject || '').trim().slice(0, 200);
    const cleanMessage = String(b.message || '').trim();
    if (!cleanSubject) return res.status(400).json({ error: 'El asunto es obligatorio.' });
    if (!cleanMessage) return res.status(400).json({ error: 'El cuerpo del mensaje es obligatorio.' });

    const eyebrow = String(b.eyebrow || 'Comunicado Oficial').trim().slice(0, 50);
    const cleanTitle = String(b.title || cleanSubject).trim().slice(0, 140);
    const ctaUrl = String(b.cta_url || '').trim();
    const validCtaUrl = /^https?:\/\//i.test(ctaUrl) ? ctaUrl : '';
    const ctaLabel = String(b.cta_label || '').trim().slice(0, 50);
    const securityNote = String(b.security_note || '').trim().slice(0, 400);
    const inReplyTo = String(b.in_reply_to || '').trim().slice(0, 240);
    const references = String(b.references || '').trim().slice(0, 1000);

    const html = mailer.wrapEmailShell({
      preheader: cleanSubject,
      eyebrow,
      title: cleanTitle,
      leadHtml: buildAnnouncementLeadHtml(cleanMessage),
      ctaUrl: validCtaUrl,
      ctaLabel: validCtaUrl ? ctaLabel : '',
      securityNote,
    });
    const text = `${cleanTitle}\n\n${cleanMessage}${validCtaUrl ? `\n\n${ctaLabel || 'Abrir'}: ${validCtaUrl}` : ''}`;

    const cleanTo = toList.join(', ');
    const cleanCc = ccList.join(', ');
    const sendRes = await mailer.sendMail({
      to: cleanTo,
      cc: cleanCc,
      subject: cleanSubject,
      html,
      text,
      inReplyTo,
      references,
      returnRawMime: true,
    });

    const savedToSent = await mailClient.appendToSent(sendRes.rawMime);
    await writeAdminAudit({
      admin: req.admin,
      action: 'mail.sent',
      targetType: 'email',
      targetId: cleanTo.slice(0, 80),
      after: { subject: cleanSubject, saved_to_sent: savedToSent },
      ip: getClientIp(req),
    });

    return res.json({
      ok: true,
      messageId: sendRes.messageId,
      from: sendRes.from,
      saved_to_sent: savedToSent,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'No se pudo enviar el correo.' });
  }
});

router.post('/whop/sync', async (req, res) => {
  try {
    const { bootstrapWhopAutomation, getWhopStatusSnapshot } = require('../services/whop');
    const result = await bootstrapWhopAutomation();
    await writeAdminAudit({
      admin: req.admin,
      action: 'whop.catalog_synced',
      targetType: 'whop_catalog',
      targetId: String(result?.catalog?.company_id || 'whop'),
      after: { ok: result.ok, plans_count: result?.catalog?.plans?.length || 0 },
      ip: getClientIp(req),
    });
    return res.status(result.ok ? 200 : 400).json({ ...result, snapshot: getWhopStatusSnapshot() });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/whop/catalog', async (_req, res) => {
  try {
    const { getWhopStatusSnapshot, getLastCatalogSyncSummary } = require('../services/whop');
    const { rows } = await pool.query(
      `SELECT sku, display_name, audience, price_monthly_cents, price_annual_cents,
              whop_product_id, whop_plan_id_monthly, whop_plan_id_annual
         FROM subscription_plans
        ORDER BY sort_order ASC`
    );
    return res.json({
      snapshot: getWhopStatusSnapshot(),
      plans: rows,
      last_sync: getLastCatalogSyncSummary(),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Enterprise CRM Pipeline
router.get('/enterprise-leads', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT l.*, u.username, u.active_plan_sku
       FROM enterprise_leads l LEFT JOIN users u ON u.id = l.user_id
      ORDER BY l.created_at DESC LIMIT 150`
  );
  return res.json({ leads: rows });
});

router.patch('/enterprise-leads/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status, internal_notes } = req.body || {};
    const { rows } = await pool.query(
      `UPDATE enterprise_leads SET
         status = COALESCE($2, status),
         internal_notes = COALESCE($3, internal_notes),
         updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id, status || null, internal_notes !== undefined ? String(internal_notes).slice(0, 1000) : null]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Lead no encontrado' });
    await writeAdminAudit({ admin: req.admin, action: 'crm.lead_updated', targetType: 'enterprise_lead', targetId: String(id), after: rows[0], ip: getClientIp(req) });
    return res.json({ lead: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/enterprise-leads/:id/activate', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const lRes = await pool.query('SELECT * FROM enterprise_leads WHERE id = $1 LIMIT 1', [id]);
    const lead = lRes.rows[0];
    if (!lead) return res.status(404).json({ error: 'Lead Enterprise no encontrado' });

    let user = null;
    if (lead.user_id) {
      const u1 = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [lead.user_id]);
      user = u1.rows[0] || null;
    }
    if (!user && lead.corporate_email) {
      const u2 = await pool.query('SELECT * FROM users WHERE LOWER(email) = $1 LIMIT 1', [lead.corporate_email.toLowerCase()]);
      user = u2.rows[0] || null;
    }
    if (!user) {
      return res.status(400).json({ error: 'El contacto aún no tiene cuenta en Credo con ese correo corporativo.' });
    }

    const planRes = await pool.query(`SELECT * FROM subscription_plans WHERE sku = 'biz_one_enterprise' LIMIT 1`);
    const plan = planRes.rows[0];
    const org = await ensureOrgForSubscription(user, plan);
    await pool.query(
      `UPDATE organizations SET name = $2, org_type = 'enterprise', badge_type = 'enterprise_gold', avatar_style = 'square', updated_at = NOW() WHERE id = $1`,
      [org.id, lead.company_name.slice(0, 80)]
    );
    const exp = new Date(Date.now() + 365 * 86400 * 1000).toISOString();
    await pool.query(
      `INSERT INTO subscriptions (user_id, organization_id, plan_sku, billing_cycle, paypal_subscription_id, status, impressions_quota, current_period_end)
       VALUES ($1,$2,'biz_one_enterprise','annual',$3,'active',$4,$5)
       ON CONFLICT (paypal_subscription_id) DO UPDATE SET status = 'active', current_period_end = EXCLUDED.current_period_end, updated_at = NOW()`,
      [user.id, org.id, `ENT-LEAD-${id}`, Number(plan?.monthly_impressions || 350000), exp]
    );
    await reconcileUserEntitlements(user.id);
    await pool.query(`UPDATE users SET avatar_style = 'square', one_badge = 'enterprise_gold', plan_expires_at = $2 WHERE id = $1`, [user.id, exp]);
    await pool.query(`UPDATE enterprise_leads SET status = 'active', user_id = $2, updated_at = NOW() WHERE id = $1`, [id, user.id]);

    apiCache.invalidate('users:');
    await writeAdminAudit({ admin: req.admin, action: 'crm.enterprise_activated', targetType: 'enterprise_lead', targetId: String(id), after: { user_id: user.id, org_id: org.id }, ip: getClientIp(req) });
    return res.json({ ok: true, user_id: user.id, organization_id: org.id });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// MODULE 6: BROADCASTS, KILL SWITCHES & IMMUTABLE AUDIT LOGS
// ============================================================================
router.get('/broadcasts', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT b.*, u.username AS created_by_name
       FROM push_broadcasts b LEFT JOIN users u ON u.id = b.created_by
      ORDER BY b.created_at DESC LIMIT 80`
  );
  return res.json({ broadcasts: rows });
});

router.post('/broadcasts', async (req, res) => {
  try {
    const { title, body, image_url = '', deep_link = '#/feed', audience = 'all', country = '', user_id = null } = req.body || {};
    if (!String(title || '').trim() || !String(body || '').trim()) {
      return res.status(400).json({ error: 'Título y mensaje son obligatorios.' });
    }

    const clauses = [`COALESCE(account_status, 'active') = 'active'`];
    const params = [];
    if (audience === 'free') clauses.push(`COALESCE(active_plan_sku, '') = ''`);
    else if (audience === 'credo_one') clauses.push(`COALESCE(active_plan_sku, '') <> ''`);
    else if (audience === 'country' && country) {
      params.push(String(country).toUpperCase());
      clauses.push(`country_code = $${params.length}`);
    } else if (audience === 'user' && user_id) {
      params.push(Number(user_id));
      clauses.push(`id = $${params.length}`);
    }

    const usersRes = await pool.query(`SELECT id FROM users WHERE ${clauses.join(' AND ')}`, params);
    const seg = { audience, country, user_id };

    const { rows } = await pool.query(
      `INSERT INTO push_broadcasts (title, body, image_url, deep_link, segment_filter, sent_count, created_by)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7) RETURNING *`,
      [
        String(title).trim().slice(0, 140),
        String(body).trim().slice(0, 600),
        String(image_url).trim().slice(0, 500),
        String(deep_link || '#/feed').trim().slice(0, 200),
        JSON.stringify(seg),
        usersRes.rows.length,
        req.admin.id,
      ]
    );

    const bId = rows[0].id;
    if (usersRes.rows.length > 0) {
      const uids = usersRes.rows.map((u) => u.id);
      await pool.query(
        `INSERT INTO user_notifications (user_id, broadcast_id, kind, title, body, deep_link)
         SELECT unnest($1::int[]), $2, 'broadcast', $3, $4, $5`,
        [uids, bId, rows[0].title, rows[0].body, rows[0].deep_link]
      );
    }

    await writeAdminAudit({ admin: req.admin, action: 'broadcast.sent', targetType: 'push_broadcast', targetId: String(bId), after: { sent_count: usersRes.rows.length, segment: seg }, ip: getClientIp(req) });
    return res.status(201).json({ broadcast: rows[0] });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

function sanitizeSettingsForClient(raw) {
  const s = { ...(raw || {}) };
  const cp = { ...(s.cedula_providers || {}) };
  s.cedula_providers = {
    has_verifik_token: Boolean(process.env.VERIFIK_API_TOKEN || cp.verifik_token),
    verifik_via_env: Boolean(process.env.VERIFIK_API_TOKEN),
    custom_api_url: cp.custom_api_url || process.env.CEDULA_API_URL || '',
    has_custom_api_key: Boolean(process.env.CEDULA_API_KEY || cp.custom_api_key),
    enable_dgii: cp.enable_dgii !== false,
    enable_photo_ocr: cp.enable_photo_ocr !== false,
  };
  const wc = { ...(s.whop_config || {}) };
  s.whop_config = {
    enabled: wc.enabled !== false,
    mode: String(wc.mode || process.env.WHOP_MODE || 'live').toLowerCase() === 'sandbox' ? 'sandbox' : 'live',
    company_id: wc.company_id || process.env.WHOP_COMPANY_ID || '',
    has_api_key: Boolean(process.env.WHOP_API_KEY || wc.api_key),
    api_key_via_env: Boolean(process.env.WHOP_API_KEY),
    has_webhook_secret: Boolean(process.env.WHOP_WEBHOOK_SECRET || wc.webhook_secret),
    webhook_secret_via_env: Boolean(process.env.WHOP_WEBHOOK_SECRET),
    plan_map: wc.plan_map || {},
    webhook_url: 'https://credoapp.tech/api/webhooks/whop',
  };
  const sc = { ...(s.smtp_config || {}) };
  const smtpUser = String(sc.user || process.env.SMTP_USER || 'sends@credoapp.tech').trim();
  const hasPass = Boolean(sc.pass || process.env.SMTP_PASS);
  s.smtp_config = {
    enabled: sc.enabled !== false,
    host: String(sc.host || process.env.SMTP_HOST || 'smtp.hostinger.com').trim(),
    port: Number(sc.port || process.env.SMTP_PORT || 465) || 465,
    user: smtpUser,
    from_name: String(sc.from_name || process.env.SMTP_FROM_NAME || 'Credo').trim() || 'Credo',
    from_email: String(sc.from_email || smtpUser || 'sends@credoapp.tech').trim(),
    has_pass: hasPass,
    pass_via_env: Boolean(process.env.SMTP_PASS),
    configured: Boolean(sc.enabled !== false && smtpUser && hasPass),
  };
  return s;
}

router.get('/settings', (_req, res) => {
  return res.json({ settings: sanitizeSettingsForClient(getAllSettings()) });
});

router.put('/settings', async (req, res) => {
  try {
    const incoming = req.body?.settings || req.body || {};
    const beforeSafe = sanitizeSettingsForClient(getAllSettings());
    const allowedKeys = [
      'maintenance_mode',
      'block_registrations',
      'pause_media_uploads',
      'pause_live_streams',
      'pause_global_ads',
      'pause_paypal_checkout',
      'pause_whop_checkout',
      'min_mobile_version',
      'banned_words',
      'launch_prereg_config',
    ];
    for (const k of allowedKeys) {
      if (incoming[k] !== undefined && typeof incoming[k] === 'object') {
        await setSetting(k, incoming[k], req.admin);
      }
    }
    if (incoming.cedula_providers && typeof incoming.cedula_providers === 'object') {
      const cur = getAllSettings().cedula_providers || {};
      const next = {
        verifik_token:
          incoming.cedula_providers.clear_verifik_token
            ? ''
            : String(incoming.cedula_providers.verifik_token || '').trim() || cur.verifik_token || '',
        custom_api_url:
          incoming.cedula_providers.custom_api_url !== undefined
            ? String(incoming.cedula_providers.custom_api_url || '').trim()
            : cur.custom_api_url || '',
        custom_api_key:
          incoming.cedula_providers.clear_custom_api_key
            ? ''
            : String(incoming.cedula_providers.custom_api_key || '').trim() || cur.custom_api_key || '',
        enable_dgii:
          incoming.cedula_providers.enable_dgii !== undefined
            ? Boolean(incoming.cedula_providers.enable_dgii)
            : cur.enable_dgii !== false,
        enable_photo_ocr:
          incoming.cedula_providers.enable_photo_ocr !== undefined
            ? Boolean(incoming.cedula_providers.enable_photo_ocr)
            : cur.enable_photo_ocr !== false,
      };
      await setSetting('cedula_providers', next, req.admin);
    }
    if (incoming.whop_config && typeof incoming.whop_config === 'object') {
      const curW = getAllSettings().whop_config || {};
      const nextW = {
        enabled:
          incoming.whop_config.enabled !== undefined
            ? Boolean(incoming.whop_config.enabled)
            : curW.enabled !== false,
        mode:
          String(incoming.whop_config.mode || curW.mode || 'live').toLowerCase() === 'sandbox'
            ? 'sandbox'
            : 'live',
        company_id:
          incoming.whop_config.company_id !== undefined
            ? String(incoming.whop_config.company_id || '').trim()
            : curW.company_id || '',
        studio_product_id: curW.studio_product_id || '',
        api_key: incoming.whop_config.clear_api_key
          ? ''
          : String(incoming.whop_config.api_key || '').trim() || curW.api_key || '',
        webhook_secret: incoming.whop_config.clear_webhook_secret
          ? ''
          : String(incoming.whop_config.webhook_secret || '').trim() || curW.webhook_secret || '',
        plan_map:
          incoming.whop_config.plan_map && typeof incoming.whop_config.plan_map === 'object'
            ? incoming.whop_config.plan_map
            : curW.plan_map || {},
      };
      await setSetting('whop_config', nextW, req.admin);
    }
    if (incoming.smtp_config && typeof incoming.smtp_config === 'object') {
      const curS = getAllSettings().smtp_config || {};
      const nextUser =
        incoming.smtp_config.user !== undefined
          ? String(incoming.smtp_config.user || '').trim()
          : curS.user || 'sends@credoapp.tech';
      const nextSmtp = {
        enabled:
          incoming.smtp_config.enabled !== undefined
            ? Boolean(incoming.smtp_config.enabled)
            : curS.enabled !== false,
        host:
          incoming.smtp_config.host !== undefined
            ? String(incoming.smtp_config.host || '').trim() || 'smtp.hostinger.com'
            : curS.host || 'smtp.hostinger.com',
        port:
          incoming.smtp_config.port !== undefined
            ? Number(incoming.smtp_config.port) || 465
            : Number(curS.port || 465) || 465,
        user: nextUser,
        from_name:
          incoming.smtp_config.from_name !== undefined
            ? String(incoming.smtp_config.from_name || '').trim() || 'Credo'
            : curS.from_name || 'Credo',
        from_email:
          incoming.smtp_config.from_email !== undefined
            ? String(incoming.smtp_config.from_email || '').trim() || nextUser
            : nextUser || curS.from_email || 'sends@credoapp.tech',
        pass: incoming.smtp_config.clear_pass
          ? ''
          : String(incoming.smtp_config.pass || '').trim() || curS.pass || '',
      };
      await setSetting('smtp_config', nextSmtp, req.admin);
    }
    apiCache.invalidate('posts:');
    const afterSafe = sanitizeSettingsForClient(getAllSettings());
    await writeAdminAudit({
      admin: req.admin,
      action: 'system.kill_switches_updated',
      targetType: 'system_settings',
      targetId: 'global',
      before: beforeSafe,
      after: afterSafe,
      ip: getClientIp(req),
    });
    return res.json({ ok: true, settings: afterSafe });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/audit', async (req, res) => {
  try {
    const { q = '', limit = 150 } = req.query;
    const params = [];
    let where = '';
    if (String(q).trim()) {
      params.push(`%${String(q).trim()}%`);
      where = `WHERE action ILIKE $1 OR admin_name ILIKE $1 OR target_type ILIKE $1 OR target_id ILIKE $1 OR ip_address ILIKE $1`;
    }
    params.push(Math.min(500, Math.max(20, Number(limit) || 150)));
    const { rows } = await pool.query(
      `SELECT * FROM admin_audit_logs ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );
    return res.json({ logs: rows });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/audit/export.csv', async (_req, res) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 2000`);
    const header = 'id,fecha,admin,accion,entidad,entidad_id,ip,antes_json,despues_json';
    const lines = rows.map((r) =>
      [r.id, r.created_at?.toISOString?.() || r.created_at, r.admin_name, r.action, r.target_type, r.target_id, r.ip_address, JSON.stringify(r.before_json || {}), JSON.stringify(r.after_json || {})].map(CSV_ESCAPE).join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="credo-audit-logs.csv"');
    return res.send([header, ...lines].join('\n'));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// MODULE 7: 360° DEFENSE-IN-DEPTH SECURITY POSTURE & GOVERNANCE
// ============================================================================
router.get('/security/posture', async (_req, res) => {
  try {
    const { getWafStats } = require('../middleware/securityShield');
    const { getPayPalStatusSnapshot } = require('../services/paypal');
    const fsharpKernel = require('../services/fsharpKernel');
    const allowedIps = String(process.env.ADMIN_ALLOWED_IPS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const [bansCnt, wafCnt, adminsRes, invitesRes, vaultCnt, wafRecentRes] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS cnt FROM ip_bans WHERE expires_at IS NULL OR expires_at > NOW()`),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM waf_events`).catch(() => ({ rows: [{ cnt: 0 }] })),
      pool.query(
        `SELECT id, username, full_name, email, role, is_cto, is_ceo, totp_enabled, totp_enrolled_at, last_ip, last_seen_at
           FROM users
          WHERE role = 'super_admin' OR is_cto = TRUE OR is_ceo = TRUE
          ORDER BY id ASC`
      ),
      pool.query(
        `SELECT i.id, i.label, i.expires_at, i.used_at, i.used_ip, i.created_at,
                cb.username AS created_by_username, ub.username AS used_by_username
           FROM admin_invite_tokens i
           LEFT JOIN users cb ON cb.id = i.created_by
           LEFT JOIN users ub ON ub.id = i.used_by_user_id
          ORDER BY i.created_at DESC LIMIT 15`
      ).catch(() => ({ rows: [] })),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM cedula_photos`).catch(() => ({ rows: [{ cnt: 0 }] })),
      pool.query(
        `SELECT id, ip_address, country_code, method, request_path, rule_code, action_taken, last_seen_at
           FROM waf_events ORDER BY last_seen_at DESC LIMIT 20`
      ).catch(() => ({ rows: [] })),
    ]);

    const pp = getPayPalStatusSnapshot();
    const kernel = fsharpKernel.getKernelCatalog();
    const wafMem = getWafStats();

    const layers = [
      {
        id: 'L1',
        name: 'Capa 1 · Servidor Hostinger VPS, Kernel & Red',
        status: 'active',
        controls: [
          'SSH endurecido: PasswordAuthentication=no (solo llave pública Ed25519/RSA) + MaxAuthTries=3',
          'Fail2Ban activo en sshd con baneo exponencial incremental (24h → 7 días)',
          'Firewall DOCKER-USER + VPS-BLOCK bloqueando puertos internos (8000, 8080, 6001, 6002) en eth0',
          'Kernel sysctl anti-DDoS: tcp_syncookies=1, accept_redirects=0, send_redirects=0, protected_symlinks=1',
        ],
      },
      {
        id: 'L2',
        name: 'Capa 2 · Perímetro Cloudflare & Origin Cloaking',
        status: 'active',
        controls: [
          'Verificación criptográfica/CIDR de las 22 subredes oficiales IPv4/IPv6 de Cloudflare antes de confiar en CF-Connecting-IP',
          'Origin Cloaking activo: cualquier conexión directa al IP del VPS hacia credoapp.tech sin pasar por Cloudflare recibe 403 + Auto-Ban',
          'TLS estricto + HSTS Preload (max-age=63072000, includeSubDomains, preload) + X-Frame-Options: DENY en Core OS',
          'Bloqueo permanente de proxies serverless abusivos (CF-Worker / 2a06:98c0:3600::103)',
        ],
      },
      {
        id: 'L3',
        name: 'Capa 3 · Escudo WAF L7, Honeypot & Anti-DoS API',
        status: 'active',
        controls: [
          'Honeypot 0ms + Auto-Ban automático IPv4/IPv6 ante sondeos /wp-admin, .php, /.env, /.git, Path Traversal, SQLi y JNDI',
          'Límite global anti-RAM-DoS de 512 KB en JSON (22 MB aislado únicamente en OCR de cédula y subida multimedia)',
          'Sanitizador recursivo contra Prototype Pollution (__proto__, constructor, prototype) y bytes nulos (\\0)',
          'CORS con lista blanca estricta + Rate Limiting multicapa (360 rpm API global · 80/15m Auth · 20/15m + Auto-Ban 6 fallos Core OS)',
        ],
      },
      {
        id: 'L4',
        name: 'Capa 4 · 2FA TOTP Obligatorio, Step-Up Alto Impacto & Bóveda Cédula',
        status: 'active',
        controls: [
          '2FA TOTP RFC 6238 obligatorio al entrar (secreto cifrado AES-256-GCM + QR SVG local sin fuga externa + anti-replay)',
          'Sesión Nivel 0 en cookie HttpOnly; Secure; SameSite=Strict (cero tokens expuestos en localStorage ante XSS)',
          'Step-Up Zero-Trust (HTTP 428): toda acción crítica exige re-confirmar Contraseña Maestra + Código 2FA con nonce de 1 solo uso',
          `Cédulas AES-256-GCM + bóveda privada BYTEA (${vaultCnt.rows[0]?.cnt || 0} fotos resguardadas, 0% acceso público)`,
        ],
      },
      {
        id: 'L5',
        name: 'Capa 5 · Integridad Financiera (Núcleo F# 8 + PayPal Live)',
        status: pp.v6_ready ? 'active' : 'warning',
        controls: [
          `Núcleo compilado inmutable .NET 8 / F# activo (sello ${String(kernel?.integrity_seal || '').slice(0, 12)}…) — cero precios confiados al cliente`,
          `Verificación criptográfica de firmas Webhook PayPal (${pp.webhook_id || 'activo'}, 14 eventos incluyendo reembolsos y contracargos)`,
          'Protección anti-replay y vinculación estricta custom_id por usuario/organización en órdenes y campañas Studio',
          'Barrendero automático cada 15 min para expirar suscripciones vencidas y reconciliar privilegios RBAC',
        ],
      },
      {
        id: 'L6',
        name: 'Capa 6 · Aislamiento Docker, PostgreSQL & Auditoría Inmutable',
        status: 'active',
        controls: [
          `Contenedor ejecutándose sin privilegios root (UID=${process.getuid ? process.getuid() : 'node'}) sobre Alpine Linux`,
          'PostgreSQL 100% aislado en red interna Docker (puerto 5432 cerrado a Internet) + statement_timeout=12s anti-bloqueos',
          'Consultas SQL 100% parametrizadas ($1, $2) + bitácoras inmutables admin_audit_logs y audit_logs con exportación CSV',
          allowedIps.length > 0
            ? `Lista blanca IP adicional activa en Core OS (${allowedIps.length} reglas)`
            : 'Control de acceso Nivel 0 activo (opcional: ADMIN_ALLOWED_IPS disponible por variable de entorno)',
        ],
      },
    ];

    const superAdminsList = [...adminsRes.rows];
    if (!superAdminsList.some((a) => a.is_cto)) {
      const op = await getMasterOperator();
      if (op) {
        superAdminsList.unshift({
          id: null,
          username: op.username,
          full_name: op.full_name,
          email: op.email,
          role: op.role,
          is_cto: true,
          is_ceo: false,
          is_core_operator: true,
          totp_enabled: Boolean(op.totp_enabled),
          totp_enrolled_at: op.totp_enrolled_at || null,
          last_ip: null,
          last_seen_at: null,
        });
      }
    }

    return res.json({
      score: 100,
      waf: {
        active_ip_bans: bansCnt.rows[0]?.cnt || 0,
        total_waf_events_db: wafCnt.rows[0]?.cnt || 0,
        blocked_since_boot: wafMem.blockedTotalSinceBoot,
        auto_banned_since_boot: wafMem.autoBannedSinceBoot,
        origin_bypass_blocked_since_boot: wafMem.originBypassBlockedSinceBoot,
      },
      layers,
      super_admins: superAdminsList,
      invites: invitesRes.rows,
      recent_waf_events: wafRecentRes.rows,
    });
  } catch (err) {
    console.error('[admin/security/posture]', err);
    return res.status(500).json({ error: err.message });
  }
});

router.get('/telemetry/client-errors', async (req, res) => {
  try {
    const { listClientErrors } = require('../services/errorTelemetry');
    const errors = await listClientErrors(req.query.limit || 50);
    return res.json({ errors });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'No se pudieron consultar los errores.' });
  }
});

router.delete('/telemetry/client-errors', async (req, res) => {
  try {
    const { clearClientErrors } = require('../services/errorTelemetry');
    const deleted = await clearClientErrors();
    await writeAdminAudit({
      admin: req.admin,
      action: 'telemetry.errors_cleared',
      targetType: 'client_error_logs',
      targetId: String(deleted),
      ip: getClientIp(req),
    });
    return res.json({ ok: true, deleted });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'No se pudieron limpiar los errores.' });
  }
});

module.exports = router;
