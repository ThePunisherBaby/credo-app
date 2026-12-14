const crypto = require('crypto');
const {
  SMTP_HOST,
  SMTP_PORT,
  SMTP_USER,
  SMTP_PASS,
  SMTP_FROM_NAME,
  SMTP_FROM_EMAIL,
} = require('../config');
const { getSetting } = require('./systemState');

let cachedTransporter = null;
let cachedConfigKey = '';

function getSmtpConfig() {
  const dbCfg = getSetting('smtp_config') || {};
  const enabled = dbCfg.enabled !== false;
  const host = String(dbCfg.host || SMTP_HOST || 'smtp.hostinger.com').trim();
  const port = Number(dbCfg.port || SMTP_PORT || 465) || 465;
  const user = String(dbCfg.user || SMTP_USER || 'send@credoapp.tech').trim();
  const pass = String(dbCfg.pass || SMTP_PASS || '').trim();
  const fromName = String(dbCfg.from_name || SMTP_FROM_NAME || 'Credo').trim() || 'Credo';
  const fromEmail = String(dbCfg.from_email || user || SMTP_FROM_EMAIL || 'send@credoapp.tech').trim();

  return {
    enabled,
    host,
    port,
    user,
    pass,
    fromName,
    fromEmail,
    passViaEnv: Boolean(SMTP_PASS),
  };
}

function isSmtpConfigured() {
  const cfg = getSmtpConfig();
  return Boolean(cfg.enabled && cfg.host && cfg.port && cfg.user && cfg.pass);
}

function getTransporter() {
  const cfg = getSmtpConfig();
  if (!cfg.enabled) {
    throw new Error('El envío de correos institucionales está desactivado en la configuración.');
  }
  if (!cfg.host || !cfg.user || !cfg.pass) {
    throw new Error('Falta configurar la contraseña del correo institucional (SMTP).');
  }

  const key = crypto
    .createHash('sha256')
    .update(`${cfg.host}|${cfg.port}|${cfg.user}|${cfg.pass}|${cfg.fromName}|${cfg.fromEmail}`)
    .digest('hex');

  if (cachedTransporter && cachedConfigKey === key) {
    return { transporter: cachedTransporter, cfg };
  }

  // Lazy-require nodemailer so server boot remains fast and resilient
  const nodemailer = require('nodemailer');
  const isImplicitTls = Number(cfg.port) === 465;
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: Number(cfg.port),
    secure: isImplicitTls,
    requireTLS: Number(cfg.port) === 587,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    pool: true,
    maxConnections: 3,
    connectionTimeout: 12000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  cachedTransporter = transporter;
  cachedConfigKey = key;
  return { transporter, cfg };
}

async function verifySmtpConnection() {
  const { transporter, cfg } = getTransporter();
  await transporter.verify();
  return {
    ok: true,
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    from: `${cfg.fromName} <${cfg.fromEmail}>`,
  };
}

async function sendMail({ to, subject, html, text }) {
  const { transporter, cfg } = getTransporter();
  const cleanTo = String(to || '').trim();
  if (!cleanTo) throw new Error('Destinatario de correo requerido.');

  const info = await transporter.sendMail({
    from: `"${cfg.fromName.replace(/"/g, '')}" <${cfg.fromEmail}>`,
    to: cleanTo,
    replyTo: 'soporte@credoapp.tech',
    subject: String(subject || 'Credo').trim(),
    html,
    text,
  });
  return {
    ok: true,
    messageId: info.messageId || '',
    from: cfg.fromEmail,
  };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function maskEmail(email) {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return '';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const vis = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${vis}${'*'.repeat(Math.max(2, Math.min(6, local.length - vis.length)))}@${domain}`;
}

function formatCodeSpaced(code) {
  const d = String(code || '').replace(/\D/g, '').slice(0, 6);
  if (d.length === 6) return `${d.slice(0, 3)} ${d.slice(3)}`;
  return d;
}

function wrapEmailShell({ preheader, eyebrow, title, leadHtml, code = '', metaNote = '', ctaUrl = '', ctaLabel = '', securityNote = '' }) {
  const spacedCode = code ? formatCodeSpaced(code) : '';
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F4F6FA;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader || title)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F4F6FA;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFFFF;border:1px solid #E2E8F0;border-radius:24px;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 10px 28px;">
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="vertical-align:middle;padding-right:10px;">
                    <img src="https://credoapp.tech/icons/credo-192.png" alt="Credo" width="34" height="34" style="display:block;border-radius:9px;" />
                  </td>
                  <td style="vertical-align:middle;">
                    <span style="font-size:17px;font-weight:800;letter-spacing:-0.02em;color:#0F172A;">Credo</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 28px 28px 28px;">
              ${eyebrow ? `<div style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#EFF6FF;color:#0A84FF;font-size:11px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;margin-bottom:10px;">${escapeHtml(eyebrow)}</div>` : ''}
              <h1 style="margin:0 0 10px 0;font-size:22px;line-height:1.25;font-weight:800;letter-spacing:-0.02em;color:#0F172A;">${escapeHtml(title)}</h1>
              <div style="margin:0 0 20px 0;font-size:15px;line-height:1.58;color:#475569;">${leadHtml}</div>

              ${spacedCode ? `
                <div style="margin:20px 0;padding:20px 16px;background-color:#F8FAFC;border:1px solid #DBEAFE;border-radius:18px;text-align:center;">
                  <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#64748B;margin-bottom:8px;">Código de verificación de un solo uso</div>
                  <div style="font-size:34px;font-weight:800;letter-spacing:0.14em;color:#0F172A;font-family:'SF Mono',ui-monospace,Menlo,Consolas,monospace;">${escapeHtml(spacedCode)}</div>
                  ${metaNote ? `<div style="margin-top:8px;font-size:12px;color:#64748B;font-weight:600;">${escapeHtml(metaNote)}</div>` : ''}
                </div>
              ` : ''}

              ${ctaUrl && ctaLabel ? `
                <div style="margin:22px 0;text-align:center;">
                  <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:13px 24px;border-radius:999px;background-color:#0A84FF;color:#FFFFFF;font-size:15px;font-weight:700;text-decoration:none;">${escapeHtml(ctaLabel)}</a>
                </div>
              ` : ''}

              ${securityNote ? `
                <div style="margin-top:18px;padding:12px 14px;border-radius:14px;background-color:#F8FAFC;border:1px solid #E2E8F0;font-size:13px;line-height:1.5;color:#64748B;">
                  ${escapeHtml(securityNote)}
                </div>
              ` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;line-height:1.5;color:#64748B;">
              Enviado de forma segura por <strong>Credo</strong> · <a href="https://credoapp.tech" style="color:#0A84FF;text-decoration:none;">credoapp.tech</a><br />
              Si necesitas ayuda escribe a <a href="mailto:soporte@credoapp.tech" style="color:#0A84FF;text-decoration:none;">soporte@credoapp.tech</a>.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendVerificationCodeEmail({ to, code, expiresMinutes = 10, recipientName = '' }) {
  const greeting = recipientName ? `Hola ${escapeHtml(recipientName)},` : 'Hola,';
  const html = wrapEmailShell({
    preheader: `Tu código de verificación de Credo es ${formatCodeSpaced(code)}.`,
    eyebrow: 'Verificación de Correo',
    title: 'Confirma tu correo electrónico',
    leadHtml: `${greeting}<br />Usa el siguiente código de 6 dígitos para verificar tu dirección de correo y continuar con tu registro en Credo.`,
    code,
    metaNote: `Válido durante ${expiresMinutes} minutos · No compartas este código con nadie.`,
    securityNote: 'Si no intentaste crear una cuenta en Credo, puedes ignorar este mensaje de forma segura.',
  });
  const text = `Credo - Verificación de correo\n\nTu código de verificación es: ${code}\nVálido durante ${expiresMinutes} minutos.\nNo compartas este código con nadie.\n\nSi no solicitaste este código, ignora este correo.`;
  return sendMail({
    to,
    subject: `${code} es tu código de verificación en Credo`,
    html,
    text,
  });
}

async function sendPasswordResetCodeEmail({ to, code, expiresMinutes = 10, recipientName = '', ip = '' }) {
  const greeting = recipientName ? `Hola ${escapeHtml(recipientName)},` : 'Hola,';
  const ipHint = ip ? ` Solicitud recibida desde la dirección IP ${ip}.` : '';
  const html = wrapEmailShell({
    preheader: `Código para recuperar tu cuenta de Credo: ${formatCodeSpaced(code)}.`,
    eyebrow: 'Recuperación de Cuenta',
    title: 'Restablece tu contraseña',
    leadHtml: `${greeting}<br />Recibimos una solicitud para recuperar el acceso y cambiar la contraseña de tu cuenta en Credo. Ingresa este código en la aplicación para elegir una nueva clave.`,
    code,
    metaNote: `Expira en ${expiresMinutes} minutos · Uso único.`,
    securityNote: `Si no solicitaste cambiar tu contraseña, no compartas este código e ignora este mensaje; tu clave actual seguirá protegida.${ipHint}`,
  });
  const text = `Credo - Recuperación de cuenta\n\nTu código para restablecer la contraseña es: ${code}\nExpira en ${expiresMinutes} minutos.\n\nSi no solicitaste este cambio, ignora este correo.`;
  return sendMail({
    to,
    subject: `${code} es tu código para recuperar tu cuenta de Credo`,
    html,
    text,
  });
}

async function sendPasswordChangedNoticeEmail({ to, recipientName = '', ip = '' }) {
  const greeting = recipientName ? `Hola ${escapeHtml(recipientName)},` : 'Hola,';
  const ipHint = ip ? ` Dirección de origen: ${ip}.` : '';
  const html = wrapEmailShell({
    preheader: 'Tu contraseña en Credo fue actualizada correctamente.',
    eyebrow: 'Aviso de Seguridad',
    title: 'Contraseña actualizada',
    leadHtml: `${greeting}<br />Te confirmamos que la contraseña de tu cuenta en Credo acaba de ser cambiada correctamente y las sesiones anteriores fueron cerradas por seguridad.`,
    ctaUrl: 'https://credoapp.tech/#/profile',
    ctaLabel: 'Entrar a Credo',
    securityNote: `Si no realizaste este cambio, escribe de inmediato a soporte@credoapp.tech para proteger tu cuenta.${ipHint}`,
  });
  const text = `Credo - Aviso de seguridad\n\nTu contraseña acaba de ser actualizada correctamente. Si no fuiste tú, contáctanos de inmediato en soporte@credoapp.tech.`;
  return sendMail({
    to,
    subject: 'Tu contraseña de Credo fue actualizada',
    html,
    text,
  });
}

async function sendWelcomeEmail({ to, recipientName = '', isPending = false }) {
  const greeting = recipientName ? `Bienvenido/a ${escapeHtml(recipientName)},` : 'Bienvenido/a a Credo,';
  const html = wrapEmailShell({
    preheader: isPending ? 'Recibimos tu solicitud verificada en Credo.' : 'Tu cuenta verificada en Credo ya está activa.',
    eyebrow: isPending ? 'Solicitud Recibida' : 'Cuenta Activa',
    title: isPending ? 'Recibimos tu solicitud en Credo' : '¡Tu cuenta en Credo está lista!',
    leadHtml: isPending
      ? `${greeting}<br />Confirmamos tu correo y recibimos tu verificación documental. La Dirección Administrativa de Credo revisará tu ministerio y te habilitará el acceso muy pronto.`
      : `${greeting}<br />Tu correo y verificación de identidad han sido completados con éxito. Ya puedes compartir testimonios, seguir emisoras en vivo y participar en la comunidad.`,
    ctaUrl: 'https://credoapp.tech/#/feed',
    ctaLabel: 'Abrir Credo',
  });
  const text = isPending
    ? 'Credo - Recibimos tu solicitud verificada y la revisaremos muy pronto.'
    : 'Credo - ¡Tu cuenta verificada ya está activa! Entra en https://credoapp.tech';
  return sendMail({
    to,
    subject: isPending ? 'Recibimos tu solicitud verificada en Credo' : '¡Bienvenido a Credo! Tu cuenta ya está activa',
    html,
    text,
  });
}

async function sendTestEmail({ to }) {
  const html = wrapEmailShell({
    preheader: 'Prueba de conexión del sistema de correo institucional de Credo.',
    eyebrow: 'Diagnóstico del Sistema',
    title: 'Correo institucional funcionando',
    leadHtml: 'Esta es una prueba exitosa del sistema de envío transaccional de Credo para códigos de verificación y recuperación de cuenta.',
    code: '123456',
    metaNote: 'Ejemplo visual de código de 6 dígitos.',
    securityNote: 'Conexión verificada correctamente desde Credo.',
  });
  const text = 'Credo - Prueba exitosa del sistema de correo institucional.';
  return sendMail({
    to,
    subject: 'Prueba de correo institucional · Credo',
    html,
    text,
  });
}

module.exports = {
  getSmtpConfig,
  isSmtpConfigured,
  verifySmtpConnection,
  sendMail,
  maskEmail,
  sendVerificationCodeEmail,
  sendPasswordResetCodeEmail,
  sendPasswordChangedNoticeEmail,
  sendWelcomeEmail,
  sendTestEmail,
};
