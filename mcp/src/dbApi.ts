// Data API for the web app (replaces the browser talking to Firestore directly).
// Auth: Firebase login ID token (Authorization: Bearer <token>). A user may only touch users/{their uid}/...
// and only the owner and active members are served. Data is stored exactly as the web sends it (already encrypted client-side).
import express, { Response, NextFunction, Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from './config.js';
import { db } from './firebase.js';
import { dbEvents, isCollectionPath, isDocPath, type DocData } from './pgStore.js';
import { isMember, isOwnerUid } from './accounts.js';
import { QuotaError } from './guardedStore.js';
import { runAs } from './userContext.js';
import { cors, requireLogin, type AuthedRequest } from './webAuth.js';
import { cleanRefs, getPriceHistory } from './priceHistory.js';

const MAX_WRITES = 500;
// Firestore ids may hold almost any character except '/'
const SEGMENT = /^[^/\u0000-\u001f]{1,500}$/;

class BadRequest extends Error {}

// Path must be well formed and inside users/{uid}/ of the caller
function checkPath(path: unknown, uid: string, kind: 'doc' | 'collection'): string {
  if (typeof path !== 'string') throw new BadRequest('path must be a string');
  const segs = path.split('/');
  if (segs.some(s => !SEGMENT.test(s) || s === '.' || s === '..')) throw new BadRequest('invalid path');
  if (segs[0] !== 'users' || segs[1] !== uid || segs.length < 3) throw new BadRequest('path outside your data');
  if (kind === 'doc' ? !isDocPath(path) : !isCollectionPath(path)) throw new BadRequest(`not a ${kind} path`);
  return path;
}

async function requireMember(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  let member = false;
  try { member = await isMember(req.uid!); }
  catch (e) { console.error('[db-api] member check failed:', (e as Error).message); res.status(500).json({ error: 'internal' }); return; }
  if (!member) { res.status(403).json({ error: 'permission-denied' }); return; }
  // From here on every database access is tied to this user
  runAs({ uid: req.uid!, isOwner: isOwnerUid(req.uid!) }, () => next());
}

const handle = (fn: (req: AuthedRequest, res: Response) => Promise<void>) =>
  (req: AuthedRequest, res: Response) => {
    fn(req, res).catch(err => {
      if (err instanceof BadRequest) { res.status(400).json({ error: 'invalid-argument', message: err.message }); return; }
      if (err instanceof QuotaError) { res.status(413).json({ error: 'resource-exhausted', message: err.message }); return; }
      // Transition mode and the old Firestore data cannot be read (e.g. its daily quota is used up): nothing is saved
      if (err instanceof Error && err.message.startsWith('OLD_DB_UNAVAILABLE')) {
        res.status(503).json({ error: 'unavailable', message: 'Old data temporarily unavailable, nothing was saved. Try again later.' });
        return;
      }
      console.error('[db-api]', err);
      res.status(500).json({ error: 'internal' });
    });
  };

const isPlainObject = (v: unknown): v is DocData => !!v && typeof v === 'object' && !Array.isArray(v);

export function createDbApi(): Router {
  const router = express.Router();
  router.use(cors);
  // The login is checked before a large body is read
  router.use(requireLogin);
  router.use(rateLimit({
    windowMs: 60_000, limit: 900, standardHeaders: true, legacyHeaders: false,
    keyGenerator: req => (req as AuthedRequest).uid!, message: { error: 'too-many-requests' },
  }));
  router.use(express.json({ limit: '10mb' }));
  // Last, so the user context starts after the body parser's stream callbacks
  router.use(requireMember);

  router.post('/get', handle(async (req, res) => {
    const path = checkPath(req.body?.path, req.uid!, 'doc');
    const snap = await db.doc(path).get();
    res.json({ exists: snap.exists, data: snap.exists ? snap.data() : null });
  }));

  // Daily closing prices (public market data, shared by all users) for the Stock page's look-back view
  router.post('/prices', handle(async (req, res) => {
    let refs;
    try { refs = cleanRefs(req.body?.symbols); } catch (e) { throw new BadRequest((e as Error).message); }
    res.json(await getPriceHistory(refs, typeof req.body?.from === 'string' ? req.body.from : undefined));
  }));

  router.post('/list', handle(async (req, res) => {
    const path = checkPath(req.body?.path, req.uid!, 'collection');
    const limit = req.body?.limit;
    const col = db.collection(path);
    const snap = typeof limit === 'number' && limit > 0 ? await col.limit(limit).get() : await col.get();
    res.json({ docs: snap.docs.map(d => ({ id: d.id, data: d.data() })) });
  }));

  // All writes in one request are applied atomically (like a Firestore batch)
  router.post('/commit', handle(async (req, res) => {
    const writes = req.body?.writes;
    if (!Array.isArray(writes) || writes.length === 0 || writes.length > MAX_WRITES) throw new BadRequest('writes must be 1-500 items');
    const batch = db.batch();
    const paths: string[] = [];
    for (const w of writes) {
      const path = checkPath(w?.path, req.uid!, 'doc');
      if (w.type === 'set') {
        if (!isPlainObject(w.data)) throw new BadRequest('set needs an object');
        batch.set(db.doc(path), w.data);
      } else if (w.type === 'delete') {
        batch.delete(db.doc(path));
      } else {
        throw new BadRequest('type must be set or delete');
      }
      paths.push(path);
    }
    await batch.commit();
    // The Postgres store announces its own changes; with Firestore, announce the API's writes here
    if (config.DB_BACKEND === 'firestore') dbEvents.emit('change', paths);
    res.json({ ok: true });
  }));

  // Server-sent events: one stream per tab carrying every changed path under the user's data.
  // The browser re-reads whatever it is listening to when a path it cares about changes.
  router.get('/events', (req: AuthedRequest, res: Response) => {
    const prefix = `users/${req.uid}/`;
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    const onChange = (paths: string[]) => {
      const mine = paths.filter(p => p.startsWith(prefix));
      if (mine.length) res.write(`data: ${JSON.stringify({ paths: mine })}\n\n`);
    };
    // Also ends the stream of someone who was blocked or deleted meanwhile
    const uid = req.uid!;
    const ping = setInterval(() => {
      isMember(uid).then(ok => { if (ok) res.write(': ping\n\n'); else res.end(); }).catch(() => undefined);
    }, 25_000);
    dbEvents.on('change', onChange);
    req.on('close', () => {
      clearInterval(ping);
      dbEvents.off('change', onChange);
    });
  });

  return router;
}
