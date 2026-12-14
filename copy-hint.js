// «Ссылка скопирована» прямо у кнопки (ROADMAP 18).
// BlockoCopy.copy(text, кнопка, подпись) — копирует в буфер и показывает короткую подсказку над кнопкой.
// Возвращает Promise<{ ok, shown }>: shown = false, если кнопки не видно (меню закрылось) —
// тогда вызывающий код показывает обычное уведомление внизу.
(function (global) {
  'use strict';
  var HIDE_MS = 1600;
  var timer = null;

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-1000px;left:-1000px;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand && document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (e) { return false; }
  }

  function copyText(text) {
    text = String(text == null ? '' : text);
    if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function hide() {
    var old = document.getElementById('blockoCopyHint');
    if (old) old.remove();
    clearTimeout(timer);
  }

  /** Подсказка над элементом (или под ним, если сверху нет места). false — элемента не видно. */
  function hint(anchor, label, ok) {
    if (!anchor || !anchor.isConnected || !anchor.getBoundingClientRect) return false;
    var r = anchor.getBoundingClientRect();
    if (!r.width && !r.height) return false;
    hide();
    var el = document.createElement('div');
    el.id = 'blockoCopyHint';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.className = 'fixed z-[200] pointer-events-none whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg shadow-lg text-xs font-semibold '
      + (ok === false ? 'bg-red-600 text-white' : 'bg-gray-900 text-white dark:bg-white dark:text-gray-900');
    var icon = ok === false
      ? '<path d="M18 6 6 18M6 6l12 12"/>'
      : '<path d="M20 6 9 17l-5-5"/>';
    el.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon + '</svg>';
    var span = document.createElement('span');
    span.textContent = label;
    el.appendChild(span);
    var below = r.top < 44;
    el.style.left = Math.round(r.left + r.width / 2) + 'px';
    el.style.top = Math.round(below ? r.bottom + 8 : r.top - 8) + 'px';
    el.style.transform = below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)';
    el.style.transition = 'opacity .2s';
    document.body.appendChild(el);
    // Не вылезать за края экрана
    var b = el.getBoundingClientRect();
    if (b.left < 8) el.style.left = Math.round(r.left + r.width / 2 + (8 - b.left)) + 'px';
    else if (b.right > global.innerWidth - 8) el.style.left = Math.round(r.left + r.width / 2 - (b.right - global.innerWidth + 8)) + 'px';
    timer = setTimeout(function () {
      el.style.opacity = '0';
      setTimeout(function () { el.remove(); }, 220);
    }, HIDE_MS);
    return true;
  }

  function copy(text, anchor, label) {
    return copyText(text).then(function (ok) {
      var shown = hint(anchor, ok ? (label || 'Ссылка скопирована') : 'Не удалось скопировать', ok);
      return { ok: ok, shown: shown };
    });
  }

  global.BlockoCopy = { copy: copy, hint: hint, copyText: copyText, hide: hide };
})(window);
