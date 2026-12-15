const AGE_GROUPS = [
  { code: '13_17', label: 'Adolescentes (13–17)', short_label: '13–17', min: 13, max: 17 },
  { code: '18_25', label: 'Jóvenes (18–25)', short_label: '18–25', min: 18, max: 25 },
  { code: '26_35', label: 'Jóvenes Adultos (26–35)', short_label: '26–35', min: 26, max: 35 },
  { code: '36_49', label: 'Adultos (36–49)', short_label: '36–49', min: 36, max: 49 },
  { code: '50_64', label: 'Adultos Mayores (50–64)', short_label: '50–64', min: 50, max: 64 },
  { code: '65_plus', label: 'Envejecientes (65+)', short_label: '65+', min: 65, max: 120 },
  { code: 'unknown', label: 'Sin edad', short_label: 'Sin edad', min: null, max: null },
];

const VALID_AGE_GROUP_CODES = new Set(AGE_GROUPS.map((g) => g.code));
const AGE_GROUP_MAP = new Map(AGE_GROUPS.map((g) => [g.code, g]));

const AGE_GROUP_BACKFILL_SQL = `CASE
  WHEN age BETWEEN 13 AND 17 THEN '13_17'
  WHEN age BETWEEN 18 AND 25 THEN '18_25'
  WHEN age BETWEEN 26 AND 35 THEN '26_35'
  WHEN age BETWEEN 36 AND 49 THEN '36_49'
  WHEN age BETWEEN 50 AND 64 THEN '50_64'
  WHEN age BETWEEN 65 AND 120 THEN '65_plus'
  ELSE 'unknown'
END`;

/**
 * Parses a raw age value into an integer in [13, 120], or null if absent/invalid.
 */
function parseValidAge(rawAge) {
  if (rawAge === null || rawAge === undefined || String(rawAge).trim() === '') return null;
  const n = Number.parseInt(String(rawAge).trim(), 10);
  if (!Number.isInteger(n) || n < 13 || n > 120) return null;
  return n;
}

/**
 * Maps a raw age into its canonical demographic age range metadata.
 */
function classifyAge(rawAge) {
  const age = parseValidAge(rawAge);
  if (age === null) {
    const unknown = AGE_GROUP_MAP.get('unknown');
    return { age: null, code: unknown.code, label: unknown.label, short_label: unknown.short_label };
  }
  const match = AGE_GROUPS.find((g) => g.min !== null && g.max !== null && age >= g.min && age <= g.max);
  const g = match || AGE_GROUP_MAP.get('unknown');
  return { age, code: g.code, label: g.label, short_label: g.short_label };
}

/**
 * Returns demographic range metadata for a stored age_group code.
 */
function getAgeGroupMeta(code) {
  return AGE_GROUP_MAP.get(String(code || '')) || AGE_GROUP_MAP.get('unknown');
}

/**
 * Resolves consistent age + age_group metadata from a database user row.
 */
function resolveUserAgeGroup(userRow) {
  const rawAge = userRow ? userRow.age : null;
  const parsed = parseValidAge(rawAge);
  if (parsed !== null) {
    return classifyAge(parsed);
  }
  const meta = getAgeGroupMeta(userRow ? userRow.age_group : 'unknown');
  return {
    age: null,
    code: meta.code,
    label: meta.label,
    short_label: meta.short_label,
  };
}

/**
 * Formats SQL GROUP BY counts and optional AVG/MIN/MAX stats into a canonical demographic breakdown.
 */
function buildAgeBreakdown(rows = [], statsRow = null) {
  const counts = new Map();
  for (const r of rows || []) {
    const code = VALID_AGE_GROUP_CODES.has(String(r.age_group || '')) ? String(r.age_group) : 'unknown';
    counts.set(code, (counts.get(code) || 0) + Number(r.count || 0));
  }

  let totalUsers = 0;
  for (const c of counts.values()) totalUsers += c;
  const unclassifiedUsers = counts.get('unknown') || 0;
  const classifiedUsers = Math.max(0, totalUsers - unclassifiedUsers);

  const groups = AGE_GROUPS.map((g) => {
    const count = counts.get(g.code) || 0;
    const pct = totalUsers > 0 ? Number(((count * 100) / totalUsers).toFixed(1)) : 0;
    const pctClassified =
      g.code !== 'unknown' && classifiedUsers > 0
        ? Number(((count * 100) / classifiedUsers).toFixed(1))
        : 0;
    return {
      code: g.code,
      label: g.label,
      short_label: g.short_label,
      min: g.min,
      max: g.max,
      count,
      pct,
      pct_classified: pctClassified,
    };
  });

  const avgAge = statsRow && statsRow.avg_age !== null && statsRow.avg_age !== undefined ? Number(statsRow.avg_age) : null;
  const minAge = statsRow && statsRow.min_age !== null && statsRow.min_age !== undefined ? Number(statsRow.min_age) : null;
  const maxAge = statsRow && statsRow.max_age !== null && statsRow.max_age !== undefined ? Number(statsRow.max_age) : null;

  return {
    total_users: totalUsers,
    classified_users: classifiedUsers,
    unclassified_users: unclassifiedUsers,
    avg_age: Number.isFinite(avgAge) ? avgAge : null,
    min_age: Number.isFinite(minAge) ? minAge : null,
    max_age: Number.isFinite(maxAge) ? maxAge : null,
    groups,
  };
}

module.exports = {
  AGE_GROUPS,
  VALID_AGE_GROUP_CODES,
  AGE_GROUP_MAP,
  AGE_GROUP_BACKFILL_SQL,
  parseValidAge,
  classifyAge,
  getAgeGroupMeta,
  resolveUserAgeGroup,
  buildAgeBreakdown,
};
