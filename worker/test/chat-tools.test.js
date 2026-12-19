// Инструменты Claude для чата проекта: read_chat, send_chat_message, delete_chat_message.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, connect } from './helpers.js';
import { _resetRateLimit } from '../src/mcp.js';

const B = 'b1';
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
function chatSetup() {
  const t = setup();
  t.g.put(`boards/${B}`, { owner: 'u1', members: ['u1', 'u2'], title: 'Агентство', users: { u1: { name: 'Анна' }, u2: { name: 'Марина' } } });
  t.g.put(`boards/${B}/chat/m1`, { text: 'Привет, команда', user: { id: 'u2', name: 'Марина' }, clientTs: 1000, timestamp: new Date(1000) });
  t.g.put(`boards/${B}/chat/m2`, { text: 'Созвон в 15:00', user: { id: 'u1', name: 'Анна' }, clientTs: 2000, timestamp: new Date(2000) });
  t.g.put(`boards/${B}/chat/m0`, { text: 'Самое первое', user: { id: 'u2', name: 'Марина' }, clientTs: 500, timestamp: new Date(500) });
  return t;
}
test.beforeEach(() => _resetRateLimit());

test('read_chat: по времени, поиск, лимит; чужой проект закрыт', async () => {
  const t = chatSetup();
  const { access_token: tk } = await connect(t, 'u1');
  const r = await tool(t, tk, 'read_chat', { board_id: B });
  assert.equal(r.isError, false, r.text);
  assert.deepEqual(r.data.messages.map((m) => m.id), ['m0', 'm1', 'm2']);
  assert.equal(r.data.messages[1].from, 'Марина');
  assert.deepEqual((await tool(t, tk, 'read_chat', { board_id: B, limit: 1 })).data.messages.map((m) => m.id), ['m2']);
  assert.deepEqual((await tool(t, tk, 'read_chat', { board_id: B, query: 'созвон' })).data.messages.map((m) => m.id), ['m2']);
  const { access_token: tk3 } = await connect(t, 'u3');
  assert.equal((await tool(t, tk3, 'read_chat', { board_id: B })).isError, true);
});

test('send_chat_message: от имени пользователя, ответ на сообщение; delete_chat_message: своё или владелец', async () => {
  const t = chatSetup();
  const { access_token: tk2 } = await connect(t, 'u2');
  const r = await tool(t, tk2, 'send_chat_message', { board_id: B, text: 'Буду', reply_to: 'm2' });
  assert.equal(r.isError, false, r.text);
  const doc = t.g.read(`boards/${B}/chat/${r.data.id}`);
  assert.equal(doc.text, 'Буду');
  assert.equal(doc.user.id, 'u2');
  assert.equal(doc.user.name, 'Марина');
  assert.equal(doc.replyTo.id, 'm2');
  assert.equal(doc.via, 'claude');
  assert.equal((await tool(t, tk2, 'send_chat_message', { board_id: B, text: '  ' })).isError, true);

  assert.match((await tool(t, tk2, 'delete_chat_message', { board_id: B, message_id: 'm2' })).text, /владелец/);
  assert.equal((await tool(t, tk2, 'delete_chat_message', { board_id: B, message_id: r.data.id })).isError, false);
  const { access_token: tk1 } = await connect(t, 'u1');
  assert.equal((await tool(t, tk1, 'delete_chat_message', { board_id: B, message_id: 'm1' })).isError, false);
  assert.equal(t.g.has(`boards/${B}/chat/m1`), false);
});
