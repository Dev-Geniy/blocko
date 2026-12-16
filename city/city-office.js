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
  // открытая зона: в небольшой команде столы стоят свободно, в большой — плотнее, но с проходами
  const ROOMY = { x: 4.8, z: 4.4, cols: 4, rows: 6 };
  const DENSE = { x: 4.0, z: 3.5, cols: 5, rows: 8 };

  /** Высота пола уровня (0 — земля) */
  function levelY(level) {
    const l = Math.max(0, level | 0);
    return l === 0 ? 0 : TOWER.H1 + (l - 1) * TOWER.FH + TOWER.SLAB;
  }
  const floorLabel = (i) => `Этаж ${i + 2}`;

  /** Шахта лифта в дальнем левом углу, одна на все этажи; двери смотрят на восток (+x) */
  function liftCore() {
    const x1 = -TOWER.W / 2 + 0.4, z1 = -TOWER.D / 2 + 0.4;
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
   * План этажа офиса (метры от центра здания; −z — дальняя стена с экраном, +z — окна над входом).
   *  - у лифта (дальний левый угол) — прихожая и стена команды с фотографиями;
   *  - слева вдоль окон — стеклянные переговорная и зал презентаций, двери в проход;
   *  - по центру — открытая зона со столами, все лицом к большому экрану;
   *  - справа у дальней стены — стеклянный кабинет руководителя, ближе к окнам — большая чилл-зона с кухней.
   * Сиденья (кресла, стулья, диваны) — не препятствия: через них можно пройти, на любое можно сесть.
   */
  function officePlan(seats) {
    const n = Math.max(1, Math.min(MAX_SEATS, seats | 0));
    const W = TOWER.W, D = TOWER.D;
    const ex = W / 2 - 0.4, ez = D / 2 - 0.4; // внутренняя сторона фасада
    const roomsX = -11.5, cabX = 13.5, cabZ = -8.5, teamZ = -9.3, splitZ = 2.3;
    const meeting = { x1: -ex, z1: teamZ, x2: roomsX, z2: splitZ };
    const hall = { x1: -ex, z1: splitZ, x2: roomsX, z2: ez };
    const cabinet = { x1: cabX, z1: -ez, x2: ex, z2: cabZ };
    const chill = { x1: cabX, z1: cabZ, x2: ex, z2: ez };
    const work = { x1: -8, z1: -D / 2 + 3.5, x2: 12.5, z2: ez };

    // столы: руководитель в кабинете, команда — сеткой по центру открытой зоны
    const boss = { dx: 17.6, dz: -14.2, boss: true };
    const m = n - 1;
    let L = ROOMY;
    let cols = Math.min(L.cols, Math.max(1, Math.ceil(Math.sqrt(m * 1.3))));
    if (Math.ceil(m / cols) > L.rows) cols = Math.ceil(m / L.rows);
    if (cols > L.cols) { L = DENSE; cols = Math.max(ROOMY.cols, Math.ceil(m / L.rows)); }
    const rows = m ? Math.ceil(m / cols) : 0;
    const cx = (work.x1 + work.x2) / 2, z0 = -12;
    const desks = [boss];
    for (let i = 0; i < m; i++) {
      const row = Math.floor(i / cols), col = i % cols;
      const inRow = Math.min(cols, m - row * cols);
      desks.push({ dx: cx + (col - (inRow - 1) / 2) * L.x, dz: z0 + row * L.z, boss: false });
    }

    // двери: проёмы в стекле со стороны прохода
    const bossSeatZ = boss.dz + DESK.seat;
    const doors = {
      meeting: { x: roomsX, z1: -1.1, z2: 0.7 },
      hall: { x: roomsX, z1: 4.0, z2: 5.8 },
      cabinet: { x: cabX, z1: bossSeatZ - 0.9, z2: bossSeatZ + 0.9 },
    };
    const vseg = (x, za, zb) => ({ x1: x, z1: za, x2: x, z2: zb });
    const glass = [
      vseg(roomsX, teamZ, doors.meeting.z1), vseg(roomsX, doors.meeting.z2, doors.hall.z1), vseg(roomsX, doors.hall.z2, ez),
      { x1: -ex, z1: splitZ, x2: roomsX, z2: splitZ },
      vseg(cabX, -ez, doors.cabinet.z1), vseg(cabX, doors.cabinet.z2, cabZ),
      { x1: cabX, z1: cabZ, x2: ex, z2: cabZ },
    ];

    const chairs = [];
    const seat = (zone, x, z, rot, kind) => chairs.push({ x, z, rot, zone, kind });
    const tables = [];
    // переговорная: длинный стол, по 4 кресла с каждой стороны, экран на стене команды
    const mt = { x: (meeting.x1 + meeting.x2) / 2, z: -3.5, w: 2.0, d: 5.6 };
    tables.push(mt);
    for (const z of [-5.6, -4.2, -2.8, -1.4]) {
      seat('meeting', mt.x - 1.45, z, Math.PI / 2, 'office');
      seat('meeting', mt.x + 1.45, z, -Math.PI / 2, 'office');
    }
    // зал презентаций: три ряда мягких кресел лицом к экрану у окон
    const hallScreen = { x: (hall.x1 + hall.x2) / 2, z: ez - 0.4, w: 7 };
    for (const z of [7.0, 9.2, 11.4]) for (const x of [-20.0, -18.3, -16.6, -14.9, -13.2]) seat('hall', x, z, 0, 'armchair');
    // кабинет: диван для разговора у стеклянной стены (сесть может только руководитель)
    const cabSofa = { x: 17.6, z: cabZ - 0.8, rot: Math.PI, len: 2.2 };
    for (const p of sofaSpots(cabSofa.x, cabSofa.z, cabSofa.rot, cabSofa.len)) seat('cabinet', p.x, p.z, p.rot, 'sofa');
    tables.push({ x: 17.6, z: cabZ - 2.0, w: 1.2, d: 0.6 });
    // чилл-зона: два уголка с диваном у окна и креслами, обеденный стол, кухня вдоль окон
    const sofas = [], armchairs = [];
    for (const z of [-3.6, 3.6]) {
      sofas.push({ x: ex - 0.6, z, rot: -Math.PI / 2, len: 2.6 });
      armchairs.push({ x: ex - 4.0, z: z - 1.3, rot: Math.PI / 2 }, { x: ex - 4.0, z: z + 1.3, rot: Math.PI / 2 });
      tables.push({ x: ex - 2.3, z, w: 0.6, d: 1.2 });
    }
    for (const s of sofas) for (const p of sofaSpots(s.x, s.z, s.rot, s.len)) seat('chill', p.x, p.z, p.rot, 'sofa');
    for (const a of armchairs) for (const p of sofaSpots(a.x, a.z, a.rot, 1.0)) seat('chill', p.x, p.z, p.rot, 'armchair');
    const dining = { x: 17.5, z: 10, w: 1.6, d: 0.9 };
    tables.push(dining);
    for (const dx of [-0.4, 0.4]) { seat('chill', dining.x + dx, dining.z - 0.75, 0, 'chair'); seat('chill', dining.x + dx, dining.z + 0.75, Math.PI, 'chair'); }
    const kitchen = { x: (chill.x1 + chill.x2) / 2, z: ez - 0.35 };
    // игровые столики между обеденным столом и кухней: два пуфа друг напротив друга (сторона 0 — ближе к окнам кабинета)
    const games = [];
    for (const gx of [15.2, 18.0, 20.7]) {
      const t = { x: gx, z: 13.4, w: 0.7, d: 0.7, game: true, seats: [] };
      tables.push(t);
      [[-0.8, 0], [0.8, Math.PI]].forEach(([dz, rot], side) => {
        t.seats.push(chairs.length);
        chairs.push({ x: gx, z: t.z + dz, rot, zone: 'chill', kind: 'pouf', game: games.length, side });
      });
      games.push(t);
    }

    return {
      W, D, desks, cols, rows, meeting, hall, cabinet, chill, work, doors, glass, chairs, tables,
      sofas, armchairs, cabSofa, dining, kitchen, games, hallScreen, meetingTable: mt,
      teamWall: { x1: -ex, x2: roomsX, z: teamZ },
      backWall: { x1: roomsX, x2: cabX, z: -D / 2 + 0.5 },
      screenX: cx, aisleX: -9.9,
    };
  }

  /** Столы относительно центра здания; экран на дальней стене (−z), люди сидят лицом к нему. Первый — руководителя */
  function deskGrid(seats) {
    const p = officePlan(seats);
    return { cols: p.cols, rows: p.rows, W: p.W, D: p.D, spots: p.desks };
  }

  /** Какие кресла заняты: рядом с креслом кто-то сидит (pts — точки сидящих) */
  function chairsTaken(chairs, pts) {
    const out = new Set();
    chairs.forEach((c, i) => { if ((pts || []).some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 0.45)) out.add(i); });
    return out;
  }

  /**
   * Куда сесть: на выбранное кресло, а если занято — на ближайшее свободное в той же комнате, потом на любое ближайшее.
   * В кабинет руководителя садится только он сам (cabinet: true). Нет мест — −1.
   */
  function pickChair(chairs, want, taken, { cabinet = false } = {}) {
    const w = chairs[want];
    if (!w || (w.zone === 'cabinet' && !cabinet)) return -1; // в чужом кабинете не садятся
    const ok = (k) => !taken.has(k) && (cabinet || chairs[k].zone !== 'cabinet');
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
   * hall (необязательно: точка или список точек лобби до лифта), lobbyLift, officeLift, aisleX, seat.
   * Уход — тот же путь обратно.
   */
  function commutePath(g, kind) {
    const p = (pt, l) => ({ x: pt.x, z: pt.z, l });
    const pts = [p(g.door, 0)];
    if (g.front) pts.push(p(g.front, 0));
    pts.push(p(g.reception, 0));
    for (const h of [].concat(g.hall || [])) pts.push(p(h, 0));
    const lv = g.level > 0 ? g.level | 0 : 1; // этаж офиса этого проекта
    pts.push(p(g.lobbyLift, 0), p(g.officeLift, lv), { x: g.aisleX, z: g.officeLift.z, l: lv }, { x: g.aisleX, z: g.seat.z, l: lv }, p(g.seat, lv));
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
    floorsOf, officeOf, facade, towerFloors, sortBoards, MAX_TOWER, seatsFor, levelY, floorLabel, liftCore, deskGrid, officePlan, sofaSpots, chairsTaken, pickChair, personStatus, assignDesks,
    commuteOf, commutePath, pathLength, pathAt,
  };
});
