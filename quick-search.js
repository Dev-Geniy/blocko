/* Blocko — быстрый поиск Ctrl+K / ⌘K на главной (пункт 5 списка улучшений).
   Ищет по названиям проектов и по задачам всех проектов: облачных и офлайн-проектов этого устройства.
   Задачи берёт окно «Задачи» (tasks-hub.js, BlockoTasks.collect) — те же данные и тот же кэш.
   Стрелки — выбор, Enter — открыть, Esc — закрыть.
   Зависит от index.html: onlineBoards, getLocalBoards, tryEnterBoard, esc (security.js), lucide. */
(function () {
  'use strict';

  const MAX_PROJECTS = 6;
  const MAX_TASKS = 12;
  const S = { el: null, input: null, list: null, items: [], active: 0, tasks: null, loading: false, prevFocus: null };

  const escHtml = (s) => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');

  function boards() {
    const online = (typeof onlineBoards !== 'undefined' && Array.isArray(onlineBoards)) ? onlineBoards : [];
    let local = [];
    try { local = Object.values((typeof getLocalBoards === 'function' && getLocalBoards()) || {}); } catch (e) { local = []; }
    return [...online, ...local].filter((b) => b && b.id);
  }
  const boardById = (id) => boards().find((b) => b.id === id) || null;
  const hasPassword = (b) => !!(b && (b.hasPassword || b.password));

  /** Совпадение: все слова запроса есть в тексте. Чем раньше совпало начало, тем выше */
  function score(text, words) {
    const t = norm(text);
    let total = 0;
    for (const w of words) {
      const i = t.indexOf(w);
      if (i === -1) return -1;
      total += i === 0 ? 0 : (t[i - 1] === ' ' ? 1 : 3);
    }
    return total;
  }

  function search(q) {
    const words = norm(q).split(/\s+/).filter(Boolean);
    const all = boards();
    let projects;
    if (!words.length) {
      // Пустой запрос: последний открытый проект и остальные по порядку
      let lastId = null;
      try { lastId = (JSON.parse(localStorage.getItem('blocko_last_board') || 'null') || {}).id || null; } catch (e) { lastId = null; }
      projects = all.slice().sort((a, b) => (b.id === lastId) - (a.id === lastId)).slice(0, MAX_PROJECTS);
    } else {
      projects = all.map((b) => ({ b, s: score(`${b.title || ''} ${b.company || ''}`, words) }))
        .filter((x) => x.s >= 0).sort((x, y) => x.s - y.s).slice(0, MAX_PROJECTS).map((x) => x.b);
    }
    let tasks = [];
    if (words.length && Array.isArray(S.tasks)) {
      tasks = S.tasks.map((c) => {
        const s = score(`${c.title} ${c.boardTitle}`, words);
        const sd = s >= 0 ? s : score(`${c.title} ${c.desc || ''} ${c.boardTitle}`, words);
        return { c, s: s >= 0 ? s : (sd >= 0 ? sd + 10 : -1) };
      }).filter((x) => x.s >= 0)
        .sort((x, y) => (x.c.done - y.c.done) || (x.s - y.s) || ((x.c.due || Infinity) - (y.c.due || Infinity)))
        .slice(0, MAX_TASKS).map((x) => x.c);
    }
    return { projects, tasks, words };
  }

  /** Подсветка совпадений: ищем по исходному тексту, экранируем по кускам (ё и е считаются одной буквой) */
  function highlight(text, words) {
    const raw = String(text || '');
    const low = norm(raw);
    if (low.length !== raw.length) return escHtml(raw);
    const marks = new Array(raw.length).fill(false);
    words.forEach((w) => {
      if (!w) return;
      for (let i = low.indexOf(w); i !== -1; i = low.indexOf(w, i + w.length)) for (let k = i; k < i + w.length; k++) marks[k] = true;
    });
    let html = '', i = 0;
    while (i < raw.length) {
      let j = i;
      while (j < raw.length && marks[j] === marks[i]) j++;
      const part = escHtml(raw.slice(i, j));
      html += marks[i] ? `<mark class="bg-yellow-200/70 dark:bg-yellow-500/30 text-inherit rounded px-0.5">${part}</mark>` : part;
      i = j;
    }
    return html;
  }

  function render() {
    if (!S.el) return;
    const q = S.input.value;
    const { projects, tasks, words } = search(q);
    S.items = [
      ...projects.map((b) => ({ kind: 'project', id: b.id, board: b })),
      ...tasks.map((c) => ({ kind: 'task', id: c.id, card: c })),
    ];
    if (S.active >= S.items.length) S.active = Math.max(0, S.items.length - 1);
    const row = (it, i) => {
      const on = i === S.active;
      const base = `data-i="${i}" role="option" aria-selected="${on}" id="qsItem${i}" class="qs-row w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left cursor-pointer ${on ? 'bg-blue-50 dark:bg-blue-500/15' : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'}"`;
      if (it.kind === 'project') {
        const b = it.board;
        const local = String(b.id).startsWith('local_');
        return `<div ${base}>
          <span class="w-8 h-8 rounded-lg ${local ? 'bg-gray-100 dark:bg-gray-800 text-gray-500' : 'bg-blue-100 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400'} flex items-center justify-center shrink-0"><i data-lucide="${local ? 'hard-drive' : 'layout-dashboard'}" class="w-4 h-4"></i></span>
          <span class="min-w-0 flex-1"><span class="block text-sm font-semibold text-gray-900 dark:text-white truncate">${highlight(b.title || 'Без названия', words)}</span>
          ${b.company ? `<span class="block text-xs text-gray-500 dark:text-gray-400 truncate">${highlight(b.company, words)}</span>` : ''}</span>
          ${on ? '<span class="text-[11px] text-gray-400 shrink-0">Enter</span>' : ''}</div>`;
      }
      const c = it.card;
      return `<div ${base}>
        <span class="w-8 h-8 rounded-lg ${c.done ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600' : 'bg-gray-100 dark:bg-gray-800 text-gray-500'} flex items-center justify-center shrink-0"><i data-lucide="${c.done ? 'check-circle-2' : 'square-check-big'}" class="w-4 h-4"></i></span>
        <span class="min-w-0 flex-1"><span class="block text-sm font-medium ${c.done ? 'text-gray-400 line-through' : 'text-gray-900 dark:text-white'} truncate">${highlight(c.title, words)}</span>
        <span class="block text-xs text-gray-500 dark:text-gray-400 truncate">${escHtml(c.boardTitle)}${c.col ? ` · ${escHtml(c.col)}` : ''}</span></span>
        ${on ? '<span class="text-[11px] text-gray-400 shrink-0">Enter</span>' : ''}</div>`;
    };
    let html = '';
    if (projects.length) html += `<div class="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">${words.length ? 'Проекты' : 'Недавние проекты'}</div>` + projects.map((b, i) => row(S.items[i], i)).join('');
    if (tasks.length) html += `<div class="px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Задачи</div>` + tasks.map((c, j) => row(S.items[projects.length + j], projects.length + j)).join('');
    if (words.length && S.loading) html += `<div class="px-3 py-3 text-xs text-gray-400 flex items-center gap-2"><span class="w-3 h-3 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></span>Ищу в задачах…</div>`;
    if (!S.items.length && !(words.length && S.loading)) {
      html = `<div class="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">${words.length ? 'Ничего не нашлось. Попробуйте другое слово.' : 'Проектов пока нет.'}</div>`;
    }
    S.list.innerHTML = html;
    S.input.setAttribute('aria-activedescendant', S.items.length ? `qsItem${S.active}` : '');
    if (window.lucide) lucide.createIcons({ root: S.list });
    const act = S.list.querySelector(`[data-i="${S.active}"]`);
    if (act && act.scrollIntoView) act.scrollIntoView({ block: 'nearest' });
  }

  async function loadTasks() {
    if (S.tasks || S.loading || !window.BlockoTasks || !BlockoTasks.collect) return;
    S.loading = true;
    try { S.tasks = await BlockoTasks.collect(); } catch (e) { S.tasks = []; }
    S.loading = false;
    render();
  }

  function choose(i) {
    const it = S.items[i];
    if (!it || typeof tryEnterBoard !== 'function') return;
    close();
    if (it.kind === 'project') { tryEnterBoard(it.id, hasPassword(it.board)); return; }
    if (it.card.href) { location.href = it.card.href; return; }
    const b = boardById(it.card.boardId);
    tryEnterBoard(it.card.boardId, hasPassword(b), 'card_' + it.card.id);
  }

  function build() {
    const el = document.createElement('div');
    el.id = 'quickSearch';
    el.className = 'fixed inset-0 z-[300] flex items-start justify-center px-3 pt-[10vh] bg-gray-900/50 dark:bg-black/70 backdrop-blur-sm';
    el.innerHTML = `
      <div class="w-full max-w-xl bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 overflow-hidden" role="dialog" aria-modal="true" aria-label="Поиск по проектам и задачам">
        <label class="flex items-center gap-3 px-4 h-14 border-b border-gray-100 dark:border-gray-800">
          <i data-lucide="search" class="w-5 h-5 text-gray-400 shrink-0"></i>
          <input id="qsInput" type="text" autocomplete="off" spellcheck="false" placeholder="Найти проект или задачу" role="combobox" aria-expanded="true" aria-controls="qsList" class="flex-1 min-w-0 bg-transparent outline-none text-base text-gray-900 dark:text-white placeholder-gray-400">
          <kbd class="hidden sm:inline text-[10px] font-semibold text-gray-400 border border-gray-200 dark:border-gray-700 rounded px-1.5 py-0.5">Esc</kbd>
        </label>
        <div id="qsList" role="listbox" class="max-h-[60vh] overflow-y-auto p-2"></div>
        <div class="hidden sm:flex items-center gap-4 px-4 py-2 border-t border-gray-100 dark:border-gray-800 text-[11px] text-gray-400">
          <span>↑ ↓ — выбрать</span><span>Enter — открыть</span><span class="ml-auto">${isMac ? '⌘' : 'Ctrl'} K — поиск в любой момент</span>
        </div>
      </div>`;
    el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
    S.el = el;
    S.input = el.querySelector('#qsInput');
    S.list = el.querySelector('#qsList');
    S.input.addEventListener('input', () => { S.active = 0; render(); if (S.input.value.trim()) loadTasks(); });
    S.input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (S.items.length) { S.active = (S.active + 1) % S.items.length; render(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (S.items.length) { S.active = (S.active - 1 + S.items.length) % S.items.length; render(); } }
      else if (e.key === 'Enter') { e.preventDefault(); choose(S.active); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
    S.list.addEventListener('mousemove', (e) => {
      const r = e.target.closest('.qs-row');
      if (r && Number(r.dataset.i) !== S.active) { S.active = Number(r.dataset.i); render(); }
    });
    S.list.addEventListener('click', (e) => { const r = e.target.closest('.qs-row'); if (r) choose(Number(r.dataset.i)); });
  }

  function open() {
    if (S.el && S.el.isConnected) { S.input.focus(); S.input.select(); return; }
    if (!S.el) build();
    S.prevFocus = document.activeElement;
    S.tasks = null; // свежие задачи при каждом открытии (collect сам держит кэш 3 минуты)
    S.active = 0;
    S.input.value = '';
    document.body.appendChild(S.el);
    if (window.lucide) lucide.createIcons({ root: S.el });
    render();
    setTimeout(() => S.input.focus(), 0);
  }

  function close() {
    if (!S.el || !S.el.isConnected) return;
    S.el.remove();
    if (S.prevFocus && S.prevFocus.focus && S.prevFocus.isConnected) { try { S.prevFocus.focus(); } catch (e) { /* нет фокуса */ } }
  }

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K' || e.key === 'л' || e.key === 'Л' || e.code === 'KeyK')) {
      if (typeof currentUser === 'undefined' || !currentUser) return; // до входа искать нечего
      e.preventDefault();
      if (S.el && S.el.isConnected) close(); else open();
    }
  });

  // Подсказка у поля поиска: на Mac — ⌘ K
  const hint = document.getElementById('qsHint');
  if (hint && isMac) hint.textContent = '⌘ K';

  window.BlockoQuickSearch = { open, close, isMac };
})();
