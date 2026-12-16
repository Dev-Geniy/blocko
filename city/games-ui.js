// =====================================================================
// Blocko Office — окно игр чилл-зоны (этап 7). Открывается, когда сел на пуф у игрового столика,
// закрывается, когда встал. Офис виден за окном, размытый.
//
// Вдвоём (с ИИ трёх уровней или с коллегой): шахматы, шашки, морской бой.
// В одиночку: судоку с заметками — задача дня одна у всех, личные рекорды.
// Доска всегда целиком на экране, без прокрутки: её размер берётся от свободного места в окне.
// Партия с коллегой — документ boards/{id}/games/{gameId}: ходы строками, как сообщения чата.
// Морской бой: свой флот знает только свой браузер, на выстрел отвечает он же.
// Правила и ИИ — city/games-logic.js, шахматы — chess.js и Stockfish с jsDelivr.
// =====================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoGamesUI = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const CHESS_URL = 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js';
  const STOCKFISH_URL = 'https://cdn.jsdelivr.net/npm/stockfish.js@10.0.2/stockfish.js';
  const FRESH = 30 * 60 * 1000; // партия без ходов дольше получаса — столик снова свободен
  const SF_LEVEL = [{ skill: 0, ms: 150 }, { skill: 8, ms: 500 }, { skill: 18, ms: 1200 }];
  const PIECES = { wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙', bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟' };
  const FILES = 'abcdefgh';

  const escText = (s) => String(s == null ? '' : s).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);

  // ---------- шахматы: chess.js и Stockfish грузятся только когда нужны ----------
  let chessLib = null;
  function loadChess() {
    if (!chessLib && typeof window !== 'undefined' && window.BlockoChess) chessLib = Promise.resolve(window.BlockoChess); // уже загружен (и в тестах)
    if (!chessLib) chessLib = import(CHESS_URL).then((m) => m.Chess).catch((e) => { chessLib = null; throw e; });
    return chessLib;
  }
  let engine = null;
  function stockfish() {
    if (engine) return engine;
    try {
      const url = URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(STOCKFISH_URL)});`], { type: 'application/javascript' }));
      const w = new Worker(url);
      let wait = null;
      w.onmessage = (e) => {
        const line = String(e.data || '');
        if (wait && line.startsWith('bestmove')) { const r = wait; wait = null; r(line.split(' ')[1] || ''); }
      };
      w.onerror = () => { if (wait) { const r = wait; wait = null; r(''); } engine = null; };
      w.postMessage('uci');
      engine = {
        best(fen, level) {
          const lv = SF_LEVEL[level] || SF_LEVEL[1];
          return new Promise((resolve) => {
            const t = setTimeout(() => { if (wait) { wait = null; resolve(''); } }, lv.ms + 8000);
            wait = (m) => { clearTimeout(t); resolve(m); };
            w.postMessage(`setoption name Skill Level value ${lv.skill}`);
            w.postMessage(`position fen ${fen}`);
            w.postMessage(`go movetime ${lv.ms}`);
          });
        },
      };
    } catch (e) { engine = null; }
    return engine;
  }
  /** Запасной шахматный ИИ, если Stockfish не загрузился: берёт выгодное, не подставляет фигуры */
  function simpleChess(chess, level) {
    const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    const score = (c) => c.board().flat().reduce((s, p) => s + (p ? (p.color === 'w' ? 1 : -1) * V[p.type] : 0), 0);
    const side = chess.turn() === 'w' ? 1 : -1;
    const moves = chess.moves({ verbose: true });
    if (!moves.length) return '';
    if (level === 0 && Math.random() < 0.5) { const m = moves[Math.floor(Math.random() * moves.length)]; return m.from + m.to + (m.promotion || ''); }
    let best = moves[0], bestV = -Infinity;
    for (const m of moves) {
      chess.move(m);
      let v;
      if (chess.isCheckmate()) v = 1000;
      else {
        let worst = Infinity;
        for (const r of chess.moves({ verbose: true })) { chess.move(r); worst = Math.min(worst, chess.isCheckmate() ? -1000 : side * score(chess)); chess.undo(); }
        v = worst === Infinity ? 0 : worst;
      }
      chess.undo();
      v += Math.random() * 0.3;
      if (v > bestV) { bestV = v; best = m; }
    }
    return best.from + best.to + (best.promotion || '');
  }

  function create(o) {
    const G = window.BlockoGames;
    const doc = document;
    const db = () => (o.db ? o.db() : null);
    const nameOf = (u) => (o.nameOf ? o.nameOf(u) : '') || 'Коллега';
    const toast = (t) => (o.toast ? o.toast(t) : null);

    const S = {
      open: false, mode: null, table: -1, games: new Map(), unsub: null, unsubCur: null,
      cur: null, puz: null, records: null, timer: 0, invites: new Set(), scoreCache: new Map(),
    };

    // ---------- окно ----------
    let el = null;
    function ensure() {
      if (el) return el;
      el = doc.createElement('div');
      el.id = 'cityGame';
      el.className = 'city-game hidden';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.setAttribute('aria-labelledby', 'cityGameTitle');
      el.innerHTML = `<div class="city-game-panel">
        <div class="city-game-head">
          <button type="button" class="city-game-back hidden" data-act="menu" aria-label="Все игры"><i data-lucide="chevron-left" class="w-5 h-5"></i></button>
          <div class="min-w-0 flex-1"><h2 id="cityGameTitle" class="font-semibold text-base truncate"></h2><p class="city-game-sub text-xs text-gray-500 truncate"></p></div>
          <button type="button" class="gm-btn" data-act="stand" title="Встать из-за столика (Esc)"><i data-lucide="log-out" class="w-4 h-4"></i><span>Встать</span></button>
        </div>
        <div class="city-game-body"></div>
        <div class="city-game-foot"></div>
      </div>`;
      el.addEventListener('click', onClick);
      doc.body.appendChild(el);
      return el;
    }
    const $q = (s) => ensure().querySelector(s);
    /** Окно: заголовок, тело, кнопки внизу. layout: '' — меню, 'board' — доска во всё окно, 'wide' — две доски рядом */
    function frame(title, sub, body, foot, back, layout = '') {
      ensure();
      const panel = $q('.city-game-panel');
      panel.classList.toggle('is-board', !!layout);
      panel.classList.toggle('is-wide', layout === 'wide');
      $q('#cityGameTitle').textContent = title;
      $q('.city-game-sub').textContent = sub || '';
      $q('.city-game-body').innerHTML = body;
      $q('.city-game-foot').innerHTML = foot || '';
      $q('.city-game-back').classList.toggle('hidden', !back);
      if (window.lucide) window.lucide.createIcons();
    }
    function show() {
      ensure().classList.remove('hidden');
      if (!S.open) { S.open = true; if (o.onPlaying) o.onPlaying(true); }
      clearInterval(S.timer);
      S.timer = setInterval(tick, 1000);
    }
    function close() {
      if (!S.open) return;
      S.open = false;
      clearInterval(S.timer);
      if (el) el.classList.add('hidden');
      // ждал коллегу и никто не пришёл — столик освобождаем
      const c = S.cur;
      if (c && c.net && c.doc && c.doc.status === 'open' && c.doc.a === o.uid) gameRef(c.id).delete().catch(() => {});
      stopCur();
      S.cur = null; S.puz = null; S.mode = null; S.table = -1;
      if (o.onPlaying) o.onPlaying(false);
    }

    const btn = (label, act, extra = '', cls = '', icon = '') => `<button type="button" class="gm-btn ${cls}" data-act="${act}" ${extra}>${icon ? `<i data-lucide="${icon}" class="w-4 h-4"></i>` : ''}<span>${escText(label)}</span></button>`;

    // ---------- что за столиком (для подсказки у пуфа) ----------
    const fresh = (g) => g && Date.now() - Number(g.updatedAt || g.at || 0) < FRESH;
    function gameAt(table) {
      let best = null;
      for (const [id, g] of S.games) {
        if (g.table !== table || !fresh(g)) continue;
        if (!best || Number(g.updatedAt || 0) > Number(best.g.updatedAt || 0)) best = { id, g };
      }
      return best;
    }
    function tableInfo(table) {
      if (S.cur && !S.cur.net && S.table === table) return { kind: 'mine', text: `Вы играете: ${title(S.cur.kind)}` };
      if (S.puz && S.table === table) return { kind: 'mine', text: `Вы решаете: ${G.PUZZLES[S.puz.kind].name}` };
      const at = gameAt(table);
      if (!at) return { kind: 'free', text: o.gamesOff && o.gamesOff() ? 'Руководитель выключил игры в офисе.' : 'Свободно. Сядьте, чтобы сыграть с ИИ, позвать коллегу или решить задачу дня.' };
      const g = at.g;
      if (g.status === 'open') {
        if (g.a === o.uid) return { kind: 'wait', id: at.id, text: `Вы ждёте соперника: ${title(g.kind)}` };
        return { kind: 'join', id: at.id, side: 1, text: `${g.aName || nameOf(g.a)} ждёт соперника: ${title(g.kind)}. Сядьте напротив и играйте.` };
      }
      const mine = g.a === o.uid || g.b === o.uid;
      return { kind: mine ? 'mine-net' : 'watch', id: at.id, side: g.a === o.uid ? 0 : 1, text: `${title(g.kind)}: ${g.aName || nameOf(g.a)} и ${g.bName || nameOf(g.b)}` };
    }
    const title = (kind) => (G.DUELS[kind] || G.PUZZLES[kind] || { name: 'Игра' }).name;

    // ---------- база ----------
    const gamesCol = () => db().collection('boards').doc(o.boardId()).collection('games');
    const gameRef = (id) => gamesCol().doc(id);
    function listen() {
      stopListen();
      if (!db() || !o.boardId()) return;
      try {
        S.unsub = gamesCol().where('status', 'in', ['open', 'play']).limit(60).onSnapshot((snap) => {
          S.games.clear();
          snap.forEach((d) => S.games.set(d.id, d.data()));
          checkInvites();
          if (o.onTables) o.onTables();
        }, () => {});
      } catch (e) { /* нет доступа */ }
    }
    function stopListen() { if (S.unsub) { S.unsub(); S.unsub = null; } S.games.clear(); }
    function stopCur() { if (S.unsubCur) { S.unsubCur(); S.unsubCur = null; } }

    // ---------- приглашения ----------
    let inviteEl = null;
    function checkInvites() {
      for (const [id, g] of S.games) {
        if (g.status !== 'open' || g.invite !== o.uid || !fresh(g) || S.invites.has(id)) continue;
        S.invites.add(id);
        showInvite(id, g);
      }
    }
    function showInvite(id, g) {
      if (!inviteEl) {
        inviteEl = doc.createElement('div');
        inviteEl.className = 'city-game-invite';
        inviteEl.setAttribute('role', 'status');
        doc.body.appendChild(inviteEl);
      }
      inviteEl.innerHTML = `<p class="text-sm"><b>${escText(g.aName || nameOf(g.a))}</b> зовёт сыграть: ${escText(title(g.kind))}, столик ${g.table + 1}.</p>
        <div class="flex gap-2 mt-2"><button type="button" class="gm-btn is-main" data-yes><span>Сыграть</span></button><button type="button" class="gm-btn" data-no><span>Не сейчас</span></button></div>`;
      inviteEl.classList.remove('hidden');
      inviteEl.querySelector('[data-yes]').onclick = () => { inviteEl.classList.add('hidden'); if (o.sitAt && o.sitAt(g.table, 1) !== false) join(id); };
      inviteEl.querySelector('[data-no]').onclick = () => inviteEl.classList.add('hidden');
      setTimeout(() => { if (inviteEl) inviteEl.classList.add('hidden'); }, 60000);
    }

    // ---------- меню столика ----------
    function openTable(table) {
      S.table = table;
      const info = tableInfo(table);
      if (info.kind === 'join') { join(info.id); return; }
      if (info.kind === 'mine-net' || info.kind === 'wait') { openNet(info.id); return; }
      if (info.kind === 'watch') { watch(info.id); return; }
      menu();
      // руководитель мог выключить игры, пока вы шли к столику
      if (o.refreshOff) { const was = !!(o.gamesOff && o.gamesOff()); o.refreshOff().then(() => { if (S.mode === 'menu' && was !== !!o.gamesOff()) menu(); }); }
    }
    function menu() {
      stopCur();
      S.cur = null; S.puz = null; S.mode = 'menu';
      const off = o.gamesOff && o.gamesOff();
      const boss = o.isBoss && o.isBoss();
      const duel = Object.entries(G.DUELS).map(([k, d]) => tile(k, d, 'pick', 'С ИИ или коллегой')).join('');
      const solo = Object.entries(G.PUZZLES).map(([k, d]) => tile(k, d, 'puzzle', 'Задача дня и случайные')).join('');
      const body = off && !boss
        ? '<p class="text-sm text-gray-600 dark:text-gray-300">Руководитель выключил игры в этом офисе. Посидеть в чилл-зоне можно, а сыграть — когда он снова их включит.</p>'
        : `<p class="city-game-h">Вдвоём: с ИИ или с коллегой</p><div class="city-game-tiles">${duel}</div>
           <p class="city-game-h">В одиночку: задача дня</p><div class="city-game-tiles">${solo}</div>`;
      const foot = boss && !o.demo ? btn(off ? 'Включить игры в офисе' : 'Выключить игры в офисе', 'toggle-off') : '';
      frame(`Игровой столик ${S.table + 1}`, off && boss ? 'Игры выключены для команды. Вы как руководитель можете играть и включить их.' : 'Пока вы здесь, у вас статус «В чилл-зоне», это перерыв в учёте времени.', body, foot, false);
      show();
    }
    const tile = (k, d, act, note) => `<button type="button" class="city-game-tile" data-act="${act}" data-kind="${k}"><span class="city-game-ico"><i data-lucide="${d.icon}" class="w-5 h-5"></i></span><span class="min-w-0 text-left"><span class="block">${escText(d.name)}</span><span class="block text-xs font-normal text-gray-500">${escText(note)}</span></span></button>`;
    const RULES = {
      chess: 'Классические правила. Нажмите фигуру, точки покажут, куда она может пойти. Пешка в конце доски становится ферзём.',
      checkers: 'Русские шашки. Бить обязательно, назад бить тоже можно, дамка ходит на любое расстояние. Шашки, которые могут ходить, подсвечены.',
      battleship: 'Флот расставляется сам по правилам: корабли не касаются друг друга. Попали — стреляйте ещё. Клетки вокруг потопленного корабля закрываются.',
    };
    function pickDuel(kind) {
      S.mode = 'pick';
      const lv = G.LEVELS.map((n, i) => btn(n, 'ai', `data-kind="${kind}" data-level="${i}"`, i === 1 ? 'is-main' : '')).join('');
      const net = o.demo || !db() ? '<p class="text-xs text-gray-500 mt-2">В демо коллег нет. В своём проекте можно ждать коллегу за столиком или позвать его.</p>'
        : `<p class="city-game-h mt-4">С коллегой</p><div class="flex flex-wrap gap-2">${btn('Ждать соперника', 'wait', `data-kind="${kind}"`, '', 'user-plus')}</div>
           <p class="text-xs text-gray-500 mt-2">Коллега сядет напротив и начнёт партию. Ещё можно подойти к коллеге и нажать «Позвать играть».</p>`;
      frame(title(kind), 'Выберите соперника', `<p class="text-sm text-gray-600 dark:text-gray-300 mb-4">${escText(RULES[kind] || '')}</p><p class="city-game-h">С ИИ: уровень</p><div class="flex flex-wrap gap-2">${lv}</div>${net}`, '', true);
    }

    // ---------- партия: общее ----------
    /** Состояние партии по ходам: кто ходит (1 или 2), кто победил (0 — идёт, 3 — ничья) */
    function duelState(kind, moves, Chess) {
      if (kind === 'checkers') return G.ckReplay(moves);
      if (kind === 'battleship') { const s = G.bsReplay(moves); return { ...s, actor: s.pending !== null ? 3 - s.turn : s.turn }; }
      if (kind === 'chess') {
        const c = new Chess();
        for (const m of moves) { try { c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] || 'q' }); } catch (e) { break; } }
        let winner = 0;
        if (c.isCheckmate()) winner = c.turn() === 'w' ? 2 : 1;
        else if (c.isDraw() || c.isStalemate() || c.isThreefoldRepetition() || c.isInsufficientMaterial()) winner = 3;
        return { chess: c, turn: c.turn() === 'w' ? 1 : 2, winner };
      }
      return { turn: 1, winner: 0 };
    }
    const actorOf = (st) => (st.actor || st.turn);

    async function startAi(kind, level) {
      const c = { kind, net: false, level, me: 1, moves: [], sel: null };
      if (kind === 'chess') { try { c.Chess = await loadChess(); } catch (e) { toast('Шахматы не загрузились. Проверьте интернет и попробуйте ещё раз.'); return; } }
      if (kind === 'battleship') { c.fleet = G.bsFleet(); c.aiFleet = G.bsFleet(); }
      S.cur = c; S.mode = 'duel';
      renderDuel();
      show();
    }

    async function createOpen(kind, table, invite) {
      if (!db()) return;
      if (o.gamesOff && o.gamesOff() && !(o.isBoss && o.isBoss())) { toast('Руководитель выключил игры в офисе.'); return; }
      try {
        if (kind === 'chess') await loadChess();
        const ref = gamesCol().doc();
        const now = Date.now();
        await ref.set({ kind, table, a: o.uid, b: '', aName: o.myName() || '', bName: '', players: [o.uid], moves: [], status: 'open', winner: '', invite: invite || '', at: now, updatedAt: now });
        S.table = table;
        openNet(ref.id);
      } catch (e) { toast('Не получилось начать партию. Попробуйте ещё раз.'); }
    }
    async function join(id) {
      if (!db()) return;
      const ref = gameRef(id);
      try {
        await db().runTransaction(async (t) => {
          const d = await t.get(ref);
          const g = d.data();
          if (!d.exists || g.status !== 'open' || g.b || g.a === o.uid) throw new Error('busy');
          t.update(ref, { b: o.uid, bName: o.myName() || '', players: [g.a, o.uid], status: 'play', updatedAt: Date.now() });
        });
        openNet(id);
      } catch (e) { toast('За этим столиком уже играют.'); openNet(id); }
    }
    async function openNet(id) {
      stopCur();
      const c = { id, net: true, kind: null, me: 0, moves: [], sel: null, doc: null };
      S.cur = c; S.mode = 'duel';
      frame('Загрузка партии…', '', '<p class="text-sm text-gray-500">Секунду…</p>', '', true);
      show();
      S.unsubCur = gameRef(id).onSnapshot(async (snap) => {
        if (S.cur !== c) return;
        if (!snap.exists) { toast('Партия закрыта.'); menu(); return; }
        const g = snap.data();
        if (!G.DUELS[g.kind]) { frame('Игра недоступна', '', '<p class="text-sm">Этой игры больше нет в чилл-зоне. Выберите другую.</p>', btn('Все игры', 'menu', '', 'is-main'), true); return; }
        c.doc = g; c.kind = g.kind; c.moves = Array.isArray(g.moves) ? g.moves : [];
        c.me = g.a === o.uid ? 1 : g.b === o.uid ? 2 : 0;
        if (S.table < 0) S.table = g.table;
        if (c.kind === 'chess' && !c.Chess) { try { c.Chess = await loadChess(); } catch (e) { frame('Шахматы', '', '<p class="text-sm">Шахматы не загрузились. Проверьте интернет.</p>', '', true); return; } }
        if (c.kind === 'battleship' && c.me) c.fleet = myFleet(id);
        // счёт с этим коллегой: при начале партии и ещё раз, когда она закончилась
        if (c.me && g.b && (g.status === 'play' || g.status === 'done') && c.scored !== g.status) { c.scored = g.status; loadScore(c.me === 1 ? g.b : g.a); }
        renderDuel();
        autoStep();
      }, () => { toast('Партия недоступна.'); menu(); });
    }
    const watch = (id) => openNet(id);

    /** Свой флот в морском бое с коллегой: знает только этот браузер */
    function myFleet(id) {
      const key = `blocko_bs_${id}`;
      try { const v = JSON.parse(localStorage.getItem(key) || 'null'); if (Array.isArray(v) && v.length === G.FLEET.length) return v; } catch (e) { /* ignore */ }
      const f = G.bsFleet();
      try { localStorage.setItem(key, JSON.stringify(f)); } catch (e) { /* ignore */ }
      return f;
    }

    async function pushMove(m) {
      const c = S.cur;
      if (!c) return;
      if (!c.net) { c.moves = [...c.moves, m]; c.sel = null; renderDuel(); autoStep(); return; }
      const ref = gameRef(c.id);
      const expect = c.moves.length;
      try {
        await db().runTransaction(async (t) => {
          const d = await t.get(ref);
          const g = d.data();
          if (!d.exists || g.status !== 'play' || (g.moves || []).length !== expect) throw new Error('stale');
          const moves = [...g.moves, m];
          const st = duelState(g.kind, moves, c.Chess);
          const upd = { moves, updatedAt: Date.now() };
          if (st.winner) { upd.status = 'done'; upd.winner = st.winner === 3 ? 'draw' : st.winner === 1 ? 'a' : 'b'; }
          t.update(ref, upd);
        });
      } catch (e) { /* соперник успел раньше — придёт новое состояние */ }
      c.sel = null;
    }
    async function resign() {
      const c = S.cur;
      if (!c) return;
      if (!c.net) { c.resigned = true; renderDuel(); return; }
      if (!c.me || !c.doc || c.doc.status !== 'play') return;
      try { await gameRef(c.id).update({ status: 'done', winner: c.me === 1 ? 'b' : 'a', updatedAt: Date.now() }); } catch (e) { toast('Не получилось. Попробуйте ещё раз.'); }
    }

    /** Ход ИИ, ответ «мимо/ранил» в морском бое, пропуск хода в реверси — без нажатий */
    let stepping = false;
    function autoStep() {
      const c = S.cur;
      if (!c || stepping || !c.kind) return;
      if (c.net && (!c.doc || c.doc.status !== 'play' || !c.me)) return;
      const st = duelState(c.kind, c.moves, c.Chess);
      if (st.winner || c.resigned) return;
      const actor = actorOf(st);
      const mine = actor === c.me;
      // морской бой: в меня выстрелили — отвечает мой браузер
      if (c.kind === 'battleship' && st.pending !== null) {
        const defender = 3 - st.turn;
        if (defender === c.me) {
          const hitsOnMe = [...st.shots[st.turn]].filter(([, r]) => r !== 'm').map(([i]) => i);
          return later(() => pushMove('r' + G.bsAnswer(c.fleet, hitsOnMe, st.pending)), 250);
        }
        if (!c.net) { // ответ ИИ
          const hitsOnAi = [...st.shots[1]].filter(([, r]) => r !== 'm').map(([i]) => i);
          return later(() => pushMove('r' + G.bsAnswer(c.aiFleet, hitsOnAi, st.pending)), 250);
        }
        return;
      }
      if (mine || c.net) return;
      // ход ИИ
      later(async () => {
        const rand = Math.random;
        let m = '';
        if (c.kind === 'checkers') m = G.ckBest(st.board, 2, c.level, rand);
        else if (c.kind === 'battleship') m = 'x' + G.bsBest(st.shots[2], c.level, rand);
        else if (c.kind === 'chess') {
          const sf = stockfish();
          m = sf ? await sf.best(st.chess.fen(), c.level) : '';
          if (!m || m === '(none)') m = simpleChess(st.chess, c.level);
        }
        if (S.cur === c && m) pushMove(m);
      }, c.kind === 'chess' ? 100 : 450);
    }
    function later(fn, ms) {
      stepping = true;
      setTimeout(async () => { try { await fn(); } finally { stepping = false; autoStep(); } }, ms);
    }

    // ---------- партия: картинка ----------
    function renderDuel() {
      const c = S.cur;
      if (!c || !c.kind || !S.open && S.mode !== 'duel') return;
      const st = duelState(c.kind, c.moves, c.Chess);
      const g = c.doc;
      const names = c.net && g
        ? { 1: g.aName || nameOf(g.a), 2: g.b ? (g.bName || nameOf(g.b)) : 'ждём соперника' }
        : { 1: 'Вы', 2: `ИИ · ${G.LEVELS[c.level]}` };
      const waiting = c.net && g && g.status === 'open';
      const done = c.net ? g && g.status === 'done' : (st.winner || c.resigned);
      let winner = st.winner;
      if (c.net && g && g.status === 'done') winner = g.winner === 'a' ? 1 : g.winner === 'b' ? 2 : 3;
      if (c.resigned) winner = 2;
      const actor = actorOf(st);
      const myTurn = !done && !waiting && c.me && actor === c.me;
      let line;
      if (waiting) line = g.invite ? `Ждём ${nameOf(g.invite)}: приглашение отправлено.` : 'Ждём соперника. Коллега может сесть напротив.';
      else if (done) line = winner === 3 ? 'Ничья.' : !c.me ? `Победа: ${names[winner]}.` : winner === c.me ? 'Вы победили!' : c.resigned ? 'Вы сдались.' : 'Вы проиграли.';
      else if (!c.me) line = `Ходит: ${names[actor]}`;
      else line = myTurn ? (c.kind === 'battleship' ? 'Ваш выстрел: выберите клетку на поле соперника.' : 'Ваш ход.') : (c.net ? `Ходит ${names[actor]}…` : 'ИИ думает…');
      if (!done && c.kind === 'chess' && st.chess && st.chess.inCheck()) line += ' Шах!';

      let board = '', hint = '';
      if (c.kind === 'checkers') { board = drawCk(st, myTurn, c); hint = `${(c.me || 1) === 1 ? 'Вы белыми' : 'Вы чёрными'} · бить обязательно`; }
      else if (c.kind === 'chess') { board = drawChess(st, myTurn, c); hint = `${(c.me || 1) === 1 ? 'Вы белыми' : 'Вы чёрными'} · ход ${Math.floor(c.moves.length / 2) + 1}`; }
      else if (c.kind === 'battleship') {
        board = drawBs(st, myTurn, c);
        const me = c.me || 1, opp = 3 - me;
        hint = `Потоплено: у соперника ${st.sunk[me]} из 10, ваших ${st.sunk[opp]} из 10`;
      }

      if (c.net && g && g.b && c.me) {
        const other = c.me === 1 ? g.b : g.a;
        const sc = S.scoreCache.get(other);
        if (sc) hint += ` · общий счёт ${sc.me} : ${sc.other}${sc.draw ? `, ничьих ${sc.draw}` : ''}`;
      }
      const vs = `${escText(names[1])} — ${escText(names[2])}`;
      const foot = [
        done ? btn('Ещё партию', c.net ? 'menu' : 'again', '', 'is-main', 'rotate-ccw') : '',
        done ? btn('Все игры', 'menu') : '',
        !done && !waiting && c.me ? btn('Сдаться', 'resign', '', 'is-quiet', 'flag') : '',
        waiting ? btn('Не ждать', 'cancel-wait') : '',
        !c.me && c.net ? '<span class="text-xs text-gray-500">Вы смотрите партию</span>' : '',
      ].join('');
      const top = `<div class="gm-top"><p class="city-game-line${done && winner === c.me ? ' is-win' : ''}" aria-live="polite">${escText(line)}</p><p class="gm-hint">${escText(hint)}</p></div>`;
      frame(title(c.kind), vs, `${top}<div class="city-game-board">${board}</div>`, foot, true, c.kind === 'battleship' ? 'wide' : 'board');
    }

    /** Буквы и цифры по краю доски: r, col — экранные ряд и столбец, label — что подписать */
    const coords = (rr, cc, n, file, rank) => `${rr === n - 1 ? `<span class="gm-co f">${file}</span>` : ''}${cc === 0 ? `<span class="gm-co r">${rank}</span>` : ''}`;

    function drawCk(st, my, c) {
      const me = c.me || 1;
      const moves = my ? st.moves : [];
      const from = new Set(moves.map((m) => m.path[0]));
      const to = c.sel != null ? new Map(moves.filter((m) => m.path[0] === c.sel).map((m) => [m.path[m.path.length - 1], G.ckKey(m)])) : new Map();
      const last = new Set(G.lastMove('checkers', c.moves));
      let h = '';
      for (let rr = 0; rr < 8; rr++) for (let cc = 0; cc < 8; cc++) {
        const r = me === 1 ? rr : 7 - rr, col = me === 1 ? cc : 7 - cc;
        const i = r * 8 + col;
        const dark = (r + col) % 2 === 1;
        const v = st.board[i];
        const piece = v ? `<span class="gm-disc ${G.side(v) === 1 ? 'p2' : 'p1'}${G.isKing(v) ? ' king' : ''}"></span>` : '';
        const can = from.has(i) || to.has(i);
        const cls = ['gm-sq', dark ? 'dark' : 'light', c.sel === i ? 'sel' : '', to.has(i) ? 'target' : '', from.has(i) && c.sel !== i ? 'can' : '', last.has(i) ? 'last' : ''].filter(Boolean).join(' ');
        h += `<button type="button" class="${cls}" data-ck="${i}" ${can ? '' : 'disabled'} aria-label="${FILES[col]}${8 - r}">${piece}${to.has(i) ? '<span class="gm-dot"></span>' : ''}${coords(rr, cc, 8, FILES[col], 8 - r)}</button>`;
      }
      return `<div class="gm-grid8 gm-ck">${h}</div>`;
    }
    function drawChess(st, my, c) {
      const me = c.me || 1;
      const ch = st.chess;
      const b = ch.board();
      const targets = new Map();
      if (my && c.sel) for (const m of ch.moves({ square: c.sel, verbose: true })) targets.set(m.to, !!m.captured);
      const last = new Set(G.lastMove('chess', c.moves));
      const myColor = me === 1 ? 'w' : 'b';
      const check = ch.inCheck() ? ch.turn() : '';
      let h = '';
      for (let rr = 0; rr < 8; rr++) for (let cc = 0; cc < 8; cc++) {
        const r = me === 1 ? rr : 7 - rr, col = me === 1 ? cc : 7 - cc;
        const sq = FILES[col] + (8 - r);
        const p = b[r][col];
        const dark = (r + col) % 2 === 1;
        const can = my && ((p && p.color === myColor) || targets.has(sq));
        const cls = ['gm-sq', dark ? 'dark' : 'light', c.sel === sq ? 'sel' : '', last.has(sq) ? 'last' : '', targets.get(sq) ? 'cap' : '', p && p.type === 'k' && p.color === check ? 'check' : ''].filter(Boolean).join(' ');
        h += `<button type="button" class="${cls}" data-ch="${sq}" ${can ? '' : 'disabled'} aria-label="${sq}"><span class="gm-piece ${p ? p.color : ''}">${p ? PIECES[p.color + p.type] : ''}</span>${targets.has(sq) && !p ? '<span class="gm-dot"></span>' : ''}${coords(rr, cc, 8, FILES[col], 8 - r)}</button>`;
      }
      return `<div class="gm-grid8 gm-chess">${h}</div>`;
    }
    const BS_COLS = 'АБВГДЕЖЗИК';
    function drawBs(st, my, c) {
      const me = c.me || 1, opp = 3 - me;
      const last = G.lastMove('battleship', c.moves);
      const grid = (fleet, shots, clickable, label, lastShot) => {
        const ship = new Set((fleet || []).flat());
        const dead = G.bsDeadCells(shots);
        let h = '<span class="gm-bs-l"></span>';
        for (let col = 0; col < 10; col++) h += `<span class="gm-bs-l">${BS_COLS[col]}</span>`;
        for (let row = 0; row < 10; row++) {
          h += `<span class="gm-bs-l">${row + 1}</span>`;
          for (let col = 0; col < 10; col++) {
            const i = row * 10 + col;
            const r = shots.get(i);
            const cls = ['gm-bs', r === 'm' ? 'miss' : r === 'h' ? 'hit' : r === 's' ? 'sunk' : dead.has(i) ? 'near' : '', ship.has(i) ? 'ship' : '', lastShot === i ? 'last' : ''].filter(Boolean).join(' ');
            const ok = clickable && !r && !dead.has(i) && st.pending === null;
            h += `<button type="button" class="${cls}" ${clickable ? `data-bs="${i}"` : ''} ${ok ? '' : 'disabled'} aria-label="${BS_COLS[col]}${row + 1}"></button>`;
          }
        }
        return `<div class="gm-bs-side${clickable && my ? ' is-active' : ''}"><p class="gm-bs-title">${label}</p><div class="gm-grid11">${h}</div></div>`;
      };
      const mineShown = c.me ? c.fleet : null;
      return `<div class="gm-bs-wrap">${grid(mineShown, st.shots[opp], false, c.me ? 'Ваш флот' : 'Флот первого игрока', last[opp])}${grid(null, st.shots[me], my, c.me ? 'Поле соперника' : 'Флот второго игрока', last[me])}</div>`;
    }

    // ---------- судоку ----------
    async function startPuzzle(kind, level, daily = true) {
      const seed = daily ? G.dailySeed(kind, level) : `${Date.now()}:${Math.random()}`;
      const p = { kind, level, daily, start: Date.now(), done: 0, sel: -1, pen: false, data: G.sudoku(seed, level) };
      p.cells = p.data.puzzle.slice();
      p.notes = new Array(81).fill(0);
      S.puz = p; S.cur = null; S.mode = 'puzzle';
      await loadRecords();
      renderPuzzle();
      show();
    }
    function pickPuzzle(kind) {
      S.mode = 'pick';
      const rows = G.DIFF.map((n, i) => `<div class="gm-diff-row"><span class="gm-diff">${escText(n)}</span>${btn('Задача дня', 'pz', `data-kind="${kind}" data-level="${i}" data-daily="1"`, i === 1 ? 'is-main' : '')}${btn('Случайная', 'pz', `data-kind="${kind}" data-level="${i}" data-daily="0"`)}<span class="gm-rec text-xs text-gray-500" data-rec="${i}"></span></div>`).join('');
      const help = 'Цифры 1–9 без повторов в строке, столбце и квадрате 3 × 3. Режим «Заметки» ставит маленькие цифры-кандидаты, они сами убираются, когда цифра встаёт рядом.';
      frame(G.PUZZLES[kind].name, 'Задача дня одна у всей команды', `<p class="text-sm text-gray-600 dark:text-gray-300 mb-4">${escText(help)}</p><div class="space-y-2">${rows}</div>`, '', true);
      loadRecords().then(() => {
        if (S.mode !== 'pick' || S.cur || S.puz) return;
        ensure().querySelectorAll('[data-rec]').forEach((s) => { const r = S.records && S.records[`${kind}:${s.dataset.rec}`]; s.textContent = r ? `рекорд ${G.timeText(r.ms)}` : ''; });
      });
    }
    const puzLine = (p) => {
      const rec = S.records && S.records[`${p.kind}:${p.level}`];
      if (p.done) return `Решено за ${G.timeText(p.done - p.start)}${p.best ? ' — новый рекорд!' : ''}`;
      return `Время ${G.timeText(Date.now() - p.start)}${rec ? ` · рекорд ${G.timeText(rec.ms)}` : ''}`;
    };
    function renderPuzzle() {
      const p = S.puz;
      if (!p) return;
      const foot = p.done
        ? btn('Ещё задачу', 'puzzle', `data-kind="${p.kind}"`, 'is-main') + btn('Все игры', 'menu')
        : btn(p.pen ? 'Заметки: вкл' : 'Заметки', 'pen', `aria-pressed="${p.pen}"`, p.pen ? 'is-on' : '', 'pencil');
      const top = `<div class="gm-top"><p class="city-game-line${p.done ? ' is-win' : ''}" data-timer aria-live="off">${escText(puzLine(p))}</p><p class="gm-hint">${p.done ? 'Отличная работа' : 'Выберите клетку, потом цифру. Клавиатура: цифры, стрелки, N — заметки'}</p></div>`;
      frame(G.PUZZLES[p.kind].name, `${G.DIFF[p.level]} · ${p.daily ? 'задача дня' : 'случайная'}`, `${top}<div class="city-game-board">${drawSd(p)}</div>`, foot, true, 'board');
    }
    function drawSd(p) {
      const bad = G.sdConflicts(p.cells);
      const sel = p.sel;
      const peers = new Set(sel >= 0 ? G.sdPeers(sel) : []);
      const selV = sel >= 0 ? p.cells[sel] : 0;
      let boxes = '';
      for (let b = 0; b < 9; b++) {
        let h = '';
        for (let k = 0; k < 9; k++) {
          const r = Math.floor(b / 3) * 3 + Math.floor(k / 3), col = (b % 3) * 3 + (k % 3);
          const i = r * 9 + col, v = p.cells[i];
          const fixed = p.data.puzzle[i] !== 0;
          const cls = ['gm-sd', fixed ? 'fixed' : '', sel === i ? 'sel' : '', peers.has(i) ? 'peer' : '', selV && v === selV && sel !== i ? 'same' : '', bad.has(i) ? 'bad' : ''].filter(Boolean).join(' ');
          const notes = !v && p.notes[i] ? `<span class="gm-notes">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<span>${p.notes[i] & (1 << n) ? n : ''}</span>`).join('')}</span>` : '';
          h += `<button type="button" class="${cls}" data-sd="${i}" ${p.done ? 'disabled' : ''} aria-label="Строка ${r + 1}, столбец ${col + 1}${v ? `, ${v}` : ''}">${v || ''}${notes}</button>`;
        }
        boxes += `<div class="gm-box">${h}</div>`;
      }
      const left = G.sdLeft(p.cells);
      const pad = p.done ? '' : `<div class="gm-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="gm-key" data-num="${n}" ${left[n] <= 0 && !p.pen ? 'disabled' : ''} aria-label="${n}, осталось ${Math.max(0, left[n])}">${n}<small>${Math.max(0, left[n]) || ''}</small></button>`).join('')}<button type="button" class="gm-key" data-num="0" aria-label="Стереть"><i data-lucide="eraser" class="w-4 h-4"></i></button></div>`;
      return `<div class="gm-sdwrap${p.done ? ' is-done' : ''}"><div class="gm-sd9">${boxes}</div>${pad}</div>`;
    }
    async function solved() {
      const p = S.puz;
      p.done = Date.now();
      p.sel = -1;
      const ms = p.done - p.start;
      const r = G.record(S.records || {}, p.kind, p.level, ms);
      p.best = r.best;
      if (r.best) { S.records = r.records; saveRecords(); }
      toast(`${G.PUZZLES[p.kind].name}: решено за ${G.timeText(ms)}${r.best ? ', это ваш рекорд' : ''}.`);
    }
    async function loadRecords() {
      if (S.records) return;
      S.records = {};
      if (!db() || !o.uid) { try { S.records = JSON.parse(localStorage.getItem('blocko_game_records') || '{}') || {}; } catch (e) { /* ignore */ } return; }
      try {
        const d = await db().collection('users').doc(o.uid).collection('office').doc('games').get();
        if (d.exists && d.data().records) S.records = d.data().records;
      } catch (e) { /* нет доступа */ }
    }
    function saveRecords() {
      if (!db() || !o.uid) { try { localStorage.setItem('blocko_game_records', JSON.stringify(S.records)); } catch (e) { /* ignore */ } return; }
      db().collection('users').doc(o.uid).collection('office').doc('games').set({ records: S.records, updatedAt: Date.now() }).catch(() => {});
    }
    async function loadScore(other) {
      if (!S.scoreCache.has(other)) S.scoreCache.set(other, { me: 0, other: 0, draw: 0 });
      try {
        const snap = await gamesCol().where('players', 'array-contains', o.uid).limit(300).get();
        const list = snap.docs.map((d) => d.data());
        S.scoreCache.set(other, G.score(list, o.uid, other));
        if (S.cur && S.cur.net) renderDuel();
      } catch (e) { /* ignore */ }
    }
    function tick() {
      const p = S.puz;
      if (!p || p.done || !S.open) return;
      const t = ensure().querySelector('[data-timer]');
      if (t) t.textContent = puzLine(p);
    }

    // ---------- нажатия ----------
    function onClick(e) {
      const t = e.target.closest('button');
      if (!t || t.disabled) return;
      const d = t.dataset;
      const c = S.cur, p = S.puz;
      if (d.act === 'stand') { close(); if (o.standUp) o.standUp(); return; }
      if (d.act === 'menu') { menu(); return; }
      if (d.act === 'pick') { pickDuel(d.kind); return; }
      if (d.act === 'puzzle') { pickPuzzle(d.kind); return; }
      if (d.act === 'ai') { startAi(d.kind, Number(d.level)); return; }
      if (d.act === 'wait') { createOpen(d.kind, S.table, ''); return; }
      if (d.act === 'pz') { startPuzzle(d.kind, Number(d.level), d.daily === '1'); return; }
      if (d.act === 'again' && c) { startAi(c.kind, c.level); return; }
      if (d.act === 'resign') { resign(); return; }
      if (d.act === 'cancel-wait' && c) { gameRef(c.id).delete().catch(() => {}); menu(); return; }
      if (d.act === 'toggle-off') { if (o.setGamesOff) o.setGamesOff(!(o.gamesOff && o.gamesOff())).then(() => menu()).catch(() => toast('Не получилось переключить.')); return; }
      if (d.act === 'pen' && p) { p.pen = !p.pen; renderPuzzle(); return; }
      if (d.bs != null && c) { pushMove('x' + d.bs); return; }
      if (d.ck != null && c) {
        const i = Number(d.ck);
        const st = duelState(c.kind, c.moves, c.Chess);
        const m = c.sel != null ? st.moves.find((x) => x.path[0] === c.sel && x.path[x.path.length - 1] === i) : null;
        if (m) { pushMove(G.ckKey(m)); return; }
        c.sel = st.moves.some((x) => x.path[0] === i) ? i : null;
        renderDuel();
        return;
      }
      if (d.ch != null && c) {
        const st = duelState(c.kind, c.moves, c.Chess);
        const sq = d.ch;
        if (c.sel) {
          const mv = st.chess.moves({ square: c.sel, verbose: true }).find((x) => x.to === sq);
          if (mv) { pushMove(mv.from + mv.to + (mv.promotion ? 'q' : '')); return; }
        }
        const pc = st.chess.get(sq);
        c.sel = pc && pc.color === (c.me === 2 ? 'b' : 'w') ? sq : null;
        renderDuel();
        return;
      }
      if (d.sd != null && p) { p.sel = Number(d.sd); renderPuzzle(); return; }
      if (d.num != null && p) { if (p.sel < 0) { toast('Сначала выберите клетку.'); return; } sdPut(Number(d.num)); }
    }
    /** Цифра в выбранную клетку (0 — стереть). В режиме заметок цифра ставится маленькой карандашной пометкой */
    function sdPut(n) {
      const p = S.puz;
      if (!p || p.done || p.sel < 0 || p.data.puzzle[p.sel]) return;
      if (p.pen && n && !p.cells[p.sel]) p.notes = G.sdNote(p.notes, p.sel, n);
      else if (!n && !p.cells[p.sel]) p.notes = G.sdPlace(p.cells, p.notes, p.sel, 0).notes;
      else {
        const r = G.sdPlace(p.cells, p.notes, p.sel, p.cells[p.sel] === n ? 0 : n);
        p.cells = r.cells; p.notes = r.notes;
      }
      if (G.sdSolved(p.cells, p.data.solution)) solved();
      renderPuzzle();
    }
    /** Клавиатура, пока окно открыто: цифры в судоку, Esc — встать */
    function key(e) {
      if (!S.open) return false;
      if (e.code === 'Escape') { close(); if (o.standUp) o.standUp(); return true; }
      const p = S.puz;
      if (p && p.kind === 'sudoku' && !p.done) {
        if (e.code === 'KeyN') { p.pen = !p.pen; renderPuzzle(); return true; }
        if (/^Digit[1-9]$|^Numpad[1-9]$/.test(e.code)) { sdPut(Number(e.code.slice(-1))); return true; }
        if (e.code === 'Backspace' || e.code === 'Delete' || e.code === 'Digit0') { sdPut(0); return true; }
        const mv = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 }[e.code];
        if (mv) { p.sel = Math.max(0, Math.min(80, (p.sel < 0 ? 0 : p.sel) + mv)); renderPuzzle(); return true; }
      }
      return true; // остальные клавиши не двигают героя, пока играете
    }

    /** Позвать коллегу: партия ждёт его за свободным столиком */
    function invite(otherUid, kind, table) {
      if (!db()) { toast('В демо коллег нет.'); return; }
      createOpen(kind, table, otherUid);
    }
    function inviteMenu(otherUid, table) {
      S.table = table;
      const tiles = Object.entries(G.DUELS).map(([k, d]) => `<button type="button" class="city-game-tile" data-inv="${k}"><span class="city-game-ico"><i data-lucide="${d.icon}" class="w-5 h-5"></i></span><span>${escText(d.name)}</span></button>`).join('');
      frame(`Позвать ${nameOf(otherUid)}`, `Столик ${table + 1}: вы сядете, коллега получит приглашение`, `<div class="city-game-tiles">${tiles}</div>`, '', false);
      ensure().querySelectorAll('[data-inv]').forEach((b) => b.addEventListener('click', () => invite(otherUid, b.dataset.inv, table)));
      show();
    }

    return {
      listen, stopListen, tableInfo, openTable, close, key, inviteMenu, menu,
      isOpen: () => S.open,
      playingKind: () => (S.cur ? S.cur.kind : S.puz ? S.puz.kind : null),
      _state: S,
    };
  }

  return { create, simpleChess };
});
