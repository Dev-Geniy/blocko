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
    { id: 'meetings', name: 'Встречи и созвоны', short: 'Встречи', icon: 'calendar-clock', key: '5' },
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

  // ---------- заметки-листочки ----------
  // Хранятся одной строкой (как раньше, ≤ 20 000 знаков): листочки разделены строкой NOTE_SEP,
  // в листочке первая строка — заголовок, остальное — текст. Старые заметки без разделителя — один листочек.
  const NOTE_SEP = '\n━━━\n';
  const NOTES_MAX = 20000, NOTE_TITLE_MAX = 120;
  function parseNotes(str) {
    const raw = String(str || '');
    if (!raw.trim()) return [];
    return raw.split(NOTE_SEP).map((chunk) => {
      const i = chunk.indexOf('\n');
      const title = (i < 0 ? chunk : chunk.slice(0, i)).trim().slice(0, NOTE_TITLE_MAX);
      const text = i < 0 ? '' : chunk.slice(i + 1).replace(/\s+$/, '');
      return { title, text };
    }).filter((n) => n.title || n.text.trim());
  }
  function joinNotes(list) {
    const out = (Array.isArray(list) ? list : []).map((n) => ({ title: String((n && n.title) || '').replace(/\s+/g, ' ').trim().slice(0, NOTE_TITLE_MAX), text: String((n && n.text) || '').replace(/━━━/g, '———').replace(/\s+$/, '') }))
      .filter((n) => n.title || n.text.trim())
      .map((n) => (n.text ? `${n.title}\n${n.text}` : n.title));
    return out.join(NOTE_SEP).slice(0, NOTES_MAX);
  }
  /** Заголовок для листочка: свой или первая строка текста */
  function noteTitle(n) {
    if (n && n.title) return n.title;
    const first = String((n && n.text) || '').split('\n').map((l) => l.replace(/^\s*[•+]\s*/, '').trim()).find(Boolean);
    return first ? first.slice(0, 60) : 'Без названия';
  }
  /**
   * Список через «+»: «+ купить хлеб» в начале строки становится «  • купить хлеб».
   * Возвращает новый текст и где теперь курсор.
   */
  function bulletize(text, caret) {
    let pos = caret == null ? String(text).length : caret;
    const lines = String(text || '').split('\n');
    let at = 0;
    const out = lines.map((line) => {
      const m = /^(\s*)\+\s(.*)$/.exec(line);
      let res = line;
      if (m) {
        res = `  • ${m[2]}`;
        const diff = res.length - line.length;
        if (pos > at) pos += diff;
      }
      at += res.length + 1;
      return res;
    });
    return { text: out.join('\n'), caret: Math.max(0, pos) };
  }
  /** Enter в пункте списка: новый пункт; Enter в пустом пункте — конец списка. null — обычный Enter */
  function bulletEnter(text, caret) {
    const t = String(text || '');
    const start = t.lastIndexOf('\n', caret - 1) + 1;
    const line = t.slice(start, caret);
    const m = /^(\s*)•\s?(.*)$/.exec(line);
    if (!m) return null;
    if (!m[2].trim() && t.slice(caret, t.indexOf('\n', caret) < 0 ? t.length : t.indexOf('\n', caret)).trim() === '') {
      return { text: t.slice(0, start) + t.slice(caret), caret: start };
    }
    const ins = `\n${m[1]}• `;
    return { text: t.slice(0, caret) + ins + t.slice(caret), caret: caret + ins.length };
  }
  /** Ярлык закладки: адрес сайта, буква и цвет плитки */
  function linkFace(l) {
    let host = '';
    try { host = new URL(l.url).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
    const name = String((l && l.title) || host || '?');
    const letter = (name.match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase();
    let h = 0;
    for (const ch of host || name) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return { host, letter, hue: h };
  }

  // ---------- большой экран: доска, баннер или видео YouTube ----------
  const SCREEN_MODES = ['board', 'banner', 'video'];
  /** ID ролика из ссылки YouTube (watch, youtu.be, shorts, embed, live) или из самого ID */
  function ytId(input) {
    const s = String(input || '').trim();
    if (/^[\w-]{11}$/.test(s)) return s;
    let u;
    try { u = new URL(/^https?:/i.test(s) ? s : 'https://' + s); } catch (e) { return ''; }
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, '');
    let id = '';
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = u.searchParams.get('v') || '';
      const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/);
      if (!id && m) id = m[1];
    }
    return /^[\w-]{11}$/.test(id) ? id : '';
  }
  /** Настройки экрана из документа доски: только знакомые поля и безопасные ссылки */
  function normScreen(v) {
    const o = v && typeof v === 'object' ? v : {};
    const mode = SCREEN_MODES.includes(o.mode) ? o.mode : 'board';
    const image = typeof o.image === 'string' && /^https:\/\/[^\s"'<>]{4,600}$/.test(o.image) ? o.image : '';
    const video = ytId(o.video);
    if (mode === 'banner' && !image) return { mode: 'board', image: '', video };
    if (mode === 'video' && !video) return { mode: 'board', image, video: '' };
    return { mode, image, video };
  }
  /** Ролик по кругу без звука; list — несколько роликов подряд (плейлист), потом снова с первого */
  function ytEmbed(id, list) {
    const pl = Array.isArray(list) && list.length > 1 ? list.join(',') : id;
    return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${pl}&controls=0&modestbranding=1&playsinline=1&rel=0&iv_load_policy=3&disablekb=1`;
  }

  // ---------- плазма руководителя: слайды доска → баннер → видео → показатели ----------
  const PLASMA_SLIDES = ['board', 'banner', 'video', 'stats'];
  /** Показатели для слайда «Показатели»: руководитель выбирает, какие видны */
  const PLASMA_STATS = ['doing', 'doneWeek', 'overdue', 'open', 'people', 'team', 'plan'];
  const PLASMA_STATS_DEF = ['doing', 'doneWeek', 'overdue', 'people', 'team', 'plan'];
  const VIDEOS_MAX = 10;
  /**
   * Настройка плазмы из документа доски (bossScreen): какой слайд сейчас, баннер, список роликов, показатели.
   * Старый формат ({ mode, image, video }) читается так же: video — первый ролик списка.
   */
  function normPlasma(v) {
    const o = v && typeof v === 'object' ? v : {};
    const mode = PLASMA_SLIDES.includes(o.mode) ? o.mode : 'board';
    const image = typeof o.image === 'string' && /^https:\/\/[^\s"'<>]{4,600}$/.test(o.image) ? o.image : '';
    const raw = (Array.isArray(o.videos) ? o.videos : []).concat(o.video ? [o.video] : []);
    const videos = [...new Set(raw.map(ytId).filter(Boolean))].slice(0, VIDEOS_MAX);
    const stats = Array.isArray(o.stats) ? PLASMA_STATS.filter((k) => o.stats.includes(k)) : PLASMA_STATS_DEF.slice();
    return { mode, image, video: videos[0] || '', videos, stats };
  }
  /** Соседний слайд: dir = 1 — вправо, −1 — влево, по кругу */
  const plasmaStep = (mode, dir) => PLASMA_SLIDES[(PLASMA_SLIDES.indexOf(mode) + (dir < 0 ? PLASMA_SLIDES.length - 1 : 1)) % PLASMA_SLIDES.length];

  // релакс-экран в чилл-зоне: готовые ролики (первый — по умолчанию); свой ролик — любая ссылка YouTube
  const RELAX_VIDEOS = [
    { id: '-GJepBlWjKc', name: 'Горящий камин', note: 'Тёплый огонь и треск дров', icon: 'flame' },
    { id: 'jfKfPfyJRdk', name: 'Лофи-радио', note: 'Девушка за учёбой, круглосуточный эфир', icon: 'headphones' },
  ];
  /** ID ролика для релакс-экрана: выбранный в проекте или горящий камин */
  function relaxVideo(v) {
    const id = v && typeof v === 'object' ? ytId(v.video) : '';
    return id || RELAX_VIDEOS[0].id;
  }

  return {
    SCREEN_MODES, ytId, normScreen, ytEmbed, PLASMA_SLIDES, PLASMA_STATS, VIDEOS_MAX, normPlasma, plasmaStep, RELAX_VIDEOS, relaxVideo,
    NOTE_SEP, parseNotes, joinNotes, noteTitle, bulletize, bulletEnter, linkFace,
    LISTS, TOOLS, W_MIN, W_MAX, W_DEF, MAX_LINKS,
    keyAction, isTyping, normState, toggle, setWidth, widthOf, togglePin, visible,
    dayKey, teamToday, mineOf, mineCount, meetingsToday, meetingsCount, unread, mentionsIn, normLinks, addLink,
  };
});
