/* Конструктор профиля компании (company-builder.html?b=<boardId>).
   Слева — палитра блоков, дизайн страницы, настройки выбранного блока и заявки; справа — страница как её увидят гости
   (с переключением «компьютер / планшет / телефон»). Отмена и повтор — Ctrl+Z / Ctrl+Shift+Z.
   Данные хранит сервер (Worker): getCompanyProfile / saveCompanyProfile / setCompanyProfilePublic / decideProfileAccess.
   Требует: firebase (config.js), BlockoAPI (api.js), BlockoBilling (billing.js), BlockoCompany (company-profile.js), Sortable, lucide. */
(function () {
  'use strict';

  const C = window.BlockoCompany;
  const esc = C.esc;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const boardId = new URLSearchParams(location.search).get('b') || '';

  // Каталог блоков: тип → [иконка, название, описание, группа, ширина по умолчанию]
  const CATALOG = {
    hero: ['panel-top', 'Шапка', 'Логотип, название, слоган, обложка', 'Основное', 'full'],
    about: ['building-2', 'О компании', 'Кто вы и чем полезны', 'Основное', 'full'],
    services: ['layout-grid', 'Услуги', 'Что вы делаете: значок, описание, цена', 'Основное', 'full'],
    text: ['type', 'Текст', 'Любой раздел: подход, гарантии, этапы', 'Основное', 'half'],
    kpis: ['gauge', 'Показатели', 'Задачи, выполнено, команда — числами', 'Работа', 'full'],
    chart: ['bar-chart-3', 'Диаграмма', 'Темп по неделям или этапы работы', 'Работа', 'half'],
    heatmap: ['grid-3x3', 'Активность', 'Клетки по дням, как на GitHub', 'Работа', 'half'],
    team: ['users', 'Команда', 'Участники проекта (без клиентов)', 'Работа', 'full'],
    portfolio: ['images', 'Портфолио', 'Работы с картинкой и ссылкой', 'Связь', 'full'],
    contacts: ['contact', 'Контакты', 'Почта, телефон, сайт, адрес', 'Связь', 'half'],
    socials: ['share-2', 'Соцсети', 'Instagram, Telegram, LinkedIn…', 'Связь', 'half'],
    access: ['key-round', 'Запрос доступа', 'Гость просит показать ход работы', 'Связь', 'full'],
    boardlink: ['kanban-square', 'Ссылка на доску', 'Прямой вход зрителем — осторожно', 'Связь', 'full'],
  };
  const ONE = new Set(['hero', 'access', 'boardlink']);
  const NO_HL = new Set(['hero', 'access', 'boardlink']);

  // Поля настроек блоков
  const T = (k, label, ph, max) => ({ k, kind: 'text', label, ph, max });
  const TA = (k, label, ph, max) => ({ k, kind: 'area', label, ph, max });
  const IMG = (k, label, hint) => ({ k, kind: 'image', label, hint });
  const SEG = (k, label, opts) => ({ k, kind: 'seg', label, opts });
  const CHK = (k, label) => ({ k, kind: 'check', label });
  const FIELDS = {
    hero: [{ k: 'layout', kind: 'layout', label: 'Вид шапки' }, T('name', 'Название компании', 'Chernov Agency', 80), T('tagline', 'Слоган', 'Сайты и реклама, которые приводят клиентов', 160), T('location', 'Город или «работаем онлайн»', 'Киев · удалённо по миру', 80), T('cta', 'Текст главной кнопки (ведёт к контактам)', 'Связаться', 40), IMG('logo', 'Логотип', 'квадрат, PNG'), IMG('cover', 'Обложка', 'широкая картинка от 1600 px')],
    about: [T('title', 'Заголовок', 'Мы помогаем бизнесу расти онлайн', 80), TA('text', 'Текст', 'Пару абзацев о компании: опыт, подход, чем отличаетесь. Пустая строка — новый абзац.', 3000)],
    services: [T('title', 'Заголовок', 'Услуги', 80), { k: 'items', kind: 'services', label: 'Услуги' }],
    text: [T('title', 'Заголовок', 'Как мы работаем', 80), TA('text', 'Текст', 'Этапы, гарантии, подход…', 3000)],
    kpis: [T('title', 'Заголовок', 'Показатели', 80), { k: 'items', kind: 'kpis', label: 'Какие числа показать' }],
    chart: [T('title', 'Заголовок', 'Темп работы', 80), SEG('kind', 'Вид диаграммы', [['weekly', 'По неделям'], ['stages', 'По этапам']])],
    heatmap: [T('title', 'Заголовок', 'Активность команды', 80), SEG('weeks', 'Период', [['53', 'Год'], ['26', 'Полгода']])],
    team: [T('title', 'Заголовок', 'Команда', 80), CHK('hideNames', 'Показывать только аватары и число людей'), CHK('hideRoles', 'Скрыть роли')],
    portfolio: [T('title', 'Заголовок', 'Портфолио', 80), { k: 'items', kind: 'portfolio', label: 'Работы' }],
    contacts: [T('title', 'Заголовок', 'Контакты', 80), T('email', 'Почта', 'hello@company.com', 120), T('phone', 'Телефон', '+380 67 123 45 67', 40), T('site', 'Сайт (https://…)', 'https://company.com', 300), T('address', 'Адрес', 'Киев, ул. …', 200)],
    socials: [T('title', 'Заголовок', 'Мы в соцсетях', 80), { k: 'items', kind: 'socials', label: 'Ссылки' }],
    access: [T('title', 'Заголовок', 'Хотите видеть ход работы?', 80), TA('text', 'Пояснение', 'Оставьте заявку — после одобрения вы сможете смотреть доску проекта.', 400), T('button', 'Текст кнопки', 'Запросить доступ', 40)],
    boardlink: [T('title', 'Заголовок', 'Ход работы онлайн', 80), TA('text', 'Пояснение', 'Откройте доску и следите за задачами.', 400)],
  };
  const HERO_LAYOUTS = [['split', 'Классика', 'Обложка, лого сбоку'], ['center', 'По центру', 'Симметрично'], ['overlay', 'На обложке', 'Текст поверх фото']];

  const S = { model: null, selId: null, dirty: false, saving: false, isPublic: false, publicUrl: null, requests: [], device: 'desktop', newId: null };

  // ---------- утилиты ----------
  function toast(text) {
    const t = $('#cbToast');
    t.textContent = text;
    t.classList.remove('opacity-0', 'translate-y-2');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.add('opacity-0', 'translate-y-2'), 2600);
  }
  const icons = (root) => window.lucide && lucide.createIcons(root ? { root } : undefined);
  const uid = (type) => `${type}_${Math.random().toString(36).slice(2, 8)}`;
  const findBlock = (id) => S.model.blocks.find((b) => b.id === id);
  const errText = (e, def) => (BlockoAPI.errorMessage && BlockoAPI.errorMessage(e)) || def;

  // ---------- история (отмена / повтор) ----------
  const H = { list: [], idx: -1, t: null };
  const snapshot = () => JSON.stringify({ theme: S.model.theme, accent: S.model.accent, style: S.model.style, blocks: S.model.blocks });
  function record() {
    clearTimeout(H.t);
    const snap = snapshot();
    if (H.list[H.idx] === snap) return;
    H.list = H.list.slice(0, H.idx + 1);
    H.list.push(snap);
    if (H.list.length > 80) H.list.shift();
    H.idx = H.list.length - 1;
    updateHistoryButtons();
  }
  function updateHistoryButtons() {
    $('#cbUndo').disabled = H.idx <= 0;
    $('#cbRedo').disabled = H.idx >= H.list.length - 1;
  }
  function travel(step) {
    record();
    const to = H.idx + step;
    if (to < 0 || to >= H.list.length) return;
    H.idx = to;
    const st = JSON.parse(H.list[to]);
    Object.assign(S.model, st);
    if (S.selId && !findBlock(S.selId)) S.selId = null;
    S.dirty = true;
    paintSave();
    renderAll();
    updateHistoryButtons();
    toast(step < 0 ? 'Отменено' : 'Возвращено');
  }

  function paintSave() {
    $('#cbSave span').textContent = S.dirty ? 'Сохранить' : 'Сохранено';
    $('#cbSave').classList.toggle('opacity-60', !S.dirty);
  }
  /** Любое изменение: отметить несохранённым и записать в историю (с паузой для набора текста) */
  function changed(typing) {
    S.dirty = true;
    paintSave();
    clearTimeout(H.t);
    if (typing) H.t = setTimeout(record, 600); else record();
  }

  function newBlock(type) {
    const d = {};
    const df = S.model.defaults || {};
    if (type === 'hero') Object.assign(d, { layout: 'split', name: df.company || df.name || '', logo: df.logo || '', cover: df.cover || '' });
    if (type === 'kpis') d.items = ['total', 'done', 'rate', 'members'];
    if (type === 'chart') d.kind = 'weekly';
    if (type === 'heatmap') d.weeks = '53';
    if (type === 'portfolio' || type === 'socials') d.items = [];
    if (type === 'services') d.items = [{ icon: 'sparkles', title: 'Ваша главная услуга', text: 'Коротко: что получает клиент', price: '' }];
    return { id: uid(type), type, w: CATALOG[type][4], data: d };
  }
  const template = () => ['hero', 'about', 'services', 'kpis', 'heatmap', 'chart', 'team', 'contacts', 'socials', 'access'].map(newBlock);

  // ---------- палитра ----------
  function renderPalette() {
    const groups = {};
    Object.entries(CATALOG).forEach(([type, c]) => { (groups[c[3]] = groups[c[3]] || []).push([type, c]); });
    $('#cbPalette').innerHTML = Object.entries(groups).map(([g, list]) => `
      <section><h3 class="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">${esc(g)}</h3>
        <div class="cb-pal grid grid-cols-1 gap-2">${list.map(([type, c]) => {
          const used = ONE.has(type) && S.model && S.model.blocks.some((b) => b.type === type);
          return `<button type="button" class="pal-tile group flex items-center gap-3 p-3 rounded-2xl text-left border transition-all ${used ? 'opacity-45 border-gray-200 dark:border-white/[0.06]' : 'border-gray-200 dark:border-white/[0.06] hover:border-blue-400 dark:hover:border-blue-500/60 hover:bg-blue-50/50 dark:hover:bg-blue-500/[0.06] hover:-translate-y-px'}" data-type="${type}" ${used ? 'data-used="1"' : ''}>
            <span class="w-10 h-10 rounded-xl flex items-center justify-center flex-none transition-transform group-hover:scale-105 ${type === 'boardlink' ? 'bg-amber-500/10 text-amber-500' : 'bg-gradient-to-br from-blue-500/15 to-indigo-500/15 text-blue-600 dark:text-blue-400'}"><i data-lucide="${c[0]}" class="w-[18px] h-[18px]"></i></span>
            <span class="min-w-0 flex-1"><b class="block text-sm">${esc(c[1])}</b><span class="block text-[11px] text-gray-500 dark:text-gray-400 truncate">${used ? 'Уже на странице' : esc(c[2])}</span></span>
            <i data-lucide="${used ? 'check' : 'plus'}" class="w-4 h-4 text-gray-300 dark:text-gray-600 group-hover:text-blue-500"></i>
          </button>`;
        }).join('')}</div></section>`).join('');
    icons($('#cbPalette'));
    if (window.Sortable) $$('.cb-pal').forEach((el) => new Sortable(el, { group: { name: 'cp', pull: 'clone', put: false }, sort: false, animation: 150, filter: '[data-used]', preventOnFilter: false }));
  }

  function addBlock(type, index) {
    if (ONE.has(type) && S.model.blocks.some((b) => b.type === type)) { toast('Этот блок уже есть на странице'); return Promise.resolve(false); }
    const go = () => {
      const b = newBlock(type);
      const min = S.model.blocks[0] && S.model.blocks[0].type === 'hero' ? 1 : 0;
      if (type === 'hero') S.model.blocks.unshift(b);
      else if (index == null || index > S.model.blocks.length) S.model.blocks.push(b);
      else S.model.blocks.splice(Math.max(min, index), 0, b);
      S.newId = b.id;
      changed();
      renderCanvas();
      renderPalette();
      select(b.id, true);
      return true;
    };
    if (type === 'boardlink') return confirmBoardLink().then((ok) => (ok ? go() : (renderCanvas(), false)));
    return Promise.resolve(go());
  }

  function confirmBoardLink() {
    return new Promise((resolve) => {
      const m = $('#cbWarnModal');
      m.classList.remove('hidden');
      icons(m);
      const done = (v) => { m.classList.add('hidden'); m.onclick = null; resolve(v); };
      m.onclick = (e) => { const b = e.target.closest('[data-warn]'); if (b) done(b.dataset.warn === 'yes'); else if (e.target === m) done(false); };
    });
  }

  // ---------- холст ----------
  function cellHtml(b, i, n) {
    const c = CATALOG[b.type];
    const first = b.type === 'hero' ? 0 : (S.model.blocks[0] && S.model.blocks[0].type === 'hero' ? 1 : 0);
    const btn = (act, icon, title, extra = '') => `<button type="button" data-act="${act}" title="${title}" aria-label="${title}" ${extra}><i data-lucide="${icon}" class="w-4 h-4"></i></button>`;
    const tools = `<div class="cb-tools">
      <button type="button" class="cb-handle" title="Перетащить" aria-label="Перетащить"><i data-lucide="grip-vertical" class="w-4 h-4"></i></button>
      ${b.type === 'hero' ? '' : btn('up', 'arrow-up', 'Выше', i <= first ? 'disabled' : '') + btn('down', 'arrow-down', 'Ниже', i >= n - 1 ? 'disabled' : '')}
      <i class="sep"></i>
      ${b.type === 'hero' ? '' : btn('width', b.w === 'half' ? 'maximize-2' : 'columns-2', b.w === 'half' ? 'На всю ширину' : 'Половина ширины')}
      ${NO_HL.has(b.type) ? '' : btn('hl', 'sparkle', b.data.hl ? 'Убрать выделение' : 'Выделить цветом', b.data.hl ? 'class="on"' : '')}
      ${ONE.has(b.type) ? '' : btn('dup', 'copy-plus', 'Дублировать')}
      ${btn('del', 'trash-2', 'Удалить блок', 'class="danger"')}
    </div>`;
    return `<div class="cb-cell ${C.cellClass(b)} ${S.selId === b.id ? 'sel' : ''} ${S.newId === b.id ? 'cb-new' : ''}" data-id="${esc(b.id)}"><span class="cb-tag">${esc(c[1])}</span>${tools}<div class="cb-body">${C.blockHtml(b, S.model, 'edit')}</div></div>`;
  }

  let sortable = null;
  function renderCanvas() {
    C.injectCss();
    const m = S.model;
    const blocks = m.blocks;
    const inner = blocks.length ? blocks.map((b, i) => cellHtml(b, i, blocks.length)).join('')
      : '<div class="cp-full"><div class="cp-empty" style="padding:56px;justify-content:center">Перетащите сюда блоки из списка слева</div></div>';
    $('#cbCanvas').innerHTML = `<div class="cp" ${C.rootAttrs(m)}>${C.FX}<div class="cp-wrap"><div class="cp-grid" id="cbGrid">${inner}</div></div></div>`;
    S.newId = null;
    icons($('#cbCanvas'));
    if (sortable) sortable.destroy();
    if (!window.Sortable) return;
    sortable = new Sortable($('#cbGrid'), {
      group: { name: 'cp', put: true }, animation: 200, easing: 'cubic-bezier(.2,.7,.2,1)', ghostClass: 'cb-ghost', draggable: '.cb-cell, .pal-tile',
      filter: '.cb-tools button:not(.cb-handle), input, textarea', preventOnFilter: false,
      onAdd(evt) {
        const type = evt.item.dataset.type;
        const idx = $$('#cbGrid > .cb-cell, #cbGrid > .pal-tile').indexOf(evt.item);
        evt.item.remove();
        if (type) addBlock(type, idx); else renderCanvas();
      },
      onEnd(evt) {
        if (evt.from !== evt.to || evt.oldIndex === evt.newIndex) return;
        const order = $$('#cbGrid > .cb-cell').map((el) => el.dataset.id);
        const byId = new Map(S.model.blocks.map((b) => [b.id, b]));
        const next = order.map((id) => byId.get(id)).filter(Boolean);
        const hero = next.findIndex((b) => b.type === 'hero');
        if (hero > 0) { const [h] = next.splice(hero, 1); next.unshift(h); toast('Шапка всегда наверху'); }
        S.model.blocks = next;
        changed();
        renderCanvas();
      },
    });
  }

  function applyRoot() {
    const root = $('#cbCanvas .cp');
    if (!root) return renderCanvas();
    const tmp = document.createElement('div');
    tmp.innerHTML = `<div ${C.rootAttrs(S.model)}></div>`;
    [...tmp.firstChild.attributes].forEach((a) => root.setAttribute(a.name, a.value));
  }

  function refreshBlock(id) {
    const b = findBlock(id);
    const cell = $(`#cbGrid > .cb-cell[data-id="${CSS.escape(id)}"]`);
    if (!b || !cell) return renderCanvas();
    cell.querySelector('.cb-body').innerHTML = C.blockHtml(b, S.model, 'edit');
    icons(cell);
  }
  let refreshT = null;
  const refreshSoon = (id) => { clearTimeout(refreshT); refreshT = setTimeout(() => refreshBlock(id), 120); };

  function select(id, openTab) {
    S.selId = id;
    $$('#cbGrid > .cb-cell').forEach((el) => el.classList.toggle('sel', el.dataset.id === id));
    renderEditor();
    if (openTab) tab('edit');
  }

  function moveBlock(id, dir) {
    const list = S.model.blocks;
    const i = list.findIndex((b) => b.id === id);
    const j = i + dir;
    const min = list[0] && list[0].type === 'hero' ? 1 : 0;
    if (i < 0 || j < min || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    changed();
    renderCanvas();
    const el = $(`#cbGrid > .cb-cell[data-id="${CSS.escape(id)}"]`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  function duplicate(id) {
    const i = S.model.blocks.findIndex((b) => b.id === id);
    if (i < 0) return;
    const copy = JSON.parse(JSON.stringify(S.model.blocks[i]));
    copy.id = uid(copy.type);
    S.model.blocks.splice(i + 1, 0, copy);
    S.newId = copy.id;
    changed();
    renderCanvas();
    select(copy.id, true);
    toast('Блок скопирован');
  }
  function removeBlock(id) {
    const cell = $(`#cbGrid > .cb-cell[data-id="${CSS.escape(id)}"]`);
    const run = () => {
      S.model.blocks = S.model.blocks.filter((b) => b.id !== id);
      if (S.selId === id) S.selId = null;
      changed();
      renderCanvas(); renderPalette(); renderEditor();
      toast('Блок удалён — Ctrl+Z вернёт');
    };
    if (cell && cell.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cell.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }], { duration: 180, easing: 'ease-in' }).onfinish = run;
    } else run();
  }

  // ---------- дизайн страницы ----------
  const THEME_SWATCH = {
    modern: { bg: '#07090f', card: '#141a24', line: 'rgba(255,255,255,.08)', glow: true },
    classic: { bg: '#f4f5f7', card: '#ffffff', line: '#e2e5ea' },
    glass: { bg: 'glass', card: 'rgba(255,255,255,.16)', line: 'rgba(255,255,255,.25)' },
    minimal: { bg: '#ffffff', card: '#ffffff', line: '#e8e8ec' },
  };
  function swatch(theme) {
    const sw = THEME_SWATCH[theme];
    const [a, b] = C.accentPair(S.model.accent);
    const bg = sw.bg === 'glass' ? `linear-gradient(140deg,${a},#0b1020 60%,${b})` : sw.bg;
    const glow = sw.glow ? `<span style="position:absolute;left:-10%;top:-40%;width:70%;height:120%;background:radial-gradient(closest-side,${a}66,transparent)"></span>` : '';
    return `<div class="cb-swatch" style="background:${bg}">${glow}
      <span style="position:absolute;left:8px;right:8px;top:8px;height:18px;border-radius:6px;background:${sw.card};border:1px solid ${sw.line};${sw.bg === 'glass' ? 'backdrop-filter:blur(4px);' : ''}"><i style="position:absolute;left:6px;top:6px;width:24px;height:5px;border-radius:3px;background:linear-gradient(90deg,${a},${b})"></i></span>
      <span style="position:absolute;left:8px;width:calc(50% - 11px);bottom:8px;height:26px;border-radius:6px;background:${sw.card};border:1px solid ${sw.line}"></span>
      <span style="position:absolute;right:8px;width:calc(50% - 11px);bottom:8px;height:26px;border-radius:6px;background:${sw.card};border:1px solid ${sw.line}"></span></div>`;
  }
  const FX_ICON = { glow: 'sun', mesh: 'waves', grid: 'grip', plain: 'square' };
  const CARD_ICON = { solid: 'square', glass: 'droplet', outline: 'square-dashed', elevated: 'layers' };
  function renderDesign() {
    const m = S.model;
    const st = C.styleOf(m);
    const seg = (key, opts, cols) => `<div class="cb-seg" style="grid-template-columns:repeat(${cols || opts.length},minmax(0,1fr))">${opts.map(([v, l]) => `<button type="button" data-style="${key}" data-v="${v}" class="${st[key] === v ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
    const tiles = (key, opts, iconMap) => `<div class="grid grid-cols-2 gap-2">${opts.map(([v, l]) => `<button type="button" class="cb-opt ${st[key] === v ? 'on' : ''}" data-style="${key}" data-v="${v}"><span class="flex items-center gap-2 p-1.5"><span class="w-8 h-8 rounded-lg flex items-center justify-center bg-blue-500/10 text-blue-600 dark:text-blue-400"><i data-lucide="${iconMap[v]}" class="w-4 h-4"></i></span><b class="text-xs">${esc(l)}</b></span></button>`).join('')}</div>`;
    const customHex = /^#/.test(m.accent) ? m.accent : '#3b82f6';
    $('#cbDesign').innerHTML = `<div class="space-y-6 cb-panel-in">
      <section><h3 class="cb-label">Тема</h3><div class="grid grid-cols-2 gap-2">${Object.entries(C.THEMES).map(([k, [name, hint]]) => `
        <button type="button" class="cb-opt ${m.theme === k ? 'on' : ''}" data-theme-pick="${k}">${swatch(k)}<b class="block mt-2 px-1 text-xs">${esc(name)}</b><span class="block px-1 pb-1 text-[10.5px] leading-tight text-gray-500">${esc(hint)}</span></button>`).join('')}</div></section>
      <section><h3 class="cb-label">Цвет акцента</h3><div class="flex flex-wrap items-center gap-2">${Object.entries(C.ACCENTS).map(([k, [a, b]]) => `<button type="button" data-accent="${k}" aria-label="${k}" class="w-9 h-9 rounded-full transition-transform hover:scale-110 ${m.accent === k ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#0b0e14] ring-blue-500 scale-105' : ''}" style="background:linear-gradient(135deg,${a},${b})"></button>`).join('')}
        <label class="relative w-9 h-9 rounded-full cursor-pointer transition-transform hover:scale-110 ${/^#/.test(m.accent) ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#0b0e14] ring-blue-500' : ''}" title="Свой цвет" style="background:${/^#/.test(m.accent) ? m.accent : 'conic-gradient(#f43f5e,#f59e0b,#10b981,#3b82f6,#8b5cf6,#f43f5e)'}"><input type="color" id="cbAccentCustom" value="${esc(customHex)}" class="absolute inset-0 opacity-0 cursor-pointer" aria-label="Свой цвет акцента"></label></div></section>
      <section><h3 class="cb-label">Фон страницы</h3>${tiles('bg', C.STYLE_OPTS.bg, FX_ICON)}</section>
      <section><h3 class="cb-label">Карточки</h3>${tiles('cards', C.STYLE_OPTS.cards, CARD_ICON)}</section>
      <section><h3 class="cb-label">Скругление углов</h3>${seg('radius', C.STYLE_OPTS.radius)}</section>
      <section><h3 class="cb-label">Шрифт заголовков</h3><div class="cb-seg" style="grid-template-columns:1fr 1fr">${C.STYLE_OPTS.font.map(([v, l]) => `<button type="button" data-style="font" data-v="${v}" class="${st.font === v ? 'on' : ''}" style="height:44px;${v === 'serif' ? "font-family:Georgia,serif" : ''}"><span style="font-size:16px">Аа</span> ${esc(l)}</button>`).join('')}</div></section>
      <section><h3 class="cb-label">Анимации на странице</h3>${seg('motion', C.STYLE_OPTS.motion)}<p class="mt-2 text-[11px] text-gray-500">Плавное появление блоков, счёт чисел, живой фон. Посетителям, у которых в системе отключена анимация, не показываются.</p></section>
    </div>`;
    icons($('#cbDesign'));
  }

  function bindDesign() {
    const box = $('#cbDesign');
    box.addEventListener('click', (e) => {
      const th = e.target.closest('[data-theme-pick]');
      if (th) { S.model.theme = th.dataset.themePick; afterDesign(); return; }
      const ac = e.target.closest('[data-accent]');
      if (ac) { S.model.accent = ac.dataset.accent; afterDesign(); return; }
      const st = e.target.closest('[data-style]');
      if (st) { S.model.style = { ...C.styleOf(S.model), [st.dataset.style]: st.dataset.v }; afterDesign(); }
    });
    box.addEventListener('input', (e) => {
      if (e.target.id !== 'cbAccentCustom') return;
      S.model.accent = e.target.value.toLowerCase();
      applyRoot();
      changed(true);
    });
    box.addEventListener('change', (e) => { if (e.target.id === 'cbAccentCustom') renderDesign(); });
  }
  function afterDesign() {
    changed();
    applyRoot();
    renderDesign();
  }

  // ---------- выпадающие списки (свои: системный выглядит чужеродно в тёмной теме) ----------
  function ddHtml(kind, value, attrs) {
    if (kind === 'social') {
      const s = C.SOCIAL[value] || C.SOCIAL.website;
      return `<div class="cb-dd" ${attrs}><button type="button" class="cb-input cb-dd-btn" data-dd="social" aria-haspopup="listbox"><i data-lucide="${s[0]}" class="w-4 h-4 text-blue-500"></i><span class="flex-1 truncate">${esc(s[1])}</span><i data-lucide="chevrons-up-down" class="w-3.5 h-3.5 text-gray-400"></i></button></div>`;
    }
    return `<div class="cb-dd" ${attrs}><button type="button" class="cb-input cb-dd-btn !w-11 !px-0 justify-center" data-dd="icon" aria-haspopup="listbox" title="Значок"><i data-lucide="${esc(value || 'sparkles')}" class="w-4 h-4 text-blue-500"></i></button></div>`;
  }
  function closeDd() { $$('.cb-dd-pop').forEach((p) => p.remove()); }
  function openDd(btn) {
    const open = btn.parentNode.querySelector('.cb-dd-pop');
    closeDd();
    if (open) return;
    const kind = btn.dataset.dd;
    const row = btn.closest('[data-item]');
    const b = findBlock(S.selId);
    const it = b && b.data.items && b.data.items[Number(row.dataset.item)];
    if (!it) return;
    const pop = document.createElement('div');
    pop.className = `cb-dd-pop ${kind === 'icon' ? 'icons' : ''}`;
    pop.setAttribute('role', 'listbox');
    pop.innerHTML = kind === 'social'
      ? Object.entries(C.SOCIAL).map(([k, [ic, l]]) => `<button type="button" role="option" data-pick="${k}" class="${it.kind === k ? 'on' : ''}"><i data-lucide="${ic}" class="w-4 h-4"></i>${esc(l)}</button>`).join('')
      : C.SERVICE_ICONS.map((ic) => `<button type="button" role="option" data-pick="${ic}" class="${it.icon === ic ? 'on' : ''}" title="${ic}"><i data-lucide="${ic}" class="w-[18px] h-[18px]"></i></button>`).join('');
    btn.parentNode.appendChild(pop);
    icons(pop);
    pop.addEventListener('click', (e) => {
      const p = e.target.closest('[data-pick]');
      if (!p) return;
      if (kind === 'social') it.kind = p.dataset.pick; else it.icon = p.dataset.pick;
      closeDd();
      changed();
      renderEditor();
      refreshBlock(b.id);
    });
  }

  // ---------- настройки блока ----------
  const addBtn = (label) => `<button type="button" data-item-add class="mt-3 w-full py-2.5 rounded-xl border border-dashed border-gray-300 dark:border-white/15 text-sm font-semibold text-gray-500 hover:text-blue-600 hover:border-blue-400 hover:bg-blue-500/[0.04] transition-colors">+ ${esc(label)}</button>`;
  function fieldHtml(b, f) {
    const v = b.data[f.k];
    const id = `f_${f.k}`;
    if (f.kind === 'text') return `<div class="cb-field"><label for="${id}">${esc(f.label)}</label><input id="${id}" class="cb-input" data-k="${f.k}" maxlength="${f.max}" placeholder="${esc(f.ph || '')}" value="${esc(v || '')}"></div>`;
    if (f.kind === 'area') return `<div class="cb-field"><label for="${id}">${esc(f.label)}</label><textarea id="${id}" class="cb-input" data-k="${f.k}" maxlength="${f.max}" placeholder="${esc(f.ph || '')}">${esc(v || '')}</textarea></div>`;
    if (f.kind === 'seg') return `<div class="cb-field"><label>${esc(f.label)}</label><div class="cb-seg" style="grid-template-columns:repeat(${f.opts.length},minmax(0,1fr))">${f.opts.map(([val, l]) => `<button type="button" data-seg="${f.k}" data-v="${val}" class="${String(v || f.opts[0][0]) === val ? 'on' : ''}">${esc(l)}</button>`).join('')}</div></div>`;
    if (f.kind === 'check') return `<label class="flex items-center gap-2.5 text-sm cursor-pointer"><input type="checkbox" class="w-4 h-4 accent-blue-600" data-k="${f.k}" data-check ${v ? 'checked' : ''}>${esc(f.label)}</label>`;
    if (f.kind === 'layout') {
      const cur = v || 'split';
      const mini = { split: '<span style="position:absolute;inset:6px 6px 50%;border-radius:4px;background:currentColor;opacity:.25"></span><span style="position:absolute;left:10px;top:42%;width:16px;height:16px;border-radius:5px;background:currentColor"></span><span style="position:absolute;left:30px;top:56%;width:40%;height:4px;border-radius:2px;background:currentColor;opacity:.6"></span>',
        center: '<span style="position:absolute;inset:6px 6px 50%;border-radius:4px;background:currentColor;opacity:.25"></span><span style="position:absolute;left:calc(50% - 8px);top:40%;width:16px;height:16px;border-radius:5px;background:currentColor"></span><span style="position:absolute;left:25%;right:25%;top:72%;height:4px;border-radius:2px;background:currentColor;opacity:.6"></span>',
        overlay: '<span style="position:absolute;inset:6px;border-radius:4px;background:currentColor;opacity:.35"></span><span style="position:absolute;left:12px;bottom:16px;width:45%;height:5px;border-radius:2px;background:#fff"></span><span style="position:absolute;left:12px;bottom:10px;width:30%;height:3px;border-radius:2px;background:#fff;opacity:.7"></span>' };
      return `<div class="cb-field"><label>${esc(f.label)}</label><div class="grid grid-cols-3 gap-2">${HERO_LAYOUTS.map(([k, l, h]) => `<button type="button" class="cb-opt !p-1.5 ${cur === k ? 'on' : ''}" data-layout="${k}" title="${esc(h)}"><span class="block relative h-12 rounded-lg text-blue-500 bg-blue-500/[0.06]">${mini[k]}</span><b class="block mt-1.5 text-[11px] text-center">${esc(l)}</b></button>`).join('')}</div></div>`;
    }
    if (f.kind === 'image') {
      const u = C.url(v);
      return `<div class="cb-field"><label>${esc(f.label)} <span class="font-normal text-gray-400">· ${esc(f.hint)}</span></label>
        <div class="flex gap-2 items-center">
          <label class="relative w-14 h-14 rounded-xl overflow-hidden flex-none flex items-center justify-center bg-gray-50 dark:bg-white/[0.04] border border-dashed border-gray-300 dark:border-white/15 cursor-pointer hover:border-blue-400 text-gray-400 transition-colors" title="Загрузить файл">
            ${u ? `<img src="${esc(u)}" alt="" class="w-full h-full object-cover" referrerpolicy="no-referrer">` : '<i data-lucide="upload" class="w-4 h-4"></i>'}
            <input type="file" accept="image/*" class="hidden" data-upload="${f.k}">
          </label>
          <input class="cb-input" data-k="${f.k}" data-url placeholder="https://… или загрузите" value="${esc(v || '')}">
          ${u ? `<button type="button" class="w-9 h-9 rounded-lg flex-none flex items-center justify-center text-gray-400 hover:text-rose-500 hover:bg-rose-500/10" data-clear="${f.k}" aria-label="Убрать"><i data-lucide="x" class="w-4 h-4"></i></button>` : ''}
        </div></div>`;
    }
    if (f.kind === 'kpis') {
      const on = new Set(v || []);
      return `<div class="cb-field"><label>${esc(f.label)}</label><div class="grid grid-cols-1 gap-1.5">${Object.entries(C.KPI).map(([k, [ic, l]]) => `
        <label class="flex items-center gap-2.5 p-2.5 rounded-xl border cursor-pointer text-sm transition-colors ${on.has(k) ? 'border-blue-400/60 bg-blue-500/[0.06]' : 'border-gray-200 dark:border-white/[0.06] hover:bg-gray-50 dark:hover:bg-white/[0.03]'}"><input type="checkbox" class="w-4 h-4 accent-blue-600" data-kpi="${k}" ${on.has(k) ? 'checked' : ''}><i data-lucide="${ic}" class="w-4 h-4 text-blue-500"></i>${esc(l)}</label>`).join('')}</div></div>`;
    }
    const items = Array.isArray(v) ? v : [];
    const head = (i, label) => `<div class="flex items-center justify-between"><b class="text-xs text-gray-500">${esc(label)} ${i + 1}</b><span class="flex items-center gap-1">
      <button type="button" data-item-move="${i}:-1" class="w-6 h-6 rounded-md flex items-center justify-center text-gray-400 hover:text-blue-500 disabled:opacity-30" ${i === 0 ? 'disabled' : ''} aria-label="Выше"><i data-lucide="chevron-up" class="w-3.5 h-3.5"></i></button>
      <button type="button" data-item-move="${i}:1" class="w-6 h-6 rounded-md flex items-center justify-center text-gray-400 hover:text-blue-500 disabled:opacity-30" ${i === items.length - 1 ? 'disabled' : ''} aria-label="Ниже"><i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>
      <button type="button" data-item-del="${i}" class="ml-1 text-[11px] font-semibold text-gray-400 hover:text-rose-500">Удалить</button></span></div>`;
    if (f.kind === 'portfolio') {
      return `<div class="cb-field"><label>${esc(f.label)} · ${items.length} из 12</label><div class="space-y-3">${items.map((it, i) => `
        <div class="p-3 rounded-2xl border border-gray-200 dark:border-white/[0.06] space-y-2 bg-gray-50/50 dark:bg-white/[0.02]" data-item="${i}">
          ${head(i, 'Работа')}
          <input class="cb-input" data-ik="title" maxlength="80" placeholder="Название проекта" value="${esc(it.title || '')}">
          <textarea class="cb-input" style="min-height:64px" data-ik="text" maxlength="300" placeholder="Коротко: задача и результат">${esc(it.text || '')}</textarea>
          <div class="flex gap-2 items-center"><label class="w-10 h-10 rounded-lg overflow-hidden flex-none flex items-center justify-center bg-white dark:bg-white/[0.04] border border-dashed border-gray-300 dark:border-white/15 cursor-pointer text-gray-400" title="Загрузить картинку">${C.url(it.image) ? `<img src="${esc(it.image)}" class="w-full h-full object-cover" alt="" referrerpolicy="no-referrer">` : '<i data-lucide="image-plus" class="w-4 h-4"></i>'}<input type="file" accept="image/*" class="hidden" data-item-upload="${i}"></label><input class="cb-input" data-ik="image" placeholder="Картинка https://…" value="${esc(it.image || '')}"></div>
          <input class="cb-input" data-ik="url" placeholder="Ссылка на работу https://…" value="${esc(it.url || '')}">
        </div>`).join('')}</div>${items.length < 12 ? addBtn('Добавить работу') : ''}</div>`;
    }
    if (f.kind === 'services') {
      return `<div class="cb-field"><label>${esc(f.label)} · ${items.length} из 12</label><div class="space-y-3">${items.map((it, i) => `
        <div class="p-3 rounded-2xl border border-gray-200 dark:border-white/[0.06] space-y-2 bg-gray-50/50 dark:bg-white/[0.02]" data-item="${i}">
          ${head(i, 'Услуга')}
          <div class="flex gap-2">${ddHtml('icon', it.icon)}<input class="cb-input" data-ik="title" maxlength="80" placeholder="Название услуги" value="${esc(it.title || '')}"></div>
          <textarea class="cb-input" style="min-height:60px" data-ik="text" maxlength="300" placeholder="Что получает клиент">${esc(it.text || '')}</textarea>
          <input class="cb-input" data-ik="price" maxlength="40" placeholder="Цена (необязательно): от $500" value="${esc(it.price || '')}">
        </div>`).join('')}</div>${items.length < 12 ? addBtn('Добавить услугу') : ''}</div>`;
    }
    if (f.kind === 'socials') {
      return `<div class="cb-field"><label>${esc(f.label)}</label><div class="space-y-2">${items.map((it, i) => `
        <div class="flex gap-2 items-center" data-item="${i}">
          <div style="width:44%">${ddHtml('social', it.kind)}</div>
          <input class="cb-input" data-ik="url" placeholder="https://…" value="${esc(it.url || '')}">
          <button type="button" data-item-del="${i}" class="w-9 h-9 rounded-lg flex-none flex items-center justify-center text-gray-400 hover:text-rose-500 hover:bg-rose-500/10" aria-label="Удалить"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>`).join('')}</div>${items.length < 12 ? addBtn('Добавить ссылку') : ''}</div>`;
    }
    return '';
  }

  function renderEditor() {
    const box = $('#cbEditor');
    const b = S.selId && findBlock(S.selId);
    if (!b) {
      box.innerHTML = `<div class="text-center py-12 px-4 cb-panel-in"><span class="mx-auto w-12 h-12 rounded-2xl bg-gray-100 dark:bg-white/5 text-gray-400 flex items-center justify-center"><i data-lucide="mouse-pointer-click" class="w-5 h-5"></i></span><p class="mt-3 text-sm text-gray-500">Нажмите на блок на странице, чтобы заполнить его.</p></div>`;
      icons(box);
      return;
    }
    const c = CATALOG[b.type];
    const widthCtl = b.type === 'hero' ? '' : `<div class="cb-field"><label>Ширина</label><div class="cb-seg" style="grid-template-columns:1fr 1fr">${[['full', 'На всю ширину'], ['half', 'Половина']].map(([w, l]) => `<button type="button" data-w="${w}" class="${b.w === w ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    const hlCtl = NO_HL.has(b.type) ? '' : `<label class="flex items-center justify-between gap-3 p-3 rounded-xl border border-gray-200 dark:border-white/[0.06] cursor-pointer"><span><b class="block text-sm">Выделить цветом</b><span class="block text-[11px] text-gray-500">Акцентный градиент — для главного блока</span></span><input type="checkbox" class="w-5 h-5 accent-blue-600" data-k="hl" data-check ${b.data.hl ? 'checked' : ''}></label>`;
    const auto = ['kpis', 'chart', 'heatmap', 'team'].includes(b.type)
      ? '<p class="text-xs text-gray-500 dark:text-gray-400 p-3 rounded-xl bg-blue-500/[0.06] border border-blue-500/15 flex gap-2"><i data-lucide="sparkles" class="w-4 h-4 text-blue-500 flex-none"></i>Данные считаются автоматически по проекту — только числа, без названий задач и колонок.</p>' : '';
    const warn = b.type === 'boardlink'
      ? '<p class="text-xs text-amber-700 dark:text-amber-300 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">Любой посетитель страницы сможет войти в проект зрителем и увидеть задачи. Не распространяйте такую страницу широко.</p>' : '';
    box.innerHTML = `<div class="cb-panel-in"><div class="flex items-center gap-3 mb-5"><span class="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500/15 to-indigo-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center"><i data-lucide="${c[0]}" class="w-[18px] h-[18px]"></i></span><div class="min-w-0"><b class="block">${esc(c[1])}</b><span class="block text-xs text-gray-500">${esc(c[2])}</span></div></div>
      <div class="space-y-4" data-form>${auto}${warn}${FIELDS[b.type].map((f) => fieldHtml(b, f)).join('')}${widthCtl}${hlCtl}</div>
      <div class="mt-6 grid ${ONE.has(b.type) ? 'grid-cols-1' : 'grid-cols-2'} gap-2">
        ${ONE.has(b.type) ? '' : '<button type="button" data-dup-block class="py-2.5 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-white/5 hover:bg-gray-200 dark:hover:bg-white/10">Дублировать</button>'}
        <button type="button" data-del-block class="py-2.5 rounded-xl text-sm font-semibold text-rose-500 bg-rose-500/[0.06] hover:bg-rose-500/10">Удалить блок</button></div></div>`;
    icons(box);
  }

  const listKey = (b) => (FIELDS[b.type].find((f) => ['portfolio', 'socials', 'services'].includes(f.kind)) || {}).k;

  async function upload(file) {
    if (!file || !/^image\//.test(file.type)) { toast('Выберите картинку'); return null; }
    toast('Загружаем…');
    try {
      const up = await BlockoBilling.uploadImage(file, { kind: 'cover', boardId });
      const u = C.url(up && up.url);
      if (!u) throw new Error('bad url');
      return u;
    } catch (e) {
      if (!e || !e.handled) toast((e && e.message && e.message.length < 100) ? e.message : 'Не удалось загрузить картинку');
      return null;
    }
  }

  function bindEditor() {
    const box = $('#cbEditor');
    box.addEventListener('input', (e) => {
      const b = findBlock(S.selId);
      if (!b) return;
      const t = e.target;
      if (t.dataset.k && !t.dataset.check) { b.data[t.dataset.k] = t.value; changed(true); refreshSoon(b.id); }
      if (t.dataset.ik) {
        const i = Number(t.closest('[data-item]').dataset.item);
        b.data[listKey(b)][i][t.dataset.ik] = t.value;
        changed(true); refreshSoon(b.id);
      }
    });
    box.addEventListener('change', async (e) => {
      const b = findBlock(S.selId);
      if (!b) return;
      const t = e.target;
      if (t.dataset.check) { b.data[t.dataset.k] = t.checked; changed(); t.dataset.k === 'hl' ? renderCanvas() : refreshBlock(b.id); }
      if (t.dataset.kpi) { b.data.items = $$('[data-kpi]', box).filter((x) => x.checked).map((x) => x.dataset.kpi); changed(); refreshBlock(b.id); renderEditor(); }
      if (t.dataset.url !== undefined && t.value && !C.url(t.value)) toast('Нужна ссылка, которая начинается с https://');
      if (t.dataset.url !== undefined) renderEditor();
      if (t.dataset.upload && t.files[0]) { const u = await upload(t.files[0]); if (u) { b.data[t.dataset.upload] = u; changed(); refreshBlock(b.id); renderEditor(); } }
      if (t.dataset.itemUpload && t.files[0]) { const u = await upload(t.files[0]); if (u) { b.data[listKey(b)][Number(t.dataset.itemUpload)].image = u; changed(); refreshBlock(b.id); renderEditor(); } }
    });
    box.addEventListener('click', (e) => {
      const b = findBlock(S.selId);
      if (!b) return;
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.dd) { openDd(t); return; }
      if (t.dataset.w) { b.w = t.dataset.w; changed(); renderCanvas(); renderEditor(); }
      if (t.dataset.seg) { b.data[t.dataset.seg] = t.dataset.v; changed(); refreshBlock(b.id); renderEditor(); }
      if (t.dataset.layout) { b.data.layout = t.dataset.layout; changed(); refreshBlock(b.id); renderEditor(); }
      if (t.dataset.clear) { b.data[t.dataset.clear] = ''; changed(); refreshBlock(b.id); renderEditor(); }
      if (t.hasAttribute('data-item-add')) {
        const k = listKey(b);
        b.data[k] = b.data[k] || [];
        b.data[k].push(b.type === 'socials' ? { kind: 'instagram', url: '' } : b.type === 'services' ? { icon: 'sparkles', title: '', text: '', price: '' } : { title: '', text: '', image: '', url: '' });
        changed(); renderEditor(); refreshBlock(b.id);
        const rows = $$('[data-item]', box); const last = rows[rows.length - 1]; if (last) { const inp = last.querySelector('input[data-ik]:not([data-ik=kind])'); if (inp) inp.focus(); }
      }
      if (t.dataset.itemDel) { b.data[listKey(b)].splice(Number(t.dataset.itemDel), 1); changed(); renderEditor(); refreshBlock(b.id); }
      if (t.dataset.itemMove) {
        const [i, d] = t.dataset.itemMove.split(':').map(Number);
        const arr = b.data[listKey(b)];
        if (arr[i + d]) { [arr[i], arr[i + d]] = [arr[i + d], arr[i]]; changed(); renderEditor(); refreshBlock(b.id); }
      }
      if (t.hasAttribute('data-del-block')) removeBlock(b.id);
      if (t.hasAttribute('data-dup-block')) duplicate(b.id);
    });
  }

  // ---------- вкладки и устройство ----------
  function tab(name) {
    $$('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    $$('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
    closeDd();
  }
  function device(name) {
    S.device = name;
    $('#cbFrame').dataset.device = name;
    $$('[data-device]').forEach((b) => {
      if (b.id === 'cbFrame') return;
      const on = b.dataset.device === name;
      b.className = `w-9 h-8 rounded-lg flex items-center justify-center transition-colors ${on ? 'bg-white dark:bg-white/10 shadow-sm text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'}`;
    });
  }

  // ---------- сохранение и публикация ----------
  async function save(quiet) {
    if (S.saving) return false;
    S.saving = true;
    const btn = $('#cbSave');
    btn.disabled = true;
    try {
      const res = await BlockoAPI.call('saveCompanyProfile', { boardId, profile: { theme: S.model.theme, accent: S.model.accent, style: C.styleOf(S.model), blocks: S.model.blocks } });
      const selIdx = S.model.blocks.findIndex((b) => b.id === S.selId);
      S.model.blocks = res.blocks || S.model.blocks;
      if (res.style) S.model.style = res.style;
      if (res.accent) S.model.accent = res.accent;
      if (selIdx >= 0 && S.model.blocks[selIdx]) S.selId = S.model.blocks[selIdx].id;
      S.model.saved = true;
      S.dirty = false;
      paintSave();
      record();
      renderCanvas(); renderPalette(); renderEditor();
      if (!quiet) toast(S.isPublic ? 'Сохранено — публичная страница обновлена' : 'Сохранено');
      return true;
    } catch (e) {
      toast(errText(e, 'Не сохранилось. Попробуйте ещё раз.'));
      return false;
    } finally { S.saving = false; btn.disabled = false; }
  }

  function renderPublishState() {
    $('#cbStatus').textContent = S.isPublic ? 'Опубликован' : 'Черновик';
    $('#cbStatus').className = `hidden sm:inline-flex text-[11px] font-bold px-2 py-0.5 rounded-full ${S.isPublic ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-gray-100 dark:bg-white/5 text-gray-500'}`;
    $('#cbPubDot').className = `w-2 h-2 rounded-full ${S.isPublic ? 'bg-emerald-500 shadow-[0_0_0_3px_rgba(16,185,129,.2)]' : 'bg-gray-400'}`;
    $('#cbUrl').textContent = S.isPublic && S.publicUrl ? S.publicUrl.replace(/^https:\/\//, '') : 'blocko.cloud/company.html · черновик, ссылка выключена';
    $('#cbPubToggle').checked = S.isPublic;
    $('#cbPubLinkBox').classList.toggle('hidden', !S.isPublic);
    $('#cbPubLinkBox').classList.toggle('flex', S.isPublic);
    if (S.publicUrl) { $('#cbPubLink').value = S.publicUrl; $('#cbPubOpen').href = S.publicUrl; }
  }

  async function setPublic(on) {
    const tg = $('#cbPubToggle');
    tg.disabled = true;
    try {
      if (on && (S.dirty || !S.model.saved)) { if (!(await save(true))) { tg.checked = false; return; } }
      const res = await BlockoAPI.call('setCompanyProfilePublic', { boardId, public: on });
      S.isPublic = !!res.public;
      S.publicUrl = res.url || S.publicUrl;
      renderPublishState();
      toast(S.isPublic ? 'Ссылка включена' : 'Ссылка выключена — страница скрыта');
    } catch (e) {
      tg.checked = S.isPublic;
      toast(errText(e, 'Не получилось. Попробуйте ещё раз.'));
    } finally { tg.disabled = false; }
  }

  // ---------- заявки ----------
  function renderRequests() {
    const n = S.requests.length;
    $('#cbReqCount').textContent = n;
    $('#cbReqCount').classList.toggle('hidden', !n);
    const box = $('#cbRequests');
    if (!n) {
      box.innerHTML = `<div class="text-center py-12 px-4"><span class="mx-auto w-12 h-12 rounded-2xl bg-gray-100 dark:bg-white/5 text-gray-400 flex items-center justify-center"><i data-lucide="inbox" class="w-5 h-5"></i></span>
        <p class="mt-3 text-sm font-semibold">Заявок нет</p><p class="mt-1 text-xs text-gray-500">Добавьте на страницу блок «Запрос доступа» — гости смогут попросить показать ход работы. Одобренные становятся зрителями доски.</p></div>`;
      icons(box);
      return;
    }
    box.innerHTML = `<div class="space-y-3">${S.requests.map((r) => `
      <div class="p-4 rounded-2xl border border-gray-200 dark:border-white/[0.06] bg-gray-50/60 dark:bg-white/[0.02]" data-req="${esc(r.uid)}">
        <div class="flex items-center gap-3">
          <span class="w-10 h-10 rounded-full overflow-hidden flex-none bg-blue-500/15 text-blue-600 flex items-center justify-center font-bold">${C.url(r.avatar) ? `<img src="${esc(r.avatar)}" class="w-full h-full object-cover" alt="" referrerpolicy="no-referrer">` : esc((r.name || '?')[0])}</span>
          <div class="min-w-0 flex-1"><b class="block text-sm truncate">${esc(r.name || 'Гость')}</b><span class="block text-xs text-gray-500 truncate">${esc(r.email || '')} · ${new Date(r.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
        </div>
        ${r.message ? `<p class="mt-3 text-sm text-gray-600 dark:text-gray-300 p-3 rounded-xl bg-white dark:bg-white/[0.03]">${esc(r.message)}</p>` : ''}
        <div class="mt-3 flex gap-2">
          <button type="button" data-decide="no" class="flex-1 py-2 rounded-xl text-xs font-bold bg-gray-100 dark:bg-white/5 hover:bg-gray-200 dark:hover:bg-white/10">Отклонить</button>
          <button type="button" data-decide="yes" class="flex-1 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white">Дать доступ зрителя</button>
        </div>
      </div>`).join('')}</div>`;
    icons(box);
  }

  async function decide(uidOf, approve, btn) {
    btn.disabled = true;
    try {
      await BlockoAPI.call('decideProfileAccess', { boardId, uid: uidOf, approve });
      S.requests = S.requests.filter((r) => r.uid !== uidOf);
      renderRequests();
      toast(approve ? 'Готово: человек видит доску в режиме просмотра' : 'Заявка отклонена');
    } catch (e) { btn.disabled = false; toast(errText(e, 'Не получилось')); }
  }

  // ---------- запуск ----------
  function renderAll() { renderPalette(); renderDesign(); renderCanvas(); renderEditor(); }

  function bind() {
    $$('[data-tab]').forEach((b) => { b.onclick = () => tab(b.dataset.tab); });
    $$('button[data-device]').forEach((b) => { b.onclick = () => device(b.dataset.device); });
    $('#cbUndo').onclick = () => travel(-1);
    $('#cbRedo').onclick = () => travel(1);
    $('#cbPalette').addEventListener('click', (e) => {
      const tile = e.target.closest('.pal-tile');
      if (tile) addBlock(tile.dataset.type).then((ok) => { if (ok) setTimeout(() => { const el = $(`#cbGrid > .cb-cell[data-id="${CSS.escape(S.selId)}"]`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 50); });
    });
    $('#cbCanvas').addEventListener('click', (e) => {
      const cell = e.target.closest('.cb-cell');
      if (!cell) return;
      e.preventDefault();
      const act = e.target.closest('[data-act]');
      const b = findBlock(cell.dataset.id);
      if (!b) return;
      if (act) {
        const a = act.dataset.act;
        if (a === 'del') return removeBlock(b.id);
        if (a === 'up' || a === 'down') return moveBlock(b.id, a === 'up' ? -1 : 1);
        if (a === 'dup') return duplicate(b.id);
        if (a === 'width') { b.w = b.w === 'half' ? 'full' : 'half'; changed(); renderCanvas(); if (S.selId === b.id) renderEditor(); return; }
        if (a === 'hl') { b.data.hl = !b.data.hl; changed(); renderCanvas(); if (S.selId === b.id) renderEditor(); return; }
      }
      select(b.id, true);
    });
    $('#cbSave').onclick = () => save();
    document.addEventListener('click', (e) => { if (!e.target.closest('.cb-dd')) closeDd(); });
    document.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement && document.activeElement.tagName);
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      else if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); travel(e.shiftKey ? 1 : -1); }
      else if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); travel(1); }
      else if (e.key === 'Escape') { closeDd(); $$('#cbPublishModal, #cbWarnModal').forEach((m) => m.classList.add('hidden')); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && S.selId) { e.preventDefault(); removeBlock(S.selId); }
    });
    $('#cbPublishBtn').onclick = () => { renderPublishState(); $('#cbPublishModal').classList.remove('hidden'); icons($('#cbPublishModal')); };
    $('#cbPublishModal').addEventListener('click', (e) => { if (e.target.id === 'cbPublishModal' || e.target.closest('[data-close-modal]')) $('#cbPublishModal').classList.add('hidden'); });
    $('#cbPubToggle').onchange = (e) => setPublic(e.target.checked);
    $('#cbPubCopy').onclick = () => { navigator.clipboard.writeText($('#cbPubLink').value).then(() => toast('Ссылка скопирована')); };
    $('#cbRequests').addEventListener('click', (e) => { const b = e.target.closest('[data-decide]'); if (b) decide(b.closest('[data-req]').dataset.req, b.dataset.decide === 'yes', b); });
    window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
    bindEditor();
    bindDesign();
    device('desktop');
  }

  function fail(title, text) {
    $('#cbCanvas').innerHTML = `<div class="p-16 text-center"><h2 class="text-lg font-bold">${esc(title)}</h2><p class="mt-2 text-sm text-gray-500 max-w-md mx-auto">${esc(text)}</p><a href="index.html" class="inline-block mt-5 px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold">На главную</a></div>`;
    $('#cbBoard').textContent = '';
  }

  async function load() {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(boardId) || boardId.startsWith('local_')) return fail('Нужен облачный проект', 'Профиль компании собирается из облачного проекта. Перенесите проект в облако и откройте конструктор из шестерёнки на его карточке.');
    try {
      const res = await BlockoAPI.call('getCompanyProfile', { boardId });
      const p = res.profile;
      S.model = { theme: (p && p.theme) || 'modern', accent: (p && p.accent) || 'blue', style: (p && p.style) || { ...C.DEFAULT_STYLE }, blocks: (p && p.blocks) || [], stats: res.stats, team: res.team, defaults: res.defaults || {}, joinUrl: res.joinUrl, saved: !!p };
      if (!p) S.model.blocks = template();
      S.dirty = !p;
      paintSave();
      S.isPublic = !!(p && p.public);
      S.publicUrl = res.publicUrl;
      S.requests = res.requests || [];
      $('#cbBoard').textContent = `Проект «${res.defaults.name}» · ${res.stats.total} задач, ${res.team.length} в команде`;
      record();
      renderAll(); renderRequests(); renderPublishState();
      tab(S.requests.length ? 'requests' : 'blocks');
      if (!p) toast('Мы собрали черновик — поправьте тексты и сохраните');
    } catch (e) {
      const code = e && e.code;
      if (code === 'permission-denied') fail('Только для владельца', 'Профиль компании собирает владелец проекта.');
      else if (code === 'not-found') fail('Проект не найден', 'Возможно, его удалили.');
      else fail('Не удалось загрузить', errText(e, 'Проверьте интернет и обновите страницу.'));
    }
  }

  bind();
  icons();
  firebase.auth().onAuthStateChanged((user) => {
    if (!user) { location.href = 'index.html'; return; }
    load();
  });
})();
