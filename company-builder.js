/* Конструктор профиля компании (company-builder.html?b=<boardId>).
   Слева — палитра блоков, настройки выбранного блока и заявки на доступ; справа — страница как её увидят гости.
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
    text: ['type', 'Текст', 'Любой раздел: услуги, подход, гарантии', 'Основное', 'half'],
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

  // Поля настроек блоков
  const T = (k, label, ph, max) => ({ k, kind: 'text', label, ph, max });
  const TA = (k, label, ph, max) => ({ k, kind: 'area', label, ph, max });
  const IMG = (k, label, hint) => ({ k, kind: 'image', label, hint });
  const SEL = (k, label, opts) => ({ k, kind: 'select', label, opts });
  const CHK = (k, label) => ({ k, kind: 'check', label });
  const FIELDS = {
    hero: [T('name', 'Название компании', 'Chernov Agency', 80), T('tagline', 'Слоган', 'Сайты и реклама, которые приводят клиентов', 160), T('location', 'Город или «работаем онлайн»', 'Киев · удалённо по миру', 80), IMG('logo', 'Логотип', 'квадрат, PNG'), IMG('cover', 'Обложка', 'широкая картинка от 1600 px')],
    about: [T('title', 'Заголовок', 'Мы помогаем бизнесу расти онлайн', 80), TA('text', 'Текст', 'Пару абзацев о компании: опыт, подход, чем отличаетесь. Пустая строка — новый абзац.', 3000)],
    text: [T('title', 'Заголовок', 'Как мы работаем', 80), TA('text', 'Текст', 'Этапы, гарантии, услуги…', 3000)],
    kpis: [T('title', 'Заголовок', 'Показатели', 80), { k: 'items', kind: 'kpis', label: 'Какие числа показать' }],
    chart: [T('title', 'Заголовок', 'Темп работы', 80), SEL('kind', 'Вид диаграммы', [['weekly', 'Создано и выполнено по неделям'], ['stages', 'Задачи по этапам (круг)']])],
    heatmap: [T('title', 'Заголовок', 'Активность команды', 80), SEL('weeks', 'Период', [['53', 'Год'], ['26', 'Полгода']])],
    team: [T('title', 'Заголовок', 'Команда', 80), CHK('hideNames', 'Показывать только аватары и число людей'), CHK('hideRoles', 'Скрыть роли')],
    portfolio: [T('title', 'Заголовок', 'Портфолио', 80), { k: 'items', kind: 'portfolio', label: 'Работы' }],
    contacts: [T('title', 'Заголовок', 'Контакты', 80), T('email', 'Почта', 'hello@company.com', 120), T('phone', 'Телефон', '+380 67 123 45 67', 40), T('site', 'Сайт (https://…)', 'https://company.com', 300), T('address', 'Адрес', 'Киев, ул. …', 200)],
    socials: [T('title', 'Заголовок', 'Мы в соцсетях', 80), { k: 'items', kind: 'socials', label: 'Ссылки' }],
    access: [T('title', 'Заголовок', 'Хотите видеть ход работы?', 80), TA('text', 'Пояснение', 'Оставьте заявку — после одобрения вы сможете смотреть доску проекта.', 400), T('button', 'Текст кнопки', 'Запросить доступ', 40)],
    boardlink: [T('title', 'Заголовок', 'Ход работы онлайн', 80), TA('text', 'Пояснение', 'Откройте доску и следите за задачами.', 400)],
  };
  const SOCIAL_KINDS = Object.entries(C.SOCIAL).map(([k, v]) => [k, v[1]]);

  const S = { model: null, selId: null, dirty: false, saving: false, isPublic: false, publicUrl: null, requests: [], boardTitle: '' };

  // ---------- утилиты ----------
  function toast(text) {
    const t = $('#cbToast');
    t.textContent = text;
    t.style.opacity = '1';
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.style.opacity = '0'; }, 2600);
  }
  const icons = (root) => window.lucide && lucide.createIcons(root ? { root } : undefined);
  const uid = (type) => `${type}_${Math.random().toString(36).slice(2, 8)}`;
  const findBlock = (id) => S.model.blocks.find((b) => b.id === id);
  function setDirty(v = true) {
    S.dirty = v;
    $('#cbSave span').textContent = v ? 'Сохранить' : 'Сохранено';
    $('#cbSave').classList.toggle('opacity-60', !v);
  }

  function newBlock(type) {
    const d = {};
    if (type === 'hero') Object.assign(d, { name: S.model.defaults.company || S.model.defaults.name || '', logo: S.model.defaults.logo || '', cover: S.model.defaults.cover || '' });
    if (type === 'kpis') d.items = ['total', 'done', 'rate', 'members'];
    if (type === 'chart') d.kind = 'weekly';
    if (type === 'heatmap') d.weeks = '53';
    if (type === 'portfolio' || type === 'socials') d.items = [];
    return { id: uid(type), type, w: CATALOG[type][4], data: d };
  }
  function template() {
    return ['hero', 'about', 'kpis', 'heatmap', 'chart', 'team', 'contacts', 'socials', 'access'].map(newBlock);
  }

  // ---------- палитра ----------
  function renderPalette() {
    const groups = {};
    Object.entries(CATALOG).forEach(([type, c]) => { (groups[c[3]] = groups[c[3]] || []).push([type, c]); });
    $('#cbPalette').innerHTML = Object.entries(groups).map(([g, list]) => `
      <section><h3 class="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">${esc(g)}</h3>
        <div class="cb-pal grid grid-cols-1 gap-2">${list.map(([type, c]) => {
          const used = ONE.has(type) && S.model && S.model.blocks.some((b) => b.type === type);
          return `<button type="button" class="pal-tile group flex items-center gap-3 p-3 rounded-2xl text-left border transition-all ${used ? 'opacity-45 border-gray-200 dark:border-white/[0.06]' : 'border-gray-200 dark:border-white/[0.06] hover:border-blue-400 dark:hover:border-blue-500/60 hover:bg-blue-50/50 dark:hover:bg-blue-500/[0.06]'}" data-type="${type}" ${used ? 'data-used="1"' : ''}>
            <span class="w-10 h-10 rounded-xl flex items-center justify-center flex-none ${type === 'boardlink' ? 'bg-amber-500/10 text-amber-500' : 'bg-blue-500/10 text-blue-600 dark:text-blue-400'}"><i data-lucide="${c[0]}" class="w-[18px] h-[18px]"></i></span>
            <span class="min-w-0 flex-1"><b class="block text-sm">${esc(c[1])}</b><span class="block text-[11px] text-gray-500 dark:text-gray-400 truncate">${used ? 'Уже на странице' : esc(c[2])}</span></span>
            <i data-lucide="grip-vertical" class="w-4 h-4 text-gray-300 dark:text-gray-600 opacity-0 group-hover:opacity-100"></i>
          </button>`;
        }).join('')}</div></section>`).join('');
    icons($('#cbPalette'));
    $$('.cb-pal').forEach((el) => new Sortable(el, {
      group: { name: 'cp', pull: 'clone', put: false }, sort: false, animation: 150,
      filter: '[data-used]', preventOnFilter: false,
    }));
  }

  function addBlock(type, index) {
    if (ONE.has(type) && S.model.blocks.some((b) => b.type === type)) { toast('Этот блок уже есть на странице'); return Promise.resolve(false); }
    const go = () => {
      const b = newBlock(type);
      if (type === 'hero') S.model.blocks.unshift(b);
      else if (index == null || index > S.model.blocks.length) S.model.blocks.push(b);
      else S.model.blocks.splice(Math.max(S.model.blocks[0] && S.model.blocks[0].type === 'hero' ? 1 : 0, index), 0, b);
      setDirty();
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
  function cellHtml(b) {
    const c = CATALOG[b.type];
    const tools = `<div class="cb-tools">
      <button type="button" class="cb-handle" title="Перетащить" aria-label="Перетащить"><i data-lucide="grip-vertical" class="w-4 h-4"></i></button>
      ${b.type === 'hero' ? '' : `<button type="button" data-act="width" title="${b.w === 'half' ? 'На всю ширину' : 'Половина ширины'}" aria-label="Ширина"><i data-lucide="${b.w === 'half' ? 'maximize-2' : 'columns-2'}" class="w-4 h-4"></i></button>`}
      <button type="button" data-act="edit" title="Настроить" aria-label="Настроить"><i data-lucide="sliders-horizontal" class="w-4 h-4"></i></button>
      <button type="button" data-act="del" class="danger" title="Удалить блок" aria-label="Удалить"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
    </div>`;
    return `<div class="cb-cell ${C.cellClass(b)} ${S.selId === b.id ? 'sel' : ''}" data-id="${esc(b.id)}"><span class="cb-tag">${esc(c[1])}</span>${tools}<div class="cb-body">${C.blockHtml(b, S.model, 'edit')}</div></div>`;
  }

  let sortable = null;
  function renderCanvas() {
    C.injectCss();
    const m = S.model;
    const blocks = m.blocks;
    const inner = blocks.length ? blocks.map(cellHtml).join('')
      : '<div class="cp-full"><div class="cp-empty" style="padding:48px;justify-content:center">Перетащите сюда блоки из списка слева</div></div>';
    $('#cbCanvas').innerHTML = `<div class="cp" ${C.rootAttrs(m)}><div class="cp-wrap"><div class="cp-grid" id="cbGrid">${inner}</div></div></div>`;
    icons($('#cbCanvas'));
    if (sortable) sortable.destroy();
    sortable = new Sortable($('#cbGrid'), {
      group: { name: 'cp', put: true }, animation: 180, ghostClass: 'cb-ghost', draggable: '.cb-cell, .pal-tile',
      filter: '.cb-tools button:not(.cb-handle), input, textarea', preventOnFilter: false,
      onAdd(evt) {
        const type = evt.item.dataset.type;
        const idx = $$('#cbGrid > .cb-cell, #cbGrid > .pal-tile').indexOf(evt.item);
        evt.item.remove();
        if (type) addBlock(type, idx); else renderCanvas();
      },
      onEnd(evt) {
        if (evt.from !== evt.to) return;
        const order = $$('#cbGrid > .cb-cell').map((el) => el.dataset.id);
        const byId = new Map(S.model.blocks.map((b) => [b.id, b]));
        let next = order.map((id) => byId.get(id)).filter(Boolean);
        const hero = next.findIndex((b) => b.type === 'hero');
        if (hero > 0) { const [h] = next.splice(hero, 1); next.unshift(h); toast('Шапка всегда наверху'); }
        S.model.blocks = next;
        setDirty();
        if (hero > 0) renderCanvas();
      },
    });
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

  // ---------- настройки блока ----------
  function fieldHtml(b, f) {
    const v = b.data[f.k];
    const id = `f_${f.k}`;
    if (f.kind === 'text') return `<div class="cb-field"><label for="${id}">${esc(f.label)}</label><input id="${id}" class="cb-input" data-k="${f.k}" maxlength="${f.max}" placeholder="${esc(f.ph || '')}" value="${esc(v || '')}"></div>`;
    if (f.kind === 'area') return `<div class="cb-field"><label for="${id}">${esc(f.label)}</label><textarea id="${id}" class="cb-input" data-k="${f.k}" maxlength="${f.max}" placeholder="${esc(f.ph || '')}">${esc(v || '')}</textarea></div>`;
    if (f.kind === 'select') return `<div class="cb-field"><label for="${id}">${esc(f.label)}</label><select id="${id}" class="cb-input" data-k="${f.k}">${f.opts.map(([val, l]) => `<option value="${val}" ${String(v) === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
    if (f.kind === 'check') return `<label class="flex items-center gap-2.5 text-sm cursor-pointer"><input type="checkbox" class="w-4 h-4 accent-blue-600" data-k="${f.k}" data-check ${v ? 'checked' : ''}>${esc(f.label)}</label>`;
    if (f.kind === 'image') {
      const u = C.url(v);
      return `<div class="cb-field"><label>${esc(f.label)} <span class="font-normal text-gray-400">· ${esc(f.hint)}</span></label>
        <div class="flex gap-2 items-center">
          <label class="relative w-14 h-14 rounded-xl overflow-hidden flex-none flex items-center justify-center bg-gray-50 dark:bg-white/[0.04] border border-dashed border-gray-300 dark:border-white/15 cursor-pointer hover:border-blue-400 text-gray-400" title="Загрузить файл">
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
        <label class="flex items-center gap-2.5 p-2.5 rounded-xl border border-gray-200 dark:border-white/[0.06] cursor-pointer hover:bg-gray-50 dark:hover:bg-white/[0.03] text-sm"><input type="checkbox" class="w-4 h-4 accent-blue-600" data-kpi="${k}" ${on.has(k) ? 'checked' : ''}><i data-lucide="${ic}" class="w-4 h-4 text-blue-500"></i>${esc(l)}</label>`).join('')}</div></div>`;
    }
    if (f.kind === 'portfolio') {
      const items = Array.isArray(v) ? v : [];
      return `<div class="cb-field"><label>${esc(f.label)} · ${items.length} из 12</label><div class="space-y-3">${items.map((it, i) => `
        <div class="p-3 rounded-2xl border border-gray-200 dark:border-white/[0.06] space-y-2 bg-gray-50/50 dark:bg-white/[0.02]" data-item="${i}">
          <div class="flex items-center justify-between"><b class="text-xs text-gray-500">Работа ${i + 1}</b><button type="button" data-item-del="${i}" class="text-[11px] font-semibold text-gray-400 hover:text-rose-500">Удалить</button></div>
          <input class="cb-input" data-ik="title" maxlength="80" placeholder="Название проекта" value="${esc(it.title || '')}">
          <textarea class="cb-input" style="min-height:64px" data-ik="text" maxlength="300" placeholder="Коротко: задача и результат">${esc(it.text || '')}</textarea>
          <div class="flex gap-2 items-center"><label class="w-10 h-10 rounded-lg overflow-hidden flex-none flex items-center justify-center bg-white dark:bg-white/[0.04] border border-dashed border-gray-300 dark:border-white/15 cursor-pointer text-gray-400" title="Загрузить картинку">${C.url(it.image) ? `<img src="${esc(it.image)}" class="w-full h-full object-cover" alt="" referrerpolicy="no-referrer">` : '<i data-lucide="image-plus" class="w-4 h-4"></i>'}<input type="file" accept="image/*" class="hidden" data-item-upload="${i}"></label><input class="cb-input" data-ik="image" placeholder="Картинка https://…" value="${esc(it.image || '')}"></div>
          <input class="cb-input" data-ik="url" placeholder="Ссылка на работу https://…" value="${esc(it.url || '')}">
        </div>`).join('')}</div>
        ${items.length < 12 ? '<button type="button" data-item-add class="mt-3 w-full py-2.5 rounded-xl border border-dashed border-gray-300 dark:border-white/15 text-sm font-semibold text-gray-500 hover:text-blue-600 hover:border-blue-400">+ Добавить работу</button>' : ''}</div>`;
    }
    if (f.kind === 'socials') {
      const items = Array.isArray(v) ? v : [];
      return `<div class="cb-field"><label>${esc(f.label)}</label><div class="space-y-2">${items.map((it, i) => `
        <div class="flex gap-2 items-center" data-item="${i}">
          <select class="cb-input" style="width:42%" data-ik="kind">${SOCIAL_KINDS.map(([k, l]) => `<option value="${k}" ${it.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
          <input class="cb-input" data-ik="url" placeholder="https://…" value="${esc(it.url || '')}">
          <button type="button" data-item-del="${i}" class="w-9 h-9 rounded-lg flex-none flex items-center justify-center text-gray-400 hover:text-rose-500" aria-label="Удалить"><i data-lucide="x" class="w-4 h-4"></i></button>
        </div>`).join('')}</div>
        ${items.length < 12 ? '<button type="button" data-item-add class="mt-3 w-full py-2.5 rounded-xl border border-dashed border-gray-300 dark:border-white/15 text-sm font-semibold text-gray-500 hover:text-blue-600 hover:border-blue-400">+ Добавить ссылку</button>' : ''}</div>`;
    }
    return '';
  }

  function renderEditor() {
    const box = $('#cbEditor');
    const b = S.selId && findBlock(S.selId);
    if (!b) {
      box.innerHTML = `<div class="text-center py-12 px-4"><span class="mx-auto w-12 h-12 rounded-2xl bg-gray-100 dark:bg-white/5 text-gray-400 flex items-center justify-center"><i data-lucide="mouse-pointer-click" class="w-5 h-5"></i></span><p class="mt-3 text-sm text-gray-500">Нажмите на блок на странице, чтобы заполнить его.</p></div>`;
      icons(box);
      return;
    }
    const c = CATALOG[b.type];
    const widthCtl = b.type === 'hero' ? '' : `<div class="cb-field"><label>Ширина</label><div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-gray-100 dark:bg-white/[0.04]">
      ${[['full', 'На всю ширину'], ['half', 'Половина']].map(([w, l]) => `<button type="button" data-w="${w}" class="h-8 rounded-lg text-xs font-bold ${b.w === w ? 'bg-white dark:bg-white/10 shadow-sm' : 'text-gray-500'}">${l}</button>`).join('')}</div></div>`;
    const auto = ['kpis', 'chart', 'heatmap', 'team'].includes(b.type)
      ? `<p class="text-xs text-gray-500 dark:text-gray-400 p-3 rounded-xl bg-blue-500/[0.06] border border-blue-500/15 flex gap-2"><i data-lucide="sparkles" class="w-4 h-4 text-blue-500 flex-none"></i>Данные считаются автоматически по проекту — только числа, без названий задач и колонок.</p>` : '';
    const warn = b.type === 'boardlink'
      ? '<p class="text-xs text-amber-700 dark:text-amber-300 p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">Любой посетитель страницы сможет войти в проект зрителем и увидеть задачи. Не распространяйте такую страницу широко.</p>' : '';
    box.innerHTML = `<div class="flex items-center gap-3 mb-5"><span class="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center"><i data-lucide="${c[0]}" class="w-[18px] h-[18px]"></i></span><div class="min-w-0"><b class="block">${esc(c[1])}</b><span class="block text-xs text-gray-500">${esc(c[2])}</span></div></div>
      <div class="space-y-4" data-form>${auto}${warn}${FIELDS[b.type].map((f) => fieldHtml(b, f)).join('')}${widthCtl}</div>
      <button type="button" data-del-block class="mt-6 w-full py-2.5 rounded-xl text-sm font-semibold text-rose-500 bg-rose-500/[0.06] hover:bg-rose-500/10">Удалить блок</button>`;
    icons(box);
  }

  function listKey(b) { return (FIELDS[b.type].find((f) => f.kind === 'portfolio' || f.kind === 'socials') || {}).k; }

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
      if (t.dataset.k && !t.dataset.check) { b.data[t.dataset.k] = t.value; setDirty(); refreshSoon(b.id); }
      if (t.dataset.ik) {
        const i = Number(t.closest('[data-item]').dataset.item);
        const k = listKey(b);
        b.data[k][i][t.dataset.ik] = t.value;
        setDirty(); refreshSoon(b.id);
      }
    });
    box.addEventListener('change', async (e) => {
      const b = findBlock(S.selId);
      if (!b) return;
      const t = e.target;
      if (t.dataset.check) { b.data[t.dataset.k] = t.checked; setDirty(); refreshBlock(b.id); }
      if (t.dataset.kpi) { b.data.items = $$('[data-kpi]', box).filter((x) => x.checked).map((x) => x.dataset.kpi); setDirty(); refreshBlock(b.id); }
      if (t.dataset.url !== undefined && t.value && !C.url(t.value)) toast('Нужна ссылка, которая начинается с https://');
      if (t.dataset.url !== undefined) renderEditor();
      if (t.dataset.upload && t.files[0]) { const u = await upload(t.files[0]); if (u) { b.data[t.dataset.upload] = u; setDirty(); refreshBlock(b.id); renderEditor(); } }
      if (t.dataset.itemUpload && t.files[0]) { const u = await upload(t.files[0]); if (u) { b.data[listKey(b)][Number(t.dataset.itemUpload)].image = u; setDirty(); refreshBlock(b.id); renderEditor(); } }
    });
    box.addEventListener('click', (e) => {
      const b = findBlock(S.selId);
      if (!b) return;
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.w) { b.w = t.dataset.w; setDirty(); renderCanvas(); renderEditor(); }
      if (t.dataset.clear) { b.data[t.dataset.clear] = ''; setDirty(); refreshBlock(b.id); renderEditor(); }
      if (t.hasAttribute('data-item-add')) { const k = listKey(b); b.data[k] = b.data[k] || []; b.data[k].push(b.type === 'socials' ? { kind: 'instagram', url: '' } : { title: '', text: '', image: '', url: '' }); setDirty(); renderEditor(); refreshBlock(b.id); }
      if (t.dataset.itemDel) { b.data[listKey(b)].splice(Number(t.dataset.itemDel), 1); setDirty(); renderEditor(); refreshBlock(b.id); }
      if (t.hasAttribute('data-del-block')) removeBlock(b.id);
    });
  }

  function removeBlock(id) {
    S.model.blocks = S.model.blocks.filter((b) => b.id !== id);
    if (S.selId === id) S.selId = null;
    setDirty();
    renderCanvas();
    renderPalette();
    renderEditor();
  }

  // ---------- вкладки ----------
  function tab(name) {
    $$('[data-tab]').forEach((b) => {
      const on = b.dataset.tab === name;
      b.classList.toggle('bg-gray-100', on); b.classList.toggle('dark:bg-white/[0.06]', on);
      b.classList.toggle('text-gray-900', on); b.classList.toggle('dark:text-white', on);
      b.classList.toggle('text-gray-500', !on);
    });
    $$('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
  }

  // ---------- стиль страницы ----------
  function renderStyleControls() {
    $$('[data-theme-pick]').forEach((b) => {
      const on = b.dataset.themePick === S.model.theme;
      b.className = `px-3 h-8 rounded-lg text-xs font-bold transition-colors ${on ? 'bg-white dark:bg-white/10 shadow-sm text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'}`;
      b.setAttribute('aria-checked', on);
    });
    $('#cbAccents').innerHTML = Object.entries(C.ACCENTS).map(([k, [a, b]]) => `<button type="button" data-accent="${k}" aria-label="${k}" aria-checked="${S.model.accent === k}" class="w-6 h-6 rounded-full transition-transform hover:scale-110 ${S.model.accent === k ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#0b0e14] ring-blue-500' : ''}" style="background:linear-gradient(135deg,${a},${b})"></button>`).join('');
  }
  function applyStyle() {
    const root = $('#cbCanvas .cp');
    if (root) { const tmp = document.createElement('div'); tmp.innerHTML = `<div ${C.rootAttrs(S.model)}></div>`; const src = tmp.firstChild; root.setAttribute('data-theme', src.getAttribute('data-theme')); root.setAttribute('style', src.getAttribute('style')); }
    renderStyleControls();
  }

  // ---------- сохранение и публикация ----------
  async function save(quiet) {
    if (S.saving) return false;
    S.saving = true;
    const btn = $('#cbSave');
    btn.disabled = true;
    try {
      const res = await BlockoAPI.call('saveCompanyProfile', { boardId, profile: { theme: S.model.theme, accent: S.model.accent, blocks: S.model.blocks } });
      const selIdx = S.model.blocks.findIndex((b) => b.id === S.selId);
      S.model.blocks = res.blocks || S.model.blocks;
      if (selIdx >= 0 && S.model.blocks[selIdx]) S.selId = S.model.blocks[selIdx].id;
      setDirty(false);
      renderCanvas(); renderPalette(); renderEditor();
      if (!quiet) toast(S.isPublic ? 'Сохранено — публичная страница обновлена' : 'Сохранено');
      return true;
    } catch (e) {
      toast(BlockoAPI.errorMessage ? BlockoAPI.errorMessage(e) || 'Не сохранилось. Попробуйте ещё раз.' : 'Не сохранилось');
      return false;
    } finally { S.saving = false; btn.disabled = false; }
  }

  function renderPublishState() {
    $('#cbStatus').textContent = S.isPublic ? 'Опубликован' : 'Черновик';
    $('#cbStatus').className = `hidden sm:inline-flex text-[11px] font-bold px-2 py-0.5 rounded-full ${S.isPublic ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-gray-100 dark:bg-white/5 text-gray-500'}`;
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
      if (on && (S.dirty || !S.model.saved)) { if (!(await save(true))) { tg.checked = false; return; } S.model.saved = true; }
      const res = await BlockoAPI.call('setCompanyProfilePublic', { boardId, public: on });
      S.isPublic = !!res.public;
      S.publicUrl = res.url || S.publicUrl;
      renderPublishState();
      toast(S.isPublic ? 'Ссылка включена' : 'Ссылка выключена — страница скрыта');
    } catch (e) {
      tg.checked = S.isPublic;
      toast((BlockoAPI.errorMessage && BlockoAPI.errorMessage(e)) || 'Не получилось. Попробуйте ещё раз.');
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
    } catch (e) { btn.disabled = false; toast((BlockoAPI.errorMessage && BlockoAPI.errorMessage(e)) || 'Не получилось'); }
  }

  // ---------- запуск ----------
  function bind() {
    $$('[data-tab]').forEach((b) => { b.onclick = () => tab(b.dataset.tab); });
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
      if (act && act.dataset.act === 'del') return removeBlock(b.id);
      if (act && act.dataset.act === 'width') { b.w = b.w === 'half' ? 'full' : 'half'; setDirty(); renderCanvas(); if (S.selId === b.id) renderEditor(); return; }
      select(b.id, true);
    });
    $$('[data-theme-pick]').forEach((b) => { b.onclick = () => { S.model.theme = b.dataset.themePick; setDirty(); applyStyle(); }; });
    $('#cbAccents').addEventListener('click', (e) => { const b = e.target.closest('[data-accent]'); if (b) { S.model.accent = b.dataset.accent; setDirty(); applyStyle(); } });
    $('#cbSave').onclick = () => save();
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      if (e.key === 'Escape') $$('#cbPublishModal, #cbWarnModal').forEach((m) => m.classList.add('hidden'));
    });
    $('#cbPublishBtn').onclick = () => { renderPublishState(); $('#cbPublishModal').classList.remove('hidden'); icons($('#cbPublishModal')); };
    $('#cbPublishModal').addEventListener('click', (e) => { if (e.target.id === 'cbPublishModal' || e.target.closest('[data-close-modal]')) $('#cbPublishModal').classList.add('hidden'); });
    $('#cbPubToggle').onchange = (e) => setPublic(e.target.checked);
    $('#cbPubCopy').onclick = () => { navigator.clipboard.writeText($('#cbPubLink').value).then(() => toast('Ссылка скопирована')); };
    $('#cbRequests').addEventListener('click', (e) => { const b = e.target.closest('[data-decide]'); if (b) decide(b.closest('[data-req]').dataset.req, b.dataset.decide === 'yes', b); });
    window.addEventListener('beforeunload', (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ''; } });
    bindEditor();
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
      S.model = { theme: (p && p.theme) || 'modern', accent: (p && p.accent) || 'blue', blocks: (p && p.blocks) || [], stats: res.stats, team: res.team, defaults: res.defaults || {}, joinUrl: res.joinUrl, saved: !!p };
      if (!p) { S.model.blocks = template(); setDirty(true); } else setDirty(false);
      S.isPublic = !!(p && p.public);
      S.publicUrl = res.publicUrl;
      S.requests = res.requests || [];
      $('#cbBoard').textContent = `Проект «${res.defaults.name}» · ${res.stats.total} задач, ${res.team.length} в команде`;
      renderStyleControls(); renderPalette(); renderCanvas(); renderEditor(); renderRequests(); renderPublishState();
      tab(S.requests.length ? 'requests' : 'blocks');
      if (!p) toast('Мы собрали черновик — поправьте тексты и сохраните');
    } catch (e) {
      const code = e && e.code;
      if (code === 'permission-denied') fail('Только для владельца', 'Профиль компании собирает владелец проекта.');
      else if (code === 'not-found') fail('Проект не найден', 'Возможно, его удалили.');
      else fail('Не удалось загрузить', (BlockoAPI.errorMessage && BlockoAPI.errorMessage(e)) || 'Проверьте интернет и обновите страницу.');
    }
  }

  bind();
  icons();
  firebase.auth().onAuthStateChanged((user) => {
    if (!user) { location.href = 'index.html'; return; }
    load();
  });
})();
