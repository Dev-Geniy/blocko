// =====================================================================
// Продление тарифа «Команда» без эквайринга («виртуальная автооплата»).
// За 3 дня до конца оплаченного периода (и до 7 дней после) владелец команды видит на главной
// и на доске окно со счётом на продление: те же места, пакеты и срок, что в последней оплате,
// та же банка monobank с суммой и кодом. Деньги сами не списываются: платит человек по кнопке,
// «Я оплатил» уходит администратору, подтверждение — как у обычного счёта (adminInvoiceDecision).
// Тот же счёт видит Claude (get_plan), а напоминание приходит пушем, письмом и в Telegram (renewalCron).
// =====================================================================
import { ApiError } from './firestore.js';
import { PLANS, priceInvoice, promoCode, invoiceView, limitsFor, giftDiscount } from './billing.js';
import { vapidKey, sendPush, sendMail, escHtml } from './reminders.js';
import { tgReady, deliverTelegram } from './telegram.js';

const DAY = 864e5;
export const RENEW_BEFORE = 3 * DAY;
export const RENEW_AFTER = 7 * DAY;
export const TARIFF_JAR = 'https://send.monobank.ua/jar/5tg8raJMWa';
const SEND_HOUR = 9;
const err = (code, message) => new ApiError(code, message);

/** Пора ли продлевать: { kind: 'team' | 'trial', endsAt } или null */
export function renewalDue(bill, now = Date.now()) {
  const b = bill || {};
  const end = b.plan === 'team' ? Number(b.paidUntil) : b.plan === 'trial' ? Number(b.trialEndsAt) : 0;
  if (!(end > 0) || now < end - RENEW_BEFORE || now >= end + RENEW_AFTER) return null;
  return { kind: b.plan, endsAt: end };
}

/** Целых дней до конца по Киеву: 0 — сегодня, отрицательное — уже закончился */
export function daysUntil(endsAt, now = Date.now()) {
  const day = (t) => Date.parse(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t))}T00:00:00Z`);
  return Math.round((day(endsAt) - day(now)) / DAY);
}

/** Что продлеваем: места, срок и пакеты из последней оплаты; без неё — по текущей команде */
async function renewalParams(db, bill, due) {
  const b = bill || {};
  if (due.kind === 'team' && /^inv_/.test(String(b.paidVia || ''))) {
    const last = await db.get(`invoices/${b.paidVia}`).catch(() => null);
    if (last && Number(last.seats) > 0) return { seats: Number(last.seats), months: Number(last.months) || 1, ...(last.packs || {}) };
  }
  const used = Math.max(0, (Number(b.editorsUsed) || 0) - PLANS.freeEditors);
  const seats = Math.min(200, Math.max(1, due.kind === 'team' ? Number(b.paidSeats) || used : used));
  // Акция «весь 2027 год» продлевается годом: это выгоднее и привычно
  const months = due.kind === 'team' && String(b.paidVia || '').startsWith('promo') ? 12 : 1;
  return { seats, months, ...(due.kind === 'team' ? b.packs || {} : {}) };
}

/**
 * Предложение продлить для uid. create: true — выставить счёт, если его ещё нет (один на каждый конец периода).
 * Возвращает { due: false } или { due, kind, endsAt, daysLeft, expired, quote, invoice, jar }.
 */
export async function renewalOfferFor(db, uid, { create = false, email = null, name = null } = {}, now = Date.now()) {
  const bill = await db.get(`billing/${uid}`).catch(() => null);
  const due = renewalDue(bill, now);
  if (!due) return { due: false, plan: limitsFor(bill, now).plan, paidUntil: (bill && bill.paidUntil) || null };
  const p = await renewalParams(db, bill, due);
  const quote = priceInvoice({ seats: p.seats, months: p.months, plus10: p.plus10, plus100: p.plus100, video20: p.video20 });
  const gift = giftDiscount(bill, quote, now);
  if (gift) Object.assign(quote, { usd: gift.usd, uah: gift.uah, giftOffUsd: gift.giftOffUsd });
  const list = (await db.queryEq('invoices', 'uid', uid, 50).catch(() => [])).map((d) => ({ id: d.id, ...d.data }));
  let inv = list.filter((d) => d.renewalFor === due.endsAt && d.status !== 'rejected').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null;
  if (inv && inv.status === 'paid') return { due: false, paid: true, plan: 'team', paidUntil: inv.paidUntil || null };
  if (!inv && create) {
    const open = list.filter((d) => d.status === 'issued').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (open.length >= 3) inv = open[0]; // лимит неоплаченных счетов: показываем последний, а не плодим новые
    else {
      const id = `inv_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      const rec = {
        uid, email, name, code: promoCode(),
        seats: quote.seats, months: quote.months, addon: false, packs: quote.packs, annual: quote.annual, freeMonths: quote.freeMonths,
        discountPct: quote.discountPct, usd: quote.usd, uah: quote.uah, fullUsd: quote.fullUsd, rate: PLANS.uahRate,
        status: 'issued', createdAt: now, renewal: true, renewalFor: due.endsAt,
      };
      if (gift) rec.giftOffUsd = gift.giftOffUsd;
      await db.set(`invoices/${id}`, rec);
      inv = { id, ...rec };
    }
  }
  const daysLeft = daysUntil(due.endsAt, now);
  return {
    due: true, kind: due.kind, endsAt: due.endsAt, daysLeft, expired: now >= due.endsAt,
    quote: { seats: quote.seats, months: quote.months, packs: quote.packs, usd: quote.usd, uah: quote.uah, freeMonths: quote.freeMonths, discountPct: quote.discountPct },
    invoice: inv ? invoiceView(inv.id, inv) : null,
    jar: TARIFF_JAR,
  };
}

async function renewalOffer(ctx) {
  const { uid, db, data, token } = ctx;
  return renewalOfferFor(db, uid, { create: !!(data && data.create), email: (token && token.email) || null, name: (token && token.name) || null });
}
export const RENEWAL_HANDLERS = { renewalOffer };

// ---------- напоминания: за 3 дня и в последний день, в 9 утра по времени человека ----------
export function buildRenewalMessage({ endsAt, daysLeft, uah, tz }, site) {
  let date;
  try { date = new Intl.DateTimeFormat('ru-RU', { timeZone: tz || 'Europe/Kyiv', day: 'numeric', month: 'long' }).format(new Date(endsAt)); } catch (e) { date = new Date(endsAt).toISOString().slice(0, 10); }
  const url = 'index.html?renew=1';
  const when = daysLeft <= 0 ? 'сегодня' : daysLeft === 1 ? 'завтра' : `${date}`;
  const title = daysLeft <= 0 ? 'Тариф «Команда» заканчивается сегодня' : `Тариф «Команда» до ${date}`;
  const body = `Продлите за ${uah} ₴ в monobank: откройте Blocko, счёт уже готов. Сами деньги не спишутся.`;
  const html = `<div style="max-width:560px;margin:0 auto;padding:24px;font:14px/1.5 system-ui,sans-serif;color:#111">
    <p style="margin:0 0 4px;font-weight:700;font-size:18px">Blocko</p>
    <p style="margin:0 0 8px;font-weight:600">Оплаченный период «Команды» заканчивается ${escHtml(when)}.</p>
    <p style="margin:0;color:#374151">Чтобы команда работала без перерыва, продлите тариф: счёт на ${escHtml(String(uah))} ₴ с теми же местами и сроком уже готов, оплата в monobank в одно нажатие. Ничего не спишется само: у Blocko нет автосписаний. Если не продлить, проекты перейдут на бесплатный тариф, данные останутся.</p>
    <p style="margin:24px 0 0"><a href="${escHtml(`${site}/${url}`)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Продлить тариф</a></p>
  </div>`;
  const text = `Оплаченный период «Команды» в Blocko заканчивается ${when}.\n\nСчёт на ${uah} ₴ с теми же местами и сроком уже готов: ${site}/${url}\n\nНичего не спишется само.`;
  return { title, body, url, html, text };
}

function localHour(tz, now) {
  try { return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/Kyiv', hour: '2-digit', hour12: false }).format(now)) % 24; } catch (e) { return -1; }
}

export async function renewalCron(db, env, fetchImpl = (...a) => fetch(...a), now = new Date()) {
  const key = await vapidKey(env).catch(() => null);
  const mailOn = !!env.BREVO_API_KEY;
  if (!key && !mailOn && !tgReady(env)) return { due: 0, sent: 0 };
  const site = String(env.SITE_URL || 'https://blocko.cloud').replace(/\/+$/, '');
  const ms = now.getTime();
  const teams = await db.queryEq('billing', 'plan', 'team', 500).catch(() => []);
  let due = 0, sent = 0;
  for (const { id: uid, data: b } of teams) {
    const d = renewalDue(b, ms);
    if (!d || ms >= d.endsAt) continue;
    const daysLeft = daysUntil(d.endsAt, ms);
    const stage = daysLeft <= 0 ? 'last' : 'soon';
    const mark = `${d.endsAt}:${stage}`;
    if (b.renewNotice === mark) continue;
    const rec = (await db.get(`reminders/${uid}`).catch(() => null)) || {};
    if (localHour(rec.tz, now) !== SEND_HOUR) continue;
    due++;
    try {
      // Сначала отметка, чтобы при сбое посередине не прислать дважды
      await db.set(`billing/${uid}`, { renewNotice: mark }, { merge: true });
      const offer = await renewalOfferFor(db, uid, { create: true }, ms);
      if (!offer.due || (offer.invoice && offer.invoice.status === 'claimed')) continue;
      const m = buildRenewalMessage({ endsAt: d.endsAt, daysLeft, uah: offer.invoice ? offer.invoice.uah : offer.quote.uah, tz: rec.tz }, site);
      let got = false;
      const subs = Array.isArray(rec.subs) ? rec.subs : [];
      if (key && subs.length) {
        for (const s of subs) {
          const st = await sendPush(s, { title: m.title, body: m.body, url: m.url, tag: `blocko-renew-${mark}`, type: 'trial' }, env, fetchImpl, key).catch(() => 0);
          if (st >= 200 && st < 300) got = true;
        }
      }
      const user = await db.get(`users/${uid}`).catch(() => null);
      const to = (user && user.email) || rec.emailAddr || '';
      if (mailOn && to && await sendMail(env, fetchImpl, to, m.title, m.html, m.text).catch(() => false)) got = true;
      if (await deliverTelegram(db, env, fetchImpl, uid, rec, { ...m, button: 'Продлить тариф' }).catch(() => false)) got = true;
      if (got) sent++;
    } catch (e) { console.error('[renewalCron]', uid, e && e.message); }
  }
  return { due, sent };
}

// ---------- Claude: тариф и продление ----------
const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const SITE = 'https://blocko.cloud';
function payLink(inv) {
  const u = new URL(TARIFF_JAR);
  u.searchParams.set('a', String(inv.uah));
  u.searchParams.set('t', `${inv.code} Blocko`);
  return u.toString();
}
const iso = (t) => (Number(t) > 0 ? new Date(Number(t)).toISOString() : null);
function offerOut(o) {
  if (!o.due) return { renewal_due: false };
  return {
    renewal_due: true, kind: o.kind, ends: iso(o.endsAt), days_left: o.daysLeft, expired: o.expired,
    renew_with: { seats: o.quote.seats, months: o.quote.months, packs: o.quote.packs, uah: o.quote.uah, usd: o.quote.usd },
    invoice: o.invoice ? {
      id: o.invoice.id, code: o.invoice.code, uah: o.invoice.uah, usd: o.invoice.usd, status: o.invoice.status,
      pay_url: payLink(o.invoice), page: `${SITE}/billing.html#invoice=${o.invoice.id}`,
    } : null,
  };
}
export const PLAN_TOOLS = [
  {
    name: 'get_plan', title: 'Мой тариф Blocko', readOnly: true,
    description: 'Тариф пользователя как владельца команды: план (free, trial, team), до какого числа оплачен, места редакторов и хранилище, '
      + 'и пора ли продлевать (за 3 дня до конца и неделю после). Если счёт на продление уже есть — сумма, код и ссылка на оплату в monobank.',
    inputSchema: S({}),
    async run(ctx) {
      const b = (await ctx.db.get(`billing/${ctx.uid}`).catch(() => null)) || {};
      const lim = limitsFor(b);
      const o = await renewalOfferFor(ctx.db, ctx.uid, { create: false });
      return {
        plan: lim.plan, paid_until: iso(b.plan === 'team' ? b.paidUntil : null), trial_ends: iso(b.plan === 'trial' ? b.trialEndsAt : null),
        editors: { used: Number(b.editorsUsed) || 0, limit: lim.editorsLimit }, storage_mb: { used: Math.round((Number(b.storageUsed) || 0) / 1048576), limit: Math.round(lim.storageLimit / 1048576) },
        status: b.status || 'ok', ...offerOut(o), page: `${SITE}/billing.html`,
        note: 'Автосписаний нет: оплату человек делает сам по ссылке, потом нажимает «Я оплатил» на странице тарифа.',
      };
    },
  },
  {
    name: 'list_invoices', title: 'Счета за тариф', readOnly: true,
    description: 'Последние счета пользователя за тариф Blocko: сумма, места, срок, статус (new — ждёт оплаты, claimed — отмечен «Я оплатил», paid — оплачен, rejected — отклонён) и ссылка на счёт.',
    inputSchema: S({}),
    async run(ctx) {
      const rows = await ctx.db.queryEq('invoices', 'uid', ctx.uid, 50).catch(() => []);
      const list = rows.map((d) => invoiceView(d.id, d.data)).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 20);
      return {
        invoices: list.map((v) => ({
          id: v.id, status: v.status, uah: v.uah, usd: v.usd, seats: v.seats, months: v.months, code: v.code,
          created: iso(v.createdAt), paid_until: iso(v.paidUntil), renewal: v.renewalFor ? true : undefined,
          reject_reason: v.rejectReason || undefined, url: `${SITE}/billing.html#invoice=${encodeURIComponent(v.id)}`,
        })),
        page: `${SITE}/billing.html`,
      };
    },
  },
  {
    name: 'renew_plan', title: 'Счёт на продление тарифа', readOnly: false,
    description: 'Выставляет (или показывает уже выставленный) счёт на продление «Команды» с теми же местами, пакетами и сроком: сумма, код в комментарий, '
      + 'ссылка на оплату в monobank и страница счёта. Работает за 3 дня до конца периода и неделю после. Деньги не списываются: оплату делает пользователь.',
    inputSchema: S({}),
    async run(ctx) {
      const u = (await ctx.db.get(`users/${ctx.uid}`).catch(() => null)) || {};
      const o = await renewalOfferFor(ctx.db, ctx.uid, { create: true, email: u.email || null, name: u.name || null });
      if (!o.due) throw err('failed-precondition', o.paid ? 'Продление уже оплачено.' : 'Продлевать пока рано: счёт появляется за 3 дня до конца оплаченного периода. Сменить места или срок можно на странице тарифа.');
      return offerOut(o);
    },
  },
];
