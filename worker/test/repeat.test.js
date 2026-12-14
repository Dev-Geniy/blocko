import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Server from '../src/repeat.js';

// Логика повтора на сайте (repeat.js) и на сервере (worker/src/repeat.js) должна совпадать
const Site = createRequire(import.meta.url)('../../repeat.js');

test('сервер и сайт считают повтор одинаково', () => {
  assert.deepEqual(Server.KINDS, Site.KINDS);
  const kinds = [...Site.KINDS, '', 'hourly'];
  const dues = ['', '2026-01-31', '2026-02-28', '2026-12-14', '2026-12-18', '2026-12-31', '2027-03-31'];
  const todays = ['2026-01-31', '2026-12-14', '2026-12-19', '2027-02-27'];
  for (const kind of kinds) for (const due of dues) for (const today of todays) for (const day of [null, 31, 15]) {
    const r = { kind, day };
    assert.equal(Server.next(r, due, today), Site.next(r, due, today), `${kind} ${due} ${today} ${day}`);
    assert.equal(Server.label(kind, due, day), Site.label(kind, due, day));
  }
  const cols = [{ id: 'a', name: 'Сделать' }, { id: 'b', name: 'Готово' }, { id: 'c', name: 'X', spaceId: 's' }];
  const card = { id: 'card_9', title: 'Счёт', dueDate: '2026-12-01', repeat: 'monthly', repeatDay: 31, checklist: [{ text: 'a', isCompleted: true }] };
  const now = new Date('2026-12-14T00:00:00Z');
  assert.deepEqual(Server.makeNext(card, cols, 'b', { today: '2026-12-14', now }), Site.makeNext(card, cols, 'b', { today: '2026-12-14', now }));
  for (const text of ['Планёрка каждый понедельник', 'Аренда 1-го числа', 'Почта по будням', 'Просто задача']) {
    assert.deepEqual(Server.parse(text, '2026-12-14'), Site.parse(text, '2026-12-14'));
  }
});
