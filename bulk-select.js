// Выделение нескольких карточек на доске (пункт 44 списка улучшений):
// перенести в колонку, добавить тег или отправить в архив одним действием.
// Как выделить: Shift / Ctrl / Cmd + клик по карточке, или кнопка «Выбрать несколько»
// (в шапке и в мобильном меню) — тогда обычный клик по карточке выделяет её.
// Работает поверх board.html: использует его глобальные columns, allCardsMap, isLocalBoard и т.д.
(function () {
  'use strict';
  const S = { mode: false, ids: new Set() };

  const canEdit = () => {
    if (isLocalBoard) return true;
    const u = (boardData && boardData.users && currentUser) ? boardData.users[currentUser.id] : null;
    return !u || u.role !== 'viewer';
  };
  const cssEsc = (s) => (window.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&');

  function findCard(id) {
    const k = String(id);
    if (!isLocalBoard) {
      const c = allCardsMap.get(k);
      return c && !c.archived ? { card: c, colId: c.columnId } : null;
    }
    for (const col of columns) {
      const c = (col.cards || []).find(x => String(x.id) === k);
      if (c) return c.archived ? null : { card: c, colId: col.id };
    }
    return null;
  }
  const selected = () => Array.from(S.ids).map(findCard).filter(Boolean);
  const spaceCols = () => columns.filter(c => (c.spaceId || 'default') === (typeof currentSpaceId !== 'undefined' ? currentSpaceId : 'default'));
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return (m === 1 && h !== 11) ? a : (m >= 2 && m <= 4 && (h < 12 || h > 14)) ? b : c; };
  const tasksWord = (n) => `${n} ${plural(n, 'задачу', 'задачи', 'задач')}`;

  // Подсветка выделенных — через отдельный <style>, чтобы переживать любые перерисовки доски
  function paint() {
    let st = document.getElementById('bulkSelStyle');
    if (!st) { st = document.createElement('style'); st.id = 'bulkSelStyle'; document.head.appendChild(st); }
    const rules = Array.from(S.ids).map(id => `.card-item[data-card="${cssEsc(id)}"]`).join(',');
    st.textContent = (rules ? `${rules}{outline:2px solid #3b82f6;outline-offset:2px;background-color:rgba(59,130,246,.06)}` : '') +
      (S.mode ? '#board .card-item{cursor:pointer}' : '');
    renderBar();
  }

  function ensureBar() {
    let bar = document.getElementById('bulkBar');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'bulkBar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Действия с выбранными задачами');
    bar.className = 'hidden fixed left-1/2 -translate-x-1/2 z-[900] w-[calc(100%-1.5rem)] max-w-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl px-3 py-2.5 flex flex-wrap items-center gap-2';
    bar.style.bottom = 'calc(env(safe-area-inset-bottom, 0px) + 16px)';
    document.body.appendChild(bar);
    bar.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'bulkMoveSel' && t.value) { const v = t.value; t.value = ''; bulkMove(v); }
      if (t.id === 'bulkTagSel' && t.value) { const v = t.value; t.value = ''; bulkTag(v); }
    });
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-bulk]');
      if (!b) return;
      if (b.dataset.bulk === 'archive') bulkArchive();
      if (b.dataset.bulk === 'close') exitBulk();
    });
    return bar;
  }

  function renderBar() {
    const bar = ensureBar();
    const n = selected().length;
    if (!S.mode && !n) { bar.classList.add('hidden'); return; }
    const selCls = 'h-9 max-w-[11rem] px-2.5 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-sm dark:text-white outline-none cursor-pointer disabled:opacity-40';
    const cols = spaceCols();
    const tags = (typeof getBoardTags === 'function' ? getBoardTags() : []);
    bar.innerHTML = `
      <span class="text-sm font-semibold text-gray-900 dark:text-white whitespace-nowrap mr-auto">${n ? `Выбрано: ${n}` : 'Нажимайте на задачи, чтобы выбрать'}</span>
      <select id="bulkMoveSel" class="${selCls}" ${n ? '' : 'disabled'} aria-label="Перенести выбранные в колонку"><option value="">Перенести в…</option>${cols.map(c => `<option value="${esc(String(c.id))}">${esc(c.name || 'Колонка')}</option>`).join('')}</select>
      <select id="bulkTagSel" class="${selCls}" ${n && tags.length ? '' : 'disabled'} aria-label="Добавить тег выбранным"><option value="">Добавить тег…</option>${tags.map(t => `<option value="${esc(String(t.id))}">${esc(t.name || 'Тег')}</option>`).join('')}</select>
      <button type="button" data-bulk="archive" ${n ? '' : 'disabled'} class="h-9 px-3 rounded-lg text-sm font-medium text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 hover:bg-amber-100 dark:hover:bg-amber-900/50 inline-flex items-center gap-1.5 disabled:opacity-40"><i data-lucide="archive" class="w-4 h-4"></i>В архив</button>
      <button type="button" data-bulk="close" title="Снять выделение (Esc)" aria-label="Снять выделение" class="w-9 h-9 rounded-lg text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 inline-flex items-center justify-center"><i data-lucide="x" class="w-4 h-4"></i></button>`;
    bar.classList.remove('hidden');
    if (window.lucide) lucide.createIcons({ root: bar });
  }

  function toggle(id) {
    const k = String(id);
    if (S.ids.has(k)) S.ids.delete(k); else S.ids.add(k);
    paint();
  }
  function enterBulk() {
    if (!canEdit()) return showSystemToast('Только для редакторов', 'Менять задачи пачкой может тот, у кого есть права на редактирование проекта.', 'lock', 'text-gray-500', 'bg-gray-50 dark:bg-gray-800');
    S.mode = true; paint();
  }
  function exitBulk() {
    S.mode = false; S.ids.clear(); paint();
  }

  // Применить изменения к выбранным одним заходом: локально — одна запись и одна перерисовка, в облаке — один batch
  async function apply(list, makeUpdate) {
    if (isLocalBoard) {
      const byId = new Map(list.map(x => [String(x.card.id), x]));
      const moved = [];
      columns.forEach(col => {
        col.cards = (col.cards || []).filter(c => {
          const x = byId.get(String(c.id));
          if (!x) return true;
          const upd = makeUpdate(x);
          Object.assign(c, upd);
          if (upd.columnId !== undefined && String(upd.columnId) !== String(col.id)) { moved.push(c); return false; }
          return true;
        });
      });
      const touched = new Set();
      moved.forEach(c => { const to = columns.find(col => col.id == c.columnId); if (to) { (to.cards = to.cards || []).push(c); touched.add(to); } });
      touched.forEach(col => col.cards.sort((a, b) => (a.order || 0) - (b.order || 0)));
      persist(); render();
      return;
    }
    const batch = db.batch();
    const ref = db.collection('boards').doc(BOARD_ID).collection('cards');
    list.forEach(x => batch.update(ref.doc(String(x.card.id)), { ...makeUpdate(x), updatedAt: firebase.firestore.FieldValue.serverTimestamp() }));
    await batch.commit();
  }
  const fail = (err) => { console.error('Bulk error:', err); showSystemToast('Не получилось', 'Изменения не сохранились. Попробуйте ещё раз.', 'alert-triangle', 'text-red-500', 'bg-red-50'); };
  const log = (text, icon) => { if (!isLocalBoard && typeof logActivity === 'function') logActivity(text, icon); };

  async function bulkMove(toColId) {
    const list = selected();
    const to = columns.find(c => String(c.id) === String(toColId));
    if (!list.length || !to) return;
    const go = list.filter(x => String(x.colId) !== String(to.id));
    if (!go.length) return showSystemToast('Уже там', `Выбранные задачи уже в «${to.name || 'колонке'}».`, 'info', 'text-blue-500', 'bg-blue-50 dark:bg-blue-900/30');
    const base = (to.cards || []).filter(c => !c.archived).length;
    const before = go.map(x => ({ card: { ...x.card }, colId: x.colId, order: x.card.order || 0 }));
    try {
      await apply(go, (x) => ({ columnId: to.id, order: base + go.indexOf(x) }));
      exitBulk();
      log(`Переместил(а) ${tasksWord(go.length)} в "${to.name || '...'}"`, 'move');
      setUndoAction(() => apply(before.map(b => ({ card: { id: b.card.id } , colId: to.id, b })), (x) => ({ columnId: x.b.colId, order: x.b.order })).catch(fail),
        `${tasksWord(go.length)} в «${to.name || 'колонке'}»`, { title: 'Перенесли', icon: 'move', color: 'text-blue-500', bg: 'bg-blue-50 dark:bg-blue-900/30' });
      // Повторяющиеся задачи и зависимости — как при обычном переносе
      if (typeof spawnRepeatAfterMove === 'function') before.forEach(b => spawnRepeatAfterMove(b.card, b.colId, to.id));
    } catch (err) { fail(err); }
  }

  async function bulkTag(tagId) {
    const list = selected();
    if (!list.length) return;
    const tag = (getBoardTags() || []).find(t => String(t.id) === String(tagId));
    const need = list.filter(x => !(Array.isArray(x.card.tags) && x.card.tags.includes(tagId)));
    if (!need.length) return showSystemToast('Тег уже стоит', `У всех выбранных задач уже есть «${tag ? tag.name : 'этот тег'}».`, 'info', 'text-blue-500', 'bg-blue-50 dark:bg-blue-900/30');
    const before = need.map(x => ({ id: x.card.id, colId: x.colId, tags: Array.isArray(x.card.tags) ? [...x.card.tags] : [] }));
    try {
      await apply(need, (x) => ({ tags: [...(Array.isArray(x.card.tags) ? x.card.tags : []), tagId] }));
      paint();
      log(`Добавил(а) тег "${tag ? tag.name : ''}" к ${need.length} ${plural(need.length, 'задаче', 'задачам', 'задачам')}`, 'tag');
      setUndoAction(() => apply(before.map(b => ({ card: { id: b.id }, colId: b.colId, b })), (x) => ({ tags: x.b.tags })).catch(fail),
        `Тег «${tag ? tag.name : ''}» у ${need.length} ${plural(need.length, 'задачи', 'задач', 'задач')}`, { title: 'Тег добавлен', icon: 'tag', color: 'text-pink-500', bg: 'bg-pink-50 dark:bg-pink-900/30' });
    } catch (err) { fail(err); }
  }

  function bulkArchive() {
    const list = selected();
    if (!list.length) return;
    openConfirmModal(`Отправить ${tasksWord(list.length)} в архив?`, 'Они исчезнут с доски, но останутся в разделе «Архив». Можно вернуть сразу из уведомления.', 'В архив', false, async () => {
      const ids = list.map(x => ({ card: { id: x.card.id }, colId: x.colId }));
      try {
        await apply(ids, () => ({ archived: true }));
        exitBulk();
        log(`Отправил(а) ${tasksWord(ids.length)} в архив`, 'archive');
        setUndoAction(() => apply(ids, () => ({ archived: false })).catch(fail),
          `${tasksWord(ids.length)} в архиве.`, { title: 'В архиве', icon: 'archive', color: 'text-amber-500', bg: 'bg-amber-50 dark:bg-amber-900/20' });
      } catch (err) { fail(err); }
    });
  }

  // Клик по карточке: с Shift/Ctrl/Cmd или в режиме выбора — выделить, а не открыть.
  // Перехватываем на фазе захвата, раньше общего обработчика доски.
  window.addEventListener('click', (e) => {
    const cardEl = e.target.closest && e.target.closest('.card-item[data-card]');
    if (!cardEl || !cardEl.closest('#board')) return;
    const withKey = e.shiftKey || e.ctrlKey || e.metaKey;
    if (!S.mode && !withKey) return;
    if (!canEdit()) return;
    e.preventDefault();
    e.stopPropagation();
    toggle(cardEl.dataset.card);
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || (!S.mode && !S.ids.size)) return;
    if (document.querySelector('.fixed.inset-0:not(.hidden)[id$="Modal"]')) return; // сначала закрывается открытое окно
    exitBulk();
  });

  window.BlockoBulk = { enter: enterBulk, exit: exitBulk, toggle, selectedIds: () => Array.from(S.ids), _find: findCard };
})();
