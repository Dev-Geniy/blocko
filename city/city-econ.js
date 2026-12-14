// Экономика города Blocko City: блоки (монеты), бизнесы и потребности героя.
//
// Один файл на сайте (window.BlockoCityEcon), в сервере города (worker/src/city.js)
// и в тестах Node (tests/city-econ.test.js). Здесь только расчёты, без сети и базы.
//
// Главные правила:
// - блоки за работу считаются по доскам: задача в колонке «Готово» даёт блоки исполнителям
//   (метки людей на карточке), а если меток нет — тому, кто перенёс её в «Готово»;
// - счёт один, но статистика раздельная: «заработано в Blocko» и «доход от бизнеса»;
// - бизнесы приносят мизерно: маленькая доля с покупок коллег и спокойный доход от города;
// - голод, здоровье, бензин и кофе живут только в городе и никак не трогают работу в Blocko.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoCityEcon = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const HOUR = 3600 * 1000;
  const DAY = 24 * HOUR;

  const START_COINS = 300;
  const TASK_REWARD = 25;
  const ON_TIME_BONUS = 10;
  const IMPORTANT_BONUS = 10;
  const IMPORTANT = new Set(['high', 'critical']);
  const PASSIVE_CAP_DAYS = 3;

  // Покупки для себя
  const ITEMS = {
    hat: { name: 'Кепка', price: 20, kind: 'look' },
    jacket: { name: 'Куртка', price: 60, kind: 'look' },
    plant: { name: 'Цветок на стол', price: 20, kind: 'desk' },
    lamp: { name: 'Лампа на стол', price: 40, kind: 'desk' },
    monitor2: { name: 'Второй монитор', price: 100, kind: 'desk' },
    lot: { name: 'Участок', price: 150, kind: 'lot' },
    carSmall: { name: 'Малолитражка', price: 300, kind: 'car' },
    carCity: { name: 'Городское авто', price: 800, kind: 'car' },
    carSport: { name: 'Спорткар', price: 2000, kind: 'car' },
    hut: { name: 'Домик', price: 400, kind: 'house', build: true },
    house: { name: 'Дом', price: 1500, kind: 'house', build: true },
    cottage: { name: 'Коттедж', price: 4000, kind: 'house', build: true },
  };

  // Бизнесы: один у героя, один такой на город. cut — доля владельца с покупки коллеги,
  // perDay — спокойный доход от города (≈0,3 % цены в день, копится до 3 дней).
  const BUSINESSES = {
    restaurant: { name: 'Ресторан', price: 1500, cut: 0.1, perDay: 5, services: { meal: { name: 'Обед', price: 10 }, lunch: { name: 'Обед с витаминами', price: 25 } } },
    cafe: { name: 'Кофейня', price: 1200, cut: 0.1, perDay: 4, services: { coffee: { name: 'Кофе', price: 5 } } },
    fuel: { name: 'Заправка', price: 1500, cut: 0.1, perDay: 5, services: { fill: { name: 'Полный бак', price: 15 } } },
    bikes: { name: 'Прокат велосипедов', price: 800, cut: 0.1, perDay: 2, services: { bike: { name: 'Велосипед на день', price: 8 } } },
    park: { name: 'Парк аттракционов', price: 3000, cut: 0.1, perDay: 9, services: { ride: { name: 'Билет на аттракцион', price: 10 } } },
    tower: { name: 'Смотровая башня', price: 3500, cut: 0.1, perDay: 10, services: { view: { name: 'Билет наверх', price: 15 } } },
    carDealer: { name: 'Автосалон', price: 6000, cut: 0.03, perDay: 18, services: {} },
    builder: { name: 'Стройфирма', price: 6000, cut: 0.03, perDay: 18, services: {} },
  };

  // ---- блоки за работу ----
  function onTime(dueDate, doneAt) {
    if (!dueDate || !doneAt) return false;
    const end = Date.parse(String(dueDate).slice(0, 10) + 'T23:59:59.999+02:00'); // конец дня срока по Киеву
    return !isNaN(end) && doneAt <= end;
  }

  function taskReward(card, doneAt) {
    let r = TASK_REWARD;
    if (onTime(card && card.dueDate, doneAt)) r += ON_TIME_BONUS;
    if (card && IMPORTANT.has(card.priority)) r += IMPORTANT_BONUS;
    return r;
  }

  function lastMove(card) {
    const h = Array.isArray(card.history) ? card.history : [];
    for (let i = h.length - 1; i >= 0; i--) if (h[i] && h[i].kind === 'move') return h[i];
    return null;
  }

  /** Кому засчитана задача: исполнители (метки tag_user_<uid>), иначе тот, кто перенёс в «Готово» */
  function creditedTo(card) {
    const tags = Array.isArray(card.tags) ? card.tags : [];
    const people = tags.filter((t) => typeof t === 'string' && t.indexOf('tag_user_') === 0).map((t) => t.slice(9)).filter(Boolean);
    if (people.length) return Array.from(new Set(people));
    const mv = lastMove(card);
    return mv && mv.by && mv.by.id ? [mv.by.id] : [];
  }

  function workEarned(cards, isDone, uid) {
    let amount = 0;
    let tasks = 0;
    for (const card of cards || []) {
      if (!card || card.archived || !isDone(card.colId)) continue;
      if (creditedTo(card).indexOf(uid) === -1) continue;
      const mv = lastMove(card);
      amount += taskReward(card, mv ? Number(mv.at) || 0 : 0);
      tasks++;
    }
    return { amount, tasks };
  }

  /** Один счёт, раздельная статистика */
  function account({ work = 0, business = 0, spent = 0 } = {}) {
    return { balance: START_COINS + work + business - spent, earnedBlocko: work, earnedBusiness: business, spent };
  }

  // ---- бизнесы ----
  function ownerCut(type, amount) {
    const b = BUSINESSES[type];
    if (!b || !(amount > 0)) return 0;
    return Math.floor(amount * b.cut);
  }

  function passiveIncome(type, since, now) {
    const b = BUSINESSES[type];
    if (!b || !(now > since)) return 0;
    const days = Math.min(now - since, PASSIVE_CAP_DAYS * DAY) / DAY;
    return Math.floor(b.perDay * days);
  }

  // ---- потребности героя ----
  const MIN_HEALTH = 10;
  const SATIETY_HOURS = 8; // сыт примерно 8 часов в городе: поесть два раза в день
  const HUNGER_HEALTH_PER_HOUR = 20;
  const FUEL_MINUTES = 20;
  const SPEED = { walk: 4, bike: 12, car: 12 };

  function freshNeeds() {
    return { satiety: 100, health: 100, fuel: 100, coffeeUntil: 0 };
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /** Время в городе: сытость падает, при голоде тратится здоровье (не ниже 10) */
  function tickNeeds(n, dt) {
    const out = { ...n };
    const hungerLeft = (out.satiety / 100) * SATIETY_HOURS * HOUR; // сколько ещё сыт
    out.satiety = clamp(out.satiety - (dt / (SATIETY_HOURS * HOUR)) * 100, 0, 100);
    const hungryFor = Math.max(0, dt - hungerLeft);
    if (hungryFor > 0) out.health = clamp(out.health - (hungryFor / HOUR) * HUNGER_HEALTH_PER_HOUR, MIN_HEALTH, 100);
    return out;
  }

  function eat(n, kind) {
    const out = { ...n };
    if (kind === 'lunch') {
      out.satiety = 100;
      out.health = clamp(out.health + 50, MIN_HEALTH, 100);
    } else {
      out.satiety = clamp(out.satiety + 60, 0, 100);
      out.health = clamp(out.health + 10, MIN_HEALTH, 100);
    }
    return out;
  }

  function drive(n, dt) {
    return { ...n, fuel: clamp(n.fuel - (dt / (FUEL_MINUTES * 60 * 1000)) * 100, 0, 100) };
  }

  function refuel(n) {
    return { ...n, fuel: 100 };
  }

  /** Кофе бодрит до полуночи (tzHours — часовой пояс игрока) */
  function coffeeUntil(now, tzHours) {
    const off = (Number(tzHours) || 0) * HOUR;
    const local = now + off;
    return Math.floor(local / DAY) * DAY + DAY - off;
  }

  function speed(n, mode, now) {
    let v = SPEED[mode] || SPEED.walk;
    if (mode === 'car' && n.fuel <= 0) v = SPEED.walk * 0.6; // аварийка: еле тащится до заправки
    if (n.coffeeUntil && now < n.coffeeUntil) v *= 1.3;
    if (n.health < 30) v *= 0.6;
    return v;
  }

  const hazard = (n, mode) => mode === 'car' && n.fuel <= 0;
  const weak = (n) => n.health < 30;

  return {
    START_COINS, TASK_REWARD, ON_TIME_BONUS, IMPORTANT_BONUS, ITEMS, BUSINESSES, MIN_HEALTH, PASSIVE_CAP_DAYS,
    taskReward, creditedTo, workEarned, account, ownerCut, passiveIncome,
    freshNeeds, tickNeeds, eat, drive, refuel, coffeeUntil, speed, hazard, weak,
  };
});
