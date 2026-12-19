// =====================================================================
// Новогодний подарок: подарки во дворе офиса открывают окно с поздравлением и рулеткой призов.
// Один приз на аккаунт за сезон (gifts/{uid}_{год}), выбирает сервер в транзакции, повторное открытие
// показывает уже выигранный приз. Призы и их действие:
//   storage270 — +270 МБ на весь год (limitsFor: giftStorageUntil)
//   video20    — +20 ч видео в месяц на 3 месяца (+5 ч в неделю на бесплатном; videoAllowance: giftVideoUntil)
//   seat1      — +1 место бесплатно на 3 месяца (limitsFor: giftSeatUntil)
//   off27usd   — скидка $27 на счёт за тариф до конца марта (giftDiscount; не складывается с новогодней акцией)
//   off27pct   — скидка 27% на счёт, не больше $50, до конца марта
//   trial30    — +30 дней пробного (только тем, кто сейчас на пробном)
//   santa      — шапка Деда Мороза для героя в офисе (редкая)
// Предпросмотр (preview: true) крутит рулетку и ничего не пишет.
// =====================================================================
import { ApiError } from './firestore.js';
import { PLANS, limitsFor } from './billing.js';

const err = (code, message) => new ApiError(code, message);
const DAY = 864e5;
export const _clock = { now: () => Date.now() }; // тесты подставляют время сезона

export const PRIZES = {
  storage270: { weight: 35 },
  video20: { weight: 20 },
  seat1: { weight: 15 },
  off27usd: { weight: 15 },
  off27pct: { weight: 10 },
  santa: { weight: 5 },
  trial30: { weight: 15, trialOnly: true },
};

/** Части даты по Киеву */
function kyiv(now) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  const g = (t) => Number((f.find((x) => x.type === t) || {}).value);
  return { y: g('year'), m: g('month'), d: g('day') };
}
/** Сезон подарков — как новогодний двор: с 20 декабря по 15 января (по Киеву). Возвращает год, который встречаем, или 0 */
export function giftSeason(now = Date.now()) {
  const { y, m, d } = kyiv(now);
  if (m === 12 && d >= 20) return y + 1;
  if (m === 1 && d <= 15) return y;
  return 0;
}
const kyivMidnight = (y, m, d) => Date.parse(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00:00+02:00`);

/** Какие призы доступны этому человеку (пробный +30 дней — только на пробном) */
export function prizePool(bill, now = Date.now()) {
  const trial = limitsFor(bill, now).plan === 'trial';
  return Object.entries(PRIZES).filter(([, p]) => !p.trialOnly || trial).map(([id, p]) => ({ id, weight: p.weight }));
}
/** Выбор по весам; rnd — от 0 до 1 */
export function pickPrize(pool, rnd = Math.random()) {
  const total = pool.reduce((s, p) => s + p.weight, 0);
  let x = rnd * total;
  for (const p of pool) { x -= p.weight; if (x < 0) return p.id; }
  return pool[pool.length - 1].id;
}
function cryptoRnd() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 4294967296;
}

/** Что даёт приз: правка billing/{uid} и срок действия */
export function prizeEffect(prize, bill, year, now = Date.now()) {
  const b = bill || {};
  const in3m = now + 91 * DAY;
  const yearEnd = kyivMidnight(year + 1, 1, 1);
  const offUntil = kyivMidnight(year, 4, 1); // до конца марта
  switch (prize) {
    case 'storage270': return { patch: { giftStorageUntil: Math.max(Number(b.giftStorageUntil) || 0, yearEnd) }, until: yearEnd };
    case 'video20': return { patch: { giftVideoUntil: Math.max(Number(b.giftVideoUntil) || 0, in3m) }, until: in3m };
    case 'seat1': return { patch: { giftSeatUntil: Math.max(Number(b.giftSeatUntil) || 0, in3m) }, until: in3m };
    case 'off27usd': return { patch: { giftOff: { kind: 'usd', until: offUntil, used: false } }, until: offUntil };
    case 'off27pct': return { patch: { giftOff: { kind: 'pct', until: offUntil, used: false } }, until: offUntil };
    case 'trial30': {
      const until = Math.max(Number(b.trialEndsAt) || now, now) + 30 * DAY;
      return { patch: { trialEndsAt: until }, until };
    }
    case 'santa': return { patch: { giftSanta: true }, until: null };
    default: throw err('internal', 'Неизвестный приз.');
  }
}

async function promoInfo(db) {
  const c = (await db.get('public/promo').catch(() => null)) || {};
  const reserved = Math.max(0, Number(c.reserved) || 0);
  return { reserved, limit: PLANS.promo.limit, left: Math.max(0, PLANS.promo.limit - reserved), endsAt: PLANS.promo.endsAt, seatUsd: PLANS.promo.seatYearUsd, fromSeats: PLANS.promo.seats, oldSeatUsd: PLANS.annualSeatUsd };
}
const view = (g) => (g ? { prize: g.prize, at: g.at, until: g.until || null } : null);
function realPerson(ctx) {
  const t = ctx.token || {};
  const provider = t.firebase && t.firebase.sign_in_provider;
  return !!ctx.uid && provider !== 'anonymous' && !!t.email;
}

/** giftStatus {} → сезон, мой приз (если уже открыт), может ли открыть, данные акции */
async function giftStatus(ctx) {
  const { db, uid } = ctx;
  const now = _clock.now();
  const year = giftSeason(now);
  const [g, promo, bill] = await Promise.all([year && uid ? db.get(`gifts/${uid}_${year}`).catch(() => null) : null, promoInfo(db), uid ? db.get(`billing/${uid}`).catch(() => null) : null]);
  return { season: !!year, year: year || null, gift: view(g), canOpen: !!year && realPerson(ctx) && !g, pool: prizePool(bill, now).map((p) => p.id), promo };
}

/** giftOpen { preview? } → { prize, until, already, preview } */
async function giftOpen(ctx) {
  const { db, uid, data } = ctx;
  const now = _clock.now();
  if (data && data.preview === true) {
    const bill = uid ? await db.get(`billing/${uid}`).catch(() => null) : null;
    return { prize: pickPrize(prizePool(bill, now), cryptoRnd()), until: null, preview: true, promo: await promoInfo(db) };
  }
  const year = giftSeason(now);
  if (!year) throw err('failed-precondition', 'Новогодние подарки открываются с 20 декабря по 15 января.');
  if (!realPerson(ctx)) throw err('permission-denied', 'Подарок получают те, кто вошёл в аккаунт Blocko.');
  const path = `gifts/${uid}_${year}`;
  const res = await db.runTransaction(async (tx) => {
    const was = await tx.get(path);
    if (was) return { ...view(was), already: true };
    const bill = await tx.get(`billing/${uid}`);
    const prize = pickPrize(prizePool(bill, now), cryptoRnd());
    const eff = prizeEffect(prize, bill, year, now);
    tx.set(path, { uid, prize, at: now, until: eff.until, year, email: (ctx.token && ctx.token.email) || null });
    tx.set(`billing/${uid}`, { ...eff.patch, computedAt: 0 }, { merge: true });
    return { prize, at: now, until: eff.until, already: false };
  });
  return { ...res, preview: false, promo: await promoInfo(db) };
}

export const GIFT_HANDLERS = { giftStatus, giftOpen };
