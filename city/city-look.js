// Внешность героя Blocko City: из чего она складывается и как её прочитать.
//
// Один файл на сайте (window.BlockoCityLook) и в тестах Node (tests/city-look.test.js).
// Внешность — 8 чисел (номера вариантов). Сервер города хранит их как есть и раздаёт всем,
// поэтому коллеги видят героя одинаково. Пока человек ничего не выбрал, внешность
// получается из его id: у каждого своя, но всегда одна и та же.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoCityLook = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const c = (name, color) => ({ name, color });
  // group — вкладка редактора: face (лицо и волосы), clothes (одежда), acc (аксессуары)
  const PARTS = [
    { key: 'skin', group: 'face', name: 'Кожа', options: [c('Светлая', '#f6d7bf'), c('Бежевая', '#ecc19c'), c('Персиковая', '#e0a983'), c('Оливковая', '#c68d62'), c('Смуглая', '#9a6643'), c('Тёмная', '#6b4430')] },
    {
      key: 'hair', group: 'face', name: 'Причёска',
      options: [{ name: 'Короткая', id: 'short' }, { name: 'Ёжик', id: 'buzz' }, { name: 'Каре', id: 'bob' }, { name: 'Длинные', id: 'long' },
        { name: 'Пучок', id: 'bun' }, { name: 'Хвост', id: 'ponytail' }, { name: 'Кудри', id: 'curly' }, { name: 'Без волос', id: 'bald' },
        { name: 'Укладка', id: 'quiff' }, { name: 'Пробор', id: 'side' }, { name: 'Взъерошенные', id: 'messy' }],
    },
    { key: 'hairColor', group: 'face', name: 'Цвет волос', options: [c('Чёрные', '#1f1a17'), c('Тёмно-каштановые', '#3b2619'), c('Каштановые', '#6b3f22'), c('Русые', '#9a7650'), c('Блонд', '#e1c27a'), c('Рыжие', '#b5532a'), c('Седые', '#c9c9c9'), c('Синие', '#3b82f6')] },
    {
      key: 'top', group: 'clothes', name: 'Верх',
      options: [{ name: 'Футболка', id: 'tee' }, { name: 'Рубашка', id: 'shirt' }, { name: 'Худи', id: 'hoodie' }, { name: 'Пиджак', id: 'blazer' },
        { name: 'Костюм с галстуком', id: 'suit' }, { name: 'Пиджак с жилетом', id: 'vest' }, { name: 'Пальто', id: 'coat' }, { name: 'Поло', id: 'polo' }],
    },
    {
      key: 'topColor', group: 'clothes', name: 'Цвет верха',
      options: [c('Синий Blocko', '#2563eb'), c('Индиго', '#4f46e5'), c('Голубой', '#0ea5e9'), c('Бирюзовый', '#14b8a6'), c('Зелёный', '#16a34a'), c('Оливковый', '#65a30d'),
        c('Жёлтый', '#eab308'), c('Оранжевый', '#ea580c'), c('Красный', '#dc2626'), c('Розовый', '#db2777'), c('Белый', '#f4f4f5'), c('Графит', '#27272a')],
    },
    { key: 'bottomColor', group: 'clothes', name: 'Брюки', options: [c('Тёмные джинсы', '#1e3a8a'), c('Голубые джинсы', '#5b7db8'), c('Чёрные', '#18181b'), c('Серые', '#52525b'), c('Бежевые', '#c2a679'), c('Хаки', '#5f6b3a'), c('Белые', '#e4e4e7'), c('Бордовые', '#7f1d1d')] },
    { key: 'shoesColor', group: 'clothes', name: 'Обувь', options: [c('Белые кеды', '#f4f4f5'), c('Чёрные', '#18181b'), c('Коричневые', '#5c3a21'), c('Синие', '#1d4ed8'), c('Красные', '#b91c1c'), c('Серые', '#71717a')] },
    { key: 'extra', group: 'acc', name: 'Дополнительно', options: [{ name: 'Ничего', id: 'none' }, { name: 'Очки', id: 'glasses' }, { name: 'Наушники', id: 'headphones' }, { name: 'Кепка', id: 'cap' }, { name: 'Борода', id: 'beard' },
        { name: 'Тёмные очки', id: 'shades' }, { name: 'Шляпа', id: 'hat' }, { name: 'Портфель', id: 'bag' }] },
  ];

  function hash(s) {
    let h = 2166136261;
    const str = String(s);
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function defaultLook(uid) {
    return PARTS.map((p, i) => {
      const h = hash(`${uid}:${p.key}`);
      // Дополнительное — у большинства ничего
      if (p.key === 'extra') return h % 3 === 0 ? 1 + (h >>> 4) % (p.options.length - 1) : 0;
      // Причёска по умолчанию всегда есть: без волос — только если человек выберет сам
      if (p.key === 'hair') { const ok = p.options.map((o, k) => k).filter((k) => p.options[k].id !== 'bald'); return ok[(h >>> 2) % ok.length]; }
      return (h >>> (i % 5)) % p.options.length;
    });
  }

  function normLook(v, uid) {
    const base = defaultLook(uid);
    if (!Array.isArray(v)) return base;
    return PARTS.map((p, i) => {
      const n = Number(v[i]);
      return Number.isInteger(n) && n >= 0 && n < p.options.length ? n : base[i];
    });
  }

  /** Читаемое описание: цвета и номера моделей для сцены */
  function describe(look) {
    const l = normLook(look, '');
    const opt = (i) => PARTS[i].options[l[i]];
    return {
      skin: opt(0).color, hair: opt(1).id, hairColor: opt(2).color, top: opt(3).id,
      topColor: opt(4).color, bottomColor: opt(5).color, shoesColor: opt(6).color, extra: opt(7).id,
    };
  }

  return { PARTS, defaultLook, normLook, describe };
});
