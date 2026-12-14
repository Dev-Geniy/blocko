'use strict';
// Офисы в бизнес-центре (city/city-office.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const O = require('../city/city-office.js');

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);

test('этаж на каждую вкладку доски, кроме CRM; без вкладок — один этаж «Главная»', () => {
  assert.deepStrictEqual(O.floorsOf({}), [{ id: 'default', name: 'Главная' }]);
  const board = { spaces: [{ id: 'default', name: 'Главная' }, { id: 's2', name: 'Маркетинг' }, { id: 'c1', name: 'Клиенты', type: 'crm', crmId: 'x' }, { id: 's3', name: '' }] };
  assert.deepStrictEqual(O.floorsOf(board), [{ id: 'default', name: 'Главная' }, { id: 's2', name: 'Маркетинг' }, { id: 's3', name: 'Без названия' }]);
});

test('фасад: минимум 8 этажей, лишние сдаются в аренду; вкладок больше — здание выше', () => {
  const f = O.facade([{ id: 'default', name: 'Главная' }, { id: 's2', name: 'Маркетинг' }]);
  assert.equal(f.length, 8);
  assert.deepStrictEqual(f.slice(0, 3), [{ name: 'Главная', taken: true }, { name: 'Маркетинг', taken: true }, { name: null, taken: false }]);
  assert.equal(O.facade(Array.from({ length: 11 }, (_, i) => ({ id: `s${i}`, name: `В${i}` }))).length, 11);
});

test('мест в офисе: руководитель + места тарифа (бесплатно 1+2), не больше 40', () => {
  assert.equal(O.seatsFor(null), 3);
  assert.equal(O.seatsFor({ editorsLimit: 2 }), 3);
  assert.equal(O.seatsFor({ editorsLimit: 7 }), 8);
  assert.equal(O.seatsFor({ editorsLimit: 500 }), 40);
  assert.equal(O.seatsFor({ editorsLimit: 'x' }), 3);
});

test('план офиса: столько столов, сколько мест, первый — стол руководителя', () => {
  for (const n of [1, 3, 8, 17, 40]) {
    const g = O.deskGrid(n);
    assert.equal(g.spots.length, n);
    assert.equal(g.spots.filter((s) => s.boss).length, 1);
    assert.ok(g.spots[0].boss);
    for (const s of g.spots) assert.ok(Math.abs(s.dx) < g.W / 2 - 1 && Math.abs(s.dz) < g.D / 2 - 1, `стол внутри комнаты (${n})`);
  }
});

test('статус коллеги: в городе, в личном кабинете, за доской на своей вкладке, гуляет или дома', () => {
  const st = (presence, { live = false, now = T0, hour = 12 } = {}) => O.personStatus({ live, presence, now, hour });
  assert.equal(st({}, { live: true }).st, 'city');
  assert.equal(st({ lkAt: T0 - MIN, lastActive: T0 - 10 * MIN }).st, 'lk');
  const desk = st({ lkAt: T0 - 10 * MIN, lastActive: T0 - MIN, where: 'board', space: 's2', cardTitle: 'Сверстать лендинг' });
  assert.deepStrictEqual(desk, { st: 'desk', space: 's2', card: 'Сверстать лендинг' });
  assert.deepStrictEqual(st({ lastActive: T0 - MIN }), { st: 'desk', space: 'default', card: '' });
  assert.equal(st({ lastActive: T0 - 10 * MIN }).st, 'walk');
  assert.equal(st({ lastActive: T0 - 10 * MIN }, { hour: 23 }).st, 'home');
  // Свежая доска важнее старого кабинета
  assert.equal(st({ lkAt: T0 - 3 * MIN, lastActive: T0 - MIN }).st, 'desk');
});

test('рассадка: каждый за своим столом, занятый мной стол пропускается, лишние стоят', () => {
  const m = O.assignDesks(['b', 'a', 'c'], 3, new Set([0]));
  assert.deepStrictEqual([...m.entries()], [['a', 1], ['b', 2], ['c', -1]]);
  const free = O.assignDesks(['x'], 3, new Set());
  assert.equal(free.get('x'), 0);
});
