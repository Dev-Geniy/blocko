// =====================================================================
// Blocko API — Cloudflare Worker.
// Принимает запросы сайта (POST /<имяОперации>, тело {data}), проверяет вход
// пользователя (Firebase ID-токен) и выполняет операцию от имени сервера.
// Ответ в формате Firebase callable: {result} или {error:{status,message}}.
// =====================================================================
import { FirestoreRest, ApiError } from './firestore.js';
import { verifyIdToken } from './auth.js';
import { guestJoin, guestPass, isGuestToken, GUEST_OPS } from './guests.js';
import { HANDLERS } from './handlers.js';
import { handleOAuth } from './oauth.js';
import { handleMcp } from './mcp.js';
import { uploadFile, serveFile } from './files.js';
import { billingCron } from './billing.js';
import { remindersCron, trialCron } from './reminders.js';
import { renewalCron } from './renewal.js';
import { handleTelegramWebhook, WEBHOOK_PATH, deliverTelegram } from './telegram.js';
import { CityRoom as CityRoomBase, cityRoute } from './city.js';
import { handleLead, LEAD_PATH_RE } from './leads.js';

const HOURLY_CRON = '7 * * * *';
import { refreshPublicProfiles } from './company.js';

const DEFAULT_ORIGINS = ['https://blocko.cloud', 'https://www.blocko.cloud'];

function allowedOrigin(origin, env) {
  if (!origin) return null;
  const list = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const all = list.length ? list : DEFAULT_ORIGINS;
  if (all.includes('*') || all.includes(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin; // локальная разработка
  return null;
}

function corsHeaders(origin) {
  const h = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

const json = (body, status, origin) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(origin) },
});

const HTTP_STATUS = {
  'invalid-argument': 400, 'failed-precondition': 400, unauthenticated: 401, 'permission-denied': 403,
  'not-found': 404, 'already-exists': 409, 'resource-exhausted': 429, unavailable: 503, internal: 500,
};
const PUBLIC_CODES = new Set(Object.keys(HTTP_STATUS));

let dbCache = null;
function getDb(env, deps) {
  if (deps.db) return deps.db;
  if (!deps.fetch && dbCache && dbCache.key === env.FIREBASE_SERVICE_ACCOUNT) return dbCache.db;
  let sa;
  try { sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT || ''); } catch (e) { sa = null; }
  if (!sa || !sa.private_key || !sa.client_email) {
    const e = new ApiError('internal', 'Сервер не настроен: нет ключа базы данных (FIREBASE_SERVICE_ACCOUNT).');
    e.expose = true;
    throw e;
  }
  const db = new FirestoreRest({ projectId: env.FIREBASE_PROJECT_ID || sa.project_id, serviceAccount: sa, fetchImpl: deps.fetch });
  if (!deps.fetch) dbCache = { key: env.FIREBASE_SERVICE_ACCOUNT, db };
  return db;
}

export async function handle(request, env, deps = {}) {
  const url = new URL(request.url);
  const origin = allowedOrigin(request.headers.get('Origin'), env);

  // Подключение Claude: OAuth (вход) — свои адреса, свои CORS
  const oauth = await handleOAuth(request, env, () => getDb(env, deps), deps.fetch || ((...a) => fetch(...a)));
  if (oauth) return oauth;
  if (url.pathname.replace(/\/+$/, '') === '/mcp') {
    try {
      return await handleMcp(request, env, () => getDb(env, deps), { fetch: deps.fetch, waitUntil: deps.waitUntil });
    } catch (e) {
      console.error('[mcp]', e && e.stack ? e.stack : e);
      return json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Внутренняя ошибка сервера Blocko.' } }, 500, null);
    }
  }

  // Бот уведомлений Telegram: сюда Telegram присылает /start и /stop (проверка по секрету в заголовке)
  if (url.pathname === WEBHOOK_PATH) return handleTelegramWebhook(request, env, () => getDb(env, deps), deps.fetch || ((...a) => fetch(...a)));

  // Заявки с сайтов и сервисов в CRM: POST /lead/<ключ> (открыт для любого сайта, ключ — пропуск)
  const leadMatch = url.pathname.match(LEAD_PATH_RE);
  if (leadMatch) {
    try {
      return await handleLead(request, env, () => getDb(env, deps), leadMatch[1], { fetch: deps.fetch, waitUntil: deps.waitUntil });
    } catch (e) {
      console.error('[lead]', e && e.stack ? e.stack : e);
      return new Response(JSON.stringify({ ok: false, error: 'Внутренняя ошибка сервера. Попробуйте ещё раз.' }), {
        status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  // Blocko City: WebSocket комнаты города проекта (GET /city/<boardId>)
  if (url.pathname.startsWith('/city/')) {
    const city = cityRoute(request, env, url, origin);
    if (city) return city;
  }

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
    return json({ ok: true, service: 'blocko-api', operations: Object.keys(HANDLERS) }, 200, origin);
  }
  // Файлы из хранилища R2: GET /f/<id>
  const fileMatch = url.pathname.match(/^\/f\/([A-Za-z0-9_-]+)$/);
  if (fileMatch && (request.method === 'GET' || request.method === 'HEAD')) return serveFile(fileMatch[1], env);

  if (request.method !== 'POST') return json({ error: { status: 'not-found', message: 'Not found' } }, 404, origin);

  const name = url.pathname.replace(/^\/+|\/+$/g, '');
  if (name === 'upload') return handleUpload(request, env, deps, origin, url);
  // вход гостя по ссылке приглашения: без аккаунта
  if (name === 'guest/join') {
    try {
      let body = {};
      try { body = await request.json(); } catch (e) { body = {}; }
      const data = body && typeof body.data === 'object' && body.data !== null ? body.data : {};
      return json({ result: await guestJoin(getDb(env, deps), data) }, 200, origin);
    } catch (e) { return errorResponse(e, 'guest/join', origin); }
  }
  const handler = Object.prototype.hasOwnProperty.call(HANDLERS, name) ? HANDLERS[name] : null;
  if (!handler) return json({ error: { status: 'not-found', message: 'Неизвестная операция.' } }, 404, origin);

  try {
    let body = {};
    try { body = await request.json(); } catch (e) { body = {}; }
    const data = body && typeof body.data === 'object' && body.data !== null ? body.data : {};
    const projectId = env.FIREBASE_PROJECT_ID || 'blocko-pro';
    const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const db = getDb(env, deps);
    // гость офиса: только голос и видео в комнате своего проекта
    if (isGuestToken(bearer)) {
      if (!GUEST_OPS.has(name)) throw new ApiError('permission-denied', 'Гостю это недоступно.');
      const pass = await guestPass(db, bearer);
      const result = await handler({ uid: pass.uid, token: { uid: pass.uid, name: pass.name }, guest: pass, data, db, env, fetch: deps.fetch, origin: url.origin });
      return json({ result: result === undefined ? null : result }, 200, origin);
    }
    const verify = deps.verifyIdToken || verifyIdToken;
    const token = await verify(bearer, projectId, deps.fetch);
    // Заблокированный пользователь не может ничего делать на сервере
    if (name !== 'adminModerate' && await db.get(`banned/${token.uid}`)) throw new ApiError('permission-denied', 'Аккаунт заблокирован.');
    const result = await handler({ uid: token.uid, token, data, db, env, fetch: deps.fetch, origin: url.origin });
    return json({ result: result === undefined ? null : result }, 200, origin);
  } catch (e) {
    const code = e instanceof ApiError && PUBLIC_CODES.has(e.code) ? e.code : 'internal';
    if (code === 'internal') console.error(`[${name}]`, e && e.stack ? e.stack : e);
    // Внутренние подробности (ответы Google) наружу не отдаём
    const message = code === 'internal' && !(e && e.expose) ? 'Внутренняя ошибка сервера. Попробуйте ещё раз.' : e.message;
    return json({ error: { status: code, message } }, HTTP_STATUS[code] || 500, origin);
  }
}

async function authenticate(request, env, deps) {
  const projectId = env.FIREBASE_PROJECT_ID || 'blocko-pro';
  const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const verify = deps.verifyIdToken || verifyIdToken;
  const token = await verify(bearer, projectId, deps.fetch);
  const db = getDb(env, deps);
  if (await db.get(`banned/${token.uid}`)) throw new ApiError('permission-denied', 'Аккаунт заблокирован.');
  return { token, db };
}

function errorResponse(e, name, origin) {
  const code = e instanceof ApiError && PUBLIC_CODES.has(e.code) ? e.code : 'internal';
  if (code === 'internal') console.error(`[${name}]`, e && e.stack ? e.stack : e);
  const message = code === 'internal' && !(e && e.expose) ? 'Внутренняя ошибка сервера. Попробуйте ещё раз.' : e.message;
  return json({ error: { status: code, message } }, HTTP_STATUS[code] || 500, origin);
}

// Загрузка файла (multipart/form-data): учёт хранилища команды, R2 или imgbb
async function handleUpload(request, env, deps, origin, url) {
  try {
    const { token, db } = await authenticate(request, env, deps);
    let form;
    try { form = await request.formData(); } catch (e) { throw new ApiError('invalid-argument', 'Ожидается файл (multipart/form-data).'); }
    const result = await uploadFile(form, { uid: token.uid, token, db, env, fetch: deps.fetch, origin: url.origin });
    return json({ result }, 200, origin);
  } catch (e) {
    return errorResponse(e, 'upload', origin);
  }
}

// Комната города одного проекта (Durable Object, привязка CITY в wrangler.toml)
export class CityRoom extends CityRoomBase {
  constructor(ctx, env) {
    super(ctx, env, {
      getDb: (e) => getDb(e, {}),
      verify: (token, projectId) => verifyIdToken(token, projectId),
      // Срочное сообщение из города: в Telegram получателя, если он его подключил
      notify: async (e, uid, m) => {
        const db = getDb(e, {});
        const rec = await db.get(`reminders/${uid}`).catch(() => null);
        return deliverTelegram(db, e, (...a) => fetch(...a), uid, rec, m);
      },
    });
  }
}

export default {
  fetch: (request, env, ctx) => handle(request, env, ctx && ctx.waitUntil ? { waitUntil: (p) => ctx.waitUntil(p) } : {}),
  // Ежедневно: команды сверх лимита (через 7 дней — «только чтение», после исправления — снова норма)
  // Каждый час: напоминания о сроках задач, о конце пробного месяца и о продлении «Команды» (у кого сейчас 9 утра)
  scheduled: (event, env, ctx) => {
    const db = getDb(env, {});
    if (event && event.cron === HOURLY_CRON) {
      ctx.waitUntil(remindersCron(db, env).then((r) => console.log('[reminders]', JSON.stringify(r))).catch((e) => console.error('[cron reminders]', e)));
      ctx.waitUntil(trialCron(db, env).then((r) => console.log('[trial]', JSON.stringify(r))).catch((e) => console.error('[cron trial]', e)));
      ctx.waitUntil(renewalCron(db, env).then((r) => console.log('[renewal]', JSON.stringify(r))).catch((e) => console.error('[cron renewal]', e)));
      return;
    }
    ctx.waitUntil(billingCron(db, env).catch((e) => console.error('[cron]', e)));
    ctx.waitUntil(refreshPublicProfiles(db, env).catch((e) => console.error('[cron company]', e)));
  },
};
