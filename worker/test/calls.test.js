// Видеозвонки (JaaS): пропуск только участникам, ведущие — владелец и редакторы, подпись RS256.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { setup } from './helpers.js';
import { roomFor } from '../src/calls.js';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const APP = 'vpaas-magic-cookie-0123456789abcdef';

function callsSetup(pemType = 'pkcs8', kid = 'abc123') {
  const t = setup();
  t.env.JAAS_APP_ID = APP;
  t.env.JAAS_KID = kid;
  t.env.JAAS_PRIVATE_KEY = keys.privateKey.export({ type: pemType, format: 'pem' });
  t.g.put('boards/b1', {
    owner: 'u1', members: ['u2', 'u3'], title: 'Проект',
    users: { u1: { name: 'Евгений', avatar: 'https://x.test/a.png', role: 'owner' }, u2: { name: 'Анна', role: 'editor' }, u3: { name: 'Олег', role: 'viewer' } },
  });
  return t;
}

const parts = (jwt) => jwt.split('.');
const decode = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
const verifies = (jwt) => {
  const [h, p, s] = parts(jwt);
  return createVerify('RSA-SHA256').update(`${h}.${p}`).verify(keys.publicKey, Buffer.from(s, 'base64url'));
};

test('без ключей JaaS: «звонки ещё не подключены», статус ready=false', async () => {
  const t = setup();
  t.g.put('boards/b1', { owner: 'u1', members: [] });
  const r = await t.call('callToken', { boardId: 'b1' });
  assert.equal(r.body.error.status, 'failed-precondition');
  assert.match(r.body.error.message, /не подключены/);
  const s = await t.call('callsStatus', {});
  assert.deepEqual(s.body.result, { ready: false });
});

test('владелец получает подписанный пропуск ведущего в комнату проекта', async () => {
  const t = callsSetup();
  const r = await t.call('callToken', { boardId: 'b1' }, 'u1');
  const res = r.body.result;
  assert.equal(res.domain, '8x8.vc');
  assert.equal(res.room, await roomFor('b1'));
  assert.match(res.room, /^b[0-9a-f]{24}$/);
  assert.equal(res.roomName, `${APP}/${res.room}`);
  assert.equal(res.moderator, true);
  assert.ok(verifies(res.jwt));
  const head = decode(parts(res.jwt)[0]);
  assert.deepEqual(head, { alg: 'RS256', kid: `${APP}/abc123`, typ: 'JWT' });
  const p = decode(parts(res.jwt)[1]);
  assert.equal(p.aud, 'jitsi'); assert.equal(p.iss, 'chat'); assert.equal(p.sub, APP); assert.equal(p.room, res.room);
  assert.deepEqual(p.context.user, { id: 'u1', name: 'Евгений', avatar: 'https://x.test/a.png', moderator: 'true' });
  assert.equal(p.context.features.recording, 'false');
  assert.ok(p.exp - p.iat === 3 * 3600);
  const s = await t.call('callsStatus', {});
  assert.deepEqual(s.body.result, { ready: true });
});

test('редактор — ведущий, зритель — участник, чужой — отказ', async () => {
  const t = callsSetup();
  const ed = await t.call('callToken', { boardId: 'b1' }, 'u2');
  assert.equal(ed.body.result.moderator, true);
  const vw = await t.call('callToken', { boardId: 'b1' }, 'u3');
  assert.equal(vw.body.result.moderator, false);
  assert.equal(decode(parts(vw.body.result.jwt)[1]).context.user.moderator, 'false');
  assert.equal(ed.body.result.room, vw.body.result.room);
  const out = await t.call('callToken', { boardId: 'b1' }, 'u9');
  assert.equal(out.body.error.status, 'permission-denied');
  const none = await t.call('callToken', { boardId: 'nope' }, 'u1');
  assert.equal(none.body.error.status, 'not-found');
  const bad = await t.call('callToken', { boardId: '../x' }, 'u1');
  assert.equal(bad.body.error.status, 'invalid-argument');
});

test('ключ в формате PKCS#1 и полный kid «AppID/ключ» тоже работают', async () => {
  const t = callsSetup('pkcs1', `${APP}/zz9`);
  const r = await t.call('callToken', { boardId: 'b1' }, 'u1');
  assert.ok(verifies(r.body.result.jwt));
  assert.equal(decode(parts(r.body.result.jwt)[0]).kid, `${APP}/zz9`);
});

test('испорченный ключ — понятная ошибка', async () => {
  const t = callsSetup();
  t.env.JAAS_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----';
  const r = await t.call('callToken', { boardId: 'b1' }, 'u1');
  assert.equal(r.body.error.status, 'failed-precondition');
  assert.match(r.body.error.message, /JAAS_PRIVATE_KEY/);
});
