// =====================================================================
// Напоминания о сроках задач (ROADMAP 40): пуш на телефон и компьютер и письмо.
//
// reminders/{uid} — настройки (читает и пишет только сервер):
//   { push: bool, email: bool, emailAddr, name, tz, subs: [{ endpoint, p256dh, auth, at }], lastSent: 'YYYY-MM-DD' }
// Раз в час cron смотрит, у кого сейчас 9 утра по его часовому поясу, и шлёт одно
// напоминание в день: «Сегодня срок» и «Завтра срок» — только задачи, где человек отмечен
// (тег с его именем), не в колонке «Готово» и не в архиве.
//
// Пуш — стандарт Web Push (VAPID, шифрование aes128gcm, RFC 8291/8292), без сторонних сервисов.
// Ключи: VAPID_PUBLIC_KEY (wrangler.toml) и VAPID_PRIVATE_KEY (секрет GitHub).
// Письмо — Brevo, ключ BREVO_API_KEY (секрет GitHub), отправитель MAIL_FROM.
// Telegram — бот @blocko_pro_bot, ключ TELEGRAM_BOT_TOKEN (секрет GitHub), см. telegram.js.
// Нет ключа — этот канал просто молчит, остальное работает.
// =====================================================================
import { ApiError } from './firestore.js';
import { tgReady, tgView, deliverTelegram, unlinkTelegram, sendTelegram } from './telegram.js';
import { readDnd } from './dnd.js';

const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };
const DONE_RE = /готов|done|заверш|выполн|closed|закрыт|complete/i;
const SEND_HOUR = 9;
const MAX_SUBS = 10;
const MAX_USERS = 2000;
const enc = new TextEncoder();

// ---------- base64url ----------
export const b64u = (buf) => {
  let s = '';
  new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64u = (s) => {
  const t = String(s).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
};
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  parts.forEach((p) => { out.set(p, o); o += p.length; });
  return out;
};

// ---------- Web Push ----------
export async function vapidKey(env) {
  const pub = unb64u(env.VAPID_PUBLIC_KEY || '');
  const d = String(env.VAPID_PRIVATE_KEY || '').trim();
  if (pub.length !== 65 || !d) return null;
  return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

async function vapidAuth(endpoint, env, key) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: `mailto:${env.MAIL_FROM || 'noreply@blocko.cloud'}` })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bytes * 8));
}

/** Шифрование тела пуша (RFC 8291, aes128gcm). sub: { p256dh, auth } в base64url */
export async function encryptPush(sub, payload) {
  const uaPub = unb64u(sub.p256dh);
  const authSecret = unb64u(sub.auth);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const plain = concat(enc.encode(payload), new Uint8Array([2]));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plain));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  return concat(header, asPub, ct);
}

/** Отправить пуш. Возвращает HTTP-статус сервиса уведомлений (404/410 — подписки больше нет) */
export async function sendPush(sub, data, env, fetchImpl, key) {
  const k = key || await vapidKey(env);
  if (!k) return 0;
  const body = await encryptPush(sub, JSON.stringify(data));
  const res = await fetchImpl(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidAuth(sub.endpoint, env, k), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'normal' },
    body,
  });
  return res.status;
}

// ---------- письмо ----------
export async function sendMail(env, fetchImpl, to, subject, html, text) {
  const key = String(env.BREVO_API_KEY || '').trim();
  if (!key || !to) return false;
  const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: 'Blocko', email: env.MAIL_FROM || 'noreply@blocko.cloud' }, to: [{ email: to }], subject, htmlContent: html, textContent: text, tags: ['reminder'] }),
  });
  if (!res.ok) console.error('[reminders mail]', res.status, await res.text().catch(() => ''));
  return res.ok;
}

// ---------- даты ----------
function localParts(tz, now) {
  let f;
  try { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }); } catch (e) { f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }); }
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}
const addDay = (ymd) => { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
/** Дата срока карточки в часовом поясе человека: «2026-12-15» или «2026-12-15T18:00» */
function dueDay(due, tz) {
  const s = String(due || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : localParts(tz, new Date(t)).date;
}

// ---------- задачи человека ----------
/** Карточки доски со сроком «сегодня» или «завтра», где отмечен uid. board — данные доски */
export function dueTasksFor(board, boardId, cards, uid, name, today, tomorrow, tz) {
  const cols = (board.columns || []).map((c) => ({ id: String(c.id), name: String(c.name || ''), space: c.spaceId || 'default' }));
  const last = {}, per = {};
  cols.forEach((c) => { last[c.space] = c.id; per[c.space] = (per[c.space] || 0) + 1; });
  const byId = new Map(cols.map((c) => [c.id, c]));
  const doneCol = (c) => !!c && ((last[c.space] === c.id && per[c.space] > 1) || DONE_RE.test(c.name));
  const myTags = new Set([`tag_user_${uid}`, ...(board.tags || []).filter((t) => name && t && t.name === name).map((t) => t.id)]);
  const out = [];
  for (const card of cards) {
    if (!card || card.archived || !card.dueDate) continue;
    if (!(Array.isArray(card.tags) && card.tags.some((t) => myTags.has(t)))) continue;
    if (doneCol(byId.get(String(card.columnId)))) continue;
    const day = dueDay(card.dueDate, tz);
    if (day !== today && day !== tomorrow) continue;
    out.push({ id: String(card.id), title: String(card.title || 'Без названия').slice(0, 120), boardId, boardTitle: String(board.title || 'Проект').slice(0, 80), when: day === today ? 'today' : 'tomorrow' });
  }
  return out;
}

export const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };
const tasksWord = (n) => `${n} ${plural(n, 'задача', 'задачи', 'задач')}`;

/** Текст напоминания: заголовок, короткий текст для пуша, письмо */
export function buildMessage(tasks, site) {
  const today = tasks.filter((t) => t.when === 'today');
  const tomorrow = tasks.filter((t) => t.when === 'tomorrow');
  const title = today.length ? `Сегодня срок: ${tasksWord(today.length)}` : `Завтра срок: ${tasksWord(tomorrow.length)}`;
  const names = (list) => list.slice(0, 3).map((t) => `«${t.title}»`).join(', ') + (list.length > 3 ? ` и ещё ${list.length - 3}` : '');
  const bodyParts = [];
  if (today.length) bodyParts.push(names(today));
  if (tomorrow.length) bodyParts.push(`${today.length ? 'Завтра: ' : ''}${names(tomorrow)}`);
  const link = (t) => `${site}/board.html?b=${encodeURIComponent(t.boardId)}&c=${encodeURIComponent(t.id)}`;
  const one = tasks.length === 1 ? tasks[0] : null;
  const url = one ? `board.html?b=${encodeURIComponent(one.boardId)}&c=${encodeURIComponent(one.id)}` : `index.html?tool=tasks&scope=${today.length ? 'urgent' : 'dated'}`;
  const section = (head, list) => (list.length ? `<h3 style="margin:20px 0 8px;font:600 15px system-ui,sans-serif;color:#111">${head}</h3><ul style="margin:0;padding:0 0 0 18px">${list.map((t) => `<li style="margin:0 0 6px;font:14px/1.5 system-ui,sans-serif"><a href="${escHtml(link(t))}" style="color:#2563eb;text-decoration:none">${escHtml(t.title)}</a> <span style="color:#6b7280">· ${escHtml(t.boardTitle)}</span></li>`).join('')}</ul>` : '');
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px;font:14px/1.5 system-ui,sans-serif;color:#111">
    <p style="margin:0 0 4px;font-weight:700;font-size:18px">Blocko</p>
    <p style="margin:0;color:#374151">Напоминание о сроках ваших задач.</p>
    ${section('Сегодня срок', today)}${section('Завтра срок', tomorrow)}
    <p style="margin:24px 0 0"><a href="${escHtml(`${site}/${url}`)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Открыть в Blocko</a></p>
    <p style="margin:24px 0 0;color:#9ca3af;font-size:12px">Письма приходят, только когда есть задачи со сроком сегодня или завтра. Отключить: <a href="${escHtml(`${site}/index.html?tool=reminders`)}" style="color:#9ca3af">настройки напоминаний</a>.</p>
  </div>`;
  const text = `${title}\n\n${today.length ? `Сегодня:\n${today.map((t) => `- ${t.title} (${t.boardTitle}) ${link(t)}`).join('\n')}\n\n` : ''}${tomorrow.length ? `Завтра:\n${tomorrow.map((t) => `- ${t.title} (${t.boardTitle}) ${link(t)}`).join('\n')}\n\n` : ''}Отключить: ${site}/index.html?tool=reminders`;
  return { title, body: bodyParts.join('. '), url, html, text };
}

// ---------- операции сайта ----------
const cleanSub = (s) => {
  if (!s || typeof s !== 'object') return null;
  const endpoint = String(s.endpoint || '');
  const keys = s.keys || {};
  if (!/^https:\/\/[^\s]{10,800}$/.test(endpoint)) return null;
  const p256dh = String(keys.p256dh || ''), auth = String(keys.auth || '');
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return null;
  return { endpoint, p256dh, auth, at: Date.now() };
};
const validTz = (tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch (e) { return false; } };

function view(rec, env, endpoint) {
  const subs = (rec && rec.subs) || [];
  return {
    email: !!(rec && rec.email),
    emailAddr: (rec && rec.emailAddr) || null,
    push: subs.length > 0,
    pushHere: !!(endpoint && subs.some((s) => s.endpoint === endpoint)),
    devices: subs.length,
    vapidKey: env.VAPID_PUBLIC_KEY || null,
    pushReady: !!(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),
    mailReady: !!env.BREVO_API_KEY,
    tg: tgView(rec, env),
    hour: SEND_HOUR,
  };
}

async function remindersGet(ctx) {
  const rec = await ctx.db.get(`reminders/${ctx.uid}`);
  return view(rec, ctx.env, typeof ctx.data.endpoint === 'string' ? ctx.data.endpoint : '');
}

/** data: { email?: bool, tz?, subscribe?: PushSubscription JSON, unsubscribe?: endpoint } */
async function remindersSave(ctx) {
  const { uid, db, data, token, env } = ctx;
  const path = `reminders/${uid}`;
  const rec = (await db.get(path)) || {};
  let subs = Array.isArray(rec.subs) ? rec.subs : [];
  const next = { name: String(token.name || rec.name || '').slice(0, 80) };
  if (typeof data.tz === 'string' && validTz(data.tz)) next.tz = data.tz;
  else if (!rec.tz) next.tz = 'Europe/Kyiv';
  if (typeof data.email === 'boolean') {
    if (data.email && !token.email) throw err('failed-precondition', 'У аккаунта нет почты. Войдите через Google, чтобы получать письма.');
    next.email = data.email;
    next.emailAddr = data.email ? String(token.email).toLowerCase() : null;
  }
  let endpoint = '';
  if (data.subscribe !== undefined) {
    const sub = cleanSub(data.subscribe);
    if (!sub) throw err('invalid-argument', 'Некорректная подписка на уведомления.');
    endpoint = sub.endpoint;
    subs = [...subs.filter((s) => s.endpoint !== sub.endpoint), sub].slice(-MAX_SUBS);
  }
  if (typeof data.unsubscribe === 'string') {
    endpoint = data.unsubscribe;
    subs = subs.filter((s) => s.endpoint !== data.unsubscribe);
  }
  next.subs = subs;
  next.push = subs.length > 0;
  next.updatedAt = Date.now();
  if (data.tgUnlink === true && rec.tg && rec.tg.chatId) {
    const chatId = rec.tg.chatId;
    await unlinkTelegram(db, uid, chatId);
    next.tg = null;
    const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
    await sendTelegram(env, fetchImpl, chatId, { title: 'Telegram отключён от Blocko', body: 'Уведомления сюда больше не придут. Подключить снова можно в профиле Blocko → «Напоминания о сроках».' }).catch(() => {});
  }
  await db.set(path, next, { merge: true });
  return view({ ...rec, ...next }, env, endpoint);
}

/** Пробное напоминание: пуш на это устройство и/или письмо */
async function remindersTest(ctx) {
  const { uid, db, env, data } = ctx;
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  const rec = await db.get(`reminders/${uid}`);
  if (!rec) throw err('failed-precondition', 'Сначала включите напоминания.');
  const msg = { title: 'Проверка напоминаний Blocko', body: 'Так будут выглядеть напоминания о сроках задач.', url: 'index.html?tool=tasks&scope=dated', tag: 'blocko-reminder-test', type: 'reminder' };
  let push = 0, mail = false, tg = false;
  const subs = (rec.subs || []).filter((s) => !data.endpoint || s.endpoint === data.endpoint);
  for (const s of subs) { const st = await sendPush(s, msg, env, fetchImpl).catch(() => 0); if (st >= 200 && st < 300) push++; }
  if (data.mail && rec.email && rec.emailAddr) {
    mail = await sendMail(env, fetchImpl, rec.emailAddr, msg.title, `<div style="font:14px/1.5 system-ui,sans-serif;padding:24px"><p style="font-weight:700;font-size:18px;margin:0 0 8px">Blocko</p><p>${msg.body}</p></div>`, msg.body).catch(() => false);
  }
  if (data.tg && rec.tg && rec.tg.chatId) {
    tg = await deliverTelegram(db, env, fetchImpl, uid, rec, { title: msg.title, body: 'Так будут приходить напоминания о сроках задач, @упоминания и задачи на проверку.', url: msg.url });
  }
  return { push, mail, tg };
}

// ---------- @упоминание в комментарии (ROADMAP 17) ----------
// Сайт сохраняет комментарий с полями { id, at, mentions: [uid] } и зовёт mentionNotify.
// Сервер сам читает карточку: комментарий должен быть свежим и написан тем, кто зовёт;
// уведомление уходит только участникам проекта и только раз на комментарий.
// Канал — тот же, что у напоминаний: пуш на устройства и письмо, если человек их включил.
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MENTION_FRESH_MS = 10 * 60 * 1000;
const MAX_MENTIONS = 20;
const needId = (v, name) => { if (typeof v !== 'string' || !ID_RE.test(v)) throw err('invalid-argument', `Некорректный ${name}.`); return v; };

async function canReadBoard(db, boardId, uid) {
  const board = await db.get(`boards/${boardId}`);
  if (!board) throw err('not-found', 'Проект не найден.');
  const isOwner = board.owner === uid;
  if (!isOwner && !(board.members || []).includes(uid)) throw err('permission-denied', 'Нет доступа к проекту.');
  const hasPassword = board.hasPassword === true || (typeof board.password === 'string' && !!board.password);
  if (hasPassword && !isOwner) {
    const unlock = await db.get(`boards/${boardId}/unlocks/${uid}`);
    if (!unlock || !(Number(unlock.expiresAt) > Date.now())) throw err('permission-denied', 'Проект защищён паролем.');
  }
  return board;
}

/** Текст уведомления об упоминании */
export function buildMentionMessage({ author, cardTitle, boardTitle, text, boardId, cardId }, site) {
  const title = `Упоминание от ${author}`;
  const snippet = String(text || '').replace(/\s+/g, ' ').trim();
  const short = snippet.length > 140 ? `${snippet.slice(0, 139)}…` : snippet;
  const body = `«${cardTitle}»${short ? `: ${short}` : ''}`;
  const url = `board.html?b=${encodeURIComponent(boardId)}&c=${encodeURIComponent(cardId)}`;
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px;font:14px/1.5 system-ui,sans-serif;color:#111">
    <p style="margin:0 0 4px;font-weight:700;font-size:18px">Blocko</p>
    <p style="margin:0;color:#374151">${escHtml(author)} упоминает вас в комментарии к задаче «${escHtml(cardTitle)}» · ${escHtml(boardTitle)}.</p>
    ${short ? `<blockquote style="margin:16px 0 0;padding:10px 14px;border-left:3px solid #2563eb;background:#f3f4f6;border-radius:6px;color:#111">${escHtml(short)}</blockquote>` : ''}
    <p style="margin:24px 0 0"><a href="${escHtml(`${site}/${url}`)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Открыть задачу</a></p>
    <p style="margin:24px 0 0;color:#9ca3af;font-size:12px">Упоминания приходят туда же, куда напоминания о сроках. Отключить: <a href="${escHtml(`${site}/index.html?tool=reminders`)}" style="color:#9ca3af">настройки напоминаний</a>.</p>
  </div>`;
  const textOut = `${author} упоминает вас в комментарии к задаче «${cardTitle}» (${boardTitle}).\n\n${short ? `${short}\n\n` : ''}Открыть: ${site}/${url}\nОтключить: ${site}/index.html?tool=reminders`;
  return { title, body, url, html, text: textOut };
}

/** data: { boardId, cardId, commentId } */
async function mentionNotify(ctx) {
  const { uid, db, env, data } = ctx;
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  const boardId = needId(data.boardId, 'boardId');
  const cardId = needId(data.cardId, 'cardId');
  const commentId = needId(data.commentId, 'commentId');
  const board = await canReadBoard(db, boardId, uid);
  const card = await db.get(`boards/${boardId}/cards/${cardId}`);
  if (!card) throw err('not-found', 'Задача не найдена.');
  const comment = (Array.isArray(card.comments) ? card.comments : []).find((c) => c && c.id === commentId);
  if (!comment) throw err('not-found', 'Комментарий не найден.');
  if (!comment.user || comment.user.id !== uid) throw err('permission-denied', 'Это чужой комментарий.');
  if (!(Date.now() - Number(comment.at) < MENTION_FRESH_MS)) return { notified: 0, stale: true };

  const allowed = new Set([board.owner, ...(board.members || [])].filter(Boolean));
  const targets = [...new Set((Array.isArray(comment.mentions) ? comment.mentions : []).map(String))]
    .filter((t) => t !== uid && allowed.has(t)).slice(0, MAX_MENTIONS);
  if (!targets.length) return { notified: 0 };

  // Один раз на комментарий: повторный вызов ничего не шлёт
  const markPath = `mention_sent/${boardId}_${cardId}_${commentId}`;
  const fresh = await db.runTransaction(async (tx) => {
    if (await tx.get(markPath)) return false;
    tx.set(markPath, { by: uid, at: Date.now(), targets });
    return true;
  });
  if (!fresh) return { notified: 0, duplicate: true };

  const key = await vapidKey(env).catch(() => null);
  const mailOn = !!env.BREVO_API_KEY;
  if (!key && !mailOn && !tgReady(env)) return { notified: 0 };
  const site = String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');
  const users = board.users || {};
  const author = String((users[uid] && users[uid].name) || comment.user.name || 'Участник').slice(0, 80);
  const m = buildMentionMessage({
    author,
    cardTitle: String(card.title || 'Без названия').slice(0, 120),
    boardTitle: String(board.title || 'Проект').slice(0, 80),
    text: comment.text, boardId, cardId,
  }, site);

  let notified = 0;
  for (const t of targets) {
    if (await deliverTo(db, env, fetchImpl, key, mailOn, t, m, `blocko-mention-${commentId}`, 'mention')) notified++;
  }
  return { notified };
}

/** Пуш на все устройства человека, письмо и Telegram, если он их включил. true — хоть что-то дошло */
export async function deliverTo(db, env, fetchImpl, key, mailOn, t, m, tag, type) {
  const rec = await db.get(`reminders/${t}`).catch(() => null);
  if (!rec) return false;
  // «Не беспокоить»: звонки не шлём вовсе, остальное — без звука
  const quiet = await readDnd(db, t);
  if (quiet && type === 'call') return false;
  let got = false;
  const subs = Array.isArray(rec.subs) ? rec.subs : [];
  if (key && subs.length) {
    const alive = [];
    for (const s of subs) {
      const st = await sendPush(s, { title: m.title, body: m.body, url: m.url, tag, type, ...(quiet ? { silent: true } : {}) }, env, fetchImpl, key).catch(() => 0);
      if (st !== 404 && st !== 410) alive.push(s);
      if (st >= 200 && st < 300) got = true;
    }
    if (alive.length !== subs.length) await db.set(`reminders/${t}`, { subs: alive, push: alive.length > 0 }, { merge: true }).catch(() => {});
  }
  if (mailOn && rec.email && rec.emailAddr && await sendMail(env, fetchImpl, rec.emailAddr, m.title, m.html, m.text).catch(() => false)) got = true;
  if (await deliverTelegram(db, env, fetchImpl, t, rec, quiet ? { ...m, quiet: true } : m).catch(() => false)) got = true;
  return got;
}

/** Уведомить одного человека пушем, письмом и в Telegram (что он сам включил). true — хоть что-то дошло */
export async function notifyUser(db, env, fetchImpl, uid, m, tag, type) {
  const key = await vapidKey(env).catch(() => null);
  const mailOn = !!env.BREVO_API_KEY;
  if (!key && !mailOn && !tgReady(env)) return false;
  return deliverTo(db, env, fetchImpl, key, mailOn, uid, m, tag, type);
}

// ---------- задача ушла «На проверку» — автору (ROADMAP 42) ----------
// Сайт переносит карточку и зовёт reviewNotify. Сервер сам проверяет, что карточка сейчас
// в колонке проверки и что её автор — участник проекта, но не тот, кто переносил.
// Одна и та же задача в той же колонке — не чаще раза в 30 минут (перетаскивали туда-обратно).
export const REVIEW_RE = /провер|ревью|review|(^|[^a-z])qa([^a-z]|$)|согласов|утвержд|при[её]мк/i;
// «Проверено», «Согласовано», «Approved» — уже итог, а не ожидание проверки
const REVIEWED_RE = /(проверен|согласован|утвержд[её]н|принят)[оаы]?(?![а-яё])|reviewed|approved/i;
export const isReviewColumn = (name) => REVIEW_RE.test(String(name || '')) && !REVIEWED_RE.test(String(name || '')) && !DONE_RE.test(String(name || ''));
const REVIEW_REPEAT_MS = 30 * 60 * 1000;

export function buildReviewMessage({ mover, cardTitle, boardTitle, colName, boardId, cardId }, site) {
  const title = `На проверке: ${cardTitle}`;
  const body = `${mover} перенёс(ла) вашу задачу в «${colName}» · ${boardTitle}`;
  const url = `board.html?b=${encodeURIComponent(boardId)}&c=${encodeURIComponent(cardId)}`;
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px;font:14px/1.5 system-ui,sans-serif;color:#111">
    <p style="margin:0 0 4px;font-weight:700;font-size:18px">Blocko</p>
    <p style="margin:0;color:#374151">${escHtml(mover)} перенёс(ла) вашу задачу «${escHtml(cardTitle)}» в колонку «${escHtml(colName)}» · ${escHtml(boardTitle)}.</p>
    <p style="margin:24px 0 0"><a href="${escHtml(`${site}/${url}`)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Открыть задачу</a></p>
    <p style="margin:24px 0 0;color:#9ca3af;font-size:12px">Такие уведомления приходят туда же, куда напоминания о сроках. Отключить: <a href="${escHtml(`${site}/index.html`)}" style="color:#9ca3af">профиль → «Напоминания о сроках»</a>.</p>
  </div>`;
  const text = `${mover} перенёс(ла) вашу задачу «${cardTitle}» в «${colName}» (${boardTitle}).\n\nОткрыть: ${site}/${url}\nОтключить: ${site}/index.html (профиль → «Напоминания о сроках»)`;
  return { title, body, url, html, text };
}

/** data: { boardId, cardId } */
async function reviewNotify(ctx) {
  const { uid, db, env, data } = ctx;
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  const boardId = needId(data.boardId, 'boardId');
  const cardId = needId(data.cardId, 'cardId');
  const board = await canReadBoard(db, boardId, uid);
  const card = await db.get(`boards/${boardId}/cards/${cardId}`);
  if (!card) throw err('not-found', 'Задача не найдена.');
  if (card.archived) return { notified: 0 };
  const col = (Array.isArray(board.columns) ? board.columns : []).find((c) => c && String(c.id) === String(card.columnId));
  if (!col || !isReviewColumn(col.name)) return { notified: 0, notReview: true };
  const authorId = card.author && typeof card.author.id === 'string' ? card.author.id : null;
  const allowed = new Set([board.owner, ...(board.members || [])].filter(Boolean));
  if (!authorId || authorId === uid || !allowed.has(authorId)) return { notified: 0 };

  const markPath = `review_sent/${boardId}_${cardId}`;
  const colId = String(col.id);
  const fresh = await db.runTransaction(async (tx) => {
    const prev = await tx.get(markPath);
    if (prev && prev.col === colId && Date.now() - Number(prev.at) < REVIEW_REPEAT_MS) return false;
    tx.set(markPath, { by: uid, at: Date.now(), col: colId, to: authorId });
    return true;
  });
  if (!fresh) return { notified: 0, duplicate: true };

  const key = await vapidKey(env).catch(() => null);
  const mailOn = !!env.BREVO_API_KEY;
  if (!key && !mailOn && !tgReady(env)) return { notified: 0 };
  const site = String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');
  const users = board.users || {};
  const m = buildReviewMessage({
    mover: String((users[uid] && users[uid].name) || 'Участник').slice(0, 80),
    cardTitle: String(card.title || 'Без названия').slice(0, 120),
    boardTitle: String(board.title || 'Проект').slice(0, 80),
    colName: String(col.name || 'На проверке').slice(0, 60),
    boardId, cardId,
  }, site);
  const got = await deliverTo(db, env, fetchImpl, key, mailOn, authorId, m, `blocko-review-${cardId}`, 'review');
  return { notified: got ? 1 : 0 };
}

export const REMINDER_HANDLERS = { remindersGet, remindersSave, remindersTest, mentionNotify, reviewNotify };

// ---------- ежечасная рассылка ----------
export async function remindersCron(db, env, fetchImpl = (...a) => fetch(...a), now = new Date()) {
  const key = await vapidKey(env).catch(() => null);
  const mailOn = !!env.BREVO_API_KEY;
  const tgOn = tgReady(env);
  if (!key && !mailOn && !tgOn) return { users: 0, sent: 0 };
  const site = String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');
  const recs = await db.listDocs('reminders', MAX_USERS).catch(() => []);
  const boardCache = new Map();
  const loadBoard = async (id, data) => {
    if (!boardCache.has(id)) boardCache.set(id, db.listDocs(`boards/${id}/cards`, 3000).then((cards) => ({ data, cards: cards.map((c) => ({ id: c.id, ...c.data })) })).catch(() => ({ data, cards: [] })));
    return boardCache.get(id);
  };
  let users = 0, sent = 0;
  for (const { id: uid, data: rec } of recs) {
    const subs = Array.isArray(rec.subs) ? rec.subs : [];
    const wantPush = key && subs.length > 0;
    const wantMail = mailOn && rec.email && rec.emailAddr;
    const wantTg = tgOn && rec.tg && rec.tg.chatId;
    if (!wantPush && !wantMail && !wantTg) continue;
    const { date: today, hour } = localParts(rec.tz, now);
    if (hour !== SEND_HOUR || rec.lastSent === today) continue;
    users++;
    try {
      const tomorrow = addDay(today);
      const boards = await db.queryArrayContains('boards', 'members', uid, 200);
      const tasks = [];
      for (const b of boards) {
        const { data, cards } = await loadBoard(b.id, b.data);
        tasks.push(...dueTasksFor(data, b.id, cards, uid, rec.name || '', today, tomorrow, rec.tz));
      }
      await db.set(`reminders/${uid}`, { lastSent: today }, { merge: true });
      if (!tasks.length) continue;
      tasks.sort((a, b) => (a.when === b.when ? 0 : a.when === 'today' ? -1 : 1));
      const m = buildMessage(tasks, site);
      if (wantPush) {
        const alive = [];
        for (const s of subs) {
          const st = await sendPush(s, { title: m.title, body: m.body, url: m.url, tag: `blocko-reminder-${today}`, type: 'reminder' }, env, fetchImpl, key).catch(() => 0);
          if (st !== 404 && st !== 410) alive.push(s);
          if (st >= 200 && st < 300) sent++;
        }
        if (alive.length !== subs.length) await db.set(`reminders/${uid}`, { subs: alive, push: alive.length > 0 }, { merge: true });
      }
      if (wantMail && await sendMail(env, fetchImpl, rec.emailAddr, m.title, m.html, m.text).catch(() => false)) sent++;
      if (wantTg && await deliverTelegram(db, env, fetchImpl, uid, rec, m).catch(() => false)) sent++;
    } catch (e) {
      console.error('[reminders]', uid, e && e.message);
    }
  }
  return { users, sent };
}


// ---------- пробный месяц скоро закончится — владельцу (ROADMAP 47) ----------
// Раз в час: записи billing с plan == 'trial', у которых до конца 3 дня или меньше.
// Одно напоминание на каждый пробный период (billing.trialNoticeFor = trialEndsAt), в 9 утра по времени человека.
// Это сообщение о тарифе, поэтому письмо уходит на адрес аккаунта, даже если письма о сроках выключены.
const TRIAL_NOTICE_MS = 3 * 864e5;

export function buildTrialMessage({ endsAt, tz }, site) {
  let date;
  try { date = new Intl.DateTimeFormat('ru-RU', { timeZone: tz || 'Europe/Kyiv', day: 'numeric', month: 'long' }).format(new Date(endsAt)); } catch (e) { date = new Date(endsAt).toISOString().slice(0, 10); }
  const url = 'billing.html';
  const title = `Пробный месяц Blocko до ${date}`;
  const body = 'Потом проект перейдёт на бесплатный тариф: до 2 редакторов и 10 МБ. Сами деньги не спишутся.';
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px;font:14px/1.5 system-ui,sans-serif;color:#111">
    <p style="margin:0 0 4px;font-weight:700;font-size:18px">Blocko</p>
    <p style="margin:0 0 8px;font-weight:600">Пробный месяц «Команды» заканчивается ${escHtml(date)}.</p>
    <p style="margin:0;color:#374151">После этого ваши проекты перейдут на бесплатный тариф: до 2 редакторов и 10 МБ на команду. Данные никуда не денутся. Ничего не спишется само: у Blocko нет подписок и автосписаний. Если команде нужно больше, тариф можно продлить на странице оплаты.</p>
    <p style="margin:24px 0 0"><a href="${escHtml(`${site}/${url}`)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Открыть тариф</a></p>
  </div>`;
  const text = `Пробный месяц «Команды» в Blocko заканчивается ${date}.\n\nПосле этого проекты перейдут на бесплатный тариф: до 2 редакторов и 10 МБ на команду. Данные останутся. Ничего не спишется само: подписок и автосписаний нет.\n\nТариф: ${site}/${url}`;
  return { title, body, url, html, text };
}

export async function trialCron(db, env, fetchImpl = (...a) => fetch(...a), now = new Date()) {
  const key = await vapidKey(env).catch(() => null);
  const mailOn = !!env.BREVO_API_KEY;
  if (!key && !mailOn && !tgReady(env)) return { trials: 0, sent: 0 };
  const site = String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');
  const ms = now.getTime();
  const trials = await db.queryEq('billing', 'plan', 'trial', 500).catch(() => []);
  let due = 0, sent = 0;
  for (const { id: uid, data: b } of trials) {
    const endsAt = Number(b.trialEndsAt) || 0;
    if (!(endsAt > ms) || endsAt - ms > TRIAL_NOTICE_MS || Number(b.trialNoticeFor) === endsAt) continue;
    const rec = (await db.get(`reminders/${uid}`).catch(() => null)) || {};
    if (localParts(rec.tz, now).hour !== SEND_HOUR) continue;
    due++;
    try {
      // Сначала отметка, чтобы при сбое посередине не прислать дважды
      await db.set(`billing/${uid}`, { trialNoticeFor: endsAt }, { merge: true });
      const m = buildTrialMessage({ endsAt, tz: rec.tz }, site);
      let got = false;
      const subs = Array.isArray(rec.subs) ? rec.subs : [];
      if (key && subs.length) {
        const alive = [];
        for (const s of subs) {
          const st = await sendPush(s, { title: m.title, body: m.body, url: m.url, tag: `blocko-trial-${endsAt}`, type: 'trial' }, env, fetchImpl, key).catch(() => 0);
          if (st !== 404 && st !== 410) alive.push(s);
          if (st >= 200 && st < 300) got = true;
        }
        if (alive.length !== subs.length) await db.set(`reminders/${uid}`, { subs: alive, push: alive.length > 0 }, { merge: true }).catch(() => {});
      }
      const user = await db.get(`users/${uid}`).catch(() => null);
      const to = (user && user.email) || rec.emailAddr || '';
      if (mailOn && to && await sendMail(env, fetchImpl, to, m.title, m.html, m.text).catch(() => false)) got = true;
      if (await deliverTelegram(db, env, fetchImpl, uid, rec, { ...m, button: 'Открыть тариф' }).catch(() => false)) got = true;
      if (got) sent++;
    } catch (e) { console.error('[trialCron]', uid, e && e.message); }
  }
  return { trials: due, sent };
}
