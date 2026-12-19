// Инструменты Claude: проект и колонки, участники, удаление проекта, аналитика, архив, журнал, планер.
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
    owner: 'u1', members: ['u1', 'u2', 'u3'], title: 'Агентство', isActivityEnabled: true,
    users: { u1: { name: 'Анна', role: 'owner' }, u2: { name: 'Марина', role: 'editor' }, u3: { name: 'Клиент', role: 'viewer' } },
    spaces: [{ id: 'default', name: 'Главная' }, { id: 'sp2', name: 'Маркетинг' }],
    columns: [{ id: 1, name: 'Бэклог', spaceId: 'default' }, { id: 2, name: 'В работе', spaceId: 'default' }, { id: 3, name: 'Готово', spaceId: 'default' }, { id: 4, name: 'Идеи', spaceId: 'sp2' }],
  });
  t.g.put(`boards/${B}/cards/c1`, { title: 'Лендинг', columnId: 1, dueDate: '2020-01-01', tags: ['tag_user_u2'] });
  t.g.put(`boards/${B}/cards/c2`, { title: 'Баннер', columnId: 3, history: [{ kind: 'move', at: Date.now(), to: 'Готово' }] });
  t.g.put(`boards/${B}/cards/c3`, { title: 'Старое', columnId: 2, archived: true, description: 'черновик' });
  return t;
}
test.beforeEach(() => _resetRateLimit());

test('проект: переименовать, порядок колонок, удалить колонку с переносом, вкладку — только пустую', async () => {
  const t = seed();
  const { access_token: tk1 } = await connect(t, 'u1');
  const { access_token: tk2 } = await connect(t, 'u2');
  assert.match((await tool(t, tk2, 'update_board', { board_id: B, title: 'X' })).text, /только владелец/);
  assert.equal((await tool(t, tk1, 'update_board', { board_id: B, title: 'Агентство 2', week_norm_hours: 35 })).isError, false);
  assert.equal(t.g.read(`boards/${B}`).title, 'Агентство 2');
  assert.equal(t.g.read(`boards/${B}`).weekNorm, 35);

  assert.match((await tool(t, tk2, 'reorder_columns', { board_id: B, column_ids: ['3', '1'] })).text, /все колонки/);
  assert.equal((await tool(t, tk2, 'reorder_columns', { board_id: B, column_ids: ['2', '1', '3'] })).isError, false);
  assert.deepEqual(t.g.read(`boards/${B}`).columns.map((c) => c.id), [2, 1, 3, 4]);

  assert.match((await tool(t, tk2, 'delete_column', { board_id: B, column_id: '1' })).text, /move_cards_to/);
  const del = await tool(t, tk2, 'delete_column', { board_id: B, column_id: '1', move_cards_to: '2' });
  assert.equal(del.isError, false, del.text);
  assert.equal(t.g.read(`boards/${B}/cards/c1`).columnId, '2');
  assert.deepEqual(t.g.read(`boards/${B}`).columns.map((c) => c.id), [2, 3, 4]);

  t.g.put(`boards/${B}/cards/c4`, { title: 'Идея', columnId: 4 });
  assert.match((await tool(t, tk2, 'delete_space', { board_id: B, space_id: 'sp2' })).text, /задач/);
  assert.equal((await tool(t, tk2, 'archive_card', { board_id: B, card_id: 'c4' })).isError, false);
  assert.equal((await tool(t, tk2, 'delete_space', { board_id: B, space_id: 'sp2' })).isError, false);
  assert.deepEqual(t.g.read(`boards/${B}`).spaces.map((s) => s.id), ['default']);
  assert.match((await tool(t, tk2, 'delete_space', { board_id: B, space_id: 'default' })).text, /хотя бы одна/);
});

test('участники: ссылка-приглашение, роль, исключение; удаление проекта с подтверждением названия', async () => {
  const t = seed();
  const { access_token: tk1 } = await connect(t, 'u1');
  const { access_token: tk3 } = await connect(t, 'u3');
  const inv = await tool(t, tk1, 'invite_link', { board_id: B, role: 'viewer' });
  assert.equal(inv.data.link, `https://blocko.cloud/?join=${B}&r=viewer&ref=u1`);
  assert.match((await tool(t, tk3, 'invite_link', { board_id: B })).text, /владелец и редакторы/);
  const role = await tool(t, tk1, 'set_member_role', { board_id: B, member: 'Клиент', role: 'editor' });
  assert.equal(role.isError, false, role.text);
  assert.equal(t.g.read(`boards/${B}`).users.u3.role, 'editor');
  const rm = await tool(t, tk1, 'remove_member', { board_id: B, member: 'Марина' });
  assert.equal(rm.isError, false, rm.text);
  assert.deepEqual(t.g.read(`boards/${B}`).members, ['u1', 'u3']);
  assert.equal(t.g.read(`boards/${B}`).users.u2, undefined);

  assert.match((await tool(t, tk1, 'delete_board', { board_id: B, confirm_title: 'Другое' })).text, /не совпадает/);
  assert.match((await tool(t, tk3, 'delete_board', { board_id: B, confirm_title: 'Агентство' })).text, /только владелец/);
  const d = await tool(t, tk1, 'delete_board', { board_id: B, confirm_title: 'агентство' });
  assert.equal(d.isError, false, d.text);
  assert.equal(t.g.has(`boards/${B}`), false);
  assert.equal(t.g.has(`boards/${B}/cards/c1`), false);
});

test('аналитика, архив, журнал', async () => {
  const t = seed();
  t.g.put(`boards/${B}/activity/a1`, { text: 'Создала задачу', user: { name: 'Марина' }, timestamp: new Date() });
  const { access_token: tk } = await connect(t, 'u2');
  const s = await tool(t, tk, 'board_stats', { board_id: B });
  assert.equal(s.isError, false, s.text);
  assert.equal(s.data.tasks, 2);
  assert.equal(s.data.done, 1);
  assert.equal(s.data.overdue, 1);
  assert.equal(s.data.done_this_week, 1);
  assert.deepEqual(s.data.by_assignee, [{ name: 'Марина', open: 1, overdue: 1 }]);
  const ar = await tool(t, tk, 'list_archive', { board_id: B, query: 'черновик' });
  assert.deepEqual(ar.data.cards.map((c) => c.id), ['c3']);
  const act = await tool(t, tk, 'read_activity', { board_id: B });
  assert.equal(act.data.entries[0].who, 'Марина');
});

test('планер: список планов, событие с повтором, правка и удаление; чужой план только читать', async () => {
  const t = seed();
  t.g.put('users/u1', { name: 'Анна', scheduleFolders: { 'Мои планы': [{ id: 'sch_1', title: 'Смены', isShared: false }], 'Открытые': [{ id: 'sch_x', title: 'Чужой', isShared: true }] } });
  t.g.put('schedules_v2/sch_x', { id: 'sch_x', owner: 'u9', items: [] });
  const { access_token: tk } = await connect(t, 'u1');
  const l = await tool(t, tk, 'list_schedules');
  assert.deepEqual(l.data.schedules.map((p) => p.id), ['primary', 'sch_1', 'sch_x']);
  const add = await tool(t, tk, 'add_schedule_event', { schedule_id: 'sch_1', title: 'Смена Марины', date: '2026-12-21', start: '09:00', end: '18:00', color: 'blue', repeat_weeks: 2 });
  assert.equal(add.isError, false, add.text);
  assert.deepEqual(add.data.added.map((e) => e.date), ['2026-12-21', '2026-12-28', '2027-01-04']);
  const doc = t.g.read('schedules_v2/sch_1');
  assert.equal(doc.owner, 'u1');
  assert.equal(doc.items.length, 3);
  const g = await tool(t, tk, 'get_schedule', { schedule_id: 'sch_1', from: '2026-12-20', to: '2026-12-31' });
  assert.equal(g.data.events.length, 2);
  const upd = await tool(t, tk, 'update_schedule_event', { schedule_id: 'sch_1', event_id: g.data.events[0].id, end: '17:00' });
  assert.equal(upd.data.event.end, '17:00');
  assert.match((await tool(t, tk, 'update_schedule_event', { schedule_id: 'sch_1', event_id: g.data.events[0].id, end: '08:00' })).text, /позже начала/);
  assert.equal((await tool(t, tk, 'update_schedule_event', { schedule_id: 'sch_1', event_id: g.data.events[1].id, delete: true })).isError, false);
  assert.equal(t.g.read('schedules_v2/sch_1').items.length, 2);
  assert.match((await tool(t, tk, 'add_schedule_event', { schedule_id: 'sch_x', title: 'X', date: '2026-12-21', start: '09:00', end: '10:00' })).text, /только автор/);
  // первый план — в schedules_v2/primary_<uid>
  assert.equal((await tool(t, tk, 'add_schedule_event', { title: 'Звонок', date: '2026-12-22', start: '10:00', end: '10:30' })).isError, false);
  assert.equal(t.g.read('schedules_v2/primary_u1').items.length, 1);
});
