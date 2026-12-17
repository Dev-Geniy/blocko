'use strict';
// Этап 8: у каждого свой стеклянный кабинет вдоль сплошной стены (city/city-office.js)
const test = require('node:test');
const assert = require('node:assert');
const O = require('../city/city-office.js');

const ALL = Array.from({ length: 40 }, (_, i) => i + 1);
const area = (r) => (r.x2 - r.x1) * (r.z2 - r.z1);
const overlap = (a, b) => a.x1 < b.x2 - 1e-6 && b.x1 < a.x2 - 1e-6 && a.z1 < b.z2 - 1e-6 && b.z1 < a.z2 - 1e-6;
const inside = (pt, r, m = 0) => pt.x >= r.x1 + m && pt.x <= r.x2 - m && pt.z >= r.z1 + m && pt.z <= r.z2 - m;

// пересекает ли отрезок p→q прямоугольник r (отрезок как цепочка точек через 5 см)
function segHitsRect(p, q, r, m = 0) {
  const n = Math.max(2, Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.05));
  for (let k = 0; k <= n; k++) {
    const t = k / n, x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t;
    if (x > r.x1 - m && x < r.x2 + m && z > r.z1 - m && z < r.z2 + m) return true;
  }
  return false;
}
const segRect = (s, t = 0.06) => ({ x1: Math.min(s.x1, s.x2) - t, z1: Math.min(s.z1, s.z2) - t, x2: Math.max(s.x1, s.x2) + t, z2: Math.max(s.z1, s.z2) + t });

test('кабинетов столько, сколько куплено мест: руководитель + места тарифа', () => {
  for (const n of ALL) {
    const p = O.officePlan(n);
    assert.equal(p.cabins.length, n, `кабинетов ${n}`);
    assert.equal(p.desks.length, n);
    assert.ok(p.cabins[0].boss && p.cabins.slice(1).every((c) => !c.boss), 'первый — кабинет руководителя');
    assert.deepStrictEqual(p.cabinet, p.cabins[0].rect, 'plan.cabinet — кабинет руководителя');
  }
});

test('кабинет сотрудника не маленький и меньше кабинета руководителя (тот больше по просьбе)', () => {
  for (const n of [2, 9, 20, 40]) {
    const p = O.officePlan(n);
    const boss = area(p.cabins[0].rect);
    for (const c of p.cabins.slice(1)) {
      const a = area(c.rect);
      assert.ok(a >= 30, `сотрудник ≥ 30 м² (${n}: ${a})`);
      assert.ok(a < boss && a >= boss * 0.4, `меньше руководителя (${n})`);
      assert.ok(Math.min(c.rect.x2 - c.rect.x1, c.rect.z2 - c.rect.z1) >= 5.4, 'не узкий');
    }
  }
});

test('кабинеты стоят вдоль сплошной стены: руководитель в углу у двух окон, потом ряд к открытой зоне', () => {
  for (const n of ALL) {
    const p = O.officePlan(n);
    assert.ok(p.spines.length >= 1);
    for (const c of p.cabins) {
      const sp = p.spines[c.spine];
      assert.ok(sp, 'у кабинета есть своя стена');
      const back = c.side === 'w' ? c.rect.x2 : c.rect.x1; // у углового кабинета руководителя стена — тоже спина
      assert.ok(Math.abs(back - sp.x) < 1e-6, 'задняя сторона кабинета — сплошная стена');
      assert.ok(c.rect.z1 >= sp.z1 - 1e-6 && c.rect.z2 <= sp.z2 + 1e-6, 'кабинет не выходит за стену');
    }
    // руководитель — в углу: окна с севера и с востока
    const ex = p.W / 2 - 0.4, ez = p.D / 2 - 0.4, b = p.cabins[0].rect;
    assert.ok(Math.abs(b.x2 - ex) < 1e-6 && Math.abs(b.z1 + ez) < 1e-6, `угловой кабинет руководителя (${n})`);
    // порядок заполнения: руководитель, потом вся западная сторона первой стены — к открытой зоне
    const order = p.cabins.slice(1).map((c) => `${c.spine}${c.side}`);
    const first = order.findIndex((o) => o !== '0w');
    if (first >= 0) {
      const westCap = O.officeSlots(O.officeSize(n)).filter((s) => s.spine === 0 && s.side === 'w').length;
      assert.equal(first, westCap, `сначала занята вся первая сторона (${n})`);
    }
    // восточный ряд последней стены смотрит на коридор у окон
    const last = p.spines.length - 1;
    for (const c of p.cabins.filter((q) => q.spine === last && q.side === 'e' && !q.boss)) assert.ok(ex - c.rect.x2 >= 2.2, 'коридор у восточных окон');
  }
});

test('кабинеты не налезают друг на друга, на комнаты и внутри здания', () => {
  for (const n of ALL) {
    const p = O.officePlan(n);
    const ex = p.W / 2 - 0.4, ez = p.D / 2 - 0.4;
    const rooms = [p.meeting, p.hall, p.chill];
    p.cabins.forEach((c, i) => {
      const r = c.rect;
      assert.ok(r.x1 >= -ex - 1e-6 && r.x2 <= ex + 1e-6 && r.z1 >= -ez - 1e-6 && r.z2 <= ez + 1e-6, `внутри здания (${n})`);
      for (let j = i + 1; j < p.cabins.length; j++) assert.ok(!overlap(r, p.cabins[j].rect), `кабинеты ${i} и ${j} не пересекаются (${n})`);
      for (const room of rooms) assert.ok(!overlap(r, room), `кабинет не в комнате (${n})`);
    });
  }
});

test('этаж растёт, только когда кабинеты не помещаются; растёт один раз в одну сторону', () => {
  let prev = null;
  for (const n of ALL) {
    const s = O.officeSize(n);
    assert.ok(O.officeSlots(s).length >= n, `хватает мест (${n})`);
    assert.ok(s.W <= 56 && s.D <= 64, 'здание не вылезает за площадь');
    if (prev) assert.ok(s.W * s.D >= prev.W * prev.D, 'площадь не уменьшается');
    prev = s;
  }
  assert.deepStrictEqual([O.officeSize(1).W, O.officeSize(1).D], [O.TOWER.W, O.TOWER.D], 'маленькая команда — обычное здание');
  assert.deepStrictEqual([O.officeSize(3).W, O.officeSize(3).D], [O.TOWER.W, O.TOWER.D], 'бесплатный тариф — обычное здание');
  assert.ok(O.officeSize(40).W * O.officeSize(40).D > O.TOWER.W * O.TOWER.D, '40 мест — здание больше');
  // меньше мест, чем в базовом здании, — та же площадь
  const base = O.officeSlots(O.officeSize(1)).length;
  assert.ok(base >= 9, 'в обычное здание входит хотя бы 9 кабинетов');
  for (let n = 1; n <= base; n++) assert.deepStrictEqual(O.officeSize(n), O.officeSize(1));
});

test('у каждого кабинета стеклянная дверь со стороны прохода, проём не закрыт стеклом', () => {
  for (const n of [1, 3, 9, 16, 27, 40]) {
    const p = O.officePlan(n);
    p.cabins.forEach((c, i) => {
      const d = c.door;
      if (d.axis === 'x') {
        // угловой кабинет: дверь в торце, из коридора у окон
        assert.ok(c.boss && Math.abs(d.z - c.rect.z2) < 1e-6, 'дверь в южной стене');
        assert.ok(d.x2 - d.x1 >= 1.6 && d.x1 > c.rect.x1 && d.x2 < c.rect.x2, 'дверь широкая, внутри стены');
        for (const s of p.glass) assert.ok(!segHitsRect({ x: d.x1 + 0.1, z: d.z }, { x: d.x2 - 0.1, z: d.z }, segRect(s, 0.02)), `проём ${i} не закрыт (${n})`);
        assert.deepStrictEqual(p.doors.cabins[i], d);
        return;
      }
      const front = c.side === 'w' ? c.rect.x1 : c.rect.x2;
      assert.ok(Math.abs(d.x - front) < 1e-6, 'дверь в передней стене');
      assert.ok(d.z2 - d.z1 >= 1.6, 'дверь широкая');
      assert.ok(d.z1 > c.rect.z1 && d.z2 < c.rect.z2, 'дверь внутри стены кабинета');
      for (const s of p.glass) assert.ok(!segHitsRect({ x: d.x, z: d.z1 + 0.1 }, { x: d.x, z: d.z2 - 0.1 }, segRect(s, 0.02)), `проём ${i} не закрыт (${n})`);
      assert.deepStrictEqual(p.doors.cabins[i], d);
    });
    assert.deepStrictEqual(p.doors.cabinet, p.cabins[0].door);
  }
});

test('стол сотрудника — в его кабинете, лицом к сплошной стене; руководитель — спиной к стене, лицом к двери', () => {
  for (const n of [1, 5, 12, 33, 40]) {
    const p = O.officePlan(n);
    p.desks.forEach((d, i) => {
      const c = p.cabins[i];
      assert.equal(d.cab, i);
      assert.equal(d.boss, !!c.boss);
      assert.ok(inside({ x: d.dx, z: d.dz }, c.rect, 0.5), 'стол внутри кабинета');
      assert.ok(inside(d.seat, c.rect, 0.4), 'место у стола внутри кабинета');
      // сидящий смотрит на стену: направление взгляда из места к столу
      const look = { x: Math.sin(d.face), z: Math.cos(d.face) };
      if (c.boss) {
        assert.ok(Math.abs(look.x - 1) < 1e-6 && Math.abs(look.z) < 1e-6, 'руководитель смотрит в комнату');
        assert.ok(d.seat.x - c.wallX > 0.8 && d.seat.x < d.dx - 1, 'сидит между стеной и столом');
        assert.ok(c.door.x1 > d.dx, 'дверь впереди');
        return;
      }
      const toWall = c.side === 'w' ? 1 : -1;
      assert.ok(Math.abs(look.x - toWall) < 1e-6 && Math.abs(look.z) < 1e-6, 'лицом к стене');
      assert.ok((d.dx - d.seat.x) * toWall > 1, 'стол между сидящим и стеной');
    });
  }
});

test('путь к каждому кабинету от лифта: через дверь, мимо стекла, стен, столов и мебели', () => {
  for (const n of [1, 3, 9, 10, 16, 27, 40]) {
    const p = O.officePlan(n);
    const core = O.liftCore(p.W, p.D);
    const walls = [...p.glass.map((s) => segRect(s)), ...p.spines.map((s) => ({ x1: s.x - 0.15, z1: s.z1, x2: s.x + 0.15, z2: s.z2 }))];
    const things = [...p.tables.map((t) => ({ x1: t.x - t.w / 2, z1: t.z - t.d / 2, x2: t.x + t.w / 2, z2: t.z + t.d / 2 })), ...p.desks.map((d) => d.box)];
    p.cabins.forEach((c, i) => {
      const r = O.cabinRoute(p, i);
      assert.deepStrictEqual(r[0], core.exit, 'начало у лифта');
      assert.deepStrictEqual(r[r.length - 1], p.desks[i].seat, 'конец у своего стола');
      for (let k = 0; k < r.length - 1; k++) {
        for (const w of walls) assert.ok(!segHitsRect(r[k], r[k + 1], w), `путь ${i} не сквозь стену (${n}, шаг ${k})`);
        for (const t of things) assert.ok(!segHitsRect(r[k], r[k + 1], t, 0.15), `путь ${i} не сквозь стол (${n}, шаг ${k})`);
      }
      // в кабинет заходят через его дверь
      const d = c.door;
      if (d.axis === 'x') assert.ok(r.some((pt, k) => k && pt.x > d.x1 && pt.x < d.x2 && pt.z < d.z && r[k - 1].z > d.z), 'через дверь');
      else assert.ok(r.some((pt) => Math.abs(pt.z - (d.z1 + d.z2) / 2) < 1e-6 && Math.abs(pt.x - d.x) < 1.6), 'через дверь');
    });
  }
});

test('общие зоны остаются удобными при любом числе мест', () => {
  for (const n of ALL) {
    const p = O.officePlan(n);
    assert.ok(p.chill.x2 - p.chill.x1 >= 6.9, `чилл-зона не узкая (${n})`);
    assert.ok(area(p.chill) >= 200, `чилл-зона большая (${n})`);
    assert.ok(p.meeting.x2 - p.meeting.x1 >= 10 && p.meeting.z2 - p.meeting.z1 >= 11, 'переговорная не меньше прежней');
    assert.ok(area(p.hall) >= 150, 'зал презентаций не меньше');
    assert.ok(p.work.x2 - p.work.x1 >= 7, `перед экраном просторно (${n})`);
    // проход вдоль окон над входом свободен: стены кабинетов и чилл-зона до него не доходят
    for (const sp of p.spines) assert.ok(p.passZ - sp.z2 >= 1.5, `у окон проход (${n})`);
    assert.ok(p.passZ - p.chill.z2 >= 1.5, `чилл-зона не перекрывает проход у окон (${n})`);
    // чилл-зона — прямо у прохода вдоль кабинетов и у прохода к окнам
    assert.ok(p.walkX - p.chill.x2 <= 1.5 && p.walkX > p.chill.x2, `чилл-зона у прохода (${n})`);
    // проход между двумя стенами с кабинетами
    for (let k = 1; k < p.spines.length; k++) {
      const a = p.cabins.filter((c) => c.spine === k - 1 && c.side === 'e');
      const b = p.cabins.filter((c) => c.spine === k && c.side === 'w');
      const gap = (p.spines[k].x - O.CAB.d) - (p.spines[k - 1].x + O.CAB.d);
      if (a.length || b.length) assert.ok(gap >= 3.4, 'между рядами кабинетов широкий проход');
    }
  }
});

test('кто в каком кабинете: руководитель — в своём, редакторы раньше зрителей, по имени; лишним кабинета нет', () => {
  const users = { own: { name: 'Яна', role: 'owner' }, a: { name: 'Борис', role: 'editor' }, b: { name: 'Анна', role: 'editor' }, v: { name: 'Аркадий', role: 'viewer' } };
  const m = O.assignCabins({ members: ['a', 'v', 'own', 'b'], users, owner: 'own', seats: 3 });
  assert.deepStrictEqual([...m.entries()], [['own', 0], ['b', 1], ['a', 2]]);
  const all = O.assignCabins({ members: ['a', 'v', 'own', 'b'], users, owner: 'own', seats: 9 });
  assert.equal(all.get('v'), 3);
  // руководителя нет среди участников — его кабинет пустует
  const noOwner = O.assignCabins({ members: ['a'], users, owner: 'own', seats: 3 });
  assert.deepStrictEqual([...noOwner.entries()], [['a', 1]]);
  // тот же состав — те же кабинеты
  assert.deepStrictEqual([...O.assignCabins({ members: ['b', 'own', 'a'], users, owner: 'own', seats: 3 })], [...m]);
});

test('кресло в кабинете — только для хозяина кабинета', () => {
  const chairs = [{ x: 0, z: 0, zone: 'cabinet', cab: 0 }, { x: 1, z: 0, zone: 'cabinet', cab: 2 }, { x: 5, z: 0, zone: 'chill' }];
  assert.equal(O.pickChair(chairs, 1, new Set(), { cab: 2 }), 1);
  assert.equal(O.pickChair(chairs, 1, new Set(), { cab: 0 }), -1);
  assert.equal(O.pickChair(chairs, 0, new Set(), { cabinet: true }), 0, 'старый вызов: руководитель');
  assert.equal(O.pickChair(chairs, 2, new Set([2])), -1, 'в чужой кабинет не пересаживают');
});

test('кабинет руководителя: стенды слева от стола, диван дальше у окна, библиотека напротив, плазма на южной стене напротив дивана', () => {
  for (const n of ALL) {
    const p = O.officePlan(n);
    const c = p.cabins[0], pl = p.plasma, d = c.door, b = p.bossRoom, desk = p.desks[0];
    const R = (cx, cz, w, dd) => ({ x1: cx - w / 2, x2: cx + w / 2, z1: cz - dd / 2, z2: cz + dd / 2 });
    const inR = (r) => inside({ x: r.x1, z: r.z1 }, c.rect) && inside({ x: r.x2, z: r.z2 }, c.rect);
    // стенды: по левую руку (к северу от стола), в ряд, не налезают друг на друга и на столик
    const st = b.stands.map((s) => R(s.x, s.z, s.w, s.d));
    st.forEach((r, k) => { assert.ok(inR(r), `стенд в кабинете (${n})`); assert.ok(r.z2 < desk.box.z1 - 1, 'стенд слева от стола'); if (k) assert.ok(!overlap(r, st[k - 1]), 'стенды не налезают'); });
    assert.ok(Math.abs(b.stands[0].x - desk.seat.x) < 0.5, 'первый стенд у стола');
    const sideT = R(b.sideTable.x, b.sideTable.z, b.sideTable.w, b.sideTable.d);
    for (const r of st) assert.ok(!overlap(r, sideT), 'столик не на стенде');
    // диван: после стендов, у окна; шкафы напротив стола
    assert.ok(p.cabSofa.x - p.cabSofa.len / 2 > st[2].x2, 'диван после стендов');
    assert.ok(p.cabSofa.x + p.cabSofa.len / 2 < b.shelves[0].x - 0.3, 'диван не в шкафу');
    for (const sh of b.shelves) assert.ok(inR(R(sh.x, sh.z, 0.4, sh.w)), 'шкаф в кабинете');
    assert.ok(b.shelves.some((sh) => Math.abs(sh.z - desk.dz) < 0.01), 'библиотека напротив стола');
    // плазма на стене, до двери, напротив дивана
    assert.ok(pl.wall && pl.x + pl.w / 2 < d.x1, 'плазма до двери');
    assert.ok(Math.abs(pl.x - p.cabSofa.x) < 1.2, 'плазма напротив дивана');
    assert.ok(inside(pl.spot, c.rect, 0.3), 'откуда смотреть — в кабинете');
    assert.ok(b.workWall.x2 < pl.x - pl.w / 2 && b.workWall.x2 - b.workWall.x1 > 3, 'место для календаря, задач и часов');
    for (const g of b.guests) assert.ok(g.x > desk.box.x2 + 0.6, 'кресло гостя перед столом');
    assert.ok(p.solid.length === 1, 'сплошная южная стена у руководителя');
    const route = O.cabinRoute(p, 0);
    const blocks = [desk.box, sideT, ...st, ...b.shelves.map((sh) => R(sh.x, sh.z, 0.4, sh.w))];
    for (let k = 1; k < route.length; k++) for (const r of blocks) assert.ok(!segHitsRect(route[k - 1], route[k], r, 0.25), `путь к столу свободен (${n})`);
  }
});

test('в кабинете руководителя гости садятся в кресла у стола и в уголке, но не за его стол', () => {
  const p = O.officePlan(5);
  const guests = p.chairs.map((c, k) => ({ c, k })).filter((x) => x.c.zone === 'cabinet' && x.c.guest);
  assert.ok(guests.length >= 4, 'кресла у стола и диван');
  for (const { k } of guests) assert.equal(O.pickChair(p.chairs, k, new Set(), { cab: 2 }), k);
  assert.ok(guests.some((x) => x.c.part === 'desk'), 'кресла перед столом');
});
