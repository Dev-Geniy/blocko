// =====================================================================
// Blocko — страница сайта в большом окне поверх текущей (как панель инструментов на главной).
// BlockoPageModal.open('archive.html?b=ID', { title: 'Архив проекта', icon: 'archive' })
//   • страница грузится во фрейме с ?embed=1 (embed.js прячет её кнопку «назад» и смену темы);
//   • Esc, крестик или клик по фону закрывают окно; «Открыть отдельно» — та же страница в новой вкладке;
//   • если страница во фрейме ушла на другой адрес (вход, доска), окно закрывается
//     или основное окно переходит туда же.
// =====================================================================
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const icons = (root) => { if (typeof lucide !== 'undefined') lucide.createIcons({ root }); };
  const S = { open: false, path: '', lastFocus: null };

  function ensureDom() {
    if ($('pageModal')) return;
    const css = document.createElement('style');
    css.textContent = `
      #pageModal{position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:14px}
      #pageModal[hidden]{display:none}
      #pageModal .pm-back{position:absolute;inset:0;background:rgba(3,7,18,.55);backdrop-filter:blur(10px) saturate(120%);-webkit-backdrop-filter:blur(10px) saturate(120%);opacity:0;transition:opacity .25s ease}
      #pageModal.on .pm-back{opacity:1}
      #pageModal .pm-box{position:relative;width:min(1280px,100%);height:100%;display:flex;flex-direction:column;border-radius:26px;overflow:hidden;opacity:0;transform:translateY(14px) scale(.985);transition:opacity .25s ease,transform .3s cubic-bezier(.2,.7,.2,1)}
      #pageModal.on .pm-box{opacity:1;transform:none}
      #pageModal iframe{width:100%;height:100%;border:0;display:block;background:transparent;opacity:0;transition:opacity .25s}
      #pageModal .pm-load{position:absolute;inset:0;display:flex;flex-direction:column;gap:14px;padding:22px;pointer-events:none;transition:opacity .25s}
      #pageModal .pm-load i{display:block;border-radius:18px;background:linear-gradient(90deg,rgba(148,163,184,.10),rgba(148,163,184,.22),rgba(148,163,184,.10));background-size:200% 100%;animation:pmSk 1.2s linear infinite}
      @keyframes pmSk{to{background-position:-200% 0}}
      @media (max-width:640px){#pageModal{padding:0}#pageModal .pm-box{border-radius:0}}
      @media (prefers-reduced-motion:reduce){#pageModal .pm-back,#pageModal .pm-box,#pageModal iframe{transition:none}#pageModal .pm-load i{animation:none}}
    `;
    document.head.appendChild(css);
    const el = document.createElement('div');
    el.id = 'pageModal';
    el.hidden = true;
    el.innerHTML = `
      <div class="pm-back" data-close></div>
      <div class="pm-box bg-gray-50 dark:bg-gray-950 border border-gray-200/80 dark:border-gray-800 shadow-2xl shadow-black/40" role="dialog" aria-modal="true" aria-labelledby="pmTitle">
        <div class="flex-none h-14 px-3 sm:px-4 flex items-center gap-3 bg-white/85 dark:bg-gray-900/80 backdrop-blur-xl border-b border-gray-200/80 dark:border-gray-800">
          <span id="pmIcon" class="w-9 h-9 rounded-xl flex items-center justify-center flex-none"></span>
          <h2 id="pmTitle" class="flex-1 min-w-0 truncate font-semibold text-gray-900 dark:text-white"></h2>
          <a id="pmStandalone" href="#" target="_blank" rel="noopener" class="bl-icon-btn" title="Открыть отдельно, в новой вкладке" aria-label="Открыть отдельно"><i data-lucide="external-link" class="w-[18px] h-[18px]"></i></a>
          <button type="button" id="pmReload" class="bl-icon-btn" title="Обновить" aria-label="Обновить"><i data-lucide="rotate-cw" class="w-[18px] h-[18px]"></i></button>
          <button type="button" data-close class="bl-icon-btn" title="Закрыть (Esc)" aria-label="Закрыть"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="relative flex-1 min-h-0" id="pmBody"></div>
      </div>`;
    document.body.appendChild(el);
    icons(el);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    $('pmReload').addEventListener('click', () => mount(S.path));
    document.addEventListener('keydown', (e) => { if (S.open && e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close(); } });
    window.addEventListener('message', (e) => { if (S.open && e.origin === location.origin && e.data && e.data.blockoEmbed === 'escape') close(); });
  }

  const pathOf = (src) => new URL(src, location.href).pathname;
  function mount(src) {
    const body = $('pmBody');
    body.innerHTML = '<div class="pm-load" aria-hidden="true"><i style="height:56px"></i><i style="flex:1"></i></div>';
    const f = document.createElement('iframe');
    const u = new URL(src, location.href);
    u.searchParams.set('embed', '1');
    f.src = u.pathname.replace(/^\//, '') + u.search;
    f.title = $('pmTitle').textContent;
    f.addEventListener('load', () => {
      let path = '', href = '';
      try { path = f.contentWindow.location.pathname; href = f.contentWindow.location.href; } catch (e) { /* чужой адрес */ }
      if (path && path !== pathOf(src)) {
        if (/\/(index\.html)?$/.test(path)) { close(); return; } // нужен вход или нет доступа
        window.location.href = href;
        return;
      }
      f.style.opacity = '1';
      const l = body.querySelector('.pm-load');
      if (l) { l.style.opacity = '0'; setTimeout(() => l.remove(), 260); }
    });
    body.appendChild(f);
  }

  function open(src, opts = {}) {
    ensureDom();
    const el = $('pageModal');
    S.path = src;
    $('pmTitle').textContent = opts.title || '';
    $('pmIcon').className = `w-9 h-9 rounded-xl flex items-center justify-center flex-none ${opts.iconClass || 'bg-amber-500/15 text-amber-600 dark:text-amber-400'}`;
    $('pmIcon').innerHTML = `<i data-lucide="${opts.icon || 'layout'}" class="w-[18px] h-[18px]"></i>`;
    $('pmStandalone').href = src;
    icons($('pmIcon'));
    mount(src);
    if (!S.open) {
      S.lastFocus = document.activeElement;
      S.open = true;
      el.hidden = false;
      document.documentElement.style.overflow = 'hidden';
      requestAnimationFrame(() => el.classList.add('on'));
      setTimeout(() => { const b = el.querySelector('[data-close].bl-icon-btn'); if (b) b.focus({ preventScroll: true }); }, 60);
    }
  }

  function close() {
    if (!S.open) return;
    const el = $('pageModal');
    S.open = false;
    el.classList.remove('on');
    document.documentElement.style.overflow = '';
    setTimeout(() => { if (!S.open) { el.hidden = true; $('pmBody').innerHTML = ''; } }, 260);
    if (S.lastFocus && S.lastFocus.focus) S.lastFocus.focus({ preventScroll: true });
    if (typeof S.onClose === 'function') S.onClose();
  }

  window.BlockoPageModal = { open, close, isOpen: () => S.open, set onClose(fn) { S.onClose = fn; } };
})();
