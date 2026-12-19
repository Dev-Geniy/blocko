// =====================================================================
// Серверные операции Blocko (Cloudflare Worker): вход на доску, пароли,
// файлы чата и полное удаление проекта. Всё бесплатно и без лимитов.
// =====================================================================
import { ApiError, FV, timestamp, buildWrite } from './firestore.js';
import { hashPassword, verifyPassword, equalsPlain } from './passwords.js';
import { OAUTH_HANDLERS, revokeAllForUser } from './oauth.js';
import { BILLING_HANDLERS, seatFor } from './billing.js';
import { TRAINING_HANDLERS } from './trainings.js';
import { COMPANY_HANDLERS, dropCompanyProfile } from './company.js';
import { MAIL_HANDLERS } from './mail.js';
import { REMINDER_HANDLERS } from './reminders.js';
import { TELEGRAM_HANDLERS } from './telegram.js';
import { CALL_HANDLERS } from './calls.js';
import { GUEST_HANDLERS } from './guests.js';
import { WORKDAY_HANDLERS } from './workday.js';
import { LEAD_HANDLERS, dropCrmLeads } from './leads.js';
import { HOOK_HANDLERS, dropCrmHooks } from './crm-hooks.js';
import { MEET_HANDLERS } from './meets.js';
import { RENEWAL_HANDLERS } from './renewal.js';
import { GIFT_HANDLERS } from './gifts.js';

const UNLOCK_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_PASSWORD_ATTEMPTS = 5;
const PASSWORD_LOCK_MS = 10 * 60 * 1000;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const err = (code, message) => new ApiError(code, message);

function requireId(value, name = 'id') {
  if (typeof value !== 'string' || !ID_RE.test(value)) throw err('invalid-argument', `Некорректный ${name}.`);
  return value;
}

function publicProfile(user, fallback = {}) {
  return {
    name: (user && user.name) || fallback.name || 'User',
    avatar: (user && user.avatar) || fallback.avatar || null,
    customAvatar: (user && user.customAvatar) || null,
    badgeStatus: (user && user.badgeStatus) || null,
    badgeConfig: (user && user.badgeConfig) || null,
  };
}

// =====================================================================
// ДОСКИ: вход и пароли
// =====================================================================
async function enterBoard(ctx) {
  const { uid, db, data, token } = ctx;
  const boardId = requireId(data.boardId, 'boardId');
  const password = typeof data.password === 'string' ? data.password : null;
  const requestedRole = data.role === 'viewer' ? 'viewer' : 'editor';
  const boardPath = `boards/${boardId}`;
  const secretPath = `board_secrets/${boardId}`;

  const [board, secret] = await Promise.all([db.get(boardPath), db.get(secretPath)]);
  if (!board) throw err('not-found', 'Проект не найден.');

  const isOwner = board.owner === uid;
  const isMember = (board.members || []).includes(uid);
  const legacyPlain = typeof board.password === 'string' && board.password ? board.password : null;
  const hasPassword = !!(secret && secret.hash) || !!legacyPlain || board.hasPassword === true;
  const ownerProfile = (board.users || {})[board.owner] || {};
  const preview = {
    title: board.title || 'Без названия',
    owner: { name: ownerProfile.name || 'Владелец', avatar: ownerProfile.avatar || null, customAvatar: ownerProfile.customAvatar || null, badgeConfig: ownerProfile.badgeConfig || null },
    hasPassword,
  };

  if (hasPassword && !isOwner) {
    if (!password) return { status: 'password_required', preview };
    const attempts = (secret && secret.attempts && secret.attempts[uid]) || { count: 0, until: 0 };
    if (attempts.until > Date.now()) throw err('resource-exhausted', 'Слишком много попыток. Подождите 10 минут.');

    let ok = false;
    if (secret && secret.hash) ok = await verifyPassword(password, secret.hash);
    else if (legacyPlain) ok = equalsPlain(password, legacyPlain);

    if (!ok) {
      const count = (attempts.count || 0) + 1;
      const locked = count >= MAX_PASSWORD_ATTEMPTS;
      await db.set(secretPath, { attempts: { [uid]: { count: locked ? 0 : count, until: locked ? Date.now() + PASSWORD_LOCK_MS : 0 } } }, { merge: true });
      throw err('permission-denied', 'wrong_password');
    }

    const secretUpdate = { attempts: { [uid]: FV.delete() } };
    if (legacyPlain && !(secret && secret.hash)) {
      secretUpdate.hash = await hashPassword(legacyPlain); // миграция старого пароля в хэш
      await db.update(boardPath, { password: FV.delete(), hasPassword: true });
    }
    await db.set(secretPath, secretUpdate, { merge: true });
    await db.set(`${boardPath}/unlocks/${uid}`, { expiresAt: timestamp(Date.now() + UNLOCK_TTL_MS) });
  }

  // Какое место займёт новый участник: бесплатное, платное (оплачивает владелец) или зритель
  let role = requestedRole;
  let seat = null;
  if (!isMember && !isOwner) {
    if (requestedRole === 'editor') {
      seat = await seatFor(db, ctx.env, board.owner, uid);
      if (seat.kind === 'limit' && seat.enforce) role = 'viewer';
    } else {
      seat = { kind: 'viewer' };
    }
    preview.seat = { kind: seat.kind, role, requestedRole, editorsUsed: seat.editorsUsed, editorsLimit: seat.editorsLimit, plan: seat.plan || null };
    if (data.dryRun === true) return { status: 'preview', preview };
  } else if (data.dryRun === true) {
    return { status: 'member', preview };
  }

  if (!isMember && !isOwner) {
    const me = await db.get(`users/${uid}`);
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(boardPath);
      const members = (fresh && fresh.members) || [];
      if (members.includes(uid)) return;
      tx.update(boardPath, {
        members: FV.arrayUnion(uid),
        [`users.${uid}`]: { ...publicProfile(me || {}, { name: token.name, avatar: token.picture }), role },
      });
    });
    if (role === 'editor') await db.set(`billing/${board.owner}`, { computedAt: 0 }, { merge: true }).catch(() => {});
    return { status: role === requestedRole ? 'joined' : 'joined_as_viewer', role, preview };
  }
  return { status: 'ok', preview };
}

async function setBoardPassword(ctx) {
  const { uid, db, data } = ctx;
  const boardId = requireId(data.boardId, 'boardId');
  const password = typeof data.password === 'string' ? data.password.trim() : '';
  if (password.length > 128) throw err('invalid-argument', 'Пароль слишком длинный.');

  const boardPath = `boards/${boardId}`;
  const board = await db.get(boardPath);
  if (!board) throw err('not-found', 'Проект не найден.');
  if (board.owner !== uid) throw err('permission-denied', 'Пароль меняет только владелец.');

  if (password) {
    await db.set(`board_secrets/${boardId}`, { hash: await hashPassword(password), attempts: {} });
    await db.update(boardPath, { hasPassword: true, password: FV.delete() });
    // Старые разблокировки больше не действуют
    const ids = await db.listIds(`${boardPath}/unlocks`);
    if (ids.length) await db.commit(ids.map((id) => ({ delete: db.docName(`${boardPath}/unlocks/${id}`) })));
  } else {
    await db.delete(`board_secrets/${boardId}`);
    await db.update(boardPath, { hasPassword: false, password: FV.delete() });
  }
  return { hasPassword: !!password };
}

// =====================================================================
// ДАННЫЕ ПРОЕКТОВ: сгорающие и временные файлы, полное удаление проекта
// Правила базы не дают участнику удалить чужое сообщение, а удалённый документ доски
// оставлял бы «осиротевшие» задачи и чат. Поэтому это делает сервер — после проверки доступа.
// =====================================================================
// Всё, что лежит внутри проекта (вложенные — со своими подколлекциями): при удалении стирается целиком,
// в том числе клиенты CRM с историей, рабочие дни и отчёты, обучения, кабинеты, партии и созвоны.
const BOARD_TREE = {
  cards: {}, chat: {}, presence: {}, activity: {}, unlocks: {},
  meets: {}, trainings: {}, cabinets: {}, games: {}, days: {},
  crms: { clients: { events: {} } },
};

// Тот же доступ, что у правил canReadContent: участник, а у доски с паролем — ещё и разблокировка
export async function requireBoardReader(db, boardId, uid) {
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

// «Одно скачивание»: после скачивания любым участником сообщение с файлом удаляется
async function burnChatFile(ctx) {
  const { uid, db, data } = ctx;
  const boardId = requireId(data.boardId, 'boardId');
  const msgId = requireId(data.msgId, 'msgId');
  await requireBoardReader(db, boardId, uid);
  const path = `boards/${boardId}/chat/${msgId}`;
  const msg = await db.get(path);
  if (!msg) return { deleted: false };
  if (!msg.attachment || msg.attachment.retention !== 'burn') throw err('failed-precondition', 'Это не сгорающий файл.');
  await db.delete(path);
  return { deleted: true };
}

// Файлы «на 1 день / 7 дней»: по истечении срока убираем сам файл, оставляя отметку в чате
async function purgeExpiredChatFiles(ctx) {
  const { uid, db, data } = ctx;
  const boardId = requireId(data.boardId, 'boardId');
  const ids = Array.isArray(data.msgIds) ? [...new Set(data.msgIds)].slice(0, 25) : [];
  ids.forEach((id) => requireId(id, 'msgId'));
  if (!ids.length) return { purged: 0 };
  await requireBoardReader(db, boardId, uid);
  const now = Date.now();
  const writes = [];
  for (const id of ids) {
    const path = `boards/${boardId}/chat/${id}`;
    const msg = await db.get(path);
    const a = msg && msg.attachment;
    if (!a || a.type !== 'file' || !a.url) continue;
    if (!(typeof a.expiresAt === 'number' && a.expiresAt < now)) continue;
    writes.push(buildWrite(db.docName(path), {
      attachment: { type: 'file', name: String(a.name || 'file'), size: String(a.size || ''), retention: String(a.retention || ''), expiresAt: a.expiresAt, expired: true },
    }, 'update'));
  }
  if (writes.length) await db.commit(writes);
  return { purged: writes.length };
}
// Полное удаление облачного проекта владельцем: задачи, чат, статусы, журнал, доступы, пароль
async function deleteBoard(ctx) {
  const { uid, db, data } = ctx;
  const boardId = requireId(data.boardId, 'boardId');
  const board = await db.get(`boards/${boardId}`);
  if (!board) return { deleted: false };
  if (board.owner !== uid) throw err('permission-denied', 'Удалить проект может только владелец.');
  return purgeBoard(db, boardId);
}

/** Удаляет подколлекции документа path по дереву tree (сначала вложенные). Возвращает число удалённых записей */
async function purgeTree(db, path, tree) {
  let removed = 0;
  for (const [sub, kids] of Object.entries(tree)) {
    const nested = Object.keys(kids).length > 0;
    for (let page = 0; page < 100; page++) {
      const ids = await db.listIds(`${path}/${sub}`, 300);
      if (!ids.length) break;
      if (nested) for (const id of ids) removed += await purgeTree(db, `${path}/${sub}/${id}`, kids);
      await db.commit(ids.map((id) => ({ delete: db.docName(`${path}/${sub}/${id}`) })));
      removed += ids.length;
      if (ids.length < 300) break;
    }
  }
  return removed;
}

async function purgeBoard(db, boardId) {
  const boardPath = `boards/${boardId}`;
  await dropCompanyProfile(db, boardId);
  // Адреса приёма заявок в CRM проекта перестают работать вместе с проектом
  const crmIds = await db.listIds(`${boardPath}/crms`, 300).catch(() => []);
  for (const crmId of crmIds) { await dropCrmLeads(db, boardId, crmId); await dropCrmHooks(db, boardId, crmId); }
  // Публичные ссылки на обучения проекта перестают открываться
  const trainingIds = await db.listIds(`${boardPath}/trainings`, 300).catch(() => []);
  for (const id of trainingIds) {
    const t = await db.get(`${boardPath}/trainings/${id}`).catch(() => null);
    if (t && t.publicId) await db.delete(`public_trainings/${t.publicId}`).catch(() => {});
  }
  const removed = await purgeTree(db, boardPath, BOARD_TREE);
  await db.commit([{ delete: db.docName(`board_secrets/${boardId}`) }, { delete: db.docName(boardPath) }]);
  return { deleted: true, removed };
}

// =====================================================================
// МОДЕРАЦИЯ (только администраторы): блокировка, состав доски, удаление доски.
// Каждое действие пишется в system_logs с причиной и email администратора.
// =====================================================================
export const MASTER_EMAIL = 'uajerryua@gmail.com';

export async function adminEmails(db) {
  const sys = await db.get('system/admins');
  return [MASTER_EMAIL, ...((sys && sys.emails) || [])].map((e) => String(e).toLowerCase());
}

export async function requireAdmin(ctx) {
  const email = String(ctx.token.email || '').toLowerCase();
  if (!email || ctx.token.email_verified !== true || !(await adminEmails(ctx.db)).includes(email)) {
    throw err('permission-denied', 'Только для администраторов.');
  }
  return email;
}

function cleanReason(value) {
  const reason = typeof value === 'string' ? value.trim().slice(0, 500) : '';
  if (reason.length < 3) throw err('invalid-argument', 'Укажите причину.');
  return reason;
}

export const adminLog = (db, by, action, target, reason, extra = {}) => db.set(`system_logs/adm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, {
  type: 'admin_action', action, target, reason: reason || '', by, ...extra, createdAt: new Date().toISOString(),
});

// Убрать участников с доски (владельца не трогаем). uids — список или null = все, кроме владельца
async function dropMembers(db, boardId, board, uids) {
  const victims = (board.members || []).filter((m) => m !== board.owner && (!uids || uids.includes(m)));
  if (!victims.length) return [];
  const users = { ...(board.users || {}) };
  victims.forEach((m) => { delete users[m]; });
  await db.update(`boards/${boardId}`, { members: (board.members || []).filter((m) => !victims.includes(m)), users });
  await db.commit(victims.flatMap((m) => [
    { delete: db.docName(`boards/${boardId}/unlocks/${m}`) },
    { delete: db.docName(`boards/${boardId}/presence/${m}`) },
  ]));
  return victims;
}

async function banUser(db, admin, uid, reason, admins) {
  const user = (await db.get(`users/${uid}`)) || {};
  const email = String(user.email || '').toLowerCase();
  if (email && admins.includes(email)) throw err('failed-precondition', 'Администратора заблокировать нельзя.');
  const record = { uid, email: email || null, name: user.name || null, reason, by: admin, at: new Date().toISOString() };
  await db.set(`banned/${uid}`, record);
  if (email) await db.set(`banned_emails/${email}`, record);
  await db.set(`users/${uid}`, { isBanned: true, banReason: reason, bannedAt: record.at }, { merge: true });
  // Подключения Claude перестают работать сразу
  await revokeAllForUser(db, uid);
  let authDisabled = true;
  try { await db.setAuthDisabled(uid, true); } catch (e) { authDisabled = false; }
  // Убираем из всех чужих досок; свои доски остаются, администратор решает о них отдельно
  const boards = await db.queryArrayContains('boards', 'members', uid);
  let leftBoards = 0;
  const ownedBoards = [];
  for (const b of boards) {
    if (b.data.owner === uid) { ownedBoards.push(b.id); continue; }
    leftBoards += (await dropMembers(db, b.id, b.data, [uid])).length;
  }
  return { uid, email: email || null, authDisabled, leftBoards, ownedBoards };
}

async function adminModerate(ctx) {
  const { db, data } = ctx;
  const admin = await requireAdmin(ctx);
  const action = String(data.action || '');
  const reason = action === 'unban' ? (typeof data.reason === 'string' ? data.reason.slice(0, 500) : '') : cleanReason(data.reason);

  if (action === 'ban') {
    const uids = [...new Set([].concat(data.uids || data.uid || []))].map((u) => requireId(u, 'uid'));
    if (!uids.length || uids.length > 100) throw err('invalid-argument', 'Нет пользователей для блокировки.');
    const admins = await adminEmails(db);
    const results = [];
    for (const uid of uids) results.push(await banUser(db, admin, uid, reason, admins));
    await adminLog(db, admin, 'ban', uids.join(','), reason, { boardId: data.boardId || null });
    return { banned: results };
  }

  if (action === 'unban') {
    const uid = requireId(data.uid, 'uid');
    const rec = await db.get(`banned/${uid}`);
    const writes = [{ delete: db.docName(`banned/${uid}`) }];
    if (rec && rec.email) writes.push({ delete: db.docName(`banned_emails/${rec.email}`) });
    await db.commit(writes);
    await db.set(`users/${uid}`, { isBanned: false, banReason: FV.delete(), bannedAt: FV.delete() }, { merge: true });
    let authEnabled = true;
    try { await db.setAuthDisabled(uid, false); } catch (e) { authEnabled = false; }
    await adminLog(db, admin, 'unban', uid, reason);
    return { unbanned: uid, authEnabled };
  }

  const boardId = requireId(data.boardId, 'boardId');
  const board = await db.get(`boards/${boardId}`);
  if (!board) throw err('not-found', 'Доска не найдена.');

  if (action === 'removeMembers') {
    const uids = Array.isArray(data.uids) ? data.uids.map((u) => requireId(u, 'uid')) : null;
    const removed = await dropMembers(db, boardId, board, uids);
    await adminLog(db, admin, 'removeMembers', boardId, reason, { uids: removed });
    return { removed };
  }

  if (action === 'deleteBoard') {
    // Перед удалением можно заблокировать выбранных участников (обычно владельца и соучастников нарушения)
    const banUids = [...new Set([].concat(data.banUids || []))].map((u) => requireId(u, 'uid'));
    const admins = banUids.length ? await adminEmails(db) : [];
    const banned = [];
    for (const uid of banUids) banned.push(await banUser(db, admin, uid, reason, admins));
    const result = await purgeBoard(db, boardId);
    await adminLog(db, admin, 'deleteBoard', boardId, reason, { title: String(board.title || '').slice(0, 200), owner: board.owner || null, banned: banUids });
    return { ...result, banned };
  }

  throw err('invalid-argument', 'Неизвестное действие.');
}

export const HANDLERS = {
  enterBoard, setBoardPassword,
  burnChatFile, purgeExpiredChatFiles, deleteBoard,
  adminModerate,
  ...OAUTH_HANDLERS,
  ...BILLING_HANDLERS,
  ...RENEWAL_HANDLERS,
  ...GIFT_HANDLERS,
  ...TRAINING_HANDLERS,
  ...COMPANY_HANDLERS,
  ...MAIL_HANDLERS,
  ...REMINDER_HANDLERS,
  ...TELEGRAM_HANDLERS,
  ...CALL_HANDLERS,
  ...WORKDAY_HANDLERS,
  ...LEAD_HANDLERS,
  ...HOOK_HANDLERS,
  ...MEET_HANDLERS,
  ...GUEST_HANDLERS,
};
