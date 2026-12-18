'use strict';
// Шапка офиса со шторками (city/city-drawers.js): node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const D = require('../city/city-drawers.js');

test('5 списков и 4 окна; горячие клавиши 1–5, N, B, K, P и пробел', () => {
  assert.deepStrictEqual(D.LISTS.map((l) => l.id), ['chat', 'online', 'team', 'mine', 'meetings']);
  assert.deepStrictEqual(D.TOOLS.map((t) => t.id), ['notes', 'bookmarks', 'calendar', 'slides']);
  assert.deepStrictEqual(D.keyAction({ code: 'Digit1' }), { type: 'list', id: 'chat' });
  assert.deepStrictEqual(D.keyAction({ code: 'Numpad5' }), { type: 'list', id: 'meetings' });
  assert.deepStrictEqual(D.keyAction({ code: 'KeyN' }), { type: 'tool', id: 'notes' });
  assert.deepStrictEqual(D.keyAction({ code: 'KeyB' }), { type: 'tool', id: 'bookmarks' });
  assert.deepStrictEqual(D.keyAction({ code: 'KeyK' }), { type: 'tool', id: 'calendar' });
  assert.deepStrictEqual(D.keyAction({ code: 'KeyP' }), { type: 'tool', id: 'slides' });
  assert.deepStrictEqual(D.keyAction({ code: 'Space' }), { type: 'space' });
  // с Ctrl, Cmd, Alt — это сочетания браузера, не наши
  assert.equal(D.keyAction({ code: 'KeyP', ctrlKey: true }), null);
  assert.equal(D.keyAction({ code: 'Digit2', metaKey: true }), null);
  assert.equal(D.keyAction({ code: 'KeyW' }), null);
});

test('в поле ввода пробел и буквы печатаются, а не управляют шапкой', () => {
  assert.equal(D.isTyping({ tagName: 'INPUT' }), true);
  assert.equal(D.isTyping({ tagName: 'TEXTAREA' }), true);
  assert.equal(D.isTyping({ tagName: 'SELECT' }), true);
  assert.equal(D.isTyping({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(D.isTyping({ tagName: 'BUTTON' }), false);
  assert.equal(D.isTyping(null), false);
});

test('шторки: открыть, рядом вторую, закрыть; на телефоне — только одна', () => {
  let st = D.normState(null);
  assert.deepStrictEqual(st, { open: [], pinned: [], widths: {} });
  st = D.toggle(st, 'chat');
  st = D.toggle(st, 'mine');
  assert.deepStrictEqual(st.open, ['chat', 'mine']);
  st = D.toggle(st, 'chat');
  assert.deepStrictEqual(st.open, ['mine']);
  assert.deepStrictEqual(D.toggle(st, 'online', { single: true }).open, ['online']);
  assert.deepStrictEqual(D.toggle(st, 'nope').open, ['mine']);
});

test('ширину шторки тянут мышью: от 260 до 560 пикселей', () => {
  let st = D.toggle(D.normState(null), 'chat');
  assert.equal(D.widthOf(st, 'chat'), D.W_DEF);
  st = D.setWidth(st, 'chat', 900);
  assert.equal(D.widthOf(st, 'chat'), D.W_MAX);
  st = D.setWidth(st, 'chat', 100);
  assert.equal(D.widthOf(st, 'chat'), D.W_MIN);
  st = D.setWidth(st, 'chat', 401.6);
  assert.equal(D.widthOf(st, 'chat'), 402);
});

test('пробел прячет всё, кроме шторок с булавкой; они остаются маленькими', () => {
  let st = D.toggle(D.toggle(D.normState(null), 'chat'), 'team');
  st = D.togglePin(st, 'chat');
  assert.deepStrictEqual(D.visible(st, false), [{ id: 'chat', compact: false }, { id: 'team', compact: false }]);
  assert.deepStrictEqual(D.visible(st, true), [{ id: 'chat', compact: true }]);
  // булавка только у открытой шторки; закрыли шторку — булавка снята
  assert.deepStrictEqual(D.togglePin(st, 'online').pinned, ['chat']);
  st = D.toggle(st, 'chat');
  assert.deepStrictEqual(st.pinned, []);
  assert.deepStrictEqual(D.visible(st, true), []);
});

test('что открыто и где — запоминается; испорченная запись не ломает офис', () => {
  const st = D.togglePin(D.setWidth(D.toggle(D.normState(null), 'meetings'), 'meetings', 300), 'meetings');
  const back = D.normState(JSON.parse(JSON.stringify(st)));
  assert.deepStrictEqual(back, st);
  assert.deepStrictEqual(D.normState({ open: ['chat', 'chat', 'evil', 5], pinned: ['team', 'chat'], widths: { chat: 'x', team: 9999, mine: 300 } }),
    { open: ['chat'], pinned: ['chat'], widths: { mine: 300 } });
  assert.deepStrictEqual(D.normState('мусор'), { open: [], pinned: [], widths: {} });
});

const board = {
  users: { me: { name: 'Аня' }, u2: { name: 'Борис' } },
  tags: [{ id: 'old', name: 'Аня' }],
  columns: [
    { id: 'todo', name: 'Сделать' }, { id: 'doing', name: 'В работе' }, { id: 'done', name: 'Готово' },
    { id: 'm1', name: 'Идеи', spaceId: 'mk' }, { id: 'm2', name: 'Опубликовано', spaceId: 'mk' },
  ],
};
const DAY = '2026-12-16';

test('день по местному времени, как в календаре Blocko', () => {
  assert.equal(D.dayKey(new Date(2026, 11, 6, 23, 59)), '2026-12-06');
});

test('«Задачи команды на сегодня»: срок сегодня и что сейчас в работе, без готовых и архива', () => {
  const cards = [
    { id: 'a', title: 'Лендинг', columnId: 'todo', dueDate: DAY, tags: ['tag_user_u2'], order: 2 },
    { id: 'b', title: 'Прайс', columnId: 'doing', order: 1 },
    { id: 'c', title: 'Отчёт', columnId: 'done', dueDate: DAY },
    { id: 'd', title: 'Пост', columnId: 'm2', dueDate: `${DAY}T15:00` }, // последняя колонка вкладки — готово
    { id: 'e', title: 'Старое', columnId: 'todo', dueDate: DAY, archived: true },
    { id: 'f', title: 'Завтра', columnId: 'todo', dueDate: '2026-12-17' },
    { id: 'g', title: 'Баннер', columnId: 'doing', dueDate: `${DAY}T10:00`, order: 0 },
  ];
  const t = D.teamToday(board, cards, DAY);
  assert.deepStrictEqual(t.due.map((c) => c.id), ['g', 'a']);
  assert.deepStrictEqual(t.due[1].people, ['Борис']);
  assert.deepStrictEqual(t.doing.map((c) => c.id), ['b']); // «Баннер» уже в списке со сроком
  assert.equal(t.count, 3);
  assert.deepStrictEqual(D.teamToday({}, null, DAY), { due: [], doing: [], count: 0 });
});

test('«Мои задачи»: мои по тегу (и по старому тегу с именем), сначала просроченные и сегодняшние', () => {
  const cards = [
    { id: '1', title: 'Без срока', columnId: 'todo', tags: ['tag_user_me'] },
    { id: '2', title: 'Сегодня', columnId: 'doing', tags: ['old'], dueDate: DAY },
    { id: '3', title: 'Вчера', columnId: 'todo', tags: ['tag_user_me'], dueDate: '2026-12-15' },
    { id: '4', title: 'Чужая', columnId: 'todo', tags: ['tag_user_u2'], dueDate: DAY },
    { id: '5', title: 'Готово', columnId: 'done', tags: ['tag_user_me'], dueDate: DAY },
    { id: '6', title: 'Потом', columnId: 'todo', tags: ['tag_user_me'], dueDate: '2026-12-20' },
  ];
  const m = D.mineOf(board, cards, 'me', 'Аня', DAY);
  assert.deepStrictEqual(m.map((c) => [c.id, c.when]), [['3', 'overdue'], ['2', 'today'], ['6', 'later'], ['1', '']]);
  assert.equal(D.mineCount(m), 2); // на кнопке — просроченные и на сегодня
  assert.equal(m[1].col, 'В работе');
});

test('«Встречи сегодня»: из Планера, по времени; прошедшие отмечены и не считаются', () => {
  const items = [
    { id: 'x', title: 'Созвон', date: DAY, timeStart: '15:00', timeEnd: '15:30' },
    { id: 'y', title: 'Планёрка', date: DAY, timeStart: '09:30', timeEnd: '10:00' },
    { id: 'z', title: 'Завтра', date: '2026-12-17', timeStart: '09:00', timeEnd: '10:00' },
    { id: 'w', title: 'Обед', date: DAY, timeStart: '13:00', timeEnd: '14:00' },
    null,
  ];
  const m = D.meetingsToday(items, DAY, 13 * 60 + 15);
  assert.deepStrictEqual(m.map((x) => [x.id, x.state]), [['y', 'past'], ['w', 'now'], ['x', 'next']]);
  assert.equal(D.meetingsCount(m), 2);
  assert.deepStrictEqual(D.meetingsToday(undefined, DAY, 0), []);
});

test('непрочитанные в чате — как в проекте: позже отметки «прочитано» и не мои', () => {
  const msgs = [{ ts: 100, uid: 'u2' }, { ts: 200, uid: 'me' }, { ts: 300, uid: 'u2' }, { ts: 0, uid: 'u2' }];
  assert.equal(D.unread(msgs, 150, 'me'), 1);
  assert.equal(D.unread(msgs, 0, 'me'), 2);
  assert.equal(D.unread([], 0, 'me'), 0);
});

test('упоминания в сообщении — как в чате проекта', () => {
  assert.deepStrictEqual(D.mentionsIn('Привет, @Борис и @Аня', board.users, 'me'), ['u2']);
  assert.deepStrictEqual(D.mentionsIn('без упоминаний', board.users, 'me'), []);
});

test('закладки: только http(s), адрес без схемы дополняется, не больше 50', () => {
  let r = D.addLink([], 'Сайт', 'example.com/a');
  assert.equal(r.error, '');
  assert.deepStrictEqual(r.list, [{ title: 'Сайт', url: 'https://example.com/a' }]);
  r = D.addLink(r.list, '', 'https://docs.example.org');
  assert.deepStrictEqual(r.list[1], { title: 'docs.example.org', url: 'https://docs.example.org/' });
  assert.ok(D.addLink([], 'x', 'javascript:alert(1)').error);
  assert.ok(D.addLink([], 'x', '').error);
  const full = Array.from({ length: 50 }, (_, i) => ({ title: `${i}`, url: `https://a.example/${i}` }));
  assert.ok(D.addLink(full, 'x', 'https://b.example').error);
  assert.deepStrictEqual(D.normLinks([{ title: 'ok', url: 'https://a.example/' }, { title: 'bad', url: 'data:text/html,1' }, 'x']), [{ title: 'ok', url: 'https://a.example/' }]);
});

test('заметки-листочки: одной строкой, заголовок и текст, старые заметки — один листочек', () => {
  assert.deepStrictEqual(D.parseNotes(''), []);
  assert.deepStrictEqual(D.parseNotes('Купить молоко\nи хлеб'), [{ title: 'Купить молоко', text: 'и хлеб' }]);
  const list = [{ title: 'План', text: '  • раз\n  • два' }, { title: 'Идея', text: '' }, { title: '', text: '' }];
  const s = D.joinNotes(list);
  assert.ok(s.includes(D.NOTE_SEP));
  assert.deepStrictEqual(D.parseNotes(s), [{ title: 'План', text: '  • раз\n  • два' }, { title: 'Идея', text: '' }]);
  assert.ok(!D.joinNotes([{ title: 'a', text: 'x\n━━━\ny' }]).includes('x\n━━━'), 'разделитель внутри текста не ломает листочки');
  assert.equal(D.noteTitle({ title: '', text: '\n  • позвонить' }), 'позвонить');
  assert.equal(D.noteTitle({}), 'Без названия');
});

test('список через «+»: плюс в начале строки становится точкой с отступом, Enter продолжает список', () => {
  assert.deepStrictEqual(D.bulletize('+ хлеб', 6), { text: '  • хлеб', caret: 8 });
  assert.deepStrictEqual(D.bulletize('a\n+ b\nc+ d', 0).text, 'a\n  • b\nc+ d');
  assert.equal(D.bulletize('+без пробела').text, '+без пробела');
  const e = D.bulletEnter('  • хлеб', 8);
  assert.deepStrictEqual(e, { text: '  • хлеб\n  • ', caret: 13 });
  assert.deepStrictEqual(D.bulletEnter('  • хлеб\n  • ', 13), { text: '  • хлеб\n', caret: 9 });
  assert.equal(D.bulletEnter('просто текст', 5), null);
});

test('ярлык закладки: сайт, буква и постоянный цвет', () => {
  const f = D.linkFace({ title: 'Figma', url: 'https://www.figma.com/files' });
  assert.equal(f.host, 'figma.com');
  assert.equal(f.letter, 'F');
  assert.equal(f.hue, D.linkFace({ title: 'x', url: 'https://figma.com' }).hue);
});

test('большой экран: ссылка YouTube и безопасные настройки', () => {
  assert.strictEqual(D.ytId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10'), 'dQw4w9WgXcQ');
  assert.strictEqual(D.ytId('youtu.be/dQw4w9WgXcQ?si=x'), 'dQw4w9WgXcQ');
  assert.strictEqual(D.ytId('https://youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.strictEqual(D.ytId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.strictEqual(D.ytId('https://evil.com/watch?v=dQw4w9WgXcQ'), '');
  assert.strictEqual(D.ytId('javascript:alert(1)'), '');
  assert.deepStrictEqual(D.normScreen(null), { mode: 'board', image: '', video: '' });
  assert.deepStrictEqual(D.normScreen({ mode: 'video', video: 'https://youtu.be/dQw4w9WgXcQ' }), { mode: 'video', image: '', video: 'dQw4w9WgXcQ' });
  assert.strictEqual(D.normScreen({ mode: 'banner', image: 'http://x.com/a.png' }).mode, 'board');
  // релакс-экран: свой ролик или горящий камин по умолчанию
  assert.strictEqual(D.RELAX_VIDEOS[0].id, '-GJepBlWjKc');
  assert.strictEqual(D.relaxVideo(null), D.RELAX_VIDEOS[0].id);
  assert.strictEqual(D.relaxVideo({ video: 'https://youtu.be/dQw4w9WgXcQ' }), 'dQw4w9WgXcQ');
  assert.strictEqual(D.relaxVideo({ video: 'javascript:1' }), D.RELAX_VIDEOS[0].id);
  assert.strictEqual(D.normScreen({ mode: 'banner', image: 'https://i.ibb.co/a.png' }).mode, 'banner');
  assert.strictEqual(D.normScreen({ mode: 'banner', image: 'https://x.com/a.png"onerror=1' }).mode, 'board');
  assert.ok(D.ytEmbed('dQw4w9WgXcQ').includes('loop=1&playlist=dQw4w9WgXcQ'));
});

test('плазма руководителя: слайды, список роликов, показатели', () => {
  const P = D.normPlasma(null);
  assert.strictEqual(P.mode, 'board');
  assert.deepStrictEqual(P.videos, []);
  assert.ok(P.stats.includes('doing') && P.stats.length > 3);
  // старый формат: video — первый ролик
  assert.deepStrictEqual(D.normPlasma({ mode: 'video', video: 'https://youtu.be/dQw4w9WgXcQ' }).videos, ['dQw4w9WgXcQ']);
  // баннер без картинки остаётся слайдом-заготовкой
  assert.strictEqual(D.normPlasma({ mode: 'banner' }).mode, 'banner');
  assert.strictEqual(D.normPlasma({ mode: 'evil' }).mode, 'board');
  const v = D.normPlasma({ mode: 'video', videos: ['dQw4w9WgXcQ', 'https://youtu.be/jfKfPfyJRdk', 'dQw4w9WgXcQ', 'javascript:1'] });
  assert.deepStrictEqual(v.videos, ['dQw4w9WgXcQ', 'jfKfPfyJRdk']);
  assert.strictEqual(v.video, 'dQw4w9WgXcQ');
  assert.strictEqual(D.normPlasma({ videos: Array.from({ length: 30 }, (_, i) => `abcdefghi${String(i).padStart(2, '0')}`) }).videos.length, D.VIDEOS_MAX);
  assert.deepStrictEqual(D.normPlasma({ stats: ['team', 'hack', 'doing'] }).stats, ['doing', 'team']);
  assert.deepStrictEqual(D.normPlasma({ stats: [] }).stats, []);
  assert.strictEqual(D.normPlasma({ image: 'http://x.com/a.png' }).image, '');
  assert.strictEqual(D.plasmaStep('board', 1), 'banner');
  assert.strictEqual(D.plasmaStep('stats', 1), 'board');
  assert.strictEqual(D.plasmaStep('board', -1), 'stats');
  assert.ok(D.ytEmbed('dQw4w9WgXcQ', ['dQw4w9WgXcQ', 'jfKfPfyJRdk']).includes('playlist=dQw4w9WgXcQ,jfKfPfyJRdk'));
});
