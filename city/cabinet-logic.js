// Blocko Office: вещи на стене своего кабинета и «Обустроить кабинет».
//
// Один файл на сайте (window.BlockoCabinet) и в тестах Node (tests/cabinet-logic.test.js).
// Здесь только расчёты, без сцены и базы. Данные берутся из окон верхней панели, своих копий нет:
// - листочки — строки из окна «Заметки» (users/{uid}/office/desk, поле notes);
// - доска «Мои задачи» — тот же список, что в шторке «Мои задачи»;
// - часы — тот же учёт рабочего дня;
// - настенные часы (до трёх) показывают время в выбранных городах или поясах;
// - календарь открывает то же окно «Календарь».
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoCabinet = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  const HEAD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

  function cut(s, max) {
    const t = String(s || '').trim();
    return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
  }

  // Листочки: по строке заметок на листочек, маркеры списков убираются
  function stickersOf(notes, n = 4) {
    // заметки-листочки (city-drawers.js): на стене — их заголовки
    if (String(notes || '').includes('\n━━━\n')) {
      const titles = String(notes).split('\n━━━\n').map((c) => c.split('\n').map((l) => l.replace(/^\s*[•+]\s*/, '').trim()).find(Boolean) || '').filter(Boolean);
      return { items: titles.slice(0, n).map((l) => cut(l, 60)), more: Math.max(0, titles.length - n) };
    }
    const lines = String(notes || '').split(/\r?\n/)
      .map((l) => l.trim().replace(/^(?:[-*•]|\[[ xX]?\]|\d+[.)])\s*/, '').trim())
      .filter(Boolean);
    return { items: lines.slice(0, n).map((l) => cut(l, 60)), more: Math.max(0, lines.length - n) };
  }

  function calendarFace(date) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = d.getMonth();
    const first = (new Date(y, m, 1).getDay() + 6) % 7; // понедельник = 0
    const days = new Date(y, m + 1, 0).getDate();
    const cells = Array(first).fill(null);
    for (let i = 1; i <= days; i++) cells.push(i);
    while (cells.length % 7) cells.push(null);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return { title: `${MONTHS[m]} ${y}`, head: HEAD.slice(), weeks, today: d.getDate() };
  }

  const MARKS = { overdue: 'Просрочено', today: 'Сегодня' };

  function tasksFace(list, n = 5) {
    const all = Array.isArray(list) ? list : [];
    const items = all.slice(0, n).map((t) => ({
      id: t && t.id,
      title: cut((t && t.title) || '', 48) || 'Без названия',
      mark: MARKS[t && t.when] || '',
    }));
    const urgent = all.filter((t) => t && MARKS[t.when]).length;
    return { items, more: Math.max(0, all.length - n), urgent };
  }

  function dur(ms) {
    const min = Math.max(0, Math.round((ms || 0) / 60000));
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (!h) return `${m} мин`;
    return m ? `${h} ч ${m} мин` : `${h} ч`;
  }

  // day: { state: 'on' | 'paused' | 'ended', ms } — из учёта рабочего дня, или null
  function clockFace(now, day) {
    const d = new Date(now);
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (!day || !day.state) return { time, line: 'День не начат', on: false };
    if (day.state === 'ended') return { time, line: `День закончен · ${dur(day.ms)}`, on: false };
    return { time, line: `Сегодня ${dur(day.ms)}`, on: day.state === 'on' };
  }

  // «Обустроить кабинет»
  const LIGHTS = [
    { id: 'warm', name: 'Тёплый', color: 0xffd8a8 },
    { id: 'day', name: 'Дневной', color: 0xfff4e0 },
    { id: 'cool', name: 'Холодный', color: 0xdbeafe },
  ];
  const WALLS = [
    { id: 'white', name: 'Белые', color: 0xf8fafc },
    { id: 'sand', name: 'Песочные', color: 0xf1e4cc },
    { id: 'sage', name: 'Шалфей', color: 0xcfdccb },
    { id: 'sky', name: 'Небесные', color: 0xd6e6f5 },
    { id: 'graphite', name: 'Графит', color: 0x4b5563 },
  ];
  const MATERIALS = [
    { id: 'plain', name: 'Краска' },
    { id: 'wood', name: 'Дерево' },
    { id: 'brick', name: 'Кирпич' },
    { id: 'concrete', name: 'Бетон' },
  ];
  const SETS = [
    { id: 'classic', name: 'Классика', desk: 0xffffff, chair: 0x1f2937, accent: 0x2563eb },
    { id: 'loft', name: 'Лофт', desk: 0x8b5a2b, chair: 0x111827, accent: 0xb45309 },
    { id: 'scandi', name: 'Скандинавский', desk: 0xe7d7c1, chair: 0xf3f4f6, accent: 0x059669 },
    { id: 'dark', name: 'Тёмный', desk: 0x27272a, chair: 0x52525b, accent: 0x7c3aed },
  ];
  const PICTURES = [
    // случайное фото (как случайный фон доски): у каждого кабинета своё; «Другое фото» — новый seed
    { id: 'photo', name: 'Случайное фото', colors: [0xe0f2fe, 0x0f766e, 0xfef3c7] },
    { id: 'sea', name: 'Море', colors: [0x7dd3fc, 0x0369a1, 0xfde68a] },
    { id: 'mountains', name: 'Горы', colors: [0xbae6fd, 0x475569, 0xf8fafc] },
    { id: 'forest', name: 'Лес', colors: [0xd9f99d, 0x166534, 0x365314] },
    { id: 'city', name: 'Город', colors: [0xfbcfe8, 0x312e81, 0xfde047] },
    { id: 'abstract', name: 'Абстракция', colors: [0xfca5a5, 0x6366f1, 0xfacc15] },
    { id: 'own', name: 'Своя картинка', colors: [0xe5e7eb, 0x9ca3af, 0x6b7280] },
  ];
  // Настенные часы: до трёх циферблатов, у каждого свой город или пояс и свой вид
  const CLOCK_STYLES = [
    { id: 'classic', name: 'Круглые светлые' },
    { id: 'dark', name: 'Круглые тёмные' },
    { id: 'digital', name: 'Электронные' },
  ];
  const CLOCKS_MAX = 3;
  const CITIES = [
    ['Europe/Kyiv', 'Киев'], ['Europe/Warsaw', 'Варшава'], ['Europe/Berlin', 'Берлин'], ['Europe/Prague', 'Прага'],
    ['Europe/Vienna', 'Вена'], ['Europe/Paris', 'Париж'], ['Europe/Rome', 'Рим'], ['Europe/Madrid', 'Мадрид'],
    ['Europe/Amsterdam', 'Амстердам'], ['Europe/London', 'Лондон'], ['Europe/Lisbon', 'Лиссабон'], ['Europe/Chisinau', 'Кишинёв'],
    ['Europe/Riga', 'Рига'], ['Europe/Vilnius', 'Вильнюс'], ['Europe/Tallinn', 'Таллин'], ['Europe/Bucharest', 'Бухарест'],
    ['Europe/Helsinki', 'Хельсинки'], ['Europe/Istanbul', 'Стамбул'], ['Asia/Tbilisi', 'Тбилиси'], ['Asia/Yerevan', 'Ереван'],
    ['Asia/Baku', 'Баку'], ['Asia/Jerusalem', 'Иерусалим'], ['Asia/Dubai', 'Дубай'], ['Asia/Almaty', 'Алматы'],
    ['Asia/Tashkent', 'Ташкент'], ['Asia/Kolkata', 'Дели'], ['Asia/Bangkok', 'Бангкок'], ['Asia/Singapore', 'Сингапур'],
    ['Asia/Shanghai', 'Пекин'], ['Asia/Hong_Kong', 'Гонконг'], ['Asia/Seoul', 'Сеул'], ['Asia/Tokyo', 'Токио'],
    ['Australia/Sydney', 'Сидней'], ['Pacific/Auckland', 'Окленд'], ['America/New_York', 'Нью-Йорк'], ['America/Toronto', 'Торонто'],
    ['America/Chicago', 'Чикаго'], ['America/Denver', 'Денвер'], ['America/Los_Angeles', 'Лос-Анджелес'], ['America/Mexico_City', 'Мехико'],
    ['America/Sao_Paulo', 'Сан-Паулу'], ['America/Argentina/Buenos_Aires', 'Буэнос-Айрес'], ['Africa/Cairo', 'Каир'], ['Africa/Johannesburg', 'Йоханнесбург'],
  ];
  const ALIASES = { 'Europe/Kiev': 'Киев', 'Asia/Calcutta': 'Дели', 'Europe/Kyiv': 'Киев' };
  // пояса UTC: у Etc/GMT знак наоборот (Etc/GMT-3 — это UTC+3)
  const UTC_ZONES = [];
  for (let o = -12; o <= 14; o++) UTC_ZONES.push({ id: o === 0 ? 'Etc/UTC' : `Etc/GMT${o > 0 ? '-' : '+'}${Math.abs(o)}`, city: o === 0 ? 'UTC' : `UTC${o > 0 ? '+' : '−'}${Math.abs(o)}` });
  const ZONES = CITIES.map(([id, city]) => ({ id, city })).concat(UTC_ZONES);
  const TZ_RE = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/;
  const fmtCache = new Map();
  function fmt(tz) {
    if (!fmtCache.has(tz)) {
      fmtCache.set(tz, new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }));
    }
    return fmtCache.get(tz);
  }
  function validTz(tz) {
    if (tz === 'local') return true;
    if (typeof tz !== 'string' || tz.length > 40 || !TZ_RE.test(tz)) return false;
    try { fmt(tz); return true; } catch (e) { return false; }
  }
  function deviceTz() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; }
  }
  function zoneCity(tz) {
    const z = ZONES.find((x) => x.id === tz);
    if (z) return z.city;
    if (ALIASES[tz]) return ALIASES[tz];
    if (tz === 'UTC' || tz === 'Etc/GMT') return 'UTC';
    return String(tz || '').split('/').pop().replace(/_/g, ' ');
  }
  // Часы и минуты в поясе и «настенное» время как число (для разницы с местным)
  function wall(now, tz) {
    const p = {};
    for (const x of fmt(tz).formatToParts(new Date(now))) p[x.type] = Number(x.value);
    return { h: p.hour % 24, m: p.minute, t: Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) };
  }
  function normClocks(list) {
    if (!Array.isArray(list)) return DEF_CLOCKS.map((c) => ({ ...c }));
    return list.filter((c) => c && validTz(c.tz)).slice(0, CLOCKS_MAX)
      .map((c) => ({ tz: c.tz, style: pick(CLOCK_STYLES, c.style, 'classic') }));
  }
  /** Лица настенных часов: время, город и разница с местным временем; localTz — пояс того, кто смотрит */
  function worldFace(now, clocks, localTz) {
    const here = validTz(localTz) && localTz !== 'local' ? localTz : deviceTz();
    const base = wall(now, here);
    return normClocks(clocks).map((c) => {
      const tz = c.tz === 'local' ? here : c.tz;
      const w = wall(now, tz);
      const min = Math.round((w.t - base.t) / 60000);
      let diff = '';
      if (min) {
        const a = Math.abs(min);
        diff = `${min > 0 ? '+' : '−'}${Math.floor(a / 60) ? `${Math.floor(a / 60)} ч` : ''}${a % 60 ? `${Math.floor(a / 60) ? ' ' : ''}${a % 60} мин` : ''}`;
        const days = Math.round((Date.UTC(...ymd(w.t)) - Date.UTC(...ymd(base.t))) / 86400000);
        if (days > 0) diff += ' · завтра';
        if (days < 0) diff += ' · вчера';
      }
      return { style: c.style, tz, h: w.h, m: w.m, time: `${String(w.h).padStart(2, '0')}:${String(w.m).padStart(2, '0')}`, city: zoneCity(tz), diff };
    });
  }
  function ymd(t) { const d = new Date(t); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; }
  const DEF_CLOCKS = [{ tz: 'local', style: 'classic' }];

  const DEF = { light: 'day', bright: 3, wall: 'white', mat: 'plain', set: 'classic', pic: 'photo', picData: '', picSeed: '', clocks: DEF_CLOCKS };
  const SEED_RE = /^[A-Za-z0-9_-]{1,64}$/;
  /** Случайное фото для картины: по seed всегда одно и то же (у всех коллег), разные seed — разные фото */
  const photoUrl = (seed) => `https://picsum.photos/seed/${encodeURIComponent(String(seed || 'blocko'))}/480/320`;
  const PIC_MAX = 200000;
  const PIC_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

  function pick(list, id, def) {
    return list.some((x) => x.id === id) ? id : def;
  }

  function normCabinet(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const b = Math.round(Number(r.bright));
    const out = {
      light: pick(LIGHTS, r.light, DEF.light),
      bright: Number.isFinite(b) ? Math.min(5, Math.max(1, b)) : DEF.bright,
      wall: pick(WALLS, r.wall, DEF.wall),
      mat: pick(MATERIALS, r.mat, DEF.mat),
      set: pick(SETS, r.set, DEF.set),
      pic: pick(PICTURES, r.pic, DEF.pic),
      picData: '',
      picSeed: '',
      clocks: normClocks(r.clocks),
    };
    if (out.pic === 'photo' && typeof r.picSeed === 'string' && SEED_RE.test(r.picSeed)) out.picSeed = r.picSeed;
    if (out.pic === 'own') {
      const data = typeof r.picData === 'string' ? r.picData : '';
      if (data.length <= PIC_MAX && PIC_RE.test(data)) out.picData = data;
      else out.pic = DEF.pic;
    }
    return out;
  }

  function lightOf(cab) {
    const c = normCabinet(cab);
    const l = LIGHTS.find((x) => x.id === c.light);
    return { color: l.color, intensity: 0.25 + c.bright * 0.17 };
  }

  return { stickersOf, calendarFace, tasksFace, clockFace, LIGHTS, WALLS, MATERIALS, SETS, PICTURES, DEF, PIC_MAX, normCabinet, lightOf, photoUrl,
    CLOCK_STYLES, CLOCKS_MAX, ZONES, zoneCity, worldFace, deviceTz };
});
