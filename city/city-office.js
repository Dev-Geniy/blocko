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
   * Этап 8: у каждого свой стеклянный кабинет. Кабинеты стоят вдоль сплошной стены с обеих сторон.
   * Восточный ряд последней стены смотрит стеклом на коридор у окон; в углу этого коридора —
   * кабинет руководителя с окнами на две стены (север и восток), дверь в него — из коридора.
   * Не хватает места — этаж растёт: сначала вглубь, потом появляется вторая стена.
   * Размеры в метрах: w — вдоль стены, d — от стены до стекла с дверью.
   */
  const CAB = { w: 6.0, d: 6.0, bossW: 9.2, door: 1.7, front: 3.4, between: 3.6, corridor: 2.4, strip: 10.1, walk: 1.8 };
  // кабинет руководителя: стол от сплошной стены (x) и от северного окна (z)
  const BOSS = { deskX: 2.4, deskZ: 4.9 };
  const c0x = (c) => c.wallX + 0.135; // лицо сплошной стены внутри углового кабинета
  const GROW = [
    { W: 44, D: 36, spines: 1 }, { W: 44, D: 42, spines: 1 }, { W: 44, D: 48, spines: 1 }, { W: 44, D: 54, spines: 1 },
    { W: 56, D: 48, spines: 2 }, { W: 56, D: 56, spines: 2 }, { W: 56, D: 64, spines: 2 }, { W: 56, D: 64, spines: 2, cw: 5.6 },
  ];

  /** Стены с кабинетами: x стены и откуда докуда она идёт (от дальней стены до прохода у окон) */
  function spinesOf(size) {
    const ex = size.W / 2 - 0.4, ez = size.D / 2 - 0.4;
    const out = [];
    let east = ex - CAB.corridor; // восточная сторона последней стены смотрит на коридор у окон
    for (let k = size.spines - 1; k >= 0; k--) {
      out.unshift({ x: east - CAB.d, z1: -ez, z2: ez - CAB.front });
      east = east - 2 * CAB.d - CAB.between;
    }
    return out;
  }

  /**
   * Места под кабинеты в порядке заполнения: первый — угловой кабинет руководителя,
   * потом ряд к открытой зоне, потом ряд у окон, потом внутренние ряды между стенами.
   */
  function officeSlots(size) {
    const cw = size.cw || CAB.w;
    const sp = spinesOf(size);
    const last = sp.length - 1;
    const row = (k, side, from) => {
      const out = [];
      for (let z = from; z + cw <= sp[k].z2 + 1e-9; z += cw) out.push({ spine: k, side, z1: z, z2: z + cw, boss: false });
      return out;
    };
    const out = [{ spine: last, side: 'e', z1: sp[last].z1, z2: sp[last].z1 + CAB.bossW, boss: true }];
    out.push(...row(0, 'w', sp[0].z1));
    out.push(...row(last, 'e', sp[last].z1 + CAB.bossW));
    for (let k = 0; k < sp.length; k++) {
      if (k > 0) out.push(...row(k, 'w', sp[k].z1));
      if (k < last) out.push(...row(k, 'e', sp[k].z1));
    }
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
   *  - по центру у дальней стены — большой экран и кресла перед ним;
   *  - по центру ближе к окнам над входом — чилл-зона с кухней и игровыми столиками, прямо у главных проходов;
   *  - справа — сплошная стена со стеклянными кабинетами с двух сторон, за ней коридор у окон
   *    и угловой кабинет руководителя.
   * Проходы: от лифта вдоль дальней стены к кабинетам, вдоль кабинетов вниз к окнам над входом,
   * вдоль этих окон — к коридору у восточных окон. Чилл-зона — на углу этих проходов.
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
    const core = liftCore(W, D);

    // кабинеты: столько, сколько мест
    const slots = officeSlots(size).slice(0, n);
    const glass = [], solid = [];
    const vseg = (x, za, zb) => ({ x1: x, z1: za, x2: x, z2: zb });
    const hseg = (z, xa, xb) => ({ x1: xa, z1: z, x2: xb, z2: z });
    const cabins = slots.map((s, i) => {
      const sp = spines[s.spine];
      const dir = s.side === 'w' ? -1 : 1; // от стены к стеклу
      if (s.boss) {
        // угловой: от стены до самого фасада, окна с севера и востока; дверь — в торце коридора у окон
        const front = sp.x + CAB.d;
        const rect = { x1: sp.x, z1: s.z1, x2: ex, z2: s.z2 };
        const door = { axis: 'x', z: s.z2, x1: front + (ex - front - CAB.door) / 2, x2: front + (ex - front + CAB.door) / 2 };
        door.x = (door.x1 + door.x2) / 2; door.z1 = door.z2 = s.z2; // для старых расчётов: середина двери
        // южная стена до двери — сплошная: на ней рабочие вещи руководителя; за дверью — стекло
        glass.push(hseg(s.z2, door.x2, ex));
        solid.push(hseg(s.z2, sp.x, door.x1));
        return { i, boss: true, spine: s.spine, side: s.side, rect, door, wallX: sp.x, dir, cz: (s.z1 + s.z2) / 2, corner: true };
      }
      const front = sp.x + dir * CAB.d;
      const rect = { x1: Math.min(sp.x, front), z1: s.z1, x2: Math.max(sp.x, front), z2: s.z2 };
      const door = { x: front, z1: s.z2 - 0.5 - CAB.door, z2: s.z2 - 0.5 };
      // сплошная стена — спина кабинета, спереди стекло с раздвижной дверью
      glass.push(vseg(front, s.z1, door.z1), vseg(front, door.z2, s.z2));
      return { i, boss: false, spine: s.spine, side: s.side, rect, door, wallX: sp.x, dir, cz: (s.z1 + s.z2) / 2 };
    });
    // стеклянные перегородки между кабинетами одного ряда (у дальнего фасада — своё стекло здания)
    for (const c of cabins) {
      if (c.boss) continue;
      glass.push({ x1: c.wallX, z1: c.rect.z2, x2: c.wallX + c.dir * CAB.d, z2: c.rect.z2 });
    }

    // столы: у стены, человек сидит лицом к стене (на ней календарь, задачи, листочки, часы, картина)
    // руководитель — наоборот: спиной к стене, лицом к комнате и двери, перед столом кресла для посетителей
    const desks = cabins.map((c) => {
      const w = c.boss ? DESK.bossW : DESK.w;
      const dx = c.wallX + c.dir * (c.boss ? BOSS.deskX : 1.4), dz = c.boss ? c.rect.z1 + BOSS.deskZ : c.cz;
      const face = c.boss ? Math.PI / 2 : c.dir < 0 ? Math.PI / 2 : -Math.PI / 2; // куда смотрит сидящий (как rotation.y человека)
      const seat = { x: dx + (c.boss ? -1 : c.dir) * DESK.seat, z: dz };
      const box = { x1: dx - 0.55, z1: dz - w / 2, x2: dx + 0.55, z2: dz + w / 2 };
      return { dx, dz, rot: face - Math.PI, face, seat, box, w, boss: !!c.boss, cab: c.i };
    });

    // проходы
    const westFront = firstSp.x - CAB.d; // стекло западного ряда кабинетов
    const walkX = westFront - CAB.walk / 2; // проход вдоль западного ряда
    const passZ = ez - 1.6; // проход вдоль окон над входом
    const northZ = core.exit.z; // проход вдоль дальней стены от лифта
    const corridorX = (lastSp.x + CAB.d + ex) / 2; // коридор у восточных окон
    // центр: у дальней стены — экран и кресла, ближе к окнам — чилл-зона
    const cx1 = roomsX + 2.4, cx2 = westFront - CAB.walk;
    const chillZ2 = ez - 3.2;
    // узкий центр (две стены с кабинетами) — чилл-зона глубже, чтобы места было не меньше 210 м²
    const chillZ1 = Math.max(-ez + 14, chillZ2 - Math.max(15, 210 / (cx2 - cx1)));
    const chill = { x1: cx1, z1: chillZ1, x2: cx2, z2: chillZ2 };
    const work = { x1: roomsX + 2.0, z1: -D / 2 + 3.5, x2: westFront - 0.3, z2: chillZ1 - 0.8 };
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
    // растёт вместе с командой: 2 кресла с каждой стороны на маленькую команду, до 4 на большую
    const perSide = n <= 3 ? 2 : n <= 6 ? 3 : 4;
    const mt = { x: (meeting.x1 + meeting.x2) / 2, z: teamZ + 5.8, w: 2.0, d: 1.4 * perSide };
    tables.push(mt);
    for (const dz of [3.7, 5.1, 6.5, 7.9].slice(2 - Math.floor(perSide / 2), 2 - Math.floor(perSide / 2) + perSide)) {
      seat('meeting', mt.x - 1.45, teamZ + dz, Math.PI / 2, 'office');
      seat('meeting', mt.x + 1.45, teamZ + dz, -Math.PI / 2, 'office');
    }
    // зал презентаций: три ряда мягких кресел лицом к экрану у окон
    const hallScreen = { x: (hall.x1 + hall.x2) / 2, z: ez - 0.4, w: 7 };
    // ряды по 5 кресел — по числу мест в команде (ряд на каждые 5), четвёртый — если зал глубокий
    const hallRows = [6.2, 8.4, 10.6, 12.8].filter((dz) => dz <= ez - splitZ - 1.6).slice(0, Math.max(1, Math.ceil(n / 5)));
    for (const dz of hallRows) for (const dx of [1.6, 3.3, 5.0, 6.7, 8.4]) seat('hall', -ex + dx, ez - dz, 0, 'armchair');
    // кабинет руководителя (угловой, 8,4 × 9,2 м), руководитель сидит лицом к комнате и двери:
    //  - за спиной — большой логотип с названием проекта;
    //  - по левую руку (у северного окна) — три стенда аналитики на ножках, дальше приставной столик и диван для приёма;
    //  - напротив (у восточного окна) — библиотека из трёх книжных шкафов;
    //  - по правую руку (южная стена до двери, сплошная) — плазма напротив дивана, ближе к столу — календарь, задачи,
    //    листочки и часы руководителя;
    //  - перед столом — два кресла для посетителей.
    // Сесть на диван и в кресла гостей может любой (guest), за стол — только руководитель.
    const cb = cabinet;
    const bd = desks[0];
    const guests = [];
    for (const dz of [-0.75, 0.75]) { guests.push({ x: bd.dx + 1.6, z: bd.dz + dz, rot: -Math.PI / 2 }); seat('cabinet', bd.dx + 1.6, bd.dz + dz, -Math.PI / 2, 'armchair', { cab: 0, guest: true, part: 'desk' }); }
    // стенды: лицом в комнату (на юг), первый — у стола
    const stands = [0.95, 2.3, 3.65].map((dx) => ({ x: cb.x1 + dx, z: cb.z1 + 1.3, w: 1.2, h: 0.8, y: 1.35, d: 0.4, rot: 0 }));
    const sideTable = { x: cb.x1 + 4.55, z: cb.z1 + 0.75, w: 0.5, d: 0.5 };
    tables.push(sideTable);
    const cabSofa = { x: cb.x1 + 5.95, z: cb.z1 + 0.75, rot: 0, len: 2.2 };
    for (const p of sofaSpots(cabSofa.x, cabSofa.z, cabSofa.rot, cabSofa.len)) seat('cabinet', p.x, p.z, p.rot, 'sofa', { cab: 0, guest: true });
    tables.push({ x: cabSofa.x, z: cabSofa.z + 1.35, w: 1.2, d: 0.6 });
    const shelves = [-2.3, 0, 2.3].map((o) => ({ x: cb.x2 - 0.3, z: bd.dz + o, w: 1.6 }));
    // плазма на южной стене напротив дивана (у самой двери места нет — чуть левее)
    const door0 = cabins[0].door;
    const plasma = { x: Math.min(cabSofa.x, door0.x1 - 1.35), z: cb.z2 - 0.3, w: 2.4, h: 1.35, rot: Math.PI, y: 1.65, wall: true };
    plasma.spot = { x: plasma.x, z: plasma.z - 2.4 };
    // логотип за спиной руководителя
    const logoWall = { x: c0x(cabins[0]), z: bd.dz, w: 4.6, h: 2.2, y: 1.95 };
    // личные вещи руководителя — на южной стене от угла до плазмы
    const workWall = { z: cb.z2 - 0.28, x1: cb.x1, x2: plasma.x - plasma.w / 2 - 0.15 };
    const bossRoom = { guests, stands, sideTable, shelves, logoWall, workWall };
    // перед большим экраном: ряд кресел, чтобы смотреть доску вместе
    const screenX = (roomsX + 1.6 + westFront) / 2;
    const screenZ = -D / 2 + 0.5;
    const screenRow = Math.min(work.z2 - 1, screenZ + 6.5);
    for (const dx of [-3.3, -1.1, 1.1, 3.3]) seat('screen', screenX + dx, screenRow, Math.PI, 'armchair');
    // чилл-зона: у северного края стенка с релакс-экраном (вместо кухни), обеденный стол, два уголка с диваном, игровые столики у окон
    const cw = cx2 - cx1;
    const kitchen = { x: cx1 + 3.0, z: chillZ1 + 0.35, x1: cx1 + 0.4, rot: 0 };
    // экран на стенке лицом в чилл-зону; смотреть удобно от обеденного стола
    const relax = { x: kitchen.x1 + 2.9, z: kitchen.z - 0.42 + 0.08, w: 2.85, h: 1.6, y: 1.2 };
    relax.spot = { x: relax.x, z: relax.z + 3.2 };
    const dining = { x: cx1 + 2.6, z: chillZ1 + 3.6, w: 1.6, d: 0.9 };
    tables.push(dining);
    for (const dx of [-0.4, 0.4]) { seat('chill', dining.x + dx, dining.z - 0.75, 0, 'chair'); seat('chill', dining.x + dx, dining.z + 0.75, Math.PI, 'chair'); }
    const sofas = [], armchairs = [];
    const lx = cx2 - 2.6; // уголки — у прохода к кабинетам
    for (const z0 of [chillZ1 + 0.6, chillZ1 + 6.2]) {
      sofas.push({ x: lx, z: z0, rot: 0, len: 2.6 });
      tables.push({ x: lx, z: z0 + 1.45, w: 1.2, d: 0.6 });
      armchairs.push({ x: lx - 0.95, z: z0 + 2.9, rot: Math.PI }, { x: lx + 0.95, z: z0 + 2.9, rot: Math.PI });
    }
    for (const sf of sofas) for (const p of sofaSpots(sf.x, sf.z, sf.rot, sf.len)) seat('chill', p.x, p.z, p.rot, 'sofa');
    for (const a of armchairs) for (const p of sofaSpots(a.x, a.z, a.rot, 1.0)) seat('chill', p.x, p.z, p.rot, 'armchair');
    // игровые столики: ряд у окон над входом; два пуфа друг напротив друга (сторона 0 — дальше от окон)
    const games = [];
    const gz = chillZ2 - 1.4;
    [0.18, 0.5, 0.82].forEach((k) => {
      const gx = cx1 + cw * k;
      const t = { x: gx, z: gz, w: 0.7, d: 0.7, game: true, seats: [] };
      tables.push(t);
      [[-0.8, 0], [0.8, Math.PI]].forEach(([dz, rot], side) => {
        t.seats.push(chairs.length);
        chairs.push({ x: gx, z: t.z + dz, rot, zone: 'chill', kind: 'pouf', game: games.length, side });
      });
      games.push(t);
    });

    // вторая стена с кабинетами — кофе-точка у окон между стенами: дальним рядам не идти через весь этаж
    let coffee = null;
    if (spines.length >= 2) {
      const gx1 = spines[0].x + CAB.d, gx2 = spines[1].x - CAB.d;
      coffee = { x: (gx1 + gx2) / 2, z: ez - 0.45, w: Math.min(2.4, gx2 - gx1 - 0.6), x1: gx1, x2: gx2, z1: ez - 3.2, z2: ez };
      for (const dx of [-0.5, 0.5]) seat('coffee', coffee.x + dx, ez - 1.25, 0, 'chair');
    }

    return {
      W, D, size, desks, cabins, spines, meeting, hall, cabinet, chill, work, coffee, screen: work, doors, glass, chairs, tables,
      sofas, armchairs, cabSofa, plasma, bossRoom, solid, dining, kitchen, relax, games, hallScreen, meetingTable: mt,
      cols: 1, rows: cabins.length,
      teamWall: { x1: -ex, x2: roomsX, z: teamZ },
      backWall: { x1: roomsX, x2: westFront, z: screenZ },
      screenX, aisleX: roomsX + 1.6,
      passZ, walkX, northZ, corridorX,
    };
  }

  /**
   * Путь от лифта на этаже к столу в кабинете i (координаты от центра здания):
   * вдоль дальней стены к ряду кабинетов, вдоль ряда вниз; в дальние ряды — через проход у окон над входом,
   * в кабинет руководителя — по коридору у восточных окон до двери в торце.
   */
  function cabinRoute(plan, i) {
    const c = plan.cabins[i], d = c.door, seat = plan.desks[i].seat;
    const core = liftCore(plan.W, plan.D);
    const pts = [core.exit, { x: plan.walkX, z: plan.northZ }];
    if (c.boss) {
      pts.push({ x: plan.walkX, z: plan.passZ }, { x: plan.corridorX, z: plan.passZ }, { x: d.x, z: d.z + 1.2 }, { x: d.x, z: d.z - 0.9 }, { x: seat.x, z: d.z - 0.9 }, { x: seat.x, z: seat.z });
      return pts;
    }
    const dz = (d.z1 + d.z2) / 2;
    const out = d.x + c.dir * 1.0, inn = d.x - c.dir * 0.9;
    if (!(c.spine === 0 && c.side === 'w')) pts.push({ x: plan.walkX, z: plan.passZ }, { x: out, z: plan.passZ });
    pts.push({ x: out, z: dz }, { x: inn, z: dz }, { x: seat.x, z: seat.z });
    return pts;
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
    const mineCab = (c) => c.zone !== 'cabinet' || !!c.guest || (c.cab || 0) === cab; // кресла гостей — для всех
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

  /**
   * Зона этажа для загрузки по частям: каждый кабинет («c0» — руководитель), переговорная, зал;
   * остальное — общее пространство (коридоры, кухня, чилл-зона, экран). Координаты — от центра здания.
   * Кто в одной зоне, видит и слышит шаги друг друга; что в других зонах, не рисуется и не приходит по сети.
   */
  const inRect = (r, x, z, m = 0) => r && x >= r.x1 - m && x <= r.x2 + m && z >= r.z1 - m && z <= r.z2 + m;
  function zoneOf(plan, x, z) {
    if (!plan) return 'open';
    for (const c of plan.cabins) if (inRect(c.rect, x, z)) return `c${c.i}`;
    if (inRect(plan.meeting, x, z)) return 'meeting';
    if (inRect(plan.hall, x, z)) return 'hall';
    return 'open';
  }
  /** В чилл-зоне (музыка слышна только тут); fade — метров, за которые она стихает у края */
  function chillLevel(plan, x, z, fade = 3) {
    const r = plan && plan.chill;
    if (!r) return 0;
    const dx = Math.max(r.x1 - x, 0, x - r.x2), dz = Math.max(r.z1 - z, 0, z - r.z2);
    const d = Math.hypot(dx, dz);
    return d >= fade ? 0 : 1 - d / fade;
  }

  return {
    toggleHidden, keepHidden, placeShown,
    MIN_FLOORS, FREE_EDITORS, MAX_SEATS, ONLINE_WINDOW, LK_WINDOW, LIFT_M, THEMES, TOWER, DESK,
    floorsOf, officeOf, facade, towerFloors, sortBoards, MAX_TOWER, seatsFor, levelY, floorLabel, liftCore, officePlan, sofaSpots, chairsTaken, pickChair, personStatus, assignDesks,
    CAB, GROW, officeSize, officeSlots, cabinRoute, assignCabins, zoneOf, chillLevel,
    commuteOf, commutePath, pathLength, pathAt,
  };
});
