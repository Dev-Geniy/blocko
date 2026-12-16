// Учёт рабочего времени (этап 3 плана офиса).
//
// Время считается само: от «Начать день» до «Закончить день» (workday.js), минус «Обед» и «Перерыв»
// (статусы из status.js записываются в день как breaks). Забыли закончить день — конец ставится по
// последней активности (lastSeenAt), день помечается «закрыт сам». Забытый день можно исправить,
// правка остаётся в истории (edits) с пометкой «исправлено».
//
// Окно «Рабочее время»: день (полоска с перерывами), неделя (столбики и норма), месяц (календарь).
// Руководитель проекта выбирает любого сотрудника и видит таблицу команды за неделю или месяц
// с выгрузкой для Excel. Сотрудник видит только своё время.
//
// Один файл на сайте (window.BlockoWorktime) и в тестах Node (tests/worktime.test.js).
// На сайте подключается после workday.js.
(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const W = isNode ? require('./workday.js') : root && root.BlockoWorkday;
  const api = factory(W);
  if (isNode) module.exports = api;
  if (root) {
    root.BlockoWorktime = api;
    if (typeof api.boot === 'function') api.boot(root);
  }
})(typeof window !== 'undefined' ? window : null, function (W) {
  'use strict';

  const H = 3600000;
  const MAX_BREAKS = 30;
  const MAX_EDITS = 20;
  const { dayKey, dayStart, shiftKey, docId, durationText, hm } = W;

  // ---------- расчёты ----------
  /** Конец дня: закончен — endAt; идёт сегодня — сейчас; забыт в прошлый день — последняя активность */
  function dayEnd(day, now = Date.now()) {
    if (!day || !(Number(day.startAt) > 0)) return 0;
    if (Number(day.endAt) > 0) return Number(day.endAt);
    if (day.date && day.date < dayKey(new Date(now))) return Math.max(Number(day.startAt), Number(day.lastSeenAt) || 0);
    return now;
  }
  /** Перерывы внутри дня, обрезанные по его краям; открытый перерыв — до конца дня */
  function breaksIn(day, end) {
    const s = Number(day.startAt) || 0;
    const out = [];
    for (const b of Array.isArray(day.breaks) ? day.breaks : []) {
      const from = Math.max(s, Number(b.from) || 0);
      const to = Math.min(end, Number(b.to) > 0 ? Number(b.to) : end);
      if (to > from) out.push({ kind: b.kind === 'lunch' ? 'lunch' : 'break', from, to });
    }
    return out.sort((a, b) => a.from - b.from);
  }
  /** Рабочие часы дня, мс: от начала до конца минус обед и перерывы (наложения не считаются дважды) */
  function workMs(day, now = Date.now()) {
    if (!day || !(Number(day.startAt) > 0)) return 0;
    const end = dayEnd(day, now);
    let off = 0, cur = 0;
    for (const b of breaksIn(day, end)) {
      const from = Math.max(b.from, cur);
      if (b.to > from) off += b.to - from;
      cur = Math.max(cur, b.to);
    }
    return Math.max(0, end - Number(day.startAt) - off);
  }
  /** Полоска дня: отрезки работы, обеда и перерывов по порядку */
  function timeline(day, now = Date.now()) {
    if (!day || !(Number(day.startAt) > 0)) return [];
    const end = dayEnd(day, now);
    const out = [];
    let cur = Number(day.startAt);
    for (const b of breaksIn(day, end)) {
      if (b.from > cur) out.push({ kind: 'work', from: cur, to: b.from });
      const from = Math.max(b.from, cur);
      if (b.to > from) { out.push({ kind: b.kind, from, to: b.to }); cur = b.to; }
    }
    if (end > cur) out.push({ kind: 'work', from: cur, to: end });
    return out;
  }

  /** Неделя с понедельника */
  function weekKeys(key) {
    const wd = (new Date(dayStart(key)).getDay() + 6) % 7;
    const mon = shiftKey(key, -wd);
    return Array.from({ length: 7 }, (_, i) => shiftKey(mon, i));
  }
  /** Все дни месяца */
  function monthKeys(key) {
    const [y, m] = key.split('-').map(Number);
    const n = new Date(y, m, 0).getDate();
    return Array.from({ length: n }, (_, i) => `${y}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
  }
  /** Итоги за период: по дням, всего, рабочих дней, в среднем за рабочий день */
  function sumDays(keys, days, now = Date.now()) {
    const list = keys.map((key) => { const day = (days || {})[key] || null; return { key, day, ms: workMs(day, now) }; });
    const total = list.reduce((a, x) => a + x.ms, 0);
    const worked = list.filter((x) => x.ms > 0).length;
    return { list, total, worked, avg: worked ? Math.round(total / worked) : 0 };
  }
  /** Норма часов в неделю для проекта (по умолчанию 40) */
  function normHours(board) {
    const n = Number(board && board.weekNorm);
    return n >= 1 && n <= 80 ? n : 40;
  }

  /** Забытый день: не закончен, а дата уже прошла */
  const isForgotten = (day, now = Date.now()) => !!day && Number(day.startAt) > 0 && !(Number(day.endAt) > 0) && day.date < dayKey(new Date(now));
  /** Закрыть забытый день по последней активности */
  function autoClose(day) {
    const end = Math.max(Number(day.startAt) || 0, Number(day.lastSeenAt) || 0);
    const breaks = (Array.isArray(day.breaks) ? day.breaks : []).map((b) => (Number(b.to) > 0 ? b : { ...b, to: Math.max(Number(b.from) || 0, end) }));
    return { endAt: end, autoClosed: true, breaks };
  }

  /** Начать обед или перерыв (идущий перерыв другого вида закрывается). null — ничего менять не надо */
  function openBreak(day, kind, at) {
    if (!day || !(Number(day.startAt) > 0) || Number(day.endAt) > 0) return null;
    const k = kind === 'lunch' ? 'lunch' : 'break';
    const list = (Array.isArray(day.breaks) ? day.breaks : []).map((b) => ({ ...b }));
    const open = list.find((b) => !(Number(b.to) > 0));
    if (open && open.kind === k) return null;
    if (open) open.to = at;
    list.push({ kind: k, from: at, to: 0 });
    return list.slice(-MAX_BREAKS);
  }
  /** Закончить идущий перерыв. null — перерыва нет */
  function closeBreak(day, at) {
    const list = (Array.isArray(day && day.breaks) ? day.breaks : []).map((b) => ({ ...b }));
    const open = list.find((b) => !(Number(b.to) > 0));
    if (!open) return null;
    open.to = Math.max(Number(open.from) || 0, at);
    return list;
  }

  /** «18:30» в дне key → мс, или null */
  function timeOn(key, text) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(text || '').trim());
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
    return dayStart(key) + Number(m[1]) * H + Number(m[2]) * 60000;
  }

  /** Исправить начало и конец дня. Возвращает поля для записи или null, если время неверное */
  function fixDay(day, { startAt, endAt }, by, at = Date.now()) {
    const s = Number(startAt), e = Number(endAt);
    const from = dayStart(day.date), to = dayStart(shiftKey(day.date, 1));
    if (!(s >= from && s < to) || !(e > s) || e > to + 6 * H || e > at) return null;
    const edit = {
      at, by: String((by && by.id) || ''),
      ...(by && by.name ? { name: String(by.name).slice(0, 80) } : {}),
      fromStart: Number(day.startAt) || 0, fromEnd: Number(day.endAt) || 0, toStart: s, toEnd: e,
    };
    const breaks = (Array.isArray(day.breaks) ? day.breaks : []).map((b) => (Number(b.to) > 0 ? b : { ...b, to: Math.max(Number(b.from) || 0, Math.min(e, at)) }));
    return { startAt: s, endAt: e, fixed: true, breaks, edits: [...(Array.isArray(day.edits) ? day.edits : []), edit].slice(-MAX_EDITS) };
  }

  /** Таблица команды: по человеку часы за каждый день периода и итог */
  function teamTable(board, docs, keys, now = Date.now()) {
    const b = board || {};
    const team = [...new Set([b.owner, ...(b.members || [])].filter((x) => typeof x === 'string' && x))];
    const byUser = new Map();
    for (const d of docs || []) {
      if (!d || !team.includes(d.uid)) continue;
      if (!byUser.has(d.uid)) byUser.set(d.uid, {});
      byUser.get(d.uid)[d.date] = d;
    }
    return team.map((uid) => {
      const s = sumDays(keys, byUser.get(uid) || {}, now);
      const u = b.users && b.users[uid];
      return { uid, name: (u && u.name) || 'Участник', list: s.list.map((x) => x.ms), total: s.total, worked: s.worked, avg: s.avg };
    }).sort((x, y) => String(x.name).localeCompare(String(y.name), 'ru'));
  }
  /** Часы числом для таблицы: «7,5», «8,33» */
  const hoursNum = (ms) => String(Math.round((ms / H) * 100) / 100).replace('.', ',');
  /** CSV для Excel: точка с запятой, BOM, кавычки по необходимости */
  function toCsv(rows) {
    const cell = (v) => { const s = String(v == null ? '' : v); return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
  }

  const api = {
    dayEnd, breaksIn, workMs, timeline, weekKeys, monthKeys, sumDays, normHours,
    isForgotten, autoClose, openBreak, closeBreak, timeOn, fixDay, teamTable, hoursNum, toCsv,
  };
  if (typeof document === 'undefined') return api;

  // =================== дальше — только в браузере ===================
  let G = null;
  const fs = () => G.firebase.firestore();
  const esc = (s) => (G.BlockoSec ? G.BlockoSec.esc(s) : String(s == null ? '' : s).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`));
  const toast = (t) => (G.BlockoStatus ? G.BlockoStatus.toast(t) : G.alert(t));
  const daysCol = (boardId) => fs().collection('boards').doc(boardId).collection('days');
  const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const SEG = { work: 'bg-emerald-500', lunch: 'bg-amber-400', break: 'bg-sky-400' };
  const SEG_TEXT = { work: 'Работа', lunch: 'Обед', break: 'Перерыв' };
  const MIN_SHOW = 18000; // меньше 0,01 ч в таблицах не показываем
  const ddmm = (key) => `${key.slice(8, 10)}.${key.slice(5, 7)}`;
  const tab = (on) => `h-9 px-4 rounded-full text-sm font-medium ${on ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800'}`;
  const NAV = 'w-10 h-10 rounded-xl bg-gray-100 dark:bg-gray-800 disabled:opacity-40';

  async function getDays(boardId, uid, keys) {
    const docs = await Promise.all(keys.map((k) => daysCol(boardId).doc(docId(uid, k)).get().then((s) => (s.exists ? s.data() : null)).catch(() => null)));
    const out = {};
    keys.forEach((k, i) => { if (docs[i]) out[k] = docs[i]; });
    return out;
  }

  /** Окно «Рабочее время». opts: { uid, view: 'day'|'week'|'month'|'team' } */
  async function open(boardId, opts = {}) {
    const me = W.myId && W.myId();
    if (!me) { toast('Войдите в Blocko, чтобы посмотреть рабочее время.'); return; }
    let board;
    try { const s = await fs().collection('boards').doc(boardId).get(); board = s.exists ? s.data() : null; } catch (e) { board = null; }
    if (!board) { toast('Проект не найден или нет доступа.'); return; }
    const lead = board.owner === me;
    const team = [...new Set([board.owner, ...(board.members || [])].filter(Boolean))];
    const nameOf = (u) => (board.users && board.users[u] && board.users[u].name) || 'Участник';
    const st = { uid: lead && opts.uid && team.includes(opts.uid) ? opts.uid : me, view: opts.view || 'week', key: dayKey(), teamSpan: 'week', fixing: false };
    if (st.view === 'team' && !lead) st.view = 'week';
    const m = W.modal('wtTime', `Рабочее время: ${board.title || 'проект'}`, '', { wide: true });

    const head = () => {
      const views = [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']].concat(lead ? [['team', 'Команда']] : []);
      return `<div class="flex items-center gap-2 flex-wrap mb-3">
        ${lead && st.view !== 'team' ? `<select data-who class="h-9 px-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-sm max-w-[12rem]">${team.map((u) => `<option value="${esc(u)}" ${u === st.uid ? 'selected' : ''}>${esc(u === me ? `${nameOf(u)} (я)` : nameOf(u))}</option>`).join('')}</select>` : ''}
        <span class="flex gap-1.5 flex-wrap" role="tablist">${views.map(([k, t]) => `<button type="button" role="tab" aria-selected="${st.view === k}" data-view="${k}" class="${tab(st.view === k)}">${t}</button>`).join('')}</span>
      </div><div data-pane><p class="text-sm text-gray-500">Загружаю…</p></div>`;
    };
    const nav = (label, canNext) => `<div class="flex items-center justify-between gap-2 mb-3">
      <button type="button" data-shift="-1" class="${NAV}" aria-label="Назад">‹</button>
      <span class="text-sm font-semibold text-center">${esc(label)}</span>
      <button type="button" data-shift="1" class="${NAV}" aria-label="Вперёд" ${canNext ? '' : 'disabled'}>›</button>
    </div>`;
    const marks = (d) => [d && d.autoClosed && !d.fixed ? '<span class="text-xs rounded-full px-2 py-0.5 bg-amber-500/15 text-amber-700 dark:text-amber-400">закрыт сам</span>' : '',
      d && d.fixed ? '<span class="text-xs rounded-full px-2 py-0.5 bg-violet-500/15 text-violet-700 dark:text-violet-400">исправлено</span>' : ''].join(' ');

    async function paneDay() {
      const now = Date.now();
      const today = dayKey();
      const days = await getDays(boardId, st.uid, [st.key]);
      const d = days[st.key] || null;
      let body;
      if (!d) body = '<p class="text-sm text-gray-500 dark:text-gray-400">В этот день рабочий день не отмечали.</p>';
      else {
        const end = dayEnd(d, now);
        const span = Math.max(1, end - Number(d.startAt));
        const segs = timeline(d, now);
        const brk = breaksIn(d, end);
        const lunch = brk.filter((b) => b.kind === 'lunch').reduce((a, b) => a + b.to - b.from, 0);
        const rest = brk.filter((b) => b.kind !== 'lunch').reduce((a, b) => a + b.to - b.from, 0);
        const going = !(Number(d.endAt) > 0) && d.date === today;
        const own = st.uid === me;
        body = `
          <div class="flex items-end justify-between gap-3 flex-wrap">
            <div><div class="text-3xl font-bold tabular-nums">${esc(durationText(workMs(d, now)))}</div>
            <div class="text-sm text-gray-500 dark:text-gray-400">${esc(`${hm(d.startAt)}–${going ? 'идёт' : hm(end)}`)}${lunch ? ` · обед ${esc(durationText(lunch))}` : ''}${rest ? ` · перерывы ${esc(durationText(rest))}` : ''}</div></div>
            <div class="flex gap-1 flex-wrap">${marks(d)}</div>
          </div>
          <div class="mt-3 h-4 w-full rounded-full overflow-hidden flex bg-gray-100 dark:bg-gray-800" role="img" aria-label="Полоска дня">
            ${segs.map((s) => `<span class="${SEG[s.kind]} h-full" style="width:${((s.to - s.from) / span) * 100}%" title="${esc(`${SEG_TEXT[s.kind]} ${hm(s.from)}–${hm(s.to)}`)}"></span>`).join('')}
          </div>
          <div class="mt-1.5 flex gap-3 text-xs text-gray-500 dark:text-gray-400"><span>🟩 работа</span><span>🟨 обед</span><span>🟦 перерыв</span></div>
          ${Number(d.endAt) > 0 || isForgotten(d, now) ? `<div class="mt-3">${W.reportHtml(d)}</div>` : ''}
          ${Array.isArray(d.edits) && d.edits.length ? `<div class="mt-3 rounded-xl bg-gray-50 dark:bg-white/[0.04] p-3 text-xs text-gray-600 dark:text-gray-300"><p class="font-semibold mb-1">Правки</p>${d.edits.slice().reverse().map((e) => `<p>${esc(`${new Date(e.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${e.name || nameOf(e.by)}: ${hm(e.fromStart)}–${e.fromEnd ? hm(e.fromEnd) : '…'} → ${hm(e.toStart)}–${hm(e.toEnd)}`)}</p>`).join('')}</div>` : ''}
          ${own && !going ? (st.fixing ? `
            <div class="mt-3 rounded-2xl border border-gray-200 dark:border-gray-800 p-3">
              <p class="text-sm font-semibold mb-2">Исправить время</p>
              <div class="flex items-center gap-2 flex-wrap">
                <label class="text-sm">Начало <input type="time" data-fix-start value="${esc(hm(d.startAt))}" class="ml-1 h-10 px-2 rounded-xl bg-gray-100 dark:bg-gray-800"></label>
                <label class="text-sm">Конец <input type="time" data-fix-end value="${esc(hm(end))}" class="ml-1 h-10 px-2 rounded-xl bg-gray-100 dark:bg-gray-800"></label>
                <button type="button" data-fix-save class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold">Сохранить</button>
              </div>
              <p class="mt-2 text-xs text-gray-500 dark:text-gray-400">День получит пометку «исправлено», руководитель увидит, что изменилось.</p>
            </div>` : '<button type="button" data-fix class="mt-3 h-10 px-4 rounded-xl bg-gray-100 dark:bg-gray-800 text-sm font-medium">Исправить время</button>') : ''}`;
      }
      return nav(W.keyText(st.key), st.key < today) + body;
    }

    async function paneWeek() {
      const now = Date.now();
      const keys = weekKeys(st.key);
      const s = sumDays(keys, await getDays(boardId, st.uid, keys), now);
      const norm = normHours(board) * H;
      const top = Math.max(norm / 5, ...s.list.map((x) => x.ms), 1);
      const pct = Math.round((s.total / norm) * 100);
      const today = dayKey();
      return nav(`${ddmm(keys[0])} – ${ddmm(keys[6])}`, keys[6] < today) + `
        <div class="flex items-end gap-2 h-44 px-1" role="img" aria-label="Часы по дням недели">
          ${s.list.map((x, i) => `<button type="button" data-open-day="${x.key}" class="flex-1 h-full flex flex-col justify-end items-center gap-1 group" title="${esc(durationText(x.ms))}">
            <span class="text-[11px] tabular-nums text-gray-500">${x.ms >= MIN_SHOW ? esc(hoursNum(x.ms)) : ''}</span>
            <span class="w-full rounded-t-lg ${x.key === today ? 'bg-blue-500' : 'bg-emerald-500'} group-hover:opacity-80" style="height:${Math.max(x.ms ? 3 : 0, (x.ms / top) * 100)}%"></span>
            <span class="text-xs ${x.key === today ? 'font-bold' : 'text-gray-500'}">${WD[i]}</span>
          </button>`).join('')}
        </div>
        <div class="mt-3 grid grid-cols-3 gap-2 text-center">
          <div class="rounded-2xl bg-emerald-500/10 p-3"><div class="text-xl font-bold tabular-nums">${esc(durationText(s.total))}</div><div class="text-xs text-gray-500">за неделю</div></div>
          <div class="rounded-2xl ${pct >= 100 ? 'bg-emerald-500/10' : 'bg-gray-500/10'} p-3"><div class="text-xl font-bold tabular-nums">${pct}%</div><div class="text-xs text-gray-500">от нормы ${normHours(board)} ч</div></div>
          <div class="rounded-2xl bg-blue-500/10 p-3"><div class="text-xl font-bold tabular-nums">${esc(durationText(s.avg))}</div><div class="text-xs text-gray-500">в среднем за день</div></div>
        </div>
        <p class="mt-2 text-xs text-gray-500 dark:text-gray-400">Нажмите на день, чтобы увидеть полоску дня и отчёт.</p>`;
    }

    async function paneMonth() {
      const now = Date.now();
      const keys = monthKeys(st.key);
      const s = sumDays(keys, await getDays(boardId, st.uid, keys), now);
      const today = dayKey();
      const lead0 = (new Date(dayStart(keys[0])).getDay() + 6) % 7;
      const level = (ms) => (!ms ? '' : ms >= 8 * H ? 'bg-emerald-500 text-white' : ms >= 6 * H ? 'bg-emerald-400/80 text-white' : ms >= 3 * H ? 'bg-emerald-300/70' : 'bg-emerald-200/60 dark:bg-emerald-900/50');
      const [y, mo] = st.key.split('-').map(Number);
      return nav(`${MONTHS[mo - 1]} ${y}`, keys[keys.length - 1] < today) + `
        <div class="grid grid-cols-7 gap-1 text-center text-xs text-gray-500 mb-1">${WD.map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="grid grid-cols-7 gap-1">
          ${'<span></span>'.repeat(lead0)}
          ${s.list.map((x) => `<button type="button" data-open-day="${x.key}" class="aspect-square rounded-lg border ${x.key === today ? 'border-blue-500' : 'border-gray-200 dark:border-gray-800'} ${level(x.ms)} flex flex-col items-center justify-center text-xs hover:ring-2 hover:ring-blue-400/50">
            <span class="font-semibold">${Number(x.key.slice(8))}</span>${x.ms >= MIN_SHOW ? `<span class="tabular-nums text-[10px] sm:text-xs">${esc(hoursNum(x.ms))} ч</span>` : ''}
          </button>`).join('')}
        </div>
        <div class="mt-3 grid grid-cols-3 gap-2 text-center">
          <div class="rounded-2xl bg-emerald-500/10 p-3"><div class="text-xl font-bold tabular-nums">${esc(durationText(s.total))}</div><div class="text-xs text-gray-500">за месяц</div></div>
          <div class="rounded-2xl bg-gray-500/10 p-3"><div class="text-xl font-bold tabular-nums">${s.worked}</div><div class="text-xs text-gray-500">рабочих дней</div></div>
          <div class="rounded-2xl bg-blue-500/10 p-3"><div class="text-xl font-bold tabular-nums">${esc(durationText(s.avg))}</div><div class="text-xs text-gray-500">в среднем за день</div></div>
        </div>`;
    }

    let lastTable = null;
    async function paneTeam() {
      const now = Date.now();
      const keys = st.teamSpan === 'week' ? weekKeys(st.key) : monthKeys(st.key);
      const snap = await daysCol(boardId).where('date', '>=', keys[0]).where('date', '<=', keys[keys.length - 1]).get();
      const rows = teamTable(board, snap.docs.map((d) => d.data()), keys, now);
      const norm = normHours(board) * H * (st.teamSpan === 'week' ? 1 : keys.length / 7);
      lastTable = { keys, rows };
      const today = dayKey();
      const [y, mo] = st.key.split('-').map(Number);
      const label = st.teamSpan === 'week' ? `${ddmm(keys[0])} – ${ddmm(keys[keys.length - 1])}` : `${MONTHS[mo - 1]} ${y}`;
      const cols = st.teamSpan === 'week';
      return `<div class="flex gap-1.5 mb-3"><button type="button" data-span="week" class="${tab(cols)}">Неделя</button><button type="button" data-span="month" class="${tab(!cols)}">Месяц</button></div>`
        + nav(label, keys[keys.length - 1] < today) + `
        <div class="overflow-x-auto -mx-1 px-1"><table class="w-full text-sm">
          <thead><tr class="text-xs text-gray-500 text-left"><th class="py-2 pr-2 font-medium">Сотрудник</th>
            ${cols ? keys.map((k, i) => `<th class="py-2 px-1 font-medium text-center">${WD[i]}</th>`).join('') : '<th class="py-2 px-1 font-medium text-center">Дней</th><th class="py-2 px-1 font-medium text-center">В среднем</th>'}
            <th class="py-2 pl-2 font-medium text-right">Итого</th></tr></thead>
          <tbody>${rows.map((r) => `<tr class="border-t border-gray-100 dark:border-gray-800">
            <td class="py-2 pr-2"><button type="button" data-person="${esc(r.uid)}" class="font-medium hover:underline text-left">${esc(r.name)}</button></td>
            ${cols ? r.list.map((ms) => `<td class="py-2 px-1 text-center tabular-nums ${ms >= MIN_SHOW ? '' : 'text-gray-400'}">${ms >= MIN_SHOW ? esc(hoursNum(ms)) : '–'}</td>`).join('') : `<td class="py-2 px-1 text-center tabular-nums">${r.worked}</td><td class="py-2 px-1 text-center tabular-nums">${esc(hoursNum(r.avg))}</td>`}
            <td class="py-2 pl-2 text-right tabular-nums font-semibold ${r.total >= norm ? 'text-emerald-600 dark:text-emerald-400' : ''}">${esc(hoursNum(r.total))}</td></tr>`).join('')}</tbody>
        </table></div>
        <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">Часы без обеда и перерывов. Зелёным — норма выполнена.</p>
        <div class="mt-3 flex items-center gap-2 flex-wrap">
          <button type="button" data-csv class="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold">Скачать для Excel</button>
          <label class="ml-auto text-sm flex items-center gap-2">Норма в неделю, ч
            <input type="number" min="1" max="80" step="1" data-norm value="${normHours(board)}" class="w-20 h-10 px-2 rounded-xl bg-gray-100 dark:bg-gray-800 tabular-nums"></label>
        </div>`;
    }

    async function render() {
      m.body.innerHTML = head();
      const pane = m.body.querySelector('[data-pane]');
      try {
        pane.innerHTML = st.view === 'day' ? await paneDay() : st.view === 'month' ? await paneMonth() : st.view === 'team' ? await paneTeam() : await paneWeek();
      } catch (e) { pane.innerHTML = '<p class="text-sm text-red-600">Не получилось загрузить. Проверьте интернет и откройте окно ещё раз.</p>'; }
    }

    function shift(dir) {
      const span = st.view === 'team' ? st.teamSpan : st.view;
      if (span === 'day') st.key = shiftKey(st.key, dir);
      else if (span === 'week') st.key = shiftKey(st.key, 7 * dir);
      else { const [y, mo] = st.key.split('-').map(Number); st.key = dayKey(new Date(y, mo - 1 + dir, 1)); }
      if (st.key > dayKey()) st.key = dayKey();
      st.fixing = false;
      render();
    }

    async function saveFix() {
      const q = (s) => m.body.querySelector(s);
      const days = await getDays(boardId, me, [st.key]);
      const d = days[st.key];
      if (!d) return;
      const s = timeOn(st.key, q('[data-fix-start]').value);
      let e = timeOn(st.key, q('[data-fix-end]').value);
      if (s != null && e != null && e <= s) e += 24 * H; // закончил после полуночи
      const patch = s == null || e == null ? null : fixDay(d, { startAt: s, endAt: e }, { id: me, name: nameOf(me) }, Date.now());
      if (!patch) { toast('Проверьте время: конец позже начала и не позже, чем сейчас.'); return; }
      try {
        await daysCol(boardId).doc(docId(me, st.key)).set({ ...patch, updatedAt: Date.now() }, { merge: true });
        st.fixing = false;
        toast('Время исправлено.');
        if (W.refresh) W.refresh(boardId);
        render();
      } catch (err) { toast('Не получилось сохранить. Попробуйте ещё раз.'); }
    }

    function downloadCsv() {
      if (!lastTable) return;
      const { keys, rows } = lastTable;
      const weekly = st.teamSpan === 'week';
      const head = ['Сотрудник', ...(weekly ? keys.map(ddmm) : keys.map(ddmm)), 'Итого, ч', 'Рабочих дней', 'В среднем, ч'];
      const data = rows.map((r) => [r.name, ...r.list.map((ms) => (ms ? hoursNum(ms) : '')), hoursNum(r.total), r.worked, hoursNum(r.avg)]);
      const blob = new G.Blob([toCsv([head, ...data])], { type: 'text/csv;charset=utf-8' });
      const a = G.document.createElement('a');
      a.href = G.URL.createObjectURL(blob);
      a.download = `Рабочее время ${String(board.title || 'проект').replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60)} ${keys[0]}…${keys[keys.length - 1]}.csv`;
      G.document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => G.URL.revokeObjectURL(a.href), 5000);
    }

    m.body.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.view) { st.view = b.dataset.view; st.fixing = false; render(); }
      else if (b.dataset.shift) shift(Number(b.dataset.shift));
      else if (b.dataset.openDay) { st.key = b.dataset.openDay; st.view = 'day'; render(); }
      else if (b.dataset.span) { st.teamSpan = b.dataset.span; render(); }
      else if (b.dataset.person) { st.uid = b.dataset.person; st.view = st.teamSpan; render(); }
      else if (b.hasAttribute('data-fix')) { st.fixing = true; render(); }
      else if (b.hasAttribute('data-fix-save')) saveFix();
      else if (b.hasAttribute('data-csv')) downloadCsv();
    });
    m.body.addEventListener('change', async (e) => {
      if (e.target.matches('[data-who]')) { st.uid = e.target.value; st.fixing = false; render(); }
      if (e.target.matches('[data-norm]')) {
        const n = Math.round(Number(e.target.value));
        if (!(n >= 1 && n <= 80)) { e.target.value = normHours(board); toast('Норма — от 1 до 80 часов в неделю.'); return; }
        try { await fs().collection('boards').doc(boardId).update({ weekNorm: n }); board.weekNorm = n; toast(`Норма: ${n} ч в неделю.`); render(); } catch (err) { toast('Не получилось сохранить норму.'); }
      }
    });
    render();
  }

  function boot(g) { G = g; }

  return Object.assign(api, { boot, open });
});
