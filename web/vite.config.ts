import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Same default as src/services/dbClient.ts: the myAI-Life data API (PostgreSQL)
const DEFAULT_DB_API_URL = 'http://localhost:3000/api/db';

// Only what the app really loads: its own files, the data API, Firebase login and Google sign-in.
// Added to built pages only — the dev server needs inline scripts for hot reload.
const contentSecurityPolicy = (dbApiOrigin: string, authDomain: string): string => [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://apis.google.com", // wasm: three.js mesh decoder for the 3D body model; JS eval stays blocked
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${dbApiOrigin} https://*.googleapis.com`,
  `frame-src https://${authDomain} https://accounts.google.com`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const contentSecurityPolicyPlugin = (dbApiOrigin: string, authDomain: string): Plugin => ({
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(dbApiOrigin, authDomain) }, injectTo: 'head-prepend' },
  ],
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
  server: {
    port: 5173,
    proxy: {
      // In dev, proxy /api/* to the local Express backend
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
  plugins: [react(), contentSecurityPolicyPlugin(new URL(env.VITE_DB_API_URL || DEFAULT_DB_API_URL).origin, env.VITE_FIREBASE_AUTH_DOMAIN || 'accounts.google.com')],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  };
});
