// Account API on the data server: membership by invite, AI (MCP) connections, export and delete.
import { auth } from '../firebaseConfig';
import { encryptionService } from './encryptionService';

const DB_API = (import.meta.env.VITE_DB_API_URL as string | undefined) || 'http://localhost:3000/api/db';
const API = DB_API.replace(/\/db\/?$/, '/account');

export interface Account { member: boolean; owner: boolean; connected: boolean; mcpUrl: string }
export interface Connection { id: string; name: string; host: string; createdAt: string; lastUsedAt: string | null }
export interface Member { uid: string; email: string; status: 'active' | 'blocked'; createdAt: string }

export class AccountApiError extends Error {
  constructor(public code: string, public status: number) { super(code); }
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new AccountApiError('unauthenticated', 401);
  const res = await fetch(`${API}/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({})) as { error?: string };
  if (!res.ok) throw new AccountApiError(data.error || 'unavailable', res.status);
  return data as T;
}

// The last answer per account, so a returning user does not wait for the check. The server enforces
// membership on every request; this only decides which screen to show first.
const cacheKey = (uid: string) => `MW_ACCOUNT_${uid}`;

export const accountService = {
  cached(uid: string): Account | null {
    try { return JSON.parse(localStorage.getItem(cacheKey(uid)) || 'null'); } catch { return null; }
  },
  async me(uid: string): Promise<Account> {
    const account = await request<Account>('me');
    localStorage.setItem(cacheKey(uid), JSON.stringify(account));
    return account;
  },
  forget: (uid: string) => localStorage.removeItem(cacheKey(uid)),

  join: (code: string) => request<unknown>('join', { code }),
  connectInfo: (id: string) => request<{ name: string; host: string }>('connect/info', { id }),
  approve: (id: string, privacyKey?: string) => request<{ redirect: string }>('connect/approve', { id, privacyKey }),
  deny: (id: string) => request<{ redirect: string }>('connect/deny', { id }),
  connections: async () => (await request<{ connections: Connection[] }>('connections')).connections,
  revoke: (id: string) => request<unknown>('connections/revoke', { id }),
  members: async () => (await request<{ members: Member[] }>('members')).members,
  setMemberStatus: (uid: string, status: Member['status']) => request<unknown>('members/status', { uid, status }),
  createInvite: (note: string) => request<{ code: string; expiresAt: string }>('invites', { note, days: 7 }),
  deleteAccount: () => request<unknown>('delete', { confirm: 'DELETE' }),

  /** Everything stored for this account, decrypted here in the browser with the key on this device */
  async exportData() {
    const { exportedAt, docs } = await request<{ exportedAt: string; docs: { path: string; data: Record<string, unknown> }[] }>('export');
    return {
      exportedAt,
      docs: docs.map(({ path, data }) => {
        if (typeof data.encryptedData !== 'string') return { path, data };
        const plain = encryptionService.decrypt(data.encryptedData);
        if (plain === null) return { path, data };
        const { encryptedData: _cipher, ...rest } = data;
        return { path, data: Array.isArray(plain) || typeof plain !== 'object' ? { ...rest, value: plain } : { ...rest, ...plain } };
      }),
    };
  },
};

const LAST_UID = 'MW_LAST_UID';
/** Another person signed in on this browser: drop the previous person's privacy key and cached data. True = page must reload. */
export function clearPreviousUser(uid: string): boolean {
  const last = localStorage.getItem(LAST_UID);
  if (last === uid) return false;
  const changed = last !== null;
  if (changed) {
    Object.keys(localStorage).filter(k => k !== 'MW_THEME' && !k.startsWith('firebase:')).forEach(k => localStorage.removeItem(k));
    sessionStorage.removeItem('health_activity_view');
  }
  localStorage.setItem(LAST_UID, uid);
  return changed;
}

// The id from /?connect=<id>, kept for this tab so it survives signing in and joining
const CONNECT = 'MW_CONNECT';
export const connectRequest = {
  read(): string | null {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('connect');
    if (id) {
      if (/^[A-Za-z0-9_-]{20,100}$/.test(id)) sessionStorage.setItem(CONNECT, id);
      window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    }
    return sessionStorage.getItem(CONNECT);
  },
  clear: () => sessionStorage.removeItem(CONNECT),
};
