// invoiceService.js — Executive PDF Invoice Generator, Hostinger SSD Archiver & Auto-Emailer
// Stores every PDF + JSON metadata snapshot permanently on Hostinger SSD (/app/data/invoices -> /srv/credo-invoices)
// + PostgreSQL `invoices` table, and dispatches PDF copies from sends@credoapp.tech to paulinosstudios@gmail.com.

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { pool } = require('../db/pool');
const { isSmtpConfigured, sendInvoicePdfEmail } = require('./mailer');

const CONFIGURED_INVOICES_DIR = String(process.env.CREDO_INVOICES_DIR || '/app/data/invoices').trim();
const FALLBACK_INVOICES_DIR = path.join(os.tmpdir(), 'credo-invoices');
const OWNER_INVOICE_EMAIL = String(process.env.CREDO_OWNER_INVOICE_EMAIL || 'paulinosstudios@gmail.com').trim();
const LOGO_CANDIDATES = [
  path.join(__dirname, '..', '..', 'public', 'icons', 'credo-192.png'),
  path.join(__dirname, '..', '..', 'public', 'icons', 'credo-mail-logo.png'),
];

const PLAN_TITLES = {
  user_one_plus: 'Credo One+',
  user_one_pro: 'Credo One Pro',
  biz_one_plus: 'Business One+',
  biz_one_pro: 'Business One Pro',
  biz_one_enterprise: 'Credo Enterprise',
  campaign_reach: 'Campaña Publicitaria Credo Studio',
  custom: 'Servicio / Acuerdo Credo',
};

let schemaReadyPromise = null;
function ensureInvoicesSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = pool
      .query(
        `CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START 1;
         CREATE TABLE IF NOT EXISTS invoices (
           id SERIAL PRIMARY KEY,
           invoice_number TEXT NOT NULL UNIQUE,
           billing_transaction_id INTEGER UNIQUE REFERENCES billing_transactions(id) ON DELETE SET NULL,
           user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
           organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
           customer_name TEXT NOT NULL DEFAULT '',
           customer_email TEXT NOT NULL DEFAULT '',
           customer_username TEXT NOT NULL DEFAULT '',
           organization_name TEXT NOT NULL DEFAULT '',
           plan_sku TEXT NOT NULL DEFAULT '',
           concept TEXT NOT NULL DEFAULT '',
           line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
           subtotal_cents INTEGER NOT NULL DEFAULT 0,
           tax_cents INTEGER NOT NULL DEFAULT 0,
           total_cents INTEGER NOT NULL DEFAULT 0,
           currency TEXT NOT NULL DEFAULT 'USD',
           status TEXT NOT NULL DEFAULT 'paid',
           provider TEXT NOT NULL DEFAULT 'credo',
           provider_reference TEXT NOT NULL DEFAULT '',
           ssd_path TEXT NOT NULL DEFAULT '',
           ssd_json_path TEXT NOT NULL DEFAULT '',
           pdf_size_bytes INTEGER NOT NULL DEFAULT 0,
           pdf_sha256 TEXT NOT NULL DEFAULT '',
           pdf_data BYTEA,
           emailed_owner_at TIMESTAMPTZ,
           emailed_owner_to TEXT NOT NULL DEFAULT '',
           emailed_customer_at TIMESTAMPTZ,
           emailed_customer_to TEXT NOT NULL DEFAULT '',
           email_last_error TEXT NOT NULL DEFAULT '',
           notes TEXT NOT NULL DEFAULT '',
           issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
           updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         );
         CREATE INDEX IF NOT EXISTS idx_invoices_issued_at ON invoices(issued_at DESC);
         CREATE INDEX IF NOT EXISTS idx_invoices_user_id ON invoices(user_id);
         CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);`
      )
      .catch((err) => {
        schemaReadyPromise = null;
        console.warn('[invoiceService/ensureInvoicesSchema]', err.message);
      });
  }
  return schemaReadyPromise;
}
ensureInvoicesSchema();

function resolveWritableInvoicesDir() {
  for (const dir of [CONFIGURED_INVOICES_DIR, FALLBACK_INVOICES_DIR]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return { dir, isPersistentSsd: dir === CONFIGURED_INVOICES_DIR };
    } catch {}
  }
  return { dir: FALLBACK_INVOICES_DIR, isPersistentSsd: false };
}

function isRealCustomerEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return false;
  if (/@(prereg\.credoapp\.tech|credo\.org|credo\.local|credo\.test)$/i.test(e)) return false;
  return true;
}

function fmtMoney(cents, currency = 'USD') {
  const val = (Number(cents || 0) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `$${val} ${String(currency || 'USD').toUpperCase()}`;
}

function fmtIssuedDate(dateVal) {
  const dt = dateVal ? new Date(dateVal) : new Date();
  return dt.toLocaleString('es-DO', {
    timeZone: 'America/Santo_Domingo',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function detectProviderFromTx(tx) {
  const ev = String(tx?.paypal_event_id || '').toLowerCase();
  const sale = String(tx?.paypal_sale_id || '').toLowerCase();
  const desc = String(tx?.description || '').toLowerCase();
  if (ev.startsWith('whop-') || sale.startsWith('pay_') || desc.includes('whop') || desc.includes('tarjeta')) {
    return 'Procesamiento Digital Credo';
  }
  if (ev.startsWith('camp-') || ev.startsWith('confirm-') || ev.startsWith('sale-') || desc.includes('paypal')) {
    return 'Billetera Digital Credo';
  }
  return 'Facturación Credo';
}

function loadBrandLogo() {
  for (const p of LOGO_CANDIDATES) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return null;
}

async function renderInvoicePdfBuffer(invoice) {
  const PDFDocument = require('pdfkit');
  const num = String(invoice.invoice_number || 'CREDO-DRAFT');
  const currency = String(invoice.currency || 'USD').toUpperCase();
  const status = String(invoice.status || 'paid').toLowerCase();
  const issuedStr = fmtIssuedDate(invoice.issued_at || new Date());
  const qrPayload = `CREDO|${num}|${(Number(invoice.total_cents || 0) / 100).toFixed(2)}|${currency}|${new Date(invoice.issued_at || Date.now()).toISOString().slice(0, 10)}`;
  const qrPng = await QRCode.toBuffer(qrPayload, {
    type: 'png',
    width: 140,
    margin: 1,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  }).catch(() => null);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 44,
      info: {
        Title: `Factura ${num} — Credo`,
        Author: 'Credo · Plataforma Católica Universal',
        Subject: invoice.concept || 'Comprobante de pago Credo',
        Creator: 'Credo Billing Engine',
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    const W = doc.page.width;
    const M = 44;
    const CW = W - M * 2;

    // Top brand accent bar
    doc.rect(0, 0, W, 8).fill('#0A84FF');

    // Brand Header (left)
    const logoPath = loadBrandLogo();
    let titleX = M;
    if (logoPath) {
      try {
        doc.image(logoPath, M, 34, { width: 42, height: 42 });
        titleX = M + 54;
      } catch {}
    }
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(20).text('CREDO', titleX, 34);
    doc.fillColor('#475569').font('Helvetica').fontSize(9.5)
      .text('Plataforma Católica Universal', titleX, 57)
      .text('credoapp.tech · sends@credoapp.tech', titleX, 70);

    // Invoice Number & Status Badge (right)
    const statusMap = {
      paid: { label: 'PAGADA', bg: '#DCFCE7', fg: '#15803D' },
      refunded: { label: 'REEMBOLSADA', bg: '#FEF3C7', fg: '#B45309' },
      void: { label: 'ANULADA', bg: '#FEE2E2', fg: '#B91C1C' },
      pending: { label: 'PENDIENTE', bg: '#E0F2FE', fg: '#0369A1' },
    };
    const st = statusMap[status] || statusMap.paid;

    doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(9)
      .text('FACTURA OFICIAL', M, 32, { width: CW, align: 'right' });
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(15)
      .text(num, M, 45, { width: CW, align: 'right' });

    const badgeW = 94;
    const badgeH = 20;
    const badgeX = W - M - badgeW;
    const badgeY = 67;
    doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 10).fill(st.bg);
    doc.fillColor(st.fg).font('Helvetica-Bold').fontSize(8.5)
      .text(st.label, badgeX, badgeY + 5.5, { width: badgeW, align: 'center' });

    // Divider
    doc.moveTo(M, 104).lineTo(W - M, 104).lineWidth(1).strokeColor('#E2E8F0').stroke();

    // Two Info Cards: Client & Payment Metadata
    const cardY = 120;
    const cardGap = 14;
    const cardW = (CW - cardGap) / 2;
    const cardH = 104;

    doc.roundedRect(M, cardY, cardW, cardH, 10).fillAndStroke('#F8FAFC', '#E2E8F0');
    doc.fillColor('#0A84FF').font('Helvetica-Bold').fontSize(8.5).text('FACTURADO A', M + 14, cardY + 12);
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11)
      .text(String(invoice.customer_name || 'Cliente Credo').slice(0, 60), M + 14, cardY + 28, { width: cardW - 28 });
    let cy = cardY + 46;
    doc.fillColor('#475569').font('Helvetica').fontSize(9.5);
    if (invoice.organization_name) {
      doc.text(`Organización: ${String(invoice.organization_name).slice(0, 48)}`, M + 14, cy, { width: cardW - 28 });
      cy += 14;
    }
    if (invoice.customer_username) {
      doc.text(`Usuario: @${String(invoice.customer_username).slice(0, 40)}`, M + 14, cy, { width: cardW - 28 });
      cy += 14;
    }
    if (invoice.customer_email) {
      doc.text(String(invoice.customer_email).slice(0, 56), M + 14, cy, { width: cardW - 28 });
    }

    const rCardX = M + cardW + cardGap;
    doc.roundedRect(rCardX, cardY, cardW, cardH, 10).fillAndStroke('#F8FAFC', '#E2E8F0');
    doc.fillColor('#0A84FF').font('Helvetica-Bold').fontSize(8.5).text('DETALLES DEL PAGO', rCardX + 14, cardY + 12);
    doc.fillColor('#334155').font('Helvetica').fontSize(9.2);
    doc.text(`Fecha: ${issuedStr}`, rCardX + 14, cardY + 28, { width: cardW - 28 });
    doc.text(`Método: ${String(invoice.provider || 'Facturación Credo').slice(0, 38)}`, rCardX + 14, cardY + 44, { width: cardW - 28 });
    doc.text(`Plan / Tipo: ${PLAN_TITLES[invoice.plan_sku] || invoice.plan_sku || 'Servicio Credo'}`, rCardX + 14, cardY + 60, { width: cardW - 28 });
    doc.text(`Referencia: ${String(invoice.provider_reference || '—').slice(0, 36)}`, rCardX + 14, cardY + 76, { width: cardW - 28 });

    // Line Items Table
    let y = cardY + cardH + 24;
    doc.roundedRect(M, y, CW, 28, 6).fill('#0F172A');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.8);
    doc.text('DESCRIPCIÓN', M + 12, y + 9, { width: CW - 200 });
    doc.text('CANT.', W - M - 185, y + 9, { width: 42, align: 'right' });
    doc.text('PRECIO', W - M - 135, y + 9, { width: 62, align: 'right' });
    doc.text('IMPORTE', W - M - 68, y + 9, { width: 58, align: 'right' });
    y += 34;

    const items =
      Array.isArray(invoice.line_items) && invoice.line_items.length > 0
        ? invoice.line_items
        : [
            {
              description: invoice.concept || PLAN_TITLES[invoice.plan_sku] || 'Servicio Digital Credo',
              quantity: 1,
              unit_cents: Number(invoice.subtotal_cents || invoice.total_cents || 0),
              total_cents: Number(invoice.subtotal_cents || invoice.total_cents || 0),
            },
          ];

    for (const item of items) {
      const desc = String(item.description || 'Servicio Credo').slice(0, 220);
      const qty = Number(item.quantity || 1);
      const unitC = Number(item.unit_cents ?? item.total_cents ?? 0);
      const totC = Number(item.total_cents ?? unitC * qty);
      const textH = doc.font('Helvetica').fontSize(9.8).heightOfString(desc, { width: CW - 200 });
      const rowH = Math.max(28, textH + 14);

      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9.8)
        .text(desc, M + 12, y + 6, { width: CW - 200 });
      doc.fillColor('#334155').font('Helvetica').fontSize(9.6);
      doc.text(String(qty), W - M - 185, y + 6, { width: 42, align: 'right' });
      doc.text(`$${(unitC / 100).toFixed(2)}`, W - M - 135, y + 6, { width: 62, align: 'right' });
      doc.fillColor('#0F172A').font('Helvetica-Bold')
        .text(`$${(totC / 100).toFixed(2)}`, W - M - 68, y + 6, { width: 58, align: 'right' });

      y += rowH;
      doc.moveTo(M, y).lineTo(W - M, y).lineWidth(0.75).strokeColor('#E2E8F0').stroke();
    }

    // Totals Summary (right aligned)
    y += 16;
    const sumW = 230;
    const sumX = W - M - sumW;
    const subCents = Number(invoice.subtotal_cents ?? invoice.total_cents ?? 0);
    const taxCents = Number(invoice.tax_cents || 0);
    const totalCents = Number(invoice.total_cents ?? subCents + taxCents);

    doc.fillColor('#475569').font('Helvetica').fontSize(10)
      .text('Subtotal', sumX, y, { width: 110 })
      .text(fmtMoney(subCents, currency), sumX + 110, y, { width: sumW - 110, align: 'right' });
    y += 18;
    doc.text('Impuestos / Cargos', sumX, y, { width: 110 })
      .text(fmtMoney(taxCents, currency), sumX + 110, y, { width: sumW - 110, align: 'right' });
    y += 22;

    doc.roundedRect(sumX - 10, y - 6, sumW + 10, 34, 8).fill('#EFF6FF');
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(11)
      .text('TOTAL', sumX, y + 4, { width: 80 });
    doc.fillColor('#0A84FF').font('Helvetica-Bold').fontSize(13)
      .text(fmtMoney(totalCents, currency), sumX + 80, y + 3, { width: sumW - 88, align: 'right' });
    y += 46;

    // Optional Notes
    if (invoice.notes) {
      doc.roundedRect(M, y, CW, 48, 8).fillAndStroke('#F8FAFC', '#E2E8F0');
      doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8.2).text('NOTAS', M + 12, y + 8);
      doc.fillColor('#334155').font('Helvetica').fontSize(9)
        .text(String(invoice.notes).slice(0, 260), M + 12, y + 21, { width: CW - 24 });
      y += 62;
    }

    // Verification & QR Footer Block
    const footY = Math.max(y + 18, doc.page.height - 164);
    doc.moveTo(M, footY - 12).lineTo(W - M, footY - 12).lineWidth(0.75).strokeColor('#E2E8F0').stroke();

    if (qrPng) {
      try {
        doc.image(qrPng, M, footY, { width: 68, height: 68 });
      } catch {}
    }
    const metaX = qrPng ? M + 80 : M;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9)
      .text('Comprobante digital emitido por Credo', metaX, footY + 2);
    doc.fillColor('#64748B').font('Helvetica').fontSize(8.2)
      .text(`Documento archivado permanentemente en el servidor oficial de Credo (${num}.pdf).`, metaX, footY + 16, { width: CW - 84 })
      .text('Soporte y facturación: sends@credoapp.tech · https://credoapp.tech/reembolsos', metaX, footY + 30, { width: CW - 84 })
      .text(`Huella de verificación: ${crypto.createHash('sha256').update(qrPayload).digest('hex').slice(0, 32).toUpperCase()}`, metaX, footY + 44, { width: CW - 84 });

    doc.fillColor('#94A3B8').font('Helvetica').fontSize(8)
      .text(
        `© ${new Date().getUTCFullYear()} Credo · Plataforma Católica Universal · Documento generado automáticamente.`,
        M,
        doc.page.height - 58,
        { width: CW, align: 'center', lineBreak: false }
      );

    doc.end();
  });
}

function saveInvoiceToSsd(invoice, pdfBuffer) {
  const { dir } = resolveWritableInvoicesDir();
  const dt = invoice.issued_at ? new Date(invoice.issued_at) : new Date();
  const yyyy = String(dt.getUTCFullYear());
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const folder = path.join(dir, yyyy, mm);
  fs.mkdirSync(folder, { recursive: true });

  const safeNum = String(invoice.invoice_number).replace(/[^A-Za-z0-9_-]/g, '');
  const pdfPath = path.join(folder, `${safeNum}.pdf`);
  const jsonPath = path.join(folder, `${safeNum}.json`);
  const tmpPdf = `${pdfPath}.tmp`;
  const tmpJson = `${jsonPath}.tmp`;

  const pdfSha256 = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

  fs.writeFileSync(tmpPdf, pdfBuffer);
  fs.renameSync(tmpPdf, pdfPath);

  const metaSnapshot = {
    invoice_number: invoice.invoice_number,
    billing_transaction_id: invoice.billing_transaction_id || null,
    user_id: invoice.user_id || null,
    organization_id: invoice.organization_id || null,
    customer_name: invoice.customer_name || '',
    customer_email: invoice.customer_email || '',
    customer_username: invoice.customer_username || '',
    organization_name: invoice.organization_name || '',
    plan_sku: invoice.plan_sku || '',
    concept: invoice.concept || '',
    line_items: invoice.line_items || [],
    subtotal_cents: Number(invoice.subtotal_cents || 0),
    tax_cents: Number(invoice.tax_cents || 0),
    total_cents: Number(invoice.total_cents || 0),
    currency: invoice.currency || 'USD',
    status: invoice.status || 'paid',
    provider: invoice.provider || 'Facturación Credo',
    provider_reference: invoice.provider_reference || '',
    notes: invoice.notes || '',
    issued_at: new Date(invoice.issued_at || Date.now()).toISOString(),
    pdf_file: `${safeNum}.pdf`,
    pdf_size_bytes: pdfBuffer.length,
    pdf_sha256: pdfSha256,
  };
  fs.writeFileSync(tmpJson, JSON.stringify(metaSnapshot, null, 2), 'utf8');
  fs.renameSync(tmpJson, jsonPath);

  return {
    ssdPath: pdfPath,
    ssdJsonPath: jsonPath,
    pdfSha256,
    pdfSizeBytes: pdfBuffer.length,
  };
}

async function allocateInvoiceNumber(issuedAt = new Date()) {
  await ensureInvoicesSchema();
  const { rows } = await pool.query(`SELECT nextval('invoice_number_seq')::bigint AS seq`);
  const seq = Number(rows[0]?.seq || 1);
  const year = new Date(issuedAt).getUTCFullYear();
  return `CREDO-${year}-${String(seq).padStart(6, '0')}`;
}

async function createAndDispatchInvoice({
  billingTransactionId = null,
  userId = null,
  organizationId = null,
  customerName = '',
  customerEmail = '',
  customerUsername = '',
  organizationName = '',
  planSku = 'custom',
  concept = '',
  lineItems = null,
  subtotalCents = null,
  taxCents = 0,
  totalCents = 0,
  currency = 'USD',
  status = 'paid',
  provider = 'Facturación Credo',
  providerReference = '',
  notes = '',
  issuedAt = new Date(),
  sendToOwner = true,
  sendToCustomer = false,
}) {
  await ensureInvoicesSchema();

  if (billingTransactionId) {
    const existing = await pool.query(
      `SELECT * FROM invoices WHERE billing_transaction_id = $1 LIMIT 1`,
      [Number(billingTransactionId)]
    );
    if (existing.rows[0]) {
      return { invoice: existing.rows[0], created: false };
    }
  }

  const safeTax = Math.max(0, Math.round(Number(taxCents || 0)));
  const safeSub =
    subtotalCents !== null && subtotalCents !== undefined
      ? Math.max(0, Math.round(Number(subtotalCents)))
      : Math.max(0, Math.round(Number(totalCents || 0)) - safeTax);
  const safeTotal = Math.max(0, Math.round(Number(totalCents || safeSub + safeTax)));
  const safeCurrency = String(currency || 'USD').trim().toUpperCase().slice(0, 8) || 'USD';
  const cleanConcept = String(concept || PLAN_TITLES[planSku] || 'Servicio Credo').trim().slice(0, 260);
  const items =
    Array.isArray(lineItems) && lineItems.length > 0
      ? lineItems
      : [
          {
            description: cleanConcept,
            quantity: 1,
            unit_cents: safeSub,
            total_cents: safeSub,
          },
        ];

  const invoiceNumber = await allocateInvoiceNumber(issuedAt);

  const draft = {
    invoice_number: invoiceNumber,
    billing_transaction_id: billingTransactionId ? Number(billingTransactionId) : null,
    user_id: userId ? Number(userId) : null,
    organization_id: organizationId ? Number(organizationId) : null,
    customer_name: String(customerName || customerUsername || 'Cliente Credo').trim().slice(0, 140),
    customer_email: String(customerEmail || '').trim().toLowerCase().slice(0, 160),
    customer_username: String(customerUsername || '').trim().slice(0, 80),
    organization_name: String(organizationName || '').trim().slice(0, 160),
    plan_sku: String(planSku || 'custom').trim().slice(0, 80),
    concept: cleanConcept,
    line_items: items,
    subtotal_cents: safeSub,
    tax_cents: safeTax,
    total_cents: safeTotal,
    currency: safeCurrency,
    status: ['paid', 'refunded', 'void', 'pending'].includes(status) ? status : 'paid',
    provider: String(provider || 'Facturación Credo').trim().slice(0, 100),
    provider_reference: String(providerReference || '').trim().slice(0, 160),
    notes: String(notes || '').trim().slice(0, 500),
    issued_at: issuedAt,
  };

  const pdfBuffer = await renderInvoicePdfBuffer(draft);
  const saved = saveInvoiceToSsd(draft, pdfBuffer);

  const insRes = await pool.query(
    `INSERT INTO invoices (
       invoice_number, billing_transaction_id, user_id, organization_id,
       customer_name, customer_email, customer_username, organization_name,
       plan_sku, concept, line_items, subtotal_cents, tax_cents, total_cents,
       currency, status, provider, provider_reference,
       ssd_path, ssd_json_path, pdf_size_bytes, pdf_sha256, pdf_data,
       notes, issued_at
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25
     )
     ON CONFLICT (billing_transaction_id) DO NOTHING
     RETURNING *`,
    [
      draft.invoice_number,
      draft.billing_transaction_id,
      draft.user_id,
      draft.organization_id,
      draft.customer_name,
      draft.customer_email,
      draft.customer_username,
      draft.organization_name,
      draft.plan_sku,
      draft.concept,
      JSON.stringify(draft.line_items),
      draft.subtotal_cents,
      draft.tax_cents,
      draft.total_cents,
      draft.currency,
      draft.status,
      draft.provider,
      draft.provider_reference,
      saved.ssdPath,
      saved.ssdJsonPath,
      saved.pdfSizeBytes,
      saved.pdfSha256,
      pdfBuffer,
      draft.notes,
      draft.issued_at,
    ]
  );

  let invoice = insRes.rows[0];
  if (!invoice && billingTransactionId) {
    const existing = await pool.query(
      `SELECT * FROM invoices WHERE billing_transaction_id = $1 LIMIT 1`,
      [Number(billingTransactionId)]
    );
    return { invoice: existing.rows[0], created: false };
  }

  // Email dispatch from sends@credoapp.tech -> paulinosstudios@gmail.com (+ optional customer copy)
  let emailedOwnerAt = null;
  let emailedOwnerTo = '';
  let emailedCustomerAt = null;
  let emailedCustomerTo = '';
  const errors = [];

  if (isSmtpConfigured()) {
    if (sendToOwner && OWNER_INVOICE_EMAIL) {
      try {
        await sendInvoicePdfEmail({
          to: OWNER_INVOICE_EMAIL,
          invoice,
          pdfBuffer,
          isOwnerCopy: true,
        });
        emailedOwnerAt = new Date();
        emailedOwnerTo = OWNER_INVOICE_EMAIL;
      } catch (err) {
        errors.push(`owner: ${err.message}`);
        console.warn(`[invoiceService] Failed emailing owner (${invoice.invoice_number}):`, err.message);
      }
    }

    if (
      sendToCustomer &&
      isRealCustomerEmail(invoice.customer_email) &&
      invoice.customer_email.toLowerCase() !== OWNER_INVOICE_EMAIL.toLowerCase()
    ) {
      try {
        await sendInvoicePdfEmail({
          to: invoice.customer_email,
          invoice,
          pdfBuffer,
          isOwnerCopy: false,
        });
        emailedCustomerAt = new Date();
        emailedCustomerTo = invoice.customer_email;
      } catch (err) {
        errors.push(`customer: ${err.message}`);
        console.warn(`[invoiceService] Failed emailing customer (${invoice.invoice_number}):`, err.message);
      }
    }
  } else if (sendToOwner || sendToCustomer) {
    errors.push('SMTP no configurado');
  }

  const upd = await pool.query(
    `UPDATE invoices
        SET emailed_owner_at = COALESCE($2, emailed_owner_at),
            emailed_owner_to = CASE WHEN $3 <> '' THEN $3 ELSE emailed_owner_to END,
            emailed_customer_at = COALESCE($4, emailed_customer_at),
            emailed_customer_to = CASE WHEN $5 <> '' THEN $5 ELSE emailed_customer_to END,
            email_last_error = $6,
            updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [
      invoice.id,
      emailedOwnerAt,
      emailedOwnerTo,
      emailedCustomerAt,
      emailedCustomerTo,
      errors.join(' | ').slice(0, 400),
    ]
  );
  invoice = upd.rows[0] || invoice;

  return {
    invoice,
    created: true,
    email_errors: errors,
  };
}

async function issueInvoiceForTransaction(txId, { sendToCustomer = true } = {}) {
  try {
    const id = Number(txId);
    if (!Number.isInteger(id) || id <= 0) return null;
    await ensureInvoicesSchema();

    const { rows } = await pool.query(
      `SELECT bt.*,
              u.full_name AS user_full_name,
              u.email AS user_email,
              u.username AS user_username,
              o.name AS org_name
         FROM billing_transactions bt
         LEFT JOIN users u ON u.id = bt.user_id
         LEFT JOIN organizations o ON o.id = bt.organization_id
        WHERE bt.id = $1
        LIMIT 1`,
      [id]
    );
    const tx = rows[0];
    if (!tx) return null;

    return await createAndDispatchInvoice({
      billingTransactionId: tx.id,
      userId: tx.user_id,
      organizationId: tx.organization_id,
      customerName: tx.user_full_name || tx.org_name || tx.user_username || 'Cliente Credo',
      customerEmail: tx.user_email || '',
      customerUsername: tx.user_username || '',
      organizationName: tx.org_name || '',
      planSku: tx.plan_sku || 'custom',
      concept: tx.description || PLAN_TITLES[tx.plan_sku] || 'Servicio Credo',
      subtotalCents: Number(tx.amount_cents || 0),
      taxCents: 0,
      totalCents: Number(tx.amount_cents || 0),
      currency: tx.currency || 'USD',
      status: tx.status === 'refunded' ? 'refunded' : 'paid',
      provider: detectProviderFromTx(tx),
      providerReference: tx.paypal_sale_id || tx.paypal_event_id || `TX-${tx.id}`,
      issuedAt: tx.created_at || new Date(),
      sendToOwner: true,
      sendToCustomer,
    });
  } catch (err) {
    console.error('[invoiceService/issueInvoiceForTransaction]', err.message);
    return null;
  }
}

async function markInvoiceRefundedByTransaction(txId) {
  try {
    const id = Number(txId);
    if (!Number.isInteger(id) || id <= 0) return null;
    await ensureInvoicesSchema();
    const { rows } = await pool.query(
      `UPDATE invoices SET status = 'refunded', updated_at = NOW()
        WHERE billing_transaction_id = $1
        RETURNING *`,
      [id]
    );
    const inv = rows[0];
    if (!inv) return null;
    const pdfBuffer = await renderInvoicePdfBuffer(inv);
    const saved = saveInvoiceToSsd(inv, pdfBuffer);
    await pool.query(
      `UPDATE invoices SET ssd_path = $2, ssd_json_path = $3, pdf_size_bytes = $4, pdf_sha256 = $5, pdf_data = $6 WHERE id = $1`,
      [inv.id, saved.ssdPath, saved.ssdJsonPath, saved.pdfSizeBytes, saved.pdfSha256, pdfBuffer]
    );
    return inv;
  } catch (err) {
    console.warn('[invoiceService/markInvoiceRefunded]', err.message);
    return null;
  }
}

async function readInvoicePdf(invoiceId) {
  await ensureInvoicesSchema();
  const { rows } = await pool.query(`SELECT * FROM invoices WHERE id = $1 LIMIT 1`, [Number(invoiceId)]);
  const inv = rows[0];
  if (!inv) return null;

  if (inv.ssd_path && fs.existsSync(inv.ssd_path)) {
    try {
      const buf = fs.readFileSync(inv.ssd_path);
      if (buf.length > 100) return { invoice: inv, pdfBuffer: buf, source: 'ssd' };
    } catch {}
  }

  let buf = inv.pdf_data && Buffer.isBuffer(inv.pdf_data) && inv.pdf_data.length > 100 ? inv.pdf_data : null;
  if (!buf) {
    buf = await renderInvoicePdfBuffer(inv);
  }
  const saved = saveInvoiceToSsd(inv, buf);
  await pool.query(
    `UPDATE invoices SET ssd_path = $2, ssd_json_path = $3, pdf_size_bytes = $4, pdf_sha256 = $5, pdf_data = $6 WHERE id = $1`,
    [inv.id, saved.ssdPath, saved.ssdJsonPath, saved.pdfSizeBytes, saved.pdfSha256, buf]
  );
  inv.ssd_path = saved.ssdPath;
  inv.ssd_json_path = saved.ssdJsonPath;
  return { invoice: inv, pdfBuffer: buf, source: 'healed_to_ssd' };
}

async function resendInvoiceEmail(invoiceId, { target = 'owner', customEmail = '' } = {}) {
  const loaded = await readInvoicePdf(invoiceId);
  if (!loaded) throw new Error('Factura no encontrada.');
  const { invoice, pdfBuffer } = loaded;
  if (!isSmtpConfigured()) {
    throw new Error('El correo institucional (SMTP) no está configurado.');
  }

  let recipient = OWNER_INVOICE_EMAIL;
  let isOwnerCopy = true;
  if (target === 'customer') {
    if (!isRealCustomerEmail(invoice.customer_email)) {
      throw new Error('Esta factura no tiene un correo de cliente válido.');
    }
    recipient = invoice.customer_email;
    isOwnerCopy = false;
  } else if (target === 'custom') {
    const clean = String(customEmail || '').trim().toLowerCase();
    if (!isRealCustomerEmail(clean)) {
      throw new Error('Ingresa un correo electrónico válido.');
    }
    recipient = clean;
    isOwnerCopy = clean === OWNER_INVOICE_EMAIL.toLowerCase();
  }

  await sendInvoicePdfEmail({ to: recipient, invoice, pdfBuffer, isOwnerCopy });

  const now = new Date();
  if (isOwnerCopy) {
    await pool.query(
      `UPDATE invoices SET emailed_owner_at = $2, emailed_owner_to = $3, email_last_error = '', updated_at = NOW() WHERE id = $1`,
      [invoice.id, now, recipient]
    );
  } else {
    await pool.query(
      `UPDATE invoices SET emailed_customer_at = $2, emailed_customer_to = $3, email_last_error = '', updated_at = NOW() WHERE id = $1`,
      [invoice.id, now, recipient]
    );
  }

  return { ok: true, sent_to: recipient, invoice_number: invoice.invoice_number };
}

async function updateInvoiceStatus(invoiceId, nextStatus) {
  await ensureInvoicesSchema();
  if (!['paid', 'refunded', 'void', 'pending'].includes(nextStatus)) {
    throw new Error('Estado inválido.');
  }
  const { rows } = await pool.query(
    `UPDATE invoices SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [Number(invoiceId), nextStatus]
  );
  const inv = rows[0];
  if (!inv) throw new Error('Factura no encontrada.');
  const pdfBuffer = await renderInvoicePdfBuffer(inv);
  const saved = saveInvoiceToSsd(inv, pdfBuffer);
  const { rows: updatedRows } = await pool.query(
    `UPDATE invoices
        SET ssd_path = $2, ssd_json_path = $3, pdf_size_bytes = $4, pdf_sha256 = $5, pdf_data = $6, updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [inv.id, saved.ssdPath, saved.ssdJsonPath, saved.pdfSizeBytes, saved.pdfSha256, pdfBuffer]
  );
  return updatedRows[0] || inv;
}

function getInvoicesStorageHealth() {
  const { dir, isPersistentSsd } = resolveWritableInvoicesDir();
  let pdfCount = 0;
  let jsonCount = 0;
  let totalBytes = 0;

  const walk = (d) => {
    try {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const st = fs.statSync(full);
          totalBytes += st.size;
          if (entry.name.endsWith('.pdf')) pdfCount += 1;
          else if (entry.name.endsWith('.json')) jsonCount += 1;
        }
      }
    } catch {}
  };
  walk(dir);

  return {
    ssd_dir: dir,
    host_ssd_dir: '/srv/credo-invoices',
    ssd_persistent_mounted: isPersistentSsd,
    pdf_files_on_ssd: pdfCount,
    json_files_on_ssd: jsonCount,
    total_bytes_on_ssd: totalBytes,
    owner_email: OWNER_INVOICE_EMAIL,
  };
}

module.exports = {
  OWNER_INVOICE_EMAIL,
  ensureInvoicesSchema,
  renderInvoicePdfBuffer,
  saveInvoiceToSsd,
  createAndDispatchInvoice,
  issueInvoiceForTransaction,
  markInvoiceRefundedByTransaction,
  readInvoicePdf,
  resendInvoiceEmail,
  updateInvoiceStatus,
  getInvoicesStorageHealth,
};
