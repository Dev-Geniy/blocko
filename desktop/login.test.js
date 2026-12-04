'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { startLogin } = require('./login');

const post = (port, body) => fetch(`http://127.0.0.1:${port}/callback`, {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body),
});

test('токен принимается только с правильным state', async () => {
  let params;
  const opened = new Promise((resolve) => {
    params = startLogin((url) => resolve(new URLSearchParams(url.split('#')[1])), 'https://blocko.cloud/desktop-login.html');
  });
  const p = await opened;
  assert.strictEqual((await post(p.get('port'), { state: 'чужой', idToken: 'x' })).status, 403);
  assert.strictEqual((await post(p.get('port'), { state: p.get('state'), idToken: 'abc' })).status, 200);
  assert.strictEqual(await params.promise, 'abc');
});

test('отмена завершает ожидание', async () => {
  let login;
  await new Promise((resolve) => { login = startLogin(resolve, 'https://blocko.cloud/desktop-login.html'); });
  login.cancel();
  await assert.rejects(login.promise, /отменён/);
});
