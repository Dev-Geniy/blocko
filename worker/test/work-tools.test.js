// Инструменты Claude: рабочий день, отчёты, время команды, статус, кто на месте, уведомления, гости офиса.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, connect } from './helpers.js';
import { _resetRateLimit } from '../src/mcp.js';
import { workMs } from '../src/work-tools.js';

const B = 'b1';
const H = 3600000;
async function tool(t, token, name, args = {}) {
  const r = await t.req('/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const res = r.body.result;
  return { isError: !!res.isError, text: res.content[0].text, data: res.structuredContent };
}
function seed() {
  const t = setup();
  t.g.put(`boards/${B}`, { owner: 'u1', members: ['u1', 'u2'], title: 'Агентство', users: { u1: { name: 'Анна' }, u2: { name: 'Марина' } } });
  t.g.put('reminders/u1', { tz: 'Europe/Kyiv' });
  t.g.put('reminders/u2', { tz: 'Europe/Kyiv' });
  return t;
}
const kyivKey = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
test.beforeEach(() => _resetRateLimit());

test('workMs: как на сайте — минус обед и перерывы, наложения один раз', () => {
  const s = Date.parse('2026-12-10T07:00:00Z');
  const day = { date: '2026-12-10', startAt: s, endAt: s + 9 * H, breaks: [{ kind: 'lunch', from: s + 4 * H, to: s + 5 * H }, { kind: 'break', from: s + 4.5 * H, to: s + 5.5 * H }] };
  assert.equal(workMs(day, s + 20 * H, '2026-12-11'), 7.5 * H);
});

test('рабочий день через Claude: начать, обед статусом, закончить с отчётом; руководитель видит отчёт и часы', async () => {
  const t = seed();
  const { access_token: tk2 } = await connect(t, 'u2');
  const st = await tool(t, tk2, 'start_workday', { board_id: B });
  assert.equal(st.isError, false, st.text);
  const key = kyivKey(Date.now());
  const doc = t.g.read(`boards/${B}/days/u2_${key}`);
  assert.equal(doc.uid, 'u2');
  assert.equal(doc.date, key);
  assert.ok(doc.startAt > 0);
  assert.equal((await tool(t, tk2, 'start_workday', { board_id: B })).data.already, true);

  const lunch = await tool(t, tk2, 'set_status', { kind: 'lunch', until: '1h' });
  assert.equal(lunch.isError, false, lunch.text);
  assert.equal(t.g.read('statuses/u2').kind, 'lunch');
  assert.ok(t.g.read('statuses/u2').until > Date.now());
  assert.equal(t.g.read(`boards/${B}/days/u2_${key}`).breaks[0].kind, 'lunch');
  assert.equal((await tool(t, tk2, 'set_status', { kind: 'none' })).isError, false);
  assert.equal(t.g.has('statuses/u2'), false);
  assert.ok(t.g.read(`boards/${B}/days/u2_${key}`).breaks[0].to > 0);

  const end = await tool(t, tk2, 'end_workday', { board_id: B, done: 'Сверстала лендинг\nСозвон с клиентом', next: 'Правки', blockers: '' });
  assert.equal(end.isError, false, end.text);
  const fin = t.g.read(`boards/${B}/days/u2_${key}`);
  assert.ok(fin.endAt > 0);
  assert.equal(fin.doneCount, 2);
  const allowed = ['uid', 'date', 'startAt', 'endAt', 'report', 'doneCount', 'skipped', 'updatedAt', 'tgAt', 'breaks', 'lastSeenAt', 'autoClosed', 'fixed', 'edits'];
  assert.deepEqual(Object.keys(fin).filter((k) => !allowed.includes(k)), []);

  const { access_token: tk1 } = await connect(t, 'u1');
  const rep = await tool(t, tk1, 'day_reports', { board_id: B });
  assert.equal(rep.isError, false, rep.text);
  assert.equal(rep.data.reports.find((r) => r.name === 'Марина').report.done, 'Сверстала лендинг\nСозвон с клиентом');
  assert.equal(rep.data.reports.find((r) => r.name === 'Анна').state, 'not_started');
  const tw = await tool(t, tk1, 'team_worktime', { board_id: B, period: 'today' });
  assert.equal(tw.isError, false, tw.text);
  assert.equal(tw.data.members.find((r) => r.name === 'Марина').state, 'ended');
  assert.match((await tool(t, tk2, 'team_worktime', { board_id: B })).text, /только владелец/);
  // не владелец видит только свой отчёт
  assert.deepEqual((await tool(t, tk2, 'day_reports', { board_id: B })).data.reports.map((r) => r.name), ['Марина']);
});

test('team_worktime: неделя с понедельника, часы за прошлые дни', async () => {
  const t = seed();
  const s = Date.parse('2026-12-07T07:00:00Z'); // понедельник, 9:00 по Киеву
  t.g.put(`boards/${B}/days/u2_2026-12-07`, { uid: 'u2', date: '2026-12-07', startAt: s, endAt: s + 8 * H });
  t.g.put(`boards/${B}/days/u2_2026-12-08`, { uid: 'u2', date: '2026-12-08', startAt: s + 24 * H, endAt: s + 30 * H });
  t.g.put(`boards/${B}/days/u2_2026-12-15`, { uid: 'u2', date: '2026-12-15', startAt: s + 8 * 24 * H, endAt: s + 8 * 24 * H + H });
  const { access_token: tk1 } = await connect(t, 'u1');
  const r = await tool(t, tk1, 'team_worktime', { board_id: B, period: 'week', date: '2026-12-09', member: 'Марина' });
  assert.equal(r.isError, false, r.text);
  assert.equal(r.data.from, '2026-12-07');
  assert.equal(r.data.to, '2026-12-13');
  assert.deepEqual(r.data.members.map((m) => [m.name, m.hours, m.days_worked]), [['Марина', 14, 2]]);
});

test('who_is_online, уведомления и гостевая ссылка офиса', async () => {
  const t = seed();
  const now = Date.now();
  t.g.put(`boards/${B}/presence/u2`, { lastActive: now - 30000, where: 'city', callAt: now - 10000 });
  t.g.put('statuses/u2', { kind: 'dnd', text: '', emoji: '', until: 0, at: now });
  const { access_token: tk1 } = await connect(t, 'u1');
  const w = await tool(t, tk1, 'who_is_online', { board_id: B });
  assert.equal(w.isError, false, w.text);
  const m = w.data.people.find((p) => p.name === 'Марина');
  assert.equal(m.online, true);
  assert.equal(m.where, 'Blocko Office');
  assert.equal(m.in_call, true);
  assert.match(m.status, /Не беспокоить/);

  const n = await tool(t, tk1, 'set_notifications', { timezone: 'Europe/Warsaw' });
  assert.equal(n.isError, false, n.text);
  assert.equal(t.g.read('reminders/u1').tz, 'Europe/Warsaw');
  assert.equal((await tool(t, tk1, 'get_notifications')).data.timezone, 'Europe/Warsaw');
  assert.equal((await tool(t, tk1, 'set_notifications', { timezone: 'Mars/Base' })).isError, true);

  const g = await tool(t, tk1, 'office_guest_link', { board_id: B, action: 'create' });
  assert.equal(g.isError, false, g.text);
  assert.match(g.data.link, /^https:\/\/blocko\.cloud\/city\.html\?guest=/);
  const { access_token: tk2 } = await connect(t, 'u2');
  assert.equal((await tool(t, tk2, 'office_guest_link', { board_id: B, action: 'create' })).isError, true);
  assert.equal((await tool(t, tk1, 'office_guest_link', { board_id: B, action: 'close_all' })).data.closed, true);
});
