'use strict';
// Этап 8: у каждого свой стеклянный кабинет вдоль сплошной стены (city/city-office.js)
const test = require('node:test');
const assert = require('node:assert');
const O = require('../city/city-office.js');

const ALL = Array.from({ length: 100 }, (_, i) => i + 1);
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
const BR_logoClear = (p) => p.bossRoom.logoWall.z + p.bossRoom.logoWall.w / 2 < p.cabins[0].door.z1;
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

test('расстановка по схеме: директор в углу у восточных окон, 1–2 у южных окон, блоки — от окна', () => {
  for (const n of ALL) {
    const p = O.officePlan(n);
    const ex = p.W / 2 - 0.4, ez = p.D / 2 - 0.4, b = p.cabins[0].rect;
    assert.ok(Math.abs(b.x2 - ex) < 1e-6 && Math.abs(b.z1 + ez) < 1e-6, `угловой кабинет директора (${n})`);
    assert.ok(b.x1 > p.eastFront + 2.2, 'между блоком и директором коридор');
    // кабинеты 1 и 2 — у южных окон, справа от конференц-зала
    for (const c of p.cabins.filter((q) => q.of)) {
      assert.ok(Math.abs(c.rect.z2 - ez) < 1e-6 && Math.abs(c.rect.x1 - (p.hall.x2 + (c.of - 1) * O.CAB.ofW)) < 1e-6, `кабинет ${c.of} у окон`);
      assert.ok(c.rect.x2 < p.westFront - 1.6, 'до блока проход');
    }
    // блоки: спиной к сплошной стене, стоят на южных окнах
    for (const c of p.cabins.filter((q) => !q.boss && !q.of)) {
      const sp = p.spines[c.spine];
      const back = c.side === 'w' ? c.rect.x2 : c.rect.x1;
      assert.ok(Math.abs(back - sp.x) < 1e-6, 'задняя сторона кабинета — сплошная стена');
      assert.ok(c.rect.z1 >= sp.z1 - 1e-6 && c.rect.z2 <= sp.z2 + 1e-6, 'кабинет не выходит за стену');
      assert.ok(Math.abs(sp.z2 - ez) < 1e-6, 'блок стоит на окнах');
      assert.ok(sp.z1 >= p.northZ + 1.5, 'над блоком проход от лифта');
    }
    // обе стороны блока заполняются от окна: западная снизу вверх, потом восточная снизу вверх
    for (let k = 0; k < p.spines.length; k++) {
      const w = p.cabins.filter((c) => c.spine === k && c.side === 'w'), e = p.cabins.filter((c) => c.spine === k && c.side === 'e');
      for (let j = 1; j < w.length; j++) assert.ok(w[j].rect.z1 < w[j - 1].rect.z1, 'запад: вверх');
      for (let j = 1; j < e.length; j++) assert.ok(e[j].rect.z1 < e[j - 1].rect.z1, 'восток: тоже вверх');
      if (e.length) assert.ok(Math.abs(e[0].rect.z2 - (p.D / 2 - 0.4)) < 1e-6, 'первый на восточной стороне — у окна');
      assert.ok(e.length <= w.length && w.length - e.length <= 1, 'стороны поровну');
      if (e.length) assert.ok(e[0].i > w[w.length - 1].i, 'сначала запад, потом восток');
    }
    if (n >= 9 && n <= 9) assert.deepStrictEqual(p.cabins.slice(3).map((c) => c.side), ['w', 'w', 'w', 'e', 'e', 'e'], 'как на схеме: 3-4-5 и 6-7-8');
    // демо (7 мест): 3 и 4 — запад, 5 — восток у окна, 6 — над ним
    if (n === 7) {
      const [c3, c4, c5, c6] = p.cabins.slice(3);
      assert.deepStrictEqual([c3.side, c4.side, c5.side, c6.side], ['w', 'w', 'e', 'e']);
      assert.ok(Math.abs(c5.rect.z1 - c3.rect.z1) < 1e-6 && Math.abs(c6.rect.z1 - c4.rect.z1) < 1e-6, 'симметрично западной стороне');
    }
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

test('этаж растёт, только когда кабинеты не помещаются; здание снаружи не меняется', () => {
  let prev = null;
  for (const n of ALL) {
    const s = O.officeSize(n);
    assert.ok(O.officeSlots(s).length >= n, `хватает мест (${n})`);
    if (prev) assert.ok(O.GROW.indexOf(s) >= O.GROW.indexOf(prev), 'этаж не уменьшается');
    prev = s;
  }
  assert.ok(O.officeSize(100).W * O.officeSize(100).D > O.officeSize(1).W * O.officeSize(1).D, '100 мест — этаж больше');
  const base = O.officeSlots(O.officeSize(1)).length;
  assert.ok(base >= 9, 'в обычный этаж входит хотя бы 9 кабинетов');
  for (let n = 1; n <= base; n++) assert.deepStrictEqual(O.officeSize(n), O.officeSize(1));
});

test('у каждого кабинета стеклянная дверь со стороны прохода, проём не закрыт стеклом и стеной', () => {
  for (const n of [1, 3, 9, 16, 27, 40, 100]) {
    const p = O.officePlan(n);
    p.cabins.forEach((c, i) => {
      const d = c.door;
      const walls = [...p.glass, ...p.solid];
      if (d.axis === 'x') {
        // кабинеты у южных окон: дверь в северном стекле
        assert.ok(c.of && Math.abs(d.z - c.rect.z1) < 1e-6 && d.out === -1, 'дверь в северной стене');
        assert.ok(d.x2 - d.x1 >= 1.6 && d.x1 > c.rect.x1 && d.x2 < c.rect.x2, 'дверь широкая, внутри стены');
        for (const s of walls) assert.ok(!segHitsRect({ x: d.x1 + 0.1, z: d.z }, { x: d.x2 - 0.1, z: d.z }, segRect(s, 0.02)), `проём ${i} не закрыт (${n})`);
      } else {
        const front = c.boss ? c.rect.x1 : c.side === 'w' ? c.rect.x1 : c.rect.x2;
        assert.ok(Math.abs(d.x - front) < 1e-6, 'дверь в передней стене');
        assert.ok(d.z2 - d.z1 >= 1.6, 'дверь широкая');
        assert.ok(d.z1 > c.rect.z1 && d.z2 < c.rect.z2, 'дверь внутри стены кабинета');
        for (const s of walls) assert.ok(!segHitsRect({ x: d.x, z: d.z1 + 0.1 }, { x: d.x, z: d.z2 - 0.1 }, segRect(s, 0.02)), `проём ${i} не закрыт (${n})`);
      }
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
        assert.ok(c.door.x < d.seat.x && c.door.z1 > d.box.z2, 'дверь из коридора, рядом');
        return;
      }
      const toWall = c.side === 'w' ? 1 : -1;
      assert.ok(Math.abs(look.x - toWall) < 1e-6 && Math.abs(look.z) < 1e-6, 'лицом к стене');
      assert.ok((d.dx - d.seat.x) * toWall > 1, 'стол между сидящим и стеной');
    });
  }
});

test('путь к каждому кабинету от лифта: через дверь, мимо стекла, стен, столов и мебели', () => {
  for (const n of [1, 3, 9, 10, 16, 27, 40, 77, 100]) {
    const p = O.officePlan(n);
    const core = O.liftCore(p.W, p.D);
    const walls = [...p.glass.map((s) => segRect(s)), ...p.solid.map((s) => segRect(s, 0.13)), ...p.spines.map((s) => ({ x1: s.x - 0.15, z1: s.z1, x2: s.x + 0.15, z2: s.z2 }))];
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
      if (d.axis === 'x') assert.ok(r.some((pt, k) => k && pt.x > d.x1 && pt.x < d.x2 && pt.z > d.z && r[k - 1].z < d.z), 'через дверь');
      else assert.ok(r.some((pt, k) => k && (pt.x - d.x) * (r[k - 1].x - d.x) < 0 && pt.z > d.z1 && pt.z < d.z2), 'через дверь');
    });
  }
});

test('общие зоны остаются удобными при любом числе мест', () => {
  for (const n of ALL) {
    const p = O.officePlan(n);
    assert.ok(p.chill.x2 - p.chill.x1 >= 6.9, `чилл-зона не узкая (${n})`);
    assert.ok(area(p.chill) >= 200, `чилл-зона большая (${n})`);
    assert.ok(p.meeting.x2 - p.meeting.x1 >= 10 && p.meeting.z2 - p.meeting.z1 >= 11, 'переговорная не меньше прежней');
    assert.ok(area(p.hall) >= 150, 'зал не меньше');
    assert.ok(p.work.x2 - p.work.x1 >= 7, `перед экраном просторно (${n})`);
    // чилл-зона — у восточных окон под директором, открыта в коридор
    assert.ok(p.chill.x1 > p.eastFront && p.chill.x1 - p.corridorX < 2.2 && p.stripX - p.eastFront >= 3.5, `чилл-зона у широкого коридора (${n})`);
    assert.ok(p.chill.z1 >= p.cabinet.z2 - 1e-6, 'чилл-зона под кабинетом директора');
    for (let k = 1; k < p.spines.length; k++) {
      const gap = (p.spines[k].x - O.CAB.d) - (p.spines[k - 1].x + O.CAB.d);
      assert.ok(gap >= 3.4, 'между блоками широкий проход');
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

test('кабинет руководителя: столик и диван у окна, книжный шкаф напротив, плазма на южной стене напротив дивана', () => {
  for (const n of ALL) {
    const p = O.officePlan(n);
    const c = p.cabins[0], pl = p.plasma, d = c.door, b = p.bossRoom, desk = p.desks[0];
    const R = (cx, cz, w, dd) => ({ x1: cx - w / 2, x2: cx + w / 2, z1: cz - dd / 2, z2: cz + dd / 2 });
    const inR = (r) => inside({ x: r.x1, z: r.z1 }, c.rect) && inside({ x: r.x2, z: r.z2 }, c.rect);
    // стендов нет: показатели — слайд на плазме
    const st = b.stands.map((s) => R(s.x, s.z, s.w, s.d));
    assert.strictEqual(st.length, 0, 'стенды переехали на плазму');
    const sideT = R(b.sideTable.x, b.sideTable.z, b.sideTable.w, b.sideTable.d);
    assert.ok(inR(sideT) && sideT.z2 < desk.box.z1 - 0.5, `столик в кабинете слева от стола (${n})`);
    // диван у окна; один книжный шкаф напротив стола
    assert.ok(p.cabSofa.x - p.cabSofa.len / 2 > sideT.x2 - 0.01, 'диван после столика');
    assert.strictEqual(b.shelves.length, 1, 'один книжный шкаф');
    // угловой диван в углу у окон: вдоль северного окна и вдоль восточного, до шкафа не доходит
    const cs = p.cabSofa, sh0 = b.shelves[0];
    const sofaZ2 = cs.z - 0.45 + (cs.corner || 0.9);
    assert.ok(cs.x + cs.len / 2 < sh0.x - 0.3 || sofaZ2 < sh0.z - sh0.w / 2 - 0.3, 'диван не в шкафу');
    if (cs.corner) {
      assert.ok(cs.x + cs.len / 2 > c.rect.x2 - 0.3 && cs.x + cs.len / 2 <= c.rect.x2, 'угол дивана — в углу у окон');
      const t = cs.table;
      assert.ok(t.x + t.w / 2 < cs.x + cs.len / 2 - 0.9 - 0.2 && t.z - t.d / 2 > cs.z + 0.45 + 0.2, 'столик не упирается в диван');
    }
    for (const sh of b.shelves) assert.ok(inR(R(sh.x, sh.z, 0.4, sh.w)), 'шкаф в кабинете');
    assert.ok(b.shelves.some((sh) => Math.abs(sh.z - desk.dz) < 0.01), 'библиотека напротив стола');
    // плазма на стене, до двери, напротив дивана
    assert.ok(pl.stand && pl.z + pl.stand.d / 2 <= c.rect.z2 - 0.12 + 1e-6 && pl.z + pl.stand.d / 2 > c.rect.z2 - 0.2, 'плазма на тумбе у южной стены');
    assert.ok(pl.w >= 3.4, 'плазма большая');
    assert.ok(pl.x + pl.stand.w / 2 < c.rect.x2 - 0.3 && pl.x - pl.stand.w / 2 > b.workWall.x2, 'тумба помещается');
    assert.ok(b.linerWall.x1 <= c.rect.x1 + 0.2 && b.linerWall.x2 >= c.rect.x2 - 0.2, 'одна отделка на всю южную стену');
    assert.ok(Math.abs(pl.x - p.cabSofa.x) < 1.2, 'плазма напротив дивана');
    assert.ok(inside(pl.spot, c.rect, 0.3), 'откуда смотреть — в кабинете');
    assert.ok(b.workWall.x2 < pl.x - pl.w / 2 && b.workWall.x2 - b.workWall.x1 > 3, 'место для календаря, задач и часов');
    for (const g of b.guests) assert.ok(g.x > desk.box.x2 + 0.6, 'кресло гостя перед столом');
    assert.ok(p.solid.some((s) => s.z1 === s.z2 && Math.abs(s.z1 - c.rect.z2) < 1e-6), 'сплошная южная стена у директора');
    assert.ok(BR_logoClear(p), 'логотип не заходит на дверь');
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

test('наклейки на полу: в проходах, не в кабинетах и комнатах; номера кабинетов по проходам', () => {
  for (const n of [1, 3, 9, 16, 40, 100]) {
    const p = O.officePlan(n);
    const w = O.wayfinding(p);
    const ex = p.W / 2 - 0.4, ez = p.D / 2 - 0.4;
    for (const s of w.signs) {
      assert.ok(Math.abs(s.x) < ex - 0.5 && Math.abs(s.z) < ez - 0.5, `наклейка на этаже (${n})`);
      assert.equal(O.zoneOf(p, s.x, s.z), 'open', `наклейка в проходе: ${s.text} (${n})`);
      assert.ok(Math.abs(Math.hypot(s.dx, s.dz) - 1) < 1e-9, 'стрелка — единичный вектор');
    }
    // каждый кабинет, кроме директора, упомянут на какой-нибудь наклейке
    const named = new Set();
    for (const s of w.signs) if (/^Кабинет/.test(s.text)) { const [a, b] = [s.args[0], s.args[s.args.length - 1]]; for (let k = a; k <= b; k++) named.add(k); }
    for (const c of p.cabins.slice(1)) assert.ok(named.has(c.no), `кабинет ${c.no} есть на указателях (${n})`);
    assert.ok(w.signs.some((s) => s.text === 'Директор'));
  }
  assert.deepStrictEqual(O.cabLabel([5, 3, 4]), { text: 'Кабинеты {0}–{1}', args: [3, 5] });
  assert.deepStrictEqual(O.cabLabel([7]), { text: 'Кабинет {0}', args: [7] });
});

test('GPS: из любого кабинета и свободной зоны — по проходам, через двери, не сквозь стены', () => {
  for (const n of [3, 9, 27, 60]) {
    const p = O.officePlan(n);
    const G = O.navGraph(p);
    const walls = [...p.glass.map((s) => segRect(s, 0.02)), ...p.solid.map((s) => segRect(s, 0.1)), ...p.spines.map((s) => ({ x1: s.x - 0.12, z1: s.z1, x2: s.x + 0.12, z2: s.z2 }))];
    const meet = { x: p.meetingTable.x + 2.2, z: p.meetingTable.z };
    const starts = [...p.desks.map((d) => d.seat), { x: (p.work.x1 + p.work.x2) / 2, z: (p.work.z1 + p.work.z2) / 2 }, O.liftCore(p.W, p.D).exit];
    const goals = [meet, ...p.desks.map((d) => d.seat)];
    for (const a of starts) for (const b of goals) {
      const r = O.navRoute(p, a, b, G);
      assert.deepStrictEqual([r[0].x, r[0].z], [a.x, a.z]);
      assert.deepStrictEqual([r[r.length - 1].x, r[r.length - 1].z], [b.x, b.z]);
      for (let k = 1; k < r.length; k++) for (const w of walls) assert.ok(!segHitsRect(r[k - 1], r[k], w), `путь не сквозь стену (${n})`);
    }
  }
});

test('при любом числе мест каждый кабинет закрыт со всех сторон: стена, стекло с дверью, перегородки или окно', () => {
  const near = (a, b) => Math.abs(a - b) < 0.05;
  for (let n = 1; n <= 40; n++) {
    const p = O.officePlan(n);
    const ez = p.D / 2 - 0.4;
    for (const c of p.cabins) {
      if (c.boss || c.of) continue;
      const hs = (z) => p.glass.concat(p.solid).some((g) => near(g.z1, z) && near(g.z2, z) && Math.abs(Math.abs(g.x2 - g.x1) - Math.abs(c.rect.x2 - c.rect.x1)) < 0.1 && near(Math.min(g.x1, g.x2), c.rect.x1));
      assert.ok(hs(c.rect.z1), `северная перегородка кабинета ${c.no} (${n} мест)`);
      assert.ok(c.rect.z2 > ez - 0.2 || hs(c.rect.z2), `южная перегородка кабинета ${c.no} (${n} мест)`);
      const sp = p.spines.find((s) => near(s.x, c.wallX));
      assert.ok(sp && sp.z1 <= c.rect.z1 + 0.05 && sp.z2 >= c.rect.z2 - 0.05, `сплошная стена кабинета ${c.no} (${n} мест)`);
    }
  }
});
