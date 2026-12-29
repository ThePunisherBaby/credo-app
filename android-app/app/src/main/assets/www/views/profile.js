// views/profile.js — Instagram-Style Profile + In-View Auth Gate (Gear -> #/settings)
import { openAvatarCropper } from '../avatar-cropper.js?v=114';

const CAM_BTN_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';
const CROP_BTN_SVG =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></svg>';

const DATA_DELETION_OPTIONS = [
  {
    key: 'ads_data',
    label: 'Datos publicitarios',
    desc: 'Interacciones con anuncios, registros promocionales y formularios de campañas.',
    svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11v2a2 2 0 0 0 2 2h2l5 4V5L7 9H5a2 2 0 0 0-2 2z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19 6a9 9 0 0 1 0 12"/></svg>',
  },
  {
    key: 'posts',
    label: 'Publicaciones y Vids',
    desc: 'Todas tus publicaciones, fotografías y videos publicados en tu perfil y en el feed.',
    svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
  },
  {
    key: 'interactions',
    label: 'Comentarios, reacciones y guardados',
    desc: 'Tus comentarios en publicaciones, reacciones de Amén y elementos guardados.',
    svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>',
  },
  {
    key: 'stories',
    label: 'Historias',
    desc: 'Todas tus historias activas e imágenes o videos publicados en ellas.',
    svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m10 8.5 6 3.5-6 3.5z" fill="currentColor" stroke="none"/></svg>',
  },
  {
    key: 'messages',
    label: 'Mensajes privados',
    desc: 'Mensajes enviados en conversaciones directas y chats de comunidad.',
    svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>',
  },
  {
    key: 'prayers',
    label: 'Intenciones y registros de oración',
    desc: 'Peticiones publicadas en el muro de oración y tu historial de oraciones.',
    svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18"/><path d="M6 9h12"/></svg>',
  },
  {
    key: 'biometrics',
    label: 'Datos biométricos y verificación documental',
    desc: 'Fotografía del documento de identidad, hash biométrico facial y caché de validación.',
    svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><circle cx="12" cy="10" r="2.2"/><path d="M8.5 16a3.5 3.5 0 0 1 7 0"/></svg>',
  },
  {
    key: 'activity_logs',
    label: 'Historial de actividad y notificaciones',
    desc: 'Registro de visitas, direcciones IP recientes, notificaciones y anuncios vistos.',
    svg: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
  },
];

function proxySrc(url) {
  if (!url) return '';
  if (/^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(url)) {
    return `/api/v1/media/proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

function renderAuthGate({ root, app, signal }) {
  root.innerHTML = `
    <div class="ig-prof-top">
      <div class="ig-prof-username">
        <img class="brand-logo" src="/icons/credo-192.png?v=88" alt="" width="30" height="30" />
        <span>Credo</span>
      </div>
      <div class="ig-prof-actions" style="gap:8px">
        <a href="#/settings" class="ig-icon-btn" aria-label="Configuración">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        </a>
      </div>
    </div>

    <div class="ig-auth-gate">
      <div class="auth-split-stage">
        <aside class="auth-split-brand" aria-label="Bienvenida a Credo">
          <div class="auth-split-brand-top">
            <img class="auth-split-logo" src="/icons/credo-192.png?v=88" alt="Credo" width="52" height="52" />
            <span class="auth-split-wordmark">Credo</span>
          </div>
          <h2 class="auth-split-headline">Tu espacio de fe, oración y comunidad</h2>
          <ul class="auth-split-pillars">
            <li>
              <span class="auth-split-ico" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7"/><path d="M5.5 18.5a9 9 0 0 1 0-13M18.5 5.5a9 9 0 0 1 0 13" opacity="0.7"/></svg>
              </span>
              <div>
                <strong>Radio y TV en vivo</strong>
                <span>Emisoras católicas y programación diaria</span>
              </div>
            </li>
            <li>
              <span class="auth-split-ico" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
              </span>
              <div>
                <strong>Liturgia y Santo Rosario</strong>
                <span>Evangelio del día y audio guiado</span>
              </div>
            </li>
            <li>
              <span class="auth-split-ico" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
              </span>
              <div>
                <strong>Comunidad verificada</strong>
                <span>Parroquias, sacerdotes y fieles</span>
              </div>
            </li>
          </ul>
        </aside>
        <div class="ig-auth-card ig-auth-card--redesign">
          <div id="profAuthWidgetMount"></div>
        </div>
      </div>
    </div>
  `;

  app.renderAuthWidget(root.querySelector('#profAuthWidgetMount'), {
    initialMode: 'login',
    uidPrefix: 'pgAuth',
    onAuthenticated: async (res) => {
      app.toast(`Bienvenido, ${res.user.full_name}`);
      await mount({ root, app, signal });
    },
  });

  return { cleanup() {} };
}

function renderTilePreview(p, app) {
  if (p.image_url) {
    return `
      <img src="${app.esc(proxySrc(p.image_url))}" alt="${app.esc(p.title || '')}" loading="lazy" />
      ${p.video_url ? `<span style="position:absolute;top:6px;right:6px;background:rgba(0,0,0,0.62);color:#fff;width:22px;height:22px;border-radius:6px;display:grid;place-items:center"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span>` : ''}
    `;
  }
  if (p.video_url) {
    return `
      <video src="${app.esc(p.video_url)}" muted playsinline preload="metadata" width="320" height="320" style="width:100%;height:100%;object-fit:cover"></video>
      <span style="position:absolute;top:6px;right:6px;background:rgba(0,0,0,0.62);color:#fff;width:22px;height:22px;border-radius:6px;display:grid;place-items:center">
        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
      </span>`;
  }
  if (p.youtube_id) {
    return `
      <img src="https://i.ytimg.com/vi/${encodeURIComponent(p.youtube_id)}/hqdefault.jpg" alt="${app.esc(p.title || '')}" loading="lazy" />
      <span style="position:absolute;top:6px;right:6px;background:rgba(0,0,0,0.62);color:#fff;width:22px;height:22px;border-radius:6px;display:grid;place-items:center">
        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
      </span>`;
  }
  return `<div class="ig-tile-text">${app.esc(p.title || p.content || '')}</div>`;
}

export async function mount({ root, app, signal }) {
  if (!app.user) {
    return renderAuthGate({ root, app, signal });
  }

  const d = app.dict();
  const u = app.user;
  root.innerHTML = `<div class="skeleton" style="height:260px"></div>`;

  try {
    const [profRes, postsRes, savedRes] = await Promise.all([
      app.api(`/api/v1/users/${u.id}`, { signal, noCache: true }).catch(() => ({ user: u })),
      app.api(`/api/v1/posts?author_id=${u.id}&limit=36`, { signal }).catch(() => ({ posts: [] })),
      app.api('/api/v1/posts?scope=saved&limit=36', { signal }).catch(() => ({ posts: [] })),
    ]);

    const profile = { ...u, ...(profRes.user || {}) };
    const isCto = app.isCtoUser(profile);
    const planMeta = app.getPlanMeta(profile);
    if (
      profile.active_plan_sku !== app.user?.active_plan_sku ||
      profile.is_platform_ceo !== app.user?.is_platform_ceo ||
      profile.can_publish !== app.user?.can_publish
    ) {
      app.user = { ...app.user, ...profile };
      app.renderChrome();
    }
    const myPosts = postsRes.posts || [];
    const myVids = myPosts.filter((p) => p.media_kind === 'video' || Boolean(p.youtube_id) || Boolean(p.video_url));
    const savedPosts = savedRes.posts || [];
    app.registerPosts?.(myPosts);
    app.registerPosts?.(savedPosts);
    const avUrl = proxySrc(profile.avatar_url);
    const links = Array.isArray(profile.website_links) ? profile.website_links : [];
    let activeTab = 'posts';

    const openEditModal = ({ autoPickPhoto = false } = {}) => {
      const firstLink = links[0] || { label: '', url: '' };
      let nextAvatarUrl = profile.avatar_url || '';
      let uploadInFlight = null;

      const dlg = app.openModal(
        'Editar perfil',
        `
        <form id="editProfForm" style="display:flex;flex-direction:column;gap:12px">
          <div style="display:flex;align-items:center;gap:14px;padding:10px 12px;border-radius:14px;background:var(--surface-2);border:var(--hairline) solid var(--sep)">
            <button type="button" id="epAvatarTapBtn" aria-label="Seleccionar foto de perfil" style="position:relative;padding:0;border:none;background:none;cursor:pointer;flex-shrink:0">
              <span class="avatar" id="epAvatarPreview" style="--av-sz:64px;--av-bg:${app.esc(app.safeCssColor(profile.avatar_color, '#081226'))}">
                ${avUrl ? `<img src="${app.esc(avUrl)}" alt="" />` : app.initials(profile.full_name)}
              </span>
              <span class="prof-avatar-cam-btn" aria-hidden="true" style="width:24px;height:24px;right:-2px;bottom:-2px">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
              </span>
            </button>
            <div style="display:flex;flex-direction:column;gap:5px;min-width:0">
              <div class="ep-avatar-btn-row">
                <label class="btn btn-gold btn-sm ep-btn-inline" style="cursor:pointer;width:fit-content">
                  <input type="file" id="epAvatarFile" accept="image/*" hidden />
                  ${CAM_BTN_SVG}
                  <span id="epAvatarBtnLbl">Cambiar foto</span>
                </label>
                <button type="button" class="btn btn-soft btn-sm ep-btn-inline" id="epCropExistingBtn" ${nextAvatarUrl ? '' : 'hidden'}>
                  ${CROP_BTN_SVG}
                  <span>Encuadrar</span>
                </button>
              </div>
              <small class="t-caption" id="epAvatarHint">Elige o encuadra tu foto arrastrando y haciendo zoom</small>
            </div>
          </div>
          <div class="field">
            <label for="epName">Nombre completo</label>
            <input id="epName" name="full_name" required autocomplete="name" value="${app.esc(profile.full_name || '')}" />
          </div>
          ${isCto || profile.is_ceo ? `
          <div class="field">
            <label for="epOffice">Cargo / Rol ejecutivo</label>
            <input id="epOffice" name="current_office_title" value="${app.esc(profile.current_office_title || '')}" placeholder="Ej. CEO · Credo" />
          </div>` : ''}
          <div class="field">
            <label for="epBio">Biografía</label>
            <textarea id="epBio" name="bio" placeholder="Comparte tu servicio, parroquia o comunidad...">${app.esc(profile.bio || '')}</textarea>
          </div>
          <div class="field">
            <label for="epMotto">Lema personal</label>
            <input id="epMotto" name="motto" value="${app.esc(profile.motto || '')}" placeholder="Ej. Fiat Lux · Ad maiorem Dei gloriam" />
          </div>
          <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:8px">
            <div class="field">
              <label for="epLinkLabel">Etiqueta enlace</label>
              <input id="epLinkLabel" name="link_label" value="${app.esc(firstLink.label || '')}" placeholder="Ej. Mi Parroquia" />
            </div>
            <div class="field">
              <label for="epLinkUrl">URL (https://...)</label>
              <input id="epLinkUrl" name="link_url" type="url" value="${app.esc(firstLink.url || '')}" placeholder="https://..." />
            </div>
          </div>
          <button type="submit" class="btn btn-gold btn-block" id="epSaveBtn">Guardar cambios</button>
        </form>
        `
      );

      const avInput = dlg.querySelector('#epAvatarFile');
      const avTapBtn = dlg.querySelector('#epAvatarTapBtn');
      const cropExistingBtn = dlg.querySelector('#epCropExistingBtn');
      const avPreview = dlg.querySelector('#epAvatarPreview');
      const avHint = dlg.querySelector('#epAvatarHint');
      const avBtnLbl = dlg.querySelector('#epAvatarBtnLbl');
      const saveBtn = dlg.querySelector('#epSaveBtn');

      avTapBtn?.addEventListener('click', () => avInput?.click());

      const uploadCroppedAvatar = (blob) => {
        avBtnLbl.textContent = 'Subiendo HD…';
        if (cropExistingBtn) cropExistingBtn.disabled = true;
        if (saveBtn) {
          saveBtn.disabled = true;
          saveBtn.textContent = 'Subiendo foto…';
        }
        uploadInFlight = (async () => {
          try {
            const uploaded = await app.uploadMediaFast(blob, {
              maxImageSide: 900,
              onProgress: ({ pct }) => {
                if (avHint) avHint.textContent = `Subiendo foto: ${pct}%`;
              },
            });
            nextAvatarUrl = uploaded.url;
            if (avPreview) avPreview.innerHTML = `<img src="${app.esc(nextAvatarUrl)}" alt="" />`;
            // Persist avatar immediately so even closing the dialog keeps the new profile photo!
            const saved = await app.api('/api/v1/users/me', {
              method: 'PUT',
              body: { avatar_url: nextAvatarUrl },
            });
            if (saved?.user) {
              profile.avatar_url = saved.user.avatar_url;
              app.user = { ...app.user, ...saved.user };
              try { localStorage.setItem('credo-user', JSON.stringify(app.user)); } catch {}
              app.clearLocalCache('/api/v1/users');
              app.clearLocalCache('/api/v1/posts');
              app.renderChrome();
              const mainAv = root.querySelector('.ig-prof-avatar');
              if (mainAv) {
                mainAv.dataset.zoomSrc = nextAvatarUrl;
                mainAv.innerHTML = `<img src="${app.esc(nextAvatarUrl)}" alt="${app.esc(profile.full_name || '')}" />`;
              }
            }
            if (cropExistingBtn) cropExistingBtn.hidden = false;
            if (avHint) avHint.textContent = 'Foto de perfil encuadrada y guardada';
            app.toast('Foto de perfil actualizada');
          } catch (err) {
            if (avHint) avHint.textContent = err.message || 'No se pudo subir la imagen';
            app.toast(err.message || 'Error al subir la foto');
          } finally {
            avBtnLbl.textContent = 'Cambiar foto';
            if (cropExistingBtn) cropExistingBtn.disabled = false;
            if (saveBtn) {
              saveBtn.disabled = false;
              saveBtn.textContent = 'Guardar cambios';
            }
            uploadInFlight = null;
          }
        })();
      };

      avInput?.addEventListener('change', async () => {
        const file = avInput.files?.[0];
        avInput.value = '';
        if (!file) return;
        try {
          const cropped = await openAvatarCropper(file, {
            title: 'Encuadrar foto de perfil',
            outputSize: 720,
          });
          if (cropped?.blob) {
            uploadCroppedAvatar(cropped.blob);
          }
        } catch (err) {
          if (avHint) avHint.textContent = err?.message || 'No se pudo abrir el encuadre';
          app.toast(err?.message || 'No se pudo abrir la imagen');
        }
      });

      cropExistingBtn?.addEventListener('click', async () => {
        if (!nextAvatarUrl) return;
        try {
          const cropped = await openAvatarCropper(nextAvatarUrl, {
            title: 'Encuadrar foto actual',
            outputSize: 720,
          });
          if (cropped?.blob) {
            uploadCroppedAvatar(cropped.blob);
          }
        } catch (err) {
          if (avHint) avHint.textContent = err?.message || 'No se pudo cargar tu foto actual para encuadrar';
          app.toast(err?.message || 'No se pudo cargar tu foto actual');
        }
      });

      if (autoPickPhoto) {
        setTimeout(() => avInput?.click(), 80);
      }

      dlg.querySelector('#editProfForm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (uploadInFlight) {
          await uploadInFlight;
        }
        const fd = new FormData(ev.currentTarget);
        const linkLabel = String(fd.get('link_label') || '').trim();
        const linkUrl = String(fd.get('link_url') || '').trim();
        const rawNextLinks =
          linkLabel && /^https?:\/\//i.test(linkUrl)
            ? [{ label: linkLabel, url: linkUrl }, ...links.slice(1)]
            : linkUrl === '' && linkLabel === ''
              ? links.slice(1)
              : links;
        const nextLinks = rawNextLinks
          .map((lk) => ({
            label: String(lk?.label || '').trim().slice(0, 48),
            url: app.safeUrl(lk?.url, { allowHash: false, allowRelative: false }),
          }))
          .filter((lk) => lk.label && lk.url)
          .slice(0, 5);

        if (saveBtn) saveBtn.disabled = true;
        try {
          const bodyPayload = {
            full_name: fd.get('full_name'),
            bio: fd.get('bio'),
            motto: fd.get('motto'),
            avatar_url: nextAvatarUrl,
            website_links: nextLinks,
          };
          if (fd.has('current_office_title')) {
            bodyPayload.current_office_title = fd.get('current_office_title');
          }
          const res = await app.api('/api/v1/users/me', {
            method: 'PUT',
            body: bodyPayload,
          });
          if (res.user) {
            app.user = { ...app.user, ...res.user };
            try { localStorage.setItem('credo-user', JSON.stringify(app.user)); } catch {}
            app.clearLocalCache('/api/v1/users');
            app.clearLocalCache('/api/v1/posts');
            app.renderChrome();
          }
          app.closeModal();
          app.toast('Perfil actualizado');
          mount({ root, app, signal });
        } catch (err) {
          if (saveBtn) saveBtn.disabled = false;
          app.toast(err.message);
        }
      });
    };

    const openPostDetail = (p) => {
      const dlg = app.openModal(
        p.title || profile.full_name,
        `
        <div style="display:flex;flex-direction:column;gap:12px">
          ${p.video_url ? `<video src="${app.esc(p.video_url)}" controls playsinline preload="metadata" width="640" height="640" ${p.image_url ? `poster="${app.esc(proxySrc(p.image_url))}"` : ''} style="width:100%;max-height:70vh;background:#000;border-radius:10px"></video>` : (p.image_url ? `<img src="${app.esc(proxySrc(p.image_url))}" alt="" style="width:100%;aspect-ratio:1/1;object-fit:cover" />` : '')}
          ${!p.video_url && p.youtube_id ? `<div style="aspect-ratio:16/9;overflow:hidden;background:#000"><iframe src="https://www.youtube.com/embed/${encodeURIComponent(p.youtube_id)}?playsinline=1&rel=0" sandbox="allow-scripts allow-same-origin allow-presentation" referrerpolicy="strict-origin-when-cross-origin" style="width:100%;height:100%;border:0" allowfullscreen></iframe></div>` : ''}
          ${p.scripture_ref ? `<span class="post-scripture-pill">📖 ${app.esc(p.scripture_ref)}</span>` : ''}
          <p style="margin:0;font-size:0.94rem;line-height:1.55;white-space:pre-line">${app.esc(p.content || '')}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-gold btn-sm" id="profOpenCommentsBtn">💬 Comentarios (${p.comments_count || 0})</button>
            <button type="button" class="btn btn-soft btn-sm" id="profPostOptionsBtn">Opciones</button>
          </div>
        </div>
        `
      );
      dlg.querySelector('#profOpenCommentsBtn')?.addEventListener('click', () => app.openCommentsModal(p));
      dlg.querySelector('#profPostOptionsBtn')?.addEventListener('click', () => app.openPostActions(p));
    };

    const renderGrid = () => {
      const list = activeTab === 'vids' ? myVids : activeTab === 'saved' ? savedPosts : myPosts;
      const gridEl = root.querySelector('#igProfGrid');
      if (!gridEl) return;
      if (list.length === 0) {
        gridEl.className = '';
        gridEl.innerHTML = `<div class="empty-box" style="margin-top:12px">${activeTab === 'saved' ? 'Aún no tienes publicaciones guardadas.' : activeTab === 'vids' ? 'Aún no has publicado videos.' : 'Aún no hay publicaciones en tu perfil.'}</div>`;
        return;
      }
      gridEl.className = 'ig-prof-grid';
      gridEl.innerHTML = list.map((p, idx) => `
        <button type="button" class="ig-prof-tile" data-tile-idx="${idx}" data-post-id="${p.id}" aria-label="${app.esc(p.title || 'Publicación')}">
          ${renderTilePreview(p, app)}
        </button>
      `).join('');
      gridEl.querySelectorAll('.ig-prof-tile').forEach((btn) => {
        btn.addEventListener('click', () => openPostDetail(list[Number(btn.dataset.tileIdx)]));
      });
    };

    const planStripHtml = planMeta
      ? `
        <button type="button" class="co-prof-plan-strip co-prof-plan-strip--${planMeta.tier}" id="profPlanStripBtn">
          <span class="co-prof-plan-left">
            ${app.renderPlanInsignia(profile, { showLabel: false })}
            <span class="co-prof-plan-meta">
              <strong>${app.esc(planMeta.name)}</strong>
              <small>${app.esc(planMeta.subtitle)}</small>
            </span>
          </span>
          <span class="co-prof-plan-action">Pagos y plan ›</span>
        </button>`
      : '';

    const safeProfileLinks = links
      .map((lk) => ({
        label: lk?.label || '',
        url: app.safeUrl(lk?.url, { allowHash: false, allowRelative: false }),
      }))
      .filter((lk) => lk.label && lk.url);
    const linksHtml =
      safeProfileLinks.length > 0
        ? `
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">
          ${safeProfileLinks.map((lk) => `
            <a href="${app.esc(lk.url)}" target="_blank" rel="noopener noreferrer" class="source-pill-box">
              <span>🔗 ${app.esc(lk.label)}</span>
              <span class="source-pill-arrow" aria-hidden="true">↗</span>
            </a>`).join('')}
        </div>`
        : '';

    const safeProfileBg = app.safeCssColor(profile.avatar_color, '#0F1E36');
    const profileHeadHtml = `
        <section class="ig-prof-head">
          <div class="prof-avatar-outer">
            <div
              class="ig-prof-avatar"
              data-zoomable
              data-zoom-name="${app.esc(`${profile.title_prefix ? `${profile.title_prefix} ` : ''}${profile.full_name || 'Mi Perfil'}`)}"
              data-zoom-src="${app.esc(avUrl)}"
              data-zoom-bg="${app.esc(safeProfileBg)}"
              style="background:${app.esc(safeProfileBg)}"
              title="Mantén presionado para ampliar"
            >
              ${avUrl ? `<img src="${app.esc(avUrl)}" alt="${app.esc(profile.full_name)}" />` : app.initials(profile.full_name)}
            </div>
            <button type="button" class="prof-avatar-cam-btn" id="igQuickPhotoBtn" aria-label="Cambiar foto de perfil">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
            </button>
          </div>
          <div class="ig-prof-stats">
            <div>
              <span class="ig-stat-val">${profile.posts_count ?? myPosts.length}</span>
              <span class="ig-stat-lbl">Publicaciones</span>
            </div>
            <div>
              <span class="ig-stat-val">${profile.followers_count ?? 0}</span>
              <span class="ig-stat-lbl">Seguidores</span>
            </div>
            <div>
              <span class="ig-stat-val">${profile.following_count ?? 0}</span>
              <span class="ig-stat-lbl">Siguiendo</span>
            </div>
          </div>
        </section>

        <div class="ig-prof-bio">
          <strong style="font-size:0.96rem;display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span>${app.esc(profile.title_prefix ? `${profile.title_prefix} ` : '')}${app.esc(profile.full_name)}</span>
            ${app.renderPlanInsignia(profile)}
          </strong>
          <span class="t-footnote">${app.esc(profile.current_office_title || (isCto ? 'CEO · Credo' : (d.ranks[profile.ecclesiastical_rank] || 'Miembro de Credo')))}</span>
          ${profile.bio ? `<p style="margin:4px 0 0;font-size:0.88rem;line-height:1.42">${app.esc(profile.bio)}</p>` : ''}
          ${profile.motto ? `<p style="margin:2px 0 0;font-size:0.84rem;font-style:italic;color:var(--gold-text)">«${app.esc(profile.motto)}»</p>` : ''}
          ${planStripHtml}
          ${linksHtml}
        </div>

        <div class="ig-prof-cta">
          <button type="button" class="btn btn-soft btn-sm" id="igEditProfBtn">Editar perfil</button>
          <button type="button" class="btn btn-soft btn-sm" id="igShareProfBtn">Compartir perfil</button>
        </div>
        ${profile.studio_eligible ? `
          <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
            <a href="#/studio/overview" class="co-cta-btn ${profile.active_plan_sku === 'biz_one_enterprise' || profile.is_ceo ? 'co-cta-gold' : 'co-cta-glass'}" style="flex:1;min-height:40px;font-size:0.84rem">
              <span>Credo One Studio</span>
            </a>
            ${app.isAdminUser?.() ? `
              <a href="#/organizer" class="co-cta-btn co-cta-glass" style="flex:1;min-height:40px;font-size:0.84rem">
                <span>Organizador · Boletería</span>
              </a>
            ` : ''}
          </div>` : app.isAdminUser?.() ? `
          <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
            <a href="#/organizer" class="co-cta-btn co-cta-glass" style="flex:1;min-height:40px;font-size:0.84rem">
              <span>Organizador · Boletería</span>
            </a>
          </div>` : ''}
        ${app.hasNativeOffline?.() ? `
          <button type="button" class="prof-data-del-trigger" id="igOfflineDownloadsBtn">
            <span class="prof-data-del-ico" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </span>
            <span class="prof-data-del-text">
              <strong>Descargas y modo sin conexión</strong>
              <small>Vids guardados, publicaciones y Santo Rosario sin internet</small>
            </span>
            <svg class="prof-data-del-chev" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
          </button>` : ''}
      `;

    root.innerHTML = `
      <div class="ig-prof-top">
        <div class="ig-prof-username">
          <span>@${app.esc(profile.username || 'credo')}</span>
          ${profile.is_ceo ? '<span class="rank-tag" style="background:#0A84FF;color:#FFFFFF;font-size:0.68rem" title="Dirección Administrativa">DA</span>' : ''}
          ${app.renderCtoInsignia(profile)}
          ${app.renderPlanInsignia(profile)}
        </div>
        <div class="ig-prof-actions" style="gap:6px">
          <button type="button" class="credo-one-trigger" id="profCredoOneBtn" aria-label="Plan Credo One"></button>
          ${profile.can_publish ? `
            <button type="button" class="ig-icon-btn" id="igAddPostBtn" aria-label="Nueva publicación">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
            </button>` : ''}
          <a href="#/settings" class="ig-icon-btn" aria-label="Configuración">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
          </a>
        </div>
      </div>

      ${profileHeadHtml}

      <div class="ig-prof-tabs" role="tablist">
        <button type="button" class="ig-prof-tab is-active" data-ptab="posts" aria-label="Publicaciones">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
        </button>
        <button type="button" class="ig-prof-tab" data-ptab="vids" aria-label="Vids">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m10 8.5 6 3.5-6 3.5z" fill="currentColor" stroke="none"/></svg>
        </button>
        <button type="button" class="ig-prof-tab" data-ptab="saved" aria-label="Guardados">
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
        </button>
      </div>

      <div id="igProfGrid"></div>
    `;

    function openDataDeletionModal() {
      const labelByKey = Object.fromEntries(DATA_DELETION_OPTIONS.map((o) => [o.key, o.label]));
      const rowsHtml = DATA_DELETION_OPTIONS.map(
        (opt) => `
          <label class="ddr-row" for="ddrSw_${opt.key}">
            <span class="ddr-row-ico" aria-hidden="true">${opt.svg}</span>
            <span class="ddr-row-copy">
              <span class="ddr-row-title">${app.esc(opt.label)}</span>
              <span class="ddr-row-desc">${app.esc(opt.desc)}</span>
            </span>
            <input
              id="ddrSw_${opt.key}"
              type="checkbox"
              switch
              role="switch"
              class="credo-switch"
              name="ddr_category"
              value="${opt.key}"
              aria-label="Eliminar ${app.esc(opt.label)}"
            />
          </label>
        `
      ).join('');

      const modal = app.openModal(
        'Solicitud de eliminación de datos',
        `
        <div class="ddr-wrap">
          <div class="ddr-lead">
            <p>Activa los interruptores de las categorías que deseas borrar de forma permanente. <strong>Tu cuenta seguirá activa</strong> y únicamente se eliminarán los datos que marques.</p>
            <p class="ddr-lead-sub">¿Prefieres eliminar toda tu cuenta? <a href="/eliminar-cuenta?accion=eliminar">Ir a eliminación completa de cuenta</a>.</p>
          </div>

          <div class="ddr-bar">
            <span class="ddr-count" id="ddrSelectedCount">0 categorías seleccionadas</span>
            <button type="button" class="btn btn-soft btn-sm" id="ddrToggleAllBtn">Seleccionar todo</button>
          </div>

          <form id="ddrForm" class="ddr-form" novalidate>
            <div class="ddr-list" role="group" aria-label="Categorías de datos a eliminar">
              ${rowsHtml}
            </div>

            <label class="ddr-reason-field">
              <span>Motivo opcional (para tu comprobante)</span>
              <input type="text" name="reason" id="ddrReasonInput" maxlength="300" placeholder="Ej. Limpieza de privacidad o cierre de campaña…" />
            </label>

            <div id="ddrErrBox" class="ddr-err" hidden role="alert"></div>

            <div id="ddrConfirmBox" class="ddr-confirm" hidden role="region" aria-live="polite">
              <div class="ddr-confirm-title">¿Confirmar eliminación permanente?</div>
              <p id="ddrConfirmText"></p>
              <div class="ddr-confirm-actions">
                <button type="button" class="btn btn-soft btn-sm" id="ddrCancelConfirmBtn">Cancelar</button>
                <button type="button" class="btn btn-sm ddr-btn-danger" id="ddrConfirmExecBtn">Sí, eliminar ahora</button>
              </div>
            </div>

            <div id="ddrResultBox" class="ddr-result" hidden role="status" aria-live="polite"></div>

            <button type="submit" class="btn ddr-btn-danger" id="ddrSubmitBtn" disabled>
              Selecciona qué datos eliminar
            </button>
          </form>

          <div class="ddr-history-section">
            <div class="ddr-history-head">Solicitudes recientes</div>
            <div id="ddrHistoryList" class="ddr-history-list">
              <div class="ddr-history-empty">Cargando historial…</div>
            </div>
          </div>
        </div>
        `
      );

      const form = modal.querySelector('#ddrForm');
      const switches = [...modal.querySelectorAll('input[name="ddr_category"]')];
      const countEl = modal.querySelector('#ddrSelectedCount');
      const toggleAllBtn = modal.querySelector('#ddrToggleAllBtn');
      const submitBtn = modal.querySelector('#ddrSubmitBtn');
      const errBox = modal.querySelector('#ddrErrBox');
      const confirmBox = modal.querySelector('#ddrConfirmBox');
      const confirmText = modal.querySelector('#ddrConfirmText');
      const cancelConfirmBtn = modal.querySelector('#ddrCancelConfirmBtn');
      const confirmExecBtn = modal.querySelector('#ddrConfirmExecBtn');
      const resultBox = modal.querySelector('#ddrResultBox');
      const historyList = modal.querySelector('#ddrHistoryList');

      const getSelected = () => switches.filter((s) => s.checked).map((s) => s.value);

      const syncUi = () => {
        const sel = getSelected();
        const n = sel.length;
        countEl.textContent = n === 1 ? '1 categoría seleccionada' : `${n} categorías seleccionadas`;
        toggleAllBtn.textContent = n === switches.length ? 'Desmarcar todo' : 'Seleccionar todo';
        submitBtn.disabled = n === 0;
        submitBtn.textContent = n === 0
          ? 'Selecciona qué datos eliminar'
          : `Eliminar datos seleccionados (${n})`;
        if (n === 0) confirmBox.hidden = true;
      };

      switches.forEach((sw) => {
        sw.addEventListener('change', () => {
          errBox.hidden = true;
          confirmBox.hidden = true;
          sw.closest('.ddr-row')?.classList.toggle('is-checked', sw.checked);
          syncUi();
        });
      });

      toggleAllBtn.addEventListener('click', () => {
        const turnOn = getSelected().length < switches.length;
        switches.forEach((sw) => {
          sw.checked = turnOn;
          sw.closest('.ddr-row')?.classList.toggle('is-checked', turnOn);
        });
        errBox.hidden = true;
        confirmBox.hidden = true;
        syncUi();
      });

      const renderHistory = (items) => {
        if (!Array.isArray(items) || items.length === 0) {
          historyList.innerHTML = '<div class="ddr-history-empty">Aún no has enviado solicitudes de eliminación selectiva.</div>';
          return;
        }
        historyList.innerHTML = items
          .map((req) => {
            const cats = (Array.isArray(req.categories) ? req.categories : [])
              .map((k) => labelByKey[k] || k)
              .join(' · ');
            const countsObj = req.deleted_counts && typeof req.deleted_counts === 'object' ? req.deleted_counts : {};
            const totalItems = Object.values(countsObj).reduce((acc, v) => acc + Number(v || 0), 0);
            const dt = req.created_at
              ? new Date(req.created_at).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' })
              : '';
            return `
              <div class="ddr-history-item">
                <div class="ddr-history-top">
                  <strong>Folio #${app.esc(String(req.id))}</strong>
                  <span class="ddr-history-badge">Completada</span>
                </div>
                <div class="ddr-history-cats">${app.esc(cats || 'Datos seleccionados')}</div>
                <div class="ddr-history-meta">${app.esc(dt)} · ${totalItems} registro${totalItems === 1 ? '' : 's'} procesado${totalItems === 1 ? '' : 's'}</div>
              </div>
            `;
          })
          .join('');
      };

      const loadHistory = async () => {
        try {
          const data = await app.api('/api/v1/auth/account/delete-data/history');
          renderHistory(data?.requests || []);
        } catch {
          historyList.innerHTML = '<div class="ddr-history-empty">No se pudo cargar el historial en este momento.</div>';
        }
      };
      loadHistory();

      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        errBox.hidden = true;
        resultBox.hidden = true;
        const sel = getSelected();
        if (sel.length === 0) {
          errBox.textContent = 'Activa al menos un interruptor para continuar.';
          errBox.hidden = false;
          return;
        }
        const names = sel.map((k) => labelByKey[k] || k).join(', ');
        confirmText.textContent = `Se borrarán permanentemente: ${names}. Esta acción no se puede deshacer, pero tu cuenta de Credo seguirá activa.`;
        confirmBox.hidden = false;
        confirmExecBtn.focus();
      });

      cancelConfirmBtn.addEventListener('click', () => {
        confirmBox.hidden = true;
      });

      confirmExecBtn.addEventListener('click', async () => {
        const sel = getSelected();
        if (sel.length === 0) return;
        errBox.hidden = true;
        confirmExecBtn.disabled = true;
        submitBtn.disabled = true;
        confirmExecBtn.textContent = 'Eliminando…';
        try {
          const reason = String(modal.querySelector('#ddrReasonInput')?.value || '').trim();
          const res = await app.api('/api/v1/auth/account/delete-data', {
            method: 'POST',
            body: { categories: sel, reason },
          });
          confirmBox.hidden = true;
          switches.forEach((sw) => {
            sw.checked = false;
            sw.closest('.ddr-row')?.classList.remove('is-checked');
          });
          if (modal.querySelector('#ddrReasonInput')) modal.querySelector('#ddrReasonInput').value = '';
          syncUi();

          const breakdown = (res.categories || [])
            .map((k) => `${labelByKey[k] || k} (${Number(res.deleted_counts?.[k] || 0)})`)
            .join(' · ');
          resultBox.innerHTML = `
            <strong>Solicitud #${app.esc(String(res.request?.id || ''))} completada</strong>
            <div>${app.esc(breakdown)}</div>
            <div style="margin-top:4px;opacity:0.85">Se procesaron ${Number(res.total_deleted || 0)} registros y tu cuenta sigue activa.</div>
          `;
          resultBox.hidden = false;
          app.toast('Datos seleccionados eliminados correctamente');
          loadHistory();

          if (sel.includes('posts')) {
            myPosts.length = 0;
            myVids.length = 0;
            const statEl = root.querySelector('.ig-stat-val');
            if (statEl) statEl.textContent = '0';
            renderGrid();
          }
          if (sel.includes('interactions')) {
            savedPosts.length = 0;
            renderGrid();
          }
          if (sel.includes('biometrics')) {
            app.refreshSession?.().catch(() => {});
          }
        } catch (err) {
          errBox.textContent = err?.message || 'No se pudo procesar tu solicitud.';
          errBox.hidden = false;
        } finally {
          confirmExecBtn.disabled = false;
          confirmExecBtn.textContent = 'Sí, eliminar ahora';
          syncUi();
        }
      });

      syncUi();
    }

    const profCoBtn = root.querySelector('#profCredoOneBtn');
    app.syncCredoOneButton(profCoBtn, profile);
    profCoBtn?.addEventListener('click', () => app.openCredoOne(planMeta ? { view: 'billing' } : {}));
    root.querySelector('#profPlanStripBtn')?.addEventListener('click', () => app.openCredoOne({ view: 'billing' }));
    root.querySelector('#igAddPostBtn')?.addEventListener('click', () => app.openComposer());
    root.querySelector('#igEditProfBtn')?.addEventListener('click', () => openEditModal());
    root.querySelector('#igOfflineDownloadsBtn')?.addEventListener('click', () => app.openOfflineDownloadsModal?.());
    root.querySelector('#igDataDeletionBtn')?.addEventListener('click', () => openDataDeletionModal());
    root.querySelector('#igQuickPhotoBtn')?.addEventListener('click', () => openEditModal({ autoPickPhoto: true }));
    root.querySelector('#igShareProfBtn').addEventListener('click', async () => {
      const shareUrl = `${location.origin}/u/${encodeURIComponent(profile.username || profile.id)}`;
      try {
        if (navigator.share) await navigator.share({ title: profile.full_name, url: shareUrl });
        else {
          await navigator.clipboard?.writeText(shareUrl);
          app.toast('Enlace de perfil copiado');
        }
      } catch {}
    });

    const PROF_TAB_ORDER = ['posts', 'vids', 'saved'];
    root.querySelectorAll('.ig-prof-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const nextTab = tab.dataset.ptab;
        if (nextTab === activeTab) return;
        const dir = PROF_TAB_ORDER.indexOf(nextTab) > PROF_TAB_ORDER.indexOf(activeTab) ? 1 : -1;
        activeTab = nextTab;
        root.querySelectorAll('.ig-prof-tab').forEach((t) => t.classList.toggle('is-active', t === tab));
        app.springs?.springPopElement(tab, 1.12);
        renderGrid();
        app.springs?.springMorphPanel(root.querySelector('#igProfGrid'), { xOffset: dir * 16, yOffset: 10 });
      });
    });

    renderGrid();

    const replaceInList = (list, updated) => {
      const i = list.findIndex((x) => Number(x.id) === Number(updated.id));
      if (i !== -1) list[i] = { ...list[i], ...updated };
    };
    const removeFromList = (list, id) => {
      const i = list.findIndex((x) => Number(x.id) === id);
      if (i !== -1) list.splice(i, 1);
      return i !== -1;
    };
    window.addEventListener('credo:post-deleted', (ev) => {
      const id = Number(ev.detail?.id);
      if (!id) return;
      const wasMine = removeFromList(myPosts, id);
      removeFromList(myVids, id);
      removeFromList(savedPosts, id);
      if (wasMine) {
        const statEl = root.querySelector('.ig-stat-val');
        const n = Number(statEl?.textContent);
        if (statEl && Number.isFinite(n) && n > 0) statEl.textContent = String(n - 1);
      }
      renderGrid();
    }, { signal });
    window.addEventListener('credo:post-updated', (ev) => {
      const updated = ev.detail?.post;
      if (!updated) return;
      replaceInList(myPosts, updated);
      replaceInList(myVids, updated);
      replaceInList(savedPosts, updated);
      renderGrid();
    }, { signal });

    if (location.hash.includes('edit=1')) {
      try { history.replaceState(null, '', '#/profile'); } catch {}
      openEditModal();
    } else if (location.hash.includes('deleteData=1')) {
      try { history.replaceState(null, '', '#/profile'); } catch {}
      openDataDeletionModal();
    }
  } catch (err) {
    if (err.name !== 'AbortError') root.innerHTML = `<div class="empty-box">${app.esc(err.message)}</div>`;
  }

  return { cleanup() {} };
}
