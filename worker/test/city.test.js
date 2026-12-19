import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createCityLogic, normCast } from '../src/city.js';
import Server from '../src/city-econ.js';

const Site = createRequire(import.meta.url)('../../city/city-econ.js');
const DAY = 24 * 3600 * 1000;
const T0 = Date.UTC(2026, 11, 14, 10, 0, 0);

test('сайт и сервер считают экономику города одинаково', () => {
  assert.deepEqual(Server.BUSINESSES, Site.BUSINESSES);
  assert.deepEqual(Server.ITEMS, Site.ITEMS);
  assert.equal(Server.START_COINS, Site.START_COINS);
  const card = { dueDate: '2026-12-14', priority: 'high' };
  for (const at of [0, T0, T0 + DAY]) assert.equal(Server.taskReward(card, at), Site.taskReward(card, at));
  for (const t of Object.keys(Site.BUSINESSES)) {
    assert.equal(Server.passiveIncome(t, T0, T0 + 2 * DAY), Site.passiveIncome(t, T0, T0 + 2 * DAY));
    assert.equal(Server.ownerCut(t, 1500), Site.ownerCut(t, 1500));
  }
});

function setupRoom({ cards = [], members = ['u1', 'u2', 'u3'], tg = ['u2'] } = {}) {
  const data = new Map();
  const store = { get: async (k) => data.get(k), put: async (k, v) => { data.set(k, structuredClone(v)); } };
  const board = {
    owner: 'u1', members,
    users: { u1: { name: 'Аня' }, u2: { name: 'Борис' }, u3: { name: 'Вика' } },
    columns: [{ id: 'todo', name: 'Сделать' }, { id: 'done', name: 'Готово' }],
  };
  let reads = 0;
  const passes = {};
  const db = {
    get: async (p) => { reads++; if (p.startsWith('guest_passes/')) return passes[p.slice(13)] || null; return p === 'boards/b1' ? board : null; },
    listDocs: async (p) => { reads++; return p === 'boards/b1/cards' ? cards.map((c) => ({ id: c.id, data: c })) : []; },
  };
  const clock = { now: T0 };
  const sent = [];
  const sessions = [];
  const logic = createCityLogic({
    boardId: 'b1', store, db,
    verify: async (tok) => { if (!String(tok).startsWith('tok-')) throw new Error('bad'); return { uid: tok.slice(4) }; },
    now: () => clock.now,
    peers: () => sessions,
    notify: async (uid, m) => { sent.push({ uid, ...m }); return tg.includes(uid); },
  });
  async function join(uid) {
    const s = {};
    sessions.push(s);
    const out = await logic.onMessage(s, JSON.stringify({ t: 'hello', token: `tok-${uid}` }));
    return { s, out };
  }
  const send = (s, msg) => logic.onMessage(s, JSON.stringify(msg));
  return { logic, join, send, clock, sessions, sent, passes, reads: () => reads };
}

const self = (out) => out.filter((o) => o.to === 'self').map((o) => o.msg);
const econOf = (out) => self(out).find((m) => m.econ)?.econ;

test('без входа и чужой человек в город не попадают', async () => {
  const r = setupRoom();
  const s = {};
  assert.equal(self(await r.send(s, { t: 'pos', x: 1, z: 1 }))[0].code, 'auth');
  const out = await r.logic.onMessage(s, JSON.stringify({ t: 'hello', token: 'tok-stranger' }));
  assert.equal(self(out)[0].code, 'denied');
  assert.equal(s.uid, undefined);
  const bad = await r.logic.onMessage({}, JSON.stringify({ t: 'hello', token: 'nope' }));
  assert.equal(self(bad)[0].code, 'auth');
});

test('участник входит: стартовые блоки плюс заработанное в Blocko отдельно', async () => {
  const cards = [
    { id: 'a', colId: 'done', tags: ['tag_user_u2'], priority: 'high', history: [{ kind: 'move', at: T0, by: { id: 'u2' } }] },
    { id: 'b', colId: 'todo', tags: ['tag_user_u2'] },
  ];
  const r = setupRoom({ cards });
  const { s, out } = await r.join('u2');
  assert.equal(s.uid, 'u2');
  const w = self(out).find((m) => m.t === 'welcome');
  assert.equal(w.you, 'u2');
  assert.equal(w.name, 'Борис');
  assert.equal(w.econ.earnedBlocko, 35);
  assert.equal(w.econ.earnedBusiness, 0);
  assert.equal(w.econ.balance, Server.START_COINS + 35);
  assert.equal(w.econ.tasks, 1);
  assert.ok(out.some((o) => o.to === 'others' && o.msg.t === 'join' && o.msg.id === 'u2'));
});

test('доски читаются не чаще раза в пять минут', async () => {
  const r = setupRoom();
  await r.join('u1');
  const after = r.reads();
  await r.join('u2');
  assert.equal(r.reads(), after);
  r.clock.now += 6 * 60 * 1000;
  await r.join('u3');
  assert.ok(r.reads() > after);
});

test('покупка списывает блоки, на что не хватает — нельзя', async () => {
  const r = setupRoom();
  const { s } = await r.join('u1');
  const ok = await r.send(s, { t: 'buy', item: 'carSmall' });
  assert.equal(econOf(ok).balance, Server.START_COINS - 300);
  assert.equal(econOf(ok).owned.car, 'carSmall');
  const no = await r.send(s, { t: 'buy', item: 'carSport' });
  assert.equal(self(no)[0].code, 'money');
  const unknown = await r.send(s, { t: 'buy', item: 'rocket' });
  assert.equal(self(unknown)[0].code, 'bad');
});

test('дом строится только на своём участке, стройфирма получает свою долю', async () => {
  const cards = Array.from({ length: 300 }, (_, i) => ({ id: 'c' + i, colId: 'done', tags: ['tag_user_u1', 'tag_user_u2'] }));
  const r = setupRoom({ cards });
  const a = await r.join('u1');
  const b = await r.join('u2');
  assert.equal(self(await r.send(b.s, { t: 'buy', item: 'house' }))[0].code, 'lot');
  await r.send(a.s, { t: 'bizBuy', type: 'builder' });
  await r.send(b.s, { t: 'buy', item: 'lot' });
  const out = await r.send(b.s, { t: 'buy', item: 'house' });
  assert.equal(econOf(out).owned.house, 'house');
  const toOwner = out.find((o) => o.to === 'u1');
  assert.equal(toOwner.msg.econ.earnedBusiness, Server.ownerCut('builder', 1500));
});

test('бизнес: один у героя и один такой на город', async () => {
  const cards = Array.from({ length: 200 }, (_, i) => ({ id: 'c' + i, colId: 'done', tags: ['tag_user_u1', 'tag_user_u2'] }));
  const r = setupRoom({ cards });
  const a = await r.join('u1');
  const b = await r.join('u2');
  const first = await r.send(a.s, { t: 'bizBuy', type: 'cafe' });
  assert.equal(econOf(first).business, 'cafe');
  assert.ok(first.some((o) => o.to === 'all' && o.msg.t === 'biz' && o.msg.owners.cafe === 'u1'));
  assert.equal(self(await r.send(a.s, { t: 'bizBuy', type: 'park' }))[0].code, 'one');
  assert.equal(self(await r.send(b.s, { t: 'bizBuy', type: 'cafe' }))[0].code, 'taken');
});

test('покупка у коллеги: владелец получает мизерную долю в статистику бизнеса', async () => {
  const cards = Array.from({ length: 80 }, (_, i) => ({ id: 'c' + i, colId: 'done', tags: ['tag_user_u1'] }));
  const r = setupRoom({ cards });
  const a = await r.join('u1');
  const b = await r.join('u2');
  await r.send(a.s, { t: 'bizBuy', type: 'restaurant' });
  const out = await r.send(b.s, { t: 'service', biz: 'restaurant', service: 'lunch' });
  assert.equal(econOf(out).balance, Server.START_COINS - 25);
  const toOwner = out.find((o) => o.to === 'u1');
  assert.equal(toOwner.msg.econ.earnedBusiness, Server.ownerCut('restaurant', 25));
  const ownMeal = await r.send(a.s, { t: 'service', biz: 'restaurant', service: 'meal' });
  assert.equal(econOf(ownMeal).earnedBusiness, toOwner.msg.econ.earnedBusiness, 'у себя в ресторане владелец себе не платит');
  assert.equal(ownMeal.filter((o) => o.to === 'u1').length, 0);
});

test('спокойный доход от города забирают в кассе, копится до трёх дней', async () => {
  const cards = Array.from({ length: 200 }, (_, i) => ({ id: 'c' + i, colId: 'done', tags: ['tag_user_u1'] }));
  const r = setupRoom({ cards });
  const a = await r.join('u1');
  await r.send(a.s, { t: 'bizBuy', type: 'park' });
  r.clock.now += 10 * DAY;
  const out = await r.send(a.s, { t: 'collect' });
  assert.equal(econOf(out).earnedBusiness, Server.BUSINESSES.park.perDay * 3);
  const again = await r.send(a.s, { t: 'collect' });
  assert.equal(econOf(again).earnedBusiness, Server.BUSINESSES.park.perDay * 3);
});

test('движение уходит другим и не чаще 10 раз в секунду', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const out = await r.send(a.s, { t: 'pos', x: 3.14159, z: -2, r: 1.5, m: 'walk' });
  const p = out.find((o) => o.to === 'others').msg;
  assert.deepEqual(p, { t: 'pos', id: 'u1', x: 3.14, z: -2, r: 1.5, m: 'walk', l: 0 });
  const spam = await r.send(a.s, { t: 'pos', x: 4, z: 4, r: 0, m: 'walk' });
  assert.equal(spam.length, 0);
  r.clock.now += 120;
  assert.equal((await r.send(a.s, { t: 'pos', x: 5, z: 5, r: 0, m: 'car' })).length, 1);
});

test('сидящий в офисе: другие видят, что он сидит, а не стоит', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const out = await r.send(a.s, { t: 'pos', x: 1, z: 2, r: 0, m: 'sit', l: 1 });
  assert.equal(out.find((o) => o.to === 'others').msg.m, 'sit');
  r.clock.now += 120;
  const odd = await r.send(a.s, { t: 'pos', x: 1, z: 2, r: 0, m: 'fly' });
  assert.equal(odd.find((o) => o.to === 'others').msg.m, 'walk');
});

test('голос рядом: соединение и микрофон видят остальные и новые в комнате', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const out = await r.send(a.s, { t: 'voice', sid: 'abcdef1234567890', mic: true });
  const m = out.find((o) => o.to === 'others').msg;
  assert.deepEqual(m, { t: 'voice', id: 'u1', sid: 'abcdef1234567890', mic: true });
  const b = await r.join('u2');
  const w = self(b.out).find((x) => x.t === 'welcome');
  assert.deepEqual(w.players.find((p) => p.id === 'u1').voice, { sid: 'abcdef1234567890', mic: true });
  r.clock.now += 1000;
  const bad = await r.send(a.s, { t: 'voice', sid: 'плохой id <script>', mic: 'да' });
  assert.deepEqual(bad.find((o) => o.to === 'others').msg, { t: 'voice', id: 'u1', sid: null, mic: false });
});

test('показ в переговорной и запись: видят все, новые узнают при входе, остановить может только руководитель', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const b = await r.join('u2');
  const sh = await r.send(b.s, { t: 'show', room: 'meeting', kind: 'screen', sid: 'abcdef1234567890' });
  assert.deepEqual(sh.find((o) => o.to === 'others').msg, { t: 'show', id: 'u2', room: 'meeting', kind: 'screen', sid: 'abcdef1234567890', at: T0 });
  r.clock.now += 1000;
  const rec = await r.send(b.s, { t: 'rec', room: 'meeting', on: true });
  assert.deepEqual(rec.find((o) => o.to === 'all').msg, { t: 'rec', id: 'u2', room: 'meeting', on: true, at: T0 + 1000 });
  const c = await r.join('u3');
  const w = self(c.out).find((x) => x.t === 'welcome').players.find((p) => p.id === 'u2');
  assert.equal(w.show.kind, 'screen');
  assert.equal(w.rec.room, 'meeting');
  const no = await r.send(c.s, { t: 'recNo', room: 'meeting', on: true });
  assert.equal(no.find((o) => o.to === 'all').msg.on, true);
  // чужая комната и мусор — показ выключен
  r.clock.now += 1000;
  const bad = await r.send(b.s, { t: 'show', room: 'кухня', kind: 'screen', sid: 'abcdef1234567890' });
  assert.equal(bad.find((o) => o.to === 'others').msg.kind, '');
  // остановить у всех: руководитель (u1) — да, сотрудник — нет
  assert.equal(self(await r.send(c.s, { t: 'recStop', room: 'meeting' }))[0].code, 'denied');
  const stop = await r.send(a.s, { t: 'recStop', room: 'meeting' });
  assert.deepEqual(stop.find((o) => o.to === 'all').msg, { t: 'recStop', room: 'meeting', by: 'u1' });
  assert.equal((await r.send(a.s, { t: 'showStop', room: 'meeting' })).find((o) => o.to === 'all').msg.t, 'showStop');
});

test('камера сразу после показа не глушит показ; повтор показа не делает его новее', async () => {
  const r = setupRoom();
  await r.join('u1');
  const b = await r.join('u2');
  const sh = await r.send(b.s, { t: 'show', room: 'meeting', kind: 'screen', sid: 'abcdef1234567890' });
  assert.equal(sh.find((o) => o.to === 'others').msg.kind, 'screen');
  const face = await r.send(b.s, { t: 'face', room: 'meeting', sid: 'abcdef1234567890', on: true });
  assert.equal(face.find((o) => o.to === 'others').msg.on, true);
  r.clock.now += 60000;
  const again = await r.send(b.s, { t: 'show', room: 'meeting', kind: 'screen', sid: 'abcdef1234567890' });
  assert.equal(again.find((o) => o.to === 'others').msg.at, T0);
});

test('число мест: говорят сотрудники, гость получает его при входе и при изменении', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const out = await r.send(a.s, { t: 'seats', n: 13 });
  assert.deepEqual(out.find((o) => o.to === 'others').msg, { t: 'seats', n: 13 });
  assert.deepEqual(await r.send(a.s, { t: 'seats', n: 13 }), [], 'то же число — тишина');
  assert.deepEqual(await r.send(a.s, { t: 'seats', n: 500 }), [], 'мусор не принимаем');
});

test('планёрка: начинает любой, ведёт ведущий или руководитель, итоги видят все, новые получают при входе', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const b = await r.join('u2');
  const st = await r.send(b.s, { t: 'standup', room: 'meeting', st: { order: ['u2', 'u1', 'u2', 'bad id!'], cur: 0, dur: 5 } });
  const m = st.find((o) => o.to === 'all').msg;
  assert.deepEqual([m.st.host, m.st.order, m.st.dur, m.st.ended], ['u2', ['u2', 'u1'], 30, false]);
  const c = await r.join('u3');
  assert.equal(self(c.out).find((x) => x.t === 'welcome').standups.meeting.host, 'u2');
  // u3 не ведущий и не руководитель
  assert.equal(self(await r.send(c.s, { t: 'standup', room: 'meeting', st: { order: ['u3'], cur: 0 } }))[0].code, 'denied');
  const note = await r.send(a.s, { t: 'standupNote', room: 'meeting', note: { did: 'x'.repeat(500), today: 'Отчёт', block: '' } });
  assert.equal(note.find((o) => o.to === 'all').msg.note.did.length, 400);
  // руководитель (u1) завершает
  const end = await r.send(a.s, { t: 'standup', room: 'meeting', st: { order: ['u2', 'u1'], cur: 2 } });
  const e = end.find((o) => o.to === 'all').msg.st;
  assert.equal(e.ended, true);
  assert.equal(e.notes.u1.today, 'Отчёт');
  const d = await r.join('u3');
  assert.deepEqual(self(d.out).find((x) => x.t === 'welcome').standups, {});
});

test('имя в городе меняется, длинное обрезается', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const out = await r.send(a.s, { t: 'name', name: '  Супер Аня из отдела продаж и маркетинга ' });
  const m = out.find((o) => o.to === 'all').msg;
  assert.equal(m.t, 'name');
  assert.equal(m.name.length <= 24, true);
  const b = await r.join('u2');
  const w = self(b.out).find((x) => x.t === 'welcome');
  assert.equal(w.players.find((p) => p.id === 'u1').name, m.name);
});

test('адрес города: без привязки комнаты сервер честно отвечает, что город выключен', async () => {
  const { setup } = await import('./helpers.js');
  const { req } = setup();
  const off = await req('/city/b1', { headers: { Upgrade: 'websocket', Origin: 'https://blocko.cloud' } });
  assert.equal(off.status, 503);
  const bad = await req('/city/../x', { headers: { Upgrade: 'websocket', Origin: 'https://blocko.cloud' } });
  assert.notEqual(bad.status, 101);
});

test('адрес города: только WebSocket и только с сайта Blocko', async () => {
  const { setup } = await import('./helpers.js');
  const { env } = setup();
  const { handle } = await import('../src/index.js');
  const calls = [];
  env.CITY = { idFromName: (n) => n, get: (id) => ({ fetch: async (r) => { calls.push([id, r.headers.get('X-City-Board')]); return new Response('ok'); } }) };
  const call = (headers) => handle(new Request('https://api.test/city/b1', { headers }), env, {});
  assert.equal((await call({ Origin: 'https://blocko.cloud' })).status, 426);
  assert.equal((await call({ Upgrade: 'websocket', Origin: 'https://evil.example' })).status, 403);
  assert.equal((await call({ Upgrade: 'websocket', Origin: 'https://blocko.cloud' })).status, 200);
  assert.deepEqual(calls, [['b1', 'b1']]);
});

test('при входе видно, у кого какой дом и машина, даже если их нет онлайн', async () => {
  const cards = Array.from({ length: 80 }, (_, i) => ({ id: 'c' + i, colId: 'done', tags: ['tag_user_u2'] }));
  const r = setupRoom({ cards });
  const b = await r.join('u2');
  await r.send(b.s, { t: 'buy', item: 'lot' });
  await r.send(b.s, { t: 'buy', item: 'hut' });
  r.sessions.splice(r.sessions.indexOf(b.s), 1);
  const a = await r.join('u1');
  const w = self(a.out).find((x) => x.t === 'welcome');
  assert.equal(w.homes.u2.house, 'hut');
  assert.equal(w.homes.u2.name, 'Борис');
  assert.equal(w.homes.u1, undefined);
});

test('срочное в Telegram: только участнику, не чаще раза в час одному человеку', async () => {
  const r = setupRoom();
  const { s } = await r.join('u1');
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'zz', text: 'Привет' }))[0].code, 'bad');
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'u1', text: 'Привет' }))[0].code, 'bad');
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'u2', text: '   ' }))[0].code, 'bad');
  const ok = self(await r.send(s, { t: 'urgent', to: 'u2', text: 'Посмотри задачу, пожалуйста' }));
  assert.equal(ok[0].t, 'urgentOk');
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].uid, 'u2');
  assert.match(r.sent[0].title, /Аня/);
  assert.equal(r.sent[0].body, 'Посмотри задачу, пожалуйста');
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'u2', text: 'Ещё раз' }))[0].code, 'often');
  assert.equal(r.sent.length, 1);
  r.clock.now += 61 * 60 * 1000;
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'u2', text: 'Через час можно' }))[0].t, 'urgentOk');
});

test('срочное: нет бота у получателя — понятная ошибка и лимит не тратится', async () => {
  const r = setupRoom();
  const { s } = await r.join('u1');
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'u3', text: 'Привет' }))[0].code, 'tg');
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'u2', text: 'Привет' }))[0].t, 'urgentOk');
});

test('срочное: получатель может выключить, и не больше 10 в день от одного человека', async () => {
  const r = setupRoom({ members: ['u1', 'u2', 'u3', ...Array.from({ length: 12 }, (_, i) => `x${i}`)], tg: ['u2', 'u3', ...Array.from({ length: 12 }, (_, i) => `x${i}`)] });
  const b = await r.join('u2');
  const pref = self(await r.send(b.s, { t: 'urgentOff', off: true }));
  assert.equal(pref[0].t, 'prefs');
  assert.equal(pref[0].noUrgent, true);
  const { s } = await r.join('u1');
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'u2', text: 'Привет' }))[0].code, 'off');
  for (let i = 0; i < 10; i++) assert.equal(self(await r.send(s, { t: 'urgent', to: `x${i}`, text: 'Привет' }))[0].t, 'urgentOk');
  assert.equal(self(await r.send(s, { t: 'urgent', to: 'x10', text: 'Привет' }))[0].code, 'limit');
  const again = await r.join('u2');
  assert.equal(self(again.out).find((m) => m.t === 'welcome').prefs.noUrgent, true);
});

test('этаж героя уходит вместе с движением: целое число от 0 до 64', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const at = async (l) => { r.clock.now += 200; return (await r.send(a.s, { t: 'pos', x: 1, z: 1, r: 0, m: 'walk', l })).find((o) => o.to === 'others').msg.l; };
  assert.equal(await at(3), 3);
  assert.equal(await at(2.7), 2);
  assert.equal(await at(-5), 0);
  assert.equal(await at(999), 64);
  assert.equal(await at('x'), 0);
});

test('внешность героя сохраняется, видна всем и приходит при входе', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const out = await r.send(a.s, { t: 'look', look: [2, 5, 1, 9, 3, 1, 77, -1, 4, 4] });
  const m = out.find((o) => o.to === 'all').msg;
  assert.deepEqual(m, { t: 'look', id: 'u1', look: [2, 5, 1, 9, 3, 1, 31, 0, 4, 4] });
  assert.deepEqual(self(await r.send(a.s, { t: 'look', look: 'x' }))[0].t, 'err');
  const b = await r.join('u2');
  const welcome = self(b.out).find((x) => x.t === 'welcome');
  assert.deepEqual(welcome.players.find((p) => p.id === 'u1').look, [2, 5, 1, 9, 3, 1, 31, 0, 4, 4]);
  assert.equal(welcome.look, null);
  const join = b.out.find((o) => o.to === 'others').msg;
  assert.equal(join.look, null);
  const again = await r.join('u1');
  assert.deepEqual(self(again.out).find((x) => x.t === 'welcome').look, [2, 5, 1, 9, 3, 1, 31, 0, 4, 4]);
});

// ---------- комната (Durable Object): ошибки сервера видны человеку, длинный токен входа не теряется ----------
import { CityRoom } from '../src/city.js';

function fakeWs() {
  let att = null;
  return {
    sent: [], closed: null,
    serializeAttachment(v) { att = JSON.parse(JSON.stringify(v)); },
    deserializeAttachment() { return att; },
    send(t) { this.sent.push(JSON.parse(t)); },
    close(code) { this.closed = code; },
  };
}
function roomWith({ get, verify }) {
  const sockets = [];
  const ctx = { getWebSockets: () => sockets, storage: { get: async () => undefined, put: async () => {} } };
  const room = new CityRoom(ctx, {}, {
    getDb: () => ({ get, listDocs: async () => [] }),
    verify,
  });
  const ws = fakeWs(); ws.serializeAttachment({ boardId: 'b1' }); sockets.push(ws);
  return { room, ws };
}

test('комната: сбой сервера при входе — человек видит понятную ошибку, соединение закрывается для повтора', async () => {
  const { room, ws } = roomWith({ get: async () => { throw new Error('firestore down'); }, verify: async () => ({ uid: 'u1' }) });
  const prev = console.error; console.error = () => {};
  try { await room.webSocketMessage(ws, JSON.stringify({ t: 'hello', token: 't' })); } finally { console.error = prev; }
  const e = ws.sent.find((m) => m.t === 'err');
  assert.ok(e, 'есть сообщение об ошибке');
  assert.equal(e.code, 'server');
  assert.ok(ws.closed, 'соединение закрыто, клиент переподключится');
});

test('комната: длинный токен входа (больше 2000 знаков) принимается', async () => {
  let got = '';
  const { room, ws } = roomWith({
    get: async () => ({ owner: 'u1', members: ['u1'], columns: [] }),
    verify: async (token) => { got = token; return { uid: 'u1' }; },
  });
  const token = 'x'.repeat(3500);
  await room.webSocketMessage(ws, JSON.stringify({ t: 'hello', token }));
  assert.equal(got.length, 3500);
  assert.equal(ws.sent[0].t, 'welcome');
});

test('место героя видят все и всегда: частое сообщение запоминается, смена зоны не теряется', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const b = await r.join('u2');
  await r.send(b.s, { t: 'pos', x: 9, z: 9, r: 0, m: 'sit', l: 1, g: '1:c3' });
  r.clock.now += 120;
  // шаги в своей зоне — всем (видно сквозь стёкла, слышно рядом)
  const step = await r.send(a.s, { t: 'pos', x: 8, z: 8, r: 0, m: 'walk', l: 1, g: '1:open' });
  assert.deepEqual(step.map((o) => o.to), ['others']);
  // сразу следом (раньше 50 мс): остановился в той же зоне — не рассылаем, но запоминаем
  r.clock.now += 10;
  assert.deepEqual(await r.send(a.s, { t: 'pos', x: 8.4, z: 8, r: 0, m: 'walk', l: 1, g: '1:open' }), []);
  // сразу следом, но зашёл в кабинет — рассылаем всегда
  r.clock.now += 10;
  const enter = await r.send(a.s, { t: 'pos', x: 8.6, z: 8, r: 0, m: 'walk', l: 1, g: '1:c3' });
  assert.equal(enter[0].msg.g, '1:c3');
  // новый человек видит последнее место, а не устаревшее
  const c = await r.join('u3');
  const me = self(c.out).find((m) => m.t === 'welcome').players.find((p) => p.id === 'u1');
  assert.deepEqual([me.pos.x, me.pos.z], [8.6, 8]);
  const bad = await r.send(a.s, { t: 'pos', x: 1, z: 1, r: 0, m: 'walk', g: '<script>' });
  assert.equal(bad[0].to, 'others');
});

test('стук в кабинет, приглашения и новая задача из офиса', async () => {
  const r = setupRoom();
  const a = (await r.join('u1')).s;
  const b = (await r.join('u2')).s;
  const out = await r.send(a, { t: 'knock', to: 'u2', kind: 'knock' });
  const toB = out.find((o) => o.to === 'u2');
  assert.deepEqual(toB.msg, { t: 'knock', from: 'u1', name: toB.msg.name, kind: 'knock' });
  assert.equal(self(out)[0].t, 'knockSent');
  // сразу ещё раз — рано
  assert.equal(self(await r.send(a, { t: 'knock', to: 'u2', kind: 'knock' }))[0].code, 'often');
  // позвать в переговорную — другой вид, можно
  assert.equal((await r.send(a, { t: 'knock', to: 'u2', kind: 'meet' })).find((o) => o.to === 'u2').msg.kind, 'meet');
  r.clock.now += 16000;
  assert.ok((await r.send(a, { t: 'knock', to: 'u2' })).find((o) => o.to === 'u2'));
  // u3 не в офисе, чужого нет в проекте
  assert.equal(self(await r.send(a, { t: 'knock', to: 'u3' }))[0].code, 'away');
  assert.equal(self(await r.send(a, { t: 'knock', to: 'zz' }))[0].code, 'bad');
  // ответ
  const ans = await r.send(b, { t: 'knockAns', to: 'u1', kind: 'knock', ans: 'in' });
  assert.equal(ans[0].to, 'u1');
  assert.equal(ans[0].msg.ans, 'in');
  // задача: в офисе — живое уведомление, нет — Telegram
  const live = await r.send(a, { t: 'task', to: 'u2', title: 'Сделать отчёт', card: 'card_1' });
  assert.equal(live.find((o) => o.to === 'u2').msg.title, 'Сделать отчёт');
  assert.equal(r.sent.length, 0);
  const off = await r.send(b, { t: 'task', to: 'u3', title: 'Позвонить', card: 'card_2' });
  assert.equal(self(off)[0].live, false);
  assert.equal(r.sent[0].uid, 'u3');
  assert.ok(r.sent[0].url.includes('c=card_2'));
});

test('камеры в разговоре: у каждого своя, новые узнают при входе', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const b = await r.join('u2');
  const f1 = await r.send(a.s, { t: 'face', room: 'meeting', sid: 'abcdef1234567890', on: true });
  assert.deepEqual(f1.find((o) => o.to === 'others').msg, { t: 'face', id: 'u1', room: 'meeting', sid: 'abcdef1234567890', at: T0, on: true });
  await r.send(b.s, { t: 'face', room: 'meeting', sid: 'bbbbbb1234567890', on: true });
  const c = await r.join('u3');
  const players = self(c.out).find((x) => x.t === 'welcome').players;
  assert.equal(players.find((p) => p.id === 'u1').face.sid, 'abcdef1234567890');
  assert.equal(players.find((p) => p.id === 'u2').face.room, 'meeting');
  r.clock.now += 1000;
  const off = await r.send(a.s, { t: 'face', room: 'meeting', on: false });
  assert.equal(off.find((o) => o.to === 'others').msg.on, false);
  r.clock.now += 1000;
  // вне переговорной камера тоже работает: голограмма над головой (комнаты нет)
  const out = await r.send(b.s, { t: 'face', room: 'кухня', sid: 'bbbbbb1234567890', on: true });
  const m = out.find((o) => o.to === 'others').msg;
  assert.equal(m.on, true);
  assert.equal(m.room, null);
});

test('видео над головой ведущего: только у того, кто показывает в зале', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  await r.join('u2');
  // без показа в зале флаг не проходит
  const f0 = await r.send(a.s, { t: 'face', room: 'hall', sid: 'abcdef1234567890', on: true, big: true });
  assert.equal(f0.find((o) => o.to === 'others').msg.big, undefined);
  r.clock.now += 2000;
  await r.send(a.s, { t: 'show', room: 'hall', kind: 'screen', sid: 'cccccc1234567890' });
  const f1 = await r.send(a.s, { t: 'face', room: 'hall', sid: 'abcdef1234567890', on: true, big: true });
  assert.equal(f1.find((o) => o.to === 'others').msg.big, true);
  // новые в зале узнают при входе
  const c = await r.join('u3');
  assert.equal(self(c.out).find((x) => x.t === 'welcome').players.find((p) => p.id === 'u1').face.big, true);
  // в переговорной крупного видео нет
  r.clock.now += 2000;
  const f2 = await r.send(a.s, { t: 'face', room: 'meeting', sid: 'abcdef1234567890', on: true, big: true });
  assert.equal(f2.find((o) => o.to === 'others').msg.big, undefined);
});

test('голос: «микрофон включён» сразу после «подключился» не теряется; кто кого слышит — видят все', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  await r.join('u2');
  await r.send(a.s, { t: 'voice', sid: 'abcdef1234567890', mic: false });
  r.clock.now += 20; // меньше VOICE_GAP
  const on = await r.send(a.s, { t: 'voice', sid: 'abcdef1234567890', mic: true });
  assert.deepEqual(on.find((o) => o.to === 'others').msg, { t: 'voice', id: 'u1', sid: 'abcdef1234567890', mic: true });
  r.clock.now += 20;
  assert.deepEqual(await r.send(a.s, { t: 'voice', sid: 'abcdef1234567890', mic: true }), []); // повтор того же — не рассылаем
  const c = await r.join('u3');
  assert.equal(self(c.out).find((x) => x.t === 'welcome').players.find((p) => p.id === 'u1').voice.mic, true);
  r.clock.now += 2000;
  const h = await r.send(c.s, { t: 'hear', ids: ['u1', 'bad id <x>'] });
  assert.deepEqual(h.find((o) => o.to === 'others').msg, { t: 'hear', id: 'u3', ids: ['u1'] });
  assert.deepEqual(await r.send(c.s, { t: 'hear', ids: [] }), []); // не чаще раза в секунду
});

test('гость по ссылке: входит в свой офис, видит людей, говорит и показывает; остальное ему недоступно', async () => {
  const r = setupRoom();
  const G = 'gp_' + 'a'.repeat(32);
  r.passes[G] = { board: 'b1', uid: 'g_guest1', name: 'Клиент Иван', exp: T0 + 3600e3, epoch: 0 };
  r.passes['gp_' + 'b'.repeat(32)] = { board: 'b9', uid: 'g_x', name: 'X', exp: T0 + 3600e3, epoch: 0 };
  r.passes['gp_' + 'c'.repeat(32)] = { board: 'b1', uid: 'g_old', name: 'Y', exp: T0 - 1, epoch: 0 };
  const a = await r.join('u1');
  await r.send(a.s, { t: 'standup', room: 'meeting', st: { order: ['u1'], cur: 0, dur: 60 } });
  await r.send(a.s, { t: 'seats', n: 13 }); // сотрудник сказал, сколько мест
  const g = {};
  r.sessions.push(g);
  const out = await r.logic.onMessage(g, JSON.stringify({ t: 'hello', token: G }));
  const w = self(out).find((m) => m.t === 'welcome');
  assert.equal(w.guest, true);
  assert.equal(w.you, 'g_guest1');
  assert.deepEqual(w.standups, {}); // внутренняя планёрка гостю не видна
  assert.equal(w.seats, 13, 'гость строит офис на столько же мест');
  assert.equal(w.players.find((p) => p.id === 'u1').name, 'Аня');
  assert.deepEqual(out.find((o) => o.to === 'others').msg, { t: 'join', id: 'g_guest1', name: 'Клиент Иван', look: null, guest: true });
  // участник видит гостя по имени
  const b = await r.join('u2');
  assert.equal(self(b.out).find((m) => m.t === 'welcome').players.find((p) => p.id === 'g_guest1').guest, true);
  // гостю можно: ходить, камера; нельзя: задачи, стук, планёрка, покупки
  assert.equal((await r.send(g, { t: 'face', room: 'meeting', sid: 'abcdef1234567890', on: true })).find((o) => o.to === 'others').msg.on, true);
  for (const t of ['task', 'knock', 'standup', 'buy', 'urgent', 'rec', 'name', 'seats']) assert.equal(self(await r.send(g, { t }))[0].code, 'guest');
  // чужой офис и закончившийся визит
  const x = {};
  assert.equal(self(await r.logic.onMessage(x, JSON.stringify({ t: 'hello', token: 'gp_' + 'b'.repeat(32) })))[0].code, 'denied');
  assert.equal(self(await r.logic.onMessage({}, JSON.stringify({ t: 'hello', token: 'gp_' + 'c'.repeat(32) })))[0].code, 'auth');
});

test('игры: подсел к ожидающему и выбрал ИИ — ожидающий узнаёт; гостю нельзя', async () => {
  const r = setupRoom();
  const a = await r.join('u1');
  const b = await r.join('u2');
  const out = await r.send(b.s, { t: 'gameNo', to: 'u1', table: 2 });
  assert.deepEqual(out, [{ to: 'u1', msg: { t: 'gameNo', from: 'u2', name: 'Борис', table: 2 } }]);
  assert.deepEqual(await r.send(b.s, { t: 'gameNo', to: 'u1', table: 2 }), []); // не чаще раза в 3 секунды
  assert.equal(self(await r.send(a.s, { t: 'gameNo', to: 'u1', table: 1 }))[0].code, 'bad');
});

test('экран чилл-зоны: трансляция партии — только проверенные поля', async () => {
  const r = setupRoom();
  await r.join('u1');
  const b = await r.join('u2');
  const cast = { kind: 'chess', table: 1, ai: true, names: { 1: 'Борис', 2: 'ИИ · Средний' }, turn: 1, winner: 0, board: 'rnbqkbnr' + 'p'.repeat(8) + '.'.repeat(32) + 'P'.repeat(8) + 'RNBQKBNR', extra: 'x' };
  const out = await r.send(b.s, { t: 'gameCast', cast });
  assert.equal(out[0].to, 'all');
  assert.equal(out[0].msg.from, 'u2');
  assert.equal(out[0].msg.cast.extra, undefined);
  assert.equal(out[0].msg.cast.board.length, 64);
  assert.deepEqual(await r.send(b.s, { t: 'gameCast', cast }), []); // не чаще 4 раз в секунду
  assert.equal(normCast({ kind: 'poker' }), null);
  assert.equal(normCast({ kind: 'chess', board: '<script>' }), null);
  assert.equal(normCast({ kind: 'chess', table: 99, names: { 1: 'x'.repeat(90) } }).table, 9);
  assert.equal(normCast({ kind: 'chess', names: { 1: 'x'.repeat(90) } }).names[1].length, 40);
  assert.deepEqual(normCast({ off: true }), { off: true });
});

test('замок изнутри: только из комнаты, один на комнату, снимается при выходе', async () => {
  const { join, send } = setupRoom();
  const a = await join('u1'), b = await join('u2');
  const pos = (s, g) => send(s, { t: 'pos', x: 1, z: 1, l: 1, g });
  // снаружи закрыть нельзя
  await pos(a.s, '1:open');
  assert.equal(self(await send(a.s, { t: 'lock', room: 'meeting', on: true }))[0].t, 'err');
  await pos(a.s, '1:meeting');
  const on = await send(a.s, { t: 'lock', room: 'meeting', on: true });
  assert.deepEqual(on.find((o) => o.to === 'all').msg, { t: 'lock', id: 'u1', room: 'meeting', on: true });
  // второй в той же комнате — уже закрыто
  await pos(b.s, '1:meeting');
  assert.equal(self(await send(b.s, { t: 'lock', room: 'meeting', on: true }))[0].t, 'err');
  // у новых в списке людей видно, кто закрыл
  const c = await join('u3');
  const welcome = self(c.out).find((m) => m.t === 'welcome');
  assert.equal(welcome.players.find((p) => p.id === 'u1').lock, 'meeting');
  // вышел из комнаты — замок снят сам
  const out = await pos(a.s, '1:open');
  assert.ok(out.some((o) => o.to === 'all' && o.msg.t === 'lock' && o.msg.on === false && o.msg.room === 'meeting'));
  assert.equal(a.s.lock, null);
  // нет такой комнаты с замком
  assert.equal(self(await send(a.s, { t: 'lock', room: 'c5', on: true }))[0].t, 'err');
});

test('тонировка: только изнутри, окна на улицу — из кабинета директора; уровень 0…1', async () => {
  const { join, send, clock } = setupRoom();
  const a = await join('u2');
  await send(a.s, { t: 'pos', x: 1, z: 1, l: 1, g: '1:hall' });
  const out = await send(a.s, { t: 'glass', key: 'hall', level: 0.73 });
  assert.deepEqual(out.find((o) => o.to === 'all').msg.glass, { meeting: 0, hall: 0.75, c0: 0, street: 0 });
  clock.now += 1000;
  assert.equal(self(await send(a.s, { t: 'glass', key: 'street', level: 1 }))[0].t, 'err');
  await send(a.s, { t: 'pos', x: 1, z: 1, l: 1, g: '1:c0' });
  clock.now += 1000;
  const st = await send(a.s, { t: 'glass', key: 'street', level: 5 });
  assert.equal(st.find((o) => o.to === 'all').msg.glass.street, 1);
  assert.equal(st.find((o) => o.to === 'all').msg.glass.hall, 0.75);
});
