// =====================================================================
// Blocko — окно «Задачи» на главной (вместо отдельной страницы my-tasks.html).
//
// Один источник данных для «пульса» над приветствием и для окна: карточки всех
// облачных проектов пользователя и офлайн-проектов этого устройства.
// Разделы окна:
//   «Мои»          — карточки с личным тегом (tag_user_<uid>, у старых досок — тег с именем);
//   «Срочные»      — срок меньше суток или просрочено, во всех проектах;
//   «Со сроком»    — всё, где стоит срок;
//   «Все»          — все открытые карточки.
// «Выполнено» — последняя колонка вкладки (если в ней больше одной колонки) или колонка «Готово».
// Окно открывается из пульса, меню «Инструменты» и по ссылке index.html?tasks=mine|urgent|dated|all.
//
// Зависит от index.html: db, onlineBoards, getLocalBoards, currentUser, esc, safeUrl, initialsAvatar, lucide.
// =====================================================================
(function () {
  'use strict';

  const DAY = 864e5;
  const TTL = 3 * 60 * 1000;
  const DONE_RE = /готов|done|заверш|выполн|closed|закрыт|complete/i;
  const PRIO = {
    critical: ['Критичный', 'bg-rose-500', 'text-rose-600 dark:text-rose-400'],
    high: ['Высокий', 'bg-amber-500', 'text-amber-600 dark:text-amber-400'],
    normal: ['Обычный', 'bg-gray-300 dark:bg-gray-600', ''],
    low: ['Низкий', 'bg-sky-500', 'text-sky-600 dark:text-sky-400'],
  };
  const PRIO_ORDER = ['critical', 'high', 'normal', 'low'];
  const SCOPES = [
    ['mine', 'Мои', 'user-round'],
    ['urgent', 'Срочные', 'alarm-clock'],
    ['dated', 'Со сроком', 'calendar-clock'],
    ['all', 'Все', 'layers'],
  ];
  const BUCKETS = [
    ['overdue', 'Просрочено', 'text-rose-600 dark:text-rose-400'],
    ['today', 'Сегодня', 'text-amber-600 dark:text-amber-400'],
    ['tomorrow', 'Завтра', ''],
    ['week', 'На этой неделе', ''],
    ['later', 'Позже', ''],
    ['none', 'Без срока', ''],
  ];

  const $ = (id) => document.getElementById(id);
  const me = () => (typeof currentUser !== 'undefined' && currentUser ? currentUser : null);
  const myId = () => (me() ? me().id : null);
  const icon = (n, c = '') => `<i data-lucide="${n}" class="${c}"></i>`;
  const icons = (root) => { if (typeof lucide !== 'undefined') lucide.createIcons({ root }); };
  const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c; };
  const stripMd = (t) => String(t || '').replace(/<[^>]+>/g, ' ').replace(/(\*\*|__)(.*?)\1/g, '$2').replace(/(\*|_)(.*?)\1/g, '$2').replace(/\[[ x]\] /g, '• ').replace(/[#>`]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim();
  const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------
  // Данные
  // ---------------------------------------------------------------
  /** Срок: «2026-12-09» — конец дня по местному времени; дата со временем — как есть */
  function dueTime(due) {
    if (!due) return null;
    const s = String(due);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59).getTime(); }
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : t;
  }
  const hasTime = (due) => !!due && !/^\d{4}-\d{2}-\d{2}$/.test(String(due));

  function normalizeBoard(board, boardId, cards, isLocal) {
    const uid = myId();
    const myName = (me() && me().name) || '';
    const cols = (board.columns || []).map((c) => ({ id: String(c.id), name: c.name || '', space: c.spaceId || 'default' }));
    const last = {}, perSpace = {};
    cols.forEach((c) => { last[c.space] = c.id; perSpace[c.space] = (perSpace[c.space] || 0) + 1; });
    const colById = new Map(cols.map((c) => [c.id, c]));
    const isDone = (c) => !!c && ((last[c.space] === c.id && perSpace[c.space] > 1) || DONE_RE.test(c.name));
    const myTags = new Set([`tag_user_${uid}`, ...(board.tags || []).filter((t) => myName && t.name === myName).map((t) => t.id)]);
    const users = board.users || {};
    const out = [];
    cards.forEach((card) => {
      if (!card || card.archived) return;
      const col = colById.get(String(card.columnId));
      const tags = Array.isArray(card.tags) ? card.tags : [];
      const people = tags.filter((t) => /^tag_user_/.test(t)).map((t) => users[t.slice(9)]).filter(Boolean).slice(0, 4)
        .map((u) => ({ name: u.name || 'Участник', avatar: safeUrl(u.customAvatar) || safeUrl(u.avatar) || '' }));
      const cl = Array.isArray(card.checklist) && card.checklist.length ? { done: card.checklist.filter((i) => i && i.isCompleted).length, all: card.checklist.length } : null;
      out.push({
        id: String(card.id), title: String(card.title || 'Без названия'), desc: stripMd(card.description).slice(0, 220),
        boardId, boardTitle: board.title || 'Проект', isLocal, col: col ? col.name : '', done: isDone(col),
        due: dueTime(card.dueDate), dueHasTime: hasTime(card.dueDate), priority: PRIO[card.priority] ? card.priority : 'normal',
        cl, mine: tags.some((t) => myTags.has(t)), people,
      });
    });
    return out;
  }

  const D = { cards: null, ts: 0, key: '', skipped: 0, loading: null, waitBoards: false };

  function boardsList() { return ((typeof onlineBoards !== 'undefined' ? onlineBoards : []) || []).filter(Boolean); }

  /** Все карточки (кэш 3 минуты в памяти и в sessionStorage) */
  async function collect(force) {
    if (!myId()) return [];
    const boards = boardsList();
    const key = boards.map((b) => b.id).sort().join(',');
    const store = `blocko_tasks_${myId()}`;
    if (!force && D.cards && D.key === key && Date.now() - D.ts < TTL) return D.cards;
    if (!force && !D.cards) {
      try {
        const c = JSON.parse(sessionStorage.getItem(store) || 'null');
        if (c && c.key === key && Date.now() - c.ts < TTL && Array.isArray(c.cards)) { Object.assign(D, { cards: c.cards, ts: c.ts, key, skipped: c.skipped || 0 }); return D.cards; }
      } catch (e) { /* нет кэша */ }
    }
    if (D.loading) return D.loading;
    D.loading = (async () => {
      const all = [];
      let skipped = 0;
      await Promise.all(boards.map(async (board) => {
        try {
          const snap = await db.collection('boards').doc(board.id).collection('cards').where('archived', '==', false).get();
          const legacy = (board.columns || []).flatMap((c) => (c.cards || []).map((x) => ({ ...x, columnId: String(c.id) })));
          all.push(...normalizeBoard(board, board.id, [...legacy, ...snap.docs.map((d) => ({ id: d.id, ...d.data() }))], false));
        } catch (e) { skipped++; /* доска с паролем без недавнего ввода */ }
      }));
      try {
        const local = (typeof getLocalBoards === 'function' ? getLocalBoards() : {}) || {};
        Object.values(local).forEach((b) => {
          if (!b || !b.id) return;
          const cards = (b.columns || []).flatMap((c) => (c.cards || []).map((x) => ({ ...x, columnId: String(c.id) })));
          all.push(...normalizeBoard(b, b.id, cards, true));
        });
      } catch (e) { /* повреждённые локальные данные */ }
      Object.assign(D, { cards: all, ts: Date.now(), key, skipped });
      try { sessionStorage.setItem(store, JSON.stringify({ ts: D.ts, key, skipped, cards: all })); } catch (e) { /* переполнено */ }
      return all;
    })();
    try { return await D.loading; } finally { D.loading = null; }
  }

  // ---------------------------------------------------------------
  // Фильтры
  // ---------------------------------------------------------------
  function dayBounds() {
    const n = new Date();
    const endToday = new Date(n.getFullYear(), n.getMonth(), n.getDate(), 23, 59, 59, 999).getTime();
    return { now: Date.now(), endToday, endTomorrow: endToday + DAY, endWeek: endToday + 7 * DAY };
  }
  function bucketOf(c, b) {
    if (!c.due) return 'none';
    if (c.due < b.now) return 'overdue';
    if (c.due <= b.endToday) return 'today';
    if (c.due <= b.endTomorrow) return 'tomorrow';
    if (c.due <= b.endWeek) return 'week';
    return 'later';
  }
  const inScope = (c, scope, b) => (scope === 'mine' ? c.mine : scope === 'urgent' ? !!c.due && c.due - b.now < DAY : scope === 'dated' ? !!c.due : true);

  function dueText(c, b) {
    if (!c.due) return null;
    const diff = c.due - b.now;
    const d = new Date(c.due);
    const time = c.dueHasTime ? d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
    if (diff < 0) {
      const days = Math.floor(-diff / DAY);
      return { text: days >= 1 ? `просрочено ${days} ${plural(days, 'день', 'дня', 'дней')}` : 'просрочено', tone: 'red' };
    }
    if (diff < DAY) {
      const h = Math.floor(diff / 36e5);
      return { text: h < 1 ? `через ${Math.max(1, Math.round(diff / 6e4))} мин` : `через ${h} ч`, tone: 'amber' };
    }
    if (c.due <= b.endTomorrow) return { text: `завтра${time ? `, ${time}` : ''}`, tone: 'gray' };
    return { text: d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' }) + (time ? `, ${time}` : ''), tone: 'gray' };
  }

  // ---------------------------------------------------------------
  // Окно
  // ---------------------------------------------------------------
  const S = { open: false, scope: 'mine', bucket: 'all', project: 'all', q: '', showDone: false, group: 'due', full: false, limit: 90, pushed: false, lastFocus: null };
  try { const saved = JSON.parse(localStorage.getItem('blocko_tasks_view') || '{}'); if (saved.group === 'project') S.group = 'project'; if (saved.full === true) S.full = true; } catch (e) { /* нет настроек */ }
  const saveView = () => { try { localStorage.setItem('blocko_tasks_view', JSON.stringify({ group: S.group, full: S.full })); } catch (e) { /* приватный режим */ } };

  function ensureDom() {
    if ($('tasksHub')) return;
    const css = document.createElement('style');
    css.textContent = `
      #tasksHub{position:fixed;inset:0;z-index:950;display:flex;align-items:center;justify-content:center;padding:16px}
      #tasksHub[hidden]{display:none}
      #tasksHub .th-back{position:absolute;inset:0;background:rgba(3,7,18,.55);backdrop-filter:blur(10px) saturate(120%);-webkit-backdrop-filter:blur(10px) saturate(120%);opacity:0;transition:opacity .25s ease}
      #tasksHub.on .th-back{opacity:1}
      #tasksHub .th-box{position:relative;width:min(1180px,100%);height:min(88vh,980px);display:flex;flex-direction:column;border-radius:28px;overflow:hidden;opacity:0;transform:translateY(14px) scale(.98);transition:opacity .25s ease,transform .3s cubic-bezier(.2,.7,.2,1),width .35s cubic-bezier(.2,.7,.2,1),height .35s cubic-bezier(.2,.7,.2,1),border-radius .35s}
      #tasksHub.on .th-box{opacity:1;transform:none}
      #tasksHub.full{padding:0}
      #tasksHub.full .th-box{width:100%;height:100%;border-radius:0}
      @media (max-width:640px){#tasksHub{padding:0;align-items:flex-end}#tasksHub .th-box{height:94dvh;border-radius:24px 24px 0 0;transform:translateY(40px)}#tasksHub.full .th-box{height:100dvh}}
      .th-card{transition:transform .2s ease,box-shadow .2s ease,border-color .2s ease}
      .th-card:hover{transform:translateY(-2px)}
      .th-in{animation:thIn .35s cubic-bezier(.2,.7,.2,1) both}
      @keyframes thIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
      .th-sk{background:linear-gradient(90deg,rgba(148,163,184,.10),rgba(148,163,184,.22),rgba(148,163,184,.10));background-size:200% 100%;animation:thSk 1.2s linear infinite}
      @keyframes thSk{to{background-position:-200% 0}}
      #thProject{color-scheme:light}.dark #thProject{color-scheme:dark}
      @media (prefers-reduced-motion:reduce){#tasksHub .th-back,#tasksHub .th-box,.th-card{transition:none}.th-in,.th-sk{animation:none}}
    `;
    document.head.appendChild(css);
    const el = document.createElement('div');
    el.id = 'tasksHub';
    el.hidden = true;
    el.innerHTML = `
      <div class="th-back" data-close></div>
      <div class="th-box bg-gray-50 dark:bg-gray-950 border border-gray-200/80 dark:border-gray-800 shadow-2xl shadow-black/40" role="dialog" aria-modal="true" aria-labelledby="thTitle">
        <header class="flex-none px-4 sm:px-6 pt-4 sm:pt-5 pb-3 bg-white/80 dark:bg-gray-900/70 backdrop-blur-xl border-b border-gray-200/80 dark:border-gray-800">
          <div class="flex items-center gap-3">
            <span class="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white flex items-center justify-center flex-none shadow-lg shadow-indigo-600/25">${icon('list-checks', 'w-5 h-5')}</span>
            <div class="min-w-0 flex-1">
              <h2 id="thTitle" class="text-lg font-extrabold tracking-tight leading-tight">Задачи</h2>
              <p id="thSub" class="text-xs text-gray-500 dark:text-gray-400 truncate">Собираем задачи из ваших проектов…</p>
            </div>
            <button type="button" id="thRefresh" class="bl-icon-btn" title="Обновить" aria-label="Обновить">${icon('refresh-cw', 'w-[18px] h-[18px]')}</button>
            <button type="button" id="thFull" class="bl-icon-btn hidden sm:inline-flex" title="Во весь экран" aria-label="Во весь экран">${icon('maximize-2', 'w-[18px] h-[18px]')}</button>
            <button type="button" data-close class="bl-icon-btn" title="Закрыть (Esc)" aria-label="Закрыть">${icon('x', 'w-5 h-5')}</button>
          </div>
          <div class="mt-4 flex flex-col lg:flex-row lg:items-center gap-2.5">
            <div id="thScopes" class="flex gap-1 p-1 rounded-xl bg-gray-100 dark:bg-gray-800/70 overflow-x-auto hide-scroll flex-none" role="tablist" aria-label="Какие задачи"></div>
            <div class="flex gap-2 flex-1 min-w-0">
              <label class="relative flex-1 min-w-0"><span class="sr-only">Поиск</span>
                ${icon('search', 'w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400')}
                <input id="thSearch" type="search" placeholder="Найти задачу  /" class="w-full h-10 pl-9 pr-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:text-white">
              </label>
              <label class="relative w-40 sm:w-52 flex-none"><span class="sr-only">Проект</span>
                <select id="thProject" class="w-full h-10 pl-3 pr-8 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-sm outline-none focus:border-indigo-500 appearance-none dark:text-white truncate"></select>
                ${icon('chevrons-up-down', 'w-4 h-4 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none')}
              </label>
            </div>
          </div>
          <div class="mt-2.5 flex items-center gap-2">
            <div id="thBuckets" class="flex gap-1.5 overflow-x-auto hide-scroll min-w-0" aria-label="Срок"></div>
            <div class="ml-auto flex items-center gap-3 flex-none">
              <label class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 cursor-pointer select-none" title="Показать выполненные"><input id="thDone" type="checkbox" class="accent-indigo-600"><span class="hidden sm:inline">Выполненные</span><span class="sm:hidden">Готовые</span></label>
              <div class="flex p-0.5 rounded-lg bg-gray-100 dark:bg-gray-800/70" role="radiogroup" aria-label="Группировка">
                <button type="button" data-group="due" class="h-7 px-2.5 rounded-md text-[11px] font-semibold" title="По сроку">${icon('calendar', 'w-3.5 h-3.5')}</button>
                <button type="button" data-group="project" class="h-7 px-2.5 rounded-md text-[11px] font-semibold" title="По проектам">${icon('folder', 'w-3.5 h-3.5')}</button>
              </div>
            </div>
          </div>
        </header>
        <div id="thBody" class="flex-1 overflow-y-auto px-4 sm:px-6 py-5" aria-live="polite"></div>
      </div>`;
    document.body.appendChild(el);
    icons(el);
    bind(el);
  }

  function bind(el) {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { close(); return; }
      const sc = e.target.closest('[data-scope]');
      if (sc) { S.scope = sc.dataset.scope; S.bucket = 'all'; S.limit = 90; render(); updateUrl(); $('thBody').scrollTop = 0; return; }
      const bk = e.target.closest('[data-bucket]');
      if (bk) { S.bucket = bk.dataset.bucket; S.limit = 90; render(); $('thBody').scrollTop = 0; return; }
      const gr = e.target.closest('[data-group]');
      if (gr) { S.group = gr.dataset.group; saveView(); render(); return; }
      if (e.target.closest('#thMore')) { S.limit += 120; render(); return; }
      if (e.target.closest('#thReset')) { S.q = ''; S.project = 'all'; S.bucket = 'all'; $('thSearch').value = ''; render(); return; }
      const go = e.target.closest('[data-go-scope]');
      if (go) { S.scope = go.dataset.goScope; S.bucket = 'all'; render(); updateUrl(); }
    });
    $('thSearch').addEventListener('input', (e) => { S.q = e.target.value.trim().toLowerCase(); S.limit = 90; render(); });
    $('thProject').addEventListener('change', (e) => { S.project = e.target.value; S.limit = 90; render(); });
    $('thDone').addEventListener('change', (e) => { S.showDone = e.target.checked; render(); });
    $('thRefresh').addEventListener('click', () => load(true));
    $('thFull').addEventListener('click', () => { S.full = !S.full; saveView(); applyFull(); });
    document.addEventListener('keydown', (e) => {
      if (!S.open) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === '/' && document.activeElement !== $('thSearch')) { e.preventDefault(); $('thSearch').focus(); return; }
      if (e.key === 'Tab') trapFocus(e);
    });
    window.addEventListener('popstate', () => { if (S.open && !new URLSearchParams(location.search).get('tasks')) { S.pushed = false; close(true); } });
  }

  function trapFocus(e) {
    const box = $('tasksHub').querySelector('.th-box');
    const f = [...box.querySelectorAll('a[href],button:not([disabled]),input,select')].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function applyFull() {
    $('tasksHub').classList.toggle('full', S.full);
    const b = $('thFull');
    b.innerHTML = icon(S.full ? 'minimize-2' : 'maximize-2', 'w-[18px] h-[18px]');
    b.title = S.full ? 'Окном' : 'Во весь экран';
    icons(b);
  }

  function updateUrl() {
    try {
      const u = new URL(location.href);
      u.searchParams.set('tasks', S.scope);
      if (!S.pushed && !S.fromUrl) { history.pushState({ tasksHub: true }, '', u); S.pushed = true; } else history.replaceState({ tasksHub: true }, '', u);
    } catch (e) { /* file:// и старые браузеры */ }
  }

  function skeleton() {
    $('thBody').innerHTML = `<div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">${Array.from({ length: 9 }, () => '<div class="h-[132px] rounded-2xl th-sk"></div>').join('')}</div>`;
  }

  async function load(force) {
    if (!myId()) return;
    if (!D.cards || force) skeleton();
    const btn = $('thRefresh');
    btn.classList.add('is-busy');
    try {
      await collect(force);
      if (force && window.BlockoHome && BlockoHome.renderPulseFrom) BlockoHome.renderPulseFrom(D.cards);
      render();
    } catch (e) {
      $('thBody').innerHTML = `<div class="text-center py-16"><p class="font-semibold">Не удалось загрузить задачи</p><p class="text-sm text-gray-500 mt-1">Проверьте интернет и нажмите «Обновить».</p></div>`;
    } finally { btn.classList.remove('is-busy'); }
  }

  function render() {
    if (!S.open) return;
    const cards = D.cards;
    if (!cards) { skeleton(); return; }
    const b = dayBounds();
    const open = cards.filter((c) => !c.done);
    // Разделы и их счётчики (по открытым задачам)
    $('thScopes').innerHTML = SCOPES.map(([k, l, ic]) => {
      const n = open.filter((c) => inScope(c, k, b)).length;
      const on = S.scope === k;
      const hot = k === 'urgent' && n && !on;
      return `<button type="button" role="tab" aria-selected="${on}" data-scope="${k}" class="flex-none inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-colors ${on ? 'bg-white dark:bg-gray-900 shadow-sm text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'}">${icon(ic, `w-3.5 h-3.5 ${hot ? 'text-rose-500' : ''}`)}${l}<span class="tabular-nums ${hot ? 'text-rose-500' : 'opacity-60'}">${n}</span></button>`;
    }).join('');
    // Проекты (только те, где в разделе что-то есть)
    const scoped = (S.showDone ? cards : open).filter((c) => inScope(c, S.scope, b));
    const projects = new Map();
    scoped.forEach((c) => { const p = projects.get(c.boardId) || { title: c.boardTitle, local: c.isLocal, n: 0 }; p.n++; projects.set(c.boardId, p); });
    if (S.project !== 'all' && !projects.has(S.project)) S.project = 'all';
    $('thProject').innerHTML = `<option value="all">Все проекты · ${projects.size}</option>` + [...projects.entries()].sort((x, y) => x[1].title.localeCompare(y[1].title, 'ru'))
      .map(([id, p]) => `<option value="${esc(id)}" ${S.project === id ? 'selected' : ''}>${esc(p.title)} · ${p.n}</option>`).join('');
    // Поиск и проект
    const q = S.q;
    const base = scoped.filter((c) => (S.project === 'all' || c.boardId === S.project) && (!q || `${c.title} ${c.desc} ${c.boardTitle} ${c.col}`.toLowerCase().includes(q)));
    // Сроки
    const counts = { all: base.length };
    base.forEach((c) => { const k = bucketOf(c, b); counts[k] = (counts[k] || 0) + 1; });
    const showBuckets = [['all', 'Все', '']].concat(BUCKETS.filter(([k]) => counts[k]));
    if (S.bucket !== 'all' && !counts[S.bucket]) S.bucket = 'all';
    $('thBuckets').innerHTML = showBuckets.map(([k, l, tone]) => {
      const on = S.bucket === k;
      return `<button type="button" data-bucket="${k}" aria-pressed="${on}" class="flex-none h-7 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors ${on ? 'bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900 dark:border-white' : `bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800 ${tone || 'text-gray-600 dark:text-gray-300'} hover:border-gray-300 dark:hover:border-gray-700`}">${l}<span class="ml-1 opacity-60 tabular-nums">${counts[k] || 0}</span></button>`;
    }).join('');
    $('thDone').checked = S.showDone;
    $$('[data-group]').forEach((x) => { const on = x.dataset.group === S.group; x.className = `h-7 px-2.5 rounded-md text-[11px] font-semibold transition-colors ${on ? 'bg-white dark:bg-gray-900 shadow-sm text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'}`; x.setAttribute('aria-checked', on); });
    // Подзаголовок
    const overdue = open.filter((c) => bucketOf(c, b) === 'overdue' && inScope(c, S.scope, b)).length;
    const nProjects = new Set(cards.map((c) => c.boardId)).size;
    const nOpen = open.filter((c) => inScope(c, S.scope, b)).length;
    $('thSub').textContent = `${nOpen} ${plural(nOpen, 'открытая задача', 'открытые задачи', 'открытых задач')}${overdue ? ` · ${overdue} просрочено` : ''} · ${nProjects} ${plural(nProjects, 'проект', 'проекта', 'проектов')}${D.skipped ? ` · ${D.skipped} с паролем не проверено` : ''}`;

    let list = S.bucket === 'all' ? base : base.filter((c) => bucketOf(c, b) === S.bucket);
    list = list.slice().sort((x, y) => (x.done - y.done) || ((x.due || Infinity) - (y.due || Infinity)) || (PRIO_ORDER.indexOf(x.priority) - PRIO_ORDER.indexOf(y.priority)) || x.title.localeCompare(y.title, 'ru'));
    const body = $('thBody');
    if (!list.length) { body.innerHTML = emptyHtml(cards, open, b); icons(body); return; }
    const total = list.length;
    const shown = list.slice(0, S.limit);
    let groups;
    if (S.group === 'project') {
      const m = new Map();
      shown.forEach((c) => { if (!m.has(c.boardId)) m.set(c.boardId, { label: c.boardTitle, icon: c.isLocal ? 'hard-drive' : 'cloud', tone: '', items: [] }); m.get(c.boardId).items.push(c); });
      groups = [...m.values()].sort((x, y) => x.label.localeCompare(y.label, 'ru'));
    } else {
      groups = BUCKETS.map(([k, l, tone]) => ({ label: l, tone, icon: k === 'overdue' ? 'alert-triangle' : k === 'none' ? 'circle-dashed' : 'calendar', items: shown.filter((c) => bucketOf(c, b) === k) })).filter((g) => g.items.length);
    }
    body.innerHTML = groups.map((g, gi) => `
      <section class="mb-7 th-in" style="animation-delay:${reduceMotion() ? 0 : Math.min(gi, 5) * 40}ms">
        <h3 class="sticky top-0 z-[1] -mx-1 px-1 py-1.5 mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider bg-gray-50/90 dark:bg-gray-950/90 backdrop-blur ${g.tone || 'text-gray-500 dark:text-gray-400'}">${icon(g.icon, 'w-3.5 h-3.5')}${esc(g.label)}<span class="opacity-60 tabular-nums">${g.items.length}</span></h3>
        <div class="grid sm:grid-cols-2 ${S.full ? 'xl:grid-cols-4' : 'xl:grid-cols-3'} gap-3">${g.items.map((c) => cardHtml(c, b)).join('')}</div>
      </section>`).join('') +
      (total > shown.length ? `<div class="text-center pb-4"><button type="button" id="thMore" class="h-10 px-5 rounded-xl text-sm font-semibold bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:border-indigo-400">Показать ещё ${Math.min(120, total - shown.length)} из ${total - shown.length}</button></div>` : '');
    icons(body);
  }
  const $$ = (s) => [...document.querySelectorAll(s)];

  function cardHtml(c, b) {
    const pr = PRIO[c.priority] || PRIO.normal;
    const due = dueText(c, b);
    const dueCls = !due ? '' : c.done ? 'text-gray-400 bg-gray-100 dark:bg-gray-800' : due.tone === 'red' ? 'text-rose-600 dark:text-rose-300 bg-rose-500/10' : due.tone === 'amber' ? 'text-amber-700 dark:text-amber-300 bg-amber-500/10' : 'text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800';
    const href = `board.html?b=${encodeURIComponent(c.boardId)}${c.isLocal ? '' : `&c=${encodeURIComponent(c.id)}`}`;
    const pct = c.cl ? Math.round((c.cl.done / c.cl.all) * 100) : 0;
    const people = c.people.length ? `<span class="flex -space-x-1.5">${c.people.slice(0, 3).map((p) => `<img src="${esc(p.avatar || initialsAvatar(p.name))}" alt="" title="${esc(p.name)}" referrerpolicy="no-referrer" class="w-5 h-5 rounded-full object-cover ring-2 ring-white dark:ring-gray-900 bg-gray-200 dark:bg-gray-700">`).join('')}</span>` : '';
    return `<a href="${esc(href)}" class="th-card group relative flex flex-col gap-2 p-4 pl-5 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:border-indigo-300 dark:hover:border-indigo-500/50 hover:shadow-lg hover:shadow-gray-900/5 dark:hover:shadow-black/30 overflow-hidden ${c.done ? 'opacity-60' : ''}" title="${esc(c.title)}">
      <span class="absolute left-0 top-0 bottom-0 w-1 ${pr[1]}" aria-hidden="true"></span>
      <span class="flex items-center gap-2 text-[11px] text-gray-500 dark:text-gray-400 min-w-0">
        <span class="inline-flex items-center gap-1 min-w-0 truncate">${icon(c.isLocal ? 'hard-drive' : 'cloud', 'w-3 h-3 flex-none')}<span class="truncate">${esc(c.boardTitle)}</span></span>
        ${c.col ? `<span class="flex-none opacity-50">/</span><span class="truncate">${esc(c.col)}</span>` : ''}
        ${c.mine ? `<span class="ml-auto flex-none inline-flex items-center gap-1 px-1.5 h-5 rounded-md bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 font-semibold">${icon('user-round', 'w-3 h-3')}моя</span>` : ''}
      </span>
      <b class="text-[14.5px] leading-snug font-semibold text-gray-900 dark:text-white line-clamp-2 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors ${c.done ? 'line-through' : ''}">${esc(c.title)}</b>
      ${c.desc ? `<span class="text-xs leading-relaxed text-gray-500 dark:text-gray-400 line-clamp-2">${esc(c.desc)}</span>` : ''}
      <span class="mt-auto pt-1 flex items-center gap-2 min-w-0">
        ${due ? `<span class="inline-flex items-center gap-1 h-6 px-2 rounded-lg text-[11px] font-semibold ${dueCls}">${icon(due.tone === 'red' && !c.done ? 'alarm-clock' : 'calendar', 'w-3 h-3')}${esc(c.done ? 'выполнено' : due.text)}</span>` : (c.done ? '<span class="inline-flex items-center gap-1 h-6 px-2 rounded-lg text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10">выполнено</span>' : '')}
        ${c.priority !== 'normal' ? `<span class="text-[11px] font-semibold ${pr[2]}">${pr[0]}</span>` : ''}
        ${c.cl ? `<span class="inline-flex items-center gap-1.5 text-[11px] text-gray-500 dark:text-gray-400" title="Чек-лист ${c.cl.done} из ${c.cl.all}">${icon('list-checks', 'w-3 h-3')}<span class="w-10 h-1 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden"><i class="block h-full rounded-full ${pct === 100 ? 'bg-emerald-500' : 'bg-indigo-500'}" style="width:${pct}%"></i></span>${c.cl.done}/${c.cl.all}</span>` : ''}
        <span class="ml-auto flex items-center gap-2">${people}${icon('arrow-up-right', 'w-4 h-4 text-gray-300 dark:text-gray-600 group-hover:text-indigo-500 transition-colors')}</span>
      </span>
    </a>`;
  }

  function emptyHtml(cards, open, b) {
    if (S.q || S.project !== 'all' || S.bucket !== 'all') {
      return `<div class="text-center py-16 th-in"><p class="font-semibold">Ничего не нашлось</p><p class="text-sm text-gray-500 mt-1">Попробуйте другой запрос или сбросьте фильтры.</p><button type="button" id="thReset" class="mt-4 h-9 px-4 rounded-xl text-sm font-semibold bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800">Сбросить фильтры</button></div>`;
    }
    const urgent = open.filter((c) => inScope(c, 'urgent', b)).length;
    const dated = open.filter((c) => inScope(c, 'dated', b)).length;
    const hint = (scope, label, n) => (n ? `<button type="button" data-go-scope="${scope}" class="h-10 px-4 rounded-xl text-sm font-semibold bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:border-indigo-400">${label} · ${n}</button>` : '');
    const box = (ic, title, text, extra = '') => `<div class="max-w-lg mx-auto text-center py-14 th-in">
      <div class="w-16 h-16 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 flex items-center justify-center mb-5">${icon(ic, 'w-8 h-8')}</div>
      <h3 class="text-xl font-semibold mb-2">${title}</h3><p class="text-sm text-gray-500 dark:text-gray-400">${text}</p>
      <div class="mt-6 flex flex-wrap justify-center gap-2">${extra}</div>
      ${D.skipped ? `<p class="text-xs text-amber-600 dark:text-amber-400 mt-6">${D.skipped} ${plural(D.skipped, 'проект с паролем не проверен', 'проекта с паролем не проверены', 'проектов с паролем не проверены')}: откройте такой проект, и его задачи появятся.</p>` : ''}
    </div>`;
    if (S.scope === 'mine') {
      return box('user-check', 'Вам пока ничего не назначено',
        'В каждом проекте есть личный тег с вашим именем. Поставьте его на карточку — и она появится здесь, рядом с задачами из других проектов. Задачи со сроком без вашего тега — в разделе «Срочные» и «Со сроком».',
        hint('urgent', 'Срочные', urgent) + hint('dated', 'Со сроком', dated));
    }
    if (S.scope === 'urgent') return box('party-popper', 'Срочного нет', 'Ни одной задачи со сроком в ближайшие 24 часа и ни одной просроченной.', hint('dated', 'Все со сроком', dated));
    if (S.scope === 'dated') return box('calendar-x', 'Нет задач со сроком', 'Поставьте срок в карточке — и задача появится здесь и в календаре.');
    return box('inbox', 'Открытых задач нет', cards.length ? 'Все задачи выполнены. Включите «Выполненные», чтобы увидеть их.' : 'Создайте проект и добавьте первую карточку.');
  }

  // ---------------------------------------------------------------
  // Открыть / закрыть
  // ---------------------------------------------------------------
  function open(scope) {
    if (!myId()) return;
    ensureDom();
    if (SCOPES.some(([k]) => k === scope)) S.scope = scope;
    S.bucket = 'all'; S.limit = 90;
    const el = $('tasksHub');
    if (!S.open) {
      S.lastFocus = document.activeElement;
      S.open = true;
      el.hidden = false;
      applyFull();
      document.documentElement.style.overflow = 'hidden';
      requestAnimationFrame(() => el.classList.add('on'));
      setTimeout(() => { if (window.matchMedia('(min-width: 640px)').matches) $('thSearch').focus(); }, 60);
    }
    updateUrl();
    render();
    if (!D.cards) load(false);
    else if (Date.now() - D.ts > TTL) collect(true).then(render).catch(() => {});
    // Если облачные проекты ещё грузятся — дождаться их (onBoards)
    if (!boardsList().length) D.waitBoards = true;
  }

  function close(fromHistory) {
    if (!S.open) return;
    const el = $('tasksHub');
    S.open = false;
    el.classList.remove('on');
    document.documentElement.style.overflow = '';
    setTimeout(() => { if (!S.open) el.hidden = true; }, reduceMotion() ? 0 : 260);
    if (!fromHistory && S.pushed) { S.pushed = false; history.back(); }
    else {
      try { const u = new URL(location.href); if (u.searchParams.has('tasks')) { u.searchParams.delete('tasks'); history.replaceState(null, '', u); } } catch (e) { /* file:// */ }
    }
    if (S.lastFocus && S.lastFocus.focus) S.lastFocus.focus();
  }

  /** Облачные проекты загрузились или изменились */
  function onBoards() {
    if (D.waitBoards && S.open) { D.waitBoards = false; load(true); }
  }

  // Ссылка index.html?tasks=… (в том числе переадресация со старой страницы my-tasks.html)
  function openFromUrl() {
    const scope = new URLSearchParams(location.search).get('tasks');
    if (!scope) return;
    // Открыли по ссылке — истории «назад» нет, поэтому закрытие просто убирает ?tasks из адреса
    const tryOpen = (n) => { if (myId()) { S.fromUrl = true; open(scope); } else if (n > 0) setTimeout(() => tryOpen(n - 1), 300); };
    tryOpen(40);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openFromUrl); else openFromUrl();

  window.BlockoTasks = { open, close, collect, onBoards, dueLabel: (c) => dueText(c, dayBounds()), inScope: (c, s) => inScope(c, s, dayBounds()), get cards() { return D.cards; } };
})();
