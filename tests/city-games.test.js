'use strict';
// Игры чилл-зоны (city/games-logic.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const G = require('../city/games-logic.js');

test('случайность по зерну повторяется, задача дня одна у всех', () => {
  const a = G.rng('x'), b = G.rng('x'), c = G.rng('y');
  const sa = [a(), a(), a()], sb = [b(), b(), b()];
  assert.deepStrictEqual(sa, sb);
  assert.notDeepStrictEqual(sa, [c(), c(), c()]);
  const d = new Date(2026, 11, 16, 9);
  assert.strictEqual(G.dayKey(d), '2026-12-16');
  assert.strictEqual(G.dailySeed('sudoku', 1, d), '2026-12-16:sudoku:1');
});

test('«Четыре в ряд»: фишка падает вниз, четыре подряд — победа, ИИ закрывает угрозу', () => {
  let s = G.c4Replay(['3', '3']);
  assert.strictEqual(s.board[35 + 3], 1);
  assert.strictEqual(s.board[28 + 3], 2);
  s = G.c4Replay(['0', '6', '1', '6', '2', '6', '3']);
  assert.strictEqual(s.winner, 1);
  assert.deepStrictEqual(s.line.slice().sort((x, y) => x - y), [35, 36, 37, 38]);
  // у первого три в ряд внизу — второй (ИИ) обязан закрыть
  const t = G.c4Replay(['0', '6', '1', '6', '2']);
  assert.strictEqual(t.turn, 2);
  for (const lv of [1, 2]) assert.strictEqual(G.c4Best(t.board, 2, lv, G.rng('a')), 3);
  // свой выигрыш ИИ видит
  const w = G.c4Replay(['0', '6', '1', '6', '2', '6']);
  assert.strictEqual(G.c4Best(w.board, 1, 1, G.rng('a')), 3);
  assert.strictEqual(G.c4Drop(G.c4Replay(['0', '0', '0', '0', '0', '0']).board, 0, 1), null);
});

test('реверси: начальные ходы, переворот, пас и конец партии', () => {
  const b = G.rvNew();
  assert.deepStrictEqual(G.rvMoves(b, 1).sort((x, y) => x - y), [19, 26, 37, 44]);
  const n = G.rvPlay(b, 19, 1);
  assert.strictEqual(n[27], 1);
  assert.deepStrictEqual(G.rvCount(n), { 1: 4, 2: 1 });
  assert.strictEqual(G.rvPlay(b, 0, 1), null);
  const s = G.rvReplay(['19']);
  assert.strictEqual(s.turn, 2);
  const m = G.rvBest(s.board, 2, 2, G.rng('a'));
  assert.ok(G.rvMoves(s.board, 2).includes(m));
  // полная партия ИИ против ИИ доходит до конца
  const moves = [];
  for (let i = 0; i < 80; i++) {
    const st = G.rvReplay(moves);
    if (st.winner) break;
    moves.push(st.mustPass ? 'pass' : String(G.rvBest(st.board, st.turn, 1, G.rng(i))));
  }
  const end = G.rvReplay(moves);
  assert.ok(end.winner >= 1 && end.winner <= 3, JSON.stringify(end.count));
});

test('шашки: 12 на 12, бить обязательно, назад бить можно, дамка в конце', () => {
  const b = G.ckNew();
  assert.strictEqual(b.filter((v) => v === 1).length, 12);
  assert.strictEqual(b.filter((v) => v === 3).length, 12);
  assert.strictEqual(G.ckMovesFor(b, 1).length, 7);
  // белая шашка на 36 (r4 c4), чёрная на 27 (r3 c3) — бить обязательно
  const e = new Array(64).fill(0);
  e[36] = 1; e[27] = 3; e[62] = 1;
  const ms = G.ckMovesFor(e, 1);
  assert.deepStrictEqual(ms.map(G.ckKey), ['36-18']);
  // назад: белая на 20 (r2 c4), чёрная на 29 (r3 c5) → бьёт вниз на 38
  const back = new Array(64).fill(0);
  back[20] = 1; back[29] = 3;
  assert.deepStrictEqual(G.ckMovesFor(back, 1).map(G.ckKey), ['20-38']);
  // двойное взятие: 45 → 27 → 9 через 36 и 18
  const dbl = new Array(64).fill(0);
  dbl[45] = 1; dbl[36] = 3; dbl[18] = 3;
  const dm = G.ckMovesFor(dbl, 1);
  assert.deepStrictEqual(dm.map(G.ckKey), ['45-27-9']);
  const after = G.ckApply(dbl, dm[0]);
  assert.strictEqual(after[36] + after[18], 0);
  // дошла до края — дамка
  const top = new Array(64).fill(0);
  top[10] = 1; top[60] = 3;
  const tm = G.ckMovesFor(top, 1).find((m) => m.path[1] === 1);
  assert.strictEqual(G.ckApply(top, tm)[1], 2);
  // дамка бьёт издалека
  const k = new Array(64).fill(0);
  k[63] = 2; k[27] = 3;
  const km = G.ckMovesFor(k, 1).map(G.ckKey);
  assert.ok(km.includes('63-18') && km.includes('63-9') && km.includes('63-0'), km.join(' '));
});

test('шашки: ИИ берёт шашку и не отдаёт свою, партия через ходы', () => {
  const e = new Array(64).fill(0);
  e[36] = 1; e[27] = 3; e[62] = 1; e[7] = 3;
  assert.strictEqual(G.ckBest(e, 1, 2, G.rng('a')), '36-18');
  const s = G.ckReplay(['42-33', '21-30']);
  assert.strictEqual(s.turn, 1);
  assert.strictEqual(s.board[33], 1);
  assert.strictEqual(s.board[30], 3);
  assert.strictEqual(G.ckReplay(['nonsense']).turn, 1);
});

test('морской бой: флот по правилам, ответы на выстрелы, добивание', () => {
  const ships = G.bsFleet(G.rng('f'));
  assert.deepStrictEqual(ships.map((s) => s.length), G.FLEET);
  const all = ships.flat();
  assert.strictEqual(new Set(all).size, 20);
  for (let i = 0; i < ships.length; i++) for (let j = i + 1; j < ships.length; j++) {
    for (const a of ships[i]) for (const b of ships[j]) {
      const d = Math.max(Math.abs(Math.floor(a / 10) - Math.floor(b / 10)), Math.abs((a % 10) - (b % 10)));
      assert.ok(d > 1, `корабли касаются ${a} ${b}`);
    }
  }
  const one = ships.find((s) => s.length === 1)[0];
  assert.strictEqual(G.bsAnswer(ships, [], one), 's');
  const four = ships[0];
  assert.strictEqual(G.bsAnswer(ships, [], four[0]), 'h');
  assert.strictEqual(G.bsAnswer(ships, four.slice(0, 3), four[3]), 's');
  const empty = [...Array(100).keys()].find((i) => !all.includes(i));
  assert.strictEqual(G.bsAnswer(ships, [], empty), 'm');
  // по ходам: попал — стреляешь снова, мимо — ход соперника
  const st = G.bsReplay(['x5', 'rh', 'x6', 'rm', 'x50']);
  assert.strictEqual(st.turn, 2);
  assert.strictEqual(st.pending, 50);
  assert.strictEqual(st.shots[1].get(5), 'h');
  // раненый на 44 — ИИ стреляет рядом
  const shots = new Map([[44, 'h']]);
  for (const lv of [1, 2]) assert.ok([34, 54, 43, 45].includes(G.bsBest(shots, lv, G.rng('z'))));
  // потопленный однопалубник — вокруг не стреляем
  const dead = G.bsDeadCells(new Map([[0, 's']]));
  assert.ok(dead.has(1) && dead.has(10) && dead.has(11));
  // ИИ против флота добивает всё меньше чем за 100 выстрелов
  for (const lv of [0, 1, 2]) {
    const my = new Map(); let n = 0;
    while (n < 100) {
      const i = G.bsBest(my, lv, G.rng(`s${lv}`));
      if (i < 0) break;
      my.set(i, G.bsAnswer(ships, [...my].filter(([, r]) => r !== 'm').map(([x]) => x), i)); n++;
      if ([...my.values()].filter((r) => r === 's').length === 10) break;
    }
    assert.strictEqual([...my.values()].filter((r) => r === 's').length, 10, `уровень ${lv}`);
  }
});

test('судоку дня: одно решение, подсказок по сложности, ошибки видны', () => {
  for (const lv of [0, 2]) {
    const s = G.sudoku('2026-12-16', lv);
    assert.strictEqual(G.sdCount(s.puzzle, 2), 1);
    const clues = s.puzzle.filter(Boolean).length;
    assert.ok(clues <= [40, 32, 27][lv] + 6 && clues >= 17, `${lv}: ${clues}`);
    assert.ok(s.puzzle.every((v, i) => !v || v === s.solution[i]));
    assert.ok(G.sdSolved(s.solution, s.solution));
  }
  assert.deepStrictEqual(G.sudoku('d', 1), G.sudoku('d', 1));
  const g = new Array(81).fill(0); g[0] = 5; g[8] = 5;
  assert.deepStrictEqual([...G.sdConflicts(g)].sort((a, b) => a - b), [0, 8]);
});

test('нонограмма дня: подсказки, решение одной строки, решается логикой', () => {
  assert.deepStrictEqual(G.ngClues([1, 1, 0, 1, 0, 0, 1, 1, 1], 3, 3).rows, [[2], [1], [3]]);
  assert.deepStrictEqual(G.ngLine([3], [-1, -1, -1, -1]), [-1, 1, 1, -1]);
  assert.deepStrictEqual(G.ngLine([2, 1], [-1, -1, -1, -1]), [1, 1, 0, 1]);
  assert.strictEqual(G.ngLine([5], [-1, -1, -1]), null);
  for (const lv of [0, 1, 2]) {
    const p = G.nonogram('2026-12-16', lv);
    assert.strictEqual(p.w, [5, 10, 15][lv]);
    assert.ok(G.ngSolvable(p.clues, p.w, p.h), `уровень ${lv}`);
    assert.ok(G.ngSolved(p.solution, p.clues, p.w, p.h));
  }
});

test('пятнашки дня: собираются, ход только рядом с пустой', () => {
  const p = G.fifteen('2026-12-16', 1);
  assert.strictEqual(p.board.length, 16);
  assert.ok(!G.ftSolved(p.board));
  // перевёрнутые пары + ряд пустой: чётность сходится — значит, собирается
  const n = p.n, arr = p.board.filter(Boolean);
  let inv = 0;
  for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (arr[i] > arr[j]) inv++;
  const rowFromBottom = n - Math.floor(p.board.indexOf(0) / n);
  assert.strictEqual((inv + rowFromBottom) % 2, 1);
  const solved = [1, 2, 3, 4, 5, 6, 7, 8, 0];
  assert.ok(G.ftSolved(solved));
  assert.deepStrictEqual(G.ftMove(solved, 7, 3), [1, 2, 3, 4, 5, 6, 7, 0, 8]);
  assert.strictEqual(G.ftMove(solved, 0, 3), null);
});

test('счёт с коллегой и личные рекорды', () => {
  const games = [
    { a: 'u1', b: 'u2', status: 'done', winner: 'a' },
    { a: 'u2', b: 'u1', status: 'done', winner: 'a' },
    { a: 'u2', b: 'u1', status: 'done', winner: 'draw' },
    { a: 'u1', b: 'u3', status: 'done', winner: 'a' },
    { a: 'u1', b: 'u2', status: 'play', winner: null },
  ];
  assert.deepStrictEqual(G.score(games, 'u1', 'u2'), { me: 1, other: 1, draw: 1 });
  let r = G.record({}, 'sudoku', 1, 300000, '2026-12-16');
  assert.ok(r.best);
  r = G.record(r.records, 'sudoku', 1, 400000);
  assert.ok(!r.best);
  r = G.record(r.records, 'sudoku', 1, 200000, '2026-12-17');
  assert.ok(r.best);
  assert.deepStrictEqual(r.records['sudoku:1'], { ms: 200000, date: '2026-12-17' });
  assert.strictEqual(G.timeText(125000), '2:05');
});

test('в меню четыре игры, у ИИ и судоку есть уровень «Эксперт»', () => {
  assert.deepStrictEqual(Object.keys(G.DUELS), ['chess', 'checkers', 'battleship']);
  assert.deepStrictEqual(Object.keys(G.PUZZLES), ['sudoku']);
  assert.strictEqual(G.LEVELS[3], 'Эксперт');
  assert.strictEqual(G.DIFF[3], 'Эксперт');
});

test('эксперт: судоку с одним решением и мало подсказок, шашки думают быстро, морской бой топит флот', () => {
  const s = G.sudoku('2026-12-16', 3);
  assert.strictEqual(G.sdCount(s.puzzle, 2), 1);
  assert.ok(s.puzzle.filter(Boolean).length <= 26);
  const st = G.ckReplay([]);
  const t = Date.now();
  const m = G.ckBest(st.board, 1, 3, G.rng('e'));
  assert.ok(st.moves.some((x) => G.ckKey(x) === m));
  assert.ok(Date.now() - t < 3000);
  const r = G.rng('fleet');
  const fleet = G.bsFleet(r);
  const shots = new Map();
  for (let n = 0; n < 100 && [...shots.values()].filter((x) => x === 's').length < 10; n++) {
    const i = G.bsBest(shots, 3, r);
    assert.ok(i >= 0 && !shots.has(i));
    shots.set(i, G.bsAnswer(fleet, [...shots].filter(([, x]) => x !== 'm').map(([k]) => k), i));
  }
  assert.strictEqual([...shots.values()].filter((x) => x === 's').length, 10);
});
