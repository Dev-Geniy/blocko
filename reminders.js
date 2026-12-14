// =====================================================================
// Напоминания о сроках задач (ROADMAP 40) — настройки на главной.
// Строка «Напоминания о сроках» в окне профиля (#remindersBlock) открывает окно:
//   • Уведомления на этом устройстве — Web Push (подписка через sw.js);
//   • Письмо на почту — адрес из аккаунта Google;
//   • Telegram — бот @blocko_pro_bot: «Подключить» открывает бота с одноразовой ссылкой,
//     человек жмёт «Start», сервер запоминает его чат (worker/src/telegram.js).
// Сервер (worker/src/reminders.js) каждый день в 9:00 по часовому поясу человека
// присылает задачи со сроком сегодня и завтра, где он отмечен.
// Адрес index.html?tool=reminders открывает окно сразу (ссылка из письма).
// Зависит от api.js (BlockoAPI), firebase, showSystemToast, lucide.
// =====================================================================
(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (t, m, ic, c, bg) => { if (typeof global.showSystemToast === 'function') global.showSystemToast(t, m, ic, c, bg); };
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Kyiv'; } catch (e) { return 'Europe/Kyiv'; } };
  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in global && 'Notification' in global;
  const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => (global.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const signedIn = () => !!(global.firebase && firebase.apps && firebase.apps.length && firebase.auth().currentUser);
  const errText = (e) => (global.BlockoAPI && BlockoAPI.errorMessage && BlockoAPI.errorMessage(e)) || (e && e.message) || 'Попробуйте ещё раз.';

  const S = { st: null, busy: false, endpoint: '', tgUrl: '', tgPoll: null };

  function keyBytes(b64) {
    const t = String(b64).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
  }

  // Готовый сервис-воркер; null, если он не поднялся за 4 секунды (иначе окно ждало бы вечно)
  const swReady = () => Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 4000))]);

  async function currentSub() {
    if (!pushSupported()) return null;
    try { const reg = await swReady(); return reg ? await reg.pushManager.getSubscription() : null; } catch (e) { return null; }
  }

  async function load() {
    const sub = await currentSub();
    S.endpoint = sub ? sub.endpoint : '';
    S.st = await BlockoAPI.call('remindersGet', { endpoint: S.endpoint });
    return S.st;
  }

  // ---------- действия ----------
  async function enablePush() {
    if (!pushSupported()) {
      return toast('Не поддерживается', isIos() && !standalone() ? 'На iPhone: «Поделиться» → «На экран „Домой“», откройте Blocko с экрана и включите здесь.' : 'Этот браузер не умеет получать уведомления.', 'bell-off', 'text-amber-500', 'bg-amber-50');
    }
    if (!S.st || !S.st.vapidKey) return toast('Скоро', 'Уведомления ещё настраиваются на сервере. Письма уже можно включить.', 'clock', 'text-amber-500', 'bg-amber-50');
    let perm = Notification.permission;
    if (perm === 'default') { try { perm = await Notification.requestPermission(); } catch (e) { perm = Notification.permission; } }
    if (perm !== 'granted') {
      return toast('Уведомления запрещены', 'Разрешите уведомления для blocko.cloud в настройках браузера (значок замка у адреса) и попробуйте снова.', 'bell-off', 'text-amber-500', 'bg-amber-50');
    }
    const reg = await swReady();
    if (!reg) return toast('Не получилось', 'Обновите страницу и попробуйте ещё раз.', 'alert-triangle', 'text-amber-500', 'bg-amber-50');
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(S.st.vapidKey) });
    S.endpoint = sub.endpoint;
    S.st = await BlockoAPI.call('remindersSave', { subscribe: sub.toJSON(), tz: tz() });
    toast('Уведомления включены', 'Каждый день в 9:00 — если есть задачи со сроком сегодня или завтра.', 'bell-ring', 'text-emerald-500', 'bg-emerald-50');
  }

  async function disablePush() {
    const sub = await currentSub();
    const endpoint = sub ? sub.endpoint : S.endpoint;
    if (sub) { try { await sub.unsubscribe(); } catch (e) { /* уже отписан */ } }
    S.endpoint = '';
    S.st = await BlockoAPI.call('remindersSave', { unsubscribe: endpoint || '', tz: tz() });
  }

  async function setEmail(on) {
    S.st = await BlockoAPI.call('remindersSave', { email: on, tz: tz() });
    if (on) toast('Письма включены', `Напоминания придут на ${S.st.emailAddr || 'вашу почту'}.`, 'mail', 'text-emerald-500', 'bg-emerald-50');
  }

  // ---------- Telegram ----------
  const tgLinked = () => !!(S.st && S.st.tg && S.st.tg.linked);

  // Ссылку готовим заранее, чтобы кнопка была обычной ссылкой: на iPhone окно,
  // открытое после ожидания ответа сервера, браузер блокирует.
  async function prepareTgLink() {
    S.tgUrl = '';
    if (!S.st || !S.st.tg || !S.st.tg.ready || tgLinked()) return;
    try { const r = await BlockoAPI.call('telegramLink', { tz: tz() }); S.tgUrl = r.url || ''; } catch (e) { S.tgUrl = ''; }
    render();
  }

  // После перехода в Telegram ждём, пока человек нажмёт «Start» (до 3 минут)
  function watchTgLink() {
    clearInterval(S.tgPoll);
    let left = 60;
    const check = async () => {
      if (left-- <= 0 || !signedIn()) { clearInterval(S.tgPoll); S.tgPoll = null; return; }
      try {
        const st = await BlockoAPI.call('remindersGet', { endpoint: S.endpoint });
        if (st && st.tg && st.tg.linked) {
          clearInterval(S.tgPoll); S.tgPoll = null;
          S.st = st;
          render(); renderRow();
          toast('Telegram подключён', 'Напоминания, @упоминания и задачи на проверку будут приходить в Telegram.', 'send', 'text-emerald-500', 'bg-emerald-50');
        }
      } catch (e) { /* попробуем в следующий раз */ }
    };
    S.tgPoll = setInterval(check, 3000);
  }

  async function openTgWithoutPrepared() {
    const r = await BlockoAPI.call('telegramLink', { tz: tz() });
    watchTgLink();
    location.href = r.url;
  }

  async function unlinkTg() {
    S.st = await BlockoAPI.call('remindersSave', { tgUnlink: true, tz: tz() });
    toast('Telegram отключён', 'Уведомления в Telegram больше не придут.', 'send', 'text-gray-500', 'bg-gray-50');
    prepareTgLink();
  }

  async function sendTest() {
    const r = await BlockoAPI.call('remindersTest', { endpoint: S.endpoint || undefined, mail: !!(S.st && S.st.email), tg: tgLinked() });
    const parts = [];
    if (r.push) parts.push('уведомление');
    if (r.mail) parts.push('письмо');
    if (r.tg) parts.push('сообщение в Telegram');
    if (parts.length) toast('Отправлено', `Проверочное ${parts.join(', ')} — посмотрите через минуту.`, 'send', 'text-blue-500', 'bg-blue-50');
    else toast('Не получилось', 'Проверка не дошла. Убедитесь, что уведомления разрешены, и попробуйте ещё раз.', 'alert-triangle', 'text-amber-500', 'bg-amber-50');
  }

  async function run(fn) {
    if (S.busy) return;
    S.busy = true;
    render();
    try { await fn(); } catch (e) { toast('Не получилось', errText(e), 'alert-circle', 'text-red-500', 'bg-red-50'); }
    S.busy = false;
    render();
    renderRow();
  }

  // ---------- окно ----------
  function sw(id, on, disabled) {
    return `<button type="button" role="switch" aria-checked="${on}" data-rm="${id}" ${disabled ? 'disabled' : ''} class="relative flex-none w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-700'}"><span class="absolute top-0.5 ${on ? 'left-[22px]' : 'left-0.5'} w-5 h-5 rounded-full bg-white shadow transition-all"></span></button>`;
  }

  function ensureModal() {
    let m = $('remindersModal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'remindersModal';
    m.className = 'hidden fixed inset-0 z-[300] flex items-center justify-center bg-gray-900/80 dark:bg-black/90 backdrop-blur-xl px-4';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.setAttribute('aria-labelledby', 'remindersTitle');
    m.addEventListener('click', (e) => {
      if (e.target === m) return close();
      const b = e.target.closest('[data-rm]');
      if (!b || b.disabled || S.busy) return;
      const a = b.dataset.rm;
      if (a === 'close') close();
      else if (a === 'push') run(() => (S.st && S.st.pushHere ? disablePush() : enablePush()));
      else if (a === 'email') run(() => setEmail(!(S.st && S.st.email)));
      else if (a === 'test') run(sendTest);
      else if (a === 'tg-off') run(unlinkTg);
      else if (a === 'tg-on') {
        if (S.tgUrl) { watchTgLink(); return; } // обычная ссылка откроет бота
        e.preventDefault();
        run(openTgWithoutPrepared);
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !m.classList.contains('hidden')) close(); });
    document.body.appendChild(m);
    return m;
  }

  function render() {
    const m = $('remindersModal');
    if (!m || m.classList.contains('hidden')) return;
    const st = S.st;
    const iosHint = isIos() && !standalone() && !pushSupported();
    const body = !st
      ? '<div class="py-10 flex justify-center"><i data-lucide="loader-2" class="w-6 h-6 animate-spin text-gray-400"></i></div>'
      : `
        <div class="rounded-2xl border border-gray-200 dark:border-gray-800 divide-y divide-gray-100 dark:divide-gray-800">
          <div class="flex items-center gap-3 p-4">
            <span class="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center flex-none"><i data-lucide="bell-ring" class="w-4 h-4"></i></span>
            <span class="min-w-0 flex-1"><span class="block text-sm font-semibold text-gray-900 dark:text-white">Уведомления на этом устройстве</span>
              <span class="block text-xs text-gray-500 dark:text-gray-400">${st.pushHere ? 'Включены' : iosHint ? 'На iPhone: «Поделиться» → «На экран „Домой“», затем откройте Blocko оттуда' : st.devices ? `Включены на других устройствах: ${st.devices}` : 'Телефон или компьютер — даже когда Blocko закрыт'}</span></span>
            ${sw('push', !!st.pushHere, S.busy)}
          </div>
          <div class="flex items-center gap-3 p-4">
            <span class="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-none"><i data-lucide="mail" class="w-4 h-4"></i></span>
            <span class="min-w-0 flex-1"><span class="block text-sm font-semibold text-gray-900 dark:text-white">Письмо на почту</span>
              <span class="block text-xs text-gray-500 dark:text-gray-400 truncate">${st.email && st.emailAddr ? esc(st.emailAddr) : 'На почту вашего аккаунта'}</span></span>
            ${sw('email', !!st.email, S.busy)}
          </div>
          ${tgRowHtml(st)}
        </div>
        <p class="mt-4 text-xs text-gray-500 dark:text-gray-400 leading-relaxed">Каждый день в ${st.hour || 9}:00 по вашему времени — задачи со сроком сегодня и завтра, где вы отмечены. Если таких нет, ничего не придёт. Сюда же сразу приходят @упоминания в комментариях и задачи, отправленные вам на проверку.</p>
        ${st.push || st.email || tgLinked() ? `<button type="button" data-rm="test" ${S.busy ? 'disabled' : ''} class="mt-4 w-full h-11 rounded-xl border border-gray-200 dark:border-gray-700 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 inline-flex items-center justify-center gap-2 disabled:opacity-50"><i data-lucide="send" class="w-4 h-4"></i>Прислать проверку</button>` : ''}`;
    m.innerHTML = `
      <div class="bg-white dark:bg-gray-900 p-6 sm:p-8 rounded-[2rem] w-full max-w-md shadow-2xl border border-gray-200 dark:border-gray-800 max-h-[90vh] overflow-y-auto text-left">
        <div class="flex items-start justify-between gap-4 mb-5">
          <div><h2 id="remindersTitle" class="text-xl font-bold dark:text-white">Напоминания о сроках</h2>
          <p class="text-xs text-gray-500 dark:text-gray-400 mt-1">Чтобы ни одна задача не просрочилась.</p></div>
          <button type="button" data-rm="close" class="w-9 h-9 shrink-0 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500 flex items-center justify-center" aria-label="Закрыть"><i data-lucide="x" class="w-4 h-4 pointer-events-none"></i></button>
        </div>
        ${body}
      </div>`;
    if (global.lucide) lucide.createIcons({ root: m });
  }

  function tgRowHtml(st) {
    const tg = st.tg || {};
    const who = tg.username ? `@${tg.username}` : tg.name || 'ваш Telegram';
    const btn = 'flex-none h-9 px-3.5 rounded-xl text-sm font-semibold inline-flex items-center justify-center disabled:opacity-50';
    let sub, action;
    if (tg.linked) {
      sub = `Подключён: ${esc(who)}`;
      action = `<button type="button" data-rm="tg-off" ${S.busy ? 'disabled' : ''} class="${btn} border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800">Отключить</button>`;
    } else if (tg.ready) {
      sub = `Бот @${esc(tg.bot || 'blocko_pro_bot')}: нажмите «Подключить», затем «Start»`;
      action = `<a data-rm="tg-on" ${S.tgUrl ? `href="${esc(S.tgUrl)}" target="_blank" rel="noopener"` : 'href="#"'} class="${btn} bg-sky-500 hover:bg-sky-600 text-white">Подключить</a>`;
    } else {
      sub = 'Скоро';
      action = '';
    }
    return `<div class="flex items-center gap-3 p-4">
            <span class="w-9 h-9 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center flex-none"><i data-lucide="send" class="w-4 h-4"></i></span>
            <span class="min-w-0 flex-1"><span class="block text-sm font-semibold text-gray-900 dark:text-white">Telegram</span>
              <span class="block text-xs text-gray-500 dark:text-gray-400 truncate">${sub}</span></span>
            ${action}
          </div>`;
  }

  async function open() {
    if (!global.BlockoAPI || !signedIn()) return;
    const m = ensureModal();
    m.classList.remove('hidden');
    render();
    try { await load(); } catch (e) { S.st = null; close(); return toast('Не получилось', errText(e), 'alert-circle', 'text-red-500', 'bg-red-50'); }
    render();
    prepareTgLink();
  }
  function close() { const m = $('remindersModal'); if (m) m.classList.add('hidden'); }

  // ---------- строка в окне профиля ----------
  function renderRow() {
    const slot = $('remindersBlock');
    if (!slot) return;
    const st = S.st;
    const sub = !st ? 'Уведомление, письмо или Telegram в 9:00' : [st.push && 'уведомления', st.email && 'письма', st.tg && st.tg.linked && 'Telegram'].filter(Boolean).join(', ') || 'Выключены';
    slot.innerHTML = `<button type="button" data-rm-open class="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors">
        <span class="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center flex-none"><i data-lucide="bell" class="w-4 h-4"></i></span>
        <span class="min-w-0 flex-1"><span class="block text-sm font-semibold text-gray-900 dark:text-white">Напоминания о сроках</span><span class="block text-xs text-gray-500 dark:text-gray-400 truncate first-letter:uppercase">${esc(sub)}</span></span>
        <i data-lucide="chevron-right" class="w-4 h-4 text-gray-300 dark:text-gray-600"></i></button>`;
    slot.querySelector('[data-rm-open]').onclick = () => {
      if (typeof global.closeProfileModal === 'function') { closeProfileModal(); setTimeout(open, 320); } else open();
    };
    if (global.lucide) lucide.createIcons({ root: slot });
  }

  // ---------- запуск ----------
  function whenSignedIn(fn, tries = 60) {
    if (signedIn() && global.BlockoAPI) return fn();
    if (tries > 0) setTimeout(() => whenSignedIn(fn, tries - 1), 500);
  }
  function start() {
    renderRow();
    whenSignedIn(() => {
      load().then(renderRow).catch(() => {});
      if (new URLSearchParams(location.search).get('tool') === 'reminders') {
        open();
        try { const u = new URL(location.href); u.searchParams.delete('tool'); history.replaceState(null, '', u); } catch (e) { /* file:// */ }
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  global.BlockoReminders = { open, close };
})(window);
