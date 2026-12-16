const fs = require('fs');
const path = require('path');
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

const MAIL_LOGO_URL = 'https://credoapp.tech/icons/credo-mail-logo.png';
const MASTER_TEMPLATE_PATH = path.join(__dirname, '..', 'templates', 'credo-email-master.html');
const MASTER_TEMPLATE_MARKER = '<!-- CREDO-MASTER-TEMPLATE -->';

let cachedTransporter = null;
let cachedConfigKey = '';
let cachedMasterTemplate = '';

/**
 * Loads and caches the permanent master HTML email template from disk.
 */
function getMasterEmailTemplate() {
  if (!cachedMasterTemplate) {
    cachedMasterTemplate = fs.readFileSync(MASTER_TEMPLATE_PATH, 'utf8');
  }
  return cachedMasterTemplate;
}

function getSmtpConfig() {
  const dbCfg = getSetting('smtp_config') || {};
  const enabled = dbCfg.enabled !== false;
  const host = String(dbCfg.host || SMTP_HOST || 'smtp.hostinger.com').trim();
  const port = Number(dbCfg.port || SMTP_PORT || 465) || 465;
  const user = String(dbCfg.user || SMTP_USER || 'sends@credoapp.tech').trim();
  const pass = String(dbCfg.pass || SMTP_PASS || '').trim();
  const fromName = String(dbCfg.from_name || SMTP_FROM_NAME || 'Credo').trim() || 'Credo';
  const fromEmail = String(dbCfg.from_email || user || SMTP_FROM_EMAIL || 'sends@credoapp.tech').trim();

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

function formatMessageHtml(message) {
  const paragraphs = String(message || '')
    .split(/\r?\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return '';
  return paragraphs
    .map(
      (p, idx) =>
        `<p style="margin:${idx === 0 ? '0' : '14px 0 0 0'};">${escapeHtml(p).replace(/\r?\n/g, '<br />')}</p>`
    )
    .join('');
}

/**
 * Renders the permanent master Credo email template around any transactional or official message.
 */
function wrapEmailShell({
  preheader = '',
  eyebrow = '',
  title = 'Credo',
  leadHtml = '',
  code = '',
  metaNote = '',
  ctaUrl = '',
  ctaLabel = '',
  securityNote = '',
}) {
  const cfg = getSmtpConfig();
  const spacedCode = code ? formatCodeSpaced(code) : '';
  const eyebrowBadge = eyebrow
    ? `<div style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:#EFF6FF;border:1px solid #DBEAFE;color:#0A84FF;font-size:11px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:14px;">${escapeHtml(eyebrow)}</div>`
    : '';
  const eyebrowHeader = eyebrow
    ? `<span style="display:inline-block;padding:6px 12px;border-radius:999px;background-color:rgba(255,255,255,0.12);border:1px solid rgba(147,197,253,0.28);color:#E0F2FE;font-size:10.5px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">${escapeHtml(eyebrow)}</span>`
    : '';

  const codeBlock = spacedCode
    ? `<div style="margin:24px 0;padding:22px 18px;background-color:#F0F7FF;border:1px solid #BFDBFE;border-radius:18px;text-align:center;">
         <div style="font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#1D4ED8;margin-bottom:8px;">Código de verificación de un solo uso</div>
         <div style="font-size:36px;font-weight:800;letter-spacing:0.14em;color:#0F172A;font-family:'SF Mono',ui-monospace,Menlo,Consolas,monospace;">${escapeHtml(spacedCode)}</div>
         ${metaNote ? `<div style="margin-top:8px;font-size:12.5px;color:#475569;font-weight:600;">${escapeHtml(metaNote)}</div>` : ''}
       </div>`
    : '';

  const ctaBlock =
    ctaUrl && ctaLabel
      ? `<div style="margin:26px 0 6px 0;text-align:center;">
           <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:14px 28px;border-radius:999px;background-color:#0A84FF;color:#FFFFFF;font-size:15px;font-weight:700;text-decoration:none;letter-spacing:-0.01em;">${escapeHtml(ctaLabel)}</a>
         </div>`
      : '';

  const securityBlock = securityNote
    ? `<div style="margin-top:24px;padding:14px 16px;border-radius:14px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-left:3px solid #0A84FF;font-size:13px;line-height:1.55;color:#475569;">${escapeHtml(securityNote)}</div>`
    : '';

  const replacements = {
    '{{PREHEADER}}': escapeHtml(preheader || title),
    '{{TITLE}}': escapeHtml(title),
    '{{LOGO_URL}}': escapeHtml(MAIL_LOGO_URL),
    '{{EYEBROW_BADGE}}': eyebrowBadge,
    '{{EYEBROW_HEADER}}': eyebrowHeader,
    '{{LEAD_HTML}}': leadHtml || '',
    '{{CODE_BLOCK}}': codeBlock,
    '{{CTA_BLOCK}}': ctaBlock,
    '{{SECURITY_BLOCK}}': securityBlock,
    '{{YEAR}}': String(new Date().getUTCFullYear()),
    '{{SUPPORT_EMAIL}}': escapeHtml(cfg.fromEmail || 'sends@credoapp.tech'),
  };

  let rendered = getMasterEmailTemplate();
  for (const [token, val] of Object.entries(replacements)) {
    rendered = rendered.split(token).join(val);
  }
  return rendered;
}

/**
 * Builds an RFC 822 raw MIME buffer matching the sent email for IMAP Sent sync.
 */
function buildRawMime(mailOptions) {
  const MailComposer = require('nodemailer/lib/mail-composer');
  return new Promise((resolve, reject) => {
    const composer = new MailComposer(mailOptions);
    composer.compile().build((err, message) => {
      if (err) return reject(err);
      return resolve(message);
    });
  });
}

/**
 * Sends any email through Credo SMTP while enforcing the permanent master HTML template by default.
 */
async function sendMail({
  to,
  cc = '',
  subject,
  html = '',
  text = '',
  eyebrow = 'Comunicado Oficial',
  title = '',
  preheader = '',
  code = '',
  metaNote = '',
  ctaUrl = '',
  ctaLabel = '',
  securityNote = '',
  inReplyTo = '',
  references = '',
  attachments = [],
  returnRawMime = false,
  rawHtml = false,
}) {
  const { transporter, cfg } = getTransporter();
  const cleanTo = String(to || '').trim();
  if (!cleanTo) throw new Error('Destinatario de correo requerido.');

  const cleanSubject = String(subject || 'Credo').trim();
  let finalHtml = String(html || '');
  if (!rawHtml && !finalHtml.includes(MASTER_TEMPLATE_MARKER)) {
    const leadHtml = finalHtml.trim() ? finalHtml : formatMessageHtml(text);
    finalHtml = wrapEmailShell({
      preheader: preheader || cleanSubject,
      eyebrow,
      title: title || cleanSubject,
      leadHtml,
      code,
      metaNote,
      ctaUrl,
      ctaLabel,
      securityNote,
    });
  }

  const mailOptions = {
    from: `"${cfg.fromName.replace(/"/g, '')}" <${cfg.fromEmail}>`,
    to: cleanTo,
    replyTo: cfg.fromEmail,
    subject: cleanSubject,
    html: finalHtml,
    text,
  };
  if (String(cc || '').trim()) mailOptions.cc = String(cc).trim();
  if (String(inReplyTo || '').trim()) mailOptions.inReplyTo = String(inReplyTo).trim();
  if (String(references || '').trim()) mailOptions.references = String(references).trim();
  if (Array.isArray(attachments) && attachments.length > 0) {
    mailOptions.attachments = attachments;
  }

  let rawMime = null;
  if (returnRawMime) {
    rawMime = await buildRawMime(mailOptions).catch(() => null);
  }

  const info = await transporter.sendMail(mailOptions);
  return {
    ok: true,
    messageId: info.messageId || '',
    from: cfg.fromEmail,
    html: finalHtml,
    ...(returnRawMime ? { rawMime } : {}),
  };
}

async function sendAnnouncementEmail({
  to,
  subject,
  eyebrow = 'Comunicado Oficial',
  title,
  message,
  ctaUrl = 'https://credoapp.tech',
  ctaLabel = 'Abrir Credo',
  securityNote = '',
}) {
  const finalTitle = String(title || subject || 'Comunicado de Credo').trim();
  const finalMessage = String(message || '').trim();
  const html = wrapEmailShell({
    preheader: String(subject || finalTitle).trim(),
    eyebrow,
    title: finalTitle,
    leadHtml: formatMessageHtml(finalMessage),
    ctaUrl,
    ctaLabel,
    securityNote,
  });
  return sendMail({
    to,
    subject: subject || finalTitle,
    html,
    text: `${finalTitle}\n\n${finalMessage}${ctaUrl ? `\n\n${ctaUrl}` : ''}`,
  });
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
    securityNote: `Si no realizaste este cambio, escribe de inmediato a sends@credoapp.tech para proteger tu cuenta.${ipHint}`,
  });
  const text = `Credo - Aviso de seguridad\n\nTu contraseña acaba de ser actualizada correctamente. Si no fuiste tú, contáctanos de inmediato en sends@credoapp.tech.`;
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

async function sendAccountLifecycleCodeEmail({
  to,
  code,
  action = 'deactivate',
  expiresMinutes = 10,
  recipientName = '',
  ip = '',
}) {
  const isDelete = action === 'delete';
  const greeting = recipientName ? `Hola ${escapeHtml(recipientName)},` : 'Hola,';
  const ipHint = ip ? ` Solicitud recibida desde la dirección IP ${ip}.` : '';
  const eyebrow = isDelete ? 'Eliminación de Cuenta' : 'Desactivación de Cuenta';
  const title = isDelete ? 'Confirma la eliminación de tu cuenta' : 'Confirma la desactivación de tu cuenta';
  const leadHtml = isDelete
    ? `${greeting}<br />Recibimos una solicitud para <strong>eliminar permanentemente</strong> tu cuenta de Credo junto con tus publicaciones, mensajes y datos. Ingresa este código en la aplicación para continuar al siguiente paso de verificación.`
    : `${greeting}<br />Recibimos una solicitud para <strong>desactivar temporalmente</strong> tu cuenta de Credo. Tu perfil y publicaciones quedarán ocultos hasta que vuelvas a iniciar sesión. Ingresa este código en la aplicación para continuar.`;
  const securityNote = isDelete
    ? `Atención: eliminar tu cuenta es irreversible. Si no solicitaste esta acción, no compartas este código y cambia tu contraseña de inmediato.${ipHint}`
    : `Si no solicitaste desactivar tu cuenta, no compartas este código e ignora este mensaje; tu cuenta permanecerá activa.${ipHint}`;
  const subject = isDelete
    ? `${code} es tu código para eliminar tu cuenta en Credo`
    : `${code} es tu código para desactivar tu cuenta en Credo`;
  const html = wrapEmailShell({
    preheader: `${title}: código ${formatCodeSpaced(code)}.`,
    eyebrow,
    title,
    leadHtml,
    code,
    metaNote: `Válido durante ${expiresMinutes} minutos · Uso único.`,
    securityNote,
  });
  const text = `Credo - ${eyebrow}\n\nTu código de confirmación es: ${code}\nVálido durante ${expiresMinutes} minutos.\nNo compartas este código con nadie.\n\n${securityNote}`;
  return sendMail({ to, subject, html, text });
}

async function sendAccountLifecycleDoneEmail({ to, action = 'deactivate', recipientName = '' }) {
  const isDelete = action === 'delete';
  const greeting = recipientName ? `Hola ${escapeHtml(recipientName)},` : 'Hola,';
  const eyebrow = isDelete ? 'Cuenta Eliminada' : 'Cuenta Desactivada';
  const title = isDelete ? 'Tu cuenta de Credo fue eliminada' : 'Tu cuenta de Credo fue desactivada';
  const leadHtml = isDelete
    ? `${greeting}<br />Te confirmamos que tu cuenta de Credo y todos los datos asociados han sido eliminados de forma permanente según tu solicitud. Gracias por haber sido parte de nuestra comunidad.`
    : `${greeting}<br />Te confirmamos que tu cuenta de Credo ha sido desactivada temporalmente y tus sesiones fueron cerradas. Tu perfil y publicaciones permanecerán ocultos mientras esté desactivada.<br /><br />Cuando quieras volver, solo inicia sesión nuevamente con tu correo o Google y tu cuenta se reactivará automáticamente.`;
  const html = wrapEmailShell({
    preheader: title,
    eyebrow,
    title,
    leadHtml,
    ...(isDelete ? {} : { ctaUrl: 'https://credoapp.tech/#/profile', ctaLabel: 'Volver a iniciar sesión' }),
    securityNote: 'Si no realizaste esta acción, escribe de inmediato a sends@credoapp.tech.',
  });
  const text = isDelete
    ? `Credo - Cuenta eliminada\n\nTu cuenta y datos asociados fueron eliminados permanentemente según tu solicitud.`
    : `Credo - Cuenta desactivada\n\nTu cuenta fue desactivada temporalmente. Puedes reactivarla en cualquier momento volviendo a iniciar sesión en https://credoapp.tech.`;
  return sendMail({ to, subject: title, html, text });
}

async function sendInvoicePdfEmail({ to, invoice, pdfBuffer, isOwnerCopy = false }) {
  const num = String(invoice.invoice_number || `CREDO-${invoice.id || ''}`).trim();
  const currency = String(invoice.currency || 'USD').toUpperCase();
  const totalFormatted = (Number(invoice.total_cents || 0) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const customerName = String(invoice.customer_name || invoice.customer_username || 'Cliente Credo').trim();
  const customerEmail = String(invoice.customer_email || '').trim();
  const concept = String(invoice.concept || invoice.plan_sku || 'Servicio Credo').trim();
  const providerRef = String(invoice.provider_reference || '—').trim();
  const issuedDate = invoice.issued_at
    ? new Date(invoice.issued_at).toLocaleString('es-DO', {
        timeZone: 'America/Santo_Domingo',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : new Date().toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo', dateStyle: 'medium', timeStyle: 'short' });

  const eyebrow = isOwnerCopy ? 'Copia Administrativa · Factura PDF' : 'Comprobante de Pago · Factura PDF';
  const title = isOwnerCopy
    ? `Nueva factura emitida: ${num}`
    : `Tu factura de Credo (${num})`;

  const summaryRows = [
    ['Número de factura', num],
    ['Fecha de emisión', issuedDate],
    ['Cliente', `${customerName}${customerEmail ? ` (${customerEmail})` : ''}`],
    ['Concepto', concept],
    ['Referencia de pago', providerRef],
    ['Total pagado', `$${totalFormatted} ${currency}`],
  ];

  const tableRowsHtml = summaryRows
    .map(
      ([k, v]) => `
        <tr>
          <td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#475569;font-weight:600;width:40%;">${escapeHtml(k)}</td>
          <td style="padding:9px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#0F172A;font-weight:700;word-break:break-word;">${escapeHtml(v)}</td>
        </tr>`
    )
    .join('');

  const introLine = isOwnerCopy
    ? `Hola Daniel,<br />Se ha generado y archivado la factura oficial <strong>${escapeHtml(num)}</strong> por <strong>$${escapeHtml(totalFormatted)} ${escapeHtml(currency)}</strong>. El documento PDF oficial va adjunto en este correo.`
    : `Hola ${escapeHtml(customerName)},<br />Gracias por tu pago en Credo. Adjuntamos tu factura oficial <strong>${escapeHtml(num)}</strong> en formato PDF para tus registros.`;

  const leadHtml = `
    <p style="margin:0 0 18px 0;">${introLine}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
      ${tableRowsHtml}
    </table>
    <p style="margin:14px 0 0 0;font-size:12px;color:#64748B;">Todas las ventas y pagos digitales en Credo son definitivos y no reembolsables conforme a nuestros <a href="https://credoapp.tech/terminos" style="color:#0A84FF;text-decoration:underline;">Términos y Condiciones</a>.</p>
  `;

  const html = wrapEmailShell({
    preheader: `Factura ${num} · $${totalFormatted} ${currency} · ${concept}`,
    eyebrow,
    title,
    leadHtml,
    ctaUrl: isOwnerCopy ? 'https://voxon.cloud/diosesmiguia' : 'https://credoapp.tech/#/profile',
    ctaLabel: isOwnerCopy ? 'Abrir Facturas en Credo Core OS' : 'Ver mi cuenta en Credo',
    securityNote: invoice.pdf_sha256
      ? `Integridad verificada · SHA-256: ${String(invoice.pdf_sha256).slice(0, 24)}… · Archivo adjunto: ${num}.pdf`
      : `Archivo PDF adjunto: ${num}.pdf`,
  });

  const subject = isOwnerCopy
    ? `Factura ${num} · $${totalFormatted} ${currency} · ${customerName}`
    : `Tu factura de Credo ${num} · $${totalFormatted} ${currency}`;

  const text = [
    `Credo - ${eyebrow}`,
    `Factura: ${num}`,
    `Fecha: ${issuedDate}`,
    `Cliente: ${customerName}${customerEmail ? ` <${customerEmail}>` : ''}`,
    `Concepto: ${concept}`,
    `Referencia: ${providerRef}`,
    `Total: $${totalFormatted} ${currency}`,
    '',
    'Todas las ventas y pagos digitales son definitivos y no reembolsables (https://credoapp.tech/terminos).',
    `Se adjunta el documento PDF oficial (${num}.pdf).`,
  ]
    .filter((line) => line !== null && line !== undefined)
    .join('\n');

  const attachments = pdfBuffer
    ? [
        {
          filename: `${num}.pdf`,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ]
    : [];

  return sendMail({
    to,
    subject,
    html,
    text,
    attachments,
  });
}

async function sendDataDeletionReceiptEmail({
  to,
  recipientName = '',
  categoryLabels = [],
  totalDeleted = 0,
  requestId = '',
}) {
  const greeting = recipientName ? `Hola ${escapeHtml(recipientName)},` : 'Hola,';
  const itemsHtml = (Array.isArray(categoryLabels) ? categoryLabels : [])
    .map(
      (lbl) =>
        `<tr><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#0F172A;font-weight:600;">✓ ${escapeHtml(lbl)}</td></tr>`
    )
    .join('');

  const leadHtml = `
    <p style="margin:0 0 14px 0;">${greeting}<br />Te confirmamos que ejecutamos tu <strong>solicitud de eliminación selectiva de datos</strong> en Credo (folio <strong>#${escapeHtml(String(requestId || '—'))}</strong>). Tu cuenta sigue activa y únicamente se borraron las categorías que seleccionaste (${Number(totalDeleted || 0)} registros procesados):</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;overflow:hidden;">
      ${itemsHtml}
    </table>
  `;

  const html = wrapEmailShell({
    preheader: 'Confirmación de tu solicitud de eliminación selectiva de datos en Credo.',
    eyebrow: 'Privacidad y Control de Datos',
    title: 'Eliminación de datos completada',
    leadHtml,
    ctaUrl: 'https://credoapp.tech/#/profile',
    ctaLabel: 'Ir a mi perfil',
    securityNote: 'Si no realizaste esta solicitud, cambia tu contraseña de inmediato y escríbenos a sends@credoapp.tech.',
  });

  const text = [
    'Credo - Confirmación de eliminación selectiva de datos',
    `Folio: #${requestId || '—'}`,
    `Categorías eliminadas: ${(categoryLabels || []).join(', ')}`,
    `Registros procesados: ${Number(totalDeleted || 0)}`,
    '',
    'Tu cuenta sigue activa. Si no realizaste esta solicitud, escribe a sends@credoapp.tech.',
  ].join('\n');

  return sendMail({
    to,
    subject: `Confirmación de eliminación de datos (#${requestId || 'Credo'})`,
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
  buildRawMime,
  sendMail,
  wrapEmailShell,
  maskEmail,
  sendAnnouncementEmail,
  sendVerificationCodeEmail,
  sendPasswordResetCodeEmail,
  sendPasswordChangedNoticeEmail,
  sendAccountLifecycleCodeEmail,
  sendAccountLifecycleDoneEmail,
  sendInvoicePdfEmail,
  sendDataDeletionReceiptEmail,
  sendWelcomeEmail,
  sendTestEmail,
};
