// views/feed.js — Pantalla 1: Inicio (Feed Curado Oficial estilo Instagram Edge-to-Edge)
// Loaded on demand ONLY when on #/feed. Cleans up IntersectionObserver and aborts fetches on leave.

const supportsLazyMedia = typeof HTMLMediaElement !== 'undefined' && Object.hasOwn(HTMLMediaElement.prototype, 'loading');

const PRAY_HANDS_SVG =
  '<svg class="amen-pray-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18"/><path d="M6.5 9h11"/><path d="m6 4.5 1.5 1.5"/><path d="m18 4.5-1.5 1.5"/></svg>';

const PRAY_BURST_SVG =
  '<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="rgba(10,132,255,0.94)" stroke="rgba(255,255,255,0.92)" stroke-width="2.5"/><path d="M32 16v32M21 26h22" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/></svg>';

const PAPER_PLANE_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="m22 2-7 20-4-9-9-4 20-7z"/></svg>';

export async function mount({ root, app, signal }) {
  const d = app.dict();
  const state = {
    scope: 'global',
    mediaKind: '',
    q: '',
    offset: 0,
    limit: 6,
    hasMore: true,
    loading: false,
    posts: [],
    stories: [],
    liveStations: [],
    searchOpen: false,
  };

  let observer = null;
  let searchTimer = 0;
  let tapTimer = 0;
  let lastTap = { id: 0, time: 0 };

  const igSkeletonHTML = (count = 2) => Array.from({ length: count }, () => `
    <div class="ig-post">
      <div class="ig-post-head">
        <div class="skeleton" style="width:40px;height:40px;border-radius:50%;flex-shrink:0"></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:6px">
          <div class="skeleton" style="height:13px;width:44%;border-radius:7px"></div>
          <div class="skeleton" style="height:10px;width:28%;border-radius:6px"></div>
        </div>
      </div>
      <div class="ig-media"><div class="skeleton" style="width:100%;height:100%;border-radius:0"></div></div>
    </div>
  `).join('');

  root.innerHTML = `
    <header class="feed-topbar">
      <div style="display:flex;align-items:center;gap:8px">
        <img class="brand-logo" src="/icons/credo-192.png?v=88" alt="Credo" width="30" height="30" />
        <h1 class="t-large-title" style="font-size:1.46rem;line-height:1.05;letter-spacing:-0.03em;margin:0">${app.esc(d.appName)}</h1>
      </div>
      <div class="page-head-actions">
        <button type="button" class="credo-one-trigger" id="feedCredoOneBtn" hidden aria-label="Abrir Familia Credo One">
          <span class="co-jewel-glyph" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none"><path d="M12 2.5L14.6 9.4L21.5 12L14.6 14.6L12 21.5L9.4 14.6L2.5 12L9.4 9.4L12 2.5Z" fill="currentColor"/><circle cx="12" cy="12" r="2.1" fill="#FFFFFF"/></svg>
          </span>
          <span>Credo One</span>
        </button>
        <a href="#/explore" class="icon-btn-44" id="feedSearchToggle" aria-label="${app.esc(d.nav.explore || 'Explorar')}">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
        </a>
        <button type="button" class="icon-btn-44" id="feedPublishBtn" aria-label="${app.esc(d.feed.publishBtn)}" ${app.user?.can_publish ? '' : 'hidden'}>
          <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/></svg>
        </button>
      </div>
    </header>

    <div class="feed-desktop-grid">
      <div class="feed-main-col">
        <section class="feed-stories-card" aria-label="${app.esc(d.feed.storiesTitle)}">
          <div class="stories-strip" id="storiesStrip">
            <div class="skeleton" style="width:66px;height:66px;border-radius:50%;flex-shrink:0"></div>
            <div class="skeleton" style="width:66px;height:66px;border-radius:50%;flex-shrink:0"></div>
            <div class="skeleton" style="width:66px;height:66px;border-radius:50%;flex-shrink:0"></div>
            <div class="skeleton" style="width:66px;height:66px;border-radius:50%;flex-shrink:0"></div>
          </div>
        </section>
        <hr class="stories-divider" />
        <div id="feedPlatTopSlot"></div>

        <div class="feed-list" id="feedList" aria-live="polite">
          ${igSkeletonHTML(2)}
        </div>
        <div id="feedSentinel" style="height:40px;display:grid;place-items:center;color:var(--label-3);font-size:0.8rem;margin-top:4px;"></div>
      </div>

      <aside class="feed-context-rail" id="feedContextRail" aria-label="Resumen diario y comunidad">
        <div class="feed-ctx-card" id="feedCtxGospel">
          <div class="feed-ctx-head">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
            <strong>Evangelio del Día</strong>
          </div>
          <div class="skeleton" style="height:54px;border-radius:12px"></div>
        </div>
        <div class="feed-ctx-card" id="feedCtxLive">
          <div class="feed-ctx-head">
            <span class="live-dot" aria-hidden="true"></span>
            <strong>Radio en Vivo</strong>
          </div>
          <div class="skeleton" style="height:48px;border-radius:12px"></div>
        </div>
        <div class="feed-ctx-card" id="feedCtxAccounts">
          <div class="feed-ctx-head">
            <strong>Cuentas destacadas</strong>
            <a href="#/explore" class="feed-ctx-link">Ver todas</a>
          </div>
          <div class="skeleton" style="height:126px;border-radius:12px"></div>
        </div>
      </aside>
    </div>
  `;

  const storiesCard = root.querySelector('.feed-stories-card');
  const storiesStrip = root.querySelector('#storiesStrip');
  const feedPlatTopSlot = root.querySelector('#feedPlatTopSlot');
  const feedList = root.querySelector('#feedList');
  const sentinel = root.querySelector('#feedSentinel');

  const renderPlatformTopAds = () => {
    const ads = Array.isArray(app.platformAds) ? app.platformAds : [];
    const topAds = ads.filter((a) => a.format === 'sticky_top' || a.format === 'section_gospel');
    if (!feedPlatTopSlot) return;
    if (topAds.length === 0) {
      feedPlatTopSlot.innerHTML = '';
      return;
    }
    feedPlatTopSlot.innerHTML = topAds
      .map((ad) => {
        const safeCta = app.safeUrl(ad.cta_url, { allowHash: true, allowRelative: false });
        return `
        <aside class="credo-plat-banner" data-plat-banner="${ad.id}" style="margin:8px 12px">
          <div class="credo-plat-banner-left">
            ${ad.media_url ? `<img class="credo-plat-banner-img" src="${app.esc(ad.media_url)}" alt="" loading="lazy" />` : ''}
            <div style="min-width:0">
              <div style="font-size:0.66rem;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#D4AF37">
                ${ad.format === 'section_gospel' ? 'Patrocinador del Evangelio' : 'Anuncio Oficial'}
              </div>
              <strong style="display:block;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${app.esc(ad.title)}</strong>
              ${ad.body ? `<span style="display:block;font-size:0.74rem;opacity:0.78;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${app.esc(ad.body)}</span>` : ''}
            </div>
          </div>
          ${safeCta ? `<a href="${app.esc(safeCta)}" target="_blank" rel="noopener noreferrer" class="credo-plat-banner-cta" data-plat-banner-click="${ad.id}">${app.esc(ad.cta_text || 'Ver más')} ↗</a>` : ''}
        </aside>
      `;
      })
      .join('');
    topAds.forEach((ad) => app.trackPlatformAd?.(ad.id, 'impression'));
    feedPlatTopSlot.querySelectorAll('[data-plat-banner-click]').forEach((a) => {
      a.addEventListener('click', () => app.trackPlatformAd?.(a.dataset.platBannerClick, 'click'));
    });
  };
  renderPlatformTopAds();
  window.addEventListener('credo:platform-ads-ready', renderPlatformTopAds, { signal });

  const feedCoBtn = root.querySelector('#feedCredoOneBtn');
  app.syncCredoOneButton(feedCoBtn, app.user);
  feedCoBtn?.addEventListener('click', () => {
    app.openCredoOne();
  });
  root.querySelector('#feedPublishBtn')?.addEventListener('click', () => {
    if (!app.user?.can_publish) return;
    app.openComposer();
  });

  function proxyImg(url) {
    if (!url) return '';
    if (/^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(url)) {
      return `/api/v1/media/proxy?url=${encodeURIComponent(url)}`;
    }
    return url;
  }

  function renderStories() {
    const parts = [];
    // Instagram-style Video Stories & Official Clergy Highlights (ZERO audio radio stations)
    state.stories.forEach((st, idx) => {
      const name = st.author?.title_prefix
        ? `${st.author.title_prefix} ${st.author.full_name}`
        : (st.author?.full_name || 'Credo Video');
      const shortName = name.length > 14 ? name.split(' ').slice(0, 2).join(' ') : name;
      const isVid = Boolean(st.is_video || st.youtube_id || st.video_url);
      const isSeen = st.id != null && app.isStorySeen(st.id);
      const thumb = proxyImg(st.image_url || st.author?.avatar_url || '');

      parts.push(`
        <button type="button" class="story-item stagger-in" style="--stagger-i:${Math.min(idx, 5)}" data-story-idx="${idx}">
          <span class="story-ring${isVid ? ' is-video' : ''}${isSeen ? ' is-seen' : ''}">
            <span class="story-ring-inner" style="background:${app.esc(app.safeCssColor(st.author?.avatar_color, '#0F1E36'))}">
              ${thumb
                ? `<img src="${app.esc(thumb)}" alt="${app.esc(name)}" loading="lazy" width="62" height="62" />`
                : `<span style="color:#fff;font-weight:800">${app.initials(st.author?.full_name || name)}</span>`}
            </span>
            ${isVid ? '<span class="story-vid-badge" aria-hidden="true">▶</span>' : ''}
          </span>
          <span class="story-name"><span>${app.esc(shortName)}</span></span>
        </button>
      `);
    });

    storiesStrip.innerHTML = parts.join('');
    if (storiesCard) storiesCard.hidden = parts.length === 0;
    storiesStrip.onclick = (e) => {
      const stBtn = e.target.closest('[data-story-idx]');
      if (stBtn) {
        app.openStoryViewer(state.stories, Number(stBtn.dataset.storyIdx));
      }
    };
  }

  window.addEventListener('credo:stories-seen', renderStories, { signal });

  window.addEventListener('credo:post-deleted', (ev) => {
    const id = Number(ev.detail?.id);
    if (!id) return;
    state.posts = state.posts.filter((p) => Number(p.id) !== id);
    state.offset = state.posts.length;
  }, { signal });

  window.addEventListener('credo:post-updated', (ev) => {
    const updated = ev.detail?.post;
    if (!updated) return;
    const idx = state.posts.findIndex((p) => Number(p.id) === Number(updated.id));
    if (idx === -1) return;
    state.posts[idx] = { ...state.posts[idx], ...updated };
    const card = feedList.querySelector(`.ig-post[data-post-id="${Number(updated.id)}"]`);
    if (card) {
      const tmp = document.createElement('div');
      tmp.innerHTML = postCardHTML(state.posts[idx], Math.min(idx, 1)).trim();
      const fresh = tmp.firstElementChild;
      if (fresh) {
        fresh.classList.remove('stagger-in');
        card.replaceWith(fresh);
        app.springs?.springMorphPanel(fresh, { yOffset: 6 });
      }
    }
  }, { signal });

  window.addEventListener('credo:stories-changed', () => {
    app.api('/api/v1/stories', { signal, noCache: true })
      .then((val) => {
        if (signal.aborted || !val) return;
        state.stories = val.stories || [];
        renderStories();
      })
      .catch(() => {});
  }, { signal });

  function triggerButtonDopamine(reactBtn) {
    if (!reactBtn) return;
    app.springs?.springPopElement(reactBtn, 1.24);
    reactBtn.classList.remove('is-dopamine');
    void reactBtn.offsetWidth;
    reactBtn.classList.add('is-dopamine');
    clearTimeout(reactBtn._dopamineTimer);
    reactBtn._dopamineTimer = setTimeout(() => {
      reactBtn.classList.remove('is-dopamine');
    }, 580);
  }

  async function toggleAmen(postId, reactBtn, { onlyAdd = false } = {}) {
    if (!app.user) {
      app.openAuthModal();
      return;
    }
    const already = Boolean(reactBtn?.classList.contains('is-active'));
    if (onlyAdd && already) {
      triggerButtonDopamine(reactBtn);
      return;
    }

    // Optimistic 0ms Instagram-grade state flip
    const nextActive = !already;
    const cntEl = reactBtn?.querySelector(`[data-amen-count="${postId}"]`);
    const prevCount = Number(cntEl?.textContent || 0);
    const optimisticCount = Math.max(0, prevCount + (nextActive ? 1 : -1));
    if (reactBtn) {
      reactBtn.classList.toggle('is-active', nextActive);
      reactBtn.setAttribute('aria-pressed', String(nextActive));
      if (cntEl) cntEl.textContent = String(optimisticCount);
    }
    triggerButtonDopamine(reactBtn);

    try {
      const res = await app.api(`/api/v1/posts/${postId}/react`, {
        method: 'POST',
        body: { reaction_type: 'amen' },
      });
      const active = (res.my_reactions || []).includes('amen');
      const serverCount = res.reactions?.amen ?? optimisticCount;
      if (reactBtn) {
        reactBtn.classList.toggle('is-active', active);
        reactBtn.setAttribute('aria-pressed', String(active));
        if (cntEl) cntEl.textContent = String(serverCount);
      }
      const pObj = state.posts.find((x) => x.id === postId);
      if (pObj) {
        pObj.my_reactions = res.my_reactions || [];
        pObj.reactions = { ...(pObj.reactions || {}), amen: serverCount };
      }
    } catch (err) {
      if (reactBtn) {
        reactBtn.classList.toggle('is-active', already);
        reactBtn.setAttribute('aria-pressed', String(already));
        if (cntEl) cntEl.textContent = String(prevCount);
      }
      app.toast(err.message);
    }
  }

  function updateCardCommentsUI(postId, count) {
    const pObj = state.posts.find((x) => x.id === postId);
    if (pObj) pObj.comments_count = count;
    const cntSpan = feedList.querySelector(`[data-comment-count="${postId}"]`);
    if (cntSpan) cntSpan.textContent = String(count);
    const teaser = feedList.querySelector(`[data-comments-teaser="${postId}"]`);
    if (teaser) {
      teaser.hidden = count <= 0;
      teaser.textContent = count === 1 ? 'Ver 1 comentario' : `Ver los ${count} comentarios`;
    }
  }

  function postCardHTML(p, globalIndex) {
    const author = p.author || {};
    const unitName = p.channel_name || '';
    const hasNativeVid = Boolean(p.video_url);
    const isYoutubeVideo = !hasNativeVid && p.media_kind === 'video' && p.youtube_id;
    const isAmen = (p.my_reactions || []).includes('amen');
    const isSaved = Boolean(p.is_saved);
    const deferClass = globalIndex >= 2 ? ' deferred-card' : '';
    const staggerAttr = globalIndex < 5 ? ` style="--stagger-i:${globalIndex + 1}"` : '';
    const staggerClass = globalIndex < 5 ? ' stagger-in' : '';
    // optimize-image-priority: fetchpriority="high" ONLY on index 0 LCP image, NEVER combined with loading="lazy"
    const imgAttrs = globalIndex === 0 ? 'fetchpriority="high" decoding="async"' : 'loading="lazy" decoding="async"';
    const avUrl = proxyImg(author.avatar_url);
    const mediaSrc = proxyImg(p.image_url);
    const authorDisplay = `${author.title_prefix ? `${author.title_prefix} ` : ''}${author.full_name || 'Credo'}`;

    const cleanBody = String(p.content || '')
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    const isLongBody = cleanBody.length > 112;
    const shortBody = isLongBody ? cleanBody.slice(0, 110).trimEnd() : cleanBody;

    let mediaBlock = '';
    if (hasNativeVid) {
      if (globalIndex === 0) {
        const posterAttr = mediaSrc ? ` poster="${app.esc(mediaSrc)}"` : '';
        mediaBlock = `
          <div class="ig-media">
            <video class="ig-media-photo" width="640" height="640" controls playsinline preload="metadata"${posterAttr} src="${app.esc(p.video_url)}"></video>
            ${p.video_duration ? `<span class="video-duration-pill">${app.esc(p.video_duration)}</span>` : ''}
          </div>
        `;
      } else if (supportsLazyMedia) {
        const posterAttr = mediaSrc ? ` poster="${app.esc(mediaSrc)}"` : '';
        mediaBlock = `
          <div class="ig-media">
            <video class="ig-media-photo" width="640" height="640" controls playsinline loading="lazy" preload="metadata"${posterAttr} src="${app.esc(p.video_url)}"></video>
            ${p.video_duration ? `<span class="video-duration-pill">${app.esc(p.video_duration)}</span>` : ''}
          </div>
        `;
      } else {
        const dataPosterAttr = mediaSrc ? ` data-poster="${app.esc(mediaSrc)}"` : '';
        mediaBlock = `
          <div class="ig-media">
            <video class="ig-media-photo" width="640" height="640" controls playsinline loading="lazy" preload="none" data-preload="metadata"${dataPosterAttr} data-src="${app.esc(p.video_url)}"></video>
            ${p.video_duration ? `<span class="video-duration-pill">${app.esc(p.video_duration)}</span>` : ''}
          </div>
        `;
      }
    } else if (isYoutubeVideo) {
      mediaBlock = `
        <div class="ig-media" data-video-box="${p.id}" data-yt="${app.esc(p.youtube_id)}" data-yt-title="${app.esc(p.title || authorDisplay)}" data-yt-artist="${app.esc(unitName || authorDisplay)}" data-yt-thumb="${app.esc(mediaSrc)}">
          <img class="ig-media-photo" src="${app.esc(mediaSrc)}" alt="${app.esc(p.title || d.feed.officialChannel)}" ${imgAttrs} width="640" height="640" />
          ${p.video_duration ? `<span class="video-duration-pill">${app.esc(p.video_duration)}</span>` : ''}
          <button type="button" class="video-play-overlay" data-play-video="${p.id}" aria-label="${app.esc(d.feed.watchInline)}">
            <span class="video-play-circle">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" style="margin-left:2px"><path d="M8 5v14l11-7z"/></svg>
            </span>
          </button>
        </div>
      `;
    } else if (mediaSrc) {
      mediaBlock = `
        <div class="ig-media" data-dbltap="${p.id}" style="cursor:pointer">
          <img class="ig-media-photo" src="${app.esc(mediaSrc)}" alt="${app.esc(p.title || author.full_name)}" ${imgAttrs} width="640" height="640" />
          <span class="ig-heart-burst" aria-hidden="true">${PRAY_BURST_SVG}</span>
        </div>
      `;
    } else {
      mediaBlock = `
        <div class="ig-quote-canvas" data-dbltap="${p.id}" style="cursor:pointer;position:relative">
          “${app.esc(cleanBody.slice(0, 220))}${cleanBody.length > 220 ? '…' : ''}”
          <span class="ig-heart-burst" aria-hidden="true">${PRAY_BURST_SVG}</span>
        </div>
      `;
    }

    const safePostSourceUrl = app.safeUrl(p.source_url, { allowHash: false, allowRelative: false });
    const sourcePillHtml = unitName
      ? (safePostSourceUrl
          ? `<a href="${app.esc(safePostSourceUrl)}" target="_blank" rel="noopener noreferrer" class="source-pill-box">${app.esc(unitName)}<span class="source-pill-arrow" aria-hidden="true">↗</span></a>`
          : `<span class="source-pill-box">${app.esc(unitName)}</span>`)
      : '';

    const commentsCount = Number(p.comments_count || 0);
    const isPlatformAd = Boolean(p.is_platform_ad && p.platform_ad_id);
    const isSponsored = isPlatformAd || Boolean(p.is_sponsored && p.campaign_id);
    const isEntSponsor = isSponsored && (p.org_badge_type === 'enterprise_gold' || isPlatformAd);
    const safeCtaUrl = app.safeUrl(p.cta_url, { allowHash: true, allowRelative: false });
    const sponsorCtaHtml = isPlatformAd
      ? (safeCtaUrl
          ? `<a href="${app.esc(safeCtaUrl)}" target="_blank" rel="noopener noreferrer" class="ig-sponsored-cta-bar ig-sponsored-cta-bar--gold" data-plat-ad-cta="${p.platform_ad_id}"><span>${app.esc(p.cta_label || 'Más información')}</span><span>↗</span></a>`
          : '')
      : isSponsored
        ? (p.cta_type === 'lead_form'
            ? `<button type="button" class="ig-sponsored-cta-bar${isEntSponsor ? ' ig-sponsored-cta-bar--gold' : ''}" data-camp-cta="${p.campaign_id}" data-camp-lead="1"><span>✦ ${app.esc(p.cta_label || 'Solicitar Información')}</span><span>Abrir formulario ↗</span></button>`
            : `<a href="${app.esc(safeCtaUrl || '#/explore')}" target="_blank" rel="noopener noreferrer" class="ig-sponsored-cta-bar${isEntSponsor ? ' ig-sponsored-cta-bar--gold' : ''}" data-camp-cta="${p.campaign_id}"><span>${app.esc(p.cta_label || 'Más información')}</span><span>↗</span></a>`)
        : '';

    const safeAuthorBg = app.safeCssColor(author.avatar_color, '#0F1E36');
    return `
      <article class="ig-post${deferClass}${staggerClass}"${staggerAttr} data-post-id="${p.id}"${isPlatformAd ? ` data-platform-ad="${p.platform_ad_id}"` : isSponsored ? ` data-sponsored-campaign="${p.campaign_id}"` : ''}>
        <header class="ig-post-head">
          <a href="${isPlatformAd ? '#/feed' : `#/user/${author.id}`}" class="avatar${isEntSponsor ? ' ig-avatar-square' : ''}" data-zoomable data-zoom-name="${app.esc(authorDisplay)}" data-zoom-src="${app.esc(avUrl)}" data-zoom-bg="${app.esc(safeAuthorBg)}" style="--av-bg:${app.esc(safeAuthorBg)}" aria-label="${app.esc(author.full_name)}">
            ${avUrl ? `<img src="${app.esc(avUrl)}" alt="" loading="lazy" />` : app.initials(author.full_name)}
          </a>
          <div class="post-author-info">
            <div class="post-author-row">
              <a href="${isPlatformAd ? '#/feed' : `#/user/${author.id}`}" class="post-author-name">${app.esc(authorDisplay)}</a>
              ${author.is_ceo ? '<span class="rank-tag" title="Dirección Administrativa">DA</span>' : ''}
              ${app.renderCtoInsignia(author)}
              ${app.renderPlanInsignia(author)}
              ${isPlatformAd ? '<span class="co-badge-gold" style="padding:1px 7px;font-size:0.64rem">✦ Oficial</span>' : isEntSponsor ? '<span class="co-badge-gold" style="padding:1px 7px;font-size:0.64rem">✦ Enterprise</span>' : ''}
            </div>
            <div class="post-meta-line">
              ${isPlatformAd
                ? `<span class="ig-sponsored-pill ig-sponsored-pill--gold">Destacado · Plataforma Credo</span>`
                : isSponsored
                  ? `<span class="ig-sponsored-pill${isEntSponsor ? ' ig-sponsored-pill--gold' : ''}">Patrocinado</span>`
                  : `${sourcePillHtml}<span>${app.relTime(p.created_at)}</span>`}
            </div>
          </div>
          ${isSponsored ? '' : `
          <button type="button" class="post-more-btn" data-post-more="${p.id}" aria-label="Opciones de la publicación" aria-haspopup="menu">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>
          </button>`}
        </header>

        ${mediaBlock}
        ${sponsorCtaHtml}

        ${isSponsored ? '' : `
        <footer class="ig-actions">
          <div class="post-act-group">
            <button type="button" class="act-btn${isAmen ? ' is-active' : ''}" data-react-post="${p.id}" aria-pressed="${isAmen}">
              <span class="amen-emoji" aria-hidden="true" style="display:inline-flex;align-items:center">${PRAY_HANDS_SVG}</span>
              <span>${app.esc(d.feed.amen)}</span>
              <strong class="amen-count" data-amen-count="${p.id}">${p.reactions?.amen || 0}</strong>
            </button>
            <button type="button" class="act-btn" data-comment-post="${p.id}" aria-label="${app.esc(d.feed.comment)}">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              <span data-comment-count="${p.id}">${commentsCount}</span>
            </button>
          </div>
          <div class="post-act-group">
            ${(p.title || cleanBody) ? `
              <button type="button" class="act-btn" data-speak-post="${p.id}" aria-label="Escuchar publicación" title="Escuchar lectura en voz alta">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
              </button>` : ''}
            <button type="button" class="act-btn${isSaved ? ' is-active' : ''}" data-save-post="${p.id}" aria-pressed="${isSaved}" aria-label="${app.esc(d.feed.save)}">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="${isSaved ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            </button>
            <button type="button" class="act-btn" data-share-post="${p.id}" aria-label="${app.esc(d.feed.share)}">
              ${PAPER_PLANE_SVG}
            </button>
          </div>
        </footer>`}

        <div class="ig-caption">
          ${p.title ? `<h2 class="post-title" data-open-post="${p.id}" style="cursor:pointer">${app.esc(p.title)}</h2>` : ''}
          ${cleanBody ? `<p class="post-excerpt" data-excerpt-post="${p.id}">${app.esc(shortBody)}${isLongBody ? `<button type="button" class="post-more-inline" data-expand-post="${p.id}">… más</button>` : ''}</p>` : ''}
          ${p.scripture_ref ? `<span class="post-scripture-pill">📖 ${app.esc(p.scripture_ref)}</span>` : ''}
          ${isSponsored ? '' : `<button type="button" class="post-comments-teaser" data-comment-post="${p.id}" data-comments-teaser="${p.id}" ${commentsCount > 0 ? '' : 'hidden'}>${commentsCount === 1 ? 'Ver 1 comentario' : `Ver los ${commentsCount} comentarios`}</button>`}
        </div>
      </article>
    `;
  }

  async function loadPage(reset = false) {
    if (state.loading || (!state.hasMore && !reset)) return;
    state.loading = true;

    const qs = new URLSearchParams({
      scope: state.scope,
      limit: String(state.limit),
      offset: String(reset ? 0 : state.offset),
    });
    if (state.mediaKind) qs.set('media_kind', state.mediaKind);
    if (state.q) qs.set('q', state.q);
    const url = `/api/v1/posts?${qs}`;

    const paintBatch = (batch, isReset) => {
      if (isReset) {
        state.offset = 0;
        state.posts = [];
        feedList.innerHTML = '';
      }
      if (batch.length === 0 && state.posts.length === 0) {
        feedList.innerHTML = `<div class="empty-box" style="margin:20px">${app.esc(d.feed.emptyFeed)}</div>`;
      } else {
        const startIdx = state.posts.length;
        state.posts.push(...batch);
        app.registerPosts?.(batch);
        let html = '';
        batch.forEach((p, i) => {
          html += postCardHTML(p, startIdx + i);
        });
        feedList.insertAdjacentHTML('beforeend', html);
      }
      state.offset = state.posts.length;
      state.hasMore = batch.length >= state.limit;
      sentinel.textContent = state.hasMore ? '' : (state.posts.length > 0 ? d.feed.endOfFeed : '');
    };

    let paintedFromCache = false;
    let cachedSig = '';
    if (reset) {
      const cached = app.getCached(url);
      if (cached && Array.isArray(cached.posts) && cached.posts.length > 0) {
        paintedFromCache = true;
        cachedSig = cached.posts.map((p) => `${p.id}:${p.comments_count || 0}:${p.reactions?.amen || 0}`).join('|');
        paintBatch(cached.posts, true);
      } else {
        state.offset = 0;
        state.hasMore = true;
        state.posts = [];
        feedList.innerHTML = igSkeletonHTML(2);
        sentinel.textContent = d.feed.loadMore;
      }
    } else {
      sentinel.textContent = d.feed.loadMore;
    }

    // If cache is still fresh (<25s), skip redundant network call completely!
    if (paintedFromCache && app._isFresh(url, 25_000)) {
      state.loading = false;
      return;
    }

    try {
      const data = await app.api(url, { signal, noCache: paintedFromCache });
      if (signal.aborted) return;
      const batch = data.posts || [];
      if (paintedFromCache) {
        const freshSig = batch.map((p) => `${p.id}:${p.comments_count || 0}:${p.reactions?.amen || 0}`).join('|');
        if (freshSig !== cachedSig && state.offset <= state.limit) {
          paintBatch(batch, true);
        }
      } else {
        paintBatch(batch, reset);
      }
    } catch (err) {
      if (err.name !== 'AbortError' && !paintedFromCache) {
        sentinel.textContent = '';
        if (state.posts.length === 0) {
          feedList.innerHTML = `<div class="empty-box" style="margin:20px">${app.esc(err.message)}</div>`;
        }
      }
    } finally {
      state.loading = false;
    }
  }

  feedList.addEventListener('click', async (e) => {
    const expandBtn = e.target.closest('[data-expand-post]');
    if (expandBtn) {
      const pid = Number(expandBtn.dataset.expandPost);
      const pObj = state.posts.find((x) => x.id === pid);
      const exEl = feedList.querySelector(`[data-excerpt-post="${pid}"]`);
      if (exEl && pObj) {
        const full = String(pObj.content || '')
          .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '')
          .trim();
        exEl.textContent = full;
        exEl.classList.add('is-expanded');
        app.springs?.springMorphPanel(exEl, { yOffset: 6 });
      }
      return;
    }

    const commentBtn = e.target.closest('[data-comment-post]');
    if (commentBtn) {
      const pid = Number(commentBtn.dataset.commentPost);
      const post = state.posts.find((p) => p.id === pid) || { id: pid };
      app.openCommentsModal(post, {
        onCountChange: (n) => updateCardCommentsUI(pid, n),
      });
      return;
    }

    const plusBtn = e.target.closest('[data-open-plus]');
    if (plusBtn) {
      location.hash = '#/profile';
      return;
    }

    const playVid = e.target.closest('[data-play-video]');
    if (playVid) {
      const box = playVid.closest('[data-video-box]');
      const yt = box?.dataset.yt;
      if (!yt) return;
      box.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt)}?autoplay=1&rel=0&modestbranding=1" title="Video oficial de Credo" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
      window.__CREDO_AUDIO__?.notifyExternalMedia?.({
        title: box.dataset.ytTitle || 'Video en Credo',
        artist: box.dataset.ytArtist || 'Credo Católica',
        coverUrl: box.dataset.ytThumb || '/icons/credo-192.png?v=88',
        playing: true,
      });
      return;
    }

    const reactBtn = e.target.closest('[data-react-post]');
    if (reactBtn) {
      await toggleAmen(Number(reactBtn.dataset.reactPost), reactBtn);
      return;
    }

    const dblEl = e.target.closest('[data-dbltap]');
    if (dblEl) {
      const postId = Number(dblEl.dataset.dbltap);
      const now = Date.now();
      if (lastTap.id === postId && now - lastTap.time < 280) {
        clearTimeout(tapTimer);
        lastTap = { id: 0, time: 0 };
        const burst = dblEl.querySelector('.ig-heart-burst');
        if (burst) {
          burst.classList.remove('is-burst');
          void burst.offsetWidth;
          burst.classList.add('is-burst');
        }
        const card = dblEl.closest('.ig-post');
        const btn = card?.querySelector(`[data-react-post="${postId}"]`);
        await toggleAmen(postId, btn, { onlyAdd: true });
      } else {
        lastTap = { id: postId, time: now };
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => {
          const post = state.posts.find((p) => p.id === postId);
          if (post) openPostDetailModal(post, app, d, (n) => updateCardCommentsUI(postId, n));
        }, 250);
      }
      return;
    }

    const saveBtn = e.target.closest('[data-save-post]');
    if (saveBtn) {
      const postId = Number(saveBtn.dataset.savePost);
      if (!app.user) {
        app.openAuthModal();
        return;
      }
      const prevSaved = saveBtn.classList.contains('is-active');
      const nextSaved = !prevSaved;
      saveBtn.classList.toggle('is-active', nextSaved);
      saveBtn.setAttribute('aria-pressed', String(nextSaved));
      saveBtn.querySelector('svg')?.setAttribute('fill', nextSaved ? 'currentColor' : 'none');
      app.springs?.springPopElement(saveBtn, 1.26);
      try {
        const res = await app.api(`/api/v1/posts/${postId}/save`, { method: 'POST' });
        const saved = Boolean(res.saved);
        saveBtn.classList.toggle('is-active', saved);
        saveBtn.setAttribute('aria-pressed', String(saved));
        saveBtn.querySelector('svg')?.setAttribute('fill', saved ? 'currentColor' : 'none');
        app.toast(saved ? d.feed.saved : d.feed.save);
      } catch (err) {
        saveBtn.classList.toggle('is-active', prevSaved);
        saveBtn.setAttribute('aria-pressed', String(prevSaved));
        saveBtn.querySelector('svg')?.setAttribute('fill', prevSaved ? 'currentColor' : 'none');
        app.toast(err.message);
      }
      return;
    }

    const speakBtn = e.target.closest('[data-speak-post]');
    if (speakBtn) {
      app.springs?.springPopElement(speakBtn, 1.15);
      const pid = speakBtn.dataset.speakPost;
      if (!('speechSynthesis' in window)) {
        app.toast('Lectura en voz alta no disponible en este navegador');
        return;
      }
      const wasActive = speakBtn.classList.contains('is-active');
      try { window.speechSynthesis.cancel(); } catch {}
      feedList.querySelectorAll('[data-speak-post].is-active').forEach((b) => b.classList.remove('is-active'));
      if (wasActive) return;

      const post = state.posts.find((x) => String(x.id) === String(pid));
      const spokenText = `${post?.title ? `${post.title}. ` : ''}${post?.content || ''}`.trim();
      if (!spokenText) return;
      try { document.getElementById('credoLiveAudio')?.pause(); } catch {}
      const utt = new SpeechSynthesisUtterance(spokenText.slice(0, 3500));
      const voices = window.speechSynthesis.getVoices?.() || [];
      const esVoice = voices.find((v) => /^es-(DO|MX|ES|419|US)/i.test(v.lang)) || voices.find((v) => /^es/i.test(v.lang));
      if (esVoice) utt.voice = esVoice;
      utt.lang = esVoice?.lang || 'es-DO';
      utt.rate = 0.96;
      speakBtn.classList.add('is-active');
      const done = () => speakBtn.classList.remove('is-active');
      utt.onend = done;
      utt.onerror = done;
      window.speechSynthesis.speak(utt);
      return;
    }

    const shareBtn = e.target.closest('[data-share-post]');
    if (shareBtn) {
      app.springs?.springPopElement(shareBtn, 1.18);
      const pid = shareBtn.dataset.sharePost;
      const post = state.posts.find((x) => String(x.id) === String(pid));
      const url = `${location.origin}/p/${encodeURIComponent(pid)}`;
      try {
        if (navigator.share) await navigator.share({ title: post?.title || 'Credo', url });
        else await navigator.clipboard.writeText(url);
        app.toast('Enlace copiado');
      } catch {}
      return;
    }

    const platCta = e.target.closest('[data-plat-ad-cta]');
    if (platCta) {
      app.trackPlatformAd?.(Number(platCta.dataset.platAdCta), 'click');
      return;
    }

    const campCta = e.target.closest('[data-camp-cta]');
    if (campCta) {
      const cid = Number(campCta.dataset.campCta);
      if (cid) {
        fetch(`/api/campaigns/${cid}/click`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(app.token ? { Authorization: `Bearer ${app.token}` } : {}),
            'X-Credo-Device': app.getDeviceKey(),
          },
          body: JSON.stringify({ session_key: app.getDeviceKey() }),
          keepalive: true,
        }).catch(() => {});
      }
      if (campCta.dataset.campLead === '1') {
        e.preventDefault();
        const post = state.posts.find((x) => Number(x.campaign_id) === cid);
        const dlg = app.openModal(
          post?.title || 'Solicitar Información',
          `
          <form id="nativeCampLeadForm" style="display:flex;flex-direction:column;gap:12px">
            <p class="t-footnote" style="margin:0">Completa tus datos y el equipo de <strong>${app.esc(post?.author?.full_name || 'la institución')}</strong> se pondrá en contacto contigo.</p>
            <div class="field"><label for="nlName">Nombre completo *</label><input id="nlName" name="full_name" required value="${app.esc(app.user?.full_name || '')}" /></div>
            <div class="field"><label for="nlEmail">Correo electrónico</label><input id="nlEmail" name="email" type="email" value="${app.esc(app.user?.email || '')}" /></div>
            <div class="field"><label for="nlPhone">Teléfono de contacto</label><input id="nlPhone" name="phone" type="tel" placeholder="+1 (809) 000-0000" /></div>
            <div class="field"><label for="nlNotes">Consulta</label><textarea id="nlNotes" name="notes" rows="2" placeholder="¿En qué te podemos ayudar?"></textarea></div>
            <button type="submit" class="btn btn-gold btn-block">Enviar solicitud</button>
          </form>
          `
        );
        dlg.querySelector('#nativeCampLeadForm')?.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            const fd = new FormData(ev.currentTarget);
            await app.api(`/api/campaigns/${cid}/lead`, {
              method: 'POST',
              body: Object.fromEntries(fd.entries()),
            });
            app.closeModal();
            app.toast('Solicitud enviada correctamente');
          } catch (err) {
            app.toast(err.message);
          }
        });
      }
      return;
    }

    const openEl = e.target.closest('[data-open-post]');
    if (openEl) {
      const pid = Number(openEl.dataset.openPost);
      const post = state.posts.find((p) => p.id === pid);
      if (post) openPostDetailModal(post, app, d, (n) => updateCardCommentsUI(pid, n));
    }
  });

  // Sponsored campaign & platform ad impression telemetry (fires once when >= 50% visible)
  const trackedImpressions = new Set();
  const trackedPlatAds = new Set();
  const impObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const platId = Number(en.target.dataset.platformAd);
        if (platId && !trackedPlatAds.has(platId)) {
          trackedPlatAds.add(platId);
          impObserver.unobserve(en.target);
          app.trackPlatformAd?.(platId, 'impression');
          return;
        }
        const cid = Number(en.target.dataset.sponsoredCampaign);
        if (!cid || trackedImpressions.has(cid)) return;
        trackedImpressions.add(cid);
        impObserver.unobserve(en.target);
        fetch(`/api/campaigns/${cid}/impression`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(app.token ? { Authorization: `Bearer ${app.token}` } : {}),
            'X-Credo-Device': app.getDeviceKey(),
          },
          body: JSON.stringify({ session_key: app.getDeviceKey() }),
          keepalive: true,
        }).catch(() => {});
      });
    },
    { threshold: 0.5 }
  );
  const lazyMediaObserver = !supportsLazyMedia
    ? new IntersectionObserver(
        (entries, obs) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const media = entry.target;
            if (media.dataset.poster) {
              media.poster = media.dataset.poster;
              delete media.dataset.poster;
            }
            if (media.dataset.preload) {
              media.preload = media.dataset.preload;
              delete media.dataset.preload;
            }
            if (media.dataset.src) {
              media.src = media.dataset.src;
              delete media.dataset.src;
            }
            media.load();
            obs.unobserve(media);
          }
        },
        { rootMargin: '250px 0px' }
      )
    : null;

  const observeNewCards = () => {
    feedList.querySelectorAll('[data-sponsored-campaign]').forEach((el) => {
      const cid = Number(el.dataset.sponsoredCampaign);
      if (cid && !trackedImpressions.has(cid)) impObserver.observe(el);
    });
    feedList.querySelectorAll('[data-platform-ad]').forEach((el) => {
      const pid = Number(el.dataset.platformAd);
      if (pid && !trackedPlatAds.has(pid)) impObserver.observe(el);
    });
    if (lazyMediaObserver) {
      feedList.querySelectorAll('video[loading="lazy"][data-src]').forEach((vid) => {
        lazyMediaObserver.observe(vid);
      });
    }
  };

  const mutObs = new MutationObserver(observeNewCards);
  mutObs.observe(feedList, { childList: true });

  // Infinite scroll sentinel
  observer = new IntersectionObserver(
    (entries) => {
      if (entries[0]?.isIntersecting && state.hasMore && !state.loading) {
        loadPage(false);
      }
    },
    { rootMargin: '260px 0px' }
  );
  observer.observe(sentinel);

  // Instant 0ms paint from local cache + background refresh (Stories + Feed Posts)
  const cachedStories = app.getCached('/api/v1/stories');
  if (cachedStories) {
    state.stories = cachedStories.stories || [];
    renderStories();
  }
  loadPage(true);
  observeNewCards();
  app.swr(
    '/api/v1/stories',
    (val) => {
      if (signal.aborted || !val) return;
      state.stories = val.stories || [];
      renderStories();
    },
    { signal, ttlMs: 30_000 }
  ).catch(() => {});

  // Desktop Contextual Rail hydration (non-blocking — never delays Feed first paint)
  if (window.matchMedia?.('(min-width: 1120px)').matches) {
    const ctxGospel = root.querySelector('#feedCtxGospel');
    const ctxLive = root.querySelector('#feedCtxLive');
    const ctxAccounts = root.querySelector('#feedCtxAccounts');

    app.api('/api/v1/prayers/liturgy', { signal }).then((res) => {
      if (signal.aborted || !ctxGospel) return;
      const lit = res?.liturgy || res;
      if (!lit?.gospel_title && !lit?.gospel_ref) {
        ctxGospel.hidden = true;
        return;
      }
      const excerpt = String(lit.gospel_text || lit.reflection || '').replace(/\s+/g, ' ').trim().slice(0, 118);
      ctxGospel.innerHTML = `
        <div class="feed-ctx-head">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
          <strong>Evangelio del Día</strong>
        </div>
        ${lit.gospel_ref ? `<div class="feed-ctx-ref">${app.esc(lit.gospel_ref)}</div>` : ''}
        <p class="feed-ctx-copy">${app.esc(excerpt ? `${excerpt}…` : lit.gospel_title)}</p>
        <a href="#/prayer" class="feed-ctx-more">Leer liturgia completa →</a>
      `;
    }).catch(() => { if (ctxGospel) ctxGospel.hidden = true; });

    app.api('/api/v1/live', { signal }).then((res) => {
      if (signal.aborted || !ctxLive) return;
      const hero = res?.hero || (res?.radios || [])[0];
      if (!hero) { ctxLive.hidden = true; return; }
      ctxLive.innerHTML = `
        <div class="feed-ctx-head">
          <span class="live-dot" aria-hidden="true"></span>
          <strong>${app.esc(hero.name || 'Aire 96 FM')} · En vivo</strong>
        </div>
        <div class="feed-ctx-live-row">
          <div class="feed-ctx-live-meta">
            <span>${app.esc(hero.current_program || hero.tagline || 'Radio Católica')}</span>
          </div>
          <button type="button" class="feed-ctx-play-btn" id="feedCtxPlayBtn" aria-label="Escuchar en vivo">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" style="margin-left:2px" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>
          </button>
        </div>
      `;
      ctxLive.querySelector('#feedCtxPlayBtn')?.addEventListener('click', () => {
        app.playLive?.(hero, { expandPlayer: false });
      });
    }).catch(() => { if (ctxLive) ctxLive.hidden = true; });

    app.api('/api/v1/users?featured=1&limit=4', { signal }).then((res) => {
      if (signal.aborted || !ctxAccounts) return;
      const list = (res?.users || []).slice(0, 3);
      if (list.length === 0) { ctxAccounts.hidden = true; return; }
      ctxAccounts.innerHTML = `
        <div class="feed-ctx-head">
          <strong>Cuentas destacadas</strong>
          <a href="#/explore" class="feed-ctx-link">Ver todas</a>
        </div>
        <div class="feed-ctx-users">
          ${list.map((u) => {
            const av = u.avatar_url && /^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(u.avatar_url)
              ? `/api/v1/media/proxy?url=${encodeURIComponent(u.avatar_url)}`
              : (u.avatar_url || '');
            const sub = u.current_office_title || d.ranks?.[u.ecclesiastical_rank] || 'Comunidad';
            return `
              <a href="#/user/${u.id}" class="feed-ctx-user">
                <span class="avatar" style="--av-sz:36px;--av-bg:${app.esc(app.safeCssColor(u.avatar_color, '#0F1E36'))}">
                  ${av ? `<img src="${app.esc(av)}" alt="" />` : app.initials(u.full_name)}
                </span>
                <span class="feed-ctx-user-copy">
                  <strong>${app.esc(u.title_prefix ? `${u.title_prefix} ` : '')}${app.esc(u.full_name)}</strong>
                  <small>${app.esc(sub)}</small>
                </span>
                <span class="feed-ctx-follow-pill">Ver</span>
              </a>
            `;
          }).join('')}
        </div>
      `;
    }).catch(() => { if (ctxAccounts) ctxAccounts.hidden = true; });
  }

  return {
    cleanup() {
      clearTimeout(searchTimer);
      clearTimeout(tapTimer);
      try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch {}
      if (observer) observer.disconnect();
      impObserver.disconnect();
      lazyMediaObserver?.disconnect();
      mutObs.disconnect();
    },
  };
}

function openPostDetailModal(post, app, d, onCountChange) {
  const author = post.author || {};
  const avUrl = author.avatar_url && /^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(author.avatar_url)
    ? `/api/v1/media/proxy?url=${encodeURIComponent(author.avatar_url)}`
    : author.avatar_url;
  const imgUrl = post.image_url && /^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(post.image_url)
    ? `/api/v1/media/proxy?url=${encodeURIComponent(post.image_url)}`
    : post.image_url;
  const safeDetailSourceUrl = app.safeUrl(post.source_url, { allowHash: false, allowRelative: false });
  const body = `
    <article style="display:flex;flex-direction:column;gap:12px;">
      <div class="post-head" style="display:flex;align-items:center;gap:10px">
        <span class="avatar" style="--av-bg:${app.esc(app.safeCssColor(author.avatar_color, '#0F1E36'))}">
          ${avUrl ? `<img src="${app.esc(avUrl)}" alt="" />` : app.initials(author.full_name)}
        </span>
        <div>
          <div class="post-author-row">
            <strong>${app.esc(author.title_prefix ? `${author.title_prefix} ` : '')}${app.esc(author.full_name)}</strong>
            ${author.is_ceo ? '<span class="rank-tag" title="Dirección Administrativa">DA</span>' : ''}
            ${app.renderCtoInsignia(author)}
          </div>
          <span class="t-footnote">${app.esc(post.channel_name || post.scope_unit?.name || '')} · ${app.relTime(post.created_at)}</span>
        </div>
      </div>
      ${imgUrl ? `<img src="${app.esc(imgUrl)}" alt="" style="width:100%;aspect-ratio:1/1;object-fit:cover" />` : ''}
      ${post.title ? `<h2 class="t-serif" style="margin:0;font-size:1.18rem;line-height:1.25">${app.esc(post.title)}</h2>` : ''}
      ${post.scripture_ref ? `<span class="post-scripture-pill">${app.esc(post.scripture_ref)}</span>` : ''}
      <p style="margin:0;font-size:0.92rem;line-height:1.58;white-space:pre-line">${app.esc(post.content)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:4px">
        <button type="button" class="btn btn-gold btn-sm" id="openIgCommentsFromDetail">Comentarios (${post.comments_count || 0})</button>
        ${safeDetailSourceUrl ? `<a href="${app.esc(safeDetailSourceUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-soft">Fuente oficial ↗</a>` : ''}
      </div>
    </article>
  `;

  const dlg = app.openModal(d.postTypes[post.post_type] || 'Publicación', body);
  dlg.querySelector('#openIgCommentsFromDetail')?.addEventListener('click', () => {
    app.openCommentsModal(post, { onCountChange });
  });
}
