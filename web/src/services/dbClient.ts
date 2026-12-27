// Data access for the app: talks to the myAI-Life data API on our own server (PostgreSQL) instead of Firestore.
// It offers the same small set of functions the app used from 'firebase/firestore' (collection, doc, getDoc,
// getDocs, query + limit, setDoc, deleteDoc, writeBatch, onSnapshot), so the services keep their shape.
// Login is still Firebase Auth: every request carries the user's Firebase ID token.
// Encryption is unchanged — payloads are encrypted in the browser before they are sent.
import { auth } from '../firebaseConfig';

const API = (import.meta.env.VITE_DB_API_URL as string | undefined) || 'http://localhost:3000/api/db';

export type DocumentData = Record<string, unknown>;
export type Unsubscribe = () => void;

interface Db { readonly kind: 'myai-life-db' }
export const db: Db = { kind: 'myai-life-db' };

export interface CollectionReference { readonly type: 'collection'; readonly path: string; readonly id: string }
export interface DocumentReference { readonly type: 'document'; readonly path: string; readonly id: string }
export interface Query { readonly type: 'query'; readonly path: string; readonly limit?: number }
interface LimitConstraint { readonly type: 'limit'; readonly n: number }

export interface DocumentSnapshot {
  readonly id: string;
  exists(): boolean;
  data(): DocumentData | undefined;
}
export interface QueryDocumentSnapshot {
  readonly id: string;
  data(): DocumentData;
}
export interface QuerySnapshot {
  readonly docs: QueryDocumentSnapshot[];
  readonly empty: boolean;
  readonly size: number;
}

/** Error with a Firestore-style code ('permission-denied', 'unauthenticated', ...) so existing checks keep working. */
export class DbError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

const join = (parts: string[]) => parts.flatMap(p => p.split('/')).filter(Boolean).join('/');
const lastSegment = (path: string) => path.split('/').pop() ?? '';
const parentPath = (path: string) => path.split('/').slice(0, -1).join('/');

export function collection(_db: Db, ...pathParts: string[]): CollectionReference {
  const path = join(pathParts);
  return { type: 'collection', path, id: lastSegment(path) };
}

export function doc(_db: Db, ...pathParts: string[]): DocumentReference {
  const path = join(pathParts);
  return { type: 'document', path, id: lastSegment(path) };
}

export const limit = (n: number): LimitConstraint => ({ type: 'limit', n });

export function query(ref: CollectionReference, ...constraints: LimitConstraint[]): Query {
  const l = constraints.find(c => c.type === 'limit');
  return { type: 'query', path: ref.path, limit: l?.n };
}

async function token(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new DbError('unauthenticated', 'Not signed in');
  return user.getIdToken();
}

export async function call<T>(endpoint: string, body: unknown): Promise<T> {
  const res = await fetch(`${API}/${endpoint}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const info = await res.json().catch(() => ({})) as { error?: string; message?: string };
    const code = info.error || (res.status === 401 ? 'unauthenticated' : res.status === 403 ? 'permission-denied' : 'unavailable');
    throw new DbError(code, info.message || `Data API ${endpoint} failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

const docSnapshot = (id: string, data: DocumentData | null): DocumentSnapshot => ({
  id, exists: () => data !== null, data: () => data ?? undefined,
});

export async function getDoc(ref: DocumentReference): Promise<DocumentSnapshot> {
  const r = await call<{ exists: boolean; data: DocumentData | null }>('get', { path: ref.path });
  return docSnapshot(ref.id, r.exists ? r.data : null);
}

export async function getDocs(ref: CollectionReference | Query): Promise<QuerySnapshot> {
  const r = await call<{ docs: { id: string; data: DocumentData }[] }>('list', {
    path: ref.path, ...(ref.type === 'query' && ref.limit ? { limit: ref.limit } : {}),
  });
  const docs = r.docs.map(d => ({ id: d.id, data: () => d.data }));
  return { docs, empty: docs.length === 0, size: docs.length };
}

type Write = { type: 'set'; path: string; data: DocumentData } | { type: 'delete'; path: string };

// Same as Firestore: undefined fields are not allowed, drop them rather than fail
const clean = (data: object): DocumentData => JSON.parse(JSON.stringify(data));

async function commit(writes: Write[]): Promise<void> {
  if (writes.length === 0) return;
  await call('commit', { writes });
  // Refresh this tab's listeners straight away (the server stream also tells other tabs and devices)
  notifyChanged(writes.map(w => w.path));
}

export const setDoc = (ref: DocumentReference, data: object): Promise<void> =>
  commit([{ type: 'set', path: ref.path, data: clean(data) }]);

export const deleteDoc = (ref: DocumentReference): Promise<void> =>
  commit([{ type: 'delete', path: ref.path }]);

export interface WriteBatch {
  set(ref: DocumentReference, data: object): WriteBatch;
  delete(ref: DocumentReference): WriteBatch;
  commit(): Promise<void>;
}

/** All writes are applied together or not at all. */
export function writeBatch(_db: Db): WriteBatch {
  const writes: Write[] = [];
  const batch: WriteBatch = {
    set: (ref, data) => { writes.push({ type: 'set', path: ref.path, data: clean(data) }); return batch; },
    delete: (ref) => { writes.push({ type: 'delete', path: ref.path }); return batch; },
    commit: () => commit(writes),
  };
  return batch;
}

// ---- Live updates ----
// One server-sent-events stream per tab carries the paths of every changed document of this user.
// A listener re-reads its document or collection when a path it covers changes.

interface Listener {
  ref: DocumentReference | CollectionReference;
  refresh: () => void;
}

const listeners = new Set<Listener>();
let stream: AbortController | null = null;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = 1000;
let connectedBefore = false;

const covers = (l: Listener, path: string) =>
  l.ref.type === 'document' ? l.ref.path === path : parentPath(path) === l.ref.path;

function notifyChanged(paths: string[]): void {
  listeners.forEach(l => { if (paths.some(p => covers(l, p))) l.refresh(); });
}

async function openStream(): Promise<void> {
  if (stream || listeners.size === 0) return;
  const controller = new AbortController();
  stream = controller;
  try {
    const res = await fetch(`${API}/events`, {
      headers: { Authorization: `Bearer ${await token()}` },
      signal: controller.signal,
    });
    if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
    // Reconnected: anything may have changed while we were away (on the first connect the listeners just loaded)
    retryDelay = 1000;
    if (connectedBefore) listeners.forEach(l => l.refresh());
    connectedBefore = true;
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) >= 0) {
        const event = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const data = event.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('');
        if (!data) continue;
        try {
          const { paths } = JSON.parse(data) as { paths: string[] };
          notifyChanged(paths);
        } catch { /* ignore malformed event */ }
      }
    }
  } catch {
    // network drop, server restart or token problem — retried below
  } finally {
    if (stream === controller) stream = null;
  }
  if (!controller.signal.aborted && listeners.size > 0) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { void openStream(); }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30_000);
  }
}

function closeStreamIfIdle(): void {
  if (listeners.size > 0) return;
  clearTimeout(retryTimer);
  stream?.abort();
  stream = null;
}

// Signing out (or switching user) must not keep the old user's stream open
auth.onAuthStateChanged(() => {
  clearTimeout(retryTimer);
  stream?.abort();
  stream = null;
  if (listeners.size > 0 && auth.currentUser) void openStream();
});

export function onSnapshot(ref: DocumentReference, next: (snap: DocumentSnapshot) => void, onError?: (e: Error) => void): Unsubscribe;
export function onSnapshot(ref: CollectionReference, next: (snap: QuerySnapshot) => void, onError?: (e: Error) => void): Unsubscribe;
export function onSnapshot(
  ref: DocumentReference | CollectionReference,
  next: ((snap: DocumentSnapshot) => void) | ((snap: QuerySnapshot) => void),
  onError?: (e: Error) => void,
): Unsubscribe {
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;

  const load = async () => {
    const mine = ++seq;
    try {
      const snap = ref.type === 'document' ? await getDoc(ref) : await getDocs(ref);
      // Only deliver the newest read, and never after unsubscribe
      if (active && mine === seq) (next as (s: DocumentSnapshot | QuerySnapshot) => void)(snap);
    } catch (e) {
      if (active && mine === seq) onError?.(e instanceof Error ? e : new Error(String(e)));
    }
  };
  // Several changes in a row (a batch) cause one re-read
  const listener: Listener = {
    ref,
    refresh: () => {
      clearTimeout(timer);
      timer = setTimeout(() => { void load(); }, 80);
    },
  };

  listeners.add(listener);
  void load();
  void openStream();

  return () => {
    active = false;
    clearTimeout(timer);
    listeners.delete(listener);
    closeStreamIfIdle();
  };
}
