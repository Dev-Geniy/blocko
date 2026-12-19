// ==========================================
// Старт новой доски (board.html): выбор шаблона на пустой доске
//
// Ряд шаблонов (кликабельные): нажали → контурный набросок колонок и
// карточек → «Применить шаблон?» Применить / Отмена. Как только на доске
// появились задачи (шаблон или свои), панель уходит.
// Плашку «С чего начать» с тремя шагами (Доска создана / Шаблон выбран /
// Пригласите команду) убрали 19.12.2026: она закрывала доску. Пригласить
// команду — кнопка «Пригласить» в шапке; подсказка по ней (showInvite)
// осталась для ссылки с главной board.html?b=…&invite=1.
//
// Показывается владельцу новой доски (создана за последние 14 дней),
// пока «×» не нажат: выбор запоминается в браузере. Офлайн-доска — тоже.
// Зависит от глобальных boardData, columns, allCards, isLocalBoard, BOARD_ID,
// currentUser, currentSpaceId, db, firebase, persist, render
// (объявлены в board.html) и от templates.js.
// ==========================================
(function (global) {
  'use strict';

  const DAY = 864e5;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Глобальные переменные board.html объявлены через let/const — читаем их по имени
  /* eslint-disable no-undef */
  const G = {
    boardData: () => boardData, columns: () => columns, allCards: () => allCards, isLocalBoard: () => isLocalBoard,
    BOARD_ID: () => BOARD_ID, currentUser: () => currentUser, currentSpaceId: () => currentSpaceId, db: () => db,
  };
  /* eslint-enable no-undef */
  const g = (name) => { try { return G[name](); } catch (e) { return undefined; } };
  const key = () => 'blocko_board_start_' + g('BOARD_ID');
  const readState = () => { try { return JSON.parse(localStorage.getItem(key()) || '{}') || {}; } catch (e) { return {}; } };
  const saveState = (patch) => { try { localStorage.setItem(key(), JSON.stringify({ ...readState(), ...patch })); } catch (e) {} };

  let panel = null;

  function createdAtMs(b) {
    const c = b && b.createdAt;
    if (!c) return 0;
    if (typeof c === 'number') return c;
    if (c.toMillis) return c.toMillis();
    if (c.seconds) return c.seconds * 1000;
    return 0;
  }

  function liveCards() {
    const local = g('isLocalBoard');
    if (local) return (g('columns') || []).flatMap((c) => (c.cards || [])).filter((c) => !c.archived);
    return (g('allCards') || []).filter((c) => !c.archived);
  }

  function context() {
    const b = g('boardData');
    const user = g('currentUser');
    if (!b || !user) return null;
    const local = !!g('isLocalBoard');
    const isOwner = local || b.owner === user.id;
    const members = local ? 1 : (b.members || []).length;
    const fresh = Date.now() - createdAtMs(b) < 14 * DAY || (local && !createdAtMs(b));
    return { b, user, local, isOwner, members, fresh, cards: liveCards().length, st: readState(), space: g('currentSpaceId') || 'default' };
  }

  // ---------- разметка ----------
  function html(ctx) {
    const T = global.BlockoTemplates;
    const tplDone = !!ctx.st.template || ctx.cards > 0;
    if (tplDone || ctx.space !== 'default' || !T) return '';
    return `<div class="bs-head"><span class="bs-row-title"><span>Начните с шаблона</span><small>Нажмите — покажем, как будет выглядеть доска</small></span>
        <button type="button" class="bs-x" data-bs-close title="Скрыть" aria-label="Скрыть подсказки">${'<i data-lucide="x" class="w-4 h-4"></i>'}</button></div>
      <div class="bs-tpls" role="list">
        ${T.list.map((t) => `<button type="button" role="listitem" class="bs-tpl" data-bs-tpl="${esc(t.id)}">
            <span class="bs-tpl-ic ${T.accent[t.accent] || ''}"><i data-lucide="${esc(t.icon)}" class="w-5 h-5"></i></span>
            <b>${esc(t.title)}</b><span>${esc(t.text)}</span></button>`).join('')}
      </div>`;
  }

  // ---------- место на экране ----------
  // Панель лежит поверх фона доски по центру и не сдвигает колонки
  function host() {
    const main = document.getElementById('mainScroll');
    const h = main && main.parentElement;
    if (h && getComputedStyle(h).position === 'static') h.style.position = 'relative';
    return h;
  }

  function remove(animated) {
    if (!panel) return;
    const el = panel;
    panel = null;
    if (!animated) { el.remove(); return; }
    el.classList.add('is-leaving');
    setTimeout(() => { el.remove(); }, 420);
  }

  function update() {
    const ctx = context();
    if (!ctx || !ctx.isOwner || !ctx.fresh || ctx.st.closed || ctx.st.done) return remove(false);
    paint(ctx);
  }

  function paint(ctx) {
    const markup = html(ctx);
    if (!markup) return remove(false);
    const h = host();
    if (!h) return;
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'boardStart';
      panel.className = 'bs-panel';
      panel.setAttribute('aria-label', 'Начните с шаблона');
      panel.addEventListener('click', onClick);
      h.appendChild(panel);
    }
    if (panel.dataset.sig !== markup) {
      panel.innerHTML = markup;
      panel.dataset.sig = markup;
      try { lucide.createIcons({ root: panel }); } catch (e) { try { lucide.createIcons(); } catch (e2) {} }
    }
  }

  // Подсказка «Пригласить» (ссылка с главной …&invite=1) — три подсказки подряд:
  // 1) кнопка «Пригласить»; 2) ссылка «Для редактора» — для коллег; 3) «Для зрителя» — для клиентов и наблюдателей
  function showInvite() {
    const W = global.BlockoWelcome;
    if (!W || !W.hint) return;
    const sent = (role) => ({
      title: 'Ссылка скопирована',
      text: role === 'viewer'
        ? 'Отправьте её клиенту или наблюдателю. Он увидит доску и сможет писать в чат, но ничего не изменит.'
        : 'Отправьте её коллеге в мессенджер. Открыв ссылку, коллега сразу появится в команде проекта.',
    });
    const roleOf = (t) => (/viewer/.test((t.closest('[onclick]') || t).getAttribute('onclick') || '') ? 'viewer' : 'editor');
    const desk = document.getElementById('shareMenuWrapper');
    const deskVisible = desk && desk.getBoundingClientRect().width > 0;
    if (!deskVisible) {
      const mm = document.getElementById('mobileMenuDropdown');
      if (mm) mm.classList.remove('hidden');
      const btn = document.getElementById('mobileInviteBtn');
      if (!btn) return;
      btn.scrollIntoView({ block: 'nearest' });
      W.hint({ el: btn, title: 'Пригласите коллег',
        text: 'Ссылка из «Скопировать инвайт» — для коллег-редакторов: они создают и двигают задачи. Клиентам и наблюдателям давайте ссылку «Для зрителя» из меню «Пригласить» на компьютере — они видят доску и пишут в чат, но ничего не меняют.',
        watch: '#mobileInviteBtn', done: sent('editor'), doneEl: '#bmMenu' });
      return;
    }
    const menu = document.getElementById('shareMenuDropdown');
    const openMenu = () => { if (menu) menu.classList.remove('hidden'); };
    const closeMenu = () => { if (menu) menu.classList.add('hidden'); };
    const watchCopy = '#shareMenuDropdown [onclick^="copyShareLink"]';
    const done = (t) => sent(roleOf(t));

    const step3 = () => { openMenu(); W.hint({
      el: '#shareMenuDropdown [onclick*="viewer"]', step: [3, 3],
      title: '«Для зрителя» — клиенты и наблюдатели',
      text: 'Клиент, руководитель или подрядчик видит всю доску и ход работы и общается с командой в чате, но редактировать ничего не может. Нажмите — ссылка скопируется.',
      ok: 'Понятно', watch: watchCopy, done, doneEl: '#shareLinkContainer', onClose: closeMenu }); };
    const step2 = () => { openMenu(); W.hint({
      el: '#shareMenuDropdown [onclick*="editor"]', step: [2, 3],
      title: '«Для редактора» — коллеги по работе',
      text: 'Так приглашайте тех, кто работает на доске: они создают и перетаскивают задачи, пишут комментарии и отмечают сделанное. Нажмите — ссылка скопируется.',
      ok: 'Далее', onOk: step3, watch: watchCopy, done, doneEl: '#shareLinkContainer', onClose: closeMenu }); };
    W.hint({
      el: '#shareLinkContainer', step: [1, 3],
      title: 'Кнопка «Пригласить»',
      text: 'Здесь приглашают людей в проект. Нажмите её — откроется меню с двумя ссылками: для коллег и для клиентов.',
      ok: 'Далее', onOk: step2, watch: '#shareLinkContainer', onWatch: () => setTimeout(step2, 60) });
  }

  function onClick(e) {
    if (e.target.closest('[data-bs-close]')) { saveState({ closed: true }); remove(true); return; }
    const t = e.target.closest('[data-bs-tpl]');
    if (t) preview(t.dataset.bsTpl);
  }

  // ---------- набросок шаблона и подтверждение ----------
  let modal = null;
  function closePreview() { if (modal) { modal.remove(); modal = null; document.removeEventListener('keydown', onKey, true); } }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closePreview(); } }

  function preview(tplId) {
    const T = global.BlockoTemplates;
    const b = T && T.build(tplId, null);
    if (!b) return;
    closePreview();
    const cols = b.columns.map((c) => {
      const cards = b.cards.filter((x) => x.columnId === c.id);
      return `<div class="bs-sk-col"><div class="bs-sk-colhead"><i></i>${esc(c.name)}<em>${cards.length}</em></div>
        ${cards.map((x) => `<div class="bs-sk-card"><span>${esc(x.title)}</span>${x.checklist.length ? `<small>☐ ${x.checklist.length}</small>` : ''}${x.dueDate ? '<small>срок</small>' : ''}</div>`).join('')}
        ${cards.length ? '' : '<div class="bs-sk-card is-empty"></div>'}</div>`;
    }).join('');
    modal = document.createElement('div');
    modal.className = 'bs-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'bsModalTitle');
    modal.innerHTML = `<div class="bs-modal-box">
        <p class="bs-modal-kicker">Так будет выглядеть доска</p>
        <h2 id="bsModalTitle">Применить шаблон «${esc(b.tpl.title)}»?</h2>
        <p class="bs-modal-sub">${b.columns.length} колонки, ${b.cards.length} задач-примеров и теги. Примеры подписаны «Пример:» — их легко заменить.</p>
        <div class="bs-sketch">${cols}</div>
        <div class="bs-modal-actions">
          <button type="button" class="bs-btn" data-bs-cancel>Отмена</button>
          <button type="button" class="bs-btn bs-btn-primary" data-bs-apply>Применить</button>
        </div></div>`;
    modal.addEventListener('click', async (e) => {
      if (e.target === modal || e.target.closest('[data-bs-cancel]')) return closePreview();
      const go = e.target.closest('[data-bs-apply]');
      if (!go) return;
      go.disabled = true; go.textContent = 'Применяем…';
      try {
        await apply(tplId);
        closePreview();
        update();
      } catch (err) {
        console.error(err);
        go.disabled = false; go.textContent = 'Применить';
        if (typeof global.showSystemToast === 'function') global.showSystemToast('Не получилось', 'Шаблон не применился. Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50');
      }
    });
    document.body.appendChild(modal);
    document.addEventListener('keydown', onKey, true);
    setTimeout(() => { const a = modal && modal.querySelector('[data-bs-apply]'); if (a) a.focus({ preventScroll: true }); }, 30);
  }

  async function apply(tplId) {
    const user = g('currentUser');
    const author = user ? { id: user.id, name: user.name || '', avatar: user.avatar || '' } : null;
    const b = global.BlockoTemplates.build(tplId, author);
    const boardData = g('boardData');
    // Заменяем только колонки главной вкладки (они пустые), колонки других вкладок не трогаем
    const others = (g('columns') || []).filter((c) => (c.spaceId || 'default') !== 'default');
    const existingTags = (boardData.tags || []).filter((t) => !b.tags.some((n) => n.name === t.name));
    const tags = [...b.tags, ...existingTags];
    if (g('isLocalBoard')) {
      const cols = b.columns.map((c) => ({ ...c, cards: b.cards.filter((x) => x.columnId === c.id) }));
      const local = JSON.parse(localStorage.getItem('blocko_local_boards') || '{}');
      const id = g('BOARD_ID');
      if (!local[id]) throw new Error('no_local_board');
      local[id] = { ...local[id], columns: [...cols, ...others], tags };
      localStorage.setItem('blocko_local_boards', JSON.stringify(local));
      saveState({ template: tplId });
      location.reload();
      return;
    }
    const ref = g('db').collection('boards').doc(g('BOARD_ID'));
    await ref.update({ columns: [...b.columns, ...others], tags, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
    const batch = g('db').batch();
    b.cards.forEach((c) => batch.set(ref.collection('cards').doc(c.id), { ...c, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }));
    await batch.commit();
    saveState({ template: tplId });
    if (typeof global.showSystemToast === 'function') global.showSystemToast('Шаблон применён', 'Замените примеры своими задачами — и вперёд.', 'check', 'text-emerald-500', 'bg-emerald-50 dark:bg-emerald-900/20');
  }

  global.BlockoBoardStart = { update, preview, invite: showInvite };
})(window);
