const crypto = require('crypto');
const { pool } = require('../db/pool');

let schemaReadyPromise = null;

function ensureErrorTelemetrySchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = pool
      .query(`
        CREATE TABLE IF NOT EXISTS client_error_logs (
          id SERIAL PRIMARY KEY,
          fingerprint TEXT UNIQUE NOT NULL,
          message TEXT NOT NULL,
          stack TEXT NOT NULL DEFAULT '',
          route TEXT NOT NULL DEFAULT '',
          app_version TEXT NOT NULL DEFAULT '',
          user_agent TEXT NOT NULL DEFAULT '',
          occurrences INTEGER NOT NULL DEFAULT 1,
          first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_client_error_logs_last_seen
          ON client_error_logs (last_seen_at DESC);
      `)
      .catch((err) => {
        schemaReadyPromise = null;
        throw err;
      });
  }
  return schemaReadyPromise;
}

ensureErrorTelemetrySchema().catch(() => {});

/**
 * Deduplicates and records frontend runtime errors in PostgreSQL for Core OS observability.
 */
async function recordClientError({ message, stack = '', route = '', appVersion = '', userAgent = '' }) {
  const cleanMsg = String(message || '').trim().slice(0, 500);
  if (!cleanMsg) return null;

  await ensureErrorTelemetrySchema();
  const cleanStack = String(stack || '').trim().slice(0, 2000);
  const cleanRoute = String(route || '').trim().slice(0, 120);
  const cleanVer = String(appVersion || '').trim().slice(0, 32);
  const cleanUa = String(userAgent || '').trim().slice(0, 240);

  const fingerprint = crypto
    .createHash('sha256')
    .update(`${cleanMsg}|${cleanRoute}`)
    .digest('hex')
    .slice(0, 32);

  const { rows } = await pool.query(
    `INSERT INTO client_error_logs (fingerprint, message, stack, route, app_version, user_agent, occurrences, first_seen_at, last_seen_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, NOW(), NOW())
     ON CONFLICT (fingerprint) DO UPDATE SET
       occurrences = client_error_logs.occurrences + 1,
       stack = CASE WHEN EXCLUDED.stack <> '' THEN EXCLUDED.stack ELSE client_error_logs.stack END,
       app_version = CASE WHEN EXCLUDED.app_version <> '' THEN EXCLUDED.app_version ELSE client_error_logs.app_version END,
       user_agent = CASE WHEN EXCLUDED.user_agent <> '' THEN EXCLUDED.user_agent ELSE client_error_logs.user_agent END,
       last_seen_at = NOW()
     RETURNING id, fingerprint, occurrences`,
    [fingerprint, cleanMsg, cleanStack, cleanRoute, cleanVer, cleanUa]
  );

  // Keep table bounded to latest 500 distinct error groups
  pool
    .query(
      `DELETE FROM client_error_logs
        WHERE id NOT IN (SELECT id FROM client_error_logs ORDER BY last_seen_at DESC LIMIT 500)`
    )
    .catch(() => {});

  return rows[0] || null;
}

async function listClientErrors(limit = 50) {
  await ensureErrorTelemetrySchema();
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const { rows } = await pool.query(
    `SELECT id, fingerprint, message, stack, route, app_version, user_agent, occurrences, first_seen_at, last_seen_at
       FROM client_error_logs
      ORDER BY last_seen_at DESC
      LIMIT $1`,
    [safeLimit]
  );
  return rows;
}

async function clearClientErrors() {
  await ensureErrorTelemetrySchema();
  const r = await pool.query(`DELETE FROM client_error_logs`);
  return r.rowCount || 0;
}

module.exports = {
  recordClientError,
  listClientErrors,
  clearClientErrors,
};
