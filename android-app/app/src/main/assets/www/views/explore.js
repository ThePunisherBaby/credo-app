// views/explore.js — Explorar: Búsqueda Universal, Radios Católicas En Vivo, Presbíteros, Vids y Publicaciones

import { audioEngine } from '../audio-engine.js?v=114';

function proxyImg(url) {
  if (!url) return '';
  if (/^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(url)) {
    return `/api/v1/media/proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

const FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'live', label: 'En Vivo', isLive: true },
  { id: 'accounts', label: 'Cuentas' },
  { id: 'vids', label: 'Vids' },
  { id: 'posts', label: 'Publicaciones' },
];

const LIVE_SIGNAL_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7"/></svg>';

function normText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export async function mount({ root, app, signal, params }) {
  const d = app.dict();
  const rawFilter = params?.filter === 'clergy' ? 'accounts' : params?.filter;
  let activeFilter = FILTERS.some((f) => f.id === rawFilter) ? rawFilter : 'all';
  let activeVideoSlug = '';
  let searchQ = '';
  let searchTimer = 0;
  let remoteSearchAbort = null;
  let lastCompositionEndAt = null;

  let liveData = null;
  let usersList = [];
  let remoteUsers = null;
  let vidsList = [];
  let postsList = [];
  let remotePosts = null;
  let loading = true;
  let searchingRemote = false;
  let audioUnsub = null;

  root.innerHTML = `
    <div class="explore-sticky-top">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px">
        <h1 class="t-title-2" id="exploreHeading" style="margin:0;font-size:1.35rem;letter-spacing:-0.025em">${app.esc(d.nav.explore || 'Explorar')}</h1>
      </div>
      <search aria-labelledby="exploreHeading">
        <form id="exploreSearchForm" action="#/explore" method="GET" class="explore-search-row">
          <label for="exploreSearchInput" class="visually-hidden">Buscar cuentas, usuarios, radios o videos</label>
          <div class="search-field" style="background:var(--surface-2);width:100%">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
            <input
              type="search"
              id="exploreSearchInput"
              name="q"
              placeholder="Buscar personas, @usuario, radios o videos…"
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              enterkeyhint="search"
            />
          </div>
          <button type="submit" class="visually-hidden">Buscar</button>
        </form>

        <div class="explore-filter-strip" id="exploreFilters" role="tablist" aria-label="Filtros de exploración">
          ${FILTERS.map((f) => `
            <button type="button" class="explore-pill${activeFilter === f.id ? ' is-active' : ''}" data-efilter="${f.id}" role="tab" aria-selected="${activeFilter === f.id}">
              ${f.isLive ? LIVE_SIGNAL_ICON : ''}
              <span>${app.esc(f.label)}</span>
            </button>
          `).join('')}
        </div>
      </search>
    </div>

    <div id="exploreBody" role="region" aria-live="polite">
      <div class="skeleton" style="height:170px;margin-bottom:14px"></div>
      <div class="skeleton" style="height:82px;margin-bottom:10px"></div>
      <div class="skeleton" style="height:82px"></div>
    </div>
  `;

  const bodyEl = root.querySelector('#exploreBody');
  const searchForm = root.querySelector('#exploreSearchForm');
  const searchInput = root.querySelector('#exploreSearchInput');

  function filterByQuery(items, extractor) {
    if (!searchQ) return items;
    const rawQ = searchQ.replace(/^@+/, '');
    const ql = normText(rawQ);
    const compactQ = ql.replace(/[^a-z0-9]/g, '');
    return items.filter((item) => {
      const hay = normText(extractor(item));
      if (hay.includes(ql)) return true;
      if (compactQ.length >= 2 && hay.replace(/[^a-z0-9]/g, '').includes(compactQ)) return true;
      return false;
    });
  }

  function mergeUniqueById(primary, secondary) {
    const map = new Map();
    for (const item of primary || []) {
      if (item?.id != null) map.set(item.id, item);
    }
    for (const item of secondary || []) {
      if (item?.id != null && !map.has(item.id)) map.set(item.id, item);
    }
    return [...map.values()];
  }

  function renderLiveFilterSection() {
    if (!liveData) return `<div class="empty-box">Cargando señales en vivo…</div>`;
    const st = audioEngine.getState();
    const hero = liveData.hero;
    const allRadios = filterByQuery(liveData.radios || [], (c) => `${c.name} ${c.tagline} ${c.current_program} ${c.host_name}`);
    const showHero = Boolean(hero && (!searchQ || normText(`${hero.name} ${hero.tagline} ${hero.current_program}`).includes(normText(searchQ))));
    const otherRadios = showHero ? allRadios.filter((c) => c.id !== hero.id) : allRadios;
    const heroArt = proxyImg(hero?.cover_url);
    const heroIsPlaying = st.playing && st.channel?.id === hero?.id;

    const playGlyph = (active) =>
      active
        ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.2" height="14" rx="1.4"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4"/></svg>'
        : '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" style="margin-left:1.5px" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';

    return `
      ${showHero ? `
        <article class="hero-live-card" data-channel-id="${hero.id}">
          <div class="hero-live-content">
            <div class="hero-live-top">
              <span class="live-badge-pill">${LIVE_SIGNAL_ICON}<span>En directo</span></span>
              <span class="listeners-pill">${app.esc(hero.frequency || 'Radio Católica')}</span>
            </div>

            <div class="hero-live-row">
              ${heroArt ? `<img class="hero-live-art" src="${app.esc(heroArt)}" alt="${app.esc(hero.name)}" fetchpriority="high" />` : ''}
              <div style="flex:1;min-width:0">
                <p style="margin:0;font-size:0.72rem;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:var(--gold-text)">${app.esc(hero.tagline || 'Señal Principal')}</p>
                <h2 class="t-title-2" style="margin-top:3px;color:var(--label)">${app.esc(hero.name)}</h2>
                <p style="margin:3px 0 0;font-size:0.85rem;color:var(--label-2)">${app.esc(hero.current_program || '')}</p>
                ${hero.city ? `<p style="margin:2px 0 0;font-size:0.74rem;color:var(--label-3)">${app.esc(hero.city)}</p>` : ''}
              </div>
            </div>

            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <button type="button" class="btn btn-gold btn-sm" id="heroListenBtn">
                ${playGlyph(heroIsPlaying)}
                <span>${heroIsPlaying ? 'Pausar señal' : app.esc(d.live.listenNow || 'Escuchar en vivo')}</span>
              </button>
              <button type="button" class="btn btn-soft btn-sm" id="heroOpenSheetBtn">
                Abrir reproductor
              </button>
            </div>
          </div>
        </article>
      ` : ''}

      <div class="section-bar">
        <h2 class="t-title-3">Más Emisoras</h2>
        <span class="t-footnote">${allRadios.length} disponibles</span>
      </div>
      ${otherRadios.length === 0 && !showHero
        ? `<div class="empty-box">No hay emisoras que coincidan con tu búsqueda.</div>`
        : otherRadios.length === 0
          ? ''
          : `
          <div class="live-station-list">
            ${otherRadios.map((ch) => {
              const isCur = st.channel?.id === ch.id;
              const active = isCur && st.playing;
              const art = proxyImg(ch.cover_url);
              return `
                <button type="button" class="live-station-row${isCur ? ' is-playing' : ''}" data-play-ch="${ch.id}">
                  ${art ? `<img class="live-station-art" src="${app.esc(art)}" alt="${app.esc(ch.name)}" loading="lazy" />` : `<span class="live-station-art" style="display:grid;place-items:center;font-weight:800;color:var(--gold-text)">FM</span>`}
                  <div class="live-station-meta">
                    <strong>${app.esc(ch.name)}</strong>
                    <span>${app.esc([ch.frequency, ch.current_program || ch.tagline].filter(Boolean).join(' · '))}</span>
                  </div>
                  <span class="live-station-play" aria-hidden="true">${playGlyph(active)}</span>
                </button>
              `;
            }).join('')}
          </div>
        `}
    `;
  }

  function renderFeaturedAccountCards(users) {
    if (!users || users.length === 0) {
      return `<div class="empty-box">${searchingRemote ? 'Buscando cuentas…' : 'No se encontraron cuentas destacadas.'}</div>`;
    }
    return `
      <div class="explore-featured-grid">
        ${users.map((u) => {
          const av = proxyImg(u.avatar_url);
          const isCto = app.isCtoUser(u);
          const rank = d.ranks[u.ecclesiastical_rank] || u.ecclesiastical_rank || 'Comunidad';
          const roleLbl = isCto ? 'CEO' : (u.current_office_title || rank);
          return `
            <a href="#/user/${u.id}" class="explore-feat-card">
              <span class="avatar explore-feat-av" style="--av-sz:52px;--av-bg:${app.esc(app.safeCssColor(u.avatar_color, '#0F1E36'))}">
                ${av ? `<img src="${app.esc(av)}" alt="" loading="lazy" />` : app.initials(u.full_name)}
              </span>
              <strong class="explore-feat-name">
                <span>${app.esc(u.title_prefix ? `${u.title_prefix} ` : '')}${app.esc(u.full_name)}</span>
                ${app.renderCtoInsignia(u)}
                ${app.renderPlanInsignia(u)}
              </strong>
              <span class="explore-feat-role">${app.esc(roleLbl)}</span>
              <span class="explore-feat-cta">Ver perfil</span>
            </a>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderAccountRows(users) {
    if (!users || users.length === 0) {
      return `<div class="empty-box">${searchingRemote ? 'Buscando cuentas…' : 'No se encontraron cuentas con ese nombre.'}</div>`;
    }
    return `
      <div class="entity-list">
        ${users.map((u) => {
          const av = proxyImg(u.avatar_url);
          const isCto = app.isCtoUser(u);
          const rank = d.ranks[u.ecclesiastical_rank] || u.ecclesiastical_rank;
          const subtitle = u.current_office_title || (isCto ? 'CEO · Credo' : rank);
          return `
            <a href="#/user/${u.id}" class="entity-row">
              <span class="avatar" data-zoomable data-zoom-name="${app.esc(`${u.title_prefix ? `${u.title_prefix} ` : ''}${u.full_name}`)}" data-zoom-src="${app.esc(av)}" style="--av-bg:${app.esc(app.safeCssColor(u.avatar_color, '#0F1E36'))}">
                ${av ? `<img src="${app.esc(av)}" alt="" />` : app.initials(u.full_name)}
              </span>
              <div class="entity-main">
                <div class="entity-title" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  <span>${app.esc(u.title_prefix ? `${u.title_prefix} ` : '')}${app.esc(u.full_name)}</span>
                  ${u.is_ceo ? '<span class="rank-tag" style="background:#0A84FF;color:#FFFFFF" title="Dirección Administrativa">DA</span>' : ''}
                  ${app.renderCtoInsignia(u)}
                  ${app.renderPlanInsignia(u)}
                </div>
                <div class="entity-sub">
                  ${u.username ? `<span class="entity-handle">@${app.esc(u.username)}</span> · ` : ''}${app.esc(subtitle)}
                </div>
              </div>
              <span class="t-caption">›</span>
            </a>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderVidsGrid(items) {
    if (!items || items.length === 0) return `<div class="empty-box">No se encontraron videos.</div>`;
    return `
      <div class="explore-vids-grid">
        ${items.map((v) => {
          const thumb = v.thumbnail_url || (v.youtube_id ? `https://i.ytimg.com/vi/${encodeURIComponent(v.youtube_id)}/hqdefault.jpg` : '');
          const playing = activeVideoSlug === `vid-${v.id}`;
          return `
            <article class="explore-vid-card">
              <div class="explore-vid-thumb">
                ${playing && v.youtube_id
                  ? `<iframe src="https://www.youtube.com/embed/${encodeURIComponent(v.youtube_id)}?autoplay=1&playsinline=1&rel=0" sandbox="allow-scripts allow-same-origin allow-presentation" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`
                  : `
                    ${thumb ? `<img src="${app.esc(thumb)}" alt="" loading="lazy" />` : ''}
                    <button type="button" class="video-play-overlay" data-play-vid="vid-${app.esc(v.id)}" aria-label="Reproducir video">
                      <span class="video-play-circle" style="width:42px;height:42px">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" style="margin-left:2px"><path d="M8 5v14l11-7z"/></svg>
                      </span>
                    </button>
                  `}
              </div>
              <div class="explore-vid-meta">
                <strong>${app.esc(v.title || 'Video Oficial')}</strong>
                <span class="t-caption">${app.esc(v.channel_name || 'Credo Vids')}</span>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderPostsRows(posts) {
    if (!posts || posts.length === 0) return `<div class="empty-box">No hay publicaciones con ese criterio.</div>`;
    return `
      <div class="entity-list">
        ${posts.map((p) => {
          const safeSrc = app.safeUrl(p.source_url, { allowHash: false, allowRelative: false });
          return `
          <a href="${safeSrc ? app.esc(safeSrc) : '#/feed'}" ${safeSrc ? 'target="_blank" rel="noopener noreferrer"' : ''} class="entity-row">
            ${p.image_url
              ? `<img src="${app.esc(proxyImg(p.image_url))}" alt="" width="48" height="48" style="border-radius:10px;object-fit:cover;flex-shrink:0" loading="lazy" />`
              : `<span class="avatar" style="--av-bg:#0A84FF">✝</span>`}
            <div class="entity-main">
              <div class="entity-title">${app.esc(p.title || p.content?.slice(0, 60) || 'Publicación')}</div>
              <div class="entity-sub">
                ${app.esc(p.channel_name || p.author?.full_name || 'Credo')} · ${app.relTime(p.created_at)}
              </div>
            </div>
            <span class="t-caption">${safeSrc ? '↗' : '›'}</span>
          </a>
        `;
        }).join('')}
      </div>
    `;
  }

  function getMatchedAccounts() {
    const localHits = filterByQuery(
      usersList,
      (u) => `${u.full_name || ''} ${u.username || ''} ${u.current_office_title || ''} ${u.bio || ''} ${app.isCtoUser(u) ? 'cto' : ''} ${u.is_ceo ? 'da direccion administrativa' : ''}`
    );
    if (!searchQ) return usersList;
    return remoteUsers ? mergeUniqueById(remoteUsers, localHits) : localHits;
  }

  function getMatchedPosts() {
    const localHits = filterByQuery(
      postsList,
      (p) => `${p.title || ''} ${p.content || ''} ${p.channel_name || ''} ${p.author?.full_name || ''} ${p.author?.username || ''}`
    );
    if (!searchQ) return postsList;
    return remotePosts ? mergeUniqueById(remotePosts, localHits) : localHits;
  }

  function render() {
    root.querySelectorAll('[data-efilter]').forEach((b) => {
      const active = b.dataset.efilter === activeFilter;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });

    if (loading && !liveData && usersList.length === 0) {
      return;
    }

    if (activeFilter === 'live') {
      bodyEl.innerHTML = renderLiveFilterSection();
      bindHandlers();
      return;
    }

    const fAccounts = getMatchedAccounts();
    const fVids = filterByQuery(vidsList, (v) => `${v.title || ''} ${v.channel_name || ''} ${v.description || ''}`);
    const fPosts = getMatchedPosts();

    if (activeFilter === 'accounts') {
      bodyEl.innerHTML = `
        <div class="section-bar">
          <div>
            <h2 class="t-title-2">${searchQ ? 'Resultados de cuentas' : 'Cuentas Destacadas'}</h2>
            ${!searchQ ? '<p class="t-caption" style="margin:2px 0 0">Seleccionadas según tu región, relevancia e interacciones recientes</p>' : ''}
          </div>
          <span class="t-footnote">${fAccounts.length}</span>
        </div>
        ${renderAccountRows(fAccounts)}
      `;
      bindHandlers();
      return;
    }

    if (activeFilter === 'vids') {
      bodyEl.innerHTML = `
        <div class="section-bar"><h2 class="t-title-2">Videos Católicos</h2><span class="t-footnote">${fVids.length}</span></div>
        ${renderVidsGrid(fVids)}
      `;
      bindHandlers();
      return;
    }

    if (activeFilter === 'posts') {
      bodyEl.innerHTML = `
        <div class="section-bar"><h2 class="t-title-2">Publicaciones</h2><span class="t-footnote">${fPosts.length}</span></div>
        ${renderPostsRows(fPosts)}
      `;
      bindHandlers();
      return;
    }

    // Filter: ALL
    const st = audioEngine.getState();
    const quickRadios = filterByQuery(liveData?.radios || [], (c) => `${c.name} ${c.tagline} ${c.current_program}`);

    if (searchQ) {
      // Active search mode: prioritize matching user accounts right at the top!
      const totalHits = fAccounts.length + quickRadios.length + fVids.length + fPosts.length;
      bodyEl.innerHTML = totalHits === 0 && !searchingRemote
        ? `<div class="empty-box">No encontramos resultados para «${app.esc(searchQ)}».</div>`
        : `
          <div class="section-bar">
            <h2 class="t-title-3">Cuentas</h2>
            <span class="t-footnote">${fAccounts.length}</span>
          </div>
          ${renderAccountRows(fAccounts.slice(0, 12))}

          ${quickRadios.length > 0 ? `
            <div class="section-bar" style="margin-top:20px">
              <h2 class="t-title-3" style="display:flex;align-items:center;gap:7px"><span class="live-dot"></span>Emisoras En Vivo</h2>
              <button type="button" class="btn btn-sm btn-soft" data-jump-filter="live">Ver todas</button>
            </div>
            <div class="explore-quick-live">
              ${quickRadios.map((ch) => {
                const art = proxyImg(ch.cover_url);
                const active = st.playing && st.channel?.id === ch.id;
                return `
                  <button type="button" class="explore-live-chip${active ? ' is-playing' : ''}" data-play-ch="${ch.id}">
                    ${art ? `<img src="${app.esc(art)}" alt="" width="42" height="42" />` : ''}
                    <div>
                      <strong style="display:block;font-size:0.84rem;line-height:1.2">${app.esc(ch.name)}</strong>
                      <span class="t-caption" style="color:${active ? 'var(--gold-text)' : 'var(--label-2)'}">${active ? 'Escuchando ahora' : app.esc(ch.frequency || 'En Vivo')}</span>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          ` : ''}

          ${fVids.length > 0 ? `
            <div class="section-bar" style="margin-top:20px">
              <h2 class="t-title-3">Vids</h2>
              <button type="button" class="btn btn-sm btn-soft" data-jump-filter="vids">Ver todos</button>
            </div>
            ${renderVidsGrid(fVids.slice(0, 4))}
          ` : ''}

          ${fPosts.length > 0 ? `
            <div class="section-bar" style="margin-top:20px">
              <h2 class="t-title-3">Publicaciones</h2>
              <button type="button" class="btn btn-sm btn-soft" data-jump-filter="posts">Ver todas</button>
            </div>
            ${renderPostsRows(fPosts.slice(0, 6))}
          ` : ''}
        `;
      bindHandlers();
      return;
    }

    bodyEl.innerHTML = `
      ${quickRadios.length > 0 ? `
        <div class="section-bar">
          <h2 class="t-title-3" style="display:flex;align-items:center;gap:7px"><span class="live-dot"></span>Emisoras En Vivo</h2>
          <button type="button" class="btn btn-sm btn-soft" data-jump-filter="live">Ver todas</button>
        </div>
        <div class="explore-quick-live">
          ${quickRadios.map((ch) => {
            const art = proxyImg(ch.cover_url);
            const active = st.playing && st.channel?.id === ch.id;
            return `
              <button type="button" class="explore-live-chip${active ? ' is-playing' : ''}" data-play-ch="${ch.id}">
                ${art ? `<img src="${app.esc(art)}" alt="" width="42" height="42" />` : ''}
                <div>
                  <strong style="display:block;font-size:0.84rem;line-height:1.2">${app.esc(ch.name)}</strong>
                  <span class="t-caption" style="color:${active ? 'var(--gold-text)' : 'var(--label-2)'}">${active ? '⏸ Escuchando' : `▶ ${app.esc(ch.frequency || 'En Vivo')}`}</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      ` : ''}

      <div class="section-bar">
        <div>
          <h2 class="t-title-3" style="margin:0">Cuentas destacadas en tu zona</h2>
          <p class="t-caption" style="margin:2px 0 0">Seleccionadas según tu región, relevancia e interacciones</p>
        </div>
        <button type="button" class="btn btn-sm btn-soft" data-jump-filter="accounts">Ver todas</button>
      </div>
      ${renderFeaturedAccountCards(fAccounts.slice(0, 4))}

      ${fVids.length > 0 ? `
        <div class="section-bar" style="margin-top:20px">
          <h2 class="t-title-3">Vids Recientes</h2>
          <button type="button" class="btn btn-sm btn-soft" data-jump-filter="vids">Explorar Vids</button>
        </div>
        ${renderVidsGrid(fVids.slice(0, 4))}
      ` : ''}

      ${fPosts.length > 0 ? `
        <div class="section-bar" style="margin-top:20px">
          <h2 class="t-title-3">Publicaciones Oficiales</h2>
          <button type="button" class="btn btn-sm btn-soft" data-jump-filter="posts">Ver todas</button>
        </div>
        ${renderPostsRows(fPosts.slice(0, 5))}
      ` : ''}
    `;
    bindHandlers();
  }

  function bindHandlers() {
    root.querySelectorAll('[data-jump-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.jumpFilter;
        render();
      });
    });

    root.querySelector('#heroListenBtn')?.addEventListener('click', () => {
      if (liveData?.hero) app.playLive(liveData.hero, { expandPlayer: false });
    });

    root.querySelector('#heroOpenSheetBtn')?.addEventListener('click', () => {
      if (liveData?.hero) {
        if (audioEngine.getState().channel?.id !== liveData.hero.id) {
          app.playLive(liveData.hero, { expandPlayer: true });
        } else {
          app.openFullPlayer();
        }
      }
    });

    root.querySelectorAll('[data-play-ch]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = Number(card.dataset.playCh);
        const ch = (liveData?.all || []).find((c) => c.id === id);
        if (ch) app.playLive(ch, { expandPlayer: false });
      });
    });

    root.querySelectorAll('[data-play-vid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slug = btn.dataset.playVid;
        const opening = activeVideoSlug !== slug;
        activeVideoSlug = opening ? slug : '';
        if (opening) {
          const vidId = slug.replace(/^vid-/, '');
          const v = vidsList.find((item) => String(item.id) === vidId);
          audioEngine.notifyExternalMedia({
            title: v?.title || 'Video Católico',
            artist: v?.channel_name || 'Credo · Vids',
            coverUrl: v?.thumbnail_url || '/icons/credo-192.png?v=88',
            playing: true,
            onAction: (act) => {
              if (act === 'stop' || act === 'pause') {
                activeVideoSlug = '';
                audioEngine.notifyExternalMedia({ playing: false });
                render();
              }
            },
          });
        } else {
          audioEngine.notifyExternalMedia({ playing: false });
        }
        render();
      });
    });
  }

  async function triggerRemoteSearch(qStr) {
    if (remoteSearchAbort) {
      remoteSearchAbort.abort();
      remoteSearchAbort = null;
    }
    if (!qStr) {
      remoteUsers = null;
      remotePosts = null;
      searchingRemote = false;
      render();
      return;
    }
    const ctrl = new AbortController();
    remoteSearchAbort = ctrl;
    searchingRemote = true;
    render();
    try {
      const [uRes, pRes] = await Promise.allSettled([
        app.api(`/api/v1/users?q=${encodeURIComponent(qStr)}&limit=40`, { signal: ctrl.signal, noCache: true }),
        app.api(`/api/v1/posts?scope=global&q=${encodeURIComponent(qStr)}&limit=20`, { signal: ctrl.signal, noCache: true }),
      ]);
      if (ctrl.signal.aborted || signal.aborted) return;
      if (uRes.status === 'fulfilled') remoteUsers = uRes.value.users || [];
      if (pRes.status === 'fulfilled') remotePosts = pRes.value.posts || [];
    } catch {} finally {
      if (!ctrl.signal.aborted && !signal.aborted) {
        searchingRemote = false;
        render();
      }
    }
  }

  root.querySelector('#exploreFilters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-efilter]');
    if (!btn) return;
    const nextFilter = btn.dataset.efilter;
    const prevIdx = FILTERS.findIndex((f) => f.id === activeFilter);
    const nextIdx = FILTERS.findIndex((f) => f.id === nextFilter);
    const dir = nextIdx !== prevIdx ? (nextIdx > prevIdx ? 1 : -1) : 0;
    activeFilter = nextFilter;
    activeVideoSlug = '';
    app.springs?.springPopElement(btn, 1.09);
    render();
    if (dir !== 0) {
      app.springs?.springMorphPanel(bodyEl, { xOffset: dir * 18, yOffset: 10 });
    }
  });

  searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(searchTimer);
    searchQ = searchInput.value.trim();
    triggerRemoteSearch(searchQ);
    searchInput.blur();
  });

  searchInput.addEventListener('compositionend', (ev) => {
    lastCompositionEndAt = ev.timeStamp;
  });

  searchInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (
        ev.isComposing ||
        ev.keyCode === 229 ||
        (lastCompositionEndAt !== null && Math.abs(ev.timeStamp - lastCompositionEndAt) < 50)
      ) {
        return;
      }
      searchForm.requestSubmit();
    }
  });

  searchInput.addEventListener('input', () => {
    const nextQ = searchInput.value.trim();
    searchQ = nextQ;
    render(); // 0ms instant local match
    clearTimeout(searchTimer);
    if (!nextQ) {
      triggerRemoteSearch('');
      return;
    }
    searchTimer = setTimeout(() => {
      triggerRemoteSearch(nextQ);
    }, 130);
  });

  audioUnsub = audioEngine.subscribe(() => render());

  // Instant 0ms synchronous paint from local cache (zero skeletons on cached visits!)
  const cLive = app.getCached('/api/v1/live');
  const cUsers = app.getCached('/api/v1/users?featured=true&limit=20');
  const cVids = app.getCached('/api/v1/vids');
  const cPosts = app.getCached('/api/v1/posts?scope=global&limit=20') || app.getCached('/api/v1/posts?scope=global&limit=6&offset=0');
  if (cLive || cUsers || cPosts) {
    if (cLive) {
      liveData = cLive;
      app.setLiveQueue(liveData.all || []);
    }
    if (cUsers) usersList = cUsers.users || [];
    if (cVids) vidsList = cVids.reels || cVids.vids || cVids.items || [];
    if (cPosts) postsList = cPosts.posts || [];
    loading = false;
    render();
  }

  try {
    const [liveRes, usersRes, vidsRes, postsRes] = await Promise.allSettled([
      app.api('/api/v1/live', { signal }),
      app.api('/api/v1/users?featured=true&limit=20', { signal }),
      app.api('/api/v1/vids', { signal }),
      app.api('/api/v1/posts?scope=global&limit=20', { signal }),
    ]);
    if (signal.aborted) return;

    if (liveRes.status === 'fulfilled') {
      liveData = liveRes.value;
      app.setLiveQueue(liveData.all || []);
    }
    if (usersRes.status === 'fulfilled') usersList = usersRes.value.users || [];
    if (vidsRes.status === 'fulfilled') vidsList = vidsRes.value.reels || vidsRes.value.vids || vidsRes.value.items || [];
    if (postsRes.status === 'fulfilled') postsList = postsRes.value.posts || [];
    loading = false;
    render();
  } catch (err) {
    if (err.name !== 'AbortError' && !liveData && usersList.length === 0) {
      loading = false;
      bodyEl.innerHTML = `<div class="empty-box">${app.esc(err.message)}</div>`;
    }
  }

  return {
    cleanup() {
      clearTimeout(searchTimer);
      if (remoteSearchAbort) remoteSearchAbort.abort();
      if (audioUnsub) audioUnsub();
    },
  };
}
