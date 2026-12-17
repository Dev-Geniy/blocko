// =====================================================================
// Запланированные созвоны команды (этап 11 Blocko Office).
//
// boards/{boardId}/meets/{id} — пишет только сервер (правила Firestore), читают участники.
// meetSave / meetDelete — с сайта и из Claude (MCP). При создании: уведомление приглашённым
// (пуш, письмо, Telegram — что человек включил) и сообщение в чат проекта.
// «За 10 минут» и «начался» рассылает комната офиса проекта (Durable Object) по своему будильнику:
// meetsArm() будит её после каждого изменения.
// Логика повторов и часовых поясов — общая с сайтом: city/meet-logic.js.
// =====================================================================
import { ApiError, FV } from './firestore.js';
import { notifyUser } from './reminders.js';
import { randomHex } from './oauth.js';
import * as M from '../../city/meet-logic.js';

const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_MEETS = 50;
const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const siteOf = (env) => String((env && env.SITE_URL) || 'https://blocko.cloud').replace(/\/+$/, '');
const roleOf = (board, uid) => (board.owner === uid ? 'owner' : ((board.users || {})[uid] || {}).role || 'viewer');
const nameOf = (board, uid) => String(((board.users || {})[uid] || {}).name || 'Участник');
const ROOM_TEXT = { meeting: 'переговорная', hall: 'зал презентаций' };

/** Текст уведомления: new — позвали, soon — через 10 минут, start — начался */
export function buildMeetMessage(kind, { meet, start, boardTitle, boardId, meetId, author }, site) {
  const when = M.whenText(start, meet.tz);
  const room = ROOM_TEXT[meet.room] || ROOM_TEXT.meeting;
  const title = kind === 'soon' ? `Через 10 минут созвон «${meet.title}»` : kind === 'start' ? `Созвон «${meet.title}» начался` : `${author || 'Коллега'} зовёт на созвон «${meet.title}»`;
  const rep = meet.repeat ? `, ${M.REPEAT_TEXT[meet.repeat]}` : '';
  const body = kind === 'new' ? `${when}${rep} · ${boardTitle}, ${room} Blocko Office` : `${boardTitle} · ${room} Blocko Office. Нажмите, чтобы присоединиться.`;
  const url = `city.html?b=${encodeURIComponent(boardId)}&meet=${encodeURIComponent(meetId)}`;
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px;font:14px/1.5 system-ui,sans-serif;color:#111">
    <p style="margin:0 0 4px;font-weight:700;font-size:18px">Blocko Office</p>
    <p style="margin:0;color:#374151"><b>${escHtml(title)}</b></p>
    <p style="margin:8px 0 0;color:#374151">${escHtml(kind === 'new' ? body : `${when} · ${boardTitle}, ${room}`)}</p>
    <p style="margin:24px 0 0"><a href="${escHtml(`${site}/${url}`)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Присоединиться</a></p>
  </div>`;
  return { title, body, url, button: 'Присоединиться', html, text: `${title}\n${body}\n\n${site}/${url}` };
}

// Как requireBoardReader в handlers.js (здесь своя копия: handlers.js сам подключает этот файл)
async function requireBoardReader(db, boardId, uid) {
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

async function writerBoard(db, boardId, uid) {
  if (typeof boardId !== 'string' || !ID_RE.test(boardId)) throw err('invalid-argument', 'Некорректный проект.');
  const board = await requireBoardReader(db, boardId, uid);
  return { board, role: roleOf(board, uid) };
}

/** Будильник комнаты офиса: пересчитать «за 10 минут» и «начался» */
export async function meetsArm(env, boardId) {
  if (!env || !env.CITY) return false;
  try {
    const stub = env.CITY.get(env.CITY.idFromName(boardId));
    const res = await stub.fetch(new Request('https://city/arm', { headers: { 'X-City-Board': boardId, 'X-City-Arm': '1' } }));
    return res.ok;
  } catch (e) { return false; }
}

async function postChat(db, boardId, board, uid, text, mentions) {
  const u = (board.users || {})[uid] || {};
  await db.set(`boards/${boardId}/chat/meet_${Date.now()}_${randomHex(3)}`, {
    text,
    user: { id: uid, name: u.name || 'Участник', avatar: u.avatar || null, customAvatar: u.customAvatar || null, badgeStatus: u.badgeStatus || null, badgeConfig: u.badgeConfig || null },
    likes: [], clientTs: Date.now(), mentions: mentions.slice(0, 20), timestamp: FV.serverTimestamp(),
  });
}

/**
 * Создать или изменить созвон. data: { boardId, id?, meet: {title, at, dur, repeat, invite, tz, room}, chat? }
 * Создают владелец и редакторы; менять и удалять — они же или автор созвона.
 */
export async function saveMeet({ uid, db, env, fetchImpl, data, via = 'site', now = Date.now() }) {
  const { board, role } = await writerBoard(db, data.boardId, uid);
  const boardId = data.boardId;
  const meet = M.normMeet(data.meet);
  if (!meet) throw err('invalid-argument', 'Нужны название и время созвона.');
  let id = typeof data.id === 'string' && data.id ? data.id : '';
  let prev = null;
  if (id) {
    if (!ID_RE.test(id)) throw err('invalid-argument', 'Некорректный созвон.');
    prev = await db.get(`boards/${boardId}/meets/${id}`);
    if (!prev) throw err('not-found', 'Созвон не найден.');
    if (!(role === 'owner' || role === 'editor' || prev.by === uid)) throw err('permission-denied', 'Менять созвон может автор, владелец или редактор.');
  } else {
    if (!(role === 'owner' || role === 'editor')) throw err('permission-denied', 'Планировать созвоны может владелец или редактор проекта.');
    if (!meet.repeat && meet.at + meet.dur * 60000 < now) throw err('invalid-argument', 'Это время уже прошло.');
    const all = await db.listDocs(`boards/${boardId}/meets`, MAX_MEETS + 1);
    if (all.length >= MAX_MEETS) throw err('resource-exhausted', `В проекте уже ${MAX_MEETS} созвонов. Удалите старые.`);
    id = `meet_${now}_${randomHex(3)}`;
  }
  const doc = { ...meet, by: prev ? prev.by : uid, createdAt: prev ? prev.createdAt : new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), via };
  await db.set(`boards/${boardId}/meets/${id}`, doc);
  await meetsArm(env, boardId);
  let notified = 0;
  const start = M.nextStart(meet, now);
  const changedTime = !prev || prev.at !== meet.at || prev.repeat !== meet.repeat;
  if (start && changedTime) {
    const people = M.inviteesOf(meet, board, uid);
    const site = siteOf(env);
    const m = buildMeetMessage('new', { meet, start, boardTitle: String(board.title || 'Проект'), boardId, meetId: id, author: nameOf(board, uid) }, site);
    for (const u of people) if (await notifyUser(db, env, fetchImpl, u, m, `meet-${id}`, 'meet').catch(() => false)) notified++;
    if (data.chat !== false) {
      const who = meet.invite.length ? people.map((u) => `@${nameOf(board, u)}`).join(' ') : 'всех';
      const text = `${prev ? 'Созвон перенесли' : 'Созвон'} «${meet.title}» — ${M.whenText(start, meet.tz)}${meet.repeat ? `, ${M.REPEAT_TEXT[meet.repeat]}` : ''}. Зову ${who} в ${meet.room === 'hall' ? 'зал презентаций' : 'переговорную'} Blocko Office.`;
      await postChat(db, boardId, board, uid, text, people).catch(() => {});
    }
  }
  return { id, start, notified };
}

export async function deleteMeet({ uid, db, env, data }) {
  const { role } = await writerBoard(db, data.boardId, uid);
  const id = String(data.id || '');
  if (!ID_RE.test(id)) throw err('invalid-argument', 'Некорректный созвон.');
  const prev = await db.get(`boards/${data.boardId}/meets/${id}`);
  if (!prev) return { ok: true };
  if (!(role === 'owner' || role === 'editor' || prev.by === uid)) throw err('permission-denied', 'Удалить созвон может автор, владелец или редактор.');
  await db.delete(`boards/${data.boardId}/meets/${id}`);
  await meetsArm(env, data.boardId);
  return { ok: true };
}

/** Созвоны проекта с ближайшим временем (для Claude и проверок) */
export async function listMeets(db, boardId, now = Date.now()) {
  const docs = await db.listDocs(`boards/${boardId}/meets`, MAX_MEETS);
  return docs.map((d) => ({ id: d.id, ...d.data })).map((m) => ({ ...m, next: M.nextStart(m, now) })).sort((a, b) => (a.next || 9e15) - (b.next || 9e15));
}

/**
 * Будильник комнаты: разослать «за 10 минут» и «начался».
 * sent — {ключ: мс} из хранилища комнаты; возвращает новое sent, следующее время и что отправили.
 */
export async function meetsAlarm({ db, env, fetchImpl, boardId, sent = {}, now = Date.now(), live = () => {} }) {
  const board = await db.get(`boards/${boardId}`);
  if (!board) return { sent: {}, next: 0, fired: [] };
  const docs = await db.listDocs(`boards/${boardId}/meets`, MAX_MEETS);
  const meets = Object.fromEntries(docs.map((d) => [d.id, d.data]));
  const { fire, next } = M.meetTick(meets, sent, now);
  const out = { ...sent };
  const site = siteOf(env);
  for (const f of fire) {
    out[f.key] = now;
    const people = M.inviteesOf(f.meet, board, '');
    const m = buildMeetMessage(f.kind, { meet: f.meet, start: f.start, boardTitle: String(board.title || 'Проект'), boardId, meetId: f.id }, site);
    live(people, { t: 'meet', id: f.id, kind: f.kind, title: f.meet.title, start: f.start, room: f.meet.room });
    for (const u of people) await notifyUser(db, env, fetchImpl, u, m, `meet-${f.id}-${f.kind}`, 'meet').catch(() => false);
  }
  for (const [k, t] of Object.entries(out)) if (now - t > 2 * 864e5) delete out[k];
  return { sent: out, next, fired: fire.map((f) => f.key) };
}

export const MEET_HANDLERS = {
  meetSave: (ctx) => saveMeet({ ...ctx, fetchImpl: ctx.fetch || ((...a) => fetch(...a)) }),
  meetDelete: (ctx) => deleteMeet(ctx),
};
