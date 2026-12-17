'use strict';
// Внешность героя (city/city-look.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const L = require('../city/city-look.js');

test('у каждого выбора есть варианты с названиями и цветами', () => {
  assert.equal(L.PARTS.length, 24);
  for (const part of L.PARTS) {
    assert.ok(part.key && part.name, 'у части есть ключ и название');
    assert.ok(part.options.length >= 2 && part.options.length <= 32, `${part.key}: от 2 до 32 вариантов`);
    for (const o of part.options) assert.ok(o.name, `${part.key}: у варианта есть название`);
  }
});

test('внешность по умолчанию своя у каждого и всегда одна и та же', () => {
  const a = L.defaultLook('user-a'), b = L.defaultLook('user-b');
  assert.equal(a.length, 24);
  assert.deepStrictEqual(a, L.defaultLook('user-a'));
  assert.notDeepStrictEqual(a, b);
  L.PARTS.forEach((p, i) => assert.ok(a[i] >= 0 && a[i] < p.options.length));
});

test('чужая или испорченная внешность приводится к допустимой', () => {
  const fixed = L.normLook([99, -3, 'x', 2], 'user-a');
  assert.equal(fixed.length, 24);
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
  assert.ok(['m', 'f'].includes(d.body));
  for (const k of ['glasses', 'headwear', 'headphones', 'neck', 'bag', 'watch', 'earrings']) {
    assert.equal(typeof d[k].id, 'string');
    assert.match(d[k].color, /^#[0-9a-f]{6}$/);
  }
});

test('по умолчанию у всех есть причёска: без волос только по выбору', () => {
  const bald = L.PARTS[1].options.findIndex((o) => o.id === 'bald');
  assert.ok(bald >= 0);
  for (let i = 0; i < 300; i++) assert.notEqual(L.defaultLook(`u${i}`)[1], bald);
  assert.equal(L.normLook([0, bald, 0, 0, 0, 0, 0, 0], 'x')[1], bald);
});

test('новые варианты добавлены в конец: старые сохранённые внешности не меняются', () => {
  const ids = (k) => L.PARTS[k].options.map((o) => o.id);
  assert.deepStrictEqual(ids(1).slice(0, 8), ['short', 'buzz', 'bob', 'long', 'bun', 'ponytail', 'curly', 'bald']);
  assert.deepStrictEqual(ids(3).slice(0, 4), ['tee', 'shirt', 'hoodie', 'blazer']);
  assert.deepStrictEqual(ids(7).slice(0, 5), ['none', 'glasses', 'headphones', 'cap', 'beard']);
  for (const p of L.PARTS) assert.ok(p.options.length <= 32, 'сервер хранит номер до 31');
});

test('старое сохранение из 8 чисел: пол по причёске, «Дополнительно» переезжает в свой слот', () => {
  const hair = (id) => L.PARTS[1].options.findIndex((o) => o.id === id);
  const extra = (id) => L.PARTS[7].options.findIndex((o) => o.id === id);
  const long = L.normLook([0, hair('long'), 0, 0, 0, 0, 0, extra('glasses')], 'x');
  assert.equal(L.describe(long).body, 'f');
  assert.equal(L.describe(long).glasses.id, 'glasses');
  assert.equal(long[7], 0, 'старое поле больше не используется');
  const cap = L.describe(L.normLook([0, hair('short'), 0, 0, 0, 0, 0, extra('cap')], 'x'));
  assert.equal(cap.body, 'm');
  assert.equal(cap.headwear.id, 'cap');
  assert.equal(L.describe(L.normLook([0, 0, 0, 0, 0, 0, 0, extra('beard')], 'x')).beard, 'beard');
  assert.equal(L.describe(L.normLook([0, 0, 0, 0, 0, 0, 0, extra('bag')], 'x')).bag.id, 'bag');
});

test('несколько аксессуаров сразу, у каждого свой цвет', () => {
  const look = L.defaultLook('u');
  const at = (key) => L.PARTS.findIndex((p) => p.key === key);
  const opt = (key, id) => L.PARTS[at(key)].options.findIndex((o) => o.id === id);
  look[at('glasses')] = opt('glasses', 'round'); look[at('glassesColor')] = 2;
  look[at('headwear')] = opt('headwear', 'beanie'); look[at('headwearColor')] = 5;
  look[at('earrings')] = opt('earrings', 'hoops'); look[at('earringsColor')] = 1;
  look[at('body')] = 1;
  const d = L.describe(look);
  assert.equal(d.glasses.id, 'round'); assert.equal(d.glasses.metal, true);
  assert.equal(d.headwear.id, 'beanie'); assert.equal(d.headwear.color, L.PARTS[at('headwearColor')].options[5].color);
  assert.equal(d.earrings.id, 'hoops');
  assert.equal(d.body, 'f');
  assert.deepStrictEqual(L.normLook(look, 'other'), look);
  for (const p of L.PARTS) if (p.colorOf !== undefined) assert.ok(L.PARTS[p.colorOf].slot, `${p.key} красит слот`);
});

test('случайная внешность допустима и без лишнего', () => {
  for (let i = 0; i < 50; i++) {
    const r = L.randomLook();
    assert.equal(r.length, 24);
    assert.equal(r[7], 0);
    assert.deepStrictEqual(L.normLook(r, 'x'), r);
  }
});

test('причёски по полу: у мужчин только ёжик и без волос, у женщин без кудрей, взъерошенных и укладки', () => {
  const L = require('../city/city-look.js');
  const ids = L.PARTS[1].options.map((o) => o.id);
  for (let i = 0; i < 300; i++) {
    const d = L.describe(L.defaultLook('u' + i));
    if (d.body === 'm') assert.ok(['buzz', 'bald'].includes(d.hair), d.hair);
    else assert.ok(!['curly', 'messy', 'quiff'].includes(d.hair), d.hair);
    const r = L.normLook(L.randomLook(), 'x');
    assert.ok(L.hairOk(r[L.BODY], r[1]));
  }
  const look = L.defaultLook('z');
  look[L.BODY] = 1; look[1] = ids.indexOf('curly');
  assert.equal(L.describe(look).hair, 'long');
  look[1] = ids.indexOf('quiff'); assert.equal(L.describe(look).hair, 'short');
  look[L.BODY] = 0; look[1] = ids.indexOf('long'); assert.equal(L.describe(look).hair, 'buzz');
  look[1] = ids.indexOf('bald'); assert.equal(L.describe(look).hair, 'bald');
});
