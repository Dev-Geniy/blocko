'use strict';
// Офисы в бизнес-центре (city/city-office.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const O = require('../city/city-office.js');

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);

test('вкладки доски для экрана и статусов: все, кроме CRM; без вкладок — «Главная»', () => {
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

test('этаж-офис помещается в стеклянное здание при любом тарифе, столы не налезают друг на друга и на лифт', () => {
  const T = O.TOWER;
  const core = O.liftCore();
  for (const n of [1, 3, 8, 17, 40]) {
    const g = O.deskGrid(n);
    assert.equal(g.W, T.W);
    assert.equal(g.D, T.D);
    for (const s of g.spots) {
      const half = (s.boss ? O.DESK.bossW : O.DESK.w) / 2;
      assert.ok(Math.abs(s.dx) + half < T.W / 2 - 1, `стол внутри по ширине (${n})`);
      assert.ok(s.dz - O.DESK.d / 2 > -T.D / 2 + 3.5, `перед столом есть место у экрана (${n})`);
      assert.ok(s.dz + O.DESK.seat + 0.6 < T.D / 2 - 2, `за стулом есть проход (${n})`);
      assert.ok(!(s.dx - half < core.x2 + 1 && s.dz - O.DESK.d / 2 < core.z2 + 1), `стол не у лифта (${n})`);
    }
    for (let i = 0; i < g.spots.length; i++) for (let j = i + 1; j < g.spots.length; j++) {
      const a = g.spots[i], b = g.spots[j];
      const sameRow = Math.abs(a.dz - b.dz) < 0.01;
      if (sameRow) assert.ok(Math.abs(a.dx - b.dx) >= O.DESK.bossW / 2 + O.DESK.w / 2 + 0.6, `между столами проход (${n})`);
      else assert.ok(Math.abs(a.dz - b.dz) >= O.DESK.d + O.DESK.seat + 0.8, `ряды не слипаются (${n})`);
    }
  }
});

test('высота этажей: 0 — улица и лобби, первая доска на втором этаже над ресепшеном', () => {
  const T = O.TOWER;
  assert.equal(O.levelY(0), 0);
  assert.equal(O.levelY(1), T.H1 + T.SLAB);
  assert.equal(O.levelY(3), T.H1 + 2 * T.FH + T.SLAB);
  assert.equal(O.floorLabel(0), 'Этаж 2');
  assert.equal(O.floorLabel(4), 'Этаж 6');
});

test('статус коллеги: в офисе сейчас, в личном кабинете, работает на доске своей вкладки или не в работе', () => {
  const st = (presence, { live = false, now = T0, hour = 12 } = {}) => O.personStatus({ live, presence, now, hour });
  assert.equal(st({}, { live: true }).st, 'city');
  assert.equal(st({ lkAt: T0 - MIN, lastActive: T0 - 10 * MIN }).st, 'lk');
  const desk = st({ lkAt: T0 - 10 * MIN, lastActive: T0 - MIN, where: 'board', space: 's2', cardTitle: 'Сверстать лендинг' });
  assert.deepStrictEqual(desk, { st: 'desk', space: 's2', card: 'Сверстать лендинг' });
  assert.deepStrictEqual(st({ lastActive: T0 - MIN }), { st: 'desk', space: 'default', card: '' });
  // Не в Blocko — не в работе в любое время суток: в офисе его нет
  assert.equal(st({ lastActive: T0 - 10 * MIN }).st, 'away');
  assert.equal(st({ lastActive: T0 - 10 * MIN }, { hour: 23 }).st, 'away');
  assert.equal(st({}).st, 'away');
  // Свежая доска важнее старого кабинета
  assert.equal(st({ lkAt: T0 - 3 * MIN, lastActive: T0 - MIN }).st, 'desk');
});

test('один офис на проект: этаж с названием проекта, вкладки — не этажи', () => {
  assert.deepStrictEqual(O.officeOf({ title: '  Студия  ' }), { id: 'office', name: 'Студия' });
  assert.deepStrictEqual(O.officeOf({ name: 'Проект Б' }), { id: 'office', name: 'Проект Б' });
  assert.deepStrictEqual(O.officeOf({}), { id: 'office', name: 'Офис' });
  assert.equal(O.officeOf({ title: 'x'.repeat(80) }).name.length, 60);
  const f = O.facade([O.officeOf({ title: 'Студия' })]);
  assert.equal(f.length, 8);
  assert.deepStrictEqual(f[0], { name: 'Студия', taken: true });
  assert.ok(f.slice(1).every((x) => !x.taken));
});

test('приход и уход: только когда меняется «в работе», первый взгляд — без прогулки', () => {
  assert.equal(O.commuteOf(undefined, 'desk'), null);
  assert.equal(O.commuteOf('away', 'desk'), 'arrive');
  assert.equal(O.commuteOf('lk', 'desk'), 'arrive');
  assert.equal(O.commuteOf('desk', 'away'), 'leave');
  assert.equal(O.commuteOf('desk', 'lk'), 'leave');
  assert.equal(O.commuteOf('desk', 'desk'), null);
  assert.equal(O.commuteOf('away', 'lk'), null);
  // В офисе сам (city) — двигается по сети, прогулки не нужно
  assert.equal(O.commuteOf('desk', 'city'), null);
  assert.equal(O.commuteOf('city', 'desk'), null);
});

test('путь в офис: от входа к ресепшену, к лифту, на этаж и по проходу к столу; уход — обратно', () => {
  const g = { door: { x: 0, z: 17 }, reception: { x: 7, z: 9.8 }, lobbyLift: { x: -11.6, z: -12.8 }, officeLift: { x: -10.4, z: -12.8 }, aisleX: 14.7, seat: { x: 3.9, z: -7.9 } };
  const a = O.commutePath(g, 'arrive');
  assert.deepStrictEqual(a[0], { x: 0, z: 17, l: 0 });
  assert.deepStrictEqual(a[a.length - 1], { x: 3.9, z: -7.9, l: 1 });
  assert.ok(a.some((p) => p.x === 7 && p.z === 9.8 && p.l === 0), 'мимо ресепшена');
  const up = a.findIndex((p) => p.l === 1);
  assert.deepStrictEqual(a[up - 1], { x: -11.6, z: -12.8, l: 0 }, 'в лифт в лобби');
  assert.deepStrictEqual(a[up], { x: -10.4, z: -12.8, l: 1 }, 'из лифта на этаже');
  const b = O.commutePath(g, 'leave');
  assert.deepStrictEqual(b, a.slice().reverse());
});

test('путь в обход стойки: до ресепшена и от него — через точки лобби, в том числе списком', () => {
  const g = { door: { x: 0, z: 17 }, front: { x: 0, z: 9.8 }, reception: { x: 7, z: 9.8 }, hall: [{ x: 0, z: 9.8 }, { x: 0, z: -12.8 }], lobbyLift: { x: -11.6, z: -12.8 }, officeLift: { x: -10.4, z: -12.8 }, aisleX: 13.5, seat: { x: 3.9, z: -7.9 } };
  const a = O.commutePath(g, 'arrive');
  assert.deepStrictEqual(a.slice(0, 6), [
    { x: 0, z: 17, l: 0 }, { x: 0, z: 9.8, l: 0 }, { x: 7, z: 9.8, l: 0 }, { x: 0, z: 9.8, l: 0 }, { x: 0, z: -12.8, l: 0 }, { x: -11.6, z: -12.8, l: 0 },
  ]);
  assert.deepStrictEqual(O.commutePath(g, 'leave'), a.slice().reverse());
});

test('где человек на пути: идёт по отрезкам, в лифте его не видно, в конце — done', () => {
  const pts = [{ x: 0, z: 0, l: 0 }, { x: 10, z: 0, l: 0 }, { x: 11, z: 0, l: 1 }, { x: 11, z: 5, l: 1 }];
  const at = (d) => O.pathAt(pts, d);
  assert.deepStrictEqual(at(0), { x: 0, z: 0, l: 0, ang: Math.PI / 2, lift: false, done: false });
  const mid = at(5);
  assert.equal(mid.x, 5); assert.equal(mid.l, 0); assert.equal(mid.lift, false);
  // лифт: смена этажа занимает LIFT_M метров пути, человек невидим
  const inLift = at(10 + O.LIFT_M / 2);
  assert.equal(inLift.lift, true);
  const after = at(10 + O.LIFT_M + 2);
  assert.equal(after.l, 1); assert.equal(after.lift, false); assert.equal(after.x, 11); assert.equal(after.z, 2);
  assert.equal(Math.round(after.ang * 1000), 0);
  const end = at(1000);
  assert.deepStrictEqual([end.x, end.z, end.l, end.done], [11, 5, 1, true]);
  assert.equal(O.pathLength(pts), 10 + O.LIFT_M + 5);
});

test('рассадка: каждый за своим столом, занятый мной стол пропускается, лишние стоят', () => {
  const m = O.assignDesks(['b', 'a', 'c'], 3, new Set([0]));
  assert.deepStrictEqual([...m.entries()], [['a', 1], ['b', 2], ['c', -1]]);
  const free = O.assignDesks(['x'], 3, new Set());
  assert.equal(free.get('x'), 0);
});

test('башня: этаж на каждый проект, свободных нет, текущий отмечен', () => {
  const boards = [{ id: 'b1', data: { title: 'Студия' } }, { id: 'b2', data: { name: 'Агентство' } }, { id: 'b3', data: {} }];
  const f = O.towerFloors(boards, 'b2');
  assert.equal(f.length, 3);
  assert.deepStrictEqual(f.map((x) => x.name), ['Студия', 'Агентство', 'Офис']);
  assert.ok(f.every((x) => x.taken));
  assert.deepStrictEqual(f.map((x) => x.cur), [false, true, false]);
  assert.equal(O.towerFloors(Array.from({ length: 50 }, (_, i) => ({ id: `b${i}`, data: {} }))).length, O.MAX_TOWER);
  assert.deepStrictEqual(O.towerFloors(null), []);
  assert.deepStrictEqual(O.sortBoards([{ id: 'z', data: { title: 'Ягода' } }, { id: 'a', data: { title: 'Арбуз' } }, { id: 'b', data: { title: 'Арбуз' } }]).map((b) => b.id), ['a', 'b', 'z']);
});

test('путь в офис на своём этаже проекта', () => {
  const g = { door: { x: 0, z: 17 }, reception: { x: 7, z: 9.8 }, lobbyLift: { x: -11.6, z: -12.8 }, officeLift: { x: -10.4, z: -12.8 }, aisleX: 14.7, seat: { x: 3.9, z: -7.9 }, level: 3 };
  const a = O.commutePath(g, 'arrive');
  assert.equal(a[a.length - 1].l, 3);
  assert.ok(a.every((p) => p.l === 0 || p.l === 3));
});

test('кабинеты: столько, сколько мест, руководитель первый и двойной, без наложений, внутри этажа', () => {
  assert.equal(O.cabinsFor(3).length, 3);
  assert.equal(O.cabinsFor(0).length, 1);
  assert.equal(O.cabinsFor(40).length, O.CABINS_MAX);
  const all = O.cabinsFor(O.CABINS_MAX);
  assert.ok(all[0].boss && all[0].x2 - all[0].x1 > all[1].x2 - all[1].x1);
  for (const c of all) {
    assert.ok(c.x1 >= -O.TOWER.W / 2 && c.x2 < O.PLAN.aisleX - 0.8, `кабинет ${c.i} не залезает на проход`);
    assert.ok(c.sit.z > c.z1 && c.sit.z < c.z2, 'место внутри кабинета');
  }
  for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
    const A = all[a], B = all[b];
    const overlap = A.x1 < B.x2 - 1e-6 && B.x1 < A.x2 - 1e-6 && A.z1 < B.z2 - 1e-6 && B.z1 < A.z2 - 1e-6;
    assert.ok(!overlap, `кабинеты ${a} и ${b} не пересекаются`);
  }
  // кабинеты не заходят в переговорную и зону отдыха
  assert.ok(all.every((c) => c.z1 >= O.PLAN.conf.z2 + 1 && c.z2 <= O.PLAN.lounge.z1 - 1));
});

test('кабинеты: владелец у руководителя, остальные по порядку, лишние за общим столом', () => {
  const m = O.assignCabins('own', ['a', 'own', 'b', 'c'], 3);
  assert.equal(m.get('own'), 0);
  assert.equal(m.get('a'), 1);
  assert.equal(m.get('b'), 2);
  assert.equal(m.get('c'), -1);
  assert.equal(O.tableSeats(3).length, 3);
});

test('путь к кабинету: от лифта по коридорам до двери и внутрь', () => {
  const cabs = O.cabinsFor(30);
  for (const c of [cabs[0], cabs[5], cabs[12], cabs[29]]) {
    const r = O.routeTo(c);
    assert.deepStrictEqual(r[0], { x: O.PLAN.liftHallX, z: O.PLAN.corrA });
    const doorPt = r.find((p) => p.x === c.door.x && p.z === c.corrZ);
    assert.ok(doorPt, 'проходит у двери');
    const last = r[r.length - 1];
    assert.ok(last.z > c.z1 && last.z < c.z2, 'заканчивается внутри кабинета');
    // все отрезки — вдоль осей: не режут стены по диагонали
    for (let i = 1; i < r.length; i++) assert.ok(r[i].x === r[i - 1].x || r[i].z === r[i - 1].z);
  }
  const g = { door: { x: 0, z: 17 }, reception: { x: 7, z: 9.8 }, lobbyLift: { x: -11.6, z: -12.8 }, officeLift: { x: -9.6, z: -12.8 }, route: O.routeTo(cabs[3]), seat: cabs[3].sit, level: 2 };
  const a = O.commutePath(g, 'arrive');
  assert.deepStrictEqual(a[a.length - 1], { x: cabs[3].sit.x, z: cabs[3].sit.z, l: 2 });
});

test('табличка на двери: созвон важнее «не беспокоить», дальше статус', () => {
  assert.equal(O.doorStatus('desk', { call: true, dnd: true }).text, 'На созвоне');
  assert.equal(O.doorStatus('desk', { dnd: true }).text, 'Не беспокоить');
  assert.equal(O.doorStatus('desk', {}).tone, 'on');
  assert.equal(O.doorStatus('away', {}).text, 'Нет на месте');
  const T0 = 1e12;
  assert.equal(O.personStatus({ presence: { callAt: T0 - 30000 }, now: T0 }).st, 'desk');
  assert.ok(O.personStatus({ presence: { lastActive: T0, dndUntil: T0 + 1000 }, now: T0 }).dnd);
});
