// =====================================================================
// Главная: чек-лист «Первые шаги» (ROADMAP 46) — доводит новичка до пользы.
//   1) Проект создан   — есть хотя бы один проект (облачный или на устройстве);
//   2) Пригласите коллегу — в одном из моих облачных проектов есть второй человек;
//   3) Подключите Claude — есть подключение (операция listClaudeConnections);
//   4) Первый клиент в CRM — в любой моей CRM есть клиент.
// Шаги отмечаются сами. Показываем, только когда есть хотя бы один проект
// (для пустой главной есть свой экран). «×» прячет список навсегда; когда все
// шаги выполнены — короткое «Всё готово» и список уходит.
// Зависит от index.html: db, currentUser, onlineBoards, getLocalBoards,
// openCreateModal, showSystemToast, lucide; от api.js и claude-connect.js.
// =====================================================================
(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* eslint-disable no-undef */
  const G = { user: () => currentUser, boards: () => onlineBoards, local: () => getLocalBoards(), db: () => db };
  /* eslint-enable no-undef */
  const g = (k) => { try { return G[k](); } catch (e) { return undefined; } };
  const uid = () => (g('user') || {}).id || null;
  const key = (name) => `blocko_first_steps_${name}_${uid()}`;
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* приватный режим */ } },
  };
  const CLAUDE_CACHE = 'blocko_claude_connected'; // общий с claude-banner.js
  const HOUR = 36e5;

  const S = { claude: false, crm: false, checking: { claude: false, crm: false }, checkedAt: { claude: 0, crm: 0 }, celebrated: false };

  // ---------- проверки ----------
  const cloudBoards = () => (g('boards') || []);
  const ownBoards = () => cloudBoards().filter((b) => b.owner === uid());
  const projectCount = () => cloudBoards().length + Object.keys(g('local') || {}).length;
  const invited = () => ownBoards().some((b) => Array.isArray(b.members) && b.members.length > 1);

  async function checkClaude() {
    if (S.claude || ls.get(key('claude'))) { S.claude = true; return; }
    if (Number(ls.get(CLAUDE_CACHE)) > 0) { S.claude = true; ls.set(key('claude'), '1'); return; }
    if (S.checking.claude || Date.now() - S.checkedAt.claude < HOUR || !global.BlockoAPI) return;
    S.checking.claude = true;
    try {
      const res = await BlockoAPI.call('listClaudeConnections', {});
      S.checkedAt.claude = Date.now();
      if (res && res.connections && res.connections.length) { S.claude = true; ls.set(key('claude'), '1'); }
    } catch (e) { /* сервер недоступен — проверим позже */ } finally { S.checking.claude = false; }
  }

  async function checkCrm() {
    if (S.crm || ls.get(key('crm'))) { S.crm = true; return; }
    const db = g('db');
    const me = uid();
    if (!db || !me || S.checking.crm || Date.now() - S.checkedAt.crm < HOUR) return;
    // Смотрим только проекты, где уже есть вкладка CRM — без лишних чтений базы
    const withCrm = cloudBoards().filter((b) => (b.spaces || []).some((s) => s && s.type === 'crm')).slice(0, 10);
    S.checkedAt.crm = Date.now();
    if (!withCrm.length) return;
    S.checking.crm = true;
    try {
      for (const b of withCrm) {
        const crms = await db.collection('boards').doc(b.id).collection('crms').where('members', 'array-contains', me).get().catch(() => null);
        for (const c of (crms ? crms.docs : [])) {
          const one = await c.ref.collection('clients').limit(1).get().catch(() => null);
          if (one && !one.empty) { S.crm = true; ls.set(key('crm'), '1'); return; }
        }
      }
    } finally { S.checking.crm = false; }
  }

  // ---------- шаги ----------
  function steps() {
    const own = ownBoards()[0];
    return [
      { id: 'project', done: projectCount() > 0, icon: 'folder-plus', title: 'Проект создан', text: 'Доска для задач команды', action: 'Новый проект', run: () => { if (typeof openCreateModal === 'function') openCreateModal(); } },
      { id: 'invite', done: invited(), icon: 'user-plus', title: 'Пригласите коллегу', text: 'Вместе задачи двигаются быстрее',
        action: own ? 'Пригласить' : 'Создать облачный проект',
        run: () => { if (own) location.href = `board.html?b=${encodeURIComponent(own.id)}&invite=1`; else if (typeof openCreateModal === 'function') openCreateModal(); } },
      { id: 'claude', done: S.claude, icon: 'sparkles', title: 'Подключите Claude', text: 'Создаст задачи и доски по вашей просьбе', action: 'Подключить',
        run: () => { if (global.BlockoClaude) BlockoClaude.open(); else location.href = 'connect-claude.html'; } },
      { id: 'crm', done: S.crm, icon: 'contact', title: 'Первый клиент в CRM', text: 'Сделки и переписка в одном месте', action: 'Открыть CRM', run: () => { location.href = 'crm.html'; } },
    ];
  }

  // ---------- отрисовка ----------
  function ensureBox() {
    let box = $('firstSteps');
    if (box) return box;
    const anchor = $('boardsGrid');
    const header = anchor && anchor.previousElementSibling;
    if (!anchor || !header) return null;
    box = document.createElement('section');
    box.id = 'firstSteps';
    box.setAttribute('aria-label', 'Первые шаги');
    box.className = 'mb-6 sm:mb-8';
    header.parentNode.insertBefore(box, header);
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fs-step],[data-fs-close]');
      if (!b) return;
      if (b.dataset.fsClose !== undefined) { ls.set(key('hidden'), '1'); box.remove(); return; }
      const s = steps().find((x) => x.id === b.dataset.fsStep);
      if (s) s.run();
    });
    return box;
  }

  function render() {
    const me = uid();
    const box = $('firstSteps');
    if (!me || ls.get(key('hidden')) || projectCount() === 0) { if (box) box.remove(); return; }
    const list = steps();
    const done = list.filter((s) => s.done).length;
    if (done === list.length) return finish();
    const el = ensureBox();
    if (!el) return;
    const pct = Math.round((done / list.length) * 100);
    el.innerHTML = `
      <div class="relative rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 shadow-sm">
        <div class="flex items-center gap-3 pr-8">
          <h3 class="text-sm font-semibold text-gray-900 dark:text-white">Первые шаги</h3>
          <span class="text-xs text-gray-500 dark:text-gray-400 tabular-nums">${done} из ${list.length}</span>
          <div class="flex-1 max-w-[12rem] h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden" role="progressbar" aria-valuemin="0" aria-valuemax="${list.length}" aria-valuenow="${done}" aria-label="Выполнено шагов"><div class="h-full rounded-full bg-emerald-500 transition-all duration-500" style="width:${pct}%"></div></div>
        </div>
        <button type="button" data-fs-close class="absolute top-3 right-3 w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800" title="Скрыть" aria-label="Скрыть первые шаги"><i data-lucide="x" class="w-4 h-4 pointer-events-none"></i></button>
        <ol class="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
          ${list.map((s, i) => `
          <li class="flex items-center gap-3 rounded-xl px-3 py-2.5 ${s.done ? 'bg-emerald-50/70 dark:bg-emerald-900/10' : 'bg-gray-50 dark:bg-gray-800/50'}">
            <span class="flex-none w-8 h-8 rounded-full flex items-center justify-center ${s.done ? 'bg-emerald-500 text-white' : 'bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400'}">
              ${s.done ? '<i data-lucide="check" class="w-4 h-4"></i>' : `<i data-lucide="${s.icon}" class="w-4 h-4"></i>`}
            </span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm font-medium ${s.done ? 'text-gray-500 dark:text-gray-400 line-through decoration-gray-300 dark:decoration-gray-600' : 'text-gray-900 dark:text-white'}"><span class="sr-only">Шаг ${i + 1}: </span>${esc(s.title)}</span>
              ${s.done ? '' : `<span class="block text-xs text-gray-500 dark:text-gray-400 truncate">${esc(s.text)}</span>`}
            </span>
            ${s.done ? '' : `<button type="button" data-fs-step="${s.id}" class="flex-none h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap">${esc(s.action)}</button>`}
          </li>`).join('')}
        </ol>
      </div>`;
    if (global.lucide) lucide.createIcons({ root: el });
  }

  function finish() {
    const box = $('firstSteps');
    if (!box) { ls.set(key('hidden'), '1'); return; } // всё было сделано ещё до первого показа
    if (S.celebrated) return;
    S.celebrated = true;
    ls.set(key('hidden'), '1');
    box.innerHTML = `<div class="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-900/10 p-4 text-sm font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2"><i data-lucide="party-popper" class="w-4 h-4"></i>Все первые шаги пройдены. Отличный старт!</div>`;
    if (global.lucide) lucide.createIcons({ root: box });
    if (typeof global.confetti === 'function') global.confetti({ particleCount: 90, spread: 70, origin: { y: 0.3 }, disableForReducedMotion: true });
    setTimeout(() => box.remove(), 5000);
  }

  let timer = null;
  function update() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!uid() || ls.get(key('hidden'))) { const b = $('firstSteps'); if (b) b.remove(); return; }
      render();
      await Promise.all([checkClaude(), checkCrm()]);
      render();
    }, 300);
  }

  // Окно подключения Claude сообщает об изменениях
  global.addEventListener('blocko:claude-connections', (e) => {
    const n = e && e.detail && e.detail.count;
    if (n > 0 && uid()) { S.claude = true; ls.set(key('claude'), '1'); render(); }
  });
  // Вернулись на вкладку (например, из CRM) — перепроверим
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !$('firstSteps')) return;
    S.checkedAt.crm = 0;
    update();
  });

  global.BlockoFirstSteps = { update, render };
})(window);
