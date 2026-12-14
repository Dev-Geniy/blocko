// Уведомления в Telegram: одноразовая ссылка, вебхук (/start, /stop, блокировка бота),
// третий канал в проверке, упоминаниях и ежечасной рассылке.
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, BASE } from './helpers.js';
import { FirestoreRest } from '../src/firestore.js';
import { remindersCron } from '../src/reminders.js';
import { webhookSecret, sendTelegram } from '../src/telegram.js';

const TOKEN = '123456:TEST-token_abc';

/** Поддельный Bot API: запоминает вызовы, statusFor(chatId) — ответ на sendMessage */
function fakeTelegram(statusFor = () => 200) {
  const calls = [];
  const handler = async (url, init) => {
    const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url);
    if (!m) return null;
    assert.equal(m[1], TOKEN);
    const body = JSON.parse(init.body);
    calls.push({ method: m[2], body });
    if (m[2] === 'sendMessage') {
      const st = statusFor(String(body.chat_id));
      if (st === 403) return new Response(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }), { status: 403 });
      return new Response(JSON.stringify({ ok: st === 200, result: {} }), { status: st });
    }
    return new Response('{"ok":true,"result":true}', { status: 200 });
  };
  return { calls, handler, sent: () => calls.filter((c) => c.method === 'sendMessage') };
}

function tgSetup(statusFor) {
  let tg;
  const t = setup({ extraFetch: (url, init) => tg.handler(url, init) });
  tg = fakeTelegram(statusFor);
  t.env.TELEGRAM_BOT_TOKEN = TOKEN;
  t.env.TELEGRAM_BOT_USERNAME = 'blocko_pro_bot';
  return { t, tg };
}

async function webhook(t, update, secret) {
  return t.req('/tg/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret === undefined ? await webhookSecret(t.env) : secret },
    body: JSON.stringify(update),
  });
}
const msg = (chatId, text, from = { id: Number(chatId), first_name: 'Анна', username: 'anna_k' }) => ({ update_id: 1, message: { message_id: 1, chat: { id: Number(chatId), type: 'private' }, from, text } });
const codeOf = (url) => new URL(url).searchParams.get('start');

test('без токена бота: ссылки нет, вебхук не отвечает, канал выключен', async () => {
  const t = setup();
  const r = await t.call('telegramLink', {});
  assert.equal(r.body.error.status, 'failed-precondition');
  const g = await t.call('remindersGet', {});
  assert.deepEqual(g.body.result.tg, { linked: false, username: null, name: null, ready: false, bot: 'blocko_pro_bot' });
  const w = await t.req('/tg/webhook', { method: 'POST', body: '{}' });
  assert.equal(w.status, 404);
});

test('подключение: одноразовая ссылка → /start → чат привязан; повтор и чужой секрет не работают', async () => {
  const { t, tg } = tgSetup();
  let r = await t.call('telegramLink', { tz: 'Europe/Warsaw' });
  const { url } = r.body.result;
  assert.match(url, /^https:\/\/t\.me\/blocko_pro_bot\?start=[A-Za-z0-9_-]{32}$/);
  const hook = tg.calls.find((c) => c.method === 'setWebhook');
  assert.equal(hook.body.url, `${BASE}/tg/webhook`);
  assert.equal(hook.body.secret_token, await webhookSecret(t.env));
  assert.equal(t.g.read('reminders/u1').tz, 'Europe/Warsaw');

  // Вторая ссылка гасит первую, вебхук повторно не ставится
  r = await t.call('telegramLink', {});
  const code = codeOf(r.body.result.url);
  assert.equal(t.g.read(`tg_links/${codeOf(url)}`), null);
  assert.equal(tg.calls.filter((c) => c.method === 'setWebhook').length, 1);

  // Чужой секрет
  let w = await webhook(t, msg(555, `/start ${code}`), 'wrong');
  assert.equal(w.status, 403);
  assert.equal(t.g.read('reminders/u1').tg, undefined);

  w = await webhook(t, msg(555, `/start ${code}`));
  assert.equal(w.status, 200);
  const rec = t.g.read('reminders/u1');
  assert.equal(rec.tg.chatId, '555');
  assert.equal(rec.tg.username, 'anna_k');
  assert.equal(t.g.read('tg_chats/555').uid, 'u1');
  assert.equal(t.g.read(`tg_links/${code}`), null);
  assert.match(tg.sent().at(-1).body.text, /Telegram подключён/);

  const g = await t.call('remindersGet', {});
  assert.equal(g.body.result.tg.linked, true);
  assert.equal(g.body.result.tg.username, 'anna_k');

  // Тот же код второй раз — «ссылка устарела»
  await webhook(t, msg(777, `/start ${code}`));
  assert.match(tg.sent().at(-1).body.text, /устарела/);
  assert.equal(t.g.read('tg_chats/777'), null);

  // /start без кода и просто текст — подсказка
  await webhook(t, msg(888, '/start'));
  assert.match(tg.sent().at(-1).body.text, /Подключить Telegram/);
});

test('просроченная ссылка не привязывает', async () => {
  const { t, tg } = tgSetup();
  t.g.put('tg_links/abcdefghijklmnopqrstuvwxyz012345', { uid: 'u1', exp: Date.now() - 1000 });
  await webhook(t, msg(555, '/start abcdefghijklmnopqrstuvwxyz012345'));
  assert.equal(t.g.read('tg_chats/555'), null);
  assert.match(tg.sent().at(-1).body.text, /устарела/);
});

test('проверка, отключение кнопкой и командой /stop, остановка бота', async () => {
  const { t, tg } = tgSetup();
  t.g.put('reminders/u1', { tz: 'Europe/Kyiv', subs: [], tg: { chatId: '555', username: 'anna_k' } });
  t.g.put('tg_chats/555', { uid: 'u1' });

  let r = await t.call('remindersTest', { tg: true });
  assert.equal(r.body.result.tg, true);
  const test1 = tg.sent().at(-1).body;
  assert.equal(test1.chat_id, '555');
  assert.equal(test1.parse_mode, 'HTML');
  assert.match(test1.reply_markup.inline_keyboard[0][0].url, /^https:\/\/blocko\.cloud\//);

  r = await t.call('remindersSave', { tgUnlink: true });
  assert.equal(r.body.result.tg.linked, false);
  assert.equal(t.g.read('reminders/u1').tg, null);
  assert.equal(t.g.read('tg_chats/555'), null);

  // /stop
  t.g.put('reminders/u1', { tz: 'Europe/Kyiv', subs: [], tg: { chatId: '555' } });
  t.g.put('tg_chats/555', { uid: 'u1' });
  await webhook(t, msg(555, '/stop'));
  assert.equal(t.g.read('reminders/u1').tg, null);
  assert.match(tg.sent().at(-1).body.text, /отключены/);

  // Человек остановил бота в Telegram
  t.g.put('reminders/u1', { tz: 'Europe/Kyiv', subs: [], tg: { chatId: '555' } });
  t.g.put('tg_chats/555', { uid: 'u1' });
  await webhook(t, { update_id: 2, my_chat_member: { chat: { id: 555, type: 'private' }, new_chat_member: { status: 'kicked' } } });
  assert.equal(t.g.read('reminders/u1').tg, null);
  assert.equal(t.g.read('tg_chats/555'), null);
});

test('один чат на один аккаунт: новый аккаунт забирает чат у старого', async () => {
  const { t } = tgSetup();
  t.g.put('reminders/u2', { tg: { chatId: '555' } });
  t.g.put('tg_chats/555', { uid: 'u2' });
  const r = await t.call('telegramLink', {}, 'u1');
  await webhook(t, msg(555, `/start ${codeOf(r.body.result.url)}`));
  assert.equal(t.g.read('reminders/u1').tg.chatId, '555');
  assert.equal(t.g.read('reminders/u2').tg, null);
  assert.equal(t.g.read('tg_chats/555').uid, 'u1');
});

test('упоминание приходит в Telegram, даже без пуша и почты', async () => {
  const { t, tg } = tgSetup();
  t.g.put('boards/b1', { owner: 'u1', members: ['u1', 'u2'], title: 'Ремонт', users: { u1: { name: 'Анна' }, u2: { name: 'Борис' } } });
  t.g.put('reminders/u2', { subs: [], tz: 'Europe/Kyiv', tg: { chatId: '900' } });
  t.g.put('boards/b1/cards/c1', { title: 'Смета <важно>', comments: [{ id: 'k1', at: Date.now(), text: '@Борис глянь', user: { id: 'u1', name: 'Анна' }, mentions: ['u2'] }] });
  const r = await t.call('mentionNotify', { boardId: 'b1', cardId: 'c1', commentId: 'k1' });
  assert.deepEqual(r.body.result, { notified: 1 });
  const m = tg.sent().at(-1).body;
  assert.equal(m.chat_id, '900');
  assert.match(m.text, /^<b>Упоминание от Анна<\/b>\n«Смета &lt;важно&gt;»: @Борис глянь$/);
  assert.equal(m.reply_markup.inline_keyboard[0][0].url, 'https://blocko.cloud/board.html?b=b1&c=c1');
});

test('cron: напоминание в Telegram в 9 утра; заблокированный бот отвязывается', async () => {
  const { t, tg } = tgSetup((chatId) => (chatId === '666' ? 403 : 200));
  t.g.put('boards/b1', { owner: 'u1', members: ['u1', 'u2'], title: 'Ремонт', columns: [{ id: 'todo', name: 'Сделать' }, { id: 'ok', name: 'Готово' }] });
  t.g.put('boards/b1/cards/a', { title: 'Сдать отчёт', dueDate: '2026-12-14', columnId: 'todo', tags: ['tag_user_u1', 'tag_user_u2'] });
  t.g.put('reminders/u1', { tz: 'Europe/Kyiv', subs: [], tg: { chatId: '555' } });
  t.g.put('reminders/u2', { tz: 'Europe/Kyiv', subs: [], tg: { chatId: '666' } });
  t.g.put('tg_chats/666', { uid: 'u2' });
  const db = new FirestoreRest({ projectId: 'blocko-pro', serviceAccount: JSON.parse(t.env.FIREBASE_SERVICE_ACCOUNT), fetchImpl: t.g.fetch });
  const outside = async (url, init) => (await tg.handler(String(url), init)) || new Response('{}', { status: 404 });

  const r = await remindersCron(db, t.env, outside, new Date('2026-12-14T07:07:00Z'));
  assert.deepEqual(r, { users: 2, sent: 1 });
  const m = tg.sent().find((c) => c.body.chat_id === '555').body;
  assert.match(m.text, /^<b>Сегодня срок: 1 задача<\/b>\n«Сдать отчёт»$/);
  assert.equal(t.g.read('reminders/u2').tg, null);
  assert.equal(t.g.read('tg_chats/666'), null);
  assert.equal(t.g.read('reminders/u1').tg.chatId, '555');
});

test('sendTelegram: временная ошибка не отвязывает', async () => {
  const tg = fakeTelegram(() => 500);
  const st = await sendTelegram({ TELEGRAM_BOT_TOKEN: TOKEN }, (u, i) => tg.handler(u, i), '1', { title: 'x' });
  assert.equal(st, 'fail');
});
