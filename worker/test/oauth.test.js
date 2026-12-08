import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, connect, challengeOf, BASE } from './helpers.js';
import { authenticateBearer } from '../src/oauth.js';
import { FirestoreRest } from '../src/firestore.js';

const CB = 'https://claude.ai/api/mcp/auth_callback';
const form = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
const json = (o) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });

async function register(t, redirect_uris = [CB]) {
  return t.req('/oauth/register', json({ client_name: 'Claude', redirect_uris }));
}
function authorizeQuery(clientId, over = {}) {
  return new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: CB, code_challenge: challengeOf('v'.repeat(50)), code_challenge_method: 'S256', state: 'st1', ...over });
}

test('метаданные сервера', async () => {
  const t = setup();
  const pr = await t.req('/.well-known/oauth-protected-resource');
  assert.equal(pr.status, 200);
  assert.equal(pr.body.resource, `${BASE}/mcp`);
  assert.deepEqual(pr.body.authorization_servers, [BASE]);
  const pr2 = await t.req('/.well-known/oauth-protected-resource/mcp');
  assert.equal(pr2.body.resource, `${BASE}/mcp`);
  const as = await t.req('/.well-known/oauth-authorization-server');
  assert.equal(as.body.issuer, BASE);
  assert.equal(as.body.authorization_endpoint, `${BASE}/oauth/authorize`);
  assert.equal(as.body.token_endpoint, `${BASE}/oauth/token`);
  assert.equal(as.body.registration_endpoint, `${BASE}/oauth/register`);
  assert.deepEqual(as.body.code_challenge_methods_supported, ['S256']);
  assert.equal(as.body.client_id_metadata_document_supported, true);
});

test('регистрация клиента: только https или localhost', async () => {
  const t = setup();
  const ok = await register(t);
  assert.equal(ok.status, 201);
  assert.match(ok.body.client_id, /^c_[0-9a-f]{32}$/);
  assert.deepEqual(ok.body.redirect_uris, [CB]);
  assert.equal(ok.body.token_endpoint_auth_method, 'none');
  assert.equal((await register(t, ['http://localhost:3334/cb'])).status, 201);
  assert.equal((await register(t, ['http://evil.example/cb'])).status, 400);
  assert.equal((await register(t, [])).status, 400);
  assert.equal((await register(t, ['javascript:alert(1)'])).status, 400);
});

test('authorize: чужой redirect_uri — ошибка без перенаправления', async () => {
  const t = setup();
  const { body } = await register(t);
  const bad = await t.req(`/oauth/authorize?${authorizeQuery(body.client_id, { redirect_uri: 'https://evil.example/cb' })}`);
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get('Location'), null);
  const unknown = await t.req(`/oauth/authorize?${authorizeQuery('c_' + '0'.repeat(32))}`);
  assert.equal(unknown.status, 400);
  assert.equal(unknown.headers.get('Location'), null);
});

test('authorize: без PKCE — ошибка через redirect', async () => {
  const t = setup();
  const { body } = await register(t);
  const r = await t.req(`/oauth/authorize?${authorizeQuery(body.client_id, { code_challenge_method: 'plain' })}`);
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('Location'));
  assert.equal(loc.origin + loc.pathname, CB);
  assert.equal(loc.searchParams.get('error'), 'invalid_request');
  assert.equal(loc.searchParams.get('state'), 'st1');
});

test('authorize ведёт на страницу согласия, она видит название клиента', async () => {
  const t = setup();
  const { body } = await register(t);
  const r = await t.req(`/oauth/authorize?${authorizeQuery(body.client_id)}`);
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('Location'));
  assert.equal(loc.origin + loc.pathname, 'https://blocko.cloud/connect-claude.html');
  const id = loc.hash.split('request=')[1];
  assert.match(id, /^[0-9a-f]{32}$/);
  const info = await t.call('claudeRequestInfo', { request: id });
  assert.equal(info.body.result.clientName, 'Claude');
  assert.equal(info.body.result.redirectHost, 'claude.ai');
  const missing = await t.call('claudeRequestInfo', { request: 'f'.repeat(32) });
  assert.equal(missing.body.error.status, 'not-found');
});

test('полный вход, обновление токена, повтор кода запрещён', async () => {
  const t = setup();
  const r = await register(t);
  const clientId = r.body.client_id;
  const verifier = 'v'.repeat(50);
  const a = await t.req(`/oauth/authorize?${authorizeQuery(clientId)}`);
  const id = new URL(a.headers.get('Location')).hash.split('request=')[1];
  const ok = await t.call('approveClaudeConnection', { request: id, allow: true });
  const back = new URL(ok.body.result.redirect);
  assert.equal(back.origin + back.pathname, CB);
  assert.equal(back.searchParams.get('state'), 'st1');
  const code = back.searchParams.get('code');
  // запрос одноразовый
  const again = await t.call('approveClaudeConnection', { request: id, allow: true });
  assert.equal(again.body.error.status, 'not-found');

  const wrong = await t.req('/oauth/token', form({ grant_type: 'authorization_code', code, code_verifier: 'x'.repeat(50), redirect_uri: CB, client_id: clientId }));
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error, 'invalid_grant');
  // после неудачной попытки код сгорел
  const burnt = await t.req('/oauth/token', form({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: CB, client_id: clientId }));
  assert.equal(burnt.body.error, 'invalid_grant');

  const tok = await connect(t);
  assert.match(tok.access_token, /^bat_[0-9a-f]{32}_/);
  assert.match(tok.refresh_token, /^brt_[0-9a-f]{32}_/);
  assert.equal(tok.token_type, 'Bearer');
  assert.equal(tok.expires_in, 3600);

  const ref = await t.req('/oauth/token', form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: tok.clientId }));
  assert.equal(ref.status, 200);
  assert.notEqual(ref.body.access_token, tok.access_token);
  const old = await t.req('/oauth/token', form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: tok.clientId }));
  assert.equal(old.body.error, 'invalid_grant');
});

test('токен в JSON-теле тоже принимается', async () => {
  const t = setup();
  const tok = await connect(t);
  const ref = await t.req('/oauth/token', json({ grant_type: 'refresh_token', refresh_token: tok.refresh_token }));
  assert.equal(ref.status, 200);
});

test('отказ пользователя — access_denied', async () => {
  const t = setup();
  const { body } = await register(t);
  const a = await t.req(`/oauth/authorize?${authorizeQuery(body.client_id)}`);
  const id = new URL(a.headers.get('Location')).hash.split('request=')[1];
  const no = await t.call('approveClaudeConnection', { request: id, allow: false });
  const back = new URL(no.body.result.redirect);
  assert.equal(back.searchParams.get('error'), 'access_denied');
  assert.equal(back.searchParams.get('code'), null);
});

test('клиент по документу (CIMD)', async () => {
  const docUrl = 'https://claude.ai/oauth/claude-code-client-metadata';
  const t = setup({
    extraFetch: async (url) => (url === docUrl
      ? new Response(JSON.stringify({ client_id: docUrl, client_name: 'Claude', redirect_uris: [CB] }), { headers: { 'Content-Type': 'application/json' } })
      : null),
  });
  const r = await t.req(`/oauth/authorize?${authorizeQuery(docUrl)}`);
  assert.equal(r.status, 302);
  assert.match(r.headers.get('Location'), /connect-claude\.html#request=/);
  const bad = await t.req(`/oauth/authorize?${authorizeQuery(docUrl, { redirect_uri: 'https://evil.example/cb' })}`);
  assert.equal(bad.status, 400);
});

test('authenticateBearer: отзыв, блокировка, подделка', async () => {
  const t = setup();
  const tok = await connect(t);
  const db = new FirestoreRest({ projectId: 'blocko-pro', serviceAccount: JSON.parse(t.env.FIREBASE_SERVICE_ACCOUNT), fetchImpl: (u, i) => t.g.fetch(u, i) });
  const who = await authenticateBearer(db, `Bearer ${tok.access_token}`);
  assert.equal(who.uid, 'u1');
  await assert.rejects(authenticateBearer(db, `Bearer ${tok.access_token}x`), { code: 'unauthenticated' });
  await assert.rejects(authenticateBearer(db, ''), { code: 'unauthenticated' });

  const list = await t.call('listClaudeConnections', {});
  assert.equal(list.body.result.connections.length, 1);
  const other = await t.call('listClaudeConnections', {}, 'u2');
  assert.equal(other.body.result.connections.length, 0);
  const foreign = await t.call('revokeClaudeConnection', { id: list.body.result.connections[0].id }, 'u2');
  assert.equal(foreign.body.error.status, 'not-found');

  const rv = await t.call('revokeClaudeConnection', { id: list.body.result.connections[0].id });
  assert.equal(rv.body.result.ok, true);
  await assert.rejects(authenticateBearer(db, `Bearer ${tok.access_token}`), { code: 'unauthenticated' });
  assert.equal((await t.call('listClaudeConnections', {})).body.result.connections.length, 0);

  const tok2 = await connect(t);
  t.g.put('banned/u1', { uid: 'u1' });
  await assert.rejects(authenticateBearer(db, `Bearer ${tok2.access_token}`), { code: 'permission-denied' });
  const ref = await t.req('/oauth/token', form({ grant_type: 'refresh_token', refresh_token: tok2.refresh_token }));
  assert.equal(ref.body.error, 'invalid_grant');
});

test('блокировка администратором отзывает подключения', async () => {
  const t = setup();
  await connect(t, 'u3');
  t.g.put('system/admins', { emails: ['admin@x.com'] });
  t.g.put('users/u3', { email: 'u3@x.com' });
  const res = await t.call('adminModerate', { action: 'ban', uids: ['u3'], reason: 'spam' }, 'adm', { email: 'admin@x.com', email_verified: true });
  assert.equal(res.status, 200);
  const grants = t.g.paths().filter((p) => p.startsWith('oauth_grants/')).map((p) => t.g.read(p)).filter((g) => g.uid === 'u3');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].revoked, true);
});
