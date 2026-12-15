const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const { JWT_SECRET } = require('../config');
const {
  TEMPLATES_PATH,
  getCountryTemplate,
  getPublicTemplates,
  cleanupDocumentNumber,
  validateDominicanMod10,
  validateIdByTemplate,
  formatDocumentNumber,
  maskDocumentNumber,
  parseAndVerifyDocument,
} = require('./idTemplateEngine');

const execFileAsync = promisify(execFile);

const VAULT_KEY = crypto.createHash('sha256').update(`${JWT_SECRET}:credo-cedula-vault-v1`).digest();
const VISION_SCRIPT = path.join(__dirname, '..', 'vision', 'id_vision.py');
const PYTHON_BIN = process.env.CREDO_PYTHON_BIN || 'python3';

function normalizeDigits(raw) {
  return String(raw || '').replace(/\D/g, '');
}

function formatCedula(raw, countryCode = 'DO') {
  const tpl = getCountryTemplate(countryCode);
  const str = String(raw || '').trim();
  if (!str) return '';
  if (countryCode === 'DO' || (/^\d{11}$/.test(normalizeDigits(str)) && str.replace(/[\d\s-]/g, '') === '')) {
    const d = normalizeDigits(str);
    if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 10)}-${d.slice(10)}`;
  }
  if (tpl) {
    const cleaned = cleanupDocumentNumber(str, tpl.idNumber.cleanup);
    return formatDocumentNumber(cleaned, tpl);
  }
  return str;
}

function maskCedula(raw, countryCode = 'DO') {
  const tpl = getCountryTemplate(countryCode);
  const str = String(raw || '').trim();
  if (!str) return '';
  if (tpl) {
    const cleaned = cleanupDocumentNumber(str, tpl.idNumber.cleanup);
    return maskDocumentNumber(cleaned, tpl);
  }
  const d = normalizeDigits(str);
  if (d.length === 11) return `${d.slice(0, 3)}-****${d.slice(7, 10)}-${d.slice(10)}`;
  if (str.length <= 5) return '***' + str.slice(-2);
  return `${str.slice(0, 3)}****${str.slice(-3)}`;
}

/**
 * Deterministic HMAC-SHA256 hash (64 hex chars).
 * Keeps 100% backward compatibility with existing Dominican 11-digit cedula hashes in PostgreSQL!
 */
function hashCedula(raw) {
  const d = normalizeDigits(raw);
  if (!d) return '';
  return crypto.createHmac('sha256', VAULT_KEY).update(d).digest('hex');
}

function hashDocumentId(countryCode, cleanedId) {
  const cc = String(countryCode || 'DO').trim().toUpperCase();
  const id = String(cleanedId || '').trim().toUpperCase();
  if (!id) return '';
  if (cc === 'DO') {
    const d = normalizeDigits(id);
    if (d.length === 11) return hashCedula(d);
  }
  return crypto.createHmac('sha256', VAULT_KEY).update(`${cc}:${id}`).digest('hex');
}

function encryptText(plain) {
  const s = String(plain || '');
  if (!s) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_KEY, iv);
  const enc = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

function decryptText(stored) {
  try {
    const s = String(stored || '');
    if (!s.startsWith('v1:')) return '';
    const [, ivB64, tagB64, encB64] = s.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', VAULT_KEY, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(encB64, 'base64')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

function encryptCedula(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  // Preserve digits-only for pure Dominican 11-digit numbers; otherwise encrypt cleaned document string
  const d = normalizeDigits(s);
  if (d.length === 11 && /^[0-9\s-]+$/.test(s)) return encryptText(d);
  return encryptText(s.toUpperCase());
}

function decryptCedula(stored) {
  return decryptText(stored);
}

function encryptJson(obj) {
  return encryptText(JSON.stringify(obj));
}

function decryptJson(stored) {
  const raw = decryptText(stored);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function validateDominicanCedulaChecksum(raw) {
  return validateDominicanMod10(raw);
}

function normalizeExactFullName(rawName) {
  return String(rawName || '')
    .replace(/ñ/gi, 'N')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function verifyNameMatchesCedula(enteredFullName, officialFullName) {
  const normUser = normalizeExactFullName(enteredFullName);
  const normOfficial = normalizeExactFullName(officialFullName);
  if (!normUser || !normOfficial) {
    return { matches: false, reason: 'incomplete_name' };
  }
  const userTokens = normUser.split(' ');
  const offTokens = normOfficial.split(' ');
  if (userTokens.length < 2 || offTokens.length < 2) {
    return { matches: false, reason: 'incomplete_name' };
  }
  if (normUser !== normOfficial) {
    return { matches: false, reason: 'exact_name_mismatch' };
  }
  return { matches: true, reason: 'verified_exact' };
}

/**
 * Run local OpenCV + YuNet + SFace + Tesseract JSON-mold scan on an ID card photo.
 * Zero external APIs or databases!
 */
async function scanDocumentPhoto({ imageBuffer, countryCode = 'DO' }) {
  const tmpId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const imgPath = path.join(os.tmpdir(), `credo-id-${tmpId}.jpg`);

  try {
    await fs.promises.writeFile(imgPath, imageBuffer);

    const { stdout } = await execFileAsync(
      PYTHON_BIN,
      [VISION_SCRIPT, 'scan-id', imgPath, TEMPLATES_PATH, String(countryCode || 'DO').toUpperCase()],
      { timeout: 35000, maxBuffer: 6 * 1024 * 1024 }
    );

    const vision = JSON.parse(String(stdout || '{}'));
    if (!vision.ok) {
      return {
        verified: false,
        errorCode: vision.error || 'VISION_ERROR',
        message: vision.message || 'No se pudo analizar la foto del documento.',
        faceEmbedding: [],
        ocrText: '',
        extracted: null,
        checks: {
          image_quality_ok: false,
          country_matched: false,
          id_number_valid: false,
          checksum_valid: false,
          name_extracted: false,
          face_detected: false,
          authenticity_score: 0,
        },
      };
    }

    const parsed = parseAndVerifyDocument({
      countryCode,
      ocrFullText: vision.ocr?.full_text || '',
      ocrNumberZoneText: vision.ocr?.number_zone_text || '',
      ocrNameZoneText: vision.ocr?.name_zone_text || '',
      ocrAltNameZoneText: vision.ocr?.alt_name_zone_text || '',
      ocrMrzZoneText: vision.ocr?.mrz_zone_text || '',
      faceDetected: Boolean(vision.face?.detected),
      faceConfidence: Number(vision.face?.confidence || 0),
      imageQualityOk: Boolean(vision.image_quality?.ok !== false),
    });

    const combinedOcr = [
      vision.ocr?.number_zone_text ? `[ZONA NUMERO]\n${vision.ocr.number_zone_text}` : '',
      vision.ocr?.name_zone_text ? `[ZONA NOMBRE]\n${vision.ocr.name_zone_text}` : '',
      vision.ocr?.alt_name_zone_text ? `[ZONA NOMBRE ALT]\n${vision.ocr.alt_name_zone_text}` : '',
      vision.ocr?.mrz_zone_text ? `[MRZ]\n${vision.ocr.mrz_zone_text}` : '',
      vision.ocr?.full_text ? `[TEXTO COMPLETO]\n${vision.ocr.full_text}` : '',
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 3000);

    return {
      ...parsed,
      rotationApplied: Number(vision.rotation_applied || 0),
      imageQuality: vision.image_quality || null,
      faceEmbedding: Array.isArray(vision.face?.embedding) ? vision.face.embedding : [],
      ocrText: combinedOcr,
    };
  } finally {
    fs.promises.unlink(imgPath).catch(() => {});
  }
}

/**
 * Compare live selfie photo against stored 128-D SFace embedding from the ID card.
 * 100% local OpenCV YuNet + SFace — zero external APIs!
 */
async function verifySelfieAgainstEmbedding({ selfieBuffer, idEmbedding }) {
  const tmpId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const selfiePath = path.join(os.tmpdir(), `credo-selfie-${tmpId}.jpg`);
  const embPath = path.join(os.tmpdir(), `credo-emb-${tmpId}.json`);

  try {
    await Promise.all([
      fs.promises.writeFile(selfiePath, selfieBuffer),
      fs.promises.writeFile(embPath, JSON.stringify(idEmbedding || []), 'utf8'),
    ]);

    const { stdout } = await execFileAsync(
      PYTHON_BIN,
      [VISION_SCRIPT, 'verify-selfie', selfiePath, embPath],
      { timeout: 25000, maxBuffer: 2 * 1024 * 1024 }
    );

    const res = JSON.parse(String(stdout || '{}'));
    return {
      ok: Boolean(res.ok),
      matched: Boolean(res.matched),
      reason: String(res.reason || ''),
      similarityCosine: Number(res.similarity_cosine || 0),
      l2Distance: Number(res.l2_distance || 0),
      confidencePct: Number(res.confidence_pct || 0),
      faceCount: Number(res.face_count || 0),
      message: String(res.message || 'No se pudo verificar la selfie.'),
    };
  } finally {
    fs.promises.unlink(selfiePath).catch(() => {});
    fs.promises.unlink(embPath).catch(() => {});
  }
}

// ============================================================================
// CRYPTOGRAPHIC HMAC PROOF TOKENS (SCAN -> SELFIE -> REGISTER)
// ============================================================================

function signPayloadToken(purpose, data, ttlMs = 20 * 60 * 1000) {
  const payload = Buffer.from(
    JSON.stringify({
      p: purpose,
      ...data,
      exp: Date.now() + ttlMs,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', VAULT_KEY).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyPayloadToken(token, expectedPurpose) {
  try {
    const raw = String(token || '').trim();
    if (!raw.includes('.')) return { valid: false };
    const [payload, sig] = raw.split('.');
    const expectedSig = crypto.createHmac('sha256', VAULT_KEY).update(payload).digest('base64url');
    if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
      return { valid: false };
    }
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || data.p !== expectedPurpose || Date.now() > Number(data.exp || 0)) {
      return { valid: false };
    }
    return { valid: true, data };
  } catch {
    return { valid: false };
  }
}

function signScanToken({ photoId, countryCode, documentType, docHash, documentNumber, documentNumberFormatted, fullName }) {
  return signPayloadToken('id_scan', {
    pid: Number(photoId),
    cc: String(countryCode || 'DO').toUpperCase(),
    dt: String(documentType || 'national_id'),
    dh: String(docHash || ''),
    dn: String(documentNumber || ''),
    df: String(documentNumberFormatted || ''),
    fn: String(fullName || ''),
  });
}

function verifyScanToken(token) {
  const res = verifyPayloadToken(token, 'id_scan');
  if (!res.valid) return { valid: false };
  return {
    valid: true,
    photoId: Number(res.data.pid || 0),
    countryCode: String(res.data.cc || 'DO'),
    documentType: String(res.data.dt || 'national_id'),
    docHash: String(res.data.dh || ''),
    documentNumber: String(res.data.dn || ''),
    documentNumberFormatted: String(res.data.df || ''),
    fullName: String(res.data.fn || ''),
  };
}

function signIdentityProof({
  photoId,
  countryCode,
  documentType,
  docHash,
  documentNumber,
  documentNumberFormatted,
  fullName,
  faceMatchPct,
}) {
  return signPayloadToken('id_biometric_verified', {
    pid: Number(photoId),
    cc: String(countryCode || 'DO').toUpperCase(),
    dt: String(documentType || 'national_id'),
    dh: String(docHash || ''),
    dn: String(documentNumber || ''),
    df: String(documentNumberFormatted || ''),
    fn: String(fullName || ''),
    fm: Number(faceMatchPct || 0),
  });
}

function verifyIdentityProof(token) {
  const res = verifyPayloadToken(token, 'id_biometric_verified');
  if (!res.valid) return { valid: false };
  return {
    valid: true,
    photoId: Number(res.data.pid || 0),
    countryCode: String(res.data.cc || 'DO'),
    documentType: String(res.data.dt || 'national_id'),
    docHash: String(res.data.dh || ''),
    documentNumber: String(res.data.dn || ''),
    documentNumberFormatted: String(res.data.df || ''),
    fullName: String(res.data.fn || ''),
    faceMatchPct: Number(res.data.fm || 0),
  };
}

/**
 * Validate raw base64 data URL image & verify real binary magic bytes (JPEG/PNG/WebP).
 */
function parseAndValidateImageDataUrl(imageDataUrl, maxBytes = 10 * 1024 * 1024) {
  const m = String(imageDataUrl || '').match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) {
    return { ok: false, error: 'Formato de imagen no válido. Usa JPG, PNG o WebP.' };
  }
  const mime = m[1] === 'image/jpg' ? 'image/jpeg' : m[1];
  const buffer = Buffer.from(m[2], 'base64');
  if (buffer.length < 2048 || buffer.length > maxBytes) {
    return { ok: false, error: `La foto debe pesar entre 2 KB y ${Math.round(maxBytes / (1024 * 1024))} MB.` };
  }
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp = buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) {
    return { ok: false, error: 'El archivo subido no es una imagen válida.' };
  }
  return { ok: true, mime, buffer };
}

function hashFaceMesh({ points = [], embedding = [] } = {}) {
  const pts = Array.isArray(points)
    ? points.slice(0, 50).map((p) => `${Number(p?.[0] || 0).toFixed(3)},${Number(p?.[1] || 0).toFixed(3)}`)
    : [];
  const emb = Array.isArray(embedding)
    ? embedding.slice(0, 64).map((v) => Number(v || 0).toFixed(3))
    : [];
  const canonical = `pts:${pts.join(';')}|emb:${emb.join(',')}`;
  return crypto.createHmac('sha256', VAULT_KEY).update(`credo-face-mesh-v1:${canonical}`).digest('hex');
}

async function extractFaceMeshFromDataUrl(photoDataUrl) {
  const parsed = parseAndValidateImageDataUrl(photoDataUrl, 8 * 1024 * 1024);
  if (!parsed.ok) {
    return {
      faceDetected: false,
      pointsCount: 0,
      confidence: 0,
      confidencePct: 0,
      points: [],
      embedding: [],
      message: parsed.error,
    };
  }
  const ext = parsed.mime === 'image/png' ? 'png' : parsed.mime === 'image/webp' ? 'webp' : 'jpg';
  const tmpFile = path.join(os.tmpdir(), `credo-mesh-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`);
  try {
    await fs.promises.writeFile(tmpFile, parsed.buffer);
    const { stdout } = await execFileAsync(PYTHON_BIN, [VISION_SCRIPT, 'extract-face-mesh', tmpFile], {
      timeout: 18000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const out = JSON.parse(String(stdout || '{}'));
    return {
      faceDetected: Boolean(out.face_detected),
      pointsCount: Number(out.points_count || 0),
      confidence: Number(out.confidence || 0),
      confidencePct: Number(out.confidence_pct || 0),
      points: Array.isArray(out.points) ? out.points : [],
      embedding: Array.isArray(out.embedding) ? out.embedding : [],
      box: out.box || null,
      message: out.message || '',
    };
  } catch (err) {
    console.warn('[cedulaVerifier/extractFaceMesh]', err.message);
    return {
      faceDetected: false,
      pointsCount: 0,
      confidence: 0,
      confidencePct: 0,
      points: [],
      embedding: [],
      message: 'Foto recibida. Puedes activar biometría avanzada más adelante.',
    };
  } finally {
    await fs.promises.unlink(tmpFile).catch(() => {});
  }
}

module.exports = {
  getPublicTemplates,
  getCountryTemplate,
  validateIdByTemplate,
  normalizeDigits,
  formatCedula,
  maskCedula,
  hashCedula,
  hashDocumentId,
  hashFaceMesh,
  encryptCedula,
  decryptCedula,
  encryptJson,
  decryptJson,
  validateDominicanCedulaChecksum,
  normalizeExactFullName,
  verifyNameMatchesCedula,
  scanDocumentPhoto,
  verifySelfieAgainstEmbedding,
  extractFaceMeshFromDataUrl,
  signScanToken,
  verifyScanToken,
  signIdentityProof,
  verifyIdentityProof,
  parseAndValidateImageDataUrl,
};
