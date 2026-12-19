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

test('мест в офисе: руководитель + места тарифа (бесплатно 1+2), не больше 100', () => {
  assert.equal(O.seatsFor(null), 3);
  assert.equal(O.seatsFor({ editorsLimit: 2 }), 3);
  assert.equal(O.seatsFor({ editorsLimit: 7 }), 8);
  assert.equal(O.seatsFor({ editorsLimit: 70 }), 71);
  assert.equal(O.seatsFor({ editorsLimit: 500 }), 100);
  assert.equal(O.seatsFor({ editorsLimit: 'x' }), 3);
});

const inRect = (pt, r, m = 0) => pt.x > r.x1 + m && pt.x < r.x2 - m && pt.z > r.z1 + m && pt.z < r.z2 - m;
const hitsSeg = (pt, s, m) => pt.x > Math.min(s.x1, s.x2) - m && pt.x < Math.max(s.x1, s.x2) + m && pt.z > Math.min(s.z1, s.z2) - m && pt.z < Math.max(s.z1, s.z2) + m;
const SIZES = [1, 3, 8, 17, 25, 40, 70, 100];

test('план офиса: стол на каждое место, у каждого — в своём кабинете, первый — руководителя', () => {
  for (const n of SIZES) {
    const p = O.officePlan(n);
    assert.equal(p.desks.length, n);
    assert.equal(p.cabins.length, n);
    assert.equal(p.desks.filter((s) => s.boss).length, 1);
    assert.ok(p.desks[0].boss && p.cabins[0].boss);
    assert.ok(inRect({ x: p.desks[0].dx, z: p.desks[0].dz }, p.cabinet, 1), `стол руководителя в кабинете (${n})`);
    p.desks.forEach((d, i) => assert.ok(inRect({ x: d.dx, z: d.dz }, p.cabins[i].rect, 0.5), `стол в своём кабинете (${n})`));
  }
});

test('офис просторный: этаж не меньше прежнего и растёт вместе с командой', () => {
  const T = O.TOWER;
  assert.ok(T.W * T.D >= 32 * 30 * 1.5);
  let prev = 0;
  for (const n of SIZES) {
    const p = O.officePlan(n);
    assert.ok(p.W * p.D >= T.W * T.D, `этаж не меньше прежнего (${n})`);
    assert.ok(p.W * p.D >= prev, `больше людей — не меньше этаж (${n})`);
    prev = p.W * p.D;
    // перед экраном свободно: открытая зона не занята кабинетами
    const ov = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.z1 < b.z2 && b.z1 < a.z2;
    for (const c of p.cabins) assert.ok(!ov(c.rect, p.work), `кабинеты не в открытой зоне (${n})`);
  }
});

test('план офиса: переговорная, зал презентаций, кабинеты, чилл-зона у кухни и стена команды у лифта', () => {
  for (const n of [3, 8, 40, 100]) {
    const p = O.officePlan(n);
    const core = O.liftCore(p.W, p.D);
    const floor = { x1: -p.W / 2, z1: -p.D / 2, x2: p.W / 2, z2: p.D / 2 };
    for (const k of ['meeting', 'hall', 'cabinet', 'chill', 'work']) {
      const r = p[k];
      assert.ok(r.x1 >= floor.x1 && r.x2 <= floor.x2 && r.z1 >= floor.z1 && r.z2 <= floor.z2, `${k} внутри здания`);
    }
    assert.ok((p.chill.x2 - p.chill.x1) * (p.chill.z2 - p.chill.z1) >= 150, 'чилл-зона большая');
    assert.ok(p.kitchen.z > p.chill.z1 && p.kitchen.z < p.chill.z2, 'кухня в чилл-зоне');
    // релакс-экран на стенке у северного края чилл-зоны, лицом в зону; перед ним лаунж-уголок без кресла со стороны экрана
    const rx = p.relax;
    assert.ok(rx.x - rx.w / 2 >= p.chill.x1 && rx.x + rx.w / 2 <= p.chill.x2, 'экран по ширине в чилл-зоне');
    assert.ok(rx.spot.z > rx.z && rx.spot.z < p.lounges[0].z - 1.2, 'место для просмотра перед экраном, до уголка');
    assert.ok(p.lounges.length >= 2 && p.lounges[0].open, 'два-три уголка, первый открыт к экрану');
    for (const lg of p.lounges) {
      assert.ok(inRect(lg, p.chill, 2.2), 'уголок в чилл-зоне');
      const n = p.chairs.filter((c) => c.zone === 'chill' && Math.abs(c.x - lg.x) < 2 && Math.abs(c.z - lg.z) < 2.3).length;
      assert.ok(n >= (lg.open ? 7 : 8), `садятся компанией (${n})`);
    }
    // стена команды рядом с выходом из лифта
    const tw = p.teamWall;
    assert.ok(Math.abs(tw.z - core.exit.z) < 8 && tw.x2 > core.exit.x);
    // проход от лифта вдоль стеклянных комнат свободен
    assert.ok(p.aisleX > p.meeting.x2 && p.aisleX < p.work.x1);
    for (const s of p.glass) assert.ok(!hitsSeg({ x: p.aisleX, z: core.exit.z }, s, 0.5), 'стекло не перекрывает выход из лифта');
    // у каждой стеклянной комнаты есть дверь
    for (const k of ['meeting', 'hall', 'cabinet']) {
      const d = p.doors[k];
      assert.ok(d, `дверь ${k}`);
      assert.ok(d.axis === 'x' ? d.x2 - d.x1 >= 1.6 : d.z2 - d.z1 >= 1.6, `дверь ${k} широкая`);
      const mid = d.axis === 'x' ? { x: d.x, z: d.z } : { x: d.x, z: (d.z1 + d.z2) / 2 };
      for (const s of p.glass) assert.ok(!hitsSeg(mid, s, 0.3), `проём ${k} не закрыт стеклом`);
    }
    // путь в кабинет директора проходит через его дверь (в западной стене, из коридора)
    const r = O.cabinRoute(p, 0), d = p.doors.cabinet;
    assert.ok(r.some((q, k) => k && r[k - 1].x < d.x && q.x > d.x && q.z > d.z1 && q.z < d.z2), 'через дверь кабинета');
  }
});

test('кресла и стулья: везде, где можно сесть, не стоят в стенах и на столах', () => {
  for (const n of SIZES) {
    const p = O.officePlan(n);
    const zones = new Set(p.chairs.map((c) => c.zone));
    for (const z of ['meeting', 'hall', 'chill', 'cabinet']) assert.ok(zones.has(z), `есть где сесть: ${z} (${n})`);
    // переговорная и зал растут вместе с командой
    const meet = p.chairs.filter((c) => c.zone === 'meeting').length, hall = p.chairs.filter((c) => c.zone === 'hall').length;
    assert.ok(meet >= 4 && meet >= Math.min(8, n + 1), `переговорная на ${n}: ${meet}`);
    assert.ok(hall >= Math.min(15, n), `зал на ${n}: ${hall}`);
    if (p.spines.length >= 2) assert.ok(p.coffee && p.chairs.some((c) => c.zone === 'coffee'), 'две стены — есть кофе-точка');
    for (const c of p.chairs) {
      assert.ok(inRect(c, p[c.zone], 0.3), `кресло в своей зоне (${c.zone}, ${n})`);
      for (const s of p.glass) assert.ok(!hitsSeg(c, s, 0.35), `кресло не в стекле (${n})`);
      for (const d of p.desks) assert.ok(!(c.x > d.box.x1 - 0.3 && c.x < d.box.x2 + 0.3 && c.z > d.box.z1 - 0.3 && c.z < d.box.z2 + 0.3), `кресло не на столе (${n})`);
      for (const t of p.tables) assert.ok(!(Math.abs(c.x - t.x) < t.w / 2 + 0.3 && Math.abs(c.z - t.z) < t.d / 2 + 0.3), `кресло не на столе (${n})`);
    }
    // два кресла не в одной точке
    for (let i = 0; i < p.chairs.length; i++) for (let j = i + 1; j < p.chairs.length; j++) {
      assert.ok(Math.hypot(p.chairs[i].x - p.chairs[j].x, p.chairs[i].z - p.chairs[j].z) > 0.6);
    }
  }
});

test('сесть: на выбранное место, занято — на ближайшее свободное в той же комнате, чужой кабинет — нельзя', () => {
  const chairs = [
    { x: 0, z: 0, zone: 'meeting' }, { x: 1, z: 0, zone: 'meeting' }, { x: 5, z: 0, zone: 'meeting' },
    { x: 1.2, z: 0.5, zone: 'chill' }, { x: 20, z: 0, zone: 'cabinet' },
  ];
  assert.equal(O.pickChair(chairs, 0, new Set()), 0);
  assert.equal(O.pickChair(chairs, 0, new Set([0])), 1, 'ближайшее в той же комнате, хоть в чилл-зоне и ближе');
  assert.equal(O.pickChair(chairs, 0, new Set([0, 1, 2])), 3, 'в комнате всё занято — любое ближайшее');
  assert.equal(O.pickChair(chairs, 4, new Set()), -1, 'чужой кабинет');
  assert.equal(O.pickChair(chairs, 4, new Set(), { cabinet: true }), 4, 'свой кабинет');
  assert.equal(O.pickChair(chairs, 3, new Set([0, 1, 2, 3])), -1, 'свободных нет, кроме чужого кабинета');
  assert.equal(O.pickChair(chairs, 9, new Set()), -1);
  // занятые: рядом с креслом кто-то сидит
  assert.deepStrictEqual([...O.chairsTaken(chairs, [{ x: 0.1, z: 0.1 }, { x: 3, z: 3 }])], [0]);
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

test('рассадка: руководитель — за своим столом в кабинете, коллеги туда не садятся', () => {
  const m = O.assignDesks(['b', 'owner', 'a'], 4, new Set(), 'owner');
  assert.deepStrictEqual([...m.entries()].sort(), [['a', 1], ['b', 2], ['owner', 0]]);
  const noBoss = O.assignDesks(['a', 'b', 'c'], 3, new Set(), 'owner');
  assert.deepStrictEqual([...noBoss.entries()], [['a', 1], ['b', 2], ['c', -1]]);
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

test('путь в свой кабинет: после лифта — по точкам маршрута этажа', () => {
  const route = [{ x: -15, z: -14 }, { x: -9, z: -14 }, { x: -9, z: -5 }, { x: 3, z: -5 }];
  const g = { door: { x: 0, z: 17 }, reception: { x: 7, z: 9.8 }, lobbyLift: { x: -11.6, z: -12.8 }, officeLift: { x: -10.4, z: -12.8 }, route, level: 2 };
  const a = O.commutePath(g, 'arrive');
  assert.deepStrictEqual(a.slice(-4), route.map((q) => ({ ...q, l: 2 })));
  assert.deepStrictEqual(O.commutePath(g, 'leave'), a.slice().reverse());
});

test('путь в офис на своём этаже проекта', () => {
  const g = { door: { x: 0, z: 17 }, reception: { x: 7, z: 9.8 }, lobbyLift: { x: -11.6, z: -12.8 }, officeLift: { x: -10.4, z: -12.8 }, aisleX: 14.7, seat: { x: 3.9, z: -7.9 }, level: 3 };
  const a = O.commutePath(g, 'arrive');
  assert.equal(a[a.length - 1].l, 3);
  assert.ok(a.every((p) => p.l === 0 || p.l === 3));
});

test('подсказка у места: Esc прячет, Esc ещё раз возвращает, у другого места снова видна', () => {
  // скрыта только у того места, где её спрятали
  let hidden = O.toggleHidden('', 'lift|lobby');
  assert.equal(hidden, 'lift|lobby');
  assert.equal(O.placeShown(hidden, 'lift|lobby'), false);
  // повторный Esc возвращает
  assert.equal(O.toggleHidden(hidden, 'lift|lobby'), '');
  // ушёл от лифта к ресепшену: подсказка ресепшена видна, а скрытие лифта забыто
  assert.equal(O.placeShown(hidden, 'reception|r'), true);
  assert.equal(O.keepHidden(hidden, 'reception|r'), '');
  assert.equal(O.keepHidden(hidden, 'lift|lobby'), 'lift|lobby');
  // рядом ничего: прятать нечего
  assert.equal(O.toggleHidden('', ''), '');
  assert.equal(O.placeShown('', ''), false);
});

test('игровые столики в чилл-зоне: пуф напротив пуфа, не мешают кухне и обеденному столу', () => {
  for (const n of [1, 8, 40]) {
    const p = O.officePlan(n);
    assert.ok(p.games.length >= 3, 'хотя бы три столика');
    p.games.forEach((g, k) => {
      assert.ok(inRect(g, p.chill, 0.6), `столик в чилл-зоне (${k})`);
      assert.strictEqual(g.seats.length, 2);
      const [a, b] = g.seats.map((i) => p.chairs[i]);
      assert.ok(a.kind === 'pouf' && b.kind === 'pouf' && a.game === k && b.game === k);
      assert.deepStrictEqual([a.side, b.side], [0, 1]);
      // сидят лицом друг к другу через столик
      assert.ok(Math.abs(a.x - b.x) < 0.01 && Math.abs(Math.abs(a.z - b.z) - 1.6) < 0.01);
      assert.ok(Math.abs(Math.abs(a.rot - b.rot) - Math.PI) < 0.01);
      assert.ok(Math.abs(g.z - p.kitchen.z) > 2.6, 'до кухни проход');
      for (const lg of p.lounges) assert.ok(Math.abs(g.z - lg.z) > 3.4, 'до уголка проход');
      assert.ok(p.tables.includes(g), 'столик — препятствие');
    });
  }
});

test('зоны этажа: кабинет, переговорная, зал, остальное — общее; музыка чилла стихает у края', () => {
  const plan = O.officePlan(8);
  const c = plan.cabins[2].rect;
  assert.equal(O.zoneOf(plan, (c.x1 + c.x2) / 2, (c.z1 + c.z2) / 2), 'c2');
  assert.equal(O.zoneOf(plan, (plan.meeting.x1 + plan.meeting.x2) / 2, (plan.meeting.z1 + plan.meeting.z2) / 2), 'meeting');
  assert.equal(O.zoneOf(plan, (plan.hall.x1 + plan.hall.x2) / 2, (plan.hall.z1 + plan.hall.z2) / 2), 'hall');
  const ch = plan.chill, mx = (ch.x1 + ch.x2) / 2, mz = (ch.z1 + ch.z2) / 2;
  assert.equal(O.zoneOf(plan, mx, mz), 'open');
  assert.equal(O.chillLevel(plan, mx, mz), 1);
  assert.ok(O.chillLevel(plan, ch.x1 - 1.5, mz) > 0 && O.chillLevel(plan, ch.x1 - 1.5, mz) < 1);
  assert.equal(O.chillLevel(plan, ch.x1 - 5, mz), 0);
});

test('GPS по сетке: путь обходит стекло и столы, в кабинет руководителя — через его дверь', () => {
  const p = O.officePlan(5);
  const seg = (s) => ({ x1: Math.min(s.x1, s.x2) - 0.1, z1: Math.min(s.z1, s.z2) - 0.1, x2: Math.max(s.x1, s.x2) + 0.1, z2: Math.max(s.z1, s.z2) + 0.1 });
  const hard = [...p.glass, ...(p.solid || [])].map(seg).concat(p.desks.map((d) => d.box));
  const G = O.navGrid({ x1: -p.W / 2, z1: -p.D / 2, x2: p.W / 2, z2: p.D / 2, hard });
  const hits = (a, b) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05);
    for (let k = 0; k <= n; k++) {
      const x = a.x + (b.x - a.x) * (k / n), z = a.z + (b.z - a.z) * (k / n);
      if (hard.some((r) => x > r.x1 && x < r.x2 && z > r.z1 && z < r.z2)) return true;
    }
    return false;
  };
  const seat = p.desks[0].seat, d = p.cabins[0].door;
  const zone = (q) => O.zoneOf(p, q.x, q.z);
  for (const from of [{ x: 0, z: 0 }, { x: (p.chill.x1 + p.chill.x2) / 2, z: p.chill.z1 + 3 }, { x: p.corridorX, z: p.chill.z2 - 2 }]) {
    const pts = O.gridRoute(G, from, seat, { zone });
    assert.ok(pts && pts.length > 1, 'путь найден');
    for (let k = 1; k < pts.length; k++) assert.ok(!hits(pts[k - 1], pts[k]), `отрезок ${k} не сквозь стену`);
    const end = pts[pts.length - 1];
    assert.equal(zone(end), 'c0', 'дошли до кабинета');
    assert.ok(Math.hypot(end.x - seat.x, end.z - seat.z) < 1.2, 'рядом с креслом');
    // в кабинет вошли через проём двери
    const k = pts.findIndex((q) => zone(q) === 'c0');
    const a = pts[k - 1], b = pts[k], t = (d.x - a.x) / (b.x - a.x), z = a.z + (b.z - a.z) * t;
    assert.ok(z > d.z1 && z < d.z2, 'через дверь');
  }
});

test('GPS по сетке: цель в столе — ближайшее свободное место; кресла обходит; пути нет — null', () => {
  const G = O.navGrid({ x1: 0, z1: 0, x2: 10, z2: 10, hard: [{ x1: 4, z1: 4, x2: 6, z2: 6 }, { x1: 0, z1: 7.9, x2: 10, z2: 8.1 }], soft: [{ x1: 2, z1: 0.5, x2: 3, z2: 3.5 }] });
  const pts = O.gridRoute(G, { x: 1, z: 2 }, { x: 5, z: 5 });
  const end = pts[pts.length - 1];
  assert.ok(Math.hypot(end.x - 5, end.z - 5) < 1.8 && !(end.x > 3.7 && end.x < 6.3 && end.z > 3.7 && end.z < 6.3));
  // мягкая мебель на прямой — путь вокруг неё
  const p2 = O.gridRoute(G, { x: 1, z: 2 }, { x: 4, z: 2 });
  assert.ok(p2.length > 2);
  // за сплошной стеной до края — пути нет
  assert.equal(O.gridRoute(G, { x: 1, z: 2 }, { x: 5, z: 9 }), null);
});

test('сцена зала: показывают только у ноутбука, он в зале, а не в рядах кресел', () => {
  for (const n of [1, 8, 40]) {
    const p = O.officePlan(n);
    const s = p.hallStage;
    assert.ok(s && s.r > 1, 'сцена есть');
    assert.strictEqual(O.zoneOf(p, s.x - 0.8, s.z), 'hall', 'у ноутбука — зона зала');
    assert.ok(O.atStage(p, s.x, s.z + 0.8), 'перед ноутбуком — на сцене');
    // ряды кресел — не сцена
    for (const c of p.chairs.filter((c) => c.zone === 'hall')) assert.ok(!O.atStage(p, c.x, c.z), `кресло ${c.i} не на сцене`);
    assert.ok(!O.atStage(p, p.hallScreen.x - 3, p.hallScreen.z - 1.5), 'другой край сцены, далеко от ноутбука');
    assert.strictEqual(O.atStage(null, 0, 0), false);
  }
});
