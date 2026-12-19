/* «Простой режим» доски (board.html): только колонки и задачи, без лишнего.
   Хранится в поле simpleMode документа доски (облако) или локальной доски, поэтому
   у всей команды доска выглядит одинаково. Переключает только владелец: в «Настройках доски»
   кнопкой «Простой режим», кнопкой «Больше возможностей» в шапке или через Claude (MCP set_simple_mode).
   Это только вид: данные не удаляются, платные функции не открываются, лимиты проверяет сервер.
   Что прячется — правила body.simple-mode в ui.css. Скрытая вкладка не теряется: в простом режиме
   доска открывается на первой обычной вкладке, остальные снова видны после выключения режима.
   Зависит от глобальных boardData, currentUser, isLocalBoard, BOARD_ID, db, firebase, currentSpaceId,
   switchSpace, updateBoardData, showSystemToast (board.html) и lucide. */
(function (global) {
  'use strict';

  /* eslint-disable no-undef */
  const G = {
    boardData: () => boardData, currentUser: () => currentUser, isLocalBoard: () => isLocalBoard,
    BOARD_ID: () => BOARD_ID, db: () => db, currentSpaceId: () => currentSpaceId,
  };
  /* eslint-enable no-undef */
  const g = (name) => { try { return G[name](); } catch (e) { return undefined; } };

  const isOn = () => { const b = g('boardData'); return !!(b && b.simpleMode === true); };
  function isOwner() {
    const b = g('boardData'), u = g('currentUser');
    if (g('isLocalBoard')) return true;
    return !!(b && u && b.owner === u.id);
  }

  function toast(title, text, icon) {
    if (typeof global.showSystemToast === 'function') global.showSystemToast(title, text, icon, 'text-blue-500', 'bg-blue-50 dark:bg-blue-900/30');
  }

  // Кнопка в «Настройках доски» и кнопка «Больше возможностей» в шапке
  function paintUI(on) {
    const btn = document.getElementById('btnSimpleToggle');
    if (btn) {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.classList.toggle('is-on', on);
      const state = document.getElementById('simpleStateLabel');
      if (state) state.textContent = on ? 'Включён' : 'Выключен';
      const note = document.getElementById('simpleOwnerNote');
      if (note) note.classList.toggle('hidden', isOwner());
    }
    const more = document.getElementById('btnSimpleMore');
    if (more) more.classList.toggle('hidden', !(on && isOwner()));
  }

  // Вызывается из render() доски при каждом обновлении данных (и когда режим поменял коллега или Claude)
  function apply() {
    const on = isOn();
    document.body.classList.toggle('simple-mode', on);
    paintUI(on);
    if (on) {
      // Вкладки спрятаны — стоим на первой обычной вкладке (не CRM), иначе человек застрянет на скрытой
      const b = g('boardData') || {};
      const first = (b.spaces || []).find((sp) => !(global.BlockoCRMBoard && BlockoCRMBoard.isCrm && BlockoCRMBoard.isCrm(sp)));
      const cur = g('currentSpaceId');
      if (first && cur && cur !== first.id && typeof global.switchSpace === 'function') setTimeout(() => { try { global.switchSpace(first.id); } catch (e) {} }, 0);
    }
  }

  async function set(on) {
    if (!isOwner()) {
      toast('Простой режим', 'Включает и выключает владелец доски.', 'lock');
      return;
    }
    const b = g('boardData');
    if (!b) return;
    const prev = b.simpleMode === true;
    if (prev === on) return;
    if (g('isLocalBoard')) {
      if (typeof global.updateBoardData === 'function') global.updateBoardData({ simpleMode: on });
    } else {
      b.simpleMode = on; // сразу показываем, облако подтвердит
      apply();
      try {
        await g('db').collection('boards').doc(g('BOARD_ID')).update({ simpleMode: on, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      } catch (e) {
        console.warn('simple-mode', e);
        b.simpleMode = prev;
        apply();
        toast('Не получилось', 'Режим не переключился. Проверьте интернет и попробуйте ещё раз.', 'alert-circle');
        return;
      }
    }
    apply();
    toast(on ? 'Простой режим' : 'Полный Blocko',
      on ? 'На доске только колонки и задачи. Остальное спрятано, ничего не удалено.' : 'Вкладки, журнал, обучения и остальные функции снова на месте.',
      on ? 'layout-panel-top' : 'sparkles');
  }

  const toggle = () => set(!isOn());

  global.BlockoSimple = { apply, toggle, set, isOn };
})(window);
