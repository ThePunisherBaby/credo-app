// radar-map.js — Zero-Dependency Real Dark OpenStreetMap Slippy Tile Radar Engine (v120)
// Stable DOM-reused markers (left/top positioned, zero hover jump), no central location dot,
// direct Google Maps destination clicks (no route), pan/drag, wheel & pinch zoom.

const TILE_SIZE = 256;

function clampLat(lat) {
  return Math.max(-85.05112878, Math.min(85.05112878, Number(lat) || 0));
}

function latLngToWorldPx(lat, lng, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((Number(lng) + 180) / 360) * scale;
  const sinLat = Math.sin((clampLat(lat) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPxToLatLng(x, y, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat: clampLat(lat), lng };
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function buildGoogleMapsPlaceUrl(marker) {
  if (!marker) return 'https://www.google.com/maps';
  const lat = Number(marker.latitude);
  const lng = Number(marker.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
  }
  const q = [marker.name || marker.venue_name, marker.address, marker.city].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q || 'Santo Domingo')}`;
}

function tileUrls(z, x, y) {
  return [
    `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    `https://a.tile.openstreetmap.fr/hot/${z}/${x}/${y}.png`,
  ];
}

function pinSvgIcon(kind) {
  if (kind === 'event') {
    return `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1.5a1.5 1.5 0 0 0 0 3V15a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1.5a1.5 1.5 0 0 0 0-3V9Z"/><path d="M10 7v10" stroke-dasharray="2 2"/></svg>`;
  }
  if (kind === 'cathedral' || kind === 'parish') {
    return `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M11.2 2h1.6v2.6h2.2v1.6h-2.2v1.7l5.7 3.7v9.4h-4.6v-4.8a1.9 1.9 0 0 0-3.8 0V21H5.5v-9.4l5.7-3.7V6.2H9V4.6h2.2V2Z"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 4v16M7 9.5h10"/></svg>`;
}

function escapeText(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createPinElement(marker, { interactive, onSelect }) {
  const isEvent = marker.kind === 'event';
  const variant = isEvent
    ? 'event'
    : marker.place_type === 'parish' || marker.place_type === 'cathedral'
      ? 'church'
      : 'cross';

  let el;
  if (interactive) {
    el = document.createElement('a');
    el.href = buildGoogleMapsPlaceUrl(marker);
    el.target = '_blank';
    el.rel = 'noopener noreferrer';
    el.title = `Abrir ${marker.name || 'destino'} en Google Maps`;
    el.setAttribute('aria-label', `Abrir ${marker.name || 'destino'} en Google Maps`);
    el.draggable = false;
  } else {
    el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
  }

  el.className = `radar-pin radar-pin--${variant}${interactive ? ' is-interactive' : ' is-static'}`;
  el.dataset.markerId = String(marker.id || '');
  el.innerHTML = `
    ${interactive ? `<span class="radar-pin-label" aria-hidden="true">${escapeText(marker.name || '')}</span>` : ''}
    <span class="radar-pin-head">${pinSvgIcon(isEvent ? 'event' : marker.place_type)}</span>
    <span class="radar-pin-tip" aria-hidden="true"></span>
  `;

  if (interactive) {
    // Stop map drag when clicking directly on a pin anchor
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    if (typeof onSelect === 'function') {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelect(marker, e);
      });
    }
  }
  return el;
}

/**
 * Mounts a crisp real OpenStreetMap slippy tile map inside a container.
 * Uses stable DOM node reuse + pure left/top positioning so pins NEVER jitter or jump on hover/drag.
 */
export function mountRadarMap(container, options = {}) {
  if (!container) return { destroy() {}, setView() {}, zoomBy() {}, setMarkers() {}, getCenter() { return { lat: 18.4789, lng: -69.905, zoom: 13 }; } };

  let center = {
    lat: Number.isFinite(Number(options.center?.lat)) ? Number(options.center.lat) : 18.4789,
    lng: Number.isFinite(Number(options.center?.lng)) ? Number(options.center.lng) : -69.905,
  };
  let zoom = Number.isFinite(Number(options.zoom)) ? Number(options.zoom) : 13;
  let markers = Array.isArray(options.markers) ? options.markers : [];
  const interactive = Boolean(options.interactive);
  const isDark = options.isDark !== undefined ? Boolean(options.isDark) : true;
  const onSelectMarker = typeof options.onSelectMarker === 'function' ? options.onSelectMarker : null;
  const onCenterChange = typeof options.onCenterChange === 'function' ? options.onCenterChange : null;

  container.classList.add('radar-map-stage');
  container.classList.toggle('is-light-tiles', !isDark);
  container.innerHTML = `
    <div class="radar-tiles-layer" aria-hidden="true"></div>
    ${!interactive ? `
      <div class="radar-pulse-layer" aria-hidden="true">
        <span class="radar-wave radar-wave--1"></span>
        <span class="radar-wave radar-wave--2"></span>
        <span class="radar-wave radar-wave--3"></span>
      </div>
    ` : ''}
    <div class="radar-markers-layer"></div>
    <div class="radar-attrib" aria-hidden="true">© OpenStreetMap</div>
  `;

  const tilesLayer = container.querySelector('.radar-tiles-layer');
  const pulseLayer = container.querySelector('.radar-pulse-layer');
  const markersLayer = container.querySelector('.radar-markers-layer');

  const tileCache = new Map();
  const markerCache = new Map();
  let destroyed = false;
  let rafId = 0;

  function scheduleRender() {
    if (destroyed || rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      renderNow();
    });
  }

  function renderNow() {
    if (destroyed) return;
    const rect = container.getBoundingClientRect();
    const w = Math.max(rect.width || container.clientWidth || 320, 120);
    const h = Math.max(rect.height || container.clientHeight || 180, 100);
    const zInt = Math.max(3, Math.min(18, Math.round(zoom)));
    const scaleFactor = Math.pow(2, zoom - zInt);
    const effTile = TILE_SIZE * scaleFactor;
    const maxTile = Math.pow(2, zInt);

    const centerWorld = latLngToWorldPx(center.lat, center.lng, zInt);
    const halfW = w / 2 / scaleFactor;
    const halfH = h / 2 / scaleFactor;

    const minTx = Math.floor((centerWorld.x - halfW) / TILE_SIZE) - 1;
    const maxTx = Math.floor((centerWorld.x + halfW) / TILE_SIZE) + 1;
    const minTy = Math.floor((centerWorld.y - halfH) / TILE_SIZE) - 1;
    const maxTy = Math.floor((centerWorld.y + halfH) / TILE_SIZE) + 1;

    const neededTiles = new Set();

    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        if (ty < 0 || ty >= maxTile) continue;
        const wrappedX = ((tx % maxTile) + maxTile) % maxTile;
        const key = `${zInt}:${wrappedX}:${ty}`;
        neededTiles.add(key);

        let img = tileCache.get(key);
        if (!img) {
          img = document.createElement('img');
          img.className = 'radar-tile-img';
          img.alt = '';
          img.decoding = 'async';
          img.referrerPolicy = 'strict-origin-when-cross-origin';
          img.draggable = false;
          const urls = tileUrls(zInt, wrappedX, ty);
          img.dataset.fallback = urls[1];
          img.onerror = function onTileErr() {
            if (this.dataset.triedFallback) return;
            this.dataset.triedFallback = '1';
            this.src = this.dataset.fallback;
          };
          img.src = urls[0];
          tileCache.set(key, img);
          tilesLayer.appendChild(img);
        }

        const left = (tx * TILE_SIZE - centerWorld.x) * scaleFactor + w / 2;
        const top = (ty * TILE_SIZE - centerWorld.y) * scaleFactor + h / 2;
        img.style.width = `${Math.ceil(effTile) + 1}px`;
        img.style.height = `${Math.ceil(effTile) + 1}px`;
        img.style.left = `${Math.round(left)}px`;
        img.style.top = `${Math.round(top)}px`;
      }
    }

    for (const [k, img] of tileCache.entries()) {
      if (!neededTiles.has(k)) {
        img.remove();
        tileCache.delete(k);
      }
    }

    // Center ambient radar wave pulse on static preview card only (no blue location dot)
    if (pulseLayer) {
      pulseLayer.style.left = `${Math.round(w / 2)}px`;
      pulseLayer.style.top = `${Math.round(h / 2)}px`;
    }

    // Re-use marker DOM elements in place (zero hover flicker, zero jump!)
    const neededMarkers = new Set();
    for (const m of markers) {
      if (!Number.isFinite(Number(m.latitude)) || !Number.isFinite(Number(m.longitude))) continue;
      const mKey = String(m.id);
      const mWorld = latLngToWorldPx(m.latitude, m.longitude, zInt);
      const mx = (mWorld.x - centerWorld.x) * scaleFactor + w / 2;
      const my = (mWorld.y - centerWorld.y) * scaleFactor + h / 2;
      if (mx < -56 || mx > w + 56 || my < -56 || my > h + 56) continue;

      neededMarkers.add(mKey);
      let pinEl = markerCache.get(mKey);
      if (!pinEl) {
        pinEl = createPinElement(m, {
          interactive,
          onSelect: onSelectMarker,
        });
        markerCache.set(mKey, pinEl);
        markersLayer.appendChild(pinEl);
      }
      pinEl.style.left = `${Math.round(mx)}px`;
      pinEl.style.top = `${Math.round(my)}px`;
      if (interactive) {
        pinEl.classList.toggle('is-label-below', my < 74);
      }
    }

    for (const [k, el] of markerCache.entries()) {
      if (!neededMarkers.has(k)) {
        el.remove();
        markerCache.delete(k);
      }
    }
  }

  // Interactive pan & pinch/wheel zoom handlers
  const activePointers = new Map();
  let dragStart = null;
  let didDrag = false;
  let pinchStartDist = 0;
  let pinchStartZoom = zoom;

  function onPointerDown(e) {
    if (!interactive) return;
    if (e.target.closest('.radar-pin')) return;
    container.setPointerCapture?.(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      didDrag = false;
      dragStart = {
        x: e.clientX,
        y: e.clientY,
        world: latLngToWorldPx(center.lat, center.lng, zoom),
      };
      container.classList.add('is-dragging');
    } else if (activePointers.size === 2) {
      dragStart = null;
      const pts = [...activePointers.values()];
      pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartZoom = zoom;
    }
  }

  function onPointerMove(e) {
    if (!interactive || !activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 1 && dragStart) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (Math.hypot(dx, dy) > 4) didDrag = true;
      center = worldPxToLatLng(dragStart.world.x - dx, dragStart.world.y - dy, zoom);
      scheduleRender();
    } else if (activePointers.size === 2 && pinchStartDist > 10) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const delta = Math.log2(dist / pinchStartDist);
      zoom = Math.max(4, Math.min(18, pinchStartZoom + delta));
      scheduleRender();
    }
  }

  function onPointerUp(e) {
    if (!interactive) return;
    activePointers.delete(e.pointerId);
    if (activePointers.size === 0) {
      container.classList.remove('is-dragging');
      if (dragStart && didDrag && onCenterChange) onCenterChange(center, zoom);
      dragStart = null;
      didDrag = false;
    }
  }

  function onWheel(e) {
    if (!interactive) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.65 : -0.65;
    zoom = Math.max(4, Math.min(18, zoom + step));
    scheduleRender();
  }

  if (interactive) {
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', onPointerUp);
    container.addEventListener('pointercancel', onPointerUp);
    container.addEventListener('wheel', onWheel, { passive: false });
  }

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => scheduleRender()) : null;
  ro?.observe(container);

  renderNow();

  return {
    setView(nextCenter, nextZoom) {
      if (nextCenter && Number.isFinite(Number(nextCenter.lat)) && Number.isFinite(Number(nextCenter.lng))) {
        center = { lat: Number(nextCenter.lat), lng: Number(nextCenter.lng) };
      }
      if (nextZoom !== undefined && Number.isFinite(Number(nextZoom))) {
        zoom = Math.max(4, Math.min(18, Number(nextZoom)));
      }
      scheduleRender();
    },
    zoomBy(delta) {
      zoom = Math.max(4, Math.min(18, zoom + delta));
      scheduleRender();
    },
    setMarkers(nextMarkers) {
      markers = Array.isArray(nextMarkers) ? nextMarkers : [];
      // Clear cached pins if marker list changed so links/labels stay fresh
      for (const el of markerCache.values()) el.remove();
      markerCache.clear();
      scheduleRender();
    },
    getCenter() {
      return { ...center, zoom };
    },
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
      if (interactive) {
        container.removeEventListener('pointerdown', onPointerDown);
        container.removeEventListener('pointermove', onPointerMove);
        container.removeEventListener('pointerup', onPointerUp);
        container.removeEventListener('pointercancel', onPointerUp);
        container.removeEventListener('wheel', onWheel);
      }
      tileCache.clear();
      markerCache.clear();
    },
  };
}
