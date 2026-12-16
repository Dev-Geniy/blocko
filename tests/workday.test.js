// Начало дня и отчёт за день (workday.js): расчёты без браузера.
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../workday.js');

const local = (h, m = 0, d = 16) => new Date(2026, 11, d, h, m).getTime();

test('ключ дня и id записи: местная дата', () => {
  assert.equal(W.dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(W.docId('u1', '2026-01-05'), 'u1_2026-01-05');
  assert.equal(W.dayStart('2026-12-16'), local(0));
});

test('длительность и время', () => {
  assert.equal(W.durationText(0), '0 мин');
  assert.equal(W.durationText(45 * 60000), '45 мин');
  assert.equal(W.durationText(8 * 3600000 + 5 * 60000), '8 ч 5 мин');
  assert.equal(W.durationText(9 * 3600000), '9 ч');
  assert.equal(W.hm(local(9, 5)), '09:05');
});

test('состояние дня', () => {
  const now = local(12);
  assert.equal(W.dayState(null, now), 'none');
  assert.equal(W.dayState({ startAt: local(9), endAt: 0 }, now), 'on');
  assert.equal(W.dayState({ startAt: local(9), endAt: local(11) }, now), 'ended');
  assert.equal(W.worked({ startAt: local(9), endAt: 0 }, now), 3 * 3600000);
  assert.equal(W.worked({ startAt: local(9), endAt: local(17, 30) }, now), 8.5 * 3600000);
});

test('колонки «Готово»: последняя во вкладке или по названию', () => {
  const columns = [
    { id: 'a', name: 'Надо', spaceId: 'default' }, { id: 'b', name: 'В работе', spaceId: 'default' }, { id: 'c', name: 'Сделано', spaceId: 'default' },
    { id: 'd', name: 'Входящие', spaceId: 's2' }, { id: 'e', name: 'Готово', spaceId: 's2' }, { id: 'f', name: 'Позже', spaceId: 's2' },
  ];
  assert.deepEqual([...W.doneNames(columns)].sort(), ['Готово', 'Позже', 'Сделано']);
});

test('что сделал сегодня: переносы в «Готово» этим человеком с начала дня', () => {
  const columns = [{ id: 'a', name: 'Надо' }, { id: 'b', name: 'Готово' }];
  const since = local(0);
  const mv = (by, at, to) => ({ kind: 'move', by: { id: by }, at, from: 'Надо', to });
  const cards = [
    { id: '1', title: 'Смета', history: [mv('u1', local(10), 'Готово')] },
    { id: '2', title: 'Вчерашняя', history: [mv('u1', local(18, 0, 15), 'Готово')] },
    { id: '3', title: 'Коллеги', history: [mv('u2', local(11), 'Готово')] },
    { id: '4', title: 'Вернул назад', history: [mv('u1', local(10), 'Готово'), { kind: 'move', by: { id: 'u1' }, at: local(11), from: 'Готово', to: 'Надо' }] },
    { id: '5', title: 'В архиве', archived: true, history: [mv('u1', local(10), 'Готово')] },
    { id: '6', title: 'Замер', history: [mv('u1', local(9, 30), 'Готово')] },
  ];
  assert.deepEqual(W.doneToday(cards, columns, 'u1', since).map((c) => c.title), ['Замер', 'Смета']);
  assert.equal(W.doneToday(cards, columns, 'u2', since).length, 1);
  assert.equal(W.reportDraft([{ title: 'Смета' }, { title: 'Замер' }]), '• Смета\n• Замер');
});

test('отчёт: обрезка и пустые поля', () => {
  const r = W.cleanReport({ done: '  a  ', next: 'x'.repeat(2000), blockers: null, extra: 1 });
  assert.deepEqual(Object.keys(r).sort(), ['blockers', 'done', 'next']);
  assert.equal(r.done, 'a');
  assert.equal(r.next.length, 1500);
  assert.equal(r.blockers, '');
  assert.equal(W.isEmptyReport(W.cleanReport({})), true);
});

test('экран руководителя: кто в работе, над чем, сколько закрыл', () => {
  const now = local(12);
  const board = { owner: 'u1', members: ['u1', 'u2', 'u3'], users: { u1: { name: 'Анна' }, u2: { name: 'Борис' }, u3: { name: 'Вера' } }, columns: [{ id: 'a', name: 'Надо' }, { id: 'b', name: 'Готово' }] };
  const days = { u2: { startAt: local(9), endAt: 0 }, u3: { startAt: local(8), endAt: local(11) } };
  const presence = { u2: { lastActive: now - 60000, cardTitle: 'Смета' }, u1: { lastActive: now - 3600000 } };
  const cards = [{ id: '1', title: 'x', history: [{ kind: 'move', by: { id: 'u3' }, at: local(10), to: 'Готово' }] }];
  const rows = W.teamRows({ board, days, presence, cards, now });
  assert.deepEqual(rows.map((r) => r.uid), ['u2', 'u3', 'u1']);
  assert.equal(rows[0].state, 'on');
  assert.equal(rows[0].task, 'Смета');
  assert.equal(rows[0].online, true);
  assert.equal(rows[1].state, 'ended');
  assert.equal(rows[1].closed, 1);
  assert.equal(rows[2].state, 'none');
  assert.equal(rows[2].online, false);
});
