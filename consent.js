// ==========================================
// Согласие на аналитику (Google Analytics) и рекламный пиксель Meta
//
// Без согласия скрипты Google и Meta не загружаются и их cookie не ставятся.
// Пиксель Meta включается, только если задан META_PIXEL_ID и посетитель
// разрешил подсчёт рекламы (marketing). Он нужен, чтобы видеть, сколько людей
// из рекламы зарегистрировались, и чтобы реклама находила похожих людей.
// Выбор хранится в браузере (localStorage: blocko_consent) и меняется
// на странице cookies.html. Баннер показывается только там, где подключён
// <script src="consent.js" data-banner="true"> (главная).
// ==========================================
(function (global) {
  'use strict';

  const KEY = 'blocko_consent';
  const GA_ID = 'G-WM851HTC0E';
  const META_PIXEL_ID = '2560103887798479'; // пиксель «Blocko Cloud» из Meta Events Manager; пусто — пиксель выключен
  const script = document.currentScript;
  const wantsBanner = !!(script && script.dataset && script.dataset.banner === 'true');
  let gaLoaded = false;
  let pixelLoaded = false;

  function read() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!v || typeof v.analytics !== 'boolean') return null;
      // Старое согласие (только аналитика): про рекламу ещё не спрашивали
      if (typeof v.marketing !== 'boolean') v.marketing = false;
      return v;
    } catch (e) {
      return null;
    }
  }

  function write(analytics, marketing) {
    const v = { analytics: !!analytics, marketing: !!marketing, date: Date.now(), v: 2 };
    try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { /* приватный режим */ }
    return v;
  }

  function loadAnalytics() {
    if (gaLoaded) return;
    gaLoaded = true;
    global.dataLayer = global.dataLayer || [];
    global.gtag = global.gtag || function () { global.dataLayer.push(arguments); };
    global.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    global.gtag('js', new Date());
    global.gtag('config', GA_ID);
    const s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
  }

  // ---------- пиксель Meta ----------
  function loadPixel() {
    if (pixelLoaded || !META_PIXEL_ID) return;
    pixelLoaded = true;
    /* eslint-disable */
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
    n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(global,
    document,'script','https://connect.facebook.net/en_US/fbevents.js');
    /* eslint-enable */
    global.fbq('init', META_PIXEL_ID);
    global.fbq('track', 'PageView');
  }

  // Событие для рекламы (CompleteRegistration, Contact, Lead…). Без согласия ничего не отправляет.
  function track(event, params) {
    if (!pixelLoaded || !global.fbq) return;
    try { global.fbq('track', event, params || {}); } catch (e) { /* блокировщик рекламы */ }
  }

  function clearPixelCookies() {
    const host = global.location.hostname;
    const parts = host.split('.');
    const domains = [''];
    for (let i = 0; i < parts.length - 1; i++) domains.push('; domain=.' + parts.slice(i).join('.'));
    document.cookie.split(';')
      .map((c) => c.split('=')[0].trim())
      .filter((name) => /^_fbp$|^_fbc$/.test(name))
      .forEach((name) => domains.forEach((d) => { document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d}`; }));
  }

  // Отзыв согласия: удаляем cookie Google Analytics (_ga, _ga_XXXX) со всех вариантов домена
  function clearAnalyticsCookies() {
    const host = global.location.hostname;
    const parts = host.split('.');
    const domains = [''];
    for (let i = 0; i < parts.length - 1; i++) domains.push('; domain=.' + parts.slice(i).join('.'));
    document.cookie.split(';')
      .map((c) => c.split('=')[0].trim())
      .filter((name) => /^_ga($|_)|^_gid$|^_gat/.test(name))
      .forEach((name) => domains.forEach((d) => { document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d}`; }));
  }

  // set(true) — разрешить всё, set(false) — ничего; set(analytics, marketing) — по отдельности
  function set(analytics, marketing) {
    if (marketing === undefined) marketing = analytics;
    const v = write(analytics, marketing);
    if (analytics) loadAnalytics();
    else {
      if (gaLoaded && global.gtag) global.gtag('consent', 'update', { analytics_storage: 'denied' });
      clearAnalyticsCookies();
    }
    if (marketing) loadPixel();
    else {
      if (pixelLoaded && global.fbq) global.fbq('consent', 'revoke');
      clearPixelCookies();
    }
    hideBanner();
    try { global.dispatchEvent(new CustomEvent('blocko-consent', { detail: v })); } catch (e) {}
    return v;
  }

  // ---------- баннер ----------
  function hideBanner() {
    const b = document.getElementById('consentBanner');
    if (!b) return;
    b.style.opacity = '0';
    b.style.transform = 'translateY(8px)';
    setTimeout(() => b.remove(), 200);
  }

  function showBanner() {
    if (read() || document.getElementById('consentBanner')) return;
    const b = document.createElement('div');
    b.id = 'consentBanner';
    b.setAttribute('role', 'region');
    b.setAttribute('aria-label', 'Согласие на аналитику и рекламу');
    b.className = 'fixed z-[90] left-3 right-3 bottom-3 sm:left-6 sm:right-auto sm:bottom-6 sm:max-w-sm rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-lg p-4';
    b.style.transition = 'opacity .2s ease, transform .2s ease';
    b.style.opacity = '0';
    b.style.transform = 'translateY(8px)';
    b.innerHTML =
      '<p class="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">Можно мы будем считать посещения (Google Analytics) и переходы с нашей рекламы (пиксель Meta)? Так мы понимаем, что улучшать и где искать новых пользователей. Внутри Blocko рекламы нет, данные не продаём.</p>' +
      '<div class="mt-3 flex items-center gap-2">' +
      '<button type="button" data-consent="yes" class="h-9 px-3.5 rounded-xl bg-gray-900 hover:bg-gray-800 dark:bg-white dark:hover:bg-gray-100 text-white dark:text-gray-900 text-sm font-medium transition-colors">Разрешить</button>' +
      '<button type="button" data-consent="no" class="h-9 px-3.5 rounded-xl border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800 text-sm font-medium text-gray-700 dark:text-gray-200 transition-colors">Не нужно</button>' +
      '<a href="cookies.html" class="ml-auto text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white underline-offset-2 hover:underline">Подробнее</a>' +
      '</div>';
    b.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-consent]');
      if (btn) set(btn.dataset.consent === 'yes');
    });
    document.body.appendChild(b);
    requestAnimationFrame(() => { b.style.opacity = '1'; b.style.transform = 'none'; });
  }

  global.BlockoConsent = { get: read, set, loadAnalytics, loadPixel, track, clearAnalyticsCookies, showBanner };

  // Согласие уже дано — включаем аналитику сразу
  const current = read();
  if (current && current.analytics) loadAnalytics();
  if (current && current.marketing) loadPixel();
  if (wantsBanner && !current) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(showBanner, 800));
    else setTimeout(showBanner, 800);
  }
})(window);
