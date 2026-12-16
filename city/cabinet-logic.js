// Blocko Office: вещи на стене своего кабинета и «Обустроить кабинет».
//
// Один файл на сайте (window.BlockoCabinet) и в тестах Node (tests/cabinet-logic.test.js).
// Здесь только расчёты, без сцены и базы. Данные берутся из окон верхней панели, своих копий нет:
// - листочки — строки из окна «Заметки» (users/{uid}/office/desk, поле notes);
// - доска «Мои задачи» — тот же список, что в шторке «Мои задачи»;
// - часы — тот же учёт рабочего дня;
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
    { id: 'sea', name: 'Море', colors: [0x7dd3fc, 0x0369a1, 0xfde68a] },
    { id: 'mountains', name: 'Горы', colors: [0xbae6fd, 0x475569, 0xf8fafc] },
    { id: 'forest', name: 'Лес', colors: [0xd9f99d, 0x166534, 0x365314] },
    { id: 'city', name: 'Город', colors: [0xfbcfe8, 0x312e81, 0xfde047] },
    { id: 'abstract', name: 'Абстракция', colors: [0xfca5a5, 0x6366f1, 0xfacc15] },
    { id: 'own', name: 'Своя картинка', colors: [0xe5e7eb, 0x9ca3af, 0x6b7280] },
  ];
  const DEF = { light: 'day', bright: 3, wall: 'white', mat: 'plain', set: 'classic', pic: 'sea', picData: '' };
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
    };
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

  return { stickersOf, calendarFace, tasksFace, clockFace, LIGHTS, WALLS, MATERIALS, SETS, PICTURES, DEF, PIC_MAX, normCabinet, lightOf };
});
