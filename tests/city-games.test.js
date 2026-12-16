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

test('в чилл-зоне четыре игры: шахматы, шашки, морской бой вдвоём и судоку в одиночку', () => {
  assert.deepStrictEqual(Object.keys(G.DUELS), ['chess', 'checkers', 'battleship']);
  assert.deepStrictEqual(Object.keys(G.PUZZLES), ['sudoku']);
});

test('судоку: соседи клетки, заметки карандашом, сколько цифр осталось', () => {
  const peers = G.sdPeers(0);
  assert.strictEqual(peers.length, 20);
  assert.ok(peers.includes(8) && peers.includes(72) && peers.includes(20) && !peers.includes(0) && !peers.includes(30));
  let notes = new Array(81).fill(0);
  notes = G.sdNote(notes, 1, 5);
  notes = G.sdNote(notes, 1, 7);
  notes = G.sdNote(notes, 40, 5);
  assert.deepStrictEqual(G.sdNoteList(notes[1]), [5, 7]);
  assert.deepStrictEqual(G.sdNoteList(G.sdNote(notes, 1, 7)[1]), [5]);
  // цифра в клетке убирает такую же заметку у соседей, у чужих клеток заметки остаются
  const cells = new Array(81).fill(0);
  const r = G.sdPlace(cells, notes, 0, 5);
  assert.strictEqual(r.cells[0], 5);
  assert.deepStrictEqual(G.sdNoteList(r.notes[1]), [7]);
  assert.deepStrictEqual(G.sdNoteList(r.notes[40]), [5]);
  assert.strictEqual(r.notes[0], 0);
  assert.strictEqual(cells[0], 0, 'исходное поле не меняется');
  const left = G.sdLeft(r.cells);
  assert.strictEqual(left[5], 8);
  assert.strictEqual(left[1], 9);
});

test('последний ход для подсветки: шахматы, шашки, морской бой', () => {
  assert.deepStrictEqual(G.lastMove('chess', ['e2e4', 'e7e5']), ['e7', 'e5']);
  assert.deepStrictEqual(G.lastMove('checkers', ['22-31', '45-36']), [45, 36]);
  assert.deepStrictEqual(G.lastMove('checkers', ['22-31', '45-27-9']), [45, 27, 9]);
  assert.deepStrictEqual(G.lastMove('battleship', ['x23', 'rm', 'x5', 'rh', 'x6']), { 1: 23, 2: 6 });
  assert.deepStrictEqual(G.lastMove('chess', []), []);
});
