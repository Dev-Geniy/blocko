// Запланированные созвоны команды (этап 11). Чистая логика: и сайт (офис), и сервер (worker/src/meets.js).
//
// boards/{boardId}/meets/{id}: { title, at, dur, repeat, invite, tz, room, by, createdAt }
//   at — начало первого созвона (мс), dur — минут, repeat — '' | daily | weekdays | weekly,
//   invite — кого позвать (uid), пусто — всю команду; tz — часовой пояс автора (повторы идут по его часам);
//   room — meeting (переговорная) или hall (зал презентаций).
// Уведомления: сразу при создании, за 10 минут и в начале.

export const REPEATS = ['', 'daily', 'weekdays', 'weekly'];
export const ROOMS = ['meeting', 'hall'];
export const SOON_MS = 10 * 60 * 1000;
const DAY = 864e5;
const MAX_INVITE = 100;

const fmtCache = new Map();
function fmt(tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' }));
  }
  return fmtCache.get(tz);
}
export function validTz(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { fmt(tz); return true; } catch (e) { return false; }
}
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** Дата и время в часовом поясе: {y, m (1–12), d, h, mi, wd (0 — воскресенье)} */
export function localParts(ms, tz) {
  const o = {};
  for (const p of fmt(tz).formatToParts(new Date(ms))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, wd: WD[o.weekday] };
}
function offsetAt(ms, tz) {
  const p = localParts(ms, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(ms / 60000) * 60000;
}
/** Мс для местных даты и времени в часовом поясе (с переходом на летнее время) */
export function zonedMs(y, m, d, h, mi, tz) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let ms = guess - offsetAt(guess, tz);
  ms = guess - offsetAt(ms, tz);
  return ms;
}

/** Созвон из документа или ввода: только знакомые поля и разумные значения. null — не годится */
export function normMeet(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const title = String(o.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const at = Number(o.at);
  if (!title || !Number.isFinite(at) || at <= 0) return null;
  const dur = Math.max(5, Math.min(480, Math.round(Number(o.dur) || 30)));
  const repeat = REPEATS.includes(o.repeat) ? o.repeat : '';
  const invite = Array.isArray(o.invite) ? [...new Set(o.invite.filter((v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v)))].slice(0, MAX_INVITE) : [];
  const tz = validTz(o.tz) ? o.tz : 'Europe/Kyiv';
  const room = ROOMS.includes(o.room) ? o.room : 'meeting';
  return { title, at: Math.round(at / 60000) * 60000, dur, repeat, invite, tz, room };
}

/** Начала созвона в промежутке [from, to), не больше max штук */
export function occurrences(meet, from, to, max = 60) {
  const m = normMeet(meet);
  if (!m) return [];
  if (!m.repeat) return m.at >= from && m.at < to ? [m.at] : [];
  const out = [];
  const first = localParts(m.at, m.tz);
  // первый день: не раньше начала серии и за сутки до from (на случай идущего созвона)
  let day = Math.max(0, Math.floor((Math.max(from, m.at) - m.at) / DAY) - 1);
  for (let guard = 0; out.length < max && guard < 800; guard++, day++) {
    const base = new Date(Date.UTC(first.y, first.m - 1, first.d + day));
    const wd = base.getUTCDay();
    if (m.repeat === 'weekdays' && (wd === 0 || wd === 6)) continue;
    if (m.repeat === 'weekly' && day % 7 !== 0) continue;
    const ms = zonedMs(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), first.h, first.mi, m.tz);
    if (ms < m.at) continue;
    if (ms >= to) break;
    if (ms >= from) out.push(ms);
  }
  return out;
}

/** Ближайший созвон, который ещё не закончился: начало (мс) или 0 */
export function nextStart(meet, now) {
  const m = normMeet(meet);
  if (!m) return 0;
  const list = occurrences(m, now - m.dur * 60000 + 1, Math.max(now, m.at) + 400 * DAY, 1);
  return list[0] || 0;
}

/** Идёт сейчас или скоро (за 10 минут до начала): можно присоединяться */
export function joinable(meet, now) {
  const s = nextStart(meet, now);
  const m = normMeet(meet);
  return !!s && now >= s - SOON_MS && now < s + m.dur * 60000;
}

/**
 * Что пора разослать: «скоро» (за 10 минут) и «начался». sent — {ключ: мс} уже отправленного.
 * Пропущенное больше чем на 15 минут не шлём. next — когда снова проверить (мс) или 0.
 */
export function meetTick(meets, sent, now, lookback = 15 * 60 * 1000) {
  const fire = [];
  let next = 0;
  for (const [id, raw] of Object.entries(meets || {})) {
    const m = normMeet(raw);
    if (!m) continue;
    for (const s of occurrences(m, now - lookback, now + 8 * DAY, 20)) {
      for (const [kind, t] of [['soon', s - SOON_MS], ['start', s]]) {
        const key = `${id}:${s}:${kind}`;
        if (t <= now) { if (t > now - lookback && !(sent && sent[key])) fire.push({ id, start: s, kind, key, meet: m }); } else if (!next || t < next) next = t;
      }
    }
  }
  fire.sort((a, b) => a.start - b.start);
  return { fire, next };
}

/** Кого позвали: список или вся команда (без автора) */
export function inviteesOf(meet, board, author) {
  const team = [...new Set([board && board.owner, ...((board && board.members) || [])].filter(Boolean))];
  const list = meet.invite && meet.invite.length ? meet.invite.filter((u) => team.includes(u)) : team;
  return list.filter((u) => u !== author);
}

const RU_DAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const RU_MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const pad = (n) => String(n).padStart(2, '0');
/** «пт, 18 дек, 15:00» по часам tz */
export function whenText(ms, tz) {
  const p = localParts(ms, validTz(tz) ? tz : 'Europe/Kyiv');
  return `${RU_DAYS[p.wd]}, ${p.d} ${RU_MON[p.m - 1]}, ${pad(p.h)}:${pad(p.mi)}`;
}
export const REPEAT_TEXT = { '': 'один раз', daily: 'каждый день', weekdays: 'по будням', weekly: 'каждую неделю' };
