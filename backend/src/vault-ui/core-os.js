/* Credo Core OS — Master Super-Admin Command Console SPA
 * Standalone ES Module · 100% live PostgreSQL + SSE Telemetry · Zero Mocks
 */

const TOKEN_KEY = 'credo-core-token';
const MAIN_TOKEN_KEY = 'credo-token';
const BASE_PATH = '/diosesmiguia';
try { sessionStorage.setItem('credo-vault-return', `${BASE_PATH}/users`); } catch {}

const state = {
  token: '',
  admin: null,
  soloA2f: true,
  pending2faChallengeToken: '',
  pending2faSetupToken: '',
  lastBackupCodes: [],
  route: BASE_PATH,
  sse: null,
  snapshot: null,
  activeTabs: {
    network: 'sessions',
    users: 'directory',
    dossier: 'profile',
    content: 'posts',
    finance: 'overview',
  },
  userFilters: { q: '', plan: '', status: '', age_group: '' },
  contentFilters: { kind: 'all', q: '' },
  adApprovalFilters: { filter: 'auto', q: '' },
  auditFilter: '',
  dossierUserId: null,
};

const ROUTE_TITLES = {
  '/diosesmiguia': 'Resumen Vivo',
  '/diosesmiguia/network': 'Tráfico & IPs',
  '/diosesmiguia/security': 'Seguridad 360°',
  '/diosesmiguia/system-health': 'Salud del Servidor',
  '/diosesmiguia/ad-approvals': 'Aprobación de Publicidad',
  '/diosesmiguia/splash-ads': 'Anuncios Principales',
  '/diosesmiguia/ads': 'Publicidad Web / App',
  '/diosesmiguia/users': 'Usuarios God Mode',
  '/diosesmiguia/content': 'Contenido & Media',
  '/diosesmiguia/live': 'Transmisiones En Vivo',
  '/diosesmiguia/moderation': 'Moderación & Reportes',
  '/diosesmiguia/finance': 'Contabilidad & PayPal',
  '/diosesmiguia/invoices': 'Facturas PDF',
  '/diosesmiguia/mail': 'Correo Institucional',
  '/diosesmiguia/broadcast': 'Broadcasts Push',
  '/diosesmiguia/settings': 'Kill Switches',
  '/diosesmiguia/audit': 'Audit Logs',
};

const PLAN_LABELS = {
  '': 'Free',
  user_one_plus: 'Credo One+',
  user_one_pro: 'Credo One Pro',
  biz_one_plus: 'Business One+',
  biz_one_pro: 'Business One Pro',
  biz_one_enterprise: 'Enterprise',
  campaign_reach: 'Campaña Studio',
};

const AD_FORMATS = {
  feed_injection: 'Inyección en Feed',
  sticky_top: 'Banner Superior Fijo',
  sticky_bottom: 'Banner Inferior Fijo',
  section_gospel: 'Sección Evangelio / Feed',
  section_prayer: 'Sección Oración',
  interstitial: 'Modal Intersticial',
  explore_pinned: 'Destacado en Explorar',
};

const ENFORCEMENT_LABELS = {
  total_imposition: 'Imposición Total (Todos incl. One)',
  non_premium: 'Todos excepto Pro / Enterprise',
  free_only: 'Solo Usuarios Free',
};

const SPLASH_SEGMENTS = {
  all: 'Todos los usuarios (Invitados y Registrados)',
  guests: 'Solo Invitados / Visitantes nuevos',
  authenticated: 'Solo Usuarios con sesión iniciada',
  prereg_basic: 'Solo Pre-registro fácil',
  free: 'Solo Usuarios Free (sin plan Credo One)',
  credo_one: 'Solo Suscriptores Credo One / Empresas',
  clergy: 'Solo Clero y Religiosos',
  lay: 'Solo Fieles Laicos',
};

const SPLASH_FREQUENCIES = {
  every_visit: 'Cada vez que abre la app / web',
  once_per_session: 'Una vez por sesión',
  once_per_day: 'Una vez cada 24 horas',
  once_per_week: 'Una vez cada 7 días',
  once_ever: 'Solo una vez por dispositivo',
};

const SPLASH_AGE_GROUPS = [
  ['13_17', 'Adolescentes (13–17)'],
  ['18_25', 'Jóvenes (18–25)'],
  ['26_35', 'Jóvenes Adultos (26–35)'],
  ['36_49', 'Adultos (36–49)'],
  ['50_64', 'Adultos Mayores (50–64)'],
  ['65_plus', 'Envejecientes (65+)'],
  ['unknown', 'Sin edad registrada'],
];

const $ = (id) => document.getElementById(id);

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('es-DO');
}

function fmtUsd(n) {
  return `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(2)} GB`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('es-DO', {
    year: '2-digit',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtDuration(sec) {
  const s = Math.max(0, Number(sec || 0));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h < 48) return `${h}h ${m}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

let toastTimer = null;
function toast(msg, kind = 'info') {
  const el = $('coreToast');
  if (!el) return;
  el.textContent = msg;
  el.style.borderColor =
    kind === 'err' ? 'var(--c-red)' : kind === 'ok' ? 'var(--c-green)' : 'var(--c-border-hover)';
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

async function api(path, opts = {}) {
  const rawOpts = opts;
  const headers = { ...(opts.headers || {}) };
  let fetchOpts = { ...opts, credentials: 'same-origin' };
  delete fetchOpts._retriedStepUp;
  delete fetchOpts._silentAuthCheck;

  if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === 'object') {
    headers['Content-Type'] = 'application/json';
    fetchOpts = { ...fetchOpts, body: JSON.stringify(opts.body) };
  }
  const res = await fetch(`/api/admin${path}`, { ...fetchOpts, headers });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }

  // Zero-Trust High-Impact Action Interceptor: HTTP 428 -> Master Password + Live 2FA Code
  if (res.status === 428 && data?.code === 'STEP_UP_REQUIRED' && !rawOpts._retriedStepUp) {
    const stepUpToken = await promptHighImpactStepUp(data.action_label || 'Acción crítica de alto impacto');
    return api(path, {
      ...rawOpts,
      headers: { ...(rawOpts.headers || {}), 'X-Step-Up-Token': stepUpToken },
      _retriedStepUp: true,
    });
  }

  if (res.status === 401 || res.status === 403) {
    const isAuthChallenge =
      rawOpts._silentAuthCheck ||
      path === '/auth/status' ||
      path === '/auth/login' ||
      path === '/auth/login/2fa' ||
      path === '/auth/enroll-2fa/confirm' ||
      path === '/auth/step-up' ||
      path === '/auth/register-invite' ||
      path.startsWith('/auth/invite/');
    if (!isAuthChallenge) {
      handleUnauthorized(data?.code === 'MFA_REQUIRED' ? 'Se requiere verificación 2FA activa para acceder a Credo Core OS.' : '');
    }
    const err = new Error(data.error || 'Sesión expirada o sin privilegios Super-Admin.');
    err.code = data?.code || '';
    throw err;
  }
  if (!res.ok) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data;
}

/**
 * Opens a dedicated Top-Layer modal (<dialog id="coreStepUpDlg">) stacking cleanly above any open modal,
 * requiring live 6-digit A2F code (or backup code) before issuing a single-use X-Step-Up-Token.
 */
function promptHighImpactStepUp(actionLabel) {
  return new Promise((resolve, reject) => {
    const dlg = $('coreStepUpDlg');
    if (!dlg) {
      reject(new Error('No se pudo abrir el diálogo de verificación de alto impacto.'));
      return;
    }

    const a2fOnly = Boolean(state.admin?.totp_enabled);
    let settled = false;
    const finishCancel = () => {
      if (settled) return;
      settled = true;
      if (dlg.open) dlg.close();
      reject(
        new Error(
          a2fOnly
            ? 'Operación cancelada: se requiere confirmar con tu código A2F.'
            : 'Operación cancelada: se requiere confirmar contraseña maestra.'
        )
      );
    };

    dlg.innerHTML = `
      <div class="core-dlg-head">
        <h3 id="coreStepUpTitle" style="display:inline-flex;align-items:center;gap:8px">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          <span>Autorización Nivel 0 (Alto Impacto)</span>
        </h3>
        <button type="button" class="action-pill" id="coreStepUpCancelTop">Cancelar</button>
      </div>
      <div class="core-dlg-body">
        <form id="coreStepUpForm" class="core-form" method="POST">
          <div class="core-alert" style="border-color:rgba(239,68,68,0.45);color:#FCA5A5;font-size:12.5px">
            <strong>Acción protegida:</strong> ${esc(actionLabel)}<br />
            <span style="color:var(--c-muted)">${
              a2fOnly
                ? 'Por seguridad Zero-Trust, confirma con tu código A2F de Google Authenticator (el mismo de VOXON).'
                : 'Por seguridad Zero-Trust, confirma tu contraseña maestra.'
            }</span>
          </div>
          ${
            a2fOnly
              ? `
          <div class="core-field">
            <label for="stepUpOtpInput">Código A2F (Google Authenticator)</label>
            <span id="stepUpOtpHint" class="core-field-hint">Ingresa los 6 dígitos de tu autenticador de VOXON (o un código de respaldo).</span>
            <input id="stepUpOtpInput" name="otp" type="text" inputmode="numeric" class="core-otp-input" autocomplete="one-time-code" maxlength="12" required aria-describedby="stepUpOtpHint" placeholder="000000" />
          </div>`
              : `
          <div class="core-field">
            <label for="stepUpPassInput">Contraseña maestra</label>
            <input id="stepUpPassInput" name="password" type="password" required autocomplete="current-password" enterkeyhint="done" placeholder="••••••••••••" />
          </div>`
          }
          <div id="coreStepUpErr" class="core-alert core-alert--err" hidden role="alert"></div>
          <div class="core-actions-row" style="justify-content:flex-end">
            <button type="button" class="btn-ghost" id="coreStepUpCancelBtn">Cancelar</button>
            <button type="submit" class="btn-danger" id="coreStepUpSubmitBtn">${a2fOnly ? 'Autorizar con A2F' : 'Autorizar y Ejecutar'}</button>
          </div>
        </form>
      </div>
    `;

    dlg.onclose = () => {
      if (!settled) finishCancel();
    };
    dlg.querySelector('#coreStepUpCancelTop')?.addEventListener('click', finishCancel);
    dlg.querySelector('#coreStepUpCancelBtn')?.addEventListener('click', finishCancel);

    dlg.querySelector('#coreStepUpForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = dlg.querySelector('#coreStepUpErr');
      const subBtn = dlg.querySelector('#coreStepUpSubmitBtn');
      const passVal = dlg.querySelector('#stepUpPassInput')?.value || '';
      const otpVal = dlg.querySelector('#stepUpOtpInput')?.value.trim() || '';
      if (errEl) errEl.hidden = true;
      if (subBtn) {
        subBtn.disabled = true;
        subBtn.textContent = a2fOnly ? 'Verificando código A2F…' : 'Verificando contraseña…';
      }
      try {
        const res = await api('/auth/step-up', {
          method: 'POST',
          body: a2fOnly
            ? { totp_code: otpVal, action_label: actionLabel }
            : { password: passVal, action_label: actionLabel },
        });
        settled = true;
        dlg.close();
        resolve(res.step_up_token);
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message || 'Código A2F inválido.';
          errEl.hidden = false;
        }
        if (subBtn) {
          subBtn.disabled = false;
          subBtn.textContent = a2fOnly ? 'Autorizar con A2F' : 'Autorizar y Ejecutar';
        }
      }
    });

    if (!dlg.open) dlg.showModal();
    setTimeout(() => dlg.querySelector(a2fOnly ? '#stepUpOtpInput' : '#stepUpPassInput')?.focus(), 40);
  });
}

function openModal(title, bodyHtml, onBind) {
  const dlg = $('coreModalDlg');
  if (!dlg) return;
  dlg.innerHTML = `
    <div class="core-dlg-head">
      <h3 id="coreModalTitle">${esc(title)}</h3>
      <button type="button" class="action-pill" id="coreModalCloseBtn">Cerrar</button>
    </div>
    <div class="core-dlg-body" id="coreModalBody">${bodyHtml}</div>
  `;
  const closeBtn = $('coreModalCloseBtn');
  if (closeBtn) closeBtn.addEventListener('click', () => dlg.close());
  if (!dlg.open) dlg.showModal();
  if (typeof onBind === 'function') onBind($('coreModalBody'), dlg);
}

function closeModal() {
  const dlg = $('coreModalDlg');
  if (dlg && dlg.open) dlg.close();
}

function statusBadge(status) {
  const s = String(status || 'active').toLowerCase();
  if (['active', 'approved', 'completed', 'succeeded', 'processed', 'verified', 'live'].includes(s)) {
    return `<span class="led-badge led-badge--green"><i class="led led--green"></i>${esc(s)}</span>`;
  }
  if (['pending', 'pending_payment', 'muted', 'shadowbanned', 'paused', 'manual_review', 'contacted', 'new'].includes(s)) {
    return `<span class="led-badge led-badge--amber"><i class="led led--amber"></i>${esc(s)}</span>`;
  }
  if (['banned', 'suspended', 'rejected', 'error', 'failed', 'cancelled', 'expired', 'hidden'].includes(s)) {
    return `<span class="led-badge led-badge--red"><i class="led led--red"></i>${esc(s)}</span>`;
  }
  return `<span class="led-badge"><i class="led led--muted"></i>${esc(s)}</span>`;
}

function planBadge(sku) {
  const label = PLAN_LABELS[sku || ''] || sku || 'Free';
  if (!sku) return `<span class="led-badge"><i class="led led--muted"></i>Free</span>`;
  if (String(sku).includes('enterprise') || String(sku).includes('pro')) {
    return `<span class="led-badge led-badge--gold"><i class="led led--gold"></i>${esc(label)}</span>`;
  }
  return `<span class="led-badge led-badge--blue"><i class="led led--green"></i>${esc(label)}</span>`;
}

function meterClass(pct) {
  const n = Number(pct || 0);
  if (n >= 85) return 'core-meter-fill core-meter-fill--red';
  if (n >= 65) return 'core-meter-fill core-meter-fill--amber';
  return 'core-meter-fill';
}

/* ==================== AUTH, 2FA GATE & SSE TELEMETRY ==================== */

function setAuthGateStep(step, payload = {}) {
  const loginForm = $('coreLoginForm');
  const verifyForm = $('core2faVerifyForm');
  const enrollForm = $('core2faEnrollForm');
  const backupBox = $('core2faBackupBox');
  const backBtn = $('core2faBackBtn');
  const subtitle = $('coreAuthStepSubtitle');

  const isVerify = step === 'verify_2fa' || step === 'solo_a2f';
  if (loginForm) loginForm.hidden = step !== 'credentials';
  if (verifyForm) verifyForm.hidden = !isVerify;
  if (enrollForm) enrollForm.hidden = step !== 'enroll_2fa';
  if (backupBox) backupBox.hidden = step !== 'backup_codes';
  if (backBtn) backBtn.hidden = step === 'solo_a2f';

  if (step === 'credentials') {
    state.pending2faChallengeToken = '';
    state.pending2faSetupToken = '';
    if (subtitle) subtitle.textContent = 'SUPER-ADMIN · 2FA OBLIGATORIO';
  } else if (step === 'solo_a2f') {
    state.pending2faChallengeToken = '';
    if ($('core2faVerifyErr')) $('core2faVerifyErr').hidden = true;
    if (subtitle) subtitle.textContent = 'SUPER-ADMIN · CLAVE ÚNICA A2F (VOXON + CREDO OS)';
    if ($('core2faCode')) {
      $('core2faCode').value = '';
      $('core2faCode').focus();
    }
  } else if (step === 'verify_2fa') {
    state.pending2faChallengeToken = payload.challenge_token || '';
    if ($('core2faVerifyErr')) $('core2faVerifyErr').hidden = true;
    if (subtitle) {
      subtitle.textContent = payload.username
        ? `@${String(payload.username).toUpperCase()} · PASO 2/2: CÓDIGO 2FA`
        : 'PASO 2/2 · VERIFICACIÓN 2FA';
    }
    if ($('core2faCode')) {
      $('core2faCode').value = '';
      $('core2faCode').focus();
    }
  } else if (step === 'enroll_2fa') {
    state.pending2faSetupToken = payload.setup_token || '';
    if ($('core2faEnrollErr')) $('core2faEnrollErr').hidden = true;
    if (subtitle) {
      subtitle.textContent = payload.username
        ? `@${String(payload.username).toUpperCase()} · VINCULAR 2FA`
        : 'VINCULACIÓN OBLIGATORIA 2FA';
    }
    const qrHost = $('core2faQrHost');
    if (qrHost) {
      const svg = String(payload.qr_svg || '').trim();
      qrHost.innerHTML = svg.startsWith('<svg') ? svg : '';
    }
    if ($('core2faSecretText')) {
      $('core2faSecretText').textContent = payload.secret_base32 || '';
    }
    if ($('core2faEnrollCode')) {
      $('core2faEnrollCode').value = '';
      $('core2faEnrollCode').focus();
    }
  } else if (step === 'backup_codes') {
    const codes = Array.isArray(payload.backup_codes) ? payload.backup_codes : [];
    state.lastBackupCodes = codes;
    if (subtitle) subtitle.textContent = '8 CÓDIGOS DE EMERGENCIA · 1 SOLO USO';
    const grid = $('core2faBackupGrid');
    if (grid) {
      grid.innerHTML = codes.map((c) => `<div class="core-backup-code">${esc(c)}</div>`).join('');
    }
  }
}

function showLoginGate(msg = '') {
  stopSse();
  $('coreApp').hidden = true;
  if ($('coreInviteGate')) $('coreInviteGate').hidden = true;
  $('coreLoginGate').hidden = false;
  const useSoloA2f = state.soloA2f !== false;
  setAuthGateStep(useSoloA2f ? 'solo_a2f' : 'credentials');
  const errEl = useSoloA2f ? $('core2faVerifyErr') : $('coreLoginErr');
  if (errEl) {
    if (msg) {
      errEl.textContent = msg;
      errEl.hidden = false;
    } else {
      errEl.hidden = true;
    }
  }
}

function handleUnauthorized(customMsg = '') {
  state.token = '';
  state.admin = null;
  localStorage.removeItem(TOKEN_KEY);
  showLoginGate(customMsg || 'Tu sesión Super-Admin expiró. Vuelve a iniciar sesión con tu código 2FA.');
}

function showAppShell() {
  $('coreLoginGate').hidden = true;
  if ($('coreInviteGate')) $('coreInviteGate').hidden = true;
  $('coreApp').hidden = false;
  window.scrollTo(0, 0);
  const chip = $('coreAdminChip');
  if (chip && state.admin) {
    chip.innerHTML = `
      <strong>${esc(state.admin.full_name || state.admin.username)}</strong>
      <span class="mono">@${esc(state.admin.username)} · 2FA ACTIVO</span>
    `;
  }
  startSse();
  navigate(window.location.pathname || BASE_PATH, false);
}

function stopSse() {
  if (state.sse) {
    try { state.sse.close(); } catch {}
    state.sse = null;
  }
}

function startSse() {
  stopSse();
  if (!state.admin) return;
  const es = new EventSource('/api/admin/telemetry/stream', { withCredentials: true });
  state.sse = es;
  const led = $('coreSseLed');

  es.onopen = () => {
    if (led) {
      led.className = 'led led--green led--pulse';
    }
  };

  es.onmessage = (ev) => {
    try {
      const snap = JSON.parse(ev.data);
      state.snapshot = snap;
      applySnapshotToChrome(snap);
      applyLivePatchToViewport(snap);
    } catch {}
  };

  es.onerror = () => {
    if (led) {
      led.className = 'led led--amber';
    }
  };
}

function applySnapshotToChrome(snap) {
  if (!snap) return;
  const on = $('topOnlineCount');
  const ip = $('topIpCount');
  if (on) on.textContent = fmtNum(snap.online?.total || 0);
  if (ip) ip.textContent = fmtNum(snap.network?.unique_ips_now || 0);

  const reqs = Number(snap.inventory?.pending_requests || 0);
  const reps = Number(snap.inventory?.pending_reports || 0);
  const adAppr = Number(snap.inventory?.pending_ad_approvals || 0);
  const bReq = $('navBadgeReqs');
  const bRep = $('navBadgeReps');
  const bAd = $('navBadgeAdApprovals');
  if (bReq) {
    bReq.textContent = String(reqs);
    bReq.hidden = reqs <= 0;
  }
  if (bRep) {
    bRep.textContent = String(reps);
    bRep.hidden = reps <= 0;
  }
  if (bAd) {
    bAd.textContent = String(adAppr);
    bAd.hidden = adAppr <= 0;
  }
}

function applyLivePatchToViewport(snap) {
  const setTxt = (id, val) => {
    const el = $(id);
    if (el) el.textContent = val;
  };
  setTxt('liveOnlineTotal', fmtNum(snap.online?.total || 0));
  setTxt(
    'liveOnlineBreak',
    `${fmtNum(snap.online?.registered || 0)} reg · ${fmtNum(snap.online?.anonymous || 0)} anón`
  );
  setTxt('liveIpsNow', fmtNum(snap.network?.unique_ips_now || 0));
  setTxt(
    'liveIps24h',
    `24h: ${fmtNum(snap.inventory?.unique_ips_24h || 0)} · Total: ${fmtNum(snap.inventory?.total_unique_ips_all_time || 0)}`
  );
  setTxt('livePeak24h', fmtNum(snap.network?.peak_24h_online || 0));
  setTxt('livePeakIps', `Pico IPs 24h: ${fmtNum(snap.network?.peak_24h_ips || 0)}`);
  setTxt('liveStreamsNow', fmtNum(snap.inventory?.active_streams || 0));
  setTxt('liveListenersNow', `${fmtNum(snap.inventory?.live_listeners || 0)} oyentes activos`);
  setTxt('liveCpuPct', `${snap.health?.cpu_pct ?? 0}%`);
  setTxt('liveRamPct', `${snap.health?.ram_pct ?? 0}%`);
  setTxt('liveDbPing', `${snap.health?.db_ping_ms ?? 0} ms`);

  const sessionsTbody = $('liveSessionsTbody');
  if (sessionsTbody && Array.isArray(snap.sessions)) {
    const isNetwork = state.route === '/diosesmiguia/network';
    const list = isNetwork ? snap.sessions : snap.sessions.slice(0, 12);
    sessionsTbody.innerHTML = renderSessionRowsHtml(list);
  }
}

/* ==================== ROUTER & CHROME EVENTS ==================== */

function normalizeRoute(path) {
  let p = String(path || BASE_PATH).replace(/\/+$/, '');
  if (!p.startsWith(BASE_PATH)) p = BASE_PATH;
  return p;
}

function closeMobileDrawer() {
  $('coreSidebar')?.classList.remove('is-open');
  if ($('coreMobileScrim')) $('coreMobileScrim').hidden = true;
}

function navigate(path, push = true) {
  const clean = normalizeRoute(path);
  state.route = clean;
  if (push && window.location.pathname !== clean) {
    window.history.pushState({}, '', clean);
  }
  closeMobileDrawer();

  const userMatch = clean.match(/^\/diosesmiguia\/users\/(\d+)$/);
  const baseForNav = userMatch ? '/diosesmiguia/users' : clean;

  document.querySelectorAll('#coreNav .core-nav-item').forEach((a) => {
    a.classList.toggle('is-active', a.dataset.route === baseForNav);
  });

  const titleEl = $('corePageTitle');
  if (titleEl) {
    titleEl.textContent = userMatch
      ? `Expediente Usuario #${userMatch[1]}`
      : ROUTE_TITLES[clean] || 'Resumen Vivo';
  }

  renderCurrentView();
}

async function renderCurrentView() {
  const vp = $('coreViewport');
  if (!vp) return;
  vp.innerHTML = `<div class="core-panel"><p class="mono" style="color:var(--c-muted);margin:0">Cargando telemetría y registros en tiempo real…</p></div>`;

  try {
    const userMatch = state.route.match(/^\/diosesmiguia\/users\/(\d+)$/);
    if (userMatch) {
      state.dossierUserId = Number(userMatch[1]);
      await renderUserDossierView(vp, state.dossierUserId);
      return;
    }

    switch (state.route) {
      case '/diosesmiguia':
        await renderOverviewView(vp);
        break;
      case '/diosesmiguia/network':
        await renderNetworkView(vp);
        break;
      case '/diosesmiguia/security':
        await renderSecurityView(vp);
        break;
      case '/diosesmiguia/system-health':
        await renderSystemHealthView(vp);
        break;
      case '/diosesmiguia/ad-approvals':
        await renderAdApprovalsView(vp);
        break;
      case '/diosesmiguia/splash-ads':
        await renderSplashAdsView(vp);
        break;
      case '/diosesmiguia/ads':
        await renderAdsView(vp);
        break;
      case '/diosesmiguia/users':
        await renderUsersView(vp);
        break;
      case '/diosesmiguia/content':
        await renderContentView(vp);
        break;
      case '/diosesmiguia/live':
        await renderLiveView(vp);
        break;
      case '/diosesmiguia/moderation':
        await renderModerationView(vp);
        break;
      case '/diosesmiguia/finance':
        await renderFinanceView(vp);
        break;
      case '/diosesmiguia/invoices':
        await renderInvoicesView(vp);
        break;
      case '/diosesmiguia/mail':
        await renderMailView(vp);
        break;
      case '/diosesmiguia/broadcast':
        await renderBroadcastView(vp);
        break;
      case '/diosesmiguia/settings':
        await renderSettingsView(vp);
        break;
      case '/diosesmiguia/audit':
        await renderAuditView(vp);
        break;
      default:
        await renderOverviewView(vp);
        break;
    }
  } catch (err) {
    vp.innerHTML = `
      <div class="core-panel">
        <div class="core-alert core-alert--err">Error cargando vista: ${esc(err.message)}</div>
        <div><button type="button" class="btn-ghost" id="retryViewBtn">Reintentar</button></div>
      </div>
    `;
    $('retryViewBtn')?.addEventListener('click', () => renderCurrentView());
  }
}

/* ==================== GLOBAL COMMAND PALETTE (CTRL+K / CMD+K) ==================== */

let cmdDebounce = null;
function openCmdPalette() {
  const dlg = $('cmdPaletteDlg');
  const inp = $('cmdPaletteInput');
  if (!dlg || !inp) return;
  if (!dlg.open) dlg.showModal();
  inp.value = '';
  $('cmdPaletteResults').innerHTML =
    `<div class="core-cmd-empty">Escribe al menos 2 caracteres para buscar usuarios, sesiones IP activas, publicaciones, campañas o anuncios.</div>`;
  setTimeout(() => inp.focus(), 20);
}

async function runCmdSearch(q) {
  const box = $('cmdPaletteResults');
  if (!box) return;
  if (q.trim().length < 2) {
    box.innerHTML = `<div class="core-cmd-empty">Escribe al menos 2 caracteres…</div>`;
    return;
  }
  box.innerHTML = `<div class="core-cmd-empty mono">Buscando "${esc(q)}"…</div>`;
  try {
    const res = await api(`/search?q=${encodeURIComponent(q.trim())}`);
    let html = '';

    if (res.users?.length) {
      html += `<div class="core-cmd-group">Usuarios (${res.users.length})</div>`;
      html += res.users
        .map(
          (u) => `
        <button type="button" class="core-cmd-item" data-cmd="user" data-id="${u.id}">
          <span><strong>${esc(u.full_name)}</strong> <span class="mono" style="color:var(--c-muted)">@${esc(u.username)} · ${esc(u.email)}</span></span>
          ${planBadge(u.active_plan_sku)}
        </button>`
        )
        .join('');
    }
    if (res.sessions?.length) {
      html += `<div class="core-cmd-group">Sesiones IP en Vivo (${res.sessions.length})</div>`;
      html += res.sessions
        .map(
          (s) => `
        <button type="button" class="core-cmd-item" data-cmd="ip" data-ip="${esc(s.ip)}">
          <span class="mono"><strong>${esc(s.ip)}</strong> · ${esc(s.username ? `@${s.username}` : 'Visitante anónimo')}</span>
          <span class="mono" style="color:var(--c-muted)">${esc(s.route || '/')}</span>
        </button>`
        )
        .join('');
    }
    if (res.campaigns?.length) {
      html += `<div class="core-cmd-group">Campañas Studio (${res.campaigns.length})</div>`;
      html += res.campaigns
        .map(
          (c) => `
        <button type="button" class="core-cmd-item" data-cmd="campaign" data-id="${c.id}">
          <span><strong>#${c.id} ${esc(c.title || '(Sin título)')}</strong></span>
          ${statusBadge(c.status)}
        </button>`
        )
        .join('');
    }
    if (res.ads?.length) {
      html += `<div class="core-cmd-group">Anuncios Plataforma (${res.ads.length})</div>`;
      html += res.ads
        .map(
          (a) => `
        <button type="button" class="core-cmd-item" data-cmd="ad" data-id="${a.id}">
          <span><strong>#${a.id} ${esc(a.title)}</strong> <span class="mono" style="color:var(--c-muted)">${esc(a.format)}</span></span>
          ${statusBadge(a.is_active ? 'active' : 'paused')}
        </button>`
        )
        .join('');
    }
    if (res.posts?.length) {
      html += `<div class="core-cmd-group">Publicaciones (${res.posts.length})</div>`;
      html += res.posts
        .map(
          (p) => `
        <button type="button" class="core-cmd-item" data-cmd="post" data-q="${esc(p.title || '')}">
          <span><strong>#${p.id} ${esc(p.title || '(Sin título)')}</strong></span>
          <span class="mono" style="color:var(--c-muted)">${esc(p.media_kind || 'post')}</span>
        </button>`
        )
        .join('');
    }

    if (!html) {
      html = `<div class="core-cmd-empty">Sin resultados para "${esc(q)}".</div>`;
    }
    box.innerHTML = html;
  } catch (err) {
    box.innerHTML = `<div class="core-cmd-empty" style="color:var(--c-red)">${esc(err.message)}</div>`;
  }
}

/* ==================== SHARED SESSION TABLE RENDERER & ACTIONS ==================== */

function renderSessionRowsHtml(sessions) {
  if (!sessions || !sessions.length) {
    return `<tr><td colspan="8" style="text-align:center;color:var(--c-muted);padding:20px">Sin sesiones activas en la ventana actual.</td></tr>`;
  }
  return sessions
    .map((s) => {
      const userCell = s.user_id
        ? `<a href="/diosesmiguia/users/${s.user_id}" data-route="/diosesmiguia/users/${s.user_id}" style="color:var(--c-blue-hi);font-weight:600;text-decoration:none">@${esc(s.username || `uid_${s.user_id}`)}</a><div style="font-size:11px;color:var(--c-muted)">${esc(s.full_name || '')}</div>`
        : `<span style="color:var(--c-muted)">Anónimo</span>`;
      return `
      <tr>
        <th scope="row" class="mono">${esc(s.ip)}</th>
        <td data-label="Geo" class="mono">${esc([s.country, s.city].filter(Boolean).join(' · ') || '—')}</td>
        <td data-label="Cuenta">${userCell}</td>
        <td data-label="Equipo"><span class="mono">${esc(s.device || 'web')} · ${esc(s.os || '—')}</span></td>
        <td data-label="Ruta" class="mono">${esc(s.route || '/')}</td>
        <td data-label="RPM / Lat" class="mono">${fmtNum(s.rpm)} rpm · ${fmtNum(s.avg_latency_ms)}ms</td>
        <td data-label="Conectado" class="mono">${fmtDuration(s.connected_sec)}</td>
        <td data-label="Acciones">
          <div class="core-table-actions">
            <button type="button" class="action-pill" data-ip-history="${esc(s.ip)}">Historial</button>
            <button type="button" class="action-pill action-pill--danger" data-force-logout-ip="${esc(s.ip)}" data-force-logout-uid="${s.user_id || ''}">Expulsar</button>
            <button type="button" class="action-pill action-pill--danger" data-quick-ban-ip="${esc(s.ip)}">Ban IP</button>
          </div>
        </td>
      </tr>`;
    })
    .join('');
}

async function openIpHistoryModal(ip) {
  openModal(`Historial Forense IP · ${ip}`, `<p class="mono" style="color:var(--c-muted)">Consultando registros…</p>`);
  try {
    const data = await api(`/network/ip/${encodeURIComponent(ip)}/history`);
    const accountsHtml = data.accounts?.length
      ? data.accounts
          .map(
            (a) =>
              `<a href="/diosesmiguia/users/${a.id}" data-route="/diosesmiguia/users/${a.id}" class="action-pill action-pill--primary">@${esc(a.username)} (${esc(a.full_name)})</a>`
          )
          .join(' ')
      : `<span style="color:var(--c-muted)">Sin cuentas registradas asociadas.</span>`;

    const histRows = data.history?.length
      ? data.history
          .map(
            (h) => `
          <tr>
            <th scope="row" class="mono">${esc(fmtDate(h.last_seen_at))}</th>
            <td data-label="Usuario">${h.username ? `@${esc(h.username)}` : 'Anónimo'}</td>
            <td data-label="Geo" class="mono">${esc([h.country_code, h.city].filter(Boolean).join(' · ') || '—')}</td>
            <td data-label="Equipo" class="mono">${esc(h.device_type || 'web')}</td>
            <td data-label="Hits" class="mono">${fmtNum(h.hits_count)}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted)">Sin historial persistido todavía.</td></tr>`;

    openModal(
      `Historial Forense IP · ${ip}`,
      `
      <div>
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--c-muted);margin-bottom:6px">Cuentas detectadas en esta IP</div>
        <div class="core-actions-row">${accountsHtml}</div>
      </div>
      <div class="core-table-wrap">
        <table class="core-table">
          <thead><tr><th>Última vez</th><th>Cuenta</th><th>Geo</th><th>Equipo</th><th>Hits</th></tr></thead>
          <tbody>${histRows}</tbody>
        </table>
      </div>
      <div class="core-actions-row" style="justify-content:flex-end">
        <button type="button" class="btn-danger" id="modalBanIpBtn">Bloquear IP ${esc(ip)}</button>
      </div>
    `,
      (body) => {
        body.querySelectorAll('a[data-route]').forEach((a) =>
          a.addEventListener('click', (e) => {
            e.preventDefault();
            closeModal();
            navigate(a.dataset.route);
          })
        );
        body.querySelector('#modalBanIpBtn')?.addEventListener('click', () => {
          openBanIpModal(ip);
        });
      }
    );
  } catch (err) {
    toast(err.message, 'err');
  }
}

function openBanIpModal(prefillIp = '') {
  openModal(
    'Bloquear IP o Rango CIDR en Firewall',
    `
    <form id="banIpForm" class="core-form">
      <div class="core-field">
        <label for="banIpInput">Dirección IP o CIDR</label>
        <input id="banIpInput" name="ip_or_cidr" required value="${esc(prefillIp)}" placeholder="Ej. 190.166.12.45 o 45.33.0.0/16" class="mono" />
      </div>
      <div class="core-field">
        <label for="banIpReason">Motivo del bloqueo</label>
        <input id="banIpReason" name="reason" required placeholder="Ataque automatizado, spam, evasión de baneo…" />
      </div>
      <div class="core-field">
        <label for="banIpHours">Duración en horas (vacío = Permanente)</label>
        <input id="banIpHours" name="hours" type="number" min="1" placeholder="Permanente" class="mono" />
      </div>
      <div class="core-actions-row" style="justify-content:flex-end">
        <button type="submit" class="btn-danger">Aplicar Bloqueo Inmediato</button>
      </div>
    </form>
  `,
    (body) => {
      body.querySelector('#banIpForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        try {
          await api('/network/ip-bans', {
            method: 'POST',
            body: {
              ip_or_cidr: fd.get('ip_or_cidr'),
              reason: fd.get('reason'),
              hours: fd.get('hours') ? Number(fd.get('hours')) : null,
            },
          });
          toast('IP bloqueada y sesiones expulsadas', 'ok');
          closeModal();
          if (state.route === '/diosesmiguia/network') renderCurrentView();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    }
  );
}

/* ==================== MODULE 1: OVERVIEW, NETWORK, SYSTEM HEALTH ==================== */

async function renderOverviewView(vp) {
  const snap = await api('/telemetry/snapshot');
  state.snapshot = snap;
  applySnapshotToChrome(snap);

  const on = snap.online || {};
  const net = snap.network || {};
  const inv = snap.inventory || {};
  const h = snap.health || {};
  const dev = on.by_device || {};

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Centro de Mando en Vivo</h2>
        <p>Telemetría real de usuarios conectados, IPs activas, inventario global e infraestructura cada 3 segundos.</p>
      </div>
      <div class="core-actions-row">
        <a href="/diosesmiguia/ad-approvals" data-route="/diosesmiguia/ad-approvals" class="btn-gold">Aprobar Publicidad${inv.pending_ad_approvals ? ` (${fmtNum(inv.pending_ad_approvals)})` : ''}</a>
        <a href="/diosesmiguia/ads" data-route="/diosesmiguia/ads" class="btn-ghost">Publicidad Global</a>
        <a href="/diosesmiguia/users" data-route="/diosesmiguia/users" class="btn-primary">Usuarios God Mode</a>
        <a href="/diosesmiguia/settings" data-route="/diosesmiguia/settings" class="btn-danger">Kill Switches</a>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Usuarios Online</span><i class="led led--green led--pulse"></i></div>
        <div class="core-kpi-val mono" id="liveOnlineTotal">${fmtNum(on.total)}</div>
        <div class="core-kpi-sub mono" id="liveOnlineBreak">${fmtNum(on.registered)} reg · ${fmtNum(on.anonymous)} anón</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>IPs Únicas Ahora</span><i class="led led--green"></i></div>
        <div class="core-kpi-val mono" id="liveIpsNow">${fmtNum(net.unique_ips_now)}</div>
        <div class="core-kpi-sub mono" id="liveIps24h">24h: ${fmtNum(inv.unique_ips_24h)} · Total: ${fmtNum(inv.total_unique_ips_all_time)}</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Pico 24 Horas</span><i class="led led--gold"></i></div>
        <div class="core-kpi-val mono" id="livePeak24h">${fmtNum(net.peak_24h_online)}</div>
        <div class="core-kpi-sub mono" id="livePeakIps">Pico IPs 24h: ${fmtNum(net.peak_24h_ips)}</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>En Vivo / Radio</span><i class="led led--red led--pulse"></i></div>
        <div class="core-kpi-val mono" id="liveStreamsNow">${fmtNum(inv.active_streams)}</div>
        <div class="core-kpi-sub mono" id="liveListenersNow">${fmtNum(inv.live_listeners)} oyentes activos</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Dispositivos Activos</span></div>
        <div class="core-kpi-val mono">${fmtNum(dev.web)}W / ${fmtNum(dev.android)}A / ${fmtNum(dev.ios)}i</div>
        <div class="core-kpi-sub">Web · Android · iOS</div>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Padrón Total Usuarios</span></div>
        <div class="core-kpi-val mono">${fmtNum(inv.total_users)}</div>
        <div class="core-kpi-sub mono">+${fmtNum(inv.new_users_24h)} en últimas 24h</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Publicaciones &amp; Media</span></div>
        <div class="core-kpi-val mono">${fmtNum(inv.total_posts)}</div>
        <div class="core-kpi-sub mono">${fmtNum(inv.total_videos)} videos · ${fmtNum(inv.total_photos)} fotos · ${fmtNum(inv.total_prayers)} oraciones</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Storage 4 TB Edge</span></div>
        <div class="core-kpi-val mono">${esc(inv.storage_gb ?? '0.00')} GB</div>
        <div class="core-kpi-sub mono">${fmtNum(inv.media_objects)} objetos multimedia</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Colas Pendientes</span><i class="led ${inv.pending_requests || inv.pending_ad_approvals || inv.pending_reports ? 'led--amber' : 'led--green'}"></i></div>
        <div class="core-kpi-val mono">${fmtNum(inv.pending_requests)} / ${fmtNum(inv.pending_ad_approvals || 0)} / ${fmtNum(inv.pending_reports)}</div>
        <div class="core-kpi-sub">Cédulas / Publicidad / Reportes</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Salud VPS &amp; PG</span><i class="led led--green"></i></div>
        <div class="core-kpi-val mono"><span id="liveCpuPct">${h.cpu_pct ?? 0}%</span> · <span id="liveRamPct">${h.ram_pct ?? 0}%</span></div>
        <div class="core-kpi-sub mono">CPU · RAM · PG <span id="liveDbPing">${h.db_ping_ms ?? 0} ms</span></div>
      </div>
    </div>

    <div class="core-panel">
      <div class="core-panel-head">
        <div>
          <h3 class="core-panel-title">Sesiones e IPs Conectadas en Tiempo Real</h3>
          <p class="core-panel-sub">Top 12 conexiones activas. Haz clic en cualquier IP para historial o bloqueo instantáneo.</p>
        </div>
        <div class="core-actions-row">
          <a href="/diosesmiguia/network" data-route="/diosesmiguia/network" class="btn-ghost">Ver consola de red completa →</a>
        </div>
      </div>
      <div class="core-table-wrap">
        <table class="core-table">
          <thead>
            <tr>
              <th>IP</th><th>Geo</th><th>Cuenta</th><th>Equipo</th><th>Ruta</th><th>RPM / Latencia</th><th>Tiempo</th><th>Acciones</th>
            </tr>
          </thead>
          <tbody id="liveSessionsTbody">${renderSessionRowsHtml((snap.sessions || []).slice(0, 12))}</tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderNetworkView(vp) {
  const data = await api('/network/sessions');
  const tab = state.activeTabs.network || 'sessions';

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Tráfico en Vivo, IPs &amp; Firewall</h2>
        <p>Monitoreo por IP en tiempo real, historial histórico de visitantes y bloqueo inmediato por IP o CIDR.</p>
      </div>
      <div class="core-actions-row">
        <button type="button" class="btn-danger" id="netNewBanBtn">+ Bloquear IP / CIDR</button>
        <button type="button" class="btn-ghost" id="netRefreshBtn">Actualizar</button>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Sesiones Activas</span><i class="led led--green led--pulse"></i></div>
        <div class="core-kpi-val mono" id="liveOnlineTotal">${fmtNum(data.online?.total)}</div>
        <div class="core-kpi-sub mono" id="liveOnlineBreak">${fmtNum(data.online?.registered)} reg · ${fmtNum(data.online?.anonymous)} anón</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>IPs Únicas Ahora</span></div>
        <div class="core-kpi-val mono" id="liveIpsNow">${fmtNum(data.network?.unique_ips_now)}</div>
        <div class="core-kpi-sub mono">24h: ${fmtNum(data.inventory?.unique_ips_24h)}</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>IPs Históricas Únicas</span></div>
        <div class="core-kpi-val mono">${fmtNum(data.inventory?.total_unique_ips_all_time)}</div>
        <div class="core-kpi-sub">Visitantes registrados en PostgreSQL</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Escudo WAF / Firewall</span><i class="led led--red"></i></div>
        <div class="core-kpi-val mono">${fmtNum((data.ip_bans || []).length)}</div>
        <div class="core-kpi-sub mono">${fmtNum((data.waf_events || []).length)} ataques interceptados</div>
      </div>
    </div>

    <div class="core-panel">
      <div class="core-tabs">
        <button type="button" class="core-tab ${tab === 'sessions' ? 'is-active' : ''}" data-net-tab="sessions">Sesiones Activas (${(data.sessions || []).length})</button>
        <button type="button" class="core-tab ${tab === 'waf' ? 'is-active' : ''}" data-net-tab="waf">Escudo WAF / Amenazas (${(data.waf_events || []).length})</button>
        <button type="button" class="core-tab ${tab === 'bans' ? 'is-active' : ''}" data-net-tab="bans">Firewall / IPs Bloqueadas (${(data.ip_bans || []).length})</button>
        <button type="button" class="core-tab ${tab === 'history' ? 'is-active' : ''}" data-net-tab="history">Historial de IPs (${(data.ip_history || []).length})</button>
      </div>

      ${
        tab === 'sessions'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>IP</th><th>Geo</th><th>Cuenta</th><th>Equipo</th><th>Ruta</th><th>RPM / Latencia</th><th>Tiempo</th><th>Acciones</th></tr></thead>
            <tbody id="liveSessionsTbody">${renderSessionRowsHtml(data.sessions || [])}</tbody>
          </table>
        </div>`
          : tab === 'waf'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>IP Atacante</th><th>Geo</th><th>Regla WAF</th><th>Ruta Bloqueada</th><th>User-Agent</th><th>Estado</th></tr></thead>
            <tbody>
              ${
                (data.waf_events || []).length
                  ? data.waf_events
                      .map(
                        (w) => `
                  <tr>
                    <td data-label="Fecha" class="mono">${esc(fmtDate(w.last_seen_at || w.created_at))}</td>
                    <th scope="row" class="mono">${esc(w.ip_address)}</th>
                    <td data-label="Geo" class="mono">${esc(w.country_code || '—')}</td>
                    <td data-label="Regla"><span class="led-badge led-badge--red"><i class="led led--red"></i>${esc(w.rule_code)}</span></td>
                    <td data-label="Ruta" class="mono">${esc(w.request_path || '/')}</td>
                    <td data-label="UA" class="mono" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(w.user_agent || '')}">${esc(w.user_agent || '—')}</td>
                    <td data-label="Estado"><span class="led-badge led-badge--green"><i class="led led--green"></i>403 + BANEADO</span></td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="7" style="text-align:center;color:var(--c-muted);padding:20px">Escudo WAF activo (403 + Auto-Ban). Sin nuevos intentos de intrusión registrados.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'history'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>IP</th><th>Geo</th><th>Equipo</th><th>Cuentas</th><th>Hits</th><th>Primera vez</th><th>Última vez</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (data.ip_history || []).length
                  ? data.ip_history
                      .map(
                        (h) => `
                  <tr>
                    <th scope="row" class="mono">${esc(h.ip_address)}</th>
                    <td data-label="Geo" class="mono">${esc([h.country_code, h.city].filter(Boolean).join(' · ') || '—')}</td>
                    <td data-label="Equipo" class="mono">${esc(h.device_type || 'web')}</td>
                    <td data-label="Cuentas" class="mono">${fmtNum(h.linked_accounts)}</td>
                    <td data-label="Hits" class="mono">${fmtNum(h.total_hits)}</td>
                    <td data-label="Primera vez" class="mono">${esc(fmtDate(h.first_seen_at))}</td>
                    <td data-label="Última vez" class="mono">${esc(fmtDate(h.last_seen_at))}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill" data-ip-history="${esc(h.ip_address)}">Detalle</button>
                        <button type="button" class="action-pill action-pill--danger" data-quick-ban-ip="${esc(h.ip_address)}">Ban IP</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="8" style="text-align:center;color:var(--c-muted);padding:20px">Sin historial todavía.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'whop_webhooks'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>Evento Whop</th><th>Event ID</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (whopWhRes.events || []).length
                  ? whopWhRes.events
                      .map(
                        (w) => `
                  <tr>
                    <th scope="row" class="mono">${esc(fmtDate(w.created_at))}</th>
                    <td data-label="Tipo" class="mono">${esc(w.event_type)}</td>
                    <td data-label="Event ID" class="mono">${esc(w.whop_event_id || `#${w.id}`)}</td>
                    <td data-label="Estado">${statusBadge(w.status)} ${w.error_message ? `<div style="font-size:11px;color:var(--c-red)">${esc(w.error_message)}</div>` : ''}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill" data-whop-view="${w.id}">Ver JSON</button>
                        <button type="button" class="action-pill action-pill--gold" data-whop-replay="${w.id}">Reprocesar</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Aún no se han recibido webhooks de Whop. URL: <code>https://credoapp.tech/api/webhooks/whop</code></td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>IP / CIDR</th><th>Motivo</th><th>Expira</th><th>Bloqueado por</th><th>Fecha</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (data.ip_bans || []).length
                  ? data.ip_bans
                      .map(
                        (b) => `
                  <tr>
                    <th scope="row" class="mono">${esc(b.ip_or_cidr)}</th>
                    <td data-label="Motivo">${esc(b.reason || '—')}</td>
                    <td data-label="Expira" class="mono">${b.expires_at ? esc(fmtDate(b.expires_at)) : 'Permanente'}</td>
                    <td data-label="Admin" class="mono">${esc(b.banned_by_name ? `@${b.banned_by_name}` : 'Super-Admin')}</td>
                    <td data-label="Fecha" class="mono">${esc(fmtDate(b.created_at))}</td>
                    <td data-label="Acciones">
                      <button type="button" class="action-pill action-pill--green" data-unban-ip-id="${b.id}">Desbloquear</button>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:20px">No hay IPs bloqueadas actualmente.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
      }
    </div>
  `;

  $('netNewBanBtn')?.addEventListener('click', () => openBanIpModal(''));
  $('netRefreshBtn')?.addEventListener('click', () => renderNetworkView(vp));
  vp.querySelectorAll('[data-net-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.activeTabs.network = btn.dataset.netTab;
      renderNetworkView(vp);
    })
  );
  vp.querySelectorAll('[data-unban-ip-id]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      try {
        await api(`/network/ip-bans/${btn.dataset.unbanIpId}`, { method: 'DELETE' });
        toast('Bloqueo de IP eliminado', 'ok');
        renderNetworkView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

async function renderSecurityView(vp) {
  const data = await api('/security/posture');
  const waf = data.waf || {};
  const layers = data.layers || [];
  const admins = data.super_admins || [];
  const invites = data.invites || [];

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Centro de Ciberseguridad 360° (Defense-in-Depth)</h2>
        <p>Estado en vivo del blindaje multicapa: Servidor VPS, Origin Cloaking Cloudflare, Escudo WAF + Honeypot, Bóveda Cédula, Núcleo F# 8 y Gobierno Nivel 0.</p>
      </div>
      <div class="core-actions-row">
        <button type="button" class="btn-gold" id="secNewInviteBtn">+ Enlace Registro 1 Solo Uso</button>
        <button type="button" class="btn-danger" id="secQuickBanBtn">+ Bloquear IP / CIDR</button>
        <button type="button" class="btn-ghost" id="secRefreshBtn">Auditar Ahora</button>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Índice de Blindaje</span><i class="led led--green led--pulse"></i></div>
        <div class="core-kpi-val mono">${fmtNum(data.score || 100)} / 100</div>
        <div class="core-kpi-sub">6 capas activas verificadas</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Ataques WAF Interceptados</span><i class="led led--red"></i></div>
        <div class="core-kpi-val mono">${fmtNum(waf.total_waf_events_db || 0)}</div>
        <div class="core-kpi-sub mono">Sesión actual: ${fmtNum(waf.blocked_since_boot || 0)} bloqueos 403</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>IPs / Subredes en Firewall</span></div>
        <div class="core-kpi-val mono">${fmtNum(waf.active_ip_bans || 0)}</div>
        <div class="core-kpi-sub mono">Origin bypass: ${fmtNum(waf.origin_bypass_blocked_since_boot || 0)} bloqueados</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Cuentas Nivel 0 (Super-Admin)</span><i class="led led--gold"></i></div>
        <div class="core-kpi-val mono">${fmtNum(admins.length)}</div>
        <div class="core-kpi-sub">Acceso restringido a Credo OS</div>
      </div>
    </div>

    <div class="core-grid-2" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:14px">
      ${layers
        .map(
          (ly) => `
        <div class="core-panel" style="margin:0;display:flex;flex-direction:column;gap:10px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <strong style="font-size:13.5px">${esc(ly.name)}</strong>
            ${statusBadge(ly.status === 'active' ? 'active' : 'pending')}
          </div>
          <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;color:var(--c-ink-2);font-size:12.5px;line-height:1.45">
            ${(ly.controls || []).map((c) => `<li>${esc(c)}</li>`).join('')}
          </ul>
        </div>`
        )
        .join('')}
    </div>

    <div class="core-panel">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:10px">
        <div>
          <h3 style="margin:0;font-size:14px">Inventario de Cuentas Nivel 0 &amp; Gestión de Mi Llave 2FA</h3>
          <span style="font-size:11.5px;color:var(--c-muted)">Cada acción de alto impacto exige únicamente tu código A2F unificado (el mismo de VOXON Panel).</span>
        </div>
        <div class="core-actions-row">
          <button type="button" class="action-pill" id="secRegenBackupBtn">Regenerar 8 Códigos de Emergencia</button>
          <button type="button" class="action-pill action-pill--danger" id="secRotateDeviceBtn">Cambiar Teléfono / App 2FA</button>
        </div>
      </div>
      <div class="core-table-wrap">
        <table class="core-table">
          <thead><tr><th>ID</th><th>Usuario</th><th>Nombre</th><th>Correo</th><th>Estado 2FA</th><th>Privilegio</th><th>Última IP</th><th>Última Actividad</th></tr></thead>
          <tbody>
            ${admins
              .map(
                (a) => `
              <tr>
                <td class="mono">#${a.id}</td>
                <th scope="row" class="mono">@${esc(a.username)}</th>
                <td>${esc(a.full_name || '—')}</td>
                <td class="mono">${esc(a.email || '—')}</td>
                <td>${
                  a.totp_enabled
                    ? `<span class="led-badge led-badge--green"><i class="led led--green"></i>2FA ACTIVO</span>`
                    : `<span class="led-badge led-badge--amber"><i class="led led--amber"></i>AL ENTRAR</span>`
                }</td>
                <td><span class="led-badge led-badge--gold"><i class="led led--gold"></i>${a.is_cto ? 'CTO · SUPER_ADMIN' : a.is_ceo ? 'DA · SUPER_ADMIN' : 'SUPER_ADMIN'}</span></td>
                <td class="mono">${esc(a.last_ip || '—')}</td>
                <td class="mono">${esc(fmtDate(a.last_seen_at))}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="core-panel">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px">
        <h3 style="margin:0;font-size:14px">Historial de Enlaces Criptográficos de Un Solo Uso</h3>
      </div>
      <div class="core-table-wrap">
        <table class="core-table">
          <thead><tr><th>ID</th><th>Etiqueta</th><th>Estado</th><th>Usado por</th><th>IP de Uso</th><th>Expira</th></tr></thead>
          <tbody>
            ${
              invites.length
                ? invites
                    .map((iv) => {
                      const expired = !iv.used_at && new Date(iv.expires_at).getTime() <= Date.now();
                      const st = iv.used_at ? 'completed' : expired ? 'expired' : 'pending';
                      const stTxt = iv.used_at ? 'CONSUMIDO' : expired ? 'EXPIRADO' : 'DISPONIBLE';
                      return `
                <tr>
                  <td class="mono">#${iv.id}</td>
                  <th scope="row">${esc(iv.label || 'Invitación Super-Admin')}</th>
                  <td><span class="led-badge ${st === 'completed' ? 'led-badge--green' : st === 'expired' ? 'led-badge--red' : 'led-badge--amber'}">${stTxt}</span></td>
                  <td class="mono">${iv.used_by_username ? `@${esc(iv.used_by_username)}` : '—'}</td>
                  <td class="mono">${esc(iv.used_ip || '—')}</td>
                  <td class="mono">${esc(fmtDate(iv.expires_at))}</td>
                </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:18px">Sin enlaces registrados.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  $('secRefreshBtn')?.addEventListener('click', () => renderSecurityView(vp));
  $('secQuickBanBtn')?.addEventListener('click', () => openBanIpModal(''));

  $('secRegenBackupBtn')?.addEventListener('click', async () => {
    try {
      const res = await api('/auth/2fa/rotate', {
        method: 'POST',
        body: { mode: 'backup_codes' },
      });
      const codes = res.backup_codes || [];
      openModal(
        'Nuevos 8 Códigos de Emergencia 2FA (Un Solo Uso)',
        `
        <div style="display:flex;flex-direction:column;gap:12px">
          <div class="core-alert" style="border-color:rgba(16,185,129,0.45);color:#6EE7B7;font-size:12px">
            Los códigos anteriores fueron invalidados. Guarda estos <strong>8 códigos nuevos</strong> en un lugar seguro.
          </div>
          <div class="core-backup-grid mono">
            ${codes.map((c) => `<div class="core-backup-code">${esc(c)}</div>`).join('')}
          </div>
          <button type="button" class="btn-gold btn-block" id="modalCopyBackupBtn">Copiar códigos al portapapeles</button>
        </div>
        `,
        (body) => {
          body.querySelector('#modalCopyBackupBtn')?.addEventListener('click', async () => {
            await navigator.clipboard.writeText(codes.join('\n')).catch(() => {});
            toast('Códigos de emergencia copiados', 'ok');
          });
        }
      );
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('secRotateDeviceBtn')?.addEventListener('click', async () => {
    if (state.admin?.is_cto) {
      toast('Tu llave A2F está unificada con VOXON Panel. Para cambiar de teléfono, usa Seguridad → Cambiar teléfono A2F en VOXON Panel (se sincroniza automáticamente).', 'info');
      return;
    }
    try {
      const res = await api('/auth/2fa/rotate', {
        method: 'POST',
        body: { mode: 'new_device' },
      });
      stopSse();
      state.admin = null;
      $('coreApp').hidden = true;
      $('coreLoginGate').hidden = false;
      setAuthGateStep('enroll_2fa', res);
      toast('Escanea el nuevo código QR para vincular tu nuevo autenticador.', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('secNewInviteBtn')?.addEventListener('click', () => {
    openModal(
      'Generar Enlace Criptográfico de Un Solo Uso (Super-Admin)',
      `
      <form id="newInviteModalForm" class="core-form">
        <div class="core-field">
          <label>Etiqueta / Destinatario</label>
          <input name="label" required value="Acceso Único Super-Admin Credo OS" />
        </div>
        <div class="core-field">
          <label>Vigencia máxima (minutos)</label>
          <input name="ttl_minutes" type="number" min="5" max="1440" value="60" class="mono" />
        </div>
        <div id="invGenResult" hidden style="display:flex;flex-direction:column;gap:8px">
          <label style="font-size:11px;color:var(--c-muted)">COPIA ESTE ENLACE (SOLO SE MUESTRA UNA VEZ):</label>
          <input id="invGenUrlInput" readonly class="mono" style="background:#000;border-color:var(--c-gold)" />
          <button type="button" class="btn-gold btn-block" id="invCopyBtn">Copiar enlace al portapapeles</button>
        </div>
        <div class="core-actions-row" style="justify-content:flex-end" id="invGenSubmitRow">
          <button type="submit" class="btn-primary">Generar Enlace Único</button>
        </div>
      </form>
      `,
      (body) => {
        body.querySelector('#newInviteModalForm')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          try {
            const res = await api('/auth/invites', {
              method: 'POST',
              body: {
                label: fd.get('label'),
                ttl_minutes: Number(fd.get('ttl_minutes') || 60),
              },
            });
            const urlInp = body.querySelector('#invGenUrlInput');
            const resBox = body.querySelector('#invGenResult');
            const subRow = body.querySelector('#invGenSubmitRow');
            if (urlInp && resBox) {
              urlInp.value = res.invite_url;
              resBox.hidden = false;
              if (subRow) subRow.hidden = true;
              body.querySelector('#invCopyBtn')?.addEventListener('click', async () => {
                await navigator.clipboard.writeText(res.invite_url).catch(() => {});
                toast('Enlace copiado al portapapeles', 'ok');
              });
            }
            renderSecurityView(vp);
          } catch (err) {
            toast(err.message, 'err');
          }
        });
      }
    );
  });
}

async function renderSystemHealthView(vp) {
  const [data, errRes] = await Promise.all([
    api('/system-health'),
    api('/telemetry/client-errors').catch(() => ({ errors: [] })),
  ]);
  const h = data.health || {};
  const net = data.network || {};
  const inv = data.inventory || {};
  const disk = h.disk || {};
  const clientErrors = errRes?.errors || [];

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Salud del Servidor &amp; Base de Datos</h2>
        <p>Estado en tiempo real de CPU, RAM, almacenamiento 4 TB Edge, PostgreSQL y errores HTTP en la última hora.</p>
      </div>
      <button type="button" class="btn-ghost" id="healthRefreshBtn">Actualizar</button>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>CPU (${h.cpu_cores || 1} cores)</span></div>
        <div class="core-kpi-val mono" id="liveCpuPct">${h.cpu_pct ?? 0}%</div>
        <div class="core-meter"><div class="${meterClass(h.cpu_pct)}" style="width:${Math.min(100, h.cpu_pct || 0)}%"></div></div>
        <div class="core-kpi-sub mono">Load 1m: ${h.load_1m ?? 0}</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Memoria RAM</span></div>
        <div class="core-kpi-val mono" id="liveRamPct">${h.ram_pct ?? 0}%</div>
        <div class="core-meter"><div class="${meterClass(h.ram_pct)}" style="width:${Math.min(100, h.ram_pct || 0)}%"></div></div>
        <div class="core-kpi-sub mono">${fmtNum(h.ram_used_mb)} / ${fmtNum(h.ram_total_mb)} MB · Node RSS ${fmtNum(h.process_rss_mb)} MB</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Disco Contenedor</span></div>
        <div class="core-kpi-val mono">${disk.pct ?? 0}%</div>
        <div class="core-meter"><div class="${meterClass(disk.pct)}" style="width:${Math.min(100, disk.pct || 0)}%"></div></div>
        <div class="core-kpi-sub mono">${disk.used_gb ?? 0} / ${disk.total_gb ?? 0} GB</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>PostgreSQL 18</span><i class="led led--green"></i></div>
        <div class="core-kpi-val mono" id="liveDbPing">${h.db_ping_ms ?? 0} ms</div>
        <div class="core-kpi-sub mono">${fmtNum(h.db_active_connections)} conexiones activas</div>
      </div>
    </div>

    <div class="core-grid-2">
      <div class="core-panel">
        <h3 class="core-panel-title">HTTP Última Hora &amp; Runtime</h3>
        <div class="core-kpi-grid">
          <div class="core-kpi">
            <div class="core-kpi-lbl"><span>Requests 1h</span></div>
            <div class="core-kpi-val mono">${fmtNum(net.http_total_1h)}</div>
          </div>
          <div class="core-kpi">
            <div class="core-kpi-lbl"><span>4xx Client</span></div>
            <div class="core-kpi-val mono" style="color:var(--c-amber)">${fmtNum(net.http_4xx_1h)}</div>
          </div>
          <div class="core-kpi">
            <div class="core-kpi-lbl"><span>5xx Server</span></div>
            <div class="core-kpi-val mono" style="color:var(--c-red)">${fmtNum(net.http_5xx_1h)}</div>
          </div>
        </div>
        <div class="core-alert mono">Node.js ${esc(h.node_version || '—')} · Uptime: ${fmtDuration(h.uptime_sec)} · Storage media: ${esc(inv.storage_gb ?? '0')} GB (${fmtNum(inv.media_objects)} archivos)</div>
      </div>

      <div class="core-panel">
        <h3 class="core-panel-title">Nodos de Almacenamiento Edge (4 TB)</h3>
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Nodo</th><th>Host / URL</th><th>Estado</th><th>Primario</th></tr></thead>
            <tbody>
              ${
                (data.storage_nodes || []).length
                  ? data.storage_nodes
                      .map(
                        (n) => `
                  <tr>
                    <th scope="row">${esc(n.name || n.code || `Node #${n.id}`)}</th>
                    <td data-label="Host" class="mono">${esc(n.public_base_url || n.endpoint_url || '—')}</td>
                    <td data-label="Estado">${statusBadge(n.status || 'active')}</td>
                    <td data-label="Primario" class="mono">${n.is_primary ? 'PRIMARIO' : 'Secundario'}</td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="4" style="color:var(--c-muted);text-align:center">Usando configuración directa EDGE_STORAGE_URL (4 TB).</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="core-panel" style="margin-top:16px">
      <div class="core-panel-head">
        <div>
          <h3 class="core-panel-title">Monitor de Errores de Usuarios (Sentry Local)</h3>
          <p class="core-panel-sub">Errores JavaScript y promesas no capturadas reportadas en tiempo real desde navegadores y móviles.</p>
        </div>
        <div class="core-actions-row">
          <span class="led-badge ${clientErrors.length > 0 ? 'led-badge--amber' : 'led-badge--green'}">
            <i class="led ${clientErrors.length > 0 ? 'led--amber' : 'led--green'}"></i>
            ${clientErrors.length} GRUPOS
          </span>
          <button type="button" class="action-pill" id="clearClientErrorsBtn" ${clientErrors.length === 0 ? 'disabled' : ''}>Limpiar errores</button>
        </div>
      </div>
      <div class="core-table-wrap" style="margin-top:8px">
        <table class="core-table">
          <thead><tr><th>Error</th><th>Ruta</th><th>Ocurrencias</th><th>Versión</th><th>Último</th></tr></thead>
          <tbody>
            ${
              clientErrors.length > 0
                ? clientErrors
                    .map(
                      (e) => `
                <tr>
                  <th scope="row" title="${esc(e.stack || e.message)}">${esc(String(e.message || '').slice(0, 120))}</th>
                  <td data-label="Ruta" class="mono">${esc(e.route || '—')}</td>
                  <td data-label="Ocurrencias" class="mono">${fmtNum(e.occurrences || 1)}</td>
                  <td data-label="Versión" class="mono">${esc(e.app_version || '—')}</td>
                  <td data-label="Último" class="mono">${e.last_seen_at ? esc(new Date(e.last_seen_at).toLocaleString('es-DO')) : '—'}</td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="5" style="color:var(--c-muted);text-align:center">Cero errores reportados desde clientes en producción.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
  $('healthRefreshBtn')?.addEventListener('click', () => renderSystemHealthView(vp));
  $('clearClientErrorsBtn')?.addEventListener('click', async () => {
    try {
      await api('/telemetry/client-errors', { method: 'DELETE' });
      toast('Registro de errores limpiado', 'ok');
      renderSystemHealthView(vp);
    } catch (err) {
      toast(err.message || 'No se pudo limpiar el registro.', 'err');
    }
  });
}

/* ==================== MODULE 2: PLATFORM-IMPOSED AD SERVER ==================== */

function openAdEditorModal(ad = null, onSaved) {
  const isEdit = Boolean(ad?.id);
  openModal(
    isEdit ? `Editar Anuncio Plataforma #${ad.id}` : 'Crear Anuncio de Plataforma Impuesto',
    `
    <form id="platAdForm" class="core-form">
      <div class="core-form-grid">
        <div class="core-field">
          <label>Título del Anuncio *</label>
          <input name="title" required value="${esc(ad?.title || '')}" placeholder="Ej. Únete a la Misa Especial o Promoción Credo" />
        </div>
        <div class="core-field">
          <label>Formato / Posición *</label>
          <select name="format">
            ${Object.entries(AD_FORMATS)
              .map(([k, v]) => `<option value="${k}" ${ad?.format === k ? 'selected' : ''}>${esc(v)}</option>`)
              .join('')}
          </select>
        </div>
      </div>

      <div class="core-field">
        <label>Texto / Copy Principal</label>
        <textarea name="body" rows="3" placeholder="Mensaje claro que verán los usuarios en web y app…">${esc(ad?.body || '')}</textarea>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>URL de Imagen / Banner (opcional)</label>
          <input name="media_url" value="${esc(ad?.media_url || '')}" placeholder="https://media.credoapp.tech/…" />
        </div>
        <div class="core-field">
          <label>Nivel de Imposición *</label>
          <select name="enforcement_level">
            ${Object.entries(ENFORCEMENT_LABELS)
              .map(([k, v]) => `<option value="${k}" ${(ad?.enforcement_level || 'total_imposition') === k ? 'selected' : ''}>${esc(v)}</option>`)
              .join('')}
          </select>
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Texto Botón CTA</label>
          <input name="cta_text" value="${esc(ad?.cta_text || 'Ver más')}" />
        </div>
        <div class="core-field">
          <label>Tipo de Enlace CTA</label>
          <select name="cta_type">
            <option value="external" ${ad?.cta_type === 'external' ? 'selected' : ''}>URL Externa</option>
            <option value="internal" ${ad?.cta_type === 'internal' ? 'selected' : ''}>Ruta Interna (#/feed, #/studio…)</option>
            <option value="whatsapp" ${ad?.cta_type === 'whatsapp' ? 'selected' : ''}>WhatsApp</option>
          </select>
        </div>
        <div class="core-field">
          <label>URL Destino CTA</label>
          <input name="cta_url" value="${esc(ad?.cta_url || '')}" placeholder="https://… o #/explore" />
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Frecuencia (cada N posts / hrs)</label>
          <input name="frequency_every_n" type="number" min="1" max="50" value="${esc(ad?.frequency_every_n ?? 6)}" class="mono" />
        </div>
        <div class="core-field">
          <label>Prioridad (1-100)</label>
          <input name="priority" type="number" min="1" max="100" value="${esc(ad?.priority ?? 50)}" class="mono" />
        </div>
        <div class="core-field">
          <label>Tope Impresiones (0 = ilimitado)</label>
          <input name="max_impressions" type="number" min="0" value="${esc(ad?.max_impressions ?? 0)}" class="mono" />
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>País (ALL o código ISO: DO, MX, US)</label>
          <input name="target_country" value="${esc(ad?.target_country || 'ALL')}" class="mono" />
        </div>
        <div class="core-field">
          <label>Ciudad (opcional)</label>
          <input name="target_city" value="${esc(ad?.target_city || '')}" placeholder="Todas" />
        </div>
        <div class="core-field">
          <label>Plataforma</label>
          <select name="target_platform">
            <option value="all" ${(ad?.target_platform || 'all') === 'all' ? 'selected' : ''}>Todas (Web + App)</option>
            <option value="web" ${ad?.target_platform === 'web' ? 'selected' : ''}>Solo Web</option>
            <option value="android" ${ad?.target_platform === 'android' ? 'selected' : ''}>Solo Android</option>
            <option value="ios" ${ad?.target_platform === 'ios' ? 'selected' : ''}>Solo iOS</option>
          </select>
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Inicio programado (opcional)</label>
          <input name="starts_at" type="datetime-local" value="${ad?.starts_at ? new Date(ad.starts_at).toISOString().slice(0, 16) : ''}" />
        </div>
        <div class="core-field">
          <label>Fin programado (opcional)</label>
          <input name="ends_at" type="datetime-local" value="${ad?.ends_at ? new Date(ad.ends_at).toISOString().slice(0, 16) : ''}" />
        </div>
        <div class="core-field">
          <label>Estado Inicial</label>
          <select name="is_active">
            <option value="true" ${ad?.is_active !== false ? 'selected' : ''}>Activo inmediatamente</option>
            <option value="false" ${ad?.is_active === false ? 'selected' : ''}>Pausado (Borrador)</option>
          </select>
        </div>
      </div>

      <div class="core-actions-row" style="justify-content:flex-end">
        <button type="submit" class="btn-gold">${isEdit ? 'Guardar Cambios' : 'Lanzar Anuncio Global'}</button>
      </div>
    </form>
  `,
    (body) => {
      body.querySelector('#platAdForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const payload = {
          title: fd.get('title'),
          body: fd.get('body'),
          format: fd.get('format'),
          media_url: fd.get('media_url'),
          cta_text: fd.get('cta_text'),
          cta_type: fd.get('cta_type'),
          cta_url: fd.get('cta_url'),
          enforcement_level: fd.get('enforcement_level'),
          frequency_every_n: Number(fd.get('frequency_every_n') || 6),
          priority: Number(fd.get('priority') || 50),
          max_impressions: Number(fd.get('max_impressions') || 0),
          target_country: String(fd.get('target_country') || 'ALL').toUpperCase(),
          target_city: fd.get('target_city'),
          target_platform: fd.get('target_platform'),
          starts_at: fd.get('starts_at') ? new Date(String(fd.get('starts_at'))).toISOString() : null,
          ends_at: fd.get('ends_at') ? new Date(String(fd.get('ends_at'))).toISOString() : null,
          is_active: fd.get('is_active') === 'true',
        };
        try {
          if (isEdit) {
            await api(`/ads/${ad.id}`, { method: 'PUT', body: payload });
            toast('Anuncio actualizado en tiempo real', 'ok');
          } else {
            await api('/ads', { method: 'POST', body: payload });
            toast('Anuncio de plataforma publicado', 'ok');
          }
          closeModal();
          if (onSaved) onSaved();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    }
  );
}

async function openAdAnalyticsModal(adId) {
  openModal(`Analítica de Anuncio #${adId}`, `<p class="mono" style="color:var(--c-muted)">Cargando métricas…</p>`);
  try {
    const data = await api(`/ads/${adId}/analytics`);
    const a = data.ad || {};
    const ctr = a.impressions_count > 0 ? ((a.clicks_count / a.impressions_count) * 100).toFixed(2) : '0.00';
    const rows = (data.daily || []).length
      ? data.daily
          .map(
            (d) => `
        <tr>
          <th scope="row" class="mono">${esc(String(d.day || '').slice(0, 10))}</th>
          <td data-label="Impresiones" class="mono">${fmtNum(d.impressions)}</td>
          <td data-label="Clics" class="mono">${fmtNum(d.clicks)}</td>
          <td data-label="CTR" class="mono">${d.impressions > 0 ? ((d.clicks / d.impressions) * 100).toFixed(2) : '0.00'}%</td>
        </tr>`
          )
          .join('')
      : `<tr><td colspan="4" style="text-align:center;color:var(--c-muted)">Aún sin eventos registrados por día.</td></tr>`;

    openModal(
      `Analítica · ${a.title || `#${adId}`}`,
      `
      <div class="core-kpi-grid">
        <div class="core-kpi"><div class="core-kpi-lbl">Impresiones</div><div class="core-kpi-val mono">${fmtNum(a.impressions_count)}</div></div>
        <div class="core-kpi"><div class="core-kpi-lbl">Clics</div><div class="core-kpi-val mono">${fmtNum(a.clicks_count)}</div></div>
        <div class="core-kpi"><div class="core-kpi-lbl">CTR</div><div class="core-kpi-val mono">${ctr}%</div></div>
      </div>
      <div class="core-table-wrap">
        <table class="core-table">
          <thead><tr><th>Día</th><th>Impresiones</th><th>Clics</th><th>CTR</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `
    );
  } catch (err) {
    toast(err.message, 'err');
  }
}

async function renderAdsView(vp) {
  const data = await api('/ads');
  const ads = data.ads || [];
  const totalImps = ads.reduce((s, a) => s + Number(a.impressions_count || 0), 0);
  const totalClicks = ads.reduce((s, a) => s + Number(a.clicks_count || 0), 0);
  const activeCount = ads.filter((a) => a.is_active).length;

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Motor de Publicidad Impuesta (Web &amp; App)</h2>
        <p>Inyecta anuncios oficiales en Feed, Banners Fijos, Intersticiales o Secciones con control de imposición total.</p>
      </div>
      <div class="core-actions-row">
        <a href="/diosesmiguia/ad-approvals" data-route="/diosesmiguia/ad-approvals" class="btn-primary">Aprobación Campañas Clientes →</a>
        <button type="button" class="btn-gold" id="newPlatAdBtn">+ Crear Anuncio Plataforma</button>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Anuncios Activos</span><i class="led led--green"></i></div><div class="core-kpi-val mono">${fmtNum(activeCount)} / ${fmtNum(ads.length)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Impresiones Globales</span></div><div class="core-kpi-val mono">${fmtNum(totalImps)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Clics Totales</span></div><div class="core-kpi-val mono">${fmtNum(totalClicks)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>CTR Promedio</span></div><div class="core-kpi-val mono">${totalImps > 0 ? ((totalClicks / totalImps) * 100).toFixed(2) : '0.00'}%</div></div>
    </div>

    <div class="core-panel">
      <div class="core-table-wrap">
        <table class="core-table">
          <thead>
            <tr>
              <th>Anuncio</th><th>Formato</th><th>Imposición</th><th>Segmento</th><th>Entrega (Imp / Clics / CTR)</th><th>Estado</th><th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${
              ads.length
                ? ads
                    .map(
                      (a) => `
                <tr>
                  <th scope="row">
                    <div>${esc(a.title)}</div>
                    <div style="font-size:11px;color:var(--c-muted);font-weight:400">${esc((a.body || '').slice(0, 80))}</div>
                  </th>
                  <td data-label="Formato"><span class="led-badge">${esc(AD_FORMATS[a.format] || a.format)}</span></td>
                  <td data-label="Imposición">
                    <span class="led-badge ${
                      a.enforcement_level === 'total_imposition'
                        ? 'led-badge--red'
                        : a.enforcement_level === 'non_premium'
                        ? 'led-badge--amber'
                        : 'led-badge--green'
                    }">${esc(a.enforcement_level)}</span>
                  </td>
                  <td data-label="Segmento" class="mono">${esc(a.target_country || 'ALL')} · ${esc(a.target_platform || 'all')} · P${a.priority}</td>
                  <td data-label="Entrega" class="mono">${fmtNum(a.impressions_count)} / ${fmtNum(a.clicks_count)} / <strong>${esc(a.ctr)}%</strong></td>
                  <td data-label="Activo">
                    <button type="button" class="tactical-toggle tactical-toggle--ok" role="switch" aria-checked="${a.is_active ? 'true' : 'false'}" data-toggle-ad="${a.id}" title="Activar / Pausar"></button>
                  </td>
                  <td data-label="Acciones">
                    <div class="core-table-actions">
                      <button type="button" class="action-pill" data-analytics-ad="${a.id}">Métricas</button>
                      <button type="button" class="action-pill action-pill--primary" data-edit-ad="${a.id}">Editar</button>
                      <button type="button" class="action-pill action-pill--danger" data-delete-ad="${a.id}">Eliminar</button>
                    </div>
                  </td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="7" style="text-align:center;color:var(--c-muted);padding:24px">No hay anuncios de plataforma creados aún. Pulsa "+ Crear Anuncio Plataforma".</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  $('newPlatAdBtn')?.addEventListener('click', () => openAdEditorModal(null, () => renderAdsView(vp)));
  vp.querySelectorAll('[data-edit-ad]').forEach((b) =>
    b.addEventListener('click', () => {
      const ad = ads.find((x) => x.id === Number(b.dataset.editAd));
      if (ad) openAdEditorModal(ad, () => renderAdsView(vp));
    })
  );
  vp.querySelectorAll('[data-toggle-ad]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/ads/${b.dataset.toggleAd}/toggle`, { method: 'PATCH' });
        toast('Estado del anuncio actualizado', 'ok');
        renderAdsView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
  vp.querySelectorAll('[data-analytics-ad]').forEach((b) =>
    b.addEventListener('click', () => openAdAnalyticsModal(Number(b.dataset.analyticsAd)))
  );
  vp.querySelectorAll('[data-delete-ad]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('¿Eliminar permanentemente este anuncio de plataforma?')) return;
      try {
        await api(`/ads/${b.dataset.deleteAd}`, { method: 'DELETE' });
        toast('Anuncio eliminado', 'ok');
        renderAdsView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

/* ==================== MODULE 2C: MAIN SPLASH TAKEOVER ANNOUNCEMENTS ==================== */

function toLocalDateTimeInput(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtRemainingTime(endsAt) {
  if (!endsAt) return 'Sin expiración';
  const ms = new Date(endsAt).getTime() - Date.now();
  if (Number.isNaN(ms)) return '—';
  if (ms <= 0) return 'Expirado';
  const days = Math.ceil(ms / 86400000);
  if (days >= 30) {
    const months = Math.floor(days / 30);
    const remDays = days % 30;
    return remDays > 0 ? `${months}m ${remDays}d restantes` : `${months} meses restantes`;
  }
  return `${days} días restantes`;
}

function openSplashAdEditorModal(ad = null, onSaved) {
  const isEdit = Boolean(ad?.id);
  const defaultStart = ad?.starts_at ? new Date(ad.starts_at) : new Date();
  const defaultEnd = ad?.ends_at
    ? new Date(ad.ends_at)
    : (() => {
        const d = new Date(defaultStart);
        d.setMonth(d.getMonth() + 5);
        return d;
      })();
  const selectedAges = new Set(Array.isArray(ad?.target_age_groups) ? ad.target_age_groups : []);

  openModal(
    isEdit ? `Editar Anuncio Principal #${ad.id}` : 'Nuevo Anuncio Principal (Takeover al Abrir)',
    `
    <form id="splashAdForm" class="core-form">
      <div class="core-form-grid">
        <div class="core-field">
          <label>Título del Anuncio *</label>
          <input name="title" required value="${esc(ad?.title || '')}" placeholder="Ej. Bienvenida Oficial Credo" />
        </div>
        <div class="core-field">
          <label>Tipo de Pantalla</label>
          <select name="media_type">
            <option value="video" ${(ad?.media_type || 'video') === 'video' ? 'selected' : ''}>Video Fullscreen (PC + Móvil)</option>
            <option value="image" ${ad?.media_type === 'image' ? 'selected' : ''}>Imagen / Afiche Fullscreen</option>
            <option value="card" ${ad?.media_type === 'card' ? 'selected' : ''}>Tarjeta Editorial de Marca</option>
          </select>
        </div>
      </div>

      <div class="core-field">
        <label>Subtítulo / Mensaje</label>
        <textarea name="subtitle" rows="2" placeholder="Mensaje breve que acompaña el lanzamiento…">${esc(ad?.subtitle || '')}</textarea>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Video Horizontal PC (16:9 URL)</label>
          <div style="display:flex;gap:6px">
            <input name="video_url_desktop" id="spVidDesktop" value="${esc(ad?.video_url_desktop || '')}" placeholder="https://media.credoapp.tech/…" style="flex:1" />
            <button type="button" class="action-pill action-pill--primary" id="spUploadVidDesktop">Subir MP4 PC</button>
            <input type="file" id="spFileVidDesktop" accept="video/mp4,video/webm,video/quicktime" hidden />
          </div>
        </div>
        <div class="core-field">
          <label>Video Vertical Móvil (9:16 URL)</label>
          <div style="display:flex;gap:6px">
            <input name="video_url_mobile" id="spVidMobile" value="${esc(ad?.video_url_mobile || '')}" placeholder="https://media.credoapp.tech/…" style="flex:1" />
            <button type="button" class="action-pill action-pill--primary" id="spUploadVidMobile">Subir MP4 Móvil</button>
            <input type="file" id="spFileVidMobile" accept="video/mp4,video/webm,video/quicktime" hidden />
          </div>
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Imagen PC (opcional si es tipo Imagen)</label>
          <div style="display:flex;gap:6px">
            <input name="image_url_desktop" id="spImgDesktop" value="${esc(ad?.image_url_desktop || '')}" placeholder="https://media.credoapp.tech/…" style="flex:1" />
            <button type="button" class="action-pill" id="spUploadImgDesktop">Subir</button>
            <input type="file" id="spFileImgDesktop" accept="image/*" hidden />
          </div>
        </div>
        <div class="core-field">
          <label>Imagen Móvil (opcional si es tipo Imagen)</label>
          <div style="display:flex;gap:6px">
            <input name="image_url_mobile" id="spImgMobile" value="${esc(ad?.image_url_mobile || '')}" placeholder="https://media.credoapp.tech/…" style="flex:1" />
            <button type="button" class="action-pill" id="spUploadImgMobile">Subir</button>
            <input type="file" id="spFileImgMobile" accept="image/*" hidden />
          </div>
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Grupo de Usuarios (Segmento) *</label>
          <select name="user_segment">
            ${Object.entries(SPLASH_SEGMENTS)
              .map(([k, v]) => `<option value="${k}" ${(ad?.user_segment || 'all') === k ? 'selected' : ''}>${esc(v)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="core-field">
          <label>Frecuencia de Aparición *</label>
          <select name="frequency_cap">
            ${Object.entries(SPLASH_FREQUENCIES)
              .map(([k, v]) => `<option value="${k}" ${(ad?.frequency_cap || 'once_per_session') === k ? 'selected' : ''}>${esc(v)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="core-field">
          <label>Dispositivos</label>
          <select name="target_devices">
            <option value="all" ${(ad?.target_devices || 'all') === 'all' ? 'selected' : ''}>PC y Móvil (Automático)</option>
            <option value="desktop" ${ad?.target_devices === 'desktop' ? 'selected' : ''}>Solo PC / Web Desktop</option>
            <option value="mobile" ${ad?.target_devices === 'mobile' ? 'selected' : ''}>Solo Móvil / App</option>
          </select>
        </div>
        <div class="core-field">
          <label>Países (ISO separados por coma, vacío = Todos)</label>
          <input name="target_countries" value="${esc(Array.isArray(ad?.target_countries) ? ad.target_countries.join(', ') : '')}" placeholder="DO, US, ES" class="mono" />
        </div>
      </div>

      <div class="core-field">
        <label>Rangos de Edad Objetivo (sin marcar = todas las edades)</label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${SPLASH_AGE_GROUPS.map(
            ([code, lbl]) => `
            <label style="display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:8px;border:1px solid var(--c-border);font-size:12px;cursor:pointer">
              <input type="checkbox" name="target_age_groups" value="${code}" ${selectedAges.has(code) ? 'checked' : ''} />
              <span>${esc(lbl)}</span>
            </label>`
          ).join('')}
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Inicio de Vigencia</label>
          <input name="starts_at" id="spStartsAt" type="datetime-local" value="${esc(toLocalDateTimeInput(defaultStart.toISOString()))}" class="mono" />
        </div>
        <div class="core-field">
          <label>Fin de Vigencia (Duración)</label>
          <input name="ends_at" id="spEndsAt" type="datetime-local" value="${esc(toLocalDateTimeInput(defaultEnd.toISOString()))}" class="mono" />
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
            <button type="button" class="action-pill" data-sp-dur-days="1">+24h</button>
            <button type="button" class="action-pill" data-sp-dur-days="7">+7 días</button>
            <button type="button" class="action-pill" data-sp-dur-months="1">+1 mes</button>
            <button type="button" class="action-pill" data-sp-dur-months="3">+3 meses</button>
            <button type="button" class="action-pill action-pill--gold" data-sp-dur-months="5">+5 meses</button>
            <button type="button" class="action-pill" data-sp-dur-months="12">+1 año</button>
          </div>
        </div>
        <div class="core-field">
          <label>Prioridad (1–1000)</label>
          <input name="priority" type="number" min="1" max="1000" value="${esc(ad?.priority ?? 100)}" class="mono" />
        </div>
        <div class="core-field">
          <label>Segundos antes de poder Saltar (0 = inmediato)</label>
          <input name="skip_after_sec" type="number" min="0" max="60" value="${esc(ad?.skip_after_sec ?? 0)}" class="mono" />
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Botón CTA Opcional (Texto)</label>
          <input name="cta_label" value="${esc(ad?.cta_label || '')}" placeholder="Ej. Ver Beneficios Credo One" />
        </div>
        <div class="core-field">
          <label>URL / Ruta del CTA (ej. /#/credo-one o https://…)</label>
          <input name="cta_url" value="${esc(ad?.cta_url || '')}" placeholder="https://credoapp.tech/#/credo-one" />
        </div>
      </div>

      <div style="display:flex;gap:14px;flex-wrap:wrap;padding:6px 0">
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px">
          <input type="checkbox" name="autoplay_with_sound" ${(ad ? ad.autoplay_with_sound !== false : true) ? 'checked' : ''} />
          <span>Audio activado por defecto</span>
        </label>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px">
          <input type="checkbox" name="allow_skip" ${(ad ? ad.allow_skip !== false : true) ? 'checked' : ''} />
          <span>Permitir botón Saltar</span>
        </label>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px">
          <input type="checkbox" name="auto_advance_on_end" ${(ad ? ad.auto_advance_on_end !== false : true) ? 'checked' : ''} />
          <span>Avanzar automáticamente al terminar el video</span>
        </label>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px">
          <input type="checkbox" name="show_prereg_after" ${(ad ? ad.show_prereg_after !== false : true) ? 'checked' : ''} />
          <span>Mostrar Pre-registro fácil al cerrar (sin sesión)</span>
        </label>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px">
          <input type="checkbox" name="is_active_flag" ${(ad ? ad.status === 'active' : true) ? 'checked' : ''} />
          <span>Activo inmediatamente</span>
        </label>
      </div>

      <div class="core-actions-row" style="justify-content:flex-end">
        <button type="submit" class="btn-primary">${isEdit ? 'Guardar Cambios' : 'Publicar Anuncio Principal'}</button>
      </div>
    </form>
  `,
    (body) => {
      const bindUpload = (btnId, fileId, inputId) => {
        const btn = body.querySelector(`#${btnId}`);
        const fileEl = body.querySelector(`#${fileId}`);
        const targetEl = body.querySelector(`#${inputId}`);
        btn?.addEventListener('click', () => fileEl?.click());
        fileEl?.addEventListener('change', async () => {
          const f = fileEl.files?.[0];
          fileEl.value = '';
          if (!f) return;
          const prevLabel = btn.textContent;
          btn.disabled = true;
          btn.textContent = 'Subiendo…';
          try {
            const res = await fetch('/api/admin/splash-ads/upload-media', {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': f.type || 'video/mp4',
                'X-File-Mime': f.type || 'video/mp4',
              },
              body: f,
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Error subiendo archivo');
            if (targetEl) targetEl.value = data.url;
            toast('Archivo subido al Edge CDN de Credo', 'ok');
          } catch (err) {
            toast(err.message, 'err');
          } finally {
            btn.disabled = false;
            btn.textContent = prevLabel;
          }
        });
      };

      bindUpload('spUploadVidDesktop', 'spFileVidDesktop', 'spVidDesktop');
      bindUpload('spUploadVidMobile', 'spFileVidMobile', 'spVidMobile');
      bindUpload('spUploadImgDesktop', 'spFileImgDesktop', 'spImgDesktop');
      bindUpload('spUploadImgMobile', 'spFileImgMobile', 'spImgMobile');

      const applyDur = ({ days = 0, months = 0 }) => {
        const startRaw = body.querySelector('#spStartsAt')?.value;
        const base = startRaw ? new Date(startRaw) : new Date();
        const end = new Date(Number.isNaN(base.getTime()) ? Date.now() : base.getTime());
        if (months > 0) end.setMonth(end.getMonth() + months);
        if (days > 0) end.setDate(end.getDate() + days);
        const endInput = body.querySelector('#spEndsAt');
        if (endInput) endInput.value = toLocalDateTimeInput(end.toISOString());
      };

      body.querySelectorAll('[data-sp-dur-days]').forEach((b) =>
        b.addEventListener('click', () => applyDur({ days: Number(b.dataset.spDurDays) }))
      );
      body.querySelectorAll('[data-sp-dur-months]').forEach((b) =>
        b.addEventListener('click', () => applyDur({ months: Number(b.dataset.spDurMonths) }))
      );

      body.querySelector('#splashAdForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const payload = {
          title: String(fd.get('title') || '').trim(),
          subtitle: String(fd.get('subtitle') || '').trim(),
          media_type: String(fd.get('media_type') || 'video'),
          video_url_desktop: String(fd.get('video_url_desktop') || '').trim(),
          video_url_mobile: String(fd.get('video_url_mobile') || '').trim(),
          image_url_desktop: String(fd.get('image_url_desktop') || '').trim(),
          image_url_mobile: String(fd.get('image_url_mobile') || '').trim(),
          user_segment: String(fd.get('user_segment') || 'all'),
          frequency_cap: String(fd.get('frequency_cap') || 'once_per_session'),
          target_devices: String(fd.get('target_devices') || 'all'),
          target_countries: String(fd.get('target_countries') || '')
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean),
          target_age_groups: fd.getAll('target_age_groups').map(String),
          starts_at: fd.get('starts_at') ? new Date(String(fd.get('starts_at'))).toISOString() : null,
          ends_at: fd.get('ends_at') ? new Date(String(fd.get('ends_at'))).toISOString() : null,
          priority: Number(fd.get('priority') || 100),
          skip_after_sec: Number(fd.get('skip_after_sec') || 0),
          cta_label: String(fd.get('cta_label') || '').trim(),
          cta_url: String(fd.get('cta_url') || '').trim(),
          autoplay_with_sound: form.querySelector('[name="autoplay_with_sound"]')?.checked ?? true,
          allow_skip: form.querySelector('[name="allow_skip"]')?.checked ?? true,
          auto_advance_on_end: form.querySelector('[name="auto_advance_on_end"]')?.checked ?? true,
          show_prereg_after: form.querySelector('[name="show_prereg_after"]')?.checked ?? true,
          status: form.querySelector('[name="is_active_flag"]')?.checked ? 'active' : 'paused',
        };
        try {
          if (isEdit) await api(`/splash-ads/${ad.id}`, { method: 'PUT', body: payload });
          else await api('/splash-ads', { method: 'POST', body: payload });
          closeModal();
          toast(isEdit ? 'Anuncio principal actualizado' : 'Anuncio principal creado', 'ok');
          if (onSaved) onSaved();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    }
  );
}

async function renderSplashAdsView(vp) {
  const data = await api('/splash-ads');
  const ads = data.ads || [];
  const s = data.summary || { total: 0, active: 0, impressions: 0, completions: 0, skips: 0, clicks: 0 };

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Anuncios Principales (Takeover al Abrir App / Web)</h2>
        <p>Pantalla principal estilo app bancaria o Spotify al abrir Credo: asigna video horizontal (PC) y vertical (Móvil), audio, grupos de usuarios, rangos de edad, frecuencia y meses de vigencia.</p>
      </div>
      <div class="core-actions-row">
        <button type="button" class="btn-gold" id="newSplashAdBtn">+ Nuevo Anuncio Principal</button>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Campañas Activas</span><i class="led led--green"></i></div><div class="core-kpi-val mono">${fmtNum(s.active)} / ${fmtNum(s.total)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Aperturas / Impresiones</span></div><div class="core-kpi-val mono">${fmtNum(s.impressions)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Vistos Completos</span></div><div class="core-kpi-val mono">${fmtNum(s.completions)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Saltos / Clics CTA</span></div><div class="core-kpi-val mono">${fmtNum(s.skips)} / ${fmtNum(s.clicks)}</div></div>
    </div>

    <div class="core-panel">
      <div class="core-table-wrap">
        <table class="core-table">
          <thead>
            <tr>
              <th>Campaña Principal</th><th>Medios &amp; Audio</th><th>Audiencia &amp; Frecuencia</th><th>Vigencia</th><th>Métricas</th><th>Activo</th><th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${
              ads.length
                ? ads
                    .map((a) => {
                      const ages = Array.isArray(a.target_age_groups) && a.target_age_groups.length
                        ? a.target_age_groups.join(', ')
                        : 'Todas las edades';
                      return `
                <tr>
                  <th scope="row">
                    <div><strong>${esc(a.title)}</strong> <span class="mono" style="font-size:11px;color:var(--c-muted)">P${a.priority}</span></div>
                    <div style="font-size:11.5px;color:var(--c-muted);font-weight:400">${esc((a.subtitle || '').slice(0, 85))}</div>
                  </th>
                  <td data-label="Medios">
                    <div style="display:flex;gap:4px;flex-wrap:wrap">
                      <span class="led-badge">${esc((a.media_type || 'video').toUpperCase())}</span>
                      ${a.video_url_desktop ? '<span class="led-badge led-badge--green">PC 16:9</span>' : ''}
                      ${a.video_url_mobile ? '<span class="led-badge led-badge--green">Móvil 9:16</span>' : ''}
                      ${a.autoplay_with_sound ? '<span class="led-badge led-badge--gold">Audio ON</span>' : '<span class="led-badge">Muted</span>'}
                    </div>
                  </td>
                  <td data-label="Audiencia">
                    <div>${esc(SPLASH_SEGMENTS[a.user_segment] || a.user_segment)}</div>
                    <div class="mono" style="font-size:11px;color:var(--c-muted)">${esc(ages)} · ${esc(SPLASH_FREQUENCIES[a.frequency_cap] || a.frequency_cap)}</div>
                  </td>
                  <td data-label="Vigencia">
                    <div class="mono" style="font-size:11.5px">${esc(fmtRemainingTime(a.ends_at))}</div>
                    <div class="mono" style="font-size:10.5px;color:var(--c-muted)">Hasta ${a.ends_at ? esc(fmtDate(a.ends_at)) : 'Indefinido'}</div>
                  </td>
                  <td data-label="Métricas" class="mono">
                    ${fmtNum(a.impressions_count)} imp · ${fmtNum(a.completions_count)} fin (${esc(a.completion_rate || 0)}%)
                  </td>
                  <td data-label="Activo">
                    <button type="button" class="tactical-toggle tactical-toggle--ok" role="switch" aria-checked="${a.status === 'active' ? 'true' : 'false'}" data-toggle-splash="${a.id}" title="Activar / Pausar"></button>
                  </td>
                  <td data-label="Acciones">
                    <div class="core-table-actions">
                      <button type="button" class="action-pill action-pill--primary" data-edit-splash="${a.id}">Editar</button>
                      <button type="button" class="action-pill action-pill--danger" data-del-splash="${a.id}">Eliminar</button>
                    </div>
                  </td>
                </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="7" style="text-align:center;color:var(--c-muted);padding:24px">No hay anuncios principales configurados. Pulsa "+ Nuevo Anuncio Principal".</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  $('newSplashAdBtn')?.addEventListener('click', () => openSplashAdEditorModal(null, () => renderSplashAdsView(vp)));
  vp.querySelectorAll('[data-edit-splash]').forEach((b) =>
    b.addEventListener('click', () => {
      const ad = ads.find((x) => x.id === Number(b.dataset.editSplash));
      if (ad) openSplashAdEditorModal(ad, () => renderSplashAdsView(vp));
    })
  );
  vp.querySelectorAll('[data-toggle-splash]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/splash-ads/${b.dataset.toggleSplash}/toggle`, { method: 'PATCH' });
        toast('Estado actualizado', 'ok');
        renderSplashAdsView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
  vp.querySelectorAll('[data-del-splash]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('¿Eliminar permanentemente este anuncio principal?')) return;
      try {
        await api(`/splash-ads/${b.dataset.delSplash}`, { method: 'DELETE' });
        toast('Anuncio principal eliminado', 'ok');
        renderSplashAdsView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

/* ==================== MODULE 2B: CLIENT ADVERTISING APPROVAL CONSOLE ==================== */

async function renderAdApprovalsView(vp) {
  const f = state.adApprovalFilters || { filter: 'auto', q: '' };
  const initialFilter = f.filter === 'auto' ? 'all' : f.filter;
  const qs = new URLSearchParams({ filter: initialFilter, q: f.q || '' });
  let data = await api(`/campaigns?${qs.toString()}`);
  let summary = data.summary || {
    pending_paid: 0,
    active_live: 0,
    rejected: 0,
    unpaid_drafts: 0,
    total_all: 0,
    paid_revenue_usd: 0,
  };

  let effectiveFilter = f.filter;
  if (effectiveFilter === 'auto') {
    effectiveFilter = summary.pending_paid > 0 ? 'pending_paid' : 'all';
    state.adApprovalFilters.filter = effectiveFilter;
    if (effectiveFilter !== initialFilter) {
      const qs2 = new URLSearchParams({ filter: effectiveFilter, q: f.q || '' });
      data = await api(`/campaigns?${qs2.toString()}`);
      summary = data.summary || summary;
    }
  }

  const campaigns = data.campaigns || [];
  const bAd = $('navBadgeAdApprovals');
  if (bAd) {
    bAd.textContent = String(summary.pending_paid || 0);
    bAd.hidden = Number(summary.pending_paid || 0) <= 0;
  }

  const tabs = [
    ['pending_paid', `Pendientes Pagadas (${fmtNum(summary.pending_paid)})`],
    ['active', `Activas en Feed (${fmtNum(summary.active_live)})`],
    ['rejected', `Rechazadas (${fmtNum(summary.rejected)})`],
    ['paused', 'Pausadas'],
    ['unpaid', `Sin Pagar (${fmtNum(summary.unpaid_drafts)})`],
    ['all', `Todas (${fmtNum(summary.total_all)})`],
  ];

  const renderApprovalBadge = (c) => {
    const appr = c.admin_approval_status || 'pending';
    if (appr === 'approved' && c.status === 'active') {
      return `<span class="led-badge led-badge--green"><i class="led led--green"></i>APROBADA · EN FEED</span>`;
    }
    if (appr === 'approved') {
      return `<span class="led-badge led-badge--green">APROBADA (${esc(c.status)})</span>`;
    }
    if (appr === 'rejected' || c.status === 'rejected') {
      return `<span class="led-badge led-badge--red"><i class="led led--red"></i>RECHAZADA</span>`;
    }
    if (c.payment_status === 'paid' || c.payment_status === 'comped') {
      return `<span class="led-badge led-badge--gold"><i class="led led--gold led--pulse"></i>ESPERANDO CREDO OS</span>`;
    }
    return `<span class="led-badge">PENDIENTE DE PAGO</span>`;
  };

  const renderPaymentBadge = (c) => {
    const usd = (Number(c.total_budget_cents || 0) / 100).toFixed(2);
    if (c.payment_status === 'paid') {
      const gw = c.whop_payment_id
        ? `Whop · ${c.whop_payment_id}`
        : c.paypal_capture_id
        ? `PayPal · ${c.paypal_capture_id}`
        : 'Pago verificado';
      return `<span class="led-badge led-badge--green"><i class="led led--green"></i>PAGADA · $${esc(usd)} USD</span><div class="mono" style="font-size:11px;color:var(--c-muted);margin-top:3px">${esc(gw)}</div>`;
    }
    if (c.payment_status === 'comped') {
      return `<span class="led-badge led-badge--gold">CORTESÍA · $${esc(usd)} USD</span>`;
    }
    if (c.payment_status === 'refunded') {
      return `<span class="led-badge led-badge--red">REEMBOLSADA</span>`;
    }
    return `<span class="led-badge led-badge--amber">SIN PAGAR · $${esc(usd)} USD</span>`;
  };

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Aprobación de Publicidad · Credo Core OS</h2>
        <p>Ninguna campaña pagada en Whop o PayPal sale al feed público hasta que la revises y apruebes desde aquí. Al aprobar, el contador de días inicia desde ese instante.</p>
      </div>
      <div class="core-actions-row">
        <a href="/diosesmiguia/ads" data-route="/diosesmiguia/ads" class="btn-ghost">Anuncios Propios Plataforma</a>
        <button type="button" class="btn-primary" id="refreshAdApprBtn">↻ Actualizar Cola</button>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Por Aprobar (Pagadas)</span><i class="led ${summary.pending_paid > 0 ? 'led--gold led--pulse' : 'led--green'}"></i></div>
        <div class="core-kpi-val mono">${fmtNum(summary.pending_paid)}</div>
        <div class="core-kpi-sub">Requieren decisión editorial</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Activas en Feed</span><i class="led led--green"></i></div>
        <div class="core-kpi-val mono">${fmtNum(summary.active_live)}</div>
        <div class="core-kpi-sub">Aprobadas por Credo OS</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Rechazadas</span><i class="led ${summary.rejected > 0 ? 'led--red' : 'led--green'}"></i></div>
        <div class="core-kpi-val mono">${fmtNum(summary.rejected)}</div>
        <div class="core-kpi-sub">Bloqueadas con motivo</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Ingresos Publicidad</span><i class="led led--gold"></i></div>
        <div class="core-kpi-val mono">${fmtUsd(summary.paid_revenue_usd)}</div>
        <div class="core-kpi-sub mono">${fmtNum(summary.unpaid_drafts)} borradores sin pagar</div>
      </div>
    </div>

    ${
      summary.pending_paid === 0
        ? `<div class="core-alert" style="border-color:rgba(16,185,129,0.42);color:#6EE7B7;font-size:12.5px">
            <strong>✓ Cola de publicidad al día:</strong> No hay anuncios pagados esperando aprobación en este momento.
          </div>`
        : ''
    }

    <div class="core-panel">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px">
        <div class="core-tabs" style="margin-bottom:0">
          ${tabs
            .map(
              ([id, lbl]) =>
                `<button type="button" class="core-tab ${effectiveFilter === id ? 'is-active' : ''}" data-ad-appr-tab="${id}">${lbl}</button>`
            )
            .join('')}
        </div>
        <form id="adApprSearchForm" style="display:flex;gap:6px;align-items:center">
          <input id="adApprSearchInput" type="search" value="${esc(f.q || '')}" placeholder="Buscar título, @usuario, pago ID…" style="min-width:230px;padding:7px 11px;border-radius:7px;background:var(--c-card-2);border:1px solid var(--c-border);color:var(--c-ink);font-size:12.5px" />
          <button type="submit" class="action-pill action-pill--primary">Filtrar</button>
        </form>
      </div>

      ${
        campaigns.length === 0
          ? `<div style="padding:32px 16px;text-align:center;color:var(--c-muted);font-size:13px">No hay campañas publicitarias en este filtro.</div>`
          : `<div style="display:flex;flex-direction:column;gap:14px">
              ${campaigns
                .map((c) => {
                  const isPaidOrComped = c.payment_status === 'paid' || c.payment_status === 'comped';
                  const isApproved = c.admin_approval_status === 'approved';
                  const isRejected = c.admin_approval_status === 'rejected' || c.status === 'rejected';
                  const pct = Math.min(
                    100,
                    Math.round(
                      (Number(c.impressions_served || 0) / Math.max(1, Number(c.impressions_allocated || 1))) * 100
                    )
                  );
                  return `
                  <article class="core-ad-appr-card" style="border:1px solid ${
                    isPaidOrComped && !isApproved && !isRejected
                      ? 'rgba(212,175,55,0.55)'
                      : isRejected
                      ? 'rgba(239,68,68,0.35)'
                      : 'var(--c-border)'
                  }">
                    <!-- Visual Feed Preview Card -->
                    <div style="border-radius:10px;background:#09090C;border:1px solid var(--c-border);overflow:hidden;display:flex;flex-direction:column">
                      <div style="padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;border-bottom:1px solid var(--c-border)">
                        <div style="min-width:0">
                          <div style="font-size:12.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(c.org_name || 'Anunciante Credo')}</div>
                          <div class="mono" style="font-size:10.5px;color:var(--c-gold)">Patrocinado · ${esc(c.target_country === 'ALL' ? 'Global' : c.target_country || 'ALL')}</div>
                        </div>
                        <span class="mono" style="font-size:10.5px;color:var(--c-muted)">#${c.id}</span>
                      </div>
                      ${
                        c.media_url
                          ? c.media_kind === 'video'
                            ? `<video src="${esc(c.media_url)}" controls preload="metadata" style="width:100%;max-height:210px;object-fit:cover;background:#000"></video>`
                            : `<a href="${esc(c.media_url)}" target="_blank" rel="noopener noreferrer" title="Abrir imagen completa en pestaña nueva"><img src="${esc(c.media_url)}" alt="${esc(c.title)}" style="width:100%;max-height:210px;object-fit:cover;display:block;background:#000" /></a>`
                          : `<div style="padding:22px 12px;text-align:center;font-size:11.5px;color:var(--c-muted);background:#050507;border-bottom:1px solid var(--c-border)">Anuncio de texto (sin imagen adjunta)</div>`
                      }
                      <div style="padding:12px;display:flex;flex-direction:column;gap:6px;flex:1">
                        <strong style="font-size:13.5px;color:#F8FAFC;line-height:1.35">${esc(c.title || '(Sin título)')}</strong>
                        ${c.body ? `<p style="margin:0;font-size:12px;color:#A1A1AA;line-height:1.45;white-space:pre-wrap">${esc(c.body)}</p>` : ''}
                        <div style="margin-top:auto;padding-top:8px">
                          ${
                            c.cta_url
                              ? `<a href="${esc(c.cta_url)}" target="_blank" rel="noopener noreferrer" class="action-pill action-pill--primary" style="display:inline-flex;width:100%;justify-content:center;text-decoration:none;font-weight:700" title="${esc(c.cta_url)}">${esc(c.cta_label || 'Más información')} ↗</a>`
                              : `<span class="action-pill" style="display:inline-flex;width:100%;justify-content:center">${esc(c.cta_label || c.cta_type || 'CTA')}</span>`
                          }
                        </div>
                      </div>
                    </div>

                    <!-- Moderation Details & 1-Click Controls -->
                    <div style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;min-width:0">
                      <div style="display:flex;flex-direction:column;gap:10px">
                        <div style="display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:8px">
                          <div>${renderApprovalBadge(c)}</div>
                          <div style="text-align:right">${renderPaymentBadge(c)}</div>
                        </div>

                        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(175px, 1fr));gap:10px;padding:10px 12px;border-radius:8px;background:var(--c-surface);border:1px solid var(--c-border);font-size:12px">
                          <div>
                            <div style="font-size:10.5px;color:var(--c-muted);text-transform:uppercase;font-weight:700">Anunciante</div>
                            ${
                              c.creator_user_id
                                ? `<a href="/diosesmiguia/users/${c.creator_user_id}" data-route="/diosesmiguia/users/${c.creator_user_id}" style="color:var(--c-blue-hi);font-weight:700;text-decoration:none">@${esc(c.creator_username || `uid_${c.creator_user_id}`)}</a>`
                                : `<strong>${esc(c.org_name || '—')}</strong>`
                            }
                            <div class="mono" style="font-size:11px;color:var(--c-muted)">${esc(c.creator_email || '')}</div>
                          </div>
                          <div>
                            <div style="font-size:10.5px;color:var(--c-muted);text-transform:uppercase;font-weight:700">Alcance Contratado</div>
                            <div class="mono"><strong>${fmtNum(c.impressions_served)} / ${fmtNum(c.impressions_allocated)}</strong> (${pct}%)</div>
                            <div class="mono" style="font-size:11px;color:var(--c-muted)">${Number(c.duration_days || 1)} día(s) · ${fmtNum(c.clicks_count)} clics (${esc(c.ctr)}%)</div>
                          </div>
                          <div>
                            <div style="font-size:10.5px;color:var(--c-muted);text-transform:uppercase;font-weight:700">URL Destino</div>
                            ${
                              c.cta_url
                                ? `<a href="${esc(c.cta_url)}" target="_blank" rel="noopener noreferrer" class="mono" style="color:#93C5FD;font-size:11px;word-break:break-all">${esc(c.cta_url.slice(0, 68))}${c.cta_url.length > 68 ? '…' : ''}</a>`
                                : `<span style="color:var(--c-muted)">Sin URL externa</span>`
                            }
                            <div class="mono" style="font-size:10.5px;color:var(--c-muted);margin-top:2px">Creada: ${esc(fmtDate(c.created_at))}</div>
                          </div>
                        </div>

                        ${
                          c.admin_review_note || c.admin_reviewed_at
                            ? `<div style="padding:8px 11px;border-radius:7px;background:rgba(255,255,255,0.03);border:1px solid var(--c-border);font-size:11.5px;color:var(--c-ink-2)">
                                <strong>Dictamen Credo OS${c.reviewer_username ? ` (@${esc(c.reviewer_username)})` : ''}:</strong>
                                ${esc(c.admin_review_note || 'Revisado')}
                                ${c.admin_reviewed_at ? `<span class="mono" style="color:var(--c-muted)"> · ${esc(fmtDate(c.admin_reviewed_at))}</span>` : ''}
                              </div>`
                            : ''
                        }
                      </div>

                      <div class="core-actions-row" style="justify-content:flex-end;padding-top:8px;border-top:1px solid var(--c-border)">
                        <button type="button" class="action-pill" data-ad-edit="${c.id}">✎ Editar Anuncio</button>
                        ${
                          c.status === 'active'
                            ? `<button type="button" class="action-pill action-pill--gold" data-ad-pause="${c.id}">⏸ Pausar Entrega</button>`
                            : ''
                        }
                        ${
                          !isRejected
                            ? `<button type="button" class="action-pill action-pill--danger" data-ad-reject="${c.id}">✕ Rechazar con Motivo</button>`
                            : ''
                        }
                        ${
                          !isApproved || c.status !== 'active'
                            ? `<button type="button" class="${isPaidOrComped ? 'btn-gold' : 'action-pill action-pill--green'}" data-ad-approve="${c.id}" data-ad-paid="${isPaidOrComped ? '1' : '0'}">
                                ✓ ${isPaidOrComped ? 'Aprobar y Publicar en Feed' : 'Aprobar por Cortesía (Sin cobro)'}
                              </button>`
                            : ''
                        }
                      </div>
                    </div>
                  </article>`;
                })
                .join('')}
            </div>`
      }
    </div>
  `;

  $('refreshAdApprBtn')?.addEventListener('click', () => renderAdApprovalsView(vp));

  vp.querySelectorAll('a[data-route]').forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(a.dataset.route);
    })
  );

  vp.querySelectorAll('[data-ad-appr-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      state.adApprovalFilters.filter = b.dataset.adApprTab;
      renderAdApprovalsView(vp);
    })
  );

  $('adApprSearchForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.adApprovalFilters.q = $('adApprSearchInput')?.value?.trim() || '';
    renderAdApprovalsView(vp);
  });

  vp.querySelectorAll('[data-ad-approve]').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = Number(b.dataset.adApprove);
      const isPaid = b.dataset.adPaid === '1';
      if (!isPaid) {
        if (
          !confirm(
            'Esta campaña aún NO registra pago en Whop ni PayPal. ¿Deseas aprobarla y publicarla gratuitamente como Cortesía Institucional?'
          )
        ) {
          return;
        }
      }
      b.disabled = true;
      try {
        await api(`/campaigns/${id}/review`, {
          method: 'POST',
          body: {
            decision: 'approve',
            comp_if_unpaid: !isPaid,
            note: isPaid ? 'Aprobado y publicado por Credo Core OS' : 'Aprobado por Cortesía Institucional en Credo Core OS',
          },
        });
        toast(`Campaña #${id} aprobada y activa en el feed público`, 'ok');
        renderAdApprovalsView(vp);
      } catch (err) {
        toast(err.message, 'err');
        b.disabled = false;
      }
    })
  );

  vp.querySelectorAll('[data-ad-pause]').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = Number(b.dataset.adPause);
      b.disabled = true;
      try {
        await api(`/campaigns/${id}/review`, {
          method: 'POST',
          body: { decision: 'pause', note: 'Pausada temporalmente desde Credo Core OS' },
        });
        toast(`Campaña #${id} pausada`, 'info');
        renderAdApprovalsView(vp);
      } catch (err) {
        toast(err.message, 'err');
        b.disabled = false;
      }
    })
  );

  vp.querySelectorAll('[data-ad-reject]').forEach((b) =>
    b.addEventListener('click', () => {
      const c = campaigns.find((x) => x.id === Number(b.dataset.adReject));
      if (!c) return;
      const presets = [
        'El enlace de destino no pudo ser verificado o presenta riesgos para los usuarios.',
        'El contenido o imagen no cumple con las normas editoriales y comunitarias de Credo.',
        'La imagen o el texto promocional resulta confuso o engañoso. Por favor ajústalo.',
        'Contenido duplicado o categoría no permitida en el feed general.',
      ];
      openModal(
        `Rechazar Campaña #${c.id} · ${c.title || ''}`,
        `
        <form id="rejectCampForm" class="core-form">
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${presets
              .map(
                (p, idx) =>
                  `<button type="button" class="action-pill" data-rej-preset="${idx}">${esc(p.slice(0, 44))}…</button>`
              )
              .join('')}
          </div>
          <div class="core-field">
            <label for="rejCampNote">Motivo de rechazo (se enviará notificación al anunciante) *</label>
            <textarea id="rejCampNote" name="note" rows="3" required placeholder="Explica brevemente qué debe corregir o por qué fue rechazado…">${esc(c.admin_review_note || '')}</textarea>
          </div>
          <div class="core-actions-row" style="justify-content:flex-end">
            <button type="submit" class="btn-danger">Confirmar Rechazo y Bloquear del Feed</button>
          </div>
        </form>
      `,
        (body) => {
          body.querySelectorAll('[data-rej-preset]').forEach((chip) =>
            chip.addEventListener('click', () => {
              const ta = body.querySelector('#rejCampNote');
              if (ta) ta.value = presets[Number(chip.dataset.rejPreset)] || '';
            })
          );
          body.querySelector('#rejectCampForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const note = body.querySelector('#rejCampNote')?.value?.trim() || '';
            if (!note) return;
            try {
              await api(`/campaigns/${c.id}/review`, {
                method: 'POST',
                body: { decision: 'reject', note },
              });
              toast(`Campaña #${c.id} rechazada y anunciante notificado`, 'ok');
              closeModal();
              renderAdApprovalsView(vp);
            } catch (err) {
              toast(err.message, 'err');
            }
          });
        }
      );
    })
  );

  vp.querySelectorAll('[data-ad-edit]').forEach((b) =>
    b.addEventListener('click', () => {
      const c = campaigns.find((x) => x.id === Number(b.dataset.adEdit));
      if (!c) return;
      openModal(
        `Editar Campaña #${c.id} · ${c.title || ''}`,
        `
        <form id="editApprCampForm" class="core-form">
          <div class="core-field">
            <label>Título del Anuncio</label>
            <input name="title" required value="${esc(c.title || '')}" />
          </div>
          <div class="core-field">
            <label>Texto / Copy</label>
            <textarea name="body" rows="3">${esc(c.body || '')}</textarea>
          </div>
          <div class="core-form-grid">
            <div class="core-field">
              <label>URL Imagen / Video</label>
              <input name="media_url" value="${esc(c.media_url || '')}" />
            </div>
            <div class="core-field">
              <label>Texto Botón CTA</label>
              <input name="cta_label" value="${esc(c.cta_label || '')}" />
            </div>
          </div>
          <div class="core-field">
            <label>URL Destino CTA</label>
            <input name="cta_url" value="${esc(c.cta_url || '')}" class="mono" />
          </div>
          <div class="core-form-grid">
            <div class="core-field">
              <label>Estado Operativo</label>
              <select name="status">
                ${['pending_approval', 'active', 'paused', 'pending_payment', 'completed', 'rejected']
                  .map((s) => `<option value="${s}" ${c.status === s ? 'selected' : ''}>${s}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="core-field">
              <label>Estado Pago</label>
              <select name="payment_status">
                ${['paid', 'comped', 'unpaid', 'refunded']
                  .map((s) => `<option value="${s}" ${c.payment_status === s ? 'selected' : ''}>${s}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="core-field">
              <label>Alcance Asignado</label>
              <input name="impressions_allocated" type="number" min="500" value="${Number(c.impressions_allocated || 500)}" class="mono" />
            </div>
          </div>
          <div class="core-field">
            <label>Nota de Revisión Credo OS</label>
            <input name="admin_review_note" value="${esc(c.admin_review_note || '')}" />
          </div>
          <div class="core-actions-row" style="justify-content:flex-end">
            <button type="submit" class="btn-gold">Guardar Cambios (Requiere Step-Up 2FA)</button>
          </div>
        </form>
      `,
        (body) => {
          body.querySelector('#editApprCampForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            try {
              await api(`/campaigns/${c.id}`, {
                method: 'PATCH',
                body: {
                  title: fd.get('title'),
                  body: fd.get('body'),
                  media_url: fd.get('media_url'),
                  cta_label: fd.get('cta_label'),
                  cta_url: fd.get('cta_url'),
                  status: fd.get('status'),
                  payment_status: fd.get('payment_status'),
                  impressions_allocated: Number(fd.get('impressions_allocated') || 500),
                  admin_review_note: fd.get('admin_review_note'),
                },
              });
              toast(`Campaña #${c.id} actualizada`, 'ok');
              closeModal();
              renderAdApprovalsView(vp);
            } catch (err) {
              toast(err.message, 'err');
            }
          });
        }
      );
    })
  );
}

/* ==================== MODULE 3: USERS GOD MODE + PLAN BYPASS + CÉDULA REQUESTS ==================== */

function openQuickPlanModal(user, onSaved) {
  openModal(
    `Credo One & Insignias · @${user.username}`,
    `
    <form id="quickPlanForm" class="core-form">
      <div class="core-alert">Bypass Manual Super-Admin: otorga o revoca cualquier suscripción de Credo One sin cobro PayPal y queda auditado.</div>
      <div class="core-form-grid">
        <div class="core-field">
          <label>Plan Activo</label>
          <select name="plan_sku">
            <option value="" ${!user.active_plan_sku ? 'selected' : ''}>Free (Revocar Credo One)</option>
            <option value="user_one_plus" ${user.active_plan_sku === 'user_one_plus' ? 'selected' : ''}>Credo One+ (Personal)</option>
            <option value="user_one_pro" ${user.active_plan_sku === 'user_one_pro' ? 'selected' : ''}>Credo One Pro (Personal)</option>
            <option value="biz_one_plus" ${user.active_plan_sku === 'biz_one_plus' ? 'selected' : ''}>Business One+</option>
            <option value="biz_one_pro" ${user.active_plan_sku === 'biz_one_pro' ? 'selected' : ''}>Business One Pro</option>
            <option value="biz_one_enterprise" ${user.active_plan_sku === 'biz_one_enterprise' ? 'selected' : ''}>Business One Enterprise</option>
          </select>
        </div>
        <div class="core-field">
          <label>Vence el (vacío = Vitalicio / Perpetuo)</label>
          <input name="expires_at" type="date" value="${user.plan_expires_at ? new Date(user.plan_expires_at).toISOString().slice(0, 10) : ''}" />
        </div>
      </div>

      <div class="core-form-grid">
        <div class="core-field">
          <label>Estilo de Avatar</label>
          <select name="avatar_style">
            <option value="circle" ${(user.avatar_style || 'circle') === 'circle' ? 'selected' : ''}>Círculo Estándar</option>
            <option value="squircle_blue" ${user.avatar_style === 'squircle_blue' ? 'selected' : ''}>Squircle Zafiro</option>
            <option value="squircle_gold" ${user.avatar_style === 'squircle_gold' ? 'selected' : ''}>Squircle Dorado</option>
          </select>
        </div>
        <div class="core-field">
          <label>Delta Impresiones Studio (+/-)</label>
          <input name="impressions_delta" type="number" value="0" class="mono" />
        </div>
      </div>

      <div class="core-form-grid">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
          <input type="checkbox" name="verified_badge" ${user.verification_status === 'verified' ? 'checked' : ''} /> Insignia Verificado
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
          <input type="checkbox" name="one_badge" ${user.one_badge ? 'checked' : ''} /> Insignia Credo One
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
          <input type="checkbox" name="is_cto" ${user.is_cto ? 'checked' : ''} /> Insignia Exclusiva CTO
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
          <input type="checkbox" name="is_ceo" ${user.is_ceo ? 'checked' : ''} /> Insignia Exclusiva DA (Dirección Administrativa)
        </label>
      </div>

      <div class="core-field">
        <label>Motivo / Nota de Auditoría</label>
        <input name="note" placeholder="Cortesía ejecutiva, alianza parroquial, patrocinador…" />
      </div>

      <div class="core-actions-row" style="justify-content:flex-end">
        <button type="submit" class="btn-gold">Aplicar Credo One / Insignias</button>
      </div>
    </form>
  `,
    (body) => {
      body.querySelector('#quickPlanForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        try {
          await api(`/users/${user.id}/plan`, {
            method: 'POST',
            body: {
              plan_sku: String(fd.get('plan_sku') || ''),
              expires_at: fd.get('expires_at') ? new Date(`${fd.get('expires_at')}T23:59:59Z`).toISOString() : null,
              avatar_style: fd.get('avatar_style'),
              impressions_delta: Number(fd.get('impressions_delta') || 0),
              verified_badge: fd.get('verified_badge') === 'on',
              one_badge: fd.get('one_badge') === 'on',
              is_cto: fd.get('is_cto') === 'on',
              is_ceo: fd.get('is_ceo') === 'on',
              note: fd.get('note'),
            },
          });
          toast('Plan e insignias actualizados con éxito', 'ok');
          closeModal();
          if (onSaved) onSaved();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    }
  );
}

function openModerateModal(user, onSaved) {
  openModal(
    `Sancionar / Moderar · @${user.username}`,
    `
    <form id="modUserForm" class="core-form">
      <div class="core-field">
        <label>Acción disciplinaria</label>
        <select name="action">
          <option value="warn">Enviar Advertencia Oficial (Push/In-App)</option>
          <option value="mute">Silenciar (No puede publicar ni comentar)</option>
          <option value="shadowban">Shadowban (Sus posts solo los ve él)</option>
          <option value="suspend">Suspensión Temporal (Bloquea acceso)</option>
          <option value="ban">Baneo Permanente</option>
          <option value="restore">Restaurar Cuenta (Quitar sanciones)</option>
        </select>
      </div>
      <div class="core-form-grid">
        <div class="core-field">
          <label>Duración (horas, para Mute / Suspensión)</label>
          <input name="hours" type="number" min="1" value="24" class="mono" />
        </div>
        <div class="core-field">
          <label>Opciones Adicionales</label>
          <div style="display:flex;flex-direction:column;gap:6px;padding-top:4px">
            <label style="display:flex;align-items:center;gap:6px;text-transform:none;font-weight:500;color:var(--c-ink-2)">
              <input type="checkbox" name="ban_ip" /> Bloquear también su última IP (${esc(user.last_ip || 'N/A')})
            </label>
            <label style="display:flex;align-items:center;gap:6px;text-transform:none;font-weight:500;color:var(--c-ink-2)">
              <input type="checkbox" name="hide_content" /> Ocultar todas sus publicaciones
            </label>
          </div>
        </div>
      </div>
      <div class="core-field">
        <label>Motivo (visible para advertencias y auditoría)</label>
        <textarea name="reason" rows="2" required placeholder="Describe el motivo de la medida…"></textarea>
      </div>
      <div class="core-actions-row" style="justify-content:flex-end">
        <button type="submit" class="btn-danger">Ejecutar Acción</button>
      </div>
    </form>
  `,
    (body) => {
      body.querySelector('#modUserForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        try {
          await api(`/users/${user.id}/moderate`, {
            method: 'POST',
            body: {
              action: fd.get('action'),
              hours: Number(fd.get('hours') || 24),
              reason: fd.get('reason'),
              ban_ip: fd.get('ban_ip') === 'on',
              hide_content: fd.get('hide_content') === 'on',
            },
          });
          toast('Acción de moderación ejecutada', 'ok');
          closeModal();
          if (onSaved) onSaved();
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    }
  );
}

async function impersonateUser(userId) {
  try {
    const res = await api(`/users/${userId}/impersonate`, { method: 'POST' });
    if (res.url) {
      window.open(res.url, '_blank', 'noopener');
      toast(`Sesión fantasma abierta como @${res.username}`, 'ok');
    }
  } catch (err) {
    toast(err.message, 'err');
  }
}

function openObliterateUserModal(user, onDeleted) {
  if (!user) return;
  if (user.is_cto || user.is_ceo || Number(user.id) === Number(state.admin?.id)) {
    toast('No puedes eliminar cuentas ejecutivas ni tu propia cuenta.', 'err');
    return;
  }
  const uname = String(user.username || '').trim();
  openModal(
    'Eliminar Usuario y Toda su Existencia',
    `
    <form id="obliterateUserForm" class="core-form">
      <div class="core-alert core-alert--err">
        <strong>Acción irreversible (borrado total):</strong> Vas a eliminar permanentemente a
        <strong>@${esc(uname)}</strong> (${esc(user.full_name || 'Sin nombre')}, #${user.id}${user.email ? ` · ${esc(user.email)}` : ''}).
      </div>
      <div style="font-size:12.5px;color:var(--c-ink-2);line-height:1.5">
        Se borrarán de raíz y sin recuperación posible:
        <ul style="margin:6px 0 0;padding-left:18px;display:flex;flex-direction:column;gap:4px">
          <li>Cuenta, perfil, seguidores, asignaciones y sesiones activas.</li>
          <li>Publicaciones, historias, comentarios, reacciones, oraciones y mensajes privados.</li>
          <li>Archivos multimedia en el almacenamiento 4TB Edge (avatar, portada, videos, fotos).</li>
          <li>Foto de cédula, selfie y registros biométricos de verificación.</li>
          <li>Firmas T&amp;C, códigos OTP, solicitudes de registro, organizaciones, campañas e historial de IPs.</li>
        </ul>
      </div>
      <div class="core-field">
        <label for="obliterateConfirmInput">Escribe <strong class="mono">ELIMINAR</strong> o <strong class="mono">@${esc(uname)}</strong> para confirmar</label>
        <input id="obliterateConfirmInput" name="confirm" type="text" required autocomplete="off" spellcheck="false" placeholder="ELIMINAR" />
      </div>
      <div id="obliterateErr" class="core-alert core-alert--err" hidden role="alert"></div>
      <div class="core-actions-row" style="justify-content:flex-end">
        <button type="button" class="btn-ghost" id="obliterateCancelBtn">Cancelar</button>
        <button type="submit" class="btn-danger" id="obliterateSubmitBtn">Eliminar Existencia Permanentemente</button>
      </div>
    </form>
  `,
    (body) => {
      body.querySelector('#obliterateCancelBtn')?.addEventListener('click', closeModal);
      body.querySelector('#obliterateUserForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const rawVal = String(body.querySelector('#obliterateConfirmInput')?.value || '').trim();
        const norm = rawVal.toLowerCase();
        const errEl = body.querySelector('#obliterateErr');
        const subBtn = body.querySelector('#obliterateSubmitBtn');
        if (errEl) errEl.hidden = true;

        const validMatch =
          rawVal.toUpperCase() === 'ELIMINAR' ||
          norm === uname.toLowerCase() ||
          norm === `@${uname.toLowerCase()}`;
        if (!validMatch) {
          if (errEl) {
            errEl.textContent = `Debes escribir exactamente ELIMINAR o @${uname}.`;
            errEl.hidden = false;
          }
          return;
        }

        if (subBtn) {
          subBtn.disabled = true;
          subBtn.textContent = 'Eliminando existencia completa…';
        }
        try {
          const res = await api(`/users/${user.id}`, { method: 'DELETE' });
          closeModal();
          toast(
            `✓ @${uname} eliminado por completo (${res.stats?.edge_files_deleted || 0} archivos Edge borrados).`,
            'ok'
          );
          if (onDeleted) onDeleted(res);
        } catch (err) {
          if (errEl) {
            errEl.textContent = err.message || 'No se pudo eliminar al usuario.';
            errEl.hidden = false;
          }
          if (subBtn) {
            subBtn.disabled = false;
            subBtn.textContent = 'Eliminar Existencia Permanentemente';
          }
        }
      });
      body.querySelector('#obliterateConfirmInput')?.focus();
    }
  );
}

async function renderUsersView(vp) {
  const tab = state.activeTabs.users || 'directory';
  const f = state.userFilters;
  const qs = new URLSearchParams();
  if (f.q) qs.set('q', f.q);
  if (f.plan) qs.set('plan', f.plan);
  if (f.status) qs.set('status', f.status);
  if (f.age_group) qs.set('age_group', f.age_group);

  const [usersRes, reqsRes] = await Promise.all([
    api(`/users?${qs.toString()}`),
    api('/registration-requests'),
  ]);
  const users = usersRes.users || [];
  const ageBreakdown = usersRes.age_breakdown || null;
  const requests = reqsRes.requests || [];
  const pendingReqs = requests.filter((r) => r.status === 'pending').length;

  const ageBreakdownHtml = ageBreakdown
    ? `
      <div style="margin:12px 0 14px;padding:12px 14px;border-radius:12px;border:1px solid var(--c-border);background:rgba(255,255,255,0.02)">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <div style="font-size:12px;font-weight:700;letter-spacing:0.03em;color:var(--c-ink)">
            CLASIFICACIÓN DEMOGRÁFICA POR RANGO DE EDAD
          </div>
          <div class="mono" style="font-size:11.5px;color:var(--c-muted)">
            Clasificados: <strong style="color:var(--c-ink)">${fmtNum(ageBreakdown.classified_users)}</strong> / ${fmtNum(ageBreakdown.total_users)}${ageBreakdown.avg_age !== null && ageBreakdown.avg_age !== undefined ? ` · Promedio: <strong style="color:var(--c-ink)">${esc(ageBreakdown.avg_age)} años</strong>` : ''}
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="action-pill ${!f.age_group ? 'action-pill--primary' : ''}" data-age-filter="">
            Todos (${fmtNum(ageBreakdown.total_users)})
          </button>
          ${(ageBreakdown.groups || [])
            .map(
              (g) => `
            <button type="button" class="action-pill ${f.age_group === g.code ? 'action-pill--primary' : ''}" data-age-filter="${esc(g.code)}" title="${esc(g.label)}: ${fmtNum(g.count)} usuarios (${esc(g.pct)}%)">
              ${esc(g.label)}: <strong>${fmtNum(g.count)}</strong> <span class="mono" style="opacity:0.75">(${esc(g.pct)}%)</span>
            </button>`
            )
            .join('')}
        </div>
      </div>`
    : '';

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Usuarios God Mode &amp; Solicitudes de Cédula</h2>
        <p>Control total sobre cuentas, cédulas descifradas, planes Credo One, insignias, sanciones e impersonación.</p>
      </div>
    </div>

    <div class="core-panel">
      <div class="core-tabs">
        <button type="button" class="core-tab ${tab === 'directory' ? 'is-active' : ''}" data-u-tab="directory">Padrón de Usuarios (${users.length})</button>
        <button type="button" class="core-tab ${tab === 'requests' ? 'is-active' : ''}" data-u-tab="requests">Solicitudes Cédula / Clero (${pendingReqs} pendientes)</button>
      </div>

      ${
        tab === 'directory'
          ? `
        ${ageBreakdownHtml}
        <form id="usersFilterForm" class="core-filter-bar">
          <input name="q" type="search" value="${esc(f.q)}" placeholder="Nombre, @usuario, email, teléfono, cédula o IP…" style="flex:1;min-width:220px" />
          <select name="age_group" aria-label="Filtrar por rango de edad">
            <option value="">Todas las edades</option>
            <option value="13_17" ${f.age_group === '13_17' ? 'selected' : ''}>Adolescentes (13–17)</option>
            <option value="18_25" ${f.age_group === '18_25' ? 'selected' : ''}>Jóvenes (18–25)</option>
            <option value="26_35" ${f.age_group === '26_35' ? 'selected' : ''}>Jóvenes Adultos (26–35)</option>
            <option value="36_49" ${f.age_group === '36_49' ? 'selected' : ''}>Adultos (36–49)</option>
            <option value="50_64" ${f.age_group === '50_64' ? 'selected' : ''}>Adultos Mayores (50–64)</option>
            <option value="65_plus" ${f.age_group === '65_plus' ? 'selected' : ''}>Envejecientes (65+)</option>
            <option value="unknown" ${f.age_group === 'unknown' ? 'selected' : ''}>Sin edad</option>
          </select>
          <select name="plan">
            <option value="">Todos los planes</option>
            <option value="free" ${f.plan === 'free' ? 'selected' : ''}>Solo Free</option>
            <option value="credo_one" ${f.plan === 'credo_one' ? 'selected' : ''}>Cualquier Credo One</option>
            <option value="user_one_plus" ${f.plan === 'user_one_plus' ? 'selected' : ''}>Credo One+</option>
            <option value="user_one_pro" ${f.plan === 'user_one_pro' ? 'selected' : ''}>Credo One Pro</option>
            <option value="biz_one_plus" ${f.plan === 'biz_one_plus' ? 'selected' : ''}>Business One+</option>
            <option value="biz_one_pro" ${f.plan === 'biz_one_pro' ? 'selected' : ''}>Business One Pro</option>
            <option value="biz_one_enterprise" ${f.plan === 'biz_one_enterprise' ? 'selected' : ''}>Enterprise</option>
          </select>
          <select name="status">
            <option value="">Todos los estados</option>
            <option value="active" ${f.status === 'active' ? 'selected' : ''}>Activos</option>
            <option value="muted" ${f.status === 'muted' ? 'selected' : ''}>Silenciados</option>
            <option value="shadowbanned" ${f.status === 'shadowbanned' ? 'selected' : ''}>Shadowbanned</option>
            <option value="suspended" ${f.status === 'suspended' ? 'selected' : ''}>Suspendidos</option>
            <option value="banned" ${f.status === 'banned' ? 'selected' : ''}>Baneados</option>
          </select>
          <button type="submit" class="btn-primary">Filtrar</button>
        </form>

        <div class="core-table-wrap">
          <table class="core-table">
            <thead>
              <tr><th>Usuario</th><th>Cédula / Contacto</th><th>Plan</th><th>Estado</th><th>Última IP</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              ${
                users.length
                  ? users
                      .map((u) => {
                        const modSt = u.moderation_status && u.moderation_status !== 'active' ? u.moderation_status : u.account_status || 'active';
                        const badges = [
                          u.is_cto ? '<span class="led-badge led-badge--gold">CTO</span>' : '',
                          u.is_ceo ? '<span class="led-badge led-badge--gold" title="Dirección Administrativa">DA</span>' : '',
                          u.role === 'super_admin' ? '<span class="led-badge led-badge--red">SUPER</span>' : '',
                          u.security_tier === 'prereg_basic'
                            ? `<span class="led-badge led-badge--gold" title="Pre-registro fácil de lanzamiento">Pre-registro</span>`
                            : '',
                          u.age_group && u.age_group !== 'unknown'
                            ? `<span class="led-badge" title="Clasificación demográfica automática por rango de edad">${u.age ? `${esc(u.age)} años · ` : ''}${esc(u.age_group_label || u.age_group)}</span>`
                            : '',
                          Number(u.face_points_count || 0) >= 50 && u.face_mesh_hash
                            ? `<span class="led-badge led-badge--green mono" title="Modelo facial 50 puntos cifrado AES-256-GCM + HMAC-SHA256">✓ 50 pts · ${esc(String(u.face_mesh_hash).slice(0, 8))}…</span>`
                            : '',
                          u.last_terms_hash
                            ? `<span class="led-badge led-badge--green mono" title="Firma T&amp;C HMAC-SHA256 verificada · IP ${esc(u.last_terms_ip || '—')} · ${esc(u.last_terms_country || '')} · ${esc(fmtDate(u.last_terms_at))}">✓ HASH ${esc(u.last_terms_hash.slice(0, 10))}…</span>`
                            : u.terms_accepted_at
                            ? `<span class="led-badge mono" title="Aceptación T&amp;C previa">T&amp;C ${esc(u.terms_accepted_version || '')}</span>`
                            : '',
                        ].join(' ');
                        return `
                  <tr>
                    <th scope="row">
                      <a href="/diosesmiguia/users/${u.id}" data-route="/diosesmiguia/users/${u.id}" style="text-decoration:none;color:var(--c-ink)">
                        <strong>${esc(u.full_name)}</strong>
                        <div class="mono" style="font-size:11px;color:var(--c-muted)">@${esc(u.username)} · #${u.id} · ${esc(u.ecclesiastical_rank || 'laico')}</div>
                      </a>
                      <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">${badges}</div>
                    </th>
                    <td data-label="Cédula">
                      <div class="mono">${esc(u.cedula || 'Sin cédula')}</div>
                      <div style="font-size:11px;color:var(--c-muted)">${esc(u.email)} ${u.phone ? `· ${esc(u.phone)}` : ''}</div>
                    </td>
                    <td data-label="Plan">${planBadge(u.active_plan_sku)}</td>
                    <td data-label="Estado">${statusBadge(modSt)}</td>
                    <td data-label="IP" class="mono">${esc(u.last_ip || '—')}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <a href="/diosesmiguia/users/${u.id}" data-route="/diosesmiguia/users/${u.id}" class="action-pill action-pill--primary">Expediente</a>
                        <button type="button" class="action-pill action-pill--gold" data-u-plan="${u.id}">Plan/Credo</button>
                        <button type="button" class="action-pill action-pill--danger" data-u-mod="${u.id}">Sanción</button>
                        <button type="button" class="action-pill" data-u-imp="${u.id}">Impersonar</button>
                        ${
                          !u.is_cto && !u.is_ceo && Number(u.id) !== Number(state.admin?.id)
                            ? `<button type="button" class="action-pill action-pill--danger" data-u-nuke="${u.id}" title="Eliminar usuario y borrar toda su existencia">Eliminar todo</button>`
                            : ''
                        }
                      </div>
                    </td>
                  </tr>`;
                      })
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:24px">No se encontraron usuarios con esos filtros.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'whop_webhooks'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>Evento Whop</th><th>Event ID</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (whopWhRes.events || []).length
                  ? whopWhRes.events
                      .map(
                        (w) => `
                  <tr>
                    <th scope="row" class="mono">${esc(fmtDate(w.created_at))}</th>
                    <td data-label="Tipo" class="mono">${esc(w.event_type)}</td>
                    <td data-label="Event ID" class="mono">${esc(w.whop_event_id || `#${w.id}`)}</td>
                    <td data-label="Estado">${statusBadge(w.status)} ${w.error_message ? `<div style="font-size:11px;color:var(--c-red)">${esc(w.error_message)}</div>` : ''}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill" data-whop-view="${w.id}">Ver JSON</button>
                        <button type="button" class="action-pill action-pill--gold" data-whop-replay="${w.id}">Reprocesar</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Aún no se han recibido webhooks de Whop. URL: <code>https://credoapp.tech/api/webhooks/whop</code></td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead>
              <tr><th>Solicitante</th><th>Cédula vs Padrón Oficial</th><th>Rango / Cargo</th><th>Estado</th><th>Fecha / IP</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              ${
                requests.length
                  ? requests
                      .map(
                        (r) => `
                  <tr>
                    <th scope="row">
                      <div>${esc(r.title_prefix ? `${r.title_prefix} ` : '')}${esc(r.full_name)}</div>
                      <div class="mono" style="font-size:11px;color:var(--c-muted)">${esc(r.email)} · ${esc(r.phone || 'Sin tel')}</div>
                    </th>
                    <td data-label="Cédula">
                      <div class="mono"><strong>${esc(r.cedula || '—')}</strong> ${r.id_document_country ? `<span class="led-badge">${esc(r.id_document_country)}</span>` : ''} ${r.cedula_verified_source ? `<span class="led-badge">${esc(r.cedula_verified_source)}</span>` : ''}</div>
                      <div style="font-size:11px;color:${r.face_verified ? 'var(--c-green)' : r.cedula_name_matched ? 'var(--c-green)' : 'var(--c-amber)'}">
                        ${r.face_verified ? `✓ Biometría facial (${r.face_match_pct || 0}%)` : r.cedula_official_name ? `Depurado: ${esc(r.cedula_official_name)}` : 'Revisión manual'}
                      </div>
                      ${
                        r.cedula_photo_id
                          ? `<button type="button" class="action-pill action-pill--gold" style="margin-top:4px" data-view-ced-photo="${r.cedula_photo_id}" data-view-ced-selfie="${r.has_selfie ? '1' : '0'}" data-view-ced-face-pct="${r.face_match_pct || ''}" data-view-ced-name="${esc(r.full_name)}" data-view-ced-ocr="${esc(r.cedula_ocr_text || '')}">Ver Foto ID ${r.has_selfie ? '+ Selfie' : ''}</button>`
                          : ''
                      }
                    </td>
                    <td data-label="Rango">
                      <div>${esc(r.ecclesiastical_rank || r.request_kind)}</div>
                      <div style="font-size:11px;color:var(--c-muted)">${esc(r.current_office_title || '')}</div>
                    </td>
                    <td data-label="Estado">${statusBadge(r.status)}</td>
                    <td data-label="Fecha / IP" class="mono">${esc(fmtDate(r.created_at))}<div style="font-size:11px;color:var(--c-muted)">${esc(r.ip_address || '—')}</div></td>
                    <td data-label="Acciones">
                      ${
                        r.status === 'pending'
                          ? `<div class="core-table-actions">
                              <button type="button" class="action-pill action-pill--green" data-req-approve="${r.id}">Aprobar</button>
                              <button type="button" class="action-pill action-pill--danger" data-req-reject="${r.id}">Rechazar</button>
                            </div>`
                          : `<span class="mono" style="font-size:11px;color:var(--c-muted)">${esc(r.review_note || r.status)}</span>`
                      }
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:24px">Sin solicitudes de registro.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
      }
    </div>
  `;

  vp.querySelectorAll('[data-view-ced-photo]').forEach((b) =>
    b.addEventListener('click', () => {
      const pid = b.dataset.viewCedPhoto;
      const hasSelfie = b.dataset.viewCedSelfie === '1';
      const facePct = b.dataset.viewCedFacePct || '';
      const nm = b.dataset.viewCedName || 'Solicitante';
      const ocr = b.dataset.viewCedOcr || '';
      openModal(
        `Verificación Privada de Identidad · ${nm}`,
        `
        <div style="display:flex;flex-direction:column;gap:12px">
          ${facePct ? `<div class="led-badge led-badge--green" style="align-self:flex-start"><i class="led led--green"></i>Coincidencia biométrica facial: ${esc(facePct)}%</div>` : ''}
          <div style="display:grid;grid-template-columns:${hasSelfie ? '1fr 1fr' : '1fr'};gap:10px">
            <div>
              <div style="font-size:11px;font-weight:700;color:var(--c-muted);margin-bottom:4px">DOCUMENTO DE IDENTIDAD</div>
              <img src="/api/admin/cedula-photo/${encodeURIComponent(pid)}" alt="Documento de ${esc(nm)}" style="width:100%;max-height:360px;object-fit:contain;border-radius:8px;border:1px solid var(--c-border);background:#000" />
            </div>
            ${hasSelfie ? `
            <div>
              <div style="font-size:11px;font-weight:700;color:var(--c-muted);margin-bottom:4px">SELFIE DE COMPROBACIÓN</div>
              <img src="/api/admin/cedula-selfie/${encodeURIComponent(pid)}" alt="Selfie de ${esc(nm)}" style="width:100%;max-height:360px;object-fit:contain;border-radius:8px;border:1px solid var(--c-border);background:#000" />
            </div>` : ''}
          </div>
          ${ocr ? `<div><div style="font-size:11px;font-weight:700;color:var(--c-muted);margin-bottom:4px">TEXTO DETECTADO POR OCR LOCAL</div><pre class="core-pre">${esc(ocr)}</pre></div>` : ''}
        </div>
      `
      );
    })
  );

  vp.querySelectorAll('[data-u-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      state.activeTabs.users = b.dataset.uTab;
      renderUsersView(vp);
    })
  );

  vp.querySelectorAll('[data-age-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      state.userFilters.age_group = String(b.dataset.ageFilter || '');
      renderUsersView(vp);
    })
  );

  $('usersFilterForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    state.userFilters = {
      q: String(fd.get('q') || '').trim(),
      plan: String(fd.get('plan') || ''),
      status: String(fd.get('status') || ''),
      age_group: String(fd.get('age_group') || ''),
    };
    renderUsersView(vp);
  });

  vp.querySelectorAll('[data-u-plan]').forEach((b) =>
    b.addEventListener('click', () => {
      const u = users.find((x) => x.id === Number(b.dataset.uPlan));
      if (u) openQuickPlanModal(u, () => renderUsersView(vp));
    })
  );
  vp.querySelectorAll('[data-u-mod]').forEach((b) =>
    b.addEventListener('click', () => {
      const u = users.find((x) => x.id === Number(b.dataset.uMod));
      if (u) openModerateModal(u, () => renderUsersView(vp));
    })
  );
  vp.querySelectorAll('[data-u-imp]').forEach((b) =>
    b.addEventListener('click', () => impersonateUser(Number(b.dataset.uImp)))
  );
  vp.querySelectorAll('[data-u-nuke]').forEach((b) =>
    b.addEventListener('click', () => {
      const u = users.find((x) => x.id === Number(b.dataset.uNuke));
      if (u) openObliterateUserModal(u, () => renderUsersView(vp));
    })
  );
  vp.querySelectorAll('[data-req-approve]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/registration-requests/${b.dataset.reqApprove}/approve`, { method: 'POST', body: {} });
        toast('Solicitud aprobada y cuenta activada', 'ok');
        renderUsersView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
  vp.querySelectorAll('[data-req-reject]').forEach((b) =>
    b.addEventListener('click', async () => {
      const note = prompt('Motivo del rechazo (opcional):', 'Datos o cédula no verificables');
      if (note === null) return;
      try {
        await api(`/registration-requests/${b.dataset.reqReject}/reject`, { method: 'POST', body: { note } });
        toast('Solicitud rechazada', 'ok');
        renderUsersView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

/* ==================== USER 360° DOSSIER (/diosesmiguia/users/:id) ==================== */

async function renderUserDossierView(vp, userId) {
  const data = await api(`/users/${userId}`);
  const u = data.user;
  const tab = state.activeTabs.dossier || 'profile';
  const modSt = u.moderation_status && u.moderation_status !== 'active' ? u.moderation_status : u.account_status || 'active';

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <a href="/diosesmiguia/users" data-route="/diosesmiguia/users" class="action-pill">← Volver al Padrón</a>
          <h2>${esc(u.full_name)} <span class="mono" style="font-size:14px;color:var(--c-muted)">@${esc(u.username)} · #${u.id}</span></h2>
          ${planBadge(u.active_plan_sku)}
          ${statusBadge(modSt)}
          ${u.age_group && u.age_group !== 'unknown' ? `<span class="led-badge">${u.age ? `${esc(u.age)} años · ` : ''}${esc(u.age_group_label || u.age_group)}</span>` : ''}
        </div>
        <p class="mono">Cédula: ${esc(u.cedula || 'Sin cédula')} ${u.cedula_official_name ? `(${esc(u.cedula_official_name)})` : ''} ${u.cedula_verified_source ? `· Fuente: ${esc(u.cedula_verified_source)}` : ''} · Última IP: ${esc(u.last_ip || '—')} · Registro: ${esc(fmtDate(u.created_at))}</p>
        ${
          u.last_terms_hash
            ? `<div style="margin-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                 <span class="led-badge led-badge--green mono"><i class="led led--green"></i>FIRMA T&amp;C CONFIRMADA (HMAC-SHA256)</span>
                 <code class="mono" style="font-size:11.5px;color:var(--c-ink-2);user-select:all">${esc(u.last_terms_hash)}</code>
                 <span class="mono" style="font-size:11.5px;color:var(--c-muted)">Lugar/IP: ${esc([u.last_terms_country, u.last_terms_ip].filter(Boolean).join(' · ') || '—')} · ${esc(fmtDate(u.last_terms_at))}</span>
               </div>`
            : ''
        }
      </div>
      <div class="core-actions-row">
        ${u.cedula_photo_id ? `<button type="button" class="btn-ghost" id="dosCedPhotoBtn">Ver Foto Cédula</button>` : ''}
        <button type="button" class="btn-gold" id="dosPlanBtn">Otorgar Credo One / Insignias</button>
        <button type="button" class="btn-primary" id="dosImpBtn">Impersonar Cuenta ↗</button>
        <button type="button" class="btn-ghost" id="dosLogoutBtn">Forzar Logout</button>
        <button type="button" class="btn-danger" id="dosModBtn">Sancionar</button>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi"><div class="core-kpi-lbl">Publicaciones</div><div class="core-kpi-val mono">${fmtNum(data.posts?.length)}</div><div class="core-kpi-sub mono">${fmtNum(data.videos?.length)} videos</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl">Seguidores</div><div class="core-kpi-val mono">${fmtNum(u.followers_count)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl">IPs Registradas</div><div class="core-kpi-val mono">${fmtNum(data.ip_history?.length)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl">Pagos / Reportes</div><div class="core-kpi-val mono">${fmtNum(data.transactions?.length)} / ${fmtNum(data.reports?.length)}</div></div>
    </div>

    <div class="core-panel">
      <div class="core-tabs">
        <button type="button" class="core-tab ${tab === 'profile' ? 'is-active' : ''}" data-d-tab="profile">Editor Total de Perfil</button>
        <button type="button" class="core-tab ${tab === 'legal' ? 'is-active' : ''}" data-d-tab="legal">Firmas Legales Hash (${data.legal_signatures?.length || 0})</button>
        <button type="button" class="core-tab ${tab === 'posts' ? 'is-active' : ''}" data-d-tab="posts">Posts &amp; Media (${data.posts?.length || 0})</button>
        <button type="button" class="core-tab ${tab === 'ips' ? 'is-active' : ''}" data-d-tab="ips">Historial IPs (${data.ip_history?.length || 0})</button>
        <button type="button" class="core-tab ${tab === 'billing' ? 'is-active' : ''}" data-d-tab="billing">Suscripciones &amp; Pagos (${data.transactions?.length || 0})</button>
      </div>

      ${
        tab === 'profile'
          ? `
        <form id="dosProfileForm" class="core-form">
          <div class="core-form-grid">
            <div class="core-field"><label>Nombre Completo</label><input name="full_name" value="${esc(u.full_name || '')}" required /></div>
            <div class="core-field"><label>Username (@)</label><input name="username" value="${esc(u.username || '')}" required class="mono" /></div>
            <div class="core-field"><label>Correo Electrónico</label><input name="email" type="email" value="${esc(u.email || '')}" required /></div>
            <div class="core-field"><label>Teléfono</label><input name="phone" value="${esc(u.phone || '')}" class="mono" /></div>
            <div class="core-field"><label>Edad (clasificación automática)</label><input name="age" type="number" min="13" max="120" value="${esc(u.age ?? '')}" placeholder="Ej. 68" class="mono" /></div>
          </div>
          <div class="core-form-grid">
            <div class="core-field"><label>Rango Eclesiástico</label><input name="ecclesiastical_rank" value="${esc(u.ecclesiastical_rank || '')}" /></div>
            <div class="core-field"><label>Cargo / Parroquia</label><input name="current_office_title" value="${esc(u.current_office_title || '')}" /></div>
            <div class="core-field"><label>País (ISO)</label><input name="country_code" value="${esc(u.country_code || 'DO')}" class="mono" /></div>
            <div class="core-field">
              <label>Rol en Plataforma</label>
              <select name="role">
                <option value="user" ${(u.role || 'user') === 'user' ? 'selected' : ''}>Usuario</option>
                <option value="moderator" ${u.role === 'moderator' ? 'selected' : ''}>Moderador</option>
                <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option>
                <option value="super_admin" ${u.role === 'super_admin' ? 'selected' : ''}>Super Admin</option>
              </select>
            </div>
          </div>
          <div class="core-form-grid">
            <div class="core-field"><label>URL Avatar</label><input name="avatar_url" value="${esc(u.avatar_url || '')}" /></div>
            <div class="core-field"><label>URL Portada</label><input name="cover_url" value="${esc(u.cover_url || '')}" /></div>
            <div class="core-field"><label>Sitio Web</label><input name="website_url" value="${esc(u.website_url || '')}" /></div>
            <div class="core-field"><label>Nueva Contraseña (opcional, mín 8 car.)</label><input name="new_password" type="password" placeholder="Dejar vacío para no cambiar" /></div>
          </div>
          <div class="core-field"><label>Biografía</label><textarea name="bio" rows="3">${esc(u.bio || '')}</textarea></div>
          <div class="core-field"><label>Lema / Motto</label><input name="motto" value="${esc(u.motto || '')}" /></div>
          <div class="core-actions-row" style="justify-content:space-between">
            <button type="button" class="btn-danger" id="dosDeleteUserBtn">Eliminar Usuario y Toda su Existencia</button>
            <button type="submit" class="btn-primary">Guardar Cambios del Perfil</button>
          </div>
        </form>`
          : tab === 'legal'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Verificación</th><th>Clave Cifrada en Hash (HMAC-SHA256)</th><th>Acción</th><th>Lugar / IP</th><th>Versión T&amp;C</th><th>Fecha Exacta</th></tr></thead>
            <tbody>
              ${
                (data.legal_signatures || []).length
                  ? data.legal_signatures
                      .map(
                        (s) => `
                  <tr>
                    <td data-label="Verificación">
                      ${
                        s.hmac_verified
                          ? `<span class="led-badge led-badge--green"><i class="led led--green"></i>FIRMA VÁLIDA</span>`
                          : s.legacy
                          ? `<span class="led-badge led-badge--amber">REGISTRO PREVIO</span>`
                          : `<span class="led-badge led-badge--red">HASH INVÁLIDO</span>`
                      }
                    </td>
                    <th scope="row" class="mono" style="font-size:11.5px;word-break:break-all;user-select:all">${esc(s.signature_hash || '—')}</th>
                    <td data-label="Acción" class="mono">${esc(s.action_type || '—')}</td>
                    <td data-label="Lugar / IP" class="mono">${esc([s.country_code, s.city, s.ip_address].filter(Boolean).join(' · ') || '—')}</td>
                    <td data-label="Versión" class="mono">${esc(s.terms_version || '—')}</td>
                    <td data-label="Fecha" class="mono">${esc(fmtDate(s.accepted_at))}</td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:20px">Este usuario aún no registra firmas criptográficas de Términos y Condiciones.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'posts'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>ID / Título</th><th>Tipo</th><th>Interacciones</th><th>Estado</th><th>Fecha</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (data.posts || []).length
                  ? data.posts
                      .map(
                        (p) => `
                  <tr>
                    <th scope="row">#${p.id} ${esc(p.title || (p.content || '').slice(0, 70))}</th>
                    <td data-label="Tipo" class="mono">${esc(p.media_kind || 'post')}</td>
                    <td data-label="Stats" class="mono">${fmtNum(p.amen_count)} amén · ${fmtNum(p.comments_count)} com</td>
                    <td data-label="Estado">${p.is_hidden ? statusBadge('hidden') : p.is_pinned ? '<span class="led-badge led-badge--gold">FIJADO</span>' : statusBadge('active')}</td>
                    <td data-label="Fecha" class="mono">${esc(fmtDate(p.created_at))}</td>
                    <td data-label="Acciones">
                      <button type="button" class="action-pill action-pill--danger" data-del-post="${p.id}">Eliminar</button>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:20px">Este usuario no tiene publicaciones.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'ips'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>IP</th><th>Geo</th><th>Dispositivo</th><th>Hits</th><th>Última vez</th><th>Acción</th></tr></thead>
            <tbody>
              ${
                (data.ip_history || []).length
                  ? data.ip_history
                      .map(
                        (h) => `
                  <tr>
                    <th scope="row" class="mono">${esc(h.ip_address)}</th>
                    <td data-label="Geo" class="mono">${esc([h.country_code, h.city].filter(Boolean).join(' · ') || '—')}</td>
                    <td data-label="Equipo" class="mono">${esc(h.device_type || 'web')}</td>
                    <td data-label="Hits" class="mono">${fmtNum(h.hits_count)}</td>
                    <td data-label="Última vez" class="mono">${esc(fmtDate(h.last_seen_at))}</td>
                    <td data-label="Acción"><button type="button" class="action-pill action-pill--danger" data-quick-ban-ip="${esc(h.ip_address)}">Ban IP</button></td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:20px">Sin IPs registradas.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'whop_webhooks'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>Evento Whop</th><th>Event ID</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (whopWhRes.events || []).length
                  ? whopWhRes.events
                      .map(
                        (w) => `
                  <tr>
                    <th scope="row" class="mono">${esc(fmtDate(w.created_at))}</th>
                    <td data-label="Tipo" class="mono">${esc(w.event_type)}</td>
                    <td data-label="Event ID" class="mono">${esc(w.whop_event_id || `#${w.id}`)}</td>
                    <td data-label="Estado">${statusBadge(w.status)} ${w.error_message ? `<div style="font-size:11px;color:var(--c-red)">${esc(w.error_message)}</div>` : ''}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill" data-whop-view="${w.id}">Ver JSON</button>
                        <button type="button" class="action-pill action-pill--gold" data-whop-replay="${w.id}">Reprocesar</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Aún no se han recibido webhooks de Whop. URL: <code>https://credoapp.tech/api/webhooks/whop</code></td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>Plan / Concepto</th><th>Monto</th><th>Estado</th><th>PayPal ID</th></tr></thead>
            <tbody>
              ${
                (data.transactions || []).length
                  ? data.transactions
                      .map(
                        (t) => `
                  <tr>
                    <th scope="row" class="mono">${esc(fmtDate(t.created_at))}</th>
                    <td data-label="Concepto">${esc(t.description || t.plan_sku || '—')}</td>
                    <td data-label="Monto" class="mono">${fmtUsd(Number(t.amount_cents || 0) / 100)}</td>
                    <td data-label="Estado">${statusBadge(t.status)}</td>
                    <td data-label="PayPal" class="mono">${esc(t.paypal_sale_id || '—')}</td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Sin transacciones de pago.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
      }
    </div>
  `;

  $('dosCedPhotoBtn')?.addEventListener('click', () => {
    openModal(
      `Identidad Biométrica Privada · ${u.full_name}`,
      `
      <div style="display:flex;flex-direction:column;gap:12px">
        ${u.face_verified ? `<div class="led-badge led-badge--green" style="align-self:flex-start"><i class="led led--green"></i>Biometría verificada (${esc(String(u.face_match_pct || 0))}% similitud · ${esc(u.id_document_country || u.country_code || 'DO')})</div>` : ''}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div>
            <div style="font-size:11px;font-weight:700;color:var(--c-muted);margin-bottom:4px">DOCUMENTO</div>
            <img src="/api/admin/cedula-photo/${encodeURIComponent(u.cedula_photo_id)}" alt="Documento de ${esc(u.full_name)}" style="width:100%;max-height:360px;object-fit:contain;border-radius:8px;border:1px solid var(--c-border);background:#000" />
          </div>
          <div>
            <div style="font-size:11px;font-weight:700;color:var(--c-muted);margin-bottom:4px">SELFIE</div>
            <img src="/api/admin/cedula-selfie/${encodeURIComponent(u.cedula_photo_id)}" onerror="this.parentElement.style.display='none'" alt="Selfie de ${esc(u.full_name)}" style="width:100%;max-height:360px;object-fit:contain;border-radius:8px;border:1px solid var(--c-border);background:#000" />
          </div>
        </div>
        ${u.cedula_ocr_text ? `<div><div style="font-size:11px;font-weight:700;color:var(--c-muted);margin-bottom:4px">TEXTO OCR (${esc(u.cedula_verified_source || 'id_mold_biometric')})</div><pre class="core-pre">${esc(u.cedula_ocr_text)}</pre></div>` : ''}
      </div>
    `
    );
  });
  $('dosPlanBtn')?.addEventListener('click', () => openQuickPlanModal(u, () => renderUserDossierView(vp, userId)));
  $('dosModBtn')?.addEventListener('click', () => openModerateModal(u, () => renderUserDossierView(vp, userId)));
  $('dosImpBtn')?.addEventListener('click', () => impersonateUser(u.id));
  $('dosLogoutBtn')?.addEventListener('click', async () => {
    try {
      await api(`/users/${u.id}/force-logout`, { method: 'POST' });
      toast('Sesiones revocadas instantáneamente', 'ok');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  vp.querySelectorAll('[data-d-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      state.activeTabs.dossier = b.dataset.dTab;
      renderUserDossierView(vp, userId);
    })
  );

  $('dosProfileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const body = Object.fromEntries(fd.entries());
    if (!body.new_password) delete body.new_password;
    try {
      await api(`/users/${u.id}`, { method: 'PUT', body });
      toast('Perfil actualizado correctamente', 'ok');
      renderUserDossierView(vp, userId);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('dosDeleteUserBtn')?.addEventListener('click', () => {
    openObliterateUserModal(u, () => navigate('/diosesmiguia/users'));
  });

  vp.querySelectorAll('[data-del-post]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta publicación y borrar su media del 4 TB Edge?')) return;
      try {
        await api(`/content/${b.dataset.delPost}`, { method: 'DELETE' });
        toast('Publicación eliminada', 'ok');
        renderUserDossierView(vp, userId);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

/* ==================== MODULE 4: CONTENT, LIVE, MODERATION & EDITORIAL ==================== */

async function renderContentView(vp) {
  const tab = state.activeTabs.content || 'posts';
  const cf = state.contentFilters;
  const qs = new URLSearchParams({ kind: cf.kind || 'all', q: cf.q || '' });
  const [contentRes, editRes] = await Promise.all([
    api(`/content?${qs.toString()}`),
    api('/editorial'),
  ]);

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Contenido, Media 4 TB &amp; Editorial Oficial</h2>
        <p>Fija, oculta, bloquea comentarios o elimina publicaciones borrando el archivo físico del servidor de 4 TB.</p>
      </div>
    </div>

    <div class="core-panel">
      <div class="core-tabs">
        <button type="button" class="core-tab ${tab === 'posts' ? 'is-active' : ''}" data-c-tab="posts">Publicaciones &amp; Videos (${contentRes.posts?.length || 0})</button>
        <button type="button" class="core-tab ${tab === 'prayers' ? 'is-active' : ''}" data-c-tab="prayers">Muro de Oración (${contentRes.prayers?.length || 0})</button>
        <button type="button" class="core-tab ${tab === 'editorial' ? 'is-active' : ''}" data-c-tab="editorial">Editorial Oficial (${editRes.posts?.length || 0})</button>
      </div>

      ${
        tab === 'posts'
          ? `
        <form id="contentFilterForm" class="core-filter-bar">
          <input name="q" type="search" value="${esc(cf.q)}" placeholder="Buscar por título, texto o autor…" style="flex:1;min-width:220px" />
          <select name="kind">
            <option value="all" ${cf.kind === 'all' ? 'selected' : ''}>Todo el contenido</option>
            <option value="video" ${cf.kind === 'video' ? 'selected' : ''}>Solo Videos</option>
            <option value="photo" ${cf.kind === 'photo' ? 'selected' : ''}>Solo Fotos</option>
            <option value="article" ${cf.kind === 'article' ? 'selected' : ''}>Solo Texto</option>
            <option value="hidden" ${cf.kind === 'hidden' ? 'selected' : ''}>Ocultos por Moderación</option>
          </select>
          <button type="submit" class="btn-primary">Filtrar</button>
        </form>
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Publicación</th><th>Autor</th><th>Media / Peso</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (contentRes.posts || []).length
                  ? contentRes.posts
                      .map(
                        (p) => `
                  <tr>
                    <th scope="row">
                      <div>#${p.id} ${esc(p.title || (p.content || '').slice(0, 72))}</div>
                      <div class="mono" style="font-size:11px;color:var(--c-muted)">${esc(fmtDate(p.created_at))} · ${fmtNum(p.amen_count)} amén · ${fmtNum(p.comments_count)} com</div>
                    </th>
                    <td data-label="Autor">
                      <a href="/diosesmiguia/users/${p.author_id}" data-route="/diosesmiguia/users/${p.author_id}" style="color:var(--c-blue-hi);text-decoration:none">@${esc(p.author_username)}</a>
                    </td>
                    <td data-label="Media" class="mono">${esc(p.media_kind || 'post')} ${p.media_bytes > 0 ? `· ${fmtBytes(p.media_bytes)}` : ''}</td>
                    <td data-label="Estado">
                      <div class="core-table-actions">
                        ${p.is_pinned ? '<span class="led-badge led-badge--gold">FIJADO</span>' : ''}
                        ${p.is_hidden ? '<span class="led-badge led-badge--red">OCULTO</span>' : ''}
                        ${p.comments_disabled ? '<span class="led-badge led-badge--amber">SIN COMENT.</span>' : ''}
                        ${!p.is_pinned && !p.is_hidden && !p.comments_disabled ? statusBadge('active') : ''}
                      </div>
                    </td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill action-pill--gold" data-post-patch="${p.id}" data-field="is_pinned" data-val="${!p.is_pinned}">${p.is_pinned ? 'Desfijar' : 'Fijar'}</button>
                        <button type="button" class="action-pill" data-post-patch="${p.id}" data-field="is_hidden" data-val="${!p.is_hidden}">${p.is_hidden ? 'Mostrar' : 'Ocultar'}</button>
                        <button type="button" class="action-pill" data-post-patch="${p.id}" data-field="comments_disabled" data-val="${!p.comments_disabled}">${p.comments_disabled ? 'Abrir Com.' : 'Cerrar Com.'}</button>
                        <button type="button" class="action-pill action-pill--danger" data-post-del="${p.id}">Eliminar + 4TB</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Sin publicaciones encontradas.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'prayers'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Autor</th><th>Categoría</th><th>Intención</th><th>Rezos</th><th>Fecha</th><th>Acción</th></tr></thead>
            <tbody>
              ${
                (contentRes.prayers || []).length
                  ? contentRes.prayers
                      .map(
                        (pr) => `
                  <tr>
                    <th scope="row">${esc(pr.author_display || 'Anónimo')}</th>
                    <td data-label="Categoría">${esc(pr.category || 'general')} ${pr.is_urgent ? '<span class="led-badge led-badge--red">URGENTE</span>' : ''}</td>
                    <td data-label="Intención">${esc((pr.content || '').slice(0, 120))}</td>
                    <td data-label="Rezos" class="mono">${fmtNum(pr.prayers_count)}</td>
                    <td data-label="Fecha" class="mono">${esc(fmtDate(pr.created_at))}</td>
                    <td data-label="Acción"><button type="button" class="action-pill action-pill--danger" data-prayer-del="${pr.id}">Eliminar</button></td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:20px">Sin intenciones de oración.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'whop_webhooks'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>Evento Whop</th><th>Event ID</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (whopWhRes.events || []).length
                  ? whopWhRes.events
                      .map(
                        (w) => `
                  <tr>
                    <th scope="row" class="mono">${esc(fmtDate(w.created_at))}</th>
                    <td data-label="Tipo" class="mono">${esc(w.event_type)}</td>
                    <td data-label="Event ID" class="mono">${esc(w.whop_event_id || `#${w.id}`)}</td>
                    <td data-label="Estado">${statusBadge(w.status)} ${w.error_message ? `<div style="font-size:11px;color:var(--c-red)">${esc(w.error_message)}</div>` : ''}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill" data-whop-view="${w.id}">Ver JSON</button>
                        <button type="button" class="action-pill action-pill--gold" data-whop-replay="${w.id}">Reprocesar</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Aún no se han recibido webhooks de Whop. URL: <code>https://credoapp.tech/api/webhooks/whop</code></td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : `
        <form id="editorialForm" class="core-form">
          <div class="core-form-grid">
            <div class="core-field"><label>Título Editorial / Anuncio *</label><input name="title" required placeholder="Ej. Evangelio del Día o Comunicado Oficial Credo" /></div>
            <div class="core-field">
              <label>Tipo</label>
              <select name="post_type">
                <option value="announcement">Comunicado Oficial</option>
                <option value="reflection">Reflexión / Evangelio</option>
                <option value="homily">Homilía</option>
              </select>
            </div>
            <div class="core-field"><label>Cita Bíblica (opcional)</label><input name="scripture_ref" placeholder="Jn 3, 16" /></div>
          </div>
          <div class="core-field"><label>Contenido *</label><textarea name="content" rows="3" required placeholder="Escribe el anuncio o reflexión oficial…"></textarea></div>
          <div class="core-form-grid">
            <div class="core-field"><label>Imagen URL (opcional)</label><input name="image_url" placeholder="https://media.credoapp.tech/…" /></div>
            <label style="display:flex;align-items:center;gap:8px;padding-top:18px;cursor:pointer"><input type="checkbox" name="is_pinned" checked /> Fijar arriba en el Feed global</label>
          </div>
          <div><button type="submit" class="btn-gold">Publicar en Editorial Oficial</button></div>
        </form>
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Título</th><th>Tipo</th><th>Cita</th><th>Fecha</th><th>Acción</th></tr></thead>
            <tbody>
              ${(editRes.posts || [])
                .map(
                  (ep) => `
                <tr>
                  <th scope="row">${esc(ep.title)}</th>
                  <td data-label="Tipo" class="mono">${esc(ep.post_type)}</td>
                  <td data-label="Cita">${esc(ep.scripture_ref || '—')}</td>
                  <td data-label="Fecha" class="mono">${esc(fmtDate(ep.created_at))}</td>
                  <td data-label="Acción"><button type="button" class="action-pill action-pill--danger" data-post-del="${ep.id}">Eliminar</button></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      }
    </div>
  `;

  vp.querySelectorAll('[data-c-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      state.activeTabs.content = b.dataset.cTab;
      renderContentView(vp);
    })
  );
  $('contentFilterForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    state.contentFilters = { kind: String(fd.get('kind') || 'all'), q: String(fd.get('q') || '').trim() };
    renderContentView(vp);
  });
  vp.querySelectorAll('[data-post-patch]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/content/${b.dataset.postPatch}`, {
          method: 'PATCH',
          body: { [b.dataset.field]: b.dataset.val === 'true' },
        });
        toast('Publicación actualizada', 'ok');
        renderContentView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
  vp.querySelectorAll('[data-post-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('¿Eliminar definitivamente esta publicación y borrar su archivo del 4 TB Edge?')) return;
      try {
        await api(`/content/${b.dataset.postDel}`, { method: 'DELETE' });
        toast('Eliminado de PostgreSQL y 4 TB Edge', 'ok');
        renderContentView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
  vp.querySelectorAll('[data-prayer-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/prayers/${b.dataset.prayerDel}`, { method: 'DELETE' });
        toast('Intención eliminada', 'ok');
        renderContentView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
  $('editorialForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await api('/editorial', {
        method: 'POST',
        body: {
          title: fd.get('title'),
          post_type: fd.get('post_type'),
          scripture_ref: fd.get('scripture_ref'),
          content: fd.get('content'),
          image_url: fd.get('image_url'),
          is_pinned: fd.get('is_pinned') === 'on',
        },
      });
      toast('Editorial oficial publicada', 'ok');
      renderContentView(vp);
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

async function renderLiveView(vp) {
  const data = await api('/live');
  const channels = data.channels || [];

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Consola de Transmisiones En Vivo &amp; Radio</h2>
        <p>Fija emisoras en posición #1, dispara notificaciones globales de transmisión o corta la señal de emergencia.</p>
      </div>
    </div>

    <div class="core-panel">
      <div class="core-table-wrap">
        <table class="core-table">
          <thead><tr><th>Canal / Emisora</th><th>Programa Actual</th><th>Oyentes</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>
            ${
              channels.length
                ? channels
                    .map(
                      (c) => `
                <tr>
                  <th scope="row">
                    <div>${esc(c.name)} ${c.is_hero ? '<span class="led-badge led-badge--gold">#1 HERO</span>' : ''}</div>
                    <div class="mono" style="font-size:11px;color:var(--c-muted)">${esc(c.frequency || c.city || '')}</div>
                  </th>
                  <td data-label="Programa">${esc(c.current_program || c.tagline || '—')}</td>
                  <td data-label="Oyentes" class="mono">${fmtNum(c.listeners_count)}</td>
                  <td data-label="Estado">${statusBadge(c.is_live ? 'live' : 'paused')}</td>
                  <td data-label="Acciones">
                    <div class="core-table-actions">
                      <button type="button" class="action-pill action-pill--gold" data-live-pin="${c.id}">Fijar #1</button>
                      <button type="button" class="action-pill action-pill--primary" data-live-push="${c.id}">Push Global</button>
                      <button type="button" class="action-pill ${c.is_live ? 'action-pill--danger' : 'action-pill--green'}" data-live-cut="${c.id}" data-next="${!c.is_live}">${c.is_live ? 'Cortar Señal' : 'Restaurar'}</button>
                    </div>
                  </td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Sin canales registrados.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  vp.querySelectorAll('[data-live-pin]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/live/${b.dataset.livePin}/pin`, { method: 'POST' });
        toast('Canal fijado como #1 Hero', 'ok');
        renderLiveView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
  vp.querySelectorAll('[data-live-push]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('¿Enviar notificación push global anunciando esta transmisión en vivo?')) return;
      try {
        const res = await api(`/live/${b.dataset.livePush}/highlight`, { method: 'POST' });
        toast(`Notificación enviada a ${fmtNum(res.sent)} usuarios`, 'ok');
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
  vp.querySelectorAll('[data-live-cut]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/live/${b.dataset.liveCut}/cut`, {
          method: 'POST',
          body: { is_live: b.dataset.next === 'true' },
        });
        toast('Estado de señal actualizado', 'ok');
        renderLiveView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

async function renderModerationView(vp) {
  const data = await api('/moderation/reports');
  const reports = data.reports || [];
  const words = data.banned_words || [];

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Cola de Moderación &amp; Filtro de Palabras</h2>
        <p>Resuelve denuncias de la comunidad y gestiona el filtro automático de lenguaje prohibido.</p>
      </div>
    </div>

    <div class="core-panel">
      <h3 class="core-panel-title">Reportes Recibidos (${reports.length})</h3>
      <div class="core-table-wrap">
        <table class="core-table">
          <thead><tr><th>Objetivo</th><th>Motivo</th><th>Reportado por</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>
            ${
              reports.length
                ? reports
                    .map(
                      (r) => `
                <tr>
                  <th scope="row">
                    <span class="mono">${esc(r.target_type)} #${r.target_id}</span>
                    <div style="font-size:11px;color:var(--c-muted);font-weight:400">${esc(r.post_title || r.target_full_name || r.target_username || '')}</div>
                  </th>
                  <td data-label="Motivo">${esc(r.reason)} ${r.details ? `<div style="font-size:11px;color:var(--c-muted)">${esc(r.details)}</div>` : ''}</td>
                  <td data-label="Reportó" class="mono">${esc(r.reporter_username ? `@${r.reporter_username}` : 'Anónimo')}</td>
                  <td data-label="Estado">${statusBadge(r.status)}</td>
                  <td data-label="Acciones">
                    ${
                      r.status === 'pending'
                        ? `<div class="core-table-actions">
                            <button type="button" class="action-pill" data-rep-res="${r.id}" data-act="dismiss">Descartar</button>
                            <button type="button" class="action-pill action-pill--gold" data-rep-res="${r.id}" data-act="delete_warn">Borrar + Aviso</button>
                            <button type="button" class="action-pill action-pill--danger" data-rep-res="${r.id}" data-act="shadowban">Shadowban</button>
                            <button type="button" class="action-pill action-pill--danger" data-rep-res="${r.id}" data-act="ban">Ban</button>
                          </div>`
                        : `<span class="mono" style="font-size:11px;color:var(--c-muted)">${esc(r.resolution_note || r.status)}</span>`
                    }
                  </td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Cola de reportes limpia.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>

    <div class="core-panel">
      <h3 class="core-panel-title">Filtro Automático de Palabras Prohibidas</h3>
      <p class="core-panel-sub">Separa por comas o saltos de línea. Cualquier publicación o comentario que contenga estas palabras será bloqueado.</p>
      <form id="bannedWordsForm" class="core-form">
        <div class="core-field">
          <textarea name="words" rows="4" class="mono" placeholder="spam, estafa, insulto…">${esc(words.join(', '))}</textarea>
        </div>
        <div><button type="submit" class="btn-primary">Guardar Lista de Bloqueo (${words.length} palabras)</button></div>
      </form>
    </div>
  `;

  vp.querySelectorAll('[data-rep-res]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await api(`/moderation/reports/${b.dataset.repRes}/resolve`, {
          method: 'POST',
          body: { resolution: b.dataset.act },
        });
        toast('Reporte resuelto', 'ok');
        renderModerationView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );

  $('bannedWordsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      const res = await api('/moderation/banned-words', {
        method: 'PUT',
        body: { words: String(fd.get('words') || '') },
      });
      toast(`Lista actualizada (${res.words.length} palabras)`, 'ok');
      renderModerationView(vp);
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

/* ==================== MODULE 5: FINANCE, STUDIO CAMPAIGNS, PAYPAL WEBHOOKS, CRM ==================== */

async function renderFinanceView(vp) {
  const tab = state.activeTabs.finance || 'overview';
  const [fin, campsRes, whRes, whopWhRes, leadsRes] = await Promise.all([
    api('/finance/overview'),
    api('/campaigns'),
    api('/webhooks/paypal'),
    api('/webhooks/whop').catch(() => ({ events: [] })),
    api('/enterprise-leads'),
  ]);
  const k = fin.kpis || {};
  const maxMonth = Math.max(1, ...(fin.monthly_series || []).map((m) => Number(m.usd || 0)));

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Contabilidad, Campañas Studio, PayPal &amp; Whop</h2>
        <p>MRR/ARR en vivo, libro contable exportable, campañas pagas ($1/día = 500 alcance), webhooks PayPal/Whop y CRM Enterprise.</p>
      </div>
      <div class="core-actions-row">
        <a href="/diosesmiguia/invoices" data-route="/diosesmiguia/invoices" class="btn-primary">Tabla de Facturas PDF →</a>
        <a href="/api/admin/finance/export.csv" class="btn-gold" download>Exportar CSV Contable</a>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi"><div class="core-kpi-lbl"><span>MRR Recurrente</span><i class="led led--green"></i></div><div class="core-kpi-val mono">${fmtUsd(k.mrr_usd)}</div><div class="core-kpi-sub mono">ARR: ${fmtUsd(k.arr_usd)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Ingresos Hoy / Mes</span></div><div class="core-kpi-val mono">${fmtUsd(k.today_usd)}</div><div class="core-kpi-sub mono">Este mes: ${fmtUsd(k.month_usd)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Histórico Total</span><i class="led led--gold"></i></div><div class="core-kpi-val mono">${fmtUsd(k.all_time_usd)}</div><div class="core-kpi-sub mono">Campañas Studio: ${fmtUsd(k.campaigns_usd)}</div></div>
      <div class="core-kpi"><div class="core-kpi-lbl"><span>Suscripciones Activas</span></div><div class="core-kpi-val mono">${fmtNum(k.active_subs)}</div><div class="core-kpi-sub mono">+${fmtNum(k.new_subs_30d)} nuevas · ${fmtNum(k.churn_30d)} bajas (30d)</div></div>
    </div>

    <div class="core-panel">
      <div class="core-tabs">
        <button type="button" class="core-tab ${tab === 'overview' ? 'is-active' : ''}" data-f-tab="overview">Ingresos &amp; Transacciones</button>
        <button type="button" class="core-tab ${tab === 'campaigns' ? 'is-active' : ''}" data-f-tab="campaigns">Campañas Studio (${campsRes.campaigns?.length || 0})</button>
        <button type="button" class="core-tab ${tab === 'webhooks' ? 'is-active' : ''}" data-f-tab="webhooks">Webhooks PayPal (${whRes.events?.length || 0})</button>
        <button type="button" class="core-tab ${tab === 'whop_webhooks' ? 'is-active' : ''}" data-f-tab="whop_webhooks">Webhooks Whop (${whopWhRes.events?.length || 0})</button>
        <button type="button" class="core-tab ${tab === 'leads' ? 'is-active' : ''}" data-f-tab="leads">Leads Enterprise CRM (${leadsRes.leads?.length || 0})</button>
      </div>

      ${
        tab === 'overview'
          ? `
        <div class="core-grid-2">
          <div class="core-panel" style="background:var(--c-card)">
            <h3 class="core-panel-title">Ingresos Mensuales (Últimos 6 Meses)</h3>
            <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:8px;align-items:end;height:140px;padding-top:12px">
              ${(fin.monthly_series || [])
                .map((m) => {
                  const pct = Math.max(4, Math.round((Number(m.usd || 0) / maxMonth) * 100));
                  return `
                <div style="display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end">
                  <span class="mono" style="font-size:10px;color:var(--c-ink-2)">${fmtUsd(m.usd)}</span>
                  <div style="width:100%;height:${pct}%;background:var(--c-gold);border-radius:4px 4px 0 0"></div>
                  <span class="mono" style="font-size:10px;color:var(--c-muted)">${esc(m.month)}</span>
                </div>`;
                })
                .join('')}
            </div>
          </div>

          <div class="core-panel" style="background:var(--c-card)">
            <h3 class="core-panel-title">Ingresos por Plan / Concepto</h3>
            <div class="core-table-wrap">
              <table class="core-table">
                <thead><tr><th>Plan</th><th>Tx</th><th>Total USD</th></tr></thead>
                <tbody>
                  ${
                    (fin.by_plan || []).length
                      ? fin.by_plan
                          .map(
                            (bp) => `
                      <tr>
                        <th scope="row">${planBadge(bp.plan_sku === 'other' ? '' : bp.plan_sku)}</th>
                        <td data-label="Tx" class="mono">${fmtNum(bp.tx_count)}</td>
                        <td data-label="Total" class="mono"><strong>${fmtUsd(bp.total_usd)}</strong></td>
                      </tr>`
                          )
                          .join('')
                      : `<tr><td colspan="3" style="text-align:center;color:var(--c-muted)">Aún sin cobros completados.</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>Cliente</th><th>Plan / Descripción</th><th>Monto</th><th>Estado</th><th>PayPal Sale ID</th></tr></thead>
            <tbody>
              ${
                (fin.transactions || []).length
                  ? fin.transactions
                      .map(
                        (t) => `
                  <tr>
                    <th scope="row" class="mono">${esc(fmtDate(t.created_at))}</th>
                    <td data-label="Cliente">${t.username ? `@${esc(t.username)}` : esc(t.email || '—')}</td>
                    <td data-label="Concepto">${esc(t.description || PLAN_LABELS[t.plan_sku] || t.plan_sku || '—')}</td>
                    <td data-label="Monto" class="mono"><strong>${fmtUsd(Number(t.amount_cents || 0) / 100)}</strong></td>
                    <td data-label="Estado">${statusBadge(t.status)}</td>
                    <td data-label="PayPal ID" class="mono">${esc(t.paypal_sale_id || '—')}</td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:20px">Sin transacciones registradas.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'campaigns'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Campaña</th><th>Organización / Creador</th><th>Presupuesto</th><th>Alcance (Servido / Meta)</th><th>Estado / Pago</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (campsRes.campaigns || []).length
                  ? campsRes.campaigns
                      .map(
                        (c) => `
                  <tr>
                    <th scope="row">
                      <div>#${c.id} ${esc(c.title || '(Sin título)')}</div>
                      <div style="font-size:11px;color:var(--c-muted);font-weight:400">${esc(String(c.body || '').slice(0, 90))}</div>
                    </th>
                    <td data-label="Cliente">${esc(c.org_name || '—')}<div class="mono" style="font-size:11px;color:var(--c-muted)">@${esc(c.creator_username || '—')}</div></td>
                    <td data-label="Presupuesto" class="mono"><strong>${fmtUsd(Number(c.total_budget_cents || 0) / 100)}</strong><div style="font-size:11px;color:var(--c-muted)">${fmtUsd(Number(c.daily_budget_cents || 0) / 100)}/d × ${c.duration_days || 1}d</div></td>
                    <td data-label="Alcance" class="mono">${fmtNum(c.impressions_served)} / ${fmtNum(c.impressions_allocated)} · CTR ${esc(c.ctr)}%</td>
                    <td data-label="Estado">${statusBadge(c.status)} ${statusBadge(c.payment_status || 'unpaid')}</td>
                    <td data-label="Acciones">
                      <button type="button" class="action-pill action-pill--gold" data-camp-edit="${c.id}">Administrar</button>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:20px">Sin campañas creadas en Credo One Studio.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'webhooks'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>Evento PayPal</th><th>Event ID</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (whRes.events || []).length
                  ? whRes.events
                      .map(
                        (w) => `
                  <tr>
                    <th scope="row" class="mono">${esc(fmtDate(w.created_at))}</th>
                    <td data-label="Tipo" class="mono">${esc(w.event_type)}</td>
                    <td data-label="Event ID" class="mono">${esc(w.paypal_event_id || `#${w.id}`)}</td>
                    <td data-label="Estado">${statusBadge(w.status)} ${w.error_message ? `<div style="font-size:11px;color:var(--c-red)">${esc(w.error_message)}</div>` : ''}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill" data-wh-view="${w.id}">Ver JSON</button>
                        <button type="button" class="action-pill action-pill--gold" data-wh-replay="${w.id}">Reprocesar</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Aún no se han recibido webhooks de PayPal.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : tab === 'whop_webhooks'
          ? `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Fecha</th><th>Evento Whop</th><th>Event ID</th><th>Estado</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (whopWhRes.events || []).length
                  ? whopWhRes.events
                      .map(
                        (w) => `
                  <tr>
                    <th scope="row" class="mono">${esc(fmtDate(w.created_at))}</th>
                    <td data-label="Tipo" class="mono">${esc(w.event_type)}</td>
                    <td data-label="Event ID" class="mono">${esc(w.whop_event_id || `#${w.id}`)}</td>
                    <td data-label="Estado">${statusBadge(w.status)} ${w.error_message ? `<div style="font-size:11px;color:var(--c-red)">${esc(w.error_message)}</div>` : ''}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill" data-whop-view="${w.id}">Ver JSON</button>
                        <button type="button" class="action-pill action-pill--gold" data-whop-replay="${w.id}">Reprocesar</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Aún no se han recibido webhooks de Whop. URL: <code>https://credoapp.tech/api/webhooks/whop</code></td></tr>`
              }
            </tbody>
          </table>
        </div>`
          : `
        <div class="core-table-wrap">
          <table class="core-table">
            <thead><tr><th>Organización</th><th>Contacto</th><th>Estado</th><th>Objetivo / Notas Internas</th><th>Acciones</th></tr></thead>
            <tbody>
              ${
                (leadsRes.leads || []).length
                  ? leadsRes.leads
                      .map(
                        (l) => `
                  <tr>
                    <th scope="row">${esc(l.company_name || 'Sin nombre')}<div class="mono" style="font-size:11px;color:var(--c-muted)">RNC: ${esc(l.tax_id || '—')} · ${esc(l.contact_role || '—')}</div></th>
                    <td data-label="Contacto">${esc(l.contact_name || '')}<div class="mono" style="font-size:11px;color:var(--c-muted)">${esc(l.corporate_email || '')} · ${esc(l.whatsapp_phone || '')}</div></td>
                    <td data-label="Estado">${statusBadge(l.status || 'new')}</td>
                    <td data-label="Notas">${esc(l.internal_notes || l.campaign_goal || '—')}</td>
                    <td data-label="Acciones">
                      <div class="core-table-actions">
                        <button type="button" class="action-pill" data-lead-note="${l.id}">Editar CRM</button>
                        <button type="button" class="action-pill action-pill--gold" data-lead-act="${l.id}">Activar Enterprise</button>
                      </div>
                    </td>
                  </tr>`
                      )
                      .join('')
                  : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">No hay solicitudes Enterprise registradas.</td></tr>`
              }
            </tbody>
          </table>
        </div>`
      }
    </div>
  `;

  vp.querySelectorAll('[data-f-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      state.activeTabs.finance = b.dataset.fTab;
      renderFinanceView(vp);
    })
  );

  vp.querySelectorAll('[data-camp-edit]').forEach((b) =>
    b.addEventListener('click', () => {
      const c = (campsRes.campaigns || []).find((x) => x.id === Number(b.dataset.campEdit));
      if (!c) return;
      openModal(
        `Administrar Campaña #${c.id} · ${c.title || ''}`,
        `
        <form id="campAdminForm" class="core-form">
          <div class="core-form-grid">
            <div class="core-field">
              <label>Estado Campaña</label>
              <select name="status">
                ${['active', 'paused', 'pending_payment', 'completed', 'rejected']
                  .map((s) => `<option value="${s}" ${c.status === s ? 'selected' : ''}>${s}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="core-field">
              <label>Estado Pago</label>
              <select name="payment_status">
                ${['paid', 'comped', 'unpaid', 'refunded']
                  .map((s) => `<option value="${s}" ${c.payment_status === s ? 'selected' : ''}>${s}</option>`)
                  .join('')}
              </select>
            </div>
          </div>
          <div class="core-field">
            <label>Alcance / Impresiones Asignadas</label>
            <input name="impressions_allocated" type="number" min="500" value="${Number(c.impressions_allocated || 500)}" class="mono" />
          </div>
          <div class="core-actions-row" style="justify-content:flex-end">
            <button type="submit" class="btn-gold">Guardar Cambios</button>
          </div>
        </form>
      `,
        (body) => {
          body.querySelector('#campAdminForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            try {
              await api(`/campaigns/${c.id}`, {
                method: 'PATCH',
                body: {
                  status: fd.get('status'),
                  payment_status: fd.get('payment_status'),
                  impressions_allocated: Number(fd.get('impressions_allocated') || 500),
                },
              });
              toast('Campaña actualizada', 'ok');
              closeModal();
              renderFinanceView(vp);
            } catch (err) {
              toast(err.message, 'err');
            }
          });
        }
      );
    })
  );

  vp.querySelectorAll('[data-wh-view]').forEach((b) =>
    b.addEventListener('click', () => {
      const w = (whRes.events || []).find((x) => x.id === Number(b.dataset.whView));
      if (!w) return;
      openModal(`Payload Webhook #${w.id} (${w.event_type})`, `<pre class="core-pre">${esc(JSON.stringify(w.payload_json || {}, null, 2))}</pre>`);
    })
  );

  vp.querySelectorAll('[data-wh-replay]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const res = await api(`/webhooks/paypal/${b.dataset.whReplay}/reprocess`, { method: 'POST' });
        toast(res.ok ? 'Webhook reprocesado con éxito' : `Reproceso devolvió HTTP ${res.status}`, res.ok ? 'ok' : 'err');
        renderFinanceView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );

  vp.querySelectorAll('[data-whop-view]').forEach((b) =>
    b.addEventListener('click', () => {
      const w = (whopWhRes.events || []).find((x) => x.id === Number(b.dataset.whopView));
      if (!w) return;
      openModal(`Payload Whop Webhook #${w.id} (${w.event_type})`, `<pre class="core-pre">${esc(JSON.stringify(w.payload_json || {}, null, 2))}</pre>`);
    })
  );

  vp.querySelectorAll('[data-whop-replay]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const res = await api(`/webhooks/whop/${b.dataset.whopReplay}/reprocess`, { method: 'POST' });
        toast(res.ok ? 'Webhook Whop reprocesado con éxito' : `Reproceso devolvió HTTP ${res.status}`, res.ok ? 'ok' : 'err');
        renderFinanceView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );

  vp.querySelectorAll('[data-lead-note]').forEach((b) =>
    b.addEventListener('click', () => {
      const l = (leadsRes.leads || []).find((x) => x.id === Number(b.dataset.leadNote));
      if (!l) return;
      openModal(
        `CRM Lead #${l.id} · ${l.company_name || ''}`,
        `
        <form id="leadCrmForm" class="core-form">
          <div class="core-field">
            <label>Estado del Lead</label>
            <select name="status">
              ${['new', 'contacted', 'proposal', 'active', 'closed']
                .map((s) => `<option value="${s}" ${l.status === s ? 'selected' : ''}>${s}</option>`)
                .join('')}
            </select>
          </div>
          <div class="core-field">
            <label>Notas Internas CRM</label>
            <textarea name="internal_notes" rows="4">${esc(l.internal_notes || '')}</textarea>
          </div>
          <div class="core-actions-row" style="justify-content:flex-end"><button type="submit" class="btn-primary">Guardar</button></div>
        </form>
      `,
        (body) => {
          body.querySelector('#leadCrmForm')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            try {
              await api(`/enterprise-leads/${l.id}`, {
                method: 'PATCH',
                body: { status: fd.get('status'), internal_notes: fd.get('internal_notes') },
              });
              toast('Lead CRM actualizado', 'ok');
              closeModal();
              renderFinanceView(vp);
            } catch (err) {
              toast(err.message, 'err');
            }
          });
        }
      );
    })
  );

  vp.querySelectorAll('[data-lead-act]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('¿Activar instantáneamente el Plan Business One Enterprise para este cliente?')) return;
      try {
        await api(`/enterprise-leads/${b.dataset.leadAct}/activate`, { method: 'POST' });
        toast('Plan Enterprise activado', 'ok');
        renderFinanceView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );
}

/* ==================== MODULE 5B: PDF INVOICES TABLE (HOSTINGER SSD + EMAIL) ==================== */

const invoiceViewState = { q: '', status: 'all' };

function invoiceStatusBadge(st) {
  const s = String(st || 'paid').toLowerCase();
  if (s === 'paid') return `<span class="led-badge led-badge--green"><i class="led led--green"></i> Pagada</span>`;
  if (s === 'refunded') return `<span class="led-badge led-badge--amber"><i class="led led--amber"></i> Reembolsada</span>`;
  if (s === 'void') return `<span class="led-badge led-badge--red"><i class="led led--red"></i> Anulada</span>`;
  return `<span class="led-badge led-badge--blue"><i class="led led--gold"></i> Pendiente</span>`;
}

async function renderInvoicesView(vp) {
  const qs = new URLSearchParams();
  if (invoiceViewState.q) qs.set('q', invoiceViewState.q);
  if (invoiceViewState.status && invoiceViewState.status !== 'all') qs.set('status', invoiceViewState.status);
  const data = await api(`/invoices?${qs.toString()}`);
  const k = data.kpis || {};
  const stg = data.storage || {};
  const ownerEmail = data.owner_email || 'paulinosstudios@gmail.com';
  const rows = data.invoices || [];

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Facturas PDF · Archivo SSD Hostinger</h2>
        <p>Cada pago genera su factura PDF numerada, se archiva permanentemente en el SSD de Hostinger (<span class="mono">${esc(stg.host_ssd_dir || '/srv/credo-invoices')}</span>) y se envía desde <span class="mono">sends@credoapp.tech</span> a <span class="mono">${esc(ownerEmail)}</span>.</p>
      </div>
      <div class="core-actions-row">
        <a href="/api/admin/invoices/export.csv" class="btn-ghost" download>Exportar CSV</a>
        <button type="button" class="btn-gold" id="newInvoiceBtn">+ Emitir Factura PDF</button>
      </div>
    </div>

    <div class="core-kpi-grid">
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Facturas Emitidas</span><i class="led led--green"></i></div>
        <div class="core-kpi-val mono">${fmtNum(k.total_count)}</div>
        <div class="core-kpi-sub mono">${fmtNum(k.paid_count)} pagadas</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Total Facturado</span><i class="led led--gold"></i></div>
        <div class="core-kpi-val mono">${fmtUsd(k.paid_usd)}</div>
        <div class="core-kpi-sub mono">Este mes: ${fmtUsd(k.month_usd)}</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>SSD Hostinger</span><i class="led ${stg.ssd_persistent_mounted ? 'led--green led--pulse' : 'led--amber'}"></i></div>
        <div class="core-kpi-val mono">${fmtNum(stg.pdf_files_on_ssd)} PDF</div>
        <div class="core-kpi-sub mono">${fmtBytes(stg.total_bytes_on_ssd)} · ${stg.ssd_persistent_mounted ? 'SSD Persistente OK' : esc(stg.ssd_dir || 'temporal')}</div>
      </div>
      <div class="core-kpi">
        <div class="core-kpi-lbl"><span>Enviadas a CEO</span></div>
        <div class="core-kpi-val mono">${fmtNum(k.emailed_owner_count)}</div>
        <div class="core-kpi-sub mono">${esc(ownerEmail)}</div>
      </div>
    </div>

    <div class="core-panel">
      <div class="core-toolbar" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:14px">
        <form id="invSearchForm" style="display:flex;gap:8px;flex-wrap:wrap;flex:1;min-width:240px">
          <input id="invSearchInp" type="search" value="${esc(invoiceViewState.q)}" placeholder="Buscar por CREDO-2026-, cliente, email, @usuario o referencia…" style="flex:1;min-width:200px;min-height:36px;padding:0 12px;border-radius:8px;border:1px solid var(--c-border);background:var(--c-bg);color:var(--c-ink)" />
          <select id="invStatusSel" style="min-height:36px;padding:0 10px;border-radius:8px;border:1px solid var(--c-border);background:var(--c-bg);color:var(--c-ink)">
            <option value="all" ${invoiceViewState.status === 'all' ? 'selected' : ''}>Todos los estados</option>
            <option value="paid" ${invoiceViewState.status === 'paid' ? 'selected' : ''}>Pagadas</option>
            <option value="refunded" ${invoiceViewState.status === 'refunded' ? 'selected' : ''}>Reembolsadas</option>
            <option value="void" ${invoiceViewState.status === 'void' ? 'selected' : ''}>Anuladas</option>
            <option value="pending" ${invoiceViewState.status === 'pending' ? 'selected' : ''}>Pendientes</option>
          </select>
          <button type="submit" class="btn-primary">Filtrar</button>
        </form>
        <button type="button" class="btn-ghost" id="invRefreshBtn">Actualizar</button>
      </div>

      <div class="core-table-wrap">
        <table class="core-table">
          <thead>
            <tr>
              <th>Factura #</th>
              <th>Cliente</th>
              <th>Concepto / Plan</th>
              <th>Total &amp; Estado</th>
              <th>Archivo SSD</th>
              <th>Correo (${esc(ownerEmail)})</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (inv) => `
                <tr>
                  <th scope="row">
                    <div class="mono" style="font-weight:700;color:var(--c-ink)">${esc(inv.invoice_number)}</div>
                    <div class="mono" style="font-size:11px;color:var(--c-muted)">${esc(fmtDate(inv.issued_at))}</div>
                  </th>
                  <td data-label="Cliente">
                    <div style="font-weight:600">${esc(inv.customer_name || '—')}</div>
                    <div class="mono" style="font-size:11px;color:var(--c-muted)">${inv.customer_username ? `@${esc(inv.customer_username)} · ` : ''}${esc(inv.customer_email || 'Sin correo')}</div>
                  </td>
                  <td data-label="Concepto">
                    <div>${esc(inv.concept || '—')}</div>
                    <div class="mono" style="font-size:11px;color:var(--c-muted)">${esc(PLAN_LABELS[inv.plan_sku] || inv.plan_sku || 'Servicio')}${inv.provider_reference ? ` · Ref: ${esc(inv.provider_reference)}` : ''}</div>
                  </td>
                  <td data-label="Total">
                    <div class="mono" style="font-weight:700;font-size:13px">${fmtUsd(Number(inv.total_cents || 0) / 100)} <span style="font-size:11px;color:var(--c-muted)">${esc(inv.currency || 'USD')}</span></div>
                    <div style="margin-top:4px">${invoiceStatusBadge(inv.status)}</div>
                  </td>
                  <td data-label="SSD">
                    <div class="mono" style="font-size:11px;color:var(--c-green)">● ${fmtBytes(inv.pdf_size_bytes)}</div>
                    <div class="mono" style="font-size:10.5px;color:var(--c-muted);max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(inv.ssd_path || '')}">${esc(String(inv.ssd_path || '').replace('/app/data/invoices', '/srv/credo-invoices'))}</div>
                  </td>
                  <td data-label="Correo CEO">
                    ${
                      inv.emailed_owner_at
                        ? `<span class="led-badge led-badge--green"><i class="led led--green"></i> Enviada</span><div class="mono" style="font-size:10.5px;color:var(--c-muted);margin-top:3px">${esc(fmtDate(inv.emailed_owner_at))}</div>`
                        : `<span class="led-badge led-badge--amber"><i class="led led--amber"></i> Pendiente</span>${inv.email_last_error ? `<div style="font-size:10.5px;color:var(--c-red);margin-top:3px">${esc(inv.email_last_error.slice(0, 60))}</div>` : ''}`
                    }
                  </td>
                  <td data-label="Acciones">
                    <div class="core-table-actions">
                      <a href="/api/admin/invoices/${inv.id}/pdf" target="_blank" rel="noopener noreferrer" class="action-pill action-pill--primary">Ver PDF</a>
                      <a href="/api/admin/invoices/${inv.id}/pdf?download=1" download class="action-pill">Descargar</a>
                      <button type="button" class="action-pill action-pill--gold" data-inv-resend-owner="${inv.id}">Enviar a CEO</button>
                      ${inv.customer_email ? `<button type="button" class="action-pill" data-inv-resend-cust="${inv.id}">Al cliente</button>` : ''}
                      <button type="button" class="action-pill" data-inv-status="${inv.id}">Estado</button>
                    </div>
                  </td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="7" style="text-align:center;color:var(--c-muted);padding:26px">Aún no hay facturas emitidas. Pulsa <strong>+ Emitir Factura PDF</strong> o realiza un pago para generar la primera automáticamente.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  vp.querySelector('#invSearchForm')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    invoiceViewState.q = String(vp.querySelector('#invSearchInp')?.value || '').trim();
    invoiceViewState.status = String(vp.querySelector('#invStatusSel')?.value || 'all');
    renderInvoicesView(vp);
  });
  vp.querySelector('#invStatusSel')?.addEventListener('change', () => {
    invoiceViewState.q = String(vp.querySelector('#invSearchInp')?.value || '').trim();
    invoiceViewState.status = String(vp.querySelector('#invStatusSel')?.value || 'all');
    renderInvoicesView(vp);
  });
  vp.querySelector('#invRefreshBtn')?.addEventListener('click', () => renderInvoicesView(vp));

  vp.querySelectorAll('[data-inv-resend-owner]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.invResendOwner);
      btn.disabled = true;
      btn.textContent = 'Enviando…';
      try {
        const res = await api(`/invoices/${id}/resend`, { method: 'POST', body: { target: 'owner' } });
        toast(`PDF ${res.invoice_number} enviado a ${res.sent_to}`, 'ok');
        renderInvoicesView(vp);
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Enviar a CEO';
      }
    });
  });

  vp.querySelectorAll('[data-inv-resend-cust]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.dataset.invResendCust);
      btn.disabled = true;
      btn.textContent = 'Enviando…';
      try {
        const res = await api(`/invoices/${id}/resend`, { method: 'POST', body: { target: 'customer' } });
        toast(`PDF ${res.invoice_number} enviado a ${res.sent_to}`, 'ok');
        renderInvoicesView(vp);
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Al cliente';
      }
    });
  });

  vp.querySelectorAll('[data-inv-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inv = rows.find((x) => x.id === Number(btn.dataset.invStatus));
      if (!inv) return;
      openModal(
        `Estado de Factura ${inv.invoice_number}`,
        `
        <form id="invStatusForm" class="core-form">
          <div class="core-field">
            <label for="invNextStatus">Nuevo estado (regenera el PDF en SSD Hostinger)</label>
            <select id="invNextStatus" name="status">
              <option value="paid" ${inv.status === 'paid' ? 'selected' : ''}>Pagada</option>
              <option value="pending" ${inv.status === 'pending' ? 'selected' : ''}>Pendiente</option>
              <option value="refunded" ${inv.status === 'refunded' ? 'selected' : ''}>Reembolsada</option>
              <option value="void" ${inv.status === 'void' ? 'selected' : ''}>Anulada</option>
            </select>
          </div>
          <div class="core-actions-row" style="justify-content:flex-end">
            <button type="button" class="btn-ghost" data-close-modal>Cancelar</button>
            <button type="submit" class="btn-gold">Actualizar PDF</button>
          </div>
        </form>
        `
      );
      $('invStatusForm')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget);
        try {
          await api(`/invoices/${inv.id}/status`, { method: 'POST', body: { status: fd.get('status') } });
          closeModal();
          toast(`Factura ${inv.invoice_number} actualizada en SSD`, 'ok');
          renderInvoicesView(vp);
        } catch (err) {
          toast(err.message, 'err');
        }
      });
    });
  });

  vp.querySelector('#newInvoiceBtn')?.addEventListener('click', () => {
    openModal(
      'Emitir Nueva Factura PDF',
      `
      <form id="createInvoiceForm" class="core-form">
        <div class="core-form-grid">
          <div class="core-field">
            <label for="ciCustName">Nombre del cliente *</label>
            <input id="ciCustName" name="customer_name" required placeholder="Ej. Parroquia San Ramón" />
          </div>
          <div class="core-field">
            <label for="ciCustEmail">Correo del cliente</label>
            <input id="ciCustEmail" name="customer_email" type="email" placeholder="cliente@correo.com" />
          </div>
        </div>
        <div class="core-form-grid">
          <div class="core-field">
            <label for="ciCustUser">@usuario en Credo (opcional)</label>
            <input id="ciCustUser" name="customer_username" placeholder="sin @" />
          </div>
          <div class="core-field">
            <label for="ciPlanSku">Plan / Categoría</label>
            <select id="ciPlanSku" name="plan_sku">
              <option value="user_one_plus">Credo One+</option>
              <option value="user_one_pro">Credo One Pro</option>
              <option value="biz_one_plus">Business One+</option>
              <option value="biz_one_pro">Business One Pro</option>
              <option value="biz_one_enterprise">Credo Enterprise</option>
              <option value="campaign_reach">Campaña Studio</option>
              <option value="custom" selected>Servicio / Acuerdo Personalizado</option>
            </select>
          </div>
        </div>
        <div class="core-field">
          <label for="ciConcept">Concepto / Descripción *</label>
          <input id="ciConcept" name="concept" required placeholder="Ej. Suscripción mensual Credo One Pro" />
        </div>
        <div class="core-form-grid">
          <div class="core-field">
            <label for="ciAmount">Subtotal USD *</label>
            <input id="ciAmount" name="amount_usd" type="number" step="0.01" min="0" required placeholder="9.99" class="mono" />
          </div>
          <div class="core-field">
            <label for="ciTax">Impuesto USD (opcional)</label>
            <input id="ciTax" name="tax_usd" type="number" step="0.01" min="0" value="0" class="mono" />
          </div>
        </div>
        <div class="core-form-grid">
          <div class="core-field">
            <label for="ciRef">Referencia de pago</label>
            <input id="ciRef" name="provider_reference" placeholder="Ej. PAY-001 o Transferencia" class="mono" />
          </div>
          <div class="core-field">
            <label for="ciStatus">Estado</label>
            <select id="ciStatus" name="status">
              <option value="paid" selected>Pagada</option>
              <option value="pending">Pendiente</option>
            </select>
          </div>
        </div>
        <div class="core-field">
          <label for="ciNotes">Notas en el PDF (opcional)</label>
          <textarea id="ciNotes" name="notes" rows="2" placeholder="Observaciones adicionales que aparecerán en el PDF…"></textarea>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:8px;background:var(--c-card-2);border:1px solid var(--c-border)">
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0">
            <input type="checkbox" name="send_to_owner" checked />
            <span>Enviar PDF automáticamente desde <strong class="mono">sends@credoapp.tech</strong> a <strong class="mono">${esc(ownerEmail)}</strong></span>
          </label>
          <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin:0">
            <input type="checkbox" name="send_to_customer" />
            <span>Enviar también una copia PDF al correo del cliente</span>
          </label>
        </div>
        <div class="core-actions-row" style="justify-content:flex-end">
          <button type="button" class="btn-ghost" data-close-modal>Cancelar</button>
          <button type="submit" class="btn-gold" id="ciSubmitBtn">Generar PDF, Guardar en SSD y Enviar</button>
        </div>
      </form>
      `
    );

    $('createInvoiceForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const form = ev.currentTarget;
      const btn = $('ciSubmitBtn');
      const fd = new FormData(form);
      btn.disabled = true;
      btn.textContent = 'Generando PDF y enviando…';
      try {
        const res = await api('/invoices', {
          method: 'POST',
          body: {
            customer_name: fd.get('customer_name'),
            customer_email: fd.get('customer_email'),
            customer_username: fd.get('customer_username'),
            plan_sku: fd.get('plan_sku'),
            concept: fd.get('concept'),
            amount_usd: Number(fd.get('amount_usd')),
            tax_usd: Number(fd.get('tax_usd') || 0),
            provider_reference: fd.get('provider_reference'),
            status: fd.get('status'),
            notes: fd.get('notes'),
            send_to_owner: form.querySelector('[name="send_to_owner"]').checked,
            send_to_customer: form.querySelector('[name="send_to_customer"]').checked,
          },
        });
        closeModal();
        const extra = res.email_errors?.length ? ` (aviso correo: ${res.email_errors.join('; ')})` : ' y enviada por correo';
        toast(`Factura ${res.invoice.invoice_number} guardada en SSD${extra}`, res.email_errors?.length ? 'err' : 'ok');
        renderInvoicesView(vp);
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Generar PDF, Guardar en SSD y Enviar';
      }
    });
  });
}

/* ==================== MODULE 6: BROADCASTS, KILL SWITCHES & AUDIT LOGS ==================== */

async function renderBroadcastView(vp) {
  const data = await api('/broadcasts');
  const broadcasts = data.broadcasts || [];

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Centro de Broadcasts &amp; Avisos Push</h2>
        <p>Envía notificaciones inmediatas in-app a toda la comunidad, por plan, por país o a un usuario específico.</p>
      </div>
    </div>

    <div class="core-panel">
      <h3 class="core-panel-title">Nuevo Broadcast Global / Segmentado</h3>
      <form id="broadcastForm" class="core-form">
        <div class="core-form-grid">
          <div class="core-field"><label>Título *</label><input name="title" required placeholder="Ej. Novedad importante en Credo" /></div>
          <div class="core-field">
            <label>Audiencia</label>
            <select name="audience" id="bcAudienceSelect">
              <option value="all">Todos los usuarios activos</option>
              <option value="free">Solo usuarios Free</option>
              <option value="credo_one">Solo miembros Credo One</option>
              <option value="country">Por País (ISO)</option>
              <option value="user">Usuario específico (ID)</option>
            </select>
          </div>
          <div class="core-field"><label>Deep Link (opcional)</label><input name="deep_link" value="#/feed" class="mono" /></div>
        </div>
        <div class="core-form-grid" id="bcExtraSeg" hidden>
          <div class="core-field"><label>Código País (ej. DO, MX, US)</label><input name="country" class="mono" placeholder="DO" /></div>
          <div class="core-field"><label>ID de Usuario</label><input name="user_id" type="number" class="mono" placeholder="123" /></div>
        </div>
        <div class="core-field"><label>Mensaje *</label><textarea name="body" rows="3" required placeholder="Escribe el mensaje que verán al abrir la app…"></textarea></div>
        <div><button type="submit" class="btn-gold">Disparar Broadcast Ahora</button></div>
      </form>
    </div>

    <div class="core-panel">
      <h3 class="core-panel-title">Historial de Broadcasts Enviados</h3>
      <div class="core-table-wrap">
        <table class="core-table">
          <thead><tr><th>Fecha</th><th>Título / Mensaje</th><th>Segmento</th><th>Entregados</th><th>Enviado por</th></tr></thead>
          <tbody>
            ${
              broadcasts.length
                ? broadcasts
                    .map(
                      (b) => `
                <tr>
                  <th scope="row" class="mono">${esc(fmtDate(b.created_at))}</th>
                  <td data-label="Mensaje"><strong>${esc(b.title)}</strong><div style="font-size:11px;color:var(--c-muted)">${esc((b.body || '').slice(0, 100))}</div></td>
                  <td data-label="Segmento" class="mono">${esc(JSON.stringify(b.segment_filter || {}))}</td>
                  <td data-label="Entregados" class="mono"><strong>${fmtNum(b.sent_count)}</strong></td>
                  <td data-label="Admin" class="mono">@${esc(b.created_by_name || 'admin')}</td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="5" style="text-align:center;color:var(--c-muted);padding:20px">Sin broadcasts previos.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  $('bcAudienceSelect')?.addEventListener('change', (e) => {
    const val = e.target.value;
    $('bcExtraSeg').hidden = val !== 'country' && val !== 'user';
  });

  $('broadcastForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      const res = await api('/broadcasts', {
        method: 'POST',
        body: {
          title: fd.get('title'),
          body: fd.get('body'),
          deep_link: fd.get('deep_link') || '#/feed',
          audience: fd.get('audience'),
          country: fd.get('country'),
          user_id: fd.get('user_id') ? Number(fd.get('user_id')) : null,
        },
      });
      toast(`Broadcast entregado a ${fmtNum(res.broadcast?.sent_count)} cuentas`, 'ok');
      renderBroadcastView(vp);
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

async function renderSettingsView(vp) {
  const [data, whopCat] = await Promise.all([
    api('/settings'),
    api('/whop/catalog').catch(() => ({ plans: [] })),
  ]);
  const s = data.settings || {};

  const switches = [
    { key: 'maintenance_mode', title: 'Modo Mantenimiento Global', desc: 'Cierra la API pública (503) excepto Credo Core OS para emergencias.' },
    { key: 'block_registrations', title: 'Bloquear Nuevos Registros', desc: 'Impide nuevas altas de fieles o clero en toda la plataforma.' },
    { key: 'pause_media_uploads', title: 'Pausar Subidas de Media (4 TB Edge)', desc: 'Detiene uploads de fotos, videos y avatares temporalmente.' },
    { key: 'pause_live_streams', title: 'Pausar Transmisiones En Vivo', desc: 'Desactiva temporalmente los streams públicos de radio/video.' },
    { key: 'pause_global_ads', title: 'Pausar Publicidad Global', desc: 'Silencia temporalmente todos los anuncios impuestos y patrocinados.' },
    { key: 'pause_paypal_checkout', title: 'Pausar Pagos PayPal', desc: 'Bloquea nuevas órdenes PayPal de Credo One y Studio.' },
    { key: 'pause_whop_checkout', title: 'Pausar Pagos Whop', desc: 'Bloquea nuevas sesiones de pago Whop en Credo One y Studio.' },
  ];

  const minVer = s.min_mobile_version || { android: '1.0.0', ios: '1.0.0', force_update: false };
  const lpc = s.launch_prereg_config || { enabled: true, video_url: '', skip_after_sec: 0, headline: 'Bienvenido a Credo', subtitle: 'Tu espacio de fe, oración, radio en vivo y comunidad.' };
  const cp = s.cedula_providers || { enable_dgii: true, enable_photo_ocr: true };
  const wc = s.whop_config || { enabled: true, mode: 'live', company_id: '', webhook_url: 'https://credoapp.tech/api/webhooks/whop' };
  const sc = s.smtp_config || { enabled: true, host: 'smtp.hostinger.com', port: 465, user: 'sends@credoapp.tech', from_name: 'Credo', from_email: 'sends@credoapp.tech', has_pass: false, configured: false };

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Interruptores de Emergencia &amp; Motor de Cédula</h2>
        <p>Controles críticos en tiempo real y configuración de las 3 capas de verificación de identidad (JCE/Verifik, DGII y Foto OCR).</p>
      </div>
    </div>

    <div class="core-panel">
      <h3 class="core-panel-title">Interruptores Tácticos del Sistema</h3>
      <div style="display:flex;flex-direction:column;gap:10px">
        ${switches
          .map((sw) => {
            const on = Boolean(s[sw.key]?.enabled);
            return `
          <div class="core-switch-row">
            <div>
              <strong>${esc(sw.title)}</strong>
              <small>${esc(sw.desc)}</small>
            </div>
            <button type="button" class="tactical-toggle" role="switch" aria-checked="${on ? 'true' : 'false'}" data-ks-key="${sw.key}"></button>
          </div>`;
          })
          .join('')}
      </div>

      <form id="ksMetaForm" class="core-form" style="margin-top:8px">
        <div class="core-field">
          <label>Mensaje de Modo Mantenimiento</label>
          <input name="maint_msg" value="${esc(s.maintenance_mode?.message || 'Credo está en mantenimiento programado. Volvemos en minutos.')}" />
        </div>
        <div class="core-form-grid">
          <div class="core-field"><label>Versión Mínima Android</label><input name="android" value="${esc(minVer.android || '1.0.0')}" class="mono" /></div>
          <div class="core-field"><label>Versión Mínima iOS</label><input name="ios" value="${esc(minVer.ios || '1.0.0')}" class="mono" /></div>
          <label style="display:flex;align-items:center;gap:8px;padding-top:18px;cursor:pointer">
            <input type="checkbox" name="force_update" ${minVer.force_update ? 'checked' : ''} /> Forzar actualización obligatoria
          </label>
        </div>
        <div><button type="submit" class="btn-primary">Guardar Configuración de Emergencia</button></div>
      </form>
    </div>

    <div class="core-panel">
      <div class="core-panel-head">
        <div>
          <h3 class="core-panel-title">Pasarela de Pagos Whop (Credo One + Studio + Webhooks)</h3>
          <p class="core-panel-sub">Conecta tu empresa de Whop para aceptar tarjetas, Apple Pay, Google Pay y suscripciones con activación instantánea y webhook firmado.</p>
        </div>
        <span class="led-badge ${wc.has_api_key && wc.company_id ? 'led-badge--green' : 'led-badge--gold'}">
          <i class="led ${wc.has_api_key && wc.company_id ? 'led--green' : 'led--gold'}"></i>
          ${wc.has_api_key && wc.company_id ? `WHOP ${esc(String(wc.mode || 'live').toUpperCase())} ACTIVO` : 'PENDIENTE DE CREDENCIALES'}
        </span>
      </div>
      <form id="whopCfgForm" class="core-form" style="margin-top:8px">
        <div class="core-form-grid">
          <div class="core-field">
            <label>Company ID (biz_...)</label>
            <input name="company_id" value="${esc(wc.company_id || '')}" placeholder="biz_xxxxxxxxxxxxxx" class="mono" />
          </div>
          <div class="core-field">
            <label>Entorno Whop</label>
            <select name="mode">
              <option value="live" ${wc.mode !== 'sandbox' ? 'selected' : ''}>Producción (Live)</option>
              <option value="sandbox" ${wc.mode === 'sandbox' ? 'selected' : ''}>Pruebas (Sandbox)</option>
            </select>
          </div>
          <div class="core-field">
            <label>Whop API Key ${wc.has_api_key ? '(configurada — deja vacío para conservar)' : ''}</label>
            <input name="api_key" type="password" placeholder="apik_..." autocomplete="off" class="mono" />
          </div>
          <div class="core-field">
            <label>Whop Webhook Secret ${wc.has_webhook_secret ? '(configurado — deja vacío para conservar)' : ''}</label>
            <input name="webhook_secret" type="password" placeholder="ws_..." autocomplete="off" class="mono" />
          </div>
        </div>
        <div class="core-field">
          <label>URL de Webhook para Whop Developer Dashboard</label>
          <input readonly value="${esc(wc.webhook_url || 'https://credoapp.tech/api/webhooks/whop')}" class="mono" />
        </div>
        <div class="core-actions-row">
          <button type="submit" class="btn-primary">Guardar Configuración Whop</button>
          <button type="button" class="btn-gold" id="testWhopConnBtn">Probar Conexión Whop</button>
          <button type="button" class="btn-gold" id="syncWhopCatalogBtn">Sincronizar Productos y Suscripciones en Whop</button>
        </div>
      </form>
      ${
        (whopCat?.plans || []).length
          ? `
        <div class="core-table-wrap" style="margin-top:12px">
          <table class="core-table">
            <thead><tr><th>Plan Credo One</th><th>Producto Whop</th><th>Plan Mensual</th><th>Plan Anual</th></tr></thead>
            <tbody>
              ${whopCat.plans
                .map(
                  (p) => `
                <tr>
                  <th scope="row">${esc(p.display_name)} <span class="mono" style="font-size:11px;color:var(--c-muted)">(${esc(p.sku)})</span></th>
                  <td data-label="Producto" class="mono">${esc(p.whop_product_id || '—')}</td>
                  <td data-label="Mensual" class="mono">${esc(p.whop_plan_id_monthly || '—')} ($${(Number(p.price_monthly_cents || 0) / 100).toFixed(2)})</td>
                  <td data-label="Anual" class="mono">${esc(p.whop_plan_id_annual || '—')} ($${(Number(p.price_annual_cents || 0) / 100).toFixed(2)})</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`
          : ''
      }
    </div>

    <div class="core-panel">
      <div class="core-panel-head">
        <div>
          <h3 class="core-panel-title">Correo Institucional y Códigos OTP (SMTP)</h3>
          <p class="core-panel-sub">Envía códigos de verificación de 6 dígitos, recuperación de contraseña y avisos de seguridad desde tu buzón institucional (${esc(sc.user || 'sends@credoapp.tech')}).</p>
        </div>
        <span class="led-badge ${sc.configured ? 'led-badge--green' : 'led-badge--gold'}">
          <i class="led ${sc.configured ? 'led--green' : 'led--gold'}"></i>
          ${sc.configured ? 'SMTP ACTIVO' : 'FALTA CONTRASEÑA SMTP'}
        </span>
      </div>
      <form id="smtpCfgForm" class="core-form" style="margin-top:8px">
        <div class="core-form-grid">
          <div class="core-field">
            <label>Servidor SMTP</label>
            <input name="host" value="${esc(sc.host || 'smtp.hostinger.com')}" class="mono" />
          </div>
          <div class="core-field">
            <label>Puerto SMTP (465 SSL / 587 TLS)</label>
            <input name="port" type="number" value="${esc(String(sc.port || 465))}" class="mono" />
          </div>
          <div class="core-field">
            <label>Correo Institucional (Remitente)</label>
            <input name="user" type="email" value="${esc(sc.user || 'sends@credoapp.tech')}" placeholder="sends@credoapp.tech" class="mono" />
          </div>
          <div class="core-field">
            <label>Nombre Visible</label>
            <input name="from_name" value="${esc(sc.from_name || 'Credo')}" />
          </div>
          <div class="core-field">
            <label>Contraseña del Buzón ${sc.has_pass ? '(configurada — deja vacío para conservar)' : '(requerida para enviar)'}</label>
            <input name="pass" type="password" placeholder="Contraseña de sends@credoapp.tech" autocomplete="off" />
          </div>
          <div class="core-field">
            <label>Correo de Prueba (Opcional)</label>
            <input id="smtpTestTo" name="test_to" type="email" placeholder="tu@correo.com" />
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
          <input type="checkbox" name="enabled" ${sc.enabled !== false ? 'checked' : ''} /> Activar envío de códigos OTP y recuperación de contraseña
        </label>
        <div class="core-actions-row">
          <button type="submit" class="btn-primary">Guardar Correo SMTP</button>
          <button type="button" class="btn-gold" id="testSmtpBtn">Probar y Enviar Correo de Prueba</button>
        </div>
      </form>
    </div>

    <div class="core-panel">
      <div class="core-panel-head">
        <div>
          <h3 class="core-panel-title">Motor de Identidad Autónomo (Moldes JSON + Biometría Facial)</h3>
          <p class="core-panel-sub">100% local en servidor, sin bases de datos externas (Verifik/DGII desactivadas). Lee el molde JSON del país, valida dígitos verificadores/MRZ con OpenCV + Tesseract y compara biométricamente la selfie con YuNet + SFace ONNX.</p>
        </div>
        <span class="led-badge led-badge--green">
          <i class="led led--green"></i>
          100% LOCAL · SIN APIS EXTERNAS
        </span>
      </div>
      <div class="core-form-grid" style="margin-top:8px">
        <div class="core-field"><label>Catálogo de Moldes JSON</label><input readonly value="21 países + Pasaporte ICAO MRZ (id-templates.json)" class="mono" /></div>
        <div class="core-field"><label>Motor Facial Biométrico</label><input readonly value="OpenCV YuNet + SFace 128-D ONNX (Local)" class="mono" /></div>
      </div>
    </div>

    <div class="core-panel">
      <div class="core-panel-head">
        <div>
          <h3 class="core-panel-title">Video y Pre-registro de Lanzamiento (Acceso Fácil)</h3>
          <p class="core-panel-sub">Video introductorio con botón Saltar seguido del panel simple para personas mayores (Edad, Nombre, WhatsApp y Foto de 50 puntos cifrados).</p>
        </div>
        <span class="led-badge ${lpc.enabled !== false ? 'led-badge--green' : 'led-badge--muted'}">
          <i class="led ${lpc.enabled !== false ? 'led--green' : 'led--muted'}"></i>
          ${lpc.enabled !== false ? 'ACTIVO' : 'DESACTIVADO'}
        </span>
      </div>
      <form id="launchPreregCfgForm" class="core-form" style="margin-top:8px">
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer">
          <input type="checkbox" name="enabled" ${lpc.enabled !== false ? 'checked' : ''} /> Activar pantalla de video + pre-registro para nuevos visitantes
        </label>
        <div class="core-form-grid">
          <div class="core-field">
            <label>URL del video de bienvenida (.mp4)</label>
            <input name="video_url" value="${esc(lpc.video_url || '')}" placeholder="/media/launch-intro.mp4 o https://..." class="mono" />
          </div>
          <div class="core-field">
            <label>Título de bienvenida</label>
            <input name="headline" value="${esc(lpc.headline || 'Bienvenido a Credo')}" />
          </div>
        </div>
        <div class="core-field">
          <label>Subtítulo de bienvenida</label>
          <input name="subtitle" value="${esc(lpc.subtitle || 'Tu espacio de fe, oración, radio en vivo y comunidad.')}" />
        </div>
        <div><button type="submit" class="btn-primary">Guardar Video y Pre-registro</button></div>
      </form>
    </div>
  `;

  vp.querySelectorAll('[data-ks-key]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const key = btn.dataset.ksKey;
      const next = btn.getAttribute('aria-checked') !== 'true';
      if (key === 'maintenance_mode' && next && !confirm('¿ACTIVAR MODO MANTENIMIENTO GLOBAL? Los usuarios públicos verán 503.')) return;
      try {
        const cur = s[key] || {};
        await api('/settings', {
          method: 'PUT',
          body: { settings: { [key]: { ...cur, enabled: next } } },
        });
        toast(`${key}: ${next ? 'ACTIVADO' : 'DESACTIVADO'}`, next ? 'err' : 'ok');
        renderSettingsView(vp);
      } catch (err) {
        toast(err.message, 'err');
      }
    })
  );

  $('ksMetaForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await api('/settings', {
        method: 'PUT',
        body: {
          settings: {
            maintenance_mode: { ...(s.maintenance_mode || {}), message: String(fd.get('maint_msg') || '') },
            min_mobile_version: {
              android: String(fd.get('android') || '1.0.0'),
              ios: String(fd.get('ios') || '1.0.0'),
              force_update: fd.get('force_update') === 'on',
            },
          },
        },
      });
      toast('Parámetros del sistema guardados', 'ok');
      renderSettingsView(vp);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('launchPreregCfgForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await api('/settings', {
        method: 'PUT',
        body: {
          settings: {
            launch_prereg_config: {
              enabled: fd.get('enabled') === 'on',
              video_url: String(fd.get('video_url') || '').trim(),
              skip_after_sec: 0,
              headline: String(fd.get('headline') || 'Bienvenido a Credo').trim() || 'Bienvenido a Credo',
              subtitle:
                String(fd.get('subtitle') || 'Tu espacio de fe, oración, radio en vivo y comunidad.').trim() ||
                'Tu espacio de fe, oración, radio en vivo y comunidad.',
            },
          },
        },
      });
      toast('Configuración de video y pre-registro guardada', 'ok');
      renderSettingsView(vp);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('whopCfgForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await api('/settings', {
        method: 'PUT',
        body: {
          settings: {
            whop_config: {
              enabled: true,
              mode: String(fd.get('mode') || 'live'),
              company_id: String(fd.get('company_id') || '').trim(),
              api_key: String(fd.get('api_key') || '').trim(),
              webhook_secret: String(fd.get('webhook_secret') || '').trim(),
            },
          },
        },
      });
      toast('Configuración de Whop guardada', 'ok');
      renderSettingsView(vp);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('testWhopConnBtn')?.addEventListener('click', async () => {
    try {
      const res = await api('/whop/test', { method: 'POST' });
      toast(res.ok ? `Whop conectado: ${res.company_title || res.company_id}` : res.error || 'Error Whop', res.ok ? 'ok' : 'err');
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('syncWhopCatalogBtn')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Sincronizando en Whop…';
    try {
      const res = await api('/whop/sync', { method: 'POST' });
      toast(res.ok ? `Catálogo sincronizado (${res.catalog?.plans?.length || 0} productos + suscripciones)` : res.error || 'Error sincronizando', res.ok ? 'ok' : 'err');
      renderSettingsView(vp);
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
      btn.textContent = 'Sincronizar Productos y Suscripciones en Whop';
    }
  });

  $('smtpCfgForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const userEmail = String(fd.get('user') || '').trim() || 'sends@credoapp.tech';
    try {
      await api('/settings', {
        method: 'PUT',
        body: {
          settings: {
            smtp_config: {
              enabled: fd.get('enabled') === 'on',
              host: String(fd.get('host') || '').trim() || 'smtp.hostinger.com',
              port: Number(fd.get('port') || 465) || 465,
              user: userEmail,
              from_name: String(fd.get('from_name') || '').trim() || 'Credo',
              from_email: userEmail,
              pass: String(fd.get('pass') || '').trim(),
            },
          },
        },
      });
      toast('Correo institucional SMTP guardado', 'ok');
      renderSettingsView(vp);
    } catch (err) {
      toast(err.message, 'err');
    }
  });

  $('testSmtpBtn')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    const to = String($('smtpTestTo')?.value || '').trim();
    try {
      const res = await api('/smtp/test', { method: 'POST', body: to ? { to } : {} });
      toast(
        res.sent_to ? `Correo de prueba enviado a ${res.sent_to}` : `Conexión SMTP verificada (${res.from})`,
        'ok'
      );
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('cedulaProvForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    try {
      await api('/settings', {
        method: 'PUT',
        body: {
          settings: {
            cedula_providers: {
              verifik_token: String(fd.get('verifik_token') || '').trim(),
              custom_api_url: String(fd.get('custom_api_url') || '').trim(),
              custom_api_key: String(fd.get('custom_api_key') || '').trim(),
              enable_dgii: fd.get('enable_dgii') === 'on',
              enable_photo_ocr: fd.get('enable_photo_ocr') === 'on',
            },
          },
        },
      });
      toast('Motor de verificación de cédula actualizado', 'ok');
      renderSettingsView(vp);
    } catch (err) {
      toast(err.message, 'err');
    }
  });
}

function formatMailDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('es-DO', { day: '2-digit', month: 'short' });
}

function buildMailReaderSrcDoc(msg) {
  if (msg.html && String(msg.html).trim()) {
    return String(msg.html);
  }
  const safeText = esc(msg.text || '(Mensaje sin contenido)')
    .replace(/\r?\n/g, '<br />');
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" /></head><body style="margin:0;padding:24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.6;color:#0F172A;background:#FFFFFF;">${safeText}</body></html>`;
}

function openComposeMailModal(prefill = {}, onSent = null) {
  const modalTitle = prefill.inReplyTo ? 'Responder correo (Diseño Credo)' : 'Redactar correo oficial (Diseño Credo)';
  const html = `
    <form id="composeMailForm" class="core-form" style="display:flex;flex-direction:column;gap:10px">
      <div class="core-form-grid">
        <div class="core-field">
          <label>Para (uno o varios separados por coma)</label>
          <input name="to" required value="${esc(prefill.to || '')}" placeholder="destinatario@correo.com" />
        </div>
        <div class="core-field">
          <label>CC (Opcional)</label>
          <input name="cc" value="${esc(prefill.cc || '')}" placeholder="copia@correo.com" />
        </div>
      </div>
      <div class="core-form-grid">
        <div class="core-field">
          <label>Asunto</label>
          <input name="subject" required value="${esc(prefill.subject || '')}" placeholder="Asunto del correo" />
        </div>
        <div class="core-field">
          <label>Etiqueta / Categoría</label>
          <select name="eyebrow">
            ${['Comunicado Oficial', 'Respuesta', 'Atención Institucional', 'Aviso de Seguridad', 'Bienvenida']
              .map((opt) => `<option value="${esc(opt)}" ${(prefill.eyebrow || 'Comunicado Oficial') === opt ? 'selected' : ''}>${esc(opt)}</option>`)
              .join('')}
          </select>
        </div>
      </div>
      <div class="core-field">
        <label>Encabezado dentro del diseño Credo (Opcional · usa el asunto si queda vacío)</label>
        <input name="title" value="${esc(prefill.title || '')}" placeholder="Título visible dentro de la tarjeta HTML" />
      </div>
      <div class="core-field">
        <label>Mensaje</label>
        <textarea name="message" required rows="6" placeholder="Escribe tu mensaje aquí. Se enviará automáticamente envuelto en la plantilla HTML oficial de Credo...">${esc(prefill.message || '')}</textarea>
      </div>
      <div class="core-form-grid">
        <div class="core-field">
          <label>Botón CTA · Texto (Opcional)</label>
          <input name="cta_label" value="${esc(prefill.ctaLabel || '')}" placeholder="Ej. Abrir Credo" />
        </div>
        <div class="core-field">
          <label>Botón CTA · Enlace HTTPS (Opcional)</label>
          <input name="cta_url" value="${esc(prefill.ctaUrl || '')}" placeholder="https://credoapp.tech" />
        </div>
      </div>
      <div class="core-field">
        <label>Nota institucional al pie (Opcional)</label>
        <input name="security_note" value="${esc(prefill.securityNote || '')}" placeholder="Ej. Mensaje oficial enviado por el equipo de Credo." />
      </div>

      <div id="composePreviewWrap" hidden>
        <div style="font-size:11.5px;font-weight:700;color:#93C5FD;margin-bottom:6px">Vista previa exacta con plantilla maestra Credo:</div>
        <iframe id="composePreviewFrame" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" style="width:100%;height:380px;border:1px solid var(--c-border);border-radius:10px;background:#F1F5F9"></iframe>
      </div>

      <div class="core-actions-row" style="justify-content:flex-end;margin-top:4px">
        <button type="button" class="btn-ghost" id="composePreviewBtn">Vista previa diseño Credo</button>
        <button type="submit" class="btn-primary" id="composeSendBtn">Enviar con diseño Credo</button>
      </div>
    </form>
  `;

  openModal(modalTitle, html, (bodyEl) => {
    const form = bodyEl.querySelector('#composeMailForm');
    const prevBtn = bodyEl.querySelector('#composePreviewBtn');
    const sendBtn = bodyEl.querySelector('#composeSendBtn');
    const prevWrap = bodyEl.querySelector('#composePreviewWrap');
    const prevFrame = bodyEl.querySelector('#composePreviewFrame');

    const collectPayload = () => {
      const fd = new FormData(form);
      return {
        to: String(fd.get('to') || '').trim(),
        cc: String(fd.get('cc') || '').trim(),
        subject: String(fd.get('subject') || '').trim(),
        eyebrow: String(fd.get('eyebrow') || 'Comunicado Oficial').trim(),
        title: String(fd.get('title') || '').trim(),
        message: String(fd.get('message') || '').trim(),
        cta_label: String(fd.get('cta_label') || '').trim(),
        cta_url: String(fd.get('cta_url') || '').trim(),
        security_note: String(fd.get('security_note') || '').trim(),
        in_reply_to: prefill.inReplyTo || '',
        references: prefill.references || '',
      };
    };

    prevBtn?.addEventListener('click', async () => {
      prevBtn.disabled = true;
      try {
        const res = await api('/mail/preview', { method: 'POST', body: collectPayload() });
        if (prevFrame && prevWrap) {
          prevFrame.srcdoc = res.html || '';
          prevWrap.hidden = false;
        }
      } catch (err) {
        toast(err.message || 'No se pudo generar la vista previa.', 'err');
      } finally {
        prevBtn.disabled = false;
      }
    });

    form?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (sendBtn) {
        sendBtn.disabled = true;
        sendBtn.textContent = 'Enviando…';
      }
      try {
        const res = await api('/mail/send', { method: 'POST', body: collectPayload() });
        closeModal();
        toast(
          res.saved_to_sent
            ? 'Correo enviado con diseño Credo y guardado en Enviados'
            : 'Correo enviado con diseño Credo',
          'ok'
        );
        if (typeof onSent === 'function') onSent();
      } catch (err) {
        toast(err.message || 'No se pudo enviar el correo.', 'err');
        if (sendBtn) {
          sendBtn.disabled = false;
          sendBtn.textContent = 'Enviar con diseño Credo';
        }
      }
    });
  });
}

async function renderMailView(vp) {
  let activeFolder = state.mailFolder || 'inbox';
  let activePage = Number(state.mailPage || 1) || 1;
  let searchTerm = String(state.mailSearch || '');
  let selectedUid = state.mailSelectedUid || null;

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Correo Institucional (sends@credoapp.tech)</h2>
        <p>Bandeja en tiempo real sincronizada con Hostinger IMAP. Todos los correos enviados y respondidos aquí aplican automáticamente la plantilla HTML maestra de Credo.</p>
      </div>
      <div class="core-actions-row">
        <button type="button" class="btn-ghost" id="mailRefreshBtn">Actualizar</button>
        <button type="button" class="btn-primary" id="mailComposeTopBtn">+ Redactar con diseño Credo</button>
      </div>
    </div>
    <div class="mail-shell" id="mailShellMount">
      <div class="mail-folders" id="mailFoldersPane"><div class="core-empty">Cargando carpetas…</div></div>
      <div class="mail-list-col" id="mailListPane"><div class="core-empty">Cargando mensajes…</div></div>
      <div class="mail-reader-col" id="mailReaderPane"><div class="core-empty">Selecciona un correo para leerlo aquí.</div></div>
    </div>
  `;

  const foldersPane = $('mailFoldersPane');
  const listPane = $('mailListPane');
  const readerPane = $('mailReaderPane');

  const updateInboxBadge = (folders) => {
    const inboxF = (folders || []).find((f) => f.key === 'inbox');
    const b = $('navBadgeMail');
    if (b && inboxF) {
      b.textContent = String(inboxF.unseen || 0);
      b.hidden = Number(inboxF.unseen || 0) === 0;
    }
  };

  const renderReaderMessage = (msg) => {
    if (!readerPane || !msg) return;
    const fromStr = msg.from?.name ? `${msg.from.name} <${msg.from.address}>` : (msg.from?.address || 'Desconocido');
    const toStr = (msg.to || []).map((t) => (t.name ? `${t.name} <${t.address}>` : t.address)).filter(Boolean).join(', ') || '—';
    const replyTarget = msg.reply_to?.address || msg.from?.address || '';
    const dateFull = msg.date ? new Date(msg.date).toLocaleString('es-DO') : '';
    const atts = Array.isArray(msg.attachments) ? msg.attachments : [];

    readerPane.innerHTML = `
      <div class="mail-reader-head">
        <div class="core-actions-row" style="justify-content:space-between;align-items:flex-start">
          <h3 class="mail-reader-title">${esc(msg.subject || '(Sin asunto)')}</h3>
          <div class="mail-reader-actions">
            ${replyTarget ? `<button type="button" class="btn-primary" id="mailReplyBtn">Responder</button>` : ''}
            <button type="button" class="action-pill" id="mailToggleSeenBtn">Marcar no leído</button>
            <button type="button" class="action-pill" id="mailToggleStarBtn">${msg.flagged ? '★ Quitar estrella' : '☆ Destacar'}</button>
            <button type="button" class="action-pill action-pill--danger" id="mailDeleteBtn">${activeFolder === 'trash' ? 'Eliminar definitivo' : 'Mover a papelera'}</button>
          </div>
        </div>
        <div class="mail-reader-meta">
          <span><strong>De:</strong> ${esc(fromStr)}</span>
          <span><strong>Para:</strong> ${esc(toStr)}</span>
          <span><strong>Fecha:</strong> ${esc(dateFull)}</span>
        </div>
        ${
          atts.length > 0
            ? `<div class="mail-attach-row">${atts.map((a) => `<span class="mail-attach-chip">📎 ${esc(a.filename)} (${Math.max(1, Math.round((a.size || 0) / 1024))} KB)</span>`).join('')}</div>`
            : ''
        }
      </div>
      <iframe id="mailBodyFrame" class="mail-iframe" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe>
    `;

    const iframe = $('mailBodyFrame');
    if (iframe) iframe.srcdoc = buildMailReaderSrcDoc(msg);

    $('mailReplyBtn')?.addEventListener('click', () => {
      const subj = /^re:/i.test(msg.subject || '') ? msg.subject : `Re: ${msg.subject || ''}`;
      const refs = [msg.references, msg.message_id].filter(Boolean).join(' ').trim();
      openComposeMailModal(
        {
          to: replyTarget,
          subject: subj,
          eyebrow: 'Respuesta',
          title: subj,
          inReplyTo: msg.message_id || '',
          references: refs,
        },
        () => loadMailState()
      );
    });

    $('mailToggleSeenBtn')?.addEventListener('click', async () => {
      try {
        await api(`/mail/messages/${msg.uid}/flags`, {
          method: 'PATCH',
          body: { folder: activeFolder, seen: false },
        });
        toast('Marcado como no leído', 'ok');
        await loadMailState();
      } catch (err) {
        toast(err.message, 'err');
      }
    });

    $('mailToggleStarBtn')?.addEventListener('click', async () => {
      try {
        const nextFlag = !msg.flagged;
        await api(`/mail/messages/${msg.uid}/flags`, {
          method: 'PATCH',
          body: { folder: activeFolder, flagged: nextFlag },
        });
        msg.flagged = nextFlag;
        const btn = $('mailToggleStarBtn');
        if (btn) btn.textContent = nextFlag ? '★ Quitar estrella' : '☆ Destacar';
        await loadMailState(false);
      } catch (err) {
        toast(err.message, 'err');
      }
    });

    $('mailDeleteBtn')?.addEventListener('click', async () => {
      const permanent = activeFolder === 'trash';
      if (permanent && !confirm('¿Eliminar este correo permanentemente?')) return;
      try {
        await api(`/mail/messages/${msg.uid}?folder=${encodeURIComponent(activeFolder)}&permanent=${permanent ? '1' : '0'}`, {
          method: 'DELETE',
        });
        toast(permanent ? 'Correo eliminado permanentemente' : 'Movido a la papelera', 'ok');
        selectedUid = null;
        state.mailSelectedUid = null;
        readerPane.innerHTML = `<div class="core-empty">Selecciona un correo para leerlo aquí.</div>`;
        await loadMailState();
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  };

  const openMessageByUid = async (uid) => {
    selectedUid = uid;
    state.mailSelectedUid = uid;
    if (readerPane) readerPane.innerHTML = `<div class="core-empty">Cargando correo…</div>`;
    try {
      const res = await api(`/mail/messages/${uid}?folder=${encodeURIComponent(activeFolder)}`);
      if (res?.message) {
        renderReaderMessage(res.message);
        const rowEl = listPane?.querySelector(`[data-mail-uid="${uid}"]`);
        rowEl?.classList.remove('is-unread');
        rowEl?.querySelector('.mail-unread-dot')?.remove();
        listPane?.querySelectorAll('.mail-row').forEach((r) => r.classList.toggle('is-active', Number(r.dataset.mailUid) === Number(uid)));
      }
    } catch (err) {
      if (readerPane) readerPane.innerHTML = `<div class="core-empty">${esc(err.message || 'No se pudo cargar el mensaje.')}</div>`;
    }
  };

  const loadMailState = async (autoOpenFirst = false) => {
    try {
      const [fRes, mRes] = await Promise.all([
        api('/mail/folders'),
        api(`/mail/messages?folder=${encodeURIComponent(activeFolder)}&page=${activePage}&limit=30&q=${encodeURIComponent(searchTerm)}`),
      ]);
      const folders = fRes.folders || [];
      updateInboxBadge(folders);

      if (foldersPane) {
        foldersPane.innerHTML = `
          <button type="button" class="btn-primary" id="mailComposeSideBtn" style="width:100%">+ Redactar</button>
          <div class="mail-acct-pill mono">${esc(fRes.account || 'sends@credoapp.tech')}</div>
          <div style="display:flex;flex-direction:column;gap:4px;margin-top:4px">
            ${folders
              .map(
                (f) => `
                  <button type="button" class="mail-folder-btn ${f.key === activeFolder ? 'is-active' : ''}" data-mail-folder="${esc(f.key)}">
                    <span>${esc(f.label)}</span>
                    ${f.unseen > 0 ? `<span class="mail-folder-cnt">${f.unseen}</span>` : `<span style="font-size:11px;color:var(--c-muted)">${f.messages}</span>`}
                  </button>`
              )
              .join('')}
          </div>
        `;
        $('mailComposeSideBtn')?.addEventListener('click', () => openComposeMailModal({}, () => loadMailState()));
        foldersPane.querySelectorAll('[data-mail-folder]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            activeFolder = btn.dataset.mailFolder;
            activePage = 1;
            selectedUid = null;
            state.mailFolder = activeFolder;
            state.mailPage = 1;
            state.mailSelectedUid = null;
            if (readerPane) readerPane.innerHTML = `<div class="core-empty">Selecciona un correo para leerlo aquí.</div>`;
            await loadMailState(true);
          });
        });
      }

      const msgs = mRes.messages || [];
      const totalPages = Math.max(1, Math.ceil((mRes.total || 0) / (mRes.limit || 30)));
      if (listPane) {
        listPane.innerHTML = `
          <div class="mail-list-head">
            <input id="mailSearchInput" type="search" value="${esc(searchTerm)}" placeholder="Buscar por asunto, remitente…" />
            <button type="button" class="btn-ghost" id="mailSearchGoBtn" style="height:34px;padding:0 10px">Buscar</button>
          </div>
          <div class="mail-list-scroll">
            ${
              msgs.length > 0
                ? msgs
                    .map((m) => {
                      const person = activeFolder === 'sent'
                        ? (m.to?.[0]?.name || m.to?.[0]?.address || 'Destinatario')
                        : (m.from?.name || m.from?.address || 'Remitente');
                      return `
                        <button type="button" class="mail-row ${m.seen ? '' : 'is-unread'} ${Number(selectedUid) === Number(m.uid) ? 'is-active' : ''}" data-mail-uid="${m.uid}">
                          <div class="mail-row-top">
                            <span class="mail-row-sender">
                              ${m.seen ? '' : '<span class="mail-unread-dot"></span>'}
                              ${m.flagged ? '<span style="color:#F59E0B">★</span>' : ''}
                              <span>${esc(person)}</span>
                            </span>
                            <span class="mail-row-date">${esc(formatMailDate(m.date))}</span>
                          </div>
                          <div class="mail-row-subj">${esc(m.subject || '(Sin asunto)')}</div>
                        </button>`;
                    })
                    .join('')
                : `<div class="core-empty" style="padding:28px 16px">No hay correos en esta carpeta.</div>`
            }
          </div>
          <div class="mail-list-foot">
            <span>${mRes.total || 0} correos · Pág ${activePage}/${totalPages}</span>
            <div style="display:flex;gap:6px">
              <button type="button" class="action-pill" id="mailPrevPageBtn" ${activePage <= 1 ? 'disabled' : ''}>‹</button>
              <button type="button" class="action-pill" id="mailNextPageBtn" ${activePage >= totalPages ? 'disabled' : ''}>›</button>
            </div>
          </div>
        `;

        const doSearch = async () => {
          searchTerm = String($('mailSearchInput')?.value || '').trim();
          state.mailSearch = searchTerm;
          activePage = 1;
          state.mailPage = 1;
          await loadMailState(false);
        };
        $('mailSearchGoBtn')?.addEventListener('click', doSearch);
        $('mailSearchInput')?.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            doSearch();
          }
        });
        $('mailPrevPageBtn')?.addEventListener('click', async () => {
          if (activePage > 1) {
            activePage -= 1;
            state.mailPage = activePage;
            await loadMailState(false);
          }
        });
        $('mailNextPageBtn')?.addEventListener('click', async () => {
          if (activePage < totalPages) {
            activePage += 1;
            state.mailPage = activePage;
            await loadMailState(false);
          }
        });
        listPane.querySelectorAll('[data-mail-uid]').forEach((row) => {
          row.addEventListener('click', () => openMessageByUid(Number(row.dataset.mailUid)));
        });
      }

      if (autoOpenFirst && msgs.length > 0 && !selectedUid) {
        await openMessageByUid(msgs[0].uid);
      }
    } catch (err) {
      if (listPane) listPane.innerHTML = `<div class="core-empty" style="padding:24px">${esc(err.message || 'No se pudo conectar con IMAP.')}</div>`;
    }
  };

  $('mailRefreshBtn')?.addEventListener('click', () => loadMailState(false));
  $('mailComposeTopBtn')?.addEventListener('click', () => openComposeMailModal({}, () => loadMailState(false)));

  await loadMailState(true);
}

async function renderAuditView(vp) {
  const data = await api(`/audit?q=${encodeURIComponent(state.auditFilter || '')}&limit=150`);
  const logs = data.logs || [];

  vp.innerHTML = `
    <div class="core-page-head">
      <div>
        <h2>Audit Logs Forenses (Inmutables)</h2>
        <p>Registro completo de cada acción ejecutada en Credo Core OS con estado Antes/Después e IP de origen.</p>
      </div>
      <a href="/api/admin/audit/export.csv" class="btn-gold" download>Exportar Audit CSV</a>
    </div>

    <div class="core-panel">
      <form id="auditFilterForm" class="core-filter-bar">
        <input name="q" type="search" value="${esc(state.auditFilter)}" placeholder="Filtrar por acción, admin, entidad, ID o IP…" style="flex:1;min-width:240px" />
        <button type="submit" class="btn-primary">Buscar</button>
      </form>

      <div class="core-table-wrap">
        <table class="core-table">
          <thead><tr><th>Fecha</th><th>Admin</th><th>Acción</th><th>Entidad</th><th>IP</th><th>Diff</th></tr></thead>
          <tbody>
            ${
              logs.length
                ? logs
                    .map(
                      (l) => `
                <tr>
                  <th scope="row" class="mono">${esc(fmtDate(l.created_at))}</th>
                  <td data-label="Admin" class="mono">@${esc(l.admin_name || 'super_admin')}</td>
                  <td data-label="Acción"><span class="led-badge led-badge--blue">${esc(l.action)}</span></td>
                  <td data-label="Entidad" class="mono">${esc(l.target_type || '')} #${esc(l.target_id || '')}</td>
                  <td data-label="IP" class="mono">${esc(l.ip_address || '—')}</td>
                  <td data-label="Diff"><button type="button" class="action-pill" data-audit-diff="${l.id}">Inspeccionar</button></td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="6" style="text-align:center;color:var(--c-muted);padding:20px">Sin eventos de auditoría que coincidan.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  $('auditFilterForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    state.auditFilter = String(fd.get('q') || '').trim();
    renderAuditView(vp);
  });

  vp.querySelectorAll('[data-audit-diff]').forEach((b) =>
    b.addEventListener('click', () => {
      const log = logs.find((x) => x.id === Number(b.dataset.auditDiff));
      if (!log) return;
      openModal(
        `Auditoría #${log.id} · ${log.action}`,
        `
        <div class="core-grid-2">
          <div>
            <div style="font-size:11px;font-weight:700;color:var(--c-muted);margin-bottom:6px">ANTES (BEFORE)</div>
            <pre class="core-pre">${esc(JSON.stringify(log.before_json || {}, null, 2))}</pre>
          </div>
          <div>
            <div style="font-size:11px;font-weight:700;color:var(--c-gold);margin-bottom:6px">DESPUÉS (AFTER)</div>
            <pre class="core-pre">${esc(JSON.stringify(log.after_json || {}, null, 2))}</pre>
          </div>
        </div>
      `
      );
    })
  );
}

/* ==================== GLOBAL EVENT DELEGATION & BOOT ==================== */

function bindGlobalEvents() {
  // SPA link clicks
  document.addEventListener('click', async (e) => {
    const routeLink = e.target.closest('a[data-route]');
    if (routeLink) {
      e.preventDefault();
      navigate(routeLink.dataset.route);
      return;
    }

    const histBtn = e.target.closest('[data-ip-history]');
    if (histBtn) {
      openIpHistoryModal(histBtn.dataset.ipHistory);
      return;
    }

    const banBtn = e.target.closest('[data-quick-ban-ip]');
    if (banBtn) {
      openBanIpModal(banBtn.dataset.quickBanIp);
      return;
    }

    const kickBtn = e.target.closest('[data-force-logout-ip]');
    if (kickBtn) {
      try {
        await api('/network/force-logout', {
          method: 'POST',
          body: {
            ip: kickBtn.dataset.forceLogoutIp || undefined,
            user_id: kickBtn.dataset.forceLogoutUid ? Number(kickBtn.dataset.forceLogoutUid) : undefined,
          },
        });
        toast('Sesión expulsada en tiempo real', 'ok');
      } catch (err) {
        toast(err.message, 'err');
      }
      return;
    }

    const cmdBtn = e.target.closest('[data-cmd]');
    if (cmdBtn) {
      $('cmdPaletteDlg')?.close();
      const kind = cmdBtn.dataset.cmd;
      if (kind === 'user') navigate(`/diosesmiguia/users/${cmdBtn.dataset.id}`);
      else if (kind === 'ip') openIpHistoryModal(cmdBtn.dataset.ip);
      else if (kind === 'campaign') {
        state.adApprovalFilters = { filter: 'all', q: '' };
        navigate('/diosesmiguia/ad-approvals');
      } else if (kind === 'ad') {
        navigate('/diosesmiguia/ads');
      } else if (kind === 'post') {
        state.activeTabs.content = 'posts';
        state.contentFilters = { kind: 'all', q: cmdBtn.dataset.q || '' };
        navigate('/diosesmiguia/content');
      }
    }
  });

  window.addEventListener('popstate', () => {
    if (state.admin) navigate(window.location.pathname || BASE_PATH, false);
  });

  // Sidebar collapse & mobile drawer
  $('coreCollapseBtn')?.addEventListener('click', () => {
    const shell = $('coreApp');
    const collapsed = shell.classList.toggle('is-collapsed');
    $('coreCollapseBtn').textContent = collapsed ? '›' : '‹';
  });

  $('coreMobileMenuBtn')?.addEventListener('click', () => {
    $('coreSidebar')?.classList.add('is-open');
    if ($('coreMobileScrim')) $('coreMobileScrim').hidden = false;
  });
  $('coreMobileScrim')?.addEventListener('click', closeMobileDrawer);

  // Command palette trigger & Cmd/Ctrl+K shortcut
  $('coreCmdOpenBtn')?.addEventListener('click', openCmdPalette);
  $('cmdCloseBtn')?.addEventListener('click', () => $('cmdPaletteDlg')?.close());
  $('cmdPaletteInput')?.addEventListener('input', (e) => {
    clearTimeout(cmdDebounce);
    cmdDebounce = setTimeout(() => runCmdSearch(e.target.value), 180);
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      if (!state.admin) return;
      e.preventDefault();
      openCmdPalette();
    }
  });

  // Logout (clears HttpOnly SameSite=Strict session cookie on server)
  $('coreLogoutBtn')?.addEventListener('click', async () => {
    try {
      await fetch('/api/admin/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    state.token = '';
    state.admin = null;
    localStorage.removeItem(TOKEN_KEY);
    showLoginGate('');
  });

  // Step 1: Primary Super-Admin credentials -> transitions to Step 2A (verify_2fa) or Step 2B (enroll_2fa)
  $('coreLoginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('coreLoginErr');
    const btn = $('coreLoginSubmit');
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Verificando credenciales…';
    try {
      const res = await api('/auth/login', {
        method: 'POST',
        body: {
          identifier: $('coreLoginId').value.trim(),
          password: $('coreLoginPass').value,
        },
      });
      $('coreLoginPass').value = '';
      if (res.step === 'enroll_2fa') {
        setAuthGateStep('enroll_2fa', res);
      } else if (res.step === 'verify_2fa') {
        setAuthGateStep('verify_2fa', res);
      } else if (res.authenticated && res.admin) {
        state.admin = res.admin;
        showAppShell();
      }
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Continuar a Verificación 2FA';
    }
  });

  // Back to Step 1 from 2FA verification
  $('core2faBackBtn')?.addEventListener('click', () => {
    setAuthGateStep('credentials');
    $('coreLoginId')?.focus();
  });

  // Step 2A: Direct A2F-only login OR Verify 6-digit TOTP (with challenge_token) -> establishes HttpOnly MFA session
  $('core2faVerifyForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('core2faVerifyErr');
    const btn = $('core2faVerifySubmit');
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Validando código A2F…';
    const isDirectA2f = !state.pending2faChallengeToken;
    try {
      const otpVal = $('core2faCode').value.trim();
      const res = isDirectA2f
        ? await api('/auth/login', { method: 'POST', body: { totp_code: otpVal } })
        : await api('/auth/login/2fa', {
            method: 'POST',
            body: { challenge_token: state.pending2faChallengeToken, totp_code: otpVal },
          });
      state.admin = res.admin;
      state.pending2faChallengeToken = '';
      $('core2faCode').value = '';
      if (res.method === 'backup_code' || res.method === 'voxon_backup_code') {
        toast('Acceso con código de respaldo aprobado.', 'info');
      }
      showAppShell();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar con A2F';
    }
  });

  // Step 2B: Confirm first-time 2FA QR enrollment -> shows 8 single-use emergency backup codes
  $('core2faEnrollForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('core2faEnrollErr');
    const btn = $('core2faEnrollSubmit');
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Activando llave 2FA…';
    try {
      const res = await api('/auth/enroll-2fa/confirm', {
        method: 'POST',
        body: {
          setup_token: state.pending2faSetupToken,
          totp_code: $('core2faEnrollCode').value.trim(),
        },
      });
      state.admin = res.admin;
      $('core2faEnrollCode').value = '';
      if (Array.isArray(res.backup_codes) && res.backup_codes.length) {
        setAuthGateStep('backup_codes', { backup_codes: res.backup_codes });
      } else {
        showAppShell();
      }
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Activar 2FA y Entrar a Credo OS';
    }
  });

  // Step 3: Copy & finish emergency recovery codes screen
  $('core2faCopyBackupBtn')?.addEventListener('click', async () => {
    if (!state.lastBackupCodes?.length) return;
    await navigator.clipboard.writeText(state.lastBackupCodes.join('\n')).catch(() => {});
    toast('8 códigos de emergencia copiados al portapapeles', 'ok');
  });

  $('core2faFinishBackupBtn')?.addEventListener('click', () => {
    state.lastBackupCodes = [];
    showAppShell();
  });

  // Show/hide password toggle on single-use invite registration form
  $('invTogglePass')?.addEventListener('click', () => {
    const inp = $('invPassword');
    const btn = $('invTogglePass');
    if (!inp || !btn) return;
    const nextShow = inp.type === 'password';
    inp.type = nextShow ? 'text' : 'password';
    btn.textContent = nextShow ? 'Ocultar' : 'Mostrar';
    btn.setAttribute('aria-pressed', nextShow ? 'true' : 'false');
    inp.focus();
  });

  $('coreInviteGoLogin')?.addEventListener('click', () => {
    try {
      history.replaceState(null, '', BASE_PATH);
    } catch {}
    showLoginGate('');
  });
}

function initPostInteractionValidation(formEl) {
  if (!formEl || formEl.dataset.mwgBound === '1') return;
  formEl.dataset.mwgBound = '1';

  const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports?.('selector(:user-invalid)');
  const dirtyState = new WeakMap();
  const flagged = new WeakSet();
  const announced = new WeakSet();

  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.className = 'visually-hidden';
  document.body.append(announcer);
  let announceTimer = null;
  let announcedField = null;

  const linkError = (el, shown) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const spokenText = (node) => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => n.replaceWith(`${n.getAttribute('aria-label')}: `));
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };

  const announceError = (el) => {
    const errEl = document.getElementById(el.dataset.error || '');
    if (!errEl) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = setTimeout(() => {
      announcer.textContent = label + spokenText(errEl);
    }, 500);
  };

  const syncAria = (el, announce = false) => {
    if (!el?.matches?.('input, select, textarea')) return;
    const invalid = supportsUserInvalid ? el.matches(':user-invalid') : el.classList.contains('user-invalid-fallback');
    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  const updateFallback = (el, announce = false) => {
    if (supportsUserInvalid || !el?.validity) return;
    const isValid = el.validity.valid;
    el.classList.toggle('user-invalid-fallback', !isValid);
    el.classList.toggle('user-valid-fallback', isValid);
    syncAria(el, announce);
  };

  formEl.querySelectorAll('input, select, textarea').forEach((el) => {
    el.setAttribute('aria-invalid', 'false');
  });

  formEl.addEventListener(
    'blur',
    (e) => {
      const el = e.target;
      if (!supportsUserInvalid) {
        const st = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
        st.hasBlurred = true;
        dirtyState.set(el, st);
        if (st.hasInteracted) updateFallback(el, true);
      } else {
        syncAria(el, true);
      }
    },
    true
  );

  formEl.addEventListener('input', (e) => {
    const el = e.target;
    if (!supportsUserInvalid) {
      const st = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
      st.hasInteracted = true;
      dirtyState.set(el, st);
      if (st.hasBlurred) updateFallback(el, false);
    } else if (el.hasAttribute('aria-invalid')) {
      syncAria(el, false);
    }
  });

  formEl.addEventListener(
    'invalid',
    (e) => {
      const el = e.target;
      announced.add(el);
      if (!supportsUserInvalid) {
        dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
        updateFallback(el, false);
      } else {
        syncAria(el, false);
      }
    },
    true
  );
}

async function openInviteGate(inviteToken) {
  stopSse();
  $('coreApp').hidden = true;
  $('coreLoginGate').hidden = true;
  const gate = $('coreInviteGate');
  const checking = $('coreInviteChecking');
  const invalidBox = $('coreInviteInvalid');
  const invalidMsg = $('coreInviteInvalidMsg');
  const form = $('coreInviteForm');
  const metaEl = $('coreInviteMeta');
  if (!gate) {
    showLoginGate('');
    return;
  }

  gate.hidden = false;
  checking.hidden = false;
  invalidBox.hidden = true;
  form.hidden = true;

  try {
    const info = await api(`/auth/invite/${encodeURIComponent(inviteToken)}`);
    checking.hidden = true;
    if (!info?.valid) {
      invalidMsg.textContent = info?.error || 'Este enlace de un solo uso ya no es válido.';
      invalidBox.hidden = false;
      return;
    }
    if (metaEl && info.expires_at) {
      metaEl.textContent = `VÁLIDO HASTA ${fmtDate(info.expires_at).toUpperCase()}`;
    }
    form.hidden = false;
    initPostInteractionValidation(form);
    $('invFullName')?.focus();

    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!form.checkValidity()) {
        form.reportValidity();
        const firstBad = form.querySelector(':invalid');
        firstBad?.focus();
        return;
      }
      const errEl = $('coreInviteErr');
      const btn = $('coreInviteSubmit');
      errEl.hidden = true;
      btn.disabled = true;
      btn.textContent = 'Creando acceso Super-Admin…';
      try {
        const res = await api('/auth/register-invite', {
          method: 'POST',
          body: {
            token: inviteToken,
            full_name: $('invFullName').value.trim(),
            username: $('invUsername').value.trim(),
            email: $('invEmail').value.trim(),
            password: $('invPassword').value,
          },
        });
        $('invPassword').value = '';
        try {
          history.replaceState(null, '', BASE_PATH);
        } catch {}
        gate.hidden = true;
        $('coreLoginGate').hidden = false;
        setAuthGateStep('enroll_2fa', res);
        toast('Cuenta creada. Ahora escanea el código QR para activar tu 2FA obligatorio.', 'ok');
      } catch (err) {
        errEl.textContent = err.message || 'No se pudo completar el registro.';
        errEl.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Crear cuenta Super-Admin y entrar';
      }
    };
  } catch (err) {
    checking.hidden = true;
    invalidMsg.textContent = err?.message || 'Este enlace de un solo uso ya fue utilizado o expiró.';
    invalidBox.hidden = false;
  }
}

async function boot() {
  bindGlobalEvents();
  // Purge any legacy JS-accessible admin token from localStorage (session now lives in HttpOnly cookie)
  const hadLegacyToken = Boolean(localStorage.getItem(TOKEN_KEY));
  localStorage.removeItem(TOKEN_KEY);
  state.token = '';

  const inviteToken = new URLSearchParams(window.location.search).get('invite')?.trim() || '';
  if (inviteToken) {
    await openInviteGate(inviteToken);
    return;
  }

  try {
    const me = await api('/auth/me', { _silentAuthCheck: true });
    state.admin = me.admin;
    showAppShell();
  } catch {
    state.admin = null;
    try {
      const st = await api('/auth/status', { _silentAuthCheck: true });
      state.soloA2f = st?.solo_a2f !== false;
    } catch {
      state.soloA2f = true;
    }
    showLoginGate(
      hadLegacyToken
        ? '2FA Obligatorio activado en Credo Core OS. Inicia sesión para vincular tu autenticador.'
        : ''
    );
  }
}

boot();
