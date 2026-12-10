// =====================================================================
// Blocko — панель инструментов на главной: Задачи · Календарь · Планер · Аналитика · Рассылки · CRM.
//
// Большое окно поверх главной (фон размыт), сверху вкладки. «Задачи» рисуются здесь же
// (tasks-hub.js), а календарь, планер и аналитика — это сами их страницы во фрейме
// (calendar.html?embed=1 и т. д.): весь интерфейс и функции сохраняются, вход тот же.
//   • Вкладка грузится при первом открытии и остаётся в памяти: переключение мгновенное,
//     месяц, фильтры и прокрутка не сбрасываются. Живыми держим 3 последние вкладки-страницы.
//   • Ссылки из инструмента на доску/карточку открываются в основном окне (embed.js);
//     если страница во фрейме всё же ушла на другой адрес — переходим туда целиком.
//   • Адрес: index.html?tool=calendar (задачи: ?tool=tasks&scope=urgent; старое ?tasks=mine тоже работает).
//     «Назад» в браузере закрывает панель. Esc закрывает (и из фрейма — через embed.js).
//   • «Открыть отдельно» — та же страница в новой вкладке браузера.
// Зависит от index.html: currentUser, lucide; tasks-hub.js (BlockoTasks).
// =====================================================================
(function () {
  'use strict';

  const TOOLS = [
    { id: 'tasks', label: 'Задачи', icon: 'list-checks' },
    { id: 'calendar', label: 'Календарь', icon: 'calendar-days', src: 'calendar.html' },
    { id: 'planner', label: 'Планер', icon: 'calendar-clock', src: 'schedule.html' },
    { id: 'analytics', label: 'Аналитика', icon: 'bar-chart-3', src: 'analytics.html' },
    { id: 'mailings', label: 'Рассылки', icon: 'send', src: 'mailings.html' },
    { id: 'crm', label: 'CRM', icon: 'contact', src: 'crm.html' },
  ];
  const byId = (id) => TOOLS.find((t) => t.id === id);
  const KEEP_FRAMES = 3;

  const $ = (id) => document.getElementById(id);
  const icons = (root) => { if (typeof lucide !== 'undefined') lucide.createIcons({ root }); };
  const signedIn = () => typeof currentUser !== 'undefined' && !!currentUser;
  const reduceMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const S = { open: false, tool: 'tasks', pushed: false, lastFocus: null, used: [] };

  function ensureDom() {
    if ($('toolsHub')) return;
    const css = document.createElement('style');
    css.textContent = `
      #toolsHub{position:fixed;inset:0;z-index:950;display:flex;align-items:center;justify-content:center;padding:14px}
      #toolsHub[hidden]{display:none}
      #toolsHub .tl-back{position:absolute;inset:0;background:rgba(3,7,18,.55);backdrop-filter:blur(10px) saturate(120%);-webkit-backdrop-filter:blur(10px) saturate(120%);opacity:0;transition:opacity .25s ease}
      #toolsHub.on .tl-back{opacity:1}
      #toolsHub .tl-box{position:relative;width:min(1480px,100%);height:100%;display:flex;flex-direction:column;border-radius:26px;overflow:hidden;opacity:0;transform:translateY(14px) scale(.985);transition:opacity .25s ease,transform .3s cubic-bezier(.2,.7,.2,1)}
      #toolsHub.on .tl-box{opacity:1;transform:none}
      @media (max-width:640px){#toolsHub{padding:0}#toolsHub .tl-box{border-radius:0;transform:translateY(24px)}}
      #toolsHub .tl-tab{position:relative;z-index:1;display:inline-flex;align-items:center;gap:7px;height:36px;padding:0 14px;border-radius:11px;font-size:13px;font-weight:600;white-space:nowrap;transition:color .2s}
      #toolsHub .tl-ind{position:absolute;top:4px;bottom:4px;left:0;border-radius:11px;transition:transform .3s cubic-bezier(.2,.7,.2,1),width .3s cubic-bezier(.2,.7,.2,1)}
      #toolsHub .tl-pane{position:absolute;inset:0}
      #toolsHub .tl-pane[hidden]{display:none}
      #toolsHub iframe{width:100%;height:100%;border:0;display:block;background:transparent}
      #toolsHub .tl-load{position:absolute;inset:0;display:flex;flex-direction:column;gap:14px;padding:22px;pointer-events:none;transition:opacity .25s}
      #toolsHub .tl-load i{display:block;border-radius:18px;background:linear-gradient(90deg,rgba(148,163,184,.10),rgba(148,163,184,.22),rgba(148,163,184,.10));background-size:200% 100%;animation:tlSk 1.2s linear infinite}
      @keyframes tlSk{to{background-position:-200% 0}}
      @media (prefers-reduced-motion:reduce){#toolsHub .tl-back,#toolsHub .tl-box,#toolsHub .tl-ind{transition:none}#toolsHub .tl-load i{animation:none}}
    `;
    document.head.appendChild(css);
    const el = document.createElement('div');
    el.id = 'toolsHub';
    el.hidden = true;
    el.innerHTML = `
      <div class="tl-back" data-close></div>
      <div class="tl-box bg-gray-50 dark:bg-gray-950 border border-gray-200/80 dark:border-gray-800 shadow-2xl shadow-black/40" role="dialog" aria-modal="true" aria-label="Инструменты">
        <div class="flex-none h-14 px-2 sm:px-3 flex items-center gap-2 bg-white/85 dark:bg-gray-900/80 backdrop-blur-xl border-b border-gray-200/80 dark:border-gray-800">
          <nav class="relative flex p-1 rounded-[14px] bg-gray-100 dark:bg-gray-800/70 overflow-x-auto hide-scroll min-w-0" role="tablist" aria-label="Инструменты" id="tlTabs">
            <span class="tl-ind bg-white dark:bg-gray-950 shadow-sm" id="tlInd" aria-hidden="true"></span>
            ${TOOLS.map((t) => `<button type="button" role="tab" class="tl-tab" data-tool="${t.id}" aria-selected="false" aria-controls="tlPane_${t.id}"><i data-lucide="${t.icon}" class="w-4 h-4"></i><span class="hidden sm:inline">${t.label}</span></button>`).join('')}
          </nav>
          <span class="flex-1"></span>
          <a id="tlStandalone" href="#" target="_blank" rel="noopener" class="bl-icon-btn" title="Открыть отдельно, в новой вкладке" aria-label="Открыть отдельно"><i data-lucide="external-link" class="w-[18px] h-[18px]"></i></a>
          <button type="button" id="tlReload" class="bl-icon-btn" title="Перезагрузить инструмент" aria-label="Перезагрузить инструмент"><i data-lucide="rotate-cw" class="w-[18px] h-[18px]"></i></button>
          <button type="button" data-close class="bl-icon-btn" title="Закрыть (Esc)" aria-label="Закрыть"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="relative flex-1 min-h-0" id="tlBody">
          ${TOOLS.map((t) => `<section class="tl-pane" id="tlPane_${t.id}" role="tabpanel" aria-label="${t.label}" hidden></section>`).join('')}
        </div>
      </div>`;
    document.body.appendChild(el);
    icons(el);
    bind(el);
  }

  function bind(el) {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { close(); return; }
      const tab = e.target.closest('[data-tool]');
      if (tab) show(tab.dataset.tool);
    });
    $('tlTabs').addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const i = TOOLS.findIndex((t) => t.id === S.tool);
      const next = TOOLS[(i + (e.key === 'ArrowRight' ? 1 : TOOLS.length - 1)) % TOOLS.length];
      show(next.id);
      el.querySelector(`[data-tool="${next.id}"]`).focus();
    });
    $('tlReload').addEventListener('click', () => {
      const t = byId(S.tool);
      if (!t.src) { const r = document.getElementById('thRefresh'); if (r) r.click(); return; }
      dropFrame(t.id);
      show(t.id, {}, true);
    });
    document.addEventListener('keydown', (e) => {
      if (!S.open) return;
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') trapFocus(e);
    });
    window.addEventListener('message', (e) => {
      if (e.origin !== location.origin || !e.data || !S.open) return;
      if (e.data.blockoEmbed === 'escape') close();
    });
    window.addEventListener('popstate', () => {
      const p = new URLSearchParams(location.search);
      if (S.open && !p.get('tool') && !p.get('tasks')) { S.pushed = false; close(true); }
    });
    window.addEventListener('resize', () => { if (S.open) moveIndicator(); });
  }

  function trapFocus(e) {
    const box = $('toolsHub').querySelector('.tl-box');
    const f = [...box.querySelectorAll('a[href],button:not([disabled]),input,select,iframe,[tabindex]:not([tabindex="-1"])')]
      .filter((x) => x.getClientRects().length && !x.closest('[hidden]'));
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function moveIndicator() {
    const tab = $('toolsHub').querySelector(`[data-tool="${S.tool}"]`);
    const ind = $('tlInd');
    if (!tab || !ind) return;
    ind.style.width = `${tab.offsetWidth}px`;
    ind.style.transform = `translateX(${tab.offsetLeft}px)`;
  }

  // ---------- фреймы инструментов ----------
  function frameSrc(t) { return `${t.src}?embed=1`; }

  function mountFrame(t) {
    const pane = $(`tlPane_${t.id}`);
    if (pane.querySelector('iframe')) return;
    pane.innerHTML = `<div class="tl-load" aria-hidden="true"><i style="height:52px"></i><i style="flex:1"></i></div>`;
    const f = document.createElement('iframe');
    f.title = t.label;
    f.src = frameSrc(t);
    f.style.opacity = '0';
    f.style.transition = 'opacity .25s';
    f.addEventListener('load', () => {
      // Страница ушла с адреса инструмента (вход, доска, карточка) — переходим туда целиком
      let path = '', href = '';
      try { path = f.contentWindow.location.pathname; href = f.contentWindow.location.href; } catch (e) { /* чужой адрес */ }
      if (path && !path.endsWith(`/${t.src}`) && path !== `/${t.src}`) {
        dropFrame(t.id);
        if (/\/(index\.html)?$/.test(path)) { close(); return; } // нужен вход — просто закрываем панель
        window.location.href = href;
        return;
      }
      f.style.opacity = '1';
      const load = pane.querySelector('.tl-load');
      if (load) { load.style.opacity = '0'; setTimeout(() => load.remove(), 260); }
    });
    pane.appendChild(f);
  }

  function dropFrame(id) {
    const pane = $(`tlPane_${id}`);
    if (pane) pane.innerHTML = '';
    S.used = S.used.filter((x) => x !== id);
  }

  /** Держим живыми не больше KEEP_FRAMES страниц: самую давнюю выгружаем */
  function touch(id) {
    S.used = [id, ...S.used.filter((x) => x !== id)];
    const frames = S.used.filter((x) => byId(x).src);
    frames.slice(KEEP_FRAMES).forEach(dropFrame);
  }

  // ---------- показ ----------
  function show(id, opts = {}, force) {
    const t = byId(id) || TOOLS[0];
    const prev = S.tool;
    S.tool = t.id;
    $('toolsHub').querySelectorAll('[data-tool]').forEach((b) => {
      const on = b.dataset.tool === t.id;
      b.setAttribute('aria-selected', on);
      b.tabIndex = on ? 0 : -1;
      b.className = `tl-tab ${on ? 'text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'}`;
      const label = b.querySelector('span');
      if (label) label.className = on ? 'inline' : 'hidden sm:inline'; // на телефоне подпись только у активной вкладки
    });
    moveIndicator();
    TOOLS.forEach((x) => { $(`tlPane_${x.id}`).hidden = x.id !== t.id; });
    if (prev === 'tasks' && t.id !== 'tasks' && window.BlockoTasks) BlockoTasks.hide();
    if (t.src) {
      mountFrame(t);
      touch(t.id);
      $('tlStandalone').hidden = false;
      $('tlStandalone').href = t.src;
    } else {
      touch(t.id);
      $('tlStandalone').hidden = true;
      if (window.BlockoTasks) BlockoTasks.show($('tlPane_tasks'), opts.scope);
    }
    $('tlReload').title = t.src ? 'Перезагрузить инструмент' : 'Обновить задачи';
    if (!force) syncUrl();
  }

  function syncUrl() {
    if (!S.open) return;
    try {
      const u = new URL(location.href);
      u.searchParams.delete('tasks');
      u.searchParams.set('tool', S.tool);
      if (S.tool === 'tasks' && window.BlockoTasks) u.searchParams.set('scope', BlockoTasks.scope); else u.searchParams.delete('scope');
      if (!S.pushed && !S.fromUrl) { history.pushState({ blockoTools: true }, '', u); S.pushed = true; } else history.replaceState({ blockoTools: true }, '', u);
    } catch (e) { /* file:// */ }
  }

  function open(tool, opts = {}) {
    if (!signedIn()) return;
    ensureDom();
    const el = $('toolsHub');
    if (!S.open) {
      S.lastFocus = document.activeElement;
      S.open = true;
      el.hidden = false;
      document.documentElement.style.overflow = 'hidden';
      requestAnimationFrame(() => { el.classList.add('on'); moveIndicator(); });
    }
    show(tool || S.tool, opts);
    if (!S.fromUrl) setTimeout(() => { const b = el.querySelector(`[data-tool="${S.tool}"]`); if (b && !el.contains(document.activeElement)) b.focus({ preventScroll: true }); }, 60);
  }

  function close(fromHistory) {
    if (!S.open) return;
    const el = $('toolsHub');
    S.open = false;
    S.fromUrl = false;
    if (window.BlockoTasks) BlockoTasks.hide();
    el.classList.remove('on');
    document.documentElement.style.overflow = '';
    setTimeout(() => { if (!S.open) el.hidden = true; }, reduceMotion() ? 0 : 260);
    if (!fromHistory && S.pushed) { S.pushed = false; history.back(); }
    else {
      try {
        const u = new URL(location.href);
        ['tool', 'scope', 'tasks'].forEach((k) => u.searchParams.delete(k));
        history.replaceState(null, '', u);
      } catch (e) { /* file:// */ }
    }
    if (S.lastFocus && S.lastFocus.focus) S.lastFocus.focus({ preventScroll: true });
  }

  // index.html?tool=calendar · ?tool=tasks&scope=urgent · старое ?tasks=mine (в том числе со страницы my-tasks.html)
  function openFromUrl() {
    const p = new URLSearchParams(location.search);
    const tool = p.get('tool') || (p.get('tasks') ? 'tasks' : '');
    if (!tool || !byId(tool)) return;
    const scope = p.get('scope') || p.get('tasks') || undefined;
    const tryOpen = (n) => { if (signedIn()) { S.fromUrl = true; open(tool, { scope }); } else if (n > 0) setTimeout(() => tryOpen(n - 1), 300); };
    tryOpen(40);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', openFromUrl); else openFromUrl();

  // Пункты меню «Инструменты»: обычный клик — открыть в панели; Ctrl/⌘/средняя кнопка — как обычная ссылка
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-tool-link]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !signedIn()) return;
    e.preventDefault();
    const menu = document.getElementById('toolsMenuPanel');
    if (menu && !menu.classList.contains('hidden') && typeof toggleToolsMenu === 'function') toggleToolsMenu(e);
    open(a.dataset.toolLink);
  });

  window.BlockoTools = { open, close, show, syncUrl, get isOpen() { return S.open; }, get tool() { return S.tool; } };
})();
