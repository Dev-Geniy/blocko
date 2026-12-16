// Начало дня и отчёт за день (этап 2 плана офиса).
// Сотрудник сам нажимает «Начать день» и «Закончить день» на сайте, запись лежит в
// boards/{boardId}/days/{uid}_{YYYY-MM-DD} (правила базы: пишет только он, читает он и руководитель).
// Сервер нужен для одного: отправить отчёт руководителю проекта в Telegram, если руководитель включил
// это в проекте (поле доски dayReportsTg). Один отчёт уходит один раз (отметка tgAt в записи дня).
import { ApiError } from './firestore.js';
import { deliverTelegram } from './telegram.js';
import { readDnd } from './dnd.js';

const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (v, n) => String(v || '').replace(/\r/g, '').trim().slice(0, n);

function hm(ms, tz) {
  try {
    return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz || 'Europe/Kyiv' }).format(new Date(ms));
  } catch (e) {
    return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Europe/Kyiv' }).format(new Date(ms));
  }
}

/** «8 ч 45 мин», «40 мин» */
export function durationText(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} мин`;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

/** Сообщение руководителю: кто, когда работал, что сделал, что дальше, что мешает */
export function buildDayReport({ name, boardTitle, boardId, day, tz }) {
  const [, mo, d] = String(day.date).split('-');
  const start = Number(day.startAt) || 0, end = Number(day.endAt) || 0;
  const r = day.report || {};
  const parts = [];
  if (start && end > start) {
    // Обед и перерывы (учёт времени): внутри дня, открытый — до конца дня, наложения не дважды
    const brk = (Array.isArray(day.breaks) ? day.breaks : [])
      .map((b) => [Math.max(start, Number(b && b.from) || 0), Math.min(end, Number(b && b.to) > 0 ? Number(b.to) : end)])
      .filter(([f, t]) => t > f).sort((a, b) => a[0] - b[0]);
    let off = 0, cur = 0;
    for (const [f, t] of brk) { const from = Math.max(f, cur); if (t > from) off += t - from; cur = Math.max(cur, t); }
    const work = durationText(end - start - off);
    parts.push(`День: ${hm(start, tz)}–${hm(end, tz)} (${off ? `${work} работы, перерывы ${durationText(off)}` : work})`);
  }
  const done = clean(r.done, 3000), next = clean(r.next, 1500), blockers = clean(r.blockers, 1500);
  if (!done && !next && !blockers) parts.push('Закончил(а) день без отчёта.');
  if (done) parts.push(`Сделано:\n${done}`);
  if (next) parts.push(`Дальше:\n${next}`);
  if (blockers) parts.push(`Мешает:\n${blockers}`);
  return {
    title: `${clean(name, 80) || 'Сотрудник'}: отчёт за ${d}.${mo} · ${clean(boardTitle, 80) || 'Проект'}`,
    body: parts.join('\n\n'),
    url: `index.html?dayReports=${encodeURIComponent(boardId)}`,
    button: 'Все отчёты',
  };
}

/** dayReportSend { boardId, date } → { sent } | { sent:false, off|self|notEnded|already|noTelegram } */
async function dayReportSend(ctx) {
  const { uid, db, data, env } = ctx;
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  const boardId = typeof data.boardId === 'string' && ID_RE.test(data.boardId) ? data.boardId : null;
  const date = typeof data.date === 'string' && DATE_RE.test(data.date) ? data.date : null;
  if (!boardId || !date) throw err('invalid-argument', 'Некорректный проект или дата.');
  const board = await db.get(`boards/${boardId}`);
  if (!board) throw err('not-found', 'Проект не найден.');
  if (board.owner !== uid && !(board.members || []).includes(uid)) throw err('permission-denied', 'Отчёт доступен только участникам проекта.');
  if (board.owner === uid) return { sent: false, self: true };
  if (board.dayReportsTg !== true) return { sent: false, off: true };

  const path = `boards/${boardId}/days/${uid}_${date}`;
  const day = await db.get(path);
  if (!day || !(Number(day.endAt) > 0)) return { sent: false, notEnded: true };
  if (Number(day.tgAt) > 0) return { sent: false, already: true };

  const rec = await db.get(`reminders/${board.owner}`).catch(() => null);
  if (!rec || !rec.tg || !rec.tg.chatId) return { sent: false, noTelegram: true };
  const users = board.users || {};
  const m = buildDayReport({
    name: (users[uid] && users[uid].name) || (ctx.token && ctx.token.name) || 'Сотрудник',
    boardTitle: board.title, boardId, day, tz: rec.tz,
  });
  if (await readDnd(db, board.owner)) m.quiet = true;
  const ok = await deliverTelegram(db, env, fetchImpl, board.owner, rec, m);
  if (ok) await db.set(path, { tgAt: Date.now() }, { merge: true });
  return { sent: ok };
}

export const WORKDAY_HANDLERS = { dayReportSend };
