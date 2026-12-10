const fs = require('fs');
const path = require('path');

const TEMPLATES_PATH = path.join(__dirname, '..', 'data', 'id-templates.json');

let cachedCatalog = null;

function loadTemplatesCatalog() {
  if (!cachedCatalog) {
    const raw = fs.readFileSync(TEMPLATES_PATH, 'utf8');
    cachedCatalog = JSON.parse(raw);
  }
  return cachedCatalog;
}

function getCountryTemplate(code) {
  const catalog = loadTemplatesCatalog();
  const norm = String(code || '').trim().toUpperCase();
  return catalog.countries.find((c) => c.code === norm) || null;
}

function getPublicTemplates() {
  const catalog = loadTemplatesCatalog();
  return {
    schema_version: catalog.schemaVersion,
    default_country: catalog.defaultCountry || 'DO',
    countries: catalog.countries.map((c) => ({
      code: c.code,
      flag: c.flag,
      name: c.name,
      document_name: c.documentName,
      document_type: c.documentType,
      card_aspect_ratio: c.cardAspectRatio,
      mrz_supported: Boolean(c.mrzSupported),
      mold: c.mold,
      id_number: {
        label: c.idNumber.label,
        placeholder: c.idNumber.placeholder,
        format: c.idNumber.format,
        min_length: c.idNumber.minLength,
        max_length: c.idNumber.maxLength,
      },
    })),
  };
}

function stripAccentsUpper(str) {
  return String(str || '')
    .replace(/ñ/gi, 'N')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function normalizeTextLines(raw) {
  return String(raw || '')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function fixOcrDigits(str) {
  return String(str || '')
    .toUpperCase()
    .replace(/[OQ]/g, '0')
    .replace(/[IL|!]/g, '1')
    .replace(/S/g, '5')
    .replace(/B/g, '8')
    .replace(/Z/g, '2');
}

function cleanupDocumentNumber(raw, cleanupMode) {
  const s = String(raw || '').trim().toUpperCase();
  if (cleanupMode === 'digits_only') {
    return fixOcrDigits(s).replace(/\D/g, '');
  }
  if (cleanupMode === 'pa_keep_dash') {
    return s.replace(/\s+/g, '').replace(/[^A-Z0-9-]/g, '');
  }
  return s.replace(/[^A-Z0-9]/g, '');
}

// ============================================================================
// COUNTRY CHECKSUM VALIDATORS (100% LOCAL, ZERO EXTERNAL DATABASES)
// ============================================================================

function validateDominicanMod10(digits) {
  const d = String(digits || '').replace(/\D/g, '');
  if (d.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(d)) return false;
  if (Number(d.slice(0, 3)) === 0) return false;
  const weights = [1, 2, 1, 2, 1, 2, 1, 2, 1, 2];
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const prod = Number(d[i]) * weights[i];
    sum += prod < 10 ? prod : Math.floor(prod / 10) + (prod % 10);
  }
  return (10 - (sum % 10)) % 10 === Number(d[10]);
}

function validateSpainDniNie(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[XYZ0-9]\d{7}[A-Z]$/.test(s)) return false;
  const prefixMap = { X: '0', Y: '1', Z: '2' };
  const first = prefixMap[s[0]] !== undefined ? prefixMap[s[0]] : s[0];
  const num = parseInt(first + s.slice(1, 8), 10);
  if (Number.isNaN(num)) return false;
  const letters = 'TRWAGMYFPDXBNJZSQVHLCKE';
  return letters[num % 23] === s[8];
}

function validateChileRutMod11(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^0-9K]/g, '');
  if (s.length < 8 || s.length > 9) return false;
  const body = s.slice(0, -1);
  const dv = s.slice(-1);
  if (!/^\d+$/.test(body)) return false;
  let sum = 0;
  let mul = 2;
  for (let i = body.length - 1; i >= 0; i -= 1) {
    sum += Number(body[i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const rem = 11 - (sum % 11);
  const expected = rem === 11 ? '0' : rem === 10 ? 'K' : String(rem);
  return dv === expected;
}

function validateEcuadorMod10(digits) {
  const d = String(digits || '').replace(/\D/g, '');
  if (d.length !== 10) return false;
  const prov = Number(d.slice(0, 2));
  if (!((prov >= 1 && prov <= 24) || prov === 30)) return false;
  if (Number(d[2]) > 5) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    let val = Number(d[i]) * (i % 2 === 0 ? 2 : 1);
    if (val >= 10) val -= 9;
    sum += val;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(d[9]);
}

function validateBrazilCpfMod11(digits) {
  const d = String(digits || '').replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(d[i]) * (10 - i);
  let r = (sum * 10) % 11;
  if (r === 10) r = 0;
  if (r !== Number(d[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i += 1) sum += Number(d[i]) * (11 - i);
  r = (sum * 10) % 11;
  if (r === 10) r = 0;
  return r === Number(d[10]);
}

function validateElSalvadorDuiMod10(digits) {
  const d = String(digits || '').replace(/\D/g, '');
  if (d.length !== 9) return false;
  let sum = 0;
  for (let i = 0; i < 8; i += 1) {
    sum += Number(d[i]) * (9 - i);
  }
  const rem = sum % 10;
  const check = rem === 0 ? 0 : 10 - rem;
  return check === Number(d[8]);
}

function validateMexicoCurpOrClave(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== 18) return false;
  if (/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/.test(s)) {
    const dict = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
    let sum = 0;
    for (let i = 0; i < 17; i += 1) {
      const idx = dict.indexOf(s[i]);
      if (idx < 0) return false;
      sum += idx * (18 - i);
    }
    const expected = (10 - (sum % 10)) % 10;
    return expected === Number(s[17]);
  }
  // Clave de Elector (INE): 6 letters + 8 digits + H/M + 3 digits
  return /^[A-Z]{6}\d{8}[HM]\d{3}$/.test(s);
}

function icaoCheckDigit(field) {
  const weights = [7, 3, 1];
  let sum = 0;
  const s = String(field || '').toUpperCase();
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    let val = 0;
    if (ch >= '0' && ch <= '9') val = ch.charCodeAt(0) - 48;
    else if (ch >= 'A' && ch <= 'Z') val = ch.charCodeAt(0) - 55;
    else val = 0; // '<'
    sum += val * weights[i % 3];
  }
  return sum % 10;
}

function validateIdByTemplate(cleanedId, template) {
  const cfg = template.idNumber;
  if (!cleanedId) return { valid: false, checksumValid: false };
  if (cleanedId.length < cfg.minLength || cleanedId.length > cfg.maxLength) {
    return { valid: false, checksumValid: false };
  }

  switch (cfg.checksum) {
    case 'do_mod10': {
      const ok = validateDominicanMod10(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'es_dni_nie': {
      const ok = validateSpainDniNie(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'cl_rut_mod11': {
      const ok = validateChileRutMod11(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'ec_mod10': {
      const ok = validateEcuadorMod10(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'br_cpf_mod11': {
      const ok = validateBrazilCpfMod11(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'sv_dui_mod10': {
      const ok = validateElSalvadorDuiMod10(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'mx_curp_or_clave': {
      const ok = validateMexicoCurpOrClave(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 've_cedula': {
      const ok = /^[VE]?\d{6,9}$/.test(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'pa_cedula': {
      const ok = /^(?:PE|E|N|AV|PI|\d{1,2})-\d{1,4}-\d{1,6}$/.test(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'ni_cedula': {
      const ok = /^\d{13}[A-Z]$/.test(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'digits_exact_8': {
      const ok = /^\d{8}$/.test(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'digits_exact_9': {
      const ok = /^\d{9}$/.test(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'digits_exact_13': {
      const ok = /^\d{13}$/.test(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'digits_range': {
      const ok = /^\d+$/.test(cleanedId) && !/^(\d)\1+$/.test(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
    case 'icao_mrz':
    case 'alnum_range':
    default: {
      const ok = /^[A-Z0-9-]+$/.test(cleanedId) && /\d/.test(cleanedId);
      return { valid: ok, checksumValid: ok };
    }
  }
}

function formatDocumentNumber(cleanedId, template) {
  if (!cleanedId || !template) return cleanedId || '';
  const fmt = template.idNumber?.format || 'raw';
  if (fmt === 'raw') return cleanedId;
  if (fmt === '###-#######-#' && cleanedId.length === 11) {
    return `${cleanedId.slice(0, 3)}-${cleanedId.slice(3, 10)}-${cleanedId.slice(10)}`;
  }
  if (fmt === '########-X' && cleanedId.length === 9) {
    return `${cleanedId.slice(0, 8)}-${cleanedId.slice(8)}`;
  }
  if (fmt === '#-####-####' && cleanedId.length === 9) {
    return `${cleanedId[0]}-${cleanedId.slice(1, 5)}-${cleanedId.slice(5)}`;
  }
  if (fmt === '########-#' && cleanedId.length === 9) {
    return `${cleanedId.slice(0, 8)}-${cleanedId[8]}`;
  }
  if (fmt === '#### ##### ####' && cleanedId.length === 13) {
    return `${cleanedId.slice(0, 4)} ${cleanedId.slice(4, 9)} ${cleanedId.slice(9)}`;
  }
  if (fmt === '####-####-#####' && cleanedId.length === 13) {
    return `${cleanedId.slice(0, 4)}-${cleanedId.slice(4, 8)}-${cleanedId.slice(8)}`;
  }
  if (fmt === '###-######-#####' && cleanedId.length === 14) {
    return `${cleanedId.slice(0, 3)}-${cleanedId.slice(3, 9)}-${cleanedId.slice(9)}`;
  }
  if (fmt === '###.###.###-##' && cleanedId.length === 11) {
    return `${cleanedId.slice(0, 3)}.${cleanedId.slice(3, 6)}.${cleanedId.slice(6, 9)}-${cleanedId.slice(9)}`;
  }
  if (fmt === 'cl_rut' && cleanedId.length >= 8) {
    const body = cleanedId.slice(0, -1).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${body}-${cleanedId.slice(-1)}`;
  }
  if (fmt === 'grouped_dots' && /^\d+$/.test(cleanedId)) {
    return cleanedId.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  return cleanedId;
}

function maskDocumentNumber(cleanedId, template) {
  const formatted = formatDocumentNumber(cleanedId, template);
  if (!formatted) return '';
  if (formatted.length <= 5) return '***' + formatted.slice(-2);
  return `${formatted.slice(0, 3)}****${formatted.slice(-3)}`;
}

// ============================================================================
// ICAO 9303 MRZ PARSER (TD3 Passports & TD1 National ID Cards)
// ============================================================================

function parseMrzDate(yymmdd, isExpiry = false) {
  const d = fixOcrDigits(yymmdd).replace(/\D/g, '');
  if (d.length !== 6) return '';
  const yy = Number(d.slice(0, 2));
  const mm = Number(d.slice(2, 4));
  const dd = Number(d.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return '';
  const nowYY = new Date().getFullYear() % 100;
  let yyyy;
  if (isExpiry) {
    yyyy = yy <= nowYY + 30 ? 2000 + yy : 1900 + yy;
  } else {
    yyyy = yy <= nowYY ? 2000 + yy : 1900 + yy;
  }
  return `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

function cleanMrzNamePart(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/0/g, 'O')
    .replace(/1/g, 'I')
    .replace(/5/g, 'S')
    .replace(/8/g, 'B')
    .replace(/[^A-Z<]/g, '')
    .replace(/<+/g, ' ')
    .trim();
}

function parseMrz(rawText) {
  const lines = normalizeTextLines(rawText)
    .map((l) => l.toUpperCase().replace(/\s+/g, '').replace(/[«»‹›]/g, '<'))
    .filter((l) => l.includes('<<') || (l.length >= 26 && /^[A-Z0-9<]+$/.test(l)));

  if (lines.length < 2) return null;

  // Try TD3 Passport (2 lines, ~44 chars each, line 1 starts with P)
  for (let i = 0; i < lines.length - 1; i += 1) {
    const l1 = lines[i];
    const l2 = lines[i + 1];
    if (l1.length >= 38 && l2.length >= 38 && l1.startsWith('P')) {
      const p1 = l1.padEnd(44, '<').slice(0, 44);
      const p2 = l2.padEnd(44, '<').slice(0, 44);
      const issuingCountry = p1.slice(2, 5).replace(/</g, '');
      const nameRaw = p1.slice(5);
      const [surRaw = '', givRaw = ''] = nameRaw.split('<<');
      const surname = cleanMrzNamePart(surRaw);
      const givenNames = cleanMrzNamePart(givRaw);
      const docNumField = p2.slice(0, 9);
      const docNumCheck = Number(fixOcrDigits(p2[9]));
      const docNumValid = icaoCheckDigit(docNumField) === docNumCheck;
      const docNumber = docNumField.replace(/</g, '');
      const dobField = p2.slice(13, 19);
      const dobCheck = Number(fixOcrDigits(p2[19]));
      const dobValid = icaoCheckDigit(dobField) === dobCheck;
      const expField = p2.slice(21, 27);
      const expCheck = Number(fixOcrDigits(p2[27]));
      const expValid = icaoCheckDigit(expField) === expCheck;
      if (docNumber.length >= 5 && (surname || givenNames)) {
        return {
          format: 'TD3',
          issuingCountry,
          nationality: p2.slice(10, 13).replace(/</g, ''),
          documentNumber: docNumber,
          checksumValid: docNumValid && (dobValid || expValid),
          surname,
          givenNames,
          fullName: toTitleCaseName(`${givenNames} ${surname}`.trim()),
          birthDate: parseMrzDate(dobField, false),
          expiryDate: parseMrzDate(expField, true),
        };
      }
    }
  }

  // Try TD1 National ID (3 lines, ~30 chars each)
  for (let i = 0; i < lines.length - 2; i += 1) {
    const l1 = lines[i];
    const l2 = lines[i + 1];
    const l3 = lines[i + 2];
    if (l1.length >= 26 && l2.length >= 26 && l3.length >= 24 && /^[IAC][A-Z<]/.test(l1) && l3.includes('<<')) {
      const p1 = l1.padEnd(30, '<').slice(0, 30);
      const p2 = l2.padEnd(30, '<').slice(0, 30);
      const p3 = l3.padEnd(30, '<').slice(0, 30);
      const issuingCountry = p1.slice(2, 5).replace(/</g, '');
      const docNumField = p1.slice(5, 14);
      const docNumCheck = Number(fixOcrDigits(p1[14]));
      const docNumValid = icaoCheckDigit(docNumField) === docNumCheck;
      const opt1 = p1.slice(15, 30).replace(/</g, '');
      const docNumber = (opt1.length >= 8 && /^\d+$/.test(opt1) ? opt1 : docNumField.replace(/</g, ''));
      const [surRaw = '', givRaw = ''] = p3.split('<<');
      const surname = cleanMrzNamePart(surRaw);
      const givenNames = cleanMrzNamePart(givRaw);
      const dobField = p2.slice(0, 6);
      const expField = p2.slice(8, 14);
      if (docNumber.length >= 6 && (surname || givenNames)) {
        return {
          format: 'TD1',
          issuingCountry,
          nationality: p2.slice(15, 18).replace(/</g, ''),
          documentNumber: docNumber,
          checksumValid: docNumValid,
          surname,
          givenNames,
          fullName: toTitleCaseName(`${givenNames} ${surname}`.trim()),
          birthDate: parseMrzDate(dobField, false),
          expiryDate: parseMrzDate(expField, true),
        };
      }
    }
  }

  return null;
}

// ============================================================================
// NAME & DATE DEPURATION ("DATOS DEPURADOS")
// ============================================================================

const LOWER_PARTICLES = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'DA', 'DO', 'DOS', 'DAS', 'DI', 'VAN', 'VON']);

function toTitleCaseName(raw) {
  const words = String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean);
  return words
    .map((w, idx) => {
      const up = w.toUpperCase();
      if (idx > 0 && LOWER_PARTICLES.has(up)) return up.toLowerCase();
      return up.charAt(0) + up.slice(1).toLowerCase();
    })
    .join(' ');
}

function buildStopWordSet(template) {
  const catalog = loadTemplatesCatalog();
  const set = new Set((catalog.globalStopWords || []).map((w) => stripAccentsUpper(w)));
  for (const w of template?.nameExtraction?.stopWords || []) {
    set.add(stripAccentsUpper(w));
  }
  return set;
}

function cleanCandidateNameLine(line, stopWords) {
  const cleaned = stripAccentsUpper(line)
    .replace(/[^A-Z\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  const tokens = cleaned.split(' ').filter(Boolean);
  const kept = [];
  for (const tok of tokens) {
    if (tok.length === 1 && tok !== 'Y') continue;
    if (tok.length > 22) continue;
    if (stopWords.has(tok)) continue;
    // Reject obvious OCR gibberish without vowels (except short particles/abbreviations)
    if (tok.length >= 4 && !/[AEIOUY]/.test(tok)) continue;
    // Reject repeated char junk like IIII or XXXX
    if (/(.)\1{2,}/.test(tok)) continue;
    kept.push(tok);
  }
  return kept.join(' ').trim();
}

function isMostlyUppercaseRawLine(rawLine) {
  const letters = String(rawLine || '').match(/[A-Za-zÁÉÍÓÚáéíóúÑñ]/g) || [];
  if (letters.length < 3) return false;
  const upper = letters.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase()).length;
  return upper / letters.length >= 0.78;
}

function hasExcessiveSymbolNoise(rawLine) {
  const s = String(rawLine || '').trim();
  if (!s) return true;
  const letters = (s.match(/[A-Za-zÁÉÍÓÚáéíóúÑñ]/g) || []).length;
  const symbols = (s.match(/[^A-Za-zÁÉÍÓÚáéíóúÑñ0-9\s'-]/g) || []).length;
  return letters < 3 || symbols / Math.max(1, s.length) > 0.25;
}

function extractUppercaseWordsFromLine(rawLine, stopWords) {
  // Extracts ONLY genuine uppercase name tokens printed on laser/embossed ID cards
  // (naturally ignores lowercase/mixed-case labels like "Nombres", "Apellidos", "homes", "Ar", "£ ] ¿se See")
  const tokens = String(rawLine || '')
    .replace(/ñ/g, 'ñ')
    .replace(/Ñ/g, 'Ñ')
    .split(/[\s,.:;|/\\()[\]{}<>«»"'`~!?¿¡*_+=]+/)
    .filter(Boolean);
  const kept = [];
  for (const rawTok of tokens) {
    // Reject mixed-case or lowercase OCR label/noise words (must be uppercase letters!)
    const lettersOnly = rawTok.replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñ'-]/g, '');
    if (lettersOnly.length < 2) continue;
    const isAllUpper = lettersOnly === lettersOnly.toUpperCase() && lettersOnly !== lettersOnly.toLowerCase();
    if (!isAllUpper) continue;
    const norm = stripAccentsUpper(lettersOnly).replace(/[^A-Z'-]/g, '');
    if (norm.length < 2 || norm.length > 22) continue;
    if (norm.length === 2 && !LOWER_PARTICLES.has(norm)) continue;
    if (stopWords.has(norm)) continue;
    if (norm.length >= 4 && !/[AEIOUY]/.test(norm)) continue;
    if (/(.)\1{2,}/.test(norm)) continue;
    kept.push(norm);
  }
  return kept;
}

function scoreNameCandidate(cleanStr, { uppercaseBonus = false } = {}) {
  if (!cleanStr) return -1;
  const words = cleanStr.split(' ').filter(Boolean);
  const substantial = words.filter((w) => w.length >= 3 && !LOWER_PARTICLES.has(w));
  const longWords = substantial.filter((w) => w.length >= 4);
  // Strict anti-garbage rule: at least 2 real words (>=3 chars) AND at least 1 word >=4 chars!
  // Permanently eliminates OCR hallucinations like "Se See", "Av Ns", "Lo Ye"
  if (substantial.length < 2 || longWords.length < 1 || words.length > 6) return -1;
  let score = substantial.length * 22;
  if (substantial.length >= 2 && substantial.length <= 4) score += 26;
  const avgLen = substantial.reduce((acc, w) => acc + w.length, 0) / substantial.length;
  if (avgLen >= 4.2 && avgLen <= 11) score += 18;
  if (uppercaseBonus) score += 35;
  return score;
}

function levenshtein1(a, b) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const curr = [i];
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[n];
}

function isNearDuplicateWord(word, existingList) {
  if (existingList.includes(word)) return true;
  if (word.length < 5) return false;
  return existingList.some((ex) => ex.length >= 5 && levenshtein1(word, ex) <= 1);
}

function extractAnchoredUppercaseName({ fullLines, documentNumber, template, stopWords }) {
  if (!documentNumber || !fullLines.length) return null;
  const cleanDocDigits = String(documentNumber).replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (cleanDocDigits.length < 6) return null;

  const stopAnchors = (
    template?.nameExtraction?.stopAnchors || [
      'DOMINICANA',
      'DOMINICANO',
      'NACIONALIDAD',
      'ESTADO CIVIL',
      'SEXO',
      'SANGRE',
      'FECHA',
      'LUGAR',
      'VIGENCIA',
      'EXPIRACION',
      'OCUPACION',
    ]
  ).map((a) => stripAccentsUpper(a));

  let bestAnchorResult = null;

  for (let i = 0; i < fullLines.length; i += 1) {
    const lineCompact = stripAccentsUpper(fullLines[i]).replace(/[^A-Z0-9]/g, '');
    if (!lineCompact.includes(cleanDocDigits)) continue;

    // Collect clean ALL-CAPS name words appearing right BELOW the document number before metadata anchors!
    const collected = [];
    const seen = new Set();
    for (let j = i + 1; j < Math.min(fullLines.length, i + 11); j += 1) {
      const rawLn = fullLines[j];
      const upLn = stripAccentsUpper(rawLn);

      // Stop if we reached metadata section or a 4-digit year (birth/expiry date)
      if (/\b(?:19|20)\d{2}\b/.test(upLn)) break;
      if (stopAnchors.some((anc) => anc && upLn.includes(anc))) break;

      const words = extractUppercaseWordsFromLine(rawLn, stopWords);
      for (const w of words) {
        if (w.length >= 3 && !isNearDuplicateWord(w, collected)) {
          seen.add(w);
          collected.push(w);
        }
      }
      if (collected.length >= 5) break;
    }

    const joined = collected.join(' ').trim();
    const sc = scoreNameCandidate(joined, { uppercaseBonus: true });
    if (sc > 0 && (!bestAnchorResult || sc > bestAnchorResult.score)) {
      bestAnchorResult = {
        score: sc,
        fullName: toTitleCaseName(joined),
        givenNames: collected.length >= 3 ? toTitleCaseName(collected.slice(0, -2).join(' ')) : toTitleCaseName(collected[0] || ''),
        surnames: collected.length >= 3 ? toTitleCaseName(collected.slice(-2).join(' ')) : toTitleCaseName(collected.slice(1).join(' ')),
        source: 'id_anchored_uppercase',
      };
    }
  }

  return bestAnchorResult;
}

function extractLabeledField(lines, labels, stopWords) {
  if (!labels || !labels.length) return '';
  const normLabels = labels.map((l) => stripAccentsUpper(l));
  for (let i = 0; i < lines.length; i += 1) {
    const up = stripAccentsUpper(lines[i]);
    for (const lbl of normLabels) {
      const idx = up.indexOf(lbl);
      if (idx >= 0) {
        const after = up.slice(idx + lbl.length).replace(/^[\s:.\-/]+/, '').trim();
        const cleanedAfter = cleanCandidateNameLine(after, stopWords);
        if (cleanedAfter && cleanedAfter.split(' ').some((w) => w.length >= 3)) {
          return cleanedAfter;
        }
        if (i + 1 < lines.length) {
          const nextClean = cleanCandidateNameLine(lines[i + 1], stopWords);
          if (nextClean && nextClean.split(' ').some((w) => w.length >= 3)) {
            return nextClean;
          }
        }
      }
    }
  }
  return '';
}

function extractBestFromZoneLines(zoneLines, stopWords, sourcePrefix) {
  if (!zoneLines || !zoneLines.length) return null;

  // Pass A: Pure uppercase words across the clean name zone (ideal for Nueva Cédula Dominicana right column!)
  const upperWords = [];
  const seenUpper = new Set();
  for (const ln of zoneLines) {
    const digitRatio = (ln.match(/\d/g) || []).length / Math.max(1, ln.length);
    if (digitRatio > 0.25) continue;
    for (const w of extractUppercaseWordsFromLine(ln, stopWords)) {
      if (w.length >= 3 && !isNearDuplicateWord(w, upperWords)) {
        seenUpper.add(w);
        upperWords.push(w);
      }
    }
  }
  let bestCandidate = null;
  if (upperWords.length >= 2 && upperWords.length <= 5) {
    const joined = upperWords.join(' ');
    const sc = scoreNameCandidate(joined, { uppercaseBonus: true }) + 18;
    if (sc > 0) {
      bestCandidate = {
        score: sc,
        fullName: toTitleCaseName(joined),
        givenNames: upperWords.length >= 3 ? toTitleCaseName(upperWords.slice(0, -2).join(' ')) : toTitleCaseName(upperWords[0] || ''),
        surnames: upperWords.length >= 3 ? toTitleCaseName(upperWords.slice(-2).join(' ')) : toTitleCaseName(upperWords.slice(1).join(' ')),
        source: `${sourcePrefix}_upper`,
      };
    }
  }

  // Pass B: Clean multi-line pairs inside the zone (rejecting noisy symbol smudges)
  const seenZone = new Set();
  const cleanedZoneLines = [];
  for (const ln of zoneLines) {
    const digitRatio = (ln.match(/\d/g) || []).length / Math.max(1, ln.length);
    if (digitRatio > 0.25) continue;
    if (hasExcessiveSymbolNoise(ln)) continue;
    const cl = cleanCandidateNameLine(ln, stopWords);
    if (cl && cl.length >= 3 && !seenZone.has(cl)) {
      seenZone.add(cl);
      cleanedZoneLines.push({ text: cl, isUpper: isMostlyUppercaseRawLine(ln) });
    }
  }
  for (let i = 0; i < cleanedZoneLines.length; i += 1) {
    const cur = cleanedZoneLines[i];
    const sc1 = scoreNameCandidate(cur.text, { uppercaseBonus: cur.isUpper });
    if (sc1 > 0 && (!bestCandidate || sc1 > bestCandidate.score)) {
      bestCandidate = {
        score: sc1,
        fullName: toTitleCaseName(cur.text),
        givenNames: '',
        surnames: '',
        source: `${sourcePrefix}_1line`,
      };
    }
    if (i + 1 < cleanedZoneLines.length) {
      const nxt = cleanedZoneLines[i + 1];
      const curWords = cur.text.split(' ').filter(Boolean);
      const nxtWords = nxt.text.split(' ').filter(Boolean);
      const noisePenalty = (curWords.length === 1 && cur.text.length <= 3) || (nxtWords.length === 1 && nxt.text.length <= 3) ? -35 : 0;
      const pair = `${cur.text} ${nxt.text}`.replace(/\s+/g, ' ').trim();
      const sc2 = scoreNameCandidate(pair, { uppercaseBonus: cur.isUpper && nxt.isUpper }) + noisePenalty + 12;
      if (sc2 >= 45 && (!bestCandidate || sc2 > bestCandidate.score)) {
        bestCandidate = {
          score: sc2,
          fullName: toTitleCaseName(pair),
          givenNames: toTitleCaseName(cur.text),
          surnames: toTitleCaseName(nxt.text),
          source: `${sourcePrefix}_2line`,
        };
      }
    }
  }
  return bestCandidate;
}

function extractCleanFullName({ template, ocrFullText, ocrNameZoneText, ocrAltNameZoneText = '', documentNumber = '', mrz }) {
  if (mrz && mrz.fullName && mrz.fullName.split(' ').length >= 2) {
    return {
      fullName: mrz.fullName,
      givenNames: toTitleCaseName(mrz.givenNames || ''),
      surnames: toTitleCaseName(mrz.surname || ''),
      source: 'mrz',
    };
  }

  const stopWords = buildStopWordSet(template);
  const fullLines = normalizeTextLines(ocrFullText);
  const zoneLines = normalizeTextLines(ocrNameZoneText);
  const altZoneLines = normalizeTextLines(ocrAltNameZoneText);
  const cfg = template.nameExtraction || {};

  // 1. Try explicit labeled fields (APELLIDOS + NOMBRES or NOMBRE COMPLETO)
  const searchLines = [...zoneLines, ...fullLines];
  const fullLbl = extractLabeledField(searchLines, cfg.fullNameLabels || [], stopWords);
  if (scoreNameCandidate(fullLbl) > 0) {
    return {
      fullName: toTitleCaseName(fullLbl),
      givenNames: '',
      surnames: '',
      source: 'labeled_full',
    };
  }

  const given = extractLabeledField(searchLines, cfg.givenNameLabels || [], stopWords);
  const surname = extractLabeledField(searchLines, cfg.surnameLabels || [], stopWords);
  if (given && surname) {
    const combined = `${given} ${surname}`.replace(/\s+/g, ' ').trim();
    if (scoreNameCandidate(combined) > 0) {
      return {
        fullName: toTitleCaseName(combined),
        givenNames: toTitleCaseName(given),
        surnames: toTitleCaseName(surname),
        source: 'labeled_split',
      };
    }
  }

  // 2. Compare Targeted Mold Name Zone (Nueva Cédula 2025/2026), Alternate Zone (2014 Cédula), AND ID-Number-Anchored Uppercase Block!
  const poolCandidates = [];
  const anchored = extractAnchoredUppercaseName({ fullLines, documentNumber, template, stopWords });
  if (anchored) poolCandidates.push({ ...anchored, score: anchored.score + 22 });

  const primaryZone = extractBestFromZoneLines(zoneLines, stopWords, 'mold_zone');
  if (primaryZone) poolCandidates.push({ ...primaryZone, score: primaryZone.score + 10 });

  const altZone = extractBestFromZoneLines(altZoneLines, stopWords, 'alt_mold_zone');
  if (altZone) poolCandidates.push(altZone);

  if (poolCandidates.length > 0) {
    poolCandidates.sort((a, b) => b.score - a.score);
    const best = poolCandidates[0];
    return {
      fullName: best.fullName,
      givenNames: best.givenNames,
      surnames: best.surnames,
      source: best.source,
    };
  }

  // 3. Fallback across full OCR lines (strictly preferring clean uppercase person-name lines)
  const candidates = [];
  for (let i = 0; i < fullLines.length; i += 1) {
    const ln = fullLines[i];
    const digitRatio = (ln.match(/\d/g) || []).length / Math.max(1, ln.length);
    if (digitRatio > 0.2 || hasExcessiveSymbolNoise(ln)) continue;
    const isUp = isMostlyUppercaseRawLine(ln);
    const cl = cleanCandidateNameLine(ln, stopWords);
    const sc = scoreNameCandidate(cl, { uppercaseBonus: isUp });
    if (sc > 0) {
      candidates.push({ text: cl, score: sc, idx: i });
    }
    if (cl && cl.split(' ').length <= 3 && i + 1 < fullLines.length) {
      const ln2 = fullLines[i + 1];
      const d2 = (ln2.match(/\d/g) || []).length / Math.max(1, ln2.length);
      if (d2 <= 0.2 && !hasExcessiveSymbolNoise(ln2)) {
        const cl2 = cleanCandidateNameLine(ln2, stopWords);
        if (cl2 && cl2.split(' ').length <= 3) {
          const joined = `${cl} ${cl2}`.trim();
          const sc2 = scoreNameCandidate(joined, { uppercaseBonus: isUp && isMostlyUppercaseRawLine(ln2) });
          if (sc2 > 0) {
            candidates.push({ text: joined, score: sc2, idx: i });
          }
        }
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 0) {
    return {
      fullName: toTitleCaseName(candidates[0].text),
      givenNames: '',
      surnames: '',
      source: 'ocr_heuristic',
    };
  }

  return { fullName: '', givenNames: '', surnames: '', source: 'none' };
}

const MONTH_MAP = {
  ENE: 1, ENERO: 1, JAN: 1, JANUARY: 1, JANEIRO: 1, JANVIER: 1, GENNAIO: 1,
  FEB: 2, FEBRERO: 2, FEBRUARY: 2, FEV: 2, FEVEREIRO: 2, FEVRIER: 2, FEBBRAIO: 2,
  MAR: 3, MARZO: 3, MARCH: 3, MARCO: 3, MARS: 3,
  ABR: 4, ABRIL: 4, APR: 4, APRIL: 4, AVR: 4, AVRIL: 4, APRILE: 4,
  MAY: 5, MAYO: 5, MAI: 5, MAIO: 5, MAG: 5, MAGGIO: 5,
  JUN: 6, JUNIO: 6, JUNE: 6, JUNHO: 6, JUIN: 6, GIU: 6, GIUGNO: 6,
  JUL: 7, JULIO: 7, JULY: 7, JULHO: 7, JUILLET: 7, LUG: 7, LUGLIO: 7,
  AGO: 8, AGOSTO: 8, AUG: 8, AUGUST: 8, AOU: 8, AOUT: 8,
  SEP: 9, SEPT: 9, SEPTIEMBRE: 9, SETIEMBRE: 9, SEPTEMBER: 9, SET: 9, SETEMBRO: 9, SEPTEMBRE: 9, SETTEMBRE: 9,
  OCT: 10, OCTUBRE: 10, OCTOBER: 10, OUT: 10, OUTUBRO: 10, OCTOBRE: 10, OTT: 10, OTTOBRE: 10,
  NOV: 11, NOVIEMBRE: 11, NOVEMBER: 11, NOVEMBRO: 11, NOVEMBRE: 11,
  DIC: 12, DICIEMBRE: 12, DEC: 12, DECEMBER: 12, DEZ: 12, DEZEMBRO: 12, DECEMBRE: 12, DICEMBRE: 12,
};

function extractDatesFromText(rawText) {
  const up = stripAccentsUpper(rawText);
  const found = [];

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  for (const m of up.matchAll(/\b(\d{2})[\s/\-.](\d{2})[\s/\-.]((?:19|20)\d{2})\b/g)) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    const yyyy = Number(m[3]);
    if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12) {
      found.push(`${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`);
    }
  }

  // DD MONTH YYYY (supports both 3-letter and full month names: "31 AGOSTO 2007", "14 FEB 1994", etc.)
  for (const m of up.matchAll(/\b(\d{1,2})[\s/\-.]+([A-Z]{3,12})[\s/\-.]+((?:19|20)\d{2})\b/g)) {
    const dd = Number(m[1]);
    const mm = MONTH_MAP[m[2]];
    const yyyy = Number(m[3]);
    if (mm && dd >= 1 && dd <= 31) {
      found.push(`${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`);
    }
  }

  const uniq = Array.from(new Set(found)).sort();
  const nowYear = new Date().getFullYear();
  let birthDate = '';
  let expiryDate = '';

  for (const iso of uniq) {
    const yr = Number(iso.slice(0, 4));
    if (yr >= 1920 && yr <= nowYear - 12 && !birthDate) {
      birthDate = iso;
    } else if (yr >= nowYear - 2 && yr <= nowYear + 25) {
      expiryDate = iso;
    }
  }
  return { birthDate, expiryDate };
}

// ============================================================================
// DOCUMENT NUMBER EXTRACTION & COUNTRY MATCH SCORING
// ============================================================================

function extractIdCandidates(text, template) {
  const candidates = [];
  const raw = String(text || '');
  const upper = stripAccentsUpper(raw);

  for (const rxStr of template.idNumber.regexes || []) {
    try {
      const rx = new RegExp(rxStr, 'gi');
      for (const m of upper.matchAll(rx)) {
        const hit = m[1] || m[0];
        const cleaned = cleanupDocumentNumber(hit, template.idNumber.cleanup);
        if (cleaned) candidates.push(cleaned);
      }
      // Also test OCR digit-repaired copy for numeric-only templates
      if (template.idNumber.cleanup === 'digits_only') {
        const repaired = fixOcrDigits(upper);
        for (const m of repaired.matchAll(rx)) {
          const hit = m[1] || m[0];
          const cleaned = cleanupDocumentNumber(hit, 'digits_only');
          if (cleaned) candidates.push(cleaned);
        }
      }
    } catch {
      // Ignore invalid regex in custom JSON
    }
  }

  // Deduplicate preserving priority order
  const unique = Array.from(new Set(candidates));
  const scored = unique.map((id) => {
    const check = validateIdByTemplate(id, template);
    return { id, ...check };
  });

  // Checksum-valid candidates first!
  scored.sort((a, b) => Number(b.checksumValid) - Number(a.checksumValid) || Number(b.valid) - Number(a.valid));
  return scored;
}

function evaluateCountryMarkers(text, template) {
  const norm = stripAccentsUpper(text).replace(/[^A-Z0-9\s]/g, ' ').replace(/\s+/g, ' ');
  const matchedRequired = [];
  for (const kw of template.authenticityMarkers?.requiredAny || []) {
    const normKw = stripAccentsUpper(kw).replace(/[^A-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (normKw && norm.includes(normKw)) matchedRequired.push(kw);
  }
  const matchedBonus = [];
  for (const kw of template.authenticityMarkers?.bonusKeywords || []) {
    const normKw = stripAccentsUpper(kw).replace(/[^A-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (normKw && norm.includes(normKw)) matchedBonus.push(kw);
  }
  return {
    matched: matchedRequired.length > 0,
    matchedRequired,
    matchedBonus,
  };
}

function detectBestCountryFromText(combinedText) {
  const catalog = loadTemplatesCatalog();
  let best = null;
  for (const tpl of catalog.countries) {
    const markers = evaluateCountryMarkers(combinedText, tpl);
    const idCands = extractIdCandidates(combinedText, tpl);
    const bestId = idCands[0];
    let score = markers.matchedRequired.length * 30 + Math.min(20, markers.matchedBonus.length * 5);
    if (bestId?.checksumValid) score += 35;
    else if (bestId?.valid) score += 15;
    if (!best || score > best.score) {
      best = { template: tpl, score, markers, bestId };
    }
  }
  return best;
}

function parseAndVerifyDocument({
  countryCode = 'DO',
  ocrFullText = '',
  ocrNumberZoneText = '',
  ocrNameZoneText = '',
  ocrAltNameZoneText = '',
  ocrMrzZoneText = '',
  faceDetected = false,
  faceConfidence = 0,
  imageQualityOk = true,
}) {
  const combinedText = [ocrNumberZoneText, ocrNameZoneText, ocrAltNameZoneText, ocrMrzZoneText, ocrFullText].filter(Boolean).join('\n');
  const mrz = parseMrz(`${ocrMrzZoneText || ''}\n${ocrFullText || ''}`);

  let template = getCountryTemplate(countryCode);
  let autoDetectedCountry = null;

  if (!template || String(countryCode).toUpperCase() === 'AUTO') {
    const detected = detectBestCountryFromText(combinedText);
    if (detected && detected.score >= 30) {
      template = detected.template;
      autoDetectedCountry = detected.template.code;
    } else {
      template = getCountryTemplate(loadTemplatesCatalog().defaultCountry || 'DO');
    }
  }

  // Check if the photo strongly belongs to a DIFFERENT country than selected
  const bestAcrossAll = detectBestCountryFromText(combinedText);
  const markers = evaluateCountryMarkers(combinedText, template);

  // Extract document number (priority: targeted mold ROI -> MRZ -> full OCR)
  const roiCandidates = extractIdCandidates(ocrNumberZoneText, template);
  const fullCandidates = extractIdCandidates(ocrFullText, template);
  const allCandidates = [...roiCandidates, ...fullCandidates];
  if (mrz && mrz.documentNumber) {
    const cleanedMrzId = cleanupDocumentNumber(mrz.documentNumber, template.idNumber.cleanup);
    const mrzCheck = validateIdByTemplate(cleanedMrzId, template);
    allCandidates.unshift({
      id: cleanedMrzId,
      valid: mrzCheck.valid || mrz.checksumValid,
      checksumValid: mrzCheck.checksumValid || mrz.checksumValid,
    });
  }
  allCandidates.sort((a, b) => Number(b.checksumValid) - Number(a.checksumValid) || Number(b.valid) - Number(a.valid));

  const bestId = allCandidates[0] || { id: '', valid: false, checksumValid: false };
  const documentNumber = bestId.id || '';
  const documentNumberFormatted = documentNumber ? formatDocumentNumber(documentNumber, template) : '';
  const idNumberValid = Boolean(bestId.valid);
  const checksumValid = Boolean(bestId.checksumValid);

  // Extract depurated full name (passing verified documentNumber & both primary/alternate mold zones)
  const nameRes = extractCleanFullName({
    template,
    ocrFullText,
    ocrNameZoneText,
    ocrAltNameZoneText,
    documentNumber,
    mrz,
  });
  const nameWordsClean = (nameRes.fullName || '').split(' ').filter((w) => w.length >= 3 && !LOWER_PARTICLES.has(w.toUpperCase()));
  const nameExtracted = Boolean(nameWordsClean.length >= 2 && nameWordsClean.some((w) => w.length >= 4));

  // Dates
  const dates = extractDatesFromText(combinedText);
  const birthDate = mrz?.birthDate || dates.birthDate || '';
  const expiryDate = mrz?.expiryDate || dates.expiryDate || '';

  // Country match check: markers matched OR (passport/MRZ valid with checksum) OR (strict national checksum + bonus keywords >= 2)
  const countryMatched =
    markers.matched ||
    (Boolean(mrz) && mrz.checksumValid && (template.code === 'PASSPORT' || mrz.issuingCountry.startsWith(template.code))) ||
    (checksumValid && markers.matchedBonus.length >= 2);

  // Detect clear wrong-country mismatch to guide the user
  let suggestedCountry = null;
  if (
    !countryMatched &&
    bestAcrossAll &&
    bestAcrossAll.template.code !== template.code &&
    bestAcrossAll.score >= 55 &&
    bestAcrossAll.markers.matched
  ) {
    suggestedCountry = {
      code: bestAcrossAll.template.code,
      name: bestAcrossAll.template.name,
      flag: bestAcrossAll.template.flag,
      document_name: bestAcrossAll.template.documentName,
    };
  }

  // Authenticity confidence score (0..100)
  let score = 0;
  if (imageQualityOk) score += 10;
  if (countryMatched) score += 25;
  score += Math.min(10, markers.matchedBonus.length * 3);
  if (idNumberValid) score += checksumValid ? 25 : 15;
  if (nameExtracted) score += 15;
  if (faceDetected) score += 15;
  score = Math.min(100, score);

  const minScore = Number(template.authenticityMarkers?.minScore || 55);
  const verified = Boolean(
    countryMatched &&
      idNumberValid &&
      nameExtracted &&
      faceDetected &&
      score >= minScore
  );

  // Build actionable Spanish message
  let message = '';
  let errorCode = '';
  if (verified) {
    message = `${template.documentName} (${template.name}) verificada (${score}%). Ahora toma tu selfie para confirmar que eres el titular.`;
  } else if (suggestedCountry) {
    errorCode = 'WRONG_COUNTRY_MOLD';
    message = `Esta foto parece un documento de ${suggestedCountry.name} (${suggestedCountry.document_name}). Cambia el país seleccionado y vuelve a intentarlo.`;
  } else if (!faceDetected) {
    errorCode = 'NO_FACE_ON_ID';
    message = 'No pudimos detectar claramente tu rostro en la foto del documento. Evita reflejos sobre tu fotografía y encuadra bien el documento.';
  } else if (!countryMatched) {
    errorCode = 'COUNTRY_MOLD_MISMATCH';
    message = `No reconocimos el formato oficial de ${template.name} (${template.documentName}). Enfoca el frente completo con buena luz.`;
  } else if (!idNumberValid) {
    errorCode = 'INVALID_ID_NUMBER';
    message = `No pudimos leer o validar el número de ${template.idNumber.label} (${template.idNumber.placeholder}). Acerca la cámara sin desenfoque.`;
  } else if (!nameExtracted) {
    errorCode = 'NAME_NOT_READABLE';
    message = 'Detectamos el documento y tu rostro, pero el nombre impreso salió borroso. Toma la foto más nítida y sin brillo.';
  } else {
    errorCode = 'LOW_CONFIDENCE';
    message = 'La foto del documento necesita mayor nitidez para completar la verificación automática.';
  }

  return {
    verified,
    errorCode,
    message,
    autoDetectedCountry,
    suggestedCountry,
    authenticityScore: score,
    extracted: {
      country_code: template.code,
      country_name: template.name,
      country_flag: template.flag,
      document_name: template.documentName,
      document_number: documentNumber,
      document_number_formatted: documentNumberFormatted,
      document_number_masked: maskDocumentNumber(documentNumber, template),
      full_name: nameRes.fullName,
      given_names: nameRes.givenNames,
      surnames: nameRes.surnames,
      name_source: nameRes.source,
      birth_date: birthDate,
      expiry_date: expiryDate,
      mrz_format: mrz ? mrz.format : '',
    },
    checks: {
      image_quality_ok: Boolean(imageQualityOk),
      country_matched: countryMatched,
      matched_markers: markers.matchedRequired,
      id_number_valid: idNumberValid,
      checksum_valid: checksumValid,
      name_extracted: nameExtracted,
      face_detected: Boolean(faceDetected),
      face_confidence: Number(faceConfidence || 0),
      authenticity_score: score,
    },
  };
}

module.exports = {
  TEMPLATES_PATH,
  loadTemplatesCatalog,
  getCountryTemplate,
  getPublicTemplates,
  stripAccentsUpper,
  cleanupDocumentNumber,
  validateIdByTemplate,
  validateDominicanMod10,
  formatDocumentNumber,
  maskDocumentNumber,
  parseMrz,
  toTitleCaseName,
  parseAndVerifyDocument,
};
