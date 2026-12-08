// =====================================================================
// Тарифы Blocko: учёт редакторов и хранилища команды, статус лимитов,
// бронь акционной цены. Запись billing/{uid} делает только сервер.
//
// «Команда» = все облачные доски одного владельца. Редактор считается один раз,
// сколько бы досок владельца он ни редактировал. Владелец и зрители бесплатны.
// =====================================================================
import { ApiError, FV } from './firestore.js';

const MB = 1024 * 1024;
const GB = 1024 * MB;
const DAY = 864e5;

export const PLANS = {
  freeEditors: 2,
  freeStorage: 10 * MB,
  teamStorage: 1 * GB,
  seatUsd: 4,
  trialDays: 30,
  trialMaxEditors: 10,
  graceDays: 7,
  packs: { plus10: { gb: 10, usd: 3 }, plus100: { gb: 100, usd: 7 } },
  promo: { seatYearUsd: 29, limit: 100, endsAt: Date.parse('2027-01-01T00:00:00+02:00') },
};

// Пересчёт читает все карточки и чат команды, поэтому не чаще: экран тарифа — раз в 10 минут,
// фоновая проверка на главной — раз в 6 часов (между пересчётами хранилище растёт при каждой загрузке)
const DETAILS_STALE_MS = 10 * 60 * 1000;
const STATUS_STALE_MS = 6 * 60 * 60 * 1000;
const WARN_RATIO = 0.8;
const MAX_BOARDS = 300;
const MAX_DOCS_PER_COLLECTION = 3000;
const err = (code, message) => new ApiError(code, message);
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

// Размер документа в байтах (как его видит хранилище: JSON в UTF-8)
export function jsonBytes(value) {
  try { return new TextEncoder().encode(JSON.stringify(value)).length; } catch (e) { return 0; }
}

/** Лимиты по тарифу из записи billing (plan, trialEndsAt, paidSeats, packs) */
export function limitsFor(rec, now = Date.now()) {
  const r = rec || {};
  const packs = r.packs || {};
  const packBytes = (Number(packs.plus10) || 0) * PLANS.packs.plus10.gb * GB + (Number(packs.plus100) || 0) * PLANS.packs.plus100.gb * GB;
  const trialActive = r.plan === 'trial' && Number(r.trialEndsAt) > now;
  if (trialActive) return { plan: 'trial', editorsLimit: PLANS.trialMaxEditors, storageLimit: PLANS.teamStorage + packBytes };
  if (r.plan === 'team') {
    return { plan: 'team', editorsLimit: PLANS.freeEditors + Math.max(0, Number(r.paidSeats) || 0), storageLimit: PLANS.teamStorage + packBytes };
  }
  return { plan: 'free', editorsLimit: PLANS.freeEditors, storageLimit: PLANS.freeStorage };
}

/** Статус по использованию: ok | warning | over | readonly */
export function statusFor({ editorsUsed, editorsLimit, storageUsed, storageLimit, overSince, enforce }, now = Date.now()) {
  const overEditors = editorsUsed > editorsLimit;
  const overStorage = storageUsed > storageLimit;
  const over = overEditors || overStorage;
  const overReason = overEditors && overStorage ? 'both' : overEditors ? 'editors' : overStorage ? 'storage' : null;
  const since = over ? (Number(overSince) || now) : null;
  const graceEndsAt = over ? since + PLANS.graceDays * DAY : null;
  let status = 'ok';
  if (over) status = enforce && now >= graceEndsAt ? 'readonly' : 'over';
  // Предупреждение: свободных мест редактора не осталось или хранилище заполнено на 80%
  else if ((editorsLimit > 0 && editorsUsed >= editorsLimit) || storageUsed >= storageLimit * WARN_RATIO) status = 'warning';
  return { over, overReason, overSince: since, graceEndsAt, status };
}

/** Включены ли ограничения (вместе с приёмом оплаты): system/billing.enforce или переменная BILLING_ENFORCE */
export async function enforceEnabled(db, env) {
  if (env && String(env.BILLING_ENFORCE || '') === '1') return true;
  const sys = await db.get('system/billing').catch(() => null);
  return !!(sys && sys.enforce === true);
}

const boardsOf = (db, ownerUid) => db.queryEq('boards', 'owner', ownerUid, MAX_BOARDS);

/** Редакторы команды владельца (без самого владельца) — быстро, без чтения карточек */
export async function teamEditors(db, ownerUid, boards) {
  const list = boards || await boardsOf(db, ownerUid);
  const editors = new Set();
  for (const b of list) {
    for (const [id, u] of Object.entries(b.data.users || {})) {
      if (id !== ownerUid && u && u.role === 'editor' && (b.data.members || []).includes(id)) editors.add(id);
    }
  }
  return editors;
}

/** Полный пересчёт: редакторы, зрители, данные досок, загруженные файлы */
export async function computeUsage(db, ownerUid) {
  const boards = await boardsOf(db, ownerUid);
  const editors = await teamEditors(db, ownerUid, boards);
  const viewers = new Set();
  const people = {};
  const perBoard = [];
  let dataBytes = 0;
  const blobs = [];
  for (const b of boards) {
    const users = b.data.users || {};
    for (const [id, u] of Object.entries(users)) {
      if (id === ownerUid || !(b.data.members || []).includes(id)) continue;
      if (!(u && u.role === 'editor')) viewers.add(id);
      if (!people[id]) people[id] = { uid: id, name: (u && u.name) || 'Участник', avatar: (u && (u.customAvatar || u.avatar)) || null, boards: [] };
      people[id].boards.push({ id: b.id, title: String(b.data.title || 'Без названия').slice(0, 80), role: u && u.role === 'editor' ? 'editor' : 'viewer' });
    }
    let bytes = jsonBytes(b.data);
    const boardBlob = [JSON.stringify(b.data)];
    for (const sub of ['cards', 'chat']) {
      const docs = await db.listDocs(`boards/${b.id}/${sub}`, MAX_DOCS_PER_COLLECTION).catch(() => []);
      for (const d of docs) { bytes += jsonBytes(d.data); boardBlob.push(JSON.stringify(d.data)); }
    }
    dataBytes += bytes;
    blobs.push(boardBlob.join('\n'));
    perBoard.push({ id: b.id, title: String(b.data.title || 'Без названия').slice(0, 80), bytes, editors: 0, viewers: 0 });
  }
  for (const pb of perBoard) {
    const b = boards.find((x) => x.id === pb.id);
    for (const [id, u] of Object.entries(b.data.users || {})) {
      if (id === ownerUid || !(b.data.members || []).includes(id)) continue;
      if (u && u.role === 'editor') pb.editors++; else pb.viewers++;
    }
  }
  // Загруженные файлы считаем, пока на них есть ссылка в данных досок
  let fileBytes = 0;
  const files = await db.queryEq('files', 'owner', ownerUid, 5000).catch(() => []);
  if (files.length) {
    const all = blobs.join('\n');
    for (const f of files) {
      const ref = (f.data.url && all.includes(f.data.url)) || all.includes(`/f/${f.id}`);
      if (ref) {
        const n = Number(f.data.bytes) || 0;
        fileBytes += n;
        const pb = perBoard.find((x) => x.id === f.data.boardId);
        if (pb) pb.bytes += n;
      }
    }
  }
  editors.forEach((id) => viewers.delete(id));
  return {
    boards: boards.length,
    editors: [...editors],
    viewers: viewers.size,
    dataBytes,
    fileBytes,
    storageUsed: dataBytes + fileBytes,
    people: Object.values(people).sort((a, b) => (editors.has(b.uid) - editors.has(a.uid)) || a.name.localeCompare(b.name)),
    perBoard: perBoard.sort((a, b) => b.bytes - a.bytes),
  };
}

/** Пересчитать и сохранить billing/{uid}. Возвращает запись и подробности для экрана тарифа */
export async function refreshBilling(db, env, ownerUid, now = Date.now()) {
  const [prev, usage, enforce] = await Promise.all([
    db.get(`billing/${ownerUid}`).catch(() => null),
    computeUsage(db, ownerUid),
    enforceEnabled(db, env),
  ]);
  const rec = prev || {};
  const lim = limitsFor(rec, now);
  const editorsUsed = usage.editors.length;
  const st = statusFor({ editorsUsed, editorsLimit: lim.editorsLimit, storageUsed: usage.storageUsed, storageLimit: lim.storageLimit, overSince: rec.over ? rec.overSince : null, enforce }, now);
  const next = {
    plan: lim.plan,
    editorsUsed, editorsLimit: lim.editorsLimit, freeEditors: PLANS.freeEditors,
    viewers: usage.viewers, boards: usage.boards,
    storageUsed: usage.storageUsed, storageLimit: lim.storageLimit, dataBytes: usage.dataBytes, fileBytes: usage.fileBytes,
    over: st.over, overReason: st.overReason, overSince: st.overSince, graceEndsAt: st.graceEndsAt,
    status: st.status, enforce, computedAt: now,
  };
  if (rec.plan === 'trial' && !(Number(rec.trialEndsAt) > now)) next.plan = 'free'; // пробный месяц закончился без оплаты
  await db.set(`billing/${ownerUid}`, next, { merge: true });
  // Подробности (имена участников, проекты) — отдельно и только для сервера: billing/{uid} читают участники досок
  await db.set(`billing_details/${ownerUid}`, {
    people: usage.people.slice(0, 200).map((p) => ({ ...p, editor: usage.editors.includes(p.uid) })),
    perBoard: usage.perBoard.slice(0, 100),
    computedAt: now,
  });
  return { record: { ...rec, ...next }, usage };
}

export function publicView(record, usage, now = Date.now()) {
  const r = record || {};
  return {
    plan: r.plan || 'free',
    status: r.status || 'ok',
    enforce: !!r.enforce,
    editorsUsed: r.editorsUsed || 0, editorsLimit: r.editorsLimit || PLANS.freeEditors, freeEditors: PLANS.freeEditors,
    viewers: r.viewers || 0, boards: r.boards || 0,
    storageUsed: r.storageUsed || 0, storageLimit: r.storageLimit || PLANS.freeStorage,
    dataBytes: r.dataBytes || 0, fileBytes: r.fileBytes || 0,
    overReason: r.overReason || null, graceEndsAt: r.graceEndsAt || null,
    trialEndsAt: r.trialEndsAt || null, paidSeats: r.paidSeats || 0, packs: r.packs || {},
    computedAt: r.computedAt || now,
    people: usage ? (usage.people[0] && 'editor' in usage.people[0] ? usage.people : usage.people.map((p) => ({ ...p, editor: (usage.editors || []).includes(p.uid) }))) : undefined,
    perBoard: usage ? usage.perBoard : undefined,
    prices: PLANS,
  };
}

// ---------- место для нового участника (вход по приглашению, смена роли) ----------
/**
 * Какое место займёт uid как редактор у владельца ownerUid:
 * owner | existing (уже редактор в команде) | free | paid | limit (мест нет)
 */
export async function seatFor(db, env, ownerUid, uid, now = Date.now()) {
  if (uid === ownerUid) return { kind: 'owner', editorsUsed: 0, editorsLimit: 0, enforce: false };
  const [rec, editors, enforce] = await Promise.all([
    db.get(`billing/${ownerUid}`).catch(() => null),
    teamEditors(db, ownerUid),
    enforceEnabled(db, env),
  ]);
  const lim = limitsFor(rec, now);
  const base = { editorsUsed: editors.size, editorsLimit: lim.editorsLimit, plan: lim.plan, enforce };
  if (editors.has(uid)) return { kind: 'existing', ...base };
  const after = editors.size + 1;
  if (after > lim.editorsLimit) return { kind: 'limit', ...base };
  return { kind: after > PLANS.freeEditors ? 'paid' : 'free', ...base };
}

// =====================================================================
// Операции сайта
// =====================================================================
async function getBilling(ctx) {
  const { uid, db, env, data } = ctx;
  const now = Date.now();
  const rec = await db.get(`billing/${uid}`).catch(() => null);
  const age = rec ? now - (Number(rec.computedAt) || 0) : Infinity;
  if (!data.force && !data.details && age < STATUS_STALE_MS) return publicView(rec, null, now);
  if (!data.force && data.details && age < DETAILS_STALE_MS) {
    const det = await db.get(`billing_details/${uid}`).catch(() => null);
    if (det && det.people) return publicView(rec, det, now);
  }
  const { record, usage } = await refreshBilling(db, env, uid, now);
  return publicView(record, usage, now);
}

// Владелец меняет роль участника: повышение до редактора проверяет свободные места
async function setMemberRole(ctx) {
  const { uid, db, env, data } = ctx;
  const boardId = data.boardId;
  const member = data.uid;
  if (typeof boardId !== 'string' || !ID_RE.test(boardId)) throw err('invalid-argument', 'Некорректный boardId.');
  if (typeof member !== 'string' || !ID_RE.test(member)) throw err('invalid-argument', 'Некорректный uid.');
  const role = data.role === 'editor' ? 'editor' : 'viewer';
  const board = await db.get(`boards/${boardId}`);
  if (!board) throw err('not-found', 'Проект не найден.');
  if (board.owner !== uid) throw err('permission-denied', 'Роли меняет только владелец.');
  if (member === uid) throw err('failed-precondition', 'Нельзя изменить роль владельца.');
  if (!(board.members || []).includes(member) || !(board.users || {})[member]) throw err('not-found', 'Участник не найден.');
  let seat = null;
  if (role === 'editor') {
    seat = await seatFor(db, env, uid, member);
    if (seat.kind === 'limit' && seat.enforce) {
      const e = err('resource-exhausted', 'seat_limit');
      e.expose = true;
      throw e;
    }
  }
  await db.update(`boards/${boardId}`, { [`users.${member}.role`]: role });
  await db.set(`billing/${uid}`, { computedAt: 0 }, { merge: true }); // пересчитать при следующем открытии
  return { role, seat };
}

// Предновогодняя акция: бронь цены $29 за место в год (первые 100 команд)
async function reservePromo(ctx) {
  const { uid, db, data, token } = ctx;
  const now = Date.now();
  if (now >= PLANS.promo.endsAt) throw err('failed-precondition', 'Акция завершена.');
  const seats = Math.max(1, Math.min(100, Math.floor(Number(data.seats) || 1)));
  const contact = typeof data.contact === 'string' ? data.contact.trim().slice(0, 200) : '';
  let result = null;
  await db.runTransaction(async (tx) => {
    const [counter, mine] = await Promise.all([tx.get('public/promo'), tx.get(`promo/${uid}`)]);
    const reserved = (counter && Number(counter.reserved)) || 0;
    if (mine) {
      tx.update(`promo/${uid}`, { seats, contact, updatedAt: now });
      result = { position: mine.position, reserved, limit: PLANS.promo.limit, seats, already: true };
      return;
    }
    if (reserved >= PLANS.promo.limit) throw err('resource-exhausted', 'Все 100 мест по акции уже забронированы.');
    const position = reserved + 1;
    tx.set(`promo/${uid}`, { uid, email: token.email || null, name: token.name || null, seats, contact, position, priceSeatYearUsd: PLANS.promo.seatYearUsd, createdAt: now });
    tx.set('public/promo', { reserved: FV.increment(1), limit: PLANS.promo.limit, endsAt: PLANS.promo.endsAt, seatYearUsd: PLANS.promo.seatYearUsd }, { merge: true });
    result = { position, reserved: position, limit: PLANS.promo.limit, seats, already: false };
  });
  return result;
}

async function getPromo(ctx) {
  const { uid, db } = ctx;
  const [counter, mine] = await Promise.all([db.get('public/promo').catch(() => null), db.get(`promo/${uid}`).catch(() => null)]);
  return {
    reserved: (counter && Number(counter.reserved)) || 0,
    limit: PLANS.promo.limit, endsAt: PLANS.promo.endsAt, seatYearUsd: PLANS.promo.seatYearUsd,
    mine: mine ? { position: mine.position, seats: mine.seats } : null,
  };
}

export const BILLING_HANDLERS = { getBilling, setMemberRole, reservePromo, getPromo };

/** Ежедневно: команды сверх лимита — пересчитать (уйти в «только чтение» после 7 дней или вернуться в норму) */
export async function billingCron(db, env, now = Date.now()) {
  const over = await db.queryEq('billing', 'over', true, 500).catch(() => []);
  let done = 0;
  for (const b of over) {
    try { await refreshBilling(db, env, b.id, now); done++; } catch (e) { console.error('[billingCron]', b.id, e && e.message); }
  }
  return done;
}
