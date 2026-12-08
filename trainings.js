// ==========================================
// BLOCKO — обучения на доске (создаёт Claude): список, просмотр, лайки, правка,
// публичная ссылка, назначение участникам («Команда проекта»).
// Использует глобальные переменные board.html: db, BOARD_ID, boardData, currentUser,
// isLocalBoard, columns, esc, jsArg, getAvatarHTML, showSystemToast, openViewModal.
// ==========================================
(function (global) {
  'use strict';

  const FORMATS = {
    guide: { label: 'Руководство', icon: 'book-open', tone: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300' },
    course: { label: 'Курс', icon: 'graduation-cap', tone: 'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300' },
    script: { label: 'Скрипт / питч', icon: 'mic', tone: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300' },
    checklist: { label: 'Регламент', icon: 'list-checks', tone: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300' },
  };
  const SEEN_KEY = 'blocko_trainings_seen';

  const S = { items: new Map(), unsub: [], assignedId: null, started: false, viewer: null, deepLinkDone: false };
  const $ = (id) => document.getElementById(id);
  // db, currentUser, columns и т. п. объявлены в board.html через let/const — их нет в window, проверяем через typeof
  const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.id) || '';
  const isOwner = () => !!(boardData && boardData.owner === me());
  const myRole = () => (isOwner() ? 'owner' : ((boardData.users || {})[me()] || {}).role || 'viewer');
  const canEdit = (t) => isOwner() || (t.authorId === me() && myRole() === 'editor');
  const visible = () => [...S.items.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const fmt = (t) => FORMATS[t.format] || FORMATS.guide;
  const linkOf = (id) => `${location.origin}${location.pathname}?b=${encodeURIComponent(BOARD_ID)}&learn=${encodeURIComponent(id)}`;

  function seen() { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch (e) { return []; } }
  function markSeen(id) { try { const s = new Set(seen()); s.add(id); localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-200))); } catch (e) { /* приватный режим */ } }

  // ---------- данные ----------
  const col = () => db.collection('boards').doc(BOARD_ID).collection('trainings');
  function put(doc) { if (doc.exists) S.items.set(doc.id, { id: doc.id, ...doc.data() }); }
  function changed() {
    updateButton();
    if (isPanelOpen()) renderPanel();
    refreshMembers();
    maybeDeepLink();
    if (S.viewer) syncViewerLike();
  }

  function subscribe() {
    S.unsub.forEach((u) => u()); S.unsub = []; S.items.clear();
    const err = () => {};
    if (isOwner()) {
      S.unsub.push(col().onSnapshot((snap) => { S.items.clear(); snap.forEach(put); changed(); }, err));
      return;
    }
    // Не владелец: свои, публичные и назначенное (запросы раздельные — так их пропускают правила базы)
    const merge = (tag) => (snap) => {
      for (const [id, t] of S.items) if (t.__src === tag) S.items.delete(id);
      snap.forEach((d) => { if (d.exists) S.items.set(d.id, { id: d.id, ...d.data(), __src: tag }); });
      changed();
    };
    S.unsub.push(col().where('authorId', '==', me()).onSnapshot(merge('mine'), err));
    S.unsub.push(col().where('public', '==', true).onSnapshot(merge('public'), err));
    watchAssigned();
  }

  function watchAssigned() {
    const id = ((boardData.users || {})[me()] || {}).training || null;
    if (id === S.assignedId && S.assignedUnsub) return;
    if (S.assignedUnsub) { S.assignedUnsub(); S.assignedUnsub = null; }
    for (const [k, t] of S.items) if (t.__src === 'assigned') S.items.delete(k);
    S.assignedId = id;
    if (!id) { changed(); return; }
    S.assignedUnsub = col().doc(id).onSnapshot((d) => {
      for (const [k, t] of S.items) if (t.__src === 'assigned') S.items.delete(k);
      if (d.exists) S.items.set(d.id, { id: d.id, ...d.data(), __src: 'assigned' });
      changed();
    }, () => changed());
  }

  /** Вызывается из processBoardData при каждом обновлении доски */
  function onBoard() {
    if (typeof db === 'undefined' || typeof BOARD_ID === 'undefined' || !BOARD_ID) return;
    updateButton();
    if (isLocalBoard) return;
    const key = `${me()}|${isOwner()}`;
    if (!S.started || S.key !== key) { S.started = true; S.key = key; subscribe(); }
    else if (!isOwner()) watchAssigned();
    updateButton();
  }

  // ---------- кнопка в шапке ----------
  function updateButton() {
    const btn = $('btnTrainings');
    if (!btn) return;
    const list = visible();
    // Кнопка всегда на месте (на телефоне — в меню доски): в шторке обучения или подсказка, как их создать
    const s = new Set(seen());
    const fresh = list.some((t) => !s.has(t.id) && t.authorId !== me());
    $('trainingsDot').classList.toggle('hidden', !fresh);
    const dm = $('trainingsDotMobile');
    if (dm) dm.classList.toggle('hidden', !fresh);
    btn.title = list.length ? `Обучение команды · ${list.length}` : 'Обучение команды';
  }

  // ---------- список обучений ----------
  // Список — боковая шторка, как «Архив» и «Команда» (SidebarManager в board.html)
  const isPanelOpen = () => { const el = $('trainingsSidebar'); return !!el && el.style.display !== 'none' && !el.classList.contains('translate-x-full'); };
  function open() { if (!isPanelOpen()) toggleTrainings(); else renderPanel(); }
  function close() { if (isPanelOpen()) toggleTrainings(); closeMenus(); }
  function onSidebarOpened() {
    const help = $('trainingsHelp');
    if (!help.classList.contains('hidden')) toggleHelp();
    renderPanel();
  }

  function cardHtml(t) {
    const f = fmt(t);
    const likes = (t.likes || []).length;
    const liked = (t.likes || []).includes(me());
    const assigned = isOwner() ? Object.values(boardData.users || {}).filter((u) => u && u.training === t.id).length : 0;
    const menu = (canEdit(t) || isOwner() || t.authorId === me()) ? `<button type="button" class="tr-gear w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800" data-menu="${esc(t.id)}" aria-label="Действия"><i data-lucide="settings-2" class="w-4 h-4"></i></button>` : '';
    const isNew = !seen().includes(t.id) && t.authorId !== me();
    return `<article class="tr-card group relative flex flex-col rounded-2xl border border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 hover:border-blue-300 dark:hover:border-blue-700 hover:shadow-md transition p-3.5 cursor-pointer" data-open="${esc(t.id)}" tabindex="0" role="button" aria-label="Открыть «${esc(t.title)}»">
      <div class="flex items-start gap-3">
        <span class="w-10 h-10 rounded-xl flex items-center justify-center flex-none ${f.tone}"><i data-lucide="${f.icon}" class="w-5 h-5"></i></span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap text-[11px] font-semibold text-gray-400">
            <span>${esc(f.label)}</span>${t.audience ? `<span>·</span><span class="truncate">${esc(t.audience)}</span>` : ''}
            ${t.public ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">публичное</span>' : ''}
            ${isNew ? '<span class="px-1.5 py-0.5 rounded bg-blue-600 text-white">новое</span>' : ''}
          </div>
          <h3 class="mt-1 font-bold text-[15px] leading-snug text-gray-900 dark:text-white">${esc(t.title)}</h3>
        </div>
        ${menu}
      </div>
      ${t.summary ? `<p class="mt-3 text-sm text-gray-500 dark:text-gray-400 leading-relaxed line-clamp-3">${esc(t.summary)}</p>` : ''}
      ${(t.points || []).length ? `<ul class="mt-3 space-y-1.5">${t.points.slice(0, 3).map((p) => `<li class="flex gap-2 text-[13px] text-gray-700 dark:text-gray-300"><i data-lucide="check" class="w-3.5 h-3.5 mt-0.5 text-blue-500 flex-none"></i><span>${esc(p)}</span></li>`).join('')}</ul>` : ''}
      <div class="mt-auto pt-4 flex items-center gap-2 text-xs text-gray-400">
        <span class="truncate">Автор: <b class="font-semibold text-gray-600 dark:text-gray-300">${esc(t.authorName || 'Участник')}</b></span>
        ${isOwner() ? `<span class="ml-1 whitespace-nowrap" title="Кому назначено">· <i data-lucide="users" class="inline w-3 h-3"></i> ${assigned}</span>` : ''}
        <button type="button" class="tr-like ml-auto inline-flex items-center gap-1 h-7 px-2 rounded-lg ${liked ? 'text-rose-500 bg-rose-50 dark:bg-rose-500/10' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}" data-like="${esc(t.id)}" aria-pressed="${liked}" aria-label="Нравится"><i data-lucide="heart" class="w-3.5 h-3.5 ${liked ? 'fill-current' : ''}"></i>${likes || ''}</button>
      </div>
    </article>`;
  }

  let claude = null; // null — неизвестно, true/false — подключён ли Claude у пользователя
  function checkClaude() {
    if (claude !== null || checkClaude.busy || typeof BlockoAPI === 'undefined') return;
    checkClaude.busy = true;
    BlockoAPI.call('listClaudeConnections', {})
      .then((r) => { claude = !!(r && r.connections && r.connections.length); })
      .catch(() => { claude = null; })
      .finally(() => { checkClaude.busy = false; if (isPanelOpen()) renderPanel(); });
  }
  global.addEventListener('blocko:claude-connections', (e) => { claude = !!(e.detail && e.detail.count); });

  const PROMPTS = [
    'Сделай в Blocko обучение для нового менеджера по продажам по проекту «{board}»: цели, ежедневные задачи с доски, стандарты и короткий тест в конце.',
    'Сделай пошаговый курс-онбординг для нового сотрудника по проекту «{board}»: 5 шагов, со ссылками на карточки, которые нужно изучить.',
    'Сделай скрипт звонка-питч по проекту «{board}» с ответами на возражения и интерактивными ветками диалога.',
    'Сделай регламент-чек-лист должностных обязанностей для роли «…» по задачам проекта «{board}».',
  ];

  const step = (n, html) => `<li class="flex gap-3"><span class="w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center flex-none">${n}</span><span class="pt-0.5">${html}</span></li>`;
  function promptsHtml(board) {
    return `<div class="mt-2 grid gap-2">${PROMPTS.map((p) => { const text = p.replace('{board}', board); return `<button type="button" class="tr-prompt group text-left text-[13px] leading-relaxed p-3 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:border-blue-400 flex gap-2" data-prompt="${esc(text)}" title="Скопировать запрос"><i data-lucide="copy" class="w-3.5 h-3.5 mt-1 text-gray-400 group-hover:text-blue-500 flex-none"></i><span>${esc(text)}</span></button>`; }).join('')}</div>`;
  }

  function helpHtml(empty) {
    const board = (boardData && boardData.title) || 'Проект';
    const status = claude === true
      ? '<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 rounded-full px-2.5 py-1"><i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i> Claude подключён</span>'
      : claude === false
        ? '<span class="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 rounded-full px-2.5 py-1"><i data-lucide="plug" class="w-3.5 h-3.5"></i> Claude ещё не подключён</span>'
        : '';
    let n = 0;
    const steps = [];
    if (claude !== true) {
      steps.push(step(++n, `<b>Подключите Claude</b> — один раз, около минуты: <a href="index.html?open=claude" class="text-blue-600 dark:text-blue-400 font-semibold underline underline-offset-2">Профиль → Claude</a>. Там ссылка для раздела «Коннекторы» в Claude и короткая инструкция.${claude === null ? ' Если уже подключили — переходите к шагу 2.' : ''}`));
    }
    steps.push(step(++n, `<b>Попросите Claude</b> сделать обучение — нажмите на запрос, чтобы скопировать, и вставьте его в чат с Claude:${promptsHtml(board)}`));
    steps.push(step(++n, isOwner()
      ? '<b>Назначьте людям:</b> «Команда проекта» → у участника выберите обучение. Вы видите все обучения, автор — свои.'
      : 'Обучение появится здесь. <b>Владелец проекта</b> решит, кому его показать; своё вы видите всегда.'));
    return `<div class="rounded-2xl ${empty ? 'border-2 border-dashed border-gray-200 dark:border-gray-700 p-4' : 'bg-gray-50 dark:bg-gray-800/40 p-4'}">
      ${empty ? `<div class="flex items-start gap-3"><span class="w-10 h-10 rounded-xl bg-[#d97757]/15 text-[#d97757] flex items-center justify-center flex-none"><i data-lucide="sparkles" class="w-5 h-5"></i></span>
        <div class="min-w-0 flex-1"><h3 class="font-bold leading-snug">Обучение команды создаёт Claude</h3>
        <p class="mt-1 text-sm text-gray-500 dark:text-gray-400 max-w-2xl">Claude изучит задачи, цели и вкладки этого проекта и соберёт красивую интерактивную страницу для нужной роли: курс-онбординг, руководство, скрипт звонка или регламент — со ссылками на карточки.</p>
        <div class="mt-2">${status}</div></div></div>` : `<div class="flex flex-wrap items-center gap-2"><h3 class="font-bold">Как создать обучение</h3>${status}</div>`}
      <ol class="mt-4 space-y-4 text-sm">${steps.join('')}</ol>
    </div>`;
  }

  function lockedHtml(icon, title, text) {
    return `<div class="text-center py-10 px-4"><span class="mx-auto w-14 h-14 rounded-2xl bg-gray-100 dark:bg-gray-800 text-gray-400 flex items-center justify-center"><i data-lucide="${icon}" class="w-7 h-7"></i></span>
      <h3 class="mt-4 font-bold">${title}</h3><p class="mt-1 text-sm text-gray-500 dark:text-gray-400 max-w-md mx-auto">${text}</p></div>`;
  }

  function renderPanel() {
    const list = visible();
    const canCreate = !isLocalBoard && (isOwner() || myRole() === 'editor');
    if (canCreate) checkClaude();
    $('trainingsSub').textContent = isLocalBoard ? 'Доступно в облачных проектах.' : isOwner() ? 'Все обучения проекта. Кому что показывать — в «Команде проекта».' : 'Обучения, которые вам доступны в этом проекте.';
    $('trainingsHelpBtn').classList.toggle('hidden', !canCreate || !list.length);
    $('trainingsHelpBtn').classList.toggle('inline-flex', canCreate && list.length > 0);
    const grid = $('trainingsGrid');
    if (!list.length) {
      grid.className = '';
      grid.innerHTML = isLocalBoard
        ? lockedHtml('cloud-off', 'Обучения — в облачных проектах', 'Это офлайн-проект: он хранится только на вашем устройстве, и Claude не может создать для него обучение. Перенесите проект в облако (шестерёнка проекта на главной → «Перенести в облако»), чтобы создавать и назначать обучения.')
        : canCreate ? helpHtml(true)
          : lockedHtml('graduation-cap', 'Обучений для вас пока нет', 'Их создают владелец и редакторы проекта с помощью Claude, а владелец решает, кому что показать. Как только вам назначат обучение, здесь появится карточка и синяя точка на кнопке.');
    } else {
      grid.className = 'space-y-3';
      grid.innerHTML = list.map(cardHtml).join('');
    }
    $('trainingsHelp').innerHTML = list.length && canCreate ? helpHtml(false) : '';
    lucide.createIcons({ root: $('trainingsSidebar') });
  }

  // «Создать с Claude»: подсказка раскрывается над списком; прокручиваем к ней и подсвечиваем,
  // иначе при прокрученном вниз списке казалось, что кнопка ничего не делает
  function toggleHelp() {
    const help = $('trainingsHelp');
    const btn = $('trainingsHelpBtn');
    const show = help.classList.contains('hidden');
    help.classList.toggle('hidden', !show);
    btn.setAttribute('aria-expanded', String(show));
    btn.classList.toggle('bg-blue-50', show); btn.classList.toggle('text-blue-700', show);
    btn.classList.toggle('dark:bg-blue-500/15', show); btn.classList.toggle('dark:text-blue-300', show);
    btn.querySelector('span').textContent = show ? 'Скрыть подсказку' : 'Создать с Claude';
    if (!show) return;
    if (claude === null) checkClaude();
    $('trainingsBody').scrollTo({ top: 0, behavior: 'smooth' });
    const box = help.firstElementChild;
    if (box) {
      box.classList.add('ring-2', 'ring-blue-500', 'ring-offset-2', 'ring-offset-gray-50', 'dark:ring-offset-gray-950');
      setTimeout(() => box.classList.remove('ring-2', 'ring-blue-500', 'ring-offset-2', 'ring-offset-gray-50', 'dark:ring-offset-gray-950'), 1600);
    }
  }

  // ---------- меню действий (шестерёнка) ----------
  function closeMenus() { const m = $('trainingMenu'); if (m) m.remove(); }
  function openMenu(id, anchor) {
    closeMenus();
    const t = S.items.get(id);
    if (!t) return;
    const items = [['link', 'link', 'Копировать ссылку']];
    if (isOwner()) items.push(t.public ? ['public-off', 'globe-lock', 'Выключить публичную ссылку'] : ['public-on', 'globe', 'Сделать публичной']);
    if (isOwner() && t.public && t.publicId) items.push(['public-copy', 'external-link', 'Копировать публичную ссылку']);
    if (canEdit(t)) items.push(['edit', 'pencil', 'Редактировать']);
    if (isOwner() || t.authorId === me()) items.push(['delete', 'trash-2', 'Удалить']);
    const m = document.createElement('div');
    m.id = 'trainingMenu';
    m.className = 'fixed z-[1060] w-64 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-2xl p-1.5';
    m.setAttribute('role', 'menu');
    m.innerHTML = items.map(([act, icon, label]) => `<button type="button" role="menuitem" data-act="${act}" class="w-full flex items-center gap-2.5 px-3 h-10 rounded-xl text-sm text-left ${act === 'delete' ? 'text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}"><i data-lucide="${icon}" class="w-4 h-4"></i>${label}</button>`).join('');
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.top = `${Math.min(window.innerHeight - m.offsetHeight - 8, r.bottom + 6)}px`;
    m.style.left = `${Math.max(8, Math.min(window.innerWidth - 264, r.right - 256))}px`;
    lucide.createIcons({ root: m });
    m.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) { closeMenus(); action(b.dataset.act, id); } });
    setTimeout(() => document.addEventListener('click', closeMenus, { once: true }), 0);
  }

  function ask(title, desc, ok, danger) {
    return new Promise((resolve) => {
      if (typeof global.openConfirmModal === 'function') openConfirmModal(title, desc, ok, danger, () => resolve(true));
      else resolve(confirm(`${title}\n\n${desc}`));
    });
  }

  function copy(text, done) {
    navigator.clipboard.writeText(text).then(() => showSystemToast('Скопировано', done, 'check-circle', 'text-green-500', 'bg-green-50'), () => showSystemToast('Не удалось скопировать', text, 'alert-circle', 'text-red-500', 'bg-red-50'));
  }

  async function action(act, id) {
    const t = S.items.get(id);
    if (!t) return;
    try {
      if (act === 'link') copy(linkOf(id), 'Ссылка открывает обучение на доске — для тех, кому оно доступно.');
      if (act === 'public-copy') copy(`${location.origin}/learn.html?p=${t.publicId}`, 'Публичная ссылка: страница только для чтения, без доступа к доске.');
      if (act === 'public-on') {
        if (!await ask('Сделать обучение публичным?', 'Его увидят все участники проекта, а по ссылке — любой человек: только эту страницу, без доступа к доске. Рекламу, продажи и лендинги на таких страницах размещать нельзя (Условия, п. 4–5).', 'Сделать публичным', false)) return;
        const r = await BlockoAPI.call('setTrainingPublic', { boardId: BOARD_ID, trainingId: id, public: true });
        copy(r.url, 'Обучение публичное. Ссылка скопирована.');
      }
      if (act === 'public-off') {
        await BlockoAPI.call('setTrainingPublic', { boardId: BOARD_ID, trainingId: id, public: false });
        showSystemToast('Готово', 'Публичная ссылка выключена.', 'globe-lock', 'text-gray-500', 'bg-gray-50');
      }
      if (act === 'edit') openEditor(id);
      if (act === 'delete') {
        if (!await ask('Удалить обучение?', `«${t.title}» удалится у всех, публичная ссылка перестанет работать. Отменить нельзя.`, 'Удалить', true)) return;
        await BlockoAPI.call('deleteTraining', { boardId: BOARD_ID, trainingId: id });
        if (S.viewer && S.viewer.id === id) closeViewer();
        showSystemToast('Удалено', t.title, 'trash-2', 'text-gray-500', 'bg-gray-50');
      }
    } catch (e) {
      showSystemToast('Ошибка', BlockoAPI.errorMessage(e) || 'Не получилось.', 'alert-circle', 'text-red-500', 'bg-red-50');
    }
  }

  async function toggleLike(id) {
    const t = S.items.get(id);
    if (!t) return;
    const liked = (t.likes || []).includes(me());
    const FV = firebase.firestore.FieldValue;
    try { await col().doc(id).update({ likes: liked ? FV.arrayRemove(me()) : FV.arrayUnion(me()) }); }
    catch (e) { showSystemToast('Ошибка', 'Не удалось поставить отметку.', 'alert-circle', 'text-red-500', 'bg-red-50'); }
  }

  // ---------- просмотр ----------
  function openViewer(id) {
    const t = S.items.get(id);
    if (!t) return showSystemToast('Обучение недоступно', 'Возможно, его удалили или вам его не назначили.', 'lock', 'text-amber-500', 'bg-amber-50');
    markSeen(id);
    updateButton();
    closeReturnPill();
    const f = fmt(t);
    $('tvTitle').textContent = t.title;
    $('tvMeta').textContent = [f.label, t.audience, `автор: ${t.authorName || 'участник'}`].filter(Boolean).join(' · ');
    const liked = (t.likes || []).includes(me());
    const like = $('tvLike');
    like.dataset.like = id;
    like.setAttribute('aria-pressed', String(liked));
    like.className = `h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-sm font-semibold ${liked ? 'text-rose-500 bg-rose-50 dark:bg-rose-500/10' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`;
    like.innerHTML = `<i data-lucide="heart" class="w-4 h-4 ${liked ? 'fill-current' : ''}"></i><span>${(t.likes || []).length || ''}</span>`;
    $('tvGear').classList.toggle('hidden', !(canEdit(t) || isOwner() || t.authorId === me()));
    $('tvGear').dataset.menu = id;
    const frame = $('tvFrame');
    if (S.viewer && S.viewer.off) S.viewer.off();
    const off = BlockoTrainingFrame.mount(frame, t.html || '<p style="font:16px sans-serif;padding:24px">Пустое обучение.</p>', (cardId) => openCardFromTraining(cardId));
    S.viewer = { id, off, updatedAt: t.updatedAt };
    $('trainingViewer').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    lucide.createIcons({ root: $('trainingViewer') });
    try { const u = new URL(location.href); u.searchParams.set('learn', id); history.replaceState(null, '', u); } catch (e) { /* старый браузер */ }
  }
  function closeViewer() {
    $('trainingViewer').classList.add('hidden');
    document.body.style.overflow = '';
    if (S.viewer && S.viewer.off) S.viewer.off();
    $('tvFrame').srcdoc = '';
    S.viewer = null;
    try { const u = new URL(location.href); u.searchParams.delete('learn'); history.replaceState(null, '', u); } catch (e) { /* старый браузер */ }
  }

  function openCardFromTraining(cardId) {
    const colWith = ((typeof columns !== 'undefined' && columns) || []).find((c) => (c.cards || []).some((x) => String(x.id) === cardId));
    if (!colWith) return showSystemToast('Карточка не найдена', 'Возможно, её перенесли в архив или удалили.', 'search-x', 'text-amber-500', 'bg-amber-50');
    const back = S.viewer && S.viewer.id;
    closeViewer();
    openViewModal(colWith.id, cardId);
    if (back) showReturnPill(back);
  }
  function showReturnPill(id) {
    closeReturnPill();
    const b = document.createElement('button');
    b.id = 'trainingReturn';
    b.type = 'button';
    b.className = 'fixed left-1/2 -translate-x-1/2 bottom-6 z-[1150] h-11 px-5 rounded-full bg-gray-900 text-white dark:bg-white dark:text-gray-900 shadow-2xl text-sm font-semibold inline-flex items-center gap-2';
    b.innerHTML = '<i data-lucide="graduation-cap" class="w-4 h-4"></i> Вернуться к обучению';
    b.onclick = () => openViewer(id);
    document.body.appendChild(b);
    lucide.createIcons({ root: b });
    clearTimeout(showReturnPill.t);
    showReturnPill.t = setTimeout(closeReturnPill, 60000);
  }
  function closeReturnPill() { const b = $('trainingReturn'); if (b) b.remove(); }

  function maybeDeepLink() {
    if (S.deepLinkDone) return;
    const id = new URLSearchParams(location.search).get('learn');
    if (!id) { S.deepLinkDone = true; return; }
    if (S.items.has(id)) { S.deepLinkDone = true; openViewer(id); }
  }

  // ---------- редактирование ----------
  function openEditor(id) {
    const t = S.items.get(id);
    if (!t) return;
    $('teId').value = id;
    $('teTitle').value = t.title || '';
    $('teSummary').value = t.summary || '';
    $('teAudience').value = t.audience || '';
    $('teFormat').value = FORMATS[t.format] ? t.format : 'guide';
    $('tePoints').value = (t.points || []).join('\n');
    $('teHtml').value = t.html || '';
    $('teHint').textContent = `Проще попросить Claude: «Доработай обучение „${t.title}“ в проекте „${boardData.title || ''}“: …»`;
    $('trainingEditor').classList.remove('hidden');
    $('teTitle').focus();
  }
  function closeEditor() { $('trainingEditor').classList.add('hidden'); }
  async function saveEditor(e) {
    e.preventDefault();
    const id = $('teId').value;
    const t = S.items.get(id);
    if (!t) return;
    const html = $('teHtml').value;
    if (html.length > 600000) return showSystemToast('Слишком большая страница', 'HTML не длиннее 600 000 символов.', 'alert-circle', 'text-red-500', 'bg-red-50');
    const btn = $('teSave');
    btn.disabled = true;
    try {
      await col().doc(id).update({
        title: $('teTitle').value.trim().slice(0, 120) || t.title,
        summary: $('teSummary').value.trim().slice(0, 400),
        audience: $('teAudience').value.trim().slice(0, 80),
        format: $('teFormat').value,
        points: $('tePoints').value.split('\n').map((x) => x.trim().slice(0, 160)).filter(Boolean).slice(0, 6),
        html, updatedAt: Date.now(), via: 'site',
      });
      if (t.public) await BlockoAPI.call('syncTrainingPublic', { boardId: BOARD_ID, trainingId: id }).catch(() => {});
      closeEditor();
      showSystemToast('Сохранено', 'Обучение обновлено.', 'check-circle', 'text-green-500', 'bg-green-50');
      if (S.viewer && S.viewer.id === id) setTimeout(() => openViewer(id), 300);
    } catch (err) {
      showSystemToast('Не сохранилось', 'Проверьте права: менять может автор или владелец.', 'alert-circle', 'text-red-500', 'bg-red-50');
    } finally { btn.disabled = false; }
  }

  // ---------- «Команда проекта»: кому какое обучение ----------
  function memberSelect(uid, user) {
    if (!isOwner() || isLocalBoard || !user || user.role === 'owner') return '';
    const list = visible();
    if (!list.length) return '';
    const cur = user.training || '';
    const opts = [`<option value="">Обучение: не показывать</option>`]
      .concat(list.map((t) => `<option value="${esc(t.id)}" ${t.id === cur ? 'selected' : ''}>🎓 ${esc(t.title.length > 40 ? `${t.title.slice(0, 40)}…` : t.title)}</option>`));
    if (cur && !S.items.has(cur)) opts.push(`<option value="${esc(cur)}" selected>Удалённое обучение</option>`);
    return `<div class="px-3 pb-3 -mt-1 pointer-events-auto" onclick="event.stopPropagation()">
      <select aria-label="Какое обучение показывать" onchange="BlockoTrainings.assign(${jsArg(uid)}, this.value)" class="w-full text-xs bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg p-1.5 outline-none cursor-pointer hover:border-blue-400 transition-colors ${cur ? 'text-blue-600 dark:text-blue-400 font-semibold' : 'text-gray-500'}">${opts.join('')}</select>
    </div>`;
  }
  async function assign(uid, trainingId) {
    if (!isOwner()) return;
    const FV = firebase.firestore.FieldValue;
    try {
      await db.collection('boards').doc(BOARD_ID).update({ [`users.${uid}.training`]: trainingId ? trainingId : FV.delete() });
      const name = ((boardData.users || {})[uid] || {}).name || 'Участник';
      showSystemToast('Готово', trainingId ? `${name} увидит обучение на доске.` : `${name} больше не видит назначенное обучение.`, 'graduation-cap', 'text-blue-500', 'bg-blue-50');
    } catch (e) {
      showSystemToast('Ошибка', 'Не удалось назначить обучение.', 'alert-circle', 'text-red-500', 'bg-red-50');
    }
  }
  function refreshMembers() {
    const sb = $('membersSidebar');
    if (isOwner() && sb && !sb.classList.contains('translate-x-full') && typeof global.renderMembersSidebar === 'function') renderMembersSidebar();
  }

  // ---------- события ----------
  function bind() {
    $('trainingsSidebar').addEventListener('click', (e) => {
      const like = e.target.closest('[data-like]');
      if (like) { e.stopPropagation(); return toggleLike(like.dataset.like); }
      const gear = e.target.closest('[data-menu]');
      if (gear) { e.stopPropagation(); return openMenu(gear.dataset.menu, gear); }
      const prompt = e.target.closest('[data-prompt]');
      if (prompt) return copy(prompt.dataset.prompt, 'Вставьте запрос в Claude.');
      const card = e.target.closest('[data-open]');
      if (card) openViewer(card.dataset.open);
    });
    $('trainingsSidebar').addEventListener('keydown', (e) => {
      const card = e.target.closest && e.target.closest('[data-open]');
      if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openViewer(card.dataset.open); }
    });
    $('trainingsHelpBtn').addEventListener('click', toggleHelp);
    $('tvClose').addEventListener('click', closeViewer);
    $('tvBack').addEventListener('click', () => { closeViewer(); open(); });
    $('tvBack').title = 'Список обучений';
    $('tvLike').addEventListener('click', () => { toggleLike($('tvLike').dataset.like); });
    $('tvGear').addEventListener('click', (e) => { e.stopPropagation(); openMenu($('tvGear').dataset.menu, $('tvGear')); });
    $('trainingEditorForm').addEventListener('submit', saveEditor);
    $('teCancel').addEventListener('click', closeEditor);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!$('trainingEditor').classList.contains('hidden')) return closeEditor();
      if (!$('trainingViewer').classList.contains('hidden')) return closeViewer();
    });
  }

  // Лайк в окне просмотра обновляется из подписки; удалённое обучение закрывается
  function syncViewerLike() {
    const t = S.items.get(S.viewer.id);
    if (!t) { closeViewer(); return; }
    const liked = (t.likes || []).includes(me());
    const like = $('tvLike');
    like.className = `h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-sm font-semibold ${liked ? 'text-rose-500 bg-rose-50 dark:bg-rose-500/10' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`;
    like.innerHTML = `<i data-lucide="heart" class="w-4 h-4 ${liked ? 'fill-current' : ''}"></i><span>${(t.likes || []).length || ''}</span>`;
    lucide.createIcons({ root: like });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();

  global.BlockoTrainings = { onBoard, open, close, render: onSidebarOpened, openViewer, memberSelect, assign, list: visible };
})(window);
