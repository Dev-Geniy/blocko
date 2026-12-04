// Вход через Google для программы. Google не разрешает вход во встроенных окнах, поэтому
// вход идёт в обычном браузере, а готовый токен возвращается на этот компьютер (127.0.0.1).
'use strict';
const http = require('http');
const crypto = require('crypto');

function startLogin(openBrowser, pageUrl, timeoutMs = 5 * 60 * 1000) {
  const state = crypto.randomBytes(24).toString('hex');
  let server, timer, fail;
  const promise = new Promise((resolve, reject) => {
    const done = (error, token) => {
      clearTimeout(timer);
      server.close();
      if (error) reject(error); else resolve(token);
    };
    fail = (message) => done(new Error(message));
    server = http.createServer((req, res) => {
      const reply = (code, text) => {
        res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(`<!doctype html><meta charset="utf-8"><title>Blocko</title><body style="font-family:sans-serif;text-align:center;padding:60px"><h2>${text}</h2>`);
      };
      const port = server.address().port;
      if (req.method !== 'POST' || req.url !== '/callback' || req.headers.host !== `127.0.0.1:${port}`) return reply(404, 'Не найдено');
      let body = '';
      req.on('data', (chunk) => { body += chunk; if (body.length > 20000) req.destroy(); });
      req.on('end', () => {
        const form = new URLSearchParams(body);
        if (form.get('state') !== state || !form.get('idToken')) return reply(403, 'Ссылка устарела. Нажмите «Войти» в программе ещё раз.');
        reply(200, 'Готово! Вернитесь в программу Blocko — эту вкладку можно закрыть.');
        done(null, form.get('idToken'));
      });
    });
    server.on('error', (e) => done(e));
    server.listen(0, '127.0.0.1', () => {
      timer = setTimeout(() => fail('Время входа вышло'), timeoutMs);
      openBrowser(`${pageUrl}#port=${server.address().port}&state=${state}`);
    });
  });
  return { promise, cancel: () => fail('Вход отменён') };
}

module.exports = { startLogin };
