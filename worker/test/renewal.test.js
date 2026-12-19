// Продление «Команды» без эквайринга: окно со счётом, «Я оплатил» администратору, напоминания, Claude.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, connect } from './helpers.js';
import { renewalDue, daysUntil, renewalCron } from '../src/renewal.js';
import { FirestoreRest } from '../src/firestore.js';
import { _resetRateLimit } from '../src/mcp.js';

const DAY = 864e5;
test.beforeEach(() => _resetRateLimit());

test('renewalDue: за 3 дня до конца и неделю после; пробный месяц тоже', () => {
  const now = Date.parse('2026-12-19T10:00:00Z');
  assert.equal(renewalDue({ plan: 'team', paidUntil: now + 4 * DAY }, now), null);
  assert.deepEqual(renewalDue({ plan: 'team', paidUntil: now + 2 * DAY }, now), { kind: 'team', endsAt: now + 2 * DAY });
  assert.ok(renewalDue({ plan: 'team', paidUntil: now - 6 * DAY }, now));
  assert.equal(renewalDue({ plan: 'team', paidUntil: now - 8 * DAY }, now), null);
  assert.equal(renewalDue({ plan: 'trial', trialEndsAt: now + DAY }, now).kind, 'trial');
  assert.equal(renewalDue({ plan: 'free' }, now), null);
  assert.equal(daysUntil(Date.parse('2026-12-19T21:00:00Z'), now), 0); // 23:00 по Киеву — ещё сегодня
  assert.equal(daysUntil(Date.parse('2026-12-21T10:00:00Z'), now), 2);
});

test('renewalOffer: счёт с теми же местами и сроком, один на период; рано — нет', async () => {
  const t = setup();
  const now = Date.now();
  t.g.put('invoices/inv_old_1', { uid: 'u1', code: 'BLK-OLD', seats: 5, months: 6, packs: { plus10: 1 }, status: 'paid', createdAt: now - 180 * DAY, uah: 1 });
  t.g.put('billing/u1', { plan: 'team', paidUntil: now + 2 * DAY, paidVia: 'inv_old_1', paidSeats: 5 });
  let r = await t.call('renewalOffer', {});
  assert.equal(r.body.result.due, true);
  assert.equal(r.body.result.invoice, null);
  assert.equal(r.body.result.quote.seats, 5);
  assert.equal(r.body.result.quote.months, 6);
  r = await t.call('renewalOffer', { create: true });
  const inv = r.body.result.invoice;
  assert.equal(inv.seats, 5);
  assert.equal(inv.months, 6);
  assert.equal(inv.packs.plus10, 1);
  assert.equal(inv.status, 'issued');
  assert.equal(inv.renewalFor, now + 2 * DAY);
  assert.match(r.body.result.jar, /^https:\/\/send\.monobank\.ua\/jar\//);
  const again = await t.call('renewalOffer', { create: true });
  assert.equal(again.body.result.invoice.id, inv.id);
  assert.equal(t.g.paths().filter((p) => p.startsWith('invoices/')).length, 2);

  t.g.put('billing/u2', { plan: 'team', paidUntil: now + 20 * DAY });
  assert.equal((await t.call('renewalOffer', { create: true }, 'u2')).body.result.due, false);
});

test('«Я оплатил» по счёту продления: статус «проверяем» и письмо администратору', async () => {
  const mails = [];
  const t = setup({ extraFetch: async (url, init) => {
    if (url === 'https://api.brevo.com/v3/smtp/email') { mails.push(JSON.parse(init.body)); return new Response('{"messageId":"m"}', { status: 201 }); }
    return null;
  } });
  t.env.BREVO_API_KEY = 'xkeysib-test';
  const now = Date.now();
  t.g.put('billing/u1', { plan: 'team', paidUntil: now + DAY, paidSeats: 3 });
  const inv = (await t.call('renewalOffer', { create: true })).body.result.invoice;
  const r = await t.call('claimInvoicePayment', { id: inv.id, payerName: 'Иван Петров', last4: '1234', paidAt: now - 60000 });
  assert.equal(r.body.result.status, 'claimed');
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to[0].email, 'uajerryua@gmail.com');
  assert.match(mails[0].subject, new RegExp(inv.code));
  // после «Я оплатил» окно больше не выставляет новый счёт
  const o = (await t.call('renewalOffer', { create: true })).body.result;
  assert.equal(o.invoice.id, inv.id);
  assert.equal(o.invoice.status, 'claimed');
});

test('renewalCron: за 3 дня и в последний день, в 9 утра, по одному разу', async () => {
  const mails = [];
  const t = setup();
  const env = { ...t.env, BREVO_API_KEY: 'xkeysib-test', SITE_URL: 'https://blocko.cloud' };
  const outside = async (url, init) => {
    if (String(url) === 'https://api.brevo.com/v3/smtp/email') { mails.push(JSON.parse(init.body)); return new Response('{"messageId":"m"}', { status: 201 }); }
    return t.g.fetch(url, init);
  };
  const at9 = new Date('2026-12-14T07:07:00Z'); // 9:07 по Киеву
  t.g.put('billing/own', { plan: 'team', paidUntil: at9.getTime() + 2.5 * DAY, paidSeats: 2 });
  t.g.put('billing/far', { plan: 'team', paidUntil: at9.getTime() + 10 * DAY, paidSeats: 2 });
  t.g.put('users/own', { name: 'Олег', email: 'oleg@example.com' });
  t.g.put('reminders/own', { tz: 'Europe/Kyiv' });
  const db = new FirestoreRest({ projectId: 'blocko-pro', serviceAccount: JSON.parse(t.env.FIREBASE_SERVICE_ACCOUNT), fetchImpl: outside });
  assert.deepEqual(await renewalCron(db, env, outside, new Date('2026-12-14T06:30:00Z')), { due: 0, sent: 0 });
  assert.deepEqual(await renewalCron(db, env, outside, at9), { due: 1, sent: 1 });
  assert.match(mails[0].subject, /^Тариф «Команда» до 16 декабря$/);
  assert.match(mails[0].textContent, /index\.html\?renew=1/);
  assert.ok(t.g.paths().some((p) => p.startsWith('invoices/')), 'счёт уже выставлен');
  assert.deepEqual(await renewalCron(db, env, outside, new Date(at9.getTime() + DAY)), { due: 0, sent: 0 });
  // последний день — ещё одно напоминание
  assert.deepEqual(await renewalCron(db, env, outside, new Date(at9.getTime() + 2 * DAY)), { due: 1, sent: 1 });
  assert.match(mails[1].subject, /сегодня/);
});

test('Claude: get_plan показывает тариф и счёт продления, renew_plan выставляет счёт со ссылкой на оплату', async () => {
  const t = setup();
  const now = Date.now();
  t.g.put('billing/u1', { plan: 'team', paidUntil: now + 2 * DAY, paidSeats: 4, editorsUsed: 6 });
  t.g.put('users/u1', { name: 'Анна', email: 'anna@example.com' });
  const { access_token: tk } = await connect(t, 'u1');
  const call = async (name) => {
    const r = await t.req('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tk}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }) });
    return r.body.result;
  };
  let r = await call('get_plan');
  assert.equal(r.isError, false, r.content[0].text);
  assert.equal(r.structuredContent.plan, 'team');
  assert.equal(r.structuredContent.renewal_due, true);
  assert.equal(r.structuredContent.invoice, null);
  r = await call('renew_plan');
  const inv = r.structuredContent.invoice;
  assert.equal(inv.status, 'issued');
  assert.match(inv.pay_url, /a=\d+/);
  assert.equal(new URL(inv.pay_url).searchParams.get('t'), `${inv.code} Blocko`);
  assert.match(inv.page, /billing\.html#invoice=inv_/);
  assert.equal(t.g.read(`invoices/${inv.id}`).email, 'anna@example.com');
});
