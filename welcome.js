/* Приветствие после входа, поддержка проекта (USDT) и обучение карточками. */
(function () {
  'use strict';

  const WALLET = { label: 'USDT · TRC-20 (TRON)', address: 'TUzZTShJoWE889oA6sT5RRqRuY1efsvsFH' };
  // Ссылка ведёт на страницу релизов, а не на сам файл: человек скачивает программу осознанно
  const RELEASES_URL = 'https://github.com/Dev-Geniy/blocko/releases/latest';
  const isDesktopApp = !!window.blockoDesktop;
  const isBoard = /board\.html/.test(location.pathname);

  const store = {
    get(k, s = localStorage) { try { return s.getItem(k); } catch (e) { return null; } },
    set(k, s = localStorage) { try { s.setItem(k, '1'); } catch (e) {} },
  };

  const TOURS = {
    home: [
      { title: 'Добро пожаловать в Blocko', text: 'Шесть коротких карточек, и вы всё освоите. Листайте кнопкой «Далее» или стрелками.' },
      { el: '[onclick="openCreateModal()"]', title: 'Создайте проект', text: 'Нажмите «Новый проект», дайте название и выберите: облачный (для команды) или локальный (только на этом устройстве).' },
      { el: '#boardsGrid', title: 'Ваши проекты', text: 'Здесь все доски. Нажмите на карточку проекта, чтобы открыть её.' },
      { el: '[onclick="promptJoinById()"]', title: 'Работа с командой', text: 'Вас пригласили? Откройте ссылку из приглашения или введите ID проекта здесь.' },
      { el: '#toolsMenuBtn', title: 'Инструменты', text: 'Мои задачи, календарь, планер смен и встреч, аналитика с картой активности и таймер фокуса.' },
      { el: '#dashAvatar', title: 'Подключите Claude', text: 'Нажмите на свою аватарку → «Подключить Claude к Blocko». Скопируйте адрес и добавьте его в Claude: Настройки → Коннекторы. Потом просто пишите Claude: «Создай задачу…», «Что у меня просрочено?» — и он всё сделает в Blocko сам.' },
    ],
    board: [
      { title: 'Это ваша доска', text: 'Колонки — это этапы, карточки — задачи. Всё делается вручную и в пару нажатий.' },
      { el: ['#bmAddTask', '#board [data-action="editCard"]:not([data-card])'], title: 'Добавьте задачу', text: 'Нажмите «Добавить задачу»: название, описание, срок, чек-лист, картинка.' },
      { el: '#board .card-item', fallback: '#board .board-column', title: 'Перетаскивайте', text: 'Возьмите карточку и перенесите в другую колонку. Пунктирная рамка показывает, куда она встанет. На телефоне сначала задержите палец.' },
      { el: ['#bmAddColumn', '#addColumnBtn'], title: 'Новая колонка', text: 'Добавьте свой этап. Колонки тоже можно менять местами: тяните за их заголовок.' },
      { el: ['#shareMenuWrapper', '#bmMenu'], title: 'Пригласите команду', text: 'Отправьте ссылку: редактор меняет задачи, читатель только смотрит.' },
      { el: ['#bmChat', '#btnChat'], title: 'Чат проекта', text: 'Обсуждайте задачи прямо на доске.' },
      { el: '#claudeBanner', title: 'Работайте с Claude', text: 'Подключите своего Claude, и он будет вести эту доску по вашим сообщениям: создавать задачи и таблицы, менять сроки, переносить карточки. Подключение — в профиле на главной.' },
    ],
  };

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    });
    el.append(...kids.flat().filter(Boolean));
    return el;
  }

  // ---------- окно приветствия ----------
  let overlay = null;

  function walletBlock() {
    let img = null;
    if (window.qrcode) {
      const code = window.qrcode(0, 'M');
      code.addData(WALLET.address);
      code.make();
      img = h('img', { alt: 'QR-код кошелька USDT', src: code.createDataURL(4, 8) });
    }
    const copy = h('button', { type: 'button', class: 'bw-chip' }, 'Копировать адрес');
    copy.addEventListener('click', () => navigator.clipboard.writeText(WALLET.address)
      .then(() => { copy.textContent = 'Скопировано ✓'; }, () => { copy.textContent = 'Выделите адрес вручную'; }));
    return h('div', { class: 'bw-wallet' }, img, h('div', {}, h('b', {}, WALLET.label), h('code', {}, WALLET.address), copy));
  }

  // Новогодняя акция: команда на 2027 год (до 31 декабря)
  const PROMO_ENDS = Date.parse('2027-01-01T00:00:00+02:00');
  function promoBlock() {
    if (Date.now() >= PROMO_ENDS) return null;
    const days = Math.ceil((PROMO_ENDS - Date.now()) / 864e5);
    return h('a', { class: 'bw-promo', href: 'billing.html#promo' },
      h('span', { class: 'bw-promo-tag' }, `Осталось ${days} дн.`),
      h('b', {}, 'Команда на весь 2027 год — $290 вместо $400'),
      h('span', {}, '10 мест редакторов + 2 бесплатных · 13 100 ₴ · только до Нового года →'));
  }

  // Донат на банку monobank: ссылка (карта любого банка, Apple Pay, Google Pay) и номер карты банки
  function monoBlock() {
    const pay = window.BLOCKO_PAY || {};
    if (!pay.donateJar && !pay.donateCard) return null;
    const link = pay.donateJar ? h('a', { class: 'bw-mono-btn', href: pay.donateJar, target: '_blank', rel: 'noopener' }, 'Поддержать через monobank') : null;
    let card = null;
    if (pay.donateCard) {
      const copy = h('button', { type: 'button', class: 'bw-chip' }, 'Копировать номер');
      copy.addEventListener('click', () => navigator.clipboard.writeText(pay.donateCard.replace(/\s+/g, ''))
        .then(() => { copy.textContent = 'Скопировано ✓'; }, () => { copy.textContent = 'Выделите номер вручную'; }));
      card = h('div', { class: 'bw-mono-card' }, h('span', {}, 'Карта банки'), h('code', {}, pay.donateCard), copy);
    }
    // Сколько уже собрано на развитие (банка monobank, mono-widget.js)
    const bar = window.BlockoMonoWidget ? BlockoMonoWidget.progress('onDark') : null;
    return h('div', { class: 'bw-mono' }, h('b', {}, 'Гривной · monobank'), h('p', {}, 'Картой любого банка, Apple Pay или Google Pay'), bar, link, card);
  }

  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    if (!store.get('blocko_tour_' + (isBoard ? 'board' : 'home'))) setTimeout(() => tour(), 250);
  }

  function open() {
    if (overlay) return;
    const perk = (title, text) => h('div', {}, h('b', {}, title), h('span', {}, text));
    const start = h('button', { type: 'button', class: 'bw-primary', onclick: close }, 'Начать работу');
    overlay = h('div', { class: 'bw-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Добро пожаловать' },
      h('div', { class: 'bw-box' },
        h('div', { class: 'bw-body' },
          h('h2', {}, 'Добро пожаловать в Blocko'),
          h('p', { class: 'bw-sub' }, 'Для вас и двух коллег — бесплатно, все функции и без рекламы.'),
          h('div', { class: 'bw-perks' },
            perk('Доски и задачи', 'Перетаскивайте карточки между этапами'),
            perk('Команда', 'Приглашения по ссылке, зрители — бесплатно'),
            perk('Офлайн', 'Локальные проекты работают без интернета')),
          promoBlock(),
          h('p', { class: 'bw-sub' }, 'Если Blocko вам помогает, поддержите развитие донатом. Это по желанию.'),
          monoBlock(),
          walletBlock(),
          isDesktopApp ? null : h('p', { class: 'bw-desk' }, 'Есть программа для Windows и Linux — ',
            h('a', { href: RELEASES_URL, target: '_blank', rel: 'noopener' }, 'страница релизов')),
          h('p', { class: 'bw-dev' }, h('a', { href: 'https://chernov.men/', target: '_blank', rel: 'noopener author', title: 'Сайт разработчика: chernov.men' }, h('span', {}, 'Разработчик'), h('img', { src: 'assets/chernov.png', alt: '', width: '22', height: '22' }), h('b', {}, 'Chernov Agency')))),
        h('div', { class: 'bw-foot' },
          h('button', { type: 'button', class: 'bw-ghost', onclick: () => { overlay.remove(); overlay = null; tour(); } }, 'Как это работает?'),
          start)));
    document.body.append(overlay);
    start.focus({ preventScroll: true });
    overlay.querySelector('.bw-body').scrollTop = 0;
  }

  function isPremium(b) {
    if (!b) return false;
    const now = Date.now();
    if (b.plan === 'trial') return Number(b.trialEndsAt) > now;
    if (b.plan === 'team') return !b.paidUntil || Number(b.paidUntil) > now;
    return Number(b.paidSeats) > 0 && Number(b.paidUntil) > now;
  }

  // ---------- обучение ----------
  let state = null;

  function find(step) {
    const list = [].concat(step.el || [], step.fallback || []);
    for (const sel of list) {
      const el = [...document.querySelectorAll(sel)].find((n) => {
        const r = n.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(n).visibility !== 'hidden';
      });
      if (el) return el;
    }
    return null;
  }

  // Подсветка элемента и карточка с текстом рядом с ним
  function position(spot, card, el) {
    const vw = innerWidth, vh = innerHeight;
    let r = el && el.getBoundingClientRect();
    if (r && !r.width && !r.height) r = null;
    if (r) {
      const top = Math.max(4, r.top - 6), left = Math.max(4, r.left - 6);
      Object.assign(spot.style, { top: top + 'px', left: left + 'px', width: Math.min(vw - 4, r.right + 6) - left + 'px', height: Math.min(vh - 4, r.bottom + 6) - top + 'px' });
    } else Object.assign(spot.style, { top: vh / 2 + 'px', left: vw / 2 + 'px', width: '0px', height: '0px' });
    const cw = card.offsetWidth, ch = card.offsetHeight;
    let top = (vh - ch) / 2, left = (vw - cw) / 2;
    if (r) {
      if (r.bottom + ch + 20 < vh) { top = r.bottom + 16; left = r.left + r.width / 2 - cw / 2; }
      else if (r.top - ch - 20 > 0) { top = r.top - ch - 16; left = r.left + r.width / 2 - cw / 2; }
      else if (r.right + cw + 20 < vw) { left = r.right + 16; }
      else if (r.left - cw - 20 > 0) { left = r.left - cw - 16; }
      else top = vh - ch - 12;
    }
    card.style.top = Math.max(12, Math.min(vh - ch - 12, top)) + 'px';
    card.style.left = Math.max(12, Math.min(vw - cw - 12, left)) + 'px';
  }

  function place() {
    if (!state) return;
    position(state.spot, state.card, find(state.steps[state.i]));
  }

  // ---------- одиночная подсказка ----------
  // Как шаг обучения, но подсвеченный элемент остаётся живым: его можно нажать.
  // opts: { el, title, text, ok, watch (селектор кнопок, нажатие = успех), done: { title, text }, onClose }
  let tip = null;
  function closeHint() {
    if (!tip) return;
    const t = tip; tip = null;
    [t.spot, t.card].forEach((n) => n.remove());
    removeEventListener('resize', t.place); removeEventListener('scroll', t.place, true);
    removeEventListener('keydown', t.key, true); document.removeEventListener('click', t.watcher, true);
    if (t.onClose) try { t.onClose(); } catch (e) {}
  }
  function hint(opts) {
    closeHint();
    if (state) end();
    let el = typeof opts.el === 'string' ? find({ el: opts.el }) : opts.el;
    const spot = h('div', { class: 'bt-spot bt-spot-live' });
    const card = h('div', { class: 'bt-card', role: 'dialog', 'aria-label': opts.title });
    const fill = (title, text, btn) => {
      const ok = h('button', { type: 'button', class: 'bw-primary', onclick: closeHint }, btn);
      card.replaceChildren(h('h3', {}, title), h('p', {}, text), h('div', { class: 'bt-row' }, ok));
      return ok;
    };
    fill(opts.title, opts.text, opts.ok || 'Понятно');
    card.addEventListener('click', (e) => e.stopPropagation());
    tip = {
      spot, card, onClose: opts.onClose,
      place: () => tip && position(spot, card, el && el.isConnected ? el : null),
      key: (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeHint(); } },
      watcher: (e) => {
        if (!opts.watch || !e.target.closest(opts.watch)) return;
        const d = opts.done || { title: 'Готово', text: '' };
        spot.style.opacity = '0';
        if (opts.doneEl) el = typeof opts.doneEl === 'string' ? document.querySelector(opts.doneEl) : opts.doneEl;
        fill(d.title, d.text, 'Отлично');
        setTimeout(() => tip && tip.place(), 30);
        setTimeout(() => { if (tip && tip.card === card) closeHint(); }, 6000);
      },
    };
    document.body.append(spot, card);
    addEventListener('resize', tip.place); addEventListener('scroll', tip.place, true);
    addEventListener('keydown', tip.key, true); document.addEventListener('click', tip.watcher, true);
    tip.place();
    return closeHint;
  }

  function show(i) {
    state.i = Math.max(0, Math.min(state.steps.length - 1, i));
    const step = state.steps[state.i];
    const last = state.i === state.steps.length - 1;
    const el = find(step);
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const next = h('button', { type: 'button', class: 'bw-primary', onclick: () => (last ? end() : show(state.i + 1)) }, last ? 'Готово' : 'Далее');
    state.card.replaceChildren(
      h('h3', {}, step.title),
      h('p', {}, step.text),
      h('div', { class: 'bt-dots' }, state.steps.map((_, k) => h('i', k === state.i ? { class: 'on' } : {}))),
      h('div', { class: 'bt-row' },
        last ? null : h('button', { type: 'button', class: 'bw-ghost', onclick: end }, 'Пропустить'),
        state.i ? h('button', { type: 'button', class: 'bw-ghost', onclick: () => show(state.i - 1) }, 'Назад') : null,
        next));
    place();
    next.focus({ preventScroll: true });
  }

  function onKey(e) {
    if (!state) return;
    e.stopPropagation();
    if (e.key === 'Escape') end();
    else if (e.key === 'ArrowRight') show(state.i + 1);
    else if (e.key === 'ArrowLeft') show(state.i - 1);
  }

  function end() {
    if (!state) return;
    store.set('blocko_tour_' + state.name);
    [state.block, state.spot, state.card].forEach((n) => n.remove());
    removeEventListener('resize', place);
    removeEventListener('keydown', onKey, true);
    state = null;
  }

  function tour(name = isBoard ? 'board' : 'home') {
    if (state) return;
    state = { name, steps: TOURS[name], i: 0, block: h('div', { class: 'bt-block' }), spot: h('div', { class: 'bt-spot' }), card: h('div', { class: 'bt-card', role: 'dialog', 'aria-label': 'Обучение' }) };
    // Клики внутри обучения не должны долетать до обработчиков страницы (закрытие панелей и т.п.)
    [state.block, state.card].forEach((n) => n.addEventListener('click', (e) => e.stopPropagation()));
    document.body.append(state.block, state.spot, state.card);
    addEventListener('resize', place);
    addEventListener('keydown', onKey, true);
    show(0);
  }

  window.BlockoWelcome = {
    open,
    tour,
    hint,
    closeHint,
    // Не показывать приветствие в этом сеансе (первый запуск — вместо него окно шаблонов)
    suppress() {
      store.set('blocko_welcome', sessionStorage);
      if (overlay) { overlay.remove(); overlay = null; }
    },
    // Главная: окно приветствия один раз за сеанс входа, обучение — при первом
    // Премиум (оплаченная команда или пробный месяц) окно с донатами сам не получает:
    // поддержать можно по желанию — логотип, «Поддержать проект» в подвале, карточка внизу главной.
    afterLogin() {
      if (store.get('blocko_welcome', sessionStorage)) return;
      store.set('blocko_welcome', sessionStorage);
      const firstTour = () => { if (!store.get('blocko_tour_home')) setTimeout(() => tour(), 600); };
      const B = window.BlockoBilling;
      if (!B || !B.get) { setTimeout(open, 600); return; }
      const timer = new Promise((resolve) => setTimeout(() => resolve(null), 2500));
      Promise.race([B.get().catch(() => null), timer]).then((b) => {
        if (isPremium(b)) firstTour(); else open();
      });
    },
    // Доска: обучение при первом открытии
    boardReady() {
      if (!store.get('blocko_tour_board')) setTimeout(() => tour('board'), 700);
    },
    // Другие страницы (Планер и т.п.): своё обучение
    register(name, steps) { TOURS[name] = steps; },
    // Запуск один раз: ждём, пока уйдёт экран загрузки страницы
    startOnce(name, delay = 500) {
      if (!TOURS[name] || store.get('blocko_tour_' + name)) return;
      const loaderGone = () => {
        const l = document.getElementById('globalLoader');
        return !l || l.classList.contains('hidden') || l.classList.contains('is-done') || getComputedStyle(l).opacity === '0';
      };
      let tries = 0;
      const wait = () => (loaderGone() || ++tries > 60 ? setTimeout(() => tour(name), delay) : setTimeout(wait, 250));
      wait();
    },
  };
})();
