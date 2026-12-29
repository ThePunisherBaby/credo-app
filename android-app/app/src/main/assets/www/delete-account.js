// delete-account.js — Dedicated standalone page controller for Account Deactivation & Deletion
// URL: https://credoapp.tech/eliminar-cuenta (aliases: /desactivar-cuenta, /delete-account, /baja)

const EYE_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

const state = {
  action: 'delete', // 'delete' | 'deactivate'
  token: '',
  user: null,
  secStatus: null,
  step: 1,
  emailProofToken: '',
  confirmToken: '',
  pendingGoogleIdToken: '',
  resendTimer: 0,
  firebaseAuthPromise: null,
};

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getInitialAction() {
  const qs = new URLSearchParams(location.search);
  const q = (qs.get('accion') || qs.get('action') || '').trim().toLowerCase();
  if (q === 'desactivar' || q === 'deactivate') return 'deactivate';
  if (q === 'eliminar' || q === 'delete') return 'delete';
  if (/desactivar/i.test(location.pathname)) return 'deactivate';
  return 'delete';
}

function getToken() {
  try { return localStorage.getItem('credo-token') || ''; } catch { return ''; }
}

function clearClientSessionCaches() {
  try {
    localStorage.removeItem('credo-token');
    localStorage.removeItem('credo-user-cache');
    localStorage.removeItem('credo-user');
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith('credo_c3:')) toRemove.push(k);
    }
    toRemove.forEach((k) => {
      try { localStorage.removeItem(k); } catch {}
    });
  } catch {}
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_AUTH_CACHE' });
  } catch {}
  try {
    window.CredoNative?.clearOfflineCache?.();
  } catch {}
}

function saveSession(token, user) {
  state.token = token || '';
  state.user = user || null;
  if (!token) {
    clearClientSessionCaches();
    return;
  }
  try {
    localStorage.setItem('credo-token', token);
    if (user) localStorage.setItem('credo-user-cache', JSON.stringify(user));
    else localStorage.removeItem('credo-user-cache');
  } catch {}
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = data.error || data.code;
    err.cooldown_seconds = data.cooldown_seconds;
    throw err;
  }
  return data;
}

async function getFirebaseAuth() {
  if (!state.firebaseAuthPromise) {
    state.firebaseAuthPromise = (async () => {
      const cfg = await api('/api/v1/auth/google/config');
      if (!cfg?.enabled || !cfg.apiKey) {
        throw new Error('El acceso con Google no está configurado en el servidor.');
      }
      const [fbApp, fbAuth] = await Promise.all([
        import('https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js'),
        import('https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js'),
      ]);
      const appInstance = fbApp.getApps().length ? fbApp.getApps()[0] : fbApp.initializeApp(cfg);
      return {
        auth: fbAuth.getAuth(appInstance),
        GoogleAuthProvider: fbAuth.GoogleAuthProvider,
        signInWithPopup: fbAuth.signInWithPopup,
      };
    })().catch((err) => {
      state.firebaseAuthPromise = null;
      throw err;
    });
  }
  return state.firebaseAuthPromise;
}

async function getFreshGoogleIdToken() {
  const { auth, GoogleAuthProvider, signInWithPopup } = await getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const result = await signInWithPopup(auth, provider);
    return { cancelled: false, idToken: await result.user.getIdToken(true) };
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return { cancelled: true, idToken: '' };
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Tu navegador bloqueó la ventana de Google. Permite las ventanas emergentes e intenta de nuevo.');
    }
    throw new Error(err?.message || 'No se pudo conectar con tu cuenta de Google.');
  }
}

function wirePasswordToggle(inputEl, btnEl) {
  if (!inputEl || !btnEl) return;
  btnEl.innerHTML = EYE_SVG;
  btnEl.addEventListener('click', () => {
    const show = inputEl.type === 'password';
    inputEl.type = show ? 'text' : 'password';
    btnEl.setAttribute('aria-pressed', String(show));
    btnEl.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    btnEl.innerHTML = show ? EYE_OFF_SVG : EYE_SVG;
  });
}

// DOM refs
const el = {
  modeDeactivateBtn: document.getElementById('modeDeactivateBtn'),
  modeDeleteBtn: document.getElementById('modeDeleteBtn'),
  loadingBox: document.getElementById('loadingBox'),
  authGateSection: document.getElementById('authGateSection'),
  wizardSection: document.getElementById('wizardSection'),
  doneSection: document.getElementById('doneSection'),
  doneTitle: document.getElementById('doneTitle'),
  doneMsg: document.getElementById('doneMsg'),
  userChip: document.getElementById('userChip'),
  protectedNotice: document.getElementById('protectedNotice'),
  preregNotice: document.getElementById('preregNotice'),
  wizardBody: document.getElementById('wizardBody'),
  step1Panel: document.getElementById('step1Panel'),
  step2Panel: document.getElementById('step2Panel'),
  step3Panel: document.getElementById('step3Panel'),
  step1Summary: document.getElementById('step1Summary'),
  sendStartBox: document.getElementById('sendStartBox'),
  sendCodeBtn: document.getElementById('sendCodeBtn'),
  sendStatusBox: document.getElementById('sendStatusBox'),
  sendStatusText: document.getElementById('sendStatusText'),
  sendInitErr: document.getElementById('sendInitErr'),
  step1Form: document.getElementById('step1Form'),
  otpCodeInput: document.getElementById('otpCodeInput'),
  step1Err: document.getElementById('step1Err'),
  resendCodeBtn: document.getElementById('resendCodeBtn'),
  verifyCodeBtn: document.getElementById('verifyCodeBtn'),
  step2Form: document.getElementById('step2Form'),
  step2PassInput: document.getElementById('step2PassInput'),
  step2PassToggle: document.getElementById('step2PassToggle'),
  step2Err: document.getElementById('step2Err'),
  backTo1Btn: document.getElementById('backTo1Btn'),
  verifyPassBtn: document.getElementById('verifyPassBtn'),
  step2GoogleWrap: document.getElementById('step2GoogleWrap'),
  step2GoogleBtn: document.getElementById('step2GoogleBtn'),
  step3Callout: document.getElementById('step3Callout'),
  step3Heading: document.getElementById('step3Heading'),
  step3Desc: document.getElementById('step3Desc'),
  step3Form: document.getElementById('step3Form'),
  step3PhraseLabel: document.getElementById('step3PhraseLabel'),
  step3PhraseHint: document.getElementById('step3PhraseHint'),
  step3PhraseInput: document.getElementById('step3PhraseInput'),
  step3Err: document.getElementById('step3Err'),
  executeBtn: document.getElementById('executeBtn'),
  portalLoginForm: document.getElementById('portalLoginForm'),
  portalLoginId: document.getElementById('portalLoginId'),
  portalLoginPass: document.getElementById('portalLoginPass'),
  portalLoginPassToggle: document.getElementById('portalLoginPassToggle'),
  portalLogin2faWrap: document.getElementById('portalLogin2faWrap'),
  portalLogin2fa: document.getElementById('portalLogin2fa'),
  portalLoginErr: document.getElementById('portalLoginErr'),
  portalLoginBtn: document.getElementById('portalLoginBtn'),
  portalGoogleLoginBtn: document.getElementById('portalGoogleLoginBtn'),
  preregDeleteForm: document.getElementById('preregDeleteForm'),
  preregPhoneInput: document.getElementById('preregPhoneInput'),
  preregPhraseLabel: document.getElementById('preregPhraseLabel'),
  preregPhraseInput: document.getElementById('preregPhraseInput'),
  preregDelErr: document.getElementById('preregDelErr'),
  preregExecuteBtn: document.getElementById('preregExecuteBtn'),
};

function setAction(nextAction, { syncUrl = true } = {}) {
  state.action = nextAction === 'deactivate' ? 'deactivate' : 'delete';
  state.emailProofToken = '';
  state.confirmToken = '';
  clearInterval(state.resendTimer);

  const isDelete = state.action === 'delete';
  const phrase = isDelete ? 'ELIMINAR' : 'DESACTIVAR';

  el.modeDeleteBtn.classList.toggle('is-active', isDelete);
  el.modeDeleteBtn.setAttribute('aria-selected', String(isDelete));
  el.modeDeactivateBtn.classList.toggle('is-active', !isDelete);
  el.modeDeactivateBtn.setAttribute('aria-selected', String(!isDelete));

  el.step1Summary.textContent = isDelete
    ? 'Te enviaremos un código de 6 dígitos a tu correo electrónico (no requiere A2F) para confirmar la eliminación permanente de tu cuenta.'
    : 'Te enviaremos un código de 6 dígitos a tu correo electrónico (no requiere A2F) para confirmar la desactivación temporal de tu cuenta.';
  el.sendStartBox.hidden = false;
  el.sendStatusBox.hidden = true;
  el.step1Form.hidden = true;
  el.sendInitErr.hidden = true;
  el.step1Err.hidden = true;
  el.step2Err.hidden = true;
  el.step3Err.hidden = true;
  el.otpCodeInput.value = '';
  el.step2PassInput.value = '';
  el.step3PhraseInput.value = '';

  el.step3Callout.className = `callout ${isDelete ? 'callout--danger' : 'callout--warn'}`;
  el.step3Heading.textContent = isDelete
    ? '¿Estás seguro que quieres eliminar tu cuenta?'
    : '¿Estás seguro que quieres desactivar tu cuenta?';
  el.step3Desc.innerHTML = isDelete
    ? `Esta acción borrará de forma permanente tu perfil, publicaciones, comentarios, mensajes y datos sin posibilidad de recuperación. Si la quieres eliminar escribe <strong>${phrase}</strong>.`
    : `Tu perfil y publicaciones quedarán ocultos hasta que vuelvas a iniciar sesión. Si la quieres desactivar escribe <strong>${phrase}</strong>.`;
  el.step3PhraseLabel.textContent = `Escribe ${phrase} para confirmar`;
  el.step3PhraseHint.innerHTML = `Escribe exactamente <strong>${phrase}</strong> en mayúsculas.`;
  el.step3PhraseInput.placeholder = phrase;
  el.executeBtn.className = `btn ${isDelete ? 'btn-danger' : 'btn-warn'}`;
  el.executeBtn.textContent = isDelete ? 'Eliminar mi cuenta' : 'Desactivar mi cuenta';
  if (el.preregPhraseLabel) el.preregPhraseLabel.textContent = `Escribe ${phrase} para confirmar`;
  if (el.preregPhraseInput) {
    el.preregPhraseInput.placeholder = phrase;
    el.preregPhraseInput.value = '';
  }
  if (el.preregExecuteBtn) {
    el.preregExecuteBtn.className = `btn ${isDelete ? 'btn-danger' : 'btn-warn'}`;
    el.preregExecuteBtn.textContent = isDelete ? 'Eliminar mi cuenta' : 'Desactivar mi cuenta';
  }
  if (el.preregDelErr) el.preregDelErr.hidden = true;

  if (syncUrl) {
    const nextQs = isDelete ? '?accion=eliminar' : '?accion=desactivar';
    try { history.replaceState(null, '', `/eliminar-cuenta${nextQs}`); } catch {}
  }

  showStep(1, { focus: false });
}

function showStep(num, { focus = true } = {}) {
  state.step = num;
  el.step1Panel.hidden = num !== 1;
  el.step2Panel.hidden = num !== 2;
  el.step3Panel.hidden = num !== 3;
  document.querySelectorAll('.steps .step').forEach((li) => {
    const n = Number(li.dataset.step);
    li.classList.toggle('is-active', n === num);
    li.classList.toggle('is-done', n < num);
    if (n === num) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  if (focus) {
    const target = num === 1 ? el.otpCodeInput : num === 2 ? el.step2PassInput : el.step3PhraseInput;
    requestAnimationFrame(() => target?.focus());
  }
}

function startResendCooldown(seconds = 60) {
  clearInterval(state.resendTimer);
  let remaining = Math.max(1, Number(seconds) || 60);
  const tick = () => {
    if (remaining <= 0) {
      clearInterval(state.resendTimer);
      el.resendCodeBtn.disabled = false;
      el.resendCodeBtn.textContent = 'Reenviar código';
    } else {
      el.resendCodeBtn.disabled = true;
      el.resendCodeBtn.textContent = `Reenviar (${remaining}s)`;
      remaining -= 1;
    }
  };
  tick();
  state.resendTimer = setInterval(tick, 1000);
}

function renderSignedInView() {
  el.loadingBox.hidden = true;
  el.authGateSection.hidden = true;
  el.doneSection.hidden = true;
  el.wizardSection.hidden = false;

  const u = state.user;
  const s = state.secStatus || {};
  const initials = String(u.full_name || 'C')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase() || 'C';
  const avHtml = u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="" />` : esc(initials);
  el.userChip.innerHTML = `
    <div class="user-chip-left">
      <div class="user-av">${avHtml}</div>
      <div style="min-width:0">
        <div class="user-name">${esc(u.full_name || u.username || 'Usuario')}</div>
        <div class="user-sub">@${esc(u.username || 'credo')}${s.email ? ` · ${esc(s.email)}` : ''}</div>
      </div>
    </div>
    <button type="button" class="btn btn-soft btn-sm" id="switchAccountBtn">Cambiar cuenta</button>
  `;
  document.getElementById('switchAccountBtn')?.addEventListener('click', () => {
    saveSession('', null);
    state.secStatus = null;
    clearInterval(state.resendTimer);
    el.wizardSection.hidden = true;
    el.authGateSection.hidden = false;
    el.portalLoginId.focus();
  });

  const isExecutive = Boolean(s.is_cto || s.is_ceo || u.is_cto || u.is_ceo || u.is_platform_ceo);
  const isPrereg = Boolean(s.is_prereg_basic || u.security_tier === 'prereg_basic');
  el.protectedNotice.hidden = !isExecutive;
  el.preregNotice.hidden = isExecutive || !isPrereg;
  el.wizardBody.hidden = isExecutive || isPrereg;
  el.step2GoogleWrap.hidden = !s.has_google;
}

async function loadSession() {
  state.token = getToken();
  if (!state.token) {
    el.loadingBox.hidden = true;
    el.authGateSection.hidden = false;
    return;
  }
  try {
    const meRes = await api('/api/v1/auth/me');
    if (!meRes?.user) throw new Error('Sesión expirada');
    const secRes = await api('/api/v1/auth/2fa/status').catch(() => ({}));
    state.user = meRes.user;
    state.secStatus = secRes || {};
    renderSignedInView();
  } catch {
    saveSession('', null);
    el.loadingBox.hidden = true;
    el.authGateSection.hidden = false;
  }
}

async function sendConfirmationCode() {
  el.sendInitErr.hidden = true;
  el.step1Err.hidden = true;
  el.sendCodeBtn.disabled = true;
  el.sendCodeBtn.textContent = 'Enviando código…';
  el.resendCodeBtn.disabled = true;
  el.resendCodeBtn.textContent = 'Enviando…';
  try {
    const res = await api('/api/v1/auth/account/lifecycle/send-code', {
      method: 'POST',
      body: { action: state.action },
    });
    el.sendStartBox.hidden = true;
    el.sendStatusBox.hidden = false;
    el.step1Form.hidden = false;
    el.sendStatusText.textContent = `Enviamos un código de 6 dígitos a ${res.masked_email || 'tu correo registrado'}.`;
    startResendCooldown(res.cooldown_seconds || 60);
    el.otpCodeInput.focus();
  } catch (err) {
    if (err.code === 'OTP_COOLDOWN' && err.cooldown_seconds) {
      el.sendStartBox.hidden = true;
      el.sendStatusBox.hidden = false;
      el.step1Form.hidden = false;
      el.sendStatusText.textContent = err.message;
      startResendCooldown(err.cooldown_seconds);
      el.otpCodeInput.focus();
    } else if (!el.step1Form.hidden) {
      el.step1Err.textContent = err.message || 'No se pudo reenviar el código.';
      el.step1Err.hidden = false;
      el.resendCodeBtn.disabled = false;
      el.resendCodeBtn.textContent = 'Reenviar código';
    } else {
      el.sendInitErr.textContent = err.message || 'No se pudo enviar el código de confirmación.';
      el.sendInitErr.hidden = false;
    }
  } finally {
    el.sendCodeBtn.disabled = false;
    el.sendCodeBtn.textContent = 'Enviar código a mi correo';
  }
}

// Wire mode switcher
el.modeDeactivateBtn.addEventListener('click', () => setAction('deactivate'));
el.modeDeleteBtn.addEventListener('click', () => setAction('delete'));

// Wire password visibility toggles
wirePasswordToggle(el.portalLoginPass, el.portalLoginPassToggle);
wirePasswordToggle(el.step2PassInput, el.step2PassToggle);

// Clear pending Google 2FA token if user switches back to typing email/password
el.portalLoginId.addEventListener('input', () => {
  state.pendingGoogleIdToken = '';
});
el.portalLoginPass.addEventListener('input', () => {
  state.pendingGoogleIdToken = '';
});

// Auth gate login form
el.portalLoginForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  el.portalLoginErr.hidden = true;
  const identifier = el.portalLoginId.value.trim();
  const password = el.portalLoginPass.value;
  const totpCode = el.portalLogin2fa.value.trim();
  if (!state.pendingGoogleIdToken && (!identifier || !password)) {
    el.portalLoginErr.textContent = 'Ingresa tu correo/usuario y contraseña.';
    el.portalLoginErr.hidden = false;
    return;
  }
  el.portalLoginBtn.disabled = true;
  el.portalLoginBtn.textContent = 'Iniciando sesión…';
  try {
    const res = state.pendingGoogleIdToken
      ? await api('/api/v1/auth/google', {
          method: 'POST',
          body: { id_token: state.pendingGoogleIdToken, terms_accepted: true, totp_code: totpCode, existing_only: true },
        })
      : await api('/api/v1/auth/login', {
          method: 'POST',
          body: { identifier, password, totp_code: totpCode, terms_accepted: true },
        });
    if (res?.requires_2fa) {
      el.portalLogin2faWrap.hidden = false;
      el.portalLoginErr.textContent = res.message || 'Ingresa tu código A2F de Google Authenticator.';
      el.portalLoginErr.hidden = false;
      el.portalLogin2fa.focus();
      return;
    }
    state.pendingGoogleIdToken = '';
    saveSession(res.token, res.user);
    const secRes = await api('/api/v1/auth/2fa/status');
    state.secStatus = secRes || {};
    renderSignedInView();
  } catch (err) {
    el.portalLoginErr.textContent = err.message || 'No se pudo iniciar sesión.';
    el.portalLoginErr.hidden = false;
  } finally {
    el.portalLoginBtn.disabled = false;
    el.portalLoginBtn.textContent = 'Iniciar sesión';
  }
});

el.portalGoogleLoginBtn.addEventListener('click', async () => {
  el.portalLoginErr.hidden = true;
  el.portalGoogleLoginBtn.disabled = true;
  const lbl = el.portalGoogleLoginBtn.querySelector('span');
  if (lbl) lbl.textContent = 'Conectando con Google…';
  try {
    const fresh = await getFreshGoogleIdToken();
    if (fresh.cancelled) return;
    const res = await api('/api/v1/auth/google', {
      method: 'POST',
      body: { id_token: fresh.idToken, terms_accepted: true, existing_only: true },
    });
    if (res?.requires_2fa) {
      state.pendingGoogleIdToken = fresh.idToken;
      el.portalLogin2faWrap.hidden = false;
      el.portalLoginId.required = false;
      el.portalLoginPass.required = false;
      el.portalLoginErr.textContent = res.message || 'Ingresa tu código A2F de Google Authenticator.';
      el.portalLoginErr.hidden = false;
      el.portalLogin2fa.focus();
      return;
    }
    saveSession(res.token, res.user);
    const secRes = await api('/api/v1/auth/2fa/status');
    state.secStatus = secRes || {};
    renderSignedInView();
  } catch (err) {
    el.portalLoginErr.textContent = err.message || 'No se pudo iniciar sesión con Google.';
    el.portalLoginErr.hidden = false;
  } finally {
    el.portalGoogleLoginBtn.disabled = false;
    if (lbl) lbl.textContent = 'Continuar con Google';
  }
});

// Step 1
el.sendCodeBtn.addEventListener('click', sendConfirmationCode);
el.resendCodeBtn.addEventListener('click', sendConfirmationCode);
el.otpCodeInput.addEventListener('input', () => {
  el.otpCodeInput.setAttribute('aria-invalid', 'false');
  el.step1Err.hidden = true;
});
el.step1Form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  el.step1Err.hidden = true;
  const code = el.otpCodeInput.value.replace(/\D/g, '').trim();
  if (code.length !== 6) {
    el.otpCodeInput.setAttribute('aria-invalid', 'true');
    el.step1Err.textContent = 'Ingresa el código completo de 6 dígitos enviado a tu correo.';
    el.step1Err.hidden = false;
    el.otpCodeInput.focus();
    return;
  }
  el.verifyCodeBtn.disabled = true;
  el.verifyCodeBtn.textContent = 'Verificando…';
  try {
    const res = await api('/api/v1/auth/account/lifecycle/verify-code', {
      method: 'POST',
      body: { action: state.action, code },
    });
    state.emailProofToken = res.email_proof_token || '';
    el.step2GoogleWrap.hidden = !(res.has_google || state.secStatus?.has_google);
    showStep(2);
  } catch (err) {
    el.otpCodeInput.setAttribute('aria-invalid', 'true');
    el.step1Err.textContent = err.message || 'Código inválido o expirado.';
    el.step1Err.hidden = false;
    el.otpCodeInput.focus();
  } finally {
    el.verifyCodeBtn.disabled = false;
    el.verifyCodeBtn.textContent = 'Verificar código';
  }
});

// Step 2
el.backTo1Btn.addEventListener('click', () => showStep(1));
el.step2PassInput.addEventListener('input', () => {
  el.step2PassInput.setAttribute('aria-invalid', 'false');
  el.step2Err.hidden = true;
});
el.step2Form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  el.step2Err.hidden = true;
  const password = el.step2PassInput.value;
  if (!password) {
    el.step2PassInput.setAttribute('aria-invalid', 'true');
    el.step2Err.textContent = 'Ingresa tu contraseña actual para continuar.';
    el.step2Err.hidden = false;
    el.step2PassInput.focus();
    return;
  }
  el.verifyPassBtn.disabled = true;
  el.verifyPassBtn.textContent = 'Verificando…';
  try {
    const res = await api('/api/v1/auth/account/lifecycle/verify-password', {
      method: 'POST',
      body: {
        action: state.action,
        email_proof_token: state.emailProofToken,
        password,
      },
    });
    state.confirmToken = res.confirm_token || '';
    el.step2PassInput.value = '';
    showStep(3);
  } catch (err) {
    el.step2PassInput.setAttribute('aria-invalid', 'true');
    el.step2Err.textContent = err.message || 'Contraseña incorrecta.';
    el.step2Err.hidden = false;
    el.step2PassInput.focus();
  } finally {
    el.verifyPassBtn.disabled = false;
    el.verifyPassBtn.textContent = 'Verificar contraseña';
  }
});

el.step2GoogleBtn.addEventListener('click', async () => {
  el.step2Err.hidden = true;
  el.step2GoogleBtn.disabled = true;
  const lbl = el.step2GoogleBtn.querySelector('span');
  if (lbl) lbl.textContent = 'Verificando con Google…';
  try {
    const fresh = await getFreshGoogleIdToken();
    if (fresh.cancelled) return;
    const res = await api('/api/v1/auth/account/lifecycle/verify-password', {
      method: 'POST',
      body: {
        action: state.action,
        email_proof_token: state.emailProofToken,
        google_id_token: fresh.idToken,
      },
    });
    state.confirmToken = res.confirm_token || '';
    showStep(3);
  } catch (err) {
    el.step2Err.textContent = err.message || 'No se pudo verificar tu identidad con Google.';
    el.step2Err.hidden = false;
  } finally {
    el.step2GoogleBtn.disabled = false;
    if (lbl) lbl.textContent = 'Verificar identidad con Google';
  }
});

// Step 3
el.step3PhraseInput.addEventListener('input', () => {
  el.step3PhraseInput.setAttribute('aria-invalid', 'false');
  el.step3Err.hidden = true;
});
el.step3Form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  el.step3Err.hidden = true;
  const isDelete = state.action === 'delete';
  const expected = isDelete ? 'ELIMINAR' : 'DESACTIVAR';
  const typed = el.step3PhraseInput.value.trim();
  if (typed !== expected) {
    el.step3PhraseInput.setAttribute('aria-invalid', 'true');
    el.step3Err.textContent = `Debes escribir exactamente ${expected} en mayúsculas para confirmar.`;
    el.step3Err.hidden = false;
    el.step3PhraseInput.focus();
    return;
  }
  el.executeBtn.disabled = true;
  el.executeBtn.textContent = isDelete ? 'Eliminando cuenta…' : 'Desactivando cuenta…';
  try {
    const res = await api('/api/v1/auth/account/lifecycle/execute', {
      method: 'POST',
      body: {
        action: state.action,
        confirm_token: state.confirmToken,
        confirmation_text: typed,
      },
    });
    clearInterval(state.resendTimer);
    saveSession('', null);
    el.wizardSection.hidden = true;
    el.doneSection.hidden = false;
    el.doneTitle.textContent = isDelete ? 'Cuenta eliminada' : 'Cuenta desactivada';
    el.doneMsg.textContent =
      res.message ||
      (isDelete
        ? 'Tu cuenta y todos tus datos han sido eliminados permanentemente.'
        : 'Tu cuenta ha sido desactivada. Puedes reactivarla volviendo a iniciar sesión.');
  } catch (err) {
    el.step3Err.textContent = err.message || 'No se pudo completar la operación.';
    el.step3Err.hidden = false;
    el.executeBtn.disabled = false;
    el.executeBtn.textContent = isDelete ? 'Eliminar mi cuenta' : 'Desactivar mi cuenta';
  }
});

el.preregDeleteForm?.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (el.preregDelErr) el.preregDelErr.hidden = true;
  const isDelete = state.action === 'delete';
  const expected = isDelete ? 'ELIMINAR' : 'DESACTIVAR';
  const phone = String(el.preregPhoneInput?.value || '').trim();
  const typed = String(el.preregPhraseInput?.value || '').trim();
  if (typed !== expected) {
    if (el.preregDelErr) {
      el.preregDelErr.textContent = `Debes escribir exactamente ${expected} en mayúsculas para confirmar.`;
      el.preregDelErr.hidden = false;
    }
    el.preregPhraseInput?.focus();
    return;
  }
  if (el.preregExecuteBtn) {
    el.preregExecuteBtn.disabled = true;
    el.preregExecuteBtn.textContent = isDelete ? 'Eliminando cuenta…' : 'Desactivando cuenta…';
  }
  try {
    const res = await api('/api/v1/auth/account/lifecycle/prereg-execute', {
      method: 'POST',
      body: { action: state.action, phone, confirmation_text: typed },
    });
    saveSession('', null);
    el.wizardSection.hidden = true;
    el.doneSection.hidden = false;
    el.doneTitle.textContent = isDelete ? 'Cuenta eliminada' : 'Cuenta desactivada';
    el.doneMsg.textContent =
      res.message ||
      (isDelete
        ? 'Tu cuenta y todos tus datos han sido eliminados permanentemente.'
        : 'Tu cuenta ha sido desactivada.');
  } catch (err) {
    if (el.preregDelErr) {
      el.preregDelErr.textContent = err.message || 'No se pudo completar la operación.';
      el.preregDelErr.hidden = false;
    }
    if (el.preregExecuteBtn) {
      el.preregExecuteBtn.disabled = false;
      el.preregExecuteBtn.textContent = isDelete ? 'Eliminar mi cuenta' : 'Desactivar mi cuenta';
    }
  }
});

// Boot
setAction(getInitialAction(), { syncUrl: false });
loadSession();
