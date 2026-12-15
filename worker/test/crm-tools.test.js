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
