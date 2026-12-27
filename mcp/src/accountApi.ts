// Account API for the web app: joining with an invite, approving and removing AI connections,
// exporting and deleting one's own data, and (owner only) invites and members.
import express, { Response, NextFunction, Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  AccountError, createInvite, deleteAccount, exportDocs, hasStoredKey, isMember, isOwnerUid, joinWithInvite,
  listMembers, loadUserContext, setMemberStatus, storePrivacyKey,
} from './accounts.js';
import { approveRequest, denyRequest, listConnections, pendingRequest, resourceUrl, revokeConnection } from './oauth.js';
import { runAs } from './userContext.js';
import { seedCoachModes } from './tools/coachModes.js';
import { cors, requireLogin, type AuthedRequest } from './webAuth.js';

const requestId = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);

const handle = (fn: (req: AuthedRequest, res: Response) => Promise<unknown>) => (req: AuthedRequest, res: Response) => {
  res.set('Cache-Control', 'no-store');
  fn(req, res).then(body => res.json(body ?? { ok: true })).catch(err => {
    if (err instanceof AccountError) { res.status(err.status).json({ error: err.code, message: err.message }); return; }
    if (err instanceof z.ZodError) { res.status(400).json({ error: 'invalid-argument' }); return; }
    console.error('[account-api]', (err as Error).message);
    res.status(500).json({ error: 'internal' });
  });
};

const limited = (max: number, minutes: number) => rateLimit({
  windowMs: minutes * 60_000, limit: max, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => (req as AuthedRequest).uid!,
  message: { error: 'too-many-requests' },
});

async function memberOnly(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    if (await isMember(req.uid!)) next();
    else res.status(403).json({ error: 'not-member' });
  } catch { res.status(500).json({ error: 'internal' }); }
}

function ownerOnly(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (isOwnerUid(req.uid!)) next();
  else res.status(403).json({ error: 'permission-denied' });
}

export function createAccountApi(): Router {
  const router = express.Router();
  router.use(cors);
  router.use(express.json({ limit: '20kb' }));
  router.use(requireLogin);
  router.use(limited(300, 5));

  router.get('/me', handle(async req => {
    const member = await isMember(req.uid!);
    return { member, owner: isOwnerUid(req.uid!), connected: member && await hasStoredKey(req.uid!), mcpUrl: resourceUrl.href };
  }));

  router.post('/join', limited(10, 60), handle(async req => {
    await joinWithInvite(req.uid!, req.email ?? '', z.string().min(10).max(100).parse(req.body?.code));
  }));

  // Everything below needs an account
  router.use(memberOnly);

  router.post('/connect/info', handle(async req => {
    const p = await pendingRequest(requestId.parse(req.body?.id));
    return { name: p.name, host: p.host };
  }));

  router.post('/connect/approve', limited(30, 60), handle(async req => {
    const uid = req.uid!;
    const id = requestId.parse(req.body?.id);
    await pendingRequest(id);
    if (!isOwnerUid(uid)) {
      await storePrivacyKey(uid, z.string().min(1).max(500).parse(req.body?.privacyKey));
      const user = await loadUserContext(uid);
      if (user) await runAs(user, seedCoachModes);
    }
    return { redirect: await approveRequest(id, uid) };
  }));

  router.post('/connect/deny', handle(async req => ({ redirect: await denyRequest(requestId.parse(req.body?.id)) })));

  router.get('/connections', handle(async req => ({ connections: await listConnections(req.uid!) })));
  router.post('/connections/revoke', handle(async req => revokeConnection(req.uid!, z.string().uuid().parse(req.body?.id))));

  router.get('/export', limited(10, 60), handle(async req => ({ exportedAt: new Date().toISOString(), docs: await exportDocs(req.uid!) })));

  router.post('/delete', limited(5, 60), handle(async req => {
    z.literal('DELETE').parse(req.body?.confirm);
    await deleteAccount(req.uid!);
  }));

  router.get('/members', ownerOnly, handle(async () => ({ members: await listMembers() })));
  router.post('/members/status', ownerOnly, handle(async req => {
    const b = z.object({ uid: z.string().min(1).max(128), status: z.enum(['active', 'blocked']) }).parse(req.body);
    await setMemberStatus(b.uid, b.status);
  }));
  router.post('/invites', ownerOnly, handle(async req => {
    const b = z.object({ note: z.string().max(100).default(''), days: z.number().int().min(1).max(30).default(7) }).parse(req.body ?? {});
    return createInvite(b.note, b.days);
  }));

  return router;
}
