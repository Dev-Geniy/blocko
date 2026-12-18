// =====================================================================
// Blocko Office — окно игр чилл-зоны (этап 7). Открывается, когда сел на пуф у игрового столика,
// закрывается, когда встал. Офис виден за окном, размытый.
//
// Вдвоём (с ИИ четырёх уровней, до «Эксперта», или с коллегой): шахматы, шашки, морской бой.
// В одиночку: судоку — задача дня одна у всех, четыре сложности, личные рекорды.
// Раскладка: доска слева во всю высоту окна, справа узкая колонка с ходом, счётом и кнопками.
// Всё помещается на экран без прокрутки.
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
  const SF_LEVEL = [{ skill: 0, ms: 150 }, { skill: 6, ms: 400 }, { skill: 13, ms: 900 }, { skill: 20, ms: 2500 }];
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
          <button type="button" class="gm-btn" data-act="stand" title="Esc"><i data-lucide="log-out" class="w-4 h-4"></i><span>Встать</span></button>
        </div>
        <div class="city-game-body"></div>
        <div class="city-game-foot"></div>
      </div>`;
      el.addEventListener('click', onClick);
      el.addEventListener('contextmenu', (e) => { const c = e.target.closest('[data-ng]'); if (c) { e.preventDefault(); ngMark(Number(c.dataset.ng), 2); } });
      doc.body.appendChild(el);
      return el;
    }
    const $q = (s) => ensure().querySelector(s);
    function frame(title, sub, body, foot, back) {
      ensure();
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
      if (o.onCast) o.onCast(null);
      if (o.onPlaying) o.onPlaying(false);
    }

    // кнопки окна игр — небольшие и ровные; is-main → синяя
    const btn = (label, act, extra = '', cls = '') => `<button type="button" class="gm-btn ${cls === 'is-main' ? 'main' : cls}" data-act="${act}" ${extra}><span>${escText(label)}</span></button>`;
    /** Игра: доска слева, колонка справа (статус, подсказка, кнопки) */
    const playLayout = (kind, board, side) => `<div class="gm-play gm-k-${kind}"><div class="gm-stage">${board}</div><aside class="gm-side">${side}</aside></div>`;
    // последний выбранный уровень помним, чтобы не выбирать каждый раз
    const LV_KEY = 'blocko_game_level';
    const lastLevel = (kind) => { try { const v = Number(JSON.parse(localStorage.getItem(LV_KEY) || '{}')[kind]); return v >= 0 && v <= 3 ? v : 1; } catch (e) { return 1; } };
    const saveLevel = (kind, lv) => { try { const o2 = JSON.parse(localStorage.getItem(LV_KEY) || '{}'); o2[kind] = lv; localStorage.setItem(LV_KEY, JSON.stringify(o2)); } catch (e) { /* ignore */ } };
    const seg = (kind, names, cur) => `<div class="gm-seg" role="radiogroup" aria-label="Уровень">${names.map((n, i) => `<button type="button" role="radio" aria-checked="${i === cur}" class="${i === cur ? 'on' : ''}" data-act="lv" data-kind="${kind}" data-level="${i}">${escText(n)}</button>`).join('')}</div>`;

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
        return { kind: 'join', id: at.id, side: 1, a: g.a, aName: g.aName || nameOf(g.a), gkind: g.kind, text: `${g.aName || nameOf(g.a)} ждёт соперника: ${title(g.kind)}. Сыграйте вдвоём или с ИИ.` };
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
        <div class="flex gap-2 mt-2"><button type="button" class="city-act is-main" data-yes><span>Сыграть</span></button><button type="button" class="city-act" data-no><span>Не сейчас</span></button></div>`;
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
      if (S.cur && o.onCast) o.onCast(null);
      S.cur = null; S.puz = null; S.mode = 'menu';
      const off = o.gamesOff && o.gamesOff();
      const boss = o.isBoss && o.isBoss();
      const card = (k, d, act, tag) => `<button type="button" class="gm-card" data-act="${act}" data-kind="${k}"><span class="gm-card-shot"><img src="assets/games/${k}.webp" alt="" loading="lazy" decoding="async" /></span><span class="gm-card-ico"><i data-lucide="${d.icon}" class="w-5 h-5"></i></span><span class="gm-card-name">${escText(d.name)}</span><span class="gm-card-note">${escText(d.note || '')}</span><span class="gm-card-tag">${escText(tag)}</span></button>`;
      const cards = [
        ...Object.entries(G.DUELS).map(([k, d]) => card(k, d, 'pick', 'вдвоём · с ИИ или коллегой')),
        ...Object.entries(G.PUZZLES).map(([k, d]) => card(k, d, 'puzzle', 'в одиночку · задача дня')),
      ].join('');
      const body = off && !boss
        ? '<p class="text-sm text-gray-600 dark:text-gray-300">Руководитель выключил игры в этом офисе. Посидеть в чилл-зоне можно, а сыграть — когда он снова их включит.</p>'
        : `<div class="gm-cards">${cards}</div>`;
      const foot = boss && !o.demo ? btn(off ? 'Включить игры в офисе' : 'Выключить игры в офисе', 'toggle-off') : '';
      frame(`Игровой столик ${S.table + 1}`, off && boss ? 'Игры выключены для команды. Вы как руководитель можете играть и включить их.' : 'Пока вы здесь, у вас статус «В чилл-зоне», это перерыв в учёте времени.', body, foot, false);
      show();
    }
    const LV_NOTE = {
      chess: ['Ходит почти наугад, зевает фигуры', 'Знает основы, иногда ошибается', 'Играет как сильный любитель', 'Stockfish на полной силе: думает до 2,5 секунды'],
      checkers: ['Часто ходит наугад', 'Считает на 4 хода вперёд', 'Считает на 6 ходов', 'Считает до 10 ходов вперёд'],
      battleship: ['Стреляет наугад', 'Добивает раненые корабли', 'Ищет, где поместятся корабли', 'Считает вероятность каждой клетки'],
    };
    function pickDuel(kind, level) {
      S.pickKind = null;
      S.mode = 'pick';
      const cur = level == null ? lastLevel(kind) : level;
      const net = o.demo || !db() ? '<p class="gm-hint">В демо коллег нет. В своём проекте можно ждать коллегу за столиком или позвать его.</p>'
        : `<p class="gm-hint">С коллегой: сядьте и ждите, коллега сядет напротив. Или подойдите к нему и нажмите «Позвать играть».</p>`;
      const body = `<div class="gm-setup">
          <p class="city-game-h">Уровень ИИ</p>${seg(kind, G.LEVELS, cur)}
          <p class="gm-hint">${escText((LV_NOTE[kind] || [])[cur] || '')}</p>
          <div class="gm-row">${btn('Играть с ИИ', 'ai', `data-kind="${kind}" data-level="${cur}"`, 'is-main')}${o.demo || !db() ? '' : btn('Ждать коллегу', 'wait', `data-kind="${kind}"`)}</div>
          ${net}
        </div>`;
      frame(title(kind), (G.DUELS[kind] || {}).note || '', body, '', true);
    }

    // ---------- партия: общее ----------
    /** Состояние партии по ходам: кто ходит (1 или 2), кто победил (0 — идёт, 3 — ничья) */
    function duelState(kind, moves, Chess) {
      if (kind === 'connect4') { const s = G.c4Replay(moves); return { ...s, turn: s.turn, winner: s.winner }; }
      if (kind === 'reversi') return G.rvReplay(moves);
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
      if (mine) { if (c.kind === 'reversi' && st.mustPass) later(() => pushMove('pass'), 900); return; }
      if (c.net) return;
      // ход ИИ
      later(async () => {
        const rand = Math.random;
        let m = '';
        if (c.kind === 'connect4') m = String(G.c4Best(st.board, 2, c.level, rand));
        else if (c.kind === 'reversi') m = String(G.rvBest(st.board, 2, c.level, rand));
        else if (c.kind === 'checkers') m = G.ckBest(st.board, 2, c.level, rand);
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
      else if (done) line = winner === 3 ? 'Ничья.' : !c.me ? `Победа: ${names[winner]}.` : winner === c.me ? 'Вы победили!' : 'Вы проиграли.';
      else if (!c.me) line = `Ходит: ${names[actor]}`;
      else line = myTurn ? (c.kind === 'battleship' ? 'Ваш выстрел: выберите клетку справа.' : 'Ваш ход.') : (c.net ? `Ходит ${names[actor]}…` : 'ИИ думает…');
      if (!done && c.kind === 'chess' && st.chess && st.chess.inCheck()) line += ' Шах!';
      if (myTurn && c.kind === 'reversi' && st.mustPass) line = 'Ходов нет, ход переходит сопернику.';

      let board = '';
      if (c.kind === 'connect4') board = drawC4(st, myTurn);
      else if (c.kind === 'reversi') board = drawRv(st, myTurn, c.me || 1);
      else if (c.kind === 'checkers') board = drawCk(st, myTurn, c);
      else if (c.kind === 'chess') board = drawChess(st, myTurn, c);
      else if (c.kind === 'battleship') board = drawBs(st, myTurn, c);

      let score = '';
      if (c.net && g && g.b && c.me) {
        const other = c.me === 1 ? g.b : g.a;
        const sc = S.scoreCache.get(other);
        if (sc) score = `<p class="gm-hint">Общий счёт: вы ${sc.me} : ${sc.other} ${escText(names[c.me === 1 ? 2 : 1])}${sc.draw ? `, ничьих ${sc.draw}` : ''}</p>`;
      }
      const vs = `${names[1]} — ${names[2]}`;
      const tone = done ? (winner === 3 || !c.me ? '' : winner === c.me ? ' win' : ' lose') : myTurn ? ' turn' : '';
      const btns = [
        done ? btn('Ещё партию', c.net ? 'menu' : 'again', '', 'is-main') : '',
        done && !c.net ? btn('Другой уровень', 'pick-again') : '',
        !done && !waiting && c.me ? btn('Сдаться', 'resign') : '',
        waiting ? btn('Не ждать', 'cancel-wait') : '',
      ].join('');
      const side = `<p class="gm-status${tone}" aria-live="polite">${escText(line)}</p>${score}${duelInfo(c, st)}<div class="gm-col">${btns}</div>${!c.me && c.net ? '<p class="gm-hint">Вы смотрите партию</p>' : ''}`;
      frame(title(c.kind), vs, playLayout(c.kind, board, side), '', true);
      if (o.onCast && (!c.net || c.me)) o.onCast(castOf(c, st, { 1: c.net ? names[1] : (o.myName() || 'Коллега'), 2: names[2] }, waiting ? 0 : actor, done ? winner || 3 : 0, waiting));
    }
    /**
     * Партия для экрана чилл-зоны: только то, что видно зрителю (корабли не показываются), без ходов и истории.
     * board — строка: шахматы — 64 знака (заглавные — белые, «.» — пусто), шашки — 64 цифры,
     * морской бой — 200 знаков: выстрелы первого игрока, потом второго («.», m — мимо, h — ранил, s — потопил).
     */
    function castOf(c, st, names, turn, winner, waiting) {
      let board = '';
      if (c.kind === 'chess' && st.chess) board = st.chess.board().map((row) => row.map((p) => (p ? (p.color === 'w' ? p.type.toUpperCase() : p.type) : '.')).join('')).join('');
      else if (c.kind === 'battleship') board = [1, 2].map((k) => Array.from({ length: 100 }, (_, i) => st.shots[k].get(i) || '.').join('')).join('');
      else if (Array.isArray(st.board)) board = st.board.join('');
      return { kind: c.kind, table: S.table, ai: !c.net, names, turn, winner, waiting: !!waiting, board };
    }
    /** Подсказка в колонке справа: кто каким цветом, счёт кораблей */
    function duelInfo(c, st) {
      const me = c.me || 1;
      if (c.kind === 'chess') return `<p class="gm-hint">${me === 1 ? 'Вы белыми.' : 'Вы чёрными.'} Нажмите фигуру, потом клетку. Пешка на краю доски становится ферзём.</p>`;
      if (c.kind === 'checkers') return `<p class="gm-hint">${me === 1 ? 'Вы белыми.' : 'Вы чёрными.'} Бить обязательно, назад бить можно, дамка ходит далеко.</p>`;
      if (c.kind === 'battleship') {
        const opp = 3 - me;
        return `<div class="gm-tally"><span><b>${st.sunk[me]}</b>/10<small>потоплено у соперника</small></span><span><b>${st.sunk[opp]}</b>/10<small>потеряно ваших</small></span></div><p class="gm-hint">Попали — стреляйте ещё. Клетки вокруг потопленного корабля отмечаются сами.</p>`;
      }
      if (c.kind === 'reversi') return `<p class="gm-hint">Чёрные ${st.count[1]} : белые ${st.count[2]}</p>`;
      return '';
    }

    function drawC4(st, my) {
      const cols = [];
      for (let col = 0; col < 7; col++) {
        let cells = '';
        for (let r = 0; r < 6; r++) {
          const i = r * 7 + col, v = st.board[i];
          cells += `<span class="gm-disc${v ? ` p${v}` : ''}${st.line && st.line.includes(i) ? ' win' : ''}"></span>`;
        }
        cols.push(`<button type="button" class="gm-c4-col" data-c4="${col}" ${my && !st.board[col] ? '' : 'disabled'} aria-label="Столбец ${col + 1}">${cells}</button>`);
      }
      return `<div class="gm-c4">${cols.join('')}</div>`;
    }
    function drawRv(st, my, me) {
      const legal = my ? new Set(G.rvMoves(st.board, me)) : new Set();
      let h = '';
      for (let i = 0; i < 64; i++) {
        const v = st.board[i];
        h += `<button type="button" class="gm-sq gm-rv" data-rv="${i}" ${legal.has(i) ? '' : 'disabled'} aria-label="${FILES[i % 8]}${8 - Math.floor(i / 8)}">${v ? `<span class="gm-disc p${v}"></span>` : legal.has(i) ? '<span class="gm-dot"></span>' : ''}</button>`;
      }
      return `<div class="gm-grid8 gm-rv-board">${h}</div>`;
    }
    function drawCk(st, my, c) {
      const me = c.me || 1;
      const moves = my ? st.moves : [];
      const from = new Set(moves.map((m) => m.path[0]));
      const to = c.sel != null ? new Map(moves.filter((m) => m.path[0] === c.sel).map((m) => [m.path[m.path.length - 1], G.ckKey(m)])) : new Map();
      const order = [...Array(64).keys()];
      if (me === 2) order.reverse();
      let h = '';
      for (const i of order) {
        const dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
        const v = st.board[i];
        const piece = v ? `<span class="gm-disc ${G.side(v) === 1 ? 'p2' : 'p1'}${G.isKing(v) ? ' king' : ''}"></span>` : '';
        const can = from.has(i) || to.has(i);
        h += `<button type="button" class="gm-sq ${dark ? 'dark' : 'light'}${c.sel === i ? ' sel' : ''}${to.has(i) ? ' target' : ''}" data-ck="${i}" ${can ? '' : 'disabled'}>${piece}${to.has(i) ? '<span class="gm-dot"></span>' : ''}</button>`;
      }
      return `<div class="gm-grid8">${h}</div>`;
    }
    function drawChess(st, my, c) {
      const me = c.me || 1;
      const ch = st.chess;
      const b = ch.board();
      const targets = new Set();
      if (my && c.sel) for (const m of ch.moves({ square: c.sel, verbose: true })) targets.add(m.to);
      const myColor = me === 1 ? 'w' : 'b';
      let h = '';
      for (let rr = 0; rr < 8; rr++) for (let cc = 0; cc < 8; cc++) {
        const r = me === 1 ? rr : 7 - rr, col = me === 1 ? cc : 7 - cc;
        const sq = FILES[col] + (8 - r);
        const p = b[r][col];
        const dark = (r + col) % 2 === 1;
        const can = my && ((p && p.color === myColor) || targets.has(sq));
        h += `<button type="button" class="gm-sq ${dark ? 'dark' : 'light'}${c.sel === sq ? ' sel' : ''}${targets.has(sq) ? ' target' : ''}" data-ch="${sq}" ${can ? '' : 'disabled'} aria-label="${sq}"><span class="gm-piece ${p ? p.color : ''}">${p ? PIECES[p.color + p.type] : ''}</span>${targets.has(sq) && !p ? '<span class="gm-dot"></span>' : ''}</button>`;
      }
      return `<div class="gm-grid8 gm-chess">${h}</div>`;
    }
    function drawBs(st, my, c) {
      const me = c.me || 1, opp = 3 - me;
      const grid = (fleet, shots, clickable, label) => {
        const ship = new Set((fleet || []).flat());
        const dead = G.bsDeadCells(shots);
        let h = '';
        for (let i = 0; i < 100; i++) {
          const r = shots.get(i);
          const cls = r === 'm' ? 'miss' : r === 'h' ? 'hit' : r === 's' ? 'sunk' : ship.has(i) ? 'ship' : dead.has(i) ? 'near' : '';
          const ok = clickable && !r && !dead.has(i) && st.pending === null;
          h += `<button type="button" class="gm-bs ${cls}" ${clickable ? `data-bs="${i}"` : ''} ${ok ? '' : 'disabled'} aria-label="${'АБВГДЕЖЗИК'[i % 10]}${Math.floor(i / 10) + 1}"></button>`;
        }
        return `<div class="gm-bs-field"><p class="gm-label">${label}</p><div class="gm-grid10">${h}</div></div>`;
      };
      const mineShown = c.me ? c.fleet : null;
      return `<div class="gm-bs-wrap">${grid(mineShown, st.shots[opp], false, c.me ? 'Ваш флот' : 'Флот первого игрока')}${grid(null, st.shots[me], my, c.me ? 'Поле соперника' : 'Флот второго игрока')}</div>`;
    }

    // ---------- головоломки ----------
    async function startPuzzle(kind, level, daily = true) {
      const seed = daily ? G.dailySeed(kind, level) : `${Date.now()}:${Math.random()}`;
      const p = { kind, level, daily, start: Date.now(), done: 0, sel: -1, mode: 1, moves: 0 };
      if (kind === 'sudoku') { p.data = G.sudoku(seed, level); p.cells = p.data.puzzle.slice(); }
      else if (kind === 'nonogram') { p.data = G.nonogram(seed, level); p.cells = new Array(p.data.w * p.data.h).fill(0); }
      else { p.data = G.fifteen(seed, level); p.cells = p.data.board.slice(); }
      S.puz = p; S.cur = null; S.mode = 'puzzle';
      await loadRecords();
      renderPuzzle();
      show();
    }
    function pickPuzzle(kind, level) {
      S.mode = 'pick';
      S.pickKind = kind;
      const cur = level == null ? lastLevel(kind) : level;
      const help = { sudoku: 'Цифры 1–9 без повторов в строке, столбце и квадрате 3×3. Эксперт — 23 подсказки, без угадывания не обойтись почти никогда.', nonogram: 'Числа у строк и столбцов — длины закрашенных отрезков по порядку.', fifteen: 'Расставьте плитки по порядку.' }[kind];
      const recs = G.DIFF.map((n, i) => { const r = S.records && S.records[`${kind}:${i}`]; return `<span class="${i === cur ? 'on' : ''}"><small>${escText(n)}</small><b>${r ? G.timeText(r.ms) : '—'}</b></span>`; }).join('');
      const body = `<div class="gm-setup">
          <p class="city-game-h">Сложность</p>${seg(kind, G.DIFF, cur)}
          <p class="gm-hint">${escText(help || '')}</p>
          <div class="gm-row">${btn('Задача дня', 'pz', `data-kind="${kind}" data-level="${cur}" data-daily="1"`, 'is-main')}${btn('Случайная', 'pz', `data-kind="${kind}" data-level="${cur}" data-daily="0"`)}</div>
          <p class="city-game-h">Ваши рекорды</p><div class="gm-recs">${recs}</div>
        </div>`;
      frame(G.PUZZLES[kind].name, 'Задача дня одна у всей команды', body, '', true);
      if (!S.records) loadRecords().then(() => { if (S.mode === 'pick' && !S.cur && !S.puz && S.pickKind === kind) pickPuzzle(kind, cur); });
    }
    function renderPuzzle() {
      const p = S.puz;
      if (!p) return;
      const t = (p.done || Date.now()) - p.start;
      const rec = S.records && S.records[`${p.kind}:${p.level}`];
      let board = '';
      if (p.kind === 'sudoku') board = drawSd(p);
      else if (p.kind === 'nonogram') board = drawNg(p);
      else board = drawFt(p);
      const line = p.done ? `Решено за ${G.timeText(t)}${p.best ? ' — новый рекорд!' : ''}` : `Время ${G.timeText(t)}${rec ? ` · рекорд ${G.timeText(rec.ms)}` : ''}${p.kind === 'fifteen' ? ` · ходов ${p.moves}` : ''}`;
      const pad = p.kind === 'sudoku' && !p.done ? `<div class="gm-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="gm-key" data-num="${n}">${n}</button>`).join('')}</div>${btn('Стереть', 'sd-erase', 'data-num="0"')}` : '';
      const btns = p.done ? btn('Ещё задачу', 'puzzle', `data-kind="${p.kind}"`, 'is-main') : (p.kind === 'nonogram' ? btn(p.mode === 2 ? 'Режим: крестик' : 'Режим: закрасить', 'ng-mode') : '');
      const tip = p.kind === 'sudoku' && !p.done ? '<p class="gm-hint">Выберите клетку и нажмите цифру. С клавиатуры: цифры, стрелки, Backspace.</p>' : '';
      const side = `<p class="gm-status${p.done ? ' win' : ''}" data-timer aria-live="off">${escText(line)}</p>${pad}${tip}<div class="gm-col">${btns}</div>`;
      frame(G.PUZZLES[p.kind].name, `${G.DIFF[p.level]} · ${p.daily ? 'задача дня' : 'случайная'}`, playLayout(p.kind, board, side), '', true);
    }
    function drawSd(p) {
      const bad = G.sdConflicts(p.cells);
      let h = '';
      for (let i = 0; i < 81; i++) {
        const fixed = p.data.puzzle[i] !== 0;
        const r = Math.floor(i / 9), col = i % 9;
        // подсветка: строка, столбец и квадрат выбранной клетки, такие же цифры — ярче
        const sr = Math.floor(p.sel / 9), sc = p.sel % 9;
        const peer = p.sel >= 0 && p.sel !== i && (r === sr || col === sc || (Math.floor(r / 3) === Math.floor(sr / 3) && Math.floor(col / 3) === Math.floor(sc / 3)));
        const same = p.sel >= 0 && p.sel !== i && p.cells[i] && p.cells[i] === p.cells[p.sel];
        const cls = ['gm-sd', fixed ? 'given' : '', p.sel === i ? 'sel' : same ? 'same' : peer ? 'peer' : '', bad.has(i) ? 'bad' : '', col % 3 === 2 && col < 8 ? 'br' : '', r % 3 === 2 && r < 8 ? 'bb' : ''].filter(Boolean).join(' ');
        h += `<button type="button" class="${cls}" data-sd="${i}" ${p.done ? 'disabled' : ''}>${p.cells[i] || ''}</button>`;
      }
      return `<div class="gm-grid9">${h}</div>`;
    }
    function drawNg(p) {
      const { w, h, clues } = p.data;
      const size = w <= 5 ? 'lg' : w <= 10 ? 'md' : 'sm';
      let out = `<div class="gm-ng ${size}" style="grid-template-columns: auto repeat(${w}, var(--ng))"><span></span>`;
      for (let col = 0; col < w; col++) out += `<span class="gm-ng-col">${clues.cols[col].length ? clues.cols[col].join('<br>') : '0'}</span>`;
      for (let r = 0; r < h; r++) {
        out += `<span class="gm-ng-row">${clues.rows[r].length ? clues.rows[r].join(' ') : '0'}</span>`;
        for (let col = 0; col < w; col++) {
          const i = r * w + col, v = p.cells[i];
          out += `<button type="button" class="gm-ng-cell${v === 1 ? ' on' : v === 2 ? ' x' : ''}${col % 5 === 4 && col < w - 1 ? ' br' : ''}${r % 5 === 4 && r < h - 1 ? ' bb' : ''}" data-ng="${i}" ${p.done ? 'disabled' : ''}></button>`;
        }
      }
      return `${out}</div>`;
    }
    function drawFt(p) {
      const n = p.data.n;
      return `<div class="gm-ft" style="grid-template-columns: repeat(${n}, 1fr)">${p.cells.map((v, i) => (v ? `<button type="button" class="gm-tile${v === i + 1 ? ' ok' : ''}" data-ft="${i}" ${p.done ? 'disabled' : ''}>${v}</button>` : '<span class="gm-tile empty"></span>')).join('')}</div>`;
    }
    function ngMark(i, kind) {
      const p = S.puz;
      if (!p || p.kind !== 'nonogram' || p.done) return;
      p.cells[i] = p.cells[i] === kind ? 0 : kind;
      if (G.ngSolved(p.cells, p.data.clues, p.data.w, p.data.h)) solved();
      renderPuzzle();
    }
    async function solved() {
      const p = S.puz;
      p.done = Date.now();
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
      const rec = S.records && S.records[`${p.kind}:${p.level}`];
      if (t) t.textContent = `Время ${G.timeText(Date.now() - p.start)}${rec ? ` · рекорд ${G.timeText(rec.ms)}` : ''}${p.kind === 'fifteen' ? ` · ходов ${p.moves}` : ''}`;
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
      if (d.act === 'lv') { saveLevel(d.kind, Number(d.level)); if (G.DUELS[d.kind]) pickDuel(d.kind, Number(d.level)); else pickPuzzle(d.kind, Number(d.level)); return; }
      if (d.act === 'pick-again' && c) { pickDuel(c.kind, c.level); return; }
      if (d.act === 'ai') { saveLevel(d.kind, Number(d.level)); startAi(d.kind, Number(d.level)); return; }
      if (d.act === 'wait') { createOpen(d.kind, S.table, ''); return; }
      if (d.act === 'pz') { saveLevel(d.kind, Number(d.level)); startPuzzle(d.kind, Number(d.level), d.daily === '1'); return; }
      if (d.act === 'again' && c) { startAi(c.kind, c.level); return; }
      if (d.act === 'resign') { resign(); return; }
      if (d.act === 'decl-ai' && S.declined) { gameRef(S.declined.id).delete().catch(() => {}); const k = S.declined.kind; S.declined = null; pickDuel(k); return; }
      if (d.act === 'decl-wait' && S.declined) { const id = S.declined.id; S.declined = null; openNet(id); return; }
      if (d.act === 'cancel-wait' && c) { gameRef(c.id).delete().catch(() => {}); menu(); return; }
      if (d.act === 'toggle-off') { if (o.setGamesOff) o.setGamesOff(!(o.gamesOff && o.gamesOff())).then(() => menu()).catch(() => toast('Не получилось переключить.')); return; }
      if (d.act === 'ng-mode' && p) { p.mode = p.mode === 2 ? 1 : 2; renderPuzzle(); return; }
      if (d.c4 != null && c) { pushMove(d.c4); return; }
      if (d.rv != null && c) { pushMove(d.rv); return; }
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
      if (d.num != null && p && p.sel >= 0) { sdPut(Number(d.num)); return; }
      if (d.ng != null && p) { ngMark(Number(d.ng), p.mode); return; }
      if (d.ft != null && p) {
        const nb = G.ftMove(p.cells, Number(d.ft), p.data.n);
        if (!nb) return;
        p.cells = nb; p.moves++;
        if (G.ftSolved(nb)) solved();
        renderPuzzle();
      }
    }
    function sdPut(n) {
      const p = S.puz;
      if (!p || p.done || p.sel < 0 || p.data.puzzle[p.sel]) return;
      p.cells[p.sel] = n;
      if (G.sdSolved(p.cells, p.data.solution)) solved();
      renderPuzzle();
    }
    /** Клавиатура, пока окно открыто: цифры в судоку, Esc — встать */
    function key(e) {
      if (!S.open) return false;
      if (e.code === 'Escape') { close(); if (o.standUp) o.standUp(); return true; }
      const p = S.puz;
      if (p && p.kind === 'sudoku' && !p.done) {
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
      const tiles = Object.entries(G.DUELS).map(([k, d]) => `<button type="button" class="gm-card" data-inv="${k}"><span class="gm-card-shot"><img src="assets/games/${k}.webp" alt="" loading="lazy" decoding="async" /></span><span class="gm-card-ico"><i data-lucide="${d.icon}" class="w-5 h-5"></i></span><span class="gm-card-name">${escText(d.name)}</span><span class="gm-card-note">${escText(d.note || '')}</span></button>`).join('');
      frame(`Позвать ${nameOf(otherUid)}`, `Столик ${table + 1}: вы сядете, коллега получит приглашение`, `<div class="gm-cards three">${tiles}</div>`, '', false);
      ensure().querySelectorAll('[data-inv]').forEach((b) => b.addEventListener('click', () => invite(otherUid, b.dataset.inv, table)));
      show();
    }

    /** Подсел к ожидающему, но выбрал ИИ: сразу настройка игры с ИИ (та же игра) */
    function playAi(table, kind) {
      stopCur();
      S.table = table; S.cur = null; S.puz = null;
      if (G.DUELS[kind]) pickDuel(kind); else menu();
      show();
    }
    /** Ожидающему: соперник подсел, но выбрал ИИ. Предложить тоже сыграть с ИИ или ждать дальше */
    function declined(m) {
      const c = S.cur;
      if (!c || !c.net || !c.doc || c.doc.status !== 'open' || c.doc.a !== o.uid || c.doc.table !== m.table) return false;
      const kind = c.doc.kind, id = c.id;
      const body = `<p class="text-sm text-gray-600 dark:text-gray-300">${escText(m.name || 'Коллега')} сел(а) напротив, но выбрал(а) игру с ИИ. Сыграйте и вы с ИИ — или ждите другого соперника.</p>
        <div class="gm-row mt-3">${btn('Играть с ИИ', 'decl-ai', `data-kind="${kind}"`, 'is-main')}${btn('Ждать дальше', 'decl-wait')}</div>`;
      S.declined = { id, kind };
      frame(title(kind), 'Соперник выбрал ИИ', body, '', false);
      show();
      return true;
    }

    return {
      listen, stopListen, tableInfo, openTable, close, key, inviteMenu, menu, playAi, declined,
      isOpen: () => S.open,
      playingKind: () => (S.cur ? S.cur.kind : S.puz ? S.puz.kind : null),
      _state: S,
    };
  }

  return { create, simpleChess };
});
