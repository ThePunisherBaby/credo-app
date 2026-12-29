// views/explore.js — Explorar Bento estilo Spotify: Eventos & Boletas QR, Radio En Vivo, Noticias y Radar en Mapa Oscuro Real

import { audioEngine } from '../audio-engine.js?v=124';
import { mountRadarMap, haversineKm, buildGoogleMapsPlaceUrl } from '../radar-map.js?v=124';

function proxyImg(url) {
  if (!url) return '';
  if (/^https?:\/\/(aire96fm\.com\.do|reflexionandolapalabra\.com)/i.test(url)) {
    return `/api/v1/media/proxy?url=${encodeURIComponent(url)}`;
  }
  return url;
}

function safePaymentRedirectUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return '';
    const h = u.hostname.toLowerCase();
    const ok =
      h === location.hostname.toLowerCase() ||
      h === 'paypal.com' ||
      h.endsWith('.paypal.com') ||
      h === 'whop.com' ||
      h.endsWith('.whop.com');
    return ok ? u.toString() : '';
  } catch {
    return '';
  }
}

function renderQrSvgImg(rawSvg, fallbackHtml = '') {
  const s = String(rawSvg || '').trim();
  if (!s || !s.startsWith('<svg')) return fallbackHtml;
  const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
  return `<img src="${dataUri}" alt="Código QR de entrada" class="qr-svg-img" style="display:block;width:100%;height:100%;object-fit:contain" />`;
}

const FILTERS = [
  { id: 'all', label: 'Todos' },
  { id: 'live', label: 'En Vivo', isLive: true },
  { id: 'events', label: 'Eventos' },
  { id: 'accounts', label: 'Cuentas' },
  { id: 'vids', label: 'Vids' },
];

const LIVE_SIGNAL_ICON =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7"/></svg>';

const TICKET_ICON =
  '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1.5a1.5 1.5 0 0 0 0 3V15a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1.5a1.5 1.5 0 0 0 0-3V9Z"/><path d="M10 7v10" stroke-dasharray="2.4 2.4"/></svg>';

const PLAY_GLYPH =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" style="margin-left:2px" aria-hidden="true"><path d="M7.5 5.2v13.6l11.5-6.8z"/></svg>';

const PAUSE_GLYPH =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4.4" height="14" rx="1.4"/><rect x="13.6" y="5" width="4.4" height="14" rx="1.4"/></svg>';

function normText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isDarkThemeActive() {
  const ds = document.documentElement.dataset.theme;
  if (ds === 'dark') return true;
  if (ds === 'light') return false;
  return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function formatEventShortDate(iso) {
  if (!iso) return 'Próximamente';
  try {
    const dt = new Date(iso);
    const wd = dt.toLocaleDateString('es-DO', { weekday: 'short' }).replace('.', '');
    const day = dt.getDate();
    const mon = dt.toLocaleDateString('es-DO', { month: 'short' }).replace('.', '');
    const cap = (w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : '');
    return `${cap(wd)} ${day} ${cap(mon)}`;
  } catch {
    return 'Próximamente';
  }
}

function formatEventFullDate(iso) {
  if (!iso) return 'Fecha por confirmar';
  try {
    return new Date(iso).toLocaleString('es-DO', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Fecha por confirmar';
  }
}

function formatMoneyVal(cents, currency = 'DOP') {
  const val = Number(cents || 0) / 100;
  const cur = String(currency || 'DOP').toUpperCase();
  const prefix = cur === 'DOP' ? 'RD$' : '$';
  return `${prefix}${val.toLocaleString('en-US', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatPriceBadge(ev) {
  if (!ev) return 'Gratis · QR';
  if (ev.registration_phase === 'preregister') return 'Pre-Registro';
  if (ev.is_free || Number(ev.price_cents || 0) <= 0) return 'Gratis · QR';
  const cur = ev.currency || 'USD';
  const minVal = formatMoneyVal(ev.min_price_cents ?? ev.price_cents, cur);
  if (ev.has_tiers && Number(ev.max_price_cents || 0) > Number(ev.min_price_cents || 0)) {
    return `Desde ${minVal}`;
  }
  return minVal;
}

function isMobileNativeApp(app) {
  return Boolean(
    app.isNativeApp?.() ||
      (typeof window !== 'undefined' && window.CredoNative) ||
      /CredoAndroid\/|CredoPlay\b/i.test(navigator.userAgent || '')
  );
}

function attachSafariLightDismiss(dialog) {
  if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
  let pressedOutside = false;
  const isOutside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = isOutside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && isOutside(e)) dialog.close();
    pressedOutside = false;
  });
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
  let eventsData = { featured: null, events: [], my_tickets_count: 0 };
  let radarData = { center: { lat: 18.4789, lng: -69.905 }, places: [], events: [] };
  let myTickets = [];
  let myTicketsLoaded = false;
  let userPos = null;
  let usersList = [];
  let remoteUsers = null;
  let vidsList = [];
  let postsList = [];
  let remotePosts = null;
  let loading = true;
  let searchingRemote = false;
  let audioUnsub = null;
  let previewMapCtrl = null;
  let interactiveMapCtrl = null;

  root.innerHTML = `
    <div class="explore-sticky-top explore-bento-header">
      <div class="explore-head-row">
        <h1 class="explore-hero-title" id="exploreHeading">${app.esc(d.nav.explore || 'Explorar')}</h1>
        <div style="display:flex;align-items:center;gap:8px">
          ${app.isEventProducerUser?.() ? `
            <a href="#/eventos" class="explore-admin-org-pill" id="exploreOrganizerBtn" title="Estudio de Productor de Eventos">
              <span>Mis Eventos</span>
            </a>
          ` : ''}
          <button type="button" class="explore-tickets-icon-btn" id="exploreWalletBtn" aria-label="Mis boletas QR" title="Mis boletas QR">
            ${TICKET_ICON}
            <span class="explore-tickets-count" id="exploreTicketsBadge" hidden>0</span>
          </button>
        </div>
      </div>

      <search aria-labelledby="exploreHeading">
        <form id="exploreSearchForm" action="#/explore" method="GET" class="explore-search-row">
          <label for="exploreSearchInput" class="visually-hidden">Buscar personas, @usuario, radios o eventos</label>
          <div class="explore-bento-search">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
            <input
              type="search"
              id="exploreSearchInput"
              name="q"
              placeholder="Buscar personas, @usuario, radios, eventos"
              autocorrect="off"
              autocapitalize="none"
              spellcheck="false"
              enterkeyhint="search"
            />
          </div>
          <button type="submit" class="visually-hidden">Buscar</button>
        </form>

        <div class="explore-filter-strip explore-bento-chips" id="exploreFilters" role="tablist" aria-label="Filtros de exploración">
          ${FILTERS.map((f) => `
            <button type="button" class="explore-pill${activeFilter === f.id ? ' is-active' : ''}" data-efilter="${f.id}" role="tab" aria-selected="${activeFilter === f.id}">
              ${f.isLive ? LIVE_SIGNAL_ICON : ''}
              <span>${app.esc(f.label)}</span>
            </button>
          `).join('')}
        </div>
      </search>
    </div>

    <div id="exploreBody" class="explore-bento-body" role="region" aria-live="polite">
      <div class="skeleton" style="height:212px;border-radius:22px;margin-bottom:12px"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
        <div class="skeleton" style="height:178px;border-radius:22px"></div>
        <div class="skeleton" style="height:178px;border-radius:22px"></div>
      </div>
      <div class="skeleton" style="height:172px;border-radius:22px"></div>
    </div>

    <dialog id="credoEventDialog" class="credo-bento-dialog" closedby="any" aria-labelledby="evDlgHeading"></dialog>
    <dialog id="credoQrPassDialog" class="credo-bento-dialog credo-qr-dialog" closedby="any" aria-labelledby="qrDlgHeading"></dialog>
    <dialog id="credoRadarDialog" class="credo-bento-dialog credo-radar-dialog" closedby="any" aria-labelledby="radarDlgHeading"></dialog>
  `;

  const bodyEl = root.querySelector('#exploreBody');
  const searchForm = root.querySelector('#exploreSearchForm');
  const searchInput = root.querySelector('#exploreSearchInput');
  const walletBtn = root.querySelector('#exploreWalletBtn');
  const ticketsBadge = root.querySelector('#exploreTicketsBadge');
  const eventDialog = root.querySelector('#credoEventDialog');
  const qrDialog = root.querySelector('#credoQrPassDialog');
  const radarDialog = root.querySelector('#credoRadarDialog');

  [eventDialog, qrDialog, radarDialog].forEach((dlg) => {
    attachSafariLightDismiss(dlg);
    dlg.addEventListener('close', () => {
      dlg.returnValue = '';
      if (dlg === radarDialog && interactiveMapCtrl) {
        interactiveMapCtrl.destroy();
        interactiveMapCtrl = null;
      }
    });
  });

  function updateTicketBadge() {
    const cnt = Math.max(Number(eventsData.my_tickets_count || 0), myTickets.length);
    if (ticketsBadge) {
      ticketsBadge.textContent = String(cnt);
      ticketsBadge.hidden = cnt <= 0;
    }
  }

  function destroyPreviewMap() {
    if (previewMapCtrl) {
      previewMapCtrl.destroy();
      previewMapCtrl = null;
    }
  }

  function filterByQuery(items, extractor) {
    if (!searchQ) return items;
    const rawQ = searchQ.replace(/^@+/, '');
    const ql = normText(rawQ);
    const compactQ = ql.replace(/[^a-z0-9]/g, '');
    return (items || []).filter((item) => {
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

  function getMatchedEvents() {
    return filterByQuery(
      eventsData.events || [],
      (e) => `${e.title || ''} ${e.subtitle || ''} ${e.venue_name || ''} ${e.city || ''} ${e.badge_label || ''}`
    );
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

  function getPrimaryRadio() {
    if (liveData?.hero) return liveData.hero;
    if (liveData?.radios?.length) return liveData.radios[0];
    return {
      id: 0,
      name: 'Aire 96 FM',
      frequency: '96.5 FM',
      cover_url: '/icons/credo-192.png?v=88',
      current_program: 'Señal Católica En Vivo',
    };
  }

  function getFeaturedNewsPost() {
    const withPhoto = (postsList || []).find((p) => p.image_url);
    return withPhoto || postsList?.[0] || null;
  }

  function renderWaveformBars(playing) {
    const heights = [26, 44, 34, 62, 48, 80, 56, 94, 66, 86, 52, 72, 40, 28];
    return `
      <div class="bento-wave${playing ? ' is-playing' : ''}" aria-hidden="true">
        ${heights
          .map(
            (h, idx) =>
              `<span class="${idx >= 4 && idx <= 10 ? 'is-accent' : ''}" style="--bh:${h}%;--bd:${(idx * 0.07).toFixed(2)}s"></span>`
          )
          .join('')}
      </div>
    `;
  }

  // ==================== BENTO HOME ("Todos") ====================

  function renderBentoHome() {
    const st = audioEngine.getState();
    const featEv = eventsData.featured || eventsData.events?.[0] || null;
    const radio = getPrimaryRadio();
    const radioArt = proxyImg(radio.cover_url);
    const radioPlaying = Boolean(st.playing && st.channel?.id && st.channel.id === radio.id);
    const newsPost = getFeaturedNewsPost();
    const newsImg = newsPost?.image_url ? proxyImg(newsPost.image_url) : '/icons/credo-church-news.jpg';
    const newsTitle = newsPost?.title?.trim() || 'Iglesia hoy y comunidad';
    const totalRadarPins = (radarData.places?.length || 0) + (radarData.events?.length || 0);

    const isProducer = Boolean(app.isEventProducerUser?.());
    const featSub = featEv
      ? [featEv.venue_name || featEv.city, formatEventShortDate(featEv.starts_at), formatPriceBadge(featEv)].filter(Boolean).join(' · ')
      : isProducer
        ? 'Publica tu primer evento y gestiona localidades y boletas QR'
        : 'Muy pronto podrás reservar tus boletas digitales QR aquí';

    return `
      <section class="bento-grid" aria-label="Explorar Credo">
        <!-- Tile 1: Hero Featured Event -->
        ${featEv ? `
          <article class="bento-tile bento-tile--hero" data-open-event="${featEv.id}">
            ${featEv.cover_url ? `
              <img
                class="bento-hero-img"
                src="${app.esc(proxyImg(featEv.cover_url))}"
                alt="${app.esc(featEv.title)}"
                fetchpriority="high"
              />
            ` : ''}
            <div class="bento-hero-scrim" aria-hidden="true"></div>
            <span class="bento-eyebrow bento-eyebrow--hero">${app.esc(featEv.badge_label || 'EVENTO OFICIAL')}</span>
            <div class="bento-hero-foot">
              <div class="bento-hero-copy">
                <h2>${app.esc(featEv.title)}</h2>
                <p>${app.esc(featSub)}</p>
              </div>
              <button type="button" class="bento-tickets-cta" data-open-event="${featEv.id}">
                ${featEv.registration_phase === 'preregister' ? 'Pre-registrarme' : 'Boletas'}
              </button>
            </div>
          </article>
        ` : `
          <article class="bento-tile bento-tile--hero bento-tile--hero-empty" ${isProducer ? '' : 'data-jump-filter="events"'}>
            <span class="bento-eyebrow bento-eyebrow--hero">BOLETERÍA CREDO</span>
            <div class="bento-hero-foot">
              <div class="bento-hero-copy">
                <h2>Próximos eventos oficiales</h2>
                <p>${app.esc(featSub)}</p>
              </div>
              ${isProducer
                ? `<a href="#/eventos" class="bento-tickets-cta">+ Crear evento</a>`
                : `<button type="button" class="bento-tickets-cta" data-jump-filter="events">Explorar</button>`}
            </div>
          </article>
        `}

        <!-- Tile 2: Square EN VIVO Radio -->
        <article class="bento-tile bento-tile--live" data-bento-live-card="1">
          <div class="bento-live-pill">
            <span class="bento-live-dot" aria-hidden="true"></span>
            <span>EN VIVO</span>
          </div>

          <div class="bento-live-station">
            ${radioArt
              ? `<img class="bento-live-logo" src="${app.esc(radioArt)}" alt="${app.esc(radio.name)}" />`
              : `<span class="bento-live-logo bento-live-logo--fallback">FM</span>`}
            <div class="bento-live-meta">
              <strong>${app.esc(radio.name || 'Aire 96 FM')}</strong>
              <span>${app.esc(String(radio.frequency || '96.5 FM').replace(/\s*·\s*en vivo/i, '').trim())}</span>
            </div>
          </div>

          <div class="bento-live-foot">
            ${renderWaveformBars(radioPlaying)}
            <button
              type="button"
              class="bento-play-btn${radioPlaying ? ' is-playing' : ''}"
              id="bentoLivePlayBtn"
              aria-label="${radioPlaying ? 'Pausar radio en vivo' : 'Reproducir radio en vivo'}"
            >
              ${radioPlaying ? PAUSE_GLYPH : PLAY_GLYPH}
            </button>
          </div>
        </article>

        <!-- Tile 3: Square NOTICIAS -->
        <article class="bento-tile bento-tile--news" id="bentoNewsCard" tabindex="0" role="button" aria-label="Abrir noticias de comunidad">
          <span class="bento-eyebrow bento-eyebrow--news">NOTICIAS</span>
          <div class="bento-news-frame">
            <img src="${app.esc(newsImg)}" alt="" loading="lazy" />
          </div>
          <h3 class="bento-news-title">${app.esc(newsTitle)}</h3>
        </article>

        <!-- Tile 4: Full-Width Real Dark Map Radar -->
        <article class="bento-tile bento-tile--radar" id="bentoRadarCard" tabindex="0" role="button" aria-label="Abrir Radar de iglesias y actividades">
          <div id="bentoRadarPreviewHost" class="bento-radar-host"></div>
          <div class="bento-radar-scrim" aria-hidden="true"></div>
          <div class="bento-radar-pill">
            <span>Radar · Iglesias y actividades</span>
            ${totalRadarPins > 0 ? `<span class="bento-radar-count">${totalRadarPins}</span>` : ''}
            <span class="bento-radar-chev" aria-hidden="true">›</span>
          </div>
        </article>
      </section>
    `;
  }

  // ==================== EVENTS TAB + MY TICKETS WALLET ====================

  function renderEventsTabSection() {
    const list = getMatchedEvents();
    const walletHtml =
      app.user && myTickets.length > 0
        ? `
          <div class="section-bar" style="margin-top:4px">
            <h2 class="t-title-3">Mis Boletas QR</h2>
            <span class="t-footnote">${myTickets.length} ${myTickets.length === 1 ? 'boleta' : 'boletas'}</span>
          </div>
          <div class="ticket-wallet-strip">
            ${myTickets.map((t) => `
              <button type="button" class="ticket-wallet-card" data-show-ticket="${t.id}">
                <div class="ticket-wallet-top">
                  <span class="ticket-status-pill ticket-status-pill--${t.status === 'checked_in' ? 'used' : 'valid'}">
                    ${t.status === 'checked_in' ? '✓ Ingresada' : '● Válida · QR'}
                  </span>
                  <span class="ticket-wallet-qty">x${t.quantity}</span>
                </div>
                <strong class="ticket-wallet-title">${app.esc(t.event?.title || 'Evento Credo')}</strong>
                <span class="ticket-wallet-sub">${app.esc([formatEventShortDate(t.event?.starts_at), t.event?.city].filter(Boolean).join(' · '))}</span>
                <span class="ticket-wallet-code">${app.esc(t.ticket_code)}</span>
              </button>
            `).join('')}
          </div>
        `
        : '';

    return `
      ${walletHtml}
      <div class="section-bar" style="margin-top:${walletHtml ? '18px' : '4px'}">
        <div>
          <h2 class="t-title-2" style="margin:0">Eventos y Boletería</h2>
          <p class="t-caption" style="margin:2px 0 0">Localidades, precios oficiales y pases verificados con QR</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${app.isEventProducerUser?.() ? `<a href="#/eventos" class="btn-blue-primary prod-btn-sm">Gestionar Eventos</a>` : ''}
          <button type="button" class="btn btn-sm btn-soft" id="eventsOpenRadarBtn">Ver en Radar</button>
        </div>
      </div>
      ${list.length === 0
        ? `<div class="empty-box">${app.isEventProducerUser?.() ? 'No hay eventos publicados todavía. <a href="#/eventos" style="color:#007AFF;font-weight:700">Crear evento →</a>' : 'No hay eventos publicados en este momento.'}</div>`
        : `
          <div class="bento-events-grid">
            ${list.map((ev) => `
              <article class="bento-event-square" data-open-event="${ev.id}">
                <div class="bento-event-media">
                  <img src="${app.esc(proxyImg(ev.cover_url || '/icons/credo-fest-2027-hero.jpg'))}" alt="${app.esc(ev.title)}" loading="lazy" />
                  <span class="bento-event-price${ev.is_free ? ' is-free' : ''}">${app.esc(formatPriceBadge(ev))}</span>
                </div>
                <div class="bento-event-info">
                  <span class="bento-event-cat">${app.esc(ev.badge_label || 'ACTIVIDADES')}</span>
                  <strong>${app.esc(ev.title)}</strong>
                  <p>${app.esc([formatEventShortDate(ev.starts_at), ev.city || ev.venue_name].filter(Boolean).join(' · '))}</p>
                  <div class="bento-event-foot">
                    <span class="bento-event-seats">
                      ${ev.registration_phase === 'preregister' ? 'Lista abierta' : ev.sold_out ? 'Agotado' : ev.remaining_seats !== null ? `${ev.remaining_seats} disp.` : 'Cupo abierto'}
                    </span>
                    <button type="button" class="bento-tickets-cta bento-tickets-cta--sm" data-open-event="${ev.id}">
                      ${ev.registration_phase === 'preregister' ? 'Pre-registrarme' : ev.sold_out ? 'Detalles' : 'Boletas'}
                    </button>
                  </div>
                </div>
              </article>
            `).join('')}
          </div>
        `}
    `;
  }

  // ==================== OTHER FILTER TABS (Live, Accounts, Vids) ====================

  function renderLiveFilterSection() {
    if (!liveData) return `<div class="empty-box">Cargando señales en vivo…</div>`;
    const st = audioEngine.getState();
    const hero = liveData.hero;
    const allRadios = filterByQuery(liveData.radios || [], (c) => `${c.name} ${c.tagline} ${c.current_program} ${c.host_name}`);
    const showHero = Boolean(hero && (!searchQ || normText(`${hero.name} ${hero.tagline} ${hero.current_program}`).includes(normText(searchQ))));
    const otherRadios = showHero ? allRadios.filter((c) => c.id !== hero.id) : allRadios;
    const heroArt = proxyImg(hero?.cover_url);
    const heroIsPlaying = st.playing && st.channel?.id === hero?.id;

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
              </div>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
              <button type="button" class="btn btn-gold btn-sm" id="heroListenBtn">
                ${heroIsPlaying ? PAUSE_GLYPH : PLAY_GLYPH}
                <span>${heroIsPlaying ? 'Pausar señal' : app.esc(d.live.listenNow || 'Escuchar en vivo')}</span>
              </button>
              <button type="button" class="btn btn-soft btn-sm" id="heroOpenSheetBtn">Abrir reproductor</button>
            </div>
          </div>
        </article>
      ` : ''}

      <div class="section-bar">
        <h2 class="t-title-3">Emisoras Católicas</h2>
        <span class="t-footnote">${allRadios.length} disponibles</span>
      </div>
      ${otherRadios.length === 0 && !showHero
        ? `<div class="empty-box">No hay emisoras que coincidan con tu búsqueda.</div>`
        : otherRadios.length === 0
          ? ''
          : `
            <div class="bento-live-grid">
              ${otherRadios.map((ch) => {
                const isCur = st.channel?.id === ch.id;
                const active = isCur && st.playing;
                const art = proxyImg(ch.cover_url);
                return `
                  <button type="button" class="bento-station-square${isCur ? ' is-playing' : ''}" data-play-ch="${ch.id}">
                    <div class="bento-station-top">
                      ${art ? `<img src="${app.esc(art)}" alt="${app.esc(ch.name)}" loading="lazy" />` : `<span class="bento-live-logo bento-live-logo--fallback">FM</span>`}
                      <span class="bento-play-btn bento-play-btn--sm${active ? ' is-playing' : ''}" aria-hidden="true">${active ? PAUSE_GLYPH : PLAY_GLYPH}</span>
                    </div>
                    <strong>${app.esc(ch.name)}</strong>
                    <span>${app.esc([ch.frequency, ch.current_program || ch.tagline].filter(Boolean).join(' · '))}</span>
                  </button>
                `;
              }).join('')}
            </div>
          `}
    `;
  }

  function renderAccountRows(users) {
    if (!users || users.length === 0) {
      return `<div class="empty-box">${searchingRemote ? 'Buscando cuentas…' : 'No se encontraron cuentas con ese nombre.'}</div>`;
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
              <span class="avatar explore-feat-av" style="--av-sz:54px;--av-bg:${app.esc(app.safeCssColor(u.avatar_color, '#0F1E36'))}">
                ${av ? `<img src="${app.esc(av)}" alt="" loading="lazy" />` : app.initials(u.full_name)}
              </span>
              <strong class="explore-feat-name">
                <span>${app.esc(u.title_prefix ? `${u.title_prefix} ` : '')}${app.esc(u.full_name)}</span>
                ${app.renderCtoInsignia(u)}
                ${app.renderPlanInsignia(u)}
              </strong>
              <span class="explore-feat-role">${app.esc(u.username ? `@${u.username} · ${roleLbl}` : roleLbl)}</span>
              <span class="explore-feat-cta">Ver perfil</span>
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

  // ==================== MODALS: EVENT DETAIL & CHECKOUT, QR PASS, INTERACTIVE RADAR ====================

  async function openEventSheet(eventId, preselectedQty = 1) {
    let ev = (eventsData.events || []).find((x) => Number(x.id) === Number(eventId)) || null;
    let tiers = Array.isArray(ev?.tiers) ? ev.tiers : [];
    let addons = Array.isArray(ev?.addons) ? ev.addons : [];
    let selectedTierId = tiers.find((t) => !t.sold_out)?.id || tiers[0]?.id || null;
    let detailMyTickets = [];
    let myPrereg = null;
    let preregName = String(app.user?.full_name || app.user?.username || '').trim();
    let preregEmail = String(app.user?.email || '').trim();
    let preregPhone = '';
    const preregInterests = new Set();
    let preregBusy = false;
    let gateways = { whop_ready: true, paypal_ready: true };
    let fxRate = Number(eventsData?.fx_rate_dop_per_usd || 61.5);
    let qty = Math.min(Math.max(Number(preselectedQty) || 1, 1), 6);
    let couponDraft = '';
    let appliedCoupon = null;
    let couponBusy = false;
    let termsAccepted = false;
    let busy = false;
    let errMsg = '';

    // Combo Cart + Email-Style Quotation Checkout state
    let comboStep = 'catalog'; // 'catalog' | 'quote'
    let comboCatFilter = 'all';
    const cartTiers = new Map(); // tierId -> qty
    const cartAddons = new Map(); // addonId -> qty
    let quoteData = null;
    let quoteBusy = false;
    let attendeeNameDraft = String(app.user?.full_name || app.user?.username || '').trim();

    const getSelectedTier = () => tiers.find((t) => Number(t.id) === Number(selectedTierId)) || tiers[0] || null;
    const isComboMode = () => Boolean(ev?.combo_mode || (addons && addons.length > 0));

    const buildCartArrays = () => ({
      cart_tiers: [...cartTiers.entries()].filter(([, q]) => q > 0).map(([tier_id, quantity]) => ({ tier_id, quantity })),
      cart_addons: [...cartAddons.entries()].filter(([, q]) => q > 0).map(([addon_id, quantity]) => ({ addon_id, quantity })),
    });

    const getCartSummary = () => {
      let count = 0;
      let ticketsCount = 0;
      let addonsCount = 0;
      let subtotalCents = 0;
      const preview = [];
      for (const [tid, q] of cartTiers.entries()) {
        if (q <= 0) continue;
        const t = tiers.find((x) => Number(x.id) === Number(tid));
        if (!t) continue;
        count += q;
        ticketsCount += q;
        subtotalCents += Number(t.price_cents || 0) * q;
        preview.push({ key: `t:${tid}`, kind: 'ticket', id: tid, label: `${q}× ${t.name}`, total_cents: Number(t.price_cents || 0) * q });
      }
      for (const [aid, q] of cartAddons.entries()) {
        if (q <= 0) continue;
        const a = addons.find((x) => Number(x.id) === Number(aid));
        if (!a) continue;
        count += q;
        addonsCount += q;
        subtotalCents += Number(a.price_cents || 0) * q;
        preview.push({ key: `a:${aid}`, kind: 'addon', id: aid, label: `${q}× ${a.name}`, total_cents: Number(a.price_cents || 0) * q });
      }
      return { count, ticketsCount, addonsCount, subtotalCents, preview };
    };

    const fetchComboQuote = async ({ moveToQuote = true } = {}) => {
      const { cart_tiers, cart_addons } = buildCartArrays();
      if (cart_tiers.length === 0 && cart_addons.length === 0) {
        errMsg = 'Agrega al menos una entrada o artículo a tu carrito.';
        renderDlg();
        return;
      }
      quoteBusy = true;
      errMsg = '';
      renderDlg();
      try {
        const res = await app.api(`/api/v1/events/${ev.id}/quote`, {
          method: 'POST',
          body: {
            cart_tiers,
            cart_addons,
            coupon_code: appliedCoupon?.code || couponDraft.trim(),
            quote_number: quoteData?.quote_number || '',
            attendee_name: attendeeNameDraft || app.user?.full_name || '',
          },
        });
        quoteData = res;
        if (res?.coupon) {
          appliedCoupon = res.coupon;
          couponDraft = res.coupon.code;
        }
        if (moveToQuote) comboStep = 'quote';
      } catch (err) {
        errMsg = err.message || 'No se pudo generar la cotización de tu pedido.';
      } finally {
        quoteBusy = false;
        renderDlg();
        if (moveToQuote && comboStep === 'quote') {
          const dlgBody = eventDialog.querySelector('.bento-dlg-body');
          if (dlgBody) dlgBody.scrollTop = 0;
          eventDialog.querySelector('#evQuoteHeading')?.focus();
        }
      }
    };

    const computeDiscount = (subtotalCents) => {
      if (!appliedCoupon) return 0;
      if (appliedCoupon.discount_type === 'fixed_cents') {
        return Math.min(subtotalCents, Number(appliedCoupon.discount_value || 0));
      }
      return Math.round((subtotalCents * Math.min(100, Math.max(0, Number(appliedCoupon.discount_value || 0)))) / 100);
    };

    const renderComboDlg = () => {
      const cur = String(ev.currency || 'DOP').toUpperCase();
      const isDop = cur === 'DOP';
      const fmtCur = (c) => formatMoneyVal(c, cur);
      const nativeApp = isMobileNativeApp(app);
      const cart = getCartSummary();
      const customCats = [...new Set(addons.map((a) => a.category_name))];
      const allCats = [...(tiers.length > 0 ? ['Entradas'] : []), ...customCats];
      const mapsUrl =
        ev.latitude != null && ev.longitude != null
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${ev.latitude},${ev.longitude}`)}`
          : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([ev.venue_name, ev.address, ev.city].filter(Boolean).join(', '))}`;

      if (comboStep === 'quote' && quoteData) {
        const qItems = Array.isArray(quoteData.items) ? quoteData.items : [];
        const isFreeOrder = Boolean(quoteData.is_free_order || Number(quoteData.total_cents || 0) <= 0);
        const totalFormatted = isFreeOrder ? 'GRATIS' : fmtCur(quoteData.total_cents);
        const usdStr = `$${(Number(quoteData.charged_usd_cents || 0) / 100).toFixed(2)} USD`;
        const qDateStr = quoteData.issued_at
          ? new Date(quoteData.issued_at).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' })
          : '';

        eventDialog.innerHTML = `
          <div class="bento-dlg-head">
            <div style="display:flex;align-items:center;gap:10px;min-width:0">
              <button type="button" class="ev-back-chip" id="evBackToCartBtn" ${busy ? 'disabled' : ''}>← Carrito</button>
              <div style="min-width:0">
                <span class="ev-dlg-eyebrow">CHECKOUT · COTIZACIÓN</span>
                <h1 id="evDlgHeading" style="margin:0;font-size:1.1rem;line-height:1.2">Resumen de tu pedido</h1>
              </div>
            </div>
            <button type="button" class="bento-dlg-close" data-close-dlg aria-label="Cerrar">✕</button>
          </div>

          <div class="bento-dlg-body">
            <!-- Cotización en el mismo formato ejecutivo de los correos de Credo -->
            <div class="ev-quote-sheet" aria-labelledby="evQuoteHeading">
              <div class="ev-quote-mail-header">
                <div class="ev-quote-brand">
                  <img src="/icons/credo-mail-logo.png" width="40" height="40" alt="Credo" />
                  <div>
                    <strong>Credo</strong>
                    <span>PLATAFORMA CATÓLICA UNIVERSAL</span>
                  </div>
                </div>
                <div class="ev-quote-badge-col">
                  <span class="ev-quote-pill">COTIZACIÓN OFICIAL</span>
                  <small>${app.esc(quoteData.quote_number || '')}</small>
                </div>
              </div>

              <div class="ev-quote-mail-body">
                <span class="ev-quote-eyebrow">RESUMEN DE PEDIDO · BOLETA QR</span>
                <h2 id="evQuoteHeading" tabindex="-1">${app.esc(ev.title)}</h2>
                <p class="ev-quote-sub">${app.esc([formatEventFullDate(ev.starts_at), ev.venue_name, ev.city].filter(Boolean).join(' · '))}</p>

                <div class="ev-quote-meta-grid">
                  <div class="ev-quote-meta-card">
                    <span>TITULAR DEL PEDIDO</span>
                    <input type="text" id="evQuoteAttendeeInp" class="ev-quote-name-inp" value="${app.esc(attendeeNameDraft || quoteData.customer?.name || '')}" placeholder="Tu nombre completo" autocomplete="name" />
                    <small>${app.esc(app.user?.email || quoteData.customer?.email || 'Inicia sesión para confirmar')}</small>
                  </div>
                  <div class="ev-quote-meta-card">
                    <span>DETALLES DE COTIZACIÓN</span>
                    <strong>Folio: ${app.esc(quoteData.quote_number || '')}</strong>
                    <small>Fecha: ${app.esc(qDateStr)}</small>
                    <small>Artículos: ${qItems.reduce((a, b) => a + Number(b.quantity || 1), 0)} · Moneda: ${app.esc(cur)}</small>
                  </div>
                </div>

                <div class="ev-quote-table-wrap">
                  <table class="ev-quote-table">
                    <thead>
                      <tr>
                        <th>Concepto / Categoría</th>
                        <th>Cant.</th>
                        <th>Precio</th>
                        <th>Importe</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${qItems
                        .map(
                          (it) => `
                        <tr>
                          <td>
                            <strong>${app.esc(it.name)}</strong>
                            <span class="ev-quote-cat-tag">${app.esc(it.category || (it.kind === 'addon' ? 'Extras' : 'Entradas'))}</span>
                          </td>
                          <td>×${Number(it.quantity || 1)}</td>
                          <td>${Number(it.unit_cents || 0) <= 0 ? 'Gratis' : fmtCur(it.unit_cents)}</td>
                          <td><strong>${Number(it.total_cents || 0) <= 0 ? 'Gratis' : fmtCur(it.total_cents)}</strong></td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>

                ${Number(quoteData.subtotal_cents || 0) > 0 ? `
                  <div class="ev-promo-wrap" style="margin:14px 0 10px">
                    <div class="ev-promo-input-row">
                      <input type="text" id="evCouponInput" placeholder="¿Tienes código promocional?" value="${app.esc(couponDraft)}" autocomplete="off" />
                      <button type="button" id="evApplyCouponBtn" ${quoteBusy ? 'disabled' : ''}>${quoteBusy ? '…' : 'Aplicar'}</button>
                    </div>
                    ${quoteData.coupon ? `
                      <div class="ev-promo-chip">
                        <span>${app.esc(quoteData.coupon.label || quoteData.coupon.code)}</span>
                        <button type="button" id="evClearCouponBtn" aria-label="Quitar código">✕</button>
                      </div>
                    ` : ''}
                  </div>
                ` : ''}

                <div class="ev-quote-totals">
                  <div class="ev-quote-tot-row"><span>Subtotal</span><span>${Number(quoteData.subtotal_cents || 0) <= 0 ? 'Gratis' : fmtCur(quoteData.subtotal_cents)}</span></div>
                  ${Number(quoteData.discount_cents || 0) > 0 ? `<div class="ev-quote-tot-row is-disc"><span>Descuento (${app.esc(quoteData.coupon?.code || '')})</span><span>−${fmtCur(quoteData.discount_cents)}</span></div>` : ''}
                  <div class="ev-quote-tot-row is-grand"><span>Total a pagar</span><strong>${app.esc(totalFormatted)}</strong></div>
                  ${!isFreeOrder && isDop ? `
                    <div class="ev-quote-fx">
                      <span>Cargo procesado en USD (Tarjeta / PayPal)</span>
                      <strong>${app.esc(usdStr)} · Tasa RD$${Number(quoteData.fx_rate_dop_per_usd || fxRate).toFixed(2)}</strong>
                    </div>
                  ` : ''}
                </div>
              </div>

              <div class="ev-quote-mail-foot">
                <strong>Tu boleta QR incluirá el detalle completo de todo lo que pediste.</strong>
                <span>Credo · Boletería Digital Oficial · credoapp.tech</span>
              </div>
            </div>

            <div class="ev-checkout-box" style="margin-top:14px">
              ${!isFreeOrder ? `
                <label class="credo-terms-simple-row" style="margin:0 0 12px">
                  <input type="checkbox" id="evTermsChk" class="credo-terms-circle-check" ${termsAccepted ? 'checked' : ''} />
                  <span class="credo-terms-simple-copy" style="font-size:0.84rem">
                    Acepto los <a href="/terminos" target="_blank" rel="noopener noreferrer" class="credo-terms-inline-link">Términos y Condiciones</a> de Credo.
                  </span>
                </label>
              ` : ''}

              ${errMsg ? `<div class="ev-err-banner" role="alert">${app.esc(errMsg)}</div>` : ''}

              ${!app.user ? `
                <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="evRequireLoginBtn">
                  Inicia sesión para confirmar tu pedido
                </button>
              ` : isFreeOrder ? `
                <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="evReserveComboBtn" ${busy ? 'disabled' : ''}>
                  ${busy ? 'Generando tu boleta QR…' : 'Confirmar Registro y Generar Boleta QR Gratis'}
                </button>
              ` : nativeApp ? `
                <p class="t-caption" style="margin:0 0 10px">Para completar el pago con tarjeta de forma segura, abriremos Credo Web con tu sesión iniciada.</p>
                <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="evWebHandoffBtn" ${busy ? 'disabled' : ''}>
                  ${busy ? 'Abriendo Credo Web…' : `Pagar en Credo Web · ${totalFormatted} ↗`}
                </button>
              ` : `
                <div class="ev-pay-btns" style="margin-top:0">
                  ${gateways.whop_ready ? `
                    <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="evPayComboCardBtn" ${busy ? 'disabled' : ''}>
                      ${busy ? 'Abriendo pasarela de pago…' : `Pagar con Tarjeta · ${totalFormatted}`}
                    </button>
                  ` : ''}
                  ${gateways.paypal_ready ? `
                    <button type="button" class="ev-paypal-mono-btn" id="evPayComboPaypalBtn" ${busy ? 'disabled' : ''}>
                      ${busy ? 'Conectando PayPal…' : `Pagar con PayPal · ${totalFormatted}`}
                    </button>
                  ` : ''}
                </div>
              `}
            </div>
          </div>
        `;

        eventDialog.querySelector('[data-close-dlg]')?.addEventListener('click', () => eventDialog.close());
        eventDialog.querySelector('#evBackToCartBtn')?.addEventListener('click', () => {
          comboStep = 'catalog';
          errMsg = '';
          renderDlg();
        });
        eventDialog.querySelector('#evQuoteAttendeeInp')?.addEventListener('input', (e) => {
          attendeeNameDraft = e.target.value;
        });
        eventDialog.querySelector('#evTermsChk')?.addEventListener('change', (e) => {
          termsAccepted = e.target.checked;
          errMsg = '';
        });
        eventDialog.querySelector('#evCouponInput')?.addEventListener('input', (e) => {
          couponDraft = e.target.value;
        });
        eventDialog.querySelector('#evApplyCouponBtn')?.addEventListener('click', () => {
          couponDraft = String(eventDialog.querySelector('#evCouponInput')?.value || couponDraft || '').trim();
          if (!couponDraft) { errMsg = 'Escribe un código promocional.'; renderDlg(); return; }
          fetchComboQuote({ moveToQuote: true });
        });
        eventDialog.querySelector('#evClearCouponBtn')?.addEventListener('click', () => {
          appliedCoupon = null;
          couponDraft = '';
          fetchComboQuote({ moveToQuote: true });
        });
        eventDialog.querySelector('#evRequireLoginBtn')?.addEventListener('click', () => {
          eventDialog.close();
          app.openAuthModal?.();
        });
        eventDialog.querySelector('#evWebHandoffBtn')?.addEventListener('click', async () => {
          busy = true;
          errMsg = '';
          renderDlg();
          try {
            await app.openWebWithSession({ next: 'event_checkout', event_id: ev.id, quantity: Math.max(1, quoteData.tickets_count || 1) });
            busy = false;
            renderDlg();
          } catch (err) {
            errMsg = err.message || 'No se pudo abrir Credo Web.';
            busy = false;
            renderDlg();
          }
        });
        eventDialog.querySelector('#evReserveComboBtn')?.addEventListener('click', async () => {
          busy = true;
          errMsg = '';
          renderDlg();
          try {
            const { cart_tiers, cart_addons } = buildCartArrays();
            const res = await app.api(`/api/v1/events/${ev.id}/reserve`, {
              method: 'POST',
              body: {
                cart_tiers,
                cart_addons,
                coupon_code: quoteData?.coupon?.code || '',
                quote_number: quoteData?.quote_number || '',
                attendee_name: attendeeNameDraft || app.user?.full_name || app.user?.username || '',
              },
            });
            if (res?.ticket) {
              myTickets = [res.ticket, ...myTickets.filter((x) => x.id !== res.ticket.id)];
              eventsData.my_tickets_count = Math.max(myTickets.length, Number(eventsData.my_tickets_count || 0) + 1);
              if (res.event) {
                eventsData.events = (eventsData.events || []).map((x) => (x.id === res.event.id ? res.event : x));
                if (eventsData.featured?.id === res.event.id) eventsData.featured = res.event;
              }
              updateTicketBadge();
              eventDialog.close();
              app.toast('¡Registro confirmado! Tu boleta QR incluye todo tu pedido.');
              openQrPassModal(res.ticket);
              render();
            }
          } catch (err) {
            errMsg = err.message || 'No se pudo completar tu registro.';
            busy = false;
            renderDlg();
          }
        });
        eventDialog.querySelector('#evPayComboCardBtn')?.addEventListener('click', async () => {
          if (!termsAccepted) {
            errMsg = 'Marca la casilla de Términos y Condiciones para continuar.';
            renderDlg();
            return;
          }
          busy = true;
          errMsg = '';
          renderDlg();
          try {
            const { cart_tiers, cart_addons } = buildCartArrays();
            const res = await app.api(`/api/v1/events/${ev.id}/checkout/whop`, {
              method: 'POST',
              body: {
                cart_tiers,
                cart_addons,
                coupon_code: quoteData?.coupon?.code || '',
                quote_number: quoteData?.quote_number || '',
                terms_accepted: true,
                attendee_name: attendeeNameDraft || app.user?.full_name || '',
              },
            });
            const safePurchaseUrl = safePaymentRedirectUrl(res?.purchase_url);
            if (safePurchaseUrl) {
              window.location.href = safePurchaseUrl;
              return;
            }
            throw new Error('No se recibió un enlace de pago válido.');
          } catch (err) {
            errMsg = err.message || 'No se pudo abrir la pasarela de pago.';
            busy = false;
            renderDlg();
          }
        });
        eventDialog.querySelector('#evPayComboPaypalBtn')?.addEventListener('click', async () => {
          if (!termsAccepted) {
            errMsg = 'Marca la casilla de Términos y Condiciones para continuar.';
            renderDlg();
            return;
          }
          busy = true;
          errMsg = '';
          renderDlg();
          try {
            const { cart_tiers, cart_addons } = buildCartArrays();
            const res = await app.api(`/api/v1/events/${ev.id}/checkout/paypal`, {
              method: 'POST',
              body: {
                cart_tiers,
                cart_addons,
                coupon_code: quoteData?.coupon?.code || '',
                quote_number: quoteData?.quote_number || '',
                terms_accepted: true,
                attendee_name: attendeeNameDraft || app.user?.full_name || '',
              },
            });
            const safeApproveUrl = safePaymentRedirectUrl(res?.approve_url);
            if (safeApproveUrl) {
              window.location.href = safeApproveUrl;
              return;
            }
            throw new Error('No se recibió un enlace de PayPal válido.');
          } catch (err) {
            errMsg = err.message || 'No se pudo iniciar PayPal.';
            busy = false;
            renderDlg();
          }
        });
        return;
      }

      // Step 1: Catalog & Cart Builder (Entradas + Categorías Personalizadas)
      eventDialog.innerHTML = `
        <div class="bento-dlg-head">
          <div style="min-width:0">
            <span class="ev-dlg-eyebrow">${app.esc(ev.badge_label || 'EVENTO OFICIAL')} · COMBO</span>
            <h1 id="evDlgHeading" style="margin:0;font-size:1.2rem;line-height:1.2">${app.esc(ev.title)}</h1>
            <span class="t-caption" style="display:block;margin-top:2px">${app.esc([ev.venue_name, ev.city].filter(Boolean).join(' · '))}</span>
          </div>
          <button type="button" class="bento-dlg-close" data-close-dlg aria-label="Cerrar">✕</button>
        </div>

        <div class="bento-dlg-body ev-combo-body">
          ${ev.cover_url ? `
            <div class="ev-sheet-hero">
              <img src="${app.esc(proxyImg(ev.cover_url))}" alt="${app.esc(ev.title)}" />
              <span class="bento-event-price${ev.is_free ? ' is-free' : ''}">${app.esc(formatPriceBadge(ev))}</span>
            </div>
          ` : ''}

          ${ev.description ? `<p class="ev-sheet-desc">${app.esc(ev.description)}</p>` : ''}

          <div class="ev-sheet-meta-grid">
            <div class="ev-meta-box">
              <span>Fecha y hora</span>
              <strong>${app.esc(formatEventFullDate(ev.starts_at))}</strong>
            </div>
            <div class="ev-meta-box">
              <span>Ubicación</span>
              <strong>${app.esc([ev.venue_name, ev.city].filter(Boolean).join(' · ') || 'Santo Domingo Este')}</strong>
              <a href="${app.esc(mapsUrl)}" target="_blank" rel="noopener noreferrer" class="ev-meta-link">Ver en Google Maps ↗</a>
            </div>
          </div>

          ${detailMyTickets.length > 0 ? `
            <div class="ev-owned-banner">
              <div>
                <strong>Ya tienes ${detailMyTickets.reduce((a, b) => a + Number(b.quantity || 1), 0)} boleta(s) QR registradas</strong>
                <span>Puedes ver tu QR o agregar extras adicionales al carrito.</span>
              </div>
              <button type="button" class="bento-tickets-cta bento-tickets-cta--sm" id="evViewOwnedQrBtn">Ver mi QR</button>
            </div>
          ` : ''}

          ${allCats.length > 1 ? `
            <div class="ev-cat-tabs" role="tablist" aria-label="Categorías del evento">
              <button type="button" class="explore-pill${comboCatFilter === 'all' ? ' is-active' : ''}" data-ccat="all">Todo</button>
              ${allCats.map((c) => `<button type="button" class="explore-pill${comboCatFilter === c ? ' is-active' : ''}" data-ccat="${app.esc(c)}">${app.esc(c)}</button>`).join('')}
            </div>
          ` : ''}

          ${tiers.length > 0 && (comboCatFilter === 'all' || comboCatFilter === 'Entradas') ? `
            <div class="loc-selector-card">
              <div class="loc-selector-head">
                <span>ENTRADAS / REGISTRO AL EVENTO</span>
                <span>Agrega al carrito</span>
              </div>
              <div class="loc-price-list">
                ${tiers
                  .map((t) => {
                    const inCart = Number(cartTiers.get(t.id) || 0);
                    const maxT = Math.min(Number(t.max_per_user || 6), t.remaining_seats !== null ? Math.max(0, t.remaining_seats) : 10);
                    return `
                      <div class="ev-cart-item-row${inCart > 0 ? ' is-in-cart' : ''}${t.sold_out ? ' is-soldout' : ''}">
                        <div class="ev-cart-item-info">
                          <strong>${app.esc(t.name)}</strong>
                          <span>${t.sold_out ? 'Agotada' : `${t.remaining_seats ?? '∞'} disp. · ${app.esc(t.gate_label || 'Puerta Principal')}`}</span>
                          ${t.description ? `<small>${app.esc(t.description)}</small>` : ''}
                        </div>
                        <div class="ev-cart-item-ctrl">
                          <strong class="loc-price-val">${t.is_free || Number(t.price_cents || 0) <= 0 ? 'Gratis' : fmtCur(t.price_cents)}</strong>
                          ${t.sold_out
                            ? `<span class="t-caption">Agotada</span>`
                            : inCart > 0
                              ? `<div class="ev-mini-stepper">
                                   <button type="button" data-ct-dec="${t.id}" aria-label="Quitar uno">−</button>
                                   <strong>${inCart}</strong>
                                   <button type="button" data-ct-inc="${t.id}" ${inCart >= maxT ? 'disabled' : ''} aria-label="Agregar uno">+</button>
                                 </div>`
                              : `<button type="button" class="ev-add-cart-btn" data-ct-inc="${t.id}">+ Agregar</button>`}
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            </div>
          ` : ''}

          ${customCats
            .filter((c) => comboCatFilter === 'all' || comboCatFilter === c)
            .map((catName) => {
              const catItems = addons.filter((a) => a.category_name === catName);
              return `
                <div class="loc-selector-card">
                  <div class="loc-selector-head">
                    <span>${app.esc(catName.toUpperCase())}</span>
                    <span>${catItems.length} ${catItems.length === 1 ? 'opción' : 'opciones'}</span>
                  </div>
                  <div class="loc-price-list">
                    ${catItems
                      .map((a) => {
                        const inCart = Number(cartAddons.get(a.id) || 0);
                        const maxA = Math.min(Number(a.max_per_order || 10), a.remaining_stock !== null ? Math.max(0, a.remaining_stock) : 20);
                        return `
                          <div class="ev-cart-item-row${inCart > 0 ? ' is-in-cart' : ''}${a.sold_out ? ' is-soldout' : ''}">
                            <div class="ev-cart-item-info">
                              <strong>${app.esc(a.name)}</strong>
                              ${a.description ? `<small>${app.esc(a.description)}</small>` : ''}
                              ${a.stock > 0 ? `<span>${a.sold_out ? 'Agotado' : `${a.remaining_stock} disponibles`}</span>` : ''}
                            </div>
                            <div class="ev-cart-item-ctrl">
                              <strong class="loc-price-val">${a.is_free || Number(a.price_cents || 0) <= 0 ? 'Gratis' : fmtCur(a.price_cents)}</strong>
                              ${a.sold_out
                                ? `<span class="t-caption">Agotado</span>`
                                : inCart > 0
                                  ? `<div class="ev-mini-stepper">
                                       <button type="button" data-ca-dec="${a.id}" aria-label="Quitar uno">−</button>
                                       <strong>${inCart}</strong>
                                       <button type="button" data-ca-inc="${a.id}" ${inCart >= maxA ? 'disabled' : ''} aria-label="Agregar uno">+</button>
                                     </div>`
                                  : `<button type="button" class="ev-add-cart-btn" data-ca-inc="${a.id}">+ Agregar</button>`}
                            </div>
                          </div>
                        `;
                      })
                      .join('')}
                  </div>
                </div>
              `;
            })
            .join('')}

          ${errMsg ? `<div class="ev-err-banner" role="alert">${app.esc(errMsg)}</div>` : ''}

          <!-- Sticky Cart Summary & Checkout Trigger -->
          <div class="ev-cart-dock">
            ${cart.preview.length > 0 ? `
              <div class="ev-cart-chips">
                ${cart.preview
                  .map(
                    (p) => `
                  <span class="ev-cart-chip">
                    ${app.esc(p.label)}
                    <button type="button" data-cart-rm="${app.esc(p.key)}" aria-label="Quitar ${app.esc(p.label)}">✕</button>
                  </span>
                `
                  )
                  .join('')}
              </div>
            ` : ''}
            <div class="ev-cart-dock-row">
              <div>
                <span class="t-caption" style="display:block">${cart.count === 0 ? 'Tu carrito está vacío' : `${cart.count} ${cart.count === 1 ? 'artículo' : 'artículos'} en el carrito`}</span>
                <strong>${cart.count === 0 ? 'Selecciona tu entrada y extras' : cart.subtotalCents <= 0 ? 'GRATIS (Registro QR)' : fmtCur(cart.subtotalCents)}</strong>
              </div>
              <button type="button" class="bento-tickets-cta" id="evGoQuoteBtn" ${cart.count === 0 || quoteBusy ? 'disabled' : ''}>
                ${quoteBusy ? 'Generando cotización…' : 'Checkout · Cotización →'}
              </button>
            </div>
          </div>
        </div>
      `;

      eventDialog.querySelector('[data-close-dlg]')?.addEventListener('click', () => eventDialog.close());
      eventDialog.querySelector('#evViewOwnedQrBtn')?.addEventListener('click', () => {
        eventDialog.close();
        if (detailMyTickets[0]) openQrPassModal(detailMyTickets[0]);
      });
      eventDialog.querySelectorAll('[data-ccat]').forEach((b) =>
        b.addEventListener('click', () => {
          comboCatFilter = b.dataset.ccat;
          renderDlg();
        })
      );
      eventDialog.querySelectorAll('[data-ct-inc]').forEach((b) =>
        b.addEventListener('click', () => {
          const tid = Number(b.dataset.ctInc);
          const t = tiers.find((x) => x.id === tid);
          if (!t || t.sold_out) return;
          const maxT = Math.min(Number(t.max_per_user || 6), t.remaining_seats !== null ? Math.max(0, t.remaining_seats) : 10);
          const next = Math.min(maxT, Number(cartTiers.get(tid) || 0) + 1);
          cartTiers.set(tid, next);
          quoteData = null;
          errMsg = '';
          renderDlg();
        })
      );
      eventDialog.querySelectorAll('[data-ct-dec]').forEach((b) =>
        b.addEventListener('click', () => {
          const tid = Number(b.dataset.ctDec);
          const next = Math.max(0, Number(cartTiers.get(tid) || 0) - 1);
          if (next <= 0) cartTiers.delete(tid);
          else cartTiers.set(tid, next);
          quoteData = null;
          errMsg = '';
          renderDlg();
        })
      );
      eventDialog.querySelectorAll('[data-ca-inc]').forEach((b) =>
        b.addEventListener('click', () => {
          const aid = Number(b.dataset.caInc);
          const a = addons.find((x) => x.id === aid);
          if (!a || a.sold_out) return;
          const maxA = Math.min(Number(a.max_per_order || 10), a.remaining_stock !== null ? Math.max(0, a.remaining_stock) : 20);
          const next = Math.min(maxA, Number(cartAddons.get(aid) || 0) + 1);
          cartAddons.set(aid, next);
          quoteData = null;
          errMsg = '';
          renderDlg();
        })
      );
      eventDialog.querySelectorAll('[data-ca-dec]').forEach((b) =>
        b.addEventListener('click', () => {
          const aid = Number(b.dataset.caDec);
          const next = Math.max(0, Number(cartAddons.get(aid) || 0) - 1);
          if (next <= 0) cartAddons.delete(aid);
          else cartAddons.set(aid, next);
          quoteData = null;
          errMsg = '';
          renderDlg();
        })
      );
      eventDialog.querySelectorAll('[data-cart-rm]').forEach((b) =>
        b.addEventListener('click', () => {
          const [kind, idStr] = String(b.dataset.cartRm || '').split(':');
          const idNum = Number(idStr);
          if (kind === 't') cartTiers.delete(idNum);
          else if (kind === 'a') cartAddons.delete(idNum);
          quoteData = null;
          errMsg = '';
          renderDlg();
        })
      );
      eventDialog.querySelector('#evGoQuoteBtn')?.addEventListener('click', () => fetchComboQuote({ moveToQuote: true }));
    };

    const renderPreregDlg = () => {
      const mapsUrl =
        ev.latitude != null && ev.longitude != null
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${ev.latitude},${ev.longitude}`)}`
          : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([ev.venue_name, ev.address, ev.city].filter(Boolean).join(', '))}`;
      const interestCandidates = [
        ...tiers.map((t) => t.name),
        ...addons.map((a) => `${a.name} (${a.category_name})`),
      ].slice(0, 12);

      eventDialog.innerHTML = `
        <div class="bento-dlg-head">
          <div style="min-width:0">
            <span class="ev-dlg-eyebrow">PRE-REGISTRO OFICIAL · SIN QR AÚN</span>
            <h1 id="evDlgHeading" style="margin:0;font-size:1.2rem;line-height:1.2">${app.esc(ev.title)}</h1>
            <span class="t-caption" style="display:block;margin-top:2px">${app.esc([ev.venue_name, ev.city].filter(Boolean).join(' · '))}</span>
          </div>
          <button type="button" class="bento-dlg-close" data-close-dlg aria-label="Cerrar">✕</button>
        </div>

        <div class="bento-dlg-body">
          ${ev.cover_url ? `
            <div class="ev-sheet-hero">
              <img src="${app.esc(proxyImg(ev.cover_url))}" alt="${app.esc(ev.title)}" />
              <span class="bento-event-price is-free">Pre-Registro</span>
            </div>
          ` : ''}

          ${ev.description ? `<p class="ev-sheet-desc">${app.esc(ev.description)}</p>` : ''}

          <div class="ev-sheet-meta-grid">
            <div class="ev-meta-box">
              <span>Fecha y hora</span>
              <strong>${app.esc(formatEventFullDate(ev.starts_at))}</strong>
            </div>
            <div class="ev-meta-box">
              <span>Ubicación</span>
              <strong>${app.esc([ev.venue_name, ev.city].filter(Boolean).join(' · ') || 'Por confirmar')}</strong>
              <a href="${app.esc(mapsUrl)}" target="_blank" rel="noopener noreferrer" class="ev-meta-link">Ver en Google Maps ↗</a>
            </div>
          </div>

          <div class="ev-prereg-info-card">
            <strong>Pre-registro prioritario (todavía no genera boleta QR)</strong>
            <p>Al pre-registrarte quedas en la lista oficial de este evento. Te notificaremos por correo y dentro de Credo apenas se abra el registro real de boletas, la venta de kits/extras o cualquier comunicado importante.</p>
          </div>

          ${myPrereg ? `
            <div class="ev-prereg-done-card" role="status">
              <span class="ev-prereg-check">✓</span>
              <div>
                <strong>¡Ya estás pre-registrado/a!</strong>
                <p>Registrado como <b>${app.esc(myPrereg.full_name || preregName)}</b> (${app.esc(myPrereg.email || preregEmail)}). Todavía no se emite pase QR oficial; recibirás un aviso directo para entrar al checkout cuando abramos el registro y los kits.</p>
              </div>
            </div>
          ` : `
            <form id="evPreregForm" class="ev-checkout-box ev-prereg-form">
              <label class="org-field">
                <span>Nombre completo *</span>
                <input id="evPrName" type="text" required autocomplete="name" value="${app.esc(preregName)}" placeholder="Tu nombre y apellido" />
              </label>
              <label class="org-field">
                <span>Correo electrónico (para avisos y lanzamiento) *</span>
                <input id="evPrEmail" type="email" required autocomplete="email" value="${app.esc(preregEmail)}" placeholder="tu@correo.com" />
              </label>
              <label class="org-field">
                <span>Teléfono (opcional)</span>
                <input id="evPrPhone" type="tel" autocomplete="tel" value="${app.esc(preregPhone)}" placeholder="809-000-0000" />
              </label>

              ${interestCandidates.length > 0 ? `
                <div class="ev-prereg-interests">
                  <span class="t-caption" style="display:block;margin-bottom:6px;font-weight:700">¿Qué te interesa apartar cuando abramos? (opcional)</span>
                  <div class="ev-prereg-chips">
                    ${interestCandidates
                      .map(
                        (lbl) => `
                      <button type="button" class="ev-prereg-chip${preregInterests.has(lbl) ? ' is-on' : ''}" aria-pressed="${preregInterests.has(lbl) ? 'true' : 'false'}" data-pr-int="${app.esc(lbl)}">${app.esc(lbl)}</button>
                    `
                      )
                      .join('')}
                  </div>
                </div>
              ` : ''}

              ${errMsg ? `<div class="ev-err-banner" role="alert">${app.esc(errMsg)}</div>` : ''}

              <button type="submit" class="bento-tickets-cta bento-tickets-cta--block" id="evPrSubmitBtn" ${preregBusy ? 'disabled' : ''}>
                ${preregBusy ? 'Guardando pre-registro…' : 'Confirmar Pre-Registro Gratis'}
              </button>
            </form>
          `}
        </div>
      `;

      eventDialog.querySelector('[data-close-dlg]')?.addEventListener('click', () => eventDialog.close());
      eventDialog.querySelector('#evPrName')?.addEventListener('input', (e) => { preregName = e.target.value; });
      eventDialog.querySelector('#evPrEmail')?.addEventListener('input', (e) => { preregEmail = e.target.value; });
      eventDialog.querySelector('#evPrPhone')?.addEventListener('input', (e) => { preregPhone = e.target.value; });
      eventDialog.querySelectorAll('[data-pr-int]').forEach((b) =>
        b.addEventListener('click', () => {
          const val = b.dataset.prInt;
          if (preregInterests.has(val)) preregInterests.delete(val);
          else preregInterests.add(val);
          const isOn = preregInterests.has(val);
          b.classList.toggle('is-on', isOn);
          b.setAttribute('aria-pressed', isOn ? 'true' : 'false');
        })
      );
      eventDialog.querySelector('#evPreregForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        preregName = String(eventDialog.querySelector('#evPrName')?.value || '').trim();
        preregEmail = String(eventDialog.querySelector('#evPrEmail')?.value || '').trim();
        preregPhone = String(eventDialog.querySelector('#evPrPhone')?.value || '').trim();
        preregBusy = true;
        errMsg = '';
        renderDlg();
        try {
          const r = await app.api(`/api/v1/events/${ev.id}/preregister`, {
            method: 'POST',
            body: {
              full_name: preregName,
              email: preregEmail,
              phone: preregPhone,
              interested_items: [...preregInterests],
            },
          });
          myPrereg = r?.preregistration || { full_name: preregName, email: preregEmail };
          app.toast(r?.already_registered ? 'Tu pre-registro ya estaba activo y fue actualizado.' : '¡Pre-registro confirmado! Revisa tu correo.');
        } catch (err) {
          errMsg = err.message || 'No se pudo completar el pre-registro.';
        } finally {
          preregBusy = false;
          renderDlg();
        }
      });
    };

    const renderDlg = () => {
      if (!ev) {
        eventDialog.innerHTML = `
          <div class="bento-dlg-head">
            <h1 id="evDlgHeading">Cargando evento…</h1>
            <button type="button" class="bento-dlg-close" data-close-dlg aria-label="Cerrar">✕</button>
          </div>
          <div class="bento-dlg-body"><div class="skeleton" style="height:220px;border-radius:18px"></div></div>
        `;
        return;
      }

      if (ev.registration_phase === 'preregister') {
        renderPreregDlg();
        return;
      }

      if (isComboMode()) {
        renderComboDlg();
        return;
      }

      const selTier = getSelectedTier();
      const activeSoldOut = selTier ? Boolean(selTier.sold_out) : Boolean(ev.sold_out);
      const remSeats = selTier ? selTier.remaining_seats : ev.remaining_seats;
      const maxPer = selTier ? Number(selTier.max_per_user || 6) : Number(ev.max_per_user || 6);
      const maxQty = Math.min(maxPer, remSeats !== null ? Math.max(1, remSeats) : 6);
      if (qty > maxQty) qty = maxQty;

      const unitCents = selTier ? Number(selTier.price_cents || 0) : (ev.is_free ? 0 : Number(ev.price_cents || 0));
      const subtotalCents = unitCents * qty;
      const discountCents = computeDiscount(subtotalCents);
      const totalCents = Math.max(0, subtotalCents - discountCents);
      const isFreeOrder = totalCents <= 0;
      const cur = String(ev.currency || 'DOP').toUpperCase();
      const isDop = cur === 'DOP';
      const fmtCur = (c) => formatMoneyVal(c, cur);
      const totalFormatted = isFreeOrder ? 'GRATIS' : fmtCur(totalCents);
      const usdCentsApprox = !isFreeOrder && isDop ? Math.max(100, Math.round(totalCents / (fxRate >= 40 ? fxRate : 61.5))) : totalCents;
      const usdApproxStr = `$${(usdCentsApprox / 100).toFixed(2)} USD`;
      const mapsUrl =
        ev.latitude != null && ev.longitude != null
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${ev.latitude},${ev.longitude}`)}`
          : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([ev.venue_name, ev.address, ev.city].filter(Boolean).join(', '))}`;
      const nativeApp = isMobileNativeApp(app);

      eventDialog.innerHTML = `
        <div class="bento-dlg-head">
          <div style="min-width:0">
            <span class="ev-dlg-eyebrow">${app.esc(ev.badge_label || 'EVENTO OFICIAL')}</span>
            <h1 id="evDlgHeading" style="margin:0;font-size:1.2rem;line-height:1.2">${app.esc(ev.title)}</h1>
            <span class="t-caption" style="display:block;margin-top:2px">${app.esc([ev.venue_name, ev.city].filter(Boolean).join(' · '))}</span>
          </div>
          <button type="button" class="bento-dlg-close" data-close-dlg aria-label="Cerrar">✕</button>
        </div>

        <div class="bento-dlg-body">
          ${ev.cover_url ? `
            <div class="ev-sheet-hero">
              <img src="${app.esc(proxyImg(ev.cover_url))}" alt="${app.esc(ev.title)}" />
              <span class="bento-event-price${ev.is_free ? ' is-free' : ''}">${app.esc(formatPriceBadge(ev))}</span>
            </div>
          ` : ''}

          ${tiers.length > 0 ? `
            <div class="loc-selector-card">
              <div class="loc-selector-head">
                <span>LOCALIDADES &amp; PRECIOS</span>
                <span>${tiers.length} ${tiers.length === 1 ? 'opción' : 'opciones'}</span>
              </div>
              <div class="loc-price-list">
                ${tiers.map((t) => {
                  const isSel = selTier?.id === t.id;
                  return `
                    <button type="button" class="loc-price-row${isSel ? ' is-selected' : ''}${t.sold_out ? ' is-soldout' : ''}" data-loc-tier="${t.id}" ${t.sold_out ? 'disabled' : ''}>
                      <div class="loc-price-left">
                        <span class="loc-radio-dot" aria-hidden="true">${isSel ? '✓' : ''}</span>
                        <div>
                          <strong>${app.esc(t.name)}</strong>
                          <span>${t.sold_out ? 'Agotada' : `${t.remaining_seats ?? '∞'} disponibles · ${app.esc(t.gate_label || 'Puerta Principal')}`}</span>
                        </div>
                      </div>
                      <strong class="loc-price-val">${t.is_free || Number(t.price_cents || 0) <= 0 ? 'Gratis' : fmtCur(t.price_cents)}</strong>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}

          ${ev.description ? `<p class="ev-sheet-desc">${app.esc(ev.description)}</p>` : ''}

          <div class="ev-sheet-meta-grid">
            <div class="ev-meta-box">
              <span>Fecha y hora</span>
              <strong>${app.esc(formatEventFullDate(ev.starts_at))}</strong>
            </div>
            <div class="ev-meta-box">
              <span>Ubicación</span>
              <strong>${app.esc([ev.venue_name, ev.city].filter(Boolean).join(' · ') || 'Santo Domingo Este')}</strong>
              ${ev.address ? `<small>${app.esc(ev.address)}</small>` : ''}
              <a href="${app.esc(mapsUrl)}" target="_blank" rel="noopener noreferrer" class="ev-meta-link">Ver en Google Maps ↗</a>
            </div>
          </div>

          ${detailMyTickets.length > 0 ? `
            <div class="ev-owned-banner">
              <div>
                <strong>Ya tienes ${detailMyTickets.reduce((a, b) => a + Number(b.quantity || 1), 0)} boleta(s) QR para este evento</strong>
                <span>Muéstralas en la entrada para acceso rápido.</span>
              </div>
              <button type="button" class="bento-tickets-cta bento-tickets-cta--sm" id="evViewOwnedQrBtn">Ver mi QR</button>
            </div>
          ` : ''}

          ${activeSoldOut ? `
            <div class="ev-checkout-box">
              <strong>Localidad agotada</strong>
              <p class="t-caption" style="margin:4px 0 0">Selecciona otra localidad disponible de la lista.</p>
            </div>
          ` : `
            <div class="ev-checkout-box">
              <div class="ev-qty-row">
                <div>
                  <strong>Cantidad de boletas${selTier ? ` · ${app.esc(selTier.name)}` : ''}</strong>
                  <span class="t-caption" style="display:block">${remSeats !== null ? `${remSeats} disponibles · Máx. ${maxPer}` : `Máximo ${maxPer} por cuenta`}</span>
                </div>
                <div class="ev-stepper">
                  <button type="button" id="evQtyDec" ${qty <= 1 || busy ? 'disabled' : ''} aria-label="Menos">−</button>
                  <strong aria-live="polite">${qty}</strong>
                  <button type="button" id="evQtyInc" ${qty >= maxQty || busy ? 'disabled' : ''} aria-label="Más">+</button>
                </div>
              </div>

              ${subtotalCents > 0 ? `
                <div class="ev-promo-wrap">
                  <div class="ev-promo-input-row">
                    <input type="text" id="evCouponInput" placeholder="Código promocional (ej. CREDO10)" value="${app.esc(couponDraft)}" autocomplete="off" />
                    <button type="button" id="evApplyCouponBtn" ${couponBusy ? 'disabled' : ''}>${couponBusy ? '…' : 'Aplicar'}</button>
                  </div>
                  ${appliedCoupon ? `
                    <div class="ev-promo-chip">
                      <span>${app.esc(appliedCoupon.label)}</span>
                      <button type="button" id="evClearCouponBtn" aria-label="Quitar código">✕</button>
                    </div>
                  ` : ''}
                </div>

                <div class="ev-receipt">
                  <div class="ev-receipt-line"><span>Subtotal (${qty} × ${fmtCur(unitCents)})</span><span>${fmtCur(subtotalCents)}</span></div>
                  ${discountCents > 0 ? `<div class="ev-receipt-line is-disc"><span>Descuento (${app.esc(appliedCoupon?.code || '')})</span><span>−${fmtCur(discountCents)}</span></div>` : ''}
                </div>
              ` : ''}

              <div class="ev-total-row">
                <span>Total</span>
                <strong>${app.esc(totalFormatted)}</strong>
              </div>
              ${!isFreeOrder && isDop ? `
                <div class="ev-fx-note">
                  <span>Cargo procesado en USD (tarjeta / PayPal)</span>
                  <strong>${app.esc(usdApproxStr)} · Tasa RD$${fxRate.toFixed(2)}</strong>
                </div>
              ` : ''}

              ${!isFreeOrder ? `
                <label class="credo-terms-simple-row" style="margin:12px 0">
                  <input type="checkbox" id="evTermsChk" class="credo-terms-circle-check" ${termsAccepted ? 'checked' : ''} />
                  <span class="credo-terms-simple-copy" style="font-size:0.84rem">
                    Acepto los <a href="/terminos" target="_blank" rel="noopener noreferrer" class="credo-terms-inline-link">Términos y Condiciones</a> de Credo.
                  </span>
                </label>
              ` : ''}

              ${errMsg ? `<div class="ev-err-banner" role="alert">${app.esc(errMsg)}</div>` : ''}

              ${!app.user ? `
                <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="evRequireLoginBtn">
                  Inicia sesión para obtener tu boleta QR
                </button>
              ` : isFreeOrder ? `
                <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="evReserveFreeBtn" ${busy ? 'disabled' : ''}>
                  ${busy ? 'Generando tu boleta QR…' : `Reservar ${qty} ${qty === 1 ? 'boleta' : 'boletas'} QR Gratis`}
                </button>
              ` : nativeApp ? `
                <p class="t-caption" style="margin:0 0 10px">Para completar la compra de forma segura, abriremos Credo Web con tu sesión iniciada.</p>
                <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="evWebHandoffBtn" ${busy ? 'disabled' : ''}>
                  ${busy ? 'Abriendo Credo Web…' : `Comprar en Credo Web · ${totalFormatted} ↗`}
                </button>
              ` : `
                <div class="ev-pay-btns">
                  ${gateways.whop_ready ? `
                    <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="evPayCardBtn" ${busy ? 'disabled' : ''}>
                      ${busy ? 'Iniciando pago…' : `Pagar con Tarjeta · ${totalFormatted}`}
                    </button>
                  ` : ''}
                  ${gateways.paypal_ready ? `
                    <button type="button" class="ev-paypal-mono-btn" id="evPayPaypalBtn" ${busy ? 'disabled' : ''}>
                      ${busy ? 'Conectando PayPal…' : `Pagar con PayPal`}
                    </button>
                  ` : ''}
                </div>
              `}
            </div>
          `}
        </div>
      `;

      eventDialog.querySelector('[data-close-dlg]')?.addEventListener('click', () => eventDialog.close());
      eventDialog.querySelectorAll('[data-loc-tier]').forEach((el) => {
        el.addEventListener('click', () => {
          const tid = Number(el.dataset.locTier);
          const target = tiers.find((x) => x.id === tid);
          if (!target || target.sold_out) return;
          selectedTierId = tid;
          errMsg = '';
          renderDlg();
        });
      });
      eventDialog.querySelector('#evQtyDec')?.addEventListener('click', () => { qty = Math.max(1, qty - 1); errMsg = ''; renderDlg(); });
      eventDialog.querySelector('#evQtyInc')?.addEventListener('click', () => { qty = Math.min(maxQty, qty + 1); errMsg = ''; renderDlg(); });
      eventDialog.querySelector('#evTermsChk')?.addEventListener('change', (e) => { termsAccepted = e.target.checked; errMsg = ''; });
      eventDialog.querySelector('#evCouponInput')?.addEventListener('input', (e) => { couponDraft = e.target.value; });
      eventDialog.querySelector('#evClearCouponBtn')?.addEventListener('click', () => { appliedCoupon = null; couponDraft = ''; errMsg = ''; renderDlg(); });
      eventDialog.querySelector('#evApplyCouponBtn')?.addEventListener('click', async () => {
        const code = String(eventDialog.querySelector('#evCouponInput')?.value || couponDraft || '').trim();
        if (!code) { errMsg = 'Escribe un código promocional.'; renderDlg(); return; }
        couponBusy = true;
        errMsg = '';
        renderDlg();
        try {
          const r = await app.api(`/api/v1/events/${ev.id}/validate-coupon`, {
            method: 'POST',
            body: { code, tier_id: selTier?.id || null, quantity: qty },
          });
          appliedCoupon = r;
          couponDraft = r.code;
        } catch (err) {
          appliedCoupon = null;
          errMsg = err.message || 'Código promocional inválido.';
        } finally {
          couponBusy = false;
          renderDlg();
        }
      });

      eventDialog.querySelector('#evViewOwnedQrBtn')?.addEventListener('click', () => {
        eventDialog.close();
        if (detailMyTickets[0]) openQrPassModal(detailMyTickets[0]);
      });

      eventDialog.querySelector('#evRequireLoginBtn')?.addEventListener('click', () => {
        eventDialog.close();
        app.openAuthModal?.();
      });

      eventDialog.querySelector('#evReserveFreeBtn')?.addEventListener('click', async () => {
        busy = true;
        errMsg = '';
        renderDlg();
        try {
          const res = await app.api(`/api/v1/events/${ev.id}/reserve`, {
            method: 'POST',
            body: {
              quantity: qty,
              tier_id: selTier?.id || null,
              coupon_code: appliedCoupon?.code || '',
              attendee_name: app.user?.full_name || app.user?.username || '',
            },
          });
          if (res?.ticket) {
            myTickets = [res.ticket, ...myTickets.filter((x) => x.id !== res.ticket.id)];
            eventsData.my_tickets_count = Math.max(myTickets.length, Number(eventsData.my_tickets_count || 0) + 1);
            if (res.event) {
              eventsData.events = (eventsData.events || []).map((x) => (x.id === res.event.id ? res.event : x));
              if (eventsData.featured?.id === res.event.id) eventsData.featured = res.event;
            }
            updateTicketBadge();
            eventDialog.close();
            app.toast('¡Boleta QR reservada y enviada a tu correo!');
            openQrPassModal(res.ticket);
            render();
          }
        } catch (err) {
          errMsg = err.message || 'No se pudo completar la reserva.';
          busy = false;
          renderDlg();
        }
      });

      eventDialog.querySelector('#evWebHandoffBtn')?.addEventListener('click', async () => {
        busy = true;
        errMsg = '';
        renderDlg();
        try {
          await app.openWebWithSession({ next: 'event_checkout', event_id: ev.id, quantity: qty });
          busy = false;
          renderDlg();
        } catch (err) {
          errMsg = err.message || 'No se pudo abrir Credo Web.';
          busy = false;
          renderDlg();
        }
      });

      eventDialog.querySelector('#evPayCardBtn')?.addEventListener('click', async () => {
        if (!termsAccepted) {
          errMsg = 'Marca la casilla de Términos y Condiciones para continuar.';
          renderDlg();
          return;
        }
        busy = true;
        errMsg = '';
        renderDlg();
        try {
          const res = await app.api(`/api/v1/events/${ev.id}/checkout/whop`, {
            method: 'POST',
            body: {
              quantity: qty,
              tier_id: selTier?.id || null,
              coupon_code: appliedCoupon?.code || '',
              terms_accepted: true,
              attendee_name: app.user?.full_name || '',
            },
          });
          const safePurchaseUrl = safePaymentRedirectUrl(res?.purchase_url);
          if (safePurchaseUrl) {
            window.location.href = safePurchaseUrl;
            return;
          }
          throw new Error('No se recibió un enlace de pago válido.');
        } catch (err) {
          errMsg = err.message || 'No se pudo iniciar el pago con tarjeta.';
          busy = false;
          renderDlg();
        }
      });

      eventDialog.querySelector('#evPayPaypalBtn')?.addEventListener('click', async () => {
        if (!termsAccepted) {
          errMsg = 'Marca la casilla de Términos y Condiciones para continuar.';
          renderDlg();
          return;
        }
        busy = true;
        errMsg = '';
        renderDlg();
        try {
          const res = await app.api(`/api/v1/events/${ev.id}/checkout/paypal`, {
            method: 'POST',
            body: {
              quantity: qty,
              tier_id: selTier?.id || null,
              coupon_code: appliedCoupon?.code || '',
              terms_accepted: true,
              attendee_name: app.user?.full_name || '',
            },
          });
          const safeApproveUrl = safePaymentRedirectUrl(res?.approve_url);
          if (safeApproveUrl) {
            window.location.href = safeApproveUrl;
            return;
          }
          throw new Error('No se recibió un enlace de PayPal válido.');
        } catch (err) {
          errMsg = err.message || 'No se pudo iniciar el pago con PayPal.';
          busy = false;
          renderDlg();
        }
      });
    };

    renderDlg();
    if (!eventDialog.open) eventDialog.showModal();

    try {
      const detail = await app.api(`/api/v1/events/${eventId}`, { noCache: true });
      if (detail?.event) ev = detail.event;
      tiers = Array.isArray(detail?.tiers) ? detail.tiers : (ev?.tiers || []);
      addons = Array.isArray(detail?.addons) ? detail.addons : (ev?.addons || []);
      if (!tiers.some((t) => t.id === Number(selectedTierId))) {
        selectedTierId = tiers.find((t) => !t.sold_out)?.id || tiers[0]?.id || null;
      }
      detailMyTickets = detail?.my_tickets || [];
      myPrereg = detail?.my_preregistration || null;
      if (detail?.gateways) gateways = detail.gateways;
      if (Number(detail?.fx_rate_dop_per_usd) >= 40) fxRate = Number(detail.fx_rate_dop_per_usd);
      renderDlg();
    } catch (err) {
      errMsg = err.message || 'No se pudo cargar el detalle del evento.';
      renderDlg();
    }
  }

  function openQrPassModal(ticket) {
    if (!ticket) return;
    const isUsed = ticket.status === 'checked_in';
    const mapsHref = buildGoogleMapsPlaceUrl({
      latitude: ticket.event?.latitude,
      longitude: ticket.event?.longitude,
      name: ticket.event?.venue_name || ticket.event?.title,
      address: ticket.event?.address,
      city: ticket.event?.city,
    });
    qrDialog.innerHTML = `
      <div class="bento-dlg-head">
        <h1 id="qrDlgHeading" style="margin:0;font-size:1.1rem">Mi Boleta</h1>
        <button type="button" class="bento-dlg-close" data-close-qr aria-label="Cerrar">✕</button>
      </div>
      <div class="bento-dlg-body">
        <div class="qr-pass-card">
          <div class="qr-pass-top">
            <span class="ticket-status-pill ticket-status-pill--${isUsed ? 'used' : 'valid'}">
              ${isUsed ? '✓ YA ESCANEADA' : '● VÁLIDA EN PUERTA'}
            </span>
            <span class="qr-pass-qty">${ticket.quantity} ${Number(ticket.quantity) === 1 ? 'ENTRADA' : 'ENTRADAS'}</span>
          </div>
          <h2 class="qr-pass-title">${app.esc(ticket.event?.title || 'Evento Credo')}</h2>
          <p class="qr-pass-sub">${app.esc([ticket.event?.venue_name, formatEventShortDate(ticket.event?.starts_at), ticket.event?.city].filter(Boolean).join(' · '))}</p>

          <div class="qr-pass-meta-grid">
            <div><span>LOCALIDAD</span><strong>${app.esc(ticket.tier_name || 'General')}</strong></div>
            <div><span>PUERTA</span><strong>${app.esc(ticket.gate_label || 'Puerta Principal')}</strong></div>
            <div><span>TITULAR</span><strong>${app.esc(ticket.attendee_name || app.user?.full_name || 'Asistente Credo')}</strong></div>
            <div><span>${ticket.quote_number ? 'COTIZACIÓN' : 'ORDEN'}</span><strong>${app.esc(ticket.quote_number || `#${String(ticket.id || '0000')}`)}</strong></div>
          </div>

          ${Array.isArray(ticket.order_items) && ticket.order_items.length > 0 ? `
            <div class="qr-order-items">
              <div class="qr-order-items-head">Tu pedido completo (incluido en el QR)</div>
              ${ticket.order_items
                .map(
                  (it) => `
                <div class="qr-order-item-row">
                  <span><strong>${Number(it.quantity || 1)}×</strong> ${app.esc(it.name)} <em>${app.esc(it.category || '')}</em></span>
                  <span>${Number(it.total_cents || 0) <= 0 ? 'Gratis' : formatMoneyVal(it.total_cents, ticket.currency || 'DOP')}</span>
                </div>
              `
                )
                .join('')}
            </div>
          ` : ''}

          <div class="qr-pass-tear" aria-hidden="true"></div>

          <div class="qr-pass-canvas" aria-label="Código QR oficial de entrada">
            ${renderQrSvgImg(ticket.qr_svg, `<div style="padding:36px;color:#000;font-family:monospace">${app.esc(ticket.ticket_code)}</div>`)}
          </div>

          <div class="qr-pass-code">${app.esc(ticket.ticket_code)}</div>
          <div class="qr-pass-actions">
            <button type="button" class="bento-tickets-cta bento-tickets-cta--block" id="qrDownloadInvBtn">
              ↓ Descargar Invoice PDF (Boleta)
            </button>
            <button type="button" class="ev-paypal-mono-btn" id="qrPrintBtn">
              Imprimir Boleta
            </button>
          </div>
          <a href="${app.esc(mapsHref)}" target="_blank" rel="noopener noreferrer" class="qr-pass-maps-link">
            Ver ubicación en Google Maps ↗
          </a>
        </div>
      </div>
    `;
    qrDialog.querySelector('[data-close-qr]')?.addEventListener('click', () => qrDialog.close());
    qrDialog.querySelector('#qrDownloadInvBtn')?.addEventListener('click', async () => {
      const btn = qrDialog.querySelector('#qrDownloadInvBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Generando Invoice PDF…';
      }
      try {
        const tok = app.token || localStorage.getItem('credo-token') || '';
        const res = await fetch(`/api/v1/events/tickets/${ticket.id}/invoice.pdf`, {
          headers: { Authorization: `Bearer ${tok}` },
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || 'No se pudo descargar el invoice PDF.');
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Credo-Invoice-Boleta-${ticket.ticket_code || ticket.id}.pdf`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        app.toast('Invoice PDF de tu boleta descargado.');
      } catch (err) {
        app.toast(err.message || 'No se pudo descargar el invoice.');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '↓ Descargar Invoice PDF (Boleta)';
        }
      }
    });
    qrDialog.querySelector('#qrPrintBtn')?.addEventListener('click', () => {
      try { window.print(); } catch { app.toast('Toma captura de tu pase QR para mostrarlo en puerta.'); }
    });
    if (!qrDialog.open) qrDialog.showModal();
  }

  async function openMyTicketsWallet() {
    if (!app.user) {
      app.toast('Inicia sesión para ver tus boletas QR.');
      app.openAuthModal?.();
      return;
    }
    if (!myTicketsLoaded) {
      try {
        const res = await app.api('/api/v1/events/my-tickets', { noCache: true });
        myTickets = res?.tickets || [];
        myTicketsLoaded = true;
        updateTicketBadge();
      } catch {}
    }
    if (myTickets.length === 1) {
      openQrPassModal(myTickets[0]);
      return;
    }
    activeFilter = 'events';
    render();
    if (myTickets.length === 0) {
      app.toast('Aún no tienes boletas. Elige un evento para reservar tu QR.');
    }
  }

  function openInteractiveRadarModal() {
    let radarCat = 'all';
    let radarRadius = 250;

    const getAllMarkers = () => {
      const refPos = radarData.center || { lat: 18.4789, lng: -69.905 };
      const combined = [...(radarData.events || []), ...(radarData.places || [])].map((m) => ({
        ...m,
        distance_km: Number(haversineKm(refPos.lat, refPos.lng, m.latitude, m.longitude).toFixed(1)),
      }));
      return combined
        .filter((m) => {
          if (radarCat === 'events' && m.kind !== 'event') return false;
          if (radarCat === 'places' && m.kind !== 'place') return false;
          if (radarRadius < 500 && m.distance_km > radarRadius) return false;
          return true;
        })
        .sort((a, b) => a.distance_km - b.distance_km);
    };

    radarDialog.innerHTML = `
      <div class="radar-dlg-shell">
        <div class="radar-dlg-top">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <h1 id="radarDlgHeading" style="margin:0;font-size:1.1rem">Radar · Iglesias y actividades</h1>
            <button type="button" class="bento-dlg-close" id="radarDlgClose" aria-label="Cerrar radar">✕</button>
          </div>
          <div class="radar-dlg-controls">
            <div class="radar-chip-row" role="tablist" aria-label="Tipo de marcador">
              <button type="button" class="explore-pill is-active" data-rcat="all">Todos</button>
              <button type="button" class="explore-pill" data-rcat="events">🎟 Eventos</button>
              <button type="button" class="explore-pill" data-rcat="places">✝ Iglesias</button>
            </div>
            <div class="radar-radius-row">
              <select id="radarRadiusSel" aria-label="Radio de búsqueda">
                <option value="15">15 km</option>
                <option value="50">50 km</option>
                <option value="250" selected>250 km</option>
                <option value="9999">Todo el país</option>
              </select>
            </div>
          </div>
        </div>

        <div class="radar-dlg-map-wrap">
          <div id="radarInteractiveHost" class="radar-interactive-host"></div>
          <div class="radar-zoom-stack">
            <button type="button" id="radarZoomIn" aria-label="Acercar">+</button>
            <button type="button" id="radarZoomOut" aria-label="Alejar">−</button>
          </div>
        </div>

        <div class="radar-dlg-list" id="radarNearbyList"></div>
      </div>
    `;

    if (!radarDialog.open) radarDialog.showModal();

    const mapHost = radarDialog.querySelector('#radarInteractiveHost');
    const listHost = radarDialog.querySelector('#radarNearbyList');

    const syncMarkersAndList = () => {
      const visible = getAllMarkers();
      interactiveMapCtrl?.setMarkers(visible);
      listHost.innerHTML =
        visible.length === 0
          ? `<div class="empty-box" style="margin:8px">No hay iglesias ni eventos dentro de este radio. Amplía el radio a 250 km o Todo el país.</div>`
          : visible
              .map((m) => {
                const mapsHref = buildGoogleMapsPlaceUrl(m);
                const isEv = m.kind === 'event';
                return `
                  <div class="radar-list-row">
                    <a
                      href="${app.esc(mapsHref)}"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="radar-list-link"
                      title="Abrir ${app.esc(m.name)} en Google Maps"
                    >
                      <span class="radar-list-ico radar-list-ico--${isEv ? 'event' : 'place'}">${isEv ? '🎟' : '✝'}</span>
                      <div class="radar-list-copy">
                        <strong>${app.esc(m.name)}</strong>
                        <span>${app.esc(isEv ? [formatEventShortDate(m.starts_at), m.venue_name || m.city].filter(Boolean).join(' · ') : (m.address || m.city))}</span>
                      </div>
                      <span class="radar-list-dist">Maps ↗</span>
                    </a>
                    ${isEv ? `<button type="button" class="bento-tickets-cta bento-tickets-cta--sm" data-radar-tkt="${m.raw_id}">Boletas</button>` : ''}
                  </div>
                `;
              })
              .join('');

      listHost.querySelectorAll('[data-radar-tkt]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const eid = Number(btn.dataset.radarTkt);
          radarDialog.close();
          if (eid) openEventSheet(eid);
        });
      });
    };

    const initMarkers = getAllMarkers();
    interactiveMapCtrl = mountRadarMap(mapHost, {
      center: radarData.center || { lat: 18.4789, lng: -69.905 },
      zoom: 12.6,
      markers: initMarkers,
      interactive: true,
      isDark: isDarkThemeActive(),
    });
    syncMarkersAndList();

    radarDialog.querySelector('#radarDlgClose')?.addEventListener('click', () => radarDialog.close());
    radarDialog.querySelector('#radarZoomIn')?.addEventListener('click', () => interactiveMapCtrl?.zoomBy(1));
    radarDialog.querySelector('#radarZoomOut')?.addEventListener('click', () => interactiveMapCtrl?.zoomBy(-1));
    radarDialog.querySelector('#radarRadiusSel')?.addEventListener('change', (e) => {
      radarRadius = Number(e.target.value || 250);
      syncMarkersAndList();
    });
    radarDialog.querySelectorAll('[data-rcat]').forEach((b) => {
      b.addEventListener('click', () => {
        radarCat = b.dataset.rcat;
        radarDialog.querySelectorAll('[data-rcat]').forEach((x) => x.classList.toggle('is-active', x === b));
        syncMarkersAndList();
      });
    });
  }

  // ==================== MAIN RENDER ====================

  function render() {
    destroyPreviewMap();

    root.querySelectorAll('[data-efilter]').forEach((b) => {
      const active = b.dataset.efilter === activeFilter;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });

    if (loading && !liveData && !eventsData.events.length && usersList.length === 0) {
      return;
    }

    if (activeFilter === 'live') {
      bodyEl.innerHTML = renderLiveFilterSection();
      bindHandlers();
      return;
    }

    if (activeFilter === 'events') {
      bodyEl.innerHTML = renderEventsTabSection();
      bindHandlers();
      return;
    }

    const fEvents = getMatchedEvents();
    const fAccounts = getMatchedAccounts();
    const fVids = filterByQuery(vidsList, (v) => `${v.title || ''} ${v.channel_name || ''} ${v.description || ''}`);
    const fPosts = getMatchedPosts();

    if (activeFilter === 'accounts') {
      bodyEl.innerHTML = `
        <div class="section-bar">
          <div>
            <h2 class="t-title-2" style="margin:0">${searchQ ? 'Resultados de cuentas' : 'Cuentas Destacadas'}</h2>
            ${!searchQ ? '<p class="t-caption" style="margin:2px 0 0">Cuentas verificadas, parroquias y líderes católicos</p>' : ''}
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
        <div class="section-bar"><h2 class="t-title-2" style="margin:0">Videos Católicos</h2><span class="t-footnote">${fVids.length}</span></div>
        ${renderVidsGrid(fVids)}
      `;
      bindHandlers();
      return;
    }

    // Active Search Mode inside "Todos"
    const quickRadios = filterByQuery(liveData?.radios || [], (c) => `${c.name} ${c.tagline} ${c.current_program}`);
    if (searchQ) {
      const totalHits = fEvents.length + fAccounts.length + quickRadios.length + fVids.length + fPosts.length;
      bodyEl.innerHTML =
        totalHits === 0 && !searchingRemote
          ? `<div class="empty-box">No encontramos resultados para «${app.esc(searchQ)}».</div>`
          : `
            ${fEvents.length > 0 ? `
              <div class="section-bar">
                <h2 class="t-title-3">Eventos &amp; Boletas</h2>
                <button type="button" class="btn btn-sm btn-soft" data-jump-filter="events">Ver todos</button>
              </div>
              <div class="bento-events-grid">
                ${fEvents.slice(0, 4).map((ev) => `
                  <article class="bento-event-square" data-open-event="${ev.id}">
                    <div class="bento-event-media">
                      <img src="${app.esc(proxyImg(ev.cover_url || '/icons/credo-fest-2027-hero.jpg'))}" alt="${app.esc(ev.title)}" loading="lazy" />
                      <span class="bento-event-price${ev.is_free ? ' is-free' : ''}">${app.esc(formatPriceBadge(ev))}</span>
                    </div>
                    <div class="bento-event-info">
                      <strong>${app.esc(ev.title)}</strong>
                      <p>${app.esc([formatEventShortDate(ev.starts_at), ev.city].filter(Boolean).join(' · '))}</p>
                    </div>
                  </article>
                `).join('')}
              </div>
            ` : ''}

            ${fAccounts.length > 0 ? `
              <div class="section-bar" style="margin-top:16px">
                <h2 class="t-title-3">Cuentas</h2>
                <span class="t-footnote">${fAccounts.length}</span>
              </div>
              ${renderAccountRows(fAccounts.slice(0, 8))}
            ` : ''}

            ${quickRadios.length > 0 ? `
              <div class="section-bar" style="margin-top:16px">
                <h2 class="t-title-3">Emisoras En Vivo</h2>
                <button type="button" class="btn btn-sm btn-soft" data-jump-filter="live">Ver todas</button>
              </div>
              <div class="bento-live-grid">
                ${quickRadios.slice(0, 4).map((ch) => `
                  <button type="button" class="bento-station-square" data-play-ch="${ch.id}">
                    <div class="bento-station-top">
                      ${ch.cover_url ? `<img src="${app.esc(proxyImg(ch.cover_url))}" alt="" />` : `<span class="bento-live-logo bento-live-logo--fallback">FM</span>`}
                      <span class="bento-play-btn bento-play-btn--sm" aria-hidden="true">${PLAY_GLYPH}</span>
                    </div>
                    <strong>${app.esc(ch.name)}</strong>
                    <span>${app.esc(ch.frequency || 'En Vivo')}</span>
                  </button>
                `).join('')}
              </div>
            ` : ''}

            ${fVids.length > 0 ? `
              <div class="section-bar" style="margin-top:16px">
                <h2 class="t-title-3">Vids</h2>
                <button type="button" class="btn btn-sm btn-soft" data-jump-filter="vids">Ver todos</button>
              </div>
              ${renderVidsGrid(fVids.slice(0, 4))}
            ` : ''}
          `;
      bindHandlers();
      return;
    }

    // Default "Todos": Pure Spotify-style Bento Grid!
    bodyEl.innerHTML = renderBentoHome();
    bindHandlers();

    const previewHost = bodyEl.querySelector('#bentoRadarPreviewHost');
    if (previewHost) {
      const previewMarkers = [...(radarData.events || []), ...(radarData.places || [])].slice(0, 12);
      previewMapCtrl = mountRadarMap(previewHost, {
        center: radarData.center || { lat: 18.4789, lng: -69.905 },
        zoom: 12.6,
        markers: previewMarkers,
        interactive: false,
        isDark: isDarkThemeActive(),
      });
    }
  }

  function bindHandlers() {
    bodyEl.querySelectorAll('[data-jump-filter]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        activeFilter = btn.dataset.jumpFilter;
        render();
      });
    });

    bodyEl.querySelectorAll('[data-open-event]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(el.dataset.openEvent);
        if (id) openEventSheet(id);
      });
    });

    bodyEl.querySelectorAll('[data-show-ticket]').forEach((el) => {
      el.addEventListener('click', () => {
        const hit = myTickets.find((t) => Number(t.id) === Number(el.dataset.showTicket));
        if (hit) openQrPassModal(hit);
      });
    });

    bodyEl.querySelector('#bentoLivePlayBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const radio = getPrimaryRadio();
      if (radio?.id) app.playLive(radio, { expandPlayer: false });
      else {
        activeFilter = 'live';
        render();
      }
    });

    bodyEl.querySelector('[data-bento-live-card]')?.addEventListener('click', () => {
      const radio = getPrimaryRadio();
      if (radio?.id) app.playLive(radio, { expandPlayer: false });
      else {
        activeFilter = 'live';
        render();
      }
    });

    const openNews = () => {
      location.hash = '#/feed';
    };
    bodyEl.querySelector('#bentoNewsCard')?.addEventListener('click', openNews);
    bodyEl.querySelector('#bentoNewsCard')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openNews();
      }
    });

    const openRadar = () => openInteractiveRadarModal();
    bodyEl.querySelector('#bentoRadarCard')?.addEventListener('click', openRadar);
    bodyEl.querySelector('#bentoRadarCard')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openRadar();
      }
    });
    bodyEl.querySelector('#eventsOpenRadarBtn')?.addEventListener('click', openRadar);

    bodyEl.querySelector('#heroListenBtn')?.addEventListener('click', () => {
      if (liveData?.hero) app.playLive(liveData.hero, { expandPlayer: false });
    });

    bodyEl.querySelector('#heroOpenSheetBtn')?.addEventListener('click', () => {
      if (liveData?.hero) {
        if (audioEngine.getState().channel?.id !== liveData.hero.id) {
          app.playLive(liveData.hero, { expandPlayer: true });
        } else {
          app.openFullPlayer();
        }
      }
    });

    bodyEl.querySelectorAll('[data-play-ch]').forEach((card) => {
      card.addEventListener('click', () => {
        const id = Number(card.dataset.playCh);
        const ch = (liveData?.all || []).find((c) => c.id === id);
        if (ch) app.playLive(ch, { expandPlayer: false });
      });
    });

    bodyEl.querySelectorAll('[data-play-vid]').forEach((btn) => {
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

  walletBtn?.addEventListener('click', openMyTicketsWallet);

  root.querySelector('#exploreFilters').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-efilter]');
    if (!btn) return;
    const nextFilter = btn.dataset.efilter;
    const prevIdx = FILTERS.findIndex((f) => f.id === activeFilter);
    const nextIdx = FILTERS.findIndex((f) => f.id === nextFilter);
    const dir = nextIdx !== prevIdx ? (nextIdx > prevIdx ? 1 : -1) : 0;
    activeFilter = nextFilter;
    activeVideoSlug = '';
    btn.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    app.springs?.springPopElement(btn, 1.07);
    render();
    if (dir !== 0) {
      app.springs?.springMorphPanel(bodyEl, { xOffset: dir * 16, yOffset: 8 });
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
    render();
    clearTimeout(searchTimer);
    if (!nextQ) {
      triggerRemoteSearch('');
      return;
    }
    searchTimer = setTimeout(() => {
      triggerRemoteSearch(nextQ);
    }, 130);
  });

  // Only re-render live controls on audio state change (avoid destroying preview map tiles unnecessarily)
  audioUnsub = audioEngine.subscribe(() => {
    if (activeFilter === 'all' && !searchQ) {
      const st = audioEngine.getState();
      const radio = getPrimaryRadio();
      const playing = Boolean(st.playing && st.channel?.id && st.channel.id === radio.id);
      const btn = bodyEl.querySelector('#bentoLivePlayBtn');
      const wave = bodyEl.querySelector('.bento-wave');
      if (btn) {
        btn.classList.toggle('is-playing', playing);
        btn.innerHTML = playing ? PAUSE_GLYPH : PLAY_GLYPH;
      }
      if (wave) wave.classList.toggle('is-playing', playing);
      return;
    }
    if (activeFilter === 'live') render();
  });

  // Instant 0ms paint from SWR local cache
  const cLive = app.getCached('/api/v1/live');
  const cEvents = app.getCached('/api/v1/events');
  const cRadar = app.getCached('/api/v1/events/radar');
  const cUsers = app.getCached('/api/v1/users?featured=true&limit=20');
  const cVids = app.getCached('/api/v1/vids');
  const cPosts = app.getCached('/api/v1/posts?scope=global&limit=20');
  if (cLive || cEvents || cRadar) {
    if (cLive) {
      liveData = cLive;
      app.setLiveQueue(liveData.all || []);
    }
    if (cEvents) eventsData = cEvents;
    if (cRadar) radarData = cRadar;
    if (cUsers) usersList = cUsers.users || [];
    if (cVids) vidsList = cVids.reels || cVids.vids || cVids.items || [];
    if (cPosts) postsList = cPosts.posts || [];
    loading = false;
    updateTicketBadge();
    render();
  }

  // Handle paid ticket return from PayPal / Whop Web Checkout (with automatic polling for instant QR open)
  async function handlePendingEventPaymentReturn() {
    const ret = window.__credoPendingEventReturn;
    if (!ret || !app.user) return;
    window.__credoPendingEventReturn = null;
    const endpoint =
      ret.provider === 'paypal'
        ? `/api/v1/events/tickets/${ret.ticketId}/confirm-paypal`
        : `/api/v1/events/tickets/${ret.ticketId}/confirm-whop`;
    const body = ret.provider === 'paypal' ? { order_id: ret.orderId || '' } : { payment_id: ret.paymentId || '' };
    app.toast('Confirmando tu boleta QR…');
    const maxAttempts = ret.provider === 'whop' ? 6 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await app.api(endpoint, { method: 'POST', body });
        if (res?.ticket) {
          myTickets = [res.ticket, ...myTickets.filter((x) => x.id !== res.ticket.id)];
          updateTicketBadge();
          app.toast('¡Pago confirmado! Aquí tienes tu boleta QR.');
          openQrPassModal(res.ticket);
          return;
        }
        if (res?.pending && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        if (res?.pending) {
          app.toast(res.message || 'Pago recibido. Tu boleta QR aparecerá en Mis Boletas en segundos.');
        }
        return;
      } catch (err) {
        if (attempt >= maxAttempts) {
          app.toast(err.message || 'No se pudo confirmar el pago de la boleta.');
        } else {
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }
  }

  try {
    const calls = [
      app.api('/api/v1/live', { signal }),
      app.api('/api/v1/events', { signal }),
      app.api('/api/v1/events/radar', { signal }),
      app.api('/api/v1/users?featured=true&limit=20', { signal }),
      app.api('/api/v1/vids', { signal }),
      app.api('/api/v1/posts?scope=global&limit=20', { signal }),
    ];
    if (app.user) {
      calls.push(app.api('/api/v1/events/my-tickets', { signal, noCache: true }));
    }

    const [liveRes, evRes, radRes, usersRes, vidsRes, postsRes, tktRes] = await Promise.allSettled(calls);
    if (signal.aborted) return;

    if (liveRes.status === 'fulfilled') {
      liveData = liveRes.value;
      app.setLiveQueue(liveData.all || []);
    }
    if (evRes.status === 'fulfilled' && evRes.value) eventsData = evRes.value;
    if (radRes.status === 'fulfilled' && radRes.value) radarData = radRes.value;
    if (usersRes.status === 'fulfilled') usersList = usersRes.value.users || [];
    if (vidsRes.status === 'fulfilled') vidsList = vidsRes.value.reels || vidsRes.value.vids || vidsRes.value.items || [];
    if (postsRes.status === 'fulfilled') postsList = postsRes.value.posts || [];
    if (tktRes && tktRes.status === 'fulfilled') {
      myTickets = tktRes.value?.tickets || [];
      myTicketsLoaded = true;
    }

    loading = false;
    updateTicketBadge();
    render();

    if (window.__credoPendingEventReturn) {
      handlePendingEventPaymentReturn();
    } else if (params?.openEvent) {
      openEventSheet(Number(params.openEvent), Number(params?.qty || 1));
    } else if (params?.radar === '1') {
      openInteractiveRadarModal();
    }
  } catch (err) {
    if (err.name !== 'AbortError' && !liveData && !eventsData.events.length) {
      loading = false;
      bodyEl.innerHTML = `<div class="empty-box">${app.esc(err.message)}</div>`;
    }
  }

  return {
    cleanup() {
      clearTimeout(searchTimer);
      if (remoteSearchAbort) remoteSearchAbort.abort();
      if (audioUnsub) audioUnsub();
      destroyPreviewMap();
      if (interactiveMapCtrl) {
        interactiveMapCtrl.destroy();
        interactiveMapCtrl = null;
      }
    },
  };
}
