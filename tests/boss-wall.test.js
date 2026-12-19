'use strict';
// Кабинет руководителя: стенды аналитики и логотип (city/boss-wall.js)
const test = require('node:test');
const assert = require('node:assert');
const B = require('../city/boss-wall.js');

const board = {
  title: 'Студия Луч',
  columns: [{ id: 'a', name: 'Сделать' }, { id: 'b', name: 'В работе' }, { id: 'c', name: 'Готово' }],
  users: { u1: { name: 'Анна' }, u2: { name: 'Борис' }, u3: { name: 'Вера' } },
  tags: [{ id: 't1', name: 'Дизайн' }, { id: 't2', name: 'Маркетинг' }],
};
const now = new Date(2026, 11, 17, 15, 0).getTime();
const day = 86400000;

test('сводка: в работе, выполнено за неделю, специалисты в работе из команды, просрочено', () => {
  const f = B.faces({ board, now, cards: [
    { columnId: 'a', title: 'Лендинг', dueDate: '2026-12-10', tags: ['tag_user_u1'] },
    { columnId: 'b', title: 'Баннер', dueDate: '2026-12-20', tags: ['tag_user_u1', 'tag_user_u2'] },
    { columnId: 'b', title: 'Пост', tags: ['tag_user_u2'] },
    { columnId: 'a', title: 'Архив', archived: true },
    { columnId: 'a', title: 'Опрос', type: 'poll' },
    { columnId: 'c', title: 'Сделано', updatedAt: now - day },
    { columnId: 'c', title: 'Давно', updatedAt: now - 9 * day },
  ] });
  assert.deepStrictEqual(f.summary, { doing: 2, open: 3, doneWeek: 1, overdue: 1, people: 2, team: 3 });
});

test('команда: направление по тегам, в работе, выполнено и в срок; выше — кто больше сделал', () => {
  const f = B.faces({ board, now, cards: [
    { columnId: 'b', tags: ['tag_user_u1', 't1'] },
    { columnId: 'c', tags: ['tag_user_u2', 't2'], dueDate: '2026-12-16', updatedAt: now - day },
    { columnId: 'c', tags: ['tag_user_u2', 't2', 't1'], dueDate: '2026-12-10', updatedAt: now - 2 * day },
    { columnId: 'c', tags: ['tag_user_u2'], updatedAt: { seconds: (now - 3600000) / 1000 } },
    { columnId: 'a', tags: ['tag_user_ghost'] },
  ] });
  assert.deepStrictEqual(f.team, [
    { name: 'Борис', area: 'Маркетинг', doing: 0, open: 0, done: 3, onTime: 50 },
    { name: 'Анна', area: 'Дизайн', doing: 1, open: 1, done: 0, onTime: null },
  ]);
});

test('план недели: текст обрезается, строки без маркеров', () => {
  const p = B.normPlan({ text: '- Запуск сайта\n\n• Найм дизайнера\r\n  * Отчёт', by: 'Яна', at: 5 });
  assert.deepStrictEqual(B.planLines(p.text), ['Запуск сайта', 'Найм дизайнера', 'Отчёт']);
  assert.equal(B.normPlan({ text: 'x'.repeat(900) }).text.length, B.PLAN_MAX);
  assert.deepStrictEqual(B.normPlan(null), { text: '', by: '', at: 0 });
  assert.deepStrictEqual(B.faces({ board: { ...board, weekPlan: { text: 'Релиз' } }, cards: [], now }).plan.text, 'Релиз');
});

test('логотип: название проекта и буквы; своя картинка только по https', () => {
  assert.deepStrictEqual(B.logoFace(board), { name: 'Студия Луч', mark: 'СЛ', img: '' });
  assert.equal(B.logoFace({ title: 'blocko', bossLogo: 'https://x.com/l.png' }).mark, 'BL');
  assert.equal(B.logoFace({ title: 'A', bossLogo: 'javascript:alert(1)' }).img, '');
  assert.equal(B.logoFace({}).name, 'Офис');
});

test('книга директора: только https, подпись по умолчанию — сайт, окно по умолчанию включено', () => {
  assert.deepStrictEqual(B.bookLink({}), { url: '', title: '', frame: true });
  assert.deepStrictEqual(B.bookLink({ bossBook: { url: 'https://www.bible.com/ru', frame: false } }), { url: 'https://www.bible.com/ru', title: 'bible.com', frame: false });
  assert.equal(B.bookLink({ bossBook: { url: 'javascript:alert(1)' } }).url, '');
  assert.equal(B.bookLink({ bossBook: { url: 'http://x.com' } }).url, '');
  assert.equal(B.bookLink({ bossBook: { url: 'https://x.com', title: '  Библия   онлайн ' } }).title, 'Библия онлайн');
});

test('логотип: без своей картинки для кабинета — логотип проекта с главной вместо букв', () => {
  assert.equal(B.logoFace({ title: 'A', look: { logo: 'https://x.com/p.png' } }).img, 'https://x.com/p.png');
  assert.equal(B.logoFace({ title: 'A', bossLogo: 'https://x.com/b.png', look: { logo: 'https://x.com/p.png' } }).img, 'https://x.com/b.png');
  assert.equal(B.logoFace({ title: 'A', look: { logo: 'data:image/png;base64,xx' } }).img, '');
});

test('часы на фасаде: своё время, двоеточие мигает, название по очереди только с галочкой', () => {
  const at = (h, m, s, ms = 0) => new Date(2026, 11, 19, h, m, s, ms).getTime();
  const f = B.clockFace({ title: 'Чернов Агентство' }, at(9, 5, 3, 100), false);
  assert.deepStrictEqual([f.kind, f.text, f.colon, f.a, f.alt], ['time', '09:05', true, 1, false]);
  assert.strictEqual(B.clockFace({}, at(9, 5, 3, 700), false).colon, false);
  assert.strictEqual(B.clockFace({}, at(21, 7, 0), true).text, '9:07');
  assert.strictEqual(B.clockFace({}, at(0, 30, 0), true).text, '12:30');
  // с галочкой: 24 секунды время, 6 — название, смена плавная
  const b = { title: '  Чернов   Агентство ', officeClock: { name: true } };
  const cyc = B.CLOCK.cycle, base = Math.ceil(at(10, 0, 0) / cyc) * cyc;
  const t1 = B.clockFace(b, base + 10000, false);
  assert.strictEqual(t1.kind, 'time'); assert.strictEqual(t1.a, 1);
  const n1 = B.clockFace(b, base + cyc - 3000, false);
  assert.deepStrictEqual([n1.kind, n1.text, n1.a], ['name', 'Чернов Агентство', 1]);
  assert.ok(B.clockFace(b, base + cyc - B.CLOCK.name + 100, false).a < 0.5, 'смена — через прозрачность');
  // без названия проекта — только время
  assert.strictEqual(B.clockFace({ officeClock: { name: true } }, base + cyc - 3000, false).kind, 'time');
});

test('новогоднее оформление: каждый год с 20 декабря по 15 января, руководитель может выключить; год — наступающий', () => {
  const at = (y, m, d, h = 12) => new Date(y, m, d, h).getTime();
  assert.strictEqual(B.newYearOn(null, at(2026, 11, 19, 23)), false);
  assert.strictEqual(B.newYearOn(null, at(2026, 11, 20, 0)), true);
  assert.strictEqual(B.newYearOn({}, at(2026, 11, 31)), true);
  assert.strictEqual(B.newYearOn({}, at(2027, 0, 1)), true);
  assert.strictEqual(B.newYearOn({}, at(2027, 0, 15, 23)), true);
  assert.strictEqual(B.newYearOn({}, at(2027, 0, 16, 0)), false);
  assert.strictEqual(B.newYearOn({}, at(2031, 11, 25)), true, 'и через годы');
  assert.strictEqual(B.newYearOn({ officeNewYear: false }, at(2026, 11, 25)), false);
  assert.strictEqual(B.newYearNumber(at(2026, 11, 20)), 2027);
  assert.strictEqual(B.newYearNumber(at(2027, 0, 10)), 2027);
  assert.strictEqual(B.newYearNumber(at(2027, 11, 21)), 2028);
});
