'use strict';

// Who may use the API beyond being signed in. Anyone can create a login, so a login alone opens nothing:
// - members (the owner and invited people) may use the market data;
// - only the accounts in AI_ALLOWED_UIDS may use Claude here, because it runs on the owner's own subscription.
//   Everyone else uses their own AI through the MCP connection.

const AI_UIDS = new Set((process.env.AI_ALLOWED_UIDS || '').split(',').map(s => s.trim()).filter(Boolean));
const ACCOUNT_URL = process.env.ACCOUNT_API_URL || 'http://localhost:3000/api/account';
const MEMBER_CACHE_MS = 5 * 60 * 1000;
const members = new Map(); // uid -> { member, until }

if (AI_UIDS.size === 0) console.warn('[access] AI_ALLOWED_UIDS is empty: Claude features are off for everyone');

const canUseClaude = req => AI_UIDS.has(req.uid);

async function isMember(req) {
  if (canUseClaude(req)) return true;
  const known = members.get(req.uid);
  if (known && known.until > Date.now()) return known.member;
  const res = await globalThis.fetch(`${ACCOUNT_URL}/me`, {
    headers: { Authorization: req.headers.authorization },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`account check failed: HTTP ${res.status}`);
  const member = (await res.json()).member === true;
  if (members.size > 5000) members.clear();
  members.set(req.uid, { member, until: Date.now() + (member ? MEMBER_CACHE_MS : 10_000) });
  return member;
}

async function requireMember(req, res, next) {
  try {
    if (await isMember(req)) return next();
  } catch (err) {
    console.error('[access]', err.message);
    return res.status(503).json({ error: 'Could not check your account. Please try again.' });
  }
  return res.status(403).json({ error: 'not-member' });
}

function requireClaude(req, res, next) {
  if (canUseClaude(req)) return next();
  return res.status(403).json({ error: 'claude-not-included' });
}

module.exports = { requireMember, requireClaude, canUseClaude };
