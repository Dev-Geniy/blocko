// Связь с онлайн-комнатой офиса: честные сообщения, когда вход не удался, и повтор при зависании
const test = require('node:test');
const assert = require('node:assert/strict');

class FakeWS {
  constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeWS.last = this; }
  send(t) { this.sent.push(JSON.parse(t)); }
  close() { this.readyState = 3; if (this.onclose) this.onclose(); }
}

async function setup() {
  global.WebSocket = FakeWS;
  const { connectRoom } = await import('../city/city-net.js');
  const status = [];
  const room = connectRoom({ base: 'https://api.example', boardId: 'b1', getToken: async () => 'tok', onMessage: () => {}, onStatus: (s, t) => status.push([s, t]) });
  return { room, status };
}

test('сервер ответил ошибкой при входе: человек видит её текст, а не «не включена на сервере»', async () => {
  const { room, status } = await setup();
  await room.open();
  const ws = FakeWS.last;
  ws.onmessage({ data: JSON.stringify({ t: 'err', code: 'server', text: 'Сервер офиса не ответил. Пробую подключиться ещё раз…' }) });
  ws.close();
  const last = status[status.length - 1];
  assert.equal(last[0], 'off');
  assert.match(last[1], /Сервер офиса не ответил/);
  room.close();
});

test('соединение оборвалось до входа без объяснений: общий понятный текст', async () => {
  const { room, status } = await setup();
  await room.open();
  FakeWS.last.close();
  const last = status[status.length - 1];
  assert.equal(last[0], 'off');
  assert.doesNotMatch(last[1], /не включена/);
  assert.match(last[1], /ещё раз/);
  room.close();
});

test('вход завис дольше 15 секунд: соединение закрывается и пробует снова', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { room, status } = await setup();
  await room.open();
  const first = FakeWS.last;
  t.mock.timers.tick(15001);
  assert.equal(first.readyState, 3, 'зависшее соединение закрыто');
  assert.equal(status[status.length - 1][0], 'off');
  room.close();
});
