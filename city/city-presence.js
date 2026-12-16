// Blocko City: отметка «где я» для своего героя в городе.
// Пишет только свою запись boards/{id}/presence/{uid} и только пока страница открыта и видна.
//   data-page="board" (board.html) — вкладка доски и открытая задача, раз в 15 секунд при изменении
//     и не реже раза в 3 минуты; название задачи можно скрыть в городе («Мой герой»);
//     Ещё пишет inputAt — когда человек последний раз трогал мышь или клавиатуру (для «Отошёл»).
//     Скрытая вкладка тоже отмечается раз в 3 минуты, пока человек не пропал больше чем на час;
//   data-page="lk" (index.html) — «в личном кабинете» раз в 4 минуты, только для проектов,
//     город которых человек открывал (не больше 5).
(function () {
  'use strict';
  const HIDE_KEY = 'blocko_city_hide_card';
  const BOARDS_KEY = 'blocko_city_boards';
  const script = document.currentScript;
  const page = (script && script.dataset.page) || '';
  const off = new Set(); // проекты, куда писать нельзя (нет доступа или правила ещё старые)

  const user = () => { try { return auth.currentUser || null; } catch (e) { return null; } };
  const visible = () => document.visibilityState === 'visible';
  const ls = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };

  function write(boardId, fields) {
    const u = user();
    if (!u || !boardId || off.has(boardId) || typeof db === 'undefined') return;
    db.collection('boards').doc(boardId).collection('presence').doc(u.uid).set(fields, { merge: true })
      .catch((err) => { if (err && err.code === 'permission-denied') off.add(boardId); });
  }

  if (page === 'board') {
    let lastKey = '', lastAt = 0, sentInput = 0;
    const GONE_MS = 60 * 60 * 1000; // час без мыши и клавиатуры — больше не «в работе»
    const IDLE_MS = 10 * 60 * 1000;
    let input = Date.now();
    const touch = () => { input = Date.now(); };
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => window.addEventListener(ev, touch, { passive: true, capture: true }));
    let mv = 0;
    window.addEventListener('pointermove', () => { const n = Date.now(); if (n - mv > 5000) { mv = n; touch(); } }, { passive: true, capture: true });
    const state = () => {
      // Глобальные переменные board.html (объявлены через let в обычном скрипте)
      /* global BOARD_ID, currentSpaceId, activeContentView, viewingCard, boardData */
      const id = typeof BOARD_ID !== 'undefined' ? BOARD_ID : null;
      if (!id || (typeof boardData !== 'undefined' && boardData && boardData.isLocal)) return null;
      const space = typeof currentSpaceId !== 'undefined' && currentSpaceId ? String(currentSpaceId).slice(0, 80) : 'default';
      const modal = document.getElementById('contentViewModal');
      const open = modal && !modal.classList.contains('hidden') && typeof activeContentView !== 'undefined' && activeContentView;
      const hide = ls(HIDE_KEY) === '1';
      const card = open && !hide && typeof viewingCard !== 'undefined' && viewingCard ? viewingCard : null;
      return {
        id,
        cardId: card ? String(card.id || '').slice(0, 128) : '',
        cardTitle: card ? String(card.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) : '',
        space,
      };
    };
    const tick = () => {
      if (!user()) return;
      const now = Date.now();
      if (now - input > GONE_MS) return; // ушёл, вкладка забыта открытой
      const s = state();
      if (!s) return;
      const key = `${s.id}|${s.space}|${s.cardId}|${s.cardTitle}`;
      // вернулся после «Отошёл» — сказать сразу, а не через 3 минуты
      const back = input - sentInput > 60 * 1000 && now - sentInput >= IDLE_MS - 60 * 1000;
      if (!back && (!visible() || key === lastKey) && now - lastAt < 3 * 60 * 1000) return;
      lastKey = key; lastAt = now; sentInput = input;
      write(s.id, { where: 'board', space: s.space, cardId: s.cardId, cardTitle: s.cardTitle, lastActive: now, inputAt: input });
    };
    setInterval(tick, 15000);
    document.addEventListener('visibilitychange', () => { if (visible()) { lastAt = 0; tick(); } });
    setTimeout(tick, 5000);
  }

  if (page === 'lk') {
    let lastAt = 0;
    const boards = () => { try { return (JSON.parse(ls(BOARDS_KEY) || '[]') || []).filter((x) => typeof x === 'string').slice(0, 5); } catch (e) { return []; } };
    const tick = () => {
      if (!visible() || !user()) return;
      const now = Date.now();
      if (now - lastAt < 4 * 60 * 1000 - 1000) return;
      const list = boards();
      if (!list.length) return;
      lastAt = now;
      for (const id of list) write(id, { where: 'lk', lkAt: now });
    };
    setInterval(tick, 60000);
    document.addEventListener('visibilitychange', () => { if (visible()) tick(); });
    setTimeout(tick, 5000);
  }
})();
