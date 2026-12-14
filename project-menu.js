/* Меню проекта на главной (шестерёнка на карточке) и перенос между облаком и устройством.
   Требует глобальные функции и данные index.html: currentUser, db, firebase, getLocalBoards, onlineBoards,
   exportBoard, copyBoardLink, togglePinBoard, isBoardPinned, BlockoProjectLook (project-look.js), copyBoardId, tryEnterBoard, deleteBoard, leaveBoard, renderBoardsGrid,
   showSystemToast, BlockoAPI, lucide. */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = (t, d, ok = true) => typeof showSystemToast === 'function' && showSystemToast(t, d, ok ? 'check-circle' : 'alert-circle', ok ? 'text-green-500' : 'text-red-500', ok ? 'bg-green-50 dark:bg-green-900/30' : 'bg-red-50 dark:bg-red-900/30');
  // currentUser и onlineBoards объявлены в index.html через let: читаем по имени, а не через window
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const cloudBoards = () => (typeof onlineBoards !== 'undefined' && Array.isArray(onlineBoards) ? onlineBoards : []);
  const findBoard = (id) => (String(id).startsWith('local_') ? getLocalBoards()[id] : cloudBoards().find((b) => b.id === id)) || null;
  const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

  // ---------- выпадающее меню ----------
  let menu = null;
  function closeMenu() {
    if (!menu) return;
    menu.remove();
    menu = null;
    document.removeEventListener('click', onOutside, true);
    window.removeEventListener('resize', closeMenu);
    window.removeEventListener('scroll', closeMenu, true);
  }
  function onOutside(e) { if (menu && !menu.contains(e.target)) closeMenu(); }

  function items(id) {
    const b = findBoard(id);
    if (!b || !me()) return [];
    const isLocal = id.startsWith('local_');
    const isOwner = isLocal || b.owner === me().id;
    const role = isLocal ? 'owner' : ((b.users || {})[me().id] || {}).role || 'editor';
    const hasPassword = !!(b.hasPassword || b.password);
    const list = [];
    if (typeof togglePinBoard === 'function') {
      const pinned = typeof isBoardPinned === 'function' && isBoardPinned(id);
      list.push({ icon: pinned ? 'pin-off' : 'pin', label: pinned ? 'Открепить' : 'Закрепить сверху', hint: pinned ? '' : 'первым в списке проектов', run: () => togglePinBoard(id) });
      list.push('sep');
    }
    if (isOwner && window.BlockoProjectLook) list.push({ icon: 'pencil', label: 'Вид', hint: 'фон, эффект и логотип', run: () => BlockoProjectLook.open(id) });
    if (isOwner) list.push({ icon: 'building-2', label: 'Профиль компании', hint: 'страница-визитка для клиентов', run: () => openCompanyProfile(id, isLocal) });
    if (isOwner) list.push('sep');
    if (isOwner) list.push({ icon: 'download', label: 'Скачать резервную копию', run: () => exportBoard(id, isLocal) });
    if (!isLocal && role !== 'viewer') {
      list.push({ icon: 'link', label: 'Скопировать ссылку-приглашение', run: (btn) => copyBoardLink(btn, id) });
      list.push({ icon: 'hash', label: 'Скопировать ID', run: (btn) => copyBoardId(btn, id) });
    }
    list.push({ icon: 'archive', label: 'Архив проекта', run: () => tryEnterBoard(id, hasPassword, 'archive') });
    if (isOwner) {
      list.push('sep');
      if (isLocal) list.push({ icon: 'cloud-upload', label: 'Перенести в облако', hint: 'для команды и Claude', run: () => toCloud(id) });
      else list.push({ icon: 'hard-drive-download', label: 'Сделать офлайн', hint: 'копия на этом устройстве', run: () => toOffline(id) });
    }
    list.push('sep');
    if (isOwner) list.push({ icon: 'trash-2', label: 'Удалить проект', danger: true, run: () => deleteBoard(id, isLocal) });
    else list.push({ icon: 'log-out', label: 'Покинуть проект', danger: true, run: () => leaveBoard(id) });
    return list;
  }

  // Профиль компании собирается из облачного проекта (статистика считается на сервере)
  function openCompanyProfile(id, isLocal) {
    if (isLocal) { toast('Нужен облачный проект', 'Перенесите проект в облако (пункт ниже в этом меню) — тогда можно собрать профиль компании.', false); return; }
    window.location.href = 'company-builder.html?b=' + encodeURIComponent(id);
  }

  function openProjectMenu(event, id) {
    if (event) { event.stopPropagation(); event.preventDefault(); }
    const anchor = event && event.currentTarget;
    if (menu && menu.dataset.id === id) { closeMenu(); return; }
    closeMenu();
    const list = items(id);
    if (!list.length) return;
    menu = document.createElement('div');
    menu.dataset.id = id;
    menu.setAttribute('role', 'menu');
    menu.className = 'fixed z-[120] w-64 p-1.5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-2xl shadow-xl shadow-gray-900/10';
    list.forEach((it) => {
      if (it === 'sep') { if (menu.lastChild && menu.lastChild.tagName !== 'HR') menu.appendChild(Object.assign(document.createElement('hr'), { className: 'my-1 border-gray-100 dark:border-gray-800' })); return; }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('role', 'menuitem');
      btn.className = 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left text-sm font-medium transition-colors '
        + (it.danger ? 'text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30' : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800');
      btn.innerHTML = `<span class="w-4 h-4 flex items-center justify-center shrink-0"><i data-lucide="${esc(it.icon)}" class="w-4 h-4"></i></span><span class="flex-1 min-w-0"><span class="block truncate">${esc(it.label)}</span>${it.hint ? `<span class="block text-[11px] font-normal text-gray-400">${esc(it.hint)}</span>` : ''}</span>`;
      btn.onclick = (e) => {
        e.stopPropagation();
        const keep = it.icon === 'link' || it.icon === 'hash';
        it.run(keep ? anchor : null);
        closeMenu();
      };
      menu.appendChild(btn);
    });
    document.body.appendChild(menu);
    if (window.lucide) lucide.createIcons();
    const r = anchor ? anchor.getBoundingClientRect() : { right: innerWidth / 2, bottom: innerHeight / 2, top: innerHeight / 2 };
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - mw - 8, r.right - mw));
    const top = r.bottom + 6 + mh > innerHeight - 8 ? Math.max(8, r.top - mh - 6) : r.bottom + 6;
    Object.assign(menu.style, { left: left + 'px', top: top + 'px' });
    setTimeout(() => document.addEventListener('click', onOutside, true), 0);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', closeMenu, true);
    const first = menu.querySelector('button');
    if (first) first.focus();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  // ---------- окно выбора ----------
  /** options: [{ value, title, text, danger, confirmTitle }] → Promise<value|null> */
  function choose({ icon, title, text, options, warn, okText }) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'fixed inset-0 z-[400] flex items-center justify-center bg-gray-900/70 dark:bg-black/80 backdrop-blur-sm px-4';
      wrap.innerHTML = `
        <div class="w-full max-w-md bg-white dark:bg-gray-900 rounded-[2rem] p-6 sm:p-7 shadow-2xl border border-gray-200 dark:border-gray-800 max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true">
          <div class="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 flex items-center justify-center mb-4"><i data-lucide="${esc(icon)}" class="w-6 h-6"></i></div>
          <h3 class="text-lg font-bold text-gray-900 dark:text-white mb-1">${esc(title)}</h3>
          <p class="text-sm text-gray-500 dark:text-gray-400 mb-4">${esc(text)}</p>
          <div class="space-y-2 mb-4" data-opts></div>
          <div data-confirm class="hidden mb-4">
            <label class="text-xs text-gray-500 dark:text-gray-400 block mb-1.5">Для подтверждения введите название проекта: <b data-name class="text-gray-900 dark:text-white"></b></label>
            <input data-input class="w-full px-4 py-3 rounded-xl bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-sm outline-none focus:ring-2 focus:ring-red-500 dark:text-white" autocomplete="off">
          </div>
          ${warn ? `<p class="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-xl p-3 mb-4">${esc(warn)}</p>` : ''}
          <div class="flex gap-2">
            <button data-no type="button" class="flex-1 py-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-sm font-bold">Отмена</button>
            <button data-ok type="button" class="flex-1 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed">${esc(okText || 'Продолжить')}</button>
          </div>
        </div>`;
      const box = wrap.querySelector('[data-opts]');
      const ok = wrap.querySelector('[data-ok]');
      const conf = wrap.querySelector('[data-confirm]');
      const input = wrap.querySelector('[data-input]');
      let picked = null;
      const sync = () => {
        const opt = options.find((o) => o.value === picked);
        const need = opt && opt.confirmTitle;
        conf.classList.toggle('hidden', !need);
        if (need) wrap.querySelector('[data-name]').textContent = opt.confirmTitle;
        ok.disabled = !opt || (need && input.value.trim() !== String(opt.confirmTitle).trim());
        ok.className = ok.className.replace(/bg-(blue|red)-600 hover:bg-(blue|red)-500/, opt && opt.danger ? 'bg-red-600 hover:bg-red-500' : 'bg-blue-600 hover:bg-blue-500');
        box.querySelectorAll('label').forEach((l) => {
          const on = l.dataset.value === picked;
          l.classList.toggle('border-blue-500', on && !(opt && opt.danger));
          l.classList.toggle('border-red-500', on && !!(opt && opt.danger));
        });
      };
      options.forEach((o) => {
        const l = document.createElement('label');
        l.dataset.value = o.value;
        l.className = 'flex gap-3 p-3.5 rounded-2xl border-2 border-gray-200 dark:border-gray-700 cursor-pointer transition-colors';
        l.innerHTML = `<input type="radio" name="pmChoice" class="mt-1 accent-blue-600"><span><b class="block text-sm ${o.danger ? 'text-red-600' : 'text-gray-900 dark:text-white'}">${esc(o.title)}</b><span class="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">${esc(o.text)}</span></span>`;
        l.querySelector('input').onchange = () => { picked = o.value; sync(); if (o.confirmTitle) setTimeout(() => input.focus(), 0); };
        box.appendChild(l);
      });
      input.oninput = sync;
      const done = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') done(null); };
      document.addEventListener('keydown', onKey);
      wrap.addEventListener('click', (e) => { if (e.target === wrap) done(null); });
      wrap.querySelector('[data-no]').onclick = () => done(null);
      ok.onclick = () => { if (!ok.disabled) done(picked); };
      sync();
      document.body.appendChild(wrap);
      if (window.lucide) lucide.createIcons();
    });
  }

  function busy(text) {
    const el = document.createElement('div');
    el.className = 'fixed inset-0 z-[410] flex items-center justify-center bg-gray-900/60 backdrop-blur-sm';
    el.innerHTML = `<div class="bg-white dark:bg-gray-900 rounded-2xl px-6 py-4 text-sm font-semibold text-gray-800 dark:text-white shadow-xl flex items-center gap-3"><span class="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></span><span data-t>${esc(text)}</span></div>`;
    document.body.appendChild(el);
    return { set: (t) => { el.querySelector('[data-t]').textContent = t; }, close: () => el.remove() };
  }

  function profile() {
    const u = me();
    return { name: u.name || 'User', avatar: u.avatar || null, role: 'owner', customAvatar: u.customAvatar || null, badgeStatus: u.badgeStatus || null, badgeConfig: u.badgeConfig || null };
  }
  const cleanJson = (v) => JSON.parse(JSON.stringify(v, (k, x) => (x && typeof x.toMillis === 'function' ? x.toMillis() : x)));

  // ---------- офлайн → облако ----------
  async function toCloud(id) {
    const local = getLocalBoards()[id];
    if (!local) return;
    if (typeof firebase === 'undefined' || !firebase.auth().currentUser) { toast('Нужен вход', 'Войдите в аккаунт Blocko, чтобы перенести проект в облако.', false); return; }
    const choice = await choose({
      icon: 'cloud-upload', title: 'Перенести в облако', okText: 'Перенести',
      text: `«${local.title || 'Без названия'}» станет облачным проектом: команда, синхронизация между устройствами и Claude.`,
      options: [
        { value: 'move', title: 'Перенести', text: 'Офлайн-доска удалится с этого устройства после успешной загрузки.' },
        { value: 'copy', title: 'Скопировать в облако', text: 'Офлайн-доска останется на устройстве, в облаке появится отдельная копия.' },
      ],
      warn: local.password ? 'Пароль доски сохранится: на сервере он хранится в зашифрованном виде.' : '',
    });
    if (!choice) return;
    const ui = busy('Загружаем в облако…');
    let boardRef = null;
    try {
      const uid = me().id;
      const columns = (local.columns || []).map((c) => ({ id: c.id, name: c.name || 'Колонка', color: c.color || 'default', ...(c.spaceId ? { spaceId: c.spaceId } : {}), ...(c.sortBy ? { sortBy: c.sortBy } : {}), cards: [] }));
      const doc = cleanJson({
        title: String(local.title || 'Новый проект').slice(0, 200), company: local.company || null,
        owner: uid, members: [uid], users: { [uid]: profile() }, columns,
        ...(Array.isArray(local.spaces) ? { spaces: local.spaces } : {}), ...(Array.isArray(local.tags) ? { tags: local.tags } : {}),
        ...(local.background ? { background: local.background } : {}), ...(local.description ? { description: local.description } : {}),
      });
      doc.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      boardRef = db.collection('boards').doc();
      await boardRef.set(doc);

      const cards = [];
      (local.columns || []).forEach((col) => (col.cards || []).forEach((card, i) => {
        const cid = SAFE_ID.test(String(card.id)) ? String(card.id) : `card_${Date.now()}_${cards.length}`;
        cards.push({ id: cid, data: { ...cleanJson(card), id: cid, columnId: String(col.id), order: i } });
      }));
      for (let i = 0; i < cards.length; i += 400) {
        ui.set(`Загружаем задачи: ${Math.min(i + 400, cards.length)} из ${cards.length}…`);
        const batch = db.batch();
        cards.slice(i, i + 400).forEach((c) => batch.set(boardRef.collection('cards').doc(c.id), { ...c.data, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }));
        await batch.commit();
      }
      if (local.password) await BlockoAPI.call('setBoardPassword', { boardId: boardRef.id, password: local.password });

      if (choice === 'move') {
        const all = getLocalBoards();
        delete all[id];
        localStorage.setItem('blocko_local_boards', JSON.stringify(all));
        try { localStorage.removeItem('blocko_bridge_on_' + id); } catch (e) {}
      }
      ui.close();
      renderBoardsGrid();
      toast('Готово', choice === 'move' ? 'Проект перенесён в облако.' : 'В облаке появилась копия проекта.');
    } catch (e) {
      console.error('toCloud', e);
      // Откат: недогруженный облачный проект удаляем, офлайн-доска не тронута
      if (boardRef) await BlockoAPI.call('deleteBoard', { boardId: boardRef.id }).catch(() => {});
      ui.close();
      toast('Не удалось перенести', 'Офлайн-доска не изменилась. ' + (BlockoAPI.errorMessage(e) || 'Проверьте интернет и попробуйте ещё раз.'), false);
    }
  }

  // ---------- облако → офлайн ----------
  async function toOffline(id) {
    const b = findBoard(id);
    if (!b || !me() || b.owner !== me().id) { toast('Недоступно', 'Сделать офлайн может только владелец проекта.', false); return; }
    const others = (b.members || []).filter((m) => m !== me().id).length;
    const choice = await choose({
      icon: 'hard-drive-download', title: 'Сделать офлайн', okText: 'Выполнить',
      text: `Проект «${b.title || 'Без названия'}» будет сохранён на этом устройстве со всеми задачами, вкладками и архивом.`,
      options: [
        { value: 'copy', title: 'Офлайн-копия', text: 'На устройстве появится копия. Облачный проект, команда и ссылки остаются как есть.' },
        { value: 'move', danger: true, confirmTitle: b.title || 'Без названия', title: 'Перенести и удалить из облака',
          text: `Сначала сохраняем офлайн-копию, затем проект удаляется с сервера: задачи, чат, журнал, отметки входа и пароль.${others ? ` ${others} ${others === 1 ? 'участник потеряет' : 'участников потеряют'} доступ, проект исчезнет из их списков.` : ''} Отменить нельзя.` },
      ],
      warn: 'В офлайн не переносятся чат, журнал действий, участники и пароль облачного проекта. Офлайн-доска хранится только на этом устройстве: сделайте резервную копию, если важно не потерять.',
    });
    if (!choice) return;
    const ui = busy('Скачиваем проект…');
    try {
      const ref = db.collection('boards').doc(id);
      const [snap, cardsSnap] = await Promise.all([ref.get(), ref.collection('cards').get()]);
      if (!snap.exists) throw new Error('Проект не найден');
      const data = cleanJson(snap.data());
      const cards = cardsSnap.docs.map((d) => ({ ...cleanJson(d.data()), id: d.id }));
      const localId = 'local_' + Date.now();
      const local = {
        id: localId, title: choice === 'copy' ? `${data.title || 'Проект'} (офлайн)` : (data.title || 'Проект'),
        company: data.company || null, owner: me().id, members: [me().id], users: { [me().id]: profile() },
        columns: (data.columns || []).map((col) => ({ ...col, cards: cards.filter((c) => String(c.columnId) === String(col.id)).sort((x, y) => (x.order || 0) - (y.order || 0)) })),
        ...(data.spaces ? { spaces: data.spaces } : {}), ...(data.tags ? { tags: data.tags } : {}), ...(data.background ? { background: data.background } : {}),
        createdAt: Date.now(),
      };
      const all = getLocalBoards();
      all[localId] = local;
      try { localStorage.setItem('blocko_local_boards', JSON.stringify(all)); } catch (e) { throw new Error('На устройстве не хватает места для проекта'); }
      if (!getLocalBoards()[localId]) throw new Error('Не удалось сохранить проект на устройстве');

      if (choice === 'move') {
        ui.set('Удаляем проект из облака…');
        try {
          await BlockoAPI.call('deleteBoard', { boardId: id });
        } catch (e) {
          ui.close();
          renderBoardsGrid();
          toast('Копия сохранена, облако не удалено', 'Офлайн-копия на устройстве. Удалить облачный проект не удалось: ' + (BlockoAPI.errorMessage(e) || 'попробуйте ещё раз через меню.'), false);
          return;
        }
      }
      ui.close();
      renderBoardsGrid();
      toast('Готово', choice === 'move' ? 'Проект теперь только на этом устройстве, из облака удалён.' : 'Офлайн-копия сохранена на этом устройстве.');
    } catch (e) {
      console.error('toOffline', e);
      ui.close();
      toast('Не получилось', (e && e.message) || 'Попробуйте ещё раз.', false);
    }
  }

  window.openProjectMenu = openProjectMenu;
  window.BlockoProjects = { toCloud, toOffline, closeMenu };
})();
