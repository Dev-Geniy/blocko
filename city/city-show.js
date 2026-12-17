// =====================================================================
// Blocko Office — показ в переговорной и зале, запись планёрки.
//
// Показ: в переговорной или зале презентаций человек показывает свой экран или камеру.
// Картинка идёт через Cloudflare Realtime (как голос), все в комнате видят её на экране комнаты.
// Одновременно показывает один человек: кто начал позже, тот и на экране.
//
// Запись: кто угодно в комнате может включить запись — у всех вверху плашка «Идёт запись» и кто пишет.
// «Не согласен» — голос этого человека в запись не попадает (его по-прежнему слышно).
// Руководитель проекта может остановить запись у всех.
//
// Чистая часть (тесты): roomOfZone, current, recorders, recLabel, recordable.
// =====================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoShow = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const ROOMS = ['meeting', 'hall'];
  const ROOM_NAME = { meeting: 'Переговорная', hall: 'Зал презентаций' };
  const KINDS = { screen: 'экран', cam: 'камеру' };

  /** Комната для показа и записи по зоне героя (или null) */
  const roomOfZone = (zone) => (ROOMS.includes(zone) ? zone : null);

  /** Кто сейчас показывает в комнате: shows — Map/объект uid → { room, kind, sid, at }; последний начавший */
  function current(shows, room) {
    let best = null;
    const list = shows instanceof Map ? [...shows.entries()] : Object.entries(shows || {});
    for (const [uid, v] of list) {
      if (!v || v.room !== room || !v.kind || !v.sid) continue;
      if (!best || (v.at || 0) > (best.at || 0)) best = { uid, ...v };
    }
    return best;
  }

  /** Кто пишет в комнате: recs — uid → { room, at }; по времени начала */
  function recorders(recs, room) {
    const list = recs instanceof Map ? [...recs.entries()] : Object.entries(recs || {});
    return list.filter(([, v]) => v && v.room === room).sort((a, b) => (a[1].at || 0) - (b[1].at || 0)).map(([uid]) => uid);
  }

  /** Текст плашки: «Идёт запись: Аня» или «Идёт запись: пишут 3 человека» */
  function recLabel(names) {
    const n = (names || []).length;
    if (!n) return '';
    if (n === 1) return `Идёт запись: ${names[0]}`;
    return `Идёт запись: пишут ${n} ${plural(n, 'человек', 'человека', 'человек')}`;
  }
  function plural(n, one, few, many) {
    const m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  /** Чьи голоса попадают в запись: все слышимые, кроме тех, кто нажал «Не согласен» в этой комнате */
  function recordable(uids, noRec, room) {
    const no = new Set();
    const list = noRec instanceof Map ? [...noRec.entries()] : Object.entries(noRec || {});
    for (const [uid, v] of list) if (v && v.room === room) no.add(uid);
    return (uids || []).filter((u) => !no.has(u));
  }

  /** Имя файла записи: «Планёрка 2026-12-17 09-30.webm» */
  function fileName(title, at, ext = 'webm') {
    const d = new Date(at);
    const p = (v) => String(v).padStart(2, '0');
    const safe = String(title || 'Запись').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'Запись';
    return `${safe} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}.${ext}`;
  }

  // ---------- планёрка в один клик (этап 12): по очереди, у каждого своё время ----------
  const DURS = [60, 120, 180, 300]; // секунд на человека
  const NOTE_MAX = 400;
  const STALE = 3 * 3600 * 1000; // забытая планёрка через 3 часа больше не мешает начать новую
  /** Порядок выступлений: ведущий первым, дальше остальные как в списке, без повторов */
  function standupOrder(uids, host) {
    const out = [];
    for (const u of [host, ...(uids || [])]) if (u && !out.includes(u)) out.push(u);
    return out.slice(0, 30);
  }
  /** Идёт ли планёрка: не завершена и не забыта */
  const standupLive = (st, now) => !!(st && !st.ended && Array.isArray(st.order) && st.cur < st.order.length && now - (st.at || 0) < STALE);
  /** Чья очередь и сколько осталось: { uid, idx, n, left, over, next } (left в секундах, меньше нуля — перебор) */
  function standupTurn(st, now) {
    if (!standupLive(st, now)) return null;
    const left = Math.round((st.dur || 120) - (now - st.at) / 1000);
    return { uid: st.order[st.cur], idx: st.cur, n: st.order.length, left, over: left < 0, next: st.order[st.cur + 1] || null };
  }
  /** Следующий выступающий; после последнего — планёрка закончена */
  function standupNext(st, now) {
    const cur = st.cur + 1;
    return { ...st, cur, at: now, ended: cur >= st.order.length };
  }
  const mmss = (sec) => { const a = Math.abs(sec); return `${sec < 0 ? '+' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`; };
  /** Итоги человека: «сделал», «сегодня», «мешает» — обрезанные строки */
  function normNote(v) {
    const o = v && typeof v === 'object' ? v : {};
    const f = (x) => String(x || '').replace(/\r/g, '').trim().slice(0, NOTE_MAX);
    return { did: f(o.did), today: f(o.today), block: f(o.block) };
  }
  /** Строки «на сегодня» — будущие задачи: до 8 штук, без пустых и маркеров списка */
  function todayLines(text) {
    return String(text || '').split('\n').map((l) => l.replace(/^\s*([-*•·]|\d+[.)])\s*/, '').trim().slice(0, 120)).filter(Boolean).slice(0, 8);
  }
  /** Текст итога в чат проекта: по человеку на абзац; кто ничего не написал — «без итогов» */
  function standupSummary(st, nameOf, dayLabel) {
    const lines = [`📋 Итоги планёрки${dayLabel ? `, ${dayLabel}` : ''}`];
    const blocks = [];
    for (const uid of st.order || []) {
      const n = normNote((st.notes || {})[uid]);
      const who = nameOf(uid);
      if (!n.did && !n.today && !n.block) { lines.push(`• ${who}: без итогов`); continue; }
      const part = [];
      if (n.did) part.push(`сделано: ${n.did.replace(/\n+/g, '; ')}`);
      if (n.today) part.push(`сегодня: ${todayLines(n.today).join('; ')}`);
      if (n.block) { part.push(`мешает: ${n.block.replace(/\n+/g, '; ')}`); blocks.push(who); }
      lines.push(`• ${who} — ${part.join('. ')}`);
    }
    if (blocks.length) lines.push(`Нужна помощь: ${blocks.join(', ')}`);
    return lines.join('\n');
  }

  return {
    ROOMS, ROOM_NAME, KINDS, roomOfZone, current, recorders, recLabel, plural, recordable, fileName,
    DURS, NOTE_MAX, STALE, standupOrder, standupLive, standupTurn, standupNext, mmss, normNote, todayLines, standupSummary,
  };
});
