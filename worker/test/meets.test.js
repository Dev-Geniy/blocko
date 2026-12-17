// Запланированные созвоны: сохранение, права, чат и будильник «за 10 минут» / «начался»
import test from 'node:test';
import assert from 'node:assert/strict';
import { saveMeet, deleteMeet, meetsAlarm, buildMeetMessage, listMeets } from '../src/meets.js';
import { zonedMs } from '../../city/meet-logic.js';

function fakeDb(board) {
  const docs = new Map([['boards/b1', board]]);
  return {
    docs,
    get: async (p) => docs.get(p) || null,
    set: async (p, v) => { docs.set(p, v); },
    delete: async (p) => { docs.delete(p); },
    listDocs: async (col) => [...docs.entries()].filter(([k]) => k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes('/')).map(([k, v]) => ({ id: k.split('/').pop(), data: v })),
  };
}
const board = () => ({ owner: 'u1', members: ['u1', 'u2', 'u3'], title: 'Проект', users: { u1: { name: 'Анна', role: 'owner' }, u2: { name: 'Борис', role: 'editor' }, u3: { name: 'Вера', role: 'viewer' } } });
const TZ = 'Europe/Kyiv';
const NOW = zonedMs(2026, 12, 18, 12, 0, TZ);

test('созвон: создают владелец и редактор, в чат уходит приглашение', async () => {
  const db = fakeDb(board());
  const at = zonedMs(2026, 12, 18, 15, 0, TZ);
  const r = await saveMeet({ uid: 'u1', db, env: {}, data: { boardId: 'b1', meet: { title: 'Планёрка', at, dur: 30, tz: TZ, invite: ['u2'] } }, now: NOW });
  assert.equal(r.start, at);
  const saved = db.docs.get(`boards/b1/meets/${r.id}`);
  assert.equal(saved.title, 'Планёрка');
  assert.equal(saved.by, 'u1');
  const chat = [...db.docs.entries()].find(([k]) => k.startsWith('boards/b1/chat/'));
  assert.ok(chat[1].text.includes('@Борис'));
  assert.deepEqual(chat[1].mentions, ['u2']);
  await assert.rejects(saveMeet({ uid: 'u3', db, env: {}, data: { boardId: 'b1', meet: { title: 'X', at, tz: TZ } }, now: NOW }), /владелец или редактор/);
  await assert.rejects(saveMeet({ uid: 'zz', db, env: {}, data: { boardId: 'b1', meet: { title: 'X', at, tz: TZ } }, now: NOW }), /Нет доступа/);
  await assert.rejects(saveMeet({ uid: 'u1', db, env: {}, data: { boardId: 'b1', meet: { title: 'X', at: NOW - 3600e3, tz: TZ } }, now: NOW }), /прошло/);
  const list = await listMeets(db, 'b1', NOW);
  assert.equal(list[0].next, at);
  await deleteMeet({ uid: 'u2', db, env: {}, data: { boardId: 'b1', id: r.id } });
  assert.equal(db.docs.get(`boards/b1/meets/${r.id}`), undefined);
});

test('будильник: за 10 минут и в начале, один раз', async () => {
  const db = fakeDb(board());
  const at = zonedMs(2026, 12, 18, 15, 0, TZ);
  db.docs.set('boards/b1/meets/m1', { title: 'Демо', at, dur: 30, tz: TZ, invite: [], room: 'meeting' });
  const live = [];
  const a = await meetsAlarm({ db, env: {}, boardId: 'b1', now: at - 20 * 60e3, live: (u, m) => live.push([u, m]) });
  assert.equal(a.fired.length, 0);
  assert.equal(a.next, at - 10 * 60e3);
  const b = await meetsAlarm({ db, env: {}, boardId: 'b1', sent: a.sent, now: at - 10 * 60e3, live: (u, m) => live.push([u, m]) });
  assert.equal(b.fired.length, 1);
  assert.deepEqual(live[0][0], ['u1', 'u2', 'u3']);
  assert.equal(live[0][1].kind, 'soon');
  const c = await meetsAlarm({ db, env: {}, boardId: 'b1', sent: b.sent, now: at - 9 * 60e3, live: (u, m) => live.push([u, m]) });
  assert.equal(c.fired.length, 0);
  const d = await meetsAlarm({ db, env: {}, boardId: 'b1', sent: c.sent, now: at, live: (u, m) => live.push([u, m]) });
  assert.equal(live[1][1].kind, 'start');
  assert.equal(d.next, 0);
});

test('тексты уведомлений', () => {
  const meet = { title: 'Демо', at: zonedMs(2026, 12, 18, 15, 0, TZ), dur: 30, tz: TZ, repeat: 'weekly', room: 'hall', invite: [] };
  const m = buildMeetMessage('new', { meet, start: meet.at, boardTitle: 'Проект', boardId: 'b1', meetId: 'm1', author: 'Анна' }, 'https://blocko.cloud');
  assert.equal(m.title, 'Анна зовёт на созвон «Демо»');
  assert.equal(m.body, 'пт, 18 дек, 15:00, каждую неделю · Проект, зал презентаций Blocko Office');
  assert.equal(m.url, 'city.html?b=b1&meet=m1');
  assert.equal(buildMeetMessage('soon', { meet, start: meet.at, boardTitle: 'П', boardId: 'b1', meetId: 'm1' }, '').title, 'Через 10 минут созвон «Демо»');
});
