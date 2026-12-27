// "Connect your AI": the OAuth 2.1 server MCP clients (Claude, ChatGPT, Cursor, ...) sign in through.
// The SDK's router handles the protocol (metadata, client registration, PKCE); this file keeps the state and
// decides who gets a token. The person approves on the web app, where they are signed in with Firebase.
import type { Response } from 'express';
import type { OAuthServerProvider, AuthorizationParams } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthClientInformationFull, OAuthTokens, OAuthTokenRevocationRequest } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { InvalidClientMetadataError, InvalidGrantError, InvalidTargetError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { randomUUID } from 'crypto';
import { config } from './config.js';
import { AccountError, accountsDb, inTransaction, isMember, hasStoredKey, sealSecret, unsealSecret } from './accounts.js';
import { randomToken, sha256 } from './seal.js';

const REQUEST_MINUTES = 10;
const CODE_SECONDS = 60;
const ACCESS_SECONDS = 3600;
const REFRESH_DAYS = 60;
// A client that lost the answer may repeat a refresh shortly after; later reuse means the token leaked
const REFRESH_GRACE_SECONDS = 60;
export const SCOPE = 'myai-life';

export const resourceUrl = new URL('/mcp', config.PUBLIC_URL);
const redirectHosts = new Set(config.OAUTH_REDIRECT_HOSTS.split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
const redirectSchemes = new Set(config.OAUTH_REDIRECT_SCHEMES.split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Only well-known AI apps, or an app on the person's own computer, may receive a sign-in. */
export function redirectAllowed(uri: string): boolean {
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.username || u.password || u.hash) return false;
  if (u.protocol === 'https:') return redirectHosts.has(u.hostname) && u.port === '';
  if (u.protocol === 'http:') return LOOPBACK.has(u.hostname);
  return redirectSchemes.has(u.protocol.replace(/:$/, ''));
}

export function redirectLabel(uri: string): string {
  const u = new URL(uri);
  if (LOOPBACK.has(u.hostname)) return 'this-computer';
  return u.protocol === 'https:' ? u.hostname : u.protocol.replace(/:$/, '');
}

const cleanName = (name: unknown): string =>
  String(name ?? '').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'AI app';

const hash = sha256;

async function getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
  const r = await (await accountsDb()).query(`SELECT sealed_info FROM oauth_clients WHERE client_id = $1`, [clientId]);
  return r.rows[0] ? JSON.parse(unsealSecret(`client:${clientId}`, r.rows[0].sealed_info)) : undefined;
}

async function registerClient(client: Omit<OAuthClientInformationFull, 'client_id'> & { client_id?: string }): Promise<OAuthClientInformationFull> {
  const uris = client.redirect_uris ?? [];
  if (uris.length === 0 || uris.length > 10 || !uris.every(u => redirectAllowed(String(u)))) {
    throw new InvalidClientMetadataError('redirect_uris must belong to a supported AI app or this computer');
  }
  const clientId = client.client_id ?? randomUUID();
  // Keep only what the flow needs, never whatever else was sent
  const info: OAuthClientInformationFull = {
    client_id: clientId,
    client_id_issued_at: client.client_id_issued_at,
    client_secret: client.client_secret,
    client_secret_expires_at: client.client_secret ? 0 : undefined,
    token_endpoint_auth_method: client.token_endpoint_auth_method,
    redirect_uris: uris,
    client_name: cleanName(client.client_name),
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: SCOPE,
  };
  await (await accountsDb()).query(`INSERT INTO oauth_clients (client_id, sealed_info) VALUES ($1, $2)`,
    [clientId, sealSecret(`client:${clientId}`, JSON.stringify(info))]);
  return info;
}

const checkResource = (resource?: URL): void => {
  if (resource && resource.href.replace(/\/$/, '') !== resourceUrl.href) throw new InvalidTargetError('Unknown resource');
};

async function issueTokens(c: { query: (q: string, v: unknown[]) => Promise<unknown> }, grantId: string): Promise<OAuthTokens> {
  const access = `mwa_${randomToken()}`;
  const refresh = `mwr_${randomToken()}`;
  await c.query(
    `INSERT INTO oauth_tokens (token_hash, grant_id, kind, expires_at) VALUES
       ($1, $3, 'access', now() + make_interval(secs => $4)), ($2, $3, 'refresh', now() + make_interval(days => $5))`,
    [hash(access), hash(refresh), grantId, ACCESS_SECONDS, REFRESH_DAYS],
  );
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE };
}

export const oauthProvider: OAuthServerProvider = {
  clientsStore: { getClient, registerClient },

  // Step 1: remember what the AI app asked for and send the person to the web app to decide
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    checkResource(params.resource);
    const id = randomToken();
    await (await accountsDb()).query(
      `INSERT INTO oauth_requests (id_hash, client_id, redirect_uri, state, code_challenge, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() + make_interval(mins => $6))`,
      [hash(id), client.client_id, params.redirectUri, params.state ?? null, params.codeChallenge, REQUEST_MINUTES],
    );
    res.redirect(302, `${config.WEB_URL.replace(/\/$/, '')}/?connect=${id}`);
  },

  async challengeForAuthorizationCode(client, code): Promise<string> {
    const r = await (await accountsDb()).query(
      `SELECT o.code_challenge FROM oauth_codes o JOIN oauth_grants g ON g.id = o.grant_id WHERE o.code_hash = $1 AND g.client_id = $2`,
      [hash(code), client.client_id]);
    if (!r.rows[0]) throw new InvalidGrantError('Invalid authorization code');
    return r.rows[0].code_challenge;
  },

  async exchangeAuthorizationCode(client, code, _verifier, redirectUri, resource): Promise<OAuthTokens> {
    checkResource(resource);
    const result = await inTransaction(async c => {
      const r = await c.query(
        `SELECT o.*, o.expires_at > now() AS fresh, g.uid FROM oauth_codes o JOIN oauth_grants g ON g.id = o.grant_id
         WHERE o.code_hash = $1 AND g.client_id = $2 FOR UPDATE OF o`, [hash(code), client.client_id]);
      const row = r.rows[0];
      if (!row) return null;
      // A code used twice was intercepted: drop the whole connection (committed, not rolled back)
      if (row.used_at) { await c.query(`DELETE FROM oauth_grants WHERE id = $1`, [row.grant_id]); return null; }
      if (!row.fresh || (redirectUri !== undefined && redirectUri !== row.redirect_uri)) return null;
      await c.query(`UPDATE oauth_codes SET used_at = now() WHERE code_hash = $1`, [hash(code)]);
      return { uid: row.uid as string, tokens: await issueTokens(c, row.grant_id) };
    });
    if (!result || !await isMember(result.uid)) throw new InvalidGrantError('Invalid authorization code');
    return result.tokens;
  },

  async exchangeRefreshToken(client, refreshToken, _scopes, resource): Promise<OAuthTokens> {
    checkResource(resource);
    const result = await inTransaction(async c => {
      const r = await c.query(
        `SELECT t.grant_id, t.rotated_at, t.expires_at > now() AS fresh,
                t.rotated_at < now() - make_interval(secs => $3) AS reused, g.uid
         FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
         WHERE t.token_hash = $1 AND t.kind = 'refresh' AND g.client_id = $2 FOR UPDATE OF t`,
        [hash(refreshToken), client.client_id, REFRESH_GRACE_SECONDS]);
      const row = r.rows[0];
      if (!row || !row.fresh) return null;
      if (row.reused) {
        await c.query(`DELETE FROM oauth_grants WHERE id = $1`, [row.grant_id]);
        console.warn('[oauth] an old refresh token was reused — connection removed');
        return null;
      }
      await c.query(`UPDATE oauth_tokens SET rotated_at = COALESCE(rotated_at, now()) WHERE token_hash = $1`, [hash(refreshToken)]);
      return { uid: row.uid as string, tokens: await issueTokens(c, row.grant_id) };
    });
    if (!result || !await isMember(result.uid)) throw new InvalidGrantError('Invalid refresh token');
    return result.tokens;
  },

  async verifyAccessToken(token): Promise<AuthInfo> {
    const r = await (await accountsDb()).query(
      `SELECT g.id, g.uid, g.client_id, g.last_used_at, extract(epoch FROM t.expires_at)::bigint AS exp
       FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id
       WHERE t.token_hash = $1 AND t.kind = 'access' AND t.expires_at > now()`, [hash(token)]);
    const row = r.rows[0];
    if (!row) throw new InvalidTokenError('Invalid or expired token');
    if (!row.last_used_at || Date.now() - row.last_used_at.getTime() > 60_000) {
      await (await accountsDb()).query(`UPDATE oauth_grants SET last_used_at = now() WHERE id = $1`, [row.id]);
    }
    return { token, clientId: row.client_id, scopes: [SCOPE], expiresAt: Number(row.exp), resource: resourceUrl, extra: { uid: row.uid } };
  },

  async revokeToken(client, request: OAuthTokenRevocationRequest): Promise<void> {
    await (await accountsDb()).query(
      `DELETE FROM oauth_grants g USING oauth_tokens t WHERE t.grant_id = g.id AND t.token_hash = $1 AND g.client_id = $2`,
      [hash(request.token), client.client_id]);
  },
};

// ── The approval page (called by the web app with the person's login) ──────

interface PendingRequest { clientId: string; name: string; host: string; redirectUri: string; state: string | null; codeChallenge: string }

export async function pendingRequest(id: string): Promise<PendingRequest> {
  const r = await (await accountsDb()).query(`SELECT * FROM oauth_requests WHERE id_hash = $1 AND expires_at > now()`, [hash(id)]);
  const row = r.rows[0];
  const client = row && await getClient(row.client_id);
  if (!client) throw new AccountError('expired', 'This request has expired. Start again from your AI app.', 404);
  return {
    clientId: row.client_id, name: cleanName(client.client_name), host: redirectLabel(row.redirect_uri),
    redirectUri: row.redirect_uri, state: row.state, codeChallenge: row.code_challenge,
  };
}

const back = (p: PendingRequest, extra: Record<string, string>): string => {
  const u = new URL(p.redirectUri);
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  if (p.state) u.searchParams.set('state', p.state);
  return u.href;
};

/** Step 2: the person said yes. Returns where to send the browser. */
export async function approveRequest(id: string, uid: string): Promise<string> {
  if (!await isMember(uid) || !await hasStoredKey(uid)) throw new AccountError('not-ready', 'Set up your account first', 403);
  const p = await pendingRequest(id);
  const code = randomToken();
  await inTransaction(async c => {
    // Each request can be answered once
    const gone = await c.query(`DELETE FROM oauth_requests WHERE id_hash = $1`, [hash(id)]);
    if (!gone.rowCount) throw new AccountError('expired', 'This request was already answered.', 409);
    const grantId = randomUUID();
    await c.query(`UPDATE oauth_clients SET approved = true WHERE client_id = $1`, [p.clientId]);
    await c.query(`INSERT INTO oauth_grants (id, uid, client_id, client_name, host) VALUES ($1, $2, $3, $4, $5)`,
      [grantId, uid, p.clientId, p.name, p.host]);
    await c.query(`INSERT INTO oauth_codes (code_hash, grant_id, redirect_uri, code_challenge, expires_at)
                   VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
      [hash(code), grantId, p.redirectUri, p.codeChallenge, CODE_SECONDS]);
  });
  return back(p, { code });
}

export async function denyRequest(id: string): Promise<string> {
  const p = await pendingRequest(id);
  await (await accountsDb()).query(`DELETE FROM oauth_requests WHERE id_hash = $1`, [hash(id)]);
  return back(p, { error: 'access_denied' });
}

export async function listConnections(uid: string): Promise<{ id: string; name: string; host: string; createdAt: string; lastUsedAt: string | null }[]> {
  const r = await (await accountsDb()).query(
    `SELECT g.* FROM oauth_grants g WHERE uid = $1 AND EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id AND t.expires_at > now()) ORDER BY created_at DESC`, [uid]);
  return r.rows.map(g => ({ id: g.id, name: g.client_name, host: g.host, createdAt: g.created_at.toISOString(), lastUsedAt: g.last_used_at?.toISOString() ?? null }));
}

export async function revokeConnection(uid: string, id: string): Promise<void> {
  const db = await accountsDb();
  await db.query(`DELETE FROM oauth_grants WHERE id = $1 AND uid = $2`, [id, uid]);
  await dropUnusedKeys(db);
}

/** The server holds a privacy key only while an AI is connected (the owner's comes from the environment, not from here). */
const dropUnusedKeys = (db: Awaited<ReturnType<typeof accountsDb>>) =>
  db.query(`UPDATE app_users u SET sealed_key = NULL WHERE sealed_key IS NOT NULL AND NOT EXISTS (SELECT 1 FROM oauth_grants g WHERE g.uid = u.uid)`);

/** Hourly: drop what has expired, and app registrations nobody approved. */
export async function cleanUpOAuth(): Promise<void> {
  const db = await accountsDb();
  await db.query(`DELETE FROM oauth_requests WHERE expires_at < now()`);
  await db.query(`DELETE FROM oauth_codes WHERE expires_at < now() - interval '1 day'`);
  await db.query(`DELETE FROM oauth_tokens WHERE expires_at < now()`);
  await db.query(`DELETE FROM oauth_grants g WHERE created_at < now() - interval '1 day' AND NOT EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id)`);
  await dropUnusedKeys(db);
  await db.query(`DELETE FROM oauth_clients WHERE NOT approved AND created_at < now() - interval '1 day'`);
}
