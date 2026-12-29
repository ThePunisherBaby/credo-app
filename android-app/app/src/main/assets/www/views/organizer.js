// views/organizer.js — Credo Event Producer Studio (v123 · Arquitectura Unificada sin Duplicación)
// Combina las 8 pantallas aprobadas en Tema 05 · Carbon & Signal Blue (#0C0C0C / #161616 Dark · #FFFFFF / #F6F6F6 Light · #007AFF CTAs)
// CERO figuras de recinto, CERO precios inventados, CERO contabilidad de costes/gastos.

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderQrSvgImg(rawSvg, fallbackHtml = '') {
  const s = String(rawSvg || '').trim();
  if (!s || !s.startsWith('<svg')) return fallbackHtml;
  const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
  return `<img src="${dataUri}" alt="Código QR de boleta" class="qr-svg-img" style="display:block;width:100%;height:100%;object-fit:contain" />`;
}

function formatMoney(cents, currency = 'DOP') {
  const val = Number(cents || 0) / 100;
  const cur = String(currency || 'DOP').toUpperCase();
  const prefix = cur === 'DOP' ? 'RD$' : '$';
  return `${prefix}${val.toLocaleString('en-US', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatUsdFromDopCents(dopCents, fxRate = 61.5) {
  const rate = Number(fxRate) >= 40 ? Number(fxRate) : 61.5;
  const usdCents = Math.max(0, Math.round(Number(dopCents || 0) / rate));
  return `$${(usdCents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
}

function formatDateShort(iso) {
  if (!iso) return 'Sin fecha';
  try {
    return new Date(iso).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return 'Sin fecha';
  }
}

function formatDateTime(iso) {
  if (!iso) return 'Por confirmar';
  try {
    return new Date(iso).toLocaleString('es-DO', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Por confirmar';
  }
}

function formatTimeOnly(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

function relTimeShort(iso) {
  if (!iso) return '';
  const diff = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return 'ahora';
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  return `hace ${Math.floor(diff / 86400)} d`;
}

function toDatetimeLocalValue(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

function statusMeta(status) {
  switch (status) {
    case 'published':
      return { label: 'En venta', cls: 'is-live' };
    case 'paused':
      return { label: 'Pausado', cls: 'is-paused' };
    case 'completed':
      return { label: 'Finalizado', cls: 'is-done' };
    case 'cancelled':
      return { label: 'Cancelado', cls: 'is-off' };
    default:
      return { label: 'Borrador', cls: 'is-draft' };
  }
}

function playScanBeep(ok) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = ok ? 'sine' : 'sawtooth';
    osc.frequency.setValueAtTime(ok ? 880 : 210, ctx.currentTime);
    if (ok) osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {}
}

function smoothBezierPath(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function buildInteractiveSalesChart(daily = [], mode = 'revenue', currency = 'USD', activeIdx = -1) {
  const rows = Array.isArray(daily) ? daily : [];
  if (rows.length === 0) {
    return `<div class="prod-chart-empty">Sin movimientos registrados en los últimos 14 días.</div>`;
  }
  const isWide = typeof window !== 'undefined' && window.innerWidth >= 1100;
  const w = isWide ? 1160 : 680;
  const h = isWide ? 210 : 178;
  const padL = 46;
  const padR = 16;
  const padT = 22;
  const padB = 26;
  const vals = rows.map((r) => (mode === 'revenue' ? Number(r.revenue_cents || 0) : Number(r.tickets || 0)));
  const maxRaw = Math.max(1, ...vals);
  const pts = rows.map((r, i) => {
    const x = padL + (rows.length === 1 ? (w - padL - padR) / 2 : (i / (rows.length - 1)) * (w - padL - padR));
    const v = vals[i];
    const y = h - padB - (v / maxRaw) * (h - padT - padB);
    return { x, y, v, idx: i, day: r.day, tickets: Number(r.tickets || 0), revenue_cents: Number(r.revenue_cents || 0) };
  });

  // Auto-highlight highest point when user hasn't hovered
  let peakIdx = 0;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].v >= pts[peakIdx].v) peakIdx = i;
  }
  const focusIdx = activeIdx >= 0 && activeIdx < pts.length ? activeIdx : (pts[peakIdx].v > 0 ? peakIdx : pts.length - 1);
  const focusPt = pts[focusIdx];
  const lineD = smoothBezierPath(pts);
  const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${(h - padB).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(h - padB).toFixed(1)} Z`;

  const yTicks = [0, 0.5, 1].map((f) => {
    const val = Math.round(maxRaw * f);
    const y = h - padB - f * (h - padT - padB);
    const lbl = mode === 'revenue'
      ? (val >= 100000 ? `${currency === 'DOP' ? 'RD$' : '$'}${(val / 100000).toFixed(1)}k` : formatMoney(val, currency))
      : String(val);
    return { y, lbl };
  });

  const fmtDay = (dStr) => {
    try {
      const dt = new Date(`${String(dStr).slice(0, 10)}T12:00:00`);
      return dt.toLocaleDateString('es-DO', { day: '2-digit', month: 'short' }).replace('.', '');
    } catch {
      return String(dStr || '').slice(5);
    }
  };

  const tooltipText = `${fmtDay(focusPt.day)} · ${formatMoney(focusPt.revenue_cents, currency)} · ${focusPt.tickets} ${focusPt.tickets === 1 ? 'boleta' : 'boletas'}`;

  return `
    <div class="prod-chart-wrap">
      <div class="prod-chart-tooltip" id="prodChartTip">${escHtml(tooltipText)}</div>
      <svg class="prod-sales-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Curva de taquilla últimos 14 días">
        <defs>
          <linearGradient id="prodAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="currentColor" stop-opacity="0.16" />
            <stop offset="100%" stop-color="currentColor" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${yTicks
          .map(
            (t) => `
          <line x1="${padL}" y1="${t.y.toFixed(1)}" x2="${w - padR}" y2="${t.y.toFixed(1)}" class="prod-svg-grid" />
          <text x="${padL - 8}" y="${(t.y + 3.5).toFixed(1)}" text-anchor="end" class="prod-svg-ylbl">${escHtml(t.lbl)}</text>
        `
          )
          .join('')}
        <line x1="${focusPt.x.toFixed(1)}" y1="${padT}" x2="${focusPt.x.toFixed(1)}" y2="${h - padB}" class="prod-svg-guide" />
        <path d="${areaD}" fill="url(#prodAreaGrad)" />
        <path d="${lineD}" class="prod-svg-line" />
        ${pts
          .map((p, i) => {
            const isFocus = i === focusIdx;
            return `
              <g class="prod-svg-hit" data-chart-idx="${i}">
                <rect x="${(p.x - 18).toFixed(1)}" y="${padT}" width="36" height="${h - padT - padB}" fill="transparent" />
                ${isFocus || p.v > 0
                  ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isFocus ? 5.2 : 3.2}" class="${isFocus ? 'prod-svg-dot-focus' : 'prod-svg-dot'}" />`
                  : ''}
              </g>
            `;
          })
          .join('')}
        ${[0, Math.floor(pts.length / 2), pts.length - 1]
          .filter((v, idx, arr) => arr.indexOf(v) === idx)
          .map((i) => `<text x="${pts[i].x.toFixed(1)}" y="${h - 6}" text-anchor="middle" class="prod-svg-xlbl">${fmtDay(pts[i].day)}</text>`)
          .join('')}
      </svg>
    </div>
  `;
}

export async function mount({ root, app, signal, params }) {
  if (!app.user || !app.isEventProducerUser?.()) {
    root.innerHTML = `
      <div class="org-shell">
        <div class="org-empty-card">
          <h1>Acceso restringido</h1>
          <p>El Estudio de Productor de Eventos está reservado para el equipo productor de Credo.</p>
          <button type="button" class="btn-blue-primary" id="orgBackExploreBtn">Volver a Explorar</button>
        </div>
      </div>
    `;
    root.querySelector('#orgBackExploreBtn')?.addEventListener('click', () => {
      location.hash = '#/explore';
    });
    return { cleanup() {} };
  }

  let viewMode = params?.eventId ? 'event' : 'list'; // 'list' | 'builder' | 'event'
  let builderTarget = null; // null = create new, event object = edit
  let activeTab = 'sales'; // 'sales' | 'localities' | 'attendees' | 'promos' | 'scanner'
  let chartMode = 'revenue'; // 'revenue' | 'tickets'
  let chartFocusIdx = -1;
  let listStatusFilter = 'all';
  let listSearchQ = '';
  let dash = null;
  let selectedEventId = params?.eventId ? Number(params.eventId) : null;
  let detail = null;
  let selectedTierId = null;
  let selectedAddonId = null;
  let selectedAddonCategory = '';
  let pendingCategories = [];
  let fxRateDop = 61.5;

  // Attendee manifest + slide-over Ticket Inspector state
  let attQ = '';
  let attZone = 'all';
  let attStatus = 'all';
  let selectedTicketId = null;
  const ticketQrCache = new Map();

  // Courtesy live preview state
  let lastIssuedCourtesy = null;
  let courtesyKind = 'vip_guest';
  let inlineCouponType = 'percent';

  // Camera QR scanner state
  let loading = true;
  let camStream = null;
  let camRaf = 0;
  let lastScanVal = '';
  let lastScanAt = 0;
  let lastScanRes = null;

  function stopCamera() {
    if (camRaf) {
      cancelAnimationFrame(camRaf);
      camRaf = 0;
    }
    if (camStream) {
      camStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      camStream = null;
    }
  }

  root.innerHTML = `
    <div class="org-shell prod-shell" id="orgShell">
      <div class="skeleton" style="height:64px;border-radius:16px;margin-bottom:12px"></div>
      <div class="skeleton" style="height:120px;border-radius:18px;margin-bottom:12px"></div>
      <div class="skeleton" style="height:280px;border-radius:18px"></div>
    </div>
    <dialog id="orgQrDialog" class="credo-bento-dialog credo-qr-dialog" closedby="any" aria-labelledby="orgQrTitle"></dialog>
    <dialog id="orgTransferDialog" class="credo-bento-dialog" closedby="any" aria-labelledby="orgTrTitle"></dialog>
    <dialog id="orgPhaseDialog" class="credo-bento-dialog prod-phase-dialog" closedby="any" aria-labelledby="orgPhaseTitle"></dialog>
    <dialog id="orgRevokeDialog" class="credo-bento-dialog prod-phase-dialog" closedby="any" aria-labelledby="orgRevokeTitle"></dialog>
  `;

  const shell = root.querySelector('#orgShell');
  const qrDlg = root.querySelector('#orgQrDialog');
  const trDlg = root.querySelector('#orgTransferDialog');
  const phaseDlg = root.querySelector('#orgPhaseDialog');
  const revokeDlg = root.querySelector('#orgRevokeDialog');

  async function loadDashboard({ keepSelection = true } = {}) {
    loading = true;
    try {
      dash = await app.api('/api/v1/events/organizer/dashboard', { signal, noCache: true });
      if (Number(dash?.fx_rate_dop_per_usd) >= 40) fxRateDop = Number(dash.fx_rate_dop_per_usd);
      const events = dash?.events || [];
      if (selectedEventId && !events.some((e) => Number(e.id) === Number(selectedEventId))) {
        selectedEventId = null;
        if (viewMode === 'event') viewMode = 'list';
      }
      if (viewMode === 'event' && selectedEventId) {
        if (dash?.primary_detail?.event?.id === Number(selectedEventId)) {
          detail = dash.primary_detail;
        } else {
          detail = await app.api(`/api/v1/events/organizer/events/${selectedEventId}/detail`, { signal, noCache: true });
        }
        if (!keepSelection || !selectedTierId || !(detail?.tiers || []).some((t) => Number(t.id) === Number(selectedTierId))) {
          selectedTierId = detail?.tiers?.[0]?.id || null;
        }
      } else if (viewMode === 'list') {
        detail = null;
      }
    } catch (err) {
      if (!signal.aborted) app.toast(err.message || 'No se pudo cargar Eventos.');
    } finally {
      loading = false;
      if (!signal.aborted) render();
    }
  }

  async function openEventWorkspace(evId, initialTab = 'sales') {
    stopCamera();
    selectedEventId = Number(evId);
    viewMode = 'event';
    activeTab = initialTab || 'sales';
    selectedTierId = null;
    selectedAddonId = null;
    selectedAddonCategory = '';
    pendingCategories = [];
    selectedTicketId = null;
    chartFocusIdx = -1;
    lastIssuedCourtesy = null;
    try {
      detail = await app.api(`/api/v1/events/organizer/events/${selectedEventId}/detail`, { signal, noCache: true });
      if (Number(detail?.fx_rate_dop_per_usd) >= 40) fxRateDop = Number(detail.fx_rate_dop_per_usd);
      selectedTierId = detail?.tiers?.[0]?.id || null;
      selectedTicketId = detail?.tickets?.[0]?.id || null;
      render();
    } catch (err) {
      app.toast(err.message || 'No se pudo abrir el evento.');
    }
  }

  async function refreshCurrentEvent() {
    if (!selectedEventId) {
      await loadDashboard({ keepSelection: false });
      return;
    }
    try {
      const [newDash, newDetail] = await Promise.all([
        app.api('/api/v1/events/organizer/dashboard', { signal, noCache: true }),
        app.api(`/api/v1/events/organizer/events/${selectedEventId}/detail`, { signal, noCache: true }),
      ]);
      dash = newDash;
      detail = newDetail;
      if (Number(newDetail?.fx_rate_dop_per_usd || newDash?.fx_rate_dop_per_usd) >= 40) {
        fxRateDop = Number(newDetail?.fx_rate_dop_per_usd || newDash?.fx_rate_dop_per_usd);
      }
      if (selectedTierId !== 'new' && !(detail?.tiers || []).some((t) => Number(t.id) === Number(selectedTierId))) {
        selectedTierId = detail?.tiers?.[0]?.id || null;
      }
      if (selectedTicketId && !(detail?.tickets || []).some((t) => Number(t.id) === Number(selectedTicketId))) {
        selectedTicketId = detail?.tickets?.[0]?.id || null;
      }
      render();
    } catch (err) {
      app.toast(err.message || 'Error al actualizar el evento.');
    }
  }

  function copyEventShareLink(ev) {
    const shareUrl = `${location.origin}/#/explore?filter=events&openEvent=${ev.id}`;
    navigator.clipboard?.writeText(shareUrl).then(
      () => app.toast('Enlace directo de boletería copiado.'),
      () => app.toast(shareUrl)
    );
  }

  async function toggleEventStatus(ev, nextStatus) {
    try {
      await app.api(`/api/v1/events/organizer/events/${ev.id}/status`, {
        method: 'POST',
        body: { status: nextStatus },
      });
      app.toast(nextStatus === 'published' ? 'Evento publicado y en venta.' : nextStatus === 'paused' ? 'Venta pausada.' : 'Estado actualizado.');
      if (viewMode === 'event' && Number(selectedEventId) === Number(ev.id)) {
        await refreshCurrentEvent();
      } else {
        await loadDashboard({ keepSelection: true });
      }
    } catch (err) {
      app.toast(err.message || 'No se pudo cambiar el estado.');
    }
  }

  async function duplicateEvent(ev) {
    try {
      await app.api(`/api/v1/events/organizer/events/${ev.id}/duplicate`, { method: 'POST' });
      app.toast('Evento duplicado como borrador.');
      await loadDashboard({ keepSelection: false });
    } catch (err) {
      app.toast(err.message || 'No se pudo duplicar el evento.');
    }
  }

  async function deleteEvent(ev) {
    if (!confirm(`¿Eliminar permanentemente «${ev.title}» y sus localidades? Esta acción no se puede deshacer.`)) return;
    try {
      await app.api(`/api/v1/events/organizer/events/${ev.id}`, { method: 'DELETE' });
      app.toast('Evento eliminado.');
      if (Number(selectedEventId) === Number(ev.id)) {
        selectedEventId = null;
        viewMode = 'list';
      }
      await loadDashboard({ keepSelection: false });
    } catch (err) {
      app.toast(err.message || 'No se pudo eliminar el evento.');
    }
  }

  async function downloadTicketInvoicePdf(ticket) {
    if (!ticket?.id) return;
    try {
      const tok = app.token || localStorage.getItem('credo-token') || '';
      const res = await fetch(`/api/v1/events/tickets/${ticket.id}/invoice.pdf`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || 'No se pudo generar el Invoice PDF.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Credo-Invoice-Boleta-${ticket.ticket_code || ticket.id}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      app.toast(err.message || 'Error descargando el Invoice PDF.');
    }
  }

  function openQrModal(ticket, titleLabel = 'Pase QR Oficial') {
    if (!ticket) return;
    const evObj = ticket.event || detail?.event || {};
    qrDlg.innerHTML = `
      <div class="bento-dlg-head">
        <h1 id="orgQrTitle" style="margin:0;font-size:1.08rem">${app.esc(titleLabel)}</h1>
        <button type="button" class="bento-dlg-close" data-close-org-qr aria-label="Cerrar">✕</button>
      </div>
      <div class="bento-dlg-body">
        <div class="qr-pass-card">
          <div class="qr-pass-top">
            <span class="ticket-status-pill ticket-status-pill--${ticket.status === 'cancelled' ? 'revoked' : ticket.status === 'checked_in' ? 'used' : 'valid'}">
              ${ticket.status === 'checked_in' ? '✓ YA INGRESÓ' : ticket.status === 'cancelled' ? '✕ REVOCADA' : '● VÁLIDA EN PUERTA'}
            </span>
            <span class="qr-pass-qty">${ticket.quantity} ${Number(ticket.quantity) === 1 ? 'ENTRADA' : 'ENTRADAS'}</span>
          </div>
          ${ticket.status === 'cancelled' ? `
            <div class="prod-revoke-notice" style="margin:0 0 10px;text-align:left">
              <strong>Boleta revocada — QR desactivado</strong>
              <span>${app.esc(ticket.revoked_reason || 'Anulada desde el panel administrativo.')}</span>
            </div>
          ` : ''}
          <h2 class="qr-pass-title">${app.esc(evObj.title || 'Evento Credo')}</h2>
          <p class="qr-pass-sub">${app.esc([evObj.venue_name, evObj.city].filter(Boolean).join(' · '))}</p>
          <div class="qr-pass-meta-grid">
            <div><span>LOCALIDAD</span><strong>${app.esc(ticket.tier_name || 'General')}</strong></div>
            <div><span>PUERTA</span><strong>${app.esc(ticket.gate_label || 'Puerta Principal')}</strong></div>
            <div><span>TITULAR</span><strong>${app.esc(ticket.attendee_name || 'Asistente')}</strong></div>
            <div><span>${ticket.quote_number ? 'COTIZACIÓN' : 'TIPO'}</span><strong>${app.esc(ticket.quote_number || String(ticket.ticket_kind || ticket.payment_provider || 'boleta').toUpperCase())}</strong></div>
          </div>
          ${Array.isArray(ticket.order_items) && ticket.order_items.length > 0 ? `
            <div class="qr-order-items">
              <div class="qr-order-items-head">Detalle del pedido incluido en QR</div>
              ${ticket.order_items.map((it) => `
                <div class="qr-order-item-row">
                  <span><strong>${Number(it.quantity || 1)}×</strong> ${app.esc(it.name)} <em>${app.esc(it.category || '')}</em></span>
                  <span>${Number(it.total_cents || 0) <= 0 ? 'Gratis' : formatMoney(it.total_cents, ticket.currency || evObj.currency || 'DOP')}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}
          <div class="qr-pass-tear" aria-hidden="true"></div>
          <div class="qr-pass-canvas">${renderQrSvgImg(ticket.qr_svg, '')}</div>
          <div class="qr-pass-code">${app.esc(ticket.ticket_code)}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
            <button type="button" class="btn-blue-primary" id="orgDownloadInvBtn" style="flex:1">↓ Descargar Invoice PDF</button>
            <button type="button" class="prod-btn-sec" id="orgCopyQrBtn" style="flex:1">Copiar Código QR</button>
            ${ticket.status !== 'cancelled' ? `<button type="button" class="prod-btn-danger" id="orgQrRevokeBtn" style="width:100%">Revocar boleta</button>` : ''}
          </div>
        </div>
      </div>
    `;
    qrDlg.querySelector('[data-close-org-qr]')?.addEventListener('click', () => qrDlg.close());
    qrDlg.querySelector('#orgDownloadInvBtn')?.addEventListener('click', () => downloadTicketInvoicePdf(ticket));
    qrDlg.querySelector('#orgCopyQrBtn')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(ticket.qr_payload || ticket.ticket_code);
      app.toast('Código QR copiado al portapapeles.');
    });
    qrDlg.querySelector('#orgQrRevokeBtn')?.addEventListener('click', () => {
      qrDlg.close();
      openRevokeTicketModal(ticket);
    });
    if (!qrDlg.open) qrDlg.showModal();
  }

  function openRevokeTicketModal(ticket) {
    if (!ticket || !revokeDlg) return;
    const evObj = detail?.event || ticket.event || {};
    const presets = [
      'Solicitud del asistente',
      'Registro duplicado',
      'Error de emisión',
      'Reembolso / Pago anulado',
      'Incumplimiento de normas',
    ];
    revokeDlg.innerHTML = `
      <div class="prod-modal-head">
        <div>
          <span class="prod-eyebrow" style="margin-bottom:4px;color:#EF4444">REVOCACIÓN DE BOLETA QR</span>
          <h2 id="orgRevokeTitle" style="margin:0;font-size:1.1rem">Revocar boleta ${app.esc(ticket.ticket_code)}</h2>
        </div>
        <button type="button" class="bento-close-btn" data-close-revoke aria-label="Cerrar">✕</button>
      </div>
      <form id="orgRevokeForm" class="org-form-stack" style="padding:18px 20px">
        <div class="prod-revoke-ticket-summary">
          <strong>${app.esc(ticket.attendee_name || 'Asistente')}</strong>
          <span>${app.esc(ticket.attendee_email || 'Sin correo')} · ${app.esc(ticket.tier_name || 'General')} ×${Number(ticket.quantity || 1)} · ${ticket.payment_provider === 'courtesy' ? 'Cortesía' : formatMoney(ticket.total_cents, ticket.currency || evObj.currency)}</span>
        </div>

        <p class="prod-phase-desc">
          Al revocar esta boleta, su <strong>código QR quedará bloqueado de inmediato</strong> en el escáner de puerta, desaparecerá de la billetera activa del asistente y se <strong>devolverá el cupo y stock</strong> de entradas y extras al inventario.
        </p>

        <div>
          <span class="t-caption" style="display:block;margin-bottom:6px;font-weight:700">Motivo rápido</span>
          <div class="pb-tpl-chips">
            ${presets.map((p) => `<button type="button" class="prod-btn-sec prod-btn-xs" data-rev-preset="${app.esc(p)}">${app.esc(p)}</button>`).join('')}
          </div>
        </div>

        <label class="org-field">
          <span>Motivo de revocación (opcional)</span>
          <input id="orgRevReason" maxlength="320" placeholder="Ej. Registro duplicado o solicitud del titular" />
        </label>

        ${ticket.attendee_email || ticket.user_id ? `
          <label class="prod-phase-notify-card">
            <div>
              <strong>Notificar al titular</strong>
              <span>Envía correo oficial y aviso en Credo informando que su boleta fue revocada.</span>
            </div>
            <input type="checkbox" switch id="orgRevNotify" checked />
          </label>
        ` : ''}

        <div class="prod-modal-foot">
          <button type="button" class="prod-btn-ghost" data-close-revoke>Cancelar</button>
          <button type="submit" class="prod-btn-danger" id="orgRevConfirmBtn">Revocar boleta ahora</button>
        </div>
      </form>
    `;

    revokeDlg.querySelectorAll('[data-close-revoke]').forEach((b) => b.addEventListener('click', () => revokeDlg.close()));
    revokeDlg.querySelectorAll('[data-rev-preset]').forEach((b) =>
      b.addEventListener('click', () => {
        const inp = revokeDlg.querySelector('#orgRevReason');
        if (inp) {
          inp.value = b.dataset.revPreset;
          inp.focus();
        }
      })
    );
    revokeDlg.querySelector('#orgRevokeForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = revokeDlg.querySelector('#orgRevConfirmBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Revocando boleta…';
      }
      try {
        const reason = String(revokeDlg.querySelector('#orgRevReason')?.value || '').trim();
        const notify_holder = Boolean(revokeDlg.querySelector('#orgRevNotify')?.checked);
        await app.api(`/api/v1/events/organizer/tickets/${ticket.id}/revoke`, {
          method: 'POST',
          body: { reason, notify_holder },
        });
        ticketQrCache.delete(Number(ticket.id));
        revokeDlg.close();
        app.toast('Boleta revocada, QR invalidado y cupo liberado.');
        await refreshCurrentEvent();
      } catch (err) {
        app.toast(err.message || 'No se pudo revocar la boleta.');
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Revocar boleta ahora';
        }
      }
    });

    if (!revokeDlg.open) revokeDlg.showModal();
  }

  function openTransferModal(ticket) {
    if (!ticket) return;
    trDlg.innerHTML = `
      <div class="bento-dlg-head">
        <h1 id="orgTrTitle" style="margin:0;font-size:1.05rem">Transferir / Editar Titular</h1>
        <button type="button" class="bento-dlg-close" data-close-tr aria-label="Cerrar">✕</button>
      </div>
      <form id="orgTrForm" class="bento-dlg-body org-form-stack">
        <p class="t-caption" style="margin:0">Boleta <strong>${app.esc(ticket.ticket_code)}</strong> · ${app.esc(ticket.tier_name || 'General')} (×${ticket.quantity})</p>
        <label class="org-field">
          <span>Nombre del nuevo titular *</span>
          <input id="otrName" required value="${app.esc(ticket.attendee_name || '')}" />
        </label>
        <label class="org-field">
          <span>Correo electrónico del titular</span>
          <input id="otrEmail" type="email" value="${app.esc(ticket.attendee_email || '')}" placeholder="titular@correo.com" />
        </label>
        <div class="prod-modal-foot">
          <button type="button" class="prod-btn-ghost" data-close-tr>Cancelar</button>
          <button type="submit" class="btn-blue-primary">Guardar titular</button>
        </div>
      </form>
    `;
    trDlg.querySelectorAll('[data-close-tr]').forEach((b) => b.addEventListener('click', () => trDlg.close()));
    trDlg.querySelector('#orgTrForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await app.api(`/api/v1/events/organizer/tickets/${ticket.id}/transfer`, {
          method: 'PUT',
          body: {
            attendee_name: trDlg.querySelector('#otrName').value.trim(),
            attendee_email: trDlg.querySelector('#otrEmail').value.trim(),
          },
        });
        ticketQrCache.delete(Number(ticket.id));
        trDlg.close();
        app.toast('Titular actualizado correctamente.');
        await refreshCurrentEvent();
      } catch (err) {
        app.toast(err.message || 'No se pudo actualizar el titular.');
      }
    });
    if (!trDlg.open) trDlg.showModal();
  }

  function renderEnvSwitchHtml(phase, { idPrefix = 'wsEnv' } = {}) {
    const isPre = phase === 'preregister';
    return `
      <div class="prod-env-switch" role="radiogroup" aria-label="Modo del evento: PRE o LAUNCH">
        <button type="button" class="prod-env-opt is-pre${isPre ? ' is-active' : ''}" id="${idPrefix}Pre" data-env-phase="preregister" role="radio" aria-checked="${isPre ? 'true' : 'false'}">
          <span class="prod-env-dot" aria-hidden="true"></span>
          <span>PRE</span>
        </button>
        <button type="button" class="prod-env-opt is-launch${!isPre ? ' is-active' : ''}" id="${idPrefix}Launch" data-env-phase="open" role="radio" aria-checked="${!isPre ? 'true' : 'false'}">
          <span class="prod-env-dot" aria-hidden="true"></span>
          <span>LAUNCH</span>
        </button>
      </div>
    `;
  }

  function openPhaseSwitchModal(ev, targetPhase, preregCount = 0) {
    if (!ev || !phaseDlg) return;
    const toLaunch = targetPhase === 'open';
    const defaultTitle = `¡Boletería abierta para ${ev.title}!`;
    const defaultMsg = `¡Llegó el momento! Ya abrimos oficialmente el registro real de boletas y checkout para ${ev.title}.\n\nEntra ahora a Credo, agrega tu entrada y los kits o extras que desees al carrito, revisa tu cotización y descarga tu boleta oficial con QR e Invoice PDF.`;

    phaseDlg.innerHTML = `
      <div class="prod-modal-head">
        <div>
          <span class="prod-eyebrow" style="margin-bottom:4px">CONTROL DE LANZAMIENTO</span>
          <h2 id="orgPhaseTitle" style="margin:0;font-size:1.12rem">${toLaunch ? 'Activar modo LAUNCH' : 'Cambiar a modo PRE'}</h2>
        </div>
        <button type="button" class="bento-close-btn" data-close-phase aria-label="Cerrar">✕</button>
      </div>
      <form id="orgPhaseForm" class="org-form-stack" style="padding:18px 20px">
        <div class="prod-phase-flow">
          <span class="prod-env-pill ${toLaunch ? 'is-pre' : 'is-launch'}"><span class="prod-env-dot"></span>${toLaunch ? 'PRE' : 'LAUNCH'}</span>
          <span class="prod-phase-arrow" aria-hidden="true">→</span>
          <span class="prod-env-pill ${toLaunch ? 'is-launch' : 'is-pre'}"><span class="prod-env-dot"></span>${toLaunch ? 'LAUNCH' : 'PRE'}</span>
        </div>

        ${toLaunch ? `
          <p class="prod-phase-desc">
            Al activar <strong>LAUNCH</strong>, el evento abre inmediatamente el registro real, carrito de combos/extras, pasarela de pago y emisión de boletas <strong>QR + Invoice PDF</strong>.${ev.status === 'draft' ? ' Como está en borrador, también se publicará en Explorar.' : ''}
          </p>

          <label class="prod-phase-notify-card">
            <div>
              <strong>Notificar a ${preregCount} ${preregCount === 1 ? 'pre-registrado' : 'pre-registrados'}</strong>
              <span>Envía correo oficial de Credo + notificación en la app con acceso directo al checkout.</span>
            </div>
            <input type="checkbox" switch id="opNotifyCheck" ${preregCount > 0 ? 'checked' : ''} />
          </label>

          <div id="opNotifyFields" class="org-form-stack" ${preregCount > 0 ? '' : 'hidden'}>
            <label class="org-field">
              <span>Título del aviso</span>
              <input id="opTitle" value="${app.esc(defaultTitle)}" maxlength="140" />
            </label>
            <label class="org-field">
              <span>Mensaje para los pre-registrados</span>
              <textarea id="opMessage" rows="4">${app.esc(defaultMsg)}</textarea>
            </label>
          </div>
        ` : `
          <p class="prod-phase-desc">
            Al volver a <strong>PRE</strong>, los nuevos visitantes verán el formulario de <strong>Pre-Registro</strong> y no se emitirán nuevos códigos QR hasta que vuelvas a activar <strong>LAUNCH</strong>. Todas las boletas QR ya emitidas siguen siendo 100% válidas.
          </p>
        `}

        <div class="prod-modal-foot">
          <button type="button" class="prod-btn-ghost" data-close-phase>Cancelar</button>
          <button type="submit" class="${toLaunch ? 'prod-btn-launch' : 'prod-btn-pre'}" id="opConfirmBtn">
            ${toLaunch ? (preregCount > 0 ? `Activar LAUNCH y Notificar (${preregCount})` : 'Activar LAUNCH ahora') : 'Cambiar a modo PRE'}
          </button>
        </div>
      </form>
    `;

    phaseDlg.querySelectorAll('[data-close-phase]').forEach((b) => b.addEventListener('click', () => phaseDlg.close()));
    const notifyChk = phaseDlg.querySelector('#opNotifyCheck');
    const notifyBox = phaseDlg.querySelector('#opNotifyFields');
    const confirmBtn = phaseDlg.querySelector('#opConfirmBtn');
    notifyChk?.addEventListener('change', () => {
      const on = Boolean(notifyChk.checked);
      if (notifyBox) notifyBox.hidden = !on;
      if (confirmBtn && toLaunch) {
        confirmBtn.textContent = on && preregCount > 0 ? `Activar LAUNCH y Notificar (${preregCount})` : 'Activar LAUNCH ahora';
      }
    });

    phaseDlg.querySelector('#orgPhaseForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!confirmBtn) return;
      confirmBtn.disabled = true;
      confirmBtn.textContent = toLaunch ? 'Activando LAUNCH…' : 'Cambiando a PRE…';
      try {
        const notify = Boolean(toLaunch && notifyChk?.checked);
        const body = {
          registration_phase: toLaunch ? 'open' : 'preregister',
          notify_preregistered: notify,
        };
        if (notify) {
          const tVal = String(phaseDlg.querySelector('#opTitle')?.value || '').trim();
          const mVal = String(phaseDlg.querySelector('#opMessage')?.value || '').trim();
          if (tVal) {
            body.title = tVal;
            body.subject = tVal;
          }
          if (mVal) body.message = mVal;
        }
        const r = await app.api(`/api/v1/events/organizer/events/${ev.id}/phase`, {
          method: 'POST',
          body,
        });
        phaseDlg.close();
        if (toLaunch) {
          const sent = r?.broadcast?.email_recipients || 0;
          app.toast(sent > 0 ? `¡Modo LAUNCH activo! Notificando a ${sent} pre-registrados.` : '¡Modo LAUNCH activo! Checkout y QR abiertos.');
        } else {
          app.toast('Evento cambiado a modo PRE (Pre-Registro).');
        }
        await refreshCurrentEvent();
      } catch (err) {
        app.toast(err.message || 'No se pudo cambiar el modo del evento.');
        confirmBtn.disabled = false;
        confirmBtn.textContent = toLaunch ? 'Activar LAUNCH ahora' : 'Cambiar a modo PRE';
      }
    });

    if (!phaseDlg.open) phaseDlg.showModal();
  }

  // ==================== MODE 1: MASTER EVENTS HUB (PANTALLA 01) ====================
  function renderMasterList() {
    const events = dash?.events || [];
    const totalRevenueDopCents = events.reduce((acc, e) => {
      const c = Number(e.revenue_cents || 0);
      return acc + (String(e.currency || 'DOP').toUpperCase() === 'USD' ? Math.round(c * fxRateDop) : c);
    }, 0);
    const activeCount = events.filter((e) => e.status === 'published').length;
    const totalSold = events.reduce((acc, e) => acc + Number(e.sold_count || 0), 0);
    const totalChecked = events.reduce((acc, e) => acc + Number(e.checked_in_count || 0), 0);

    const filtered = events.filter((e) => {
      if (listStatusFilter !== 'all' && e.status !== listStatusFilter) return false;
      if (listSearchQ) {
        const hay = `${e.title || ''} ${e.venue_name || ''} ${e.city || ''}`.toLowerCase();
        if (!hay.includes(listSearchQ.toLowerCase())) return false;
      }
      return true;
    });

    shell.innerHTML = `
      <header class="prod-header">
        <div>
          <span class="prod-eyebrow">CREDO PRODUCER STUDIO · @${app.esc(app.user?.username || 'paulino')}</span>
          <div class="org-title-row">
            <h1>Eventos</h1>
            <span class="prod-role-pill">PRODUCTOR</span>
          </div>
        </div>
        <button type="button" class="btn-blue-primary" id="prodNewEvBtn">+ Crear Evento</button>
      </header>

      <div class="org-kpi-grid">
        <div class="org-kpi-card">
          <span>Recaudado total</span>
          <strong>${formatMoney(totalRevenueDopCents, 'DOP')}</strong>
          <small>Tasa Whop: 1 USD = RD$${fxRateDop.toFixed(2)}</small>
        </div>
        <div class="org-kpi-card">
          <span>En venta</span>
          <strong>${activeCount} / ${events.length}</strong>
        </div>
        <div class="org-kpi-card">
          <span>Boletas emitidas</span>
          <strong>${totalSold.toLocaleString('en-US')}</strong>
        </div>
        <div class="org-kpi-card">
          <span>En puerta</span>
          <strong>${totalChecked.toLocaleString('en-US')}</strong>
        </div>
      </div>

      <div class="prod-toolbar">
        <div class="prod-search-box">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
          <input type="search" id="prodSearchInp" value="${app.esc(listSearchQ)}" placeholder="Buscar evento, lugar o ciudad…" />
        </div>
        <div class="org-tab-strip" style="margin:0" role="tablist" aria-label="Filtrar eventos">
          ${[
            ['all', `Todos`],
            ['published', 'En venta'],
            ['draft', 'Borradores'],
            ['paused', 'Pausados'],
            ['completed', 'Finalizados'],
          ]
            .map(
              ([id, lbl]) =>
                `<button type="button" class="org-tab-btn${listStatusFilter === id ? ' is-active' : ''}" data-pstat="${id}" role="tab" aria-selected="${listStatusFilter === id}">${lbl}</button>`
            )
            .join('')}
        </div>
      </div>

      ${events.length === 0 ? `
        <div class="org-empty-card prod-welcome-empty">
          <div class="prod-empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/><path d="M8 14h4M8 17h2"/></svg>
          </div>
          <h2>Tu Estudio de Boletería está limpio</h2>
          <p>Crea tu primer evento desde cero, sube tu portada HD, define manualmente tus localidades y precios y gestiona taquilla, cortesías VIP y escáner QR en puerta.</p>
          <button type="button" class="btn-blue-primary" id="prodFirstEvBtn">+ Crear mi primer evento</button>
        </div>
      ` : filtered.length === 0 ? `
        <div class="org-empty-card">
          <p>Ningún evento coincide con ese filtro.</p>
        </div>
      ` : `
        <div class="prod-events-list">
          ${filtered
            .map((e) => {
              const sm = statusMeta(e.status);
              const pct = e.capacity > 0 ? Math.min(100, Math.round((Number(e.sold_count || 0) / e.capacity) * 100)) : 0;
              const tiersCnt = Array.isArray(e.tiers) ? e.tiers.length : 0;
              return `
                <article class="prod-ev-card">
                  <div class="prod-ev-thumb" data-open-ws="${e.id}" role="button" tabindex="0">
                    ${e.cover_url ? `<img src="${app.esc(e.cover_url)}" alt="${app.esc(e.title)}" loading="lazy" />` : `<div class="prod-ev-thumb-ph">SIN PORTADA</div>`}
                    ${e.is_featured ? `<span class="prod-ev-feat-tag">DESTACADO</span>` : ''}
                  </div>
                  <div class="prod-ev-main">
                    <div class="prod-ev-top">
                      <span class="prod-status-badge ${sm.cls}">
                        <span class="prod-status-dot"></span>${sm.label}
                      </span>
                      ${e.registration_phase === 'preregister'
                        ? `<span class="prod-env-pill is-pre"><span class="prod-env-dot"></span>PRE · ${Number(e.preregistrations_count || 0)}</span>`
                        : `<span class="prod-env-pill is-launch"><span class="prod-env-dot"></span>LAUNCH</span>`}
                      <span class="prod-ev-date">${app.esc(formatDateTime(e.starts_at))}</span>
                    </div>
                    <h2 class="prod-ev-title" data-open-ws="${e.id}">${app.esc(e.title)}</h2>
                    <p class="prod-ev-venue">${app.esc([e.venue_name, e.city].filter(Boolean).join(' · ') || 'Lugar por definir')} · ${tiersCnt} ${tiersCnt === 1 ? 'localidad' : 'localidades'}</p>
                    <div class="prod-ev-metrics">
                      <div><span>Recaudado</span><strong>${formatMoney(e.revenue_cents || 0, e.currency)}</strong></div>
                      <div><span>Vendidas</span><strong>${Number(e.sold_count || 0)} / ${e.capacity || '∞'}</strong></div>
                      <div><span>Puerta</span><strong>${Number(e.checked_in_count || 0)}</strong></div>
                    </div>
                    <div class="org-progress-track" style="margin:10px 0 12px">
                      <div class="org-progress-fill" style="width:${pct}%"></div>
                    </div>
                    <div class="prod-ev-actions">
                      <button type="button" class="btn-blue-primary prod-btn-sm" data-open-ws="${e.id}">Gestionar</button>
                      <button type="button" class="prod-btn-sec prod-btn-sm" data-open-scan="${e.id}">Escáner QR</button>
                      <button type="button" class="prod-btn-sec prod-btn-sm" data-edit-ev="${e.id}">Editar</button>
                      <button type="button" class="prod-btn-sec prod-btn-sm" data-toggle-ev="${e.id}" data-next="${e.status === 'published' ? 'paused' : 'published'}">
                        ${e.status === 'published' ? 'Pausar' : 'Publicar'}
                      </button>
                      <button type="button" class="prod-btn-sec prod-btn-sm" data-copy-ev="${e.id}">Enlace</button>
                      <button type="button" class="prod-btn-sec prod-btn-sm" data-dup-ev="${e.id}">Duplicar</button>
                      <button type="button" class="org-danger-link" data-del-ev="${e.id}">Eliminar</button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `}
    `;

    const openCreate = () => {
      builderTarget = null;
      viewMode = 'builder';
      render();
    };
    shell.querySelector('#prodNewEvBtn')?.addEventListener('click', openCreate);
    shell.querySelector('#prodFirstEvBtn')?.addEventListener('click', openCreate);
    shell.querySelector('#prodSearchInp')?.addEventListener('input', (e) => {
      listSearchQ = e.target.value;
      renderMasterList();
      const inp = shell.querySelector('#prodSearchInp');
      if (inp) {
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
    });
    shell.querySelectorAll('[data-pstat]').forEach((b) =>
      b.addEventListener('click', () => {
        listStatusFilter = b.dataset.pstat;
        renderMasterList();
      })
    );
    shell.querySelectorAll('[data-open-ws]').forEach((el) =>
      el.addEventListener('click', () => openEventWorkspace(Number(el.dataset.openWs), 'sales'))
    );
    shell.querySelectorAll('[data-open-scan]').forEach((el) =>
      el.addEventListener('click', () => openEventWorkspace(Number(el.dataset.openScan), 'scanner'))
    );
    shell.querySelectorAll('[data-edit-ev]').forEach((el) =>
      el.addEventListener('click', () => {
        const found = events.find((x) => Number(x.id) === Number(el.dataset.editEv));
        if (found) {
          builderTarget = found;
          viewMode = 'builder';
          render();
        }
      })
    );
    shell.querySelectorAll('[data-toggle-ev]').forEach((el) =>
      el.addEventListener('click', () => {
        const found = events.find((x) => Number(x.id) === Number(el.dataset.toggleEv));
        if (found) toggleEventStatus(found, el.dataset.next);
      })
    );
    shell.querySelectorAll('[data-copy-ev]').forEach((el) =>
      el.addEventListener('click', () => {
        const found = events.find((x) => Number(x.id) === Number(el.dataset.copyEv));
        if (found) copyEventShareLink(found);
      })
    );
    shell.querySelectorAll('[data-dup-ev]').forEach((el) =>
      el.addEventListener('click', () => {
        const found = events.find((x) => Number(x.id) === Number(el.dataset.dupEv));
        if (found) duplicateEvent(found);
      })
    );
    shell.querySelectorAll('[data-del-ev]').forEach((el) =>
      el.addEventListener('click', () => {
        const found = events.find((x) => Number(x.id) === Number(el.dataset.delEv));
        if (found) deleteEvent(found);
      })
    );
  }

  // ==================== MODE 2: FULL-PAGE 2-COLUMN EVENT BUILDER (PANTALLA 02) ====================
  function renderEventBuilder() {
    const ev = builderTarget;
    const isEdit = Boolean(ev?.id);
    let coverUrl = ev?.cover_url || '';
    let currency = ev?.currency || 'DOP';
    let isFeatured = Boolean(ev?.is_featured);
    let comboMode = Boolean(ev?.combo_mode);
    let registrationPhase = isEdit ? (ev?.registration_phase === 'preregister' ? 'preregister' : 'open') : 'preregister';
    let uploadingCover = false;
    const draftTiers = []; // Starts 100% empty — ZERO pre-invented prices!
    const draftCategories = []; // [{ name: 'Kits', items: [{ name, price, stock, description }] }]

    shell.innerHTML = `
      <form id="prodBuilderForm" class="prod-builder-page">
        <header class="prod-builder-topbar">
          <div class="prod-builder-top-left">
            <button type="button" class="prod-back-link" id="pbBackBtn">‹ Volver a Eventos</button>
            <div class="prod-builder-divider" aria-hidden="true"></div>
            <div>
              <h1>${isEdit ? 'Editar Evento' : 'Crear Nuevo Evento'}</h1>
              <span>Credo Event Producer Studio</span>
            </div>
          </div>
          <div class="prod-builder-top-actions">
            ${renderEnvSwitchHtml(registrationPhase, { idPrefix: 'pbEnv' })}
            <button type="button" class="prod-btn-sec" id="pbDraftBtn">${isEdit ? 'Guardar como borrador' : 'Guardar borrador'}</button>
            <button type="submit" class="btn-blue-primary" id="pbPublishBtn">${isEdit ? 'Guardar cambios' : 'Publicar Evento'}</button>
          </div>
        </header>

        <div class="prod-env-ribbon ${registrationPhase === 'preregister' ? 'is-pre' : 'is-launch'}" id="pbEnvRibbon">
          <div class="prod-env-ribbon-copy">
            <span class="prod-env-dot" aria-hidden="true"></span>
            <span id="pbEnvRibbonText">
              ${registrationPhase === 'preregister'
                ? '<strong>MODO PRE (Pre-Registro):</strong> los asistentes se pre-registran sin generar pase QR todavía. Cuando cambies a <strong>LAUNCH</strong> se abre el checkout y se les notifica automáticamente.'
                : '<strong>MODO LAUNCH (En vivo):</strong> boletería oficial, carrito de combos/extras, QR e Invoice PDF activos desde que publiques.'}
            </span>
          </div>
        </div>

        <div class="prod-builder-grid">
          <!-- LEFT COLUMN: COVER + GENERAL INFO -->
          <div class="prod-builder-col">
            <section class="org-card">
              <span class="prod-eyebrow" style="margin-bottom:10px">PORTADA DEL EVENTO</span>
              <div class="pb-cover-stage" id="pbCoverStage">
                ${coverUrl
                  ? `<img src="${app.esc(coverUrl)}" alt="Portada del evento" /><span class="pb-cover-badge">16:9 HD · Auto-optimizado</span>`
                  : `<div class="pb-cover-empty"><strong>Sube la portada oficial de tu evento</strong><span>Recomendado 16:9 HD · JPG, PNG o WebP</span></div>`}
              </div>
              <div class="pb-cover-bar">
                <input type="file" id="pbCoverFile" accept="image/*" hidden />
                <button type="button" class="prod-btn-sec prod-btn-sm" id="pbUploadBtn">↑ Subir desde dispositivo</button>
                <input type="url" id="pbCoverUrl" value="${app.esc(coverUrl)}" placeholder="O pega URL directa (https://…)" />
                ${coverUrl ? `<button type="button" class="org-danger-link" id="pbClearCoverBtn">Quitar</button>` : ''}
              </div>
              <small id="pbUploadMsg" class="t-caption" style="display:block;margin-top:6px"></small>
            </section>

            <section class="org-card org-form-stack">
              <span class="prod-eyebrow">INFORMACIÓN GENERAL</span>
              <div class="org-form-2col">
                <label class="org-field">
                  <span>Nombre del evento *</span>
                  <input id="pbTitle" required value="${app.esc(ev?.title || '')}" placeholder="Ej. Noche de Adoración 2026" />
                </label>
                <label class="org-field">
                  <span>Subtítulo</span>
                  <input id="pbSub" value="${app.esc(ev?.subtitle || '')}" placeholder="Edición Especial" />
                </label>
              </div>
              <div class="org-form-2col">
                <label class="org-field">
                  <span>Recinto / Lugar *</span>
                  <input id="pbVenue" required value="${app.esc(ev?.venue_name || '')}" placeholder="Nombre del anfiteatro o salón" />
                </label>
                <label class="org-field">
                  <span>Ciudad *</span>
                  <input id="pbCity" required value="${app.esc(ev?.city || '')}" placeholder="Santo Domingo" />
                </label>
              </div>
              <label class="org-field">
                <span>Dirección exacta</span>
                <input id="pbAddr" value="${app.esc(ev?.address || '')}" placeholder="Avenida, calle y sector" />
              </label>
              <div class="org-form-2col">
                <label class="org-field">
                  <span>Fecha y hora de inicio *</span>
                  <input id="pbStarts" type="datetime-local" required value="${app.esc(toDatetimeLocalValue(ev?.starts_at))}" />
                </label>
                <label class="org-field">
                  <span>Apertura de puertas</span>
                  <input id="pbDoors" type="datetime-local" value="${app.esc(toDatetimeLocalValue(ev?.doors_open_at))}" />
                </label>
              </div>
              <label class="org-field">
                <span>Descripción para asistentes</span>
                <textarea id="pbDesc" rows="3" placeholder="Detalles, programa, recomendaciones de entrada…">${app.esc(ev?.description || '')}</textarea>
              </label>
              <div class="org-form-2col">
                <label class="org-field">
                  <span>Latitud (opcional · Radar)</span>
                  <input id="pbLat" type="number" step="any" value="${ev?.latitude != null ? app.esc(ev.latitude) : ''}" placeholder="18.4840" />
                </label>
                <label class="org-field">
                  <span>Longitud (opcional · Radar)</span>
                  <input id="pbLng" type="number" step="any" value="${ev?.longitude != null ? app.esc(ev.longitude) : ''}" placeholder="-69.8510" />
                </label>
              </div>

              <div class="pb-bottom-controls">
                <div>
                  <span class="pb-ctrl-lbl">Moneda de precios</span>
                  <div class="prod-seg-group" id="pbCurSeg" role="radiogroup" aria-label="Moneda">
                    <button type="button" class="prod-seg-btn${currency === 'DOP' ? ' is-active' : ''}" data-pb-cur="DOP">DOP RD$</button>
                    <button type="button" class="prod-seg-btn${currency === 'USD' ? ' is-active' : ''}" data-pb-cur="USD">USD $</button>
                  </div>
                </div>
                <label class="prod-switch-row">
                  <span>Destacar en Explorar</span>
                  <input type="checkbox" class="prod-switch" id="pbFeatured" ${isFeatured ? 'checked' : ''} />
                </label>
                <label class="prod-switch-row">
                  <span>Vender como Combo (Carrito + Categorías)</span>
                  <input type="checkbox" class="prod-switch prod-switch--blue" id="pbComboMode" ${comboMode ? 'checked' : ''} />
                </label>
              </div>
              <div class="prod-fx-banner" id="pbFxBanner" ${currency === 'DOP' ? '' : 'hidden'}>
                <span>⚡ <strong>Conversión automática Whop/PayPal:</strong> escribes tus precios en <strong>RD$</strong> y al cobrar con tarjeta se convierte automáticamente a <strong>USD</strong> (Tasa hoy: <strong>1 USD = RD$${fxRateDop.toFixed(2)}</strong>).</span>
              </div>
            </section>
          </div>

          <!-- RIGHT COLUMN: MANUAL LOCALITIES + COMBO CATEGORIES + LIVE EXPLORE PREVIEW -->
          <div class="prod-builder-col">
            ${!isEdit ? `
              <section class="org-card">
                <div class="org-card-head">
                  <span class="prod-eyebrow" style="margin:0">ENTRADAS / LOCALIDADES (0 = GRATIS)</span>
                  <button type="button" class="prod-btn-sec prod-btn-xs" id="pbAddTierBtn">+ Agregar entrada</button>
                </div>
                <div id="pbTierRows" class="pb-tier-rows"></div>
                <div class="pb-tier-summary" id="pbTierSummary">Capacidad total: 0 boletas · 0 localidades</div>
              </section>

              <section class="org-card" id="pbComboSection">
                <div class="org-card-head">
                  <div>
                    <span class="prod-eyebrow" style="margin:0">CATEGORÍAS DE EXTRAS Y COMBOS</span>
                    <small class="t-caption" style="display:block;margin-top:2px">Kits, comida, luces, merch o cualquier categoría que necesite este evento.</small>
                  </div>
                </div>
                <div class="pb-cat-creator">
                  <input type="text" id="pbNewCatInp" placeholder="Nombre de la categoría (ej. Kits, Comida, Extras…)" />
                  <button type="button" class="btn-blue-primary prod-btn-sm" id="pbCreateCatBtn">+ Crear categoría</button>
                </div>
                <div id="pbComboCatsHost" class="pb-combo-cats"></div>
                <div class="pb-tier-summary" id="pbComboSummary">Modo combo: ${comboMode ? 'Activo' : 'Inactivo (crea una categoría para activarlo)'}</div>
              </section>
            ` : `
              <section class="org-card">
                <div class="org-card-head">
                  <div>
                    <span class="prod-eyebrow">BOLETAS, LOCALIDADES Y COMBOS</span>
                    <h2 style="margin:2px 0 0">${(ev.tiers || []).length} localidades · ${(ev.addons || []).length} extras</h2>
                  </div>
                  <div style="display:flex;gap:8px;flex-wrap:wrap">
                    <button type="button" class="prod-btn-sec prod-btn-sm" id="pbJumpLocBtn">Localidades →</button>
                    <button type="button" class="btn-blue-primary prod-btn-sm" id="pbJumpComboBtn">Categorías y Extras →</button>
                  </div>
                </div>
                <p class="t-caption" style="margin:0">Edita localidades, categorías personalizadas (kits, comida, extras) y precios desde el espacio de trabajo del evento.</p>
              </section>
            `}

            <section class="org-card">
              <span class="prod-eyebrow" style="margin-bottom:10px">VISTA PREVIA EN EXPLORAR</span>
              <div class="pb-preview-card" id="pbLivePreview"></div>
            </section>
          </div>
        </div>
      </form>
    `;

    const paintPreview = () => {
      const title = shell.querySelector('#pbTitle')?.value.trim() || 'Nombre de tu evento';
      const venue = shell.querySelector('#pbVenue')?.value.trim() || 'Recinto / Lugar';
      const starts = shell.querySelector('#pbStarts')?.value;
      const dateTxt = starts ? formatDateShort(new Date(starts).toISOString()) : 'Fecha por definir';
      const validPrices = draftTiers
        .filter((t) => String(t.name || '').trim() && t.price !== '')
        .map((t) => Math.max(0, Math.round(Number(t.price || 0) * 100)));
      const isPreMode = registrationPhase === 'preregister';
      let priceTxt = isPreMode ? 'Pre-Registro' : 'Precio por definir';
      if (!isPreMode) {
        if (isEdit && ev) {
          priceTxt = ev.is_free ? 'Gratis · QR' : `Desde ${formatMoney(ev.min_price_cents ?? ev.price_cents, currency)}`;
        } else if (validPrices.length > 0) {
          const minP = Math.min(...validPrices);
          priceTxt = minP <= 0 ? 'Gratis · QR' : `Desde ${formatMoney(minP, currency)}`;
        }
      }
      const prevEl = shell.querySelector('#pbLivePreview');
      if (!prevEl) return;
      prevEl.innerHTML = `
        <div class="pb-prev-thumb">
          ${coverUrl ? `<img src="${app.esc(coverUrl)}" alt="" />` : `<span>Sin portada</span>`}
        </div>
        <div class="pb-prev-body">
          <strong>${app.esc(title)}</strong>
          <span>${app.esc([dateTxt, venue].filter(Boolean).join(' · '))}</span>
          <div class="pb-prev-foot">
            <strong>${app.esc(priceTxt)}</strong>
            <span class="btn-blue-primary prod-btn-xs" aria-hidden="true">${isPreMode ? 'Pre-registrarme' : 'Boletas'}</span>
          </div>
        </div>
      `;
    };

    const paintCoverStage = () => {
      const st = shell.querySelector('#pbCoverStage');
      if (!st) return;
      st.innerHTML = coverUrl
        ? `<img src="${app.esc(coverUrl)}" alt="Portada del evento" /><span class="pb-cover-badge">16:9 HD · Auto-optimizado</span>`
        : `<div class="pb-cover-empty"><strong>Sube la portada oficial de tu evento</strong><span>Recomendado 16:9 HD · JPG, PNG o WebP</span></div>`;
      paintPreview();
    };

    const renderDraftTiers = () => {
      const host = shell.querySelector('#pbTierRows');
      const sum = shell.querySelector('#pbTierSummary');
      if (!host) return;
      if (draftTiers.length === 0) {
        host.innerHTML = `<p class="t-caption" style="margin:6px 0 10px">Pulsa <strong>+ Agregar localidad</strong> para crear tus localidades y precios manualmente (o agrégalas después en el espacio del evento).</p>`;
      } else {
        host.innerHTML = `
          <div class="pb-tier-cols-head">
            <span>Nombre</span><span>Precio</span><span>Cupo</span><span>Puerta</span><span></span>
          </div>
          ${draftTiers
            .map(
              (r, idx) => `
            <div class="pb-tier-row" data-pdt="${idx}">
              <input type="text" data-pdt-f="name" value="${app.esc(r.name)}" placeholder="VIP, General…" required />
              <input type="number" data-pdt-f="price" min="0" step="0.01" value="${app.esc(r.price)}" placeholder="${currency === 'DOP' ? 'RD$ 1500' : '25.00'}" required />
              <input type="number" data-pdt-f="capacity" min="1" step="1" value="${app.esc(r.capacity)}" placeholder="250" required />
              <input type="text" data-pdt-f="gate_label" value="${app.esc(r.gate_label)}" placeholder="Acceso A" />
              <button type="button" class="org-danger-link" data-pdt-rm="${idx}" aria-label="Eliminar fila">✕</button>
            </div>
          `
            )
            .join('')}
        `;
        host.querySelectorAll('[data-pdt-f]').forEach((inp) =>
          inp.addEventListener('input', () => {
            const i = Number(inp.closest('[data-pdt]').dataset.pdt);
            draftTiers[i][inp.dataset.pdtF] = inp.value;
            updateTierSummary();
            paintPreview();
          })
        );
        host.querySelectorAll('[data-pdt-rm]').forEach((btn) =>
          btn.addEventListener('click', () => {
            draftTiers.splice(Number(btn.dataset.pdtRm), 1);
            renderDraftTiers();
          })
        );
      }
      updateTierSummary();
      paintPreview();
    };

    const updateTierSummary = () => {
      const sum = shell.querySelector('#pbTierSummary');
      if (!sum) return;
      const totCap = draftTiers.reduce((a, b) => a + Math.max(0, Number(b.capacity || 0)), 0);
      const fxTxt = currency === 'DOP' ? ` · Cobro Whop en USD (RD$${fxRateDop.toFixed(2)}/USD)` : '';
      sum.textContent = `Capacidad total: ${totCap.toLocaleString('en-US')} boletas · ${draftTiers.length} ${draftTiers.length === 1 ? 'localidad' : 'localidades'}${fxTxt}`;
    };

    const updateComboSummary = () => {
      const sum = shell.querySelector('#pbComboSummary');
      if (!sum) return;
      const totalItems = draftCategories.reduce((acc, c) => acc + c.items.length, 0);
      sum.textContent = comboMode
        ? `Modo Combo Activo · ${draftCategories.length} ${draftCategories.length === 1 ? 'categoría' : 'categorías'} · ${totalItems} ${totalItems === 1 ? 'artículo' : 'artículos'} · Carrito + Cotización + QR completo`
        : 'Activa Modo Combo o crea una categoría para vender entradas + extras en carrito.';
    };

    const renderDraftCategories = () => {
      const host = shell.querySelector('#pbComboCatsHost');
      if (!host) return;
      if (draftCategories.length === 0) {
        host.innerHTML = `<p class="t-caption" style="margin:8px 0 4px">Escribe un nombre arriba y pulsa <strong>+ Crear categoría</strong> (por ejemplo: <em>Kits</em>, <em>Comida</em>, <em>Souvenirs</em>, <em>Extras</em>).</p>`;
      } else {
        host.innerHTML = draftCategories
          .map(
            (cat, ci) => `
          <div class="pb-cat-card" data-pbc="${ci}">
            <div class="pb-cat-head">
              <div class="pb-cat-title-wrap">
                <span class="pb-cat-pill">CAT</span>
                <input type="text" class="pb-cat-name-inp" data-pbc-name="${ci}" value="${app.esc(cat.name)}" aria-label="Nombre de categoría" />
              </div>
              <div style="display:flex;align-items:center;gap:8px">
                <button type="button" class="prod-btn-sec prod-btn-xs" data-pbc-add="${ci}">+ Ítem</button>
                <button type="button" class="org-danger-link" data-pbc-del="${ci}" aria-label="Eliminar categoría">✕</button>
              </div>
            </div>
            ${cat.items.length === 0
              ? `<p class="t-caption" style="margin:6px 0 2px">Pulsa <strong>+ Ítem</strong> para agregar productos en «${app.esc(cat.name)}».</p>`
              : `
                <div class="pb-addon-cols-head">
                  <span>Artículo</span><span>Precio</span><span>Stock (0=∞)</span><span>Nota / Incluye</span><span></span>
                </div>
                ${cat.items
                  .map(
                    (it, ii) => `
                  <div class="pb-addon-row" data-pbc-i="${ci}:${ii}">
                    <input type="text" data-pba-f="name" value="${app.esc(it.name)}" placeholder="Ej. Pack Luz" required />
                    <input type="number" data-pba-f="price" min="0" step="0.01" value="${app.esc(it.price)}" placeholder="${currency === 'DOP' ? '200' : '5.00'}" required />
                    <input type="number" data-pba-f="stock" min="0" step="1" value="${app.esc(it.stock)}" placeholder="0" />
                    <input type="text" data-pba-f="description" value="${app.esc(it.description)}" placeholder="Vela + pulsera…" />
                    <button type="button" class="org-danger-link" data-pba-rm="${ci}:${ii}" aria-label="Quitar artículo">✕</button>
                  </div>
                `
                  )
                  .join('')}
              `}
          </div>
        `
          )
          .join('');

        host.querySelectorAll('[data-pbc-name]').forEach((inp) =>
          inp.addEventListener('input', () => {
            draftCategories[Number(inp.dataset.pbcName)].name = inp.value;
          })
        );
        host.querySelectorAll('[data-pbc-add]').forEach((btn) =>
          btn.addEventListener('click', () => {
            const ci = Number(btn.dataset.pbcAdd);
            draftCategories[ci].items.push({ name: '', price: '', stock: '0', description: '' });
            comboMode = true;
            const sw = shell.querySelector('#pbComboMode');
            if (sw) sw.checked = true;
            renderDraftCategories();
          })
        );
        host.querySelectorAll('[data-pbc-del]').forEach((btn) =>
          btn.addEventListener('click', () => {
            draftCategories.splice(Number(btn.dataset.pbcDel), 1);
            renderDraftCategories();
          })
        );
        host.querySelectorAll('[data-pba-f]').forEach((inp) =>
          inp.addEventListener('input', () => {
            const [ci, ii] = inp.closest('[data-pbc-i]').dataset.pbcI.split(':').map(Number);
            draftCategories[ci].items[ii][inp.dataset.pbaF] = inp.value;
          })
        );
        host.querySelectorAll('[data-pba-rm]').forEach((btn) =>
          btn.addEventListener('click', () => {
            const [ci, ii] = btn.dataset.pbaRm.split(':').map(Number);
            draftCategories[ci].items.splice(ii, 1);
            renderDraftCategories();
          })
        );
      }
      updateComboSummary();
    };

    paintPreview();
    renderDraftTiers();
    renderDraftCategories();

    shell.querySelector('#pbBackBtn')?.addEventListener('click', () => {
      viewMode = isEdit && selectedEventId ? 'event' : 'list';
      render();
    });
    shell.querySelector('#pbJumpLocBtn')?.addEventListener('click', () => {
      if (ev?.id) openEventWorkspace(ev.id, 'localities');
    });
    shell.querySelector('#pbJumpComboBtn')?.addEventListener('click', () => {
      if (ev?.id) openEventWorkspace(ev.id, 'combos');
    });
    shell.querySelector('#pbAddTierBtn')?.addEventListener('click', () => {
      draftTiers.push({ name: '', price: '', capacity: '', gate_label: 'Puerta Principal' });
      renderDraftTiers();
    });
    const addDraftCategory = () => {
      const inp = shell.querySelector('#pbNewCatInp');
      const name = String(inp?.value || '').trim();
      if (!name) {
        app.toast('Escribe el nombre de la categoría primero (ej. Kits, Comida, Extras).');
        inp?.focus();
        return;
      }
      draftCategories.push({ name, items: [{ name: '', price: '', stock: '0', description: '' }] });
      comboMode = true;
      const sw = shell.querySelector('#pbComboMode');
      if (sw) sw.checked = true;
      if (inp) inp.value = '';
      renderDraftCategories();
    };
    shell.querySelector('#pbCreateCatBtn')?.addEventListener('click', addDraftCategory);
    shell.querySelector('#pbNewCatInp')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        addDraftCategory();
      }
    });
    shell.querySelector('#pbComboMode')?.addEventListener('change', (e) => {
      comboMode = e.target.checked;
      updateComboSummary();
    });
    shell.querySelectorAll('[data-env-phase]').forEach((b) =>
      b.addEventListener('click', () => {
        registrationPhase = b.dataset.envPhase;
        const isPre = registrationPhase === 'preregister';
        shell.querySelectorAll('[data-env-phase]').forEach((x) => {
          const active = x === b;
          x.classList.toggle('is-active', active);
          x.setAttribute('aria-checked', active ? 'true' : 'false');
        });
        const rib = shell.querySelector('#pbEnvRibbon');
        const ribTxt = shell.querySelector('#pbEnvRibbonText');
        if (rib) {
          rib.classList.toggle('is-pre', isPre);
          rib.classList.toggle('is-launch', !isPre);
        }
        if (ribTxt) {
          ribTxt.innerHTML = isPre
            ? '<strong>MODO PRE (Pre-Registro):</strong> los asistentes se pre-registran sin generar pase QR todavía. Cuando cambies a <strong>LAUNCH</strong> se abre el checkout y se les notifica automáticamente.'
            : '<strong>MODO LAUNCH (En vivo):</strong> boletería oficial, carrito de combos/extras, QR e Invoice PDF activos desde que publiques.';
        }
        paintPreview();
      })
    );
    ['#pbTitle', '#pbVenue', '#pbStarts'].forEach((sel) => {
      shell.querySelector(sel)?.addEventListener('input', paintPreview);
    });
    shell.querySelector('#pbCoverUrl')?.addEventListener('input', (e) => {
      coverUrl = e.target.value.trim();
      paintCoverStage();
    });
    shell.querySelector('#pbClearCoverBtn')?.addEventListener('click', () => {
      coverUrl = '';
      const u = shell.querySelector('#pbCoverUrl');
      if (u) u.value = '';
      paintCoverStage();
    });
    shell.querySelectorAll('[data-pb-cur]').forEach((b) =>
      b.addEventListener('click', () => {
        currency = b.dataset.pbCur;
        shell.querySelectorAll('[data-pb-cur]').forEach((x) => x.classList.toggle('is-active', x === b));
        const bnr = shell.querySelector('#pbFxBanner');
        if (bnr) bnr.hidden = currency !== 'DOP';
        updateTierSummary();
        paintPreview();
      })
    );
    shell.querySelector('#pbFeatured')?.addEventListener('change', (e) => {
      isFeatured = e.target.checked;
    });

    const fileInp = shell.querySelector('#pbCoverFile');
    const upBtn = shell.querySelector('#pbUploadBtn');
    const upMsg = shell.querySelector('#pbUploadMsg');
    upBtn?.addEventListener('click', () => fileInp?.click());
    fileInp?.addEventListener('change', async () => {
      const f = fileInp.files?.[0];
      fileInp.value = '';
      if (!f) return;
      uploadingCover = true;
      upBtn.disabled = true;
      upMsg.textContent = 'Optimizando y subiendo portada HD…';
      try {
        let uploadedUrl = '';
        if (typeof app.uploadMediaFast === 'function') {
          const r = await app.uploadMediaFast(f, {
            maxImageSide: 1920,
            onProgress: ({ pct }) => { upMsg.textContent = `Subiendo portada ${pct}%…`; },
          });
          uploadedUrl = r?.url || '';
        }
        if (!uploadedUrl) {
          const resp = await fetch('/api/v1/media/binary', {
            method: 'POST',
            headers: {
              'Content-Type': f.type || 'image/jpeg',
              'X-Media-Mime': f.type || 'image/jpeg',
              Authorization: `Bearer ${app.token || localStorage.getItem('credo-token') || ''}`,
            },
            body: f,
          });
          const data = await resp.json();
          if (!resp.ok || !data?.url) throw new Error(data?.error || 'Error subiendo portada.');
          uploadedUrl = data.url;
        }
        coverUrl = uploadedUrl;
        const uInp = shell.querySelector('#pbCoverUrl');
        if (uInp) uInp.value = uploadedUrl;
        paintCoverStage();
        upMsg.textContent = '✓ Portada subida y optimizada en CDN.';
      } catch (err) {
        upMsg.textContent = err.message || 'No se pudo subir la imagen.';
      } finally {
        uploadingCover = false;
        upBtn.disabled = false;
      }
    });

    const submitBuilder = async (forcedStatus) => {
      if (uploadingCover) {
        app.toast('Espera a que termine de subir la portada.');
        return;
      }
      const formEl = shell.querySelector('#prodBuilderForm');
      if (!formEl.reportValidity()) return;
      const startsRaw = shell.querySelector('#pbStarts').value;
      const doorsRaw = shell.querySelector('#pbDoors').value;
      const latRaw = shell.querySelector('#pbLat').value.trim();
      const lngRaw = shell.querySelector('#pbLng').value.trim();
      const payload = {
        title: shell.querySelector('#pbTitle').value.trim(),
        subtitle: shell.querySelector('#pbSub').value.trim(),
        badge_label: ev?.badge_label || 'EVENTO OFICIAL',
        description: shell.querySelector('#pbDesc').value.trim(),
        starts_at: startsRaw ? new Date(startsRaw).toISOString() : null,
        doors_open_at: doorsRaw ? new Date(doorsRaw).toISOString() : null,
        venue_name: shell.querySelector('#pbVenue').value.trim(),
        city: shell.querySelector('#pbCity').value.trim(),
        address: shell.querySelector('#pbAddr').value.trim(),
        latitude: latRaw !== '' ? Number(latRaw) : null,
        longitude: lngRaw !== '' ? Number(lngRaw) : null,
        currency,
        status: forcedStatus || (isEdit ? ev.status : 'published'),
        cover_url: coverUrl,
        is_featured: isFeatured,
        combo_mode: comboMode || draftCategories.some((c) => c.items.some((i) => String(i.name || '').trim())),
        registration_phase: registrationPhase,
      };
      if (!isEdit && draftTiers.length > 0) {
        payload.tiers = draftTiers
          .filter((r) => String(r.name || '').trim())
          .map((r) => ({
            name: String(r.name || '').trim(),
            price_cents: Math.max(0, Math.round(Number(r.price || 0) * 100)),
            capacity: Math.max(1, Math.round(Number(r.capacity || 100))),
            gate_label: String(r.gate_label || 'Puerta Principal').trim(),
          }));
      }
      if (!isEdit && draftCategories.length > 0) {
        payload.addons = draftCategories.flatMap((cat) => {
          const catName = String(cat.name || 'Extras').trim() || 'Extras';
          return cat.items
            .filter((it) => String(it.name || '').trim())
            .map((it) => ({
              category_name: catName,
              name: String(it.name || '').trim(),
              price_cents: Math.max(0, Math.round(Number(it.price || 0) * 100)),
              stock: Math.max(0, Math.round(Number(it.stock || 0))),
              description: String(it.description || '').trim(),
            }));
        });
      }
      const pubBtn = shell.querySelector('#pbPublishBtn');
      const dftBtn = shell.querySelector('#pbDraftBtn');
      pubBtn.disabled = true;
      dftBtn.disabled = true;
      try {
        const res = await app.api(isEdit ? `/api/v1/events/organizer/events/${ev.id}` : '/api/v1/events/organizer/events', {
          method: isEdit ? 'PUT' : 'POST',
          body: payload,
        });
        app.toast(forcedStatus === 'draft' ? 'Evento guardado como borrador.' : isEdit ? 'Cambios guardados.' : 'Evento publicado.');
        const targetId = res?.event?.id || ev?.id;
        if (targetId) {
          await openEventWorkspace(targetId, isEdit ? 'sales' : 'localities');
        } else {
          viewMode = 'list';
          await loadDashboard({ keepSelection: false });
        }
      } catch (err) {
        app.toast(err.message || 'No se pudo guardar el evento.');
        pubBtn.disabled = false;
        dftBtn.disabled = false;
      }
    };

    shell.querySelector('#prodBuilderForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      submitBuilder(isEdit ? ev.status : 'published');
    });
    shell.querySelector('#pbDraftBtn')?.addEventListener('click', () => submitBuilder('draft'));
  }

  // ==================== MODE 3: UNIFIED SINGLE EVENT WORKSPACE (PANTALLAS 03–07, ZERO DUPLICATION) ====================
  function renderEventWorkspace() {
    const ev = detail?.event || null;
    if (!ev) {
      viewMode = 'list';
      renderMasterList();
      return;
    }

    const tiers = detail?.tiers || [];
    const addons = detail?.addons || [];
    const coupons = detail?.coupons || [];
    const tickets = detail?.tickets || [];
    const preregs = detail?.preregistrations || [];
    const broadcasts = detail?.broadcasts || [];
    const daily = detail?.daily_sales || [];
    const st = detail?.stats || {
      sold_tickets: 0,
      checked_in_tickets: 0,
      courtesy_tickets: 0,
      revenue_cents: 0,
      paid_orders: 0,
      capacity: 0,
      occupancy_pct: 0,
      checkin_pct: 0,
    };
    const avgTicketCents = st.paid_orders > 0 ? Math.round(Number(st.revenue_cents || 0) / Number(st.paid_orders)) : 0;
    const sm = statusMeta(ev.status);

    shell.innerHTML = `
      <header class="prod-ws-header">
        <div class="prod-ws-left">
          <button type="button" class="org-back-btn" id="prodBackListBtn" aria-label="Volver a todos los eventos">‹</button>
          <div style="min-width:0">
            <div class="prod-ws-meta-top">
              <span class="prod-status-badge ${sm.cls}"><span class="prod-status-dot"></span>${sm.label}</span>
              <span class="prod-ws-date">${app.esc([ev.venue_name, formatDateTime(ev.starts_at)].filter(Boolean).join(' · '))}</span>
            </div>
            <h1 class="prod-ws-title">${app.esc(ev.title)}</h1>
          </div>
        </div>
        <div class="prod-ws-actions">
          ${renderEnvSwitchHtml(ev.registration_phase, { idPrefix: 'wsEnv' })}
          <button type="button" class="prod-btn-sec prod-btn-sm" id="wsCopyBtn">Enlace</button>
          <button type="button" class="prod-btn-sec prod-btn-sm" id="wsToggleBtn">${ev.status === 'published' ? 'Pausar venta' : 'Publicar'}</button>
          <button type="button" class="prod-btn-sec prod-btn-sm" id="wsEditBtn">Editar</button>
        </div>
      </header>

      ${ev.registration_phase === 'preregister' ? `
        <div class="prod-env-ribbon is-pre">
          <div class="prod-env-ribbon-copy">
            <span class="prod-env-dot" aria-hidden="true"></span>
            <span><strong>MODO PRE activo · ${preregs.length} ${preregs.length === 1 ? 'pre-registrado' : 'pre-registrados'}:</strong> los visitantes entran a lista prioritaria sin generar QR todavía. Pulsa <strong>LAUNCH</strong> arriba cuando quieras abrir boletería y notificar a todos.</span>
          </div>
          <button type="button" class="prod-btn-launch prod-btn-xs" id="wsBannerLaunchBtn">Activar LAUNCH →</button>
        </div>
      ` : `
        <div class="prod-env-ribbon is-launch">
          <div class="prod-env-ribbon-copy">
            <span class="prod-env-dot" aria-hidden="true"></span>
            <span><strong>MODO LAUNCH en vivo:</strong> checkout, boletas QR e Invoice PDF activos${preregs.length > 0 ? ` · ${preregs.length} pre-registrados históricos` : ''}.</span>
          </div>
          <button type="button" class="prod-btn-sec prod-btn-xs" id="wsBannerBroadcastBtn">Enviar comunicado / Kits →</button>
        </div>
      `}

      <!-- Single Unified KPI Strip (Zero repetition inside tabs) -->
      <div class="org-kpi-grid">
        <div class="org-kpi-card">
          <span>Recaudado total</span>
          <strong>${formatMoney(st.revenue_cents, ev.currency)}</strong>
          <small>${st.paid_orders} ${st.paid_orders === 1 ? 'orden' : 'órdenes'}</small>
        </div>
        <div class="org-kpi-card">
          <span>Boletas vendidas</span>
          <strong>${st.sold_tickets}${st.capacity ? ` / ${st.capacity}` : ''}</strong>
          <small>${st.occupancy_pct}% aforo</small>
        </div>
        <div class="org-kpi-card">
          <span>Ticket promedio</span>
          <strong>${formatMoney(avgTicketCents, ev.currency)}</strong>
          <small>${st.courtesy_tickets} cortesías VIP</small>
        </div>
        <div class="org-kpi-card">
          <span>Asistencia puerta</span>
          <strong>${st.checked_in_tickets} / ${st.sold_tickets}</strong>
          <small>${st.checkin_pct}% ingresados</small>
        </div>
      </div>

      <nav class="org-tab-strip" role="tablist" aria-label="Módulos del evento">
        ${[
          ['sales', 'Taquilla'],
          ['localities', `Entradas (${tiers.length})`],
          ['combos', `Combos y Extras (${addons.length})`],
          ['prereg', `Pre-Registro y Avisos (${preregs.length})`],
          ['attendees', `Asistentes (${tickets.length})`],
          ['promos', 'Cortesías y Promos'],
          ['scanner', 'Escáner QR'],
        ]
          .map(
            ([id, lbl]) =>
              `<button type="button" class="org-tab-btn${activeTab === id ? ' is-active' : ''}" data-wstab="${id}" role="tab" aria-selected="${activeTab === id}">${lbl}</button>`
          )
          .join('')}
      </nav>

      <div id="orgTabPanel" class="org-tab-panel"></div>
    `;

    shell.querySelector('#prodBackListBtn')?.addEventListener('click', () => {
      stopCamera();
      viewMode = 'list';
      selectedEventId = null;
      detail = null;
      renderMasterList();
    });
    shell.querySelector('#wsCopyBtn')?.addEventListener('click', () => copyEventShareLink(ev));
    shell.querySelector('#wsEditBtn')?.addEventListener('click', () => {
      builderTarget = ev;
      viewMode = 'builder';
      render();
    });
    shell.querySelector('#wsToggleBtn')?.addEventListener('click', () =>
      toggleEventStatus(ev, ev.status === 'published' ? 'paused' : 'published')
    );
    shell.querySelectorAll('[data-env-phase]').forEach((b) =>
      b.addEventListener('click', () => {
        const nextPhase = b.dataset.envPhase;
        const currPhase = ev.registration_phase === 'preregister' ? 'preregister' : 'open';
        if (nextPhase === currPhase) return;
        openPhaseSwitchModal(ev, nextPhase, preregs.length);
      })
    );
    shell.querySelector('#wsBannerLaunchBtn')?.addEventListener('click', () =>
      openPhaseSwitchModal(ev, 'open', preregs.length)
    );
    shell.querySelector('#wsBannerBroadcastBtn')?.addEventListener('click', () => {
      activeTab = 'prereg';
      renderEventWorkspace();
    });
    shell.querySelectorAll('[data-wstab]').forEach((b) =>
      b.addEventListener('click', () => {
        stopCamera();
        activeTab = b.dataset.wstab;
        renderEventWorkspace();
      })
    );

    const panel = shell.querySelector('#orgTabPanel');

    // ---- TAB 1: TAQUILLA Y ANALÍTICA DE VENTAS (PANTALLA 04) ----
    if (activeTab === 'sales') {
      const activeTix = tickets.filter((t) => t.status !== 'cancelled');
      const totalChannelQty = Math.max(1, activeTix.reduce((a, b) => a + Number(b.quantity || 1), 0));
      const byGateway = activeTix.reduce((acc, t) => {
        const key = String(t.payment_provider || 'other').toLowerCase();
        if (!acc[key]) acc[key] = { count: 0, cents: 0 };
        acc[key].count += Number(t.quantity || 1);
        acc[key].cents += Number(t.total_cents || 0);
        return acc;
      }, {});
      const gwLabels = { whop: 'Tarjeta / Apple Pay', paypal: 'PayPal', free: 'Registro Gratis', courtesy: 'Cortesías VIP' };
      const recentOrders = activeTix.slice(0, 5);

      const tierRevMap = activeTix.reduce((acc, t) => {
        const k = String(t.tier_name || 'General');
        acc[k] = (acc[k] || 0) + Number(t.total_cents || 0);
        return acc;
      }, {});

      panel.innerHTML = `
        <section class="org-card">
          <div class="org-card-head">
            <span class="prod-eyebrow" style="margin:0">CURVA DE TAQUILLA · ÚLTIMOS 14 DÍAS</span>
            <div class="prod-seg-group" role="tablist" aria-label="Métrica de gráfica">
              <button type="button" class="prod-seg-btn${chartMode === 'revenue' ? ' is-active' : ''}" data-cmode="revenue">Ingresos</button>
              <button type="button" class="prod-seg-btn${chartMode === 'tickets' ? ' is-active' : ''}" data-cmode="tickets">Boletas</button>
            </div>
          </div>
          <div id="prodSalesChartHost">${buildInteractiveSalesChart(daily, chartMode, ev.currency, chartFocusIdx)}</div>
        </section>

        <div class="org-split prod-split-even">
          <section class="org-card">
            <div class="org-card-head">
              <span class="prod-eyebrow" style="margin:0">OCUPACIÓN POR LOCALIDAD</span>
              <span>${st.occupancy_pct}% total</span>
            </div>
            ${tiers.length === 0 ? `
              <div class="prod-list-empty">
                <p>Sin localidades configuradas aún</p>
                <button type="button" class="prod-btn-sec prod-btn-sm" id="salesGoLocBtn" style="margin-top:8px">Agregar localidades →</button>
              </div>
            ` : `
              <div class="org-zone-bars">
                ${tiers
                  .map(
                    (t) => `
                  <div class="org-zone-bar-row">
                    <div class="org-zone-bar-top">
                      <strong>${app.esc(t.name)}</strong>
                      <span>${t.sold_count} / ${t.capacity} · ${t.occupancy_pct}% · ${formatMoney(tierRevMap[t.name] || 0, t.currency)}</span>
                    </div>
                    <div class="org-progress-track">
                      <div class="org-progress-fill" style="width:${Math.min(100, t.occupancy_pct)}%"></div>
                    </div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            `}
          </section>

          <section class="org-card prod-channels-card">
            <div class="org-card-head">
              <span class="prod-eyebrow" style="margin:0">CANALES DE VENTA Y ÓRDENES RECIENTES</span>
            </div>
            ${Object.keys(byGateway).length === 0 ? `<p class="t-caption" style="margin:0 0 14px">Aún no se han registrado ventas.</p>` : `
              <div class="org-zone-bars" style="margin-bottom:14px">
                ${Object.entries(byGateway)
                  .map(([k, v]) => {
                    const pct = Math.round((v.count / totalChannelQty) * 100);
                    return `
                      <div class="org-zone-bar-row">
                        <div class="org-zone-bar-top">
                          <strong>${app.esc(gwLabels[k] || k.toUpperCase())}</strong>
                          <span>${pct}% · ${k === 'courtesy' ? `${v.count} pases` : formatMoney(v.cents, ev.currency)}</span>
                        </div>
                        <div class="org-progress-track" style="height:4px">
                          <div class="org-progress-fill" style="width:${pct}%"></div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `}

            ${recentOrders.length > 0 ? `
              <div class="prod-recent-orders">
                <span class="prod-eyebrow" style="margin-bottom:6px">Órdenes recientes</span>
                ${recentOrders
                  .map(
                    (o) => `
                  <div class="prod-order-mini-row">
                    <span><strong>#ORD-${o.id}</strong> · ${relTimeShort(o.created_at)} · ${o.quantity}× ${app.esc(o.tier_name || 'General')}</span>
                    <strong>${o.payment_provider === 'courtesy' ? 'Cortesía' : formatMoney(o.total_cents, o.currency || ev.currency)}</strong>
                  </div>
                `
                  )
                  .join('')}
              </div>
            ` : ''}

            <button type="button" class="btn-blue-primary btn-block" id="salesOpenScannerBtn" style="margin-top:auto">
              Abrir Escáner de Puerta QR
            </button>
          </section>
        </div>
      `;

      const bindChartHits = () => {
        panel.querySelectorAll('[data-chart-idx]').forEach((g) => {
          const onHit = () => {
            chartFocusIdx = Number(g.dataset.chartIdx);
            const host = panel.querySelector('#prodSalesChartHost');
            if (host) {
              host.innerHTML = buildInteractiveSalesChart(daily, chartMode, ev.currency, chartFocusIdx);
              bindChartHits();
            }
          };
          g.addEventListener('mouseenter', onHit);
          g.addEventListener('click', onHit);
        });
      };
      bindChartHits();

      panel.querySelectorAll('[data-cmode]').forEach((b) =>
        b.addEventListener('click', () => {
          chartMode = b.dataset.cmode;
          renderEventWorkspace();
        })
      );
      panel.querySelector('#salesGoLocBtn')?.addEventListener('click', () => {
        activeTab = 'localities';
        renderEventWorkspace();
      });
      panel.querySelector('#salesOpenScannerBtn')?.addEventListener('click', () => {
        activeTab = 'scanner';
        renderEventWorkspace();
      });
      return;
    }

    // ---- TAB 2: LOCALIDADES Y PRECIOS (PANTALLA 03 — LISTA PURA + SWITCH ON/OFF + REORDENAMIENTO) ----
    if (activeTab === 'localities') {
      const selTier = selectedTierId === 'new' ? null : tiers.find((t) => Number(t.id) === Number(selectedTierId)) || tiers[0] || null;
      const curLabel = ev.currency || 'DOP';
      const isDopEv = String(curLabel).toUpperCase() === 'DOP';

      panel.innerHTML = `
        <div class="org-split prod-loc-split">
          <section class="org-card">
            <div class="org-card-head">
              <span class="prod-eyebrow" style="margin:0">LOCALIDADES &amp; PRECIOS</span>
              <button type="button" class="prod-btn-sec prod-btn-xs" id="orgAddTierBtn">+ Nueva localidad</button>
            </div>
            ${tiers.length === 0 ? `
              <div class="prod-list-empty">
                <p>Este evento aún no tiene localidades.</p>
                <small>Crea cada localidad manualmente en el panel derecho con su precio y aforo real.</small>
              </div>
            ` : `
              <div class="loc-price-list">
                ${tiers
                  .map((t, idx) => {
                    const isSel = selTier?.id === t.id;
                    const occ = Math.min(100, Number(t.occupancy_pct || 0));
                    return `
                      <div class="loc-pro-row${isSel ? ' is-selected' : ''}${!t.is_active || t.sold_out ? ' is-dim' : ''}" data-loc-select="${t.id}">
                        <div class="loc-reorder-col" aria-label="Reordenar">
                          <button type="button" class="loc-move-btn" data-move-tier="${t.id}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} title="Subir">▲</button>
                          <button type="button" class="loc-move-btn" data-move-tier="${t.id}" data-dir="1" ${idx === tiers.length - 1 ? 'disabled' : ''} title="Bajar">▼</button>
                        </div>
                        <div class="loc-pro-info">
                          <strong>${app.esc(t.name)}${t.sold_out ? ' · Agotada' : ''}</strong>
                          <span>${app.esc(t.gate_label || 'Puerta Principal')} · ${t.sold_count}/${t.capacity} vendidas · Máx. ${t.max_per_user}</span>
                          <div class="org-progress-track" style="height:5px;margin-top:6px">
                            <div class="org-progress-fill" style="width:${occ}%"></div>
                          </div>
                        </div>
                        <div class="loc-pro-right">
                          <div style="text-align:right">
                            <strong class="loc-price-val">${t.price_cents <= 0 ? 'Gratis' : formatMoney(t.price_cents, t.currency || curLabel)}</strong>
                            ${isDopEv && t.price_cents > 0 ? `<small class="loc-usd-sub">≈ ${formatUsdFromDopCents(t.price_cents, fxRateDop)}</small>` : ''}
                          </div>
                          ${t.sold_out
                            ? `<span class="prod-soldout-pill">AGOTADA</span>`
                            : `<input type="checkbox" class="prod-switch prod-switch--blue" data-tog-tier="${t.id}" ${t.is_active ? 'checked' : ''} aria-label="Activar o pausar ${app.esc(t.name)}" />`}
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `}
          </section>

          <form id="orgTierForm" class="org-card org-form-stack">
            <div class="org-card-head">
              <h2>${selTier ? `Editar Localidad: ${app.esc(selTier.name)}` : 'Nueva Localidad'}</h2>
            </div>
            <label class="org-field">
              <span>Nombre de la localidad *</span>
              <input id="otfName" required value="${app.esc(selTier?.name || '')}" placeholder="Ej. VIP, Platea Central, General" />
            </label>
            <div class="org-form-2col">
              <label class="org-field">
                <span>Precio (${app.esc(curLabel)}) *</span>
                <input id="otfPrice" type="number" min="0" step="0.01" required value="${selTier ? (Number(selTier.price_cents) / 100).toFixed(2) : ''}" placeholder="${isDopEv ? '1500' : '25.00'}" />
                ${isDopEv ? `<small class="prod-fx-micro" id="otfUsdHint">${selTier && selTier.price_cents > 0 ? `En Whop se cobrará ≈ ${formatUsdFromDopCents(selTier.price_cents, fxRateDop)} (RD$${fxRateDop.toFixed(2)}/USD)` : `Se convierte auto a USD en Whop (RD$${fxRateDop.toFixed(2)}/USD)`}</small>` : ''}
              </label>
              <label class="org-field">
                <span>Capacidad / Cupo *</span>
                <input id="otfCap" type="number" min="1" required value="${selTier?.capacity ?? ''}" placeholder="250" />
              </label>
            </div>
            <div class="org-form-2col">
              <label class="org-field">
                <span>Puerta / Acceso</span>
                <input id="otfGate" value="${app.esc(selTier?.gate_label || 'Puerta Principal')}" placeholder="Puerta A" />
              </label>
              <label class="org-field">
                <span>Máximo por compra</span>
                <input id="otfMax" type="number" min="1" max="20" value="${selTier?.max_per_user ?? 6}" />
              </label>
            </div>
            <label class="org-field">
              <span>Nota / Beneficio</span>
              <textarea id="otfDesc" rows="2" placeholder="Ej. Acceso preferencial y zona exclusiva">${app.esc(selTier?.description || '')}</textarea>
            </label>
            <label class="prod-switch-row">
              <span>Venta activa al público</span>
              <input id="otfActive" type="checkbox" class="prod-switch prod-switch--blue" ${selTier ? (selTier.is_active ? 'checked' : '') : 'checked'} />
            </label>
            <button type="submit" class="btn-blue-primary btn-block">${selTier ? 'Guardar cambios' : 'Agregar localidad'}</button>
            ${selTier ? `<button type="button" class="org-danger-link" id="orgDelTierBtn" style="align-self:center;margin-top:2px">Eliminar localidad</button>` : ''}
          </form>
        </div>
      `;

      panel.querySelectorAll('[data-loc-select]').forEach((row) =>
        row.addEventListener('click', (e) => {
          if (e.target.closest('button, input')) return;
          selectedTierId = Number(row.dataset.locSelect);
          renderEventWorkspace();
        })
      );
      panel.querySelectorAll('[data-tog-tier]').forEach((sw) =>
        sw.addEventListener('change', async () => {
          const tid = Number(sw.dataset.togTier);
          try {
            await app.api(`/api/v1/events/organizer/events/${ev.id}/tiers/${tid}/toggle`, {
              method: 'POST',
              body: { is_active: sw.checked },
            });
            app.toast(sw.checked ? 'Localidad activada.' : 'Localidad pausada.');
            await refreshCurrentEvent();
          } catch (err) {
            sw.checked = !sw.checked;
            app.toast(err.message || 'No se pudo cambiar el estado.');
          }
        })
      );
      panel.querySelectorAll('[data-move-tier]').forEach((btn) =>
        btn.addEventListener('click', async () => {
          const tid = Number(btn.dataset.moveTier);
          const dir = Number(btn.dataset.dir);
          const ids = tiers.map((t) => Number(t.id));
          const i = ids.indexOf(tid);
          const j = i + dir;
          if (i < 0 || j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          try {
            await app.api(`/api/v1/events/organizer/events/${ev.id}/tiers/reorder`, {
              method: 'POST',
              body: { tier_ids: ids },
            });
            await refreshCurrentEvent();
          } catch (err) {
            app.toast(err.message || 'No se pudo reordenar.');
          }
        })
      );
      panel.querySelector('#orgAddTierBtn')?.addEventListener('click', () => {
        selectedTierId = 'new';
        renderEventWorkspace();
        panel.querySelector('#otfName')?.focus();
      });
      panel.querySelector('#orgDelTierBtn')?.addEventListener('click', async () => {
        if (!selTier || !confirm(`¿Eliminar o pausar «${selTier.name}»?`)) return;
        await app.api(`/api/v1/events/organizer/events/${ev.id}/tiers/${selTier.id}`, { method: 'DELETE' });
        selectedTierId = null;
        app.toast('Localidad actualizada.');
        await refreshCurrentEvent();
      });
      panel.querySelector('#otfPrice')?.addEventListener('input', (e) => {
        const hint = panel.querySelector('#otfUsdHint');
        if (!hint || !isDopEv) return;
        const cents = Math.max(0, Math.round(Number(e.target.value || 0) * 100));
        hint.textContent = cents > 0
          ? `En Whop se cobrará ≈ ${formatUsdFromDopCents(cents, fxRateDop)} (RD$${fxRateDop.toFixed(2)}/USD)`
          : `Gratis (sin cobro en Whop)`;
      });
      panel.querySelector('#orgTierForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const payload = {
          name: panel.querySelector('#otfName').value.trim(),
          price_cents: Math.max(0, Math.round(Number(panel.querySelector('#otfPrice').value || 0) * 100)),
          capacity: Math.max(1, Math.round(Number(panel.querySelector('#otfCap').value || 1))),
          gate_label: panel.querySelector('#otfGate').value.trim() || 'Puerta Principal',
          max_per_user: Math.min(20, Math.max(1, Number(panel.querySelector('#otfMax').value || 6))),
          description: panel.querySelector('#otfDesc').value.trim(),
          currency: ev.currency || 'USD',
          section_key: 'general',
          is_active: panel.querySelector('#otfActive').checked,
        };
        try {
          if (selTier) {
            await app.api(`/api/v1/events/organizer/events/${ev.id}/tiers/${selTier.id}`, { method: 'PUT', body: payload });
            app.toast('Localidad actualizada.');
          } else {
            const r = await app.api(`/api/v1/events/organizer/events/${ev.id}/tiers`, { method: 'POST', body: payload });
            selectedTierId = r?.tier?.id || null;
            app.toast('Localidad agregada.');
          }
          await refreshCurrentEvent();
        } catch (err) {
          app.toast(err.message || 'No se pudo guardar la localidad.');
        }
      });
      return;
    }

    // ---- TAB 2B: COMBOS Y CATEGORÍAS PERSONALIZADAS (KITS, COMIDA, EXTRAS, MERCH…) ----
    if (activeTab === 'combos') {
      const curLabel = ev.currency || 'DOP';
      const isDopEv = String(curLabel).toUpperCase() === 'DOP';
      const existingCats = [...new Set([...addons.map((a) => a.category_name), ...pendingCategories])];
      const selAddon = selectedAddonId === 'new' ? null : addons.find((a) => Number(a.id) === Number(selectedAddonId)) || null;
      const defaultCat = selAddon?.category_name || selectedAddonCategory || existingCats[0] || '';

      panel.innerHTML = `
        <section class="org-card" style="margin-bottom:14px">
          <div class="pb-combo-top-strip">
            <label class="prod-switch-row" style="margin:0;flex:1">
              <span><strong>Modo Combo / Carrito por Categorías</strong><small style="display:block;color:var(--label-3);font-weight:500">Agrega entradas (gratis o pagas) + categorías personalizadas al carrito con cotización y QR completo</small></span>
              <input type="checkbox" class="prod-switch prod-switch--blue" id="wsComboToggle" ${ev.combo_mode ? 'checked' : ''} />
            </label>
            <div class="pb-cat-creator" style="margin:0;min-width:290px">
              <input type="text" id="wsNewCatInp" placeholder="Nueva categoría (Kits, Comida, Merch…)" />
              <button type="button" class="btn-blue-primary prod-btn-sm" id="wsCreateCatBtn">+ Crear categoría</button>
            </div>
          </div>
        </section>

        <div class="org-split prod-loc-split">
          <section class="org-card">
            <div class="org-card-head">
              <span class="prod-eyebrow" style="margin:0">CATEGORÍAS CREADAS (${existingCats.length})</span>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                ${addons.length > 0 ? `<button type="button" class="prod-btn-sec prod-btn-xs" id="wsNotifyKitsBtn">Anunciar venta de Kits/Extras →</button>` : ''}
                <button type="button" class="prod-btn-sec prod-btn-xs" id="wsNewAddonBtn">+ Nuevo artículo</button>
              </div>
            </div>
            ${existingCats.length === 0 ? `
              <div class="prod-list-empty">
                <p>Aún no has creado categorías de extras.</p>
                <small>Escribe un nombre arriba (ej. <strong>Kits</strong>, <strong>Comida</strong>, <strong>Luces</strong>) y pulsa <strong>+ Crear categoría</strong>.</small>
              </div>
            ` : `
              <div class="pb-combo-cats">
                ${existingCats
                  .map((catName) => {
                    const catItems = addons.filter((a) => a.category_name === catName);
                    return `
                      <div class="pb-cat-card">
                        <div class="pb-cat-head">
                          <div class="pb-cat-title-wrap">
                            <span class="pb-cat-pill">CATEGORÍA</span>
                            <strong>${app.esc(catName)}</strong>
                            <span class="t-caption">(${catItems.length})</span>
                          </div>
                          <div style="display:flex;align-items:center;gap:6px">
                            <button type="button" class="prod-btn-sec prod-btn-xs" data-add-in-cat="${app.esc(catName)}">+ Agregar ítem</button>
                            <button type="button" class="prod-btn-sec prod-btn-xs" data-rename-cat="${app.esc(catName)}" title="Renombrar categoría">✎</button>
                          </div>
                        </div>
                        ${catItems.length === 0
                          ? `<p class="t-caption" style="margin:8px 0 2px">Categoría lista. Pulsa <strong>+ Agregar ítem</strong> para añadir artículos aquí.</p>`
                          : `
                            <div class="loc-price-list" style="margin-top:8px">
                              ${catItems
                                .map((a) => {
                                  const isSel = selAddon?.id === a.id;
                                  const stockTxt = a.stock > 0 ? `${a.sold_count}/${a.stock} vendidos` : `${a.sold_count} vendidos · Stock ∞`;
                                  return `
                                    <div class="loc-pro-row${isSel ? ' is-selected' : ''}${!a.is_active || a.sold_out ? ' is-dim' : ''}" data-addon-select="${a.id}">
                                      <div class="loc-pro-info">
                                        <strong>${app.esc(a.name)}${a.sold_out ? ' · Agotado' : ''}</strong>
                                        <span>${app.esc(a.description || stockTxt)}</span>
                                        <small style="color:var(--label-3);font-size:0.72rem">${app.esc(stockTxt)} · Máx. ${a.max_per_order}/pedido</small>
                                      </div>
                                      <div class="loc-pro-right">
                                        <div style="text-align:right">
                                          <strong class="loc-price-val">${a.price_cents <= 0 ? 'Gratis' : formatMoney(a.price_cents, a.currency || curLabel)}</strong>
                                          ${isDopEv && a.price_cents > 0 ? `<small class="loc-usd-sub">≈ ${formatUsdFromDopCents(a.price_cents, fxRateDop)}</small>` : ''}
                                        </div>
                                        <input type="checkbox" class="prod-switch prod-switch--blue" data-tog-addon="${a.id}" ${a.is_active ? 'checked' : ''} aria-label="Activar o pausar ${app.esc(a.name)}" />
                                      </div>
                                    </div>
                                  `;
                                })
                                .join('')}
                            </div>
                          `}
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `}
          </section>

          <form id="orgAddonForm" class="org-card org-form-stack">
            <div class="org-card-head">
              <h2>${selAddon ? `Editar: ${app.esc(selAddon.name)}` : 'Agregar Artículo a Categoría'}</h2>
            </div>
            <label class="org-field">
              <span>Categoría *</span>
              <input id="oafCat" list="wsCatDatalist" required value="${app.esc(defaultCat)}" placeholder="Ej. Kits, Comida, Luces, Merch…" />
              <datalist id="wsCatDatalist">
                ${existingCats.map((c) => `<option value="${app.esc(c)}"></option>`).join('')}
              </datalist>
            </label>
            <label class="org-field">
              <span>Nombre del artículo *</span>
              <input id="oafName" required value="${app.esc(selAddon?.name || '')}" placeholder="Ej. Pack Luz (Vela + pulsera + stickers)" />
            </label>
            <div class="org-form-2col">
              <label class="org-field">
                <span>Precio (${app.esc(curLabel)}) *</span>
                <input id="oafPrice" type="number" min="0" step="0.01" required value="${selAddon ? (Number(selAddon.price_cents) / 100).toFixed(2) : ''}" placeholder="${isDopEv ? '200' : '5.00'}" />
                ${isDopEv ? `<small class="prod-fx-micro" id="oafUsdHint">${selAddon && selAddon.price_cents > 0 ? `En pasarela ≈ ${formatUsdFromDopCents(selAddon.price_cents, fxRateDop)}` : `0 = Gratis · Conversión auto a USD`}</small>` : ''}
              </label>
              <label class="org-field">
                <span>Stock (0 = ilimitado)</span>
                <input id="oafStock" type="number" min="0" step="1" value="${selAddon?.stock ?? 0}" />
              </label>
            </div>
            <label class="org-field">
              <span>Máximo por pedido</span>
              <input id="oafMax" type="number" min="1" max="50" value="${selAddon?.max_per_order ?? 10}" />
            </label>
            <label class="org-field">
              <span>Descripción / Qué incluye</span>
              <textarea id="oafDesc" rows="2" placeholder="Ej. Vela oficial con cortaviento + pulsera tejida + stickers">${app.esc(selAddon?.description || '')}</textarea>
            </label>
            <label class="prod-switch-row">
              <span>Disponible en el carrito</span>
              <input id="oafActive" type="checkbox" class="prod-switch prod-switch--blue" ${selAddon ? (selAddon.is_active ? 'checked' : '') : 'checked'} />
            </label>
            <button type="submit" class="btn-blue-primary btn-block">${selAddon ? 'Guardar cambios' : 'Agregar al catálogo del evento'}</button>
            ${selAddon ? `<button type="button" class="org-danger-link" id="orgDelAddonBtn" style="align-self:center;margin-top:2px">Eliminar artículo</button>` : ''}
          </form>
        </div>
      `;

      panel.querySelector('#wsComboToggle')?.addEventListener('change', async (e) => {
        try {
          await app.api(`/api/v1/events/organizer/events/${ev.id}/combo-mode`, {
            method: 'POST',
            body: { combo_mode: e.target.checked },
          });
          app.toast(e.target.checked ? 'Modo Combo activado.' : 'Modo Combo desactivado.');
          await refreshCurrentEvent();
        } catch (err) {
          e.target.checked = !e.target.checked;
          app.toast(err.message || 'No se pudo cambiar el modo.');
        }
      });

      const createWsCategory = () => {
        const inp = panel.querySelector('#wsNewCatInp');
        const name = String(inp?.value || '').trim().slice(0, 80);
        if (!name) {
          app.toast('Escribe el nombre de la categoría.');
          inp?.focus();
          return;
        }
        if (!existingCats.includes(name)) pendingCategories.push(name);
        selectedAddonId = 'new';
        selectedAddonCategory = name;
        renderEventWorkspace();
        panel.querySelector('#oafName')?.focus();
      };
      panel.querySelector('#wsCreateCatBtn')?.addEventListener('click', createWsCategory);
      panel.querySelector('#wsNewCatInp')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          createWsCategory();
        }
      });
      panel.querySelector('#wsNewAddonBtn')?.addEventListener('click', () => {
        selectedAddonId = 'new';
        renderEventWorkspace();
        panel.querySelector('#oafCat')?.focus();
      });
      panel.querySelector('#wsNotifyKitsBtn')?.addEventListener('click', () => {
        activeTab = 'prereg';
        renderEventWorkspace();
        shell.querySelector('[data-bcast-tpl="launch_kits"]')?.click();
      });
      panel.querySelectorAll('[data-add-in-cat]').forEach((b) =>
        b.addEventListener('click', () => {
          selectedAddonId = 'new';
          selectedAddonCategory = b.dataset.addInCat;
          renderEventWorkspace();
          panel.querySelector('#oafName')?.focus();
        })
      );
      panel.querySelectorAll('[data-rename-cat]').forEach((b) =>
        b.addEventListener('click', async () => {
          const oldName = b.dataset.renameCat;
          const nextName = prompt(`Nuevo nombre para la categoría «${oldName}»:`, oldName);
          if (!nextName || !nextName.trim() || nextName.trim() === oldName) return;
          const cleanNew = nextName.trim().slice(0, 80);
          pendingCategories = pendingCategories.map((c) => (c === oldName ? cleanNew : c));
          if (addons.some((a) => a.category_name === oldName)) {
            await app.api(`/api/v1/events/organizer/events/${ev.id}/categories/rename`, {
              method: 'POST',
              body: { old_name: oldName, new_name: cleanNew },
            });
            app.toast('Categoría renombrada.');
            await refreshCurrentEvent();
          } else {
            selectedAddonCategory = cleanNew;
            renderEventWorkspace();
          }
        })
      );
      panel.querySelectorAll('[data-addon-select]').forEach((row) =>
        row.addEventListener('click', (e) => {
          if (e.target.closest('button, input')) return;
          selectedAddonId = Number(row.dataset.addonSelect);
          renderEventWorkspace();
        })
      );
      panel.querySelectorAll('[data-tog-addon]').forEach((sw) =>
        sw.addEventListener('change', async () => {
          try {
            await app.api(`/api/v1/events/organizer/events/${ev.id}/addons/${sw.dataset.togAddon}/toggle`, {
              method: 'POST',
              body: { is_active: sw.checked },
            });
            app.toast(sw.checked ? 'Artículo activado.' : 'Artículo pausado.');
            await refreshCurrentEvent();
          } catch (err) {
            sw.checked = !sw.checked;
            app.toast(err.message || 'No se pudo actualizar.');
          }
        })
      );
      panel.querySelector('#oafPrice')?.addEventListener('input', (e) => {
        const hint = panel.querySelector('#oafUsdHint');
        if (!hint || !isDopEv) return;
        const cents = Math.max(0, Math.round(Number(e.target.value || 0) * 100));
        hint.textContent = cents > 0 ? `En pasarela ≈ ${formatUsdFromDopCents(cents, fxRateDop)}` : 'Gratis (sin cobro)';
      });
      panel.querySelector('#orgDelAddonBtn')?.addEventListener('click', async () => {
        if (!selAddon || !confirm(`¿Eliminar o pausar «${selAddon.name}»?`)) return;
        await app.api(`/api/v1/events/organizer/events/${ev.id}/addons/${selAddon.id}`, { method: 'DELETE' });
        selectedAddonId = null;
        app.toast('Artículo actualizado.');
        await refreshCurrentEvent();
      });
      panel.querySelector('#orgAddonForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const catName = panel.querySelector('#oafCat').value.trim() || 'Extras';
        const payload = {
          category_name: catName,
          name: panel.querySelector('#oafName').value.trim(),
          price_cents: Math.max(0, Math.round(Number(panel.querySelector('#oafPrice').value || 0) * 100)),
          stock: Math.max(0, Math.round(Number(panel.querySelector('#oafStock').value || 0))),
          max_per_order: Math.min(50, Math.max(1, Number(panel.querySelector('#oafMax').value || 10))),
          description: panel.querySelector('#oafDesc').value.trim(),
          currency: ev.currency || 'DOP',
          is_active: panel.querySelector('#oafActive').checked,
        };
        try {
          if (selAddon) {
            await app.api(`/api/v1/events/organizer/events/${ev.id}/addons/${selAddon.id}`, { method: 'PUT', body: payload });
            app.toast('Artículo actualizado.');
          } else {
            const r = await app.api(`/api/v1/events/organizer/events/${ev.id}/addons`, { method: 'POST', body: payload });
            selectedAddonId = r?.addon?.id || null;
            selectedAddonCategory = catName;
            pendingCategories = pendingCategories.filter((c) => c !== catName);
            app.toast(`Artículo agregado en «${catName}».`);
          }
          await refreshCurrentEvent();
        } catch (err) {
          app.toast(err.message || 'No se pudo guardar el artículo.');
        }
      });
      return;
    }

    // ---- TAB 2C: PRE-REGISTRO, LANZAMIENTO DE BOLETERÍA Y COMUNICADOS DEL EVENTO ----
    if (activeTab === 'prereg') {
      const isPrereg = ev.registration_phase === 'preregister';
      const convertedCnt = preregs.filter((p) => p.status === 'converted').length;
      const addonsSummaryText = addons
        .filter((a) => a.is_active)
        .slice(0, 10)
        .map((a) => `• [${a.category_name}] ${a.name}: ${a.price_cents <= 0 ? 'Gratis' : formatMoney(a.price_cents, a.currency || ev.currency)}`)
        .join('\n');

      panel.innerHTML = `
        <section class="org-card" style="margin-bottom:14px">
          <div class="pb-combo-top-strip">
            <div>
              <span class="prod-eyebrow" style="margin-bottom:4px">ETAPA DEL EVENTO Y LANZAMIENTO</span>
              <h2 style="margin:0;font-size:1.05rem">${isPrereg ? 'Pre-Registro abierto (sin QR todavía)' : 'Registro oficial y checkout activos (emite QR + Invoice)'}</h2>
              <small class="t-caption" style="display:block;margin-top:3px">
                ${preregs.length} pre-registrados · ${convertedCnt} ya completaron su boleta QR · ${tickets.filter((t) => t.status !== 'cancelled').length} órdenes activas
              </small>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${isPrereg ? `
                <button type="button" class="btn-blue-primary" id="prLaunchSalesBtn">Lanzar Registro Real y Notificar a ${preregs.length}</button>
              ` : `
                <button type="button" class="prod-btn-sec prod-btn-sm" id="prSwitchPreregBtn">Volver a modo Pre-Registro</button>
              `}
            </div>
          </div>
        </section>

        <div class="org-split prod-split-even">
          <!-- LEFT: BROADCAST COMPOSER + HISTORY -->
          <div class="prod-builder-col">
            <form id="orgBroadcastForm" class="org-card org-form-stack">
              <div class="org-card-head">
                <span class="prod-eyebrow" style="margin:0">ENVIAR COMUNICADO O LANZAMIENTO</span>
              </div>
              <div class="pb-tpl-chips">
                <button type="button" class="prod-btn-sec prod-btn-xs" data-bcast-tpl="launch_tickets">Plantilla: Registro Real</button>
                <button type="button" class="prod-btn-sec prod-btn-xs" data-bcast-tpl="launch_kits">Plantilla: Venta de Kits/Extras</button>
                <button type="button" class="prod-btn-sec prod-btn-xs" data-bcast-tpl="announcement">Plantilla: Comunicado</button>
              </div>
              <div class="org-form-2col">
                <label class="org-field">
                  <span>Tipo de aviso</span>
                  <select id="obfKind">
                    <option value="announcement">Comunicado / Noticia del evento</option>
                    <option value="launch_kits">Lanzamiento de Kits / Extras</option>
                    <option value="launch_tickets">Apertura de Registro y Boletas</option>
                    <option value="update">Actualización importante</option>
                  </select>
                </label>
                <label class="org-field">
                  <span>Destinatarios</span>
                  <select id="obfAudience">
                    <option value="all">Todos (Pre-registrados + Con Boleta)</option>
                    <option value="preregistered">Solo Pre-registrados (${preregs.length})</option>
                    <option value="ticket_holders">Solo Con Boleta QR (${tickets.filter((t) => t.status !== 'cancelled').length})</option>
                  </select>
                </label>
              </div>
              <label class="org-field">
                <span>Asunto del correo *</span>
                <input id="obfSubject" required placeholder="Ej. ¡Ya abrimos la venta de Kits Oficiales!" />
              </label>
              <label class="org-field">
                <span>Título del comunicado *</span>
                <input id="obfTitle" required placeholder="Ej. Ya puedes ordenar tu Pack Luz y extras" />
              </label>
              <label class="org-field">
                <span>Mensaje *</span>
                <textarea id="obfMessage" rows="5" required placeholder="Escribe los detalles del anuncio, lanzamiento de kits, horarios o indicaciones…"></textarea>
              </label>
              <label class="org-field">
                <span>Texto del botón en el correo</span>
                <input id="obfCta" value="Abrir evento en Credo" />
              </label>
              <button type="submit" class="btn-blue-primary btn-block" id="obfSendBtn">Enviar Correo + Notificación en Credo</button>
            </form>

            <section class="org-card">
              <div class="org-card-head">
                <span class="prod-eyebrow" style="margin:0">HISTORIAL DE COMUNICADOS (${broadcasts.length})</span>
              </div>
              ${broadcasts.length === 0 ? `<p class="t-caption" style="margin:0">Aún no se han enviado comunicados para este evento.</p>` : `
                <div class="loc-price-list">
                  ${broadcasts
                    .map(
                      (b) => `
                    <div class="loc-price-row is-static">
                      <div class="loc-price-left">
                        <div>
                          <strong>${app.esc(b.title)}</strong>
                          <span>${app.esc(formatDateTime(b.created_at))} · Audiencia: ${app.esc(b.audience)} · ${Number(b.recipients_count || 0)} dest. (${Number(b.sent_count || 0)} correos)</span>
                        </div>
                      </div>
                      <span class="pb-cat-pill">${app.esc(String(b.kind || 'aviso').replace('_', ' '))}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              `}
            </section>
          </div>

          <!-- RIGHT: PREREGISTRATIONS LIST -->
          <section class="org-card">
            <div class="org-card-head">
              <span class="prod-eyebrow" style="margin:0">LISTA DE PRE-REGISTRADOS (${preregs.length})</span>
              <button type="button" class="prod-btn-sec prod-btn-xs" id="prCsvBtn" ${preregs.length === 0 ? 'disabled' : ''}>↓ Exportar CSV</button>
            </div>
            ${preregs.length === 0 ? `
              <div class="prod-list-empty">
                <p>Sin pre-registrados todavía.</p>
                <small>Activa el modo Pre-Registro y comparte el enlace del evento para captar interesados antes de abrir boletería.</small>
              </div>
            ` : `
              <div class="loc-price-list">
                ${preregs
                  .map((p) => {
                    const items = Array.isArray(p.interested_items) ? p.interested_items : [];
                    return `
                      <div class="loc-price-row is-static">
                        <div class="loc-price-left">
                          <div>
                            <strong>${app.esc(p.full_name || 'Interesado')}</strong>
                            <span>${app.esc(p.email)}${p.phone ? ` · ${app.esc(p.phone)}` : ''}</span>
                            ${items.length > 0 ? `<small style="display:block;color:#0A84FF;font-size:0.72rem;margin-top:2px">Interés: ${app.esc(items.join(', '))}</small>` : ''}
                          </div>
                        </div>
                        <div style="text-align:right">
                          <span class="org-status-dot${p.status === 'converted' ? ' is-in' : ''}">${p.status === 'converted' ? '✓ Con Boleta' : '● Pre-reg.'}</span>
                          <small style="display:block;color:var(--label-3);font-size:0.7rem">${app.esc(formatDateShort(p.created_at))}</small>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `}
          </section>
        </div>
      `;

      panel.querySelector('#prLaunchSalesBtn')?.addEventListener('click', () => {
        openPhaseSwitchModal(ev, 'open', preregs.length);
      });

      panel.querySelector('#prSwitchPreregBtn')?.addEventListener('click', () => {
        openPhaseSwitchModal(ev, 'preregister', preregs.length);
      });

      panel.querySelectorAll('[data-bcast-tpl]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const tpl = btn.dataset.bcastTpl;
          const kEl = panel.querySelector('#obfKind');
          const aEl = panel.querySelector('#obfAudience');
          const sEl = panel.querySelector('#obfSubject');
          const tEl = panel.querySelector('#obfTitle');
          const mEl = panel.querySelector('#obfMessage');
          const cEl = panel.querySelector('#obfCta');
          if (tpl === 'launch_tickets') {
            kEl.value = 'launch_tickets';
            aEl.value = 'preregistered';
            sEl.value = `¡Ya abrimos el registro oficial! · ${ev.title}`;
            tEl.value = `¡Boletería abierta para ${ev.title}!`;
            mEl.value = `¡Ya puedes entrar a Credo y completar tu registro oficial para ${ev.title}!\n\nAgrega tu entrada y cualquier kit o extra disponible al carrito, revisa tu cotización y obtén tu boleta QR oficial + Invoice PDF.`;
            cEl.value = 'Ir al Checkout ahora';
          } else if (tpl === 'launch_kits') {
            kEl.value = 'launch_kits';
            aEl.value = 'all';
            sEl.value = `¡Ya están disponibles los Kits y Extras! · ${ev.title}`;
            tEl.value = `Lanzamiento oficial de Kits y Extras`;
            mEl.value = `Ya habilitamos los kits y artículos oficiales de ${ev.title} dentro de Credo:${addonsSummaryText ? `\n\n${addonsSummaryText}` : ''}\n\nEntra al evento, agrégalos a tu carrito y recibe todo incluido en tu boleta QR e invoice oficial.`;
            cEl.value = 'Ver Kits y Extras';
          } else {
            kEl.value = 'announcement';
            aEl.value = 'all';
            sEl.value = `Comunicado importante · ${ev.title}`;
            tEl.value = `Novedades de ${ev.title}`;
            mEl.value = '';
            cEl.value = 'Ver evento en Credo';
          }
          tEl.focus();
        })
      );

      panel.querySelector('#orgBroadcastForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = panel.querySelector('#obfSendBtn');
        btn.disabled = true;
        btn.textContent = 'Enviando comunicado…';
        try {
          const r = await app.api(`/api/v1/events/organizer/events/${ev.id}/broadcast`, {
            method: 'POST',
            body: {
              kind: panel.querySelector('#obfKind').value,
              audience: panel.querySelector('#obfAudience').value,
              subject: panel.querySelector('#obfSubject').value.trim(),
              title: panel.querySelector('#obfTitle').value.trim(),
              message: panel.querySelector('#obfMessage').value.trim(),
              cta_label: panel.querySelector('#obfCta').value.trim() || 'Ver evento en Credo',
            },
          });
          app.toast(`Comunicado enviado (${r.email_recipients || 0} correos · ${r.in_app_recipients || 0} avisos en Credo).`);
          await refreshCurrentEvent();
        } catch (err) {
          app.toast(err.message || 'No se pudo enviar el comunicado.');
          btn.disabled = false;
          btn.textContent = 'Enviar Correo + Notificación en Credo';
        }
      });

      panel.querySelector('#prCsvBtn')?.addEventListener('click', async () => {
        try {
          const tok = app.token || localStorage.getItem('credo-token') || '';
          const res = await fetch(`/api/v1/events/organizer/events/${ev.id}/preregistrations.csv`, {
            headers: { Authorization: `Bearer ${tok}` },
          });
          if (!res.ok) throw new Error('Error generando CSV.');
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `preregistros-${ev.slug || ev.id}.csv`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch {
          app.toast('No se pudo descargar el CSV.');
        }
      });
      return;
    }

    // ---- TAB 3: MANIFIESTO DE ASISTENTES + INSPECTOR LATERAL QR (PANTALLA 05) ----
    if (activeTab === 'attendees') {
      const filteredRows = tickets.filter((t) => {
        if (attZone !== 'all' && (t.tier_name || 'General') !== attZone) return false;
        if (attStatus !== 'all' && t.status !== attStatus) return false;
        if (attQ && !`${t.attendee_name} ${t.attendee_email} ${t.ticket_code} ${t.tier_name}`.toLowerCase().includes(attQ.toLowerCase())) return false;
        return true;
      });
      if (!selectedTicketId || !filteredRows.some((t) => Number(t.id) === Number(selectedTicketId))) {
        selectedTicketId = filteredRows[0]?.id || null;
      }
      const selTicket = filteredRows.find((t) => Number(t.id) === Number(selectedTicketId)) || null;

      panel.innerHTML = `
        <div class="prod-att-split">
          <section class="org-card prod-att-table-card">
            <div class="org-att-toolbar">
              <input id="orgAttQ" type="search" value="${app.esc(attQ)}" placeholder="Buscar titular, correo o código QR…" />
              <select id="orgAttZ" aria-label="Filtrar localidad">
                <option value="all">Todas las localidades</option>
                ${tiers.map((t) => `<option value="${app.esc(t.name)}" ${attZone === t.name ? 'selected' : ''}>${app.esc(t.name)}</option>`).join('')}
              </select>
              <select id="orgAttSt" aria-label="Filtrar estado">
                <option value="all" ${attStatus === 'all' ? 'selected' : ''}>Todos los estados</option>
                <option value="valid" ${attStatus === 'valid' ? 'selected' : ''}>Pendiente</option>
                <option value="checked_in" ${attStatus === 'checked_in' ? 'selected' : ''}>Ingresó</option>
                <option value="cancelled" ${attStatus === 'cancelled' ? 'selected' : ''}>Revocadas</option>
              </select>
              <button type="button" class="prod-btn-sec prod-btn-sm" id="orgCsvBtn">↓ Exportar CSV</button>
            </div>

            ${filteredRows.length === 0 ? `
              <div class="prod-list-empty"><p>No hay asistentes que coincidan con los filtros.</p></div>
            ` : `
              <div class="prod-table-scroll">
                <table class="prod-att-table">
                  <thead>
                    <tr>
                      <th>TITULAR &amp; CORREO</th>
                      <th>LOCALIDAD</th>
                      <th>CÓDIGO QR</th>
                      <th>PAGO</th>
                      <th>ESTADO</th>
                      <th>ACCIONES</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filteredRows
                      .map((t) => {
                        const isSel = Number(t.id) === Number(selectedTicketId);
                        const chkTime = t.checked_in_at ? ` ${formatTimeOnly(t.checked_in_at)}` : '';
                        return `
                          <tr class="${isSel ? 'is-selected' : ''}" data-pick-tkt="${t.id}">
                            <td>
                              <strong>${app.esc(t.attendee_name || 'Asistente')}</strong>
                              <small>${app.esc(t.attendee_email || 'Sin correo')}</small>
                            </td>
                            <td>${app.esc(t.tier_name || 'General')} ×${t.quantity}</td>
                            <td class="prod-mono">${app.esc(t.ticket_code)}</td>
                            <td class="prod-num">${t.payment_provider === 'courtesy' ? 'Cortesía' : formatMoney(t.total_cents, t.currency || ev.currency)}</td>
                            <td>
                              <span class="org-status-dot${t.status === 'checked_in' ? ' is-in' : t.status === 'cancelled' ? ' is-off' : ''}">
                                ${t.status === 'checked_in' ? `✓ Ingresó${chkTime}` : t.status === 'valid' ? '● Pendiente' : '✕ Revocada'}
                              </span>
                              ${t.status === 'cancelled' && t.revoked_reason ? `<small style="display:block;color:#EF4444;font-size:0.69rem;margin-top:2px;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${app.esc(t.revoked_reason)}">${app.esc(t.revoked_reason)}</small>` : ''}
                            </td>
                            <td>
                              <div class="prod-row-acts">
                                ${t.status === 'valid' ? `<button type="button" class="btn-blue-primary prod-btn-xs" data-oa-in="${t.id}">Ingresar</button>` : ''}
                                ${t.status !== 'cancelled' ? `<button type="button" class="prod-btn-sec prod-btn-xs" data-oa-tr="${t.id}">Transferir</button>` : ''}
                                ${t.attendee_email && t.status !== 'cancelled' ? `<button type="button" class="prod-btn-sec prod-btn-xs" data-oa-mail="${t.id}" title="Reenviar QR">✉</button>` : ''}
                                ${t.status !== 'cancelled'
                                  ? `<button type="button" class="prod-btn-danger prod-btn-xs" data-oa-cancel="${t.id}">Revocar</button>`
                                  : `<button type="button" class="prod-btn-sec prod-btn-xs" data-oa-reset="${t.id}">Reactivar</button>`}
                              </div>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>
              <div class="prod-table-foot">Mostrando ${filteredRows.length} de ${tickets.length} asistentes</div>
            `}
          </section>

          <aside class="org-card prod-inspector-card" id="prodTicketInspector">
            ${selTicket ? renderTicketInspectorHtml(selTicket, ev, ticketQrCache.get(Number(selTicket.id))) : `
              <div class="prod-list-empty">
                <p>Inspector de Entrada</p>
                <small>Selecciona un asistente de la tabla para ver su boleta QR y gestionarla.</small>
              </div>
            `}
          </aside>
        </div>
      `;

      const loadSelectedQr = async (tkt) => {
        if (!tkt || ticketQrCache.has(Number(tkt.id))) return;
        try {
          const r = await app.api(`/api/v1/events/organizer/tickets/${tkt.id}/qr`, { signal, noCache: true });
          if (r?.ticket) {
            ticketQrCache.set(Number(tkt.id), r.ticket);
            const box = panel.querySelector('#prodInspectorQrCanvas');
            if (box && Number(selectedTicketId) === Number(tkt.id)) {
              box.innerHTML = renderQrSvgImg(r.ticket.qr_svg, '<span class="prod-qr-ph">QR</span>');
            }
          }
        } catch {}
      };
      if (selTicket) loadSelectedQr(selTicket);

      panel.querySelector('#orgAttQ')?.addEventListener('input', (e) => {
        attQ = e.target.value;
        renderEventWorkspace();
        const inp = shell.querySelector('#orgAttQ');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      });
      panel.querySelector('#orgAttZ')?.addEventListener('change', (e) => { attZone = e.target.value; renderEventWorkspace(); });
      panel.querySelector('#orgAttSt')?.addEventListener('change', (e) => { attStatus = e.target.value; renderEventWorkspace(); });
      panel.querySelector('#orgCsvBtn')?.addEventListener('click', async () => {
        try {
          const tok = app.token || localStorage.getItem('credo-token') || '';
          const res = await fetch(`/api/v1/events/organizer/events/${ev.id}/attendees.csv`, {
            headers: { Authorization: `Bearer ${tok}` },
          });
          if (!res.ok) throw new Error('Error generando CSV.');
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `asistentes-${ev.slug || ev.id}.csv`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch {
          app.toast('No se pudo descargar el CSV.');
        }
      });

      panel.querySelectorAll('[data-pick-tkt]').forEach((tr) =>
        tr.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          selectedTicketId = Number(tr.dataset.pickTkt);
          renderEventWorkspace();
        })
      );
      panel.querySelectorAll('[data-oa-in]').forEach((b) =>
        b.addEventListener('click', async () => {
          await app.api(`/api/v1/events/organizer/tickets/${b.dataset.oaIn}/status`, { method: 'POST', body: { status: 'checked_in' } });
          ticketQrCache.delete(Number(b.dataset.oaIn));
          app.toast('Check-in registrado.');
          await refreshCurrentEvent();
        })
      );
      panel.querySelectorAll('[data-oa-reset]').forEach((b) =>
        b.addEventListener('click', async () => {
          await app.api(`/api/v1/events/organizer/tickets/${b.dataset.oaReset}/status`, { method: 'POST', body: { status: 'valid' } });
          ticketQrCache.delete(Number(b.dataset.oaReset));
          app.toast('Boleta rehabilitada.');
          await refreshCurrentEvent();
        })
      );
      panel.querySelectorAll('[data-oa-tr]').forEach((b) =>
        b.addEventListener('click', () => {
          const t = tickets.find((x) => Number(x.id) === Number(b.dataset.oaTr));
          if (t) openTransferModal(t);
        })
      );
      panel.querySelectorAll('[data-oa-mail]').forEach((b) =>
        b.addEventListener('click', async () => {
          const r = await app.api(`/api/v1/events/organizer/tickets/${b.dataset.oaMail}/resend`, { method: 'POST' });
          app.toast(r.message || 'Correo QR reenviado.');
        })
      );
      panel.querySelectorAll('[data-oa-cancel]').forEach((b) =>
        b.addEventListener('click', () => {
          const t = tickets.find((x) => Number(x.id) === Number(b.dataset.oaCancel));
          if (t) openRevokeTicketModal(t);
        })
      );
      panel.querySelectorAll('[data-oa-deliv]').forEach((b) =>
        b.addEventListener('click', async () => {
          const next = b.dataset.next === '1';
          await app.api(`/api/v1/events/organizer/tickets/${b.dataset.oaDeliv}/addons-delivered`, {
            method: 'POST',
            body: { delivered: next },
          });
          app.toast(next ? 'Extras marcados como entregados.' : 'Entrega de extras revertida.');
          await refreshCurrentEvent();
        })
      );
      panel.querySelectorAll('[data-oa-inv]').forEach((b) =>
        b.addEventListener('click', () => {
          const t = tickets.find((x) => Number(x.id) === Number(b.dataset.oaInv));
          if (t) downloadTicketInvoicePdf(t);
        })
      );
      panel.querySelector('#prodInspExpandQr')?.addEventListener('click', async () => {
        if (!selTicket) return;
        let full = ticketQrCache.get(Number(selTicket.id));
        if (!full) {
          const r = await app.api(`/api/v1/events/organizer/tickets/${selTicket.id}/qr`, { noCache: true });
          full = r?.ticket;
        }
        if (full) openQrModal(full, 'Boleta QR del Asistente');
      });
      return;
    }

    // ---- TAB 4: CORTESÍAS VIP + CÓDIGOS PROMOCIONALES (PANTALLA 06 UNIFICADA) ----
    if (activeTab === 'promos') {
      const kindMap = { vip_guest: 'CORTESÍA VIP', courtesy: 'CORTESÍA', press: 'PRENSA', staff: 'STAFF' };
      const previewTicket = lastIssuedCourtesy;
      const defaultGate = tiers[0]?.gate_label || 'Puerta Principal';

      panel.innerHTML = `
        <div class="org-split prod-split-even">
          <!-- LEFT CARD: COURTESY VIP / PRESS / STAFF ISSUER + LIVE PERFORATED PASS -->
          <form id="orgCourtesyForm" class="org-card org-form-stack">
            <span class="prod-eyebrow">EMITIR CORTESÍA VIP · PRENSA · STAFF</span>
            <label class="org-field">
              <span>Nombre del invitado *</span>
              <input id="ocfName" required placeholder="Nombre completo del invitado" />
            </label>
            <label class="org-field">
              <span>Correo electrónico (envío automático)</span>
              <input id="ocfEmail" type="email" placeholder="invitado@correo.com" />
            </label>
            <div class="org-form-2col">
              <label class="org-field">
                <span>Localidad</span>
                <select id="ocfTier">
                  ${tiers.length > 0
                    ? tiers.map((t) => `<option value="${t.id}" data-gate="${app.esc(t.gate_label || 'Puerta Principal')}">${app.esc(t.name)} · ${t.remaining_seats ?? '∞'} disp.</option>`).join('')
                    : `<option value="" data-gate="Puerta Principal">Entrada General</option>`}
                </select>
              </label>
              <label class="org-field">
                <span>Cantidad</span>
                <input id="ocfQty" type="number" min="1" max="20" value="1" />
              </label>
            </div>
            <div>
              <span class="pb-ctrl-lbl">Tipo de Pase</span>
              <div class="prod-seg-group prod-seg-4" role="radiogroup" aria-label="Tipo de pase">
                ${[
                  ['vip_guest', 'VIP'],
                  ['courtesy', 'Cortesía'],
                  ['press', 'Prensa'],
                  ['staff', 'Staff'],
                ]
                  .map(
                    ([k, lbl]) =>
                      `<button type="button" class="prod-seg-btn${courtesyKind === k ? ' is-active' : ''}" data-ckind="${k}">${lbl}</button>`
                  )
                  .join('')}
              </div>
            </div>
            <label class="org-field">
              <span>Nota interna</span>
              <input id="ocfNote" placeholder="Ej. Acceso backstage / Invitado especial" />
            </label>
            <label class="prod-switch-row">
              <span>Enviar pase QR por correo</span>
              <input id="ocfMail" type="checkbox" class="prod-switch prod-switch--green" checked />
            </label>
            <button type="submit" class="btn-blue-primary btn-block" id="ocfSubmit">Emitir Pase Cortesía QR</button>

            <!-- Perforated Live Pass Preview Strip -->
            <div class="prod-mini-pass" id="prodMiniPass" ${previewTicket ? 'role="button" tabindex="0" title="Ver pase QR completo"' : ''}>
              <div class="prod-mini-pass-left">
                <strong id="pmpLabel">${app.esc(previewTicket ? `${kindMap[previewTicket.ticket_kind] || 'CORTESÍA'} · ${previewTicket.gate_label || defaultGate} · ${previewTicket.ticket_code}` : `${kindMap[courtesyKind]} · ${defaultGate} · VISTA PREVIA`)}</strong>
                <span id="pmpSub">${app.esc(previewTicket ? `${previewTicket.attendee_name} · ×${previewTicket.quantity} · Clic para ampliar QR` : 'Completa el formulario para emitir y firmar el QR')}</span>
              </div>
              <div class="prod-mini-pass-qr">
                ${renderQrSvgImg(previewTicket?.qr_svg, '<span class="prod-qr-ph">QR</span>')}
              </div>
            </div>
          </form>

          <!-- RIGHT CARD: PROMO CODES + INLINE BOTTOM CREATOR -->
          <section class="org-card prod-promos-card">
            <div class="org-card-head">
              <span class="prod-eyebrow" style="margin:0">CÓDIGOS PROMOCIONALES (${coupons.length})</span>
            </div>
            <div class="loc-price-list" style="flex:1">
              ${coupons.length === 0
                ? `<div class="prod-list-empty"><p>Sin códigos promocionales aún</p><small>Crea descuentos en % o monto fijo usando la barra inferior.</small></div>`
                : coupons
                    .map((c) => {
                      const depleted = c.max_uses > 0 && c.used_count >= c.max_uses;
                      return `
                        <div class="loc-price-row is-static${!c.is_active || depleted ? ' is-paused' : ''}">
                          <div class="loc-price-left">
                            <div>
                              <strong>${app.esc(c.code)}</strong>
                              <span>${c.discount_type === 'fixed_cents' ? `${formatMoney(c.discount_value, ev.currency)} OFF` : `${c.discount_value}% OFF`} · ${c.used_count} / ${c.max_uses || '∞'} usos</span>
                            </div>
                          </div>
                          <div style="display:flex;align-items:center;gap:10px">
                            <span class="org-status-dot${c.is_active && !depleted ? ' is-in' : ''}">${depleted ? 'Agotado' : c.is_active ? '● Activo' : 'Pausado'}</span>
                            <input type="checkbox" class="prod-switch prod-switch--green" data-ocp-tog="${c.id}" ${c.is_active ? 'checked' : ''} aria-label="Activar o pausar ${app.esc(c.code)}" />
                            <button type="button" class="org-danger-link" data-ocp-del="${c.id}" aria-label="Eliminar código">✕</button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')}
            </div>

            <form id="orgCouponForm" class="prod-inline-promo-bar">
              <input id="ocpCode" required placeholder="CÓDIGO" style="text-transform:uppercase" />
              <button type="button" class="prod-btn-sec prod-btn-xs" id="ocpTypeBtn" title="Cambiar % o monto fijo">${inlineCouponType === 'percent' ? '%' : ev.currency || '$'}</button>
              <input id="ocpVal" type="number" min="1" required placeholder="Valor" value="15" />
              <input id="ocpMax" type="number" min="0" placeholder="Límite" value="100" />
              <button type="submit" class="btn-blue-primary prod-btn-sm">Crear código</button>
            </form>
          </section>
        </div>
      `;

      const syncPreviewStrip = () => {
        if (lastIssuedCourtesy) return;
        const sel = panel.querySelector('#ocfTier');
        const gate = sel?.selectedOptions?.[0]?.dataset?.gate || defaultGate;
        const nm = panel.querySelector('#ocfName')?.value.trim();
        const qty = panel.querySelector('#ocfQty')?.value || 1;
        const lbl = panel.querySelector('#pmpLabel');
        const sub = panel.querySelector('#pmpSub');
        if (lbl) lbl.textContent = `${kindMap[courtesyKind] || 'CORTESÍA'} · ${gate} · VISTA PREVIA`;
        if (sub) sub.textContent = nm ? `${nm} · ×${qty} · Listo para emitir QR` : 'Completa el formulario para emitir y firmar el QR';
      };

      panel.querySelectorAll('[data-ckind]').forEach((b) =>
        b.addEventListener('click', () => {
          courtesyKind = b.dataset.ckind;
          lastIssuedCourtesy = null;
          panel.querySelectorAll('[data-ckind]').forEach((x) => x.classList.toggle('is-active', x === b));
          syncPreviewStrip();
        })
      );
      ['#ocfName', '#ocfTier', '#ocfQty'].forEach((s) =>
        panel.querySelector(s)?.addEventListener('input', () => {
          lastIssuedCourtesy = null;
          syncPreviewStrip();
        })
      );
      panel.querySelector('#prodMiniPass')?.addEventListener('click', () => {
        if (lastIssuedCourtesy) openQrModal(lastIssuedCourtesy, 'Pase Cortesía QR');
      });

      panel.querySelector('#orgCourtesyForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = panel.querySelector('#ocfSubmit');
        btn.disabled = true;
        btn.textContent = 'Firmando pase QR…';
        try {
          const res = await app.api(`/api/v1/events/organizer/events/${ev.id}/courtesy`, {
            method: 'POST',
            body: {
              attendee_name: panel.querySelector('#ocfName').value.trim(),
              attendee_email: panel.querySelector('#ocfEmail').value.trim(),
              tier_id: panel.querySelector('#ocfTier')?.value ? Number(panel.querySelector('#ocfTier').value) : null,
              quantity: Number(panel.querySelector('#ocfQty').value || 1),
              ticket_kind: courtesyKind,
              internal_note: panel.querySelector('#ocfNote').value.trim(),
              send_email: panel.querySelector('#ocfMail').checked,
            },
          });
          lastIssuedCourtesy = res.ticket || null;
          app.toast(res.emailed ? 'Cortesía emitida y enviada por correo.' : 'Pase cortesía QR emitido.');
          if (res.ticket) openQrModal(res.ticket, 'Pase Cortesía QR');
          await refreshCurrentEvent();
        } catch (err) {
          app.toast(err.message || 'No se pudo emitir la cortesía.');
          btn.disabled = false;
          btn.textContent = 'Emitir Pase Cortesía QR';
        }
      });

      panel.querySelector('#ocpTypeBtn')?.addEventListener('click', () => {
        inlineCouponType = inlineCouponType === 'percent' ? 'fixed_cents' : 'percent';
        panel.querySelector('#ocpTypeBtn').textContent = inlineCouponType === 'percent' ? '%' : ev.currency || '$';
      });
      panel.querySelector('#orgCouponForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = Number(panel.querySelector('#ocpVal').value || 10);
        try {
          await app.api(`/api/v1/events/organizer/events/${ev.id}/coupons`, {
            method: 'POST',
            body: {
              code: panel.querySelector('#ocpCode').value.trim().toUpperCase(),
              discount_type: inlineCouponType,
              discount_value: inlineCouponType === 'fixed_cents' ? Math.round(val * 100) : Math.round(val),
              max_uses: Number(panel.querySelector('#ocpMax').value || 0),
            },
          });
          app.toast('Código promocional creado.');
          await refreshCurrentEvent();
        } catch (err) {
          app.toast(err.message || 'No se pudo crear el código.');
        }
      });
      panel.querySelectorAll('[data-ocp-tog]').forEach((sw) =>
        sw.addEventListener('change', async () => {
          await app.api(`/api/v1/events/organizer/events/${ev.id}/coupons/${sw.dataset.ocpTog}`, {
            method: 'PUT',
            body: { is_active: sw.checked },
          });
          await refreshCurrentEvent();
        })
      );
      panel.querySelectorAll('[data-ocp-del]').forEach((b) =>
        b.addEventListener('click', async () => {
          await app.api(`/api/v1/events/organizer/events/${ev.id}/coupons/${b.dataset.ocpDel}`, { method: 'DELETE' });
          app.toast('Código eliminado.');
          await refreshCurrentEvent();
        })
      );
      return;
    }

    // ---- TAB 5: ESCÁNER QR DE PUERTA EN VIVO (PANTALLA 07) ----
    const hasBarcode = typeof window !== 'undefined' && 'BarcodeDetector' in window;
    panel.innerHTML = `
      <section class="org-scanner-shell">
        <div class="org-scanner-stage prod-scanner-pro">
          <video id="orgScanVideo" playsinline muted></video>
          <div class="prod-scanner-float-hud">
            <span class="prod-status-dot" style="background:#30D158"></span>
            <span id="orgScanCounter">${app.esc(ev.venue_name || 'Puerta')} · ${st.checked_in_tickets} / ${st.sold_tickets} adentro</span>
          </div>
          <div class="prod-corner-brackets" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
          <div class="org-scan-placeholder" id="orgScanPlaceholder">
            <button type="button" class="btn-blue-primary" id="orgStartCamBtn">Activar Cámara QR</button>
            <span>${hasBarcode ? 'Escaneo instantáneo con escudo anti-duplicado' : 'Usa pistola USB o escribe el código abajo'}</span>
          </div>
          <button type="button" class="org-stop-cam" id="orgStopCamBtn" hidden>Detener</button>
        </div>

        <form id="orgManualScanForm" class="org-manual-scan">
          <input id="orgManualScanInp" type="text" placeholder="Código manual o pistola USB (CREDO-XXXX-XXXXXX)…" autocomplete="off" />
          <button type="submit" class="btn-blue-primary">Validar</button>
        </form>

        <div id="orgScanSheet" class="org-scan-result" ${lastScanRes ? '' : 'hidden'}>
          ${lastScanRes ? renderScanResultInner(lastScanRes) : ''}
        </div>
      </section>
    `;

    function renderScanResultInner(res) {
      const t = res.ticket || {};
      const items = Array.isArray(t.order_items) ? t.order_items : [];
      const itemsBox = items.length > 0
        ? `<div class="qr-order-items" style="text-align:left;margin:12px 0">
             <div class="qr-order-items-head">Qué pidió el cliente (QR verificado)${t.quote_number ? ` · ${app.esc(t.quote_number)}` : ''}</div>
             ${items.map((it) => `
               <div class="qr-order-item-row">
                 <span><strong>${Number(it.quantity || 1)}×</strong> ${app.esc(it.name)} <em>${app.esc(it.category || '')}</em></span>
                 <span>${Number(it.total_cents || 0) <= 0 ? 'Gratis' : formatMoney(it.total_cents, t.currency || ev.currency)}</span>
               </div>
             `).join('')}
           </div>`
        : '';
      if (res.valid) {
        return `
          <span class="org-scan-pill is-ok">✓ ACCESO VALIDADO</span>
          <h3>${app.esc(t.attendee_name || 'Asistente')}</h3>
          <div class="org-scan-meta">
            <div><span>LOCALIDAD</span><strong>${app.esc(t.tier_name || 'General')}</strong></div>
            <div><span>ENTRADAS</span><strong>×${Number(t.quantity || 1)}</strong></div>
            <div><span>CÓDIGO</span><strong>${app.esc(t.ticket_code || '')}</strong></div>
          </div>
          ${itemsBox}
          <p class="org-scan-foot">Validado ahora · ${app.esc(t.gate_label || 'Puerta Principal')}</p>
          <button type="button" class="btn-blue-primary btn-block" id="orgScanNextBtn">Escanear siguiente</button>
        `;
      }
      const isDup = res.code === 'ALREADY_USED';
      const dupTime = res.checked_in_at || t.checked_in_at ? formatTimeOnly(res.checked_in_at || t.checked_in_at) : '';
      return `
        <span class="org-scan-pill is-err">✕ ${isDup ? 'ACCESO DENEGADO · YA ESCANEADA' : 'ACCESO DENEGADO'}</span>
        <h3>${app.esc(isDup && dupTime ? `Ingresó hoy a las ${dupTime}` : res.message || 'Boleta inválida')}</h3>
        ${t.attendee_name ? `<p class="org-scan-foot">${app.esc([t.attendee_name, t.tier_name, t.gate_label].filter(Boolean).join(' · '))}</p>` : ''}
        ${itemsBox}
        <button type="button" class="btn-blue-primary btn-block" id="orgScanNextBtn">Continuar escaneando</button>
      `;
    }

    async function verifyRawQr(raw) {
      const code = String(raw || '').trim();
      if (!code) return;
      const now = Date.now();
      if (code === lastScanVal && now - lastScanAt < 2400) return;
      lastScanVal = code;
      lastScanAt = now;

      const sheet = panel.querySelector('#orgScanSheet');
      sheet.hidden = false;
      sheet.innerHTML = `<p class="t-caption" style="text-align:center">Verificando firma criptográfica…</p>`;
      try {
        const res = await app.api('/api/v1/events/organizer/tickets/verify-qr', {
          method: 'POST',
          body: { qr_payload: code, event_id: ev.id, mark_checked_in: true },
        });
        lastScanRes = res;
        playScanBeep(Boolean(res.valid));
        sheet.innerHTML = renderScanResultInner(res);
        sheet.querySelector('#orgScanNextBtn')?.addEventListener('click', () => {
          lastScanVal = '';
          sheet.hidden = true;
          panel.querySelector('#orgManualScanInp')?.focus();
        });
        if (res.valid) {
          st.checked_in_tickets = Number(st.checked_in_tickets || 0) + Number(res.ticket?.quantity || 1);
          const cntEl = panel.querySelector('#orgScanCounter');
          if (cntEl) cntEl.textContent = `${ev.venue_name || 'Puerta'} · ${st.checked_in_tickets} / ${st.sold_tickets} adentro`;
        }
      } catch (err) {
        playScanBeep(false);
        sheet.innerHTML = `<span class="org-scan-pill is-err">✕ ERROR</span><p>${app.esc(err.message)}</p>`;
      }
    }

    panel.querySelector('#orgManualScanForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = panel.querySelector('#orgManualScanInp');
      const v = inp.value.trim();
      inp.value = '';
      verifyRawQr(v);
    });

    panel.querySelector('#orgStartCamBtn')?.addEventListener('click', async () => {
      if (!navigator.mediaDevices?.getUserMedia || !('BarcodeDetector' in window)) {
        app.toast('Usa Chrome/Android/Edge con cámara para QR o ingresa el código manualmente.');
        return;
      }
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        const video = panel.querySelector('#orgScanVideo');
        video.srcObject = camStream;
        await video.play();
        panel.querySelector('#orgScanPlaceholder').hidden = true;
        panel.querySelector('#orgStopCamBtn').hidden = false;

        const loop = async () => {
          if (!camStream) return;
          try {
            if (video.readyState >= 2) {
              const found = await detector.detect(video);
              if (found?.[0]?.rawValue) await verifyRawQr(found[0].rawValue);
            }
          } catch {}
          camRaf = requestAnimationFrame(loop);
        };
        camRaf = requestAnimationFrame(loop);
      } catch (err) {
        stopCamera();
        app.toast(`No se pudo abrir la cámara: ${err.message}`);
      }
    });

    panel.querySelector('#orgStopCamBtn')?.addEventListener('click', () => {
      stopCamera();
      panel.querySelector('#orgScanPlaceholder').hidden = false;
      panel.querySelector('#orgStopCamBtn').hidden = true;
    });
  }

  function renderTicketInspectorHtml(t, ev, cachedFull) {
    const chkLbl = t.status === 'checked_in'
      ? `✓ Ingresó ${t.checked_in_at ? formatTimeOnly(t.checked_in_at) : ''} (${t.gate_label || 'Puerta'})`
      : t.status === 'cancelled'
        ? '✕ Revocada'
        : '● Pendiente de ingreso';
    return `
      <div class="org-card-head" style="margin-bottom:10px">
        <div>
          <h2 style="font-size:0.98rem">Inspector de Entrada</h2>
          <span class="prod-insp-sub"><i class="prod-blue-dot"></i>Detalle de Entrada</span>
        </div>
        <button type="button" class="prod-btn-sec prod-btn-xs" id="prodInspExpandQr">Ampliar QR</button>
      </div>

      <div class="prod-insp-ticket-card">
        <div class="prod-insp-qr" id="prodInspectorQrCanvas">
          ${renderQrSvgImg(cachedFull?.qr_svg, '<span class="prod-qr-ph">QR</span>')}
        </div>
        <div class="prod-insp-ticket-meta">
          <strong>${app.esc(t.ticket_code)}</strong>
          <span>${app.esc(t.tier_name || 'General')} ×${t.quantity}</span>
          <small>${app.esc(ev.title)}</small>
        </div>
      </div>

      <dl class="prod-insp-dl">
        <div><dt>Titular</dt><dd>${app.esc(t.attendee_name || 'Asistente')}</dd></div>
        <div><dt>Correo</dt><dd>${app.esc(t.attendee_email || '—')}</dd></div>
        ${t.quote_number ? `<div><dt>Cotización</dt><dd class="prod-mono">${app.esc(t.quote_number)}</dd></div>` : ''}
        <div><dt>Localidad</dt><dd>${app.esc(t.tier_name || 'General')} ×${t.quantity}</dd></div>
        <div><dt>Puerta</dt><dd>${app.esc(t.gate_label || 'Puerta Principal')}</dd></div>
        <div><dt>Monto Pago</dt><dd>${t.payment_provider === 'courtesy' ? 'Cortesía VIP' : `${formatMoney(t.total_cents, t.currency || ev.currency)}${Number(t.charged_usd_cents || 0) > 0 && String(t.currency || ev.currency).toUpperCase() === 'DOP' ? ` <small style="color:var(--label-3);font-weight:600">($${(Number(t.charged_usd_cents) / 100).toFixed(2)} USD)</small>` : ''}`}</dd></div>
        <div><dt>Estado</dt><dd><span class="org-status-dot${t.status === 'checked_in' ? ' is-in' : t.status === 'cancelled' ? ' is-off' : ''}">${app.esc(chkLbl)}</span></dd></div>
        <div><dt>Emisión</dt><dd>${app.esc(formatDateTime(t.created_at))}</dd></div>
      </dl>

      ${Array.isArray(t.order_items) && t.order_items.length > 0 ? `
        <div class="qr-order-items" style="margin-bottom:12px">
          <div class="qr-order-items-head">Pedido completo en QR</div>
          ${t.order_items.map((it) => `
            <div class="qr-order-item-row">
              <span><strong>${Number(it.quantity || 1)}×</strong> ${app.esc(it.name)} <em>${app.esc(it.category || '')}</em></span>
              <span>${Number(it.total_cents || 0) <= 0 ? 'Gratis' : formatMoney(it.total_cents, t.currency || ev.currency)}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${t.status === 'cancelled' ? `
        <div class="prod-revoke-notice" style="margin-bottom:12px">
          <strong>Boleta revocada${t.revoked_at ? ` · ${app.esc(formatDateTime(t.revoked_at))}` : ''}</strong>
          <span>${app.esc(t.revoked_reason || 'El QR está invalidado y el cupo fue devuelto al inventario.')}</span>
        </div>
      ` : ''}

      <div class="prod-insp-actions">
        <button type="button" class="prod-btn-sec btn-block" data-oa-inv="${t.id}">↓ Descargar Invoice PDF</button>
        ${t.status !== 'cancelled' && Array.isArray(t.order_items) && t.order_items.some((i) => i.kind === 'addon') ? `
          <button type="button" class="${t.addons_delivered ? 'prod-btn-sec' : 'btn-blue-primary'} btn-block" data-oa-deliv="${t.id}" data-next="${t.addons_delivered ? '0' : '1'}">
            ${t.addons_delivered ? '✓ Extras entregados (desmarcar)' : 'Marcar extras como entregados'}
          </button>
        ` : ''}
        ${t.attendee_email && t.status !== 'cancelled' ? `<button type="button" class="btn-blue-primary btn-block" data-oa-mail="${t.id}">Reenviar QR por correo</button>` : ''}
        ${t.status === 'valid' ? `<button type="button" class="${t.attendee_email ? 'prod-btn-sec' : 'btn-blue-primary'} btn-block" data-oa-in="${t.id}">Registrar ingreso manual</button>` : ''}
        ${t.status === 'checked_in' ? `<button type="button" class="prod-btn-sec btn-block" data-oa-reset="${t.id}">Rehabilitar acceso</button>` : ''}
        ${t.status === 'cancelled' ? `<button type="button" class="btn-blue-primary btn-block" data-oa-reset="${t.id}">Reactivar boleta</button>` : ''}
        ${t.status !== 'cancelled' ? `<button type="button" class="prod-btn-sec btn-block" data-oa-tr="${t.id}">Transferir titular</button>` : ''}
        ${t.status !== 'cancelled' ? `<button type="button" class="prod-btn-danger btn-block" data-oa-cancel="${t.id}">Revocar boleta</button>` : ''}
      </div>
    `;
  }

  function render() {
    stopCamera();
    if (loading && !dash) return;
    if (viewMode === 'builder') {
      renderEventBuilder();
    } else if (viewMode === 'event' && detail?.event) {
      renderEventWorkspace();
    } else {
      renderMasterList();
    }
  }

  loadDashboard({ keepSelection: false });

  return {
    cleanup() {
      stopCamera();
    },
  };
}
