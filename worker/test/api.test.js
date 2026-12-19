import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { handle } from '../src/index.js';
import { createFakeGoogle } from './fake-google.js';
import { verifyIdToken } from '../src/auth.js';
import { hashPassword, verifyPassword } from '../src/passwords.js';
import { buildWrite, FV } from '../src/firestore.js';

const PROJECT = 'blocko-pro';
const sa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account', project_id: PROJECT, private_key_id: 'k1', client_email: 'firebase-adminsdk@blocko-pro.iam.gserviceaccount.com',
  private_key: sa.privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
const idKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK = { ...idKey.publicKey.export({ format: 'jwk' }), kid: 'id1', alg: 'RS256', use: 'sig' };

const b64u = (s) => Buffer.from(s).toString('base64url');
function idToken(uid, over = {}, key = idKey.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'id1', typ: 'JWT' }));
  const p = b64u(JSON.stringify({ aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: uid, iat: now - 10, exp: now + 3600, name: `Name ${uid}`, picture: null, ...over }));
  const sig = createSign('RSA-SHA256').update(`${h}.${p}`).sign(key).toString('base64url');
  return `${h}.${p}.${sig}`;
}

function setup(opts = {}) {
  const g = createFakeGoogle(opts);
  const fetchImpl = async (url, init) => {
    if (String(url).includes('securetoken@system.gserviceaccount.com')) {
      return new Response(JSON.stringify({ keys: [JWK] }), { headers: { 'cache-control': 'public, max-age=600' } });
    }
    return g.fetch(url, init);
  };
  const env = { FIREBASE_SERVICE_ACCOUNT: SERVICE_ACCOUNT, FIREBASE_PROJECT_ID: PROJECT, ALLOWED_ORIGINS: 'https://blocko.cloud' };
  async function call(name, data, uid = 'u1', extra = {}) {
    const headers = { 'Content-Type': 'application/json', Origin: 'https://blocko.cloud' };
    if (uid) headers.Authorization = `Bearer ${extra.token || idToken(uid)}`;
    const res = await handle(new Request(`https://api.test/${name}`, { method: 'POST', headers, body: JSON.stringify({ data }) }), extra.env || env, { fetch: fetchImpl });
    const body = await res.json();
    return { status: res.status, body, headers: res.headers };
  }
  return { g, call, env, fetchImpl };
}

// ---------- инфраструктура ----------
test('health и CORS', async () => {
  const { env } = setup();
  const ok = await handle(new Request('https://api.test/health', { headers: { Origin: 'https://blocko.cloud' } }), env);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://blocko.cloud');
  const pre = await handle(new Request('https://api.test/enterBoard', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }), env);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), null);
  const local = await handle(new Request('https://api.test/enterBoard', { method: 'OPTIONS', headers: { Origin: 'http://localhost:8080' } }), env);
  assert.equal(local.headers.get('Access-Control-Allow-Origin'), 'http://localhost:8080');
});

test('без входа и с поддельным токеном — unauthenticated', async () => {
  const { call } = setup();
  let r = await call('enterBoard', { boardId: 'b1' }, null);
  assert.equal(r.status, 401);
  assert.equal(r.body.error.status, 'unauthenticated');
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  r = await call('enterBoard', { boardId: 'b1' }, 'u1', { token: idToken('u1', {}, other.privateKey) });
  assert.equal(r.body.error.status, 'unauthenticated');
  r = await call('enterBoard', { boardId: 'b1' }, 'u1', { token: idToken('u1', { aud: 'other-project' }) });
  assert.equal(r.body.error.status, 'unauthenticated');
  r = await call('enterBoard', { boardId: 'b1' }, 'u1', { token: idToken('u1', { exp: Math.floor(Date.now() / 1000) - 5 }) });
  assert.equal(r.body.error.status, 'unauthenticated');
});

test('неизвестная операция — 404', async () => {
  const { call } = setup();
  const r = await call('__proto__', {});
  assert.equal(r.status, 404);
});

test('verifyIdToken возвращает uid', async () => {
  const { fetchImpl } = setup();
  const t = await verifyIdToken(idToken('abc'), PROJECT, fetchImpl);
  assert.equal(t.uid, 'abc');
});

test('сервисный аккаунт: подписанный JWT уходит в Google', async () => {
  const { g, call } = setup();
  g.put('boards/b1', { owner: 'u1', members: ['u1'], users: {} });
  await call('enterBoard', { boardId: 'b1' });
  assert.ok(g.state.lastAssertion && g.state.lastAssertion.split('.').length === 3);
  const claims = JSON.parse(Buffer.from(g.state.lastAssertion.split('.')[1], 'base64url').toString());
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit');
});

test('нет ключа сервера — понятная ошибка', async () => {
  const { call, env } = setup();
  const r = await call('enterBoard', { boardId: 'b1' }, 'u1', { env: { ...env, FIREBASE_SERVICE_ACCOUNT: '' } });
  assert.equal(r.body.error.status, 'internal');
  assert.match(r.body.error.message, /FIREBASE_SERVICE_ACCOUNT/);
});

// ---------- запись ----------
test('buildWrite: merge с вложенным удалением и increment', () => {
  const w = buildWrite('x/doc', { attempts: { u1: FV.delete() }, coins: FV.increment(5), hash: 'h' }, 'merge');
  assert.deepEqual(w.updateMask.fieldPaths.sort(), ['attempts.u1', 'hash']);
  assert.equal(w.updateTransforms[0].fieldPath, 'coins');
  const u = buildWrite('x/doc', { 'users.ab-c': { role: 'editor' } }, 'update');
  assert.deepEqual(u.updateMask.fieldPaths, ['users.`ab-c`']);
  assert.deepEqual(u.currentDocument, { exists: true });
});

test('транзакция повторяется при конфликте (ABORTED)', async () => {
  const { g, call } = setup({ abortCommits: 2 });
  g.put('boards/b1', { owner: 'owner', members: ['owner'], users: {} });
  const r = await call('enterBoard', { boardId: 'b1' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(g.read('boards/b1').members, ['owner', 'u1']);
});

test('пароли: pbkdf2 хэш и проверка', async () => {
  const h = await hashPassword('секрет');
  assert.match(h, /^pbkdf2\$100000\$/);
  assert.equal(await verifyPassword('секрет', h), true);
  assert.equal(await verifyPassword('секреТ', h), false);
});

test('enterBoard: пароль, блокировка, разблокировка, вступление и лимит', async () => {
  const { g, call } = setup();
  g.put('users/owner', { plan: 'free' });
  g.put('users/u1', { name: 'Гость' });
  g.put('boards/b1', { owner: 'owner', title: 'Доска', members: ['owner'], users: { owner: { name: 'Хозяин', role: 'owner' } } });

  let r = await call('setBoardPassword', { boardId: 'b1', password: 'qwerty' }, 'u1');
  assert.equal(r.body.error.status, 'permission-denied');
  g.put('boards/b1/unlocks/old', { expiresAt: { __ts: Date.now() + 1000 } });
  r = await call('setBoardPassword', { boardId: 'b1', password: 'qwerty' }, 'owner');
  assert.equal(r.body.result.hasPassword, true);
  assert.equal(g.read('boards/b1').hasPassword, true);
  assert.equal(g.has('boards/b1/unlocks/old'), false);
  assert.match(g.read('board_secrets/b1').hash, /^pbkdf2\$/);

  r = await call('enterBoard', { boardId: 'b1' });
  assert.equal(r.body.result.status, 'password_required');
  assert.equal(r.body.result.preview.owner.name, 'Хозяин');

  for (let i = 0; i < 5; i++) {
    r = await call('enterBoard', { boardId: 'b1', password: 'nope' });
    assert.equal(r.body.error.message, 'wrong_password');
  }
  r = await call('enterBoard', { boardId: 'b1', password: 'qwerty' });
  assert.equal(r.body.error.status, 'resource-exhausted');

  g.put('board_secrets/b1', { ...g.read('board_secrets/b1'), attempts: {} });
  r = await call('enterBoard', { boardId: 'b1', password: 'qwerty', role: 'viewer' });
  assert.equal(r.body.result.status, 'joined');
  const board = g.read('boards/b1');
  assert.deepEqual(board.members, ['owner', 'u1']);
  assert.equal(board.users.u1.role, 'viewer');
  assert.equal(board.users.owner.name, 'Хозяин');
  assert.ok(g.read('boards/b1/unlocks/u1').expiresAt > Date.now() + 11 * 3600e3);

  // участников можно приглашать без ограничений
  g.put('boards/b2', { owner: 'owner', members: ['owner', 'x', 'y', 'z'], users: {} });
  r = await call('enterBoard', { boardId: 'b2' });
  assert.equal(r.body.result.status, 'joined');

  r = await call('setBoardPassword', { boardId: 'b1', password: '' }, 'owner');
  assert.equal(g.has('board_secrets/b1'), false);
  assert.equal(g.read('boards/b1').hasPassword, false);
});

test('enterBoard: старый пароль в открытом виде переносится в хэш', async () => {
  const { g, call } = setup();
  g.put('users/owner', { plan: 'pro' });
  g.put('boards/b9', { owner: 'owner', members: ['owner'], users: {}, password: '1234' });
  const r = await call('enterBoard', { boardId: 'b9', password: '1234' });
  assert.equal(r.body.result.status, 'joined');
  assert.equal('password' in g.read('boards/b9'), false);
  assert.equal(g.read('boards/b9').hasPassword, true);
  assert.equal(await verifyPassword('1234', g.read('board_secrets/b9').hash), true);
  const r2 = await call('enterBoard', { boardId: 'missing' });
  assert.equal(r2.body.error.status, 'not-found');
  const r3 = await call('enterBoard', { boardId: '../x' });
  assert.equal(r3.body.error.status, 'invalid-argument');
});

test('чат: «одно скачивание» удаляет любой участник, временные файлы очищаются после срока', async () => {
  const { g, call } = setup();
  g.put('boards/b1', { owner: 'owner', members: ['owner', 'u1'], users: {} });
  g.put('boards/b1/chat/m1', { text: '', user: { id: 'owner' }, attachment: { type: 'file', url: 'data:a', name: 'a.pdf', retention: 'burn' } });
  g.put('boards/b1/chat/m2', { text: 'привет', user: { id: 'owner' } });

  let r = await call('burnChatFile', { boardId: 'b1', msgId: 'm1' }, 'stranger');
  assert.equal(r.body.error.status, 'permission-denied');
  r = await call('burnChatFile', { boardId: 'b1', msgId: 'm2' }, 'u1');
  assert.equal(r.body.error.status, 'failed-precondition');
  assert.equal(g.has('boards/b1/chat/m2'), true);
  r = await call('burnChatFile', { boardId: 'b1', msgId: 'm1' }, 'u1');
  assert.equal(r.body.result.deleted, true);
  assert.equal(g.has('boards/b1/chat/m1'), false);
  r = await call('burnChatFile', { boardId: 'b1', msgId: 'm1' }, 'u1');
  assert.equal(r.body.result.deleted, false);
  r = await call('burnChatFile', { boardId: 'b1', msgId: '../x' }, 'u1');
  assert.equal(r.body.error.status, 'invalid-argument');

  const past = Date.now() - 1000, future = Date.now() + 864e5;
  g.put('boards/b1/chat/f1', { user: { id: 'owner' }, attachment: { type: 'file', url: 'data:x', name: 'old.txt', size: '1.0 KB', retention: '1day', expiresAt: past } });
  g.put('boards/b1/chat/f2', { user: { id: 'owner' }, attachment: { type: 'file', url: 'data:y', name: 'new.txt', size: '2.0 KB', retention: '7days', expiresAt: future } });
  r = await call('purgeExpiredChatFiles', { boardId: 'b1', msgIds: ['f1', 'f2', 'm2', 'nope'] }, 'stranger');
  assert.equal(r.body.error.status, 'permission-denied');
  r = await call('purgeExpiredChatFiles', { boardId: 'b1', msgIds: ['f1', 'f2', 'm2', 'nope'] }, 'u1');
  assert.equal(r.body.result.purged, 1);
  const f1 = g.read('boards/b1/chat/f1');
  assert.equal(f1.attachment.url, undefined);
  assert.equal(f1.attachment.expired, true);
  assert.equal(f1.attachment.name, 'old.txt');
  assert.equal(f1.user.id, 'owner');
  assert.equal(g.read('boards/b1/chat/f2').attachment.url, 'data:y');
  r = await call('purgeExpiredChatFiles', { boardId: 'b1', msgIds: ['f1'] }, 'u1');
  assert.equal(r.body.result.purged, 0);

  // проект с паролем: без разблокировки участник не может
  g.put('boards/b2', { owner: 'owner', members: ['owner', 'u1'], users: {}, hasPassword: true });
  g.put('boards/b2/chat/x', { attachment: { type: 'file', url: 'u', retention: 'burn' } });
  r = await call('burnChatFile', { boardId: 'b2', msgId: 'x' }, 'u1');
  assert.equal(r.body.error.status, 'permission-denied');
  g.put('boards/b2/unlocks/u1', { expiresAt: { __ts: Date.now() + 3600e3 } });
  r = await call('burnChatFile', { boardId: 'b2', msgId: 'x' }, 'u1');
  assert.equal(r.body.result.deleted, true);
});

test('deleteBoard: владелец удаляет проект вместе со всеми данными', async () => {
  const { g, call } = setup();
  g.put('boards/b1', { owner: 'owner', members: ['owner', 'u1'], users: {} });
  for (let i = 0; i < 5; i++) g.put(`boards/b1/cards/c${i}`, { title: 'Задача ' + i });
  g.put('boards/b1/chat/m1', { text: 'a' });
  g.put('boards/b1/presence/u1', { lastActive: 1 });
  g.put('boards/b1/activity/a1', { text: 'x' });
  g.put('boards/b1/unlocks/u1', { expiresAt: { __ts: Date.now() } });
  g.put('board_secrets/b1', { hash: 'h' });
  g.put('boards/b2', { owner: 'other', members: ['other'] });
  g.put('boards/b2/cards/c1', { title: 'чужое' });

  let r = await call('deleteBoard', { boardId: 'b1' }, 'u1');
  assert.equal(r.body.error.status, 'permission-denied');
  assert.equal(g.has('boards/b1'), true);
  r = await call('deleteBoard', { boardId: 'b1' }, 'owner');
  assert.equal(r.body.result.deleted, true);
  assert.equal(r.body.result.removed, 9);
  for (const p of ['boards/b1', 'boards/b1/cards/c0', 'boards/b1/cards/c4', 'boards/b1/chat/m1', 'boards/b1/presence/u1', 'boards/b1/activity/a1', 'boards/b1/unlocks/u1', 'board_secrets/b1']) {
    assert.equal(g.has(p), false, p);
  }
  assert.equal(g.has('boards/b2/cards/c1'), true);
  r = await call('deleteBoard', { boardId: 'b1' }, 'owner');
  assert.equal(r.body.result.deleted, false);
});

test('deleteBoard: стирает и CRM с клиентами и историей, рабочие дни, обучения с публичной ссылкой, кабинеты, игры, созвоны', async () => {
  const { g, call } = setup();
  g.put('boards/b1', { owner: 'owner', members: ['owner'], users: {} });
  const paths = [
    'boards/b1/crms/crm1', 'boards/b1/crms/crm1/clients/k1', 'boards/b1/crms/crm1/clients/k1/events/e1',
    'boards/b1/crms/crm1/clients/k2', 'boards/b1/days/owner_2026-12-19', 'boards/b1/trainings/t1',
    'boards/b1/cabinets/owner', 'boards/b1/games/gm1', 'boards/b1/meets/mt1',
  ];
  for (const p of paths) g.put(p, p.endsWith('t1') ? { title: 'Обучение', publicId: 'pub1' } : { x: 1 });
  g.put('public_trainings/pub1', { title: 'Обучение' });
  g.put('boards/b2/crms/c9/clients/k9', { name: 'чужой' });
  const r = await call('deleteBoard', { boardId: 'b1' }, 'owner');
  assert.equal(r.body.result.deleted, true);
  assert.equal(r.body.result.removed, paths.length);
  for (const p of [...paths, 'boards/b1', 'public_trainings/pub1']) assert.equal(g.has(p), false, p);
  assert.equal(g.has('boards/b2/crms/c9/clients/k9'), true);
});

// ---------- модерация ----------
test('adminModerate: только администратор', async () => {
  const { g, call } = setup();
  g.put('boards/b1', { owner: 'u1', members: ['u1'], users: {} });
  let r = await call('adminModerate', { action: 'deleteBoard', boardId: 'b1', reason: 'нарушение' }, 'u2', { token: idToken('u2', { email: 'x@y.z', email_verified: true }) });
  assert.equal(r.body.error.status, 'permission-denied');
  r = await call('adminModerate', { action: 'deleteBoard', boardId: 'b1', reason: 'нарушение' }, 'a1', { token: idToken('a1', { email: 'uajerryua@gmail.com', email_verified: false }) });
  assert.equal(r.body.error.status, 'permission-denied');
  g.put('system/admins', { emails: ['mod@blocko.cloud'] });
  r = await call('adminModerate', { action: 'deleteBoard', boardId: 'b1', reason: '' }, 'a2', { token: idToken('a2', { email: 'MOD@blocko.cloud', email_verified: true }) });
  assert.equal(r.body.error.status, 'invalid-argument'); // без причины нельзя
  assert.ok(g.read('boards/b1'));
});

test('adminModerate: блокировка, убрать участников, удалить доску, разблокировать', async () => {
  const { g, call } = setup();
  const admin = { token: idToken('adm', { email: 'uajerryua@gmail.com', email_verified: true }) };
  g.put('users/bad', { name: 'Bad', email: 'Bad@Mail.com' });
  g.put('users/u3', { name: 'U3', email: 'u3@mail.com' });
  g.put('boards/b1', { owner: 'bad', members: ['bad', 'u2', 'u3'], users: { bad: { role: 'owner' }, u2: { role: 'editor' }, u3: { role: 'viewer' } } });
  g.put('boards/b2', { owner: 'u9', members: ['u9', 'bad'], users: { u9: { role: 'owner' }, bad: { role: 'editor' } } });
  g.put('boards/b1/cards/c1', { title: 'x' });
  g.put('boards/b1/presence/u2', { lastActive: 1 });

  // убрать участников доски (кроме владельца)
  let r = await call('adminModerate', { action: 'removeMembers', boardId: 'b1', reason: 'жалоба' }, 'adm', admin);
  assert.deepEqual(r.body.result.removed, ['u2', 'u3']);
  assert.deepEqual(g.read('boards/b1').members, ['bad']);
  assert.deepEqual(Object.keys(g.read('boards/b1').users), ['bad']);
  assert.equal(g.read('boards/b1/presence/u2'), null);

  // заблокированный пользователь пропадает из чужих досок, вход в аккаунт отключён
  r = await call('adminModerate', { action: 'ban', uid: 'bad', reason: 'незаконный контент' }, 'adm', admin);
  const res = r.body.result.banned[0];
  assert.equal(res.email, 'bad@mail.com');
  assert.equal(res.authDisabled, true);
  assert.deepEqual(res.ownedBoards, ['b1']);
  assert.ok(g.read('banned/bad'));
  assert.ok(g.read('banned_emails/bad@mail.com'));
  assert.deepEqual(g.read('boards/b2').members, ['u9']);
  assert.deepEqual(g.state.authUpdates.at(-1), { localId: 'bad', disableUser: true });

  // заблокированный не может пользоваться сервером
  r = await call('enterBoard', { boardId: 'b2' }, 'bad');
  assert.equal(r.body.error.status, 'permission-denied');

  // администратора заблокировать нельзя
  g.put('users/adm', { email: 'uajerryua@gmail.com' });
  r = await call('adminModerate', { action: 'ban', uid: 'adm', reason: 'тест' }, 'adm', admin);
  assert.equal(r.body.error.status, 'failed-precondition');

  // удалить доску целиком и заблокировать выбранного участника
  r = await call('adminModerate', { action: 'deleteBoard', boardId: 'b1', reason: 'закрыто за нарушение', banUids: ['u3'] }, 'adm', admin);
  assert.equal(r.body.result.deleted, true);
  assert.equal(g.read('boards/b1'), null);
  assert.equal(g.read('boards/b1/cards/c1'), null);
  assert.ok(g.read('banned/u3'));

  // разблокировка
  r = await call('adminModerate', { action: 'unban', uid: 'bad' }, 'adm', admin);
  assert.equal(r.body.result.unbanned, 'bad');
  assert.equal(g.read('banned/bad'), null);
  assert.equal(g.read('banned_emails/bad@mail.com'), null);
  assert.equal(g.read('users/bad').isBanned, false);
  assert.deepEqual(g.state.authUpdates.at(-1), { localId: 'bad', disableUser: false });

  assert.ok(g.paths().some((k) => k.startsWith('system_logs/')));
});
