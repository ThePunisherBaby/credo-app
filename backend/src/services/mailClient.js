const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { getSmtpConfig } = require('./mailer');

const IMAP_HOST = (process.env.IMAP_HOST || 'imap.hostinger.com').trim();
const IMAP_PORT = Number(process.env.IMAP_PORT || 993) || 993;

const FOLDER_LIST = [
  { key: 'inbox', path: 'INBOX', label: 'Recibidos' },
  { key: 'sent', path: 'INBOX.Sent', label: 'Enviados' },
  { key: 'drafts', path: 'INBOX.Drafts', label: 'Borradores' },
  { key: 'junk', path: 'INBOX.Junk', label: 'Spam' },
  { key: 'trash', path: 'INBOX.Trash', label: 'Papelera' },
];

const FOLDER_MAP = Object.fromEntries(FOLDER_LIST.map((f) => [f.key, f]));

function resolveFolder(key) {
  const clean = String(key || 'inbox').trim().toLowerCase();
  return FOLDER_MAP[clean] || FOLDER_MAP.inbox;
}

function normalizeAddressList(list) {
  const arr = Array.isArray(list) ? list : list?.value || [];
  return arr
    .map((a) => ({
      name: String(a?.name || '').trim(),
      address: String(a?.address || '').trim(),
    }))
    .filter((a) => a.address || a.name);
}

async function withImapClient(fn) {
  const cfg = getSmtpConfig();
  if (!cfg.enabled || !cfg.user || !cfg.pass) {
    const err = new Error('Configura primero el correo institucional y su contraseña SMTP/IMAP en Ajustes.');
    err.status = 400;
    throw err;
  }

  const client = new ImapFlow({
    host: IMAP_HOST,
    port: IMAP_PORT,
    secure: true,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    logger: false,
    connectionTimeout: 12000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });

  await client.connect();
  try {
    return await fn(client, cfg);
  } finally {
    await client.logout().catch(() => {
      try { client.close(); } catch {}
    });
  }
}

async function listFolders() {
  return withImapClient(async (client, cfg) => {
    const folders = [];
    for (const f of FOLDER_LIST) {
      try {
        const st = await client.status(f.path, { messages: true, unseen: true });
        folders.push({
          key: f.key,
          path: f.path,
          label: f.label,
          messages: Number(st?.messages || 0),
          unseen: Number(st?.unseen || 0),
        });
      } catch {
        folders.push({
          key: f.key,
          path: f.path,
          label: f.label,
          messages: 0,
          unseen: 0,
        });
      }
    }
    return {
      account: cfg.user,
      configured: true,
      folders,
    };
  });
}

async function listMessages({ folder = 'inbox', page = 1, limit = 30, search = '' } = {}) {
  const target = resolveFolder(folder);
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 30));
  const cleanSearch = String(search || '').trim();

  return withImapClient(async (client) => {
    const lock = await client.getMailboxLock(target.path);
    try {
      const mailboxInfo = client.mailbox || {};
      const existsCount = Number(mailboxInfo.exists || 0);
      if (existsCount === 0) {
        return {
          folder: target.key,
          mailbox: target.path,
          total: 0,
          unseen: 0,
          page: safePage,
          limit: safeLimit,
          messages: [],
        };
      }

      const query = cleanSearch
        ? {
            or: [
              { subject: cleanSearch },
              { from: cleanSearch },
              { to: cleanSearch },
              { body: cleanSearch },
            ],
          }
        : { all: true };

      const matchedUids = await client.search(query, { uid: true });
      const sortedDesc = Array.isArray(matchedUids) ? [...matchedUids].sort((a, b) => b - a) : [];
      const start = (safePage - 1) * safeLimit;
      const pageUids = sortedDesc.slice(start, start + safeLimit);

      let unseenCount = 0;
      try {
        const st = await client.status(target.path, { unseen: true });
        unseenCount = Number(st?.unseen || 0);
      } catch {}

      if (pageUids.length === 0) {
        return {
          folder: target.key,
          mailbox: target.path,
          total: sortedDesc.length,
          unseen: unseenCount,
          page: safePage,
          limit: safeLimit,
          messages: [],
        };
      }

      const items = [];
      for await (const msg of client.fetch(pageUids, {
        uid: true,
        envelope: true,
        flags: true,
        internalDate: true,
        size: true,
      }, { uid: true })) {
        const env = msg.envelope || {};
        const flags = msg.flags instanceof Set ? msg.flags : new Set(msg.flags || []);
        const fromArr = normalizeAddressList(env.from);
        const toArr = normalizeAddressList(env.to);
        items.push({
          uid: msg.uid,
          subject: String(env.subject || '(Sin asunto)'),
          from: fromArr[0] || { name: '', address: '' },
          to: toArr,
          date: (env.date || msg.internalDate || new Date()).toISOString(),
          seen: flags.has('\\Seen'),
          flagged: flags.has('\\Flagged'),
          size: Number(msg.size || 0),
          message_id: String(env.messageId || ''),
        });
      }

      items.sort((a, b) => b.uid - a.uid);

      return {
        folder: target.key,
        mailbox: target.path,
        total: sortedDesc.length,
        unseen: unseenCount,
        page: safePage,
        limit: safeLimit,
        messages: items,
      };
    } finally {
      lock.release();
    }
  });
}

async function getMessage({ folder = 'inbox', uid }) {
  const numUid = Number(uid);
  if (!Number.isInteger(numUid) || numUid <= 0) {
    const err = new Error('UID de mensaje inválido.');
    err.status = 400;
    throw err;
  }
  const target = resolveFolder(folder);

  return withImapClient(async (client) => {
    const lock = await client.getMailboxLock(target.path);
    try {
      let rawMsg = null;
      for await (const m of client.fetch(numUid, { uid: true, source: true, flags: true }, { uid: true })) {
        rawMsg = m;
        break;
      }
      if (!rawMsg || !rawMsg.source) {
        const err = new Error('Mensaje no encontrado.');
        err.status = 404;
        throw err;
      }

      const flags = rawMsg.flags instanceof Set ? rawMsg.flags : new Set(rawMsg.flags || []);
      if (!flags.has('\\Seen')) {
        await client.messageFlagsAdd(numUid, ['\\Seen'], { uid: true }).catch(() => {});
      }

      const parsed = await simpleParser(rawMsg.source);
      const fromArr = normalizeAddressList(parsed.from);
      const toArr = normalizeAddressList(parsed.to);
      const ccArr = normalizeAddressList(parsed.cc);
      const replyArr = normalizeAddressList(parsed.replyTo);

      let refs = '';
      if (Array.isArray(parsed.references)) refs = parsed.references.join(' ');
      else if (typeof parsed.references === 'string') refs = parsed.references;

      return {
        uid: numUid,
        folder: target.key,
        subject: String(parsed.subject || '(Sin asunto)'),
        from: fromArr[0] || { name: '', address: '' },
        to: toArr,
        cc: ccArr,
        reply_to: replyArr[0] || null,
        date: (parsed.date || new Date()).toISOString(),
        message_id: String(parsed.messageId || ''),
        references: refs.trim(),
        seen: true,
        flagged: flags.has('\\Flagged'),
        html: typeof parsed.html === 'string' ? parsed.html : '',
        text: String(parsed.text || ''),
        attachments: (parsed.attachments || []).map((att) => ({
          filename: String(att.filename || 'adjunto'),
          content_type: String(att.contentType || 'application/octet-stream'),
          size: Number(att.size || 0),
        })),
      };
    } finally {
      lock.release();
    }
  });
}

async function setMessageFlags({ folder = 'inbox', uid, seen, flagged }) {
  const numUid = Number(uid);
  if (!Number.isInteger(numUid) || numUid <= 0) {
    const err = new Error('UID de mensaje inválido.');
    err.status = 400;
    throw err;
  }
  const target = resolveFolder(folder);

  return withImapClient(async (client) => {
    const lock = await client.getMailboxLock(target.path);
    try {
      if (typeof seen === 'boolean') {
        if (seen) await client.messageFlagsAdd(numUid, ['\\Seen'], { uid: true });
        else await client.messageFlagsRemove(numUid, ['\\Seen'], { uid: true });
      }
      if (typeof flagged === 'boolean') {
        if (flagged) await client.messageFlagsAdd(numUid, ['\\Flagged'], { uid: true });
        else await client.messageFlagsRemove(numUid, ['\\Flagged'], { uid: true });
      }
      return { ok: true, uid: numUid, folder: target.key, seen, flagged };
    } finally {
      lock.release();
    }
  });
}

async function deleteMessage({ folder = 'inbox', uid, permanent = false }) {
  const numUid = Number(uid);
  if (!Number.isInteger(numUid) || numUid <= 0) {
    const err = new Error('UID de mensaje inválido.');
    err.status = 400;
    throw err;
  }
  const target = resolveFolder(folder);

  return withImapClient(async (client) => {
    const lock = await client.getMailboxLock(target.path);
    try {
      if (target.key !== 'trash' && !permanent) {
        await client.messageMove(numUid, FOLDER_MAP.trash.path, { uid: true });
        return { ok: true, uid: numUid, action: 'moved_to_trash' };
      }
      await client.messageDelete(numUid, { uid: true });
      return { ok: true, uid: numUid, action: 'deleted_permanently' };
    } finally {
      lock.release();
    }
  });
}

async function appendToSent(rawMimeBuffer) {
  if (!rawMimeBuffer) return false;
  try {
    return await withImapClient(async (client) => {
      await client.append(FOLDER_MAP.sent.path, rawMimeBuffer, ['\\Seen'], new Date());
      return true;
    });
  } catch (err) {
    console.warn('[mailClient/appendToSent]', err.message);
    return false;
  }
}

module.exports = {
  FOLDER_MAP,
  FOLDER_LIST,
  resolveFolder,
  listFolders,
  listMessages,
  getMessage,
  setMessageFlags,
  deleteMessage,
  appendToSent,
};
