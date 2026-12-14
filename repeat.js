// Повторяющиеся задачи: «каждый день», «по будням», «каждый понедельник», «1-го числа».
//
// Как работает: у задачи есть правило повтора (поле repeat). Когда задачу переносят в колонку
// «Готово» (последняя колонка вкладки или колонка с названием «Готово/Done/…»), рядом в первой
// колонке вкладки появляется такая же задача со следующим сроком. У новой задачи то же правило,
// поэтому цепочка продолжается сама.
//
// id следующей задачи предсказуем (rep_<серия>_<ГГГГММДД>): если двое одновременно перенесут
// задачу или её перенесут туда-обратно, копия не задвоится.
//
// Файл подключается на сайте (window.BlockoRepeat) и в тестах Node (module.exports).
// Такая же логика для сервера (Claude переносит карточку) — worker/src/repeat.js, тесты сверяют их.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoRepeat = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const KINDS = ['daily', 'weekdays', 'weekly', 'monthly'];
  const DONE_RE = /готов|done|заверш|выполн|closed|закрыт|complete/i;
  const DOW_EVERY = ['Каждое воскресенье', 'Каждый понедельник', 'Каждый вторник', 'Каждую среду', 'Каждый четверг', 'Каждую пятницу', 'Каждую субботу'];
  const DOW_WORDS = { 'понедельник': 1, 'вторник': 2, 'среду': 3, 'среда': 3, 'четверг': 4, 'пятницу': 5, 'пятница': 5, 'субботу': 6, 'суббота': 6, 'воскресенье': 0 };
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

  // ---- даты «ГГГГ-ММ-ДД» без часовых поясов (считаем в UTC, чтобы переход на летнее время не сдвигал день) ----
  function parseYmd(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function ymd(d) {
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  /** Сегодня по местному времени устройства — «ГГГГ-ММ-ДД» */
  function todayLocal(now) {
    const d = now || new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const addDays = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n));
  function shortDate(s) {
    const d = parseYmd(s);
    return d ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : '';
  }

  /** Правило повтора карточки или null */
  function rule(card) {
    if (!card || !KINDS.includes(card.repeat)) return null;
    const day = Number(card.repeatDay);
    return { kind: card.repeat, day: Number.isInteger(day) && day >= 1 && day <= 31 ? day : null };
  }

  /** Подпись: «Каждый понедельник», «Каждый месяц, 15-го» */
  function label(kind, due, day) {
    const d = parseYmd(due);
    if (kind === 'daily') return 'Каждый день';
    if (kind === 'weekdays') return 'По будням';
    if (kind === 'weekly') return d ? DOW_EVERY[d.getUTCDay()] : 'Каждую неделю';
    if (kind === 'monthly') {
      const n = day || (d && d.getUTCDate());
      return n ? `Каждый месяц, ${n}-го` : 'Каждый месяц';
    }
    return '';
  }

  /** Следующая дата после d по правилу */
  function step(kind, d, day) {
    if (kind === 'daily') return addDays(d, 1);
    if (kind === 'weekly') return addDays(d, 7);
    if (kind === 'weekdays') {
      let n = addDays(d, 1);
      while (n.getUTCDay() === 0 || n.getUTCDay() === 6) n = addDays(n, 1);
      return n;
    }
    if (kind === 'monthly') {
      const want = day || d.getUTCDate();
      const y = d.getUTCFullYear() + (d.getUTCMonth() === 11 ? 1 : 0);
      const m = (d.getUTCMonth() + 1) % 12;
      return new Date(Date.UTC(y, m, Math.min(want, daysIn(y, m))));
    }
    return null;
  }

  /**
   * Срок следующей задачи: шаг от старого срока (без срока — от сегодня);
   * если задачу закрыли с опозданием, пропускаем прошедшие даты — новая не будет сразу просроченной.
   */
  function next(r, due, today) {
    if (!r || !KINDS.includes(r.kind)) return '';
    const t = parseYmd(today) || parseYmd(todayLocal());
    let n = step(r.kind, parseYmd(due) || t, r.day);
    for (let i = 0; n < t && i < 4000; i++) n = step(r.kind, n, r.day);
    return ymd(n);
  }

  /** Первая дата по правилу, начиная с сегодня (для новой задачи без срока) */
  function first(kind, today, opts) {
    const t = parseYmd(today) || parseYmd(todayLocal());
    const o = opts || {};
    if (kind === 'weekly' && Number.isInteger(o.dow)) return ymd(addDays(t, (o.dow - t.getUTCDay() + 7) % 7));
    if (kind === 'weekdays') { let d = t; while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d = addDays(d, 1); return ymd(d); }
    if (kind === 'monthly' && o.day) {
      let y = t.getUTCFullYear(), m = t.getUTCMonth();
      if (Math.min(o.day, daysIn(y, m)) < t.getUTCDate()) { m++; if (m > 11) { m = 0; y++; } }
      return ymd(new Date(Date.UTC(y, m, Math.min(o.day, daysIn(y, m)))));
    }
    return ymd(t);
  }

  // ---- колонки: «Готово» — последняя колонка вкладки (если колонок больше одной) или по названию ----
  const spaceOf = (c) => (c && c.spaceId) || 'default';
  function isDoneColumn(columns, colId) {
    const list = Array.isArray(columns) ? columns : [];
    const col = list.find((c) => String(c.id) === String(colId));
    if (!col) return false;
    const same = list.filter((c) => spaceOf(c) === spaceOf(col));
    return (same.length > 1 && String(same[same.length - 1].id) === String(col.id)) || DONE_RE.test(col.name || '');
  }
  /** Куда класть следующую задачу: первая «не готовая» колонка той же вкладки */
  function startColumn(columns, colId) {
    const list = Array.isArray(columns) ? columns : [];
    const col = list.find((c) => String(c.id) === String(colId));
    if (!col) return null;
    const same = list.filter((c) => spaceOf(c) === spaceOf(col));
    return same.find((c) => !isDoneColumn(list, c.id)) || col;
  }

  function seriesId(card) {
    return String(card.repeatOf || card.id || 'card').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
  }

  /**
   * Следующая задача серии, когда карточку перенесли в «Готово».
   * Возвращает { id, card } или null, если повтора нет или колонка не «готовая».
   */
  function makeNext(card, columns, toColId, opts) {
    const r = rule(card);
    if (!r || (card.type && card.type !== 'task') || card.archived) return null;
    if (!isDoneColumn(columns, toColId)) return null;
    const o = opts || {};
    const due = next(r, card.dueDate, o.today);
    const target = startColumn(columns, toColId);
    if (!due || !target) return null;
    const id = `rep_${seriesId(card)}_${due.replace(/-/g, '')}`;
    const copy = {
      title: card.title || 'Без названия',
      description: card.description || '',
      tags: Array.isArray(card.tags) ? [...card.tags] : [],
      image: card.image || null,
      imageThumb: card.imageThumb || null,
      youtubeRaw: card.youtubeRaw || null,
      youtubeEmbed: card.youtubeEmbed || null,
      comments: [],
      author: o.author || card.author || null,
      dueDate: due,
      priority: card.priority || 'normal',
      storyPoints: card.storyPoints || null,
      // Подзадачи начинаются заново
      checklist: Array.isArray(card.checklist) ? card.checklist.map((i) => ({ ...i, isCompleted: false })) : [],
      columnId: target.id,
      order: Number.isInteger(o.order) ? o.order : 0,
      archived: false,
      repeat: r.kind,
      repeatOf: seriesId(card),
      createdAt: (o.now || new Date()).toISOString(),
    };
    if (r.day) copy.repeatDay = r.day;
    return { id, card: copy, column: target };
  }

  /**
   * «Умные слова» быстрого добавления: «каждый понедельник», «по будням», «1-го числа».
   * Возвращает { kind, day, dueDate, label, rest } или null; rest — текст без этих слов.
   */
  function parse(text, today) {
    let t = ' ' + String(text || '') + ' ';
    const end = '(?=[\\s.,!?])';
    const tries = [
      [new RegExp('\\s(?:каждый\\s+день|ежедневно)' + end, 'i'), () => ({ kind: 'daily' })],
      [new RegExp('\\s(?:по\\s+будням|в\\s+будни|каждый\\s+будний\\s+день)' + end, 'i'), () => ({ kind: 'weekdays' })],
      [new RegExp('\\s(?:каждый|каждую|каждое)\\s+(понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)' + end, 'i'),
        (m) => ({ kind: 'weekly', dow: DOW_WORDS[m[1].toLowerCase()] })],
      [new RegExp('\\s(?:каждую\\s+неделю|еженедельно)' + end, 'i'), () => ({ kind: 'weekly' })],
      [new RegExp('\\s(?:каждое\\s+|кажд(?:ого|ый\\s+месяц)\\s+)?(\\d{1,2})(?:-?го|-?е)?\\s+(?:числа|число)(?:\\s+каждого\\s+месяца)?' + end, 'i'),
        (m) => { const day = Number(m[1]); return day >= 1 && day <= 31 ? { kind: 'monthly', day } : null; }],
      [new RegExp('\\s(?:каждый\\s+месяц|ежемесячно)' + end, 'i'), () => ({ kind: 'monthly' })],
    ];
    for (const [re, fn] of tries) {
      const m = t.match(re);
      if (!m) continue;
      const r = fn(m);
      if (!r) continue;
      t = t.replace(re, ' ');
      const fixed = (r.kind === 'weekly' && Number.isInteger(r.dow)) || (r.kind === 'monthly' && r.day) || r.kind === 'weekdays';
      const dueDate = fixed ? first(r.kind, today, r) : '';
      return { kind: r.kind, day: r.day || null, dueDate, label: label(r.kind, dueDate, r.day), rest: t.replace(/\s{2,}/g, ' ').trim() };
    }
    return null;
  }

  return { KINDS, DONE_RE, rule, label, next, first, step, isDoneColumn, startColumn, seriesId, makeNext, parse, parseYmd, ymd, todayLocal, shortDate };
});
