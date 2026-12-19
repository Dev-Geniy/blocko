// Внешность героя Blocko City: из чего она складывается и как её прочитать.
//
// Один файл на сайте (window.BlockoCityLook) и в тестах Node (tests/city-look.test.js).
// Внешность — 24 числа (номера вариантов): кожа, волосы, одежда, пол и слоты аксессуаров со своими цветами. Сервер города хранит их как есть и раздаёт всем,
// поэтому коллеги видят героя одинаково. Пока человек ничего не выбрал, внешность
// получается из его id: у каждого своя, но всегда одна и та же.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoCityLook = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const c = (name, color) => ({ name, color });
  // цвета аксессуаров: серебро и золото блестят как металл
  const ACC = [c('Чёрный', '#1f2937'), { name: 'Серебро', color: '#c3cad4', metal: true }, { name: 'Золото', color: '#d4a23a', metal: true }, c('Белый', '#f4f4f5'),
    c('Синий Blocko', '#2563eb'), c('Красный', '#dc2626'), c('Зелёный', '#16a34a'), c('Жёлтый', '#eab308'), c('Розовый', '#ec4899'),
    c('Коричневый', '#7c4a2a'), c('Фиолетовый', '#7c3aed'), c('Бирюзовый', '#14b8a6')];
  // gift: вещь из новогоднего подарка — в случайной внешности не выпадает, в редакторе видна только получившим
  const slot = (key, name, opts) => ({ key, group: 'acc', name, slot: true, options: opts.map(([n, id, gift]) => (gift ? { name: n, id, gift: true } : { name: n, id })) });
  const tint = (key, name, of) => ({ key, group: 'acc', name, colorOf: of, options: ACC });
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
    // старое поле «Дополнительно»: одна вещь на выбор. Читается только из старых сохранений и раскладывается по слотам ниже
    { key: 'extra', group: 'legacy', name: 'Дополнительно', options: [{ name: 'Ничего', id: 'none' }, { name: 'Очки', id: 'glasses' }, { name: 'Наушники', id: 'headphones' }, { name: 'Кепка', id: 'cap' }, { name: 'Борода', id: 'beard' },
        { name: 'Тёмные очки', id: 'shades' }, { name: 'Шляпа', id: 'hat' }, { name: 'Портфель', id: 'bag' }] },
    { key: 'body', group: 'face', pos: -1, name: 'Пол', options: [{ name: 'Мужчина', id: 'm' }, { name: 'Женщина', id: 'f' }] },
    // аксессуары: каждый слот сам по себе, можно надеть сразу несколько; у слота свой цвет (colorOf — какой слот он красит)
    slot('glasses', 'Очки', [['Нет', 'none'], ['Очки', 'glasses'], ['Тёмные очки', 'shades'], ['Круглые', 'round']]),
    tint('glassesColor', 'Цвет оправы', 9),
    slot('headwear', 'Головной убор', [['Нет', 'none'], ['Кепка', 'cap'], ['Шляпа', 'hat'], ['Шапка', 'beanie'], ['Ободок', 'headband'], ['Шапка Деда Мороза', 'santa', true]]),
    tint('headwearColor', 'Цвет головного убора', 11),
    slot('headphones', 'Наушники', [['Нет', 'none'], ['Наушники', 'headphones']]),
    tint('headphonesColor', 'Цвет наушников', 13),
    // борода и усы больше не показываются и не выбираются; поле осталось, чтобы номера остальных слотов не сдвинулись
    { ...slot('beard', 'Борода и усы', [['Нет', 'none'], ['Борода', 'beard'], ['Усы', 'stache'], ['Щетина', 'stubble']]), group: 'legacy' },
    slot('neck', 'На шее', [['Нет', 'none'], ['Шарф', 'scarf'], ['Бейдж', 'badge'], ['Цепочка', 'chain']]),
    tint('neckColor', 'Цвет', 16),
    slot('bag', 'Сумка', [['Нет', 'none'], ['Портфель', 'bag'], ['Рюкзак', 'backpack']]),
    tint('bagColor', 'Цвет сумки', 18),
    slot('watch', 'На руке', [['Нет', 'none'], ['Часы', 'watch'], ['Браслет', 'bracelet']]),
    tint('watchColor', 'Цвет', 20),
    slot('earrings', 'Серьги', [['Нет', 'none'], ['Гвоздики', 'studs'], ['Кольца', 'hoops']]),
    tint('earringsColor', 'Цвет серёг', 22),
  ];
  const SLOTS = PARTS.map((p, i) => (p.slot ? i : -1)).filter((i) => i >= 0);
  const LEGACY = 7, BODY = 8;
  // старое «Дополнительно» → [слот, вариант, цвет]
  const FROM_EXTRA = { glasses: [9, 1, 1], shades: [9, 2, 0], round: [9, 3, 2], headphones: [13, 1, 0], cap: [11, 1, 4], hat: [11, 2, 0], beard: [15, 1, -1], bag: [18, 1, 9] };

  function hash(s) {
    let h = 2166136261;
    const str = String(s);
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  const FEM_HAIR = ['bob', 'long', 'bun', 'ponytail'];
  const bodyFor = (hair) => (FEM_HAIR.includes(PARTS[1].options[hair] && PARTS[1].options[hair].id) ? 1 : 0);
  // Какие причёски есть у мужчин (0) и женщин (1). Убранная сама меняется на похожую
  const HAIR_IDS = PARTS[1].options.map((o) => o.id);
  const HAIR_OK = [['buzz', 'bald'], ['short', 'buzz', 'bob', 'long', 'bun', 'ponytail', 'side', 'bald']];
  const HAIR_SWAP = [{}, { curly: 'long', messy: 'bob', quiff: 'short' }];
  const hairOk = (body, k) => HAIR_OK[body ? 1 : 0].includes(HAIR_IDS[k]);
  /** Причёска под пол: недоступная меняется на похожую (у мужчин — «Ёжик») */
  function fitHair(out) {
    const b = out[BODY] ? 1 : 0;
    if (hairOk(b, out[1])) return out;
    const to = HAIR_SWAP[b][HAIR_IDS[out[1]]] || HAIR_OK[b][0];
    out[1] = HAIR_IDS.indexOf(to);
    return out;
  }

  /** Старое «Дополнительно» (одна вещь) переносится в свой слот; само поле дальше не используется */
  function migrate(out, extra, uid) {
    const id = PARTS[LEGACY].options[extra] && PARTS[LEGACY].options[extra].id;
    const m = FROM_EXTRA[id];
    if (m) {
      out[m[0]] = m[1];
      if (m[2] >= 0) out[m[0] + 1] = m[2];
    }
    out[LEGACY] = 0;
    return out;
  }

  function defaultLook(uid) {
    const out = PARTS.map((p, i) => {
      const h = hash(`${uid}:${p.key}`);
      // Дополнительное — у большинства ничего
      if (p.key === 'extra') return h % 3 === 0 ? 1 + (h >>> 4) % (p.options.length - 1) : 0;
      // Причёска по умолчанию всегда есть: без волос — только если человек выберет сам
      if (p.key === 'hair') { const ok = p.options.map((o, k) => k).filter((k) => p.options[k].id !== 'bald'); return ok[(h >>> 2) % ok.length]; }
      if (p.slot) return 0;
      return (h >>> (i % 5)) % p.options.length;
    });
    out[BODY] = bodyFor(out[1]);
    return fitHair(migrate(out, out[LEGACY], uid));
  }

  function normLook(v, uid) {
    const base = defaultLook(uid);
    if (!Array.isArray(v)) return base;
    // сохранение из старой версии: 8 чисел, пол и аксессуары берём из него самого
    const legacy = v.length <= BODY;
    const out = PARTS.map((p, i) => {
      if (legacy && (p.slot || p.colorOf)) return p.slot ? 0 : base[i];
      const n = Number(v[i]);
      return Number.isInteger(n) && n >= 0 && n < p.options.length ? n : base[i];
    });
    if (legacy || !(Number.isInteger(Number(v[BODY])) && Number(v[BODY]) >= 0 && Number(v[BODY]) < 2)) out[BODY] = bodyFor(out[1]);
    return fitHair(legacy ? migrate(out, out[LEGACY], uid) : (out[LEGACY] = 0, out));
  }

  /** Случайная внешность: аксессуаров немного, чтобы герой не выглядел ёлкой */
  function randomLook(rnd = Math.random) {
    const out = PARTS.map((p, i) => {
      if (i === LEGACY || p.group === 'legacy') return 0;
      if (p.slot) { const ok = p.options.map((o, k) => k).filter((k) => k > 0 && !p.options[k].gift); return rnd() < 0.3 ? ok[Math.floor(rnd() * ok.length)] : 0; }
      return Math.floor(rnd() * p.options.length);
    });
    const ok = HAIR_OK[out[BODY] ? 1 : 0];
    out[1] = HAIR_IDS.indexOf(ok[Math.floor(rnd() * ok.length)]);
    return out;
  }

  /** Читаемое описание: цвета и номера моделей для сцены */
  function describe(look) {
    const l = normLook(look, '');
    const opt = (i) => PARTS[i].options[l[i]];
    const acc = (i) => ({ id: opt(i).id, color: opt(i + 1).color, metal: !!opt(i + 1).metal });
    return {
      skin: opt(0).color, hair: opt(1).id, hairColor: opt(2).color, top: opt(3).id,
      topColor: opt(4).color, bottomColor: opt(5).color, shoesColor: opt(6).color, body: opt(BODY).id,
      glasses: acc(9), headwear: acc(11), headphones: acc(13), beard: opt(15).id,
      neck: acc(16), bag: acc(18), watch: acc(20), earrings: acc(22),
    };
  }

  return { PARTS, SLOTS, BODY, defaultLook, normLook, randomLook, describe, hairOk, fitHair };
});
