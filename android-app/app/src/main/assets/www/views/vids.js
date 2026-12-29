// views/vids.js — Vids (Immersive 100dvh Minimalist Catholic Vertical Video Feed)

function makeThumbUrl(it) {
  if (it.thumbnail_url) {
    if (/^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(it.thumbnail_url)) {
      return `/api/v1/media/proxy?url=${encodeURIComponent(it.thumbnail_url)}`;
    }
    return it.thumbnail_url;
  }
  if (it.youtube_id) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(it.youtube_id)}/hqdefault.jpg`;
  }
  return '';
}

const ALLOWED_EMBED_HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'player.vimeo.com',
]);

function makeEmbedUrl(it) {
  if (it.embed_url) {
    const raw = String(it.embed_url).trim();
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' && ALLOWED_EMBED_HOSTS.has(parsed.hostname.toLowerCase())) {
        if (!parsed.searchParams.has('autoplay')) parsed.searchParams.set('autoplay', '1');
        if (!parsed.searchParams.has('playsinline')) parsed.searchParams.set('playsinline', '1');
        if (parsed.hostname.toLowerCase().includes('youtube')) {
          if (!parsed.searchParams.has('rel')) parsed.searchParams.set('rel', '0');
          if (!parsed.searchParams.has('modestbranding')) parsed.searchParams.set('modestbranding', '1');
        }
        return parsed.toString();
      }
    } catch {}
  }
  if (it.youtube_id) {
    return `https://www.youtube.com/embed/${encodeURIComponent(it.youtube_id)}?autoplay=1&playsinline=1&rel=0&modestbranding=1`;
  }
  return '';
}

function makeWatchUrl(it) {
  if (it.watch_url) {
    const raw = String(it.watch_url).trim();
    if (/^https:\/\//i.test(raw)) return raw;
  }
  if (it.youtube_id) return `https://www.youtube.com/watch?v=${encodeURIComponent(it.youtube_id)}`;
  return '';
}

export async function mount({ root, app, signal }) {
  root.innerHTML = `
    <div class="vids-shell">
      <div class="vids-topbar">
        <div class="vids-brand-badge">
          <img class="brand-logo" src="/icons/credo-192.png?v=88" alt="" width="30" height="30" />
          <span>Credo</span>
          <span style="opacity:0.65;font-weight:600">· Vids</span>
        </div>
        ${app.user?.can_publish ? `
          <button type="button" class="vids-add-btn" id="vidsAddBtn" aria-label="Publicar Vid">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          </button>` : '<span></span>'}
      </div>
      <div class="vids-desktop-wrap">
        <div class="vids-stage" id="vidsStage">
          <div class="vid-card" style="display:grid;place-items:center">
            <div class="skeleton" style="width:86%;height:70%;border-radius:16px"></div>
          </div>
        </div>
        <div class="vids-desktop-arrows" id="vidsDesktopArrows" aria-label="Cambiar de video">
          <button type="button" class="vids-nav-circle" id="vidsPrevBtn" aria-label="Video anterior">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>
          </button>
          <button type="button" class="vids-nav-circle" id="vidsNextBtn" aria-label="Siguiente video">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
          </button>
        </div>
        <aside class="vids-cinema-panel" id="vidsCinemaPanel" aria-label="Detalles y comentarios del video">
          <div class="skeleton" style="height:180px;border-radius:18px"></div>
        </aside>
      </div>
    </div>
  `;

  root.querySelector('#vidsAddBtn')?.addEventListener('click', () => app.openComposer());

  const stage = root.querySelector('#vidsStage');
  let activeCard = null;
  let observer = null;
  const localLikes = new Set();
  const localSaves = new Set();

  function stopCard(card) {
    if (!card) return;
    const media = card.querySelector('.vid-media');
    if (!media) return;
    const vidEl = media.querySelector('video');
    if (vidEl) {
      try { vidEl.pause(); } catch {}
      vidEl.remove();
    }
    const iframe = media.querySelector('iframe');
    if (iframe) iframe.remove();
    const img = media.querySelector('img');
    if (img) img.hidden = false;
    const playBtn = card.querySelector('.vid-play-btn');
    if (playBtn) playBtn.hidden = false;
    if (activeCard === card) {
      activeCard = null;
      window.__CREDO_AUDIO__?.notifyExternalMedia?.({ playing: false });
    }
  }

  function playCard(card, item) {
    const offlineKey = `vid_${item.post_id || item.id}`;
    const localVideoUrl = app.getLocalMediaUrlFor?.(offlineKey) || '';
    const directVideo = app.safeUrl
      ? app.safeUrl(localVideoUrl || item.video_url || '', { allowHash: false, allowRelative: true })
      : (localVideoUrl || item.video_url || '');
    const embed = directVideo ? '' : makeEmbedUrl(item);
    if (!directVideo && !embed) {
      const watch = makeWatchUrl(item);
      if (watch) window.open(watch, '_blank', 'noopener,noreferrer');
      return;
    }
    if (activeCard && activeCard !== card) {
      stopCard(activeCard);
    }
    const media = card.querySelector('.vid-media');
    const playBtn = card.querySelector('.vid-play-btn');
    const img = media.querySelector('img');
    if (img) img.hidden = true;
    if (playBtn) playBtn.hidden = true;

    if (directVideo) {
      const poster = makeThumbUrl(item);
      const spinner = document.createElement('div');
      spinner.className = 'vid-loading-pill';
      spinner.innerHTML = 'Cargando video…';
      spinner.style.cssText =
        'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:8px 16px;border-radius:999px;background:rgba(12,14,20,0.8);color:#fff;font-size:0.84rem;font-weight:700;z-index:3;pointer-events:none';
      media.appendChild(spinner);

      const v = document.createElement('video');
      v.src = directVideo;
      if (poster) v.poster = poster;
      v.preload = 'auto';
      v.width = 720;
      v.height = 1280;
      v.controls = true;
      v.playsInline = true;
      v.autoplay = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      v.style.cssText = 'width:100%;height:100%;object-fit:contain;background:#000';
      const hideSpin = () => {
        spinner.remove();
      };
      v.addEventListener('canplay', hideSpin, { once: true });
      v.addEventListener('playing', hideSpin, { once: true });
      v.addEventListener('error', hideSpin, { once: true });
      media.appendChild(v);
      v.play?.().catch(() => {});
    } else {
      const iframe = document.createElement('iframe');
      iframe.src = embed;
      iframe.title = item.title || 'Credo Vid';
      iframe.sandbox = 'allow-scripts allow-same-origin allow-presentation';
      iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      iframe.allowFullscreen = true;
      media.appendChild(iframe);
    }
    activeCard = card;

    window.__CREDO_AUDIO__?.notifyExternalMedia?.({
      title: item.title || 'Credo Vid',
      artist: item.channel_name || 'Credo · Vids',
      coverUrl: makeThumbUrl(item) || '/icons/credo-192.png?v=88',
      playing: true,
      onAction: (act) => {
        if (act === 'stop' || act === 'pause') stopCard(card);
      },
    });
  }

  try {
    const res = await app.api('/api/v1/vids', { signal });
    const items = res.reels || res.vids || [];

    if (items.length === 0) {
      stage.innerHTML = `<div class="vid-card" style="display:grid;place-items:center;padding:28px;text-align:center"><p style="color:rgba(255,255,255,0.72);font-weight:600">No hay videos católicos disponibles todavía.</p></div>`;
      return { cleanup() {} };
    }

    stage.innerHTML = items.map((it, idx) => {
      const thumb = makeThumbUrl(it);
      const watch = makeWatchUrl(it);
      const isInternal = Boolean(it.post_id) && !it.is_external;
      const av = isInternal && it.avatar_url
        ? (/^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(it.avatar_url)
            ? `/api/v1/media/proxy?url=${encodeURIComponent(it.avatar_url)}`
            : it.avatar_url)
        : '/icons/credo-192.png?v=88';
      const channelLabel = isInternal && (it.author_name || it.channel_name)
        ? (it.author_name || it.channel_name)
        : 'Credo';
      const cleanDesc = String(it.description || '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !/suscr[ií]b|youtube\.com|http|ewtn,\s*la\s*red/i.test(l))
        .slice(0, 2)
        .join(' · ');
      const countAmen = Number(it.amen_count || 0);
      const countComments = Number(it.comments_count || 0);
      const thumbPriority = idx === 0 ? 'fetchpriority="high"' : (idx >= 2 ? 'loading="lazy"' : '');

      return `
        <article class="vid-card" data-idx="${idx}" data-id="${app.esc(String(it.id || idx))}">
          <div class="vid-media">
            ${thumb ? `<img src="${app.esc(thumb)}" alt="${app.esc(it.title || channelLabel)}" width="720" height="1280" ${thumbPriority} />` : ''}
          </div>
          <div class="vid-scrim" aria-hidden="true"></div>
          <button type="button" class="vid-play-btn" aria-label="Reproducir video">
            <span class="vid-play-glyph">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" style="margin-left:3px"><path d="M8 5v14l11-7z"/></svg>
            </span>
          </button>

          <div class="vid-rail">
            <button type="button" class="vid-rail-btn" data-act="like">
              <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18"/><path d="M6.5 9h11"/></svg>
              <span data-like-count>${countAmen > 0 ? countAmen : 'Amén'}</span>
            </button>
            <button type="button" class="vid-rail-btn" data-act="comment">
              <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z"/></svg>
              <span>${countComments > 0 ? countComments : 'Comentar'}</span>
            </button>
            <button type="button" class="vid-rail-btn" data-act="save">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
              <span>Guardar</span>
            </button>
            ${app.hasNativeOffline?.() && it.video_url ? (() => {
              const dlKey = `vid_${it.post_id || it.id}`;
              const isOff = app.isItemDownloaded?.(dlKey);
              return `
            <button type="button" class="vid-rail-btn${isOff ? ' is-active' : ''}" data-act="offline" data-dl-key="${app.esc(dlKey)}">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              <span data-dl-lbl>${isOff ? 'Offline ✓' : 'Descargar'}</span>
            </button>`;
            })() : ''}
            <button type="button" class="vid-rail-btn" data-act="share">
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7z"/></svg>
              <span>Compartir</span>
            </button>
            ${watch ? `
              <a href="${app.esc(watch)}" target="_blank" rel="noopener noreferrer" class="vid-rail-btn" aria-label="Abrir fuente original">
                <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M7 7h10v10"/></svg>
                <span>Original</span>
              </a>` : ''}
          </div>

          <div class="vid-overlay">
            <div class="vid-channel-row">
              <img class="brand-logo" src="${app.esc(av)}" alt="Credo" width="30" height="30" style="border-radius:8px;object-fit:cover" />
              <strong style="font-size:0.92rem;color:#fff">${app.esc(channelLabel)}</strong>
              ${it.author_is_cto ? app.renderCtoInsignia(it) : ''}
              ${it.is_live ? `<span class="badge-live"><span class="live-dot"></span>EN VIVO</span>` : ''}
            </div>
            ${it.title ? `<h2 class="vid-title">${app.esc(it.title)}</h2>` : ''}
            ${cleanDesc ? `<p class="vid-desc">${app.esc(cleanDesc)}</p>` : ''}
          </div>
        </article>
      `;
    }).join('');

    stage.querySelectorAll('.vid-card').forEach((card) => {
      const idx = Number(card.dataset.idx);
      const item = items[idx];
      card.querySelector('.vid-play-btn').addEventListener('click', () => playCard(card, item));

      card.querySelector('[data-act="like"]')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        const lbl = btn.querySelector('[data-like-count]');
        if (item.post_id) {
          if (!app.user) return app.openAuthModal();
          try {
            const r = await app.api(`/api/v1/posts/${item.post_id}/react`, { method: 'POST', body: { kind: 'amen' } });
            btn.classList.toggle('is-active', Boolean(r.active));
            lbl.textContent = r.count > 0 ? String(r.count) : 'Amén';
          } catch (err) {
            app.toast(err.message);
          }
          return;
        }
        const key = String(item.id || idx);
        const isOn = localLikes.has(key);
        if (isOn) localLikes.delete(key);
        else localLikes.add(key);
        btn.classList.toggle('is-active', !isOn);
        const base = Number(item.amen_count || 0) + (!isOn ? 1 : 0);
        lbl.textContent = base > 0 ? String(base) : 'Amén';
      });

      card.querySelector('[data-act="comment"]')?.addEventListener('click', () => {
        if (item.post_id && typeof app.openCommentsModal === 'function') {
          return app.openCommentsModal(item.post_id);
        }
        const watch = makeWatchUrl(item);
        if (watch) app.toast('Comentarios disponibles en el enlace original');
      });

      card.querySelector('[data-act="save"]')?.addEventListener('click', async (ev) => {
        const btn = ev.currentTarget;
        if (item.post_id) {
          if (!app.user) return app.openAuthModal();
          try {
            const r = await app.api(`/api/v1/posts/${item.post_id}/save`, { method: 'POST' });
            const isSaved = Boolean(r.saved ?? r.bookmarked);
            btn.classList.toggle('is-active', isSaved);
            app.toast(isSaved ? 'Guardado en tu perfil' : 'Quitado de guardados');
          } catch (err) {
            app.toast(err.message);
          }
          return;
        }
        const key = String(item.id || idx);
        const isSaved = localSaves.has(key);
        if (isSaved) localSaves.delete(key);
        else localSaves.add(key);
        btn.classList.toggle('is-active', !isSaved);
        app.toast(!isSaved ? 'Guardado en este dispositivo' : 'Quitado de guardados');
      });

      card.querySelector('[data-act="offline"]')?.addEventListener('click', (ev) => {
        const btn = ev.currentTarget;
        const dlKey = btn.dataset.dlKey;
        if (!dlKey || !item.video_url) return;
        if (app.isItemDownloaded?.(dlKey)) {
          app.openOfflineDownloadsModal?.();
          return;
        }
        const lbl = btn.querySelector('[data-dl-lbl]');
        if (lbl) lbl.textContent = '1%';
        app.startOfflineDownload?.({
          id: dlKey,
          kind: 'vid',
          title: item.title || 'Credo Vid',
          author_name: item.channel_name || item.author_name || 'Credo Vids',
          body_text: item.description || '',
          media_url: item.video_url,
          thumb_url: makeThumbUrl(item),
        });
      });

      card.querySelector('[data-act="share"]')?.addEventListener('click', async () => {
        const url = item.post_id
          ? `${location.origin}/v/${encodeURIComponent(item.post_id)}`
          : (makeWatchUrl(item) || location.href);
        try {
          if (navigator.share) await navigator.share({ title: item.title || 'Credo Vids', url });
          else {
            await navigator.clipboard?.writeText(url);
            app.toast('Enlace copiado');
          }
        } catch {}
      });
    });

    const cinemaPanel = root.querySelector('#vidsCinemaPanel');
    let visibleIdx = 0;

    const renderCinemaPanel = (idx) => {
      if (!cinemaPanel || !items[idx]) return;
      visibleIdx = idx;
      const it = items[idx];
      const isInternal = Boolean(it.post_id) && !it.is_external;
      const av = isInternal && it.avatar_url
        ? (/^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(it.avatar_url)
            ? `/api/v1/media/proxy?url=${encodeURIComponent(it.avatar_url)}`
            : it.avatar_url)
        : '/icons/credo-192.png?v=88';
      const channelLabel = isInternal && (it.author_name || it.channel_name)
        ? (it.author_name || it.channel_name)
        : 'Credo';
      const cleanDesc = String(it.description || '')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !/suscr[ií]b|youtube\.com|http|ewtn,\s*la\s*red/i.test(l))
        .slice(0, 3)
        .join(' ');
      const countAmen = Number(it.amen_count || 0);
      const countComments = Number(it.comments_count || 0);
      cinemaPanel.innerHTML = `
        <div class="vids-cp-head">
          <img class="vids-cp-av" src="${app.esc(av)}" alt="" width="40" height="40" />
          <div class="vids-cp-author">
            <strong>${app.esc(channelLabel)}</strong>
            <span>${it.is_live ? 'En vivo' : 'Credo Vids'}</span>
          </div>
          ${it.author_id ? `<a href="#/user/${it.author_id}" class="vids-cp-follow">Ver perfil</a>` : ''}
        </div>
        ${it.title ? `<h2 class="vids-cp-title">${app.esc(it.title)}</h2>` : ''}
        ${cleanDesc ? `<p class="vids-cp-desc">${app.esc(cleanDesc)}</p>` : ''}
        <div class="vids-cp-actions">
          <button type="button" class="vids-cp-act" data-cp-act="like">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v18"/><path d="M6.5 9h11"/></svg>
            <span>Amén${countAmen > 0 ? ` · ${countAmen}` : ''}</span>
          </button>
          <button type="button" class="vids-cp-act" data-cp-act="comment">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5z"/></svg>
            <span>${countComments}</span>
          </button>
          <button type="button" class="vids-cp-act" data-cp-act="share" aria-label="Compartir">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7z"/></svg>
          </button>
          <button type="button" class="vids-cp-act" data-cp-act="save" aria-label="Guardar">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
          </button>
        </div>
        <div class="vids-cp-foot">
          <button type="button" class="vids-cp-comment-trigger" data-cp-act="comment">
            <span>Ver o escribir comentarios…</span>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7z"/></svg>
          </button>
        </div>
      `;
      const targetCard = stage.querySelector(`.vid-card[data-idx="${idx}"]`);
      cinemaPanel.querySelectorAll('[data-cp-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          targetCard?.querySelector(`[data-act="${btn.dataset.cpAct}"]`)?.click();
        });
      });
    };

    const stepVid = (delta) => {
      const next = Math.max(0, Math.min(items.length - 1, visibleIdx + delta));
      const card = stage.querySelector(`.vid-card[data-idx="${next}"]`);
      card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    root.querySelector('#vidsPrevBtn')?.addEventListener('click', () => stepVid(-1));
    root.querySelector('#vidsNextBtn')?.addEventListener('click', () => stepVid(1));
    renderCinemaPanel(0);

    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
            renderCinemaPanel(Number(entry.target.dataset.idx) || 0);
          } else if (!entry.isIntersecting && activeCard === entry.target) {
            stopCard(entry.target);
          }
        }
      },
      { root: stage, threshold: [0.35, 0.55] }
    );
    stage.querySelectorAll('.vid-card').forEach((card) => observer.observe(card));

    if (app.hasNativeOffline?.()) {
      window.addEventListener('credo:offline-progress', (ev) => {
        const d = ev.detail || {};
        const btn = stage.querySelector(`[data-dl-key="${CSS.escape(String(d.id || ''))}"]`);
        const lbl = btn?.querySelector('[data-dl-lbl]');
        if (lbl) lbl.textContent = `${Number(d.percent || 0)}%`;
      }, { signal });
      window.addEventListener('credo:offline-changed', (ev) => {
        const d = ev.detail || {};
        const btn = stage.querySelector(`[data-dl-key="${CSS.escape(String(d.id || ''))}"]`);
        if (!btn) return;
        const isOff = app.isItemDownloaded?.(d.id);
        btn.classList.toggle('is-active', Boolean(isOff));
        const lbl = btn.querySelector('[data-dl-lbl]');
        if (lbl) lbl.textContent = isOff ? 'Offline ✓' : 'Descargar';
      }, { signal });
    }
  } catch (err) {
    if (err.name !== 'AbortError') {
      stage.innerHTML = `<div class="vid-card" style="display:grid;place-items:center;padding:24px"><div class="empty-box">${app.esc(err.message)}</div></div>`;
    }
  }

  return {
    cleanup() {
      if (observer) observer.disconnect();
      if (activeCard) stopCard(activeCard);
    },
  };
}
