'use strict';
// Запланированные созвоны (city/meet-logic.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const load = () => import('../city/meet-logic.js');
const TZ = 'Europe/Kyiv';

test('время по часовому поясу и переход на летнее время', async () => {
  const M = await load();
  const ms = M.zonedMs(2026, 12, 18, 15, 0, TZ);
  assert.strictEqual(new Date(ms).toISOString(), '2026-12-18T13:00:00.000Z');
  const summer = M.zonedMs(2027, 6, 1, 15, 0, TZ);
  assert.strictEqual(new Date(summer).toISOString(), '2027-06-01T12:00:00.000Z');
  assert.strictEqual(M.whenText(ms, TZ), 'пт, 18 дек, 15:00');
});

test('повторы: каждый день, по будням, каждую неделю — по местным часам', async () => {
  const M = await load();
  const at = M.zonedMs(2027, 3, 26, 9, 30, TZ); // пятница, до перехода на летнее
  const day = 864e5;
  const daily = M.occurrences({ title: 'Планёрка', at, repeat: 'daily', tz: TZ }, at, at + 3.5 * day);
  assert.strictEqual(daily.length, 4);
  // 28 марта переход: местное время остаётся 9:30
  for (const s of daily) { const p = M.localParts(s, TZ); assert.deepStrictEqual([p.h, p.mi], [9, 30]); }
  const wd = M.occurrences({ title: 'П', at, repeat: 'weekdays', tz: TZ }, at, at + 6.5 * day);
  assert.deepStrictEqual(wd.map((s) => M.localParts(s, TZ).wd), [5, 1, 2, 3, 4]);
  const wk = M.occurrences({ title: 'П', at, repeat: 'weekly', tz: TZ }, at, at + 22 * day);
  assert.strictEqual(wk.length, 4);
  assert.deepStrictEqual(M.occurrences({ title: 'Раз', at, tz: TZ }, at + 1, at + day), []);
});

test('ближайший, «можно присоединиться» и что разослать', async () => {
  const M = await load();
  const at = M.zonedMs(2026, 12, 18, 15, 0, TZ);
  const m = { title: 'Созвон', at, dur: 30, tz: TZ };
  assert.strictEqual(M.nextStart(m, at - 3600e3), at);
  assert.strictEqual(M.nextStart(m, at + 10 * 60e3), at); // идёт
  assert.strictEqual(M.nextStart(m, at + 31 * 60e3), 0); // прошёл
  assert.strictEqual(M.joinable(m, at - 11 * 60e3), false);
  assert.strictEqual(M.joinable(m, at - 9 * 60e3), true);
  const t1 = M.meetTick({ a: m }, {}, at - 20 * 60e3);
  assert.strictEqual(t1.fire.length, 0);
  assert.strictEqual(t1.next, at - 10 * 60e3);
  const t2 = M.meetTick({ a: m }, {}, at - 10 * 60e3);
  assert.deepStrictEqual(t2.fire.map((f) => f.kind), ['soon']);
  assert.strictEqual(t2.next, at);
  const t3 = M.meetTick({ a: m }, { [t2.fire[0].key]: 1 }, at + 1000);
  assert.deepStrictEqual(t3.fire.map((f) => f.kind), ['start']);
  // проспали больше 15 минут — не шлём
  assert.strictEqual(M.meetTick({ a: m }, {}, at + 20 * 60e3).fire.length, 0);
});

test('проверка ввода и кого позвали', async () => {
  const M = await load();
  assert.strictEqual(M.normMeet({ title: '', at: 1 }), null);
  const n = M.normMeet({ title: ' Демо  ', at: 1700000012345, dur: 9999, repeat: 'yearly', invite: ['u1', 'u1', 'bad id'], tz: 'Mars/Base', room: 'x' });
  assert.deepStrictEqual(n, { title: 'Демо', at: 1700000040000, dur: 480, repeat: '', invite: ['u1'], tz: 'Europe/Kyiv', room: 'meeting' });
  const board = { owner: 'u1', members: ['u1', 'u2', 'u3'] };
  assert.deepStrictEqual(M.inviteesOf({ invite: [] }, board, 'u1'), ['u2', 'u3']);
  assert.deepStrictEqual(M.inviteesOf({ invite: ['u3', 'zz'] }, board, 'u1'), ['u3']);
});
