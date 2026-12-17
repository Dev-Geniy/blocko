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
