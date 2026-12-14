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
  const STEP_X = 4.6, STEP_Z = 4.4;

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

  /** Столы относительно центра комнаты; экран на дальней стене (−z), лифт у входа (+z) */
  function deskGrid(seats) {
    const n = Math.max(1, Math.min(MAX_SEATS, seats | 0));
    const cols = Math.min(6, Math.max(3, Math.ceil(Math.sqrt(n * 1.5))));
    const rows = Math.ceil(n / cols);
    const W = Math.max(24, cols * STEP_X + 8);
    const D = rows * STEP_Z + 14;
    const spots = [];
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols), col = i % cols;
      const inRow = Math.min(cols, n - row * cols);
      spots.push({ dx: (col - (inRow - 1) / 2) * STEP_X, dz: -D / 2 + 8 + row * STEP_Z, boss: i === 0 });
    }
    return { cols, rows, W, D, spots };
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

  return { MIN_FLOORS, FREE_EDITORS, MAX_SEATS, ONLINE_WINDOW, LK_WINDOW, THEMES, floorsOf, facade, seatsFor, deskGrid, personStatus, assignDesks };
});
