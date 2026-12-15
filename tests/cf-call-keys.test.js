import { test } from 'node:test';
import assert from 'node:assert/strict';
import { secretNames, missing, makeCallKeys } from '../scripts/cf-call-keys.mjs';

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('имена секретов читаются из вывода wrangler, мусор не ломает', () => {
  assert.deepEqual([...secretNames('[{"name":"A","type":"secret_text"},{"name":"B"}]')], ['A', 'B']);
  assert.equal(secretNames('не json').size, 0);
});

test('ключи уже есть: ничего не создаётся и Cloudflare не вызывается', async () => {
  const names = new Set(['CF_REALTIME_APP_ID', 'CF_REALTIME_APP_SECRET', 'CF_TURN_KEY_ID', 'CF_TURN_KEY_TOKEN']);
  assert.deepEqual(missing(names), { sfu: false, turn: false });
  let calls = 0;
  const r = await makeCallKeys({ names, token: 't', account: 'a', fetchImpl: async () => { calls++; return reply(200, {}); } });
  assert.equal(calls, 0);
  assert.deepEqual(r.secrets, {});
});

test('ключей нет: создаются приложение Realtime и ключ TURN', async () => {
  const urls = [];
  const fetchImpl = async (url, opts) => {
    urls.push(url);
    assert.equal(opts.headers.Authorization, 'Bearer tok');
    if (url.endsWith('/realtime/sfu_apps')) return reply(201, { success: true, result: { uid: 'app1', secret: 's1' } });
    return reply(201, { success: true, result: { uid: 'turn1', key: 'k1' } });
  };
  const r = await makeCallKeys({ names: new Set(), token: 'tok', account: 'acc', fetchImpl });
  assert.deepEqual(r.secrets, { CF_REALTIME_APP_ID: 'app1', CF_REALTIME_APP_SECRET: 's1', CF_TURN_KEY_ID: 'turn1', CF_TURN_KEY_TOKEN: 'k1' });
  assert.deepEqual(urls, ['https://api.cloudflare.com/client/v4/accounts/acc/realtime/sfu_apps', 'https://api.cloudflare.com/client/v4/accounts/acc/realtime/turn_keys']);
  assert.ok(r.notes.every((n) => !n.includes('s1') && !n.includes('k1')), 'значения ключей не попадают в журнал');
});

test('нового пути нет: берётся старый путь calls/', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('/realtime/')) return reply(404, { success: false, errors: [{ code: 7003, message: 'No route for the URI' }] });
    if (url.endsWith('/calls/apps')) return reply(201, { success: true, result: { uid: 'app2', secret: 's2' } });
    return reply(201, { success: true, result: { uid: 'turn2', secret: 'k2' } });
  };
  const r = await makeCallKeys({ names: new Set(), token: 't', account: 'a', fetchImpl });
  assert.equal(r.secrets.CF_REALTIME_APP_ID, 'app2');
  assert.equal(r.secrets.CF_TURN_KEY_TOKEN, 'k2');
});

test('у токена нет права: предупреждение с подсказкой, ключи не пишутся', async () => {
  const fetchImpl = async () => reply(403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] });
  const r = await makeCallKeys({ names: new Set(), token: 't', account: 'a', fetchImpl });
  assert.deepEqual(r.secrets, {});
  assert.equal(r.notes.length, 2);
  assert.ok(r.notes.every((n) => n.startsWith('::warning::') && n.includes('Realtime → Edit')));
});

test('есть только ключ групповых звонков: создаётся один TURN', async () => {
  const names = new Set(['CF_REALTIME_APP_ID', 'CF_REALTIME_APP_SECRET']);
  const urls = [];
  const fetchImpl = async (url) => { urls.push(url); return reply(201, { success: true, result: { uid: 'turn3', key: 'k3' } }); };
  const r = await makeCallKeys({ names, token: 't', account: 'a', fetchImpl });
  assert.equal(urls.length, 1);
  assert.ok(urls[0].endsWith('/realtime/turn_keys'));
  assert.deepEqual(Object.keys(r.secrets), ['CF_TURN_KEY_ID', 'CF_TURN_KEY_TOKEN']);
});
