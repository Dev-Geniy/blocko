// =====================================================================
// Вход Claude в Blocko (OAuth 2.1 + PKCE) для коннектора MCP.
// Claude регистрируется (DCR) или приходит с документом клиента (CIMD),
// человек подтверждает доступ на blocko.cloud/connect-claude.html,
// Claude получает токены и вызывает /mcp. Храним только SHA-256 хэши.
// =====================================================================
import { ApiError } from './firestore.js';

const MIN = 60 * 1000;
export const TTL = { request: 10 * MIN, code: 5 * MIN, access: 60 * MIN, refresh: 30 * 24 * 60 * MIN };
const LAST_USED_EVERY = 10 * MIN;
const HEX32 = /^[0-9a-f]{32}$/;
const err = (code, message) => new ApiError(code, message);

// ---------- криптография ----------
const enc = new TextEncoder();
const toB64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function randomHex(bytes = 16) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomSecret = () => toB64u(crypto.getRandomValues(new Uint8Array(32)));
export async function sha256hex(s) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(s))));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const s256 = async (verifier) => toB64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))));

// ---------- ответы ----------
const jsonRes = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...extra },
});
const oauthError = (error, description, status = 400) => jsonRes({ error, error_description: description }, status);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const errorPage = (text) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Blocko</title>`
  + `<body style="font-family:system-ui;background:#0f172a;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:20px">`
  + `<main><h1>Не удалось подключить Claude</h1><p>${esc(text)}</p><p>Начните подключение в Claude заново.</p></main>`,
  { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
);
const redirectTo = (url) => new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'no-store' } });

function withParams(base, params) {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
  return u.toString();
}

// ---------- клиенты ----------
function validRedirect(uri) {
  let u;
  try { u = new URL(uri); } catch (e) { return false; }
  if (u.hash) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
}

/** Клиент по client_id: зарегистрированный (c_…) или документ клиента по https-адресу (CIMD) */
async function getClient(db, clientId, fetchImpl) {
  if (typeof clientId !== 'string') return null;
  if (/^c_[0-9a-f]{32}$/.test(clientId)) {
    const c = await db.get(`oauth_clients/${clientId}`);
    return c ? { id: clientId, name: c.name || 'Claude', redirectUris: c.redirectUris || [] } : null;
  }
  if (!/^https:\/\//.test(clientId) || clientId.length > 2048) return null;
  try {
    const res = await fetchImpl(clientId, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const doc = await res.json();
    if (!doc || doc.client_id !== clientId || !Array.isArray(doc.redirect_uris)) return null;
    const uris = doc.redirect_uris.filter((u) => typeof u === 'string' && validRedirect(u));
    const name = typeof doc.client_name === 'string' && doc.client_name.trim() ? doc.client_name.trim().slice(0, 100) : new URL(clientId).hostname;
    return { id: clientId, name, redirectUris: uris };
  } catch (e) {
    return null;
  }
}

// ---------- адреса OAuth ----------
function metadata(origin) {
  return {
    resource: { resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'Blocko' },
    server: {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
    },
  };
}

async function readForm(request) {
  const type = request.headers.get('Content-Type') || '';
  try {
    if (type.includes('application/json')) return (await request.json()) || {};
    return Object.fromEntries(new URLSearchParams(await request.text()));
  } catch (e) {
    return {};
  }
}

async function register(request, db) {
  const body = await readForm(request);
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || uris.length > 5 || !uris.every((u) => typeof u === 'string' && u.length <= 2048 && validRedirect(u))) {
    return oauthError('invalid_redirect_uri', 'Нужны адреса возврата https:// (или http://localhost).');
  }
  const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : 'Claude';
  const id = `c_${randomHex(16)}`;
  await db.set(`oauth_clients/${id}`, { name, redirectUris: uris, createdAt: Date.now() });
  return jsonRes({
    client_id: id, client_name: name, redirect_uris: uris, client_id_issued_at: Math.floor(Date.now() / 1000),
    token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
  }, 201);
}

async function authorize(url, db, env, fetchImpl) {
  const p = url.searchParams;
  const client = await getClient(db, p.get('client_id'), fetchImpl);
  if (!client) return errorPage('Неизвестное приложение.');
  const redirectUri = p.get('redirect_uri');
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) return errorPage('Адрес возврата не совпадает с адресом приложения.');
  const state = p.get('state') || '';
  const challenge = p.get('code_challenge') || '';
  if (p.get('response_type') !== 'code' || p.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9._~-]{43,128}$/.test(challenge)) {
    return redirectTo(withParams(redirectUri, { error: 'invalid_request', error_description: 'Нужны response_type=code и PKCE S256.', state }));
  }
  const id = randomHex(16);
  await db.set(`oauth_requests/${id}`, {
    clientId: client.id, clientName: client.name, redirectUri, codeChallenge: challenge, state: state.slice(0, 500),
    expiresAt: Date.now() + TTL.request,
  });
  const site = String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');
  return redirectTo(`${site}/connect-claude.html#request=${id}`);
}

async function newTokens(grantId) {
  const access = `bat_${grantId}_${randomSecret()}`;
  const refresh = `brt_${grantId}_${randomSecret()}`;
  const now = Date.now();
  return {
    response: { access_token: access, token_type: 'Bearer', expires_in: TTL.access / 1000, refresh_token: refresh, scope: 'blocko' },
    fields: { accessHash: await sha256hex(access), accessExp: now + TTL.access, refreshHash: await sha256hex(refresh), refreshExp: now + TTL.refresh },
  };
}

async function token(request, db) {
  const b = await readForm(request);
  if (b.grant_type === 'authorization_code') {
    if (typeof b.code !== 'string' || typeof b.code_verifier !== 'string') return oauthError('invalid_request', 'Нет кода или code_verifier.');
    const path = `oauth_codes/${await sha256hex(b.code)}`;
    // Код одноразовый: удаляем при любой попытке
    const code = await db.runTransaction(async (tx) => {
      const c = await tx.get(path);
      if (c) tx.delete(path);
      return c;
    });
    if (!code || !(code.expiresAt > Date.now())) return oauthError('invalid_grant', 'Код недействителен или устарел.');
    if ((b.client_id && b.client_id !== code.clientId) || (b.redirect_uri && b.redirect_uri !== code.redirectUri)) return oauthError('invalid_grant', 'Код выдан другому приложению.');
    if (await s256(b.code_verifier) !== code.codeChallenge) return oauthError('invalid_grant', 'Проверка PKCE не пройдена.');
    if (await db.get(`banned/${code.uid}`)) return oauthError('invalid_grant', 'Аккаунт заблокирован.');
    const grantId = randomHex(16);
    const t = await newTokens(grantId);
    await db.set(`oauth_grants/${grantId}`, {
      uid: code.uid, clientId: code.clientId, clientName: code.clientName, createdAt: Date.now(), lastUsed: Date.now(), revoked: false, ...t.fields,
    });
    return jsonRes(t.response);
  }
  if (b.grant_type === 'refresh_token') {
    const m = /^brt_([0-9a-f]{32})_[A-Za-z0-9_-]{20,}$/.exec(String(b.refresh_token || ''));
    if (!m) return oauthError('invalid_grant', 'Токен обновления недействителен.');
    const grant = await db.get(`oauth_grants/${m[1]}`);
    if (!grant || grant.revoked || grant.refreshHash !== await sha256hex(b.refresh_token) || !(grant.refreshExp > Date.now())
      || (b.client_id && b.client_id !== grant.clientId)) {
      return oauthError('invalid_grant', 'Токен обновления недействителен. Подключите Blocko заново.');
    }
    if (await db.get(`banned/${grant.uid}`)) return oauthError('invalid_grant', 'Аккаунт заблокирован.');
    const t = await newTokens(m[1]);
    await db.update(`oauth_grants/${m[1]}`, t.fields);
    return jsonRes(t.response);
  }
  return oauthError('unsupported_grant_type', 'Поддерживаются authorization_code и refresh_token.');
}

/** Адреса OAuth. Возвращает Response или null, если путь не наш. getDb — ленивое создание базы. */
export async function handleOAuth(request, env, getDb, fetchImpl) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const origin = url.origin;
  const isWellKnown = path.startsWith('/.well-known/oauth-');
  if (!isWellKnown && !path.startsWith('/oauth/')) return null;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, MCP-Protocol-Version' } });
  }
  const meta = metadata(origin);
  if (request.method === 'GET' && (path === '/.well-known/oauth-protected-resource' || path === '/.well-known/oauth-protected-resource/mcp')) return jsonRes(meta.resource);
  if (request.method === 'GET' && (path === '/.well-known/oauth-authorization-server' || path === '/.well-known/openid-configuration')) return jsonRes(meta.server);
  try {
    if (request.method === 'POST' && path === '/oauth/register') return await register(request, getDb());
    if (request.method === 'GET' && path === '/oauth/authorize') return await authorize(url, getDb(), env, fetchImpl);
    if (request.method === 'POST' && path === '/oauth/token') return await token(request, getDb());
  } catch (e) {
    console.error('[oauth]', e && e.stack ? e.stack : e);
    return oauthError('server_error', 'Внутренняя ошибка сервера. Попробуйте ещё раз.', 500);
  }
  return jsonRes({ error: 'not_found' }, 404);
}

/** Проверка токена доступа для /mcp. Возвращает { uid, grantId, grant } */
export async function authenticateBearer(db, header) {
  const m = /^Bearer\s+(bat_([0-9a-f]{32})_[A-Za-z0-9_-]{20,})$/i.exec(String(header || ''));
  if (!m) throw err('unauthenticated', 'Нужен вход в Blocko.');
  const grant = await db.get(`oauth_grants/${m[2]}`);
  if (!grant || grant.revoked || grant.accessHash !== await sha256hex(m[1]) || !(grant.accessExp > Date.now())) {
    throw err('unauthenticated', 'Доступ истёк или отозван.');
  }
  if (await db.get(`banned/${grant.uid}`)) throw err('permission-denied', 'Аккаунт заблокирован.');
  if (!(grant.lastUsed > Date.now() - LAST_USED_EVERY)) {
    await db.update(`oauth_grants/${m[2]}`, { lastUsed: Date.now() }).catch(() => {});
  }
  return { uid: grant.uid, grantId: m[2], grant };
}

// ---------- операции сайта (POST /<имя>, вход через Firebase) ----------
async function loadRequest(db, id) {
  if (typeof id !== 'string' || !HEX32.test(id)) throw err('invalid-argument', 'Некорректный запрос.');
  const r = await db.get(`oauth_requests/${id}`);
  if (!r || !(r.expiresAt > Date.now())) throw err('not-found', 'Запрос на подключение устарел. Начните подключение в Claude заново.');
  return r;
}

async function claudeRequestInfo({ db, data }) {
  const r = await loadRequest(db, data.request);
  return { clientName: r.clientName, redirectHost: new URL(r.redirectUri).hostname };
}

async function approveClaudeConnection({ db, data, uid }) {
  const path = `oauth_requests/${typeof data.request === 'string' && HEX32.test(data.request) ? data.request : 'x'}`;
  // Запрос одноразовый: читаем и удаляем атомарно
  const r = await db.runTransaction(async (tx) => {
    const cur = await tx.get(path);
    if (cur) tx.delete(path);
    return cur;
  });
  if (!r || !(r.expiresAt > Date.now())) throw err('not-found', 'Запрос на подключение устарел. Начните подключение в Claude заново.');
  if (data.allow !== true) {
    return { redirect: withParams(r.redirectUri, { error: 'access_denied', error_description: 'Пользователь отказал в доступе.', state: r.state }) };
  }
  const code = randomSecret();
  await db.set(`oauth_codes/${await sha256hex(code)}`, {
    uid, clientId: r.clientId, clientName: r.clientName, redirectUri: r.redirectUri, codeChallenge: r.codeChallenge, expiresAt: Date.now() + TTL.code,
  });
  return { redirect: withParams(r.redirectUri, { code, state: r.state }) };
}

async function listClaudeConnections({ db, uid }) {
  const rows = await db.queryEq('oauth_grants', 'uid', uid, 100);
  const connections = rows.filter((r) => !r.data.revoked && r.data.refreshExp > Date.now())
    .map((r) => ({ id: r.id, clientName: r.data.clientName || 'Claude', createdAt: r.data.createdAt || null, lastUsed: r.data.lastUsed || null }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return { connections };
}

async function revokeClaudeConnection({ db, uid, data }) {
  if (typeof data.id !== 'string' || !HEX32.test(data.id)) throw err('invalid-argument', 'Некорректное подключение.');
  const g = await db.get(`oauth_grants/${data.id}`);
  if (!g || g.uid !== uid) throw err('not-found', 'Подключение не найдено.');
  await db.update(`oauth_grants/${data.id}`, { revoked: true, revokedAt: Date.now() });
  return { ok: true };
}

/** Отозвать все подключения пользователя (при блокировке) */
export async function revokeAllForUser(db, uid) {
  const rows = await db.queryEq('oauth_grants', 'uid', uid, 100);
  for (const r of rows) if (!r.data.revoked) await db.update(`oauth_grants/${r.id}`, { revoked: true, revokedAt: Date.now() });
  return rows.length;
}

export const OAUTH_HANDLERS = { claudeRequestInfo, approveClaudeConnection, listClaudeConnections, revokeClaudeConnection };
