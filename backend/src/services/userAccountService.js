// userAccountService.js — Self-service account deactivation, selective data deletion & full-existence deletion
const { pool } = require('../db/pool');
const { deleteEdgeMediaByUrl } = require('./systemState');
const { evictSessionsForUserOrIp } = require('./liveTelemetry');
const { apiCache } = require('../utils/fastCache');

const DATA_DELETION_CATEGORIES = {
  ads_data: {
    key: 'ads_data',
    label: 'Datos publicitarios y actividad de anuncios',
    description: 'Interacciones con anuncios, registros de campañas y formularios comerciales.',
  },
  posts: {
    key: 'posts',
    label: 'Publicaciones y videos propios',
    description: 'Todas tus publicaciones, fotografías y Vids publicados en tu perfil y en el feed.',
  },
  interactions: {
    key: 'interactions',
    label: 'Comentarios, reacciones y guardados',
    description: 'Tus comentarios en publicaciones, reacciones de Amén y elementos guardados.',
  },
  stories: {
    key: 'stories',
    label: 'Historias',
    description: 'Todas las historias activas e imágenes o videos publicados en historias.',
  },
  messages: {
    key: 'messages',
    label: 'Mensajes privados',
    description: 'Mensajes enviados en conversaciones directas y chats de comunidad.',
  },
  prayers: {
    key: 'prayers',
    label: 'Intenciones y registros de oración',
    description: 'Peticiones publicadas en el muro de oración y tu historial de oraciones.',
  },
  biometrics: {
    key: 'biometrics',
    label: 'Datos biométricos y verificación documental',
    description: 'Foto del documento de identidad, hash biométrico de rostro y caché de validación.',
  },
  activity_logs: {
    key: 'activity_logs',
    label: 'Historial de actividad y notificaciones',
    description: 'Registro de visitas, IPs recientes, notificaciones recibidas y anuncios vistos.',
  },
};

let dataDeletionSchemaPromise = null;
function ensureDataDeletionSchema() {
  if (!dataDeletionSchemaPromise) {
    dataDeletionSchemaPromise = pool
      .query(
        `CREATE TABLE IF NOT EXISTS data_deletion_requests (
           id SERIAL PRIMARY KEY,
           user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
           categories JSONB NOT NULL DEFAULT '[]'::jsonb,
           deleted_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
           edge_files_deleted INTEGER NOT NULL DEFAULT 0,
           reason TEXT NOT NULL DEFAULT '',
           status TEXT NOT NULL DEFAULT 'completed',
           ip_address TEXT NOT NULL DEFAULT '',
           created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         );
         CREATE INDEX IF NOT EXISTS idx_data_del_req_user ON data_deletion_requests(user_id, created_at DESC);`
      )
      .catch((err) => {
        dataDeletionSchemaPromise = null;
        console.warn('[userAccountService/ensureDataDeletionSchema]', err.message);
      });
  }
  return dataDeletionSchemaPromise;
}
ensureDataDeletionSchema();

function invalidateAccountCaches() {
  apiCache.invalidate('users:');
  apiCache.invalidate('posts:');
  apiCache.invalidate('vids:');
  apiCache.invalidate('stories:');
  apiCache.invalidate('prayers:');
  apiCache.invalidate('explore:');
  apiCache.invalidate('stats:');
}

async function deactivateUserAccount(userId) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID de usuario inválido.');
  }
  const { rows } = await pool.query(
    `UPDATE users
        SET account_status = 'deactivated',
            token_version = COALESCE(token_version, 1) + 1,
            updated_at = NOW()
      WHERE id = $1
      RETURNING id, username, email, full_name, account_status`,
    [id]
  );
  if (!rows[0]) {
    throw new Error('Usuario no encontrado.');
  }
  evictSessionsForUserOrIp({ userId: id });
  invalidateAccountCaches();
  return rows[0];
}

async function purgeUserCompletely(userId) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID de usuario inválido.');
  }

  const uRes = await pool.query(
    `SELECT id, username, full_name, email, cedula_hash, cedula_photo_id, avatar_url, cover_url, is_cto, is_ceo
       FROM users WHERE id = $1 LIMIT 1`,
    [id]
  );
  const u = uRes.rows[0];
  if (!u) {
    throw new Error('Usuario no encontrado.');
  }

  const userEmail = String(u.email || '').trim();
  const cedulaHash = String(u.cedula_hash || '').trim();

  const [postsRes, storiesRes, campRes, mediaObjRes, regPhotosRes, convRes] = await Promise.all([
    pool.query('SELECT id, image_url, video_url FROM posts WHERE author_id = $1', [id]),
    pool.query('SELECT image_url, video_url FROM stories WHERE author_id = $1', [id]).catch(() => ({ rows: [] })),
    pool
      .query(
        `SELECT media_url FROM campaigns
          WHERE creator_user_id = $1
             OR organization_id IN (SELECT id FROM organizations WHERE owner_user_id = $1)`,
        [id]
      )
      .catch(() => ({ rows: [] })),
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
  for (const st of storiesRes.rows) {
    collectUrl(st.image_url);
    collectUrl(st.video_url);
  }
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

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const purged = {};
    let spIdx = 0;
    const safeExec = async (label, sql, params) => {
      spIdx += 1;
      const sp = `sp_self_wipe_${spIdx}`;
      await client.query(`SAVEPOINT ${sp}`);
      try {
        const r = await client.query(sql, params);
        purged[label] = r.rowCount || 0;
        await client.query(`RELEASE SAVEPOINT ${sp}`);
      } catch (e) {
        await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        if (!['42P01', '42703'].includes(e?.code)) {
          console.warn(`[userAccount/purge:${label}]`, e.message);
        }
      }
    };

    // Detach all nullable NO ACTION foreign-key references before deleting user & cascaded posts
    if (postIds.length > 0) {
      await safeExec('detach_campaign_posts', 'UPDATE campaigns SET post_id = NULL WHERE post_id = ANY($1::int[])', [postIds]);
    }
    await safeExec('detach_conv_creator', 'UPDATE conversations SET created_by = NULL WHERE created_by = $1', [id]);
    await safeExec('detach_org_inviter', 'UPDATE organization_members SET invited_by = NULL WHERE invited_by = $1', [id]);
    await safeExec('detach_camp_reviewer', 'UPDATE campaigns SET admin_reviewed_by = NULL WHERE admin_reviewed_by = $1', [id]);
    await safeExec('detach_approval_reviewer', 'UPDATE approval_requests SET reviewer_id = NULL WHERE reviewer_id = $1', [id]);
    await safeExec('detach_claim_creator', 'UPDATE profile_claim_tokens SET created_by = NULL WHERE created_by = $1', [id]);
    await safeExec('detach_ip_bans', 'UPDATE ip_bans SET banned_by = NULL WHERE banned_by = $1', [id]);
    await safeExec('detach_platform_ads', 'UPDATE platform_ads SET created_by = NULL WHERE created_by = $1', [id]);
    await safeExec('detach_reports_resolver', 'UPDATE content_reports SET resolved_by = NULL WHERE resolved_by = $1', [id]);
    await safeExec('detach_settings_updater', 'UPDATE system_settings SET updated_by = NULL WHERE updated_by = $1', [id]);
    await safeExec('detach_push_creator', 'UPDATE push_broadcasts SET created_by = NULL WHERE created_by = $1', [id]);
    await safeExec('detach_admin_audits', 'UPDATE admin_audit_logs SET admin_id = NULL WHERE admin_id = $1', [id]);
    await safeExec('detach_admin_invites_c', 'UPDATE admin_invite_tokens SET created_by = NULL WHERE created_by = $1', [id]);
    await safeExec('detach_admin_invites_u', 'UPDATE admin_invite_tokens SET used_by_user_id = NULL WHERE used_by_user_id = $1', [id]);

    // Delete owned records across non-cascading tables
    await safeExec(
      'content_reports',
      `DELETE FROM content_reports
        WHERE reporter_id = $1
           OR (target_type = 'user' AND target_id = $1)
           OR (target_type = 'post' AND target_id = ANY($2::int[]))`,
      [id, postIds]
    );
    await safeExec('prayer_intentions', 'DELETE FROM prayer_intentions WHERE user_id = $1', [id]);
    await safeExec('parish_offerings', 'DELETE FROM parish_offerings WHERE user_id = $1', [id]);
    await safeExec('rosary_audio_tracks', 'DELETE FROM rosary_audio_tracks WHERE uploader_id = $1', [id]);
    await safeExec('billing_transactions', 'DELETE FROM billing_transactions WHERE user_id = $1', [id]);
    await safeExec('campaigns', 'DELETE FROM campaigns WHERE creator_user_id = $1', [id]);
    await safeExec('approval_requests', 'DELETE FROM approval_requests WHERE submitted_by = $1', [id]);
    await safeExec('audit_logs', 'DELETE FROM audit_logs WHERE actor_user_id = $1', [id]);
    await safeExec(
      'enterprise_leads',
      `DELETE FROM enterprise_leads WHERE user_id = $1 OR ($2 <> '' AND LOWER(corporate_email) = LOWER($2))`,
      [id, userEmail]
    );
    await safeExec('campaign_leads', 'DELETE FROM campaign_leads WHERE user_id = $1', [id]);
    await safeExec('media_assets', 'DELETE FROM media_assets WHERE uploader_id = $1', [id]);
    await safeExec('media_objects', 'DELETE FROM media_objects WHERE uploader_id = $1', [id]);
    await safeExec('ip_visit_history', 'DELETE FROM ip_visit_history WHERE user_id = $1', [id]);
    await safeExec('platform_ad_events', 'DELETE FROM platform_ad_events WHERE user_id = $1', [id]);
    await safeExec(
      'legal_acceptances',
      `DELETE FROM legal_acceptances WHERE user_id = $1 OR ($2 <> '' AND LOWER(email) = LOWER($2))`,
      [id, userEmail]
    );
    if (userEmail) {
      await safeExec('email_otp_codes', 'DELETE FROM email_otp_codes WHERE LOWER(email) = LOWER($1)', [userEmail]);
    }
    await safeExec(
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
      await safeExec(
        'cedula_photos',
        `DELETE FROM cedula_photos WHERE id = ANY($1::int[]) OR ($2 <> '' AND cedula_hash = $2)`,
        [cedulaPhotoIds, cedulaHash]
      );
    }
    if (cedulaHash) {
      await safeExec('cedula_lookup_cache', 'DELETE FROM cedula_lookup_cache WHERE cedula_hash = $1', [cedulaHash]);
    }
    if (convIds.length > 0) {
      await safeExec(
        'conversations_orphaned',
        `DELETE FROM conversations c
          WHERE c.id = ANY($1::int[])
            AND NOT EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id)`,
        [convIds]
      );
    }

    await client.query('COMMIT');

    let edgeFilesDeleted = 0;
    for (let i = 0; i < edgeUrls.length; i += 5) {
      const batch = edgeUrls.slice(i, i + 5);
      const results = await Promise.all(batch.map((url) => deleteEdgeMediaByUrl(url).catch(() => false)));
      edgeFilesDeleted += results.filter(Boolean).length;
    }

    evictSessionsForUserOrIp({ userId: id });
    invalidateAccountCaches();

    return {
      user: { id: u.id, username: u.username, email: userEmail, full_name: u.full_name },
      edgeFilesDeleted,
      postsDeleted: postIds.length,
      purged,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function deleteSelectedUserData(userId, rawCategories, { reason = '', ip = '' } = {}) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('ID de usuario inválido.');
  }
  await ensureDataDeletionSchema();

  const validKeys = Object.keys(DATA_DELETION_CATEGORIES);
  const categories = [...new Set(
    (Array.isArray(rawCategories) ? rawCategories : [])
      .map((k) => String(k || '').trim().toLowerCase())
      .filter((k) => validKeys.includes(k))
  )];

  if (categories.length === 0) {
    throw new Error('Selecciona al menos una categoría de datos para eliminar.');
  }

  const uRes = await pool.query(
    `SELECT id, username, full_name, email, cedula_hash, cedula_photo_id
       FROM users WHERE id = $1 LIMIT 1`,
    [id]
  );
  const u = uRes.rows[0];
  if (!u) {
    throw new Error('Usuario no encontrado.');
  }

  const userEmail = String(u.email || '').trim();
  const cedulaHash = String(u.cedula_hash || '').trim();
  const edgeUrlSet = new Set();
  const collectUrl = (val) => {
    const s = String(val || '').trim();
    if (s && (/^https?:\/\//i.test(s) || s.startsWith('/media/'))) edgeUrlSet.add(s);
  };

  let postIds = [];
  if (categories.includes('posts')) {
    const pRes = await pool.query('SELECT id, image_url, video_url FROM posts WHERE author_id = $1', [id]);
    postIds = pRes.rows.map((p) => Number(p.id)).filter((n) => Number.isInteger(n) && n > 0);
    for (const p of pRes.rows) {
      collectUrl(p.image_url);
      collectUrl(p.video_url);
    }
  }

  if (categories.includes('stories')) {
    const sRes = await pool
      .query('SELECT image_url, video_url FROM stories WHERE author_id = $1', [id])
      .catch(() => ({ rows: [] }));
    for (const st of sRes.rows) {
      collectUrl(st.image_url);
      collectUrl(st.video_url);
    }
  }

  let cedulaPhotoIds = [];
  if (categories.includes('biometrics')) {
    const photoSet = new Set();
    if (Number.isInteger(Number(u.cedula_photo_id)) && Number(u.cedula_photo_id) > 0) {
      photoSet.add(Number(u.cedula_photo_id));
    }
    const rrRes = await pool
      .query(
        `SELECT cedula_photo_id FROM registration_requests
          WHERE approved_user_id = $1
             OR ($2 <> '' AND LOWER(email) = LOWER($2))
             OR ($3 <> '' AND cedula_hash = $3)`,
        [id, userEmail, cedulaHash]
      )
      .catch(() => ({ rows: [] }));
    for (const r of rrRes.rows) {
      const pid = Number(r.cedula_photo_id);
      if (Number.isInteger(pid) && pid > 0) photoSet.add(pid);
    }
    cedulaPhotoIds = [...photoSet];
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const deletedCounts = {};
    let spIdx = 0;
    const safeExec = async (label, sql, params) => {
      spIdx += 1;
      const sp = `sp_sel_del_${spIdx}`;
      await client.query(`SAVEPOINT ${sp}`);
      try {
        const r = await client.query(sql, params);
        const count = r.rowCount || 0;
        deletedCounts[label] = (deletedCounts[label] || 0) + count;
        await client.query(`RELEASE SAVEPOINT ${sp}`);
        return count;
      } catch (e) {
        await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
        if (!['42P01', '42703'].includes(e?.code)) {
          console.warn(`[userAccount/deleteSelected:${label}]`, e.message);
        }
        return 0;
      }
    };

    if (categories.includes('ads_data')) {
      let c = 0;
      c += await safeExec('platform_ad_events', 'DELETE FROM platform_ad_events WHERE user_id = $1', [id]);
      c += await safeExec('campaign_leads', 'DELETE FROM campaign_leads WHERE user_id = $1', [id]);
      c += await safeExec(
        'enterprise_leads',
        `DELETE FROM enterprise_leads WHERE user_id = $1 OR ($2 <> '' AND LOWER(corporate_email) = LOWER($2))`,
        [id, userEmail]
      );
      deletedCounts.ads_data = c;
    }

    if (categories.includes('posts')) {
      if (postIds.length > 0) {
        await safeExec('detach_campaign_posts', 'UPDATE campaigns SET post_id = NULL WHERE post_id = ANY($1::int[])', [postIds]);
        await safeExec(
          'post_reports',
          `DELETE FROM content_reports WHERE target_type = 'post' AND target_id = ANY($1::int[])`,
          [postIds]
        );
      }
      const c = await safeExec('posts_deleted', 'DELETE FROM posts WHERE author_id = $1', [id]);
      deletedCounts.posts = c;
    }

    if (categories.includes('interactions')) {
      let c = 0;
      c += await safeExec('post_comments', 'DELETE FROM post_comments WHERE author_id = $1', [id]);
      c += await safeExec('post_reactions', 'DELETE FROM post_reactions WHERE user_id = $1', [id]);
      c += await safeExec('saved_posts', 'DELETE FROM saved_posts WHERE user_id = $1', [id]);
      deletedCounts.interactions = c;
    }

    if (categories.includes('stories')) {
      const c = await safeExec('stories_deleted', 'DELETE FROM stories WHERE author_id = $1', [id]);
      deletedCounts.stories = c;
    }

    if (categories.includes('messages')) {
      const c = await safeExec('messages_deleted', 'DELETE FROM messages WHERE sender_id = $1', [id]);
      deletedCounts.messages = c;
    }

    if (categories.includes('prayers')) {
      let c = 0;
      c += await safeExec('prayer_logs', 'DELETE FROM prayer_logs WHERE user_id = $1', [id]);
      c += await safeExec('prayer_intentions', 'DELETE FROM prayer_intentions WHERE user_id = $1', [id]);
      deletedCounts.prayers = c;
    }

    if (categories.includes('biometrics')) {
      let c = 0;
      if (cedulaPhotoIds.length > 0 || cedulaHash) {
        c += await safeExec(
          'cedula_photos',
          `DELETE FROM cedula_photos WHERE id = ANY($1::int[]) OR ($2 <> '' AND cedula_hash = $2)`,
          [cedulaPhotoIds, cedulaHash]
        );
      }
      if (cedulaHash) {
        c += await safeExec('cedula_lookup_cache', 'DELETE FROM cedula_lookup_cache WHERE cedula_hash = $1', [cedulaHash]);
      }
      await safeExec(
        'clear_user_biometrics',
        `UPDATE users
            SET cedula_hash = NULL,
                cedula_encrypted = NULL,
                cedula_masked = '',
                cedula_official_name = '',
                cedula_photo_id = NULL,
                cedula_verified = FALSE,
                updated_at = NOW()
          WHERE id = $1`,
        [id]
      );
      await safeExec(
        'clear_user_face_mesh',
        `UPDATE users
            SET face_embedding_encrypted = '',
                face_mesh_hash = '',
                face_points_count = 0,
                updated_at = NOW()
          WHERE id = $1`,
        [id]
      );
      deletedCounts.biometrics = Math.max(c, 1);
    }

    if (categories.includes('activity_logs')) {
      let c = 0;
      c += await safeExec('ip_visit_history', 'DELETE FROM ip_visit_history WHERE user_id = $1', [id]);
      c += await safeExec('user_notifications', 'DELETE FROM user_notifications WHERE user_id = $1', [id]);
      c += await safeExec('splash_announcement_views', 'DELETE FROM splash_announcement_views WHERE user_id = $1', [id]);
      deletedCounts.activity_logs = c;
    }

    const summaryByCategory = {};
    let totalDeleted = 0;
    for (const cat of categories) {
      const n = Number(deletedCounts[cat] || 0);
      summaryByCategory[cat] = n;
      totalDeleted += n;
    }

    const cleanReason = String(reason || '').trim().slice(0, 400);
    const cleanIp = String(ip || '').trim().slice(0, 64);
    const reqIns = await client.query(
      `INSERT INTO data_deletion_requests (user_id, categories, deleted_counts, edge_files_deleted, reason, status, ip_address)
       VALUES ($1, $2::jsonb, $3::jsonb, 0, $4, 'completed', $5)
       RETURNING id, categories, deleted_counts, edge_files_deleted, reason, status, created_at`,
      [id, JSON.stringify(categories), JSON.stringify(summaryByCategory), cleanReason, cleanIp]
    );

    await client.query('COMMIT');

    const edgeUrls = [...edgeUrlSet];
    let edgeFilesDeleted = 0;
    for (let i = 0; i < edgeUrls.length; i += 5) {
      const batch = edgeUrls.slice(i, i + 5);
      const results = await Promise.all(batch.map((url) => deleteEdgeMediaByUrl(url).catch(() => false)));
      edgeFilesDeleted += results.filter(Boolean).length;
    }
    if (edgeFilesDeleted > 0 && reqIns.rows[0]?.id) {
      await pool
        .query('UPDATE data_deletion_requests SET edge_files_deleted = $2 WHERE id = $1', [
          reqIns.rows[0].id,
          edgeFilesDeleted,
        ])
        .catch(() => {});
      reqIns.rows[0].edge_files_deleted = edgeFilesDeleted;
    }

    invalidateAccountCaches();

    return {
      user: { id: u.id, username: u.username, email: userEmail, full_name: u.full_name },
      request: reqIns.rows[0],
      categories,
      category_labels: categories.map((k) => DATA_DELETION_CATEGORIES[k]?.label || k),
      deleted_counts: summaryByCategory,
      total_deleted: totalDeleted,
      edge_files_deleted: edgeFilesDeleted,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function listUserDataDeletionRequests(userId) {
  await ensureDataDeletionSchema();
  const { rows } = await pool.query(
    `SELECT id, categories, deleted_counts, edge_files_deleted, reason, status, created_at
       FROM data_deletion_requests
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT 15`,
    [Number(userId)]
  );
  return rows;
}

module.exports = {
  DATA_DELETION_CATEGORIES,
  ensureDataDeletionSchema,
  deactivateUserAccount,
  purgeUserCompletely,
  deleteSelectedUserData,
  listUserDataDeletionRequests,
  invalidateAccountCaches,
};
