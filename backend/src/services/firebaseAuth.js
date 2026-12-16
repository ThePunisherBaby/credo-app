const jwt = require('jsonwebtoken');

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const DEFAULT_FIREBASE_CONFIG = Object.freeze({
  apiKey: process.env.FIREBASE_API_KEY || 'AIzaSyBxY2tZK8mo-N6e-A3W2x1EhyDW9Z6f138',
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || 'credoapp-fe8cb.firebaseapp.com',
  projectId: process.env.FIREBASE_PROJECT_ID || 'credoapp-fe8cb',
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || 'credoapp-fe8cb.firebasestorage.app',
  messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '912728442825',
  appId: process.env.FIREBASE_APP_ID || '1:912728442825:web:d883dd293b69e73bc68a18',
});

let certsCache = {
  keys: null,
  expiresAt: 0,
};
let pendingCertFetch = null;

function getFirebasePublicConfig() {
  const cfg = {
    apiKey: String(DEFAULT_FIREBASE_CONFIG.apiKey || '').trim(),
    authDomain: String(DEFAULT_FIREBASE_CONFIG.authDomain || '').trim(),
    projectId: String(DEFAULT_FIREBASE_CONFIG.projectId || '').trim(),
    storageBucket: String(DEFAULT_FIREBASE_CONFIG.storageBucket || '').trim(),
    messagingSenderId: String(DEFAULT_FIREBASE_CONFIG.messagingSenderId || '').trim(),
    appId: String(DEFAULT_FIREBASE_CONFIG.appId || '').trim(),
  };
  return {
    enabled: Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId),
    ...cfg,
  };
}

function parseMaxAgeSeconds(cacheControlHeader) {
  const m = String(cacheControlHeader || '').match(/max-age=(\d+)/i);
  const sec = m ? Number(m[1]) : 3600;
  if (!Number.isFinite(sec) || sec < 60) return 300;
  return Math.min(sec, 86400);
}

async function getGooglePublicCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && certsCache.keys && now < certsCache.expiresAt) {
    return certsCache.keys;
  }
  if (pendingCertFetch) {
    return pendingCertFetch;
  }

  pendingCertFetch = (async () => {
    try {
      const resp = await fetch(GOOGLE_CERTS_URL, {
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} obteniendo certificados de Google`);
      }
      const keys = await resp.json();
      if (!keys || typeof keys !== 'object') {
        throw new Error('Formato inválido de certificados públicos de Google');
      }
      const ttlSec = parseMaxAgeSeconds(resp.headers.get('cache-control'));
      certsCache = {
        keys,
        expiresAt: Date.now() + ttlSec * 1000,
      };
      return keys;
    } finally {
      pendingCertFetch = null;
    }
  })();

  return pendingCertFetch;
}

async function verifyFirebaseIdToken(idToken) {
  const rawToken = String(idToken || '').trim();
  if (!rawToken || rawToken.length > 8192) {
    throw new Error('Token de Google vacío o inválido.');
  }

  const decodedComplete = jwt.decode(rawToken, { complete: true });
  if (!decodedComplete || !decodedComplete.header || typeof decodedComplete.header !== 'object') {
    throw new Error('Encabezado JWT inválido.');
  }

  const { alg, kid } = decodedComplete.header;
  if (alg !== 'RS256' || !kid || typeof kid !== 'string') {
    throw new Error('Algoritmo o clave de firma no compatible.');
  }

  let certs = await getGooglePublicCerts(false);
  let certPem = certs[kid];
  if (!certPem) {
    certs = await getGooglePublicCerts(true);
    certPem = certs[kid];
  }
  if (!certPem || typeof certPem !== 'string') {
    throw new Error('Certificado público de firma no encontrado.');
  }

  const { projectId } = getFirebasePublicConfig();
  if (!projectId) {
    throw new Error('Proyecto de Firebase no configurado.');
  }

  const decoded = jwt.verify(rawToken, certPem, {
    algorithms: ['RS256'],
    audience: projectId,
    issuer: `https://securetoken.google.com/${projectId}`,
  });

  if (!decoded || typeof decoded !== 'object') {
    throw new Error('Payload de autenticación vacío.');
  }

  const sub = String(decoded.sub || '').trim();
  if (!sub || sub.length > 128) {
    throw new Error('Identificador de usuario (sub) inválido.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof decoded.auth_time === 'number' && decoded.auth_time > nowSec + 300) {
    throw new Error('Marca de tiempo de autenticación futura.');
  }

  const email = String(decoded.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('La cuenta de Google no devolvió un correo válido.');
  }
  if (decoded.email_verified !== true) {
    throw new Error('El correo de Google debe estar verificado.');
  }

  const signInProvider =
    (decoded.firebase && typeof decoded.firebase === 'object' && decoded.firebase.sign_in_provider) ||
    'google.com';

  return {
    uid: sub,
    email,
    name: String(decoded.name || '').trim(),
    picture: String(decoded.picture || '').trim(),
    emailVerified: true,
    signInProvider: String(signInProvider),
  };
}

module.exports = {
  getFirebasePublicConfig,
  verifyFirebaseIdToken,
};
