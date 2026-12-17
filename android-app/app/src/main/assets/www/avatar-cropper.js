// avatar-cropper.js — Interactive Circular Profile Photo Framing Dialog
// Supports mouse/1-finger drag, 2-finger pinch zoom, wheel zoom, keyboard pan/zoom, 90deg rotation & HD export.

const PROXYABLE_HOSTS = new Set([
  'aire96fm.com.do',
  'www.aire96fm.com.do',
  'reflexionandolapalabra.com',
  'www.reflexionandolapalabra.com',
  'lh3.googleusercontent.com',
  'media.credoapp.tech',
]);

function resolveCropperImageSrc(source) {
  if (source instanceof Blob) {
    return { src: URL.createObjectURL(source), revokeOnDone: true };
  }
  const raw = String(source || '').trim();
  if (!raw) return { src: '', revokeOnDone: false };
  if (/^(data:|blob:|\/)/i.test(raw)) {
    return { src: raw, revokeOnDone: false };
  }
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.origin === window.location.origin) {
      return { src: parsed.toString(), revokeOnDone: false };
    }
    if (parsed.protocol === 'https:' && PROXYABLE_HOSTS.has(parsed.hostname.toLowerCase())) {
      return {
        src: `/api/v1/media/proxy?url=${encodeURIComponent(parsed.toString())}`,
        revokeOnDone: false,
      };
    }
    return { src: parsed.toString(), revokeOnDone: false };
  } catch {
    return { src: raw, revokeOnDone: false };
  }
}

function loadCropperImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!/^data:|^blob:/i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen para encuadrar.'));
    img.src = src;
  });
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function openAvatarCropper(
  source,
  { title = 'Encuadrar foto de perfil', outputSize = 720, quality = 0.88 } = {}
) {
  if (!source) return null;
  const { src, revokeOnDone } = resolveCropperImageSrc(source);
  if (!src) return null;

  let loadedImg;
  try {
    loadedImg = await loadCropperImage(src);
  } catch (err) {
    if (revokeOnDone) {
      try { URL.revokeObjectURL(src); } catch {}
    }
    throw err;
  }

  return new Promise((resolve) => {
    let settled = false;
    const dlg = document.createElement('dialog');
    dlg.className = 'credo-cropper-dialog';
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'credoCropTitle');

    dlg.innerHTML = `
      <div class="credo-cropper-card">
        <div class="credo-cropper-head">
          <h2 id="credoCropTitle">${escapeHtml(title)}</h2>
          <button type="button" class="icon-btn-44" id="cropCloseBtn" aria-label="Cancelar encuadre">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>

        <p class="credo-cropper-hint">Arrastra para mover y usa el deslizador o pellizca para acercar.</p>

        <div class="credo-cropper-stage-wrap">
          <div
            class="credo-cropper-stage"
            id="cropStage"
            tabindex="0"
            role="application"
            aria-label="Área de encuadre circular. Usa las flechas para mover y más o menos para zoom."
          >
            <img class="credo-cropper-img" id="cropImg" alt="" draggable="false" />
            <div class="credo-cropper-grid" aria-hidden="true">
              <span class="g-v1"></span><span class="g-v2"></span>
              <span class="g-h1"></span><span class="g-h2"></span>
            </div>
            <div class="credo-cropper-mask" aria-hidden="true"></div>
          </div>
        </div>

        <div class="credo-cropper-zoom-row">
          <button type="button" class="credo-cropper-step-btn" id="cropZoomOutBtn" aria-label="Alejar">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
          <div class="credo-cropper-slider-wrap">
            <label for="cropZoomRange" class="visually-hidden">Nivel de zoom</label>
            <input
              id="cropZoomRange"
              type="range"
              min="1"
              max="3"
              step="0.01"
              value="1"
              class="credo-cropper-range"
              aria-valuetext="100%"
            />
          </div>
          <button type="button" class="credo-cropper-step-btn" id="cropZoomInBtn" aria-label="Acercar">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
          <span class="credo-cropper-zoom-val" id="cropZoomPct">100%</span>
        </div>

        <div class="credo-cropper-tools">
          <button type="button" class="credo-cropper-tool-btn" id="cropRotateBtn">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>
            <span>Rotar</span>
          </button>
          <button type="button" class="credo-cropper-tool-btn" id="cropResetBtn">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/></svg>
            <span>Centrar</span>
          </button>
        </div>

        <div id="cropErr" class="claim-form-err" hidden role="alert"></div>

        <div class="credo-cropper-actions">
          <button type="button" class="btn btn-soft" id="cropCancelBtn">Cancelar</button>
          <button type="button" class="btn btn-gold" id="cropApplyBtn">Aplicar encuadre</button>
        </div>
      </div>
    `;

    document.body.appendChild(dlg);

    const stage = dlg.querySelector('#cropStage');
    const imgEl = dlg.querySelector('#cropImg');
    const zoomRange = dlg.querySelector('#cropZoomRange');
    const zoomPct = dlg.querySelector('#cropZoomPct');
    const rotateBtn = dlg.querySelector('#cropRotateBtn');
    const resetBtn = dlg.querySelector('#cropResetBtn');
    const zoomOutBtn = dlg.querySelector('#cropZoomOutBtn');
    const zoomInBtn = dlg.querySelector('#cropZoomInBtn');
    const cancelBtn = dlg.querySelector('#cropCancelBtn');
    const closeBtn = dlg.querySelector('#cropCloseBtn');
    const applyBtn = dlg.querySelector('#cropApplyBtn');
    const errBox = dlg.querySelector('#cropErr');

    imgEl.src = src;

    let zoom = 1;
    let tx = 0;
    let ty = 0;
    let rotation = 0;
    let interactTimer = 0;
    const pointers = new Map();
    let dragStart = null;
    let pinchStart = null;

    const getStageSize = () => Math.max(180, stage.clientWidth || 280);

    const getMetrics = () => {
      const stageSize = getStageSize();
      const natW = loadedImg.naturalWidth || 1;
      const natH = loadedImg.naturalHeight || 1;
      const swapped = rotation % 180 !== 0;
      const effW = swapped ? natH : natW;
      const effH = swapped ? natW : natH;
      const baseScale = Math.max(stageSize / effW, stageSize / effH);
      const totalScale = baseScale * zoom;
      const maxTx = Math.max(0, (effW * totalScale - stageSize) / 2);
      const maxTy = Math.max(0, (effH * totalScale - stageSize) / 2);
      return { stageSize, effW, effH, baseScale, totalScale, maxTx, maxTy };
    };

    const syncSliderVisuals = () => {
      const strVal = zoom.toFixed(2);
      zoomRange.value = strVal;
      zoomRange.style.setProperty('--attr-min', zoomRange.min || '1');
      zoomRange.style.setProperty('--attr-max', zoomRange.max || '3');
      zoomRange.style.setProperty('--control-value', strVal);
      const pctLabel = `${Math.round(zoom * 100)}%`;
      zoomRange.setAttribute('aria-valuetext', pctLabel);
      zoomPct.textContent = pctLabel;
    };

    const clampAndRender = () => {
      const { totalScale, maxTx, maxTy } = getMetrics();
      tx = Math.min(maxTx, Math.max(-maxTx, tx));
      ty = Math.min(maxTy, Math.max(-maxTy, ty));
      imgEl.style.transform = `translate(-50%, -50%) translate3d(${tx}px, ${ty}px, 0) scale(${totalScale}) rotate(${rotation}deg)`;
      syncSliderVisuals();
    };

    const pulseInteraction = () => {
      stage.classList.add('is-interacting');
      clearTimeout(interactTimer);
      interactTimer = setTimeout(() => {
        if (pointers.size === 0) stage.classList.remove('is-interacting');
      }, 280);
    };

    const setZoom = (nextZoom) => {
      const prevZoom = zoom;
      zoom = Math.min(3, Math.max(1, Number(nextZoom) || 1));
      if (prevZoom > 0) {
        const factor = zoom / prevZoom;
        tx *= factor;
        ty *= factor;
      }
      clampAndRender();
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(interactTimer);
      window.removeEventListener('resize', clampAndRender);
      try {
        if (dlg.open) dlg.close();
      } catch {}
      try {
        dlg.remove();
      } catch {}
      if (revokeOnDone) {
        try { URL.revokeObjectURL(src); } catch {}
      }
      resolve(result);
    };

    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      finish(null);
    });
    closeBtn.addEventListener('click', () => finish(null));
    cancelBtn.addEventListener('click', () => finish(null));

    zoomRange.addEventListener('input', () => {
      pulseInteraction();
      setZoom(parseFloat(zoomRange.value));
    });
    zoomOutBtn.addEventListener('click', () => {
      pulseInteraction();
      setZoom(zoom - 0.15);
    });
    zoomInBtn.addEventListener('click', () => {
      pulseInteraction();
      setZoom(zoom + 0.15);
    });
    rotateBtn.addEventListener('click', () => {
      pulseInteraction();
      rotation = (rotation + 90) % 360;
      tx = 0;
      ty = 0;
      clampAndRender();
    });
    resetBtn.addEventListener('click', () => {
      pulseInteraction();
      zoom = 1;
      tx = 0;
      ty = 0;
      rotation = 0;
      clampAndRender();
    });

    const distOfTwo = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

    stage.addEventListener('pointerdown', (e) => {
      if (e.button && e.button !== 0) return;
      stage.focus({ preventScroll: true });
      try { stage.setPointerCapture(e.pointerId); } catch {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      stage.classList.add('is-interacting');
      clearTimeout(interactTimer);

      if (pointers.size === 1) {
        dragStart = { x: e.clientX, y: e.clientY, tx, ty };
        pinchStart = null;
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        pinchStart = {
          dist: Math.max(10, distOfTwo(pts[0], pts[1])),
          zoom,
          midX: (pts[0].x + pts[1].x) / 2,
          midY: (pts[0].y + pts[1].y) / 2,
          tx,
          ty,
        };
        dragStart = null;
      }
    });

    stage.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size === 2 && pinchStart) {
        const pts = Array.from(pointers.values());
        const newDist = Math.max(10, distOfTwo(pts[0], pts[1]));
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const nextZoom = Math.min(3, Math.max(1, pinchStart.zoom * (newDist / pinchStart.dist)));
        const factor = nextZoom / pinchStart.zoom;
        zoom = nextZoom;
        tx = pinchStart.tx * factor + (midX - pinchStart.midX);
        ty = pinchStart.ty * factor + (midY - pinchStart.midY);
        clampAndRender();
      } else if (pointers.size === 1 && dragStart) {
        tx = dragStart.tx + (e.clientX - dragStart.x);
        ty = dragStart.ty + (e.clientY - dragStart.y);
        clampAndRender();
      }
    });

    const releasePointer = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size === 1) {
        const rem = Array.from(pointers.values())[0];
        dragStart = { x: rem.x, y: rem.y, tx, ty };
        pinchStart = null;
      } else if (pointers.size === 0) {
        dragStart = null;
        pinchStart = null;
        pulseInteraction();
      }
    };
    stage.addEventListener('pointerup', releasePointer);
    stage.addEventListener('pointercancel', releasePointer);

    stage.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        pulseInteraction();
        const delta = e.deltaY < 0 ? 0.12 : -0.12;
        setZoom(zoom + delta);
      },
      { passive: false }
    );

    stage.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        pulseInteraction();
        tx -= 10;
        clampAndRender();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        pulseInteraction();
        tx += 10;
        clampAndRender();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        pulseInteraction();
        ty -= 10;
        clampAndRender();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        pulseInteraction();
        ty += 10;
        clampAndRender();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        pulseInteraction();
        setZoom(zoom + 0.15);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        pulseInteraction();
        setZoom(zoom - 0.15);
      } else if (e.key === '0') {
        e.preventDefault();
        pulseInteraction();
        zoom = 1;
        tx = 0;
        ty = 0;
        rotation = 0;
        clampAndRender();
      }
    });

    applyBtn.addEventListener('click', async () => {
      errBox.hidden = true;
      applyBtn.disabled = true;
      applyBtn.textContent = 'Procesando…';
      try {
        const { stageSize, baseScale } = getMetrics();
        const ratio = outputSize / stageSize;
        const canvas = document.createElement('canvas');
        canvas.width = outputSize;
        canvas.height = outputSize;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.translate(outputSize / 2 + tx * ratio, outputSize / 2 + ty * ratio);
        ctx.scale(baseScale * zoom * ratio, baseScale * zoom * ratio);
        ctx.rotate((rotation * Math.PI) / 180);
        ctx.drawImage(loadedImg, -loadedImg.naturalWidth / 2, -loadedImg.naturalHeight / 2);

        const toBlobPromise = (mime) =>
          new Promise((resBlob) => canvas.toBlob((b) => resBlob(b), mime, quality));

        let blob = await toBlobPromise('image/webp');
        if (!blob) blob = await toBlobPromise('image/jpeg');
        if (!blob) throw new Error('No se pudo exportar la foto encuadrada.');

        const dataUrl = await new Promise((resUrl, rejUrl) => {
          const reader = new FileReader();
          reader.onload = () => resUrl(String(reader.result || ''));
          reader.onerror = () => rejUrl(new Error('No se pudo codificar la foto.'));
          reader.readAsDataURL(blob);
        });

        finish({ blob, dataUrl, width: outputSize, height: outputSize });
      } catch (err) {
        errBox.textContent = err?.message || 'No se pudo recortar esta imagen.';
        errBox.hidden = false;
        applyBtn.disabled = false;
        applyBtn.textContent = 'Aplicar encuadre';
      }
    });

    window.addEventListener('resize', clampAndRender);
    dlg.showModal();
    requestAnimationFrame(clampAndRender);
  });
}
