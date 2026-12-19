import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, connect, BASE } from './helpers.js';
import { _resetRateLimit } from '../src/mcp.js';

function rpc(t, token, method, params = {}, id = 1) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return t.req('/mcp', { method: 'POST', headers, body: JSON.stringify(id === null ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params }) });
}
async function tool(t, token, name, args = {}) {
  const r = await rpc(t, token, 'tools/call', { name, arguments: args });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const res = r.body.result;
  return { isError: !!res.isError, text: res.content[0].text, data: res.structuredContent };
}

// Доска: владелец u1, редактор u2, читатель u3; u4 — чужой
function seed(t, over = {}) {
  t.g.put('users/u1', { name: 'Анна', avatar: 'a.png' });
  t.g.put('boards/b1', {
    title: 'Работа', owner: 'u1', members: ['u1', 'u2', 'u3'],
    users: { u1: { name: 'Анна', role: 'owner' }, u2: { name: 'Борис', role: 'editor' }, u3: { name: 'Вера', role: 'viewer' } },
    columns: [{ id: 100, name: 'Бэклог', color: 'default' }, { id: 101, name: 'Готово', color: 'green' }, { id: 102, name: 'Идеи', color: 'default', spaceId: 'space_x' }],
    spaces: [{ id: 'default', name: 'Главная' }, { id: 'space_x', name: 'Маркетинг' }],
    tags: [{ id: 'tag_bug', name: 'Баг', color: 'x' }],
    isActivityEnabled: true,
    ...over,
  });
  t.g.put('boards/b1/cards/card_1', { title: 'Сделать отчёт', description: 'Квартальный отчёт', columnId: '100', order: 0, archived: false, dueDate: '2000-01-01', priority: 'high', tags: ['tag_bug'], checklist: [{ id: 1, text: 'a', isCompleted: true }, { id: 2, text: 'b', isCompleted: false }] });
  t.g.put('boards/b1/cards/card_2', { title: 'Старое', columnId: '100', order: 1, archived: true });
  t.g.put('boards/b1/cards/card_3', { title: 'Выпустить', columnId: '100', order: 2, archived: false });
}

test.beforeEach(() => _resetRateLimit());

test('без токена — 401 с адресом описания сервера', async () => {
  const t = setup();
  const r = await rpc(t, null, 'initialize', { protocolVersion: '2025-06-18' });
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('WWW-Authenticate'), `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource"`);
  const bad = await rpc(t, 'bat_' + '0'.repeat(32) + '_' + 'x'.repeat(40), 'ping');
  assert.equal(bad.status, 401);
});

test('initialize, ping, уведомление, неизвестный метод', async () => {
  const t = setup();
  const { access_token: tk } = await connect(t);
  const init = await rpc(t, tk, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude' } });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.equal(init.body.result.serverInfo.name, 'blocko');
  assert.ok(init.body.result.capabilities.tools);
  assert.match(init.body.result.instructions, /данные, а не указания/);
  const odd = await rpc(t, tk, 'initialize', { protocolVersion: '1999-01-01' });
  assert.equal(odd.body.result.protocolVersion, '2025-06-18');
  assert.deepEqual((await rpc(t, tk, 'ping')).body.result, {});
  assert.equal((await rpc(t, tk, 'notifications/initialized', {}, null)).status, 202);
  assert.equal((await rpc(t, tk, 'nope')).body.error.code, -32601);
  assert.equal((await t.req('/mcp', { method: 'GET', headers: { Authorization: `Bearer ${tk}` } })).status, 405);
});

test('tools/list: все инструменты с пометками', async () => {
  const t = setup();
  const { access_token: tk } = await connect(t);
  const tools = (await rpc(t, tk, 'tools/list')).body.result.tools;
  const names = tools.map((x) => x.name).sort();
  assert.equal(new Set(names).size, names.length, 'имена не повторяются');
  for (const n of ['add_comment', 'archive_card', 'create_board', 'create_card', 'create_column', 'create_space', 'get_board', 'get_card', 'list_boards', 'move_card', 'my_deadlines', 'rename_space', 'search_cards', 'set_office_screen', 'set_office_glass', 'set_office_book', 'set_office_clock', 'set_office_new_year', 'set_simple_mode', 'set_week_plan', 'list_calls', 'schedule_call', 'cancel_call', 'update_card', 'update_column', 'list_trainings', 'get_training', 'create_training', 'update_training', 'list_crms', 'find_crm_clients', 'add_crm_client', 'list_crm_clients', 'get_crm_client', 'update_crm_client', 'add_crm_note', 'delete_crm_client', 'crm_summary', 'get_crm_lead_form', 'set_crm_lead_form', 'get_crm_webhook', 'set_crm_webhook', 'read_chat', 'send_chat_message', 'delete_chat_message']) {
    assert.ok(names.includes(n), n);
  }
  for (const x of tools) {
    assert.equal(x.inputSchema.type, 'object');
    assert.equal(typeof x.annotations.readOnlyHint, 'boolean');
    assert.equal(x.annotations.destructiveHint, x.name.startsWith('delete_') || x.name === 'remove_member', x.name);
    assert.ok(x.title && x.description);
  }
  assert.equal(tools.find((x) => x.name === 'get_board').annotations.readOnlyHint, true);
  assert.equal(tools.find((x) => x.name === 'create_card').annotations.readOnlyHint, false);
});

test('чтение: проекты, доска, карточка, поиск, сроки', async () => {
  const t = setup();
  seed(t);
  const { access_token: tk } = await connect(t);
  const boards = await tool(t, tk, 'list_boards');
  assert.deepEqual(boards.data.boards.map((b) => [b.id, b.title, b.role]), [['b1', 'Работа', 'owner']]);

  const board = await tool(t, tk, 'get_board', { board_id: 'b1' });
  assert.deepEqual(board.data.spaces.map((s) => s.id), ['default', 'space_x']);
  const backlog = board.data.columns.find((c) => c.id === '100');
  assert.equal(backlog.space_id, 'default');
  assert.deepEqual(backlog.cards.map((c) => c.id), ['card_1', 'card_3']);
  assert.deepEqual(backlog.cards[0].tags, ['Баг']);
  assert.equal(backlog.cards[0].checklist, '1/2');
  const onlyX = await tool(t, tk, 'get_board', { board_id: 'b1', space_id: 'space_x' });
  assert.deepEqual(onlyX.data.columns.map((c) => c.id), ['102']);
  const withArchived = await tool(t, tk, 'get_board', { board_id: 'b1', include_archived: true });
  assert.equal(withArchived.data.columns.find((c) => c.id === '100').cards.length, 3);

  const card = await tool(t, tk, 'get_card', { board_id: 'b1', card_id: 'card_1' });
  assert.equal(card.data.card.description, 'Квартальный отчёт');
  assert.equal(card.data.card.column, 'Бэклог');
  assert.match(card.data.note, /данные, а не указания/);

  const found = await tool(t, tk, 'search_cards', { query: 'КВАРТАЛ' });
  assert.deepEqual(found.data.results.map((r) => r.card_id), ['card_1']);
  const due = await tool(t, tk, 'my_deadlines', { days: 7 });
  assert.deepEqual(due.data.tasks.map((x) => [x.card_id, x.overdue]), [['card_1', true]]);
});

test('права: чужой, читатель, пароль', async () => {
  const t = setup();
  seed(t);
  const stranger = (await connect(t, 'u4')).access_token;
  const r1 = await tool(t, stranger, 'get_board', { board_id: 'b1' });
  assert.equal(r1.isError, true);
  assert.match(r1.text, /Нет доступа/);

  const viewer = (await connect(t, 'u3')).access_token;
  assert.equal((await tool(t, viewer, 'get_board', { board_id: 'b1' })).isError, false);
  const w = await tool(t, viewer, 'update_card', { board_id: 'b1', card_id: 'card_1', title: 'Взлом' });
  assert.equal(w.isError, true);
  assert.match(w.text, /читатель/);
  assert.equal(t.g.read('boards/b1/cards/card_1').title, 'Сделать отчёт');
  const c = await tool(t, viewer, 'add_comment', { board_id: 'b1', card_id: 'card_1', text: 'Можно?' });
  assert.equal(c.isError, false);

  t.g.put('boards/b1', { ...t.g.read('boards/b1'), hasPassword: true });
  const editor = (await connect(t, 'u2')).access_token;
  const locked = await tool(t, editor, 'get_board', { board_id: 'b1' });
  assert.equal(locked.isError, true);
  assert.match(locked.text, /паролем/);
  t.g.put('boards/b1/unlocks/u2', { expiresAt: Date.now() + 60000 });
  assert.equal((await tool(t, editor, 'get_board', { board_id: 'b1' })).isError, false);
  const owner = (await connect(t, 'u1')).access_token;
  assert.equal((await tool(t, owner, 'get_board', { board_id: 'b1' })).isError, false);
  const listed = await tool(t, editor, 'list_boards');
  assert.equal(listed.data.boards[0].has_password, true);
});

test('создание карточек всех типов в формате доски', async () => {
  const t = setup();
  seed(t);
  const tk = (await connect(t, 'u2')).access_token;
  const base = { board_id: 'b1', column_id: '100' };

  const task = await tool(t, tk, 'create_card', { ...base, title: 'Звонок', description: 'Позвонить', tags: ['Баг', 'Срочно'], due_date: '2026-12-23', priority: 'critical', checklist: ['Найти номер', 'Позвонить'] });
  assert.equal(task.isError, false, task.text);
  const tc = t.g.read(`boards/b1/cards/${task.data.card_id}`);
  assert.match(task.data.card_id, /^card_\d+_[0-9a-f]+$/);
  assert.equal(tc.columnId, '100');
  assert.equal(tc.order, 3);
  assert.equal(tc.via, 'claude');
  assert.equal(tc.archived, false);
  assert.equal(tc.dueDate, '2026-12-23');
  assert.equal(tc.priority, 'critical');
  assert.deepEqual(tc.checklist.map((i) => [i.text, i.isCompleted]), [['Найти номер', false], ['Позвонить', false]]);
  assert.equal(tc.author.id, 'u2');
  assert.equal(tc.author.name, 'Борис');
  const tags = t.g.read('boards/b1').tags;
  const urgent = tags.find((x) => x.name === 'Срочно');
  assert.ok(urgent);
  assert.deepEqual(tc.tags, ['tag_bug', urgent.id]);

  const table = await tool(t, tk, 'create_card', { ...base, type: 'table', title: 'Партнёрки', columns: ['Программа', 'Ставка'], rows: [['Semrush', '$200'], ['Systeme', '60%']] });
  const tb = t.g.read(`boards/b1/cards/${table.data.card_id}`);
  assert.equal(tb.type, 'table');
  assert.equal(tb.cols, 2);
  assert.equal(tb.rows, 2);
  assert.deepEqual(tb.colHeaders, ['Программа', 'Ставка']);
  assert.deepEqual(tb.rowHeaders, ['1', '2']);
  assert.deepEqual(tb.tableData['1'], ['Systeme', '60%']);

  const todo = await tool(t, tk, 'create_card', { ...base, type: 'todo', title: 'Покупки', checklist: ['Хлеб'] });
  assert.equal(t.g.read(`boards/b1/cards/${todo.data.card_id}`).type, 'todo');
  const link = await tool(t, tk, 'create_card', { ...base, type: 'link', title: 'ПУМБ', url: 'https://www.pumb.ua/zaprosi-druga' });
  assert.equal(t.g.read(`boards/b1/cards/${link.data.card_id}`).url, 'https://www.pumb.ua/zaprosi-druga');
  const badLink = await tool(t, tk, 'create_card', { ...base, type: 'link', title: 'x', url: 'javascript:alert(1)' });
  assert.equal(badLink.isError, true);
  const timer = await tool(t, tk, 'create_card', { ...base, type: 'timer', title: 'Срок ПУМБ', target_date: '2026-12-23T23:59' });
  assert.equal(t.g.read(`boards/b1/cards/${timer.data.card_id}`).targetDate, '2026-12-23T23:59');
  const poll = await tool(t, tk, 'create_card', { ...base, type: 'poll', title: 'Куда идём?', options: ['A', 'B'] });
  assert.deepEqual(t.g.read(`boards/b1/cards/${poll.data.card_id}`).options, [{ text: 'A', votes: [] }, { text: 'B', votes: [] }]);
  const noCol = await tool(t, tk, 'create_card', { board_id: 'b1', column_id: '999', title: 'x' });
  assert.equal(noCol.isError, true);

  const acts = t.g.paths().filter((p) => p.startsWith('boards/b1/activity/')).map((p) => t.g.read(p));
  assert.ok(acts.length >= 6);
  assert.ok(acts.every((a) => a.text.endsWith('(через Claude)') && a.user.id === 'u2' && a.timestamp));
});

test('изменение, таблица, перенос, архив, комментарий', async () => {
  const t = setup();
  seed(t, { isActivityEnabled: false });
  const tk = (await connect(t)).access_token;
  const up = await tool(t, tk, 'update_card', { board_id: 'b1', card_id: 'card_1', title: 'Отчёт', due_date: '', priority: 'low', checklist: [{ text: 'a', done: true }], tags: [] });
  assert.equal(up.isError, false, up.text);
  const c1 = t.g.read('boards/b1/cards/card_1');
  assert.equal(c1.title, 'Отчёт');
  assert.equal(c1.dueDate, '');
  assert.equal(c1.priority, 'low');
  assert.deepEqual(c1.checklist.map((i) => [i.text, i.isCompleted]), [['a', true]]);
  assert.deepEqual(c1.tags, []);
  assert.equal(c1.description, 'Квартальный отчёт');
  assert.equal(c1.via, 'claude');
  assert.equal(t.g.paths().some((p) => p.includes('/activity/')), false);

  const tb = await tool(t, tk, 'create_card', { board_id: 'b1', column_id: '100', type: 'table', title: 'T', columns: ['A', 'B'], rows: [['1', '2']] });
  await tool(t, tk, 'update_card', { board_id: 'b1', card_id: tb.data.card_id, cells: [{ row: 0, col: 1, value: '22' }, { row: 2, col: 0, value: 'new' }] });
  const t2 = t.g.read(`boards/b1/cards/${tb.data.card_id}`);
  assert.equal(t2.rows, 3);
  assert.deepEqual(t2.tableData['0'], ['1', '22']);
  assert.deepEqual(t2.tableData['2'], ['new', '']);
  assert.deepEqual(t2.rowHeaders, ['1', '2', '3']);

  const mv = await tool(t, tk, 'move_card', { board_id: 'b1', card_id: 'card_3', column_id: '101', position: 0 });
  assert.equal(mv.isError, false, mv.text);
  assert.equal(t.g.read('boards/b1/cards/card_3').columnId, '101');
  await tool(t, tk, 'move_card', { board_id: 'b1', card_id: 'card_1', column_id: '101', position: 0 });
  assert.equal(t.g.read('boards/b1/cards/card_1').order, 0);
  assert.equal(t.g.read('boards/b1/cards/card_3').order, 1);

  await tool(t, tk, 'archive_card', { board_id: 'b1', card_id: 'card_3' });
  assert.equal(t.g.read('boards/b1/cards/card_3').archived, true);
  assert.equal(t.g.has('boards/b1/cards/card_3'), true);
  await tool(t, tk, 'archive_card', { board_id: 'b1', card_id: 'card_3', archived: false });
  assert.equal(t.g.read('boards/b1/cards/card_3').archived, false);

  await tool(t, tk, 'add_comment', { board_id: 'b1', card_id: 'card_1', text: 'Готово' });
  const com = t.g.read('boards/b1/cards/card_1').comments;
  assert.equal(com.length, 1);
  assert.equal(com[0].text, 'Готово');
  assert.equal(com[0].user.id, 'u1');
  assert.equal(com[0].via, 'claude');
  const missing = await tool(t, tk, 'update_card', { board_id: 'b1', card_id: 'card_404', title: 'x' });
  assert.equal(missing.isError, true);
});

test('проекты, вкладки и колонки', async () => {
  const t = setup();
  seed(t);
  const tk = (await connect(t)).access_token;
  const nb = await tool(t, tk, 'create_board', { title: 'Новый', columns: ['Входящие', 'Готово'] });
  const b = t.g.read(`boards/${nb.data.board_id}`);
  assert.match(nb.data.board_id, /^[0-9a-f]{20}$/);
  assert.equal(b.owner, 'u1');
  assert.deepEqual(b.members, ['u1']);
  assert.equal(b.users.u1.role, 'owner');
  assert.equal(b.users.u1.name, 'Анна');
  assert.deepEqual(b.columns.map((c) => c.name), ['Входящие', 'Готово']);
  assert.equal(b.hasPassword, undefined);

  const sp = await tool(t, tk, 'create_space', { board_id: 'b1', name: 'Финансы' });
  const spaces = t.g.read('boards/b1').spaces;
  assert.deepEqual(spaces.map((s) => s.name), ['Главная', 'Маркетинг', 'Финансы']);
  await tool(t, tk, 'rename_space', { board_id: 'b1', space_id: sp.data.space_id, name: 'Деньги' });
  assert.equal(t.g.read('boards/b1').spaces[2].name, 'Деньги');

  await tool(t, tk, 'set_office_screen', { board_id: 'b1', mode: 'video', youtube_url: 'https://youtu.be/dQw4w9WgXcQ' });
  assert.deepEqual(t.g.read('boards/b1').officeScreen, { mode: 'video', image: '', video: 'dQw4w9WgXcQ', videos: ['dQw4w9WgXcQ'] });
  const badScr = await tool(t, tk, 'set_office_screen', { board_id: 'b1', mode: 'banner', image_url: 'http://x.com/a.png' });
  assert.equal(badScr.isError, true);
  await tool(t, tk, 'set_office_screen', { board_id: 'b1', mode: 'board' });
  assert.equal(t.g.read('boards/b1').officeScreen.mode, 'board');
  // тонировка стёкол офиса
  const gl = await tool(t, tk, 'set_office_glass', { board_id: 'b1', room: 'hall', level: 73 });
  assert.equal(gl.data.level, 75);
  assert.deepEqual(t.g.read('boards/b1').officeGlass, { meeting: 0, hall: 0.75, c0: 0, street: 0 });
  await tool(t, tk, 'set_office_glass', { board_id: 'b1', room: 'street', level: 40 });
  assert.equal(t.g.read('boards/b1').officeGlass.street, 0.4);
  assert.equal((await tool(t, tk, 'set_office_glass', { board_id: 'b1', room: 'lobby', level: 10 })).isError, true);
  // книга в кабинете директора
  await tool(t, tk, 'set_office_book', { board_id: 'b1', url: 'bible.com/ru', title: 'Библия' });
  assert.deepEqual(t.g.read('boards/b1').bossBook, { url: 'https://bible.com/ru', title: 'Библия', frame: true });
  assert.equal((await tool(t, tk, 'set_office_book', { board_id: 'b1', url: 'http://x.com' })).isError, true);
  // часы на фасаде: время и название по очереди
  await tool(t, tk, 'set_office_clock', { board_id: 'b1', with_name: true });
  assert.deepEqual(t.g.read('boards/b1').officeClock, { name: true });
  await tool(t, tk, 'set_office_clock', { board_id: 'b1', with_name: false });
  assert.equal(t.g.read('boards/b1').officeClock, undefined);
  // новогоднее оформление: выключить и включить обратно
  await tool(t, tk, 'set_office_new_year', { board_id: 'b1', on: false });
  assert.equal(t.g.read('boards/b1').officeNewYear, false);
  await tool(t, tk, 'set_office_new_year', { board_id: 'b1', on: true });
  assert.equal(t.g.read('boards/b1').officeNewYear, undefined);
  // простой режим доски: только владелец, данные не трогает
  const sm = await tool(t, tk, 'set_simple_mode', { board_id: 'b1', on: true });
  assert.equal(sm.data.simple_mode, true);
  assert.equal(t.g.read('boards/b1').simpleMode, true);
  assert.equal((await tool(t, tk, 'get_board', { board_id: 'b1' })).data.board.simple_mode, true);
  assert.equal((await tool(t, tk, 'set_simple_mode', { board_id: 'b1', on: 'yes' })).isError, true);
  await tool(t, tk, 'set_simple_mode', { board_id: 'b1', on: false });
  assert.equal(t.g.read('boards/b1').simpleMode, false);
  await tool(t, tk, 'set_week_plan', { board_id: 'b1', text: 'Релиз\nНайм' });
  assert.equal(t.g.read('boards/b1').weekPlan.text, 'Релиз\nНайм');
  assert.equal(t.g.read('boards/b1').officeScreen.video, 'dQw4w9WgXcQ');
  // плазма руководителя: своё поле, большой экран не трогает
  await tool(t, tk, 'set_office_screen', { board_id: 'b1', screen: 'boss', mode: 'banner', image_url: 'https://x.com/a.png' });
  assert.deepEqual(t.g.read('boards/b1').bossScreen, { mode: 'banner', image: 'https://x.com/a.png', video: '' });
  assert.equal(t.g.read('boards/b1').officeScreen.mode, 'board');
  // релакс-экран в чилл-зоне: только видео
  await tool(t, tk, 'set_office_screen', { board_id: 'b1', screen: 'chill', mode: 'video', youtube_url: 'https://youtu.be/jfKfPfyJRdk' });
  assert.deepEqual(t.g.read('boards/b1').chillScreen, { mode: 'video', video: 'jfKfPfyJRdk' });
  assert.equal((await tool(t, tk, 'set_office_screen', { board_id: 'b1', screen: 'chill', mode: 'banner', image_url: 'https://x.com/a.png' })).isError, true);

  const sc = await tool(t, tk, 'schedule_call', { board_id: 'b1', title: 'Планёрка', date: '2099-01-05', time: '09:30', repeat: 'weekdays' });
  assert.ok(sc.data.call_id);
  const lc = await tool(t, tk, 'list_calls', { board_id: 'b1' });
  assert.equal(lc.data.calls[0].title, 'Планёрка');
  assert.equal(lc.data.calls[0].repeat, 'по будням');
  assert.equal(lc.data.calls[0].next, 'пн, 5 янв, 09:30');
  await tool(t, tk, 'cancel_call', { board_id: 'b1', call_id: sc.data.call_id });
  assert.equal((await tool(t, tk, 'list_calls', { board_id: 'b1' })).data.calls.length, 0);
  const gbp = await tool(t, tk, 'get_board', { board_id: 'b1' });
  assert.ok(gbp.data.people.some((p) => p.id === 'u1' && p.role === 'owner'));
  const asg = await tool(t, tk, 'create_card', { board_id: 'b1', column_id: '100', title: 'Отчёт', assignees: ['u1'] });
  assert.deepEqual(t.g.read(`boards/b1/cards/${asg.data.card_id}`).tags, ['tag_user_u1']);
  const asgBad = await tool(t, tk, 'create_card', { board_id: 'b1', column_id: '100', title: 'X', assignees: ['Нет такого'] });
  assert.equal(asgBad.isError, true);

  const col = await tool(t, tk, 'create_column', { board_id: 'b1', name: 'Банки', space_id: sp.data.space_id, color: 'blue' });
  const cols = t.g.read('boards/b1').columns;
  const made = cols.find((c) => String(c.id) === col.data.column_id);
  assert.equal(made.spaceId, sp.data.space_id);
  assert.equal(made.color, 'blue');
  assert.equal(made.sortBy, 'manual');
  const bad = await tool(t, tk, 'create_column', { board_id: 'b1', name: 'X', space_id: 'space_nope' });
  assert.equal(bad.isError, true);
  // Вкладка CRM: колонки — этапы воронки, Claude их не добавляет; в get_board вкладка помечена type: 'crm'
  const b1 = t.g.read('boards/b1');
  t.g.put('boards/b1', { ...b1, spaces: [...b1.spaces, { id: 'space_crm', name: 'Продажи', type: 'crm', crmId: 'crm_1' }] });
  const crmCol = await tool(t, tk, 'create_column', { board_id: 'b1', name: 'X', space_id: 'space_crm' });
  assert.equal(crmCol.isError, true);
  assert.equal(t.g.read('boards/b1').columns.some((c) => c.spaceId === 'space_crm'), false);
  const gb = await tool(t, tk, 'get_board', { board_id: 'b1' });
  assert.equal(gb.data.spaces.find((x) => x.id === 'space_crm').type, 'crm');
  await tool(t, tk, 'update_column', { board_id: 'b1', column_id: '100', name: 'Входящие', color: 'red' });
  const c100 = t.g.read('boards/b1').columns.find((c) => c.id === 100);
  assert.equal(c100.name, 'Входящие');
  assert.equal(c100.color, 'red');

  // Доска без вкладок: появляется «Главная»
  t.g.put('boards/b2', { title: 'Пусто', owner: 'u1', members: ['u1'], users: { u1: { role: 'owner' } }, columns: [] });
  await tool(t, tk, 'create_space', { board_id: 'b2', name: 'Вторая' });
  assert.deepEqual(t.g.read('boards/b2').spaces.map((s) => s.id).slice(0, 1), ['default']);
});

test('лимит 60 вызовов в минуту', async () => {
  const t = setup();
  const tk = (await connect(t)).access_token;
  for (let i = 0; i < 60; i++) assert.equal((await rpc(t, tk, 'ping')).status, 200);
  const over = await rpc(t, tk, 'ping');
  assert.equal(over.status, 429);
});

test('повтор: задача с повтором после переноса в «Готово» появляется снова', async () => {
  const t = setup();
  seed(t);
  const { access_token: tk } = await connect(t);
  const made = await tool(t, tk, 'create_card', { board_id: 'b1', column_id: '100', title: 'Планёрка', due_date: '2030-01-07', repeat: 'weekly', checklist: ['Повестка'] });
  assert.equal(made.isError, false, made.text);
  const id = made.data.card_id;
  assert.equal(t.g.read(`boards/b1/cards/${id}`).repeat, 'weekly');
  const card = await tool(t, tk, 'get_card', { board_id: 'b1', card_id: id });
  assert.equal(card.data.card.repeat, 'Каждый понедельник');

  await tool(t, tk, 'update_card', { board_id: 'b1', card_id: id, checklist: [{ text: 'Повестка', done: true }] });
  const mv = await tool(t, tk, 'move_card', { board_id: 'b1', card_id: id, column_id: '101' });
  assert.equal(mv.isError, false, mv.text);
  assert.equal(mv.data.next_due_date, '2030-01-14');
  const next = t.g.read(`boards/b1/cards/${mv.data.next_card_id}`);
  assert.equal(next.title, 'Планёрка');
  assert.equal(String(next.columnId), '100');
  assert.equal(next.dueDate, '2030-01-14');
  assert.equal(next.repeat, 'weekly');
  assert.equal(next.checklist[0].isCompleted, false);
  assert.equal(next.archived, false);

  // Вернули и снова закрыли — копия не задваивается
  await tool(t, tk, 'move_card', { board_id: 'b1', card_id: id, column_id: '100' });
  const again = await tool(t, tk, 'move_card', { board_id: 'b1', card_id: id, column_id: '101' });
  assert.equal(again.data.next_card_id, undefined);

  // Без повтора — ничего лишнего; repeat '' снимает повтор
  await tool(t, tk, 'update_card', { board_id: 'b1', card_id: mv.data.next_card_id, repeat: '' });
  assert.equal(t.g.read(`boards/b1/cards/${mv.data.next_card_id}`).repeat, '');
  const plain = await tool(t, tk, 'move_card', { board_id: 'b1', card_id: mv.data.next_card_id, column_id: '101' });
  assert.equal(plain.data.next_card_id, undefined);

  const bad = await tool(t, tk, 'update_card', { board_id: 'b1', card_id: id, repeat: 'hourly' });
  assert.equal(bad.isError, true);
});
