// =====================================================================
// Blocko — окно CRM (crm.html): все CRM моих проектов, воронка / список / сводка, мастер создания.
// Открывается инструментом на главной (tools-hub.js, ?embed=1), с доски (?b=…&crm=…) или отдельно.
// =====================================================================
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const E = (s) => esc(s);
  const icons = (root) => { if (typeof lucide !== 'undefined') lucide.createIcons(root ? { root } : undefined); };
  const A = { uid: null, boards: [], crms: [], sel: null, session: null, mount: null, boardUnsub: null, view: null };
  const LAST = 'blocko_crm_last';
  try { A.view = localStorage.getItem('blocko_crm_view') || 'pipeline'; } catch (e) { A.view = 'pipeline'; }

  // Выигранная сделка — значимый момент: в окне CRM тоже салют (на доске fireConfetti свой).
  if (typeof window.fireConfetti !== 'function') {
    let last = 0;
    window.fireConfetti = function () {
      if (typeof confetti !== 'function' || Date.now() - last < 2000) return;
      last = Date.now();
      confetti({ particleCount: 150, spread: 100, origin: { y: 0 }, zIndex: 9999, disableForReducedMotion: true,
        colors: ['#3b82f6', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6'] });
    };
  }

  const boardOf = (id) => A.boards.find((b) => b.id === id);
  const key = (c) => `${c.boardId}/${c.id}`;
  const TPL_ICON = (t) => (BlockoCRM.TEMPLATES[t] || BlockoCRM.TEMPLATES.sales).icon;

  async function load() {
    const snap = await db.collection('boards').where('members', 'array-contains', A.uid).get();
    A.boards = snap.docs.map((d) => {
      const data = d.data();
      const role = ((data.users || {})[A.uid] || {}).role;
      return { id: d.id, title: data.title || 'Без названия', data, canEdit: data.owner === A.uid || role === 'owner' || role === 'editor' };
    }).sort((a, b) => a.title.localeCompare(b.title, 'ru'));
    const lists = await Promise.all(A.boards.map((b) => BlockoCRM.listCrms(b.id, A.uid).then((l) => l.map((c) => ({ ...c, boardId: b.id }))).catch(() => [])));
    A.crms = lists.flat().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  function pickInitial() {
    const q = new URLSearchParams(location.search);
    let want = q.get('b') && q.get('crm') ? `${q.get('b')}/${q.get('crm')}` : null;
    if (!want) try { want = localStorage.getItem(LAST); } catch (e) {}
    const hit = A.crms.find((c) => key(c) === want);
    return hit || A.crms[0] || null;
  }

  function navHtml() {
    if (!A.crms.length) return '<div class="px-3 py-6 text-sm text-gray-500">CRM пока нет.</div>';
    const groups = A.boards.map((b) => [b, A.crms.filter((c) => c.boardId === b.id)]).filter(([, l]) => l.length);
    return groups.map(([b, list]) => `<div class="cr-proj"><i data-lucide="folder" class="w-3.5 h-3.5"></i><span class="truncate">${E(b.title)}</span></div>
      ${list.map((c) => `<button type="button" class="cr-item ${A.sel && key(A.sel) === key(c) ? 'on' : ''}" data-pick="${E(key(c))}"><i data-lucide="${TPL_ICON(c.template)}" class="w-4 h-4 flex-none"></i><span class="flex-1 min-w-0 truncate">${E(c.name)}</span>${c.access && c.access[A.uid] && c.access[A.uid] !== 'admin' ? `<span class="text-[10px] font-semibold text-gray-400">${E(BlockoCRM.ROLES[c.access[A.uid]][0].split(' ')[0])}</span>` : ''}</button>`).join('')}`).join('');
  }
  function renderNav() { $('crNav').innerHTML = navHtml(); icons($('crNav')); }

  function emptyHtml() {
    const can = A.boards.some((b) => b.canEdit);
    return `<div class="h-full overflow-y-auto"><div class="max-w-2xl mx-auto py-8 sm:py-14 text-center">
      <span class="inline-flex w-16 h-16 rounded-[22px] items-center justify-center bg-blue-600 text-white shadow-lg shadow-blue-600/30"><i data-lucide="contact" class="w-8 h-8"></i></span>
      <h2 class="mt-5 text-2xl sm:text-3xl font-bold tracking-tight">CRM для вашего проекта</h2>
      <p class="mt-3 text-gray-500 dark:text-gray-400 text-[15px] leading-relaxed">Клиенты, заявки и сделки — в одной воронке рядом с задачами. Blocko подскажет, кому пора позвонить, и покажет, где теряются деньги.</p>
      <div class="mt-8 grid sm:grid-cols-3 gap-3 text-left">
        ${[['kanban', 'Воронка', 'Этапы — колонки, клиенты — карточки. Перетаскивайте по этапам.'], ['arrow-right-circle', 'Следующий шаг', 'У каждого клиента дата следующего действия. Просрочки видно сразу.'], ['shield-check', 'Доступ', 'Кто видит всех клиентов, кто только своих, а кто только смотрит.']]
          .map(([i, t, d]) => `<div class="p-4 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800"><i data-lucide="${i}" class="w-5 h-5 text-blue-600 dark:text-blue-400"></i><b class="block mt-2 text-sm">${t}</b><span class="block mt-1 text-xs text-gray-500 leading-relaxed">${d}</span></div>`).join('')}
      </div>
      ${can ? '<button type="button" data-new class="crm-btn is-primary mt-8" style="height:44px;padding:0 22px;font-size:15px"><i data-lucide="plus" class="w-5 h-5"></i>Создать CRM</button>'
        : `<p class="mt-8 text-sm text-gray-500">${A.boards.length ? 'CRM создают владелец или редактор проекта. Попросите их создать CRM и выдать вам доступ.' : 'Сначала создайте облачный проект на главной — CRM привязывается к проекту.'}</p>`}
    </div></div>`;
  }

  function header() {
    const c = A.sel;
    const b = c && boardOf(c.boardId);
    const crm = (A.session && A.session.crm) || c;
    $('crTitle').textContent = crm ? crm.name : 'CRM';
    $('crSub').textContent = b ? `Проект «${b.title}»` : 'Клиенты и сделки ваших проектов';
    const onBoard = $('crOnBoard');
    const tab = crm && b && BlockoCRM.hasTab(b.data, crm);
    onBoard.classList.toggle('hidden', !tab);
    if (tab) onBoard.href = `board.html?b=${encodeURIComponent(c.boardId)}&space=${encodeURIComponent(crm.spaceId)}`;
  }

  function select(c) {
    if (A.mount) A.mount.destroy();
    if (A.session) A.session.stop();
    if (A.boardUnsub) A.boardUnsub();
    A.mount = A.session = A.boardUnsub = null;
    A.sel = c;
    renderNav();
    const main = $('crMain');
    if (!c) { main.innerHTML = emptyHtml(); icons(main); header(); return; }
    try { localStorage.setItem(LAST, key(c)); } catch (e) {}
    const q = new URLSearchParams(location.search);
    q.set('b', c.boardId); q.set('crm', c.id);
    history.replaceState(null, '', `${location.pathname}?${q}`);
    const b = boardOf(c.boardId);
    const s = BlockoCRM.session({ boardId: c.boardId, uid: A.uid, board: b.data, crmId: c.id });
    s.view = A.view;
    A.session = s;
    // доска: участники, вкладки — держим свежими
    A.boardUnsub = db.collection('boards').doc(c.boardId).onSnapshot((d) => { if (d.exists) { b.data = d.data(); s.board = b.data; header(); if (A.mount) A.mount.refresh(); } }, () => {});
    main.innerHTML = '';
    A.mount = BlockoCRM.mount(s, main, {
      onView: (v) => { A.view = v; try { localStorage.setItem('blocko_crm_view', v); } catch (e) {} },
      hooks: { onDeleted: () => refresh(null) },
    });
    s.on(() => {
      if (!s.crm) return;
      const i = A.crms.findIndex((x) => key(x) === key(c));
      if (i >= 0 && (A.crms[i].name !== s.crm.name)) { A.crms[i] = { ...A.crms[i], ...s.crm }; renderNav(); }
      header();
    });
    s.start();
    header();
    openFromUrl(s);
  }

  // ссылка из «Моих задач»: crm.html?b=…&crm=…&client=… — сразу открыть карточку клиента
  function openFromUrl(s) {
    const q = new URLSearchParams(location.search);
    const id = q.get('client');
    if (!id) return;
    q.delete('client');
    history.replaceState(null, '', `${location.pathname}?${q}`);
    let done = false;
    const off = s.on(() => {
      if (done || !s.ready) return;
      done = true;
      setTimeout(() => off && off(), 0);
      if (s.clients.some((c) => c.id === id)) BlockoCRM.openClient(s, id); // нет клиента или доступа — просто остаёмся в воронке
    });
  }

  async function refresh(want) {
    const btn = $('crReload');
    btn.classList.add('is-busy');
    try {
      await load();
      const hit = want && A.crms.find((c) => key(c) === want);
      select(hit || (A.sel && A.crms.find((c) => key(c) === key(A.sel))) || A.crms[0] || null);
    } catch (e) {
      console.error(e);
      $('crMain').innerHTML = '<div class="crm-empty-big"><b>Не удалось загрузить</b><span>Проверьте интернет и нажмите «Обновить».</span></div>';
    } finally { btn.classList.remove('is-busy'); }
  }

  function newCrm() {
    BlockoCRM.openCreate({
      boards: A.boards.map((b) => ({ id: b.id, title: b.title, data: b.data, canEdit: b.canEdit })),
      boardId: A.sel ? A.sel.boardId : null, uid: A.uid,
      onCreated: ({ boardId, crmId }) => refresh(`${boardId}/${crmId}`),
    });
  }

  function pickSheet() {
    BlockoCRM.sheet({
      title: 'Мои CRM',
      body: `<div class="cr-nav">${navHtml()}</div>`,
      foot: '<button type="button" class="crm-btn is-primary w-full" data-new-m><i data-lucide="plus" class="w-4 h-4"></i>Новая CRM</button>',
      onMount: (el, close) => el.addEventListener('click', (e) => {
        const p = e.target.closest('[data-pick]');
        if (p) { close(); select(A.crms.find((c) => key(c) === p.dataset.pick)); }
        if (e.target.closest('[data-new-m]')) { close(); newCrm(); }
      }),
    });
  }

  document.addEventListener('click', (e) => {
    const p = e.target.closest('#crNav [data-pick]');
    if (p) { const c = A.crms.find((x) => key(x) === p.dataset.pick); if (c && (!A.sel || key(A.sel) !== key(c))) select(c); return; }
    if (e.target.closest('[data-new]')) newCrm();
  });
  $('crPick').addEventListener('click', pickSheet);
  $('crReload').addEventListener('click', () => refresh(A.sel ? key(A.sel) : null));
  icons();

  auth.onAuthStateChanged(async (user) => {
    if (!user) { location.href = 'index.html'; return; }
    A.uid = user.uid;
    try { await load(); select(pickInitial()); } catch (e) { console.error(e); $('crMain').innerHTML = '<div class="crm-empty-big"><b>Не удалось загрузить CRM</b><span>Проверьте интернет и обновите страницу.</span></div>'; }
    $('globalLoader').classList.add('is-done');
  });
})();
