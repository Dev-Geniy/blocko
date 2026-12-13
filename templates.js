// ==========================================
// Шаблоны проектов и первый запуск (главная, index.html)
//
// Новый пользователь без проектов сразу видит окно «С чего начнём?»:
// выбирает шаблон — и попадает в облачную доску с колонками, тегами и
// примерами задач, а первая карточка ведёт по шагам (пригласить коллегу,
// перетащить карточку, срок и ответственный, чат). Те же шаблоны доступны
// из окна «Новый проект» и из пустого состояния главной.
//
// Карточки-примеры помечены словом «Пример» — их легко удалить.
// Зависит от глобальных db, firebase, currentUser, lucide (index.html).
// ==========================================
(function (global) {
  'use strict';

  // Дата через n дней в формате поля «Дедлайн» (YYYY-MM-DD), по местному времени
  const day = (n) => {
    const d = new Date(Date.now() + n * 864e5);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const list = (...items) => items.map((text, i) => ({ id: Date.now() + i, text, isCompleted: false }));

  const TAG = {
    red: 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-400 border-red-200 dark:border-red-800',
    amber: 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-400 border-amber-200 dark:border-amber-800',
    blue: 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400 border-blue-200 dark:border-blue-800',
    green: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800',
    purple: 'bg-purple-100 text-purple-600 dark:bg-purple-900/40 dark:text-purple-400 border-purple-200 dark:border-purple-800',
  };

  // Первая карточка любого командного шаблона: что сделать за первые минуты
  const START = (extra) => ({
    col: 0,
    title: 'Начните отсюда: 4 шага за 3 минуты',
    priority: 'high',
    description: 'Отмечайте пункты по мере выполнения. Когда закончите — удалите эту карточку или перенесите в «Готово».' + (extra ? '\n\n' + extra : ''),
    checklist: list(
      'Пригласите коллегу: «Поделиться» вверху доски — вы и двое коллег работаете бесплатно',
      'Перетащите эту карточку в соседнюю колонку',
      'Откройте любую задачу и поставьте срок',
      'Напишите команде в чате проекта (значок сообщений вверху)'
    ),
  });

  const TEMPLATES = [
    {
      id: 'team',
      icon: 'users-round',
      accent: 'blue',
      title: 'Задачи команды',
      text: 'Кто что делает и к какому сроку. Для любой команды и отдела.',
      columns: [['Бэклог', 'default'], ['В работе', 'blue'], ['На проверке', 'amber'], ['Готово', 'green']],
      tags: [['Срочно', 'red'], ['Клиент', 'blue'], ['Внутреннее', 'purple']],
      cards: () => [
        START(),
        { col: 0, title: 'Пример: собрать отчёт за неделю', dueDate: day(5), tags: [2],
          description: 'Назначьте ответственного и срок — задача появится у него в «Моих задачах» и в календаре.' },
        { col: 1, title: 'Пример: обновить прайс на сайте', tags: [1],
          checklist: list('Собрать новые цены', 'Согласовать с руководителем', 'Опубликовать на сайте') },
        { col: 2, title: 'Пример: договор с поставщиком', tags: [0], priority: 'high',
          description: 'Готово к проверке — переносите сюда. Руководитель видит, что ждёт его решения, без лишних сообщений.' },
        { col: 3, title: 'Пример: проект создан',
          description: 'Готовые задачи можно убирать в архив, а статистику смотреть в разделе «Аналитика».' },
      ],
    },
    {
      id: 'sales',
      icon: 'handshake',
      accent: 'emerald',
      title: 'Продажи и клиенты',
      text: 'Заявки по этапам: от первого звонка до оплаты.',
      columns: [['Новая заявка', 'blue'], ['Связались', 'amber'], ['КП отправлено', 'purple'], ['Оплачено', 'green'], ['Отказ', 'red']],
      tags: [['Горячий', 'red'], ['Тёплый', 'amber'], ['Повторный', 'green']],
      cards: () => [
        START('Полная база клиентов с контактами и воронкой — в разделе «Инструменты» → «CRM».'),
        { col: 0, title: 'Пример: Иван, кофейня — заявка с сайта', tags: [1], dueDate: day(1),
          description: 'Телефон, откуда пришёл и что нужно. Свяжитесь в течение часа — так заявки закрываются заметно чаще.' },
        { col: 1, title: 'Пример: салон «Лето» — нужна запись онлайн', tags: [0],
          checklist: list('Выяснить, сколько мастеров', 'Назначить демо', 'Отправить КП') },
        { col: 2, title: 'Пример: ООО «Ромашка» — 10 мест', tags: [1], dueDate: day(2),
          checklist: list('Отправить КП', 'Перезвонить через 2 дня', 'Ответить на вопросы по оплате') },
        { col: 3, title: 'Пример: студия «Форма» — оплатили год', tags: [2],
          description: 'Через месяц спросите, всё ли нравится, — довольные клиенты приводят новых.' },
      ],
    },
    {
      id: 'launch',
      icon: 'rocket',
      accent: 'violet',
      title: 'Запуск проекта',
      text: 'Сайт, магазин, новая услуга или мероприятие — по шагам.',
      columns: [['Идеи', 'default'], ['План', 'purple'], ['В работе', 'blue'], ['Готово', 'green']],
      tags: [['Важно', 'red'], ['Маркетинг', 'amber'], ['Техника', 'blue']],
      cards: () => [
        START(),
        { col: 0, title: 'Пример: идеи для акции к запуску', tags: [1],
          description: 'Собирайте идеи здесь, лучшие переносите в «План».' },
        { col: 1, title: 'Пример: цель и дата запуска', tags: [0], dueDate: day(3),
          checklist: list('Чего хотим добиться', 'Дата запуска', 'Бюджет', 'Кто отвечает за каждую часть') },
        { col: 2, title: 'Пример: тексты и фото для сайта', tags: [1], dueDate: day(7),
          checklist: list('Тексты главной', 'Фото и логотип', 'Форма заявки') },
        { col: 2, title: 'Пример: подключить оплату', tags: [2], priority: 'high' },
      ],
    },
    {
      id: 'hiring',
      icon: 'graduation-cap',
      accent: 'amber',
      title: 'Найм и обучение',
      text: 'Кандидаты, испытательный срок и ввод новичка в работу.',
      columns: [['Кандидаты', 'default'], ['Собеседование', 'amber'], ['Испытательный срок', 'blue'], ['В команде', 'green']],
      tags: [['Продажи', 'blue'], ['Офис', 'purple'], ['Срочно', 'red']],
      cards: () => [
        START('Подключите Claude — и он по задачам этой доски соберёт курс или регламент для новичка: «Инструменты» → «Обучение».'),
        { col: 0, title: 'Пример: Анна — менеджер по продажам', tags: [0],
          description: 'Резюме, контакты, откуда узнали о вакансии.' },
        { col: 1, title: 'Пример: собеседование в четверг', tags: [2], dueDate: day(3),
          checklist: list('Подготовить вопросы', 'Тестовое задание', 'Решение до пятницы') },
        { col: 2, title: 'Пример: план на первую неделю новичка', tags: [0],
          checklist: list('Доступы и рабочее место', 'Познакомить с командой', 'Пройти обучение', 'Первая самостоятельная задача') },
      ],
    },
    {
      id: 'personal',
      icon: 'home',
      accent: 'rose',
      title: 'Личные дела',
      text: 'Дела, цели на месяц, ремонт или переезд.',
      columns: [['Сделать', 'default'], ['В процессе', 'blue'], ['Готово', 'green']],
      tags: [['Важно', 'red'], ['Дом', 'green'], ['Цели', 'purple']],
      cards: () => [
        { col: 0, title: 'Пример: цели на месяц', tags: [2], checklist: list('Здоровье', 'Деньги', 'Учёба') },
        { col: 0, title: 'Пример: оплатить коммунальные', tags: [1], dueDate: day(3) },
        { col: 1, title: 'Пример: выбрать подарок', tags: [0],
          description: 'Перетаскивайте карточки между колонками — так видно, что уже сделано.' },
      ],
    },
  ];

  const ACCENT = {
    blue: 'bg-blue-100 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400',
    emerald: 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    violet: 'bg-violet-100 dark:bg-violet-500/15 text-violet-600 dark:text-violet-400',
    amber: 'bg-amber-100 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400',
    rose: 'bg-rose-100 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400',
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k) { try { localStorage.setItem(k, '1'); } catch (e) {} },
  };

  // currentUser и db объявлены в index.html/config.js через let/const —
  // доступны по имени, но не через window
  function me() {
    try { return currentUser; } catch (e) { return null; } // eslint-disable-line no-undef
  }
  function store$() {
    try { return db; } catch (e) { return global.db || null; } // eslint-disable-line no-undef
  }

  // ---------- содержимое шаблона: колонки, теги, карточки ----------
  function build(tplId, author) {
    const tpl = TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return null;
    const now = Date.now();
    const tags = tpl.tags.map(([name, color], i) => ({ id: `tag_${tpl.id}_${i}`, name, color: TAG[color] }));
    const columns = tpl.columns.map(([name, color], i) => ({ id: now + i, name, color, cards: [] }));
    const cards = tpl.cards().map((c, i) => {
      const id = `card_${now}_${i}`;
      return {
        id,
        title: c.title,
        description: c.description || '',
        tags: (c.tags || []).map((k) => tags[k].id),
        comments: [],
        author: author || null,
        dueDate: c.dueDate || '',
        priority: c.priority || 'normal',
        checklist: c.checklist || [],
        columnId: columns[c.col].id,
        order: i,
        archived: false,
        createdAt: new Date().toISOString(),
      };
    });
    return { tpl, columns, tags, cards };
  }

  // ---------- создание доски из шаблона ----------
  async function create(tplId, title) {
    const user = me();
    const fs = store$();
    if (!user || !fs) throw new Error('not_ready');
    const author = { id: user.id, name: user.name || '', avatar: user.avatar || '' };
    const b = build(tplId, author);
    if (!b) throw new Error('no_template');
    const { tpl, columns, tags, cards } = b;

    const board = {
      title: (title || tpl.title).slice(0, 120),
      company: null,
      owner: user.id,
      members: [user.id],
      users: { [user.id]: {
        name: user.name || null,
        avatar: user.avatar || null,
        role: 'owner',
        customAvatar: user.customAvatar || null,
        badgeStatus: user.badgeStatus || null,
        badgeConfig: user.badgeConfig || null,
      } },
      columns,
      tags,
      template: tpl.id,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    };
    const ref = await fs.collection('boards').add(board);

    const batch = fs.batch();
    cards.forEach((c) => {
      batch.set(ref.collection('cards').doc(c.id), { ...c, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
    });
    try { await batch.commit(); } catch (e) { console.warn('Шаблон: карточки не созданы', e); }
    try { global.BlockoConsent && global.BlockoConsent.track('StartTrial', { content_name: 'template_' + tpl.id }); } catch (e) {}
    return ref.id;
  }

  // ---------- окно выбора ----------
  let root = null;
  let selected = 'team';

  function close() {
    if (!root) return;
    root.remove();
    root = null;
    document.removeEventListener('keydown', onKey, true);
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }

  function open(opts) {
    opts = opts || {};
    if (root) return;
    selected = 'team';
    const first = !!opts.first;
    root = document.createElement('div');
    root.className = 'fixed inset-0 z-[95] flex items-start sm:items-center justify-center bg-gray-900/60 dark:bg-black/70 backdrop-blur-sm px-3 py-6 overflow-y-auto overflow-x-hidden';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'tplTitle');
    root.innerHTML = `
      <div class="w-full min-w-0 max-w-3xl m-auto rounded-3xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl">
        <div class="p-5 sm:p-8">
          <div class="flex items-start gap-4">
            <div class="flex-1 min-w-0">
              <p class="text-sm font-semibold text-blue-600 dark:text-blue-400">${first ? 'Добро пожаловать в Blocko' : 'Новый проект из шаблона'}</p>
              <h2 id="tplTitle" class="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white">${first ? 'С чего начнём?' : 'Выберите шаблон'}</h2>
              <p class="mt-2 text-sm sm:text-base text-gray-500 dark:text-gray-400">Доска сразу будет с колонками и примерами задач — увидите, как всё работает, и замените примеры своими.</p>
            </div>
            <button type="button" data-tpl-close aria-label="Закрыть" class="shrink-0 w-10 h-10 flex items-center justify-center rounded-xl text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800"><i data-lucide="x" class="w-5 h-5"></i></button>
          </div>
          <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Шаблоны">
            ${TEMPLATES.map((t) => `
              <button type="button" role="radio" data-tpl="${t.id}" class="tpl-opt group w-full min-w-0 text-left p-4 rounded-2xl border-2 border-gray-200 dark:border-gray-800 hover:border-blue-300 dark:hover:border-blue-700 transition-colors flex gap-3.5 items-start">
                <span class="shrink-0 w-11 h-11 rounded-xl ${ACCENT[t.accent]} flex items-center justify-center"><i data-lucide="${t.icon}" class="w-5 h-5"></i></span>
                <span class="min-w-0 flex-1">
                  <b class="block text-gray-900 dark:text-white">${esc(t.title)}</b>
                  <span class="block mt-0.5 text-sm text-gray-500 dark:text-gray-400 leading-snug">${esc(t.text)}</span>
                  <span class="block mt-2 text-xs text-gray-400 dark:text-gray-500 truncate">${t.columns.map((c) => esc(c[0])).join(' → ')}</span>
                </span>
              </button>`).join('')}
            <button type="button" data-tpl-blank class="w-full min-w-0 text-left p-4 rounded-2xl border-2 border-dashed border-gray-200 dark:border-gray-800 hover:border-gray-300 dark:hover:border-gray-700 transition-colors flex gap-3.5 items-start">
              <span class="shrink-0 w-11 h-11 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-500 flex items-center justify-center"><i data-lucide="plus" class="w-5 h-5"></i></span>
              <span><b class="block text-gray-900 dark:text-white">Пустая доска</b><span class="block mt-0.5 text-sm text-gray-500 dark:text-gray-400 leading-snug">Свои колонки с нуля, в облаке или на устройстве.</span></span>
            </button>
          </div>
          <div class="mt-6 flex flex-col sm:flex-row sm:items-end gap-3">
            <label class="flex-1 min-w-0">
              <span class="text-sm font-medium text-gray-700 dark:text-gray-300">Название проекта</span>
              <input id="tplName" type="text" maxlength="120" class="mt-1.5 w-full h-12 px-4 bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-800 rounded-xl outline-none text-sm dark:text-white focus:border-blue-500">
            </label>
            <button type="button" data-tpl-go class="h-12 px-6 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20"><span>Создать доску</span><i data-lucide="arrow-right" class="w-4 h-4"></i></button>
          </div>
          <p class="mt-3 text-xs text-gray-400 dark:text-gray-500 flex items-center gap-1.5"><i data-lucide="cloud" class="w-3.5 h-3.5"></i> Проект в облаке: откроется с любого устройства, коллег можно позвать по ссылке.</p>
          ${first ? '<button type="button" data-tpl-close class="mt-4 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white underline-offset-4 hover:underline">Пропустить — посмотрю сам</button>' : ''}
        </div>
      </div>`;
    document.body.appendChild(root);

    const name = root.querySelector('#tplName');
    const go = root.querySelector('[data-tpl-go]');
    function select(id) {
      selected = id;
      const tpl = TEMPLATES.find((t) => t.id === id);
      root.querySelectorAll('.tpl-opt').forEach((b) => {
        const on = b.dataset.tpl === id;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.classList.toggle('border-blue-600', on);
        b.classList.toggle('bg-blue-50/60', on);
        b.classList.toggle('dark:bg-blue-500/10', on);
        b.classList.toggle('border-gray-200', !on);
        b.classList.toggle('dark:border-gray-800', !on);
      });
      if (!name.dataset.touched) name.value = tpl.title;
    }
    name.addEventListener('input', () => { name.dataset.touched = '1'; });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
    root.addEventListener('click', (e) => {
      if (e.target === root || e.target.closest('[data-tpl-close]')) return close();
      const opt = e.target.closest('[data-tpl]');
      if (opt) return select(opt.dataset.tpl);
      if (e.target.closest('[data-tpl-blank]')) {
        close();
        if (typeof global.openCreateModal === 'function') global.openCreateModal();
      }
    });
    go.addEventListener('click', async () => {
      go.disabled = true;
      go.querySelector('span').textContent = 'Создаём…';
      try {
        const id = await create(selected, name.value.trim());
        global.location.href = `board.html?b=${encodeURIComponent(id)}`;
      } catch (e) {
        console.error(e);
        go.disabled = false;
        go.querySelector('span').textContent = 'Создать доску';
        if (typeof global.showSystemToast === 'function') global.showSystemToast('Ошибка', 'Не удалось создать проект. Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50 dark:bg-red-900/30');
      }
    });
    document.addEventListener('keydown', onKey, true);
    select('team');
    try { lucide.createIcons({ root }); } catch (e) { try { lucide.createIcons(); } catch (e2) {} }
    setTimeout(() => go.focus({ preventScroll: true }), 50);
  }

  // Первый запуск: у пользователя нет ни одного проекта — предлагаем шаблоны один раз
  function onBoards(count) {
    const user = me();
    if (!user || count > 0 || root) return;
    const key = 'blocko_tpl_offered_' + user.id;
    if (store.get(key)) return;
    store.set(key);
    // Окно приветствия в этот раз не показываем, чтобы не было двух окон подряд
    if (global.BlockoWelcome && global.BlockoWelcome.suppress) global.BlockoWelcome.suppress();
    open({ first: true });
  }

  global.BlockoTemplates = { open, create, build, onBoards, list: TEMPLATES, accent: ACCENT };
})(window);
