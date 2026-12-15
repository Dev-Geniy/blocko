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

// ---------- «Позвать команду» ----------
import { webcrypto } from 'node:crypto';

async function vapidEnv() {
  const k = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await webcrypto.subtle.exportKey('jwk', k.privateKey);
  const pub = Buffer.from(await webcrypto.subtle.exportKey('raw', k.publicKey)).toString('base64url');
  return { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: jwk.d };
}
async function fakeSub(endpoint) {
  const ua = await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const p256dh = Buffer.from(await webcrypto.subtle.exportKey('raw', ua.publicKey)).toString('base64url');
  return { endpoint, p256dh, auth: Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString('base64url') };
}

async function inviteSetup() {
  const sent = { push: [], tg: [] };
  const t = setup({
    extraFetch: async (url, init) => {
      if (url.startsWith('https://push.example/')) { sent.push.push(url); return new Response(null, { status: 201 }); }
      const m = /^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage$/.exec(url);
      if (m) { sent.tg.push(JSON.parse(init.body)); return new Response('{"ok":true,"result":{}}'); }
      return null;
    },
  });
  Object.assign(t.env, { JAAS_APP_ID: APP, JAAS_KID: 'k', JAAS_PRIVATE_KEY: keys.privateKey.export({ type: 'pkcs8', format: 'pem' }), TELEGRAM_BOT_TOKEN: '123:abc' }, await vapidEnv());
  t.g.put('boards/b1', {
    owner: 'u1', members: ['u2', 'u3', 'u4'], title: 'Ремонт',
    users: { u1: { name: 'Евгений', role: 'owner' }, u2: { name: 'Анна', role: 'editor' }, u3: { name: 'Олег', role: 'viewer' }, u4: { name: 'Ира', role: 'editor' } },
  });
  t.g.put('reminders/u2', { push: true, subs: [await fakeSub('https://push.example/u2')], email: true, emailAddr: 'anna@example.com' });
  t.g.put('reminders/u3', { tg: { chatId: 777 } });
  t.g.put('reminders/u4', { push: true, subs: [await fakeSub('https://push.example/u4')] });
  return { t, sent };
}

test('«Позвать»: пуш и Telegram всем, кроме себя и тех, кто уже в созвоне; письма нет', async () => {
  const { t, sent } = await inviteSetup();
  t.g.put('boards/b1/presence/u4', { callAt: Date.now() - 20000 }); // Ира уже в созвоне
  const r = await t.call('callInvite', { boardId: 'b1' });
  assert.deepEqual(r.body.result, { notified: 2, inCall: 1, total: 3 });
  assert.deepEqual(sent.push, ['https://push.example/u2']);
  assert.equal(sent.tg.length, 1);
  assert.equal(sent.tg[0].chat_id, '777');
  assert.match(sent.tg[0].text, /Евгений зовёт на созвон/);
  assert.equal(sent.tg[0].reply_markup.inline_keyboard[0][0].text, 'Присоединиться');
  assert.equal(sent.tg[0].reply_markup.inline_keyboard[0][0].url, 'https://blocko.cloud/board.html?b=b1&call=1');
});

test('«Позвать»: только выбранных, не чаще раза в 2 минуты, чужим нельзя', async () => {
  const { t, sent } = await inviteSetup();
  let r = await t.call('callInvite', { boardId: 'b1', to: ['u2', 'u9'] }, 'u3');
  assert.deepEqual(r.body.result, { notified: 1, inCall: 0, total: 1 });
  assert.equal(sent.push.length, 1);
  assert.equal(sent.tg.length, 0);
  r = await t.call('callInvite', { boardId: 'b1' }, 'u3');
  assert.equal(r.body.result.tooSoon, true);
  assert.ok(r.body.result.waitS > 60 && r.body.result.waitS <= 120);
  assert.equal(sent.push.length, 1);
  r = await t.call('callInvite', { boardId: 'b1' }, 'u7');
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('callInvite', { boardId: 'nope' });
  assert.equal(r.body.error.status, 'not-found');
  delete t.env.JAAS_APP_ID;
  r = await t.call('callInvite', { boardId: 'b1' }, 'u2');
  assert.equal(r.body.error.status, 'failed-precondition');
});

test('«Позвать» по задаче: в тексте задача, ссылка открывает её и созвон; задача в архиве — просто созвон', async () => {
  const { t, sent } = await inviteSetup();
  t.g.put('boards/b1/cards/k1', { title: 'Смета  на\nкухню' });
  t.g.put('boards/b1/cards/k2', { title: 'Старое', archived: true });
  let r = await t.call('callInvite', { boardId: 'b1', to: ['u3'], cardId: 'k1' });
  assert.equal(r.body.result.notified, 1);
  assert.match(sent.tg[0].text, /По задаче «Смета на кухню» · Ремонт/);
  assert.equal(sent.tg[0].reply_markup.inline_keyboard[0][0].url, 'https://blocko.cloud/board.html?b=b1&c=k1&call=1');
  r = await t.call('callInvite', { boardId: 'b1', to: ['u3'], cardId: 'k2' }, 'u2');
  assert.equal(r.body.result.notified, 1);
  assert.match(sent.tg[1].text, /Ремонт · нажмите/);
  assert.equal(sent.tg[1].reply_markup.inline_keyboard[0][0].url, 'https://blocko.cloud/board.html?b=b1&call=1');
});
