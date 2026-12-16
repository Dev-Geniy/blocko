// Blocko Office: шапка со шторками. Пять списков («Чат», «Онлайн», «Задачи команды на сегодня»,
// «Мои задачи», «Встречи сегодня») и четыре окна справа («Заметки», «Закладки», «Календарь», «Слайды»).
//
// Один файл на сайте (window.BlockoCityDrawers) и в тестах Node (tests/city-drawers.test.js).
// Здесь только расчёты: какие шторки открыты, горячие клавиши, что показать в списках. Без DOM и базы.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoCityDrawers = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const LISTS = [
    { id: 'chat', name: 'Чат', short: 'Чат', icon: 'message-circle', key: '1' },
    { id: 'online', name: 'Онлайн', short: 'Онлайн', icon: 'users', key: '2' },
    { id: 'team', name: 'Задачи команды на сегодня', short: 'Команда', icon: 'list-checks', key: '3' },
    { id: 'mine', name: 'Мои задачи', short: 'Мои', icon: 'user-check', key: '4' },
    { id: 'meetings', name: 'Встречи сегодня', short: 'Встречи', icon: 'calendar-clock', key: '5' },
  ];
  const TOOLS = [
    { id: 'notes', name: 'Заметки', icon: 'sticky-note', key: 'N' },
    { id: 'bookmarks', name: 'Закладки', icon: 'bookmark', key: 'B' },
    { id: 'calendar', name: 'Календарь', icon: 'calendar-days', key: 'K' },
    { id: 'slides', name: 'Слайды последней презентации', icon: 'presentation', key: 'P' },
  ];
  const LIST_IDS = LISTS.map((l) => l.id);
  const W_MIN = 260, W_MAX = 560, W_DEF = 320;
  const MAX_LINKS = 50;
  const DONE_RE = /готов|done|выполн|закрыт|complete/i;
  const DOING_RE = /в работе|в процессе|делаем|doing|in progress/i;

  // ---------- клавиши ----------
  function keyAction(e) {
    if (!e || e.ctrlKey || e.metaKey || e.altKey) return null;
    const code = String(e.code || '');
    const d = /^(?:Digit|Numpad)([1-5])$/.exec(code);
    if (d) return { type: 'list', id: LISTS[Number(d[1]) - 1].id };
    const t = TOOLS.find((x) => code === `Key${x.key}`);
    if (t) return { type: 'tool', id: t.id };
    if (code === 'Space') return { type: 'space' };
    return null;
  }
  const isTyping = (el) => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || '') || el.isContentEditable === true);

  // ---------- какие шторки открыты ----------
  const clampW = (w) => Math.max(W_MIN, Math.min(W_MAX, Math.round(w)));
  function normState(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const ids = (a) => (Array.isArray(a) ? a : []).filter((x, i, arr) => LIST_IDS.includes(x) && arr.indexOf(x) === i);
    const open = ids(r.open);
    const pinned = ids(r.pinned).filter((x) => open.includes(x));
    const widths = {};
    if (r.widths && typeof r.widths === 'object') {
      for (const id of LIST_IDS) {
        const w = r.widths[id];
        if (typeof w === 'number' && Number.isFinite(w) && w >= W_MIN && w <= W_MAX) widths[id] = Math.round(w);
      }
    }
    return { open, pinned, widths };
  }
  function toggle(st, id, opts) {
    if (!LIST_IDS.includes(id)) return st;
    if (st.open.includes(id)) return { ...st, open: st.open.filter((x) => x !== id), pinned: st.pinned.filter((x) => x !== id) };
    const single = !!(opts && opts.single);
    return { ...st, open: single ? [id] : [...st.open, id], pinned: single ? [] : st.pinned };
  }
  const setWidth = (st, id, w) => (LIST_IDS.includes(id) ? { ...st, widths: { ...st.widths, [id]: clampW(Number(w) || W_DEF) } } : st);
  const widthOf = (st, id) => st.widths[id] || W_DEF;
  function togglePin(st, id) {
    if (!st.open.includes(id)) return st;
    return { ...st, pinned: st.pinned.includes(id) ? st.pinned.filter((x) => x !== id) : [...st.pinned, id] };
  }
  /** Что видно: всё открытое; когда спрятано пробелом — только шторки с булавкой, маленькие */
  const visible = (st, hidden) => st.open.filter((id) => !hidden || st.pinned.includes(id)).map((id) => ({ id, compact: !!hidden }));

  // ---------- задачи ----------
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dueDay = (due) => (/^\d{4}-\d{2}-\d{2}/.test(String(due || '')) ? String(due).slice(0, 10) : '');

  function columnsOf(board) {
    const cols = ((board && board.columns) || []).map((c) => ({ id: String(c.id), name: String(c.name || ''), space: String(c.spaceId || 'default') }));
    const last = {}, perSpace = {};
    cols.forEach((c) => { last[c.space] = c.id; perSpace[c.space] = (perSpace[c.space] || 0) + 1; });
    const byId = new Map(cols.map((c) => [c.id, { ...c, done: (last[c.space] === c.id && perSpace[c.space] > 1) || DONE_RE.test(c.name) }]));
    return byId;
  }
  function liveCards(board, cards) {
    const cols = columnsOf(board);
    const users = (board && board.users) || {};
    return (Array.isArray(cards) ? cards : []).filter((c) => c && !c.archived).map((c) => {
      const col = cols.get(String(c.columnId));
      const tags = Array.isArray(c.tags) ? c.tags : [];
      return {
        id: String(c.id), title: String(c.title || 'Без названия'), col: col ? col.name : '', done: !!(col && col.done),
        doing: !!(col && DOING_RE.test(col.name)), day: dueDay(c.dueDate), due: c.dueDate || '', order: Number(c.order) || 0, tags,
        people: tags.filter((t) => /^tag_user_/.test(t)).map((t) => users[t.slice(9)]).filter(Boolean).map((u) => String(u.name || 'Участник')).slice(0, 4),
      };
    }).filter((c) => !c.done);
  }
  // со временем — по времени, на весь день — после них
  const dueSort = (c) => (String(c.due).length > 10 ? String(c.due) : `${c.day}T99`);
  const byDueThenOrder = (a, b) => dueSort(a).localeCompare(dueSort(b)) || a.order - b.order;
  const strip = ({ tags, done, doing, order, ...rest }) => rest;

  function teamToday(board, cards, day) {
    const list = liveCards(board, cards);
    const due = list.filter((c) => c.day === day).sort(byDueThenOrder);
    const dueIds = new Set(due.map((c) => c.id));
    const doing = list.filter((c) => c.doing && !dueIds.has(c.id)).sort((a, b) => a.order - b.order);
    return { due: due.map(strip), doing: doing.map(strip), count: due.length + doing.length };
  }

  function mineOf(board, cards, uid, myName, day) {
    const mine = new Set([`tag_user_${uid}`, ...((board && board.tags) || []).filter((t) => myName && t && t.name === myName).map((t) => t.id)]);
    const rank = { overdue: 0, today: 1, later: 2, '': 3 };
    return liveCards(board, cards).filter((c) => c.tags.some((t) => mine.has(t))).map((c) => ({
      ...strip(c), when: !c.day ? '' : c.day < day ? 'overdue' : c.day === day ? 'today' : 'later',
    })).sort((a, b) => rank[a.when] - rank[b.when] || dueSort(a).localeCompare(dueSort(b)));
  }
  const mineCount = (list) => list.filter((c) => c.when === 'overdue' || c.when === 'today').length;

  // ---------- встречи из Планера ----------
  const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  function meetingsToday(items, day, nowMin) {
    return (Array.isArray(items) ? items : []).filter((i) => i && i.date === day && toMin(i.timeStart) !== null).map((i) => {
      const s = toMin(i.timeStart);
      let e = toMin(i.timeEnd);
      if (e === null || e <= s) e = 24 * 60; // до конца дня (ночная смена)
      return { id: String(i.id || ''), title: String(i.title || 'Событие'), start: i.timeStart, end: i.timeEnd || '', state: nowMin >= e ? 'past' : nowMin >= s ? 'now' : 'next' };
    }).sort((a, b) => toMin(a.start) - toMin(b.start));
  }
  const meetingsCount = (list) => list.filter((m) => m.state !== 'past').length;

  // ---------- чат ----------
  const unread = (msgs, lastRead, uid) => (Array.isArray(msgs) ? msgs : []).filter((m) => m && m.ts > (lastRead || 0) && m.uid !== uid).length;
  function mentionsIn(text, users, uid) {
    const out = [];
    Object.entries(users || {}).forEach(([id, u]) => {
      const name = String((u && u.name) || '').trim();
      if (name.length >= 2 && id !== uid && String(text).includes(`@${name}`)) out.push(id);
    });
    return out.slice(0, 20);
  }

  // ---------- закладки ----------
  function cleanUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
    try {
      const u = new URL(s);
      if (!/^https?:$/.test(u.protocol) || !u.hostname || s.length > 2000) return '';
      return u.href;
    } catch (e) { return ''; }
  }
  function normLinks(list) {
    return (Array.isArray(list) ? list : []).filter((l) => l && typeof l === 'object').map((l) => ({ title: String(l.title || '').slice(0, 120), url: cleanUrl(l.url) }))
      .filter((l) => l.url).slice(0, MAX_LINKS);
  }
  function addLink(list, title, url) {
    const cur = normLinks(list);
    if (cur.length >= MAX_LINKS) return { list: cur, error: `Закладок уже ${MAX_LINKS}. Удалите ненужную.` };
    const clean = cleanUrl(url);
    if (!clean) return { list: cur, error: 'Нужен адрес сайта, например example.com.' };
    // без названия — имя сайта
    const name = String(title || '').trim().slice(0, 120) || new URL(clean).hostname;
    return { list: [...cur, { title: name, url: clean }], error: '' };
  }

  return {
    LISTS, TOOLS, W_MIN, W_MAX, W_DEF, MAX_LINKS,
    keyAction, isTyping, normState, toggle, setWidth, widthOf, togglePin, visible,
    dayKey, teamToday, mineOf, mineCount, meetingsToday, meetingsCount, unread, mentionsIn, normLinks, addLink,
  };
});
