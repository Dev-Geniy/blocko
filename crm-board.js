// =====================================================================
// Blocko — вкладка CRM на доске (board.html).
// Вкладка проекта { id, name, type: 'crm', crmId } показывает воронку CRM вместо колонок доски:
// колонки = этапы, карточки = клиенты. Данные и права — из crm-core.js (BlockoCRM).
// Вкладку видят только участники CRM; удаление вкладки CRM не удаляет (только отвязывает).
// Зависит от board.html: boardData, currentUser, BOARD_ID, isLocalBoard, renderSpacesUI, render.
// =====================================================================
(function () {
  'use strict';
  const S = { mine: null, unsub: null, uid: null, mount: null, session: null, crmId: null, wrap: null, counts: {} };
  const ok = () => typeof BlockoCRM !== 'undefined' && typeof isLocalBoard !== 'undefined' && !isLocalBoard && typeof currentUser !== 'undefined' && currentUser && currentUser.id;
  const isCrm = (sp) => !!(sp && sp.type === 'crm' && sp.crmId);

  // Мои CRM в этом проекте (слушаем — доступ могут выдать или забрать в любой момент)
  function watch() {
    if (!ok() || (S.unsub && S.uid === currentUser.id)) return;
    if (S.unsub) S.unsub();
    S.uid = currentUser.id;
    S.unsub = BlockoCRM.ref.crms(BOARD_ID).where('members', 'array-contains', currentUser.id).onSnapshot((snap) => {
      const before = S.mine ? [...S.mine.keys()].sort().join() : null;
      S.mine = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
      if (before !== [...S.mine.keys()].sort().join()) { renderSpacesUI(); render(); }
    }, () => { S.mine = new Map(); renderSpacesUI(); });
  }

  /** Видна ли вкладка: обычная — да; CRM — только участникам CRM (до загрузки — да, чтобы не мигала) */
  function visible(sp) {
    if (!isCrm(sp)) return true;
    if (!ok()) return false;
    watch();
    return !S.mine || S.mine.has(sp.crmId);
  }
  const count = (sp) => (isCrm(sp) ? S.counts[sp.crmId] || 0 : null);

  function unmount() {
    if (S.mount) S.mount.destroy();
    if (S.session) S.session.stop();
    S.mount = S.session = S.crmId = S.wrap = null;
  }

  /** Отрисовать активную вкладку, если это CRM. true — вкладку нарисовали мы */
  function renderTab(boardEl, spaceId) {
    const sp = ((boardData && boardData.spaces) || []).find((x) => x.id === spaceId);
    if (!isCrm(sp) || !ok()) {
      if (S.wrap) unmount();
      boardEl.classList.remove('crm-on');
      return false;
    }
    watch();
    boardEl.classList.add('crm-on');
    if (S.session) S.session.board = boardData;
    if (S.crmId === sp.crmId && S.wrap && boardEl.contains(S.wrap)) { S.mount.refresh(); return true; }
    unmount();
    const wrap = document.createElement('div');
    wrap.className = 'crm-board crm-root';
    boardEl.replaceChildren(wrap);
    S.wrap = wrap;
    S.crmId = sp.crmId;
    const s = BlockoCRM.session({ boardId: BOARD_ID, uid: currentUser.id, board: boardData, crmId: sp.crmId });
    S.session = s;
    s.on(() => {
      const n = s.crm ? BlockoCRM.stats(s).open.length : 0;
      if (S.counts[sp.crmId] !== n) { S.counts[sp.crmId] = n; renderSpacesUI(); }
    });
    S.mount = BlockoCRM.mount(s, wrap, {
      compact: true,
      onOpen: () => openWindow(sp.crmId),
      hooks: { onDeleted: () => { unmount(); render(); } },
    });
    s.start();
    return true;
  }

  function openWindow(crmId) {
    const src = `crm.html?b=${encodeURIComponent(BOARD_ID)}&crm=${encodeURIComponent(crmId)}`;
    if (window.BlockoPageModal) BlockoPageModal.open(src, { title: 'CRM', icon: 'contact', iconClass: 'bg-blue-600' });
    else window.open(src, '_blank', 'noopener');
  }

  /** Удаление вкладки CRM: убираем только вкладку, CRM и клиенты остаются */
  function removeTab(spaceId) {
    const sp = ((boardData && boardData.spaces) || []).find((x) => x.id === spaceId);
    if (!isCrm(sp)) return false;
    openConfirmModal('Убрать вкладку CRM?', `Вкладка «${sp.name}» исчезнет с доски. CRM, клиенты и история сохранятся — она останется в инструменте «CRM» на главной, вкладку можно вернуть в её настройках.`, 'Убрать вкладку', false, async () => {
      try {
        await BlockoCRM.tabHooks(BOARD_ID).removeTab(spaceId);
        const crm = S.mine && S.mine.get(sp.crmId);
        if (crm && BlockoCRM.roleOf(crm, currentUser.id) === 'admin') BlockoCRM.ref.crm(BOARD_ID, sp.crmId).update({ spaceId: null, updatedAt: Date.now() }).catch(() => {});
        if (typeof logActivity === 'function') logActivity(`Убрал(а) вкладку CRM «${sp.name}»`, 'contact');
        showSystemToast('Вкладка убрана', 'CRM доступна в инструменте «CRM» на главной.', 'contact', 'text-blue-500', 'bg-blue-50 dark:bg-blue-900/30');
      } catch (e) {
        showSystemToast('Не получилось', 'Вкладками управляют владелец и редакторы проекта.', 'alert-circle', 'text-red-500', 'bg-red-50');
      }
    });
    return true;
  }

  /** Новая CRM прямо с доски */
  function create() {
    if (!ok()) return;
    const me = (boardData.users || {})[currentUser.id] || {};
    const canEdit = boardData.owner === currentUser.id || me.role === 'editor' || me.role === 'owner';
    BlockoCRM.openCreate({
      boards: [{ id: BOARD_ID, title: boardData.title || 'Проект', data: boardData, canEdit }],
      boardId: BOARD_ID, uid: currentUser.id,
      onCreated: ({ spaceId }) => {
        if (!spaceId) return;
        // вкладка придёт снапшотом доски — переключимся, как только она появится
        let tries = 0;
        const t = setInterval(() => {
          if ((boardData.spaces || []).some((x) => x.id === spaceId) || ++tries > 40) {
            clearInterval(t);
            if ((boardData.spaces || []).some((x) => x.id === spaceId)) switchSpace(spaceId);
          }
        }, 100);
      },
    });
  }

  window.BlockoCRMBoard = { isCrm, visible, count, render: renderTab, removeTab, create, openWindow, available: ok };
})();
