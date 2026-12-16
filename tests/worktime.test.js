// Учёт рабочего времени (worktime.js): расчёты без браузера.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../worktime.js');

const H = 3600000;
const MIN = 60000;
const at = (h, m = 0, d = 16, mo = 11) => new Date(2026, mo, d, h, m).getTime();

test('конец дня: закончен, идёт сегодня или забыт вчера', () => {
  const now = at(15);
  assert.equal(T.dayEnd({ date: '2026-12-16', startAt: at(9), endAt: at(17) }, now), at(17));
  assert.equal(T.dayEnd({ date: '2026-12-16', startAt: at(9), endAt: 0 }, now), now);
  // забыли закончить вчера: конец — последняя активность
  assert.equal(T.dayEnd({ date: '2026-12-15', startAt: at(9, 0, 15), endAt: 0, lastSeenAt: at(18, 10, 15) }, now), at(18, 10, 15));
  assert.equal(T.dayEnd({ date: '2026-12-15', startAt: at(9, 0, 15), endAt: 0 }, now), at(9, 0, 15));
});

test('часы работы: минус обед и перерывы, открытый перерыв идёт до конца', () => {
  const day = {
    date: '2026-12-16', startAt: at(9), endAt: at(18),
    breaks: [{ kind: 'lunch', from: at(13), to: at(14) }, { kind: 'break', from: at(16), to: at(16, 15) }],
  };
  assert.equal(T.workMs(day, at(20)), 9 * H - H - 15 * MIN);
  const open = { date: '2026-12-16', startAt: at(9), endAt: 0, breaks: [{ kind: 'lunch', from: at(13), to: 0 }] };
  assert.equal(T.workMs(open, at(13, 30)), 4 * H);
  // перерыв за краями дня не считается
  const edge = { date: '2026-12-16', startAt: at(9), endAt: at(10), breaks: [{ kind: 'break', from: at(8), to: at(9, 30) }] };
  assert.equal(T.workMs(edge, at(20)), 30 * MIN);
  assert.equal(T.workMs(null, at(20)), 0);
});

test('полоска дня: работа и перерывы по порядку', () => {
  const day = { date: '2026-12-16', startAt: at(9), endAt: at(18), breaks: [{ kind: 'lunch', from: at(13), to: at(14) }] };
  assert.deepEqual(T.timeline(day, at(20)).map((s) => [s.kind, s.from, s.to]), [
    ['work', at(9), at(13)], ['lunch', at(13), at(14)], ['work', at(14), at(18)],
  ]);
});

test('неделя с понедельника, месяц целиком', () => {
  const w = T.weekKeys('2026-12-16'); // среда
  assert.equal(w.length, 7);
  assert.equal(w[0], '2026-12-14');
  assert.equal(w[6], '2026-12-20');
  assert.equal(T.weekKeys('2026-12-20')[0], '2026-12-14'); // воскресенье
  const m = T.monthKeys('2026-02-10');
  assert.equal(m.length, 28);
  assert.equal(m[0], '2026-02-01');
  assert.equal(m[27], '2026-02-28');
});

test('итоги за период: сумма, рабочие дни, среднее', () => {
  const days = {
    '2026-12-14': { date: '2026-12-14', startAt: at(9, 0, 14), endAt: at(17, 0, 14) },
    '2026-12-15': { date: '2026-12-15', startAt: at(10, 0, 15), endAt: at(14, 0, 15) },
  };
  const s = T.sumDays(T.weekKeys('2026-12-16'), days, at(20));
  assert.equal(s.total, 12 * H);
  assert.equal(s.worked, 2);
  assert.equal(s.avg, 6 * H);
  assert.equal(s.list.length, 7);
  assert.equal(s.list[0].ms, 8 * H);
  assert.equal(s.list[2].ms, 0);
});

test('норма недели: 40 часов, руководитель меняет', () => {
  assert.equal(T.normHours({}), 40);
  assert.equal(T.normHours({ weekNorm: 30 }), 30);
  assert.equal(T.normHours({ weekNorm: 0 }), 40);
  assert.equal(T.normHours({ weekNorm: 200 }), 40);
});

test('забытый день закрывается сам по последней активности', () => {
  const day = { date: '2026-12-15', startAt: at(9, 0, 15), endAt: 0, lastSeenAt: at(18, 0, 15), breaks: [{ kind: 'break', from: at(17, 0, 15), to: 0 }] };
  assert.equal(T.isForgotten(day, at(8)), true);
  assert.equal(T.isForgotten({ ...day, date: '2026-12-16', startAt: at(7) }, at(8)), false);
  const patch = T.autoClose(day);
  assert.equal(patch.endAt, at(18, 0, 15));
  assert.equal(patch.autoClosed, true);
  assert.equal(patch.breaks[0].to, at(18, 0, 15));
});

test('обед и перерыв: открыть, закрыть, без повторов', () => {
  const day = { startAt: at(9), endAt: 0, breaks: [] };
  const b1 = T.openBreak(day, 'lunch', at(13));
  assert.deepEqual(b1, [{ kind: 'lunch', from: at(13), to: 0 }]);
  assert.equal(T.openBreak({ ...day, breaks: b1 }, 'lunch', at(13, 5)), null); // уже идёт
  const b2 = T.openBreak({ ...day, breaks: b1 }, 'break', at(13, 30)); // смена вида: прежний закрыт
  assert.deepEqual(b2, [{ kind: 'lunch', from: at(13), to: at(13, 30) }, { kind: 'break', from: at(13, 30), to: 0 }]);
  assert.deepEqual(T.closeBreak({ ...day, breaks: b2 }, at(14)), [b2[0], { kind: 'break', from: at(13, 30), to: at(14) }]);
  assert.equal(T.closeBreak({ ...day, breaks: [] }, at(14)), null);
  assert.equal(T.openBreak({ startAt: at(9), endAt: at(12), breaks: [] }, 'lunch', at(13)), null); // день закончен
});

test('исправление дня: пометка и история правок', () => {
  const day = { date: '2026-12-15', startAt: at(9, 0, 15), endAt: at(23, 0, 15), autoClosed: true };
  const p = T.fixDay(day, { startAt: at(9, 0, 15), endAt: at(18, 0, 15) }, { id: 'u1', name: 'Аня' }, at(9));
  assert.equal(p.endAt, at(18, 0, 15));
  assert.equal(p.fixed, true);
  assert.equal(p.edits.length, 1);
  assert.deepEqual(p.edits[0], { at: at(9), by: 'u1', name: 'Аня', fromStart: at(9, 0, 15), fromEnd: at(23, 0, 15), toStart: at(9, 0, 15), toEnd: at(18, 0, 15) });
  // конец раньше начала, другой день, в будущем — нельзя
  assert.equal(T.fixDay(day, { startAt: at(18, 0, 15), endAt: at(9, 0, 15) }, { id: 'u1' }, at(9)), null);
  assert.equal(T.fixDay(day, { startAt: at(9, 0, 14), endAt: at(18, 0, 14) }, { id: 'u1' }, at(9)), null);
  assert.equal(T.fixDay({ ...day, date: '2026-12-16' }, { startAt: at(9), endAt: at(18) }, { id: 'u1' }, at(10)), null);
  // история не длиннее 20
  const many = { ...day, edits: Array.from({ length: 20 }, (_, i) => ({ at: i })) };
  assert.equal(T.fixDay(many, { startAt: at(9, 0, 15), endAt: at(17, 0, 15) }, { id: 'u1' }, at(9)).edits.length, 20);
});

test('время из поля ЧЧ:ММ в дне', () => {
  assert.equal(T.timeOn('2026-12-15', '18:30'), at(18, 30, 15));
  assert.equal(T.timeOn('2026-12-15', '25:00'), null);
  assert.equal(T.timeOn('2026-12-15', ''), null);
});

test('таблица команды и файл для Excel', () => {
  const board = { owner: 'u1', members: ['u2'], users: { u1: { name: 'Аня' }, u2: { name: 'Борис' } } };
  const keys = ['2026-12-14', '2026-12-15'];
  const docs = [
    { uid: 'u1', date: '2026-12-14', startAt: at(9, 0, 14), endAt: at(17, 0, 14) },
    { uid: 'u2', date: '2026-12-15', startAt: at(10, 0, 15), endAt: at(12, 30, 15) },
  ];
  const rows = T.teamTable(board, docs, keys, at(20));
  assert.deepEqual(rows.map((r) => [r.name, r.list, r.total, r.worked]), [
    ['Аня', [8 * H, 0], 8 * H, 1], ['Борис', [0, 2.5 * H], 2.5 * H, 1],
  ]);
  const csv = T.toCsv([['Сотрудник', '14.12'], ['Аня; "А"', 8]]);
  assert.equal(csv, '﻿Сотрудник;14.12\r\n"Аня; ""А""";8\r\n');
  assert.equal(T.hoursNum(7.5 * H), '7,5');
  assert.equal(T.hoursNum(8 * H + 20 * MIN), '8,33');
});
