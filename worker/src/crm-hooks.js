// =====================================================================
// Исходящие вебхуки CRM: Blocko сам сообщает вашей программе о событиях
// (новый клиент, клиент перешёл на другой этап, сделка успешна или в отказе).
//
// Настройка — у администратора CRM: crmHookGet / crmHookSave / crmHookTest.
// Адрес и секрет живут только на сервере: crm_hooks/{boardId}__{crmId}.
// Сайт двигает клиентов сам (Firestore), поэтому после записи зовёт crmHookFire:
// сервер сам читает клиента, сравнивает этап с тем, о котором уже сообщил
// (crm_hook_marks/…), и отправляет событие один раз. В документ CRM пишется
// modules.hooks = true, чтобы сайт не звал сервер, когда вебхука нет.
//
// Запрос: POST JSON, заголовки X-Blocko-Event, X-Blocko-Timestamp и
// X-Blocko-Signature: sha256=<hex HMAC-SHA256(секрет, "<timestamp>.<тело>")>.
// =====================================================================
import { ApiError } from './firestore.js';

const err = (code, message) => new ApiError(code, message);
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const WORK_ROLES = ['admin', 'edit', 'own'];
export const HOOK_HOURLY_LIMIT = 1000;
const HOUR = 3600 * 1000;
const FRESH_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 8000;
const enc = new TextEncoder();

const hookPath = (boardId, crmId) => `crm_hooks/${boardId}__${crmId}`;
const markPath = (boardId, crmId, clientId) => `crm_hook_marks/${boardId}__${crmId}__${clientId}`;
const rid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
const cut = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

function requireId(v, name) {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw err('invalid-argument', `Некорректный ${name}.`);
  return v;
}

async function loadCrm(db, data) {
  const boardId = requireId(data.boardId, 'boardId');
  const crmId = requireId(data.crmId, 'crmId');
  const [board, crm] = await Promise.all([db.get(`boards/${boardId}`), db.get(`boards/${boardId}/crms/${crmId}`)]);
  if (!board || !crm) throw err('not-found', 'CRM не найдена.');
  return { boardId, crmId, board, crm };
}

async function requireCrmAdmin(db, uid, data) {
  const x = await loadCrm(db, data);
  const role = (x.crm.access && x.crm.access[uid]) || '';
  if (role !== 'admin' && x.board.owner !== uid) throw err('permission-denied', 'Вебхуки настраивает администратор CRM.');
  return x;
}

function newSecret() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return `whsec_${btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

/** Адрес вебхука: только https, без логина в адресе, не localhost и не голый IP. '' — выключить */
export function cleanHookUrl(v) {
  const raw = String(v || '').trim();
  if (!raw) return '';
  if (raw.length > 500) throw err('invalid-argument', 'Слишком длинный адрес.');
  let u;
  try { u = new URL(raw); } catch (e) { throw err('invalid-argument', 'Не похоже на адрес. Пример: https://hook.eu1.make.com/…'); }
  if (u.protocol !== 'https:') throw err('invalid-argument', 'Адрес должен начинаться с https://');
  if (u.username || u.password) throw err('invalid-argument', 'Уберите логин и пароль из адреса.');
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^\[|^\d+(\.\d+){3}$/.test(h) || /(^|\.)(localhost|local|internal|lan|home|test|invalid)$/.test(h)) {
    throw err('invalid-argument', 'Нужен публичный адрес сервиса, например Make, Zapier или n8n.');
  }
  return u.toString();
}

function view(rec) {
  if (!rec || !rec.url) return { enabled: false, url: '', secret: null, lastAt: null, lastStatus: null, lastError: null, sent: 0 };
  return {
    enabled: true,
    url: rec.url,
    secret: rec.secret || null,
    lastAt: rec.lastAt || null,
    lastStatus: rec.lastStatus == null ? null : Number(rec.lastStatus),
    lastError: rec.lastError || null,
    sent: Number(rec.sent) || 0,
  };
}

async function setModuleFlag(db, boardId, crmId, crm, on) {
  const modules = { ...(crm.modules && typeof crm.modules === 'object' ? crm.modules : {}), hooks: on };
  await db.update(`boards/${boardId}/crms/${crmId}`, { modules }).catch((e) => console.warn('[crm hook flag]', e && e.message));
}

async function crmHookGet(ctx) {
  const { uid, db, data } = ctx;
  const { boardId, crmId } = await requireCrmAdmin(db, uid, data);
  return view(await db.get(hookPath(boardId, crmId)));
}

/** data: { boardId, crmId, url?, rotate? } — url '' выключает вебхук */
async function crmHookSave(ctx) {
  const { uid, db, data } = ctx;
  const { boardId, crmId, crm } = await requireCrmAdmin(db, uid, data);
  const path = hookPath(boardId, crmId);
  const cur = await db.get(path);
  const url = data.url !== undefined ? cleanHookUrl(data.url) : ((cur && cur.url) || '');
  if (!url) {
    if (cur) await db.delete(path);
    await setModuleFlag(db, boardId, crmId, crm, false);
    return view(null);
  }
  const now = Date.now();
  const rec = {
    ...(cur || { boardId, crmId, createdBy: uid, createdAt: now, sent: 0 }),
    url,
    secret: (cur && cur.secret && data.rotate !== true) ? cur.secret : newSecret(),
    updatedAt: now,
    updatedBy: uid,
  };
  if (!cur || cur.url !== url) { rec.lastAt = null; rec.lastStatus = null; rec.lastError = null; }
  await db.set(path, rec);
  await setModuleFlag(db, boardId, crmId, crm, true);
  return view(rec);
}

/** Пробное событие на сохранённый адрес */
async function crmHookTest(ctx) {
  const { uid, db, data, env } = ctx;
  const { boardId, crmId, board, crm } = await requireCrmAdmin(db, uid, data);
  const rec = await db.get(hookPath(boardId, crmId));
  if (!rec || !rec.url) throw err('failed-precondition', 'Сначала сохраните адрес вебхука.');
  const now = Date.now();
  const sample = {
    name: 'Пробный клиент', company: 'Blocko', phone: '+380000000000', email: 'test@example.com', messenger: '',
    amount: 1000, source: 'Сайт', tags: ['тест'], ownerId: uid, stage: (openStage(crm) || {}).id || '', createdAt: now,
  };
  const payload = buildPayload({ event: 'test', board, crm, boardId, crmId, clientId: 'cl_test', client: sample, env });
  const r = await deliver(db, env, ctx.fetch, rec, boardId, crmId, payload);
  return { ok: r.ok, status: r.status, error: r.error || null };
}

const openStage = (crm) => (Array.isArray(crm.stages) ? crm.stages : []).find((s) => s && !s.kind);
const stageOf = (crm, id) => {
  const st = (Array.isArray(crm.stages) ? crm.stages : []).find((s) => s && s.id === id);
  return st ? { id: st.id, name: String(st.name || ''), kind: st.kind || null } : (id ? { id, name: '', kind: null } : null);
};
const iso = (t) => (Number(t) > 0 ? new Date(Number(t)).toISOString() : null);

export function buildPayload({ event, board, crm, boardId, crmId, clientId, client, from, env }) {
  const site = String((env && env.SITE_URL) || 'https://blocko.cloud').replace(/\/+$/, '');
  const users = (board && board.users) || {};
  const ownerId = client.ownerId || null;
  return {
    id: rid('evt_'),
    event,
    at: new Date().toISOString(),
    crm: { id: crmId, name: String(crm.name || ''), currency: crm.currency || 'UAH' },
    board: { id: boardId, title: String((board && board.title) || '') },
    client: {
      id: clientId,
      name: client.name || '',
      company: client.company || '',
      phone: client.phone || '',
      email: client.email || '',
      messenger: client.messenger || '',
      amount: Number(client.amount) || 0,
      source: client.source || '',
      tags: Array.isArray(client.tags) ? client.tags : [],
      stage: stageOf(crm, client.stage),
      owner: ownerId ? { id: ownerId, name: String((users[ownerId] && users[ownerId].name) || '') } : null,
      lostReason: client.lostReason || '',
      createdAt: iso(client.createdAt),
      closedAt: iso(client.closedAt),
      url: `${site}/crm.html?b=${encodeURIComponent(boardId)}&crm=${encodeURIComponent(crmId)}&client=${encodeURIComponent(clientId)}`,
    },
    previousStage: from === undefined ? null : stageOf(crm, from),
  };
}

async function sign(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Отправить событие и записать, чем кончилось. Ошибки не бросает. */
async function deliver(db, env, fetchImpl, rec, boardId, crmId, payload) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  let status = 0;
  let error = null;
  try {
    const sig = await sign(rec.secret, `${ts}.${body}`);
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), TIMEOUT_MS) : null;
    try {
      const res = await (fetchImpl || fetch)(rec.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'User-Agent': 'Blocko-Webhooks/1',
          'X-Blocko-Event': payload.event,
          'X-Blocko-Timestamp': ts,
          'X-Blocko-Signature': `sha256=${sig}`,
        },
        body,
        redirect: 'manual',
        signal: ac ? ac.signal : undefined,
      });
      status = res.status;
      if (status < 200 || status >= 300) error = `Сервис ответил ${status}`;
    } finally { if (timer) clearTimeout(timer); }
  } catch (e) {
    error = e && e.name === 'AbortError' ? 'Сервис не ответил за 8 секунд' : 'Не удалось достучаться до адреса';
  }
  const ok = status >= 200 && status < 300;
  const patch = { lastAt: Date.now(), lastStatus: status, lastError: error };
  if (ok) patch.sent = (Number(rec.sent) || 0) + 1;
  await db.update(hookPath(boardId, crmId), patch).catch(() => {});
  return { ok, status, error };
}

/**
 * Решить, о чём сообщить по клиенту, и отправить. Один раз на событие:
 * отметка crm_hook_marks/… хранит этап, о котором уже сообщили.
 * known.created — сервер сам только что создал клиента (заявка с сайта).
 */
export async function fireCrmHook(db, env, fetchImpl, { boardId, crmId, board, crm, clientId, client, known = {} }) {
  const rec = await db.get(hookPath(boardId, crmId)).catch(() => null);
  if (!rec || !rec.url || !client) return { sent: false };
  const now = Date.now();
  const hour = Math.floor(now / HOUR);
  let event = null;
  let from;
  let limited = false;
  await db.runTransaction(async (tx) => {
    const h = await tx.get(hookPath(boardId, crmId));
    if (!h || !h.url) return;
    const mark = await tx.get(markPath(boardId, crmId, clientId));
    if (!mark) {
      const fresh = known.created || now - Number(client.createdAt || 0) < FRESH_MS;
      event = fresh ? 'client.created' : 'client.stage_changed';
    } else if (mark.stage !== client.stage) {
      from = mark.stage || '';
      const st = stageOf(crm, client.stage);
      event = st && st.kind === 'won' ? 'client.won' : st && st.kind === 'lost' ? 'client.lost' : 'client.stage_changed';
    }
    if (!event) return;
    const n = h.rate && h.rate.hour === hour ? Number(h.rate.n) || 0 : 0;
    if (n >= HOOK_HOURLY_LIMIT) { limited = true; event = null; return; }
    tx.update(hookPath(boardId, crmId), { rate: { hour, n: n + 1 } });
    tx.set(markPath(boardId, crmId, clientId), { crm: `${boardId}__${crmId}`, stage: client.stage || '', at: now });
  });
  if (limited) return { sent: false, limited: true };
  if (!event) return { sent: false };
  const payload = buildPayload({ event, board, crm, boardId, crmId, clientId, client, from, env });
  const r = await deliver(db, env, fetchImpl, rec, boardId, crmId, payload);
  return { sent: r.ok, event, status: r.status };
}

/** Сайт: «я создал или передвинул клиента». data: { boardId, crmId, clientId } */
async function crmHookFire(ctx) {
  const { uid, db, data, env } = ctx;
  const { boardId, crmId, board, crm } = await loadCrm(db, data);
  const clientId = requireId(data.clientId, 'clientId');
  if (!WORK_ROLES.includes((crm.access && crm.access[uid]) || '')) throw err('permission-denied', 'Нет доступа к этой CRM.');
  const client = await db.get(`boards/${boardId}/crms/${crmId}/clients/${clientId}`);
  if (!client) return { sent: false };
  return fireCrmHook(db, env, ctx.fetch, { boardId, crmId, board, crm, clientId, client });
}

export const HOOK_HANDLERS = { crmHookGet, crmHookSave, crmHookTest, crmHookFire };

/** Удаление вместе с проектом */
export async function dropCrmHooks(db, boardId, crmId) {
  await db.delete(hookPath(boardId, crmId)).catch(() => {});
  for (let page = 0; page < 20; page++) {
    const rows = await db.queryEq('crm_hook_marks', 'crm', `${boardId}__${crmId}`, 300).catch(() => []);
    if (!rows.length) break;
    await db.commit(rows.map((r) => ({ delete: db.docName(`crm_hook_marks/${r.id}`) }))).catch(() => {});
    if (rows.length < 300) break;
  }
}
