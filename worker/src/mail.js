// =====================================================================
// Рассылки по почте через Brevo — аккаунт клиента, его ключ API.
//
// Blocko — удобный интерфейс поверх Brevo: списки контактов, импорт, редактор писем, рассылки,
// индивидуальные письма и статистика. Контакты, отписки и отправка живут в аккаунте Brevo клиента
// (там же лимиты тарифа: бесплатно 300 писем в день), Blocko хранит только ключ и черновики писем.
//
// mail_secrets/{uid} — ключ Brevo, зашифрован AES-GCM (ключ шифрования выводится из сервисного
//   аккаунта Firebase, который есть только у Worker). Читать и писать может только сервер.
// Все обращения к Brevo — отсюда: ключ никогда не уходит в браузер.
// =====================================================================
import { ApiError } from './firestore.js';

const BREVO = 'https://api.brevo.com/v3';
const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };
const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,190}\.[^\s@<>"',;]{2,24}$/;
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '');
const int = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };
export const normEmail = (v) => { const e = str(v, 254).toLowerCase(); return EMAIL_RE.test(e) ? e : ''; };

const MAX_HTML = 900000;          // письмо — до ~0,9 МБ HTML
const MAX_IMPORT = 5000;          // контактов за один вызов импорта (браузер шлёт частями)
const MAX_TO = 50;                // получателей индивидуального письма

// ---------- шифрование ключа ----------
const enc = new TextEncoder();
const b64 = (buf) => { let s = ''; new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function cryptoKey(env) {
  const sa = String(env.FIREBASE_SERVICE_ACCOUNT || '');
  if (!sa) throw err('failed-precondition', 'Сервер не настроен.');
  const base = await crypto.subtle.importKey('raw', enc.encode(sa), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('blocko-mail-v1'), info: enc.encode('brevo-api-key') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealKey(env, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(env), enc.encode(plain));
  return `v1.${b64(iv)}.${b64(ct)}`;
}
export async function openKey(env, sealed) {
  const [v, iv, ct] = String(sealed || '').split('.');
  if (v !== 'v1' || !iv || !ct) throw err('failed-precondition', 'Подключите Brevo заново.');
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await cryptoKey(env), unb64(ct));
    return new TextDecoder().decode(pt);
  } catch (e) { throw err('failed-precondition', 'Ключ Brevo нужно подключить заново.'); }
}

// ---------- запросы к Brevo ----------
async function brevo(ctx, key, method, path, body) {
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  let res;
  try {
    res = await fetchImpl(BREVO + path, {
      method,
      headers: { 'api-key': key, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) { throw err('unavailable', 'Brevo не отвечает. Попробуйте через минуту.'); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  if (res.ok) return data || {};
  const msg = str(data && data.message, 300);
  if (res.status === 401) throw err('permission-denied', 'Brevo не принял ключ API: проверьте его или создайте новый в Brevo → SMTP и API → Ключи API.');
  if (res.status === 402) throw err('resource-exhausted', `Лимит тарифа Brevo исчерпан${msg ? `: ${msg}` : ''}. Бесплатно — 300 писем в день.`);
  if (res.status === 429) throw err('resource-exhausted', 'Слишком много запросов к Brevo. Подождите минуту.');
  if (res.status === 404) throw err('not-found', msg ? `Brevo: ${msg}` : 'Не найдено в Brevo.');
  if (res.status >= 400 && res.status < 500) throw err('invalid-argument', msg ? `Brevo: ${msg}` : 'Brevo отклонил запрос.');
  throw err('unavailable', 'Brevo временно недоступен. Попробуйте позже.');
}

async function keyOf(ctx) {
  const rec = await ctx.db.get(`mail_secrets/${ctx.uid}`);
  if (!rec || !rec.key) throw err('failed-precondition', 'Сначала подключите Brevo.');
  return openKey(ctx.env, rec.key);
}
const call = async (ctx, method, path, body) => brevo(ctx, await keyOf(ctx), method, path, body);

function accountSummary(a) {
  const plans = Array.isArray(a.plan) ? a.plan : [];
  const send = plans.find((p) => p && (p.creditsType === 'sendLimit' || p.type === 'free')) || plans[0] || {};
  return {
    email: str(a.email, 254), company: str(a.companyName, 120), name: str(`${a.firstName || ''} ${a.lastName || ''}`, 120),
    plan: str(send.type, 40) || 'free', credits: Number.isFinite(Number(send.credits)) ? Number(send.credits) : null,
    creditsType: str(send.creditsType, 40), endDate: str(send.endDate, 40),
  };
}

// ---------- подключение ----------
async function mailConnect(ctx) {
  const { db, uid, data, env } = ctx;
  const key = str(data.apiKey, 200);
  if (!/^xkeysib-[A-Za-z0-9-]{20,}$/.test(key)) throw err('invalid-argument', 'Это не похоже на ключ API Brevo. Он начинается с «xkeysib-». Brevo → SMTP и API → Ключи API → Создать ключ.');
  const account = accountSummary(await brevo(ctx, key, 'GET', '/account'));
  await db.set(`mail_secrets/${uid}`, { key: await sealKey(env, key), tail: key.slice(-4), account, connectedAt: Date.now() });
  return { connected: true, tail: key.slice(-4), account };
}

async function mailDisconnect(ctx) {
  await ctx.db.delete(`mail_secrets/${ctx.uid}`).catch(() => {});
  return { connected: false };
}

async function mailStatus(ctx) {
  const rec = await ctx.db.get(`mail_secrets/${ctx.uid}`);
  if (!rec || !rec.key) return { connected: false };
  try {
    const account = accountSummary(await brevo(ctx, await openKey(ctx.env, rec.key), 'GET', '/account'));
    return { connected: true, tail: rec.tail || '', account };
  } catch (e) {
    if (e.code === 'permission-denied' || e.code === 'failed-precondition') return { connected: false, broken: true, tail: rec.tail || '', message: e.message };
    return { connected: true, tail: rec.tail || '', account: rec.account || null, offline: true };
  }
}

// ---------- списки ----------
async function folderId(ctx) {
  const f = await call(ctx, 'GET', '/contacts/folders?limit=50&offset=0');
  const list = (f && f.folders) || [];
  const ours = list.find((x) => x.name === 'Blocko') || list[0];
  if (ours) return ours.id;
  return (await call(ctx, 'POST', '/contacts/folders', { name: 'Blocko' })).id;
}

async function mailLists(ctx) {
  const out = [];
  for (let offset = 0; offset < 500; offset += 50) {
    const r = await call(ctx, 'GET', `/contacts/lists?limit=50&offset=${offset}&sort=desc`);
    const lists = (r && r.lists) || [];
    lists.forEach((l) => out.push({ id: l.id, name: str(l.name, 120), subscribers: Number(l.uniqueSubscribers ?? l.totalSubscribers ?? 0), blacklisted: Number(l.totalBlacklisted || 0) }));
    if (lists.length < 50) break;
  }
  return { lists: out };
}

async function mailListSave(ctx) {
  const { data } = ctx;
  const name = str(data.name, 80);
  if (!name) throw err('invalid-argument', 'Назовите список.');
  const id = int(data.id);
  if (id) { await call(ctx, 'PUT', `/contacts/lists/${id}`, { name }); return { id, name }; }
  const r = await call(ctx, 'POST', '/contacts/lists', { name, folderId: await folderId(ctx) });
  return { id: r.id, name };
}

async function mailListDelete(ctx) {
  const id = int(ctx.data.id);
  if (!id) throw err('invalid-argument', 'Не указан список.');
  await call(ctx, 'DELETE', `/contacts/lists/${id}`);
  return { ok: true };
}

// ---------- контакты ----------
function contactOut(c) {
  const a = c.attributes || {};
  return {
    email: str(c.email, 254), firstName: str(a.FIRSTNAME, 80), lastName: str(a.LASTNAME, 80),
    unsubscribed: !!c.emailBlacklisted, listIds: Array.isArray(c.listIds) ? c.listIds.slice(0, 50) : [], createdAt: str(c.createdAt, 40),
  };
}

async function mailContacts(ctx) {
  const { data } = ctx;
  const listId = int(data.listId);
  const limit = Math.min(500, int(data.limit) || 100);
  const offset = Math.max(0, Number(data.offset) || 0);
  const path = listId ? `/contacts/lists/${listId}/contacts?limit=${limit}&offset=${offset}&sort=desc` : `/contacts?limit=${Math.min(limit, 1000)}&offset=${offset}&sort=desc`;
  const r = await call(ctx, 'GET', path);
  return { contacts: ((r && r.contacts) || []).map(contactOut), count: Number((r && r.count) || 0) };
}

/** Импорт: только с подтверждением, что получатели дали согласие */
async function mailImport(ctx) {
  const { data } = ctx;
  if (data.consent !== true) throw err('failed-precondition', 'Подтвердите, что у вас есть согласие получателей на рассылку.');
  const listIds = (Array.isArray(data.listIds) ? data.listIds : [data.listId]).map(int).filter(Boolean).slice(0, 10);
  if (!listIds.length) throw err('invalid-argument', 'Выберите список.');
  const raw = Array.isArray(data.contacts) ? data.contacts : [];
  if (raw.length > MAX_IMPORT) throw err('invalid-argument', `За раз — до ${MAX_IMPORT} контактов.`);
  const seen = new Set();
  const rows = [];
  let skipped = 0;
  for (const c of raw) {
    const email = normEmail(c && c.email);
    if (!email || seen.has(email)) { skipped++; continue; }
    seen.add(email);
    const attributes = {};
    const fn = str(c.firstName, 80), ln = str(c.lastName, 80);
    if (fn) attributes.FIRSTNAME = fn;
    if (ln) attributes.LASTNAME = ln;
    rows.push({ email, attributes });
  }
  if (!rows.length) throw err('invalid-argument', 'В файле нет корректных адресов почты.');
  if (rows.length === 1) {
    await call(ctx, 'POST', '/contacts', { email: rows[0].email, attributes: rows[0].attributes, listIds, updateEnabled: true });
    return { imported: 1, skipped, processId: null };
  }
  const r = await call(ctx, 'POST', '/contacts/import', { jsonBody: rows, listIds, updateExistingContacts: true, emptyContactsAttributes: false, disableNotification: true });
  return { imported: rows.length, skipped, processId: r.processId || null };
}

async function mailContactsRemove(ctx) {
  const listId = int(ctx.data.listId);
  const emails = (Array.isArray(ctx.data.emails) ? ctx.data.emails : []).map(normEmail).filter(Boolean).slice(0, 150);
  if (!listId || !emails.length) throw err('invalid-argument', 'Выберите контакты.');
  await call(ctx, 'POST', `/contacts/lists/${listId}/contacts/remove`, { emails });
  return { removed: emails.length };
}

// ---------- отправители ----------
async function mailSenders(ctx) {
  const r = await call(ctx, 'GET', '/senders');
  return { senders: ((r && r.senders) || []).map((s) => ({ id: s.id, name: str(s.name, 120), email: str(s.email, 254), active: s.active !== false })) };
}

async function mailSenderAdd(ctx) {
  const email = normEmail(ctx.data.email);
  const name = str(ctx.data.name, 70);
  if (!email || !name) throw err('invalid-argument', 'Укажите имя и почту отправителя.');
  const r = await call(ctx, 'POST', '/senders', { name, email });
  return { id: r.id, email, name };
}

function senderOf(s) {
  const id = int(s && s.id);
  if (id) return { id };
  const email = normEmail(s && s.email);
  if (!email) throw err('invalid-argument', 'Выберите отправителя.');
  const out = { email };
  const name = str(s.name, 70);
  if (name) out.name = name;
  return out;
}

function htmlOf(v) {
  const html = typeof v === 'string' ? v : '';
  if (!html.trim()) throw err('invalid-argument', 'Письмо пустое.');
  if (html.length > MAX_HTML) throw err('invalid-argument', 'Письмо слишком большое: уменьшите картинки или текст.');
  return html;
}

// ---------- рассылки (кампании Brevo) ----------
function campaignOut(c) {
  const g = (c.statistics && c.statistics.globalStats) || {};
  const n = (k) => Number(g[k] || 0);
  return {
    id: c.id, name: str(c.name, 200), subject: str(c.subject, 300), status: str(c.status, 20),
    scheduledAt: str(c.scheduledAt, 40), sentDate: str(c.sentDate, 40), createdAt: str(c.createdAt, 40),
    listIds: (c.recipients && Array.isArray(c.recipients.lists) ? c.recipients.lists : []).slice(0, 20),
    stats: { sent: n('sent'), delivered: n('delivered'), opens: n('uniqueViews'), clicks: n('uniqueClicks'), unsubscribed: n('unsubscriptions'), bounces: n('hardBounces') + n('softBounces'), complaints: n('complaints') },
  };
}

async function mailCampaigns(ctx) {
  const limit = Math.min(100, int(ctx.data.limit) || 50);
  const offset = Math.max(0, Number(ctx.data.offset) || 0);
  const r = await call(ctx, 'GET', `/emailCampaigns?type=classic&statistics=globalStats&limit=${limit}&offset=${offset}&sort=desc`);
  return { campaigns: ((r && r.campaigns) || []).map(campaignOut), count: Number((r && r.count) || 0) };
}

/** Сохранить в Brevo и запустить: сейчас или по расписанию */
async function mailCampaignSend(ctx) {
  const { data } = ctx;
  const subject = str(data.subject, 250);
  if (!subject) throw err('invalid-argument', 'Напишите тему письма.');
  const listIds = (Array.isArray(data.listIds) ? data.listIds : []).map(int).filter(Boolean).slice(0, 20);
  if (!listIds.length) throw err('invalid-argument', 'Выберите, кому отправить: хотя бы один список.');
  const html = htmlOf(data.html);
  if (!/\{\{\s*unsubscribe\s*\}\}|\[UNSUBSCRIBE\]/i.test(html)) throw err('invalid-argument', 'В письме нет ссылки отписки — без неё рассылку не примут почтовые сервисы.');
  let scheduledAt = null;
  if (data.scheduledAt) {
    const t = Date.parse(data.scheduledAt);
    if (!Number.isFinite(t) || t < Date.now() + 60 * 1000) throw err('invalid-argument', 'Время отправки должно быть в будущем.');
    if (t > Date.now() + 365 * 864e5) throw err('invalid-argument', 'Запланировать можно не дальше чем на год.');
    scheduledAt = new Date(t).toISOString();
  }
  const body = {
    name: str(data.name, 200) || subject,
    subject, sender: senderOf(data.sender), htmlContent: html, recipients: { listIds },
    inlineImageActivation: false, mirrorActive: true,
  };
  const preview = str(data.previewText, 200);
  if (preview) body.previewText = preview;
  const replyTo = normEmail(data.replyTo);
  if (replyTo) body.replyTo = replyTo;
  if (scheduledAt) body.scheduledAt = scheduledAt;
  let id = int(data.brevoId);
  if (id) await call(ctx, 'PUT', `/emailCampaigns/${id}`, body);
  else id = (await call(ctx, 'POST', '/emailCampaigns', body)).id;
  if (!scheduledAt) await call(ctx, 'POST', `/emailCampaigns/${id}/sendNow`);
  return { id, status: scheduledAt ? 'scheduled' : 'sending', scheduledAt };
}

async function mailCampaignDelete(ctx) {
  const id = int(ctx.data.id);
  if (!id) throw err('invalid-argument', 'Не указана рассылка.');
  await call(ctx, 'DELETE', `/emailCampaigns/${id}`);
  return { ok: true };
}

/** Индивидуальное или тестовое письмо (транзакционная отправка Brevo) */
async function mailSendOne(ctx) {
  const { data } = ctx;
  const subject = str(data.subject, 250);
  if (!subject) throw err('invalid-argument', 'Напишите тему письма.');
  const seen = new Set();
  const to = (Array.isArray(data.to) ? data.to : []).map((x) => ({ email: normEmail(x && x.email), name: str(x && x.name, 80) }))
    .filter((x) => x.email && !seen.has(x.email) && seen.add(x.email)).slice(0, MAX_TO);
  if (!to.length) throw err('invalid-argument', 'Укажите хотя бы один адрес получателя.');
  const sender = senderOf(data.sender);
  if (sender.id) {
    const s = ((await call(ctx, 'GET', '/senders')).senders || []).find((x) => x.id === sender.id);
    if (!s) throw err('invalid-argument', 'Отправитель не найден в Brevo.');
    delete sender.id; sender.email = s.email; sender.name = s.name;
  }
  const body = { sender, to: to.map((x) => (x.name ? x : { email: x.email })), subject, htmlContent: htmlOf(data.html), tags: [data.test ? 'blocko-test' : 'blocko'] };
  const replyTo = normEmail(data.replyTo);
  if (replyTo) body.replyTo = { email: replyTo };
  // Личные поля ({{ params.FIRSTNAME }}) подставляются по каждому получателю
  if (to.length === 1) body.params = { FIRSTNAME: (to[0].name || '').split(' ')[0] };
  else {
    body.messageVersions = to.map((x) => ({ to: [x.name ? x : { email: x.email }], params: { FIRSTNAME: (x.name || '').split(' ')[0] } }));
    delete body.to;
  }
  const r = await call(ctx, 'POST', '/smtp/email', body);
  return { sent: to.length, messageId: r.messageId || (r.messageIds && r.messageIds[0]) || null };
}

export const MAIL_HANDLERS = {
  mailConnect, mailDisconnect, mailStatus,
  mailLists, mailListSave, mailListDelete,
  mailContacts, mailImport, mailContactsRemove,
  mailSenders, mailSenderAdd,
  mailCampaigns, mailCampaignSend, mailCampaignDelete, mailSendOne,
};
