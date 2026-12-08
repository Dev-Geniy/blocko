// ==========================================
// Подключение Claude (Настройки профиля → «Claude»)
// Адрес коннектора, инструкция и список подключений с кнопкой «Отключить».
// Требует config.js и api.js. Все тексты вставляются через textContent.
// ==========================================
(function () {
  'use strict';

  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function fmt(ms) {
    if (!ms) return '—';
    try { return new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (e) { return '—'; }
  }
  function toast(title, text, ok) {
    if (typeof window.showSystemToast === 'function') {
      window.showSystemToast(title, text, ok ? 'check-circle' : 'alert-circle', ok ? 'text-green-500' : 'text-red-500', ok ? 'bg-green-50 dark:bg-green-900/30' : 'bg-red-50 dark:bg-red-900/30');
    }
  }

  var STEPS = [
    ['Откройте настройки Claude', 'В приложении или на claude.ai: Настройки → Коннекторы (Customize → Connectors).'],
    ['Добавьте коннектор', 'Нажмите «+» → «Добавить пользовательский коннектор», вставьте адрес выше и нажмите «Продолжить».'],
    ['Разрешите доступ', 'Нажмите «Подключить»: откроется Blocko. Войдите своим аккаунтом и нажмите «Разрешить».'],
    ['Пишите Claude', 'Например: «Что у меня просрочено в Blocko?», «Создай в проекте Работа таблицу сравнения партнёрок», «Перенеси задачу Отчёт в Готово».'],
  ];

  var modal = null;
  var listBox = null;
  var urlInput = null;

  function buildModal() {
    modal = h('div', 'hidden fixed inset-0 z-[300] flex items-center justify-center bg-gray-900/80 dark:bg-black/90 backdrop-blur-xl px-4');
    modal.id = 'claudeConnectModal';
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });

    var box = h('div', 'bg-white dark:bg-gray-900 p-6 sm:p-8 rounded-[2rem] w-full max-w-lg shadow-2xl border border-gray-200 dark:border-gray-800 max-h-[90vh] overflow-y-auto text-left');
    var head = h('div', 'flex items-start justify-between gap-4 mb-4');
    var titles = h('div');
    titles.appendChild(h('h2', 'text-xl font-bold dark:text-white', 'Подключить Claude'));
    titles.appendChild(h('p', 'text-xs text-gray-500 dark:text-gray-400 mt-1', 'Ваш Claude сможет читать и менять облачные проекты Blocko: доски, вкладки, колонки, задачи, таблицы и списки. Удалять навсегда не сможет — только отправлять в архив. Офлайн-доски — только открытые, с включённым переключателем «Claude» на доске.'));
    head.appendChild(titles);
    var x = h('button', 'w-9 h-9 shrink-0 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500 font-bold', '✕');
    x.type = 'button';
    x.setAttribute('aria-label', 'Закрыть');
    x.onclick = close;
    head.appendChild(x);
    box.appendChild(head);

    box.appendChild(h('label', 'text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 block', 'Адрес для Claude'));
    var row = h('div', 'flex gap-2 mb-6');
    urlInput = h('input', 'flex-1 min-w-0 px-4 py-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl text-xs outline-none dark:text-white font-mono');
    urlInput.readOnly = true;
    urlInput.value = 'Загрузка…';
    urlInput.onclick = function () { urlInput.select(); };
    var copy = h('button', 'px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold text-xs active:scale-95 transition-all', 'Копировать');
    copy.type = 'button';
    copy.onclick = function () {
      var v = urlInput.value;
      if (!/^https:\/\//.test(v)) return;
      var done = function () { copy.textContent = 'Скопировано'; setTimeout(function () { copy.textContent = 'Копировать'; }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v).then(done, function () { urlInput.select(); document.execCommand('copy'); done(); });
      else { urlInput.select(); document.execCommand('copy'); done(); }
    };
    row.appendChild(urlInput);
    row.appendChild(copy);
    box.appendChild(row);

    box.appendChild(h('label', 'text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3 block', 'Как подключить'));
    var ol = h('ol', 'space-y-3 mb-4');
    STEPS.forEach(function (s, i) {
      var li = h('li', 'flex gap-3');
      li.appendChild(h('span', 'w-6 h-6 shrink-0 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center', String(i + 1)));
      var t = h('div', 'text-sm dark:text-gray-200');
      t.appendChild(h('b', 'block dark:text-white', s[0]));
      t.appendChild(h('span', 'text-xs text-gray-500 dark:text-gray-400', s[1]));
      li.appendChild(t);
      ol.appendChild(li);
    });
    box.appendChild(ol);
    var img = h('img', 'w-full rounded-xl border border-gray-200 dark:border-gray-800 mb-4');
    img.src = 'assets/claude-connector.png';
    img.alt = 'Окно «Добавить пользовательский коннектор» в Claude: поле «URL-адрес сервера»';
    img.loading = 'lazy';
    box.appendChild(img);
    var note = h('div', 'text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-800/60 rounded-xl p-3 mb-6 space-y-1');
    note.appendChild(h('p', '', 'Нужен аккаунт Claude. На бесплатном тарифе Claude можно добавить один свой коннектор, на платных — без ограничения. Blocko за подключение ничего не берёт.'));
    note.appendChild(h('p', '', 'В компаниях на Claude Team или Enterprise коннектор сначала добавляет владелец организации, а сотрудники только нажимают «Подключить».'));
    box.appendChild(note);

    box.appendChild(h('label', 'text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 block', 'Ваши подключения'));
    listBox = h('div', 'space-y-2');
    box.appendChild(listBox);

    modal.appendChild(box);
    document.body.appendChild(modal);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) close(); });
  }

  function renderList() {
    listBox.textContent = '';
    listBox.appendChild(h('p', 'text-xs text-gray-400', 'Загрузка…'));
    BlockoAPI.call('listClaudeConnections', {}).then(function (res) {
      listBox.textContent = '';
      var items = (res && res.connections) || [];
      try { window.dispatchEvent(new CustomEvent('blocko:claude-connections', { detail: { count: items.length } })); } catch (e) {}
      if (!items.length) { listBox.appendChild(h('p', 'text-xs text-gray-400', 'Пока нет подключений.')); return; }
      items.forEach(function (c) {
        var row = h('div', 'flex items-center justify-between gap-3 p-3 rounded-xl border border-gray-200 dark:border-gray-800');
        var info = h('div', 'min-w-0');
        info.appendChild(h('b', 'block text-sm dark:text-white truncate', c.clientName || 'Claude'));
        info.appendChild(h('span', 'text-[11px] text-gray-500 dark:text-gray-400', 'Подключено: ' + fmt(c.createdAt) + ' · последний раз: ' + fmt(c.lastUsed)));
        var btn = h('button', 'px-3 py-2 shrink-0 rounded-lg bg-rose-50 dark:bg-rose-900/30 text-rose-600 text-xs font-bold', 'Отключить');
        btn.type = 'button';
        btn.onclick = function () {
          if (!window.confirm('Отключить ' + (c.clientName || 'Claude') + '? Он сразу потеряет доступ к Blocko.')) return;
          btn.disabled = true;
          BlockoAPI.call('revokeClaudeConnection', { id: c.id }).then(function () {
            toast('Отключено', 'Claude больше не имеет доступа к Blocko.', true);
            renderList();
          }).catch(function (e) { btn.disabled = false; toast('Ошибка', BlockoAPI.errorMessage(e) || 'Не удалось отключить.', false); });
        };
        row.appendChild(info);
        row.appendChild(btn);
        listBox.appendChild(row);
      });
    }).catch(function (e) {
      listBox.textContent = '';
      listBox.appendChild(h('p', 'text-xs text-rose-500', BlockoAPI.errorMessage(e) || 'Не удалось загрузить подключения.'));
    });
  }

  function open() {
    if (!window.firebase || !firebase.auth().currentUser) { toast('Нужен вход', 'Войдите в аккаунт Blocko.', false); return; }
    if (!modal) buildModal();
    modal.classList.remove('hidden');
    BlockoAPI.endpoint().then(function (base) {
      urlInput.value = base ? base + '/mcp' : 'Сервер Blocko ещё не настроен. Попробуйте позже.';
    });
    renderList();
  }
  function close() { if (modal) modal.classList.add('hidden'); refresh(); }

  // Строка «Claude» в окне профиля: значок, описание и статус подключения
  var pill = null;
  function mount() {
    var slot = document.getElementById('claudeConnectBlock');
    if (!slot || slot.childNodes.length) return;
    var btn = h('button', 'w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-gray-50 dark:hover:bg-white/[0.04] transition-colors');
    btn.type = 'button';
    btn.onclick = open;
    var ic = h('span', 'w-9 h-9 rounded-xl bg-[#d97757]/15 text-[#d97757] flex items-center justify-center flex-none');
    var i = document.createElement('i');
    i.setAttribute('data-lucide', 'sparkles');
    i.className = 'w-4 h-4';
    ic.appendChild(i);
    var txt = h('span', 'min-w-0 flex-1');
    txt.appendChild(h('span', 'block text-sm font-semibold text-gray-900 dark:text-white', 'Claude'));
    txt.appendChild(h('span', 'block text-xs text-gray-500 dark:text-gray-400 truncate', 'Доски и задачи — перепиской с Claude'));
    pill = h('span', 'flex-none text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#d97757]/10 text-[#d97757]', 'Подключить');
    btn.appendChild(ic);
    btn.appendChild(txt);
    btn.appendChild(pill);
    slot.appendChild(btn);
  }

  /** Обновить статус в строке профиля: «Подключён» или «Подключить» */
  function refresh() {
    if (!pill || !window.BlockoAPI || !window.firebase || !firebase.auth().currentUser) return;
    BlockoAPI.call('listClaudeConnections', {}).then(function (res) {
      var n = res && Array.isArray(res.connections) ? res.connections.length : 0;
      pill.textContent = n ? 'Подключён' : 'Подключить';
      pill.className = 'flex-none text-[11px] font-bold px-2.5 py-1 rounded-full ' + (n ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-[#d97757]/10 text-[#d97757]');
    }).catch(function () {});
  }

  window.BlockoClaude = { open: open, close: close, refresh: refresh };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
