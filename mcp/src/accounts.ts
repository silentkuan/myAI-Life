// Who may use this server, their connected AI apps and their keys. Tables live next to the data tables.
// Tokens, codes and invite codes are stored only as SHA-256 hashes; privacy keys only sealed with DATA_MASTER_KEY.
import pg from 'pg';
import { config } from './config.js';
import { encryptionService } from './encryption.js';
import { parseMasterKey, randomToken, seal, sha256, unseal } from './seal.js';
import type { UserContext } from './userContext.js';

export const ACCOUNT_SCHEMA = `
CREATE TABLE IF NOT EXISTS app_users (
  uid          text PRIMARY KEY,
  email        text NOT NULL DEFAULT '',
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  sealed_key   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invites (
  code_hash    text PRIMARY KEY,
  note         text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  used_by      text,
  used_at      timestamptz
);
CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id    text PRIMARY KEY,
  sealed_info  text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  approved     boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS oauth_requests (
  id_hash        text PRIMARY KEY,
  client_id      text NOT NULL REFERENCES oauth_clients ON DELETE CASCADE,
  redirect_uri   text NOT NULL,
  state          text,
  code_challenge text NOT NULL,
  expires_at     timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS oauth_grants (
  id           text PRIMARY KEY,
  uid          text NOT NULL,
  client_id    text NOT NULL REFERENCES oauth_clients ON DELETE CASCADE,
  client_name  text NOT NULL,
  host         text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS oauth_grants_uid_idx ON oauth_grants (uid);
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash      text PRIMARY KEY,
  grant_id       text NOT NULL REFERENCES oauth_grants ON DELETE CASCADE,
  redirect_uri   text NOT NULL,
  code_challenge text NOT NULL,
  expires_at     timestamptz NOT NULL,
  used_at        timestamptz
);
CREATE TABLE IF NOT EXISTS oauth_tokens (
  token_hash   text PRIMARY KEY,
  grant_id     text NOT NULL REFERENCES oauth_grants ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at   timestamptz NOT NULL,
  rotated_at   timestamptz
);
CREATE INDEX IF NOT EXISTS oauth_tokens_grant_idx ON oauth_tokens (grant_id);
`;

export const multiUserOn = config.MULTI_USER === 'on';
const master = multiUserOn ? parseMasterKey(config.DATA_MASTER_KEY!) : null;

let pool: pg.Pool | null = null;
let ready: Promise<void> | null = null;

export async function accountsDb(): Promise<pg.Pool> {
  if (!config.DATABASE_URL) throw new Error('Accounts need the Postgres database');
  if (!pool) {
    pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 5 });
    pool.on('error', err => console.error('[accounts] idle client error:', err.message));
  }
  if (!ready) {
    ready = pool.query(ACCOUNT_SCHEMA).then(() => undefined);
    ready.catch(() => { ready = null; });
  }
  await ready;
  return pool;
}

/** Runs fn in one database transaction. */
export async function inTransaction<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await (await accountsDb()).connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

export const sealSecret = (label: string, text: string): string => seal(master!, label, text);
export const unsealSecret = (label: string, sealed: string): string => unseal(master!, label, sealed);

// ── Members ────────────────────────────────────────────────────────────────

const ownerUid = config.TARGET_USER_ID;
const staticUids = new Set([ownerUid, ...config.DB_ALLOWED_UIDS.split(',')].map(s => s.trim()).filter(Boolean));

export const ownerContext = (): UserContext => ({ uid: ownerUid, privacyKey: config.MW_PRIVACY_KEY, isOwner: true });
export const isOwnerUid = (uid: string): boolean => uid === ownerUid;

export async function isMember(uid: string): Promise<boolean> {
  if (staticUids.has(uid)) return true;
  if (!multiUserOn) return false;
  const r = await (await accountsDb()).query(`SELECT 1 FROM app_users WHERE uid = $1 AND status = 'active'`, [uid]);
  return r.rowCount! > 0;
}

export async function hasStoredKey(uid: string): Promise<boolean> {
  if (isOwnerUid(uid)) return true;
  const r = await (await accountsDb()).query(`SELECT 1 FROM app_users WHERE uid = $1 AND sealed_key IS NOT NULL`, [uid]);
  return r.rowCount! > 0;
}

/** The full context an AI request runs with, or null when the user may not connect (any more). */
export async function loadUserContext(uid: string): Promise<UserContext | null> {
  if (isOwnerUid(uid)) return ownerContext();
  const r = await (await accountsDb()).query(`SELECT sealed_key FROM app_users WHERE uid = $1 AND status = 'active'`, [uid]);
  const sealed = r.rows[0]?.sealed_key as string | undefined;
  return sealed ? { uid, privacyKey: unsealSecret(`user:${uid}`, sealed), isOwner: false } : null;
}

/** Everyone whose daily jobs should run: the owner plus every active member with a key. */
export async function activeUsers(): Promise<UserContext[]> {
  if (!multiUserOn) return [ownerContext()];
  const r = await (await accountsDb()).query(`SELECT uid FROM app_users WHERE status = 'active' AND sealed_key IS NOT NULL AND uid <> $1 ORDER BY uid`, [ownerUid]);
  const users: UserContext[] = [ownerContext()];
  for (const { uid } of r.rows as { uid: string }[]) {
    try {
      const user = await loadUserContext(uid);
      if (user) users.push(user);
    } catch { console.error('[accounts] a member key could not be opened'); }
  }
  return users;
}

export class AccountError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

export async function createInvite(note: string, days: number): Promise<{ code: string; expiresAt: string }> {
  const code = randomToken(16);
  const r = await (await accountsDb()).query(
    `INSERT INTO invites (code_hash, note, expires_at) VALUES ($1, $2, now() + make_interval(days => $3)) RETURNING expires_at`,
    [sha256(code), note.slice(0, 100), days],
  );
  return { code, expiresAt: r.rows[0].expires_at.toISOString() };
}

export async function joinWithInvite(uid: string, email: string, code: string): Promise<void> {
  await inTransaction(async c => {
    const existing = await c.query(`SELECT status FROM app_users WHERE uid = $1 FOR UPDATE`, [uid]);
    if (existing.rows[0]?.status === 'blocked') throw new AccountError('blocked', 'This account cannot join', 403);
    if (existing.rows[0]) return;
    // One use only: the row is claimed in the same statement that checks it
    const used = await c.query(
      `UPDATE invites SET used_by = $2, used_at = now() WHERE code_hash = $1 AND used_by IS NULL AND expires_at > now()`,
      [sha256(code.trim()), uid],
    );
    if (!used.rowCount) throw new AccountError('invalid-invite', 'This invite code is not valid or was already used');
    await c.query(`INSERT INTO app_users (uid, email) VALUES ($1, $2)`, [uid, email.slice(0, 200)]);
  });
}

export async function listMembers(): Promise<{ uid: string; email: string; status: string; createdAt: string; connected: boolean }[]> {
  const r = await (await accountsDb()).query(
    `SELECT uid, email, status, created_at, sealed_key IS NOT NULL AS connected FROM app_users WHERE uid <> $1 ORDER BY created_at`, [ownerUid]);
  return r.rows.map(u => ({ uid: u.uid, email: u.email, status: u.status, createdAt: u.created_at.toISOString(), connected: u.connected }));
}

export async function setMemberStatus(uid: string, status: 'active' | 'blocked'): Promise<void> {
  if (isOwnerUid(uid)) throw new AccountError('owner', 'The owner cannot be blocked');
  await inTransaction(async c => {
    const r = await c.query(`UPDATE app_users SET status = $2 WHERE uid = $1`, [uid, status]);
    if (!r.rowCount) throw new AccountError('not-found', 'No such member', 404);
    if (status === 'blocked') await c.query(`DELETE FROM oauth_grants WHERE uid = $1`, [uid]);
  });
}

// ── Privacy keys ───────────────────────────────────────────────────────────

export const MIN_KEY_LENGTH = 12;

/** Does this key open the user's existing records? 'none' = nothing encrypted yet. */
async function testKey(uid: string, key: string): Promise<'ok' | 'wrong' | 'none'> {
  const r = await (await accountsDb()).query(
    `SELECT data->>'encryptedData' AS e FROM docs WHERE starts_with(path, $1) AND data ? 'encryptedData' ORDER BY updated_at DESC LIMIT 5`,
    [`users/${uid}/`],
  );
  if (r.rows.length === 0) return 'none';
  return r.rows.some(row => encryptionService.canDecrypt(row.e, key)) ? 'ok' : 'wrong';
}

/** Keeps the key an AI connection needs to read this user's records. */
export async function storePrivacyKey(uid: string, key: string): Promise<void> {
  const test = await testKey(uid, key);
  if (test === 'wrong') throw new AccountError('wrong-key', 'This privacy key does not open your existing records');
  if (key.length < MIN_KEY_LENGTH && test === 'none') throw new AccountError('weak-key', `Use a privacy key of at least ${MIN_KEY_LENGTH} characters`);
  const r = await (await accountsDb()).query(`UPDATE app_users SET sealed_key = $2 WHERE uid = $1 AND status = 'active'`, [uid, sealSecret(`user:${uid}`, key)]);
  if (!r.rowCount) throw new AccountError('not-member', 'Not a member', 403);
}

// ── The user's own data ────────────────────────────────────────────────────

export async function countDocs(uid: string): Promise<number> {
  const r = await (await accountsDb()).query(`SELECT count(*)::int AS n FROM docs WHERE starts_with(path, $1)`, [`users/${uid}/`]);
  return r.rows[0].n;
}

/** Everything stored for the user, as stored (still encrypted: the browser opens it with the user's key). */
export async function exportDocs(uid: string): Promise<{ path: string; data: unknown }[]> {
  const prefix = `users/${uid}/`;
  const r = await (await accountsDb()).query(`SELECT path, data FROM docs WHERE starts_with(path, $1) ORDER BY path`, [prefix]);
  return r.rows.map(d => ({ path: (d.path as string).slice(prefix.length), data: d.data }));
}

export async function deleteAccount(uid: string): Promise<void> {
  if (isOwnerUid(uid)) throw new AccountError('owner', 'The owner account cannot be deleted here');
  await inTransaction(async c => {
    await c.query(`DELETE FROM oauth_grants WHERE uid = $1`, [uid]);
    await c.query(`DELETE FROM docs WHERE starts_with(path, $1)`, [`users/${uid}/`]);
    await c.query(`DELETE FROM deleted_docs WHERE starts_with(path, $1)`, [`users/${uid}/`]);
    // The invite stays used, without naming who used it
    await c.query(`UPDATE invites SET used_by = 'deleted' WHERE used_by = $1`, [uid]);
    await c.query(`DELETE FROM app_users WHERE uid = $1`, [uid]);
  });
}
