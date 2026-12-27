import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from './config.js';
import { createPgStore, type DocStore } from './pgStore.js';
import { guardStore } from './guardedStore.js';
import { countDocs } from './accounts.js';

// Firebase is only used to check web logins, which needs no service account: ID tokens are verified with
// Google's public certificates. The old Firestore backends are the only users of a private key.
if (getApps().length === 0) {
  initializeApp({
    projectId: config.FIREBASE_PROJECT_ID,
    ...(config.DB_BACKEND !== 'postgres' ? {
      credential: cert({
        projectId: config.FIREBASE_PROJECT_ID,
        clientEmail: config.FIREBASE_CLIENT_EMAIL,
        privateKey: config.FIREBASE_PRIVATE_KEY,
      }),
    } : {}),
  });
}

// User data store: local Postgres, or Firestore (same API).
function createStore(): DocStore {
  const firestore = () => {
    const fs = getFirestore();
    fs.settings({ ignoreUndefinedProperties: true });
    return fs as unknown as DocStore;
  };
  if (config.DB_BACKEND === 'postgres') return createPgStore(config.DATABASE_URL!);
  // For moving from Firestore: writes go to Postgres, Firestore data stays readable
  if (config.DB_BACKEND === 'hybrid') return createPgStore(config.DATABASE_URL!, { fallback: firestore(), newRecordsSince: config.DB_NEW_RECORDS_SINCE });
  return firestore();
}

// Every access is checked against the current user (see guardedStore.ts)
const db = guardStore(createStore(), countDocs);
console.log(`[db] backend: ${config.DB_BACKEND}`);
export { db };
