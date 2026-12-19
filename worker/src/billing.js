// =====================================================================
// Тарифы Blocko: учёт редакторов и хранилища команды, статус лимитов,
// бронь акционной цены. Запись billing/{uid} делает только сервер.
//
// «Команда» = все облачные доски одного владельца. Редактор считается один раз,
// сколько бы досок владельца он ни редактировал. Владелец и зрители бесплатны.
// =====================================================================
import { ApiError, FV } from './firestore.js';
import { requireAdmin, adminLog, adminEmails } from './handlers.js';
import { sendMail, escHtml } from './reminders.js';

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
  // video20 — +20 часов видео в звонках на каждый месяц оплаченного периода (считает calls.js: videoAllowance)
  packs: { plus10: { gb: 10, usd: 2 }, plus100: { gb: 100, usd: 5 }, video20: { hours: 20, usd: 3, max: 10 } },
  // Предновогодняя акция: «Команда» на весь 2027 год одной оплатой в monobank.
  // От 10 мест (seats — минимум), каждое место $29 вместо $40; в гривнах — 1 310 ₴ за место (10 мест = 13 100 ₴).
  // limit — сколько команд (броней) может взять акцию
  promo: {
    seatYearUsd: 29, seatUah: 1310, seats: 10, maxSeats: 200, priceUsd: 290, priceUah: 13100, limit: 100,
    endsAt: Date.parse('2027-01-01T00:00:00+02:00'),
    claimUntil: Date.parse('2027-01-08T00:00:00+02:00'), // «Я оплатил» после 31.12 — для оплативших в последний день
    paidUntil: Date.parse('2028-01-01T00:00:00+02:00'),
  },
  annualSeatUsd: 40, // годовая оплата: 10 месяцев по $4 за место при любом числе мест
  uahRate: 45.11, // курс для счетов в гривнах (НБУ 7.12.2026); сумма округляется до 10 ₴
  periods: [1, 6, 12],
  // Скидки за период (места и пакеты памяти): год — 10 месяцев вместо 12, полгода — 10%
  halfYearDiscountPct: 10,
};

// Новогодний подарок (gifts.js): размеры призов
export const GIFT = { storageBytes: 270 * MB, offUsd: 27, offPct: 27, offPctMaxUsd: 50, videoFreeWeekMin: 300, videoMonthMin: 1200 };

/** Скидка-подарок на счёт: { usd, uah, giftOffUsd } или null. Работает, пока не истекла и не использована оплатой */
export function giftDiscount(bill, q, now = Date.now()) {
  const g = bill && bill.giftOff;
  if (!g || g.used || !(Number(g.until) > now) || !(Number(q.usd) > 0)) return null;
  const off = g.kind === 'pct' ? Math.min(GIFT.offPctMaxUsd, Math.round(q.usd * GIFT.offPct) / 100) : GIFT.offUsd;
  const usd = Math.max(1, Math.round((q.usd - off) * 100) / 100);
  return { usd, uah: round10(usd * PLANS.uahRate), giftOffUsd: Math.round((q.usd - usd) * 100) / 100, giftKind: g.kind };
}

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

/**
 * Пакеты, которые действуют сейчас: из счёта на тариф (packs, живут вместе с оплаченным периодом)
 * плюс докупленные отдельно к действующему тарифу (addons: { packs, until } — свой срок)
 */
export function activePacks(rec, now = Date.now()) {
  const r = rec || {};
  const base = r.packs || {};
  const add = r.addons && Number(r.addons.until) > now ? r.addons.packs || {} : {};
  const sum = (k) => Math.max(0, Number(base[k]) || 0) + Math.max(0, Number(add[k]) || 0);
  return { plus10: sum('plus10'), plus100: sum('plus100'), video20: sum('video20') };
}

/** Лимиты по тарифу из записи billing (plan, trialEndsAt, paidSeats, packs, addons) */
export function limitsFor(rec, now = Date.now()) {
  const r = rec || {};
  const base = planLimits(r, now);
  // Новогодние подарки (gifts.js): +270 МБ и +1 место — поверх любого тарифа, пока не истёк срок
  if (Number(r.giftStorageUntil) > now) base.storageLimit += GIFT.storageBytes;
  if (Number(r.giftSeatUntil) > now) base.editorsLimit += 1;
  return base;
}
function planLimits(r, now) {
  const packs = activePacks(r, now);
  const packBytes = (Number(packs.plus10) || 0) * PLANS.packs.plus10.gb * GB + (Number(packs.plus100) || 0) * PLANS.packs.plus100.gb * GB;
  const trialActive = r.plan === 'trial' && Number(r.trialEndsAt) > now;
  if (trialActive) return { plan: 'trial', editorsLimit: PLANS.trialMaxEditors, storageLimit: PLANS.teamStorage + packBytes };
  if (r.plan === 'team' && (!r.paidUntil || Number(r.paidUntil) > now)) {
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
    trialEndsAt: r.trialEndsAt || null, paidSeats: r.paidSeats || 0, paidUntil: r.paidUntil || null, packs: r.packs || {},
    addons: r.addons && Number(r.addons.until) > now ? { packs: r.addons.packs || {}, until: r.addons.until } : null,
    giftOff: r.giftOff && !r.giftOff.used && Number(r.giftOff.until) > now ? { kind: r.giftOff.kind, until: r.giftOff.until } : null,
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

// ---------- Предновогодняя акция: персональный код → оплата в monobank → ручное подтверждение ----------
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function promoCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `BL-${[...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')}`;
}

/** Цена акции за число мест: от 10 до 200, $29 и 1 310 ₴ за место на весь 2027 год */
export function promoPrice(seats) {
  const raw = seats == null || seats === '' ? PLANS.promo.seats : Number(seats);
  const s = Math.floor(raw);
  if (!(Number.isFinite(raw) && s === raw && s >= PLANS.promo.seats && s <= PLANS.promo.maxSeats)) {
    throw err('invalid-argument', `По акции — от ${PLANS.promo.seats} до ${PLANS.promo.maxSeats} мест.`);
  }
  return { seats: s, priceUsd: s * PLANS.promo.seatYearUsd, priceUah: s * PLANS.promo.seatUah, fullUsd: s * PLANS.annualSeatUsd };
}

function promoView(p) {
  if (!p) return null;
  return {
    position: p.position, code: p.code, seats: p.seats || PLANS.promo.seats,
    priceUsd: p.priceUsd || PLANS.promo.priceUsd, priceUah: p.priceUah || PLANS.promo.priceUah,
    status: p.status || 'reserved', claim: p.claim || null,
    rejectReason: p.rejectReason || null, confirmedAt: p.confirmedAt || null, paidUntil: p.paidUntil || null, thanksAt: p.thanksAt || null,
  };
}

// Шаг 1: забронировать акцию на нужное число мест (от 10) и получить персональный код для комментария к оплате.
// Пока счёт не оплачен и не на проверке, число мест можно поменять: код тот же, сумма пересчитывается.
async function reservePromo(ctx) {
  const { uid, db, token } = ctx;
  const data = ctx.data || {};
  const price = promoPrice(data.seats);
  const now = Date.now();
  let result = null;
  await db.runTransaction(async (tx) => {
    const [counter, mine] = await Promise.all([tx.get('public/promo'), tx.get(`promo/${uid}`)]);
    const reserved = (counter && Number(counter.reserved)) || 0;
    if (mine) {
      const locked = mine.status === 'paid' || mine.status === 'claimed';
      const patch = {};
      if (!mine.code) Object.assign(patch, { code: promoCode(), status: mine.status || 'reserved' });
      // Число мест меняем, только если человек сам его прислал и счёт ещё не оплачивали
      if (!locked && data.seats != null && (Number(mine.seats) !== price.seats || !mine.code)) {
        if (now >= PLANS.promo.endsAt) throw err('failed-precondition', 'Акция завершилась 31 декабря.');
        Object.assign(patch, { seats: price.seats, priceUsd: price.priceUsd, priceUah: price.priceUah });
      } else if (!mine.code) {
        Object.assign(patch, { seats: PLANS.promo.seats, priceUsd: PLANS.promo.priceUsd, priceUah: PLANS.promo.priceUah });
      }
      if (Object.keys(patch).length) tx.update(`promo/${uid}`, { ...patch, updatedAt: now });
      result = { ...promoView({ ...mine, ...patch }), reserved, limit: PLANS.promo.limit, already: true };
      return;
    }
    if (now >= PLANS.promo.endsAt) throw err('failed-precondition', 'Акция завершилась 31 декабря.');
    if (reserved >= PLANS.promo.limit) throw err('resource-exhausted', 'Все 100 мест по акции уже заняты.');
    const position = reserved + 1;
    const rec = {
      uid, email: token.email || null, name: token.name || null, position, code: promoCode(),
      seats: price.seats, priceUsd: price.priceUsd, priceUah: price.priceUah, status: 'reserved', createdAt: now,
    };
    tx.set(`promo/${uid}`, rec);
    tx.set('public/promo', { reserved: FV.increment(1), limit: PLANS.promo.limit, endsAt: PLANS.promo.endsAt }, { merge: true });
    result = { ...promoView(rec), reserved: position, limit: PLANS.promo.limit, already: false };
  });
  return result;
}

const cleanText = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max) : '');

// Шаг 2: «Я оплатил» — данные для сверки с выпиской банки
async function claimPromoPayment(ctx) {
  const { uid, db, data } = ctx;
  const now = Date.now();
  if (now >= PLANS.promo.claimUntil) throw err('failed-precondition', 'Приём заявок по акции закрыт.');
  const mine = await db.get(`promo/${uid}`);
  if (!mine || !mine.code) throw err('failed-precondition', 'Сначала получите код оплаты.');
  if (mine.status === 'paid') throw err('failed-precondition', 'Оплата уже подтверждена.');
  const payerName = cleanText(data.payerName, 80);
  if (payerName.length < 2) throw err('invalid-argument', 'Укажите имя отправителя, как в банке.');
  const last4 = cleanText(data.last4, 4);
  if (last4 && !/^\d{4}$/.test(last4)) throw err('invalid-argument', 'Последние 4 цифры карты — только цифры.');
  const paidAt = Number(data.paidAt);
  if (!Number.isFinite(paidAt) || paidAt > now + 10 * 60 * 1000 || paidAt < now - 30 * DAY) throw err('invalid-argument', 'Укажите дату и время оплаты.');
  const claim = { payerName, last4: last4 || null, paidAt, note: cleanText(data.note, 300), at: now, via: mine.thanksAt ? 'thanks+form' : 'form' };
  await db.update(`promo/${uid}`, { status: 'claimed', claim, rejectReason: null, updatedAt: now });
  await notifyAdminsAboutClaim(db, ctx.env, ctx.fetch || ((...a) => fetch(...a)), { kind: 'promo', code: mine.code, uah: mine.priceUah, email: ctx.token && ctx.token.email, name: ctx.token && ctx.token.name, claim }).catch(() => false);
  return promoView({ ...mine, status: 'claimed', claim, rejectReason: null });
}

// ---------- Ссылка благодарности monobank ----------
// monobank показывает её только тем, кто пополнил банку на сумму не меньше порога (13 000 ₴).
// Ссылка ведёт на blocko.cloud/thanks.html?k=<ключ>: вошедший пользователь отмечается в CRM
// администратора («перешёл по ссылке благодарности»). Ключ хранится в system/billing только как SHA-256.
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function promoThanks(ctx) {
  const { uid, db, data, token } = ctx;
  const key = typeof data.key === 'string' ? data.key.trim() : '';
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(key)) throw err('permission-denied', 'Ссылка недействительна.');
  const sys = await db.get('system/billing').catch(() => null);
  // thanksLinks.{kind} = { hash, active, ... } (админка); thanksKeys.{kind} = hash — ссылки первой версии
  const links = (sys && sys.thanksLinks) || {};
  const legacy = (sys && sys.thanksKeys) || {};
  const hash = await sha256Hex(key);
  const kind = [...new Set([...Object.keys(links), ...Object.keys(legacy)])]
    .find((k) => ((links[k] && links[k].hash) || legacy[k]) === hash);
  if (!kind) throw err('permission-denied', 'Ссылка недействительна или устарела.');
  if (links[kind] && links[kind].active === false) throw err('permission-denied', 'Ссылка отключена. Напишите в Поддержку — найдём платёж по коду.');
  const now = Date.now();
  await db.set(`pay_signals/${uid}_${now}`, { uid, email: token.email || null, name: token.name || null, kind, at: now });
  if (kind !== 'promo') {
    // Обычная оплата: отметить последний неоплаченный счёт пользователя
    const list = await db.queryEq('invoices', 'uid', uid, 50).catch(() => []);
    const open = list.filter((d) => d.data.status === 'issued' || d.data.status === 'rejected')
      .sort((a, b) => (b.data.createdAt || 0) - (a.data.createdAt || 0))[0];
    if (!open) return { kind, at: now, promo: null, invoice: null };
    const patch = { status: 'claimed', thanksAt: now, updatedAt: now, rejectReason: null };
    if (!open.data.claim) patch.claim = { via: 'thanks', at: now };
    await db.update(`invoices/${open.id}`, patch);
    return { kind, at: now, promo: null, invoice: invoiceView(open.id, { ...open.data, ...patch }) };
  }

  // Оплата акции: отметить бронь (создать, если человек оплатил, не взяв код на сайте)
  let view = null;
  await db.runTransaction(async (tx) => {
    const [counter, mine] = await Promise.all([tx.get('public/promo'), tx.get(`promo/${uid}`)]);
    if (mine) {
      const patch = { thanksAt: now, updatedAt: now };
      if (!mine.code) patch.code = promoCode();
      if (mine.status !== 'paid') patch.status = 'claimed';
      if (!mine.claim) patch.claim = { via: 'thanks', at: now };
      tx.update(`promo/${uid}`, patch);
      view = promoView({ ...mine, ...patch });
      return;
    }
    const position = ((counter && Number(counter.reserved)) || 0) + 1;
    const rec = {
      uid, email: token.email || null, name: token.name || null, position, code: promoCode(),
      seats: PLANS.promo.seats, priceUsd: PLANS.promo.priceUsd, priceUah: PLANS.promo.priceUah,
      status: 'claimed', claim: { via: 'thanks', at: now }, thanksAt: now, createdAt: now,
    };
    tx.set(`promo/${uid}`, rec);
    tx.set('public/promo', { reserved: FV.increment(1), limit: PLANS.promo.limit, endsAt: PLANS.promo.endsAt }, { merge: true });
    view = promoView(rec);
  });
  return { kind, at: now, promo: view };
}

async function getPromo(ctx) {
  const { uid, db } = ctx;
  const [counter, mine] = await Promise.all([db.get('public/promo').catch(() => null), db.get(`promo/${uid}`).catch(() => null)]);
  return {
    reserved: (counter && Number(counter.reserved)) || 0,
    limit: PLANS.promo.limit, endsAt: PLANS.promo.endsAt, claimUntil: PLANS.promo.claimUntil,
    seats: PLANS.promo.seats, maxSeats: PLANS.promo.maxSeats, priceUsd: PLANS.promo.priceUsd, priceUah: PLANS.promo.priceUah,
    seatYearUsd: PLANS.promo.seatYearUsd, seatUah: PLANS.promo.seatUah,
    annualSeatUsd: PLANS.annualSeatUsd, monthlySeatUsd: PLANS.seatUsd, paidUntil: PLANS.promo.paidUntil,
    mine: promoView(mine),
  };
}

// Шаг 3 (администратор): сверил поступление в банке → подтвердить или отклонить
async function adminPromoDecision(ctx) {
  const { db, data } = ctx;
  const admin = await requireAdmin(ctx);
  const target = data.uid;
  if (typeof target !== 'string' || !ID_RE.test(target)) throw err('invalid-argument', 'Некорректный uid.');
  const mine = await db.get(`promo/${target}`);
  if (!mine) throw err('not-found', 'Бронь не найдена.');
  const now = Date.now();
  if (data.decision === 'confirm') {
    await db.update(`promo/${target}`, { status: 'paid', confirmedAt: now, confirmedBy: admin, paidUntil: PLANS.promo.paidUntil, rejectReason: null, updatedAt: now });
    await db.set(`billing/${target}`, { plan: 'team', paidSeats: Number(mine.seats) || PLANS.promo.seats, paidUntil: PLANS.promo.paidUntil, paidVia: 'promo2027', computedAt: 0 }, { merge: true });
    await adminLog(db, admin, 'promoConfirm', `promo/${target}`, data.note ? String(data.note).slice(0, 300) : `${mine.code} · ${mine.priceUah} грн`);
    return { status: 'paid' };
  }
  if (data.decision === 'reject') {
    const reason = cleanText(data.reason, 300);
    if (reason.length < 3) throw err('invalid-argument', 'Укажите причину.');
    await db.update(`promo/${target}`, { status: 'rejected', rejectReason: reason, updatedAt: now });
    if (mine.status === 'paid') await db.set(`billing/${target}`, { plan: 'free', paidSeats: 0, paidUntil: null, computedAt: 0 }, { merge: true });
    await adminLog(db, admin, 'promoReject', `promo/${target}`, reason);
    return { status: 'rejected' };
  }
  throw err('invalid-argument', 'decision: confirm или reject.');
}


// =====================================================================
// Обычные оплаты тарифа: счёт → банка monobank → «Я оплатил» / ссылка благодарности → подтверждение
// =====================================================================
const round10 = (n) => Math.max(10, Math.round(n / 10) * 10);

/** Цена за период по месячной цене: год — 10 месяцев (2 в подарок), полгода — скидка 10%, округление до $1 */
export function periodUsd(monthlyUsd, months) {
  if (months === 12) return monthlyUsd * 10;
  if (months === 6) return Math.round((monthlyUsd * 6 * (100 - PLANS.halfYearDiscountPct)) / 100);
  return monthlyUsd * months;
}

/** Цена счёта: места и пакеты памяти за период при любом числе мест (см. periodUsd) */
// seats = 0 — только пакеты к уже действующему тарифу «Команда» (addon)
export function priceInvoice({ seats, months, plus10 = 0, plus100 = 0, video20 = 0 }) {
  const s = Math.floor(Number(seats));
  const m = Math.floor(Number(months));
  const p10 = Math.floor(Number(plus10) || 0);
  const p100 = Math.floor(Number(plus100) || 0);
  const v20 = Math.floor(Number(video20) || 0);
  if (!(s >= 0 && s <= 200)) throw err('invalid-argument', 'Мест: от 1 до 200.');
  if (!PLANS.periods.includes(m)) throw err('invalid-argument', 'Период: 1, 6 или 12 месяцев.');
  if (!(p10 >= 0 && p10 <= 20 && p100 >= 0 && p100 <= 20)) throw err('invalid-argument', 'Пакетов хранилища: до 20.');
  if (!(v20 >= 0 && v20 <= PLANS.packs.video20.max)) throw err('invalid-argument', `Пакетов видео: до ${PLANS.packs.video20.max}.`);
  const addon = s === 0;
  if (addon && !(p10 || p100 || v20)) throw err('invalid-argument', 'Выберите места или пакеты.');
  const annual = m === 12;
  const freeMonths = annual ? 2 : 0;
  const discountPct = m === 6 ? PLANS.halfYearDiscountPct : 0;
  const seatsUsd = periodUsd(s * PLANS.seatUsd, m);
  const packsMonth = p10 * PLANS.packs.plus10.usd + p100 * PLANS.packs.plus100.usd + v20 * PLANS.packs.video20.usd;
  const packsUsd = periodUsd(packsMonth, m);
  const usd = seatsUsd + packsUsd;
  const fullUsd = (s * PLANS.seatUsd + packsMonth) * m;
  return { seats: s, months: m, addon, packs: { plus10: p10, plus100: p100, video20: v20 }, annual, freeMonths, discountPct, seatsUsd, packsUsd, usd, uah: round10(usd * PLANS.uahRate), fullUsd };
}

export function invoiceView(id, d) {
  return {
    id, code: d.code, seats: d.seats, months: d.months, addon: !!d.addon, packs: d.packs || {}, annual: !!d.annual,
    freeMonths: d.freeMonths != null ? d.freeMonths : (d.annual ? 2 : 0), discountPct: d.discountPct || 0,
    usd: d.usd, uah: d.uah, fullUsd: d.fullUsd || d.usd, status: d.status, claim: d.claim || null,
    thanksAt: d.thanksAt || null, rejectReason: d.rejectReason || null, confirmedAt: d.confirmedAt || null,
    paidUntil: d.paidUntil || null, createdAt: d.createdAt, renewalFor: d.renewalFor || null, giftOffUsd: d.giftOffUsd || 0,
  };
}

async function quoteInvoice(ctx) {
  const q = priceInvoice(ctx.data || {});
  const bill = ctx.uid ? await ctx.db.get(`billing/${ctx.uid}`).catch(() => null) : null;
  const g = giftDiscount(bill, q);
  return g ? { ...q, fullUsd: q.fullUsd, usdBeforeGift: q.usd, usd: g.usd, uah: g.uah, giftOffUsd: g.giftOffUsd } : q;
}

async function createInvoice(ctx) {
  const { uid, db, token, data } = ctx;
  const q = priceInvoice(data || {});
  const bill = await db.get(`billing/${uid}`).catch(() => null);
  const gift = giftDiscount(bill, q);
  if (gift) Object.assign(q, { usd: gift.usd, uah: gift.uah });
  if (q.addon) {
    if (limitsFor(bill).plan !== 'team') throw err('failed-precondition', 'Пакеты отдельно докупаются к действующему тарифу «Команда». Выберите места вместе с пакетами.');
  }
  const list = await db.queryEq('invoices', 'uid', uid, 50).catch(() => []);
  if (list.filter((d) => d.data.status === 'issued').length >= 3) throw err('resource-exhausted', 'У вас уже 3 неоплаченных счёта. Оплатите или дождитесь проверки.');
  const id = `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const rec = {
    uid, email: token.email || null, name: token.name || null, code: promoCode(),
    seats: q.seats, months: q.months, addon: q.addon, packs: q.packs, annual: q.annual, freeMonths: q.freeMonths, discountPct: q.discountPct, usd: q.usd, uah: q.uah, fullUsd: q.fullUsd,
    rate: PLANS.uahRate, status: 'issued', createdAt: Date.now(),
  };
  if (gift) rec.giftOffUsd = gift.giftOffUsd;
  await db.set(`invoices/${id}`, rec);
  return invoiceView(id, rec);
}

async function listInvoices(ctx) {
  const { uid, db } = ctx;
  const list = await db.queryEq('invoices', 'uid', uid, 50).catch(() => []);
  return list.map((d) => invoiceView(d.id, d.data)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 20);
}

async function claimInvoicePayment(ctx) {
  const { uid, db, data } = ctx;
  const id = String(data.id || '');
  if (!/^inv_[a-z0-9_]{4,40}$/.test(id)) throw err('invalid-argument', 'Некорректный счёт.');
  const inv = await db.get(`invoices/${id}`);
  if (!inv || inv.uid !== uid) throw err('not-found', 'Счёт не найден.');
  if (inv.status === 'paid') throw err('failed-precondition', 'Счёт уже оплачен.');
  const payerName = cleanText(data.payerName, 80);
  if (payerName.length < 2) throw err('invalid-argument', 'Укажите имя отправителя, как в банке.');
  const last4 = cleanText(data.last4, 4);
  if (last4 && !/^\d{4}$/.test(last4)) throw err('invalid-argument', 'Последние 4 цифры карты — только цифры.');
  const now = Date.now();
  const paidAt = Number(data.paidAt);
  if (!Number.isFinite(paidAt) || paidAt > now + 10 * 60 * 1000 || paidAt < now - 30 * DAY) throw err('invalid-argument', 'Укажите дату и время оплаты.');
  const claim = { payerName, last4: last4 || null, paidAt, note: cleanText(data.note, 300), at: now, via: inv.thanksAt ? 'thanks+form' : 'form' };
  await db.update(`invoices/${id}`, { status: 'claimed', claim, rejectReason: null, updatedAt: now });
  await notifyAdminsAboutClaim(db, ctx.env, ctx.fetch || ((...a) => fetch(...a)), { kind: 'invoice', code: inv.code, uah: inv.uah, email: inv.email, name: inv.name, claim }).catch(() => false);
  return invoiceView(id, { ...inv, status: 'claimed', claim, rejectReason: null });
}


/** «Я оплатил»: письмо администраторам, чтобы подтвердить платёж быстрее (ошибки письма не мешают заявке) */
export async function notifyAdminsAboutClaim(db, env, fetchImpl, { kind, code, uah, email, name, claim }) {
  if (!env || !env.BREVO_API_KEY) return false;
  const to = await adminEmails(db).catch(() => []);
  const site = String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');
  const when = new Date(claim.paidAt).toLocaleString('ru-RU', { timeZone: 'Europe/Kyiv' });
  const title = `Blocko: «Я оплатил» · ${code} · ${uah} ₴`;
  const lines = [`${kind === 'promo' ? 'Акция' : 'Счёт'} ${code} на ${uah} ₴`, `Клиент: ${name || ''} ${email || ''}`.trim(), `Отправитель: ${claim.payerName}${claim.last4 ? ` · карта *${claim.last4}` : ''}`, `Когда: ${when}`, claim.note ? `Комментарий: ${claim.note}` : ''].filter(Boolean);
  const html = `<div style="font:14px/1.5 system-ui,sans-serif;padding:24px"><p style="font-weight:700;font-size:18px;margin:0 0 8px">Проверить платёж</p>${lines.map((l) => `<p style="margin:0">${escHtml(l)}</p>`).join('')}<p style="margin:16px 0 0"><a href="${escHtml(`${site}/admin.html`)}">Открыть администрирование</a></p></div>`;
  let sent = false;
  for (const addr of [...new Set(to)].slice(0, 5)) if (await sendMail(env, fetchImpl, addr, title, html, `${lines.join('\n')}\n\n${site}/admin.html`).catch(() => false)) sent = true;
  return sent;
}

/** Месяцы к дате (календарные) */
function addMonths(ts, months) {
  const d = new Date(ts);
  d.setMonth(d.getMonth() + months);
  return d.getTime();
}

async function adminInvoiceDecision(ctx) {
  const { db, data } = ctx;
  const admin = await requireAdmin(ctx);
  const id = String(data.id || '');
  if (!/^inv_[a-z0-9_]{4,40}$/.test(id)) throw err('invalid-argument', 'Некорректный счёт.');
  const inv = await db.get(`invoices/${id}`);
  if (!inv) throw err('not-found', 'Счёт не найден.');
  const now = Date.now();
  if (data.decision === 'confirm') {
    if (inv.status === 'paid') throw err('failed-precondition', 'Счёт уже подтверждён.');
    const bill = (await db.get(`billing/${inv.uid}`).catch(() => null)) || {};
    // скидка-подарок в счёте — использована
    if (Number(inv.giftOffUsd) > 0 && bill.giftOff && !bill.giftOff.used) await db.set(`billing/${inv.uid}`, { giftOff: { ...bill.giftOff, used: true, usedOn: id } }, { merge: true });
    if (inv.addon || Number(inv.seats) === 0) {
      // Только пакеты к действующему тарифу: свой срок, места и оплаченный период не меняются
      const cur = bill.addons && Number(bill.addons.until) > now ? Number(bill.addons.until) : now;
      const until = addMonths(cur, inv.months);
      await db.update(`invoices/${id}`, { status: 'paid', confirmedAt: now, confirmedBy: admin, paidUntil: until, rejectReason: null, updatedAt: now });
      await db.set(`billing/${inv.uid}`, { addons: { packs: inv.packs || {}, until, via: id }, computedAt: 0 }, { merge: true });
      await adminLog(db, admin, 'invoiceConfirm', `invoices/${id}`, `${inv.code} · ${inv.uah} грн · пакеты × ${inv.months} мес.`);
      return { status: 'paid', paidUntil: until };
    }
    // Срок продлевается от текущей оплаченной даты, если она ещё не прошла; места и пакеты — из счёта
    const from = bill.plan === 'team' && Number(bill.paidUntil) > now ? Number(bill.paidUntil) : now;
    const paidUntil = addMonths(from, inv.months);
    await db.update(`invoices/${id}`, { status: 'paid', confirmedAt: now, confirmedBy: admin, paidUntil, rejectReason: null, updatedAt: now });
    await db.set(`billing/${inv.uid}`, { plan: 'team', paidSeats: Math.max(inv.seats, Number(bill.paidSeats) || 0), packs: inv.packs || {}, paidUntil, paidVia: id, computedAt: 0 }, { merge: true });
    await adminLog(db, admin, 'invoiceConfirm', `invoices/${id}`, `${inv.code} · ${inv.uah} грн · ${inv.seats} мест × ${inv.months} мес.`);
    return { status: 'paid', paidUntil };
  }
  if (data.decision === 'reject') {
    const reason = cleanText(data.reason, 300);
    if (reason.length < 3) throw err('invalid-argument', 'Укажите причину.');
    await db.update(`invoices/${id}`, { status: 'rejected', rejectReason: reason, updatedAt: now });
    await adminLog(db, admin, 'invoiceReject', `invoices/${id}`, reason);
    return { status: 'rejected' };
  }
  throw err('invalid-argument', 'decision: confirm или reject.');
}

export const BILLING_HANDLERS = {
  getBilling, setMemberRole, reservePromo, claimPromoPayment, promoThanks, getPromo, adminPromoDecision,
  quoteInvoice, createInvoice, listInvoices, claimInvoicePayment, adminInvoiceDecision,
};

/** Ежедневно: команды сверх лимита — пересчитать (уйти в «только чтение» после 7 дней или вернуться в норму) */
export async function billingCron(db, env, now = Date.now()) {
  const over = await db.queryEq('billing', 'over', true, 500).catch(() => []);
  let done = 0;
  for (const b of over) {
    try { await refreshBilling(db, env, b.id, now); done++; } catch (e) { console.error('[billingCron]', b.id, e && e.message); }
  }
  return done;
}
