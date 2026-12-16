// Видеозвонки: Cloudflare Realtime (SFU) через сервер, TURN для 1 на 1, счёт минут видео и лимиты.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { periodKey, videoAllowance, resetIceCache } from '../src/calls.js';

/** Поддельный Cloudflare Realtime: запоминает запросы, выдаёт сессии и ответы */
function rtcSetup({ sfu = true, turn = false } = {}) {
  const rtc = [];
  let n = 0;
  const t = setup({
    extraFetch: async (url, init) => {
      if (!url.startsWith('https://rtc.live.cloudflare.com/v1/')) return null;
      const body = init && init.body ? JSON.parse(init.body) : null;
      rtc.push({ url, method: init.method, auth: init.headers.Authorization, body });
      if (url.includes('/turn/keys/')) {
        return new Response(JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' }] }), { status: 201 });
      }
      if (url.endsWith('/sessions/new')) return new Response(JSON.stringify({ sessionId: `sess${++n}abcdef` }), { status: 201 });
      if (url.endsWith('/tracks/new')) {
        const remote = body.tracks[0].location === 'remote';
        return new Response(JSON.stringify({
          requiresImmediateRenegotiation: remote,
          sessionDescription: { type: remote ? 'offer' : 'answer', sdp: 'v=0 x' },
          tracks: body.tracks.map((x, i) => ({ ...x, mid: x.mid || String(i) })),
        }));
      }
      if (url.endsWith('/renegotiate')) return new Response(JSON.stringify({}));
      if (url.endsWith('/tracks/close')) return new Response(JSON.stringify({ tracks: [] }));
      return new Response('{}', { status: 404 });
    },
  });
  if (sfu) Object.assign(t.env, { CF_REALTIME_APP_ID: 'app1', CF_REALTIME_APP_SECRET: 'sec1' });
  if (turn) Object.assign(t.env, { CF_TURN_KEY_ID: 'key1', CF_TURN_KEY_TOKEN: 'tok1' });
  t.g.put('boards/b1', {
    owner: 'u1', members: ['u2', 'u3'], title: 'Проект',
    users: { u1: { name: 'Евгений', role: 'owner' }, u2: { name: 'Анна', role: 'editor' }, u3: { name: 'Олег', role: 'viewer' } },
  });
  t.g.put('boards/b2', { owner: 'u9', members: ['u8'], title: 'Чужой' });
  return { t, rtc };
}
const OFFER = { type: 'offer', sdp: 'v=0 offer' };

test('статус: без ключей групповые звонки выключены, 1 на 1 есть всегда', async () => {
  const { t } = rtcSetup({ sfu: false });
  const s = await t.call('callsStatus', {});
  assert.deepEqual(s.body.result, { ready: false, sfu: false, turn: false, p2p: true });
  const r = await t.call('callSfu', { scope: 'b:b1', op: 'new' });
  assert.equal(r.body.error.status, 'failed-precondition');
  const { t: t2 } = rtcSetup({ turn: true });
  assert.deepEqual((await t2.call('callsStatus', {})).body.result, { ready: true, sfu: true, turn: true, p2p: true });
});

test('ICE: без TURN — только STUN; с TURN — адреса Cloudflare, ключ TURN не уходит на сайт', async () => {
  resetIceCache();
  const a = rtcSetup();
  const r1 = await a.t.call('callIce', {});
  assert.equal(r1.body.result.turn, false);
  assert.deepEqual(r1.body.result.iceServers, [{ urls: ['stun:stun.cloudflare.com:3478'] }]);
  const b = rtcSetup({ turn: true });
  const r2 = await b.t.call('callIce', {});
  assert.equal(r2.body.result.turn, true);
  assert.equal(r2.body.result.iceServers[1].username, 'u');
  assert.equal(b.rtc[0].url, 'https://rtc.live.cloudflare.com/v1/turn/keys/key1/credentials/generate-ice-servers');
  assert.equal(b.rtc[0].auth, 'Bearer tok1');
  assert.ok(!JSON.stringify(r2.body).includes('tok1'));
  await b.t.call('callIce', {});
  assert.equal(b.rtc.length, 1); // второй раз — из памяти
  resetIceCache();
});

test('SFU: участник открывает сессию, шлёт свои дорожки и забирает чужие из того же звонка', async () => {
  const { t, rtc } = rtcSetup();
  const a = (await t.call('callSfu', { scope: 'b:b1', op: 'new' }, 'u1')).body.result.sessionId;
  const b = (await t.call('callSfu', { scope: 'b:b1', op: 'new' }, 'u2')).body.result.sessionId;
  assert.ok(a && b && a !== b);
  assert.equal(rtc[0].url, 'https://rtc.live.cloudflare.com/v1/apps/app1/sessions/new');
  assert.equal(rtc[0].auth, 'Bearer sec1');
  assert.deepEqual(t.g.read(`call_sessions/${a}`).scope, 'b:b1');
  const push = await t.call('callSfu', { scope: 'b:b1', op: 'push', sessionId: a, sessionDescription: OFFER, tracks: [{ mid: '0', trackName: 'u1-mic' }, { mid: '1', trackName: 'u1-cam' }] }, 'u1');
  assert.equal(push.body.result.sessionDescription.type, 'answer');
  assert.deepEqual(rtc.at(-1).body.tracks, [{ location: 'local', mid: '0', trackName: 'u1-mic' }, { location: 'local', mid: '1', trackName: 'u1-cam' }]);
  const pull = await t.call('callSfu', { scope: 'b:b1', op: 'pull', sessionId: b, tracks: [{ sessionId: a, trackName: 'u1-cam' }] }, 'u2');
  assert.equal(pull.body.result.requiresImmediateRenegotiation, true);
  assert.deepEqual(rtc.at(-1).body, { tracks: [{ location: 'remote', sessionId: a, trackName: 'u1-cam' }] });
  const ren = await t.call('callSfu', { scope: 'b:b1', op: 'renegotiate', sessionId: b, sessionDescription: { type: 'answer', sdp: 'v=0 a' } }, 'u2');
  assert.ok(ren.body.result);
  assert.equal(rtc.at(-1).method, 'PUT');
  const cl = await t.call('callSfu', { scope: 'b:b1', op: 'close', sessionId: a, tracks: [{ mid: '1' }] }, 'u1');
  assert.ok(cl.body.result);
  assert.deepEqual(rtc.at(-1).body, { tracks: [{ mid: '1' }], force: true });
});

test('SFU: чужую сессию, чужие дорожки и чужой проект трогать нельзя', async () => {
  const { t } = rtcSetup();
  const a = (await t.call('callSfu', { scope: 'b:b1', op: 'new' }, 'u1')).body.result.sessionId;
  const b = (await t.call('callSfu', { scope: 'b:b1', op: 'new' }, 'u2')).body.result.sessionId;
  // Чужой проект
  assert.equal((await t.call('callSfu', { scope: 'b:b2', op: 'new' }, 'u1')).body.error.status, 'permission-denied');
  // Чужая сессия
  const s1 = await t.call('callSfu', { scope: 'b:b1', op: 'push', sessionId: a, sessionDescription: OFFER, tracks: [{ mid: '0', trackName: 'u2-mic' }] }, 'u2');
  assert.equal(s1.body.error.status, 'permission-denied');
  // Дорожка под чужим именем в своей сессии
  const s2 = await t.call('callSfu', { scope: 'b:b1', op: 'push', sessionId: b, sessionDescription: OFFER, tracks: [{ mid: '0', trackName: 'u1-mic' }] }, 'u2');
  assert.equal(s2.body.error.status, 'invalid-argument');
  // Дорожка из другого звонка
  const t9 = t.g; t9.put('call_sessions/othersess99', { uid: 'u9', scope: 'b:b2', at: 1 });
  const s3 = await t.call('callSfu', { scope: 'b:b1', op: 'pull', sessionId: b, tracks: [{ sessionId: 'othersess99', trackName: 'u9-cam' }] }, 'u2');
  assert.equal(s3.body.error.status, 'permission-denied');
  // Мусор
  assert.equal((await t.call('callSfu', { scope: 'x:b1', op: 'new' }, 'u1')).body.error.status, 'invalid-argument');
  assert.equal((await t.call('callSfu', { scope: 'b:b1', op: 'push', sessionId: a, sessionDescription: { type: 'offer', sdp: '' }, tracks: [{ mid: '0', trackName: 'u1-mic' }] }, 'u1')).body.error.status, 'invalid-argument');
  assert.equal((await t.call('callSfu', { scope: 'b:b1', op: 'boom', sessionId: a }, 'u1')).body.error.status, 'invalid-argument');
});

test('периоды: неделя с понедельника по Киеву, месяц — календарный', () => {
  // Пн 14.12.2026 00:30 по Киеву = Вс 13.12 22:30 UTC
  assert.equal(periodKey('week', Date.parse('2026-12-13T22:30:00Z')), 'w2026-12-14');
  // Вс 13.12.2026 23:30 по Киеву — ещё прошлая неделя
  assert.equal(periodKey('week', Date.parse('2026-12-13T21:30:00Z')), 'w2026-12-07');
  assert.equal(periodKey('week', Date.parse('2026-12-20T12:00:00Z')), 'w2026-12-14');
  assert.equal(periodKey('month', Date.parse('2026-12-31T22:30:00Z')), 'm2027-01');
  const now = Date.parse('2026-12-16T10:00:00Z');
  assert.deepEqual(videoAllowance(null, now), { plan: 'free', period: 'w2026-12-14', limit: 60 });
  assert.deepEqual(videoAllowance({ plan: 'team', paidUntil: now + 1e9 }, now), { plan: 'team', period: 'm2026-12', limit: 1200 });
  assert.deepEqual(videoAllowance({ plan: 'team', paidUntil: now + 1e9, packs: { video20: 2 } }, now), { plan: 'team', period: 'm2026-12', limit: 3600 });
  assert.equal(videoAllowance({ plan: 'team', paidUntil: now - 1 }, now).plan, 'free');
});

test('минуты видео: идут, когда двое и есть камера; от звонка — не чаще раза в минуту; кончились — камеру не пускаем', async () => {
  const { t } = rtcSetup();
  // Один в звонке или без камеры — не считаем
  let r = await t.call('callBeat', { scope: 'b:b1', video: true, people: 1 }, 'u1');
  assert.equal(r.body.result.used, 0);
  r = await t.call('callBeat', { scope: 'b:b1', video: false, people: 3 }, 'u1');
  assert.equal(r.body.result.used, 0);
  r = await t.call('callBeat', { scope: 'b:b1', video: true, people: 2 }, 'u1');
  assert.equal(r.body.result.used, 1);
  assert.equal(r.body.result.limit, 60);
  // Второй участник в ту же минуту — не удваивает
  r = await t.call('callBeat', { scope: 'b:b1', video: true, people: 2 }, 'u2');
  assert.equal(r.body.result.used, 1);
  const usage = t.g.read('call_usage/u1');
  assert.equal(usage.minutes, 1);
  // Почти кончилось — предупреждение; кончилось — камера не проходит, голос проходит
  t.g.put('call_usage/u1', { ...usage, minutes: 52 });
  r = await t.call('callBeat', { scope: 'b:b1', tick: false }, 'u2');
  assert.equal(r.body.result.warn, true);
  assert.equal(r.body.result.left, 8);
  t.g.put('call_usage/u1', { ...usage, minutes: 60 });
  r = await t.call('callBeat', { scope: 'b:b1', tick: false }, 'u2');
  assert.equal(r.body.result.over, true);
  const sid = (await t.call('callSfu', { scope: 'b:b1', op: 'new' }, 'u2')).body.result.sessionId;
  const cam = await t.call('callSfu', { scope: 'b:b1', op: 'push', sessionId: sid, sessionDescription: OFFER, tracks: [{ mid: '1', trackName: 'u2-cam' }] }, 'u2');
  assert.equal(cam.body.error.status, 'resource-exhausted');
  const mic = await t.call('callSfu', { scope: 'b:b1', op: 'push', sessionId: sid, sessionDescription: OFFER, tracks: [{ mid: '0', trackName: 'u2-mic' }] }, 'u2');
  assert.ok(mic.body.result);
  // Чужой проект — нельзя
  assert.equal((await t.call('callBeat', { scope: 'b:b2', video: true, people: 2 }, 'u1')).body.error.status, 'permission-denied');
});

test('новая неделя — счётчик с нуля', async () => {
  const { t } = rtcSetup();
  t.g.put('call_usage/u1', { period: 'w2000-01-03', minutes: 60, ticks: {} });
  const r = await t.call('callBeat', { scope: 'b:b1', tick: false }, 'u2');
  assert.equal(r.body.result.used, 0);
  assert.equal(r.body.result.over, false);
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
  Object.assign(t.env, { CF_REALTIME_APP_ID: 'app1', CF_REALTIME_APP_SECRET: 'sec1', TELEGRAM_BOT_TOKEN: '123:abc' }, await vapidEnv());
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
  delete t.env.CF_REALTIME_APP_ID;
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

// ---------- Звонок 1 на 1 ----------
async function directSetup() {
  const { t, sent } = await inviteSetup();
  t.g.put('dms/u1_u5', { members: ['u1', 'u5'], users: { u1: { name: 'Евгений' }, u5: { name: 'Мария', avatar: 'https://img.example/m.png' } } });
  t.g.put('dms/u1_u6', { members: ['u1', 'u6'], users: {}, blocked: { u6: 1 } });
  t.g.put('reminders/u5', { push: true, subs: [await fakeSub('https://push.example/u5')] });
  return { t, sent };
}

test('звонок 1 на 1: коллеге по проекту — карточка звонка, пуш и Telegram «звонит вам»', async () => {
  const { t, sent } = await directSetup();
  const r = await t.call('directCall', { op: 'start', to: 'u3', boardId: 'b1' });
  const id = r.body.result.callId;
  assert.match(id, /^[A-Za-z0-9_-]{8,}$/);
  const call = t.g.read(`calls/${id}`);
  assert.equal(call.from, 'u1');
  assert.equal(call.to, 'u3');
  assert.deepEqual(call.members, ['u1', 'u3']);
  assert.equal(call.status, 'ringing');
  assert.equal(call.team, 'u1');
  assert.equal(call.users.u1.name, 'Евгений');
  assert.equal(call.users.u3.name, 'Олег');
  assert.equal(sent.tg.length, 1);
  assert.match(sent.tg[0].text, /Евгений звонит вам/);
  assert.equal(sent.tg[0].reply_markup.inline_keyboard[0][0].url, `https://blocko.cloud/index.html?dcall=${id}`);
});

test('звонок 1 на 1: тому, с кем переписывались; заблокировал — нельзя; чужому и себе — нельзя', async () => {
  const { t, sent } = await directSetup();
  let r = await t.call('directCall', { op: 'start', to: 'u5' });
  assert.ok(r.body.result.callId);
  assert.equal(t.g.read(`calls/${r.body.result.callId}`).users.u5.name, 'Мария');
  assert.deepEqual(sent.push, ['https://push.example/u5']);
  r = await t.call('directCall', { op: 'start', to: 'u6' });
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('directCall', { op: 'start', to: 'u9' });
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('directCall', { op: 'start', to: 'u9', boardId: 'b1' });
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('directCall', { op: 'start', to: 'u1' });
  assert.equal(r.body.error.status, 'invalid-argument');
  r = await t.call('directCall', { op: 'nope' });
  assert.equal(r.body.error.status, 'invalid-argument');
});

test('звонок 1 на 1: подряд тому же человеку — не чаще раза в 10 секунд', async () => {
  const { t } = await directSetup();
  let r = await t.call('directCall', { op: 'start', to: 'u2', boardId: 'b1' });
  assert.ok(r.body.result.callId);
  r = await t.call('directCall', { op: 'start', to: 'u2', boardId: 'b1' });
  assert.equal(r.body.error.status, 'resource-exhausted');
  r = await t.call('directCall', { op: 'start', to: 'u3', boardId: 'b1' });
  assert.ok(r.body.result.callId);
});

// ---------- «Не беспокоить» ----------
test('«Не беспокоить»: звонок 1 на 1 не звонит, сразу пропущенный, без пуша и Telegram', async () => {
  const { t, sent } = await directSetup();
  t.g.put('statuses/u3', { kind: 'dnd', text: '', emoji: '', until: 0, at: Date.now() });
  const r = await t.call('directCall', { op: 'start', to: 'u3', boardId: 'b1' });
  assert.equal(r.body.result.dnd, true);
  assert.equal(r.body.result.notified, false);
  const call = t.g.read(`calls/${r.body.result.callId}`);
  assert.equal(call.status, 'missed');
  assert.equal(call.dnd, true);
  assert.equal(sent.tg.length, 0);
  assert.equal(sent.push.length, 0);
});

test('«Не беспокоить» с истёкшим сроком и другие статусы — звонок идёт как обычно', async () => {
  const { t, sent } = await directSetup();
  t.g.put('statuses/u3', { kind: 'dnd', until: Date.now() - 1000, at: Date.now() - 3600e3 });
  let r = await t.call('directCall', { op: 'start', to: 'u3', boardId: 'b1' });
  assert.equal(r.body.result.dnd, undefined);
  assert.equal(t.g.read(`calls/${r.body.result.callId}`).status, 'ringing');
  assert.equal(sent.tg.length, 1);
  t.g.put('statuses/u5', { kind: 'lunch', until: 0, at: Date.now() });
  r = await t.call('directCall', { op: 'start', to: 'u5' });
  assert.equal(t.g.read(`calls/${r.body.result.callId}`).status, 'ringing');
  assert.deepEqual(sent.push, ['https://push.example/u5']);
});

test('«Позвать»: тех, кто в «Не беспокоить», не зовём и считаем отдельно', async () => {
  const { t, sent } = await inviteSetup();
  t.g.put('statuses/u3', { kind: 'dnd', until: Date.now() + 3600e3, at: Date.now() });
  const r = await t.call('callInvite', { boardId: 'b1' });
  assert.deepEqual(r.body.result, { notified: 2, inCall: 0, dnd: 1, total: 3 });
  assert.equal(sent.tg.length, 0);
  assert.deepEqual(sent.push.sort(), ['https://push.example/u2', 'https://push.example/u4']);
});
