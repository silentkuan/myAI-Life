import 'dotenv/config';
import { z } from 'zod';

// Validate all required environment variables at startup.
// Fail fast with a clear error message if anything is missing.
const envSchema = z.object({
  FIREBASE_PROJECT_ID: z.string().min(1),
  // Only the old Firestore backends need a service account; checking logins needs just the project id
  FIREBASE_CLIENT_EMAIL: z.string().email().optional(),
  // The private key comes in with literal \n — replace them with real newlines
  FIREBASE_PRIVATE_KEY: z.string().min(1).transform(k => k.replace(/\\n/g, '\n')).optional(),
  // The owner: MCP_API_KEY and the background jobs work as this user. Never accept a uid from model input (security)
  TARGET_USER_ID: z.string().min(1),
  // The owner's AES key, matching the frontend localStorage MW_PRIVACY_KEY (members' keys are in app_users, sealed)
  MW_PRIVACY_KEY: z.string().min(1),
  // The owner's fixed Bearer token for /mcp. Everyone else connects with OAuth (MULTI_USER=on)
  MCP_API_KEY: z.string().min(1),
  PORT: z.coerce.number().default(3000),
  // Monthly investment plan: daily pullback check (Singapore hour) and optional Telegram alerts
  INVEST_CHECKER: z.enum(['on', 'off']).default('on'),
  INVEST_CHECK_HOUR: z.coerce.number().int().min(0).max(23).default(7),
  // Daily Singapore public holiday import into chat reminders (data.gov.sg)
  HOLIDAY_SYNC: z.enum(['on', 'off']).default('on'),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),
  // Claude checker on the host (same one the web backend uses), to cross-check pullback alerts
  VERIFIER_SOCKET: z.string().default('/run/claude-verifier/verifier.sock'),
  VERIFIER_TOKEN: z.string().optional(),
  // Where user data lives. 'postgres' = local DB on the VPS (needs DATABASE_URL); 'firestore' = old Firebase DB;
  // 'hybrid' = transition: all writes go to Postgres, reads fall back to the (now read-only) Firestore data.
  DB_BACKEND: z.enum(['firestore', 'postgres', 'hybrid']).default('postgres'),
  DATABASE_URL: z.string().optional(),
  // Hybrid mode while Firestore cannot be read: new records with ids created after this time are still accepted.
  DB_NEW_RECORDS_SINCE: z.string().default('1970-01-01T00:00:00Z').transform(s => Date.parse(s)),
  // Web data API (/api/db): Firebase uids allowed to use it (comma separated, TARGET_USER_ID is always allowed)
  // and the browser origins allowed to call it.
  DB_ALLOWED_UIDS: z.string().default(''),
  DB_CORS_ORIGINS: z.string().default('http://localhost:8080'),
  // Invited members with their own data, connecting their own AI through OAuth
  MULTI_USER: z.enum(['on', 'off']).default('off'),
  // Seals members' privacy keys and client secrets in the database: openssl rand -base64 32
  DATA_MASTER_KEY: z.string().optional(),
  // Public address of this server (MCP clients) and of the web app (where a connection is approved)
  PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  WEB_URL: z.string().url().default('http://localhost:8080'),
  // Where a sign-in may be sent back to: these https hosts, these app schemes, or the person's own computer
  OAUTH_REDIRECT_HOSTS: z.string().default('claude.ai,claude.com,chatgpt.com'),
  OAUTH_REDIRECT_SCHEMES: z.string().default('cursor,vscode'),
}).refine(c => c.DB_BACKEND === 'firestore' || !!c.DATABASE_URL, {
  message: 'DATABASE_URL is required when DB_BACKEND is postgres or hybrid',
  path: ['DATABASE_URL'],
}).refine(c => c.DB_BACKEND === 'postgres' || (!!c.FIREBASE_PRIVATE_KEY && !!c.FIREBASE_CLIENT_EMAIL), {
  message: 'The Firestore backends need FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY',
  path: ['FIREBASE_PRIVATE_KEY'],
}).refine(c => c.MULTI_USER === 'off' || (c.DB_BACKEND === 'postgres' && !!c.DATA_MASTER_KEY), {
  message: 'MULTI_USER needs DB_BACKEND=postgres and DATA_MASTER_KEY',
  path: ['MULTI_USER'],
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Missing or invalid environment variables:');
  console.error(parsed.error.format());
  process.exit(1);
}

export const config = parsed.data;
