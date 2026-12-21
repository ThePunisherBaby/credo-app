// views/settings.js — Dedicated Apple iOS-Style Settings Screen (#/settings) + User Security (A2F & Pre-Registration Upgrade)

export async function mount({ root, app, signal }) {
  const d = app.dict();
  const savedTheme = (() => {
    try { return localStorage.getItem('credo-color-scheme') || 'system'; } catch { return 'system'; }
  })();
  const savedTextScale = (() => {
    try {
      const s = localStorage.getItem('credo-text-scale') || 'normal';
      return ['normal', 'large', 'xlarge'].includes(s) ? s : 'normal';
    } catch {
      return 'normal';
    }
  })();

  let secStatus = null;
  if (app.user) {
    try {
      secStatus = await app.api('/api/v1/auth/2fa/status', { signal, noCache: true });
    } catch {}
  }
  if (signal?.aborted) return { cleanup() {} };

  const isPreregBasic = Boolean(secStatus?.is_prereg_basic || app.user?.security_tier === 'prereg_basic');
  const totpEnabled = Boolean(secStatus?.totp_enabled);
  const isCto = Boolean(secStatus?.is_cto || app.user?.is_cto || app.user?.is_platform_ceo);
  const isExecutive = Boolean(isCto || secStatus?.is_ceo || app.user?.is_ceo);

  root.innerHTML = `
    <header class="ig-prof-top">
      <div class="ig-prof-username">
        <a href="#/profile" class="ig-icon-btn" style="width:34px;height:34px;flex-shrink:0" aria-label="Volver a Perfil">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </a>
        <span>${app.esc(d.profile.settings || 'Configuración')}</span>
      </div>
    </header>

    <div class="settings-desktop-grid">
      <aside class="settings-side-nav" aria-label="Secciones de configuración">
        <div class="settings-side-brand">
          <img class="brand-logo" src="/icons/credo-192.png?v=88" alt="Credo" width="38" height="38" />
          <div>
            <strong>Credo</strong>
            <span>Configuración</span>
          </div>
        </div>
        <button type="button" class="settings-nav-item is-active" data-set-pane="appear">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/></svg>
          <span>Apariencia e idioma</span>
        </button>
        ${app.user ? `
          <button type="button" class="settings-nav-item" data-set-pane="security">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            <span>Seguridad y A2F</span>
          </button>
          <button type="button" class="settings-nav-item" data-set-pane="account">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            <span>Privacidad y cuenta</span>
          </button>
        ` : ''}
        <button type="button" class="settings-nav-item" data-set-pane="legal">
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          <span>Legal y Privacidad</span>
        </button>
        ${app.user ? `
          <button type="button" class="settings-nav-logout" id="settingsSideLogoutBtn">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            <span>${app.esc(d.profile.signOut || 'Cerrar sesión')}</span>
          </button>
        ` : ''}
      </aside>

      <div class="settings-main-col">
        <section class="settings-pane is-active-pane" data-spane="appear">
          <div class="t-caption settings-sec-kicker" id="setSecAppear">Apariencia e idioma</div>
          <div class="ios-list">
      <div class="ios-row" style="flex-direction:column;align-items:stretch;gap:10px">
        <div>
          <div class="ios-row-label">${app.esc(d.profile.theme || 'Apariencia')}</div>
          <div class="ios-row-sub">Elige claro, oscuro o seguir el sistema</div>
        </div>
        <div class="seg-tabs" style="margin-bottom:0" id="themePicker">
          <button type="button" class="seg-tab${savedTheme === 'system' ? ' is-active' : ''}" data-theme="system">${app.esc(d.profile.themeAuto || 'Sistema')}</button>
          <button type="button" class="seg-tab${savedTheme === 'light' ? ' is-active' : ''}" data-theme="light">${app.esc(d.profile.themeLight || 'Claro')}</button>
          <button type="button" class="seg-tab${savedTheme === 'dark' ? ' is-active' : ''}" data-theme="dark">${app.esc(d.profile.themeDark || 'Oscuro')}</button>
        </div>
      </div>

      <div class="ios-row" style="flex-direction:column;align-items:stretch;gap:10px">
        <div>
          <div class="ios-row-label">Tamaño de texto (Accesibilidad)</div>
          <div class="ios-row-sub">Agranda la letra en toda la aplicación para leer con mayor comodidad</div>
        </div>
        <div class="seg-tabs" style="margin-bottom:0" id="textScalePicker">
          <button type="button" class="seg-tab${savedTextScale === 'normal' ? ' is-active' : ''}" data-scale="normal">Normal</button>
          <button type="button" class="seg-tab${savedTextScale === 'large' ? ' is-active' : ''}" data-scale="large">Grande (A+)</button>
          <button type="button" class="seg-tab${savedTextScale === 'xlarge' ? ' is-active' : ''}" data-scale="xlarge">Muy Grande (A++)</button>
        </div>
      </div>

      <div class="ios-row">
        <div>
          <div class="ios-row-label">${app.esc(d.profile.language || 'Idioma')}</div>
        </div>
        <select id="langSelect" class="ios-select" style="width:auto;min-width:150px" aria-label="${app.esc(d.profile.language || 'Idioma')}">
          <option value="es"${app.locale === 'es' ? ' selected' : ''}>Español</option>
          <option value="en"${app.locale === 'en' ? ' selected' : ''}>English</option>
          <option value="pt"${app.locale === 'pt' ? ' selected' : ''}>Português</option>
        </select>
      </div>

      <div class="ios-row">
        <div>
          <div class="ios-row-label">${app.esc(d.profile.replayWelcome || 'Introducción')}</div>
          <div class="ios-row-sub">Volver a ver la guía inicial de Credo</div>
        </div>
        <button type="button" class="btn btn-sm btn-soft" id="replayOnbBtn">Abrir</button>
      </div>
    </div>
        </section>

    ${app.user ? `
      <section class="settings-pane" data-spane="security">
        <div class="t-caption settings-sec-kicker">Seguridad, Pre-registro y A2F (opcional)</div>
        <div class="ios-list" id="settingsSecurityBox">
        ${isPreregBasic ? `
          <div class="ios-row" style="flex-direction:column;align-items:stretch;gap:12px" id="preregUpgradeSection">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
              <div>
                <div class="ios-row-label">Continuar pre-registro</div>
                <div class="ios-row-sub">Agrega tu correo real y una contraseña para iniciar sesión en cualquier dispositivo</div>
              </div>
              <span style="padding:3px 9px;border-radius:999px;background:rgba(245,158,11,0.18);color:#F59E0B;font-size:0.74rem;font-weight:700">Pendiente</span>
            </div>
            <form id="upgradePreregForm" style="display:flex;flex-direction:column;gap:10px">
              <div class="field" style="margin:0">
                <label for="upEmail">Correo electrónico</label>
                <input id="upEmail" name="email" type="email" required placeholder="tu@correo.com" autocomplete="email" />
              </div>
              <div class="field" style="margin:0">
                <label for="upPass">Nueva contraseña (mín. 8 caracteres)</label>
                <input id="upPass" name="password" type="password" required minlength="8" placeholder="••••••••" autocomplete="new-password" />
              </div>
              <div id="upErr" class="claim-form-err" hidden role="alert"></div>
              <button type="submit" class="btn btn-gold btn-sm" id="upSubmitBtn" style="align-self:flex-start">Guardar correo y contraseña</button>
            </form>
          </div>
        ` : `
          <div class="ios-row">
            <div>
              <div class="ios-row-label">Cuenta con credenciales completas</div>
              <div class="ios-row-sub">${app.esc(secStatus?.email || app.user.username || '')}</div>
            </div>
            <span style="padding:3px 10px;border-radius:999px;background:rgba(34,197,94,0.16);color:#22C55E;font-size:0.74rem;font-weight:700">Activo</span>
          </div>
        `}

        <div class="ios-row" style="flex-direction:column;align-items:stretch;gap:12px" id="totpUserSection">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <div class="ios-row-label">Autenticación en dos pasos (A2F)</div>
              <div class="ios-row-sub">Protege tu cuenta con códigos de 6 dígitos en Google Authenticator</div>
            </div>
            <span id="user2faBadge" style="padding:3px 10px;border-radius:999px;font-size:0.74rem;font-weight:700;${
              totpEnabled
                ? 'background:rgba(34,197,94,0.16);color:#22C55E'
                : 'background:var(--fill,rgba(148,163,184,0.16));color:var(--label-2)'
            }">${totpEnabled ? 'Activado' : 'Inactivo'}</span>
          </div>

          ${isCto ? `
            <p class="t-caption" style="margin:0;color:var(--label-2)">Tu cuenta ejecutiva ya está protegida con el A2F maestro de Credo Core OS.</p>
          ` : totpEnabled ? `
            <div style="display:flex;flex-direction:column;gap:8px">
              <div style="font-size:0.82rem;color:var(--label-2)">Códigos de respaldo disponibles: <strong>${Number(secStatus?.backup_codes_count || 0)}</strong></div>
              <form id="disable2faForm" class="a2f-confirm-row">
                <input name="totp_code" class="a2f-code-input" type="text" inputmode="numeric" maxlength="12" autocomplete="one-time-code" placeholder="000000" aria-label="Código A2F de 6 dígitos" required />
                <button type="submit" class="btn btn-sm" style="background:var(--live-soft);color:var(--live-red)">Desactivar A2F</button>
              </form>
              <div id="disable2faErr" class="claim-form-err" hidden role="alert"></div>
            </div>
          ` : `
            <div>
              <button type="button" class="btn btn-gold btn-sm" id="start2faEnrollBtn">Configurar A2F (Google Authenticator)</button>
              <div id="enroll2faPanel" hidden style="margin-top:12px;display:flex;flex-direction:column;gap:12px"></div>
            </div>
          `}
        </div>
      </div>
      </section>

      <section class="settings-pane" data-spane="account">
        <div class="t-caption settings-sec-kicker">Privacidad y cuenta</div>
        <div class="ios-list">
        <div class="ios-row">
          <div>
            <div class="ios-row-label">Foto y datos de perfil</div>
            <div class="ios-row-sub">Sube tu foto de perfil y edita tu biografía</div>
          </div>
          <a href="#/profile?edit=1" class="btn btn-sm btn-soft">Editar perfil</a>
        </div>
        <div class="ios-row">
          <div>
            <div class="ios-row-label">${app.esc(app.user.full_name)}</div>
            <div class="ios-row-sub">@${app.esc(app.user.username || 'credo')} · ${app.esc(d.ranks[app.user.ecclesiastical_rank] || 'Fiel')}</div>
          </div>
          <button type="button" class="btn btn-sm" style="background:var(--live-soft);color:var(--live-red)" id="settingsLogoutBtn">${app.esc(d.profile.signOut || 'Cerrar sesión')}</button>
        </div>
      </div>

      <div class="t-caption" style="font-weight:700;letter-spacing:0.06em;text-transform:uppercase;padding:4px 6px 6px;color:var(--label-2)">Gestión de cuenta</div>
      <div class="ios-list account-danger-list" id="accountLifecycleBox">
        ${app.hasNativeOffline?.() ? `
          <div class="ios-row">
            <div class="acct-row-lead">
              <span class="acct-row-icon" style="background:rgba(48,209,88,0.14);color:#30D158" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              </span>
              <div>
                <div class="ios-row-label">Descargas y modo sin conexión</div>
                <div class="ios-row-sub">Administra Vids descargados, caché local y Santo Rosario offline</div>
              </div>
            </div>
            <button type="button" class="btn btn-soft btn-sm" id="openOfflineFromSettingsBtn">Abrir</button>
          </div>
        ` : ''}
        <div class="ios-row">
          <div class="acct-row-lead">
            <span class="acct-row-icon" style="background:rgba(10,132,255,0.12);color:var(--accent,#0A84FF)" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="9" y1="12" x2="15" y2="12"/></svg>
            </span>
            <div>
              <div class="ios-row-label">Solicitud de eliminación de datos</div>
              <div class="ios-row-sub">Elige qué categorías borrar (publicidad, publicaciones, mensajes, historial) sin eliminar tu cuenta</div>
            </div>
          </div>
          <a href="#/profile?deleteData=1" class="btn btn-soft btn-sm" id="openDataDeletionFromSettingsBtn" style="text-decoration:none">Gestionar</a>
        </div>
        ${isExecutive ? `
          <div class="ios-row">
            <div>
              <div class="ios-row-label">Cuenta ejecutiva protegida</div>
              <div class="ios-row-sub">Las cuentas de dirección de Credo no pueden desactivarse ni eliminarse desde Configuración.</div>
            </div>
          </div>
        ` : `
          <div class="ios-row">
            <div class="acct-row-lead">
              <span class="acct-row-icon acct-row-icon--warn" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="10" y1="9" x2="10" y2="15"/><line x1="14" y1="9" x2="14" y2="15"/></svg>
              </span>
              <div>
                <div class="ios-row-label">Desactivar cuenta</div>
                <div class="ios-row-sub">Oculta temporalmente tu perfil y publicaciones hasta que vuelvas a iniciar sesión</div>
              </div>
            </div>
            <a href="/eliminar-cuenta?accion=desactivar" class="btn btn-sm account-btn-warn" id="startDeactivateAccountBtn" style="text-decoration:none">Desactivar</a>
          </div>
          <div class="ios-row">
            <div class="acct-row-lead">
              <span class="acct-row-icon acct-row-icon--danger" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
              </span>
              <div>
                <div class="ios-row-label" style="color:var(--live-red)">Eliminar cuenta</div>
                <div class="ios-row-sub">Borra permanentemente tu perfil, publicaciones, mensajes y todos tus datos</div>
              </div>
            </div>
            <a href="/eliminar-cuenta?accion=eliminar" class="btn btn-sm account-btn-danger" id="startDeleteAccountBtn" style="text-decoration:none">Eliminar</a>
          </div>
        `}
      </div>
      </section>
    ` : ''}

    <section class="settings-pane" data-spane="legal">
      <div class="t-caption settings-sec-kicker" id="setSecLegal">Legal y Privacidad</div>
      <div class="ios-list">
      <a class="ios-row ios-row--link" href="/terminos" target="_blank" rel="noopener noreferrer">
        <div>
          <div class="ios-row-label">Términos y Condiciones</div>
          <div class="ios-row-sub">Condiciones de uso, responsabilidad y jurisdicción</div>
        </div>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--label-3);flex-shrink:0" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
      </a>
      <a class="ios-row ios-row--link" href="/privacidad" target="_blank" rel="noopener noreferrer">
        <div>
          <div class="ios-row-label">Política de Privacidad y Biometría</div>
          <div class="ios-row-sub">Protección de datos, verificación de identidad y derechos ARCO</div>
        </div>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--label-3);flex-shrink:0" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
      </a>
      <a class="ios-row ios-row--link" href="/pagos" target="_blank" rel="noopener noreferrer">
        <div>
          <div class="ios-row-label">Política de Pagos y Ventas Definitivas</div>
          <div class="ios-row-sub">Suscripciones Credo One, campañas y política estricta de no reembolsos</div>
        </div>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--label-3);flex-shrink:0" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
      </a>
      <a class="ios-row ios-row--link" href="/comunidad" target="_blank" rel="noopener noreferrer">
        <div>
          <div class="ios-row-label">Normas de Comunidad y Aviso Legal</div>
          <div class="ios-row-sub">Convivencia, denuncias de contenido y exención editorial</div>
        </div>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--label-3);flex-shrink:0" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
      </a>
    </div>

    <p class="t-caption" style="text-align:center;padding:8px 0">Credo · Plataforma Católica Universal · <a href="/legal" target="_blank" rel="noopener noreferrer" style="color:var(--label-2);text-decoration:underline">Centro Legal</a></p>
    </section>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-set-pane]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetPane = btn.dataset.setPane;
      root.querySelectorAll('[data-set-pane]').forEach((b) => b.classList.toggle('is-active', b === btn));
      root.querySelectorAll('.settings-pane').forEach((pane) => {
        pane.classList.toggle('is-active-pane', pane.dataset.spane === targetPane);
      });
    });
  });

  root.querySelectorAll('#themePicker .seg-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('#themePicker .seg-tab').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      app.setColorScheme(btn.dataset.theme);
      app.toast('Apariencia actualizada');
    });
  });

  root.querySelectorAll('#textScalePicker .seg-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('#textScalePicker .seg-tab').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      app.setTextScale?.(btn.dataset.scale);
      app.toast('Tamaño de texto actualizado');
    });
  });

  root.querySelector('#langSelect')?.addEventListener('change', (ev) => {
    app.setLocale(ev.target.value);
  });

  root.querySelector('#replayOnbBtn')?.addEventListener('click', () => {
    app.openOnboarding(true);
  });

  root.querySelector('#upgradePreregForm')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const errEl = root.querySelector('#upErr');
    const btn = root.querySelector('#upSubmitBtn');
    const fd = new FormData(form);
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    try {
      const res = await app.api('/api/v1/auth/upgrade-prereg', {
        method: 'POST',
        body: {
          email: String(fd.get('email') || '').trim(),
          password: String(fd.get('password') || ''),
        },
      });
      if (res.token && res.user) {
        app.setAuth?.(res.token, res.user);
      }
      app.toast('Correo y contraseña guardados correctamente');
      mount({ root, app, signal });
    } catch (err) {
      errEl.textContent = err.message || 'No se pudieron guardar las credenciales.';
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Guardar correo y contraseña';
    }
  });

  root.querySelector('#start2faEnrollBtn')?.addEventListener('click', async () => {
    const startBtn = root.querySelector('#start2faEnrollBtn');
    const panel = root.querySelector('#enroll2faPanel');
    startBtn.disabled = true;
    startBtn.textContent = 'Generando clave A2F…';
    try {
      const enroll = await app.api('/api/v1/auth/2fa/enroll', { method: 'POST', body: {} });
      panel.hidden = false;
      panel.innerHTML = `
        <div class="a2f-enroll-card">
          <div class="a2f-qr-frame">
            <img src="data:image/svg+xml;utf8,${encodeURIComponent(String(enroll.qr_svg || ''))}" width="172" height="172" alt="Código QR A2F" style="display:block;width:100%;height:100%" />
          </div>
          <div class="a2f-enroll-body">
            <div class="a2f-enroll-hint">
              Escanea este QR en <strong>Google Authenticator</strong> o copia la clave manual:
            </div>
            <div class="a2f-secret-row">
              <code class="a2f-secret-code">${app.esc(enroll.secret_base32)}</code>
              <button type="button" class="btn btn-sm btn-soft a2f-copy-btn" id="copy2faSecretBtn" aria-label="Copiar clave manual">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                <span>Copiar</span>
              </button>
            </div>
            <form id="confirmUser2faForm" class="a2f-confirm-row">
              <input name="totp_code" class="a2f-code-input" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="000000" aria-label="Código de 6 dígitos" required />
              <button type="submit" class="btn btn-gold btn-sm" id="confirm2faSubmitBtn">Activar A2F</button>
            </form>
            <div id="confirm2faErr" class="claim-form-err" hidden role="alert"></div>
          </div>
        </div>
      `;
      startBtn.hidden = true;

      panel.querySelector('#copy2faSecretBtn')?.addEventListener('click', async () => {
        const secret = String(enroll.secret_base32 || '');
        if (!secret) return;
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(secret);
          } else {
            const ta = document.createElement('textarea');
            ta.value = secret;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          app.toast('Clave copiada');
        } catch {
          app.toast('Selecciona la clave y cópiala manualmente');
        }
      });

      panel.querySelector('#confirmUser2faForm')?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const errBox = panel.querySelector('#confirm2faErr');
        const submitBtn = panel.querySelector('#confirm2faSubmitBtn');
        errBox.hidden = true;
        const code = String(new FormData(ev.currentTarget).get('totp_code') || '').trim();
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Verificando…';
        }
        try {
          const res = await app.api('/api/v1/auth/2fa/confirm', {
            method: 'POST',
            body: { totp_code: code },
          });
          const codesHtml = (res.backup_codes || []).map((c) => `<code style="padding:4px 8px;border-radius:6px;background:var(--fill,rgba(148,163,184,0.16))">${app.esc(c)}</code>`).join(' ');
          panel.innerHTML = `
            <div style="padding:12px;border-radius:12px;border:1px solid rgba(34,197,94,0.4);background:rgba(34,197,94,0.08);display:flex;flex-direction:column;gap:8px">
              <strong style="color:#22C55E">A2F activado correctamente</strong>
              <span style="font-size:0.84rem">Guarda estos códigos de respaldo de un solo uso por si cambias de teléfono:</span>
              <div style="display:flex;flex-wrap:wrap;gap:6px">${codesHtml}</div>
              <button type="button" class="btn btn-sm btn-soft" id="done2faBtn" style="align-self:flex-start">Listo</button>
            </div>
          `;
          panel.querySelector('#done2faBtn')?.addEventListener('click', () => mount({ root, app, signal }));
        } catch (err) {
          errBox.textContent = err.message || 'Código inválido.';
          errBox.hidden = false;
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Activar A2F';
          }
        }
      });
    } catch (err) {
      app.toast(err.message || 'No se pudo iniciar A2F');
      startBtn.disabled = false;
      startBtn.textContent = 'Configurar A2F (Google Authenticator)';
    }
  });

  root.querySelector('#disable2faForm')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const errBox = root.querySelector('#disable2faErr');
    errBox.hidden = true;
    const code = String(new FormData(ev.currentTarget).get('totp_code') || '').trim();
    try {
      await app.api('/api/v1/auth/2fa/disable', {
        method: 'POST',
        body: { totp_code: code },
      });
      app.toast('A2F desactivado');
      mount({ root, app, signal });
    } catch (err) {
      errBox.textContent = err.message || 'Código inválido.';
      errBox.hidden = false;
    }
  });

  root.querySelector('#openOfflineFromSettingsBtn')?.addEventListener('click', () => {
    app.openOfflineDownloadsModal?.();
  });

  const triggerLogout = () => {
    if (typeof app.logout === 'function') {
      app.logout();
    } else if (typeof app.setAuth === 'function') {
      app.setAuth('', null);
      app.toast('Sesión cerrada');
    }
    location.hash = '#/profile';
  };
  root.querySelector('#settingsLogoutBtn')?.addEventListener('click', triggerLogout);
  root.querySelector('#settingsSideLogoutBtn')?.addEventListener('click', triggerLogout);

  return { cleanup() {} };
}
