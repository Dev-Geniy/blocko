// Гости офиса: ссылка от руководителя, вход без аккаунта, голос и видео только в своём проекте.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

function guestSetup() {
  let n = 0;
  const t = setup({
    extraFetch: async (url) => {
      if (!url.startsWith('https://rtc.live.cloudflare.com/v1/')) return null;
      if (url.endsWith('/sessions/new')) return new Response(JSON.stringify({ sessionId: `sess${++n}abcdef` }), { status: 201 });
      return new Response('{}', { status: 404 });
    },
  });
  Object.assign(t.env, { CF_REALTIME_APP_ID: 'app1', CF_REALTIME_APP_SECRET: 'sec1' });
  t.g.put('boards/b1', { owner: 'u1', members: ['u2'], title: 'Агентство', users: { u1: { name: 'Евгений' }, u2: { name: 'Анна' } } });
  t.g.put('boards/b2', { owner: 'u9', members: [], title: 'Чужой' });
  const join = (data) => t.req('/guest/join', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://blocko.cloud' }, body: JSON.stringify({ data }) });
  const asGuest = (token, name, data) => t.req(`/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://blocko.cloud', Authorization: `Bearer ${token}` }, body: JSON.stringify({ data }) });
  return { t, join, asGuest };
}

test('приглашает только руководитель; гость входит по ссылке без аккаунта', async () => {
  const { t, join } = guestSetup();
  assert.equal((await t.call('guestInvite', { boardId: 'b1' }, 'u2')).body.error.status, 'permission-denied');
  const inv = (await t.call('guestInvite', { boardId: 'b1' }, 'u1')).body.result;
  assert.match(inv.code, /^[A-Za-z0-9_-]{20,}$/);
  const r = (await join({ code: inv.code, name: '  Иван <b>Петров</b>  ' })).body.result;
  assert.match(r.token, /^gp_/);
  assert.match(r.uid, /^g_/);
  assert.deepEqual([r.boardId, r.title, r.host, r.hostUid, r.name], ['b1', 'Агентство', 'Евгений', 'u1', 'Иван b Петров /b']);
  assert.equal(r.editorsLimit, null, 'без тарифа — бесплатные места');
  t.g.put('billing/u1', { editorsLimit: 19 });
  assert.equal((await join({ code: inv.code, name: 'Олег' })).body.result.editorsLimit, 19, 'гость строит офис по местам владельца');
  assert.equal((await join({ code: 'x'.repeat(24) })).body.error.status, 'not-found');
  assert.equal((await join({ code: 'плохо' })).body.error.status, 'invalid-argument');
});

test('гость: голос и видео только в комнате своего проекта, остальные операции закрыты; закрыть ссылки', async () => {
  const { t, join, asGuest } = guestSetup();
  const inv = (await t.call('guestInvite', { boardId: 'b1' }, 'u1')).body.result;
  const g = (await join({ code: inv.code, name: 'Клиент' })).body.result;
  const ok = await asGuest(g.token, 'callSfu', { scope: 'b:b1', op: 'new' });
  assert.ok(ok.body.result.sessionId);
  assert.equal((await asGuest(g.token, 'callSfu', { scope: 'b:b2', op: 'new' })).body.error.status, 'permission-denied');
  assert.equal((await asGuest(g.token, 'callSfu', { scope: 'c:call1', op: 'new' })).body.error.status, 'not-found');
  assert.equal((await asGuest(g.token, 'guestInvite', { boardId: 'b1' })).body.error.status, 'permission-denied');
  assert.equal((await asGuest(g.token, 'enterBoard', { boardId: 'b1' })).body.error.status, 'permission-denied');
  // руководитель закрыл ссылки: ни старый пропуск, ни старая ссылка больше не работают
  assert.equal((await t.call('guestRevoke', { boardId: 'b1' }, 'u2')).body.error.status, 'permission-denied');
  assert.ok((await t.call('guestRevoke', { boardId: 'b1' }, 'u1')).body.result.ok);
  assert.equal((await asGuest(g.token, 'callSfu', { scope: 'b:b1', op: 'new' })).body.error.status, 'unauthenticated');
  assert.equal((await join({ code: inv.code })).body.error.status, 'failed-precondition');
  // новая ссылка работает
  const inv2 = (await t.call('guestInvite', { boardId: 'b1' }, 'u1')).body.result;
  assert.ok((await join({ code: inv2.code })).body.result.token);
});
