// Инструменты Claude: назначить обучение, публичная ссылка, удаление; счета за тариф.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, connect } from './helpers.js';
import { _resetRateLimit } from '../src/mcp.js';

const B = 'b1';
async function tool(t, token, name, args = {}) {
  const r = await t.req('/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const res = r.body.result;
  return { isError: !!res.isError, text: res.content[0].text, data: res.structuredContent };
}
test.beforeEach(() => _resetRateLimit());

test('обучения: назначить и снять, публичная ссылка, удаление с подтверждением', async () => {
  const t = setup();
  t.g.put(`boards/${B}`, { owner: 'u1', members: ['u1', 'u2'], title: 'Агентство', users: { u1: { name: 'Анна', role: 'owner' }, u2: { name: 'Марина', role: 'editor' } } });
  t.g.put(`boards/${B}/trainings/tr1`, { title: 'Скрипт продаж', summary: 'x', html: '<html></html>', authorId: 'u1', authorName: 'Анна', likes: [], public: false, createdAt: 1, updatedAt: 1 });
  const { access_token: tk1 } = await connect(t, 'u1');
  const { access_token: tk2 } = await connect(t, 'u2');
  assert.match((await tool(t, tk2, 'assign_training', { board_id: B, member: 'Анна', training_id: 'tr1' })).text, /владелец/);
  assert.equal((await tool(t, tk1, 'assign_training', { board_id: B, member: 'Марина', training_id: 'tr1' })).isError, false);
  assert.equal(t.g.read(`boards/${B}`).users.u2.training, 'tr1');
  assert.equal((await tool(t, tk1, 'assign_training', { board_id: B, member: 'u2', training_id: 'none' })).isError, false);
  assert.equal(t.g.read(`boards/${B}`).users.u2.training, undefined);

  const pub = await tool(t, tk1, 'set_training_public', { board_id: B, training_id: 'tr1', public: true });
  assert.equal(pub.isError, false, pub.text);
  assert.match(pub.data.url, /learn\.html\?p=/);
  const pid = t.g.read(`boards/${B}/trainings/tr1`).publicId;
  assert.ok(t.g.read(`public_trainings/${pid}`));

  assert.match((await tool(t, tk1, 'delete_training', { board_id: B, training_id: 'tr1', confirm_title: 'Другое' })).text, /не совпадает/);
  assert.equal((await tool(t, tk1, 'delete_training', { board_id: B, training_id: 'tr1', confirm_title: 'скрипт продаж' })).isError, false);
  assert.equal(t.g.read(`boards/${B}/trainings/tr1`), null);
  assert.equal(t.g.read(`public_trainings/${pid}`), null);
});

test('счета за тариф: только свои, новые сверху, со ссылкой', async () => {
  const t = setup();
  t.g.put('invoices/inv_aaaa1', { uid: 'u1', code: 'BLK1', seats: 2, months: 1, uah: 400, usd: 10, status: 'paid', createdAt: 1000 });
  t.g.put('invoices/inv_aaaa2', { uid: 'u1', code: 'BLK2', seats: 3, months: 1, uah: 600, usd: 15, status: 'new', createdAt: 2000 });
  t.g.put('invoices/inv_bbbb1', { uid: 'u2', code: 'BLK3', seats: 1, months: 1, uah: 200, usd: 5, status: 'new', createdAt: 3000 });
  const { access_token: tk1 } = await connect(t, 'u1');
  const r = await tool(t, tk1, 'list_invoices');
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(r.data.invoices.map((x) => x.id), ['inv_aaaa2', 'inv_aaaa1']);
  assert.equal(r.data.invoices[0].url, 'https://blocko.cloud/billing.html#invoice=inv_aaaa2');
});
