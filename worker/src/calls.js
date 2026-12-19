// =====================================================================
// Видеозвонки в проекте: Cloudflare Realtime (группы) и прямые звонки 1 на 1.
//
// Группа (созвон проекта): браузеры шлют звук и видео в Cloudflare Realtime (SFU), каждый
// забирает дорожки остальных. Ключ приложения знает только этот сервер: сайт ходит в
// Cloudflare через callSfu, а сервер проверяет, что человек — участник проекта, и что
// чужую сессию он не трогает.
// 1 на 1: браузеры соединяются напрямую (WebRTC), сервер выдаёт только адреса STUN/TURN
// (callIce). Если напрямую не выходит, звук и видео идут через TURN Cloudflare. Минуты видео не считаются.
// Лимит видео (камеры и показ экрана): минуты идут, пока в звонке двое и больше и у кого-то
// включена камера или экран. Бесплатно — 60 минут в неделю на команду (сброс в понедельник
// 00:00 по Киеву), платный тариф — 20 часов в месяц (+ пакеты по 20 часов). Голос без лимита.
// «Команда» — аккаунт владельца проекта (тот же, что платит за тариф).
//
// Ключи (GitHub → Settings → Secrets and variables → Actions, потом «Деплой API (Cloudflare)»):
//   CF_REALTIME_APP_ID     — App ID приложения Realtime SFU (панель Cloudflare → Realtime → Serverless SFU)
//   CF_REALTIME_APP_SECRET — App token этого приложения
//   CF_TURN_KEY_ID         — ID ключа TURN (Realtime → TURN Server)
//   CF_TURN_KEY_TOKEN      — API token этого ключа TURN
// Без ключей SFU групповой созвон выключен; без ключей TURN звонки 1 на 1 идут только напрямую.
// =====================================================================
import { ApiError } from './firestore.js';
import { vapidKey, deliverTo } from './reminders.js';
import { readDnd } from './dnd.js';
import { tgReady } from './telegram.js';
import { limitsFor, activePacks, GIFT } from './billing.js';

const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const clean = (v) => String(v || '').trim();
export const RTC_BASE = 'https://rtc.live.cloudflare.com/v1';
export const STUN = [{ urls: ['stun:stun.cloudflare.com:3478'] }];

export const sfuReady = (env) => !!(clean(env.CF_REALTIME_APP_ID) && clean(env.CF_REALTIME_APP_SECRET));
export const turnReady = (env) => !!(clean(env.CF_TURN_KEY_ID) && clean(env.CF_TURN_KEY_TOKEN));
/** Групповой созвон проекта работает, когда есть ключи SFU */
export const callsReady = sfuReady;

// ---------- лимиты видео ----------
export const VIDEO_LIMITS = { freeWeekMin: 60, teamMonthMin: 20 * 60, packMin: 20 * 60, warnMin: 10 };
const kyivParts = (ms) => {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  const o = {};
  f.formatToParts(new Date(ms)).forEach((p) => { o[p.type] = p.value; });
  return o;
};
/** Период счётчика: «w2026-12-14» (понедельник недели по Киеву) или «m2026-12» */
export function periodKey(kind, now = Date.now()) {
  const p = kyivParts(now);
  if (kind === 'month') return `m${p.year}-${p.month}`;
  const dow = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }[p.weekday] || 0;
  const d = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) - dow));
  return `w${d.toISOString().slice(0, 10)}`;
}
/** Сколько минут видео у команды и за какой период */
export function videoAllowance(billing, now = Date.now()) {
  const lim = limitsFor(billing, now);
  const gift = !!billing && Number(billing.giftVideoUntil) > now; // новогодний подарок: +20 ч в месяц (+5 ч в неделю на бесплатном)
  if (lim.plan === 'free') return { plan: 'free', period: periodKey('week', now), limit: VIDEO_LIMITS.freeWeekMin + (gift ? GIFT.videoFreeWeekMin : 0) };
  const packs = activePacks(billing, now).video20;
  return { plan: lim.plan, period: periodKey('month', now), limit: VIDEO_LIMITS.teamMonthMin + packs * VIDEO_LIMITS.packMin + (gift ? GIFT.videoMonthMin : 0) };
}
function usageView(a, rec) {
  const used = rec && rec.period === a.period ? Math.max(0, Number(rec.minutes) || 0) : 0;
  const left = Math.max(0, a.limit - used);
  return { plan: a.plan, period: a.period, limit: a.limit, used, left, over: left <= 0, warn: left > 0 && left <= VIDEO_LIMITS.warnMin };
}

// ---------- кто в каком звонке ----------
// scope «b:<boardId>» — созвон проекта; «c:<callId>» — звонок 1 на 1 (или группа, выросшая из него)
async function resolveScope(db, uid, scope, guest) {
  const m = /^(b|c):([A-Za-z0-9_-]{1,128})$/.exec(String(scope || ''));
  if (!m) throw err('invalid-argument', 'Некорректный звонок.');
  if (m[1] === 'b') {
    const board = await db.get(`boards/${m[2]}`);
    if (!board) throw err('not-found', 'Проект не найден.');
    const isGuest = !!(guest && guest.uid === uid && guest.board === m[2]);
    if (!isGuest && board.owner !== uid && !(board.members || []).includes(uid)) throw err('permission-denied', 'Созвон доступен только участникам проекта.');
    return { scope: `b:${m[2]}`, team: board.owner, board, boardId: m[2] };
  }
  const call = await db.get(`calls/${m[2]}`);
  if (!call) throw err('not-found', 'Звонок не найден.');
  if (guest) throw err('permission-denied', 'Гостю это недоступно.');
  if (!(call.members || []).includes(uid)) throw err('permission-denied', 'Это не ваш звонок.');
  return { scope: `c:${m[2]}`, team: call.team || call.from, call, callId: m[2] };
}

async function teamUsage(db, team, now = Date.now()) {
  const [billing, rec] = await Promise.all([
    db.get(`billing/${team}`).catch(() => null),
    db.get(`call_usage/${team}`).catch(() => null),
  ]);
  return usageView(videoAllowance(billing, now), rec);
}

/** callsStatus {} → { ready, sfu, turn, p2p } — ready: групповой созвон проекта подключён */
async function callsStatus(ctx) {
  const sfu = sfuReady(ctx.env);
  return { ready: sfu, sfu, turn: turnReady(ctx.env), p2p: true };
}

// ---------- адреса STUN/TURN для прямых звонков ----------
let iceCache = null;
const ICE_TTL_S = 6 * 3600;
export function resetIceCache() { iceCache = null; }
/** callIce {} → { iceServers, turn } */
async function callIce(ctx) {
  const { env } = ctx;
  if (!turnReady(env)) return { iceServers: STUN, turn: false };
  const now = Date.now();
  if (iceCache && iceCache.until > now) return { iceServers: iceCache.servers, turn: true };
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  try {
    const r = await fetchImpl(`${RTC_BASE}/turn/keys/${encodeURIComponent(clean(env.CF_TURN_KEY_ID))}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${clean(env.CF_TURN_KEY_TOKEN)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: ICE_TTL_S }),
    });
    const j = await r.json().catch(() => null);
    const list = j && (Array.isArray(j.iceServers) ? j.iceServers : j.iceServers ? [j.iceServers] : null);
    if (!r.ok || !list || !list.length) throw new Error(`turn ${r.status}`);
    // Берём на час меньше срока жизни: разговор, начатый в конце, ещё успеет
    iceCache = { servers: list, until: now + (ICE_TTL_S - 3600) * 1000 };
    return { iceServers: list, turn: true };
  } catch (e) {
    console.warn('[callIce]', e && e.message);
    return { iceServers: STUN, turn: false };
  }
}

// ---------- Cloudflare Realtime (SFU) через сервер ----------
const TRACK_RE = /^([A-Za-z0-9_-]{1,128})-(mic|cam|screen|screenaudio)$/;
const MID_RE = /^[A-Za-z0-9#_-]{1,64}$/;
const SID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const MAX_SDP = 200000;
const MAX_TRACKS = 60;

function sdpOf(v, need) {
  if (!v) { if (need) throw err('invalid-argument', 'Нет описания соединения.'); return null; }
  if (typeof v !== 'object' || !['offer', 'answer'].includes(v.type) || typeof v.sdp !== 'string' || !v.sdp || v.sdp.length > MAX_SDP) {
    throw err('invalid-argument', 'Некорректное описание соединения.');
  }
  return { type: v.type, sdp: v.sdp };
}

async function rtc(ctx, method, path, body) {
  const { env } = ctx;
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  let r;
  try {
    r = await fetchImpl(`${RTC_BASE}/apps/${encodeURIComponent(clean(env.CF_REALTIME_APP_ID))}${path}`, {
      method,
      headers: { Authorization: `Bearer ${clean(env.CF_REALTIME_APP_SECRET)}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    throw err('unavailable', 'Сервис звонков не отвечает. Попробуйте ещё раз.');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errorCode) {
    console.warn('[callSfu]', r.status, j.errorCode, j.errorDescription);
    throw err('unavailable', 'Сервис звонков не принял соединение. Попробуйте ещё раз.');
  }
  return j;
}

/**
 * callSfu { scope, op, sessionId?, sessionDescription?, tracks?, force? }
 *   op new         → { sessionId }
 *   op push        — свои дорожки (trackName «<uid>-mic|cam|screen»), offer → answer
 *   op pull        — дорожки других участников того же звонка → offer (ответ через renegotiate)
 *   op renegotiate — answer после pull
 *   op close       — закрыть свои дорожки по mid
 * Камеру и экран не пускаем, когда минуты видео у команды закончились.
 */
async function callSfu(ctx) {
  const { uid, db, data, env } = ctx;
  if (!sfuReady(env)) throw err('failed-precondition', 'Групповые звонки ещё не подключены.');
  const s = await resolveScope(db, uid, data.scope, ctx.guest);
  const op = String(data.op || '');
  const now = Date.now();
  if (op === 'new') {
    const j = await rtc(ctx, 'POST', '/sessions/new');
    if (!j.sessionId || !SID_RE.test(j.sessionId)) throw err('unavailable', 'Сервис звонков не открыл соединение.');
    await db.set(`call_sessions/${j.sessionId}`, { uid, scope: s.scope, at: now });
    return { sessionId: j.sessionId };
  }
  const sessionId = typeof data.sessionId === 'string' && SID_RE.test(data.sessionId) ? data.sessionId : null;
  if (!sessionId) throw err('invalid-argument', 'Некорректная сессия.');
  const mine = await db.get(`call_sessions/${sessionId}`).catch(() => null);
  if (!mine || mine.uid !== uid || mine.scope !== s.scope) throw err('permission-denied', 'Это не ваше соединение.');
  const base = `/sessions/${encodeURIComponent(sessionId)}`;
  const list = Array.isArray(data.tracks) ? data.tracks.slice(0, MAX_TRACKS + 1) : [];
  if (list.length > MAX_TRACKS) throw err('invalid-argument', 'Слишком много дорожек.');

  if (op === 'push') {
    if (!list.length) throw err('invalid-argument', 'Нет дорожек.');
    const tracks = list.map((t) => {
      const name = String((t && t.trackName) || '');
      const m = TRACK_RE.exec(name);
      if (!m || m[1] !== uid || !MID_RE.test(String((t && t.mid) || ''))) throw err('invalid-argument', 'Некорректная дорожка.');
      return { location: 'local', mid: String(t.mid), trackName: name };
    });
    if (tracks.some((t) => /-(cam|screen)$/.test(t.trackName))) {
      const u = await teamUsage(db, s.team, now);
      if (u.over) throw err('resource-exhausted', 'Минуты видео у команды закончились. Разговор продолжается голосом.');
    }
    return rtc(ctx, 'POST', `${base}/tracks/new`, { sessionDescription: sdpOf(data.sessionDescription, true), tracks });
  }
  if (op === 'pull') {
    if (!list.length) throw err('invalid-argument', 'Нет дорожек.');
    const owners = new Map();
    const tracks = [];
    for (const t of list) {
      const name = String((t && t.trackName) || '');
      const from = String((t && t.sessionId) || '');
      if (!TRACK_RE.test(name) || !SID_RE.test(from)) throw err('invalid-argument', 'Некорректная дорожка.');
      if (!owners.has(from)) owners.set(from, await db.get(`call_sessions/${from}`).catch(() => null));
      const o = owners.get(from);
      if (!o || o.scope !== s.scope) throw err('permission-denied', 'Эта дорожка из другого звонка.');
      tracks.push({ location: 'remote', sessionId: from, trackName: name });
    }
    return rtc(ctx, 'POST', `${base}/tracks/new`, { tracks });
  }
  if (op === 'renegotiate') {
    return rtc(ctx, 'PUT', `${base}/renegotiate`, { sessionDescription: sdpOf(data.sessionDescription, true) });
  }
  if (op === 'close') {
    const tracks = list.map((t) => {
      const mid = String((t && t.mid) || '');
      if (!MID_RE.test(mid)) throw err('invalid-argument', 'Некорректная дорожка.');
      return { mid };
    });
    if (!tracks.length) throw err('invalid-argument', 'Нет дорожек.');
    const force = data.force !== false;
    const body = { tracks, force };
    if (!force) body.sessionDescription = sdpOf(data.sessionDescription, true);
    return rtc(ctx, 'PUT', `${base}/tracks/close`, body);
  }
  throw err('invalid-argument', 'Неизвестное действие.');
}

// ---------- счёт минут видео ----------
const TICK_MS = 55 * 1000; // браузеры отмечаются раз в минуту; один звонок — не больше минуты за минуту

/**
 * callBeat { scope, video, people, tick? } → { plan, period, limit, used, left, over, warn }
 * video — у меня включены камера или экран; people — сколько человек в звонке (со мной).
 * Минута засчитывается, если video и people ≥ 2; от одного звонка — не чаще раза в 55 секунд.
 * tick: false — только узнать остаток (при входе в звонок).
 */
async function callBeat(ctx) {
  const { uid, db, data } = ctx;
  const s = await resolveScope(db, uid, data.scope, ctx.guest);
  const now = Date.now();
  const billing = await db.get(`billing/${s.team}`).catch(() => null);
  const a = videoAllowance(billing, now);
  const counts = data.tick !== false && data.video === true && Number(data.people) >= 2;
  if (!counts) return usageView(a, await db.get(`call_usage/${s.team}`).catch(() => null));
  const path = `call_usage/${s.team}`;
  const rec = await db.runTransaction(async (tx) => {
    const prev = (await tx.get(path)) || {};
    const fresh = prev.period === a.period;
    const ticks = fresh && prev.ticks && typeof prev.ticks === 'object' ? { ...prev.ticks } : {};
    const minutes = fresh ? Math.max(0, Number(prev.minutes) || 0) : 0;
    const key = s.scope.replace(':', '_');
    if (now - Number(ticks[key] || 0) < TICK_MS) return { period: a.period, minutes, ticks };
    // Старые отметки звонков (больше часа) не храним
    Object.keys(ticks).forEach((k) => { if (now - Number(ticks[k]) > 3600 * 1000) delete ticks[k]; });
    ticks[key] = now;
    const next = { period: a.period, minutes: minutes + 1, ticks, updatedAt: now };
    tx.set(path, next);
    return next;
  });
  return usageView(a, rec);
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
  if (!callsReady(env)) throw err('failed-precondition', 'Групповые звонки ещё не подключены.');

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
  let dnd = 0;
  for (const t of targets) {
    const pres = await db.get(`boards/${boardId}/presence/${t}`).catch(() => null);
    if (pres && now - Number(pres.callAt || 0) < IN_CALL_MS) { inCall++; continue; }
    if (await readDnd(db, t, now)) { dnd++; continue; }
    if (await deliverTo(db, env, fetchImpl, key, false, t, m, `blocko-call-${boardId}`, 'call').catch(() => false)) notified++;
  }
  return dnd ? { notified, inCall, dnd, total: targets.length } : { notified, inCall, total: targets.length };
}

// ---------- Звонок 1 на 1 (напрямую, WebRTC) ----------
// Сервер только заводит звонок: проверяет, что звонить можно (коллега по проекту или тот, с кем
// переписывались, и он не заблокировал), пишет calls/{id} и шлёт «звонит вам» пушем и в Telegram.
// Дальше браузеры сами обмениваются описаниями соединения через calls/{id} (правила базы пускают
// только двоих) и соединяются напрямую. Минуты видео не считаются: звонок идёт мимо Cloudflare.
export const DIRECT_REPEAT_MS = 10 * 1000; // одному человеку — не чаще раза в 10 секунд

function dmPair(a, b) { return [a, b].sort().join('_'); }
function personOf(map, uid) {
  const u = (map && map[uid]) || {};
  const out = { name: clean(u.name || '').replace(/\s+/g, ' ').slice(0, 80) };
  if (u.avatar) out.avatar = String(u.avatar).slice(0, 1000);
  if (u.customAvatar) out.customAvatar = String(u.customAvatar).slice(0, 1000);
  return out;
}

export function buildDirectRing({ caller, callId }) {
  const title = `${caller} звонит вам`;
  return { title, body: 'Нажмите, чтобы ответить', url: `index.html?dcall=${encodeURIComponent(callId)}`, button: 'Ответить', text: `${title} в Blocko` };
}

/** directCall { op: 'start', to, boardId? } → { callId, notified } */
async function directCall(ctx) {
  const { uid, db, data, env } = ctx;
  if (!data || data.op !== 'start') throw err('invalid-argument', 'Некорректный запрос.');
  const to = typeof data.to === 'string' && ID_RE.test(data.to) ? data.to : null;
  if (!to || to === uid) throw err('invalid-argument', 'Некому звонить.');

  // Кто кому может звонить: коллеги по проекту или те, у кого есть переписка
  let names = null;
  let boardId = null;
  let team = uid;
  if (typeof data.boardId === 'string' && ID_RE.test(data.boardId)) {
    const board = await db.get(`boards/${data.boardId}`).catch(() => null);
    const people = board ? [board.owner, ...(board.members || [])] : [];
    if (people.includes(uid) && people.includes(to)) { names = board.users || {}; boardId = data.boardId; team = board.owner; }
  }
  if (!names) {
    const dm = await db.get(`dms/${dmPair(uid, to)}`).catch(() => null);
    if (dm && (dm.members || []).includes(uid) && (dm.members || []).includes(to)) {
      if (dm.blocked && Object.keys(dm.blocked).length) throw err('permission-denied', 'В этом диалоге звонки выключены.');
      names = dm.users || {};
    }
  }
  if (!names) throw err('permission-denied', 'Позвонить можно коллеге по проекту или тому, с кем вы переписывались.');

  const now = Date.now();
  const markPath = `call_marks/${uid}_${to}`;
  const wait = await db.runTransaction(async (tx) => {
    const prev = await tx.get(markPath);
    const left = prev ? DIRECT_REPEAT_MS - (now - Number(prev.at)) : 0;
    if (left > 0) return left;
    tx.set(markPath, { at: now });
    return 0;
  });
  if (wait > 0) throw err('resource-exhausted', 'Вы только что звонили этому человеку. Подождите несколько секунд.');

  const me = personOf(names, uid);
  if (!me.name) me.name = clean((ctx.token && ctx.token.name) || 'Коллега').slice(0, 80);
  const them = personOf(names, to);
  if (!them.name) them.name = 'Коллега';
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  const callId = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // «Не беспокоить»: не звоним, человек увидит пропущенный звонок, когда вернётся
  if (await readDnd(db, to, now)) {
    await db.set(`calls/${callId}`, {
      from: uid, to, members: [uid, to], status: 'missed', dnd: true, at: now, endedAt: now,
      users: { [uid]: me, [to]: them }, board: boardId, team,
    });
    return { callId, notified: false, dnd: true };
  }
  await db.set(`calls/${callId}`, {
    from: uid, to, members: [uid, to], status: 'ringing', at: now,
    users: { [uid]: me, [to]: them }, board: boardId, team,
  });

  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  const key = await vapidKey(env).catch(() => null);
  const m = buildDirectRing({ caller: me.name, callId });
  const notified = await deliverTo(db, env, fetchImpl, key, false, to, m, `blocko-dcall-${callId}`, 'call').catch(() => false);
  return { callId, notified: !!notified };
}

export const CALL_HANDLERS = { callsStatus, callIce, callSfu, callBeat, callInvite, directCall };
