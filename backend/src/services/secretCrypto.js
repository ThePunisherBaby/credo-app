const crypto = require('crypto');
const { JWT_SECRET } = require('../config');

const SECRET_PREFIX = 'enc:v1:';

const SETTINGS_VAULT_KEY = crypto
  .createHash('sha256')
  .update(`credo-settings-aes256gcm-v1:${JWT_SECRET}`)
  .digest();

const SENSITIVE_SETTING_FIELDS = {
  smtp_config: ['pass'],
  whop_config: ['api_key', 'webhook_secret'],
  cedula_providers: ['verifik_token', 'custom_api_key'],
};

function isEncryptedSecret(val) {
  return typeof val === 'string' && val.startsWith(SECRET_PREFIX);
}

/**
 * Encrypts a single secret string with AES-256-GCM. Already encrypted values are returned unchanged.
 */
function encryptSecretValue(plain) {
  if (plain === null || plain === undefined) return '';
  const str = String(plain);
  if (!str) return '';
  if (isEncryptedSecret(str)) return str;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SETTINGS_VAULT_KEY, iv);
  const enc = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${SECRET_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

/**
 * Decrypts an AES-256-GCM payload (`enc:v1:...`), gracefully returning legacy plaintext values unchanged.
 */
function decryptSecretValue(stored) {
  if (stored === null || stored === undefined) return '';
  const str = String(stored);
  if (!str) return '';
  if (!isEncryptedSecret(str)) return str;

  const body = str.slice(SECRET_PREFIX.length);
  const parts = body.split(':');
  if (parts.length !== 3) return '';
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const data = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', SETTINGS_VAULT_KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function transformSettingsFields(key, obj, fn) {
  const fields = SENSITIVE_SETTING_FIELDS[key];
  if (!fields || !obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return obj;
  }
  const clone = { ...obj };
  for (const field of fields) {
    if (typeof clone[field] === 'string' && clone[field].length > 0) {
      clone[field] = fn(clone[field]);
    }
  }
  return clone;
}

function encryptSettingsObject(key, obj) {
  return transformSettingsFields(key, obj, encryptSecretValue);
}

function decryptSettingsObject(key, obj) {
  return transformSettingsFields(key, obj, decryptSecretValue);
}

module.exports = {
  SECRET_PREFIX,
  SENSITIVE_SETTING_FIELDS,
  isEncryptedSecret,
  encryptSecretValue,
  decryptSecretValue,
  encryptSettingsObject,
  decryptSettingsObject,
};
