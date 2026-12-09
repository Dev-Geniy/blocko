// Рассылки через Brevo: ключ шифруется, запросы к Brevo уходят правильные, ошибки понятные.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { sealKey, openKey } from '../src/mail.js';

const KEY = 'xkeysib-' + 'a'.repeat(64) + '-AbCdEf12';

/** Поддельный Brevo: запоминает запросы и отвечает как API v3 */
function fakeBrevo() {
  const calls = [];
  const state = { lists: [{ id: 7, name: 'Клиенты', uniqueSubscribers: 2, totalBlacklisted: 1 }], folders: [], senders: [{ id: 3, name: 'Chernov', email: 'hi@chernov.agency', active: true }], badKey: false };
  const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const handler = async (url, init = {}) => {
    if (!url.startsWith('https://api.brevo.com/v3')) return null;
    const path = url.slice('https://api.brevo.com/v3'.length);
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body, key: init.headers && init.headers['api-key'] });
    if (state.badKey || (init.headers && init.headers['api-key'] !== KEY)) return json(401, { code: 'unauthorized', message: 'Key not found' });
    if (path === '/account') return json(200, { email: 'owner@chernov.agency', companyName: 'Chernov Agency', firstName: 'Son', plan: [{ type: 'free', creditsType: 'sendLimit', credits: 300 }] });
    if (path.startsWith('/contacts/lists?')) return json(200, { lists: state.lists, count: state.lists.length });
    if (path.startsWith('/contacts/folders?')) return json(200, { folders: state.folders, count: state.folders.length });
    if (path === '/contacts/folders' && method === 'POST') { state.folders.push({ id: 11, name: body.name }); return json(201, { id: 11 }); }
    if (path === '/contacts/lists' && method === 'POST') { state.lists.push({ id: 8, name: body.name }); return json(201, { id: 8 }); }
    if (/^\/contacts\/lists\/\d+$/.test(path)) return json(204);
    if (/^\/contacts\/lists\/7\/contacts\?/.test(path)) return json(200, { count: 2, contacts: [{ email: 'a@x.ua', emailBlacklisted: false, listIds: [7], attributes: { FIRSTNAME: 'Анна' } }, { email: 'b@x.ua', emailBlacklisted: true, listIds: [7], attributes: {} }] });
    if (path === '/contacts/import') return json(202, { processId: 78 });
    if (path === '/contacts' && method === 'POST') return json(201, { id: 5 });
    if (path === '/contacts/lists/7/contacts/remove') return json(201, { contacts: { success: body.emails } });
    if (path === '/senders' && method === 'GET') return json(200, { senders: state.senders });
    if (path === '/senders' && method === 'POST') return json(201, { id: 4 });
    if (path === '/emailCampaigns' && method === 'POST') return json(201, { id: 101 });
    if (/^\/emailCampaigns\/\d+$/.test(path) && method === 'PUT') return json(204);
    if (/^\/emailCampaigns\/\d+\/sendNow$/.test(path)) return json(204);
    if (/^\/emailCampaigns\/\d+$/.test(path) && method === 'DELETE') return json(204);
    if (path.startsWith('/emailCampaigns?')) return json(200, { count: 1, campaigns: [{ id: 101, name: 'Декабрь', subject: 'Скидки', status: 'sent', sentDate: '2026-12-01T10:00:00Z', recipients: { lists: [7] }, statistics: { globalStats: { sent: 100, delivered: 98, uniqueViews: 40, uniqueClicks: 12, unsubscriptions: 1, hardBounces: 1, softBounces: 1, complaints: 0 } } }] });
    if (path === '/smtp/email') return json(201, { messageId: '<m1@brevo>' });
    return json(404, { message: 'nope' });
  };
  return { calls, state, handler };
}

const UNSUB = '<p>Привет, {{ contact.FIRSTNAME }}</p><a href="{{ unsubscribe }}">Отписаться</a>';

test('ключ шифруется и расшифровывается только с тем же секретом', async () => {
  const env = { FIREBASE_SERVICE_ACCOUNT: '{"private_key":"secret-1"}' };
  const sealed = await sealKey(env, KEY);
  assert.ok(!sealed.includes('xkeysib'));
  assert.equal(await openKey(env, sealed), KEY);
  await assert.rejects(openKey({ FIREBASE_SERVICE_ACCOUNT: '{"private_key":"secret-2"}' }, sealed));
});

test('подключение Brevo: проверка ключа, хранение зашифрованным, статус, отключение', async () => {
  const b = fakeBrevo();
  const t = setup({ extraFetch: b.handler });
  let r = await t.call('mailStatus', {});
  assert.deepEqual(r.body.result, { connected: false });
  r = await t.call('mailLists', {});
  assert.equal(r.status, 400);
  assert.match(r.body.error.message, /подключите Brevo/);

  r = await t.call('mailConnect', { apiKey: 'not-a-key' });
  assert.equal(r.status, 400);
  r = await t.call('mailConnect', { apiKey: 'xkeysib-' + 'b'.repeat(64) });
  assert.equal(r.status, 403);
  assert.match(r.body.error.message, /не принял ключ/);

  r = await t.call('mailConnect', { apiKey: KEY });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.account.credits, 300);
  assert.equal(r.body.result.tail, 'Ef12');
  const stored = t.g.read('mail_secrets/u1');
  assert.ok(stored.key.startsWith('v1.'));
  assert.ok(!JSON.stringify(stored).includes('xkeysib'), 'ключ не хранится открытым текстом');

  r = await t.call('mailStatus', {});
  assert.equal(r.body.result.connected, true);
  assert.equal(r.body.result.account.company, 'Chernov Agency');
  // Чужой пользователь не видит подключение
  r = await t.call('mailStatus', {}, 'u2');
  assert.equal(r.body.result.connected, false);

  // Ключ удалили в Brevo — статус «сломано», а не ошибка
  b.state.badKey = true;
  r = await t.call('mailStatus', {});
  assert.equal(r.body.result.connected, false);
  assert.equal(r.body.result.broken, true);
  b.state.badKey = false;

  r = await t.call('mailDisconnect', {});
  assert.equal(t.g.has('mail_secrets/u1'), false);
});

test('списки, контакты, импорт с согласием, отправители', async () => {
  const b = fakeBrevo();
  const t = setup({ extraFetch: b.handler });
  await t.call('mailConnect', { apiKey: KEY });

  let r = await t.call('mailLists', {});
  assert.deepEqual(r.body.result.lists, [{ id: 7, name: 'Клиенты', subscribers: 2, blacklisted: 1 }]);

  r = await t.call('mailListSave', { name: '  VIP клиенты ' });
  assert.equal(r.body.result.id, 8);
  const created = b.calls.find((c) => c.path === '/contacts/lists' && c.method === 'POST');
  assert.deepEqual(created.body, { name: 'VIP клиенты', folderId: 11 }, 'папка Blocko создаётся автоматически');
  r = await t.call('mailListSave', { id: 8, name: 'VIP' });
  assert.ok(b.calls.some((c) => c.method === 'PUT' && c.path === '/contacts/lists/8' && c.body.name === 'VIP'));

  r = await t.call('mailContacts', { listId: 7 });
  assert.equal(r.body.result.contacts.length, 2);
  assert.equal(r.body.result.contacts[0].firstName, 'Анна');
  assert.equal(r.body.result.contacts[1].unsubscribed, true);

  // Без согласия — нельзя
  r = await t.call('mailImport', { listId: 7, contacts: [{ email: 'c@x.ua' }] });
  assert.equal(r.status, 400);
  assert.match(r.body.error.message, /согласие/);

  r = await t.call('mailImport', { listId: 7, consent: true, contacts: [{ email: 'C@X.ua ', firstName: 'Оля' }, { email: 'c@x.ua' }, { email: 'плохой' }, { email: 'd@x.ua', lastName: 'Ли' }] });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.result.imported, r.body.result.skipped, r.body.result.processId], [2, 2, 78]);
  const imp = b.calls.find((c) => c.path === '/contacts/import');
  assert.deepEqual(imp.body.jsonBody, [{ email: 'c@x.ua', attributes: { FIRSTNAME: 'Оля' } }, { email: 'd@x.ua', attributes: { LASTNAME: 'Ли' } }]);
  assert.deepEqual(imp.body.listIds, [7]);

  // Один контакт — обычное создание с обновлением
  r = await t.call('mailImport', { listId: 7, consent: true, contacts: [{ email: 'e@x.ua', firstName: 'Ева' }] });
  assert.equal(r.body.result.imported, 1);
  assert.ok(b.calls.some((c) => c.path === '/contacts' && c.body.updateEnabled === true && c.body.listIds[0] === 7));

  r = await t.call('mailContactsRemove', { listId: 7, emails: ['a@x.ua', 'bad'] });
  assert.equal(r.body.result.removed, 1);

  r = await t.call('mailSenders', {});
  assert.equal(r.body.result.senders[0].email, 'hi@chernov.agency');
  r = await t.call('mailSenderAdd', { name: 'Son', email: 'son.chernov@gmail.com' });
  assert.equal(r.status, 200, 'отправитель с @gmail.com разрешён');
});

test('рассылка: проверки, отправка сейчас и по расписанию, статистика', async () => {
  const b = fakeBrevo();
  const t = setup({ extraFetch: b.handler });
  await t.call('mailConnect', { apiKey: KEY });
  const base = { subject: 'Скидки декабря', sender: { id: 3 }, listIds: [7], html: UNSUB };

  let r = await t.call('mailCampaignSend', { ...base, listIds: [] });
  assert.match(r.body.error.message, /кому отправить/);
  r = await t.call('mailCampaignSend', { ...base, html: '<p>без отписки</p>' });
  assert.match(r.body.error.message, /отписки/);
  r = await t.call('mailCampaignSend', { ...base, scheduledAt: new Date(Date.now() - 1000).toISOString() });
  assert.match(r.body.error.message, /будущем/);

  r = await t.call('mailCampaignSend', { ...base, previewText: 'Только до пятницы', replyTo: 'hi@chernov.agency' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.result.id, r.body.result.status], [101, 'sending']);
  const post = b.calls.find((c) => c.path === '/emailCampaigns' && c.method === 'POST');
  assert.deepEqual(post.body.recipients, { listIds: [7] });
  assert.deepEqual(post.body.sender, { id: 3 });
  assert.equal(post.body.previewText, 'Только до пятницы');
  assert.ok(b.calls.some((c) => c.path === '/emailCampaigns/101/sendNow'));

  const when = new Date(Date.now() + 2 * 3600e3).toISOString();
  b.calls.length = 0;
  r = await t.call('mailCampaignSend', { ...base, brevoId: 101, scheduledAt: when });
  assert.equal(r.body.result.status, 'scheduled');
  assert.ok(b.calls.some((c) => c.method === 'PUT' && c.path === '/emailCampaigns/101' && c.body.scheduledAt));
  assert.ok(!b.calls.some((c) => c.path.endsWith('/sendNow')), 'по расписанию — без немедленной отправки');

  r = await t.call('mailCampaigns', {});
  const c = r.body.result.campaigns[0];
  assert.deepEqual(c.stats, { sent: 100, delivered: 98, opens: 40, clicks: 12, unsubscribed: 1, bounces: 2, complaints: 0 });
  r = await t.call('mailCampaignDelete', { id: 101 });
  assert.equal(r.status, 200);
});

test('индивидуальное письмо: отправитель из Brevo, личные поля, лимит получателей', async () => {
  const b = fakeBrevo();
  const t = setup({ extraFetch: b.handler });
  await t.call('mailConnect', { apiKey: KEY });
  let r = await t.call('mailSendOne', { subject: 'Счёт', sender: { id: 3 }, to: [{ email: 'Client@x.ua', name: 'Олег Ким' }], html: '<p>{{ params.FIRSTNAME }}</p>' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let sent = b.calls.find((c) => c.path === '/smtp/email');
  assert.deepEqual(sent.body.sender, { email: 'hi@chernov.agency', name: 'Chernov' });
  assert.deepEqual(sent.body.to, [{ email: 'client@x.ua', name: 'Олег Ким' }]);
  assert.deepEqual(sent.body.params, { FIRSTNAME: 'Олег' });

  b.calls.length = 0;
  r = await t.call('mailSendOne', { subject: 'Привет', sender: { email: 'me@gmail.com', name: 'Я' }, to: [{ email: 'a@x.ua', name: 'Анна' }, { email: 'b@x.ua' }, { email: 'a@x.ua' }], html: '<p>Hi</p>' });
  assert.equal(r.body.result.sent, 2);
  sent = b.calls.find((c) => c.path === '/smtp/email');
  assert.equal(sent.body.messageVersions.length, 2);
  assert.equal(sent.body.messageVersions[0].params.FIRSTNAME, 'Анна');

  r = await t.call('mailSendOne', { subject: 'X', sender: { id: 3 }, to: [], html: '<p>x</p>' });
  assert.equal(r.status, 400);
});
