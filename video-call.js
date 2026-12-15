// =====================================================================
// Созвон проекта — окно видеозвонка внутри Blocko (Cloudflare Realtime, движок в call-engine.js).
//
// Кнопка «Созвон» в шапке проекта (#btnCall) появляется, только когда звонки
// подключены на сервере (callsStatus). Звук и видео идут через Cloudflare Realtime: сервер (callSfu)
// пускает только участников проекта; звонок один на проект (scope «b:<boardId>»).
// Кто что отправляет — в presence.callMedia { s: сессия, t: «mic,cam,screen», mic, cam, scr, hand }.
// Минуты видео считает сервер (callBeat раз в минуту): за 10 минут до конца — предупреждение,
// кончились — камеры и экран выключаются, разговор продолжается голосом.
//
// «Идёт созвон»: кто в звонке, пишет отметку в boards/{id}/presence/{uid}
// (callAt — раз в 45 секунд, пока в звонке; callSince — когда вошёл; 0 — вышел).
// Свежая отметка (до 2 минут) у кого-то другого → зелёная точка на кнопке и плашка
// «Идёт созвон · Присоединиться» (её можно скрыть до следующего созвона).
//
// API: BlockoCall.start(), leave(), minimize(), expand(), active(), inCall()
// Перед входом — своя проверка камеры и микрофона (видео, уровень звука, выбор устройств,
// войти без камеры/микрофона; выбор запоминается).
// Окно сворачивается в маленькое (перетаскивается, место запоминается), звонок при этом не прерывается.
// «Позвать» — выбрать, кого из команды позвать: им придёт пуш и сообщение в Telegram (callInvite).
// Ссылка board.html?b=…&call=1 (из уведомления) сразу открывает проверку камеры перед входом.
// Созвон по задаче: кнопка «Созвон» в карточке. Комната та же (одна на проект), но у всех видно,
// по какой задаче говорят (presence.callCard/callCardTitle), а в окне — кнопка «Открыть задачу».
// Итог: кто уходит из созвона последним, тот пишет в чат проекта «Созвон · 24 мин · кто был»
// (id сообщения — от времени начала созвона, так что двое ушедших одновременно не напишут дважды).
// =====================================================================
(function (global) {
  'use strict';

  const STATUS_KEY = 'blocko_calls_ready';
  const STATUS_TTL_MS = 10 * 60 * 1000;
  const LIVE_MS = 2 * 60 * 1000;
  const BEAT_MS = 45 * 1000;
  const HIDE_KEY = 'blocko_call_banner_hidden';
  const S = {
    rtc: null, wrap: null, starting: false, usageTimer: null, joinedAt: 0,
    live: new Map(), beat: null, liveOff: false, unsub: null, banner: null, ready: false, mini: false, pre: null, topic: null, met: new Map(), callStart: 0,
  };

  const boardId = () => (typeof BOARD_ID !== 'undefined' ? BOARD_ID : null);
  const isLocal = () => (typeof isLocalBoard !== 'undefined' && isLocalBoard) || String(boardId() || '').startsWith('local_');
  const boardTitle = () => (typeof boardData !== 'undefined' && boardData && boardData.title) || 'Проект';
  const toast = (title, desc, icon = 'video-off', color = 'text-amber-500', bg = 'bg-amber-50 dark:bg-amber-900/20') => {
    if (typeof global.showSystemToast === 'function') global.showSystemToast(title, desc, icon, color, bg);
  };
  const icons = (root) => { if (global.lucide) global.lucide.createIcons({ root }); };
  /** Карточка по id в загруженных колонках доски: { colId, card } */
  function findCard(cardId) {
    const cols = typeof columns !== 'undefined' && Array.isArray(columns) ? columns : [];
    for (const c of cols) {
      const card = (c.cards || []).find((x) => String(x.id) === String(cardId));
      if (card) return { colId: c.id, card };
    }
    return null;
  }
  const cardTitleOf = (card) => String((card && card.title) || 'Задача').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Задача';
  const windowTitle = () => (S.topic ? `Созвон · ${S.topic.title}` : `Созвон · ${boardTitle()}`);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- кнопка в шапке ----------
  function injectButton() {
    if (document.getElementById('btnCall')) return document.getElementById('btnCall');
    const chat = document.getElementById('btnChat');
    if (!chat || !chat.parentElement) return null;
    const b = document.createElement('button');
    b.id = 'btnCall';
    b.type = 'button';
    b.className = 'hidden w-9 h-9 items-center justify-center rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors relative';
    b.title = 'Созвон с командой проекта';
    b.setAttribute('aria-label', 'Созвон с командой проекта');
    b.innerHTML = '<i data-lucide="video" class="w-4 h-4 pointer-events-none"></i><span data-call-dot class="hidden absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-gray-950"></span>';
    b.addEventListener('click', () => (S.rtc ? focusWindow() : start()));
    chat.parentElement.insertBefore(b, chat);
    icons(b);
    return b;
  }

  function showButton(on) {
    S.ready = !!on;
    const b = injectButton();
    if (!b) return;
    b.classList.toggle('hidden', !on);
    b.classList.toggle('flex', !!on);
    if (on) { subscribeLive(); injectCardButton(); watchCardView(); }
    renderLive();
  }
  // Открыли другую карточку — обновляем подпись кнопки «Созвон» в ней
  function watchCardView() {
    const t = document.getElementById('cvTitle');
    if (!t || S.cardObs || typeof MutationObserver === 'undefined') return;
    S.cardObs = new MutationObserver(() => paintCardButton());
    S.cardObs.observe(t, { childList: true, characterData: true, subtree: true });
  }

  function setInCall() { renderLive(); }

  // ---------- «идёт созвон» ----------
  const myUid = () => {
    try { const u = global.firebase && global.firebase.auth().currentUser; if (u) return u.uid; } catch (e) { /* ignore */ }
    return typeof currentUser !== 'undefined' && currentUser ? currentUser.id : null;
  };
  function presenceCol() {
    const fs = typeof db !== 'undefined' && db ? db : (global.firebase && global.firebase.firestore ? global.firebase.firestore() : null);
    return fs && boardId() ? fs.collection('boards').doc(boardId()).collection('presence') : null;
  }
  function markInCall(on) {
    const col = presenceCol(), me = myUid();
    if (!col || !me || S.liveOff) return;
    const now = Date.now();
    const topic = on && S.topic ? S.topic : null;
    col.doc(me).set({ callAt: on ? now : 0, callSince: on ? (S.joinedAt || now) : 0, callCard: topic ? String(topic.cardId).slice(0, 128) : '', callCardTitle: topic ? topic.title : '', callMedia: on ? mediaInfo() : null, lastActive: now }, { merge: true })
      .catch((err) => { if (err && err.code === 'permission-denied') S.liveOff = true; });
  }
  function startBeat() {
    stopBeat(false);
    markInCall(true);
    S.beat = setInterval(() => markInCall(true), BEAT_MS);
  }
  function stopBeat(write = true) {
    if (S.beat) { clearInterval(S.beat); S.beat = null; }
    if (write) markInCall(false);
  }
  function subscribeLive() {
    if (S.unsub || S.liveOff) return;
    const col = presenceCol();
    if (!col) return;
    S.unsub = col.onSnapshot((snap) => {
      S.live = new Map();
      snap.docs.forEach((d) => { const v = d.data() || {}; if (typeof v.callAt === 'number' && v.callAt > 0) S.live.set(d.id, v); });
      noteMet();
      renderLive();
      if (S.rtc) syncRemote();
    }, () => { S.liveOff = true; S.unsub = null; });
  }
  /** Кто сейчас в созвоне, кроме меня: [{ uid, name, avatar, since }] (раньше вошедшие — первыми) */
  function othersInCall(now = Date.now()) {
    const me = myUid();
    const users = (typeof boardData !== 'undefined' && boardData && boardData.users) || {};
    const out = [];
    S.live.forEach((v, uid) => {
      if (uid === me || now - v.callAt > LIVE_MS) return;
      const u = users[uid] || {};
      out.push({ uid, name: u.name || 'Участник', avatar: typeof u.avatar === 'string' && /^https:\/\//.test(u.avatar) ? u.avatar : '', since: v.callSince || v.callAt, card: typeof v.callCard === 'string' ? v.callCard : '', cardTitle: typeof v.callCardTitle === 'string' ? v.callCardTitle : '' });
    });
    return out.sort((a, b) => a.since - b.since);
  }
  function namesText(list) {
    const first = list[0].name.split(' ')[0];
    if (list.length === 1) return first;
    if (list.length === 2) return `${first} и ${list[1].name.split(' ')[0]}`;
    return `${first} и ещё ${list.length - 1}`;
  }
  function hiddenFor() { try { return sessionStorage.getItem(HIDE_KEY) || ''; } catch (e) { return ''; } }
  function renderLive() {
    const b = document.getElementById('btnCall');
    const mine = !!S.rtc;
    const others = S.ready ? othersInCall() : [];
    if (b) {
      const dot = b.querySelector('[data-call-dot]');
      if (dot) dot.classList.toggle('hidden', !mine && !others.length);
      if (dot) dot.classList.toggle('animate-pulse', !mine && !!others.length);
      b.classList.toggle('text-emerald-600', mine || !!others.length);
      b.title = mine ? (S.mini ? 'Вы в созвоне — развернуть окно' : 'Вы в созвоне')
        : others.length ? `Идёт созвон: ${namesText(others)}. Присоединиться` : 'Созвон с командой проекта';
    }
    renderBanner(mine ? [] : others);
    paintCardButton();
  }
  function renderBanner(others) {
    const callId = others.length ? `${boardId()}:${others[0].since}` : '';
    if (!others.length || hiddenFor() === callId) {
      if (S.banner) { S.banner.remove(); S.banner = null; }
      return;
    }
    if (!S.banner) {
      S.banner = document.createElement('div');
      S.banner.id = 'callLiveBanner';
      S.banner.setAttribute('role', 'status');
      S.banner.className = 'fixed left-1/2 -translate-x-1/2 top-[64px] z-[70] max-w-[calc(100vw-24px)] flex items-center gap-2 pl-2 pr-1.5 py-1.5 rounded-full bg-white dark:bg-gray-900 border border-emerald-200 dark:border-emerald-800/60 shadow-lg shadow-emerald-500/10';
      document.body.appendChild(S.banner);
    }
    const faces = others.slice(0, 3).map((p, i) => p.avatar
      ? `<img src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer" class="w-6 h-6 rounded-full object-cover ring-2 ring-white dark:ring-gray-900 ${i ? '-ml-2' : ''}">`
      : `<span class="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold inline-flex items-center justify-center ring-2 ring-white dark:ring-gray-900 ${i ? '-ml-2' : ''}">${esc((p.name || '?').trim().charAt(0).toUpperCase())}</span>`).join('');
    S.banner.innerHTML = `
      <span class="flex items-center shrink-0">${faces}</span>
      <span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
      <span class="text-xs sm:text-sm font-medium text-gray-800 dark:text-gray-100 truncate">${others[0].cardTitle ? `Созвон по задаче «${esc(others[0].cardTitle)}»` : 'Идёт созвон'} · ${esc(namesText(others))}</span>
      <button type="button" data-call-join class="h-8 px-3 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"><i data-lucide="video" class="w-3.5 h-3.5"></i>Присоединиться</button>
      <button type="button" data-call-hide class="w-7 h-7 rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 inline-flex items-center justify-center shrink-0" title="Скрыть до следующего созвона" aria-label="Скрыть"><i data-lucide="x" class="w-4 h-4"></i></button>`;
    S.banner.querySelector('[data-call-join]').addEventListener('click', () => start());
    S.banner.querySelector('[data-call-hide]').addEventListener('click', () => {
      try { sessionStorage.setItem(HIDE_KEY, callId); } catch (e) { /* ignore */ }
      renderBanner(others);
    });
    icons(S.banner);
  }

  /** Показываем кнопку, только если на сервере подключён Cloudflare Realtime (ответ помним 10 минут) */
  async function checkReady() {
    if (isLocal() || !boardId() || !global.BlockoAPI) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(STATUS_KEY) || 'null');
      if (saved && Date.now() - saved.at < STATUS_TTL_MS) { showButton(!!saved.ready); if (saved.ready) openFromLink(); return; }
    } catch (e) { /* нет sessionStorage */ }
    try {
      const r = await global.BlockoAPI.call('callsStatus', {});
      const ready = !!(r && r.ready);
      try { sessionStorage.setItem(STATUS_KEY, JSON.stringify({ ready, at: Date.now() })); } catch (e) { /* ignore */ }
      showButton(ready);
      if (ready) openFromLink();
    } catch (e) {
      showButton(false);
    }
  }

  /** board.html?b=…&call=1 (ссылка из уведомления «зовёт на созвон») — сразу проверка камеры */
  function openFromLink() {
    let url;
    try { url = new URL(global.location.href); } catch (e) { return; }
    if (url.searchParams.get('call') !== '1') return;
    url.searchParams.delete('call');
    try { global.history.replaceState(global.history.state, '', url.pathname + url.search + url.hash); } catch (e) { /* ignore */ }
    const c = url.searchParams.get('c');
    const f = c ? findCard(c) : null;
    start(f ? { card: { id: f.card.id, title: cardTitleOf(f.card) } } : undefined);
  }

  // ---------- окно звонка ----------
  // ---------- окно звонка: большое или маленькое (звонок идёт, доской можно пользоваться) ----------
  const POS_KEY = 'blocko_call_mini_pos';
  const WRAP_FULL = 'fixed inset-0 z-[1200] flex items-stretch justify-center sm:p-6 bg-gray-950/60 backdrop-blur-sm';
  const WRAP_MINI = 'fixed inset-0 z-[1200] pointer-events-none';
  const PANEL_FULL = 'relative flex flex-col w-full max-w-6xl bg-gray-950 text-white sm:rounded-2xl overflow-hidden shadow-2xl';
  const PANEL_MINI = 'fixed flex flex-col bg-gray-950 text-white rounded-2xl overflow-hidden shadow-2xl ring-1 ring-white/10 pointer-events-auto';
  const btnCls = 'w-8 h-8 inline-flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors shrink-0';
  const ctlCls = 'w-11 h-11 sm:w-12 sm:h-12 inline-flex items-center justify-center rounded-full transition-colors shrink-0 disabled:opacity-40';

  function buildWindow() {
    const wrap = document.createElement('div');
    wrap.id = 'callWindow';
    wrap.className = WRAP_FULL;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Созвон');
    wrap.innerHTML = `
      <div data-call-panel class="${PANEL_FULL}">
        <div data-call-bar class="flex items-center gap-1.5 px-2 sm:px-3 h-12 border-b border-white/10 shrink-0 select-none" style="padding-top:env(safe-area-inset-top)">
          <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0 ml-1"></span>
          <div class="min-w-0 flex-1 ml-1">
            <div data-call-title class="text-sm font-semibold truncate">${esc(windowTitle())}</div>
            <div data-call-sub class="text-[11px] text-white/60 truncate">Подключаем…</div>
          </div>
          <button type="button" data-call-topic class="hidden ${btnCls}" title="Открыть задачу — окно созвона свернётся" aria-label="Открыть задачу"><i data-lucide="square-arrow-out-up-right" class="w-4 h-4"></i></button>
          <button type="button" data-call-invite class="h-8 px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors shrink-0" title="Позвать команду: придёт уведомление на телефон и в Telegram" aria-label="Позвать команду в созвон" aria-haspopup="dialog" aria-expanded="false">
            <i data-lucide="user-plus" class="w-4 h-4"></i><span class="hidden sm:inline">Позвать</span>
          </button>
          <button type="button" data-call-mic class="hidden ${btnCls}" title="Выключить микрофон" aria-label="Выключить микрофон"><i data-lucide="mic" class="w-4 h-4"></i></button>
          <button type="button" data-call-mini class="${btnCls}" title="Свернуть — звонок продолжится, а доской можно пользоваться" aria-label="Свернуть окно звонка"><i data-lucide="minimize-2" class="w-4 h-4"></i></button>
          <button type="button" data-call-full class="hidden ${btnCls}" title="Развернуть" aria-label="Развернуть окно звонка"><i data-lucide="maximize-2" class="w-4 h-4"></i></button>
          <button type="button" data-call-leave class="h-8 px-2.5 sm:px-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold transition-colors shrink-0" title="Выйти из созвона" aria-label="Выйти из созвона">
            <i data-lucide="phone-off" class="w-4 h-4"></i><span data-call-leave-text class="hidden sm:inline">Выйти</span>
          </button>
        </div>
        <div data-call-stage class="relative flex-1 min-h-0 bg-black">
          <div data-call-loading class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/70 text-sm">
            <span class="w-8 h-8 rounded-full border-2 border-white/20 border-t-white animate-spin"></span>
            Подключаем звонок…
          </div>
        </div>
        <div data-call-controls class="hidden items-center justify-center gap-2 sm:gap-3 px-3 py-2.5 border-t border-white/10 shrink-0" style="padding-bottom:max(10px,env(safe-area-inset-bottom))">
          <button type="button" data-ctl="mic" class="${ctlCls}"></button>
          <button type="button" data-ctl="cam" class="${ctlCls}"></button>
          <button type="button" data-ctl="screen" class="hidden ${ctlCls}"></button>
          <button type="button" data-ctl="hand" class="${ctlCls}"></button>
          <span data-ctl-usage class="hidden text-[11px] text-white/55 ml-1 max-w-[9rem] leading-tight"></span>
          <a data-ctl-more target="_blank" rel="noopener" class="hidden text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 underline underline-offset-2 whitespace-nowrap"></a>
        </div>
      </div>`;
    wrap.querySelector('[data-call-leave]').addEventListener('click', () => leave());
    wrap.querySelector('[data-call-mini]').addEventListener('click', () => setMini(true));
    wrap.querySelector('[data-call-full]').addEventListener('click', () => setMini(false));
    wrap.querySelector('[data-call-topic]').addEventListener('click', () => openTopic());
    wrap.querySelector('[data-call-invite]').addEventListener('click', (e) => { e.stopPropagation(); toggleInvite(); });
    wrap.querySelector('[data-call-mic]').addEventListener('click', () => { if (S.rtc) setMic(!S.rtc.mic); });
    wrap.querySelectorAll('[data-ctl]').forEach((b) => b.addEventListener('click', () => {
      const k = b.getAttribute('data-ctl');
      if (!S.rtc) return;
      if (k === 'mic') setMic(!S.rtc.mic);
      else if (k === 'cam') setCam(!S.rtc.cam);
      else if (k === 'screen') (S.rtc.scr ? stopScreen() : startScreen());
      else if (k === 'hand') setHand(!S.rtc.hand);
    }));
    // Двойной клик по полосе маленького окна разворачивает его
    wrap.querySelector('[data-call-bar]').addEventListener('dblclick', (e) => { if (S.mini && !e.target.closest('button')) setMini(false); });
    enableDrag(wrap);
    document.body.appendChild(wrap);
    icons(wrap);
    return wrap;
  }

  const isNarrow = () => (global.innerWidth || 1024) < 640;
  function miniSize() { return isNarrow() ? { w: 168, h: 260 } : { w: 340, h: 236 }; }
  function readPos() {
    try { const p = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); if (p && typeof p.x === 'number' && typeof p.y === 'number') return p; } catch (e) { /* ignore */ }
    return null;
  }
  /** Держим окошко в пределах экрана; по умолчанию — справа внизу */
  function placeMini(panel, pos) {
    const { w, h } = miniSize();
    const vw = global.innerWidth || 1024, vh = global.innerHeight || 768;
    const p = pos || readPos() || { x: vw - w - 16, y: vh - h - (isNarrow() ? 88 : 20) };
    const x = Math.min(Math.max(8, p.x), Math.max(8, vw - w - 8));
    const y = Math.min(Math.max(8, p.y), Math.max(8, vh - h - 8));
    Object.assign(panel.style, { width: `${w}px`, height: `${h}px`, left: `${x}px`, top: `${y}px` });
    return { x, y };
  }

  function setMini(on) {
    if (!S.wrap) return;
    S.mini = !!on;
    const panel = S.wrap.querySelector('[data-call-panel]');
    S.wrap.className = on ? WRAP_MINI : WRAP_FULL;
    panel.className = on ? PANEL_MINI : PANEL_FULL;
    S.wrap.setAttribute('aria-modal', on ? 'false' : 'true');
    if (on) placeMini(panel);
    else Object.assign(panel.style, { width: '', height: '', left: '', top: '' });
    const q = (sel) => S.wrap.querySelector(sel);
    q('[data-call-mini]').classList.toggle('hidden', on);
    q('[data-call-full]').classList.toggle('hidden', !on);
    q('[data-call-sub]').classList.toggle('hidden', on);
    q('[data-call-title]').classList.toggle('text-xs', on);
    q('[data-call-title]').textContent = on ? 'Созвон' : windowTitle();
    q('[data-call-topic]').classList.toggle('hidden', on || !S.topic);
    q('[data-call-bar]').classList.toggle('cursor-move', on);
    q('[data-call-leave-text]').classList.toggle('sm:inline', !on);
    q('[data-call-invite]').classList.toggle('hidden', on);
    q('[data-call-mic]').classList.toggle('hidden', !on || !S.rtc);
    q('[data-call-controls]').classList.toggle('hidden', on || !S.rtc);
    q('[data-call-controls]').classList.toggle('flex', !on && !!S.rtc);
    if (on) closeInvite();
    renderLive();
    renderPeers();
  }

  function enableDrag(wrap) {
    const bar = wrap.querySelector('[data-call-bar]');
    let drag = null;
    bar.addEventListener('pointerdown', (e) => {
      if (!S.mini || e.button > 0 || e.target.closest('button')) return;
      const panel = wrap.querySelector('[data-call-panel]');
      const r = panel.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, panel, id: e.pointerId };
      try { bar.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      // Пока тянем, iframe не должен перехватывать мышь
      const f = panel.querySelector('iframe');
      if (f) f.style.pointerEvents = 'none';
      e.preventDefault();
    });
    bar.addEventListener('pointermove', (e) => {
      if (!drag) return;
      placeMini(drag.panel, { x: e.clientX - drag.dx, y: e.clientY - drag.dy });
    });
    const end = () => {
      if (!drag) return;
      const p = { x: parseFloat(drag.panel.style.left) || 0, y: parseFloat(drag.panel.style.top) || 0 };
      try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch (err) { /* ignore */ }
      const f = drag.panel.querySelector('iframe');
      if (f) f.style.pointerEvents = '';
      drag = null;
    };
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
  }

  // Поворот телефона или смена размера окна — окошко остаётся на экране
  global.addEventListener('resize', () => {
    if (S.wrap && S.mini) placeMini(S.wrap.querySelector('[data-call-panel]'), readPos());
  });

  function setMicState(muted) {
    const b = S.wrap && S.wrap.querySelector('[data-call-mic]');
    if (!b) return;
    b.innerHTML = `<i data-lucide="${muted ? 'mic-off' : 'mic'}" class="w-4 h-4 ${muted ? 'text-red-400' : ''}"></i>`;
    b.title = muted ? 'Включить микрофон' : 'Выключить микрофон';
    b.setAttribute('aria-label', b.title);
    icons(b);
  }

  function setSub(text) {
    const el = S.wrap && S.wrap.querySelector('[data-call-sub]');
    if (el) el.textContent = text;
  }

  function focusWindow() {
    if (S.wrap) { S.wrap.classList.remove('hidden'); setMini(false); }
  }

  function participantsText() {
    if (!S.rtc) return '';
    const n = 1 + othersInCall().length;
    if (n <= 1) return 'Вы пока одни. Нажмите «Позвать» — команде придёт уведомление.';
    return `В созвоне ${n} ${plural(n, 'человек', 'человека', 'человек')}`;
  }
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  // ---------- созвон по задаче ----------
  function setTopic(topic) {
    S.topic = topic && topic.cardId ? { cardId: String(topic.cardId), title: String(topic.title || 'Задача').slice(0, 120) } : null;
    if (!S.wrap) return;
    const t = S.wrap.querySelector('[data-call-title]');
    if (t && !S.mini) t.textContent = windowTitle();
    const b = S.wrap.querySelector('[data-call-topic]');
    if (b) b.classList.toggle('hidden', S.mini || !S.topic);
    if (S.joinedAt) markInCall(true);
  }
  function openTopic() {
    if (!S.topic) return;
    const f = findCard(S.topic.cardId);
    if (!f) return toast('Задача не найдена', 'Возможно, её убрали в архив или удалили.', 'search-x');
    setMini(true);
    if (typeof global.openViewModal === 'function') global.openViewModal(f.colId, f.card.id);
  }
  /** Кнопка «Созвон» в открытой карточке (рядом со «Ссылкой») */
  function injectCardButton() {
    const panel = document.getElementById('cvActionsPanel');
    const row = panel && panel.firstElementChild;
    if (!row || row.querySelector('#cvCallBtn')) return;
    const b = document.createElement('button');
    b.id = 'cvCallBtn';
    b.type = 'button';
    b.className = 'h-10 px-3 inline-flex items-center gap-2 rounded-lg text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-emerald-50 hover:text-emerald-700 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-300 transition-colors';
    b.innerHTML = '<i data-lucide="video" class="w-4 h-4"></i><span data-cv-call-text class="hidden sm:inline">Созвон</span>';
    b.addEventListener('click', () => {
      const v = typeof activeContentView !== 'undefined' && activeContentView ? activeContentView : null;
      const card = typeof viewingCard !== 'undefined' && viewingCard ? viewingCard : null;
      if (!v || !v.cardId) return start();
      start({ card: { id: v.cardId, title: cardTitleOf(card) } });
    });
    const first = row.firstElementChild;
    row.insertBefore(b, first ? first.nextSibling : null);
    icons(b);
    paintCardButton();
  }
  function paintCardButton() {
    const b = document.getElementById('cvCallBtn');
    if (!b) return;
    b.classList.toggle('hidden', !S.ready);
    const v = typeof activeContentView !== 'undefined' && activeContentView ? activeContentView : null;
    const cardId = v && v.cardId ? String(v.cardId) : '';
    const here = cardId && (S.rtc ? (S.topic && S.topic.cardId === cardId) : othersInCall().some((p) => p.card === cardId));
    const txt = b.querySelector('[data-cv-call-text]');
    if (txt) txt.textContent = here ? (S.rtc ? 'В созвоне' : 'Присоединиться') : 'Созвон';
    b.classList.toggle('text-emerald-600', !!here);
    b.title = here ? (S.rtc ? 'Вы обсуждаете эту задачу — развернуть окно' : 'По этой задаче идёт созвон — присоединиться')
      : 'Созвон по этой задаче: команда увидит, о какой задаче речь';
  }

  // ---------- «Позвать команду» ----------
  const INVITE_KEY = 'blocko_call_invited';
  function team() {
    const b = typeof boardData !== 'undefined' && boardData ? boardData : {};
    const me = typeof currentUser !== 'undefined' && currentUser ? currentUser.id : null;
    const users = b.users || {};
    const ids = [...new Set([b.owner, ...(Array.isArray(b.members) ? b.members : [])].filter((x) => typeof x === 'string' && x && x !== me))];
    const live = new Set(othersInCall().map((x) => x.uid));
    return ids.map((uid) => {
      const u = users[uid] || {};
      return { uid, name: String(u.name || 'Участник'), avatar: typeof u.avatar === 'string' && /^https:\/\//.test(u.avatar) ? u.avatar : '', inCall: live.has(uid) };
    }).sort((a, b2) => a.name.localeCompare(b2.name, 'ru'));
  }
  function lastInvite() {
    try { const v = JSON.parse(sessionStorage.getItem(INVITE_KEY) || 'null'); return v && v.b === boardId() ? v.at : 0; } catch (e) { return 0; }
  }
  function closeInvite() {
    const pop = S.wrap && S.wrap.querySelector('[data-invite-pop]');
    if (pop) pop.remove();
    const btn = S.wrap && S.wrap.querySelector('[data-call-invite]');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
  function toggleInvite() {
    if (!S.wrap) return;
    if (S.wrap.querySelector('[data-invite-pop]')) return closeInvite();
    const people = team();
    const pop = document.createElement('div');
    pop.setAttribute('data-invite-pop', '');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Позвать команду в созвон');
    pop.className = 'absolute right-2 sm:right-3 top-14 z-20 w-[min(20rem,calc(100%-1rem))] rounded-xl bg-gray-900 text-white ring-1 ring-white/15 shadow-2xl p-3';
    const rows = people.map((p) => `
      <label class="flex items-center gap-2.5 px-1.5 py-1.5 rounded-lg ${p.inCall ? 'opacity-60' : 'hover:bg-white/5 cursor-pointer'}">
        <input type="checkbox" data-invite-uid="${esc(p.uid)}" class="w-4 h-4 accent-emerald-500" ${p.inCall ? 'disabled' : 'checked'}>
        ${p.avatar ? `<img src="${esc(p.avatar)}" alt="" class="w-6 h-6 rounded-full object-cover">` : `<span class="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center text-[11px] font-semibold">${esc(p.name.slice(0, 1).toUpperCase())}</span>`}
        <span class="text-sm truncate flex-1">${esc(p.name)}</span>
        ${p.inCall ? '<span class="text-[11px] text-emerald-400 shrink-0">в созвоне</span>' : ''}
      </label>`).join('');
    pop.innerHTML = people.length ? `
      <div class="text-sm font-semibold mb-1">Позвать в созвон</div>
      <div class="text-[11px] text-white/60 mb-2">Придёт уведомление на телефон и компьютер, а у кого подключён — в Telegram.</div>
      <div class="max-h-56 overflow-y-auto -mx-1">${rows}</div>
      <div data-invite-note class="hidden text-[11px] text-amber-300 mt-2"></div>
      <div class="flex gap-2 mt-3">
        <button type="button" data-invite-send class="flex-1 h-9 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-sm font-semibold transition-colors">Позвать</button>
        <button type="button" data-invite-cancel class="h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-sm transition-colors">Отмена</button>
      </div>` : `
      <div class="text-sm font-semibold mb-1">В проекте пока только вы</div>
      <div class="text-[11px] text-white/60">Пригласите людей в проект (кнопка «Поделиться»), и их можно будет звать в созвон.</div>
      <button type="button" data-invite-cancel class="mt-3 w-full h-9 rounded-lg bg-white/10 hover:bg-white/20 text-sm transition-colors">Понятно</button>`;
    S.wrap.querySelector('[data-call-panel]').appendChild(pop);
    const btn = S.wrap.querySelector('[data-call-invite]');
    btn.setAttribute('aria-expanded', 'true');
    pop.addEventListener('click', (e) => e.stopPropagation());
    pop.querySelector('[data-invite-cancel]').addEventListener('click', closeInvite);
    const send = pop.querySelector('[data-invite-send]');
    if (!send) return;
    const boxes = [...pop.querySelectorAll('[data-invite-uid]')];
    const paint = () => {
      const n = boxes.filter((x) => x.checked && !x.disabled).length;
      send.disabled = n === 0;
      send.textContent = n === boxes.filter((x) => !x.disabled).length && n > 1 ? 'Позвать всех' : 'Позвать';
    };
    boxes.forEach((x) => x.addEventListener('change', paint));
    paint();
    const ago = Date.now() - lastInvite();
    if (ago < 2 * 60 * 1000) {
      const note = pop.querySelector('[data-invite-note]');
      note.textContent = 'Вы уже звали команду пару минут назад.';
      note.classList.remove('hidden');
    }
    send.addEventListener('click', async () => {
      const to = boxes.filter((x) => x.checked && !x.disabled).map((x) => x.getAttribute('data-invite-uid'));
      if (!to.length) return;
      send.disabled = true;
      send.textContent = 'Отправляем…';
      try {
        const r = await global.BlockoAPI.call('callInvite', S.topic ? { boardId: boardId(), to, cardId: S.topic.cardId } : { boardId: boardId(), to });
        closeInvite();
        if (r && r.tooSoon) return toast('Уже позвали', `Позвать ещё раз можно через ${Math.max(1, Math.ceil((r.waitS || 60) / 60))} мин.`, 'clock');
        try { sessionStorage.setItem(INVITE_KEY, JSON.stringify({ b: boardId(), at: Date.now() })); } catch (e) { /* ignore */ }
        const n = (r && r.notified) || 0;
        if (n > 0) toast('Команду позвали', `Уведомление получили ${n} ${plural(n, 'человек', 'человека', 'человек')}.`, 'bell-ring', 'text-emerald-500', 'bg-emerald-50 dark:bg-emerald-900/20');
        else if (r && r.inCall && r.inCall === r.total) toast('Все уже в созвоне', 'Звать некого.', 'users', 'text-emerald-500', 'bg-emerald-50 dark:bg-emerald-900/20');
        else toast('Уведомление не дошло', 'У выбранных людей не включены уведомления. Напишите им в чат проекта.', 'bell-off');
      } catch (e) {
        console.warn('[call invite]', e);
        send.disabled = false;
        paint();
        const [title, desc] = errorText(e);
        toast(title === 'Не получилось начать созвон' ? 'Не получилось позвать' : title, desc);
      }
    });
  }
  // Клик мимо окошка «Позвать» закрывает его
  document.addEventListener('click', () => closeInvite());

  function errorText(e) {
    const code = global.BlockoAPI ? global.BlockoAPI.errorCode(e) : '';
    const msg = global.BlockoAPI ? global.BlockoAPI.errorMessage(e) : '';
    if (code === 'permission-denied') return ['Нет доступа к созвону', 'Созвон доступен только участникам проекта.'];
    if (code === 'failed-precondition') return ['Созвон пока недоступен', msg || 'Звонки ещё не подключены.'];
    if (code === 'unavailable') return ['Сервис звонков не ответил', 'Попробуйте ещё раз через минуту.'];
    if (navigator.onLine === false) return ['Нет интернета', 'Подключитесь к сети и попробуйте ещё раз.'];
    return ['Не получилось начать созвон', msg || 'Попробуйте ещё раз через минуту.'];
  }

  // ---------- проверка камеры и микрофона перед входом ----------
  const PREFS_KEY = 'blocko_call_prefs';
  function readPrefs() {
    try { const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null'); if (p && typeof p === 'object') return { cam: p.cam !== false, mic: p.mic !== false, camLabel: p.camLabel || '', micLabel: p.micLabel || '' }; } catch (e) { /* ignore */ }
    return { cam: true, mic: true, camLabel: '', micLabel: '' };
  }
  function savePrefs(p) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) { /* ignore */ } }
  const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isDesktopApp = () => /Electron/.test(navigator.userAgent);
  function permissionHint() {
    if (isIOS()) return 'На iPhone: Настройки → Safari → Камера и Микрофон → «Разрешить», потом обновите страницу.';
    if (isDesktopApp()) return 'В Blocko для ПК: разрешите камеру и микрофон в настройках системы (Конфиденциальность), потом «Попробовать снова».';
    return 'Нажмите на значок замка слева от адреса сайта, разрешите камеру и микрофон и нажмите «Попробовать снова».';
  }

  function stopPreview() {
    const P = S.pre;
    if (!P) return;
    if (P.stream) P.stream.getTracks().forEach((t) => { try { t.stop(); } catch (e) { /* ignore */ } });
    if (P.raf) cancelAnimationFrame(P.raf);
    if (P.audioCtx) { try { P.audioCtx.close(); } catch (e) { /* ignore */ } }
    P.stream = null; P.raf = 0; P.audioCtx = null;
  }

  /**
   * Экран перед входом: своё видео, уровень микрофона, выбор устройств.
   * Разрешение браузер спрашивает здесь — один раз для blocko.cloud, окно звонка его наследует.
   * Возвращает { cam, mic, camLabel, micLabel, stream } или null, если окно закрыли.
   */
  function prejoin(stage) {
    return new Promise((resolve) => {
      const prefs = readPrefs();
      const P = S.pre = { prefs, stream: null, raf: 0, audioCtx: null, resolve, devices: { cam: [], mic: [] }, blocked: false };
      const me = typeof currentUser !== 'undefined' && currentUser ? currentUser : {};
      const initial = esc(String(me.name || '?').trim().charAt(0).toUpperCase() || '?');
      const box = document.createElement('div');
      box.setAttribute('data-call-prejoin', '');
      box.className = 'absolute inset-0 overflow-y-auto flex items-center justify-center p-4 bg-gray-950';
      box.innerHTML = `
        <div class="w-full max-w-md flex flex-col gap-3">
          <div class="relative aspect-video w-full rounded-2xl overflow-hidden bg-gray-900 ring-1 ring-white/10">
            <video data-pre-video autoplay playsinline muted class="w-full h-full object-cover" style="transform:scaleX(-1)"></video>
            <div data-pre-off class="hidden absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/70 text-sm">
              <span class="w-16 h-16 rounded-full bg-white/10 text-2xl font-bold text-white flex items-center justify-center">${initial}</span>
              <span data-pre-off-text>Камера выключена</span>
            </div>
            <div class="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-2">
              <button type="button" data-pre-mic class="w-11 h-11 rounded-full inline-flex items-center justify-center transition-colors"></button>
              <button type="button" data-pre-cam class="w-11 h-11 rounded-full inline-flex items-center justify-center transition-colors"></button>
            </div>
          </div>
          <div class="flex items-center gap-2 text-white/60 text-xs" title="Уровень микрофона: скажите что-нибудь">
            <i data-lucide="mic" class="w-3.5 h-3.5 shrink-0"></i>
            <div class="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden"><div data-pre-level class="h-full w-0 bg-emerald-400 rounded-full transition-[width] duration-75"></div></div>
          </div>
          <div data-pre-selects class="hidden grid grid-cols-1 sm:grid-cols-2 gap-2"></div>
          <div data-pre-error class="hidden rounded-xl bg-amber-500/10 ring-1 ring-amber-400/30 p-3 text-sm text-amber-100">
            <div data-pre-error-title class="font-semibold">Нет доступа к камере и микрофону</div>
            <div data-pre-error-text class="mt-1 text-amber-100/80 text-xs leading-relaxed"></div>
            <div class="mt-2 flex flex-wrap gap-2">
              <button type="button" data-pre-retry class="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold">Попробовать снова</button>
            </div>
          </div>
          <div data-pre-who class="hidden text-center text-xs text-emerald-300"></div>
          <button type="button" data-pre-join class="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center justify-center gap-2 transition-colors">
            <i data-lucide="video" class="w-4 h-4"></i><span>Войти в созвон</span>
          </button>
        </div>`;
      stage.appendChild(box);
      const q = (sel) => box.querySelector(sel);
      const loading = stage.querySelector('[data-call-loading]');
      if (loading) loading.classList.add('hidden');

      const who = othersInCall();
      if (who.length) { q('[data-pre-who]').textContent = `Уже в созвоне: ${namesText(who)}`; q('[data-pre-who]').classList.remove('hidden'); }

      function paintToggles() {
        const m = q('[data-pre-mic]'), c = q('[data-pre-cam]');
        const on = 'bg-white/15 hover:bg-white/25 text-white', off = 'bg-red-600 hover:bg-red-500 text-white';
        m.className = `w-11 h-11 rounded-full inline-flex items-center justify-center transition-colors ${prefs.mic ? on : off}`;
        c.className = `w-11 h-11 rounded-full inline-flex items-center justify-center transition-colors ${prefs.cam ? on : off}`;
        m.innerHTML = `<i data-lucide="${prefs.mic ? 'mic' : 'mic-off'}" class="w-5 h-5"></i>`;
        c.innerHTML = `<i data-lucide="${prefs.cam ? 'video' : 'video-off'}" class="w-5 h-5"></i>`;
        m.title = prefs.mic ? 'Войти с выключенным микрофоном' : 'Включить микрофон';
        c.title = prefs.cam ? 'Войти с выключенной камерой' : 'Включить камеру';
        m.setAttribute('aria-label', m.title); c.setAttribute('aria-label', c.title);
        const hasVideo = !!(P.stream && P.stream.getVideoTracks().length);
        q('[data-pre-off]').classList.toggle('hidden', prefs.cam && hasVideo);
        q('[data-pre-off-text]').textContent = prefs.cam && !hasVideo && P.noCam ? 'Камера не найдена' : 'Камера выключена';
        icons(box);
      }

      function meter() {
        const tr = P.stream && P.stream.getAudioTracks()[0];
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!tr || !AC) return;
        try {
          P.audioCtx = new AC();
          const an = P.audioCtx.createAnalyser();
          an.fftSize = 512;
          P.audioCtx.createMediaStreamSource(new MediaStream([tr])).connect(an);
          const buf = new Uint8Array(an.fftSize);
          const bar = q('[data-pre-level]');
          const loop = () => {
            an.getByteTimeDomainData(buf);
            let peak = 0;
            for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128));
            bar.style.width = `${prefs.mic ? Math.min(100, Math.round(peak / 0.6)) : 0}%`;
            P.raf = requestAnimationFrame(loop);
          };
          loop();
        } catch (e) { /* без шкалы */ }
      }

      async function fillSelects() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
        let list = [];
        try { list = await navigator.mediaDevices.enumerateDevices(); } catch (e) { return; }
        P.devices.cam = list.filter((d) => d.kind === 'videoinput' && d.label);
        P.devices.mic = list.filter((d) => d.kind === 'audioinput' && d.label);
        const wrap = q('[data-pre-selects]');
        const cur = (kind) => { const tr = P.stream && (kind === 'cam' ? P.stream.getVideoTracks()[0] : P.stream.getAudioTracks()[0]); return tr ? tr.label : ''; };
        const sel = (kind, items, label) => (items.length > 1 ? `
          <label class="flex flex-col gap-1 text-[11px] text-white/50">${label}
            <select data-pre-dev="${kind}" class="h-9 rounded-lg bg-white/10 text-white text-xs px-2 outline-none focus:ring-2 focus:ring-emerald-400">
              ${items.map((d) => `<option value="${esc(d.deviceId)}" ${d.label === cur(kind) ? 'selected' : ''} class="text-gray-900">${esc(d.label)}</option>`).join('')}
            </select>
          </label>` : '');
        wrap.innerHTML = sel('cam', P.devices.cam, 'Камера') + sel('mic', P.devices.mic, 'Микрофон');
        wrap.classList.toggle('hidden', !wrap.innerHTML.trim());
        wrap.querySelectorAll('[data-pre-dev]').forEach((el) => el.addEventListener('change', () => {
          const kind = el.getAttribute('data-pre-dev');
          const d = P.devices[kind].find((x) => x.deviceId === el.value);
          if (kind === 'cam') prefs.camLabel = d ? d.label : ''; else prefs.micLabel = d ? d.label : '';
          open({ [kind]: el.value });
        }));
      }

      function showError(err) {
        const name = err && err.name;
        const panel = q('[data-pre-error]');
        panel.classList.remove('hidden');
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          P.blocked = true;
          q('[data-pre-error-title]').textContent = 'Нет доступа к камере и микрофону';
          q('[data-pre-error-text]').textContent = `${permissionHint()} Можно войти и без них: будете слышать и видеть остальных.`;
        } else if (name === 'NotReadableError') {
          q('[data-pre-error-title]').textContent = 'Камера или микрофон заняты';
          q('[data-pre-error-text]').textContent = 'Закройте другие программы, которые их используют (Zoom, Teams, другая вкладка), и нажмите «Попробовать снова».';
        } else {
          q('[data-pre-error-title]').textContent = 'Камера и микрофон не найдены';
          q('[data-pre-error-text]').textContent = 'Подключите наушники с микрофоном или камеру и нажмите «Попробовать снова». Можно войти и без них.';
        }
      }

      async function open(ids = {}) {
        if (!S.pre || S.pre !== P) return;
        stopPreview();
        q('[data-pre-error]').classList.add('hidden');
        P.blocked = false; P.noCam = false;
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { showError({ name: 'NotFoundError' }); paintToggles(); return; }
        const want = (kind) => {
          const id = ids[kind] || ((kind === 'cam' ? P.devices.cam : P.devices.mic).find((d) => d.label === (kind === 'cam' ? prefs.camLabel : prefs.micLabel)) || {}).deviceId;
          return id ? { deviceId: { exact: id } } : true;
        };
        const audio = { ...(want('mic') === true ? {} : want('mic')), echoCancellation: true, noiseSuppression: true };
        let stream = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio, video: prefs.cam ? want('cam') : false });
        } catch (e) {
          if (prefs.cam && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError' || e.name === 'NotReadableError')) {
            // Нет камеры (или занята) — пробуем только микрофон
            try { stream = await navigator.mediaDevices.getUserMedia({ audio }); P.noCam = true; } catch (e2) { showError(e2); }
            if (stream && e.name === 'NotReadableError') showError(e);
          } else {
            showError(e);
          }
        }
        if (!S.pre || S.pre !== P) { if (stream) stream.getTracks().forEach((t) => t.stop()); return; }
        P.stream = stream;
        if (stream) {
          stream.getAudioTracks().forEach((t) => { t.enabled = prefs.mic; });
          const v = q('[data-pre-video]');
          v.srcObject = stream;
          try { const pl = v.play(); if (pl && pl.catch) pl.catch(() => {}); } catch (e) { /* ignore */ }
          meter();
          fillSelects();
        }
        paintToggles();
      }

      q('[data-pre-mic]').addEventListener('click', () => {
        prefs.mic = !prefs.mic;
        if (P.stream) P.stream.getAudioTracks().forEach((t) => { t.enabled = prefs.mic; });
        paintToggles();
      });
      q('[data-pre-cam]').addEventListener('click', () => {
        prefs.cam = !prefs.cam;
        if (!prefs.cam && P.stream) { P.stream.getVideoTracks().forEach((t) => { t.stop(); P.stream.removeTrack(t); }); paintToggles(); } else open();
      });
      q('[data-pre-retry]').addEventListener('click', () => open());
      q('[data-pre-join]').addEventListener('click', () => {
        const hasVideo = !!(P.stream && P.stream.getVideoTracks().length);
        const hasAudio = !!(P.stream && P.stream.getAudioTracks().length);
        const tr = (k) => { const t = P.stream && (k === 'cam' ? P.stream.getVideoTracks()[0] : P.stream.getAudioTracks()[0]); return t ? t.label : ''; };
        const choice = { cam: prefs.cam && hasVideo, mic: prefs.mic && hasAudio, camLabel: tr('cam') || prefs.camLabel, micLabel: tr('mic') || prefs.micLabel };
        savePrefs({ cam: prefs.cam, mic: prefs.mic, camLabel: choice.camLabel, micLabel: choice.micLabel });
        // Камеру и микрофон с проверки отдаём в звонок, не выключая (второй раз браузер не спросит)
        choice.stream = P.stream;
        P.stream = null;
        stopPreview();
        box.remove();
        if (loading) loading.classList.remove('hidden');
        S.pre = null;
        resolve(choice);
      });
      paintToggles();
      open();
    });
  }

  // ---------- звук и видео (Cloudflare Realtime) ----------
  const KINDS = ['mic', 'cam', 'screen'];
  /** Что я отправляю — для presence.callMedia (по нему другие забирают мои дорожки) */
  function mediaInfo() {
    const R = S.rtc;
    if (!R || !R.sfu || !R.sfu.sid) return null;
    const t = KINDS.filter((k) => R.sfu.has(k)).join(',');
    return { s: R.sfu.sid, t, mic: !!R.mic, cam: !!R.cam, scr: !!R.scr, hand: R.hand || 0 };
  }
  function pushMedia() { if (S.joinedAt) markInCall(true); }
  function mediaOf(uid) {
    const v = S.live.get(uid);
    const m = v && v.callMedia;
    if (!m || typeof m.s !== 'string' || !m.s) return null;
    return { s: m.s, t: String(m.t || '').split(',').filter((k) => KINDS.includes(k)), mic: m.mic !== false, cam: !!m.cam, scr: !!m.scr, hand: Number(m.hand) || 0 };
  }
  /** Забираем дорожки тех, кто в созвоне, и отпускаем ушедших */
  function syncRemote() {
    const R = S.rtc;
    if (!R || !R.sfu || !R.sfu.sid) return;
    const want = [];
    const alive = new Set();
    othersInCall().forEach((p) => {
      const m = mediaOf(p.uid);
      if (!m) return;
      alive.add(m.s);
      R.sessions.set(m.s, p.uid);
      m.t.forEach((k) => want.push({ sessionId: m.s, trackName: `${p.uid}-${k}` }));
    });
    [...R.sessions.keys()].forEach((sid) => {
      if (alive.has(sid)) return;
      const uid = R.sessions.get(sid);
      R.sessions.delete(sid);
      if (uid) R.tracks.delete(uid);
      R.sfu.drop(sid);
    });
    if (want.length) R.sfu.pull(want).then(renderPeers).catch((e) => console.warn('[call pull]', e));
    renderPeers();
    setSub(participantsText());
  }
  function onRemoteTrack(r) {
    const R = S.rtc;
    if (!R) return;
    const m = /^(.+)-(mic|cam|screen)$/.exec(r.trackName || '');
    if (!m) return;
    const uid = R.sessions.get(r.sessionId) || m[1];
    const cur = R.tracks.get(uid) || {};
    cur[m[2]] = r.track;
    R.tracks.set(uid, cur);
    renderPeers();
  }
  /** Плитки: я и те, кто в созвоне. В маленьком окне — одна плитка */
  function renderPeers() {
    const R = S.rtc;
    if (!R || !R.stage) return;
    const me = typeof currentUser !== 'undefined' && currentUser ? currentUser : {};
    const myAvatar = typeof me.avatar === 'string' && /^https:\/\//.test(me.avatar) ? me.avatar : '';
    const camTrack = R.cam && R.camTrack ? R.camTrack : null;
    const peers = [{ uid: myUid(), name: me.name || 'Вы', avatar: myAvatar, me: true, video: R.scr && R.screenTrack ? R.screenTrack : camTrack, audio: null, mic: R.mic, cam: !!camTrack, scr: !!R.scr, hand: R.hand }];
    othersInCall().forEach((p) => {
      const m = mediaOf(p.uid) || { mic: true, cam: false, scr: false, hand: 0 };
      const t = R.tracks.get(p.uid) || {};
      const video = m.scr && t.screen ? t.screen : (m.cam && t.cam ? t.cam : null);
      peers.push({ uid: p.uid, name: p.name, avatar: p.avatar, me: false, video, audio: t.mic || null, mic: m.mic, cam: !!(m.cam && t.cam), scr: !!(m.scr && t.screen), hand: m.hand });
    });
    if (S.mini && peers.length > 1) {
      const pick = peers.find((p) => !p.me && p.scr) || peers.find((p) => !p.me && p.cam) || peers.find((p) => !p.me) || peers[0];
      peers.forEach((p) => { p.hide = p !== pick; });
    }
    R.stage.render(peers);
    paintControls();
  }
  function paintControls() {
    const R = S.rtc;
    if (!S.wrap || !R) return;
    const q = (s) => S.wrap.querySelector(s);
    const paint = (k, on, icon, offIcon, title, danger) => {
      const b = q(`[data-ctl="${k}"]`);
      if (!b) return;
      const bad = danger && !on;
      b.className = b.className.replace(/\b(bg|text|hover:bg)-[^\s]+/g, '').trim() + (on && !danger ? ' bg-emerald-500 text-white hover:bg-emerald-600' : bad ? ' bg-red-500/90 text-white hover:bg-red-500' : ' bg-white/10 text-white hover:bg-white/20');
      b.innerHTML = `<i data-lucide="${on ? icon : offIcon}" class="w-5 h-5 pointer-events-none"></i>`;
      b.title = title;
      b.setAttribute('aria-label', title);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    };
    paint('mic', R.mic, 'mic', 'mic-off', R.mic ? 'Выключить микрофон' : 'Включить микрофон', true);
    paint('cam', R.cam, 'video', 'video-off', R.cam ? 'Выключить камеру' : 'Включить камеру', true);
    paint('screen', R.scr, 'monitor-up', 'monitor-up', R.scr ? 'Перестать показывать экран' : 'Показать экран');
    paint('hand', !!R.hand, 'hand', 'hand', R.hand ? 'Опустить руку' : 'Поднять руку');
    const over = R.usage && R.usage.over;
    const cam = q('[data-ctl="cam"]'), scr = q('[data-ctl="screen"]');
    if (cam) cam.disabled = !!over && !R.cam;
    if (scr) { scr.disabled = !!over && !R.scr; scr.classList.toggle('hidden', !(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)); }
    const u = q('[data-ctl-usage]');
    if (u) {
      const txt = usageText(R.usage);
      u.textContent = txt;
      u.classList.toggle('hidden', !txt);
    }
    // Минуты кончились: владельцу — ссылка на докупку (в новой вкладке, чтобы не уйти из звонка)
    const more = q('[data-ctl-more]');
    if (more) {
      const show = !!over && isTeamOwner();
      more.classList.toggle('hidden', !show);
      if (show) {
        const free = R.usage.plan === 'free';
        more.href = free ? 'billing.html#grow' : 'billing.html#video';
        more.textContent = free ? 'Больше видео' : '+20 ч видео';
      }
    }
    setMicState(!R.mic);
    icons(S.wrap);
  }
  function usageText(u) {
    if (!u || !u.limit) return '';
    if (u.over) return 'Видео на сегодня закончилось, говорим голосом';
    if (u.left <= 15) return `Видео: осталось ${u.left} мин`;
    return '';
  }
  // Минуты видео считаются на команду владельца проекта, поэтому докупает он
  function isTeamOwner() {
    const b = typeof boardData !== 'undefined' && boardData ? boardData : null;
    const me = myUid();
    return !!(b && me && b.owner === me);
  }
  function planText(u) {
    const owner = isTeamOwner();
    if (u && u.plan === 'free') {
      return 'На бесплатном тарифе 60 минут видео в неделю, счётчик обнуляется в понедельник. Разговор продолжается голосом.'
        + (owner ? ' На тарифе «Команда» — 20 часов видео в месяц.' : '');
    }
    const hours = u && u.limit ? Math.round(u.limit / 60) : 20;
    return `Минуты видео на этот месяц закончились (${hours} ч). Разговор продолжается голосом.`
      + (owner ? ' Ещё +20 часов за $5 в месяц можно добавить в оплате.' : ' Добавить +20 часов может владелец проекта в оплате.');
  }
  function isOverErr(e) { return global.BlockoAPI && global.BlockoAPI.errorCode(e) === 'resource-exhausted'; }
  function mediaPrefs() { return readPrefs(); }
  async function grab(kind) {
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) throw new Error('no-media');
    const prefs = mediaPrefs();
    let constraints = kind === 'mic' ? { audio: true } : { video: { width: { ideal: 1280 }, height: { ideal: 720 } } };
    try {
      const devs = md.enumerateDevices ? await md.enumerateDevices() : [];
      const want = kind === 'mic' ? prefs.micLabel : prefs.camLabel;
      const d = want && devs.find((x) => x.kind === (kind === 'mic' ? 'audioinput' : 'videoinput') && x.label === want);
      if (d) constraints = kind === 'mic' ? { audio: { deviceId: { exact: d.deviceId } } } : { video: { deviceId: { exact: d.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } };
    } catch (e) { /* ignore */ }
    const st = await md.getUserMedia(constraints);
    return kind === 'mic' ? st.getAudioTracks()[0] : st.getVideoTracks()[0];
  }
  async function setMic(on) {
    const R = S.rtc;
    if (!R) return;
    try {
      if (on && !R.micTrack) { R.micTrack = await grab('mic'); await R.sfu.publish('mic', R.micTrack); }
      if (R.micTrack) R.micTrack.enabled = !!on;
      R.mic = !!on && !!R.micTrack;
    } catch (e) {
      console.warn('[call mic]', e);
      toast('Микрофон не включился', 'Разрешите доступ к микрофону в браузере и попробуйте ещё раз.', 'mic-off');
    }
    pushMedia();
    renderPeers();
  }
  async function setCam(on) {
    const R = S.rtc;
    if (!R) return;
    if (on && R.usage && R.usage.over) return toast('Видео недоступно', planText(R.usage), 'video-off');
    try {
      if (on) {
        if (!R.camTrack || R.camTrack.readyState === 'ended') R.camTrack = await grab('cam');
        await R.sfu.publish('cam', R.camTrack);
        R.cam = true;
      } else {
        if (R.camTrack) { try { R.camTrack.stop(); } catch (e) { /* ignore */ } }
        R.camTrack = null;
        if (R.sfu.has('cam')) await R.sfu.publish('cam', null);
        R.cam = false;
      }
    } catch (e) {
      if (R.camTrack && !R.sfu.has('cam')) { try { R.camTrack.stop(); } catch (e2) { /* ignore */ } R.camTrack = null; }
      R.cam = false;
      if (isOverErr(e)) { R.usage = { ...(R.usage || {}), over: true }; toast('Минуты видео закончились', planText(R.usage), 'video-off'); } else { console.warn('[call cam]', e); toast('Камера не включилась', 'Разрешите доступ к камере в браузере или закройте другие программы, которые её используют.', 'video-off'); }
    }
    pushMedia();
    renderPeers();
  }
  async function startScreen() {
    const R = S.rtc;
    if (!R || R.scr) return;
    if (R.usage && R.usage.over) return toast('Показ экрана недоступен', planText(R.usage), 'monitor-x');
    let st;
    try { st = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); } catch (e) { return; } // передумали
    const track = st.getVideoTracks()[0];
    if (!track || !S.rtc) { st.getTracks().forEach((t) => t.stop()); return; }
    try {
      await R.sfu.publish('screen', track);
      R.screenTrack = track;
      R.scr = true;
      track.addEventListener('ended', () => { if (S.rtc === R && R.screenTrack === track) stopScreen(); });
    } catch (e) {
      track.stop();
      if (isOverErr(e)) { R.usage = { ...(R.usage || {}), over: true }; toast('Минуты видео закончились', planText(R.usage), 'monitor-x'); } else toast('Экран не показался', 'Попробуйте ещё раз.', 'monitor-x');
    }
    pushMedia();
    renderPeers();
  }
  async function stopScreen() {
    const R = S.rtc;
    if (!R) return;
    if (R.screenTrack) { try { R.screenTrack.stop(); } catch (e) { /* ignore */ } }
    R.screenTrack = null;
    R.scr = false;
    try { if (R.sfu.has('screen')) await R.sfu.publish('screen', null); } catch (e) { /* ignore */ }
    pushMedia();
    renderPeers();
  }
  function setHand(on) {
    const R = S.rtc;
    if (!R) return;
    R.hand = on ? Date.now() : 0;
    pushMedia();
    renderPeers();
  }

  // ---------- минуты видео ----------
  const USAGE_MS = 60 * 1000;
  function beatUsage(tick) {
    const R = S.rtc;
    if (!R) return Promise.resolve(null);
    const video = !!(R.cam || R.scr || othersInCall().some((p) => { const m = mediaOf(p.uid); return m && (m.cam || m.scr); }));
    return global.BlockoAPI.call('callBeat', { scope: R.scope, video, people: 1 + othersInCall().length, tick: !!tick })
      .then((u) => { if (S.rtc === R) applyUsage(u); return u; })
      .catch((e) => { console.warn('[call usage]', e); return null; });
  }
  function applyUsage(u) {
    const R = S.rtc;
    if (!R || !u) return;
    const was = R.usage || {};
    R.usage = u;
    if (u.warn && !u.over && !R.warned) {
      R.warned = true;
      toast(`Осталось ${u.left} мин видео`, 'Когда минуты закончатся, камеры и экран выключатся, а разговор продолжится голосом.', 'timer', 'text-amber-500');
    }
    if (u.over && !was.over) {
      if (R.cam) setCam(false);
      if (R.scr) stopScreen();
      toast('Минуты видео закончились', planText(u), 'video-off');
    }
    paintControls();
  }
  function startUsage() {
    stopUsage();
    S.usageTimer = setInterval(() => beatUsage(true), USAGE_MS);
  }
  function stopUsage() { if (S.usageTimer) { clearInterval(S.usageTimer); S.usageTimer = null; } }

  async function start(opts) {
    const card = opts && opts.card && opts.card.id ? opts.card : null;
    if (S.rtc || S.wrap) {
      // Уже в созвоне: из другой карточки — меняем тему, без карточки — тема остаётся
      if (card) setTopic({ cardId: card.id, title: card.title });
      return focusWindow();
    }
    if (S.starting) return;
    if (isLocal()) return toast('Созвон в облачных проектах', 'В офлайн-проекте звонки недоступны.', 'wifi-off');
    if (!global.BlockoAPI || !global.BlockoCallEngine) return;
    S.starting = true;
    S.topic = card ? { cardId: String(card.id), title: String(card.title || 'Задача').slice(0, 120) } : null;
    S.wrap = buildWindow();
    if (S.topic) S.wrap.querySelector('[data-call-topic]').classList.remove('hidden');
    const wrap = S.wrap;
    const scope = 'b:' + boardId();
    let choice = null;
    const fail = (e) => {
      console.warn('[call]', e);
      if (choice && choice.stream) choice.stream.getTracks().forEach((t) => t.stop());
      if (S.wrap !== wrap) return;
      close();
      if (e && e.code === 'no-webrtc') return toast('Браузер не поддерживает звонки', 'Откройте Blocko в свежем Chrome, Safari, Edge или Firefox.');
      const [title, desc] = errorText(e);
      toast(title, desc);
    };
    // Сколько минут видео осталось — узнаём, пока человек смотрит на себя в камеру
    const usage = global.BlockoAPI.call('callBeat', { scope, tick: false }).catch(() => null);
    try {
      const stage = wrap.querySelector('[data-call-stage]');
      setSub('Проверьте камеру и микрофон');
      choice = await prejoin(stage);
      if (!choice) return;
      if (S.wrap !== wrap) { if (choice.stream) choice.stream.getTracks().forEach((t) => t.stop()); return; }
      setSub('Подключаем…');
      const E = global.BlockoCallEngine;
      const R = {
        scope, sfu: null, stage: null, mic: false, cam: false, scr: false, hand: 0,
        micTrack: null, camTrack: null, screenTrack: null, tracks: new Map(), sessions: new Map(), usage: await usage, warned: false,
      };
      R.sfu = new E.SfuSession(scope, myUid(), {
        onRemoteTrack,
        onState: (st) => { if (st === 'failed' && S.rtc === R) setSub('Связь прервалась, переподключаемся…'); else if (st === 'connected' && S.rtc === R) setSub(participantsText()); },
      });
      await R.sfu.open();
      if (S.wrap !== wrap) { R.sfu.close(); if (choice.stream) choice.stream.getTracks().forEach((t) => t.stop()); return; }
      S.rtc = R;
      const st = choice.stream;
      R.micTrack = st ? st.getAudioTracks()[0] || null : null;
      R.camTrack = st ? st.getVideoTracks()[0] || null : null;
      const loading = stage.querySelector('[data-call-loading]');
      if (loading) loading.remove();
      R.stage = new E.Stage(stage);
      // Микрофон отправляем всегда (выключенный — без звука), чтобы включение было мгновенным
      if (R.micTrack) {
        R.micTrack.enabled = !!choice.mic;
        await R.sfu.publish('mic', R.micTrack);
        R.mic = !!choice.mic;
      }
      if (R.camTrack) {
        if (choice.cam && !(R.usage && R.usage.over)) {
          try { await R.sfu.publish('cam', R.camTrack); R.cam = true; } catch (e) {
            try { R.camTrack.stop(); } catch (e2) { /* ignore */ }
            R.camTrack = null;
            if (isOverErr(e)) { R.usage = { ...(R.usage || {}), over: true }; toast('Минуты видео закончились', planText(R.usage), 'video-off'); } else throw e;
          }
        } else {
          try { R.camTrack.stop(); } catch (e) { /* ignore */ }
          R.camTrack = null;
          if (choice.cam && R.usage && R.usage.over) toast('Видео недоступно', planText(R.usage), 'video-off');
        }
      }
      if (S.rtc !== R) return;
      S.joinedAt = Date.now();
      S.met = new Map();
      S.callStart = S.joinedAt;
      noteMet();
      wrap.querySelector('[data-call-controls]').classList.remove('hidden');
      wrap.querySelector('[data-call-controls]').classList.add('flex');
      startBeat();
      setInCall(true);
      syncRemote();
      startUsage();
      setSub(participantsText());
      if (R.usage && R.usage.warn && !R.usage.over) applyUsage(R.usage); else paintControls();
    } catch (e) {
      fail(e);
    } finally {
      S.starting = false;
    }
  }

  // ---------- итог созвона в чат проекта ----------
  const SUMMARY_MIN_MS = 60 * 1000;
  /** Пока я в созвоне: запоминаем, кто был, и когда созвон начался (самый ранний callSince) */
  function noteMet() {
    if (!S.joinedAt) return;
    const me = myUid();
    if (me) S.met.set(me, (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || 'Участник');
    othersInCall().forEach((p) => {
      S.met.set(p.uid, p.name);
      if (p.since && p.since < S.callStart) S.callStart = p.since;
    });
  }
  function minutesText(ms) {
    const min = Math.round(ms / 60000);
    if (min < 60) return `${min} мин`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h} ч ${m} мин` : `${h} ч`;
  }
  function joinNames(list) {
    if (list.length <= 1) return list.join('');
    if (list.length <= 4) return `${list.slice(0, -1).join(', ')} и ${list[list.length - 1]}`;
    return `${list.slice(0, 3).join(', ')} и ещё ${list.length - 3}`;
  }
  /** Ухожу последним — пишу итог. Возвращает данные сообщения или null */
  function buildSummary(now = Date.now()) {
    if (!S.joinedAt || S.met.size < 2) return null;
    if (othersInCall(now).length) return null; // кто-то ещё в созвоне — итог напишет последний
    const dur = now - S.callStart;
    if (dur < SUMMARY_MIN_MS) return null;
    const names = [...S.met.values()].map((n) => String(n || 'Участник').trim().split(/\s+/)[0]);
    const call = { start: S.callStart, end: now, minutes: Math.round(dur / 60000), people: [...S.met.keys()].slice(0, 30), names: names.slice(0, 30) };
    if (S.topic) { call.cardId = S.topic.cardId; call.cardTitle = S.topic.title; }
    const text = `Созвон · ${minutesText(dur)} · ${joinNames(names)}${S.topic ? `\nПо задаче «${S.topic.title}»` : ''}`;
    return { id: `call_${S.callStart}`, text, call };
  }
  function postSummary() {
    const sum = buildSummary();
    const fs = typeof db !== 'undefined' && db ? db : null;
    const me = typeof currentUser !== 'undefined' && currentUser ? currentUser : null;
    if (!sum || !fs || !me || !me.id || !boardId()) return;
    const FV = global.firebase && global.firebase.firestore && global.firebase.firestore.FieldValue;
    fs.collection('boards').doc(boardId()).collection('chat').doc(sum.id).set({
      text: sum.text,
      call: sum.call,
      user: { id: me.id, name: me.name || 'Участник', avatar: me.avatar || null, customAvatar: me.customAvatar || null, badgeStatus: me.badgeStatus || null, badgeConfig: me.badgeConfig || null },
      likes: [],
      clientTs: Date.now(),
      timestamp: FV ? FV.serverTimestamp() : Date.now(),
    }).catch((err) => console.warn('[call summary]', err && err.code)); // уже написал другой — ок
  }

  function close() {
    if (S.pre) { stopPreview(); const r = S.pre.resolve; S.pre = null; if (r) r(null); }
    const R = S.rtc;
    S.rtc = null;
    stopUsage();
    if (R) {
      [R.micTrack, R.camTrack, R.screenTrack].forEach((t) => { if (t) { try { t.stop(); } catch (e) { /* ignore */ } } });
      try { R.sfu.close(); } catch (e) { /* ignore */ }
      try { if (R.stage) R.stage.destroy(); } catch (e) { /* ignore */ }
    }
    if (S.wrap) { S.wrap.remove(); S.wrap = null; }
    S.mini = false;
    if (S.joinedAt) { try { postSummary(); } catch (e) { /* ignore */ } stopBeat(true); }
    S.joinedAt = 0;
    S.met = new Map();
    S.topic = null;
    setInCall(false);
  }

  function leave() { close(); }

  // Esc закрывать не будем (легко нажать случайно), а уход со страницы — с вопросом
  global.addEventListener('beforeunload', (e) => {
    if (S.rtc && S.joinedAt) { e.preventDefault(); e.returnValue = ''; }
  });
  // Ушли со страницы — снимаем отметку (если не успеет, она сама устареет через 2 минуты)
  global.addEventListener('pagehide', () => { if (S.joinedAt) stopBeat(true); });
  // Устаревшие отметки (вкладку закрыли без выхода) убираем сами
  setInterval(() => { if (S.live.size) renderLive(); }, 30000);

  function init() {
    if (isLocal() || !boardId()) return;
    injectButton();
    // BlockoAPI ждёт вход: проверяем, когда Firebase узнает пользователя
    const auth = global.firebase && global.firebase.auth && global.firebase.auth();
    if (auth) auth.onAuthStateChanged((u) => { if (u) checkReady(); else showButton(false); });
    // Нажали уведомление, а вкладка проекта уже открыта — открываем созвон в ней
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'blocko-open-call' && (!e.data.boardId || e.data.boardId === boardId()) && S.ready) start();
      });
    }
  }

  global.BlockoCall = { start, leave, minimize: () => setMini(true), expand: () => setMini(false), active: () => !!S.rtc, __beat: () => beatUsage(true), inCall: () => othersInCall(), refreshStatus: () => { try { sessionStorage.removeItem(STATUS_KEY); } catch (e) { /* ignore */ } return checkReady(); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
