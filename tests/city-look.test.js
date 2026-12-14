'use strict';
// Внешность героя (city/city-look.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const L = require('../city/city-look.js');

test('у каждого выбора есть варианты с названиями и цветами', () => {
  assert.equal(L.PARTS.length, 8);
  for (const part of L.PARTS) {
    assert.ok(part.key && part.name, 'у части есть ключ и название');
    assert.ok(part.options.length >= 2 && part.options.length <= 32, `${part.key}: от 2 до 32 вариантов`);
    for (const o of part.options) assert.ok(o.name, `${part.key}: у варианта есть название`);
  }
});

test('внешность по умолчанию своя у каждого и всегда одна и та же', () => {
  const a = L.defaultLook('user-a'), b = L.defaultLook('user-b');
  assert.equal(a.length, 8);
  assert.deepStrictEqual(a, L.defaultLook('user-a'));
  assert.notDeepStrictEqual(a, b);
  L.PARTS.forEach((p, i) => assert.ok(a[i] >= 0 && a[i] < p.options.length));
});

test('чужая или испорченная внешность приводится к допустимой', () => {
  const fixed = L.normLook([99, -3, 'x', 2], 'user-a');
  assert.equal(fixed.length, 8);
  L.PARTS.forEach((p, i) => assert.ok(fixed[i] >= 0 && fixed[i] < p.options.length));
  assert.equal(fixed[3], 2);
  assert.deepStrictEqual(L.normLook(null, 'user-a'), L.defaultLook('user-a'));
  assert.deepStrictEqual(L.normLook(L.defaultLook('u'), 'x'), L.defaultLook('u'));
});

test('описание внешности: цвета готовы для сцены', () => {
  const d = L.describe([0, 0, 0, 0, 0, 0, 0, 0]);
  for (const k of ['skin', 'hairColor', 'topColor', 'bottomColor', 'shoesColor']) assert.match(d[k], /^#[0-9a-f]{6}$/);
  assert.equal(typeof d.hair, 'string');
  assert.equal(typeof d.top, 'string');
  assert.equal(typeof d.extra, 'string');
});
