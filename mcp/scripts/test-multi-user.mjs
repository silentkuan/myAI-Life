// End-to-end security test for members and AI connections. Needs a throwaway server started with
// FIREBASE_AUTH_EMULATOR_HOST set (so test logins can be made up) and an empty database — never production.
//   BASE=http://127.0.0.1:3055 OWNER_KEY=... OWNER_UID=owner node scripts/test-multi-user.mjs
import { createHash, randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE = process.env.BASE, OWNER_KEY = process.env.OWNER_KEY, OWNER_UID = process.env.OWNER_UID ?? 'owner';
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(BASE ?? '')) throw new Error('Only against a local throwaway server');
let passed = 0, failed = 0;
const ok = (cond, name, info = '') => { cond ? passed++ : failed++; console.log(`${cond ? '  ok ' : 'FAIL '} ${name}${cond ? '' : ` ${info}`}`); };

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
const login = uid => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ iss: 'https://securetoken.google.com/demo-test', aud: 'demo-test', auth_time: now(), iat: now(), exp: now() + 3600, sub: uid, user_id: uid, email: `${uid}@example.com`, firebase: { identities: {}, sign_in_provider: 'password' } })}.`;
const web = async (uid, path, body) => {
  const r = await fetch(`${BASE}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(uid ? { Authorization: `Bearer ${login(uid)}` } : {}), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const form = (path, o) => fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
const CB = 'https://claude.ai/api/mcp/auth_callback';
const register = (uris = [CB], extra = {}) => fetch(`${BASE}/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: uris, token_endpoint_auth_method: 'none', ...extra }) }).then(async r => ({ status: r.status, body: await r.json() }));
const pkce = () => { const v = randomBytes(32).toString('base64url'); return { v, c: createHash('sha256').update(v).digest('base64url') }; };
const authorize = async (clientId, c, extra = {}) => {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: CB, response_type: 'code', code_challenge: c, code_challenge_method: 'S256', state: 'st-1', ...extra });
  const r = await fetch(`${BASE}/authorize?${q}`, { redirect: 'manual' });
  return { status: r.status, location: r.headers.get('location') };
};
async function connect(uid, privacyKey) {
  const client = (await register()).body, p = pkce();
  const id = new URL((await authorize(client.client_id, p.c)).location).searchParams.get('connect');
  const a = await web(uid, '/api/account/connect/approve', { id, privacyKey });
  if (a.status !== 200) return { error: a };
  const back = new URL(a.body.redirect);
  const code = back.searchParams.get('code');
  const t = await form('/token', { grant_type: 'authorization_code', client_id: client.client_id, code, code_verifier: p.v, redirect_uri: CB });
  return { client, p, id, code, back, tokens: t.body, status: t.status };
}
async function mcp(token, fn) {
  const c = new Client({ name: 'test', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  try { return await fn(c); } finally { await c.close(); }
}
const tool = (token, name, args = {}) => mcp(token, async c => { const r = await c.callTool({ name, arguments: args }); return { isError: r.isError, text: r.content?.[0]?.text ?? '' }; });
const mcpStatus = token => fetch(`${BASE}/mcp`, { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }).then(r => ({ status: r.status, www: r.headers.get('www-authenticate') }));
const spend = (remark, amount) => ({ type: 'EXPENSE', amount, currency: 'SGD', category: 'Food', date: '2026-12-20', remark });

console.log('— sign-in required');
for (const t of [undefined, 'x', OWNER_KEY + 'x', OWNER_KEY.slice(0, -1), 'mwa_' + 'a'.repeat(43)]) ok((await mcpStatus(t)).status === 401, `bad token refused (${t ? t.slice(0, 5) : 'none'})`);
ok((await mcpStatus()).www?.includes('/.well-known/oauth-protected-resource/mcp'), 'refusal points to the sign-in information');
ok((await mcpStatus(OWNER_KEY)).status === 200, 'owner key still works');
ok((await web(null, '/api/account/me')).status === 401, 'account API needs a login');
ok((await web(null, '/api/db/list', { path: 'users/owner/transactions' })).status === 401, 'data API needs a login');

console.log('— invites');
ok((await web('alice', '/api/account/me')).body.member === false, 'a new login is not a member');
ok((await web('alice', '/api/db/list', { path: 'users/alice/transactions' })).status === 403, 'non-member cannot use the data API');
ok((await web('alice', '/api/account/invites', {})).status === 403, 'non-member cannot make invites');
ok((await web('alice', '/api/account/join', { code: 'not-a-real-code' })).status === 400, 'made-up invite refused');
const inv = async () => (await web(OWNER_UID, '/api/account/invites', { note: 't' })).body.code;
const code1 = await inv();
const race = await Promise.all(['alice', 'mallory', 'eve'].map(u => web(u, '/api/account/join', { code: code1 })));
ok(race.filter(r => r.status === 200).length === 1, 'one invite lets exactly one person in, even at the same moment');
for (const u of ['alice', 'bob']) if (!(await web(u, '/api/account/me')).body.member) await web(u, '/api/account/join', { code: await inv() });
ok((await web('alice', '/api/account/me')).body.member && (await web('bob', '/api/account/me')).body.member, 'alice and bob joined');
ok((await web('alice', '/api/account/invites', {})).status === 403, 'a member cannot make invites');
ok((await web('alice', '/api/account/members')).status === 403, 'a member cannot list members');

console.log('— app registration');
for (const bad of ['https://evil.example/cb', 'https://claude.ai.evil.example/cb', 'https://claude.ai@evil.example/cb', 'http://claude.ai/cb', 'https://claude.ai:8443/cb', 'javascript:alert(1)', 'data:text/html,x']) ok((await register([bad])).status === 400, `redirect refused: ${bad}`);
ok((await register([CB, 'https://evil.example/cb'])).status === 400, 'one bad redirect among good ones is refused');
ok((await register(['http://127.0.0.1:9999/cb'])).status === 201, 'app on the person\'s own computer accepted');

console.log('— approval');
{
  const cl = (await register()).body, p = pkce();
  ok(new URL((await authorize(cl.client_id, p.c, { redirect_uri: 'https://claude.com/other' })).location ?? 'x:/').protocol === 'x:', 'unregistered redirect gets no redirect at all');
  ok((await authorize(cl.client_id, p.c, { resource: 'https://other.example/mcp' })).location?.includes('error=invalid_target'), 'token for another server refused');
  ok((await authorize(cl.client_id, p.c, { code_challenge_method: 'plain' })).location?.includes('error='), 'plain PKCE refused');
  const id = new URL((await authorize(cl.client_id, p.c)).location).searchParams.get('connect');
  ok((await web('carol', '/api/account/connect/approve', { id, privacyKey: 'carol-long-key-123' })).status === 403, 'non-member cannot approve');
  ok((await web('alice', '/api/account/connect/approve', { id, privacyKey: 'short' })).body.error === 'weak-key', 'short privacy key refused');
  const info = await web('alice', '/api/account/connect/info', { id });
  ok(info.body.name === 'Claude' && info.body.host === 'claude.ai', 'approval page shows the app and where it goes');
  const a = await web('alice', '/api/account/connect/approve', { id, privacyKey: 'alice-privacy-key-1' });
  ok(a.status === 200 && a.body.redirect.startsWith(CB) && a.body.redirect.includes('state=st-1'), 'approval returns to the app with its state');
  ok((await web('alice', '/api/account/connect/approve', { id, privacyKey: 'alice-privacy-key-1' })).status === 404, 'a request can be approved once');
  const code = new URL(a.body.redirect).searchParams.get('code');
  const other = (await register()).body;
  const ex = (o) => form('/token', { grant_type: 'authorization_code', client_id: cl.client_id, code, code_verifier: p.v, redirect_uri: CB, ...o });
  ok((await ex({ code_verifier: pkce().v })).status === 400, 'stolen code without the verifier is useless');
  ok((await ex({ client_id: other.client_id })).status === 400, 'another app cannot use the code');
  ok((await ex({ redirect_uri: 'https://claude.com/x' })).status === 400, 'code bound to its redirect');
  const t = await ex({});
  ok(t.status === 200, 'the right app gets its token');
  ok((await mcpStatus(t.body.access_token)).status === 200, 'token works');
  ok((await ex({})).status === 400, 'code cannot be used twice');
  ok((await mcpStatus(t.body.access_token)).status === 401, 'using a code twice ends that connection');
  const d = new URL((await authorize(cl.client_id, pkce().c)).location).searchParams.get('connect');
  ok((await web('alice', '/api/account/connect/deny', { id: d })).body.redirect.includes('error=access_denied'), 'saying no tells the app');
  const conf = (await register([CB], { token_endpoint_auth_method: 'client_secret_post' })).body;
  ok(conf.client_secret && (await form('/token', { grant_type: 'refresh_token', client_id: conf.client_id, client_secret: 'wrong', refresh_token: 'x' })).body.error === 'invalid_client', 'wrong client secret refused');
}

console.log('— each person sees only their own data');
const A = await connect('alice', 'alice-privacy-key-1'), B = await connect('bob', 'bob-privacy-key-22');
ok(A.status === 200 && B.status === 200, 'alice and bob connected their AI', JSON.stringify([A.error, B.error]));
const a1 = A.tokens.access_token, b1 = B.tokens.access_token;
await tool(OWNER_KEY, 'add_transaction', spend('OWNER-SECRET', 11));
await tool(a1, 'add_transaction', spend('ALICE-SECRET', 22));
await tool(b1, 'add_transaction', spend('BOB-SECRET', 33));
const seen = { owner: (await tool(OWNER_KEY, 'get_transactions')).text, alice: (await tool(a1, 'get_transactions')).text, bob: (await tool(b1, 'get_transactions')).text };
for (const who of Object.keys(seen)) for (const s of ['OWNER', 'ALICE', 'BOB']) ok(seen[who].includes(`${s}-SECRET`) === (s.toLowerCase() === who), `${who} ${s.toLowerCase() === who ? 'sees own' : 'does not see ' + s.toLowerCase() + "'s"} record`);
const mixed = await Promise.all(Array.from({ length: 60 }, (_, i) => [['alice', a1], ['bob', b1], ['owner', OWNER_KEY]][i % 3]).map(async ([who, t]) => { const x = (await tool(t, 'get_transactions')).text; return x.includes(`${who.toUpperCase()}-SECRET`) && ['ALICE', 'BOB', 'OWNER'].filter(s => x.includes(`${s}-SECRET`)).length === 1; }));
ok(mixed.every(Boolean), '60 requests at the same time never mix people up');
const bobId = JSON.parse(seen.bob.match(/[[{][\s\S]*/)[0]); const bobTx = (Array.isArray(bobId) ? bobId : bobId.transactions)[0].id;
await tool(a1, 'delete_transaction', { id: bobTx }); await tool(a1, 'update_transaction', { id: bobTx, amount: 999 });
await tool(a1, 'delete_transaction', { id: `../../bob/transactions/${bobTx}` });
ok((await tool(b1, 'get_transactions')).text.includes('BOB-SECRET') && !(await tool(b1, 'get_transactions')).text.includes('999'), 'alice cannot change or delete bob\'s record');
for (const path of ['users/bob/transactions', 'users/bob', 'users', 'app_users', 'users/alice/../bob/transactions', 'users/bob/transactions/x/y', 'users//bob/transactions']) ok([400, 403].includes((await web('alice', '/api/db/list', { path })).status), `web API refuses ${path}`);
ok((await web('alice', '/api/db/commit', { writes: [{ type: 'set', path: 'users/alice/transactions/ok1', data: { a: 1 } }, { type: 'delete', path: `users/bob/transactions/${bobTx}` }] })).status === 400, 'a batch with one foreign path is refused whole');
ok(!(await web('alice', '/api/db/get', { path: 'users/alice/transactions/ok1' })).body.exists, '... and nothing of it is saved');
ok(!JSON.stringify((await web('alice', '/api/db/list', { path: 'users/alice/transactions' })).body).includes('ALICE-SECRET'), 'records are stored encrypted');
ok((await web('alice', '/api/db/commit', { writes: [{ type: 'set', path: 'users/alice/transactions/big', data: { a: 'x'.repeat(300_000) } }] })).status === 413, 'oversized record refused');
const names = await Promise.all([a1, OWNER_KEY].map(t => mcp(t, async c => (await c.listTools()).tools.map(x => x.name))));
ok(names[0].length > 80, `members get the other tools (${names[0].length})`);
{
  const bad = await connect('alice', 'a-different-long-key');
  ok(bad.error?.body.error === 'wrong-key', 'a key that does not open the existing records is refused');
  let errors = 0;
  for (const n of names[0].filter(x => x.startsWith('get_') || x.startsWith('list_'))) {
    const r = await tool(a1, n).catch(e => ({ isError: true, text: String(e) }));
    if (/No user for this|No privacy key|outside the current|OWNER-SECRET|BOB-SECRET/.test(r.text)) { errors++; console.log('     ', n, r.text.slice(0, 120)); }
  }
  ok(errors === 0, 'every read tool runs as the member, none leaks or loses the user');
}

console.log('— keeping, renewing and ending a connection');
const refresh = (c, t) => form('/token', { grant_type: 'refresh_token', client_id: c.client_id, refresh_token: t });
const r1 = await refresh(A.client, A.tokens.refresh_token);
ok(r1.status === 200 && (await mcpStatus(r1.body.access_token)).status === 200, 'token renews');
ok((await refresh(A.client, A.tokens.refresh_token)).status === 200, 'a repeat within a minute is allowed (lost answer)');
ok((await refresh(B.client, A.tokens.refresh_token)).status === 400, 'another app cannot renew it');
ok((await refresh(A.client, a1)).status === 400, 'an access token cannot renew');
ok((await mcpStatus(A.tokens.refresh_token)).status === 401, 'a refresh token cannot call tools');
const list = (await web('alice', '/api/account/connections')).body.connections;
ok(list.length >= 1 && list.every(c => c.host === 'claude.ai'), 'alice sees her connections');
await web('bob', '/api/account/connections/revoke', { id: list[0].id });
ok((await mcpStatus(a1)).status === 200, 'bob cannot end alice\'s connection');
for (const c of list) await web('alice', '/api/account/connections/revoke', { id: c.id });
ok((await web('alice', '/api/account/me')).body.connected === false, 'the stored privacy key is deleted after the last disconnect');
ok((await mcpStatus(a1)).status === 401 && (await refresh(A.client, r1.body.refresh_token)).status === 400, 'disconnecting works at once');
await web(OWNER_UID, '/api/account/members/status', { uid: 'bob', status: 'blocked' });
ok((await mcpStatus(b1)).status === 401 && (await web('bob', '/api/db/list', { path: 'users/bob/transactions' })).status === 403, 'blocking someone works at once');
ok((await web('bob', '/api/account/join', { code: await inv() })).status === 403, 'a blocked person cannot rejoin with a new invite');

console.log('— export and delete');
const A2 = await connect('alice', 'alice-privacy-key-1');
const exp = await web('alice', '/api/account/export');
ok(exp.body.docs.some(d => d.path.startsWith('transactions/')) && !JSON.stringify(exp.body).includes('users/'), 'export has the person\'s own records');
ok((await web('alice', '/api/account/delete', { confirm: 'yes' })).status === 400, 'deleting needs the exact word');
ok((await web(OWNER_UID, '/api/account/delete', { confirm: 'DELETE' })).status === 400, 'the owner account cannot be deleted');
ok((await web('alice', '/api/account/delete', { confirm: 'DELETE' })).status === 200, 'alice deletes her account');
ok((await mcpStatus(A2.tokens.access_token)).status === 401 && !(await web('alice', '/api/account/me')).body.member, 'her connection and membership are gone');
ok((await tool(OWNER_KEY, 'get_transactions')).text.includes('OWNER-SECRET'), 'the owner\'s data is untouched');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
