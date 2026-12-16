// userAccountService.js — Self-service account deactivation & full-existence deletion
const { pool } = require('../db/pool');
const { deleteEdgeMediaByUrl } = require('./systemState');
const { evictSessionsForUserOrIp } = require('./liveTelemetry');
const { apiCache } = require('../utils/fastCache');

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

module.exports = {
  deactivateUserAccount,
  purgeUserCompletely,
  invalidateAccountCaches,
};
