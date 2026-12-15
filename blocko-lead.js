/*!
 * Blocko — заявки из любой формы сайта прямо в CRM Blocko.
 *
 * Подключение (одна строка перед </body>):
 *   <script src="https://blocko.cloud/blocko-lead.js" data-url="АДРЕС_ЗАЯВОК_ИЗ_CRM" defer></script>
 *
 * Скрипт не мешает форме: она отправляется как раньше (на почту, в Tilda, WordPress),
 * а копия заявки уходит в CRM. Метки UTM с первой страницы визита тоже попадают в заявку.
 * Необязательно: data-form=".my-form" — только эти формы (CSS-селектор); иначе все формы,
 * кроме поиска, входа и форм с паролем.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script) return;
  var url = (script.getAttribute('data-url') || '').trim();
  if (!/^https:\/\/[^\s]+\/lead\/lk_[A-Za-z0-9_-]{32}$/.test(url)) {
    if (window.console) console.warn('[Blocko] Укажите в data-url адрес приёма заявок из настроек CRM.');
    return;
  }
  var only = (script.getAttribute('data-form') || '').trim();
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];
  var STORE = 'blocko_lead_utm';

  // Метки рекламы с первой страницы визита: человек мог перейти на другую страницу до формы
  function utm() {
    var saved = {};
    try { saved = JSON.parse(sessionStorage.getItem(STORE) || '{}') || {}; } catch (e) { saved = {}; }
    var q = new URLSearchParams(location.search);
    var fresh = {};
    UTM.forEach(function (k) { var v = q.get(k); if (v) fresh[k] = v.slice(0, 200); });
    if (Object.keys(fresh).length) {
      saved = fresh;
      try { sessionStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) { /* приватный режим */ }
    }
    return saved;
  }
  var marks = utm();

  function skip(form) {
    if (!form || form.tagName !== 'FORM') return true;
    if (only) { try { return !form.matches(only); } catch (e) { return true; } }
    var action = form.getAttribute('action') || '';
    if (action.indexOf('/lead/lk_') >= 0) return true; // готовая форма Blocko сама отправляет заявку
    if (form.getAttribute('role') === 'search' || form.querySelector('input[type="password"]')) return true;
    var inputs = form.querySelectorAll('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select');
    return inputs.length < 1 || (inputs.length === 1 && /^(q|s|search|query)$/i.test(inputs[0].name || ''));
  }

  var last = { form: null, at: 0 };
  function send(form) {
    if (skip(form)) return;
    if (typeof form.checkValidity === 'function' && !form.checkValidity()) return;
    var now = Date.now();
    if (last.form === form && now - last.at < 3000) return; // двойное нажатие
    last = { form: form, at: now };
    var data = {};
    var fd;
    try { fd = new FormData(form); } catch (e) { return; }
    fd.forEach(function (v, k) {
      if (typeof v !== 'string' || !v.trim() || !k) return;
      var el = form.elements[k];
      if (el && el.type === 'password') return;
      data[k] = data[k] ? data[k] + ', ' + v : v;
    });
    if (!Object.keys(data).length) return;
    Object.keys(marks).forEach(function (k) { if (!data[k]) data[k] = marks[k]; });
    data._page = location.href.slice(0, 500);
    var body = JSON.stringify(data);
    // text/plain — без предварительного запроса CORS; keepalive — дойдёт, даже если страница уйдёт
    try {
      fetch(url, { method: 'POST', body: body, keepalive: true, mode: 'cors', headers: { 'Content-Type': 'text/plain;charset=UTF-8' } })
        .catch(function () { if (navigator.sendBeacon) navigator.sendBeacon(url, body); });
    } catch (e) {
      if (navigator.sendBeacon) navigator.sendBeacon(url, body);
    }
  }

  document.addEventListener('submit', function (e) { send(e.target); }, true);
  window.BlockoLead = { send: function (form) { send(form); } };
})();
