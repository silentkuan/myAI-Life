// Encrypts secrets kept in the database (users' privacy keys, OAuth client secrets) with DATA_MASTER_KEY,
// so a copy of the database alone does not reveal them. AES-256-GCM; the label ties a value to its owner.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export function parseMasterKey(value: string): Buffer {
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error('DATA_MASTER_KEY must be 32 bytes in base64 (openssl rand -base64 32)');
  return key;
}

export function seal(master: Buffer, label: string, text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', master, iv);
  c.setAAD(Buffer.from(label));
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url')}`;
}

export function unseal(master: Buffer, label: string, sealed: string): string {
  if (!sealed.startsWith('v1.')) throw new Error('Unknown sealed value');
  const raw = Buffer.from(sealed.slice(3), 'base64url');
  const d = createDecipheriv('aes-256-gcm', master, raw.subarray(0, 12));
  d.setAAD(Buffer.from(label));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}
