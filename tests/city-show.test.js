const test = require('node:test');
const assert = require('node:assert');
const SH = require('../city/city-show.js');

test('показ: комната по зоне, на экране — кто начал позже', () => {
  assert.strictEqual(SH.roomOfZone('meeting'), 'meeting');
  assert.strictEqual(SH.roomOfZone('c0'), null);
  const shows = new Map([
    ['a', { room: 'meeting', kind: 'screen', sid: 's1', at: 10 }],
    ['b', { room: 'meeting', kind: 'cam', sid: 's2', at: 20 }],
    ['c', { room: 'hall', kind: 'screen', sid: 's3', at: 30 }],
    ['d', { room: 'meeting', kind: '', sid: null, at: 40 }],
  ]);
  assert.strictEqual(SH.current(shows, 'meeting').uid, 'b');
  assert.strictEqual(SH.current(shows, 'hall').uid, 'c');
  assert.strictEqual(SH.current(new Map(), 'meeting'), null);
});

test('запись: кто пишет, плашка, чьи голоса пишутся', () => {
  const recs = new Map([['b', { room: 'meeting', at: 5 }], ['a', { room: 'meeting', at: 2 }], ['c', { room: 'hall', at: 1 }]]);
  assert.deepStrictEqual(SH.recorders(recs, 'meeting'), ['a', 'b']);
  assert.strictEqual(SH.recLabel(['Аня']), 'Идёт запись: Аня');
  assert.strictEqual(SH.recLabel(['Аня', 'Борис']), 'Идёт запись: пишут 2 человека');
  assert.strictEqual(SH.recLabel(['1', '2', '3', '4', '5']), 'Идёт запись: пишут 5 человек');
  assert.strictEqual(SH.recLabel([]), '');
  const no = new Map([['b', { room: 'meeting' }], ['c', { room: 'hall' }]]);
  assert.deepStrictEqual(SH.recordable(['a', 'b', 'c'], no, 'meeting'), ['a', 'c']);
  assert.strictEqual(SH.fileName('Планёрка', new Date(2026, 11, 17, 9, 5).getTime()), 'Планёрка 2026-12-17 09-05.webm');
});

test('планёрка: порядок, очередь с таймером, следующий, итог в чат', () => {
  const T = 1_000_000;
  const order = SH.standupOrder(['b', 'a', 'c', 'a'], 'a');
  assert.deepStrictEqual(order, ['a', 'b', 'c']);
  let st = { host: 'a', order, cur: 0, dur: 120, at: T, ended: false, notes: {} };
  let t = SH.standupTurn(st, T + 30_000);
  assert.deepStrictEqual([t.uid, t.left, t.over, t.next, t.n], ['a', 90, false, 'b', 3]);
  assert.strictEqual(SH.standupTurn(st, T + 130_000).over, true);
  assert.strictEqual(SH.mmss(-15), '+0:15');
  assert.strictEqual(SH.mmss(95), '1:35');
  st = SH.standupNext(st, T + 60_000);
  assert.strictEqual(SH.standupTurn(st, T + 60_000).uid, 'b');
  st = SH.standupNext(SH.standupNext(st, T + 70_000), T + 80_000);
  assert.strictEqual(st.ended, true);
  assert.strictEqual(SH.standupTurn(st, T + 80_000), null);
  assert.strictEqual(SH.standupLive({ ...st, ended: false, cur: 0 }, T + 80_000 + SH.STALE + 1), false);
  assert.deepStrictEqual(SH.todayLines('- Созвон с клиентом\n\n2) Отчёт\n• Макет'), ['Созвон с клиентом', 'Отчёт', 'Макет']);
  st.notes = { a: { did: 'Лендинг', today: 'Отчёт\nМакет', block: '' }, b: { block: 'Нет доступа к CRM' } };
  const text = SH.standupSummary(st, (u) => ({ a: 'Аня', b: 'Борис', c: 'Вика' }[u]), '17 дек');
  assert.match(text, /^📋 Итоги планёрки, 17 дек/);
  assert.match(text, /• Аня — сделано: Лендинг\. сегодня: Отчёт; Макет/);
  assert.match(text, /• Вика: без итогов/);
  assert.match(text, /Нужна помощь: Борис/);
});

test('разговор: кто говорит и раскладка экрана', () => {
  const B = require('../city/city-show.js');
  let st = B.pickSpeaker({ a: 0.1, b: 0.01 }, null, 1000);
  assert.equal(st.uid, 'a');
  // b заговорил громче, но a только что начал — картинка не прыгает
  st = B.pickSpeaker({ a: 0.05, b: 0.2 }, st, 1500);
  assert.equal(st.uid, 'a');
  st = B.pickSpeaker({ a: 0.0, b: 0.2 }, st, 1600);
  assert.equal(st.uid, 'b');
  // все молчат — последний говоривший остаётся
  assert.equal(B.pickSpeaker({}, st, 9000).uid, 'b');
  assert.equal(B.pickSpeaker({}, null, 9000), null);
  // презентация крупно, камеры столбиком справа
  let L = B.stageLayout({ W: 1280, H: 720, present: true, speaker: 'a', faces: ['a', 'b'] });
  assert.deepEqual(L.map((t) => t.kind), ['present', 'person', 'person']);
  assert.ok(L[0].x + L[0].w <= L[1].x, 'показ не закрывает камеры');
  for (const t of L) assert.ok(t.x >= 0 && t.x + t.w <= 1280 && t.y >= 0 && t.y + t.h <= 720);
  // без презентации: все камеры квадратиками одного размера, говорящий первый и с рамкой
  L = B.stageLayout({ W: 1280, H: 720, present: false, speaker: 'b', faces: ['a', 'b', 'c'] });
  assert.equal(L[0].uid, 'b'); assert.equal(L[0].talk, true);
  assert.deepEqual(L.slice(1).map((t) => t.uid), ['a', 'c']);
  assert.ok(L.every((t) => t.w === L[0].w && t.h === L[0].h));
  for (const t of L) assert.ok(t.x >= 0 && t.x + t.w <= 1280 && t.y >= 0 && t.y + t.h <= 720);
  // плитки не перекрываются, даже когда камер много
  L = B.stageLayout({ W: 1280, H: 720, present: false, speaker: null, faces: Array.from({ length: 10 }, (_, i) => `u${i}`) });
  assert.equal(L.length, 10);
  for (const a of L) for (const b of L) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  assert.deepEqual(B.stageLayout({ W: 1280, H: 720, present: false, speaker: null, faces: [] }), []);
  const f = B.fitRect(1920, 1080, { x: 0, y: 0, w: 100, h: 100 }, true);
  assert.ok(f.w >= 100 && f.h >= 100);
});

test('разговор: при показе без говорящего справа первая камера', () => {
  const B = require('../city/city-show.js');
  const L = B.stageLayout({ W: 1280, H: 720, present: true, speaker: null, faces: ['x'] });
  assert.equal(L[1].uid, 'x'); assert.equal(L[1].talk, false);
  assert.equal(B.stageLayout({ W: 1280, H: 720, present: true, speaker: null, faces: [] }).length, 1);
});
