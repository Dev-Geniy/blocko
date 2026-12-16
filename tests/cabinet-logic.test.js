'use strict';
// Вещи на стене своего кабинета и «Обустроить кабинет» (city/cabinet-logic.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const C = require('../city/cabinet-logic.js');

test('листочки на стене — это те же заметки из окна «Заметки»: по строкам, пустые пропускаются', () => {
  const s = C.stickersOf('Позвонить Ане\n\n  Купить кофе  \n- отчёт до пятницы\n\nидея: лендинг\nещё одна');
  assert.deepStrictEqual(s.items, ['Позвонить Ане', 'Купить кофе', 'отчёт до пятницы', 'идея: лендинг']);
  assert.equal(s.more, 1);
  assert.deepStrictEqual(C.stickersOf('').items, []);
  assert.deepStrictEqual(C.stickersOf(null).items, []);
  // длинная строка обрезается, чтобы влезла на листочек
  const long = C.stickersOf('а'.repeat(200)).items[0];
  assert.ok(long.length <= 60 && long.endsWith('…'));
  // маркеры списков и галочки не нужны на листочке
  assert.deepStrictEqual(C.stickersOf('* раз\n• два\n[ ] три\n1. четыре', 6).items, ['раз', 'два', 'три', 'четыре']);
});

test('календарь на стене: месяц с понедельника, сегодня отмечено', () => {
  const f = C.calendarFace(new Date(2026, 11, 16)); // 16 декабря 2026, среда
  assert.equal(f.title, 'Декабрь 2026');
  assert.deepStrictEqual(f.head, ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']);
  assert.deepStrictEqual(f.weeks[0], [null, 1, 2, 3, 4, 5, 6]); // 1 декабря 2026 — вторник
  assert.equal(f.today, 16);
  assert.equal(f.weeks.flat().filter(Boolean).length, 31);
  assert.ok(f.weeks.every((w) => w.length === 7));
  assert.equal(C.calendarFace(new Date(2026, 1, 1)).weeks[0][6], 1, 'февраль 2026 начинается в воскресенье');
});

test('доска «Мои задачи» на стене: те же задачи, что в шторке, просроченные и на сегодня сверху', () => {
  const list = [
    { id: 'a', title: 'Сверстать лендинг', when: 'overdue' }, { id: 'b', title: 'Созвон с клиентом', when: 'today' },
    { id: 'c', title: 'x'.repeat(90), when: 'later' }, { id: 'd', title: '', when: '' }, { id: 'e', title: 'Пятая', when: '' }, { id: 'f', title: 'Шестая', when: '' },
  ];
  const f = C.tasksFace(list, 5);
  assert.equal(f.items.length, 5);
  assert.deepStrictEqual(f.items.map((t) => t.id), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(f.items[0].mark, 'Просрочено');
  assert.equal(f.items[1].mark, 'Сегодня');
  assert.ok(f.items[2].title.length <= 48);
  assert.equal(f.items[3].title, 'Без названия');
  assert.equal(f.more, 1);
  assert.equal(f.urgent, 2);
  assert.deepStrictEqual(C.tasksFace(null).items, []);
});

test('часы рабочего дня: время, а под ним — сколько отработано сегодня (тот же учёт времени)', () => {
  const now = new Date(2026, 11, 16, 14, 5).getTime();
  assert.deepStrictEqual(C.clockFace(now, null), { time: '14:05', line: 'День не начат', on: false });
  const on = C.clockFace(now, { state: 'on', ms: (2 * 60 + 30) * 60000 });
  assert.deepStrictEqual(on, { time: '14:05', line: 'Сегодня 2 ч 30 мин', on: true });
  assert.equal(C.clockFace(now, { state: 'ended', ms: 8 * 3600000 }).line, 'День закончен · 8 ч');
  assert.equal(C.clockFace(now, { state: 'on', ms: 40 * 60000 }).line, 'Сегодня 40 мин');
});

test('«Обустроить кабинет»: только из списка, чужое — по умолчанию, картинка своя — до 200 КБ', () => {
  assert.deepStrictEqual(C.normCabinet(null), C.DEF);
  const ok = C.normCabinet({ light: 'cool', bright: 5, wall: 'sage', mat: 'wood', set: 'loft', pic: 'sea', extra: 1 });
  assert.deepStrictEqual(ok, { light: 'cool', bright: 5, wall: 'sage', mat: 'wood', set: 'loft', pic: 'sea', picData: '' });
  const bad = C.normCabinet({ light: 'disco', bright: 'много', wall: '#f00', mat: 'gold', set: 'x', pic: 'http://evil' });
  assert.deepStrictEqual(bad, C.DEF);
  assert.equal(C.normCabinet({ bright: 0 }).bright, 1);
  assert.equal(C.normCabinet({ bright: 99 }).bright, 5);
  const pic = `data:image/jpeg;base64,${'A'.repeat(100)}`;
  assert.equal(C.normCabinet({ pic: 'own', picData: pic }).picData, pic);
  assert.equal(C.normCabinet({ pic: 'own', picData: 'javascript:alert(1)' }).pic, C.DEF.pic, 'своя картинка без файла — картина по умолчанию');
  assert.equal(C.normCabinet({ pic: 'own', picData: `data:image/png;base64,${'A'.repeat(210000)}` }).pic, C.DEF.pic);
  // в каждом списке есть название для экрана и цвет
  for (const k of ['LIGHTS', 'WALLS', 'MATERIALS', 'SETS', 'PICTURES']) {
    assert.ok(C[k].length >= 3, k);
    for (const it of C[k]) assert.ok(it.id && it.name, `${k}: ${it.id}`);
  }
  assert.ok(C.PICTURES.some((p) => p.id === C.DEF.pic));
});

test('свет кабинета: цвет и сила из настроек', () => {
  const warm = C.lightOf({ light: 'warm', bright: 3 });
  const cool = C.lightOf({ light: 'cool', bright: 5 });
  assert.ok(typeof warm.color === 'number' && warm.color !== cool.color);
  assert.ok(cool.intensity > warm.intensity);
  assert.ok(C.lightOf({ light: 'warm', bright: 1 }).intensity > 0);
});
