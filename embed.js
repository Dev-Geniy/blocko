// =====================================================================
// Blocko — «встроенный» режим страниц-инструментов (календарь, планер, аналитика).
// Главная открывает их в панели инструментов (tools-hub.js) во фрейме: page.html?embed=1.
// В этом режиме:
//   • прячется то, что дублирует панель (кнопка «На главную», смена темы) — элементы с data-embed-hide;
//   • ссылки на другие страницы сайта (доска, карточка) открываются в основном окне, а не во фрейме;
//   • тема меняется вместе с главной (событие storage по ключу theme);
//   • главная узнаёт, что страница готова (postMessage), и может её обновить.
// Вне фрейма главной (или с другого сайта) ничего не меняется — страница работает как обычно.
// =====================================================================
(function () {
  'use strict';

  let topSame = false;
  try { topSame = window.self !== window.top && window.top.location.origin === location.origin; } catch (e) { topSame = false; }
  const asked = new URLSearchParams(location.search).get('embed') === '1';
  const active = topSame && asked;
  window.BlockoEmbed = { active };
  if (!active) return;

  document.documentElement.classList.add('is-embed');
  const css = document.createElement('style');
  css.textContent = '.is-embed [data-embed-hide]{display:none!important}';
  document.head.appendChild(css);

  // Переход на другую страницу сайта — в основном окне (из календаря сразу в карточку на доске)
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    let u;
    try { u = new URL(a.getAttribute('href'), location.href); } catch (err) { return; }
    if (u.origin !== location.origin || u.pathname === location.pathname) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || e.shiftKey) { window.open(u.href, '_blank', 'noopener'); return; }
    window.top.location.href = u.href;
  });

  // Тема: главная сменила — повторяем здесь (и даём странице перерисоваться, например графикам)
  window.addEventListener('storage', (e) => {
    if (e.key !== 'theme') return;
    const dark = e.newValue !== 'light';
    if (document.documentElement.classList.contains('dark') === dark) return;
    document.documentElement.classList.toggle('dark', dark);
    try { window.dispatchEvent(new CustomEvent('blocko:theme', { detail: { dark } })); } catch (err) { /* старый браузер */ }
  });

  // Esc без открытых окон страницы — закрыть панель на главной
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const shown = (el) => getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && el.getClientRects().length > 0;
    const modal = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], .fixed.inset-0')].some(shown);
    if (modal) return; // сначала закроется окно самой страницы
    try { window.top.postMessage({ blockoEmbed: 'escape' }, location.origin); } catch (err) { /* нет связи */ }
  });

  const ready = () => { try { window.top.postMessage({ blockoEmbed: 'ready', path: location.pathname }, location.origin); } catch (err) { /* нет связи */ } };
  if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready);
})();
