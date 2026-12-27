'use strict';

const crypto = require('crypto');

// Verifies Firebase Auth ID tokens against Google's public signing certificates,
// so only signed-in app users can call the API. No service account is needed.

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID;
if (!PROJECT_ID) throw new Error('Set FIREBASE_PROJECT_ID');
const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_S = 60;

let certs = {};       // kid -> PEM certificate
let certsExpireAt = 0;
let certsLoading = null;

async function loadCerts() {
  if (Date.now() < certsExpireAt) return certs;
  if (!certsLoading) {
    certsLoading = (async () => {
      const res = await globalThis.fetch(CERTS_URL, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`cert fetch failed: HTTP ${res.status}`);
      const maxAge = Number((res.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1]) || 3600;
      certs = await res.json();
      certsExpireAt = Date.now() + maxAge * 1000;
      return certs;
    })().finally(() => { certsLoading = null; });
  }
  return certsLoading;
}

function decodePart(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

async function verifyIdToken(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('unexpected token header');

  let pem = (await loadCerts())[header.kid];
  if (!pem) {
    // Google rotates keys; refetch once before rejecting an unknown key id
    certsExpireAt = 0;
    pem = (await loadCerts())[header.kid];
  }
  if (!pem) throw new Error('unknown signing key');

  const signed = crypto.createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`);
  if (!signed.verify(pem, parts[2], 'base64url')) throw new Error('bad signature');

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== PROJECT_ID) throw new Error('wrong audience');
  if (payload.iss !== `https://securetoken.google.com/${PROJECT_ID}`) throw new Error('wrong issuer');
  if (!(payload.exp > now - CLOCK_SKEW_S)) throw new Error('token expired');
  if (!(payload.iat <= now + CLOCK_SKEW_S)) throw new Error('token issued in the future');
  if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('missing subject');
  return payload;
}

// Express middleware: 401 unless the request carries a valid ID token
async function requireAuth(req, res, next) {
  const match = (req.headers.authorization || '').match(/^Bearer (.+)$/);
  if (!match) return res.status(401).json({ error: 'Sign in required' });
  try {
    const payload = await verifyIdToken(match[1]);
    req.uid = payload.sub;
    return next();
  } catch (err) {
    console.warn('[auth] rejected:', err.message);
    return res.status(401).json({ error: 'Sign in required' });
  }
}

module.exports = { requireAuth, verifyIdToken };
