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
  const MAX_SEATS = 100; // офис растёт внутрь, снаружи здание то же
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
   * Планировка этажа (доработка 12, по схеме заказчика). Сверху — дальняя стена (−z), слева — запад.
   *  - лифт в дальнем левом углу, вдоль западной стены — переговорная и конференц-зал (двери в свободную зону);
   *  - в центре — свободная зона с большим экраном у дальней стены;
   *  - у окон над входом (юг) между залом и блоком — кабинеты 1 и 2, двери на север, в свободную зону;
   *  - справа от свободной зоны — блок кабинетов: сплошная стена посередине, кабинеты с двух сторон, блок стоит
   *    на южных окнах; обе стороны заполняются от окна: западная снизу вверх (3, 4, 5…), потом восточная тоже снизу вверх (6, 7, 8…);
   *  - за блоком — коридор, за коридором у восточных окон: в углу большой кабинет директора (дверь из коридора),
   *    под ним — чилл-зона, открытая в коридор.
   * Не хватает места — этаж растёт вглубь, потом появляется второй блок кабинетов.
   * Размеры в метрах: w — вдоль стены, d — от стены до стекла с дверью.
   */
  const CAB = { w: 6.0, d: 6.0, bossW: 8.6, bossD: 9.6, door: 1.7, between: 3.6, corridor: 3.6, strip: 10.1, walk: 1.8, east: 8.6, top: 3.6, ofW: 6.0, ofs: 2 };
  // кабинет директора: стол от западной стены (x) и от северного окна (z)
  const BOSS = { deskX: 2.4, deskZ: 4.9 };
  const c0x = (c) => c.wallX + 0.135; // лицо сплошной стены внутри кабинета директора
  // Этаж офиса не обязан совпадать со зданием снаружи: изнутри видно только город за окнами.
  // Варианты: блоков кабинетов 1…8, глубина 36…60 м; сначала этаж растёт вглубь, потом добавляется блок.
  const GROW = [];
  for (let b = 1; b <= 8; b++) for (const D of [36, 44, 52, 60]) GROW.push({ W: Math.round(50 + (b - 1) * (2 * 6 + 3.6)), D, spines: b });

  /** Блоки кабинетов: x сплошной стены посередине, откуда докуда она может идти (до южных окон) */
  function spinesOf(size) {
    const ex = size.W / 2 - 0.4, ez = size.D / 2 - 0.4;
    const out = [];
    let east = ex - CAB.east - CAB.corridor; // восточная сторона последнего блока смотрит в коридор
    for (let k = size.spines - 1; k >= 0; k--) {
      out.unshift({ x: east - CAB.d, z1: -ez + CAB.top, z2: ez });
      east = east - 2 * CAB.d - CAB.between;
    }
    return out;
  }
  const rowsOf = (size) => {
    const sp = spinesOf(size)[0];
    return Math.floor((sp.z2 - sp.z1) / (size.cw || CAB.w) + 1e-9);
  };

  /**
   * Места под кабинеты для n человек в порядке номеров: 0 — директор, 1–2 — у южных окон, дальше блоки.
   * Ряды блока делятся поровну, обе стороны — от окна: западная снизу вверх, потом восточная снизу вверх.
   * Так новый кабинет (купили место) встаёт у окна, симметрично западному, а не в конце стенки.
   */
  function layoutSlots(size, n) {
    const cw = size.cw || CAB.w, R = rowsOf(size), sp = spinesOf(size);
    const out = [{ boss: true }];
    for (let k = 0; k < CAB.ofs && out.length < n; k++) out.push({ of: k + 1 });
    let left = n - out.length;
    sp.forEach((s, k) => {
      const c = Math.min(left, 2 * R);
      left -= c;
      if (c <= 0) return;
      const u = Math.ceil(c / 2);
      const z2 = (r) => s.z2 - r * cw;
      for (let r = 0; r < u; r++) out.push({ spine: k, side: 'w', z1: z2(r) - cw, z2: z2(r), rows: u });
      for (let r = 0; r < c - u; r++) out.push({ spine: k, side: 'e', z1: z2(r) - cw, z2: z2(r), rows: u });
    });
    return out;
  }
  /** Все места здания (сколько кабинетов в него помещается) */
  function officeSlots(size) {
    return layoutSlots(size, 1 + CAB.ofs + size.spines * 2 * rowsOf(size));
  }

  /** Размер этажа (и всего здания) под число мест: самый маленький, где хватает кабинетов */
  function officeSize(seats) {
    const n = Math.max(1, Math.min(MAX_SEATS, seats | 0));
    return GROW.find((s) => officeSlots(s).length >= n) || GROW[GROW.length - 1];
  }

  /**
   * План этажа офиса (метры от центра здания; −z — дальняя стена с экраном, +z — окна над входом).
   * Проходы: от лифта вдоль дальней стены (northZ) — к свободной зоне, к блоку кабинетов и в коридор к директору
   * и чилл-зоне; к кабинетам 1–2 — через свободную зону. Сиденья — не препятствия: через них можно пройти.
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
    const blocks = spinesOf(size);
    const westFront = blocks[0].x - CAB.d; // стекло западной стороны первого блока
    const eastFront = blocks[blocks.length - 1].x + CAB.d; // стекло восточной стороны последнего блока
    const stripX = ex - CAB.east; // западная стена кабинета директора и край чилл-зоны
    const core = liftCore(W, D);
    const ofZ1 = ez - CAB.d; // северное стекло кабинетов 1–2

    const slots = layoutSlots(size, n);
    const glass = [], solid = [];
    const vseg = (x, za, zb) => ({ x1: x, z1: za, x2: x, z2: zb });
    const hseg = (z, xa, xb) => ({ x1: xa, z1: z, x2: xb, z2: z });
    // сплошная стена блока — от верхнего занятого ряда до окон
    const spines = [];
    const spineOf = new Map();
    for (const s of slots) if (s.spine != null && !spineOf.has(s.spine)) {
      const b = blocks[s.spine];
      spineOf.set(s.spine, spines.length);
      spines.push({ x: b.x, z1: b.z2 - s.rows * (size.cw || CAB.w), z2: b.z2 });
    }
    const ofCount = slots.filter((s) => s.of).length;
    const cabins = slots.map((s, i) => {
      if (s.boss) {
        // угол у двух окон (север и восток); дверь — в западной стене у южного конца, из коридора
        const rect = { x1: stripX, z1: -ez, x2: ex, z2: -ez + CAB.bossD };
        const door = { x: stripX, z1: rect.z2 - 0.35 - CAB.door, z2: rect.z2 - 0.35, out: -1, slide: -1 };
        solid.push(vseg(stripX, rect.z1, door.z1), vseg(stripX, door.z2, rect.z2));
        // южная стена — сплошная: на ней рабочие вещи и плазма, снаружи — релакс-экран чилл-зоны
        solid.push(hseg(rect.z2, stripX, ex));
        return { i, no: 0, boss: true, spine: -1, side: 'e', rect, door, wallX: stripX, dir: 1, cz: (rect.z1 + rect.z2) / 2, corner: true };
      }
      if (s.of) {
        // кабинет у южных окон: спиной к сплошной западной стене, дверь на север, в свободную зону
        const x1 = roomsX + (s.of - 1) * CAB.ofW, x2 = x1 + CAB.ofW;
        const rect = { x1, z1: ofZ1, x2, z2: ez };
        const door = { axis: 'x', z: ofZ1, x1: x2 - 0.5 - CAB.door, x2: x2 - 0.5, out: -1 };
        door.x = (door.x1 + door.x2) / 2; door.z1 = door.z2 = ofZ1;
        solid.push(vseg(x1, ofZ1, ez));
        glass.push(hseg(ofZ1, x1, door.x1), hseg(ofZ1, door.x2, x2));
        if (s.of === ofCount) glass.push(vseg(x2, ofZ1, ez));
        return { i, no: i, of: s.of, boss: false, spine: -1, side: 'e', rect, door, wallX: x1, dir: 1, cz: (ofZ1 + ez) / 2 };
      }
      const sp = blocks[s.spine];
      const dir = s.side === 'w' ? -1 : 1; // от стены к стеклу
      const front = sp.x + dir * CAB.d;
      const rect = { x1: Math.min(sp.x, front), z1: s.z1, x2: Math.max(sp.x, front), z2: s.z2 };
      // дверь — у северного конца стекла: ближе к проходу у дальней стены
      const door = { x: front, z1: s.z1 + 0.5, z2: s.z1 + 0.5 + CAB.door };
      glass.push(vseg(front, s.z1, door.z1), vseg(front, door.z2, s.z2));
      glass.push({ x1: sp.x, z1: s.z1, x2: front, z2: s.z1 }); // перегородка с северной стороны
      return { i, no: i, boss: false, spine: spineOf.get(s.spine), block: s.spine, side: s.side, rect, door, wallX: sp.x, dir, cz: (s.z1 + s.z2) / 2 };
    });
    // южная перегородка: у кабинета, под которым на той же стороне нет соседа (и это не окно), — иначе он открыт с юга
    for (const c of cabins) {
      if (c.boss || c.of || c.rect.z2 > ez - 0.2) continue;
      const below = cabins.some((o) => o !== c && !o.boss && !o.of && o.block === c.block && o.side === c.side && Math.abs(o.rect.z1 - c.rect.z2) < 0.05);
      if (!below) glass.push({ x1: c.wallX, z1: c.rect.z2, x2: c.wallX + c.dir * CAB.d, z2: c.rect.z2 });
    }

    // столы: у стены, человек сидит лицом к стене (на ней календарь, задачи, листочки, часы, картина)
    // директор — наоборот: спиной к стене с логотипом, лицом к комнате, перед столом кресла для посетителей
    const desks = cabins.map((c) => {
      const w = c.boss ? DESK.bossW : DESK.w;
      const dx = c.wallX + c.dir * (c.boss ? BOSS.deskX : 1.4), dz = c.boss ? c.rect.z1 + BOSS.deskZ : c.cz;
      const face = c.boss ? Math.PI / 2 : c.dir < 0 ? Math.PI / 2 : -Math.PI / 2; // куда смотрит сидящий (как rotation.y человека)
      const seat = { x: dx + (c.boss ? -1 : c.dir) * DESK.seat, z: dz };
      const box = { x1: dx - 0.55, z1: dz - w / 2, x2: dx + 0.55, z2: dz + w / 2 };
      return { dx, dz, rot: face - Math.PI, face, seat, box, w, boss: !!c.boss, cab: c.i };
    });

    // проходы
    const walkX = westFront - CAB.walk / 2; // проход вдоль западной стороны блока
    const passZ = ez - 1.2;
    const northZ = core.exit.z; // проход вдоль дальней стены от лифта
    const corridorX = (eastFront + stripX) / 2; // коридор между блоком и директором с чилл-зоной
    const work = { x1: roomsX + 2.0, z1: -D / 2 + 3.5, x2: westFront - CAB.walk, z2: ofZ1 - 1.5 };
    // чилл-зона: у восточных окон под кабинетом директора, открыта в коридор
    const bossZ2 = -ez + CAB.bossD;
    const cx1 = stripX + 0.2, cx2 = ex - 0.2;
    const chillZ1 = bossZ2 + 0.07, chillZ2 = ez - 0.8;
    const chill = { x1: cx1, z1: chillZ1, x2: cx2, z2: chillZ2 };
    const cabinet = cabins[0].rect;

    // двери: проёмы в стекле со стороны прохода
    const doors = {
      meeting: { x: roomsX, z1: teamZ + 8.2, z2: teamZ + 10.0 },
      hall: { x: roomsX, z1: splitZ + 1.7, z2: splitZ + 3.5 },
      cabinet: cabins[0].door,
      cabins: cabins.map((c) => c.door),
    };
    glass.push(
      vseg(roomsX, teamZ, doors.meeting.z1), vseg(roomsX, doors.meeting.z2, doors.hall.z1), vseg(roomsX, doors.hall.z2, ofCount ? ofZ1 : ez),
      { x1: -ex, z1: splitZ, x2: roomsX, z2: splitZ },
    );

    const chairs = [];
    const seat = (zone, x, z, rot, kind, extra) => chairs.push({ x, z, rot, zone, kind, ...(extra || {}) });
    const tables = [];
    // переговорная: овальный стол, кресла вокруг, во главе (лицом к экрану) — ещё одно; экран на стене команды
    // растёт вместе с командой: 2 кресла с каждой стороны на маленькую команду, до 4 на большую
    const perSide = n <= 3 ? 2 : n <= 6 ? 3 : 4;
    const mt = { x: (meeting.x1 + meeting.x2) / 2, z: teamZ + 5.6, w: 2.0, d: 1.2 * perSide + 1.4, oval: true };
    tables.push(mt);
    {
      const a = mt.d / 2, b = mt.w / 2;
      for (let k = 0; k < perSide; k++) {
        const dz = (k - (perSide - 1) / 2) * 1.2;
        const half = b * Math.sqrt(Math.max(0, 1 - (dz / a) ** 2)) + 0.55;
        seat('meeting', mt.x - half, mt.z + dz, Math.PI / 2, 'office');
        seat('meeting', mt.x + half, mt.z + dz, -Math.PI / 2, 'office');
      }
      seat('meeting', mt.x, mt.z + a + 0.6, Math.PI, 'office', { head: true });
    }
    // конференц-зал: ряды мягких кресел лицом к экрану у окон
    const hallScreen = { x: (hall.x1 + hall.x2) / 2, z: ez - 0.4, w: 7 };
    // сцена зала: ноутбук справа от экрана; показывают экран и своё видео над головой только отсюда
    const hallStage = { x: hallScreen.x + hallScreen.w / 2 + 0.8, z: hallScreen.z - 1.8, r: 2.4 };
    const hallRows = [6.2, 8.4, 10.6, 12.8].filter((dz) => dz <= ez - splitZ - 1.6).slice(0, Math.max(1, Math.ceil(n / 5)));
    for (const dz of hallRows) for (const dx of [1.6, 3.3, 5.0, 6.7, 8.4]) seat('hall', -ex + dx, ez - dz, 0, 'armchair');
    // кабинет директора (угловой, 8,6 × 9,6 м), директор сидит лицом к комнате:
    //  - за спиной — большой логотип с названием проекта (западная стена);
    //  - по левую руку (у северного окна) — приставной столик и диван для приёма;
    //  - напротив (у восточного окна) — книжный шкаф;
    //  - по правую руку (южная стена, сплошная) — плазма со слайдами (доска, баннер, видео, показатели) напротив дивана,
    //    ближе к столу — календарь, задачи, часы;
    //  - перед столом — два кресла для посетителей.
    const cb = cabinet;
    const bd = desks[0];
    const guests = [];
    for (const dz of [-0.75, 0.75]) { guests.push({ x: bd.dx + 1.6, z: bd.dz + dz, rot: -Math.PI / 2 }); seat('cabinet', bd.dx + 1.6, bd.dz + dz, -Math.PI / 2, 'armchair', { cab: 0, guest: true, part: 'desk' }); }
    const stands = []; // стенды аналитики переехали на плазму (слайд «Показатели»)
    const sideTable = { x: cb.x1 + 4.55, z: cb.z1 + 0.75, w: 0.5, d: 0.5 };
    tables.push(sideTable);
    // угловой диван: вдоль северного окна и вторая часть с восточного конца к комнате (corner — её длина)
    // угловой диван — в самом углу у двух окон: длинная часть вдоль северного окна до восточного,
    // вторая (corner) — вдоль восточного окна; сидят лицом в комнату
    const sofaLen = 3.4, sofaEnd = cb.x2 - 0.15;
    const cabSofa = { x: sofaEnd - sofaLen / 2, z: cb.z1 + 0.75, rot: 0, len: sofaLen, corner: 2.4 };
    for (const p of sofaSpots(cabSofa.x, cabSofa.z, cabSofa.rot, cabSofa.len)) seat('cabinet', p.x, p.z, p.rot, 'sofa', { cab: 0, guest: true });
    // места на второй части, за углом: лицом на запад, к столику
    {
      const from = cabSofa.z + 0.45, to = cabSofa.z - 0.45 + cabSofa.corner - 0.24;
      const n = Math.max(1, Math.round((to - from) / 0.7)), sw = (to - from) / n;
      for (let k = 0; k < n; k++) seat('cabinet', sofaEnd - 0.55, from + sw * (k + 0.5), -Math.PI / 2, 'sofa', { cab: 0, guest: true });
    }
    cabSofa.table = { x: cabSofa.x - 0.35, z: cabSofa.z + 1.3, w: 1.2, d: 0.6 }; // столик перед углом, не упирается в диван
    tables.push(cabSofa.table);
    const shelves = [{ x: cb.x2 - 0.3, z: bd.dz, w: 1.8 }];
    // большая плазма (≈165") на низкой тумбе у южной стены: с дивана у окна её хорошо видно
    const plasma = { x: cb.x1 + 5.95, z: cb.z2 - 0.12 - 0.25, w: 3.6, h: 2.03, rot: Math.PI, stand: { w: 3.9, d: 0.5, h: 0.52 } };
    plasma.spot = { x: plasma.x, z: plasma.z - 2.6 };
    const logoWall = { x: c0x(cabins[0]), z: bd.dz, w: 4.6, h: 2.2, y: 1.95 };
    const workWall = { z: cb.z2 - 0.28, x1: cb.x1, x2: plasma.x - plasma.stand.w / 2 - 0.1 };
    // облицовка — на всю южную стену, одна отделка и за плазмой
    const linerWall = { z: cb.z2 - 0.28, x1: cb.x1 + 0.12, x2: cb.x2 - 0.06 };
    const bossRoom = { guests, stands, sideTable, shelves, logoWall, workWall, linerWall };
    // перед большим экраном: ряд кресел, чтобы смотреть доску вместе
    const screenX = (roomsX + 1.6 + westFront) / 2;
    const screenZ = -D / 2 + 0.5;
    const screenRow = Math.min(work.z2 - 1, screenZ + 6.5);
    for (const dx of [-3.3, -1.1, 1.1, 3.3]) seat('screen', screenX + dx, screenRow, Math.PI, 'armchair');
    // чилл-зона: релакс-экран на южной стене кабинета директора, лаунж-уголки с диванами, игровые столики у окон
    const cw = cx2 - cx1;
    const kitchen = { x: cx1 + 3.0, z: chillZ1 + 0.35, x1: cx1 + 0.4, rot: 0, onWall: true };
    const relax = { x: kitchen.x1 + 2.9, z: kitchen.z - 0.42 + 0.08, w: 2.85, h: 1.6, y: 1.2 };
    relax.spot = { x: relax.x, z: relax.z + 2.6 };
    // лаунж-уголки «компанией»: деревянный столик, два дивана друг напротив друга по бокам, кресла с торцов.
    // Первый — перед экраном: с его стороны кресла нет, экран видно с обоих диванов
    const sofas = [], armchairs = [], lounges = [];
    const lxc = (cx1 + cx2) / 2;
    const podZ = [4.6, 10.6, 16.6].map((k) => chillZ1 + k).filter((z) => z + 2.5 < chillZ2 - 3.4);
    podZ.forEach((z, k) => {
      const lg = { x: lxc, z, w: 0.85, d: 1.5, open: k === 0 };
      lounges.push(lg);
      tables.push({ x: lg.x, z: lg.z, w: lg.w, d: lg.d });
      sofas.push({ x: lxc - 1.3, z, rot: Math.PI / 2, len: 2.4 }, { x: lxc + 1.3, z, rot: -Math.PI / 2, len: 2.4 });
      if (!lg.open) armchairs.push({ x: lxc, z: z - 1.95, rot: 0 });
      armchairs.push({ x: lxc, z: z + 1.95, rot: Math.PI });
    });
    for (const sf of sofas) for (const p of sofaSpots(sf.x, sf.z, sf.rot, sf.len)) seat('chill', p.x, p.z, p.rot, 'sofa');
    for (const a of armchairs) for (const p of sofaSpots(a.x, a.z, a.rot, 1.0)) seat('chill', p.x, p.z, p.rot, 'armchair');
    // игровые столики: ряд у южных окон; два пуфа друг напротив друга (сторона 0 — дальше от окон)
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

    // второй блок кабинетов — кофе-точка у окон между блоками: дальним рядам не идти через весь этаж
    let coffee = null;
    if (spines.length >= 2) {
      const gx1 = blocks[0].x + CAB.d, gx2 = blocks[1].x - CAB.d;
      coffee = { x: (gx1 + gx2) / 2, z: ez - 0.45, w: Math.min(2.4, gx2 - gx1 - 0.6), x1: gx1, x2: gx2, z1: ez - 3.2, z2: ez };
      for (const dx of [-0.5, 0.5]) seat('coffee', coffee.x + dx, ez - 1.25, 0, 'chair');
    }

    return {
      W, D, size, desks, cabins, spines, blocks, meeting, hall, cabinet, chill, work, coffee, screen: work, doors, glass, chairs, tables,
      sofas, armchairs, lounges, cabSofa, plasma, bossRoom, solid, kitchen, relax, games, hallScreen, hallStage, meetingTable: mt,
      cols: 1, rows: cabins.length,
      teamWall: { x1: -ex, x2: roomsX, z: teamZ },
      backWall: { x1: roomsX, x2: westFront, z: screenZ },
      screenX, aisleX: roomsX + 1.6,
      passZ, walkX, northZ, corridorX, stripX, westFront, eastFront, ofZ1,
    };
  }

  /**
   * Путь от лифта на этаже к столу в кабинете i (координаты от центра здания):
   * вдоль дальней стены, потом вниз по своему проходу до двери; к директору — по коридору за блоком,
   * в кабинеты 1–2 — через свободную зону.
   */
  function cabinRoute(plan, i) {
    const c = plan.cabins[i], d = c.door, seat = plan.desks[i].seat;
    const core = liftCore(plan.W, plan.D);
    const pts = [core.exit];
    if (d.axis === 'x') {
      const sx = (d.x1 + d.x2) / 2, o = d.out || 1;
      pts.push({ x: sx, z: plan.northZ }, { x: sx, z: d.z + o * 1.0 }, { x: sx, z: d.z - o * 0.9 }, { x: seat.x, z: seat.z });
      return pts;
    }
    const dz = (d.z1 + d.z2) / 2, o = d.out || c.dir;
    const out = d.x + o * 1.0, inn = d.x - o * 0.9;
    pts.push({ x: c.boss ? plan.corridorX : out, z: plan.northZ }, { x: c.boss ? plan.corridorX : out, z: dz }, { x: inn, z: dz });
    if (c.boss) pts.push({ x: seat.x, z: dz });
    pts.push({ x: seat.x, z: seat.z });
    return pts;
  }

  /** Номера подряд — «Кабинеты 3–5», один — «Кабинет 3»: шаблон и аргументы (переводится при рисовании) */
  function cabLabel(nums) {
    const a = nums.slice().sort((x, y) => x - y);
    if (!a.length) return null;
    if (a.length === 1) return { text: 'Кабинет {0}', args: [a[0]] };
    return { text: 'Кабинеты {0}–{1}', args: [a[0], a[a.length - 1]] };
  }

  /**
   * Навигация на полу, как в настоящих офисах: наклейки-стрелки на развилках и синяя линия главного прохода.
   * sign: { x, z, dx, dz — куда показывает стрелка, text, args, tone } (координаты от центра этажа).
   */
  function wayfinding(plan) {
    const core = liftCore(plan.W, plan.D);
    const nz = plan.northZ, signs = [];
    const add = (x, z, dx, dz, lab, tone = 'blue') => { if (lab) signs.push({ x, z, dx, dz, text: lab.text, args: lab.args || [], tone }); };
    const L = (text) => ({ text, args: [] });
    // у лифта: куда идти
    add(plan.aisleX, nz + 1.6, 0, 1, L('Переговорная · Зал презентаций'));
    add(core.exit.x + 2.6, nz - 0.55, 1, 0, L('Кабинеты · Директор · Чилл-зона'));
    // двери переговорной и зала
    const dm = plan.doors.meeting, dh = plan.doors.hall;
    add(plan.hall.x2 + 1.5, (dm.z1 + dm.z2) / 2, -1, 0, L('Переговорная'), 'teal');
    add(plan.hall.x2 + 1.5, (dh.z1 + dh.z2) / 2, -1, 0, L('Зал презентаций'), 'teal');
    // кабинеты у южных окон
    for (const c of plan.cabins.filter((q) => q.of)) add((c.door.x1 + c.door.x2) / 2, c.door.z - 1.6, 0, 1, cabLabel([c.no]));
    // проходы вдоль блоков: каждая наклейка — номера кабинетов, чьи двери выходят в этот проход
    const lanes = new Map(); // x прохода → номера
    for (const c of plan.cabins) {
      if (c.boss || c.of) continue;
      const lx = Math.round((c.door.x + c.dir * 1.0) * 100) / 100;
      const k = [...lanes.keys()].find((x) => Math.abs(x - lx) < 2.5);
      const key = k != null ? k : lx;
      if (!lanes.has(key)) lanes.set(key, []);
      lanes.get(key).push(c.no);
    }
    // проход у директора: наклейка кабинетов — у стекла блока, «Директор · Чилл-зона» — у стены директора, рядом, не внахлёст
    const inCorr = (x) => Math.abs(x - plan.corridorX) < 2.5;
    for (const [lx, nums] of lanes) add(inCorr(lx) ? plan.eastFront + 0.85 : lx, nz + 1.6, 0, 1, cabLabel(nums));
    // коридор к директору и в чилл-зону
    const d0 = plan.cabins[0].door;
    add(plan.stripX - 0.85, nz + 1.6, 0, 1, L('Директор · Чилл-зона'));
    add(d0.x - 1.75, (d0.z1 + d0.z2) / 2, 1, 0, L('Директор'), 'navy');
    add(plan.corridorX, plan.chill.z1 + 2.4, 1, 0, L('Чилл-зона'), 'amber');
    // линия главного прохода: от лифта вдоль дальней стены и вниз по коридору до чилл-зоны
    const tape = [{ x: core.exit.x + 0.9, z: nz }, { x: plan.corridorX, z: nz }, { x: plan.corridorX, z: plan.chill.z1 + 1.2 }];
    return { signs, tape };
  }

  /**
   * GPS по этажу: граф проходов из путей ко всем кабинетам, переговорной, залу, чилл-зоне и экрану.
   * navRoute(plan, from, to) — ломаная от from до to по проходам (координаты от центра этажа).
   */
  function navGraph(plan) {
    const core = liftCore(plan.W, plan.D);
    const nz = plan.northZ;
    const paths = plan.cabins.map((c) => cabinRoute(plan, c.i));
    const roomPath = (d, inside) => [core.exit, { x: plan.aisleX, z: nz }, { x: plan.aisleX, z: (d.z1 + d.z2) / 2 }, { x: d.x - 1.0, z: (d.z1 + d.z2) / 2 }, inside];
    const mt = plan.meetingTable;
    paths.push(roomPath(plan.doors.meeting, { x: mt.x + 2.2, z: mt.z }));
    paths.push(roomPath(plan.doors.hall, { x: (plan.hall.x1 + plan.hall.x2) / 2, z: plan.doors.hall.z2 + 2 }));
    const ch = plan.chill;
    paths.push([core.exit, { x: plan.corridorX, z: nz }, { x: plan.corridorX, z: ch.z1 + 3 }, { x: (ch.x1 + ch.x2) / 2, z: ch.z1 + 3 }, { x: (ch.x1 + ch.x2) / 2, z: (ch.z1 + ch.z2) / 2 }]);
    paths.push([core.exit, { x: plan.screenX, z: nz }, { x: plan.screenX, z: (plan.work.z1 + plan.work.z2) / 2 }]);
    const nodes = [], edges = new Map();
    const idOf = (p) => {
      let k = nodes.findIndex((q) => Math.abs(q.x - p.x) < 0.05 && Math.abs(q.z - p.z) < 0.05);
      if (k < 0) { k = nodes.length; nodes.push({ x: p.x, z: p.z }); edges.set(k, new Map()); }
      return k;
    };
    const link = (a, b) => { if (a === b) return; const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z); edges.get(a).set(b, d); edges.get(b).set(a, d); };
    for (const path of paths) for (let k = 1; k < path.length; k++) link(idOf(path[k - 1]), idOf(path[k]));
    // точки на проходе у дальней стены — одна линия: соседние соединены
    const line = nodes.map((q, k) => ({ q, k })).filter((o) => Math.abs(o.q.z - nz) < 0.05).sort((a, b) => a.q.x - b.q.x);
    for (let k = 1; k < line.length; k++) link(line[k - 1].k, line[k].k);
    // свободная зона — открытое место без стен: по ней можно идти напрямую между любыми точками
    const free = { x1: plan.hall.x2 + 0.6, z1: nz - 0.05, x2: plan.westFront - 0.3, z2: plan.ofZ1 - 0.6 };
    // и над блоками кабинетов — до коридора к директору
    const top = plan.spines.length ? Math.min(...plan.spines.map((sp) => sp.z1)) - 0.6 : plan.ofZ1 - 0.6;
    const above = { x1: free.x1, z1: nz - 0.05, x2: plan.stripX - 0.3, z2: top };
    for (const r of [free, above]) {
      const inR = nodes.map((q, k) => ({ q, k })).filter((o) => o.q.x >= r.x1 && o.q.x <= r.x2 && o.q.z >= r.z1 && o.q.z <= r.z2);
      for (let i = 0; i < inR.length; i++) for (let j = i + 1; j < inR.length; j++) link(inR[i].k, inR[j].k);
    }
    return { nodes, edges, free, above };
  }
  function navRoute(plan, from, to, graph) {
    const G = graph || navGraph(plan);
    // ближайшая точка графа — в той же зоне (из кабинета — через его дверь, а не сквозь стекло)
    const near = (p) => {
      const z = zoneOf(plan, p.x, p.z);
      let best = -1, bd = Infinity;
      for (const pass of [true, false]) {
        G.nodes.forEach((q, k) => { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd && (!pass || zoneOf(plan, q.x, q.z) === z)) { bd = d; best = k; } });
        if (best >= 0) break;
      }
      return best;
    };
    const a = near(from), b = near(to);
    const dist = new Map([[a, 0]]), prev = new Map(), done = new Set();
    while (true) {
      let u = -1, best = Infinity;
      for (const [k, d] of dist) if (!done.has(k) && d < best) { best = d; u = k; }
      if (u < 0 || u === b) break;
      done.add(u);
      for (const [v, w] of G.edges.get(u)) if (best + w < (dist.has(v) ? dist.get(v) : Infinity)) { dist.set(v, best + w); prev.set(v, u); }
    }
    const ids = [];
    for (let u = b; u != null; u = prev.get(u)) { ids.unshift(u); if (u === a) break; }
    if (ids[0] !== a) return [from, to];
    const out = [{ x: from.x, z: from.z }, ...ids.map((k) => G.nodes[k])];
    out.push({ x: to.x, z: to.z });
    // лишние точки рядом: «шаг назад» к узлу, если уже стоишь дальше по пути
    if (out.length > 2 && Math.hypot(out[0].x - out[2].x, out[0].z - out[2].z) < Math.hypot(out[1].x - out[2].x, out[1].z - out[2].z)) out.splice(1, 1);
    return out.filter((p, k) => !k || Math.hypot(p.x - out[k - 1].x, p.z - out[k - 1].z) > 0.05);
  }

  /**
   * GPS по сетке: настоящий обход стен, стекла, мебели и закрытых дверей.
   * navGrid({ x1, z1, x2, z2, hard, soft, cell, r }) — карта этажа клетками cell метров:
   *   hard — прямоугольники { x1, z1, x2, z2 }, сквозь которые не пройти (стены, столы); раздуты на r (половина героя);
   *   soft — кресла и диваны: пройти можно, но GPS их обходит, если есть путь рядом.
   * gridRoute(grid, from, to, { zone }) — ломаная от from до to: A* по клеткам, потом «натягиваем нитку» по прямым.
   *   Цель внутри мебели (стул у стола) — ведём к ближайшему свободному месту рядом, в той же зоне (zone(p) → строка).
   *   Пути нет — null.
   */
  const BLOCK = 255, SOFT = 6;
  function navGrid({ x1, z1, x2, z2, hard = [], soft = [], cell = 0.2, r = 0.32 }) {
    const nx = Math.max(1, Math.ceil((x2 - x1) / cell)), nz = Math.max(1, Math.ceil((z2 - z1) / cell));
    const cost = new Uint8Array(nx * nz).fill(1);
    const paint = (q, m, v) => {
      const i1 = Math.max(0, Math.floor((q.x1 - m - x1) / cell)), i2 = Math.min(nx - 1, Math.floor((q.x2 + m - x1) / cell));
      const j1 = Math.max(0, Math.floor((q.z1 - m - z1) / cell)), j2 = Math.min(nz - 1, Math.floor((q.z2 + m - z1) / cell));
      for (let j = j1; j <= j2; j++) for (let i = i1; i <= i2; i++) {
        const cx = x1 + (i + 0.5) * cell, cz = z1 + (j + 0.5) * cell;
        if (cx <= q.x1 - m || cx >= q.x2 + m || cz <= q.z1 - m || cz >= q.z2 + m) continue;
        const k = j * nx + i;
        if (cost[k] < v) cost[k] = v;
      }
    };
    for (const q of soft) paint(q, r * 0.5, SOFT);
    for (const q of hard) paint(q, r, BLOCK);
    // края этажа — тоже стена
    for (let i = 0; i < nx; i++) { cost[i] = BLOCK; cost[(nz - 1) * nx + i] = BLOCK; }
    for (let j = 0; j < nz; j++) { cost[j * nx] = BLOCK; cost[j * nx + nx - 1] = BLOCK; }
    return { x1, z1, cell, nx, nz, cost };
  }
  function gridRoute(G, from, to, { zone } = {}) {
    const { nx, nz, cell, cost } = G;
    const ci = (p) => Math.min(nx - 1, Math.max(0, Math.floor((p.x - G.x1) / cell)));
    const cj = (p) => Math.min(nz - 1, Math.max(0, Math.floor((p.z - G.z1) / cell)));
    const ctr = (k) => ({ x: G.x1 + ((k % nx) + 0.5) * cell, z: G.z1 + (Math.floor(k / nx) + 0.5) * cell });
    // ближайшая свободная клетка (не стена и не кресло); сначала — в той же зоне, что и точка
    const snap = (p, maxR) => {
      const i0 = ci(p), j0 = cj(p), k0 = j0 * nx + i0;
      if (cost[k0] === 1) return k0;
      const want = zone ? zone(p) : null;
      let best = -1, bd = Infinity, any = -1, ad = Infinity;
      const R = Math.ceil(maxR / cell);
      for (let j = Math.max(0, j0 - R); j <= Math.min(nz - 1, j0 + R); j++) for (let i = Math.max(0, i0 - R); i <= Math.min(nx - 1, i0 + R); i++) {
        const k = j * nx + i;
        if (cost[k] !== 1) continue;
        const c = ctr(k), d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d > maxR) continue;
        if (d < ad) { ad = d; any = k; }
        if (want != null && d < bd && zone(c) === want) { bd = d; best = k; }
      }
      if (best >= 0) return best;
      if (any >= 0) return any;
      return cost[k0] < BLOCK ? k0 : -1;
    };
    const a = snap(from, 3), b = snap(to, 4);
    if (a < 0 || b < 0) return null;
    // A*: 8 соседей, по диагонали — только если оба соседа свободны (не режем углы стен)
    const n = nx * nz, g = new Float32Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), shut = new Uint8Array(n);
    const bi = b % nx, bj = Math.floor(b / nx);
    const h = (k) => { const dx = Math.abs((k % nx) - bi), dz = Math.abs(Math.floor(k / nx) - bj); return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz); };
    // куча на типизированных массивах: быстро и без мусора
    let hn = 0, hf = new Float32Array(1024), hk = new Int32Array(1024);
    const push = (f, k) => {
      if (hn === hf.length) { const f2 = new Float32Array(hn * 2), k2 = new Int32Array(hn * 2); f2.set(hf); k2.set(hk); hf = f2; hk = k2; }
      let i = hn++;
      while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hf[i] = hf[p]; hk[i] = hk[p]; i = p; }
      hf[i] = f; hk[i] = k;
    };
    const pop = () => {
      const top = hk[0], f = hf[--hn], k = hk[hn];
      let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = -1, mf = f; if (l < hn && hf[l] < mf) { m = l; mf = hf[l]; } if (r < hn && hf[r] < mf) m = r; if (m < 0) break; hf[i] = hf[m]; hk[i] = hk[m]; i = m; }
      if (hn) { hf[i] = f; hk[i] = k; }
      return top;
    };
    g[a] = 0; push(h(a), a);
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
    let found = false;
    while (hn) {
      const u = pop();
      if (shut[u]) continue;
      if (u === b) { found = true; break; }
      shut[u] = 1;
      const ui = u % nx, uj = Math.floor(u / nx);
      for (const [di, dj, w] of DIRS) {
        const i = ui + di, j = uj + dj;
        if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const v = j * nx + i;
        if (cost[v] === BLOCK || shut[v]) continue;
        if (di && dj && (cost[uj * nx + i] === BLOCK || cost[j * nx + ui] === BLOCK)) continue;
        const ng = g[u] + w * cost[v];
        if (ng < g[v]) { g[v] = ng; prev[v] = u; push(ng + h(v), v); }
      }
    }
    if (!found) return null;
    const ids = [];
    for (let u = b; u >= 0; u = prev[u]) { ids.push(u); if (u === a) break; }
    ids.reverse();
    // прямая видимость: по пути нет стен и кресел (с полклетки шагом)
    const clear = (p, q) => {
      const len = Math.hypot(q.x - p.x, q.z - p.z), steps = Math.ceil(len / (cell * 0.5));
      for (let s = 1; s < steps; s++) {
        const t = s / steps, x = p.x + (q.x - p.x) * t, z = p.z + (q.z - p.z) * t;
        if (cost[cj({ x, z }) * nx + ci({ x, z })] !== 1) return false;
      }
      return true;
    };
    const pts = ids.map(ctr);
    pts[0] = { x: from.x, z: from.z };
    if (cost[cj(from) * nx + ci(from)] !== 1) pts.splice(1, 0, ctr(a)); // стоим у мебели — сначала шаг на свободное место
    const out = [pts[0]];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !clear(pts[i], pts[j])) j--;
      out.push(pts[j]); i = j;
    }
    // цель в свободном месте — ведём точно в неё
    if (cost[cj(to) * nx + ci(to)] === 1 && clear(out[out.length - 1], to)) out[out.length - 1] = { x: to.x, z: to.z };
    return out.filter((p, k) => !k || Math.hypot(p.x - out[k - 1].x, p.z - out[k - 1].z) > 0.05);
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
    const name = (id) => String((u[id] || {}).sort || (u[id] || {}).name || ''); // sort — ключ порядка (в демо), иначе имя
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

  /** Стоит ли человек на сцене зала, у ноутбука (координаты внутри этажа): только отсюда показывают экран в зале */
  function atStage(plan, x, z) {
    const s = plan && plan.hallStage;
    return !!s && Math.hypot(x - s.x, z - s.z) <= s.r;
  }

  return {
    toggleHidden, keepHidden, placeShown,
    MIN_FLOORS, FREE_EDITORS, MAX_SEATS, ONLINE_WINDOW, LK_WINDOW, LIFT_M, THEMES, TOWER, DESK,
    floorsOf, officeOf, facade, towerFloors, sortBoards, MAX_TOWER, seatsFor, levelY, floorLabel, liftCore, officePlan, sofaSpots, chairsTaken, pickChair, personStatus, assignDesks,
    CAB, GROW, officeSize, officeSlots, cabinRoute, assignCabins, zoneOf, chillLevel, wayfinding, navGraph, navRoute, navGrid, gridRoute, cabLabel,
    commuteOf, commutePath, pathLength, pathAt, atStage,
  };
});
