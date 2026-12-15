// =====================================================================
// Созвон проекта — окно видеозвонка внутри Blocko (JaaS / Jitsi от 8x8).
//
// Кнопка «Созвон» в шапке проекта (#btnCall) появляется, только когда звонки
// подключены на сервере (callsStatus). Пропуск в комнату (JWT) выдаёт сервер
// (callToken) только участникам проекта; комната одна на проект.
//
// «Идёт созвон»: кто в звонке, пишет отметку в boards/{id}/presence/{uid}
// (callAt — раз в 45 секунд, пока в звонке; callSince — когда вошёл; 0 — вышел).
// Свежая отметка (до 2 минут) у кого-то другого → зелёная точка на кнопке и плашка
// «Идёт созвон · Присоединиться» (её можно скрыть до следующего созвона).
//
// API: BlockoCall.start(), BlockoCall.leave(), BlockoCall.active(), BlockoCall.inCall()
// =====================================================================
(function (global) {
  'use strict';

  const STATUS_KEY = 'blocko_calls_ready';
  const STATUS_TTL_MS = 10 * 60 * 1000;
  const LIVE_MS = 2 * 60 * 1000;
  const BEAT_MS = 45 * 1000;
  const HIDE_KEY = 'blocko_call_banner_hidden';
  const S = {
    api: null, wrap: null, starting: false, scriptFor: null, scriptPromise: null, joinedAt: 0,
    live: new Map(), beat: null, liveOff: false, unsub: null, banner: null, ready: false,
  };

  const boardId = () => (typeof BOARD_ID !== 'undefined' ? BOARD_ID : null);
  const isLocal = () => (typeof isLocalBoard !== 'undefined' && isLocalBoard) || String(boardId() || '').startsWith('local_');
  const boardTitle = () => (typeof boardData !== 'undefined' && boardData && boardData.title) || 'Проект';
  const toast = (title, desc, icon = 'video-off', color = 'text-amber-500', bg = 'bg-amber-50 dark:bg-amber-900/20') => {
    if (typeof global.showSystemToast === 'function') global.showSystemToast(title, desc, icon, color, bg);
  };
  const icons = (root) => { if (global.lucide) global.lucide.createIcons({ root }); };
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
    b.addEventListener('click', () => (S.api ? focusWindow() : start()));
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
    if (on) subscribeLive();
    renderLive();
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
    col.doc(me).set({ callAt: on ? now : 0, callSince: on ? (S.joinedAt || now) : 0, lastActive: now }, { merge: true })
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
      renderLive();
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
      out.push({ uid, name: u.name || 'Участник', avatar: typeof u.avatar === 'string' && /^https:\/\//.test(u.avatar) ? u.avatar : '', since: v.callSince || v.callAt });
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
    const mine = !!S.api;
    const others = S.ready ? othersInCall() : [];
    if (b) {
      const dot = b.querySelector('[data-call-dot]');
      if (dot) dot.classList.toggle('hidden', !mine && !others.length);
      if (dot) dot.classList.toggle('animate-pulse', !mine && !!others.length);
      b.classList.toggle('text-emerald-600', mine || !!others.length);
      b.title = mine ? 'Вы в созвоне — открыть окно'
        : others.length ? `Идёт созвон: ${namesText(others)}. Присоединиться` : 'Созвон с командой проекта';
    }
    renderBanner(mine ? [] : others);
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
      <span class="text-xs sm:text-sm font-medium text-gray-800 dark:text-gray-100 truncate">Идёт созвон · ${esc(namesText(others))}</span>
      <button type="button" data-call-join class="h-8 px-3 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"><i data-lucide="video" class="w-3.5 h-3.5"></i>Присоединиться</button>
      <button type="button" data-call-hide class="w-7 h-7 rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 inline-flex items-center justify-center shrink-0" title="Скрыть до следующего созвона" aria-label="Скрыть"><i data-lucide="x" class="w-4 h-4"></i></button>`;
    S.banner.querySelector('[data-call-join]').addEventListener('click', () => start());
    S.banner.querySelector('[data-call-hide]').addEventListener('click', () => {
      try { sessionStorage.setItem(HIDE_KEY, callId); } catch (e) { /* ignore */ }
      renderBanner(others);
    });
    icons(S.banner);
  }

  /** Показываем кнопку, только если на сервере есть ключи JaaS (ответ помним 10 минут) */
  async function checkReady() {
    if (isLocal() || !boardId() || !global.BlockoAPI) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(STATUS_KEY) || 'null');
      if (saved && Date.now() - saved.at < STATUS_TTL_MS) return showButton(!!saved.ready);
    } catch (e) { /* нет sessionStorage */ }
    try {
      const r = await global.BlockoAPI.call('callsStatus', {});
      const ready = !!(r && r.ready);
      try { sessionStorage.setItem(STATUS_KEY, JSON.stringify({ ready, at: Date.now() })); } catch (e) { /* ignore */ }
      showButton(ready);
    } catch (e) {
      showButton(false);
    }
  }

  // ---------- скрипт Jitsi ----------
  function loadScript(appId) {
    if (S.scriptPromise && S.scriptFor === appId) return S.scriptPromise;
    S.scriptFor = appId;
    S.scriptPromise = new Promise((resolve, reject) => {
      if (global.JitsiMeetExternalAPI) return resolve();
      const s = document.createElement('script');
      s.src = `https://8x8.vc/${encodeURIComponent(appId)}/external_api.js`;
      s.async = true;
      s.onload = () => (global.JitsiMeetExternalAPI ? resolve() : reject(new Error('no api')));
      s.onerror = () => { S.scriptPromise = null; reject(new Error('script')); };
      document.head.appendChild(s);
    });
    return S.scriptPromise;
  }

  // ---------- окно звонка ----------
  function buildWindow() {
    const wrap = document.createElement('div');
    wrap.id = 'callWindow';
    wrap.className = 'fixed inset-0 z-[1200] flex items-stretch justify-center sm:p-6 bg-gray-950/60 backdrop-blur-sm';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-label', 'Созвон');
    wrap.innerHTML = `
      <div class="relative flex flex-col w-full max-w-6xl bg-gray-950 text-white sm:rounded-2xl overflow-hidden shadow-2xl">
        <div class="flex items-center gap-2 px-3 h-12 border-b border-white/10 shrink-0" style="padding-top:env(safe-area-inset-top)">
          <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"></span>
          <div class="min-w-0 flex-1">
            <div class="text-sm font-semibold truncate">Созвон · ${esc(boardTitle())}</div>
            <div data-call-sub class="text-[11px] text-white/60 truncate">Подключаем…</div>
          </div>
          <button type="button" data-call-leave class="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-semibold transition-colors" title="Выйти из созвона">
            <i data-lucide="phone-off" class="w-4 h-4"></i><span class="hidden sm:inline">Выйти</span>
          </button>
        </div>
        <div data-call-stage class="relative flex-1 min-h-0 bg-black">
          <div data-call-loading class="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/70 text-sm">
            <span class="w-8 h-8 rounded-full border-2 border-white/20 border-t-white animate-spin"></span>
            Подключаем звонок…
          </div>
        </div>
      </div>`;
    wrap.querySelector('[data-call-leave]').addEventListener('click', () => leave());
    document.body.appendChild(wrap);
    icons(wrap);
    return wrap;
  }

  function setSub(text) {
    const el = S.wrap && S.wrap.querySelector('[data-call-sub]');
    if (el) el.textContent = text;
  }

  function focusWindow() {
    if (S.wrap) S.wrap.classList.remove('hidden');
  }

  function participantsText() {
    if (!S.api) return '';
    let n = 1;
    try { n = S.api.getNumberOfParticipants(); } catch (e) { /* ignore */ }
    if (n <= 1) return 'Вы пока одни. Позовите команду: у всех в проекте видна кнопка «Созвон».';
    return `В созвоне ${n} ${plural(n, 'человек', 'человека', 'человек')}`;
  }
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  function errorText(e) {
    const code = global.BlockoAPI ? global.BlockoAPI.errorCode(e) : '';
    const msg = global.BlockoAPI ? global.BlockoAPI.errorMessage(e) : '';
    if (code === 'permission-denied') return ['Нет доступа к созвону', 'Созвон доступен только участникам проекта.'];
    if (code === 'failed-precondition') return ['Созвон пока недоступен', msg || 'Звонки ещё не подключены.'];
    if (navigator.onLine === false) return ['Нет интернета', 'Подключитесь к сети и попробуйте ещё раз.'];
    return ['Не получилось начать созвон', msg || 'Попробуйте ещё раз через минуту.'];
  }

  async function start() {
    if (S.api) return focusWindow();
    if (S.starting) return;
    if (isLocal()) return toast('Созвон в облачных проектах', 'В офлайн-проекте звонки недоступны.', 'wifi-off');
    if (!global.BlockoAPI) return;
    S.starting = true;
    S.wrap = buildWindow();
    try {
      const t = await global.BlockoAPI.call('callToken', { boardId: boardId() });
      await loadScript(t.appId);
      if (!S.wrap) return; // успели закрыть, пока грузилось
      const stage = S.wrap.querySelector('[data-call-stage]');
      const me = typeof currentUser !== 'undefined' && currentUser ? currentUser : {};
      S.api = new global.JitsiMeetExternalAPI(t.domain, {
        roomName: t.roomName,
        jwt: t.jwt,
        parentNode: stage,
        width: '100%',
        height: '100%',
        lang: 'ru',
        userInfo: { displayName: me.name || undefined },
        configOverwrite: {
          subject: boardTitle(),
          prejoinConfig: { enabled: true },
          disableDeepLinking: true,
          disableInviteFunctions: true,
          enableWelcomePage: false,
          enableClosePage: false,
          p2p: { enabled: true },
        },
        interfaceConfigOverwrite: { MOBILE_APP_PROMO: false, SHOW_CHROME_EXTENSION_BANNER: false },
      });
      const iframe = S.api.getIFrame && S.api.getIFrame();
      if (iframe) iframe.style.border = '0';
      const loading = stage.querySelector('[data-call-loading]');
      S.api.addListener('videoConferenceJoined', () => {
        S.joinedAt = Date.now();
        if (loading) loading.remove();
        startBeat();
        setInCall(true);
        setSub(participantsText());
      });
      const refresh = () => setSub(participantsText());
      S.api.addListener('participantJoined', refresh);
      S.api.addListener('participantLeft', refresh);
      S.api.addListener('readyToClose', () => close());
      S.api.addListener('videoConferenceLeft', () => close());
      // Окно Jitsi загрузилось — убираем «Подключаем» (дальше идёт экран проверки камеры Jitsi)
      if (iframe) iframe.addEventListener('load', () => { if (loading) loading.remove(); setSub('Проверьте камеру и микрофон и нажмите «Войти»'); });
    } catch (e) {
      console.warn('[call]', e);
      close();
      if (e && e.message === 'script') return toast('Не загрузилось окно звонка', 'Проверьте интернет или блокировщик рекламы и попробуйте ещё раз.');
      const [title, desc] = errorText(e);
      toast(title, desc);
    } finally {
      S.starting = false;
    }
  }

  function close() {
    const api = S.api;
    S.api = null;
    if (api) { try { api.dispose(); } catch (e) { /* ignore */ } }
    if (S.wrap) { S.wrap.remove(); S.wrap = null; }
    if (S.joinedAt) stopBeat(true);
    S.joinedAt = 0;
    setInCall(false);
  }

  function leave() {
    if (S.api) {
      try { S.api.executeCommand('hangup'); } catch (e) { /* ignore */ }
      // Если Jitsi не ответил событием — закрываем сами
      setTimeout(() => { if (S.api) close(); }, 1500);
    } else {
      close();
    }
  }

  // Esc закрывать не будем (легко нажать случайно), а уход со страницы — с вопросом
  global.addEventListener('beforeunload', (e) => {
    if (S.api && S.joinedAt) { e.preventDefault(); e.returnValue = ''; }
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
  }

  global.BlockoCall = { start, leave, active: () => !!S.api, inCall: () => othersInCall(), refreshStatus: () => { try { sessionStorage.removeItem(STATUS_KEY); } catch (e) { /* ignore */ } return checkReady(); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
