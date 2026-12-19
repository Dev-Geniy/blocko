// Blocko Office: кабинет руководителя — стенды с цифрами проекта и логотип за спиной.
// Один файл на сайте (window.BlockoBossWall) и в тестах Node (tests/boss-wall.test.js).
// Только расчёты: что написать на стендах. Без DOM и базы.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoBossWall = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const DONE_RE = /готов|done|выполн|закрыт|complete/i;
  const DOING_RE = /в работе|в процессе|делаем|doing|in progress/i;
  const DAY = 86400000;
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const PLAN_MAX = 600;

  /** Время из Firestore (Timestamp, {seconds}), числа или строки ISO; нет — 0 */
  function ms(v) {
    if (!v) return 0;
    if (typeof v === 'number') return v;
    if (typeof v.toMillis === 'function') return v.toMillis();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    const t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }

  /** Колонки: «готово» — последняя колонка вкладки (если их больше одной) или по названию */
  function columns(board) {
    const cols = ((board && board.columns) || []).map((c) => ({ id: String(c.id), name: String(c.name || ''), space: String(c.spaceId || 'default') }));
    const last = {}, per = {};
    cols.forEach((c) => { last[c.space] = c.id; per[c.space] = (per[c.space] || 0) + 1; });
    return new Map(cols.map((c) => [c.id, { done: (last[c.space] === c.id && per[c.space] > 1) || DONE_RE.test(c.name), doing: DOING_RE.test(c.name) }]));
  }

  /**
   * Стенды кабинета руководителя: board, cards, now (мс).
   * summary — в работе, выполнено за 7 дней; специалистов с задачами в работе из всей команды; просрочено.
   * team — по людям (метка участника на задаче): направление (самый частый тег его задач — задачи и специальности
   *   у всех разные), в работе, выполнено за 7 дней и сколько из них в срок; выше — кто больше сделал.
   * «Выполнено» — карточка в колонке «Готово», изменённая за последние 7 дней; «в срок» — не позже дня срока.
   * plan — «План недели», его пишет руководитель.
   */
  function faces({ board, cards, now = Date.now() } = {}) {
    const cols = columns(board);
    const users = (board && board.users) || {};
    const tagName = new Map(((board && board.tags) || []).filter((t) => t && t.id).map((t) => [String(t.id), String(t.name || '')]));
    const today = dayKey(new Date(now));
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const from = start.getTime() - 6 * DAY;
    const sum = { doing: 0, open: 0, doneWeek: 0, overdue: 0, people: 0, team: 0 };
    const per = new Map();
    const person = (k) => {
      if (!per.has(k)) per.set(k, { name: String(users[k].name || 'Участник').slice(0, 40), doing: 0, open: 0, done: 0, onTime: 0, withDue: 0, tags: new Map() });
      return per.get(k);
    };
    for (const c of Array.isArray(cards) ? cards : []) {
      if (!c || c.archived || (c.type && c.type !== 'task')) continue;
      const col = cols.get(String(c.columnId));
      if (!col) continue;
      const tags = Array.isArray(c.tags) ? c.tags.map(String) : [];
      const who = tags.filter((t) => /^tag_user_/.test(t) && users[t.slice(9)]).map((t) => person(t.slice(9)));
      const topics = tags.filter((t) => !/^tag_user_/.test(t) && tagName.get(t));
      for (const p of who) for (const t of topics) p.tags.set(t, (p.tags.get(t) || 0) + 1);
      const due = /^\d{4}-\d{2}-\d{2}/.test(String(c.dueDate || '')) ? String(c.dueDate).slice(0, 10) : '';
      if (col.done) {
        const t = ms(c.updatedAt);
        if (!(t >= from && t <= now)) continue;
        sum.doneWeek++;
        const ok = due && dayKey(new Date(t)) <= due;
        for (const p of who) { p.done++; if (due) { p.withDue++; if (ok) p.onTime++; } }
        continue;
      }
      sum.open++;
      if (col.doing) sum.doing++;
      if (due && due < today) sum.overdue++;
      for (const p of who) { p.open++; if (col.doing) p.doing++; }
    }
    sum.team = Object.keys(users).length;
    sum.people = [...per.values()].filter((p) => p.doing > 0).length;
    const team = [...per.values()].filter((p) => p.open || p.done).map((p) => {
      const top = [...p.tags.entries()].sort((a, b) => b[1] - a[1] || tagName.get(a[0]).localeCompare(tagName.get(b[0]), 'ru'))[0];
      return { name: p.name, area: top ? tagName.get(top[0]).slice(0, 30) : '', doing: p.doing, open: p.open, done: p.done, onTime: p.withDue ? Math.round((p.onTime / p.withDue) * 100) : null };
    }).sort((a, b) => b.done - a.done || b.doing - a.doing || a.name.localeCompare(b.name, 'ru')).slice(0, 6);
    return { summary: sum, team, plan: normPlan(board && board.weekPlan) };
  }

  /** «План недели» из документа доски: текст до 600 знаков, кто и когда написал */
  function normPlan(v) {
    const o = v && typeof v === 'object' ? v : {};
    const text = String(o.text || '').replace(/\r/g, '').trim().slice(0, PLAN_MAX);
    return { text, by: String(o.by || '').slice(0, 60), at: ms(o.at) };
  }
  /** Строки плана: по строкам, «- » и «• » в начале убираются (на стенде свои точки), пустые пропускаются */
  const planLines = (text) => String(text || '').split('\n').map((l) => l.replace(/^\s*[-•*+]\s*/, '').trim()).filter(Boolean);

  /** Буквы для знака проекта: первые буквы двух первых слов (или две первые буквы) */
  function initials(name) {
    const w = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!w.length) return 'B';
    const s = w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2);
    return s.toUpperCase();
  }
  const httpsImg = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]{4,600}$/.test(u) ? u : '');
  /**
   * Логотип за спиной руководителя: картинка для кабинета (bossLogo), иначе логотип проекта с главной (look.logo),
   * иначе знак с буквами; название проекта всегда. Картинки — только https.
   */
  function logoFace(board) {
    const b = board || {};
    const name = String(b.title || b.name || '').trim().slice(0, 60) || 'Офис';
    const img = httpsImg(b.bossLogo) || httpsImg(b.look && b.look.logo);
    return { name, mark: initials(name), img };
  }

  /**
   * Книга на столике у дивана директора: ссылка, которая открывается по нажатию.
   * url — только https; title — подпись до 40 знаков; frame — открывать в окне офиса (если сайт разрешает), иначе в новой вкладке.
   */
  function bookLink(board) {
    const v = board && board.bossBook && typeof board.bossBook === 'object' ? board.bossBook : {};
    const url = httpsImg(v.url);
    let host = '';
    try { host = url ? new URL(url).hostname.replace(/^www\./, '') : ''; } catch (e) { host = ''; }
    return { url, title: String(v.title || '').replace(/\s+/g, ' ').trim().slice(0, 40) || host, frame: v.frame !== false };
  }

  /**
   * Часы на фасаде над входом: у каждого своё время (часы устройства). Если руководитель включил «время и название
   * по очереди» (officeClock.name), раз в 30 секунд на 6 секунд вместо времени — название проекта, с плавной сменой.
   * Возвращает: kind — 'time' | 'name', text, colon — горит ли двоеточие (мигает раз в секунду), a — прозрачность смены 0..1.
   */
  const CLOCK = { cycle: 30000, name: 6000, fade: 600 };
  function clockFace(board, now, h12) {
    const b = board || {};
    const name = String(b.title || b.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    const alt = !!(b.officeClock && b.officeClock.name) && !!name;
    const d = new Date(now);
    let h = d.getHours();
    if (h12) h = h % 12 || 12;
    const time = `${h12 ? h : String(h).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const colon = d.getMilliseconds() < 500;
    if (!alt) return { kind: 'time', text: time, colon, a: 1, alt: false };
    const t = ((now % CLOCK.cycle) + CLOCK.cycle) % CLOCK.cycle, at = CLOCK.cycle - CLOCK.name;
    const kind = t >= at ? 'name' : 'time';
    const edge = Math.min(Math.abs(t - at), t, CLOCK.cycle - t); // до ближайшей смены
    return { kind, text: kind === 'name' ? name : time, colon, a: Math.min(1, edge / CLOCK.fade), alt: true };
  }

  /**
   * Новогоднее оформление двора: каждый год само с 20 декабря по 15 января (по дате у зрителя).
   * Руководитель может выключить (officeNewYear: false); по умолчанию в сезон включено.
   */
  function newYearSeason(now) {
    const d = new Date(now), m = d.getMonth(), day = d.getDate();
    return (m === 11 && day >= 20) || (m === 0 && day <= 15);
  }
  function newYearOn(board, now) {
    if (board && board.officeNewYear === false) return false;
    return newYearSeason(now);
  }
  /** Какой год встречаем: в декабре — следующий, в январе — текущий */
  function newYearNumber(now) {
    const d = new Date(now);
    return d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();
  }

  return { faces, normPlan, planLines, initials, logoFace, bookLink, clockFace, CLOCK, newYearSeason, newYearOn, newYearNumber, ms, PLAN_MAX };
});
