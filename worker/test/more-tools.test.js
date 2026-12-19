// Инструменты Claude: шаблоны задач и копия карточки, CRM целиком (создать, этапы, доступ, удалить), личные сообщения, «Позвать в созвон».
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
function seed() {
  const t = setup();
  t.g.put(`boards/${B}`, {
    owner: 'u1', members: ['u1', 'u2', 'u3'], title: 'Агентство',
    users: { u1: { name: 'Анна', role: 'owner' }, u2: { name: 'Марина', role: 'editor' }, u3: { name: 'Олег', role: 'viewer' } },
    spaces: [{ id: 'default', name: 'Главная' }],
    columns: [{ id: 1, name: 'Бэклог', spaceId: 'default' }, { id: 2, name: 'Готово', spaceId: 'default' }],
    tags: [{ id: 'tag_a', name: 'Дизайн', color: 'x' }],
  });
  t.g.put(`boards/${B}/cards/c1`, { title: 'Пост в Instagram', columnId: 1, description: 'Текст и картинка', priority: 'high', tags: ['tag_a', 'tag_user_u2'], checklist: [{ id: 1, text: 'Текст', isCompleted: true }, { id: 2, text: 'Картинка', isCompleted: false }], comments: [{ text: 'ок' }] });
  return t;
}
test.beforeEach(() => _resetRateLimit());

test('шаблоны задач: из карточки, задача по шаблону, удаление; копия карточки без комментариев', async () => {
  const t = seed();
  const { access_token: tk2 } = await connect(t, 'u2');
  const { access_token: tk3 } = await connect(t, 'u3');
  assert.match((await tool(t, tk3, 'save_card_template', { board_id: B, card_id: 'c1' })).text, /читатель/);
  const saved = await tool(t, tk2, 'save_card_template', { board_id: B, card_id: 'c1', name: 'Пост' });
  assert.equal(saved.isError, false, saved.text);
  const tpl = t.g.read(`boards/${B}`).cardTemplates[0];
  assert.equal(tpl.name, 'Пост');
  assert.deepEqual(tpl.tags, ['tag_a']);
  assert.deepEqual(tpl.checklist, ['Текст', 'Картинка']);
  const list = await tool(t, tk3, 'list_card_templates', { board_id: B });
  assert.deepEqual(list.data.templates[0].tags, ['Дизайн']);

  const made = await tool(t, tk2, 'create_card', { board_id: B, column_id: '1', template: 'пост' });
  assert.equal(made.isError, false, made.text);
  const card = t.g.read(`boards/${B}/cards/${made.data.card_id}`);
  assert.equal(card.title, 'Пост в Instagram');
  assert.equal(card.priority, 'high');
  assert.deepEqual(card.tags, ['tag_a']);
  assert.deepEqual(card.checklist.map((x) => [x.text, x.isCompleted]), [['Текст', false], ['Картинка', false]]);
  assert.match((await tool(t, tk2, 'create_card', { board_id: B, column_id: '1', template: 'нет такого' })).text, /Нет шаблона/);

  const dup = await tool(t, tk2, 'duplicate_card', { board_id: B, card_id: 'c1', column_id: '2' });
  assert.equal(dup.isError, false, dup.text);
  const copy = t.g.read(`boards/${B}/cards/${dup.data.card_id}`);
  assert.equal(copy.title, 'Пост в Instagram (Копия)');
  assert.equal(String(copy.columnId), '2');
  assert.deepEqual(copy.comments, []);

  assert.equal((await tool(t, tk2, 'delete_card_template', { board_id: B, template: 'Пост' })).isError, false);
  assert.deepEqual(t.g.read(`boards/${B}`).cardTemplates, []);
});

test('CRM: создать с вкладкой, этапы и доступ, этап с клиентами не убрать, удаление с подтверждением', async () => {
  const t = seed();
  const { access_token: tk1 } = await connect(t, 'u1');
  const { access_token: tk2 } = await connect(t, 'u2');
  const { access_token: tk3 } = await connect(t, 'u3');
  assert.match((await tool(t, tk3, 'create_crm', { board_id: B, name: 'Продажи' })).text, /владелец или редактор/);
  const c = await tool(t, tk2, 'create_crm', { board_id: B, name: 'Заказы', template: 'orders', currency: 'USD' });
  assert.equal(c.isError, false, c.text);
  const crmId = c.data.crm.id;
  const crm = t.g.read(`boards/${B}/crms/${crmId}`);
  assert.deepEqual(crm.access, { u1: 'admin', u2: 'admin' });
  assert.equal(crm.stages.length, 6);
  assert.ok(crm.spaceId);
  assert.deepEqual(t.g.read(`boards/${B}`).spaces.find((x) => x.id === crm.spaceId), { id: crm.spaceId, name: 'Заказы', type: 'crm', crmId });

  const first = crm.stages[0];
  t.g.put(`boards/${B}/crms/${crmId}/clients/k1`, { name: 'Ира', stage: first.id, ownerId: 'u2' });
  t.g.put(`boards/${B}/crms/${crmId}/clients/k1/events/e1`, { text: 'звонок' });
  const keep = crm.stages.slice(1).map((s) => ({ id: s.id, name: s.name }));
  assert.match((await tool(t, tk2, 'update_crm_settings', { board_id: B, crm_id: crmId, stages: keep })).text, /есть клиенты/);
  const ren = await tool(t, tk2, 'update_crm_settings', { board_id: B, crm_id: crmId, name: 'Заказы магазина', rot_days: 7,
    stages: [{ id: first.id, name: 'Новый' }, { name: 'Упакован', color: 'pink' }, ...crm.stages.slice(1).map((s) => ({ id: s.id, name: s.name }))] });
  assert.equal(ren.isError, false, ren.text);
  const after = t.g.read(`boards/${B}/crms/${crmId}`);
  assert.equal(after.stages.length, 7);
  assert.equal(after.stages[1].name, 'Упакован');
  assert.equal(after.stages[6].kind, 'lost');
  assert.equal(after.rotDays, 7);
  assert.equal(t.g.read(`boards/${B}`).spaces.find((x) => x.id === crm.spaceId).name, 'Заказы магазина');
  assert.match((await tool(t, tk2, 'update_crm_settings', { board_id: B, crm_id: crmId, stages: [{ name: 'A', result: 'won' }, { name: 'B', result: 'lost' }] })).text, /рабочий этап/);

  assert.match((await tool(t, tk3, 'get_crm_settings', { board_id: B, crm_id: crmId })).text, /нет к ней доступа/);
  assert.equal((await tool(t, tk2, 'set_crm_access', { board_id: B, crm_id: crmId, member: 'Олег', role: 'view' })).isError, false);
  assert.equal(t.g.read(`boards/${B}/crms/${crmId}`).access.u3, 'view');
  assert.deepEqual(t.g.read(`boards/${B}/crms/${crmId}`).members.sort(), ['u1', 'u2', 'u3']);
  assert.match((await tool(t, tk3, 'update_crm_settings', { board_id: B, crm_id: crmId, name: 'X' })).text, /администратор/);
  assert.match((await tool(t, tk2, 'set_crm_access', { board_id: B, crm_id: crmId, member: 'Анна', role: 'edit' })).text, /Владелец проекта всегда/);
  assert.equal((await tool(t, tk2, 'set_crm_access', { board_id: B, crm_id: crmId, member: 'u3', role: 'none' })).isError, false);
  assert.equal(t.g.read(`boards/${B}/crms/${crmId}`).access.u3, undefined);

  assert.match((await tool(t, tk1, 'delete_crm', { board_id: B, crm_id: crmId, confirm_name: 'Заказы' })).text, /не совпадает/);
  const del = await tool(t, tk1, 'delete_crm', { board_id: B, crm_id: crmId, confirm_name: 'заказы магазина' });
  assert.equal(del.isError, false, del.text);
  assert.equal(t.g.read(`boards/${B}/crms/${crmId}`), null);
  assert.equal(t.g.read(`boards/${B}/crms/${crmId}/clients/k1`), null);
  assert.equal(t.g.read(`boards/${B}/crms/${crmId}/clients/k1/events/e1`), null);
  assert.deepEqual(t.g.read(`boards/${B}`).spaces.map((x) => x.id), ['default']);
});

test('личные сообщения: написать коллеге, прочитать, список; чужому и в заблокированный диалог — нельзя', async () => {
  const t = seed();
  t.g.put('users/u1', { name: 'Анна' });
  const { access_token: tk1 } = await connect(t, 'u1');
  const { access_token: tk2 } = await connect(t, 'u2');
  assert.match((await tool(t, tk1, 'send_dm', { person: 'Пётр', text: 'привет' })).text, /Не нашёл/);
  const s = await tool(t, tk1, 'send_dm', { person: 'Марина', text: 'Привет! Посмотри макет' });
  assert.equal(s.isError, false, s.text);
  const th = t.g.read('dms/u1_u2');
  assert.deepEqual(th.members, ['u1', 'u2']);
  assert.equal(th.unread.u2, 1);
  assert.equal(th.lastMessage.text, 'Привет! Посмотри макет');

  const l2 = await tool(t, tk2, 'list_dms', { contacts: true });
  assert.equal(l2.data.dms[0].person, 'Анна');
  assert.equal(l2.data.dms[0].unread, 1);
  assert.ok(l2.data.contacts.some((c) => c.id === 'u3'));
  const r2 = await tool(t, tk2, 'read_dm', { person: 'Анна', mark_read: true });
  assert.equal(r2.data.messages[0].text, 'Привет! Посмотри макет');
  assert.equal(r2.data.messages[0].via_claude, true);
  assert.equal(t.g.read('dms/u1_u2').unread.u2, 0);

  t.g.put('dms/u1_u2', { ...t.g.read('dms/u1_u2'), blocked: { u2: Date.now() } });
  assert.match((await tool(t, tk1, 'send_dm', { person: 'u2', text: 'ещё' })).text, /заблокирован/);
});

test('«Позвать в созвон»: без подключённых звонков — понятная ошибка; иначе ссылка для входа', async () => {
  const t = seed();
  const { access_token: tk1 } = await connect(t, 'u1');
  assert.match((await tool(t, tk1, 'invite_to_call', { board_id: B })).text, /не подключены/);
  Object.assign(t.env, { CF_REALTIME_APP_ID: 'app1', CF_REALTIME_APP_SECRET: 'sec1' });
  assert.match((await tool(t, tk1, 'invite_to_call', { board_id: B, people: ['Пётр'] })).text, /нет участника/);
  const r = await tool(t, tk1, 'invite_to_call', { board_id: B, people: ['Марина'] });
  assert.equal(r.isError, false, r.text);
  assert.equal(r.data.join_url, 'https://blocko.cloud/board.html?b=b1&call=1');
});
