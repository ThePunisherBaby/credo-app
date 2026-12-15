const { pool } = require('../db/pool');

const CORE_OPERATOR_KEY = 'core_os_master_operator';
const CORE_OPERATOR_SUB = 'core_operator';

/**
 * Loads the decoupled Credo Core OS master operator profile + encrypted TOTP credentials
 * from system_settings (no row in `users` required).
 */
async function getMasterOperator() {
  const { rows } = await pool.query(
    `SELECT value_json FROM system_settings WHERE key = $1 LIMIT 1`,
    [CORE_OPERATOR_KEY]
  );
  const v = rows[0]?.value_json;
  if (!v || typeof v !== 'object') return null;

  return {
    id: null,
    username: v.username || 'core_os',
    full_name: v.full_name || 'Credo Core OS · Dirección Técnica',
    email: v.email || 'paulinosstudios@gmail.com',
    role: 'super_admin',
    is_cto: true,
    is_ceo: false,
    is_admin: true,
    is_core_operator: true,
    avatar_url: '',
    token_version: Number(v.token_version || 1),
    totp_enabled: Boolean(v.totp_enabled),
    totp_secret_encrypted: String(v.totp_secret_encrypted || ''),
    totp_backup_hashes: Array.isArray(v.totp_backup_hashes) ? v.totp_backup_hashes : [],
    totp_last_used_step: Number(v.totp_last_used_step || 0),
    totp_enrolled_at: v.totp_enrolled_at || null,
  };
}

/**
 * Merges a partial update into system_settings.core_os_master_operator without touching `users`.
 */
async function saveMasterOperator(patch = {}) {
  const { rows } = await pool.query(
    `SELECT value_json FROM system_settings WHERE key = $1 LIMIT 1`,
    [CORE_OPERATOR_KEY]
  );
  const existing = rows[0]?.value_json && typeof rows[0].value_json === 'object' ? rows[0].value_json : {};
  const merged = { ...existing, ...(patch || {}) };
  await pool.query(
    `INSERT INTO system_settings (key, value_json, updated_by, updated_at)
     VALUES ($1, $2::jsonb, NULL, NOW())
     ON CONFLICT (key) DO UPDATE SET
       value_json = EXCLUDED.value_json,
       updated_by = NULL,
       updated_at = NOW()`,
    [CORE_OPERATOR_KEY, JSON.stringify(merged)]
  );
  return getMasterOperator();
}

module.exports = {
  CORE_OPERATOR_KEY,
  CORE_OPERATOR_SUB,
  getMasterOperator,
  saveMasterOperator,
};
