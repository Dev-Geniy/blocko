// Инструменты Claude для CRM: list_crms, find_crm_clients, add_crm_client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, connect } from './helpers.js';
import { _resetRateLimit } from '../src/mcp.js';

const B = 'b1';
const C = 'crm_1';
const HOOK = 'https://hook.example.com/blocko';

async function tool(t, token, name, args = {}) {
  const r = await t.req('/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const res = r.body.result;
  return { isError: !!res.isError, text: res.content[0].text, data: res.structuredContent };
}

function crmSetup() {
  const got = [];
  const t = setup({
    extraFetch: async (url, init) => {
      if (!url.startsWith('https://hook.example.com/')) return null;
      got.push(JSON.parse(init.body));
      return new Response('ok', { status: 200 });
    },
  });
  t.g.put(`boards/${B}`, { owner: 'u1', members: ['u1', 'u2', 'u3', 'u4'], title: 'Агентство', users: { u1: { name: 'Анна' }, u2: { name: 'Марина' } } });
  t.g.put(`boards/${B}/crms/${C}`, {
    name: 'Продажи', createdBy: 'u1', currency: 'USD', access: { u1: 'admin', u2: 'own', u3: 'view' }, members: ['u1', 'u2', 'u3'],
    stages: [{ id: 'st_new', name: 'Новая' }, { id: 'st_talk', name: 'Переговоры' }, { id: 'st_won', name: 'Успех', kind: 'won' }],
  });
  t.g.put(`boards/${B}/crms/${C}/clients/cl_old`, { name: 'Олег', phone: '+380 67 123 45 67', email: 'oleg@shop.com', stage: 'st_talk', ownerId: 'u1', order: 0, updatedAt: 5 });
  t.g.put(`boards/${B}/crms/${C}/clients/cl_m`, { name: 'Мария', company: 'Кафе', stage: 'st_new', ownerId: 'u2', order: 0, updatedAt: 9 });
  return { t, got };
}

test.beforeEach(() => _resetRateLimit());

test('list_crms: только CRM с доступом, этапы и роль', async () => {
  const { t } = crmSetup();
  t.g.put(`boards/${B}/crms/crm_2`, { name: 'Чужая', access: { u3: 'admin' }, members: ['u3'], stages: [] });
  const { access_token: tk } = await connect(t, 'u1');
  const r = await tool(t, tk, 'list_crms', { board_id: B });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(r.data.crms.map((c) => c.id), [C]);
  assert.equal(r.data.crms[0].can_add_clients, true);
  assert.deepEqual(r.data.crms[0].stages.map((s) => s.name), ['Новая', 'Переговоры', 'Успех']);
  assert.equal(r.data.crms[0].stages[2].result, 'won');

  const { access_token: tk4 } = await connect(t, 'u4');
  assert.deepEqual((await tool(t, tk4, 'list_crms', { board_id: B })).data.crms, []);
});

test('find_crm_clients: по имени и телефону; «только свои» не видит чужих', async () => {
  const { t } = crmSetup();
  const { access_token: tk } = await connect(t, 'u1');
  const byPhone = await tool(t, tk, 'find_crm_clients', { board_id: B, crm_id: C, query: '067 123 4567' });
  assert.deepEqual(byPhone.data.clients.map((c) => c.id), ['cl_old']);
  assert.equal(byPhone.data.clients[0].stage, 'Переговоры');
  const all = await tool(t, tk, 'find_crm_clients', { board_id: B, crm_id: C });
  assert.deepEqual(all.data.clients.map((c) => c.id), ['cl_m', 'cl_old']);

  const { access_token: tk2 } = await connect(t, 'u2');
  const own = await tool(t, tk2, 'find_crm_clients', { board_id: B, crm_id: C, query: 'олег' });
  assert.equal(own.data.total, 0);
  const { access_token: tk4 } = await connect(t, 'u4');
  assert.equal((await tool(t, tk4, 'find_crm_clients', { board_id: B, crm_id: C })).isError, true);
});

test('add_crm_client: создаёт клиента, историю, индекс заявок и сообщает вебхуку', async () => {
  const { t, got } = crmSetup();
  t.g.put(`crm_hooks/${B}__${C}`, { boardId: B, crmId: C, url: HOOK, secret: 'whsec_x', sent: 0 });
  const { access_token: tk } = await connect(t, 'u1');
  const r = await tool(t, tk, 'add_crm_client', {
    board_id: B, crm_id: C, name: 'Ирина', phone: '+380501112233', source: 'Instagram', amount: 500, tags: ['vip', 'vip'], stage: 'переговоры',
  });
  assert.equal(r.isError, false, r.text);
  assert.equal(r.data.created, true);
  const cid = r.data.client.id;
  assert.match(r.data.url, new RegExp(`client=${cid}$`));
  const doc = t.g.read(`boards/${B}/crms/${C}/clients/${cid}`);
  assert.equal(doc.name, 'Ирина');
  assert.equal(doc.stage, 'st_talk');
  assert.equal(doc.ownerId, 'u1');
  assert.equal(doc.amount, 500);
  assert.deepEqual(doc.tags, ['vip']);
  assert.equal(doc.order, -1);
  const allowed = ['name', 'company', 'phone', 'email', 'messenger', 'amount', 'stage', 'order', 'source', 'tags', 'ownerId', 'nextStep', 'note', 'lostReason', 'createdAt', 'createdBy', 'updatedAt', 'stageAt', 'lastActivityAt', 'closedAt', 'extId'];
  assert.deepEqual(Object.keys(doc).filter((k) => !allowed.includes(k)), []);
  const ev = t.g.paths().filter((p) => p.startsWith(`boards/${B}/crms/${C}/clients/${cid}/events/`));
  assert.equal(ev.length, 1);
  assert.match(t.g.read(ev[0]).text, /через Claude/);
  assert.ok(t.g.paths().some((p) => p.startsWith('crm_lead_index/')));
  assert.equal(got.length, 1);
  assert.equal(got[0].event, 'client.created');
});

test('add_crm_client: дубль по телефону не создаётся без allow_duplicate', async () => {
  const { t } = crmSetup();
  const { access_token: tk } = await connect(t, 'u1');
  const r = await tool(t, tk, 'add_crm_client', { board_id: B, crm_id: C, name: 'Олег второй', phone: '067-123-45-67' });
  assert.equal(r.data.created, false);
  assert.equal(r.data.client.id, 'cl_old');
  const again = await tool(t, tk, 'add_crm_client', { board_id: B, crm_id: C, name: 'Олег второй', phone: '067-123-45-67', allow_duplicate: true });
  assert.equal(again.data.created, true);
});

test('add_crm_client: права и проверки', async () => {
  const { t } = crmSetup();
  const { access_token: tk3 } = await connect(t, 'u3');
  const view = await tool(t, tk3, 'add_crm_client', { board_id: B, crm_id: C, name: 'X' });
  assert.equal(view.isError, true);
  assert.match(view.text, /просмотр/);

  const { access_token: tk2 } = await connect(t, 'u2');
  const own = await tool(t, tk2, 'add_crm_client', { board_id: B, crm_id: C, name: 'Свой клиент' });
  assert.equal(own.isError, false, own.text);
  assert.equal(t.g.read(`boards/${B}/crms/${C}/clients/${own.data.client.id}`).ownerId, 'u2');

  const { access_token: tk } = await connect(t, 'u1');
  assert.equal((await tool(t, tk, 'add_crm_client', { board_id: B, crm_id: C, name: '' })).isError, true);
  assert.match((await tool(t, tk, 'add_crm_client', { board_id: B, crm_id: C, name: 'Y', stage: 'Нет такого' })).text, /Нет этапа/);
  t.g.put('billing/u1', { status: 'readonly' });
  assert.match((await tool(t, tk, 'add_crm_client', { board_id: B, crm_id: C, name: 'Z' })).text, /только для чтения/);
});

// ---------- изменение клиента, история, сводка, заявки, вебхук ----------
test('update_crm_client: поля, этап с историей и вебхуком, следующий шаг', async () => {
  const { t, got } = crmSetup();
  t.g.put(`crm_hooks/${B}__${C}`, { boardId: B, crmId: C, url: HOOK, secret: 'whsec_x', sent: 0 });
  t.g.put(`crm_hook_marks/${B}__${C}__cl_old`, { crm: `${B}__${C}`, stage: 'st_talk' });
  const { access_token: tk } = await connect(t, 'u1');
  const r = await tool(t, tk, 'update_crm_client', {
    board_id: B, crm_id: C, client_id: 'cl_old', amount: 1200, stage: 'Успех', next_step: 'Отправить договор', next_step_at: '2026-12-21T15:00',
  });
  assert.equal(r.isError, false, r.text);
  const doc = t.g.read(`boards/${B}/crms/${C}/clients/cl_old`);
  assert.equal(doc.amount, 1200);
  assert.equal(doc.stage, 'st_won');
  assert.ok(doc.closedAt > 0);
  assert.equal(doc.nextStep.text, 'Отправить договор');
  assert.equal(new Date(doc.nextStep.at).toISOString(), '2026-12-21T13:00:00.000Z');
  const ev = t.g.paths().filter((p) => p.startsWith(`boards/${B}/crms/${C}/clients/cl_old/events/`)).map((p) => t.g.read(p));
  assert.deepEqual(ev.map((e) => e.type), ['stage']);
  assert.equal(ev[0].from, 'st_talk');
  assert.equal(got.length, 1);

  // шаг выполнен: уходит в историю
  const done = await tool(t, tk, 'update_crm_client', { board_id: B, crm_id: C, client_id: 'cl_old', next_step: '' });
  assert.equal(done.isError, false, done.text);
  assert.equal(t.g.read(`boards/${B}/crms/${C}/clients/cl_old`).nextStep, null);
  const ev2 = t.g.paths().filter((p) => p.startsWith(`boards/${B}/crms/${C}/clients/cl_old/events/`)).map((p) => t.g.read(p));
  assert.ok(ev2.some((e) => e.type === 'step' && e.text === 'Отправить договор'));
});

test('update_crm_client: «только свои» не меняет чужих и не передаёт клиента; «просмотр» не меняет', async () => {
  const { t } = crmSetup();
  const { access_token: tk2 } = await connect(t, 'u2');
  assert.match((await tool(t, tk2, 'update_crm_client', { board_id: B, crm_id: C, client_id: 'cl_old', name: 'X' })).text, /не найден/);
  assert.match((await tool(t, tk2, 'update_crm_client', { board_id: B, crm_id: C, client_id: 'cl_m', owner: 'Анна' })).text, /только свои/);
  const ok = await tool(t, tk2, 'update_crm_client', { board_id: B, crm_id: C, client_id: 'cl_m', company: 'Кафе 2' });
  assert.equal(ok.isError, false, ok.text);
  const { access_token: tk3 } = await connect(t, 'u3');
  assert.match((await tool(t, tk3, 'update_crm_client', { board_id: B, crm_id: C, client_id: 'cl_m', name: 'Y' })).text, /просмотр/);
});

test('add_crm_note, get_crm_client, list_crm_clients, crm_summary, delete_crm_client', async () => {
  const { t } = crmSetup();
  const { access_token: tk } = await connect(t, 'u1');
  assert.equal((await tool(t, tk, 'add_crm_note', { board_id: B, crm_id: C, client_id: 'cl_old', type: 'call', text: 'Перезвонить в пятницу' })).isError, false);
  const g = await tool(t, tk, 'get_crm_client', { board_id: B, crm_id: C, client_id: 'cl_old' });
  assert.equal(g.isError, false, g.text);
  assert.equal(g.data.history[0].type, 'call');
  assert.equal(g.data.history[0].by, 'Анна');

  const now = Date.now();
  t.g.put(`boards/${B}/crms/${C}/clients/cl_new`, { name: 'Свежая заявка', source: 'Сайт', stage: 'st_new', ownerId: 'u1', createdAt: now - 3600e3, amount: 300 });
  t.g.put(`boards/${B}/crms/${C}/clients/cl_late`, { name: 'Просрочка', stage: 'st_talk', ownerId: 'u1', createdAt: now - 40 * 864e5, nextStep: { text: 'Позвонить', at: now - 864e5 } });
  const fresh = await tool(t, tk, 'list_crm_clients', { board_id: B, crm_id: C, created_days: 2, source: 'сайт' });
  assert.deepEqual(fresh.data.clients.map((c) => c.id), ['cl_new']);
  const late = await tool(t, tk, 'list_crm_clients', { board_id: B, crm_id: C, overdue_step: true });
  assert.deepEqual(late.data.clients.map((c) => c.id), ['cl_late']);
  const sum = await tool(t, tk, 'crm_summary', { board_id: B, crm_id: C });
  assert.equal(sum.data.total_clients, 4);
  assert.equal(sum.data.overdue_steps, 1);
  assert.equal(sum.data.stages[0].amount, 300);

  assert.match((await tool(t, tk, 'delete_crm_client', { board_id: B, crm_id: C, client_id: 'cl_old', confirm_name: 'Не он' })).text, /не совпадает/);
  const del = await tool(t, tk, 'delete_crm_client', { board_id: B, crm_id: C, client_id: 'cl_old', confirm_name: 'олег' });
  assert.equal(del.isError, false, del.text);
  assert.equal(t.g.paths().some((p) => p.startsWith(`boards/${B}/crms/${C}/clients/cl_old`)), false);
});

test('приём заявок и вебхук через Claude: только администратор CRM', async () => {
  const { t } = crmSetup();
  const { access_token: tk } = await connect(t, 'u1');
  const on = await tool(t, tk, 'set_crm_lead_form', { board_id: B, crm_id: C, enabled: true, stage: 'Переговоры', source: 'Сайт' });
  assert.equal(on.isError, false, on.text);
  assert.equal(on.data.enabled, true);
  assert.match(on.data.url, /\/lead\//);
  assert.equal(on.data.rules.stage, 'st_talk');
  const read = await tool(t, tk, 'get_crm_lead_form', { board_id: B, crm_id: C });
  assert.equal(read.data.url, on.data.url);
  const { access_token: tk2 } = await connect(t, 'u2');
  assert.equal((await tool(t, tk2, 'get_crm_lead_form', { board_id: B, crm_id: C })).isError, true);

  const hook = await tool(t, tk, 'set_crm_webhook', { board_id: B, crm_id: C, url: HOOK, test: true });
  assert.equal(hook.isError, false, hook.text);
  assert.equal(hook.data.test.ok, true);
});
