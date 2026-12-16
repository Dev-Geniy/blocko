// =====================================================================
// Blocko Office — игры чилл-зоны (этап 7): правила и ИИ без браузера.
//
// Вдвоём: шахматы, шашки (русские), морской бой. Шахматы — chess.js и Stockfish в браузере
// (games-ui.js). У каждого соперника-ИИ три уровня: 0 новичок, 1 средний, 2 сильный.
// В одиночку: судоку с заметками. Задача дня одна у всех:
// её задаёт дата, вид и сложность (seed), поэтому коллеги решают одно и то же и сравнивают время.
//
// Ходы — короткие строки (их пишет база, как сообщения чата):
//   шахматы — «e2e4» (с превращением «e7e8q»); шашки — путь по клеткам «45-36» или со взятием «45-27-9»;
//   морской бой — выстрел «x23», ответ стреляющему «rm» (мимо) / «rh» (ранил) / «rs» (потопил).
// Один файл на сайте (window.BlockoGames) и в тестах Node (tests/games-logic.test.js).
// =====================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoGames = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  // ---------- случайность по зерну (задача дня одна у всех) ----------
  function hash(str) {
    let h = 1779033703 ^ String(str).length;
    for (let i = 0; i < String(str).length; i++) { h = Math.imul(h ^ String(str).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return (h >>> 0) || 1;
  }
  function rng(seed) {
    let a = typeof seed === 'number' ? seed >>> 0 : hash(seed);
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(list, rand) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const pick = (list, rand) => list[Math.floor(rand() * list.length)];
  /** Ключ дня по местному времени: 2026-12-16 */
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dailySeed = (kind, level, d) => `${dayKey(d)}:${kind}:${level}`;

  const LEVELS = ['Новичок', 'Средний', 'Сильный'];

  // =================== шашки (русские) ===================
  // 8 × 8, тёмные клетки (r + c) нечётные. 1 — белая шашка, 2 — белая дамка (снизу, ходят первыми),
  // 3 — чёрная шашка, 4 — чёрная дамка. Бить обязательно, назад тоже; дамка ходит и бьёт на любое
  // расстояние; шашка, дошедшая до края во время взятия, бьёт дальше уже дамкой.
  const CK_DRAW = 60; // столько ходов подряд без взятия — ничья
  function ckNew() {
    const b = new Array(64).fill(0);
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 !== 1) continue;
      if (r < 3) b[r * 8 + c] = 3; else if (r > 4) b[r * 8 + c] = 1;
    }
    return b;
  }
  const side = (v) => (v === 1 || v === 2 ? 1 : v === 3 || v === 4 ? 2 : 0);
  const isKing = (v) => v === 2 || v === 4;
  const inB = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

  /** Все взятия: [{ path: [клетки], taken: [клетки], king }] */
  function ckCaptures(b, from) {
    const v = b[from], p = side(v), out = [];
    function walk(at, king, taken, path) {
      const r0 = Math.floor(at / 8), c0 = at % 8;
      let any = false;
      for (const [dr, dc] of DIAG) {
        let r = r0 + dr, c = c0 + dc;
        if (king) while (inB(r, c) && !b[r * 8 + c] && r * 8 + c !== from) { r += dr; c += dc; }
        if (!inB(r, c)) continue;
        const mid = r * 8 + c;
        if (side(b[mid]) !== 3 - p || taken.includes(mid)) continue;
        const lands = [];
        let lr = r + dr, lc = c + dc;
        while (inB(lr, lc) && (!b[lr * 8 + lc] || lr * 8 + lc === from)) {
          lands.push(lr * 8 + lc);
          if (!king) break;
          lr += dr; lc += dc;
        }
        if (!lands.length) continue;
        // дамка: если с какой-то клетки можно бить дальше, ставить можно только туда
        const results = lands.map((to) => {
          const kNext = king || (p === 1 ? Math.floor(to / 8) === 0 : Math.floor(to / 8) === 7);
          const sub = [];
          const before = out.length;
          walk(to, kNext, [...taken, mid], [...path, to]);
          for (let k = before; k < out.length; k++) sub.push(out[k]);
          out.length = before;
          return { to, kNext, sub };
        });
        const cont = results.filter((x) => x.sub.length);
        any = true;
        if (cont.length) cont.forEach((x) => out.push(...x.sub));
        else results.forEach((x) => out.push({ path: [...path, x.to], taken: [...taken, mid], king: x.kNext }));
      }
      return any;
    }
    walk(from, isKing(v), [], [from]);
    return out;
  }
  function ckMovesFor(b, p) {
    const caps = [], steps = [];
    for (let i = 0; i < 64; i++) {
      if (side(b[i]) !== p) continue;
      const c = ckCaptures(b, i);
      if (c.length) { caps.push(...c); continue; }
      if (caps.length) continue;
      const r0 = Math.floor(i / 8), c0 = i % 8, king = isKing(b[i]);
      for (const [dr, dc] of DIAG) {
        if (!king && dr !== (p === 1 ? -1 : 1)) continue;
        let r = r0 + dr, c = c0 + dc;
        while (inB(r, c) && !b[r * 8 + c]) {
          const to = r * 8 + c;
          steps.push({ path: [i, to], taken: [], king: king || (p === 1 ? r === 0 : r === 7) });
          if (!king) break;
          r += dr; c += dc;
        }
      }
    }
    return caps.length ? caps : steps;
  }
  const ckKey = (m) => m.path.join('-');
  function ckApply(b, m) {
    const n = b.slice();
    const from = m.path[0], to = m.path[m.path.length - 1];
    const v = n[from];
    n[from] = 0;
    for (const t of m.taken) n[t] = 0;
    const p = side(v);
    n[to] = m.king ? (p === 1 ? 2 : 4) : v;
    return n;
  }
  function ckEval(b, p) {
    let s = 0;
    for (let i = 0; i < 64; i++) {
      const v = b[i];
      if (!v) continue;
      const r = Math.floor(i / 8);
      const val = isKing(v) ? 300 : 100 + (side(v) === 1 ? 7 - r : r) * 3;
      s += side(v) === p ? val : -val;
    }
    return s;
  }
  function ckSearch(b, p, depth, alpha, beta) {
    const moves = ckMovesFor(b, p);
    if (!moves.length) return -100000 - depth;
    if (depth === 0) return ckEval(b, p);
    let best = -Infinity;
    for (const m of moves) {
      const v = -ckSearch(ckApply(b, m), 3 - p, depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }
  /** Лучший ход ИИ строкой пути или '' (ходов нет) */
  function ckBest(b, p, level = 1, rand = Math.random) {
    const moves = ckMovesFor(b, p);
    if (!moves.length) return '';
    if (level === 0 && rand() < 0.4) return ckKey(pick(moves, rand));
    const depth = [2, 4, 6][level] || 4;
    let best = moves[0], bestV = -Infinity;
    for (const m of shuffle(moves, rand)) {
      const v = -ckSearch(ckApply(b, m), 3 - p, depth - 1, -Infinity, Infinity);
      if (v > bestV) { bestV = v; best = m; }
    }
    return ckKey(best);
  }
  function ckReplay(moves) {
    let b = ckNew(), p = 1, quiet = 0;
    for (const s of moves || []) {
      const m = ckMovesFor(b, p).find((x) => ckKey(x) === s);
      if (!m) break;
      quiet = m.taken.length || !isKing(b[m.path[0]]) ? 0 : quiet + 1;
      b = ckApply(b, m); p = 3 - p;
    }
    const legal = ckMovesFor(b, p);
    return { board: b, turn: p, moves: legal, winner: !legal.length ? 3 - p : quiet >= CK_DRAW ? 3 : 0 };
  }

  // =================== морской бой ===================
  // 10 × 10, клетка r*10+c. Флот: 4, 3, 3, 2, 2, 2, 1, 1, 1, 1; корабли не касаются даже углами.
  const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
  const around = (i) => {
    const r = Math.floor(i / 10), c = i % 10, out = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc;
      if ((dr || dc) && rr >= 0 && rr < 10 && cc >= 0 && cc < 10) out.push(rr * 10 + cc);
    }
    return out;
  };
  function bsFleet(rand = Math.random) {
    for (let attempt = 0; attempt < 200; attempt++) {
      const busy = new Set(), ships = [];
      let ok = true;
      for (const n of FLEET) {
        let placed = false;
        for (let t = 0; t < 300 && !placed; t++) {
          const hor = rand() < 0.5;
          const r = Math.floor(rand() * (hor ? 10 : 11 - n)), c = Math.floor(rand() * (hor ? 11 - n : 10));
          const cells = Array.from({ length: n }, (_, k) => (hor ? r * 10 + c + k : (r + k) * 10 + c));
          if (cells.some((i) => busy.has(i))) continue;
          ships.push(cells);
          for (const i of cells) { busy.add(i); for (const j of around(i)) busy.add(j); }
          placed = true;
        }
        if (!placed) { ok = false; break; }
      }
      if (ok) return ships;
    }
    throw new Error('fleet');
  }
  /** Ответ на выстрел по своему флоту: 'm' мимо, 'h' ранил, 's' потопил */
  function bsAnswer(ships, shots, idx) {
    const ship = ships.find((s) => s.includes(idx));
    if (!ship) return 'm';
    const hit = new Set([...shots, idx]);
    return ship.every((i) => hit.has(i)) ? 's' : 'h';
  }
  /**
   * Состояние по ходам. Игроки 1 и 2, первым стреляет 1. Попал — стреляешь ещё.
   * → { turn, pending (выстрел ждёт ответа), shots: {1: Map(idx → 'm'|'h'|'s'), 2: …}, sunk: {1, 2}, winner }
   */
  function bsReplay(moves) {
    const shots = { 1: new Map(), 2: new Map() }, sunk = { 1: 0, 2: 0 };
    let turn = 1, pending = null;
    for (const m of moves || []) {
      if (m[0] === 'x' && pending === null) pending = Number(m.slice(1));
      else if (m[0] === 'r' && pending !== null) {
        const res = m[1];
        shots[turn].set(pending, res);
        if (res === 's') sunk[turn]++;
        if (res === 'm') turn = 3 - turn;
        pending = null;
      }
    }
    const winner = sunk[1] >= FLEET.length ? 1 : sunk[2] >= FLEET.length ? 2 : 0;
    return { turn, pending, shots, sunk, winner };
  }
  /** Потопленные корабли по попаданиям: клетки и их окрестность — туда стрелять смысла нет */
  function bsDeadCells(shots) {
    const dead = new Set();
    const hits = [...shots].filter(([, r]) => r !== 'm').map(([i]) => i);
    const seen = new Set();
    for (const [i, r] of shots) {
      if (r !== 's' || seen.has(i)) continue;
      // корабль — связная группа попаданий по прямой
      const group = [i], stack = [i];
      seen.add(i);
      while (stack.length) {
        const x = stack.pop();
        for (const y of [x - 1, x + 1, x - 10, x + 10]) {
          if (y < 0 || y > 99 || seen.has(y) || !hits.includes(y)) continue;
          if (Math.abs((y % 10) - (x % 10)) > 1) continue;
          seen.add(y); group.push(y); stack.push(y);
        }
      }
      for (const g of group) { dead.add(g); for (const a of around(g)) dead.add(a); }
    }
    return dead;
  }
  /** Куда стрелять ИИ: shots — Map моих выстрелов (idx → 'm'|'h'|'s') */
  function bsBest(shots, level = 1, rand = Math.random) {
    const dead = bsDeadCells(shots);
    const free = [];
    for (let i = 0; i < 100; i++) if (!shots.has(i) && !dead.has(i)) free.push(i);
    if (!free.length) return -1;
    if (level === 0) return pick(free, rand);
    // добиваем раненого
    const open = [...shots].filter(([i, r]) => r === 'h' && !dead.has(i)).map(([i]) => i);
    if (open.length) {
      const cand = new Set();
      const line = open.length > 1 ? (Math.abs(open[0] - open[1]) === 10 || open.some((x) => open.includes(x + 10)) ? 'v' : 'h') : null;
      for (const i of open) {
        const r = Math.floor(i / 10), c = i % 10;
        if (line !== 'v') { if (c > 0) cand.add(i - 1); if (c < 9) cand.add(i + 1); }
        if (line !== 'h') { if (r > 0) cand.add(i - 10); if (r < 9) cand.add(i + 10); }
      }
      const ok = [...cand].filter((i) => free.includes(i));
      if (ok.length) return pick(ok, rand);
    }
    if (level === 1) {
      const parity = free.filter((i) => (Math.floor(i / 10) + (i % 10)) % 2 === 0);
      return pick(parity.length ? parity : free, rand);
    }
    // сильный: где поместится больше оставшихся кораблей
    const left = FLEET.slice();
    const sunkSizes = [];
    {
      const seen = new Set();
      for (const [i, r] of shots) {
        if (r !== 's' || seen.has(i)) continue;
        let n = 0; const st = [i]; seen.add(i);
        while (st.length) { const x = st.pop(); n++; for (const y of [x - 1, x + 1, x - 10, x + 10]) { if (y < 0 || y > 99 || seen.has(y) || Math.abs((y % 10) - (x % 10)) > 1) continue; const ry = shots.get(y); if (ry && ry !== 'm') { seen.add(y); st.push(y); } } }
        sunkSizes.push(n);
      }
    }
    for (const n of sunkSizes) { const k = left.indexOf(n); if (k >= 0) left.splice(k, 1); }
    const heat = new Array(100).fill(0);
    const freeSet = new Set(free);
    for (const n of left) {
      for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) {
        for (const hor of [true, false]) {
          if (hor ? c + n > 10 : r + n > 10) continue;
          const cells = Array.from({ length: n }, (_, k) => (hor ? r * 10 + c + k : (r + k) * 10 + c));
          if (cells.every((i) => freeSet.has(i))) for (const i of cells) heat[i]++;
        }
      }
    }
    let best = free[0];
    for (const i of free) if (heat[i] + rand() * 0.5 > heat[best]) best = i;
    return best;
  }

  // =================== судоку ===================
  const BOX = (i) => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3);
  function sdCandidates(g, i) {
    const r = Math.floor(i / 9), c = i % 9, b = BOX(i);
    let used = 0;
    for (let k = 0; k < 81; k++) {
      if (!g[k]) continue;
      if (Math.floor(k / 9) === r || k % 9 === c || BOX(k) === b) used |= 1 << g[k];
    }
    const out = [];
    for (let v = 1; v <= 9; v++) if (!(used & (1 << v))) out.push(v);
    return out;
  }
  /** Сколько решений (до limit) */
  function sdCount(grid, limit = 2) {
    const g = grid.slice();
    let n = 0;
    (function solve() {
      if (n >= limit) return;
      let at = -1, cands = null;
      for (let i = 0; i < 81; i++) {
        if (g[i]) continue;
        const c = sdCandidates(g, i);
        if (!cands || c.length < cands.length) { at = i; cands = c; if (c.length <= 1) break; }
      }
      if (at < 0) { n++; return; }
      for (const v of cands) { g[at] = v; solve(); if (n >= limit) break; }
      g[at] = 0;
    })();
    return n;
  }
  function sdFull(rand) {
    const g = new Array(81).fill(0);
    (function fill(i) {
      if (i === 81) return true;
      for (const v of shuffle(sdCandidates(g, i), rand)) { g[i] = v; if (fill(i + 1)) return true; }
      g[i] = 0;
      return false;
    })(0);
    return g;
  }
  const SD_CLUES = [40, 32, 27];
  /** Судоку дня: { puzzle, solution } — у задачи одно решение */
  function sudoku(seed, level = 1) {
    const rand = rng(`sudoku:${seed}`);
    const solution = sdFull(rand);
    const puzzle = solution.slice();
    const target = SD_CLUES[level] || 32;
    let clues = 81;
    for (const i of shuffle([...Array(81).keys()], rand)) {
      if (clues <= target) break;
      const v = puzzle[i];
      puzzle[i] = 0;
      if (sdCount(puzzle, 2) !== 1) puzzle[i] = v; else clues--;
    }
    return { puzzle, solution };
  }
  /** Ошибки: клетки, где цифра повторяется в строке, столбце или квадрате */
  function sdConflicts(g) {
    const bad = new Set();
    for (let i = 0; i < 81; i++) {
      if (!g[i]) continue;
      for (let k = i + 1; k < 81; k++) {
        if (g[k] !== g[i]) continue;
        if (Math.floor(k / 9) === Math.floor(i / 9) || k % 9 === i % 9 || BOX(k) === BOX(i)) { bad.add(i); bad.add(k); }
      }
    }
    return bad;
  }
  const sdSolved = (g, solution) => g.every((v, i) => v === solution[i]);
  /** Соседи клетки: та же строка, столбец и квадрат 3 × 3 (20 клеток) */
  const SD_PEERS = [...Array(81).keys()].map((i) => [...Array(81).keys()]
    .filter((k) => k !== i && (Math.floor(k / 9) === Math.floor(i / 9) || k % 9 === i % 9 || BOX(k) === BOX(i))));
  const sdPeers = (i) => SD_PEERS[i];
  /** Заметки карандашом: у клетки число-маска, бит n — цифра n. Переключить заметку n */
  const sdNote = (notes, i, n) => { const out = notes.slice(); out[i] ^= 1 << n; return out; };
  const sdNoteList = (mask) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => mask & (1 << n));
  /** Поставить цифру n (0 — стереть): заметки клетки уходят, у соседей пропадает заметка n */
  function sdPlace(cells, notes, i, n) {
    const c = cells.slice(), m = notes.slice();
    c[i] = n;
    m[i] = 0;
    if (n) for (const k of SD_PEERS[i]) m[k] &= ~(1 << n);
    return { cells: c, notes: m };
  }
  /** Сколько каждой цифры ещё не поставлено: { 1: 9, …, 9: 9 } */
  function sdLeft(cells) {
    const out = {};
    for (let n = 1; n <= 9; n++) out[n] = 9 - cells.filter((v) => v === n).length;
    return out;
  }

  // =================== общее ===================
  const DUELS = {
    chess: { name: 'Шахматы', icon: 'crown' },
    checkers: { name: 'Шашки', icon: 'circle-dot' },
    battleship: { name: 'Морской бой', icon: 'ship' },
  };
  const PUZZLES = {
    sudoku: { name: 'Судоку', icon: 'hash' },
  };
  const DIFF = ['Лёгкая', 'Средняя', 'Сложная'];

  /** Счёт партий между двумя людьми: games — завершённые партии { a, b, winner: 'a'|'b'|'draw' } */
  function score(games, me, other) {
    const out = { me: 0, other: 0, draw: 0 };
    for (const g of games || []) {
      if (!g || g.status !== 'done') continue;
      const pair = [g.a, g.b];
      if (!pair.includes(me) || !pair.includes(other)) continue;
      if (g.winner === 'draw') out.draw++;
      else if ((g.winner === 'a' ? g.a : g.b) === me) out.me++;
      else if (g.winner === 'a' || g.winner === 'b') out.other++;
    }
    return out;
  }
  /** Новый рекорд: меньше время — лучше; records — { 'sudoku:1': { ms, date } } */
  function record(records, kind, level, ms, date = dayKey()) {
    const key = `${kind}:${level}`;
    const prev = records && records[key];
    if (prev && prev.ms <= ms) return { records: records || {}, best: false };
    return { records: { ...(records || {}), [key]: { ms: Math.round(ms), date } }, best: true };
  }
  /**
   * Последний ход — для подсветки на доске. Шахматы: [откуда, куда]; шашки: путь по клеткам;
   * морской бой: последний выстрел каждого игрока { 1: клетка, 2: клетка } (без выстрелов — нет ключа).
   */
  function lastMove(kind, moves) {
    const list = moves || [];
    if (kind === 'battleship') {
      const out = {};
      let turn = 1, pending = null;
      for (const m of list) {
        if (m[0] === 'x' && pending === null) { pending = Number(m.slice(1)); out[turn] = pending; }
        else if (m[0] === 'r' && pending !== null) { if (m[1] === 'm') turn = 3 - turn; pending = null; }
      }
      return out;
    }
    const m = list[list.length - 1];
    if (!m) return [];
    if (kind === 'chess') return [m.slice(0, 2), m.slice(2, 4)];
    if (kind === 'checkers') return m.split('-').map(Number);
    return [];
  }
  function timeText(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  return {
    hash, rng, shuffle, dayKey, dailySeed, LEVELS, DIFF, DUELS, PUZZLES, score, record, timeText,
    ckNew, ckMovesFor, ckCaptures, ckApply, ckKey, ckBest, ckReplay, side, isKing,
    FLEET, bsFleet, bsAnswer, bsReplay, bsBest, bsDeadCells,
    sudoku, sdCount, sdConflicts, sdSolved, sdPeers, sdNote, sdNoteList, sdPlace, sdLeft, lastMove,
  };
});
