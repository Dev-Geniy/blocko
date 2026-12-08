import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { setup, connect } from './helpers.js';
import { _resetRateLimit } from '../src/mcp.js';

// Те же функции, что работают в браузере на офлайн-доске
const sandbox = {};
vm.runInNewContext(readFileSync(new URL('../../claude-bridge.js', import.meta.url), 'utf8'), { window: sandbox });
// JSON: объекты из vm живут в другом «мире», приводим к обычным
const plain = (v) => JSON.parse(JSON.stringify(v));
const snapshotOf = (b) => plain(sandbox.BlockoBridgeOps.snapshotOf(b));
const applyOps = (b, ops) => plain(sandbox.BlockoBridgeOps.applyOps(b, ops));

const LOCAL = 'local_1796715765859';
function localBoard() {
  return {
    id: LOCAL, title: 'Chernov v dele', owner: 'u1', password: 'secret',
    spaces: [{ id: 'default', name: 'Главная' }, { id: 'space_bank', name: 'Банки' }],
    tags: [{ id: 'tag_plan', name: 'План', color: 'x' }],
    columns: [
      { id: 1, name: 'Бэклог', color: 'default', cards: [{ id: 'card_a', title: 'ПУМБ', dueDate: '2000-01-01', columnId: '1' }, { id: 'card_b', title: 'Райф', columnId: '1' }] },
      { id: 2, name: 'Готово', color: 'green', spaceId: 'space_bank', cards: [] },
    ],
  };
}

/** Устройство пользователя: отвечает на задания так же, как claude-bridge.js */
function device(t, uid, state, { answer = true, onlyBoard = LOCAL } = {}) {
  t.g.put(`users/${uid}/bridge_boards/${onlyBoard}`, { title: state.board.title, lastSeen: Date.now() });
  const timer = setInterval(() => {
    for (const p of t.g.paths().filter((x) => x.startsWith(`users/${uid}/bridge_jobs/`))) {
      const job = t.g.read(p);
      if (job.status !== 'pending' || !answer || job.boardId !== onlyBoard) continue;
      let res;
      if (job.kind === 'snapshot') res = snapshotOf(state.board);
      else { state.board = applyOps(state.board, JSON.parse(job.payload).ops); res = { ok: true }; }
      t.g.put(p, { ...job, status: 'done', result: JSON.stringify(res) });
    }
  }, 5);
  return () => clearInterval(timer);
}

async function tool(t, token, name, args = {}) {
  const r = await t.req('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const res = r.body.result;
  return { isError: !!res.isError, text: res.content[0].text, data: res.structuredContent };
}

function env(t) { t.env.__bridgeOpts = { step: 10, timeout: 1500 }; }
test.beforeEach(() => _resetRateLimit());

test('снимок офлайн-доски: карточки отдельно, без пароля', () => {
  const s = snapshotOf(localBoard());
  assert.equal(s.board.password, undefined);
  assert.equal(s.board.columns[0].cards, undefined);
  assert.deepEqual(s.cards.map((c) => [c.id, c.columnId, c.order]), [['card_a', '1', 0], ['card_b', '1', 1]]);
});

test('применение операций: новые колонки сохраняют карточки, перенос и порядок', () => {
  let b = localBoard();
  b = applyOps(b, [
    { op: 'board', fields: { columns: [{ id: 1, name: 'Входящие' }, { id: 2, name: 'Готово', spaceId: 'space_bank' }, { id: 3, name: 'Новая' }], password: 'hack' } },
    { op: 'card', id: 'card_new', create: true, fields: { title: 'Новая', columnId: '3', order: 0 } },
    { op: 'card', id: 'card_b', fields: { columnId: '2', order: 0 } },
    { op: 'card', id: 'card_a', fields: { title: 'ПУМБ 500' } },
  ]);
  assert.equal(b.password, 'secret');
  assert.deepEqual(b.columns.map((c) => [c.name, c.cards.map((x) => x.id)]), [['Входящие', ['card_a']], ['Готово', ['card_b']], ['Новая', ['card_new']]]);
  assert.equal(b.columns[0].cards[0].title, 'ПУМБ 500');
  assert.throws(() => applyOps(b, [{ op: 'card', id: 'nope', fields: { title: 'x' } }]), /не найдена/);
  assert.throws(() => applyOps(b, [{ op: 'drop', fields: {} }]), /Неизвестная/);
});

test('Claude читает и меняет открытую офлайн-доску', async () => {
  const t = setup(); env(t);
  const tk = (await connect(t)).access_token;
  const state = { board: localBoard() };
  const stop = device(t, 'u1', state);
  try {
    const list = await tool(t, tk, 'list_boards');
    assert.deepEqual(list.data.boards.map((b) => [b.id, b.offline]), [[LOCAL, true]]);

    const board = await tool(t, tk, 'get_board', { board_id: LOCAL });
    assert.equal(board.isError, false, board.text);
    assert.deepEqual(board.data.columns[0].cards.map((c) => c.id), ['card_a', 'card_b']);

    const made = await tool(t, tk, 'create_card', { board_id: LOCAL, column_id: '1', title: 'Альянс', tags: ['План', 'Банк'] });
    assert.equal(made.isError, false, made.text);
    const col = state.board.columns[0].cards;
    assert.equal(col.at(-1).title, 'Альянс');
    assert.equal(col.at(-1).via, 'claude');
    assert.equal(state.board.tags.length, 2);

    await tool(t, tk, 'move_card', { board_id: LOCAL, card_id: 'card_a', column_id: '2', position: 0 });
    assert.deepEqual(state.board.columns[1].cards.map((c) => c.id), ['card_a']);
    await tool(t, tk, 'create_column', { board_id: LOCAL, name: 'Идеи', space_id: 'space_bank' });
    assert.equal(state.board.columns.length, 3);
    assert.deepEqual(state.board.columns[1].cards.map((c) => c.id), ['card_a']);
    await tool(t, tk, 'add_comment', { board_id: LOCAL, card_id: 'card_b', text: 'Ок' });
    assert.equal(state.board.columns[0].cards.find((c) => c.id === 'card_b').comments[0].text, 'Ок');

    const due = await tool(t, tk, 'my_deadlines');
    assert.deepEqual(due.data.tasks.map((x) => x.card_id), ['card_a']);
    const found = await tool(t, tk, 'search_cards', { query: 'альянс' });
    assert.equal(found.data.results[0].board_id, LOCAL);
    assert.equal(state.board.password, 'secret');
    assert.equal(t.g.paths().some((p) => p.includes('/bridge_jobs/')), false, 'задания удаляются');
  } finally { stop(); }
});

test('офлайн-доска закрыта или чужая — понятная ошибка, без ожидания', async () => {
  const t = setup(); env(t);
  const tk = (await connect(t)).access_token;
  const closed = await tool(t, tk, 'get_board', { board_id: LOCAL });
  assert.equal(closed.isError, true);
  assert.match(closed.text, /не открыта/);
  // открыта у другого пользователя — u1 её не видит
  t.g.put(`users/u2/bridge_boards/${LOCAL}`, { title: 'Чужая', lastSeen: Date.now() });
  assert.equal((await tool(t, tk, 'get_board', { board_id: LOCAL })).isError, true);
  assert.deepEqual((await tool(t, tk, 'list_boards')).data.boards, []);
  // устаревшая отметка
  t.g.put(`users/u1/bridge_boards/${LOCAL}`, { title: 'Старая', lastSeen: Date.now() - 10 * 60 * 1000 });
  assert.match((await tool(t, tk, 'get_board', { board_id: LOCAL })).text, /не открыта/);
});

test('открыт другой проект — задание не выполняется, таймаут', async () => {
  const t = setup(); env(t);
  const tk = (await connect(t)).access_token;
  const state = { board: localBoard() };
  t.g.put(`users/u1/bridge_boards/${LOCAL}`, { title: 'x', lastSeen: Date.now() });
  const stop = device(t, 'u1', state, { onlyBoard: 'local_other' });
  try {
    const r = await tool(t, tk, 'get_board', { board_id: LOCAL });
    assert.equal(r.isError, true);
    assert.match(r.text, /не ответила/);
    assert.equal(t.g.paths().some((p) => p.includes('/bridge_jobs/')), false);
  } finally { stop(); }
});

test('ошибка устройства и неудача применения не меняют доску', async () => {
  const t = setup(); env(t);
  const tk = (await connect(t)).access_token;
  const state = { board: localBoard() };
  const stop = device(t, 'u1', state);
  try {
    const bad = await tool(t, tk, 'create_card', { board_id: LOCAL, column_id: '999', title: 'x' });
    assert.equal(bad.isError, true);
    assert.equal(state.board.columns[0].cards.length, 2);
    const ro = await tool(t, tk, 'create_board', { title: 'Облако' });
    assert.equal(ro.isError, false);
  } finally { stop(); }
});
