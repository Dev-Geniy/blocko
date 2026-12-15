// Тарифы: учёт редакторов и хранилища, места при входе по приглашению, акция, загрузка файлов.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, idToken, BASE } from './helpers.js';
import { handle } from '../src/index.js';
import { limitsFor, statusFor, PLANS, billingCron, promoPrice } from '../src/billing.js';
import { FirestoreRest } from '../src/firestore.js';

const MB = 1024 * 1024;
const DAY = 864e5;

function board(owner, users, extra = {}) {
  const all = { [owner]: { name: 'Owner', role: 'owner' }, ...users };
  return { owner, title: extra.title || 'Доска', members: Object.keys(all), users: all, ...extra };
}

function fakeR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, body, opts) { objects.set(key, { body: new Uint8Array(body), ...opts }); },
    async get(key) {
      const o = objects.get(key);
      return o ? { body: o.body, size: o.body.length, httpMetadata: o.httpMetadata, customMetadata: o.customMetadata } : null;
    },
  };
}

async function upload(t, { uid = 'e1', kind = 'cover', boardId = 'b1', bytes = 1000, type = 'image/png', name = 'a.png' } = {}) {
  const fd = new FormData();
  fd.append('kind', kind);
  if (boardId) fd.append('boardId', boardId);
  fd.append('file', new Blob([new Uint8Array(bytes)], { type }), name);
  return t.req('/upload', { method: 'POST', headers: { Origin: 'https://blocko.cloud', Authorization: `Bearer ${idToken(uid)}` }, body: fd });
}

test('limitsFor: бесплатный, пробный, команда, пакеты, закончившийся пробный', () => {
  const now = Date.now();
  assert.deepEqual(limitsFor(null, now), { plan: 'free', editorsLimit: 2, storageLimit: 10 * MB });
  assert.equal(limitsFor({ plan: 'trial', trialEndsAt: now + DAY }, now).editorsLimit, 10);
  assert.equal(limitsFor({ plan: 'trial', trialEndsAt: now - 1 }, now).plan, 'free');
  const team = limitsFor({ plan: 'team', paidSeats: 3, packs: { plus10: 1, plus100: 1 } }, now);
  assert.equal(team.editorsLimit, 5);
  assert.equal(team.storageLimit, (1 + 10 + 100) * 1024 * MB);
});

test('statusFor: предупреждение, превышение, «только чтение» после 7 дней и только при включённых ограничениях', () => {
  const now = Date.now();
  const base = { editorsLimit: 2, storageLimit: 10 * MB };
  assert.equal(statusFor({ ...base, editorsUsed: 1, storageUsed: MB }, now).status, 'ok');
  assert.equal(statusFor({ ...base, editorsUsed: 2, storageUsed: MB }, now).status, 'warning');
  assert.equal(statusFor({ ...base, editorsUsed: 0, storageUsed: 9 * MB }, now).status, 'warning');
  const over = statusFor({ ...base, editorsUsed: 3, storageUsed: 11 * MB, enforce: true }, now);
  assert.equal(over.status, 'over');
  assert.equal(over.overReason, 'both');
  assert.equal(over.graceEndsAt, now + 7 * DAY);
  assert.equal(statusFor({ ...base, editorsUsed: 3, storageUsed: 0, overSince: now - 8 * DAY, enforce: true }, now).status, 'readonly');
  assert.equal(statusFor({ ...base, editorsUsed: 3, storageUsed: 0, overSince: now - 8 * DAY, enforce: false }, now).status, 'over');
});

test('getBilling: редактор считается один раз на все доски, зрители отдельно, данные и файлы по ссылкам', async () => {
  const t = setup();
  t.g.put('boards/b1', board('u1', { e1: { name: 'Анна', role: 'editor' }, v1: { name: 'Зритель', role: 'viewer' } }, { title: 'Ремонт' }));
  t.g.put('boards/b2', board('u1', { e1: { name: 'Анна', role: 'editor' }, e2: { name: 'Борис', role: 'editor' } }, { cover: 'https://api.test/f/FILEIDFILEIDFILEID01' }));
  t.g.put('boards/b3', board('zz', { u1: { name: 'Я', role: 'editor' } })); // чужая доска не в счёт
  t.g.put('boards/b1/cards/c1', { title: 'x'.repeat(5000) });
  t.g.put('files/FILEIDFILEIDFILEID01', { owner: 'u1', boardId: 'b2', bytes: 300000, url: 'https://api.test/f/FILEIDFILEIDFILEID01' });
  t.g.put('files/FILEIDFILEIDFILEID02', { owner: 'u1', boardId: 'b2', bytes: 999999, url: 'https://api.test/f/FILEIDFILEIDFILEID02' }); // ссылки нет
  const r = await t.call('getBilling', { details: true }, 'u1');
  assert.equal(r.status, 200);
  const b = r.body.result;
  assert.equal(b.plan, 'free');
  assert.equal(b.editorsUsed, 2);
  assert.equal(b.editorsLimit, 2);
  assert.equal(b.viewers, 1);
  assert.equal(b.boards, 2);
  assert.equal(b.fileBytes, 300000);
  assert.ok(b.dataBytes > 5000);
  assert.equal(b.storageUsed, b.dataBytes + b.fileBytes);
  assert.equal(b.status, 'warning'); // мест не осталось
  assert.equal(b.people.length, 3);
  assert.equal(b.people[0].editor, true);
  assert.equal(b.perBoard.find((x) => x.id === 'b2').editors, 2);
  const saved = t.g.read('billing/u1');
  assert.equal(saved.editorsUsed, 2);
  assert.equal(saved.over, false);
});

test('enterBoard: предпросмотр места — бесплатное, платное в пробном месяце, мест нет', async () => {
  const t = setup();
  t.g.put('boards/b1', board('own', { e1: { name: 'A', role: 'editor' } }));
  let r = await t.call('enterBoard', { boardId: 'b1', role: 'editor', dryRun: true }, 'n1');
  assert.equal(r.body.result.status, 'preview');
  assert.equal(r.body.result.preview.seat.kind, 'free');
  assert.ok(!t.g.read('boards/b1').members.includes('n1'), 'предпросмотр не вступает');

  r = await t.call('enterBoard', { boardId: 'b1', role: 'viewer', dryRun: true }, 'n1');
  assert.equal(r.body.result.preview.seat.kind, 'viewer');

  // Второй редактор — последнее бесплатное место; третий — сверх лимита
  await t.call('enterBoard', { boardId: 'b1', role: 'editor' }, 'n1');
  r = await t.call('enterBoard', { boardId: 'b1', role: 'editor', dryRun: true }, 'n2');
  assert.equal(r.body.result.preview.seat.kind, 'limit');

  // Пробный месяц: до 10 редакторов, места сверх двух — платные
  t.g.put('billing/own', { plan: 'trial', trialEndsAt: Date.now() + 10 * DAY });
  r = await t.call('enterBoard', { boardId: 'b1', role: 'editor', dryRun: true }, 'n2');
  assert.equal(r.body.result.preview.seat.kind, 'paid');

  // Уже редактор на другой доске владельца — место не тратится
  t.g.put('billing/own', { plan: 'free' });
  t.g.put('boards/b2', board('own', {}));
  r = await t.call('enterBoard', { boardId: 'b2', role: 'editor', dryRun: true }, 'e1');
  assert.equal(r.body.result.preview.seat.kind, 'existing');

  // Участник доски: предпросмотр не нужен
  r = await t.call('enterBoard', { boardId: 'b1', dryRun: true }, 'e1');
  assert.equal(r.body.result.status, 'member');
});

test('enterBoard: при включённых ограничениях сверх лимита входят зрителем, без них — редактором', async () => {
  const t = setup();
  t.g.put('boards/b1', board('own', { e1: { name: 'A', role: 'editor' }, e2: { name: 'B', role: 'editor' } }));
  let r = await t.call('enterBoard', { boardId: 'b1', role: 'editor' }, 'n1');
  assert.equal(r.body.result.status, 'joined');
  assert.equal(t.g.read('boards/b1').users.n1.role, 'editor');

  t.g.put('system/billing', { enforce: true });
  r = await t.call('enterBoard', { boardId: 'b1', role: 'editor' }, 'n2');
  assert.equal(r.body.result.status, 'joined_as_viewer');
  assert.equal(t.g.read('boards/b1').users.n2.role, 'viewer');
});

test('setMemberRole: только владелец; при включённых ограничениях повышение сверх лимита отклоняется', async () => {
  const t = setup();
  t.g.put('boards/b1', board('own', { e1: { name: 'A', role: 'editor' }, e2: { name: 'B', role: 'editor' }, v1: { name: 'C', role: 'viewer' } }));
  let r = await t.call('setMemberRole', { boardId: 'b1', uid: 'v1', role: 'editor' }, 'e1');
  assert.equal(r.body.error.status, 'permission-denied');

  r = await t.call('setMemberRole', { boardId: 'b1', uid: 'v1', role: 'editor' }, 'own');
  assert.equal(r.body.result.seat.kind, 'limit');
  assert.equal(t.g.read('boards/b1').users.v1.role, 'editor'); // ограничения выключены — только предупреждение

  r = await t.call('setMemberRole', { boardId: 'b1', uid: 'v1', role: 'viewer' }, 'own');
  assert.equal(t.g.read('boards/b1').users.v1.role, 'viewer');
  assert.equal(t.g.read('boards/b1').users.v1.name, 'C', 'остальной профиль не тронут');

  t.g.put('system/billing', { enforce: true });
  r = await t.call('setMemberRole', { boardId: 'b1', uid: 'v1', role: 'editor' }, 'own');
  assert.equal(r.body.error.status, 'resource-exhausted');
  assert.equal(r.body.error.message, 'seat_limit');
  assert.equal(t.g.read('boards/b1').users.v1.role, 'viewer');
});

test('акция: код оплаты, «Я оплатил», подтверждение администратором включает «Команду» на 2027 год', async () => {
  const t = setup();
  let r = await t.call('reservePromo', {}, 'p1');
  const res = r.body.result;
  assert.equal(res.position, 1);
  assert.equal(res.seats, 10);
  assert.equal(res.priceUah, PLANS.promo.priceUah);
  assert.match(res.code, /^BL-[A-HJ-NP-Z2-9]{6}$/);
  r = await t.call('reservePromo', {}, 'p1');
  assert.equal(r.body.result.code, res.code, 'код не меняется');
  assert.equal(t.g.read('public/promo').reserved, 1);

  // «Я оплатил» — проверка полей
  r = await t.call('claimPromoPayment', { payerName: 'И', paidAt: Date.now() }, 'p1');
  assert.equal(r.body.error.status, 'invalid-argument');
  r = await t.call('claimPromoPayment', { payerName: 'Иван П.', last4: '12a4', paidAt: Date.now() }, 'p1');
  assert.equal(r.body.error.status, 'invalid-argument');
  r = await t.call('claimPromoPayment', { payerName: 'Иван П.', paidAt: Date.now() }, 'nobody');
  assert.equal(r.body.error.status, 'failed-precondition');
  r = await t.call('claimPromoPayment', { payerName: 'Иван П.', last4: '1234', paidAt: Date.now() - 3600e3, note: 'из Приват' }, 'p1');
  assert.equal(r.body.result.status, 'claimed');
  assert.equal(t.g.read('promo/p1').claim.last4, '1234');

  // Не администратор подтвердить не может
  r = await t.call('adminPromoDecision', { uid: 'p1', decision: 'confirm' }, 'p1');
  assert.equal(r.body.error.status, 'permission-denied');
  t.g.put('system/admins', { emails: ['boss@test.dev'] });
  r = await t.call('adminPromoDecision', { uid: 'p1', decision: 'reject', reason: 'x' }, 'adm', { email: 'boss@test.dev', email_verified: true });
  assert.equal(r.body.error.status, 'invalid-argument');
  r = await t.call('adminPromoDecision', { uid: 'p1', decision: 'reject', reason: 'Нет поступления с этим кодом' }, 'adm', { email: 'boss@test.dev', email_verified: true });
  assert.equal(r.body.result.status, 'rejected');
  r = await t.call('getPromo', {}, 'p1');
  assert.equal(r.body.result.mine.rejectReason, 'Нет поступления с этим кодом');

  r = await t.call('adminPromoDecision', { uid: 'p1', decision: 'confirm' }, 'adm', { email: 'boss@test.dev', email_verified: true });
  assert.equal(r.body.result.status, 'paid');
  const bill = t.g.read('billing/p1');
  assert.deepEqual([bill.plan, bill.paidSeats, bill.paidUntil], ['team', 10, PLANS.promo.paidUntil]);
  r = await t.call('getBilling', { force: true }, 'p1');
  assert.equal(r.body.result.plan, 'team');
  assert.equal(r.body.result.editorsLimit, 12, '10 оплаченных + 2 бесплатных');
  assert.equal(r.body.result.storageLimit, 1024 * MB);
  r = await t.call('claimPromoPayment', { payerName: 'Иван П.', paidAt: Date.now() }, 'p1');
  assert.equal(r.body.error.status, 'failed-precondition', 'после подтверждения повторная заявка не нужна');

  t.g.put('public/promo', { reserved: PLANS.promo.limit });
  r = await t.call('reservePromo', {}, 'p2');
  assert.equal(r.body.error.status, 'resource-exhausted');
});

test('акция: от 10 мест, каждое следующее по $29; сумма счёта и места тарифа совпадают с выбранным числом', async () => {
  const t = setup();
  // Цена: $29 и 1 310 ₴ за место при любом числе мест
  for (const n of [10, 11, 15, 25, 200]) {
    const p = promoPrice(n);
    assert.deepEqual([p.seats, p.priceUsd, p.priceUah, p.fullUsd], [n, n * 29, n * 1310, n * 40]);
  }
  assert.equal(promoPrice(10).priceUah, PLANS.promo.priceUah, '10 мест — те же 13 100 ₴');
  assert.equal(promoPrice().seats, 10, 'без числа мест — 10');
  for (const bad of [9, 0, -5, 10.5, 201, 'x']) assert.throws(() => promoPrice(bad), /от 10 до 200/);

  let r = await t.call('reservePromo', { seats: 9 }, 'q1');
  assert.equal(r.body.error.status, 'invalid-argument');
  r = await t.call('reservePromo', { seats: 15 }, 'q1');
  const first = r.body.result;
  assert.deepEqual([first.seats, first.priceUsd, first.priceUah], [15, 435, 19650]);

  // Пока не оплачено — число мест можно поменять, код тот же, бронь одна
  r = await t.call('reservePromo', { seats: 25 }, 'q1');
  assert.equal(r.body.result.code, first.code);
  assert.deepEqual([r.body.result.seats, r.body.result.priceUsd, r.body.result.priceUah], [25, 725, 32750]);
  assert.equal(t.g.read('promo/q1').priceUah, 32750);
  assert.equal(t.g.read('public/promo').reserved, 1);
  // Старый клиент без числа мест ничего не меняет
  r = await t.call('reservePromo', {}, 'q1');
  assert.equal(r.body.result.seats, 25);

  // После «Я оплатил» сумма уже не меняется
  r = await t.call('claimPromoPayment', { payerName: 'Олена', paidAt: Date.now() }, 'q1');
  assert.equal(r.body.result.status, 'claimed');
  r = await t.call('reservePromo', { seats: 11 }, 'q1');
  assert.equal(r.body.result.seats, 25);
  assert.equal(t.g.read('promo/q1').priceUah, 32750);

  // Подтверждение включает ровно столько мест, сколько оплачено
  t.g.put('system/admins', { emails: ['boss@test.dev'] });
  r = await t.call('adminPromoDecision', { uid: 'q1', decision: 'confirm' }, 'adm', { email: 'boss@test.dev', email_verified: true });
  assert.equal(r.body.result.status, 'paid');
  assert.equal(t.g.read('billing/q1').paidSeats, 25);
  r = await t.call('getBilling', { force: true }, 'q1');
  assert.equal(r.body.result.editorsLimit, 27, '25 оплаченных + 2 бесплатных');

  r = await t.call('getPromo', {}, 'q1');
  assert.deepEqual([r.body.result.seats, r.body.result.maxSeats, r.body.result.seatYearUsd, r.body.result.seatUah], [10, 200, 29, 1310]);
});

test('limitsFor: оплаченная «Команда» после paidUntil снова бесплатная', () => {
  const now = Date.now();
  assert.equal(limitsFor({ plan: 'team', paidSeats: 10, paidUntil: now + DAY }, now).editorsLimit, 12);
  assert.equal(limitsFor({ plan: 'team', paidSeats: 10, paidUntil: now - 1 }, now).plan, 'free');
});

test('upload: R2 — файл сохраняется и учитывается; раздача с безопасными заголовками', async () => {
  const t = setup();
  const r2 = fakeR2();
  t.env.FILES = r2;
  t.g.put('boards/b1', board('own', { e1: { name: 'A', role: 'editor' }, v1: { name: 'V', role: 'viewer' } }));

  let r = await upload(t, { uid: 'e1', bytes: 2048 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const res = r.body.result;
  assert.equal(res.store, 'r2');
  assert.match(res.url, /^https:\/\/api\.test\/f\/[A-Za-z0-9_-]{16,}$/);
  const id = res.id;
  assert.ok(r2.objects.has(`f/${id}`));
  assert.equal(t.g.read(`files/${id}`).owner, 'own', 'расход — у владельца доски');
  assert.equal(t.g.read(`files/${id}`).bytes, 2048);
  assert.ok(t.g.read('billing/own').fileBytes >= 2048);

  // Зритель не меняет обложки, но может прислать картинку и файл в чат
  r = await upload(t, { uid: 'v1', kind: 'cover' });
  assert.equal(r.body.error.status, 'permission-denied');
  r = await upload(t, { uid: 'v1', kind: 'chat-file', type: 'text/html', name: 'x.html', bytes: 50 });
  assert.equal(r.status, 200);
  // Чужой не загружает вовсе
  r = await upload(t, { uid: 'stranger', kind: 'chat-image' });
  assert.equal(r.body.error.status, 'permission-denied');

  // HTML отдаётся только как скачивание, картинка — как картинка
  const fileId = [...r2.objects.keys()].map((k) => k.slice(2)).find((k) => k !== id);
  const got = await t.req(`/f/${fileId}`);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('Content-Type'), 'application/octet-stream');
  assert.match(got.headers.get('Content-Disposition'), /^attachment/);
  assert.equal(got.headers.get('X-Content-Type-Options'), 'nosniff');
  const img = await t.req(`/f/${id}`);
  assert.equal(img.headers.get('Content-Type'), 'image/png');
  assert.equal((await t.req('/f/nope')).status, 404);
});

test('upload: проверка типа и размера; без R2 файлы чата — в базу (storage_unavailable), картинки — на imgbb', async () => {
  let imgbbCalls = 0;
  const t = setup({ extraFetch: async (url) => {
    if (!url.startsWith('https://api.imgbb.com/')) return null;
    imgbbCalls++;
    return new Response(JSON.stringify({ success: true, data: { url: 'https://i.ibb.co/x/a.png', thumb: { url: 'https://i.ibb.co/x/t.png' } } }));
  } });
  t.env.IMGBB_KEY = 'k';
  t.g.put('boards/b1', board('own', { e1: { name: 'A', role: 'editor' } }));
  let r = await upload(t, { kind: 'cover', type: 'text/plain', name: 'a.txt' });
  assert.equal(r.body.error.status, 'invalid-argument');
  r = await upload(t, { kind: 'avatar', boardId: null, bytes: 6 * MB });
  assert.equal(r.body.error.status, 'invalid-argument');
  r = await upload(t, { kind: 'chat-file', type: 'application/zip', name: 'a.zip' });
  assert.equal(r.body.error.status, 'failed-precondition');
  assert.equal(r.body.error.message, 'storage_unavailable');
  r = await upload(t, { kind: 'cover' });
  assert.equal(r.status, 200);
  assert.equal(r.body.result.store, 'imgbb');
  assert.equal(r.body.result.thumb, 'https://i.ibb.co/x/t.png');
  assert.equal(imgbbCalls, 1);
  // Аватар не считается в хранилище команды
  r = await upload(t, { kind: 'avatar', boardId: null, uid: 'e1' });
  assert.equal(r.status, 200);
  assert.equal(r.body.result.storage, null);
});

test('upload: хранилище заполнено — отказ только при включённых ограничениях', async () => {
  const t = setup();
  t.env.FILES = fakeR2();
  t.g.put('boards/b1', board('own', { e1: { name: 'A', role: 'editor' } }));
  t.g.put('billing/own', { plan: 'free', storageUsed: 10 * MB - 100 });
  let r = await upload(t, { bytes: 1000 });
  assert.equal(r.status, 200);
  assert.equal(r.body.result.storage.over, true);
  t.g.put('system/billing', { enforce: true });
  r = await upload(t, { bytes: 1000 });
  assert.equal(r.body.error.status, 'resource-exhausted');
  assert.equal(r.body.error.message, 'storage_full');
});

test('cron: через 7 дней сверх лимита — «только чтение», после исправления — норма', async () => {
  const t = setup();
  t.g.put('system/billing', { enforce: true });
  t.g.put('boards/b1', board('own', { a: { name: 'A', role: 'editor' }, b: { name: 'B', role: 'editor' }, c: { name: 'C', role: 'editor' } }));
  t.g.put('billing/own', { plan: 'free', over: true, overSince: Date.now() - 8 * DAY });
  const db = new FirestoreRest({ projectId: 'blocko-pro', serviceAccount: JSON.parse(t.env.FIREBASE_SERVICE_ACCOUNT), fetchImpl: t.g.fetch });
  assert.equal(await billingCron(db, t.env), 1);
  assert.equal(t.g.read('billing/own').status, 'readonly');
  // Владелец убрал лишнего редактора
  const bd = t.g.read('boards/b1');
  bd.users.c.role = 'viewer';
  t.g.put('boards/b1', bd);
  await billingCron(db, t.env);
  const rec = t.g.read('billing/own');
  assert.equal(rec.status, 'warning');
  assert.equal(rec.over, false);
});

test('getBilling: подробности кэшируются 10 минут, force пересчитывает; имена участников не попадают в billing/{uid}', async () => {
  const t = setup();
  t.g.put('boards/b1', board('own', { e1: { name: 'Анна', role: 'editor' } }));
  let r = await t.call('getBilling', { details: true }, 'own');
  assert.equal(r.body.result.editorsUsed, 1);
  assert.equal(r.body.result.people[0].name, 'Анна');
  assert.ok(!('people' in t.g.read('billing/own')), 'в публичном документе только счётчики');
  const bd = t.g.read('boards/b1');
  bd.members.push('e2'); bd.users.e2 = { name: 'Борис', role: 'editor' };
  t.g.put('boards/b1', bd);
  r = await t.call('getBilling', { details: true }, 'own');
  assert.equal(r.body.result.editorsUsed, 1, 'из кэша');
  assert.equal(r.body.result.people.length, 1);
  r = await t.call('getBilling', { force: true }, 'own');
  assert.equal(r.body.result.editorsUsed, 2);
});

test('ссылка благодарности: неверный ключ отклоняется, верный отмечает оплату в CRM и создаёт бронь', async () => {
  const t = setup();
  const { createHash } = await import('node:crypto');
  const key = 'thanksKEY_1234567890abcdef';
  t.g.put('system/billing', { thanksKeys: { promo: createHash('sha256').update(key).digest('hex') } });
  let r = await t.call('promoThanks', { key: 'wrongKEY_1234567890abcdef' }, 'p9');
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('promoThanks', { key: 'short' }, 'p9');
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('promoThanks', { key }, 'p9', { email: 'payer@test.dev' });
  assert.equal(r.body.result.kind, 'promo');
  assert.equal(r.body.result.promo.status, 'claimed');
  assert.match(r.body.result.promo.code, /^BL-/);
  const rec = t.g.read('promo/p9');
  assert.equal(rec.email, 'payer@test.dev');
  assert.ok(rec.thanksAt);
  assert.equal(t.g.read('public/promo').reserved, 1);
  // Повторный переход не создаёт вторую бронь; потом можно дописать данные платежа
  r = await t.call('promoThanks', { key }, 'p9');
  assert.equal(t.g.read('public/promo').reserved, 1);
  r = await t.call('claimPromoPayment', { payerName: 'Петро', paidAt: Date.now() }, 'p9');
  assert.equal(r.body.result.claim.via, 'thanks+form');
});

test('ссылки благодарности из админки: новая заменяет старую, отключённая не принимается', async () => {
  const t = setup();
  const { createHash } = await import('node:crypto');
  const h = (k) => createHash('sha256').update(k).digest('hex');
  const oldKey = 'oldKEY_1234567890abcdefgh';
  const newKey = 'newKEY_1234567890abcdefgh';
  const tariffKey = 'tariffKEY_1234567890abcdef';
  t.g.put('system/billing', { thanksKeys: { promo: h(oldKey) }, thanksLinks: { tariff: { hash: h(tariffKey), active: true } } });
  let r = await t.call('promoThanks', { key: oldKey }, 'a1');
  assert.equal(r.body.result.kind, 'promo', 'ссылка первой версии работает');
  r = await t.call('promoThanks', { key: tariffKey }, 'a1');
  assert.equal(r.body.result.kind, 'tariff');
  assert.equal(r.body.result.promo, null);

  t.g.put('system/billing', { thanksKeys: { promo: h(oldKey) }, thanksLinks: { promo: { hash: h(newKey), active: true }, tariff: { hash: h(tariffKey), active: false } } });
  r = await t.call('promoThanks', { key: oldKey }, 'a1');
  assert.equal(r.body.error.status, 'permission-denied', 'старая ссылка акции заменена');
  r = await t.call('promoThanks', { key: newKey }, 'a1');
  assert.equal(r.body.result.kind, 'promo');
  r = await t.call('promoThanks', { key: tariffKey }, 'a1');
  assert.equal(r.body.error.status, 'permission-denied');
  assert.match(r.body.error.message, /отключена/);
});

test('счёт на тариф: цена (месяц, полгода −10%, год = 10 мес. при любом числе мест, пакеты), ссылка благодарности, подтверждение продлевает срок', async () => {
  const { priceInvoice } = await import('../src/billing.js');
  assert.deepEqual([priceInvoice({ seats: 1, months: 1 }).usd, priceInvoice({ seats: 1, months: 1 }).uah], [4, 180]);
  assert.equal(priceInvoice({ seats: 3, months: 6 }).usd, 65, 'полгода — скидка 10%: $72 → $64,8 → $65');
  assert.equal(priceInvoice({ seats: 4, months: 6 }).usd, 86);
  assert.equal(priceInvoice({ seats: 10, months: 12 }).usd, 400, 'год — платите 10 месяцев');
  assert.equal(priceInvoice({ seats: 4, months: 12 }).usd, 160, 'год со скидкой и для маленькой команды');
  assert.equal(priceInvoice({ seats: 25, months: 12 }).usd, 1000);
  const y = priceInvoice({ seats: 19, months: 12 });
  assert.deepEqual([y.usd, y.fullUsd, y.freeMonths, y.discountPct, y.annual], [760, 912, 2, 0, true]);
  assert.ok(priceInvoice({ seats: 4, months: 12 }).usd / 12 < priceInvoice({ seats: 4, months: 6 }).usd / 6, 'месяц в годовой оплате дешевле, чем в полугодовой');
  assert.equal(priceInvoice({ seats: 2, months: 6, plus10: 1, plus100: 1 }).usd, 43 + 54, 'пакеты памяти — тоже со скидкой 10%');
  assert.equal(priceInvoice({ seats: 1, months: 12, plus100: 1 }).usd, 40 + 70);
  const v = priceInvoice({ seats: 2, months: 1, video20: 1 });
  assert.deepEqual([v.usd, v.packs.video20], [8 + 5, 1], 'пакет +20 ч видео — $5 в месяц');
  assert.equal(priceInvoice({ seats: 1, months: 12, video20: 2 }).usd, 40 + 100, 'видео в годовой оплате — тоже 10 месяцев');
  assert.equal(priceInvoice({ seats: 1, months: 6, video20: 1 }).usd, 22 + 27, 'видео за полгода — скидка 10%');
  assert.equal(priceInvoice({ seats: 1, months: 1 }).packs.video20, 0);
  assert.throws(() => priceInvoice({ seats: 1, months: 1, video20: 11 }), 'видео — до 10 пакетов');
  assert.throws(() => priceInvoice({ seats: 0, months: 1 }));
  assert.throws(() => priceInvoice({ seats: 1, months: 2 }));
  assert.throws(() => priceInvoice({ seats: 1, months: 3 }), 'три месяца больше не продаём');

  const t = setup();
  const { createHash } = await import('node:crypto');
  const key = 'tariffKEY_abcdefghijklmnop';
  t.g.put('system/billing', { thanksLinks: { tariff: { hash: createHash('sha256').update(key).digest('hex'), active: true } } });
  t.g.put('system/admins', { emails: ['boss@test.dev'] });
  let r = await t.call('createInvoice', { seats: 3, months: 1 }, 'c1');
  const inv = r.body.result;
  assert.equal(inv.status, 'issued');
  assert.equal(inv.usd, 12);
  assert.match(inv.code, /^BL-/);
  r = await t.call('listInvoices', {}, 'c1');
  assert.equal(r.body.result.length, 1);

  r = await t.call('promoThanks', { key }, 'c1');
  assert.equal(r.body.result.kind, 'tariff');
  assert.equal(r.body.result.invoice.status, 'claimed');
  assert.ok(r.body.result.invoice.thanksAt);

  r = await t.call('claimInvoicePayment', { id: inv.id, payerName: 'Ольга', paidAt: Date.now() }, 'other');
  assert.equal(r.body.error.status, 'not-found', 'чужой счёт');
  r = await t.call('claimInvoicePayment', { id: inv.id, payerName: 'Ольга', paidAt: Date.now() }, 'c1');
  assert.equal(r.body.result.claim.via, 'thanks+form');

  r = await t.call('adminInvoiceDecision', { id: inv.id, decision: 'confirm' }, 'c1');
  assert.equal(r.body.error.status, 'permission-denied');
  r = await t.call('adminInvoiceDecision', { id: inv.id, decision: 'confirm' }, 'adm', { email: 'boss@test.dev', email_verified: true });
  assert.equal(r.body.result.status, 'paid');
  const b1 = t.g.read('billing/c1');
  assert.deepEqual([b1.plan, b1.paidSeats], ['team', 3]);
  assert.ok(b1.paidUntil > Date.now() + 27 * DAY && b1.paidUntil < Date.now() + 32 * DAY);

  // Второй счёт продлевает от текущей даты окончания
  r = await t.call('createInvoice', { seats: 3, months: 6, video20: 1 }, 'c1');
  assert.deepEqual([r.body.result.usd, r.body.result.freeMonths, r.body.result.discountPct, r.body.result.packs.video20], [65 + 27, 0, 10, 1]);
  r = await t.call('adminInvoiceDecision', { id: r.body.result.id, decision: 'confirm' }, 'adm', { email: 'boss@test.dev', email_verified: true });
  assert.ok(t.g.read('billing/c1').paidUntil > b1.paidUntil + 180 * DAY, 'полгода продлевает на 6 месяцев');
  assert.equal(t.g.read('billing/c1').packs.video20, 1, 'пакет видео из счёта попадает в тариф — звонки берут его в videoAllowance');
  r = await t.call('getBilling', { force: true }, 'c1');
  assert.equal(r.body.result.editorsLimit, 5);
});

test('пакеты к действующему тарифу: без мест, свой срок, не трогают оплаченный период', async () => {
  const { priceInvoice } = await import('../src/billing.js');
  const { videoAllowance } = await import('../src/calls.js');
  const a = priceInvoice({ seats: 0, months: 1, video20: 1 });
  assert.deepEqual([a.usd, a.seats, a.addon], [5, 0, true], 'только пакет видео — $5');
  assert.equal(priceInvoice({ seats: 0, months: 12, plus10: 1 }).usd, 30, 'пакет на год — 10 месяцев');
  assert.throws(() => priceInvoice({ seats: 0, months: 1 }), 'без мест и без пакетов счёт не нужен');

  const now = Date.now();
  const GB = 1024 * MB;
  const rec = { plan: 'team', paidSeats: 10, paidUntil: now + 300 * DAY, addons: { packs: { plus10: 1, video20: 2 }, until: now + 10 * DAY } };
  assert.equal(limitsFor(rec, now).storageLimit, 11 * GB, 'память из действующего пакета');
  assert.equal(limitsFor({ ...rec, addons: { ...rec.addons, until: now - 1 } }, now).storageLimit, 1 * GB, 'пакет закончился');
  assert.equal(videoAllowance(rec, now).limit, 1200 + 2 * 1200, 'видео из действующего пакета');

  const t = setup();
  t.g.put('system/admins', { emails: ['boss@test.dev'] });
  let r = await t.call('createInvoice', { seats: 0, months: 1, video20: 1 }, 'free1');
  assert.equal(r.body.error.status, 'failed-precondition', 'без действующей «Команды» пакеты отдельно не продаём');

  const paidUntil = now + 200 * DAY;
  t.g.put('billing/p1', { plan: 'team', paidSeats: 10, paidUntil, packs: {} });
  r = await t.call('createInvoice', { seats: 0, months: 1, video20: 1 }, 'p1');
  const inv = r.body.result;
  assert.deepEqual([inv.usd, inv.seats, inv.addon], [5, 0, true]);
  r = await t.call('adminInvoiceDecision', { id: inv.id, decision: 'confirm' }, 'adm', { email: 'boss@test.dev', email_verified: true });
  assert.equal(r.body.result.status, 'paid');
  const b = t.g.read('billing/p1');
  assert.deepEqual([b.plan, b.paidSeats, b.paidUntil], ['team', 10, paidUntil], 'места и срок тарифа не меняются');
  assert.equal(b.addons.packs.video20, 1);
  assert.ok(b.addons.until > now + 27 * DAY && b.addons.until < now + 32 * DAY, 'пакет на месяц');
  // Второй такой счёт продлевает пакет от конца первого
  r = await t.call('createInvoice', { seats: 0, months: 1, video20: 1 }, 'p1');
  await t.call('adminInvoiceDecision', { id: r.body.result.id, decision: 'confirm' }, 'adm', { email: 'boss@test.dev', email_verified: true });
  assert.ok(t.g.read('billing/p1').addons.until > b.addons.until + 27 * DAY);
  r = await t.call('getBilling', { force: true }, 'p1');
  assert.equal(r.body.result.addons.packs.video20, 1, 'страница оплаты видит пакеты');
});
