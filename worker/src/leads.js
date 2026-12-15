// =====================================================================
// Заявки с сайтов и сервисов прямо в CRM Blocko.
//
// У каждой CRM может быть свой секретный адрес приёма заявок:
//   POST {сервер}/lead/<ключ>
// Принимает JSON, обычную HTML-форму (application/x-www-form-urlencoded, multipart/form-data)
// и text/plain с JSON (navigator.sendBeacon). Открыт для любого сайта (CORS *), без входа:
// сам ключ — пропуск. Заявка становится клиентом на первом рабочем этапе воронки,
// в историю клиента пишется «Заявка с сайта».
//
// Данные (только сервер, правила базы закрывают их для всех):
//   crm_leads/{boardId}__{crmId} — настройки приёма: ключ, вкл/выкл, счётчики, лимит в час
//   lead_keys/{sha256(ключа)}    — обратная ссылка ключ → { boardId, crmId }
//   crm_lead_index/{b}__{c}__{хэш телефона или email} — клиент, созданный заявкой (поиск повторов)
// Управляет приёмом администратор CRM (или владелец проекта): crmLeadsGet / crmLeadsSave.
// =====================================================================
import { ApiError } from './firestore.js';
import { notifyUser } from './reminders.js';
import { fireCrmHook } from './crm-hooks.js';

const err = (code, message) => new ApiError(code, message);
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const KEY_RE = /^lk_[A-Za-z0-9_-]{32}$/;
export const LEAD_PATH_RE = /^\/lead\/([^/]+)\/?$/;
export const MAX_BODY = 64 * 1024;
export const HOURLY_LIMIT = 120;
const HOUR = 3600 * 1000;
// Поля-ловушки для ботов: человек их не видит и не заполняет
const HONEYPOTS = ['_gotcha', '_hp', '_honeypot', 'bl_hp'];

// Синонимы полей формы → поле клиента CRM (сравнение без регистра, пробелов и дефисов)
const FIELD_ALIASES = {
  name: ['name', 'fullname', 'fio', 'имя', 'фио', 'yourname', 'clientname', 'contactname', 'nombre'],
  firstName: ['firstname', 'first', 'givenname'],
  lastName: ['lastname', 'last', 'surname', 'familyname', 'фамилия'],
  phone: ['phone', 'tel', 'telephone', 'phonenumber', 'mobile', 'телефон', 'тел', 'номер', 'yourphone'],
  email: ['email', 'mail', 'emailaddress', 'почта', 'youremail'],
  company: ['company', 'organization', 'organisation', 'business', 'компания', 'организация'],
  messenger: ['telegram', 'messenger', 'instagram', 'tg', 'whatsapp', 'viber', 'contact', 'телеграм'],
  amount: ['amount', 'price', 'sum', 'budget', 'total', 'сумма', 'бюджет', 'цена'],
  note: ['message', 'comment', 'comments', 'text', 'question', 'note', 'notes', 'description', 'сообщение', 'комментарий', 'вопрос'],
  source: ['source', 'источник'],
};
const ALIAS = new Map();
Object.entries(FIELD_ALIASES).forEach(([field, list]) => list.forEach((a) => ALIAS.set(a, field)));
const normKey = (k) => String(k).toLowerCase().replace(/[\s_\-.]+/g, '');

const enc = new TextEncoder();
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return `lk_${btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}
const rid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const settingsPath = (boardId, crmId) => `crm_leads/${boardId}__${crmId}`;
const leadUrl = (origin, key) => `${String(origin || '').replace(/\/+$/, '')}/lead/${key}`;

function requireId(v, name) {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw err('invalid-argument', `Некорректный ${name}.`);
  return v;
}

/** Администратор CRM или владелец проекта */
async function requireCrmAdmin(db, uid, data) {
  const boardId = requireId(data.boardId, 'boardId');
  const crmId = requireId(data.crmId, 'crmId');
  const [board, crm] = await Promise.all([db.get(`boards/${boardId}`), db.get(`boards/${boardId}/crms/${crmId}`)]);
  if (!board || !crm) throw err('not-found', 'CRM не найдена.');
  const role = (crm.access && crm.access[uid]) || '';
  if (role !== 'admin' && board.owner !== uid) throw err('permission-denied', 'Приём заявок настраивает администратор CRM.');
  return { boardId, crmId, board, crm };
}

function view(rec, origin) {
  if (!rec) return { enabled: false, url: null, count: 0, lastAt: null, hourlyLimit: HOURLY_LIMIT };
  return {
    enabled: !!rec.enabled,
    url: rec.key ? leadUrl(origin, rec.key) : null,
    count: Number(rec.count) || 0,
    lastAt: rec.lastAt || null,
    hourlyLimit: HOURLY_LIMIT,
    rules: rulesView(rec.rules),
  };
}

// Правила новой заявки: этап, ответственный (один или по очереди), источник по умолчанию
const WORK_ROLES = ['admin', 'edit', 'own'];
const rulesView = (r) => ({ stage: (r && r.stage) || '', ownerId: (r && r.ownerId) || '', round: !!(r && r.round), source: (r && r.source) || '', sites: (r && Array.isArray(r.sites) ? r.sites : []), notify: !(r && r.notify === false) });
const MAX_SITES = 10;
/** «https://www.Shop.com/page» → «shop.com»; мусор → '' */
export function siteHost(v) {
  let raw = String(v || '').trim().toLowerCase();
  if (!raw) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(raw)) raw = `https://${raw}`;
  let host = '';
  try { host = new URL(raw).hostname; } catch (e) { return ''; }
  host = host.replace(/^www\./, '');
  return /^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(host) || host === 'localhost' ? host : '';
}
/** Браузер прислал заявку с разрешённого сайта? Без списка — с любого. Сервисы без Origin (Tilda, Make) не ограничиваются. */
export function siteAllowed(request, sites) {
  if (!Array.isArray(sites) || !sites.length) return true;
  const from = request.headers.get('Origin') || request.headers.get('Referer') || '';
  if (!from || from === 'null') return !request.headers.get('Origin');
  const host = siteHost(from);
  return !!host && sites.some((s) => host === s || host.endsWith(`.${s}`));
}
function cleanRules(input, crm, prev) {
  const r = { ...rulesView(prev) };
  const stages = Array.isArray(crm.stages) ? crm.stages : [];
  const access = crm.access || {};
  if (input.stage !== undefined) {
    const st = String(input.stage || '');
    if (st && !stages.some((x) => x && x.id === st && !x.kind)) throw err('invalid-argument', 'Выберите рабочий этап воронки.');
    r.stage = st;
  }
  if (input.ownerId !== undefined) {
    const u = String(input.ownerId || '');
    if (u && !WORK_ROLES.includes(access[u])) throw err('invalid-argument', 'Ответственным может быть только участник CRM, который ведёт клиентов.');
    r.ownerId = u;
  }
  if (input.round !== undefined) r.round = input.round === true;
  if (input.source !== undefined) r.source = cut(input.source, 40);
  if (input.notify !== undefined) r.notify = input.notify !== false;
  if (input.sites !== undefined) {
    const list = Array.isArray(input.sites) ? input.sites : String(input.sites || '').split(/[\s,;]+/);
    const hosts = [...new Set(list.map(siteHost).filter(Boolean))];
    const junk = list.filter((x) => String(x || '').trim() && !siteHost(x));
    if (junk.length) throw err('invalid-argument', `Не похоже на адрес сайта: ${cut(junk[0], 60)}`);
    if (hosts.length > MAX_SITES) throw err('invalid-argument', `Не больше ${MAX_SITES} сайтов.`);
    r.sites = hosts;
  }
  return r;
}
/** Кому отдать заявку: по очереди среди тех, кто ведёт клиентов, или одному человеку */
export function pickOwner(crm, board, rules, turn) {
  const access = crm.access || {};
  const team = Object.keys(access).filter((u) => WORK_ROLES.includes(access[u])).sort();
  if (rules && rules.round && team.length) return team[(Number(turn) || 0) % team.length];
  if (rules && rules.ownerId && WORK_ROLES.includes(access[rules.ownerId])) return rules.ownerId;
  return WORK_ROLES.includes(access[crm.createdBy]) ? crm.createdBy : board.owner;
}

async function crmLeadsGet(ctx) {
  const { uid, db, data, origin } = ctx;
  const { boardId, crmId } = await requireCrmAdmin(db, uid, data);
  return view(await db.get(settingsPath(boardId, crmId)), origin);
}

/** data: { boardId, crmId, enabled?: boolean, rotate?: boolean, rules?: { stage, ownerId, round, source } } */
async function crmLeadsSave(ctx) {
  const { uid, db, data, origin } = ctx;
  const { boardId, crmId, crm } = await requireCrmAdmin(db, uid, data);
  const path = settingsPath(boardId, crmId);
  const now = Date.now();
  let out = null;
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(path);
    const rec = cur ? { ...cur } : { boardId, crmId, enabled: false, key: null, count: 0, lastAt: null, createdBy: uid, createdAt: now };
    if (typeof data.enabled === 'boolean') rec.enabled = data.enabled;
    if (data.rules && typeof data.rules === 'object') rec.rules = cleanRules(data.rules, crm, rec.rules);
    const needKey = (rec.enabled && !rec.key) || data.rotate === true;
    if (needKey) {
      if (rec.key) tx.delete(`lead_keys/${await sha256Hex(rec.key)}`);
      rec.key = newKey();
      rec.keyAt = now;
      tx.set(`lead_keys/${await sha256Hex(rec.key)}`, { boardId, crmId, createdAt: now });
    }
    rec.updatedAt = now;
    rec.updatedBy = uid;
    tx.set(path, rec);
    out = view(rec, origin);
  });
  return out;
}

export const LEAD_HANDLERS = { crmLeadsGet, crmLeadsSave };

/** Удаление настроек приёма вместе с CRM или проектом (ошибки не мешают удалению) */
export async function dropCrmLeads(db, boardId, crmId) {
  const path = settingsPath(boardId, crmId);
  const rec = await db.get(path).catch(() => null);
  if (!rec) return;
  if (rec.key) await db.delete(`lead_keys/${await sha256Hex(rec.key)}`).catch(() => {});
  await db.delete(path).catch(() => {});
}

// =====================================================================
// Приём заявки: POST /lead/<ключ>
// =====================================================================
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

/** Что ответить: JSON (fetch, сервисы) или страницу (обычная HTML-форма в браузере) */
function wantsHtml(request) {
  const ct = (request.headers.get('Content-Type') || '').toLowerCase();
  const accept = (request.headers.get('Accept') || '').toLowerCase();
  return !ct.includes('json') && accept.includes('text/html');
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(title, text, status) {
  const html = `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escHtml(title)}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#f8fafc;color:#0f172a}main{max-width:420px;padding:32px;text-align:center}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 20px;color:#475569;line-height:1.5}a{color:#2563eb}</style></head>
<body><main><h1>${escHtml(title)}</h1><p>${escHtml(text)}</p><p><a href="javascript:history.back()">Вернуться назад</a></p></main></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });
}
/**
 * Куда вернуть человека после обычной HTML-формы: поле _redirect.
 * Только на тот же сайт, откуда пришла форма (Origin или Referer), чтобы адрес заявок
 * нельзя было превратить в переход на чужой сайт.
 */
export function safeRedirect(request, fields) {
  const raw = String(fields._redirect || '').trim();
  if (!raw) return null;
  let to;
  try { to = new URL(raw); } catch (e) { return null; }
  if (to.protocol !== 'https:' && to.protocol !== 'http:') return null;
  const from = request.headers.get('Origin') || request.headers.get('Referer') || '';
  let host = '';
  try { host = new URL(from).host; } catch (e) { return null; }
  return host && host === to.host ? to.href : null;
}

function answer(request, status, body, redirect) {
  if (redirect && status < 300 && wantsHtml(request)) {
    return new Response(null, { status: 303, headers: { Location: redirect, 'Cache-Control': 'no-store', ...CORS } });
  }
  if (wantsHtml(request)) {
    return status < 300
      ? page('Спасибо!', 'Заявка отправлена. Мы скоро свяжемся с вами.', 200)
      : page('Заявка не отправлена', body.error || 'Попробуйте ещё раз.', status);
  }
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });
}
const fail = (request, status, message) => answer(request, status, { ok: false, error: message });

/** Тело запроса → плоский объект { поле: строка } */
export async function readLeadBody(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) throw err('invalid-argument', 'Заявка слишком большая.');
  const ct = (request.headers.get('Content-Type') || '').toLowerCase();
  const out = {};
  const put = (k, v) => {
    if (typeof k !== 'string' || !k || Object.keys(out).length >= 60) return;
    if (v === null || v === undefined) return;
    if (typeof v === 'object') v = Array.isArray(v) ? v.filter((x) => typeof x !== 'object').join(', ') : '';
    const s = String(v).trim();
    if (!s) return;
    out[k.slice(0, 80)] = out[k.slice(0, 80)] ? `${out[k.slice(0, 80)]}, ${s}` : s;
  };
  if (ct.includes('multipart/form-data')) {
    let form;
    try { form = await request.formData(); } catch (e) { throw err('invalid-argument', 'Не удалось прочитать форму.'); }
    for (const [k, v] of form.entries()) if (typeof v === 'string') put(k, v);
    return out;
  }
  const text = await request.text();
  if (text.length > MAX_BODY) throw err('invalid-argument', 'Заявка слишком большая.');
  if (ct.includes('application/x-www-form-urlencoded')) {
    for (const [k, v] of new URLSearchParams(text)) put(k, v);
    return out;
  }
  let json;
  try { json = JSON.parse(text || '{}'); } catch (e) { throw err('invalid-argument', 'Ожидается JSON или форма.'); }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw err('invalid-argument', 'Ожидается объект с полями заявки.');
  // Сервисы иногда кладут поля во вложенный объект: { data: {…} } или { fields: {…} }
  const flat = (obj, depth) => Object.entries(obj).forEach(([k, v]) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && depth < 2) flat(v, depth + 1); else put(k, v);
  });
  flat(json, 0);
  return out;
}

const cut = (s, n) => String(s || '').trim().slice(0, n);

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const CLICK_IDS = { gclid: 'Реклама', fbclid: 'Facebook', yclid: 'Реклама', ttclid: 'Реклама' };

/** Метки рекламы → источник из списка CRM, теги и одна строка для заметки */
export function readUtm(fields) {
  const utm = {};
  UTM_KEYS.forEach((k) => { const v = fields[k] || fields[k.toUpperCase()]; if (v) utm[k.slice(4)] = cut(v, 100); });
  const click = Object.keys(CLICK_IDS).find((k) => fields[k]);
  const src = `${utm.source || ''} ${utm.medium || ''}`.toLowerCase();
  let source = '';
  if (/insta|\big\b/.test(src)) source = 'Instagram';
  else if (/facebook|\bfb\b|\bmeta\b/.test(src)) source = 'Facebook';
  else if (/telegram|\btg\b/.test(src)) source = 'Telegram';
  else if (/cpc|ppc|paid|ads|cpm|banner|google|tiktok/.test(src)) source = 'Реклама';
  else if (click) source = CLICK_IDS[click];
  const tags = [utm.source, utm.campaign].filter(Boolean).map((t) => cut(t, 40));
  const line = Object.keys(utm).length ? `UTM: ${Object.entries(utm).map(([k, v]) => `${k}=${v}`).join(', ')}` : '';
  return { source, tags: [...new Set(tags)], line };
}
const hasUtmSource = (fields) => !!readUtm(fields).source;
const SKIP_IN_NOTE = new Set([...UTM_KEYS, ...UTM_KEYS.map((k) => k.toUpperCase()), ...Object.keys(CLICK_IDS)]);

/** Поля формы → черновик клиента CRM. Неизвестные поля уходят в заметку строками «поле: значение». */
export function mapLead(fields) {
  const got = {};
  const extra = [];
  const utm = readUtm(fields);
  for (const [k, v] of Object.entries(fields)) {
    if (k.startsWith('_')) continue; // служебные поля формы (_redirect, _source…)
    if (SKIP_IN_NOTE.has(k)) continue;
    const f = ALIAS.get(normKey(k));
    if (f && !got[f]) got[f] = v;
    else extra.push(`${k}: ${v}`);
  }
  const fullName = got.name || [got.firstName, got.lastName].filter(Boolean).join(' ');
  const amount = Number(String(got.amount || '').replace(/[^\d.,]/g, '').replace(',', '.'));
  const lead = {
    name: cut(fullName, 200),
    phone: cut(got.phone, 60),
    email: cut(got.email, 200),
    company: cut(got.company, 200),
    messenger: cut(got.messenger, 300),
    amount: Number.isFinite(amount) && amount > 0 && amount < 1e12 ? amount : 0,
    source: cut(got.source || fields._source || utm.source, 40) || 'Сайт',
    tags: utm.tags,
    note: cut([got.note, ...extra, utm.line, fields._page ? `Страница: ${cut(fields._page, 500)}` : ''].filter(Boolean).join('\n'), 10000),
  };
  if (!lead.name) lead.name = lead.phone || lead.email || lead.messenger || lead.company || '';
  return lead;
}

function pageHost(request, fields) {
  const raw = fields._page || request.headers.get('Origin') || request.headers.get('Referer') || '';
  try { return new URL(raw).host.slice(0, 120); } catch (e) { return ''; }
}

/**
 * opts: { fetch, waitUntil } — чем слать уведомление и как не держать ответ сайту, пока оно уходит.
 * Без waitUntil (тесты) уведомление уходит до ответа.
 */
export async function handleLead(request, env, getDb, key, opts = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return fail(request, 405, 'Заявки принимаются только методом POST.');
  if (!KEY_RE.test(key)) return fail(request, 404, 'Адрес заявок не найден или выключен.');

  let fields;
  try { fields = await readLeadBody(request); } catch (e) { return fail(request, 400, e.message); }

  const redirect = safeRedirect(request, fields);
  // Бот заполнил скрытое поле: делаем вид, что всё хорошо, но ничего не сохраняем
  if (HONEYPOTS.some((h) => fields[h])) return answer(request, 200, { ok: true }, redirect);
  // Tilda проверяет адрес вебхука запросом test=test: отвечаем «ok», клиента не создаём
  const keys = Object.keys(fields);
  if (keys.length === 1 && fields.test === 'test') {
    return new Response('ok', { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...CORS } });
  }

  const lead = mapLead(fields);
  if (!lead.name && !lead.phone && !lead.email && !lead.messenger) {
    return fail(request, 400, 'Укажите хотя бы имя, телефон или email.');
  }

  const db = getDb();
  const link = await db.get(`lead_keys/${await sha256Hex(key)}`);
  if (!link) return fail(request, 404, 'Адрес заявок не найден или выключен.');
  const { boardId, crmId } = link;
  const sPath = settingsPath(boardId, crmId);
  const [board, crm] = await Promise.all([db.get(`boards/${boardId}`), db.get(`boards/${boardId}/crms/${crmId}`)]);
  if (!board || !crm) return fail(request, 404, 'Адрес заявок не найден или выключен.');

  const now = Date.now();
  const hour = Math.floor(now / HOUR);
  let limited = false;
  let disabled = false;
  let rules = null;
  let turn = 0;
  let blocked = false;
  await db.runTransaction(async (tx) => {
    const rec = await tx.get(sPath);
    if (!rec || !rec.enabled || rec.key !== key) { disabled = true; return; }
    const n = rec.rate && rec.rate.hour === hour ? Number(rec.rate.n) || 0 : 0;
    if (n >= HOURLY_LIMIT) { limited = true; return; }
    rules = rec.rules || null;
    if (!siteAllowed(request, rules && rules.sites)) { blocked = true; return; }
    turn = Number(rec.turn) || 0;
    tx.update(sPath, { rate: { hour, n: n + 1 }, count: (Number(rec.count) || 0) + 1, lastAt: now, turn: turn + 1 });
  });
  if (disabled) return fail(request, 404, 'Адрес заявок не найден или выключен.');
  if (limited) return fail(request, 429, 'Слишком много заявок за час. Попробуйте позже.');
  if (blocked) return fail(request, 403, 'Заявки с этого сайта не принимаются.');

  const stages = Array.isArray(crm.stages) ? crm.stages : [];
  const wanted = rules && rules.stage && stages.find((s) => s && s.id === rules.stage && !s.kind);
  const stage = (wanted || stages.find((s) => s && !s.kind) || stages[0] || {}).id || '';
  const closed = new Set(stages.filter((s) => s && s.kind).map((s) => s.id));
  const ownerId = pickOwner(crm, board, rules, turn);
  if (rules && rules.source && !fields.source && !fields._source && !hasUtmSource(fields)) lead.source = rules.source;
  const host = pageHost(request, fields);
  const clientsPath = `boards/${boardId}/crms/${crmId}/clients`;
  const intro = `Заявка с сайта${host ? ` ${host}` : ''} · источник: ${lead.source}`;

  // Повторная заявка того же человека (тот же телефон или email) — в историю его открытой сделки
  const dups = await dupKeys(boardId, crmId, lead);
  for (const k of dups) {
    const idx = await db.get(`crm_lead_index/${k}`).catch(() => null);
    if (!idx || !idx.clientId) continue;
    const cur = await db.get(`${clientsPath}/${idx.clientId}`).catch(() => null);
    if (!cur || closed.has(cur.stage)) continue; // удалён или сделка закрыта — это новая сделка
    const patch = { updatedAt: now, lastActivityAt: now };
    ['phone', 'email', 'messenger', 'company'].forEach((f) => { if (!cur[f] && lead[f]) patch[f] = lead[f]; });
    if (!(Number(cur.amount) > 0) && lead.amount) patch.amount = lead.amount;
    const tags = [...new Set([...(cur.tags || []), ...(lead.tags || [])])].slice(0, 20);
    if (tags.length !== (cur.tags || []).length) patch.tags = tags;
    await db.update(`${clientsPath}/${idx.clientId}`, patch);
    await db.set(`${clientsPath}/${idx.clientId}/events/${rid('ev_')}`, {
      type: 'note', text: cut(`Повторная ${intro.charAt(0).toLowerCase()}${intro.slice(1)}${lead.note ? `\n${lead.note}` : ''}`, 5000), by: cur.ownerId || ownerId, at: now,
    }).catch((e) => console.warn('[lead event]', e && e.message));
    // Новый телефон или email этого клиента тоже узнаем в следующий раз
    for (const k2 of dups) if (k2 !== k) await db.set(`crm_lead_index/${k2}`, { boardId, crmId, clientId: idx.clientId, at: now }).catch(() => {});
    const to = WORK_ROLES.includes((crm.access || {})[cur.ownerId]) || cur.ownerId === board.owner ? cur.ownerId : ownerId;
    await tellOwner({ db, env, opts, rules, board, crm, boardId, crmId, clientId: idx.clientId, to, lead: { ...lead, name: cur.name || lead.name }, host, repeat: true });
    return answer(request, 200, { ok: true, id: idx.clientId, duplicate: true }, redirect);
  }

  const id = rid('cl_');
  const client = {
    ...lead,
    tags: lead.tags || [], ownerId, nextStep: null,
    stage, order: -Math.floor(now / 1000),
    createdAt: now, createdBy: ownerId, updatedAt: now, stageAt: now, lastActivityAt: now,
  };
  await db.set(`${clientsPath}/${id}`, client);
  await db.set(`${clientsPath}/${id}/events/${rid('ev_')}`, {
    type: 'created', text: intro, by: ownerId, at: now,
  }).catch((e) => console.warn('[lead event]', e && e.message));
  for (const k of dups) await db.set(`crm_lead_index/${k}`, { boardId, crmId, clientId: id, at: now }).catch(() => {});
  await tellOwner({ db, env, opts, rules, board, crm, boardId, crmId, clientId: id, to: ownerId, lead, host, repeat: false });
  // Вебхук CRM (если настроен): «новый клиент». Не держим ответ сайту.
  const hook = fireCrmHook(db, env, opts.fetch || ((...a) => fetch(...a)), { boardId, crmId, board, crm, clientId: id, client, known: { created: true } })
    .catch((e) => console.warn('[lead hook]', e && e.message));
  if (opts.waitUntil) opts.waitUntil(hook); else await hook;
  return answer(request, 200, { ok: true, id }, redirect);
}

/** Текст уведомления о заявке: пуш, Telegram и письмо */
export function buildLeadMessage({ lead, host, crmName, boardTitle, boardId, crmId, clientId, repeat }, site) {
  const who = cut(lead.name || lead.phone || lead.email || lead.messenger || 'Без имени', 80);
  const title = `${repeat ? 'Повторная заявка' : 'Новая заявка'}: ${who}`;
  const contacts = [lead.phone, lead.email, lead.messenger].filter(Boolean).filter((c) => c !== who).map((c) => cut(c, 80));
  const from = `${host ? `с сайта ${host}` : 'с сайта'} · ${cut(lead.source || 'Сайт', 40)}`;
  const where = `${cut(crmName || 'CRM', 60)} · ${cut(boardTitle || 'Проект', 60)}`;
  const body = [contacts.join(' · '), from, where].filter(Boolean).join('\n');
  const url = `crm.html?b=${encodeURIComponent(boardId)}&crm=${encodeURIComponent(crmId)}&client=${encodeURIComponent(clientId)}`;
  const lines = [contacts.join(' · '), from, where].filter(Boolean);
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px;font:14px/1.5 system-ui,sans-serif;color:#111">
    <p style="margin:0 0 4px;font-weight:700;font-size:18px">Blocko</p>
    <p style="margin:0 0 8px;font-weight:600">${escHtml(title)}</p>
    ${lines.map((l) => `<p style="margin:0;color:#374151">${escHtml(l)}</p>`).join('')}
    <p style="margin:24px 0 0"><a href="${escHtml(`${site}/${url}`)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Открыть клиента</a></p>
    <p style="margin:24px 0 0;color:#9ca3af;font-size:12px">Уведомления о заявках приходят туда же, куда напоминания о сроках. Выключить их для этой CRM можно в её настройках, раздел «Заявки с сайта».</p>
  </div>`;
  const text = `${title}\n${lines.join('\n')}\n\nОткрыть: ${site}/${url}`;
  return { title, body, url, button: 'Открыть клиента', html, text };
}

/** Сообщить ответственному о заявке. Ошибка уведомления заявку не ломает. */
async function tellOwner({ db, env, opts, rules, board, crm, boardId, crmId, clientId, to, lead, host, repeat }) {
  if (!to || (rules && rules.notify === false)) return;
  const site = String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');
  const m = buildLeadMessage({ lead, host, crmName: crm.name, boardTitle: board.title, boardId, crmId, clientId, repeat }, site);
  const fetchImpl = opts.fetch || ((...a) => fetch(...a));
  const job = notifyUser(db, env, fetchImpl, to, m, `blocko-lead-${clientId}`, 'lead')
    .catch((e) => console.warn('[lead notify]', e && e.message));
  if (opts.waitUntil) opts.waitUntil(job); else await job;
}

/** Ключи поиска повторов: последние 9 цифр телефона (+380… и 0… совпадают) и email без регистра */
export async function dupKeys(boardId, crmId, lead) {
  const out = [];
  const digits = String(lead.phone || '').replace(/\D/g, '');
  if (digits.length >= 7) out.push(`p:${digits.slice(-9)}`);
  const email = String(lead.email || '').trim().toLowerCase();
  if (/^[^\s@]+@[^\s@]+$/.test(email)) out.push(`e:${email}`);
  return Promise.all(out.map(async (k) => `${boardId}__${crmId}__${(await sha256Hex(k)).slice(0, 40)}`));
}
