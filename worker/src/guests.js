// Гости офиса: директор приглашает человека не из команды (клиента, партнёра, инвестора) по ссылке.
// Гость без аккаунта: входит в онлайн-комнату этажа, слышит и говорит, видит экраны переговорной и зала.
// Данные проекта (задачи, чат, CRM) гостю не отдаются: в кабинетах и за компьютерами у него пример данных.
//
// guest_invites/<code>  — ссылка: { board, by, at, exp, epoch, uses }
// guest_passes/<token>  — пропуск гостя: { board, uid, name, at, exp, epoch, code }
// guest_boards/<board>  — { epoch }: «закрыть все ссылки» увеличивает epoch, старые ссылки и пропуска не работают.
import { ApiError } from './firestore.js';

export const INVITE_DAYS = 7; // ссылка живёт неделю
export const PASS_MS = 12 * 3600 * 1000; // гость в офисе — до 12 часов с одного входа
export const MAX_USES = 100; // входов по одной ссылке
const CODE_RE = /^[A-Za-z0-9_-]{20,64}$/;
const PASS_RE = /^gp_[A-Za-z0-9_-]{20,64}$/;
const BOARD_RE = /^[A-Za-z0-9_-]{1,128}$/;
const err = (code, message) => new ApiError(code, message);

function rand(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  let s = '';
  for (const b of a) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Имя гостя: одна строка, до 40 знаков */
export function cleanGuestName(v) {
  const s = String(v || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return s || 'Гость';
}

async function ownBoard(db, uid, boardId) {
  if (!BOARD_RE.test(String(boardId || ''))) throw err('invalid-argument', 'Некорректный проект.');
  const board = await db.get(`boards/${boardId}`);
  if (!board) throw err('not-found', 'Проект не найден.');
  if (board.owner !== uid) throw err('permission-denied', 'Приглашать гостей может только руководитель проекта.');
  return board;
}
const epochOf = async (db, boardId) => Number(((await db.get(`guest_boards/${boardId}`).catch(() => null)) || {}).epoch) || 0;

/** guestInvite { boardId } → { code, exp } — новая ссылка для гостя */
async function guestInvite(ctx) {
  const { uid, db, data } = ctx;
  const boardId = String(data.boardId || '');
  await ownBoard(db, uid, boardId);
  const now = Date.now();
  const code = rand(18);
  const exp = now + INVITE_DAYS * 24 * 3600 * 1000;
  await db.set(`guest_invites/${code}`, { board: boardId, by: uid, at: now, exp, epoch: await epochOf(db, boardId), uses: 0 });
  return { code, exp };
}

/** guestRevoke { boardId } → { ok } — все прежние ссылки и гости этого проекта больше не работают */
async function guestRevoke(ctx) {
  const { uid, db, data } = ctx;
  const boardId = String(data.boardId || '');
  await ownBoard(db, uid, boardId);
  await db.set(`guest_boards/${boardId}`, { epoch: (await epochOf(db, boardId)) + 1, at: Date.now() });
  return { ok: true };
}

/** Вход гостя по ссылке (без аккаунта): { code, name } → { token, uid, boardId, name, title, host, hostUid, exp } */
export async function guestJoin(db, data, now = Date.now()) {
  const code = String((data && data.code) || '');
  if (!CODE_RE.test(code)) throw err('invalid-argument', 'Ссылка неполная. Попросите прислать её ещё раз.');
  const inv = await db.get(`guest_invites/${code}`);
  if (!inv || !inv.board) throw err('not-found', 'Ссылка не найдена. Попросите прислать новую.');
  if (inv.exp < now || (Number(inv.epoch) || 0) !== await epochOf(db, inv.board)) throw err('failed-precondition', 'Ссылка больше не работает. Попросите прислать новую.');
  if ((Number(inv.uses) || 0) >= MAX_USES) throw err('resource-exhausted', 'По этой ссылке уже заходили много раз. Попросите прислать новую.');
  const board = await db.get(`boards/${inv.board}`);
  if (!board) throw err('not-found', 'Проект не найден.');
  await db.update(`guest_invites/${code}`, { uses: (Number(inv.uses) || 0) + 1 });
  const name = cleanGuestName(data.name);
  const token = `gp_${rand(24)}`;
  const uid = `g_${rand(12)}`;
  const exp = Math.min(inv.exp, now + PASS_MS);
  await db.set(`guest_passes/${token}`, { board: inv.board, uid, name, at: now, exp, epoch: Number(inv.epoch) || 0, code });
  const users = board.users || {};
  const host = String((users[board.owner] && users[board.owner].name) || 'Руководитель').slice(0, 80);
  // офис гость строит по тем же местам, что и сотрудники (тариф владельца гостю не прочитать)
  const bill = await db.get(`billing/${board.owner}`).catch(() => null);
  const editorsLimit = bill && typeof bill.editorsLimit === 'number' ? bill.editorsLimit : null;
  return { token, uid, boardId: inv.board, name, title: String(board.title || 'Проект').slice(0, 120), host, hostUid: board.owner, exp, editorsLimit };
}

export const isGuestToken = (t) => PASS_RE.test(String(t || ''));

/** Пропуск гостя по токену или ошибка «войдите ещё раз» */
export async function guestPass(db, token, now = Date.now()) {
  if (!isGuestToken(token)) throw err('unauthenticated', 'Откройте ссылку приглашения ещё раз.');
  const p = await db.get(`guest_passes/${token}`);
  if (!p || p.exp < now) throw err('unauthenticated', 'Время визита закончилось. Откройте ссылку приглашения ещё раз.');
  if ((Number(p.epoch) || 0) !== await epochOf(db, p.board)) throw err('unauthenticated', 'Руководитель закрыл гостевые ссылки.');
  return p;
}

// Операции, доступные гостю (голос и видео в комнате) — остальные только участникам
export const GUEST_OPS = new Set(['callsStatus', 'callIce', 'callSfu', 'callBeat']);

export const GUEST_HANDLERS = { guestInvite, guestRevoke };
