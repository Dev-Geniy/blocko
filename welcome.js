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

  // Шаги обучения. el — что подсветить (первый видимый из списка), fallback — если основного нет.
  // Шаг, для которого на экране ничего не нашлось, пропускается (кроме шагов без el).
  // lazy — элемент может появиться позже старта обучения (лента Claude ждёт ответа сервера):
  // такой шаг проверяется, когда до него дошли, и пропускается, только если элемента так и нет.
  const TOURS = {
    home: [
      { title: 'Добро пожаловать в Blocko', text: 'Покажем главное за минуту. Листайте кнопкой «Далее» или стрелками, Esc — закрыть.' },
      { el: '[onclick="openCreateModal()"]', title: 'Создайте проект', text: 'Нажмите «Новый проект», дайте название и выберите: облачный — для работы с командой, локальный — только на этом устройстве. Готовые шаблоны помогут начать за минуту.' },
      { el: '#boardsGrid', title: 'Ваши проекты', text: 'Здесь все доски. На карточке видно, сколько задач сделано. Нажмите на проект, чтобы открыть его, шестерёнка — переименовать, сменить вид или удалить.' },
      { el: ['#searchInput', '#searchInputMobile'], title: 'Быстрый поиск', text: 'Начните вводить название — список проектов сразу отфильтруется.' },
      { el: '[onclick="promptJoinById()"]', title: 'Вас пригласили?', text: 'Откройте ссылку из приглашения или введите здесь ID проекта, который прислал коллега.' },
      { el: '#dmBtn', title: 'Личные сообщения', text: 'Пишите коллегам напрямую. Переписку можно удалить у себя или у обоих — второй человек подтверждает.' },
      { el: '#toolsMenuBtn', title: 'Инструменты', text: 'Все задачи из всех проектов в одном списке, календарь сроков, планер смен и встреч, аналитика, рассылки и таймер фокуса.' },
      { el: '#dashAvatar', title: 'Подключите Claude', text: 'Нажмите на аватарку → «Подключить Claude к Blocko». Скопируйте адрес и добавьте его в Claude: Настройки → Коннекторы. Дальше просто пишите: «Создай задачу…», «Что у меня просрочено?»' },
      { el: '[onclick="BlockoWelcome.tour()"]', title: 'Обучение всегда под рукой', text: 'Захотите пройти его снова — ссылка «Обучение» внизу страницы. На каждой доске и в инструментах есть своё короткое обучение.' },
    ],
    board: [
      { title: 'Это ваша доска', text: 'Колонки — этапы работы, карточки — задачи. Покажем, как здесь всё устроено: {n} коротких шагов.' },
      { el: ['#boardSpacesContainer', '#bmChips'], title: 'Вкладки и колонки', text: 'Вверху — вкладки проекта: отдельные разделы, например «Задачи» и «Клиенты». На телефоне здесь колонки: нажмите, чтобы перейти к нужной.' },
      { el: ['#bmAddTask', '#board [data-action="editCard"]:not([data-card])'], title: 'Добавьте задачу', text: 'Нажмите «Добавить задачу»: название, описание, срок, приоритет, подзадачи, файлы и картинки.' },
      { el: '#board [data-dblaction="quickAdd"]', title: 'Быстрая задача', text: 'Двойной клик по пустому месту колонки — и пишите сразу: «Позвонить клиенту завтра !» — срок и приоритет поставятся сами. Работают «сегодня», «в пятницу», «через 3 дня», «25.12», «!» и «!!».' },
      { el: '#board .card-item', fallback: '#board .board-column', title: 'Карточка задачи', text: 'Нажмите на карточку, чтобы открыть её: срок одной кнопкой, чек-лист, комментарии, ответственные и история.' },
      { el: '#board .card-item', fallback: '#board .board-column', title: 'Перетаскивайте', text: 'Возьмите карточку и перенесите в другую колонку — пунктирная рамка покажет, куда она встанет. На телефоне сначала задержите палец на секунду.' },
      { el: ['#bmAddColumn', '#addColumnBtn'], title: 'Новая колонка', text: 'Добавьте свой этап. Колонки тоже можно менять местами: тяните за заголовок.' },
      { el: '#board [data-action="editCol"]', title: 'Настройки колонки', text: 'Три точки у названия: переименовать, выбрать цвет, задать лимит задач в работе и порядок сортировки.' },
      { el: ['#boardSearch', '#tagFilterWrapper'], title: 'Поиск и теги', text: 'Найдите задачу по словам или оставьте на доске только карточки с нужным тегом.' },
      { el: ['#shareMenuWrapper', '#bmMenu'], title: 'Пригласите команду', text: 'Скопируйте ссылку и отправьте коллеге: редактор меняет задачи, зритель только смотрит и пишет в чат — бесплатно. На телефоне ссылка — в меню «Ещё».' },
      { el: ['#btnChat', '#bmChat'], title: 'Чат проекта', text: 'Обсуждайте работу прямо на доске — всё в одном месте, без лишних мессенджеров.' },
      { el: ['[onclick="toggleArchive()"]', '#bmMenu'], title: 'Архив и настройки', text: 'Выполненное убирайте в архив — оттуда задачу можно вернуть. В настройках проекта: фон, теги и доступ. На телефоне всё это в меню «Ещё».' },
      // Лента Claude внизу экрана (claude-banner.js): есть, пока Claude не подключён
      { el: '#claudeBanner', lazy: true, title: 'Работайте с Claude', text: 'Лента внизу экрана — для Claude. Нажмите в ней «Подключить», и Claude будет вести эту доску по вашим сообщениям: создавать задачи, менять сроки, переносить карточки.' },
    ],
  };

  // Обучение не открываем поверх других окон: ждём, пока закроются модалки, окно приветствия,
  // окно согласия на cookie, выбор шаблона и экран загрузки.
  const BLOCKERS = ['.bw-overlay', '.bs-modal', '#consentBanner', '#globalLoader', '.glass-modal', '[role="dialog"][aria-modal="true"]', '#boardStart:not(.is-docked)', '.bt-spot-live'];
  function blocked() {
    return BLOCKERS.some((sel) => [...document.querySelectorAll(sel)].some((n) => {
      if (n.classList.contains('hidden') || n.classList.contains('is-done')) return false;
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
      const r = n.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }));
  }
  function whenClear(fn, ms = 400) {
    let calm = 0;
    const tick = () => {
      if (document.visibilityState === 'visible' && !blocked()) { if (++calm >= 2) return fn(); }
      else calm = 0;
      setTimeout(tick, ms);
    };
    setTimeout(tick, ms);
  }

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
    if (!store.get('blocko_tour_' + (isBoard ? 'board' : 'home'))) whenClear(() => tour());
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
    // Переход к следующей подсказке цепочки: закрываем эту без onClose и открываем следующую
    const goOn = (fn) => { if (tip) tip.onClose = null; closeHint(); fn(); };
    const fill = (title, text, btn, onOk) => {
      const ok = h('button', { type: 'button', class: 'bw-primary', onclick: onOk ? () => goOn(onOk) : closeHint }, btn);
      const row = [ok];
      if (opts.step) row.unshift(h('span', { class: 'bt-dots', 'aria-hidden': 'true' }, ...Array.from({ length: opts.step[1] }, (_, i) => h('i', { class: i === opts.step[0] - 1 ? 'on' : '' }))));
      card.replaceChildren(h('h3', {}, title), h('p', {}, text), h('div', { class: 'bt-row' }, ...row));
      return ok;
    };
    fill(opts.title, opts.text, opts.ok || 'Понятно', opts.onOk);
    card.addEventListener('click', (e) => e.stopPropagation());
    tip = {
      spot, card, onClose: opts.onClose,
      place: () => tip && position(spot, card, el && el.isConnected ? el : null),
      key: (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeHint(); } },
      watcher: (e) => {
        if (!opts.watch || !e.target.closest(opts.watch)) return;
        if (opts.onWatch) { const fn = opts.onWatch; setTimeout(() => goOn(fn), 0); return; }
        const d = typeof opts.done === 'function' ? opts.done(e.target) : (opts.done || { title: 'Готово', text: '' });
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
    if (step.lazy && step.el && !find(step)) {
      state.steps.splice(state.i, 1);
      if (!state.steps.length) return end();
      return show(state.i);
    }
    const last = state.i === state.steps.length - 1;
    const el = find(step);
    if (el) {
      // Подсвеченное должно быть видно целиком и не прятаться под карточкой с текстом
      const r = el.getBoundingClientRect();
      // Лента Claude внизу (claude-banner.js) закрывает низ экрана — то, что под ней, считаем невидимым
      const cb = document.getElementById('claudeBanner');
      const cbTop = cb && !cb.contains(el) && Number(getComputedStyle(cb).opacity) > 0 ? cb.getBoundingClientRect().top : innerHeight;
      const fits = r.top >= 8 && r.bottom <= Math.min(innerHeight, cbTop) - 8 && r.left >= 0 && r.right <= innerWidth;
      if (!fits) el.scrollIntoView({ block: r.height > innerHeight * 0.6 ? 'start' : 'center', inline: 'nearest' });
    }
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
    setTimeout(place, 350); // после плавной прокрутки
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
    removeEventListener('scroll', place, true);
    removeEventListener('keydown', onKey, true);
    state = null;
  }

  function tour(name = isBoard ? 'board' : 'home') {
    if (state) return;
    const steps = (TOURS[name] || []).filter((st) => !st.el || st.lazy || find(st)).map((st) => ({ ...st, text: st.text.replace('{n}', String((TOURS[name] || []).filter((x) => !x.el || find(x)).length - 1)) }));
    if (!steps.length) return;
    state = { name, steps, i: 0, block: h('div', { class: 'bt-block' }), spot: h('div', { class: 'bt-spot' }), card: h('div', { class: 'bt-card', role: 'dialog', 'aria-label': 'Обучение' }) };
    // Клики внутри обучения не должны долетать до обработчиков страницы (закрытие панелей и т.п.)
    [state.block, state.card].forEach((n) => n.addEventListener('click', (e) => e.stopPropagation()));
    document.body.append(state.block, state.spot, state.card);
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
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
      const firstTour = () => { if (!store.get('blocko_tour_home')) whenClear(() => { if (!store.get('blocko_tour_home')) tour(); }); };
      const B = window.BlockoBilling;
      if (!B || !B.get) { setTimeout(open, 600); return; }
      const timer = new Promise((resolve) => setTimeout(() => resolve(null), 2500));
      Promise.race([B.get().catch(() => null), timer]).then((b) => {
        if (isPremium(b)) firstTour(); else open();
      });
    },
    // Доска: обучение при первом открытии
    boardReady() {
      if (!store.get('blocko_tour_board')) whenClear(() => { if (!store.get('blocko_tour_board')) tour('board'); });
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
      const wait = () => (loaderGone() || ++tries > 60 ? setTimeout(() => whenClear(() => { if (!store.get('blocko_tour_' + name)) tour(name); }), delay) : setTimeout(wait, 250));
      wait();
    },
  };
})();
