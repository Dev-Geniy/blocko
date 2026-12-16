// Blocko Office: виртуальный офис проекта в бизнес-центре. Места, статусы коллег, приход и уход.
//
// Один файл на сайте (window.BlockoCityOffice) и в тестах Node (tests/city-office.test.js).
// Здесь только расчёты, без сцены, сети и базы.
//
// - каждый проект (доска) пользователя — свой этаж с названием проекта, свободных этажей нет;
//   вкладки доски — не этажи; на этаж едут на лифте или выбирают строку на табло в лобби;
// - мест в офисе: стол руководителя + места тарифа (бесплатно 2), не больше 40;
// - кто «в работе», тот приходит через ресепшен и лифт и садится за стол; закончил — уходит тем же путём.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoCityOffice = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const MIN_FLOORS = 8;
  const FREE_EDITORS = 2;
  const MAX_SEATS = 40;
  const ONLINE_WINDOW = 3.5 * 60 * 1000; // как в чате доски
  const LK_WINDOW = 5 * 60 * 1000; // кабинет отмечается раз в 4 минуты

  const THEMES = {
    // Пока одна тема; новые добавляются сюда же
    light: { name: 'Светлый', floor: 0xf4f4f5, wall: 0xffffff, accent: 0x2563eb, desk: 0xffffff, boss: 0x1e3a8a, carpet: 0xe0e7ff },
  };

  function floorsOf(board) {
    const spaces = board && Array.isArray(board.spaces) && board.spaces.length ? board.spaces : [{ id: 'default', name: 'Главная' }];
    return spaces
      .filter((sp) => sp && sp.type !== 'crm')
      .map((sp) => ({ id: String(sp.id || 'default'), name: String(sp.name || '').trim().slice(0, 60) || 'Без названия' }));
  }

  /** Офис проекта: один этаж, подписан названием проекта */
  function officeOf(board) {
    const b = board || {};
    const name = String(b.title || b.name || '').trim().slice(0, 60);
    return { id: 'office', name: name || 'Офис' };
  }

  const MAX_TOWER = 30;
  /** Этажи башни: по одному на каждый проект пользователя, в его порядке; cur — проект, где вы сейчас */
  function towerFloors(boards, curId) {
    return (Array.isArray(boards) ? boards : []).slice(0, MAX_TOWER).map((b) => {
      const data = (b && b.data) || {};
      return { id: String((b && b.id) || ''), name: officeOf(data).name, taken: true, cur: !!curId && b.id === curId };
    });
  }

  /** Порядок проектов в башне: по названию, при равных — по id, чтобы этажи не прыгали */
  function sortBoards(boards) {
    const name = (b) => officeOf((b && b.data) || {}).name;
    return [...(boards || [])].sort((a, c) => name(a).localeCompare(name(c), 'ru') || String(a.id).localeCompare(String(c.id)));
  }

  function facade(floors) {
    const n = Math.max(MIN_FLOORS, floors.length);
    return Array.from({ length: n }, (_, i) => (floors[i] ? { name: floors[i].name, taken: true } : { name: null, taken: false }));
  }

  function seatsFor(billing) {
    const raw = billing && typeof billing.editorsLimit === 'number' ? billing.editorsLimit : NaN;
    const editors = Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : FREE_EDITORS;
    return Math.max(1, Math.min(MAX_SEATS, 1 + editors));
  }

  /**
   * Стеклянный бизнес-центр: размеры в метрах сцены.
   * Уровень 0 — улица и лобби с ресепшеном, уровень 1 — второй этаж (первая вкладка доски) и так далее.
   */
  const TOWER = { W: 44, D: 36, H1: 6.9, FH: 5.4, SLAB: 0.3 }; // высокое стекло: лобби 6,9 м, этаж 5,4 м; этаж в 1,65 раза больше прежнего 32×30
  const DESK = { w: 2.6, bossW: 3.4, d: 1.2, seat: 1.3 };

  /** Высота пола уровня (0 — земля) */
  function levelY(level) {
    const l = Math.max(0, level | 0);
    return l === 0 ? 0 : TOWER.H1 + (l - 1) * TOWER.FH + TOWER.SLAB;
  }
  const floorLabel = (i) => `Этаж ${i + 2}`;

  /** Шахта лифта в дальнем левом углу, одна на все этажи; двери смотрят на восток (+x) */
  function liftCore(W = TOWER.W, D = TOWER.D) {
    const x1 = -W / 2 + 0.4, z1 = -D / 2 + 0.4;
    const x2 = x1 + 3.6, z2 = z1 + 3.6;
    return { x1, z1, x2, z2, cx: (x1 + x2) / 2, cz: (z1 + z2) / 2, exit: { x: x2 + 2.4, z: (z1 + z2) / 2 } };
  }

  /**
   * Где сидят на диване длиной len, поставленном в (x, z) с поворотом rot: точки подушек и куда смотрит сидящий.
   * Диван (city-furniture.js) спинкой к −z: сидящий смотрит на +z, подушки — на 0,1 м вперёд от центра.
   */
  function sofaSpots(x, z, rot, len) {
    const n = Math.max(1, Math.round((len - 0.48) / 0.7));
    const sw = (len - 0.48) / n;
    const c = Math.cos(rot), s = Math.sin(rot);
    const out = [];
    for (let i = 0; i < n; i++) {
      const lx = len > 1.2 ? -len / 2 + 0.24 + sw * (i + 0.5) : 0, lz = 0.1;
      out.push({ x: x + lx * c + lz * s, z: z - lx * s + lz * c, rot });
    }
    return out;
  }

  /**
   * Этап 8: у каждого свой стеклянный кабинет. Кабинеты стоят вдоль сплошной стены:
   * сначала с одной стороны (к экрану и проходу), потом с другой — у восточных окон.
   * Кабинет руководителя — угловой: окна на две стороны (восток и дальний фасад), дверь — в свою приёмную.
   * Не хватает места — этаж растёт: сначала вглубь, потом появляется вторая стена.
   * Размеры в метрах: w — вдоль стены, d — от стены до стекла с дверью; bossW — руководитель вдоль стены,
   * hall — проход у восточных окон перед кабинетами, chillD — глубина чилл-зоны от окон.
   */
  const CAB = { w: 6.0, d: 6.0, bossW: 7.0, hall: 2.0, bossD: 8.0, door: 1.7, front: 3.4, between: 3.6, strip: 10.1, chillD: 18.0 };
  const GROW = [
    { W: 44, D: 36, spines: 1 }, { W: 44, D: 42, spines: 1 }, { W: 44, D: 48, spines: 1 }, { W: 44, D: 54, spines: 1 },
    { W: 56, D: 48, spines: 2 }, { W: 56, D: 56, spines: 2 }, { W: 56, D: 64, spines: 2 }, { W: 56, D: 64, spines: 2, cw: 5.4 },
  ];

  /**
   * Стены с кабинетами: x стены и откуда докуда идут кабинеты (от дальнего фасада до прохода у окон).
   * У последней (восточной) стены первые 7 м — угловой кабинет руководителя и его приёмная, ряды начинаются за ними.
   */
  function spinesOf(size) {
    const ex = size.W / 2 - 0.4, ez = size.D / 2 - 0.4;
    const out = [];
    let east = ex - CAB.hall;
    for (let k = size.spines - 1; k >= 0; k--) {
      const x = east - CAB.d;
      out.unshift({ x, z1: k === size.spines - 1 ? -ez + CAB.bossW : -ez, z2: ez - CAB.front });
      east = x - CAB.d - CAB.between;
    }
    return out;
  }

  /** Места под кабинеты в порядке заполнения: руководитель в углу, потом стена за стеной, сначала западная сторона */
  function officeSlots(size) {
    const cw = size.cw || CAB.w;
    const ez = size.D / 2 - 0.4;
    const sps = spinesOf(size);
    const out = [{ spine: sps.length - 1, side: 'e', z1: -ez, z2: -ez + CAB.bossW, boss: true }];
    sps.forEach((sp, k) => {
      for (const side of ['w', 'e']) {
        for (let z = sp.z1; z + cw <= sp.z2 + 1e-9; z += cw) out.push({ spine: k, side, z1: z, z2: z + cw, boss: false });
      }
    });
    return out;
  }

  /** Размер этажа (и всего здания) под число мест: самый маленький, где хватает кабинетов */
  function officeSize(seats) {
    const n = Math.max(1, Math.min(MAX_SEATS, seats | 0));
    return GROW.find((s) => officeSlots(s).length >= n) || GROW[GROW.length - 1];
  }

  /**
   * План этажа офиса (метры от центра здания; −z — дальняя стена с экраном, +z — окна над входом).
   *  - у лифта (дальний левый угол) — прихожая и стена команды с фотографиями;
   *  - слева вдоль окон — стеклянные переговорная и зал презентаций, двери в проход;
   *  - по центру у экрана — открытая зона, за ней поперечный проход, у окон — чилл-зона с кухней (рядом с проходом от лифта);
   *  - справа — сплошная стена со стеклянными кабинетами; в дальнем правом углу — кабинет руководителя с окнами на две стороны.
   * Сиденья (кресла, стулья, диваны) — не препятствия: через них можно пройти, на любое можно сесть.
   */
  function officePlan(seats) {
    const n = Math.max(1, Math.min(MAX_SEATS, seats | 0));
    const size = officeSize(n);
    const { W, D } = size;
    const ex = W / 2 - 0.4, ez = D / 2 - 0.4; // внутренняя сторона фасада
    const roomsX = -ex + CAB.strip;
    const teamZ = -ez + 8.3, splitZ = teamZ + 11.6;
    const meeting = { x1: -ex, z1: teamZ, x2: roomsX, z2: splitZ };
    const hall = { x1: -ex, z1: splitZ, x2: roomsX, z2: ez };
    const spines = spinesOf(size);
    const lastSp = spines[spines.length - 1];
    const firstSp = spines[0];
    const bossZ = -ez + CAB.bossW; // северная граница углового кабинета

    // кабинеты: столько, сколько мест
    const slots = officeSlots(size).slice(0, n);
    const glass = [];
    const walls = spines.map((sp) => ({ x: sp.x, z1: sp.z1, z2: sp.z2 })); // сплошные стены
    const vseg = (x, za, zb) => ({ x1: x, z1: za, x2: x, z2: zb });
    const cabins = slots.map((s, i) => {
      const sp = spines[s.spine];
      if (s.boss) {
        // угол здания: от стены до восточных окон, от дальних окон до кабинетов ряда.
        // Своя короткая сплошная стена со столом, дверь в той же стене — в приёмную
        const rect = { x1: sp.x, z1: s.z1, x2: ex, z2: s.z2 };
        const door = { x: sp.x, z1: s.z2 - 0.3 - CAB.door, z2: s.z2 - 0.3 };
        walls.push({ x: sp.x, z1: s.z1, z2: door.z1 });
        glass.push(vseg(sp.x, door.z2, s.z2));
        const wall = { z1: s.z1, z2: door.z1 };
        return { i, boss: true, spine: s.spine, side: 'e', rect, door, wallX: sp.x, dir: 1, out: -1, wall, cz: (wall.z1 + wall.z2) / 2 };
      }
      const dir = s.side === 'w' ? -1 : 1; // от стены к стеклу
      const front = sp.x + dir * CAB.d;
      const rect = { x1: Math.min(sp.x, front), z1: s.z1, x2: Math.max(sp.x, front), z2: s.z2 };
      const door = { x: front, z1: s.z2 - 0.5 - CAB.door, z2: s.z2 - 0.5 };
      // сплошная стена — спина кабинета, спереди стекло с раздвижной дверью
      glass.push(vseg(front, s.z1, door.z1), vseg(front, door.z2, s.z2));
      return { i, boss: false, spine: s.spine, side: s.side, rect, door, wallX: sp.x, dir, out: dir, wall: { z1: s.z1, z2: s.z2 }, cz: (s.z1 + s.z2) / 2 };
    });
    // стеклянные перегородки между кабинетами одного ряда и в начале ряда (у дальнего фасада — своё стекло здания)
    const overlapX = (a, b) => a.x1 < b.x2 - 1e-6 && b.x1 < a.x2 - 1e-6;
    for (const c of cabins) {
      const row = cabins.filter((o) => o.spine === c.spine && o.side === c.side);
      const next = row.find((o) => Math.abs(o.rect.z1 - c.rect.z2) < 1e-6);
      const depth = Math.max(c.rect.x2 - c.rect.x1, next ? next.rect.x2 - next.rect.x1 : 0);
      glass.push({ x1: c.wallX, z1: c.rect.z2, x2: c.wallX + c.dir * depth, z2: c.rect.z2 });
      const below = cabins.some((o) => o !== c && Math.abs(o.rect.z2 - c.rect.z1) < 1e-6 && overlapX(o.rect, c.rect));
      if (c.rect.z1 > -ez + 1e-6 && !below) glass.push({ x1: c.wallX, z1: c.rect.z1, x2: c.wallX + c.dir * (c.rect.x2 - c.rect.x1), z2: c.rect.z1 });
    }

    // столы: у стены, человек сидит лицом к стене (на ней календарь, задачи, листочки, часы, картина)
    const desks = cabins.map((c) => {
      const w = c.boss ? DESK.bossW : DESK.w;
      const dx = c.wallX + c.dir * 1.4, dz = c.cz;
      const face = c.dir < 0 ? Math.PI / 2 : -Math.PI / 2; // куда смотрит сидящий (как rotation.y человека)
      const seat = { x: dx + c.dir * DESK.seat, z: dz };
      const box = { x1: dx - 0.55, z1: dz - w / 2, x2: dx + 0.55, z2: dz + w / 2 };
      return { dx, dz, rot: face - Math.PI, face, seat, box, w, boss: !!c.boss, cab: c.i };
    });

    // открытая зона перед большим экраном, поперечный проход, чилл-зона у окон — всё рядом с проходом от лифта
    const westFront = firstSp.x - CAB.d;
    const crossZ = ez - CAB.chillD - 0.6;
    const work = { x1: roomsX + 2.0, z1: -D / 2 + 3.5, x2: westFront - 0.3, z2: crossZ };
    const chill = { x1: roomsX + 2.0, z1: crossZ + 0.6, x2: westFront - 2.0, z2: ez };
    const lobby = { x1: lastSp.x - CAB.d, z1: -ez, x2: lastSp.x, z2: bossZ }; // приёмная перед кабинетом руководителя
    const cabinet = cabins[0].rect;

    // двери: проёмы в стекле со стороны прохода
    const doors = {
      meeting: { x: roomsX, z1: teamZ + 8.2, z2: teamZ + 10.0 },
      hall: { x: roomsX, z1: splitZ + 1.7, z2: splitZ + 3.5 },
      cabinet: cabins[0].door,
      cabins: cabins.map((c) => c.door),
    };
    glass.push(
      vseg(roomsX, teamZ, doors.meeting.z1), vseg(roomsX, doors.meeting.z2, doors.hall.z1), vseg(roomsX, doors.hall.z2, ez),
      { x1: -ex, z1: splitZ, x2: roomsX, z2: splitZ },
    );

    const chairs = [];
    const seat = (zone, x, z, rot, kind, extra) => chairs.push({ x, z, rot, zone, kind, ...(extra || {}) });
    const tables = [];
    // переговорная: длинный стол, по 4 кресла с каждой стороны, экран на стене команды
    const mt = { x: (meeting.x1 + meeting.x2) / 2, z: teamZ + 5.8, w: 2.0, d: 5.6 };
    tables.push(mt);
    for (const dz of [3.7, 5.1, 6.5, 7.9]) {
      seat('meeting', mt.x - 1.45, teamZ + dz, Math.PI / 2, 'office');
      seat('meeting', mt.x + 1.45, teamZ + dz, -Math.PI / 2, 'office');
    }
    // зал презентаций: три ряда мягких кресел лицом к экрану у окон
    const hallScreen = { x: (hall.x1 + hall.x2) / 2, z: ez - 0.4, w: 7 };
    for (const dz of [10.6, 8.4, 6.2]) for (const dx of [1.6, 3.3, 5.0, 6.7, 8.4]) seat('hall', -ex + dx, ez - dz, 0, 'armchair');
    // кабинет руководителя: диван у восточного окна лицом в кабинет, столик, ковёр, торшер, шкаф, растение в углу
    const cb = cabinet;
    const sofaZ = cb.z1 + 3.2;
    const cabSofa = {
      x: cb.x2 - 0.6, z: sofaZ, rot: -Math.PI / 2, len: 2.2,
      table: { x: cb.x2 - 1.9, z: sofaZ, w: 0.6, d: 1.2 }, rug: { x: cb.x2 - 1.9, z: sofaZ, w: 2.2, d: 3.4 },
      lamp: { x: cb.x2 - 0.6, z: sofaZ + 1.7 }, plant: { x: cb.x2 - 0.6, z: cb.z1 + 0.6 }, shelf: { x: cb.x2 - 2.6, z: cb.z2 - 0.3, rot: Math.PI },
    };
    for (const p of sofaSpots(cabSofa.x, cabSofa.z, cabSofa.rot, cabSofa.len)) seat('cabinet', p.x, p.z, p.rot, 'sofa', { cab: 0 });
    tables.push({ x: cabSofa.table.x, z: cabSofa.table.z, w: cabSofa.table.w, d: cabSofa.table.d });
    // чилл-зона у окон, сразу за проходом от лифта: кухня вдоль окон, обеденный стол, игровые столики,
    // два уголка с диваном и креслами. Между ней и кабинетами — проход 2 м вдоль стеклянных дверей
    const sofas = [], armchairs = [];
    for (const dz of [12.6, 5.6]) {
      const z = ez - dz;
      sofas.push({ x: chill.x2 - 1.4, z, rot: -Math.PI / 2, len: 2.6 });
      armchairs.push({ x: chill.x2 - 4.8, z: z - 1.3, rot: Math.PI / 2 }, { x: chill.x2 - 4.8, z: z + 1.3, rot: Math.PI / 2 });
      tables.push({ x: chill.x2 - 3.1, z, w: 0.6, d: 1.2 });
    }
    for (const s of sofas) for (const p of sofaSpots(s.x, s.z, s.rot, s.len)) seat('chill', p.x, p.z, p.rot, 'sofa');
    for (const a of armchairs) for (const p of sofaSpots(a.x, a.z, a.rot, 1.0)) seat('chill', p.x, p.z, p.rot, 'armchair');
    const dining = { x: chill.x1 + 3.2, z: ez - 3.8, w: 1.6, d: 0.9 };
    tables.push(dining);
    for (const dx of [-0.4, 0.4]) { seat('chill', dining.x + dx, dining.z - 0.75, 0, 'chair'); seat('chill', dining.x + dx, dining.z + 0.75, Math.PI, 'chair'); }
    const kitchen = { x: chill.x1 + 3.2, z: ez - 0.35, x1: chill.x1 + 0.3 };
    // игровые столики между уголками и обеденным столом: два пуфа друг напротив друга (сторона 0 — дальше от окон)
    const games = [];
    for (let k = 0; k < 3; k++) {
      const gx = chill.x1 + 1.6 + k * 2.0;
      const t = { x: gx, z: ez - 8.6, w: 0.7, d: 0.7, game: true, seats: [] };
      tables.push(t);
      [[-0.8, 0], [0.8, Math.PI]].forEach(([dz, rot], side) => {
        t.seats.push(chairs.length);
        chairs.push({ x: gx, z: t.z + dz, rot, zone: 'chill', kind: 'pouf', game: games.length, side });
      });
      games.push(t);
    }

    return {
      W, D, size, desks, cabins, spines, walls, meeting, hall, cabinet, lobby, chill, work, doors, glass, chairs, tables,
      sofas, armchairs, cabSofa, dining, kitchen, games, hallScreen, meetingTable: mt,
      cols: 1, rows: cabins.length,
      teamWall: { x1: -ex, x2: roomsX, z: teamZ },
      backWall: { x1: roomsX, x2: westFront, z: -D / 2 + 0.5 },
      screenX: (roomsX + 1.6 + westFront) / 2, aisleX: roomsX + 1.6,
      laneX: westFront - 1.2, crossZ, passZ: ez - 2.0,
    };
  }

  /**
   * Путь от лифта на этаже к столу в кабинете i (координаты от центра здания):
   * по проходу у стеклянных комнат, по поперечному проходу мимо чилл-зоны, вдоль стеклянных дверей
   * (в дальние ряды — через проход у окон), через дверь к столу. Руководитель при одной стене идёт
   * прямо через открытую зону в свою приёмную.
   */
  function cabinRoute(plan, i) {
    const c = plan.cabins[i], d = c.door, seat = plan.desks[i].seat;
    const core = liftCore(plan.W, plan.D);
    const dz = (d.z1 + d.z2) / 2;
    const out = d.x + c.out * 1.2, inn = d.x - c.out * 0.9;
    const pts = [core.exit, { x: plan.aisleX, z: core.exit.z }];
    const near = plan.crossZ - 1.5; // ниже — прямо через открытую зону перед экраном
    if (c.boss && plan.spines.length === 1) pts.push({ x: plan.aisleX, z: dz });
    else if (c.spine === 0 && c.side === 'w' && dz < near) pts.push({ x: plan.aisleX, z: dz });
    else {
      pts.push({ x: plan.aisleX, z: plan.crossZ }, { x: plan.laneX, z: plan.crossZ });
      if (!(c.spine === 0 && c.side === 'w')) {
        pts.push({ x: plan.laneX, z: plan.passZ });
        if (c.boss) {
          // приёмная выходит в проход между двумя последними стенами
          const k = plan.spines.length - 1;
          const xb = (plan.spines[k - 1].x + plan.spines[k].x) / 2;
          pts.push({ x: xb, z: plan.passZ }, { x: xb, z: dz });
        } else pts.push({ x: out, z: plan.passZ });
      }
    }
    pts.push({ x: out, z: dz }, { x: inn, z: dz }, { x: seat.x, z: dz }, { x: seat.x, z: seat.z });
    // без повторов подряд
    return pts.filter((p, k) => k === 0 || Math.hypot(p.x - pts[k - 1].x, p.z - pts[k - 1].z) > 1e-9);
  }

  /**
   * Кто в каком кабинете: руководитель — в кабинете 0, дальше редакторы, потом зрители, по имени.
   * Кабинетов столько, сколько мест; кому не хватило — кабинета нет (сидит в чилл-зоне).
   */
  function assignCabins({ members, users, owner, seats }) {
    const u = users || {};
    const out = new Map();
    const n = Math.max(1, Math.min(MAX_SEATS, seats | 0));
    const ids = Array.from(new Set((members || []).filter(Boolean)));
    if (owner && ids.includes(owner)) out.set(owner, 0);
    const rank = (id) => ((u[id] || {}).role === 'viewer' ? 1 : 0);
    const name = (id) => String((u[id] || {}).name || '');
    const rest = ids.filter((id) => id !== owner)
      .sort((a, b) => rank(a) - rank(b) || name(a).localeCompare(name(b), 'ru') || String(a).localeCompare(String(b)));
    rest.slice(0, n - 1).forEach((id, k) => out.set(id, k + 1));
    return out;
  }



  /** Какие кресла заняты: рядом с креслом кто-то сидит (pts — точки сидящих) */
  function chairsTaken(chairs, pts) {
    const out = new Set();
    chairs.forEach((c, i) => { if ((pts || []).some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 0.45)) out.add(i); });
    return out;
  }

  /**
   * Куда сесть: на выбранное кресло, а если занято — на ближайшее свободное в той же комнате, потом на любое ближайшее.
   * В кабинете садится только его хозяин: cab — номер своего кабинета (cabinet: true — руководитель, кабинет 0). Нет мест — −1.
   */
  function pickChair(chairs, want, taken, { cabinet = false, cab = cabinet ? 0 : -1 } = {}) {
    const w = chairs[want];
    const mineCab = (c) => c.zone !== 'cabinet' || (c.cab || 0) === cab;
    if (!w || !mineCab(w)) return -1; // в чужом кабинете не садятся
    const ok = (k) => !taken.has(k) && mineCab(chairs[k]);
    if (ok(want)) return want;
    for (const same of [true, false]) {
      let best = -1, bd = Infinity;
      chairs.forEach((c, k) => {
        if (!ok(k) || (same && c.zone !== w.zone)) return;
        const d = Math.hypot(c.x - w.x, c.z - w.z);
        if (d < bd) { bd = d; best = k; }
      });
      if (best >= 0) return best;
    }
    return -1;
  }

  function personStatus({ live, presence, now }) {
    const p = presence || {};
    const last = Number(p.lastActive) || 0;
    const lk = Number(p.lkAt) || 0;
    if (live) return { st: 'city' };
    if (now - lk < LK_WINDOW && lk >= last) return { st: 'lk' };
    if (now - last < ONLINE_WINDOW) return { st: 'desk', space: String(p.space || 'default'), card: String(p.cardTitle || '').slice(0, 120) };
    return { st: 'away' }; // не в работе: в офисе его нет
  }

  /** Приход или уход по смене статуса: «за доской» — в офисе, остальное (кроме «в офисе сейчас») — нет */
  function commuteOf(prev, cur) {
    if (!prev || prev === cur || prev === 'city' || cur === 'city') return null;
    if (cur === 'desk') return 'arrive';
    if (prev === 'desk') return 'leave';
    return null;
  }

  /**
   * Путь коллеги в офис: вход → ресепшен → (холл) → лифт в лобби → лифт на этаже → проход у окна → стол.
   * g — точки в координатах сцены: door, front (необязательно: перед стойкой), reception,
   * hall (необязательно: точка или список точек лобби до лифта), lobbyLift, officeLift, aisleX, seat;
   * route (необязательно) — путь по этажу от лифта к своему кабинету (cabinRoute), тогда aisleX не нужен.
   * Уход — тот же путь обратно.
   */
  function commutePath(g, kind) {
    const p = (pt, l) => ({ x: pt.x, z: pt.z, l });
    const pts = [p(g.door, 0)];
    if (g.front) pts.push(p(g.front, 0));
    pts.push(p(g.reception, 0));
    for (const h of [].concat(g.hall || [])) pts.push(p(h, 0));
    const lv = g.level > 0 ? g.level | 0 : 1; // этаж офиса этого проекта
    pts.push(p(g.lobbyLift, 0), p(g.officeLift, lv));
    if (g.route && g.route.length) for (const r of g.route) pts.push(p(r, lv));
    else pts.push({ x: g.aisleX, z: g.officeLift.z, l: lv }, { x: g.aisleX, z: g.seat.z, l: lv }, p(g.seat, lv));
    return kind === 'leave' ? pts.reverse() : pts;
  }

  const LIFT_M = 6; // поездка в лифте — как 6 метров пешком, человека в это время не видно
  const segLen = (a, b) => (a.l !== b.l ? LIFT_M : Math.hypot(b.x - a.x, b.z - a.z));
  function pathLength(pts) {
    let len = 0;
    for (let i = 0; i < pts.length - 1; i++) len += segLen(pts[i], pts[i + 1]);
    return len;
  }

  /** Где человек, прошедший dist метров по пути pts: координаты, этаж, куда смотрит, в лифте ли, дошёл ли */
  function pathAt(pts, dist) {
    let d = Math.max(0, dist);
    let ang = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const l = segLen(a, b);
      if (a.l === b.l && l > 1e-9) ang = Math.atan2(b.x - a.x, b.z - a.z);
      if (d < l) {
        if (a.l !== b.l) return { x: b.x, z: b.z, l: b.l, ang, lift: true, done: false };
        const k = d / l;
        return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, l: a.l, ang, lift: false, done: false };
      }
      d -= l;
    }
    const e = pts[pts.length - 1] || { x: 0, z: 0, l: 0 };
    return { x: e.x, z: e.z, l: e.l, ang, lift: false, done: true };
  }

  /** uid → номер стола (по алфавиту uid, мимо занятых); мест не хватило — −1, человек стоит */
  function assignDesks(uids, seats, taken, boss) {
    const out = new Map();
    let i = 0;
    // стол руководителя (0) — только для него: если он в работе, садится туда, остальные — за другие столы
    if (boss) {
      i = 1;
      if (uids.includes(boss) && !taken.has(0) && seats > 0) out.set(boss, 0);
    }
    for (const uid of [...uids].sort()) {
      if (out.has(uid)) continue;
      while (i < seats && taken.has(i)) i++;
      out.set(uid, i < seats ? i++ : -1);
    }
    return out;
  }

  /**
   * Подсказка у места (лифт, ресепшен, стол): Esc прячет её у этого места, Esc ещё раз возвращает.
   * hidden — место, где спрятали; near — место, у которого герой сейчас ('' — ни у какого).
   */
  const toggleHidden = (hidden, near) => (!near ? '' : (hidden === near ? '' : near));
  /** Отошёл к другому месту или ни к какому — скрытие забывается */
  const keepHidden = (hidden, near) => (hidden && hidden === near ? hidden : '');
  const placeShown = (hidden, near) => !!near && hidden !== near;

  return {
    toggleHidden, keepHidden, placeShown,
    MIN_FLOORS, FREE_EDITORS, MAX_SEATS, ONLINE_WINDOW, LK_WINDOW, LIFT_M, THEMES, TOWER, DESK,
    floorsOf, officeOf, facade, towerFloors, sortBoards, MAX_TOWER, seatsFor, levelY, floorLabel, liftCore, officePlan, sofaSpots, chairsTaken, pickChair, personStatus, assignDesks,
    CAB, GROW, officeSize, officeSlots, cabinRoute, assignCabins,
    commuteOf, commutePath, pathLength, pathAt,
  };
});
