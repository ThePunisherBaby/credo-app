const { pool } = require('../db/pool');

const SITE_ORIGIN = 'https://credoapp.tech';
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/icons/credo-mail-avatar.png`;
const BOT_UA_RE = /(WhatsApp|facebookexternalhit|Facebot|TelegramBot|Twitterbot|Discordbot|Slackbot|LinkedInBot|Applebot|Googlebot|Pinterest|Embedly)/i;

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveAbsoluteImage(rawUrl, youtubeId = '', fallbackAvatar = '') {
  const candidates = [
    String(rawUrl || '').trim(),
    youtubeId ? `https://i.ytimg.com/vi/${String(youtubeId).trim()}/hqdefault.jpg` : '',
    String(fallbackAvatar || '').trim(),
  ];
  for (const c of candidates) {
    if (!c) continue;
    if (/^https?:\/\//i.test(c)) return c;
    if (c.startsWith('/')) return `${SITE_ORIGIN}${c}`;
  }
  return DEFAULT_OG_IMAGE;
}

function renderOgPage({ title, description, image, canonicalUrl, targetHashUrl, ogType = 'article', isBot = false }) {
  const safeTitle = escHtml(String(title || 'Credo — Plataforma Católica').slice(0, 120));
  const safeDesc = escHtml(String(description || 'Tu espacio de fe, oración, radio en vivo y comunidad católica.').replace(/\s+/g, ' ').slice(0, 220));
  const safeImg = escHtml(image || DEFAULT_OG_IMAGE);
  const safeUrl = escHtml(canonicalUrl || SITE_ORIGIN);
  const safeTarget = escHtml(targetHashUrl || `${SITE_ORIGIN}/#/feed`);

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${safeTitle} · Credo</title>
  <meta name="description" content="${safeDesc}" />
  <meta property="og:site_name" content="Credo" />
  <meta property="og:type" content="${escHtml(ogType)}" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="${safeDesc}" />
  <meta property="og:image" content="${safeImg}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:url" content="${safeUrl}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${safeTitle}" />
  <meta name="twitter:description" content="${safeDesc}" />
  <meta name="twitter:image" content="${safeImg}" />
  ${isBot ? '' : `<meta http-equiv="refresh" content="0;url=${safeTarget}" />`}
</head>
<body style="margin:0;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#081226;color:#F8FAFC;text-align:center;">
  <div style="max-width:460px;margin:40px auto;padding:28px 24px;border-radius:20px;background:#0F172A;border:1px solid rgba(147,197,253,0.22);">
    <img src="${SITE_ORIGIN}/icons/credo-mail-logo.png" width="56" height="56" alt="Credo" style="border-radius:14px;display:block;margin:0 auto 14px;" />
    <h1 style="margin:0 0 8px;font-size:20px;">${safeTitle}</h1>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#CBD5E1;">${safeDesc}</p>
    <a href="${safeTarget}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#0A84FF;color:#FFFFFF;font-weight:700;text-decoration:none;">Abrir en Credo</a>
  </div>
  ${isBot ? '' : `<script>window.location.replace(${JSON.stringify(targetHashUrl || `${SITE_ORIGIN}/#/feed`)});</script>`}
</body>
</html>`;
}

async function handlePostOrVidOg(req, res, { isVid = false } = {}) {
  const id = Number(req.params.id);
  const isBot = BOT_UA_RE.test(String(req.headers['user-agent'] || ''));
  if (!Number.isInteger(id) || id <= 0) {
    return res.redirect(302, `${SITE_ORIGIN}/#/feed`);
  }

  try {
    const { rows } = await pool.query(
      `SELECT p.id, p.title, p.content, p.image_url, p.video_url, p.youtube_id,
              u.full_name AS author_full_name, u.title_prefix AS author_title_prefix, u.avatar_url AS author_avatar_url
         FROM posts p
         JOIN users u ON u.id = p.author_id
        WHERE p.id = $1
        LIMIT 1`,
      [id]
    );
    const p = rows[0];
    if (!p) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      return res.status(404).type('text/html; charset=utf-8').send(
        renderOgPage({
          title: 'Credo — Fe, Oración y Comunidad',
          description: 'Descubre reflexiones, radio en vivo y comunidad católica en Credo.',
          image: DEFAULT_OG_IMAGE,
          canonicalUrl: `${SITE_ORIGIN}${req.originalUrl}`,
          targetHashUrl: `${SITE_ORIGIN}/#/feed`,
          ogType: 'website',
          isBot,
        })
      );
    }

    const authorLabel = `${p.author_title_prefix ? p.author_title_prefix + ' ' : ''}${p.author_full_name || 'Credo'}`.trim();
    const title = p.title ? `${p.title} — ${authorLabel}` : `${authorLabel} en Credo`;
    const desc = p.content || `Publicación oficial de ${authorLabel} en Credo.`;
    const img = resolveAbsoluteImage(p.image_url, p.youtube_id, p.author_avatar_url);
    const prefix = isVid ? 'v' : 'p';
    const targetHashUrl = isVid || p.video_url || p.youtube_id ? `${SITE_ORIGIN}/#/vids` : `${SITE_ORIGIN}/#/feed`;

    res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
    return res.status(200).type('text/html; charset=utf-8').send(
      renderOgPage({
        title,
        description: desc,
        image: img,
        canonicalUrl: `${SITE_ORIGIN}/${prefix}/${id}`,
        targetHashUrl,
        ogType: isVid || p.video_url || p.youtube_id ? 'video.other' : 'article',
        isBot,
      })
    );
  } catch (err) {
    console.warn('[ogSharePages/post]', err.message);
    return res.redirect(302, `${SITE_ORIGIN}/#/feed`);
  }
}

async function handleUserOg(req, res) {
  const raw = String(req.params.username || '').trim();
  const isBot = BOT_UA_RE.test(String(req.headers['user-agent'] || ''));
  if (!raw) {
    return res.redirect(302, `${SITE_ORIGIN}/#/explore`);
  }

  try {
    const isNumeric = /^\d+$/.test(raw);
    const { rows } = await pool.query(
      isNumeric
        ? `SELECT id, username, full_name, title_prefix, current_office_title, bio, avatar_url FROM users WHERE id = $1 LIMIT 1`
        : `SELECT id, username, full_name, title_prefix, current_office_title, bio, avatar_url FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
      [isNumeric ? Number(raw) : raw]
    );
    const u = rows[0];
    if (!u) {
      return res.redirect(302, `${SITE_ORIGIN}/#/explore`);
    }

    const displayName = `${u.title_prefix ? u.title_prefix + ' ' : ''}${u.full_name || u.username}`.trim();
    const desc = u.bio || u.current_office_title || `Perfil oficial de ${displayName} (@${u.username}) en Credo.`;
    const img = resolveAbsoluteImage(u.avatar_url);

    res.setHeader('Cache-Control', 'public, max-age=120, stale-while-revalidate=600');
    return res.status(200).type('text/html; charset=utf-8').send(
      renderOgPage({
        title: `${displayName} (@${u.username})`,
        description: desc,
        image: img,
        canonicalUrl: `${SITE_ORIGIN}/u/${encodeURIComponent(u.username || String(u.id))}`,
        targetHashUrl: `${SITE_ORIGIN}/#/user/${u.id}`,
        ogType: 'profile',
        isBot,
      })
    );
  } catch (err) {
    console.warn('[ogSharePages/user]', err.message);
    return res.redirect(302, `${SITE_ORIGIN}/#/explore`);
  }
}

/**
 * Registers server-rendered Open Graph routes (/p/:id, /v/:id, /u/:username) for rich WhatsApp & social previews.
 */
function mountOgShareRoutes(app) {
  app.get('/p/:id', (req, res) => handlePostOrVidOg(req, res, { isVid: false }));
  app.get('/v/:id', (req, res) => handlePostOrVidOg(req, res, { isVid: true }));
  app.get('/u/:username', handleUserOg);
}

module.exports = {
  mountOgShareRoutes,
};
