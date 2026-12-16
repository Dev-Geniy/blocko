// =====================================================================
// Уведомления в Telegram — третий канал напоминаний рядом с пушем и письмом.
//
// Один бот на всех (@blocko_pro_bot, имя — TELEGRAM_BOT_USERNAME в wrangler.toml,
// токен — секрет GitHub TELEGRAM_BOT_TOKEN). Нет токена — канал просто молчит.
//
// Подключение:
//   1) сайт зовёт telegramLink → сервер создаёт одноразовый код tg_links/{код} на 30 минут
//      и отдаёт ссылку t.me/<бот>?start=<код>;
//   2) человек жмёт «Start», Telegram присылает /start <код> на POST /tg/webhook;
//   3) сервер запоминает чат: reminders/{uid}.tg = { chatId, username, firstName, at }
//      и обратную связь tg_chats/{chatId} = { uid } (для /stop).
// Отключение: кнопка в Blocko (remindersSave { tgUnlink: true }), команда /stop,
// остановка бота в Telegram или ошибка «бот заблокирован» при отправке.
//
// Вебхук регистрируется сам при первом telegramLink (и после смены адреса сервера).
// Секрет вебхука выводится из токена (HMAC), отдельный секрет не нужен.
// Telegram-бот не может написать первым: без «Start» уведомлений нет.
// =====================================================================
import { ApiError } from './firestore.js';

const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };
const enc = new TextEncoder();
export const TG_API = 'https://api.telegram.org';
const LINK_TTL_MS = 30 * 60 * 1000;
const WEBHOOK_RECHECK_MS = 24 * 3600 * 1000;
export const WEBHOOK_PATH = '/tg/webhook';
const CODE_RE = /^[A-Za-z0-9_-]{16,64}$/;

const b64u = (buf) => {
  let s = '';
  new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const siteOf = (env) => String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');

export const tgToken = (env) => String(env.TELEGRAM_BOT_TOKEN || '').trim();
export const tgReady = (env) => !!tgToken(env);
export const botName = (env) => String(env.TELEGRAM_BOT_USERNAME || 'blocko_pro_bot').replace(/^@/, '').trim();

/** Секрет вебхука: HMAC-SHA256(токен, «blocko-telegram-webhook»), 43 символа base64url */
export async function webhookSecret(env) {
  const key = await crypto.subtle.importKey('raw', enc.encode(tgToken(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode('blocko-telegram-webhook')));
}

/** Вызов Bot API. Возвращает { ok, status, json } и никогда не бросает */
export async function tgCall(env, fetchImpl, method, body) {
  try {
    const res = await fetchImpl(`${TG_API}/bot${tgToken(env)}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok && json.ok !== false, status: res.status, json };
  } catch (e) {
    return { ok: false, status: 0, json: {} };
  }
}

// Чат больше не доступен: человек остановил бота, удалил аккаунт или чат не найден
const GONE_RE = /blocked by the user|user is deactivated|chat not found|bot was kicked|PEER_ID_INVALID/i;

/**
 * Отправить уведомление. m: { title, body, url } (url — путь сайта, как у пуша).
 * Возвращает 'ok' | 'gone' (чата больше нет — отвязать) | 'fail'
 */
export async function sendTelegram(env, fetchImpl, chatId, m) {
  if (!tgReady(env) || !chatId) return 'fail';
  const text = `<b>${escHtml(m.title || 'Blocko')}</b>${m.body ? `\n${escHtml(m.body)}` : ''}`.slice(0, 4000);
  const body = { chat_id: String(chatId), text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } };
  if (m.quiet) body.disable_notification = true; // «Не беспокоить» — без звука
  if (m.url) body.reply_markup = { inline_keyboard: [[{ text: m.button || 'Открыть в Blocko', url: `${siteOf(env)}/${String(m.url).replace(/^\/+/, '')}` }]] };
  const r = await tgCall(env, fetchImpl, 'sendMessage', body);
  if (r.ok) return 'ok';
  const desc = String((r.json && r.json.description) || '');
  if (r.status === 403 || (r.status === 400 && GONE_RE.test(desc))) return 'gone';
  console.error('[telegram send]', r.status, desc);
  return 'fail';
}

/** Отвязать Telegram у человека (и обратную ссылку чата) */
export async function unlinkTelegram(db, uid, chatId) {
  await db.set(`reminders/${uid}`, { tg: null }, { merge: true }).catch(() => {});
  if (chatId) await db.delete(`tg_chats/${chatId}`).catch(() => {});
}

/** Доставить сообщение в Telegram человеку с записью rec. true — дошло */
export async function deliverTelegram(db, env, fetchImpl, uid, rec, m) {
  const chatId = rec && rec.tg && rec.tg.chatId;
  if (!tgReady(env) || !chatId) return false;
  const st = await sendTelegram(env, fetchImpl, chatId, m);
  if (st === 'gone') await unlinkTelegram(db, uid, chatId);
  return st === 'ok';
}

/** Состояние для окна настроек */
export function tgView(rec, env) {
  const tg = rec && rec.tg && rec.tg.chatId ? rec.tg : null;
  return {
    linked: !!tg,
    username: tg && tg.username ? String(tg.username) : null,
    name: tg && tg.firstName ? String(tg.firstName) : null,
    ready: tgReady(env),
    bot: botName(env),
  };
}

// ---------- вебхук: регистрация ----------
async function ensureWebhook(db, env, fetchImpl, origin) {
  if (!origin || !/^https:\/\//.test(origin)) return false;
  const url = `${origin}${WEBHOOK_PATH}`;
  const meta = await db.get('tg_meta/webhook').catch(() => null);
  if (meta && meta.url === url && Date.now() - Number(meta.at) < WEBHOOK_RECHECK_MS) return true;
  const r = await tgCall(env, fetchImpl, 'setWebhook', {
    url,
    secret_token: await webhookSecret(env),
    allowed_updates: ['message', 'my_chat_member'],
  });
  if (!r.ok) { console.error('[telegram setWebhook]', r.status, r.json && r.json.description); return false; }
  await db.set('tg_meta/webhook', { url, at: Date.now() }).catch(() => {});
  return true;
}

// ---------- операции сайта ----------
/** Одноразовая ссылка на бота: t.me/<бот>?start=<код> */
async function telegramLink(ctx) {
  const { uid, db, env, token, data } = ctx;
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  if (!tgReady(env)) throw err('failed-precondition', 'Telegram ещё настраивается на сервере. Попробуйте позже.');
  await ensureWebhook(db, env, fetchImpl, ctx.origin);
  const path = `reminders/${uid}`;
  const rec = (await db.get(path)) || {};
  if (rec.tgLink && CODE_RE.test(String(rec.tgLink))) await db.delete(`tg_links/${rec.tgLink}`).catch(() => {});
  const code = b64u(crypto.getRandomValues(new Uint8Array(24)));
  const expiresAt = Date.now() + LINK_TTL_MS;
  await db.set(`tg_links/${code}`, { uid, exp: expiresAt });
  const next = { tgLink: code };
  if (!rec.name && token.name) next.name = String(token.name).slice(0, 80);
  if (!rec.tz) {
    let tz = 'Europe/Kyiv';
    if (typeof data.tz === 'string') { try { new Intl.DateTimeFormat('en', { timeZone: data.tz }); tz = data.tz; } catch (e) { /* остаётся Киев */ } }
    next.tz = tz;
  }
  await db.set(path, next, { merge: true });
  return { url: `https://t.me/${botName(env)}?start=${code}`, bot: botName(env), expiresAt };
}

export const TELEGRAM_HANDLERS = { telegramLink };

// ---------- вебхук: приём сообщений бота ----------
const HINT = 'Чтобы получать уведомления Blocko, откройте Blocko → профиль → «Напоминания о сроках» и нажмите «Подключить Telegram».';

async function reply(env, fetchImpl, chatId, text, withSite) {
  const body = { chat_id: String(chatId), text, link_preview_options: { is_disabled: true } };
  if (withSite) body.reply_markup = { inline_keyboard: [[{ text: 'Открыть Blocko', url: `${siteOf(env)}/index.html?tool=reminders` }]] };
  await tgCall(env, fetchImpl, 'sendMessage', body);
}

async function linkChat(db, code, chat, from) {
  const chatId = String(chat.id);
  return db.runTransaction(async (tx) => {
    const link = await tx.get(`tg_links/${code}`);
    if (!link || !link.uid || !(Number(link.exp) > Date.now())) return null;
    const uid = String(link.uid);
    const prev = await tx.get(`tg_chats/${chatId}`);
    const rec = (await tx.get(`reminders/${uid}`)) || {};
    tx.delete(`tg_links/${code}`);
    // Этот чат был у другого аккаунта Blocko — там отвязываем
    if (prev && prev.uid && prev.uid !== uid) tx.set(`reminders/${prev.uid}`, { tg: null }, { merge: true });
    // У человека был другой чат — убираем старую обратную ссылку
    if (rec.tg && rec.tg.chatId && String(rec.tg.chatId) !== chatId) tx.delete(`tg_chats/${rec.tg.chatId}`);
    tx.set(`tg_chats/${chatId}`, { uid, at: Date.now() });
    tx.set(`reminders/${uid}`, {
      tg: {
        chatId,
        username: from && from.username ? String(from.username).slice(0, 64) : null,
        firstName: from && from.first_name ? String(from.first_name).slice(0, 64) : null,
        at: Date.now(),
      },
      tgLink: null,
    }, { merge: true });
    return uid;
  });
}

async function unlinkChat(db, chatId) {
  const map = await db.get(`tg_chats/${chatId}`).catch(() => null);
  if (!map || !map.uid) return false;
  const rec = await db.get(`reminders/${map.uid}`).catch(() => null);
  if (rec && rec.tg && String(rec.tg.chatId) === String(chatId)) await db.set(`reminders/${map.uid}`, { tg: null }, { merge: true });
  await db.delete(`tg_chats/${chatId}`).catch(() => {});
  return true;
}

export async function processUpdate(db, env, fetchImpl, upd) {
  const member = upd && upd.my_chat_member;
  if (member && member.chat && member.new_chat_member && ['kicked', 'left'].includes(member.new_chat_member.status)) {
    await unlinkChat(db, String(member.chat.id));
    return 'stopped';
  }
  const msg = upd && upd.message;
  if (!msg || !msg.chat || msg.chat.type !== 'private' || typeof msg.text !== 'string') return 'ignored';
  const chatId = String(msg.chat.id);
  const text = msg.text.trim();
  const start = /^\/start(?:@\w+)?(?:\s+(\S+))?$/.exec(text);
  if (start) {
    const code = start[1];
    if (!code) { await reply(env, fetchImpl, chatId, `Привет! Это бот уведомлений Blocko.\n\n${HINT}`, true); return 'hint'; }
    const uid = CODE_RE.test(code) ? await linkChat(db, code, msg.chat, msg.from) : null;
    if (!uid) { await reply(env, fetchImpl, chatId, `Ссылка устарела или уже использована.\n\n${HINT}`, true); return 'expired'; }
    await reply(env, fetchImpl, chatId, 'Готово, Telegram подключён к Blocko ✅\n\nСюда будут приходить напоминания о сроках задач, @упоминания в комментариях и задачи, отправленные вам на проверку.\n\nОтключить: команда /stop или в Blocko → профиль → «Напоминания о сроках».');
    return 'linked';
  }
  if (/^\/stop(?:@\w+)?$/.test(text)) {
    const had = await unlinkChat(db, chatId);
    await reply(env, fetchImpl, chatId, had ? 'Уведомления Blocko в Telegram отключены. Подключить снова можно в Blocko → профиль → «Напоминания о сроках».' : `Этот чат не подключён к Blocko.\n\n${HINT}`, !had);
    return had ? 'unlinked' : 'hint';
  }
  const linked = await db.get(`tg_chats/${chatId}`).catch(() => null);
  await reply(env, fetchImpl, chatId, linked
    ? 'Этот бот только присылает уведомления Blocko. Задачи и ответы — в самом Blocko. Отключить уведомления: /stop'
    : HINT, !linked);
  return 'hint';
}

/** POST /tg/webhook — сюда Telegram присылает сообщения боту */
export async function handleTelegramWebhook(request, env, getDb, fetchImpl) {
  const ok = () => new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (request.method !== 'POST' || !tgReady(env)) return new Response('Not found', { status: 404 });
  const got = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (got !== await webhookSecret(env)) return new Response('Forbidden', { status: 403 });
  let upd = null;
  try { upd = await request.json(); } catch (e) { return ok(); }
  // Ошибки только в журнал: иначе Telegram будет повторять одно и то же обновление
  try { await processUpdate(getDb(), env, fetchImpl, upd); } catch (e) { console.error('[telegram webhook]', e && e.stack ? e.stack : e); }
  return ok();
}
