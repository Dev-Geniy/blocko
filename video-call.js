// =====================================================================
// Созвон проекта — окно видеозвонка внутри Blocko (JaaS / Jitsi от 8x8).
//
// Кнопка «Созвон» в шапке проекта (#btnCall) появляется, только когда звонки
// подключены на сервере (callsStatus). Пропуск в комнату (JWT) выдаёт сервер
// (callToken) только участникам проекта; комната одна на проект.
//
// API: BlockoCall.start(), BlockoCall.leave(), BlockoCall.active()
// =====================================================================
(function (global) {
  'use strict';

  const STATUS_KEY = 'blocko_calls_ready';
  const STATUS_TTL_MS = 10 * 60 * 1000;
  const S = { api: null, wrap: null, starting: false, scriptFor: null, scriptPromise: null, joinedAt: 0 };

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
    const b = injectButton();
    if (!b) return;
    b.classList.toggle('hidden', !on);
    b.classList.toggle('flex', !!on);
  }

  function setInCall(on) {
    const b = document.getElementById('btnCall');
    if (!b) return;
    const dot = b.querySelector('[data-call-dot]');
    if (dot) dot.classList.toggle('hidden', !on);
    b.classList.toggle('text-emerald-600', !!on);
    b.title = on ? 'Вы в созвоне — открыть окно' : 'Созвон с командой проекта';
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

  function init() {
    if (isLocal() || !boardId()) return;
    injectButton();
    // BlockoAPI ждёт вход: проверяем, когда Firebase узнает пользователя
    const auth = global.firebase && global.firebase.auth && global.firebase.auth();
    if (auth) auth.onAuthStateChanged((u) => { if (u) checkReady(); else showButton(false); });
  }

  global.BlockoCall = { start, leave, active: () => !!S.api, refreshStatus: () => { try { sessionStorage.removeItem(STATUS_KEY); } catch (e) { /* ignore */ } return checkReady(); } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
