'use strict';
// Экономика города Blocko City (city/city-econ.js): node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const E = require('../city/city-econ.js');

const DAY = 24 * 3600 * 1000;
const HOUR = 3600 * 1000;
const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);
const isDone = (colId) => colId === 'done';

test('награда за задачу: 25, +10 в срок, +10 важная', () => {
  assert.strictEqual(E.taskReward({}, T0), 25);
  assert.strictEqual(E.taskReward({ dueDate: '2026-12-14' }, T0), 35);
  assert.strictEqual(E.taskReward({ dueDate: '2026-12-13' }, T0), 25);
  assert.strictEqual(E.taskReward({ priority: 'high' }, T0), 35);
  assert.strictEqual(E.taskReward({ priority: 'critical', dueDate: '2026-12-20' }, T0), 45);
  assert.strictEqual(E.taskReward({ priority: 'low' }, T0), 25);
});

test('без даты выполнения бонуса за срок нет', () => {
  assert.strictEqual(E.taskReward({ dueDate: '2026-12-14' }, 0), 25);
});

test('заработано в Blocko: исполнители по меткам, иначе тот, кто перенёс в «Готово»', () => {
  const cards = [
    { id: 'a', colId: 'done', tags: ['tag_user_u1', 'tag_user_u2'], history: [{ kind: 'move', at: T0, by: { id: 'u3' } }] },
    { id: 'b', colId: 'done', tags: ['t1'], history: [{ kind: 'create', at: T0 - DAY, by: { id: 'u1' } }, { kind: 'move', at: T0, by: { id: 'u1' } }] },
    { id: 'c', colId: 'todo', tags: ['tag_user_u1'] },
    { id: 'd', colId: 'done', tags: ['tag_user_u1'], archived: true },
    { id: 'e', colId: 'done', tags: [], history: [{ kind: 'move', at: T0, by: { id: 'u3' } }] },
  ];
  assert.deepStrictEqual(E.workEarned(cards, isDone, 'u1'), { amount: 50, tasks: 2 });
  assert.deepStrictEqual(E.workEarned(cards, isDone, 'u2'), { amount: 25, tasks: 1 });
  assert.deepStrictEqual(E.workEarned(cards, isDone, 'u3'), { amount: 25, tasks: 1 });
  assert.deepStrictEqual(E.workEarned(cards, isDone, 'u9'), { amount: 0, tasks: 0 });
});

test('счёт общий, а статистика раздельная: Blocko и бизнес', () => {
  const acc = E.account({ work: 120, business: 14, spent: 100 });
  assert.strictEqual(acc.balance, E.START_COINS + 120 + 14 - 100);
  assert.strictEqual(acc.earnedBlocko, 120);
  assert.strictEqual(acc.earnedBusiness, 14);
});

test('бизнесы: восемь видов, у каждого цена и услуга', () => {
  const types = Object.keys(E.BUSINESSES);
  assert.deepStrictEqual(types.sort(), ['bikes', 'builder', 'cafe', 'carDealer', 'fuel', 'park', 'restaurant', 'tower'].sort());
  for (const t of types) {
    const b = E.BUSINESSES[t];
    assert.ok(b.price > 0 && b.name && b.perDay > 0, t);
  }
});

test('доля владельца с продажи мизерная', () => {
  assert.strictEqual(E.ownerCut('restaurant', 10), 1);
  assert.strictEqual(E.ownerCut('cafe', 5), 0);
  assert.strictEqual(E.ownerCut('carDealer', 2000), 60);
  assert.strictEqual(E.ownerCut('builder', 1500), 45);
  assert.strictEqual(E.ownerCut('nope', 100), 0);
});

test('спокойный доход от города копится не больше трёх дней', () => {
  const b = E.BUSINESSES.park;
  assert.strictEqual(E.passiveIncome('park', T0, T0 + DAY), b.perDay);
  assert.strictEqual(E.passiveIncome('park', T0, T0 + 10 * DAY), b.perDay * 3);
  assert.strictEqual(E.passiveIncome('park', T0, T0 - DAY), 0);
  assert.ok(b.perDay <= b.price * 0.005, 'доход мизерный');
});

test('сытость падает за 8 часов, голод тратит здоровье, но не ниже 10', () => {
  let n = E.freshNeeds();
  n = E.tickNeeds(n, 8 * HOUR);
  assert.strictEqual(n.satiety, 0);
  assert.strictEqual(n.health, 100);
  n = E.tickNeeds(n, 1 * HOUR);
  assert.ok(n.health < 100);
  n = E.tickNeeds(n, 100 * HOUR);
  assert.strictEqual(n.health, E.MIN_HEALTH);
});

test('еда и обед с витаминами', () => {
  let n = { ...E.freshNeeds(), satiety: 0, health: 20 };
  const meal = E.eat(n, 'meal');
  assert.ok(meal.satiety >= 60 && meal.health > 20 && meal.health < 100);
  const lunch = E.eat(n, 'lunch');
  assert.strictEqual(lunch.satiety, 100);
  assert.ok(lunch.health >= 60);
});

test('бензин: 20 минут езды, пустой бак — аварийка и медленно', () => {
  let n = E.freshNeeds();
  n = E.drive(n, 20 * 60 * 1000);
  assert.strictEqual(n.fuel, 0);
  const slow = E.speed(n, 'car', T0);
  const fast = E.speed({ ...n, fuel: 50 }, 'car', T0);
  assert.ok(slow < fast / 3);
  assert.strictEqual(E.hazard(n, 'car'), true);
  assert.strictEqual(E.hazard({ ...n, fuel: 5 }, 'car'), false);
});

test('скорость: пешком медленно, велосипед как авто, кофе ускоряет, слабое здоровье замедляет', () => {
  const n = E.freshNeeds();
  const walk = E.speed(n, 'walk', T0);
  assert.ok(E.speed(n, 'bike', T0) > walk * 2);
  assert.strictEqual(E.speed(n, 'bike', T0), E.speed(n, 'car', T0));
  assert.ok(E.speed({ ...n, coffeeUntil: T0 + HOUR }, 'walk', T0) > walk);
  assert.ok(E.speed({ ...n, health: 20 }, 'walk', T0) < walk);
});

test('кофе действует до полуночи', () => {
  const until = E.coffeeUntil(Date.UTC(2026, 11, 14, 9, 0, 0), 2);
  assert.strictEqual(until, Date.UTC(2026, 11, 14, 22, 0, 0));
});
