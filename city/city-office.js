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
  const TOWER = { W: 32, D: 30, H1: 6.9, FH: 5.4, SLAB: 0.3 }; // высокое стекло: лобби 6,9 м, этаж 5,4 м
  const DESK = { w: 2.6, bossW: 3.4, d: 1.2, seat: 1.3 };
  const STEP_X = 3.9, STEP_Z = 3.4, MAX_COLS = 7, MAX_ROWS = 6;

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

  /** Столы относительно центра здания; экран на дальней стене (−z), люди сидят лицом к нему */
  function deskGrid(seats) {
    const n = Math.max(1, Math.min(MAX_SEATS, seats | 0));
    let cols = Math.min(MAX_COLS, Math.max(3, Math.ceil(Math.sqrt(n * 1.2))));
    if (Math.ceil(n / cols) > MAX_ROWS) cols = Math.ceil(n / MAX_ROWS);
    const rows = Math.ceil(n / cols);
    const z0 = -TOWER.D / 2 + 5.8;
    const spots = [];
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols), col = i % cols;
      const inRow = Math.min(cols, n - row * cols);
      spots.push({ dx: (col - (inRow - 1) / 2) * STEP_X, dz: z0 + row * STEP_Z, boss: i === 0 });
    }
    return { cols, rows, W: TOWER.W, D: TOWER.D, spots };
  }

  const CALL_WINDOW = 2 * 60 * 1000; // звонок отмечается раз в 45 секунд (video-call.js)
  function personStatus({ live, presence, now }) {
    const p = presence || {};
    const last = Number(p.lastActive) || 0;
    const lk = Number(p.lkAt) || 0;
    const call = now - (Number(p.callAt) || 0) < CALL_WINDOW;
    const dnd = (Number(p.dndUntil) || 0) > now;
    const flags = (o) => { if (call) o.call = true; if (dnd) o.dnd = true; return o; };
    if (live) return flags({ st: 'city' });
    if (now - lk < LK_WINDOW && lk >= last) return flags({ st: 'lk' });
    if (now - last < ONLINE_WINDOW || call) return flags({ st: 'desk', space: String(p.space || 'default'), card: String(p.cardTitle || '').slice(0, 120) });
    return flags({ st: 'away' }); // не в работе: в офисе его нет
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
    pts.push(p(g.lobbyLift, 0), p(g.officeLift, lv));
    if (Array.isArray(g.route)) for (const r of g.route) pts.push(p(r, lv)); // по коридорам этажа к двери
    else pts.push({ x: g.aisleX, z: g.officeLift.z, l: lv }, { x: g.aisleX, z: g.seat.z, l: lv });
    pts.push(p(g.seat, lv));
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

  /**
   * План рабочего этажа проекта (координаты от центра башни, этаж 32 × 30 м):
   * - север: лифт, холл у лифта, переговорная (главный экран и маркерная доска) и зал презентаций;
   * - середина: стеклянные кабинеты в 4 ряда по 9, двери в коридоры; первый — кабинет руководителя (двойной);
   * - восточный проход соединяет коридоры; юг — зона отдыха с кухней и общим столом.
   * Кабинетов столько, сколько мест (руководитель + места тарифа), но не больше CABINS_MAX;
   * кому не хватило кабинета, работает за общим столом в зоне отдыха.
   */
  const PLAN = {
    x0: -15.6, cabW: 3.2, cols: 9, aisleX: 14.4,
    rows: [{ z1: -6, z2: -3, door: 'n', corr: -7 }, { z1: -3, z2: 0, door: 's', corr: 1.2 }, { z1: 2.4, z2: 5.4, door: 'n', corr: 1.2 }, { z1: 5.4, z2: 8.4, door: 's', corr: 9.4 }],
    corrA: -7, liftHallX: -9.6,
    conf: { x1: -7, x2: 4, z1: -14.6, z2: -8, doorX: -1.5 },
    hall: { x1: 4, x2: 15.6, z1: -14.6, z2: -8, doorX: 9.8 },
    lounge: { z1: 10.4, z2: 14.6 },
    table: { x: 1.5, z: 12.8 },
  };
  const CABINS_MAX = 1 + (PLAN.cols * PLAN.rows.length - 2); // руководитель занимает два места первого ряда

  function cabinOf(i, x1, w, row) {
    const r = PLAN.rows[row];
    const x2 = x1 + w, cx = (x1 + x2) / 2;
    const north = r.door === 'n';
    // стол у дальней от двери стены, человек сидит спиной к двери
    const deskZ = north ? r.z2 - 0.75 : r.z1 + 0.75;
    const sitZ = north ? deskZ - 1.0 : deskZ + 1.0;
    const doorX = i === 0 ? x2 - 1.4 : cx;
    return {
      i, boss: i === 0, row, x1, x2, z1: r.z1, z2: r.z2, cx, cz: (r.z1 + r.z2) / 2,
      door: { x: doorX, z: north ? r.z1 : r.z2, side: r.door }, corrZ: r.corr,
      desk: { x: cx, z: deskZ, rot: north ? Math.PI : 0, w: i === 0 ? DESK.bossW : 1.7 },
      sit: { x: cx, z: sitZ }, rot: north ? 0 : Math.PI,
    };
  }

  /** Кабинеты этажа: 0 — руководителя, дальше по рядам с запада на восток */
  function cabinsFor(seats) {
    const n = Math.max(1, Math.min(CABINS_MAX, seats | 0));
    const out = [cabinOf(0, PLAN.x0, PLAN.cabW * 2, 0)];
    for (let row = 0; row < PLAN.rows.length && out.length < n; row++) {
      for (let col = row === 0 ? 2 : 0; col < PLAN.cols && out.length < n; col++) out.push(cabinOf(out.length, PLAN.x0 + col * PLAN.cabW, PLAN.cabW, row));
    }
    return out;
  }

  /** Места за общим столом в зоне отдыха: для тех, кому не хватило кабинета */
  function tableSeats(n) {
    const t = PLAN.table, out = [];
    for (let k = 0; k < Math.max(0, n | 0); k++) {
      const side = k % 2 === 0 ? -1 : 1, slot = Math.floor(k / 2) % 4;
      out.push({ x: t.x - 2.1 + slot * 1.4, z: t.z + side * 0.95, rot: side < 0 ? 0 : Math.PI });
    }
    return out;
  }

  /** Путь по этажу от лифта: коридор у лифта → (восточный проход → свой коридор) → дверь → место */
  function routeTo(cab) {
    const pts = [{ x: PLAN.liftHallX, z: PLAN.corrA }];
    if (cab.corrZ !== PLAN.corrA) pts.push({ x: PLAN.aisleX, z: PLAN.corrA }, { x: PLAN.aisleX, z: cab.corrZ });
    pts.push({ x: cab.door.x, z: cab.corrZ });
    const inside = cab.door.side === 'n' ? cab.door.z + 0.7 : cab.door.z - 0.7;
    pts.push({ x: cab.door.x, z: inside }, { x: cab.sit.x, z: inside });
    return pts;
  }
  /** Путь к общему столу: вдоль восточного прохода в зону отдыха */
  function routeToTable(spot) {
    return [{ x: PLAN.liftHallX, z: PLAN.corrA }, { x: PLAN.aisleX, z: PLAN.corrA }, { x: PLAN.aisleX, z: PLAN.lounge.z1 + 0.6 }, { x: spot.x, z: PLAN.lounge.z1 + 0.6 }];
  }

  /**
   * Кто в каком кабинете: владелец — у руководителя, остальные участники по порядку списка;
   * кабинетов не хватило — −1 (общий стол). Порядок задаёт вызывающий (по имени).
   */
  function assignCabins(owner, uids, cabins) {
    const out = new Map();
    let next = 1;
    if (owner) out.set(owner, 0);
    for (const uid of uids) {
      if (!uid || out.has(uid)) continue;
      out.set(uid, next < cabins ? next++ : -1);
    }
    return out;
  }

  /** Табличка на двери: имя и статус человека или «Свободен» */
  const DOOR_TEXT = { call: 'На созвоне', dnd: 'Не беспокоить', desk: 'В работе', city: 'В офисе', lk: 'В личном кабинете', away: 'Нет на месте' };
  function doorStatus(st, flags) {
    const f = flags || {};
    if (f.call) return { text: DOOR_TEXT.call, tone: 'call' };
    if (f.dnd) return { text: DOOR_TEXT.dnd, tone: 'dnd' };
    if (st === 'desk' || st === 'city') return { text: DOOR_TEXT[st], tone: 'on' };
    return { text: DOOR_TEXT[st] || DOOR_TEXT.away, tone: 'off' };
  }

  /** uid → номер стола (по алфавиту uid, мимо занятых); мест не хватило — −1, человек стоит */
  function assignDesks(uids, seats, taken) {
    const out = new Map();
    let i = 0;
    for (const uid of [...uids].sort()) {
      while (i < seats && taken.has(i)) i++;
      out.set(uid, i < seats ? i++ : -1);
    }
    return out;
  }

  return {
    MIN_FLOORS, FREE_EDITORS, MAX_SEATS, ONLINE_WINDOW, LK_WINDOW, LIFT_M, THEMES, TOWER, DESK,
    floorsOf, officeOf, facade, towerFloors, sortBoards, MAX_TOWER, seatsFor, levelY, floorLabel, liftCore, deskGrid, personStatus, assignDesks,
    commuteOf, commutePath, pathLength, pathAt,
    PLAN, CABINS_MAX, cabinsFor, tableSeats, routeTo, routeToTable, assignCabins, doorStatus, CALL_WINDOW,
  };
});
