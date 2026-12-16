const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../db/pool');
const { ALL_RANKS, JWT_SECRET, isClergyRank } = require('../config');
const { requireAuth, signToken } = require('../middleware/auth');
const { serializeUserSummary } = require('../utils/hierarchy');
const { classifyAge, AGE_GROUP_BACKFILL_SQL } = require('../utils/ageGroups');
const { getSetting, getClientIp } = require('../services/systemState');
const { getFirebasePublicConfig, verifyFirebaseIdToken } = require('../services/firebaseAuth');
const { apiCache } = require('../utils/fastCache');
const {
  generateTotpSecretBase32,
  encryptTotpSecret,
  decryptTotpSecret,
  verifyTotpCode,
  hashBackupCode,
  generateBackupCodes,
  buildEnrollmentQr,
} = require('../services/totpService');

const router = express.Router();

const DEFAULT_PREFIX_BY_RANK = {
  pope: 'S.S.',
  cardinal: 'S.E.R. Card.',
  archbishop: 'S.E.R. Mons.',
  bishop: 'S.E.R. Mons.',
  monsignor: 'Mons.',
  priest: 'P.',
  deacon: 'Diác.',
  church: '',
  parish: '',
  religious: 'Hno./Hna.',
  seminarian: 'Sem.',
  catechist: '',
  lay: '',
};

const DEFAULT_COLOR_BY_RANK = {
  pope: '#B8860B',
  cardinal: '#9B1C2E',
  archbishop: '#6B2D5C',
  bishop: '#5B2C6F',
  monsignor: '#8E3A59',
  priest: '#0F1E36',
  deacon: '#355070',
  church: '#0A84FF',
  parish: '#0A84FF',
  religious: '#5C4033',
  seminarian: '#4A5568',
  catechist: '#2F6F6D',
  lay: '#007AFF',
};

async function enrichUser(userRow) {
  return serializeUserSummary(userRow, [], null);
}

const {
  getPublicTemplates,
  getCountryTemplate,
  validateIdByTemplate,
  normalizeDigits,
  formatCedula,
  maskCedula,
  hashDocumentId,
  hashFaceMesh,
  encryptCedula,
  encryptJson,
  decryptJson,
  normalizeExactFullName,
  scanDocumentPhoto,
  verifySelfieAgainstEmbedding,
  extractFaceMeshFromDataUrl,
  signScanToken,
  verifyScanToken,
  signIdentityProof,
  verifyIdentityProof,
  parseAndValidateImageDataUrl,
} = require('../services/cedulaVerifier');
const { cleanupDocumentNumber } = require('../services/idTemplateEngine');
const { CURRENT_TERMS_VERSION, requireTermsAccepted, recordLegalAcceptance } = require('../services/legalConsent');
const {
  isSmtpConfigured,
  maskEmail,
  sendVerificationCodeEmail,
  sendPasswordResetCodeEmail,
  sendPasswordChangedNoticeEmail,
  sendAccountLifecycleCodeEmail,
  sendAccountLifecycleDoneEmail,
  sendDataDeletionReceiptEmail,
  sendWelcomeEmail,
} = require('../services/mailer');
const {
  issueOtp,
  verifyOtp,
  verifyEmailProofToken,
  consumeEmailProof,
} = require('../services/otpService');
const {
  DATA_DELETION_CATEGORIES,
  deactivateUserAccount,
  purgeUserCompletely,
  deleteSelectedUserData,
  listUserDataDeletionRequests,
  invalidateAccountCaches,
} = require('../services/userAccountService');

// Ranks that MUST go through administrative approval in Credo Core OS (never auto-activated!)
const APPROVAL_REQUIRED_RANKS = new Set([
  'pope',
  'cardinal',
  'archbishop',
  'bishop',
  'monsignor',
  'priest',
  'deacon',
  'religious',
  'seminarian',
  'church',
  'parish',
]);

// Lightweight per-IP rate limiter for document & selfie verification scans
const cedulaCheckWindow = new Map();
function allowCedulaProbe(ip) {
  const now = Date.now();
  const key = String(ip || 'anon');
  const prev = (cedulaCheckWindow.get(key) || []).filter((t) => now - t < 5 * 60 * 1000);
  if (prev.length >= 30) return false;
  prev.push(now);
  cedulaCheckWindow.set(key, prev);
  return true;
}

let preregSchemaReadyPromise = null;
function ensurePreregSchema() {
  if (!preregSchemaReadyPromise) {
    preregSchemaReadyPromise = pool
      .query(
        `ALTER TABLE users ADD COLUMN IF NOT EXISTS age INTEGER;
         ALTER TABLE users ADD COLUMN IF NOT EXISTS age_group TEXT NOT NULL DEFAULT 'unknown';
         ALTER TABLE users ADD COLUMN IF NOT EXISTS security_tier TEXT NOT NULL DEFAULT 'standard';
         ALTER TABLE users ADD COLUMN IF NOT EXISTS face_mesh_enc TEXT NOT NULL DEFAULT '';
         ALTER TABLE users ADD COLUMN IF NOT EXISTS face_mesh_hash TEXT NOT NULL DEFAULT '';
         ALTER TABLE users ADD COLUMN IF NOT EXISTS face_points_count INTEGER NOT NULL DEFAULT 0;
         ALTER TABLE users ADD COLUMN IF NOT EXISTS face_mesh_created_at TIMESTAMPTZ;
         ALTER TABLE users ADD COLUMN IF NOT EXISTS firebase_uid TEXT NOT NULL DEFAULT '';
         CREATE INDEX IF NOT EXISTS idx_users_face_mesh_hash ON users(face_mesh_hash) WHERE face_mesh_hash <> '';
         CREATE INDEX IF NOT EXISTS idx_users_firebase_uid ON users(firebase_uid) WHERE firebase_uid <> '';
         CREATE INDEX IF NOT EXISTS idx_users_phone ON users(phone) WHERE phone <> '';
         CREATE INDEX IF NOT EXISTS idx_users_age_group ON users(age_group);
         UPDATE users
            SET age_group = ${AGE_GROUP_BACKFILL_SQL}
          WHERE age IS NOT NULL
            AND (age_group IS NULL OR age_group = '' OR age_group = 'unknown');`
      )
      .catch((err) => {
        console.warn('[auth/ensurePreregSchema]', err.message);
      });
  }
  return preregSchemaReadyPromise;
}
ensurePreregSchema();

function normalizeWhatsAppPhone(raw) {
  const digits = normalizeDigits(raw);
  if (digits.length < 8 || digits.length > 15) return null;
  if (digits.length === 10 && /^(809|829|849)/.test(digits)) {
    return { digits: `1${digits}`, formatted: `+1${digits}`, countryCode: 'DO' };
  }
  if (digits.length === 11 && /^1(809|829|849)/.test(digits)) {
    return { digits, formatted: `+${digits}`, countryCode: 'DO' };
  }
  return { digits, formatted: `+${digits}`, countryCode: 'DO' };
}

function buildPreregUsernameSlug(fullName) {
  const base = String(fullName || 'fiel')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  const safeBase = base.length >= 3 ? base : 'fiel_credo';
  const suffix = String(1000 + crypto.randomInt(9000));
  return `${safeBase}_${suffix}`.slice(0, 28);
}

// GET /api/v1/auth/launch-config — Public launch video + easy senior pre-registration config
router.get('/launch-config', async (_req, res) => {
  await ensurePreregSchema();
  const cfg = getSetting('launch_prereg_config') || {};
  const fallbackDesktop = 'https://media.credoapp.tech/credo-media/files/2026/12/5c7f77f1934b743076bff0fc94908188.mp4';
  const fallbackMobile = 'https://media.credoapp.tech/credo-media/files/2026/12/bd79b9f7d8fcfbeea669dd2ce963b5bd.mp4';
  const mobileUrl = String(cfg.video_url_mobile || cfg.video_url || fallbackMobile).trim();
  const desktopUrl = String(cfg.video_url_desktop || fallbackDesktop).trim();
  return res.status(200).json({
    enabled: cfg.enabled !== false,
    video_url: mobileUrl,
    video_url_desktop: desktopUrl,
    video_url_mobile: mobileUrl,
    autoplay_with_sound: cfg.autoplay_with_sound !== false,
    skip_after_sec: Number(cfg.skip_after_sec || 0),
    headline: String(cfg.headline || 'Bienvenido a Credo').trim() || 'Bienvenido a Credo',
    subtitle:
      String(cfg.subtitle || 'Tu espacio de fe, oración, radio en vivo y comunidad.').trim() ||
      'Tu espacio de fe, oración, radio en vivo y comunidad.',
  });
});

// POST /api/v1/auth/pre-register/analyze-photo — Detect face & preview 50-point model before submitting
router.post('/pre-register/analyze-photo', async (req, res) => {
  try {
    if (!allowCedulaProbe(req.ip)) {
      return res.status(429).json({ error: 'Espera un momento antes de analizar otra foto.' });
    }
    const { photo_data_url = '' } = req.body || {};
    if (!photo_data_url) {
      return res.status(400).json({ error: 'Sube o toma una foto primero.' });
    }
    const mesh = await extractFaceMeshFromDataUrl(photo_data_url);
    return res.status(200).json({
      ok: true,
      face_detected: Boolean(mesh.faceDetected),
      points_count: Number(mesh.pointsCount || 0),
      confidence_pct: Number(mesh.confidencePct || 0),
      preview_points: Array.isArray(mesh.points) ? mesh.points.slice(0, 50) : [],
      message: mesh.message || (mesh.faceDetected ? 'Rostro detectado · 50 puntos listos.' : 'Foto lista.'),
    });
  } catch (err) {
    console.error('[auth/pre-register/analyze-photo]', err);
    return res.status(500).json({ error: 'No se pudo analizar la foto en este momento.' });
  }
});

// POST /api/v1/auth/pre-register — Easy launch onboarding for seniors (name, age, WhatsApp, photo + 50-pt encrypted hash)
router.post('/pre-register', async (req, res) => {
  await ensurePreregSchema();
  const client = await pool.connect();
  try {
    if (!allowCedulaProbe(req.ip)) {
      return res.status(429).json({ error: 'Demasiados intentos en poco tiempo. Espera unos minutos.' });
    }
    const regKill = getSetting('block_registrations');
    if (regKill?.enabled) {
      return res.status(503).json({ error: 'Los registros están temporalmente pausados por mantenimiento.' });
    }

    const { full_name = '', age, whatsapp = '', photo_data_url = '', terms_accepted } = req.body || {};
    const cleanName = String(full_name || '').trim().replace(/\s+/g, ' ');
    const parsedAge = Number(age);
    const wa = normalizeWhatsAppPhone(whatsapp);

    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ error: 'Por favor escribe tu nombre completo.' });
    }
    if (!Number.isInteger(parsedAge) || parsedAge < 13 || parsedAge > 120) {
      return res.status(400).json({ error: 'Por favor escribe una edad válida.' });
    }
    if (!wa) {
      return res.status(400).json({ error: 'Escribe un número de WhatsApp válido (con código de área o país).' });
    }
    if (
      !requireTermsAccepted(
        { body: { terms_accepted } },
        res,
        'Marca la casilla para aceptar los Términos y Condiciones y la Política de Privacidad.'
      )
    ) {
      return;
    }

    const dupPhone = await pool.query(
      `SELECT id FROM users WHERE REGEXP_REPLACE(COALESCE(phone, ''), '\\D', '', 'g') = $1 LIMIT 1`,
      [wa.digits]
    );
    if (dupPhone.rows[0]) {
      return res.status(409).json({
        error: 'Este número de WhatsApp ya está registrado en Credo. Inicia sesión si ya tienes cuenta.',
      });
    }

    let avatarAssetId = null;
    let avatarUrl = '';
    let faceMeshEnc = '';
    let faceMeshHash = '';
    let facePointsCount = 0;

    if (photo_data_url) {
      const parsedImg = parseAndValidateImageDataUrl(photo_data_url, 4 * 1024 * 1024);
      if (!parsedImg.ok) {
        return res.status(400).json({ error: parsedImg.error });
      }
      const mesh = await extractFaceMeshFromDataUrl(photo_data_url);
      if (mesh.faceDetected && Array.isArray(mesh.points) && mesh.points.length >= 50) {
        facePointsCount = 50;
        faceMeshEnc = encryptJson({
          v: 1,
          points_count: 50,
          points: mesh.points.slice(0, 50),
          embedding: Array.isArray(mesh.embedding) ? mesh.embedding : [],
          captured_at: new Date().toISOString(),
        });
        faceMeshHash = hashFaceMesh({ points: mesh.points.slice(0, 50), embedding: mesh.embedding || [] });
      }

      const mediaRes = await pool.query(
        `INSERT INTO media_assets (mime_type, data) VALUES ($1, $2) RETURNING id`,
        [parsedImg.mime, parsedImg.buffer]
      );
      avatarAssetId = mediaRes.rows[0].id;
      avatarUrl = `/api/v1/media/${avatarAssetId}`;
    }

    // Reserve unique username + internal pre-reg email
    const ageInfo = classifyAge(parsedAge);
    let candidateUsername = buildPreregUsernameSlug(cleanName);
    const existsU = await pool.query(`SELECT 1 FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`, [candidateUsername]);
    if (existsU.rows[0]) {
      candidateUsername = `${candidateUsername.slice(0, 20)}_${crypto.randomBytes(2).toString('hex')}`;
    }
    const internalEmail = `wa_${wa.digits}@prereg.credoapp.tech`;
    const randomPassHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);

    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO users (
         email, password_hash, username, full_name, age, age_group, phone,
         ecclesiastical_rank, country_code, languages, preferred_locale,
         avatar_color, avatar_url, verification_status, verification_note,
         is_admin, account_status, moderation_status, security_tier,
         face_mesh_enc, face_mesh_hash, face_points_count, face_mesh_created_at,
         terms_accepted_version, terms_accepted_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         'lay', $8, ARRAY['es'], 'es',
         '#007AFF', $9, 'unverified', 'Pre-registro de lanzamiento',
         FALSE, 'active', 'active', 'prereg_basic',
         $10, $11, $12, CASE WHEN $12 > 0 THEN NOW() ELSE NULL END,
         $13, NOW()
       )
       RETURNING *`,
      [
        internalEmail,
        randomPassHash,
        candidateUsername,
        cleanName,
        ageInfo.age,
        ageInfo.code,
        wa.formatted,
        wa.countryCode,
        avatarUrl,
        faceMeshEnc,
        faceMeshHash,
        facePointsCount,
        CURRENT_TERMS_VERSION,
      ]
    );
    const newUser = ins.rows[0];
    if (avatarAssetId) {
      await client.query(`UPDATE media_assets SET uploader_id = $1 WHERE id = $2`, [newUser.id, avatarAssetId]);
    }
    await client.query('COMMIT');

    await recordLegalAcceptance({
      req,
      userId: newUser.id,
      email: internalEmail,
      actionType: 'pre_register',
      metadata: {
        age: ageInfo.age,
        age_group: ageInfo.code,
        phone_masked: `***${wa.digits.slice(-4)}`,
        face_points_count: facePointsCount,
      },
    }).catch(() => {});

    apiCache.invalidate('users:');
    const token = signToken(newUser);
    const userSummary = await enrichUser(newUser);
    return res.status(201).json({
      token,
      user: userSummary,
      age_group: ageInfo.code,
      age_group_label: ageInfo.label,
      face_secured: facePointsCount === 50,
      face_points_count: facePointsCount,
      face_mesh_hash_preview: faceMeshHash ? faceMeshHash.slice(0, 12) : '',
    });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    console.error('[auth/pre-register]', err);
    return res.status(500).json({ error: 'No se pudo completar tu pre-registro. Inténtalo de nuevo.' });
  } finally {
    client.release();
  }
});

// GET /api/v1/auth/id-templates — Public JSON country ID molds (for camera guide overlay & selector)
router.get('/id-templates', (_req, res) => {
  try {
    return res.status(200).json(getPublicTemplates());
  } catch (err) {
    console.error('[auth/id-templates]', err);
    return res.status(500).json({ error: 'No se pudieron cargar los moldes de documentos.' });
  }
});

// POST /api/v1/auth/scan-document — Step 1: Photo-only ID scan against Country JSON Mold + local OCR + YuNet/SFace
router.post('/scan-document', async (req, res) => {
  try {
    if (!allowCedulaProbe(req.ip)) {
      return res.status(429).json({
        verified: false,
        message: 'Demasiados escaneos seguidos. Espera un minuto e inténtalo de nuevo.',
      });
    }

    const { country_code = 'DO', image_data_url = '' } = req.body || {};
    const imgCheck = parseAndValidateImageDataUrl(image_data_url, 12 * 1024 * 1024);
    if (!imgCheck.ok) {
      return res.status(400).json({
        verified: false,
        error_code: 'INVALID_IMAGE',
        message: imgCheck.error,
      });
    }

    const requestedCountry = String(country_code || 'DO').trim().toUpperCase();
    const scan = await scanDocumentPhoto({
      imageBuffer: imgCheck.buffer,
      countryCode: requestedCountry,
    });

    const extracted = scan.extracted || {};
    const resolvedCountry = extracted.country_code || (requestedCountry === 'AUTO' ? 'DO' : requestedCountry);
    const docNum = String(extracted.document_number || '').trim();
    const docType = getCountryTemplate(resolvedCountry)?.documentType || 'national_id';
    const docHash = docNum
      ? hashDocumentId(resolvedCountry, docNum)
      : hashDocumentId(resolvedCountry, `SCAN_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

    // Check duplicate document immediately (only when a valid ID number was extracted)
    let duplicate = false;
    if (docNum && scan.checks?.id_number_valid) {
      const [dupUser, dupReq] = await Promise.all([
        pool.query(`SELECT id FROM users WHERE cedula_hash = $1 LIMIT 1`, [docHash]),
        pool.query(`SELECT id FROM registration_requests WHERE cedula_hash = $1 AND status = 'pending' LIMIT 1`, [docHash]),
      ]);
      duplicate = dupUser.rows.length > 0 || dupReq.rows.length > 0;
    }

    const encryptedEmbedding =
      Array.isArray(scan.faceEmbedding) && scan.faceEmbedding.length >= 64
        ? encryptJson(scan.faceEmbedding)
        : '';

    const { rows: photoRows } = await pool.query(
      `INSERT INTO cedula_photos (
         cedula_hash, mime_type, data, ocr_text, ocr_verified,
         country_code, document_type, extracted_json, face_embedding_enc
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
       RETURNING id`,
      [
        docHash,
        imgCheck.mime,
        imgCheck.buffer,
        String(scan.ocrText || '').slice(0, 3000),
        Boolean(scan.verified),
        resolvedCountry,
        docType,
        JSON.stringify({
          extracted,
          checks: scan.checks,
          rotation_applied: scan.rotationApplied || 0,
        }),
        encryptedEmbedding,
      ]
    );
    const photoId = photoRows[0].id;

    if (duplicate) {
      return res.status(200).json({
        verified: false,
        duplicate: true,
        error_code: 'DUPLICATE_DOCUMENT',
        photo_id: photoId,
        extracted,
        checks: scan.checks,
        message: 'Este documento de identidad ya está registrado o tiene una solicitud pendiente en Credo.',
      });
    }

    if (scan.verified && encryptedEmbedding) {
      const scanToken = signScanToken({
        photoId,
        countryCode: resolvedCountry,
        documentType: docType,
        docHash,
        documentNumber: docNum,
        documentNumberFormatted: extracted.document_number_formatted || docNum,
        fullName: extracted.full_name || '',
      });
      return res.status(200).json({
        verified: true,
        duplicate: false,
        photo_id: photoId,
        scan_token: scanToken,
        extracted,
        checks: scan.checks,
        auto_detected_country: scan.autoDetectedCountry || null,
        message: scan.message,
      });
    }

    return res.status(200).json({
      verified: false,
      duplicate: false,
      error_code: scan.errorCode || 'SCAN_INCOMPLETE',
      photo_id: photoId,
      extracted,
      checks: scan.checks,
      suggested_country: scan.suggestedCountry || null,
      can_submit_manual: true,
      message: scan.message,
    });
  } catch (err) {
    console.error('[auth/scan-document]', err);
    return res.status(500).json({
      verified: false,
      message: 'No se pudo analizar la foto del documento en este momento.',
    });
  }
});

// POST /api/v1/auth/verify-selfie — Step 2: Live Selfie vs ID Card Face Biometric Matching (100% local OpenCV SFace)
router.post('/verify-selfie', async (req, res) => {
  try {
    if (!allowCedulaProbe(req.ip)) {
      return res.status(429).json({
        verified: false,
        message: 'Demasiados intentos seguidos. Espera un minuto e inténtalo de nuevo.',
      });
    }

    const { scan_token = '', selfie_data_url = '' } = req.body || {};
    const scanData = verifyScanToken(scan_token);
    if (!scanData.valid || !scanData.photoId) {
      return res.status(400).json({
        verified: false,
        error_code: 'EXPIRED_SCAN_TOKEN',
        message: 'La lectura del documento expiró. Vuelve a tomar la foto de tu documento primero.',
      });
    }

    const imgCheck = parseAndValidateImageDataUrl(selfie_data_url, 10 * 1024 * 1024);
    if (!imgCheck.ok) {
      return res.status(400).json({
        verified: false,
        error_code: 'INVALID_SELFIE',
        message: imgCheck.error,
      });
    }

    const { rows } = await pool.query(
      `SELECT id, face_embedding_enc, extracted_json FROM cedula_photos WHERE id = $1 LIMIT 1`,
      [scanData.photoId]
    );
    const photoRow = rows[0];
    if (!photoRow || !photoRow.face_embedding_enc) {
      return res.status(400).json({
        verified: false,
        error_code: 'MISSING_ID_FACE',
        message: 'No encontramos el rostro del documento escaneado. Vuelve a fotografiar tu documento.',
      });
    }

    const idEmbedding = decryptJson(photoRow.face_embedding_enc);
    if (!Array.isArray(idEmbedding) || idEmbedding.length < 64) {
      return res.status(400).json({
        verified: false,
        error_code: 'MISSING_ID_FACE',
        message: 'El vector facial del documento no está disponible. Vuelve a escanear tu documento.',
      });
    }

    const bio = await verifySelfieAgainstEmbedding({
      selfieBuffer: imgCheck.buffer,
      idEmbedding,
    });

    await pool.query(
      `UPDATE cedula_photos
          SET selfie_mime_type = $2,
              selfie_data = $3,
              face_similarity = $4,
              face_confidence_pct = $5,
              face_verified = $6
        WHERE id = $1`,
      [
        scanData.photoId,
        imgCheck.mime,
        imgCheck.buffer,
        bio.similarityCosine,
        bio.confidencePct,
        Boolean(bio.matched),
      ]
    );

    const extracted = photoRow.extracted_json?.extracted || {
      country_code: scanData.countryCode,
      document_number: scanData.documentNumber,
      document_number_formatted: scanData.documentNumberFormatted,
      full_name: scanData.fullName,
    };

    if (bio.matched) {
      const identityProofToken = signIdentityProof({
        photoId: scanData.photoId,
        countryCode: scanData.countryCode,
        documentType: scanData.documentType,
        docHash: scanData.docHash,
        documentNumber: scanData.documentNumber,
        documentNumberFormatted: scanData.documentNumberFormatted,
        fullName: scanData.fullName,
        faceMatchPct: bio.confidencePct,
      });

      return res.status(200).json({
        verified: true,
        matched: true,
        match_pct: bio.confidencePct,
        reason: bio.reason,
        photo_id: scanData.photoId,
        extracted,
        identity_proof_token: identityProofToken,
        message: bio.message,
      });
    }

    return res.status(200).json({
      verified: false,
      matched: false,
      match_pct: bio.confidencePct,
      reason: bio.reason,
      photo_id: scanData.photoId,
      can_submit_manual: true,
      message: bio.message,
    });
  } catch (err) {
    console.error('[auth/verify-selfie]', err);
    return res.status(500).json({
      verified: false,
      message: 'No se pudo comparar la selfie en este momento. Inténtalo nuevamente.',
    });
  }
});

// Legacy compatibility stub (no external Verifik/DGII databases are ever queried)
router.post('/verify-cedula', async (_req, res) => {
  return res.status(200).json({
    valid_cedula: false,
    requires_photo_scan: true,
    lookup_status: 'photo_biometric_required',
    message: 'Ahora la verificación se realiza directamente con foto de tu documento y selfie, sin bases de datos externas.',
  });
});

// Legacy compatibility alias pointing to local photo scan
router.post('/verify-cedula-photo', async (req, res) => {
  return res.status(410).json({
    verified: false,
    message: 'Actualiza la página para usar el nuevo escáner de documento por país y verificación facial.',
  });
});

// ============================================================================
// EMAIL VERIFICATION OTP & PASSWORD RECOVERY (sends@credoapp.tech)
// ============================================================================
router.get('/email-otp/status', (_req, res) => {
  const ready = isSmtpConfigured();
  return res.json({
    smtp_configured: ready,
    required_for_register: ready,
  });
});

router.post('/otp/send', async (req, res) => {
  try {
    const { getClientIp } = require('../services/systemState');
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const purpose = String(req.body?.purpose || 'register').trim();

    if (purpose !== 'register') {
      return res.status(400).json({ error: 'Usa la recuperación de contraseña para solicitar códigos de acceso.' });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
    }
    if (!isSmtpConfigured()) {
      return res.status(503).json({
        code: 'SMTP_NOT_CONFIGURED',
        error: 'El servicio de correo institucional aún está pendiente de activación.',
      });
    }

    const [uHit, reqHit] = await Promise.all([
      pool.query(`SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1`, [cleanEmail]),
      pool.query(`SELECT id FROM registration_requests WHERE LOWER(email) = $1 AND status = 'pending' LIMIT 1`, [cleanEmail]),
    ]);
    if (uHit.rows.length > 0) {
      return res.status(409).json({ error: 'Este correo ya está registrado en Credo. Inicia sesión o recupera tu contraseña.' });
    }
    if (reqHit.rows.length > 0) {
      return res.status(409).json({ error: 'Ya existe una solicitud pendiente de revisión con este correo.' });
    }

    const clientIp = getClientIp(req);
    const issued = await issueOtp({
      email: cleanEmail,
      purpose: 'register',
      ip: clientIp,
      userAgent: req.headers['user-agent'] || '',
    });

    await sendVerificationCodeEmail({
      to: cleanEmail,
      code: issued.code,
      expiresMinutes: issued.expiresMinutes,
    });

    return res.status(200).json({
      ok: true,
      cooldown_seconds: issued.cooldownSeconds,
      expires_in_minutes: issued.expiresMinutes,
      masked_email: maskEmail(cleanEmail),
    });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code || 'OTP_ERROR',
        ...(err.cooldown_seconds ? { cooldown_seconds: err.cooldown_seconds } : {}),
      });
    }
    console.error('[auth/otp/send]', err);
    return res.status(500).json({ error: 'No se pudo enviar el código de verificación en este momento.' });
  }
});

router.post('/otp/verify', async (req, res) => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const purpose = String(req.body?.purpose || 'register').trim();

    if (purpose !== 'register') {
      return res.status(400).json({ error: 'Propósito de verificación no permitido.' });
    }

    const result = await verifyOtp({ email: cleanEmail, purpose, code, consume: false });
    return res.status(200).json({
      ok: true,
      email_verification_token: result.proofToken,
      masked_email: maskEmail(cleanEmail),
    });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code || 'OTP_VERIFY_ERROR',
        ...(err.remaining_attempts !== undefined ? { remaining_attempts: err.remaining_attempts } : {}),
      });
    }
    console.error('[auth/otp/verify]', err);
    return res.status(500).json({ error: 'No se pudo verificar el código.' });
  }
});

router.post('/password/forgot', async (req, res) => {
  try {
    const { getClientIp } = require('../services/systemState');
    const rawId = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
    if (!rawId) {
      return res.status(400).json({ error: 'Ingresa tu correo electrónico o nombre de usuario.' });
    }
    if (!isSmtpConfigured()) {
      return res.status(503).json({
        code: 'SMTP_NOT_CONFIGURED',
        error: 'El servicio de correo de recuperación aún no está activo. Contacta a sends@credoapp.tech.',
      });
    }

    const clientIp = getClientIp(req);
    const { rows } = await pool.query(
      `SELECT id, email, full_name, account_status, moderation_status
         FROM users
        WHERE LOWER(email) = $1 OR LOWER(username) = $1
        LIMIT 1`,
      [rawId]
    );
    const user = rows[0];
    const genericMsg = 'Si existe una cuenta asociada, enviamos un código de 6 dígitos a tu correo registrado.';

    const isPlaceholder =
      !user ||
      !user.email ||
      !user.email.includes('@') ||
      user.email.endsWith('@credo.org') ||
      user.email.endsWith('@credo.local') ||
      user.email.endsWith('@prereg.credoapp.tech') ||
      (user.account_status && !['active', 'deactivated'].includes(user.account_status)) ||
      user.moderation_status === 'banned';

    if (isPlaceholder) {
      return res.status(200).json({
        ok: true,
        cooldown_seconds: 60,
        expires_in_minutes: 10,
        masked_email: rawId.includes('@') ? maskEmail(rawId) : '',
        message: genericMsg,
      });
    }

    const issued = await issueOtp({
      email: user.email,
      purpose: 'password_reset',
      ip: clientIp,
      userAgent: req.headers['user-agent'] || '',
    });

    await sendPasswordResetCodeEmail({
      to: user.email,
      code: issued.code,
      expiresMinutes: issued.expiresMinutes,
      recipientName: user.full_name || '',
      ip: clientIp,
    });

    return res.status(200).json({
      ok: true,
      cooldown_seconds: issued.cooldownSeconds,
      expires_in_minutes: issued.expiresMinutes,
      masked_email: maskEmail(user.email),
      message: genericMsg,
    });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code || 'FORGOT_OTP_ERROR',
        ...(err.cooldown_seconds ? { cooldown_seconds: err.cooldown_seconds } : {}),
      });
    }
    console.error('[auth/password/forgot]', err);
    return res.status(500).json({ error: 'No se pudo procesar la recuperación en este momento.' });
  }
});

router.post('/password/verify-code', async (req, res) => {
  try {
    const rawId = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    if (!rawId || !code) {
      return res.status(400).json({ error: 'Ingresa tu correo/usuario y el código de 6 dígitos.' });
    }

    const { rows } = await pool.query(
      `SELECT id, email FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1 LIMIT 1`,
      [rawId]
    );
    const user = rows[0];
    if (!user || !user.email) {
      return res.status(400).json({ error: 'El código expiró o no es válido. Solicita uno nuevo.' });
    }

    const result = await verifyOtp({
      email: user.email,
      purpose: 'password_reset',
      code,
      consume: false,
    });
    return res.status(200).json({
      ok: true,
      reset_token: result.proofToken,
      masked_email: maskEmail(user.email),
    });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code || 'RESET_VERIFY_ERROR',
        ...(err.remaining_attempts !== undefined ? { remaining_attempts: err.remaining_attempts } : {}),
      });
    }
    console.error('[auth/password/verify-code]', err);
    return res.status(500).json({ error: 'No se pudo verificar el código de recuperación.' });
  }
});

router.post('/password/reset', async (req, res) => {
  try {
    const { getClientIp } = require('../services/systemState');
    const rawId = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const resetToken = String(req.body?.reset_token || '').trim();
    const newPassword = String(req.body?.new_password || '');

    if (!rawId) {
      return res.status(400).json({ error: 'Identificador de cuenta requerido.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ error: 'La nueva contraseña debe tener entre 6 y 128 caracteres.' });
    }

    const { rows } = await pool.query(
      `SELECT id, email, full_name, account_status, moderation_status
         FROM users
        WHERE LOWER(email) = $1 OR LOWER(username) = $1
        LIMIT 1`,
      [rawId]
    );
    const user = rows[0];
    if (
      !user ||
      !user.email ||
      (user.account_status && !['active', 'deactivated'].includes(user.account_status)) ||
      user.moderation_status === 'banned'
    ) {
      return res.status(400).json({ error: 'El código expiró o no es válido. Solicita uno nuevo.' });
    }

    let verifiedOtpId = null;
    if (resetToken) {
      const tokenCheck = await verifyEmailProofToken(resetToken, user.email, 'password_reset');
      if (tokenCheck.ok) {
        verifiedOtpId = tokenCheck.otpId;
      }
    }
    if (!verifiedOtpId) {
      if (!code) {
        return res.status(400).json({ error: 'Ingresa el código de 6 dígitos enviado a tu correo.' });
      }
      const otpRes = await verifyOtp({
        email: user.email,
        purpose: 'password_reset',
        code,
        consume: false,
      });
      verifiedOtpId = otpRes.otpId;
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await pool.query(
      `UPDATE users
          SET password_hash = $2,
              token_version = COALESCE(token_version, 1) + 1,
              email_verified = TRUE,
              email_verified_at = COALESCE(email_verified_at, NOW())
        WHERE id = $1`,
      [user.id, passwordHash]
    );
    await consumeEmailProof(verifiedOtpId);

    const clientIp = getClientIp(req);
    await recordLegalAcceptance({
      req,
      userId: user.id,
      email: user.email,
      actionType: 'password_reset',
      metadata: { revoked_sessions: true },
    });

    if (isSmtpConfigured()) {
      sendPasswordChangedNoticeEmail({
        to: user.email,
        recipientName: user.full_name || '',
        ip: clientIp,
      }).catch(() => {});
    }

    return res.status(200).json({
      ok: true,
      message: 'Tu contraseña se actualizó con éxito. Ya puedes iniciar sesión con tu nueva clave.',
    });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code || 'RESET_ERROR',
        ...(err.remaining_attempts !== undefined ? { remaining_attempts: err.remaining_attempts } : {}),
      });
    }
    console.error('[auth/password/reset]', err);
    return res.status(500).json({ error: 'No se pudo actualizar la contraseña en este momento.' });
  }
});

router.post('/register', async (req, res) => {
  try {
    await ensurePreregSchema();
    const { getSetting, getClientIp } = require('../services/systemState');
    if (getSetting('block_registrations')?.enabled) {
      return res.status(503).json({
        error: 'Los nuevos registros están temporalmente pausados por la administración de Credo.',
      });
    }
    if (!requireTermsAccepted(req, res, 'Debes aceptar los Términos y Condiciones y la Política de Privacidad y Biometría para crear tu cuenta.')) {
      return;
    }

    const {
      email,
      password,
      username,
      full_name = '',
      phone = '',
      age = null,
      cedula = '',
      ecclesiastical_rank = 'lay',
      title_prefix,
      current_office_title = '',
      bio = '',
      motto = '',
      country_code = 'DO',
      preferred_locale = 'es',
      identity_proof_token = '',
      cedula_photo_id = null,
      manual_review = false,
      selfie_data_url = '',
      email_verification_token = '',
    } = req.body || {};

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim().slice(0, 32);
    const clientIp = getClientIp(req);

    if (!cleanEmail || !cleanEmail.includes('@') || !password) {
      return res.status(400).json({ error: 'Completa tu correo electrónico y contraseña.' });
    }
    const emailOtpRequired = isSmtpConfigured();
    const emailProof = email_verification_token
      ? await verifyEmailProofToken(email_verification_token, cleanEmail, 'register')
      : { ok: false };
    if (emailOtpRequired && !emailProof.ok) {
      return res.status(400).json({
        field: 'email',
        code: 'EMAIL_OTP_REQUIRED',
        error: 'Verifica tu correo electrónico con el código de 6 dígitos antes de crear tu cuenta.',
      });
    }
    if (cleanPhone.replace(/\D/g, '').length < 8) {
      return res.status(400).json({ field: 'phone', error: 'Ingresa un número de teléfono válido.' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ field: 'password', error: 'La contraseña debe tener al menos 6 caracteres.' });
    }
    if (!ALL_RANKS.includes(ecclesiastical_rank) || ecclesiastical_rank === 'pope') {
      return res.status(400).json({ error: 'Estado eclesiástico no válido.' });
    }

    const proof = verifyIdentityProof(identity_proof_token);
    const isApprovalRank = APPROVAL_REQUIRED_RANKS.has(ecclesiastical_rank);

    let resolvedCountry = String(country_code || 'DO').trim().toUpperCase();
    let resolvedDocType = 'national_id';
    let resolvedDocNumber = '';
    let resolvedFullName = String(full_name || '').trim();
    let cHash = '';
    let verifiedPhotoId = null;
    let photoOcrText = '';
    let faceVerified = false;
    let faceMatchPct = null;
    let verifiedSource = '';

    if (proof.valid && proof.photoId) {
      // Authoritative local biometric + JSON mold verification!
      const pRes = await pool.query(
        `SELECT id, cedula_hash, ocr_text, face_verified, face_confidence_pct, document_type
           FROM cedula_photos
          WHERE id = $1
          LIMIT 1`,
        [proof.photoId]
      );
      const photoRow = pRes.rows[0];
      if (!photoRow || !photoRow.face_verified) {
        return res.status(422).json({
          field: 'document',
          error: 'La verificación facial del documento no se completó. Vuelve a tomar la selfie.',
        });
      }
      // Prevent replaying an already-used verification photo
      const usedRes = await pool.query(`SELECT id FROM users WHERE cedula_photo_id = $1 LIMIT 1`, [proof.photoId]);
      if (usedRes.rows.length > 0) {
        return res.status(409).json({
          field: 'document',
          error: 'Esta verificación ya fue utilizada en otra cuenta. Escanea nuevamente tu documento.',
        });
      }

      resolvedCountry = proof.countryCode || 'DO';
      resolvedDocType = proof.documentType || photoRow.document_type || 'national_id';
      resolvedDocNumber = proof.documentNumber;
      resolvedFullName = proof.fullName || resolvedFullName;
      cHash = proof.docHash || hashDocumentId(resolvedCountry, resolvedDocNumber);
      verifiedPhotoId = photoRow.id;
      photoOcrText = photoRow.ocr_text || '';
      faceVerified = true;
      faceMatchPct = Number(photoRow.face_confidence_pct || proof.faceMatchPct || 0);
      verifiedSource = 'id_mold_biometric';
    } else if (manual_review && cedula_photo_id && Number.isInteger(Number(cedula_photo_id))) {
      // Optional manual fallback when physical ID is too damaged/worn for auto OCR/selfie
      const pRes = await pool.query(
        `SELECT id, ocr_text, country_code, document_type, selfie_data, face_verified, face_confidence_pct
           FROM cedula_photos
          WHERE id = $1
          LIMIT 1`,
        [Number(cedula_photo_id)]
      );
      if (!pRes.rows[0]) {
        return res.status(400).json({
          field: 'document',
          error: 'Primero toma o sube una foto de tu documento de identidad.',
        });
      }
      if (resolvedFullName.split(/\s+/).filter((w) => w.length >= 2).length < 2) {
        return res.status(400).json({
          field: 'full_name',
          error: 'Escribe tu nombre y apellidos completos tal como figuran en tu documento.',
        });
      }
      const tpl = getCountryTemplate(resolvedCountry) || getCountryTemplate('DO');
      resolvedCountry = tpl.code;
      resolvedDocType = tpl.documentType || 'national_id';
      resolvedDocNumber = cleanupDocumentNumber(cedula, tpl.idNumber.cleanup);
      const idCheck = validateIdByTemplate(resolvedDocNumber, tpl);
      if (!resolvedDocNumber || !idCheck.valid) {
        return res.status(400).json({
          field: 'cedula',
          error: `Ingresa un ${tpl.idNumber.label} válido (${tpl.idNumber.placeholder}) para ${tpl.name}.`,
        });
      }
      cHash = hashDocumentId(resolvedCountry, resolvedDocNumber);
      verifiedPhotoId = pRes.rows[0].id;
      photoOcrText = pRes.rows[0].ocr_text || '';
      faceVerified = Boolean(pRes.rows[0].face_verified);
      faceMatchPct = pRes.rows[0].face_confidence_pct || null;
      verifiedSource = 'photo_manual_review';

      // Attach optional selfie if sent during manual review submission
      if (!pRes.rows[0].selfie_data && selfie_data_url) {
        const sCheck = parseAndValidateImageDataUrl(selfie_data_url, 10 * 1024 * 1024);
        if (sCheck.ok) {
          await pool.query(
            `UPDATE cedula_photos SET selfie_mime_type = $2, selfie_data = $3 WHERE id = $1`,
            [verifiedPhotoId, sCheck.mime, sCheck.buffer]
          );
        }
      }
    } else {
      return res.status(422).json({
        error_code: 'ID_PHOTO_BIOMETRIC_REQUIRED',
        field: 'document',
        error: 'Escanea tu documento con el molde de tu país y completa la selfie de comprobación para registrarte.',
      });
    }

    if (!resolvedFullName || resolvedFullName.split(/\s+/).filter(Boolean).length < 2) {
      return res.status(400).json({ field: 'full_name', error: 'No se pudo obtener un nombre completo válido.' });
    }

    const baseUsername = (username || cleanEmail.split('@')[0])
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 28);
    const finalUsername = baseUsername || `user_${Date.now()}`;
    const cEnc = encryptCedula(resolvedDocNumber);
    const cMasked = maskCedula(resolvedDocNumber, resolvedCountry);
    const shortCountryCode = resolvedCountry === 'PASSPORT' ? 'INTL' : resolvedCountry.slice(0, 4);

    const [existingUser, existingReq] = await Promise.all([
      pool.query(
        `SELECT id, email, username, cedula_hash
           FROM users
          WHERE LOWER(email) = $1 OR LOWER(username) = $2 OR cedula_hash = $3
          LIMIT 1`,
        [cleanEmail, finalUsername, cHash]
      ),
      pool.query(
        `SELECT id, status, email, cedula_hash
           FROM registration_requests
          WHERE (LOWER(email) = $1 OR cedula_hash = $2) AND status = 'pending'
          LIMIT 1`,
        [cleanEmail, cHash]
      ),
    ]);

    if (existingUser.rows.length > 0) {
      const hit = existingUser.rows[0];
      if (hit.cedula_hash === cHash) {
        return res.status(409).json({
          field: 'cedula',
          error: 'Este documento de identidad ya está vinculado a una cuenta en Credo.',
        });
      }
      return res.status(409).json({
        field: 'email',
        error: 'Este correo o nombre de usuario ya está registrado.',
      });
    }
    if (existingReq.rows.length > 0) {
      return res.status(409).json({
        pending_approval: true,
        error: 'Ya existe una solicitud pendiente de revisión con este correo o documento.',
      });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const prefix =
      title_prefix !== undefined
        ? String(title_prefix).trim()
        : DEFAULT_PREFIX_BY_RANK[ecclesiastical_rank] || '';
    const officialResolvedName = normalizeExactFullName(resolvedFullName);

    // 1. Clergy / Religious / Deacon / Nun / Seminarian / Church -> Credo Core OS approval queue (with verified ID + selfie!)
    if (isApprovalRank) {
      const { rows: reqRows } = await pool.query(
        `INSERT INTO registration_requests (
           request_kind, full_name, username, email, phone, password_hash,
           ecclesiastical_rank, title_prefix, current_office_title, bio,
           country_code, preferred_locale, cedula_hash, cedula_encrypted,
           cedula_masked, cedula_official_name, cedula_name_matched,
           cedula_photo_id, cedula_ocr_text, cedula_verified_source,
           id_document_country, id_document_type, face_verified, face_match_pct,
           terms_accepted_version, terms_accepted_at,
           status, ip_address
         ) VALUES (
           'clergy', $1, $2, $3, $4, $5,
           $6, $7, $8, $9,
           $10, $11, $12, $13,
           $14, $15, $16,
           $17, $18, $19,
           $20, $21, $22, $23,
           $25, NOW(),
           'pending', $24
         ) RETURNING id, created_at`,
        [
          resolvedFullName.slice(0, 120),
          finalUsername,
          cleanEmail,
          cleanPhone,
          passwordHash,
          ecclesiastical_rank,
          prefix,
          String(current_office_title || '').trim().slice(0, 160),
          String(bio || '').trim().slice(0, 500),
          shortCountryCode,
          String(preferred_locale || 'es').slice(0, 5),
          cHash,
          cEnc,
          cMasked,
          officialResolvedName,
          Boolean(proof.valid),
          verifiedPhotoId,
          photoOcrText,
          verifiedSource,
          resolvedCountry,
          resolvedDocType,
          faceVerified,
          faceMatchPct,
          clientIp.slice(0, 64),
          CURRENT_TERMS_VERSION,
        ]
      );

      await recordLegalAcceptance({
        req,
        email: cleanEmail,
        actionType: 'register_clergy',
        metadata: { request_id: reqRows[0].id, rank: ecclesiastical_rank, country: resolvedCountry },
      });
      if (emailProof.ok && emailProof.otpId) {
        await consumeEmailProof(emailProof.otpId);
      }
      if (isSmtpConfigured()) {
        sendWelcomeEmail({ to: cleanEmail, recipientName: resolvedFullName, isPending: true }).catch(() => {});
      }

      return res.status(202).json({
        pending_approval: true,
        request_id: reqRows[0].id,
        message:
          'Solicitud enviada correctamente con tu documento y selfie verificados. Tu ministerio será confirmado pronto por la administración de Credo.',
      });
    }

    // 2. Manual review fallback for damaged/unreadable physical IDs (only if user opted into manual review)
    if (!proof.valid) {
      const { rows: reqRows } = await pool.query(
        `INSERT INTO registration_requests (
           request_kind, full_name, username, email, phone, password_hash,
           ecclesiastical_rank, title_prefix, current_office_title, bio,
           country_code, preferred_locale, cedula_hash, cedula_encrypted,
           cedula_masked, cedula_official_name, cedula_name_matched,
           cedula_photo_id, cedula_ocr_text, cedula_verified_source,
           id_document_country, id_document_type, face_verified, face_match_pct,
           terms_accepted_version, terms_accepted_at,
           status, ip_address
         ) VALUES (
           'lay_manual', $1, $2, $3, $4, $5,
           $6, '', '', '',
           $7, $8, $9, $10,
           $11, '', FALSE,
           $12, $13, $14,
           $15, $16, $17, $18,
           $20, NOW(),
           'pending', $19
         ) RETURNING id`,
        [
          resolvedFullName.slice(0, 120),
          finalUsername,
          cleanEmail,
          cleanPhone,
          passwordHash,
          ecclesiastical_rank,
          shortCountryCode,
          String(preferred_locale || 'es').slice(0, 5),
          cHash,
          cEnc,
          cMasked,
          verifiedPhotoId,
          photoOcrText,
          verifiedSource,
          resolvedCountry,
          resolvedDocType,
          faceVerified,
          faceMatchPct,
          clientIp.slice(0, 64),
          CURRENT_TERMS_VERSION,
        ]
      );
      await recordLegalAcceptance({
        req,
        email: cleanEmail,
        actionType: 'register_manual',
        metadata: { request_id: reqRows[0].id, country: resolvedCountry },
      });
      if (emailProof.ok && emailProof.otpId) {
        await consumeEmailProof(emailProof.otpId);
      }
      if (isSmtpConfigured()) {
        sendWelcomeEmail({ to: cleanEmail, recipientName: resolvedFullName, isPending: true }).catch(() => {});
      }
      return res.status(202).json({
        pending_approval: true,
        request_id: reqRows[0].id,
        message: 'Tus fotos fueron enviadas a verificación manual rápida por el equipo de Credo.',
      });
    }

    // 3. Civil Laico with verified Country JSON Mold + Biometric Selfie Match -> INSTANT ACTIVE ACCOUNT!
    const regAgeInfo = classifyAge(age);
    const avatarColor = DEFAULT_COLOR_BY_RANK[ecclesiastical_rank] || '#007AFF';
    const { rows } = await pool.query(
      `INSERT INTO users (
         email, password_hash, username, full_name, title_prefix,
         ecclesiastical_rank, religious_order_initials, primary_unit_id,
         religious_order_id, current_office_title, bio, motto,
         country_code, languages, preferred_locale, avatar_color,
         verification_status, phone, age, age_group, cedula_hash, cedula_encrypted,
         cedula_masked, cedula_official_name, cedula_verified,
         cedula_photo_id, cedula_ocr_text, cedula_verified_source,
         id_document_country, id_document_type, face_verified, face_match_pct,
         terms_accepted_version, terms_accepted_at,
         email_verified, email_verified_at,
         account_status, last_ip
       ) VALUES ($1,$2,$3,$4,$5,$6,'',NULL,NULL,$7,$8,$9,$10,$11,$12,$13,'verified',$14,$29,$30,$15,$16,$17,$18,TRUE,$19,$20,$21,$22,$23,$24,$25,$27,NOW(),$28,CASE WHEN $28 THEN NOW() ELSE NULL END,'active',$26)
       RETURNING *`,
      [
        cleanEmail,
        passwordHash,
        finalUsername,
        resolvedFullName.slice(0, 120),
        prefix,
        ecclesiastical_rank,
        String(current_office_title).trim(),
        String(bio).trim(),
        String(motto).trim(),
        shortCountryCode,
        [String(preferred_locale || 'es').slice(0, 5)],
        String(preferred_locale || 'es').slice(0, 5),
        avatarColor,
        cleanPhone,
        cHash,
        cEnc,
        cMasked,
        officialResolvedName,
        verifiedPhotoId,
        photoOcrText,
        verifiedSource,
        resolvedCountry,
        resolvedDocType,
        true,
        faceMatchPct,
        clientIp.slice(0, 64),
        CURRENT_TERMS_VERSION,
        Boolean(emailProof.ok),
        regAgeInfo.age,
        regAgeInfo.code,
      ]
    );

    const user = rows[0];
    if (emailProof.ok && emailProof.otpId) {
      await consumeEmailProof(emailProof.otpId);
    }
    await recordLegalAcceptance({
      req,
      userId: user.id,
      email: cleanEmail,
      actionType: 'register',
      metadata: { country: resolvedCountry, face_match_pct: faceMatchPct, email_verified: Boolean(emailProof.ok) },
    });
    if (isSmtpConfigured()) {
      sendWelcomeEmail({ to: cleanEmail, recipientName: resolvedFullName, isPending: false }).catch(() => {});
    }
    apiCache.invalidate('users:');
    apiCache.invalidate('stats:');

    const token = signToken(user);
    const enriched = await enrichUser(user);
    return res.status(201).json({ token, user: enriched });
  } catch (err) {
    console.error('[auth/register]', err);
    return res.status(500).json({ error: 'No se pudo procesar el registro.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { identifier, email, password, totp_code = '' } = req.body || {};
    const loginId = String(identifier || email || '').trim().toLowerCase();
    if (!loginId || !password) {
      return res.status(400).json({ error: 'Ingresa tu correo/usuario y contraseña.' });
    }
    if (
      !requireTermsAccepted(
        req,
        res,
        'Debes confirmar el botón "Aceptar Términos y Condiciones" para iniciar sesión en Credo.'
      )
    ) {
      return;
    }

    const { rows } = await pool.query(
      `SELECT * FROM users WHERE LOWER(email) = $1 OR LOWER(username) = $1 LIMIT 1`,
      [loginId]
    );
    const user = rows[0];
    if (!user) {
      const pendingCheck = await pool.query(
        `SELECT status FROM registration_requests WHERE LOWER(email) = $1 OR LOWER(username) = $1 ORDER BY created_at DESC LIMIT 1`,
        [loginId]
      );
      if (pendingCheck.rows[0]?.status === 'pending') {
        return res.status(403).json({
          pending_approval: true,
          error: 'Tu solicitud de cuenta está en revisión por la administración de Credo.',
        });
      }
      if (pendingCheck.rows[0]?.status === 'rejected') {
        return res.status(403).json({
          error: 'Tu solicitud de registro no fue aprobada.',
        });
      }
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    const ok = await bcrypt.compare(String(password), user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    if (user.totp_enabled && !user.is_cto) {
      const cleanOtp = String(totp_code || '').replace(/[\s-]+/g, '').trim();
      if (!cleanOtp) {
        return res.status(200).json({
          requires_2fa: true,
          message: 'Ingresa el código de 6 dígitos de tu Google Authenticator.',
        });
      }
      let otpValid = false;
      if (/^\d{6}$/.test(cleanOtp)) {
        const secB32 = decryptTotpSecret(user.totp_secret_encrypted);
        const check = verifyTotpCode(secB32, cleanOtp, user.totp_last_used_step);
        if (check.valid) {
          otpValid = true;
          await pool.query(`UPDATE users SET totp_last_used_step = $2 WHERE id = $1`, [user.id, check.matchedStep]);
        }
      } else {
        const cleanAlpha = cleanOtp.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (cleanAlpha.length === 8 && Array.isArray(user.totp_backup_hashes) && user.totp_backup_hashes.length > 0) {
          const candidateHash = hashBackupCode(cleanAlpha);
          if (user.totp_backup_hashes.includes(candidateHash)) {
            otpValid = true;
            const remaining = user.totp_backup_hashes.filter((h) => h !== candidateHash);
            await pool.query(`UPDATE users SET totp_backup_hashes = $2 WHERE id = $1`, [user.id, remaining]);
          }
        }
      }
      if (!otpValid) {
        return res.status(401).json({
          requires_2fa: true,
          error: 'Código A2F inválido o expirado. Intenta con el código actual.',
        });
      }
    }

    const isSelfDeactivated =
      user.account_status === 'deactivated' && (user.moderation_status || 'active') === 'active';

    if (
      (!isSelfDeactivated && user.account_status && user.account_status !== 'active') ||
      user.moderation_status === 'banned' ||
      (user.moderation_status === 'suspended' &&
        (!user.suspended_until || new Date(user.suspended_until).getTime() > Date.now()))
    ) {
      return res.status(403).json({
        error:
          user.moderation_reason ||
          (user.account_status === 'pending'
            ? 'Tu cuenta está pendiente de confirmación administrativa.'
            : 'Esta cuenta ha sido suspendida o bloqueada por la administración de Credo.'),
      });
    }

    if (isSelfDeactivated) {
      await pool.query(
        `UPDATE users SET account_status = 'active', updated_at = NOW() WHERE id = $1`,
        [user.id]
      );
      user.account_status = 'active';
      invalidateAccountCaches();
    }

    const { getClientIp } = require('../services/systemState');
    const sigRecord = await recordLegalAcceptance({
      req,
      userId: user.id,
      email: user.email || '',
      actionType: 'login',
      metadata: { login_identifier: loginId, reactivated: isSelfDeactivated },
    });
    pool
      .query(`UPDATE users SET last_ip = $2, last_user_agent = $3, last_seen_at = NOW() WHERE id = $1`, [
        user.id,
        getClientIp(req),
        String(req.headers['user-agent'] || '').slice(0, 220),
      ])
      .catch(() => {});

    const token = signToken(user);
    const enriched = await enrichUser(user);
    return res.json({
      token,
      reactivated: isSelfDeactivated,
      terms_signature_hash: sigRecord?.signature_hash || '',
      user: { ...enriched, role: user.role || 'user' },
    });
  } catch (err) {
    console.error('[auth/login]', err);
    return res.status(500).json({ error: 'No se pudo iniciar sesión en este momento.' });
  }
});

// GET /api/v1/auth/google/config — Public Firebase Web SDK client identifiers for Google OAuth
router.get('/google/config', (_req, res) => {
  return res.json(getFirebasePublicConfig());
});

// POST /api/v1/auth/google — Verify Firebase Google ID token, sign in or create active lay account
router.post('/google', async (req, res) => {
  try {
    await ensurePreregSchema();
    const { id_token = '', totp_code = '' } = req.body || {};
    const rawIdToken = String(id_token || '').trim();
    if (!rawIdToken) {
      return res.status(400).json({ error: 'Falta el token de autenticación de Google.' });
    }

    if (
      !requireTermsAccepted(
        req,
        res,
        'Debes aceptar los Términos y Condiciones para continuar con Google.'
      )
    ) {
      return;
    }

    let fbUser;
    try {
      fbUser = await verifyFirebaseIdToken(rawIdToken);
    } catch (verifyErr) {
      console.warn('[auth/google] invalid token:', verifyErr.message);
      return res.status(401).json({ error: 'La sesión de Google no es válida o expiró. Intenta nuevamente.' });
    }

    const { rows } = await pool.query(
      `SELECT * FROM users WHERE (firebase_uid <> '' AND firebase_uid = $1) OR LOWER(email) = $2 LIMIT 1`,
      [fbUser.uid, fbUser.email]
    );
    const existing = rows[0];
    const safePicture = /^https:\/\//i.test(fbUser.picture) ? fbUser.picture.slice(0, 500) : '';
    const clientIp = String(getClientIp(req) || '').slice(0, 64);
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 220);

    if (existing) {
      const isSelfDeactivated =
        existing.account_status === 'deactivated' && (existing.moderation_status || 'active') === 'active';

      if (
        (!isSelfDeactivated && existing.account_status && existing.account_status !== 'active') ||
        existing.moderation_status === 'banned' ||
        (existing.moderation_status === 'suspended' &&
          (!existing.suspended_until || new Date(existing.suspended_until).getTime() > Date.now()))
      ) {
        return res.status(403).json({
          error:
            existing.moderation_reason ||
            (existing.account_status === 'pending'
              ? 'Tu cuenta está pendiente de confirmación administrativa.'
              : 'Esta cuenta ha sido suspendida o bloqueada por la administración de Credo.'),
        });
      }

      if (existing.totp_enabled && !existing.is_cto) {
        const cleanOtp = String(totp_code || '').replace(/[\s-]+/g, '').trim();
        if (!cleanOtp) {
          return res.status(200).json({
            requires_2fa: true,
            message: 'Ingresa el código de 6 dígitos de tu Google Authenticator.',
          });
        }
        let otpValid = false;
        if (/^\d{6}$/.test(cleanOtp)) {
          const secB32 = decryptTotpSecret(existing.totp_secret_encrypted);
          const check = verifyTotpCode(secB32, cleanOtp, existing.totp_last_used_step);
          if (check.valid) {
            otpValid = true;
            await pool.query(`UPDATE users SET totp_last_used_step = $2 WHERE id = $1`, [existing.id, check.matchedStep]);
          }
        } else {
          const cleanAlpha = cleanOtp.toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (cleanAlpha.length === 8 && Array.isArray(existing.totp_backup_hashes) && existing.totp_backup_hashes.length > 0) {
            const candidateHash = hashBackupCode(cleanAlpha);
            if (existing.totp_backup_hashes.includes(candidateHash)) {
              otpValid = true;
              const remaining = existing.totp_backup_hashes.filter((h) => h !== candidateHash);
              await pool.query(`UPDATE users SET totp_backup_hashes = $2 WHERE id = $1`, [existing.id, remaining]);
            }
          }
        }
        if (!otpValid) {
          return res.status(401).json({
            requires_2fa: true,
            error: 'Código A2F inválido o expirado. Intenta con el código actual.',
          });
        }
      }

      if (isSelfDeactivated) {
        await pool.query(
          `UPDATE users SET account_status = 'active', updated_at = NOW() WHERE id = $1`,
          [existing.id]
        );
        existing.account_status = 'active';
        invalidateAccountCaches();
      }

      await pool
        .query(
          `UPDATE users
              SET firebase_uid = CASE WHEN COALESCE(firebase_uid, '') = '' THEN $2 ELSE firebase_uid END,
                  avatar_url = CASE WHEN COALESCE(avatar_url, '') = '' THEN $3 ELSE avatar_url END,
                  email_verified = TRUE,
                  email_verified_at = COALESCE(email_verified_at, NOW()),
                  last_ip = $4,
                  last_user_agent = $5,
                  last_seen_at = NOW()
            WHERE id = $1`,
          [existing.id, fbUser.uid, safePicture, clientIp, userAgent]
        )
        .catch(() => {});

      const sigRecord = await recordLegalAcceptance({
        req,
        userId: existing.id,
        email: existing.email || fbUser.email,
        actionType: 'google_login',
        metadata: { provider: fbUser.signInProvider, firebase_uid: fbUser.uid, reactivated: isSelfDeactivated },
      });

      const refreshed = await pool.query(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [existing.id]);
      const userRow = refreshed.rows[0] || existing;
      const token = signToken(userRow);
      const enriched = await enrichUser(userRow);
      return res.json({
        token,
        reactivated: isSelfDeactivated,
        terms_signature_hash: sigRecord?.signature_hash || '',
        user: { ...enriched, role: userRow.role || 'user' },
        is_new_user: false,
      });
    }

    const pendingCheck = await pool.query(
      `SELECT status FROM registration_requests WHERE LOWER(email) = $1 ORDER BY created_at DESC LIMIT 1`,
      [fbUser.email]
    );
    if (pendingCheck.rows[0]?.status === 'pending') {
      return res.status(403).json({
        pending_approval: true,
        error: 'Tu solicitud de cuenta está en revisión por la administración de Credo.',
      });
    }
    if (pendingCheck.rows[0]?.status === 'rejected') {
      return res.status(403).json({
        error: 'Tu solicitud de registro no fue aprobada.',
      });
    }

    const emailLocal = fbUser.email.split('@')[0] || 'fiel';
    const rawDisplay = (fbUser.name || emailLocal).replace(/\s+/g, ' ').trim();
    const cleanName = (rawDisplay.length >= 2 ? rawDisplay : emailLocal).slice(0, 120);

    let candidateUsername = buildPreregUsernameSlug(cleanName);
    const existsU = await pool.query(`SELECT 1 FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`, [candidateUsername]);
    if (existsU.rows[0]) {
      candidateUsername = `${candidateUsername.slice(0, 20)}_${crypto.randomBytes(2).toString('hex')}`;
    }

    const randomPassHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    const ins = await pool.query(
      `INSERT INTO users (
         email, password_hash, username, full_name,
         ecclesiastical_rank, country_code, languages, preferred_locale,
         avatar_color, avatar_url, verification_status, verification_note,
         is_admin, account_status, moderation_status, security_tier,
         firebase_uid, email_verified, email_verified_at,
         terms_accepted_version, terms_accepted_at,
         last_ip, last_user_agent, last_seen_at
       ) VALUES (
         $1, $2, $3, $4,
         'lay', 'DO', ARRAY['es'], 'es',
         '#007AFF', $5, 'verified', 'Verificado vía Google OAuth',
         FALSE, 'active', 'active', 'standard',
         $6, TRUE, NOW(),
         $7, NOW(),
         $8, $9, NOW()
       )
       RETURNING *`,
      [
        fbUser.email,
        randomPassHash,
        candidateUsername,
        cleanName,
        safePicture,
        fbUser.uid,
        CURRENT_TERMS_VERSION,
        clientIp,
        userAgent,
      ]
    );

    const newUser = ins.rows[0];
    const sigRecord = await recordLegalAcceptance({
      req,
      userId: newUser.id,
      email: fbUser.email,
      actionType: 'google_register',
      metadata: { provider: fbUser.signInProvider, firebase_uid: fbUser.uid },
    });

    if (isSmtpConfigured()) {
      sendWelcomeEmail({ to: fbUser.email, recipientName: cleanName, isPending: false }).catch(() => {});
    }

    apiCache.invalidate('users:');
    apiCache.invalidate('stats:');

    const token = signToken(newUser);
    const enriched = await enrichUser(newUser);
    return res.status(201).json({
      token,
      terms_signature_hash: sigRecord?.signature_hash || '',
      user: { ...enriched, role: newUser.role || 'user' },
      is_new_user: true,
    });
  } catch (err) {
    console.error('[auth/google]', err);
    return res.status(500).json({ error: 'No se pudo completar el acceso con Google en este momento.' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const enriched = await enrichUser(req.user);
    return res.json({
      user: {
        ...enriched,
        role: req.user.role || 'user',
        moderation_status: req.user.moderation_status || 'active',
        is_impersonating: Boolean(req.user._impersonated_by),
        impersonator_name: req.user._impersonator_name || '',
      },
    });
  } catch (err) {
    console.error('[auth/me]', err);
    return res.status(500).json({ error: 'No se pudo cargar tu perfil.' });
  }
});

// ============================================================================
// USER SELF-SERVICE SECURITY: A2F (TOTP) + COMPLETE PRE-REGISTRATION
// ============================================================================
router.get('/2fa/status', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, email, phone, full_name, totp_enabled, totp_enrolled_at,
              totp_backup_hashes, security_tier, cedula_verified, is_cto, is_ceo,
              COALESCE(firebase_uid, '') AS firebase_uid
         FROM users WHERE id = $1 LIMIT 1`,
      [req.user.id]
    );
    const u = rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
    const emailStr = String(u.email || '').trim();
    const isPreregEmail = /@prereg\.credoapp\.tech$/i.test(emailStr);
    return res.json({
      totp_enabled: Boolean(u.totp_enabled),
      totp_enrolled_at: u.totp_enrolled_at || null,
      backup_codes_count: Array.isArray(u.totp_backup_hashes) ? u.totp_backup_hashes.length : 0,
      security_tier: u.security_tier || 'standard',
      is_prereg_basic: (u.security_tier || 'standard') === 'prereg_basic' || isPreregEmail,
      email: isPreregEmail ? '' : emailStr,
      phone: u.phone || '',
      cedula_verified: Boolean(u.cedula_verified),
      is_cto: Boolean(u.is_cto),
      is_ceo: Boolean(u.is_ceo),
      has_google: Boolean(u.firebase_uid),
    });
  } catch (err) {
    console.error('[auth/2fa/status]', err);
    return res.status(500).json({ error: 'No se pudo consultar el estado de seguridad.' });
  }
});

router.post('/2fa/enroll', requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, email, username, is_cto, totp_enabled FROM users WHERE id = $1 LIMIT 1`,
      [req.user.id]
    );
    const u = rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (u.is_cto) {
      return res.status(400).json({ error: 'La cuenta ejecutiva usa el A2F maestro de Credo Core OS.' });
    }
    if (u.totp_enabled) {
      return res.status(400).json({ error: 'Tu A2F ya está activo. Desactívalo primero si deseas cambiarlo.' });
    }
    const secretBase32 = generateTotpSecretBase32();
    const encrypted = encryptTotpSecret(secretBase32);
    const label = /@prereg\.credoapp\.tech$/i.test(u.email || '') ? u.username : u.email || u.username;
    const { otpauthUrl, qrSvg } = await buildEnrollmentQr({ accountLabel: label, secretBase32 });
    await pool.query(`UPDATE users SET totp_secret_encrypted = $2, updated_at = NOW() WHERE id = $1`, [
      u.id,
      encrypted,
    ]);
    return res.json({
      secret_base32: secretBase32,
      otpauth_url: otpauthUrl,
      qr_svg: qrSvg,
    });
  } catch (err) {
    console.error('[auth/2fa/enroll]', err);
    return res.status(500).json({ error: 'No se pudo generar tu clave A2F.' });
  }
});

router.post('/2fa/confirm', requireAuth, async (req, res) => {
  try {
    const code = String(req.body?.totp_code || req.body?.codigo || '').trim();
    const { rows } = await pool.query(
      `SELECT id, totp_secret_encrypted, is_cto FROM users WHERE id = $1 LIMIT 1`,
      [req.user.id]
    );
    const u = rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (u.is_cto) return res.status(400).json({ error: 'No permitido en cuenta ejecutiva.' });

    const secretBase32 = decryptTotpSecret(u.totp_secret_encrypted);
    if (!secretBase32) {
      return res.status(400).json({ error: 'Primero genera tu código QR de A2F.' });
    }
    const check = verifyTotpCode(secretBase32, code, 0, { allowCurrentStepReuse: true });
    if (!check.valid) {
      return res.status(400).json({ error: 'El código de 6 dígitos no coincide. Revisa tu Google Authenticator.' });
    }
    const { plainCodes, hashes } = generateBackupCodes(8);
    await pool.query(
      `UPDATE users
          SET totp_enabled = TRUE,
              totp_backup_hashes = $2,
              totp_last_used_step = $3,
              totp_enrolled_at = NOW(),
              updated_at = NOW()
        WHERE id = $1`,
      [u.id, hashes, check.matchedStep]
    );
    return res.json({ ok: true, totp_enabled: true, backup_codes: plainCodes });
  } catch (err) {
    console.error('[auth/2fa/confirm]', err);
    return res.status(500).json({ error: 'No se pudo confirmar tu A2F.' });
  }
});

router.post('/2fa/disable', requireAuth, async (req, res) => {
  try {
    const code = String(req.body?.totp_code || req.body?.codigo || '').replace(/[\s-]+/g, '').trim();
    const { rows } = await pool.query(
      `SELECT id, is_cto, totp_enabled, totp_secret_encrypted, totp_last_used_step, totp_backup_hashes
         FROM users WHERE id = $1 LIMIT 1`,
      [req.user.id]
    );
    const u = rows[0];
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (u.is_cto) return res.status(400).json({ error: 'No puedes desactivar el A2F maestro desde aquí.' });
    if (!u.totp_enabled) return res.json({ ok: true, totp_enabled: false });

    let valid = false;
    if (/^\d{6}$/.test(code)) {
      const sec = decryptTotpSecret(u.totp_secret_encrypted);
      valid = verifyTotpCode(sec, code, u.totp_last_used_step, { allowCurrentStepReuse: false }).valid;
    } else {
      const alpha = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (alpha.length === 8 && Array.isArray(u.totp_backup_hashes)) {
        valid = u.totp_backup_hashes.includes(hashBackupCode(alpha));
      }
    }
    if (!valid) {
      return res.status(401).json({ error: 'Código A2F incorrecto para desactivar la protección.' });
    }
    await pool.query(
      `UPDATE users
          SET totp_enabled = FALSE,
              totp_secret_encrypted = '',
              totp_backup_hashes = '{}',
              updated_at = NOW()
        WHERE id = $1`,
      [u.id]
    );
    return res.json({ ok: true, totp_enabled: false });
  } catch (err) {
    console.error('[auth/2fa/disable]', err);
    return res.status(500).json({ error: 'No se pudo desactivar el A2F.' });
  }
});

router.post('/upgrade-prereg', requireAuth, async (req, res) => {
  try {
    await ensurePreregSchema();
    const { email = '', password = '', full_name = '' } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPass = String(password || '');
    const cleanName = String(full_name || '').trim().replace(/\s+/g, ' ').slice(0, 120);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || /@prereg\.credoapp\.tech$/i.test(cleanEmail)) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico real y válido.' });
    }
    if (rawPass.length < 8) {
      return res.status(400).json({ error: 'Tu contraseña debe tener al menos 8 caracteres.' });
    }

    const dup = await pool.query(
      `SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1`,
      [cleanEmail, req.user.id]
    );
    if (dup.rows[0]) {
      return res.status(409).json({ error: 'Este correo ya está en uso por otra cuenta.' });
    }

    const passwordHash = await bcrypt.hash(rawPass, 10);
    const { rows } = await pool.query(
      `UPDATE users
          SET email = $2,
              password_hash = $3,
              full_name = COALESCE(NULLIF($4, ''), full_name),
              security_tier = CASE WHEN security_tier = 'prereg_basic' THEN 'standard' ELSE security_tier END,
              updated_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [req.user.id, cleanEmail, passwordHash, cleanName]
    );
    const updated = rows[0];
    apiCache.invalidate('users:');
    if (isSmtpConfigured()) {
      sendWelcomeEmail({
        to: cleanEmail,
        recipientName: updated.full_name || '',
        isPending: false,
      }).catch(() => {});
    }
    const token = signToken(updated);
    const enriched = await enrichUser(updated);
    return res.json({ ok: true, token, user: enriched });
  } catch (err) {
    console.error('[auth/upgrade-prereg]', err);
    return res.status(500).json({ error: 'No se pudieron guardar tus credenciales.' });
  }
});

// ============================================================================
// SELF-SERVICE ACCOUNT LIFECYCLE: DEACTIVATE & PERMANENT DELETE (3-STEP FLOW)
// Step 1: Email 6-digit confirmation code -> Step 2: Password (or Google re-auth) -> Step 3: Type ELIMINAR / DESACTIVAR
// ============================================================================
function resolveLifecycleAction(raw) {
  const action = String(raw || '').trim().toLowerCase();
  if (action === 'delete') {
    return { action: 'delete', purpose: 'account_delete', requiredPhrase: 'ELIMINAR' };
  }
  if (action === 'deactivate') {
    return { action: 'deactivate', purpose: 'account_deactivate', requiredPhrase: 'DESACTIVAR' };
  }
  return null;
}

function isUsableRealEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return false;
  if (/@(prereg\.credoapp\.tech|credo\.org|credo\.local)$/i.test(e)) return false;
  return true;
}

async function loadLifecycleUser(userId) {
  const { rows } = await pool.query(
    `SELECT id, email, username, full_name, password_hash, is_ceo, is_cto,
            account_status, security_tier, COALESCE(firebase_uid, '') AS firebase_uid
       FROM users
      WHERE id = $1
      LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

router.post('/account/lifecycle/send-code', requireAuth, async (req, res) => {
  try {
    const spec = resolveLifecycleAction(req.body?.action);
    if (!spec) {
      return res.status(400).json({ error: 'Acción inválida. Usa delete o deactivate.' });
    }
    const u = await loadLifecycleUser(req.user.id);
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (u.is_ceo || u.is_cto) {
      return res.status(403).json({
        error: 'Las cuentas ejecutivas de Credo no pueden desactivarse ni eliminarse desde Configuración.',
      });
    }
    if (!isUsableRealEmail(u.email)) {
      return res.status(400).json({
        code: 'EMAIL_REQUIRED',
        error: 'Primero agrega tu correo electrónico y contraseña en «Continuar pre-registro» para recibir el código de confirmación.',
      });
    }
    if (!isSmtpConfigured()) {
      return res.status(503).json({
        error: 'El servicio de correo de verificación no está disponible en este momento.',
      });
    }

    const clientIp = getClientIp(req);
    const issued = await issueOtp({
      email: u.email,
      purpose: spec.purpose,
      ip: clientIp,
      userAgent: req.headers['user-agent'] || '',
    });

    await sendAccountLifecycleCodeEmail({
      to: u.email,
      code: issued.code,
      action: spec.action,
      expiresMinutes: issued.expiresMinutes,
      recipientName: u.full_name || '',
      ip: clientIp,
    });

    return res.json({
      ok: true,
      action: spec.action,
      masked_email: maskEmail(u.email),
      cooldown_seconds: issued.cooldownSeconds,
      expires_in_minutes: issued.expiresMinutes,
    });
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code,
        cooldown_seconds: err.cooldown_seconds,
      });
    }
    console.error('[auth/account/lifecycle/send-code]', err);
    return res.status(500).json({ error: 'No se pudo enviar el código de confirmación a tu correo.' });
  }
});

router.post('/account/lifecycle/verify-code', requireAuth, async (req, res) => {
  try {
    const spec = resolveLifecycleAction(req.body?.action);
    if (!spec) return res.status(400).json({ error: 'Acción inválida.' });
    const u = await loadLifecycleUser(req.user.id);
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (u.is_ceo || u.is_cto) {
      return res.status(403).json({ error: 'Las cuentas ejecutivas están protegidas.' });
    }
    if (!isUsableRealEmail(u.email)) {
      return res.status(400).json({ error: 'Tu cuenta no tiene un correo válido configurado.' });
    }

    const verified = await verifyOtp({
      email: u.email,
      purpose: spec.purpose,
      code: req.body?.code || '',
      consume: false,
    });

    return res.json({
      ok: true,
      action: spec.action,
      email_proof_token: verified.proofToken,
      has_google: Boolean(u.firebase_uid),
    });
  } catch (err) {
    if (err?.status && err?.code) {
      return res.status(err.status).json({
        error: err.message,
        code: err.code,
        remaining_attempts: err.remaining_attempts,
      });
    }
    console.error('[auth/account/lifecycle/verify-code]', err);
    return res.status(500).json({ error: 'No se pudo verificar el código.' });
  }
});

router.post('/account/lifecycle/verify-password', requireAuth, async (req, res) => {
  try {
    const spec = resolveLifecycleAction(req.body?.action);
    if (!spec) return res.status(400).json({ error: 'Acción inválida.' });
    const u = await loadLifecycleUser(req.user.id);
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (u.is_ceo || u.is_cto) {
      return res.status(403).json({ error: 'Las cuentas ejecutivas están protegidas.' });
    }

    const emailProofToken = String(req.body?.email_proof_token || '').trim();
    const proofCheck = await verifyEmailProofToken(emailProofToken, u.email, spec.purpose);
    if (!proofCheck.ok) {
      return res.status(400).json({
        code: 'EMAIL_PROOF_EXPIRED',
        error: 'La verificación del correo expiró. Solicita un nuevo código.',
      });
    }

    const password = String(req.body?.password || '');
    const googleIdToken = String(req.body?.google_id_token || '').trim();
    let identityVerified = false;

    if (password) {
      identityVerified = Boolean(u.password_hash) && (await bcrypt.compare(password, u.password_hash));
      if (!identityVerified) {
        return res.status(401).json({ error: 'Contraseña incorrecta. Verifica tu contraseña e inténtalo de nuevo.' });
      }
    } else if (googleIdToken && u.firebase_uid) {
      let fbUser;
      try {
        fbUser = await verifyFirebaseIdToken(googleIdToken);
      } catch {
        return res.status(401).json({ error: 'La verificación con Google expiró o no es válida.' });
      }
      const matchesUid = fbUser.uid && fbUser.uid === u.firebase_uid;
      const matchesEmail = fbUser.email && fbUser.email.toLowerCase() === String(u.email || '').trim().toLowerCase();
      if (!matchesUid && !matchesEmail) {
        return res.status(403).json({ error: 'La cuenta de Google seleccionada no coincide con tu cuenta actual.' });
      }
      identityVerified = true;
    } else {
      return res.status(400).json({ error: 'Ingresa tu contraseña actual para continuar.' });
    }

    if (!identityVerified) {
      return res.status(401).json({ error: 'No se pudo verificar tu identidad.' });
    }

    const confirmToken = jwt.sign(
      {
        kind: 'account_lifecycle_confirm',
        sub: u.id,
        action: spec.action,
        purpose: spec.purpose,
        otpId: proofCheck.otpId,
      },
      JWT_SECRET,
      { expiresIn: '10m' }
    );

    return res.json({
      ok: true,
      action: spec.action,
      confirm_token: confirmToken,
      required_phrase: spec.requiredPhrase,
    });
  } catch (err) {
    console.error('[auth/account/lifecycle/verify-password]', err);
    return res.status(500).json({ error: 'No se pudo verificar tu contraseña.' });
  }
});

router.post('/account/lifecycle/execute', requireAuth, async (req, res) => {
  try {
    const spec = resolveLifecycleAction(req.body?.action);
    if (!spec) return res.status(400).json({ error: 'Acción inválida.' });

    const confirmToken = String(req.body?.confirm_token || '').trim();
    const confirmationText = String(req.body?.confirmation_text || '').trim();

    if (!confirmToken) {
      return res.status(400).json({ error: 'Falta completar los pasos de verificación previos.' });
    }

    let payload;
    try {
      payload = jwt.verify(confirmToken, JWT_SECRET);
    } catch {
      return res.status(400).json({
        code: 'CONFIRM_TOKEN_EXPIRED',
        error: 'Tu sesión de confirmación expiró. Inicia el proceso nuevamente.',
      });
    }

    if (
      payload.kind !== 'account_lifecycle_confirm' ||
      Number(payload.sub) !== Number(req.user.id) ||
      payload.action !== spec.action ||
      payload.purpose !== spec.purpose
    ) {
      return res.status(403).json({ error: 'Token de confirmación inválido.' });
    }

    if (confirmationText !== spec.requiredPhrase) {
      return res.status(400).json({
        error: `Debes escribir exactamente ${spec.requiredPhrase} en mayúsculas para confirmar.`,
      });
    }

    const u = await loadLifecycleUser(req.user.id);
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
    if (u.is_ceo || u.is_cto) {
      return res.status(403).json({
        error: 'Las cuentas ejecutivas de Credo no pueden desactivarse ni eliminarse.',
      });
    }

    // Re-check single-use OTP record hasn't already been consumed
    const otpCheck = await pool.query(
      `SELECT id, verified_at, consumed_at FROM email_otp_codes
        WHERE id = $1 AND LOWER(email) = LOWER($2) AND purpose = $3 LIMIT 1`,
      [Number(payload.otpId), u.email, spec.purpose]
    );
    const otpRow = otpCheck.rows[0];
    if (!otpRow || !otpRow.verified_at || otpRow.consumed_at) {
      return res.status(400).json({
        code: 'CONFIRM_TOKEN_USED',
        error: 'Esta confirmación ya fue utilizada o expiró. Solicita un nuevo código.',
      });
    }

    await consumeEmailProof(otpRow.id);
    const savedEmail = String(u.email || '').trim();
    const savedName = String(u.full_name || '').trim();

    if (spec.action === 'deactivate') {
      await deactivateUserAccount(u.id);
      if (isSmtpConfigured() && isUsableRealEmail(savedEmail)) {
        sendAccountLifecycleDoneEmail({
          to: savedEmail,
          action: 'deactivate',
          recipientName: savedName,
        }).catch(() => {});
      }
      return res.json({
        ok: true,
        action: 'deactivate',
        deactivated: true,
        message: 'Tu cuenta ha sido desactivada. Puedes reactivarla en cualquier momento volviendo a iniciar sesión.',
      });
    }

    await purgeUserCompletely(u.id);
    if (isSmtpConfigured() && isUsableRealEmail(savedEmail)) {
      sendAccountLifecycleDoneEmail({
        to: savedEmail,
        action: 'delete',
        recipientName: savedName,
      }).catch(() => {});
    }
    return res.json({
      ok: true,
      action: 'delete',
      deleted: true,
      message: 'Tu cuenta y todos tus datos han sido eliminados permanentemente.',
    });
  } catch (err) {
    console.error('[auth/account/lifecycle/execute]', err);
    return res.status(500).json({ error: 'No se pudo completar la operación en este momento.' });
  }
});

// ============================================================================
// SELECTIVE DATA DELETION REQUEST (WITHOUT DELETING ACCOUNT)
// ============================================================================
router.get('/account/delete-data/history', requireAuth, async (req, res) => {
  try {
    const requests = await listUserDataDeletionRequests(req.user.id);
    return res.json({
      categories: Object.values(DATA_DELETION_CATEGORIES),
      requests,
    });
  } catch (err) {
    console.error('[auth/account/delete-data/history]', err);
    return res.status(500).json({ error: 'No se pudo consultar el historial de solicitudes.' });
  }
});

router.post('/account/delete-data', requireAuth, async (req, res) => {
  try {
    const rawCategories = Array.isArray(req.body?.categories) ? req.body.categories : [];
    const reason = String(req.body?.reason || '').trim().slice(0, 400);
    if (rawCategories.length === 0) {
      return res.status(400).json({ error: 'Activa al menos un interruptor para seleccionar los datos a eliminar.' });
    }

    const result = await deleteSelectedUserData(req.user.id, rawCategories, {
      reason,
      ip: getClientIp(req),
    });

    if (isSmtpConfigured() && isUsableRealEmail(result.user?.email)) {
      sendDataDeletionReceiptEmail({
        to: result.user.email,
        recipientName: result.user.full_name || result.user.username || '',
        categoryLabels: result.category_labels,
        totalDeleted: result.total_deleted,
        requestId: result.request?.id || '',
      }).catch(() => {});
    }

    return res.json({
      ok: true,
      request: result.request,
      categories: result.categories,
      category_labels: result.category_labels,
      deleted_counts: result.deleted_counts,
      total_deleted: result.total_deleted,
      edge_files_deleted: result.edge_files_deleted,
      message: 'Tu solicitud de eliminación de datos fue procesada correctamente.',
    });
  } catch (err) {
    const status = /selecciona|inválido/i.test(err.message) ? 400 : 500;
    console.error('[auth/account/delete-data]', err);
    return res.status(status).json({ error: err.message || 'No se pudo procesar tu solicitud de eliminación de datos.' });
  }
});

// ============================================================================
// SINGLE-USE ENCRYPTED APP -> WEB SESSION HANDOFF (for external web purchases)
// ============================================================================
let webHandoffSchemaPromise = null;
function ensureWebHandoffSchema() {
  if (!webHandoffSchemaPromise) {
    webHandoffSchemaPromise = pool
      .query(
        `CREATE TABLE IF NOT EXISTS web_handoff_tokens (
           id SERIAL PRIMARY KEY,
           user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
           token_hash TEXT NOT NULL UNIQUE,
           payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
           expires_at TIMESTAMPTZ NOT NULL,
           used_at TIMESTAMPTZ,
           created_ip TEXT NOT NULL DEFAULT '',
           created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         );
         CREATE INDEX IF NOT EXISTS idx_web_handoff_exp ON web_handoff_tokens(expires_at);`
      )
      .catch((err) => {
        webHandoffSchemaPromise = null;
        console.warn('[auth/ensureWebHandoffSchema]', err.message);
      });
  }
  return webHandoffSchemaPromise;
}

router.post('/web-handoff', requireAuth, async (req, res) => {
  try {
    await ensureWebHandoffSchema();
    const b = req.body || {};
    const allowedNext = ['checkout', 'plans', 'ads', 'studio_campaign', 'billing', 'feed'];
    const next = allowedNext.includes(String(b.next || '').trim()) ? String(b.next).trim() : 'plans';
    const planSku = String(b.plan_sku || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 64);
    const cycle = String(b.cycle || '').trim().toLowerCase() === 'annual' ? 'annual' : 'monthly';
    const audienceRaw = String(b.audience || '').trim().toLowerCase();
    const audience = ['user', 'business', 'ads'].includes(audienceRaw) ? audienceRaw : 'user';
    const budget = Math.max(1, Math.min(10000, Math.round(Number(b.budget) || 25)));
    const days = Math.max(1, Math.min(90, Math.round(Number(b.days) || 3)));
    const campaignId = Number.isInteger(Number(b.campaign_id)) && Number(b.campaign_id) > 0 ? Number(b.campaign_id) : null;
    const orgId = Number.isInteger(Number(b.org_id)) && Number(b.org_id) > 0 ? Number(b.org_id) : null;

    const safePayload = {
      next,
      ...(planSku ? { plan_sku: planSku } : {}),
      cycle,
      audience,
      ...(next === 'ads' ? { budget, days } : {}),
      ...(campaignId ? { campaign_id: campaignId } : {}),
      ...(orgId ? { org_id: orgId } : {}),
    };

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const clientIp = String(getClientIp(req) || '').slice(0, 64);

    await pool.query(
      `INSERT INTO web_handoff_tokens (user_id, token_hash, payload_json, expires_at, created_ip)
       VALUES ($1, $2, $3::jsonb, NOW() + INTERVAL '3 minutes', $4)`,
      [req.user.id, tokenHash, JSON.stringify(safePayload), clientIp]
    );

    pool
      .query(`DELETE FROM web_handoff_tokens WHERE expires_at < NOW() - INTERVAL '1 hour'`)
      .catch(() => {});

    return res.json({
      ok: true,
      url: `https://credoapp.tech/?handoff=${rawToken}`,
      expires_in: 180,
    });
  } catch (err) {
    console.error('[auth/web-handoff]', err);
    return res.status(500).json({ error: 'No se pudo generar el acceso seguro a la versión web.' });
  }
});

router.post('/web-handoff/exchange', async (req, res) => {
  try {
    await ensureWebHandoffSchema();
    const rawToken = String(req.body?.token || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(rawToken)) {
      return res.status(400).json({ error: 'Enlace de sesión web inválido.' });
    }
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const consumed = await pool.query(
      `UPDATE web_handoff_tokens
          SET used_at = NOW()
        WHERE token_hash = $1
          AND used_at IS NULL
          AND expires_at > NOW()
        RETURNING user_id, payload_json`,
      [tokenHash]
    );
    const row = consumed.rows[0];
    if (!row) {
      return res.status(410).json({
        error: 'Este enlace seguro expiró o ya fue utilizado. Vuelve a abrirlo desde la aplicación móvil.',
      });
    }

    const uRes = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [row.user_id]);
    const user = uRes.rows[0];
    if (
      !user ||
      (user.account_status && user.account_status !== 'active') ||
      user.moderation_status === 'banned' ||
      (user.moderation_status === 'suspended' &&
        (!user.suspended_until || new Date(user.suspended_until).getTime() > Date.now()))
    ) {
      return res.status(403).json({ error: 'Esta cuenta no está activa.' });
    }

    const token = signToken(user);
    const enriched = await enrichUser(user);
    return res.json({
      ok: true,
      token,
      user: { ...enriched, role: user.role || 'user' },
      payload: row.payload_json || {},
    });
  } catch (err) {
    console.error('[auth/web-handoff/exchange]', err);
    return res.status(500).json({ error: 'No se pudo iniciar tu sesión en la versión web.' });
  }
});

function hashClaimToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

async function issueProfileClaimLink({ userId, createdBy = null, daysValid = 30, prefix = 'bienvenida' }) {
  const safePrefix = String(prefix || 'bienvenida')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 16) || 'bienvenida';
  const rawToken = `${safePrefix}-${crypto.randomBytes(12).toString('hex')}`;
  const tokenHash = hashClaimToken(rawToken);
  const safeDays = Math.max(1, Math.min(90, Number(daysValid) || 30));

  const { rows } = await pool.query(
    `INSERT INTO profile_claim_tokens (user_id, token_hash, expires_at, created_by)
     VALUES ($1, $2, NOW() + ($3 || ' days')::interval, $4)
     RETURNING id, expires_at`,
    [userId, tokenHash, String(safeDays), createdBy]
  );

  return {
    id: rows[0].id,
    token: rawToken,
    url: `https://credoapp.tech/bienvenida/${rawToken}`,
    expires_at: rows[0].expires_at,
  };
}

// GET /api/v1/auth/claim/:token — Preview pre-created profile for VIP onboarding
router.get('/claim/:token', async (req, res) => {
  try {
    const tokenHash = hashClaimToken(req.params.token);
    const { rows } = await pool.query(
      `SELECT pct.id AS claim_id, pct.expires_at, pct.claimed_at,
              u.id, u.email, u.username, u.full_name, u.title_prefix,
              u.ecclesiastical_rank, u.current_office_title, u.bio,
              u.avatar_url, u.avatar_color, u.is_ceo, u.verification_status,
              (SELECT COUNT(*)::int FROM posts p WHERE p.author_id = u.id) AS posts_count
         FROM profile_claim_tokens pct
         JOIN users u ON u.id = pct.user_id
        WHERE pct.token_hash = $1
        LIMIT 1`,
      [tokenHash]
    );

    const row = rows[0];
    if (!row) {
      return res.status(404).json({
        error: 'Enlace de bienvenida no válido o no encontrado.',
      });
    }
    if (row.claimed_at) {
      return res.status(410).json({
        error: 'Este perfil ya fue activado. Puedes iniciar sesión directamente con tu correo y contraseña.',
        already_claimed: true,
      });
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return res.status(410).json({
        error: 'Este enlace de bienvenida ha expirado. Solicita uno nuevo al administrador.',
        expired: true,
      });
    }

    const isSeedPlaceholderEmail =
      !row.email || row.email.endsWith('@credo.org') || row.email.endsWith('@credo.local');

    return res.json({
      valid: true,
      expires_at: row.expires_at,
      profile: {
        id: row.id,
        full_name: row.full_name,
        title_prefix: row.title_prefix || '',
        username: row.username,
        email: isSeedPlaceholderEmail ? '' : row.email,
        current_office_title: row.current_office_title || '',
        bio: row.bio || '',
        avatar_url: row.avatar_url || '',
        avatar_color: row.avatar_color || '#0F1E36',
        is_ceo: Boolean(row.is_ceo),
        is_verified: row.verification_status === 'verified',
        ecclesiastical_rank: row.ecclesiastical_rank,
        posts_count: row.posts_count || 0,
      },
    });
  } catch (err) {
    console.error('[auth/claim GET]', err);
    return res.status(500).json({ error: 'No se pudo verificar el enlace de bienvenida.' });
  }
});

// POST /api/v1/auth/claim/:token — Set personal email, password & profile details and sign in immediately
router.post('/claim/:token', async (req, res) => {
  const client = await pool.connect();
  try {
    const rawPassword = req.body?.password ?? req.body?.['new-password'] ?? req.body?.new_password ?? '';
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const rawFullName = String(req.body?.full_name || '').trim();
    const rawTitlePrefix = req.body?.title_prefix !== undefined ? String(req.body.title_prefix).trim().slice(0, 24) : null;
    const rawUsername = req.body?.username !== undefined ? String(req.body.username).trim().toLowerCase() : null;
    const rawOffice = req.body?.current_office_title !== undefined ? String(req.body.current_office_title).trim().slice(0, 140) : null;
    const rawBio = req.body?.bio !== undefined ? String(req.body.bio).trim().slice(0, 500) : null;

    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
    }
    if (!rawFullName) {
      return res.status(400).json({ error: 'Ingresa tu nombre.' });
    }
    if (String(rawPassword).length < 6) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
    }

    if (!requireTermsAccepted(req, res, 'Debes aceptar los Términos y Condiciones y la Política de Privacidad para activar tu perfil oficial.')) {
      return;
    }

    const tokenHash = hashClaimToken(req.params.token);
    await client.query('BEGIN');

    const tokRes = await client.query(
      `SELECT pct.id AS claim_id, pct.user_id, pct.expires_at, pct.claimed_at, u.*
         FROM profile_claim_tokens pct
         JOIN users u ON u.id = pct.user_id
        WHERE pct.token_hash = $1
        FOR UPDATE OF pct`,
      [tokenHash]
    );
    const claimRow = tokRes.rows[0];
    if (!claimRow) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Enlace de bienvenida no válido.' });
    }
    if (claimRow.claimed_at) {
      await client.query('ROLLBACK');
      return res.status(410).json({
        error: 'Este perfil ya fue activado. Inicia sesión con tu correo y contraseña.',
      });
    }
    if (new Date(claimRow.expires_at).getTime() <= Date.now()) {
      await client.query('ROLLBACK');
      return res.status(410).json({ error: 'Este enlace de bienvenida ha expirado.' });
    }

    const targetUserId = claimRow.user_id;
    let finalUsername = claimRow.username;
    if (rawUsername) {
      const cleanedUser = rawUsername.replace(/^@+/, '').replace(/[^a-z0-9_.]/g, '_').slice(0, 28);
      if (cleanedUser.length >= 3) {
        finalUsername = cleanedUser;
      }
    }

    const conflictRes = await client.query(
      `SELECT id, email, username FROM users
        WHERE id <> $1 AND (LOWER(email) = $2 OR LOWER(username) = $3)
        LIMIT 1`,
      [targetUserId, rawEmail, finalUsername]
    );
    if (conflictRes.rows.length > 0) {
      await client.query('ROLLBACK');
      const dupEmail = String(conflictRes.rows[0].email || '').toLowerCase() === rawEmail;
      return res.status(409).json({
        error: dupEmail
          ? 'Ese correo electrónico ya está vinculado a otra cuenta.'
          : 'Ese nombre de usuario ya está en uso. Elige otro.',
      });
    }

    const passwordHash = await bcrypt.hash(String(rawPassword), 10);
    const updRes = await client.query(
      `UPDATE users
          SET email = $2,
              password_hash = $3,
              username = $4,
              full_name = $5,
              title_prefix = COALESCE($6, title_prefix),
              current_office_title = COALESCE($7, current_office_title),
              bio = COALESCE($8, bio),
              terms_accepted_version = $9,
              terms_accepted_at = NOW()
        WHERE id = $1
        RETURNING *`,
      [
        targetUserId,
        rawEmail,
        passwordHash,
        finalUsername,
        rawFullName.slice(0, 100),
        rawTitlePrefix,
        rawOffice,
        rawBio,
        CURRENT_TERMS_VERSION,
      ]
    );

    await client.query(
      `UPDATE profile_claim_tokens
          SET claimed_at = NOW()
        WHERE user_id = $1 AND claimed_at IS NULL`,
      [targetUserId]
    );

    await client.query('COMMIT');

    const updatedUser = updRes.rows[0];
    await recordLegalAcceptance({
      req,
      userId: updatedUser.id,
      email: rawEmail,
      actionType: 'claim_profile',
      metadata: { username: finalUsername },
    });
    apiCache.invalidate('users:');
    apiCache.invalidate('posts:');
    apiCache.invalidate('stats:');
    apiCache.invalidate('vids:');

    const jwtToken = signToken(updatedUser);
    const enriched = await enrichUser(updatedUser);
    return res.status(200).json({ token: jwtToken, user: enriched });
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    console.error('[auth/claim POST]', err);
    return res.status(500).json({ error: 'No se pudo completar la activación de tu perfil.' });
  } finally {
    client.release();
  }
});

// POST /api/v1/auth/admin/claim-links — Admin/CEO endpoint to mint a fresh 1-click onboarding link
router.post('/admin/claim-links', requireAuth, async (req, res) => {
  try {
    if (!req.user?.is_admin && !req.user?.is_ceo) {
      return res.status(403).json({ error: 'Solo administradores pueden generar enlaces de activación.' });
    }
    const { user_id, username, days_valid = 30, prefix = 'bienvenida' } = req.body || {};
    const targetRes = await pool.query(
      `SELECT id, username, full_name FROM users
        WHERE ($1::int IS NOT NULL AND id = $1)
           OR ($2::text <> '' AND LOWER(username) = LOWER($2))
        LIMIT 1`,
      [user_id ? Number(user_id) : null, String(username || '').trim()]
    );
    if (!targetRes.rows[0]) {
      return res.status(404).json({ error: 'Perfil no encontrado.' });
    }
    const issued = await issueProfileClaimLink({
      userId: targetRes.rows[0].id,
      createdBy: req.user.id,
      daysValid: days_valid,
      prefix,
    });
    return res.status(201).json({
      user: targetRes.rows[0],
      ...issued,
    });
  } catch (err) {
    console.error('[auth/admin/claim-links]', err);
    return res.status(500).json({ error: 'No se pudo generar el enlace.' });
  }
});

router.issueProfileClaimLink = issueProfileClaimLink;
module.exports = router;

