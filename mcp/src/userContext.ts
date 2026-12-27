// Which user the current request works for. Every read, write and decryption asks here, so a request that
// was not tied to a user can never touch data (fail closed), and one user's request can never use another's key.
import { AsyncLocalStorage } from 'async_hooks';

export interface UserContext {
  uid: string;
  /** Key the user's records are encrypted with. Absent for the web data API, which only passes ciphertext on. */
  privacyKey?: string;
  /** The person running this server: keeps the personal extras (Claude checker, Telegram). */
  isOwner: boolean;
}

const storage = new AsyncLocalStorage<UserContext>();

export const runAs = <T>(user: UserContext, fn: () => T): T => storage.run(Object.freeze({ ...user }), fn);

export function currentUser(): UserContext {
  const user = storage.getStore();
  if (!user) throw new Error('No user for this operation');
  return user;
}

export const currentUid = (): string => currentUser().uid;
export const isOwner = (): boolean => currentUser().isOwner;

export function currentPrivacyKey(): string {
  const key = currentUser().privacyKey;
  if (!key) throw new Error('No privacy key for this user');
  return key;
}
