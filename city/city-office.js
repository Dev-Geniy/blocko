// Офисы в бизнес-центре Blocko City: этажи, места и статусы коллег.
//
// Один файл на сайте (window.BlockoCityOffice) и в тестах Node (tests/city-office.test.js).
// Здесь только расчёты, без сцены, сети и базы.
//
// - каждая вкладка доски (кроме CRM) — свой этаж; фасад не ниже 8 этажей, свободные «сдаются в аренду»;
// - мест в офисе: стол руководителя + места тарифа (бесплатно 2), не больше 40;
// - сесть можно за любой свободный стол, стол руководителя — тоже.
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

  function personStatus({ live, presence, now, hour }) {
    const p = presence || {};
    const last = Number(p.lastActive) || 0;
    const lk = Number(p.lkAt) || 0;
    if (live) return { st: 'city' };
    if (now - lk < LK_WINDOW && lk >= last) return { st: 'lk' };
    if (now - last < ONLINE_WINDOW) return { st: 'desk', space: String(p.space || 'default'), card: String(p.cardTitle || '').slice(0, 120) };
    return { st: hour >= 7 && hour < 22 ? 'walk' : 'home' };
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

  return { MIN_FLOORS, FREE_EDITORS, MAX_SEATS, ONLINE_WINDOW, LK_WINDOW, THEMES, TOWER, DESK, floorsOf, facade, seatsFor, levelY, floorLabel, liftCore, deskGrid, personStatus, assignDesks };
});
