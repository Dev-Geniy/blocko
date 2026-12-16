// Напоминания о сроках: шифрование пуша (RFC 8291), подпись VAPID, настройки, отбор задач и ежечасная рассылка.
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { setup } from './helpers.js';
import { FirestoreRest } from '../src/firestore.js';
import { encryptPush, sendPush, dueTasksFor, buildMessage, remindersCron, trialCron, buildTrialMessage, b64u, unb64u } from '../src/reminders.js';

const subtle = webcrypto.subtle;
const enc = new TextEncoder();

async function vapidPair() {
  const k = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await subtle.exportKey('jwk', k.privateKey);
  const pub = new Uint8Array(await subtle.exportKey('raw', k.publicKey));
  return { VAPID_PUBLIC_KEY: b64u(pub), VAPID_PRIVATE_KEY: jwk.d, verifyKey: k.publicKey };
}

/** «Браузер»: ключи подписки и расшифровка тела пуша по RFC 8291 */
async function browserSub(endpoint = 'https://push.example/send/abc') {
  const ua = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaPub = new Uint8Array(await subtle.exportKey('raw', ua.publicKey));
  const auth = webcrypto.getRandomValues(new Uint8Array(16));
  const hk = async (salt, ikm, info, n) => new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  async function decrypt(body) {
    const b = new Uint8Array(body);
    const salt = b.slice(0, 16);
    assert.equal(new DataView(b.buffer, b.byteOffset).getUint32(16), 4096);
    assert.equal(b[20], 65);
    const asPub = b.slice(21, 86);
    const asKey = await subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
    const info = new Uint8Array([...enc.encode('WebPush: info\0'), ...uaPub, ...asPub]);
    const ikm = await hk(auth, shared, info, 32);
    const cek = await hk(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
    const nonce = await hk(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
    const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), b.slice(86)));
    assert.equal(plain[plain.length - 1], 2);
    return new TextDecoder().decode(plain.slice(0, -1));
  }
  return { json: { endpoint, keys: { p256dh: b64u(uaPub), auth: b64u(auth) } }, sub: { endpoint, p256dh: b64u(uaPub), auth: b64u(auth) }, decrypt };
}

/** Поддельный сервис пушей и Brevo */
function fakeOutside(vapid, browsers, statusFor = () => 201) {
  const pushes = [];
  const mails = [];
  const handler = async (url, init) => {
    if (url === 'https://api.brevo.com/v3/smtp/email') { mails.push(JSON.parse(init.body)); return new Response('{"messageId":"m"}', { status: 201 }); }
    const br = browsers.find((x) => x.json.endpoint === url);
    if (!br) return null;
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(init.headers.Authorization);
    assert.ok(m, 'заголовок VAPID');
    assert.equal(m[4], vapid.VAPID_PUBLIC_KEY);
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vapid.verifyKey, unb64u(m[3]), enc.encode(`${m[1]}.${m[2]}`));
    assert.ok(ok, 'подпись VAPID верна');
    assert.equal(JSON.parse(new TextDecoder().decode(unb64u(m[2]))).aud, new URL(url).origin);
    assert.equal(init.headers['Content-Encoding'], 'aes128gcm');
    pushes.push({ url, data: JSON.parse(await br.decrypt(init.body)) });
    return new Response(null, { status: statusFor(url) });
  };
  return { pushes, mails, handler };
}

test('пуш шифруется по RFC 8291 и подписывается VAPID', async () => {
  const vapid = await vapidPair();
  const br = await browserSub();
  const out = fakeOutside(vapid, [br]);
  const st = await sendPush(br.sub, { title: 'Привет', body: 'Срок сегодня' }, vapid, out.handler);
  assert.equal(st, 201);
  assert.deepEqual(out.pushes[0].data, { title: 'Привет', body: 'Срок сегодня' });
  const body = await encryptPush(br.sub, 'x');
  assert.equal(body.length, 16 + 4 + 1 + 65 + 2 + 16);
});

test('настройки: подписка, почта, отписка; проверка шлёт пуш на это устройство', async () => {
  const vapid = await vapidPair();
  const br = await browserSub();
  let out;
  const t = setup({ extraFetch: (url, init) => out.handler(url, init) });
  out = fakeOutside(vapid, [br]);
  Object.assign(t.env, { VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: vapid.VAPID_PRIVATE_KEY, BREVO_API_KEY: 'xkeysib-test' });

  let r = await t.call('remindersGet', {});
  assert.equal(r.body.result.push, false);
  assert.equal(r.body.result.vapidKey, vapid.VAPID_PUBLIC_KEY);
  assert.equal(r.body.result.pushReady, true);

  r = await t.call('remindersSave', { subscribe: br.json, tz: 'Europe/Kyiv' }, 'u1', { email: 'Anna@Example.com' });
  assert.equal(r.body.result.pushHere, true);
  r = await t.call('remindersSave', { email: true }, 'u1', { email: 'Anna@Example.com' });
  assert.equal(r.body.result.email, true);
  assert.equal(t.g.read('reminders/u1').emailAddr, 'anna@example.com');
  assert.equal(t.g.read('reminders/u1').subs.length, 1);

  r = await t.call('remindersTest', { endpoint: br.json.endpoint, mail: true });
  assert.deepEqual(r.body.result, { push: 1, mail: true, tg: false });
  assert.equal(out.pushes[0].data.type, 'reminder');
  assert.equal(out.mails[0].to[0].email, 'anna@example.com');

  r = await t.call('remindersSave', { subscribe: { endpoint: 'http://bad', keys: {} } });
  assert.equal(r.body.error.status, 'invalid-argument');
  r = await t.call('remindersSave', { email: true }, 'u2', { email: undefined });
  assert.equal(r.body.error.status, 'failed-precondition');

  r = await t.call('remindersSave', { unsubscribe: br.json.endpoint });
  assert.equal(r.body.result.push, false);
  assert.equal(t.g.read('reminders/u1').push, false);
});

const board = (extra = {}) => ({
  owner: 'u1', members: ['u1', 'u2'], title: 'Ремонт',
  columns: [{ id: 'todo', name: 'Сделать' }, { id: 'doing', name: 'В работе' }, { id: 'ok', name: 'Готово' }],
  tags: [{ id: 'tag_anna', name: 'Анна' }],
  ...extra,
});

test('отбор задач: только мои, со сроком сегодня/завтра, не готовые и не в архиве', () => {
  const cards = [
    { id: 'a', title: 'Сегодня мне', dueDate: '2026-12-14', columnId: 'todo', tags: ['tag_user_u1'] },
    { id: 'b', title: 'Завтра мне по имени', dueDate: '2026-12-15T18:00', columnId: 'doing', tags: ['tag_anna'] },
    { id: 'c', title: 'Готово', dueDate: '2026-12-14', columnId: 'ok', tags: ['tag_user_u1'] },
    { id: 'd', title: 'Не мне', dueDate: '2026-12-14', columnId: 'todo', tags: ['tag_user_u2'] },
    { id: 'e', title: 'Архив', dueDate: '2026-12-14', columnId: 'todo', tags: ['tag_user_u1'], archived: true },
    { id: 'f', title: 'Послезавтра', dueDate: '2026-12-16', columnId: 'todo', tags: ['tag_user_u1'] },
    { id: 'g', title: 'Без срока', columnId: 'todo', tags: ['tag_user_u1'] },
  ];
  const got = dueTasksFor(board(), 'b1', cards, 'u1', 'Анна', '2026-12-14', '2026-12-15', 'Europe/Kyiv');
  assert.deepEqual(got.map((x) => [x.id, x.when]), [['a', 'today'], ['b', 'tomorrow']]);
  const m = buildMessage(got, 'https://blocko.cloud');
  assert.equal(m.title, 'Сегодня срок: 1 задача');
  assert.match(m.body, /«Сегодня мне».*Завтра: «Завтра мне по имени»/);
  assert.match(m.html, /board\.html\?b=b1&amp;c=a/);
  assert.equal(m.url, 'index.html?tool=tasks&scope=urgent');
  assert.ok(!/<script/i.test(buildMessage([{ id: 'x', title: '<script>alert(1)</script>', boardId: 'b', boardTitle: 'B', when: 'today' }], 'https://s').html));
});

test('cron: в 9 утра по поясу человека — один пуш и одно письмо в день; мёртвая подписка удаляется', async () => {
  const vapid = await vapidPair();
  const live = await browserSub('https://push.example/send/live');
  const dead = await browserSub('https://push.example/send/dead');
  const out = fakeOutside(vapid, [live, dead], (url) => (url.endsWith('dead') ? 410 : 201));
  const t = setup();
  const env = { ...t.env, VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: vapid.VAPID_PRIVATE_KEY, BREVO_API_KEY: 'xkeysib-test', SITE_URL: 'https://blocko.cloud' };
  t.g.put('boards/b1', board());
  t.g.put('boards/b1/cards/a', { title: 'Сдать отчёт', dueDate: '2026-12-14', columnId: 'todo', tags: ['tag_user_u1'] });
  t.g.put('reminders/u1', { name: 'Анна', tz: 'Europe/Kyiv', email: true, emailAddr: 'anna@example.com', push: true, subs: [live.sub, dead.sub] });
  t.g.put('reminders/u2', { name: 'Борис', tz: 'Europe/Kyiv', email: true, emailAddr: 'b@example.com', push: false, subs: [] }); // задач нет — тишина
  const db = new FirestoreRest({ projectId: 'blocko-pro', serviceAccount: JSON.parse(t.env.FIREBASE_SERVICE_ACCOUNT), fetchImpl: t.g.fetch });
  const outside = async (url, init) => (await out.handler(String(url), init)) || new Response('{}', { status: 404 });

  // 8:30 по Киеву — ещё рано
  let r = await remindersCron(db, env, outside, new Date('2026-12-14T06:30:00Z'));
  assert.equal(r.users, 0);
  // 9:07 по Киеву
  r = await remindersCron(db, env, outside, new Date('2026-12-14T07:07:00Z'));
  assert.equal(r.users, 2);
  assert.equal(out.pushes.length, 2);
  assert.equal(out.pushes[0].data.title, 'Сегодня срок: 1 задача');
  assert.equal(out.pushes[0].data.url, 'board.html?b=b1&c=a');
  assert.equal(out.mails.length, 1);
  assert.equal(out.mails[0].to[0].email, 'anna@example.com');
  assert.equal(out.mails[0].sender.email, 'noreply@blocko.cloud');
  const rec = t.g.read('reminders/u1');
  assert.equal(rec.lastSent, '2026-12-14');
  assert.deepEqual(rec.subs.map((s) => s.endpoint), ['https://push.example/send/live']);
  // Повторный запуск в тот же час — ничего
  r = await remindersCron(db, env, outside, new Date('2026-12-14T07:50:00Z'));
  assert.equal(r.users, 0);
  assert.equal(out.mails.length, 1);
});

test('cron без ключей ничего не делает', async () => {
  const t = setup();
  t.g.put('reminders/u1', { tz: 'Europe/Kyiv', email: true, emailAddr: 'a@b.c', subs: [] });
  const db = new FirestoreRest({ projectId: 'blocko-pro', serviceAccount: JSON.parse(t.env.FIREBASE_SERVICE_ACCOUNT), fetchImpl: t.g.fetch });
  assert.deepEqual(await remindersCron(db, t.env, () => { throw new Error('no fetch'); }, new Date('2026-12-14T07:07:00Z')), { users: 0, sent: 0 });
});

test('упоминание в комментарии: пуш и письмо участнику, один раз, чужим и посторонним — нет', async () => {
  const vapid = await vapidPair();
  const br = await browserSub('https://push.example/send/u2');
  let out;
  const t = setup({ extraFetch: (url, init) => out.handler(url, init) });
  out = fakeOutside(vapid, [br]);
  Object.assign(t.env, { VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: vapid.VAPID_PRIVATE_KEY, BREVO_API_KEY: 'xkeysib-test' });
  t.g.put('boards/b1', { owner: 'u1', members: ['u1', 'u2'], title: 'Ремонт', users: { u1: { name: 'Анна' }, u2: { name: 'Борис' } } });
  t.g.put('reminders/u2', { subs: [br.sub], push: true, email: true, emailAddr: 'boris@example.com', tz: 'Europe/Kyiv' });
  const comment = (id, extra = {}) => ({ id, at: Date.now(), text: '@Борис глянь смету, пожалуйста', user: { id: 'u1', name: 'Анна' }, mentions: ['u2', 'u1', 'u9'], ...extra });
  t.g.put('boards/b1/cards/c1', { title: 'Смета', comments: [comment('k1'), comment('k2', { user: { id: 'u2', name: 'Борис' } }), comment('k3', { at: Date.now() - 3600e3 })] });

  let r = await t.call('mentionNotify', { boardId: 'b1', cardId: 'c1', commentId: 'k1' });
  assert.deepEqual(r.body.result, { notified: 1 });
  assert.equal(out.pushes.length, 1);
  assert.equal(out.pushes[0].data.type, 'mention');
  assert.equal(out.pushes[0].data.title, 'Упоминание от Анна');
  assert.match(out.pushes[0].data.body, /^«Смета»: @Борис глянь смету/);
  assert.equal(out.pushes[0].data.url, 'board.html?b=b1&c=c1');
  assert.equal(out.mails.length, 1);
  assert.equal(out.mails[0].to[0].email, 'boris@example.com');
  assert.deepEqual(t.g.read('mention_sent/b1_c1_k1').targets, ['u2']);

  r = await t.call('mentionNotify', { boardId: 'b1', cardId: 'c1', commentId: 'k1' });
  assert.equal(r.body.result.duplicate, true);
  assert.equal(out.pushes.length, 1);

  r = await t.call('mentionNotify', { boardId: 'b1', cardId: 'c1', commentId: 'k2' });
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('mentionNotify', { boardId: 'b1', cardId: 'c1', commentId: 'k3' });
  assert.equal(r.body.result.stale, true);
  r = await t.call('mentionNotify', { boardId: 'b1', cardId: 'c1', commentId: 'k1' }, 'u7');
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('mentionNotify', { boardId: 'b1', cardId: 'c1', commentId: 'bad id' });
  assert.equal(r.body.error.status, 'invalid-argument');
  assert.equal(out.pushes.length, 1);
  assert.equal(out.mails.length, 1);
});

test('задача ушла «На проверку»: автору пуш и письмо, один раз, себе и не в проверку — нет', async () => {
  const vapid = await vapidPair();
  const br = await browserSub('https://push.example/send/u2');
  let out;
  const t = setup({ extraFetch: (url, init) => out.handler(url, init) });
  out = fakeOutside(vapid, [br]);
  Object.assign(t.env, { VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: vapid.VAPID_PRIVATE_KEY, BREVO_API_KEY: 'xkeysib-test' });
  t.g.put('boards/b1', { owner: 'u1', members: ['u1', 'u2'], title: 'Ремонт', users: { u1: { name: 'Анна' }, u2: { name: 'Борис' } },
    columns: [{ id: 'c-todo', name: 'В работе' }, { id: 'c-rev', name: 'На проверке' }] });
  t.g.put('reminders/u2', { subs: [br.sub], push: true, email: true, emailAddr: 'boris@example.com', tz: 'Europe/Kyiv' });
  t.g.put('boards/b1/cards/k1', { title: 'Смета', columnId: 'c-rev', author: { id: 'u2', name: 'Борис' } });
  t.g.put('boards/b1/cards/k2', { title: 'Плитка', columnId: 'c-todo', author: { id: 'u2', name: 'Борис' } });
  t.g.put('boards/b1/cards/k3', { title: 'Своё', columnId: 'c-rev', author: { id: 'u1', name: 'Анна' } });

  let r = await t.call('reviewNotify', { boardId: 'b1', cardId: 'k1' });
  assert.deepEqual(r.body.result, { notified: 1 });
  assert.equal(out.pushes.length, 1);
  assert.equal(out.pushes[0].data.type, 'review');
  assert.equal(out.pushes[0].data.title, 'На проверке: Смета');
  assert.match(out.pushes[0].data.body, /^Анна перенёс\(ла\) вашу задачу в «На проверке»/);
  assert.equal(out.pushes[0].data.url, 'board.html?b=b1&c=k1');
  assert.equal(out.mails.length, 1);
  assert.equal(out.mails[0].to[0].email, 'boris@example.com');

  r = await t.call('reviewNotify', { boardId: 'b1', cardId: 'k1' });
  assert.equal(r.body.result.duplicate, true);
  r = await t.call('reviewNotify', { boardId: 'b1', cardId: 'k2' });
  assert.equal(r.body.result.notReview, true);
  r = await t.call('reviewNotify', { boardId: 'b1', cardId: 'k3' });
  assert.deepEqual(r.body.result, { notified: 0 });
  r = await t.call('reviewNotify', { boardId: 'b1', cardId: 'k1' }, 'u7');
  assert.equal(r.body.error.status, 'permission-denied');
  assert.equal(out.pushes.length, 1);
  assert.equal(out.mails.length, 1);
});

test('колонка проверки: «На проверке», «Review», «QA» — да; «Проверено», «Готово» — нет', async () => {
  const { isReviewColumn } = await import('../src/reminders.js');
  for (const n of ['На проверке', 'Проверка', 'Review', 'Code review', 'QA', 'На согласовании', 'Ревью']) assert.equal(isReviewColumn(n), true, n);
  for (const n of ['Проверено', 'Готово', 'Согласовано', 'Approved', 'В работе', 'Quality', 'Сделано, проверка пройдена ✔ готово']) assert.equal(isReviewColumn(n), false, n);
});

test('пробный месяц: за 3 дня до конца — пуш и письмо владельцу один раз, в 9 утра; позже и раньше — тишина', async () => {
  const vapid = await vapidPair();
  const live = await browserSub('https://push.example/send/live');
  const out = fakeOutside(vapid, [live], () => 201);
  const t = setup();
  const env = { ...t.env, VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: vapid.VAPID_PRIVATE_KEY, BREVO_API_KEY: 'xkeysib-test', SITE_URL: 'https://blocko.cloud' };
  const at9 = new Date('2026-12-14T07:07:00Z'); // 9:07 по Киеву
  const DAY = 864e5;
  t.g.put('billing/own', { plan: 'trial', trialEndsAt: at9.getTime() + 2.5 * DAY });
  t.g.put('billing/far', { plan: 'trial', trialEndsAt: at9.getTime() + 10 * DAY });
  t.g.put('billing/gone', { plan: 'trial', trialEndsAt: at9.getTime() - DAY });
  t.g.put('billing/paid', { plan: 'team', trialEndsAt: at9.getTime() + DAY });
  t.g.put('users/own', { name: 'Олег', email: 'oleg@example.com' });
  t.g.put('reminders/own', { tz: 'Europe/Kyiv', email: false, push: true, subs: [live.sub] }); // письма о сроках выключены — о тарифе всё равно пишем
  const db = new FirestoreRest({ projectId: 'blocko-pro', serviceAccount: JSON.parse(t.env.FIREBASE_SERVICE_ACCOUNT), fetchImpl: t.g.fetch });
  const outside = async (url, init) => (await out.handler(String(url), init)) || new Response('{}', { status: 404 });

  let r = await trialCron(db, env, outside, new Date('2026-12-14T06:30:00Z')); // 8:30 — рано
  assert.deepEqual(r, { trials: 0, sent: 0 });
  r = await trialCron(db, env, outside, at9);
  assert.deepEqual(r, { trials: 1, sent: 1 });
  assert.equal(out.pushes.length, 1);
  assert.match(out.pushes[0].data.title, /^Пробный месяц Blocko до 16 декабря$/); // 9:07 + 2,5 дня = 16 декабря, 21:07
  assert.equal(out.pushes[0].data.url, 'billing.html');
  assert.equal(out.mails.length, 1);
  assert.equal(out.mails[0].to[0].email, 'oleg@example.com');
  assert.match(out.mails[0].textContent, /не спишется само/);
  assert.equal(t.g.read('billing/own').trialNoticeFor, at9.getTime() + 2.5 * DAY);
  // На следующий день в 9 — уже не повторяем
  r = await trialCron(db, env, outside, new Date(at9.getTime() + DAY));
  assert.equal(r.trials, 0);
  assert.equal(out.mails.length, 1);
  assert.ok(!/<script/i.test(buildTrialMessage({ endsAt: Date.now(), tz: '<script>' }, 'https://s').html));
});

test('«Не беспокоить»: упоминание приходит без звука (пуш silent, Telegram без звука)', async () => {
  const vapid = await vapidPair();
  const br = await browserSub('https://push.example/send/u2');
  let out;
  const tg = [];
  const t = setup({ extraFetch: (url, init) => {
    if (/^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage$/.test(url)) { tg.push(JSON.parse(init.body)); return new Response('{"ok":true,"result":{}}'); }
    return out.handler(url, init);
  } });
  out = fakeOutside(vapid, [br]);
  Object.assign(t.env, { VAPID_PUBLIC_KEY: vapid.VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY: vapid.VAPID_PRIVATE_KEY, TELEGRAM_BOT_TOKEN: '123:abc' });
  t.g.put('boards/b1', { owner: 'u1', members: ['u1', 'u2'], title: 'Ремонт', users: { u1: { name: 'Анна' }, u2: { name: 'Борис' } } });
  t.g.put('reminders/u2', { subs: [br.sub], push: true, tg: { chatId: 55 } });
  t.g.put('statuses/u2', { kind: 'dnd', until: 0, at: Date.now() });
  t.g.put('boards/b1/cards/c1', { title: 'Смета', comments: [{ id: 'k1', at: Date.now(), text: '@Борис глянь', user: { id: 'u1', name: 'Анна' }, mentions: ['u2'] }] });
  const r = await t.call('mentionNotify', { boardId: 'b1', cardId: 'c1', commentId: 'k1' });
  assert.deepEqual(r.body.result, { notified: 1 });
  assert.equal(out.pushes[0].data.silent, true);
  assert.equal(tg[0].disable_notification, true);
});
