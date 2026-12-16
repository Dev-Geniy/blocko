'use strict';
// Статусы и «Не беспокоить» (status.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const S = require('../status.js');

const MIN = 60 * 1000;
// 16 декабря 2026, 10:00 по местному времени машины
const T0 = new Date(2026, 11, 16, 10, 0, 0).getTime();

test('статус действует до срока; 0 — пока сам не снимет; чужие виды не считаются', () => {
  assert.equal(S.active(null, T0), false);
  assert.equal(S.active({ kind: 'lunch', until: 0 }, T0), true);
  assert.equal(S.active({ kind: 'lunch', until: T0 + MIN }, T0), true);
  assert.equal(S.active({ kind: 'lunch', until: T0 - 1 }, T0), false);
  assert.equal(S.active({ kind: 'sleep', until: 0 }, T0), false);
  assert.equal(S.isDnd({ kind: 'dnd', until: 0 }, T0), true);
  assert.equal(S.isDnd({ kind: 'dnd', until: T0 - 1 }, T0), false);
  assert.equal(S.isDnd({ kind: 'break', until: 0 }, T0), false);
});

test('подпись статуса: готовые — со своим смайликом и словами, свой — как написал человек', () => {
  assert.deepStrictEqual(S.view({ kind: 'dnd', until: 0 }, T0), { kind: 'dnd', emoji: '⛔', text: 'Не беспокоить', until: 0, dnd: true });
  assert.deepStrictEqual(S.view({ kind: 'lunch', text: '', emoji: '', until: 0 }, T0).text, 'Обед');
  assert.deepStrictEqual(S.view({ kind: 'custom', text: 'У клиента', emoji: '🚗', until: 0 }, T0), { kind: 'custom', emoji: '🚗', text: 'У клиента', until: 0, dnd: false });
  assert.equal(S.view({ kind: 'custom', text: '', emoji: '', until: 0 }, T0), null);
  assert.equal(S.view({ kind: 'lunch', until: T0 - 1 }, T0), null);
});

test('«до …»: сегодня — время, завтра — «завтра», дальше — дата', () => {
  assert.equal(S.untilText(0, T0), '');
  assert.equal(S.untilText(new Date(2026, 11, 16, 14, 0).getTime(), T0), 'до 14:00');
  assert.equal(S.untilText(new Date(2026, 11, 17, 9, 5).getTime(), T0), 'до завтра, 09:05');
  assert.equal(S.untilText(new Date(2026, 11, 20, 18, 30).getTime(), T0), 'до 20 дек, 18:30');
});

test('сколько держать: 30 минут, час, два, до конца дня, до времени, пока не сниму', () => {
  assert.equal(S.untilFor('30m', T0), T0 + 30 * MIN);
  assert.equal(S.untilFor('1h', T0), T0 + 60 * MIN);
  assert.equal(S.untilFor('2h', T0), T0 + 120 * MIN);
  assert.equal(S.untilFor('none', T0), 0);
  assert.equal(S.untilFor('eod', T0), new Date(2026, 11, 16, 23, 59, 0).getTime());
  assert.equal(S.untilFor('14:00', T0), new Date(2026, 11, 16, 14, 0).getTime());
  // время уже прошло — значит, завтра
  assert.equal(S.untilFor('09:30', T0), new Date(2026, 11, 17, 9, 30).getTime());
  assert.equal(S.untilFor('25:00', T0), 0);
});

test('запись статуса: обрезает длинное, неизвестный вид — нельзя, свой без слов и смайлика — нельзя', () => {
  const d = S.clean({ kind: 'custom', text: `  ${'а'.repeat(80)} `, emoji: '🚗🚗🚗🚗🚗', until: T0 + MIN }, T0);
  assert.equal(d.kind, 'custom');
  assert.equal(d.text.length, 60);
  assert.equal(d.emoji, '🚗🚗🚗🚗');
  assert.equal(d.until, T0 + MIN);
  assert.equal(d.at, T0);
  assert.deepStrictEqual(Object.keys(d).sort(), ['at', 'emoji', 'kind', 'text', 'until']);
  assert.equal(S.clean({ kind: 'sleep' }, T0), null);
  assert.equal(S.clean({ kind: 'custom', text: ' ', emoji: '' }, T0), null);
  assert.equal(S.clean({ kind: 'dnd', until: T0 - MIN }, T0), null); // срок уже прошёл
  assert.equal(S.clean({ kind: 'dnd' }, T0).until, 0);
});

test('авто-статус: на созвоне, отошёл (10 минут без мыши и клавиатуры), в работе', () => {
  const pres = { where: 'board', lastActive: T0 - MIN, inputAt: T0 - 2 * MIN };
  assert.equal(S.autoOf(pres, T0), 'work');
  assert.equal(S.autoOf({ ...pres, inputAt: T0 - 11 * MIN }, T0), 'away');
  assert.equal(S.autoOf({ ...pres, callAt: T0 - 30 * 1000 }, T0), 'call');
  assert.equal(S.autoOf({ ...pres, callAt: T0 - 5 * MIN }, T0), 'work');
  // старая запись без inputAt — просто «в работе»
  assert.equal(S.autoOf({ where: 'board', lastActive: T0 - MIN }, T0), 'work');
  // давно не заходил — авто-статуса нет
  assert.equal(S.autoOf({ where: 'board', lastActive: T0 - 10 * MIN }, T0), null);
  assert.equal(S.autoOf({ where: 'lk', lkAt: T0 - MIN }, T0), null);
  assert.equal(S.autoOf(null, T0), null);
});

test('значок над человеком: свой статус важнее авто; «в работе» значка не даёт', () => {
  assert.equal(S.badge({ kind: 'dnd', until: 0 }, 'call', T0), '⛔ Не беспокоить');
  assert.equal(S.badge({ kind: 'lunch', until: new Date(2026, 11, 16, 14, 0).getTime() }, 'work', T0), '🍽️ Обед до 14:00');
  assert.equal(S.badge(null, 'call', T0), '📞 На созвоне');
  assert.equal(S.badge(null, 'away', T0), '💤 Отошёл');
  assert.equal(S.badge(null, 'work', T0), '');
  assert.equal(S.badge(null, null, T0), '');
});
