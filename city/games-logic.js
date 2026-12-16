// =====================================================================
// Blocko Office — игры чилл-зоны (этап 7): правила и ИИ без браузера.
//
// Вдвоём: шашки (русские), реверси, «Четыре в ряд», морской бой. Шахматы — chess.js и Stockfish
// в браузере (games-ui.js). У каждого соперника-ИИ три уровня: 0 новичок, 1 средний, 2 сильный.
// В одиночку: судоку, нонограммы (японские кроссворды), пятнашки. Задача дня одна у всех:
// её задаёт дата, вид и сложность (seed), поэтому коллеги решают одно и то же и сравнивают время.
//
// Ходы — короткие строки (их пишет база, как сообщения чата):
//   «Четыре в ряд» — номер столбца «3»; реверси — номер клетки «19» или «pass»;
//   шашки — путь по клеткам «45-36» или со взятием «45-27-9»;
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

  const LEVELS = ['Новичок', 'Средний', 'Сильный', 'Эксперт'];

  // =================== «Четыре в ряд» ===================
  // Поле 6 × 7, клетка r*7+c, ряд 0 сверху. Игроки 1 (ходит первым) и 2.
  const C4 = { R: 6, C: 7 };
  const c4New = () => new Array(42).fill(0);
  function c4Drop(b, col, p) {
    if (!(col >= 0 && col < 7)) return null;
    for (let r = 5; r >= 0; r--) {
      if (!b[r * 7 + col]) { const n = b.slice(); n[r * 7 + col] = p; return n; }
    }
    return null;
  }
  const c4Moves = (b) => [3, 2, 4, 1, 5, 0, 6].filter((c) => !b[c]);
  const C4_LINES = (() => {
    const out = [];
    for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) {
      for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        const er = r + dr * 3, ec = c + dc * 3;
        if (er < 0 || er >= 6 || ec < 0 || ec >= 7) continue;
        out.push([0, 1, 2, 3].map((k) => (r + dr * k) * 7 + c + dc * k));
      }
    }
    return out;
  })();
  /** 0 — игра идёт, 1 или 2 — победил, 3 — ничья; line — победная четвёрка */
  function c4Status(b) {
    for (const L of C4_LINES) {
      const v = b[L[0]];
      if (v && v === b[L[1]] && v === b[L[2]] && v === b[L[3]]) return { winner: v, line: L };
    }
    return { winner: b.some((v, i) => i < 7 && !v) ? 0 : 3, line: null };
  }
  function c4Eval(b, p) {
    const o = 3 - p;
    let s = 0;
    for (const L of C4_LINES) {
      let mine = 0, theirs = 0;
      for (const i of L) { if (b[i] === p) mine++; else if (b[i] === o) theirs++; }
      if (mine && theirs) continue;
      if (mine) s += [0, 1, 4, 32, 0][mine];
      if (theirs) s -= [0, 1, 5, 40, 0][theirs];
    }
    for (let r = 0; r < 6; r++) { if (b[r * 7 + 3] === p) s += 3; else if (b[r * 7 + 3] === o) s -= 3; }
    return s;
  }
  function c4Search(b, p, depth, alpha, beta) {
    const st = c4Status(b);
    if (st.winner === 3) return 0;
    if (st.winner) return st.winner === p ? 100000 + depth : -100000 - depth;
    if (depth === 0) return c4Eval(b, p);
    let best = -Infinity;
    for (const c of c4Moves(b)) {
      const v = -c4Search(c4Drop(b, c, p), 3 - p, depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }
  function c4Best(b, p, level = 1, rand = Math.random) {
    const moves = c4Moves(b);
    if (!moves.length) return -1;
    if (level === 0 && rand() < 0.35) return pick(moves, rand);
    const depth = [2, 5, 7][level] || 5;
    let best = moves[0], bestV = -Infinity;
    for (const c of moves) {
      const v = -c4Search(c4Drop(b, c, p), 3 - p, depth - 1, -Infinity, Infinity) + (level === 0 ? rand() * 6 : 0);
      if (v > bestV) { bestV = v; best = c; }
    }
    return best;
  }
  function c4Replay(moves) {
    let b = c4New(), p = 1;
    for (const m of moves || []) { const n = c4Drop(b, Number(m), p); if (!n) break; b = n; p = 3 - p; }
    return { board: b, turn: p, ...c4Status(b) };
  }

  // =================== реверси ===================
  // 8 × 8, клетка r*8+c. 1 — чёрные (ходят первыми), 2 — белые.
  const DIRS8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  function rvNew() { const b = new Array(64).fill(0); b[27] = 2; b[36] = 2; b[28] = 1; b[35] = 1; return b; }
  function rvFlips(b, i, p) {
    if (b[i]) return [];
    const r0 = Math.floor(i / 8), c0 = i % 8, o = 3 - p, out = [];
    for (const [dr, dc] of DIRS8) {
      const line = [];
      let r = r0 + dr, c = c0 + dc;
      while (r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === o) { line.push(r * 8 + c); r += dr; c += dc; }
      if (line.length && r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === p) out.push(...line);
    }
    return out;
  }
  const rvMoves = (b, p) => { const out = []; for (let i = 0; i < 64; i++) if (!b[i] && rvFlips(b, i, p).length) out.push(i); return out; };
  function rvPlay(b, i, p) {
    const f = rvFlips(b, i, p);
    if (!f.length) return null;
    const n = b.slice(); n[i] = p; for (const k of f) n[k] = p;
    return n;
  }
  const rvCount = (b) => ({ 1: b.filter((v) => v === 1).length, 2: b.filter((v) => v === 2).length });
  const RV_W = [
    100, -20, 10, 5, 5, 10, -20, 100, -20, -50, -2, -2, -2, -2, -50, -20, 10, -2, 1, 1, 1, 1, -2, 10, 5, -2, 1, 0, 0, 1, -2, 5,
    5, -2, 1, 0, 0, 1, -2, 5, 10, -2, 1, 1, 1, 1, -2, 10, -20, -50, -2, -2, -2, -2, -50, -20, 100, -20, 10, 5, 5, 10, -20, 100,
  ];
  function rvEval(b, p) {
    let s = 0;
    for (let i = 0; i < 64; i++) { if (b[i] === p) s += RV_W[i]; else if (b[i]) s -= RV_W[i]; }
    return s + 3 * (rvMoves(b, p).length - rvMoves(b, 3 - p).length);
  }
  function rvSearch(b, p, depth, alpha, beta, passed) {
    const moves = rvMoves(b, p);
    if (!moves.length) {
      if (passed) { const n = rvCount(b); return (n[p] - n[3 - p]) * 1000; }
      return -rvSearch(b, 3 - p, depth, -beta, -alpha, true);
    }
    if (depth === 0) return rvEval(b, p);
    let best = -Infinity;
    for (const i of moves) {
      const v = -rvSearch(rvPlay(b, i, p), 3 - p, depth - 1, -beta, -alpha, false);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }
  /** Лучший ход ИИ: номер клетки или 'pass' */
  function rvBest(b, p, level = 1, rand = Math.random) {
    const moves = rvMoves(b, p);
    if (!moves.length) return 'pass';
    if (level === 0) return rand() < 0.5 ? pick(moves, rand) : moves.reduce((a, c) => (rvFlips(b, c, p).length > rvFlips(b, a, p).length ? c : a));
    const depth = [1, 3, 5][level] || 3;
    let best = moves[0], bestV = -Infinity;
    for (const i of moves) {
      const v = -rvSearch(rvPlay(b, i, p), 3 - p, depth - 1, -Infinity, Infinity, false);
      if (v > bestV) { bestV = v; best = i; }
    }
    return best;
  }
  function rvReplay(moves) {
    let b = rvNew(), p = 1;
    for (const m of moves || []) {
      if (m === 'pass') { p = 3 - p; continue; }
      const n = rvPlay(b, Number(m), p);
      if (!n) break;
      b = n; p = 3 - p;
    }
    const mine = rvMoves(b, p).length, theirs = rvMoves(b, 3 - p).length;
    const n = rvCount(b);
    const over = !mine && !theirs;
    return { board: b, turn: p, mustPass: !mine && !!theirs, count: n, winner: over ? (n[1] === n[2] ? 3 : n[1] > n[2] ? 1 : 2) : 0 };
  }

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
  const CK_STOP = { stop: true };
  let ckNodes = 0, ckBudget = Infinity;
  function ckSearch(b, p, depth, alpha, beta) {
    if (++ckNodes > ckBudget) throw CK_STOP;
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
    const depth = [2, 4, 6, 10][level] || 4;
    const order = shuffle(moves, rand);
    let best = order[0];
    // углубляемся постепенно; эксперт думает не дольше ~250 тыс. позиций (доли секунды)
    ckNodes = 0; ckBudget = level >= 3 ? 250000 : Infinity;
    try {
      for (let d = Math.min(2, depth); d <= depth; d += 1) {
        let dBest = order[0], bestV = -Infinity;
        for (const m of order) {
          const v = -ckSearch(ckApply(b, m), 3 - p, d - 1, -Infinity, -bestV + 1);
          if (v > bestV) { bestV = v; dBest = m; }
        }
        best = dBest;
        order.splice(order.indexOf(dBest), 1); order.unshift(dBest); // лучший ход — первым в следующем круге
        if (bestV > 50000) break; // выигрыш уже найден
      }
    } catch (e) { if (e !== CK_STOP) throw e; }
    ckBudget = Infinity;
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
  /** Какие корабли соперника ещё на плаву: размеры из флота минус потопленные */
  function bsLeft(shots) {
    const left = FLEET.slice();
    const seen = new Set();
    for (const [i, r] of shots) {
      if (r !== 's' || seen.has(i)) continue;
      let n = 0; const st = [i]; seen.add(i);
      while (st.length) { const x = st.pop(); n++; for (const y of [x - 1, x + 1, x - 10, x + 10]) { if (y < 0 || y > 99 || seen.has(y) || Math.abs((y % 10) - (x % 10)) > 1) continue; const ry = shots.get(y); if (ry && ry !== 'm') { seen.add(y); st.push(y); } } }
      const k = left.indexOf(n); if (k >= 0) left.splice(k, 1);
    }
    return left;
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
      if (ok.length && level >= 3) {
        // эксперт: считает, как может лежать раненый корабль, и бьёт в самую вероятную клетку
        const allowed = new Set([...free, ...open]);
        const heat = new Map(ok.map((i) => [i, 0]));
        for (const n of bsLeft(shots)) {
          for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) for (const hor of [true, false]) {
            if (hor ? c + n > 10 : r + n > 10) continue;
            const cells = Array.from({ length: n }, (_, k) => (hor ? r * 10 + c + k : (r + k) * 10 + c));
            if (!cells.every((i) => allowed.has(i))) continue;
            const cover = cells.filter((i) => open.includes(i)).length;
            if (cover < open.length) continue;
            for (const i of cells) if (heat.has(i)) heat.set(i, heat.get(i) + 1);
          }
        }
        let top = ok[0];
        for (const i of ok) if (heat.get(i) + rand() * 0.5 > heat.get(top)) top = i;
        return top;
      }
      if (ok.length) return pick(ok, rand);
    }
    if (level === 1) {
      const parity = free.filter((i) => (Math.floor(i / 10) + (i % 10)) % 2 === 0);
      return pick(parity.length ? parity : free, rand);
    }
    // сильный и эксперт: где поместится больше оставшихся кораблей
    const left = bsLeft(shots);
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
  const SD_CLUES = [40, 32, 27, 22];
  /** Судоку дня: { puzzle, solution } — у задачи одно решение */
  function sudoku(seed, level = 1) {
    const rand = rng(`sudoku:${seed}`);
    const solution = sdFull(rand);
    const target = SD_CLUES[level] || 32;
    // эксперт: несколько проходов, берём задачу с наименьшим числом подсказок
    let best = null, bestClues = 82;
    for (let pass = 0; pass < (level >= 3 ? 6 : 1) && bestClues > target; pass++) {
      const puzzle = solution.slice();
      let clues = 81;
      for (const i of shuffle([...Array(81).keys()], rand)) {
        if (clues <= target) break;
        const v = puzzle[i];
        puzzle[i] = 0;
        if (sdCount(puzzle, 2) !== 1) puzzle[i] = v; else clues--;
      }
      if (clues < bestClues) { best = puzzle; bestClues = clues; }
    }
    return { puzzle: best, solution };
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

  // =================== нонограммы ===================
  const NG_SIZE = [5, 10, 15];
  const runs = (line) => { const out = []; let n = 0; for (const v of line) { if (v === 1) n++; else if (n) { out.push(n); n = 0; } } if (n) out.push(n); return out; };
  function ngClues(grid, w, h) {
    const rows = [], cols = [];
    for (let r = 0; r < h; r++) rows.push(runs(grid.slice(r * w, r * w + w)));
    for (let c = 0; c < w; c++) cols.push(runs(Array.from({ length: h }, (_, r) => grid[r * w + c])));
    return { rows, cols };
  }
  /** Решение одной строки по подсказке: known — -1 неизвестно, 0 пусто, 1 закрашено. null — противоречие */
  function ngLine(clue, known) {
    const n = known.length, k = clue.length;
    const can0 = new Array(n).fill(false), can1 = new Array(n).fill(false);
    const memo = new Map();
    function fits(pos, ci) {
      const key = pos * 32 + ci;
      if (memo.has(key)) return memo.get(key);
      let ok = false;
      if (ci === k) {
        ok = true;
        for (let i = pos; i < n; i++) if (known[i] === 1) { ok = false; break; }
        if (ok) for (let i = pos; i < n; i++) can0[i] = true;
      } else {
        const len = clue[ci];
        for (let s = pos; s + len <= n; s++) {
          let gap = true;
          for (let i = pos; i < s; i++) if (known[i] === 1) { gap = false; break; }
          if (!gap) break;
          let block = true;
          for (let i = s; i < s + len; i++) if (known[i] === 0) { block = false; break; }
          if (!block) continue;
          const end = s + len;
          if (end < n && known[end] === 1) continue;
          const next = end < n ? end + 1 : end;
          if (fits(next, ci + 1)) {
            ok = true;
            for (let i = pos; i < s; i++) can0[i] = true;
            for (let i = s; i < end; i++) can1[i] = true;
            if (end < n) can0[end] = true;
          }
        }
      }
      memo.set(key, ok);
      return ok;
    }
    if (!fits(0, 0)) return null;
    return known.map((v, i) => (can1[i] && !can0[i] ? 1 : can0[i] && !can1[i] ? 0 : -1));
  }
  /** Решается ли логикой строк (без угадывания) — значит, у задачи одно решение */
  function ngSolvable(clues, w, h) {
    const g = new Array(w * h).fill(-1);
    for (let changed = true; changed;) {
      changed = false;
      for (let r = 0; r < h; r++) {
        const res = ngLine(clues.rows[r], g.slice(r * w, r * w + w));
        if (!res) return false;
        res.forEach((v, c) => { if (v !== -1 && g[r * w + c] === -1) { g[r * w + c] = v; changed = true; } });
      }
      for (let c = 0; c < w; c++) {
        const res = ngLine(clues.cols[c], Array.from({ length: h }, (_, r) => g[r * w + c]));
        if (!res) return false;
        res.forEach((v, r) => { if (v !== -1 && g[r * w + c] === -1) { g[r * w + c] = v; changed = true; } });
      }
    }
    return g.every((v) => v !== -1);
  }
  /** Нонограмма дня: { w, h, solution (0/1), clues } */
  function nonogram(seed, level = 1) {
    const n = NG_SIZE[level] || 10;
    let last = null;
    for (let t = 0; t < 60; t++) {
      const rand = rng(`nonogram:${seed}:${t}`);
      let g = Array.from({ length: n * n }, () => (rand() < 0.58 ? 1 : 0));
      // сглаживаем: картинка из пятен, а не шум
      g = g.map((v, i) => {
        const r = Math.floor(i / n), c = i % n;
        let s = v * 2, m = 2;
        for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < n && cc >= 0 && cc < n) { s += g[rr * n + cc]; m++; } }
        return s / m >= 0.5 ? 1 : 0;
      });
      if (!g.some((v) => v) || g.every((v) => v)) continue;
      const clues = ngClues(g, n, n);
      last = { w: n, h: n, solution: g, clues };
      if (ngSolvable(clues, n, n)) return last;
    }
    return last;
  }
  /** Решено, если подсказки строк и столбцов совпали (другое верное решение тоже засчитываем) */
  function ngSolved(cells, clues, w, h) {
    const g = cells.map((v) => (v === 1 ? 1 : 0));
    const c = ngClues(g, w, h);
    return JSON.stringify(c) === JSON.stringify(clues);
  }

  // =================== пятнашки ===================
  const FIFTEEN = [3, 4, 5];
  const ftSolvedBoard = (n) => [...Array(n * n - 1).keys()].map((x) => x + 1).concat(0);
  /** Пятнашки дня: n × n, 0 — пустая; перемешаны ходами, значит, всегда собираются */
  function fifteen(seed, level = 1) {
    const n = FIFTEEN[level] || 4;
    const rand = rng(`fifteen:${seed}`);
    const b = ftSolvedBoard(n);
    let empty = n * n - 1, prev = -1;
    const steps = [40, 120, 300][level] || 120;
    for (let s = 0; s < steps; s++) {
      const opts = ftNear(empty, n).filter((i) => i !== prev);
      const i = pick(opts, rand);
      b[empty] = b[i]; b[i] = 0; prev = empty; empty = i;
    }
    if (ftSolved(b)) return fifteen(`${seed}+`, level);
    return { n, board: b };
  }
  function ftNear(i, n) {
    const r = Math.floor(i / n), c = i % n, out = [];
    if (r > 0) out.push(i - n); if (r < n - 1) out.push(i + n); if (c > 0) out.push(i - 1); if (c < n - 1) out.push(i + 1);
    return out;
  }
  /** Сдвинуть плитку i в пустую клетку (если рядом); null — нельзя */
  function ftMove(b, i, n) {
    const e = b.indexOf(0);
    if (!ftNear(e, n).includes(i)) return null;
    const out = b.slice(); out[e] = out[i]; out[i] = 0;
    return out;
  }
  const ftSolved = (b) => b.every((v, i) => v === (i === b.length - 1 ? 0 : i + 1));

  // =================== общее ===================
  // В чилл-зоне четыре игры. Реверси, «Четыре в ряд», нонограмма и пятнашки убраны из меню,
  // их правила остаются здесь, чтобы старые партии в базе читались.
  const DUELS = {
    chess: { name: 'Шахматы', icon: 'crown', note: 'Классика. ИИ — движок Stockfish' },
    checkers: { name: 'Шашки', icon: 'circle-dot', note: 'Русские шашки, бить обязательно' },
    battleship: { name: 'Морской бой', icon: 'ship', note: 'Флот 10 кораблей, попал — стреляй ещё' },
  };
  const PUZZLES = {
    sudoku: { name: 'Судоку', icon: 'hash', note: 'Задача дня одна на всю команду' },
  };
  const DIFF = ['Лёгкая', 'Средняя', 'Сложная', 'Эксперт'];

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
  function timeText(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  return {
    hash, rng, shuffle, dayKey, dailySeed, LEVELS, DIFF, DUELS, PUZZLES, score, record, timeText,
    C4, c4New, c4Drop, c4Moves, c4Status, c4Best, c4Replay,
    rvNew, rvMoves, rvPlay, rvFlips, rvCount, rvBest, rvReplay,
    ckNew, ckMovesFor, ckCaptures, ckApply, ckKey, ckBest, ckReplay, side, isKing,
    FLEET, bsFleet, bsAnswer, bsReplay, bsBest, bsDeadCells,
    sudoku, sdCount, sdConflicts, sdSolved,
    nonogram, ngClues, ngLine, ngSolvable, ngSolved,
    fifteen, ftMove, ftSolved,
  };
});
