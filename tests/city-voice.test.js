'use strict';
// Разговор, когда рядом (city/city-voice.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const V = require('../city/city-voice.js');
const O = require('../city/city-office.js');

test('рядом слышно полностью, отошёл — тише, далеко — тишина', () => {
  assert.strictEqual(V.falloff(0), 1);
  assert.strictEqual(V.falloff(V.FULL), 1);
  const mid = V.falloff(6), far = V.falloff(10);
  assert.ok(mid > 0 && mid < 1 && far > 0 && far < mid, `${mid} ${far}`);
  assert.strictEqual(V.falloff(V.HEAR), 0);
  assert.strictEqual(V.falloff(30), 0);
  assert.strictEqual(V.falloff(NaN), 0);
});

test('разные этажи не слышат друг друга', () => {
  assert.strictEqual(V.gain({ d: 1, levelA: 0, levelB: 3 }), 0);
  assert.strictEqual(V.gain({ d: 1, levelA: 3, levelB: 3 }), 1);
});

test('в переговорной слышно всех в комнате, через стекло — тихо', () => {
  assert.strictEqual(V.gain({ d: 9, roomA: 'meeting', roomB: 'meeting' }), 1);
  const glass = V.gain({ d: 3, roomA: 'meeting', roomB: null });
  assert.ok(glass > 0 && glass <= V.GLASS, String(glass));
  assert.ok(V.gain({ d: 3, roomA: 'meeting', roomB: 'hall' }) < V.gain({ d: 3 }));
});

test('кабинет руководителя закрыт: снаружи не слышно, внутри слышно', () => {
  assert.strictEqual(V.gain({ d: 2, roomA: 'cabinet', roomB: null }), 0);
  assert.strictEqual(V.gain({ d: 2, roomA: null, roomB: 'cabinet' }), 0);
  assert.strictEqual(V.gain({ d: 2, roomA: 'cabinet', roomB: 'cabinet' }), 1);
});

test('у каждого свой кабинет: из чужого и в чужой не слышно, внутри слышно', () => {
  assert.strictEqual(V.gain({ d: 2, roomA: 'cabinet3', roomB: null }), 0);
  assert.strictEqual(V.gain({ d: 2, roomA: 'cabinet3', roomB: 'cabinet' }), 0);
  assert.strictEqual(V.gain({ d: 2, roomA: 'cabinet3', roomB: 'cabinet4' }), 0);
  assert.strictEqual(V.gain({ d: 2, roomA: 'cabinet3', roomB: 'cabinet3' }), 1);
  const plan = O.officePlan(8);
  plan.cabins.forEach((cb, i) => {
    const x = (cb.rect.x1 + cb.rect.x2) / 2, z = (cb.rect.z1 + cb.rect.z2) / 2;
    assert.strictEqual(V.roomAt(plan, x, z), i === 0 ? 'cabinet' : `cabinet${i}`);
  });
});

test('комната по точке на плане этажа', () => {
  const plan = O.officePlan(8);
  const c = (r) => ({ x: (r.x1 + r.x2) / 2, z: (r.z1 + r.z2) / 2 });
  for (const k of ['meeting', 'hall', 'cabinet']) { const p = c(plan[k]); assert.strictEqual(V.roomAt(plan, p.x, p.z), k); }
  const w = c(plan.work);
  assert.strictEqual(V.roomAt(plan, w.x, w.z), null);
  assert.strictEqual(V.roomAt(null, 0, 0), null);
});

test('слушаем не больше 12 самых громких, тишину не забираем', () => {
  const list = Array.from({ length: 16 }, (_, i) => ({ uid: `u${i}`, gain: i / 15 }));
  const got = V.pickSpeakers(list);
  assert.strictEqual(got.length, V.MAX_PULL);
  assert.strictEqual(got[0].uid, 'u15');
  assert.ok(!got.some((p) => p.uid === 'u0'));
  assert.deepStrictEqual(V.pickSpeakers([{ uid: 'a', gain: 0 }]), []);
});
