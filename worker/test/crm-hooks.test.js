// Исходящие вебхуки CRM: настройка, подпись, одно событие на изменение, заявки с сайта.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { setup } from './helpers.js';
import { cleanHookUrl } from '../src/crm-hooks.js';

const B = 'b1';
const C = 'crm_1';
const HOOK = 'https://hook.example.com/blocko';

function hookSetup(status = 200) {
  const got = [];
  const t = setup({
    extraFetch: async (url, init) => {
      if (!url.startsWith('https://hook.example.com/')) return null;
      got.push({ url, headers: init.headers, body: init.body, data: JSON.parse(init.body) });
      return new Response('ok', { status });
    },
  });
  t.g.put(`boards/${B}`, { owner: 'u1', members: ['u1', 'u2', 'u3'], title: 'Агентство', users: { u2: { name: 'Марина' } } });
  t.g.put(`boards/${B}/crms/${C}`, {
    name: 'Продажи', createdBy: 'u1', currency: 'USD', access: { u1: 'admin', u2: 'edit', u3: 'view' }, members: ['u1', 'u2', 'u3'],
    stages: [{ id: 'st_new', name: 'Новая' }, { id: 'st_talk', name: 'Переговоры' }, { id: 'st_won', name: 'Успех', kind: 'won' }, { id: 'st_lost', name: 'Отказ', kind: 'lost' }],
  });
  return { t, got };
}
const clientPath = (id) => `boards/${B}/crms/${C}/clients/${id}`;

test('адрес вебхука: только публичный https', () => {
  assert.equal(cleanHookUrl(''), '');
  assert.equal(cleanHookUrl(' https://hook.eu1.make.com/abc '), 'https://hook.eu1.make.com/abc');
  for (const bad of ['http://hook.make.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://router.local/x', 'https://u:p@hook.make.com/x', 'ftp://x.com', 'не адрес', 'https://intranet/x']) {
    assert.throws(() => cleanHookUrl(bad), undefined, bad);
  }
});

test('настраивает только администратор CRM; секрет и метка modules.hooks', async () => {
  const { t } = hookSetup();
  const denied = await t.call('crmHookSave', { boardId: B, crmId: C, url: HOOK }, 'u2');
  assert.equal(denied.status, 403);
  const bad = await t.call('crmHookSave', { boardId: B, crmId: C, url: 'http://hook.example.com' }, 'u1');
  assert.equal(bad.status, 400);

  const r = await t.call('crmHookSave', { boardId: B, crmId: C, url: HOOK }, 'u1');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.enabled, true);
  assert.match(r.body.result.secret, /^whsec_[A-Za-z0-9_-]{32}$/);
  assert.equal(t.g.read(`boards/${B}/crms/${C}`).modules.hooks, true);

  const same = await t.call('crmHookSave', { boardId: B, crmId: C, url: HOOK }, 'u1');
  assert.equal(same.body.result.secret, r.body.result.secret);
  const rot = await t.call('crmHookSave', { boardId: B, crmId: C, rotate: true }, 'u1');
  assert.notEqual(rot.body.result.secret, r.body.result.secret);
  assert.equal(rot.body.result.url, HOOK);

  const off = await t.call('crmHookSave', { boardId: B, crmId: C, url: '' }, 'u1');
  assert.equal(off.body.result.enabled, false);
  assert.equal(t.g.read(`crm_hooks/${B}__${C}`), null);
  assert.equal(t.g.read(`boards/${B}/crms/${C}`).modules.hooks, false);
});

test('новый клиент, смена этапа и успех: одно событие на изменение, с подписью', async () => {
  const { t, got } = hookSetup();
  const { secret } = (await t.call('crmHookSave', { boardId: B, crmId: C, url: HOOK }, 'u1')).body.result;
  const now = Date.now();
  t.g.put(clientPath('cl_1'), { name: 'Олег', phone: '+380501112233', amount: 900, stage: 'st_new', ownerId: 'u2', source: 'Сайт', tags: ['vip'], createdAt: now, createdBy: 'u2' });

  const fire = (uid = 'u2') => t.call('crmHookFire', { boardId: B, crmId: C, clientId: 'cl_1' }, uid);
  let r = await fire();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.result.event, 'client.created');
  assert.equal(got.length, 1);
  const h = got[0].headers;
  assert.equal(h['X-Blocko-Event'], 'client.created');
  const expect = createHmac('sha256', secret).update(`${h['X-Blocko-Timestamp']}.${got[0].body}`).digest('hex');
  assert.equal(h['X-Blocko-Signature'], `sha256=${expect}`);
  const d = got[0].data;
  assert.equal(d.client.name, 'Олег');
  assert.equal(d.client.amount, 900);
  assert.deepEqual(d.client.stage, { id: 'st_new', name: 'Новая', kind: null });
  assert.deepEqual(d.client.owner, { id: 'u2', name: 'Марина' });
  assert.deepEqual(d.crm, { id: C, name: 'Продажи', currency: 'USD' });
  assert.equal(d.client.url, `https://blocko.cloud/crm.html?b=${B}&crm=${C}&client=cl_1`);

  // Повторный вызов без изменений ничего не шлёт
  r = await fire();
  assert.equal(r.body.result.sent, false);
  assert.equal(got.length, 1);

  t.g.put(clientPath('cl_1'), { ...t.g.read(clientPath('cl_1')), stage: 'st_talk' });
  r = await fire();
  assert.equal(got.at(-1).data.event, 'client.stage_changed');
  assert.deepEqual(got.at(-1).data.previousStage, { id: 'st_new', name: 'Новая', kind: null });

  t.g.put(clientPath('cl_1'), { ...t.g.read(clientPath('cl_1')), stage: 'st_won', closedAt: Date.now() });
  r = await fire();
  assert.equal(got.at(-1).data.event, 'client.won');
  assert.equal(got.length, 3);

  // Только участник, который ведёт клиентов
  const viewer = await fire('u3');
  assert.equal(viewer.status, 403);

  const v = await t.call('crmHookGet', { boardId: B, crmId: C }, 'u1');
  assert.equal(v.body.result.sent, 3);
  assert.equal(v.body.result.lastStatus, 200);
});

test('заявка с сайта сразу отправляет client.created', async () => {
  const { t, got } = hookSetup();
  await t.call('crmHookSave', { boardId: B, crmId: C, url: HOOK }, 'u1');
  const { url } = (await t.call('crmLeadsSave', { boardId: B, crmId: C, enabled: true }, 'u1')).body.result;
  const r = await t.req(new URL(url).pathname, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Ира', email: 'i@ex.com' }) });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(got.length, 1);
  assert.equal(got[0].data.event, 'client.created');
  assert.equal(got[0].data.client.id, r.body.id);
  assert.equal(got[0].data.client.email, 'i@ex.com');
  // Сайт после этого тоже может позвать crmHookFire: второго события не будет
  const again = await t.call('crmHookFire', { boardId: B, crmId: C, clientId: r.body.id }, 'u1');
  assert.equal(again.body.result.sent, false);
  assert.equal(got.length, 1);
});

test('пробное событие и запись ошибки сервиса; удаление проекта убирает настройки', async () => {
  const { t, got } = hookSetup(500);
  await t.call('crmHookSave', { boardId: B, crmId: C, url: HOOK }, 'u1');
  const r = await t.call('crmHookTest', { boardId: B, crmId: C }, 'u1');
  assert.equal(r.status, 200);
  assert.deepEqual({ ok: r.body.result.ok, status: r.body.result.status }, { ok: false, status: 500 });
  assert.equal(got[0].data.event, 'test');
  const v = (await t.call('crmHookGet', { boardId: B, crmId: C }, 'u1')).body.result;
  assert.equal(v.lastStatus, 500);
  assert.match(v.lastError, /500/);

  t.g.put(clientPath('cl_2'), { name: 'Нина', stage: 'st_new', ownerId: 'u1', createdAt: Date.now() });
  await t.call('crmHookFire', { boardId: B, crmId: C, clientId: 'cl_2' }, 'u1');
  assert.ok(t.g.paths().some((p) => p.startsWith('crm_hook_marks/')));
  const d = await t.call('deleteBoard', { boardId: B }, 'u1');
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(t.g.paths().filter((p) => p.startsWith('crm_hooks/') || p.startsWith('crm_hook_marks/')).length, 0);
});
