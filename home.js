// =====================================================================
// Blocko Pro — главная страница: «пульс задач» и личные сообщения.
//
// 1) Пульс задач — тонкая строка над приветствием: мои задачи (тег с моим
//    именем) и задачи с дедлайном меньше суток во всех моих проектах.
// 2) Сообщения — контакты из участников моих облачных проектов и личные
//    диалоги (Firestore: dms/{uidA_uidB} + messages). Непрочитанное на кнопке
//    в шапке и в заголовке вкладки, всплывашка, звук, системное уведомление.
//
// Зависит от index.html: db, firebase, currentUser, onlineBoards, getLocalBoards,
// esc, safeUrl, initialsAvatar, showSystemToast, lucide, IMGBB_KEY.
// =====================================================================
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const me = () => (typeof currentUser !== 'undefined' && currentUser ? currentUser : null);
  const myId = () => (me() ? me().id : null);
  const FV = () => firebase.firestore.FieldValue;
  const icon = (n, c = '') => `<i data-lucide="${n}" class="${c}"></i>`;
  const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* приватный режим */ } };
  const avatarUrl = (u) => safeUrl((u || {}).customAvatar) || safeUrl((u || {}).avatar) || initialsAvatar((u || {}).name || 'U');
  const av = (u, cls) => `<img src="${esc(avatarUrl(u))}" referrerpolicy="no-referrer" alt="" class="${cls} rounded-full object-cover bg-gray-100 dark:bg-gray-800 flex-shrink-0">`;
  const icons = (root) => { if (typeof lucide !== 'undefined') lucide.createIcons({ root }); };
  const pageVisible = () => document.visibilityState === 'visible';
  const DAY = 864e5;

  // =================================================================
  // 1. ПУЛЬС ЗАДАЧ
  // =================================================================
  const PULSE_TTL = 3 * 60 * 1000;
  let pulseTimer = null;
  let pulseLoading = false;

  function dueLabel(t) {
    const diff = t - Date.now();
    if (diff < 0) {
      const days = Math.floor(-diff / DAY);
      return { text: days >= 1 ? `просрочено ${days} д` : 'просрочено', tone: 'red' };
    }
    const h = Math.floor(diff / 36e5);
    if (h < 1) return { text: `${Math.max(1, Math.round(diff / 6e4))} мин`, tone: 'red' };
    if (h < 24) return { text: `${h} ч`, tone: 'amber' };
    const d = Math.round(diff / DAY);
    return { text: `${d} д`, tone: 'gray' };
  }

  // Данные собирает tasks-hub.js — общий источник для пульса и окна «Задачи» (с кэшем на 3 минуты)
  async function loadPulse(force) {
    if (!myId() || pulseLoading || !window.BlockoTasks) return;
    pulseLoading = true;
    try { renderPulse(await BlockoTasks.collect(force)); } catch (e) { /* сеть: покажем в следующий раз */ } finally { pulseLoading = false; }
  }

  function chip(c) {
    const href = c.href ? c.href : c.isLocal ? `board.html?b=${encodeURIComponent(c.boardId)}` : `board.html?b=${encodeURIComponent(c.boardId)}&c=${encodeURIComponent(c.id)}`;
    const lab = c.due ? dueLabel(c.due) : null;
    const dot = !lab ? 'bg-gray-300 dark:bg-gray-600' : lab.tone === 'red' ? 'bg-red-500' : lab.tone === 'amber' ? 'bg-amber-500' : 'bg-gray-300 dark:bg-gray-600';
    const title = `${c.title} · ${c.boardTitle}${c.col ? ` / ${c.col}` : ''}${lab ? ` · срок: ${lab.text}` : ''}`;
    return `<a href="${esc(href)}" title="${esc(title)}" class="flex-shrink-0 inline-flex items-center gap-1.5 h-7 pl-2 pr-2.5 rounded-full border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:border-gray-300 dark:hover:border-gray-700 text-gray-700 dark:text-gray-200 transition-colors max-w-[240px]">
      <span class="w-1.5 h-1.5 rounded-full flex-shrink-0 ${dot}"></span>
      <span class="truncate">${esc(c.title)}</span>
      ${lab ? `<span class="flex-shrink-0 ${lab.tone === 'red' ? 'text-red-600 dark:text-red-400' : lab.tone === 'amber' ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400'}">${esc(lab.text)}</span>` : ''}
    </a>`;
  }

  // ---------- прогресс облачных проектов на карточках главной ----------
  let lastCards = null;
  function applyProjectStats(cards) {
    if (cards) lastCards = cards;
    if (!lastCards) return;
    const by = new Map();
    const now = Date.now();
    lastCards.forEach((c) => {
      if (c.isLocal || !c.boardId) return;
      const s = by.get(c.boardId) || { total: 0, done: 0, late: 0 };
      s.total++;
      if (c.done) s.done++;
      else if (c.due && c.due < now) s.late++;
      by.set(c.boardId, s);
    });
    document.querySelectorAll('[data-pc-stats]').forEach((el) => {
      const s = by.get(el.dataset.pcStats);
      if (!s || !s.total) return;
      const pct = Math.round((s.done / s.total) * 100);
      el.className = '';
      el.innerHTML = `<div class="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mb-1.5">
          <span>${s.done} из ${s.total} задач готово${s.late ? ` · <span class="text-red-600 dark:text-red-400 font-semibold">${s.late} просрочено</span>` : ''}</span>
          <span class="font-semibold tabular-nums">${pct}%</span></div>
        <div class="pc-track h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden"><div class="h-full rounded-full ${pct === 100 ? 'bg-emerald-500' : 'bg-blue-500'}" style="width:${pct}%"></div></div>`;
    });
  }

  // ---------- «Мой день»: что сегодня по сроку и что просрочено ----------
  const MYDAY_KEY = 'blocko_myday_hidden';
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };
  function myDayStats(cards, now = Date.now()) {
    const d = new Date(now);
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const end = start + DAY;
    const open = cards.filter((c) => !c.done && c.due);
    const rank = (c) => (c.mine ? 0 : 1);
    const order = (a, b) => rank(a) - rank(b) || a.due - b.due;
    const late = open.filter((c) => c.due < start).sort(order);
    const today = open.filter((c) => c.due >= start && c.due < end).sort(order);
    return { late, today, top: [...late, ...today].slice(0, 3) };
  }
  function renderMyDay(cards) {
    const box = $('myDay');
    if (!box) return;
    const st = myDayStats(cards);
    if (lsGet(MYDAY_KEY) === dayKey() || (!st.late.length && !st.today.length)) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    const date = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    const bits = [];
    if (st.today.length) bits.push(`сегодня по сроку ${st.today.length} ${plural(st.today.length, 'задача', 'задачи', 'задач')}`);
    if (st.late.length) bits.push(`${st.late.length} ${plural(st.late.length, 'просрочена', 'просрочены', 'просрочено')}`);
    const line = bits.join(', ');
    const row = (c) => {
      const href = c.href ? c.href : c.isLocal ? `board.html?b=${encodeURIComponent(c.boardId)}` : `board.html?b=${encodeURIComponent(c.boardId)}&c=${encodeURIComponent(c.id)}`;
      const lab = dueLabel(c.due);
      return `<a href="${esc(href)}" class="flex items-center gap-2 py-1.5 px-2 -mx-2 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-800/60 min-w-0">
        <span class="w-1.5 h-1.5 rounded-full flex-shrink-0 ${lab.tone === 'red' ? 'bg-red-500' : 'bg-amber-500'}"></span>
        <span class="truncate text-sm text-gray-800 dark:text-gray-100">${esc(c.title)}</span>
        <span class="truncate text-xs text-gray-400 hidden sm:inline">${esc(c.boardTitle || '')}</span>
        <span class="ml-auto flex-shrink-0 text-xs ${lab.tone === 'red' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}">${esc(lab.text)}</span></a>`;
    };
    box.innerHTML = `<div class="relative rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5">
      <button type="button" data-myday-hide title="Скрыть до завтра" aria-label="Скрыть до завтра" class="absolute top-3 right-3 w-8 h-8 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center">${icon('x', 'w-4 h-4')}</button>
      <div class="flex items-center gap-2 pr-8"><span class="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-shrink-0">${icon('sun', 'w-4 h-4')}</span>
        <div class="min-w-0"><div class="text-sm font-semibold text-gray-900 dark:text-white">Мой день <span class="font-normal text-gray-400">· ${esc(date)}</span></div>
        <div class="text-xs text-gray-500 dark:text-gray-400 first-letter:uppercase">${esc(line)}. Начните с первой:</div></div></div>
      <div class="mt-3">${st.top.map(row).join('')}</div>
      <button type="button" onclick="BlockoTasks.open('urgent')" class="mt-2 inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10">Все задачи на сегодня ${icon('arrow-right', 'w-3.5 h-3.5')}</button>
    </div>`;
    box.querySelector('[data-myday-hide]').onclick = () => { lsSet(MYDAY_KEY, dayKey()); box.classList.add('hidden'); };
    box.classList.remove('hidden');
    icons(box);
  }

  function renderPulse(cards) {
    applyProjectStats(cards);
    renderMyDay(cards);
    const box = $('taskPulse');
    if (!box) return;
    const now = Date.now();
    const open = cards.filter((c) => !c.done);
    const byDue = (a, b) => (a.due || Infinity) - (b.due || Infinity);
    const mine = open.filter((c) => c.mine).sort(byDue);
    // Срочные — без повторов: мои задачи уже видны в первой группе со своим сроком
    const hot = open.filter((c) => c.due && c.due - now < DAY && !c.mine).sort(byDue);
    if (!mine.length && !hot.length) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    // Подпись группы — кнопка: открывает окно «Задачи» сразу на нужном разделе
    const label = (ic, text, n, tone, scope) => `<button type="button" onclick="BlockoTasks.open('${scope}')" title="Открыть все: ${text}" class="flex-shrink-0 inline-flex items-center gap-1.5 h-7 pl-1.5 pr-2 rounded-full text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"><span class="${tone}">${icon(ic, 'w-3.5 h-3.5')}</span>${text}<span class="font-semibold text-gray-900 dark:text-white tabular-nums">${n}</span></button>`;
    const parts = [];
    if (mine.length) parts.push(label('user-round', 'Мои', mine.length, 'text-blue-600 dark:text-blue-400', 'mine') + mine.slice(0, 6).map(chip).join(''));
    if (hot.length) parts.push(label('alarm-clock', 'Срок &lt; 24 ч', hot.length, 'text-red-500', 'urgent') + hot.slice(0, 6).map(chip).join(''));
    box.innerHTML = `${parts.join('<span class="flex-shrink-0 w-px h-4 bg-gray-200 dark:bg-gray-800 mx-1.5"></span>')}
      <button type="button" onclick="BlockoTasks.open('${mine.length ? 'mine' : 'urgent'}')" class="flex-shrink-0 inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors">Все ${icon('arrow-right', 'w-3.5 h-3.5')}</button>`;
    box.classList.remove('hidden');
    icons(box);
  }

  // =================================================================
  // 2. СООБЩЕНИЯ
  // =================================================================
  const D = {
    threads: new Map(),       // id → data
    contacts: new Map(),      // uid → { uid, name, avatar, customAvatar, boards:Set }
    unsubThreads: null,
    unsubMsgs: null,
    active: null,             // { id, other }
    messages: [],
    failed: new Map(),
    lastAt: new Map(),        // id → lastMessage.at (для новых сообщений)
    threadsReady: false,
    search: '',
    lastReadWrite: 0,
    openOnLoad: new URLSearchParams(location.search).get('dm'),
    baseTitle: null,
  };
  const threadIdWith = (other) => [myId(), other].sort().join('_');
  const otherOf = (t, id) => ((t && t.members) || String(id).split('_')).find((u) => u !== myId());
  const pub = (u) => ({ name: (u && u.name) || 'Участник', avatar: (u && u.avatar) || null, customAvatar: (u && u.customAvatar) || null });
  const panelOpen = () => { const p = $('dmPanel'); return !!p && !p.classList.contains('translate-x-full'); };

  function rebuildContacts() {
    const map = new Map();
    const add = (uid, u, boardTitle, boardId) => {
      if (!uid || uid === myId() || !u) return;
      const c = map.get(uid) || { uid, name: u.name || 'Участник', avatar: u.avatar || null, customAvatar: u.customAvatar || null, boards: new Set() };
      if (u.name) c.name = u.name;
      if (u.customAvatar) c.customAvatar = u.customAvatar;
      if (u.avatar) c.avatar = u.avatar;
      if (boardTitle) c.boards.add(boardTitle);
      if (boardId && !c.boardId) c.boardId = boardId; // общий проект: по нему можно позвонить
      map.set(uid, c);
    };
    ((typeof onlineBoards !== 'undefined' ? onlineBoards : []) || []).forEach((b) => Object.entries(b.users || {}).forEach(([uid, u]) => add(uid, u, b.title || 'Проект', b.id)));
    D.threads.forEach((t, id) => { const o = otherOf(t, id); add(o, (t.users || {})[o], null); });
    D.contacts = map;
  }

  // «Удалить у себя»: всё, что было до отметки hiddenFor[я], мне не показываем
  const hiddenAt = (t) => Number(((t && t.hiddenFor) || {})[myId()] || 0);
  const isHidden = (t) => !!t && hiddenAt(t) > 0 && Number((t.lastMessage || {}).at || 0) <= hiddenAt(t);
  function totalUnread() {
    let n = 0;
    D.threads.forEach((t) => { if (!isHidden(t)) n += Number(((t.unread || {})[myId()]) || 0); });
    return n;
  }
  function updateDmBadge() {
    const n = totalUnread();
    const b = $('dmBadge');
    if (b) { b.textContent = n > 99 ? '99+' : String(n); b.classList.toggle('hidden', !n); }
    if (D.baseTitle === null) D.baseTitle = document.title.replace(/^\(\d+\+?\)\s/, '');
    const next = n ? `(${n > 99 ? '99+' : n}) ${D.baseTitle}` : D.baseTitle;
    if (document.title !== next) document.title = next;
  }

  // ---------- звук и уведомления ----------
  let audioCtx = null;
  const unlockAudio = () => { if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; } } };
  const quiet = () => !!(window.BlockoStatus && window.BlockoStatus.quiet()); // «Не беспокоить» — без звука
  function playSound() {
    if (lsGet('blocko_chat_sound', '1') !== '1' || !audioCtx || quiet()) return;
    try {
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t = audioCtx.currentTime;
      [[880, 0], [1320, 0.09]].forEach(([f, dl]) => {
        const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
        o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + dl);
        g.gain.exponentialRampToValueAtTime(0.12, t + dl + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dl + 0.18);
        o.connect(g).connect(audioCtx.destination); o.start(t + dl); o.stop(t + dl + 0.2);
      });
    } catch (e) { /* звук не обязателен */ }
  }
  async function systemNotify(id, t) {
    if (!('Notification' in window) || Notification.permission !== 'granted' || lsGet('blocko_chat_notify', '1') !== '1') return;
    const o = otherOf(t, id);
    const u = (t.users || {})[o] || {};
    const opts = { body: String((t.lastMessage || {}).text || 'Новое сообщение'), tag: `dm-${id}`, renotify: true, silent: quiet(), icon: safeUrl(u.customAvatar) || safeUrl(u.avatar) || undefined, data: { url: `index.html?dm=${encodeURIComponent(id)}`, type: 'dm', threadId: id } };
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg && reg.showNotification) { await reg.showNotification(u.name || 'Сообщение', opts); return; }
    } catch (e) { /* ниже — запасной вариант */ }
    try { const n = new Notification(u.name || 'Сообщение', opts); n.onclick = () => { window.focus(); openThread(id); n.close(); }; } catch (e) { /* не поддерживается */ }
  }

  // ---------- подписка на диалоги ----------
  function subscribeThreads() {
    if (D.unsubThreads || !myId()) return;
    D.unsubThreads = db.collection('dms').where('members', 'array-contains', myId()).limit(200).onSnapshot((snap) => {
      const fresh = [];
      const before = D.threads;
      D.threads = new Map(snap.docs.map((d) => [d.id, d.data({ serverTimestamps: 'estimate' })]));
      // Собеседник согласился удалить переписку у обоих — диалог исчез
      if (D.active && before.has(D.active.id) && !D.threads.has(D.active.id) && !snap.metadata.fromCache) {
        const gone = D.active.id;
        setTimeout(() => { if (D.active && D.active.id === gone) { backToList(); showSystemToast('Переписка удалена', 'Диалог удалён у вас обоих.', 'trash-2', 'text-gray-500', 'bg-gray-100 dark:bg-gray-800'); } }, 0);
      }
      D.threads.forEach((t, id) => {
        const lm = t.lastMessage || {};
        const prev = D.lastAt.get(id);
        if (D.threadsReady && lm.at && lm.from && lm.from !== myId() && (!prev || lm.at > prev)) fresh.push([id, t]);
        if (lm.at) D.lastAt.set(id, lm.at);
      });
      D.threadsReady = true;
      rebuildContacts();
      updateDmBadge();
      if (panelOpen() && !D.active) renderList();
      if (D.active) renderThreadHeader();
      fresh.forEach(([id, t]) => {
        const viewing = D.active && D.active.id === id && panelOpen() && pageVisible();
        if (viewing) return;
        playSound();
        const u = (t.users || {})[otherOf(t, id)] || {};
        if (pageVisible()) showSystemToast(`💬 ${u.name || 'Сообщение'}`, String((t.lastMessage || {}).text || '').slice(0, 80), 'message-circle', 'text-blue-500', 'bg-blue-50 dark:bg-blue-900/30');
        else systemNotify(id, t);
      });
      if (D.openOnLoad && D.threads.size) { const id = D.openOnLoad; D.openOnLoad = null; if (D.threads.has(id)) openThread(id); }
    }, (err) => {
      console.warn('dms listener', err && err.code);
      D.threadsReady = true;
      if (panelOpen() && !D.active) renderList(err && err.code === 'permission-denied' ? 'rules' : null);
    });
  }

  // ---------- панель ----------
  function ensurePanel() {
    if ($('dmPanel')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <div id="dmBackdrop" class="hidden fixed inset-0 z-[69] bg-black/20 dark:bg-black/40 sm:bg-transparent sm:dark:bg-transparent"></div>
      <aside id="dmPanel" class="fixed top-0 right-0 bottom-0 z-[70] w-full sm:w-[400px] bg-white dark:bg-gray-950 border-l border-gray-200 dark:border-gray-800 shadow-2xl flex flex-col translate-x-full transition-transform duration-300" aria-label="Сообщения">
        <div id="dmHeader" class="h-14 px-3 border-b border-gray-200 dark:border-gray-800 flex items-center gap-2 flex-shrink-0"></div>
        <div id="dmBody" class="flex-1 min-h-0 flex flex-col"></div>
      </aside>`;
    document.body.appendChild(wrap);
    $('dmBackdrop').addEventListener('click', closeMessages);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panelOpen()) { if (D.active) backToList(); else closeMessages(); } });
  }

  function openMessages() {
    unlockAudio();
    if (!myId()) return;
    ensurePanel();
    subscribeThreads();
    rebuildContacts();
    $('dmBackdrop').classList.remove('hidden');
    requestAnimationFrame(() => $('dmPanel').classList.remove('translate-x-full'));
    if (D.active) renderThread(); else renderList();
  }
  function closeMessages() {
    const p = $('dmPanel');
    if (!p) return;
    p.classList.add('translate-x-full');
    $('dmBackdrop').classList.add('hidden');
    stopThread();
    D.active = null;
  }

  function headerHtml(left, title, sub) {
    return `${left}<div class="flex-1 min-w-0"><div class="text-sm font-semibold text-gray-900 dark:text-white truncate leading-tight">${title}</div>${sub ? `<div class="text-[11px] text-gray-500 dark:text-gray-400 truncate leading-tight mt-0.5">${sub}</div>` : ''}</div>
      <button type="button" data-dm="close" class="w-8 h-8 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white" title="Закрыть" aria-label="Закрыть">${icon('x', 'w-4 h-4')}</button>`;
  }
  function bindHeader() {
    const h = $('dmHeader');
    h.onclick = (e) => {
      const b = e.target.closest('[data-dm]');
      if (!b) return;
      if (b.dataset.dm === 'close') closeMessages();
      if (b.dataset.dm === 'back') backToList();
      if (b.dataset.dm === 'delete') openDeleteSheet();
      if (b.dataset.dm === 'block') openBlockSheet();
      if (b.dataset.dm === 'call') callActive();
    };
  }

  // Звонок 1 на 1 (direct-call.js): только в живом диалоге, без блокировки
  function canCall(t) {
    return !!(window.BlockoDirectCall && window.BlockoDirectCall.supported() && t && !(t.blocked && Object.keys(t.blocked).length));
  }
  function callActive() {
    if (!D.active || !window.BlockoDirectCall) return;
    const c = contactOf(D.active.other);
    window.BlockoDirectCall.call(D.active.other, { name: c.name, avatar: c.avatar || null, customAvatar: c.customAvatar || null, boardId: c.boardId || null });
  }

  function callRow(d, mine, time, callable) {
    const k = d.call.kind;
    const missed = k === 'missed';
    const ic = missed ? 'phone-missed' : k === 'ended' ? 'phone' : k === 'later' ? 'clock' : 'message-circle';
    const title = missed ? (mine ? 'Вы звонили, ответа не было' : 'Пропущенный звонок') : String(d.text || 'Звонок');
    const tone = missed && !mine ? 'text-red-600 dark:text-red-400' : 'text-gray-700 dark:text-gray-200';
    const back = callable && k !== 'ended' ? `<button type="button" data-dmcallback class="ml-1 h-7 px-2.5 rounded-lg text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-600 text-white inline-flex items-center gap-1">${icon('phone', 'w-3.5 h-3.5')}${mine ? (k === 'missed' ? 'Позвонить ещё' : 'Позвонить') : 'Перезвонить'}</button>` : '';
    return `<div class="flex justify-center mt-2.5"><div class="inline-flex flex-wrap items-center justify-center gap-1.5 px-3 py-1.5 rounded-2xl bg-gray-50 dark:bg-gray-900/70 border border-gray-200 dark:border-gray-800 text-[13px] ${tone}">${icon(ic, 'w-4 h-4')}<span class="font-medium">${esc(title)}</span><span class="text-[11px] text-gray-400">${time}</span>${back}</div></div>`;
  }

  function timeShort(ms) {
    if (!ms) return '';
    const d = new Date(ms); const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const y = new Date(); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'вчера';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }

  // ---------- список: диалоги + контакты ----------
  function renderList(errKind) {
    ensurePanel();
    const h = $('dmHeader');
    h.innerHTML = headerHtml(`<div class="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center flex-shrink-0">${icon('message-circle', 'w-4 h-4')}</div>`, 'Сообщения', 'Личные диалоги с участниками ваших проектов');
    bindHeader();
    const body = $('dmBody');
    const q = D.search.trim().toLowerCase();
    const threads = [...D.threads.entries()]
      .filter(([, t]) => t.lastMessage && !isHidden(t))
      .sort((a, b) => ((b[1].lastMessage || {}).at || 0) - ((a[1].lastMessage || {}).at || 0));
    const inThreads = new Set(threads.map(([id, t]) => otherOf(t, id)));
    const contacts = [...D.contacts.values()].filter((c) => !inThreads.has(c.uid)).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    const match = (name) => !q || String(name || '').toLowerCase().includes(q);

    const threadRow = ([id, t], i) => {
      const o = otherOf(t, id);
      const c = D.contacts.get(o) || {};
      const u = { ...((t.users || {})[o] || {}), ...c };
      if (!match(u.name)) return '';
      const lm = t.lastMessage || {};
      const unread = Number(((t.unread || {})[myId()]) || 0);
      return `<button type="button" data-thread="${esc(id)}" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left hover:bg-gray-50 dark:hover:bg-gray-900 transition-colors">
        ${av(u, 'w-10 h-10')}
        <span class="flex-1 min-w-0">
          <span class="flex items-baseline gap-2"><span class="flex-1 truncate text-sm ${unread ? 'font-semibold' : 'font-medium'} text-gray-900 dark:text-white">${esc(u.name || 'Участник')}${i < 30 ? statusTag(o) : ''}</span><span class="text-[11px] text-gray-400 flex-shrink-0">${esc(timeShort(lm.at))}</span></span>
          <span class="flex items-center gap-2 mt-0.5"><span class="flex-1 truncate text-[13px] ${unread ? 'text-gray-800 dark:text-gray-200' : 'text-gray-500 dark:text-gray-400'}">${t.deleteRequest && t.deleteRequest.by !== myId() ? '<span class="text-red-600 dark:text-red-400 font-medium">Просит удалить переписку</span>' : `${lm.from === myId() ? '<span class="text-gray-400">Вы: </span>' : ''}${esc(lm.text || '')}`}</span>${unread ? `<span class="min-w-[20px] h-5 px-1.5 rounded-full bg-blue-600 text-white text-[11px] font-semibold flex items-center justify-center flex-shrink-0">${unread > 99 ? '99+' : unread}</span>` : ''}</span>
        </span>
      </button>`;
    };
    const contactRow = (c) => (!match(c.name) ? '' : `<button type="button" data-contact="${esc(c.uid)}" class="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left hover:bg-gray-50 dark:hover:bg-gray-900 transition-colors">
        ${av(c, 'w-9 h-9')}
        <span class="flex-1 min-w-0"><span class="block truncate text-sm font-medium text-gray-900 dark:text-white">${esc(c.name)}</span><span class="block truncate text-[12px] text-gray-500 dark:text-gray-400">${c.boards.size ? esc([...c.boards].slice(0, 3).join(', ')) : 'Личный диалог'}</span></span>
        <span class="text-gray-300 dark:text-gray-600">${icon('message-square-plus', 'w-4 h-4')}</span>
      </button>`);

    const tRows = threads.map(threadRow).join('');
    const cRows = contacts.map(contactRow).join('');
    let content = '';
    if (errKind === 'rules') {
      content = `<div class="m-4 p-4 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-sm text-amber-800 dark:text-amber-200">Личные сообщения заработают после обновления правил базы (Firebase → Firestore → Rules → Publish).</div>`;
    } else if (!tRows && !cRows) {
      content = `<div class="flex-1 flex flex-col items-center justify-center text-center px-8 py-16 text-gray-400">
        <div class="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-gray-900 flex items-center justify-center mb-3">${icon('users', 'w-6 h-6')}</div>
        <p class="text-sm font-medium text-gray-700 dark:text-gray-200">${q ? 'Никого не нашли' : 'Пока нет контактов'}</p>
        <p class="text-xs mt-1 leading-relaxed">${q ? 'Попробуйте другое имя.' : 'Здесь появятся все участники ваших облачных проектов. Пригласите коллег в проект — и пишите им напрямую.'}</p></div>`;
    } else {
      content = `${tRows ? `<div class="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Диалоги</div><div class="px-1.5">${tRows}</div>` : ''}
        ${cRows ? `<div class="px-4 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Контакты · ${contacts.length}</div><div class="px-1.5 pb-4">${cRows}</div>` : ''}`;
    }
    body.innerHTML = `<div class="px-3 pt-3 flex-shrink-0">
        <label class="flex items-center h-9 px-3 rounded-xl bg-gray-100 dark:bg-gray-900 border border-transparent focus-within:border-blue-500 focus-within:bg-white dark:focus-within:bg-gray-900 transition-colors">
          ${icon('search', 'w-4 h-4 text-gray-400 mr-2')}
          <input id="dmSearch" value="${esc(D.search)}" placeholder="Найти человека" autocomplete="off" class="bg-transparent outline-none text-sm w-full text-gray-900 dark:text-white placeholder-gray-400">
        </label>
      </div>
      <div id="dmList" class="flex-1 min-h-0 overflow-y-auto pt-1">${content}</div>`;
    icons(body); icons(h);
    const search = $('dmSearch');
    search.addEventListener('input', () => {
      D.search = search.value;
      const pos = search.selectionStart;
      renderList();
      const s2 = $('dmSearch'); s2.focus({ preventScroll: true }); s2.setSelectionRange(pos, pos);
    });
    $('dmList').addEventListener('click', (e) => {
      const t = e.target.closest('[data-thread]');
      if (t) return openThread(t.dataset.thread);
      const c = e.target.closest('[data-contact]');
      if (c) openThread(threadIdWith(c.dataset.contact));
    });
  }

  // ---------- диалог ----------
  function stopThread() { if (D.unsubMsgs) { D.unsubMsgs(); D.unsubMsgs = null; } D.messages = []; D.failed.clear(); }
  function backToList() { stopThread(); D.active = null; renderList(); }

  function openThread(id) {
    if (!myId() || !String(id).split('_').includes(myId())) return;
    ensurePanel();
    if (!panelOpen()) { $('dmBackdrop').classList.remove('hidden'); requestAnimationFrame(() => $('dmPanel').classList.remove('translate-x-full')); subscribeThreads(); rebuildContacts(); }
    stopThread();
    D.active = { id, other: otherOf(D.threads.get(id), id) };
    renderThread();
    D.unsubMsgs = db.collection('dms').doc(id).collection('messages').orderBy('timestamp').limitToLast(150)
      .onSnapshot({ includeMetadataChanges: true }, (snap) => {
        D.messages = snap.docs.map((d) => {
          const data = d.data({ serverTimestamps: 'estimate' });
          const t = data.timestamp;
          return { id: d.id, data, ts: t && t.toMillis ? t.toMillis() : (data.clientTs || Date.now()), pending: d.metadata.hasPendingWrites };
        });
        D.messages.forEach((m) => D.failed.delete(m.id));
        renderMessages();
        markThreadRead();
      }, (err) => {
        console.warn('dm messages', err && err.code);
        const box = $('dmMessages');
        if (box) box.innerHTML = `<div class="m-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-xs text-amber-800 dark:text-amber-200">${err && err.code === 'permission-denied' ? 'Личные сообщения заработают после обновления правил базы.' : 'Не удалось загрузить сообщения.'}</div>`;
      });
  }

  function contactOf(uid) {
    const t = D.active && D.threads.get(D.active.id);
    return { uid, ...(((t && t.users) || {})[uid] || {}), ...(D.contacts.get(uid) || {}) };
  }

  // ---------- статус собеседника (status.js) ----------
  function statusOf(uid) {
    const BS = window.BlockoStatus;
    return BS ? BS.view(BS.get(uid), Date.now()) : null;
  }
  function statusTag(uid) {
    const v = statusOf(uid);
    return v ? ` <span class="font-normal text-gray-500 dark:text-gray-400" title="${esc(window.BlockoStatus.badge(window.BlockoStatus.get(uid), null, Date.now()))}">${esc(v.emoji || '💬')}</span>` : '';
  }
  if (window.BlockoStatus) {
    let t = null;
    window.BlockoStatus.onChange((uid) => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (!panelOpen()) return;
        if (D.active) { if (!uid || uid === D.active.other) paintThreadHeader(); return; }
        const s = document.getElementById('dmSearch');
        if (!s || document.activeElement !== s) renderList();
      }, 300);
    });
  }

  function paintThreadHeader() {
    const c = contactOf(D.active.other);
    const st = statusOf(D.active.other);
    const where = c.boards && c.boards.size ? `Общие проекты: ${[...c.boards].slice(0, 3).join(', ')}` : 'Личный диалог';
    const boards = st ? `${window.BlockoStatus.badge(window.BlockoStatus.get(D.active.other), null, Date.now())} · ${where}` : where;
    $('dmHeader').innerHTML = headerHtml(`<button type="button" data-dm="back" class="w-8 h-8 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-white flex-shrink-0" title="Назад" aria-label="Назад">${icon('arrow-left', 'w-4 h-4')}</button>${av(c, 'w-8 h-8')}`, esc(c.name || 'Участник'), esc(boards))
      .replace('<button type="button" data-dm="close"', `${canCall(D.threads.get(D.active.id)) ? `<button type="button" data-dm="call" class="w-8 h-8 flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-emerald-600" title="Позвонить" aria-label="Позвонить">${icon('phone', 'w-4 h-4')}</button>` : ''}<button type="button" data-dm="block" class="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-red-500" title="${iBlocked(D.threads.get(D.active.id)) ? 'Разблокировать' : 'Заблокировать'}" aria-label="${iBlocked(D.threads.get(D.active.id)) ? 'Разблокировать' : 'Заблокировать'}">${icon('ban', 'w-4 h-4')}</button><button type="button" data-dm="delete" class="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-red-500" title="Удалить переписку" aria-label="Удалить переписку">${icon('trash-2', 'w-4 h-4')}</button><button type="button" data-dm="close"`);
    bindHeader();
    icons($('dmHeader'));
  }
  function renderThreadHeader() {
    if (!D.active) return;
    paintThreadHeader();
    renderMessages(true);
  }

  function renderThread() {
    renderThreadHeader();
    const body = $('dmBody');
    body.innerHTML = `<div id="dmMessages" class="flex-1 min-h-0 overflow-y-auto px-3 py-3 flex flex-col"></div>
      <div id="dmBlockedNote" class="hidden border-t border-gray-200 dark:border-gray-800 p-3 flex-shrink-0 text-center text-[13px] text-gray-500 dark:text-gray-400" style="padding-bottom:max(.75rem, env(safe-area-inset-bottom))"></div>
      <div id="dmComposer" class="border-t border-gray-200 dark:border-gray-800 p-3 flex-shrink-0" style="padding-bottom:max(.75rem, env(safe-area-inset-bottom))">
        <div class="flex items-end gap-1.5">
          <label class="cursor-pointer w-10 h-10 flex items-center justify-center rounded-xl text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 flex-shrink-0" title="Фото">${icon('image', 'w-5 h-5')}<input id="dmFile" type="file" accept="image/*" class="hidden"></label>
          <div class="flex-1 min-w-0 flex items-end bg-gray-100 dark:bg-gray-900 rounded-2xl border border-transparent focus-within:border-blue-500 transition-colors">
            <textarea id="dmInput" rows="1" maxlength="5000" placeholder="Сообщение…" class="flex-1 min-w-0 bg-transparent px-3.5 py-2.5 outline-none resize-none text-[16px] sm:text-sm leading-5 max-h-[140px] text-gray-900 dark:text-white placeholder-gray-400"></textarea>
          </div>
          <button id="dmSend" type="button" class="w-10 h-10 flex items-center justify-center rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex-shrink-0 active:scale-95" title="Отправить" aria-label="Отправить">${icon('send-horizontal', 'w-5 h-5')}</button>
        </div>
      </div>`;
    icons(body);
    const input = $('dmInput');
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const autosize = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 140)}px`; };
    input.addEventListener('input', autosize);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !coarse) { e.preventDefault(); send(); } });
    input.addEventListener('paste', (e) => { const f = e.clipboardData && e.clipboardData.files && e.clipboardData.files[0]; if (f && f.type.startsWith('image/')) { e.preventDefault(); sendImage(f); } });
    $('dmSend').addEventListener('click', send);
    $('dmFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) sendImage(f); });
    $('dmBlockedNote').addEventListener('click', (e) => { if (e.target.closest('[data-dmblock]')) blockAction('unblock'); });
    $('dmMessages').addEventListener('click', (e) => {
      const act = e.target.closest('[data-dmdel]');
      if (act) { deleteAction(act.dataset.dmdel, act); return; }
      if (e.target.closest('[data-dmcallback]')) { callActive(); return; }
      const del = e.target.closest('[data-del]');
      if (del) { db.collection('dms').doc(D.active.id).collection('messages').doc(del.dataset.del).delete().catch(() => showSystemToast('Ошибка', 'Не удалось удалить сообщение.', 'alert-circle', 'text-red-500', 'bg-red-50')); return; }
      const retry = e.target.closest('[data-retry]');
      if (retry) { const p = D.failed.get(retry.dataset.retry); if (p) { D.failed.delete(retry.dataset.retry); write(retry.dataset.retry, p); } return; }
      const img = e.target.closest('img[data-full]');
      if (img) window.open(img.dataset.full, '_blank', 'noopener');
    });
    renderMessages(true);
    setTimeout(() => { if (window.matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true }); }, 320);
  }

  function linkify(text) {
    return String(text || '').split(/(https?:\/\/[^\s<>"'`]+)/g).map((part, i) => {
      if (i % 2 === 0) return esc(part);
      const m = part.match(/[.,!?;:)\]]+$/); const tail = m ? m[0] : ''; const url = tail ? part.slice(0, -tail.length) : part;
      const safe = safeUrl(url);
      return safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer" class="underline underline-offset-2">${esc(url)}</a>${esc(tail)}` : esc(part);
    }).join('');
  }
  const isBigEmoji = (t) => { const s = String(t || '').trim(); return !!s && s.length <= 24 && /^[\p{Extended_Pictographic}\p{Emoji_Component}‍️\s]+$/u.test(s) && (s.match(/\p{Extended_Pictographic}/gu) || []).length <= 3; };

  function renderMessages(toBottom) {
    const box = $('dmMessages');
    if (!box || !D.active) return;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    const t = D.threads.get(D.active.id) || {};
    const otherRead = Number(((t.readAt || {})[D.active.other]) || 0);
    const cut = hiddenAt(t);
    const list = D.messages.filter((m) => !cut || m.ts > cut);
    const banner = deleteBannerHtml(t);
    applyBlockState(t);
    D.failed.forEach((p, id) => list.push({ id, data: p, ts: p.clientTs, failed: true }));
    if (!list.length) {
      const c = contactOf(D.active.other);
      box.innerHTML = banner + `<div class="m-auto text-center px-8 text-gray-400">${av(c, 'w-14 h-14 mx-auto mb-3')}<p class="text-sm font-medium text-gray-700 dark:text-gray-200">${esc(c.name || 'Участник')}</p><p class="text-xs mt-1">Напишите первое сообщение — оно придёт лично.</p></div>`;
      return;
    }
    let prev = null;
    let html = '';
    list.forEach((m) => {
      const d = m.data || {};
      const mine = d.user && d.user.id === myId();
      const day = new Date(m.ts).toDateString();
      if (!prev || new Date(prev.ts).toDateString() !== day) {
        const now = new Date(); const y = new Date(); y.setDate(now.getDate() - 1);
        const label = day === now.toDateString() ? 'Сегодня' : day === y.toDateString() ? 'Вчера' : new Date(m.ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
        html += `<div class="flex justify-center my-3"><span class="text-[11px] font-medium text-gray-500 bg-gray-100 dark:bg-gray-900 px-2.5 py-0.5 rounded-full">${label}</span></div>`;
      }
      const grouped = prev && prev.data && prev.data.user && d.user && prev.data.user.id === d.user.id && m.ts - prev.ts < 5 * 60e3;
      const status = !mine ? '' : m.failed ? icon('alert-circle', 'w-3.5 h-3.5') : m.pending ? icon('clock', 'w-3.5 h-3.5') : (m.ts <= otherRead ? icon('check-check', 'w-3.5 h-3.5') : icon('check', 'w-3.5 h-3.5'));
      const time = new Date(m.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      // Строка о звонке (direct-call.js): «Пропущенный звонок» с «Перезвонить», «Звонок · 4 мин»
      if (d.call && typeof d.call.kind === 'string') {
        html += callRow(d, mine, time, canCall(D.threads.get(D.active.id)));
        prev = m;
        return;
      }
      const big = !d.attachment && isBigEmoji(d.text);
      let content = '';
      if (d.attachment && d.attachment.type === 'image') {
        const url = m.preview || safeUrl(d.attachment.url);
        if (url) content += `<img src="${esc(url)}" ${m.uploading ? '' : `data-full="${esc(url)}"`} alt="" loading="lazy" class="block max-w-[240px] max-h-[300px] rounded-xl ${m.uploading ? 'opacity-60' : 'cursor-zoom-in'} mb-1">`;
      }
      if (d.text) content += big ? `<span class="text-4xl leading-tight">${esc(String(d.text).trim())}</span>` : `<span class="whitespace-pre-wrap break-words">${linkify(d.text)}</span>`;
      const bubble = big || (d.attachment && !d.text) ? 'px-0 py-0' : `px-3 py-1.5 rounded-2xl ${mine ? 'bg-blue-600 text-white rounded-br-md' : 'bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 rounded-bl-md'}`;
      html += `<div class="group flex ${mine ? 'justify-end' : 'justify-start'} ${grouped ? 'mt-0.5' : 'mt-2.5'}">
        <div class="relative max-w-[82%] flex flex-col ${mine ? 'items-end' : 'items-start'}">
          <div class="${bubble} text-[14px] leading-snug">${content}
            <span class="inline-flex items-center gap-0.5 float-right ml-2 mt-1.5 -mb-0.5 text-[10.5px] ${mine && !big && !(d.attachment && !d.text) ? 'text-white/70' : 'text-gray-400'}">${time}${status}</span>
          </div>
          ${m.failed ? `<button data-retry="${esc(m.id)}" class="mt-1 text-[11.5px] font-semibold text-red-600 underline">Не отправлено · Повторить</button>` : ''}
          ${mine && !m.pending && !m.failed && !m.uploading ? `<button data-del="${esc(m.id)}" class="absolute top-1/2 -translate-y-1/2 -left-8 w-7 h-7 hidden group-hover:flex items-center justify-center rounded-lg text-gray-400 hover:text-red-500 hover:bg-gray-100 dark:hover:bg-gray-800" title="Удалить" aria-label="Удалить">${icon('trash-2', 'w-3.5 h-3.5')}</button>` : ''}
        </div>
      </div>`;
      prev = m;
    });
    box.innerHTML = banner + html;
    icons(box);
    if (toBottom || near) box.scrollTop = box.scrollHeight;
  }

  // ---------- удаление переписки ----------
  function deleteBannerHtml(t) {
    const r = t && t.deleteRequest;
    if (!r) return '';
    const name = esc(contactOf(D.active.other).name || 'Собеседник');
    const btn = (k, text, cls) => `<button type="button" data-dmdel="${k}" class="h-8 px-3 rounded-lg text-xs font-semibold ${cls}">${text}</button>`;
    if (r.by === myId()) {
      return `<div class="sticky top-0 z-10 mb-2 p-3 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/95 dark:bg-amber-900/30 backdrop-blur text-[13px] text-amber-900 dark:text-amber-100">
        Вы предложили удалить переписку у обоих. Ждём, когда ${name} подтвердит.
        <div class="mt-2 flex gap-2">${btn('cancel', 'Отменить запрос', 'bg-white/80 dark:bg-gray-900/60 border border-amber-200 dark:border-amber-500/30')}</div></div>`;
    }
    return `<div class="sticky top-0 z-10 mb-2 p-3 rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50/95 dark:bg-red-900/30 backdrop-blur text-[13px] text-red-900 dark:text-red-100">
      ${name} предлагает удалить всю переписку у вас обоих. Сообщения удалятся навсегда.
      <div class="mt-2 flex flex-wrap gap-2">${btn('accept', 'Удалить у обоих', 'bg-red-600 hover:bg-red-500 text-white')}${btn('decline', 'Оставить', 'bg-white/80 dark:bg-gray-900/60 border border-red-200 dark:border-red-500/30')}</div></div>`;
  }

  function closeDeleteSheet() { const el = $('dmDelSheet'); if (el) el.remove(); }
  function openDeleteSheet() {
    if (!D.active) return;
    closeDeleteSheet();
    const t = D.threads.get(D.active.id) || {};
    const name = esc(contactOf(D.active.other).name || 'собеседник');
    const pending = t.deleteRequest && t.deleteRequest.by === myId();
    const sheet = document.createElement('div');
    sheet.id = 'dmDelSheet';
    sheet.className = 'absolute inset-0 z-20 flex items-end sm:items-center justify-center bg-black/30 dark:bg-black/50';
    sheet.innerHTML = `<div class="w-full sm:w-[360px] m-0 sm:m-4 rounded-t-2xl sm:rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-4" role="dialog" aria-modal="true" aria-label="Удалить переписку">
        <div class="text-base font-semibold text-gray-900 dark:text-white">Удалить переписку?</div>
        <p class="mt-1 text-[13px] text-gray-500 dark:text-gray-400">Выберите, у кого убрать эту переписку.</p>
        <div class="mt-4 grid gap-2">
          <button type="button" data-dmdel="me" class="w-full text-left p-3 rounded-xl border border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700">
            <b class="block text-sm text-gray-900 dark:text-white">Удалить у меня</b>
            <span class="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">Диалог исчезнет только у вас. Если ${name} напишет снова, вы увидите новые сообщения.</span></button>
          <button type="button" data-dmdel="both" ${pending ? 'disabled' : ''} class="w-full text-left p-3 rounded-xl border border-red-200 dark:border-red-500/30 hover:border-red-300 disabled:opacity-60">
            <b class="block text-sm text-red-600 dark:text-red-400">${pending ? 'Запрос уже отправлен' : 'Удалить у обоих'}</b>
            <span class="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">Собеседник получит запрос. Когда подтвердит — сообщения удалятся у вас обоих навсегда.</span></button>
          <button type="button" data-dmdel="close" class="h-10 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800">Отмена</button>
        </div></div>`;
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) return closeDeleteSheet();
      const b = e.target.closest('[data-dmdel]');
      if (b) deleteAction(b.dataset.dmdel, b);
    });
    $('dmPanel').appendChild(sheet);
  }

  async function deleteAction(kind, btn) {
    if (!D.active) return;
    const id = D.active.id;
    const ref = db.collection('dms').doc(id);
    const fail = (err) => {
      console.warn('dm delete', err && err.code);
      showSystemToast('Не получилось', err && err.code === 'permission-denied' ? 'Обновите правила базы в Firebase и попробуйте снова.' : 'Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50');
    };
    if (kind === 'close') return closeDeleteSheet();
    try {
      if (kind === 'me') {
        await ref.set({ hiddenFor: { [myId()]: Date.now() }, unread: { [myId()]: 0 } }, { merge: true });
        closeDeleteSheet();
        backToList();
        showSystemToast('Переписка удалена у вас', 'Новые сообщения от собеседника снова появятся здесь.', 'trash-2', 'text-gray-500', 'bg-gray-100 dark:bg-gray-800');
      } else if (kind === 'both') {
        await ref.set({ deleteRequest: { by: myId(), at: Date.now() } }, { merge: true });
        closeDeleteSheet();
        showSystemToast('Запрос отправлен', 'Сообщения удалятся у обоих, когда собеседник подтвердит.', 'send', 'text-blue-500', 'bg-blue-50 dark:bg-blue-900/30');
      } else if (kind === 'cancel' || kind === 'decline') {
        await ref.update({ deleteRequest: FV().delete() });
        showSystemToast(kind === 'cancel' ? 'Запрос отменён' : 'Переписка сохранена', kind === 'cancel' ? 'Переписка останется у вас обоих.' : 'Сообщения останутся у вас обоих.', 'check', 'text-emerald-500', 'bg-emerald-50 dark:bg-emerald-900/20');
      } else if (kind === 'accept') {
        if (btn) { btn.disabled = true; btn.textContent = 'Удаляем…'; }
        stopThread();
        // Удаляем сообщения пачками, затем сам диалог (правила разрешают это только второму участнику)
        for (let guard = 0; guard < 50; guard++) {
          const snap = await ref.collection('messages').limit(400).get();
          if (snap.empty) break;
          const batch = db.batch();
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
        D.active = null; // чтобы слушатель диалогов не принял удаление за действие собеседника
        await ref.delete();
        renderList();
        showSystemToast('Переписка удалена', 'Сообщения удалены у вас обоих.', 'trash-2', 'text-gray-500', 'bg-gray-100 dark:bg-gray-800');
      }
    } catch (err) {
      if (btn) { btn.disabled = false; }
      fail(err);
    }
  }

  // ---------- блокировка (пункт 45) ----------
  // dms/{id}.blocked.{uid} = время: этот участник заблокировал собеседника. Пока отметка стоит,
  // правила базы не дают никому из двоих писать в диалог; снять может только тот, кто поставил.
  const iBlocked = (t) => !!(t && t.blocked && t.blocked[myId()]);
  const blockedMe = (t) => !!(t && t.blocked && Object.keys(t.blocked).some((k) => k !== myId() && t.blocked[k]));

  function applyBlockState(t) {
    const note = $('dmBlockedNote'), comp = $('dmComposer');
    if (!note || !comp || !D.active) return;
    const name = esc(contactOf(D.active.other).name || 'Собеседник');
    let html = '';
    if (iBlocked(t)) html = `${name} в чёрном списке, новых сообщений в этом диалоге не будет. <button type="button" data-dmblock="1" class="ml-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline">Разблокировать</button>`;
    else if (blockedMe(t)) html = 'Отправка сообщений в этот диалог ограничена.';
    note.innerHTML = html;
    note.classList.toggle('hidden', !html);
    comp.classList.toggle('hidden', !!html);
  }

  function closeBlockSheet() { const el = $('dmBlockSheet'); if (el) el.remove(); }
  function openBlockSheet() {
    if (!D.active) return;
    const t = D.threads.get(D.active.id) || {};
    if (iBlocked(t)) return blockAction('unblock');
    closeBlockSheet();
    const name = esc(contactOf(D.active.other).name || 'собеседника');
    const sheet = document.createElement('div');
    sheet.id = 'dmBlockSheet';
    sheet.className = 'absolute inset-0 z-20 flex items-end sm:items-center justify-center bg-black/30 dark:bg-black/50';
    sheet.innerHTML = `<div class="w-full sm:w-[360px] m-0 sm:m-4 rounded-t-2xl sm:rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-4" role="dialog" aria-modal="true" aria-label="Заблокировать">
        <div class="text-base font-semibold text-gray-900 dark:text-white">Заблокировать ${name}?</div>
        <p class="mt-1 text-[13px] text-gray-500 dark:text-gray-400">Новых сообщений в этом диалоге не будет, пока вы не разблокируете. Переписка останется, общие проекты не меняются.</p>
        <div class="mt-4 grid gap-2">
          <button type="button" data-dmblk="block" class="h-10 rounded-xl text-sm font-semibold bg-red-600 hover:bg-red-500 text-white">Заблокировать</button>
          <button type="button" data-dmblk="close" class="h-10 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800">Отмена</button>
        </div></div>`;
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) return closeBlockSheet();
      const b = e.target.closest('[data-dmblk]');
      if (!b) return;
      if (b.dataset.dmblk === 'close') return closeBlockSheet();
      b.disabled = true;
      blockAction('block');
    });
    $('dmPanel').appendChild(sheet);
  }

  async function blockAction(kind) {
    if (!D.active) return;
    const ref = db.collection('dms').doc(D.active.id);
    try {
      if (kind === 'block') {
        await ref.set({ blocked: { [myId()]: Date.now() } }, { merge: true });
        closeBlockSheet();
        showSystemToast('Заблокировано', 'Новых сообщений в этом диалоге не будет. Снять блокировку можно в любой момент.', 'ban', 'text-red-500', 'bg-red-50 dark:bg-red-900/20');
      } else {
        await ref.set({ blocked: { [myId()]: FV().delete() } }, { merge: true });
        showSystemToast('Разблокировано', 'Снова можно переписываться.', 'check', 'text-emerald-500', 'bg-emerald-50 dark:bg-emerald-900/20');
      }
      renderThreadHeader();
    } catch (err) {
      closeBlockSheet();
      console.warn('dm block', err && err.code);
      showSystemToast('Не получилось', err && err.code === 'permission-denied' ? 'Обновите правила базы в Firebase и попробуйте снова.' : 'Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50');
    }
  }

  function markThreadRead() {
    if (!D.active || !panelOpen() || !pageVisible()) return;
    const t = D.threads.get(D.active.id);
    if (!t) return;
    const unread = Number(((t.unread || {})[myId()]) || 0);
    const latest = D.messages.reduce((mx, m) => (m.data.user && m.data.user.id !== myId() && m.ts > mx ? m.ts : mx), 0);
    const myRead = Number(((t.readAt || {})[myId()]) || 0);
    if (!unread && latest <= myRead) return;
    if (Date.now() - D.lastReadWrite < 3000 && !unread) return;
    D.lastReadWrite = Date.now();
    db.collection('dms').doc(D.active.id).set({ unread: { [myId()]: 0 }, readAt: { [myId()]: Date.now() } }, { merge: true }).catch(() => {});
  }

  function write(id, payload) {
    const tid = D.active.id;
    const other = D.active.other;
    const members = [myId(), other].sort();
    const c = contactOf(other);
    const tRef = db.collection('dms').doc(tid);
    const preview = payload.text ? String(payload.text).replace(/\s+/g, ' ').slice(0, 140) : '🖼 Фото';
    const batch = db.batch();
    batch.set(tRef, {
      members,
      users: { [myId()]: pub(me()), [other]: pub(c) },
      lastMessage: { text: preview, from: myId(), at: Date.now() },
      updatedAt: FV().serverTimestamp(),
      unread: { [other]: FV().increment(1), [myId()]: 0 },
      readAt: { [myId()]: Date.now() },
    }, { merge: true });
    batch.set(tRef.collection('messages').doc(id), { ...payload, timestamp: FV().serverTimestamp() });
    batch.commit().catch((err) => {
      console.error('dm send', err);
      D.failed.set(id, payload);
      renderMessages(true);
      showSystemToast('Не отправлено', err && err.code === 'permission-denied' ? 'Нужно обновить правила базы в Firebase.' : 'Проверьте интернет и нажмите «Повторить».', 'alert-circle', 'text-red-500', 'bg-red-50');
    });
  }
  const payloadBase = () => ({ text: '', user: { id: myId(), ...pub(me()) }, clientTs: Date.now() });

  function send() {
    const input = $('dmInput');
    if (!input || !D.active) return;
    const text = input.value.replace(/\s+$/g, '');
    if (!text.trim()) return;
    input.value = '';
    input.style.height = 'auto';
    write(db.collection('dms').doc().id, { ...payloadBase(), text });
    input.focus({ preventScroll: true });
  }

  async function sendImage(file) {
    if (!D.active) return;
    if (!navigator.onLine) return showSystemToast('Офлайн', 'Фото можно отправить только с интернетом.', 'wifi-off', 'text-amber-500', 'bg-amber-50');
    if (file.size > 16 * 1024 * 1024) return showSystemToast('Слишком большой файл', 'Картинка больше 16 МБ.', 'alert-circle', 'text-red-500', 'bg-red-50');
    const id = db.collection('dms').doc().id;
    const preview = URL.createObjectURL(file);
    const temp = { id, data: { ...payloadBase(), attachment: { type: 'image' } }, ts: Date.now(), uploading: true, preview };
    D.messages.push(temp);
    renderMessages(true);
    try {
      let url;
      if (window.BlockoBilling) {
        url = (await BlockoBilling.uploadImage(file, { kind: 'personal' })).url; // личные сообщения — не в хранилище команды
      } else {
        const fd = new FormData(); fd.append('image', file);
        const res = await fetch(`https://api.imgbb.com/1/upload?key=${IMGBB_KEY}`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!data || !data.success) throw new Error('upload');
        url = data.data.url;
      }
      D.messages = D.messages.filter((m) => m !== temp);
      write(id, { ...payloadBase(), attachment: { type: 'image', url, name: file.name } });
    } catch (e) {
      D.messages = D.messages.filter((m) => m !== temp);
      renderMessages();
      showSystemToast('Ошибка', 'Не удалось загрузить фото.', 'alert-circle', 'text-red-500', 'bg-red-50');
    } finally { setTimeout(() => URL.revokeObjectURL(preview), 30000); }
  }

  // =================================================================
  // Запуск
  // =================================================================
  function onBoards() {
    if (window.BlockoTasks) BlockoTasks.onBoards();
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => loadPulse(false), 500);
    rebuildContacts();
    subscribeThreads();
    if (panelOpen() && !D.active) renderList();
  }

  document.addEventListener('visibilitychange', () => { if (pageVisible()) { markThreadRead(); loadPulse(false); } });
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, unlockAudio, { once: true, passive: true }));
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'blocko-open-dm' && e.data.threadId) openThread(e.data.threadId); });
  }
  setInterval(() => { if (pageVisible()) loadPulse(false); }, PULSE_TTL + 5000);

  window.BlockoHome = { onBoards, openMessages, closeMessages, openThread, refreshPulse: () => loadPulse(true), renderPulseFrom: renderPulse, applyProjectStats: () => applyProjectStats(), _state: D };
})();
