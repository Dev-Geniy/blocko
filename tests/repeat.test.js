'use strict';
// Повторяющиеся задачи (repeat.js): node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const R = require('../repeat.js');

// 14.12.2026 — понедельник
const MON = '2026-12-14';
const cols = [
  { id: 'todo', name: 'Сделать' },
  { id: 'doing', name: 'В работе' },
  { id: 'done', name: 'Готово' },
  { id: 's2a', name: 'Идеи', spaceId: 'sp2' },
  { id: 's2b', name: 'Финиш', spaceId: 'sp2' },
  { id: 'solo', name: 'Всё', spaceId: 'sp3' },
];

test('подписи правил', () => {
  assert.strictEqual(R.label('daily', MON), 'Каждый день');
  assert.strictEqual(R.label('weekdays', MON), 'По будням');
  assert.strictEqual(R.label('weekly', MON), 'Каждый понедельник');
  assert.strictEqual(R.label('weekly', '2026-12-16'), 'Каждую среду');
  assert.strictEqual(R.label('weekly', ''), 'Каждую неделю');
  assert.strictEqual(R.label('monthly', '2027-01-01'), 'Каждый месяц, 1-го');
  assert.strictEqual(R.label('monthly', '2027-02-28', 31), 'Каждый месяц, 31-го');
  assert.strictEqual(R.label('', MON), '');
});

test('следующий срок: день, будни, неделя, месяц', () => {
  assert.strictEqual(R.next({ kind: 'daily' }, MON, MON), '2026-12-15');
  assert.strictEqual(R.next({ kind: 'weekly' }, MON, MON), '2026-12-21');
  assert.strictEqual(R.next({ kind: 'weekdays' }, '2026-12-18', '2026-12-18'), '2026-12-21'); // пятница → понедельник
  assert.strictEqual(R.next({ kind: 'monthly' }, '2026-12-01', MON), '2027-01-01');
  assert.strictEqual(R.next({ kind: 'monthly' }, '2026-12-31', '2026-12-31'), '2027-01-31');
});

test('31-е число: в феврале последний день, потом снова 31-е', () => {
  const r = { kind: 'monthly', day: 31 };
  assert.strictEqual(R.next(r, '2027-01-31', '2027-01-31'), '2027-02-28');
  assert.strictEqual(R.next(r, '2027-02-28', '2027-02-28'), '2027-03-31');
});

test('закрыли с опозданием — пропускаем прошедшие даты, но не сегодня', () => {
  assert.strictEqual(R.next({ kind: 'weekly' }, '2026-11-30', MON), MON); // срок был 30.11, сегодня понедельник 14.12
  assert.strictEqual(R.next({ kind: 'weekly' }, '2026-11-30', '2026-12-15'), '2026-12-21');
  assert.strictEqual(R.next({ kind: 'daily' }, '2026-12-01', MON), MON);
});

test('закрыли заранее — шаг от срока, а не от сегодня', () => {
  assert.strictEqual(R.next({ kind: 'weekly' }, '2026-12-21', MON), '2026-12-28');
});

test('без срока — шаг от сегодня', () => {
  assert.strictEqual(R.next({ kind: 'weekly' }, '', MON), '2026-12-21');
});

test('первая дата', () => {
  assert.strictEqual(R.first('weekly', MON, { dow: 1 }), MON);
  assert.strictEqual(R.first('weekly', MON, { dow: 5 }), '2026-12-18');
  assert.strictEqual(R.first('weekly', '2026-12-15', { dow: 1 }), '2026-12-21');
  assert.strictEqual(R.first('weekdays', '2026-12-19'), '2026-12-21'); // суббота → понедельник
  assert.strictEqual(R.first('monthly', MON, { day: 1 }), '2027-01-01');
  assert.strictEqual(R.first('monthly', MON, { day: 20 }), '2026-12-20');
  assert.strictEqual(R.first('monthly', MON, { day: 14 }), MON);
});

test('колонка «Готово»: последняя во вкладке или по названию', () => {
  assert.ok(R.isDoneColumn(cols, 'done'));
  assert.ok(!R.isDoneColumn(cols, 'doing'));
  assert.ok(R.isDoneColumn(cols, 's2b'));
  assert.ok(!R.isDoneColumn(cols, 'solo')); // одна колонка во вкладке и название не «готово»
  assert.ok(R.isDoneColumn([{ id: 1, name: 'Выполнено' }], 1));
  assert.strictEqual(R.startColumn(cols, 'done').id, 'todo');
  assert.strictEqual(R.startColumn(cols, 's2b').id, 's2a');
});

test('следующая задача при переносе в «Готово»', () => {
  const card = {
    id: 'card_1', title: 'Отчёт', description: 'Цифры за неделю', tags: ['t1'], priority: 'high', dueDate: MON,
    repeat: 'weekly', columnId: 'doing', comments: [{ text: 'старый' }], author: { id: 'u1', name: 'Евгений' },
    checklist: [{ text: 'Собрать', isCompleted: true }, { text: 'Отправить', isCompleted: false }],
  };
  const n = R.makeNext(card, cols, 'done', { today: MON, now: new Date('2026-12-14T10:00:00Z'), order: 5 });
  assert.strictEqual(n.id, 'rep_card_1_20261221');
  assert.strictEqual(n.card.dueDate, '2026-12-21');
  assert.strictEqual(n.card.columnId, 'todo');
  assert.strictEqual(n.card.repeat, 'weekly');
  assert.strictEqual(n.card.repeatOf, 'card_1');
  assert.strictEqual(n.card.order, 5);
  assert.deepStrictEqual(n.card.comments, []);
  assert.deepStrictEqual(n.card.checklist.map((i) => i.isCompleted), [false, false]);
  assert.deepStrictEqual(n.card.tags, ['t1']);
  // следующая в той же серии получает id от первой
  const n2 = R.makeNext({ ...n.card, id: n.id }, cols, 'done', { today: MON });
  assert.strictEqual(n2.id, 'rep_card_1_20261228');
});

test('без повтора, не в «Готово», не задача — ничего', () => {
  const card = { id: 'c', title: 'x', dueDate: MON, repeat: 'weekly' };
  assert.strictEqual(R.makeNext({ ...card, repeat: '' }, cols, 'done', { today: MON }), null);
  assert.strictEqual(R.makeNext(card, cols, 'doing', { today: MON }), null);
  assert.strictEqual(R.makeNext({ ...card, type: 'poll' }, cols, 'done', { today: MON }), null);
  assert.strictEqual(R.makeNext({ ...card, repeat: 'hourly' }, cols, 'done', { today: MON }), null);
});

test('id серии безопасен для базы', () => {
  assert.strictEqual(R.seriesId({ id: 'a/b c' }), 'a_b_c');
  assert.ok(/^[A-Za-z0-9_-]{1,128}$/.test(`rep_${R.seriesId({ id: 'x'.repeat(300) })}_20261221`));
});

test('умные слова в быстром добавлении', () => {
  let p = R.parse('Планёрка каждый понедельник', MON);
  assert.deepStrictEqual([p.kind, p.dueDate, p.label, p.rest], ['weekly', MON, 'Каждый понедельник', 'Планёрка']);
  p = R.parse('Отчёт каждую пятницу !', MON);
  assert.deepStrictEqual([p.kind, p.dueDate, p.rest], ['weekly', '2026-12-18', 'Отчёт !']);
  p = R.parse('Оплатить аренду 1-го числа', MON);
  assert.deepStrictEqual([p.kind, p.day, p.dueDate, p.label, p.rest], ['monthly', 1, '2027-01-01', 'Каждый месяц, 1-го', 'Оплатить аренду']);
  p = R.parse('Счета каждое 15 число', MON);
  assert.deepStrictEqual([p.kind, p.day, p.dueDate], ['monthly', 15, '2026-12-15']);
  p = R.parse('Зарядка каждый день', MON);
  assert.deepStrictEqual([p.kind, p.dueDate, p.rest], ['daily', '', 'Зарядка']);
  p = R.parse('Почта по будням', '2026-12-19');
  assert.deepStrictEqual([p.kind, p.dueDate], ['weekdays', '2026-12-21']);
  p = R.parse('Бэкап еженедельно', MON);
  assert.deepStrictEqual([p.kind, p.dueDate], ['weekly', '']);
  assert.strictEqual(R.parse('Позвонить в понедельник', MON), null);
  assert.strictEqual(R.parse('Купить 40 числа', MON), null);
});

test('короткая дата для подсказок', () => {
  assert.strictEqual(R.shortDate('2026-12-21'), '21 декабря');
  assert.strictEqual(R.shortDate(''), '');
});
