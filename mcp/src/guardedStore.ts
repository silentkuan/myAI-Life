// Second lock on the data: whatever path a tool builds, it must lie inside the current user's own folder.
// Also keeps invited users within a fair share of the disk.
import type { CollectionRef, DocData, DocRef, DocStore, WriteBatch } from './pgStore.js';
import { currentUser } from './userContext.js';

export const MAX_DOC_BYTES = 256 * 1024;
export const MAX_DOCS_PER_USER = 50_000;

export class QuotaError extends Error {}
export class ForbiddenPathError extends Error {}

export function assertOwnPath(path: string): void {
  const segs = path.split('/').filter(Boolean);
  if (segs.length < 3 || segs[0] !== 'users' || segs[1] !== currentUser().uid || segs.some(s => s === '.' || s === '..')) {
    throw new ForbiddenPathError('Path outside the current user\'s data');
  }
}

export function guardStore(store: DocStore, countDocs: (uid: string) => Promise<number>): DocStore {
  const counts = new Map<string, { n: number; at: number }>();

  async function checkQuota(writes: DocData[]): Promise<void> {
    const user = currentUser();
    if (user.isOwner || writes.length === 0) return;
    for (const data of writes) {
      if (Buffer.byteLength(JSON.stringify(data ?? {})) > MAX_DOC_BYTES) throw new QuotaError('This record is too large');
    }
    let c = counts.get(user.uid);
    if (!c || Date.now() - c.at > 60_000) {
      c = { n: await countDocs(user.uid), at: Date.now() };
      counts.set(user.uid, c);
    }
    if (c.n + writes.length > MAX_DOCS_PER_USER) throw new QuotaError('Storage limit reached for this account');
    c.n += writes.length;
  }

  const guardDoc = (ref: DocRef): DocRef => ({
    id: ref.id,
    path: ref.path,
    get: async () => { assertOwnPath(ref.path); return ref.get(); },
    set: async data => { assertOwnPath(ref.path); await checkQuota([data]); return ref.set(data); },
    update: async data => { assertOwnPath(ref.path); await checkQuota([data]); return ref.update(data); },
    delete: async () => { assertOwnPath(ref.path); return ref.delete(); },
  });

  return {
    settings: s => store.settings(s),
    doc: path => { assertOwnPath(path); return guardDoc(store.doc(path)); },
    collection: (path): CollectionRef => {
      assertOwnPath(path);
      const col = store.collection(path);
      return {
        id: col.id,
        path: col.path,
        doc: id => guardDoc(col.doc(id)),
        get: async () => { assertOwnPath(col.path); return col.get(); },
        limit: n => ({ get: async () => { assertOwnPath(col.path); return col.limit(n).get(); } }),
      };
    },
    batch: () => {
      const inner = store.batch();
      const data: DocData[] = [];
      const b: WriteBatch = {
        set: (ref, d) => { assertOwnPath(ref.path); data.push(d); inner.set(ref, d); return b; },
        update: (ref, d) => { assertOwnPath(ref.path); data.push(d); inner.update(ref, d); return b; },
        delete: ref => { assertOwnPath(ref.path); inner.delete(ref); return b; },
        commit: async () => { await checkQuota(data); return inner.commit(); },
      };
      return b;
    },
    runTransaction: fn => store.runTransaction(async tx => {
      const data: DocData[] = [];
      const guarded: typeof tx = {
        get: async ref => { assertOwnPath(ref.path); return tx.get(ref); },
        set: (ref, d) => { assertOwnPath(ref.path); data.push(d); tx.set(ref, d); return guarded; },
        update: (ref, d) => { assertOwnPath(ref.path); data.push(d); tx.update(ref, d); return guarded; },
        delete: ref => { assertOwnPath(ref.path); tx.delete(ref); return guarded; },
      };
      const result = await fn(guarded);
      await checkQuota(data);
      return result;
    }),
  };
}
