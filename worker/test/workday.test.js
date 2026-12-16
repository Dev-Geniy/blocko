// Начало дня и отчёт за день: отчёт сотрудника уходит руководителю в Telegram, если он это включил.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';
import { buildDayReport } from '../src/workday.js';

const KEY = '2026-12-16';
const at = (h, m = 0) => Date.UTC(2026, 11, 16, h - 2, m); // время по Киеву (UTC+2)

function tgSetup() {
  const tg = [];
  const t = setup({ extraFetch: (url, init) => {
    if (/^https:\/\/api\.telegram\.org\/bot[^/]+\/sendMessage$/.test(url)) { tg.push(JSON.parse(init.body)); return new Response('{"ok":true,"result":{}}'); }
    return null;
  } });
  t.env.TELEGRAM_BOT_TOKEN = '123:abc';
  t.g.put('boards/b1', {
    owner: 'u1', members: ['u1', 'u2'], title: 'Ремонт', dayReportsTg: true,
    users: { u1: { name: 'Анна', role: 'owner' }, u2: { name: 'Борис', role: 'editor' } },
  });
  t.g.put('reminders/u1', { tg: { chatId: 77 } });
  t.g.put(`boards/b1/days/u2_${KEY}`, {
    uid: 'u2', date: KEY, startAt: at(9, 5), endAt: at(18, 10),
    report: { done: '• Смета\n• Замер кухни', next: 'Закупка плитки', blockers: '' }, doneCount: 2,
  });
  return { t, tg };
}

test('отчёт за день уходит руководителю в Telegram один раз', async () => {
  const { t, tg } = tgSetup();
  const r = await t.call('dayReportSend', { boardId: 'b1', date: KEY }, 'u2');
  assert.deepEqual(r.body.result, { sent: true });
  assert.equal(tg.length, 1);
  assert.equal(tg[0].chat_id, '77');
  assert.match(tg[0].text, /Борис/);
  assert.match(tg[0].text, /09:05–18:10/);
  assert.match(tg[0].text, /Замер кухни/);
  assert.match(tg[0].text, /Закупка плитки/);
  assert.doesNotMatch(tg[0].text, /Мешает/); // пустое поле не печатаем
  assert.equal(tg[0].disable_notification, undefined);
  assert.ok(t.g.read(`boards/b1/days/u2_${KEY}`).tgAt > 0);
  const again = await t.call('dayReportSend', { boardId: 'b1', date: KEY }, 'u2');
  assert.deepEqual(again.body.result, { sent: false, already: true });
  assert.equal(tg.length, 1);
});

test('отчёт: выключено у руководителя, свой отчёт руководителя, день не закончен', async () => {
  const { t, tg } = tgSetup();
  t.g.put('boards/b1', { ...t.g.read('boards/b1'), dayReportsTg: false });
  assert.deepEqual((await t.call('dayReportSend', { boardId: 'b1', date: KEY }, 'u2')).body.result, { sent: false, off: true });
  t.g.put('boards/b1', { ...t.g.read('boards/b1'), dayReportsTg: true });
  t.g.put(`boards/b1/days/u1_${KEY}`, { uid: 'u1', date: KEY, startAt: at(9), endAt: at(18), report: { done: 'x' } });
  assert.deepEqual((await t.call('dayReportSend', { boardId: 'b1', date: KEY }, 'u1')).body.result, { sent: false, self: true });
  t.g.put(`boards/b1/days/u2_${KEY}`, { uid: 'u2', date: KEY, startAt: at(9), endAt: 0 });
  assert.deepEqual((await t.call('dayReportSend', { boardId: 'b1', date: KEY }, 'u2')).body.result, { sent: false, notEnded: true });
  t.g.put('reminders/u1', {});
  t.g.put(`boards/b1/days/u2_${KEY}`, { uid: 'u2', date: KEY, startAt: at(9), endAt: at(17) });
  assert.deepEqual((await t.call('dayReportSend', { boardId: 'b1', date: KEY }, 'u2')).body.result, { sent: false, noTelegram: true });
  assert.equal(tg.length, 0);
});

test('отчёт: чужой проект и плохие данные отклоняются', async () => {
  const { t } = tgSetup();
  assert.equal((await t.call('dayReportSend', { boardId: 'b1', date: KEY }, 'u9')).body.error.status, 'permission-denied');
  assert.equal((await t.call('dayReportSend', { boardId: 'b1', date: '16.12' }, 'u2')).body.error.status, 'invalid-argument');
  assert.equal((await t.call('dayReportSend', { boardId: '../x', date: KEY }, 'u2')).body.error.status, 'invalid-argument');
});

test('отчёт: у руководителя «Не беспокоить» — приходит без звука; без отчёта — коротко', async () => {
  const { t, tg } = tgSetup();
  t.g.put('statuses/u1', { kind: 'dnd', until: 0, at: Date.now() });
  t.g.put(`boards/b1/days/u2_${KEY}`, { uid: 'u2', date: KEY, startAt: at(9), endAt: at(17, 30), skipped: true });
  const r = await t.call('dayReportSend', { boardId: 'b1', date: KEY }, 'u2');
  assert.deepEqual(r.body.result, { sent: true });
  assert.equal(tg[0].disable_notification, true);
  assert.match(tg[0].text, /без отчёта/);
});

test('текст отчёта: длительность, экранирование и ссылка на отчёты', () => {
  const m = buildDayReport({
    name: 'Ира <b>', boardTitle: 'Ремонт', boardId: 'b1', tz: 'Europe/Kiev',
    day: { date: KEY, startAt: at(9), endAt: at(17, 45), report: { done: 'Задача', next: '', blockers: 'Нет доступа к почте' } },
  });
  assert.match(m.title, /Ира/);
  assert.match(m.body, /8 ч 45 мин/);
  assert.match(m.body, /Мешает:\nНет доступа к почте/);
  assert.equal(m.url, 'index.html?dayReports=b1');
});

test('текст отчёта: часы без обеда и перерывов', () => {
  const m = buildDayReport({
    name: 'Ира', boardTitle: 'Ремонт', boardId: 'b1', tz: 'Europe/Kiev',
    day: { date: KEY, startAt: at(9), endAt: at(18), breaks: [{ kind: 'lunch', from: at(13), to: at(14) }, { kind: 'break', from: at(16), to: 0 }, { kind: 'break', from: at(7), to: at(8) }], report: {} },
  });
  // 9 ч минус обед 1 ч и открытый до конца дня перерыв 2 ч; перерыв до начала дня не считается
  assert.match(m.body, /День: \d\d:\d\d–\d\d:\d\d \(6 ч работы, перерывы 3 ч\)/);
});
