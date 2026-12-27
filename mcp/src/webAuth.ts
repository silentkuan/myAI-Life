// Shared by the web app's endpoints: which pages may call them and who is signed in (Firebase ID token).
import type { Request, Response, NextFunction } from 'express';
import { getAuth } from 'firebase-admin/auth';
import { config } from './config.js';
import './firebase.js';

export interface AuthedRequest extends Request { uid?: string; email?: string }

const corsOrigins = new Set(config.DB_CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean));

export function cors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('Origin');
  if (origin && corsOrigins.has(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.set('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
  next();
}

export async function requireLogin(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) { res.status(401).json({ error: 'unauthenticated' }); return; }
  try {
    const decoded = await getAuth().verifyIdToken(header.slice(7));
    req.uid = decoded.uid;
    req.email = decoded.email ?? '';
  } catch {
    res.status(401).json({ error: 'unauthenticated' });
    return;
  }
  next();
}
