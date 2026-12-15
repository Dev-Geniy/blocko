// =====================================================================
// Видеозвонки в проекте (JaaS — Jitsi as a Service от 8x8, бесплатно до 25 человек в месяц).
//
// Сайт открывает звонок встроенным окном Jitsi (8x8.vc), а пропуск в комнату (JWT)
// выдаёт только этот сервер и только участникам проекта. Комната одна на проект,
// её имя — хеш id проекта, так что 8x8 не видит id доски.
//
// Ключи (GitHub → Settings → Secrets → Actions, потом «Деплой API (Cloudflare)»):
//   JAAS_APP_ID      — AppID из консоли JaaS (vpaas-magic-cookie-…)
//   JAAS_KID         — ID ключа API из консоли (можно полностью «AppID/xxxx» или только «xxxx»)
//   JAAS_PRIVATE_KEY — содержимое скачанного файла закрытого ключа (.pk, PEM)
// Нет ключей — callToken отвечает «Звонки ещё не подключены», сайт показывает это человеку.
// =====================================================================
import { ApiError } from './firestore.js';
import { vapidKey, deliverTo } from './reminders.js';
import { tgReady } from './telegram.js';

const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const enc = new TextEncoder();
export const JAAS_DOMAIN = '8x8.vc';
export const CALL_TTL_S = 3 * 3600; // пропуск живёт 3 часа: на длинную встречу хватит, потом сайт берёт новый

const b64u = (buf) => {
  let s = '';
  new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64uJson = (o) => b64u(enc.encode(JSON.stringify(o)));

const clean = (v) => String(v || '').trim();
export const jaasAppId = (env) => clean(env.JAAS_APP_ID);
export const callsReady = (env) => !!(jaasAppId(env) && clean(env.JAAS_KID) && clean(env.JAAS_PRIVATE_KEY));

/** kid в заголовке JaaS — «AppID/ключ»; принимаем и короткую форму */
export function jaasKid(env) {
  const kid = clean(env.JAAS_KID);
  return kid.includes('/') ? kid : `${jaasAppId(env)}/${kid}`;
}

// ---------- закрытый ключ: PKCS#8 как есть, PKCS#1 («RSA PRIVATE KEY») оборачиваем ----------
function derLen(n) {
  if (n < 0x80) return [n];
  const out = [];
  while (n > 0) { out.unshift(n & 0xff); n >>= 8; }
  return [0x80 | out.length, ...out];
}
function wrapPkcs1(pkcs1) {
  // PrivateKeyInfo ::= SEQUENCE { INTEGER 0, SEQUENCE { OID rsaEncryption, NULL }, OCTET STRING pkcs1 }
  const algo = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octet = [0x04, ...derLen(pkcs1.length)];
  const bodyLen = 3 + algo.length + octet.length + pkcs1.length;
  const out = new Uint8Array(1 + derLen(bodyLen).length + bodyLen);
  out.set([0x30, ...derLen(bodyLen), 0x02, 0x01, 0x00, ...algo, ...octet]);
  out.set(pkcs1, out.length - pkcs1.length);
  return out;
}
function pemToPkcs8(pem) {
  const text = String(pem).replace(/\\n/g, '\n');
  const isPkcs1 = /BEGIN RSA PRIVATE KEY/.test(text);
  const b64 = text.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return isPkcs1 ? wrapPkcs1(raw) : raw;
}

let keyCache = null;
async function signingKey(env) {
  const pem = clean(env.JAAS_PRIVATE_KEY);
  if (keyCache && keyCache.pem === pem) return keyCache.key;
  let key;
  try {
    key = await crypto.subtle.importKey('pkcs8', pemToPkcs8(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  } catch (e) {
    throw err('failed-precondition', 'Ключ звонков (JAAS_PRIVATE_KEY) не подходит: вставьте целиком содержимое файла .pk из консоли JaaS.');
  }
  keyCache = { pem, key };
  return key;
}

/** Имя комнаты проекта: «b» + 24 hex-символа sha256(id проекта) */
export async function roomFor(boardId) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(`blocko-call:${boardId}`)));
  return `b${Array.from(h.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** JWT для JaaS (RS256). user: { id, name, avatar, moderator } */
export async function jaasToken(env, { room, user, nowS = Math.floor(Date.now() / 1000) }) {
  const appId = jaasAppId(env);
  const header = { alg: 'RS256', kid: jaasKid(env), typ: 'JWT' };
  const payload = {
    aud: 'jitsi', iss: 'chat', sub: appId, room,
    iat: nowS, nbf: nowS - 10, exp: nowS + CALL_TTL_S,
    context: {
      user: {
        id: user.id, name: user.name, avatar: user.avatar || '',
        moderator: user.moderator ? 'true' : 'false',
      },
      // Запись, трансляции и звонки на телефон — платные функции JaaS: выключены
      features: { livestreaming: 'false', recording: 'false', transcription: 'false', 'outbound-call': 'false', 'sip-outbound-call': 'false' },
    },
  };
  const input = `${b64uJson(header)}.${b64uJson(payload)}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await signingKey(env), enc.encode(input));
  return { jwt: `${input}.${b64u(sig)}`, exp: payload.exp };
}

/**
 * callToken { boardId } → { ready, domain, appId, room, roomName, jwt, exp, moderator }
 * Пускает владельца и участников проекта. Ведущие (moderator) — владелец и редакторы.
 */
async function callToken(ctx) {
  const { uid, db, data, env, token } = ctx;
  const boardId = typeof data.boardId === 'string' && ID_RE.test(data.boardId) ? data.boardId : null;
  if (!boardId) throw err('invalid-argument', 'Некорректный boardId.');
  const board = await db.get(`boards/${boardId}`);
  if (!board) throw err('not-found', 'Проект не найден.');
  const isOwner = board.owner === uid;
  if (!isOwner && !(board.members || []).includes(uid)) throw err('permission-denied', 'Созвон доступен только участникам проекта.');
  if (!callsReady(env)) throw err('failed-precondition', 'Звонки ещё не подключены.');

  const profile = (board.users || {})[uid] || {};
  const moderator = isOwner || profile.role !== 'viewer';
  const name = clean(profile.name || token.name || 'Участник').slice(0, 80);
  const avatar = typeof profile.avatar === 'string' && /^https:\/\//.test(profile.avatar) ? profile.avatar : '';
  const room = await roomFor(boardId);
  const { jwt, exp } = await jaasToken(env, { room, user: { id: uid, name, avatar, moderator } });
  const appId = jaasAppId(env);
  return { ready: true, domain: JAAS_DOMAIN, appId, room, roomName: `${appId}/${room}`, jwt, exp, moderator };
}

/** callsStatus {} → { ready } — сайт решает, показывать ли подсказку «звонки не подключены» */
async function callsStatus(ctx) {
  return { ready: callsReady(ctx.env) };
}

// ---------- «Позвать команду» (пуш и Telegram) ----------
// Только по кнопке в окне созвона, не автоматически. Письма не шлём: созвон идёт сейчас,
// письмо прочитают через час. Кто уже в созвоне (presence.callAt свежий) — тому не шлём.
export const INVITE_REPEAT_MS = 2 * 60 * 1000; // один человек в одном проекте — не чаще раза в 2 минуты
const IN_CALL_MS = 2 * 60 * 1000;
const MAX_INVITE = 50;

export function buildCallInvite({ caller, boardTitle, boardId, cardId, cardTitle }) {
  const title = `${caller} зовёт на созвон`;
  const body = cardId ? `По задаче «${cardTitle}» · ${boardTitle}` : `${boardTitle} · нажмите, чтобы присоединиться`;
  const url = `board.html?b=${encodeURIComponent(boardId)}${cardId ? `&c=${encodeURIComponent(cardId)}` : ''}&call=1`;
  return { title, body, url, button: 'Присоединиться', text: `${title}\n${boardTitle}` };
}

/**
 * callInvite { boardId, to?: [uid], cardId? } → { notified, inCall, total } | { tooSoon, waitS }
 * to — кого позвать (по умолчанию всех участников, кроме себя); cardId — созвон по этой задаче.
 */
async function callInvite(ctx) {
  const { uid, db, data, env } = ctx;
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  const boardId = typeof data.boardId === 'string' && ID_RE.test(data.boardId) ? data.boardId : null;
  if (!boardId) throw err('invalid-argument', 'Некорректный boardId.');
  const board = await db.get(`boards/${boardId}`);
  if (!board) throw err('not-found', 'Проект не найден.');
  const isOwner = board.owner === uid;
  if (!isOwner && !(board.members || []).includes(uid)) throw err('permission-denied', 'Созвон доступен только участникам проекта.');
  if (!callsReady(env)) throw err('failed-precondition', 'Звонки ещё не подключены.');

  const team = [...new Set([board.owner, ...(board.members || [])].filter((x) => typeof x === 'string' && x && x !== uid))];
  const wanted = Array.isArray(data.to) ? new Set(data.to.filter((x) => typeof x === 'string')) : null;
  const targets = (wanted ? team.filter((x) => wanted.has(x)) : team).slice(0, MAX_INVITE);
  if (!targets.length) return { notified: 0, inCall: 0, total: 0 };

  const markPath = `call_invites/${boardId}_${uid}`;
  const now = Date.now();
  const wait = await db.runTransaction(async (tx) => {
    const prev = await tx.get(markPath);
    const left = prev ? INVITE_REPEAT_MS - (now - Number(prev.at)) : 0;
    if (left > 0) return left;
    tx.set(markPath, { by: uid, board: boardId, at: now });
    return 0;
  });
  if (wait > 0) return { notified: 0, tooSoon: true, waitS: Math.ceil(wait / 1000) };

  const key = await vapidKey(env).catch(() => null);
  if (!key && !tgReady(env)) return { notified: 0, inCall: 0, total: targets.length, noChannels: true };
  // Созвон по задаче: название берём из самой карточки (в архиве или чужая — зовём просто в созвон)
  let card = null;
  if (typeof data.cardId === 'string' && ID_RE.test(data.cardId)) {
    const c = await db.get(`boards/${boardId}/cards/${data.cardId}`).catch(() => null);
    if (c && !c.archived) card = { id: data.cardId, title: clean(c.title || 'Без названия').replace(/\s+/g, ' ').slice(0, 120) };
  }
  const users = board.users || {};
  const m = buildCallInvite({
    cardId: card ? card.id : null,
    cardTitle: card ? card.title : '',
    caller: clean((users[uid] && users[uid].name) || (ctx.token && ctx.token.name) || 'Участник').slice(0, 80),
    boardTitle: clean(board.title || 'Проект').slice(0, 80),
    boardId,
  });
  let notified = 0;
  let inCall = 0;
  for (const t of targets) {
    const pres = await db.get(`boards/${boardId}/presence/${t}`).catch(() => null);
    if (pres && now - Number(pres.callAt || 0) < IN_CALL_MS) { inCall++; continue; }
    if (await deliverTo(db, env, fetchImpl, key, false, t, m, `blocko-call-${boardId}`, 'call').catch(() => false)) notified++;
  }
  return { notified, inCall, total: targets.length };
}

export const CALL_HANDLERS = { callToken, callsStatus, callInvite };
